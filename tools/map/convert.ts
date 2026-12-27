// Cook the downloaded open data into the city's own compact files.
//
//   npx vite-node tools/map/convert.ts <downloads> <outdir> [pack]
//
// Writes index.json (frame, coastline, parks, bridges, sights), one c_i_j.bin
// per occupied square (see format.ts), park.json (Central Park in detail) and
// square.json (the pavements and fittings of Times Square). The downloads are
// read as data only.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import {
  GRID_BEARING, ORIGIN, area, centroid, dist, feet, inRing, r1, ringToGame, roundRing, segDist, simplifyLine, simplifyRing, toGame, type P,
} from './geo';
import { CHUNK, Flag, Kind, Style, chunkName, chunkOf, encode, type Building, type Chunk } from '../../src/world/city/format';
import { BRIDGES, SIGHTS } from './landmarks';

const [src, out, packPath] = process.argv.slice(2);
if (!src || !out) throw new Error('usage: convert.ts <downloads> <outdir>');
mkdirSync(out, { recursive: true });
const load = <T = any>(name: string): T => JSON.parse(readFileSync(join(src, name), 'utf8'));

const ATTRIBUTION = [
  '© OpenStreetMap contributors (ODbL) — openstreetmap.org/copyright',
  'NYC Open Data: building footprints, street centreline, parks, borough boundaries, tree census, forestry tree points, elevation points',
];

const chunks = new Map<string, Chunk & { i: number; j: number }>();
function chunkAt(x: number, z: number) {
  const [i, j] = chunkOf(x, z);
  let c = chunks.get(`${i},${j}`);
  if (!c) chunks.set(`${i},${j}`, (c = { i, j, buildings: [], streets: [], trees: [] }));
  return c;
}

// ---------------------------------------------------------------- buildings

interface Raw { ring: P[]; h: number; ground: number; year: number; bin: number; at: P }

function footprints(file: string, keep: (bin: number) => boolean): Raw[] {
  const out: Raw[] = [];
  for (const r of load<any[]>(file)) {
    const bin = Number(r.bin);
    if (!r.the_geom || !keep(bin)) continue;
    for (const poly of r.the_geom.coordinates) {
      const ring = simplifyRing(ringToGame(poly[0]), 0.45);
      if (ring.length < 3 || Math.abs(area(ring)) < 6) continue;
      out.push({ ring, h: feet(r.height_roof) || 4, ground: feet(r.ground_elevation), year: Number(r.construction_year) || 1930, bin, at: centroid(ring) });
    }
  }
  return out;
}

function styleOf(h: number, year: number): Style {
  if (h < 9) return Style.LowBlock;
  if (h >= 60) return year >= 1968 ? Style.Glass : year >= 1946 ? Style.PostwarBrick : Style.Prewar;
  if (year < 1901 && h < 32) return Style.CastIron;
  if (year < 1946) return h < 28 ? Style.Walkup : Style.Prewar;
  return year >= 1990 ? Style.Glass : Style.PostwarBrick;
}

const manhattan = footprints('buildings.json', (bin) => bin < 2_000_000);
const brooklyn = footprints('brooklyn.json', (bin) => bin >= 3_000_000 && bin < 4_000_000);
let corners = 0;
// (the stair wedge over the ticket booth is modelled by hand: its plain block goes)
const redSteps = toGame(-73.984943, 40.75915);
for (const b of [...manhattan, ...brooklyn]) {
  if (inRing(redSteps, b.ring)) continue;
  corners += b.ring.length;
  const rec: Building = { h: b.h, style: styleOf(b.h, b.year), seed: (b.bin * 2654435761) >>> 24, ring: b.ring };
  chunkAt(b.at[0], b.at[1]).buildings.push(rec);
}

// ---------------------------------------------------------------- streets

