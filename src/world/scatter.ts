// The street's fittings and the trees close by: many of a kind and many kinds.
// However many squares are dressed, each shape is one instanced mesh, filled
// afresh with those pieces that are near enough and in view, in a plainer shape
// far off. Only what stands close enough to throw a shadow into the shadow map
// goes into the meshes that cast one.
import { dist } from '../core/math';
import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, Vector3,
  type Material, type PerspectiveCamera, type Scene,
} from 'three';
import { depthFor } from './materials';

/** side of the patches that are tested against the view together (it divides the squares of the far crowns) */
const CELL = 40;
/** what is this close to the eye is drawn whichever way one looks: it may throw a shadow into view, or show in a mirror */
const ALWAYS = 70;
/** how far from the hero a shadow can still fall inside the shadow map */
const CASTS = 95;
/** the meshes are filled again once the eye has moved or turned this much */
const MOVED = 3, TURNED = Math.cos(0.052);
/** pieces lower than this are left out of the panorama and the mirrors */
const LOW = 1.2;

export interface Piece {
  geometry: BufferGeometry;
  /** the shape to show beyond `swap` metres, if any */
  far?: BufferGeometry;
  material: Material;
  matrix: Matrix4;
  color?: string;
  range: number;
  swap: number;
  casts: boolean;
  /** a tree: shown with its whole square of `canopy` metres, whose far crowns it takes the place of */
  tree?: boolean;
}

export interface Placed {
  x: number; y: number; z: number;
  matrix: Float32Array;
  r: number; g: number; b: number;
  range: number; swap: number;
  casts: boolean; tree: boolean; gone: boolean;
  near: Shape; far: Shape;
  cell: Cell;
}
interface Cell { x: number; z: number; low: number; high: number; reach: number; trees: boolean; items: Placed[] }
/** one shape, with its mesh among the casters and among the rest, made when first wanted */
interface Shape { geometry: BufferGeometry; material: Material; low: boolean; pools: (Pool | undefined)[] }
interface Pool { mesh: InstancedMesh; count: number }

const plainer = new WeakMap<BufferGeometry, BufferGeometry | null>();

/**
 * The same shape without its smallest faces (rails, fruit, bottles, spokes),
 * which from a few dozen metres are less than a pixel each. Nothing if that
 * would hardly save anything.
 */
export function lean(source: BufferGeometry, least = 0.012): BufferGeometry | undefined {
  let out = plainer.get(source);
  if (out !== undefined) return out ?? undefined;
  const g = source.index ? source.toNonIndexed() : source;
  const p = g.attributes.position, keep: number[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), glow = g.getAttribute('aGlow') as BufferAttribute | undefined;
  for (let i = 0; i + 2 < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    // (what shines is kept, however small: a lamp's lens must not go dark at a distance)
    if ((glow && glow.getX(i) > 0) || b.sub(a).cross(c.sub(a)).length() / 2 > least) keep.push(i, i + 1, i + 2);
  }
  out = null;
  if (keep.length && keep.length < p.count * 0.8) {
    out = new BufferGeometry();
    for (const name of Object.keys(g.attributes)) {
      const from = g.getAttribute(name) as BufferAttribute, k = from.itemSize;
      const to = new Float32Array(keep.length * k);
      keep.forEach((v, i) => { for (let j = 0; j < k; j++) to[i * k + j] = from.getComponent(v, j); });
      out.setAttribute(name, new BufferAttribute(to, k));
    }
  }
  plainer.set(source, out);
  return out ?? undefined;
}

export class Scatter {
  private grid = new Map<number, Cell>();
  private shapes = new Map<BufferGeometry, Shape>();
  private pools: Pool[] = [];
  private dirty = true;
  private eye = new Vector3(1e9, 0, 0);
  private look = new Vector3();
  private at = new Vector3(1e9, 0, 0);
  private lens = [0, 0, 0];
  private frustum = new Frustum();
  private view = new Matrix4();
  private ball = new Sphere();
  private tint = new Color();

  constructor(private scene: Scene, private canopy: number) {}

  private shape(geometry: BufferGeometry, material: Material): Shape {
    let s = this.shapes.get(geometry);
    if (s) return s;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    this.shapes.set(geometry, (s = { geometry, material, low: box.max.y - box.min.y < LOW, pools: [] }));
    return s;
  }

  place(pieces: Piece[]): Placed[] {
    const out: Placed[] = [];
    for (const piece of pieces) {
      const near = this.shape(piece.geometry, piece.material), far = piece.far ? this.shape(piece.far, piece.material) : near;
      const e = piece.matrix.elements, x = e[12], y = e[13], z = e[14];
      const i = Math.floor(x / CELL), j = Math.floor(z / CELL), key = (i + 2048) * 4096 + j + 2048;
      let cell = this.grid.get(key);
      if (!cell) this.grid.set(key, (cell = { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, low: y, high: y, reach: 0, trees: false, items: [] }));
      if (piece.color) this.tint.set(piece.color);
      else this.tint.setRGB(1, 1, 1);
      const item: Placed = {
        x, y, z, matrix: new Float32Array(e), r: this.tint.r, g: this.tint.g, b: this.tint.b,
        range: piece.range, swap: piece.swap, casts: piece.casts, tree: !!piece.tree, gone: false, near, far, cell,
      };
      cell.items.push(item);
      if (item.tree) cell.trees = true;
      else cell.reach = Math.max(cell.reach, piece.range);
      cell.low = Math.min(cell.low, y);
      cell.high = Math.max(cell.high, y);
      out.push(item);
    }
    this.dirty = true;
    return out;
  }

