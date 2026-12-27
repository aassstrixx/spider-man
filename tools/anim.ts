// The animation system: key poses are joined by splines, parts of the body are
// given small delays so they never move in unison, limbs follow through on
// damped springs, and feet and hands can be planted with inverse kinematics.
import { AnimationClip, Euler, Matrix4, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { BONES, FINGERS, HAND_FRAME, bonePos, clavicle, fingerQuat, type Vec3 } from '../src/character/rig';

/** Limb directions are given in the parent torso's frame: x = left, y = up, z = forward.
 *  Values are written for the LEFT limb's "outward" sense on both sides (x>0 = away from body). */
export interface Pose {
  root?: Vec3; // hips translation offset
  hips?: Vec3; spine?: Vec3; chest?: Vec3; neck?: Vec3; head?: Vec3; // euler XYZ (x>0 leans forward)
  aL?: Vec3; fL?: Vec3; aR?: Vec3; fR?: Vec3; // upper arm / forearm directions
  tL?: Vec3; sL?: Vec3; tR?: Vec3; sR?: Vec3; // thigh / shin directions
  /** planted ankle / wrist positions in model space (x outward); they override the directions */
  kL?: Vec3; kR?: Vec3; hL?: Vec3; hR?: Vec3;
  yL?: number; yR?: number; // planted foot turned out
  splay?: number; // knees of planted legs pushed apart
  kneeOut?: Vec3; // the way a planted leg's knee bends (x outward), in place of the usual
  flat?: number; // planted hands laid palm down, fingers ahead (0 or 1)
  pL?: number; pR?: number; // foot pitch (>0 toes down)
  gL?: number; gR?: number; // finger curl: 0 flat, 0.3 relaxed, 1.4 fist
  oL?: number; oR?: number; // finger spread
  roll?: number; // turn of the whole body about its own long axis (after `hips`)
}

export const BASE: Pose = {
  aL: [0.19, -1, -0.01], fL: [0.12, -1, 0.17], aR: [0.19, -1, -0.01], fR: [0.12, -1, 0.17],
  tL: [0.05, -1, 0], sL: [0.02, -1, -0.02], tR: [0.05, -1, 0], sR: [0.02, -1, -0.02],
};
export const P = (o: Pose): Pose => ({ ...BASE, ...o });

/** height of the ankle joint with the sole flat on the floor */
export const ANKLE = 0.095;

const v = (a: Vec3) => new Vector3(...a);
const arr = (a: Vector3): Vec3 => [a.x, a.y, a.z];
const side = (p: Vec3, s: number): Vec3 => [p[0] * s, p[1], p[2]];
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

/** rotation taking the frame (dir a, pole a) onto (dir b, pole b) */
function between(a: Vector3, poleA: Vector3, b: Vector3, poleB: Vector3): Quaternion {
  const frame = (d: Vector3, p: Vector3) => {
    const e1 = d.clone().normalize();
    const e2 = p.clone().addScaledVector(e1, -p.dot(e1));
    if (e2.lengthSq() < 1e-6) e2.copy(Math.abs(e1.z) < 0.9 ? Z : Y).addScaledVector(e1, -(Math.abs(e1.z) < 0.9 ? e1.z : e1.y));
    e2.normalize();
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(e1, e2, new Vector3().crossVectors(e1, e2)));
  };
  return frame(b, poleB).multiply(frame(a, poleA).invert());
}

/** middle joint of a two-bone limb reaching from `root` to `target`, bending toward `pole` */
function twoBone(root: Vector3, target: Vector3, pole: Vector3, l1: number, l2: number) {
  const u = target.clone().sub(root);
  const d = Math.max(Math.abs(l1 - l2) + 0.002, Math.min(l1 + l2 - 0.0005, u.length()));
  u.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const bend = pole.clone().addScaledVector(u, -pole.dot(u));
  if (bend.lengthSq() < 1e-6) bend.copy(Y).addScaledVector(u, -u.y);
  bend.normalize();
  const mid = root.clone().addScaledVector(u, a).addScaledVector(bend, Math.sqrt(Math.max(0, l1 * l1 - a * a)));
  return { mid, end: root.clone().addScaledVector(u, d), bend };
}

