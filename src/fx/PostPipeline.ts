// One composite pass gives the game its printed-poster look: ink outlines from
// depth, hatching in the shadows, paper grain, speed lines and print misalignment.
import {
  Color, DepthTexture, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, Scene,
  ShaderMaterial, Vector2, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import type { Quality } from '../core/Settings';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class PostPipeline {
  private target: WebGLRenderTarget;
  private blurA: WebGLRenderTarget;
  private blurB: WebGLRenderTarget;
  private quad: Mesh;
  private quadScene = new Scene();
  private quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private bloom = true;
  readonly uniforms = {
    tColor: { value: null as unknown }, tDepth: { value: null as unknown }, tBloom: { value: null as unknown },
    uRes: { value: new Vector2(1, 1) }, uNear: { value: 0.1 }, uFar: { value: 2600 }, uTime: { value: 0 },
    uSpeed: { value: 0 }, uFlash: { value: 0 }, uFlashColor: { value: new Color('#ffffff') }, uBloom: { value: 0.7 },
    uInk: { value: 1 }, uCamo: { value: 0 }, uCamoCentre: { value: new Vector2(0.5, 0.45) }, uFreeze: { value: 0 }, uDanger: { value: 0 },
  };
  private composite: ShaderMaterial;
  private bright: ShaderMaterial;
  private blur: ShaderMaterial;

  constructor(private renderer: WebGLRenderer) {
    this.target = new WebGLRenderTarget(2, 2, { type: HalfFloatType, samples: 4 });
    this.target.depthTexture = new DepthTexture(2, 2);
    const small = () => new WebGLRenderTarget(2, 2, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    this.blurA = small();
    this.blurB = small();
    this.bright = new ShaderMaterial({
      uniforms: { tColor: { value: null } }, vertexShader: VERT, depthTest: false,
      fragmentShader: 'uniform sampler2D tColor; varying vec2 vUv; void main(){ vec3 c = texture2D(tColor, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.82, 1.3, l), 1.0); }',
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
        uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tBloom; uniform vec2 uRes;
        uniform float uNear, uFar, uTime, uSpeed, uFlash, uBloom, uInk, uCamo, uFreeze, uDanger;
        uniform vec3 uFlashColor; uniform vec2 uCamoCentre;
        varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float lin(vec2 uv){ float d = texture2D(tDepth, uv).x; return (uNear * uFar) / (uFar - d * (uFar - uNear)); }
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
          // misregistration: colour plates drift apart towards the edges at speed
          vec2 off = centre * (uSpeed * 0.011 + uFreeze * 0.006) * dot(centre, centre) * 4.0;
          vec3 col = vec3(texture2D(tColor, uv - off).r, texture2D(tColor, uv).g, texture2D(tColor, uv + off).b);

          // ink outlines from depth discontinuities
          vec2 px = 1.25 / uRes * max(1.0, uRes.y / 900.0);
          float d = lin(uv);
          float l = lin(uv - vec2(px.x, 0.0)), r = lin(uv + vec2(px.x, 0.0)), t = lin(uv + vec2(0.0, px.y)), b = lin(uv - vec2(0.0, px.y));
          float lap = abs(l + r - 2.0 * d) + abs(t + b - 2.0 * d);
          float edge = smoothstep(0.035, 0.09, lap / d) * (1.0 - smoothstep(180.0, 520.0, d)) * uInk;
          col = mix(col, vec3(0.035, 0.02, 0.09), edge * 0.9);

          col += texture2D(tBloom, uv).rgb * uBloom;

          // shadows: diagonal hatching deepening into crossed lines
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec2 fc = gl_FragCoord.xy;
          float near = 1.0 - smoothstep(60.0, 260.0, d);
          float h1 = step(0.72, fract((fc.x + fc.y) / 7.0));
          float h2 = step(0.72, fract((fc.x - fc.y) / 7.0));
          col *= 1.0 - near * (h1 * (1.0 - smoothstep(0.03, 0.11, lum)) * 0.3 + h2 * (1.0 - smoothstep(0.01, 0.04, lum)) * 0.25);
          // halftone dots in the mid-tones
          vec2 cell = fract(mat2(0.966, -0.259, 0.259, 0.966) * fc / 6.0) - 0.5;
          float dotm = 1.0 - smoothstep(0.2, 0.34, length(cell));
          col *= 1.0 + (dotm - 0.25) * 0.16 * smoothstep(0.08, 0.25, lum) * (1.0 - smoothstep(0.45, 0.7, lum));

          // speed lines
          if (uSpeed > 0.02) {
            float ang = atan(centre.y, centre.x * aspect);
            float seg = floor(ang * 38.0);
            float flick = h(vec2(seg, floor(uTime * 14.0)));
            float rad = length(centre * vec2(aspect, 1.0));
            float line = step(0.9, flick) * step(abs(fract(ang * 38.0) - 0.5), 0.12 * smoothstep(0.35, 0.9, rad));
            col = mix(col, vec3(1.0, 0.96, 0.9), line * smoothstep(0.42, 0.8, rad) * uSpeed * 0.7);
          }
          // paper grain, vignette, hit flash, danger tint, freeze frame
          col *= 0.965 + 0.07 * h(floor(fc / 1.5) + fract(uTime * 3.0) * 17.0);
          float vig = smoothstep(1.05, 0.35, length(centre));
          col *= mix(0.74, 1.0, vig);
          col = mix(col, vec3(0.75, 0.04, 0.16), uDanger * (1.0 - vig) * 0.8);
          if (uFreeze > 0.0) {
            float g = dot(col, vec3(0.299, 0.587, 0.114));
            vec3 poster = mix(vec3(0.09, 0.03, 0.24), vec3(1.0, 0.82, 0.55), floor(sqrt(g) * 4.0 + dotm * 0.6) / 4.0);
            col = mix(col, poster, uFreeze * 0.75);
          }
          col = mix(col, uFlashColor, uFlash);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.composite);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  setQuality(q: Quality) {
    this.bloom = q !== 'low';
    this.target.samples = q === 'high' ? 4 : q === 'medium' ? 2 : 0;
    this.target.dispose();
  }

  setSize(w: number, h: number) {
    this.target.setSize(w, h);
    this.blurA.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.blurB.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
    this.uniforms.uRes.value.set(w, h);
  }

  private pass(mat: ShaderMaterial, out: WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(out);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  render(scene: Scene, camera: PerspectiveCamera) {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    if (this.bloom) {
      this.bright.uniforms.tColor.value = this.target.texture;
      this.pass(this.bright, this.blurA);
      const w = this.blurA.width, h = this.blurA.height;
      for (let i = 0; i < 2; i++) {
        this.blur.uniforms.tColor.value = this.blurA.texture;
        this.blur.uniforms.uDir.value.set((1 + i) / w, 0);
        this.pass(this.blur, this.blurB);
        this.blur.uniforms.tColor.value = this.blurB.texture;
        this.blur.uniforms.uDir.value.set(0, (1 + i) / h);
        this.pass(this.blur, this.blurA);
      }
    }
    const u = this.uniforms;
    u.tColor.value = this.target.texture;
    u.tDepth.value = this.target.depthTexture;
    u.tBloom.value = this.blurA.texture;
    u.uBloom.value = this.bloom ? 0.75 : 0;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    this.pass(this.composite, null);
  }
}
