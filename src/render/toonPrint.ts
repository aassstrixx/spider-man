// What the 'toon' style does to the finished frame: the far distance is painted
// with a loose brush, its colour plates are printed out of register instead of
// being blurred as a lens would, lamps glow in dots, and (if asked) fine pen
// lines pick out near creases. Everything is anchored to the world, so nothing
// crawls when the camera turns, and sized against a 720p picture.
import { Matrix4, Vector3, type PerspectiveCamera } from 'three';

export const PRINT_UNIFORMS = () => ({
  uPlates: { value: 0 }, uBrush: { value: 0 }, uGlowDots: { value: 0 }, uLines: { value: 0 },
  /** how far the street itself is held in shade, so that it frames the washed distance */
  uStreetShade: { value: 0 },
  uInvViewProj: { value: new Matrix4() }, uEye: { value: new Vector3() },
  /** radians under one pixel of a 720p picture */
  uPixel: { value: 0.0015 },
});

export function setCamera(u: { uInvViewProj: { value: Matrix4 }; uEye: { value: Vector3 }; uPixel: { value: number } }, camera: PerspectiveCamera) {
  u.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
  u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
  u.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / 720 / camera.zoom;
}

export const PRINT_PARS = /* glsl */`
uniform float uPlates, uBrush, uGlowDots, uLines, uPixel, uStreetShade;
uniform mat4 uInvViewProj; uniform vec3 uEye;
vec3 worldAt(vec2 uv) {
  vec4 w = uInvViewProj * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
  return w.xyz / w.w;
}
float farAt(vec2 uv) { return texture2D(tDepth, uv).x >= 0.999999 ? 1e5 : length(worldAt(uv) - uEye); }
float hash3(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.27, 0.43)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
/** a point that stays with what is seen: the surface, or for the sky its direction */
vec3 anchorAt(vec2 uv, out float dist) {
  vec3 w = worldAt(uv);
  dist = length(w - uEye);
  if (texture2D(tDepth, uv).x >= 0.999999) { dist = 1000.0; return normalize(w - uEye) * 1000.0; }
  return w;
}
/** dabs of a brush about \`size\` 720p-pixels across, as a push in pixels */
vec2 brushAt(vec2 uv, float size) {
  float dist; vec3 at = anchorAt(uv, dist);
  float level = log2(max(dist, 1.0) * uPixel * size);
  float a = exp2(floor(level)), t = fract(level), b = a * 2.0;
  vec3 stretch = vec3(1.0, 1.8, 1.0);                     // strokes lie flat
  vec2 pa = vec2(noise3(at * stretch / a), noise3(at * stretch / a + 17.3));
  vec2 pb = vec2(noise3(at * stretch / b), noise3(at * stretch / b + 17.3));
  return mix(pa, pb, t) - 0.5;
}
/** a screen of dots stuck to what is seen */
float glowScreen(vec2 uv, float amount) {
  float dist; vec3 at = anchorAt(uv, dist);
  vec3 face = abs(at - uEye);
  if (texture2D(tDepth, uv).x < 0.999999) face = abs(cross(dFdx(at), dFdy(at)));
  vec2 q = face.y > max(face.x, face.z) ? at.xz : (face.x > face.z ? at.zy : at.xy);
  float level = log2(max(dist, 1.0) * uPixel * 6.0);
  float a = exp2(floor(level)), t = fract(level), b = a * 2.0;
  mat2 turn = mat2(0.9659, -0.2588, 0.2588, 0.9659);
  float r = 0.5 * sqrt(amount);
  float da = 1.0 - smoothstep(r - 0.17, r + 0.17, length(fract(turn * q / a) - 0.5));
  float db = 1.0 - smoothstep(r - 0.17, r + 0.17, length(fract(turn * q / b) - 0.5));
  return mix(da, db, t) * step(0.01, amount);
}
`;
