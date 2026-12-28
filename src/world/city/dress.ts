// What fills a street and a roof close up: lamps, parked cars, hydrants, bins,
// trees where the city planted them, water tanks and plant. Deterministic per
// chunk, so the same corner always looks the same.
import { rng } from '../../core/math';
import { inPark, type Prop, type PropKind, type Spot } from '../layout';
import { outline, type Quads, roofAt, tiers } from './buildings';
import { inRing, onRoadway, type Block, type CityChunk, type P } from './data';
import { Flag, Kind, Style } from './format';
import { crossing } from './ground';
import { Marks, Paving } from './roadbed';

export interface Dressing { props: Prop[]; spots: Spot[]; signals: Signal[] }

const CARS = ['#a8242c', '#2b4a7a', '#d8d8d4', '#23232b', '#6a7a80', '#2f5a44', '#b8a070', '#7a2a44', '#8a8c94', '#1c5a6a'];
const LEAVES = ['#5a9a3c', '#6aaa38', '#7ca834', '#4a8c48', '#88b440', '#589440'];
/** by species group: plane, flowering, locust, ginkgo, oak, other, conifer */
const CROWNS: (string | null)[] = [null, '#6aa048', '#86ac40', '#a2b03c', '#628c38', null, '#2c6448'];

export function treeProp(x: number, y: number, z: number, trunk: number, species: number, r: () => number): Prop {
  const k = 0.62 + Math.min(trunk, 36) / 44 + r() * 0.12;
  const spread = species === 6 ? 0.6 : species === 0 ? 1.12 : 0.95;
  return { kind: 'tree', x, y, z, rot: r() * 6.28, sx: k * spread, sy: k * (species === 6 ? 1.25 : 1), sz: k * spread, variant: species === 0 ? 0 : species === 6 || species === 3 ? 2 : species === 1 ? 1 : 1 + ((r() * 2) | 0), color: CROWNS[species] ?? LEAVES[(r() * LEAVES.length) | 0] };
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
    if (!p) return;
    // (on the topmost step of the building, and clear of the penthouse)
    const steps = tiers(b), crown = steps.filter((t) => !t.extra).pop()!;
    if (!inRing(p[0], p[1], crown.ring) || roofAt(b, p[0], p[1]) > b.h) return;
    out.push(prop(kind, p[0], b.h, p[1], yaw, extra));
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
  // here and there somebody has made a garden of their roof: boxes of green, a table, a seat
  if (b.h < 70 && size > 150 && r() < (old ? 0.14 : 0.08)) {
    for (let i = 3 + ((r() * 4) | 0); i > 0; i--) put('planterbox', 1.3, { color: LEAVES[(r() * LEAVES.length) | 0] });
    if (r() < 0.7) put('cafe', 1.8, { color: ['#c83a2a', '#e8b030', '#2a6a9a', '#e8e0d0'][(r() * 4) | 0] });
    if (r() < 0.5) put('bench', 1.6);
  }
}

export interface Signal {
  /** the middle of the junction, and whether it is the avenue's light */
  x: number; z: number; avenue: boolean;
  /** the pole, and which way its local frame is turned */
  px: number; pz: number; yaw: number;
}

/** a pole at the far corner of every approach to a junction, facing who comes */
function signals(chunk: CityChunk, out: Prop[]): Signal[] {
  const list: Signal[] = [];
  for (const s of chunk.streets) {
    if (s.kind !== Kind.Street || s.points.length < 2 || s.width < 6 || (s.marks ?? 0) & Marks.Closed) continue;
    const n = s.points.length, insets = crossing(s);
    for (const [way, end, from, inset] of [[1, s.points[n - 1], s.points[n - 2], insets[1]], [-1, s.points[0], s.points[1], insets[0]]] as [number, P, P, number][]) {
      if (!(s.flags & (Flag.Both | (way > 0 ? Flag.With : Flag.Against))) || inset < 2.5) continue;
      const L = Math.hypot(end[0] - from[0], end[1] - from[1]) || 1, dx = (end[0] - from[0]) / L, dz = (end[1] - from[1]) / L;
      // (across the junction, on the driver's right)
      let aside = s.width / 2 + 0.8 + (s.shift ?? 0) * way;
      const forward = inset + 0.8;
      for (let k = 0; k < 4 && onRoadway(end[0] + dx * forward - dz * aside, end[1] + dz * forward + dx * aside); k++) aside += 1.2;
      const px = end[0] + dx * forward - dz * aside, pz = end[1] + dz * forward + dx * aside;
      if (onRoadway(px, pz) || inPark(px, pz) || list.some((o) => Math.hypot(o.px - px, o.pz - pz) < 3)) continue;
      const yaw = Math.atan2(dz, -dx);
      list.push({ x: end[0], z: end[1], avenue: Math.abs(dz) > Math.abs(dx), px, pz, yaw });
      out.push(prop('signal', px, 0, pz, yaw));
    }
  }
  return list;
}

