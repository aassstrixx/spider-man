// Shared machinery for the hero's figure: the suited body and hands (modelled in
// Blender, see tools/blender/hero_body.py), the neck the head shares with them,
// position-based skin weights used by every layer of the outfit, fine meshing
// with adaptive decimation, and the marks laid on top.
import { readFileSync } from 'node:fs';
import { BONE_INDEX, FINGERS, FINGER_JOINTS, HAND_FRAME, bonePos, handPoint, type Finger, type Vec3 } from '../src/character/rig';
import { cone, fieldDist, project, simplify, smooth, surfaceNets, tube, type Prim, type Station } from './sdf';
import { splitByField, type Surface, type Vert } from './body';

// ---------------------------------------------------------------- vectors
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a: Vec3): Vec3 => mul(a, 1 / (Math.hypot(...a) || 1));
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, mul(sub(b, a), t));
const flip = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1], a[2]];
export const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const perp = (v: Vec3, ...n: Vec3[]): Vec3 => unit(n.reduce((q, m) => sub(q, mul(m, dot(q, m))), v));
export const SIDES = [1, -1] as const;
export const joint = (name: string, s: number) => flip(bonePos(`${name}L`), s);

/**
 * The head is sculpted in a space of its own, chin at 1.564, and seated on the
 * figure from there: a size that makes him 7.26 heads tall, chin at 1.513.
 */
export const HEAD_SIZE = 1.04;
/** a narrow head: across and front to back, against its height */
export const HEAD_WIDE = 0.953, HEAD_DEEP = 0.946;
export const seat = (p: Vec3): Vec3 => [p[0] * HEAD_SIZE * HEAD_WIDE, 1.513 + (p[1] - 1.564) * HEAD_SIZE, p[2] * HEAD_SIZE * HEAD_DEEP];

/**
 * The neck (in head space), slim and fairly long; shared by the bare head, the
 * face covering and the body under the collar so that their seams line up.
 */
export const NECK = {
  from: [0, 1.45, -0.018] as Vec3,
  along: [0, 0.17, 0.022] as Vec3,
  /** [distance, half width, front, back, offset x, offset z, squareness] */
  stations: [
    [0, 0.0557, 0.0465, 0.0507, 0, 0, 2], [0.04, 0.0467, 0.0419, 0.0475, 0, 0, 2], [0.09, 0.0431, 0.0412, 0.0451, 0, 0, 2],
    [0.14, 0.0419, 0.0397, 0.0430, 0, 0, 2], [0.175, 0.0376, 0.0378, 0.0390, 0, 0, 2],
  ] as Station[],
  /** the two cords from behind the ears to the breastbone, and the Adam's apple */
  cords: [
    ...SIDES.map((s) => ({ a: [0.044 * s, 1.594, -0.012] as Vec3, b: [0.012 * s, 1.476, 0.034] as Vec3, ra: 0.009, rb: 0.0074 })),
    { a: [0, 1.536, 0.034] as Vec3, b: [0, 1.524, 0.034] as Vec3, ra: 0.0051, rb: 0.0048 },
  ],
};

export function neckPrims(): Prim[] {
  const u = unit(NECK.along);
  return [
    tube('neck', NECK.from, u, [1, 0, 0], perp([0, 0, 1], u), NECK.stations, 0.02),
    ...NECK.cords.map((c) => cone('neck', c.a, c.b, c.ra, c.rb, 0.018)),
  ];
}

// ---------------------------------------------------------------- hands
export const handDir = (s: number) => flip(HAND_FRAME.d, s);
export const fingerPoints = (f: Finger, s: number) => FINGER_JOINTS[f].map((j) => flip(handPoint(...j), s)) as [Vec3, Vec3, Vec3];
/** slender, tapering fingers with a little more at the root */
export const RADII: Record<Finger, [number, number, number]> = {
  thumb: [0.0158, 0.012, 0.0092], index: [0.0104, 0.0093, 0.0076], middle: [0.0106, 0.0095, 0.0078],
  ring: [0.0101, 0.0091, 0.0075], pinky: [0.009, 0.0081, 0.0068],
};

// ---------------------------------------------------------------- skin weights
export interface Skin { bones: number[]; weights: number[] }

