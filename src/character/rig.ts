// Shared humanoid rig definition (used by the model generator and the runtime).
// Bind pose: character faces +Z, up +Y, the character's left is +X. All bones
// have identity rest rotation, so rotations are expressed in character axes.
//
// The proportions are a lean, long-limbed teenage athlete's, measured from a
// turnaround sheet as shares of the stature (1.75 m): 7.26 heads, the hip joint
// at 0.545, the knee at 0.28, the crotch at 0.49, shoulders 0.24 across, a waist
// of 0.10, a narrow pelvis, long hands.

import { Quaternion, Vector3 } from 'three';

export type Vec3 = [number, number, number];

export interface BoneDef {
  name: string;
  parent: string | null;
  pos: Vec3; // world position in bind pose
}

const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => mul3(a, 1 / (Math.hypot(...a) || 1));
const flat = (a: Vec3, ...n: Vec3[]): Vec3 => unit(n.reduce((v, m) => add3(v, mul3(m, -dot3(v, m))), a));

const WRIST_L: Vec3 = [0.4057, 0.9108, 0.0035];
export const HAND_END_L: Vec3 = [0.4855, 0.7388, 0.0225];

/** Left hand frame: down the hand, out of the back of the hand, toward the thumb. */
const HAND_D = unit([HAND_END_L[0] - WRIST_L[0], HAND_END_L[1] - WRIST_L[1], HAND_END_L[2] - WRIST_L[2]]);
const HAND_OUT = flat([1, 0, 0], HAND_D);
const HAND_ACROSS = flat([0, 0, 1], HAND_D, HAND_OUT);
export const HAND_FRAME = { wrist: WRIST_L, d: HAND_D, out: HAND_OUT, across: HAND_ACROSS };

/** Point on the left hand: distance down it, toward the thumb, out of its back. */
/** a touch over life size, so that the hands read without looking like mittens */
export const HAND_SCALE = 1.175;
/** and narrow: a slim hand with long fingers */
export const HAND_NARROW = 0.93;
export function handPoint(along: number, across: number, out = 0): Vec3 {
  const k = HAND_SCALE;
  return add3(add3(add3(WRIST_L, mul3(HAND_D, along * k)), mul3(HAND_ACROSS, across * k * HAND_NARROW)), mul3(HAND_OUT, out * k));
}

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
export type Finger = (typeof FINGERS)[number];
/** knuckle, middle joint and tip of each finger of the left hand (hand coordinates) */
export const FINGER_JOINTS: Record<Finger, [Vec3, Vec3, Vec3]> = {
  thumb: [[0.028, 0.026, -0.008], [0.061, 0.05, -0.016], [0.094, 0.062, -0.022]],
  index: [[0.089, 0.03, 0], [0.1265, 0.0326, -0.003], [0.165, 0.0348, -0.01]],
  middle: [[0.093, 0.0088, 0], [0.135, 0.0092, -0.003], [0.178, 0.0096, -0.011]],
  ring: [[0.089, -0.0122, 0], [0.1275, -0.0136, -0.003], [0.168, -0.015, -0.011]],
  pinky: [[0.08, -0.032, -0.001], [0.1097, -0.0358, -0.004], [0.1416, -0.0396, -0.01]],
};
const fingerBones: BoneDef[] = FINGERS.flatMap((f) => {
  const [a, b] = FINGER_JOINTS[f];
  return [
    { name: `${f}1L`, parent: 'handL', pos: handPoint(...a) },
    { name: `${f}2L`, parent: `${f}1L`, pos: handPoint(...b) },
  ];
});

