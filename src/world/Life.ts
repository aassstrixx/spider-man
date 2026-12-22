import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, InstancedMesh, Matrix4, MeshToonMaterial,
  Quaternion, Scene, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toonGradient } from '../fx/toon';
import { HALF_X, HALF_Z, PITCH, RIVER_HALF, STREET } from './layout';
import { rng } from '../core/math';

/** vertex shade: 1 = takes the instance colour, other values are fixed tones */
function shaded(parts: [BufferGeometry, string][]): BufferGeometry {
  return mergeGeometries(parts.map(([g, hex]) => {
    const n = g.toNonIndexed();
    n.deleteAttribute('uv');
    const c = new Color(hex);
    const col = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new BufferAttribute(col, 3));
    return n;
  }))!;
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);

interface Mover { line: number; axis: 'x' | 'z'; dir: 1 | -1; t: number; speed: number; lane: number; phase: number }

/** Traffic and pedestrians recycled around the player. */
export class Life {
  private cars: InstancedMesh;
  private wheels: InstancedMesh;
  private people: InstancedMesh;
  private legs: InstancedMesh;
  private carData: Mover[] = [];
  private pedData: Mover[] = [];
  private r = rng(99);
  /** pedestrians flee from fights */
  panic: Vector3 | null = null;
  private clock = 0;

  constructor(scene: Scene) {
    const mat = new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
    const car = shaded([
      [box(2, 0.62, 4.3, 0, 0.72, 0), '#ffffff'], [box(1.84, 0.56, 2.2, 0, 1.3, -0.25), '#ffffff'],
      [box(1.87, 0.4, 2.0, 0, 1.3, -0.25), '#223354'], [box(1.7, 0.42, 2.24, 0, 1.3, -0.25), '#223354'],
      [box(0.45, 0.18, 0.06, 0.65, 0.78, 2.16), '#fff6c8'], [box(0.45, 0.18, 0.06, -0.65, 0.78, 2.16), '#fff6c8'],
      [box(0.45, 0.16, 0.06, 0.65, 0.8, -2.16), '#ff3148'], [box(0.45, 0.16, 0.06, -0.65, 0.8, -2.16), '#ff3148'],
      [box(0.9, 0.2, 0.3, 0, 1.68, -0.25), '#fff2b0'],
    ]);
    const wheelParts: [BufferGeometry, string][] = [];
    for (const x of [-0.95, 0.95]) for (const z of [-1.35, 1.35]) wheelParts.push([new CylinderGeometry(0.4, 0.4, 0.3, 10).rotateZ(Math.PI / 2).translate(x, 0.4, z), '#15131f']);
    const person = shaded([
      [box(0.46, 0.66, 0.28, 0, 1.16, 0), '#ffffff'], [new SphereGeometry(0.17, 8, 6).translate(0, 1.68, 0), '#c98f6e'],
      [new SphereGeometry(0.18, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.71, -0.01), '#2b2030'],
      [box(0.12, 0.62, 0.14, 0.31, 1.16, 0), '#ffffff'], [box(0.12, 0.62, 0.14, -0.31, 1.16, 0), '#ffffff'],
    ]);
    const leg = shaded([[box(0.16, 0.84, 0.18, 0, -0.42, 0), '#2d2a48']]);
    this.cars = new InstancedMesh(car, mat, 90);
    this.wheels = new InstancedMesh(shaded(wheelParts), mat, 90);
    this.people = new InstancedMesh(person, mat, 140);
    this.legs = new InstancedMesh(leg, mat, 280);
    for (const m of [this.cars, this.wheels, this.people, this.legs]) { m.frustumCulled = false; scene.add(m); }
    this.cars.castShadow = this.people.castShadow = true;
    const c = new Color();
    const carColors = ['#ffcc1f', '#ffcc1f', '#ffcc1f', '#e2465c', '#3f7de0', '#e9e4d8', '#2fb59a', '#7a58c8'];
    const shirts = ['#ff6b8a', '#ffd166', '#06c2a4', '#7b6cff', '#f4f1e8', '#ff8c42', '#3f8efc', '#c04c8c'];
    for (let i = 0; i < 90; i++) {
      this.cars.setColorAt(i, c.set(carColors[(this.r() * carColors.length) | 0]));
      this.carData.push({ line: 0, axis: 'x', dir: 1, t: 1e9, speed: 0, lane: 0, phase: 0 });
    }
    for (let i = 0; i < 140; i++) {
      this.people.setColorAt(i, c.set(shirts[(this.r() * shirts.length) | 0]));
      this.pedData.push({ line: 0, axis: 'x', dir: 1, t: 1e9, speed: 0, lane: 0, phase: this.r() * 6 });
    }
  }

