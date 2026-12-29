// The drawing of one frame: the mirrors, then the scene, then what is worked out
// from its depth (occlusion, light in the air), bloom of the lit things, and the
// composite: the grade for the hour and the weather, our comic print treatment
// (ink lines, banded light, dots and hatching in the shade, a slight plate
// offset) and the few gameplay overlays.
import {
  Color, DataTexture, DepthTexture, HalfFloatType, RGBAFormat, Vector2, Vector3, WebGLRenderTarget, type PerspectiveCamera, type Scene, type ShaderMaterial, type Texture, type WebGLRenderer, Matrix4,
} from 'three';
import type { Quality } from '../core/Settings';
import '../render/glowMask';
import '../render/photoLight';
import '../render/paintLight';
import { look } from '../render/look';
import { sky } from '../world/sky';
import { Air } from '../render/air';
import { Occlusion } from '../render/ao';
import { Bloom } from '../render/bloom';
import { grade } from '../render/grade';
import { Lights } from '../render/lights';
import { draw, material } from '../render/pass';
import { LEVELS, type RenderLevel } from '../render/quality';
import { Reflections } from '../render/reflections';

const flat = (r: number, g: number, b: number) => {
  const t = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, RGBAFormat);
  t.needsUpdate = true;
  return t;
};
/** stand-ins for passes a level leaves out: nothing occluded, nothing in the air */
const OPEN = flat(255, 255, 255), NONE = flat(0, 0, 0);

export class PostPipeline {
  private target: WebGLRenderTarget;
  private bloom = new Bloom();
  private occlusion = new Occlusion();
  private air = new Air();
  private lights = new Lights();
  private mirrors = new Reflections();
  private level: RenderLevel = LEVELS.medium;
  private frame = 0;
  private size = new Vector2(2, 2);
  readonly uniforms = {
      // (how far the street itself is held in shade by day, to frame the washed distance)
      uStreetShade: { value: 0 }, uInvViewProj: { value: new Matrix4() }, uEye: { value: new Vector3() },
    tColor: { value: null as unknown }, tDepth: { value: null as unknown }, tBloom: { value: null as unknown },
    tAO: { value: OPEN as unknown }, tAir: { value: NONE as unknown },
    uRes: { value: new Vector2(1, 1) }, uTime: { value: 0 }, uFlash: { value: 0 }, uFlashColor: { value: new Color('#ffffff') },
    uBloom: { value: 0.7 }, uCamo: { value: 0 }, uCamoCentre: { value: new Vector2(0.5, 0.45) }, uDanger: { value: 0 },
    /** speed streaks at the edges, 0..1, radiating from the point the hero is heading for */
    uStreak: { value: 0 }, uStreakCentre: { value: new Vector2(0.5, 0.5) }, uSmear: { value: 1 },
    /** how much of the drawn page is in the picture at all (0 none) */
    uComic: { value: 1 }, uPlanes: { value: new Vector2(0.1, 2600) },
    /** its elements one by one, and whether the picture is a photograph underneath */
    /** the hero's contour round the city, and where he is, so that his own is not doubled */
    uEdge: { value: 1 }, uHero: { value: new Vector3(0.5, 0.45, 6) }, uHeroR: { value: 0.2 },
    uInk: { value: 1 }, uDots: { value: 1 }, uBands: { value: 1 }, uOffset: { value: 1 }, uPhoto: { value: 0 },
    /** a momentary jolt of the printing plates on a hard impact */
    uJolt: { value: 0 },
    /** the grade for the hour and the weather, see render/grade.ts */
    uExposure: { value: 1 }, uContrast: { value: 0.2 }, uLift: { value: 0 }, uSat: { value: 1.2 },
    uShade: { value: new Vector3(1, 1, 1) }, uDeep: { value: new Vector3() }, uLight: { value: new Vector3(1, 1, 1) },
  };
  private composite: ShaderMaterial;

