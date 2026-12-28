// Geometry library for everything that is not a plain building volume. Wall props
// are authored with the wall at z = 0 and +z pointing outwards.
import {
  BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry, CircleGeometry, Matrix4, OctahedronGeometry, PlaneGeometry,
  Shape, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import type { PropKind } from './layout';
import { box, cyl, paint, type Part } from './vehicles';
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
  parts.push([box(4, 0.25, 4, 0, 3.2, 0), '#4a3a34'], [cyl(2.2, 2.3, 4.2, 0, 5.4, 0, 12), '#c4743e']);
  for (const y of [3.8, 5.3, 7.1]) parts.push([new CylinderGeometry(2.34, 2.34, 0.14, 12, 1, true).translate(0, y, 0), '#2b2530']);
  parts.push([new ConeGeometry(2.6, 1.7, 12).translate(0, 8.35, 0), '#3a5a8a'], [cyl(0.12, 0.12, 0.6, 0, 9.4, 0), '#2b2530']);
  for (let y = 0.5; y < 7.4; y += 0.7) parts.push([box(0.5, 0.05, 0.05, 0, y, 2.38), '#2b2530']);
  return paint(parts);
}

function fireEscape(): BufferGeometry {
  const parts: Part[] = [[box(3.6, 0.08, 1.15, 0, 0, 0.58), W], [box(3.6, 0.06, 0.06, 0, 1.0, 1.13), W]];
  for (let k = -4; k <= 4; k++) parts.push([box(0.035, 1, 0.035, k * 0.43, 0.5, 1.13), W]);
  for (const x of [-1.78, 1.78]) parts.push([box(0.06, 0.06, 1.1, x, 1, 0.57), W], [box(0.05, 1, 0.05, x, 0.5, 0.6), W], [beam([x, -0.55, 0.02], [x, 0, 0.9], 0.07), W]);
  // ladder up to the next landing
  for (const z of [0.55, 0.95]) parts.push([beam([-1.35, 0.05, z], [0.85, 3.15, z], 0.07), W]);
  for (let i = 1; i < 7; i++) parts.push([box(0.06, 0.05, 0.42, -1.35 + i * 0.314, 0.05 + i * 0.443, 0.75), W]);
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

const grey = (v: number) => `#${Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0').repeat(3)}`;

/** a sprig: six pointed leaves round a middle, facing `out`; its normals follow the crown's */
function sprig(at: Vector3, out: Vector3, size: number, turn: number): BufferGeometry {
  const side = new Vector3(out.z, 0, -out.x);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize();
  const up = out.clone().cross(side);
  const pos: number[] = [], nor: number[] = [];
  const point = (r: number, a: number, lift: number) => at.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).addScaledVector(out, lift);
  for (let k = 0; k < 6; k++) {
    const a = turn + (k / 6) * Math.PI * 2;
    for (const v of [at, point(size, a - 0.34, -size * 0.12), point(size, a + 0.34, -size * 0.12)]) pos.push(v.x, v.y, v.z), nor.push(out.x, out.y, out.z);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  return g;
}

/**
 * A crown of many leafy sprigs over a forked trunk, darker underneath and lit on
 * top, so that it reads as foliage and not as boulders.
 */
function tree(variant: number): BufferGeometry {
  const r = rng(11 + variant * 7);
  const parts: Part[] = [[cyl(0.14, 0.3, 2.8, 0, 1.4, 0, 7), '#5a3a34'], [cyl(0.36, 0.42, 0.16, 0, 0.08, 0, 8), '#3a2a2a']];
  for (const [x, y, z] of [[0.8, 3.6, 0.3], [-0.7, 3.5, -0.4], [0.1, 3.9, -0.8], [-0.2, 4.2, 0.7]]) parts.push([beam([0, 2.1, 0], [x, y, z], 0.1), '#5a3a34']);
  const [cy, rx, ry] = variant === 1 ? [5, 1.25, 2.3] : variant === 2 ? [4.4, 2.4, 1.3] : [4.6, 1.9, 1.8];
  const count = 104;
  for (let i = 0; i < count; i++) {
    const a = i * 2.399963, v = 1 - (2 * (i + 0.5)) / count, q = Math.sqrt(1 - v * v);
    const push = 0.74 + r() * 0.36;
    const out = new Vector3(Math.cos(a) * q, v, Math.sin(a) * q).normalize();
    const at = new Vector3(Math.cos(a) * q * rx * push, cy + v * ry * push, Math.sin(a) * q * rx * push);
    const shade = 150 + 105 * Math.min(1, Math.max(0, (v + 1) / 2 + (r() - 0.5) * 0.35));
    parts.push([sprig(at, out, 0.4 + r() * 0.2, r() * 6), grey(shade)]);
  }
  // the shaded heart of the crown, so that nothing shows through
  parts.push([new IcosahedronGeometry(rx * 0.74, 1).scale(1, ry / rx, 1).translate(0, cy, 0), '#909090']);
  return paint(parts);
}

/** the same seen from far off: a trunk and three lumps */
export function farTree(): BufferGeometry {
  return paint([
    [cyl(0.16, 0.3, 2.8, 0, 1.4, 0, 5), '#5a3a34'],
    [new IcosahedronGeometry(1.75, 0).translate(0, 4.5, 0), '#d8d8d8'],
    [new IcosahedronGeometry(1.15, 0).translate(1, 3.8, 0.3), '#b0b0b0'],
    [new IcosahedronGeometry(1.15, 0).translate(-0.8, 3.9, -0.6), '#c0c0c0'],
  ]);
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

/** a newspaper box on the kerb; the body takes its colour */
function newsbox(): BufferGeometry {
  return paint([
    [box(0.55, 0.95, 0.45, 0, 0.72, 0), W], [box(0.42, 0.34, 0.04, 0, 0.92, 0.24), '#cfe0ea', 0.15], [box(0.3, 0.06, 0.05, 0, 0.66, 0.25), '#22222a'],
    [box(0.62, 0.08, 0.5, 0, 1.23, 0), '#3a3a42'], [box(0.08, 0.26, 0.08, -0.18, 0.13, 0), '#22222a'], [box(0.08, 0.26, 0.08, 0.18, 0.13, 0), '#22222a'],
  ]);
}

/** the ticket booth behind the red steps, under a glowing canopy */
function booth(): BufferGeometry {
  const parts: Part[] = [
    [box(9, 2.6, 2.6, 0, 1.3, 0), '#e8e4dc'], [box(9.6, 0.5, 3.6, 0, 2.9, 0), '#b01c28'], [box(9.62, 0.12, 3.62, 0, 2.62, 0), '#ffd070', 2.2],
    [box(7.6, 0.55, 0.12, 0, 3.45, -1.5), '#ffe8b0', 1.6],
  ];
  for (let x = -3.3; x <= 3.4; x += 1.65) parts.push([box(1.1, 0.9, 0.08, x, 1.45, -1.32), '#ffdca0', 1.4], [box(1.3, 0.1, 0.3, x, 0.95, -1.42), '#3a3a42']);
  return paint(parts);
}

/** an iron post with a clock face either side */
function clockpost(): BufferGeometry {
  const iron = '#1c2a24';
  return paint([
    [cyl(0.09, 0.16, 3.6, 0, 1.8, 0, 8), iron], [cyl(0.24, 0.3, 0.5, 0, 0.25, 0, 8), iron],
    [cyl(0.55, 0.55, 0.3, 0, 0, 0, 16).rotateX(Math.PI / 2).translate(0, 4.15, 0), iron], [cyl(0.44, 0.44, 0.32, 0, 0, 0, 16).rotateX(Math.PI / 2).translate(0, 4.15, 0), '#f4ead0', 0.9],
    [box(0.05, 0.34, 0.34, 0, 4.26, 0), iron], [new SphereGeometry(0.12, 8, 6).translate(0, 4.85, 0), '#c8a850'],
  ]);
}

/** the lit ball on the south tower's mast: our own, a cage of warm lamps */
function orb(): BufferGeometry {
  return paint([
    [new IcosahedronGeometry(2.1, 1), '#ffe6b0', 2.4], [new TorusGeometry(2.3, 0.09, 6, 24), '#8a8a94'],
    [new TorusGeometry(2.3, 0.09, 6, 24).rotateY(Math.PI / 2), '#8a8a94'], [new TorusGeometry(2.3, 0.09, 6, 24).rotateX(Math.PI / 2), '#ff8a3a', 1.8],
  ]);
}

/** a pole with the two street names at right angles */
function signpost(): BufferGeometry {
  return paint([
    [cyl(0.05, 0.06, 3.4, 0, 1.7, 0, 6), '#4a4e5a'],
    [box(1.15, 0.24, 0.05, 0, 3.48, 0), '#14663c'], [box(0.9, 0.07, 0.06, 0, 3.48, 0), '#e8f4ec'],
    [box(0.05, 0.24, 1.15, 0, 3.76, 0), '#14663c'], [box(0.06, 0.07, 0.9, 0, 3.76, 0), '#e8f4ec'],
    [box(0.36, 0.44, 0.04, 0, 2.5, 0.07), '#e8e4dc'], [box(0.24, 0.07, 0.05, 0, 2.6, 0.08), '#c83030'], [box(0.24, 0.05, 0.05, 0, 2.45, 0.08), '#22222a'],
  ]);
}

/** eight metres... half that: one bay of a sidewalk shed, green boards on steel legs */
function scaffold(): BufferGeometry {
  const steel = '#6a7078';
  const parts: Part[] = [[box(8, 0.16, 2.7, 0, 3.35, 0), '#5a4a3a'], [box(8.02, 0.95, 0.1, 0, 3.9, 1.32), '#1e6a48'], [box(8.04, 0.1, 0.12, 0, 4.4, 1.32), '#e8e4dc']];
  for (const x of [-3.85, 0, 3.85]) for (const z of [-1.15, 1.15]) parts.push([box(0.12, 3.3, 0.12, x, 1.65, z), steel]);
  for (const x of [-3.85, 0]) parts.push([beam([x, 0.4, 1.15], [x + 3.85, 3.2, 1.15], 0.05), steel]);
  for (const x of [-2, 2]) parts.push([box(0.5, 0.1, 0.22, x, 3.2, 0), '#ffe2b0', 2.2]);
  return paint(parts);
}

/** rubbish bags heaped on the kerb, and a carton or two */
function bags(): BufferGeometry {
  const parts: Part[] = [];
  const at: [number, number, number, number][] = [[0, 0.3, 0, 0.38], [0.55, 0.26, 0.1, 0.32], [-0.5, 0.27, -0.05, 0.33], [0.2, 0.68, 0.02, 0.28]];
  for (const [x, y, z, r] of at) parts.push([new IcosahedronGeometry(r, 0).scale(1, 0.85, 1).rotateY(x * 7).translate(x, y, z), '#20202a'], [box(0.07, 0.12, 0.07, x, y + r * 0.82, z), '#20202a']);
  parts.push([box(0.5, 0.34, 0.4, 1.05, 0.17, 0).rotateY(0.1), '#a8804c'], [box(0.52, 0.04, 0.1, 1.05, 0.36, 0), '#c8a068']);
  return paint(parts);
}

/** an old glazed call box */
function phone(): BufferGeometry {
  const red = '#a82028';
  const parts: Part[] = [[box(0.95, 0.12, 0.95, 0, 2.5, 0), red], [box(1.02, 0.14, 1.02, 0, 0.07, 0), '#2a2a32'], [box(0.7, 0.2, 0.98, 0, 2.34, 0), '#f0e8d0', 0.8]];
  for (const x of [-0.45, 0.45]) for (const z of [-0.45, 0.45]) parts.push([box(0.09, 2.35, 0.09, x, 1.26, z), red]);
  for (const y of [0.75, 1.55]) parts.push([box(0.92, 0.06, 0.04, 0, y, 0.45), red], [box(0.04, 0.06, 0.92, 0.45, y, 0), red], [box(0.04, 0.06, 0.92, -0.45, y, 0), red]);
  parts.push([box(0.86, 2.1, 0.03, 0, 1.25, -0.44), '#8ab4c8', 0.2], [box(0.3, 0.5, 0.14, 0, 1.4, -0.34), '#22222a']);
  return paint(parts);
}

/** a spread of ivy lying flat on a wall, about two metres by three */
function ivy(): BufferGeometry {
  const r = rng(53);
  const parts: Part[] = [];
  for (let i = 0; i < 46; i++) {
    const t = r(), x = (r() - 0.5) * 2.2 * (1 - t * 0.6), y = t * 3.4 + r() * 0.4;
    parts.push([sprig(new Vector3(x, y, 0.06 + r() * 0.12), new Vector3((r() - 0.5) * 0.5, (r() - 0.5) * 0.5, 1).normalize(), 0.24 + r() * 0.16, r() * 6), grey(160 + r() * 95)]);
  }
  return paint(parts);
}

/** a rounded shrub in a tub, for roofs and terraces */
function bush(): BufferGeometry {
  const r = rng(61);
  const parts: Part[] = [[cyl(0.5, 0.42, 0.5, 0, 0.25, 0, 8), '#6a4434']];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.399963, v = 1 - i / 26, q = Math.sqrt(Math.max(0, 1 - v * v));
    const out = new Vector3(Math.cos(a) * q, v, Math.sin(a) * q).normalize();
    parts.push([sprig(out.clone().multiplyScalar(0.62).add(new Vector3(0, 0.62, 0)), out, 0.3 + r() * 0.12, r() * 6), grey(160 + 95 * v)]);
  }
  parts.push([new IcosahedronGeometry(0.52, 1).translate(0, 0.75, 0), '#8c8c8c']);
  return paint(parts);
}

/** a copper dome with a lantern on it, one unit across */
function dome(): BufferGeometry {
  const parts: Part[] = [
    [cyl(0.52, 0.52, 0.12, 0, 0.06, 0, 16), '#d8d2c4'], [new SphereGeometry(0.47, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.12, 0), '#5aa892'],
    [cyl(0.09, 0.1, 0.18, 0, 0.66, 0, 8), '#e8e0cc'], [new SphereGeometry(0.1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.75, 0), '#5aa892'], [cyl(0.008, 0.008, 0.22, 0, 0.94, 0, 4), '#d8b050'],
  ];
  for (let i = 0; i < 8; i++) parts.push([new TorusGeometry(0.475, 0.012, 4, 8, Math.PI / 2).rotateY((i / 8) * Math.PI * 2).translate(0, 0.12, 0), '#3a7a68']);
  return paint(parts);
}

/** a steep slate roof with a flat crown and dormer windows, one unit square */
function mansard(): BufferGeometry {
  const parts: Part[] = [
    [new CylinderGeometry(0.36 * Math.SQRT2, 0.5 * Math.SQRT2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), '#4a5470'],
    [box(0.76, 0.06, 0.76, 0, 1.02, 0), '#d8d2c4'],
  ];
  for (const [x, z] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (const u of [-0.2, 0.2]) {
    const px = x ? x * 0.43 : u, pz = z ? z * 0.43 : u;
    parts.push([box(x ? 0.07 : 0.11, 0.42, z ? 0.07 : 0.11, px, 0.45, pz), '#e8e0cc'], [box(x ? 0.072 : 0.07, 0.3, z ? 0.072 : 0.07, px + x * 0.001, 0.43, pz + z * 0.001), '#ffd890', 0.7]);
  }
  return paint(parts);
}

/** a fluted column with its base and capital, one unit tall and across */
function column(): BufferGeometry {
  const parts: Part[] = [[box(1.1, 0.04, 1.1, 0, 0.02, 0), '#c8b898'], [cyl(0.36, 0.42, 0.9, 0, 0.49, 0, 12), '#e8dcc0'], [cyl(0.52, 0.36, 0.04, 0, 0.955, 0, 12), '#e8dcc0'], [box(1.14, 0.03, 1.14, 0, 0.987, 0), '#c8b898']];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    parts.push([box(0.035, 0.86, 0.035, Math.sin(a) * 0.39, 0.49, Math.cos(a) * 0.39), '#b8a888']);
  }
  return paint(parts);
}

/** a stone owl sitting upright, one unit tall */
function owl(): BufferGeometry {
  const c = '#8a8070', d = '#6a6256';
  const parts: Part[] = [
    [new SphereGeometry(0.3, 10, 8).scale(1, 1.35, 0.9).translate(0, 0.4, 0), c], [new SphereGeometry(0.25, 10, 8).scale(1.1, 0.9, 1).translate(0, 0.85, 0.03), c],
    [new SphereGeometry(0.22, 8, 6).scale(0.8, 1.2, 0.5).translate(0, 0.4, 0.2), '#a89c88'], [new ConeGeometry(0.05, 0.14, 4).rotateX(Math.PI).translate(0, 0.8, 0.3), '#c8a040'],
  ];
  for (const s of [-1, 1]) {
    parts.push([new ConeGeometry(0.07, 0.2, 4).rotateZ(-s * 0.3).translate(s * 0.18, 1.08, 0), d]);
    parts.push([new SphereGeometry(0.09, 8, 6).scale(1, 1, 0.4).translate(s * 0.1, 0.89, 0.26), '#e8d8a0', 0.4], [new SphereGeometry(0.04, 6, 4).translate(s * 0.1, 0.89, 0.3), '#1a1410']);
    parts.push([new SphereGeometry(0.2, 8, 6).scale(0.45, 1.5, 0.9).translate(s * 0.27, 0.38, -0.03), d], [box(0.12, 0.06, 0.22, s * 0.12, 0.03, 0.14), '#c8a040']);
  }
  return paint(parts);
}

/** a tall lit window with a round head, in a stone surround: one unit across and high, facing +z */
function arch(): BufferGeometry {
  const parts: Part[] = [[box(0.9, 0.7, 0.04, 0, 0.35, 0.02), '#ffffff', 0.55], [new CircleGeometry(0.45, 20, 0, Math.PI).scale(1, 0.62, 1).translate(0, 0.7, 0.04), '#ffffff', 0.55]];
  for (const x of [-0.225, 0, 0.225]) parts.push([box(0.018, x ? 0.94 : 0.98, 0.04, x, x ? 0.47 : 0.49, 0.05), '#3a2a22']);
  for (const y of [0.02, 0.24, 0.47, 0.7]) parts.push([box(0.92, 0.014, 0.04, 0, y, 0.05), '#3a2a22']);
  for (const x of [-0.485, 0.485]) parts.push([box(0.07, 0.72, 0.1, x, 0.36, 0.05), '#d8c8a8']);
  parts.push([new TorusGeometry(0.485, 0.036, 5, 20, Math.PI).scale(1, 0.62, 1).translate(0, 0.7, 0.05), '#d8c8a8'], [box(0.12, 0.08, 0.14, 0, 1.0, 0.06), '#e8dcc0']);
  return paint(parts);
}

/** the triangular gable over a portico, one unit each way, with a round window */
function pediment(): BufferGeometry {
  const face = new Shape();
  face.moveTo(-0.5, 0); face.lineTo(0.5, 0); face.lineTo(0, 1); face.closePath();
  const parts: Part[] = [[new ExtrudeGeometry(face, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5), '#d8c8a8']];
  const slope = Math.atan2(1, 0.5), len = Math.hypot(0.5, 1);
  for (const s of [-1, 1]) parts.push([box(len, 0.09, 1.08).rotateZ(-s * slope).translate(s * 0.255, 0.51, 0), '#e8dcc0']);
  parts.push([box(1.04, 0.08, 1.08, 0, 0.02, 0), '#e8dcc0'], [new CircleGeometry(0.055, 16).scale(1, 5.4, 1).translate(0, 0.42, 0.505), '#8a7a66']);
  return paint(parts);
}

/** trailing creeper, hanging from its top edge (y = 3.4) and facing +z */
function vine(): BufferGeometry {
  const r = rng(67);
  const parts: Part[] = [];
  for (let i = 0; i < 40; i++) {
    const t = r(), x = (r() - 0.5) * 2 * (1 - t * 0.5), y = 3.4 - t * t * 3.4;
    parts.push([sprig(new Vector3(x, y, 0.1 + r() * 0.2), new Vector3((r() - 0.5) * 0.6, (r() - 0.5) * 0.6, 1).normalize(), 0.24 + r() * 0.18, r() * 6), grey(160 + r() * 95)]);
  }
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

/** a garden pavilion: eight posts, a rail, and a pointed roof */
function gazebo(): BufferGeometry {
  const white = '#d8d4c6';
  const parts: Part[] = [[cyl(3.1, 3.3, 0.35, 0, 0.17, 0, 8), '#9a948a'], [new ConeGeometry(3.7, 1.7, 8).translate(0, 4.15, 0), '#3a6a72'], [cyl(3.4, 3.4, 0.2, 0, 3.25, 0, 8), white],
    [new ConeGeometry(0.16, 0.8, 6).translate(0, 5.3, 0), '#c8a850'], [new SphereGeometry(0.14, 6, 4).translate(0, 3, 0), '#ffd088', 2.6]];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, b = a + Math.PI / 4;
    parts.push([box(0.14, 2.9, 0.14, Math.sin(a) * 2.85, 1.8, Math.cos(a) * 2.85), white]);
    // (open on two sides)
    if (i % 4) parts.push([beam([Math.sin(a) * 2.85, 1.25, Math.cos(a) * 2.85], [Math.sin(b) * 2.85, 1.25, Math.cos(b) * 2.85], 0.08), white]);
  }
  return paint(parts);
}

/** four metres of post-and-rail, a metre high, along x */
function parkFence(): BufferGeometry {
  const wood = '#4a3a2e';
  const parts: Part[] = [];
  for (const x of [-2, 0, 2]) parts.push([box(0.11, 1.05, 0.11, x, 0.52, 0), wood]);
  for (const y of [0.5, 0.92]) parts.push([box(4, 0.08, 0.06, 0, y, 0), '#5a4838']);
  return paint(parts);
}

/** an oval bed thick with flowers; the blooms take its colour */
function flowerBed(): BufferGeometry {
  const r = rng(53);
  const parts: Part[] = [[cyl(1.9, 2.05, 0.16, 0, 0.08, 0, 10).scale(1, 1, 0.66), '#4a3424']];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4, far = Math.sqrt((i + 0.5) / 26);
    const x = Math.cos(a) * far * 1.7, z = Math.sin(a) * far * 1.1;
    if (i % 3 === 0) parts.push([new OctahedronGeometry(0.27 + r() * 0.1, 0).scale(1, 0.75, 1).translate(x, 0.24, z), i % 2 ? '#3f7a30' : '#549a3a']);
    else parts.push([new OctahedronGeometry(0.14 + r() * 0.08, 0).translate(x, 0.36 + r() * 0.16, z), W]);
  }
  return paint(parts);
}

