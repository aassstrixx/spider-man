// Timed flights through rings hung between the towers, with locally saved best times.
import {
  AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, Line3, Mesh, MeshBasicMaterial, TorusGeometry,
  Vector3, type Scene,
} from 'three';
import type { PlayerController } from '../character/PlayerController';
import type { CameraController } from '../camera/CameraController';
import type { EffectsManager } from '../fx/EffectsManager';
import type { AudioManager } from '../audio/AudioManager';

export interface Course { id: string; name: string; yaw: number; start: [number, number, number]; points: [number, number, number][] }

/** every ring hangs over a street, a junction or the river */
export const COURSES: Course[] = [
  {
    // down Sixth Avenue between its towers, then east along 42nd Street
    id: 'canyon', name: 'Каньон Шестой авеню', yaw: 0, start: [272, 95, -560],
    points: [[272, 62, -470], [272, 44, -390], [276, 58, -300], [272, 40, -200], [268, 52, -90], [272, 36, 4], [276, 58, 100], [284, 48, 230], [360, 44, 249], [470, 40, 249], [580, 60, 249]],
  },
  {
    // over the old stone bridge and back beneath its deck
    id: 'river', name: 'Бруклинский мост', yaw: 1.268, start: [1489, 80, 5399],
    points: [[1584, 62, 5428], [1694, 75, 5478], [1760, 62, 5459], [1868, 52, 5493], [1994, 58, 5525], [2120, 52, 5557], [2228, 62, 5591], [2331, 70, 5588], [2307, 40, 5528], [2142, 22, 5456], [1945, 30, 5415], [1764, 60, 5390]],
  },
  {
    id: 'neon', name: 'Огни Таймс-сквер', yaw: 0, start: [0, 80, -330],
    points: [[0, 52, -250], [2, 30, -160], [-2, 24, -60], [0, 34, 40], [0, 44, 150], [-100, 40, 164], [-230, 48, 164], [-276, 40, 60], [-276, 46, -60], [-180, 52, -154], [-60, 46, -154], [0, 56, -100]],
  },
];

const RADIUS = 6.5, COUNTDOWN = 2.4;
const KEY = 'broken-dimension.times.v1';

export interface CourseState {
  name: string; index: number; total: number; time: number; best: number | null;
  countdown: number; finished: boolean; record: boolean; target: Vector3;
}

export const formatTime = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;

export class CourseManager {
  private course: Course | null = null;
  private index = 0;
  private time = 0;
  private countdown = 0;
  private finished = false;
  private record = false;
  private prev = new Vector3();
  private rings: Group[];
  private flash: Mesh;
  private flashT = 1;
  private clock = 0;
  private bests: Record<string, number> = {};
  /** brightness of the screen flash on passing a ring */
  glow = 0;

  constructor(
    scene: Scene, private player: PlayerController, private camera: CameraController,
    private fx: EffectsManager, private audio: AudioManager, private onStart: () => void,
  ) {
    try { this.bests = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* storage may be unavailable */ }
    this.rings = [this.makeRing('#ffd36a', '#fff6d8', 1), this.makeRing('#6fe8ff', '#c8f8ff', 0.4)];
    for (const r of this.rings) scene.add(r);
    this.flash = new Mesh(new TorusGeometry(RADIUS, 0.6, 8, 48), new MeshBasicMaterial({ color: new Color('#fff0c0').multiplyScalar(2), transparent: true, blending: AdditiveBlending, depthWrite: false }));
    this.flash.visible = false;
    scene.add(this.flash);
  }

