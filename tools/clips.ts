// Hand-authored pose animation for the shared rig, baked into AnimationClips.
import { AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { BONES, FINGERS, HAND_END_L, bonePos, clavicle, fingerQuat, type Vec3 } from '../src/character/rig';

/** Limb directions are given in the parent torso's frame: x = left, y = up, z = forward.
 *  Values are written for the LEFT limb's "outward" sense on both sides (x>0 = away from body). */
export interface Pose {
  root?: Vec3; // hips translation offset
  hips?: Vec3; spine?: Vec3; chest?: Vec3; neck?: Vec3; head?: Vec3; // euler XYZ (x>0 leans forward)
  aL?: Vec3; fL?: Vec3; aR?: Vec3; fR?: Vec3; // upper arm / forearm directions
  tL?: Vec3; sL?: Vec3; tR?: Vec3; sR?: Vec3; // thigh / shin directions
  pL?: number; pR?: number; // foot pitch (>0 toes down)
  gL?: number; gR?: number; // finger curl: 0 flat, 0.3 relaxed, 1.4 fist
  oL?: number; oR?: number; // finger spread
  roll?: number; // turn of the whole body about its own long axis (after `hips`)
}

const v = (a: Vec3) => new Vector3(...a);
const restDir = (from: Vec3, to: Vec3) => v(to).sub(v(from)).normalize();
const sideSign = (p: Vec3, s: number): Vec3 => [p[0] * s, p[1], p[2]];

export function solvePose(p: Pose): { q: Record<string, Quaternion>; hips: Vector3 } {
  const q: Record<string, Quaternion> = {};
  for (const b of BONES) q[b.name] = new Quaternion();
  const eu = (name: string, e?: Vec3) => { if (e) q[name].setFromEuler(new Euler(e[0], e[1], e[2], 'YXZ')); };
  eu('hips', p.hips); eu('spine', p.spine); eu('chest', p.chest); eu('neck', p.neck); eu('head', p.head);
  if (p.roll) q.hips.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), p.roll));
  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R';
    const limb = (upper: string, lower: string, rootP: Vec3, midP: Vec3, endP: Vec3, u?: Vec3, l?: Vec3) => {
      const ru = restDir(sideSign(rootP, s), sideSign(midP, s));
      const rl = restDir(sideSign(midP, s), sideSign(endP, s));
      const du = u ? v(sideSign(u, s)).normalize() : ru.clone();
      const swing = new Quaternion().setFromUnitVectors(ru, du);
      q[upper].copy(swing);
      if (l) {
        const dl = v(sideSign(l, s)).normalize().applyQuaternion(swing.clone().invert());
        q[lower].setFromUnitVectors(rl, dl);
      }
      return du;
    };
    const armDir = limb(`upperArm${S}`, `foreArm${S}`, bonePos('upperArmL'), bonePos('foreArmL'), bonePos('handL'), s > 0 ? p.aL : p.aR, s > 0 ? p.fL : p.fR);
    limb(`thigh${S}`, `shin${S}`, bonePos('thighL'), bonePos('shinL'), bonePos('footL'), s > 0 ? p.tL : p.tR, s > 0 ? p.sL : p.sR);
    // the collarbone follows the arm, and the helper joints take half of each swing
    q[`shoulder${S}`].setFromEuler(new Euler(...clavicle([armDir.x, armDir.y, armDir.z], s), 'YXZ'));
    q[`upperArm${S}`].premultiply(q[`shoulder${S}`].clone().invert());
    q[`delt${S}`].slerp(q[`upperArm${S}`], 0.5);
    q[`groin${S}`].slerp(q[`thigh${S}`], 0.5);
    const curl = (s > 0 ? p.gL : p.gR) ?? 0.3, spread = (s > 0 ? p.oL : p.oR) ?? 0.15;
    for (const f of FINGERS) {
      // a relaxed hand closes progressively toward the little finger
      const k = { thumb: 0.8, index: 0.82, middle: 1, ring: 1.08, pinky: 1.14 }[f];
      const amount = curl > 1 ? curl : curl * k;
      for (const j of [1, 2] as const) q[`${f}${j}${S}`].copy(fingerQuat(f, j, s, amount, spread));
    }
    // keep the sole roughly level with the hips frame, then apply pitch
    const leg = q[`thigh${S}`].clone().multiply(q[`shin${S}`]).invert();
    const pitch = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (s > 0 ? p.pL : p.pR) ?? 0);
    q[`foot${S}`].copy(leg).multiply(pitch);
  }
  const hips = v(bonePos('hips'));
  if (p.root) hips.add(v(p.root));
  return { q, hips };
}

const BASE: Pose = {
  aL: [0.19, -1, -0.01], fL: [0.12, -1, 0.17], aR: [0.19, -1, -0.01], fR: [0.12, -1, 0.17],
  tL: [0.05, -1, 0], sL: [0.02, -1, -0.02], tR: [0.05, -1, 0], sR: [0.02, -1, -0.02],
};
const P = (o: Pose): Pose => ({ ...BASE, ...o });

