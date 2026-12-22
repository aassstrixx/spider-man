// Geometry library for everything that is not a plain building volume. Wall props
// are authored with the wall at z = 0 and +z pointing outwards.
import {
  BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, Matrix4, PlaneGeometry,
  Shape, SphereGeometry, TorusGeometry,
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

/** a crown of many small clumps, darker underneath */
function tree(variant: number): BufferGeometry {
  const r = rng(11 + variant * 7);
  const parts: Part[] = [[cyl(0.15, 0.3, 2.8, 0, 1.4, 0, 7), '#4a2c3e']];
  for (const [x, z] of [[0.7, 0.3], [-0.6, -0.4], [0.1, -0.7]]) parts.push([beam([0, 2, 0], [x, 3.4, z], 0.1), '#4a2c3e']);
  const [cy, rx, ry] = variant === 1 ? [5, 1.15, 2.2] : variant === 2 ? [4.3, 2.3, 1.25] : [4.5, 1.8, 1.7];
  // many small clumps read as foliage where a few big ones read as boulders
  for (let i = 0; i < 34; i++) {
    const a = i * 2.399963, v = 1 - (2 * (i + 0.5)) / 34, q = Math.sqrt(1 - v * v);
    const push = 0.72 + r() * 0.34;
    const y = cy + v * ry * push;
    const shade = Math.round(130 + 125 * Math.min(1, Math.max(0, (v + 1) / 2 + (r() - 0.5) * 0.3)));
    const hex = `#${shade.toString(16).repeat(3)}`;
    parts.push([new IcosahedronGeometry(0.3 + r() * 0.34, 0).rotateY(r() * 6).rotateX(r() * 3).translate(Math.cos(a) * q * rx * push, y, Math.sin(a) * q * rx * push), hex]);
  }
  parts.push([new IcosahedronGeometry(rx * 0.6, 1).scale(1, ry / rx, 1).translate(0, cy, 0), '#7a7a7a']);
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

/** an old iron post with a glazed lantern on top, for the older streets */
function lantern(): BufferGeometry {
  const iron = '#1c2422';
  return paint([
    [cyl(0.07, 0.13, 4.3, 0, 2.15, 0, 8), iron], [cyl(0.19, 0.24, 0.5, 0, 0.25, 0, 8), iron], [cyl(0.11, 0.11, 0.1, 0, 3.4, 0, 8), iron],
    [box(0.6, 0.06, 0.06, 0, 4.05, 0), iron], [cyl(0.22, 0.15, 0.46, 0, 4.55, 0, 6), '#ffbc68', 2.6],
    [new ConeGeometry(0.34, 0.28, 6).translate(0, 4.92, 0), iron], [new SphereGeometry(0.06, 6, 4).translate(0, 5.1, 0), iron],
  ]);
}

/** three pale globes on one post, on squares and along the river */
function globeLamp(): BufferGeometry {
  const iron = '#26242c';
  const parts: Part[] = [[cyl(0.06, 0.11, 3.7, 0, 1.85, 0, 8), iron], [cyl(0.17, 0.22, 0.4, 0, 0.2, 0, 8), iron], [box(1.1, 0.06, 0.06, 0, 3.45, 0), iron]];
  for (const [x, y] of [[-0.55, 3.66], [0, 3.95], [0.55, 3.66]]) parts.push([new SphereGeometry(0.17, 8, 6).translate(x, y, 0), '#ffe2b0', 2]);
  return paint(parts);
}

/** broad red steps rising away from the front (+z), with rails at the ends */
function bleachers(): BufferGeometry {
  const parts: Part[] = [];
  for (let i = 0; i < 7; i++) {
    parts.push([box(10, 0.4 * (i + 1), 0.75, 0, 0.2 * (i + 1), 1.9 - i * 0.75), i % 2 ? '#9a1c24' : '#86141e']);
    for (const s of [-5.08, 5.08]) parts.push([box(0.14, 0.9, 0.75, s, 0.4 * (i + 1) + 0.45, 1.9 - i * 0.75), '#2a2a32']);
  }
  return paint(parts);
}

/** a tracked digger at rest beside its trench */
function excavator(): BufferGeometry {
  const y = '#b88a18', dark = '#1c1a20';
  return paint([
    [box(0.45, 0.55, 3.4, -0.85, 0.28, 0), dark], [box(0.45, 0.55, 3.4, 0.85, 0.28, 0), dark], [box(2, 0.5, 2.6, 0, 0.8, -0.1), y],
    [box(1, 1.3, 1.2, -0.45, 1.7, 0.2), y], [box(1.02, 0.7, 1.22, -0.45, 1.85, 0.2), '#20303c', 0.1], [box(2, 0.7, 0.9, 0, 1.4, -1.1), y],
    [beam([0.45, 1.2, 0.4], [0.45, 3.1, 1.9], 0.16), y], [beam([0.45, 3.1, 1.9], [0.45, 0.9, 3], 0.12), y], [box(0.8, 0.5, 0.6, 0.45, 0.55, 3.05), dark],
    [box(0.16, 0.12, 0.16, -0.45, 2.42, 0.2), '#ffa020', 3],
  ]);
}

/** four metres of iron rail, running along z */
function railing(): BufferGeometry {
  const iron = '#242a30';
  const parts: Part[] = [[box(0.09, 0.07, 4, 0, 1.08, 0), iron], [box(0.05, 0.05, 4, 0, 0.6, 0), iron], [box(0.4, 0.16, 4, 0, 0.08, 0), '#6a6468']];
  for (let i = 0; i < 6; i++) parts.push([box(0.06, 1.05, 0.06, 0, 0.55, -1.67 + i * 0.667), iron]);
  return paint(parts);
}

/** a metal band hugging a round or eight-sided shaft, one unit across */
function band(): BufferGeometry {
  return paint([[new CylinderGeometry(0.505, 0.505, 1, 32, 1, true).translate(0, 0.5, 0), '#ffffff']]);
}

/** a pavement table with two chairs; the second look has a parasol (it takes the awning's colour) */
function cafe(parasol: boolean): BufferGeometry {
  const steel = '#3a3a42';
  const parts: Part[] = [
    [cyl(0.34, 0.34, 0.04, 0, 0.74, 0, 12), '#6a625a'], [cyl(0.03, 0.03, 0.72, 0, 0.37, 0, 6), steel], [cyl(0.2, 0.22, 0.03, 0, 0.02, 0, 8), steel],
    [cyl(0.025, 0.03, 0.1, 0.1, 0.81, 0.05, 6), '#ffc070', 2.2], [cyl(0.04, 0.035, 0.09, -0.12, 0.8, -0.06, 6), '#c8c4bc'],
  ];
  for (const k of [-1, 1]) {
    const x = k * 0.66;
    parts.push([box(0.4, 0.04, 0.4, x, 0.46, 0), steel], [box(0.04, 0.46, 0.4, x + k * 0.2, 0.69, 0), steel]);
    for (const dx of [-0.17, 0.17]) for (const dz of [-0.17, 0.17]) parts.push([box(0.035, 0.46, 0.035, x + dx, 0.23, dz), steel]);
  }
  if (parasol) parts.push([cyl(0.022, 0.022, 1.75, 0, 1.6, 0, 6), steel], [new ConeGeometry(1.15, 0.42, 8).translate(0, 2.55, 0), '#ffffff'], [cyl(1.16, 1.16, 0.1, 0, 2.31, 0, 8), '#d8d0c0']);
  return paint(parts);
}

/** a market stall: counter, striped canopy, goods and a string of bulbs */
function stall(): BufferGeometry {
  const wood = '#6a4a34';
  const parts: Part[] = [[box(3, 0.95, 0.8, 0, 0.48, 0.55), wood], [box(3.2, 0.08, 1, 0, 0.99, 0.55), '#8a6a48'], [box(3, 1.6, 0.1, 0, 1.3, -0.75), '#4a362a']];
  for (const x of [-1.5, 1.5]) for (const z of [-0.75, 0.95]) parts.push([box(0.09, 2.6, 0.09, x, 1.3, z), wood]);
  for (let i = 0; i < 8; i++) parts.push([box(0.42, 0.07, 2.1, -1.47 + i * 0.42, 0, 0).rotateX(0.2).translate(0, 2.66, 0.1), i % 2 ? '#d8d0c0' : '#ffffff']);
  const goods = ['#c8582a', '#d8a828', '#5a8a34', '#a82a44', '#c8c0a8', '#3a6a9a'];
  const r = rng(5);
  for (let i = 0; i < 16; i++) parts.push([box(0.2 + r() * 0.12, 0.12 + r() * 0.2, 0.22, -1.3 + (i % 8) * 0.37, 1.12, 0.34 + Math.floor(i / 8) * 0.36), goods[(r() * goods.length) | 0]]);
  for (let i = -3; i <= 3; i++) parts.push([new SphereGeometry(0.05, 6, 4).translate(i * 0.42, 2.28 - 0.06 * (i % 2 ? 1 : 0), 0.95), '#ffcf80', 3.4]);
  parts.push([box(2.8, 0.04, 0.04, 0, 1.6, -0.68), '#ffcf80', 1.1]);
  return paint(parts);
}

function kiosk(): BufferGeometry {
  return paint([
    [box(2.3, 1, 1.5, 0, 0.5, 0), '#2a5a4a'], [box(2.3, 1.3, 0.1, 0, 1.65, -0.7), '#2a5a4a'], [box(0.1, 1.3, 1.5, -1.1, 1.65, 0), '#2a5a4a'], [box(0.1, 1.3, 1.5, 1.1, 1.65, 0), '#2a5a4a'],
    [box(2.6, 0.22, 1.9, 0, 2.4, 0.1), '#1e3a32'], [box(2.1, 1.2, 0.05, 0, 1.65, -0.62), '#ffd9a0', 0.75],
    ...[...Array(10)].map((_, i) => [box(0.3, 0.4, 0.06, -0.8 + (i % 5) * 0.4, 1.3 + Math.floor(i / 5) * 0.55, -0.56), ['#c8382a', '#2a6ac8', '#d8b020', '#e8e0d0', '#2a8a5a'][i % 5], 0.3] as Part),
    [box(2.2, 0.06, 0.3, 0, 1.03, 0.78), '#8a8478'], [box(1.8, 0.05, 0.08, 0, 2.27, 0.7), '#ffe2b0', 2.6],
  ]);
}

/** a striped show tent, three metres in radius at scale one */
function tent(): BufferGeometry {
  const parts: Part[] = [[cyl(3, 3.1, 2.4, 0, 1.2, 0, 16), '#e8e0cc'], [new ConeGeometry(3.4, 2.1, 16).translate(0, 3.45, 0), '#ffffff']];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push([new CylinderGeometry(3.04, 3.14, 2.38, 2, 1, true, a, Math.PI / 8).translate(0, 1.2, 0), '#8a2a34']);
    parts.push([new ConeGeometry(3.42, 2.11, 2, 1, true, a, Math.PI / 8).translate(0, 3.46, 0), '#8a2a34']);
  }
  // the lit way in, pennant and a ring of bulbs under the eaves
  parts.push([box(1.3, 1.9, 0.12, 0, 0.95, 3.08), '#ffca80', 0.8], [cyl(0.05, 0.05, 1.1, 0, 5, 0, 6), '#6a4a34'], [box(0.7, 0.34, 0.03, 0.36, 5.35, 0), '#d8a020']);
  for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; parts.push([box(0.09, 0.09, 0.09, Math.sin(a) * 3.34, 2.42, Math.cos(a) * 3.34), '#ffcf80', 3]); }
  return paint(parts);
}

