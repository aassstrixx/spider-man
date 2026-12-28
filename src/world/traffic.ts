// Road traffic on the real street network: cars keep their lanes and their
// distance, obey one-way streets and the lights, turn at junctions, pull up at
// bus stops and wait (hooting) for whoever stands in the road.
import { parkHeight } from './city/park';
import { Color, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, dist, rng } from '../core/math';
import type { Grapple } from '../traversal/Grapple';
import { data } from './city/data';
import { Flag, Kind, type Street } from './city/format';
import { crossing } from './city/ground';
import { Marks } from './city/roadbed';
import { inSquare } from './city/square';
import { LENGTHS, NEAR_CAR, vehicles, type Fleet, type VehicleName } from './vehicleModels';

// ---------------------------------------------------------------- the network

export interface Edge {
  street: Street;
  /** metres from the first point to each point */
  run: number[];
  length: number;
  /** how far short of each end the crossing starts: [at the start, at the end] */
  inset: [number, number];
  junctions?: [boolean, boolean];
}
/** one way out of a junction */
export interface Way { edge: Edge; dir: 1 | -1 }

export interface Network {
  /** ways a car may leave each junction by */
  out: Map<string, Way[]>;
  /** streets meeting at each junction, open to cars or not */
  degree: Map<string, number>;
  /** edges by 100 m square, for finding somewhere to set a car down */
  grid: Map<number, Edge[]>;
}

