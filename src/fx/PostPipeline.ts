// The drawing of one frame: the mirrors, then the scene, then what is worked out
// from its depth (occlusion, light in the air), bloom of the lit things, and the
// composite: the grade for the hour and the weather, our comic print treatment
// (ink lines, banded light, dots and hatching in the shade, a slight plate
// offset) and the few gameplay overlays.
import {
  Color, DataTexture, DepthTexture, HalfFloatType, RGBAFormat, Vector2, Vector3, WebGLRenderTarget,
  type PerspectiveCamera, type Scene, type ShaderMaterial, type Texture, type WebGLRenderer,
} from 'three';
import type { Quality } from '../core/Settings';
import '../render/glowMask';
import '../render/photoLight';
import { look, printScale } from '../render/look';
import '../render/toonSurface';
import { PRINT_PARS, PRINT_UNIFORMS, setCamera } from '../render/toonPrint';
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
  private size = new Vector2(2, 2);
  readonly uniforms = {
    ...PRINT_UNIFORMS(),
    tColor: { value: null as unknown }, tDepth: { value: null as unknown }, tBloom: { value: null as unknown },
    tAO: { value: OPEN as unknown }, tAir: { value: NONE as unknown },
    uRes: { value: new Vector2(1, 1) }, uTime: { value: 0 }, uFlash: { value: 0 }, uFlashColor: { value: new Color('#ffffff') },
    uBloom: { value: 0.7 }, uCamo: { value: 0 }, uCamoCentre: { value: new Vector2(0.5, 0.45) }, uDanger: { value: 0 },
    /** speed streaks at the edges, 0..1, radiating from the point the hero is heading for */
    uStreak: { value: 0 }, uStreakCentre: { value: new Vector2(0.5, 0.5) }, uSmear: { value: 1 },
    /** how much of the drawn page is in the picture at all (0 none) */
    uComic: { value: 1 }, uPlanes: { value: new Vector2(0.1, 2600) },
    /** its elements one by one, and whether the picture is a photograph underneath */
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
        uniform float uExposure, uContrast, uLift, uSat; uniform vec3 uShade, uDeep, uLight;
        varying vec2 vUv;
        // proportional to 1/distance, which is linear across any flat surface on screen
        float nearness(vec2 uv){ return uPlanes.y / (uPlanes.y - uPlanes.x) - texture2D(tDepth, uv).x; }
        float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
        ${PRINT_PARS}
        // the ACES filmic curve, as fitted by Stephen Hill (and used by three.js)
        vec3 filmic(vec3 c){
          c = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * (c / 0.6);
          c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081);
          return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * c, 0.0, 1.0);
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
          // one pixel of a 720p picture
          vec2 fine = vec2(uRes.y / uRes.x, 1.0) / 720.0;
          // painted distance: dabs that stay with what they paint
          if (uBrush > 0.0) {
            float away_ = smoothstep(70.0, 320.0, farAt(uv));
            if (away_ > 0.0) uv += brushAt(uv, 22.0) * fine * 4.0 * away_ * uBrush;
          }
          vec4 scene = texture2D(tColor, uv);
          vec3 col = clamp(scene.rgb, 0.0, 8.0);
          // the plates part with distance, where a lens would have blurred
          if (uPlates > 0.0) {
            vec2 part = vec2(1.0, 0.4) * fine * 1.7 * uPlates;
            // (only where all of it is far, or near things would grow coloured borders)
            float gone = smoothstep(55.0, 300.0, min(farAt(uv), min(farAt(uv + part), farAt(uv - part))));
            // and round anything bright enough to glow, near or far
            gone = max(gone, smoothstep(0.12, 0.6, luma(texture2D(tBloom, uv).rgb * uBloom)) * 0.8);
            if (gone > 0.0) {
              col.r = mix(col.r, clamp(texture2D(tColor, uv + part * gone).r, 0.0, 8.0), min(gone * 2.0, 1.0));
              col.b = mix(col.b, clamp(texture2D(tColor, uv - part * gone).b, 0.0, 8.0), min(gone * 2.0, 1.0));
            }
          }
          // the plates sit a hair out of register towards the edges of the page
          vec2 slip = centre * (0.0008 * smoothstep(0.35, 0.75, length(centre)) * uOffset + uJolt * 0.012 * step(0.001, uOffset + uPlates));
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
          if (uStreetShade > 0.0 && texture2D(tDepth, uv).x < 0.999999) {
            vec3 at = worldAt(uv);
            float street = (1.0 - smoothstep(0.5, 2.2, at.y)) * (1.0 - smoothstep(30.0, 170.0, length(at - uEye)));
            col *= mix(vec3(1.0), vec3(0.42, 0.5, 0.74), street * uStreetShade);
          }
          vec3 glow_ = texture2D(tBloom, uv).rgb * uBloom;
          col += glow_;
          if (uGlowDots > 0.0) {
            // the halo round what shines, printed in dots of its own colour
            float halo = smoothstep(0.02, 0.45, luma(glow_)) * (1.0 - clamp(scene.a * 2.0, 0.0, 1.0));
            if (halo > 0.0) col += glow_ / max(luma(glow_), 0.02) * glowScreen(uv, halo * 0.55) * halo * 0.22 * uGlowDots;
          }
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
          if (uLines > 0.0) {
            // fine pen lines where two faces meet close by
            vec2 px = fine * 1.0;
            float w0 = nearness(uv), wl = nearness(uv - vec2(px.x, 0.0)), wr = nearness(uv + vec2(px.x, 0.0));
            float wd = nearness(uv - vec2(0.0, px.y)), wu = nearness(uv + vec2(0.0, px.y));
            float closest = max(w0, max(max(wl, wr), max(wd, wu)));
            float crease = max(abs(wl + wr - 2.0 * w0), abs(wu + wd - 2.0 * w0)) / max(closest, 1e-7);
            float line_ = smoothstep(0.003, 0.01, crease) * step(crease, 0.035) * (1.0 - smoothstep(14.0, 45.0, farAt(uv)));
            p = mix(p, p * vec3(0.3, 0.2, 0.45), line_ * 0.7 * uLines);
          }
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
    // (mirrors and the glass panorama are small pictures of their own: no printed dots in them)
    printScale(0);
    this.mirrors.update(r, scene, camera);
    printScale(Math.max(1, this.size.y / 720));
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    const depth = this.target.depthTexture!;
    u.tAO.value = level.aoSamples ? this.occlusion.render(r, depth, camera) : OPEN;
    u.uInk.value = look.ink;
    u.uDots.value = look.halftone;
    // (over a photograph, bands drawn across the picture turn textures blotchy: there only the light steps)
    u.uBands.value = look.photo || look.keys ? 0 : look.cel;
    u.uOffset.value = look.offset;
    u.uPlates.value = look.plates;
    u.uBrush.value = look.brush;
    u.uGlowDots.value = look.glowDots;
    u.uLines.value = look.lines;
    // by day only: neither after dark nor under the pink of the evening
    u.uStreetShade.value = look.paint * Math.max(0, 1 - sky.light.night * 3) * Math.min(1, Math.abs(sky.hour - 18.4) / 1.2);
    // no motion blur in the animated film
    u.uSmear.value = level.smear && !look.plates ? 1 : 0;
    setCamera(u, camera);
    u.uPhoto.value = look.photo ? 1 : 0;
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
