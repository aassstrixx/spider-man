// The city's chunk files. One file per CHUNK × CHUNK metre square holds what
// stands there, in decimetres from the square's centre. No runtime imports, so
// the game can use the same reader as the converter.
//
//   'MCH1'  u16 buildings  u16 streets  u32 trees
//   building: u16 corners, u16 height (dm), u8 style, u8 seed, corners × (i16 x, i16 z)
//   street:   u8 kind, u8 flags, u16 width (dm), u8 lanes, u8 parking lanes, u16 name, u16 points, points × (i16, i16)
//   tree:     i16 x, i16 z, u8 trunk (inches), u8 species group
//
// The game reads them all from one gzipped pack: u32 length of a JSON head, the
// head ({ index, park, square, chunks: [i, j, offset, length] }), then the
// chunk bytes, offsets counted from the end of the head.

export const CHUNK = 400;

export interface Building { h: number; style: number; seed: number; ring: [number, number][] }
export interface Street {
  kind: number; flags: number; width: number; lanes: number; park: number; name: number; points: [number, number][];
  /** from the street survey, filled in as the city loads: how far the roadway's middle lies to the right of the line, and marks */
  shift?: number;
  marks?: number;
}
export interface Tree { x: number; z: number; trunk: number; species: number }
export interface Chunk { buildings: Building[]; streets: Street[]; trees: Tree[] }

/** what a building is dressed as, judged from its age and height */
export const enum Style { Walkup, Prewar, PostwarBrick, Glass, CastIron, LowBlock }
/** how a street's segment is used */
export const enum Kind { Street, Highway, Bridge, Path, Steps, Ramp, Alley, Boardwalk, Driveway }
/** flags: one-way along the points, one-way against them, two-way (none of these: no vehicles) */
export const enum Flag { With = 1, Against = 2, Both = 4, Bike = 8 }

const MAGIC = 0x3148434d; // 'MCH1' little-endian

export const chunkOf = (x: number, z: number): [number, number] => [Math.floor(x / CHUNK), Math.floor(z / CHUNK)];
export const chunkCentre = (i: number, j: number): [number, number] => [(i + 0.5) * CHUNK, (j + 0.5) * CHUNK];
export const chunkName = (i: number, j: number) => `c_${i}_${j}.bin`;

export function encode(i: number, j: number, c: Chunk): Uint8Array {
  const [cx, cz] = chunkCentre(i, j);
  let size = 12;
  for (const b of c.buildings) size += 6 + b.ring.length * 4;
  for (const s of c.streets) size += 10 + s.points.length * 4;
  size += c.trees.length * 6;
  const view = new DataView(new ArrayBuffer(size));
  let at = 0;
  const u8 = (v: number) => { view.setUint8(at, v); at += 1; };
  const u16 = (v: number) => { view.setUint16(at, v, true); at += 2; };
  const u32 = (v: number) => { view.setUint32(at, v, true); at += 4; };
  const rel = (v: number, mid: number) => {
    const d = Math.round((v - mid) * 10);
    if (d < -32768 || d > 32767) throw new Error(`coordinate ${v} too far from chunk centre ${mid}`);
    view.setInt16(at, d, true); at += 2;
  };
  u32(MAGIC); u16(c.buildings.length); u16(c.streets.length); u32(c.trees.length);
  for (const b of c.buildings) {
    u16(b.ring.length); u16(Math.min(65535, Math.round(b.h * 10))); u8(b.style); u8(b.seed);
    for (const [x, z] of b.ring) { rel(x, cx); rel(z, cz); }
  }
  for (const s of c.streets) {
    u8(s.kind); u8(s.flags); u16(Math.round(s.width * 10)); u8(s.lanes); u8(s.park); u16(s.name); u16(s.points.length);
    for (const [x, z] of s.points) { rel(x, cx); rel(z, cz); }
  }
  for (const t of c.trees) { rel(t.x, cx); rel(t.z, cz); u8(t.trunk); u8(t.species); }
  return new Uint8Array(view.buffer);
}

export function decode(i: number, j: number, data: ArrayBuffer): Chunk {
  const [cx, cz] = chunkCentre(i, j);
  const view = new DataView(data);
  let at = 0;
  const u8 = () => view.getUint8(at++);
  const u16 = () => { const v = view.getUint16(at, true); at += 2; return v; };
  const u32 = () => { const v = view.getUint32(at, true); at += 4; return v; };
  const rel = (mid: number) => { const v = view.getInt16(at, true) / 10 + mid; at += 2; return v; };
  const points = (n: number) => Array.from({ length: n }, () => [rel(cx), rel(cz)] as [number, number]);
  if (u32() !== MAGIC) throw new Error('not a city chunk');
  const nb = u16(), ns = u16(), nt = u32();
  const buildings = Array.from({ length: nb }, () => {
    const n = u16(), h = u16() / 10, style = u8(), seed = u8();
    return { h, style, seed, ring: points(n) };
  });
  const streets = Array.from({ length: ns }, () => {
    const kind = u8(), flags = u8(), width = u16() / 10, lanes = u8(), park = u8(), name = u16(), n = u16();
    return { kind, flags, width, lanes, park, name, points: points(n) };
  });
  const trees = Array.from({ length: nt }, () => ({ x: rel(cx), z: rel(cz), trunk: u8(), species: u8() }));
  return { buildings, streets, trees };
}