/** a plank table with a bench fixed either side */
function picnicTable(): BufferGeometry {
  const wood = '#9a6a40', dark = '#5a4030';
  const parts: Part[] = [[box(1.8, 0.08, 0.8, 0, 0.76, 0), wood]];
  for (const z of [-0.66, 0.66]) parts.push([box(1.8, 0.07, 0.28, 0, 0.45, z), wood]);
  for (const x of [-0.65, 0.65]) parts.push([box(0.08, 0.74, 0.5, x, 0.37, 0), dark], [box(0.08, 0.07, 1.55, x, 0.4, 0), dark]);
  return paint(parts);
}

/** a football goal, five metres wide, its mouth to +z */
function goal(): BufferGeometry {
  const white = '#e8e8e4', net = '#b8bcc0';
  const parts: Part[] = [[box(5.1, 0.1, 0.1, 0, 2.05, 0), white], [box(5, 0.04, 0.04, 0, 1.9, -1.1), white]];
  for (const x of [-2.5, 2.5]) parts.push([box(0.1, 2.1, 0.1, x, 1.05, 0), white], [beam([x, 2.05, 0], [x, 1.9, -1.1], 0.04), white], [beam([x, 1.9, -1.1], [x, 0, -1.5], 0.04), white]);
  for (let x = -2.2; x <= 2.21; x += 0.55) parts.push([beam([x, 1.9, -1.1], [x, 0, -1.5], 0.015), net]);
  for (const y of [0.4, 0.9, 1.4]) parts.push([box(5, 0.015, 0.015, 0, y, -1.5 + (y / 1.9) * 0.4), net]);
  return paint(parts);
}

