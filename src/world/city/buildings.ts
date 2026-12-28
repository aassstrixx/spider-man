// Buildings raised from their real footprints and roof heights: a merged shell of
// walls and roofs per patch of city (dressed by the facade shader), and, close
// by, the parapets and cornices that give the rooflines their relief.
import { facing } from './signage';
import { BufferAttribute, BufferGeometry, Color, ShapeUtils, Vector2 } from 'three';
import { rng } from '../../core/math';
import { districtAt } from '../layout';
import { WALLS, type Walls } from '../palette';
import { inRing, onLand, ringArea, type Block, type P } from './data';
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
  // the little single-storey pavilions standing in the middle of Times Square: glass and dark metal, not masonry
  if (b.h < 6 && Math.abs(b.x) < 130 && Math.abs(b.z) < 450 && (b.x1 - b.x0) * (b.z1 - b.z0) < 200) { style = 16; color = '#4a5058'; }
  return { style, color, trim: pick(walls.trim, r()), seed: b.seed };
}

/** the architectural lighting at the head of a tower after dark */
export const enum Crown { None, Wash, Strip, Beacon }

/**
 * Which towers are lit at the top, and how. Worked out here alone, so that the
 * walls (drawn by the facade shader) and the halos about their lamps
 * (nightLights.ts) always agree. Real towers: a minority of the tall ones.
 */
export function crownLight(b: Block): Crown {
  if (b.h < 45) return Crown.None;
  const r = rng(b.seed * 97 + Math.round(b.x * 11) + Math.round(b.z * 5) + 3);
  const a = r(), c = r();
  const share = b.h > 150 ? 0.7 : b.h > 100 ? 0.45 : b.h > 70 ? 0.24 : b.style === Style.Prewar ? 0.08 : 0;
  if (a < share) return c < 0.7 ? Crown.Wash : Crown.Strip;
  return b.h > 60 && c < 0.2 ? Crown.Beacon : Crown.None;
}

/** how far down from the parapet a washed crown is lit, for a tier this tall (the facade shader's measure) */
export const crownDepth = (tall: number) => Math.min(tall, Math.min(14, Math.max(5, tall * 0.18)));

/**
 * The colour a building's lamps burn, linear: warm white mostly, amber, and now
 * and then red or blue, as in the real city. The same sum as `crownHue` in materials.ts.
 */
export function crownHue(seed: number): [number, number, number] {
  const k = (seed * 73 + 11) % 100;
  return k < 55 ? [1, 0.76, 0.46] : k < 85 ? [1, 0.5, 0.13] : k < 93 ? [1, 0.09, 0.04] : [0.2, 0.34, 1];
}

/** old stone setbacks high above the street are washed from their own ledge */
export function washedSetback(b: Block, style: number, foot: number): boolean {
  if (foot <= 28 || (style !== 1 && style !== 12 && style !== 13)) return false;
  return rng(b.seed * 131 + Math.round(b.x * 3) + Math.round(b.z * 7) + 11)() < 0.4;
}

/** the footprint turned so that walls face outwards */
export function outline(b: Block): P[] {
  return ringArea(b.ring) > 0 ? [...b.ring].reverse() : b.ring;
}

/** a storey-stack of a building: an outline raised from y0 to y1 */
export interface Tier { ring: P[]; y0: number; y1: number; extra?: boolean }

const shapes = new WeakMap<Block, Tier[]>();

/** `ring` drawn in towards the middle (x, z), or null where that would leave the outline */
function drawnIn(ring: P[], x: number, z: number, k: number): P[] | null {
  const out: P[] = ring.map(([px, pz]) => [x + (px - x) * k, z + (pz - z) * k]);
  for (let i = 0; i < out.length; i++) {
    const [ax, az] = out[i], [bx, bz] = out[(i + 1) % out.length];
    if (!inRing(ax, az, ring) || !inRing((ax + bx) / 2, (az + bz) / 2, ring)) return null;
  }
  return out;
}

