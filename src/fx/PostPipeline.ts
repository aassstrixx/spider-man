// Composite pass: layered bloom, the night grade, our comic print treatment
// (ink lines, banded light, dots and hatching in the shade, a slight plate offset)
// and the few gameplay overlays.
import {
  Color, DepthTexture, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene,
  ShaderMaterial, Vector2, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import type { Quality } from '../core/Settings';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** bloom at 1/4, 1/8 and 1/16 of the screen: a tight halo inside a wide glow */
const LEVELS = [4, 8, 16];

export class PostPipeline {
  private target: WebGLRenderTarget;
  private mips: [WebGLRenderTarget, WebGLRenderTarget][];
  private quad: Mesh;
  private quadScene = new Scene();
  private quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private bloom = true;
  private levels = LEVELS.length;
  readonly uniforms = {
    tColor: { value: null as unknown }, tBloomA: { value: null as unknown }, tBloomB: { value: null as unknown }, tBloomC: { value: null as unknown },
    uRes: { value: new Vector2(1, 1) }, uTime: { value: 0 }, uFlash: { value: 0 }, uFlashColor: { value: new Color('#ffffff') },
    uBloom: { value: 0.7 }, uCamo: { value: 0 }, uCamoCentre: { value: new Vector2(0.5, 0.45) }, uDanger: { value: 0 },
    /** speed streaks at the edges, 0..1, radiating from the point the hero is heading for */
    uStreak: { value: 0 }, uStreakCentre: { value: new Vector2(0.5, 0.5) }, uSmear: { value: 1 },
    /** strength of the comic treatment (0 off), and the camera planes to read depth with */
    tDepth: { value: null as unknown }, uComic: { value: 1 }, uPlanes: { value: new Vector2(0.1, 2600) },
    /** a momentary jolt of the printing plates on a hard impact */
    uJolt: { value: 0 },
  };
  private composite: ShaderMaterial;
  private bright: ShaderMaterial;
  private blur: ShaderMaterial;

  constructor(private renderer: WebGLRenderer) {
    this.target = new WebGLRenderTarget(2, 2, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(2, 2) });
    const small = () => new WebGLRenderTarget(2, 2, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    this.mips = LEVELS.map(() => [small(), small()]);
    this.bright = new ShaderMaterial({
      uniforms: { tColor: { value: null }, uTexel: { value: new Vector2() } }, vertexShader: VERT, depthTest: false,
      // four taps so that single bright pixels do not shimmer; NaN can never enter the chain
      fragmentShader: `uniform sampler2D tColor; uniform vec2 uTexel; varying vec2 vUv;
        vec3 pick(vec2 o){ vec3 c = clamp(texture2D(tColor, vUv + o * uTexel).rgb, 0.0, 6.0); float l = max(c.r, max(c.g, c.b)); return c * smoothstep(0.72, 1.35, l); }
        void main(){ gl_FragColor = vec4((pick(vec2(-1.0, -1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0, 1.0))) * 0.25, 1.0); }`,
    });
    this.blur = new ShaderMaterial({
      uniforms: { tColor: { value: null }, uDir: { value: new Vector2() } }, vertexShader: VERT, depthTest: false,
      fragmentShader: `uniform sampler2D tColor; uniform vec2 uDir; varying vec2 vUv; void main(){
        vec3 s = texture2D(tColor, vUv).rgb * 0.227;
        float w[4] = float[4](0.194, 0.121, 0.054, 0.016);
        for (int i = 0; i < 4; i++) { vec2 o = uDir * float(i + 1); s += (texture2D(tColor, vUv + o).rgb + texture2D(tColor, vUv - o).rgb) * w[i]; }
        gl_FragColor = vec4(s, 1.0); }`,
    });
    this.composite = new ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VERT, depthTest: false, depthWrite: false,
      fragmentShader: `
        uniform sampler2D tColor; uniform sampler2D tBloomA; uniform sampler2D tBloomB; uniform sampler2D tBloomC; uniform vec2 uRes;
        uniform float uTime, uFlash, uBloom, uCamo, uDanger, uStreak, uSmear;
        uniform vec3 uFlashColor; uniform vec2 uCamoCentre, uStreakCentre;
        uniform sampler2D tDepth; uniform float uComic, uJolt; uniform vec2 uPlanes;
        varying vec2 vUv;
        // proportional to 1/distance, which is linear across any flat surface on screen
        float nearness(vec2 uv){ return uPlanes.y / (uPlanes.y - uPlanes.x) - texture2D(tDepth, uv).x; }
        float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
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
          vec3 col = clamp(texture2D(tColor, uv).rgb, 0.0, 8.0);
          // the plates sit a hair out of register towards the edges of the page
          vec2 slip = centre * (0.0008 * smoothstep(0.35, 0.75, length(centre)) * uComic + uJolt * 0.012);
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
          if (uBloom > 0.0) col += (texture2D(tBloomA, uv).rgb * 0.55 + texture2D(tBloomB, uv).rgb * 0.45 + texture2D(tBloomC, uv).rgb * 0.5) * uBloom;
          if (rimM > 0.01) {
            // thin lines of light racing outwards, never the same twice in a row
            float spoke = atan(away.y, away.x) * 38.197;           // 240 spokes a turn
            float k = fract(sin(floor(spoke) * 91.73 + 4.1) * 4375.85);
            float run = fract(reach * 1.5 - uTime * (1.9 + k * 1.6) + k * 7.0);
            float dash = smoothstep(0.0, 0.45, run) * smoothstep(1.0, 0.55, run);
            float thin = 1.0 - smoothstep(0.08, 0.5, abs(fract(spoke) - 0.5));
            col += vec3(0.82, 0.88, 1.0) * dash * thin * step(0.7, k) * rimM * rimM * 0.2;
          }
          // shoulder: bright lights roll off keeping their hue instead of clipping to white
          float peak = max(col.r, max(col.g, col.b));
          if (peak > 0.68) col *= (0.68 + 0.32 * (1.0 - exp(-(peak - 0.68) / 0.45))) / peak;
          col += max(peak - 1.35, 0.0) * 0.07;
          // split tone: shadows go to a coloured violet-blue, lights to a warm orange
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          float dark = 1.0 - smoothstep(0.0, 0.22, lum);
          col = mix(col, col * vec3(0.98, 0.97, 1.18) + vec3(0.006, 0.005, 0.018), dark);
          col *= mix(vec3(1.0), vec3(1.12, 1.0, 0.86), smoothstep(0.2, 0.75, lum));
          // richness and a gentle S curve
          lum = dot(col, vec3(0.299, 0.587, 0.114));
          col = max(mix(vec3(lum), col, 1.32), 0.0);
          vec3 p = pow(col, vec3(1.0 / 2.2));
          p = mix(p, p * p * (3.0 - 2.0 * p), 0.28);
          if (uComic > 0.0) {
            // ink lines and dot screens are switched off: they read as outlines and pixels
            const float INK = 0.0, DOTS = 0.0;
            // one screen pixel of the drawing, whatever the resolution
            float unit = max(1.0, uRes.y / 760.0);
            vec2 px = unit / uRes;
            float w0 = nearness(uv), wl = nearness(uv - vec2(px.x, 0.0)), wr = nearness(uv + vec2(px.x, 0.0));
            float wd = nearness(uv - vec2(0.0, px.y)), wu = nearness(uv + vec2(0.0, px.y));
            float closest = max(w0, max(max(wl, wr), max(wd, wu)));
            float dist = uPlanes.y * uPlanes.x / (uPlanes.y - uPlanes.x) / max(closest, 1e-7);
            bool sky = texture2D(tDepth, uv).x >= 0.999999;

            // cel: light settles into bands, with soft steps so gradients still read as paint
            float l = luma(p);
            float t = l * 6.0 - 0.5;
            float banded = (floor(t) + smoothstep(0.3, 0.7, fract(t)) + 0.5) / 6.0;
            p *= mix(1.0, clamp(banded / max(l, 0.02), 0.6, 1.5), (sky ? 0.2 : 0.45) * uComic * smoothstep(0.1, 0.24, l));

            // halftone: a tilted screen of dots, only in the shade and the darker sky
            vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy / (4.0 * unit);
            float spot = length(fract(g) - 0.5);
            float fine = 1.0 - smoothstep(220.0, 520.0, dist);      // none far away: it would only be noise
            if (sky) {
              float amount = 1.0 - smoothstep(0.34, 0.72, l);
              float r = 0.3 * sqrt(amount);
              p += vec3(0.042, 0.03, 0.055) * (1.0 - smoothstep(r - 0.1, r + 0.1, spot)) * amount * uComic * DOTS;
            } else {
              float shade = (1.0 - smoothstep(0.1, 0.34, l)) * fine;
              float r = 0.36 * sqrt(shade);
              p *= 1.0 - 0.12 * (1.0 - smoothstep(r - 0.13, r + 0.13, spot)) * step(0.01, shade) * uComic * DOTS;
              // hatching where the shade is deepest and close enough to draw
              float deep = (1.0 - smoothstep(0.05, 0.14, l)) * (1.0 - smoothstep(25.0, 70.0, dist));
              float stroke = abs(fract(dot(gl_FragCoord.xy, vec2(0.766, 0.643)) / (6.2 * unit)) - 0.5);
              p *= 1.0 - 0.12 * smoothstep(0.32, 0.44, stroke) * deep * uComic * DOTS;
            }

            // ink: silhouettes everywhere within reach, drawn just outside the shape so that
            // thin things such as the silk line keep their own colour; creases only up close
            float lx = (wl + wr - 2.0 * w0) / max(closest, 1e-7), ly = (wu + wd - 2.0 * w0) / max(closest, 1e-7);
            float ink = smoothstep(0.035, 0.11, max(lx, ly)) * (1.0 - smoothstep(170.0, 620.0, dist));
            ink = max(ink, smoothstep(0.0035, 0.011, max(abs(lx), abs(ly))) * step(max(abs(lx), abs(ly)), 0.03) * (1.0 - smoothstep(30.0, 110.0, dist)) * 0.7);
            p = mix(p, vec3(0.11, 0.045, 0.14), ink * 0.9 * uComic * INK);
          }
          col = pow(max(p, 0.0), vec3(2.2));
          float vig = smoothstep(1.02, 0.34, length(centre));
          col *= mix(vec3(0.74, 0.74, 0.86), vec3(1.0), vig);
          col = mix(col, vec3(0.75, 0.04, 0.16), uDanger * (1.0 - vig) * 0.8);
          col = mix(col, uFlashColor, uFlash);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
          // break up banding in the sky gradients
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        }`,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.composite);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  setQuality(q: Quality) {
    this.bloom = q !== 'low';
    this.levels = q === 'high' ? 3 : 2;
    this.uniforms.uSmear.value = q === 'low' ? 0 : 1;
    this.target.samples = q === 'high' ? 4 : q === 'medium' ? 2 : 0;
    this.target.dispose();
  }

  setSize(w: number, h: number) {
    this.target.setSize(w, h);
    this.mips.forEach(([a, b], i) => {
      const mw = Math.max(2, Math.round(w / LEVELS[i])), mh = Math.max(2, Math.round(h / LEVELS[i]));
      a.setSize(mw, mh);
      b.setSize(mw, mh);
    });
    this.uniforms.uRes.value.set(w, h);
  }

  private pass(mat: ShaderMaterial, out: WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(out);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(scene: Scene, camera: PerspectiveCamera) {
    const r = this.renderer;
    this.uniforms.uPlanes.value.set(camera.near, camera.far);
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    if (this.bloom) {
      let source = this.target;
      for (let i = 0; i < this.levels; i++) {
        const [a, b] = this.mips[i];
        if (i === 0) {
          this.bright.uniforms.tColor.value = source.texture;
          this.bright.uniforms.uTexel.value.set(1 / source.width, 1 / source.height);
          this.pass(this.bright, a);
        }
        // each level starts from the blurred one above it
        const from = i === 0 ? a : source;
        this.blur.uniforms.tColor.value = from.texture;
        this.blur.uniforms.uDir.value.set(1 / a.width, 0);
        this.pass(this.blur, b);
        this.blur.uniforms.tColor.value = b.texture;
        this.blur.uniforms.uDir.value.set(0, 1 / a.height);
        this.pass(this.blur, a);
        source = a;
      }
    }
    const u = this.uniforms;
    u.tColor.value = this.target.texture;
    u.tDepth.value = this.target.depthTexture;
    u.tBloomA.value = this.mips[0][0].texture;
    u.tBloomB.value = this.mips[1][0].texture;
    u.tBloomC.value = this.mips[this.levels - 1][0].texture;
    u.uBloom.value = this.bloom ? 0.78 : 0;
    this.pass(this.composite, null);
  }
}