/** a volleyball net on two poles, eight metres along x */
function volleyNet(): BufferGeometry {
  const parts: Part[] = [];
  for (const x of [-4, 4]) parts.push([cyl(0.06, 0.07, 2.6, x, 1.3, 0, 6), '#d8a030']);
  for (const y of [1.5, 1.75, 2.0, 2.25, 2.45]) parts.push([box(8, y > 2.4 ? 0.09 : 0.015, 0.02, 0, y, 0), '#e8e8e4']);
  for (let x = -3.6; x <= 3.61; x += 0.4) parts.push([box(0.015, 0.95, 0.015, x, 1.98, 0), '#c8ccd0']);
  return paint(parts);
}

/** a sun umbrella stuck in the grass; its cloth takes its colour */
function parasol(): BufferGeometry {
  return paint([[cyl(0.03, 0.03, 1.9, 0, 0.95, 0, 5), '#d8d8d8'], [new ConeGeometry(1.25, 0.42, 8).translate(0, 2.05, 0), W], [cyl(1.26, 1.26, 0.07, 0, 1.82, 0, 8), '#f4efe4']]);
}

/** a kite on its line: the flyer stands at the origin, the kite rides high ahead */
function kite(): BufferGeometry {
  const at: [number, number, number] = [0, 13, 7];
  const tri = (a: number[], b: number[], c: number[]) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([...a, ...b, ...c, ...a, ...c, ...b]), 3));
    g.computeVertexNormals();
    return g;
  };
  const [x, y, z] = at;
  const top = [x, y + 1.1, z + 0.3], left = [x - 0.75, y + 0.25, z], right = [x + 0.75, y + 0.25, z], foot = [x, y - 0.9, z - 0.3], mid = [x, y + 0.25, z];
  const parts: Part[] = [[beam([0, 1.3, 0.2], [x, y, z], 0.015), '#d8d8d8'],
    [tri(top, left, mid), W, 0.25], [tri(top, mid, right), '#f4d040', 0.25], [tri(left, foot, mid), '#3ab0e0', 0.25], [tri(mid, foot, right), W, 0.25]];
  for (let i = 1; i < 5; i++) parts.push([tri([x + Math.sin(i * 1.9) * 0.3, y - 0.9 - i * 0.55, z - 0.3 - i * 0.2], [x + 0.25, y - 1.05 - i * 0.55, z - 0.3 - i * 0.2], [x - 0.25, y - 1.05 - i * 0.55, z - 0.3 - i * 0.2]), i % 2 ? '#e8503c' : '#f4d040', 0.2]);
  return paint(parts);
}

