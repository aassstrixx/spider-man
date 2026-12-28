// Нико's head: the sculpted face with large eyes, brows, a swept crop of short
// curls, and the smooth skin-tight mask that covers them.
import { BONE_INDEX, type Vec3 } from '../src/character/rig';
import { carve, cone, ellipsoid, fieldDist, type Prim } from './sdf';
import type { Surface, Vert } from './body';
import { add, collarY, cross, gradient, headSkin, keep, mul, neckPrims, perp, sculpt, smoothstep, sub, unit } from './hero';

const SIDES = [1, -1] as const;
const EYE_X = 0.0325, EYE_Y = 1.6705, EYE_Z = 0.0682, EYE_R = 0.0148, LID_R = 0.0166;
const EYE_W = 0.014;
const eyeCentre = (s: number): Vec3 => [EYE_X * s, EYE_Y, EYE_Z];

/** almond opening of the eyelids, in eye-local coordinates (dx > 0 = toward the ear) */
const openHalf = (dx: number) => Math.max(0, 1 - (dx / EYE_W) ** 2);
const lidUpper = (dx: number) => 0.13 * dx + 0.0055 * openHalf(dx) ** 0.7;
const lidLower = (dx: number) => 0.11 * dx - 0.0052 * openHalf(dx);

/** eyeball-hugging lids: a shell of skin with the almond cut out of its front */
function lids(s: number): Prim {
  const c = eyeCentre(s), R = LID_R;
  return {
    bone: 'head', k: 0.0042,
    min: [c[0] - R - 0.005, c[1] - R - 0.005, c[2] - R - 0.005],
    max: [c[0] + R + 0.005, c[1] + R + 0.005, c[2] + R + 0.005],
    dist(x, y, z) {
      const dx = (x - c[0]) * s, dy = y - c[1], dz = z - c[2];
      const ball = Math.hypot(x - c[0], dy, dz) - R;
      const open = Math.max(dy - lidUpper(dx), lidLower(dx) - dy, Math.abs(dx) - EYE_W, -dz + 0.004);
      return Math.max(ball, -open);
    },
  };
}

const chain = (pts: Vec3[], radii: number[], k: number): Prim[] => pts.slice(1).map((p, i) => cone('head', pts[i], p, radii[i], radii[i + 1], k));

const LIP_UPPER = (s: number): Vec3[] => [[0, 1.6124, 0.0948], [0.0075 * s, 1.6138, 0.0945], [0.0215 * s, 1.6086, 0.0848]];
const LIP_LOWER = (s: number): Vec3[] => [[0, 1.6012, 0.0925], [0.0095 * s, 1.6016, 0.0915], [0.0205 * s, 1.6062, 0.0838]];
const MOUTH = (s: number): Vec3[] => [[0, 1.6075, 0.099], [0.011 * s, 1.6073, 0.0958], [0.0235 * s, 1.6078, 0.0845]];
const lipPrims = (): Prim[] => SIDES.flatMap((s) => [
  ...chain(LIP_UPPER(s), [0.0039, 0.0042, 0.0022], 0.006),
  ...chain(LIP_LOWER(s), [0.0051, 0.0047, 0.0023], 0.006),
]);

