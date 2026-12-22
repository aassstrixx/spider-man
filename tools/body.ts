// Builds skinned humanoid geometry for the game's original characters.
import { BONES, BONE_INDEX, HAND_END_L, bonePos, type Vec3 } from '../src/character/rig';
import { cone, ellipsoid, loft, surfaceNets, smooth, cluster, fieldDist, type Prim, type RawMesh, type Section } from './sdf';

export interface Build { girth: number; shoulders: number; legs: number; /** cap on the upper-thigh radius */ hip?: number }

const add = (a: Vec3, x: number, y: number, z: number): Vec3 => [a[0] + x, a[1] + y, a[2] + z];
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const side = (p: Vec3, s: number): Vec3 => [p[0] * s, p[1], p[2]];

/** extra muscle masses for the athletic hero build */
export function musclePrims(): Prim[] {
  const out: Prim[] = [];
  for (const s of [1, -1]) {
    const sfx = s > 0 ? 'L' : 'R';
    const sho = side(bonePos('upperArmL'), s), elb = side(bonePos('foreArmL'), s);
    const hip = side(bonePos('thighL'), s), knee = side(bonePos('shinL'), s), ank = side(bonePos('footL'), s);
    out.push(
      ellipsoid('chest', [0.068 * s, 1.335, 0.072], [0.07, 0.048, 0.036], 0.014), // pectoral
      ellipsoid('chest', [0.098 * s, 1.25, -0.03], [0.062, 0.1, 0.06], 0.03), // lats
      ellipsoid(`upperArm${sfx}`, add(sho, 0.004 * s, -0.03, 0.002), [0.052, 0.068, 0.056], 0.012), // deltoid
      ellipsoid(`upperArm${sfx}`, add(lerp3(sho, elb, 0.55), 0, 0, 0.016), [0.037, 0.058, 0.037], 0.012), // biceps
      ellipsoid(`thigh${sfx}`, add(lerp3(hip, knee, 0.45), 0.004 * s, 0, 0.024), [0.052, 0.125, 0.052], 0.018), // quadriceps
      ellipsoid(`shin${sfx}`, add(lerp3(knee, ank, 0.28), 0, 0, -0.028), [0.038, 0.085, 0.038], 0.014), // calf
    );
    for (let i = 0; i < 3; i++) out.push(ellipsoid(i < 2 ? 'spine' : 'hips', [0.031 * s, 1.185 - i * 0.063, 0.081 - i * 0.002], [0.029, 0.027, 0.022], 0.009)); // abdominals
  }
  return out;
}

export function facePrims(): Prim[] {
  return [
    cone('head', [0, 1.668, 0.098], [0, 1.644, 0.116], 0.011, 0.014, 0.012), // nose
    ellipsoid('head', [0.094, 1.652, -0.006], [0.014, 0.03, 0.02], 0.008),
    ellipsoid('head', [-0.094, 1.652, -0.006], [0.014, 0.03, 0.02], 0.008),
  ];
}

