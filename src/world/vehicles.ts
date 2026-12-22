// Cars and vans, shared by the traffic and by parked vehicles. White parts take
// the instance colour.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Shape,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** merge coloured primitives into one vertex-coloured geometry */
export function paint(parts: [BufferGeometry, string][]): BufferGeometry {
  return mergeGeometries(parts.map(([g, hex]) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    const c = new Color(hex);
    const col = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new BufferAttribute(col, 3));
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

export function wheels(front: number, rear: number, half = 0.92, radius = 0.38): [BufferGeometry, string][] {
  const out: [BufferGeometry, string][] = [];
  for (const x of [-half, half]) for (const z of [front, rear]) {
    out.push([new CylinderGeometry(radius, radius, 0.28, 10).rotateZ(Math.PI / 2).translate(x, radius, z), '#14121c']);
    out.push([new CylinderGeometry(radius * 0.55, radius * 0.55, 0.3, 8).rotateZ(Math.PI / 2).translate(x, radius, z), '#b9bfcc']);
  }
  return out;
}

const lamps = (z: number, y: number): [BufferGeometry, string][] => [
  [box(0.42, 0.16, 0.06, 0.62, y, z), '#fff6c8'], [box(0.42, 0.16, 0.06, -0.62, y, z), '#fff6c8'],
  [box(0.42, 0.15, 0.06, 0.62, y, -z), '#ff2438'], [box(0.42, 0.15, 0.06, -0.62, y, -z), '#ff2438'],
];

/** sedan body without wheels */
export function sedanBody(): [BufferGeometry, string][] {
  return [
    [profile([[-2.2, 0.45], [2.18, 0.45], [2.24, 0.82], [1.95, 0.98], [0.95, 1.06], [-1.45, 1.08], [-2.18, 1.0], [-2.24, 0.75]], 1.94), '#ffffff'],
    [profile([[-1.42, 1.04], [0.98, 1.02], [0.35, 1.6], [-0.95, 1.63]], 1.76), '#27416a'],
    [profile([[-0.98, 1.58], [0.4, 1.57], [0.28, 1.68], [-0.85, 1.7]], 1.66, 0.05), '#ffffff'],
    [box(1.82, 0.56, 0.1, 0, 1.33, -0.3), '#ffffff'],
    [box(1.96, 0.14, 4.3, 0, 0.5, 0), '#3a3a48'],
    ...lamps(2.24, 0.8),
  ];
}

export function vanBody(): [BufferGeometry, string][] {
  return [
    [profile([[-2.3, 0.45], [2.3, 0.45], [2.36, 1.05], [1.85, 1.35], [1.45, 2.3], [-2.26, 2.32], [-2.32, 0.7]], 2.04), '#ffffff'],
    [profile([[0.7, 1.38], [1.8, 1.38], [1.45, 2.12], [0.7, 2.14]], 2.08, 0), '#27416a'],
    [box(2.08, 0.16, 4.5, 0, 0.55, 0), '#3a3a48'],
    ...lamps(2.36, 0.9),
  ];
}

export const carGeometry = () => paint([...sedanBody(), ...wheels(1.4, -1.4)]);
export const vanGeometry = () => paint([...vanBody(), ...wheels(1.55, -1.5, 0.96)]);
