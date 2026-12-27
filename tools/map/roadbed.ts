// Cooking the true street surface out of the city's planimetric survey (NYC Open
// Data: Roadbed, Median, Public Plazas, Bus Lanes) into one small gzipped file
// for the game, beside the main pack.
//
//   npx vite-node tools/map/roadbed.ts <downloads> [manhattan.pack] [out]
//
// <downloads> holds roadbed.json, median.json, plaza.json and buslanes.json as
// the SODA API gives them.
//
// File: gzip( u32 head length, JSON head { chunks: [i, j, offset, length] },
// chunk bytes ). A chunk:
//   u16 streets, per street of the main pack in its order:
//     u16 true width (dm), i8 centre offset to the right (dm), u8 marks
//   u16 polygons, per polygon:
//     u8 kind (0 roadbed, 1 median, 2 plaza), u8 rings, per ring:
//       u16 corners, i32 x, i32 z (dm), (corners - 1) × (i16 dx, i16 dz),
//       bits, one per edge: is there a kerb along it
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { CHUNK, Kind, decode, type Street } from '../../src/world/city/format';
import { simplifyLine, toGame, type P } from './geo';

const [, , dir, packPath = 'src/assets/city/manhattan.pack', outPath = 'src/assets/city/roadbed.pack'] = process.argv;
const read = (name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));

let pack = readFileSync(packPath);
if (pack[0] === 0x1f) pack = gunzipSync(pack);
const headLength = pack.readUInt32LE(0);
const head = JSON.parse(pack.subarray(4, 4 + headLength).toString()) as { index: { land: { borough: string; ring: P[] }[] }; chunks: [number, number, number, number][] };
const body = pack.buffer.slice(pack.byteOffset + 4 + headLength, pack.byteOffset + pack.length);
const chunks = head.chunks.map(([i, j, offset, length]) => ({ i, j, streets: decode(i, j, body.slice(offset, offset + length)).streets }));

// ---------------------------------------------------------------- polygons

function inRing(x: number, z: number, ring: P[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}

const manhattan = head.index.land.filter((l) => l.borough === 'Manhattan').map((l) => l.ring);
const onIsland = (x: number, z: number) => manhattan.some((r) => inRing(x, z, r));

interface Poly { kind: number; rings: P[][]; x0: number; x1: number; z0: number; z1: number }

/** a closed outline, thinned out */
function thin(ring: number[][], tolerance: number): P[] {
  const pts = ring.map(([lon, lat]) => toGame(lon, lat));
  if (pts.length > 1) pts.pop();
  if (pts.length < 3) return [];
  let far = 1, best = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > best) { best = d; far = i; }
  }
  const out = [...simplifyLine(pts.slice(0, far + 1), tolerance), ...simplifyLine([...pts.slice(far), pts[0]], tolerance).slice(1, -1)];
  const rounded = out.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10] as P);
  return rounded.filter((p, i) => { const q = rounded[(i + 1) % rounded.length]; return p[0] !== q[0] || p[1] !== q[1]; });
}

function ringArea(ring: P[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a / 2);
}

const polys: Poly[] = [];
for (const [kind, name, tolerance] of [[0, 'roadbed.json', 0.3], [1, 'median.json', 0.25], [2, 'plaza.json', 0.25]] as const) {
  for (const row of read(name) as { the_geom: { type: string; coordinates: number[][][][] | number[][][] } }[]) {
    if (!row.the_geom) continue;
    const parts = (row.the_geom.type === 'Polygon' ? [row.the_geom.coordinates] : row.the_geom.coordinates) as number[][][][];
    for (const part of parts) {
      const rings = part.map((r) => thin(r, tolerance)).filter((r) => r.length >= 3 && ringArea(r) > 3);
      if (!rings.length || !rings[0].some(([x, z]) => onIsland(x, z))) continue;
      // (decks of bridges run out over the water, and are built as bridges)
      if (!rings[0].every(([x, z], i) => i % 5 !== 0 || onIsland(x, z) || onIsland(x + 6, z) || onIsland(x - 6, z) || onIsland(x, z + 6) || onIsland(x, z - 6))) continue;
      const xs = rings[0].map((p) => p[0]), zs = rings[0].map((p) => p[1]);
      polys.push({ kind, rings, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) });
    }
  }
}