type Keys = [number, Pose][];

function bake(name: string, duration: number, sample: (t: number) => Pose, fps = 30): AnimationClip {
  const n = Math.max(2, Math.round(duration * fps) + 1);
  const times: number[] = [];
  const rot: Record<string, number[]> = {};
  const pos: number[] = [];
  const prev: Record<string, Quaternion> = {};
  for (const b of BONES) rot[b.name] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    times.push(t * duration);
    const s = solvePose(sample(t));
    for (const b of BONES) {
      const cur = s.q[b.name];
      if (prev[b.name] && prev[b.name].dot(cur) < 0) cur.set(-cur.x, -cur.y, -cur.z, -cur.w);
      prev[b.name] = cur.clone();
      rot[b.name].push(cur.x, cur.y, cur.z, cur.w);
    }
    pos.push(s.hips.x, s.hips.y, s.hips.z);
  }
  const clip = new AnimationClip(name, duration, [
    new VectorKeyframeTrack('hips.position', times, pos),
    ...BONES.map((b) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, rot[b.name])),
  ]);
  return clip.optimize(); // drops the repeated keys of bones that hold still
}

const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: Vec3 | undefined, b: Vec3 | undefined, t: number): Vec3 | undefined => {
  if (!a && !b) return undefined;
  const x = a ?? [0, 0, 0], y = b ?? [0, 0, 0];
  return [mix(x[0], y[0], t), mix(x[1], y[1], t), mix(x[2], y[2], t)];
};
function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const out: Record<string, unknown> = {};
  for (const k of ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'aL', 'fL', 'aR', 'fR', 'tL', 'sL', 'tR', 'sR'] as const)
    out[k] = mix3(a[k], b[k], t);
  for (const [k, rest] of [['pL', 0], ['pR', 0], ['gL', 0.3], ['gR', 0.3], ['oL', 0.15], ['oR', 0.15], ['roll', 0]] as const)
    out[k] = mix(a[k] ?? rest, b[k] ?? rest, t);
  return out as Pose;
}
function keyed(keys: Keys): (t: number) => Pose {
  return (t) => {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const [t0, a] = keys[i], [t1, b] = keys[i + 1];
    return lerpPose(a, b, ease(Math.max(0, Math.min(1, (t - t0) / (t1 - t0)))));
  };
}

/** Locomotion cycle. stride = thigh swing, lift = knee lift, lean = torso lean. */
function gait(stride: number, lift: number, lean: number, armSwing: number, elbow: number, bounce: number) {
  return (t: number): Pose => {
    const w = t * Math.PI * 2;
    const leg = (ph: number) => {
      const a = Math.sin(ph) * stride + lean * 0.35;
      const knee = 0.12 + Math.max(0, Math.cos(ph)) * lift + Math.max(0, -Math.sin(ph)) * 0.25 * stride;
      const thigh: Vec3 = [0.05, -Math.cos(a), Math.sin(a)];
      const shin: Vec3 = [0.02, -Math.cos(a - knee), Math.sin(a - knee)];
      return { thigh, shin, pitch: Math.max(0, -Math.sin(ph)) * 0.5 };
    };
    const arm = (ph: number) => {
      const a = Math.sin(ph) * armSwing;
      const upper: Vec3 = [0.22, -Math.cos(a), Math.sin(a)];
      const fore: Vec3 = [0.08, -Math.cos(a + elbow), Math.sin(a + elbow)];
      return { upper, fore };
    };
    const l = leg(w), r = leg(w + Math.PI), al = arm(w + Math.PI), ar = arm(w);
    return {
      root: [0, Math.abs(Math.cos(w)) * bounce - bounce * 0.8 - lean * 0.06, 0],
      hips: [lean * 0.35, Math.sin(w) * 0.09, 0], spine: [lean * 0.4, 0, 0], chest: [lean * 0.25, -Math.sin(w) * 0.16, 0],
      neck: [-lean * 0.4, 0, 0], head: [-lean * 0.45, Math.sin(w) * 0.05, 0],
      tL: l.thigh, sL: l.shin, tR: r.thigh, sR: r.shin, pL: l.pitch, pR: r.pitch,
      aL: al.upper, fL: al.fore, aR: ar.upper, fR: ar.fore,
    };
  };
}

