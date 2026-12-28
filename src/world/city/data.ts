// The real city's geography, read from the pack that tools/map cooks out of open
// data (© OpenStreetMap contributors, ODbL; NYC Open Data). Everything is in
// game metres: +x is east of the street grid, +z south, and (0, 0) lies between
// the screens at Broadway and Seventh Avenue.
import packUrl from '../../assets/city/manhattan.pack?url';
import { CHUNK, decode, type Building, type Street, type Tree } from './format';
import { loadRoadbed, Paving, survey, type Patch } from './roadbed';

export { CHUNK, Flag, Kind, Style, type Building, type Street, type Tree } from './format';
export type P = [number, number];

export interface Sight { id: string; name: string; x: number; z: number; about: number | null; roof: number | null; ring: P[] | null }
export interface SpanData {
  id: string; name: string; found: boolean; mid: P; dir: P;
  /** metres: the river span, each side span, towers above the water, deck width and height */
  main: number; side: number; tower: number; width: number; deck: number;
  lines: P[][];
}
export interface Layers {
  areas: Record<string, P[][]>;
  lines: Record<string, { w?: number; bridge?: 1; name?: string; p: P[] }[]>;
  points: Record<string, P[]>;
}
export interface Park extends Layers {
  outline: P[];
  /** x, z, trunk in inches, species group */
  trees: [number, number, number, number][];
  /** heights in decimetres above the flat city, row by row */
  terrain: { x0: number; z0: number; cell: number; nx: number; nz: number; h: number[] };
}
export interface CityIndex {
  attribution: string[];
  names: string[];
  land: { borough: string; ring: P[] }[];
  parks: { name: string; kind: string; rings: P[][] }[];
  sights: Sight[];
  bridges: SpanData[];
}

/** one building with what is worked out from its outline */
export interface Block extends Building {
  /** bounds and middle of the footprint */
  x0: number; x1: number; z0: number; z1: number; x: number; z: number;
}

export interface CityChunk { i: number; j: number; x: number; z: number; buildings: Block[]; streets: Street[]; trees: Tree[]; patches: Patch[] }

export interface CityData {
  index: CityIndex;
  park: Park;
  square: Layers;
  chunks: CityChunk[];
  chunk(i: number, j: number): CityChunk | undefined;
  /** make sure a square exists, for what is put there besides the survey's buildings and streets */
  ensure(i: number, j: number): void;
}

export let data: CityData;

const key = (i: number, j: number) => (i + 512) * 1024 + (j + 512);

export async function loadCity(): Promise<CityData> {
  if (data) return data;
  const packed = await (await fetch(packUrl)).arrayBuffer();
  const bytes = new Uint8Array(packed);
  // (a server may already have undone the gzip on the way)
  const raw = bytes[0] === 0x1f && bytes[1] === 0x8b
    ? await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : packed;
  const headLength = new DataView(raw).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, headLength))) as {
    index: CityIndex; park: Park; square: Layers; chunks: [number, number, number, number][];
  };
  const base = 4 + headLength;
  const roadbed = await loadRoadbed();
  const map = new Map<number, CityChunk>();
  const chunks = head.chunks.map(([i, j, offset, length]) => {
    const c = decode(i, j, raw.slice(base + offset, base + offset + length));
    const buildings = c.buildings.map((b): Block => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      return { ...b, x0, x1, z0, z1, x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
    });
    const filed = roadbed.get(`${i},${j}`);
    survey(c.streets, filed);
    const chunk: CityChunk = { i, j, x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, buildings, streets: c.streets, trees: c.trees, patches: filed?.patches ?? [] };
    map.set(key(i, j), chunk);
    return chunk;
  });
  data = {
    index: head.index, park: head.park, square: head.square, chunks, chunk: (i, j) => map.get(key(i, j)),
    ensure: (i, j) => {
      if (map.has(key(i, j))) return;
      const chunk: CityChunk = { i, j, x: (i + 0.5) * CHUNK, z: (j + 0.5) * CHUNK, buildings: [], streets: [], trees: [], patches: [] };
      map.set(key(i, j), chunk);
      chunks.push(chunk);
    },
  };
  return data;
}

// ---------------------------------------------------------------- shapes

export function inRing(x: number, z: number, ring: P[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    // (by index, not taken apart: this is asked thousands of times a frame)
    const a = ring[i], b = ring[j], az = a[1], bz = b[1];
    if ((az > z) !== (bz > z) && x < ((b[0] - a[0]) * (z - az)) / (bz - az) + a[0]) inside = !inside;
  }
  return inside;
}