/** the bare face */
export function facePrims(): Prim[] {
  const out: Prim[] = [
    ellipsoid('head', [0, 1.708, -0.012], [0.0778, 0.082, 0.0945], 0.02), // cranium
    ellipsoid('head', [0, 1.683, -0.028], [0.067, 0.07, 0.071], 0.03), // occiput
    ellipsoid('head', [0, 1.708, 0.034], [0.062, 0.054, 0.056], 0.025), // forehead
    ellipsoid('head', [0, 1.645, 0.033], [0.056, 0.056, 0.056], 0.03), // mid face
    ellipsoid('head', [0, 1.607, 0.046], [0.039, 0.035, 0.041], 0.028), // muzzle
    ellipsoid('head', [0, 1.5815, 0.074], [0.022, 0.017, 0.019], 0.017), // chin
  ];
  for (const s of SIDES) {
    out.push(
      ellipsoid('head', [0.0435 * s, 1.65, 0.048], [0.025, 0.02, 0.028], 0.024), // cheekbone
      ellipsoid('head', [0.031 * s, 1.623, 0.05], [0.0255, 0.026, 0.023], 0.03), // cheek
      cone('head', [0.0505 * s, 1.619, 0.004], [0.0145 * s, 1.578, 0.07], 0.0155, 0.0128, 0.03), // jaw line
      cone('head', [0.058 * s, 1.655, -0.006], [0.053 * s, 1.618, 0.002], 0.013, 0.014, 0.034), // back of the jaw
      cone('head', [0.011 * s, 1.6905, 0.0825], [0.053 * s, 1.6895, 0.0655], 0.0088, 0.0068, 0.016), // brow ridge
    );
  }
  out.push(...neckPrims());
  for (const s of SIDES) {
    out.push(carve(ellipsoid('head', [EYE_X * s, EYE_Y + 0.0012, 0.0925], [0.0215, 0.0148, 0.0195], 0.012)));
  }
  for (const s of SIDES) out.push(lids(s));
  for (const s of SIDES) {
    // upper lid crease
    const crease = [-0.013, -0.005, 0.005, 0.013].map((dx): Vec3 => [(EYE_X + dx) * s, EYE_Y + 0.0116 - dx * dx * 22 + dx * 0.11, 0.0845 - Math.max(0, dx) * 0.25]);
    out.push(...chain(crease, [0.0009, 0.0012, 0.0012, 0.0009], 0.0035).map(carve));
  }
  // nose: bridge, tip, wings, nostrils
  out.push(
    ...chain([[0, 1.684, 0.082], [0, 1.664, 0.092], [0, 1.6455, 0.1055]], [0.0062, 0.0064, 0.0078], 0.012),
    ellipsoid('head', [0, 1.6405, 0.1045], [0.0098, 0.0092, 0.0098], 0.008),
  );
  for (const s of SIDES) {
    out.push(
      ellipsoid('head', [0.0112 * s, 1.637, 0.096], [0.0086, 0.0074, 0.009], 0.0065),
      carve(ellipsoid('head', [0.0064 * s, 1.6308, 0.1015], [0.0042, 0.0028, 0.0058], 0.003)),
    );
  }
  out.push(...lipPrims());
  for (const s of SIDES) out.push(...chain(MOUTH(s), [0.00135, 0.0014, 0.0011], 0.0024).map(carve));
  out.push(carve(cone('head', [0, 1.6295, 0.1025], [0, 1.6185, 0.1005], 0.0022, 0.0022, 0.004))); // philtrum
  // ears: shell, rim, hollow and lobe
  for (const s of SIDES) {
    const e = (x: number, y: number, z: number): Vec3 => [(x - 0.0028) * s, y, z];
    out.push(
      ellipsoid('head', e(0.0778, 1.662, -0.01), [0.0062, 0.029, 0.0175], 0.008),
      ...chain([e(0.0795, 1.6615, 0.0045), e(0.083, 1.683, 0.0015), e(0.086, 1.69, -0.012), e(0.0865, 1.678, -0.0245), e(0.0835, 1.657, -0.022), e(0.0795, 1.641, -0.009)],
        [0.0036, 0.0036, 0.0038, 0.0038, 0.0035, 0.0036], 0.004),
      ellipsoid('head', e(0.0778, 1.6365, -0.002), [0.0058, 0.0088, 0.0078], 0.006),
      carve(ellipsoid('head', e(0.089, 1.661, -0.0075), [0.0078, 0.0145, 0.0095], 0.004)),
      ellipsoid('head', e(0.0795, 1.6585, 0.0045), [0.0042, 0.0065, 0.0042], 0.0035), // tragus
    );
  }
  return out;
}

