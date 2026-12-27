// Road traffic around the player: cars, taxis, vans, buses, lorries and police.
// They keep their distance, stop at red lights and for whoever stands in the
// road, turn at corners, pull in at bus stops, and sound their horns.
import {
  AdditiveBlending, BoxGeometry, CircleGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry,
  Quaternion, ShaderMaterial, SphereGeometry, Vector3, type BufferGeometry, type Scene,
} from 'three';
import { partMaterial } from './materials';
import { carsAllowed, oneWay, streetKind } from './streets';
import {
  BRIDGE2_Z, BRIDGE_Y, BRIDGE_Z, HALF_X, HALF_Z, PITCH, RAIL_X, RIVER_HALF, ZONES, Z0, type City,
} from './layout';
import { rng } from '../core/math';
import type { Grapple } from '../traversal/Grapple';
import { skyUniform, GLSL_SKY } from './sky';
import { box, cyl, paint, sedanBody, vanBody, wheels, type Part } from './vehicles';

export type Axis = 'x' | 'z';
/** length of a full round of the lights, and when each direction has green */
export const CYCLE = 24;

/** the state of the lights at the crossing of lines (x, z) for traffic moving along `axis`: 0 red, 1 amber, 2 green */
export function signal(t: number, x: number, z: number, axis: Axis): 0 | 1 | 2 {
  const offset = (Math.round((x + HALF_X) / PITCH) * 3 + Math.round((z + HALF_Z) / PITCH) * 5) % CYCLE;
  const k = (t + offset + (axis === 'z' ? CYCLE / 2 : 0)) % CYCLE;
  return k < 9.5 ? 2 : k < 11.5 ? 1 : 0;
}

/** the positions, along a street running on `axis`, of the streets that cross it */
export function nextCross(axis: Axis, t: number, dir: number): number {
  if (axis === 'z') {
    const k = (t - Z0) / PITCH;
    return Z0 + PITCH * (dir > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1);
  }
  // across the river the grid is mirrored: lines at plus and minus (80 + 80k)
  const s = Math.sign(t) || dir, k = (Math.abs(t) - RIVER_HALF) / PITCH;
  if (k <= 1e-6 && dir * s < 0) return -s * RIVER_HALF;
  if (k < 0) return s * RIVER_HALF;
  return s * (RIVER_HALF + PITCH * (dir * s > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1));
}

const onBridge = (line: number) => line === BRIDGE_Z || line === BRIDGE2_Z;
/** height of the road on a line: the bridges climb over the quays */
export function roadHeight(axis: Axis, line: number, t: number): number {
  if (axis !== 'x' || !onBridge(line)) return 0;
  const a = Math.abs(t);
  return a <= RIVER_HALF + 6 ? BRIDGE_Y : a < RIVER_HALF + 76 ? (BRIDGE_Y * (RIVER_HALF + 76 - a)) / 70 : 0;
}

/** whether a street actually exists at this point */
export function roadAt(axis: Axis, line: number, t: number): boolean {
  const x = axis === 'x' ? t : line, z = axis === 'x' ? line : t;
  if (Math.abs(x) > HALF_X + 1 || Math.abs(z) > HALF_Z + 1) return false;
  if (axis === 'x' && !onBridge(line) && Math.abs(t) < RIVER_HALF - 4) return false;
  // squares, markets and the river walk are closed to cars, though their crossings are not
  const past = axis === 'z' ? t - Z0 : Math.abs(t) - RIVER_HALF;
  if (Math.abs(past - PITCH * Math.round(past / PITCH)) > 9.5 && !carsAllowed(streetKind(axis, line, t))) return false;
  return !ZONES.some((q) => x > q.x0 + 6 && x < q.x1 - 6 && z > q.z0 + 6 && z < q.z1 - 6);
}