/** the long, low sheds out on the piers: a raised clerestory along the ridge */
function monitor(b: Block): P[] | null {
  if (b.h < 6 || b.h > 20) return null;
  let ux = 1, uz = 0, best = 0;
  for (let i = 0; i < b.ring.length; i++) {
    const [ax, az] = b.ring[i], [bx, bz] = b.ring[(i + 1) % b.ring.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L > best) { best = L; ux = (bx - ax) / L; uz = (bz - az) / L; }
  }
  if (best < 45) return null;
  const us = b.ring.map(([x, z]) => x * ux + z * uz), vs = b.ring.map(([x, z]) => z * ux - x * uz);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const long = u1 - u0, wide = v1 - v0;
  if (long < wide * 2.2 || wide < 14 || Math.abs(ringArea(b.ring)) < long * wide * 0.82) return null;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const at = (u: number, v: number): P => [(um + u) * ux - (vm + v) * uz, (um + u) * uz + (vm + v) * ux];
  const reach = long / 2 + 45;
  const byWater = [[reach, 0], [-reach, 0], [0, wide / 2 + 30], [0, -wide / 2 - 30]].some(([u, v]) => !onLand(...at(u, v)));
  if (!byWater) return null;
  return [at(-long * 0.44, -wide * 0.17), at(long * 0.44, -wide * 0.17), at(long * 0.44, wide * 0.17), at(-long * 0.44, wide * 0.17)];
}

/**
 * The shape of a building above its footprint. The survey gives one outline and
 * a height; the setbacks, the plant rooms on the flat roofs and the clerestories
 * of the pier sheds are worked out here, the same for what is drawn and what is
 * solid. (Times Square is left as surveyed: its screens hang on those walls.)
 */
export function tiers(b: Block): Tier[] {
  let out = shapes.get(b);
  if (out) return out;
  out = [{ ring: b.ring, y0: 0, y1: b.h }];
  shapes.set(b, out);
  if (Math.abs(b.x) < 180 && Math.abs(b.z) < 480) return out;
  const shed = monitor(b);
  if (shed) {
    out.push({ ring: shed, y0: b.h, y1: b.h + 2.6, extra: true });
    return out;
  }
  const r = rng(b.seed * 613 + Math.round(b.x * 3) + Math.round(b.z * 5) + 7);
  const area = Math.abs(ringArea(b.ring)), fill = area / Math.max(1, (b.x1 - b.x0) * (b.z1 - b.z0));
  // setbacks, as the towers of the city step in on their way up
  if (b.h > 36 && area > 340 && fill > 0.6 && inRing(b.x, b.z, b.ring) && r() < 0.62) {
    const steps = b.h > 95 && area > 700 ? 2 : 1;
    let ring = b.ring, from = b.h * (steps > 1 ? 0.5 + r() * 0.16 : 0.64 + r() * 0.2);
    for (let i = 0; i < steps; i++) {
      const inner = drawnIn(ring, b.x, b.z, 0.72 + r() * 0.14);
      if (!inner) break;
      const last = out[out.length - 1];
      last.y1 = from;
      out.push({ ring: inner, y0: from, y1: b.h });
      ring = inner;
      from += (b.h - from) * (0.45 + r() * 0.2);
    }
  }
  // a plant room or a penthouse on a broad flat roof
  if (b.h > 15 && area > 240 && r() < 0.7) {
    const top = out[out.length - 1].ring;
    const room = inRing(b.x, b.z, top) ? drawnIn(top, b.x, b.z, 0.34 + r() * 0.2) : null;
    if (room) out.push({ ring: room, y0: b.h, y1: b.h + 2.8 + r() * 2.6, extra: true });
  }
  return out;
}

/** how high one would stand at a point of a building's roof */
export function roofAt(b: Block, x: number, z: number): number {
  let y = b.h;
  for (const t of tiers(b)) if (t.extra && inRing(x, z, t.ring)) y = Math.max(y, t.y1);
  return y;
}

const tris = (ring: P[]) => ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), []);

const COLOR = new Color();

