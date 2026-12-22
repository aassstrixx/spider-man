// The living city around the player: people with somewhere to go, traffic,
// boats, fairground rides and pigeons. Only what is near is simulated.
import {
  BoxGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Scene, Vector3,
} from 'three';
import { partMaterial } from './materials';
import { HALF_X, HALF_Z, PITCH, RIVER_HALF, Z0, zoneAt, type City, type Spot } from './layout';
import { Crowd, lookFor, newPose, pose, type Look, type Mood } from './people';
import { nextCross, signal, Traffic, type Axis } from './traffic';
import { carsAllowed, streetKind } from './streets';
import { Fairs } from './fairs';
import { Harbour } from './boats';
import { rng, clamp } from '../core/math';
import { cyl, paint, box } from './vehicles';

export type CitySound = 'honk' | 'bus' | 'siren' | 'horn' | 'bighorn' | 'pigeons' | 'gasp';
/** what can be heard from where the player is */
export interface Soundscape {
  traffic: number; crowd: number; water: number; fair: number; park: number;
  music: number; instrument: 'guitar' | 'sax';
  events: { type: CitySound; level: number; x: number; z: number }[];
}

type State = 'walk' | 'wait' | 'idle' | 'react' | 'in' | 'out';
interface Walker {
  axis: Axis; line: number; side: 1 | -1; lane: number; dir: 1 | -1; t: number; speed: number;
  state: State; timer: number; mood: Mood; look: Look;
  x: number; z: number; yaw: number; phase: number; cooldown: number;
  /** a door being walked to, or away from */
  door: { x: number; z: number } | null; grow: number;
}
interface Reaction { mood: Mood; until: number; cooldown: number; dx: number; dz: number }

const WALKERS = 190;
const SPOT_PEOPLE = 230;
const CAPACITY = WALKERS + SPOT_PEOPLE;
const CELL = 40;
const BIRDS = 54, FLOCK = 9;

export class Life {
  private crowd: Crowd;
  private traffic: Traffic;
  private fairs: Fairs;
  private harbour: Harbour;
  private walkers: Walker[] = [];
  private grid = new Map<string, number[]>();
  private doorGrid = new Map<string, City['doors']>();
  private near: number[] = [];
  private reactions = new Map<number, Reaction>();
  private looks = new Map<number, Look>();
  private birds: InstancedMesh;
  private wings: InstancedMesh;
  private flocks: { x: number; z: number; flying: number; dx: number; dz: number }[] = [];
  private r = rng(99);
  private clock = 0;
  private scan = 0;
  private walkerCount = WALKERS;
  private spotCount = SPOT_PEOPLE;
  private last = new Vector3();
  private heroSpeed = 0;
  private pose = newPose();
  /** pedestrians flee from fights */
  panic: Vector3 | null = null;
  readonly sound: Soundscape = { traffic: 0, crowd: 0, water: 0, fair: 0, park: 0, music: 0, instrument: 'guitar', events: [] };

  constructor(scene: Scene, private city: City) {
    this.crowd = new Crowd(scene, CAPACITY);
    this.traffic = new Traffic(scene, city);
    this.fairs = new Fairs(scene, city.zones);
    this.harbour = new Harbour(scene);
    city.spots.forEach((s, i) => {
      const key = `${Math.floor(s.x / CELL)},${Math.floor(s.z / CELL)}`;
      (this.grid.get(key) ?? this.grid.set(key, []).get(key)!).push(i);
    });
    for (const d of city.doors) {
      const key = `${Math.floor(d.x / CELL)},${Math.floor(d.z / CELL)}`;
      (this.doorGrid.get(key) ?? this.doorGrid.set(key, []).get(key)!).push(d);
    }
    for (let i = 0; i < WALKERS; i++) {
      this.walkers.push({ axis: 'x', line: 0, side: 1, lane: 7.8, dir: 1, t: 1e9, speed: 1.3, state: 'walk', timer: 0, mood: 'walk', look: lookFor(i), x: 0, z: 0, yaw: 0, phase: this.r() * 6, cooldown: 0, door: null, grow: 1 });
    }
    const mat = partMaterial();
    this.birds = new InstancedMesh(paint([[box(0.13, 0.13, 0.28, 0, 0.13, 0), '#6a6e80'], [box(0.08, 0.08, 0.09, 0, 0.23, 0.16), '#4a5468'], [box(0.03, 0.02, 0.05, 0, 0.22, 0.22), '#d8a050'], [box(0.09, 0.03, 0.14, 0, 0.14, -0.2), '#3a3e4c'], [cyl(0.008, 0.008, 0.08, -0.03, 0.04, 0, 4), '#c86860'], [cyl(0.008, 0.008, 0.08, 0.03, 0.04, 0, 4), '#c86860']]), mat, BIRDS);
    this.wings = new InstancedMesh(new BoxGeometry(0.3, 0.015, 0.16).translate(0.15, 0, 0), new MeshBasicMaterial({ color: '#3c4050' }), BIRDS * 2);
    for (const m of [this.birds, this.wings]) { m.frustumCulled = false; scene.add(m); }
    for (let i = 0; i < BIRDS / FLOCK; i++) this.flocks.push({ x: 1e9, z: 1e9, flying: 0, dx: 0, dz: 0 });
  }

