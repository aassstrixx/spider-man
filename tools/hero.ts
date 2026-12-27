// Shared machinery for the hero's sculpt: the bare forms that show (neck,
// forearms, hands), the suited body, position-based skin weights used by every layer of the
// outfit, and fine meshing with adaptive decimation.
import { BONE_INDEX, FINGERS, FINGER_JOINTS, HAND_FRAME, HAND_SCALE, bonePos, handPoint, type Finger, type Vec3 } from '../src/character/rig';
import { carve, cone, ellipsoid, fieldDist, project, simplify, smooth, surfaceNets, tube, type Prim, type Station } from './sdf';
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

/** a tube running from one joint toward the next, with "outward" and "front" axes */
export function limb(bone: string, a: Vec3, b: Vec3, s: number, st: Station[], k: number): Prim {
  const u = unit(sub(b, a));
  const e1 = perp([s, 0, 0], u), e2 = perp([0, 0, 1], u, e1);
  return tube(bone, a, u, e1, e2, st, k);
}

/** [y, half width, front, back, centre z, squareness] sections around the vertical axis */
export function column(bone: string, rows: [number, number, number, number, number, number][], k = 0.01): Prim {
  return tube(bone, [0, 0, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], rows.map(([y, w, f, b, z, n]) => [y, w, f, b, 0, z, n]), k);
}

/** neck, shared by the bare head and the face covering so their seams line up */
export function neckPrims(): Prim[] {
  const a: Vec3 = [0, 1.45, -0.018], u = unit([0, 0.17, 0.022]);
  const out: Prim[] = [tube('neck', a, u, [1, 0, 0], perp([0, 0, 1], u), [
    [0, 0.067, 0.056, 0.058, 0, 0, 2], [0.04, 0.057, 0.052, 0.055, 0, 0, 2], [0.09, 0.052, 0.051, 0.053, 0, 0, 2],
    [0.14, 0.051, 0.05, 0.052, 0, 0, 2], [0.175, 0.047, 0.047, 0.049, 0, 0, 2],
  ], 0.02)];
  for (const s of SIDES) out.push(cone('neck', [0.044 * s, 1.592, -0.01], [0.012 * s, 1.475, 0.03], 0.0105, 0.0085, 0.022));
  out.push(cone('neck', [0, 1.536, 0.036], [0, 1.522, 0.036], 0.0075, 0.007, 0.014)); // Adam's apple
  return out;
}

export function forearmTube(s: number): Prim {
  const S = s > 0 ? 'L' : 'R';
  return limb(`foreArm${S}`, joint('foreArm', s), joint('hand', s), s, [
    [-0.022, 0.027, 0.027, 0.029, 0, 0, 2], [0, 0.031, 0.031, 0.033, 0, 0, 2], [0.045, 0.038, 0.0375, 0.0375, 0.0012, 0, 2],
    [0.09, 0.0368, 0.0368, 0.0352, 0.001, 0, 2], [0.16, 0.0282, 0.0312, 0.0296, 0, 0, 2.1], [0.22, 0.0228, 0.0288, 0.0272, 0, 0, 2.2],
    [0.2626, 0.0214, 0.0312, 0.03, 0, 0, 2.3], [0.285, 0.0205, 0.0308, 0.0298, 0, 0, 2.3],
  ], 0.004);
}

// ---------------------------------------------------------------- hands
const H = HAND_SCALE;
export const handDir = (s: number) => flip(HAND_FRAME.d, s);
export const fingerPoints = (f: Finger, s: number) => FINGER_JOINTS[f].map((j) => flip(handPoint(...j), s)) as [Vec3, Vec3, Vec3];
/** squared-off, chunky fingers read from far away */
export const RADII: Record<Finger, [number, number, number]> = {
  thumb: [0.0192, 0.0147, 0.0112], index: [0.0122, 0.0112, 0.0092], middle: [0.0124, 0.0114, 0.0094],
  ring: [0.0119, 0.011, 0.0091], pinky: [0.0107, 0.0098, 0.0082],
};

