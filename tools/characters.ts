// Original character designs: palettes, costume colour zones and accessories.
import { HAND_END_L, bonePos, type Vec3 } from '../src/character/rig';
import { bodyPrims, musclePrims, makeBody, merge, splitByField, rigid, decal, side, type Build, type Surface } from './body';
import { cone, ellipsoid } from './sdf';

export interface Part { surface: Surface; color: (tri: number, c: Vec3) => string; glow?: boolean; group?: 'mask' | 'face' }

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
  graphite: string; navy: string; violet: string; seam: string; accent: string; emblemA: string; emblemB: string; mask: string; plate: string;
}

export const HERO: Palette = {
  graphite: '#2b2d38', navy: '#1d2a52', violet: '#46297a', seam: '#0c0b14', accent: '#ffa62b', emblemA: '#a98bff', emblemB: '#ffa62b',
  mask: '#1c1d28', plate: '#0e0e18',
};
export const ECHO: Palette = {
  graphite: '#d6d1c6', navy: '#b9b2c4', violet: '#6b2f66', seam: '#1b1222', accent: '#b6ff3a', emblemA: '#6b2f66', emblemB: '#b6ff3a',
  mask: '#e4ded0', plate: '#1b1222',
};

const SKIN = '#8a5236', LIPS = '#8f4f49', HAIR = '#181210';