const crouch = P({
  root: [0, -0.42, -0.04], hips: [0.35, 0, 0], spine: [0.25, 0, 0], chest: [0.15, 0, 0], head: [-0.5, 0, 0],
  tL: [0.35, -0.35, 0.9], sL: [0.05, -0.85, -0.55], tR: [0.3, -0.45, 0.85], sR: [0.05, -0.8, -0.62],
  aL: [0.4, -0.75, 0.5], fL: [0.1, -0.6, 0.8], aR: [0.55, -0.75, -0.2], fR: [0.3, -0.85, 0.25],
  gL: 0.12, gR: 0.2, oL: 0.9, oR: 0.6,
});
const tuck = (spin: number): Pose => P({
  hips: [spin, 0, 0], spine: [0.5, 0, 0], chest: [0.35, 0, 0], head: [0.3, 0, 0], root: [0, -0.12, 0],
  tL: [0.15, 0.1, 1], sL: [0, -0.9, -0.4], tR: [0.15, 0.0, 1], sR: [0, -0.95, -0.35],
  aL: [0.35, -0.5, 0.8], fL: [-0.25, -0.3, 0.9], aR: [0.35, -0.5, 0.8], fR: [-0.25, -0.3, 0.9],
  gL: 1.0, gR: 1.0,
});
const guard = P({
  root: [0, -0.1, 0], hips: [0.08, -0.35, 0], chest: [0.1, -0.1, 0], head: [0, 0.35, 0],
  tL: [0.2, -0.9, 0.35], sL: [0.05, -0.98, -0.15], tR: [0.28, -0.95, -0.22], sR: [0.05, -0.9, -0.4],
  aL: [0.3, -0.75, 0.55], fL: [-0.2, 0.75, 0.65], aR: [0.35, -0.85, 0.15], fR: [-0.25, 0.7, 0.7],
  gL: 1.45, gR: 1.45, oL: 0, oR: 0,
});