export function palmPrims(s: number): Prim[] {
  const bone = `hand${s > 0 ? 'L' : 'R'}`;
  const at = (a: number, c: number, o = 0) => flip(handPoint(a, c, o), s);
  const rows: Station[] = [
    [-0.004, 0.022, 0.017, 0.0175, 0, 0, 2], [0.015, 0.0285, 0.017, 0.018, 0.001, -0.001, 2.4], [0.04, 0.0365, 0.0152, 0.0165, 0.001, -0.001, 2.8],
    [0.07, 0.041, 0.0128, 0.0128, 0, 0, 3.1], [0.087, 0.0405, 0.0114, 0.0108, -0.001, 0, 3.1], [0.097, 0.033, 0.007, 0.0062, -0.002, -0.001, 2.7],
  ];
  return [
    tube(bone, flip(HAND_FRAME.wrist, s), handDir(s), flip(HAND_FRAME.across, s), flip(HAND_FRAME.out, s),
      rows.map(([d, w, f, b, x, y, n]) => [d * H, w * H, f * H, b * H, x * H, y * H, n]), 0.006),
    cone(bone, at(0.022, 0.016, -0.007), at(0.05, 0.038, -0.013), 0.0182, 0.0154, 0.011), // ball of the thumb
    cone(bone, at(0.02, -0.018, -0.007), at(0.07, -0.028, -0.006), 0.0142, 0.0115, 0.009), // heel of the hand
    cone(bone, at(0.05, 0.044, -0.013), at(0.076, 0.028, -0.004), 0.0086, 0.0072, 0.008), // web
  ];
}

export function fingerPrims(f: Finger, s: number): Prim[] {
  const S = s > 0 ? 'L' : 'R';
  const [a, b, c] = fingerPoints(f, s);
  const [ra, rb, rc] = RADII[f];
  const root = add(a, mul(unit(sub(b, a)), -0.012));
  return [
    cone(`hand${S}`, root, a, ra, ra, 0.0028),
    cone(`${f}1${S}`, a, b, ra, rb, 0.0024),
    cone(`${f}2${S}`, b, c, rb, rc, 0.002),
  ];
}

export const handPrims = (s: number): Prim[] => [forearmTube(s), ...palmPrims(s), ...FINGERS.flatMap((f) => fingerPrims(f, s))];

// ---------------------------------------------------------------- the suited body
// Designed like a film character: a clear V from broad shoulders to a narrow
// waist and hips, long legs with a bold calf over a thin ankle, big hands and feet.
const TORSO: [number, number, number, number, number, number][] = [
  // y, half width, front, back, centre z, squareness
  [0.858, 0.043, 0.032, 0.042, -0.012, 2], [0.885, 0.099, 0.056, 0.068, -0.012, 2.2], [0.93, 0.125, 0.072, 0.079, -0.012, 2.3],
  [0.99, 0.12, 0.077, 0.075, -0.006, 2.3], [1.05, 0.113, 0.076, 0.068, 0.002, 2.3], [1.11, 0.114, 0.076, 0.066, 0.006, 2.35],
  [1.18, 0.129, 0.081, 0.072, 0.003, 2.4], [1.25, 0.153, 0.09, 0.088, -0.004, 2.5], [1.32, 0.174, 0.097, 0.096, -0.01, 2.6],
  [1.38, 0.18, 0.096, 0.096, -0.014, 2.5], [1.42, 0.17, 0.081, 0.086, -0.018, 2.2], [1.455, 0.126, 0.064, 0.072, -0.019, 2],
  [1.49, 0.064, 0.049, 0.055, -0.017, 2], [1.51, 0.038, 0.036, 0.042, -0.014, 2],
];

function torsoPrims(): Prim[] {
  const out: Prim[] = [column('chest', TORSO)];
  for (const s of SIDES) {
    out.push(
      cone('chest', [0.022 * s, 1.482, -0.032], [0.178 * s, 1.432, -0.022], 0.022, 0.031, 0.028), // trapezius
      cone('chest', [0.017 * s, 1.453, 0.036], [0.162 * s, 1.446, 0.008], 0.0055, 0.0065, 0.026), // collarbone
      ellipsoid('chest', [0.076 * s, 1.33, -0.083], [0.048, 0.078, 0.02], 0.045), // shoulder blade
      ellipsoid('hips', [0.052 * s, 0.922, -0.043], [0.055, 0.07, 0.047], 0.02), // glute
    );
  }
  return out;
}