  constructor(private renderer: WebGLRenderer) {
    this.target = new WebGLRenderTarget(2, 2, { type: HalfFloatType, samples: 2, depthTexture: new DepthTexture(2, 2) });
    this.composite = material(this.uniforms, `
        uniform sampler2D tColor, tDepth, tBloom, tAO, tAir; uniform vec2 uRes;
        uniform float uTime, uFlash, uBloom, uCamo, uDanger, uStreak, uSmear;
        uniform vec3 uFlashColor; uniform vec2 uCamoCentre, uStreakCentre;
        uniform float uInk, uDots, uBands, uOffset, uPhoto, uJolt; uniform vec2 uPlanes;
        uniform float uEdge, uHeroR; uniform vec3 uHero;
        uniform float uExposure, uContrast, uLift, uSat; uniform vec3 uShade, uDeep, uLight;
        uniform float uStreetShade; uniform mat4 uInvViewProj; uniform vec3 uEye;
        varying vec2 vUv;
        // proportional to 1/distance, which is linear across any flat surface on screen
        float nearness(vec2 uv){ return uPlanes.y / (uPlanes.y - uPlanes.x) - texture2D(tDepth, uv).x; }
        float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
        // the ACES filmic curve, as fitted by Stephen Hill (and used by three.js)
        vec3 filmic(vec3 c){
          c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * (c / 0.6);
          c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
          return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
        }
        float away_(float near){ return uPlanes.y * uPlanes.x / (uPlanes.y - uPlanes.x) / max(near, 1e-7); }
        // The city drawn with the hero's contour: a dark pen line just inside a
        // shape, and outside it an edge of colour, rose down the left side and
        // blue down the right, pale along the top. Only shapes some pixels across
        // get one, so that the line he hangs from, wires and leaves stay thin,
        // and it fades out before the far city, where it would turn to noise.
        vec3 contour(vec3 p, vec2 uv){
          float unit = max(1.0, uRes.y / 760.0);
          vec2 px = unit / uRes;
          float here = nearness(uv);
          float line = 0.0, outer = 0.0; vec3 tint = vec3(0.0);
          // the wider reach first: a surface with no step in it, most of the picture, is done with here
          vec4 wide = vec4(nearness(uv - vec2(px.x * 3.2, 0.0)), nearness(uv + vec2(px.x * 3.2, 0.0)),
                           nearness(uv - vec2(0.0, px.y * 3.2)), nearness(uv + vec2(0.0, px.y * 3.2)));
          vec2 step_ = abs(vec2(wide.x + wide.y, wide.z + wide.w) - 2.0 * here);
          float closest = max(here, max(max(wide.x, wide.y), max(wide.z, wide.w)));
          if (max(step_.x, step_.y) < 0.045 * min(here, closest)) return p;
          // (two reaches, the nearer one stronger: a soft edge, not a step)
          for (int k = 0; k < 2; k++) {
            float r = k == 0 ? 1.3 : 3.2, weight = k == 0 ? 1.0 : 0.85;
            vec4 s = k == 1 ? wide : vec4(nearness(uv - vec2(px.x * r, 0.0)), nearness(uv + vec2(px.x * r, 0.0)),
                          nearness(uv - vec2(0.0, px.y * r)), nearness(uv + vec2(0.0, px.y * r)));
            // a flat surface seen at any angle cancels out here: only a step is left
            vec2 bend = vec2(s.x + s.y, s.z + s.w) - 2.0 * here;
            for (int axis = 0; axis < 2; axis++) {
              float low = axis == 0 ? s.x : s.z, high = axis == 0 ? s.y : s.w;
              float near = max(low, high);
              float out_ = smoothstep(0.045, 0.13, bend[axis] / max(near, 1e-7)) * weight;
              line = max(line, smoothstep(0.045, 0.13, -bend[axis] / max(here, 1e-7)) * weight);
              if (out_ <= outer) continue;
              vec2 dir = (axis == 0 ? vec2(px.x, 0.0) : vec2(0.0, px.y)) * (high > low ? 1.0 : -1.0);
              // the thing beyond the step must go on for a few pixels
              if (nearness(uv + dir * (r + 4.0)) < mix(here, near, 0.55)) continue;
              float dist = away_(near);
              if (abs(dist - uHero.z) < 1.8 && length((uv - uHero.xy) * vec2(uRes.x / uRes.y, 1.0)) < uHeroR) continue;
              outer = out_ * (1.0 - smoothstep(170.0, 560.0, dist));
              // (the hero's own colours: rose-red down one side, an azure blue down the other,
              // pale on top; the blue kept clear of teal, or the houses read as lit green)
              tint = axis == 0 ? (high > low ? vec3(1.0, 0.08, 0.36) : vec3(0.08, 0.62, 1.0))
                : (high > low ? vec3(0.08, 0.62, 1.0) : vec3(0.8, 0.9, 1.0));
            }
          }
          if (line <= 0.0 && outer <= 0.0) return p;
          // where something shines, or its glow lies on the air, the drawing gives way to the light
          float halo = luma(texture2D(tBloom, uv).rgb) * uBloom;
          outer *= 1.0 - 0.75 * smoothstep(0.04, 0.22, halo);
          line *= 1.0 - clamp(texture2D(tColor, uv).a, 0.0, 1.0) * smoothstep(0.03, 0.15, halo);
          float nearHere = 1.0 - smoothstep(90.0, 360.0, away_(here));
          if (abs(away_(here) - uHero.z) < 1.8 && length((uv - uHero.xy) * vec2(uRes.x / uRes.y, 1.0)) < uHeroR) nearHere = 0.0;
          p = mix(p, vec3(0.04, 0.02, 0.07), line * nearHere * 0.85 * uEdge);
          // (a little dimmer on a dark picture)
          return mix(p, tint * (0.82 + 0.22 * smoothstep(0.05, 0.6, luma(p))), outer * 0.95 * uEdge);
        }
        void main(){
          vec2 uv = vUv;
          vec2 centre = uv - 0.5;
          float aspect = uRes.x / uRes.y;
          if (uCamo > 0.0) {
            // optical distortion around the cloaked hero
            vec2 q = (uv - uCamoCentre) * vec2(aspect, 1.0);
            float m = smoothstep(0.2, 0.02, length(q * vec2(1.6, 1.0))) * uCamo;
            uv += vec2(sin(uv.y * 130.0 + uTime * 9.0), cos(uv.x * 90.0 + uTime * 7.0)) * 0.006 * m;
          }
          vec4 scene = texture2D(tColor, uv);
          vec3 col = clamp(scene.rgb, 0.0, 8.0);
          // the plates sit a hair out of register towards the edges of the page
          vec2 slip = centre * (0.0008 * smoothstep(0.35, 0.75, length(centre)) * uOffset + uJolt * 0.012 * step(0.001, uOffset));
          if (dot(slip, slip) > 1e-7) {
            col.r = clamp(texture2D(tColor, uv + slip).r, 0.0, 8.0);
            col.b = clamp(texture2D(tColor, uv - slip).b, 0.0, 8.0);
          }
          // at speed the rim of the view smears away from where the hero is heading
          vec2 away = (uv - uStreakCentre) * vec2(aspect, 1.0);
          float reach = length(away);
          float rimM = smoothstep(0.24, 0.85, reach) * uStreak;
          if (uSmear > 0.0 && rimM > 0.01) {
            vec3 sum = col;
            for (int i = 1; i <= 5; i++) sum += clamp(texture2D(tColor, uv - (uv - uStreakCentre) * rimM * 0.012 * float(i)).rgb, 0.0, 8.0);
            col = sum / 6.0;
          }
          // occlusion settles into the corners (a violet shade on the drawn page), never over things that shine
          float open = mix(texture2D(tAO, uv).r, 1.0, clamp(scene.a, 0.0, 1.0));
          col *= mix(mix(vec3(0.34, 0.3, 0.46), vec3(0.32, 0.32, 0.34), uPhoto), vec3(1.0), open);
          col += texture2D(tAir, uv).rgb;
          float deep_ = texture2D(tDepth, uv).x;
          if (uStreetShade > 0.0 && deep_ < 0.999999) {
            vec4 at = uInvViewProj * vec4(uv * 2.0 - 1.0, deep_ * 2.0 - 1.0, 1.0);
            at.xyz /= at.w;
            float street = (1.0 - smoothstep(0.5, 2.2, at.y)) * (1.0 - smoothstep(30.0, 170.0, length(at.xyz - uEye)));
            // (held back, not blacked out: whoever stands there still reads)
            col *= mix(vec3(1.0), vec3(0.66, 0.73, 0.9), street * uStreetShade);
          }
          col += texture2D(tBloom, uv).rgb * uBloom;
          if (rimM > 0.01) {
            // thin lines of light racing outwards, never the same twice in a row
            float spoke = atan(away.y, away.x) * 38.197;           // 240 spokes a turn
            float k = fract(sin(floor(spoke) * 91.73 + 4.1) * 4375.85);
            float run = fract(reach * 1.5 - uTime * (1.9 + k * 1.6) + k * 7.0);
            float dash = smoothstep(0.0, 0.45, run) * smoothstep(1.0, 0.55, run);
            float thin = 1.0 - smoothstep(0.08, 0.5, abs(fract(spoke) - 0.5));
            col += vec3(0.82, 0.88, 1.0) * dash * thin * step(0.7, k) * rimM * rimM * 0.2;
          }
          col *= uExposure;
          if (uPhoto > 0.5) col = filmic(col);
          else {
            // shoulder: bright lights roll off keeping their hue instead of clipping to white
            float peak = max(col.r, max(col.g, col.b));
            if (peak > 0.68) col *= (0.68 + 0.32 * (1.0 - exp(-(peak - 0.68) / 0.45))) / peak;
            col += max(peak - 1.35, 0.0) * 0.07;
          }
          // split tone: the shade takes the colour of the sky of the hour, the lights that of its sun
          float lum = luma(col);
          float dark = 1.0 - smoothstep(0.0, 0.24, lum);
          col = mix(col, col * uShade + uDeep, dark);
          col *= mix(vec3(1.0), uLight, smoothstep(0.2, 0.75, lum));
          lum = luma(col);
          col = max(mix(vec3(lum), col, uSat), 0.0);
          vec3 p = pow(col, vec3(1.0 / 2.2));
          p = mix(p, p * p * (3.0 - 2.0 * p), uContrast);
          p += uLift * (1.0 - p) * (1.0 - p);
          if (uInk + uDots + uBands > 0.0) {
            // one screen pixel of the drawing, whatever the resolution
            float unit = max(1.0, uRes.y / 760.0);
            vec2 px = unit / uRes;
            float w0 = nearness(uv), wl = nearness(uv - vec2(px.x, 0.0)), wr = nearness(uv + vec2(px.x, 0.0));
            float wd = nearness(uv - vec2(0.0, px.y)), wu = nearness(uv + vec2(0.0, px.y));
            float closest = max(w0, max(max(wl, wr), max(wd, wu)));
            float dist = uPlanes.y * uPlanes.x / (uPlanes.y - uPlanes.x) / max(closest, 1e-7);
            bool sky = texture2D(tDepth, uv).x >= 0.999999;
            float glows = clamp(scene.a, 0.0, 1.0);

            // cel: light settles into bands, with soft steps so gradients still read as paint
            float l = luma(p);
            float t = l * 6.0 - 0.5;
            float banded = (floor(t) + smoothstep(0.25, 0.75, fract(t)) + 0.5) / 6.0;
            p *= mix(1.0, clamp(banded / max(l, 0.02), 0.7, 1.4), (sky ? 0.12 : 0.3) * uBands * smoothstep(0.1, 0.24, l) * (1.0 - glows));

            // halftone: a tilted screen of dots in the shade near at hand and low in a dim sky
            vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy / (3.6 * unit);
            float spot = length(fract(g) - 0.5);
            if (sky) {
              float amount = (1.0 - smoothstep(0.3, 0.6, l)) * (1.0 - smoothstep(0.55, 0.95, uv.y));
              float r = 0.26 * sqrt(amount);
              p += vec3(0.028, 0.02, 0.04) * (1.0 - smoothstep(r - 0.1, r + 0.1, spot)) * amount * uDots;
            } else {
              float shade = smoothstep(0.025, 0.09, l) * (1.0 - smoothstep(mix(0.16, 0.28, uPhoto), mix(0.36, 0.52, uPhoto), l)) * (1.0 - smoothstep(60.0, 190.0, dist)) * (1.0 - glows);
              float r = 0.34 * sqrt(shade);
              p *= 1.0 - mix(0.09, 0.16, uPhoto) * (1.0 - smoothstep(r - 0.13, r + 0.13, spot)) * step(0.02, shade) * uDots;
              // hatching where the shade is deepest and close enough to draw
              float deep = (1.0 - smoothstep(0.05, 0.14, l)) * (1.0 - smoothstep(18.0, 50.0, dist));
              float stroke = abs(fract(dot(gl_FragCoord.xy, vec2(0.766, 0.643)) / (6.2 * unit)) - 0.5);
              p *= 1.0 - 0.1 * smoothstep(0.32, 0.44, stroke) * deep * uDots;
            }

            // ink: silhouettes everywhere within reach, drawn just outside the shape so that
            // thin things such as the silk line keep their own colour; creases only up close
            float lx = (wl + wr - 2.0 * w0) / max(closest, 1e-7), ly = (wu + wd - 2.0 * w0) / max(closest, 1e-7);
            float ink = smoothstep(0.035, 0.11, max(lx, ly)) * (1.0 - smoothstep(150.0, 560.0, dist));
            ink = max(ink, smoothstep(0.0035, 0.011, max(abs(lx), abs(ly))) * step(max(abs(lx), abs(ly)), 0.03) * (1.0 - smoothstep(30.0, 100.0, dist)) * 0.6);
            p = mix(p, mix(vec3(0.11, 0.045, 0.14), vec3(0.04, 0.035, 0.05), uPhoto), ink * 0.85 * uInk);
          }
          if (uEdge > 0.0) p = contour(p, uv);
          col = pow(max(p, 0.0), vec3(2.2));
          float vig = smoothstep(1.02, 0.34, length(centre));
          col *= mix(mix(vec3(0.78, 0.78, 0.88), vec3(0.84), uPhoto), vec3(1.0), vig);
          col = mix(col, vec3(0.75, 0.04, 0.16), uDanger * (1.0 - vig) * 0.8);
          col = mix(col, uFlashColor, uFlash);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          // break up banding in the sky gradients
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        }`);
    this.configure(this.level);
  }

