// What fills a street and a roof close up: lamps, parked cars, hydrants, bins,
// trees where the city planted them, water tanks and plant. Deterministic per
// chunk, so the same corner always looks the same.
import { rng } from '../../core/math';
import { inPark, type Prop, type PropKind, type Spot } from '../layout';
import { outline, type Quads } from './buildings';
import { inRing, onRoadway, type Block, type CityChunk, type P } from './data';
import { Flag, Kind, Style } from './format';
import { crossing } from './ground';
import { Marks, Paving } from './roadbed';

export interface Dressing { props: Prop[]; spots: Spot[] }

const CARS = ['#a8242c', '#2b4a7a', '#d8d8d4', '#23232b', '#6a7a80', '#2f5a44', '#b8a070', '#7a2a44', '#8a8c94', '#1c5a6a'];
const LEAVES = ['#2c5a3c', '#3f6a34', '#4a5a2c', '#2a5c4c', '#557a2e', '#35683a'];
/** by species group: plane, flowering, locust, ginkgo, oak, other, conifer */
const CROWNS: (string | null)[] = [null, '#c8708c', '#6c8c30', '#a89a28', '#4a6a2c', null, '#1c4434'];

export function treeProp(x: number, y: number, z: number, trunk: number, species: number, r: () => number): Prop {
  const k = 0.62 + Math.min(trunk, 36) / 44 + r() * 0.12;
  const spread = species === 6 ? 0.6 : species === 0 ? 1.12 : 0.95;
  return { kind: 'tree', x, y, z, rot: r() * 6.28, sx: k * spread, sy: k * (species === 6 ? 1.25 : 1), sz: k * spread, variant: species === 6 || species === 3 ? 2 : species === 1 ? 1 : (r() * 3) | 0, color: CROWNS[species] ?? LEAVES[(r() * LEAVES.length) | 0] };
}

const prop = (kind: PropKind, x: number, y: number, z: number, rot = 0, extra: Partial<Prop> = {}): Prop => ({ kind, x, y, z, rot, sx: 1, sy: 1, sz: 1, variant: 0, ...extra });

/** a point inside the footprint at least `margin` from its walls */
export function roofSpot(b: Block, margin: number, r: () => number): P | null {
  const ring = b.ring;
  for (let t = 0; t < 10; t++) {
    const x = b.x0 + r() * (b.x1 - b.x0), z = b.z0 + r() * (b.z1 - b.z0);
    if (!inRing(x, z, ring)) continue;
    let near = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[j], [bx, bz] = ring[i], ex = bx - ax, ez = bz - az;
      const k = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      near = Math.min(near, Math.hypot(x - ax - ex * k, z - az - ez * k));
    }
    if (near >= margin) return [x, z];
  }
  return null;
}

/** the longest wall sets the grain of a roof */
function grain(b: Block): number {
  const ring = outline(b);
  let best = 0, yaw = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L > best) { best = L; yaw = Math.atan2(bz - az, -(bx - ax)); }
  }
  return yaw;
}

export function rooftop(b: Block, out: Prop[]) {
  if (b.h < 8) return;
  const r = rng(b.seed * 7919 + Math.round(b.x) + 31 * Math.round(b.z));
  const yaw = grain(b);
  const size = (b.x1 - b.x0) * (b.z1 - b.z0);
  const put = (kind: PropKind, margin: number, extra: Partial<Prop> = {}) => {
    const p = roofSpot(b, margin, r);
    if (p) out.push(prop(kind, p[0], b.h, p[1], yaw, extra));
  };
  const old = b.style === Style.Walkup || b.style === Style.Prewar || b.style === Style.CastIron;
  if (old && b.h > 16 && b.h < 140 && r() < 0.34 && size > 160) put('water', 2.6);
  if (r() < 0.6 && size > 80) put('bulkhead', 2.4);
  for (let i = 0, n = Math.min(5, Math.floor(size / 260) + (r() < 0.5 ? 1 : 0)); i < n; i++) put('ac', 1.6);
  if (r() < 0.3) put('vent', 2);
  if (b.style === Style.Walkup && r() < 0.5) put('chimney', 1.2);
  if (r() < 0.08 && size > 200) put('skylight', 2);
  if (b.h > 110 && r() < 0.35) put('antenna', 2);
  if (size > 500 && r() < 0.2) put('duct', 3);
}

