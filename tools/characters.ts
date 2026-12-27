// Original character designs: palettes, costume colour zones and accessories.
import { HAND_END_L, bonePos, type Vec3 } from '../src/character/rig';
import { makeBody, merge, splitByField, rigid, decal, side, type Build, type Surface } from './body';
import { emblemSurfaces, lensSurfaces, suitSurfaces } from './hero';
import { brows, curls, eyes, faceSurface, glints, hairMass, hex as hexRGB, maskSurface, skinColor, type RGB } from './head';
import { cone, ellipsoid } from './sdf';

export interface Part {
  surface: Surface;
  color: (tri: number, c: Vec3) => string;
  /** smooth per-vertex colour (linear blend of sRGB values); wins over color */
  paint?: (p: Vec3) => RGB;
  glow?: boolean;
  group?: 'mask' | 'face';
  /** picks a different material at runtime */
  kind?: 'skin' | 'hair' | 'eye' | 'mark';
}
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
export const HERO: Palette = { suit: '#101016', accent: '#d8202e' };
export const ECHO: Palette = { suit: '#b7b3c2', accent: '#c6ff3d' };

const SKIN = '#8c553a', BROW = '#17100d', HAIRS = ['#170f0c', '#23150f', '#311d13'];

/** where each enlarged vertex was sculpted, so painted features stay on their forms */
const sculpted = new WeakMap<Vec3, Vec3>();

/** the head is drawn a size up, scaled about the neck so it stays seated */
function enlargeHead(parts: Part[]) {
  const done = new Set<unknown>();
  for (const { surface } of parts) for (const v of surface.verts) {
    if (done.has(v)) continue;
    done.add(v);
    const k = 1 + 0.085 * Math.max(0, Math.min(1, (v.p[1] - 1.55) / 0.06));
    const from = v.p;
    v.p = [from[0] * k, 1.56 + (from[1] - 1.56) * k, from[2] * k];
    sculpted.set(v.p, from);
  }
}

export function heroParts(pal: Palette, variant: 'hero' | 'echo'): Part[] {
  const { body, hands } = suitSurfaces();
  const suit = () => pal.suit;
  const parts: Part[] = [body, ...hands].map((surface) => ({ surface, color: suit }));

  // the head is exported separately so the mask can be swapped for the face
  const mask = maskSurface();
  const head: Part[] = [{ surface: mask.surface, group: 'mask', color: suit }];

  if (variant === 'echo') {
    // the rival keeps a single slit of light so the two read apart in a fight
    head.push({ surface: decal(mask.prims, mask.surface, [[-0.064, 1.679], [0.064, 1.679], [0.055, 1.664], [-0.055, 1.664]], 1, 0.0035, 0.003), color: () => pal.accent, glow: true, group: 'mask' });
  } else {
    // his own mark, in red on the black
    for (const e of emblemSurfaces()) parts.push({ surface: e.surface, color: () => (e.dark ? '#93101f' : pal.accent), kind: 'mark' });
    // and on the mask, two shards of the same red for eyes
    const tones = { rim: '#12050a', fill: pal.accent };
    for (const l of lensSurfaces(mask.surface)) head.push({ surface: l.surface, color: () => tones[l.tone], kind: 'mark', group: 'mask' });
    // unmasked: Niko's own face
    const on = (surface: Surface, hex: string, extra: Partial<Part> = {}) => head.push({ surface, color: () => hex, group: 'face', ...extra });
    const skin = hexRGB(SKIN), brow = hexRGB(BROW);
    const face = faceSurface();
    on(face.surface, SKIN, { paint: (p) => skinColor(sculpted.get(p) ?? p, skin, brow), kind: 'skin' });
    for (const e of eyes()) on(e.surface, '#000000', { paint: () => e.color, kind: 'eye' });
    for (const g of glints()) on(g, '#cfe0f0', { glow: true });
    on(brows(face.prims), BROW, { kind: 'hair' });
    const mass = hairMass();
    on(mass, HAIRS[0], { kind: 'hair' });
    for (const curl of curls(mass, 300)) on(curl.surface, HAIRS[curl.color], { kind: 'hair' });
  }
  enlargeHead(head);
  return [...parts, ...head];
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
