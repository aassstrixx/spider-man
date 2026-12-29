// Central Park, from its own survey: the lie of the land, lawns, woods, rock,
// water, paths and drives, the boundary wall, its trees and furniture. All of it
// is draped over one height field, which is also what the hero stands on.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import { rng } from '../../core/math';
import { Surface } from '../materials';
import type { Prop, Spot } from '../layout';
import { CHUNK, data, inRing, type P } from './data';
import { treeProp } from './dress';
import { GREENS } from './greenery';
import { Sheet } from './ground';

/** where the castle stands on its rock, for the landmark that is lifted onto it */
export const BELVEDERE: P = [62, -2754];
/** the side of a square of the height field, metres */
const CELL = 6;
const PATCH = 800;

let x0 = 0, z0 = 0, nx = 0, nz = 0;
let heights: Float32Array | null = null;
/** the level of each lake, in the order of the survey's water rings */
let levels: number[] = [];

const boundsOf = (ring: P[]) => {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const [x, z] of ring) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
  return [a, b, c, d];
};

function segDistance(x: number, z: number, a: P, b: P): number {
  const ex = b[0] - a[0], ez = b[1] - a[1], L = ex * ex + ez * ez;
  const t = L ? Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[1]) * ez) / L)) : 0;
  return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t);
}

const edgeDistance = (x: number, z: number, ring: P[]) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, segDistance(x, z, ring[i], ring[(i + 1) % ring.length]));
  return best;
};

const ease = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** the ground as surveyed, never below the streets round it (the hollows are filled) */
function surveyed(x: number, z: number): number {
  const t = data.park.terrain;
  const u = (x - t.x0) / t.cell, v = (z - t.z0) / t.cell;
  const i = Math.floor(u), j = Math.floor(v);
  if (i < 0 || j < 0 || i >= t.nx - 1 || j >= t.nz - 1) return 0;
  const k = j * t.nx + i, fx = u - i, fz = v - j;
  const top = t.h[k] + (t.h[k + 1] - t.h[k]) * fx, low = t.h[k + t.nx] + (t.h[k + t.nx + 1] - t.h[k + t.nx]) * fx;
  return Math.max(0, (top + (low - top) * fz) / 10);
}

function build() {
  const { park } = data;
  const [a, b, c, d] = boundsOf(park.outline);
  x0 = a - 2 * CELL;
  z0 = c - 2 * CELL;
  nx = Math.ceil((b - a) / CELL) + 5;
  nz = Math.ceil((d - c) / CELL) + 5;
  const h = new Float32Array(nx * nz);
  /** visit every corner of the field within `pad` of a box */
  const over = (bx0: number, bx1: number, bz0: number, bz1: number, pad: number, visit: (k: number, x: number, z: number) => void) => {
    const i1 = Math.min(nx - 1, Math.ceil((bx1 + pad - x0) / CELL)), j1 = Math.min(nz - 1, Math.ceil((bz1 + pad - z0) / CELL));
    for (let j = Math.max(0, Math.floor((bz0 - pad - z0) / CELL)); j <= j1; j++) {
      for (let i = Math.max(0, Math.floor((bx0 - pad - x0) / CELL)); i <= i1; i++) visit(j * nx + i, x0 + i * CELL, z0 + j * CELL);
    }
  };
  over(a, b, c, d, 0, (k, x, z) => {
    if (inRing(x, z, park.outline)) h[k] = surveyed(x, z) * ease(3, 26, edgeDistance(x, z, park.outline));
  });
  // rock outcrops stand proud of the turf
  for (const ring of park.areas.rock ?? []) {
    const [p, q, r, s] = boundsOf(ring);
    over(p, q, r, s, 0, (k, x, z) => {
      if (h[k] >= 0 && inRing(x, z, ring)) h[k] += Math.min(2.4, 0.5 + edgeDistance(x, z, ring) * 0.35) * ease(3, 20, edgeDistance(x, z, park.outline));
    });
  }
  // the lakes lie level, at the lowest of their own banks
  levels = (park.areas.water ?? []).map((ring) => {
    const at = ring.map(([x, z]) => surveyed(x, z) * ease(3, 26, edgeDistance(x, z, park.outline))).sort((p, q) => p - q);
    return at[Math.floor(at.length * 0.15)];
  });
  const flatten = (ring: P[], level: number, flat: number, slope: number) => {
    const [p, q, r, s] = boundsOf(ring);
    over(p, q, r, s, slope, (k, x, z) => {
      const d = inRing(x, z, ring) ? 0 : edgeDistance(x, z, ring);
      if (d < slope) h[k] = level + (h[k] - level) * ease(flat, slope, d);
    });
  };
  // (the bed a finger under the surface, so that the water covers the turf drawn on it)
  (park.areas.water ?? []).forEach((ring, n) => flatten(ring, levels[n] + 0.12, 7, 18));
  // every building stands on a level plot
  const plot = (ring: P[]) => flatten(ring, 0, 8, 24);
  for (const chunk of data.chunks) {
    for (const block of chunk.buildings) if (inRing(block.x, block.z, park.outline)) plot(block.ring);
  }
  // (and the park's own houses, the great museum among them)
  for (const ring of park.areas.building ?? []) plot(ring);
  // the little castle keeps the top of its rock
  const [cx, cz] = BELVEDERE;
  flatten(Array.from({ length: 16 }, (_, i): P => [cx + 19 * Math.cos((i / 16) * 6.283), cz + 19 * Math.sin((i / 16) * 6.283)]), 7, 3, 30);
  // the crossing roads are sunk below the park, as they are in life: here the land drops to them
  for (const road of park.lines.road ?? []) {
    for (let n = 1; n < road.p.length; n++) {
      const p = road.p[n - 1], q = road.p[n];
      over(Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1]), 22, (k, x, z) => {
        const d = segDistance(x, z, p, q);
        if (d < 22) h[k] *= ease(9, 22, d);
      });
    }
  }
  heights = h;
}

/** how high the ground stands here: nought everywhere outside the park */
export function parkHeight(x: number, z: number): number {
  if (!data) return 0;
  if (!heights) build();
  const u = (x - x0) / CELL, v = (z - z0) / CELL;
  const i = Math.floor(u), j = Math.floor(v);
  if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return 0;
  const k = j * nx + i, fx = u - i, fz = v - j, h = heights!;
  // (the same two triangles that are drawn and made solid)
  return fx > fz
    ? h[k] + (h[k + 1] - h[k]) * fx + (h[k + nx + 1] - h[k + 1]) * fz
    : h[k] + (h[k + nx + 1] - h[k + nx]) * fx + (h[k + nx] - h[k]) * fz;
}