export function bodyPrims(b: Build, features = true): Prim[] {
  const g = b.girth, sh = b.shoulders, lg = b.legs;
  const out: Prim[] = [
    // pelvis / abdomen / ribcage
    ellipsoid('hips', [0, 0.955, -0.005], [0.135 * g, 0.095, 0.1 * g], 0.05),
    cone('spine', [0, 1.02, -0.005], [0, 1.19, 0.0], 0.116 * g, 0.121 * g, 0.07, 1.12, 0.82),
    ellipsoid('chest', [0, 1.3, -0.008], [0.156 * sh, 0.135, 0.103 * g], 0.07),
    ellipsoid('chest', [0.066, 1.33, 0.045], [0.078 * sh, 0.06, 0.05 * g], 0.04),
    ellipsoid('chest', [-0.066, 1.33, 0.045], [0.078 * sh, 0.06, 0.05 * g], 0.04),
    cone('chest', [0.02, 1.47, -0.02], [0.14 * sh, 1.405, -0.015], 0.055 * g, 0.05 * g, 0.045),
    cone('chest', [-0.02, 1.47, -0.02], [-0.14 * sh, 1.405, -0.015], 0.055 * g, 0.05 * g, 0.045),
    // neck + head
    cone('neck', [0, 1.44, -0.008], [0, 1.57, 0.0], 0.048 * g, 0.043, 0.025),
    ellipsoid('head', [0, 1.665, 0.004], [0.092, 0.112, 0.103], 0.02),
    ellipsoid('head', [0, 1.618, 0.03], [0.068, 0.058, 0.072], 0.035), // jaw
    ellipsoid('head', [0, 1.586, 0.072], [0.028, 0.022, 0.026], 0.025), // chin
    ...(features ? facePrims() : []),
  ];
  for (const s of [1, -1]) {
    const sfx = s > 0 ? 'L' : 'R';
    const sho = side(bonePos('upperArmL'), s), elb = side(bonePos('foreArmL'), s), wr = side(bonePos('handL'), s);
    sho[0] *= sh;
    out.push(
      ellipsoid(`upperArm${sfx}`, add(sho, -0.008 * s, -0.012, 0), [0.058 * g, 0.062 * g, 0.056 * g], 0.035),
      cone(`upperArm${sfx}`, sho, lerp3(sho, elb, 0.5), 0.048 * g, 0.047 * g, 0.02),
      cone(`upperArm${sfx}`, lerp3(sho, elb, 0.5), elb, 0.047 * g, 0.033 * g, 0.015),
      cone(`foreArm${sfx}`, elb, lerp3(elb, wr, 0.3), 0.034 * g, 0.043 * g, 0.02),
      cone(`foreArm${sfx}`, lerp3(elb, wr, 0.3), wr, 0.043 * g, 0.025, 0.012),
    );
    const hip = side(bonePos('thighL'), s), knee = side(bonePos('shinL'), s), ank = side(bonePos('footL'), s);
    out.push(
      cone(`thigh${sfx}`, add(hip, 0, 0.02, -0.004), lerp3(hip, knee, 0.45), Math.min(0.083 * lg, b.hip ?? 1), 0.069 * lg, 0.03),
      cone(`thigh${sfx}`, lerp3(hip, knee, 0.45), knee, 0.069 * lg, 0.047 * lg, 0.015),
      ellipsoid(`hips`, [0.062 * s, 0.925, -0.052], [0.072 * g, 0.075, 0.062 * g], 0.04), // glutes
      cone(`shin${sfx}`, knee, add(lerp3(knee, ank, 0.28), 0, 0, -0.012), 0.047 * lg, 0.055 * lg, 0.015),
      cone(`shin${sfx}`, add(lerp3(knee, ank, 0.28), 0, 0, -0.012), ank, 0.055 * lg, 0.036 * lg, 0.015),
      // sneaker
      cone(`foot${sfx}`, add(ank, 0, 0.035, 0), add(ank, 0, -0.02, 0.0), 0.046, 0.05, 0.012),
      cone(`foot${sfx}`, [ank[0], 0.047, -0.04], [ank[0] + 0.004 * s, 0.043, 0.075], 0.047, 0.047, 0.025, 1.1, 1),
      cone(`toe${sfx}`, [ank[0] + 0.004 * s, 0.043, 0.075], [ank[0] + 0.006 * s, 0.038, 0.132], 0.047, 0.037, 0.018, 1.12, 1),
    );
  }
  return out;
}