export function ringArea(ring: P[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

const drops: (() => void)[] = [];
/** to be called when buildings or paving have been taken away or added */
export const reindex = () => drops.forEach((d) => d());

/**
 * Things filed by the squares of ground their bounds touch, so that asking what
 * is near a point does not mean going through the thousands round about.
 */
function filed<T>(list: () => [T, number, number, number, number][], cell: number) {
  let grid: Map<number, number[]> | null = null, items: [T, number, number, number, number][] = [], seen = new Uint32Array(0), stamp = 0;
  const key = (i: number, j: number) => (i + 8192) * 16384 + j + 8192;
  drops.push(() => { grid = null; });
  const file = () => {
    if (grid) return grid;
    grid = new Map();
    items = list();
    seen = new Uint32Array(items.length);
    items.forEach(([, a, b, c, d], n) => {
      for (let i = Math.floor(a / cell); i <= Math.floor(b / cell); i++) {
        for (let j = Math.floor(c / cell); j <= Math.floor(d / cell); j++) (grid!.get(key(i, j)) ?? grid!.set(key(i, j), []).get(key(i, j))!).push(n);
      }
    });
    return grid;
  };
  const query = (x0: number, x1: number, z0: number, z1: number): T[] => {
    const grid = file();
    const found: number[] = [];
    stamp++;
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) {
      for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
        for (const n of grid.get(key(i, j)) ?? []) {
          if (seen[n] === stamp) continue;
          seen[n] = stamp;
          const [, a, b, c, d] = items[n];
          if (a < x1 && b > x0 && c < z1 && d > z0) found.push(n);
        }
      }
    }
    // (kept in the order of filing, so that "the first of them" is always the same one)
    return found.sort((p, q) => p - q).map((n) => items[n][0]);
  };
  /** those about one point, in the same order, without making a list of them (asked many times a frame) */
  const at = (x: number, z: number, visit: (item: T) => boolean): void => {
    const here = file().get(key(Math.floor(x / cell), Math.floor(z / cell)));
    if (!here) return;
    for (let k = 0; k < here.length; k++) {
      // (read by index: taking the row apart would make an iterator each time)
      const row = items[here[k]];
      if (row[1] <= x && row[2] >= x && row[3] <= z && row[4] >= z && !visit(row[0])) return;
    }
  };
  return Object.assign(query, { at });
}
/** the order the squares are gone through in */
const ordered = () => [...data.chunks].sort((a, b) => a.i - b.i || a.j - b.j);

const pavings = filed<Patch>(() => ordered().flatMap((c) => c.patches.map((p): [Patch, number, number, number, number] => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of p.rings[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return [p, x0, x1, z0, z1];
})), 40);

/** is a point on the surveyed roadway (and not on a median or a closed plaza)? */
export function onRoadway(x: number, z: number): boolean {
  askedX = x;
  askedZ = z;
  road = false;
  pavings.at(x, z, paved);
  return road;
}
let askedX = 0, askedZ = 0, road = false;
function paved(p: Patch): boolean {
  if (!inRing(askedX, askedZ, p.rings[0])) return true;
  for (let n = 1; n < p.rings.length; n++) if (inRing(askedX, askedZ, p.rings[n])) return true;
  if (p.kind !== Paving.Road) return (road = false);
  return (road = true);
}

/** the chunks whose squares come within `reach` of a point */
export function chunksNear(x: number, z: number, reach: number): CityChunk[] {
  const out: CityChunk[] = [];
  for (let i = Math.floor((x - reach) / CHUNK); i <= Math.floor((x + reach) / CHUNK); i++) {
    for (let j = Math.floor((z - reach) / CHUNK); j <= Math.floor((z + reach) / CHUNK); j++) {
      const c = data.chunk(i, j);
      if (c) out.push(c);
    }
  }
  return out;
}

const footprints = filed<Block>(() => ordered().flatMap((c) => c.buildings.map((b): [Block, number, number, number, number] => [b, b.x0, b.x1, b.z0, b.z1])), 40);

/** the buildings whose bounds come within `reach` of a point */
export function buildingsNear(x: number, z: number, reach: number): Block[] {
  return footprints(x - reach, x + reach, z - reach, z + reach);
}

/** the building standing over a point, if any */
export const buildingAt = (x: number, z: number) => buildingsNear(x, z, 0.5).find((b) => inRing(x, z, b.ring));

// ---------------------------------------------------------------- land

/** a bit for every cell of ground, so that "is this water" costs nothing */
export const LAND_CELL = 4;
const LX0 = -3600, LZ0 = -15200, LNX = 2100, LNZ = 6600;
let landBits: Uint8Array | null = null;

function rasterize(): Uint8Array {
  const bits = new Uint8Array((LNX * LNZ + 7) >> 3);
  const rings = [...data.index.land.map((l) => l.ring), ...SHORE_EXTRA];
  for (const ring of rings) {
    let z0 = Infinity, z1 = -Infinity;
    for (const [, z] of ring) { z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let j = Math.max(0, Math.floor((z0 - LZ0) / LAND_CELL)); j <= Math.min(LNZ - 1, Math.floor((z1 - LZ0) / LAND_CELL)); j++) {
      const z = LZ0 + (j + 0.5) * LAND_CELL, xs: number[] = [];
      for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        const [ax, az] = ring[a], [bx, bz] = ring[b];
        if ((az > z) !== (bz > z)) xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.ceil((xs[k] - LX0) / LAND_CELL - 0.5)), to = Math.min(LNX - 1, Math.floor((xs[k + 1] - LX0) / LAND_CELL - 0.5));
        for (let i = from, n = j * LNX + from; i <= to; i++, n++) bits[n >> 3] |= 1 << (n & 7);
      }
    }
  }
  return bits;
}

/**
 * The New Jersey bank of the Hudson is not in the city's data: its shore was
 * placed by eye, a straight run about a mile off Manhattan.
 */
export const SHORE_EXTRA: P[][] = [
  [[-4200, -15200], [-3000, -15200], [-2750, -12800], [-2500, -7000], [-2350, -3000], [-2300, 0], [-2250, 2500], [-2300, 4500], [-2200, 6400], [-2600, 8200], [-4200, 8600]],
];

export function onLand(x: number, z: number): boolean {
  landBits ??= rasterize();
  const i = Math.floor((x - LX0) / LAND_CELL), j = Math.floor((z - LZ0) / LAND_CELL);
  if (i < 0 || j < 0 || i >= LNX || j >= LNZ) return false;
  const n = j * LNX + i;
  return (landBits[n >> 3] & (1 << (n & 7))) !== 0;
}
