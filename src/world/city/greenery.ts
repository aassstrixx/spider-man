// What grows in the city beyond what its tree census lists: more street trees
// with planted ground about them, hedges and ivy at the house fronts, green
// yards and courts between the houses, planting on the medians and the roofs,
// and the small parks filled out. All of it is worked out afresh, and always the
// same, from the chunk it stands in.
import { rng } from '../../core/math';
import { inPark, type Prop, type PropKind, type Spot } from '../layout';
import { lookOf, outline, roofAt } from './buildings';
import { inRing, data, type CityChunk, type P } from './data';
import { roofSpot, treeProp } from './dress';
import { Kind, Style } from './format';
import { crossing } from './ground';
import { fits, Ground, groundAt, raster, rectangles, regions, SIDE, CELL, type Raster, type Region } from './openground';
import { Marks, Paving } from './roadbed';
import { facing } from './signage';
import { inSquare } from './square';

export interface Planting {
  props: Prop[];
  spots: Spot[];
  /** grass laid over bare ground, as rectangles [x0, z0, x1, z1] */
  lawns: [number, number, number, number][];
  /** walks laid over that grass */
  walks: { line: P[]; width: number }[];
  /** the survey of the ground, for whatever else wants to know */
  ground: Raster;
}

export const GREENS = ['#4c8a34', '#5a9438', '#3f7a30', '#649c40', '#39702e', '#527d3a'];
const EVERGREENS = ['#2a5c36', '#356a3a', '#24503a'];

const pick = <T>(list: T[], r: () => number) => list[(r() * list.length) | 0];

export function plantProp(kind: PropKind, x: number, y: number, z: number, rot: number, s: number, color: string, sy = s): Prop {
  return { kind, x, y, z, rot, sx: s, sy, sz: s, variant: 0, color };
}

/** species of the census (see dress.ts): plane, flowering, locust, ginkgo, oak, other, conifer */
const STREET_SPECIES = [0, 2, 3, 0, 2, 5, 4];

/** tall buildings about mean pavement and planters rather than lawns */
function heights(chunk: CityChunk) {
  const CELLS = 8, size = 400 / CELLS, tall = new Float32Array(CELLS * CELLS), n = new Float32Array(CELLS * CELLS);
  for (const b of chunk.buildings) {
    const i = Math.min(CELLS - 1, Math.max(0, Math.floor((b.x - chunk.x + 200) / size))), j = Math.min(CELLS - 1, Math.max(0, Math.floor((b.z - chunk.z + 200) / size)));
    tall[j * CELLS + i] += b.h;
    n[j * CELLS + i]++;
  }
  return (x: number, z: number) => {
    const i = Math.min(CELLS - 1, Math.max(0, Math.floor((x - chunk.x + 200) / size))), j = Math.min(CELLS - 1, Math.max(0, Math.floor((z - chunk.z + 200) / size)));
    let sum = 0, count = 0;
    for (let a = -1; a <= 1; a++) {
      for (let c = -1; c <= 1; c++) {
        const u = i + a, v = j + c;
        if (u >= 0 && v >= 0 && u < CELLS && v < CELLS) { sum += tall[v * CELLS + u]; count += n[v * CELLS + u]; }
      }
    }
    return count ? sum / count : 0;
  };
}

/** a young or grown tree of a species, `k` times the census's size */
function tree(x: number, z: number, species: number, trunk: number, r: () => number, k = 1, y = 0): Prop {
  const p = treeProp(x, y, z, trunk, species, r);
  p.sx *= k; p.sy *= k; p.sz *= k;
  return p;
}

// ---------------------------------------------------------------- along the streets