const clampTo = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** the foot relative to its shin: `pitch` > 0 points the toes */
function ankle(pitch: number, turn: number): Quaternion {
  return new Quaternion().setFromEuler(new Euler(clampTo(pitch, -0.65, 1.1), turn, 0, 'YXZ'));
}

/**
 * Hip and knee rotations for a leg wanted along `thigh` and `shin` (pelvis
 * frame). Whatever is asked for, the result is a leg a person could make: the
 * hip stays in range, the knee only folds backwards, and the hip rolls no
 * further than it can to bring the knee's hinge into the right plane.
 */
function legJoints(tu: Vector3, tl: Vector3, s: number, thigh: Vector3, shin: Vector3) {
  const wanted = thigh.clone().normalize(), below = shin.clone().normalize();
  // the hip: how far out to the side, and how far forward or back
  const out = clampTo(wanted.x * s, -0.45, 0.82);
  let sag = Math.atan2(wanted.z, -wanted.y);
  if (sag < -2.4) sag += Math.PI * 2;
  // (flexed and stretched as far as they go, two poses must still be under half a
  // turn apart, or a blend between them swings the leg round the wrong way)
  sag = clampTo(sag, -0.7, 2.18);
  const reach = Math.sqrt(1 - out * out);
  const t = new Vector3(out * s, -Math.cos(sag) * reach, Math.sin(sag) * reach);
  // where the kneecap faces with no roll of the hip
  const ref = new Vector3(0, Math.sin(sag), Math.cos(sag));
  ref.addScaledVector(t, -ref.dot(t)).normalize();
  // the knee: how much it is folded, and which way the fold asks the kneecap to face
  let flex = Math.acos(clampTo(below.dot(t), -1, 1));
  const bend = below.clone().addScaledVector(t, -below.dot(t));
  let roll = 0;
  if (bend.length() > 1e-3) {
    const want = bend.normalize().negate();
    roll = Math.atan2(new Vector3().crossVectors(ref, want).dot(t), ref.dot(want));
    // a shin ahead of its thigh would be a knee bent backwards: straighten it
    if (Math.abs(roll) > 2.0) { roll = 0; flex = Math.min(flex, 0.06); }
  }
  roll = clampTo(roll, -0.95, 0.95) * clampTo(flex / 0.5, 0, 1);
  flex = Math.min(flex, 2.55);
  const front = ref.applyAxisAngle(t, roll);
  const rest = tu.clone().normalize();
  const hip = between(rest, Z, t, front);
  // the shin is a pure hinge in the thigh's frame
  const forward = Z.clone().addScaledVector(rest, -Z.dot(rest)).normalize();
  const hinge = new Vector3().crossVectors(rest, forward.clone().negate()).normalize();
  const low = tl.clone().normalize();
  const still = Math.atan2(-low.dot(forward), low.dot(rest));
  return { thigh: hip, shin: new Quaternion().setFromAxisAngle(hinge, flex - still) };
}

/** shoulder and elbow rotations for an arm along `upper` and `lower` (chest frame) */
function elbowJoints(ru: Vector3, rl: Vector3, upper: Vector3, lower: Vector3) {
  const u = upper.clone().normalize(), rest = ru.clone().normalize();
  // where the forearm would fold with the upper arm simply swung into place
  const ref = Z.clone().applyQuaternion(new Quaternion().setFromUnitVectors(rest, u));
  ref.addScaledVector(u, -ref.dot(u)).normalize();
  let flex = u.angleTo(lower);
  const bend = lower.clone().addScaledVector(u, -lower.dot(u));
  let roll = 0;
  if (bend.length() > 1e-3) {
    bend.normalize();
    roll = Math.atan2(new Vector3().crossVectors(ref, bend).dot(u), ref.dot(bend));
  }
  roll = clampTo(roll, -2.0, 2.0) * clampTo(flex / 0.5, 0, 1);
  flex = Math.min(flex, 2.5);
  const forward = Z.clone().addScaledVector(rest, -Z.dot(rest)).normalize();
  const hinge = new Vector3().crossVectors(rest, forward).normalize();
  const low = rl.clone().normalize();
  const still = Math.atan2(low.dot(forward), low.dot(rest));
  return {
    upper: between(rest, Z, u, ref.applyAxisAngle(u, roll)),
    fore: new Quaternion().setFromAxisAngle(hinge, flex - still),
  };
}

