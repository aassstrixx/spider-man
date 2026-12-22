import {
  AdditiveBlending, CapsuleGeometry, Color, CylinderGeometry, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, Scene,
  ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { partMaterial } from './materials';
import { HALF_X, HALF_Z, PITCH, RIVER_HALF, STREET } from './layout';
import { rng } from '../core/math';
import { box, cyl, paint, sedanBody, wheels, type Part } from './vehicles';

interface Mover { line: number; axis: 'x' | 'z'; dir: 1 | -1; t: number; speed: number; lane: number; phase: number }

/** Traffic and pedestrians recycled around the player. */
export class Life {
  private cars: InstancedMesh;
  private wheels: InstancedMesh;
  private beams: InstancedMesh;
  private people: InstancedMesh;
  private others: InstancedMesh;
  private legs: InstancedMesh;
  private carData: Mover[] = [];
  private pedData: Mover[] = [];
  private r = rng(99);
  /** pedestrians flee from fights */
  panic: Vector3 | null = null;
  private clock = 0;

  constructor(scene: Scene) {
    const mat = partMaterial();
    const car = paint([...sedanBody(), [box(0.9, 0.2, 0.3, 0, 1.8, -0.3), '#ffd870', 2.2]]);
    const skin = '#c98f6e', dark = '#241634';
    const head = (hair: string): Part[] => [
      [new SphereGeometry(0.15, 12, 10).scale(0.95, 1.08, 1).translate(0, 1.71, 0), skin],
      [new SphereGeometry(0.168, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.7).rotateX(-0.3).translate(0, 1.735, -0.014), hair],
      [cyl(0.06, 0.07, 0.1, 0, 1.56, 0, 8), skin],
    ];
    const arms = (z: number): Part[] => [-1, 1].flatMap((i) => [
      [new CapsuleGeometry(0.062, 0.48, 3, 8).rotateZ(i * 0.13).translate(i * 0.3, 1.17, z), '#d8d8d8'] as Part,
      [new SphereGeometry(0.05, 6, 5).translate(i * 0.35, 0.84, z), skin] as Part,
    ]);
    // a long coat with a scarf, or a short jacket with a hood and a backpack
    const coat = paint([
      [new CylinderGeometry(0.19, 0.31, 0.82, 10).scale(1, 1, 0.68).translate(0, 1.07, 0), '#ffffff'],
      [new SphereGeometry(0.2, 10, 8).scale(1.12, 0.6, 0.75).translate(0, 1.45, 0), '#ffffff'],
      [cyl(0.1, 0.12, 0.09, 0, 1.53, 0, 10), '#ffc23a', 0.3],
      ...head(dark), ...arms(0),
    ]);
    const hoodie = paint([
      [new CapsuleGeometry(0.215, 0.34, 4, 10).scale(1, 1, 0.74).translate(0, 1.21, 0), '#ffffff'],
      [new SphereGeometry(0.19, 10, 8).scale(1, 1.1, 1).translate(0, 1.7, -0.06), '#b0b0b0'],
      [box(0.32, 0.44, 0.17, 0, 1.22, -0.24), dark],
      [box(0.09, 0.14, 0.03, 0.29, 1.05, 0.2), '#9fe8ff', 1.8],     // a phone screen
      ...head('#3a1830'), ...arms(0.04),
    ]);
    const leg = paint([[new CapsuleGeometry(0.082, 0.66, 3, 8).translate(0, -0.4, 0), '#2a2058'], [box(0.16, 0.11, 0.29, 0, -0.81, 0.06), '#e8e0f0']]);
    this.cars = new InstancedMesh(car, mat, 90);
    this.wheels = new InstancedMesh(paint(wheels(1.4, -1.4)), mat, 90);
    this.beams = new InstancedMesh(new PlaneGeometry(9, 24).rotateX(-Math.PI / 2).translate(0, 0.06, 6), beamMaterial(), 90);
    this.people = new InstancedMesh(coat, mat, 70);
    this.others = new InstancedMesh(hoodie, mat, 70);
    this.legs = new InstancedMesh(leg, mat, 280);
    for (const m of [this.cars, this.wheels, this.beams, this.people, this.others, this.legs]) { m.frustumCulled = false; scene.add(m); }
    this.cars.castShadow = this.people.castShadow = this.others.castShadow = true;
    const c = new Color();
    const carColors = ['#ffb800', '#ffb800', '#ffb800', '#e8285a', '#1f6cf0', '#e4dcf8', '#10b49a', '#7a30d0'];
    const shirts = ['#ff3d72', '#ffc23a', '#0cd0b0', '#7a5cff', '#f4ecff', '#ff7a2a', '#2a94ff', '#d0309a'];
    for (let i = 0; i < 90; i++) {
      this.cars.setColorAt(i, c.set(carColors[(this.r() * carColors.length) | 0]));
      this.carData.push({ line: 0, axis: 'x', dir: 1, t: 1e9, speed: 0, lane: 0, phase: 0 });
    }
    for (let i = 0; i < 140; i++) {
      (i < 70 ? this.people : this.others).setColorAt(i % 70, c.set(shirts[(this.r() * shirts.length) | 0]));
      this.pedData.push({ line: 0, axis: 'x', dir: 1, t: 1e9, speed: 0, lane: 0, phase: this.r() * 6 });
    }
  }

  setDensity(k: number) {
    this.cars.count = this.wheels.count = this.beams.count = Math.round(90 * k);
    this.people.count = this.others.count = Math.round(70 * k);
    this.legs.count = this.people.count * 4;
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
      this.beams.setMatrixAt(i, mat);
    }
    for (let i = 0; i < this.people.count * 2; i++) {
      // the two silhouettes take turns
      const slot = i >> 1, body = i & 1 ? this.others : this.people;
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
      body.setMatrixAt(slot, mat);
      for (const side of [0, 1]) {
        const swing = Math.sin(step + side * Math.PI) * 0.55;
        const hip = new Vector3((side ? -1 : 1) * 0.12, 0.86, 0).applyQuaternion(q).add(p);
        const lq = q.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), swing));
        mat.compose(hip, lq, s);
        this.legs.setMatrixAt(i * 2 + side, mat);
      }
    }
    for (const m of [this.cars, this.wheels, this.beams, this.people, this.others, this.legs]) m.instanceMatrix.needsUpdate = true;
  }
}

/** headlight beams on the wet road ahead of a car and the red wash behind it */
function beamMaterial() {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: 'varying vec2 vP; varying float vDist; void main(){ vP = position.xz; vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `
      varying vec2 vP; varying float vDist;
      void main(){
        float ahead = vP.y - 2.2;
        float beam = 0.0;
        if (ahead > 0.0) {
          float spread = 0.25 + ahead * 0.13;
          beam = (exp(-pow((vP.x - 0.6) / spread, 2.0)) + exp(-pow((vP.x + 0.6) / spread, 2.0))) * exp(-ahead / 5.5) * smoothstep(0.0, 1.0, ahead);
        }
        float behind = -2.2 - vP.y;
        float tail = behind > 0.0 ? exp(-behind / 1.3) * exp(-vP.x * vP.x / 0.9) : 0.0;
        vec3 col = vec3(1.0, 0.72, 0.4) * beam * 0.34 + vec3(1.0, 0.03, 0.12) * tail * 0.5;
        gl_FragColor = vec4(col * (1.0 - smoothstep(140.0, 300.0, vDist)), 1.0);
      }`,
  });
}