/** the parts of the field that rise above the streets, as solid meshes */
export function parkSolids(): { vertices: Float32Array; indices: Uint32Array }[] {
  if (!heights) build();
  const h = heights!, out: { vertices: Float32Array; indices: Uint32Array }[] = [];
  const side = Math.round(200 / CELL);
  for (let bj = 0; bj < nz - 1; bj += side) {
    for (let bi = 0; bi < nx - 1; bi += side) {
      const vertices: number[] = [], indices: number[] = [];
      for (let j = bj; j < Math.min(nz - 1, bj + side); j++) {
        for (let i = bi; i < Math.min(nx - 1, bi + side); i++) {
          const k = j * nx + i;
          if (Math.max(h[k], h[k + 1], h[k + nx], h[k + nx + 1]) < 0.03) continue;
          const n = vertices.length / 3, x = x0 + i * CELL, z = z0 + j * CELL;
          vertices.push(x, h[k], z, x + CELL, h[k + 1], z, x + CELL, h[k + nx + 1], z + CELL, x, h[k + nx], z + CELL);
          indices.push(n, n + 2, n + 1, n, n + 3, n + 2);
        }
      }
      if (indices.length) out.push({ vertices: new Float32Array(vertices), indices: new Uint32Array(indices) });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the ground, draped

/** cut a polygon by the line through a and b, keeping what lies on the side of c */
function cut(poly: P[], a: P, b: P, c: P): P[] {
  const nx = a[1] - b[1], nz = b[0] - a[0];
  const s = Math.sign(nx * (c[0] - a[0]) + nz * (c[1] - a[1])) || 1;
  const side = (p: P) => s * (nx * (p[0] - a[0]) + nz * (p[1] - a[1]));
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], u = side(p), v = side(q);
    if (u >= 0) out.push(p);
    if ((u >= 0) !== (v >= 0)) out.push([p[0] + (q[0] - p[0]) * (u / (u - v)), p[1] + (q[1] - p[1]) * (u / (u - v))]);
  }
  return out;
}

class Drapes {
  /** by layer and patch of ground */
  readonly sheets = new Map<string, { sheet: Sheet; layer: number; i: number; j: number }>();

  /** `cell` is how finely the ground follows the height field, `lift` how far each layer stands above the last */
  constructor(private cell = CELL, private lift = 0.004) {}

  private sheet(layer: number, x: number, z: number): Sheet {
    const i = Math.floor(x / PATCH), j = Math.floor(z / PATCH), key = `${layer}:${i},${j}`;
    let s = this.sheets.get(key);
    if (!s) this.sheets.set(key, (s = { sheet: new Sheet(), layer, i, j }));
    return s.sheet;
  }

  /** one triangle of the plan, cut along the seams of the height field so it lies on it exactly */
  triangle(t: [P, P, P], kind: Surface, layer: number) {
    const surf: [number, number, number, number] = [kind, 0, 0, 0];
    const [a, b, c, d] = boundsOf(t);
    const edges: [P, P, P][] = [[t[0], t[1], t[2]], [t[1], t[2], t[0]], [t[2], t[0], t[1]]];
    const cell = this.cell;
    const i1 = Math.floor((b - x0) / cell), j1 = Math.floor((d - z0) / cell);
    for (let j = Math.floor((c - z0) / cell); j <= j1; j++) {
      for (let i = Math.floor((a - x0) / cell); i <= i1; i++) {
        const x = x0 + i * cell, z = z0 + j * cell;
        const p: P = [x, z], q: P = [x + cell, z], r: P = [x + cell, z + cell], s: P = [x, z + cell];
        for (const half of [[p, q, r], [p, r, s]] as [P, P, P][]) {
          let poly: P[] = half;
          for (const [e, f, g] of edges) {
            poly = cut(poly, e, f, g);
            if (poly.length < 3) break;
          }
          if (poly.length < 3) continue;
          const sheet = this.sheet(layer, x, z);
          const ids = poly.map(([u, v]) => sheet.vertex(u, parkHeight(u, v) + this.lift * layer, v, surf));
          for (let n = 2; n < ids.length; n++) sheet.tri(ids[0], ids[n - 1], ids[n]);
        }
      }
    }
  }

  ring(ring: P[], kind: Surface, layer: number) {
    if (ring.length < 3) return;
    for (const [a, b, c] of ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), [])) this.triangle([ring[a], ring[b], ring[c]], kind, layer);
  }

  /** a band of given width along a line */
  band(line: P[], width: number, kind: Surface, layer: number) {
    const half = width / 2;
    let left: P | null = null, right: P | null = null;
    for (let i = 0; i < line.length; i++) {
      const p = line[i], a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      const l: P = [p[0] - (dz / L) * half, p[1] + (dx / L) * half], r: P = [p[0] + (dz / L) * half, p[1] - (dx / L) * half];
      if (left && right) {
        this.triangle([left, right, r], kind, layer);
        this.triangle([left, r, l], kind, layer);
      }
      left = l; right = r;
    }
  }
}

/** the ball grounds: home plate is the sharpest corner of each, and the field opens from it */
function infields(): { home: P; from: number; sweep: number }[] {
  const out: { home: P; from: number; sweep: number }[] = [];
  for (const ring of data.park.areas.diamond ?? []) {
    let home = 0, sharpest = Infinity, from = 0, sweep = 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const far = (step: number) => {
        let k = i;
        for (let n = 0; n < ring.length; n++) {
          k = (k + step + ring.length) % ring.length;
          if (Math.hypot(ring[k][0] - p[0], ring[k][1] - p[1]) > 18) break;
        }
        return Math.atan2(ring[k][1] - p[1], ring[k][0] - p[0]);
      };
      const u = far(1), v = far(-1), turn = Math.atan2(Math.sin(v - u), Math.cos(v - u));
      if (Math.abs(turn) < sharpest) { sharpest = Math.abs(turn); home = i; from = u; sweep = turn; }
    }
    if (sharpest <= 2.2) out.push({ home: ring[home], from, sweep });
  }
  return out;
}

/** side of the patches the park's ground is split into */
export const PARK_PATCH = PATCH;

/**
 * The surfaces of the park, patch by patch, with the layer each lies on. The
 * `far` one is for patches at a distance: a grid four times as coarse, with
 * only the drives and roads drawn across it.
 */
export function parkGround(far = false): { sheet: Sheet; layer: number; i: number; j: number }[] {
  if (!heights) build();
  const { park } = data, d = far ? new Drapes(CELL * 4, 0.08) : new Drapes();
  const areas = park.areas, lines = park.lines;
  d.ring(park.outline, Surface.Lawn, 1);
  const cover: [string, Surface][] = [['wood', Surface.Wild], ['garden', Surface.Wild], ['grass', Surface.Lawn], ['sand', Surface.Sand], ['pitch', Surface.Field], ['diamond', Surface.Field], ['rock', Surface.Rock]];
  for (const [name, kind] of cover) for (const ring of areas[name] ?? []) d.ring(ring, kind, 2);
  for (const name of ['paving', 'playground', 'zoo']) for (const ring of areas[name] ?? []) d.ring(ring, Surface.Plaza, 2);
  // the rough, dark floor of the thickets that stand between the lawns
  for (const ring of groves()) d.ring(ring, Surface.Wild, 2);
  // the infields: a quarter round of red clay from home plate
  for (const { home: [hx, hz], from, sweep } of infields()) {
    const arc: P[] = [[hx, hz]];
    for (let n = 0; n <= 10; n++) arc.push([hx + Math.cos(from + (sweep * n) / 10) * 27, hz + Math.sin(from + (sweep * n) / 10) * 27]);
    d.ring(arc, Surface.Sand, 3);
  }
  const bands: [string, number, Surface, number][] = [['stream', 3, Surface.Rock, 2], ['bridle', 3.6, Surface.Sand, 3], ['path', 2.8, Surface.Path, 3], ['steps', 3, Surface.Stone, 4], ['drive', 9, Surface.Asphalt, 4], ['road', 11, Surface.Asphalt, 4], ['mall', 7, Surface.Plaza, 4]];
  for (const [name, width, kind, layer] of bands) {
    if (far && name !== 'drive' && name !== 'road') continue;
    for (const l of lines[name] ?? []) d.band(l.p, l.w ?? width, kind, layer);
  }
  return [...d.sheets.values()];
}

/** the sheets of water, level, with their own normals */
export function parkWater(): BufferGeometry | null {
  if (!heights) build();
  const position: number[] = [];
  (data.park.areas.water ?? []).concat(data.park.areas.basin ?? []).forEach((ring, n) => {
    const y = (levels[n] ?? parkHeight(ring[0][0], ring[0][1])) + 0.4;
    for (const [a, b, c] of ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), [])) {
      const [p, q, r] = [ring[a], ring[b], ring[c]];
      const up = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) > 0;
      for (const v of up ? [p, q, r] : [p, r, q]) position.push(v[0], y, v[1]);
    }
  });
  if (!position.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  const normals = new Float32Array(position.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  g.setAttribute('normal', new BufferAttribute(normals, 3));
  g.computeBoundingSphere();
  return g;
}

/** the boundary wall of dark stone, open wherever a road or a walk goes through */
export function parkWall(): Sheet {
  if (!heights) build();
  const sheet = new Sheet(), stone: [number, number, number, number] = [Surface.Stone, 0, 0, 0];
  const { park } = data;
  const ways = ['path', 'drive', 'road', 'mall', 'bridle'].flatMap((k) => park.lines[k] ?? []).map((l) => l.p);
  for (const chunk of data.chunks) for (const s of chunk.streets) ways.push(s.points);
  const gates = park.points.gate ?? [];
  const open = (p: P, q: P) => {
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
    if (gates.some((g) => Math.hypot(g[0] - mx, g[1] - mz) < 6)) return true;
    return ways.some((w) => w.some((a, i) => {
      if (!i) return false;
      const b = w[i - 1];
      if (Math.min(a[0], b[0]) > mx + 14 || Math.max(a[0], b[0]) < mx - 14 || Math.min(a[1], b[1]) > mz + 14 || Math.max(a[1], b[1]) < mz - 14) return false;
      // (only what crosses the wall breaks it, not the avenue running beside it)
      const side = (v: P) => Math.sign((q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0]));
      return side(a) !== side(b) && segDistance(mx, mz, a, b) < 5;
    }));
  };
  const quad = (c: number[][]) => {
    const [a, b, e, f] = c.map(([x, y, z]) => sheet.vertex(x, y, z, stone));
    sheet.face(a, b, e);
    sheet.face(a, e, f);
  };
  const ring = park.outline;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 4));
    const wx = (-(b[1] - a[1]) / L) * 0.3, wz = ((b[0] - a[0]) / L) * 0.3;
    for (let k = 0; k < n; k++) {
      const p: P = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      const q: P = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
      if (open(p, q)) continue;
      for (const s of [-1, 1]) quad([[p[0] + wx * s, 0, p[1] + wz * s], [q[0] + wx * s, 0, q[1] + wz * s], [q[0] + wx * s, 1.05, q[1] + wz * s], [p[0] + wx * s, 1.05, p[1] + wz * s]]);
      quad([[p[0] - wx * 1.3, 1.05, p[1] - wz * 1.3], [q[0] - wx * 1.3, 1.05, q[1] - wz * 1.3], [q[0] + wx * 1.3, 1.05, q[1] + wz * 1.3], [p[0] + wx * 1.3, 1.05, p[1] + wz * 1.3]]);
    }
  }
  return sheet;
}