export function solvePose(p: Pose): { q: Record<string, Quaternion>; hips: Vector3 } {
  const q: Record<string, Quaternion> = {};
  for (const b of BONES) q[b.name] = new Quaternion();
  const eu = (name: string, e?: Vec3) => { if (e) q[name].setFromEuler(new Euler(e[0], e[1], e[2], 'YXZ')); };
  eu('hips', p.hips); eu('spine', p.spine); eu('chest', p.chest); eu('neck', p.neck); eu('head', p.head);
  if (p.roll) q.hips.multiply(new Quaternion().setFromAxisAngle(Y, p.roll));
  const hips = v(bonePos('hips'));
  if (p.root) hips.add(v(p.root));
  const spineW = q.hips.clone().multiply(q.spine), chestW = spineW.clone().multiply(q.chest);
  const at = (parent: Vector3, rot: Quaternion, child: Vec3, from: Vec3) => v(child).sub(v(from)).applyQuaternion(rot).add(parent);
  const chest = at(at(hips, q.hips, bonePos('spine'), bonePos('hips')), spineW, bonePos('chest'), bonePos('spine'));

  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R';
    const pick = <T>(l: T, r: T) => (s > 0 ? l : r);

    // ---- arm: by direction, or reaching for a planted hand
    const shoulderRest = bonePos(`upperArm${S}`), elbowRest = bonePos(`foreArm${S}`), wristRest = bonePos(`hand${S}`);
    const ru = v(elbowRest).sub(v(shoulderRest)), rl = v(wristRest).sub(v(elbowRest));
    let upperDir = v(side(pick(p.aL, p.aR) ?? [0.19, -1, 0], s)).normalize();
    let lowerDir = v(side(pick(p.fL, p.fR) ?? [0.12, -1, 0.17], s)).normalize();
    const hand = pick(p.hL, p.hR);
    if (hand) {
      const clav = chest.clone().add(v(bonePos(`shoulder${S}`)).sub(v(bonePos('chest'))).applyQuaternion(chestW));
      const root = at(clav, chestW, shoulderRest, bonePos(`shoulder${S}`));
      const pole = new Vector3((p.flat ? 0.45 : 0.7) * s, -0.1, -0.7).applyQuaternion(chestW);
      const k = twoBone(root, v(side(hand, s)), pole, ru.length(), rl.length());
      // back into the chest's frame, where the directions below are expressed
      const inv = chestW.clone().invert();
      upperDir = k.mid.clone().sub(root).normalize().applyQuaternion(inv);
      lowerDir = k.end.clone().sub(k.mid).normalize().applyQuaternion(inv);
    }
    // the elbow is a hinge; the upper arm rolls to put it in the right plane
    const arm = elbowJoints(ru, rl, upperDir, lowerDir);
    q[`upperArm${S}`].copy(arm.upper);
    q[`foreArm${S}`].copy(arm.fore);
    // a hand laid on the floor: palm down, fingers ahead and a little out
    if (hand && p.flat) {
      const d = new Vector3(HAND_FRAME.d[0] * s, HAND_FRAME.d[1], HAND_FRAME.d[2]).normalize();
      const out = new Vector3(HAND_FRAME.out[0] * s, HAND_FRAME.out[1], HAND_FRAME.out[2]).normalize();
      const frame = (a: Vector3, b: Vector3) => new Matrix4().makeBasis(a, b, a.clone().cross(b));
      const to = frame(new Vector3(0.28 * s, 0, 1).normalize(), Y.clone()).multiply(frame(d, out).transpose());
      const forearm = chestW.clone().multiply(arm.upper).multiply(arm.fore);
      q[`hand${S}`].copy(forearm.invert().multiply(new Quaternion().setFromRotationMatrix(to)));
    }
    // the collarbone follows the arm
    q[`shoulder${S}`].setFromEuler(new Euler(...clavicle([upperDir.x, upperDir.y, upperDir.z], s), 'YXZ'));
    q[`upperArm${S}`].premultiply(q[`shoulder${S}`].clone().invert());

    // ---- leg: the hip turns within its range, the knee and ankle are hinges
    const hipRest = bonePos(`thigh${S}`), kneeRest = bonePos(`shin${S}`), ankleRest = bonePos(`foot${S}`);
    const tu = v(kneeRest).sub(v(hipRest)), tl = v(ankleRest).sub(v(kneeRest));
    const toes = pick(p.pL, p.pR) ?? 0;
    const plant = pick(p.kL, p.kR);
    const toHips = q.hips.clone().invert();
    if (plant) {
      const yaw = new Quaternion().setFromAxisAngle(Y, s * (pick(p.yL, p.yR) ?? 0.08));
      const root = at(hips, q.hips, hipRest, bonePos('hips'));
      // Knees point where the toes do: square to the line from hip to ankle, on its
      // forward side, wherever the foot goes (under the body, folded up behind in a
      // stride or thrown out ahead). Bent right over (crawling), they drop toward the
      // surface and splay a little.
      const over = clampTo((Y.clone().applyQuaternion(q.hips).angleTo(Y) - 0.7) / 0.5, 0, 1);
      const line = v(side(plant, s)).sub(root).applyQuaternion(yaw.clone().invert()).normalize();
      const ahead = new Vector3(0, line.z, -line.y);
      if (ahead.lengthSq() < 0.05) ahead.set(0, 0.55, 1);
      ahead.normalize().x = (0.015 + (p.splay ?? 0)) * s;
      const pole = p.kneeOut ? v(side(p.kneeOut, s)).normalize() : ahead.lerp(new Vector3(0.45 * s, -1, 0.5), over).applyQuaternion(yaw);
      const k = twoBone(root, v(side(plant, s)), pole, tu.length(), tl.length());
      const leg = legJoints(tu, tl, s, k.mid.clone().sub(root).applyQuaternion(toHips), k.end.clone().sub(k.mid).applyQuaternion(toHips));
      q[`thigh${S}`].copy(leg.thigh);
      q[`shin${S}`].copy(leg.shin);
      // flat on the floor as far as the ankle allows
      const shinW = q.hips.clone().multiply(leg.thigh).multiply(leg.shin);
      const sole = shinW.invert().multiply(yaw).multiply(new Quaternion().setFromAxisAngle(X, toes));
      const toe = Z.clone().applyQuaternion(sole);
      const pitch = Math.atan2(-toe.y, toe.z), turn = Math.asin(clampTo(toe.x, -1, 1));
      q[`foot${S}`].copy(ankle(pitch, clampTo(turn, -0.8, 0.8)));
    } else {
      const thigh = v(side(pick(p.tL, p.tR) ?? [0.05, -1, 0], s)).normalize();
      const shin = v(side(pick(p.sL, p.sR) ?? [0.02, -1, -0.02], s)).normalize();
      const leg = legJoints(tu, tl, s, thigh, shin);
      q[`thigh${S}`].copy(leg.thigh);
      q[`shin${S}`].copy(leg.shin);
      // a free foot follows its shin: pointed when the pose asks, never bent back on itself
      q[`foot${S}`].copy(ankle(toes * 0.75, 0));
    }

    // ---- fingers
    const curl = pick(p.gL, p.gR) ?? 0.3, spread = pick(p.oL, p.oR) ?? 0.15;
    for (const f of FINGERS) {
      // a relaxed hand closes progressively toward the little finger
      const k = { thumb: 0.8, index: 0.82, middle: 1, ring: 1.08, pinky: 1.14 }[f];
      const amount = curl > 1 ? curl : curl * k;
      for (const j of [1, 2] as const) q[`${f}${j}${S}`].copy(fingerQuat(f, j, s, amount, spread));
    }
  }
  return { q, hips };
}

