import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide,
  DynamicDrawUsage, Line, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Points, RingGeometry, Scene,
  ShaderMaterial, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
} from 'three';
import { UP } from '../core/math';

const MAX = 900;

interface Trail { points: Vector3[]; mesh: Mesh; source: () => Vector3; width: number }

/** Particles, comic lettering, lightning, shockwaves, tether cable, motion trails and glider membrane. */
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
  private words: { s: Sprite; t: number; dur: number; scale: number }[] = [];
  private wordCache = new Map<string, CanvasTexture>();
  private rings: { m: Mesh; t: number; dur: number; radius: number }[] = [];
  private bolts: { line: LineSegments; t: number; from: () => Vector3; to: () => Vector3; jitter: number }[] = [];
  private tetherCore: Mesh;
  private tetherGlow: Mesh;
  private tetherStrands: Line;
  private tetherT = 0;
  private trails: Trail[] = [];
  private trailAmount = 0;
  private wings: Mesh;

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

    const cable = new CylinderGeometry(1, 1, 1, 6, 1, true).translate(0, 0.5, 0);
    this.tetherCore = new Mesh(cable, new MeshBasicMaterial({ color: '#fff4cf' }));
    this.tetherGlow = new Mesh(cable, new MeshBasicMaterial({ color: '#ffa62b', transparent: true, opacity: 0.35, blending: AdditiveBlending, depthWrite: false }));
    const sg = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(48 * 3), 3));
    this.tetherStrands = new Line(sg, new LineBasicMaterial({ color: '#a98bff' }));
    for (const m of [this.tetherCore, this.tetherGlow, this.tetherStrands]) { m.visible = false; m.frustumCulled = false; scene.add(m); }

    const wg = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(4 * 3 * 3), 3));
    this.wings = new Mesh(wg, new MeshBasicMaterial({ color: '#6a45c8', side: DoubleSide, transparent: true, opacity: 0.8 }));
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

  /** comic-book onomatopoeia */
  word(text: string, at: Vector3, color = '#ffd23f', scale = 1) {
    const key = text + color;
    let tex = this.wordCache.get(key);
    if (!tex) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 256;
      const x = c.getContext('2d')!;
      x.translate(256, 128);
      x.fillStyle = '#fff6dd'; x.strokeStyle = '#17112e'; x.lineWidth = 10;
      x.beginPath();
      for (let i = 0; i < 26; i++) {
        const r = i % 2 ? 0.66 : 0.95 + ((i * 37) % 10) / 60, a = (i / 26) * Math.PI * 2;
        x.lineTo(Math.cos(a) * 240 * r, Math.sin(a) * 118 * r);
      }
      x.closePath(); x.fill(); x.stroke();
      x.rotate(-0.09);
      x.font = 'italic 900 86px system-ui, sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      const squeeze = Math.min(1, 360 / x.measureText(text).width);
      x.scale(squeeze, 1);
      x.lineWidth = 18; x.strokeText(text, 0, 4);
      x.fillStyle = color; x.fillText(text, 0, 4);
      tex = new CanvasTexture(c);
      tex.colorSpace = SRGBColorSpace;
      this.wordCache.set(key, tex);
    }
    const s = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    s.position.copy(at).add(new Vector3((Math.random() - 0.5) * 0.8, 0.6, (Math.random() - 0.5) * 0.8));
    s.renderOrder = 10;
    this.scene.add(s);
    this.words.push({ s, t: 0, dur: 0.6, scale: 1.7 * scale });
  }

  ring(at: Vector3, color: string, radius: number, dur = 0.45) {
    const m = new Mesh(new RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color, transparent: true, side: DoubleSide, depthWrite: false }));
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

  addTrail(source: () => Vector3, color: string, width: number) {
    const N = 16;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(N * 2 * 3), 3));
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    const mesh = new Mesh(g, new MeshBasicMaterial({ color, transparent: true, opacity: 0, side: DoubleSide, depthWrite: false, blending: AdditiveBlending }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.trails.push({ points: [], mesh, source, width });
  }

  tether(from: Vector3 | null, to: Vector3 | null) {
    const on = !!from && !!to;
    if (!on) {
      this.tetherCore.visible = this.tetherGlow.visible = this.tetherStrands.visible = false;
      this.tetherT = 0;
      return;
    }
    const d = to!.clone().sub(from!);
    const reach = Math.min(1, this.tetherT / 0.09);
    const len = d.length() * reach;
    d.normalize();
    for (const [m, r] of [[this.tetherCore, 0.018], [this.tetherGlow, 0.065]] as const) {
      m.visible = true;
      m.position.copy(from!);
      m.quaternion.setFromUnitVectors(UP, d);
      m.scale.set(r, len, r);
    }
    // a second strand twists around the cable and settles as it pulls tight
    const side = new Vector3().crossVectors(d, UP).normalize(), up = new Vector3().crossVectors(side, d);
    const arr = this.tetherStrands.geometry.attributes.position as BufferAttribute;
    const amp = 0.09 + Math.max(0, 0.35 - this.tetherT) * 1.6;
    for (let i = 0; i < 48; i++) {
      const u = i / 47, a = u * len * 1.7 + this.tetherT * 9, w = Math.sin(u * Math.PI) * amp;
      const p = from!.clone().addScaledVector(d, u * len).addScaledVector(side, Math.cos(a) * w).addScaledVector(up, Math.sin(a) * w);
      arr.setXYZ(i, p.x, p.y, p.z);
    }
    arr.needsUpdate = true;
    this.tetherStrands.visible = true;
  }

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

  setTrail(amount: number) { this.trailAmount = amount; }

  update(dt: number, camera: Vector3) {
    this.tetherT += dt;
    for (let k = 0; k < MAX; k++) {
      if (this.life[k] <= 0) { this.size[k] = 0; continue; }
      this.life[k] -= dt;
      this.vel[k * 3 + 1] -= this.grav[k] * dt;
      for (let a = 0; a < 3; a++) this.pos[k * 3 + a] += this.vel[k * 3 + a] * dt;
      this.size[k] = this.base[k] * Math.max(0, this.life[k] / this.max[k]);
    }
    for (const n of ['position', 'color', 'size']) this.points.geometry.attributes[n].needsUpdate = true;

    this.words = this.words.filter((w) => {
      w.t += dt;
      const u = w.t / w.dur;
      const pop = u < 0.18 ? u / 0.18 * 1.15 : u < 0.3 ? 1.15 - (u - 0.18) : 1;
      w.s.scale.set(2 * w.scale * pop, w.scale * pop, 1);
      w.s.material.opacity = u > 0.75 ? 1 - (u - 0.75) * 4 : 1;
      if (u >= 1) { this.scene.remove(w.s); w.s.material.dispose(); return false; }
      return true;
    });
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
    for (const t of this.trails) {
      const src = t.source();
      if (t.points.length && t.points[0].distanceTo(src) > 15) t.points.length = 0;
      t.points.unshift(src);
      if (t.points.length > 16) t.points.pop();
      const arr = t.mesh.geometry.attributes.position as BufferAttribute;
      for (let i = 0; i < 16; i++) {
        const p = t.points[Math.min(i, t.points.length - 1)];
        const next = t.points[Math.min(i + 1, t.points.length - 1)];
        const side = new Vector3().subVectors(p, next).cross(new Vector3().subVectors(camera, p)).normalize().multiplyScalar(t.width * (1 - i / 15));
        arr.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z);
        arr.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
      }
      arr.needsUpdate = true;
      (t.mesh.material as MeshBasicMaterial).opacity = this.trailAmount * 0.55;
      t.mesh.visible = this.trailAmount > 0.02;
    }
  }
}
