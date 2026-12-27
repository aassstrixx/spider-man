// Coloured primitives merged into one geometry, for the things built in code.
// White parts take the instance colour.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry,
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