function pack(w: Map<string, number>): Skin {
  const top = [...w.entries()].filter((e) => e[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((q, v) => q + v[1], 0) || 1;
  const bones = [0, 0, 0, 0], weights = [0, 0, 0, 0];
  top.forEach(([name, v], i) => { bones[i] = BONE_INDEX[name]; weights[i] = v / sum; });
  return { bones, weights };
}

/**
 * Body-wide weights as a function of position; every layer uses it, so they move
 * together. `arm` says how far the point belongs to an arm rather than to the
 * trunk beside it (0..1, worked out with the model).
 */
export function bodyWeights(p: Vec3, arm = 0): Map<string, number> {
  const out = new Map<string, number>();
  const put = (name: string, v: number) => { if (v > 0) out.set(name, (out.get(name) ?? 0) + v); };
  const [x, y, z] = p, ax = Math.abs(x);
  const s = x >= 0 ? 1 : -1, S = s > 0 ? 'L' : 'R';
  let rest = 1;

  // arms: chest -> helper -> upper arm, so a raised arm doesn't collapse the shoulder
  const sho = joint('upperArm', s), elb = joint('foreArm', s), wr = joint('hand', s);
  if (ax > 0.072 && y < 1.5 && y > 0.58) {
    const u = dot(sub(p, sho), unit(sub(elb, sho)));
    const a = arm;
    const t = smoothstep(0.09, 0.15, u);
    const alpha = smoothstep(-0.05, 0.09, u) * (smoothstep(0, 0.7, a) * (1 - t) + smoothstep(0.2, 0.8, a) * t);
    if (alpha > 0) {
      rest = Math.max(0, 1 - 2 * alpha);
      put(`delt${S}`, alpha < 0.5 ? 2 * alpha : 2 * (1 - alpha));
      const upper = Math.max(0, 2 * alpha - 1);
      const along = dot(sub(p, elb), unit(sub(wr, elb)));
      // the middle of the elbow goes with a joint bent half as far, so it keeps its girth
      const fore = smoothstep(-0.06, 0.06, along);
      const half = 0.9 * (1 - Math.abs(2 * fore - 1));
      const lower = fore - half / 2;
      const hand = smoothstep(-0.028, 0.018, dot(sub(p, wr), handDir(s)));
      const turn = smoothstep(0.06, 0.22, along);
      put(`upperArm${S}`, upper * (1 - fore - half / 2));
      put(`elbow${S}`, upper * half);
      put(`foreArm${S}`, upper * lower * (1 - hand) * (1 - turn));
      put(`twist${S}`, upper * lower * (1 - hand) * turn);
      put(`hand${S}`, upper * lower * hand);
    }
  }
  // legs: pelvis -> helper -> thigh, split left/right through the crotch
  if (y < 1.04 && rest > 0) {
    const left = y < 0.872 ? (x >= 0 ? 1 : 0) : smoothstep(-0.018, 0.018, x);
    for (const [side, share] of [[1, left], [-1, 1 - left]] as const) {
      if (share <= 0) continue;
      const Q = side > 0 ? 'L' : 'R';
      const hip = joint('thigh', side), knee = joint('shin', side), ank = joint('foot', side);
      let t = dot(sub(p, hip), unit(sub(knee, hip))) + 0.45 * (ax - 0.082);
      t -= 0.038 * smoothstep(0, 0.075, -z - 0.01); // the seat stays with the pelvis longer
      const alpha = smoothstep(-0.065, 0.105, t);
      const have = rest * share;
      put('hips', have * Math.max(0, 1 - 2 * alpha) * (1 - smoothstep(0.975, 1.072, y)));
      put('spine', have * Math.max(0, 1 - 2 * alpha) * smoothstep(0.975, 1.072, y));
      put(`groin${Q}`, have * (alpha < 0.5 ? 2 * alpha : 2 * (1 - alpha)));
      const thigh = have * Math.max(0, 2 * alpha - 1);
      const bent = smoothstep(-0.07, 0.07, dot(sub(p, knee), unit(sub(ank, knee))));
      const half = 0.9 * (1 - Math.abs(2 * bent - 1));
      const shin = bent - half / 2;
      const foot = 1 - smoothstep(0.075, 0.15, y);
      const toe = smoothstep(0.085, 0.125, z) * (y < 0.09 ? 1 : 0);
      put(`thigh${Q}`, thigh * (1 - bent - half / 2));
      put(`knee${Q}`, thigh * half);
      put(`shin${Q}`, thigh * shin * (1 - foot));
      put(`foot${Q}`, thigh * shin * foot * (1 - toe));
      put(`toe${Q}`, thigh * shin * foot * toe);
    }
    return out;
  }
  // trunk
  const a1 = smoothstep(0.975, 1.072, y), a2 = smoothstep(1.13, 1.256, y);
  const a3 = smoothstep(1.424, 1.494, y) * (1 - smoothstep(0.048, 0.08, ax) * (1 - smoothstep(1.482, 1.527, y)));
  const a4 = smoothstep(-0.024, 0.022, y - 1.516 + 0.25 * z);
  const collar = smoothstep(0.04, 0.14, ax) * smoothstep(1.305, 1.41, y) * 0.9;
  put('hips', rest * (1 - a1));
  put('spine', rest * a1 * (1 - a2));
  put('chest', rest * a1 * a2 * (1 - a3) * (1 - collar));
  put(`shoulder${S}`, rest * a1 * a2 * (1 - a3) * collar);
  put('neck', rest * a1 * a2 * a3 * (1 - a4));
  put('head', rest * a1 * a2 * a3 * a4);
  return out;
}

export const bodySkin = (p: Vec3, arm = 0): Skin => pack(bodyWeights(p, arm));
/** the same for a point of the head, given in head space */
export const headSkin = (p: Vec3): Skin => bodySkin(seat(p));

/** `palm` is how far the point stands off the palm itself (metres) */
export function handSkin(p: Vec3, s: number, palm: number): Skin {
  const S = s > 0 ? 'L' : 'R';
  const along = dot(sub(p, flip(HAND_FRAME.wrist, s)), handDir(s));
  if (along < 0.018) return pack(bodyWeights(p, 1));
  const { finger: best, dist: bd } = nearestFinger(p, s);
  const [a, b] = fingerPoints(best, s);
  const dir = unit(sub(b, a)), t = dot(sub(p, a), dir);
  const near = smoothstep(-0.005, 0.006, palm - bd);
  const aff = near + (1 - near) * smoothstep(0.004, 0.018, t);
  const w1 = smoothstep(-0.012, best === 'thumb' ? 0.019 : 0.014, t) * aff;
  const w2 = smoothstep(-0.007, 0.008, t - Math.hypot(...sub(b, a)));
  return pack(new Map([[`hand${S}`, 1 - w1], [`${best}1${S}`, w1 * (1 - w2)], [`${best}2${S}`, w1 * w2]]));
}

export function nearestFinger(p: Vec3, s: number): { finger: Finger; dist: number } {
  let finger: Finger = 'index', dist = 1e9;
  for (const f of FINGERS) {
    const [a, b, c] = fingerPoints(f, s);
    let d = 1e9;
    for (const [from, to, ra, rb] of [[a, b, RADII[f][0], RADII[f][1]], [b, c, RADII[f][1], RADII[f][2]]] as const) {
      const ab = sub(to, from), t = Math.max(0, Math.min(1, dot(sub(p, from), ab) / dot(ab, ab)));
      d = Math.min(d, Math.hypot(...sub(p, add(from, mul(ab, t)))) - (ra + (rb - ra) * t));
    }
    if (d < dist) { dist = d; finger = f; }
  }
  return { finger, dist };
}

// ---------------------------------------------------------------- meshing
export interface MeshOptions {
  voxel: number;
  target: number;
  smoothing?: number;
  maxEdge?: (x: number, y: number, z: number) => number;
  skin?: (p: Vec3) => Skin;
}

export function gradient(prims: Prim[], p: Vec3, e = 0.0012): Vec3 {
  const [x, y, z] = p;
  return unit([
    fieldDist(prims, x + e, y, z) - fieldDist(prims, x - e, y, z),
    fieldDist(prims, x, y + e, z) - fieldDist(prims, x, y - e, z),
    fieldDist(prims, x, y, z + e) - fieldDist(prims, x, y, z - e),
  ]);
}

export function sculpt(prims: Prim[], o: MeshOptions): Surface {
  const raw = surfaceNets(prims, o.voxel);
  smooth(raw, o.smoothing ?? 2);
  project(raw, prims, o.voxel * 0.6);
  const mesh = simplify(raw, o.target, o.maxEdge ?? (() => 0.03));
  project(mesh, prims, o.voxel * 0.6);
  const verts: Vert[] = [];
  const skin = o.skin ?? bodySkin;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const p: Vec3 = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
    verts.push({ p, n: gradient(prims, p), ...skin(p) });
  }
  return { verts, tris: mesh.indices };
}

/** keep the part of a surface where f(p) > 0, with a clean edge */
export function keep(s: Surface, f: (p: Vec3) => number): Surface {
  splitByField(s, f);
  const tris: number[] = [];
  for (let i = 0; i < s.tris.length; i += 3) {
    const t = [s.tris[i], s.tris[i + 1], s.tris[i + 2]];
    if (t.reduce((q, v) => q + f(s.verts[v].p), 0) > 0) tris.push(...t);
  }
  s.tris = tris;
  return s;
}

export const wristAlong = (p: Vec3, s: number) => dot(sub(p, flip(HAND_FRAME.wrist, s)), handDir(s));

/** height of the head's neckline, in head space; lower at the throat than at the nape */
export const collarY = (p: Vec3) => 1.53 - 0.2 * p[2];
/** the same line on the figure, where the suit's body stops */
const bodyCollar = (p: Vec3) => seat([0, collarY([0, 0, p[2] / (HEAD_SIZE * HEAD_DEEP)]), 0])[1];

/** the meshes made in Blender: positions, normals, one number per vertex, triangles */
function modelled(): Record<string, { p: Float32Array; n: Float32Array; extra: Float32Array; tris: Uint32Array }> {
  const file = readFileSync('tools/blender/hero_body.bin');
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const length = new DataView(bytes).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length))) as { parts: { name: string; verts: number; tris: number }[] };
  let at = 4 + length;
  const floats = (count: number) => { const out = new Float32Array(bytes, at, count); at += count * 4; return out; };
  return Object.fromEntries(head.parts.map((part) => {
    const p = floats(part.verts * 3), n = floats(part.verts * 3), extra = floats(part.verts);
    const tris = new Uint32Array(bytes, at, part.tris * 3);
    at += part.tris * 12;
    return [part.name, { p, n, extra, tris }];
  }));
}

