// Bloom of lit things only. The first pass keeps what is both bright and marked
// as shining (the scene's alpha, see glowMask.ts), then the picture is halved
// down and summed back up, which gives a tight halo inside a wide soft glow
// without the flicker of a single large blur.
import { AdditiveBlending, Vector2, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { buffer, draw, material } from './pass';

export class Bloom {
  private mips: WebGLRenderTarget[] = [];
  private count = 5;
  private start = 1;
  private w = 2;
  private h = 2;
  private prefilter = material({ tColor: { value: null }, uTexel: { value: new Vector2() }, uThreshold: { value: 0.8 } }, `
    uniform sampler2D tColor; uniform vec2 uTexel; uniform float uThreshold; varying vec2 vUv;
    vec4 pick(vec2 o){
      vec4 s = texture2D(tColor, vUv + o * uTexel);
      // (a NaN can never enter the chain)
      vec3 c = clamp(s.rgb, 0.0, 8.0);
      float l = max(c.r, max(c.g, c.b));
      c *= smoothstep(uThreshold, uThreshold + 0.55, l) * clamp(s.a, 0.0, 1.0);
      // weighted against single very bright pixels, which would otherwise sparkle
      float w = 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.35);
      return vec4(c * w, w);
    }
    void main(){
      vec4 s = pick(vec2(-1.0, -1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0, 1.0));
      gl_FragColor = vec4(s.rgb / max(s.w, 1e-4), 1.0);
    }`);
  private down = material({ tColor: { value: null }, uTexel: { value: new Vector2() } }, `
    uniform sampler2D tColor; uniform vec2 uTexel; varying vec2 vUv;
    vec3 t(float x, float y){ return texture2D(tColor, vUv + vec2(x, y) * uTexel).rgb; }
    void main(){
      vec3 c = t(0.0, 0.0) * 0.25;
      c += (t(-1.0, -1.0) + t(1.0, -1.0) + t(-1.0, 1.0) + t(1.0, 1.0)) * 0.125;
      c += (t(-2.0, 0.0) + t(2.0, 0.0) + t(0.0, -2.0) + t(0.0, 2.0)) * 0.0625;
      gl_FragColor = vec4(c, 1.0);
    }`);
  private up = material({ tColor: { value: null }, uTexel: { value: new Vector2() }, uWeight: { value: 1 } }, `
    uniform sampler2D tColor; uniform vec2 uTexel; uniform float uWeight; varying vec2 vUv;
    vec3 t(float x, float y){ return texture2D(tColor, vUv + vec2(x, y) * uTexel).rgb; }
    void main(){
      vec3 c = t(0.0, 0.0) * 4.0 + (t(-1.0, 0.0) + t(1.0, 0.0) + t(0.0, -1.0) + t(0.0, 1.0)) * 2.0
        + t(-1.0, -1.0) + t(1.0, -1.0) + t(-1.0, 1.0) + t(1.0, 1.0);
      gl_FragColor = vec4(c / 16.0 * uWeight, 1.0);
    }`);

  constructor() {
    this.up.blending = AdditiveBlending;
    this.up.transparent = true;
  }

  configure(levels: number, start: number) {
    this.count = levels;
    this.start = start;
    for (const t of this.mips) t.dispose();
    this.mips = Array.from({ length: levels }, () => buffer());
    this.setSize(this.w, this.h);
  }

  setSize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.mips.forEach((t, i) => t.setSize(Math.max(2, w >> (i + this.start)), Math.max(2, h >> (i + this.start))));
  }

  /** the glow of `source`, ready to be added to it */
  render(renderer: WebGLRenderer, source: WebGLRenderTarget, threshold: number): Texture {
    if (!this.mips.length) this.configure(this.count, this.start);
    const m = this.mips;
    this.prefilter.uniforms.tColor.value = source.texture;
    this.prefilter.uniforms.uTexel.value.set((this.start > 1 ? 1 : 0.5) / source.width, (this.start > 1 ? 1 : 0.5) / source.height);
    this.prefilter.uniforms.uThreshold.value = threshold;
    draw(renderer, this.prefilter, m[0]);
    for (let i = 1; i < m.length; i++) {
      this.down.uniforms.tColor.value = m[i - 1].texture;
      this.down.uniforms.uTexel.value.set(1 / m[i - 1].width, 1 / m[i - 1].height);
      draw(renderer, this.down, m[i]);
    }
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = m.length - 2; i >= 0; i--) {
      this.up.uniforms.tColor.value = m[i + 1].texture;
      this.up.uniforms.uTexel.value.set(1 / m[i + 1].width, 1 / m[i + 1].height);
      draw(renderer, this.up, m[i]);
    }
    renderer.autoClear = clear;
    return m[0].texture;
  }

  /** what the sum must be scaled by to stay the strength of one level */
  get norm() { return 1 / Math.max(1, this.count - 2.4); }
}