// ---------------------------------------------------------------- key splines
const VEC = ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'aL', 'fL', 'aR', 'fR', 'tL', 'sL', 'tR', 'sR', 'kL', 'kR', 'hL', 'hR', 'kneeOut'] as const;
const NUM = { pL: 0, pR: 0, gL: 0.3, gR: 0.3, oL: 0.15, oR: 0.15, yL: 0.08, yR: 0.08, roll: 0, splay: 0, flat: 0 } as const;
type VecName = (typeof VEC)[number];
type NumName = keyof typeof NUM;

export type Keys = [number, Pose][];

/** model-space position of an ankle or wrist of a posed figure */
export function jointAt(pose: Pose, bone: string): Vec3 {
  const { q, hips } = solvePose(pose);
  const chain: string[] = [];
  for (let b: string | null = bone; b; b = BONES.find((d) => d.name === b)!.parent) chain.unshift(b);
  const pos = hips.clone(), rot = new Quaternion();
  for (let i = 1; i < chain.length; i++) {
    rot.multiply(q[chain[i - 1]]);
    pos.add(v(bonePos(chain[i])).sub(v(bonePos(chain[i - 1]))).applyQuaternion(rot));
  }
  if (bone.endsWith('R')) pos.x = -pos.x;
  return arr(pos);
}