const KINDS: Record<string, Kind> = { 1: Kind.Street, 2: Kind.Highway, 3: Kind.Bridge, 5: Kind.Boardwalk, 6: Kind.Path, 7: Kind.Steps, 8: Kind.Driveway, 9: Kind.Ramp, 10: Kind.Alley };
const names: string[] = [''];
const nameIds = new Map<string, number>([['', 0]]);
const nameId = (n: string) => {
  let id = nameIds.get(n);
  if (id === undefined) { nameIds.set(n, (id = names.length)); names.push(n); }
  return id;
};
const rawStreets = load<any[]>('streets.json');
let streetCount = 0, streetKm = 0;
for (const r of rawStreets) {
  const kind = KINDS[r.rw_type];
  if (kind === undefined || !r.the_geom) continue;
  for (const line of r.the_geom.coordinates) {
    const points = simplifyLine(line.map(([lon, lat]: number[]) => toGame(lon, lat)), 0.5);
    const mid = points[points.length >> 1];
    const flags = (r.trafdir === 'FT' ? Flag.With : r.trafdir === 'TF' ? Flag.Against : r.trafdir === 'TW' ? Flag.Both : 0) | (r.bike_lane ? Flag.Bike : 0);
    for (let i = 1; i < points.length; i++) streetKm += dist(points[i - 1], points[i]) / 1000;
    chunkAt(mid[0], mid[1]).streets.push({
      kind, flags, points, name: nameId(r.full_street_name ?? ''),
      width: feet(r.streetwidth) || (kind === Kind.Path || kind === Kind.Steps ? 3 : 9),
      lanes: Number(r.number_travel_lanes) || 0, park: Number(r.number_park_lanes) || 0,
    });
    streetCount++;
  }
}

// ---------------------------------------------------------------- trees

const SPECIES: [RegExp, number][] = [[/planetree|sycamore/i, 0], [/pear|cherry|crab|plum|magnolia/i, 1], [/locust|pagoda|sophora/i, 2], [/ginkgo/i, 3], [/oak/i, 4], [/pine|spruce|cedar|fir|yew/i, 6]];
const speciesOf = (s: string) => SPECIES.find(([re]) => re.test(s ?? ''))?.[1] ?? 5;
let streetTrees = 0;
for (const t of load<any[]>('trees.json')) {
  const [x, z] = toGame(Number(t.longitude), Number(t.latitude));
  if (!Number.isFinite(x)) continue;
  chunkAt(x, z).trees.push({ x, z, trunk: Math.min(255, Number(t.tree_dbh) || 4), species: speciesOf(t.spc_common) });
  streetTrees++;
}

// ---------------------------------------------------------------- land and parks

const land: { borough: string; ring: P[] }[] = [];
for (const r of load<any[]>('boroughs.json')) {
  if (r.boroname === 'Staten Island') continue;
  for (const poly of r.the_geom.coordinates) {
    const ring = simplifyRing(ringToGame(poly[0]), r.boroname === 'Manhattan' ? 2.5 : 8);
    if (ring.length >= 3 && Math.abs(area(ring)) > 800) land.push({ borough: r.boroname, ring: roundRing(ring) });
  }
}

const parkRows = load<any[]>('parks.json');
const parks: { name: string; kind: string; rings: P[][] }[] = [];
for (const r of parkRows) {
  if (!r.multipolygon) continue;
  const rings = r.multipolygon.coordinates.map((p: number[][][]) => roundRing(simplifyRing(ringToGame(p[0]), 1.2))).filter((g: P[]) => g.length >= 3 && Math.abs(area(g)) > 150);
  if (rings.length) parks.push({ name: r.signname ?? '', kind: r.typecategory ?? '', rings });
}

// ---------------------------------------------------------------- sights

const all = [...manhattan, ...brooklyn];
const sights = SIGHTS.map((s) => {
  const at = toGame(s.lon, s.lat);
  let hit: Raw | undefined;
  if (!s.open) {
    const near = all.filter((b) => dist(b.at, at) < 160 && (inRing(at, b.ring) || b.ring.some((p, i) => segDist(at, p, b.ring[(i + 1) % b.ring.length]) < 25)));
    // among what is under or beside the point, the one whose height fits best
    hit = near.sort((a, b) => Math.abs(a.h - (s.about ?? a.h)) - Math.abs(b.h - (s.about ?? b.h)))[0];
  }
  const p = hit ? hit.at : at;
  return { id: s.id, name: s.name, x: r1(p[0]), z: r1(p[1]), about: s.about ?? null, roof: hit ? r1(hit.h) : null, ring: hit ? roundRing(hit.ring) : null };
});

// ---------------------------------------------------------------- bridges