/** the lit canopy of a picture palace; unit width, wall at z = 0 */
function marquee(): BufferGeometry {
  const parts: Part[] = [[box(1, 1.5, 2.3, 0, 0.75, 1.15), '#5a1a20'], [box(0.92, 1.24, 0.06, 0, 0.75, 2.32), '#e8dcc0', 0.45]];
  for (let i = 0; i <= 30; i++) for (const y of [0.05, 1.45]) parts.push([box(0.008, 0.09, 0.09, -0.48 + i * 0.032, y, 2.37), '#ffd890', 3.2]);
  for (let i = 0; i <= 8; i++) for (const x of [-0.502, 0.502]) parts.push([box(0.006, 0.09, 0.09, x, 0.05, 0.2 + i * 0.26), '#ffd890', 3.2]);
  for (let i = 0; i < 9; i++) parts.push([box(0.012, 0.04, 0.16, -0.4 + i * 0.1, -0.01, 1.5), '#ffe8c0', 2.6]);
  // lit poster cases either side of the doors, and the doors themselves
  for (const x of [-0.36, 0.36]) {
    parts.push([box(0.12, 2.1, 0.08, x, -1.9, 0.08), '#d8c088', 0.5], [box(0.085, 1.0, 0.09, x, -1.6, 0.1), x < 0 ? '#2a5a9a' : '#a8382a', 0.55], [box(0.085, 0.5, 0.09, x, -2.5, 0.1), '#14101a', 0]);
  }
  parts.push([box(0.4, 2.7, 0.06, 0, -2.15, 0.06), '#ffca80', 0.55]);
  for (let i = 0; i <= 4; i++) parts.push([box(0.012, 2.7, 0.1, -0.2 + i * 0.1, -2.15, 0.09), '#3a1c14']);
  return paint(parts);
}