function streetsides(chunk: CityChunk, ground: Raster, tall: (x: number, z: number) => number, out: Planting, r: () => number) {
  // the census's own trunks, so that no tree is planted into another
  const trunks = new Map<number, P[]>();
  const key = (x: number, z: number) => (Math.floor(x / 8) + 4096) * 8192 + Math.floor(z / 8) + 4096;
  const hold = (x: number, z: number) => (trunks.get(key(x, z)) ?? trunks.set(key(x, z), []).get(key(x, z))!).push([x, z]);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of data.chunk(chunk.i + i, chunk.j + j)?.trees ?? []) hold(t.x, t.z);
  const clear = (x: number, z: number, d: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of trunks.get(key(x + i * 8, z + j * 8)) ?? []) if (Math.hypot(a - x, b - z) < d) return false;
    return true;
  };

  /** planted ground about the foot of a trunk, along the kerb */
  const about = (x: number, z: number, dx: number, dz: number) => {
    const roll = r();
    const along = Math.atan2(dx, dz) + Math.PI / 2;
    for (const s of [-1, 1]) {
      const bx = x + dx * 1.45 * s, bz = z + dz * 1.45 * s;
      const g = groundAt(ground, bx, bz);
      if (g === Ground.Built || g === Ground.Road || g === Ground.Off) continue;
      if (roll < 0.3) out.props.push(plantProp(r() < 0.55 ? 'bed' : 'bedwild', bx, 0, bz, along, 0.75 + r() * 0.15, pick(GREENS, r)));
      else if (roll < 0.55 && r() < 0.8) out.props.push(plantProp('shrub', bx, 0, bz, r() * 6, 0.45 + r() * 0.3, pick(r() < 0.3 ? EVERGREENS : GREENS, r)));
    }
  };

  for (const s of chunk.streets) {
    if (s.kind !== Kind.Street || s.width < 6 || s.points.length < 2) continue;
    const mid = s.points[s.points.length >> 1];
    if (inPark(mid[0], mid[1])) continue;
    const [from, to] = crossing(s);
    let total = 0;
    for (let i = 1; i < s.points.length; i++) total += Math.hypot(s.points[i][0] - s.points[i - 1][0], s.points[i][1] - s.points[i - 1][1]);
    // one kind of tree to a street, as they were planted
    const species = STREET_SPECIES[(s.name * 7 + 3) % STREET_SPECIES.length];
    const often = s.width < 11 ? 0.85 : s.width < 16 ? 0.7 : 0.55;
    const surveyed = ((s.marks ?? 0) & Marks.Surveyed) !== 0;
    let done = 0;
    for (let i = 1; i < s.points.length; i++) {
      const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
      for (const side of [-1, 1]) {
        for (let u = 4 + (side > 0 ? 4 : 0); u < total; u += 7.8) {
          if (u < done || u >= done + L || u < from + 4.5 || u > total - to - 4.5) continue;
          // (the lamps stand every 32 m from 16 m on)
          if (Math.abs((u % 32) - 16) < 2.2) continue;
          const v = side * (s.width / 2 + 1.15) + (s.shift ?? 0);
          const x = ax + dx * (u - done) + nx * v, z = az + dz * (u - done) + nz * v;
          if (r() > often || inSquare(x, z)) continue;
          const here = groundAt(ground, x, z);
          if (here === Ground.Built || here === Ground.Off || groundAt(ground, x + nx * side, z + nz * side) === Ground.Built || (surveyed && here === Ground.Road) || !clear(x, z, 5.5)) continue;
          const crowded = tall(x, z) > 60;
          if (crowded && r() < 0.35) continue;
          out.props.push(tree(x, z, species, 6 + r() * 16, r, crowded ? 0.82 : 0.95));
          hold(x, z);
          about(x, z, dx, dz);
        }
      }
      done += L;
    }
  }
  // the census's own trees get their beds too
  for (const t of chunk.trees) {
    if (inPark(t.x, t.z) || r() > 0.6) continue;
    const beside = (dx: number, dz: number) => groundAt(ground, t.x + dx * 2.4, t.z + dz * 2.4) === Ground.Road;
    if (beside(1, 0) || beside(-1, 0)) about(t.x, t.z, 0, 1);
    else if (beside(0, 1) || beside(0, -1)) about(t.x, t.z, 1, 0);
  }
}

// ---------------------------------------------------------------- at the house fronts