  setDensity(k: number) {
    this.cars.count = this.wheels.count = Math.round(90 * k);
    this.people.count = Math.round(140 * k);
    this.legs.count = this.people.count * 2;
  }

  private respawn(m: Mover, focus: Vector3, range: number, walking: boolean) {
    const r = this.r;
    m.axis = r() < 0.5 ? 'x' : 'z';
    m.dir = r() < 0.5 ? 1 : -1;
    if (m.axis === 'x') {
      // street running east-west at z = line
      const k = Math.round((focus.z + HALF_Z) / PITCH) + ((r() * 5) | 0) - 2;
      m.line = -HALF_Z + PITCH * Math.max(0, Math.min(HALF_Z * 2 / PITCH, k));
      m.t = focus.x + (r() - 0.5) * range * 2;
    } else {
      const bank = focus.x < 0 ? -1 : 1;
      const k = Math.round((Math.abs(focus.x) - RIVER_HALF) / PITCH) + ((r() * 5) | 0) - 2;
      m.line = bank * (RIVER_HALF + PITCH * Math.max(0, Math.min(8, k)));
      m.t = focus.z + (r() - 0.5) * range * 2;
    }
    if (walking) {
      m.speed = 1.1 + r() * 0.8;
      m.lane = (r() < 0.5 ? -1 : 1) * (STREET / 2 - 1.6 + r() * 1.1);
    } else {
      m.speed = 9 + r() * 6;
      // drive on the right
      m.lane = 2.1 + (r() < 0.5 ? 0 : 2.7);
    }
  }

  private valid(m: Mover) {
    const along = m.t;
    if (m.axis === 'x') return Math.abs(along) < HALF_X && Math.abs(along) > RIVER_HALF + 2;
    return Math.abs(along) < HALF_Z;
  }

  update(dt: number, focus: Vector3) {
    this.clock += dt;
    const mat = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(1, 1, 1), up = new Vector3(0, 1, 0);
    const pose = (m: Mover, lane: number) => {
      const dirAxis = m.axis === 'x' ? new Vector3(m.dir, 0, 0) : new Vector3(0, 0, m.dir);
      if (m.axis === 'x') p.set(m.t, 0, m.line + lane); else p.set(m.line + lane, 0, m.t);
      q.setFromAxisAngle(up, Math.atan2(dirAxis.x, dirAxis.z));
    };
    for (let i = 0; i < this.cars.count; i++) {
      const m = this.carData[i];
      m.t += m.speed * m.dir * dt;
      const along = m.axis === 'x' ? focus.x : focus.z;
      if (Math.abs(m.t - along) > 240 || !this.valid(m) || Math.abs(m.line - (m.axis === 'x' ? focus.z : focus.x)) > 260) this.respawn(m, focus, 220, false);
      pose(m, m.axis === 'x' ? m.lane * m.dir : -m.lane * m.dir);
      if (!this.valid(m)) p.y = -100;
      mat.compose(p, q, s);
      this.cars.setMatrixAt(i, mat);
      this.wheels.setMatrixAt(i, mat);
    }
    for (let i = 0; i < this.people.count; i++) {
      const m = this.pedData[i];
      let speed = m.speed;
      if (this.panic) {
        const px = m.axis === 'x' ? m.t : m.line + m.lane, pz = m.axis === 'x' ? m.line + m.lane : m.t;
        const d = Math.hypot(px - this.panic.x, pz - this.panic.z);
        if (d < 45 && this.panic.y < 8) {
          const away = (m.axis === 'x' ? px - this.panic.x : pz - this.panic.z) >= 0 ? 1 : -1;
          m.dir = away as 1 | -1;
          speed = 4.5;
        }
      }
      m.t += speed * m.dir * dt;
      const along = m.axis === 'x' ? focus.x : focus.z;
      if (Math.abs(m.t - along) > 140 || !this.valid(m) || Math.abs(m.line - (m.axis === 'x' ? focus.z : focus.x)) > 190) this.respawn(m, focus, 120, true);
      pose(m, m.lane);
      if (!this.valid(m)) p.y = -100;
      const step = this.clock * speed * 4 + m.phase;
      p.y += Math.abs(Math.sin(step)) * 0.05;
      mat.compose(p, q, s);
      this.people.setMatrixAt(i, mat);
      for (const side of [0, 1]) {
        const swing = Math.sin(step + side * Math.PI) * 0.55;
        const hip = new Vector3((side ? -1 : 1) * 0.12, 0.86, 0).applyQuaternion(q).add(p);
        const lq = q.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), swing));
        mat.compose(hip, lq, s);
        this.legs.setMatrixAt(i * 2 + side, mat);
      }
    }
    for (const m of [this.cars, this.wheels, this.people, this.legs]) m.instanceMatrix.needsUpdate = true;
  }
}