/** a dog facing +z: on its feet, or sat on its haunches; the coat takes its colour */
export function dog(sat: boolean): BufferGeometry {
  const nose = '#1c1418';
  const parts: Part[] = [];
  const body = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0, color = W) => parts.push([box(w, h, d).rotateX(tilt).translate(x, y, z), color]);
  if (sat) {
    body(0.3, 0.3, 0.6, 0, 0.36, -0.06, -0.75);
    body(0.34, 0.2, 0.3, 0, 0.12, -0.2);
    for (const x of [-0.1, 0.1]) body(0.08, 0.42, 0.09, x, 0.21, 0.2);
    body(0.07, 0.07, 0.34, 0, 0.06, -0.46);
  } else {
    body(0.28, 0.28, 0.66, 0, 0.45, -0.04);
    for (const x of [-0.1, 0.1]) for (const z of [-0.3, 0.24]) body(0.08, 0.34, 0.09, x, 0.17, z);
    body(0.07, 0.07, 0.34, 0, 0.66, -0.46, 0.7);
  }
  const up = sat ? 0.12 : 0;
  body(0.24, 0.23, 0.24, 0, 0.66 + up, 0.33);
  body(0.13, 0.11, 0.18, 0, 0.61 + up, 0.52);
  body(0.07, 0.06, 0.04, 0, 0.64 + up, 0.62, 0, nose);
  for (const x of [-0.11, 0.11]) body(0.06, 0.16, 0.09, x, 0.76 + up, 0.29, 0, '#8a7a70');
  return paint(parts);
}

