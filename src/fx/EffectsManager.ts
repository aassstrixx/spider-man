import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide,
  DynamicDrawUsage, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Points, RingGeometry, Scene,
  ShaderMaterial, Vector3,
} from 'three';
import type { Quality } from '../core/Settings';
import { SpeedFX } from './SpeedFX';
import { WebStrands } from './WebStrand';
import { PerchMarker } from './PerchMarker';

const MAX = 900;

/** Particles, lightning, shockwaves, the silk lines, speed in the air and the wing fabric. */
export class EffectsManager {
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private max = new Float32Array(MAX);
  private base = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private head = 0;
  private points: Points;
  private rings: { m: Mesh; t: number; dur: number; radius: number }[] = [];
  private bolts: { line: LineSegments; t: number; from: () => Vector3; to: () => Vector3; jitter: number }[] = [];
  private wings: Mesh;
  private strands: WebStrands;
  private marker: PerchMarker;
  private speedFx: SpeedFX;

  constructor(private scene: Scene) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('color', new BufferAttribute(this.col, 3).setUsage(DynamicDrawUsage));
    g.setAttribute('size', new BufferAttribute(this.size, 1).setUsage(DynamicDrawUsage));
    this.points = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'attribute float size; attribute vec3 color; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * 700.0 / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vC; void main(){ vec2 q = gl_PointCoord - 0.5; if (abs(q.x) + abs(q.y) > 0.5) discard; gl_FragColor = vec4(vC, 1.0); }',
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.strands = new WebStrands(scene);
    this.marker = new PerchMarker(scene);
    this.speedFx = new SpeedFX(scene);

    const wg = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(4 * 3 * 3), 3));
    this.wings = new Mesh(wg, new MeshBasicMaterial({ color: '#171428', side: DoubleSide }));
    this.wings.visible = false;
    this.wings.frustumCulled = false;
    scene.add(this.wings);
  }

  burst(at: Vector3, color: string, count: number, speed: number, size = 0.12, gravity = 9, life = 0.55) {
    const c = new Color(color);
    for (let i = 0; i < count; i++) {
      const k = this.head++ % MAX;
      const d = new Vector3(Math.random() - 0.5, Math.random() - 0.4, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.pos.set([at.x, at.y, at.z], k * 3);
      this.vel.set([d.x, d.y, d.z], k * 3);
      this.col.set([c.r, c.g, c.b], k * 3);
      this.base[k] = size * (0.6 + Math.random() * 0.8);
      this.max[k] = this.life[k] = life * (0.6 + Math.random() * 0.8);
      this.grav[k] = gravity;
    }
  }


  ring(at: Vector3, color: string, radius: number, dur = 0.45) {
    const m = new Mesh(new RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color, transparent: true, side: DoubleSide, forceSinglePass: true, depthWrite: false }));
    m.position.copy(at);
    this.scene.add(m);
    this.rings.push({ m, t: 0, dur, radius });
  }

  bolt(from: () => Vector3, to: () => Vector3, color = '#ffd257', dur = 0.25, jitter = 0.25) {
    const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(12 * 2 * 3), 3));
    const line = new LineSegments(g, new LineBasicMaterial({ color: new Color(color).multiplyScalar(1.4), transparent: true, blending: AdditiveBlending, depthWrite: false }));
    line.frustumCulled = false;
    this.scene.add(line);
    this.bolts.push({ line, t: dur, from, to, jitter });
  }

  /** the silk line from one wrist (0 left, 1 right); pass nulls to let go of it */
  tether(hand: 0 | 1, from: Vector3 | null, to: Vector3 | null, normal: Vector3 | null = null, spare = 0, stretch = 0) {
    this.strands.set(hand, from, to, normal, spare, stretch);
  }

  /** mark the spot the zip button would take, or none */
  perchMark(at: Vector3 | null) { this.marker.set(at); }

  /** speed streaks and glints around a fast, airborne hero */
  speed(dt: number, velocity: Vector3, airborne: boolean) {
    this.speedFx.update(dt, velocity, airborne);
  }

  /** dust where something heavy came down; no ring is drawn under the hero */
  slam(at: Vector3, strength: number) {
    this.speedFx.dust(at, strength);
  }

  setQuality(q: Quality) { this.speedFx.setQuality(q); }

  /** membrane between wrists and hips while gliding */
  glider(points: { wrist: Vector3; shoulder: Vector3; hip: Vector3 }[] | null) {
    this.wings.visible = !!points;
    if (!points) return;
    const arr = this.wings.geometry.attributes.position as BufferAttribute;
    let i = 0;
    for (const s of points) {
      const mid = s.wrist.clone().lerp(s.hip, 0.5).lerp(s.shoulder, -0.12);
      for (const p of [s.shoulder, s.wrist, mid, s.shoulder, mid, s.hip]) arr.setXYZ(i++, p.x, p.y, p.z);
    }
    arr.needsUpdate = true;
  }

  update(dt: number, camera: Vector3) {
    this.strands.update(dt);
    this.marker.update(dt);
    for (let k = 0; k < MAX; k++) {
      if (this.life[k] <= 0) { this.size[k] = 0; continue; }
      this.life[k] -= dt;
      this.vel[k * 3 + 1] -= this.grav[k] * dt;
      for (let a = 0; a < 3; a++) this.pos[k * 3 + a] += this.vel[k * 3 + a] * dt;
      this.size[k] = this.base[k] * Math.max(0, this.life[k] / this.max[k]);
    }
    for (const n of ['position', 'color', 'size']) this.points.geometry.attributes[n].needsUpdate = true;

    this.rings = this.rings.filter((r) => {
      r.t += dt;
      const u = r.t / r.dur;
      r.m.scale.setScalar(0.3 + r.radius * (1 - (1 - u) ** 3));
      (r.m.material as MeshBasicMaterial).opacity = Math.max(0, 1 - u);
      if (u >= 1) { this.scene.remove(r.m); r.m.geometry.dispose(); (r.m.material as MeshBasicMaterial).dispose(); return false; }
      return true;
    });
    this.bolts = this.bolts.filter((b) => {
      b.t -= dt;
      if (b.t <= 0) { this.scene.remove(b.line); b.line.geometry.dispose(); (b.line.material as LineBasicMaterial).dispose(); return false; }
      const a = b.from(), c = b.to();
      const arr = b.line.geometry.attributes.position as BufferAttribute;
      let prev = a.clone();
      for (let i = 1; i <= 12; i++) {
        const p = a.clone().lerp(c, i / 12);
        if (i < 12) p.add(new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(b.jitter * 2));
        arr.setXYZ((i - 1) * 2, prev.x, prev.y, prev.z);
        arr.setXYZ((i - 1) * 2 + 1, p.x, p.y, p.z);
        prev = p;
      }
      arr.needsUpdate = true;
      return true;
    });
  }
}