/** Lean young male anatomy, about seven and a half heads tall. */
export function leanPrims(features: boolean): Prim[] {
  const torso: Section[] = [
    [0.865, 0.085, 0.064, -0.006], [0.905, 0.134, 0.086, -0.012], [0.955, 0.149, 0.096, -0.014], [1.02, 0.137, 0.088, -0.006],
    [1.095, 0.127, 0.083, 0.0], [1.17, 0.134, 0.087, 0.001], [1.25, 0.149, 0.097, -0.002], [1.33, 0.162, 0.101, -0.006],
    [1.39, 0.166, 0.094, -0.011], [1.44, 0.142, 0.079, -0.017], [1.48, 0.084, 0.064, -0.018], [1.515, 0.05, 0.05, -0.012],
  ];
  const out: Prim[] = [
    loft('hips', torso, 0.865, 1.05), loft('spine', torso, 1.03, 1.21), loft('chest', torso, 1.19, 1.515),
    // neck and the slope of the trapezius
    cone('neck', [0, 1.45, -0.016], [0, 1.585, -0.002], 0.056, 0.049, 0.022),
    // head: cranium, face and a youthful jaw
    ellipsoid('head', [0, 1.675, -0.004], [0.091, 0.108, 0.104], 0.02),
    ellipsoid('head', [0, 1.635, 0.022], [0.074, 0.072, 0.082], 0.03),
    ellipsoid('head', [0, 1.595, 0.062], [0.033, 0.026, 0.032], 0.028),
    ...(features ? facePrims() : []),
  ];
  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R';
    const sho = side(bonePos('upperArmL'), s), elb = side(bonePos('foreArmL'), s), wr = side(bonePos('handL'), s);
    const hip = side(bonePos('thighL'), s), knee = side(bonePos('shinL'), s), ank = side(bonePos('footL'), s);
    out.push(
      cone('chest', [0.028 * s, 1.505, -0.022], [0.155 * s, 1.437, -0.016], 0.03, 0.033, 0.04), // trapezius
      ellipsoid('chest', [0.064 * s, 1.34, 0.05], [0.072, 0.052, 0.042], 0.04), // soft chest
      ellipsoid(`upperArm${S}`, add(sho, -0.004 * s, -0.022, 0), [0.052, 0.07, 0.05], 0.034), // shoulder
      // consecutive limb segments use a tiny blend radius, otherwise joints swell into beads
      cone(`upperArm${S}`, sho, lerp3(sho, elb, 0.55), 0.044, 0.039, 0.003),
      cone(`upperArm${S}`, lerp3(sho, elb, 0.55), elb, 0.039, 0.0325, 0.003),
      cone(`foreArm${S}`, elb, lerp3(elb, wr, 0.28), 0.0325, 0.0355, 0.003),
      cone(`foreArm${S}`, lerp3(elb, wr, 0.28), wr, 0.0355, 0.0225, 0.003),
      ellipsoid('hips', [0.062 * s, 0.928, -0.048], [0.072, 0.078, 0.062], 0.04), // glutes
      cone(`thigh${S}`, add(hip, -0.006 * s, 0.012, -0.004), lerp3(hip, knee, 0.42), 0.072, 0.061, 0.035),
      cone(`thigh${S}`, lerp3(hip, knee, 0.42), knee, 0.061, 0.0435, 0.003),
      cone(`shin${S}`, knee, add(lerp3(knee, ank, 0.3), 0, 0, -0.008), 0.0435, 0.0455, 0.003),
      cone(`shin${S}`, add(lerp3(knee, ank, 0.3), 0, 0, -0.008), add(ank, 0, 0.03, -0.004), 0.0455, 0.029, 0.003),
      // foot: ankle, heel, instep and a low toe box
      cone(`foot${S}`, add(ank, 0, 0.04, -0.004), add(ank, 0, -0.022, -0.006), 0.03, 0.038, 0.02),
      cone(`foot${S}`, [ank[0], 0.042, -0.042], [ank[0] + 0.003 * s, 0.044, 0.055], 0.04, 0.04, 0.025),
      cone(`toe${S}`, [ank[0] + 0.003 * s, 0.037, 0.055], [ank[0] + 0.007 * s, 0.028, 0.128], 0.037, 0.028, 0.022, 1.2, 1),
    );
  }
  return out;
}

export function handPrims(s: number, g: number): Prim[] {
  const sfx = s > 0 ? 'L' : 'R';
  const bone = `hand${sfx}`;
  const wr = side(bonePos('handL'), s), end = side(HAND_END_L, s);
  const axis: Vec3 = [end[0] - wr[0], end[1] - wr[1], end[2] - wr[2]];
  const len = Math.hypot(...axis);
  const d: Vec3 = [axis[0] / len, axis[1] / len, axis[2] / len];
  const at = (t: number, across: number, out = 0): Vec3 => [wr[0] + d[0] * t + out * s, wr[1] + d[1] * t, wr[2] + d[2] * t + across];
  const prims: Prim[] = [
    cone(bone, at(-0.02, 0), at(0.012, 0), 0.025, 0.025, 0.01),
    cone(bone, at(0.015, 0), at(0.062, 0), 0.022, 0.024, 0.014, 0.8, 1.55),
  ];
  const offs = [0.028, 0.0095, -0.0095, -0.027];
  const lens = [0.058, 0.068, 0.064, 0.05];
  offs.forEach((o, i) => {
    prims.push(
      cone(bone, at(0.065, o), at(0.065 + lens[i] * 0.55, o * 1.08), 0.0105 * g, 0.0095, 0.004),
      cone(bone, at(0.065 + lens[i] * 0.55, o * 1.08), at(0.065 + lens[i], o * 1.14, -0.008), 0.0095, 0.0078, 0.003),
    );
  });
  prims.push(
    cone(bone, at(0.022, 0.026), at(0.052, 0.05, -0.008), 0.016, 0.0115, 0.008),
    cone(bone, at(0.052, 0.05, -0.008), at(0.082, 0.056, -0.012), 0.0115, 0.009, 0.003),
  );
  return prims;
}