function fronts(chunk: CityChunk, ground: Raster, tall: (x: number, z: number) => number, out: Planting, r: () => number) {
  const soft = (x: number, z: number) => { const g = groundAt(ground, x, z); return g !== Ground.Built && g !== Ground.Off && g !== Ground.Road; };
  for (const b of chunk.buildings) {
    if (b.h < 6 || b.h > 45 || b.x0 > b.x1 || inSquare(b.x, b.z)) continue;
    const homely = b.style === Style.Walkup || b.style === Style.Prewar || b.style === Style.LowBlock;
    const ring = outline(b);
    for (let k = 0; k < ring.length; k++) {
      const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 4) continue;
      const f = facing(b, k, ax, az, bx, bz);
      if (!f.road) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx, rot = Math.atan2(nx, nz);
      const at = (u: number, off: number): P => [ax + tx * u + nx * off, az + tz * u + nz * off];
      if (f.front === 'home') {
        if (!homely) continue;
        if (b.h < 30 && r() < 0.16) {
          const [x, z] = at(1.6 + r() * Math.max(0, L - 3.2), 0.02);
          out.props.push(plantProp('ivywall', x, 0, z, rot, 0.85 + r() * 0.3, pick(GREENS, r), 0.8 + r() * 0.9));
        }
        if (f.walk < 2.4) continue;
        const roll = r(), color = pick(roll < 0.2 ? EVERGREENS : GREENS, r);
        // (the middle is left for the steps and the door)
        for (let u = 1.1; u < L - 1; u += 2.05) {
          if (Math.abs(u - L / 2) < 2.2) continue;
          const [x, z] = at(u, 0.62);
          if (!soft(x, z)) continue;
          if (roll < 0.34) out.props.push(plantProp('hedge', x, 0, z, rot, 1, color, 0.8 + (roll % 0.1) * 3));
          else if (roll < 0.68 && r() < 0.6) out.props.push(plantProp(r() < 0.2 ? 'yew' : 'shrub', x, 0, z, r() * 6, 0.55 + r() * 0.35, color));
        }

      }
    }
  }
}

// ---------------------------------------------------------------- yards, courts and forecourts

/** points on a jittered grid over a region, each well inside it */
function spread(ground: Raster, region: Region & { has(n: number): boolean }, gap: number, margin: number, r: () => number, visit: (x: number, z: number) => void) {
  const mine = 1 << Ground.Open;
  for (let z = region.z0 + gap * 0.5; z < region.z1 + gap * 0.5; z += gap) {
    for (let x = region.x0 + gap * 0.5; x < region.x1 + gap * 0.5; x += gap) {
      const px = x + (r() - 0.5) * gap * 0.7, pz = z + (r() - 0.5) * gap * 0.7;
      const i = Math.floor((px - ground.x0) / CELL), j = Math.floor((pz - ground.z0) / CELL);
      if (i < 0 || j < 0 || i >= SIDE || j >= SIDE || !region.has(j * SIDE + i)) continue;
      if (margin && !fits(ground, px, pz, margin, mine | (1 << Ground.Walk) | (1 << Ground.Path) | (1 << Ground.Park))) continue;
      visit(px, pz);
    }
  }
}

/** the cells of a region that lie against a wall */
function* alongWalls(ground: Raster, region: Region): Generator<P> {
  for (const n of region.cells) {
    const i = n % SIDE, j = (n / SIDE) | 0;
    const wall = (i && ground.cells[n - 1] === Ground.Built) || (i < SIDE - 1 && ground.cells[n + 1] === Ground.Built) || (j && ground.cells[n - SIDE] === Ground.Built) || (j < SIDE - 1 && ground.cells[n + SIDE] === Ground.Built);
    if (wall) yield [ground.x0 + (i + 0.5) * CELL, ground.z0 + (j + 0.5) * CELL];
  }
}