/** poses that plant a limb and poses that don't can be mixed: fill in where the free limb is */
function fill(keys: Keys): Keys {
  const needs = (['kL', 'kR', 'hL', 'hR'] as const).filter((k) => keys.some(([, p]) => p[k]));
  return keys.map(([t, p]) => {
    const out = { ...p };
    for (const k of needs) if (!out[k]) out[k] = jointAt(p, `${k[0] === 'k' ? 'foot' : 'hand'}${k[1]}`);
    return [t, out];
  });
}

/** Catmull-Rom tangent that never overshoots a turning point (overshoot is the springs' job) */
function tangent(t0: number, t1: number, t2: number, a: number, b: number, c: number): number {
  if ((b - a) * (c - b) <= 0) return 0;
  return (c - a) / Math.max(1e-4, t2 - t0);
}

function hermite(times: number[], values: number[], t: number, loop: boolean): number {
  const n = values.length;
  let i = 0;
  while (i < n - 2 && t > times[i + 1]) i++;
  const t0 = times[i], t1 = times[i + 1], h = Math.max(1e-4, t1 - t0);
  const u = Math.max(0, Math.min(1, (t - t0) / h));
  const slope = (k: number) => {
    if (k > 0 && k < n - 1) return tangent(times[k - 1], times[k], times[k + 1], values[k - 1], values[k], values[k + 1]);
    if (!loop) return 0;
    // the first and last keys of a cycle are the same moment
    return tangent(times[n - 2] - 1, 0, times[1], values[n - 2], values[0], values[1]);
  };
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * values[i] + (u3 - 2 * u2 + u) * h * slope(i)
    + (-2 * u3 + 3 * u2) * values[i + 1] + (u3 - u2) * h * slope(i + 1);
}

/** a continuous function of time through a list of key poses */
export function keyed(list: Keys, loop = false): (t: number) => Pose {
  const keys = fill(list);
  const times = keys.map((k) => k[0]);
  const vecs = VEC.filter((name) => keys.some(([, p]) => p[name]));
  const nums = (Object.keys(NUM) as NumName[]);
  const columns = new Map<string, number[]>();
  for (const name of vecs) for (const a of [0, 1, 2]) columns.set(`${name}${a}`, keys.map(([, p]) => (p[name] ?? BASE[name] ?? [0, 0, 0])[a]));
  for (const name of nums) columns.set(name, keys.map(([, p]) => p[name] ?? NUM[name]));
  return (t) => {
    const out: Record<string, unknown> = {};
    for (const name of vecs) out[name] = [0, 1, 2].map((a) => hermite(times, columns.get(`${name}${a}`)!, t, loop));
    for (const name of nums) out[name] = hermite(times, columns.get(name)!, t, loop);
    return out as Pose;
  };
}