  private configure(level: RenderLevel) {
    this.level = level;
    this.uniforms.uSmear.value = level.smear ? 1 : 0;
    this.target.samples = level.samples;
    this.target.dispose();
    this.bloom.configure(level.bloomLevels, level.bloomStart);
    if (level.aoSamples) this.occlusion.setSamples(level.aoSamples);
    if (level.air) this.air.configure(level.air.scale, level.air.steps, level.air.lights);
    this.mirrors.configure(level.mirror, level.probe);
  }

  setQuality(q: Quality) {
    this.configure(LEVELS[q]);
    this.setSize(this.size.x, this.size.y);
  }

  setSize(w: number, h: number) {
    this.size.set(w, h);
    this.target.setSize(w, h);
    this.bloom.setSize(w, h);
    this.occlusion.setSize(w, h);
    this.air.setSize(w, h);
    this.mirrors.setSize(w, h);
    this.uniforms.uRes.value.set(w, h);
  }

  render(scene: Scene, camera: PerspectiveCamera) {
    const r = this.renderer, level = this.level, u = this.uniforms;
    const g = grade();
    u.uPlanes.value.set(camera.near, camera.far);
    camera.updateMatrixWorld();
    this.mirrors.update(r, scene, camera);
    // after dark the shadows are faint and hardly move: drawn every third frame
    const dark = sky.light.night > 0.8;
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = !dark || this.frame++ % 3 === 0;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    const depth = this.target.depthTexture!;
    // (nor is there any use working out the shade of corners in the dark)
    u.tAO.value = level.aoSamples && !dark ? this.occlusion.render(r, depth, camera) : OPEN;
    u.uInk.value = look.ink;
    u.uEdge.value = look.edge;
    u.uDots.value = look.halftone;
    // (over a photograph, bands drawn across the picture turn textures blotchy: there only the light steps)
    u.uBands.value = look.photo ? 0 : look.cel;
    u.uOffset.value = look.offset;
    // (the painted picture keeps its own tone curve, and has no motion blur)
    u.uPhoto.value = look.photo && !look.paint ? 1 : 0;
    u.uSmear.value = this.level.smear && !look.paint ? 1 : 0;
    // by day only: neither after dark nor under the pink of the evening
    u.uStreetShade.value = look.paint * Math.max(0, 1 - sky.light.night * 3) * Math.min(1, Math.abs(sky.hour - 18.4) / 1.2);
    u.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    let air: Texture = NONE;
    if (level.air && look.volumetric && (g.sunAir > 0.00005 || g.lampAir > 0.001)) {
      const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
      const forward = new Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
      const lights = g.lampAir > 0.001 ? this.lights.pick(scene, eye, forward, this.air.maxLights) : [];
      air = this.air.render(r, depth, camera, g, lights);
    }
    u.tAir.value = air;
    u.tBloom.value = this.bloom.render(r, this.target, g.threshold);
    u.uBloom.value = look.bloom ? g.bloom * this.bloom.norm : 0;
    u.uExposure.value = g.exposure;
    u.uContrast.value = g.contrast;
    u.uLift.value = g.lift;
    u.uSat.value = g.sat;
    u.uShade.value.set(...g.shade);
    u.uDeep.value.set(...g.deep);
    u.uLight.value.set(...g.light);
    u.tColor.value = this.target.texture;
    u.tDepth.value = depth;
    draw(r, this.composite, null);
  }

  /** what this level costs beyond the scene itself, for tests and reports */
  stats() {
    const l = this.level;
    const targets = [this.target, ...this.mirrors.targets()];
    return {
      sceneTarget: `${this.target.width}x${this.target.height} x${this.target.samples || 1}`,
      mirrors: targets.slice(1).map((t) => `${t.width}x${t.height}`),
      probeFace: l.probe?.face ?? 0,
      // prefilter, halvings, sums back up; occlusion and its blur; air and its blur; composite
      fullScreenPasses: l.bloomLevels * 2 - 1 + (l.aoSamples ? 2 : 0) + (l.air ? 2 : 0) + 1,
    };
  }
}