function surfaceOf(m: ReturnType<typeof modelled>[string], skin: (p: Vec3, extra: number) => Skin): Surface & { arm: number[] } {
  const verts: Vert[] = [];
  for (let i = 0; i < m.extra.length; i++) {
    const p: Vec3 = [m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2]];
    verts.push({ p, n: [m.n[i * 3], m.n[i * 3 + 1], m.n[i * 3 + 2]], ...skin(p, m.extra[i]) });
  }
  return { verts, tris: Array.from(m.tris), arm: Array.from(m.extra) };
}

/**
 * Lay down the pimples the thinning of the mesh leaves: a vertex with only three
 * neighbours stands proud of them and catches the light as a speck.
 */
function layPimples(s: Surface) {
  const near: Set<number>[] = s.verts.map(() => new Set());
  for (let i = 0; i < s.tris.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = s.tris[i + k], b = s.tris[i + ((k + 1) % 3)];
      near[a].add(b);
      near[b].add(a);
    }
  }
  s.verts.forEach((v, i) => {
    if (near[i].size !== 3) return;
    const about = [...near[i]].map((j) => s.verts[j]);
    const mean = (f: (u: Vert) => Vec3) => [0, 1, 2].map((k) => about.reduce((q, u) => q + f(u)[k], 0) / 3) as Vec3;
    const n = mean((u) => u.n), len = Math.hypot(...n) || 1;
    v.p = mean((u) => u.p);
    v.n = [n[0] / len, n[1] / len, n[2] / len];
  });
}