/** a single number through keys, for turns written as angles */
export function curve(points: [number, number][]): (t: number) => number {
  const times = points.map((p) => p[0]), values = points.map((p) => p[1]);
  return (t) => hermite(times, values, t, false);
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  return keyed([[0, a], [1, b]])(t);
}

// ---------------------------------------------------------------- baking
/** how long each part trails behind the hips, in seconds */
const LAG: [readonly (VecName | NumName)[], number][] = [
  [['root', 'hips', 'roll', 'tL', 'sL', 'tR', 'sR', 'kL', 'kR', 'pL', 'pR', 'yL', 'yR', 'splay', 'kneeOut', 'flat'], 0],
  [['spine'], 0.008], [['chest'], 0.018], [['neck'], 0.034], [['head'], 0.05],
  [['aL', 'aR', 'hL', 'hR'], 0.014], [['fL', 'fR'], 0.042], [['gL', 'gR', 'oL', 'oR'], 0.075],
];

/** natural frequency (Hz) and damping of the follow-through on each kind of joint */
const SPRING: Record<string, [number, number]> = {
  spine: [7.5, 0.85], chest: [6.5, 0.78], neck: [5.5, 0.72], head: [4.6, 0.64],
  upperArm: [5.6, 0.62], foreArm: [4.6, 0.52], finger: [6, 0.6],
};
const springOf = (bone: string): [number, number] | null => {
  if (/^(thumb|index|middle|ring|pinky)/.test(bone)) return SPRING.finger;
  return SPRING[bone.replace(/[LR]$/, '')] ?? null;
};

const rotvec = (a: Quaternion): Vector3 => {
  const w = Math.max(-1, Math.min(1, Math.abs(a.w))), s = a.w < 0 ? -1 : 1;
  const len = Math.hypot(a.x, a.y, a.z);
  if (len < 1e-7) return new Vector3();
  return new Vector3(a.x, a.y, a.z).multiplyScalar((s * 2 * Math.atan2(len, w)) / len);
};
const fromRotvec = (r: Vector3): Quaternion => {
  const a = r.length();
  return a < 1e-7 ? new Quaternion() : new Quaternion().setFromAxisAngle(r.clone().divideScalar(a), a);
};

function follow(target: Quaternion[], dt: number, [hz, zeta]: [number, number], loop: boolean): Quaternion[] {
  const k = (2 * Math.PI * hz) ** 2, c = 2 * zeta * 2 * Math.PI * hz;
  const q = target[0].clone(), w = new Vector3(), out: Quaternion[] = [];
  // a cycle is run a few times over so that it closes on itself
  const n = loop ? target.length - 1 : target.length;
  const laps = loop ? 3 : 1, SUB = 8;
  for (let lap = 0; lap < laps; lap++) {
    for (let i = 0; i < n; i++) {
      for (let s = 0; s < SUB; s++) {
        const err = rotvec(target[i].clone().multiply(q.clone().invert()));
        w.addScaledVector(err, (k * dt) / SUB).multiplyScalar(1 / (1 + (c * dt) / SUB));
        q.premultiply(fromRotvec(w.clone().multiplyScalar(dt / SUB))).normalize();
      }
      if (lap === laps - 1) out.push(q.clone());
    }
  }
  if (loop) out.push(out[0].clone());
  return out;
}

/** drop keys that a straight interpolation between their neighbours already gives */
function reduce<T>(times: number[], values: T[], close: (a: T, b: T, u: number, v: T) => boolean): number[] {
  const keep = [0];
  let from = 0;
  for (let to = 2; to < times.length; to++) {
    let ok = true;
    for (let i = from + 1; ok && i < to; i++) ok = close(values[from], values[to], (times[i] - times[from]) / (times[to] - times[from]), values[i]);
    if (!ok || to - from > 40) { from = to - 1; keep.push(from); }
  }
  keep.push(times.length - 1);
  return keep;
}

