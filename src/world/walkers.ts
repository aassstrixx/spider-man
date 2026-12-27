// People on foot: they keep to the sidewalks of the real streets, wait for the
// light and use the crossings, stroll and gather on the closed plazas, stop to
// look up at whoever swings overhead, and hurry when it rains.
import { Vector3 } from 'three';
import { clamp, dist, rng } from '../core/math';
import { buildingsNear, chunksNear, data, inRing, onRoadway, type Block, type P } from './city/data';
import { Kind, type Street } from './city/format';
import { crossing } from './city/ground';
import { Marks, Paving, type Patch } from './city/roadbed';
import { inSquare } from './city/square';
import { inPark } from './layout';
import { lookFor, type Look, type Mood } from './people';
import { sky } from './sky';
import { nodeKey, signal, signalClock } from './traffic';

/** one pavement: a side of one block, between its two crossings */
interface Leg { street: Street; side: 1 | -1; run: number[]; from: number; to: number; offset: number }
interface Corner { leg: Leg; dir: 1 | -1 }

export interface Walker {
  x: number; z: number; yaw: number;
  look: Look;
  mood: Mood;
  /** how high they are looking, radians */
  up: number;
  /** their own clock */
  t: number;
  speed: number;
  /** what they are doing when not reacting to anything */
  kind: 'street' | 'stroll' | 'talk' | 'watch' | 'photo';
  /** seconds left standing */
  halt: number;
  /** the pavement they are on and how far down it */
  leg: Leg | null;
  dir: 1 | -1;
  s: number;
  /** their place across the pavement */
  across: number;
  /** a straight walk to a point: over a crossing, round a corner or across a plaza */
  goal: P | null;
  after: Corner | null;
  /** the light that must be green first */
  light: { x: number; z: number; avenue: boolean } | null;
  home: Patch | null;
}

const REACH = 95;
let corners: Map<string, Corner[]> | null = null;
const legs = new Map<Street, Leg[]>();

function legsOf(street: Street): Leg[] {
  let list = legs.get(street);
  if (list) return list;
  list = [];
  if (street.kind === Kind.Street && street.width >= 6 && street.points.length > 1 && !((street.marks ?? 0) & Marks.Closed)) {
    const run = [0];
    for (let i = 1; i < street.points.length; i++) run.push(run[i - 1] + dist(street.points[i][0] - street.points[i - 1][0], street.points[i][1] - street.points[i - 1][1]));
    const [a, b] = crossing(street);
    const from = a ? a + 2.3 : 0, to = run[run.length - 1] - (b ? b + 2.3 : 0);
    if (to - from > 4) for (const side of [-1, 1] as const) list.push({ street, side, run, from, to, offset: side * (street.width / 2 + 2.1) + (street.shift ?? 0) });
  }
  legs.set(street, list);
  return list;
}

/** the pavements that meet at each junction */
function junctions(): Map<string, Corner[]> {
  if (corners) return corners;
  corners = new Map();
  for (const chunk of data.chunks) {
    for (const s of chunk.streets) {
      if (s.kind !== Kind.Street || s.width < 6 || s.points.length < 2) continue;
      const first = s.points[0], last = s.points[s.points.length - 1];
      for (const [p, dir] of [[first, 1], [last, -1]] as [P, 1 | -1][]) {
        const k = nodeKey(p[0], p[1]);
        const list = corners.get(k) ?? corners.set(k, []).get(k)!;
        for (const leg of legsOf(s)) list.push({ leg, dir });
      }
    }
  }
  return corners;
}

function pointOn(leg: Leg, s: number, across: number, out = { x: 0, z: 0, dx: 0, dz: 0 }) {
  const { street, run } = leg;
  const u = clamp(s, 0, run[run.length - 1]);
  let i = 1;
  while (i < run.length - 1 && run[i] < u) i++;
  const from = street.points[i - 1], to = street.points[i], ax = from[0], az = from[1], bx = to[0], bz = to[1];
  const L = run[i] - run[i - 1] || 1, t = (u - run[i - 1]) / L, dx = (bx - ax) / L, dz = (bz - az) / L;
  const off = leg.offset + across;
  out.x = ax + (bx - ax) * t - dz * off;
  out.z = az + (bz - az) * t + dx * off;
  out.dx = dx;
  out.dz = dz;
  return out;
}

