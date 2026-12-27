// Sun and moon shadows for the city round the hero at the cost of two texture
// reads. The light stands in only a few directions, so for each of them the height
// below which each spot of ground is in shade is computed from the footprints
// and stored as a small map, laid out afresh as he moves on.
import { DataTexture, LinearFilter, RedFormat, UnsignedByteType, Vector4 } from 'three';
import { buildingsNear } from './city/data';
import { SUN_DIRS } from './sky';

/** metres per texel, the half extent of the mapped square, and how far one goes before it moves */
const CELL = 4, HALF = 800, STEP = 220;
const W = (HALF * 2) / CELL, H = W;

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
  uShadeRect: { value: new Vector4(-HALF, -HALF, 1 / (W * CELL), 1 / (H * CELL)) },
};

let centre: { x: number; z: number } | null = null;
/** the baking under way, a part to a frame */
let job: Generator<void, void> | null = null;
const height = new Float32Array(W * H), shade = new Float32Array(W * H);
/** the maps as they are being laid out, shown together when all are done */
const staged = SUN_DIRS.map(() => new Uint8Array(W * H));

/**
 * Bake the square round a point, unless the last one still serves. The first
 * time, and after a jump, all at once; on the move a part every frame.
 */
export function bakeSunShade(x: number, z: number) {
  const moved = centre ? Math.max(Math.abs(x - centre.x), Math.abs(z - centre.z)) : Infinity;
  if (moved >= STEP) {
    centre = { x: Math.round(x / CELL) * CELL, z: Math.round(z / CELL) * CELL };
    job = baking(centre);
    if (moved > STEP * 2) { while (!job.next().done); job = null; }
  }
  if (job?.next().done) job = null;
}

function* baking(at_: { x: number; z: number }): Generator<void, void> {
  const x0 = at_.x - HALF, z0 = at_.z - HALF;
  height.fill(0);
  const xs: number[] = [];
  let done = 0;
  for (const b of buildingsNear(at_.x, at_.z, HALF)) {
    if (++done % 400 === 0) yield;
    const ring = b.ring;
    const from = Math.max(0, Math.round((b.z0 - z0) / CELL)), to = Math.min(H, Math.round((b.z1 - z0) / CELL));
    for (let j = from; j < to; j++) {
      const at = z0 + (j + 0.5) * CELL;
      xs.length = 0;
      for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const a = ring[i], c = ring[k];
        if ((a[1] > at) !== (c[1] > at)) xs.push(a[0] + ((at - a[1]) / (c[1] - a[1])) * (c[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let n = 0; n + 1 < xs.length; n += 2) {
        for (let i = Math.max(0, Math.round((xs[n] - x0) / CELL)), end = Math.min(W, Math.round((xs[n + 1] - x0) / CELL)); i < end; i++) {
          height[j * W + i] = Math.max(height[j * W + i], b.h);
        }
      }
    }
  }
  for (let k = 0; k < SUN_DIRS.length; k++) {
    yield;
    sweep(SUN_DIRS[k], staged[k]);
  }
  yield;
  shadeUniforms.uShadeRect.value.set(x0, z0, 1 / (W * CELL), 1 / (H * CELL));
  maps.forEach((map, k) => {
    (map.image.data as Uint8Array).set(staged[k]);
    map.needsUpdate = true;
  });
}

/** sweep away from the light: each row inherits the shadow of the row before it */
function sweep([sx, sy, sz]: [number, number, number], data: Uint8Array) {
  shade.fill(0);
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
  // (the rim is left lit: beyond the square the map is read from its edge)
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) data[j * W + i] = Math.min(255, Math.round(shade[j * W + i]));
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