export function buildClips(): AnimationClip[] {
  const clips: AnimationClip[] = [];
  const clip = (name: string, d: number, f: (t: number) => Pose) => clips.push(bake(name, d, f));
  const keys = (name: string, d: number, k: Keys) => clip(name, d, keyed(k));

  clip('idle', 3.2, (t) => {
    const b = Math.sin(t * Math.PI * 2);
    return P({
      root: [0.012 * b, -0.012 + 0.006 * Math.cos(t * Math.PI * 4), 0], hips: [0, 0.04 * b, 0.015 * b],
      chest: [0.02 * Math.cos(t * Math.PI * 4), -0.04 * b, -0.02 * b], head: [0, 0.1 * Math.sin(t * Math.PI * 2 + 1), 0],
      aL: [0.19, -1, 0.0 + 0.02 * b], aR: [0.19, -1, 0.0 - 0.02 * b], tL: [0.08, -1, 0.03], tR: [0.07, -1, -0.02],
    });
  });
  clip('walk', 1.0, gait(0.45, 0.7, 0.08, 0.4, 0.35, 0.028));
  clip('run', 0.68, gait(0.85, 1.6, 0.3, 0.95, 1.45, 0.06));
  clip('sprint', 0.56, gait(1.1, 2.0, 0.55, 1.35, 1.6, 0.075));

  // ---- traversal. The rope is in one hand (the game aims that arm), the rest sells the momentum.
  keys('jump', 0.55, [
    [0, crouch],
    [0.22, P({ spine: [-0.18, 0, 0], chest: [-0.14, 0, 0], head: [-0.2, 0, 0], aL: [0.3, 0.95, 0.3], fL: [0.1, 1, 0.3], aR: [0.5, -0.45, -0.75], fR: [0.4, -0.8, -0.35], tL: [0.07, -1, -0.1], sL: [0.02, -0.95, -0.32], tR: [0.07, -1, -0.18], sR: [0.02, -0.92, -0.4], pL: 1.1, pR: 1.1, gL: 0.15, gR: 0.5 })],
    [0.6, P({ hips: [0.12, -0.12, 0], chest: [-0.1, -0.2, 0], head: [0, 0.2, 0], aL: [0.45, 0.85, 0.3], fL: [0.15, 1, 0.3], aR: [0.8, -0.4, -0.45], fR: [0.65, -0.5, 0.05], tL: [0.16, -0.18, 0.97], sL: [0.02, -0.98, -0.2], tR: [0.08, -0.93, -0.36], sR: [0.02, -0.45, -0.9], pL: 0.5, pR: 1, gL: 0.1, oL: 0.8, gR: 0.6 })],
    [1, P({ hips: [0.1, -0.05, 0], spine: [0.08, 0, 0], head: [0.1, 0.05, 0], aL: [0.8, 0.4, 0.3], fL: [0.55, 0.75, 0.35], aR: [0.95, -0.05, -0.25], fR: [0.8, 0.2, 0.15], tL: [0.18, -0.5, 0.85], sL: [0.02, -0.92, -0.38], tR: [0.1, -0.98, -0.2], sR: [0.02, -0.55, -0.83], pL: 0.5, pR: 0.9, oL: 0.8, oR: 0.8 })],
  ]);
  // the long fall: seen from above and behind, so a wide spread X that keeps working the air
  clip('fall', 1.6, (t) => {
    const w = Math.sin(t * Math.PI * 2), c = Math.cos(t * Math.PI * 2);
    const w2 = Math.sin(t * Math.PI * 4 + 0.7); // a quicker buffeting on top of the slow sway
    return P({
      root: [0.018 * w, 0.016 * w2, 0], hips: [0.95 + 0.06 * c, 0.09 * w, 0.11 * w], spine: [-0.16, 0.05 * c, -0.04 * w], chest: [-0.2, -0.1 * w, -0.05 * w],
      neck: [-0.22, 0, 0], head: [-0.3 + 0.07 * c, 0.16 * w, -0.05 * w],
      aL: [0.92, 0.22 + 0.34 * w, 0.14 + 0.2 * c], fL: [0.5, 0.8 + 0.16 * w2, 0.3 + 0.26 * c],
      aR: [0.98, -0.02 - 0.34 * w, -0.04 - 0.2 * c], fR: [0.8, 0.46 - 0.22 * w2, 0.36 - 0.26 * c],
      tL: [0.46, -0.85, 0.24 + 0.3 * c], sL: [0.17, -0.5 - 0.16 * w2, -0.83 + 0.2 * w], tR: [0.4, -0.9, -0.08 - 0.28 * c], sR: [0.14, -0.82 + 0.22 * w, -0.55 - 0.22 * c],
      pL: 0.65 + 0.2 * w2, pR: 0.85 - 0.2 * w2, gL: 0.18 + 0.1 * w2, gR: 0.24 - 0.1 * w2, oL: 1, oR: 1,
    });
  });
  clip('dive', 0.7, (t) => {
    const w = Math.sin(t * Math.PI * 2), c = Math.cos(t * Math.PI * 2);
    return P({
      hips: [2.72, 0, 0], roll: 0.07 * w, spine: [-0.07, 0, 0], chest: [-0.1, 0, 0], neck: [-0.4, 0, 0], head: [-0.72, 0.03 * c, 0],
      aL: [0.34 + 0.025 * w, -0.94, -0.16], fL: [0.2, -0.98, -0.05 + 0.02 * c], aR: [0.34 - 0.025 * w, -0.94, -0.16], fR: [0.2, -0.98, -0.05 - 0.02 * c],
      tL: [0.05, -1, -0.04 + 0.03 * w], sL: [0.01, -1, -0.1], tR: [0.06, -0.99, 0.12 - 0.03 * w], sR: [0, -0.9, -0.44], pL: 1.15, pR: 1.15, gL: 0.08, gR: 0.08, oL: 0, oR: 0,
    });
  });
  // mid-swing: hanging from one hand, lead knee up, the free arm trailing
  const hang = (w: number): Pose => P({
    hips: [0.03 + 0.05 * w, 0.14, -0.07], spine: [-0.08, -0.04, 0.03], chest: [-0.1, -0.18, 0.07], neck: [0.05, 0.05, 0], head: [0.08, 0.12, 0],
    aR: [0.12, 1, 0.12], fR: [0.02, 1, 0.1], aL: [0.78, -0.5 + 0.04 * w, -0.38], fL: [0.55, -0.55, 0.12 + 0.05 * w],
    tL: [0.15, -0.6, 0.78 + 0.05 * w], sL: [0.02, -0.86, -0.5], tR: [0.07, -0.99, -0.1 - 0.06 * w], sR: [0.02, -0.66, -0.75 - 0.04 * w],
    pL: 0.7, pR: 0.95, gR: 1.35, gL: 0.28, oL: 0.6,
  });
  clip('swing', 2.2, (t) => hang(Math.sin(t * Math.PI * 2)));
  // bottom of the arc: seat first, both legs whipping forward
  const drive = (w: number): Pose => P({
    hips: [-0.42 + 0.03 * w, 0.14, -0.05], spine: [0.16, 0, 0], chest: [0.12, -0.15, 0.05], head: [0.2, 0.1, 0],
    aR: [0.1, 1, 0.22], fR: [0, 1, 0.16], aL: [0.62, -0.42, -0.66], fL: [0.45, -0.68, -0.45 + 0.04 * w],
    tL: [0.09, -0.74, 0.66 + 0.04 * w], sL: [0.02, -0.82, 0.57], tR: [0.11, -0.92, 0.38 - 0.04 * w], sR: [0.02, -0.88, -0.47],
    pL: 1.05, pR: 0.9, gR: 1.4, gL: 0.2, oL: 0.8,
  });
  clip('swing_low', 1.2, (t) => drive(Math.sin(t * Math.PI * 2)));
  // upswing: chest to the sky, legs trailing
  const rise = (w: number): Pose => P({
    hips: [0.36 + 0.03 * w, 0.08, -0.1], spine: [-0.26, 0, 0], chest: [-0.3, -0.22, 0.09], neck: [-0.08, 0, 0], head: [-0.08, 0.22, 0],
    aR: [0.14, 1, -0.14], fR: [0.04, 1, -0.04], aL: [0.96, -0.08 + 0.05 * w, -0.3], fL: [0.93, 0.08 + 0.06 * w, 0.08],
    tL: [0.13, -0.86, -0.5 - 0.04 * w], sL: [0.03, -0.3, -0.95], tR: [0.09, -1, -0.04 + 0.04 * w], sR: [0.03, -0.64, -0.77],
    pL: 1.05, pR: 0.9, gR: 1.35, gL: 0.1, oL: 1,
  });
  clip('swing_rise', 1.2, (t) => rise(Math.sin(t * Math.PI * 2)));
  const open = (k: number): Pose => P({
    hips: [-0.06, 0.22, 0.04], spine: [-0.18, 0, 0], chest: [-0.2, 0.14, 0], head: [-0.06, -0.14, 0],
    aL: [0.92, 0.4 + 0.05 * k, -0.06], fL: [0.74, 0.66 + 0.05 * k, 0.14], aR: [0.9, 0.12, -0.42], fR: [0.84, 0.34, -0.16],
    tL: [0.3, -0.52, 0.8 - 0.06 * k], sL: [0.02, -0.92, -0.38], tR: [0.12, -0.92, -0.37], sR: [0.03, -0.28, -0.96],
    pL: 0.8, pR: 1.1, gL: 0.05, gR: 0.1, oL: 1.2, oR: 1.2,
  });
  keys('release', 0.45, [[0, rise(0)], [0.55, open(1)], [1, open(0)]]);
  clip('zip', 0.6, (t) => {
    const w = Math.sin(t * Math.PI * 2);
    return P({
      hips: [0.95, 0, 0], head: [-0.65, 0, 0], neck: [-0.2, 0, 0],
      aL: [0.12, 0.85, 0.55], fL: [-0.02, 0.9, 0.45], aR: [0.12, 0.85, 0.55], fR: [-0.02, 0.9, 0.45], gL: 1.3, gR: 1.3,
      tL: [0.1, -0.8, 0.55], sL: [0, -0.5, -0.87 + 0.03 * w], tR: [0.08, -1, -0.1], sR: [0, -0.75, -0.65 - 0.03 * w], pL: 0.8, pR: 0.8,
    });
  });
  clip('glide', 1.6, (t) => {
    const w = Math.sin(t * Math.PI * 2), c = Math.cos(t * Math.PI * 2);
    return P({
      root: [0, 0.015 * c, 0], hips: [1.4, 0, 0], roll: 0.07 * w, spine: [-0.14, 0, 0], chest: [-0.16, 0, 0], neck: [-0.34, 0, 0], head: [-0.68, 0, 0],
      aL: [1, -0.04 + 0.05 * w, -0.2], fL: [1, 0.06 + 0.06 * w, -0.06], aR: [1, -0.04 - 0.05 * w, -0.2], fR: [1, 0.06 - 0.06 * w, -0.06],
      tL: [0.2, -0.98, -0.14], sL: [0.05, -0.94, -0.33 - 0.04 * w], tR: [0.2, -0.98, -0.14], sR: [0.05, -0.94, -0.33 + 0.04 * w],
      pL: 0.95, pR: 0.95, gL: 0.08, gR: 0.08, oL: 0.8, oR: 0.8,
    });
  });
  // ---- aerial tricks. Full turns are written as angles; the shape of the body is keyed.
  const reach = P({ spine: [-0.2, 0, 0], chest: [-0.2, 0, 0], head: [-0.2, 0, 0], aL: [0.4, 0.9, 0.1], fL: [0.2, 1, 0.25], aR: [0.45, 0.88, 0], fR: [0.25, 1, 0.2], tL: [0.1, -1, -0.16], sL: [0.02, -0.9, -0.44], tR: [0.08, -1, -0.04], sR: [0.02, -0.94, -0.34], pL: 1, pR: 1, gL: 0.1, gR: 0.1, oL: 0.8, oR: 0.8 });
  const ball = P({ root: [0, -0.06, 0], spine: [0.55, 0, 0], chest: [0.42, 0, 0], neck: [0.2, 0, 0], head: [0.2, 0, 0], aL: [0.3, -0.62, 0.72], fL: [-0.22, -0.55, 0.8], aR: [0.3, -0.62, 0.72], fR: [-0.22, -0.55, 0.8], tL: [0.16, 0.3, 0.94], sL: [0, -0.97, -0.24], tR: [0.14, 0.18, 0.97], sR: [0, -0.99, -0.14], pL: 0.5, pR: 0.6, gL: 1.1, gR: 1.1 });
  const kickOut = P({ spine: [0.05, 0, 0], head: [0.15, 0, 0], aL: [0.92, 0.3, 0.2], fL: [0.75, 0.6, 0.3], aR: [0.96, 0.02, -0.25], fR: [0.85, 0.3, 0.05], tL: [0.2, -0.68, 0.7], sL: [0.02, -0.95, -0.3], tR: [0.14, -0.99, -0.06], sR: [0.02, -0.72, -0.7], pL: 0.5, pR: 0.8, gL: 0.15, gR: 0.2, oL: 0.9, oR: 0.9 });
  const turn = (t: number, from: number, to: number) => ease(Math.max(0, Math.min(1, (t - from) / (to - from))));
  const somersault = (name: string, d: number, dir: 1 | -1, shape: (t: number) => Pose) =>
    clip(name, d, (t) => {
      const p = shape(t);
      p.hips = [dir * Math.PI * 2 * mix(turn(t, 0.04, 0.92), t, 0.3), 0, 0];
      return p;
    });
  somersault('flip', 0.7, 1, keyed([[0, reach], [0.3, ball], [0.62, ball], [1, kickOut]]));
  somersault('backflip', 0.75, -1, keyed([
    [0, reach], [0.32, { ...ball, head: [-0.2, 0, 0], neck: [0, 0, 0] }], [0.6, { ...ball, tR: [0.16, -0.2, 0.98], sR: [0, -0.98, -0.2] }], [1, kickOut],
  ]));
  const straight = P({ spine: [-0.22, 0, 0], chest: [-0.2, 0, 0], neck: [-0.1, 0, 0], head: [-0.22, 0, 0], aL: [0.98, 0.14, -0.14], fL: [0.95, 0.3, 0], aR: [0.98, 0.14, -0.14], fR: [0.95, 0.3, 0], tL: [0.04, -1, -0.12], sL: [0.01, -1, -0.14], tR: [0.04, -1, -0.02], sR: [0.01, -0.96, -0.28], pL: 1.1, pR: 1.1, gL: 0.08, gR: 0.08, oL: 0.8, oR: 0.8 });
  somersault('layout', 1.3, -1, keyed([[0, reach], [0.28, straight], [0.75, { ...straight, aL: [0.7, -0.55, -0.4], fL: [0.55, -0.7, -0.2], aR: [0.7, -0.55, -0.4], fR: [0.55, -0.7, -0.2] }], [1, kickOut]]));
  const wrapped = P({ spine: [-0.06, 0, 0], chest: [-0.08, 0, 0], neck: [-0.25, 0, 0], head: [-0.45, 0, 0], aL: [0.3, -0.72, 0.62], fL: [-0.82, 0.22, 0.52], aR: [0.34, -0.9, 0.28], fR: [-0.74, 0.42, 0.52], tL: [0.03, -1, -0.03], sL: [0, -1, -0.12], tR: [0, -0.93, 0.36], sR: [-0.06, -0.7, -0.71], pL: 1.1, pR: 1.1, gL: 0.9, gR: 0.9, oL: 0, oR: 0 });
  const spinShape = keyed([[0, kickOut], [0.24, wrapped], [0.74, wrapped], [1, kickOut]]);
  clip('spin', 0.8, (t) => ({ ...spinShape(t), hips: [1.38 * Math.min(1, Math.sin(Math.PI * t) * 2.2), 0, 0], roll: Math.PI * 2 * mix(turn(t, 0.06, 0.94), t, 0.3) }));
  const twistShape = keyed([[0, kickOut], [0.3, { ...wrapped, head: [-0.05, 0, 0], neck: [0, 0, 0] }], [0.68, { ...wrapped, head: [-0.05, 0, 0], neck: [0, 0, 0] }], [1, kickOut]]);
  clip('twist', 0.75, (t) => ({ ...twistShape(t), hips: [0.16 * Math.sin(Math.PI * t), Math.PI * 2 * mix(turn(t, 0.05, 0.95), t, 0.25), 0.16 * Math.sin(Math.PI * t)] }));
  keys('land', 0.38, [[0, crouch], [0.35, crouch], [1, P({ root: [0, -0.02, 0] })]]);
  clip('roll', 0.62, (t) => {
    const p = t < 0.8 ? tuck(ease(Math.min(1, t / 0.8)) * Math.PI * 2) : lerpPose(tuck(Math.PI * 2), { ...crouch, hips: [Math.PI * 2 + 0.3, 0, 0] }, (t - 0.8) / 0.2);
    p.root = [0, -0.15 - 0.42 * Math.sin(Math.PI * Math.min(1, t * 1.1)), 0];
    return p;
  });
  clip('wallrun', 0.54, gait(1.0, 1.8, 0.25, 1.1, 1.5, 0.04));
  clip('crawl', 1.0, (t) => {
    const w = t * Math.PI * 2;
    const a = Math.sin(w), b = -a;
    return P({
      root: [0.02 * a, -0.5, 0], hips: [1.35, 0.08 * a, 0], spine: [0.05, 0, 0], head: [-0.95, 0, 0], neck: [-0.3, 0, 0],
      aL: [0.55, -0.1, 0.8 + 0.25 * a], fL: [0.1, 0.55 + 0.2 * a, 0.8], aR: [0.55, -0.1, 0.8 + 0.25 * b], fR: [0.1, 0.55 + 0.2 * b, 0.8],
      tL: [0.75, -0.3 + 0.25 * b, 0.6], sL: [0.1, -0.8, -0.4], tR: [0.75, -0.3 + 0.25 * a, 0.6], sR: [0.1, -0.8, -0.4],
      gL: 0.12, gR: 0.12, oL: 1.1, oR: 1.1,
    });
  });
  clip('cling', 2.4, (t) => {
    const w = Math.sin(t * Math.PI * 2);
    return P({
      root: [0, -0.5, 0], hips: [1.35, 0, 0], head: [-0.9, 0.25 * w, 0], neck: [-0.3, 0, 0],
      aL: [0.6, -0.1, 0.8], fL: [0.1, 0.6, 0.8], aR: [0.55, -0.1, 0.9], fR: [0.1, 0.45, 0.9],
      tL: [0.75, -0.2, 0.6], sL: [0.1, -0.8, -0.4], tR: [0.75, -0.45, 0.6], sR: [0.1, -0.8, -0.4],
      gL: 0.12, gR: 0.12, oL: 1.1, oR: 1.1,
    });
  });
  clip('perch', 2.8, (t) => {
    const b = Math.sin(t * Math.PI * 2);
    return { ...crouch, root: [0, -0.46 + 0.008 * b, -0.04], head: [-0.45, 0.4 * b, 0] };
  });

  const strike = (name: string, d: number, windup: Pose, hit: Pose, at = 0.4) =>
    keys(name, d, [[0, guard], [at * 0.55, windup], [at, hit], [at + 0.2, hit], [1, guard]]);
  strike('punch1', 0.34,
    { ...guard, chest: [0.05, -0.3, 0] },
    { ...guard, root: [0, -0.12, 0.1], chest: [0.18, -0.55, 0], aL: [0.02, -0.05, 1], fL: [-0.08, 0.02, 1] });
  strike('punch2', 0.36,
    { ...guard, chest: [0, -0.55, 0], aR: [0.55, -0.5, -0.5], fR: [-0.1, 0.4, 0.8] },
    { ...guard, root: [0, -0.13, 0.12], hips: [0.1, 0.25, 0], chest: [0.2, 0.55, 0], head: [0, -0.6, 0], aR: [-0.05, -0.02, 1], fR: [-0.12, 0.05, 1] });
  strike('kick', 0.46,
    { ...guard, tR: [0.25, -0.35, 0.9], sR: [0, -1, -0.3] },
    { ...guard, root: [0, -0.04, 0.08], hips: [-0.3, -0.7, 0.1], spine: [-0.25, 0, 0], head: [0.2, 0.6, 0], tR: [0.15, 0.1, 1], sR: [0.05, 0.12, 1], tL: [0.15, -1, -0.1], aL: [0.8, -0.3, 0.4], aR: [0.6, -0.8, -0.4], fR: [0.5, -0.7, -0.2], pR: 0.6 });
  strike('uppercut', 0.52,
    { ...crouch, root: [0, -0.3, 0], aR: [0.4, -0.95, -0.1], fR: [0.1, -0.5, 0.85] },
    { ...guard, root: [0, 0.06, 0.05], spine: [-0.25, 0.2, 0], chest: [-0.2, 0.35, 0], head: [-0.2, -0.3, 0], aR: [0.05, 0.9, 0.5], fR: [-0.1, 1, 0.25], tL: [0.15, -0.6, 0.8], sL: [0, -1, -0.3], pR: 0.7 });
  strike('airkick', 0.44,
    tuck(0),
    P({ hips: [-0.55, -0.35, 0], head: [0.5, 0.3, 0], tR: [0.12, -0.15, 1], sR: [0.05, -0.2, 1], tL: [0.2, -0.45, 0.6], sL: [0.02, -0.6, -0.8], aL: [0.9, 0.3, 0.1], fL: [0.7, 0.6, 0.3], aR: [0.8, -0.3, -0.5], fR: [0.7, -0.2, -0.3] }), 0.38);
  keys('charge', 0.62, [
    [0, guard],
    [0.3, { ...guard, root: [0, -0.2, -0.05], chest: [0, -0.7, 0], head: [0, 0.6, 0], aR: [0.7, -0.35, -0.65], fR: [0.2, 0.2, 1] }],
    [0.52, { ...guard, root: [0, -0.18, 0.18], hips: [0.2, 0.3, 0], chest: [0.3, 0.65, 0], head: [-0.1, -0.7, 0], aR: [-0.05, -0.08, 1], fR: [-0.1, -0.02, 1], aL: [0.6, -0.7, -0.4] }],
    [0.75, { ...guard, root: [0, -0.18, 0.18], chest: [0.3, 0.65, 0], head: [-0.1, -0.7, 0], aR: [-0.05, -0.08, 1], fR: [-0.1, -0.02, 1] }],
    [1, guard],
  ]);
  keys('burst', 0.9, [
    [0, guard],
    [0.35, { ...crouch, aL: [0.3, -0.6, 0.7], fL: [-0.8, 0.3, 0.5], aR: [0.3, -0.6, 0.7], fR: [-0.8, 0.45, 0.5] }],
    [0.52, P({ root: [0, -0.05, 0], spine: [-0.3, 0, 0], head: [-0.35, 0, 0], aL: [1, 0.35, 0.1], fL: [1, 0.55, 0.15], aR: [1, 0.35, 0.1], fR: [1, 0.55, 0.15], tL: [0.45, -0.9, 0.1], tR: [0.45, -0.9, -0.05] })],
    [0.75, P({ spine: [-0.2, 0, 0], head: [-0.2, 0, 0], aL: [1, 0.2, 0.1], fL: [1, 0.35, 0.15], aR: [1, 0.2, 0.1], fR: [1, 0.35, 0.15], tL: [0.4, -0.9, 0.1], tR: [0.4, -0.9, -0.05] })],
    [1, guard],
  ]);
  keys('camo', 0.55, [
    [0, P({})],
    [0.45, P({ root: [0, -0.1, 0], spine: [0.2, 0, 0], head: [0.25, 0, 0], aL: [0.2, -0.6, 0.75], fL: [-0.85, 0.45, 0.35], aR: [0.2, -0.6, 0.75], fR: [-0.85, 0.3, 0.45] })],
    [1, P({})],
  ]);
  keys('dodge', 0.5, [
    [0, guard],
    [0.25, { ...crouch, hips: [0.2, 0, 0.45], spine: [0.1, 0, 0.2] }],
    [0.65, { ...tuck(0), hips: [0.1, 0, 0.7], root: [0, -0.25, 0] }],
    [1, guard],
  ]);
  keys('finisher', 1.3, [
    [0, guard],
    [0.18, { ...crouch }],
    [0.4, P({ root: [0, 0.35, 0], hips: [-0.3, 1.6, 0], tL: [0.2, -0.2, 0.95], sL: [0, -1, -0.3], tR: [0.2, -0.5, 0.8], sR: [0, -0.7, -0.7], aL: [0.9, 0.5, 0], aR: [0.9, 0.4, -0.2] })],
    [0.55, P({ root: [0, 0.3, 0.2], hips: [-0.5, 3.5, 0.2], spine: [-0.2, 0, 0], tR: [0.1, 0.15, 1], sR: [0.02, 0.1, 1], tL: [0.3, -0.7, -0.4], sL: [0, -0.4, -0.9], aL: [0.9, 0.2, 0.2], fL: [0.6, 0.6, 0.3], aR: [0.8, -0.4, -0.5] })],
    [0.72, { ...crouch, hips: [0.35, Math.PI * 2, 0] }],
    [1, { ...guard, hips: [0.08, Math.PI * 2 - 0.35, 0] }],
  ]);
  keys('victory', 2.2, [
    [0, P({})],
    [0.25, crouch],
    [0.45, P({ root: [0, 0.05, 0], chest: [-0.15, 0.2, 0], head: [-0.15, -0.15, 0], aR: [0.55, 0.75, 0.25], fR: [-0.15, 1, 0.2], aL: [0.75, -0.65, -0.1], fL: [-0.7, -0.55, 0.4], tL: [0.2, -1, 0.05] })],
    [1, P({ chest: [-0.1, 0.15, 0], aR: [0.55, 0.65, 0.25], fR: [-0.15, 1, 0.25], aL: [0.75, -0.65, -0.1], fL: [-0.7, -0.55, 0.4], tL: [0.2, -1, 0.05] })],
  ]);
  keys('hurt', 0.4, [
    [0, guard],
    [0.3, { ...guard, root: [0, -0.08, -0.14], spine: [-0.4, 0.2, 0], head: [-0.4, 0, 0.2], aL: [0.9, -0.3, 0.3], aR: [0.9, -0.5, -0.1] }],
    [1, guard],
  ]);
  const lying = P({ root: [0, -0.85, -0.3], hips: [-1.52, 0, 0], head: [0.2, 0.3, 0], aL: [1, -0.2, -0.15], fL: [1, 0.1, -0.1], aR: [0.9, -0.5, -0.15], fR: [0.8, -0.4, 0], tL: [0.2, -1, 0.08], tR: [0.14, -0.8, 0.55], sR: [0, -0.9, -0.4] });
  keys('knockdown', 0.75, [
    [0, guard],
    [0.4, P({ root: [0, -0.15, -0.2], hips: [-0.9, 0, 0], head: [0.4, 0, 0], aL: [0.8, 0.5, 0.3], aR: [0.8, 0.4, 0.3], tL: [0.2, -0.4, 0.9], tR: [0.2, -0.6, 0.7] })],
    [1, lying],
  ]);
  keys('getup', 0.9, [
    [0, lying],
    [0.35, P({ root: [0, -0.7, -0.15], hips: [-0.6, 0, 0], spine: [0.5, 0, 0], head: [0.2, 0, 0], tL: [0.3, -0.1, 0.95], sL: [0, -0.9, -0.4], tR: [0.3, -0.3, 0.9], sR: [0, -0.9, -0.45], aL: [0.6, -0.6, -0.5], aR: [0.6, -0.6, -0.5] })],
    [0.7, crouch],
    [1, P({})],
  ]);
  keys('shoot', 0.9, [
    [0, P({})],
    [0.45, P({ chest: [0.05, 0.4, 0], head: [0, -0.35, 0], aR: [0.05, 0, 1], fR: [-0.08, 0.02, 1], aL: [0.4, -0.85, 0.2], tL: [0.2, -1, 0.15], tR: [0.2, -1, -0.15] })],
    [0.75, P({ chest: [-0.05, 0.3, 0], head: [0, -0.3, 0], aR: [0.05, 0.15, 1], fR: [-0.08, 0.3, 1], aL: [0.4, -0.85, 0.2] })],
    [1, P({})],
  ]);
  clip('guard', 1.4, (t) => ({ ...guard, root: [0, -0.1 + 0.012 * Math.sin(t * Math.PI * 4), 0] }));
  return clips;
}
