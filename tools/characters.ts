// Original character designs: palettes, costume colour zones and accessories.
import { HAND_END_L, bonePos, type Vec3 } from '../src/character/rig';
import { bodyPrims, musclePrims, makeBody, merge, splitByField, rigid, decal, side, type Build, type Surface } from './body';
import { cone, ellipsoid } from './sdf';

export interface Part { surface: Surface; color: (tri: number, c: Vec3) => string; glow?: boolean }

const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** parameter along a limb segment plus distance from its axis */
function along(p: Vec3, a: Vec3, b: Vec3): { t: number; d: number } {
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2;
  const c = Math.max(0, Math.min(1, t));
  return { t, d: dist3(p, [a[0] + ab[0] * c, a[1] + ab[1] * c, a[2] + ab[2] * c]) };
}

interface Regions { arm: boolean; armT: number; fore: boolean; foreT: number; hand: boolean; head: boolean; leg: boolean }
function regions(p: Vec3): Regions {
  const q: Vec3 = [Math.abs(p[0]), p[1], p[2]];
  const up = along(q, bonePos('upperArmL'), bonePos('foreArmL'));
  const fo = along(q, bonePos('foreArmL'), bonePos('handL'));
  const hd = along(q, bonePos('handL'), HAND_END_L);
  const armX = 0.178 + Math.max(0, 1.3 - p[1]) * 0.2;
  const isArm = q[0] > armX && p[1] < 1.47 && p[1] > 0.75;
  const hand = isArm && fo.t > 0.985 && hd.d < 0.08;
  const fore = isArm && !hand && fo.d < up.d;
  return { arm: isArm, armT: up.t, fore, foreT: fo.t, hand, head: p[1] > 1.515 && !isArm, leg: p[1] < 0.93 && !isArm };
}

export interface Palette {
  suit: string; jacket: string; accent: string; dark: string; emblem: string; glow: string; lens: string;
}

export const HERO: Palette = {
  suit: '#1b1f4e', jacket: '#0f9c97', accent: '#f0a01c', dark: '#0d0e24', emblem: '#fff0c2', glow: '#7dffe0', lens: '#ffd257',
};
export const ECHO: Palette = {
  suit: '#d9d3c4', jacket: '#4a2f78', accent: '#9bd43a', dark: '#171221', emblem: '#4a2f78', glow: '#c6ff3d', lens: '#c6ff3d',
};

/** Swift (bird) silhouette, the hero's own emblem, centred on (0,0), width 2. */
const SWIFT: [number, number][] = [
  [0, 0.34], [0.13, 0.2], [0.34, 0.3], [0.68, 0.42], [1.0, 0.3], [0.66, 0.2], [0.4, 0.02], [0.2, -0.14],
  [0.13, -0.22], [0.3, -0.72], [0, -0.42], [-0.3, -0.72], [-0.13, -0.22], [-0.2, -0.14], [-0.4, 0.02],
  [-0.66, 0.2], [-1.0, 0.3], [-0.68, 0.42], [-0.34, 0.3], [-0.13, 0.2],
];
const emblemAt = (w: number, y: number): [number, number][] => SWIFT.map(([x, v]) => [x * w, y + v * w]);

