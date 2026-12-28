// What lies where on the ground of one square of the city, two metres at a time:
// roadway, pavement, buildings, parks, paths, water, and what is left over,
// the yards, lots, courts and forecourts that have to be given something.
import { data, onLand, type CityChunk, type P } from './data';
import { Kind } from './format';

export const enum Ground { Off, Open, Walk, Road, Park, Path, Built }

export const CELL = 2;
export const SIDE = 200;   // cells along a side of a chunk

export interface Raster {
  x0: number;
  z0: number;
  cells: Uint8Array;
}

/** how far past the edge of the roadway a pavement runs */
export const PAVEMENT = 4.2;

/** set every cell whose middle lies inside a ring (and outside its holes) */
function paint(r: Raster, rings: P[][], value: Ground, only?: (now: number) => boolean) {
  let z0 = Infinity, z1 = -Infinity;
  for (const [, z] of rings[0]) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const j0 = Math.max(0, Math.ceil((z0 - r.z0) / CELL - 0.5)), j1 = Math.min(SIDE - 1, Math.floor((z1 - r.z0) / CELL - 0.5));
  const cuts: number[] = [];
  for (let j = j0; j <= j1; j++) {
    const z = r.z0 + (j + 0.5) * CELL;
    cuts.length = 0;
    for (const ring of rings) {
      for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[k];
        if ((az > z) !== (bz > z)) cuts.push(ax + ((bx - ax) * (z - az)) / (bz - az));
      }
    }
    cuts.sort((a, b) => a - b);
    for (let c = 0; c + 1 < cuts.length; c += 2) {
      const i0 = Math.max(0, Math.ceil((cuts[c] - r.x0) / CELL - 0.5)), i1 = Math.min(SIDE - 1, Math.floor((cuts[c + 1] - r.x0) / CELL - 0.5));
      for (let i = i0; i <= i1; i++) if (!only || only(r.cells[j * SIDE + i])) r.cells[j * SIDE + i] = value;
    }
  }
}

/** set every cell within `half` of a line */
function stroke(r: Raster, a: P, b: P, half: number, value: Ground, only: (now: number) => boolean) {
  const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - half - r.x0) / CELL)), i1 = Math.min(SIDE - 1, Math.floor((Math.max(a[0], b[0]) + half - r.x0) / CELL));
  const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - half - r.z0) / CELL)), j1 = Math.min(SIDE - 1, Math.floor((Math.max(a[1], b[1]) + half - r.z0) / CELL));
  const ex = b[0] - a[0], ez = b[1] - a[1], L = ex * ex + ez * ez || 1;
  for (let j = j0; j <= j1; j++) {
    const z = r.z0 + (j + 0.5) * CELL;
    for (let i = i0; i <= i1; i++) {
      const n = j * SIDE + i;
      if (!only(r.cells[n])) continue;
      const x = r.x0 + (i + 0.5) * CELL, t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[1]) * ez) / L));
      if ((x - a[0] - ex * t) ** 2 + (z - a[1] - ez * t) ** 2 <= half * half) r.cells[n] = value;
    }
  }
}

const boxes = new WeakMap<P[], number[]>();
let parkBoxes: { ring: P[]; x0: number; x1: number; z0: number; z1: number }[] | null = null;
function parks() {
  return (parkBoxes ??= data.index.parks.flatMap((p) => p.rings.map((ring) => {
    const xs = ring.map((q) => q[0]), zs = ring.map((q) => q[1]);
    return { ring, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  })));
}

/** survey one square of the city; `clear` marks whatever else is spoken for (the big square, say) */
export function* rasterSteps(chunk: CityChunk, clear?: (x: number, z: number) => boolean): Generator<void, Raster> {
  const r: Raster = { x0: chunk.x - 200, z0: chunk.z - 200, cells: new Uint8Array(SIDE * SIDE) };
  for (let j = 0; j < SIDE; j++) {
    for (let i = 0; i < SIDE; i++) if (onLand(r.x0 + (i + 0.5) * CELL, r.z0 + (j + 0.5) * CELL)) r.cells[j * SIDE + i] = Ground.Open;
    if (j % 40 === 39) yield;
  }
  const land = (now: number) => now !== Ground.Off;
  const x1 = r.x0 + SIDE * CELL, z1 = r.z0 + SIDE * CELL;
  for (const p of parks()) if (p.x0 < x1 && p.x1 > r.x0 && p.z0 < z1 && p.z1 > r.z0) paint(r, [p.ring], Ground.Park, land);
  // (what reaches in from the squares round about counts too)
  const about: CityChunk[] = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const c = data.chunk(chunk.i + i, chunk.j + j); if (c) about.push(c); }
  for (const c of about) {
    for (const patch of c.patches) {
      let box = boxes.get(patch.rings[0]);
      if (!box) {
        box = [Infinity, -Infinity, Infinity, -Infinity];
        for (const [x, z] of patch.rings[0]) box = [Math.min(box[0], x), Math.max(box[1], x), Math.min(box[2], z), Math.max(box[3], z)];
        boxes.set(patch.rings[0], box);
      }
      if (box[1] > r.x0 && box[0] < x1 && box[3] > r.z0 && box[2] < z1) paint(r, patch.rings, Ground.Road, land);
    }
  }
  yield;
  for (const c of about) {
    for (const s of c.streets) {
      const road = s.kind === Kind.Street || s.kind === Kind.Highway || s.kind === Kind.Ramp || s.kind === Kind.Bridge;
      const shift = s.shift ?? 0;
      for (let k = 1; k < s.points.length; k++) {
        const [ax, az] = s.points[k - 1], [bx, bz] = s.points[k];
        const L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L;
        const a: P = [ax + nx * shift, az + nz * shift], b: P = [bx + nx * shift, bz + nz * shift];
        if (road) {
          stroke(r, a, b, s.width / 2 + PAVEMENT, Ground.Walk, (now) => now === Ground.Open);
          stroke(r, a, b, s.width / 2, Ground.Road, (now) => now !== Ground.Off);
        } else stroke(r, a, b, s.width / 2 + 0.6, Ground.Path, (now) => now === Ground.Open || now === Ground.Park);
      }
    }
  }
  yield;
  for (const c of about) {
    for (const b of c.buildings) {
      if (b.x1 < r.x0 || b.x0 > x1 || b.z1 < r.z0 || b.z0 > z1) continue;
      paint(r, [b.ring], Ground.Built);
    }
  }
  yield;
  if (clear) {
    for (let j = 0; j < SIDE; j++) {
      for (let i = 0; i < SIDE; i++) if (r.cells[j * SIDE + i] === Ground.Open && clear(r.x0 + (i + 0.5) * CELL, r.z0 + (j + 0.5) * CELL)) r.cells[j * SIDE + i] = Ground.Walk;
    }
  }
  return r;
}