const bridges = BRIDGES.map((b) => {
  const lines: P[][] = [];
  for (const r of rawStreets) {
    if (!r.the_geom || !b.match.test(r.full_street_name ?? '')) continue;
    for (const line of r.the_geom.coordinates) lines.push(line.map(([lon, lat]: number[]) => toGame(lon, lat)));
  }
  // the deck's heading: the direction of the longest stretch of centreline near the middle of the river
  const mid = toGame(b.lon, b.lat);
  let best: [P, P] | null = null, len = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const d = dist(l[i - 1], l[i]);
    if (segDist(mid, l[i - 1], l[i]) < 120 && d > len) { len = d; best = [l[i - 1], l[i]]; }
  }
  if (!best) return { id: b.id, name: b.name, found: false as const, mid: [r1(mid[0]), r1(mid[1])] };
  let [p, q] = best;
  if (p[0] > q[0]) [p, q] = [q, p]; // from the Manhattan end eastward
  const ux = (q[0] - p[0]) / dist(p, q), uz = (q[1] - p[1]) / dist(p, q);
  const t = (mid[0] - p[0]) * ux + (mid[1] - p[1]) * uz;
  const c: P = [p[0] + ux * t, p[1] + uz * t];
  return {
    id: b.id, name: b.name, found: true as const, mid: [r1(c[0]), r1(c[1])], dir: [Math.round(ux * 1e4) / 1e4, Math.round(uz * 1e4) / 1e4],
    main: b.main, side: b.side, tower: b.tower, width: b.width, deck: b.deck,
    lines: lines.map((l) => roundRing(simplifyLine(l, 1))),
  };
});

// ---------------------------------------------------------------- OpenStreetMap tiles

interface Osm { nodes: Map<number, { at: P; tags?: Record<string, string> }>; ways: Map<number, { nodes: number[]; tags?: Record<string, string> }>; rels: Map<number, { members: { type: string; ref: number; role: string }[]; tags?: Record<string, string> }> }

function osm(prefix: string): Osm {
  const o: Osm = { nodes: new Map(), ways: new Map(), rels: new Map() };
  for (const f of readdirSync(join(src, 'osm')).filter((f) => f.startsWith(prefix) && f.endsWith('.json'))) {
    for (const e of load(join('osm', f)).elements) {
      if (e.type === 'node') o.nodes.set(e.id, { at: toGame(e.lon, e.lat), tags: e.tags });
      else if (e.type === 'way') o.ways.set(e.id, e);
      else o.rels.set(e.id, e);
    }
  }
  return o;
}

const wayPoints = (o: Osm, id: number): P[] => (o.ways.get(id)?.nodes ?? []).map((n) => o.nodes.get(n)?.at).filter((p): p is P => !!p);

/** the outer rings of an area relation, joining the ways end to end */
function relationRings(o: Osm, id: number): P[][] {
  const parts = o.rels.get(id)!.members.filter((m) => m.type === 'way' && m.role !== 'inner' && o.ways.has(m.ref)).map((m) => o.ways.get(m.ref)!.nodes.slice());
  const rings: P[][] = [];
  while (parts.length) {
    const ring = parts.pop()!;
    while (ring[0] !== ring[ring.length - 1]) {
      const end = ring[ring.length - 1];
      const k = parts.findIndex((p) => p[0] === end || p[p.length - 1] === end);
      if (k < 0) break;
      const next = parts.splice(k, 1)[0];
      if (next[0] !== end) next.reverse();
      ring.push(...next.slice(1));
    }
    const pts = ring.map((n) => o.nodes.get(n)?.at).filter((p): p is P => !!p);
    if (pts.length > 3) rings.push(pts);
  }
  return rings;
}

type Sorter = (tags: Record<string, string>) => string | null;

