// Everything a line can take hold of besides the walls and roofs that already
// have colliders: lamps, poles, trees, signs, bridges and their cables, parked
// and moving vehicles, boats, roof fittings. A ray is tested against the real
// triangles of each thing, found through a grid of cells, so the line bites just
// where it was aimed; thin things (poles, cables) are a little forgiving. Things
// that move are handed back with a way to follow them.
import { Box3, InstancedMesh, Matrix3, Matrix4, Mesh, Sphere, Vector3, type BufferGeometry } from 'three';

/** where a held spot is now; false when the thing has gone */
export type Follow = (out: Vector3) => boolean;
export interface Snag { point: Vector3; normal: Vector3; distance: number; follow?: Follow }
/** something that moves: its shape, and where it stands (false when it is not about) */
export interface Mover { geometry: BufferGeometry; matrix(out: Matrix4): boolean }

interface Shape { pos: ArrayLike<number>; index: ArrayLike<number> | null; count: number }
interface Solid extends Shape { matrix: Matrix4; inverse: Matrix4 | null; box: Box3; stamp: number; owner: Scope | null }
interface Wire { a: Vector3; b: Vector3; r: number; stamp: number; owner: Scope | null }
/** things that will be taken away together, as a patch of streamed city is */
interface Scope { dead: boolean; cells: Set<number> }
interface Cell { solids: Solid[]; wires: Wire[] }

const CELL = 16;
const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);

export class Grapple {
  private cells = new Map<number, Cell>();
  private movers: Mover[] = [];
  private stamp = 0;
  /** groups of things not yet entered, by the cells they stand in */
  private pending = new Map<number, (() => void)[]>();
  private current: Scope | null = null;

  /** `within` says whether a spot is somewhere a line can reach at all */
  constructor(private within: (x: number, z: number) => boolean = () => true) {}

  /**
   * Things standing inside a square, entered only when a ray first comes that
   * way: the city has far more fittings than any one flight passes.
   */
  later(x: number, z: number, half: number, enter: () => void) {
    let done = false;
    const owner = this.current;
    const once = () => {
      if (done || owner?.dead) return;
      done = true;
      const was = this.current;
      this.current = owner;
      enter();
      this.current = was;
    };
    for (let i = Math.floor((x - half) / CELL); i <= Math.floor((x + half) / CELL); i++) {
      for (let j = Math.floor((z - half) / CELL); j <= Math.floor((z + half) / CELL); j++) {
        const k = key(i, j);
        (this.pending.get(k) ?? this.pending.set(k, []).get(k)!).push(once);
      }
    }
  }

  /** run `fn`, and give back the means to take away whatever it entered */
  scope(fn: () => void): () => void {
    const owner: Scope = { dead: false, cells: new Set() };
    const was = this.current;
    this.current = owner;
    fn();
    this.current = was;
    return () => {
      owner.dead = true;
      for (const k of owner.cells) {
        const c = this.cells.get(k);
        if (!c) continue;
        c.solids = c.solids.filter((s) => s.owner !== owner);
        c.wires = c.wires.filter((w) => w.owner !== owner);
      }
      owner.cells.clear();
    };
  }