function yards(chunk: CityChunk, ground: Raster, tall: (x: number, z: number) => number, out: Planting) {
  const owner = new Int32Array(SIDE * SIDE);
  let id = 0;
  for (const found of regions(ground, Ground.Open)) {
    const mine = ++id;
    for (const n of found.cells) owner[n] = mine;
    const region = { ...found, has: (n: number) => owner[n] === mine };
    const r = rng(((chunk.i * 73856093) ^ (chunk.j * 19349663) ^ (region.cells[0] * 83492791)) >>> 0);
    const cx = (region.x0 + region.x1) / 2, cz = (region.z0 + region.z1) / 2;
    const paved = tall(cx, cz) > 55;
    if (region.area < 24) {
      spread(ground, region, 2.4, 0, r, (x, z) => { if (r() < 0.6) out.props.push(plantProp('shrub', x, 0, z, r() * 6, 0.6 + r() * 0.4, pick(GREENS, r))); });
      continue;
    }
    if (paved) {
      // a forecourt: stone, with tubs, a few trees in the middle and seats
      spread(ground, region, 7.5, 1.6, r, (x, z) => {
        const roll = r();
        if (roll < 0.32) out.props.push(tree(x, z, pick(STREET_SPECIES, r), 8 + r() * 10, r, 0.85));
        else if (roll < 0.6) out.props.push(plantProp('planterbox', x, 0, z, r() < 0.5 ? 0 : Math.PI / 2, 1, pick(GREENS, r)));
        else if (roll < 0.72) out.props.push({ kind: 'bench', x, y: 0, z, rot: r() < 0.5 ? 0 : Math.PI / 2, sx: 1, sy: 1, sz: 1, variant: 0 });
      });
      for (const [x, z] of alongWalls(ground, region)) if (r() < 0.14) out.props.push(plantProp('yew', x, 0, z, r() * 6, 0.6 + r() * 0.3, pick(EVERGREENS, r)));
      continue;
    }
    if (region.area >= 40) for (const rect of rectangles(ground, region.cells)) out.lawns.push(rect);
    const use = r();
    if (region.area >= 160 && region.area < 900 && use < 0.2) {
      // a community garden: raised beds in rows, canes, a shade tree
      let row = 0;
      for (let z = region.z0 + 1.6; z < region.z1 - 1; z += 2.1, row++) {
        for (let x = region.x0 + 1.8; x < region.x1 - 1.2; x += 3.1) {
          if (!fits(ground, x, z, 1.4, 1 << Ground.Open) || r() < 0.12) continue;
          if (row % 5 === 4) out.props.push(tree(x, z, 3, 6, r, 0.6));
          else out.props.push(plantProp(r() < 0.8 ? 'vegbed' : 'bedwild', x, 0, z, 0, r() < 0.8 ? 1 : 1.3, pick(GREENS, r)));
        }
      }
      for (const [x, z] of alongWalls(ground, region)) if (r() < 0.25) out.props.push(plantProp('shrub', x, 0, z, r() * 6, 0.6 + r() * 0.5, pick(GREENS, r)));
      if (region.area > 300) out.spots.push({ x: cx, y: 0, z: cz, yaw: r() * 6, act: 'talk' }, { x: cx + 1, y: 0, z: cz, yaw: r() * 6 + 3, act: 'talk' });
      continue;
    }
    // a yard or a court: trees with room about them, shrubs along the walls, a bed here and there
    spread(ground, region, region.area > 1500 ? 9 : 6.5, 1.7, r, (x, z) => {
      const roll = r();
      if (roll < 0.72) out.props.push(tree(x, z, pick([0, 2, 4, 5, 6, 0], r), 6 + r() * 22, r, 0.78 + r() * 0.25));
      else if (roll < 0.84) out.props.push(plantProp(r() < 0.5 ? 'bed' : 'bedwild', x, 0, z, r() * 6, 1.1 + r() * 0.5, pick(GREENS, r)));
      else if (roll < 0.9 && region.area > 300) out.props.push({ kind: 'bench', x, y: 0, z, rot: r() * 6, sx: 1, sy: 1, sz: 1, variant: 0 });
    });
    spread(ground, region, 4.6, 0, r, (x, z) => {
      if (r() < 0.14) out.props.push(plantProp('shrub', x, 0, z, r() * 6, 0.5 + r() * 0.7, pick(r() < 0.25 ? EVERGREENS : GREENS, r)));
    });
    for (const [x, z] of alongWalls(ground, region)) {
      const roll = r();
      if (roll < 0.09) out.props.push(plantProp('shrub', x, 0, z, r() * 6, 0.6 + r() * 0.6, pick(GREENS, r)));
      else if (roll < 0.11) out.props.push(plantProp('yew', x, 0, z, r() * 6, 0.8 + r() * 0.5, pick(EVERGREENS, r)));
    }
    if (region.area > 900 && r() < 0.6) out.spots.push({ x: cx, y: 0, z: cz, yaw: r() * 6, act: 'watch' });
  }
}