export interface Vehicle {
  type: number; axis: Axis; line: number; dir: 1 | -1; t: number; v: number; cruise: number;
  /** what is drawn, which eases after the simulation so that corners are round */
  x: number; z: number; yaw: number; y: number; pitch: number;
  stopped: number; waited: number; decided: number; turn: -1 | 0 | 1;
}

export type TrafficSound = { type: 'honk' | 'bus' | 'siren'; x: number; z: number };

const LANE = 2.3;
const POOL = 170;
/** types: 0 saloon, 1 van, 2 bus, 3 lorry, 4 police */
const BUS = 2, TRUCK = 3, POLICE = 4;
const LENGTH = [4.5, 4.8, 10.5, 8, 4.5];
/** share of the traffic that each type makes up */
const MIX = [0.66, 0.14, 0.09, 0.085, 0.025];

function busBody(): BufferGeometry {
  const parts: Part[] = [
    [box(2.45, 2.3, 10.2, 0, 1.75, 0), '#ffffff'], [box(2.3, 0.18, 9.8, 0, 2.99, 0), '#c8ccd4'], [box(2.48, 0.4, 10.22, 0, 0.62, 0), '#1c1c28'],
    [box(2.47, 0.16, 10.22, 0, 1.45, 0), '#c8a030'],
    [box(2.2, 0.9, 0.06, 0, 2.15, 5.11), '#202c4a', 0.15], [box(1.5, 0.26, 0.07, 0, 2.74, 5.11), '#ffb040', 2],
    [box(0.45, 0.16, 0.08, 0.8, 0.85, 5.12), '#fff0c0', 3.4], [box(0.45, 0.16, 0.08, -0.8, 0.85, 5.12), '#fff0c0', 3.4],
    [box(0.3, 0.2, 0.08, 0.95, 1, -5.12), '#ff1638', 3], [box(0.3, 0.2, 0.08, -0.95, 1, -5.12), '#ff1638', 3],
  ];
  for (let i = 0; i < 9; i++) for (const s of [-1.232, 1.232]) {
    parts.push([box(0.02, 0.86, 0.9, s, 2.16, -4.2 + i * 1.03), '#ffe4b4', 0.75]);
    // heads of the people aboard
    if ((i * 7 + (s > 0 ? 3 : 0)) % 5 < 3) parts.push([box(0.03, 0.3, 0.24, s * 1.006, 1.92, -4.2 + i * 1.03), '#2a1c20'], [box(0.03, 0.22, 0.42, s * 1.006, 1.74, -4.2 + i * 1.03), '#2a1c20']);
  }
  parts.push(...wheels(3.4, -3.3, 1.12, 0.5));
  return paint(parts);
}

function truckBody(): BufferGeometry {
  return paint([
    [box(2.2, 1.9, 1.9, 0, 1.55, 2.9), '#ffffff'], [box(2.14, 0.7, 0.05, 0, 1.95, 3.87), '#202c4a', 0.12], [box(2.4, 2.5, 5.4, 0, 2.05, -1), '#b8b4ac'],
    [box(2.42, 0.5, 5.42, 0, 2.2, -1), '#ffffff'], [box(2.3, 0.35, 7.6, 0, 0.72, 0), '#1c1c28'],
    [box(0.4, 0.16, 0.08, 0.7, 0.9, 3.88), '#fff0c0', 3.4], [box(0.4, 0.16, 0.08, -0.7, 0.9, 3.88), '#fff0c0', 3.4],
    [box(0.28, 0.18, 0.08, 1, 0.9, -3.72), '#ff1638', 3], [box(0.28, 0.18, 0.08, -1, 0.9, -3.72), '#ff1638', 3],
    ...[-1.15, 1.15].flatMap((x) => [-2.6, 0, 2.6].map((z) => [box(0.04, 0.1, 0.16, x * 1.05, 0.95, z), '#ffa030', 2.4] as Part)),
    ...wheels(2.8, -2.4, 1.05, 0.5),
  ]);
}