/** the walls and roofs of many buildings as one mesh */
export function shellGeometry(blocks: Block[]): BufferGeometry {
  let nv = 0, ni = 0;
  for (const b of blocks) for (const t of tiers(b)) { const n = t.ring.length; nv += n * 5; ni += n * 6 + (n - 2) * 3; }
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
    const look = lookOf(b);
    COLOR.set(look.color);
    rgb = [COLOR.r * 255, COLOR.g * 255, COLOR.b * 255];
    const crown = crownLight(b);
    for (const tier of tiers(b)) {
      const ring = ringArea(tier.ring) > 0 ? [...tier.ring].reverse() : tier.ring, n = ring.length, foot = tier.y0, H = tier.y1;
      // (aInfo.w: the height a storey stack starts from, so it carries no shops and counts its own floors)
      const base = Math.min(255, Math.round(foot));
      // (form bits: 4 washed from its own foot, 64 and 128 the lighting of the head)
      const lights = (washedSetback(b, look.style, foot) ? 4 : 0) | (H >= b.h ? crown << 6 : 0);
      for (let k = 0; k < n; k++) {
        const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % n];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 0.05) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        // what is at the foot of this wall: shops (0), windows down to the ground (8), bare brick (16)
        const front = foot === 0 ? facing(b, k, ax, az, bx, bz).front : 'home';
        tag = [look.style, look.seed, (front === 'home' ? 8 : front === 'blank' || (tier.extra && H - foot < 3.5) ? 16 : 0) | lights, base];
        const p = vertex(ax, foot, az, nx, 0, nz, 0, 0, L, H - foot);
        vertex(bx, foot, bz, nx, 0, nz, L, 0, L, H - foot);
        vertex(bx, H, bz, nx, 0, nz, L, H - foot, L, H - foot);
        vertex(ax, H, az, nx, 0, nz, 0, H - foot, L, H - foot);
        index.set([p, p + 1, p + 2, p, p + 2, p + 3], i);
        i += 6;
      }
      const first = v;
      tag = [look.style, look.seed, 0, base];
      for (const [x, z] of ring) vertex(x, H, z, 0, 1, 0, 0, 0, 0, 0);
      for (const [a, c, d] of tris(ring)) {
        const [ax, az] = ring[a], [cx, cz] = ring[c], [dx, dz] = ring[d];
        // wound to face the sky
        const up = (cz - az) * (dx - ax) - (cx - ax) * (dz - az) > 0;
        index[i++] = first + a; index[i++] = first + (up ? c : d); index[i++] = first + (up ? d : c);
      }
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
  // (typed and grown by doubling: plain arrays of numbers leave much to be swept up)
  private position = new Float32Array(1536);
  private normal = new Float32Array(1536);
  private color = new Float32Array(1536);
  private glow = new Float32Array(512);
  private count = 0;
  private index: number[] = [];
  private rgb = new Color();

  /** four corners, counter-clockwise seen from the side it faces */
  quad(a: number[], b: number[], c: number[], d: number[], color: string, glow = 0) {
    const n = this.count;
    if ((n + 4) * 3 > this.position.length) {
      const grow = (from: Float32Array) => { const to = new Float32Array(from.length * 2); to.set(from); return to; };
      this.position = grow(this.position); this.normal = grow(this.normal); this.color = grow(this.color); this.glow = grow(this.glow);
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.rgb.set(color);
    for (let k = 0; k < 4; k++) {
      const p = k === 0 ? a : k === 1 ? b : k === 2 ? c : d, at = (n + k) * 3;
      this.position[at] = p[0]; this.position[at + 1] = p[1]; this.position[at + 2] = p[2];
      this.normal[at] = nx; this.normal[at + 1] = ny; this.normal[at + 2] = nz;
      this.color[at] = this.rgb.r; this.color[at + 1] = this.rgb.g; this.color[at + 2] = this.rgb.b;
      this.glow[n + k] = glow;
    }
    this.count += 4;
    this.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }

  get empty() { return !this.index.length; }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    const n = this.count;
    g.setAttribute('position', new BufferAttribute(this.position.slice(0, n * 3), 3));
    g.setAttribute('normal', new BufferAttribute(this.normal.slice(0, n * 3), 3));
    g.setAttribute('color', new BufferAttribute(this.color.slice(0, n * 3), 3));
    g.setAttribute('aGlow', new BufferAttribute(this.glow.slice(0, n), 1));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

/** parapets all round, and a moulded cornice on the older buildings */
export function trim(q: Quads, b: Block) {
  if (b.h < 6) return;
  for (const tier of tiers(b)) if (!tier.extra) crownOf(q, b, tier);
}

function crownOf(q: Quads, b: Block, tier: Tier) {
  const ring = ringArea(tier.ring) > 0 ? [...tier.ring].reverse() : tier.ring, look = lookOf(b), n = ring.length, H = tier.y1;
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
    if (L > 3 && H > 9 && tier.y0 === 0) band(0, 0.16, 4.15, 4.4, look.trim);
  }
}