/** sort a set of tiles into layers: areas (rings), lines and points, kept if `within` says so */
function layers(o: Osm, sort: { area: Sorter; line: Sorter; point: Sorter }, within: (p: P) => boolean) {
  const areas: Record<string, P[][]> = {}, lines: Record<string, { w?: number; bridge?: 1; name?: string; p: P[] }[]> = {}, points: Record<string, P[]> = {};
  const inArea = new Set<number>();
  for (const [id, r] of o.rels) {
    const kind = r.tags?.type === 'multipolygon' ? sort.area(r.tags) : null;
    if (!kind) continue;
    for (const ring of relationRings(o, id)) {
      if (within(centroid(ring))) (areas[kind] ??= []).push(roundRing(simplifyLine(ring, 0.6)));
    }
    for (const m of r.members) if (m.type === 'way') inArea.add(m.ref);
  }
  for (const [id, w] of o.ways) {
    const tags = w.tags;
    if (!tags) continue;
    const pts = wayPoints(o, id);
    if (pts.length < 2 || !pts.some(within)) continue;
    const closed = w.nodes[0] === w.nodes[w.nodes.length - 1] && pts.length > 3;
    const a = closed && !inArea.has(id) ? sort.area(tags) : null;
    if (a) { (areas[a] ??= []).push(roundRing(simplifyLine(pts, 0.6))); continue; }
    const l = sort.line(tags);
    if (l) {
      (lines[l] ??= []).push({
        p: roundRing(simplifyLine(pts, 0.6)), ...(tags.width ? { w: parseFloat(tags.width) || undefined } : {}),
        ...(tags.bridge && tags.bridge !== 'no' ? { bridge: 1 as const } : {}), ...(tags.name ? { name: tags.name } : {}),
      });
    }
  }
  for (const n of o.nodes.values()) {
    if (!n.tags || !within(n.at)) continue;
    const k = sort.point(n.tags);
    if (k) (points[k] ??= []).push([r1(n.at[0]), r1(n.at[1])]);
  }
  return { areas, lines, points };
}

const pointKind: Sorter = (t) => {
  if (t.highway === 'street_lamp') return 'lamp';
  if (t.highway === 'traffic_signals') return 'signal';
  if (t.highway === 'crossing') return 'crossing';
  if (t.highway === 'bus_stop') return 'busstop';
  if (t.amenity === 'bench') return 'bench';
  if (t.amenity === 'waste_basket') return 'bin';
  if (t.amenity === 'drinking_water') return 'fountain';
  if (t.amenity === 'bicycle_parking') return 'bikerack';
  if (t.amenity === 'post_box') return 'mailbox';
  if (t.amenity === 'cafe' || t.amenity === 'fast_food' || t.amenity === 'ice_cream') return 'cart';
  if (t.barrier === 'bollard') return 'bollard';
  if (t.barrier === 'gate' || t.entrance) return 'gate';
  if (t.railway === 'subway_entrance') return 'subway';
  // monuments and artworks mark only the spot: what stands there is our own design
  if (t.historic === 'memorial' || t.historic === 'monument' || t.tourism === 'artwork') return 'monument';
  if (t.natural === 'tree') return 'tree';
  if (t.tourism === 'information') return 'sign';
  return null;
};

// -------- Central Park

const centralPark = parks.filter((p) => p.name === 'Central Park').sort((a, b) => b.rings.length - a.rings.length)[0]
  ?? (() => { throw new Error('no Central Park outline'); })();
const outline = centralPark.rings.slice().sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0];
const inPark = (p: P) => inRing(p, outline) || outline.some((a, i) => segDist(p, a, outline[(i + 1) % outline.length]) < 6);

const parkTiles = osm('cp_');
const park = layers(parkTiles, {
  area: (t) => {
    if (t.natural === 'water' || t.water || t.leisure === 'swimming_pool') return 'water';
    if (t.natural === 'bare_rock' || t.natural === 'rock') return 'rock';
    if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
    if (t.natural === 'sand' || t.natural === 'beach') return 'sand';
    if (t.landuse === 'grass' || t.landuse === 'meadow' || t.leisure === 'common') return 'grass';
    if (t.leisure === 'garden' || t.landuse === 'flowerbed') return 'garden';
    if (t.leisure === 'pitch') return t.sport === 'baseball' || t.sport === 'softball' ? 'diamond' : 'pitch';
    if (t.leisure === 'playground') return 'playground';
    if (t.tourism === 'zoo') return 'zoo';
    if (t.amenity === 'fountain') return 'basin';
    if (t.building) return 'building';
    if (t.highway === 'pedestrian' || (t['area:highway'] && t.area === 'yes')) return 'paving';
    return null;
  },
  line: (t) => {
    if (t.highway === 'footway' || t.highway === 'path') return 'path';
    if (t.highway === 'steps') return 'steps';
    if (t.highway === 'bridleway') return 'bridle';
    if (t.highway === 'pedestrian') return 'mall';
    if (t.highway === 'cycleway' || t.highway === 'service' || t.highway === 'residential') return 'drive';
    if (/^(primary|secondary|tertiary)$/.test(t.highway ?? '')) return 'road';
    if (t.barrier === 'wall' || t.barrier === 'retaining_wall') return 'wall';
    if (t.barrier === 'fence') return 'fence';
    if (t.man_made === 'bridge') return 'bridgedeck';
    if (t.waterway === 'stream') return 'stream';
    return null;
  },
  point: pointKind,
}, inPark);