export function groundAt(r: Raster, x: number, z: number): Ground {
  const i = Math.floor((x - r.x0) / CELL), j = Math.floor((z - r.z0) / CELL);
  return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? Ground.Off : r.cells[j * SIDE + i];
}

/** is all the ground within `radius` of a point of the kinds wanted (a bit mask)? */
export function fits(r: Raster, x: number, z: number, radius: number, mask: number): boolean {
  if (!(mask & (1 << groundAt(r, x, z)))) return false;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    if (!(mask & (1 << groundAt(r, x + Math.cos(a) * radius, z + Math.sin(a) * radius)))) return false;
  }
  return true;
}

export interface Region {
  /** cell indices */
  cells: Int32Array;
  x0: number; x1: number; z0: number; z1: number;
  area: number;
}

/** the connected pieces of one kind of ground */
export function regions(r: Raster, kind: Ground): Region[] {
  const seen = new Uint8Array(SIDE * SIDE), out: Region[] = [], stack = new Int32Array(SIDE * SIDE);
  for (let start = 0; start < SIDE * SIDE; start++) {
    if (seen[start] || r.cells[start] !== kind) continue;
    let top = 0;
    const found: number[] = [];
    stack[top++] = start;
    seen[start] = 1;
    let x0 = SIDE, x1 = 0, z0 = SIDE, z1 = 0;
    while (top) {
      const n = stack[--top];
      found.push(n);
      const i = n % SIDE, j = (n / SIDE) | 0;
      x0 = Math.min(x0, i); x1 = Math.max(x1, i); z0 = Math.min(z0, j); z1 = Math.max(z1, j);
      for (const m of [i ? n - 1 : -1, i < SIDE - 1 ? n + 1 : -1, j ? n - SIDE : -1, j < SIDE - 1 ? n + SIDE : -1]) {
        if (m < 0 || seen[m] || r.cells[m] !== kind) continue;
        seen[m] = 1;
        stack[top++] = m;
      }
    }
    out.push({
      cells: Int32Array.from(found), area: found.length * CELL * CELL,
      x0: r.x0 + x0 * CELL, x1: r.x0 + (x1 + 1) * CELL, z0: r.z0 + z0 * CELL, z1: r.z0 + (z1 + 1) * CELL,
    });
  }
  return out;
}

const scratch = new Uint8Array(SIDE * SIDE);
/** a list of cells as rectangles: runs along a row, joined with like runs below */
export function rectangles(r: Raster, cells: Int32Array): [number, number, number, number][] {
  let i0 = SIDE, i1 = 0, j0 = SIDE, j1 = 0;
  for (const n of cells) {
    scratch[n] = 1;
    const i = n % SIDE, j = (n / SIDE) | 0;
    i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j);
  }
  const mask = scratch;
  const out: [number, number, number, number][] = [];
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (!mask[j * SIDE + i]) continue;
      let w = 1;
      while (i + w < SIDE && mask[j * SIDE + i + w]) w++;
      let h = 1;
      grow: while (j + h < SIDE) {
        for (let k = 0; k < w; k++) if (!mask[(j + h) * SIDE + i + k]) break grow;
        h++;
      }
      for (let b = 0; b < h; b++) mask.fill(0, (j + b) * SIDE + i, (j + b) * SIDE + i + w);
      out.push([r.x0 + i * CELL, r.z0 + j * CELL, r.x0 + (i + w) * CELL, r.z0 + (j + h) * CELL]);
    }
  }
  return out;
}
