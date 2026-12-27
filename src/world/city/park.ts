// Central Park, from its own survey: the lie of the land, lawns, woods, rock,
// water, paths and drives, the boundary wall, its trees and furniture. All of it
// is draped over one height field, which is also what the hero stands on.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import { rng } from '../../core/math';
import { Surface } from '../materials';
import type { Prop, Spot } from '../layout';
import { CHUNK, data, inRing, type P } from './data';
import { treeProp } from './dress';
import { GREENS, playground } from './greenery';
import { Sheet } from './ground';

/** where the castle stands on its rock, for the landmark that is lifted onto it */
export const BELVEDERE: P = [62, -2754];
/** the side of a square of the height field, metres */
const CELL = 6;
const PATCH = 400;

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
  readonly sheets = new Map<string, { sheet: Sheet; layer: number }>();

  private sheet(layer: number, x: number, z: number): Sheet {
    const key = `${layer}:${Math.floor(x / PATCH)},${Math.floor(z / PATCH)}`;
    let s = this.sheets.get(key);
    if (!s) this.sheets.set(key, (s = { sheet: new Sheet(), layer }));
    return s.sheet;
  }

  /** one triangle of the plan, cut along the seams of the height field so it lies on it exactly */
  triangle(t: [P, P, P], kind: Surface, layer: number) {
    const surf: [number, number, number, number] = [kind, 0, 0, 0];
    const [a, b, c, d] = boundsOf(t);
    const edges: [P, P, P][] = [[t[0], t[1], t[2]], [t[1], t[2], t[0]], [t[2], t[0], t[1]]];
    const i1 = Math.floor((b - x0) / CELL), j1 = Math.floor((d - z0) / CELL);
    for (let j = Math.floor((c - z0) / CELL); j <= j1; j++) {
      for (let i = Math.floor((a - x0) / CELL); i <= i1; i++) {
        const x = x0 + i * CELL, z = z0 + j * CELL;
        const p: P = [x, z], q: P = [x + CELL, z], r: P = [x + CELL, z + CELL], s: P = [x, z + CELL];
        for (const half of [[p, q, r], [p, r, s]] as [P, P, P][]) {
          let poly: P[] = half;
          for (const [e, f, g] of edges) {
            poly = cut(poly, e, f, g);
            if (poly.length < 3) break;
          }
          if (poly.length < 3) continue;
          const sheet = this.sheet(layer, x, z);
          const ids = poly.map(([u, v]) => sheet.vertex(u, parkHeight(u, v) + 0.004 * layer, v, surf));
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

/** the surfaces of the park, patch by patch, with the layer each lies on */
export function parkGround(): { sheet: Sheet; layer: number }[] {
  if (!heights) build();
  const { park } = data, d = new Drapes();
  const areas = park.areas, lines = park.lines;
  // under the trees the ground is rough and dark; the mown lawns are drawn over it
  d.ring(park.outline, Surface.Wild, 1);
  const cover: [string, Surface][] = [['wood', Surface.Wild], ['garden', Surface.Wild], ['grass', Surface.Lawn], ['sand', Surface.Sand], ['pitch', Surface.Field], ['diamond', Surface.Field], ['rock', Surface.Rock]];
  for (const [name, kind] of cover) for (const ring of areas[name] ?? []) d.ring(ring, kind, 2);
  for (const name of ['paving', 'playground', 'zoo']) for (const ring of areas[name] ?? []) d.ring(ring, Surface.Plaza, 2);
  // the infields: a quarter round of red clay from home plate, the sharpest corner of each ground
  for (const ring of areas.diamond ?? []) {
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
    if (sharpest > 2.2) continue;
    const [hx, hz] = ring[home];
    const arc: P[] = [[hx, hz]];
    for (let n = 0; n <= 10; n++) arc.push([hx + Math.cos(from + (sweep * n) / 10) * 27, hz + Math.sin(from + (sweep * n) / 10) * 27]);
    d.ring(arc, Surface.Sand, 3);
  }
  const bands: [string, number, Surface, number][] = [['stream', 3, Surface.Rock, 2], ['bridle', 3.6, Surface.Sand, 3], ['path', 2.8, Surface.Path, 3], ['steps', 3, Surface.Stone, 4], ['drive', 9, Surface.Asphalt, 4], ['road', 11, Surface.Asphalt, 4], ['mall', 7, Surface.Plaza, 4]];
  for (const [name, width, kind, layer] of bands) for (const l of lines[name] ?? []) d.band(l.p, l.w ?? width, kind, layer);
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

function fill(): Map<string, Fill> {
  if (!heights) build();
  const { park } = data, r = rng(1857), out = new Map<string, Fill>();
  const at = (x: number, z: number) => {
    const k = chunkKey(x, z);
    let f = out.get(k);
    if (!f) out.set(k, (f = { props: [], spots: [] }));
    return f;
  };
  // no tree stands in a walk, a lake or a house: a mask of two-metre squares
  const taken = new Set<number>();
  const mark = (x: number, z: number) => Math.round(x / 2) * 100000 + Math.round(z / 2);
  for (const [name, half] of [['path', 2], ['drive', 6], ['road', 7], ['mall', 5], ['bridle', 2.5], ['steps', 2.5]] as [string, number][]) {
    for (const l of park.lines[name] ?? []) {
      for (let i = 1; i < l.p.length; i++) {
        const [ax, az] = l.p[i - 1], [bx, bz] = l.p[i], L = Math.hypot(bx - ax, bz - az);
        for (let u = 0; u <= L; u += 2) {
          const x = ax + ((bx - ax) * u) / (L || 1), z = az + ((bz - az) * u) / (L || 1);
          for (let du = -half; du <= half; du += 2) for (let dv = -half; dv <= half; dv += 2) taken.add(mark(x + du, z + dv));
        }
      }
    }
  }
  const bare = ['water', 'building', 'rock', 'paving', 'playground'].flatMap((k) => (park.areas[k] ?? []).map((ring) => ({ ring, box: boundsOf(ring) })));
  const open = (x: number, z: number) => !bare.some(({ ring, box: [a, b, c, d] }) => x >= a && x <= b && z >= c && z <= d && inRing(x, z, ring));
  const planted = new Set<number>();
  /** `grown`: how far beyond the size its trunk says: in a wood the crowns close over */
  const plant = (x: number, z: number, trunk: number, species: number, grown = 1) => {
    const k = Math.round(x / 3.5) * 100000 + Math.round(z / 3.5);
    if (planted.has(k)) return;
    planted.add(k);
    const t = treeProp(x, parkHeight(x, z) - 0.05, z, trunk, species, r);
    t.sx *= grown; t.sz *= grown; t.sy *= 1 + (grown - 1) * 0.4;
    // a wood reads darker than a tree in a street
    t.color = '#' + [1, 3, 5].map((i) => Math.round(parseInt(t.color!.slice(i, i + 2), 16) * (i === 1 ? 0.74 : 0.82)).toString(16).padStart(2, '0')).join('');
    at(x, z).props.push(t);
  };
  for (const [x, z, trunk, species] of park.trees) plant(x, z, trunk, species);
  for (const [x, z] of park.points.tree ?? []) plant(x, z, 8 + r() * 24, (r() * 7) | 0);
  // the Mall's avenue of great elms, two rows a side, with benches under them
  // (its run is set by eye from the promenade: the survey here lists few of its trees)
  const [fx, fz] = [231, -1862], [tx0, tz0] = [211, -2104];
  const run = Math.hypot(tx0 - fx, tz0 - fz), ax = (tx0 - fx) / run, az = (tz0 - fz) / run;
  for (let u = 0; u <= run; u += 9) {
    for (const s of [-1, 1]) {
      const along = (out2: number, more = 0): P => [fx + ax * (u + more) - az * out2 * s, fz + az * (u + more) + ax * out2 * s];
      for (const [out2, more] of [[9, 0], [15.5, 4.5]]) plant(...along(out2, more), 34, 1);
      const [bx, bz] = along(6.6, 4);
      const yaw = Math.atan2(az * s, -ax * s);
      at(bx, bz).props.push({ kind: 'bench', x: bx, y: parkHeight(bx, bz), z: bz, rot: yaw, sx: 1, sy: 1, sz: 1, variant: 0 });
      if (r() < 0.3) at(bx, bz).spots.push({ x: bx, y: parkHeight(bx, bz), z: bz, yaw, act: r() < 0.1 ? 'sax' : 'sit' });
    }
  }
  // the woods are filled in between the surveyed trunks, and the park is mostly wood:
  // what is not lawn, ball ground, water, rock, paving or a walk is planted
  const boxed = (names: string[]) => names.flatMap((k) => (park.areas[k] ?? []).map((ring) => ({ ring, box: boundsOf(ring) })));
  const within = (list: ReturnType<typeof boxed>, x: number, z: number) => list.some(({ ring, box: [a, b, c, d] }) => x >= a && x <= b && z >= c && z <= d && inRing(x, z, ring));
  const lawns = boxed(['grass', 'pitch', 'diamond', 'sand', 'zoo']), woods = boxed(['wood', 'garden']), water = boxed(['water', 'basin']);
  const nearWater = (x: number, z: number, d: number) => within(water, x + d, z) || within(water, x - d, z) || within(water, x, z + d) || within(water, x, z - d);
  const [pa, pb, pc, pd] = boundsOf(park.outline);
  const put0 = (kind: Prop['kind'], x: number, z: number, s: number, color: string, extra: Partial<Prop> = {}) =>
    at(x, z).props.push({ kind, x, y: parkHeight(x, z) - 0.04, z, rot: r() * 6.283, sx: s, sy: s, sz: s, variant: 0, color, ...extra });
  const green = () => GREENS[(r() * GREENS.length) | 0];
  // clearings of open grass, a few dozen metres across, so the woods have glades
  const knot = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const glade = (x: number, z: number) => {
    const u = x / 46, v = z / 46, i = Math.floor(u), j = Math.floor(v);
    const ease2 = (t: number) => t * t * (3 - 2 * t), fu = ease2(u - i), fv = ease2(v - j);
    return (knot(i, j) * (1 - fu) + knot(i + 1, j) * fu) * (1 - fv) + (knot(i, j + 1) * (1 - fu) + knot(i + 1, j + 1) * fu) * fv > 0.76;
  };
  const STEP = 5.6;
  for (let z = pc; z <= pd; z += STEP) {
    for (let x = pa; x <= pb; x += STEP) {
      const px = x + (r() - 0.5) * 5.5, pz = z + (r() - 0.5) * 5.5;
      if (!inRing(px, pz, park.outline) || taken.has(mark(px, pz)) || !open(px, pz)) continue;
      const wood = within(woods, px, pz), lawn = !wood && within(lawns, px, pz);
      if (lawn) {
        // (a lone shade tree on the open grass now and then)
        if (r() < 0.012) plant(px, pz, 20 + r() * 16, (r() * 7) | 0);
        continue;
      }
      if (!wood && glade(px, pz)) {
        if (r() < 0.03) plant(px, pz, 22 + r() * 14, (r() * 6) | 0);
        continue;
      }
      if (r() < (wood ? 0.97 : 0.9)) {
        const by = nearWater(px, pz, 5) && r() < 0.35;
        if (by) at(px, pz).props.push({ ...treeProp(px, parkHeight(px, pz) - 0.05, pz, 14 + r() * 14, 5, r), variant: 4 });
        else plant(px, pz, 8 + r() * 26, r() < 0.3 ? 1 : r() < 0.06 ? 6 : (r() * 6) | 0, 1.25 + r() * 0.25);
      }
    }
  }
  // undergrowth between the trunks, rocks here and there, reeds along the water
  for (let z = pc; z <= pd; z += 4.6) {
    for (let x = pa; x <= pb; x += 4.6) {
      const px = x + (r() - 0.5) * 4, pz = z + (r() - 0.5) * 4;
      if (!inRing(px, pz, park.outline) || taken.has(mark(px, pz)) || !open(px, pz)) continue;
      const wood = within(woods, px, pz), roll = r();
      if (!wood && within(lawns, px, pz)) continue;
      if (roll < (wood ? 0.34 : 0.14)) put0('shrub', px, pz, 0.7 + r() * 1.1, green());
      else if (roll < (wood ? 0.37 : 0.17)) put0('bedwild', px, pz, 1.2 + r(), green());
      else if (roll < (wood ? 0.385 : 0.176)) put0('rock', px, pz, 0.6 + r() * 1.7, '#ffffff');
    }
  }
  for (const { ring } of water) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az) || 1;
      for (let u = 0; u < L; u += 2.6) {
        if (r() > 0.4) continue;
        const x = ax + ((bx - ax) * u) / L + (r() - 0.5) * 1.2, z = az + ((bz - az) * u) / L + (r() - 0.5) * 1.2;
        if (inRing(x, z, park.outline) && !taken.has(mark(x, z))) put0(r() < 0.82 ? 'reeds' : 'rock', x, z, 0.7 + r() * 0.6, '#ffffff');
      }
    }
  }
  const put = (kind: Prop['kind'], x: number, z: number, rot: number, extra: Partial<Prop> = {}) => {
    at(x, z).props.push({ kind, x, y: parkHeight(x, z), z, rot, sx: 1, sy: 1, sz: 1, variant: 0, ...extra });
  };
  for (const ring of park.areas.playground ?? []) playground(ring, r, parkHeight, at);
  // and along the walks: somebody stopped to talk or to look about
  for (const l of park.lines.path ?? []) {
    for (let i = 1; i < l.p.length; i++) {
      const [ax, az] = l.p[i - 1], [bx, bz] = l.p[i], L = Math.hypot(bx - ax, bz - az) || 1;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let u = r() * 40; u < L; u += 40) {
        if (r() > 0.22) continue;
        const x = ax + ((bx - ax) * u) / L + nx * 1.1, z = az + ((bz - az) * u) / L + nz * 1.1, yaw = r() * 6.28;
        at(x, z).spots.push({ x, y: parkHeight(x, z), z, yaw, act: 'watch' });
        if (r() < 0.6) at(x, z).spots.push({ x: x + Math.sin(yaw), y: parkHeight(x, z), z: z + Math.cos(yaw), yaw: yaw + Math.PI, act: 'watch' });
      }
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
  // people out on the lawns, in twos and threes
  for (const ring of park.areas.grass ?? []) {
    const [a, b, c, d] = boundsOf(ring);
    const many = Math.min(40, Math.floor(((b - a) * (d - c)) / 900));
    for (let n = 0; n < many; n++) {
      const x = a + r() * (b - a), z = c + r() * (d - c);
      if (!inRing(x, z, ring) || !open(x, z)) continue;
      const y = parkHeight(x, z), turn = r() * 6.28;
      for (let k = 0, size = 1 + ((r() * 3) | 0); k < size; k++) {
        const u = turn + (k / size) * 6.28;
        at(x, z).spots.push({ x: x + Math.sin(u) * 0.8, y, z: z + Math.cos(u) * 0.8, yaw: u + Math.PI, act: 'watch' });
      }
    }
  }
  return out;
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