/** hand the bones over more gradually across the skin of a part, so that it stretches and does not crease */
function easeSkin(s: Surface, weight: (p: Vec3) => number, rounds: number) {
  const near: Set<number>[] = s.verts.map(() => new Set());
  for (let i = 0; i < s.tris.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = s.tris[i + k], b = s.tris[i + ((k + 1) % 3)];
      near[a].add(b);
      near[b].add(a);
    }
  }
  const w = s.verts.map((v) => weight(v.p));
  let skins = s.verts.map((v) => new Map(v.bones.map((b, k) => [b, v.weights[k]] as const).filter((e) => e[1] > 0)));
  for (let r = 0; r < rounds; r++) {
    skins = skins.map((own, i) => {
      if (w[i] <= 0 || !near[i].size) return own;
      const mix = 0.6 * w[i];
      const out = new Map<number, number>();
      for (const [b, v] of own) out.set(b, v * (1 - mix));
      for (const j of near[i]) for (const [b, v] of skins[j]) out.set(b, (out.get(b) ?? 0) + (mix * v) / near[i].size);
      return out;
    });
  }
  s.verts.forEach((v, i) => {
    if (w[i] <= 0) return;
    const top = [...skins[i]].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((q, e) => q + e[1], 0) || 1;
    v.bones = [0, 1, 2, 3].map((k) => top[k]?.[0] ?? 0);
    v.weights = [0, 1, 2, 3].map((k) => (top[k]?.[1] ?? 0) / sum);
  });
}

