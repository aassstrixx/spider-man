// What can be seen can be stood on and cannot be walked through: the ledges,
// parapets, roof clutter, street furniture, signs and screens of the city. There
// are far too many of these to keep as colliders all at once, so they are made
// around the hero as they go and let go behind them.
import type { Physics } from '../physics/Physics';
import type { Prop, PropKind, Screen } from './layout';
import type { PropStyle } from './props';

/** a box: size, then centre, in the prop's own space */
type BoxSpec = [number, number, number, number, number, number];
/** an upright cylinder: radius, height, then centre */
type CylSpec = [number, number, number, number, number];
interface Shape {
  boxes?: BoxSpec[];
  cyls?: CylSpec[];
  /** point clouds taken as convex solids */
  hulls?: number[][];
  /** slender things: solid on foot, but never a snag for a flight or a swing */
  thin?: boolean;
  /** the whole geometry, as one convex solid */
  hull?: boolean;
}

/** a roof-edge rim or string course, one unit on each side */
const RIM: BoxSpec[] = [[1, 1, 0.05, 0, 0.5, 0.475], [1, 1, 0.05, 0, 0.5, -0.475], [0.05, 1, 0.9, 0.475, 0.5, 0], [0.05, 1, 0.9, -0.475, 0.5, 0]];
const post = (h: number, t = 0.18): Shape => ({ boxes: [[t, h, t, 0, h / 2, 0]], thin: true });
const legs = (x: number, z: number, h: number, t: number): BoxSpec[] => [[t, h, t, -x, h / 2, -z], [t, h, t, x, h / 2, -z], [t, h, t, -x, h / 2, z], [t, h, t, x, h / 2, z]];
/** one tooth of a saw-tooth roof */
const tooth = (i: number) => {
  const x = -0.5 + i * 0.25;
  return [x, 0, -0.5, x + 0.25, 0, -0.5, x + 0.25, 1, -0.5, x, 0, 0.5, x + 0.25, 0, 0.5, x + 0.25, 1, 0.5];
};
/** the columns round a steel frame, and the deck on top of it */
const FRAME: BoxSpec[] = [[1, 0.05, 1, 0, 1, 0],
  ...[0, 1, 2, 3, 4].flatMap((i): BoxSpec[] => [-0.5, 0.5].flatMap((s): BoxSpec[] => [[0.018, 1, 0.018, -0.5 + i / 4, 0.5, s], [0.018, 1, 0.018, s, 0.5, -0.5 + i / 4]]))];

/**
 * Solids for everything the old per-kind box does not cover (cars, tanks, kiosks
 * and the like keep theirs in the prop style).
 */