/** a clump of crowns, for the far view of a park; unit size */
function copse(): BufferGeometry {
  const r = rng(29);
  const parts: Part[] = [[box(0.08, 0.5, 0.08, 0, 0.25, 0), '#3a2a24']];
  for (let i = 0; i < 6; i++) parts.push([new IcosahedronGeometry(0.28 + r() * 0.16, 0).translate((r() - 0.5) * 0.7, 0.7 + r() * 0.3, (r() - 0.5) * 0.7), i % 2 ? '#ffffff' : '#c8c8c8']);
  return paint(parts);
}

/** a little rowing boat with its oars out; the hull takes its colour */
function rowboat(): BufferGeometry {
  const hull = new Shape();
  hull.moveTo(0, 1.55); hull.quadraticCurveTo(0.8, 0.9, 0.72, -0.2); hull.lineTo(0.5, -1.35); hull.lineTo(-0.5, -1.35); hull.lineTo(-0.72, -0.2); hull.quadraticCurveTo(-0.8, 0.9, 0, 1.55);
  const shell = new ExtrudeGeometry(hull, { depth: 0.34, bevelEnabled: false, curveSegments: 5 }).rotateX(Math.PI / 2).translate(0, 0.3, 0);
  const inside = shell.clone().scale(0.82, 0.3, 0.86).translate(0, 0.23, 0);
  const parts: Part[] = [[shell, W], [inside, '#7a5434']];
  for (const z of [-0.8, 0.1]) parts.push([box(1.06, 0.06, 0.26, 0, 0.37, z), '#c8a070']);
  for (const s of [-1, 1]) parts.push([box(1.5, 0.05, 0.06).rotateZ(-s * 0.16).translate(s * 1.3, 0.33, 0.1), '#c8a070'], [box(0.42, 0.03, 0.18).rotateZ(-s * 0.16).translate(s * 2.1, 0.2, 0.1), '#c8a070']);
  return paint(parts);
}

