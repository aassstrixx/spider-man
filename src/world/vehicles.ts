// Cars and vans, shared by the traffic and by parked vehicles. White parts take
// the instance colour.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Shape,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** a primitive, its colour and optionally how brightly it glows on its own */
export type Part = [BufferGeometry, string] | [BufferGeometry, string, number];

/** merge coloured primitives into one vertex-coloured geometry */
export function paint(parts: Part[]): BufferGeometry {
  return mergeGeometries(parts.map(([g, hex, glow = 0]) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    const c = new Color(hex);
    const count = n.attributes.position.count;
    const col = new Float32Array(count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new BufferAttribute(col, 3));
    n.setAttribute('aGlow', new BufferAttribute(new Float32Array(count).fill(glow), 1));
    return n;
  }))!;
}
export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
export const cyl = (rt: number, rb: number, h: number, x = 0, y = 0, z = 0, seg = 10) => new CylinderGeometry(rt, rb, h, seg).translate(x, y, z);

/** extrude a side profile given as (z, y) points across the vehicle width */
export function profile(points: [number, number][], width: number, bevel = 0.08): BufferGeometry {
  const s = new Shape();
  points.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const g = new ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

export function wheels(front: number, rear: number, half = 0.9, radius = 0.38): Part[] {
  const out: Part[] = [];
  for (const x of [-half, half]) for (const z of [front, rear]) {
    out.push([new CylinderGeometry(radius, radius, 0.3, 9).rotateZ(Math.PI / 2).translate(x, radius, z), '#0c0a16']);
    out.push([new CylinderGeometry(radius * 0.58, radius * 0.58, 0.32, 7).rotateZ(Math.PI / 2).translate(x, radius, z), '#9aa4c8']);
    out.push([new CylinderGeometry(radius * 0.2, radius * 0.2, 0.34, 4).rotateZ(Math.PI / 2).translate(x, radius, z), '#2a2440']);
  }
  return out;
}

/** head lamps and tail lamps; parked cars keep them dark */
const lamps = (z: number, y: number, lit: boolean): Part[] => [
  [box(0.44, 0.15, 0.1, 0.6, y, z), '#fff0c0', lit ? 3.4 : 0.12], [box(0.44, 0.15, 0.1, -0.6, y, z), '#fff0c0', lit ? 3.4 : 0.12],
  [box(1.66, 0.09, 0.1, 0, y + 0.02, -z), '#ff1638', lit ? 2.2 : 0.18], [box(0.36, 0.16, 0.11, 0.66, y, -z), '#ff1638', lit ? 3 : 0.22], [box(0.36, 0.16, 0.11, -0.66, y, -z), '#ff1638', lit ? 3 : 0.22],
];

/** sedan body without wheels */
export function sedanBody(lit = true): Part[] {
  return [
    // lower shell with rounded nose and tail, then the glass house and roof
    [profile([[-2.18, 0.46], [-1.82, 0.42], [1.82, 0.42], [2.14, 0.48], [2.24, 0.68], [2.18, 0.84], [1.86, 0.95], [1.05, 1.04], [-1.4, 1.08], [-2.04, 1.04], [-2.22, 0.9], [-2.24, 0.66]], 1.94, 0.11), '#ffffff'],
    [profile([[-1.5, 1.05], [1.08, 1.02], [0.72, 1.36], [0.34, 1.58], [-0.1, 1.65], [-0.82, 1.62], [-1.2, 1.4]], 1.7, 0.1), '#1c2458', 0.12],
    [profile([[-0.98, 1.6], [0.3, 1.59], [0.12, 1.69], [-0.4, 1.73], [-0.86, 1.68]], 1.6, 0.07), '#ffffff'],
    [box(1.82, 0.56, 0.11, 0, 1.32, -0.32), '#ffffff'],
    // sills, bumpers, mirrors and a chrome line along the flank
    [box(1.98, 0.14, 4.1, 0, 0.47, 0), '#161226'],
    [box(1.8, 0.2, 0.14, 0, 0.56, 2.2), '#161226'], [box(1.8, 0.2, 0.14, 0, 0.56, -2.2), '#161226'],
    [box(1.96, 0.035, 3.3, 0, 0.93, -0.1), '#c8d4f4'],
    [box(0.18, 0.12, 0.2, 1.06, 1.14, 0.82), '#ffffff'], [box(0.18, 0.12, 0.2, -1.06, 1.14, 0.82), '#ffffff'],
    [box(0.6, 0.2, 0.06, 0, 0.7, 2.27), '#0e0b1e'],
    // grille bars and number plates
    ...[-0.06, 0, 0.06].map((dy): Part => [box(0.66, 0.018, 0.02, 0, 0.7 + dy, 2.31), '#c8d0e0']),
    [box(0.46, 0.13, 0.02, 0, 0.55, 2.29), '#f0e8c8'], [box(0.46, 0.13, 0.02, 0, 0.7, -2.31), '#f0e8c8'],
    // door seams, handles, the arches over the wheels
    ...[-0.985, 0.985].flatMap((x): Part[] => [
      [box(0.012, 0.52, 0.025, x, 0.77, 0.88), '#161226'], [box(0.012, 0.52, 0.025, x, 0.77, -0.3), '#161226'], [box(0.012, 0.52, 0.025, x, 0.77, -1.02), '#161226'],
      [box(0.03, 0.035, 0.18, x, 0.93, 0.08), '#d8e0f0'], [box(0.03, 0.035, 0.18, x, 0.93, -0.82), '#d8e0f0'],
      [box(0.03, 0.09, 1.02, x * 1.004, 0.86, 1.4), '#161226'], [box(0.03, 0.09, 1.02, x * 1.004, 0.86, -1.4), '#161226'],
    ]),
    // window frames either side and the wipers
    ...[-0.86, 0.86].flatMap((x): Part[] => [[box(0.04, 0.5, 0.07, x, 1.33, 0.36), '#161226'], [box(0.04, 0.035, 2.3, x, 1.1, -0.22), '#d8e0f0']]),
    [box(0.62, 0.02, 0.025, -0.3, 1.13, 0.99), '#0e0b1e'], [box(0.62, 0.02, 0.025, 0.4, 1.12, 1.0), '#0e0b1e'],
    ...lamps(2.22, 0.78, lit),
  ];
}

export function vanBody(lit = true): Part[] {
  return [
    [profile([[-2.3, 0.45], [2.16, 0.45], [2.36, 0.62], [2.36, 1.06], [1.9, 1.36], [1.5, 2.26], [1.3, 2.36], [-2.2, 2.36], [-2.34, 2.2], [-2.34, 0.62]], 2.04, 0.1), '#ffffff'],
    [profile([[0.66, 1.38], [1.84, 1.38], [1.46, 2.16], [0.66, 2.18]], 2.08, 0), '#1c2458', 0.12],
    [box(2.08, 0.18, 4.5, 0, 0.54, 0), '#161226'],
    [box(2.07, 0.3, 2.5, 0, 1.45, -0.9), '#2fd6c8', lit ? 0.35 : 0.08],
    ...[-1.035, 1.035].flatMap((x): Part[] => [
      [box(0.012, 1.6, 0.03, x, 1.35, 0.55), '#161226'], [box(0.012, 1.6, 0.03, x, 1.35, -0.55), '#161226'], [box(0.012, 1.6, 0.03, x, 1.35, -1.7), '#161226'],
      [box(0.03, 0.04, 0.2, x, 1.2, 0.35), '#d8e0f0'], [box(0.04, 0.1, 1.1, x, 0.95, 1.55), '#161226'], [box(0.04, 0.1, 1.1, x, 0.95, -1.5), '#161226'],
    ]),
    [box(0.7, 0.03, 0.03, 0, 0.82, 2.4), '#c8d0e0'], [box(0.7, 0.03, 0.03, 0, 0.7, 2.4), '#c8d0e0'], [box(0.46, 0.13, 0.02, 0, 0.56, 2.42), '#f0e8c8'],
    [box(0.02, 1.7, 0.03, 0, 1.45, -2.45), '#161226'], [box(1.7, 0.08, 1.9, 0, 2.42, -0.6), '#c8ccd4'],
    ...lamps(2.34, 0.88, lit),
  ];
}

export const carGeometry = (lit = true) => paint([...sedanBody(lit), ...wheels(1.4, -1.4)]);
export const vanGeometry = (lit = true) => paint([...vanBody(lit), ...wheels(1.55, -1.5, 0.95)]);