const CELL = 24;
const cellKey = (i: number, j: number) => (i + 1024) * 4096 + (j + 1024);
const grid = new Map<number, Poly[]>();
for (const p of polys) {
  for (let i = Math.floor(p.x0 / CELL); i <= Math.floor(p.x1 / CELL); i++) {
    for (let j = Math.floor(p.z0 / CELL); j <= Math.floor(p.z1 / CELL); j++) {
      (grid.get(cellKey(i, j)) ?? grid.set(cellKey(i, j), []).get(cellKey(i, j))!).push(p);
    }
  }
}
const inPoly = (x: number, z: number, p: Poly) => x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1 && inRing(x, z, p.rings[0]) && !p.rings.slice(1).some((h) => inRing(x, z, h));
/** which kinds of surface lie at a point: bit 0 roadbed, 1 median, 2 plaza */
function under(x: number, z: number): number {
  let bits = 0;
  for (const p of grid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) if (!(bits & (1 << p.kind)) && inPoly(x, z, p)) bits |= 1 << p.kind;
  return bits;
}
const onRoad = (x: number, z: number) => under(x, z) === 1;

/** one bit per edge of a ring: does the surface on its far side differ, so a kerb stands there */
function kerbBits(p: Poly, ring: P[]): Uint8Array {
  const bits = new Uint8Array((ring.length + 7) >> 3);
  if (p.kind === 2) return bits;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.2) continue;
    let nx = -(bz - az) / L, nz = (bx - ax) / L;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (inPoly(mx + nx * 0.12, mz + nz * 0.12, p)) { nx = -nx; nz = -nz; }
    const beyond = under(mx + nx * 0.7, mz + nz * 0.7);
    // roadbed: a kerb wherever no more road follows; a median: wherever road does
    if (p.kind === 0 ? !(beyond & 1) || beyond & 2 : beyond & 1) bits[i >> 3] |= 1 << (i & 7);
  }
  // a kerb drawn by the roadbed needs no second one from the median lying on it
  return bits;
}

// ---------------------------------------------------------------- streets

const lanes: [P, P][] = [];
for (const row of read('buslanes.json') as { boro?: string; the_geom: unknown }[]) {
  if (row.boro !== 'MAN' || !row.the_geom) continue;
  // (the portal hands this column out as text, with single quotes)
  const g = typeof row.the_geom === 'string' ? JSON.parse(row.the_geom.replace(/'/g, '"')) : row.the_geom;
  for (const line of g.coordinates as number[][][]) {
    const pts = line.map(([lon, lat]) => toGame(lon, lat));
    for (let i = 1; i < pts.length; i++) lanes.push([pts[i - 1], pts[i]]);
  }
}
const laneGrid = new Map<number, [P, P][]>();
for (const seg of lanes) {
  const steps = Math.ceil(Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]) / 20) || 1;
  const seen = new Set<number>();
  for (let s = 0; s <= steps; s++) {
    const k = cellKey(Math.floor((seg[0][0] + ((seg[1][0] - seg[0][0]) * s) / steps) / CELL), Math.floor((seg[0][1] + ((seg[1][1] - seg[0][1]) * s) / steps) / CELL));
    if (!seen.has(k)) { seen.add(k); (laneGrid.get(k) ?? laneGrid.set(k, []).get(k)!).push(seg); }
  }
}
function busAt(x: number, z: number, dx: number, dz: number): boolean {
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      for (const [a, b] of laneGrid.get(cellKey(Math.floor(x / CELL) + i, Math.floor(z / CELL) + j)) ?? []) {
        const vx = b[0] - a[0], vz = b[1] - a[1], L = Math.hypot(vx, vz);
        if (L < 1 || Math.abs((vx * dx + vz * dz) / L) < 0.9) continue;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * vx + (z - a[1]) * vz) / (L * L)));
        if (Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t) < 11) return true;
      }
    }
  }
  return false;
}

