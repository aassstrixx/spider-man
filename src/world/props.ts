// Geometry library for everything that is not a plain building volume. Wall props
// are authored with the wall at z = 0 and +z pointing outwards.
import {
  BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, Matrix4, PlaneGeometry,
  OctahedronGeometry, Shape, SphereGeometry, TorusGeometry,
} from 'three';
import type { PropKind } from './layout';
import { box, carGeometry, cyl, paint, vanGeometry, type Part } from './vehicles';
import { rng } from '../core/math';
const W = '#ffffff';

/** prism with a polygon cross-section in (x, y), one unit deep */
function prism(points: [number, number][]): BufferGeometry {
  const s = new Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  return new ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}
function beam(a: [number, number, number], c: [number, number, number], t: number): BufferGeometry {
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const g = box(t, len, t, 0, len / 2, 0);
  const axis = new Matrix4();
  const ux = dx / len, uy = dy / len, uz = dz / len;
  // rotate +y onto the beam direction
  const k = 1 / (1 + uy + 1e-6);
  axis.set(1 - ux * ux * k, ux, -ux * uz * k, a[0], -ux, uy, -uz, a[1], -ux * uz * k, uz, 1 - uz * uz * k, a[2], 0, 0, 0, 1);
  return g.applyMatrix4(axis);
}

function waterTower(): BufferGeometry {
  const parts: Part[] = [];
  for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) parts.push([box(0.2, 3.2, 0.2, x, 1.6, z), '#2b2530']);
  for (const s of [-1.6, 1.6]) parts.push([beam([-1.6, 0.2, s], [1.6, 3, s], 0.09), '#2b2530'], [beam([s, 3, -1.6], [s, 0.2, 1.6], 0.09), '#2b2530']);
  parts.push([box(4, 0.25, 4, 0, 3.2, 0), '#4a3a34'], [cyl(2.2, 2.3, 4.2, 0, 5.4, 0, 18), '#c4743e']);
  for (const y of [3.8, 4.7, 5.9, 7.1]) parts.push([cyl(2.34, 2.34, 0.14, 0, y, 0, 18), '#2b2530']);
  parts.push([new ConeGeometry(2.6, 1.7, 18).translate(0, 8.35, 0), '#3a5a8a'], [cyl(0.12, 0.12, 0.6, 0, 9.4, 0), '#2b2530']);
  for (let y = 0.5; y < 7.4; y += 0.45) parts.push([box(0.5, 0.05, 0.05, 0, y, 2.38), '#2b2530']);
  return paint(parts);
}

function fireEscape(): BufferGeometry {
  const parts: Part[] = [[box(3.6, 0.08, 1.15, 0, 0, 0.58), W], [box(3.6, 0.06, 0.06, 0, 1.0, 1.13), W]];
  for (let k = -6; k <= 6; k++) parts.push([box(0.035, 1, 0.035, k * 0.29, 0.5, 1.13), W]);
  for (const x of [-1.78, 1.78]) parts.push([box(0.06, 0.06, 1.1, x, 1, 0.57), W], [box(0.05, 1, 0.05, x, 0.5, 0.6), W], [beam([x, -0.55, 0.02], [x, 0, 0.9], 0.07), W]);
  // ladder up to the next landing
  for (const z of [0.55, 0.95]) parts.push([beam([-1.35, 0.05, z], [0.85, 3.15, z], 0.07), W]);
  for (let i = 1; i < 10; i++) parts.push([box(0.06, 0.05, 0.42, -1.35 + i * 0.22, 0.05 + i * 0.31, 0.75), W]);
  return paint(parts);
}

function stoop(): BufferGeometry {
  const parts: Part[] = [];
  for (let i = 0; i < 6; i++) parts.push([box(2.1, 0.23 * (6 - i), 0.34, 0, 0.115 * (6 - i), 0.55 + i * 0.34), '#b9a58e']);
  parts.push([box(2.3, 1.38, 0.5, 0, 0.69, 0.2), '#a8927b']);
  parts.push([box(1.7, 2.9, 0.12, 0, 2.85, 0.02), '#e6d8bd'], [box(1.15, 2.4, 0.1, 0, 2.6, 0.09), '#3a2a35'], [box(0.95, 0.5, 0.1, 0, 3.95, 0.1), '#ffc46a', 1.6], [box(2.1, 0.22, 0.55, 0, 4.45, 0.22), '#e6d8bd']);
  for (const x of [-1.05, 1.05]) {
    parts.push([beam([x, 2.3, 0.35], [x, 0.95, 2.45], 0.07), '#221d2b'], [box(0.14, 1.1, 0.14, x, 0.55, 2.5), '#221d2b']);
    for (let i = 0; i < 4; i++) parts.push([box(0.05, 0.95, 0.05, x, 1.75 - i * 0.34, 0.6 + i * 0.5), '#221d2b']);
  }
  return paint(parts);
}