export function dressChunk(chunk: CityChunk, inSquare: (x: number, z: number) => boolean): Dressing {
  const r = rng(chunk.i * 6151 + chunk.j * 389 + 5);
  const props: Prop[] = [], spots: Spot[] = [];
  for (const b of chunk.buildings) rooftop(b, props);
  for (const t of chunk.trees) {
    // (the big park's trees come from its own survey)
    if (!inPark(t.x, t.z)) props.push(treeProp(t.x, 0, t.z, t.trunk, t.species, r));
  }
  for (const s of chunk.streets) {
    if (s.kind !== Kind.Street || s.points.length < 2) continue;
    const mid = s.points[s.points.length >> 1];
    if (inPark(mid[0], mid[1])) continue;
    const [from, to] = crossing(s);
    let total = 0;
    for (let i = 1; i < s.points.length; i++) total += Math.hypot(s.points[i][0] - s.points[i - 1][0], s.points[i][1] - s.points[i - 1][1]);
    const half = s.width / 2;
    let done = 0;
    for (let i = 1; i < s.points.length; i++) {
      const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
      /** a point `u` down the block and `v` across it, if that is on this piece */
      const off = s.shift ?? 0;
      const at = (u: number, v: number): P | null => (u < done || u >= done + L ? null : [ax + dx * (u - done) + nx * (v + off), az + dz * (u - done) + nz * (v + off)]);
      // (where the street was surveyed, cars stand only on its asphalt and fittings only off it)
      const surveyed = ((s.marks ?? 0) & Marks.Surveyed) !== 0;
      const carFits = (p: P) => !surveyed || (onRoadway(p[0] + dx * 2.2, p[1] + dz * 2.2) && onRoadway(p[0] - dx * 2.2, p[1] - dz * 2.2));
      const footway = (p: P) => !surveyed || !onRoadway(p[0], p[1]);
      const clear = (u: number) => u > from + 6 && u < total - to - 6;
      for (const side of [-1, 1]) {
        const facing = Math.atan2(-nx * side, -nz * side);
        // lamps, where the road's paint expects their light
        for (let u = 16; u < total; u += 32) {
          const p = at(u, side * (half + 0.7));
          if (p && u > from && u < total - to && !inSquare(p[0], p[1]) && footway(p)) props.push(prop('lamp', p[0], 0, p[1], facing));
        }
        if (s.park > (side < 0 ? 0 : 1) && !((s.marks ?? 0) & Marks.Closed)) {
          for (let u = from + 9; u < total - to - 9; u += 6.8) {
            const taken = r() < 0.55, taxi = r() < 0.22, van = r() < 0.16, color = CARS[(r() * CARS.length) | 0];
            const p = at(u, side * (half - 1.15));
            const big = van && !taxi;
            // nose along the kerb, the way the traffic beside it runs
            // (keeping right: with the points on one side, against them on the other)
            const way = s.flags & Flag.With ? 1 : s.flags & Flag.Against ? -1 : side;
            if (p && taken && !inSquare(p[0], p[1]) && carFits(p)) props.push(prop(big ? 'van' : 'car', p[0], 0, p[1], Math.atan2(dx * way, dz * way), { color: taxi ? '#d8a010' : color, variant: taxi ? 1 : !big && color.charCodeAt(1) % 3 === 0 ? 2 : 0 }));
          }
        }
        for (const [kind, chance, v] of [['hydrant', 0.3, 0.8], ['trash', 0.55, 1.5], ['mailbox', 0.16, 1.3], ['newsbox', 0.2, 1.2], ['bags', 0.18, 2.4], ['meter', 0.5, 0.6], ['bikerack', 0.14, 1.5], ['phone', 0.05, 1.6], ['cart', 0.08, 2], ['busstop', 0.07, 1.8], ['bench', 0.14, 2.6], ['subway', 0.035, 2.4]] as [PropKind, number, number][]) {
          const here = r() < chance, u = r() * total;
          const p = at(u, side * (half + v));
          if (!here || !p || !clear(u) || inSquare(p[0], p[1]) || !footway(p)) continue;
          const yaw = kind === 'trash' || kind === 'bags' ? r() * 6 : kind === 'cart' || kind === 'bikerack' || kind === 'busstop' || kind === 'subway' ? Math.atan2(-nx * side, -nz * side) : facing;
          props.push(prop(kind, p[0], 0, p[1], yaw, kind === 'hydrant' ? { color: '#8a2a28' } : kind === 'cart' ? { color: ['#8a2a38', '#9a6a14', '#146a60'][(r() * 3) | 0] } : {}));
          if (kind === 'bench' && r() < 0.7) spots.push({ x: p[0], y: 0, z: p[1], yaw: facing, act: 'sit' });
          if (kind === 'cart') spots.push({ x: p[0] + nx * side * 1.1, y: 0, z: p[1] + nz * side * 1.1, yaw: facing, act: 'vendor' }, { x: p[0] + dx * 1.7, y: 0, z: p[1] + dz * 1.7, yaw: Math.atan2(-dx, -dz), act: 'queue' });
          if (kind === 'busstop') spots.push({ x: p[0] + dx * 1.2, y: 0, z: p[1] + dz * 1.2, yaw: facing, act: 'watch' });
        }
      }
      done += L;
    }
  }
  return { props, spots };
}