const CELL = 100;
const cell = (x: number, z: number) => (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;
export const nodeKey = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;

let network: Network | null = null;
export function roads(): Network {
  if (network) return network;
  const net: Network = { out: new Map(), degree: new Map(), grid: new Map() };
  for (const chunk of data.chunks) {
    for (const street of chunk.streets) {
      if (street.kind !== Kind.Street || street.points.length < 2 || street.width < 6) continue;
      // (the drives of the big park are closed to cars; its sunk crossroads are not)
      if (street.points.some((p) => parkHeight(p[0], p[1]) > 0.3)) continue;
      const run = [0];
      for (let i = 1; i < street.points.length; i++) run.push(run[i - 1] + dist(street.points[i][0] - street.points[i - 1][0], street.points[i][1] - street.points[i - 1][1]));
      const length = run[run.length - 1];
      if (length < 2) continue;
      const first = street.points[0], last = street.points[street.points.length - 1];
      const a = nodeKey(first[0], first[1]), b = nodeKey(last[0], last[1]);
      net.degree.set(a, (net.degree.get(a) ?? 0) + 1);
      net.degree.set(b, (net.degree.get(b) ?? 0) + 1);
      if (!(street.flags & (Flag.With | Flag.Against | Flag.Both))) continue;
      const edge: Edge = { street, run, length, inset: crossing(street) };
      const add = (node: string, way: Way) => (net.out.get(node) ?? net.out.set(node, []).get(node)!).push(way);
      if (street.flags & (Flag.With | Flag.Both)) add(a, { edge, dir: 1 });
      if (street.flags & (Flag.Against | Flag.Both)) add(b, { edge, dir: -1 });
      const mid = street.points[street.points.length >> 1];
      const k = cell(mid[0], mid[1]);
      (net.grid.get(k) ?? net.grid.set(k, []).get(k)!).push(edge);
    }
  }
  return (network = net);
}

/** whether there is a junction to wait at, at the first and at the last point of a street */
function junctions(edge: Edge): [boolean, boolean] {
  if (edge.junctions) return edge.junctions;
  const points = edge.street.points, degree = roads().degree;
  const busy = ([x, z]: (typeof points)[number]) => (degree.get(nodeKey(x, z)) ?? 0) >= 3;
  return (edge.junctions = [busy(points[0]), busy(points[points.length - 1])]);
}

/** the point and heading `s` metres along a way */
export function along(way: Way, s: number, out = { x: 0, z: 0, dx: 0, dz: 0 }) {
  const { street, run, length } = way.edge;
  const u = clamp(way.dir > 0 ? s : length - s, 0, length);
  let i = 1;
  while (i < run.length - 1 && run[i] < u) i++;
  const from = street.points[i - 1], to = street.points[i], ax = from[0], az = from[1], bx = to[0], bz = to[1];
  const L = run[i] - run[i - 1] || 1, t = (u - run[i - 1]) / L;
  out.x = ax + (bx - ax) * t;
  out.z = az + (bz - az) * t;
  out.dx = ((bx - ax) / L) * way.dir;
  out.dz = ((bz - az) / L) * way.dir;
  return out;
}

// ---------------------------------------------------------------- the lights

export const CYCLE = 30;
/** the clock the lights run by */
export const signalClock = { t: 0 };
/**
 * The light at a junction for whoever travels mostly along the avenues (z) or
 * mostly along the cross streets (x): 0 red, 1 amber, 2 green. Offsets follow
 * the avenue, so that a green wave runs up it.
 */
export function signal(t: number, x: number, z: number, avenue: boolean): 0 | 1 | 2 {
  const k = (((t + z / 14 + x / 90 + (avenue ? 0 : CYCLE / 2)) % CYCLE) + CYCLE) % CYCLE;
  return k < 12.5 ? 2 : k < 14.5 ? 1 : 0;
}

// ---------------------------------------------------------------- the cars

interface Car {
  model: VehicleName;
  color: Color;
  way: Way | null;
  next: Way | null;
  s: number;
  lane: number;
  v: number;
  cruise: number;
  x: number;
  z: number;
  yaw: number;
  /** seconds held up, for the horn; and seconds left standing at a bus stop */
  held: number;
  halt: number;
  matrix: Matrix4;
}

const COLOURS = ['#b8c0cc', '#1c1c26', '#e8e6e0', '#8a1c28', '#1e3a6a', '#2a5a4a', '#5a5a66', '#6a4a2a', '#9a9aa4', '#14304a'];
const POOL = 190;
const REACH = 270;
const MIX: [VehicleName, number][] = [['sedan', 0.34], ['taxi', 0.3], ['suv', 0.18], ['van', 0.09], ['truck', 0.045], ['bus', 0.045]];

export class Traffic {
  private cars: Car[] = [];
  private r = rng(31337);
  private clock = 0;
  /** seconds since the streets last had to be filled from nothing */
  private fresh = 0;
  private count = POOL;
  private spots = new Map<number, Car[]>();
  private focus = new Vector3(1e9, 0, 1e9);
  private q = new Quaternion();
  private up = new Vector3(0, 1, 0);
  private one = new Vector3(1, 1, 1);
  private pos = new Vector3();
  /** (scratch for the sums of every car of every frame) */
  private spot = { x: 0, z: 0, dx: 0, dz: 0 };
  private end = { x: 0, z: 0, dx: 0, dz: 0 };
  private turn = { x: 0, z: 0, dx: 0, dz: 0 };
  private ahead: Car[] = [];
  /** people in the roadway, to be waited for */
  walkers: { x: number; z: number }[] = [];
  /** horns and bus brakes since the last frame */
  events: { type: 'honk' | 'bus'; x: number; z: number }[] = [];

  constructor() {
    for (let i = 0; i < POOL; i++) {
      let roll = this.r(), model: VehicleName = 'sedan';
      for (const [name, share] of MIX) { if (roll < share) { model = name; break; } roll -= share; }
      const color = model === 'taxi' ? '#d8a010' : model === 'bus' ? '#2a6ab0' : COLOURS[(this.r() * COLOURS.length) | 0];
      this.cars.push({ model, color: new Color(color), way: null, next: null, s: 0, lane: 0, v: 0, cruise: 8, x: 0, z: 0, yaw: 0, held: 0, halt: 0, matrix: new Matrix4() });
    }
  }

  setDensity(k: number) { this.count = Math.round(POOL * k); }

  /** let a line take hold of the cars that are out */
  hook(grapple: Grapple) {
    for (const car of this.cars) {
      grapple.moving({
        geometry: vehicles[car.model].far.body,
        matrix: (out) => {
          if (!car.way) return false;
          out.copy(car.matrix);
          return true;
        },
      });
    }
  }

  /** the cars near a point (for whoever crosses the road) */
  near(x: number, z: number, out: Car[] = []): Car[] {
    out.length = 0;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const list = this.spots.get((Math.floor(x / 14) + i + 4096) * 8192 + Math.floor(z / 14) + j + 4096);
        if (list) for (const car of list) out.push(car);
      }
    }
    return out;
  }

  private offset(way: Way, lane: number): number {
    const s = way.edge.street;
    // (the surveyed middle of the roadway, seen from the way we are going)
    const middle = (s.shift ?? 0) * way.dir;
    const open = s.width - (s.park ? Math.min(2, s.park) * 2.4 : 0);
    const n = Math.max(1, Math.min(4, s.lanes || Math.floor(open / 3.3)));
    if (s.flags & Flag.Both) {
      const each = Math.max(1, Math.floor(n / 2));
      return middle + Math.min(1.7, open / 4) + (lane % each) * 3.1;
    }
    return middle + ((lane % n) - (n - 1) / 2) * Math.min(3.3, open / n);
  }

  private place(car: Car, way: Way, s: number) {
    const p = along(way, s, this.spot), off = this.offset(way, car.lane);
    // (keep to the right of the line of travel)
    p.x -= p.dz * off;
    p.z += p.dx * off;
    return p;
  }

  private spawn(car: Car, anywhere: boolean) {
    const net = roads(), r = this.r;
    car.way = null;
    for (let tries = 0; tries < 6; tries++) {
      const a = r() * Math.PI * 2, d = (anywhere ? 0 : 90) + r() * (REACH - (anywhere ? 0 : 90));
      const list = net.grid.get(cell(this.focus.x + Math.cos(a) * d, this.focus.z + Math.sin(a) * d));
      if (!list) continue;
      const edge = list[(r() * list.length) | 0];
      const street = edge.street;
      if (car.model === 'bus' && street.width < 12) continue;
      const dirs: (1 | -1)[] = [];
      if (street.flags & (Flag.With | Flag.Both)) dirs.push(1);
      if (street.flags & (Flag.Against | Flag.Both)) dirs.push(-1);
      const way: Way = { edge, dir: dirs[(r() * dirs.length) | 0] };
      const s = r() * edge.length;
      car.lane = (r() * 4) | 0;
      const at = this.place(car, way, s);
      // (not into the pedestrian islands of the square, nor on top of another)
      if (inSquare(at.x, at.z) && Math.abs(at.x) > 9) continue;
      if (this.near(at.x, at.z).some((o) => o !== car && dist(o.x - at.x, o.z - at.z) < 9)) continue;
      if (dist(at.x - this.focus.x, at.z - this.focus.z) < (anywhere ? 8 : 30)) continue;
      car.way = way;
      car.next = null;
      car.s = s;
      car.x = at.x;
      car.z = at.z;
      car.yaw = Math.atan2(at.dx, at.dz);
      car.cruise = 7.5 + r() * 5;
      car.v = car.cruise * 0.7;
      car.halt = 0;
      car.held = 0;
      car.matrix.compose(this.pos.set(car.x, 0, car.z), this.q.setFromAxisAngle(this.up, car.yaw), this.one);
      this.file(car);
      return;
    }
  }

  private file(car: Car) {
    const k = (Math.floor(car.x / 14) + 4096) * 8192 + Math.floor(car.z / 14) + 4096;
    const list = this.spots.get(k);
    if (list) list.push(car);
    else this.spots.set(k, [car]);
  }

  /** choose how to leave the junction at the end of this way */
  private choose(car: Car): Way | null {
    const way = car.way!;
    const end = along(way, way.edge.length, this.end);
    const ways = roads().out.get(nodeKey(end.x, end.z));
    if (!ways) return null;
    let best: Way | null = null, score = -Infinity;
    for (const w of ways) {
      if (w.edge === way.edge) continue;
      const d = along(w, 1, this.turn);
      const straight = d.dx * end.dx + d.dz * end.dz;
      if (straight < -0.6) continue;
      if (car.model === 'bus' && w.edge.street.width < 12) continue;
      // most go straight on; some turn off
      const s = straight + this.r() * 1.5;
      if (s > score) { score = s; best = w; }
    }
    return best;
  }

  update(dt: number, focus: Vector3, hero: { pos: Vector3; grounded: boolean }) {
    this.clock += dt;
    signalClock.t = this.clock;
    this.fresh += dt;
    // (put somewhere new: fill the streets all round at once)
    if (dist(focus.x - this.focus.x, focus.z - this.focus.z) > 150) this.fresh = 0;
    this.focus.copy(focus);
    this.events.length = 0;
    this.spots.clear();
    for (const car of this.cars) if (car.way) this.file(car);
    let spawned = 0;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (i >= this.count) { car.way = null; continue; }
      if (!car.way || dist(car.x - focus.x, car.z - focus.z) > REACH + 60) {
        if (spawned < 5 || this.fresh < 0.1) { this.spawn(car, this.fresh < 1); spawned++; }
        continue;
      }
      this.drive(car, dt, hero);
    }
  }

  private drive(car: Car, dt: number, hero: { pos: Vector3; grounded: boolean }) {
    const way = car.way!;
    const length = LENGTHS[car.model];
    const hx = Math.sin(car.yaw), hz = Math.cos(car.yaw);
    let limit = car.cruise;
    car.next ??= this.choose(car);
    // the light at the far end, and somewhere to turn slowly
    const exit: 0 | 1 = way.dir > 0 ? 1 : 0;
    const stop = way.edge.length - way.edge.inset[exit] - length / 2 - 0.6;
    const end = along(way, way.edge.length, this.end);
    if (junctions(way.edge)[exit] && car.s < stop + 0.8) {
      const colour = signal(this.clock, end.x, end.z, Math.abs(end.dz) > Math.abs(end.dx));
      if (colour === 0 || (colour === 1 && stop - car.s > car.v * 1.2)) limit = Math.min(limit, Math.max(0, (stop - car.s) * 0.9));
    }
    if (car.next) {
      const d = along(car.next, 2, this.turn);
      if (d.dx * end.dx + d.dz * end.dz < 0.7 && way.edge.length - car.s < 16) limit = Math.min(limit, 5);
    } else limit = Math.min(limit, Math.max(0, (stop - car.s) * 0.9));
    // whatever is in front: another car, or somebody in the road
    for (const other of this.near(car.x + hx * 7, car.z + hz * 7, this.ahead)) {
      if (other === car) continue;
      const dx = other.x - car.x, dz = other.z - car.z;
      const ahead = dx * hx + dz * hz, aside = Math.abs(dx * hz - dz * hx);
      if (ahead > 0 && aside < 2.1) limit = Math.min(limit, Math.max(0, (ahead - (length + LENGTHS[other.model]) / 2 - 1.2) * 1.3));
    }
    for (const w of this.walkers) {
      const dx = w.x - car.x, dz = w.z - car.z;
      if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
      const ahead = dx * hx + dz * hz, aside = Math.abs(dx * hz - dz * hx);
      if (ahead > 0 && aside < 1.5) limit = Math.min(limit, Math.max(0, (ahead - length / 2 - 1.2) * 1.6));
    }
    if (hero.grounded && hero.pos.y < 2) {
      const dx = hero.pos.x - car.x, dz = hero.pos.z - car.z;
      const ahead = dx * hx + dz * hz, aside = Math.abs(dx * hz - dz * hx);
      if (ahead > 0 && ahead < 14 && aside < 1.9) {
        limit = Math.min(limit, Math.max(0, (ahead - length / 2 - 1.4) * 1.6));
        car.held += dt;
        if (car.held > 1.4) { this.events.push({ type: 'honk', x: car.x, z: car.z }); car.held = -2; }
      }
    }
    // buses call at the kerb now and then
    if (car.model === 'bus') {
      if (car.halt > 0) { car.halt -= dt; limit = 0; }
      else if (car.halt > -25) car.halt -= dt;
      else if (car.s > way.edge.length * 0.4) { car.halt = 5; this.events.push({ type: 'bus', x: car.x, z: car.z }); }
    }
    car.v += clamp(limit - car.v, -14 * dt, 4 * dt);
    if (car.v < 0.02) car.v = 0;
    car.s += car.v * dt;
    if (car.s >= way.edge.length) {
      if (!car.next) { car.way = null; return; }
      car.s -= way.edge.length;
      car.way = car.next;
      car.next = null;
    }
    const p = this.place(car, car.way!, car.s);
    // corners are rounded off by easing after the lane
    const k = 1 - Math.exp(-dt * clamp(car.v * 0.75, 2.5, 9));
    const nx = car.x + (p.x - car.x) * k, nz = car.z + (p.z - car.z) * k;
    const mx = nx - car.x, mz = nz - car.z;
    let want = car.yaw;
    if (dist(mx, mz) > car.v * dt * 0.4 && car.v > 0.4) want = Math.atan2(mx, mz);
    car.yaw += Math.atan2(Math.sin(want - car.yaw), Math.cos(want - car.yaw)) * Math.min(1, dt * 6);
    car.x = nx;
    car.z = nz;
    car.matrix.compose(this.pos.set(car.x, 0, car.z), this.q.setFromAxisAngle(this.up, car.yaw), this.one);
  }

  draw(fleet: Fleet) {
    const { x, y, z } = this.focus;
    for (const car of this.cars) {
      if (!car.way) continue;
      const d = dist(car.x - x, car.z - z);
      if (d < REACH + 30) fleet.draw(car.model, car.matrix, car.color, true, d < NEAR_CAR && y < 60);
    }
  }

  /** the cars now on the streets, for the checks */
  out(): { x: number; z: number; yaw: number; v: number; length: number; surveyed: boolean }[] {
    return this.cars.filter((c) => c.way).map((c) => ({ x: c.x, z: c.z, yaw: c.yaw, v: c.v, length: LENGTHS[c.model], surveyed: ((c.way!.edge.street.marks ?? 0) & Marks.Surveyed) !== 0 }));
  }

  /** pairs of cars standing in one another, for the checks */
  overlaps(): [{ x: number; z: number }, { x: number; z: number }][] {
    const list = this.cars.filter((c) => c.way), pairs: [{ x: number; z: number }, { x: number; z: number }][] = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i], hx = Math.sin(a.yaw), hz = Math.cos(a.yaw);
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j], dx = b.x - a.x, dz = b.z - a.z;
        if (Math.abs(dx) > 12 || Math.abs(dz) > 12) continue;
        const ahead = Math.abs(dx * hx + dz * hz), aside = Math.abs(dx * hz - dz * hx), same = Math.abs(Math.cos(a.yaw - b.yaw));
        if (aside < 1.6 && ahead < ((LENGTHS[a.model] + LENGTHS[b.model]) / 2) * (same > 0.9 ? 0.8 : 0.45)) pairs.push([a, b]);
      }
    }
    return pairs;
  }

  /** how many are out, and how many moving, for the tests */
  get stats() { return { out: this.cars.filter((c) => c.way).length, moving: this.cars.filter((c) => c.way && c.v > 1).length }; }
}