  private cell(i: number, j: number): Cell {
    const k = key(i, j);
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = { solids: [], wires: [] }));
    return c;
  }

  private over(box: Box3, pad: number, visit: (c: Cell) => void) {
    for (let i = Math.floor((box.min.x - pad) / CELL); i <= Math.floor((box.max.x + pad) / CELL); i++) {
      for (let j = Math.floor((box.min.z - pad) / CELL); j <= Math.floor((box.max.z + pad) / CELL); j++) {
        this.current?.cells.add(key(i, j));
        visit(this.cell(i, j));
      }
    }
  }

  private insert(shape: Shape, matrix: Matrix4, box: Box3) {
    if (!this.within((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2)) return;
    const s: Solid = { ...shape, matrix, inverse: null, box, stamp: 0, owner: this.current };
    this.over(box, 0, (c) => c.solids.push(s));
  }

  private shapeOf(geometry: BufferGeometry): Shape {
    const p = geometry.getAttribute('position');
    const index = geometry.index?.array ?? null;
    return { pos: p.array, index, count: index ? index.length : p.count };
  }

  /** a thing standing where `matrix` puts it */
  add(geometry: BufferGeometry, matrix: Matrix4) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!.clone().applyMatrix4(matrix);
    if (box.max.x - box.min.x > 48 || box.max.z - box.min.z > 48) this.addPieces(geometry, matrix);
    else this.insert(this.shapeOf(geometry), matrix.clone(), box);
  }

  /** something large: its triangles are dealt out to the cells they lie in */
  private addPieces(geometry: BufferGeometry, matrix: Matrix4) {
    const shape = this.shapeOf(geometry);
    const at = (k: number) => (shape.index ? shape.index[k] : k);
    const pieces = new Map<number, { index: number[]; box: Box3 }>();
    const v = [new Vector3(), new Vector3(), new Vector3()], mid = new Vector3();
    for (let t = 0; t < shape.count; t += 3) {
      mid.set(0, 0, 0);
      for (let k = 0; k < 3; k++) mid.add(v[k].fromArray(shape.pos, at(t + k) * 3).applyMatrix4(matrix));
      mid.divideScalar(3);
      const id = key(Math.floor(mid.x / (CELL * 2)), Math.floor(mid.z / (CELL * 2)));
      let piece = pieces.get(id);
      if (!piece) pieces.set(id, (piece = { index: [], box: new Box3() }));
      for (let k = 0; k < 3; k++) { piece.index.push(at(t + k)); piece.box.expandByPoint(v[k]); }
    }
    const m = matrix.clone();
    for (const piece of pieces.values()) this.insert({ pos: shape.pos, index: new Uint32Array(piece.index), count: piece.index.length }, m, piece.box);
  }

  /** a mesh of the scene, or every instance of an instanced one */
  addMesh(mesh: Mesh) {
    mesh.updateWorldMatrix(true, false);
    if (mesh instanceof InstancedMesh) {
      const m = new Matrix4();
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        this.add(mesh.geometry, m.premultiply(mesh.matrixWorld));
      }
    } else this.add(mesh.geometry, mesh.matrixWorld);
  }

  /** a cable, pole or trunk from `a` to `b`, `r` thick */
  wire(a: Vector3, b: Vector3, r: number) {
    if (!this.within((a.x + b.x) / 2, (a.z + b.z) / 2)) return;
    const w: Wire = { a: a.clone(), b: b.clone(), r, stamp: 0, owner: this.current };
    this.over(new Box3().setFromPoints([a, b]), 1.2, (c) => c.wires.push(w));
  }

  moving(mover: Mover) {
    if (!mover.geometry.boundingSphere) mover.geometry.computeBoundingSphere();
    this.movers.push(mover);
  }

  /** follow one instance of an instanced mesh */
  instance(mesh: InstancedMesh, i: number) {
    this.moving({
      geometry: mesh.geometry,
      matrix: (out) => {
        if (i >= mesh.count) return false;
        mesh.getMatrixAt(i, out);
        out.premultiply(mesh.matrixWorld);
        return true;
      },
    });
  }

  /** follow a mesh that is moved about */
  mesh(mesh: Mesh) {
    this.moving({
      geometry: mesh.geometry,
      matrix: (out) => { mesh.updateWorldMatrix(true, false); out.copy(mesh.matrixWorld); return mesh.visible; },
    });
  }

  /** the nearest thing along a ray (`dir` of unit length) */
  raycast(origin: Vector3, dir: Vector3, max: number): Snag | null {
    const stamp = ++this.stamp;
    const hit = { t: max, normal: new Vector3(), found: false, mover: null as Mover | null, matrix: new Matrix4() };
    const solidAt = new Vector3(), local = { o: new Vector3(), d: new Vector3() };
    const inv = new Matrix4(), nm = new Matrix3();
    const slab = (box: Box3) => {
      let near = 0, far = hit.t;
      for (const a of ['x', 'y', 'z'] as const) {
        const k = 1 / (dir[a] || 1e-9);
        let t0 = (box.min[a] - origin[a]) * k, t1 = (box.max[a] - origin[a]) * k;
        if (t0 > t1) [t0, t1] = [t1, t0];
        near = Math.max(near, t0);
        far = Math.min(far, t1);
        if (near > far) return false;
      }
      return true;
    };
    const triangles = (shape: Shape, matrix: Matrix4, inverse: Matrix4, mover: Mover | null) => {
      local.o.copy(origin).applyMatrix4(inverse);
      local.d.copy(origin).add(dir).applyMatrix4(inverse).sub(local.o);
      const tri = nearestTriangle(shape, local.o, local.d, hit.t, solidAt);
      if (tri === null) return;
      hit.t = tri;
      hit.found = true;
      hit.mover = mover;
      if (mover) hit.matrix.copy(matrix);
      hit.normal.copy(solidAt).applyMatrix3(nm.getNormalMatrix(matrix)).normalize();
    };

    // walk the cells the ray passes over, nearest first
    let i = Math.floor(origin.x / CELL), j = Math.floor(origin.z / CELL);
    const si = Math.sign(dir.x) || 1, sj = Math.sign(dir.z) || 1;
    const dx = Math.abs(CELL / (dir.x || 1e-9)), dz = Math.abs(CELL / (dir.z || 1e-9));
    let tx = ((i + (si > 0 ? 1 : 0)) * CELL - origin.x) / (dir.x || 1e-9);
    let tz = ((j + (sj > 0 ? 1 : 0)) * CELL - origin.z) / (dir.z || 1e-9);
    for (let entered = 0; entered < hit.t;) {
      // whatever leans into this cell from next door is entered too
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const k = key(i + di, j + dj), waiting = this.pending.get(k);
        if (!waiting) continue;
        this.pending.delete(k);
        for (const enter of waiting) enter();
      }
      const c = this.cells.get(key(i, j));
      if (c) {
        for (const s of c.solids) {
          if (s.stamp === stamp) continue;
          s.stamp = stamp;
          if (slab(s.box)) triangles(s, s.matrix, (s.inverse ??= s.matrix.clone().invert()), null);
        }
        for (const w of c.wires) {
          if (w.stamp === stamp) continue;
          w.stamp = stamp;
          const near = closest(origin, dir, w.a, w.b);
          // a thin thing need not be aimed at to the centimetre
          if (near.t > 0.5 && near.t < hit.t && near.gap < w.r + 0.22 + near.t * 0.004) {
            hit.t = near.t;
            hit.found = true;
            hit.mover = null;
            hit.normal.copy(origin).addScaledVector(dir, near.t).sub(near.on);
            if (hit.normal.lengthSq() < 1e-6) hit.normal.copy(dir).negate();
            hit.normal.normalize();
            solidAt.copy(near.on).addScaledVector(hit.normal, w.r);
            hit.matrix.setPosition(solidAt);
          }
        }
      }
      if (tx < tz) { entered = tx; tx += dx; i += si; } else { entered = tz; tz += dz; j += sj; }
    }
    // what moves is looked at one by one; there are not many
    const m = new Matrix4(), sphere = new Sphere();
    for (const mover of this.movers) {
      if (!mover.matrix(m)) continue;
      sphere.copy(mover.geometry.boundingSphere!).applyMatrix4(m);
      const toX = sphere.center.x - origin.x, toY = sphere.center.y - origin.y, toZ = sphere.center.z - origin.z;
      const along = toX * dir.x + toY * dir.y + toZ * dir.z;
      if (along < -sphere.radius || along - sphere.radius > hit.t) continue;
      if (toX * toX + toY * toY + toZ * toZ - along * along > sphere.radius * sphere.radius) continue;
      triangles(this.shapeOf(mover.geometry), m, inv.copy(m).invert(), mover);
    }
    if (!hit.found) return null;

    const point = origin.clone().addScaledVector(dir, hit.t);
    const normal = hit.normal.clone();
    if (normal.dot(dir) > 0) normal.negate();
    const snag: Snag = { point, normal, distance: hit.t };
    const mover = hit.mover;
    if (mover) {
      const held = point.clone().applyMatrix4(hit.matrix.clone().invert()), now = new Matrix4();
      snag.follow = (out) => {
        if (!mover.matrix(now)) return false;
        out.copy(held).applyMatrix4(now);
        return true;
      };
    }
    return snag;
  }
}

