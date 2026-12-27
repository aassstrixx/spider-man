// Shared humanoid rig definition (used by the model generator and the runtime).
// Bind pose: character faces +Z, up +Y, the character's left is +X. All bones
// have identity rest rotation, so rotations are expressed in character axes.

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

const WRIST_L: Vec3 = [0.442, 0.915, 0.006];
export const HAND_END_L: Vec3 = [0.511, 0.766, 0.022];

/** Left hand frame: down the hand, out of the back of the hand, toward the thumb. */
const HAND_D = unit([HAND_END_L[0] - WRIST_L[0], HAND_END_L[1] - WRIST_L[1], HAND_END_L[2] - WRIST_L[2]]);
const HAND_OUT = flat([1, 0, 0], HAND_D);
const HAND_ACROSS = flat([0, 0, 1], HAND_D, HAND_OUT);
export const HAND_FRAME = { wrist: WRIST_L, d: HAND_D, out: HAND_OUT, across: HAND_ACROSS };

/** Point on the left hand: distance down it, toward the thumb, out of its back. */
/** a touch over life size, so that the hands read without looking like mittens */
export const HAND_SCALE = 1.1;
export function handPoint(along: number, across: number, out = 0): Vec3 {
  const k = HAND_SCALE;
  return add3(add3(add3(WRIST_L, mul3(HAND_D, along * k)), mul3(HAND_ACROSS, across * k)), mul3(HAND_OUT, out * k));
}

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
export type Finger = (typeof FINGERS)[number];
/** knuckle, middle joint and tip of each finger of the left hand (hand coordinates) */
export const FINGER_JOINTS: Record<Finger, [Vec3, Vec3, Vec3]> = {
  thumb: [[0.028, 0.026, -0.008], [0.058, 0.049, -0.016], [0.088, 0.06, -0.022]],
  index: [[0.089, 0.03, 0], [0.123, 0.0325, -0.003], [0.158, 0.0345, -0.01]],
  middle: [[0.093, 0.0088, 0], [0.131, 0.0092, -0.003], [0.17, 0.0095, -0.011]],
  ring: [[0.089, -0.0122, 0], [0.124, -0.0135, -0.003], [0.161, -0.0148, -0.011]],
  pinky: [[0.08, -0.032, -0.001], [0.107, -0.0355, -0.004], [0.136, -0.039, -0.01]],
};
const fingerBones: BoneDef[] = FINGERS.flatMap((f) => {
  const [a, b] = FINGER_JOINTS[f];
  return [
    { name: `${f}1L`, parent: 'handL', pos: handPoint(...a) },
    { name: `${f}2L`, parent: `${f}1L`, pos: handPoint(...b) },
  ];
});

const half: BoneDef[] = [
  { name: 'shoulderL', parent: 'chest', pos: [0.055, 1.42, -0.005] },
  { name: 'upperArmL', parent: 'shoulderL', pos: [0.199, 1.415, -0.01] },
  { name: 'foreArmL', parent: 'upperArmL', pos: [0.333, 1.152, -0.02] },
  { name: 'handL', parent: 'foreArmL', pos: WRIST_L },
  { name: 'thighL', parent: 'hips', pos: [0.095, 0.93, 0.0] },
  { name: 'shinL', parent: 'thighL', pos: [0.11, 0.52, 0.01] },
  { name: 'footL', parent: 'shinL', pos: [0.12, 0.095, -0.02] },
  { name: 'toeL', parent: 'footL', pos: [0.125, 0.035, 0.11] },
  // helper joints that take half of a limb's rotation so shoulders and hips don't collapse
  { name: 'deltL', parent: 'shoulderL', pos: [0.199, 1.415, -0.01] },
  { name: 'groinL', parent: 'hips', pos: [0.095, 0.93, 0.0] },
  // half-way joints inside the elbow and knee, and a share of the wrist's turn
  // along the forearm (posed by the runtime, see Character.joints)
  { name: 'elbowL', parent: 'upperArmL', pos: [0.333, 1.152, -0.02] },
  { name: 'kneeL', parent: 'thighL', pos: [0.11, 0.52, 0.01] },
  { name: 'twistL', parent: 'foreArmL', pos: [0.3875, 1.0335, -0.007] },
  ...fingerBones,
];

const mirror = (b: BoneDef): BoneDef => ({
  name: b.name.replace(/L$/, 'R'),
  parent: b.parent ? b.parent.replace(/L$/, 'R') : null,
  pos: [-b.pos[0], b.pos[1], b.pos[2]],
});

export const BONES: BoneDef[] = [
  { name: 'hips', parent: null, pos: [0, 0.98, 0] },
  { name: 'spine', parent: 'hips', pos: [0, 1.09, -0.005] },
  { name: 'chest', parent: 'spine', pos: [0, 1.25, -0.01] },
  { name: 'neck', parent: 'chest', pos: [0, 1.48, -0.005] },
  { name: 'head', parent: 'neck', pos: [0, 1.565, 0.005] },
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