/** bit 0: lies on surveyed roadbed; bit 1: closed to traffic (a plaza); bit 2: has a bus lane */
function measure(s: Street): { width: number; shift: number; marks: number } {
  const none = { width: s.width, shift: 0, marks: 0 };
  if (s.kind !== Kind.Street && s.kind !== Kind.Highway && s.kind !== Kind.Ramp) return none;
  const run = [0];
  for (let i = 1; i < s.points.length; i++) run.push(run[i - 1] + Math.hypot(s.points[i][0] - s.points[i - 1][0], s.points[i][1] - s.points[i - 1][1]));
  const length = run[run.length - 1];
  if (length < 2) return none;
  const found: { width: number; shift: number }[] = [];
  let plaza = 0, samples = 0, bus = 0;
  for (const f of [0.3, 0.5, 0.7]) {
    const u = f * length;
    let i = 1;
    while (i < run.length - 1 && run[i] < u) i++;
    const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i];
    const L = run[i] - run[i - 1] || 1, t = (u - run[i - 1]) / L;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t, dx = (bx - ax) / L, dz = (bz - az) / L;
    samples++;
    if (busAt(x, z, dx, dz)) bus++;
    if (under(x, z) & 4) { plaza++; continue; }
    if (!onRoad(x, z)) continue;
    let left = 0, right = 0;
    while (right < 22 && onRoad(x - dz * (right + 0.25), z + dx * (right + 0.25))) right += 0.25;
    while (left < 22 && onRoad(x + dz * (left + 0.25), z - dx * (left + 0.25))) left += 0.25;
    found.push({ width: left + right, shift: (right - left) / 2 });
  }
  const marks = bus > samples / 2 ? 4 : 0;
  if (plaza >= 2) return { width: s.width, shift: 0, marks: 2 };
  if (!found.length) return { ...none, marks };
  found.sort((a, b) => a.width - b.width);
  const mid = found[(found.length - 1) >> 1];
  if (mid.width < 3) return { ...none, marks };
  // (far wider than the city's own figure: the measure ran into a junction or an open square)
  if (mid.width > s.width * 1.6 + 3) return { ...none, marks };
  return { width: Math.min(36, mid.width), shift: Math.max(-6, Math.min(6, mid.shift)), marks: marks | 1 };
}

// ---------------------------------------------------------------- writing

class Writer {
  bytes: number[] = [];
  u8(v: number) { this.bytes.push(v & 255); }
  u16(v: number) { this.bytes.push(v & 255, (v >> 8) & 255); }
  i32(v: number) { this.u16(v & 65535); this.u16((v >> 16) & 65535); }
}

const filed = new Map<string, Poly[]>();
for (const p of polys) {
  const k = `${Math.floor((p.x0 + p.x1) / 2 / CHUNK)},${Math.floor((p.z0 + p.z1) / 2 / CHUNK)}`;
  (filed.get(k) ?? filed.set(k, []).get(k)!).push(p);
}
const keys = new Set([...chunks.map((c) => `${c.i},${c.j}`), ...filed.keys()]);
const streetsOf = new Map(chunks.map((c) => [`${c.i},${c.j}`, c.streets]));
const table: [number, number, number, number][] = [];
const bodies: Uint8Array[] = [];
let offset = 0, kerbEdges = 0, covered = 0, closed = 0, bused = 0;
for (const k of keys) {
  const [i, j] = k.split(',').map(Number);
  const w = new Writer();
  const streets = streetsOf.get(k) ?? [];
  w.u16(streets.length);
  for (const s of streets) {
    const m = measure(s);
    if (m.marks & 1) covered++;
    if (m.marks & 2) closed++;
    if (m.marks & 4) bused++;
    w.u16(Math.round(m.width * 10));
    w.u8(Math.round(m.shift * 10));
    w.u8(m.marks);
  }
  const list = (filed.get(k) ?? []).sort((a, b) => a.kind - b.kind);
  w.u16(list.length);
  for (const p of list) {
    w.u8(p.kind);
    w.u8(Math.min(255, p.rings.length));
    for (const ring of p.rings.slice(0, 255)) {
      // (long edges are cut, so that each step fits two bytes)
      const pts: P[] = [];
      for (let a = 0; a < ring.length; a++) {
        const [ax, az] = ring[a], [bx, bz] = ring[(a + 1) % ring.length];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3000));
        for (let s = 0; s < n; s++) pts.push([ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n]);
      }
      const dm = pts.map(([x, z]) => [Math.round(x * 10), Math.round(z * 10)]);
      w.u16(dm.length);
      w.i32(dm[0][0]);
      w.i32(dm[0][1]);
      for (let a = 1; a < dm.length; a++) { w.u16(dm[a][0] - dm[a - 1][0]); w.u16(dm[a][1] - dm[a - 1][1]); }
      const bits = kerbBits(p, pts);
      for (const b of bits) { w.u8(b); for (let n = b; n; n &= n - 1) kerbEdges++; }
    }
  }
  const data = Uint8Array.from(w.bytes);
  table.push([i, j, offset, data.length]);
  offset += data.length;
  bodies.push(data);
}
const json = Buffer.from(JSON.stringify({ chunks: table }));
const length = Buffer.alloc(4);
length.writeUInt32LE(json.length);
const packed = gzipSync(Buffer.concat([length, json, ...bodies]), { level: 9 });
writeFileSync(outPath, packed);
console.log('polygons', polys.length, [0, 1, 2].map((k) => polys.filter((p) => p.kind === k).length), 'kerb edges', kerbEdges);
console.log('streets on surveyed roadbed', covered, 'closed plazas', closed, 'with bus lanes', bused);
console.log('pack', packed.length, 'bytes gzipped');
