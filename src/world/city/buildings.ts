// Buildings raised from their real footprints and roof heights: a merged shell of
// walls and roofs per patch of city (dressed by the facade shader), and, close
// by, the parapets and cornices that give the rooflines their relief.
import { facing } from './signage';
import { BufferAttribute, BufferGeometry, Color, ShapeUtils, Vector2 } from 'three';
import { rng } from '../../core/math';
import { districtAt } from '../layout';
import { WALLS, type Walls } from '../palette';
import { ringArea, type Block, type P } from './data';
import { Style } from './format';

export interface Look { style: number; color: string; trim: string; seed: number }

const pick = <T>(list: T[], k: number) => list[Math.min(list.length - 1, Math.floor(k * list.length))];

/** what a building is made of: its age and height from the data, the rest by its seed */
export function lookOf(b: Block): Look {
  const r = rng(b.seed * 251 + Math.round(b.x * 7) + Math.round(b.z * 13) + 17);
  const d = districtAt(b.x, b.z);
  const walls: Walls = d === 'finance' ? WALLS.finance : d === 'brooklyn' ? WALLS.brooklyn : d === 'neon' ? WALLS.neon
    : d === 'docks' ? WALLS.docks : d === 'uptown' || d === 'park' ? WALLS.uptown : WALLS.midtown;
  const a = r(), c = r();
  let style: number, color: string;
  switch (b.style) {
    case Style.Walkup: style = pick([2, 7, 2, 3, 15], a); color = pick(walls.brick, c); break;
    case Style.Prewar:
      if (b.h > 60) { style = pick([12, 13, 15, 1, 13], a); color = pick(walls.deco, c); }
      else { style = pick([1, 13, 2, 3, 1], a); color = pick(c < 0.6 ? walls.stone : walls.brick, r()); }
      break;
    case Style.PostwarBrick: style = pick([2, 3, 13, 15], a); color = pick(c < 0.6 ? walls.brick : walls.office, r()); break;
    case Style.Glass:
      if (b.h > 45) { style = pick([0, 9, 14, 0, 12], a); color = pick(walls.glass, c); }
      else { style = pick([14, 6, 0, 13], a); color = pick(c < 0.5 ? walls.glass : walls.office, r()); }
      break;
    case Style.CastIron: style = pick([5, 10, 5], a); color = pick(c < 0.7 ? walls.stone : walls.office, r()); break;
    default: style = pick([8, 6, 2, 1, 13], a); color = pick(c < 0.5 ? walls.office : walls.brick, r());
  }
  return { style, color, trim: pick(walls.trim, r()), seed: b.seed };
}

/** the footprint turned so that walls face outwards */
export function outline(b: Block): P[] {
  return ringArea(b.ring) > 0 ? [...b.ring].reverse() : b.ring;
}

const tris = (ring: P[]) => ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), []);

const COLOR = new Color();