export class Traffic {
  readonly list: Vehicle[] = [];
  readonly sounds: TrafficSound[] = [];
  private meshes: InstancedMesh[];
  private beams: InstancedMesh;
  private flashers: InstancedMesh[];
  private pools: InstancedMesh[];
  private posts: InstancedMesh;
  private bulbs: InstancedMesh;
  private r = rng(99);
  private count = POOL;
  private paints: Color[] = [];
  private clock = 0;
  private signalTimer = 0;

  constructor(scene: Scene, private city: City) {
    const mat = partMaterial();
    const geos = [
      paint([...sedanBody(), ...wheels(1.4, -1.4)]),
      paint([...vanBody(), ...wheels(1.55, -1.5, 0.95)]),
      busBody(), truckBody(),
      paint([...sedanBody(), ...wheels(1.4, -1.4), [box(1.98, 0.3, 2.2, 0, 0.82, -0.2), '#14182c'], [box(1.3, 0.1, 0.36, 0, 1.8, -0.35), '#d8d8e0']]),
    ];
    this.meshes = geos.map((g) => {
      const mesh = new InstancedMesh(g, mat, POOL);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.setColorAt(0, new Color());
      scene.add(mesh);
      return mesh;
    });
    this.beams = new InstancedMesh(new PlaneGeometry(9, 24).rotateX(-Math.PI / 2).translate(0, 0.06, 6), beamMaterial(), POOL);
    this.beams.frustumCulled = false;
    scene.add(this.beams);
    // the police lights: two lamps that take turns, each with its wash on the road
    const flashing = (color: Color) => new MeshBasicMaterial({ color, toneMapped: false });
    this.flashers = [new Color(4, 0.1, 0.15), new Color(0.15, 0.35, 4)].map((c, i) => {
      const mesh = new InstancedMesh(new BoxGeometry(0.5, 0.18, 0.3).translate(i ? -0.35 : 0.35, 1.93, -0.35), flashing(c), 12);
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    this.pools = [new Color(0.16, 0.008, 0.012), new Color(0.01, 0.025, 0.2)].map((c) => {
      const mesh = new InstancedMesh(new CircleGeometry(6, 20).rotateX(-Math.PI / 2).translate(0, 0.09, 0),
        new MeshBasicMaterial({ color: c, blending: AdditiveBlending, transparent: true, depthWrite: false }), 12);
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    this.posts = new InstancedMesh(paint([[cyl(0.09, 0.12, 4.6, 0, 2.3, 0, 8), '#1c1c24'], [box(0.34, 0.96, 0.34, 0, 4.9, 0), '#2a2a20']]), mat, 256);
    this.bulbs = new InstancedMesh(new SphereGeometry(0.11, 6, 4), new MeshBasicMaterial({ toneMapped: false }), 256 * 2 * 3);
    for (const m of [this.posts, this.bulbs]) { m.frustumCulled = false; scene.add(m); }
    this.bulbs.setColorAt(0, new Color());

    const carColors = ['#c89410', '#c89410', '#c89410', '#8a1c28', '#1c3a7a', '#c4c4cc', '#14584a', '#181820', '#5a5a64', '#e8e4dc'];
    for (let i = 0; i < POOL; i++) {
      let t = (i * 0.618034) % 1, type = 0;
      while (t > MIX[type] && type < MIX.length - 1) t -= MIX[type++];
      this.list.push({ type, axis: 'x', line: 0, dir: 1, t: 1e9, v: 0, cruise: 8, x: 0, y: -100, z: 0, yaw: 0, pitch: 0, stopped: 0, waited: 0, decided: 1e9, turn: 0 });
      this.paints.push(new Color(type === BUS ? (i % 2 ? '#1c5a8a' : '#8a2a2a') : type === TRUCK ? carColors[(this.r() * carColors.length) | 0] : type === POLICE ? '#e8e8f0' : carColors[(this.r() * carColors.length) | 0]));
    }
  }

  setDensity(k: number) { this.count = Math.round(POOL * k); }

  /** every vehicle on the road, and the posts of the traffic lights */
  hook(grapple: Grapple) {
    const q = new Quaternion(), tilt = new Quaternion(), p = new Vector3(), one = new Vector3(1, 1, 1);
    const up = new Vector3(0, 1, 0), right = new Vector3(1, 0, 0);
    this.list.forEach((c, i) => grapple.moving({
      geometry: this.meshes[c.type].geometry,
      matrix: (out) => {
        if (i >= this.count || c.t > 1e8) return false;
        q.setFromAxisAngle(up, c.yaw).multiply(tilt.setFromAxisAngle(right, c.pitch));
        out.compose(p.set(c.x, c.y, c.z), q, one);
        return true;
      },
    }));
    for (let x = -HALF_X; x <= HALF_X; x += PITCH) for (let z = Z0; z <= HALF_Z; z += PITCH) {
      const cx = Math.sign(x || 1) * (RIVER_HALF + PITCH * Math.max(0, Math.round((Math.abs(x) - RIVER_HALF) / PITCH)));
      if (!roadAt('z', cx, z) || !roadAt('x', z, cx)) continue;
      for (const s of [-1, 1]) {
        if (cx === RAIL_X && s < 0) continue;
        grapple.wire(new Vector3(cx + s * 7, 0, z + s * 7), new Vector3(cx + s * 7, 5.4, z + s * 7), 0.12);
      }
    }
  }

  private respawn(c: Vehicle, focus: Vector3, near: boolean) {
    const r = this.r;
    for (let tries = 0; tries < 8; tries++) {
      const axis: Axis = r() < 0.5 ? 'x' : 'z', dir = r() < 0.5 ? 1 : -1;
      let line: number, t: number;
      const spread = (r() - 0.5) * 520;
      if (axis === 'x') {
        line = Z0 + PITCH * (Math.round((focus.z - Z0) / PITCH) + ((r() * 6) | 0) - 3);
        t = focus.x + spread;
      } else {
        const bank = focus.x + (r() - 0.5) * 260 < 0 ? -1 : 1;
        line = bank * (RIVER_HALF + PITCH * Math.max(0, Math.round((Math.abs(focus.x) - RIVER_HALF) / PITCH) + ((r() * 6) | 0) - 3));
        t = focus.z + spread;
      }
      // away from the player, so that nothing appears out of thin air nearby
      if (!near && Math.hypot((axis === 'x' ? t : line) - focus.x, (axis === 'x' ? line : t) - focus.z) < 120) continue;
      if (oneWay(axis, line) === -dir || !carsAllowed(streetKind(axis, line, t)) || !roadAt(axis, line, t) || this.list.some((o) => o !== c && o.axis === axis && o.line === line && o.dir === dir && Math.abs(o.t - t) < 14)) continue;
      Object.assign(c, { axis, dir, line, t, cruise: (c.type === BUS || c.type === TRUCK ? 7 : 9) + r() * 4, stopped: 0, waited: 0, decided: 1e9, turn: 0 });
      c.v = c.cruise * 0.7;
      this.place(c);
      return;
    }
    c.t = 1e9;
    c.y = -100;
  }

  /** the point in the lane that a vehicle is at (traffic keeps to the right) */
  private lanePoint(c: Vehicle): [number, number] {
    return c.axis === 'x' ? [c.t, c.line + c.dir * LANE] : [c.line - c.dir * LANE, c.t];
  }
  private place(c: Vehicle) {
    [c.x, c.z] = this.lanePoint(c);
    c.yaw = Math.atan2(c.axis === 'x' ? c.dir : 0, c.axis === 'z' ? c.dir : 0);
    c.y = roadHeight(c.axis, c.line, c.t);
  }

  /** choose whether to go straight on, or which way to turn, at the crossing ahead */
  private choose(c: Vehicle, cross: number) {
    c.decided = cross;
    const straight = roadAt(c.axis, c.line, cross + c.dir * 24);
    const other: Axis = c.axis === 'x' ? 'z' : 'x';
    // heading after turning right or left, as a direction along the other axis
    const ways = ([1, -1] as const).map((turn) => ({ turn, dir: (c.axis === 'x' ? c.dir * turn : -c.dir * turn) as 1 | -1 }))
      .filter((w) => oneWay(other, cross) !== -w.dir && roadAt(other, cross, c.line + w.dir * 24) && !(c.axis === 'x' && onBridge(c.line) && Math.abs(cross) <= RIVER_HALF));
    if (straight && (this.r() < 0.74 || !ways.length)) c.turn = 0;
    else c.turn = ways.length ? ways[(this.r() * ways.length) | 0].turn : 0;
    if (!straight && !ways.length) { c.turn = 0; c.decided = -1e9; }
  }

  update(dt: number, focus: Vector3) {
    this.clock += dt;
    this.sounds.length = 0;
    const t = this.clock;
    // queues: vehicles sorted along each lane so each can see the one in front
    const lanes = new Map<string, Vehicle[]>();
    for (let i = 0; i < this.count; i++) {
      const c = this.list[i];
      const [x, z] = c.t > 1e8 ? [1e9, 1e9] : this.lanePoint(c);
      if (c.t > 1e8 || Math.abs(x - focus.x) > 290 || Math.abs(z - focus.z) > 290 || c.waited > 40) this.respawn(c, focus, this.clock < 2);
      if (c.t > 1e8) continue;
      const key = `${c.axis}${c.line},${c.dir}`;
      let lane = lanes.get(key);
      if (!lane) lanes.set(key, (lane = []));
      lane.push(c);
    }
    for (const lane of lanes.values()) lane.sort((a, b) => (b.t - a.t) * a.dir);

    for (const lane of lanes.values()) lane.forEach((c, k) => {
      let target = c.cruise;
      const limit = (gap: number) => { target = Math.min(target, gap <= 0 ? 0 : Math.sqrt(2 * 5 * gap)); };
      const ahead = lane[k - 1];
      if (ahead) limit((ahead.t - c.t) * c.dir - (LENGTH[c.type] + LENGTH[ahead.type]) / 2 - 1.6);
      const cross = nextCross(c.axis, c.t - c.dir * 3, c.dir);
      const dist = (cross - c.t) * c.dir;
      const elevated = roadHeight(c.axis, c.line, c.t) > 1;
      if (!elevated) {
        if (dist < 34 && c.decided !== cross) this.choose(c, cross);
        const [sx, sz] = c.axis === 'x' ? [cross, c.line] : [c.line, cross];
        const light = signal(t, sx, sz, c.axis);
        const stop = dist - 7.4 - LENGTH[c.type] / 2;
        if (light !== 2 && stop > -1 && (light === 0 || stop > 5)) limit(stop);
        // turning: swing into the other street where the two lanes meet
        if (c.turn !== 0 && c.decided === cross) {
          const at = cross + c.dir * (c.turn > 0 ? -LANE : LANE);
          if ((c.t - at) * c.dir >= 0) {
            const dir = (c.axis === 'x' ? c.dir * c.turn : -c.dir * c.turn) as 1 | -1;
            const along = c.axis === 'x' ? c.line + c.dir * LANE : c.line - c.dir * LANE;
            c.axis = c.axis === 'x' ? 'z' : 'x';
            c.line = cross;
            c.dir = dir;
            c.t = along;
            c.turn = 0;
            c.decided = nextCross(c.axis, c.t - c.dir * 3, c.dir);
          }
        }
        // somebody (the hero) standing in the road ahead
        const [x, z] = this.lanePoint(c);
        const hx = c.axis === 'x' ? (focus.x - x) * c.dir : (focus.z - z) * c.dir;
        const side = c.axis === 'x' ? focus.z - z : focus.x - x;
        if (focus.y < 2.5 && Math.abs(side) < 2.2 && hx > 0 && hx < 16) {
          limit(hx - LENGTH[c.type] / 2 - 1.5);
          if (c.v < 0.6 && c.stopped <= 0 && this.r() < dt * 0.9) this.sounds.push({ type: 'honk', x, z });
        }
        if (c.type === BUS && c.stopped <= 0) {
          for (const s of this.city.stops) {
            if (Math.abs(s.x - x) > 9 || Math.abs(s.z - z) > 9 || c.waited < 0) continue;
            const d = c.axis === 'x' ? (s.x - x) * c.dir : (s.z - z) * c.dir;
            if (d > 0 && d < 1.5) { c.stopped = 6; c.waited = -30; this.sounds.push({ type: 'bus', x, z }); }
          }
        }
      }
      // a car held up for a long time loses patience
      if (c.v < 0.3 && c.stopped <= 0) {
        c.waited = Math.max(c.waited, 0) + dt;
        if (c.waited > 14 && this.r() < dt * 0.12) this.sounds.push({ type: 'honk', x: c.x, z: c.z });
      } else if (c.waited > 0) c.waited = 0;
      else if (c.waited < 0) c.waited += dt;
      if (c.stopped > 0) { c.stopped -= dt; target = 0; }
      c.v += Math.max(-14 * dt, Math.min(4 * dt, target - c.v));
      c.v = Math.max(0, c.v);
      c.t += c.v * c.dir * dt;
      if (c.turn === 0 && !roadAt(c.axis, c.line, c.t + c.dir * 4)) c.t = 1e9;
    });

    this.write(dt);
    this.lights(dt, focus);
  }

  private write(dt: number) {
    const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), one = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0), right = new Vector3(1, 0, 0);
    const tilt = new Quaternion();
    const n = [0, 0, 0, 0, 0];
    let beam = 0, police = 0;
    const flash = Math.floor(this.clock * 5) % 2;
    const ease = 1 - Math.exp(-9 * dt);
    for (let i = 0; i < this.count; i++) {
      const c = this.list[i];
      if (c.t > 1e8) continue;
      const [x, z] = this.lanePoint(c);
      const yaw = Math.atan2(c.axis === 'x' ? c.dir : 0, c.axis === 'z' ? c.dir : 0);
      if (Math.abs(x - c.x) > 8 || Math.abs(z - c.z) > 8) this.place(c);
      c.x += (x - c.x) * ease;
      c.z += (z - c.z) * ease;
      c.yaw += Math.atan2(Math.sin(yaw - c.yaw), Math.cos(yaw - c.yaw)) * ease;
      c.y = roadHeight(c.axis, c.line, c.t);
      c.pitch = -Math.atan2(roadHeight(c.axis, c.line, c.t + c.dir * 2) - roadHeight(c.axis, c.line, c.t - c.dir * 2), 4);
      q.setFromAxisAngle(up, c.yaw).multiply(tilt.setFromAxisAngle(right, c.pitch));
      m.compose(p.set(c.x, c.y, c.z), q, one);
      const mesh = this.meshes[c.type];
      mesh.setMatrixAt(n[c.type], m);
      mesh.setColorAt(n[c.type]++, this.paints[i]);
      this.beams.setMatrixAt(beam++, m);
      if (c.type === POLICE && police < 12) {
        for (const k of [0, 1]) {
          const on = k === flash;
          this.flashers[k].setMatrixAt(police, on ? m : m.clone().setPosition(0, -100, 0));
          this.pools[k].setMatrixAt(police, on ? m : m.clone().setPosition(0, -100, 0));
        }
        if (this.r() < dt * 0.012) this.sounds.push({ type: 'siren', x: c.x, z: c.z });
        police++;
      }
    }
    this.meshes.forEach((mesh, k) => {
      mesh.count = n[k];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    this.beams.count = beam;
    this.beams.instanceMatrix.needsUpdate = true;
    for (const mesh of [...this.flashers, ...this.pools]) {
      mesh.count = police;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** traffic lights on the corners of the crossings near the player */
  private lights(dt: number, focus: Vector3) {
    this.signalTimer -= dt;
    if (this.signalTimer > 0) return;
    this.signalTimer = 0.25;
    const m = new Matrix4(), c = new Color();
    let posts = 0, bulbs = 0;
    const colors = [new Color(3.4, 0.12, 0.16), new Color(3, 1.7, 0.1), new Color(0.1, 3, 1.5)];
    const dim = new Color(0.02, 0.02, 0.02);
    const iz = Math.round((focus.z - Z0) / PITCH);
    const k0 = Math.round((Math.abs(focus.x) - RIVER_HALF) / PITCH);
    for (const bank of [-1, 1]) for (let dk = -2; dk <= 2; dk++) for (let dz = -2; dz <= 2; dz++) {
      const x = bank * (RIVER_HALF + PITCH * Math.max(0, k0 + dk)), z = Z0 + PITCH * (iz + dz);
      if (k0 + dk < 0 || Math.abs(x - focus.x) > 200 || !roadAt('z', x, z) || !roadAt('x', z, x)) continue;
      // two posts per crossing, on opposite corners, each facing both streets
      for (const s of [-1, 1]) {
        const px = x + s * 7, pz = z + s * 7;
        if (posts >= 256 || (x === RAIL_X && s < 0)) continue;
        this.posts.setMatrixAt(posts++, m.makeTranslation(px, 0, pz));
        for (const axis of ['x', 'z'] as const) {
          const state = signal(this.clock, x, z, axis);
          for (let lamp = 0; lamp < 3; lamp++) {
            const face = 0.19;
            this.bulbs.setMatrixAt(bulbs, m.makeTranslation(px - (axis === 'x' ? s * face : 0), 5.2 - lamp * 0.3, pz - (axis === 'z' ? s * face : 0)));
            this.bulbs.setColorAt(bulbs++, c.copy(state === lamp ? colors[lamp] : dim));
          }
        }
      }
    }
    this.posts.count = posts;
    this.bulbs.count = bulbs;
    this.posts.instanceMatrix.needsUpdate = this.bulbs.instanceMatrix.needsUpdate = true;
    if (this.bulbs.instanceColor) this.bulbs.instanceColor.needsUpdate = true;
  }

  /** moving vehicles within `radius`, for the sound of the street */
  noise(focus: Vector3, radius = 45): number {
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const c = this.list[i];
      if (c.t > 1e8) continue;
      const d = Math.hypot(c.x - focus.x, c.y - focus.y, c.z - focus.z);
      if (d < radius) n += (1 - d / radius) * (0.35 + c.v / 14);
    }
    return Math.min(1, n / 4);
  }
}

/** headlight beams on the road ahead of a car and the red wash behind it */
function beamMaterial() {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
    uniforms: { uSky: skyUniform },
    vertexShader: 'varying vec2 vP; varying float vDist; void main(){ vP = position.xz; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `
      varying vec2 vP; varying float vDist;
      ${GLSL_SKY}
      void main(){
        float ahead = vP.y - 2.4;
        float beam = 0.0;
        if (ahead > 0.0) {
          float spread = 0.25 + ahead * 0.13;
          beam = (exp(-pow((vP.x - 0.6) / spread, 2.0)) + exp(-pow((vP.x + 0.6) / spread, 2.0))) * exp(-ahead / 5.5) * smoothstep(0.0, 1.0, ahead);
        }
        float behind = -2.4 - vP.y;
        float tail = behind > 0.0 ? exp(-behind / 1.1) * exp(-vP.x * vP.x / 0.9) : 0.0;
        vec3 col = vec3(1.0, 0.76, 0.46) * beam * 0.26 + vec3(1.0, 0.03, 0.08) * tail * 0.28;
        gl_FragColor = vec4(col * (1.0 - smoothstep(110.0, 260.0, vDist)) * max(NIGHT, FOGGY * 0.7), 1.0);
      }`,
  });
}