function dentils(): BufferGeometry {
  const parts: Part[] = [[box(1, 0.16, 0.22, 0, 0.3, 0.11), W]];
  for (let i = 0; i < 16; i++) parts.push([box(0.03, 0.34, 0.3, -0.485 + i * 0.0647, 0.08, 0.15), W]);
  return paint(parts);
}

/** rim around a roof edge or a stone band around a building, one unit on each side */
function ring(t: number): BufferGeometry {
  return paint([[box(1, 1, t, 0, 0, 0.5 - t / 2), W], [box(1, 1, t, 0, 0, -0.5 + t / 2), W],
    [box(t, 1, 1 - t * 2, 0.5 - t / 2, 0, 0), W], [box(t, 1, 1 - t * 2, -0.5 + t / 2, 0, 0), W]]);
}

function spire(): BufferGeometry {
  const parts: Part[] = [];
  const tiers: [number, number, number][] = [[0.5, 0, 0.16], [0.38, 0.16, 0.3], [0.27, 0.3, 0.43], [0.17, 0.43, 0.55]];
  for (const [r, y0, y1] of tiers) {
    parts.push([cyl(r, r * 1.04, y1 - y0, 0, (y0 + y1) / 2, 0, 8), '#d8d2c4']);
    parts.push([cyl(r * 1.1, r * 1.1, 0.018, 0, y1, 0, 8), W]);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      parts.push([box(0.03, (y1 - y0) * 1.35, 0.03, Math.sin(a) * r * 1.02, y0 + (y1 - y0) * 0.68, Math.cos(a) * r * 1.02), W]);
    }
  }
  parts.push([new ConeGeometry(0.12, 0.25, 8).translate(0, 0.675, 0), '#7fb8c4'], [cyl(0.006, 0.022, 0.32, 0, 0.95, 0, 6), '#cfd8e4']);
  return paint(parts);
}

function steelFrame(): BufferGeometry {
  const parts: Part[] = [[box(1, 0.05, 1, 0, 1, 0), '#8d8580']];
  for (let i = 0; i <= 4; i++) for (const s of [-0.5, 0.5]) {
    parts.push([box(0.018, 1, 0.018, -0.5 + i / 4, 0.5, s), W], [box(0.018, 1, 0.018, s, 0.5, -0.5 + i / 4), W]);
  }
  for (const s of [-0.5, 0.5]) parts.push([beam([-0.5, 0, s], [-0.25, 1, s], 0.008), W], [beam([0.5, 0, s], [0.25, 1, s], 0.008), W]);
  return paint(parts);
}

function crane(): BufferGeometry {
  const parts: Part[] = [];
  const h = 62, y = '#ffbe2e';
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push([box(0.28, h, 0.28, x, h / 2, z), y]);
  for (let k = 0; k < h; k += 3) {
    for (const s of [-1, 1]) parts.push([beam([-1, k, s], [1, k + 3, s], 0.14), y], [beam([s, k + 3, -1], [s, k, 1], 0.14), y]);
  }
  parts.push([box(2.6, 2.4, 2.6, 0, h + 1.2, 0), '#e9e4d8'], [box(0.3, 7, 0.3, 0, h + 5.5, 0), y]);
  parts.push([box(1.2, 0.5, 38, 0, h + 2.6, 17), y], [box(1.2, 0.5, 14, 0, h + 2.6, -8), y], [box(3, 3, 3.5, 0, h + 1.4, -13), '#7d8696']);
  parts.push([beam([0, h + 9, 0], [0, h + 2.8, 34], 0.1), '#2b2530'], [beam([0, h + 9, 0], [0, h + 2.8, -13], 0.1), '#2b2530']);
  parts.push([box(0.06, 22, 0.06, 0, h - 8.4, 28), '#2b2530'], [box(4, 0.35, 0.5, 0, h - 19.6, 28), '#c4553a']);
  return paint(parts);
}

