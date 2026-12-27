// A small blur that respects edges, for the half-size passes that are drawn with
// a turning pattern of 4 × 4 pixels: it averages exactly one turn of the pattern.
import { Vector2, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { draw, material } from './pass';

const blur = material({ tColor: { value: null }, tDepth: { value: null }, uTexel: { value: new Vector2() }, uNearFar: { value: new Vector2(0.15, 4600) } }, `
  uniform sampler2D tColor, tDepth; uniform vec2 uTexel, uNearFar; varying vec2 vUv;
  float dist(vec2 uv){ return uNearFar.x * uNearFar.y / (uNearFar.y - texture2D(tDepth, uv).x * (uNearFar.y - uNearFar.x)); }
  void main(){
    float centre = dist(vUv);
    vec4 sum = vec4(0.0); float total = 0.0;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
      vec2 uv = vUv + (vec2(float(x), float(y)) - 1.5) * uTexel;
      float w = 1.0 / (0.04 + abs(dist(uv) - centre) / centre * 30.0);
      sum += texture2D(tColor, uv) * w; total += w;
    }
    gl_FragColor = sum / total;
  }`);

export function denoise(renderer: WebGLRenderer, source: Texture, depth: Texture, near: number, far: number, out: WebGLRenderTarget) {
  blur.uniforms.tColor.value = source;
  blur.uniforms.tDepth.value = depth;
  blur.uniforms.uNearFar.value.set(near, far);
  blur.uniforms.uTexel.value.set(1 / out.width, 1 / out.height);
  draw(renderer, blur, out);
}