  /** a double hoop with a column of light above and below, readable from far off */
  private makeRing(outer: string, inner: string, strength: number): Group {
    const g = new Group();
    const solid = (c: string, k: number) => new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k), toneMapped: false, fog: false });
    const hoop = new Group();
    hoop.add(new Mesh(new TorusGeometry(RADIUS, 0.34, 8, 56), solid(outer, 0.6 + 1.3 * strength)));
    hoop.add(new Mesh(new TorusGeometry(RADIUS * 0.82, 0.09, 6, 56), solid(inner, 0.5 + strength)));
    for (let i = 0; i < 4; i++) {
      const tick = new Mesh(new TorusGeometry(RADIUS * 1.18, 0.16, 5, 8, 0.5), solid(outer, 0.5 + strength));
      tick.rotation.z = (i * Math.PI) / 2 + 0.55;
      hoop.add(tick);
    }
    const beam = new Mesh(new CylinderGeometry(0.9, 0.9, 260, 10, 1, true), new MeshBasicMaterial({
      color: outer, transparent: true, opacity: 0.2 * strength, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false,
    }));
    beam.position.y = 130 + RADIUS * 1.25;
    g.add(hoop, beam);
    g.visible = false;
    return g;
  }

  get active() { return !!this.course; }
  get id() { return this.course?.id ?? null; }
  best(id: string): number | null { return this.bests[id] ?? null; }

  get state(): CourseState | null {
    const c = this.course;
    if (!c) return null;
    return {
      name: c.name, index: this.index, total: c.points.length, time: this.time, best: this.best(c.id), countdown: this.countdown,
      finished: this.finished, record: this.record, target: this.point(Math.min(this.index, c.points.length - 1)),
    };
  }

  private point(i: number) { return new Vector3(...this.course!.points[i]); }

  start(id: string) {
    const course = COURSES.find((c) => c.id === id);
    if (!course) return;
    this.onStart();
    this.course = course;
    this.restart();
  }

  /** back to the line at once */
  restart() {
    const c = this.course;
    if (!c) return;
    const p = this.player;
    p.teleport(new Vector3(...c.start), c.yaw);
    p.mode = 'air';
    p.frozen = true;
    this.camera.snap(p);
    this.camera.pitch = 0.18;
    this.index = 0;
    this.time = 0;
    this.countdown = COUNTDOWN;
    this.finished = this.record = false;
    this.prev.copy(p.chest);
    this.place();
    this.audio.play('count');
  }

  stop() {
    if (!this.course) return;
    this.course = null;
    this.player.frozen = false;
    for (const r of this.rings) r.visible = false;
    this.flash.visible = false;
    this.glow = 0;
  }

  /** hang the next two rings, each facing along the route */
  private place() {
    const c = this.course!;
    this.rings.forEach((ring, k) => {
      const i = this.index + k;
      ring.visible = i < c.points.length;
      if (!ring.visible) return;
      const at = this.point(i);
      const from = i ? this.point(i - 1) : new Vector3(...c.start);
      ring.position.copy(at);
      ring.children[0].rotation.set(0, Math.atan2(at.x - from.x, at.z - from.z), 0);
    });
  }

  update(dt: number) {
    this.clock += dt;
    this.glow = Math.max(0, this.glow - dt * 3.5);
    if (this.flashT < 1) {
      this.flashT += dt * 2.6;
      this.flash.scale.setScalar(1 + this.flashT * 0.9);
      (this.flash.material as MeshBasicMaterial).opacity = Math.max(0, 1 - this.flashT);
      this.flash.visible = this.flashT < 1;
    }
    const c = this.course;
    if (!c) return;
    const p = this.player;
    // the hoops breathe, and swell with distance so they never shrink to nothing
    this.rings.forEach((ring, k) => {
      const far = Math.max(1, Math.min(2.6, ring.position.distanceTo(p.pos) / 110));
      const s = far * (k ? 0.85 : 1 + Math.sin(this.clock * 5) * 0.04);
      ring.children[0].scale.setScalar(s);
    });

    if (this.countdown > 0) {
      const before = Math.ceil(this.countdown / 0.8);
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.countdown = 0;
        p.frozen = false;
        p.launch(new Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw)).multiplyScalar(22).setY(7));
        this.audio.play('go');
      } else if (Math.ceil(this.countdown / 0.8) !== before) this.audio.play('count');
      this.prev.copy(p.chest);
      return;
    }
    if (this.finished) return;
    this.time += dt;
    const chest = p.chest, target = this.point(this.index);
    // test the whole step so that a fast pass is never missed
    const near = new Line3(this.prev, chest).closestPointToPoint(target, true, new Vector3());
    this.prev.copy(chest);
    if (near.distanceTo(target) > RADIUS + 1.5) return;
    this.flash.position.copy(target);
    this.flash.rotation.copy(this.rings[0].children[0].rotation);
    this.flashT = 0;
    this.glow = 1;
    this.fx.burst(target, '#ffe2a0', 46, 16, 0.32, 3, 0.7);
    this.camera.kick(4);
    this.index++;
    if (this.index >= c.points.length) {
      this.finished = true;
      const best = this.best(c.id);
      this.record = best === null || this.time < best;
      if (this.record) {
        this.bests[c.id] = +this.time.toFixed(3);
        try { localStorage.setItem(KEY, JSON.stringify(this.bests)); } catch { /* ignore */ }
      }
      this.audio.play('win');
    } else this.audio.play('checkpoint', this.index / c.points.length);
    this.place();
  }
}