/** café tables, planters and benches out on the closed plazas */
function plazaFittings(chunk: CityChunk, out: Prop[], spots: Spot[], skip: (x: number, z: number) => boolean, r: () => number) {
  for (const patch of chunk.patches) {
    if (patch.kind !== Paving.Plaza) continue;
    const ring = patch.rings[0];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let x = x0 + 1.6; x < x1 - 1.2; x += 3.8) {
      for (let z = z0 + 1.8; z < z1 - 1.2; z += 4.2) {
        const px = x + (r() - 0.5), pz = z + (r() - 0.5), roll = r();
        if (roll > 0.34 || skip(px, pz) || !inRing(px, pz, ring) || !inRing(px + 1.4, pz, ring) || !inRing(px - 1.4, pz, ring)) continue;
        if (roll < 0.18) {
          out.push(prop('cafe', px, 0, pz, r() * 6, { color: ['#3a7ae0', '#e0485a', '#2ab0a0', '#e8b030'][(r() * 4) | 0] }));
          if (r() < 0.8) spots.push({ x: px + 0.72, y: 0, z: pz, yaw: -Math.PI / 2, act: 'sit' });
          if (r() < 0.5) spots.push({ x: px - 0.72, y: 0, z: pz, yaw: Math.PI / 2, act: 'sit' });
        } else if (roll < 0.26) out.push(prop('planter', px, 0, pz, r() * 6));
        else if (roll < 0.3) out.push(prop('bench', px, 0, pz, ((r() * 4) | 0) * (Math.PI / 2)));
      }
    }
    // posts where the plaza meets the traffic
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 4) continue;
      let nx = -(bz - az) / L, nz = (bx - ax) / L;
      if (inRing((ax + bx) / 2 + nx * 0.2, (az + bz) / 2 + nz * 0.2, ring)) { nx = -nx; nz = -nz; }
      for (let u = 1; u < L - 0.8; u += 2.1) {
        const x = ax + ((bx - ax) * u) / L, z = az + ((bz - az) * u) / L;
        if (!skip(x, z) && onRoadway(x + nx * 1.2, z + nz * 1.2)) out.push(prop('bollard', x - nx * 0.4, 0, z - nz * 0.4));
      }
    }
  }
}

/**
 * The lamp posts down both kerbs of a chunk's streets, where the road's paint
 * expects their light. Apart from the rest of the dressing, so that the lights
 * of the whole city can be set at their heads before any street is dressed.
 */
export function streetLamps(chunk: CityChunk, inSquare: (x: number, z: number) => boolean): Prop[] {
  const out: Prop[] = [];
  for (const s of chunk.streets) {
    if (s.kind !== Kind.Street || s.points.length < 2) continue;
    const mid = s.points[s.points.length >> 1];
    if (inPark(mid[0], mid[1])) continue;
    const [from, to] = crossing(s);
    let total = 0;
    for (let i = 1; i < s.points.length; i++) total += Math.hypot(s.points[i][0] - s.points[i - 1][0], s.points[i][1] - s.points[i - 1][1]);
    const out_ = s.width / 2 + 0.7, shift = s.shift ?? 0, surveyed = ((s.marks ?? 0) & Marks.Surveyed) !== 0;
    let done = 0;
    for (let i = 1; i < s.points.length; i++) {
      const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
      for (const side of [-1, 1]) {
        for (let u = 16; u < total; u += 32) {
          if (u < done || u >= done + L || u <= from || u >= total - to) continue;
          const v = side * out_ + shift, x = ax + dx * (u - done) + nx * v, z = az + dz * (u - done) + nz * v;
          if (!inSquare(x, z) && !(surveyed && onRoadway(x, z))) out.push(prop('lamp', x, 0, z, Math.atan2(-nx * side, -nz * side)));
        }
      }
      done += L;
    }
  }
  return out;
}