const half: BoneDef[] = [
  { name: 'shoulderL', parent: 'chest', pos: [0.046, 1.395, -0.008] },
  { name: 'upperArmL', parent: 'shoulderL', pos: [0.17, 1.395, -0.012] },
  { name: 'foreArmL', parent: 'upperArmL', pos: [0.3012, 1.1377, -0.0212] },
  { name: 'handL', parent: 'foreArmL', pos: WRIST_L },
  { name: 'thighL', parent: 'hips', pos: [0.082, 0.955, 0.0] },
  { name: 'shinL', parent: 'thighL', pos: [0.094, 0.49, 0.008] },
  { name: 'footL', parent: 'shinL', pos: [0.104, 0.095, -0.02] },
  { name: 'toeL', parent: 'footL', pos: [0.11, 0.035, 0.105] },
  // helper joints that take half of a limb's rotation so shoulders and hips don't collapse
  { name: 'deltL', parent: 'shoulderL', pos: [0.17, 1.395, -0.012] },
  { name: 'groinL', parent: 'hips', pos: [0.082, 0.955, 0.0] },
  // half-way joints inside the elbow and knee, and a share of the wrist's turn
  // along the forearm (posed by the runtime, see Character.joints)
  { name: 'elbowL', parent: 'upperArmL', pos: [0.3012, 1.1377, -0.0212] },
  { name: 'kneeL', parent: 'thighL', pos: [0.094, 0.49, 0.008] },
  { name: 'twistL', parent: 'foreArmL', pos: [0.3535, 1.0242, -0.0088] },
  ...fingerBones,
];

const mirror = (b: BoneDef): BoneDef => ({
  name: b.name.replace(/L$/, 'R'),
  parent: b.parent ? b.parent.replace(/L$/, 'R') : null,
  pos: [-b.pos[0], b.pos[1], b.pos[2]],
});

export const BONES: BoneDef[] = [
  { name: 'hips', parent: null, pos: [0, 0.99, 0] },
  { name: 'spine', parent: 'hips', pos: [0, 1.085, -0.006] },
  { name: 'chest', parent: 'spine', pos: [0, 1.228, -0.014] },
  { name: 'neck', parent: 'chest', pos: [0, 1.437, -0.012] },
  { name: 'head', parent: 'neck', pos: [0, 1.51, 0.004] },
  ...half,
  ...half.map(mirror),
];

export const BONE_INDEX: Record<string, number> = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
export const bonePos = (name: string): Vec3 => BONES[BONE_INDEX[name]].pos;

const smooth01 = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How far the collarbone follows an arm pointing along `dir` (chest space):
 * returns Euler angles (x, y, z) for the shoulder bone of side s (+1 left).
 */
export function clavicle(dir: Vec3, s: number): Vec3 {
  return [0, -s * 0.2 * Math.max(0, dir[2]), s * 0.42 * smooth01(-0.45, 1, dir[1])];
}

/**
 * Local rotation of a finger joint as axis-angle pairs, applied spread first.
 * curl is radians of bend toward the palm, spread fans the fingers apart.
 */
export function fingerRotation(finger: Finger, joint: 1 | 2, s: number, curl: number, spread: number): { axis: Vec3; angle: number }[] {
  const flip = (v: Vec3): Vec3 => [v[0] * s, v[1], v[2]];
  const cross = (a: Vec3, b: Vec3): Vec3 => unit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
  const [a, b] = FINGER_JOINTS[finger];
  const pa = handPoint(...a), pb = handPoint(...b);
  const dir = flip(unit([pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]]));
  const palm = flip(mul3(HAND_OUT, -1)), across = flip(HAND_ACROSS);
  if (finger === 'thumb') {
    // the thumb folds across the palm rather than straight into it
    const toward = unit(add3(mul3(palm, 0.6), mul3(across, -0.8)));
    return [{ axis: cross(dir, toward), angle: curl * (joint === 1 ? 0.45 : 0.6) - (joint === 1 ? spread * 0.3 : 0) }];
  }
  const out: { axis: Vec3; angle: number }[] = [{ axis: cross(dir, palm), angle: curl * (joint === 1 ? 1 : 1.15) }];
  if (joint === 1) {
    const fan = { index: 0.17, middle: 0.04, ring: -0.09, pinky: -0.23 }[finger];
    out.unshift({ axis: cross(dir, across), angle: fan * spread });
  }
  return out;
}

/** Local rotation of one finger joint, shared by the baked clips and the live grip. */
export function fingerQuat(finger: Finger, joint: 1 | 2, s: number, curl: number, spread: number): Quaternion {
  const q = new Quaternion();
  for (const r of fingerRotation(finger, joint, s, curl, spread)) q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(...r.axis), r.angle));
  return q;
}