  setDensity(k: number) {
    this.walkerCount = Math.round(WALKERS * k);
    this.spotCount = Math.round(SPOT_PEOPLE * k);
    this.traffic.setDensity(k);
  }

  // ---------------------------------------------------------------- walkers

  private walkable(axis: Axis, line: number, t: number) {
    const x = axis === 'x' ? t : line, z = axis === 'x' ? line : t;
    if (Math.abs(x) > HALF_X + 8 || Math.abs(z) > HALF_Z + 8 || Math.abs(x) < RIVER_HALF - 9) return false;
    const q = zoneAt(x, z);
    return !q || Math.min(x - q.x0, q.x1 - x, z - q.z0, q.z1 - z) < 9;
  }

  private point(w: Walker): [number, number] {
    // where no cars go, people spread across the whole width of the street
    const lane = carsAllowed(streetKind(w.axis, w.line, w.t)) ? w.lane : (w.lane - 7.2) * 5 + 0.6;
    return w.axis === 'x' ? [w.t, w.line + w.side * lane] : [w.line + w.side * lane, w.t];
  }

  private respawn(w: Walker, focus: Vector3, initial: boolean) {
    const r = this.r;
    for (let tries = 0; tries < 8; tries++) {
      const axis: Axis = r() < 0.5 ? 'x' : 'z', side = r() < 0.5 ? 1 : -1, dir = r() < 0.5 ? 1 : -1;
      let line: number, t: number;
      if (axis === 'x') {
        line = Z0 + PITCH * (Math.round((focus.z - Z0) / PITCH) + ((r() * 3) | 0) - 1);
        t = focus.x + (r() - 0.5) * 220;
      } else {
        const bank = focus.x < 0 ? -1 : 1;
        line = bank * (RIVER_HALF + PITCH * Math.max(0, Math.round((Math.abs(focus.x) - RIVER_HALF) / PITCH) + ((r() * 3) | 0) - 1));
        t = focus.z + (r() - 0.5) * 220;
      }
      const lane = 7.2 + r() * 1.3;
      if (!this.walkable(axis, line, t)) continue;
      const x = axis === 'x' ? t : line + side * lane, z = axis === 'x' ? line + side * lane : t;
      if (!initial && focus.y < 25 && Math.hypot(x - focus.x, z - focus.z) < 45) continue;
      Object.assign(w, { axis, line, side, dir, t, lane, speed: 0.95 + r() * 0.75, state: 'walk', timer: 0, door: null, grow: 1, x, z, cooldown: r() * 5 });
      w.yaw = Math.atan2(axis === 'x' ? dir : 0, axis === 'z' ? dir : 0);
      return;
    }
    w.t = 1e9;
  }

  private doorsNear(x: number, z: number) {
    return this.doorGrid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? [];
  }