export function suitSurfaces(): { body: Surface; hands: Surface[]; whole: Surface & { arm: number[] } } {
  const m = modelled();
  const body = surfaceOf(m.body, (p, arm) => bodySkin(p, arm));
  layPimples(body);
  easeSkin(body, ([x, y, z]) => smoothstep(1, 0.55, Math.hypot((Math.abs(x) - 0.175) / 0.105, (y - 1.365) / 0.135, z / 0.14)), 40);
  // (the marks are laid on the body as it was before it was cut)
  const whole = { verts: body.verts.slice(), tris: body.tris.slice(), arm: body.arm };
  // hands are cut off above the wrist: they are a mesh of their own, much finer
  const nearHand = (p: Vec3) => Math.abs(p[0]) > 0.3 && p[1] < 1.0 && p[1] > 0.55;
  keep(body, (p) => (nearHand(p) ? -0.0245 - wristAlong(p, Math.sign(p[0])) : 1));
  keep(body, (p) => (p[1] > 1.42 && Math.abs(p[0]) < 0.11 ? bodyCollar(p) - p[1] : 1));
  const hands = SIDES.map((s) => keep(
    surfaceOf(m[s > 0 ? 'handL' : 'handR'], (p, palm) => handSkin(p, s, palm)),
    (p) => wristAlong(p, s) + 0.027,
  ));
  return { body, hands, whole };
}

// ---------------------------------------------------------------- the emblem
/**
 * Niko's own mark: a spider put together from shards, as if a pane had broken in
 * its shape. Faceted head and body, a crack through the tail, and eight jagged
 * legs no two of which match. Coordinates are in units of the emblem's width.
 */
type Flat = [number, number];

const SHARDS: { poly: Flat[]; dark?: boolean }[] = [
  // head: a chipped wedge
  { poly: [[-0.02, 0.33], [0.12, 0.22], [0.03, 0.14], [-0.1, 0.21]] },
  // fore body in two facets
  { poly: [[-0.12, 0.14], [0.02, 0.11], [-0.02, -0.08], [-0.13, 0]] },
  { poly: [[0.04, 0.11], [0.14, 0.04], [0.09, -0.06], [0.01, -0.07]], dark: true },
  // the tail: a long splinter, cracked from a shorter one beside it
  { poly: [[-0.11, -0.1], [0.015, -0.11], [-0.01, -0.33], [-0.05, -0.6], [-0.14, -0.27]] },
  { poly: [[0.045, -0.1], [0.14, -0.2], [0.035, -0.44], [0.015, -0.3]], dark: true },
];
/** each leg: the line of its joints; it tapers from the body to a point */
const LEGS: Flat[][] = [
  [[-0.06, 0.1], [-0.2, 0.25], [-0.18, 0.3], [-0.33, 0.62]],
  [[-0.1, 0.05], [-0.34, 0.14], [-0.37, 0.09], [-0.58, 0.2]],
  [[-0.11, -0.01], [-0.3, -0.08], [-0.42, -0.2], [-0.44, -0.44]],
  [[-0.08, -0.06], [-0.22, -0.22], [-0.17, -0.3], [-0.26, -0.66]],
  [[0.05, 0.1], [0.22, 0.2], [0.21, 0.29], [0.26, 0.55]],
  [[0.11, 0.05], [0.3, 0.2], [0.38, 0.17], [0.57, 0.36]],
  [[0.11, -0.01], [0.33, -0.02], [0.36, -0.08], [0.55, -0.3]],
  [[0.07, -0.05], [0.24, -0.2], [0.23, -0.34], [0.33, -0.58]],
];

