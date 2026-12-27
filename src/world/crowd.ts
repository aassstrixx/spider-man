// The street's small fittings, many of a kind and many kinds, drawn in one call
// a material: every piece is an instance in one batched mesh that is kept for
// the whole game, shown or hidden by its own distance and by whether its patch
// of ground is in view, and swapped for a plainer shape when it is far off.
import {
  BatchedMesh, BufferAttribute, BufferGeometry, Color, Frustum, Matrix4, Sphere, Vector3,
  type Camera, type Material, type Scene, type WebGLRenderer,
} from 'three';

/** side of the patches that are tested against the view together */
const CELL = 40;
/** what is this close stays drawn whichever way one looks (it may throw a shadow into view) */
const ALWAYS = 60;

export interface Piece {
  geometry: BufferGeometry;
  /** the shape to show beyond `swap` metres, if any */
  plain?: BufferGeometry;
  matrix: Matrix4;
  color?: string;
  range: number;
  swap: number;
}

export interface Placed { id: number; x: number; y: number; z: number; range: number; swap: number; near: number; far: number; on: boolean; low: boolean; cell: Cell }
interface Cell { x: number; z: number; low: number; high: number; reach: number; items: Set<Placed>; shown: boolean; atX: number; atZ: number; dirty: boolean }

const shapes = new WeakMap<BufferGeometry, BufferGeometry>();

/** every shape in a batch has the same five attributes and no index */
function uniform(source: BufferGeometry): BufferGeometry {
  let out = shapes.get(source);
  if (out) return out;
  const g = source.index ? source.toNonIndexed() : source;
  const n = g.attributes.position.count;
  out = new BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aGlow', 1], ['aLeaf', 2]] as const) {
    const has = g.getAttribute(name);
    out.setAttribute(name, has ? (has as BufferAttribute).clone() : new BufferAttribute(new Float32Array(n * size), size));
  }
  shapes.set(source, out);
  return out;
}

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
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let i = 0; i + 2 < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    if (b.sub(a).cross(c.sub(a)).length() / 2 > least) keep.push(i, i + 1, i + 2);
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

export class Crowd extends BatchedMesh {
  private grid = new Map<number, Cell>();
  private ids = new Map<BufferGeometry, number>();
  private room = 4096;
  private verts = 98304;
  private used = 0;
  private live = 0;
  private frustum = new Frustum();
  private view = new Matrix4();
  private ball = new Sphere();
  private eye = new Vector3();
  private white = new Color('#ffffff');
  private tint = new Color();
  /** stretches every range and swap distance, with the quality */
  scaleRange = 1;

  constructor(material: Material) {
    super(4096, 98304, 0, material);
    this.sortObjects = false;
    // (culled by patches below, not piece by piece: that costs a matrix each)
    this.perObjectFrustumCulled = false;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.userData.noReflect = true;
  }

  private shape(source: BufferGeometry): number {
    let id = this.ids.get(source);
    if (id !== undefined) return id;
    const g = uniform(source), n = g.attributes.position.count;
    if (this.used + n > this.verts) {
      while (this.used + n > this.verts) this.verts *= 2;
      this.setGeometrySize(this.verts, 0);
    }
    id = this.addGeometry(g);
    this.used += n;
    this.ids.set(source, id);
    return id;
  }

  place(piece: Piece): Placed {
    const near = this.shape(piece.geometry), far = piece.plain ? this.shape(piece.plain) : near;
    if (this.live >= this.room) this.setInstanceCount((this.room *= 2));
    this.live++;
    const id = this.addInstance(near);
    this.setMatrixAt(id, piece.matrix);
    this.setColorAt(id, piece.color ? this.tint.set(piece.color) : this.white);
    this.setVisibleAt(id, false);
    const e = piece.matrix.elements, x = e[12], y = e[13], z = e[14];
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL), key = (i + 2048) * 4096 + j + 2048;
    let cell = this.grid.get(key);
    if (!cell) this.grid.set(key, (cell = { x: (i + 0.5) * CELL, z: (j + 0.5) * CELL, low: y, high: y, reach: 0, items: new Set(), shown: false, atX: 1e9, atZ: 1e9, dirty: true }));
    const item = { id, x, y, z, range: piece.range, swap: piece.swap, near, far, on: false, low: false, cell };
    cell.items.add(item);
    cell.reach = Math.max(cell.reach, piece.range);
    cell.low = Math.min(cell.low, y);
    cell.high = Math.max(cell.high, y);
    cell.dirty = true;
    return item;
  }

  take(items: Placed[]) {
    for (const item of items) {
      this.deleteInstance(item.id);
      this.live--;
      item.cell.items.delete(item);
      if (!item.cell.items.size) this.grid.delete((Math.floor(item.cell.x / CELL) + 2048) * 4096 + Math.floor(item.cell.z / CELL) + 2048);
    }
  }

  /** show what is near enough and in sight of the camera */
  private sort(camera: Camera) {
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const { x, y, z } = this.eye, k = this.scaleRange;
    for (const cell of this.grid.values()) {
      const d = Math.hypot(cell.x - x, cell.z - z);
      let shown = d - CELL * 0.71 < cell.reach * k;
      if (shown && d > ALWAYS) {
        // (from the ground to the roofs of the patch)
        this.ball.center.set(cell.x, (cell.low + cell.high) / 2 + 6, cell.z);
        this.ball.radius = Math.hypot(CELL * 0.71, (cell.high - cell.low) / 2 + 16);
        shown = this.frustum.intersectsSphere(this.ball);
      }
      if (!shown) {
        if (cell.shown) for (const item of cell.items) if (item.on) this.setVisibleAt(item.id, (item.on = false));
        cell.shown = false;
        continue;
      }
      // (looked over again only when something has changed)
      if (cell.shown && !cell.dirty && Math.abs(x - cell.atX) + Math.abs(z - cell.atZ) < 6) continue;
      cell.shown = true;
      cell.dirty = false;
      cell.atX = x; cell.atZ = z;
      for (const item of cell.items) {
        const away = Math.hypot(item.x - x, item.z - z);
        const on = away < item.range * k;
        if (on !== item.on) this.setVisibleAt(item.id, (item.on = on));
        if (!on || item.near === item.far) continue;
        const low = Math.hypot(away, y - item.y) > item.swap * k;
        if (low !== item.low) this.setGeometryIdAt(item.id, (item.low = low) ? item.far : item.near);
      }
    }
  }

  override onBeforeRender(renderer: WebGLRenderer, scene: Scene, camera: Camera, ...rest: unknown[]) {
    if (scene) this.sort(camera);
    (BatchedMesh.prototype.onBeforeRender as (...a: unknown[]) => void).call(this, renderer, scene, camera, ...rest);
  }
}