const parkTrees = load<any[]>('cp_trees.json')
  .filter((t) => t.location && t.tpstructure === 'Full')
  .map((t) => ({ at: toGame(...(t.location.coordinates as [number, number])), dbh: Number(t.dbh) || 6, kind: speciesOf(t.genusspecies) }))
  .filter((t) => inPark(t.at))
  .map((t) => [r1(t.at[0]), r1(t.at[1]), Math.min(99, t.dbh), t.kind]);

// relief: what the spot heights say, less a smooth sheet stretched between the
// streets round the edge, so that the park meets the flat city at its walls
function relief() {
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  const cell = 8, x0 = Math.min(...xs) - 24, z0 = Math.min(...zs) - 24;
  const nx = Math.ceil((Math.max(...xs) + 24 - x0) / cell) + 1, nz = Math.ceil((Math.max(...zs) + 24 - z0) / cell) + 1;
  const bins = new Map<string, [number, number, number][]>();
  const BIN = 32;
  for (const e of load<any[]>('elevation.json')) {
    if (e.feat_code !== '3000') continue; // ground spots; the other codes are roofs and the like
    const [x, z] = toGame(e.the_geom.coordinates[0], e.the_geom.coordinates[1]);
    if (x < x0 - 60 || z < z0 - 60 || x > x0 + nx * cell + 60 || z > z0 + nz * cell + 60) continue;
    const k = `${Math.floor(x / BIN)},${Math.floor(z / BIN)}`;
    (bins.get(k) ?? bins.set(k, []).get(k)!).push([x, z, feet(e.elevation)]);
  }
  const sample = (x: number, z: number) => {
    for (let reach = 1; reach < 8; reach++) {
      let sum = 0, weight = 0, n = 0;
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
        for (const [px, pz, h] of bins.get(`${Math.floor(x / BIN) + i},${Math.floor(z / BIN) + j}`) ?? []) {
          const w = 1 / (((px - x) ** 2 + (pz - z) ** 2) ** 1.5 + 30);
          sum += h * w; weight += w; n++;
        }
      }
      if (n >= 4) return sum / weight;
    }
    return NaN; // open water: no spot heights for hundreds of metres
  };
  const inside = new Uint8Array(nx * nz), high = new Float64Array(nx * nz), sheet = new Float64Array(nx * nz);
  let edgeSum = 0, edges = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = x0 + i * cell, z = z0 + j * cell;
    high[k] = sample(x, z);
    inside[k] = inRing([x, z], outline) ? 1 : 0;
    if (!inside[k]) { sheet[k] = high[k] || 0; if (!Number.isNaN(high[k])) { edgeSum += high[k]; edges++; } }
  }
  // cells with no heights of their own take a level from the ones round them
  const unknown = Array.from(high.keys()).filter((k) => Number.isNaN(high[k]));
  for (const k of unknown) high[k] = 0;
  const known = high.reduce((s, v) => s + v, 0) / (nx * nz - unknown.length);
  for (const k of unknown) high[k] = known;
  for (let pass = 0; pass < 1500; pass++) {
    for (const k of unknown) if (k >= nx && k < nx * nz - nx) high[k] += 1.8 * ((high[k - 1] + high[k + 1] + high[k - nx] + high[k + nx]) / 4 - high[k]);
  }
  const mean = edgeSum / edges;
  for (let k = 0; k < nx * nz; k++) if (inside[k]) sheet[k] = mean;
  for (let pass = 0; pass < 4000; pass++) {
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      if (inside[k]) sheet[k] += 1.9 * ((sheet[k - 1] + sheet[k + 1] + sheet[k - nx] + sheet[k + nx]) / 4 - sheet[k]);
    }
  }
  // decimetres above the flat city; zero outside the walls
  const h = Array.from({ length: nx * nz }, (_, k) => (inside[k] ? Math.round((high[k] - sheet[k]) * 10) : 0));
  return { x0: r1(x0), z0: r1(z0), cell, nx, nz, h };
}
const terrain = relief();