export interface Vert { p: Vec3; n: Vec3; bones: number[]; weights: number[] }
export interface Surface { verts: Vert[]; tris: number[] }

function sculpt(prims: Prim[], voxel: number, iterations: number, decimate = 0): RawMesh {
  let mesh = surfaceNets(prims, voxel);
  smooth(mesh, iterations);
  if (decimate) mesh = cluster(mesh, decimate);
  return mesh;
}

function toSurface(mesh: RawMesh, prims: Prim[], sigma: number): Surface {
  const verts: Vert[] = [];
  const e = 0.004;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i], y = mesh.positions[i + 1], z = mesh.positions[i + 2];
    const n: Vec3 = [
      fieldDist(prims, x + e, y, z) - fieldDist(prims, x - e, y, z),
      fieldDist(prims, x, y + e, z) - fieldDist(prims, x, y - e, z),
      fieldDist(prims, x, y, z + e) - fieldDist(prims, x, y, z - e),
    ];
    const l = Math.hypot(...n) || 1;
    // skin weights: proximity to each bone's primitives
    const best = new Map<string, number>();
    for (const p of prims) {
      const d = p.dist(x, y, z);
      if (d < (best.get(p.bone) ?? 1e9)) best.set(p.bone, d);
    }
    let min = 1e9;
    for (const d of best.values()) min = Math.min(min, d);
    const list = [...best.entries()]
      .map(([bone, d]) => [BONE_INDEX[bone], Math.exp(-(d - min) / sigma)] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const sum = list.reduce((s, v) => s + v[1], 0);
    const bones = [0, 0, 0, 0], weights = [0, 0, 0, 0];
    list.forEach(([bi, w], k) => { bones[k] = bi; weights[k] = w / sum; });
    verts.push({ p: [x, y, z], n: [n[0] / l, n[1] / l, n[2] / l], bones, weights });
  }
  return { verts, tris: mesh.indices.slice() };
}

export function makeBody(b: Build, quality = 1, prims: Prim[] = bodyPrims(b), voxel = 0.0095, decimate = 0.0135): Surface {
  const body = toSurface(sculpt(prims, voxel / quality, decimate ? 3 : 7, decimate / quality), prims, 0.018);
  for (const s of [1, -1]) {
    const hp = handPrims(s, b.girth);
    merge(body, toSurface(sculpt(hp, 0.0048 / quality, 2, 0.0062 / quality), hp, 0.012));
  }
  return body;
}

export function merge(a: Surface, b: Surface): Surface {
  const base = a.verts.length;
  for (const v of b.verts) a.verts.push(v);
  for (const i of b.tris) a.tris.push(i + base);
  return a;
}