export function heroParts(pal: Palette, variant: 'hero' | 'echo'): Part[] {
  const build: Build = { girth: 1.02, shoulders: 1.1, legs: 1.02 };
  const prims = [...bodyPrims(build), ...musclePrims()];
  const body = makeBody(build, 1, prims);

  const torso = (p: Vec3) => Math.abs(p[0]) < 0.2 && p[1] > 0.98 && p[1] < 1.5;
  /** swept-wing chevron: rises from the sternum towards both shoulders */
  const wing = (p: Vec3) => p[1] - (1.245 + Math.abs(p[0]) * 0.85);
  const flank = (p: Vec3) => Math.abs(p[0]) - (0.06 + Math.max(0, p[1] - 0.99) * 0.34);
  const bootTop = (p: Vec3) => p[1] - (0.34 + (p[2] > 0 ? p[2] * 0.9 : 0));
  const headStripe = (p: Vec3) => Math.abs(p[0]) - 0.019;
  const thighStripe = (p: Vec3) => Math.abs(p[2] + 0.004) - 0.022;

  const cuts: ((p: Vec3) => number)[] = [
    (p) => (torso(p) ? wing(p) - 0.036 : -1),
    (p) => (torso(p) ? wing(p) + 0.006 : -1),
    (p) => (torso(p) ? wing(p) + 0.03 : -1),
    (p) => (torso(p) && p[1] < 1.22 ? flank(p) : -1),
    (p) => p[1] - 0.975, (p) => p[1] - 0.945,
    (p) => (p[1] < 0.6 && Math.abs(p[0]) < 0.3 ? bootTop(p) : -1),
    (p) => (p[1] < 0.6 && Math.abs(p[0]) < 0.3 ? bootTop(p) + 0.028 : -1),
    (p) => p[1] - 0.035,
    (p) => (regions(p).arm ? along([Math.abs(p[0]), p[1], p[2]], bonePos('foreArmL'), bonePos('handL')).t - 0.28 : -1),
    (p) => (regions(p).arm ? along([Math.abs(p[0]), p[1], p[2]], bonePos('foreArmL'), bonePos('handL')).t - 0.4 : -1),
    (p) => (regions(p).leg && p[1] > 0.3 ? thighStripe(p) : -1),
    (p) => (p[1] > 1.55 ? headStripe(p) : -1),
  ];
  for (const f of cuts) splitByField(body, f);

  const color = (_: number, c: Vec3): string => {
    const [x, y, z] = c;
    const r = regions(c);
    if (r.hand) return pal.jacket;
    if (r.arm) {
      if (r.fore && r.foreT > 0.4) return pal.jacket;
      if (r.fore && r.foreT > 0.28) return pal.accent;
      return pal.suit;
    }
    if (r.head) return y > 1.6 && Math.abs(x) < 0.019 ? pal.jacket : pal.suit;
    if (y < 0.035) return pal.accent;
    if (Math.abs(x) < 0.3 && y < 0.6 && bootTop(c) < -0.028) return pal.jacket;
    if (Math.abs(x) < 0.3 && y < 0.6 && bootTop(c) < 0) return pal.accent;
    if (y < 0.945) {
      return y > 0.3 && Math.abs(thighStripe(c) + 0.011) < 0.011 && Math.abs(x) > 0.135 - (0.93 - y) * 0.05 ? pal.jacket : pal.suit;
    }
    if (y < 0.975) return pal.accent;
    if (torso(c)) {
      const w = wing(c);
      if (w > -0.006 && w < 0.036) return pal.jacket;
      if (w > -0.03 && w <= -0.006) return pal.accent;
      if (y < 1.22 && flank(c) > 0) return pal.dark;
    }
    return pal.suit;
  };
  const parts: Part[] = [{ surface: body, color }];
  const flat = (surface: Surface, c: string, glow = false) => parts.push({ surface, color: () => c, glow });

  // emblem front and back
  flat(decal(prims, body, emblemAt(0.062, 1.362), 1, 0.0052), pal.emblem);
  flat(decal(prims, body, emblemAt(0.12, 1.35), -1, 0.0052), pal.emblem);

  // one continuous swept visor (no separate eye lenses)
  const visor: [number, number][] = [
    [-0.072, 1.708], [-0.04, 1.69], [0, 1.674], [0.04, 1.69], [0.072, 1.708],
    [0.062, 1.67], [0.032, 1.659], [0, 1.642], [-0.032, 1.659], [-0.062, 1.67],
  ];
  const grow = (k: number): [number, number][] => visor.map(([x, y]) => [x * k, 1.675 + (y - 1.675) * k]);
  flat(decal(prims, body, grow(1.17), 1, 0.0035, 0.0028), pal.dark);
  flat(decal(prims, body, visor, 1, 0.0065, 0.0028), pal.lens, true);

  // swift-tail crest sweeping back from the crown
  flat(rigid([
    cone('head', [0, 1.76, 0.055], [0, 1.815, -0.035], 0.014, 0.03, 0.012, 0.45, 1),
    cone('head', [0, 1.815, -0.035], [0, 1.8, -0.185], 0.03, 0.003, 0.012, 0.45, 1),
    cone('head', [0, 1.77, -0.04], [0, 1.73, -0.15], 0.022, 0.003, 0.012, 0.45, 1),
  ], 0.005, 'head', 2, 0.0065), pal.accent);

  // shoulder fins and wrist launchers (the tether is fired from these)
  for (const s of [1, -1]) {
    const sfx = s > 0 ? 'L' : 'R';
    flat(rigid([cone(`upperArm${sfx}`, [0.195 * s, 1.462, -0.02], [0.295 * s, 1.475, -0.085], 0.026, 0.002, 0.01, 1, 0.6)], 0.005, `upperArm${sfx}`, 1, 0.0065), pal.jacket);
    const e = side(bonePos('foreArmL'), s), w = side(bonePos('handL'), s);
    const at = (t: number, o = 0): Vec3 => [e[0] + (w[0] - e[0]) * t + o * s, e[1] + (w[1] - e[1]) * t + o * 0.45, e[2] + (w[2] - e[2]) * t];
    flat(rigid([cone(`foreArm${sfx}`, at(0.55, 0.036), at(0.93, 0.024), 0.021, 0.018, 0.008)], 0.006, `foreArm${sfx}`, 1, 0.008), pal.accent);
    flat(rigid([cone(`foreArm${sfx}`, at(0.62, 0.058), at(0.84, 0.048), 0.0075, 0.0075, 0.002)], 0.004, `foreArm${sfx}`, 1), pal.glow, true);
  }

  if (variant === 'echo') {
    // breathing mask and shoulder shards make the rival's silhouette distinct
    flat(rigid([
      ellipsoid('head', [0, 1.608, 0.078], [0.056, 0.038, 0.045], 0.01),
      cone('head', [0.04, 1.61, 0.09], [0.088, 1.635, 0.03], 0.016, 0.012, 0.01),
      cone('head', [-0.04, 1.61, 0.09], [-0.088, 1.635, 0.03], 0.016, 0.012, 0.01),
    ], 0.006, 'head', 2, 0.008), pal.dark);
    for (const s of [1, -1]) {
      const sfx = s > 0 ? 'L' : 'R';
      flat(rigid([
        cone(`upperArm${sfx}`, [0.18 * s, 1.44, -0.01], [0.31 * s, 1.58, -0.05], 0.034, 0.003, 0.01),
        cone(`upperArm${sfx}`, [0.21 * s, 1.42, -0.02], [0.35 * s, 1.49, -0.09], 0.028, 0.003, 0.01),
      ], 0.006, `upperArm${sfx}`, 1, 0.007), pal.accent);
    }
  }
  return parts;
}