/** a crown of many small clumps, darker underneath; some are strung with lights */
function tree(variant: number): BufferGeometry {
  const r = rng(11 + variant * 7);
  const parts: Part[] = [[cyl(0.15, 0.3, 2.8, 0, 1.4, 0, 7), '#4a2c3e']];
  for (const [x, z] of [[0.7, 0.3], [-0.6, -0.4], [0.1, -0.7]]) parts.push([beam([0, 2, 0], [x, 3.4, z], 0.1), '#4a2c3e']);
  const [cy, rx, ry] = variant === 1 ? [5, 1.15, 2.2] : variant === 2 ? [4.3, 2.3, 1.25] : [4.5, 1.8, 1.7];
  for (let i = 0; i < 18; i++) {
    const a = i * 2.399963, v = 1 - (2 * (i + 0.5)) / 18, q = Math.sqrt(1 - v * v);
    const push = 0.72 + r() * 0.34;
    const y = cy + v * ry * push;
    const shade = Math.round(130 + 125 * Math.min(1, Math.max(0, (v + 1) / 2 + (r() - 0.5) * 0.3)));
    const hex = `#${shade.toString(16).repeat(3)}`;
    parts.push([new IcosahedronGeometry(0.52 + r() * 0.4, 0).rotateY(r() * 6).translate(Math.cos(a) * q * rx * push, y, Math.sin(a) * q * rx * push), hex]);
  }
  parts.push([new IcosahedronGeometry(rx * 0.68, 0).scale(1, ry / rx, 1).translate(0, cy, 0), '#8a8a8a']);
  if (variant !== 1) for (let i = 0; i < 16; i++) {
    const a = i * 1.5, y = cy - ry * 0.8 + (i / 16) * ry * 1.6, q = Math.sqrt(Math.max(0.1, 1 - ((y - cy) / ry) ** 2));
    parts.push([new OctahedronGeometry(0.055).translate(Math.cos(a) * q * rx * 1.14, y, Math.sin(a) * q * rx * 1.14), '#ffcf7a', 3.2]);
  }
  return paint(parts);
}

function lampPost(): BufferGeometry {
  const iron = '#1c1838';
  return paint([
    [cyl(0.085, 0.15, 6.1, 0, 3.05, 0, 8), iron], [cyl(0.2, 0.26, 0.55, 0, 0.27, 0, 8), iron], [cyl(0.13, 0.13, 0.12, 0, 2.2, 0, 8), iron],
    [new TorusGeometry(0.75, 0.055, 6, 12, Math.PI / 2).rotateY(Math.PI / 2).translate(0, 5.9, 0.75), iron],
    [box(0.09, 0.09, 0.75, 0, 6.65, 1.1), iron], [beam([0, 5.6, 0], [0, 6.35, 0.55], 0.04), iron],
    [cyl(0.07, 0.36, 0.3, 0, 6.5, 1.5, 10), '#2e2858'], [cyl(0.22, 0.16, 0.2, 0, 6.26, 1.5, 10), '#ffc870', 3.4],
    [new SphereGeometry(0.06, 6, 4).translate(0, 6.72, 1.5), iron],
  ]);
}

/** a band of light hugging a round or eight-sided shaft, one unit across */
function halo(): BufferGeometry {
  return paint([[new CylinderGeometry(0.505, 0.505, 1, 32, 1, true).translate(0, 0.5, 0), '#ffffff']]);
}

export interface PropStyle {
  geometry: BufferGeometry;
  /** part of the skyline: built once for the whole city and never streamed */
  far?: boolean;
  shadow?: boolean;
  /** unlit, glows at night */
  glow?: boolean;
  /** collision box: width, height, depth, centre height */
  solid?: [number, number, number, number];
}

