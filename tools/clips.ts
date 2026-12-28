// Every animation of the shared rig, written as key poses and baked into
// AnimationClips by tools/anim.ts. All of it is hand-authored for this game.
import { Euler, Quaternion, type AnimationClip } from 'three';
import { bonePos, type Vec3 } from '../src/character/rig';
import { GAITS, type Gait } from '../src/character/gait';
import { ANKLE, P, bake, curve, keyed, type BakeOptions, type Keys, type Pose } from './anim';
import { ROLL } from './mocap/roll';
import { VAULT } from './mocap/vault';

const TAU = Math.PI * 2;
const sin = Math.sin, cos = Math.cos, max = Math.max, min = Math.min;
const clamp01 = (x: number) => max(0, min(1, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** direction of a limb hanging down and swung forward by `a`, a little out to the side */
const hang = (a: number, out = 0.06): Vec3 => [out, -cos(a), sin(a)];

// ====================================================================== on foot
interface Style {
  /** how high the swinging foot is carried */
  lift: number;
  /** how low the hips ride, and how much they rise and fall */
  drop: number; bob: number;
  lean: number;
  /** pelvis turn, shoulder counter-turn, pelvis drop, sideways shift */
  twist: number; counter: number; roll: number; sway: number;
  arm: number; elbow: number; armOut: number; fist: number;
  toeOff: number; heel: number; width: number;
}

/**
 * A locomotion cycle with planted feet. While a foot is down it moves back at
 * exactly the clip's ground speed; in the air it follows an arc that carries on
 * backwards a moment, folds up under the body and reaches forward.
 */
function gait(g: Gait, s: Style): (t: number) => Pose {
  const heelRise = (pitch: number) => (pitch > 0 ? 0.15 * sin(pitch) : 0.07 * sin(-pitch));
  // the recovering foot: trails, folds up behind, comes through under the hips, reaches
  const reach = curve([[0, g.back], [0.16, g.back - 0.05], [0.5, -0.1], [0.82, g.front + 0.07], [1, g.front]]);
  const high = curve([[0, 0], [0.24, 0.82], [0.44, 1], [0.74, 0.5], [1, 0]]);
  const toes = curve([[0, s.toeOff], [0.22, min(1.45, s.toeOff + 0.45)], [0.55, 0.35], [0.82, -s.heel * 0.8], [1, -s.heel]]);
  const leg = (ph: number) => {
    ph -= Math.floor(ph);
    let z: number, y: number, pitch: number;
    if (ph < g.duty) {
      const u = ph / g.duty;
      z = g.front + (g.back - g.front) * u;
      pitch = u < 0.25 ? -s.heel * (1 - u / 0.25) : s.toeOff * smooth((u - 0.5) / 0.5);
      y = ANKLE + heelRise(pitch);
    } else {
      const u = (ph - g.duty) / (1 - g.duty);
      z = reach(u);
      pitch = toes(u);
      y = ANKLE + heelRise(s.toeOff) * (1 - u) ** 2 + heelRise(-s.heel) * u * u + s.lift * high(u);
    }
    return { at: [s.width, y, z - 0.02] as Vec3, pitch };
  };
  return (t) => {
    const l = leg(t), r = leg(t + 0.5);
    const beat = cos(2 * TAU * (t - g.duty / 2)); // twice a cycle, at each mid-stance
    const step = cos(TAU * t); // +1 as the left foot lands
    const stance = cos(TAU * (t - g.duty / 2)); // +1 over the left foot
    const twist = -s.twist * step;
    const arm = (sign: number) => {
      // arms oppose the legs: left arm back as the left foot lands
      const a = -s.arm * sign * cos(TAU * (t - 0.02));
      const bend = s.elbow + 0.3 * s.arm * max(0, -sign * cos(TAU * (t - 0.09)));
      return {
        upper: [s.armOut, -cos(a * 0.92 - 0.06), sin(a * 0.92 - 0.06)] as Vec3,
        fore: [s.armOut * 0.4 - 0.2 * max(0, sin(a)), -cos(a + bend), sin(a + bend)] as Vec3,
      };
    };
    const al = arm(1), ar = arm(-1);
    return {
      root: [s.sway * stance, -s.drop + s.bob * beat * (g.duty > 0.5 ? 1 : -1), 0],
      hips: [s.lean * 0.34, twist, s.roll * stance], spine: [s.lean * 0.4, 0, -s.roll * 0.4 * stance],
      chest: [s.lean * 0.26 + 0.02 * beat, -twist + s.counter * step, -s.roll * 0.7 * stance],
      neck: [-s.lean * 0.4, -s.counter * 0.3 * step, 0], head: [-s.lean * 0.46 - 0.03 * beat, -s.counter * 0.55 * step, 0],
      aL: al.upper, fL: al.fore, aR: ar.upper, fR: ar.fore,
      kL: l.at, kR: r.at, pL: l.pitch, pR: r.pitch, yL: 0.06, yR: 0.06, gL: s.fist, gR: s.fist,
    };
  };
}

const WALK: Style = { lift: 0.075, drop: 0.052, bob: 0.018, lean: 0.07, twist: 0.1, counter: 0.11, roll: 0.055, sway: 0.028, arm: 0.42, elbow: 0.28, armOut: 0.19, fist: 0.4, toeOff: 0.6, heel: 0.3, width: 0.1 };
const RUN: Style = { lift: 0.47, drop: 0.058, bob: 0.048, lean: 0.3, twist: 0.18, counter: 0.29, roll: 0.06, sway: 0.014, arm: 0.95, elbow: 1.5, armOut: 0.15, fist: 1.05, toeOff: 1.0, heel: 0.12, width: 0.085 };
const SPRINT: Style = { lift: 0.6, drop: 0.072, bob: 0.052, lean: 0.55, twist: 0.22, counter: 0.37, roll: 0.05, sway: 0.008, arm: 1.45, elbow: 1.65, armOut: 0.14, fist: 0.18, toeOff: 1.15, heel: 0, width: 0.075 };

// ====================================================================== stances
/** standing, feet planted a comfortable width apart */
const STAND: Pose = P({ root: [0, -0.02, 0], kL: [0.13, ANKLE, 0.01], kR: [0.125, ANKLE, -0.04], yL: 0.16, yR: 0.2 });
const stand = (o: Pose): Pose => ({ ...STAND, ...o });

/** fighting stance: lead left foot, rear right, hands up */
const GUARD: Pose = P({
  root: [0, -0.1, -0.02], hips: [0.08, -0.34, 0], spine: [0.08, 0.02, 0], chest: [0.08, -0.08, 0], neck: [0, 0.1, 0], head: [0.02, 0.3, 0],
  kL: [0.15, ANKLE, 0.24], kR: [0.2, ANKLE + 0.03, -0.24], pR: 0.22, yL: 0.02, yR: 0.55,
  aL: [0.3, -0.75, 0.52], fL: [-0.22, 0.74, 0.66], aR: [0.36, -0.87, 0.14], fR: [-0.26, 0.72, 0.66],
  gL: 1.45, gR: 1.45, oL: 0, oR: 0,
});
const G = (o: Pose): Pose => ({ ...GUARD, ...o });

/** low crouch over planted feet */
const SQUAT: Pose = P({
  root: [0, -0.4, -0.08], hips: [0.42, 0, 0], spine: [0.26, 0, 0], chest: [0.16, 0, 0], neck: [-0.15, 0, 0], head: [-0.45, 0, 0],
  kL: [0.17, ANKLE + 0.02, 0.05], kR: [0.17, ANKLE + 0.05, -0.1], pR: 0.3, yL: 0.3, yR: 0.35,
  aL: [0.45, -0.72, 0.52], fL: [0.08, -0.65, 0.76], aR: [0.55, -0.75, 0.05], fR: [0.3, -0.82, 0.4], gL: 0.15, gR: 0.25, oL: 0.8, oR: 0.6,
});

// ====================================================================== flight shapes
/** legs and arms of airborne poses, written by direction */
const AIR = (o: Pose): Pose => P(o);
const tuckShape = AIR({
  root: [0, -0.04, 0], spine: [0.55, 0, 0], chest: [0.4, 0, 0], neck: [0.22, 0, 0], head: [0.2, 0, 0],
  aL: [0.3, -0.6, 0.74], fL: [-0.22, -0.55, 0.8], aR: [0.34, -0.66, 0.66], fR: [-0.2, -0.6, 0.76],
  tL: [0.17, 0.3, 0.94], sL: [0, -0.96, -0.28], tR: [0.14, 0.16, 0.98], sR: [0, -0.99, -0.14], pL: 0.5, pR: 0.7, gL: 1.1, gR: 1.1,
});
const pikeShape = AIR({
  spine: [0.62, 0, 0], chest: [0.4, 0, 0], neck: [0.1, 0, 0], head: [-0.1, 0, 0],
  aL: [0.25, -0.45, 0.86], fL: [0.02, -0.5, 0.86], aR: [0.25, -0.45, 0.86], fR: [0.02, -0.5, 0.86],
  tL: [0.06, -0.06, 1], sL: [0.01, -0.02, 1], tR: [0.07, -0.14, 0.99], sR: [0.02, -0.1, 0.99], pL: 1.1, pR: 1.1, gL: 0.35, gR: 0.35,
});
const openShape = AIR({
  spine: [-0.14, 0, 0], chest: [-0.2, 0, 0], head: [0.05, 0, 0],
  aL: [0.92, 0.34, 0.16], fL: [0.74, 0.66, 0.24], aR: [0.96, 0.06, -0.26], fR: [0.86, 0.34, 0.04],
  tL: [0.22, -0.7, 0.68], sL: [0.02, -0.95, -0.3], tR: [0.14, -0.99, -0.08], sR: [0.02, -0.72, -0.7], pL: 0.5, pR: 0.9, gL: 0.12, gR: 0.2, oL: 0.9, oR: 0.9,
});
const archShape = AIR({
  spine: [-0.3, 0, 0], chest: [-0.34, 0, 0], neck: [-0.15, 0, 0], head: [-0.3, 0, 0],
  aL: [0.94, 0.3, -0.18], fL: [0.86, 0.5, -0.04], aR: [0.92, 0.4, -0.12], fR: [0.82, 0.57, 0.02],
  // (one knee leading, one leg folded away behind: never two straight legs side by side)
  tL: [0.16, -0.8, 0.58], sL: [0.02, -0.82, -0.57], tR: [0.1, -0.9, -0.42], sR: [0.03, -0.24, -0.97], pL: 1.05, pR: 1.05, gL: 0.08, gR: 0.08, oL: 1, oR: 1,
});
const arrowShape = AIR({
  spine: [-0.1, 0, 0], chest: [-0.08, 0, 0], neck: [-0.25, 0, 0], head: [-0.4, 0, 0],
  aL: [0.3, -0.95, -0.1], fL: [0.14, -0.99, 0.02], aR: [0.32, -0.94, -0.12], fR: [0.14, -0.99, 0.02],
  tL: [0.04, -1, -0.05], sL: [0.01, -1, -0.1], tR: [0.05, -0.99, 0.1], sR: [0, -0.9, -0.44], pL: 1.15, pR: 1.15, gL: 0.08, gR: 0.08, oL: 0, oR: 0,
});
const wrapShape = AIR({
  spine: [0.14, 0, 0], chest: [0.08, 0, 0], neck: [-0.16, 0, 0], head: [-0.26, 0, 0],
  aL: [0.3, -0.72, 0.62], fL: [-0.82, 0.22, 0.52], aR: [0.34, -0.9, 0.28], fR: [-0.74, 0.42, 0.52],
  tL: [0.1, -0.36, 0.93], sL: [0, -0.92, -0.39], tR: [0.04, -0.93, 0.37], sR: [-0.08, -0.12, -0.99], pL: 1.1, pR: 1.1, gL: 0.9, gR: 0.9, oL: 0, oR: 0,
});
const starShape = AIR({
  spine: [-0.14, 0, 0], chest: [-0.18, 0, 0], head: [-0.16, 0, 0],
  aL: [0.82, 0.57, 0.04], fL: [0.76, 0.65, 0.08], aR: [0.82, 0.56, -0.08], fR: [0.74, 0.67, 0],
  tL: [0.62, -0.78, 0.08], sL: [0.34, -0.62, -0.71], tR: [0.6, -0.8, -0.06], sR: [0.3, -0.5, -0.81], pL: 1.1, pR: 1.1, gL: 0.04, gR: 0.04, oL: 1.3, oR: 1.3,
});
const splitShape = AIR({
  spine: [0.06, 0, 0], chest: [-0.1, 0.1, 0], head: [-0.05, 0, 0],
  aL: [0.9, 0.15, -0.4], fL: [0.8, 0.45, -0.3], aR: [0.55, 0.1, 0.82], fR: [0.3, 0.5, 0.82],
  tL: [0.14, -0.2, 0.97], sL: [0.05, -0.25, 0.97], tR: [0.14, -0.42, -0.9], sR: [0.06, -0.3, -0.95], pL: 1, pR: 1.1, gL: 0.1, gR: 0.15, oL: 0.9, oR: 0.9,
});

// ====================================================================== on the line
// The right arm holds the line (the game points it); everything else sells the momentum.
const HOLD: Pose = P({ aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 });
const H = (o: Pose): Pose => ({ ...HOLD, ...o });

export function buildClips(): AnimationClip[] {
  const clips: AnimationClip[] = [];
  const clip = (name: string, d: number, f: (t: number) => Pose, o: BakeOptions = {}) => clips.push(bake(name, d, f, o));
  const loop = (name: string, d: number, f: (t: number) => Pose, o: BakeOptions = {}) => clip(name, d, f, { loop: true, ...o });
  const keys = (name: string, d: number, k: Keys, o: BakeOptions = {}) => clip(name, d, keyed(k), o);
  const cycle = (name: string, d: number, k: Keys, o: BakeOptions = {}) => clip(name, d, keyed(k, true), { loop: true, ...o });
  const wave = (t: number, n = 1, ph = 0) => sin(TAU * (t * n + ph));
  /** a held pose that stays alive: breathing, buffeting and a slow drift of the limbs */
  const alive = (base: Pose, amount = 1) => (t: number): Pose => {
    const w = wave(t), c = wave(t, 1, 0.25), q = wave(t, 2, 0.1);
    // (never write back to `amount`: this runs once for every baked frame)
    const reach = amount * 1.9;
    const nudge = (d: Vec3 | undefined, x: number, y: number, z: number): Vec3 => add(d ?? [0, -1, 0], [x * reach, y * reach, z * reach]);
    return {
      ...base,
      root: add(base.root ?? [0, 0, 0], [0.012 * w * reach, 0.01 * q * reach, 0]),
      spine: add(base.spine ?? [0, 0, 0], [0.03 * c * reach, 0.03 * w * reach, 0]),
      chest: add(base.chest ?? [0, 0, 0], [0.025 * q * reach, -0.05 * w * reach, 0.02 * c * reach]),
      head: add(base.head ?? [0, 0, 0], [0.03 * c * reach, 0.07 * w * reach, 0]),
      aL: nudge(base.aL, 0, 0.09 * w, 0.06 * c), fL: nudge(base.fL, 0, 0.12 * q, 0.07 * w),
      aR: base.aR, fR: base.fR,
      tL: nudge(base.tL, 0, 0, 0.09 * c), sL: nudge(base.sL, 0, 0, -0.1 * w),
      tR: nudge(base.tR, 0, 0, -0.09 * c), sR: nudge(base.sR, 0, 0, 0.1 * q),
    };
  };
  /** both arms move when the line is not in one of them */
  const free = (base: Pose, amount = 1) => (t: number): Pose => {
    const w = wave(t), q = wave(t, 2, 0.35);
    return {
      ...alive(base, amount)(t),
      aR: add(base.aR ?? [0, -1, 0], [0, -0.09 * w * amount, -0.05 * w * amount]),
      fR: add(base.fR ?? [0, -1, 0], [0, -0.11 * q * amount, 0.06 * w * amount]),
    };
  };

  // ---------------------------------------------------------------- idle
  loop('idle', 6, (t) => {
    const b = wave(t, 3), s = wave(t), s2 = wave(t, 2, 0.15);
    // weight rolls slowly from one leg to the other; the free hip drops, the chest answers
    return stand({
      root: [0.045 * s, -0.028 - 0.012 * Math.abs(s) + 0.004 * b, 0.008 * s2],
      hips: [0.02, 0.05 * s, -0.06 * s], spine: [0.01 * b, -0.02 * s, 0.035 * s], chest: [-0.015 * b, -0.05 * s, 0.035 * s],
      neck: [0.01 * b, 0.05 * s2, 0], head: [0.02 * s2 - 0.008 * b, 0.16 * wave(t, 1, 0.3) * Math.abs(wave(t, 1, 0.3)), -0.02 * s],
      aL: [0.2 + 0.015 * b, -1, 0.02 * s2], aR: [0.2 + 0.015 * b, -1, -0.02 * s2],
      fL: [0.11, -1, 0.17 + 0.05 * wave(t, 2)], fR: [0.11, -1, 0.17 - 0.05 * wave(t, 2, 0.2)],
      gL: 0.34 + 0.12 * wave(t, 2, 0.4), gR: 0.34 + 0.12 * wave(t, 3, 0.1),
    });
  }, { lag: 2 });
  // looks over one shoulder, then the other
  keys('idle_look', 3.6, [
    [0, stand({})],
    [0.18, stand({ root: [0.04, -0.03, 0], hips: [0, 0.14, -0.05], chest: [0, 0.22, 0.03], neck: [0, 0.3, 0], head: [-0.05, 0.62, 0.05] })],
    [0.42, stand({ root: [0.045, -0.032, 0], hips: [0, 0.16, -0.05], chest: [0, 0.24, 0.03], neck: [0, 0.3, 0], head: [-0.1, 0.55, 0.04], fL: [0.12, -1, 0.3] })],
    [0.64, stand({ root: [-0.04, -0.03, 0], hips: [0, -0.14, 0.05], chest: [0, -0.24, -0.03], neck: [0, -0.32, 0], head: [0.04, -0.68, -0.05] })],
    [0.82, stand({ root: [-0.035, -0.03, 0], hips: [0, -0.1, 0.04], chest: [0, -0.16, -0.02], neck: [0, -0.22, 0], head: [0.02, -0.45, -0.03] })],
    [1, stand({})],
  ]);
  // rolls the shoulders and stretches up
  keys('idle_stretch', 3.2, [
    [0, stand({})],
    [0.2, stand({ root: [0, -0.06, 0], spine: [0.12, 0, 0], chest: [0.14, 0, 0], head: [0.18, 0, 0], aL: [0.3, -0.9, -0.35], fL: [0.2, -1, 0.05], aR: [0.3, -0.9, -0.35], fR: [0.2, -1, 0.05] })],
    [0.5, stand({ root: [0, 0.012, 0], spine: [-0.14, 0, 0], chest: [-0.2, 0, 0], head: [-0.32, 0, 0], aL: [0.45, 0.9, -0.05], fL: [-0.45, 0.88, 0.1], aR: [0.45, 0.9, -0.05], fR: [-0.45, 0.88, 0.1], pL: 0.25, pR: 0.25, gL: 1, gR: 1 })],
    [0.66, stand({ root: [-0.05, -0.02, 0], spine: [-0.1, 0, 0.12], chest: [-0.14, 0, 0.16], head: [-0.2, 0, 0.18], aL: [0.5, 0.86, 0], fL: [-0.6, 0.78, 0.1], aR: [0.5, 0.86, 0], fR: [-0.6, 0.78, 0.1], gL: 1, gR: 1 })],
    [0.84, stand({ aL: [0.75, -0.62, 0.1], fL: [0.45, -0.85, 0.3], aR: [0.75, -0.62, 0.1], fR: [0.45, -0.85, 0.3], head: [0.06, 0, 0] })],
    [1, stand({})],
  ]);
  // The perch: a very low, animal crouch. Hips down by the heels, knees wide,
  // weight on the balls of the feet, chest forward, head up and watching.
  const CROUCH: Pose = P({
    root: [0, -0.555, -0.17], hips: [0.26, 0, 0], spine: [0.4, 0, 0], chest: [0.25, 0, 0], neck: [-0.34, 0, 0], head: [-0.6, 0, 0],
    kL: [0.21, 0.21, 0.12], kR: [0.2, 0.225, 0.09], pL: 0.3, pR: 0.34, yL: 0.72, yR: 0.68, splay: 0.3, gL: 0.3, gR: 0.35, oL: 0.8, oR: 0.6,
  });
  const C = (o: Pose): Pose => ({ ...CROUCH, ...o });
  // one hand down between the feet, the other forearm resting over its knee
  const down: Pose = C({ hL: [0.04, 0.07, 0.34], aR: [0.5, -0.5, 0.7], fR: [-0.24, -0.36, 0.9], gL: 0.05, oL: 1 });
  cycle('perch', 4.4, [
    [0, down],
    [0.28, { ...down, root: [0.02, -0.545, -0.16], chest: [0.12, 0.16, 0], head: [-0.55, 0.6, 0.08] }],
    [0.6, { ...down, root: [-0.01, -0.565, -0.18], chest: [0.14, -0.14, 0], head: [-0.62, -0.55, -0.08] }],
    [0.82, { ...down, root: [0, -0.54, -0.17], spine: [0.23, 0, 0], head: [-0.5, -0.1, 0] }],
    [1, down],
  ]);
  // forearms across the knees, hands hanging loose, sitting a little taller
  const rest: Pose = C({ root: [0, -0.53, -0.19], hips: [0.14, 0, 0], spine: [0.3, 0, 0], aL: [0.46, -0.6, 0.66], fL: [-0.42, -0.34, 0.84], aR: [0.46, -0.62, 0.63], fR: [-0.36, -0.42, 0.83], gL: 0.45, gR: 0.5, head: [-0.45, 0, 0] });
  cycle('perch_knees', 4.8, [
    [0, rest],
    [0.3, { ...rest, chest: [0.04, 0.2, 0], head: [-0.4, 0.75, 0.06] }],
    [0.55, { ...rest, root: [0, -0.515, -0.19], spine: [0.14, 0, 0], head: [-0.6, 0.15, 0] }],
    [0.8, { ...rest, chest: [0.12, -0.18, 0], head: [-0.3, -0.7, -0.06] }],
    [1, rest],
  ]);
  // on a pole or an antenna: turned side on, feet one behind the other, an arm out for balance
  const pole: Pose = C({
    root: [0, -0.58, -0.02], hips: [0.34, 0.85, 0], spine: [0.22, -0.2, 0], chest: [0.1, -0.3, 0], neck: [-0.25, -0.2, 0], head: [-0.45, -0.3, 0],
    kL: [0.075, 0.19, 0.11], kR: [0.075, 0.19, -0.12], yL: 1.1, yR: -0.3, splay: 0, aL: [0.94, -0.12, 0.32], fL: [0.9, 0.18, 0.4], hR: [-0.03, 0.09, 0.16], gL: 0.2, gR: 0.2, oL: 1,
  });
  cycle('perch_pole', 3.8, [
    [0, pole],
    [0.25, { ...pole, roll: 0.05, aL: [0.96, 0.1, 0.26], fL: [0.88, 0.4, 0.3], head: [-0.4, 0.2, 0] }],
    [0.5, { ...pole, roll: -0.04, aL: [0.9, -0.32, 0.3], fL: [0.86, -0.1, 0.5], head: [-0.5, -0.7, 0] }],
    [0.75, { ...pole, roll: 0.02, chest: [0.14, -0.26, 0] }],
    [1, pole],
  ]);
  // leaning out over the edge to look down into the street, both hands on the lip
  const peer: Pose = C({ root: [0, -0.53, -0.07], hips: [0.4, 0, 0], spine: [0.56, 0, 0], chest: [0.28, 0, 0], neck: [-0.3, 0, 0], head: [-0.42, 0, 0], hL: [0.12, 0.06, 0.4], hR: [0.1, 0.06, 0.37], gL: 0.5, gR: 0.5 });
  cycle('perch_peer', 4.2, [
    [0, peer],
    [0.3, { ...peer, root: [0.04, -0.53, -0.06], chest: [0.12, 0.2, 0], head: [-0.2, 0.55, 0.1] }],
    [0.65, { ...peer, root: [-0.03, -0.54, -0.07], chest: [0.14, -0.18, 0], head: [-0.25, -0.5, -0.1] }],
    [1, peer],
  ]);
  // getting up from it: the hips rise first, the chest follows
  keys('perch_rise', 0.34, [
    [0, down],
    [0.45, P({ root: [0, -0.34, -0.06], hips: [0.55, 0, 0], spine: [0.2, 0, 0], head: [-0.4, 0, 0], kL: [0.17, ANKLE + 0.02, 0.03], kR: [0.16, ANKLE + 0.02, -0.02], yL: 0.4, yR: 0.4, aL: [0.4, -0.8, 0.4], fL: [0.2, -0.7, 0.65], aR: [0.4, -0.8, 0.4], fR: [0.2, -0.7, 0.65] })],
    [1, stand({})],
  ]);

  // ---------------------------------------------------------------- walking and running
  loop('walk', GAITS.walk.cycle, gait(GAITS.walk, WALK), { lag: 0.7, stiffness: 1.3 });
  loop('run', GAITS.run.cycle, gait(GAITS.run, RUN), { lag: 0.45, stiffness: 1.7 });
  loop('sprint', GAITS.sprint.cycle, gait(GAITS.sprint, SPRINT), { lag: 0.35, stiffness: 1.9 });
  // push off: weight drops and tips forward before the first stride
  keys('run_start', 0.34, [
    [0, stand({ root: [0, -0.06, 0] })],
    [0.35, P({ root: [0, -0.16, 0.08], hips: [0.3, -0.15, 0], spine: [0.2, 0, 0], chest: [0.14, 0.18, 0], head: [-0.35, 0, 0], kL: [0.12, ANKLE, 0.26], kR: [0.13, 0.19, -0.34], pR: 0.8, aL: hang(-0.8, 0.3), fL: [0.1, -0.5, -0.1], aR: hang(0.95, 0.2), fR: [-0.1, 0.1, 1], gL: 1, gR: 1 })],
    [1, P({ root: [0, -0.1, 0.06], hips: [0.2, 0.12, 0], spine: [0.14, 0, 0], chest: [0.1, -0.2, 0], head: [-0.25, 0, 0], kL: [0.1, 0.2, -0.4], pL: 0.9, kR: [0.1, 0.25, 0.3], pR: -0.1, aL: hang(0.8, 0.2), fL: [-0.05, 0.3, 0.95], aR: hang(-0.8, 0.3), fR: [0.1, -0.7, 0.1], gL: 1, gR: 1 })],
  ]);
  // braking: the front foot slams out and skids, the body sits back over it, then recovers
  keys('stop', 0.5, [
    [0, P({ root: [0, -0.1, 0], hips: [0.1, 0, 0], kL: [0.12, 0.2, 0.3], kR: [0.1, 0.14, -0.3], pL: -0.2, pR: 0.6, aL: hang(-0.3, 0.3), fL: [0.2, -0.6, 0.6], aR: hang(0.5, 0.3), fR: [0, -0.2, 0.9] })],
    [0.3, P({ root: [0, -0.27, -0.14], hips: [-0.24, -0.45, 0], spine: [-0.06, 0.1, 0], chest: [0.06, 0.28, 0], head: [0.12, 0.1, 0], kL: [0.16, ANKLE, 0.44], kR: [0.22, ANKLE + 0.02, -0.2], pL: -0.28, pR: 0.15, yL: 0.1, yR: 0.9, aL: [0.75, -0.3, 0.6], fL: [0.35, 0.1, 0.92], aR: [0.95, -0.2, -0.25], fR: [0.75, 0.1, 0.4], gL: 0.1, gR: 0.15, oL: 1, oR: 1 })],
    [0.62, P({ root: [0, -0.16, 0.02], hips: [0.1, -0.2, 0], spine: [0.12, 0, 0], chest: [0.1, 0.1, 0], head: [-0.1, 0.05, 0], kL: [0.15, ANKLE, 0.3], kR: [0.19, ANKLE, -0.16], yL: 0.12, yR: 0.6, aL: [0.45, -0.75, 0.45], fL: [0.15, -0.5, 0.85], aR: [0.55, -0.8, -0.1], fR: [0.35, -0.75, 0.5] })],
    [1, stand({})],
  ]);
  // reversing: plant, throw the shoulders round, drive away the other way
  keys('turn_back', 0.36, [
    [0, P({ root: [0, -0.2, 0], hips: [0.1, 0.8, -0.1], spine: [0.1, 0.25, 0], chest: [0.1, 0.35, 0], head: [-0.1, -0.5, 0], kL: [0.24, ANKLE, -0.3], kR: [0.14, ANKLE, 0.3], yL: 0.9, aL: [0.8, -0.3, 0.5], fL: [0.3, 0.1, 0.95], aR: [0.8, -0.4, -0.45], fR: [0.6, -0.4, 0.2] })],
    [0.45, P({ root: [0, -0.24, 0.02], hips: [0.34, 0.22, 0], spine: [0.2, 0.05, 0], chest: [0.14, -0.1, 0], head: [-0.3, -0.1, 0], kL: [0.22, ANKLE + 0.02, -0.28], kR: [0.13, ANKLE, 0.22], pL: 0.6, aL: hang(0.7, 0.35), fL: [0, 0.1, 1], aR: hang(-0.7, 0.35), fR: [0.15, -0.7, 0], gL: 1, gR: 1 })],
    [1, P({ root: [0, -0.1, 0.06], hips: [0.2, -0.1, 0], spine: [0.14, 0, 0], chest: [0.1, 0.2, 0], head: [-0.25, 0, 0], kL: [0.1, 0.26, 0.26], kR: [0.1, 0.22, -0.4], pR: 0.9, aL: hang(-0.8, 0.3), fL: [0.1, -0.7, 0.1], aR: hang(0.8, 0.2), fR: [-0.05, 0.3, 0.95], gL: 1, gR: 1 })],
  ]);

  // ---------------------------------------------------------------- leaving and meeting the ground
  const floating = AIR({ hips: [0.1, -0.05, 0], spine: [0.08, 0, 0], head: [0.1, 0.05, 0], aL: [0.8, 0.4, 0.3], fL: [0.55, 0.75, 0.35], aR: [0.95, -0.05, -0.25], fR: [0.8, 0.2, 0.15], tL: [0.18, -0.5, 0.85], sL: [0.02, -0.92, -0.38], tR: [0.1, -0.98, -0.2], sR: [0.02, -0.55, -0.83], pL: 0.5, pR: 0.9, oL: 0.8, oR: 0.8 });
  keys('jump', 0.62, [
    [0, AIR({ root: [0, -0.2, 0], hips: [0.34, 0, 0], spine: [0.22, 0, 0], head: [-0.35, 0, 0], tL: [0.2, -0.65, 0.74], sL: [0.04, -0.8, -0.6], tR: [0.2, -0.75, 0.66], sR: [0.04, -0.75, -0.66], aL: [0.35, -0.75, -0.55], fL: [0.2, -0.9, -0.1], aR: [0.4, -0.75, -0.55], fR: [0.25, -0.9, -0.1], pL: 0.2, pR: 0.2 })],
    [0.16, AIR({ root: [0, 0.03, 0], spine: [-0.2, 0, 0], chest: [-0.18, 0, 0], head: [-0.22, 0, 0], tL: [0.07, -1, -0.06], sL: [0.02, -0.98, -0.2], tR: [0.07, -1, -0.14], sR: [0.02, -0.95, -0.3], aL: [0.3, 0.6, 0.75], fL: [0.1, 0.85, 0.5], aR: [0.4, 0.3, 0.7], fR: [0.25, 0.65, 0.7], pL: 1.2, pR: 1.2, gL: 0.15, gR: 0.3 })],
    [0.42, AIR({ hips: [0.1, -0.16, 0], chest: [-0.1, -0.2, 0], head: [0, 0.2, 0], aL: [0.45, 0.88, 0.2], fL: [0.15, 1, 0.2], aR: [0.8, -0.3, -0.5], fR: [0.7, -0.45, 0.05], tL: [0.16, -0.12, 0.98], sL: [0.02, -0.98, -0.18], tR: [0.08, -0.92, -0.4], sR: [0.02, -0.4, -0.92], pL: 0.5, pR: 1.05, gL: 0.1, oL: 0.8, gR: 0.5 })],
    [0.72, AIR({ hips: [0.14, -0.06, 0.04], spine: [0.1, 0, 0], head: [0.1, 0.1, 0], aL: [0.85, 0.5, 0.2], fL: [0.6, 0.78, 0.2], aR: [0.95, 0.15, -0.25], fR: [0.75, 0.5, 0.1], tL: [0.17, -0.38, 0.91], sL: [0.02, -0.9, -0.44], tR: [0.1, -0.93, -0.3], sR: [0.02, -0.45, -0.9], pL: 0.5, pR: 0.95, oL: 0.9, oR: 0.9 })],
    [1, floating],
  ]);
  // the other take-off: knees together and up, arms swept back
  keys('jump_b', 0.62, [
    [0, AIR({ root: [0, -0.18, 0], hips: [0.4, 0, 0], head: [-0.4, 0, 0], tL: [0.18, -0.7, 0.7], sL: [0.03, -0.8, -0.6], tR: [0.18, -0.7, 0.7], sR: [0.03, -0.8, -0.6], aL: [0.35, -0.6, -0.7], fL: [0.2, -0.85, -0.45], aR: [0.35, -0.6, -0.7], fR: [0.2, -0.85, -0.45] })],
    [0.2, AIR({ spine: [-0.16, 0, 0], chest: [-0.2, 0, 0], head: [-0.2, 0, 0], tL: [0.07, -1, -0.12], sL: [0.02, -0.96, -0.3], tR: [0.07, -1, -0.12], sR: [0.02, -0.96, -0.3], aL: [0.5, 0.2, -0.85], fL: [0.4, 0.45, -0.75], aR: [0.5, 0.2, -0.85], fR: [0.4, 0.45, -0.75], pL: 1.2, pR: 1.2 })],
    [0.56, AIR({ hips: [-0.1, 0.1, 0], spine: [0.22, 0, 0], chest: [0.1, 0.1, 0], head: [-0.05, -0.05, 0], tL: [0.14, -0.05, 0.99], sL: [0.02, -0.92, -0.38], tR: [0.12, -0.22, 0.97], sR: [0.02, -0.85, -0.52], aL: [0.8, -0.2, -0.55], fL: [0.7, -0.1, -0.2], aR: [0.8, -0.2, -0.55], fR: [0.7, -0.1, -0.2], pL: 0.8, pR: 0.8, gL: 0.2, gR: 0.2 })],
    [1, floating],
  ]);
  // off a run: the trailing leg drives and stays long behind while the other
  // knee is thrown ahead, arms working against them, then the front leg reaches
  // out for the ground
  const stride = AIR({ hips: [0.22, -0.18, 0], spine: [0.06, 0, 0], chest: [-0.08, 0.3, 0], head: [-0.16, -0.14, 0], aL: [0.3, -0.5, -0.81], fL: [0.2, -0.75, -0.2], aR: [0.35, 0.15, 0.93], fR: [-0.05, 0.75, 0.66], tL: [0.1, -0.2, 0.98], sL: [0.02, -0.98, 0.1], tR: [0.08, -0.82, -0.57], sR: [0.02, -0.34, -0.94], pL: 0.3, pR: 1.1, gL: 0.5, gR: 0.5 });
  const reaching = AIR({ hips: [0.04, 0.06, 0], spine: [0.04, 0, 0], chest: [-0.04, -0.1, 0], head: [0.02, 0.06, 0], aL: [0.75, -0.2, 0.62], fL: [0.4, 0.2, 0.89], aR: [0.85, -0.2, -0.49], fR: [0.7, -0.3, 0.1], tL: [0.1, -0.7, 0.71], sL: [0.02, -0.96, 0.27], tR: [0.1, -0.96, -0.26], sR: [0.02, -0.5, -0.87], pL: -0.15, pR: 0.9, gL: 0.3, gR: 0.3, oL: 0.6, oR: 0.6 });
  const run = gait(GAITS.run, RUN);
  // (never held as a statue: the back heel comes up and the front leg opens)
  const later: Pose = { ...stride, tL: [0.1, -0.34, 0.94], sL: [0.02, -0.9, 0.44], tR: [0.08, -0.93, -0.36], sR: [0.02, 0.02, -1], aR: [0.55, 0.35, 0.76], fR: [0.25, 0.8, 0.55] };
  keys('jump_run', 0.7, [[0, run(0.3)], [0.18, stride], [0.56, later], [1, reaching]], { stiffness: 1.5, lag: 0.5 });
  const flip = (p: Pose): Pose => ({ ...p, aL: p.aR, fL: p.fR, aR: p.aL, fR: p.fL, tL: p.tR, sL: p.sR, tR: p.tL, sR: p.sL, pL: p.pR, pR: p.pL, gL: p.gR, gR: p.gL, oL: p.oR, oR: p.oL, hips: [p.hips![0], -p.hips![1], 0], chest: [p.chest![0], -p.chest![1], 0], head: [p.head![0], -p.head![1], 0] });
  keys('jump_run_b', 0.7, [[0, run(0.8)], [0.18, flip(stride)], [0.56, flip(later)], [1, flip(reaching)]], { stiffness: 1.5, lag: 0.5 });
  // coming down on the run: the front knee takes the weight as the body folds
  // over it, the back leg swings through, and he is running again
  keys('land_run', 0.36, [
    [0, reaching],
    [0.35, P({ root: [0, -0.26, 0], hips: [0.44, 0.08, 0], spine: [0.2, 0, 0], chest: [0.08, -0.16, 0], head: [-0.42, 0.06, 0], aL: [0.45, -0.85, -0.3], fL: [0.2, -0.6, 0.77], aR: [0.55, -0.7, 0.45], fR: [0.15, -0.2, 0.97], tL: [0.12, -0.55, 0.84], sL: [0.02, -0.86, -0.5], tR: [0.1, -0.9, 0.1], sR: [0.02, -0.34, -0.94], pL: -0.1, pR: 1, gL: 0.4, gR: 0.3 })],
    [1, run(0.55)],
  ], { stiffness: 1.8, lag: 0.3 });
  // touching down: knees soak it up, hips travel past and come back
  keys('land', 0.44, [
    [0, P({ root: [0, -0.12, 0], hips: [0.14, 0, 0], head: [0.05, 0, 0], kL: [0.17, ANKLE, 0.06], kR: [0.17, ANKLE, -0.08], aL: [0.85, 0.05, 0.2], fL: [0.65, 0.45, 0.45], aR: [0.9, -0.05, -0.1], fR: [0.7, 0.3, 0.25], oL: 0.9, oR: 0.9 })],
    [0.24, P({ root: [0, -0.4, -0.08], hips: [0.44, 0.08, 0], spine: [0.3, 0, 0], chest: [0.16, -0.08, 0], head: [-0.3, 0, 0], kL: [0.18, ANKLE, 0.07], kR: [0.19, ANKLE, -0.09], yL: 0.25, yR: 0.35, aL: [0.75, -0.55, 0.35], fL: [0.35, -0.55, 0.75], aR: [0.8, -0.58, 0.1], fR: [0.5, -0.7, 0.5], gL: 0.15, gR: 0.2, oL: 1, oR: 0.8 })],
    [0.66, stand({ root: [0.01, -0.09, 0], hips: [0.1, 0, 0], spine: [0.06, 0, 0], head: [-0.06, 0, 0], aL: [0.35, -0.95, 0.15], fL: [0.15, -0.8, 0.55], aR: [0.35, -0.95, 0.05], fR: [0.15, -0.85, 0.45] })],
    [1, stand({})],
  ]);
  // a hard drop: deep and wide, one hand slaps the street, then push up out of it
  keys('land_hard', 0.7, [
    [0, P({ root: [0, -0.2, 0], hips: [0.3, 0, 0], kL: [0.24, ANKLE, 0.14], kR: [0.24, ANKLE, -0.18], aL: [0.95, 0.15, 0.1], fL: [0.75, 0.55, 0.35], aR: [0.9, 0.2, 0], fR: [0.7, 0.6, 0.25] })],
    [0.22, P({ root: [0.03, -0.56, -0.08], hips: [0.62, -0.28, 0], spine: [0.34, 0, 0], chest: [0.2, -0.16, 0], neck: [-0.25, 0, 0], head: [-0.55, 0.2, 0], kL: [0.3, ANKLE, 0.18], kR: [0.3, ANKLE + 0.02, -0.26], pR: 0.3, yL: 0.4, yR: 0.6, hR: [0.12, 0.09, 0.42], aL: [0.9, -0.1, -0.45], fL: [0.8, 0.15, -0.55], gR: 0.05, gL: 0.4, oR: 1.1 })],
    [0.5, P({ root: [0.02, -0.5, -0.07], hips: [0.55, -0.22, 0], spine: [0.3, 0, 0], chest: [0.16, -0.12, 0], neck: [-0.2, 0, 0], head: [-0.6, 0.15, 0], kL: [0.3, ANKLE, 0.18], kR: [0.3, ANKLE + 0.02, -0.26], pR: 0.3, yL: 0.4, yR: 0.6, hR: [0.12, 0.09, 0.42], aL: [0.85, -0.45, -0.25], fL: [0.6, -0.55, 0.15], gR: 0.05, oR: 1.1 })],
    [0.78, stand({ root: [0, -0.14, 0], hips: [0.2, -0.05, 0], spine: [0.14, 0, 0], head: [-0.18, 0, 0], kL: [0.2, ANKLE, 0.1], kR: [0.2, ANKLE, -0.14], aL: [0.45, -0.85, 0.2], aR: [0.4, -0.85, 0.35], fR: [0.1, -0.7, 0.7] })],
    [1, stand({})],
  ]);
  // Two moves taken from Quaternius' CC0 animation library (ASSETS.md) and
  // re-solved on the hero's own joints: the landing roll, hands first and over
  // the back, and the vault over something low
  {
    const height = bonePos('hips')[1];
    const vec = (a: number[], b: number[], u: number) => a.map((x, i) => x + (b[i] - x) * u) as Vec3;
    const turn = (a: number[], b: number[], u: number): Vec3 => {
      const q = new Quaternion().fromArray(a).slerp(new Quaternion().fromArray(b), u);
      const e = new Euler().setFromQuaternion(q, 'YXZ');
      return [e.x, e.y, e.z];
    };
    const taken = (name: string, duration: number, data: typeof ROLL, fingers: (t: number) => number) => clip(name, duration, (t) => {
      const x = clamp01(t) * (data.length - 1), i = Math.min(data.length - 2, Math.floor(x)), u = x - i;
      const a = data[i], b = data[i + 1];
      const [rx, ry, rz] = vec(a.root, b.root, u);
      const foot = (k: number) => Math.min(1.2, Math.max(-0.6, k / 0.75));
      return P({
        // (physics carries him: the clip neither leaps nor sinks him into the roof)
        root: [rx * height, Math.min(0.2, Math.max(-0.72, ry * height)), rz * height],
        hips: turn(a.hips, b.hips, u), spine: turn(a.spine, b.spine, u), chest: turn(a.chest, b.chest, u),
        neck: turn(a.neck, b.neck, u), head: turn(a.head, b.head, u),
        aL: vec(a.aL, b.aL, u), fL: vec(a.fL, b.fL, u), aR: vec(a.aR, b.aR, u), fR: vec(a.fR, b.fR, u),
        tL: vec(a.tL, b.tL, u), sL: vec(a.sL, b.sL, u), tR: vec(a.tR, b.tR, u), sR: vec(a.sR, b.sR, u),
        pL: foot(a.pL + (b.pL - a.pL) * u), pR: foot(a.pR + (b.pR - a.pR) * u),
        gL: fingers(t), gR: fingers(t),
      });
    }, { stiffness: 0, lag: 0 });
    taken('roll', 0.66, ROLL, (t) => (t < 0.6 ? 0.1 : 0.7));
    taken('vault', 0.6, VAULT, (t) => (t > 0.2 && t < 0.75 ? 0.15 : 0.6));
  }
  // a trick not finished in time: hits off balance, windmills, catches the feet
  keys('stumble', 0.85, [
    [0, P({ root: [0.05, -0.34, 0.05], hips: [0.6, 0.3, 0.3], spine: [0.3, 0, 0.1], head: [-0.2, -0.2, -0.2], kL: [0.22, ANKLE, 0.22], kR: [0.05, 0.25, -0.34], pR: 0.8, aL: [0.95, 0.3, 0.1], fL: [0.6, 0.8, 0.2], aR: [0.5, -0.5, 0.7], fR: [0.2, -0.3, 0.93], oL: 1.2, oR: 1.2 })],
    [0.3, P({ root: [-0.07, -0.26, 0.12], hips: [0.42, -0.2, -0.3], spine: [0.16, 0, -0.2], chest: [0.05, 0.2, -0.15], head: [-0.1, 0, 0.25], kL: [0.1, 0.22, -0.2], pL: 0.6, kR: [0.3, ANKLE, 0.3], aL: [0.92, 0.3, 0.35], fL: [0.55, 0.35, 0.75], aR: [0.8, -0.25, -0.55], fR: [0.65, 0.2, -0.73], oL: 1.2, oR: 1.2 })],
    [0.62, P({ root: [0.04, -0.2, 0.02], hips: [0.1, 0.15, 0.14], chest: [-0.12, -0.2, 0.08], head: [0.05, 0.1, -0.1], kL: [0.24, ANKLE, 0.16], kR: [0.22, ANKLE, -0.14], aL: [0.95, -0.25, -0.1], fL: [0.8, 0.45, 0.2], aR: [0.8, 0.5, 0.15], fR: [0.5, 0.8, 0.3], oL: 1, oR: 1 })],
    [1, stand({})],
  ]);

  // ---------------------------------------------------------------- zip, wing and fall
  loop('zip', 0.8, (t) => {
    const w = wave(t), q = wave(t, 2, 0.2);
    return P({
      hips: [0.96 + 0.05 * w, 0.06 * w, 0.04 * q], spine: [-0.06, 0, 0], chest: [-0.06, 0.05 * q, 0], head: [-0.62, 0, 0], neck: [-0.2, 0, 0],
      aL: [0.12, 0.85, 0.55], fL: [-0.02, 0.9, 0.45], aR: [0.14, 0.83, 0.56], fR: [-0.02, 0.9, 0.45], gL: 1.3, gR: 1.3,
      tL: [0.1, -0.78, 0.6 + 0.08 * q], sL: [0, -0.5, -0.87 + 0.06 * w], tR: [0.08, -1, -0.12 - 0.07 * q], sR: [0, -0.74 + 0.08 * w, -0.66], pL: 0.8, pR: 0.9,
    });
  });
  // ------------------------------------------------ point pull: throw, haul, fly, land, spring
  // both arms whip out to throw the lines, then haul back and down as the body comes after them
  keys('zip_throw', 0.18, [
    [0, P({ hips: [0.1, 0, 0], chest: [-0.06, 0, 0], head: [-0.2, 0, 0], aL: [0.45, -0.5, 0.45], fL: [0.2, -0.3, 0.9], aR: [0.45, -0.5, 0.45], fR: [0.2, -0.3, 0.9], tL: [0.1, -0.95, 0.2], sL: [0.02, -0.9, -0.4], tR: [0.08, -1, -0.1], sR: [0.02, -0.85, -0.5], pL: 0.6, pR: 0.6, gL: 0.6, gR: 0.6 })],
    [0.45, P({ hips: [-0.04, 0, 0], spine: [-0.08, 0, 0], chest: [-0.1, 0, 0], head: [-0.1, 0, 0], aL: [0.1, 0.22, 1], fL: [0.02, 0.2, 1], aR: [0.1, 0.22, 1], fR: [0.02, 0.2, 1], tL: [0.1, -0.78, 0.6], sL: [0.02, -0.8, -0.6], tR: [0.08, -1, -0.22], sR: [0.02, -0.9, -0.45], pL: 0.7, pR: 0.8, gL: 0.2, gR: 0.2, oL: 0.5, oR: 0.5 })],
    [1, P({ hips: [0.3, 0, 0], spine: [0.08, 0, 0], chest: [0.06, 0, 0], head: [-0.4, 0, 0], aL: [0.3, -0.25, 0.9], fL: [0, 0.25, 0.95], aR: [0.3, -0.25, 0.9], fR: [0, 0.25, 0.95], tL: [0.12, -0.6, 0.78], sL: [0.02, -0.75, -0.65], tR: [0.1, -0.95, -0.2], sR: [0.02, -0.7, -0.7], pL: 0.8, pR: 0.8, gL: 1.3, gR: 1.3 })],
  ]);
  // far and level: stretched out flat like a thrown dart, the hauling arms swept back past the hips
  loop('zip_dart', 0.7, (t) => {
    const w = wave(t), q = wave(t, 2, 0.2);
    return P({
      hips: [1.3 + 0.03 * w, 0, 0], roll: 0.1 * w, spine: [-0.1, 0, 0], chest: [-0.16, 0.05 * w, 0], neck: [-0.34, 0, 0], head: [-0.68, 0, 0],
      aL: [0.3, -0.95, -0.14 - 0.03 * q], fL: [0.16, -0.98, -0.08], aR: [0.3, -0.95, -0.14 + 0.03 * q], fR: [0.16, -0.98, -0.08], gL: 0.7, gR: 0.7,
      tL: [0.05, -1, -0.04], sL: [0.02, -0.98, -0.18 - 0.04 * q], tR: [0.07, -0.96, 0.24 + 0.04 * w], sR: [0.02, -0.84, -0.54], pL: 1.0, pR: 0.85,
    });
  }, { lag: 0.3 });
  // up to something high: body upright and long, arms pulled down to the sides, one knee leading
  loop('zip_rise', 0.8, (t) => {
    const w = wave(t), q = wave(t, 2, 0.3);
    return P({
      hips: [0.05, 0.12 + 0.03 * w, 0], spine: [-0.08, 0, 0], chest: [-0.12, -0.1, 0], neck: [-0.16, 0, 0], head: [-0.42, 0, 0],
      aL: [0.34, -0.93, -0.12], fL: [0.08, -0.94, 0.3 + 0.03 * q], aR: [0.3, -0.95, -0.05], fR: [0.05, -0.9, 0.42], gL: 1.3, gR: 1.3,
      tL: [0.14, -0.4 + 0.04 * w, 0.91], sL: [-0.02, -0.96, -0.28], tR: [0.06, -1, -0.1 - 0.03 * w], sR: [0.01, -0.95, -0.3], pL: 0.7, pR: 1.0,
    });
  });
  // down on to something far below: head first along the line, arms back
  loop('zip_stoop', 0.7, (t) => {
    const w = wave(t), q = wave(t, 2, 0.2);
    return P({
      hips: [2.2 + 0.03 * w, 0, 0], roll: 0.12 * w, spine: [-0.08, 0, 0], chest: [-0.14, 0, 0], neck: [-0.4, 0, 0], head: [-0.75, 0, 0],
      aL: [0.34, -0.93, -0.18], fL: [0.2, -0.98, -0.06 + 0.04 * q], aR: [0.34, -0.93, -0.18], fR: [0.2, -0.98, -0.06 - 0.04 * q], gL: 0.3, gR: 0.3, oL: 0.6, oR: 0.6,
      tL: [0.08, -0.99, -0.08], sL: [0.02, -0.97, -0.24], tR: [0.08, -0.95, 0.3], sR: [0.02, -0.75, -0.66], pL: 1.0, pR: 0.9,
    });
  }, { lag: 0.3 });
  // a short hop: tucked up light, one hand on the line ahead, the other out for balance
  loop('zip_hop', 0.6, (t) => {
    const w = wave(t);
    return P({
      hips: [0.34, -0.2, 0.06 * w], spine: [0.12, 0, 0], chest: [0.08, 0.14, 0], head: [-0.42, 0, 0],
      aL: [0.85, -0.3, -0.4], fL: [0.7, -0.5, 0.05], aR: [0.15, -0.05, 1], fR: [0.02, 0.2, 0.98], gL: 0.3, gR: 1.3,
      tL: [0.18, -0.35, 0.92], sL: [-0.02, -0.72, -0.7], tR: [0.12, -0.68, 0.72 + 0.04 * w], sR: [0, -0.6, -0.8], pL: 0.5, pR: 0.7,
    });
  });
  // the last instant: feet swung through ahead to take the landing, arms out wide
  loop('zip_reach', 0.5, (t) => {
    const w = wave(t);
    return P({
      hips: [-0.16, 0, 0], spine: [0.16, 0, 0], chest: [0.14, 0.04 * w, 0], head: [0.04, 0, 0],
      aL: [0.86, -0.12, -0.4], fL: [0.8, 0.2, 0.16], aR: [0.8, -0.3, -0.38], fR: [0.74, 0.02, 0.3], gL: 0.15, gR: 0.15, oL: 0.7, oR: 0.7,
      tL: [0.2, -0.58, 0.79], sL: [0.02, -0.96, 0.08 + 0.03 * w], tR: [0.22, -0.7, 0.68], sR: [0.02, -0.98, -0.14], pL: -0.1, pR: 0,
    });
  });
  // down into the crouch on the point, a hand touching between the feet, and settle
  keys('zip_perch', 0.34, [
    [0, P({ root: [0, -0.2, 0], hips: [0.1, 0, 0], spine: [0.14, 0, 0], head: [-0.15, 0, 0], kL: [0.19, 0.12, 0.06], kR: [0.17, 0.12, -0.02], yL: 0.4, yR: 0.4, aL: [0.8, -0.5, 0.2], fL: [0.7, -0.35, 0.55], aR: [0.8, -0.5, 0.2], fR: [0.7, -0.35, 0.55] })],
    [0.45, P({ ...SQUAT, root: [0, -0.56, -0.02], chest: [0.24, 0, 0], head: [-0.6, 0, 0], kL: [0.19, 0.17, 0.05], kR: [0.17, 0.17, -0.02], pL: 0.65, pR: 0.7, yL: 0.5, yR: 0.45, hL: [0.04, 0.08, 0.34], aR: [0.9, -0.3, -0.2], fR: [0.9, 0.1, 0.2], gL: 0.1 })],
    [1, P({ ...SQUAT, root: [0, -0.47, -0.04], kL: [0.19, 0.17, 0.05], kR: [0.17, 0.17, -0.02], pL: 0.65, pR: 0.7, yL: 0.5, yR: 0.45, hL: [0.05, 0.1, 0.36], aR: [0.32, -0.72, 0.62], fR: [-0.6, -0.2, 0.76], head: [-0.5, 0.2, 0], gL: 0.1 })],
  ]);
  // the spring off a point: folded, then everything driven straight out behind
  keys('zip_launch', 0.42, [
    [0, P({ root: [0, -0.3, 0], hips: [0.8, 0, 0], spine: [0.3, 0, 0], chest: [0.2, 0, 0], head: [-0.9, 0, 0], aL: [0.3, -0.5, 0.8], fL: [0, -0.2, 1], aR: [0.3, -0.5, 0.8], fR: [0, -0.2, 1], tL: [0.2, -0.2, 0.96], sL: [0, -0.8, -0.6], tR: [0.18, -0.35, 0.94], sR: [0, -0.7, -0.7], gL: 1.2, gR: 1.2 })],
    [0.3, P({ hips: [0.95, 0, 0], spine: [-0.16, 0, 0], chest: [-0.24, 0, 0], neck: [-0.2, 0, 0], head: [-0.5, 0, 0], aL: [0.42, -0.86, -0.3], fL: [0.3, -0.94, -0.16], aR: [0.42, -0.86, -0.3], fR: [0.3, -0.94, -0.16], tL: [0.06, -0.98, -0.18], sL: [0.02, -0.98, -0.2], tR: [0.08, -0.97, -0.22], sR: [0.02, -0.94, -0.34], pL: 1.1, pR: 1.1, gL: 0.2, gR: 0.2, oL: 0.6, oR: 0.6 })],
    [0.66, P({ hips: [0.85, 0.2, 0], roll: 0.3, spine: [-0.14, 0, 0], chest: [-0.18, 0.1, 0], head: [-0.46, 0, 0], aL: [0.7, -0.6, -0.4], fL: [0.6, -0.75, -0.2], aR: [0.5, -0.8, -0.3], fR: [0.35, -0.92, 0], tL: [0.1, -0.95, 0.28], sL: [0.02, -0.7, -0.72], tR: [0.1, -0.97, -0.2], sR: [0.02, -0.9, -0.44], pL: 0.9, pR: 1, gL: 0.2, gR: 0.2 })],
    [1, P({ hips: [0.5, 0, 0], spine: [0, 0, 0], head: [-0.25, 0, 0], aL: [0.75, -0.5, 0.2], fL: [0.6, -0.3, 0.6], aR: [0.75, -0.5, 0.2], fR: [0.6, -0.3, 0.6], tL: [0.14, -0.8, 0.56], sL: [0.02, -0.8, -0.6], tR: [0.1, -0.95, 0.1], sR: [0.02, -0.85, -0.5], pL: 0.7, pR: 0.8 })],
  ]);
  loop('glide', 1.8, (t) => {
    const w = wave(t), c = wave(t, 1, 0.25), q = wave(t, 3);
    return P({
      root: [0, 0.015 * c, 0], hips: [1.4 + 0.03 * c, 0, 0], roll: 0.08 * w, spine: [-0.14 + 0.02 * q, 0, 0], chest: [-0.16, 0.04 * w, 0], neck: [-0.34, 0, 0], head: [-0.66, 0.12 * wave(t, 1, 0.4), 0],
      aL: [1, -0.04 + 0.07 * w, -0.2], fL: [1, 0.06 + 0.1 * w + 0.02 * q, -0.06], aR: [1, -0.04 - 0.07 * w, -0.2], fR: [1, 0.06 - 0.1 * w - 0.02 * q, -0.06],
      tL: [0.2, -0.98, -0.14 + 0.04 * c], sL: [0.05, -0.94, -0.33 - 0.08 * w], tR: [0.2, -0.98, -0.14 - 0.04 * c], sR: [0.05, -0.94, -0.33 + 0.08 * w],
      pL: 0.95, pR: 0.95, gL: 0.08, gR: 0.08, oL: 0.8, oR: 0.8,
    });
  });
  // the long fall: seen from above and behind, so a wide spread X that keeps working the air
  loop('fall', 2, (t) => {
    const w = wave(t), c = wave(t, 1, 0.25), w2 = wave(t, 3, 0.11);
    return P({
      root: [0.02 * w, 0.018 * w2, 0], hips: [0.98 + 0.08 * c, 0.12 * w, 0.14 * w], spine: [-0.16, 0.07 * c, -0.05 * w], chest: [-0.2, -0.14 * w, -0.07 * w],
      neck: [-0.22, 0, 0], head: [-0.3 + 0.1 * c, 0.2 * wave(t, 1, 0.2), -0.06 * w],
      aL: [0.62, -0.74 + 0.1 * w, -0.22 + 0.08 * c], fL: [0.4, -0.9 + 0.06 * w2, -0.14 + 0.1 * c],
      aR: [0.66, -0.7 - 0.1 * w, -0.24 - 0.08 * c], fR: [0.46, -0.87 - 0.06 * w2, -0.1 - 0.1 * c],
      tL: [0.46, -0.85, 0.24 + 0.36 * c], sL: [0.17, -0.5 - 0.18 * w2, -0.83 + 0.24 * w], tR: [0.4, -0.9, -0.08 - 0.34 * c], sR: [0.14, -0.82 + 0.26 * w, -0.55 - 0.26 * c],
      pL: 0.65 + 0.2 * w2, pR: 0.85 - 0.2 * w2, gL: 0.18 + 0.12 * w2, gR: 0.24 - 0.12 * w2, oL: 1, oR: 1,
    });
  });
  // lying back on the air, looking at the sky, hands behind the head
  loop('fall_back', 2.6, free(AIR({ hips: [-1.15, 0.1, 0], spine: [0.1, 0, 0], chest: [0.08, 0.08, 0], neck: [0.3, 0, 0], head: [0.25, -0.2, 0], aL: [0.6, -0.76, -0.24], fL: [0.4, -0.9, -0.14], aR: [0.66, -0.72, -0.2], fR: [0.44, -0.89, -0.1], tL: [0.14, -0.55, 0.82], sL: [-0.05, -0.99, -0.1], tR: [0.2, -0.95, 0.24], sR: [0.06, -0.93, -0.36], pL: 0.6, pR: 0.9, gL: 0.5, gR: 0.5 }), 0.7));
  // dropping feet first, arms up and out, legs treading air
  loop('fall_feet', 1.5, (t) => {
    const w = wave(t), c = wave(t, 1, 0.25);
    return AIR({
      hips: [-0.04, 0.12 * w, 0.06 * c], chest: [-0.12, -0.14 * w, 0], head: [0.42 + 0.06 * c, 0.2 * w, 0],
      aL: [0.72, -0.68 + 0.1 * w, -0.12 * c - 0.12], fL: [0.55, -0.83, -0.08 + 0.1 * c], aR: [0.72, -0.68 - 0.1 * w, 0.12 * c - 0.12], fR: [0.55, -0.83, -0.08 - 0.1 * c],
      tL: [0.14, -0.86 + 0.14 * w, 0.42 + 0.34 * w], sL: [0.03, -0.9, -0.45], tR: [0.14, -0.86 - 0.14 * w, 0.42 - 0.34 * w], sR: [0.03, -0.9, -0.45],
      pL: 0.5, pR: 0.5, gL: 0.1, gR: 0.14, oL: 1.1, oR: 1.1,
    });
  });
  // a lazy tumble, limbs loose
  loop('fall_roll', 2.8, (t) => ({ ...alive({ ...openShape, spine: [0.22, 0, 0], chest: [0.1, 0, 0], tL: [0.2, -0.3, 0.93], sL: [0.02, -0.92, -0.39], tR: [0.14, -0.9, -0.42], sR: [0.02, -0.14, -0.99], aL: [0.66, -0.72, -0.2], fL: [0.3, -0.5, 0.81], aR: [0.92, 0.1, -0.38], fR: [0.7, 0.6, -0.38] }, 1.4)(t), hips: [TAU * t + 0.4, 0.2 * wave(t), 0.25 * wave(t, 1, 0.25)] }), { stiffness: 0.9 });
  // the ground is coming: feet under, arms wide
  loop('brace', 1, alive(AIR({ hips: [0.1, 0, 0], spine: [0.14, 0, 0], head: [0.38, 0, 0], aL: [0.8, -0.6, 0.05], fL: [0.66, -0.72, 0.2], aR: [0.82, -0.56, -0.08], fR: [0.68, -0.7, 0.14], tL: [0.2, -0.72, 0.66], sL: [0.04, -0.93, -0.36], tR: [0.2, -0.86, 0.46], sR: [0.04, -0.86, -0.5], pL: 0.2, pR: 0.35, oL: 1, oR: 1 }), 0.6));
  loop('dive', 1, (t) => {
    const w = wave(t), c = wave(t, 1, 0.25), q = wave(t, 4);
    return { ...arrowShape, hips: [2.72, 0, 0], roll: 0.09 * w, chest: [-0.1, 0.04 * w, 0], head: [-0.72, 0.05 * c, 0], aL: [0.34 + 0.03 * q, -0.94, -0.16], aR: [0.34 - 0.03 * q, -0.94, -0.16], tL: [0.05, -1, -0.04 + 0.06 * w], tR: [0.06, -0.99, 0.12 - 0.06 * w] };
  });
  // corkscrewing straight down
  loop('dive_spin', 1.1, (t) => ({ ...wrapShape, aL: [0.26, -0.96, -0.12], fL: [0.08, -0.99, -0.04], aR: [0.3, -0.95, -0.1], fR: [0.1, -0.99, -0.02], gL: 0.3, gR: 0.3, hips: [2.74, 0, 0.05 * wave(t)], roll: TAU * t, head: [-0.6, 0, 0] }), { stiffness: 0 });
  // head first and arched, the arms swept back and a little out, like swept wings
  loop('dive_reach', 1.2, alive(AIR({ hips: [2.45, 0, 0], spine: [-0.12, 0, 0], chest: [-0.14, 0, 0], neck: [-0.5, 0, 0], head: [-0.6, 0, 0], aL: [0.56, -0.8, -0.22], fL: [0.46, -0.87, -0.18], aR: [0.58, -0.78, -0.24], fR: [0.48, -0.86, -0.18], tL: [0.06, -1, -0.05], sL: [0.02, -0.96, -0.28], tR: [0.08, -0.98, 0.18], sR: [0.02, -0.8, -0.6], pL: 1.15, pR: 1.15, gL: 0.08, gR: 0.08 }), 0.5));
  // between lines, carried up by the last swing: three ways to hang in the air
  loop('air_a', 2, free(AIR({ hips: [0.16, -0.2, 0.08], spine: [-0.06, 0, 0], chest: [-0.12, -0.1, 0], head: [0.05, 0.25, 0], aL: [0.75, 0.6, 0.25], fL: [0.4, 0.9, 0.2], aR: [0.9, -0.3, -0.3], fR: [0.8, -0.1, 0.3], tL: [0.2, -0.3, 0.93], sL: [0.02, -0.98, -0.15], tR: [0.1, -0.95, -0.3], sR: [0.02, -0.35, -0.94], pL: 0.6, pR: 1, gL: 0.12, gR: 0.25, oL: 0.9, oR: 0.9 })));
  loop('air_b', 2.2, free(AIR({ hips: [-0.34, 0.45, -0.18], spine: [-0.08, -0.1, 0], chest: [-0.1, -0.2, 0.06], head: [0.25, -0.3, 0.08], aL: [0.95, 0.1, -0.3], fL: [0.85, 0.5, -0.1], aR: [0.55, 0.8, 0.2], fR: [0.2, 0.96, 0.18], tL: [0.3, -0.6, 0.74], sL: [-0.12, -0.9, -0.4], tR: [0.14, -0.55, 0.82], sR: [0.02, -0.99, -0.12], pL: 0.8, pR: 0.8, oL: 1, oR: 0.7 }), 0.8));
  loop('air_c', 1.8, free(AIR({ hips: [0.62, 0.1, -0.1], spine: [-0.18, 0, 0], chest: [-0.22, 0.14, 0], neck: [-0.1, 0, 0], head: [-0.35, -0.1, 0], aL: [0.85, -0.45, -0.3], fL: [0.8, -0.2, -0.56], aR: [0.8, -0.5, -0.34], fR: [0.75, -0.25, -0.6], tL: [0.12, -0.96, 0.25], sL: [0.03, -0.45, -0.89], tR: [0.12, -0.9, -0.42], sR: [0.03, -0.55, -0.83], pL: 1.05, pR: 1.05, gL: 0.1, gR: 0.1, oL: 1.1, oR: 1.1 })));

  // ---------------------------------------------------------------- the line: hanging styles
  const sway = (name: string, d: number, base: Pose, amount = 1) => loop(name, d, alive(base, amount));
  // the plain hang: lead knee up, the free arm trailing
  sway('swing', 2.2, H({ hips: [0.04, 0.14, -0.07], spine: [-0.08, -0.04, 0.03], chest: [-0.1, -0.18, 0.07], neck: [0.05, 0.05, 0], head: [0.08, 0.12, 0], aL: [0.78, -0.5, -0.38], fL: [0.55, -0.55, 0.14], tL: [0.15, -0.6, 0.79], sL: [0.02, -0.86, -0.5], tR: [0.07, -0.99, -0.11], sR: [0.02, -0.66, -0.75], pL: 0.7, pR: 0.95, gL: 0.28, oL: 0.6 }), 0.8);
  // bottom of the arc: seat first, both legs whipping forward
  sway('swing_low', 1.2, H({ hips: [-0.42, 0.14, -0.05], spine: [0.16, 0, 0], chest: [0.12, -0.15, 0.05], head: [0.22, 0.1, 0], aL: [0.62, -0.42, -0.66], fL: [0.45, -0.68, -0.45], tL: [0.09, -0.72, 0.69], sL: [0.02, -0.82, 0.57], tR: [0.11, -0.92, 0.38], sR: [0.02, -0.88, -0.47], pL: 1.05, pR: 0.9, gL: 0.2, oL: 0.8 }), 0.6);
  // upswing: chest to the sky, legs trailing
  const rise = H({ hips: [0.36, 0.08, -0.1], spine: [-0.26, 0, 0], chest: [-0.3, -0.22, 0.09], neck: [-0.08, 0, 0], head: [-0.08, 0.22, 0], aL: [0.96, -0.08, -0.3], fL: [0.93, 0.1, 0.08], tL: [0.13, -0.86, -0.52], sL: [0.03, -0.3, -0.95], tR: [0.09, -1, -0.02], sR: [0.03, -0.64, -0.77], pL: 1.05, pR: 0.9, gL: 0.1, oL: 1 });
  sway('swing_rise', 1.2, rise, 0.7);
  // compact and fast: knees to the chest
  sway('line_tuck_down', 1.4, H({ hips: [0.3, 0.2, -0.05], spine: [0.2, 0, 0], chest: [0.14, -0.2, 0], head: [-0.2, 0.15, 0], aL: [0.5, -0.6, 0.6], fL: [-0.2, -0.3, 0.93], tL: [0.16, -0.15, 0.98], sL: [0.02, -0.95, -0.3], tR: [0.14, -0.4, 0.91], sR: [0.02, -0.82, -0.57], pL: 0.6, pR: 0.8, gL: 0.9 }), 0.5);
  sway('line_tuck', 1.2, H({ hips: [-0.34, 0.2, -0.05], spine: [0.34, 0, 0], chest: [0.22, -0.2, 0], head: [0.1, 0.1, 0], aL: [0.6, -0.3, 0.72], fL: [0.1, 0.1, 0.99], tL: [0.18, 0.12, 0.98], sL: [0.02, -0.9, -0.44], tR: [0.13, -0.1, 0.99], sR: [0.02, -0.96, -0.28], pL: 0.5, pR: 0.6, gL: 0.8 }), 0.4);
  // a straight lance, legs together, then pike through the bottom and arch off the top
  sway('line_lance', 1.4, H({ hips: [0.7, -0.1, -0.06], spine: [-0.1, 0, 0], chest: [-0.12, -0.1, 0.04], head: [-0.5, 0.05, 0], aL: [0.4, -0.9, -0.2], fL: [0.2, -0.98, -0.02], tL: [0.04, -1, -0.04], sL: [0.01, -0.99, -0.14], tR: [0.04, -1, -0.02], sR: [0.01, -0.97, -0.22], pL: 1.15, pR: 1.15, gL: 0.08 }), 0.35);
  sway('line_pike', 1.2, H({ hips: [-0.65, 0.05, 0], spine: [0.3, 0, 0], chest: [0.2, -0.1, 0], head: [0.3, 0, 0], aL: [0.45, -0.3, 0.84], fL: [0.2, -0.2, 0.96], tL: [0.06, -0.3, 0.95], sL: [0.01, -0.28, 0.96], tR: [0.07, -0.36, 0.93], sR: [0.02, -0.34, 0.94], pL: 1.1, pR: 1.1, gL: 0.3 }), 0.35);
  sway('line_arch', 1.3, H({ hips: [0.5, -0.05, -0.08], spine: [-0.3, 0, 0], chest: [-0.34, -0.14, 0.06], neck: [-0.2, 0, 0], head: [-0.34, 0.1, 0], aL: [0.9, 0.3, -0.32], fL: [0.76, 0.62, -0.16], tL: [0.09, -0.92, -0.38], sL: [0.02, -0.42, -0.9], tR: [0.1, -0.88, -0.46], sR: [0.03, -0.3, -0.95], pL: 1.1, pR: 1.1, gL: 0.06, oL: 1.1 }), 0.5);
  // both hands on the line
  const TWO = (o: Pose): Pose => H({ aL: [0.1, 1, 0.12], fL: [-0.1, 0.99, 0.1], gL: 1.35, chest: [-0.06, 0, 0], ...o });
  const both = (name: string, d: number, o: Pose, amount = 1) => loop(name, d, (t) => {
    const p = alive(TWO(o), amount)(t);
    return { ...p, aL: TWO(o).aL, fL: TWO(o).fL };
  });
  both('line_two', 2, { hips: [0.1, 0.1, 0], head: [0.06, 0.14, 0], tL: [0.12, -0.9, 0.42], sL: [0.02, -0.8, -0.6], tR: [0.1, -0.98, 0.18], sR: [0.02, -0.66, -0.75], pL: 0.8, pR: 0.9 });
  both('line_two_low', 1.3, { hips: [-0.5, 0, 0], spine: [0.24, 0, 0], head: [0.24, 0, 0], tL: [0.24, -0.45, 0.86], sL: [0.04, -0.6, 0.8], tR: [0.24, -0.55, 0.8], sR: [0.04, -0.7, 0.71], pL: 1, pR: 1 }, 0.6);
  both('line_two_rise', 1.3, { hips: [0.3, -0.1, 0], spine: [-0.2, 0, 0], chest: [-0.3, 0, 0], head: [-0.3, -0.1, 0], tL: [0.2, -0.9, -0.38], sL: [0.02, -0.34, -0.94], tR: [0.18, -0.96, -0.22], sR: [0.02, -0.5, -0.86], pL: 1.1, pR: 1.1 }, 0.8);
  // running on the air
  loop('line_stride', 1.3, (t) => {
    const w = wave(t), c = wave(t, 1, 0.25);
    return H({
      hips: [0.08, 0.12 * w, -0.04], spine: [0, -0.05 * w, 0], chest: [-0.08, -0.2 * w, 0.05], head: [0.05, 0.12 * w, 0],
      aL: [0.55, -0.7, -0.6 * w], fL: [0.2, -0.45, 0.6 - 0.45 * w], tL: [0.1, -0.7 - 0.1 * w, 0.62 * w + 0.1], sL: [0.02, -0.7, -0.66 - 0.2 * c], tR: [0.1, -0.7 + 0.1 * w, -0.62 * w + 0.1], sR: [0.02, -0.7, -0.66 + 0.2 * c],
      pL: 0.7, pR: 0.7, gL: 0.8,
    });
  });
  sway('line_stride_low', 1.2, H({ hips: [-0.3, -0.16, 0], spine: [0.08, 0, 0], chest: [0.04, -0.24, 0], head: [0.12, 0.22, 0], aL: [0.8, -0.3, -0.5], fL: [0.65, -0.1, 0.2], tL: [0.1, -0.35, 0.94], sL: [0.02, -0.7, 0.71], tR: [0.14, -0.96, -0.26], sR: [0.02, -0.3, -0.95], pL: 1, pR: 1.1, gL: 0.2, oL: 0.9 }), 0.6);
  sway('line_split', 1.4, H({ ...splitShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, hips: [0.1, 0.12, -0.08] }), 0.6);
  // at ease: one leg hooked, the free hand loose behind the head
  sway('line_dangle', 2.8, H({ hips: [0.05, -0.3, -0.12], spine: [-0.05, 0, 0.06], chest: [-0.06, -0.14, 0.08], head: [0.12, 0.36, -0.08], aL: [0.85, 0.5, -0.1], fL: [-0.65, 0.7, -0.25], tL: [0.42, -0.6, 0.68], sL: [-0.75, -0.6, -0.28], tR: [0.06, -1, -0.04], sR: [0.01, -0.95, -0.3], pL: 0.6, pR: 0.9, gL: 0.5 }), 0.8);
  sway('line_sit', 1.8, H({ hips: [-0.6, -0.1, 0], spine: [0.1, 0, 0], chest: [0.08, -0.2, 0.05], head: [0.34, 0.2, 0], aL: [0.9, -0.2, -0.35], fL: [0.8, 0.45, -0.1], tL: [0.2, -0.35, 0.91], sL: [0.02, -0.95, 0.3], tR: [0.34, -0.55, 0.76], sR: [-0.3, -0.92, -0.25], pL: 0.8, pR: 0.8, gL: 0.15, oL: 1 }), 0.6);
  sway('line_star', 1.6, H({ ...starShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, aL: [0.9, 0.3, -0.1], fL: [0.8, 0.58, 0], hips: [0.2, 0.3, -0.1] }), 0.6);
  // upside down against the line at the top of the arc
  sway('line_invert', 1.6, H({ hips: [-2.5, 0.2, 0], spine: [0.1, 0, 0], chest: [0.06, 0, 0], head: [-0.35, 0, 0], aL: [0.8, -0.55, -0.2], fL: [0.75, -0.65, 0.1], tL: [0.12, -0.98, -0.16], sL: [0.02, -0.96, -0.28], tR: [0.14, -0.55, 0.82], sR: [0.02, -0.94, -0.34], pL: 1.1, pR: 1.1, gL: 0.12, oL: 1 }), 0.4);
  // leaning into a turn, looking where it goes
  const carve = (s: 1 | -1) => H({ hips: [0.02, s * 0.3, -s * 0.3], spine: [-0.05, s * 0.16, -s * 0.14], chest: [-0.08, s * 0.24, -s * 0.12], neck: [0, s * 0.2, 0], head: [0.04, s * 0.42, s * 0.14], aL: s > 0 ? [0.96, 0.05, -0.25] : [0.35, -0.55, 0.76], fL: s > 0 ? [0.85, 0.45, -0.1] : [-0.45, -0.1, 0.89], tL: s > 0 ? [0.42, -0.76, 0.5] : [-0.02, -0.98, -0.18], sL: [0.02, -0.82, -0.57], tR: s > 0 ? [-0.1, -0.98, -0.16] : [0.36, -0.8, 0.48], sR: [0.02, -0.8, -0.6], pL: 0.9, pR: 0.9, gL: 0.14, oL: 1 });
  sway('line_carve_l', 1.4, carve(1), 0.5);
  sway('line_carve_r', 1.4, carve(-1), 0.5);
  // a wall close by: feet turned out to it, ready to kick away
  sway('line_wall', 1.2, H({ hips: [-0.25, 0.1, 0], spine: [0.14, 0, 0], head: [0.1, 0.45, 0], aL: [0.9, 0.3, 0.1], fL: [0.7, 0.66, 0.26], tL: [0.55, -0.45, 0.7], sL: [0.3, -0.92, 0.25], tR: [0.2, -0.62, 0.76], sR: [0.06, -0.95, -0.3], pL: 0.1, pR: 0.3, gL: 0.2, oL: 1 }), 0.6);
  // skimming the street: everything pulled up out of the way
  sway('line_skim', 1, H({ hips: [-0.15, 0.18, -0.06], spine: [0.3, 0, 0], chest: [0.16, -0.18, 0], head: [-0.05, 0.1, 0], aL: [0.9, -0.15, -0.4], fL: [0.8, 0.3, -0.2], tL: [0.2, 0.05, 0.98], sL: [0.02, -0.8, -0.6], tR: [0.14, -0.3, 0.95], sR: [0.02, -0.45, -0.89], pL: 0.7, pR: 0.9, gL: 0.2, oL: 0.8 }), 0.5);

  // two more shapes of a full swing: just caught, the body still trailing behind
  // the hand; and at the foot of the arc, drawn out long from fist to toes
  sway('hang_catch', 1.6, H({ hips: [0.42, -0.14, 0.04], spine: [-0.16, 0, 0], chest: [-0.18, -0.12, 0], neck: [-0.05, 0, 0], head: [-0.16, 0.08, 0], aL: [0.7, 0.3, -0.65], fL: [0.45, 0.55, -0.7], tL: [0.12, -0.9, -0.42], sL: [0.02, -0.55, -0.84], tR: [0.09, -0.97, -0.22], sR: [0.02, -0.72, -0.69], pL: 1, pR: 1.05, gL: 0.1, oL: 0.9 }), 0.4);
  sway('hang_long', 1.5, H({ hips: [0.24, 0.06, -0.06], spine: [-0.2, 0, 0], chest: [-0.2, -0.16, 0.05], neck: [-0.12, 0, 0], head: [-0.2, 0.1, 0], aL: [0.62, -0.68, -0.4], fL: [0.5, -0.82, -0.28], tL: [0.05, -0.97, -0.24], sL: [0.01, -0.88, -0.47], tR: [0.07, -0.99, -0.12], sR: [0.02, -0.96, -0.28], pL: 1.15, pR: 1.15, gL: 0.18, oL: 0.6 }), 0.3);


  // ---------------------------------------------------------------- arriving on a wall
  // caught on all fours: folds into the wall, then pushes out to arm's length
  keys('wall_land', 0.42, [
    [0, AIR({ hips: [-0.5, 0, 0], spine: [0.1, 0, 0], head: [0.1, 0, 0], tL: [0.3, -0.2, 0.93], sL: [0.04, -0.9, 0.42], tR: [0.3, -0.34, 0.89], sR: [0.04, -0.93, 0.36], aL: [0.7, 0.15, 0.7], fL: [0.4, 0.5, 0.76], aR: [0.7, 0.05, 0.7], fR: [0.4, 0.4, 0.82], pL: -0.2, pR: -0.2, gL: 0.05, gR: 0.05, oL: 1.2, oR: 1.2 })],
    [0.4, P({ root: [0, -0.69, -0.04], kneeOut: [0.85, -0.55, 0.25], flat: 1, hips: [1.4, 0.08, 0], spine: [0.1, 0, 0], head: [-0.8, 0, 0], neck: [-0.2, 0, 0], hL: [0.3, 0.075, 0.62], hR: [0.32, 0.075, 0.5], kL: [0.22, 0.165, -0.6], kR: [0.18, 0.165, -0.72], gL: 0.05, gR: 0.05, oL: 1.2, oR: 1.2, pL: 0.8, pR: 0.8, yL: 0.4, yR: 0.4 })],
    [1, P({ root: [0, -0.73, -0.02], kneeOut: [0.85, -0.55, 0.25], flat: 1, hips: [1.54, 0, 0], spine: [-0.07, 0, 0], chest: [-0.07, 0, 0], neck: [-0.3, 0, 0], head: [-0.85, 0, 0], hL: [0.2, 0.075, 0.95], hR: [0.29, 0.075, 0.6], kL: [0.24, 0.165, -0.66], kR: [0.14, 0.165, -0.87], gL: 0.08, gR: 0.08, oL: 0.9, oR: 0.9, pL: 0.85, pR: 0.85, yL: 0.3, yR: 0.3 })],
  ], { stiffness: 1.5 });

  // ---------------------------------------------------------------- the dive
  const diving: Pose = { ...arrowShape, hips: [2.72, 0, 0], chest: [-0.1, 0, 0], head: [-0.72, 0, 0], aL: [0.34, -0.94, -0.16], aR: [0.34, -0.94, -0.16] };
  // tips over: chest open to the air, then arms sweep back and the body spears down
  keys('dive_in', 0.55, [
    [0, AIR({ hips: [0.4, 0, 0], spine: [-0.1, 0, 0], head: [-0.2, 0, 0], aL: [0.6, -0.8, -0.05], fL: [0.45, -0.89, 0.02], aR: [0.62, -0.78, -0.1], fR: [0.47, -0.88, -0.02], tL: [0.15, -0.8, 0.58], sL: [0.02, -0.8, -0.6], tR: [0.15, -0.95, 0.25], sR: [0.02, -0.7, -0.7] })],
    [0.45, AIR({ hips: [1.6, 0.25, 0], spine: [-0.3, 0, 0], chest: [-0.3, 0, 0], head: [-0.5, 0, 0], aL: [0.68, -0.69, -0.24], fL: [0.55, -0.81, -0.18], aR: [0.68, -0.69, -0.24], fR: [0.55, -0.81, -0.18], tL: [0.08, -0.98, -0.18], sL: [0.02, -0.7, -0.71], tR: [0.08, -0.99, -0.08], sR: [0.02, -0.85, -0.52], pL: 1.1, pR: 1.1, oL: 1, oR: 1 })],
    [1, diving],
  ], { stiffness: 1.3 });
  // pulls out: tucks to swing the feet under, then opens to meet the ground
  keys('dive_out', 0.5, [
    [0, diving],
    [0.45, { ...tuckShape, hips: [1.2, 0, 0], aL: [0.42, -0.86, -0.28], fL: [0.2, -0.95, -0.22], aR: [0.44, -0.85, -0.28], fR: [0.22, -0.95, -0.22], gL: 0.3, gR: 0.3 }],
    [1, AIR({ hips: [0.05, 0, 0], spine: [0.1, 0, 0], head: [0.3, 0, 0], aL: [0.82, -0.57, 0.02], fL: [0.68, -0.72, 0.16], aR: [0.84, -0.54, -0.1], fR: [0.7, -0.7, 0.1], tL: [0.2, -0.72, 0.66], sL: [0.04, -0.93, -0.36], tR: [0.2, -0.86, 0.46], sR: [0.04, -0.86, -0.5], oL: 1, oR: 1 })],
  ], { stiffness: 1.4 });

  // ---------------------------------------------------------------- the line: more shapes
  // standing out sideways from the line like a flag, legs together
  sway('line_flag', 1.5, H({ hips: [0.1, 0.1, -0.95], spine: [0, 0, -0.14], chest: [-0.06, -0.1, -0.12], head: [0.1, 0.2, 0.4], aL: [0.9, -0.3, -0.2], fL: [0.85, -0.45, 0.1], tL: [0.06, -1, -0.02], sL: [0.02, -0.98, -0.18], tR: [0.02, -1, 0.04], sR: [0.01, -0.99, -0.12], pL: 1.15, pR: 1.15, gL: 0.1, oL: 1 }), 0.4);
  // lying right back, one leg long ahead, the other folded
  sway('line_layback', 1.6, H({ hips: [-1.0, 0.12, 0], spine: [-0.2, 0, 0], chest: [-0.2, -0.16, 0], neck: [0.2, 0, 0], head: [0.3, 0.2, 0], aL: [0.8, -0.2, -0.55], fL: [0.75, 0.2, -0.4], tL: [0.08, -0.55, 0.83], sL: [0.02, -0.6, 0.8], tR: [0.2, -0.35, 0.91], sR: [-0.1, -0.99, -0.1], pL: 1.1, pR: 0.8, gL: 0.12, oL: 1 }), 0.5);
  // kicking out ahead
  sway('line_kick', 1.3, H({ hips: [-0.2, -0.2, 0], spine: [0.1, 0, 0], chest: [0.05, -0.2, 0], head: [0.1, 0.2, 0], aL: [0.85, -0.15, -0.5], fL: [0.7, 0.3, -0.1], tL: [0.08, -0.1, 0.99], sL: [0.02, -0.1, 0.99], tR: [0.14, -0.93, -0.34], sR: [0.02, -0.4, -0.92], pL: 0.7, pR: 1.1, gL: 0.2, oL: 0.9 }), 0.45);
  // legs wound about each other, climber style
  sway('line_wrap', 2.4, H({ hips: [0.05, -0.2, 0], spine: [0.12, 0, 0], chest: [0.08, -0.12, 0], head: [-0.1, 0.25, 0], aL: [0.45, -0.3, 0.84], fL: [-0.4, 0.5, 0.77], tL: [-0.12, -0.55, 0.83], sL: [-0.4, -0.85, -0.34], tR: [-0.06, -0.8, 0.6], sR: [-0.5, -0.66, -0.56], pL: 0.9, pR: 1, gL: 1.2 }), 0.35);
  // riding it like a board: low, side on, arms out
  sway('line_surf', 1.5, H({ hips: [0.05, 0.9, 0], spine: [0.2, -0.2, 0], chest: [0.1, -0.35, 0], head: [-0.05, -0.55, 0], aL: [0.97, 0.05, 0.2], fL: [0.9, 0.3, 0.3], tL: [0.45, -0.45, 0.77], sL: [0.04, -0.98, -0.2], tR: [0.4, -0.66, 0.64], sR: [0.1, -0.8, -0.6], pL: 0.2, pR: 0.6, gL: 0.1, oL: 1.1 }), 0.5);
  // a tight ball under the fist
  sway('line_curl', 1.8, H({ hips: [-0.5, 0.1, 0], spine: [0.6, 0, 0], chest: [0.4, -0.1, 0], head: [0.25, 0, 0], aL: [0.3, -0.5, 0.81], fL: [-0.6, -0.2, 0.77], tL: [0.2, 0.5, 0.84], sL: [0, -0.9, -0.44], tR: [0.18, 0.36, 0.92], sR: [0, -0.95, -0.3], pL: 0.6, pR: 0.7, gL: 1 }), 0.3);
  // hurdling: one leg straight ahead, the other folded out behind
  sway('line_hurdle', 1.4, H({ hips: [0.15, 0.1, 0], spine: [0.16, 0, 0], chest: [0.1, -0.18, 0], head: [-0.15, 0.1, 0], aL: [0.6, -0.1, 0.79], fL: [0.2, 0.2, 0.96], tL: [0.08, -0.12, 0.99], sL: [0.02, -0.2, 0.98], tR: [0.62, -0.5, -0.6], sR: [0.3, -0.2, -0.93], pL: 0.9, pR: 1.1, gL: 0.15, oL: 0.9 }), 0.4);
  // head down, legs thrown wide
  sway('line_invert_split', 1.8, H({ hips: [-2.6, -0.15, 0], spine: [0.05, 0, 0], head: [-0.4, 0, 0], aL: [0.95, -0.2, -0.2], fL: [0.9, -0.35, 0.1], tL: [0.66, -0.75, 0], sL: [0.55, -0.83, -0.1], tR: [0.66, -0.74, -0.1], sR: [0.55, -0.82, -0.16], pL: 1.1, pR: 1.1, gL: 0.1, oL: 1.1 }), 0.4);
  // legs out level and together: held by strength
  sway('line_lsit', 1.6, H({ hips: [-0.25, 0, 0], spine: [0.22, 0, 0], chest: [0.1, -0.1, 0], head: [-0.05, 0.1, 0], aL: [0.5, -0.86, 0.1], fL: [0.3, -0.95, 0.1], tL: [0.06, -0.05, 1], sL: [0.01, -0.05, 1], tR: [0.07, -0.08, 0.99], sR: [0.02, -0.06, 1], pL: 1.15, pR: 1.15, gL: 0.3 }), 0.25);
  // pedalling on nothing
  loop('line_pedal', 0.9, (t) => {
    const w = wave(t), c = wave(t, 1, 0.25);
    return H({ hips: [-0.1, 0.1 * w, 0], chest: [-0.05, -0.15 * w, 0], head: [0.05, 0.1 * w, 0], aL: [0.75, -0.55, -0.3 - 0.2 * c], fL: [0.6, -0.4, 0.5], tL: [0.1, -0.55 + 0.35 * w, 0.75], sL: [0.02, -0.9 - 0.1 * c, -0.3 + 0.5 * c], tR: [0.1, -0.55 - 0.35 * w, 0.75], sR: [0.02, -0.9 + 0.1 * c, -0.3 - 0.5 * c], pL: 0.6, pR: 0.6, gL: 0.4 });
  });
  // arched like a swan, the free arm swept wide
  sway('line_swan', 1.7, H({ hips: [0.85, 0.15, 0.1], spine: [-0.34, 0, 0], chest: [-0.34, -0.1, 0], neck: [-0.2, 0, 0], head: [-0.45, 0.1, 0], aL: [0.99, 0.1, -0.1], fL: [0.95, 0.25, 0.15], tL: [0.07, -0.97, -0.23], sL: [0.02, -0.88, -0.47], tR: [0.1, -0.9, -0.42], sR: [0.02, -0.55, -0.84], pL: 1.15, pR: 1.15, gL: 0.06, oL: 1.1 }), 0.4);
  // corkscrewing slowly under the fist
  loop('line_twirl', 1.8, (t) => ({ ...H({ ...wrapShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, hips: [0.1, 0, 0], aL: [0.9, 0.1, -0.4], fL: [0.8, 0.4, -0.3] }), roll: TAU * t }), { stiffness: 0 });
  // ---- catching the line
  keys('catch_a', 0.34, [
    [0, H({ hips: [0.5, -0.2, 0], spine: [-0.2, 0, 0], head: [-0.2, 0, 0], aL: [0.5, 0.8, 0.3], fL: [0.2, 0.96, 0.2], tL: [0.1, -0.95, -0.3], sL: [0.02, -0.7, -0.71], tR: [0.1, -0.9, -0.42], sR: [0.02, -0.6, -0.8], pL: 1, pR: 1 })],
    [0.45, H({ hips: [-0.3, 0.2, -0.08], spine: [0.2, 0, 0], head: [0.2, 0.1, 0], aL: [0.9, -0.2, -0.4], fL: [0.7, -0.4, 0.1], tL: [0.14, -0.5, 0.86], sL: [0.02, -0.9, -0.44], tR: [0.1, -0.85, 0.52], sR: [0.02, -0.98, -0.2], pL: 0.7, pR: 0.8 })],
    [1, H({ hips: [0.04, 0.14, -0.07], chest: [-0.1, -0.18, 0.07], head: [0.08, 0.12, 0], aL: [0.78, -0.5, -0.38], fL: [0.55, -0.55, 0.14], tL: [0.15, -0.6, 0.79], sL: [0.02, -0.86, -0.5], tR: [0.07, -0.99, -0.11], sR: [0.02, -0.66, -0.75], pL: 0.7, pR: 0.95 })],
  ], { stiffness: 1.2 });
  keys('catch_b', 0.36, [
    [0, H({ hips: [0.2, 0.4, 0.1], chest: [0, 0.3, 0], head: [0, -0.3, 0], aL: [0.6, 0.4, 0.7], fL: [0.2, 0.7, 0.68], tL: [0.18, -0.2, 0.96], sL: [0.02, -0.9, -0.44], tR: [0.18, -0.3, 0.95], sR: [0.02, -0.85, -0.52] })],
    [0.5, H({ hips: [-0.12, -0.25, -0.1], chest: [-0.1, -0.3, 0.05], head: [0.05, 0.3, 0], aL: [0.95, 0, -0.3], fL: [0.85, -0.2, 0.3], tL: [0.3, -0.8, 0.52], sL: [0.02, -0.98, -0.18], tR: [0.14, -0.98, -0.14], sR: [0.02, -0.55, -0.83] })],
    [1, H({ hips: [0.04, 0.14, -0.07], chest: [-0.1, -0.18, 0.07], head: [0.08, 0.12, 0], aL: [0.78, -0.5, -0.38], fL: [0.55, -0.55, 0.14], tL: [0.15, -0.6, 0.79], sL: [0.02, -0.86, -0.5], tR: [0.07, -0.99, -0.11], sR: [0.02, -0.66, -0.75], pL: 0.7, pR: 0.95 })],
  ], { stiffness: 1.2 });
  // the free arm flung across the chest as the line goes out, legs scissoring through
  keys('catch_c', 0.36, [
    [0, H({ hips: [0.3, -0.5, -0.1], chest: [0.05, -0.4, 0], head: [-0.1, 0.45, 0], aL: [-0.35, -0.1, 0.93], fL: [-0.9, 0.1, 0.42], tL: [0.1, -0.5, 0.86], sL: [0.02, -0.75, -0.66], tR: [0.1, -0.9, -0.42], sR: [0.02, -0.8, -0.6] })],
    [0.5, H({ hips: [-0.2, 0.3, 0.06], spine: [0.1, 0.1, 0], chest: [0, 0.3, 0], head: [0.1, -0.15, 0], aL: [0.95, 0.2, -0.24], fL: [0.8, 0.55, -0.22], tL: [0.12, -0.96, -0.26], sL: [0.02, -0.7, -0.71], tR: [0.14, -0.45, 0.88], sR: [0.02, -0.96, -0.28], oL: 0.9 })],
    [1, H({ hips: [0.04, 0.14, -0.07], chest: [-0.1, -0.18, 0.07], head: [0.08, 0.12, 0], aL: [0.78, -0.5, -0.38], fL: [0.55, -0.55, 0.14], tL: [0.15, -0.6, 0.79], sL: [0.02, -0.86, -0.5], tR: [0.07, -0.99, -0.11], sR: [0.02, -0.66, -0.75], pL: 0.7, pR: 0.95 })],
  ], { stiffness: 1.2 });
  // thrown from high overhead: the body arches long, then snaps through into a pike
  keys('catch_d', 0.4, [
    [0, H({ hips: [0.1, 0, 0], spine: [-0.34, 0, 0], chest: [-0.3, 0, 0], head: [-0.3, 0, 0], aL: [0.4, 0.75, -0.53], fL: [0.2, 0.6, -0.77], tL: [0.08, -0.88, -0.47], sL: [0.02, -0.5, -0.87], tR: [0.08, -0.88, -0.47], sR: [0.02, -0.5, -0.87], pL: 1.1, pR: 1.1 })],
    [0.55, H({ hips: [-0.35, 0, 0], spine: [0.26, 0, 0], chest: [0.16, 0, 0], head: [0.2, 0, 0], aL: [0.55, -0.45, 0.7], fL: [0.3, -0.2, 0.93], tL: [0.08, -0.35, 0.94], sL: [0.02, -0.55, 0.84], tR: [0.08, -0.42, 0.91], sR: [0.02, -0.62, 0.78], pL: 1, pR: 1 })],
    [1, H({ hips: [0.04, 0.14, -0.07], chest: [-0.1, -0.18, 0.07], head: [0.08, 0.12, 0], aL: [0.78, -0.5, -0.38], fL: [0.55, -0.55, 0.14], tL: [0.15, -0.6, 0.79], sL: [0.02, -0.86, -0.5], tR: [0.07, -0.99, -0.11], sR: [0.02, -0.66, -0.75], pL: 0.7, pR: 0.95 })],
  ], { stiffness: 1.2 });
  const tight: Pose = { ...diving, aL: [0.2, -0.98, -0.06], fL: [0.04, -1, -0.02], aR: [0.2, -0.98, -0.06], fR: [0.04, -1, -0.02], sL: [0, -0.9, -0.44] };
  // (turning in a dive: knees drawn and staggered, never one stiff line)
  const stagger: Pose = { ...tight, spine: [0.22, 0, 0], chest: [0.14, 0, 0], tL: [0.14, -0.62, 0.77], sL: [0, -0.62, -0.78], tR: [0.1, -0.88, -0.46], sR: [0.02, -0.2, -0.98] };
  for (const [name, turns] of [['dive_twist', 1], ['dive_screw', -2]] as const) {
    const ease = curve([[0, 0], [0.18, 0.04], [0.5, 0.5], [0.82, 0.96], [1, 1]]);
    const body = keyed([[0, diving], [0.2, stagger], [0.8, stagger], [1, diving]]);
    clip(name, name === 'dive_twist' ? 0.7 : 1.0, (t) => ({ ...body(t), roll: TAU * turns * ease(t) }), { stiffness: 1.5, lag: 0.5 });
  }
  // the legs wound round one another, or cut apart, the arms still swept back
  const braid: Pose = { ...tight, spine: [0.3, 0, 0], chest: [0.2, 0, 0], tL: [-0.1, -0.72, 0.69], sL: [0.12, -0.7, -0.71], tR: [-0.14, -0.96, -0.24], sR: [0.2, -0.3, -0.93] };
  const cut: Pose = { ...tight, spine: [0.1, 0, 0], tL: [0.3, -0.62, 0.72], sL: [0.04, -0.92, -0.39], tR: [0.3, -0.7, -0.65], sR: [0.04, -0.3, -0.95] };
  for (const [name, d, shape, turns, pitch] of [['dive_coil', 0.9, braid, -1, 0], ['dive_scissor', 0.95, cut, 1, 0], ['dive_tuck', 0.75, stagger, 0, 1]] as const) {
    const ease = curve([[0, 0], [0.18, 0.04], [0.5, 0.5], [0.82, 0.96], [1, 1]]);
    const body = keyed([[0, diving], [0.24, shape], [0.76, shape], [1, diving]]);
    clip(name, d, (t) => {
      const p = body(t);
      if (pitch) p.hips = add(p.hips ?? [0, 0, 0], [TAU * pitch * ease(t), 0, 0]);
      return { ...p, roll: TAU * turns * ease(t) };
    }, { stiffness: 1.5, lag: 0.5 });
  }
  // out of a dive: head first, then the legs swing through underneath
  keys('swing_drop', 0.5, [
    [0, H({ ...arrowShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, hips: [2.2, 0, 0], head: [-0.6, 0, 0] })],
    [0.4, H({ hips: [0.7, 0.3, -0.1], spine: [0.3, 0, 0], head: [-0.2, 0, 0], aL: [0.9, 0.2, 0.3], fL: [0.6, 0.7, 0.35], tL: [0.15, -0.2, 0.97], sL: [0.02, -0.95, -0.3], tR: [0.13, -0.35, 0.94], sR: [0.02, -0.9, -0.44] })],
    [0.72, H({ hips: [-0.5, 0.2, -0.05], spine: [0.1, 0, 0], head: [0.2, 0.1, 0], aL: [0.8, -0.35, -0.5], fL: [0.6, -0.55, -0.2], tL: [0.09, -0.7, 0.71], sL: [0.02, -0.82, 0.57], tR: [0.11, -0.9, 0.42], sR: [0.02, -0.9, -0.42], pL: 1, pR: 0.9 })],
    [1, H({ hips: [-0.3, 0.14, -0.05], spine: [0.12, 0, 0], head: [0.16, 0.1, 0], aL: [0.65, -0.45, -0.6], fL: [0.45, -0.66, -0.4], tL: [0.1, -0.74, 0.66], sL: [0.02, -0.85, 0.5], tR: [0.11, -0.93, 0.35], sR: [0.02, -0.85, -0.52], pL: 1, pR: 0.9 })],
  ], { stiffness: 1.3 });
  // ---- letting go
  const spread = (o: Pose) => AIR({ aL: [0.92, 0.4, -0.06], fL: [0.74, 0.66, 0.14], aR: [0.9, 0.12, -0.42], fR: [0.84, 0.34, -0.16], tL: [0.3, -0.52, 0.8], sL: [0.02, -0.92, -0.38], tR: [0.12, -0.92, -0.37], sR: [0.03, -0.28, -0.96], pL: 0.8, pR: 1.1, gL: 0.05, gR: 0.1, oL: 1.2, oR: 1.2, spine: [-0.18, 0, 0], chest: [-0.2, 0.14, 0], ...o });
  keys('release', 0.48, [[0, rise], [0.5, spread({ hips: [-0.06, 0.26, 0.06] })], [1, spread({ hips: [-0.02, 0.18, 0.04] })]]);
  keys('release_b', 0.55, [
    [0, rise],
    [0.45, spread({ hips: [0.45, -0.3, -0.12], chest: [-0.34, -0.2, 0], head: [-0.3, 0.1, 0], aL: [0.6, -0.2, -0.78], fL: [0.5, 0.1, -0.86], aR: [0.65, -0.1, -0.75], fR: [0.55, 0.2, -0.81], tL: [0.1, -0.7, 0.71], sL: [0, -0.9, -0.44], tR: [0.16, -0.85, -0.5], sR: [0.02, -0.4, -0.92] })],
    [1, spread({ hips: [0.3, -0.15, -0.06], chest: [-0.2, -0.1, 0], aL: [0.82, 0.3, -0.45], fL: [0.66, 0.66, -0.3], aR: [0.85, 0.1, -0.5], fR: [0.75, 0.4, -0.4] })],
  ]);
  keys('release_c', 0.55, [
    [0, rise],
    [0.4, { ...wrapShape, hips: [0, 1.6, 0.15], chest: [0, 0.5, 0], head: [0, -0.4, 0] }],
    [0.75, spread({ hips: [-0.05, -0.3, -0.05], chest: [-0.1, -0.3, 0], head: [0, 0.35, 0] })],
    [1, spread({ hips: [0, -0.15, 0] })],
  ]);

  // ---------------------------------------------------------------- where the buildings are low
  // drawn along on one long line: the body rides it at a slant, the free hand
  // back, the legs never two straight ones side by side
  sway('skim_a', 1.3, H({ hips: [0.12, -0.2, 0.05], spine: [-0.12, 0, 0], chest: [-0.14, -0.2, 0.05], neck: [-0.1, 0, 0], head: [-0.22, 0.15, 0], aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, aL: [0.72, -0.56, -0.42], fL: [0.55, -0.72, -0.4], tL: [0.14, -0.55, 0.82], sL: [0.02, -0.94, -0.34], tR: [0.08, -0.93, -0.36], sR: [0.02, -0.55, -0.84], pL: 0.8, pR: 1.1, gL: 0.12, oL: 0.9 }), 0.45);
  // side on, knees soft, as if riding the air
  sway('skim_b', 1.4, H({ hips: [0.05, 0.75, -0.05], spine: [0.1, -0.15, 0], chest: [0.02, -0.35, 0], neck: [0, -0.2, 0], head: [-0.15, -0.45, 0], aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, aL: [0.95, 0.02, -0.3], fL: [0.85, 0.35, -0.35], tL: [0.36, -0.58, 0.73], sL: [0.06, -0.9, -0.43], tR: [0.28, -0.88, 0.1], sR: [0.08, -0.6, -0.8], pL: 0.5, pR: 0.9, gL: 0.1, oL: 1.1 }), 0.5);
  // a long stride on nothing: one leg leading, the other folded away behind
  sway('skim_c', 1.2, H({ hips: [0.25, 0.1, 0], spine: [-0.06, 0, 0], chest: [-0.08, -0.18, 0], head: [-0.28, 0.1, 0], aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, aL: [0.8, 0.1, -0.6], fL: [0.65, 0.45, -0.6], tL: [0.08, -0.45, 0.89], sL: [0.02, -0.7, 0.71], tR: [0.16, -0.78, -0.6], sR: [0.04, -0.1, -0.99], pL: 1.1, pR: 1.1, gL: 0.15, oL: 1 }), 0.4);
  // a fist on each of two lines, knees drawn up as they stretch
  const slung = H({ hips: [-0.28, 0, 0], spine: [0.14, 0, 0], chest: [0.08, 0, 0], head: [0.05, 0, 0], aL: [0.5, 0.75, 0.43], fL: [0.35, 0.82, 0.45], aR: [0.5, 0.75, 0.43], fR: [0.35, 0.82, 0.45], gL: 1.3, gR: 1.35, tL: [0.18, -0.35, 0.92], sL: [0.03, -0.95, -0.3], tR: [0.14, -0.55, 0.82], sR: [0.02, -0.8, -0.6], pL: 0.9, pR: 1 });
  sway('sling_hold', 1.2, slung, 0.25);
  keys('sling_pull', 0.36, [
    [0, H({ hips: [0.1, 0, 0], chest: [-0.1, 0, 0], aL: [0.55, 0.3, 0.78], fL: [0.4, 0.4, 0.82], aR: [0.55, 0.3, 0.78], fR: [0.4, 0.4, 0.82], tL: [0.12, -0.9, 0.42], sL: [0.02, -0.9, -0.44], tR: [0.12, -0.96, 0.25], sR: [0.02, -0.85, -0.52] })],
    [0.6, slung],
    [1, { ...slung, hips: [-0.5, 0, 0], spine: [0.3, 0, 0], tL: [0.2, -0.1, 0.97], sL: [0.03, -0.98, -0.18], tR: [0.16, -0.3, 0.94], sR: [0.02, -0.92, -0.39] }],
  ], { stiffness: 1.2 });
  // thrown out of it: chest first, arms raked back, the legs opening one after the other
  keys('sling_out', 0.55, [
    [0, slung],
    [0.3, H({ hips: [0.5, 0.15, 0], spine: [-0.28, 0, 0], chest: [-0.3, 0.1, 0], head: [-0.3, 0, 0], aL: [0.55, -0.55, -0.63], fL: [0.4, -0.6, -0.69], aR: [0.66, -0.4, -0.63], fR: [0.55, -0.45, -0.7], tL: [0.1, -0.92, 0.38], sL: [0.02, -0.75, -0.66], tR: [0.1, -0.85, -0.52], sR: [0.02, -0.35, -0.94], pL: 1.1, pR: 1.15, gL: 0.1, gR: 0.1 })],
    [1, H({ hips: [0.2, 0.25, 0.05], spine: [-0.14, 0, 0], chest: [-0.16, 0.16, 0], head: [-0.1, -0.1, 0], aL: [0.86, 0.3, -0.4], fL: [0.7, 0.6, -0.38], aR: [0.8, -0.35, -0.48], fR: [0.7, -0.2, -0.69], tL: [0.22, -0.6, 0.77], sL: [0.02, -0.92, -0.4], tR: [0.1, -0.93, -0.36], sR: [0.03, -0.35, -0.94], pL: 0.9, pR: 1.1, gL: 0.05, gR: 0.1, oL: 1.1, oR: 1.1 })],
  ], { stiffness: 1.3 });
  // off the edge of a roof at a run: a long stride over the drop, then gathered
  keys('roof_leap', 0.55, [
    [0, H({ hips: [0.3, 0, 0], spine: [0.12, 0, 0], head: [-0.2, 0, 0], aL: [0.3, -0.6, 0.74], fL: [0.1, -0.2, 0.97], aR: [0.4, -0.7, -0.59], fR: [0.3, -0.75, -0.59], tL: [0.1, -0.9, -0.42], sL: [0.02, -0.7, -0.71], tR: [0.12, -0.35, 0.93], sR: [0.02, -0.95, -0.3], pL: 1, pR: 0.6 })],
    [0.4, H({ hips: [0.22, -0.2, 0], spine: [-0.1, 0, 0], chest: [-0.12, 0.2, 0], head: [-0.16, 0, 0], aL: [0.75, 0.2, -0.63], fL: [0.6, 0.5, -0.62], aR: [0.5, 0.35, 0.79], fR: [0.25, 0.7, 0.67], tL: [0.14, -0.4, 0.9], sL: [0.02, -0.55, 0.84], tR: [0.12, -0.62, -0.78], sR: [0.03, -0.3, -0.95], pL: 0.8, pR: 1.15, gL: 0.1, gR: 0.1 })],
    [1, H({ hips: [0.06, 0.1, 0], chest: [-0.06, -0.1, 0], aL: [0.9, 0.1, -0.4], fL: [0.75, 0.45, -0.48], aR: [0.7, -0.6, -0.38], fR: [0.5, -0.6, 0.62], tL: [0.16, -0.62, 0.77], sL: [0.02, -0.85, -0.52], tR: [0.08, -0.98, -0.18], sR: [0.02, -0.7, -0.71], pL: 0.8, pR: 1, gL: 0.1, gR: 0.1 })],
  ], { stiffness: 1.2 });

  // ---------------------------------------------------------------- walls
  // the wall is the floor of the model's frame here
  {
    // bent right along the face, long strides behind, the arms reaching up it in
    // turn and drawing down past the ribs
    const legs = gait(GAITS.run, { ...RUN, drop: 0.14, lean: 1.42, twist: 0.1, counter: 0.16, roll: 0.02, width: 0.08, lift: 0.22, fist: 0.15 });
    const way = (a: Vec3, b: Vec3, k: number) => a.map((x, i) => x + (b[i] - x) * k) as Vec3;
    loop('wallrun', GAITS.run.cycle * 0.95, (t) => {
      const arm = (phase: number) => {
        // (1 as the other foot lands: this arm is at full reach)
        const k = smooth(0.5 + 0.55 * cos(TAU * (phase - 0.5)));
        return { upper: way([0.2, -0.97, 0.05], [0.24, 0.78, 0.58], k), fore: way([0.1, -0.92, 0.38], [0.06, 0.94, 0.32], k) };
      };
      const l = arm(t), r = arm(t + 0.5), run = legs(t), [x, y, z] = run.root!;
      // (hips carried low and up the face, so that the legs trail out long behind)
      return { ...run, root: [x, y - 0.09, z + 0.22] as Vec3, aL: l.upper, fL: l.fore, aR: r.upper, fR: r.fore, gL: 0.15, gR: 0.15, oL: 0.8, oR: 0.8 };
    }, { lag: 0.45, stiffness: 1.6 });
  }
  // crawling: drawn out long against the face, belly close, limbs reaching along
  // it; hands laid flat, diagonal pairs moving together
  {
    const limb = (ph: number, x: number, z: number, span: number, y: number, lift: number, duty = 0.62): Vec3 => {
      ph -= Math.floor(ph);
      if (ph < duty) return [x, y, z + span * (0.5 - ph / duty)];
      const u = (ph - duty) / (1 - duty);
      // peeled off, carried forward close over the face and laid down again
      return [x + 0.02 * sin(Math.PI * u), y + lift * sin(Math.PI * u), z - span / 2 + span * smooth(u)];
    };
    const climber: Pose = P({ root: [0, -0.73, -0.02], kneeOut: [0.85, -0.55, 0.25], flat: 1, hips: [1.54, 0, 0], spine: [-0.07, 0, 0], chest: [-0.07, 0, 0], neck: [-0.3, 0, 0], head: [-0.85, 0, 0], gL: 0.08, gR: 0.08, oL: 0.9, oR: 0.9, pL: 0.85, pR: 0.85, yL: 0.3, yR: 0.3 });
    const HAND = 0.075, FOOT = 0.165;
    // the spine snakes from side to side, the shoulders and hips working against each other
    // (hands and feet travel alike, so that none slides: span / (0.62 x length) = 0.85 m/s)
    loop('crawl', 0.65, (t) => {
      const w = wave(t), c = wave(t, 1, 0.25);
      return {
        ...climber, root: [0.03 * w, -0.728 + 0.012 * wave(t, 2, 0.1), -0.02 + 0.02 * wave(t, 2)], hips: [1.54, 0.17 * w, 0.06 * c], spine: [-0.07, -0.1 * w, -0.03 * c], chest: [-0.07, -0.2 * w, -0.07 * c], neck: [-0.3, 0.07 * w, 0], head: [-0.85, 0.14 * w, 0.04 * c],
        hL: limb(t, 0.22, 0.8, 0.34, HAND, 0.1), hR: limb(t + 0.5, 0.22, 0.8, 0.34, HAND, 0.1), kL: limb(t + 0.5, 0.19, -0.74, 0.34, FOOT, 0.08), kR: limb(t, 0.19, -0.74, 0.34, FOOT, 0.08),
      };
    }, { lag: 0.5, stiffness: 1.4 });
    // the scramble: quicker, reaching further (0.4 / (0.52 x 0.33) = 2.33 m/s)
    loop('crawl_fast', 0.33, (t) => {
      const w = wave(t), c = wave(t, 2, 0.2);
      return {
        ...climber, root: [0.045 * w, -0.73 + 0.016 * c, 0], hips: [1.56, 0.22 * w, 0.08 * w], spine: [-0.1 + 0.05 * c, -0.13 * w, 0], chest: [-0.08, -0.26 * w, -0.1 * w], neck: [-0.34, 0.06 * w, 0], head: [-0.9, 0.14 * w, 0],
        hL: limb(t, 0.22, 0.76, 0.4, HAND, 0.11, 0.52), hR: limb(t + 0.5, 0.22, 0.76, 0.4, HAND, 0.11, 0.52), kL: limb(t + 0.56, 0.2, -0.72, 0.4, FOOT, 0.09, 0.52), kR: limb(t + 0.06, 0.2, -0.72, 0.4, FOOT, 0.09, 0.52),
      };
    }, { lag: 0.35, stiffness: 1.8 });
    // holding still: one arm long up the face, the other leg long down it, the
    // other pair drawn in close
    const rest = { ...climber, hL: [0.2, HAND, 0.95] as Vec3, hR: [0.29, HAND, 0.6] as Vec3, kL: [0.24, FOOT, -0.66] as Vec3, kR: [0.14, FOOT, -0.87] as Vec3 };
    cycle('cling', 4.4, [
      [0, rest],
      [0.3, { ...rest, root: [0.02, -0.72, -0.02], head: [-0.9, 0.5, 0.09], chest: [-0.07, 0.12, 0] }],
      [0.55, { ...rest, root: [0, -0.735, -0.03], head: [-0.72, 0.1, 0] }],
      [0.78, { ...rest, root: [-0.02, -0.725, -0.02], head: [-0.9, -0.55, -0.09], chest: [-0.07, -0.14, 0] }],
      [1, rest],
    ]);
  }
  // meeting a wall at speed: feet hit, knees fold, legs fire and throw the body away
  keys('wallbounce', 0.55, [
    [0, AIR({ hips: [-0.7, 0, 0], spine: [0.2, 0, 0], head: [0.2, 0, 0], tL: [0.22, -0.3, 0.93], sL: [0.04, -0.85, 0.52], tR: [0.24, -0.45, 0.86], sR: [0.04, -0.92, 0.38], aL: [0.85, 0.25, 0.46], fL: [0.55, 0.6, 0.58], aR: [0.9, 0.1, 0.4], fR: [0.6, 0.5, 0.62], pL: -0.2, pR: -0.1, oL: 1.1, oR: 1.1 })],
    [0.22, AIR({ hips: [-0.45, 0, 0], spine: [0.45, 0, 0], chest: [0.3, 0, 0], head: [-0.1, 0, 0], tL: [0.26, 0.25, 0.93], sL: [0.04, -0.98, -0.18], tR: [0.28, 0.1, 0.95], sR: [0.04, -0.99, -0.1], aL: [0.7, -0.5, 0.5], fL: [0.2, -0.2, 0.96], aR: [0.75, -0.5, 0.4], fR: [0.25, -0.25, 0.93], pL: 0, pR: 0.1 })],
    [0.55, AIR({ hips: [0.5, -0.2, 0], spine: [-0.24, 0, 0], chest: [-0.28, -0.14, 0], head: [-0.25, 0.1, 0], tL: [0.09, -0.98, -0.18], sL: [0.02, -0.97, -0.24], tR: [0.14, -0.82, 0.56], sR: [0.02, -0.82, -0.57], aL: [0.45, 0.88, -0.1], fL: [0.2, 0.98, 0.05], aR: [0.9, -0.1, -0.42], fR: [0.85, 0.3, -0.4], pL: 1.2, pR: 0.8, gL: 0.1, gR: 0.15, oL: 1, oR: 1 })],
    [1, { ...floating, hips: [0.3, -0.1, 0] }],
  ], { stiffness: 1.3 });
  // step off: push away with one foot and turn into the fall
  keys('wall_off', 0.42, [
    [0, AIR({ hips: [-0.3, 0, 0], tL: [0.3, -0.3, 0.9], sL: [0.04, -0.98, -0.2], tR: [0.24, -0.9, 0.36], sR: [0.04, -0.92, -0.38], aL: [0.8, 0.3, 0.5], fL: [0.5, 0.7, 0.5], aR: [0.8, -0.3, 0.5], fR: [0.5, -0.1, 0.86] })],
    [0.45, AIR({ hips: [0.25, 0.5, 0.1], chest: [-0.15, 0.25, 0], head: [0, -0.4, 0], tL: [0.1, -0.97, -0.2], sL: [0.02, -0.9, -0.44], tR: [0.18, -0.6, 0.78], sR: [0.02, -0.95, -0.3], aL: [0.95, 0.2, -0.2], fL: [0.8, 0.6, 0], aR: [0.65, 0.7, 0.28], fR: [0.35, 0.92, 0.2], oL: 1, oR: 1 })],
    [1, floating],
  ]);

  // ---------------------------------------------------------------- air tricks
  // Full turns are written as angles; the shape of the body is keyed. Each turn
  // winds up a little the wrong way, whips round and settles past the end.
  const whip = curve([[0, 0], [0.1, -0.03], [0.3, 0.22], [0.5, 0.53], [0.7, 0.83], [0.86, 1.025], [1, 1]]);
  const trick = (name: string, d: number, shape: Keys, turn: (a: number, t: number) => Partial<Pose>, o: BakeOptions = {}) => {
    const body = keyed(shape);
    clip(name, d, (t) => {
      const p = body(t), r = turn(whip(t), t);
      for (const k of ['hips', 'root'] as const) if (r[k]) p[k] = add(p[k] ?? [0, 0, 0], r[k]!);
      if (r.roll) p.roll = (p.roll ?? 0) + r.roll;
      return p;
    }, { stiffness: 1.5, lag: 0.7, ...o });
  };
  const reach = AIR({ spine: [-0.2, 0, 0], chest: [-0.2, 0, 0], head: [-0.2, 0, 0], aL: [0.4, 0.9, 0.1], fL: [0.2, 1, 0.25], aR: [0.45, 0.88, 0], fR: [0.25, 1, 0.2], tL: [0.1, -1, -0.16], sL: [0.02, -0.9, -0.44], tR: [0.08, -1, -0.04], sR: [0.02, -0.94, -0.34], pL: 1, pR: 1, gL: 0.1, gR: 0.1, oL: 0.8, oR: 0.8 });
  const out = openShape;
  const flipX = (dir: number) => (a: number) => ({ hips: [dir * TAU * a, 0, 0] as Vec3 });
  const yawY = (turns: number, lean = 0) => (a: number, t: number) => ({ hips: [lean * sin(Math.PI * t), TAU * turns * a, lean * sin(Math.PI * t)] as Vec3 });
  const rollR = (turns: number, pitch: number) => (a: number, t: number) => ({ hips: [pitch * min(1, sin(Math.PI * t) * 2.2), 0, 0] as Vec3, roll: TAU * turns * a });
  const cork = (dir: number) => (a: number) => ({ hips: [TAU * a, 0, -dir * 0.6 * sin(Math.PI * a)] as Vec3, roll: dir * TAU * a });
  trick('flip', 0.72, [[0, reach], [0.3, tuckShape], [0.62, tuckShape], [1, out]], flipX(1));
  trick('backflip', 0.78, [[0, reach], [0.3, { ...tuckShape, head: [-0.3, 0, 0], neck: [0, 0, 0] }], [0.6, { ...tuckShape, tR: [0.16, -0.2, 0.98], sR: [0, -0.98, -0.2] }], [1, out]], flipX(-1));
  trick('pike', 0.85, [[0, reach], [0.3, pikeShape], [0.64, pikeShape], [0.86, archShape], [1, out]], flipX(1));
  trick('double', 1.1, [[0, reach], [0.2, tuckShape], [0.76, tuckShape], [1, out]], flipX(2), { stiffness: 1.7 });
  const swanShape: Pose = { ...archShape, aL: [1, 0.06, -0.05], fL: [1, 0.14, 0.1], aR: [1, 0.06, -0.05], fR: [1, 0.14, 0.1], tL: [0.1, -0.92, -0.39], sL: [0.03, -0.1, -0.99], tR: [0.14, -0.78, 0.61], sR: [0.02, -0.82, -0.57] };
  trick('swan', 1.2, [[0, reach], [0.22, archShape], [0.48, swanShape], [0.7, pikeShape], [1, out]],
    (_, t) => ({ hips: [TAU * curve([[0, 0], [0.25, 0.06], [0.5, 0.2], [0.72, 0.62], [0.88, 1.03], [1, 1]])(t), 0, 0] }));
  trick('jackknife', 0.9, [[0, reach], [0.24, archShape], [0.5, { ...pikeShape, spine: [0.8, 0, 0], chest: [0.55, 0, 0] }], [0.74, wrapShape], [1, out]],
    (a) => ({ hips: [0.3 * sin(TAU * a), 0, 0], roll: TAU * a }));
  trick('twist', 0.75, [[0, out], [0.3, { ...wrapShape, head: [-0.05, 0, 0], neck: [0, 0, 0] }], [0.68, { ...wrapShape, head: [-0.05, 0, 0], neck: [0, 0, 0] }], [1, out]], yawY(1, 0.18));
  trick('screw', 1.05, [[0, reach], [0.2, wrapShape], [0.76, wrapShape], [1, out]], yawY(-2, 0.22));
  trick('corkscrew_l', 1.0, [[0, reach], [0.3, { ...tuckShape, tL: [0.2, -0.5, 0.84], sL: [0, -0.9, -0.44], aL: [0.85, 0.2, 0.4], fL: [0.2, 0.3, 0.93] }], [0.65, wrapShape], [1, out]], cork(1));
  trick('corkscrew_r', 1.0, [[0, reach], [0.3, { ...tuckShape, tR: [0.2, -0.5, 0.84], sR: [0, -0.9, -0.44], aR: [0.85, 0.2, 0.4], fR: [0.2, 0.3, 0.93] }], [0.65, wrapShape], [1, out]], cork(-1));
  trick('scissor', 0.85, [[0, reach], [0.28, splitShape], [0.6, { ...splitShape, tL: splitShape.tR, sL: splitShape.sR, tR: splitShape.tL, sR: splitShape.sL, aL: splitShape.aR, fL: splitShape.fR, aR: splitShape.aL, fR: splitShape.fL }], [1, out]], yawY(1, 0.1));
  trick('star', 1.0, [[0, tuckShape], [0.34, starShape], [0.72, starShape], [1, out]], (a, t) => ({ hips: [0.9 * sin(Math.PI * t), TAU * a, 0] }));
  // off a wall
  trick('wallflip', 0.8, [[0, AIR({ hips: [-0.3, 0, 0], tL: [0.2, -0.3, 0.93], sL: [0.03, -0.9, -0.44], tR: [0.2, -0.5, 0.86], sR: [0.03, -0.8, -0.6], aL: [0.8, -0.4, 0.45], fL: [0.4, 0, 0.92], aR: [0.8, -0.4, 0.45], fR: [0.4, 0, 0.92] })], [0.24, archShape], [0.55, tuckShape], [1, out]], flipX(-1));
  trick('wallspin', 0.75, [[0, splitShape], [0.3, wrapShape], [0.68, wrapShape], [1, out]], (a) => ({ hips: [0.5 * sin(Math.PI * a), TAU * a, 0.25 * sin(Math.PI * a)] }));
  // tricks done while still holding the line
  trick('line_spin', 0.85, [[0, rise], [0.3, H({ ...wrapShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], aL: [0.3, -0.72, 0.62], fL: [-0.82, 0.22, 0.52] })], [0.7, H({ ...wrapShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08] })], [1, rise]], (a) => ({ roll: TAU * a }));
  trick('line_flip', 0.9, [[0, rise], [0.3, H({ ...tuckShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [0.62, H({ ...tuckShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [1, rise]], (a) => ({ hips: [-TAU * a, 0, 0], root: [0, 0.18 * sin(Math.PI * a), 0] }));
  trick('line_scissor', 0.9, [[0, rise], [0.3, H({ ...splitShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [0.66, H({ ...splitShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35, tL: splitShape.tR, sL: splitShape.sR, tR: splitShape.tL, sR: splitShape.sL })], [1, rise]], (a) => ({ hips: [0, TAU * a, 0] }));
  trick('line_fan', 1.0, [[0, rise], [0.3, H({ ...starShape, hips: [-0.9, 0, 0], aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [0.7, H({ ...starShape, hips: [-0.9, 0, 0], aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [1, rise]], (a) => ({ roll: -TAU * a }));

  // ---- more turns for open air
  const oneLeg: Pose = { ...tuckShape, tR: [0.08, -0.95, -0.3], sR: [0.02, -0.9, -0.44], tL: [0.15, 0.2, 0.97], sL: [0, -0.95, -0.3] };
  trick('gainer', 1.0, [[0, reach], [0.28, oneLeg], [0.55, pikeShape], [0.8, archShape], [1, out]], flipX(-1));
  trick('webster', 0.95, [[0, reach], [0.3, { ...oneLeg, tR: [0.1, -0.5, -0.86], sR: [0.02, -0.2, -0.98] }], [0.62, tuckShape], [1, out]], flipX(1));
  // half a twist and straight over into a front somersault
  trick('arabian', 1.0, [[0, reach], [0.26, wrapShape], [0.55, tuckShape], [0.78, pikeShape], [1, out]], (a) => ({ hips: [TAU * a, Math.PI * sin(Math.PI * clamp01(a * 1.6) * 0.5) * (1 - smooth((a - 0.75) / 0.25)), 0] }));
  trick('full_out', 1.3, [[0, reach], [0.2, tuckShape], [0.5, wrapShape], [0.78, tuckShape], [1, out]], (a) => ({ hips: [-TAU * 2 * a, 0, 0], roll: TAU * smooth((a - 0.3) / 0.45) }), { stiffness: 1.7 });
  trick('cannonball', 0.9, [[0, reach], [0.18, { ...tuckShape, aL: [0.2, -0.3, 0.93], fL: [-0.5, -0.5, 0.7], aR: [0.2, -0.3, 0.93], fR: [-0.5, -0.5, 0.7] }], [0.78, tuckShape], [1, starShape]], flipX(2), { stiffness: 1.8 });
  trick('eagle', 1.2, [[0, reach], [0.24, starShape], [0.5, { ...starShape, spine: [-0.3, 0, 0], head: [-0.4, 0, 0] }], [0.76, starShape], [1, out]], flipX(-1));
  // spinning flat, the legs scissoring over one another
  trick('butterfly', 1.05, [[0, out], [0.24, splitShape], [0.55, { ...splitShape, tL: splitShape.tR, sL: splitShape.sR, tR: splitShape.tL, sR: splitShape.sL }], [0.8, splitShape], [1, out]], (a, t) => ({ hips: [1.35 * min(1, sin(Math.PI * t) * 1.8), TAU * a, 0.3 * sin(TAU * a)] }));
  const grab: Pose = { ...tuckShape, tL: [0.45, 0.1, 0.89], sL: [-0.2, -0.95, -0.24], aL: [0.2, -0.75, 0.63], fL: [-0.3, -0.9, 0.3], aR: [0.95, 0.3, 0], fR: [0.7, 0.7, 0.1] };
  trick('grab', 1.15, [[0, reach], [0.3, grab], [0.72, grab], [1, out]], yawY(1, 0.55));
  trick('rodeo', 1.1, [[0, out], [0.3, tuckShape], [0.66, grab], [1, out]], (a, t) => ({ hips: [1.1 * sin(Math.PI * t), TAU * 1.5 * a + Math.PI * smooth(a) , -0.7 * sin(Math.PI * t)] }));
  const lotus = AIR({ aL: [0.85, 0.2, 0.45], fL: [-0.3, 0.6, 0.74], aR: [0.85, 0.2, 0.45], fR: [-0.3, 0.6, 0.74], tL: [0.72, -0.2, 0.66], sL: [-0.95, -0.2, 0.2], tR: [0.7, -0.26, 0.66], sR: [-0.95, -0.24, 0.16], pL: 0.8, pR: 0.8, gL: 0.4, gR: 0.4 });
  trick('lotus', 1.0, [[0, out], [0.3, lotus], [0.72, lotus], [1, out]], yawY(2, 0.1));
  trick('scorpion', 1.2, [[0, out], [0.32, { ...archShape, spine: [-0.5, 0, 0], chest: [-0.45, 0, 0], tL: [0.15, -0.55, -0.83], sL: [0.02, 0.5, -0.87], tR: [0.1, -0.7, -0.71], sR: [0.02, 0.35, -0.94] }], [0.68, { ...archShape, spine: [-0.5, 0, 0], tL: [0.15, -0.55, -0.83], sL: [0.02, 0.5, -0.87], tR: [0.1, -0.7, -0.71], sR: [0.02, 0.35, -0.94] }], [1, out]], yawY(1, 0.7));
  const flying: Pose = { ...arrowShape, aL: [0.2, 0.98, 0.08], fL: [0.08, 1, 0.1], aR: [0.2, 0.98, 0.08], fR: [0.08, 1, 0.1], head: [-0.5, 0, 0] };
  trick('flare', 1.1, [[0, out], [0.25, { ...splitShape, tL: [0.7, -0.5, 0.5], sL: [0.65, -0.55, 0.5], tR: [0.7, -0.6, -0.39], sR: [0.65, -0.65, -0.39] }], [0.75, { ...starShape }], [1, out]], (a, t) => ({ hips: [0.9 * sin(TAU * a) * sin(Math.PI * t), TAU * 1 * a, 0.9 * (1 - cos(TAU * a)) * 0.5] }));
  trick('kickout', 1.0, [[0, reach], [0.3, tuckShape], [0.55, { ...openShape, tL: [0.1, -0.1, 0.99], sL: [0.02, -0.1, 0.99], tR: [0.1, -0.95, -0.3], sR: [0.02, -0.4, -0.92] }], [0.8, archShape], [1, out]], flipX(-1));
  // the heron: end over end on one long leg, the other drawn up, arms as wings
  const heronShape = AIR({ spine: [0.18, 0, 0], chest: [0.08, 0, 0], head: [-0.25, 0, 0], aL: [0.92, 0.36, -0.14], fL: [0.8, 0.58, 0.14], aR: [0.95, 0.18, -0.26], fR: [0.86, 0.46, 0.18], tL: [0.12, 0.12, 0.99], sL: [0, -1, -0.08], tR: [0.07, -0.95, -0.3], sR: [0.02, -0.82, -0.57], pL: 0.8, pR: 1.15, gL: 0.08, gR: 0.08, oL: 1.1, oR: 1.1 });
  // ---------------------------------------------------------------- more shaped turns
  // a stag leap turning about: both knees bent, one leg ahead, one folded behind
  const stag = AIR({ spine: [-0.14, 0, 0], chest: [-0.18, 0, 0], head: [-0.14, 0.2, 0], aL: [0.66, 0.74, 0.06], fL: [0.24, 0.96, 0.14], aR: [0.95, 0.04, -0.28], fR: [0.9, 0.2, 0.2], tL: [0.14, -0.12, 0.98], sL: [0, -0.96, -0.28], tR: [0.16, -0.72, -0.68], sR: [0, 0.14, -0.99], pL: 1.15, pR: 1.15, gL: 0.08, gR: 0.08, oL: 1, oR: 1 });
  for (const [n, s] of [['stag_l', 1], ['stag_r', -1]] as const) trick(n, 1.05, [[0, out], [0.3, stag], [0.7, stag], [1, out]], yawY(s, 0.22));
  // over backwards, winding round on the way, one leg trailing long and bent
  const coil = AIR({ ...tuckShape, tR: [0.14, -0.66, -0.74], sR: [0.02, -0.3, -0.95], aL: [0.85, 0.3, 0.42], fL: [0.2, 0.5, 0.84] });
  for (const [n, s] of [['coil_l', 1], ['coil_r', -1]] as const) trick(n, 1.15, [[0, reach], [0.3, coil], [0.7, coil], [1, out]], (a) => ({ hips: [-TAU * a, 0, 0], roll: s * TAU * smooth((a - 0.18) / 0.66) }), { stiffness: 1.6 });
  // a somersault with the legs split fore and aft, and one with a knee clasped
  trick('split_flip', 1.0, [[0, reach], [0.3, splitShape], [0.68, splitShape], [1, out]], flipX(1));
  const knee = AIR({ spine: [0.3, 0, 0], chest: [0.2, 0, 0], head: [-0.1, 0, 0], aL: [0.2, -0.62, 0.76], fL: [-0.45, -0.3, 0.84], aR: [0.2, -0.62, 0.76], fR: [-0.45, -0.3, 0.84], tL: [0.12, 0.42, 0.9], sL: [0, -0.98, -0.2], tR: [0.1, -0.86, -0.5], sR: [0.02, -0.5, -0.87], pL: 0.9, pR: 1.15, gL: 1.1, gR: 1.1 });
  trick('knee_grab', 1.0, [[0, reach], [0.28, knee], [0.7, knee], [1, out]], flipX(-1));
  trick('heron', 0.95, [[0, reach], [0.28, heronShape], [0.7, heronShape], [1, out]], flipX(1));
  // both hands thrown ahead as if for the next line, and rolled over after them
  const after = AIR({ spine: [0.2, 0, 0], chest: [0.1, 0, 0], head: [-0.5, 0, 0], aL: [0.18, 0.3, 0.94], fL: [0.06, 0.34, 0.94], aR: [0.18, 0.3, 0.94], fR: [0.06, 0.34, 0.94], tL: [0.14, -0.5, 0.86], sL: [0, -0.7, -0.71], tR: [0.12, -0.82, -0.56], sR: [0.02, -0.1, -0.99], pL: 1.1, pR: 1.1, gL: 0.1, gR: 0.1, oL: 1.1, oR: 1.1 });
  trick('reach_flip', 1.0, [[0, reach], [0.24, after], [0.55, tuckShape], [0.8, after], [1, out]], flipX(1));
  // turning with one leg hurdled ahead and the other folded out to the side
  const hurdle = AIR({ spine: [0.14, 0, 0], chest: [0.06, -0.14, 0], head: [-0.15, 0.1, 0], aL: [0.6, -0.1, 0.79], fL: [0.2, 0.2, 0.96], aR: [0.9, 0.3, -0.3], fR: [0.7, 0.66, -0.26], tL: [0.08, -0.14, 0.99], sL: [0.02, -0.34, 0.94], tR: [0.62, -0.5, -0.6], sR: [0.3, -0.16, -0.94], pL: 0.9, pR: 1.1, gL: 0.15, gR: 0.1, oR: 0.9 });
  trick('hurdle_twist', 1.1, [[0, out], [0.28, hurdle], [0.72, hurdle], [1, out]], yawY(2, 0.3));
  // and a quick one: a sharp turn with a knee up
  trick('snap_kick', 0.48, [[0, out], [0.4, stag], [1, out]], yawY(1, 0.3));
  // and on the line
  const held = (o: Pose) => H({ ...o, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 });
  trick('line_stag', 1.0, [[0, rise], [0.3, held(stag)], [0.7, held(stag)], [1, rise]], (a) => ({ roll: TAU * a }));
  const cross = AIR({ spine: [0.2, 0, 0], head: [-0.1, 0.2, 0], aL: [0.85, -0.1, 0.5], fL: [-0.2, 0.3, 0.93], tL: [0.72, -0.2, 0.66], sL: [-0.95, -0.2, 0.2], tR: [0.6, -0.4, 0.69], sR: [-0.95, -0.24, 0.16], pL: 0.8, pR: 0.8, gL: 0.4 });
  trick('line_pretzel', 1.05, [[0, rise], [0.3, held(cross)], [0.72, held(cross)], [1, rise]], (a) => ({ roll: -TAU * a, root: [0, 0.14 * sin(Math.PI * a), 0] }));
  trick('line_heron', 1.0, [[0, rise], [0.3, held(heronShape)], [0.66, held(heronShape)], [1, rise]], (a) => ({ hips: [TAU * a, 0, 0], root: [0, 0.18 * sin(Math.PI * a), 0] }));
  trick('line_knees', 0.9, [[0, rise], [0.3, held(knee)], [0.68, held(knee)], [1, rise]], (a) => ({ hips: [0, -TAU * a, 0.4 * sin(Math.PI * a)] }));

  // ---------------------------------------------------------------- called tricks
  // The hero's own set, done when the player asks for them.
  // the same, called for
  trick('st_heron', 1.15, [[0, reach], [0.26, heronShape], [0.74, heronShape], [1, out]], (a) => ({ hips: [TAU * a, 0, 0], roll: TAU * smooth((a - 0.2) / 0.62) }), { stiffness: 1.7 });
  // the hook: half a turn about himself, then folded hard, hands to the shins
  const hook: Pose = { ...pikeShape, spine: [0.72, 0, 0], chest: [0.5, 0, 0], aL: [0.2, -0.2, 0.96], fL: [-0.1, -0.35, 0.93], aR: [0.2, -0.2, 0.96], fR: [-0.1, -0.35, 0.93] };
  trick('st_hook', 1.1, [[0, reach], [0.24, wrapShape], [0.55, hook], [0.75, hook], [1, out]], (a) => ({ hips: [TAU * a, Math.PI * smooth(a * 2.2) + Math.PI * smooth((a - 0.62) * 2.6), 0] }));
  // the sail: the whole body bowed to the wind, hung there, then thrown round
  const sail: Pose = { ...archShape, spine: [-0.45, 0, 0], chest: [-0.42, 0, 0], head: [-0.5, 0, 0], aL: [0.62, 0.35, -0.7], fL: [0.45, 0.2, -0.87], aR: [0.62, 0.35, -0.7], fR: [0.45, 0.2, -0.87], tL: [0.22, -0.74, -0.63], sL: [0.05, -0.3, -0.95], tR: [0.18, -0.82, -0.54], sR: [0.04, -0.45, -0.89], oL: 1.2, oR: 1.2 };
  trick('st_sail', 1.35, [[0, reach], [0.2, sail], [0.62, sail], [0.8, tuckShape], [1, out]],
    (_, t) => ({ hips: [-TAU * curve([[0, 0], [0.22, 0.03], [0.6, 0.12], [0.82, 0.75], [0.93, 1.02], [1, 1]])(t), 0, 0] }));
  // the shard: a backward turn with the body broken into sharp angles
  const shard = AIR({ spine: [-0.2, 0.2, 0], chest: [-0.24, 0.25, 0], head: [-0.2, -0.2, 0], aL: [0.3, 0.95, 0.05], fL: [0.12, 0.99, 0.05], aR: [0.95, -0.28, -0.14], fR: [0.1, -0.2, 0.97], tL: [0.14, -0.1, 0.99], sL: [0, -1, -0.02], tR: [0.2, -0.86, -0.47], sR: [0.02, -0.7, -0.71], pL: 1.1, pR: 1.1, gL: 0.05, gR: 1.3, oL: 0.2 });
  trick('st_shard', 1.05, [[0, reach], [0.3, shard], [0.68, shard], [1, out]], (a) => ({ hips: [-TAU * a, 0.6 * sin(Math.PI * a), 0] }));
  // the top: upright and tight, one foot drawn to the other knee, whipped round and flung open
  const top = (s: number): Pose => {
    const leg = { t: [0.5, -0.55, 0.67] as Vec3, sh: [-0.75, -0.66, -0.05] as Vec3 };
    const high = { a: [0.45, 0.88, 0.14] as Vec3, f: [-0.62, 0.76, 0.2] as Vec3 }, wide = { a: [0.96, 0.16, -0.22] as Vec3, f: [0.6, 0.5, 0.62] as Vec3 };
    return AIR({ spine: [-0.14, 0, 0.2 * s], chest: [-0.16, 0, 0.22 * s], head: [-0.1, 0, -0.2 * s], aL: s > 0 ? wide.a : high.a, fL: s > 0 ? wide.f : high.f, aR: s > 0 ? high.a : wide.a, fR: s > 0 ? high.f : wide.f, tL: s > 0 ? leg.t : [0.08, -0.82, 0.57], sL: s > 0 ? leg.sh : [0, -0.62, -0.78], tR: s > 0 ? [0.08, -0.82, 0.57] : leg.t, sR: s > 0 ? [0, -0.62, -0.78] : leg.sh, pL: 1.1, pR: 1.1, gL: 0.2, gR: 0.2 });
  };
  for (const [n, s] of [['st_top_l', 1], ['st_top_r', -1]] as const) trick(n, 1.05, [[0, out], [0.22, top(s)], [0.76, top(s)], [1, out]], (a, t) => ({ hips: [0.25 * sin(Math.PI * t), s * TAU * 3 * a, 0.42 * s * sin(Math.PI * t)] }), { stiffness: 1.8 });
  // the blade: tipped far over, legs cutting wide, spinning flat like a thrown blade
  const blade: Pose = { ...splitShape, aL: [0.25, 0.97, 0], fL: [0.1, 0.99, 0.06], aR: [0.9, -0.4, 0.1], fR: [0.75, -0.65, 0.12] };
  for (const [n, s] of [['st_blade_l', 1], ['st_blade_r', -1]] as const) trick(n, 1.1, [[0, out], [0.26, blade], [0.74, blade], [1, out]], (a, t) => ({ hips: [0.3 * sin(Math.PI * t), s * TAU * 2 * a, s * 1.15 * min(1, sin(Math.PI * t) * 1.9)] }));

  // ---------------------------------------------------------------- pirouettes
  // Turns about his own length, each its own shape; the arms drawing in make the
  // spin gather speed and opening them lets it go.
  const gather = curve([[0, 0], [0.16, 0.02], [0.34, 0.16], [0.52, 0.45], [0.68, 0.76], [0.84, 0.97], [1, 1]]);
  const turnOn = (turns: number, pitch = 0, tilt = 0) => (_: number, t: number) => {
    const k = min(1, sin(Math.PI * t) * 1.8);
    return { hips: [pitch * k, TAU * turns * gather(t), tilt * k] as Vec3 };
  };
  const pir = (name: string, d: number, open: Pose, held: Pose, turn: (a: number, t: number) => Partial<Pose>) =>
    trick(name, d, [[0, out], [0.18, open], [0.4, held], [0.72, held], [0.86, open], [1, out]], turn);
  // one leg bent high behind, one arm arched over the head
  const attitude = AIR({ spine: [-0.12, 0, 0], chest: [-0.14, 0, 0], head: [-0.12, 0.3, 0], aL: [0.55, 0.83, 0.1], fL: [-0.4, 0.9, 0.12], aR: [0.97, 0.05, 0.22], fR: [0.82, 0.12, 0.56], tL: [0.06, -0.94, 0.34], sL: [0, -0.9, -0.44], tR: [0.34, -0.52, -0.78], sR: [-0.5, 0.12, -0.86], pL: 1.15, pR: 0.9, gL: 0.15, gR: 0.15 });
  pir('pir_attitude', 1.15, { ...attitude, aL: [0.98, 0.1, 0.18], fL: [0.85, 0.15, 0.5] }, attitude, turnOn(2, 0, 0.12));
  // arms wide, then clasped to the chest with one foot at the knee: the fastest of them
  const passe: Pose = { tL: [0.04, -0.94, 0.34], sL: [0, -0.9, -0.44], tR: [0.5, -0.55, 0.67], sR: [-0.75, -0.66, -0.05], pL: 1.1, pR: 1.1 };
  pir('pir_close', 1.1, AIR({ ...passe, aL: [0.96, 0.05, 0.28], fL: [0.86, 0.05, 0.5], aR: [0.96, 0.05, 0.28], fR: [0.86, 0.05, 0.5], oL: 1, oR: 1 }),
    AIR({ ...passe, spine: [-0.06, 0, 0], head: [-0.05, 0, 0], aL: [0.3, -0.72, 0.62], fL: [-0.85, 0.3, 0.42], aR: [0.34, -0.85, 0.4], fR: [-0.8, 0.42, 0.42], gL: 0.7, gR: 0.7 }), turnOn(3));
  // the back arched right over, head thrown back, arms curved above
  const layback = AIR({ spine: [-0.5, 0, 0], chest: [-0.52, 0, 0], neck: [-0.3, 0, 0], head: [-0.55, 0, 0], aL: [0.62, 0.77, -0.14], fL: [-0.5, 0.86, 0], aR: [0.62, 0.77, -0.14], fR: [-0.5, 0.86, 0], tL: [0.06, -0.92, 0.39], sL: [0, -0.86, -0.51], tR: [0.3, -0.68, -0.67], sR: [-0.5, -0.3, -0.81], pL: 1.15, pR: 1.1, gL: 0.15, gR: 0.15, oL: 0.7, oR: 0.7 });
  pir('pir_layback', 1.3, openShape, layback, turnOn(2, -0.28, 0.14));
  // laid flat forward, the other leg bent long behind, arms spread as wings
  const camel = AIR({ spine: [-0.2, 0, 0], chest: [-0.24, 0, 0], neck: [-0.4, 0, 0], head: [-0.75, 0, 0], aL: [0.92, -0.2, -0.34], fL: [0.86, -0.32, -0.4], aR: [0.92, -0.2, -0.34], fR: [0.86, -0.32, -0.4], tL: [0.06, -0.46, 0.89], sL: [0.02, -0.12, 0.99], tR: [0.12, -0.96, -0.26], sR: [-0.1, -0.3, -0.95], pL: 1.15, pR: 1.15, gL: 0.05, gR: 0.05, oL: 1, oR: 1 });
  pir('pir_camel', 1.35, openShape, camel, turnOn(2, 1.35));
  // thrown into the turn tipped over, knees drawn and crossed, arms wrapped: three round
  const wound = AIR({ spine: [0.1, 0, 0], head: [-0.2, 0, 0], aL: [0.3, -0.72, 0.62], fL: [-0.82, 0.22, 0.52], aR: [0.34, -0.9, 0.28], fR: [-0.74, 0.42, 0.52], tL: [-0.08, -0.62, 0.78], sL: [0.1, -0.84, -0.54], tR: [-0.13, -0.97, 0.18], sR: [0.14, -0.36, -0.92], pL: 1.15, pR: 1.15, gL: 0.9, gR: 0.9 });
  for (const [n, s] of [['axel_l', 1], ['axel_r', -1]] as const) pir(n, 1.05, openShape, wound, turnOn(3 * s, 0.1, 0.55 * s));
  // a back somersault with the legs thrown wide and both hands to the toes
  const toes = AIR({ spine: [0.5, 0, 0], chest: [0.32, 0, 0], neck: [0.05, 0, 0], head: [-0.2, 0, 0], aL: [0.55, 0.18, 0.82], fL: [0.5, 0.12, 0.86], aR: [0.55, 0.18, 0.82], fR: [0.5, 0.12, 0.86], tL: [0.66, 0.2, 0.72], sL: [0.66, 0.2, 0.72], tR: [0.66, 0.2, 0.72], sR: [0.66, 0.2, 0.72], pL: 1.15, pR: 1.15, gL: 0.2, gR: 0.2 });
  trick('straddle', 1.0, [[0, reach], [0.3, toes], [0.62, toes], [0.84, archShape], [1, out]], flipX(-1));
  // the armchair: sits back in the empty air, ankle on knee, hands behind his head, and drifts round
  const chair = AIR({ root: [0, -0.04, 0], hips: [-0.55, 0, 0], spine: [0.06, 0, 0], chest: [0.02, 0, 0], head: [0.3, 0.2, 0], aL: [0.85, 0.5, 0.15], fL: [-0.85, 0.4, -0.35], aR: [0.85, 0.5, 0.15], fR: [-0.85, 0.4, -0.35], tL: [0.12, 0.05, 0.99], sL: [0, -0.92, 0.4], tR: [0.62, 0.3, 0.72], sR: [-0.96, -0.22, 0.14], pL: 0.3, pR: 0.6, gL: 0.5, gR: 0.5 });
  trick('st_chair', 1.5, [[0, out], [0.22, chair], [0.45, { ...chair, head: [0.25, -0.3, 0.1] }], [0.76, chair], [1, out]], (a, t) => ({ hips: [-0.15 * sin(Math.PI * t), TAU * smooth((a - 0.12) / 0.8), 0.12 * sin(TAU * t)] }));
  // the empty-air handstand: over onto one hand, legs straight to the sky, held, and on round
  const stack: Pose = AIR({ spine: [-0.08, 0, 0], head: [-0.6, 0, 0], neck: [-0.3, 0, 0], aL: [0.12, 1, 0.08], fL: [0.03, 1, 0.04], aR: [0.95, 0.1, 0.1], fR: [0.9, 0.3, 0.2], tL: [0.12, -0.6, 0.79], sL: [0, -0.9, -0.44], tR: [0.14, -0.88, -0.45], sR: [0, -0.1, -0.99], pL: 1.15, pR: 1.15, gL: 0, gR: 0.2, oL: 1.2 });
  trick('st_stand', 1.35, [[0, reach], [0.3, stack], [0.68, { ...stack, tL: [0.3, -0.7, 0.65], tR: [0.2, -0.75, -0.63] }], [0.84, tuckShape], [1, out]],
    (_, t) => ({ hips: [TAU * curve([[0, 0], [0.12, 0.04], [0.32, 0.5], [0.68, 0.5], [0.86, 0.9], [1, 1]])(t), 0, 0], roll: TAU * 0.5 * smooth((t - 0.34) / 0.3) + TAU * 0.5 * smooth((t - 0.68) / 0.24) }));
  // the burst: folded to a ball and snapped open corner to corner
  const burst = AIR({ spine: [-0.24, 0.16, 0], chest: [-0.28, 0.2, 0], head: [-0.3, -0.3, 0], aL: [0.55, 0.83, 0.1], fL: [0.5, 0.86, 0.12], aR: [0.55, -0.8, -0.24], fR: [0.5, -0.84, -0.2], tL: [0.66, -0.74, -0.1], sL: [0.6, -0.78, -0.16], tR: [0.2, -0.4, 0.89], sR: [0.02, -0.97, -0.24], pL: 1.1, pR: 1.1, gL: 0, gR: 0, oL: 1.3, oR: 1.3 });
  trick('st_burst', 0.95, [[0, reach], [0.24, tuckShape], [0.42, burst], [0.74, burst], [1, out]], (a, t) => ({ hips: [0.4 * sin(Math.PI * t), TAU * smooth((a - 0.05) / 0.45), -0.5 * sin(Math.PI * t)] }));

  // short ones, for when there is only a moment
  trick('snap_twist', 0.48, [[0, out], [0.4, wrapShape], [1, out]], yawY(1, 0.1));
  trick('snap_tuck', 0.5, [[0, reach], [0.45, tuckShape], [1, out]], flipX(1), { stiffness: 2 });
  // and more on the line
  trick('line_whirl', 1.05, [[0, rise], [0.22, H({ ...wrapShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08] })], [0.78, H({ ...wrapShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08] })], [1, rise]], (a) => ({ roll: -TAU * 2 * a }));
  // (the free arm is swept back through it, never held out ahead)
  const swept = { aL: [0.76, -0.4, -0.5] as Vec3, fL: [0.6, -0.55, -0.58] as Vec3 };
  trick('line_overhead', 1.0, [[0, rise], [0.35, H({ ...pikeShape, ...swept, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [0.65, H({ ...splitShape, ...swept, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [1, rise]], (a) => ({ hips: [-TAU * a, 0.5 * sin(Math.PI * a), 0], root: [0, 0.22 * sin(Math.PI * a), 0] }));
  trick('line_cork', 1.0, [[0, rise], [0.3, H({ ...tuckShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [0.7, H({ ...starShape, aR: [0.12, 1, 0.1], fR: [0.02, 1, 0.08], gR: 1.35 })], [1, rise]], (a) => ({ hips: [0, TAU * a, -0.9 * sin(Math.PI * a)] }));

  // ---------------------------------------------------------------- the wider bank
  // Every one holds its own broken line: knees bent or legs apart, the arms doing
  // something of their own. None turns over as one straight plank.
  const full = (dir: number, twists: number, from = 0.18, span = 0.64) => (a: number) => ({ hips: [dir * TAU * a, TAU * twists * smooth((a - from) / span), 0] as Vec3 });
  const swing = (turns: number, pitch: number, tilt = 0) => (a: number, t: number) => {
    const k = min(1, sin(Math.PI * t) * 1.8);
    return { hips: [pitch * k, TAU * turns * a, tilt * k] as Vec3 };
  };
  const air = (name: string, d: number, shape: Pose, turn: (a: number, t: number) => Partial<Pose>, o: BakeOptions = {}) =>
    trick(name, d, [[0, out], [0.3, shape], [0.7, shape], [1, out]], turn, o);
  // a front somersault, piked, with a full twist laid into the middle of it
  trick('barani', 1.05, [[0, reach], [0.24, pikeShape], [0.52, wrapShape], [0.78, { ...pikeShape, aL: [0.95, 0.2, 0.2], fL: [0.8, 0.5, 0.3] }], [1, out]], full(1, 1));
  trick('back_full', 1.15, [[0, reach], [0.22, oneLeg], [0.5, wrapShape], [0.76, tuckShape], [1, out]], full(-1, -1), { stiffness: 1.7 });
  trick('rudy', 1.2, [[0, reach], [0.22, tuckShape], [0.48, wrapShape], [0.74, hurdle], [1, out]], full(1, 2, 0.2, 0.6), { stiffness: 1.7 });
  trick('triple', 1.35, [[0, reach], [0.17, tuckShape], [0.8, tuckShape], [1, out]], flipX(3), { stiffness: 1.8 });
  // the grabs: knees folded back and the body bowed, one hand to the heels
  const method = AIR({ spine: [-0.34, 0.14, 0], chest: [-0.34, 0.2, 0], head: [-0.3, -0.3, 0], aL: [0.4, -0.84, -0.36], fL: [0.1, -0.7, -0.71], aR: [0.62, 0.76, 0.2], fR: [0.3, 0.92, 0.26], tL: [0.16, -0.86, -0.48], sL: [0, 0.5, -0.87], tR: [0.2, -0.93, -0.3], sR: [0.02, 0.3, -0.95], pL: 1.1, pR: 1.1, gL: 1, gR: 0.1, oR: 1.1 });
  air('method', 1.1, method, swing(1, 0.45, -0.3));
  const melon = AIR({ spine: [0.42, 0.3, 0], chest: [0.28, 0.3, 0], head: [-0.25, -0.35, 0], aL: [0.2, -0.93, 0.3], fL: [-0.3, -0.9, -0.3], aR: [0.92, 0.3, -0.24], fR: [0.82, 0.56, 0.06], tL: [0.55, -0.22, 0.8], sL: [-0.1, -0.55, -0.83], tR: [-0.1, -0.3, 0.95], sR: [0.3, -0.5, -0.81], pL: 0.9, pR: 1.1, gL: 1.1, gR: 0.1 });
  air('melon', 1.05, melon, swing(-1, 0.3, 0.5));
  const japan = AIR({ spine: [0.26, -0.26, 0], chest: [0.14, -0.3, 0], head: [-0.4, 0.35, 0], aL: [0.9, 0.42, 0.1], fL: [0.66, 0.74, 0.1], aR: [-0.2, -0.95, 0.22], fR: [-0.4, -0.8, -0.45], tL: [0.3, -0.56, 0.77], sL: [-0.1, -0.2, -0.98], tR: [0.1, -0.82, -0.57], sR: [-0.3, 0.3, -0.9], pL: 1.1, pR: 1.1, gL: 0.1, gR: 1.1 });
  air('japan', 1.05, japan, swing(1, 0.75, 0.35));
  // jumps that turn about: toes touched with the legs thrown wide, a back foot brought to the head
  const russian: Pose = { ...toes, spine: [0.22, 0, 0], chest: [0.14, 0, 0], head: [-0.1, 0, 0], tL: [0.82, 0.04, 0.57], sL: [0.8, 0.02, 0.6], tR: [0.82, 0.04, 0.57], sR: [0.8, 0.02, 0.6] };
  air('toe_touch', 0.95, russian, swing(1, 0.1));
  const ringShape = AIR({ spine: [-0.42, 0, 0], chest: [-0.45, 0, 0], neck: [-0.2, 0, 0], head: [-0.4, 0, 0], aL: [0.55, 0.83, -0.06], fL: [0.2, 0.9, -0.39], aR: [0.55, 0.83, -0.06], fR: [0.2, 0.9, -0.39], tL: [0.1, -0.34, 0.94], sL: [0, -0.9, 0.44], tR: [0.12, -0.55, -0.83], sR: [0, 0.82, -0.57], pL: 1.15, pR: 1.15, gL: 0.05, gR: 0.05, oL: 1, oR: 1 });
  air('ring_leap', 1.1, ringShape, swing(1, 0.2, 0.15));
  // flat and near upside down, the legs wheeling wide
  const wheel: Pose = { ...starShape, spine: [0.1, 0, 0], tL: [0.68, -0.48, 0.55], sL: [0.55, -0.6, -0.58], tR: [0.6, -0.72, -0.35], sR: [0.5, -0.4, -0.77], aL: [0.75, 0.66, 0.1], fL: [0.5, 0.86, 0.1], aR: [0.95, -0.2, 0.24], fR: [0.7, -0.4, 0.59] };
  trick('airflare', 1.2, [[0, out], [0.28, wheel], [0.52, { ...wheel, tL: wheel.tR, sL: wheel.sR, tR: wheel.tL, sR: wheel.sL }], [0.74, wheel], [1, out]],
    (a, t) => ({ hips: [2.1 * sin(Math.PI * t) ** 1.5, TAU * 2 * a, 0.4 * sin(TAU * t)] }), { stiffness: 1.7 });
  // laid on his back on the air, knees drawn, hands behind his head
  const cradleShape = AIR({ spine: [0.2, 0, 0], chest: [0.16, 0, 0], head: [0.4, 0.2, 0], aL: [0.8, 0.55, 0.2], fL: [-0.8, 0.45, -0.4], aR: [0.8, 0.55, 0.2], fR: [-0.8, 0.45, -0.4], tL: [0.16, -0.3, 0.94], sL: [0, -0.9, -0.44], tR: [0.2, -0.7, 0.69], sR: [0, -0.5, -0.87], pL: 0.8, pR: 1.1, gL: 0.4, gR: 0.4 });
  air('cradle', 1.25, cradleShape, (a, t) => ({ hips: [-1.45 * min(1, sin(Math.PI * t) * 1.5), TAU * a, 0.2 * sin(TAU * a)] }));
  // the spider's own crouch carried into the air: one leg out to the side, hands spread
  const crouchShape = AIR({ spine: [0.4, 0, 0], chest: [0.24, -0.2, 0], neck: [-0.3, 0, 0], head: [-0.55, 0.2, 0], aL: [0.55, -0.55, 0.63], fL: [0.2, -0.3, 0.93], aR: [0.95, 0.24, -0.2], fR: [0.7, 0.7, 0.14], tL: [0.45, 0.1, 0.89], sL: [-0.2, -0.9, -0.39], tR: [0.93, -0.34, 0.1], sR: [0.5, -0.82, -0.28], pL: 0.3, pR: 1.1, gL: 0.05, gR: 0.05, oL: 1.3, oR: 1.3 });
  air('spider_spin', 1.1, crouchShape, swing(2, 0.55, 0.3));
  // over backwards: bowed like a bow, then snapped shut
  trick('kip', 1.05, [[0, reach], [0.34, ringShape], [0.62, pikeShape], [0.82, tuckShape], [1, out]], flipX(-1));
  // over forwards in a long lunge, one knee at the chest and the other leg trailing
  const lunge = AIR({ spine: [0.24, 0, 0], chest: [0.1, 0.2, 0], head: [-0.2, 0, 0], aL: [0.3, 0.2, 0.93], fL: [0.1, 0.5, 0.86], aR: [0.66, -0.3, -0.69], fR: [0.5, -0.2, -0.84], tL: [0.12, 0.2, 0.97], sL: [0, -0.98, -0.2], tR: [0.12, -0.72, -0.68], sR: [0, -0.3, -0.95], pL: 0.9, pR: 1.15, gL: 0.1, gR: 0.1 });
  air('lunge_flip', 1.0, lunge, flipX(1));
  // over backwards sitting, legs out ahead bent unevenly, arms raised
  const seat = AIR({ spine: [0.14, 0, 0], head: [-0.2, 0, 0], aL: [0.7, 0.7, 0.14], fL: [0.3, 0.9, 0.31], aR: [0.95, 0.2, -0.24], fR: [0.8, 0.6, 0], tL: [0.14, 0.06, 0.99], sL: [0, -0.2, 0.98], tR: [0.24, -0.1, 0.97], sR: [-0.3, -0.9, 0.31], pL: 1, pR: 0.7, gL: 0.1, gR: 0.1, oL: 1 });
  air('seat_drop', 1.05, seat, (a) => ({ hips: [-TAU * a, 0.5 * sin(TAU * a), 0] }));
  // the dragon: a slanted turn, one knee up and one leg stretched back, arms corner to corner
  const dragonShape = AIR({ spine: [-0.14, 0.2, 0], chest: [-0.18, 0.26, 0], head: [-0.2, -0.3, 0], aL: [0.6, 0.76, 0.26], fL: [0.45, 0.86, 0.24], aR: [0.7, -0.6, -0.39], fR: [0.55, -0.7, -0.45], tL: [0.18, -0.02, 0.98], sL: [-0.3, -0.95, -0.05], tR: [0.16, -0.76, -0.63], sR: [0.02, -0.5, -0.87], pL: 1.15, pR: 1.15, gL: 0.05, gR: 0.05, oL: 1.3, oR: 1.3 });
  air('dragon', 1.15, dragonShape, (a, t) => ({ hips: [0.7 * sin(Math.PI * t), TAU * a, -0.75 * sin(Math.PI * t)] }));
  // heels knocked together out to one side
  const click = AIR({ spine: [-0.1, 0, -0.3], chest: [-0.12, 0, -0.26], head: [-0.1, 0, 0.3], aL: [0.9, 0.43, 0], fL: [0.66, 0.74, 0.1], aR: [0.5, 0.86, 0], fR: [-0.3, 0.95, 0], tL: [0.62, -0.7, 0.35], sL: [0.3, -0.7, -0.65], tR: [-0.3, -0.8, 0.52], sR: [0.66, -0.55, -0.51], pL: 1.1, pR: 1.1, gL: 0.1, gR: 0.1 });
  air('heel_click', 0.85, click, swing(1, 0.05, -0.2));
  // quick ones
  trick('snap_method', 0.5, [[0, reach], [0.45, method], [1, out]], swing(1, 0.35, -0.2), { stiffness: 2 });
  trick('snap_pike', 0.52, [[0, reach], [0.45, pikeShape], [1, out]], flipX(1), { stiffness: 2 });
  // ---- and more on the line
  const onLine = (name: string, d: number, shape: Pose, turn: (a: number, t: number) => Partial<Pose>) =>
    trick(name, d, [[0, rise], [0.3, held(shape)], [0.7, held(shape)], [1, rise]], turn);
  const lift = (a: number) => [0, 0.16 * sin(Math.PI * a), 0] as Vec3;
  onLine('line_lay_turn', 1.15, { ...layback, aL: [0.8, 0.45, -0.4], fL: [0.6, 0.66, -0.45] }, (a, t) => ({ hips: [-0.5 * sin(Math.PI * t), TAU * a, 0.2 * sin(Math.PI * t)] }));
  // over until he hangs head down under the fist, legs split, held, and on round
  const hang2: Pose = { ...splitShape, aL: [0.95, -0.2, -0.24], fL: [0.8, -0.5, -0.33], head: [-0.5, 0, 0] };
  trick('line_upend', 1.3, [[0, rise], [0.28, held(hang2)], [0.72, held({ ...hang2, tL: splitShape.tR, sL: splitShape.sR, tR: splitShape.tL, sR: splitShape.sL })], [1, rise]],
    (_, t) => ({ hips: [-TAU * curve([[0, 0], [0.32, 0.46], [0.66, 0.54], [1, 1]])(t), 0, 0], root: lift(t) }));
  onLine('line_method', 1.05, { ...method, aL: method.aL, fL: method.fL }, (a, t) => ({ hips: [0.3 * sin(Math.PI * t), TAU * a, 0], root: lift(a) }));
  onLine('line_toes', 1.0, { ...russian, aL: [0.7, 0.1, 0.71], fL: [0.66, 0.06, 0.75] }, (a) => ({ roll: TAU * a, root: lift(a) }));
  trick('line_scythe', 0.95, [[0, rise], [0.3, held(lunge)], [0.62, held({ ...lunge, tL: lunge.tR, sL: lunge.sR, tR: lunge.tL, sR: lunge.sL })], [1, rise]], (a) => ({ hips: [0, -TAU * a, 0.3 * sin(Math.PI * a)] }));
  onLine('line_attitude', 1.2, { ...attitude, aL: [0.96, 0.2, 0.2], fL: [0.8, 0.45, 0.4] }, (a, t) => ({ hips: [0, TAU * 2 * smooth(a), 0.2 * sin(Math.PI * t)] }));
  onLine('line_chair_turn', 1.2, { ...chair, aL: [0.95, 0.3, -0.1], fL: [0.7, 0.7, -0.1] }, (a, t) => ({ hips: [-0.4 * sin(Math.PI * t), TAU * a, 0] }));
  onLine('line_ring', 1.1, { ...ringShape, aL: [0.9, 0.3, -0.31], fL: [0.7, 0.5, -0.51] }, (a) => ({ roll: -TAU * a, root: lift(a) }));
  onLine('line_kip', 1.0, seat, (a) => ({ hips: [TAU * a, 0, 0], root: lift(a) }));
  onLine('line_coil', 1.15, coil, (a) => ({ hips: [-TAU * a, TAU * smooth((a - 0.2) / 0.6), 0], root: lift(a) }));

  // ---------------------------------------------------------------- fighting
  loop('guard', 1.4, (t) => {
    const b = wave(t, 2), s = wave(t), c = wave(t, 1, 0.25);
    return G({
      root: [0.025 * s, -0.11 + 0.022 * b, -0.02 + 0.02 * c], hips: [0.08, -0.34 + 0.05 * s, -0.02 * s], chest: [0.08 + 0.02 * b, -0.08 - 0.08 * s, 0.03 * s], head: [0.02, 0.3 + 0.03 * s, 0],
      aL: [0.3, -0.75 - 0.03 * b, 0.52 + 0.04 * c], fL: [-0.22, 0.74, 0.66 + 0.08 * s], aR: [0.36, -0.87 + 0.03 * b, 0.14], fR: [-0.26, 0.72, 0.66 - 0.07 * s],
      pR: 0.22 + 0.12 * b, pL: 0.04 * b,
    });
  }, { lag: 1.4 });
  const strike = (name: string, d: number, k: Keys) => keys(name, d, k, { stiffness: 2.3, lag: 0.45 });
  // jab: weight loads the back leg, the lead foot slides in, fist snaps and comes back
  strike('punch1', 0.34, [
    [0, GUARD],
    [0.18, G({ root: [-0.02, -0.14, -0.08], hips: [0.08, -0.5, 0], chest: [0.04, -0.24, 0], aL: [0.46, -0.8, 0.14], fL: [-0.3, 0.6, 0.74] })],
    [0.4, G({ root: [0.01, -0.13, 0.14], hips: [0.16, -0.62, 0], spine: [0.12, -0.1, 0], chest: [0.16, -0.42, -0.06], head: [-0.04, 0.95, 0.05], kL: [0.15, ANKLE, 0.38], aL: [0.02, -0.02, 1], fL: [-0.12, 0.05, 1], aR: [0.3, -0.8, 0.3], fR: [-0.4, 0.8, 0.4], pR: 0.5 })],
    [0.56, G({ root: [0.01, -0.13, 0.12], hips: [0.14, -0.56, 0], chest: [0.14, -0.36, -0.04], head: [-0.02, 0.85, 0], kL: [0.15, ANKLE, 0.38], aL: [0.08, -0.12, 0.99], fL: [-0.16, 0.12, 0.98], pR: 0.45 })],
    [0.8, G({ root: [0, -0.11, 0.02], aL: [0.34, -0.8, 0.46], fL: [-0.2, 0.7, 0.66], kL: [0.15, ANKLE, 0.28] })],
    [1, GUARD],
  ]);
  // cross: rear heel turns, hips drive, shoulders follow through past the target
  strike('punch2', 0.36, [
    [0, GUARD],
    [0.2, G({ root: [-0.04, -0.15, -0.1], hips: [0.08, -0.7, 0], chest: [0, -0.55, 0], head: [0.02, 0.95, 0], aR: [0.56, -0.62, -0.5], fR: [-0.08, 0.45, 0.86], aL: [0.2, -0.45, 0.85], fL: [-0.3, 0.55, 0.78] })],
    [0.4, G({ root: [0.04, -0.14, 0.16], hips: [0.14, 0.34, 0], spine: [0.14, 0.18, 0], chest: [0.2, 0.5, 0.06], head: [-0.06, -0.65, 0], kR: [0.2, ANKLE + 0.07, -0.18], pR: 0.8, yR: -0.05, aR: [-0.08, -0.03, 1], fR: [-0.16, 0.05, 1], aL: [0.5, -0.82, -0.05], fL: [-0.3, 0.75, 0.55] })],
    [0.58, G({ root: [0.05, -0.15, 0.15], hips: [0.14, 0.4, 0], chest: [0.2, 0.6, 0.06], head: [-0.04, -0.75, 0], kR: [0.2, ANKLE + 0.07, -0.18], pR: 0.8, yR: -0.05, aR: [-0.2, -0.14, 0.97], fR: [-0.34, 0.02, 0.94], aL: [0.55, -0.8, -0.1], fL: [-0.3, 0.75, 0.55] })],
    [0.82, G({ root: [0, -0.11, 0.02], hips: [0.08, -0.2, 0], chest: [0.08, 0, 0], head: [0.02, 0.22, 0] })],
    [1, GUARD],
  ]);
  // snap kick off a planted left leg: chamber, fire through the hips, recoil
  strike('kick', 0.46, [
    [0, GUARD],
    [0.22, G({ root: [0.06, -0.08, 0.04], hips: [-0.06, -0.1, -0.06], chest: [0.06, -0.2, 0.04], head: [0.05, 0.3, 0], kL: [0.1, ANKLE, 0.16], kR: [0.14, 0.52, 0.16], pR: 0.5, yL: 0.25, yR: 0.1, aL: [0.5, -0.7, 0.45], aR: [0.55, -0.82, -0.1] })],
    [0.43, G({ root: [0.05, -0.04, 0.1], hips: [-0.5, -0.45, -0.12], spine: [-0.08, 0, 0.05], chest: [0.04, 0.26, 0.08], head: [0.34, 0.34, -0.04], kL: [0.1, ANKLE, 0.16], kR: [0.07, 1.08, 0.86], pR: 0.55, yL: 0.8, yR: 0.1, aL: [0.8, -0.55, 0.2], fL: [0.2, 0.3, 0.93], aR: [0.7, -0.55, -0.45], fR: [0.5, -0.3, -0.2] })],
    [0.56, G({ root: [0.05, -0.05, 0.08], hips: [-0.42, -0.45, -0.1], chest: [0.06, 0.2, 0.06], head: [0.3, 0.34, 0], kL: [0.1, ANKLE, 0.16], kR: [0.08, 0.98, 0.78], pR: 0.5, yL: 0.8, aL: [0.8, -0.55, 0.2], aR: [0.7, -0.6, -0.4], fR: [0.5, -0.3, -0.2] })],
    [0.76, G({ root: [0.04, -0.1, 0.04], hips: [0, -0.3, -0.02], kL: [0.13, ANKLE, 0.2], kR: [0.18, 0.4, 0], pR: 0.6 })],
    [1, GUARD],
  ]);
  // uppercut: sink, then legs, hips and fist rise together and carry on up
  strike('uppercut', 0.52, [
    [0, GUARD],
    [0.24, G({ root: [-0.05, -0.36, -0.02], hips: [0.34, -0.6, 0], spine: [0.24, -0.1, 0.1], chest: [0.14, -0.4, 0.12], head: [-0.2, 0.9, 0], aR: [0.42, -0.9, -0.12], fR: [0.08, -0.45, 0.89], aL: [0.3, -0.6, 0.74], fL: [-0.3, 0.6, 0.74], pR: 0.4 })],
    [0.4, G({ root: [0.02, -0.02, 0.1], hips: [-0.08, 0.2, 0], spine: [-0.14, 0.14, -0.05], chest: [-0.14, 0.35, -0.1], head: [-0.2, -0.4, 0], aR: [0.02, 0.6, 0.8], fR: [-0.2, 0.96, 0.2], aL: [0.55, -0.8, -0.2], fL: [0, 0.2, 0.98], pL: 0.5, pR: 0.85, kR: [0.2, 0.2, -0.2] })],
    [0.6, G({ root: [0.02, 0.07, 0.1], hips: [-0.16, 0.34, 0], spine: [-0.22, 0.14, -0.05], chest: [-0.2, 0.4, -0.1], head: [-0.3, -0.45, 0], aR: [0.06, 0.96, 0.28], fR: [-0.14, 0.98, -0.14], aL: [0.6, -0.78, -0.2], pL: 0.8, pR: 1.0, kL: [0.14, 0.17, 0.22], kR: [0.19, 0.28, -0.14] })],
    [0.82, G({ root: [0, -0.2, 0.02], hips: [0.16, -0.2, 0], chest: [0.08, 0, 0], aR: [0.4, -0.8, 0.35], fR: [-0.2, 0.3, 0.93] })],
    [1, GUARD],
  ]);
  strike('airkick', 0.44, [
    [0, { ...tuckShape, spine: [0.3, 0, 0] }],
    [0.2, AIR({ hips: [0.2, 0.5, 0], chest: [0.1, 0.3, 0], head: [0.1, -0.3, 0], tR: [0.2, 0.1, 0.97], sR: [0.02, -0.98, -0.2], tL: [0.18, -0.2, 0.96], sL: [0.02, -0.9, -0.44], aL: [0.6, -0.4, 0.7], fL: [-0.2, 0.3, 0.93], aR: [0.7, -0.4, 0.6], fR: [0, 0.3, 0.95] })],
    [0.4, AIR({ hips: [-0.66, -0.45, 0.12], spine: [0.05, 0, 0], head: [0.55, 0.4, 0], tR: [0.1, -0.12, 1], sR: [0.04, -0.14, 1], tL: [0.24, -0.5, 0.5], sL: [0.02, -0.5, -0.86], aL: [0.92, 0.3, 0.1], fL: [0.7, 0.66, 0.24], aR: [0.8, -0.35, -0.5], fR: [0.7, -0.2, -0.3], pR: 0.6 })],
    [0.62, AIR({ hips: [-0.6, -0.55, 0.12], head: [0.5, 0.45, 0], tR: [0.1, -0.18, 0.98], sR: [0.04, -0.24, 0.97], tL: [0.24, -0.6, 0.45], sL: [0.02, -0.5, -0.86], aL: [0.9, 0.4, 0.05], fL: [0.7, 0.7, 0.2], aR: [0.82, -0.3, -0.5], fR: [0.7, 0, -0.4] })],
    [1, floating],
  ]);
  strike('charge', 0.62, [
    [0, GUARD],
    [0.3, G({ root: [-0.06, -0.24, -0.14], hips: [0.1, -0.8, 0], spine: [0.1, -0.1, 0], chest: [0, -0.75, 0.06], head: [0.04, 1.1, 0], aR: [0.72, -0.3, -0.62], fR: [0.1, 0.15, 0.98], aL: [0.1, -0.1, 1], fL: [-0.3, 0.2, 0.93], gL: 0.2, oL: 1 })],
    [0.52, G({ root: [0.05, -0.2, 0.24], hips: [0.22, 0.4, 0], spine: [0.2, 0.18, 0], chest: [0.3, 0.6, 0.05], head: [-0.14, -0.8, 0], kL: [0.15, ANKLE, 0.46], kR: [0.22, ANKLE + 0.08, -0.2], pR: 0.9, yR: -0.05, aR: [-0.06, -0.06, 1], fR: [-0.12, 0, 1], aL: [0.65, -0.72, -0.24], fL: [0.2, -0.4, 0.89] })],
    [0.74, G({ root: [0.05, -0.2, 0.22], hips: [0.22, 0.44, 0], chest: [0.3, 0.66, 0.05], head: [-0.12, -0.85, 0], kL: [0.15, ANKLE, 0.46], kR: [0.22, ANKLE + 0.08, -0.2], pR: 0.9, yR: -0.05, aR: [-0.1, -0.1, 0.99], fR: [-0.18, -0.02, 0.98], aL: [0.65, -0.72, -0.24] })],
    [1, GUARD],
  ]);
  keys('burst', 0.9, [
    [0, GUARD],
    [0.32, { ...SQUAT, root: [0, -0.46, -0.06], spine: [0.4, 0, 0], head: [-0.1, 0, 0], aL: [0.3, -0.6, 0.74], fL: [-0.82, 0.3, 0.5], aR: [0.3, -0.62, 0.72], fR: [-0.8, 0.45, 0.4], gL: 1.4, gR: 1.4 }],
    [0.52, P({ root: [0, 0.03, 0.02], spine: [-0.28, 0, 0], chest: [-0.3, 0, 0], head: [-0.4, 0, 0], kL: [0.26, ANKLE + 0.06, 0.04], kR: [0.26, ANKLE + 0.06, -0.06], pL: 0.5, pR: 0.5, aL: [0.96, 0.28, 0.05], fL: [0.94, 0.34, 0.1], aR: [0.96, 0.28, 0.05], fR: [0.94, 0.34, 0.1], gL: 0.05, gR: 0.05, oL: 1.3, oR: 1.3 })],
    [0.76, P({ root: [0, -0.06, 0], spine: [-0.18, 0, 0], head: [-0.2, 0, 0], kL: [0.26, ANKLE, 0.04], kR: [0.26, ANKLE, -0.06], aL: [0.95, 0.15, 0.1], fL: [0.93, 0.3, 0.2], aR: [0.95, 0.15, 0.1], fR: [0.93, 0.3, 0.2], oL: 1.1, oR: 1.1 })],
    [1, GUARD],
  ], { stiffness: 1.6 });
  // duck and spring aside
  keys('dodge', 0.5, [
    [0, GUARD],
    [0.24, G({ root: [0.12, -0.38, -0.02], hips: [0.3, -0.3, 0.45], spine: [0.14, 0, 0.3], chest: [0.1, 0.1, 0.22], head: [-0.2, 0.3, -0.45], kL: [0.34, ANKLE, 0.14], kR: [0.1, 0.16, -0.14], pR: 0.8, aL: [0.9, -0.1, 0.4], fL: [0.2, 0.5, 0.84], aR: [0.5, -0.82, 0.3] })],
    [0.55, G({ root: [-0.06, -0.3, 0], hips: [0.26, -0.5, -0.26], spine: [0.12, 0, -0.18], chest: [0.08, -0.1, -0.12], head: [-0.15, 0.4, 0.26], kL: [0.16, 0.2, 0.1], pL: 0.5, kR: [0.3, ANKLE, -0.3], aL: [0.6, -0.75, 0.3], aR: [0.9, -0.35, -0.2], fR: [0.3, 0.3, 0.9] })],
    [0.8, G({ root: [0, -0.16, -0.01], hips: [0.14, -0.36, -0.04] })],
    [1, GUARD],
  ], { stiffness: 1.8, lag: 0.6 });
  // finisher: coil, leap with a turning kick, land and settle
  keys('finisher', 1.3, [
    [0, GUARD],
    [0.16, G({ root: [-0.04, -0.4, -0.06], hips: [0.34, -0.9, 0], spine: [0.24, -0.2, 0], chest: [0.1, -0.5, 0], head: [-0.2, 1.1, 0], aR: [0.8, -0.4, -0.4], fR: [0.6, -0.1, 0.4], aL: [0.3, -0.7, 0.65] })],
    [0.36, AIR({ root: [0, 0.34, 0], hips: [-0.2, 1.3, 0.1], tL: [0.2, -0.2, 0.95], sL: [0, -0.9, -0.44], tR: [0.2, -0.55, 0.8], sR: [0, -0.6, -0.8], aL: [0.9, 0.45, 0], fL: [0.6, 0.8, 0.1], aR: [0.9, 0.4, -0.2], fR: [0.7, 0.7, 0], head: [0, 0.3, 0] })],
    [0.54, AIR({ root: [0, 0.3, 0.22], hips: [-0.55, 3.55, 0.25], spine: [-0.2, 0, 0], head: [0.35, 0.2, 0], tR: [0.08, 0.16, 0.98], sR: [0.02, 0.12, 0.99], tL: [0.3, -0.7, -0.64], sL: [0, -0.36, -0.93], aL: [0.9, 0.2, 0.3], fL: [0.6, 0.6, 0.4], aR: [0.75, -0.45, -0.5], fR: [0.7, -0.2, -0.4], pR: 0.7 })],
    [0.72, P({ root: [0, -0.46, 0.02], hips: [0.42, 5.7, 0], spine: [0.24, 0, 0], head: [-0.3, 0, 0], kL: [0.28, ANKLE, 0.18], kR: [0.28, ANKLE + 0.02, -0.22], aL: [0.9, -0.3, -0.25], fL: [0.7, -0.4, 0.3], aR: [0.6, -0.7, 0.4], fR: [0.2, -0.6, 0.77] })],
    [1, G({ hips: [0.08, TAU - 0.34, 0] })],
  ], { stiffness: 1.7, lag: 0.5 });
  keys('victory', 2.2, [
    [0, stand({})],
    [0.22, { ...SQUAT, root: [0, -0.3, -0.06] }],
    [0.42, stand({ root: [0.05, 0.02, 0], chest: [-0.14, 0.2, -0.05], head: [-0.15, -0.2, 0.08], aR: [0.55, 0.75, 0.25], fR: [-0.15, 1, 0.2], aL: [0.75, -0.65, -0.1], fL: [-0.7, -0.55, 0.4], gR: 1.3 })],
    [1, stand({ root: [0.045, -0.02, 0], hips: [0, 0, -0.06], chest: [-0.1, 0.15, -0.02], aR: [0.55, 0.65, 0.25], fR: [-0.15, 1, 0.25], aL: [0.75, -0.65, -0.1], fL: [-0.7, -0.55, 0.4], gR: 1.3 })],
  ]);
  // struck: head whips back first, the body folds after it, a foot steps back to save it
  keys('hurt', 0.42, [
    [0, GUARD],
    [0.2, G({ root: [0.03, -0.1, -0.16], hips: [-0.16, -0.2, 0.08], spine: [-0.34, 0.24, 0.06], chest: [-0.26, 0.34, 0.08], neck: [-0.3, 0.1, 0.1], head: [-0.5, 0.2, 0.3], aL: [0.85, -0.3, 0.42], fL: [0.4, 0.5, 0.75], aR: [0.92, -0.35, -0.16], fR: [0.6, 0.1, 0.4], gL: 0.5, gR: 0.5, oL: 1, oR: 1, kR: [0.22, ANKLE + 0.06, -0.3] })],
    [0.5, G({ root: [0.02, -0.17, -0.2], hips: [0.1, -0.3, 0.04], spine: [0.1, 0.1, 0], chest: [0.12, 0.14, 0], head: [0.2, 0.2, 0.1], aL: [0.55, -0.75, 0.38], aR: [0.6, -0.8, 0], kR: [0.24, ANKLE, -0.38], pR: 0.1 })],
    [1, GUARD],
  ], { stiffness: 1.7, lag: 0.8 });
  const lying = P({ root: [0, -0.86, -0.3], hips: [-1.54, 0, 0], head: [0.24, 0.3, 0], aL: [1, -0.2, -0.15], fL: [1, 0.1, -0.1], aR: [0.9, -0.5, -0.15], fR: [0.8, -0.4, 0], tL: [0.2, -1, 0.04], sL: [0.02, -1, -0.02], tR: [0.14, -0.82, 0.55], sR: [0, -0.9, -0.44], gL: 0.3, gR: 0.3 });
  keys('knockdown', 0.85, [
    [0, GUARD],
    [0.2, P({ root: [0, -0.1, -0.14], hips: [-0.42, 0.14, 0], spine: [-0.3, 0, 0], head: [-0.45, 0, 0], aL: [0.85, 0.3, 0.42], fL: [0.5, 0.8, 0.3], aR: [0.85, 0.2, 0.46], fR: [0.5, 0.75, 0.42], kL: [0.16, ANKLE + 0.04, 0.2], kR: [0.2, ANKLE + 0.02, -0.14], pL: -0.2 })],
    [0.46, P({ root: [0, -0.42, -0.24], hips: [-1.1, 0.06, 0], spine: [0.1, 0, 0], head: [0.4, 0, 0], aL: [0.82, 0.5, 0.26], fL: [0.6, 0.75, 0.25], aR: [0.82, 0.42, 0.36], fR: [0.55, 0.7, 0.45], tL: [0.22, -0.3, 0.93], sL: [0.02, -0.9, -0.44], tR: [0.2, -0.55, 0.81], sR: [0.02, -0.8, -0.6] })],
    [0.66, { ...lying, root: [0, -0.88, -0.3], head: [0.05, 0.2, 0], tL: [0.2, -0.75, 0.66], sL: [0.02, -0.94, -0.34], aL: [0.96, 0.18, 0.2] }],
    [0.82, { ...lying, root: [0, -0.82, -0.3], head: [0.36, 0.3, 0], tL: [0.2, -0.9, 0.4] }],
    [1, lying],
  ], { stiffness: 1.3 });
  keys('getup', 0.95, [
    [0, lying],
    [0.22, P({ root: [0, -0.8, -0.24], hips: [-1.3, 0, 0], spine: [0.2, 0, 0], head: [0.5, 0, 0], tL: [0.28, -0.15, 0.95], sL: [0.02, -0.95, -0.3], tR: [0.28, -0.25, 0.93], sR: [0.02, -0.95, -0.3], aL: [0.55, -0.6, -0.58], fL: [0.3, -0.85, -0.4], aR: [0.55, -0.6, -0.58], fR: [0.3, -0.85, -0.4] })],
    [0.5, P({ root: [0, -0.56, -0.12], hips: [0.2, -0.3, 0], spine: [0.5, 0, 0], head: [-0.1, 0.1, 0], kL: [0.2, ANKLE, 0.14], kR: [0.26, ANKLE + 0.08, -0.2], pR: 0.8, hR: [0.22, 0.1, 0.3], aL: [0.6, -0.3, 0.74], fL: [0.2, -0.2, 0.96], gR: 0.1 })],
    [0.74, G({ root: [0, -0.28, -0.04], hips: [0.24, -0.34, 0], spine: [0.2, 0, 0] })],
    [1, GUARD],
  ]);
  keys('shoot', 0.9, [
    [0, stand({})],
    [0.3, stand({ chest: [0.04, -0.14, 0], aR: [0.5, -0.7, -0.5], fR: [0.1, -0.2, 0.97] })],
    [0.48, P({ root: [0, -0.12, 0.06], hips: [0.05, 0.2, 0], chest: [0.05, 0.4, 0], head: [0, -0.5, 0], aR: [0.05, 0, 1], fR: [-0.08, 0.02, 1], aL: [0.4, -0.85, 0.2], kL: [0.17, ANKLE, 0.18], kR: [0.19, ANKLE, -0.18] })],
    [0.72, P({ root: [0, -0.12, 0.02], chest: [-0.08, 0.3, 0], head: [0, -0.4, 0], aR: [0.05, 0.2, 0.98], fR: [-0.08, 0.34, 0.94], aL: [0.4, -0.85, 0.2], kL: [0.17, ANKLE, 0.18], kR: [0.19, ANKLE, -0.18] })],
    [1, stand({})],
  ]);
  keys('camo', 0.55, [
    [0, stand({})],
    [0.45, stand({ root: [0, -0.18, 0], spine: [0.22, 0, 0], head: [0.3, 0, 0], aL: [0.2, -0.6, 0.77], fL: [-0.85, 0.45, 0.28], aR: [0.2, -0.6, 0.77], fR: [-0.85, 0.3, 0.42] })],
    [1, stand({})],
  ]);
  // (a second clip of a name would quietly take the first one's place in the game)
  const twice = clips.find((c, i) => clips.findIndex((d) => d.name === c.name) !== i);
  if (twice) throw new Error(`two clips are called ${twice.name}`);
  return clips;
}