/** raised kerbs of pale granite, with their gutters, along every surveyed curb in a chunk */
export function kerbs(q: Quads, chunk: CityChunk) {
  const HIGH = 0.14, WIDE = 0.3, GUTTER = 0.45, TOP = '#b9b4ac', FACE = '#6e6a66', DRAIN = '#3d3b42';
  for (const patch of chunk.patches) {
    patch.rings.forEach((ring, n) => {
      const bits = patch.kerbs[n];
      if (!bits.some((b) => b)) return;
      let area = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        area += ax * bz - bx * az;
      }
      // towards the footway: out of the roadbed (into its holes), or into a median
      const flip = (area > 0 ? 1 : -1) * (n ? -1 : 1) * (patch.kind === Paving.Median ? -1 : 1);
      for (let i = 0; i < ring.length; i++) {
        if (!(bits[i >> 3] & (1 << (i & 7)))) continue;
        let [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        const L = Math.hypot(bx - ax, bz - az);
        const ox = ((bz - az) / L) * flip, oz = (-(bx - ax) / L) * flip;
        // (run each edge so that the footway is on its right, for the winding)
        if (ox * -(bz - az) + oz * (bx - ax) < 0) [ax, az, bx, bz] = [bx, bz, ax, az];
        const at = (x: number, z: number, v: number, y: number) => [x + ox * v, y, z + oz * v];
        q.quad(at(ax, az, 0, HIGH), at(bx, bz, 0, HIGH), at(bx, bz, WIDE, HIGH), at(ax, az, WIDE, HIGH), TOP);
        q.quad(at(ax, az, 0, 0), at(bx, bz, 0, 0), at(bx, bz, 0, HIGH), at(ax, az, 0, HIGH), FACE);
        q.quad(at(ax, az, WIDE, HIGH), at(bx, bz, WIDE, HIGH), at(bx, bz, WIDE, 0), at(ax, az, WIDE, 0), FACE);
        q.quad(at(ax, az, -GUTTER, 0.02), at(bx, bz, -GUTTER, 0.02), at(bx, bz, 0, 0.02), at(ax, az, 0, 0.02), DRAIN);
      }
    });
  }
}