  private stepWalker(w: Walker, dt: number, focus: Vector3) {
    const r = this.r;
    w.cooldown -= dt;
    w.timer -= dt;
    let speed = w.speed;
    const [px, pz] = [w.x, w.z];
    const dh = Math.hypot(px - focus.x, pz - focus.z);
    const scared = this.panic && this.panic.y < 8 && Math.hypot(px - this.panic.x, pz - this.panic.z) < 45;
    if (scared) {
      const along = w.axis === 'x' ? px - this.panic!.x : pz - this.panic!.z;
      w.dir = along >= 0 ? 1 : -1;
      w.state = 'walk';
      w.door = null;
      w.grow = 1;
      speed = 4.4;
    } else if (w.cooldown <= 0 && (w.state === 'walk' || w.state === 'wait' || w.state === 'idle') && this.notices(dh, focus)) {
      const k = r();
      w.state = 'react';
      w.mood = k < 0.45 ? 'point' : k < 0.82 ? 'photo' : k < 0.92 ? 'wave' : 'cheer';
      w.timer = 2 + r() * 2.5;
      w.cooldown = 14 + r() * 20;
    }

    if (w.state === 'react') {
      w.yaw = turnTo(w.yaw, Math.atan2(focus.x - px, focus.z - pz), dt * 5);
      if (w.timer <= 0) w.state = 'walk';
      return;
    }
    if (w.state === 'in' || w.state === 'out') {
      const d = w.door!;
      const [lx, lz] = this.point(w);
      const [gx, gz] = w.state === 'in' ? [d.x, d.z] : [lx, lz];
      const left = Math.hypot(gx - w.x, gz - w.z);
      if (left < 0.25) {
        if (w.state === 'in') {
          w.grow -= dt * 3;
          if (w.grow <= 0) {
            // and later somebody else comes out of another door
            const doors = this.doorsNear(focus.x + (r() - 0.5) * 120, focus.z + (r() - 0.5) * 120);
            if (doors.length) this.emerge(w, doors[(r() * doors.length) | 0]); else w.t = 1e9;
          }
        } else w.state = 'walk';
        return;
      }
      w.grow = Math.min(1, w.grow + dt * 3);
      const step = Math.min(left, speed * dt);
      w.x += ((gx - w.x) / left) * step;
      w.z += ((gz - w.z) / left) * step;
      w.yaw = turnTo(w.yaw, Math.atan2(gx - w.x, gz - w.z), dt * 8);
      w.phase += step * 3.6;
      return;
    }
    if (w.state === 'idle') {
      if (w.timer <= 0) w.state = 'walk';
      return;
    }

    // the crossing ahead: wait at the kerb for the lights
    const cross = nextCross(w.axis, w.t - w.dir * 7.4, w.dir);
    const stop = cross - w.dir * 6.7;
    const [cx, cz] = w.axis === 'x' ? [cross, w.line] : [w.line, cross];
    const go = () => signal(this.clock, cx, cz, w.axis) === 2 && signal(this.clock + 4.5, cx, cz, w.axis) === 2;
    if (w.state === 'wait') {
      if (scared || go()) w.state = 'walk';
      else return;
    }
    const before = w.t;
    w.t += speed * w.dir * dt;
    if (!scared && (before - stop) * w.dir < 0 && (w.t - stop) * w.dir >= 0) {
      const other: Axis = w.axis === 'x' ? 'z' : 'x';
      // the pavement of the other street, on the near side of the corner
      const along = w.line + w.side * w.lane, side = -w.dir as 1 | -1;
      const turnDir = (r() < 0.5 ? 1 : -1) as 1 | -1;
      if (r() < 0.28 && this.walkable(other, cross, along + turnDir * 12)) {
        w.axis = other;
        w.line = cross;
        w.side = side;
        w.dir = turnDir;
        w.t = along;
      } else if (!this.walkable(w.axis, w.line, cross + w.dir * 14)) w.dir = -w.dir as 1 | -1;
      else if (!go()) { w.state = 'wait'; w.t = stop; }
    }
    if (!this.walkable(w.axis, w.line, w.t)) w.dir = -w.dir as 1 | -1;
    const [x, z] = this.point(w);
    const ease = Math.min(1, dt * 6);
    w.x += (x - w.x) * ease;
    w.z += (z - w.z) * ease;
    if (Math.abs(x - w.x) > 6 || Math.abs(z - w.z) > 6) { w.x = x; w.z = z; }
    w.yaw = turnTo(w.yaw, Math.atan2(w.axis === 'x' ? w.dir : 0, w.axis === 'z' ? w.dir : 0), dt * 8);
    w.phase += speed * dt * 3.6;

    // errands: into a shop, or a moment to stop and look
    if (!scared && r() < dt * 0.05) {
      const door = this.doorsNear(w.x, w.z).find((d) => Math.hypot(d.x - w.x, d.z - w.z) < 7);
      if (door) { w.state = 'in'; w.door = door; }
    } else if (!scared && r() < dt * 0.012) {
      w.state = 'idle';
      w.mood = r() < 0.5 ? 'queue' : 'photo';
      w.timer = 2 + r() * 4;
    }
  }

