// The park's furniture: pavilions, fences, flower beds, playgrounds, boats,
// blankets and the rest. There are many sorts and none of it moves, so instead
// of a mesh for every sort, all that stands in one square of the park is built
// into a single mesh: one call to draw it, however much it holds.
import {
  Box3, BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, Mesh, Quaternion, Sphere, Vector3,
  type Material, type Scene,
} from 'three';
import { dist } from '../core/math';
import type { Prop, PropKind } from './layout';
import { depthFor } from './materials';

/** side of a square */
const PATCH = 560;
/** how near the hero a square must come to be shown, by the quality's stretch of 1 */
const REACH = 360;
/** and to throw shadows */
const CASTS = 60;
/** milliseconds a frame for building a square newly come near */
const BUDGET = 2;
/** what stands tall enough to throw a shadow worth drawing */
const TALL = new Set<PropKind>(['gazebo', 'bandstand', 'playset', 'swings', 'goal', 'volleynet', 'backstop', 'bleachers', 'kiosk', 'parasol', 'picnictable']);

interface Patch { x: number; z: number; list: Prop[]; mesh: Mesh | null }
interface Source { position: ArrayLike<number>; normal: ArrayLike<number>; color: ArrayLike<number>; glow: ArrayLike<number> | null; count: number }

export class ParkWorks {
  private patches = new Map<string, Patch>();
  private sources = new Map<BufferGeometry, Source>();
  private job: { patch: Patch; steps: Generator<void, Mesh> } | null = null;

  constructor(private scene: Scene, private material: Material, private shape: (p: Prop) => BufferGeometry | undefined) {}

  /** take in whatever of a list is marked as park works */
  add(props: Prop[]) {
    for (const p of props) {
      if (!p.works) continue;
      const i = Math.floor(p.x / PATCH), j = Math.floor(p.z / PATCH), key = `${i},${j}`;
      let patch = this.patches.get(key);
      if (!patch) this.patches.set(key, (patch = { x: (i + 0.5) * PATCH, z: (j + 0.5) * PATCH, list: [], mesh: null }));
      patch.list.push(p);
    }
  }

  /** `k` stretches the reach with the quality; `all` builds everything wanted at once */
  update(focus: Vector3, k: number, all = false) {
    const reach = REACH * k;
    let next: Patch | null = null, best = reach;
    for (const patch of this.patches.values()) {
      const d = dist(Math.max(Math.abs(focus.x - patch.x) - PATCH / 2, 0), Math.max(Math.abs(focus.z - patch.z) - PATCH / 2, 0));
      if (patch.mesh) {
        patch.mesh.visible = d < reach;
        patch.mesh.castShadow = d < CASTS;
        if (d > reach + 260) {
          this.scene.remove(patch.mesh);
          patch.mesh.geometry.dispose();
          patch.mesh = null;
        }
      } else if (d < reach) {
        if (all) this.finish(patch, this.build(patch));
        else if (d <= best) { best = d; next = patch; }
      }
    }
    if (all) { this.job = null; return; }
    if (!this.job && next) this.job = { patch: next, steps: this.build(next) };
    if (!this.job) return;
    const until = performance.now() + BUDGET;
    do {
      const step = this.job.steps.next();
      if (step.done) {
        this.show(this.job.patch, step.value);
        this.job = null;
        return;
      }
    } while (performance.now() < until);
  }

  private finish(patch: Patch, steps: Generator<void, Mesh>) {
    let step = steps.next();
    while (!step.done) step = steps.next();
    this.show(patch, step.value);
  }

  private show(patch: Patch, mesh: Mesh) {
    patch.mesh = mesh;
    this.scene.add(mesh);
  }

  private source(geometry: BufferGeometry): Source {
    let s = this.sources.get(geometry);
    if (s) return s;
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const read = (name: string) => {
      const a = g.getAttribute(name) as BufferAttribute | undefined;
      if (!a) return null;
      const out = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
      return out;
    };
    this.sources.set(geometry, (s = { position: read('position')!, normal: read('normal')!, color: read('color')!, glow: read('aGlow'), count: g.getAttribute('position').count }));
    return s;
  }

  /** the mesh of one square, a few dozen things at a step */
  private *build(patch: Patch): Generator<void, Mesh> {
    const list = patch.list.map((p) => ({ p, g: this.shape(p) })).filter((e) => e.g);
    // (what casts shadows first, so that the shadow pass can stop after it)
    list.sort((a, b) => Number(TALL.has(b.p.kind)) - Number(TALL.has(a.p.kind)));
    let total = 0, casters = 0;
    for (const { p, g } of list) {
      const n = this.source(g!).count;
      total += n;
      if (TALL.has(p.kind)) casters += n;
    }
    yield;
    const position = new Float32Array(total * 3), normal = new Int8Array(total * 3), color = new Uint16Array(total * 3), glow = new Float32Array(total);
    const m = new Matrix4(), turn = new Matrix3(), q = new Quaternion(), at = new Vector3(), size = new Vector3(), up = new Vector3(0, 1, 0), v = new Vector3();
    const tint = new Color(), box = new Box3();
    let n = 0, done = 0;
    for (const { p, g } of list) {
      const s = this.source(g!);
      m.compose(at.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.rot), size.set(p.sx, p.sy, p.sz));
      turn.getNormalMatrix(m);
      if (p.color) tint.set(p.color);
      else tint.setRGB(1, 1, 1);
      for (let i = 0; i < s.count; i++, n++) {
        v.set(s.position[i * 3], s.position[i * 3 + 1], s.position[i * 3 + 2]).applyMatrix4(m);
        v.toArray(position, n * 3);
        box.expandByPoint(v);
        v.set(s.normal[i * 3], s.normal[i * 3 + 1], s.normal[i * 3 + 2]).applyMatrix3(turn).normalize();
        normal[n * 3] = Math.round(v.x * 127); normal[n * 3 + 1] = Math.round(v.y * 127); normal[n * 3 + 2] = Math.round(v.z * 127);
        color[n * 3] = Math.min(65535, Math.round(s.color[i * 3] * tint.r * 65535));
        color[n * 3 + 1] = Math.min(65535, Math.round(s.color[i * 3 + 1] * tint.g * 65535));
        color[n * 3 + 2] = Math.min(65535, Math.round(s.color[i * 3 + 2] * tint.b * 65535));
        if (s.glow) glow[n] = s.glow[i];
      }
      if (++done % 24 === 0) yield;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3, true));
    geometry.setAttribute('color', new BufferAttribute(color, 3, true));
    geometry.setAttribute('aGlow', new BufferAttribute(glow, 1));
    geometry.boundingSphere = box.getBoundingSphere(new Sphere());
    const mesh = new Mesh(geometry, this.material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthFor(mesh);
    mesh.userData = { noReflect: true, works: true };
    mesh.onBeforeShadow = () => geometry.setDrawRange(0, casters);
    mesh.onAfterShadow = () => geometry.setDrawRange(0, Infinity);
    return mesh;
  }
}