/** water lily pads, with a flower among them */
function lily(): BufferGeometry {
  const r = rng(71);
  const parts: Part[] = [];
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, far = 0.15 + i * 0.16;
    parts.push([new CircleGeometry(0.2 + r() * 0.14, 7, r() * 6, Math.PI * 1.8).rotateX(-Math.PI / 2).translate(Math.cos(a) * far, 0.02 + i * 0.001, Math.sin(a) * far), i % 2 ? '#3a7a30' : '#4a8a38']);
  }
  parts.push([new ConeGeometry(0.11, 0.1, 6, 1, true).rotateX(Math.PI).translate(0.3, 0.09, 0.1), '#f8e8f0'], [new SphereGeometry(0.035, 5, 3).translate(0.3, 0.1, 0.1), '#f0c830']);
  return paint(parts);
}

/** a blanket spread on the grass, with a basket and a bottle on it */
function blanket(): BufferGeometry {
  const parts: Part[] = [[box(1.9, 0.03, 1.6, 0, 0.02, 0), W], [box(1.92, 0.032, 0.14, 0, 0.022, -0.45), '#f4efe4'], [box(1.92, 0.032, 0.14, 0, 0.022, 0.45), '#f4efe4'],
    [box(0.42, 0.26, 0.3, 0.1, 0.16, 0.05), '#a8743c'], [box(0.06, 0.2, 0.03, 0.1, 0.36, 0.05), '#8a5a2c'], [cyl(0.05, 0.05, 0.28, -0.25, 0.18, -0.1, 6), '#2a6a4a']];
  return paint(parts);
}