/** the walls and roofs of many buildings as one mesh */
export function shellGeometry(blocks: Block[]): BufferGeometry {
  let nv = 0, ni = 0;
  for (const b of blocks) { const n = b.ring.length; nv += n * 5; ni += n * 6 + (n - 2) * 3; }
  const position = new Float32Array(nv * 3), normal = new Int16Array(nv * 3), color = new Uint8Array(nv * 3);
  const wall = new Uint16Array(nv * 4), info = new Uint8Array(nv * 4), index = new Uint32Array(ni);
  let v = 0, i = 0;
  let rgb = [0, 0, 0], tag = [0, 0, 0, 0];
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, h: number, w: number, hh: number) => {
    position[v * 3] = x; position[v * 3 + 1] = y; position[v * 3 + 2] = z;
    normal[v * 3] = nx * 32767; normal[v * 3 + 1] = ny * 32767; normal[v * 3 + 2] = nz * 32767;
    color.set(rgb, v * 3);
    wall[v * 4] = u * 10; wall[v * 4 + 1] = h * 10; wall[v * 4 + 2] = w * 10; wall[v * 4 + 3] = hh * 10;
    info.set(tag, v * 4);
    return v++;
  };
  for (const b of blocks) {
    const ring = outline(b), look = lookOf(b), n = ring.length, H = b.h;
    COLOR.set(look.color);
    rgb = [COLOR.r * 255, COLOR.g * 255, COLOR.b * 255];
    tag = [look.style, look.seed, 0, 0];
    for (let k = 0; k < n; k++) {
      const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % n];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      // what is at the foot of this wall: shops (0), windows down to the ground (8), bare brick (16)
      const front = facing(b, k, ax, az, bx, bz).front;
      tag = [look.style, look.seed, front === 'home' ? 8 : front === 'blank' ? 16 : 0, 0];
      const p = vertex(ax, 0, az, nx, 0, nz, 0, 0, L, H);
      vertex(bx, 0, bz, nx, 0, nz, L, 0, L, H);
      vertex(bx, H, bz, nx, 0, nz, L, H, L, H);
      vertex(ax, H, az, nx, 0, nz, 0, H, L, H);
      index.set([p, p + 1, p + 2, p, p + 2, p + 3], i);
      i += 6;
    }
    const first = v;
    tag = [look.style, look.seed, 0, 0];
    for (const [x, z] of ring) vertex(x, H, z, 0, 1, 0, 0, 0, 0, 0);
    for (const [a, c, d] of tris(ring)) {
      const [ax, az] = ring[a], [cx, cz] = ring[c], [dx, dz] = ring[d];
      // wound to face the sky
      const up = (cz - az) * (dx - ax) - (cx - ax) * (dz - az) > 0;
      index[i++] = first + a; index[i++] = first + (up ? c : d); index[i++] = first + (up ? d : c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position.subarray(0, v * 3), 3));
  g.setAttribute('normal', new BufferAttribute(normal.subarray(0, v * 3), 3, true));
  g.setAttribute('color', new BufferAttribute(color.subarray(0, v * 3), 3, true));
  g.setAttribute('aWall', new BufferAttribute(wall.subarray(0, v * 4), 4));
  g.setAttribute('aInfo', new BufferAttribute(info.subarray(0, v * 4), 4));
  g.setIndex(new BufferAttribute(index.subarray(0, i), 1));
  g.computeBoundingSphere();
  return g;
}

/** height of the parapet that rings every roof */
export const PARAPET = 0.9;

/** quads in the plain painted material of props: position, normal, colour, no glow */
export class Quads {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private glow: number[] = [];
  private index: number[] = [];
  private rgb = new Color();

  /** four corners, counter-clockwise seen from the side it faces */
  quad(a: number[], b: number[], c: number[], d: number[], color: string, glow = 0) {
    const n = this.position.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.rgb.set(color);
    for (const p of [a, b, c, d]) {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(nx, ny, nz);
      this.color.push(this.rgb.r, this.rgb.g, this.rgb.b);
      this.glow.push(glow);
    }
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  get empty() { return !this.index.length; }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute('aGlow', new BufferAttribute(new Float32Array(this.glow), 1));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** parapets all round, and a moulded cornice on the older buildings */
export function trim(q: Quads, b: Block) {
  const ring = outline(b), look = lookOf(b), n = ring.length, H = b.h;
  if (H < 6) return;
  const moulded = (b.style === Style.Walkup || b.style === Style.Prewar || b.style === Style.CastIron) && H < 90;
  const top = H + PARAPET;
  for (let k = 0; k < n; k++) {
    const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % n];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1) continue;
    const nx = -(bz - az) / L, nz = (bx - ax) / L;
    // (from a to b reads left to right seen from outside)
    const o = (p: number, y: number, x: number, z: number) => [x + nx * p, y, z + nz * p];
    const band = (p0: number, p1: number, y0: number, y1: number, color: string) => {
      q.quad(o(p1, y0, ax, az), o(p1, y0, bx, bz), o(p1, y1, bx, bz), o(p1, y1, ax, az), color);
      q.quad(o(p1, y1, ax, az), o(p1, y1, bx, bz), o(p0, y1, bx, bz), o(p0, y1, ax, az), color);
      q.quad(o(p0, y0, ax, az), o(p0, y0, bx, bz), o(p1, y0, bx, bz), o(p1, y0, ax, az), color);
    };
    band(-0.3, 0.1, H - 0.25, top, look.trim);
    q.quad(o(-0.3, H, bx, bz), o(-0.3, H, ax, az), o(-0.3, top, ax, az), o(-0.3, top, bx, bz), look.trim);
    if (moulded) {
      band(0, 0.45, H - 0.55, H - 0.25, look.trim);
      band(0, 0.22, H - 1.15, H - 0.9, look.trim);
    }
    // the sill band above the shops
    if (L > 3 && H > 9) band(0, 0.16, 4.15, 4.4, look.trim);
  }
}