// ---------------------------------------------------------------- medians and roofs

function medians(chunk: CityChunk, out: Planting, r: () => number) {
  for (const patch of chunk.patches) {
    if (patch.kind !== Paving.Median) continue;
    const [ring, ...holes] = patch.rings;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (x1 - x0 > 500 || z1 - z0 > 500) continue;
    // row by row, only where the row crosses the median
    const rings = [ring, ...holes];
    const spans = (z: number) => {
      const cuts: number[] = [];
      for (const q of rings) {
        for (let i = 0, k = q.length - 1; i < q.length; k = i++) {
          const [ax, az] = q[i], [bx, bz] = q[k];
          if ((az > z) !== (bz > z)) cuts.push(ax + ((bx - ax) * (z - az)) / (bz - az));
        }
      }
      return cuts.sort((u, v) => u - v);
    };
    const within = (cuts: number[], x: number) => { let n = 0; while (n < cuts.length && cuts[n] < x) n++; return (n & 1) === 1; };
    for (let z = z0 + 0.8; z < z1; z += 1.5) {
      const row = spans(z), over = spans(z - 0.6), under = spans(z + 0.6);
      for (let c = 0; c + 1 < row.length; c += 2) {
        for (let x = row[c] + 0.6; x < row[c + 1] - 0.55; x += 1.5) {
          const px = x + r() * 0.3, pz = z;
          if (!within(over, px) || !within(under, px) || inSquare(px, pz)) continue;
          const roll = r();
          if (roll < 0.035 && within(spans(pz - 1.5), px) && within(spans(pz + 1.5), px) && px - row[c] > 1.5 && row[c + 1] - px > 1.5) out.props.push(tree(px, pz, pick([1, 3, 0], r), 6 + r() * 8, r, 0.75, 0.14));
          else if (roll < 0.3) out.props.push(plantProp('shrub', px, 0.14, pz, r() * 6, 0.5 + r() * 0.35, pick(GREENS, r)));
          else if (roll < 0.44) out.props.push(plantProp(r() < 0.5 ? 'bed' : 'bedwild', px, 0.14, pz, r() * 6, 0.7, pick(GREENS, r)));
        }
      }
    }
  }
}

function roofs(chunk: CityChunk, out: Planting) {
  for (const b of chunk.buildings) {
    if (b.h < 7 || b.h > 75 || b.x0 > b.x1 || inSquare(b.x, b.z)) continue;
    if ((b.x1 - b.x0) * (b.z1 - b.z0) < 110) continue;
    const r = rng((b.seed * 389 + Math.round(b.x * 11) + Math.round(b.z * 17)) >>> 0);
    if (r() > 0.17) continue;
    const style = lookOf(b).style;
    if (style === 8 || style === 11) continue;
    const count = 5 + ((r() * 12) | 0);
    for (let n = 0; n < count; n++) {
      const at = roofSpot(b, 1.3, r);
      if (!at) continue;
      const y = roofAt(b, at[0], at[1]), roll = r();
      if (roll < 0.4) out.props.push(plantProp('planterbox', at[0], y, at[1], ((r() * 4) | 0) * (Math.PI / 2), 0.85, pick(GREENS, r)));
      else if (roll < 0.72) out.props.push(plantProp('shrub', at[0], y, at[1], r() * 6, 0.6 + r() * 0.5, pick(GREENS, r)));
      else if (roll < 0.86) out.props.push(tree(at[0], at[1], pick([3, 6], r), 4, r, 0.42 + r() * 0.12, y));
      else out.props.push(plantProp('vegbed', at[0], y, at[1], ((r() * 2) | 0) * (Math.PI / 2), 0.9, pick(GREENS, r)));
    }
  }
}

// ---------------------------------------------------------------- the small parks