function armPrims(s: number): Prim[] {
  const S = s > 0 ? 'L' : 'R';
  const sho = joint('upperArm', s), elb = joint('foreArm', s);
  return [
    ellipsoid(`upperArm${S}`, add(sho, [-0.002 * s, -0.01, -0.001]), [0.058, 0.06, 0.057], 0.026), // shoulder cap
    limb(`upperArm${S}`, sho, elb, s, [
      [-0.03, 0.022, 0.022, 0.022, -0.002, 0, 2], [0, 0.044, 0.045, 0.045, -0.002, 0, 2], [0.042, 0.054, 0.052, 0.052, 0.004, 0, 2],
      [0.095, 0.0455, 0.047, 0.046, 0.002, 0, 2], [0.145, 0.0355, 0.04, 0.038, 0, 0.002, 2], [0.19, 0.0355, 0.041, 0.038, 0, 0.002, 2],
      [0.245, 0.031, 0.033, 0.034, 0, 0, 2], [0.296, 0.0295, 0.029, 0.031, 0, 0, 2], [0.314, 0.026, 0.026, 0.027, 0, 0, 2],
    ], 0.012),
    ellipsoid(`foreArm${S}`, add(elb, [0, 0.002, -0.02]), [0.015, 0.022, 0.015], 0.014), // point of the elbow
    forearmTube(s),
  ];
}

function legPrims(s: number): Prim[] {
  const S = s > 0 ? 'L' : 'R';
  const hip = joint('thigh', s), knee = joint('shin', s), ank = joint('foot', s);
  const x = ank[0] + 0.003 * s;
  const foot: Station[] = ([
    // z, half width, top, sole, outward offset, centre height, squareness
    [-0.086, 0.004, 0.006, 0.008, 0, 0.038, 2], [-0.083, 0.02, 0.024, 0.024, 0, 0.038, 2], [-0.072, 0.033, 0.042, 0.032, 0, 0.036, 2.5],
    [-0.05, 0.038, 0.06, 0.032, 0, 0.036, 2.7], [-0.02, 0.041, 0.078, 0.032, 0, 0.036, 2.6], [0.022, 0.045, 0.058, 0.032, 0, 0.036, 2.5],
    [0.07, 0.049, 0.038, 0.03, 0.001, 0.034, 2.6], [0.12, 0.054, 0.028, 0.027, 0.002, 0.031, 2.8], [0.162, 0.051, 0.022, 0.024, 0.002, 0.028, 2.7],
    [0.19, 0.041, 0.017, 0.02, 0.001, 0.027, 2.4], [0.205, 0.031, 0.012, 0.016, 0.002, 0.027, 2.1], [0.213, 0.014, 0.007, 0.009, 0, 0.027, 2],
    [0.216, 0.003, 0.002, 0.003, 0, 0.027, 2],
  ] as [number, number, number, number, number, number, number][]).map(([z, w, t, b, o, y, n]) => [z, w, t, b, o * s, y, n]);
  return [
    limb(`thigh${S}`, hip, knee, s, [
      [-0.03, 0.042, 0.05, 0.056, -0.004, 0, 2], [0.02, 0.062, 0.071, 0.072, -0.005, -0.002, 2], [0.09, 0.071, 0.078, 0.071, -0.002, 0, 2.1],
      [0.17, 0.066, 0.074, 0.064, 0.001, 0.004, 2], [0.26, 0.052, 0.059, 0.05, 0.001, 0.006, 2], [0.33, 0.042, 0.047, 0.04, 0, 0.004, 2],
      [0.38, 0.038, 0.04, 0.036, 0, 0.002, 2], [0.41, 0.0385, 0.0405, 0.036, 0, 0, 2.2], [0.43, 0.035, 0.037, 0.035, 0, 0, 2],
    ], 0.022),
    limb(`shin${S}`, knee, ank, s, [
      [-0.02, 0.036, 0.039, 0.035, 0, 0, 2], [0, 0.0385, 0.0405, 0.036, 0, 0, 2.2], [0.05, 0.039, 0.035, 0.044, 0.001, -0.002, 2],
      [0.115, 0.049, 0.033, 0.064, 0.001, -0.005, 2], [0.175, 0.046, 0.031, 0.058, 0, -0.004, 2], [0.25, 0.032, 0.0285, 0.035, 0, -0.001, 2],
      [0.33, 0.0228, 0.024, 0.025, 0, 0, 2], [0.385, 0.0225, 0.0245, 0.027, 0, 0, 2], [0.427, 0.026, 0.027, 0.03, 0, 0, 2],
      [0.45, 0.023, 0.026, 0.028, 0, 0, 2],
    ], 0.004),
    ellipsoid(`shin${S}`, add(knee, [0, 0.006, 0.026]), [0.021, 0.028, 0.016], 0.018), // kneecap
    ellipsoid(`shin${S}`, add(ank, [0.017 * s, 0.004, 0]), [0.011, 0.016, 0.013], 0.012),
    ellipsoid(`shin${S}`, add(ank, [-0.016 * s, 0.012, 0.002]), [0.011, 0.016, 0.013], 0.012),
    cone(`foot${S}`, add(ank, [0, 0.04, -0.002]), add(ank, [0, -0.03, -0.006]), 0.0245, 0.033, 0.018),
    tube(`foot${S}`, [x, 0, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0], foot, 0.016),
    carve(ellipsoid(`foot${S}`, [x - 0.045 * s, -0.008, 0.035], [0.027, 0.025, 0.052], 0.012)), // arch
  ];
}