/** every kind except the textured ones (billboard, sign, vsign, clock) */
export function propStyles(): Partial<Record<PropKind | 'tree1' | 'tree2', PropStyle>> {
  return {
    cornice: { geometry: ring(0.05), far: true },
    dentil: { geometry: dentils() },
    pier: { geometry: paint([[box(1, 1, 1, 0, 0.5, 0), W]]), far: true },
    stoop: { geometry: stoop(), shadow: true, solid: [2.1, 1.2, 1.6, 0.6] },
    escape: { geometry: fireEscape(), shadow: true },
    balcony: { geometry: paint([[box(3, 0.14, 1, 0, 0, 0.5), '#d8d2c4'], [box(3, 0.06, 0.05, 0, 1, 0.98), W], ...Array.from({ length: 11 }, (_, i) => [box(0.04, 1, 0.04, -1.45 + i * 0.29, 0.5, 0.98), W] as Part)]) },
    acwin: { geometry: paint([[box(0.82, 0.5, 0.5, 0, 0.25, 0.25), '#c9ccd2'], [box(0.7, 0.32, 0.04, 0, 0.25, 0.52), '#6b7280']]) },
    awning: { geometry: paint([...Array.from({ length: 8 }, (_, i) => [box(0.125, 0.07, 1.5, -0.4375 + i * 0.125, 0, 0).rotateX(0.42).translate(0, 0, 0.68), i % 2 ? '#f4efe4' : W] as Part),
      ...Array.from({ length: 8 }, (_, i) => [box(0.11, 0.3, 0.04, -0.4375 + i * 0.125, -0.44, 1.37), i % 2 ? '#f4efe4' : W] as Part)]), shadow: true },
    water: { geometry: waterTower(), shadow: true, far: true, solid: [4.2, 6, 4.2, 6.2] },
    ac: { geometry: paint([[box(2, 1.1, 1.6, 0, 0.55, 0), '#aeb4bd'], [cyl(0.55, 0.55, 0.12, 0, 1.16, 0), '#3a3f4c'], [box(1.7, 0.6, 0.05, 0, 0.55, 0.81), '#6b7280']]), shadow: true, solid: [2, 1.1, 1.6, 0.55] },
    vent: { geometry: paint([[cyl(0.25, 0.25, 1.2, 0, 0.6, 0), '#8d95a3'], [cyl(0.45, 0.45, 0.3, 0, 1.35, 0), '#c9ced6'], [box(1.8, 0.5, 0.7, 1.4, 0.25, 0.3), '#848b99']]) },
    antenna: { geometry: paint([[cyl(0.06, 0.3, 16, 0, 8, 0, 5), '#c9ced6'], [box(2.6, 0.08, 0.08, 0, 9, 0), '#c9ced6'], [box(1.6, 0.08, 0.08, 0, 12, 0), '#c9ced6'], [new SphereGeometry(0.3, 8, 6).translate(0, 16.1, 0), '#ff3d5a']]), far: true },
    chimney: { geometry: paint([[box(1, 1.8, 0.7, 0, 0.9, 0), '#8a4a3a'], [box(1.2, 0.2, 0.9, 0, 1.85, 0), '#c9b8a0'], [cyl(0.14, 0.17, 0.55, -0.25, 2.2, 0), '#b0603f'], [cyl(0.14, 0.17, 0.55, 0.25, 2.2, 0), '#b0603f']]), shadow: true },
    bulkhead: { geometry: paint([[box(3, 2.6, 3.4, 0, 1.3, 0), W], [box(3.3, 0.2, 3.7, 0, 2.7, 0), '#6a6068'], [box(1, 2, 0.08, 0.5, 1, 1.72), '#4a3a44'], [box(0.5, 0.5, 0.06, -0.85, 1.6, 1.72), '#ffc46a', 2], [box(0.3, 0.1, 0.12, 0.5, 2.25, 1.75), '#ff4a8a', 3]]), shadow: true, solid: [3, 2.8, 3.4, 1.4] },
    skylight: { geometry: paint([[box(2.4, 0.3, 1.8, 0, 0.15, 0), '#77707a'], [prism([[-1.1, 0], [1.1, 0], [0, 0.7]]).scale(1, 1, 1.6).translate(0, 0.3, 0), '#9fd4e8']]) },
    dish: { geometry: paint([[cyl(0.06, 0.06, 1, 0, 0.5, 0), '#6b7280'], [new SphereGeometry(0.7, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3).rotateX(-Math.PI * 0.75).translate(0, 1.5, -0.3), '#e4e8ee'], [beam([0, 1, 0], [0, 1.4, 0.45], 0.05), '#6b7280']]) },
    planter: { geometry: paint([[box(1.8, 0.45, 0.6, 0, 0.22, 0), '#6b4a3a'], [new IcosahedronGeometry(0.4, 0).translate(-0.55, 0.65, 0), W], [new IcosahedronGeometry(0.5, 0).translate(0.05, 0.72, 0), '#d0d0d0'], [new IcosahedronGeometry(0.37, 0).translate(0.6, 0.62, 0), W]]) },
    spire: { geometry: spire(), far: true, shadow: true },
    crown: { geometry: ring(0.04), far: true, glow: true },
    halo: { geometry: halo(), far: true, glow: true },
    strip: { geometry: paint([[box(1, 1, 1, 0, 0.5, 0), W]]), far: true, glow: true },
    gable: { geometry: paint([[prism([[-0.5, 0], [0.5, 0], [0, 1]]), W]]), far: true, shadow: true },
    sawtooth: { geometry: paint([0, 1, 2, 3].flatMap((i) => [
      [prism([[0, 0], [0.25, 0], [0.25, 1]]).translate(-0.5 + i * 0.25, 0, 0), W] as Part,
      [box(0.012, 0.8, 0.94, -0.5 + i * 0.25 + 0.252, 0.45, 0), '#a8dcf0'] as Part,
    ])), far: true },
    pyramid: { geometry: paint([[new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), W], [cyl(0.008, 0.008, 0.16, 0, 1.06, 0), '#f0d27a']]), far: true, shadow: true },
    wedge: { geometry: paint([[prism([[-0.5, 0], [0.5, 0], [0.5, 1], [0.38, 1]]), W]]), far: true },
    frame: { geometry: steelFrame(), far: true, shadow: true },
    crane: { geometry: crane(), far: true, shadow: true, solid: [2.4, 62, 2.4, 31] },
    lamp: { geometry: lampPost() },
    signal: { geometry: paint([[cyl(0.09, 0.12, 5, 0, 2.5, 0, 8), '#241f3a'], [box(0.42, 1.2, 0.36, 0, 5.3, 0), '#e8a41e'], [new SphereGeometry(0.12, 8, 6).translate(0, 5.68, 0.18), '#ff3050', 3], [new SphereGeometry(0.12, 8, 6).translate(0, 5.3, 0.18), '#3a3420'], [new SphereGeometry(0.12, 8, 6).translate(0, 4.92, 0.18), '#30ffb0', 2.4],
      [box(1.3, 0.28, 0.05, 0.7, 4.3, 0), '#12806a', 0.25]]) },
    tree: { geometry: tree(0), shadow: true },
    tree1: { geometry: tree(1), shadow: true },
    tree2: { geometry: tree(2), shadow: true },
    subway: { geometry: paint([[box(4.2, 1, 0.12, 0, 0.5, -1), '#1f6b4a'], [box(0.12, 1, 2, -2.1, 0.5, 0), '#1f6b4a'], [box(0.12, 1, 2, 2.1, 0.5, 0), '#1f6b4a'],
      [box(3.8, 0.06, 1.8, 0, 0.04, 0), '#0c0b14'], [cyl(0.07, 0.07, 2.6, 2.1, 1.3, 1, 6), '#2b2740'], [new SphereGeometry(0.32, 10, 8).translate(2.1, 2.8, 1), '#30ffb0', 2.6], [box(3.8, 0.04, 0.5, 0, 0.08, 0.5), '#ffc46a', 1.2]]) },
    container: { geometry: paint([[box(8, 2.6, 2.8, 0, 1.3, 0), W], ...[-3, -2, -1, 0, 1, 2, 3].map((x) => [box(0.18, 2.3, 2.86, x, 1.3, 0), '#d5d0c8'] as Part)]), shadow: true, solid: [8, 2.6, 2.8, 1.3] },
    hydrant: { geometry: paint([[cyl(0.17, 0.2, 0.62, 0, 0.31, 0), W], [new SphereGeometry(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.62, 0), W], [cyl(0.08, 0.08, 0.52, 0, 0.42, 0).applyMatrix4(new Matrix4().makeTranslation(0, -0.42, 0)).rotateZ(Math.PI / 2).translate(0, 0.42, 0), '#d8d8d8'], [cyl(0.25, 0.25, 0.08, 0, 0.04, 0), '#c0c0c0']]) },
    trash: { geometry: paint([[new IcosahedronGeometry(0.42, 1).scale(1, 0.85, 1).translate(0, 0.34, 0), '#1d1c26'], [new IcosahedronGeometry(0.37, 0).translate(0.55, 0.28, 0.1), '#26242f'], [new IcosahedronGeometry(0.3, 1).translate(0.2, 0.24, -0.45), '#1d1c26'], [cyl(0.3, 0.26, 0.9, -0.7, 0.45, 0), '#4a5a52'], [cyl(0.33, 0.33, 0.07, -0.7, 0.93, 0), '#6a7a72']]) },
    mailbox: { geometry: paint([[box(0.6, 0.9, 0.55, 0, 0.7, 0), '#2b4fb0'], [cyl(0.3, 0.3, 0.55, 0, 0, 0).rotateX(Math.PI / 2).translate(0, 1.15, 0), '#2b4fb0'], [box(0.08, 0.3, 0.08, -0.2, 0.15, 0), '#1c2350'], [box(0.08, 0.3, 0.08, 0.2, 0.15, 0), '#1c2350']]) },
    bench: { geometry: paint([[box(2, 0.1, 0.55, 0, 0.5, 0), '#8a5a38'], [box(2, 0.45, 0.08, 0, 0.9, -0.28), '#8a5a38'], [box(0.1, 0.5, 0.5, -0.85, 0.25, 0), '#2b2740'], [box(0.1, 0.5, 0.5, 0.85, 0.25, 0), '#2b2740']]) },
    cart: { geometry: paint([[box(1.7, 0.85, 0.9, 0, 0.85, 0), '#c9ced6'], [box(1.72, 0.3, 0.92, 0, 0.75, 0), W], [cyl(0.3, 0.3, 0.12, 0, 0, 0).rotateX(Math.PI / 2).translate(-0.55, 0.3, 0.5), '#1c1a2c'], [cyl(0.3, 0.3, 0.12, 0, 0, 0).rotateX(Math.PI / 2).translate(0.55, 0.3, 0.5), '#1c1a2c'],
      [cyl(0.035, 0.035, 1.5, 0.3, 2, 0), '#6b7280'], [new ConeGeometry(1.25, 0.5, 8).translate(0.3, 2.95, 0), W], [cyl(1.26, 1.26, 0.1, 0.3, 2.68, 0, 8), '#f4efe4'], [new SphereGeometry(0.11, 6, 5).translate(0.3, 2.5, 0), '#ffd27a', 3.5], [box(1.5, 0.06, 0.04, 0, 1.3, 0.47), '#ff9a3a', 2]]), shadow: true },
    busstop: { geometry: paint([[box(3.6, 0.1, 1.5, 0, 2.55, 0), '#3b4a5a'], [box(3.5, 2.1, 0.05, 0, 1.35, -0.7), '#8fc4dc'], [box(0.09, 2.55, 0.09, -1.75, 1.27, -0.7), '#3b4a5a'], [box(0.09, 2.55, 0.09, 1.75, 1.27, -0.7), '#3b4a5a'], [box(0.09, 2.55, 0.09, 1.75, 1.27, 0.65), '#3b4a5a'], [box(1.1, 1.6, 0.1, -1.1, 1.3, -0.66), '#ff5a9a', 1.3], [box(0.7, 0.5, 0.11, -1.1, 1.5, -0.66), '#ffe9b0', 2], [box(3.3, 0.05, 1.2, 0, 2.47, 0), '#bfe8ff', 1.1], [box(2.2, 0.1, 0.45, 0.4, 0.55, -0.45), '#8a5a38']]) },
    car: { geometry: carGeometry(false), shadow: true, solid: [1.95, 1.5, 4.4, 0.75] },
    van: { geometry: vanGeometry(false), shadow: true, solid: [2.05, 2.3, 4.6, 1.15] },
    pond: { geometry: paint([[new CylinderGeometry(0.5, 0.5, 0.06, 28).translate(0, 0, 0), '#1a5a9a'], [new TorusGeometry(0.5, 0.02, 6, 28).rotateX(Math.PI / 2).translate(0, 0.04, 0), '#b9ab94']]) },
  };
}

export const signPlane = () => new PlaneGeometry(1, 1);