const SHAPES: Partial<Record<PropKind, Shape>> = {
  cornice: { boxes: RIM },
  band: { cyls: [[0.505, 1, 0, 0.5, 0]] },
  pier: { boxes: [[1, 1, 1, 0, 0.5, 0]] },
  dentil: { boxes: [[1, 0.52, 0.3, 0, 0.14, 0.15]] },
  balcony: { boxes: [[3, 0.14, 1, 0, 0, 0.5], [3, 1.06, 0.06, 0, 0.5, 0.98]] },
  escape: { boxes: [[3.6, 0.1, 1.15, 0, 0, 0.58], [3.6, 1.06, 0.06, 0, 0.5, 1.13]] },
  acwin: { boxes: [[0.82, 0.5, 0.54, 0, 0.25, 0.27]] },
  awning: { boxes: [[1, 0.3, 1.45, 0, -0.1, 0.72]] },
  vent: { boxes: [[0.9, 1.5, 0.9, 0, 0.75, 0], [1.8, 0.5, 0.7, 1.4, 0.25, 0.3]] },
  chimney: { boxes: [[1.2, 2.47, 0.9, 0, 1.235, 0]] },
  skylight: { hull: true },
  dish: { boxes: [[1.25, 1.3, 0.7, 0, 1.55, -0.1], [0.14, 1, 0.14, 0, 0.5, 0]] },
  planter: { boxes: [[1.8, 1.05, 0.75, 0, 0.53, 0]] },
  duct: { boxes: [[4.2, 0.6, 0.6, 0, 0.55, 0], [0.6, 0.6, 2.6, 1.8, 0.55, 1.3], [0.75, 0.5, 0.75, -1.9, 1.05, 0]] },
  bulkhead: { boxes: [[3.3, 0.2, 3.7, 0, 2.7, 0]] },
  water: { boxes: [...legs(1.6, 1.6, 3.2, 0.24), [4, 0.25, 4, 0, 3.2, 0]], cyls: [[2.32, 4.2, 0, 5.4, 0]],
    hulls: [[0, 9.2, 0, ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [Math.sin(i * Math.PI / 4) * 2.6, 7.5, Math.cos(i * Math.PI / 4) * 2.6])]] },
  dome: { hull: true },
  mansard: { hull: true },
  pyramid: { hull: true },
  wedge: { hull: true },
  pediment: { hull: true },
  sawtooth: { hulls: [0, 1, 2, 3].map(tooth) },
  spire: { cyls: [[0.52, 0.16, 0, 0.08, 0], [0.4, 0.14, 0, 0.23, 0], [0.29, 0.13, 0, 0.365, 0], [0.19, 0.12, 0, 0.49, 0], [0.07, 0.3, 0, 0.7, 0]] },
  column: { cyls: [[0.44, 1, 0, 0.5, 0]] },
  owl: { boxes: [[0.7, 1.15, 0.55, 0, 0.57, 0]] },
  antenna: { boxes: [[0.36, 16, 0.36, 0, 8, 0]] },
  frame: { boxes: FRAME },
  crane: { boxes: [[1.2, 0.5, 38, 0, 64.6, 17], [1.2, 0.5, 14, 0, 64.6, -8], [2.6, 2.4, 2.6, 0, 63.2, 0], [3, 3, 3.5, 0, 63.4, -13]] },
  booth: { boxes: [[9.6, 0.5, 3.6, 0, 2.9, 0], [7.6, 0.55, 0.14, 0, 3.45, -1.5]] },
  kiosk: { boxes: [[2.6, 0.22, 1.9, 0, 2.4, 0.1]] },
  stall: { boxes: [[3.2, 1.06, 1, 0, 0.53, 0.55], [3, 2.1, 0.12, 0, 1.05, -0.75], [3.4, 0.5, 2.1, 0, 2.66, 0.1], ...[-1.5, 1.5].flatMap((x): BoxSpec[] => [-0.75, 0.95].map((z) => [0.1, 2.6, 0.1, x, 1.3, z]))] },
  shed: { boxes: [[6.1, 0.15, 2.4, 0, 2.8, 1.3], [6.1, 1, 0.1, 0, 3.35, 2.45]] },
  halal: { boxes: [[2.4, 1.35, 1.2, 0, 0.68, 0], [2.6, 0.15, 1.5, 0, 2.3, 0]] },
  fruitstand: { boxes: [[2.5, 0.85, 0.85, 0, 0.43, 0.45]], thin: true },
  flowerstand: { boxes: [[2.1, 0.75, 0.9, 0, 0.38, 0.45]], thin: true },
  areaway: { boxes: [[2.4, 1.05, 0.08, 0, 0.53, 0]], thin: true },
  binstore: { boxes: [[1.85, 0.95, 0.6, 0, 0.48, 0]] },
  bikedock: { boxes: [[1.2, 0.95, 4.4, 0, 0.48, 0]], thin: true },
  cart: { boxes: [[1.72, 1.35, 1, 0, 0.68, 0.02], [2.2, 0.4, 2.2, 0.3, 2.9, 0]] },
  busstop: { boxes: [[3.6, 0.1, 1.5, 0, 2.55, 0], [3.5, 2.15, 0.1, 0, 1.35, -0.7], [2.2, 0.55, 0.45, 0.4, 0.28, -0.45]] },
  bench: { boxes: [[2, 0.55, 0.56, 0, 0.28, 0], [2, 0.5, 0.1, 0, 0.9, -0.28]] },
  crates: { boxes: [[1.36, 0.56, 0.74, 0.34, 0.28, 0.04], [0.72, 0.56, 0.72, 0.3, 0.84, 0.04]] },
  barrels: { boxes: [[0.7, 0.92, 0.7, -0.42, 0.46, 0], [0.7, 0.92, 0.7, 0.42, 0.46, 0.12]] },
  trash: { boxes: [[1.3, 0.72, 1.1, 0.18, 0.36, -0.1], [0.66, 0.98, 0.66, -0.7, 0.49, 0]] },
  mailbox: { boxes: [[0.62, 1.46, 0.6, 0, 0.73, 0]] },
  hydrant: { boxes: [[0.46, 0.8, 0.46, 0, 0.4, 0]] },
  cafe: { boxes: [[0.68, 0.78, 0.68, 0, 0.39, 0]], thin: true },
  // the two decks of the climbing tower, the top bar of the swings, and a boulder's bulk
  playset: { boxes: [[1.5, 0.12, 1.5, -0.9, 1.39, 0], [1.45, 0.12, 1.5, 0.55, 0.99, 0]] },
  swings: { boxes: [[4.2, 0.16, 0.16, 0, 2.5, 0]] },
  boulder: { boxes: [[1.7, 0.75, 1.3, 0, 0.3, 0]], thin: true },
  gazebo: { cyls: [[3.1, 0.35, 0, 0.17, 0], [3.4, 0.25, 0, 3.27, 0]], boxes: [0, 1, 2, 3, 4, 5, 6, 7].map((i): BoxSpec => [0.16, 2.9, 0.16, Math.sin((i * Math.PI) / 4) * 2.85, 1.8, Math.cos((i * Math.PI) / 4) * 2.85]) },
  parkfence: { boxes: [[4, 0.98, 0.1, 0, 0.49, 0]], thin: true },
  picnictable: { boxes: [[1.8, 0.8, 0.8, 0, 0.4, 0]], thin: true },
  goal: { boxes: [[5.1, 0.12, 0.12, 0, 2.05, 0], [0.12, 2.1, 0.12, -2.5, 1.05, 0], [0.12, 2.1, 0.12, 2.5, 1.05, 0]], thin: true },
  car: { boxes: [[2, 1.1, 4.5, 0, 0.55, 0], [1.72, 0.66, 2.3, 0, 1.4, -0.22]] },
  van: { boxes: [[2.12, 2.48, 3.8, 0, 1.24, -0.48], [2.12, 1.38, 0.96, 0, 0.69, 1.9]] },
  marquee: { boxes: [[1, 1.5, 2.36, 0, 0.75, 1.18]] },
  portico: { boxes: [[1.08, 1.3, 1.45, 0, 5.8, 0.72], [1.04, 0.16, 1.9, 0, 0.08, 0.95], [1.02, 0.16, 1.62, 0, 0.24, 0.81], [1, 0.16, 1.34, 0, 0.4, 0.67],
    ...[0, 1, 2, 3, 4, 5].map((i): BoxSpec => [0.042, 4.7, 0.46, -0.45 + i * 0.18, 2.85, 1])],
    hulls: [[-0.54, 6.44, 0, 0.54, 6.44, 0, 0, 7.7, 0, -0.54, 6.44, 1.35, 0.54, 6.44, 1.35, 0, 7.7, 1.35]] },
  fountain: { cyls: [[0.9, 2, 0, 1.4, 0], [2, 0.4, 0, 2.5, 0], [0.3, 2, 0, 3.6, 0]] },
  bandstand: { cyls: [[4.55, 0.55, 0, 0.28, 0], [4.8, 0.3, 0, 3.9, 0]], hulls: [[0, 5.85, 0, ...[0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [Math.sin(i * Math.PI / 4) * 5.2, 3.95, Math.cos(i * Math.PI / 4) * 5.2])]],
    boxes: [0, 1, 2, 3, 4, 5, 6, 7].map((i): BoxSpec => [0.2, 3.3, 0.2, Math.sin(i * Math.PI / 4 + Math.PI / 8) * 4.1, 2.2, Math.cos(i * Math.PI / 4 + Math.PI / 8) * 4.1]) },
  scaffold: { boxes: [...[-3.85, 0, 3.85].flatMap((x): BoxSpec[] => [-1.15, 1.15].map((z) => [0.16, 3.3, 0.16, x, 1.65, z])), [8, 1.1, 0.14, 0, 3.9, 1.32]], thin: true },
  railing: { boxes: [[0.1, 1.12, 4, 0, 0.56, 0]] },
  newsbox: {},
  lamp: post(6.2, 0.24),
  lantern: post(3.4),
  globe: post(3.4),
  signpost: post(3.6, 0.14),
  clockpost: post(4, 0.3),
  rooflamp: post(2.4, 0.14),
  meter: post(1.35, 0.2),
  bollard: post(0.9, 0.18),
  barrier: { boxes: [[1.9, 1.1, 0.14, 0, 0.55, 0]], thin: true },
};