/** the wire cage behind home plate */
function backstop(): BufferGeometry {
  const steel = '#5a626a';
  const parts: Part[] = [];
  for (const [ax, az, bx, bz] of [[-4.4, 1.4, -2.2, 0], [-2.2, 0, 2.2, 0], [2.2, 0, 4.4, 1.4]]) {
    const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 0.55);
    for (let i = 0; i <= n; i++) {
      const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
      parts.push([box(i % n ? 0.025 : 0.1, 4, i % n ? 0.025 : 0.1, x, 2, z), steel]);
    }
    for (const y of [0.1, 1.1, 2.1, 3.1, 4]) parts.push([beam([ax, y, az], [bx, y, bz], y === 4 ? 0.08 : 0.025), steel]);
    parts.push([beam([ax, 4, az], [ax * 0.9, 4.9, az + 1.3], 0.06), steel], [beam([bx, 4, bz], [bx * 0.9, 4.9, bz + 1.3], 0.06), steel], [beam([ax * 0.9, 4.9, az + 1.3], [bx * 0.9, 4.9, bz + 1.3], 0.06), steel]);
  }
  return paint(parts);
}

/** a square of sand in a timber rim, with a bucket and two little heaps */
function sandbox(): BufferGeometry {
  const parts: Part[] = [[box(3.2, 0.08, 3.2, 0, 0.04, 0), '#d8bc84']];
  for (const s of [-1.65, 1.65]) parts.push([box(0.22, 0.3, 3.52, s, 0.15, 0), '#8a5a38'], [box(3.08, 0.3, 0.22, 0, 0.15, s), '#8a5a38']);
  parts.push([new ConeGeometry(0.45, 0.35, 7).translate(-0.6, 0.24, 0.3), '#d0b078'], [new ConeGeometry(0.3, 0.26, 7).translate(0.5, 0.2, -0.7), '#d0b078'],
    [cyl(0.16, 0.12, 0.24, 0.8, 0.2, 0.6, 7), '#d83a2a'], [box(0.08, 0.05, 0.4, 0.3, 0.11, 0.9), '#2a6ac8']);
  return paint(parts);
}