// ---------------------------------------------------------------- trees and furniture

interface Fill { props: Prop[]; spots: Spot[] }
let filled: Map<string, Fill> | null = null;

const chunkKey = (x: number, z: number) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;

// ---- the plan of the park, as squares of two metres each with what lies there

const SQUARE = 2;
const enum Use { Water = 1, Built = 2, Rock = 4, Paved = 8, Lawn = 16, Wood = 32, Way = 64, Grove = 128, Outside = 256 }
let plan: Uint8Array | null = null;
let px0 = 0, pz0 = 0, pw = 0, ph = 0;

/** mark every square whose middle lies inside a ring */
function paint(ring: P[], use: number) {
  const [, , c, d] = boundsOf(ring);
  const xs: number[] = [];
  for (let j = Math.max(0, Math.ceil((c - pz0) / SQUARE - 0.5)); j <= Math.min(ph - 1, Math.floor((d - pz0) / SQUARE - 0.5)); j++) {
    const z = pz0 + (j + 0.5) * SQUARE;
    xs.length = 0;
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
      const [ax, az] = ring[k], [bx, bz] = ring[i];
      if ((az > z) !== (bz > z)) xs.push(ax + ((bx - ax) * (z - az)) / (bz - az));
    }
    xs.sort((p, q) => p - q);
    for (let n = 1; n < xs.length; n += 2) {
      for (let i = Math.max(0, Math.ceil((xs[n - 1] - px0) / SQUARE - 0.5)); i <= Math.min(pw - 1, Math.floor((xs[n] - px0) / SQUARE - 0.5)); i++) plan![j * pw + i] |= use;
    }
  }
}

function survey() {
  if (plan) return;
  const { park } = data;
  const [a, b, c, d] = boundsOf(park.outline);
  px0 = a; pz0 = c;
  pw = Math.ceil((b - a) / SQUARE) + 1; ph = Math.ceil((d - c) / SQUARE) + 1;
  plan = new Uint8Array(pw * ph);
  for (const [names, use] of [[['water', 'basin'], Use.Water], [['building'], Use.Built], [['rock'], Use.Rock], [['paving', 'playground'], Use.Paved], [['grass', 'pitch', 'diamond', 'sand', 'zoo'], Use.Lawn], [['wood', 'garden'], Use.Wood]] as [string[], number][]) {
    for (const name of names) for (const ring of park.areas[name] ?? []) paint(ring, use);
  }
  for (const [name, half] of [['path', 2], ['drive', 6], ['road', 7], ['mall', 5], ['bridle', 2.5], ['steps', 2.5]] as [string, number][]) {
    for (const l of park.lines[name] ?? []) {
      for (let n = 1; n < l.p.length; n++) {
        const [ax, az] = l.p[n - 1], [bx, bz] = l.p[n], L = Math.hypot(bx - ax, bz - az);
        for (let u = 0; u <= L; u += SQUARE) {
          const i = Math.floor((ax + ((bx - ax) * u) / (L || 1) - px0) / SQUARE), j = Math.floor((az + ((bz - az) * u) / (L || 1) - pz0) / SQUARE);
          const reach = Math.ceil(half / SQUARE);
          for (let dv = -reach; dv <= reach; dv++) for (let du = -reach; du <= reach; du++) if (i + du >= 0 && i + du < pw && j + dv >= 0 && j + dv < ph) plan[(j + dv) * pw + i + du] |= Use.Way;
        }
      }
    }
  }
}

function useAt(x: number, z: number): number {
  const i = Math.floor((x - px0) / SQUARE), j = Math.floor((z - pz0) / SQUARE);
  return i < 0 || j < 0 || i >= pw || j >= ph ? Use.Outside : plan![j * pw + i];
}

/** nothing grows on these */
const BARE = Use.Water | Use.Built | Use.Rock | Use.Paved | Use.Way | Use.Outside;

let thickets: P[][] | null = null;
/**
 * The survey marks few of the park's woods. Ragged groves are laid over much of
 * what is neither lawn nor water, so that dense wood and open glade take turns.
 */
function groves(): P[][] {
  if (thickets) return thickets;
  survey();
  const r = rng(7411), out: P[][] = [];
  const [a, b, c, d] = boundsOf(data.park.outline);
  const no = Use.Water | Use.Built | Use.Rock | Use.Paved | Use.Lawn | Use.Wood | Use.Outside;
  for (let z = c; z < d; z += 32) {
    for (let x = a; x < b; x += 32) {
      const cx = x + (r() - 0.5) * 24, cz = z + (r() - 0.5) * 24, roll = r();
      let R = 12 + r() * 16;
      const rough = Array.from({ length: 11 }, () => 0.7 + r() * 0.55);
      if (roll > 0.8 || useAt(cx, cz) & no || !inRing(cx, cz, data.park.outline)) continue;
      // (drawn in until it clears the lawns and water about it)
      for (let tries = 0; tries < 3; tries++, R *= 0.68) {
        const ring = rough.map((k, i): P => [cx + Math.sin((i / 11) * 6.283) * R * k, cz + Math.cos((i / 11) * 6.283) * R * k]);
        if (ring.some(([u, v]) => useAt(u, v) & no || useAt((u + cx) / 2, (v + cz) / 2) & no)) continue;
        out.push(ring);
        break;
      }
    }
  }
  for (const ring of out) paint(ring, Use.Grove);
  return (thickets = out);
}

/** climbing towers, swings and sand on a playground, with children and grown-ups about them */
export function playground(ring: P[], r: () => number, height: (x: number, z: number) => number, at: (x: number, z: number) => Fill): P[] {
  const [a, b, c, d] = boundsOf(ring);
  const want = Math.min(9, 1 + Math.floor(((b - a) * (d - c)) / 260));
  const placed: P[] = [];
  for (let t = 0; t < want * 14 && placed.length < want; t++) {
    const x = a + r() * (b - a), z = c + r() * (d - c);
    if (!inRing(x, z, ring) || edgeDistance(x, z, ring) < 2.6 || placed.some(([u, v]) => Math.hypot(u - x, v - z) < 6.5)) continue;
    const kind = (['playset', 'swings', 'sandbox'] as const)[placed.length % 3], y = height(x, z);
    placed.push([x, z]);
    at(x, z).props.push({ kind, x, y, z, rot: r() * 6.283, sx: 1, sy: 1, sz: 1, variant: 0 });
    for (let k = 0, n = 1 + ((r() * 3) | 0); k < n; k++) {
      const u = r() * 6.283, far = 2.8 + r() * 1.4, sx = x + Math.sin(u) * far, sz = z + Math.cos(u) * far;
      if (inRing(sx, sz, ring)) at(sx, sz).spots.push({ x: sx, y: height(sx, sz), z: sz, yaw: u + Math.PI, act: r() < 0.3 ? 'talk' : 'watch', size: k ? 0.66 : 1 });
    }
  }
  return placed;
}

/** species of the census, for the woods: the cheaper shapes come oftenest */
const WOODLAND = [1, 4, 5, 1, 2, 3, 6, 4, 1, 0, 5];
/** the woods' trees are seen many at a time: they give up their leaves sooner */
const WOOD_SWAP = 52;