// -------- Times Square

const squareTiles = osm('ts_');
const inSquare = ([x, z]: P) => Math.abs(x) < 260 && z > -420 && z < 420;
const square = layers(squareTiles, {
  area: (t) => {
    if (t.highway === 'pedestrian' || t.place === 'square' || (t['area:highway'] && t['area:highway'] !== 'no')) return 'plaza';
    if (t.landuse === 'flowerbed' || t.leisure === 'garden') return 'planter';
    if (t.building === 'roof') return 'roof';
    return null;
  },
  line: (t) => {
    if (t.highway === 'steps') return 'steps';
    if (t.highway === 'pedestrian') return 'walk';
    if (t.highway === 'footway') return t.footway === 'crossing' ? 'crosswalk' : 'footway';
    if (t.barrier === 'kerb') return 'kerb';
    if (/^(primary|secondary|tertiary|residential|service|living_street)$/.test(t.highway ?? '')) return 'road';
    return null;
  },
  point: pointKind,
}, inSquare);

// ---------------------------------------------------------------- write

let bytes = 0;
const list: [number, number, number, number][] = [];
for (const c of [...chunks.values()].sort((a, b) => a.i - b.i || a.j - b.j)) {
  const data = encode(c.i, c.j, c);
  writeFileSync(join(out, chunkName(c.i, c.j)), data);
  bytes += data.length;
  list.push([c.i, c.j, c.buildings.length, data.length]);
}
const stats = {
  buildings: manhattan.length, backdrop: brooklyn.length, corners, streets: streetCount, streetKm: r1(streetKm),
  streetTrees, parkTrees: parkTrees.length, chunks: list.length, chunkBytes: bytes,
  manhattanLandKm2: r1(land.filter((l) => l.borough === 'Manhattan').reduce((s, l) => s + Math.abs(area(l.ring)), 0) / 1e5) / 10,
  builtKm2: r1(manhattan.reduce((s, b) => s + Math.abs(area(b.ring)), 0) / 1e5) / 10,
};
const write = (name: string, value: unknown) => {
  const s = JSON.stringify(value);
  writeFileSync(join(out, name), s);
  return s.length;
};
const sizes = {
  index: write('index.json', { attribution: ATTRIBUTION, origin: ORIGIN, gridBearing: GRID_BEARING, chunk: CHUNK, chunks: list, names, land, parks, sights, bridges, stats }),
  park: write('park.json', { outline, ...park, trees: parkTrees, terrain }),
  square: write('square.json', square),
};
console.log(stats, sizes);

// one gzipped file with everything, for the game
if (packPath) {
  let offset = 0;
  const bodies: Uint8Array[] = [], table: number[][] = [];
  for (const [i, j] of list) {
    const data = readFileSync(join(out, chunkName(i, j)));
    table.push([i, j, offset, data.length]);
    bodies.push(data);
    offset += data.length;
  }
  const read = (n: string) => JSON.parse(readFileSync(join(out, n), 'utf8'));
  const head = Buffer.from(JSON.stringify({ index: read('index.json'), park: read('park.json'), square: read('square.json'), chunks: table }));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(head.length);
  const packed = gzipSync(Buffer.concat([length, head, ...bodies]), { level: 9 });
  writeFileSync(packPath, packed);
  console.log('pack', packed.length, 'bytes gzipped');
}
for (const s of sights) console.log(s.id.padEnd(13), String(s.x).padStart(9), String(s.z).padStart(9), 'roof', s.roof, 'expected', s.about);
for (const b of bridges) console.log(b.id, b.found ? `mid ${b.mid} dir ${b.dir}` : 'NOT FOUND');
console.log('park layers', Object.fromEntries(Object.entries(park).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([n, a]) => [n, (a as unknown[]).length]))])));
console.log('square layers', Object.fromEntries(Object.entries(square).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([n, a]) => [n, (a as unknown[]).length]))])));
console.log('terrain', terrain.nx, terrain.nz, 'min', Math.min(...terrain.h) / 10, 'max', Math.max(...terrain.h) / 10);