/** Split triangles along f(p)=0 so colour zones get razor-sharp edges. */
export function splitByField(s: Surface, f: (p: Vec3) => number): void {
  const cache = new Map<string, number>();
  const val = s.verts.map((v) => f(v.p));
  const out: number[] = [];
  const mid = (i: number, j: number): number => {
    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
    let id = cache.get(key);
    if (id !== undefined) return id;
    const t = val[i] / (val[i] - val[j]);
    const a = s.verts[i], c = s.verts[j];
    const w = new Map<number, number>();
    for (let k = 0; k < 4; k++) {
      w.set(a.bones[k], (w.get(a.bones[k]) ?? 0) + a.weights[k] * (1 - t));
      w.set(c.bones[k], (w.get(c.bones[k]) ?? 0) + c.weights[k] * t);
    }
    const top = [...w.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
    const sum = top.reduce((q, v) => q + v[1], 0) || 1;
    const bones = [0, 0, 0, 0], weights = [0, 0, 0, 0];
    top.forEach(([bi, v], k) => { bones[k] = bi; weights[k] = v / sum; });
    id = s.verts.length;
    s.verts.push({ p: lerp3(a.p, c.p, t), n: lerp3(a.n, c.n, t), bones, weights });
    val.push(0);
    cache.set(key, id);
    return id;
  };
  for (let i = 0; i < s.tris.length; i += 3) {
    const t = [s.tris[i], s.tris[i + 1], s.tris[i + 2]];
    const sg = t.map((v) => (val[v] > 1e-7 ? 1 : val[v] < -1e-7 ? -1 : 0));
    if (!(sg.includes(1) && sg.includes(-1))) { out.push(...t); continue; }
    // walk the triangle, emitting a polygon on each side of the cut
    const pos: number[] = [], neg: number[] = [];
    for (let e = 0; e < 3; e++) {
      const a = t[e], b = t[(e + 1) % 3], sa = sg[e], sb = sg[(e + 1) % 3];
      if (sa >= 0) pos.push(a);
      if (sa <= 0) neg.push(a);
      if (sa * sb < 0) { const m = mid(a, b); pos.push(m); neg.push(m); }
    }
    for (const poly of [pos, neg]) for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
  }
  s.tris = out;
}

/** Rigidly bound helper geometry (hair, lenses, emblems...). */
export function rigid(prims: Prim[], voxel: number, bone: string, iterations = 2, decimate = 0): Surface {
  const s = toSurface(sculpt(prims, voxel, iterations, decimate), prims, 0.01);
  for (const v of s.verts) { v.bones = [BONE_INDEX[bone], 0, 0, 0]; v.weights = [1, 0, 0, 0]; }
  return s;
}

/** Project a flat polygon (XY) onto the body from the front (dir=1) or back (dir=-1). */
export function decal(prims: Prim[], body: Surface, poly: [number, number][], dir: 1 | -1, lift: number, step = 0.004): Surface {
  /** signed distance to the polygon outline, negative inside */
  const sd = (x: number, y: number) => {
    let inside = false, d = 1e9;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      const ex = xj - xi, ey = yj - yi;
      const t = Math.max(0, Math.min(1, ((x - xi) * ex + (y - yi) * ey) / (ex * ex + ey * ey || 1)));
      d = Math.min(d, Math.hypot(x - xi - ex * t, y - yi - ey * t));
    }
    return inside ? -d : d;
  };
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.min(...xs) - step, x1 = Math.max(...xs) + step, y0 = Math.min(...ys) - step, y1 = Math.max(...ys) + step;
  const surf: Surface = { verts: [], tris: [] };
  const ids = new Map<string, number>();
  const vert = (i: number, j: number): number => {
    const key = `${i},${j}`;
    const known = ids.get(key);
    if (known !== undefined) return known;
    const x = x0 + i * step, y = y0 + j * step;
    let z = dir * 0.3, hit = false;
    for (let k = 0; k < 600 && z * dir > 0; k++) {
      const d = fieldDist(prims, x, y, z);
      if (d < 0.0006) { hit = true; break; }
      // the far field is a sentinel value, so cap the march step
      z -= dir * Math.min(Math.max(d, 0.0005), 0.01);
    }
    let id = -1;
    if (hit) {
      // copy skinning from the closest body vertex
      let best = body.verts[0], bd = 1e9;
      for (const v of body.verts) {
        const d = (v.p[0] - x) ** 2 + (v.p[1] - y) ** 2 + (v.p[2] - z) ** 2;
        if (d < bd) { bd = d; best = v; }
      }
      id = surf.verts.length;
      surf.verts.push({ p: [x, y, z + dir * lift], n: best.n, bones: best.bones.slice(), weights: best.weights.slice() });
    }
    ids.set(key, id);
    return id;
  };
  for (let j = 0; y0 + j * step < y1; j++) for (let i = 0; x0 + i * step < x1; i++) {
    const tri = (a: [number, number], b: [number, number], c: [number, number]) => {
      if (Math.min(...[a, b, c].map(([u, v]) => sd(x0 + u * step, y0 + v * step))) > 0) return;
      const t = [vert(...a), vert(...b), vert(...c)];
      if (t.includes(-1)) return;
      if (dir > 0) surf.tris.push(t[0], t[1], t[2]);
      else surf.tris.push(t[0], t[2], t[1]);
    };
    tri([i, j], [i + 1, j], [i + 1, j + 1]);
    tri([i, j], [i + 1, j + 1], [i, j + 1]);
  }
  const field = (p: Vec3) => sd(p[0], p[1]);
  splitByField(surf, field);
  const kept: number[] = [];
  for (let i = 0; i < surf.tris.length; i += 3) {
    const t = [surf.tris[i], surf.tris[i + 1], surf.tris[i + 2]];
    if (t.reduce((q, v) => q + field(surf.verts[v].p), 0) < 0) kept.push(...t);
  }
  surf.tris = kept;
  return surf;
}

export { BONES, lerp3, add, side };