export class Walkers {
  list: Walker[] = [];
  /** those in the roadway just now, for the drivers */
  onRoad: { x: number; z: number }[] = [];
  private r = rng(4242);
  private made = 0;
  private scan = 0;
  private focus = new Vector3(1e9, 0, 1e9);
  private around: Leg[] = [];
  private walked = { x: 0, z: 0, dx: 0, dz: 0 };
  private plazas: Patch[] = [];
  private walls: Block[] = [];
  private filled = new Set<Patch>();

  constructor(public capacity: number) {}

  private fresh(kind: Walker['kind'], x: number, z: number): Walker {
    const r = this.r;
    const w: Walker = {
      x, z, yaw: r() * 6.28, look: lookFor(5000 + this.made++), mood: 'stand', up: 0, t: r() * 40, speed: 1.05 + r() * 0.6, kind,
      halt: 0, leg: null, dir: 1, s: 0, across: (r() - 0.5) * 1.6, goal: null, after: null, light: null, home: null,
    };
    this.list.push(w);
    return w;
  }

  private inWall(x: number, z: number) {
    return this.walls.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inRing(x, z, b.ring));
  }

  /** how busy the streets are just here */
  private crowdedness(): number {
    const { x, z } = this.focus;
    const centre = Math.abs(x) < 700 && z > -900 && z < 1300 ? 1 : Math.abs(x) < 1400 && z > -2200 && z < 4200 ? 0.6 : 0.4;
    const h = sky.hour;
    return centre * (h > 1 && h < 6 ? 0.25 : 1) * (sky.air.fall > 0.5 ? 0.6 : 1);
  }

  private survey() {
    const { x, z } = this.focus;
    this.walls = buildingsNear(x, z, REACH + 20);
    this.around = [];
    this.plazas = [];
    for (const c of chunksNear(x, z, REACH)) {
      for (const s of c.streets) {
        const mid = s.points[s.points.length >> 1];
        if (Math.abs(mid[0] - x) < REACH + 40 && Math.abs(mid[1] - z) < REACH + 40 && !inPark(mid[0], mid[1])) this.around.push(...legsOf(s));
      }
      for (const p of c.patches) if (p.kind === Paving.Plaza) this.plazas.push(p);
    }
  }

  /** people gathered on a plaza: talking in knots, taking pictures, strolling */
  private fill(patch: Patch) {
    const ring = patch.rings[0], r = this.r;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (dist((x0 + x1) / 2 - this.focus.x, (z0 + z1) / 2 - this.focus.z) > REACH + 30) return;
    this.filled.add(patch);
    const busy = inSquare((x0 + x1) / 2, (z0 + z1) / 2) ? 1 / 16 : 1 / 70;
    let want = Math.min(90, Math.round((x1 - x0) * (z1 - z0) * 0.6 * busy * (0.5 + this.crowdedness() / 2)));
    for (let tries = 0; want > 0 && tries < 600 && this.list.length < this.capacity; tries++) {
      const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
      if (!inRing(x, z, ring) || this.inWall(x, z)) continue;
      const roll = r();
      if (roll < 0.35) {
        // a knot of two to four, facing one another
        const n = 2 + ((r() * 3) | 0), round = 0.45 + n * 0.12;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + r() * 0.3;
          const w = this.fresh('talk', x + Math.sin(a) * round, z + Math.cos(a) * round);
          w.yaw = a + Math.PI;
          w.home = patch;
        }
        want -= n;
      } else {
        const kind = roll < 0.55 ? 'photo' : roll < 0.65 ? 'watch' : 'stroll';
        const w = this.fresh(kind, x, z);
        w.home = patch;
        // (photographers and gazers face the bright walls)
        if (kind !== 'stroll') w.yaw = x > 0 ? Math.PI / 2 + (r() - 0.5) : -Math.PI / 2 + (r() - 0.5);
        want--;
      }
    }
  }

  private spawn(near: boolean): boolean {
    const r = this.r;
    if (!this.around.length) return false;
    const leg = this.around[(r() * this.around.length) | 0];
    const s = leg.from + r() * (leg.to - leg.from), across = (r() - 0.5) * 1.6;
    const p = pointOn(leg, s, across);
    const d = dist(p.x - this.focus.x, p.z - this.focus.z);
    if (d > REACH || (!near && d < 45) || this.inWall(p.x, p.z) || onRoadway(p.x, p.z)) return false;
    const w = this.fresh('street', p.x, p.z);
    w.leg = leg;
    w.dir = r() < 0.5 ? 1 : -1;
    w.s = s;
    w.across = across;
    w.yaw = Math.atan2(p.dx * w.dir, p.dz * w.dir);
    return true;
  }

  /** at the end of a block: choose the way on, and how to get to it */
  private turn(w: Walker) {
    const leg = w.leg!;
    const end = leg.street.points[w.dir > 0 ? leg.street.points.length - 1 : 0];
    const list = junctions().get(nodeKey(end[0], end[1])) ?? [];
    const options: { c: Corner; p: { x: number; z: number }; score: number }[] = [];
    for (const c of list) {
      if (c.leg === leg) continue;
      const p = pointOn(c.leg, c.dir > 0 ? c.leg.from : c.leg.to, w.across);
      const d = dist(p.x - w.x, p.z - w.z);
      // (round the corner, or straight over one roadway: never across the middle)
      if (d > 36 || (d > 8 && Math.min(Math.abs(p.x - w.x), Math.abs(p.z - w.z)) > 6)) continue;
      if (this.inWall((p.x + w.x) / 2, (p.z + w.z) / 2)) continue;
      options.push({ c, p, score: this.r() + (c.leg.street.name === leg.street.name ? 0.5 : 0) });
    }
    options.sort((a, b) => b.score - a.score);
    const pick = options[0];
    if (!pick) { w.dir = -w.dir as 1 | -1; return; }
    w.goal = [pick.p.x, pick.p.z];
    w.after = pick.c;
    w.light = null;
    const over = [0.3, 0.5, 0.7].some((f) => onRoadway(w.x + (pick.p.x - w.x) * f, w.z + (pick.p.z - w.z) * f));
    if (over) w.light = { x: end[0], z: end[1], avenue: Math.abs(pick.p.z - w.z) > Math.abs(pick.p.x - w.x) };
  }

  private walk(w: Walker, dt: number) {
    const hurry = sky.air.fall > 0.5 && !w.look.umbrella;
    const speed = hurry ? 3.1 : w.speed;
    w.mood = hurry ? 'run' : 'walk';
    if (w.goal) {
      // wait at the kerb for the light
      if (w.light) {
        if (signal(signalClock.t, w.light.x, w.light.z, w.light.avenue) !== 2) { w.mood = 'stand'; return; }
        w.light = null;
      }
      const dx = w.goal[0] - w.x, dz = w.goal[1] - w.z, d = dist(dx, dz);
      if (d < 0.3) {
        w.goal = null;
        if (w.after) {
          w.leg = w.after.leg;
          w.dir = w.after.dir;
          w.s = w.dir > 0 ? w.leg.from : w.leg.to;
          w.after = null;
        }
        return;
      }
      w.yaw = Math.atan2(dx, dz);
      const step = Math.min(d, speed * dt);
      w.x += (dx / d) * step;
      w.z += (dz / d) * step;
    } else if (w.leg) {
      w.s += w.dir * speed * dt;
      if (w.s > w.leg.to || w.s < w.leg.from) { w.s = clamp(w.s, w.leg.from, w.leg.to); this.turn(w); return; }
      const p = pointOn(w.leg, w.s, w.across, this.walked);
      w.x = p.x;
      w.z = p.z;
      w.yaw = Math.atan2(p.dx * w.dir, p.dz * w.dir);
    }
    w.t += dt * speed * 3.9;
  }

  update(dt: number, focus: Vector3, panic: Vector3 | null) {
    const jumped = dist(focus.x - this.focus.x, focus.z - this.focus.z) > 80;
    if (jumped) { this.list = []; this.filled.clear(); }
    this.focus.copy(focus);
    this.scan -= dt;
    if (jumped || this.scan <= 0) {
      this.scan = 1;
      this.survey();
      // those left far behind go home
      this.list = this.list.filter((w) => dist(w.x - focus.x, w.z - focus.z) < REACH + 25);
      for (const patch of this.filled) if (!this.list.some((w) => w.home === patch)) this.filled.delete(patch);
      for (const patch of this.plazas) if (!this.filled.has(patch)) this.fill(patch);
      const street = this.list.filter((w) => w.kind === 'street').length;
      let want = Math.min(this.capacity - this.list.length, Math.round(Math.min(this.around.length * 1.1, this.capacity * 0.55) * this.crowdedness()) - street);
      for (let tries = 0; want > 0 && tries < 500; tries++) if (this.spawn(jumped)) want--;
    }
    // somebody swinging past draws every eye
    const above = focus.y > 5 && focus.y < 70;
    this.onRoad.length = 0;
    for (const w of this.list) {
      const dx = focus.x - w.x, dz = focus.z - w.z, d = dist(dx, dz);
      w.up = 0;
      const seen = (above && d < 42) || (focus.y <= 5 && d < 7);
      // a fight: get away from it
      if (panic && dist(panic.x - w.x, panic.z - w.z) < 24) {
        const ax = w.x - panic.x, az = w.z - panic.z, l = dist(ax, az) || 1;
        const nx = w.x + (ax / l) * 4 * dt, nz = w.z + (az / l) * 4 * dt;
        if (!this.inWall(nx, nz)) { w.x = nx; w.z = nz; }
        w.yaw = Math.atan2(ax, az);
        w.mood = 'run';
        w.t += dt * 13;
        w.goal = null;
        continue;
      }
      // not everybody stops, but many do
      const curious = (w.look.style * 7 + w.look.body * 3 + Math.floor(w.speed * 10)) % 5;
      if (seen && curious < 3 && !w.light && !onRoadway(w.x, w.z)) w.halt = Math.max(w.halt, 1.2 + curious * 0.5);
      if (w.halt > 0 && !onRoadway(w.x, w.z)) {
        w.halt -= dt;
        w.t += dt;
        w.yaw = Math.atan2(dx, dz);
        w.up = clamp(Math.atan2(focus.y - 1.5, Math.max(d, 1.5)), 0, 1.25);
        w.mood = curious === 0 ? 'photo' : curious === 1 ? 'point' : d < 7 ? 'wave' : 'stand';
        continue;
      }
      if (w.kind === 'street') this.walk(w, dt);
      else if (w.kind === 'stroll') {
        if (!w.goal && w.home) {
          const ring = w.home.rings[0];
          for (let k = 0; k < 6 && !w.goal; k++) {
            const x = w.x + (this.r() - 0.5) * 18, z = w.z + (this.r() - 0.5) * 18;
            if (inRing(x, z, ring) && !this.inWall(x, z) && !this.inWall((x + w.x) / 2, (z + w.z) / 2)) w.goal = [x, z];
          }
          if (!w.goal) { w.mood = 'stand'; w.t += dt; continue; }
        }
        this.walk(w, dt);
      } else {
        w.t += dt;
        w.mood = w.kind;
        if (w.kind === 'photo') w.up = 0.35;
      }
      if (onRoadway(w.x, w.z)) this.onRoad.push(w);
    }
  }
}