function legPoly(line: Flat[], wide: number): Flat[] {
  const left: Flat[] = [], right: Flat[] = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: Flat = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const w = i === line.length - 1 ? 0.003 : (wide / 2) * (1 - 0.62 * (i / (line.length - 1)));
    left.push([p[0] + n[0] * w, p[1] + n[1] * w]);
    right.push([p[0] - n[0] * w, p[1] - n[1] * w]);
  });
  return [...left, ...right.reverse()];
}

/** signed distance to a polygon outline, negative inside */
function polyDist(poly: Flat[], x: number, y: number): number {
  let inside = false, d = 1e9;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    const ex = xj - xi, ey = yj - yi;
    const t = Math.max(0, Math.min(1, ((x - xi) * ex + (y - yi) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(x - xi - ex * t, y - yi - ey * t));
  }
  return inside ? -d : d;
}

/** lay flat shapes (metres) onto what `on` gives under each point */
function lay(polys: Flat[][], dir: 1 | -1, step: number, on: (x: number, y: number) => Vert | null): Surface {
  const sd = (x: number, y: number) => Math.min(...polys.map((q) => polyDist(q, x, y)));
  const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
  const x0 = Math.min(...xs) - step, x1 = Math.max(...xs) + step, y0 = Math.min(...ys) - step, y1 = Math.max(...ys) + step;
  const out: Surface = { verts: [], tris: [] };
  const ids = new Map<string, number>();
  const vert = (i: number, j: number): number => {
    const key = `${i},${j}`;
    let id = ids.get(key);
    if (id !== undefined) return id;
    const v = on(x0 + i * step, y0 + j * step);
    id = v ? out.verts.push(v) - 1 : -1;
    ids.set(key, id);
    return id;
  };
  for (let j = 0; y0 + j * step < y1; j++) for (let i = 0; x0 + i * step < x1; i++) {
    for (const tri of [[[i, j], [i + 1, j], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i, j + 1]]]) {
      // (a generous band: lifting moves vertices sideways on a curve, and `keep` cuts the true edge)
      if (Math.min(...tri.map(([u, v]) => sd(x0 + u * step, y0 + v * step))) > 0.007) continue;
      const t = tri.map(([u, v]) => vert(u, v));
      if (t.includes(-1)) continue;
      out.tris.push(t[0], t[dir > 0 ? 1 : 2], t[dir > 0 ? 2 : 1]);
    }
  }
  return keep(out, (p) => -sd(p[0], p[1]));
}

/**
 * Niko's eyes through the mask: one big shard of straight facets for each, its
 * point high by the temple and its blunt end by the nose, a single red inside a
 * thin dark edge. Given for the eye on the x > 0 side, in metres on the
 * unscaled head.
 */
const TIP: Flat = [0.0645, 1.7425];
const INNER: Flat[] = [[0.0058, 1.6825], [0.0062, 1.6622]];
const BOTTOM: Flat[] = [[0.0185, 1.6498], [0.0425, 1.6462]];
const OUTER: Flat[] = [[0.0635, 1.6585], [0.0722, 1.6985]];
const OUTLINE: Flat[] = [TIP, ...INNER, ...BOTTOM, ...OUTER];

/**
 * The front (dir 1) or back (-1) of a mesh under (x, y), a hair proud of it: laid
 * on its own triangles, so a mark cannot stand off it or dip into it.
 */