export interface BakeOptions {
  loop?: boolean;
  /** scales the delays between body parts */
  lag?: number;
  /** scales how stiff the follow-through is; 0 turns it off */
  stiffness?: number;
  fps?: number;
}

export function bake(name: string, duration: number, sample: (t: number) => Pose, o: BakeOptions = {}): AnimationClip {
  const fps = o.fps ?? 30, loop = !!o.loop, lag = o.lag ?? 1, stiffness = o.stiffness ?? 1;
  const n = Math.max(2, Math.round(duration * fps) + 1);
  const dt = duration / (n - 1);
  const times: number[] = [];
  const rot: Record<string, Quaternion[]> = {};
  const pos: Vector3[] = [];
  for (const b of BONES) rot[b.name] = [];
  const laid: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    times.push(t * duration);
    const pose: Record<string, unknown> = {};
    for (const [names, seconds] of LAG) {
      let u = t - (seconds * lag) / duration;
      u = loop ? u - Math.floor(u) : Math.max(0, u);
      const from = sample(u) as Record<string, unknown>;
      for (const k of names) if (from[k] !== undefined) pose[k] = from[k];
    }
    laid.push(!!(pose as Pose).flat);
    const s = solvePose(pose as Pose);
    for (const b of BONES) rot[b.name].push(s.q[b.name]);
    pos.push(s.hips);
  }
  if (stiffness > 0) {
    for (const b of BONES) {
      const spring = springOf(b.name);
      if (spring) rot[b.name] = follow(rot[b.name], dt, [spring[0] * stiffness, spring[1]], loop);
    }
  }
  for (const S of ['L', 'R']) {
    // wrists trail the swing of the forearm (a hand laid flat stays where it is laid)
    const posed = rot[`hand${S}`];
    rot[`hand${S}`] = rot[`foreArm${S}`].map((q, i) => {
      if (laid[i]) return posed[i];
      const all = rot[`foreArm${S}`];
      const a = i > 0 ? i : loop ? all.length - 1 : 1;
      const turn = rotvec(q.clone().multiply(all[a - 1].clone().invert())).divideScalar(dt);
      return fromRotvec(turn.multiplyScalar(-0.022).clampLength(0, 0.45));
    });
    // helper joints take half of each swing of a limb
    rot[`delt${S}`] = rot[`upperArm${S}`].map((q) => new Quaternion().slerp(q, 0.5));
    rot[`groin${S}`] = rot[`thigh${S}`].map((q) => new Quaternion().slerp(q, 0.5));
  }
  const rotTrack = (bone: string) => {
    const list = rot[bone];
    for (let i = 1; i < list.length; i++) if (list[i - 1].dot(list[i]) < 0) list[i].set(-list[i].x, -list[i].y, -list[i].z, -list[i].w);
    // (fingers need far less accuracy than the joints that carry them)
    const eps = /^(thumb|index|middle|ring|pinky)/.test(bone) ? 0.035 : 0.007;
    const keep = reduce(times, list, (a, b, u, q) => a.clone().slerp(b, u).angleTo(q) < eps);
    const still = keep.length === 2 && list[keep[0]].angleTo(list[keep[1]]) < eps;
    const ids = still ? [0] : keep;
    return new QuaternionKeyframeTrack(`${bone}.quaternion`, ids.map((i) => times[i]), ids.flatMap((i) => [list[i].x, list[i].y, list[i].z, list[i].w]));
  };
  const hipKeys = reduce(times, pos, (a, b, u, p) => a.clone().lerp(b, u).distanceTo(p) < 0.0025);
  return new AnimationClip(name, duration, [
    new VectorKeyframeTrack('hips.position', hipKeys.map((i) => times[i]), hipKeys.flatMap((i) => arr(pos[i]))),
    ...BONES.map((b) => rotTrack(b.name)),
  ]);
}
