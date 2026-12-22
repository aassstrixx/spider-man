// Original character designs: palettes, costume colour zones and accessories.
import { HAND_END_L, bonePos, type Vec3 } from '../src/character/rig';
import { bodyPrims, makeBody, merge, splitByField, rigid, decal, side, type Build, type Surface } from './body';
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

export interface Palette { suit: string; accent: string }

/** the hero wears plain black latex; the rival is its bone-white negative */
export const HERO: Palette = { suit: '#101016', accent: '#101016' };
export const ECHO: Palette = { suit: '#ded9cf', accent: '#c6ff3d' };

const SKIN = '#8a5236', LIPS = '#8f4f49', HAIR = '#181210';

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
  // lean young build: no added muscle masses, narrow waist and slim limbs
  const build: Build = { girth: 0.85, shoulders: 1.05, legs: 0.84, hip: 0.056 };
  const prims = [
    ...bodyPrims(build, false).map((m) => (m.bone === 'chest' || m.bone === 'spine' ? { ...m, k: m.k * 1.5 } : m)),
    // straight male torso: the waist is close to the hips in width
    ellipsoid('spine', [0, 1.085, -0.006], [0.122, 0.13, 0.074], 0.05),
  ];
  const body = makeBody(build, 1, prims);
  splitByField(body, (p) => p[1] - 1.515);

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

  const parts: Part[] = [{ surface: body, color: () => pal.suit }, { surface: head, group: 'mask', color: () => pal.suit }];
  const flat = (surface: Surface, c: string, glow = false, group?: Part['group']) => parts.push({ surface, color: () => c, glow, group });

  if (variant === 'hero') {
    // unmasked: Niko's own face
    // the bare head is sculpted with nose and ears blended in
    const facial = bodyPrims(build, true).filter((m) => m.bone === 'head' || m.bone === 'neck');
    const bare = rigid(facial, 0.0055, 'head', 3, 0.0068);
    splitByField(bare, (p) => p[1] - 1.515);
    const above: number[] = [];
    for (let i = 0; i < bare.tris.length; i += 3) {
      const t = [bare.tris[i], bare.tris[i + 1], bare.tris[i + 2]];
      if ((bare.verts[t[0]].p[1] + bare.verts[t[1]].p[1] + bare.verts[t[2]].p[1]) / 3 > 1.515) above.push(...t);
    }
    bare.tris = above;
    flat(bare, SKIN, false, 'face');
    for (const s of [1, -1]) {
      flat(rigid([ellipsoid('head', [0.033 * s, 1.672, 0.092], [0.0165, 0.0095, 0.01], 0.002)], 0.0027, 'head', 1, 0.0032), '#efe7dc', false, 'face');
      flat(rigid([ellipsoid('head', [0.032 * s, 1.672, 0.101], [0.0068, 0.0078, 0.004], 0.001)], 0.0018, 'head', 1), '#3a2416', false, 'face');
      flat(rigid([cone('head', [0.013 * s, 1.693, 0.102], [0.034 * s, 1.697, 0.1], 0.0038, 0.0038, 0.002), cone('head', [0.034 * s, 1.697, 0.1], [0.06 * s, 1.692, 0.084], 0.0038, 0.0022, 0.002)], 0.0026, 'head', 1, 0.003), HAIR, false, 'face');
    }
    flat(rigid([cone('head', [-0.022, 1.619, 0.094], [0, 1.621, 0.101], 0.004, 0.0055, 0.003), cone('head', [0, 1.621, 0.101], [0.022, 1.619, 0.094], 0.0055, 0.004, 0.003), cone('head', [-0.016, 1.611, 0.093], [0.016, 1.611, 0.093], 0.0055, 0.0055, 0.004)], 0.0026, 'head', 1, 0.0032), LIPS, false, 'face');
    flat(curlyHair(), HAIR, false, 'face');
  } else {
    // the rival keeps a single slit of light so the two read apart in a fight
    flat(decal(prims, body, [[-0.066, 1.684], [0.066, 1.684], [0.058, 1.668], [-0.058, 1.668]], 1, 0.004, 0.003), pal.accent, true, 'mask');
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