function onSide(mesh: Surface, lift: number, ymin: number, dir: 1 | -1, skin: (p: Vec3) => Skin) {
  const faces: Vert[][] = [];
  for (let i = 0; i < mesh.tris.length; i += 3) {
    const t = [0, 1, 2].map((k) => mesh.verts[mesh.tris[i + k]]);
    if (t.some((v) => v.p[1] > ymin && v.p[2] * dir > -0.03)) faces.push(t);
  }
  return (x: number, y: number): Vert | null => {
    let best: Vert | null = null;
    for (const [a, b, c] of faces) {
      if (Math.min(a.p[0], b.p[0], c.p[0]) > x + 1e-4 || Math.max(a.p[0], b.p[0], c.p[0]) < x - 1e-4) continue;
      const d = (b.p[1] - c.p[1]) * (a.p[0] - c.p[0]) + (c.p[0] - b.p[0]) * (a.p[1] - c.p[1]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((b.p[1] - c.p[1]) * (x - c.p[0]) + (c.p[0] - b.p[0]) * (y - c.p[1])) / d;
      const v = ((c.p[1] - a.p[1]) * (x - c.p[0]) + (a.p[0] - c.p[0]) * (y - c.p[1])) / d, w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
      const mix = (f: (q: Vert) => Vec3) => [0, 1, 2].map((k) => u * f(a)[k] + v * f(b)[k] + w * f(c)[k]) as Vec3;
      const p = mix((q) => q.p);
      if (best && best.p[2] * dir >= p[2] * dir) continue;
      best = { p, n: unit(mix((q) => q.n)), ...skin(p) };
    }
    return best && { ...best, p: add(best.p, mul(best.n, lift)) };
  };
}

export function lensSurfaces(mask: Surface): { surface: Surface; tone: 'rim' | 'fill' }[] {
  const out: { surface: Surface; tone: 'rim' | 'fill' }[] = [];
  // the dark edge: the outline pushed out a couple of millimetres
  const mid: Flat = [0.039, 1.678];
  const rim = OUTLINE.map(([x, y]): Flat => {
    const l = Math.hypot(x - mid[0], y - mid[1]), more = (x === TIP[0] ? 0.0045 : 0.0024) / l;
    return [x + (x - mid[0]) * more, y + (y - mid[1]) * more];
  });
  for (const s of [1, -1]) {
    const side = (poly: Flat[]): Flat[] => poly.map(([x, y]) => [x * s, y]);
    out.push({ surface: lay([side(rim)], 1, 0.0014, onSide(mask, 0.0008, 1.6, 1, headSkin)), tone: 'rim' });
    out.push({ surface: lay([side(OUTLINE)], 1, 0.0014, onSide(mask, 0.0016, 1.6, 1, headSkin)), tone: 'fill' });
  }
  // lit as one smooth dome: the eye sockets underneath must not blotch the red
  for (const { surface } of out) for (const v of surface.verts) {
    const n: Vec3 = [v.p[0], (v.p[1] - 1.67) * 0.5, v.p[2]];
    const l = Math.hypot(...n);
    v.n = [n[0] / l, n[1] / l, n[2] / l];
  }
  return out;
}

/** the mark in the middle of the chest and, large, in the middle of the back */
export function emblemSurfaces(body: Surface & { arm: number[] }): { surface: Surface; dark: boolean }[] {
  // the arms hang beside the trunk, and must not catch what is meant for it
  const trunk: Surface = { verts: body.verts, tris: [] };
  for (let i = 0; i < body.tris.length; i += 3) {
    const t = [body.tris[i], body.tris[i + 1], body.tris[i + 2]];
    if (t.every((v) => body.arm[v] < 0.3)) trunk.tris.push(...t);
  }
  const out: { surface: Surface; dark: boolean }[] = [];
  for (const [cx, cy, w, h, leg, dir, step] of [[0, 1.25, 0.145, 0.14, 0.075, 1, 0.0026], [0, 1.238, 0.262, 0.282, 0.062, -1, 0.0045]] as const) {
    const at = ([x, y]: Flat): Flat => [cx + x * w, cy + y * h];
    const on = onSide(trunk, 0.0032, 1.0, dir, bodySkin);
    for (const dark of [false, true]) {
      const polys = SHARDS.filter((s) => !!s.dark === dark).map((s) => s.poly.map(at));
      if (!dark) polys.push(...LEGS.map((l) => legPoly(l, leg).map(at)));
      out.push({ surface: lay(polys, dir, step, on), dark });
    }
  }
  return out;
}
