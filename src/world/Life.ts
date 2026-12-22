import {
  CapsuleGeometry, Color, InstancedMesh, Matrix4, MeshToonMaterial, Quaternion, Scene, SphereGeometry, Vector3,
} from 'three';
import { toonGradient } from '../fx/toon';
import { HALF_X, HALF_Z, PITCH, RIVER_HALF, STREET } from './layout';
import { rng } from '../core/math';
import { box, cyl, paint, sedanBody, wheels } from './vehicles';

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
    const car = paint([...sedanBody(), [box(0.9, 0.2, 0.3, 0, 1.78, -0.3), '#fff2b0']]);
    const person = paint([
      [new CapsuleGeometry(0.22, 0.4, 4, 10).scale(1, 1, 0.72).translate(0, 1.18, 0), '#ffffff'],
      [new SphereGeometry(0.155, 12, 10).translate(0, 1.7, 0), '#c98f6e'],
      [new SphereGeometry(0.17, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.7).rotateX(-0.25).translate(0, 1.72, -0.012), '#2b2030'],
      [cyl(0.065, 0.075, 0.1, 0, 1.55, 0, 8), '#c98f6e'],
      [new CapsuleGeometry(0.065, 0.5, 3, 8).rotateZ(0.12).translate(0.3, 1.1, 0), '#ffffff'],
      [new CapsuleGeometry(0.065, 0.5, 3, 8).rotateZ(-0.12).translate(-0.3, 1.1, 0), '#ffffff'],
    ]);
    const leg = paint([[new CapsuleGeometry(0.085, 0.64, 3, 8).translate(0, -0.4, 0), '#2d2a48'], [box(0.17, 0.1, 0.3, 0, -0.81, 0.06), '#17141f']]);
    this.cars = new InstancedMesh(car, mat, 90);
    this.wheels = new InstancedMesh(paint(wheels(1.4, -1.4)), mat, 90);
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
