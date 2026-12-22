// Sun and moon shadows for the whole city at the cost of two texture reads. The light
// stands in only a few directions, so for each of them the height below which each spot of ground is in shade is computed
// once from the building volumes and stored as a small map.
import { DataTexture, LinearFilter, RedFormat, UnsignedByteType, Vector4 } from 'three';
import type { Box } from './layout';
import { SUN_DIRS } from './sky';

/** metres per texel, and the half extents of the mapped area */
const CELL = 4, HX = 1600, HZ = 1280;
const W = Math.ceil((HX * 2) / CELL), H = Math.ceil((HZ * 2) / CELL);

const make = () => {
  const t = new DataTexture(new Uint8Array(W * H), W, H, RedFormat, UnsignedByteType);
  t.minFilter = t.magFilter = LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
};
/** one map for each direction the sun or moon can stand in */
const maps = SUN_DIRS.map(make);

export const shadeUniforms = {
  uShade: { value: maps[3] },
  uShadeB: { value: maps[3] },
  uShadeMix: { value: 0 },
  uShadeRect: { value: new Vector4(-HX, -HZ, 1 / (W * CELL), 1 / (H * CELL)) },
};

export function bakeSunShade(boxes: Box[]) {
  const height = new Float32Array(W * H);
  for (const b of boxes) {
    const top = b.y0 + b.h;
    if (b.y0 > 30) { if (b.w * b.d < 100) continue; }
    const inset = b.shape ? 0.85 : 1;
    const x0 = Math.max(0, Math.round((b.x - (b.w * inset) / 2 + HX) / CELL)), x1 = Math.min(W, Math.round((b.x + (b.w * inset) / 2 + HX) / CELL));
    const z0 = Math.max(0, Math.round((b.z - (b.d * inset) / 2 + HZ) / CELL)), z1 = Math.min(H, Math.round((b.z + (b.d * inset) / 2 + HZ) / CELL));
    for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) height[j * W + i] = Math.max(height[j * W + i], top);
  }
  SUN_DIRS.forEach((dir, k) => sweep(height, dir, maps[k]));
}

/** sweep away from the light: each row inherits the shadow of the row before it */
function sweep(height: Float32Array, [sx, sy, sz]: [number, number, number], texture: DataTexture) {
  const data = texture.image.data as Uint8Array;
  const shade = new Float32Array(W * H);
  const step = 1 / Math.abs(sz);                       // cells travelled per row
  const shift = sx * step, drop = (sy / Math.hypot(sx, sz)) * Math.hypot(shift, 1) * CELL;
  const towards = sz < 0 ? -1 : 1;                     // row index nearer the light
  for (let n = 0; n < H; n++) {
    const j = towards < 0 ? n : H - 1 - n;
    const from = j + towards;
    if (from < 0 || from >= H) continue;
    for (let i = 0; i < W; i++) {
      const u = i + shift, i0 = Math.floor(u), f = u - i0;
      if (i0 < 0 || i0 >= W - 1) continue;
      const a = from * W + i0;
      const here = Math.max(height[a], shade[a]) * (1 - f) + Math.max(height[a + 1], shade[a + 1]) * f;
      shade[j * W + i] = Math.max(0, here - drop);
    }
  }
  for (let k = 0; k < data.length; k++) data[k] = Math.min(255, Math.round(shade[k]));
  texture.needsUpdate = true;
}

/** point the shade at the two directions the light is passing between */
export function setShade(from: number, to: number, mix: number) {
  shadeUniforms.uShade.value = maps[from];
  shadeUniforms.uShadeB.value = maps[to];
  shadeUniforms.uShadeMix.value = mix;
}

/** `sunReach(p)` is 1 where the moon can see the world point p, 0 in shadow */
export const GLSL_SHADE = `
#ifndef SUN_SHADE
#define SUN_SHADE
uniform sampler2D uShade; uniform sampler2D uShadeB; uniform float uShadeMix; uniform vec4 uShadeRect;
float sunReach(vec3 p){
  vec2 at = (p.xz - uShadeRect.xy) * uShadeRect.zw;
  float h = mix(texture2D(uShade, at).r, texture2D(uShadeB, at).r, uShadeMix) * 255.0;
  return smoothstep(h - 1.6, h + 1.6, p.y);
}
#endif
`;