/** a bank's columned front; unit width, wall at z = 0 */
function portico(): BufferGeometry {
  const stone = '#c8bfa8';
  const parts: Part[] = [];
  for (let i = 0; i < 3; i++) parts.push([box(1.04 - i * 0.012, 0.16, 1.9 - i * 0.28, 0, 0.08 + i * 0.16, (1.9 - i * 0.28) / 2), '#9a9284']);
  for (let i = 0; i < 6; i++) {
    const x = -0.45 + i * 0.18;
    // each column is uplit from its foot, so it is brightest at the bottom
    parts.push([box(0.052, 0.22, 0.6, x, 0.6, 1), stone, 0.2], [box(0.04, 1.3, 0.46, x, 1.35, 1), stone, 0.16], [box(0.038, 1.5, 0.44, x, 2.75, 1), stone, 0.06], [box(0.036, 1.5, 0.42, x, 4.25, 1), stone], [box(0.056, 0.2, 0.62, x, 5.1, 1), stone]);
    parts.push([box(0.022, 0.07, 0.14, x, 0.52, 1.36), '#ffdca0', 2.6]);
  }
  parts.push([box(1.04, 1.1, 1.3, 0, 5.75, 0.65), stone], [box(1.08, 0.14, 1.45, 0, 6.37, 0.72), '#aaa290']);
  parts.push([prism([[-0.54, 6.44], [0.54, 6.44], [0, 7.7]]).scale(1, 1, 1.35).translate(0, 0, 0.67), stone]);
  parts.push([box(0.22, 3.4, 0.1, 0, 2.2, 0.08), '#4a3418'], [box(0.19, 0.5, 0.11, 0, 4.2, 0.1), '#ffcf88', 0.9]);
  for (const x of [-0.3, 0.3]) parts.push([box(0.12, 2.3, 0.08, x, 2.3, 0.06), '#d8a860', 0.35]);
  return paint(parts);
}