const WORKS = new Set<Prop['kind']>(['playset', 'swings', 'sandbox', 'rowboat', 'lily', 'blanket', 'backstop', 'bleachers', 'bandstand', 'kiosk',
  'gazebo', 'parkfence', 'flowerbed', 'picnictable', 'goal', 'volleynet', 'parasol', 'kite', 'dog', 'dogsit', 'chalk']);
const BLOOMS = ['#e8404a', '#f4c430', '#f06aa8', '#9a5ac8', '#f8f4ec', '#f08030'];

interface Ground {
  r: () => number;
  at: (x: number, z: number) => Fill;
  put: (kind: Prop['kind'], x: number, z: number, rot: number, extra?: Partial<Prop>) => void;
  put0: (kind: Prop['kind'], x: number, z: number, s: number, color: string, extra?: Partial<Prop>) => void;
  run2: (kind: Prop['kind'], a: P, b: P, piece: number, unit: number, lift: number, gate?: number) => void;
  chalk: (a: P, b: P) => void;
  plant: (x: number, z: number, trunk: number, species: number, grown?: number) => Prop | null;
  green: () => string;
  BLOOMS: string[];
  COATS: string[];
}

const areaOf = (ring: P[]) => Math.abs(ring.reduce((sum, [x, z], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * z, 0)) / 2;

/**
 * The open ground: lone great trees and copses, pavilions, kiosks, rock, beds,
 * picnics, kites and dogs on the lawns (the largest stays an open field, fenced
 * and crowded on a fine day); goals, nets, stands and people on the fields.
 */
function lawns({ r, at, put, run2, chalk, plant, put0, green, BLOOMS, COATS }: Ground) {
  const { park } = data;
  const pick = <T>(list: T[]) => list[(r() * list.length) | 0];
  const free = (x: number, z: number) => !(useAt(x, z) & BARE);
  /** a point of the ring at least `margin` in from its edge, with nothing already laid there */
  const inside = (ring: P[], margin: number): P | null => {
    const [a, b, c, d] = boundsOf(ring);
    for (let t = 0; t < 24; t++) {
      const x = a + r() * (b - a), z = c + r() * (d - c);
      if (inRing(x, z, ring) && free(x, z) && (!margin || edgeDistance(x, z, ring) >= margin)) return [x, z];
    }
    return null;
  };
  /** level and open for some metres about */
  const open = (x: number, z: number, reach: number) => Array.from({ length: 8 }, (_, i) => i * 0.785).every((a) => {
    const u = x + Math.sin(a) * reach, v = z + Math.cos(a) * reach;
    return free(u, v) && Math.abs(parkHeight(u, v) - parkHeight(x, z)) < 0.7;
  });
  const person = (x: number, z: number, yaw: number, act: Spot['act'], extra: Partial<Spot> = {}) =>
    at(x, z).spots.push({ x, y: parkHeight(x, z), z, yaw, act, ...extra });
  const great = (x: number, z: number) => plant(x, z, 30 + r() * 10, pick([0, 0, 4, 1, 2]), 1.7 + r() * 0.5);
  const dog = (x: number, z: number) => put(r() < 0.55 ? 'dogsit' : 'dog', x, z, r() * 6.28, { color: pick(COATS) });
  const bed = (x: number, z: number, rot = r() * 6.28, size = 1) => put('flowerbed', x, z, rot, { color: pick(BLOOMS), sx: size, sy: size, sz: size });
  const BLANKETS = ['#c8382a', '#2a6ac8', '#e8b030', '#7a4ac8', '#2a8a6a', '#e86a8a', '#f4f0e4'];
  /** a party on the grass: a blanket, those on it, sometimes a sunshade or a dog */
  const picnic = (x: number, z: number) => {
    const y = parkHeight(x, z), turn = r() * 6.28, sat = r() < 0.6;
    if (sat) put('blanket', x, z, turn, { color: pick(BLANKETS) });
    for (let k = 0, size = 1 + ((r() * 3) | 0); k < size; k++) {
      const u = turn + (k / size) * 6.28;
      // (sat on the ground, the hips come down to it)
      at(x, z).spots.push({ x: x + Math.sin(u) * 0.75, y: sat ? y - 0.34 : y, z: z + Math.cos(u) * 0.75, yaw: u + Math.PI, act: sat ? 'sit' : 'watch' });
    }
    if (sat && r() < 0.22) put('parasol', x + Math.cos(turn) * 1.3, z - Math.sin(turn) * 1.3, turn, { color: pick(BLOOMS), y: y - 0.05 });
    if (r() < 0.14) dog(x + Math.sin(turn + 0.5) * 1.6, z + Math.cos(turn + 0.5) * 1.6);
  };
  const kite = (x: number, z: number) => {
    const yaw = 0.5 + (r() - 0.5) * 0.6;
    put('kite', x, z, yaw, { color: pick(BLOOMS), sy: 0.8 + r() * 0.6 });
    person(x, z, yaw, 'watch');
  };
  /** two throwing to one another, and often a dog racing between */
  const throwing = (x: number, z: number) => {
    const a = r() * 6.28, dx = Math.sin(a) * 4.5, dz = Math.cos(a) * 4.5;
    if (!free(x + dx, z + dz) || !free(x - dx, z - dz)) return;
    person(x + dx, z + dz, a + Math.PI, 'watch');
    person(x - dx, z - dz, a, 'watch', { dog: r() < 0.6 });
  };
  const scatterOn = (ring: P[], n: number, margin: number, what: (x: number, z: number) => void) => {
    for (; n > 0; n--) {
      const p = inside(ring, margin);
      if (p) what(p[0], p[1]);
    }
  };
  /** walk round a ring, a little inside it (or outside, for `off` below nought) */
  const round = (ring: P[], off: number, gap: number, visit: (x: number, z: number, inward: number) => void) => {
    let carried = gap / 2;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (!L) continue;
      let nx = -(bz - az) / L, nz = (bx - ax) / L;
      if (!inRing((ax + bx) / 2 + nx, (az + bz) / 2 + nz, ring)) { nx = -nx; nz = -nz; }
      for (; carried < L; carried += gap) {
        const x = ax + ((bx - ax) * carried) / L + nx * off, z = az + ((bz - az) * carried) / L + nz * off;
        visit(x, z, Math.atan2(nx, nz));
      }
      carried -= L;
    }
  };
  const fenceRound = (ring: P[]) => {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 2) continue;
      let nx = -(bz - az) / L, nz = (bx - ax) / L;
      if (!inRing((ax + bx) / 2 + nx, (az + bz) / 2 + nz, ring)) { nx = -nx; nz = -nz; }
      run2('parkfence', [ax + nx, az + nz], [bx + nx, bz + nz], 4, 4, 0, 14);
    }
  };

  // ---- the lawns
  const grass = (park.areas.grass ?? []).map((ring) => ({ ring, size: areaOf(ring) })).sort((a, b) => b.size - a.size);
  let turn = 0;
  grass.forEach(({ ring, size }, n) => {
    if (size < 250) return;
    if (n === 0) {
      // the great meadow: open in the middle, fenced, seats about it, and full of people
      fenceRound(ring);
      let seat = 0;
      round(ring, -1.6, 19, (x, z, inward) => {
        if (!free(x, z)) return;
        if (seat++ % 4 === 3) bed(x, z, inward);
        else {
          put('bench', x, z, inward);
          if (r() < 0.3) person(x, z, inward, 'sit');
        }
      });
      scatterOn(ring, 26, 7, (x, z) => { if (edgeDistance(x, z, ring) < 32) great(x, z); });
      for (let k = 0; k < 7; k++) {
        const p = inside(ring, 9);
        if (p && edgeDistance(p[0], p[1], ring) < 26) for (let t = 0; t < 5; t++) plant(p[0] + (r() - 0.5) * 13, p[1] + (r() - 0.5) * 13, 18 + r() * 14, pick([1, 4, 5, 2]), 1.35);
      }
      scatterOn(ring, Math.floor(size / 290), 3, picnic);
      scatterOn(ring, 9, 16, kite);
      scatterOn(ring, 14, 9, throwing);
      return;
    }
    if (size < 1800) {
      // a small green: a tree, a bed or two, somebody on the grass
      scatterOn(ring, 1, 3, great);
      scatterOn(ring, 1 + Math.floor(size / 600), 2.5, (x, z) => bed(x, z));
      scatterOn(ring, Math.floor(size / 300), 2, picnic);
      return;
    }
    const kind = turn++ % 4;
    const centre = ((): P | null => {
      for (let t = 0; t < 30; t++) {
        const p = inside(ring, 9);
        if (p && open(p[0], p[1], 8)) return p;
      }
      return null;
    })();
    if (centre) {
      const [cx, cz] = centre, y = parkHeight(cx, cz);
      if (kind === 0) {
        // a pavilion in a ring of beds, with seats looking out
        put('gazebo', cx, cz, r() * 6.28);
        for (let k = 0; k < 6; k++) bed(cx + Math.sin(k * 1.047) * 6, cz + Math.cos(k * 1.047) * 6, k * 1.047);
        for (let k = 0; k < 3; k++) {
          const a = k * 2.094 + 0.5;
          at(cx, cz).spots.push({ x: cx + Math.sin(a) * 2, y: y + 0.35, z: cz + Math.cos(a) * 2, yaw: a, act: k ? 'talk' : 'watch' });
        }
      } else if (kind === 1) {
        // a shelf of bare rock with people sunning on it
        for (let k = 0; k < 11; k++) {
          const u = cx + (r() - 0.5) * 11, v = cz + (r() - 0.5) * 8, s = 1.4 + r() * r() * 2.6;
          put0('boulder', u, v, s, r() < 0.5 ? '#d4d2ce' : '#b0aaa2', { sy: s * (0.5 + r() * 0.4), y: parkHeight(u, v) - 0.14 * s });
        }
        for (let k = 0; k < 9; k++) put0('shrub', cx + (r() - 0.5) * 16, cz + (r() - 0.5) * 13, 0.8 + r(), k % 3 ? green() : '#e487b4');
        for (let k = 0; k < 4; k++) person(cx + (r() - 0.5) * 12, cz + 6 + r() * 2, r() * 6.28, k % 2 ? 'talk' : 'watch');
      } else if (kind === 2) {
        // a kiosk, and tables set out by it
        const yaw = r() * 6.28;
        put('kiosk', cx, cz, yaw);
        at(cx, cz).spots.push({ x: cx - Math.sin(yaw) * 0.25, y, z: cz - Math.cos(yaw) * 0.25, yaw, act: 'vendor' });
        person(cx + Math.sin(yaw) * 1.7, cz + Math.cos(yaw) * 1.7, yaw + Math.PI, 'queue');
        for (let k = 0; k < 6; k++) {
          const a = yaw + 1.2 + k * 0.78, far = 6 + (k % 2) * 2.5, x = cx + Math.sin(a) * far, z = cz + Math.cos(a) * far;
          if (!free(x, z)) continue;
          put('picnictable', x, z, a);
          if (r() < 0.7) for (const s of [-1, 1]) person(x + Math.sin(a) * 0.66 * s, z + Math.cos(a) * 0.66 * s, a + (s > 0 ? Math.PI : 0), 'sit');
          if (r() < 0.4) put('parasol', x, z, a, { color: pick(BLOOMS), y: parkHeight(x, z) });
        }
      } else {
        // a copse on its own little island, seats under it
        for (let k = 0; k < 11; k++) plant(cx + (r() - 0.5) * 17, cz + (r() - 0.5) * 17, 18 + r() * 18, pick([1, 4, 5, 2, 0]), 1.45);
        for (let k = 0; k < 5; k++) {
          const a = k * 1.257, x = cx + Math.sin(a) * 11, z = cz + Math.cos(a) * 11;
          if (!free(x, z)) continue;
          put('bench', x, z, a);
          if (r() < 0.5) person(x, z, a, 'sit');
        }
      }
    }
    scatterOn(ring, Math.min(14, Math.floor(size / 850)), 4.5, great);
    scatterOn(ring, 2 + Math.min(8, Math.floor(size / 900)), 3, (x, z) => bed(x, z, r() * 6.28, 1.2));
    scatterOn(ring, Math.floor(size / 260), 2.5, picnic);
    if (size > 5000) {
      scatterOn(ring, 2 + Math.floor(size / 9000), 10, kite);
      scatterOn(ring, Math.floor(size / 2200), 7, throwing);
    }
    if (turn % 2) fenceRound(ring);
  });

  // ---- the fields: goals at either end of the long ones, lines on the grass and a match under way
  const homes = infields().map((f) => f.home);
  for (const ring of park.areas.pitch ?? []) {
    const size = areaOf(ring);
    if (size < 250) continue;
    // (the long way of it, from its longest side)
    let ux = 1, uz = 0, longest = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L > longest) { longest = L; ux = (bx - ax) / L; uz = (bz - az) / L; }
    }
    let lo = Infinity, hi = -Infinity, near = Infinity, wide = -Infinity;
    for (const [x, z] of ring) {
      const a = x * ux + z * uz, b = z * ux - x * uz;
      lo = Math.min(lo, a); hi = Math.max(hi, a); near = Math.min(near, b); wide = Math.max(wide, b);
    }
    const along = (a: number, b: number): P => [a * ux - b * uz, a * uz + b * ux];
    const [mx, mz] = along((lo + hi) / 2, (near + wide) / 2);
    const complex = homes.some(([x, z]) => inRing(x, z, ring));
    if (complex) {
      // a ground of many diamonds: fenced, with seats and lamps about it and parties between the games
      fenceRound(ring);
      round(ring, -2.2, 24, (x, z, inward) => {
        if (!free(x, z)) return;
        put('bench', x, z, inward);
        if (r() < 0.35) person(x, z, inward, 'sit');
      });
      round(ring, -3.6, 48, (x, z, inward) => { if (free(x, z)) put('lamp', x, z, inward, { sx: 0.7, sy: 0.62, sz: 0.7 }); });
      scatterOn(ring, Math.floor(size / 700), 4, picnic);
      scatterOn(ring, Math.floor(size / 2600), 8, throwing);
      continue;
    }
    const L = hi - lo, W = wide - near;
    if (size > 1200 && W > 18 && inRing(mx, mz, ring)) {
      const c = (a: number, b: number) => along((lo + hi) / 2 + a * (L / 2 - 4), (near + wide) / 2 + b * (W / 2 - 3));
      for (const [p, q] of [[c(-1, -1), c(1, -1)], [c(1, -1), c(1, 1)], [c(1, 1), c(-1, 1)], [c(-1, 1), c(-1, -1)], [c(0, -1), c(0, 1)]]) chalk(p, q);
      for (const end of [-1, 1]) {
        const [x, z] = c(end, 0);
        if (free(x, z)) put('goal', x, z, Math.atan2(-ux * end, -uz * end));
        if (free(x, z)) person(x - ux * end * 0.8, z - uz * end * 0.8, Math.atan2(-ux * end, -uz * end), 'watch');
      }
      for (let k = 0; k < 9; k++) {
        const [x, z] = c((r() - 0.5) * 1.7, (r() - 0.5) * 1.6);
        if (free(x, z)) person(x, z, r() * 6.28, 'watch');
      }
    } else {
      scatterOn(ring, 2 + Math.floor(size / 250), 1.5, (x, z) => person(x, z, r() * 6.28, 'watch'));
    }
  }
  for (const ring of park.areas.sand ?? []) {
    const size = areaOf(ring);
    if (size < 150 || size > 3000) continue;
    const [a, b, c, d] = boundsOf(ring);
    const x = (a + b) / 2, z = (c + d) / 2;
    if (!inRing(x, z, ring) || !free(x, z)) continue;
    const rot = b - a > d - c ? Math.PI / 2 : 0;
    put('volleynet', x, z, rot);
    for (let k = 0; k < 6; k++) {
      const u = (k % 3 - 1) * 2.6, v = k < 3 ? -3 : 3;
      const px = x + Math.cos(rot) * u + Math.sin(rot) * v, pz = z - Math.sin(rot) * u + Math.cos(rot) * v;
      if (inRing(px, pz, ring)) person(px, pz, rot + (v > 0 ? Math.PI : 0), 'watch');
    }
  }

  // ---- a bandstand by the Mall, with a little concert going on
  search: for (let far = 0; far < 120; far += 7) {
    for (let a = 0; a < 6.28; a += 0.45) {
      const x = 180 + Math.sin(a) * far, z = -1975 + Math.cos(a) * far;
      if (!open(x, z, 7)) continue;
      const y = parkHeight(x, z), yaw = Math.atan2(231 - x, -1975 - z);
      put('bandstand', x, z, yaw);
      for (const [k, act] of [[-0.9, 'guitar'], [0.9, 'sax']] as const) at(x, z).spots.push({ x: x + Math.cos(yaw) * k, y: y + 0.55, z: z - Math.sin(yaw) * k, yaw, act });
      for (let row = 0; row < 3; row++) {
        for (let k = -3; k <= 3; k++) {
          const u = k * 2.1, v = 8 + row * 2.2, px = x + Math.cos(yaw) * u + Math.sin(yaw) * v, pz = z - Math.sin(yaw) * u + Math.cos(yaw) * v;
          if (!free(px, pz)) continue;
          put('bench', px, pz, yaw + Math.PI);
          if (r() < 0.55) person(px, pz, yaw + Math.PI, 'sit');
        }
      }
      break search;
    }
  }
}