/** "Correctors": faceless editor-agents in ink coats. */
export function correctorParts(kind: 'grunt' | 'brute'): Part[] {
  const brute = kind === 'brute';
  const build: Build = brute ? { girth: 1.38, shoulders: 1.22, legs: 1.25 } : { girth: 0.98, shoulders: 1.0, legs: 0.94 };
  const body = makeBody(build, 0.72);
  const ink = brute ? '#3a1f2e' : '#232a3d', paper = '#e9e2cf', mark = brute ? '#ff9f1c' : '#ff4f87';
  splitByField(body, (p) => p[1] - 1.53);
  splitByField(body, (p) => p[1] - 0.99);
  splitByField(body, (p) => p[1] - 0.93);
  splitByField(body, (p) => p[1] - 0.3);
  splitByField(body, (p) => (p[1] > 0.95 && p[1] < 1.5 && Math.abs(p[0]) < 0.2 ? Math.abs(p[0]) - (p[1] - 0.93) * 0.16 : -1));
  const color = (_: number, c: Vec3): string => {
    const [x, y, z] = c;
    const r = regions(c);
    if (r.hand) return paper;
    if (r.arm) return r.fore && r.foreT > 0.75 ? mark : ink;
    if (y > 1.53) return paper;
    if (y < 0.3) return '#15161f';
    if (y > 0.93 && y < 0.99) return mark;
    if (y > 0.95 && z > 0.02 && Math.abs(x) < (y - 0.93) * 0.16) return paper;
    return ink;
  };
  const parts: Part[] = [{ surface: body, color }];
  const flat = (surface: Surface, c: string, glow = false) => parts.push({ surface, color: () => c, glow });
  // monocle mask: one big ring "eye" with a proof-reader's slash
  const ring = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2;
    ring.push(cone('head', [Math.cos(a) * 0.045, 1.668 + Math.sin(a) * 0.045, 0.108], [Math.cos(b) * 0.045, 1.668 + Math.sin(b) * 0.045, 0.108], 0.0085, 0.0085, 0.006));
  }
  flat(rigid(ring, 0.0055, 'head', 1, 0.007), '#15161f');
  flat(rigid([ellipsoid('head', [0, 1.668, 0.104], [0.018, 0.018, 0.012], 0.002)], 0.004, 'head', 1), mark, true);
  flat(rigid([cone('head', [-0.07, 1.6, 0.1], [0.075, 1.75, 0.092], 0.006, 0.006, 0.002)], 0.004, 'head', 1), mark, true);
  // coat tails
  const tails = merge(
    rigid([cone('hips', [0.07, 0.98, -0.085 * build.girth], [0.13, 0.55, -0.15], 0.06, 0.012, 0.02, 1.5, 0.35)], 0.01, 'hips', 1, 0.016),
    rigid([cone('hips', [-0.07, 0.98, -0.085 * build.girth], [-0.13, 0.55, -0.15], 0.06, 0.012, 0.02, 1.5, 0.35)], 0.01, 'hips', 1, 0.016),
  );
  flat(tails, ink);
  if (brute) {
    for (const s of [1, -1]) {
      const sfx = s > 0 ? 'L' : 'R';
      const e = side(bonePos('foreArmL'), s), w = side(bonePos('handL'), s);
      flat(rigid([cone(`foreArm${sfx}`, e, w, 0.075, 0.09, 0.02)], 0.011, `foreArm${sfx}`, 1, 0.016), '#4a4f66');
      flat(rigid([ellipsoid(`upperArm${sfx}`, [0.25 * s, 1.44, -0.01], [0.11, 0.075, 0.11], 0.02)], 0.011, `upperArm${sfx}`, 1, 0.016), mark);
    }
  }
  return parts;
}