export function bodyField(): Prim[] {
  return [...torsoPrims(), ...neckPrims(), ...armPrims(1), ...armPrims(-1), ...legPrims(1), ...legPrims(-1)];
}

// ---------------------------------------------------------------- skin weights
/** fields that tell torso from arm and palm from finger */
const groups = { torso: [...torsoPrims(), ...neckPrims()], arm: SIDES.map((s) => armPrims(s)), palm: SIDES.map((s) => palmPrims(s)) };

export interface Skin { bones: number[]; weights: number[] }

function pack(w: Map<string, number>): Skin {
  const top = [...w.entries()].filter((e) => e[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((q, v) => q + v[1], 0) || 1;
  const bones = [0, 0, 0, 0], weights = [0, 0, 0, 0];
  top.forEach(([name, v], i) => { bones[i] = BONE_INDEX[name]; weights[i] = v / sum; });
  return { bones, weights };
}

/** body-wide weights as a function of position; every layer uses it, so they move together */
export function bodyWeights(p: Vec3): Map<string, number> {
  const out = new Map<string, number>();
  const put = (name: string, v: number) => { if (v > 0) out.set(name, (out.get(name) ?? 0) + v); };
  const [x, y, z] = p, ax = Math.abs(x);
  const s = x >= 0 ? 1 : -1, i = s > 0 ? 0 : 1, S = s > 0 ? 'L' : 'R';
  let rest = 1;

  // arms: chest -> helper -> upper arm, so a raised arm doesn't collapse the shoulder
  const sho = joint('upperArm', s), elb = joint('foreArm', s), wr = joint('hand', s);
  if (ax > 0.085 && y < 1.53 && y > 0.6) {
    const u = dot(sub(p, sho), unit(sub(elb, sho)));
    const dArm = Math.min(0.5, fieldDist(groups.arm[i], x, y, z)), dTorso = Math.min(0.5, fieldDist(groups.torso, x, y, z));
    const a = dArm > 0.035 ? 0 : 1 / (1 + Math.exp((dArm - dTorso) / 0.01));
    const t = smoothstep(0.09, 0.15, u);
    const alpha = smoothstep(-0.05, 0.09, u) * (smoothstep(0, 0.7, a) * (1 - t) + smoothstep(0.2, 0.8, a) * t);
    if (alpha > 0) {
      rest = Math.max(0, 1 - 2 * alpha);
      put(`delt${S}`, alpha < 0.5 ? 2 * alpha : 2 * (1 - alpha));
      const upper = Math.max(0, 2 * alpha - 1);
      const fore = smoothstep(-0.045, 0.045, dot(sub(p, elb), unit(sub(wr, elb))));
      const hand = smoothstep(-0.028, 0.018, dot(sub(p, wr), handDir(s)));
      put(`upperArm${S}`, upper * (1 - fore));
      put(`foreArm${S}`, upper * fore * (1 - hand));
      put(`hand${S}`, upper * fore * hand);
    }
  }
  // legs: pelvis -> helper -> thigh, split left/right through the crotch
  if (y < 1.03 && rest > 0) {
    const left = y < 0.84 ? (x >= 0 ? 1 : 0) : smoothstep(-0.02, 0.02, x);
    for (const [side, share] of [[1, left], [-1, 1 - left]] as const) {
      if (share <= 0) continue;
      const Q = side > 0 ? 'L' : 'R';
      const hip = joint('thigh', side), knee = joint('shin', side), ank = joint('foot', side);
      let t = dot(sub(p, hip), unit(sub(knee, hip))) + 0.45 * (ax - 0.095);
      t -= 0.038 * smoothstep(0, 0.075, -z - 0.01); // the seat stays with the pelvis longer
      const alpha = smoothstep(-0.065, 0.105, t);
      const have = rest * share;
      put('hips', have * Math.max(0, 1 - 2 * alpha) * (1 - smoothstep(0.99, 1.09, y)));
      put('spine', have * Math.max(0, 1 - 2 * alpha) * smoothstep(0.99, 1.09, y));
      put(`groin${Q}`, have * (alpha < 0.5 ? 2 * alpha : 2 * (1 - alpha)));
      const thigh = have * Math.max(0, 2 * alpha - 1);
      const shin = smoothstep(-0.052, 0.052, dot(sub(p, knee), unit(sub(ank, knee))));
      const foot = 1 - smoothstep(0.075, 0.15, y);
      const toe = smoothstep(0.09, 0.13, z) * (y < 0.09 ? 1 : 0);
      put(`thigh${Q}`, thigh * (1 - shin));
      put(`shin${Q}`, thigh * shin * (1 - foot));
      put(`foot${Q}`, thigh * shin * foot * (1 - toe));
      put(`toe${Q}`, thigh * shin * foot * toe);
    }
    return out;
  }
  // trunk
  const a1 = smoothstep(0.99, 1.09, y), a2 = smoothstep(1.15, 1.28, y);
  const a3 = smoothstep(1.462, 1.532, y) * (1 - smoothstep(0.05, 0.085, ax) * (1 - smoothstep(1.52, 1.565, y)));
  const a4 = smoothstep(-0.024, 0.022, y - 1.566 + 0.25 * z);
  const collar = smoothstep(0.045, 0.165, ax) * smoothstep(1.33, 1.44, y) * 0.9;
  put('hips', rest * (1 - a1));
  put('spine', rest * a1 * (1 - a2));
  put('chest', rest * a1 * a2 * (1 - a3) * (1 - collar));
  put(`shoulder${S}`, rest * a1 * a2 * (1 - a3) * collar);
  put('neck', rest * a1 * a2 * a3 * (1 - a4));
  put('head', rest * a1 * a2 * a3 * a4);
  return out;
}

export const bodySkin = (p: Vec3): Skin => pack(bodyWeights(p));

export function handSkin(p: Vec3, s: number): Skin {
  const S = s > 0 ? 'L' : 'R', i = s > 0 ? 0 : 1;
  const along = dot(sub(p, flip(HAND_FRAME.wrist, s)), handDir(s));
  if (along < 0.018) return pack(bodyWeights(p));
  const { finger: best, dist: bd } = nearestFinger(p, s);
  const [a, b] = fingerPoints(best, s);
  const dir = unit(sub(b, a)), t = dot(sub(p, a), dir);
  const near = smoothstep(-0.005, 0.006, fieldDist(groups.palm[i], ...p) - bd);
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

/** the joints where a surface needs more vertices to bend well */
const BENDS: Vec3[] = SIDES.flatMap((s) => [joint('upperArm', s), joint('foreArm', s), joint('thigh', s), joint('shin', s), joint('foot', s)]);
export const bendEdge = (fine: number, coarse: number, radius = 0.1) => (x: number, y: number, z: number) =>
  (BENDS.some((j) => Math.hypot(x - j[0], y - j[1], z - j[2]) < radius) ? fine : coarse);

export const wristAlong = (p: Vec3, s: number) => dot(sub(p, flip(HAND_FRAME.wrist, s)), handDir(s));

/** height of the suit's neckline; lower at the throat than at the nape */
export const collarY = (p: Vec3) => 1.53 - 0.2 * p[2];

export function suitSurfaces(): { body: Surface; hands: Surface[] } {
  const body = sculpt(bodyField(), { voxel: 0.0042, target: 32000, maxEdge: bendEdge(0.013, 0.024, 0.09) });
  // hands are cut off above the wrist and re-meshed much finer
  const nearHand = (p: Vec3) => Math.abs(p[0]) > 0.34 && p[1] < 1.05 && p[1] > 0.6;
  keep(body, (p) => (nearHand(p) ? -0.0245 - wristAlong(p, Math.sign(p[0])) : 1));
  keep(body, (p) => (p[1] > 1.46 && Math.abs(p[0]) < 0.12 ? collarY(p) - p[1] : 1));
  const hands = SIDES.map((s) => keep(
    sculpt(handPrims(s), { voxel: 0.0019, target: 8500, smoothing: 1, skin: (p) => handSkin(p, s), maxEdge: () => 0.012 }),
    (p) => wristAlong(p, s) + 0.027,
  ));
  return { body, hands };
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

/** lay flat shapes (metres) onto the suit from the front (dir 1) or the back (-1) */
function lay(prims: Prim[], polys: Flat[][], dir: 1 | -1, lift: number, step: number, on?: (x: number, y: number) => Vert | null): Surface {
  const sd = (x: number, y: number) => Math.min(...polys.map((q) => polyDist(q, x, y)));
  const xs = polys.flat().map((p) => p[0]), ys = polys.flat().map((p) => p[1]);
  const x0 = Math.min(...xs) - step, x1 = Math.max(...xs) + step, y0 = Math.min(...ys) - step, y1 = Math.max(...ys) + step;
  const out: Surface = { verts: [], tris: [] };
  const ids = new Map<string, number>();
  const place = (x: number, y: number): Vert | null => {
    let z = dir * 0.25;
    for (let k = 0; k < 800 && z * dir > 0; k++) {
      const d = fieldDist(prims, x, y, z);
      if (d < 0.0004) {
        const at: Vec3 = [x, y, z], n = gradient(prims, at);
        return { p: add(at, mul(n, lift)), n, ...bodySkin(at) };
      }
      z -= dir * Math.min(Math.max(d, 0.0004), 0.008);
    }
    return null;
  };
  const vert = (i: number, j: number): number => {
    const key = `${i},${j}`;
    let id = ids.get(key);
    if (id !== undefined) return id;
    const v = (on ?? place)(x0 + i * step, y0 + j * step);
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
 * The front of a mesh under (x, y), a hair proud of it: laid on the mask's own
 * triangles, so the lens cannot stand off it at the temple or dip into it.
 */
function onFront(mesh: Surface, lift: number, ymin: number) {
  const faces: Vert[][] = [];
  for (let i = 0; i < mesh.tris.length; i += 3) {
    const t = [0, 1, 2].map((k) => mesh.verts[mesh.tris[i + k]]);
    if (t.some((v) => v.p[1] > ymin && v.p[2] > -0.03)) faces.push(t);
  }
  return (x: number, y: number): Vert | null => {
    let best: Vert | null = null;
    for (const [a, b, c] of faces) {
      const d = (b.p[1] - c.p[1]) * (a.p[0] - c.p[0]) + (c.p[0] - b.p[0]) * (a.p[1] - c.p[1]);
      if (Math.abs(d) < 1e-12) continue;
      const u = ((b.p[1] - c.p[1]) * (x - c.p[0]) + (c.p[0] - b.p[0]) * (y - c.p[1])) / d;
      const v = ((c.p[1] - a.p[1]) * (x - c.p[0]) + (a.p[0] - c.p[0]) * (y - c.p[1])) / d, w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
      const mix = (f: (q: Vert) => Vec3) => [0, 1, 2].map((k) => u * f(a)[k] + v * f(b)[k] + w * f(c)[k]) as Vec3;
      const p = mix((q) => q.p);
      if (best && best.p[2] >= p[2]) continue;
      const n = mix((q) => q.n), l = Math.hypot(...n) || 1;
      const unit: Vec3 = [n[0] / l, n[1] / l, n[2] / l];
      best = { p, n: unit, ...bodySkin(p) };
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
    out.push({ surface: lay([], [side(rim)], 1, 0, 0.0014, onFront(mask, 0.0008, 1.6)), tone: 'rim' });
    out.push({ surface: lay([], [side(OUTLINE)], 1, 0, 0.0014, onFront(mask, 0.0016, 1.6)), tone: 'fill' });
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
export function emblemSurfaces(): { surface: Surface; dark: boolean }[] {
  const prims = bodyField();
  const out: { surface: Surface; dark: boolean }[] = [];
  for (const [cx, cy, w, h, leg, dir, step] of [[0, 1.276, 0.158, 0.152, 0.075, 1, 0.0026], [0, 1.262, 0.29, 0.31, 0.062, -1, 0.0045]] as const) {
    const at = ([x, y]: Flat): Flat => [cx + x * w, cy + y * h];
    for (const dark of [false, true]) {
      const polys = SHARDS.filter((s) => !!s.dark === dark).map((s) => s.poly.map(at));
      if (!dark) polys.push(...LEGS.map((l) => legPoly(l, leg).map(at)));
      out.push({ surface: lay(prims, polys, dir, 0.0042, step), dark });
    }
  }
  return out;
}