export interface PropStyle {
  geometry: BufferGeometry;
  /** part of the skyline: built once for the whole city and never streamed */
  far?: boolean;
  shadow?: boolean;
  /** collision box: width, height, depth, centre height */
  solid?: [number, number, number, number];
  /** a flight of steps instead: one box each, with how far in front of the prop it lies */
  stairs?: [number, number, number, number, number][];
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
    gazebo: { geometry: gazebo() },
    parkfence: { geometry: parkFence() },
    flowerbed: { geometry: flowerBed() },
    picnictable: { geometry: picnicTable() },
    goal: { geometry: goal() },
    volleynet: { geometry: volleyNet() },
    parasol: { geometry: parasol() },
    kite: { geometry: kite() },
    dog: { geometry: dog(false) },
    dogsit: { geometry: dog(true) },
    chalk: { geometry: paint([[box(1, 0.02, 0.16, 0, 0, 0), '#e8e8e0']]) },
    sawtooth: { geometry: paint([0, 1, 2, 3].flatMap((i) => [
      [prism([[0, 0], [0.25, 0], [0.25, 1]]).translate(-0.5 + i * 0.25, 0, 0), W] as Part,
      [box(0.012, 0.8, 0.94, -0.5 + i * 0.25 + 0.252, 0.45, 0), '#a8dcf0'] as Part,
    ])), far: true },
    pyramid: { geometry: paint([[new ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), W], [cyl(0.008, 0.008, 0.16, 0, 1.06, 0), '#f0d27a']]), far: true, shadow: true },
    wedge: { geometry: paint([[prism([[-0.5, 0], [0.5, 0], [0.5, 1], [0.38, 1]]), W]]), far: true },
    frame: { geometry: steelFrame(), far: true, shadow: true },
    crane: { geometry: crane(), far: true, shadow: true, solid: [2.4, 62, 2.4, 31] },
    newsbox: { geometry: newsbox(), solid: [0.6, 1.25, 0.5, 0.62] },
    signpost: { geometry: signpost() },
    scaffold: { geometry: scaffold(), shadow: true, solid: [8, 1, 2.7, 3.7] },
    bags: { geometry: bags() },
    phone: { geometry: phone(), solid: [1, 2.55, 1, 1.28] },
    ivy: { geometry: ivy() },
    bush: { geometry: bush() },
    dome: { geometry: dome(), far: true, shadow: true },
    column: { geometry: column(), far: true, shadow: true },
    owl: { geometry: owl(), far: true, shadow: true },
    arch: { geometry: arch(), far: true },
    pediment: { geometry: pediment(), far: true, shadow: true },
    vine: { geometry: vine(), far: true },
    mansard: { geometry: mansard(), far: true, shadow: true },
    booth: { geometry: booth(), shadow: true, solid: [9, 2.8, 2.6, 1.4] },
    clockpost: { geometry: clockpost(), shadow: true },
    orb: { geometry: orb(), far: true },
    lamp: { geometry: lampPost() },
    lantern: { geometry: lantern() },
    globe: { geometry: globeLamp() },
    bleachers: { geometry: bleachers(), shadow: true, stairs: Array.from({ length: 7 }, (_, i) => [10, 0.36 * (i + 1) + 0.28, 0.75, 0.18 * (i + 1) + 0.14, 1.9 - i * 0.75]) },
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
    rowboat: { geometry: rowboat(), shadow: true },
    lily: { geometry: lily() },
    blanket: { geometry: blanket() },
    backstop: { geometry: backstop(), shadow: true, solid: [4.4, 4, 0.2, 2] },
    sandbox: { geometry: sandbox() },
    pond: { geometry: paint([[new CylinderGeometry(0.5, 0.5, 0.06, 28), '#060e1a', 0], [new TorusGeometry(0.5, 0.012, 5, 28).rotateX(Math.PI / 2).translate(0, 0.04, 0), '#8a8274']]), far: true },
  };
}

export const signPlane = () => new PlaneGeometry(1, 1);