interface ParkFill { props: Prop[]; spots: Spot[]; walks: { line: P[]; width: number }[] }
/** climbing towers and swings on a playground, with grown-ups standing by; returns where they are */
export function playground(ring: P[], r: () => number, height: (x: number, z: number) => number, at: (x: number, z: number) => { props: Prop[]; spots: Spot[] }): P[] {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const edge = inland(ring, x0, x1, z0, z1);
  const want = Math.min(8, 1 + Math.floor(((x1 - x0) * (z1 - z0)) / 420));
  const placed: P[] = [];
  for (let t = 0; t < want * 14 && placed.length < want; t++) {
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
    if (edge(x, z) < 3 || placed.some(([u, v]) => Math.hypot(u - x, v - z) < 7)) continue;
    const kind = placed.length % 2 ? 'swings' : 'playset', y = height(x, z);
    placed.push([x, z]);
    at(x, z).props.push({ kind, x, y, z, rot: r() * 6.283, sx: 1, sy: 1, sz: 1, variant: 0 });
    for (let k = 0, n = (r() * 3) | 0; k < n; k++) {
      const u = r() * 6.283, sx = x + Math.sin(u) * 3.6, sz = z + Math.cos(u) * 3.6;
      if (edge(sx, sz) > 0.4) at(sx, sz).spots.push({ x: sx, y: height(sx, sz), z: sz, yaw: u + Math.PI, act: 'watch' });
    }
  }
  return placed;
}

/** what one park puts into each chunk it lies in */
const parkDone = new Map<number, Map<string, ParkFill>>();
let parkIndex: Map<string, number[]> | null = null;

const chunkKey = (x: number, z: number) => `${Math.floor(x / 400)},${Math.floor(z / 400)}`;

/** which parks reach into which chunk */
function parksIn(key: string): number[] {
  if (!parkIndex) {
    parkIndex = new Map();
    data.index.parks.forEach((park, n) => {
      if (park.name === 'Central Park') return;
      const seen = new Set<string>();
      for (const ring of park.rings) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
        for (let i = Math.floor(x0 / 400); i <= Math.floor(x1 / 400); i++) for (let j = Math.floor(z0 / 400); j <= Math.floor(z1 / 400); j++) seen.add(`${i},${j}`);
      }
      for (const k of seen) (parkIndex!.get(k) ?? parkIndex!.set(k, []).get(k)!).push(n);
    });
  }
  return parkIndex.get(key) ?? [];
}

/** how far each point of a ring's inside lies from its edge, on a grid: nought outside */
function inland(ring: P[], x0: number, x1: number, z0: number, z1: number) {
  const step = 1.5, w = Math.ceil((x1 - x0) / step) + 2, h = Math.ceil((z1 - z0) / step) + 2;
  const d = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const z = z0 + j * step, cuts: number[] = [];
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[k];
      if ((az > z) !== (bz > z)) cuts.push(ax + ((bx - ax) * (z - az)) / (bz - az));
    }
    cuts.sort((a, b) => a - b);
    for (let c = 0; c + 1 < cuts.length; c += 2) {
      for (let i = Math.max(1, Math.ceil((cuts[c] - x0) / step)); i <= Math.min(w - 2, Math.floor((cuts[c + 1] - x0) / step)); i++) d[j * w + i] = 1e6;
    }
  }
  // (two sweeps give the distance to the nearest point outside)
  for (const way of [1, -1]) {
    for (let j = way > 0 ? 1 : h - 2; j > 0 && j < h - 1; j += way) {
      for (let i = way > 0 ? 1 : w - 2; i > 0 && i < w - 1; i += way) {
        const n = j * w + i;
        if (d[n]) d[n] = Math.min(d[n], d[n - way] + step, d[n - way * w] + step, d[n - way * w - way] + step * 1.41, d[n - way * w + way] + step * 1.41);
      }
    }
  }
  return (x: number, z: number) => {
    const i = Math.round((x - x0) / step), j = Math.round((z - z0) / step);
    return i < 0 || j < 0 || i >= w || j >= h ? 0 : d[j * w + i];
  };
}