/** the same head seen through tight latex: every form softened, nothing added */
export function maskPrims(): Prim[] {
  const out: Prim[] = [
    ellipsoid('head', [0, 1.709, -0.011], [0.0795, 0.083, 0.095], 0.025),
    ellipsoid('head', [0, 1.683, -0.028], [0.069, 0.071, 0.072], 0.035),
    ellipsoid('head', [0, 1.7, 0.03], [0.065, 0.058, 0.06], 0.035),
    ellipsoid('head', [0, 1.65, 0.03], [0.061, 0.06, 0.062], 0.045),
    ellipsoid('head', [0, 1.61, 0.042], [0.041, 0.042, 0.048], 0.045),
    ellipsoid('head', [0, 1.5815, 0.069], [0.023, 0.018, 0.019], 0.022), // chin
    ...chain([[0, 1.674, 0.083], [0, 1.646, 0.0945]], [0.0064, 0.0076], 0.018), // nose
    // the cloth is drawn tight from the nose to the chin: one line, no hollow under either
    ...chain([[0, 1.646, 0.0945], [0, 1.622, 0.0885], [0, 1.601, 0.083], [0, 1.581, 0.0752]], [0.0076, 0.0082, 0.0092, 0.0095], 0.014),
  ];
  for (const s of SIDES) {
    out.push(
      cone('head', [0.0505 * s, 1.62, 0.004], [0.015 * s, 1.579, 0.07], 0.0155, 0.0128, 0.03), // jaw line
      ellipsoid('head', [0.038 * s, 1.647, 0.064], [0.02, 0.012, 0.018], 0.022), // cheekbone
      ellipsoid('head', [0.0755 * s, 1.661, -0.01], [0.0062, 0.022, 0.015], 0.02),
      cone('head', [0.01 * s, 1.691, 0.076], [0.049 * s, 1.69, 0.06], 0.0105, 0.008, 0.02), // brow
      carve(ellipsoid('head', [0.032 * s, 1.671, 0.101], [0.019, 0.0105, 0.013], 0.014)), // eye socket
    );
  }
  out.push(...neckPrims());
  return out;
}

export function maskSurface(): { surface: Surface; prims: Prim[] } {
  const prims = maskPrims();
  const surface = sculpt(prims, {
    voxel: 0.0028, target: 10000, smoothing: 6, skin: headSkin,
    maxEdge: (_x, y) => (y < 1.57 ? 0.011 : 0.016),
  });
  keep(surface, (p) => p[1] - collarY(p) + 0.0022);
  return { surface, prims };
}

// ---------------------------------------------------------------- painting
export type RGB = [number, number, number];
export const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const SKIN = hex('#8c553a'), HAIR = hex('#17100d');
const BLUSH = hex('#984a34'), LIP = hex('#74342e'), LIP_DARK = hex('#2a1012'), SHADE = hex('#5f3326'), LIGHT = hex('#a66a48');

const segDist = (p: Vec3, a: Vec3, b: Vec3) => {
  const ab = sub(b, a), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
  return Math.hypot(...sub(p, add(a, mul(ab, t))));
};
const chainDist = (p: Vec3, pts: Vec3[]) => Math.min(...pts.slice(1).map((q, i) => segDist(p, pts[i], q)));

/** hairline height around the head; azimuth 0 = forehead, PI = nape */
const LINE: [number, number][] = [[0, 1.743], [0.35, 1.7455], [0.65, 1.7405], [0.95, 1.718], [1.14, 1.679], [1.27, 1.677], [1.36, 1.7], [1.7, 1.701], [1.95, 1.675], [2.35, 1.643], [3.15, 1.63]];
export function hairline(p: Vec3): number {
  const az = Math.atan2(Math.abs(p[0]), p[2] + 0.012);
  let i = 0;
  while (i < LINE.length - 2 && az > LINE[i + 1][0]) i++;
  const [a0, y0] = LINE[i], [a1, y1] = LINE[i + 1];
  return y0 + (y1 - y0) * smoothstep(a0, a1, az);
}