type Poly = [number, number][];
const mirrorPoly = (p: Poly): Poly => p.map(([x, y]) => [-x, y] as [number, number]).reverse();
/** signed distance to a polygon in XY, negative inside */
function sdPoly(poly: Poly, x: number, y: number): number {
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

interface Panel { poly: Poly; face: 1 | -1; color: keyof Palette; line?: keyof Palette }

/** Construction panels of the suit, drawn in front/back projection. */
function suitPanels(): Panel[] {
  const out: Panel[] = [];
  const pair = (poly: Poly, face: 1 | -1, color: keyof Palette, line?: keyof Palette) => {
    out.push({ poly, face, color, line }, { poly: mirrorPoly(poly), face, color, line });
  };
  // front: chest plates converge on the emblem, segmented core, hip and leg guards
  pair([[0.012, 1.425], [0.135, 1.43], [0.155, 1.35], [0.11, 1.262], [0.035, 1.245], [0.018, 1.3]], 1, 'navy', 'accent');
  pair([[0.02, 1.228], [0.088, 1.24], [0.078, 1.178], [0.018, 1.17]], 1, 'graphite');
  pair([[0.016, 1.158], [0.072, 1.165], [0.062, 1.108], [0.016, 1.1]], 1, 'graphite');
  pair([[0.014, 1.088], [0.06, 1.095], [0.04, 1.015], [0.012, 0.995]], 1, 'graphite');
  pair([[0.105, 1.235], [0.19, 1.3], [0.17, 1.12], [0.12, 0.99], [0.082, 1.02], [0.098, 1.13]], 1, 'violet');
  pair([[0.02, 0.975], [0.17, 1.0], [0.16, 0.93], [0.03, 0.885]], 1, 'navy', 'accent');
  pair([[0.05, 0.855], [0.165, 0.9], [0.155, 0.66], [0.115, 0.56], [0.072, 0.69]], 1, 'navy');
  pair([[0.14, 0.93], [0.2, 0.93], [0.17, 0.56], [0.145, 0.56], [0.158, 0.75]], 1, 'violet', 'accent');
  pair([[0.07, 0.47], [0.11, 0.51], [0.155, 0.47], [0.135, 0.22], [0.105, 0.19], [0.085, 0.28]], 1, 'navy');
  // back: shoulder yoke, spine segments, lumbar and legs
  pair([[0.018, 1.455], [0.15, 1.43], [0.165, 1.34], [0.07, 1.3], [0.018, 1.36]], -1, 'violet', 'accent');
  pair([[0.07, 1.285], [0.17, 1.32], [0.13, 1.12], [0.055, 1.07], [0.06, 1.2]], -1, 'navy');
  out.push({ poly: [[-0.022, 1.25], [0.022, 1.25], [0.018, 1.19], [-0.018, 1.19]], face: -1, color: 'graphite' });
  out.push({ poly: [[-0.022, 1.175], [0.022, 1.175], [0.017, 1.115], [-0.017, 1.115]], face: -1, color: 'graphite' });
  out.push({ poly: [[-0.02, 1.1], [0.02, 1.1], [0.012, 1.02], [-0.012, 1.02]], face: -1, color: 'graphite' });
  pair([[0.03, 0.82], [0.15, 0.86], [0.14, 0.62], [0.075, 0.6]], -1, 'navy');
  pair([[0.078, 0.46], [0.15, 0.46], [0.128, 0.26], [0.1, 0.24]], -1, 'violet', 'accent');
  return out;
}

/** the rift emblem: one shard split by a jagged tear, halves slightly offset */
const RIFT_L: Poly = [[-0.062, 1.388], [-0.006, 1.402], [-0.022, 1.362], [-0.002, 1.352], [-0.02, 1.296], [-0.04, 1.342]];
const RIFT_R: Poly = [[0.062, 1.372], [0.008, 1.392], [-0.008, 1.358], [0.012, 1.348], [-0.004, 1.282], [0.036, 1.33]];
/** the mask optic: an asymmetric tear of light crossing both eyes */
const OPTIC: Poly = [[-0.07, 1.694], [-0.02, 1.678], [-0.006, 1.69], [0.012, 1.672], [0.072, 1.7], [0.064, 1.684], [0.012, 1.656], [-0.006, 1.674], [-0.022, 1.662], [-0.06, 1.676]];
const FACEPLATE: Poly = [[-0.05, 1.738], [0.05, 1.738], [0.082, 1.7], [0.072, 1.64], [0.03, 1.588], [-0.03, 1.588], [-0.072, 1.64], [-0.082, 1.7]];

const scalePoly = (p: Poly, k: number, cy: number): Poly => p.map(([x, y]) => [x * k, cy + (y - cy) * k]);

function curlyHair(): Surface {
  // small overlapping knots scattered over the scalp read as short tight curls
  let seed = 17;
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const prims = [ellipsoid('head', [0, 1.722, -0.018], [0.09, 0.062, 0.093], 0.012)];
  const n = 230;
  for (let i = 0; i < n; i++) {
    const v = (i + 0.5) / n, phi = Math.acos(1 - v * 1.25), th = i * 2.399963;
    const x = Math.sin(phi) * Math.cos(th), y = Math.cos(phi), z = Math.sin(phi) * Math.sin(th);
    if (z > 0.45 && y < 0.62) continue; // keep the forehead clear
    if (z > -0.35 && y < 0.02) continue; // and the ears
    const fade = y > 0.45 ? 1 : 0.7;
    const c: Vec3 = [x * 0.092 * (1 + (rand() - 0.5) * 0.06), 1.702 + y * 0.092 + (y > 0.6 ? 0.006 : 0), -0.012 + z * 0.1];
    prims.push(ellipsoid('head', c, [0.0125 * fade, 0.0125 * fade, 0.0125 * fade], 0.004));
  }
  return rigid(prims, 0.0052, 'head', 1, 0.0075);
}

export function heroParts(pal: Palette, variant: 'hero' | 'echo'): Part[] {
  const build: Build = { girth: 0.99, shoulders: 1.17, legs: 0.91 };
  const prims = [
    ...bodyPrims(build), ...musclePrims(),
    // male V-taper: solid waist, trapezius and a stronger neck and jaw
    ...[1, -1].flatMap((s) => [
      ellipsoid('spine', [0.078 * s, 1.09, -0.004], [0.056, 0.115, 0.072], 0.04),
      cone('chest', [0.03 * s, 1.515, -0.02], [0.16 * s, 1.43, -0.02], 0.036, 0.038, 0.035),
      ellipsoid('head', [0.042 * s, 1.618, 0.038], [0.034, 0.03, 0.04], 0.022),
    ]),
    cone('neck', [0, 1.43, -0.012], [0, 1.57, -0.006], 0.058, 0.052, 0.025),
  ];
  const body = makeBody(build, 1, prims);
  const panels = suitPanels();
  const LINE = 0.0055;

  const onSide = (p: Vec3, face: 1 | -1) => (p[2] + 0.005) * face > 0 && !regions(p).arm && p[1] < 1.5;
  const cuts: ((p: Vec3) => number)[] = [
    (p) => p[1] - 1.515, // head / neck boundary
    (p) => p[1] - 0.17,
    (p) => p[1] - 0.04,
    (p) => (regions(p).arm ? along([Math.abs(p[0]), p[1], p[2]], bonePos('foreArmL'), bonePos('handL')).t - 0.18 : -1),
    (p) => (regions(p).arm ? along([Math.abs(p[0]), p[1], p[2]], bonePos('foreArmL'), bonePos('handL')).t - 0.92 : -1),
    (p) => (regions(p).arm ? Math.abs(p[2] + 0.008) - 0.02 : -1),
    (p) => (regions(p).arm ? Math.abs(p[0]) - (0.215 + (1.42 - p[1]) * 0.5) : -1),
  ];
  for (const panel of panels) {
    cuts.push((p) => (onSide(p, panel.face) ? sdPoly(panel.poly, p[0], p[1]) : 1));
    cuts.push((p) => (onSide(p, panel.face) ? sdPoly(panel.poly, p[0], p[1]) - LINE : 1));
  }
  for (const f of cuts) splitByField(body, f);

  const color = (_: number, c: Vec3): string => {
    const [x, y, z] = c;
    const r = regions(c);
    const outer = Math.abs(x) > 0.215 + (1.42 - y) * 0.5 && Math.abs(z + 0.008) < 0.02;
    if (r.hand) return pal.seam;
    if (r.arm) {
      if (r.fore) {
        if (r.foreT > 0.92) return pal.accent;
        if (r.foreT > 0.18) return outer ? pal.violet : pal.navy;
        return pal.seam;
      }
      return outer ? pal.navy : pal.graphite;
    }
    if (y < 0.04) return pal.violet;
    if (y < 0.17) return pal.seam;
    for (const panel of panels) {
      if (!onSide(c, panel.face)) continue;
      const d = sdPoly(panel.poly, x, y);
      if (d < 0) return pal[panel.color];
      if (d < LINE) return pal[panel.line ?? 'seam'];
    }
    return pal.graphite;
  };

  // the head is exported separately so the mask can be swapped for the face
  const headTris: number[] = [], bodyTris: number[] = [];
  for (let i = 0; i < body.tris.length; i += 3) {
    const t = [body.tris[i], body.tris[i + 1], body.tris[i + 2]];
    const cy = (body.verts[t[0]].p[1] + body.verts[t[1]].p[1] + body.verts[t[2]].p[1]) / 3;
    const cx = (body.verts[t[0]].p[0] + body.verts[t[1]].p[0] + body.verts[t[2]].p[0]) / 3;
    (cy > 1.515 && Math.abs(cx) < 0.15 ? headTris : bodyTris).push(...t);
  }
  const head: Surface = { verts: body.verts, tris: headTris };
  body.tris = bodyTris;

  const parts: Part[] = [{ surface: body, color }];
  const flat = (surface: Surface, c: string, glow = false, group?: Part['group']) => parts.push({ surface, color: () => c, glow, group });

  // mask
  parts.push({ surface: head, group: 'mask', color: (_, c) => (c[1] < 1.6 && c[2] > 0 ? pal.navy : pal.mask) });
  flat(decal(prims, body, scalePoly(FACEPLATE, 1.07, 1.67), 1, 0.003, 0.0032), pal.violet, false, 'mask');
  flat(decal(prims, body, FACEPLATE, 1, 0.0048, 0.0032), pal.plate, false, 'mask');
  flat(decal(prims, body, OPTIC, 1, 0.0068, 0.0024), pal.accent, true, 'mask');
  for (const s of [1, -1]) {
    // integrated side modules with a light ring, and a seam running over the crown
    flat(rigid([cone('head', [0.084 * s, 1.662, -0.006], [0.108 * s, 1.662, -0.008], 0.032, 0.027, 0.004)], 0.0042, 'head', 1, 0.0055), pal.navy, false, 'mask');
    flat(rigid([cone('head', [0.105 * s, 1.662, -0.008], [0.112 * s, 1.662, -0.008], 0.014, 0.012, 0.002)], 0.003, 'head', 1, 0.004), pal.accent, true, 'mask');
    flat(rigid([cone('head', [0.103 * s, 1.645, 0.0], [0.05 * s, 1.598, 0.082], 0.0075, 0.005, 0.004)], 0.0034, 'head', 1, 0.0045), pal.violet, false, 'mask');
  }
  flat(rigid([
    cone('head', [0.03, 1.762, 0.052], [0.026, 1.778, -0.002], 0.0045, 0.0045, 0.002),
    cone('head', [0.026, 1.778, -0.002], [0.045, 1.752, -0.075], 0.0045, 0.0035, 0.002),
  ], 0.0026, 'head', 1, 0.0032), pal.accent, true, 'mask');

  if (variant === 'hero') {
    // unmasked: Niko's own face
    parts.push({ surface: head, group: 'face', color: () => SKIN });
    for (const s of [1, -1]) {
      flat(rigid([ellipsoid('head', [0.033 * s, 1.672, 0.092], [0.0165, 0.0095, 0.01], 0.002)], 0.0027, 'head', 1, 0.0032), '#efe7dc', false, 'face');
      flat(rigid([ellipsoid('head', [0.032 * s, 1.672, 0.101], [0.0068, 0.0078, 0.004], 0.001)], 0.0018, 'head', 1), '#3a2416', false, 'face');
      flat(rigid([cone('head', [0.013 * s, 1.693, 0.102], [0.034 * s, 1.697, 0.1], 0.0038, 0.0038, 0.002), cone('head', [0.034 * s, 1.697, 0.1], [0.06 * s, 1.692, 0.084], 0.0038, 0.0022, 0.002)], 0.0026, 'head', 1, 0.003), HAIR, false, 'face');
    }
    flat(rigid([cone('head', [-0.022, 1.619, 0.094], [0, 1.621, 0.101], 0.004, 0.0055, 0.003), cone('head', [0, 1.621, 0.101], [0.022, 1.619, 0.094], 0.0055, 0.004, 0.003), cone('head', [-0.016, 1.611, 0.093], [0.016, 1.611, 0.093], 0.0055, 0.0055, 0.004)], 0.0026, 'head', 1, 0.0032), LIPS, false, 'face');
    flat(curlyHair(), HAIR, false, 'face');
  }

  // rift emblem, front and larger on the back
  flat(decal(prims, body, scalePoly(RIFT_L, 1.14, 1.345), 1, 0.004, 0.003), pal.seam);
  flat(decal(prims, body, scalePoly(RIFT_R, 1.14, 1.34), 1, 0.0042, 0.003), pal.seam);
  flat(decal(prims, body, RIFT_L, 1, 0.0064, 0.003), pal.emblemA, true);
  flat(decal(prims, body, RIFT_R, 1, 0.0066, 0.003), pal.emblemB, true);
  flat(decal(prims, body, scalePoly(RIFT_L, 1.5, 1.33), -1, 0.0062, 0.0035), pal.emblemA, true);
  flat(decal(prims, body, scalePoly(RIFT_R, 1.5, 1.33), -1, 0.0064, 0.0035), pal.emblemB, true);

  // fitted shoulder caps and wrist launchers
  for (const s of [1, -1]) {
    const sfx = s > 0 ? 'L' : 'R';
    flat(rigid([ellipsoid(`upperArm${sfx}`, [0.214 * s, 1.428, -0.008], [0.054, 0.026, 0.06], 0.004)], 0.0055, `upperArm${sfx}`, 1, 0.0075), pal.violet);
    flat(rigid([cone(`upperArm${sfx}`, [0.232 * s, 1.447, 0.03], [0.245 * s, 1.437, -0.045], 0.0048, 0.0048, 0.002)], 0.003, `upperArm${sfx}`, 1, 0.0036), pal.accent, true);
    const e = side(bonePos('foreArmL'), s), w = side(bonePos('handL'), s);
    const at = (t: number, o = 0): Vec3 => [e[0] + (w[0] - e[0]) * t + o * s, e[1] + (w[1] - e[1]) * t + o * 0.45, e[2] + (w[2] - e[2]) * t];
    flat(rigid([cone(`foreArm${sfx}`, at(0.5, 0.034), at(0.93, 0.023), 0.02, 0.017, 0.008)], 0.0055, `foreArm${sfx}`, 1, 0.0075), pal.graphite);
    flat(rigid([cone(`foreArm${sfx}`, at(0.56, 0.055), at(0.86, 0.043), 0.0055, 0.0055, 0.002)], 0.0032, `foreArm${sfx}`, 1, 0.004), pal.accent, true);
  }

  if (variant === 'echo') {
    for (const s of [1, -1]) {
      const sfx = s > 0 ? 'L' : 'R';
      flat(rigid([
        cone(`upperArm${sfx}`, [0.19 * s, 1.45, -0.01], [0.31 * s, 1.59, -0.06], 0.03, 0.003, 0.01),
        cone(`upperArm${sfx}`, [0.22 * s, 1.43, -0.03], [0.36 * s, 1.5, -0.11], 0.024, 0.003, 0.01),
      ], 0.006, `upperArm${sfx}`, 1, 0.008), pal.violet);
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