function bikeRack(): BufferGeometry {
  const parts: Part[] = [[box(2.4, 0.05, 0.05, 0, 0.05, 0), '#4a4a52']];
  const bike = (x: number, frame: string) => {
    for (const z of [-0.52, 0.52]) parts.push([new TorusGeometry(0.32, 0.03, 4, 12).rotateY(Math.PI / 2).translate(x, 0.34, z), '#14141a']);
    parts.push([beam([x, 0.34, -0.52], [x, 0.78, -0.2], 0.045), frame], [beam([x, 0.78, -0.2], [x, 0.4, 0.02], 0.045), frame],
      [beam([x, 0.4, 0.02], [x, 0.34, -0.52], 0.045), frame], [beam([x, 0.78, -0.2], [x, 0.82, 0.36], 0.045), frame],
      [beam([x, 0.4, 0.02], [x, 0.82, 0.36], 0.045), frame], [beam([x, 0.34, 0.52], [x, 0.98, 0.34], 0.045), frame],
      [box(0.4, 0.035, 0.035, x, 0.98, 0.34), '#2a2a30'], [box(0.09, 0.05, 0.24, x, 0.84, -0.22), '#2a2a30']);
  };
  bike(-0.8, '#8a2a30');
  bike(0.1, '#1e5a7a');
  bike(0.75, '#6a6a30');
  return paint(parts);
}

function fountain(): BufferGeometry {
  const stone = '#9a9488';
  const parts: Part[] = [
    [cyl(5.4, 5.6, 0.7, 0, 0.35, 0, 24), stone], [cyl(4.9, 4.9, 0.04, 0, 0.71, 0, 24), '#10283c', 0], [cyl(0.6, 0.9, 2, 0, 1.4, 0, 10), stone],
    [cyl(2, 0.5, 0.4, 0, 2.5, 0, 16), stone], [cyl(0.2, 0.3, 1.2, 0, 3.2, 0, 8), stone], [cyl(1, 0.25, 0.25, 0, 3.8, 0, 12), stone],
    [new ConeGeometry(0.22, 1.7, 8).translate(0, 4.7, 0), '#90a8b8', 0.08],
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    parts.push([beam([Math.sin(a) * 1.9, 2.66, Math.cos(a) * 1.9], [Math.sin(a) * 3.1, 0.75, Math.cos(a) * 3.1], 0.07), '#90a8b8', 0.06]);
    parts.push([box(0.14, 0.08, 0.14, Math.sin(a) * 4.3, 0.76, Math.cos(a) * 4.3), '#ffe0a8', 2.4]);
  }
  return paint(parts);
}

/** the band's little pavilion in the park */
function bandstand(): BufferGeometry {
  const white = '#c8c4b4';
  const parts: Part[] = [[cyl(4.4, 4.6, 0.55, 0, 0.27, 0, 8), '#8a8478'], [new ConeGeometry(5.2, 1.9, 8).translate(0, 4.9, 0), '#2a6a5a'], [cyl(4.8, 4.8, 0.25, 0, 3.9, 0, 8), white], [cyl(0.05, 0.05, 0.9, 0, 6.2, 0, 6), '#c8a850']];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    parts.push([cyl(0.09, 0.11, 3.3, Math.sin(a) * 4.1, 2.2, Math.cos(a) * 4.1, 6), white]);
    for (let k = 0; k < 5; k++) {
      const t = a + (k / 5) * (Math.PI / 4);
      parts.push([new SphereGeometry(0.07, 5, 4).translate(Math.sin(t) * 4.45, 3.7 - Math.sin((k / 5) * Math.PI) * 0.25, Math.cos(t) * 4.45), '#ffd088', 3.2]);
    }
  }
  return paint(parts);
}

/** a clump of crowns, for the far view of a park; unit size */
function copse(): BufferGeometry {
  const r = rng(29);
  const parts: Part[] = [[box(0.08, 0.5, 0.08, 0, 0.25, 0), '#3a2a24']];
  for (let i = 0; i < 6; i++) parts.push([new IcosahedronGeometry(0.28 + r() * 0.16, 0).translate((r() - 0.5) * 0.7, 0.7 + r() * 0.3, (r() - 0.5) * 0.7), i % 2 ? '#ffffff' : '#c8c8c8']);
  return paint(parts);
}