export function browPoint(s: number, t: number): Vec3 {
  return [(0.0105 + 0.048 * t) * s, 1.6912 + Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.62) * 0.0046 - t * t * 0.0022, 0];
}

/** smooth per-vertex skin colouring: warmth, lips, soft shadows, scalp */
export function skinColor(p: Vec3, base: RGB = SKIN, brow: RGB = HAIR): RGB {
  const [x, y, z] = p, ax = Math.abs(x);
  let c = SKIN;
  const blob = (cx: number, cy: number, cz: number, r: number) => Math.exp(-(((ax - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (r * r)));
  c = mix(c, BLUSH, 0.55 * blob(0.042, 1.645, 0.072, 0.022) + 0.5 * blob(0, 1.638, 0.112, 0.014) + 0.5 * blob(0.084, 1.662, -0.008, 0.022));
  c = mix(c, LIGHT, 0.5 * blob(0, 1.722, 0.088, 0.034) + 0.35 * blob(0, 1.67, 0.096, 0.012));
  c = mix(c, SHADE, Math.min(1, 0.55 * blob(0.03, 1.684, 0.082, 0.012) + 0.3 * blob(0.028, 1.6565, 0.083, 0.01) + 0.9 * blob(0.0064, 1.6305, 0.101, 0.0048)
    + 0.75 * blob(0.0105, 1.657, 0.092, 0.0075) + 0.8 * blob(0.004, 1.628, 0.104, 0.006) + 0.5 * blob(0, 1.591, 0.09, 0.009)));
  c = mix(c, LIGHT, 0.7 * blob(0, 1.655, 0.104, 0.0065));
  if (z > 0.06 && y > 1.588 && y < 1.626) {
    let lip = 1e9, seam = 1e9;
    for (const s of SIDES) {
      lip = Math.min(lip, chainDist(p, LIP_UPPER(s)) - 0.0039, chainDist(p, LIP_LOWER(s)) - 0.0047);
      seam = Math.min(seam, chainDist(p, MOUTH(s)));
    }
    c = mix(c, LIP, smoothstep(0.0022, -0.0004, lip));
    c = mix(c, LIP_DARK, 0.8 * smoothstep(0.0036, 0.0013, seam));
    c = mix(c, LIGHT, 0.45 * blob(0, 1.601, 0.098, 0.006));
  }
  // lash line along the lids
  for (const s of SIDES) {
    const dx = (x - EYE_X * s) * s, dy = y - EYE_Y;
    if (z > 0.072 && Math.abs(dx) < 0.0158) {
      const up = Math.abs(dy - lidUpper(dx)), low = Math.abs(dy - lidLower(dx));
      c = mix(c, HAIR, 0.9 * smoothstep(0.0028, 0.0011, up));
      c = mix(c, SHADE, 0.6 * smoothstep(0.0017, 0.0006, low));
    }
  }
  // soft base under the brows
  if (z > 0.05 && y > 1.675 && y < 1.71) {
    let d = 1e9;
    for (const s of SIDES) for (let i = 0; i <= 10; i++) {
      const b = browPoint(s, i / 10);
      d = Math.min(d, Math.hypot(x - b[0], y - b[1]) + (i > 7 ? 0.0006 : 0));
    }
    c = mix(c, brow, 0.66 * smoothstep(0.005, 0.0018, d));
  }
  // cropped scalp under the curls
  const earD = Math.hypot(ax - 0.08, y - 1.662, z + 0.01);
  c = mix(c, brow, 0.94 * smoothstep(-0.006, 0.006, y - hairline(p)) * smoothstep(0.022, 0.032, earD));
  // carry the painted variations over to whatever the base tone is
  return c.map((v, i) => Math.max(0, Math.min(1, v + base[i] - SKIN[i]))) as RGB;
}

export function faceSurface(target = 19000): { surface: Surface; prims: Prim[] } {
  const prims = facePrims();
  const surface = sculpt(prims, {
    voxel: 0.0018, target, smoothing: 1, skin: headSkin,
    // dense over the features, coarser on the scalp and neck
    maxEdge: (x, y, z) => {
      if (z > 0.06 && y > 1.59 && y < 1.7 && Math.abs(x) < 0.05) return 0.0036;
      if (Math.abs(x) > 0.07 && y > 1.62 && y < 1.7) return 0.0055;
      return y < 1.58 || z < 0.02 ? 0.012 : 0.008;
    },
  });
  keep(surface, (p) => p[1] - collarY(p) + 0.026);
  // tuck the neck just inside the collar of the suit
  for (const v of surface.verts) {
    const under = smoothstep(0.004, -0.004, v.p[1] - collarY(v.p));
    if (under > 0) v.p = sub(v.p, mul(v.n, 0.0024 * under));
  }
  return { surface, prims };
}

// ---------------------------------------------------------------- eyes, brows, curls
const HEAD = { bones: [BONE_INDEX.head, 0, 0, 0], weights: [1, 0, 0, 0] };
const vert = (p: Vec3, n: Vec3): Vert => ({ p, n, bones: HEAD.bones.slice(), weights: HEAD.weights.slice() });

export interface Painted { surface: Surface; color: RGB }

/** eyeballs built ring by ring so iris and pupil have crisp edges */
export function eyes(): Painted[] {
  const bands: [number, number, RGB, RGB][] = [
    [0, 0.24, hex('#0b0706'), hex('#0b0706')], // pupil
    [0.24, 0.41, hex('#8a4a20'), hex('#62331a')], // inner iris
    [0.41, 0.56, hex('#4f2a14'), hex('#2e170c')],
    [0.56, 0.63, hex('#1d0f09'), hex('#1d0f09')], // limbal ring
    [0.63, 0.95, hex('#e7ddd3'), hex('#d5c4bb')],
    [0.95, 2.2, hex('#d5c4bb'), hex('#a88880')],
  ];
  const out: Painted[] = [];
  const N = 28;
  for (const s of SIDES) {
    const c = eyeCentre(s);
    const axis = unit([-0.035 * s, -0.01, 1]);
    const u = unit(cross([0, 1, 0], axis)), v = cross(axis, u);
    const at = (theta: number, phi: number): Vert => {
      const n = add(add(mul(axis, Math.cos(theta)), mul(u, Math.sin(theta) * Math.cos(phi))), mul(v, Math.sin(theta) * Math.sin(phi)));
      return vert(add(c, mul(n, EYE_R)), n);
    };
    for (const [t0, t1, inner, outer] of bands) {
      const steps = t1 - t0 > 0.5 ? 6 : 1;
      for (let k = 0; k < steps; k++) {
        const a = t0 + ((t1 - t0) * k) / steps, b = t0 + ((t1 - t0) * (k + 1)) / steps;
        const surf: Surface = { verts: [], tris: [] };
        for (let i = 0; i < N; i++) surf.verts.push(at(a, (i / N) * Math.PI * 2), at(b, (i / N) * Math.PI * 2));
        for (let i = 0; i < N; i++) {
          const p = i * 2, q = ((i + 1) % N) * 2;
          if (a > 0) surf.tris.push(p, p + 1, q);
          surf.tris.push(q, p + 1, q + 1);
        }
        out.push({ surface: surf, color: mix(inner, outer, (k + 0.5) / steps) });
      }
    }
  }
  return out;
}

/** small catchlights that keep the eyes alive at night */
export function glints(): Surface[] {
  return SIDES.map((s) => {
    const n = unit([0.22 - 0.03 * s, 0.24, 1]);
    const c = add(eyeCentre(s), mul(n, EYE_R + 0.00025));
    const u = unit(cross([0, 1, 0], n)), v = cross(n, u);
    const surf: Surface = { verts: [vert(c, n)], tris: [] };
    for (let i = 0; i < 8; i++) surf.verts.push(vert(add(c, add(mul(u, Math.cos((i / 8) * Math.PI * 2) * 0.0009), mul(v, Math.sin((i / 8) * Math.PI * 2) * 0.0009))), n));
    for (let i = 0; i < 8; i++) surf.tris.push(0, 1 + i, 1 + ((i + 1) % 8));
    return surf;
  });
}

/** a tapered tube along a path; used for brow hairs and curls */
export function strand(path: Vec3[], radius: (t: number) => number, sides: number, out: Surface = { verts: [], tris: [] }): Surface {
  const base = out.verts.length;
  const n = path.length;
  let ref: Vec3 = [0.3, 0.9, 0.2];
  for (let i = 0; i < n; i++) {
    const dir = unit(sub(path[Math.min(n - 1, i + 1)], path[Math.max(0, i - 1)]));
    let u = cross(ref, dir);
    if (Math.hypot(...u) < 1e-4) u = cross([1, 0, 0], dir);
    u = unit(u);
    const v = cross(dir, u);
    ref = cross(dir, u);
    ref = v;
    const r = radius(i / (n - 1));
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const nor = add(mul(u, Math.cos(a)), mul(v, Math.sin(a)));
      out.verts.push(vert(add(path[i], mul(nor, r)), nor));
    }
  }
  for (let i = 0; i + 1 < n; i++) for (let k = 0; k < sides; k++) {
    const a = base + i * sides + k, b = base + i * sides + ((k + 1) % sides), c = a + sides, d = b + sides;
    out.tris.push(a, b, c, b, d, c);
  }
  return out;
}

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** march from in front of the face back onto the skin */
function onSkin(prims: Prim[], x: number, y: number): Vec3 {
  let z = 0.16;
  for (let k = 0; k < 400; k++) {
    const d = fieldDist(prims, x, y, z);
    if (d < 0.0002) break;
    z -= Math.min(Math.max(d, 0.0002), 0.006);
  }
  return [x, y, z];
}

export function brows(prims: Prim[]): Surface {
  const rand = seeded(91);
  const out: Surface = { verts: [], tris: [] };
  for (const s of SIDES) for (let i = 0; i < 130; i++) {
    const t = (i + rand() * 0.8) / 130;
    const b = browPoint(s, t);
    const width = 0.0086 * (1 - 0.62 * t);
    const a = onSkin(prims, b[0] + (rand() - 0.5) * 0.002 * s, b[1] + (rand() - 0.62) * width);
    const lean = 0.75 - t * 1.25; // inner hairs stand up, outer ones sweep down and out
    const tip = onSkin(prims, a[0] + s * 0.0058 * Math.cos(lean), a[1] + 0.0058 * Math.sin(lean));
    const lift = (p: Vec3, h: number): Vec3 => add(p, mul(gradient(prims, p), h));
    const mid: Vec3 = [(a[0] + tip[0]) / 2, (a[1] + tip[1]) / 2, (a[2] + tip[2]) / 2];
    strand([lift(a, 0.0001), lift(mid, 0.0011), lift(tip, 0.0007)], (q) => 0.00082 * (1 - q * 0.8), 3, out);
  }
  return out;
}

// ---------------------------------------------------------------- hair shape
/** the designed silhouette of the crop: faded sides, a crest swept to one side */
export function hairPrims(): Prim[] {
  return [
    ellipsoid('head', [0, 1.712, -0.013], [0.0828, 0.087, 0.0995], 0.01),
    ellipsoid('head', [-0.006, 1.781, 0.006], [0.068, 0.041, 0.075], 0.022),
    ellipsoid('head', [-0.026, 1.792, 0.048], [0.046, 0.032, 0.043], 0.018),
    ellipsoid('head', [0.012, 1.772, -0.05], [0.064, 0.038, 0.058], 0.026),
  ];
}

const scalp = (p: Vec3) => Math.min(p[1] - hairline(p) - 0.001, Math.hypot(Math.abs(p[0]) - 0.08, p[1] - 1.662, p[2] + 0.01) - 0.03);

/** the solid under the curls, roughened so light breaks up on it */
export function hairMass(): Surface {
  const out = sculpt(hairPrims(), { voxel: 0.0042, target: 3600, smoothing: 2, maxEdge: () => 0.014 });
  keep(out, scalp);
  for (const v of out.verts) {
    const [x, y, z] = v.p;
    const bump = (k: number) => Math.sin(x * 610 + k) * Math.sin(y * 670 + k * 2.3) * Math.sin(z * 590 + k * 4.1);
    const grown = smoothstep(0, 0.02, y - hairline(v.p));
    v.p = add(v.p, mul(v.n, 0.0026 * grown * bump(1) - 0.0022 * (1 - grown)));
    v.n = unit(add(v.n, [0.8 * bump(2), 0.8 * bump(3), 0.8 * bump(5)]));
    v.bones = HEAD.bones.slice();
    v.weights = HEAD.weights.slice();
  }
  return out;
}

/** tight coils in chunky clumps over the hair shape */
export function curls(mass: Surface, count: number): { surface: Surface; color: number }[] {
  const rand = seeded(17);
  const tris: { a: Vec3; b: Vec3; c: Vec3; na: Vec3; nb: Vec3; nc: Vec3; area: number }[] = [];
  let total = 0;
  for (let i = 0; i < mass.tris.length; i += 3) {
    const [va, vb, vc] = [mass.verts[mass.tris[i]], mass.verts[mass.tris[i + 1]], mass.verts[mass.tris[i + 2]]];
    const area = Math.hypot(...cross(sub(vb.p, va.p), sub(vc.p, va.p))) / 2;
    total += area;
    tris.push({ a: va.p, b: vb.p, c: vc.p, na: va.n, nb: vb.n, nc: vc.n, area: total });
  }
  const groups: Surface[] = [0, 1, 2].map(() => ({ verts: [], tris: [] }));
  const placed: Vec3[] = [];
  for (let tries = 0; tries < 16000 && placed.length < count; tries++) {
    const pick = rand() * total;
    const t = tris.find((q) => q.area >= pick)!;
    let u = rand(), v = rand();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const bary = (a: Vec3, b: Vec3, c: Vec3): Vec3 => add(a, add(mul(sub(b, a), u), mul(sub(c, a), v)));
    const p = bary(t.a, t.b, t.c);
    // 0 = short faded sides, 1 = the long crest
    const top = smoothstep(1.71, 1.775, p[1]);
    const edge = smoothstep(0, 0.012, p[1] - hairline(p));
    const gap = 0.0086 + 0.004 * top;
    if (placed.some((q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2 < gap * gap)) continue;
    placed.push(p);
    const n = unit(bary(t.na, t.nb, t.nc));
    const tilt = unit(add(n, [(rand() - 0.5) * 0.8 - 0.25 * top, (rand() - 0.35) * 0.5, (rand() - 0.2) * 0.6 + 0.35 * top]));
    const side = perp([rand() - 0.5, rand() - 0.5, rand() - 0.5], tilt), other = cross(tilt, side);
    const height = (0.002 + 0.014 * top) * (0.5 + 0.5 * edge) * (0.8 + rand() * 0.4);
    const coil = (0.0026 + 0.003 * top) * (0.7 + 0.3 * edge);
    const turns = 0.8 + rand() * 0.3, phase = rand() * 6.28;
    const path: Vec3[] = [];
    const STEPS = 6;
    for (let i = 0; i <= STEPS; i++) {
      const q = i / STEPS, a = phase + q * turns * Math.PI * 2, r = coil * Math.sin(Math.min(1, q * 1.6) * Math.PI / 2);
      path.push(add(add(p, mul(tilt, -0.0015 + height * q)), add(mul(side, Math.cos(a) * r), mul(other, Math.sin(a) * r))));
    }
    const thick = (0.0028 + 0.0028 * top) * (0.6 + 0.4 * edge);
    strand(path, (q) => thick * (1 - q * q * 0.7), 4, groups[Math.floor(rand() * groups.length)]);
  }
  return groups.map((surface, color) => ({ surface, color }));
}
