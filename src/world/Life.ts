// The living city round the player: people at their spots (cafés, carts, the
// red steps), people on foot (walkers.ts) and the traffic (traffic.ts).
import type { Grapple } from '../traversal/Grapple';
import type { Birds } from './birds';
import type { Harbour } from './boats';
import { Color, Frustum, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { parkHeight } from './city/park';
import type { City, Spot } from './layout';
import { Crowd, lookFor, newPose, pose, type Look, type Mood } from './people';
import { depthFor, partMaterial, used } from './materials';
import { dog } from './props';
import { Traffic } from './traffic';
import { Walkers } from './walkers';
import { clamp, dist } from '../core/math';

export type CitySound = 'honk' | 'bus' | 'siren' | 'horn' | 'bighorn' | 'pigeons' | 'gasp';
/** what can be heard from where the player is */
export interface Soundscape {
  traffic: number; crowd: number; water: number; park: number;
  music: number; instrument: 'guitar' | 'sax';
  events: { type: CitySound; level: number; x: number; z: number }[];
}

const CAPACITY = 420;
const DOGS = 40;
const COATS = ['#c8903c', '#f0ead8', '#4a342a', '#1e1a1e', '#a86a3a', '#8a8684'].map((c) => new Color(c));

export class Life {
  private crowd: Crowd;
  private near: Spot[] = [];
  private looks = new WeakMap<Spot, Look>();
  private made = 0;
  private clock = 0;
  private scan = 0;
  private count = CAPACITY;
  private pose = newPose();
  private view = new Frustum();
  private viewAt = new Matrix4();
  private eye: PerspectiveCamera | null = null;
  private body = new Sphere();
  /** pedestrians flee from fights */
  panic: Vector3 | null = null;
  readonly sound: Soundscape = { traffic: 0, crowd: 0, water: 0, park: 0, music: 0, instrument: 'guitar', events: [] };
  readonly traffic = new Traffic();
  readonly walkers = new Walkers(CAPACITY - 90);

  hook(grapple: Grapple) { this.traffic.hook(grapple); }
  /** boats' horns are heard with the rest of the city (the boats belong to the world) */
  harbour: Harbour | null = null;
  /** and so is the clatter of pigeons getting up */
  birds: Birds | null = null;

  /** dogs out with their people */
  private dogs: InstancedMesh;
  private dogAt = { m: new Matrix4(), q: new Quaternion(), at: new Vector3(), one: new Vector3(1, 1, 1), up: new Vector3(0, 1, 0) };

  constructor(scene: Scene, private city: City) {
    this.crowd = new Crowd(scene, CAPACITY);
    this.dogs = new InstancedMesh(dog(false), partMaterial(), DOGS);
    this.dogs.frustumCulled = false;
    this.dogs.castShadow = true;
    this.dogs.setColorAt(0, COATS[0]);
    this.dogs.customDepthMaterial = depthFor(this.dogs);
    this.dogs.count = 0;
    scene.add(this.dogs);
  }

  private drawDog(x: number, y: number, z: number, yaw: number, coat: number) {
    const n = this.dogs.count;
    if (n >= DOGS) return;
    const { m, q, at, one, up } = this.dogAt;
    this.dogs.setMatrixAt(n, m.compose(at.set(x, y, z), q.setFromAxisAngle(up, yaw), one));
    this.dogs.setColorAt(n, COATS[coat % COATS.length]);
    this.dogs.count = n + 1;
  }

  private children = new WeakMap<Look, Look>();
  /** the same person made small */
  private child(of: Look, size: number): Look {
    let c = this.children.get(of);
    if (!c) this.children.set(of, (c = { ...of, height: of.height * size, umbrella: null }));
    return c;
  }

  setDensity(k: number) {
    this.count = Math.round(CAPACITY * k);
    this.walkers.capacity = Math.round((CAPACITY - 90) * k);
    this.traffic.setDensity(k);
  }

  /** somebody to be drawn: in view, or so close that their shadow or their image in a mirror may be */
  private seen(x: number, y: number, z: number): boolean {
    const eye = this.eye!.position;
    if (Math.abs(x - eye.x) < 30 && Math.abs(z - eye.z) < 30) return true;
    this.body.center.set(x, y + 1, z);
    this.body.radius = 2.5;
    return this.view.intersectsSphere(this.body);
  }

  update(dt: number, focus: Vector3, camera: PerspectiveCamera) {
    this.eye = camera;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.view.setFromProjectionMatrix(this.viewAt.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.clock += dt;
    this.traffic.update(dt, focus, { pos: focus, grounded: focus.y < 2 });
    this.sound.events.length = 0;
    for (const e of this.traffic.events) {
      const level = 1 - dist(e.x - focus.x, e.z - focus.z, focus.y) / 90;
      if (level > 0.05) this.sound.events.push({ ...e, level });
    }
    for (const e of this.harbour?.horns ?? []) this.sound.events.push({ ...e });
    for (const e of this.birds?.calls ?? []) this.sound.events.push({ ...e });
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.5;
      this.near = this.city.spots.filter((s) => Math.abs(s.x - focus.x) < 110 && Math.abs(s.z - focus.z) < 110);
    }
    this.walkers.update(dt, focus, this.panic);
    this.traffic.walkers = this.walkers.onRoad;
    this.crowd.begin();
    this.dogs.count = 0;
    for (const w of this.walkers.list) if (this.seen(w.x, 0, w.z)) this.crowd.draw(w.x, 0, w.z, w.yaw, w.look, pose(this.pose, w.mood, w.t, w.up));
    for (let i = 0, many = Math.min(this.near.length, this.count - this.walkers.list.length); i < many; i++) {
      const s = this.near[i];
      if (!s.walk && !this.seen(s.x, s.y, s.z)) continue;
      let look = this.looks.get(s);
      if (!look) this.looks.set(s, (look = lookFor(1000 + this.made++)));
      let mood: Mood = s.act === 'stroll' ? 'walk' : s.act, x = s.x, y = s.y, z = s.z, yaw = s.yaw, t = this.clock + Math.abs(s.x * 3.1 + s.z * 7.3) % 40;
      if (s.walk) {
        // up and down their stretch of the walk
        const [bx, by, bz] = s.walk, L = dist(bx - s.x, bz - s.z) || 1, pace = s.run ? 3.2 : 1.15;
        const u = ((t * pace) / L) % 2, k = u < 1 ? u : 2 - u;
        x += (bx - s.x) * k; z += (bz - s.z) * k; y += (by - s.y) * k;
        y = parkHeight(x, z) || y;
        if (u >= 1) yaw += Math.PI;
        mood = s.run ? 'run' : 'walk';
        t *= s.run ? 9 : 5.4;
        if (!this.seen(x, y, z)) continue;
      }
      pose(this.pose, mood, t);
      // heads turn after whoever swings past
      const d = dist(x - focus.x, z - focus.z);
      if (focus.y > 4 && d < 34) {
        const to = Math.atan2(focus.x - x, focus.z - z) - yaw;
        this.pose.headYaw = clamp(Math.atan2(Math.sin(to), Math.cos(to)), -1.2, 1.2);
        this.pose.headPitch = -clamp(Math.atan2(focus.y - 1.3, Math.max(d, 2)), 0, 0.9);
      }
      this.crowd.draw(x, y, z, yaw, s.size ? this.child(look, s.size) : look, this.pose);
      if (s.dog) {
        const coat = Math.abs(Math.round(s.x * 7 + s.z * 3));
        if (s.walk) {
          // at heel, a step ahead
          this.drawDog(x + Math.cos(yaw) * 0.6 + Math.sin(yaw) * 0.5, y + Math.abs(Math.sin(t * 1.3)) * 0.04, z - Math.sin(yaw) * 0.6 + Math.cos(yaw) * 0.5, yaw, coat);
        } else {
          // racing round in a ring
          const a = this.clock * 1.7 + coat, dx = x + Math.sin(a) * 2.6, dz = z + Math.cos(a) * 2.6;
          this.drawDog(dx, parkHeight(dx, dz) + Math.abs(Math.sin(this.clock * 11 + coat)) * 0.12, dz, a + Math.PI / 2, coat);
        }
      }
    }
    this.crowd.end();
    used(this.dogs);
    this.sound.traffic = Math.max(0, 1 - focus.y / 90);
    this.sound.crowd = Math.min(1, (this.near.length + this.walkers.list.length) / 90) * Math.max(0, 1 - focus.y / 90);
  }
}