  take(items: Placed[]) {
    const cells = new Set<Cell>();
    for (const item of items) { item.gone = true; cells.add(item.cell); }
    for (const cell of cells) {
      cell.items = cell.items.filter((item) => !item.gone);
      if (!cell.items.length) this.grid.delete((Math.floor(cell.x / CELL) + 2048) * 4096 + Math.floor(cell.z / CELL) + 2048);
    }
    this.dirty = true;
  }

  private pool(shape: Shape, casts: number, capacity: number): Pool {
    const mesh = new InstancedMesh(shape.geometry, shape.material, capacity);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = casts === 1;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthFor(mesh);
    mesh.userData = { pool: true, noReflect: shape.low };
    this.scene.add(mesh);
    return { mesh, count: 0 };
  }

  private put(item: Placed, shape: Shape, casts: number) {
    let pool = shape.pools[casts];
    if (!pool) this.pools.push((pool = shape.pools[casts] = this.pool(shape, casts, 16)));
    const n = pool.count;
    if (n === pool.mesh.instanceMatrix.count) {
      // (full: a mesh twice the size takes its place)
      const old = pool.mesh;
      pool.mesh = this.pool(shape, casts, n * 2).mesh;
      pool.mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      pool.mesh.instanceColor!.array.set(old.instanceColor!.array);
      this.scene.remove(old);
      old.dispose();
    }
    (pool.mesh.instanceMatrix.array as Float32Array).set(item.matrix, n * 16);
    const c = pool.mesh.instanceColor!.array as Float32Array;
    c[n * 3] = item.r; c[n * 3 + 1] = item.g; c[n * 3 + 2] = item.b;
    pool.count = n + 1;
  }

  /**
   * Fill the meshes for this view, if it or the pieces have changed enough since
   * last time; true if they were. `k` stretches every range with the quality,
   * trees stand in leaf in squares within `leaves` metres of the hero.
   */
  update(camera: PerspectiveCamera, focus: Vector3, k: number, leaves: number): boolean {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const ex = e[12], ey = e[13], ez = e[14], lx = -e[8], ly = -e[9], lz = -e[10];
    if (!this.dirty && dist(ex - this.eye.x, ey - this.eye.y, ez - this.eye.z) < MOVED && this.at.distanceTo(focus) < MOVED
      && lx * this.look.x + ly * this.look.y + lz * this.look.z > TURNED
      && Math.abs(camera.fov - this.lens[0]) < 1.5 && camera.aspect === this.lens[1] && k === this.lens[2]) return false;
    this.dirty = false;
    this.eye.set(ex, ey, ez);
    this.look.set(lx, ly, lz);
    this.at.copy(focus);
    this.lens = [camera.fov, camera.aspect, k];
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));

    for (const pool of this.pools) pool.count = 0;
    const half = this.canopy / 2;
    for (const cell of this.grid.values()) {
      const d = dist(cell.x - ex, cell.z - ez);
      // (the same rule by which the far crowns fold away, see the crown material)
      const leafy = cell.trees && dist(
        Math.max(Math.abs(focus.x - (Math.floor(cell.x / this.canopy) + 0.5) * this.canopy) - half, 0),
        Math.max(Math.abs(focus.z - (Math.floor(cell.z / this.canopy) + 0.5) * this.canopy) - half, 0),
      ) < leaves;
      if (!leafy && d - CELL * 0.71 > cell.reach * k) continue;
      if (d > ALWAYS + CELL * 0.71 && dist(cell.x - focus.x, cell.z - focus.z) > CASTS + CELL) {
        // (from the ground to the tops, with room for the view to move and turn before the next filling)
        this.ball.center.set(cell.x, (cell.low + cell.high) / 2 + 6, cell.z);
        this.ball.radius = dist(CELL * 0.71 + 4, (cell.high - cell.low) / 2 + 10) + MOVED + d * 0.06;
        if (!this.frustum.intersectsSphere(this.ball)) continue;
      }
      for (const item of cell.items) {
        const away = dist(item.x - ex, item.z - ez);
        if (item.tree ? !leafy : away >= item.range * k) continue;
        const shape = item.near !== item.far && dist(away, item.y - ey) > item.swap * k ? item.far : item.near;
        const casts = item.casts && dist(item.x - focus.x, item.z - focus.z) < CASTS ? 1 : 0;
        this.put(item, shape, casts);
      }
    }
    for (const { mesh, count } of this.pools) {
      mesh.count = count;
      mesh.visible = count > 0;
      if (!count) continue;
      // (only the part in use is sent to the card)
      for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * size);
        attribute.needsUpdate = true;
      }
    }
    return true;
  }
}