/** one park but the great one: walks, trees, bushes and seats */
function parkPlan(n: number): Map<string, ParkFill> {
  let out = parkDone.get(n);
  if (out) return out;
  parkDone.set(n, (out = new Map()));
  const at = (x: number, z: number) => (out!.get(chunkKey(x, z)) ?? out!.set(chunkKey(x, z), { props: [], spots: [], walks: [] }).get(chunkKey(x, z))!);
  const park = data.index.parks[n];
  const hard = /Plaza|Playground|Courts|Institutions|Waterfront/.test(park.kind);
  const toys: P[] = /Playground/.test(park.kind) ? park.rings.flatMap((ring, m) => playground(ring, rng(3571 + n * 17 + m), () => 0, at)) : [];
  park.rings.forEach((ring, m) => {
      const r = rng(7919 + n * 131 + m);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, area = 0, mx = 0, mz = 0;
      for (let i = 0; i < ring.length; i++) {
        const [x, z] = ring[i], [u, v] = ring[(i + 1) % ring.length];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        area += x * v - u * z; mx += x / ring.length; mz += z / ring.length;
      }
      area = Math.abs(area / 2);
      if (x1 - x0 > 3000 || z1 - z0 > 3000) return;
      const edge = inland(ring, x0, x1, z0, z1);
      // walks: round inside the railings, and across from corner to corner through the middle
      const walks: P[][] = [];
      if (!hard && area > 1800 && inRing(mx, mz, ring)) {
        const inset = (p: P, k: number): P => [mx + (p[0] - mx) * k, mz + (p[1] - mz) * k];
        const round = ring.map((p) => inset(p, 0.82));
        walks.push([...round, round[0]]);
        const corners = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map((c) => ring.reduce((a, b) => (Math.hypot(b[0] - c[0], b[1] - c[1]) < Math.hypot(a[0] - c[0], a[1] - c[1]) ? b : a)));
        for (const c of corners) walks.push([c, [mx, mz]]);
        if (area > 5000) {
          const circle = Math.min(14, Math.sqrt(area) * 0.11);
          walks.push(Array.from({ length: 17 }, (_, i): P => [mx + Math.cos((i / 16) * 6.283) * circle, mz + Math.sin((i / 16) * 6.283) * circle]));
          at(mx, mz).props.push({ kind: 'fountain', x: mx, y: 0, z: mz, rot: 0, sx: 1.2, sy: 1, sz: 1.2, variant: 0 });
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * 6.283 + 0.3, x = mx + Math.cos(a) * (circle + 2), z = mz + Math.sin(a) * (circle + 2);
            at(x, z).props.push({ kind: 'bench', x, y: 0, z, rot: Math.atan2(-Math.cos(a), -Math.sin(a)), sx: 1, sy: 1, sz: 1, variant: 0 });
            if (r() < 0.5) at(x, z).spots.push({ x, y: 0, z, yaw: Math.atan2(-Math.cos(a), -Math.sin(a)), act: r() < 0.1 ? 'guitar' : 'sit' });
          }
        }
        for (const line of walks) {
          at(line[0][0], line[0][1]).walks.push({ line, width: area > 5000 ? 3.6 : 2.4 });
          // lamps and seats beside them
          let carried = 6;
          for (let i = 1; i < line.length; i++) {
            const [ax, az] = line[i - 1], [bx, bz] = line[i], L = Math.hypot(bx - ax, bz - az) || 1;
            const tx = (bx - ax) / L, tz = (bz - az) / L;
            for (let u = carried; u < L; u += 17) {
              const x = ax + tx * u - tz * 2.6, z = az + tz * u + tx * 2.6;
              if (!inRing(x, z, ring)) continue;
              const yaw = Math.atan2(tz, -tx);
              if (r() < 0.5) at(x, z).props.push({ kind: 'lamp', x, y: 0, z, rot: yaw, sx: 0.7, sy: 0.62, sz: 0.7, variant: 0 });
              else at(x, z).props.push({ kind: 'bench', x, y: 0, z, rot: yaw, sx: 1, sy: 1, sz: 1, variant: 0 });
            }
            carried = (((carried - L) % 17) + 17) % 17;
          }
        }
      }
      const onWalk = (x: number, z: number) => walks.some((line) => line.some((b, i) => {
        if (!i) return false;
        const a = line[i - 1], ex = b[0] - a[0], ez = b[1] - a[1];
        const t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
        return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t) < 3.4;
      })) || (area > 5000 && !hard && Math.hypot(x - mx, z - mz) < Math.min(14, Math.sqrt(area) * 0.11) + 3);
      // trees: thick by the railings, leaving lawns open in the middle
      const gap = hard ? 11 : 6.4;
      for (let z = z0 + 2; z < z1; z += gap) {
        for (let x = x0 + 2; x < x1; x += gap) {
          const px = x + (r() - 0.5) * gap * 0.8, pz = z + (r() - 0.5) * gap * 0.8;
          const d = edge(px, pz);
          if (d < 1.6 || onWalk(px, pz) || inSquare(px, pz) || toys.some(([u, v]) => Math.hypot(u - px, v - pz) < 4.5)) continue;
          const roll = r();
          if (hard) {
            if (roll < 0.4) at(px, pz).props.push(tree(px, pz, pick(STREET_SPECIES, r), 8 + r() * 14, r, 0.85));
            else if (roll < 0.6) at(px, pz).props.push(plantProp('planterbox', px, 0, pz, r() < 0.5 ? 0 : Math.PI / 2, 1, pick(GREENS, r)));
          } else if (roll < (d < 14 ? 0.8 : 0.3)) at(px, pz).props.push(tree(px, pz, pick([0, 0, 4, 3, 5, 6, 2], r), 10 + r() * 26, r, 0.9 + r() * 0.3));
        }
      }
      if (hard) return;
      for (let z = z0 + 1; z < z1; z += 3.6) {
        for (let x = x0 + 1; x < x1; x += 3.6) {
          const px = x + (r() - 0.5) * 3, pz = z + (r() - 0.5) * 3;
          const d = edge(px, pz), roll = r();
          if (d < 0.9 || onWalk(px, pz)) continue;
          if (d < 4 && roll < 0.62) at(px, pz).props.push(plantProp(r() < 0.12 ? 'yew' : 'shrub', px, 0, pz, r() * 6, 0.7 + r() * 0.7, pick(r() < 0.3 ? EVERGREENS : GREENS, r)));
          else if (roll < 0.07) at(px, pz).props.push(plantProp(r() < 0.4 ? 'bed' : 'bedwild', px, 0, pz, r() * 6, 1.2 + r() * 0.6, pick(GREENS, r)));
          else if (roll < 0.1) at(px, pz).props.push(plantProp('shrub', px, 0, pz, r() * 6, 0.8 + r() * 0.8, pick(GREENS, r)));
          else if (roll > 0.992) {
            const turn = r() * 6.28;
            for (let k = 0, size = 2 + ((r() * 2) | 0); k < size; k++) {
              const u = turn + (k / size) * 6.28;
              at(px, pz).spots.push({ x: px + Math.sin(u) * 0.9, y: 0, z: pz + Math.cos(u) * 0.9, yaw: u + Math.PI, act: 'talk' });
            }
          }
        }
      }
  });
  return out;
}

/** everything that grows in one chunk, beyond the surveyed trees */
export function plantChunk(chunk: CityChunk): Planting {
  const ground = raster(chunk, inSquare);
  const tall = heights(chunk);
  const r = rng(((chunk.i * 92821) ^ (chunk.j * 68917) ^ 0x5eed) >>> 0);
  const out: Planting = { props: [], spots: [], lawns: [], walks: [], ground };
  streetsides(chunk, ground, tall, out, r);
  fronts(chunk, ground, tall, out, r);
  yards(chunk, ground, tall, out);
  medians(chunk, out, r);
  roofs(chunk, out);
  const key = `${chunk.i},${chunk.j}`;
  for (const n of parksIn(key)) {
    const part = parkPlan(n).get(key);
    if (!part) continue;
    out.props.push(...part.props);
    out.spots.push(...part.spots);
    out.walks.push(...part.walks);
  }
  return out;
}