function fill(): Map<string, Fill> {
  if (!heights) build();
  groves();
  const { park } = data, r = rng(1857), out = new Map<string, Fill>();
  const at = (x: number, z: number) => {
    const k = chunkKey(x, z);
    let f = out.get(k);
    if (!f) out.set(k, (f = { props: [], spots: [] }));
    return f;
  };
  const planted = new Set<number>();
  let shade = 0;
  /** `grown`: how far beyond the size its trunk says: in a wood the crowns close over */
  const plant = (x: number, z: number, trunk: number, species: number, grown = 1): Prop | null => {
    const k = Math.round(x / 3.5) * 100000 + Math.round(z / 3.5);
    if (planted.has(k)) return null;
    planted.add(k);
    const t = treeProp(x, parkHeight(x, z) - 0.05, z, trunk, species, r);
    t.sx *= grown; t.sz *= grown; t.sy *= 1 + (grown - 1) * 0.5;
    if (useAt(x, z) & (Use.Wood | Use.Grove)) {
      // (broader in the crown, so that from above the wood closes over; one shadow in two is
      // enough under it, and the greens run deeper)
      t.sx *= 1.24; t.sz *= 1.24;
      t.swap = WOOD_SWAP;
      t.shadeless = (shade++ & 1) === 1;
      t.color = '#' + [1, 3, 5].map((i) => Math.round(parseInt(t.color!.slice(i, i + 2), 16) * (i === 1 ? 0.8 : 0.86)).toString(16).padStart(2, '0')).join('');
    }
    at(x, z).props.push(t);
    return t;
  };
  for (const [x, z, trunk, species] of park.trees) plant(x, z, trunk, species, 1.2);
  for (const [x, z] of park.points.tree ?? []) plant(x, z, 8 + r() * 24, (r() * 7) | 0, 1.2);
  // the Mall's avenue of great elms, two rows a side, with benches under them
  // (its run is set by eye from the promenade: the survey here lists few of its trees)
  const [fx, fz] = [231, -1862], [tx0, tz0] = [211, -2104];
  const run = Math.hypot(tx0 - fx, tz0 - fz), ax = (tx0 - fx) / run, az = (tz0 - fz) / run;
  for (let u = 0; u <= run; u += 9) {
    for (const s of [-1, 1]) {
      const along = (out2: number, more = 0): P => [fx + ax * (u + more) - az * out2 * s, fz + az * (u + more) + ax * out2 * s];
      for (const [out2, more] of [[9, 0], [15.5, 4.5]]) plant(...along(out2, more), 34, 1, 1.15);
      const [bx, bz] = along(6.6, 4);
      const yaw = Math.atan2(az * s, -ax * s);
      at(bx, bz).props.push({ kind: 'bench', x: bx, y: parkHeight(bx, bz), z: bz, rot: yaw, sx: 1, sy: 1, sz: 1, variant: 0 });
      if (r() < 0.45) at(bx, bz).spots.push({ x: bx, y: parkHeight(bx, bz), z: bz, yaw, act: r() < 0.1 ? 'sax' : 'sit' });
    }
  }
  const boxed = (names: string[]) => names.flatMap((k) => (park.areas[k] ?? []).map((ring) => ({ ring, box: boundsOf(ring) })));
  const water = boxed(['water', 'basin']);
  const nearWater = (x: number, z: number, d: number) => ((useAt(x + d, z) | useAt(x - d, z) | useAt(x, z + d) | useAt(x, z - d)) & Use.Water) !== 0;
  const [pa, pb, pc, pd] = boundsOf(park.outline);
  const put0 = (kind: Prop['kind'], x: number, z: number, s: number, color: string, extra: Partial<Prop> = {}) =>
    at(x, z).props.push({ kind, x, y: parkHeight(x, z) - 0.04, z, rot: r() * 6.283, sx: s, sy: s, sz: s, variant: 0, color, ...extra });
  const green = () => GREENS[(r() * GREENS.length) | 0];

  // ---- the trees: closed woods and groves, and glades with a few standing alone
  const STEP = 6.3;
  // (the middle of the largest lawn is left an open field)
  const heart = [...(park.areas.grass ?? [])].sort((a, b) => areaOf(b) - areaOf(a))[0] ?? [];
  for (let z = pc; z <= pd; z += STEP) {
    for (let x = pa; x <= pb; x += STEP) {
      const px = x + (r() - 0.5) * 4.6, pz = z + (r() - 0.5) * 4.6;
      const use = useAt(px, pz);
      if (use & BARE) continue;
      if (use & (Use.Wood | Use.Grove)) {
        if (r() > 0.92) continue;
        const by = nearWater(px, pz, 6) && r() < 0.4;
        const t = plant(px, pz, 8 + r() * 26, by ? 5 : WOODLAND[(r() * WOODLAND.length) | 0], 1.28 + r() * 0.3);
        // (a willow by the water, a pine here and there among the rest)
        if (t && by) t.variant = 4;
        else if (t && r() < 0.1) { t.variant = 3; t.color = '#2f5e3c'; }
      } else if (use & Use.Lawn) {
        // (a lone shade tree on the open grass now and then)
        if (r() < 0.022 && !(inRing(px, pz, heart) && edgeDistance(px, pz, heart) > 30)) plant(px, pz, 22 + r() * 14, (r() * 6) | 0, 1.4);
      } else {
        const roll = r();
        if (roll < 0.27) plant(px, pz, 10 + r() * 24, (r() * 7) | 0, 1.2 + r() * 0.45);
        // (now and then a little stand of three or four)
        else if (roll < 0.3) {
          for (let n = 3 + ((r() * 2) | 0); n > 0; n--) {
            const qx = px + (r() - 0.5) * 11, qz = pz + (r() - 0.5) * 11;
            if (!(useAt(qx, qz) & (BARE | Use.Lawn))) plant(qx, qz, 8 + r() * 22, (r() * 6) | 0, 1.15);
          }
        }
      }
    }
  }
  // undergrowth: thickets between the trunks, rocks here and there
  for (let z = pc; z <= pd; z += 4.8) {
    for (let x = pa; x <= pb; x += 4.8) {
      const px = x + (r() - 0.5) * 4, pz = z + (r() - 0.5) * 4;
      const use = useAt(px, pz);
      if (use & BARE) continue;
      const wood = use & (Use.Wood | Use.Grove), roll = r();
      // (the mown lawns have only clumps of longer grass and daisies)
      if (!wood && use & Use.Lawn) {
        if (roll < 0.022) put0('bedwild', px, pz, 0.55 + r() * 0.7, green());
        continue;
      }
      if (roll < (wood ? 0.27 : 0.07)) put0('shrub', px, pz, wood ? 1.2 + r() * 1.3 : 0.7 + r() * 1.1, green());
      else if (roll < (wood ? 0.3 : 0.095)) put0('bedwild', px, pz, 1.2 + r(), green());
      else if (roll < (wood ? 0.312 : 0.1)) put0('rock', px, pz, 0.6 + r() * 1.7, '#ffffff');
    }
  }
  // ---- the meadows: banks of flowering shrubs, and here and there a shelf of rock
  const FLOWERING = ['#e487b4', '#f4f1e4', '#f2cf3c', '#b874d6', '#ee7a62', '#f6b4cc'];
  for (let z = pc; z <= pd; z += 17) {
    for (let x = pa; x <= pb; x += 17) {
      const cx = x + (r() - 0.5) * 12, cz = z + (r() - 0.5) * 12, roll = r();
      if (useAt(cx, cz) & (BARE | Use.Lawn | Use.Wood | Use.Grove)) continue;
      if (roll < 0.17) {
        const color = FLOWERING[(r() * FLOWERING.length) | 0];
        for (let n = 3 + ((r() * 4) | 0); n > 0; n--) {
          const u = cx + (r() - 0.5) * 6, v = cz + (r() - 0.5) * 6;
          if (!(useAt(u, v) & BARE)) put0('shrub', u, v, 0.8 + r() * 0.8, color);
        }
      } else if (roll < 0.23) {
        for (let n = 3 + ((r() * 4) | 0); n > 0; n--) {
          const u = cx + (r() - 0.5) * 7, v = cz + (r() - 0.5) * 7, size = 1 + r() * r() * 2.2;
          if (useAt(u, v) & BARE) continue;
          put0('boulder', u, v, size, r() < 0.5 ? '#d4d2ce' : '#b0aaa2', { sy: size * (0.55 + r() * 0.45), y: parkHeight(u, v) - 0.14 * size });
          if (r() < 0.35) put0('shrub', u + 1.6, v + 0.8, 0.8 + r() * 0.6, green());
        }
      }
    }
  }
  // ---- outcrops: boulders heaped on the bare rock
  for (const { ring, box: [a, b, c, d] } of boxed(['rock'])) {
    for (let n = Math.min(14, 1 + Math.floor(((b - a) * (d - c)) / 130)); n > 0; n--) {
      const x = a + r() * (b - a), z = c + r() * (d - c);
      if (!inRing(x, z, ring) || useAt(x, z) & (Use.Water | Use.Way | Use.Built)) continue;
      const s = 1.3 + r() * r() * 2.4;
      at(x, z).props.push({ kind: 'boulder', x, y: parkHeight(x, z) - 0.12 * s, z, rot: r() * 6.283, sx: s, sy: s * (0.6 + r() * 0.5), sz: s, variant: 0, color: r() < 0.5 ? '#d4d2ce' : '#b0aaa2' });
    }
  }
  // ---- the water's edge: reeds and stones along the bank, lily pads just off it, boats out on the lakes
  water.forEach(({ ring, box: [a, b, c, d] }, n) => {
    const level = (levels[n] ?? parkHeight(ring[0][0], ring[0][1])) + 0.4;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az) || 1;
      for (let u = 0; u < L; u += 2.6) {
        const roll = r();
        if (roll > 0.6) continue;
        const x = ax + ((bx - ax) * u) / L + (r() - 0.5) * 1.2, z = az + ((bz - az) * u) / L + (r() - 0.5) * 1.2;
        if (!(useAt(x, z) & (Use.Way | Use.Outside | Use.Built | Use.Paved))) {
          if (roll < 0.4) put0('reeds', x, z, 0.7 + r() * 0.6, '#ffffff');
          else put0('rock', x, z, 0.5 + r() * 0.9, '#ffffff');
        }
        // (pads on the water, a few metres to whichever side of the bank is wet)
        if (roll > 0.54) {
          const side = 2.5 + r() * 3, ox = (-(bz - az) / L) * side, oz = ((bx - ax) / L) * side;
          const [qx, qz] = inRing(x + ox, z + oz, ring) ? [x + ox, z + oz] : [x - ox, z - oz];
          if (inRing(qx, qz, ring)) at(qx, qz).props.push({ kind: 'lily', x: qx, y: level + 0.01, z: qz, rot: r() * 6.283, sx: 1, sy: 1, sz: 1, variant: 0 });
        }
      }
    }
    if ((b - a) * (d - c) < 20000) return;
    for (let k = Math.min(16, Math.floor(((b - a) * (d - c)) / 14000)), t = 0; k > 0 && t < 200; t++) {
      const x = a + r() * (b - a), z = c + r() * (d - c);
      if (!inRing(x, z, ring) || edgeDistance(x, z, ring) < 9) continue;
      k--;
      const rot = r() * 6.283;
      at(x, z).props.push({ kind: 'rowboat', x, y: level, z, rot, sx: 1, sy: 1, sz: 1, variant: 0, color: ['#c8402c', '#2a6a5a', '#2a4a8a', '#e8b030', '#e8e4dc'][(r() * 5) | 0] });
      if (r() < 0.75) at(x, z).spots.push({ x: x - Math.sin(rot) * 0.55, y: level - 0.28, z: z - Math.cos(rot) * 0.55, yaw: rot, act: 'sit' });
    }
  });
  const put = (kind: Prop['kind'], x: number, z: number, rot: number, extra: Partial<Prop> = {}) => {
    at(x, z).props.push({ kind, x, y: parkHeight(x, z), z, rot, sx: 1, sy: 1, sz: 1, variant: 0, ...extra });
  };
  /** no fence or line is laid across these */
  const BROKEN = Use.Water | Use.Way | Use.Built | Use.Paved | Use.Outside;
  /** a run of something a given length long, laid from a to b in pieces that follow the ground */
  const run2 = (kind: Prop['kind'], a: P, b: P, piece: number, unit: number, lift: number, gate = 0) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / piece));
    const tx = (b[0] - a[0]) / n, tz = (b[1] - a[1]) / n, rot = Math.atan2(-tz, tx);
    for (let i = 0; i < n; i++) {
      const x = a[0] + tx * (i + 0.5), z = a[1] + tz * (i + 0.5);
      if ((useAt(x, z) | useAt(x - tx / 2, z - tz / 2) | useAt(x + tx / 2, z + tz / 2)) & BROKEN) continue;
      // (a way in now and then)
      if (gate && i % gate === gate - 1) continue;
      put(kind, x, z, rot, { sx: L / n / unit, y: parkHeight(x, z) + lift });
    }
  };
  const chalk = (a: P, b: P) => run2('chalk', a, b, 3, 1, 0.03);
  for (const ring of park.areas.playground ?? []) playground(ring, r, parkHeight, at);
  // ball grounds: a backstop behind home plate and a game going on
  for (const { home: [hx, hz], from, sweep } of infields()) {
    const mid = from + sweep / 2, ux = Math.cos(mid), uz = Math.sin(mid), playing = r() < 0.85;
    put('backstop', hx - ux * 3, hz - uz * 3, Math.atan2(ux, uz));
    // (the foul lines, and now and then a stand for those who came to watch)
    for (const a of [from, from + sweep]) chalk([hx, hz], [hx + Math.cos(a) * 34, hz + Math.sin(a) * 34]);
    if (r() < 0.55) {
      const a = from - 0.5, x = hx + Math.cos(a) * 17, z = hz + Math.sin(a) * 17;
      if (!(useAt(x, z) & BARE)) {
        const yaw = Math.atan2(hx + ux * 12 - x, hz + uz * 12 - z);
        put('bleachers', x, z, yaw, { sx: 0.7, sy: 0.7, sz: 0.7 });
        for (let n = 3 + ((r() * 4) | 0); n > 0; n--) {
          const step = (r() * 3) | 0, u = (r() - 0.5) * 6, back = 1.33 - step * 0.52;
          const sx2 = x + Math.cos(yaw) * u + Math.sin(yaw) * back, sz2 = z - Math.sin(yaw) * u + Math.cos(yaw) * back;
          at(sx2, sz2).spots.push({ x: sx2, y: parkHeight(x, z) + 0.25 * step - 0.05, z: sz2, yaw, act: 'sit' });
        }
      }
    }
    if (!playing) continue;
    for (const [far, turn] of [[1, 0], [13, 0], [19, -0.62], [19, 0.62], [24, 0], [31, -0.3], [33, 0.4]]) {
      const x = hx + Math.cos(mid + turn) * far, z = hz + Math.sin(mid + turn) * far;
      at(x, z).spots.push({ x, y: parkHeight(x, z), z, yaw: Math.atan2(hx - x, hz - z) + (far < 2 ? Math.PI : 0), act: 'watch' });
    }
  }
  const COATS = ['#c8903c', '#f0ead8', '#4a342a', '#1e1a1e', '#a86a3a', '#8a8684'];
  // ---- low fences beside the walks, along the lawns and for a stretch here and there among the meadows
  for (const l of park.lines.path ?? []) {
    for (let i = 1; i < l.p.length; i++) {
      const [ax, az] = l.p[i - 1], [bx, bz] = l.p[i], L = Math.hypot(bx - ax, bz - az) || 1;
      if (L < 9) continue;
      const side = r() < 0.5 ? 2.3 : -2.3, nx = (-(bz - az) / L) * side, nz = ((bx - ax) / L) * side;
      const lawn = useAt((ax + bx) / 2 + nx * 1.5, (az + bz) / 2 + nz * 1.5);
      if (lawn & (BARE | Use.Wood | Use.Grove) || r() > (lawn & Use.Lawn ? 0.55 : 0.12)) continue;
      run2('parkfence', [ax + nx, az + nz], [bx + nx, bz + nz], 4, 4, 0);
      // (a bed of flowers against the fence now and then)
      if (r() < 0.3) {
        const u = 0.3 + r() * 0.4, x = ax + (bx - ax) * u + nx * 2, z = az + (bz - az) * u + nz * 2;
        if (!(useAt(x, z) & BARE)) put('flowerbed', x, z, Math.atan2(-(bz - az), bx - ax), { color: BLOOMS[(r() * BLOOMS.length) | 0] });
      }
    }
  }
  // ---- along the walks: benches, lamps, people stopped to talk and people out walking
  for (const l of park.lines.path ?? []) {
    let carried = r() * 40;
    for (let i = 1; i < l.p.length; i++) {
      const [ax, az] = l.p[i - 1], [bx, bz] = l.p[i], L = Math.hypot(bx - ax, bz - az) || 1;
      const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
      // (a long enough straight is somebody's stroll, up and down it)
      if (L > 16 && r() < 0.16) {
        const side = (r() - 0.5) * 1.4, running = r() < 0.22;
        const x = ax + nx * side, z = az + nz * side, qx = bx + nx * side, qz = bz + nz * side;
        const walk: [number, number, number] = [qx, parkHeight(qx, qz), qz];
        at(x, z).spots.push({ x, y: parkHeight(x, z), z, yaw: Math.atan2(tx, tz), act: 'stroll', walk, run: running, dog: r() < 0.3 });
      }
      for (; carried < L; carried += 30) {
        const roll = r(), side = r() < 0.5 ? 1 : -1;
        const x = ax + tx * carried, z = az + tz * carried;
        const beside = (off: number): P => [x + nx * off * side, z + nz * off * side];
        if (roll < 0.22) {
          const [u, v] = beside(2.4), yaw = Math.atan2(-nx * side, -nz * side);
          if (useAt(u, v) & (Use.Water | Use.Built)) continue;
          put('bench', u, v, yaw);
          if (r() < 0.3) at(u, v).spots.push({ x: u, y: parkHeight(u, v), z: v, yaw, act: 'sit' });
          if (r() < 0.3) put('trash', u + tx * 2.2, v + tz * 2.2, 0);
        } else if (roll < 0.43) {
          const [u, v] = beside(2.2);
          if (!(useAt(u, v) & (Use.Water | Use.Built))) put('lamp', u, v, Math.atan2(-nx * side, -nz * side), { sx: 0.7, sy: 0.62, sz: 0.7 });
        } else if (roll < 0.55) {
          const [u, v] = beside(1), yaw = r() * 6.28;
          at(u, v).spots.push({ x: u, y: parkHeight(u, v), z: v, yaw, act: 'talk' });
          if (r() < 0.3) put(r() < 0.5 ? 'dog' : 'dogsit', u + Math.cos(yaw) * 0.8, v - Math.sin(yaw) * 0.8, yaw, { color: COATS[(r() * COATS.length) | 0] });
          if (r() < 0.7) at(u, v).spots.push({ x: u + Math.sin(yaw), y: parkHeight(u, v), z: v + Math.cos(yaw), yaw: yaw + Math.PI, act: 'talk' });
        }
      }
      carried -= L;
    }
  }
  /** the direction from a point to the nearest walk, so benches look onto it */
  const walks = ['path', 'mall', 'drive'].flatMap((k) => park.lines[k] ?? []);
  const facing = (x: number, z: number) => {
    let best = 30, yaw = r() * 6.28;
    for (const l of walks) {
      for (let i = 1; i < l.p.length; i++) {
        const a = l.p[i - 1], b = l.p[i];
        if (Math.min(a[0], b[0]) > x + best || Math.max(a[0], b[0]) < x - best || Math.min(a[1], b[1]) > z + best || Math.max(a[1], b[1]) < z - best) continue;
        const d = segDistance(x, z, a, b);
        if (d >= best) continue;
        best = d;
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, s = (x - a[0]) * nx + (z - a[1]) * nz > 0 ? -1 : 1;
        yaw = Math.atan2(nx * s, nz * s);
      }
    }
    return yaw;
  };
  for (const [x, z] of park.points.bench ?? []) {
    const yaw = facing(x, z);
    put('bench', x, z, yaw);
    if (r() < 0.35) at(x, z).spots.push({ x, y: parkHeight(x, z), z, yaw, act: 'sit' });
  }
  for (const [x, z] of park.points.lamp ?? []) put('lamp', x, z, facing(x, z), { sx: 0.7, sy: 0.62, sz: 0.7 });
  // lamp posts, benches and bins down the drives and the Mall, where the survey notes few
  const mark = (x: number, z: number) => Math.round(x / 2) * 100000 + Math.round(z / 2);
  const lit = new Set((park.points.lamp ?? []).map(([x, z]) => mark(x / 8, z / 8)));
  for (const [name, gap, out2] of [['drive', 34, 5.4], ['mall', 16, 4.4]] as [string, number, number][]) {
    for (const l of park.lines[name] ?? []) {
      let carried = gap / 2;
      for (let i = 1; i < l.p.length; i++) {
        const [ax, az] = l.p[i - 1], [bx, bz] = l.p[i], L = Math.hypot(bx - ax, bz - az);
        const tx = (bx - ax) / (L || 1), tz = (bz - az) / (L || 1);
        for (let u = carried; u < L; u += gap) {
          for (const s of name === 'mall' ? [-1, 1] : [1]) {
            const x = ax + tx * u - tz * out2 * s, z = az + tz * u + tx * out2 * s, k = mark(x / 8, z / 8);
            if (lit.has(k)) continue;
            lit.add(k);
            const yaw = Math.atan2(tz * s, -tx * s);
            put('lamp', x, z, yaw, { sx: 0.7, sy: 0.62, sz: 0.7 });
            if (name === 'mall') {
              put('bench', x + tx * 4, z + tz * 4, yaw);
              if (r() < 0.3) at(x, z).spots.push({ x: x + tx * 4, y: parkHeight(x + tx * 4, z + tz * 4), z: z + tz * 4, yaw, act: 'sit' });
              if (r() < 0.25) put('trash', x - tx * 3, z - tz * 3, 0);
            }
          }
        }
        carried = (((carried - L) % gap) + gap) % gap;
      }
    }
  }
  for (const [x, z] of park.points.bin ?? []) put('trash', x, z, r() * 6);
  for (const [x, z] of park.points.bikerack ?? []) put('bikerack', x, z, facing(x, z));
  for (const [x, z] of park.points.cart ?? []) {
    const yaw = facing(x, z), y = parkHeight(x, z);
    put('cart', x, z, yaw, { color: '#ffe098' });
    at(x, z).spots.push({ x: x - Math.sin(yaw), y, z: z - Math.cos(yaw), yaw, act: 'vendor' }, { x: x + Math.sin(yaw) * 1.6, y, z: z + Math.cos(yaw) * 1.6, yaw: yaw + Math.PI, act: 'queue' });
  }
  lawns({ r, at, put, run2, chalk, plant, put0, green, BLOOMS, COATS });
  // (all that neither moves nor grows is built square by square into meshes: parkWorks.ts)
  for (const f of out.values()) for (const p of f.props) if (WORKS.has(p.kind)) p.works = true;
  return out;
}

/** the height of the water at a point of the park, or nothing where there is none */
export function waterAt(x: number, z: number): number | null {
  if (!heights) build();
  survey();
  if (!(useAt(x, z) & Use.Water)) return null;
  const n = (data.park.areas.water ?? []).findIndex((ring) => inRing(x, z, ring));
  return n < 0 ? null : levels[n] + 0.4;
}

/** what the park puts in one square of the city */
export function parkFill(i: number, j: number): Fill | undefined {
  filled ??= fill();
  return filled.get(`${i},${j}`);
}

/** every square of the city that the park puts something in */
export function parkSquares(): [number, number][] {
  filled ??= fill();
  return [...filled.keys()].map((k) => k.split(',').map(Number) as [number, number]);
}