/** Möller-Trumbore over a shape's triangles: the nearest hit within `max`, its face normal in `normal` */
function nearestTriangle(shape: Shape, o: Vector3, d: Vector3, max: number, normal: Vector3): number | null {
  const { pos, index, count } = shape;
  let best = max, found = false;
  for (let t = 0; t < count; t += 3) {
    const a = (index ? index[t] : t) * 3, b = (index ? index[t + 1] : t + 1) * 3, c = (index ? index[t + 2] : t + 2) * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const e1x = pos[b] - ax, e1y = pos[b + 1] - ay, e1z = pos[b + 2] - az;
    const e2x = pos[c] - ax, e2y = pos[c + 1] - ay, e2z = pos[c + 2] - az;
    const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-10 && det < 1e-10) continue;
    const k = 1 / det, sx = o.x - ax, sy = o.y - ay, sz = o.z - az;
    const u = (sx * px + sy * py + sz * pz) * k;
    if (u < 0 || u > 1) continue;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) * k;
    if (v < 0 || u + v > 1) continue;
    const dist = (e2x * qx + e2y * qy + e2z * qz) * k;
    if (dist > 0.05 && dist < best) {
      best = dist;
      found = true;
      normal.set(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
    }
  }
  return found ? best : null;
}

/** where a ray passes nearest a segment: how far along the ray, how wide of it, and the spot on the segment */
function closest(o: Vector3, d: Vector3, a: Vector3, b: Vector3): { t: number; gap: number; on: Vector3 } {
  const u = b.clone().sub(a), w = o.clone().sub(a);
  const uu = u.lengthSq(), du = d.dot(u), dw = d.dot(w), uw = u.dot(w);
  const den = uu - du * du;
  let s = den > 1e-6 ? (uw - du * dw) / den : 0;
  s = Math.max(0, Math.min(1, s));
  const on = a.clone().addScaledVector(u, s);
  const t = Math.max(0, on.clone().sub(o).dot(d));
  return { t, gap: on.distanceTo(o.clone().addScaledVector(d, t)), on };
}