const CELL = 24;
/** how far a line can be thrown */
const SIGHT = 100;
/** how far round the hero (and round where they are heading) things are solid */
const NEAR = 46;

interface Item { p?: Prop; screen?: Screen }

export class Detail {
  private cells = new Map<number, Item[]>();
  private live = new Map<number, number[]>();
  private hulls = new Map<PropKind, number[][]>();
  private stale = false;
  private wait = 0;

  constructor(private physics: Physics, private styles: Partial<Record<string, PropStyle>>) {}

  private pinned = new Set<number>();

  /** keep the fittings of a neighbourhood solid from now on (for tests) */
  pin(x: number, z: number, reach: number) {
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        const k = key(i, j);
        this.pinned.add(k);
        if (this.live.has(k)) continue;
        const handles: number[] = [];
        for (const item of this.cells.get(k) ?? []) this.build(item, handles);
        this.live.set(k, handles);
      }
    }
    this.physics.step();
  }

  /** take in a patch of the city's fittings; hand the result back to `remove` */
  add(props: Prop[], screens: Screen[] = []): object[] {
    const out: object[] = [];
    for (const p of props) {
      const textured = p.kind === 'vsign';
      const shape = SHAPES[p.kind];
      const style = this.styles[p.kind];
      if (!shape && !textured && !style?.solid && !style?.stairs) continue;
      out.push(this.put(p.x, p.z, { p }));
      if (shape?.hull && !this.hulls.has(p.kind) && style) this.hulls.set(p.kind, [Array.from(style.geometry.getAttribute('position').array)]);
    }
    for (const screen of screens) out.push(this.put(screen.x, screen.z, { screen }));
    return out;
  }

  remove(items: object[]) {
    const gone = new Set(items as Item[]);
    for (const [k, list] of this.cells) {
      const left = list.filter((i) => !gone.has(i));
      if (left.length === list.length) continue;
      if (left.length) this.cells.set(k, left); else this.cells.delete(k);
      this.forget(k);
    }
  }

  private put(x: number, z: number, item: Item): Item {
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    let list = this.cells.get(k);
    if (!list) this.cells.set(k, (list = []));
    list.push(item);
    // (a square already solid is built afresh with the newcomer in it)
    this.forget(k);
    return item;
  }

  private forget(k: number) {
    const handles = this.live.get(k);
    if (!handles) return;
    for (const h of handles) this.physics.drop(h);
    this.live.delete(k);
    this.stale ||= handles.length > 0;
  }

  /**
   * Make solid what is near, near where the hero will be in a moment, and along
   * the line of sight, so that a throw bites the very ledge or sign aimed at.
   */
  update(x: number, z: number, vx = 0, vz = 0, sight?: { x: number; z: number; dx: number; dz: number }) {
    const want = new Set<number>();
    const lead = Math.min(1, 80 / (Math.hypot(vx, vz) + 1e-6));
    for (const [cx, cz] of [[x, z], [x + vx * lead * 0.5, z + vz * lead * 0.5], [x + vx * lead, z + vz * lead]]) {
      for (let i = Math.floor((cx - NEAR) / CELL); i <= Math.floor((cx + NEAR) / CELL); i++) {
        for (let j = Math.floor((cz - NEAR) / CELL); j <= Math.floor((cz + NEAR) / CELL); j++) want.add(key(i, j));
      }
    }
    const seen = new Set<number>();
    if (sight) {
      for (let d = 0; d <= SIGHT; d += CELL / 4) {
        const k = key(Math.floor((sight.x + sight.dx * d) / CELL), Math.floor((sight.z + sight.dz * d) / CELL));
        seen.add(k);
        want.add(k);
      }
    }
    // what is close must be there now; the rest can arrive a few squares a frame
    let near = false, built = 0, changed = false;
    const hx = Math.floor(x / CELL), hz = Math.floor(z / CELL);
    for (const k of want) {
      if (this.live.has(k)) continue;
      const i = Math.floor(k / 4096) - 2048, j = (k % 4096) - 2048;
      const close = seen.has(k) || (Math.abs(i - hx) <= 1 && Math.abs(j - hz) <= 1);
      if (!close && built >= 4) continue;
      const handles: number[] = [];
      for (const item of this.cells.get(k) ?? []) this.build(item, handles);
      this.live.set(k, handles);
      if (!handles.length) continue;
      built++;
      changed = true;
      near ||= close;
    }
    // let go well behind, so that pacing to and fro over a line costs nothing
    if (this.live.size > want.size + 40) {
      for (const [k, handles] of this.live) {
        if (want.has(k) || this.pinned.has(k)) continue;
        for (const h of handles) this.physics.drop(h);
        this.live.delete(k);
        changed ||= handles.length > 0;
      }
    }
    // bringing the queries up to date costs a few milliseconds: not every frame
    this.stale ||= changed;
    this.wait--;
    if (this.stale && (near || this.wait <= 0)) {
      this.physics.step();
      this.stale = false;
      this.wait = 8;
    }
  }

  private build({ p, screen }: Item, out: number[]) {
    const ph = this.physics;
    if (screen) {
      // from the wall out to the face of the screen and its frame
      const back = 0.2;
      out.push(ph.addTurned(screen.x - Math.sin(screen.rot) * back, screen.y, screen.z - Math.cos(screen.rot) * back, screen.w + 0.45, screen.h + 0.45, 0.6, screen.rot).handle);
      return;
    }
    if (!p) return;
    const c = Math.cos(p.rot), s = Math.sin(p.rot);
    const at = (x: number, y: number, z: number) => [p.x + c * x * p.sx + s * z * p.sz, p.y + y * p.sy, p.z - s * x * p.sx + c * z * p.sz] as const;
    if (p.kind === 'vsign') {
      // a blade sign: thin across, standing out from the wall
      out.push(ph.addTurned(p.x, p.y, p.z, 0.14, p.sy, p.sx, p.rot).handle);
      return;
    }
    const style = this.styles[p.kind];
    for (const [w, h, d, y, off] of style?.stairs ?? []) {
      out.push(ph.addTurned(p.x + Math.sin(p.rot) * off, p.y + y, p.z + Math.cos(p.rot) * off, w, h, d, p.rot).handle);
    }
    if (style?.solid) {
      const [w, h, d, y] = style.solid;
      // wall props sit in front of their wall
      const front = p.kind === 'stoop' ? 1.2 : 0;
      out.push(ph.addTurned(p.x + Math.sin(p.rot) * front, p.y + y * p.sy, p.z + Math.cos(p.rot) * front, w * p.sx, h * p.sy, d * p.sz, p.rot).handle);
    }
    const shape = SHAPES[p.kind];
    if (!shape) return;
    const keep = (h: number) => { out.push(h); if (shape.thin) ph.thin.add(h); };
    for (const [w, h, d, x, y, z] of shape.boxes ?? []) keep(ph.addTurned(...at(x, y, z), w * p.sx, h * p.sy, d * p.sz, p.rot).handle);
    for (const [r, h, x, y, z] of shape.cyls ?? []) keep(ph.addCylinder(...at(x, y, z), r * p.sx, h * p.sy).handle);
    for (const cloud of shape.hulls ?? this.hulls.get(p.kind) ?? []) {
      const points = new Float32Array(cloud.length);
      for (let i = 0; i < cloud.length; i += 3) points.set(at(cloud[i], cloud[i + 1], cloud[i + 2]), i);
      const col = ph.addHull(points);
      if (col) keep(col.handle);
    }
  }
}

const key = (i: number, j: number) => (i + 2048) * 4096 + (j + 2048);