export function dressChunk(chunk: CityChunk, inSquare: (x: number, z: number) => boolean): Dressing {
  const steps = dressSteps(chunk, inSquare);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** the same a little at a time, to be spread over several frames of flight */
export function* dressSteps(chunk: CityChunk, inSquare: (x: number, z: number) => boolean): Generator<void, Dressing> {
  const r = rng(chunk.i * 6151 + chunk.j * 389 + 5);
  const props: Prop[] = [], spots: Spot[] = [];
  let n = 0;
  for (const b of chunk.buildings) {
    rooftop(b, props);
    if (++n % 25 === 0) yield;
  }
  yield;
  for (const t of chunk.trees) {
    if (++n % 80 === 0) yield;
    // (the big park's trees come from its own survey)
    if (inPark(t.x, t.z)) continue;
    props.push(treeProp(t.x, 0, t.z, t.trunk, t.species, r));
    // a tree by the roadway stands in a railed pit, long side to the kerb
    const by = (dx: number, dz: number) => onRoadway(t.x + dx, t.z + dz) || onRoadway(t.x + dx * 1.7, t.z + dz * 1.7);
    if (by(3, 0) || by(-3, 0)) props.push(prop('treepit', t.x, 0, t.z, 0));
    else if (by(0, 3) || by(0, -3)) props.push(prop('treepit', t.x, 0, t.z, Math.PI / 2));
  }
  yield;
  plazaFittings(chunk, props, spots, inSquare, r);
  yield;
  const lights = signals(chunk, props);
  yield;
  props.push(...streetLamps(chunk, inSquare));
  yield;
  for (const s of chunk.streets) {
    if (++n % 4 === 0) yield;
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
        for (const [kind, chance, v] of [['hydrant', 0.3, 0.8], ['trash', 0.55, 1.5], ['mailbox', 0.16, 1.3], ['newsbox', 0.2, 1.2], ['bags', 0.18, 2.4], ['meter', 0.5, 0.6], ['bikerack', 0.14, 1.5], ['phone', 0.05, 1.6], ['cart', 0.08, 2], ['busstop', 0.07, 1.8], ['bench', 0.14, 2.6], ['subway', 0.035, 2.4], ['clockpost', 0.012, 1.4], ['planter', 0.05, 2.2], ['cone', 0.04, -0.7], ['barrier', 0.02, 0.9]] as [PropKind, number, number][]) {
          const here = r() < chance, u = r() * total;
          const p = at(u, side * (half + v));
          // (cones stand in the gutter, everything else on the footway)
          if (!here || !p || !clear(u) || inSquare(p[0], p[1]) || (v > 0 && !footway(p))) continue;
          const yaw = kind === 'trash' || kind === 'bags' ? r() * 6 : kind === 'cart' || kind === 'bikerack' || kind === 'busstop' || kind === 'subway' ? Math.atan2(-nx * side, -nz * side) : facing;
          const tint = kind === 'hydrant' ? '#b83830' : kind === 'cart' ? ['#ffb0b8', '#ffe098', '#a8f0e0'][(r() * 3) | 0] : kind === 'newsbox' ? ['#c83040', '#2a6ac0', '#e8b020'][(r() * 3) | 0] : undefined;
          props.push(prop(kind, p[0], 0, p[1], yaw, tint ? { color: tint } : {}));
          if (kind === 'bench' && r() < 0.7) spots.push({ x: p[0], y: 0, z: p[1], yaw: facing, act: 'sit' });
          if (kind === 'cart') spots.push({ x: p[0] + nx * side * 1.1, y: 0, z: p[1] + nz * side * 1.1, yaw: facing, act: 'vendor' }, { x: p[0] + dx * 1.7, y: 0, z: p[1] + dz * 1.7, yaw: Math.atan2(-dx, -dz), act: 'queue' });
          if (kind === 'busstop') spots.push({ x: p[0] + dx * 1.2, y: 0, z: p[1] + dz * 1.2, yaw: facing, act: 'watch' });
        }
      }
      done += L;
    }
  }
  return { props, spots, signals: lights };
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
