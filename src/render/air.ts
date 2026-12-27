// Light in the air. Two things, worked out together at a fraction of the screen:
// sun or moon shafts, found by walking each line of sight and asking the city's
// shade map whether that piece of air is lit; and the halo each lamp and screen
// throws into haze, rain and fog, which has a closed form along a straight ray.
import { Color, Matrix4, Vector3, Vector4, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import { GLSL_SHADE, shadeUniforms } from '../world/sunShade';
import { denoise } from './denoise';
import type { AirLight } from './lights';
import { buffer, draw, material } from './pass';

const march = (steps: number, lights: number) => material({
  ...shadeUniforms,
  tDepth: { value: null }, uUnproject: { value: new Matrix4() }, uView: { value: new Matrix4() }, uEye: { value: new Vector3() },
  uSunDir: { value: new Vector3() }, uSunCol: { value: new Color() }, uSunAir: { value: 0 }, uLampAir: { value: 0 },
  uLightAt: { value: Array.from({ length: lights }, () => new Vector4()) },
  uLightCol: { value: Array.from({ length: lights }, () => new Vector4()) },
  uCount: { value: 0 },
}, `
  ${GLSL_SHADE}
  uniform sampler2D tDepth; uniform mat4 uUnproject, uView; uniform vec3 uEye, uSunDir, uSunCol; uniform float uSunAir, uLampAir;
  uniform vec4 uLightAt[${lights}], uLightCol[${lights}]; uniform int uCount;
  varying vec2 vUv;
  void main(){
    float z = texture2D(tDepth, vUv).x;
    vec4 v = uUnproject * vec4(vUv * 2.0 - 1.0, min(z, 0.999999) * 2.0 - 1.0, 1.0);
    vec3 to = (uView * vec4(v.xyz / v.w, 1.0)).xyz - uEye;
    float len = z >= 0.999999 ? 900.0 : length(to);
    vec3 d = normalize(to);
    vec3 sum = vec3(0.0);
    if (uSunAir > 0.0) {
      float far = min(len, 260.0);
      float step_ = far / float(${steps});
      vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
      float turn = (mod(cell.x * 2.0 + cell.y * 3.0, 4.0) * 4.0 + mod(cell.x + cell.y * 2.0, 4.0) + 0.5) / 16.0;
      float lit = 0.0;
      for (int i = 0; i < ${steps}; i++) {
        vec3 p = uEye + d * (float(i) + turn) * step_;
        lit += sunReach(p) * exp(-max(p.y, 0.0) / 140.0);
      }
      // haze throws most light on towards the eye, so shafts show best against the sun
      float c = max(dot(d, uSunDir), 0.0);
      float phase = 0.3 + 0.35 * c * c + 1.7 * pow(c, 10.0);
      sum += uSunCol * lit * step_ * uSunAir * phase;
    }
    if (uLampAir > 0.0) {
      for (int i = 0; i < ${lights}; i++) {
        if (i >= uCount) break;
        vec3 l = uLightAt[i].xyz - uEye;
        float reach = uLightAt[i].w;
        float t0 = dot(l, d);
        float near = clamp(t0, 0.0, len);
        vec3 gap = l - d * near;
        float window = clamp(1.0 - dot(gap, gap) / (reach * reach), 0.0, 1.0);
        if (window <= 0.0) continue;
        float h = sqrt(max(dot(l, l) - t0 * t0, 0.25));
        // the integral of one over distance squared along the ray
        float glow = (atan((len - t0) / h) - atan(-t0 / h)) / h;
        if (uLightCol[i].w > 0.5) window *= smoothstep(-1.2, 1.6, gap.y);
        sum += uLightCol[i].rgb * glow * window * window * uLampAir;
      }
    }
    gl_FragColor = vec4(sum, 1.0);
  }`);

export interface AirState { sunDir: [number, number, number]; sun: Color; sunAir: number; lampAir: number }

export class Air {
  private raw = buffer('nearest');
  private out = buffer('linear');
  private steps = 12;
  private lights = 12;
  private scale = 0.25;
  private w = 2;
  private h = 2;
  private pass = march(12, 12);

  configure(scale: number, steps: number, lights: number) {
    this.scale = scale;
    if (steps !== this.steps || lights !== this.lights) {
      this.steps = steps;
      this.lights = lights;
      this.pass.dispose();
      this.pass = march(steps, lights);
    }
    this.setSize(this.w, this.h);
  }

  setSize(w: number, h: number) {
    this.w = w;
    this.h = h;
    const sw = Math.max(2, Math.round(w * this.scale)), sh = Math.max(2, Math.round(h * this.scale));
    this.raw.setSize(sw, sh);
    this.out.setSize(sw, sh);
  }

  get maxLights() { return this.lights; }

  render(renderer: WebGLRenderer, depth: Texture, camera: PerspectiveCamera, state: AirState, lights: AirLight[]): Texture {
    const u = this.pass.uniforms;
    u.tDepth.value = depth;
    u.uUnproject.value.copy(camera.projectionMatrixInverse);
    u.uView.value.copy(camera.matrixWorld);
    u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    u.uSunDir.value.set(...state.sunDir);
    u.uSunCol.value.copy(state.sun);
    u.uSunAir.value = state.sunAir;
    u.uLampAir.value = state.lampAir;
    const at = u.uLightAt.value as Vector4[], col = u.uLightCol.value as Vector4[];
    const n = Math.min(lights.length, this.lights);
    for (let i = 0; i < n; i++) {
      const l = lights[i];
      at[i].set(l.at.x, l.at.y, l.at.z, l.reach);
      col[i].set(l.color.r * l.weight, l.color.g * l.weight, l.color.b * l.weight, l.cone ? 1 : 0);
    }
    u.uCount.value = n;
    draw(renderer, this.pass, this.raw);
    denoise(renderer, this.raw.texture, depth, camera.near, camera.far, this.out);
    return this.out.texture;
  }
}