export interface PropStyle {
  geometry: BufferGeometry;
  /** part of the skyline: built once for the whole city and never streamed */
  far?: boolean;
  shadow?: boolean;
  /** collision box: width, height, depth, centre height */
  solid?: [number, number, number, number];
}

/** every kind except the textured ones (sign, vsign, clock) */
export function propStyles(): Partial<Record<PropKind | 'tree1' | 'tree2' | 'cafe1', PropStyle>> {
  return {
    cornice: { geometry: ring(0.05), far: true },
    tent: { geometry: tent(), shadow: true, solid: [4.6, 3.4, 4.6, 1.7] },
    dentil: { geometry: dentils() },
    pier: { geometry: paint([[box(1, 1, 1, 0, 0.5, 0), W]]), far: true },
    stoop: { geometry: stoop(), shadow: true, solid: [2.1, 1.2, 1.6, 0.6] },
    escape: { geometry: fireEscape(), shadow: true },
    balcony: { geometry: paint([[box(3, 0.14, 1, 0, 0, 0.5), '#d8d2c4'], [box(3, 0.06, 0.05, 0, 1, 0.98), W], ...Array.from({ length: 11 }, (_, i) => [box(0.04, 1, 0.04, -1.45 + i * 0.29, 0.5, 0.98), W] as Part)]) },
    acwin: { geometry: paint([[box(0.82, 0.5, 0.5, 0, 0.25, 0.25), '#8a8c90'], [box(0.7, 0.32, 0.04, 0, 0.25, 0.52), '#3a3e48']]) },
    awning: { geometry: paint([...Array.from({ length: 8 }, (_, i) => [box(0.125, 0.07, 1.5, -0.4375 + i * 0.125, 0, 0).rotateX(0.42).translate(0, 0, 0.68), i % 2 ? '#f4efe4' : W] as Part),
      ...Array.from({ length: 8 }, (_, i) => [box(0.11, 0.3, 0.04, -0.4375 + i * 0.125, -0.44, 1.37), i % 2 ? '#f4efe4' : W] as Part)]), shadow: true },
    water: { geometry: waterTower(), shadow: true, far: true, solid: [4.2, 6, 4.2, 6.2] },
    ac: { geometry: paint([[box(2, 1.1, 1.6, 0, 0.55, 0), '#aeb4bd'], [cyl(0.55, 0.55, 0.12, 0, 1.16, 0), '#3a3f4c'], [box(1.7, 0.6, 0.05, 0, 0.55, 0.81), '#6b7280']]), shadow: true, solid: [2, 1.1, 1.6, 0.55] },
    vent: { geometry: paint([[cyl(0.25, 0.25, 1.2, 0, 0.6, 0), '#8d95a3'], [cyl(0.45, 0.45, 0.3, 0, 1.35, 0), '#c9ced6'], [box(1.8, 0.5, 0.7, 1.4, 0.25, 0.3), '#848b99']]) },
    antenna: { geometry: paint([[cyl(0.06, 0.3, 16, 0, 8, 0, 5), '#c9ced6'], [box(2.6, 0.08, 0.08, 0, 9, 0), '#c9ced6'], [box(1.6, 0.08, 0.08, 0, 12, 0), '#c9ced6'], [new SphereGeometry(0.3, 8, 6).translate(0, 16.1, 0), '#ff3d5a', 1.6]]), far: true },
    chimney: { geometry: paint([[box(1, 1.8, 0.7, 0, 0.9, 0), '#8a4a3a'], [box(1.2, 0.2, 0.9, 0, 1.85, 0), '#c9b8a0'], [cyl(0.14, 0.17, 0.55, -0.25, 2.2, 0), '#b0603f'], [cyl(0.14, 0.17, 0.55, 0.25, 2.2, 0), '#b0603f']]), shadow: true },
    bulkhead: { geometry: paint([[box(3, 2.6, 3.4, 0, 1.3, 0), W], [box(3.3, 0.2, 3.7, 0, 2.7, 0), '#6a6068'], [box(1, 2, 0.08, 0.5, 1, 1.72), '#4a3a44'], [box(0.5, 0.5, 0.06, -0.85, 1.6, 1.72), '#ffc46a', 0.9], [box(0.22, 0.1, 0.12, 0.5, 2.25, 1.75), '#ffd8a0', 2.4]]), shadow: true, solid: [3, 2.8, 3.4, 1.4] },
    skylight: { geometry: paint([[box(2.4, 0.3, 1.8, 0, 0.15, 0), '#77707a'], [prism([[-1.1, 0], [1.1, 0], [0, 0.7]]).scale(1, 1, 1.6).translate(0, 0.3, 0), '#9fd4e8']]) },
    dish: { geometry: paint([[cyl(0.06, 0.06, 1, 0, 0.5, 0), '#6b7280'], [new SphereGeometry(0.7, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3).rotateX(-Math.PI * 0.75).translate(0, 1.5, -0.3), '#e4e8ee'], [beam([0, 1, 0], [0, 1.4, 0.45], 0.05), '#6b7280']]) },
    planter: { geometry: paint([[box(1.8, 0.45, 0.6, 0, 0.22, 0), '#6b4a3a'], [new IcosahedronGeometry(0.4, 0).translate(-0.55, 0.65, 0), W], [new IcosahedronGeometry(0.5, 0).translate(0.05, 0.72, 0), '#d0d0d0'], [new IcosahedronGeometry(0.37, 0).translate(0.6, 0.62, 0), W]]) },
    spire: { geometry: spire(), far: true, shadow: true },
    band: { geometry: band(), far: true },
    duct: { geometry: paint([[box(4.2, 0.6, 0.6, 0, 0.55, 0), '#7a808a'], [box(0.6, 0.6, 2.6, 1.8, 0.55, 1.3), '#7a808a'], [box(0.75, 0.5, 0.75, -1.9, 1.05, 0), '#5a606a'], ...[-1.4, 0, 1.4].map((x) => [box(0.14, 0.3, 0.14, x, 0.12, 0), '#3a3e46'] as Part), ...[-1, 0.2, 1.2].map((x) => [box(0.1, 0.68, 0.68, x, 0.55, 0), '#666c76'] as Part)]) },
    rooflamp: { geometry: paint([[cyl(0.05, 0.07, 2.4, 0, 1.2, 0, 6), '#2a2a32'], [box(0.5, 0.08, 0.08, 0.2, 2.38, 0), '#2a2a32'], [box(0.26, 0.1, 0.18, 0.42, 2.3, 0), '#ffd9a0', 3.2]]) },
    cafe: { geometry: cafe(false) },
    cafe1: { geometry: cafe(true), shadow: true },
    stall: { geometry: stall(), shadow: true },
    kiosk: { geometry: kiosk(), shadow: true, solid: [2.3, 2.5, 1.5, 1.25] },
    marquee: { geometry: marquee(), far: true },
    portico: { geometry: portico(), shadow: true },
    bollard: { geometry: paint([[cyl(0.07, 0.09, 0.8, 0, 0.4, 0, 7), '#2a2a32'], [new SphereGeometry(0.09, 7, 5).translate(0, 0.82, 0), '#8a8880']]) },
    bikerack: { geometry: bikeRack() },
    grate: { geometry: paint([[box(1.6, 0.04, 1, 0, 0, 0), '#101014'], ...Array.from({ length: 9 }, (_, i) => [box(0.06, 0.05, 0.96, -0.72 + i * 0.18, 0.01, 0), '#3a3a42'] as Part)]) },
    fountain: { geometry: fountain(), shadow: true, far: true, solid: [8, 0.7, 8, 0.35] },
    bandstand: { geometry: bandstand(), shadow: true, far: true },
    copse: { geometry: copse(), far: true },
    sawtooth: { geometry: paint([0, 1, 2, 3].flatMap((i) => [
      [prism([[0, 0], [0.25, 0], [0.25, 1]]).translate(-0.5 + i * 0.25, 0, 0), W] as Part,
      [box(0.012, 0.8, 0.94, -0.5 + i * 0.25 + 0.252, 0.45, 0), '#a8dcf0'] as Part,
    ])), far: true },
    pyramid: { geometry: paint([[new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), W], [cyl(0.008, 0.008, 0.16, 0, 1.06, 0), '#f0d27a']]), far: true, shadow: true },
    wedge: { geometry: paint([[prism([[-0.5, 0], [0.5, 0], [0.5, 1], [0.38, 1]]), W]]), far: true },
    frame: { geometry: steelFrame(), far: true, shadow: true },
    crane: { geometry: crane(), far: true, shadow: true, solid: [2.4, 62, 2.4, 31] },
    lamp: { geometry: lampPost() },
    lantern: { geometry: lantern() },
    globe: { geometry: globeLamp() },
    bleachers: { geometry: bleachers(), shadow: true, solid: [10, 1.4, 5, 0.7] },
    excavator: { geometry: excavator(), shadow: true, solid: [2.2, 2.4, 3.4, 1.2] },
    railing: { geometry: railing() },
    dumpster: { geometry: paint([[box(2.2, 1.1, 1.1, 0, 0.75, 0), W], [box(2.3, 0.12, 1.2, 0, 1.36, -0.05), '#8a8a8a'], [box(0.14, 0.2, 1.14, -1.12, 0.95, 0), '#606060'], [box(0.14, 0.2, 1.14, 1.12, 0.95, 0), '#606060'],
      ...[-0.85, 0.85].flatMap((x) => [-0.4, 0.4].map((z) => [cyl(0.1, 0.1, 0.2, x, 0.1, z, 6), '#14141a'] as Part))]), shadow: true, solid: [2.2, 1.4, 1.1, 0.7] },
    barrier: { geometry: paint([[box(1.9, 0.26, 0.08, 0, 0.92, 0), '#d8d4cc'], ...[-0.66, -0.13, 0.4].map((x) => [box(0.26, 0.262, 0.085, x, 0.92, 0), '#c85018'] as Part), [box(1.9, 0.14, 0.06, 0, 0.55, 0), '#c85018'],
      ...[-0.8, 0.8].map((x) => [box(0.08, 1.05, 0.08, x, 0.52, 0), '#3a3a42'] as Part), ...[-0.8, 0.8].map((x) => [box(0.12, 0.06, 0.6, x, 0.03, 0), '#3a3a42'] as Part), [new SphereGeometry(0.08, 6, 5).translate(0.8, 1.12, 0), '#ffa020', 3.2]]) },
    cone: { geometry: paint([[box(0.42, 0.05, 0.42, 0, 0.03, 0), '#1c1c22'], [new ConeGeometry(0.17, 0.68, 8).translate(0, 0.39, 0), '#c85018'], [cyl(0.085, 0.105, 0.12, 0, 0.42, 0, 8), '#e8e4dc', 0.25]]) },
    meter: { geometry: paint([[cyl(0.04, 0.05, 1.05, 0, 0.52, 0, 6), '#4a4a54'], [box(0.24, 0.34, 0.16, 0, 1.2, 0), '#30343e'], [box(0.14, 0.09, 0.17, 0, 1.26, 0), '#9ab8a0', 0.3]]) },
    alleyfloor: { geometry: paint([[box(6.8, 0.03, 1, 0, 0.015, 0), '#1c1a20'], [box(0.5, 0.035, 1, 0, 0.018, 0), '#0e0d12']]) },
    tree: { geometry: tree(0), shadow: true },
    tree1: { geometry: tree(1), shadow: true },
    tree2: { geometry: tree(2), shadow: true },
    subway: { geometry: paint([[box(4.2, 1, 0.12, 0, 0.5, -1), '#1f6b4a'], [box(0.12, 1, 2, -2.1, 0.5, 0), '#1f6b4a'], [box(0.12, 1, 2, 2.1, 0.5, 0), '#1f6b4a'],
      [box(3.8, 0.06, 1.8, 0, 0.04, 0), '#0c0b14'], [cyl(0.07, 0.07, 2.6, 2.1, 1.3, 1, 6), '#2b2740'], [new SphereGeometry(0.32, 10, 8).translate(2.1, 2.8, 1), '#40d880', 1.6], [box(3.8, 0.04, 0.5, 0, 0.08, 0.5), '#ffc46a', 0.7]]) },
    container: { geometry: paint([[box(8, 2.6, 2.8, 0, 1.3, 0), W], ...[-3, -2, -1, 0, 1, 2, 3].map((x) => [box(0.18, 2.3, 2.86, x, 1.3, 0), '#d5d0c8'] as Part)]), shadow: true, solid: [8, 2.6, 2.8, 1.3] },
    hydrant: { geometry: paint([[cyl(0.17, 0.2, 0.62, 0, 0.31, 0), W], [new SphereGeometry(0.18, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.62, 0), W], [cyl(0.08, 0.08, 0.52, 0, 0.42, 0).applyMatrix4(new Matrix4().makeTranslation(0, -0.42, 0)).rotateZ(Math.PI / 2).translate(0, 0.42, 0), '#d8d8d8'], [cyl(0.25, 0.25, 0.08, 0, 0.04, 0), '#c0c0c0']]) },
    trash: { geometry: paint([[new IcosahedronGeometry(0.42, 1).scale(1, 0.85, 1).translate(0, 0.34, 0), '#1d1c26'], [new IcosahedronGeometry(0.37, 0).translate(0.55, 0.28, 0.1), '#26242f'], [new IcosahedronGeometry(0.3, 1).translate(0.2, 0.24, -0.45), '#1d1c26'], [cyl(0.3, 0.26, 0.9, -0.7, 0.45, 0), '#4a5a52'], [cyl(0.33, 0.33, 0.07, -0.7, 0.93, 0), '#6a7a72']]) },
    mailbox: { geometry: paint([[box(0.6, 0.9, 0.55, 0, 0.7, 0), '#2b4fb0'], [cyl(0.3, 0.3, 0.55, 0, 0, 0).rotateX(Math.PI / 2).translate(0, 1.15, 0), '#2b4fb0'], [box(0.08, 0.3, 0.08, -0.2, 0.15, 0), '#1c2350'], [box(0.08, 0.3, 0.08, 0.2, 0.15, 0), '#1c2350']]) },
    bench: { geometry: paint([[box(2, 0.1, 0.55, 0, 0.5, 0), '#8a5a38'], [box(2, 0.45, 0.08, 0, 0.9, -0.28), '#8a5a38'], [box(0.1, 0.5, 0.5, -0.85, 0.25, 0), '#2b2740'], [box(0.1, 0.5, 0.5, 0.85, 0.25, 0), '#2b2740']]) },
    cart: { geometry: paint([[box(1.7, 0.85, 0.9, 0, 0.85, 0), '#c9ced6'], [box(1.72, 0.3, 0.92, 0, 0.75, 0), W], [cyl(0.3, 0.3, 0.12, 0, 0, 0).rotateX(Math.PI / 2).translate(-0.55, 0.3, 0.5), '#1c1a2c'], [cyl(0.3, 0.3, 0.12, 0, 0, 0).rotateX(Math.PI / 2).translate(0.55, 0.3, 0.5), '#1c1a2c'],
      [cyl(0.035, 0.035, 1.5, 0.3, 2, 0), '#6b7280'], [new ConeGeometry(1.25, 0.5, 8).translate(0.3, 2.95, 0), W], [cyl(1.26, 1.26, 0.1, 0.3, 2.68, 0, 8), '#f4efe4'], [new SphereGeometry(0.11, 6, 5).translate(0.3, 2.5, 0), '#ffd27a', 3.5], [box(1.5, 0.06, 0.04, 0, 1.3, 0.47), '#ffb060', 1.2]]), shadow: true },
    busstop: { geometry: paint([[box(3.6, 0.1, 1.5, 0, 2.55, 0), '#3b4a5a'], [box(3.5, 2.1, 0.05, 0, 1.35, -0.7), '#8fc4dc'], [box(0.09, 2.55, 0.09, -1.75, 1.27, -0.7), '#3b4a5a'], [box(0.09, 2.55, 0.09, 1.75, 1.27, -0.7), '#3b4a5a'], [box(0.09, 2.55, 0.09, 1.75, 1.27, 0.65), '#3b4a5a'], [box(1.1, 1.6, 0.1, -1.1, 1.3, -0.66), '#c84a6a', 0.55], [box(0.7, 0.5, 0.11, -1.1, 1.5, -0.66), '#ffe9b0', 0.9], [box(3.3, 0.05, 1.2, 0, 2.47, 0), '#e8f0ff', 0.6], [box(2.2, 0.1, 0.45, 0.4, 0.55, -0.45), '#8a5a38']]) },
    car: { geometry: carGeometry(false), shadow: true, solid: [1.95, 1.5, 4.4, 0.75] },
    van: { geometry: vanGeometry(false), shadow: true, solid: [2.05, 2.3, 4.6, 1.15] },
    // market goods: stacked slatted crates with fruit, casks, and strings of pennants
    crates: { geometry: paint([
      ...([[0, 0.28, 0, 0.1], [0.68, 0.28, 0.08, -0.15], [0.3, 0.84, 0.04, 0.35]] as const).flatMap(([x, y, z, a]) => [
        [box(0.62, 0.52, 0.62).rotateY(a).translate(x, y, z), '#9a6a3a'] as Part,
        [box(0.66, 0.07, 0.66).rotateY(a).translate(x, y + 0.14, z), '#c89a5c'] as Part,
        [box(0.66, 0.07, 0.66).rotateY(a).translate(x, y - 0.14, z), '#c89a5c'] as Part,
      ]),
      ...[[-0.12, 0.6, 0.1, '#c8402c'], [0.1, 0.6, -0.1, '#e8902c'], [0.66, 0.6, 0.1, '#8ab03c'], [0.22, 1.16, 0.0, '#c8402c'], [0.42, 1.16, 0.1, '#e8b830']].map(([x, y, z, c]) => [new SphereGeometry(0.13, 7, 5).translate(x as number, y as number, z as number), c as string] as Part),
    ]), shadow: true },
    barrels: { geometry: paint([[-0.42, 0], [0.42, 0.12]].flatMap(([x, z]) => [
      [cyl(0.3, 0.3, 0.92, x, 0.46, z, 12), '#7a4a2a'] as Part,
      [cyl(0.34, 0.34, 0.5, x, 0.46, z, 12), '#8a5a34'] as Part,
      ...[0.1, 0.46, 0.82].map((y) => [cyl(0.355, 0.355, 0.05, x, y, z, 12), '#2a2a30'] as Part),
    ])), shadow: true },
    bunting: { geometry: paint([
      [box(10, 0.025, 0.025, 0, 0, 0), '#2a2a32'],
      ...Array.from({ length: 17 }, (_, i) => [new ConeGeometry(0.2, 0.42, 3).rotateX(Math.PI).scale(1, 1, 0.12).translate(-4.6 + i * 0.575, -0.22, 0), ['#e8503c', '#f4c430', '#3a9a8a', '#f4efe4', '#7a5ac8'][i % 5]] as Part),
    ]) },
    pond: { geometry: paint([[new CylinderGeometry(0.5, 0.5, 0.06, 28), '#060e1a', 0], [new TorusGeometry(0.5, 0.012, 5, 28).rotateX(Math.PI / 2).translate(0, 0.04, 0), '#8a8274']]), far: true },
  };
}

export const signPlane = () => new PlaneGeometry(1, 1);