  private emerge(w: Walker, d: City['doors'][number]) {
    w.axis = d.nz ? 'x' : 'z';
    // the street this door opens on to
    const out = d.nz ? d.z + d.nz * 10 : d.x + d.nx * 10;
    w.line = d.nz ? Z0 + PITCH * Math.round((out - Z0) / PITCH) : Math.sign(out) * (RIVER_HALF + PITCH * Math.round((Math.abs(out) - RIVER_HALF) / PITCH));
    w.side = (d.nz ? Math.sign(d.z - w.line) : Math.sign(d.x - w.line)) >= 0 ? 1 : -1;
    w.t = d.nz ? d.x : d.z;
    w.dir = this.r() < 0.5 ? 1 : -1;
    w.x = d.x;
    w.z = d.z;
    w.door = d;
    w.state = 'out';
    w.grow = 0.05;
  }

  /** whether somebody this far off looks up as the hero goes by */
  private notices(dist: number, hero: Vector3) {
    const passing = this.heroSpeed > 13 && dist < 42 && hero.y < 55;
    const landed = this.heroSpeed < 6 && dist < 9 && hero.y < 6;
    return (passing || landed) && this.r() < 0.02;
  }

  // ---------------------------------------------------------------- everything

  private rescan(focus: Vector3) {
    const found: [number, number][] = [];
    const R = 110, reach = Math.ceil(R / CELL);
    const cx = Math.floor(focus.x / CELL), cz = Math.floor(focus.z / CELL);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      for (const n of this.grid.get(`${cx + i},${cz + j}`) ?? []) {
        const s = this.city.spots[n], d = Math.hypot(s.x - focus.x, s.z - focus.z);
        if (d < R) found.push([d, n]);
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    this.near = found.slice(0, this.spotCount).map((f) => f[1]);
  }

  private drawSpot(index: number, s: Spot, focus: Vector3, dt: number) {
    const t = this.clock + (index % 97) * 1.37;
    let x = s.x, z = s.z, yaw = s.yaw;
    let mood: Mood = s.act === 'stroll' ? 'walk' : s.act === 'sit' ? 'sit' : s.act;
    let clock = t, up = 0;
    if (s.act === 'stroll') {
      const rad = 2.5 + (index % 7) * 0.6, rate = (0.9 + (index % 5) * 0.12) / rad * (index % 2 ? 1 : -1);
      const a = this.clock * rate + index;
      x += Math.sin(a) * rad;
      z += Math.cos(a) * rad;
      yaw = a + (Math.PI / 2) * Math.sign(rate);
      clock = this.clock * Math.abs(rate) * rad * 3.6 + index;
    }
    let react = this.reactions.get(index);
    const dh = Math.hypot(x - focus.x, z - focus.z);
    const scared = this.panic && this.panic.y < 8 && Math.hypot(x - this.panic.x, z - this.panic.z) < 30;
    if (scared) {
      if (!react) this.reactions.set(index, (react = { mood: 'run', until: 0, cooldown: 0, dx: 0, dz: 0 }));
      const away = Math.atan2(x + react.dx - this.panic!.x, z + react.dz - this.panic!.z);
      const far = Math.hypot(react.dx, react.dz) > 26;
      if (!far) { react.dx += Math.sin(away) * 4 * dt; react.dz += Math.cos(away) * 4 * dt; }
      react.mood = 'run';
      react.until = this.clock + 4;
      mood = far ? 'watch' : 'run';
      yaw = far ? away + Math.PI : away;
      clock = this.clock * 14 + index;
    } else {
      if (s.act !== 'guitar' && s.act !== 'sax' && (!react || react.cooldown < this.clock) && this.notices(dh, focus)) {
        const k = this.r();
        this.reactions.set(index, (react = { mood: s.act === 'sit' ? 'sit' : k < 0.5 ? 'point' : k < 0.85 ? 'photo' : 'wave', until: this.clock + 2 + this.r() * 2.5, cooldown: this.clock + 20, dx: react?.dx ?? 0, dz: react?.dz ?? 0 }));
      }
      if (react) {
        // once the fright is over they drift back to where they were
        const home = Math.hypot(react.dx, react.dz);
        if (home > 0.05 && react.until < this.clock) {
          const k = Math.max(0, 1 - (1.2 * dt) / home);
          react.dx *= k;
          react.dz *= k;
          mood = 'walk';
          yaw = Math.atan2(-react.dx, -react.dz);
          clock = this.clock * 4.5 + index;
        } else if (react.until > this.clock && react.mood !== 'run') {
          mood = react.mood;
          if (mood !== 'sit') yaw = Math.atan2(focus.x - x, focus.z - z);
        }
      }
    }
    if (react) { x += react.dx; z += react.dz; }
    if (mood === 'point' || mood === 'photo' || mood === 'wave') up = clamp(Math.atan2(focus.y - 1.5, Math.max(dh, 2)), -0.2, 1.3);
    pose(this.pose, mood, clock, up);
    if (mood === 'sit' && react && react.until > this.clock) this.pose.headYaw = clamp(turnDelta(yaw, Math.atan2(focus.x - x, focus.z - z)), -1.2, 1.2);
    let look = this.looks.get(index);
    if (!look) this.looks.set(index, (look = lookFor(index + 1000)));
    this.crowd.draw(x, s.y, z, yaw, look, this.pose);
  }

  update(dt: number, focus: Vector3) {
    this.clock += dt;
    if (dt > 0) {
      const v = Math.hypot(focus.x - this.last.x, focus.y - this.last.y, focus.z - this.last.z) / dt;
      this.heroSpeed = v > 200 ? 0 : this.heroSpeed + (v - this.heroSpeed) * Math.min(1, dt * 6);
    }
    this.last.copy(focus);
    this.scan -= dt;
    if (this.scan <= 0) { this.scan = 0.4; this.rescan(focus); }
    this.sound.events.length = 0;
    this.crowd.begin();
    let close = 0;
    for (let i = 0; i < this.walkerCount; i++) {
      const w = this.walkers[i];
      if (w.t > 1e8 || Math.abs(w.x - focus.x) > 135 || Math.abs(w.z - focus.z) > 135) this.respawn(w, focus, this.clock < 1);
      if (w.t > 1e8) continue;
      this.stepWalker(w, dt, focus);
      if (w.t > 1e8) continue;
      const dh = Math.hypot(w.x - focus.x, w.z - focus.z);
      if (dh < 28 && focus.y < 20) close++;
      let mood: Mood = 'walk', t = w.phase, up = 0;
      if (w.state === 'wait') { mood = 'queue'; t = this.clock + i; }
      else if (w.state === 'idle') { mood = w.mood; t = this.clock + i; up = mood === 'photo' ? 0.5 : 0; }
      else if (w.state === 'react') { mood = w.mood; t = this.clock + i; up = clamp(Math.atan2(focus.y - 1.5, Math.max(dh, 2)), -0.2, 1.3); }
      else if (this.panic && w.speed && this.panic.y < 8 && dh < 45) mood = 'run';
      pose(this.pose, mood, t, up);
      const look = w.look, height = look.height;
      if (w.grow < 1) look.height = height * Math.max(0.05, w.grow);
      this.crowd.draw(w.x, 0, w.z, w.yaw, look, this.pose);
      look.height = height;
    }
    let music = 0;
    for (const index of this.near) {
      const s = this.city.spots[index];
      const d = Math.hypot(s.x - focus.x, s.z - focus.z, s.y - focus.y);
      if (d < 28) close++;
      if (s.act === 'guitar' || s.act === 'sax') {
        const level = Math.max(0, 1 - d / 55);
        if (level > music) { music = level; this.sound.instrument = s.act; }
      }
      this.drawSpot(index, s, focus, dt);
    }
    this.crowd.end();

    this.traffic.update(dt, focus);
    this.fairs.update(dt, focus);
    this.harbour.update(dt, focus);
    this.pigeons(dt, focus);

    const heard = (x: number, z: number, reach: number) => Math.max(0, 1 - Math.hypot(x - focus.x, z - focus.z, focus.y * 0.7) / reach);
    for (const e of this.traffic.sounds) {
      const level = heard(e.x, e.z, e.type === 'siren' ? 220 : 90);
      if (level > 0) this.sound.events.push({ type: e.type, level, x: e.x, z: e.z });
    }
    for (const h of this.harbour.horns) this.sound.events.push({ type: h.big ? 'bighorn' : 'horn', level: Math.max(0.05, heard(h.x, h.z, 420)), x: h.x, z: h.z });
    const air = Math.max(0, 1 - focus.y / 90);
    this.sound.traffic = this.traffic.noise(focus, 60);
    this.sound.crowd = Math.min(1, close / 40) * air;
    this.sound.water = clamp((150 - Math.abs(focus.x)) / 90, 0, 1) * Math.max(0, 1 - focus.y / 110);
    this.sound.fair = this.fairs.level(focus);
    this.sound.park = zoneAt(focus.x, focus.z)?.kind === 'park' ? air : 0;
    this.sound.music = music;
  }

  /** flocks that peck about on the pavement until something startles them */
  private pigeons(dt: number, focus: Vector3) {
    const r = this.r;
    const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), one = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0), forward = new Vector3(0, 0, 1);
    const flap = new Quaternion(), wq = new Quaternion(), at = new Vector3(), folded = new Vector3(0.35, 1, 0.8);
    this.flocks.forEach((f, k) => {
      if (Math.hypot(f.x - focus.x, f.z - focus.z) > 130 || f.flying > 7) {
        // settle somewhere new: a pavement not far off
        f.flying = 0;
        const along = r() < 0.5;
        const line = along ? Z0 + PITCH * Math.round((focus.z - Z0) / PITCH + (r() - 0.5) * 2) : Math.sign(focus.x || 1) * (RIVER_HALF + PITCH * Math.max(0, Math.round((Math.abs(focus.x) - RIVER_HALF) / PITCH + (r() - 0.5) * 2)));
        const off = (r() < 0.5 ? -1 : 1) * (7 + r() * 2), t = (along ? focus.x : focus.z) + (r() < 0.5 ? -1 : 1) * (18 + r() * 60);
        f.x = along ? t : line + off;
        f.z = along ? line + off : t;
        if (!this.walkable(along ? 'x' : 'z', line, t)) f.x = 1e9;
      }
      if (f.flying === 0) {
        const hit = (focus.y < 7 && Math.hypot(f.x - focus.x, f.z - focus.z) < 9) || (this.panic && Math.hypot(f.x - this.panic.x, f.z - this.panic.z) < 16);
        if (hit) {
          f.flying = 0.01;
          const a = Math.atan2(f.x - focus.x, f.z - focus.z);
          f.dx = Math.sin(a);
          f.dz = Math.cos(a);
          this.sound.events.push({ type: 'pigeons', level: 0.8, x: f.x, z: f.z });
        }
      } else f.flying += dt;
      for (let i = 0; i < FLOCK; i++) {
        const n = k * FLOCK + i, h = (n * 0.618) % 1, g = (n * 0.414) % 1;
        const t = f.flying;
        const spread = t * t * 0.9 + t * 2;
        const yaw = t > 0 ? Math.atan2(f.dx + (h - 0.5), f.dz + (g - 0.5)) : h * 6.28 + Math.sin(this.clock * 0.4 + n) * 1.4;
        p.set(f.x + (h - 0.5) * 3.4 + (f.dx + (h - 0.5) * 1.5) * spread, t > 0 ? t * (1.6 + g * 1.6) : 0, f.z + (g - 0.5) * 3.4 + (f.dz + (g - 0.5) * 1.5) * spread);
        if (f.x > 1e8) p.y = -100;
        q.setFromAxisAngle(up, yaw);
        this.birds.setMatrixAt(n, m.compose(p, q, one));
        const beat = t > 0 ? Math.sin(t * 24 + n) * 0.9 : -1.45;
        for (const s of [0, 1]) {
          flap.setFromAxisAngle(forward, s ? Math.PI - beat : beat);
          wq.copy(q).multiply(flap);
          this.wings.setMatrixAt(n * 2 + s, m.compose(at.set(p.x, p.y + 0.17, p.z), wq, t > 0 ? one : folded));
        }
      }
    });
    this.birds.instanceMatrix.needsUpdate = this.wings.instanceMatrix.needsUpdate = true;
  }
}

const turnDelta = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const turnTo = (from: number, to: number, k: number) => from + turnDelta(from, to) * Math.min(1, k);
