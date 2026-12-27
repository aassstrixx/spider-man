// Where the city's signs go, by rule. Shops wear them at street level: a board
// over the window, an awning, a blade sign, neon and lettering on the glass.
// Homes carry none (stoops and fire escapes instead). Up high there is only the
// odd painted advertisement on a party wall or a billboard on a low roof; the
// great screens belong to Times Square alone (boards.ts). Every name is invented.
import { rng } from '../../core/math';
import { LETTER_FIRST, LETTER_COUNT, NEON_COUNT, SHOP_COUNT, WINDOW_FIRST, WINDOW_COUNT } from '../textures';
import type { Prop, PropKind, Screen } from '../layout';
import { adZone } from './adzones';
import { lookOf, outline, type Quads } from './buildings';
import { buildingAt, data, type Block, type CityChunk } from './data';
import { Kind, Style } from './format';

/** what stands at the foot of a wall */
export type Front = 'shop' | 'home' | 'blank';

type Seg = [number, number, number, number, number]; // ax, az, bx, bz, width
const CELL = 60;
const cell = (i: number, j: number) => (i + 2048) * 4096 + j + 2048;
let streets: Map<number, Seg[]> | null = null;

function index() {
  if (streets) return streets;
  streets = new Map();
  for (const chunk of data.chunks) {
    for (const s of chunk.streets) {
      if (s.kind !== Kind.Street || s.width < 6) continue;
      for (let i = 1; i < s.points.length; i++) {
        const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i];
        const seg: Seg = [ax, az, bx, bz, s.width];
        for (let x = Math.floor((Math.min(ax, bx) - 28) / CELL); x <= Math.floor((Math.max(ax, bx) + 28) / CELL); x++) {
          for (let z = Math.floor((Math.min(az, bz) - 28) / CELL); z <= Math.floor((Math.max(az, bz) + 28) / CELL); z++) {
            const k = cell(x, z);
            (streets.get(k) ?? streets.set(k, []).get(k)!).push(seg);
          }
        }
      }
    }
  }
  return streets;
}

/** the width of an avenue or a great cross street, which is lined with shops */
const AVENUE = 15;
/** midtown, where the cross streets trade too */
const core = (x: number, z: number) => x > -620 && x < 920 && z > -980 && z < 960;

export interface Facing { front: Front; /** width of the street in front, 0 if there is none */ road: number; /** from the wall to the kerb */ walk: number; /** the height of whatever is built against this wall */ against: number }

/** what each wall was found to face: several hands ask, and the answer does not change */
const faced = new WeakMap<Block, Map<number, [number, number, number, number, Facing]>>();

/** what a wall from a to b faces, and so what belongs at its foot */
export function facing(b: Block, k: number, ax: number, az: number, bx: number, bz: number): Facing {
  let walls = faced.get(b);
  if (!walls) faced.set(b, (walls = new Map()));
  const known = walls.get(k);
  if (known && known[0] === ax && known[1] === az && known[2] === bx && known[3] === bz) return known[4];
  const found = faces(b, k, ax, az, bx, bz);
  walls.set(k, [ax, az, bx, bz, found]);
  return found;
}

function faces(b: Block, k: number, ax: number, az: number, bx: number, bz: number): Facing {
  const L = Math.hypot(bx - ax, bz - az);
  const nx = -(bz - az) / L, nz = (bx - ax) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
  const r = rng(b.seed * 997 + k * 31 + Math.round(mx) * 7 + Math.round(mz));
  const hard = buildingAt(mx + nx * 1.2, mz + nz * 1.2);
  if (hard && hard !== b) return { front: hard.h < b.h - 9 && L >= 8 && r() < 0.1 ? 'blank' : 'home', road: 0, walk: 0, against: hard.h };
  // the nearest street that lies out in front
  let road = 0, walk = Infinity, avenue = false;
  for (const [sx, sz, ex, ez, width] of index().get(cell(Math.floor(mx / CELL), Math.floor(mz / CELL))) ?? []) {
    const dx = ex - sx, dz = ez - sz;
    const t = Math.min(1, Math.max(0, ((mx - sx) * dx + (mz - sz) * dz) / (dx * dx + dz * dz || 1)));
    const px = sx + dx * t - mx, pz = sz + dz * t - mz, d = Math.hypot(px, pz);
    if (width >= AVENUE && d < 34) avenue = true;
    const kerb = d - width / 2;
    if (kerb < 12 && px * nx + pz * nz > d * 0.6 && kerb < walk) { walk = kerb; road = width; }
  }
  if (!road) return { front: 'home', road: 0, walk: 0, against: 0 };
  const trade = road >= AVENUE || b.style === Style.CastIron || b.style === Style.LowBlock || (core(mx, mz) && r() < 0.65) || (avenue && r() < 0.6) || r() < 0.04;
  return { front: trade ? 'shop' : 'home', road, walk, against: 0 };
}

export interface Signage {
  props: Prop[];
  /** screens and boards, kept to the advertising zones */
  screens: Screen[];
  /** steel legs under the billboards: [x, z, foot, head] */
  legs: [number, number, number, number][];
}

const AWNINGS = ['#8a1c28', '#1c4a38', '#1a2a5a', '#2a2a30', '#b0561a', '#6a1a4a', '#14606a', '#a88a20'];
const ESCAPES = ['#26222c', '#5a2420', '#3a4048'];

/** the dressing of every street front in one chunk of the city */
export function signage(chunk: CityChunk): Signage {
  const props: Prop[] = [], screens: Screen[] = [], legs: Signage['legs'] = [];
  const put = (kind: PropKind, x: number, y: number, z: number, rot: number, extra: Partial<Prop> = {}) => props.push({ kind, x, y, z, rot, sx: 1, sy: 1, sz: 1, variant: 0, ...extra });
  for (const b of chunk.buildings) {
    if (b.h <= 8 || b.x0 > b.x1) continue;
    const style = lookOf(b).style;
    if (style === 8 || style === 11) continue;
    const ring = outline(b);
    let billboard = false, stooped = false;
    for (let k = 0; k < ring.length; k++) {
      const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 4) continue;
      const f = facing(b, k, ax, az, bx, bz);
      const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
      const rot = Math.atan2(nx, nz);
      const at = (u: number, off: number): [number, number] => [ax + tx * u + nx * off, az + tz * u + nz * off];
      const r = rng(b.seed * 613 + k * 53 + Math.round(ax) + Math.round(az) * 3);
      if (f.front === 'blank') continue;
      // (round the great square the walls belong to the boards, not to ladders and blade signs)
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, grand = Math.abs(mx) < 75 && mz > -300 && mz < 260;
      if (f.front === 'home') {
        if (grand || !f.road || (b.style !== Style.Walkup && b.style !== Style.Prewar) || b.h > 40) continue;
        if (!stooped && L >= 5 && f.walk > 2.8 && r() < 0.6) {
          stooped = true;
          const [x, z] = at(Math.min(L - 1.6, Math.max(1.6, L * (0.25 + 0.5 * r()))), 0);
          put('stoop', x, 0, z, rot);
        }
        if (b.h >= 12 && L >= 6 && r() < 0.45) {
          const [x, z] = at(L * (0.35 + 0.3 * r()), 0.02);
          const color = ESCAPES[(r() * ESCAPES.length) | 0];
          for (let y = 4.5; y < b.h - 3.2; y += 3.3) put('escape', x, y, z, rot, { color });
        }
        continue;
      }
      // ---- shops, bay by bay, in step with the windows painted behind them
      for (let bay = 0; bay * 4.2 < L - 1; bay++) {
        let u0 = Math.max(0.55, bay * 4.2 + 0.2);
        if (r() < 0.25 && (bay + 2) * 4.2 <= L) bay++; // a shop two bays wide
        const u1 = Math.min(L - 0.55, (bay + 1) * 4.2 - 0.2);
        const w = u1 - u0;
        if (w < 2.2) continue;
        const um = (u0 + u1) / 2, name = (r() * SHOP_COUNT) | 0;
        if (r() < 0.9) {
          const [x, z] = at(um, 0.2);
          put('sign', x, 3.86, z, rot, { sx: w, sy: Math.min(0.8, w * 0.2), variant: name });
        }
        if (r() < 0.4) {
          const [x, z] = at(um, 0.02);
          put('awning', x, 3.3, z, rot, { sx: w - 0.1, color: AWNINGS[(r() * AWNINGS.length) | 0] });
        }
        if (!grand && r() < 0.16) {
          const [x, z] = at(u0 + 0.35, 0.55);
          put('vsign', x, 5.7, z, rot, { sx: 0.72, sy: 2.4, variant: (r() * NEON_COUNT) | 0 });
        }
        if (r() < 0.4) {
          const [x, z] = at(u0 + w * (0.25 + 0.2 * r()), 0.12);
          put('sign', x, 2.28, z, rot, { sx: Math.min(1.7, w * 0.6), sy: Math.min(0.57, w * 0.2), variant: WINDOW_FIRST + ((r() * WINDOW_COUNT) | 0) });
        }
        if (r() < 0.3) {
          // (in front of the goods on the sill)
          const [x, z] = at(um, 0.25);
          put('sign', x, 0.92, z, rot, { sx: Math.min(2.8, w * 0.75), sy: Math.min(0.6, w * 0.16), variant: LETTER_FIRST + ((r() * LETTER_COUNT) | 0) });
        }
        u0 = u1;
      }
      // ---- great boards only where the city really has them
      const zone = grand ? null : adZone((ax + bx) / 2, (az + bz) / 2);
      if (zone?.kind === 'facade' && f.road >= AVENUE && L >= 9 && b.h >= 14) {
        // screens let into the fronts that look onto the second square
        const w = Math.min(L - 1.6, 9 + r() * 8), y0 = 7.5, h = Math.min(b.h - y0 - 1, w * (0.5 + r() * 0.6));
        const [x, z] = at(L / 2, 0.22);
        if (h > 3.5 && !buildingAt(x + nx * 0.5, z + nz * 0.5)) screens.push({ x, y: y0 + h / 2, z, rot, w, h, kind: w > h * 1.45 ? 'wide' : w < h * 0.7 ? 'tall' : 'square', seed: r(), mode: 'led' });
      } else if (zone?.kind === 'approach' && !billboard && f.road && b.h >= 9 && b.h <= 26 && L >= 10 && r() < 0.3) {
        // a printed board on its own steel frame over a low roof, facing the traffic
        billboard = true;
        const w = Math.min(L - 1.5, 8 + r() * 5), h = w * 0.5;
        const [x, z] = at(L / 2, -1.2);
        screens.push({ x, y: b.h + 1.6 + h / 2, z, rot, w, h, kind: 'wide', seed: r(), mode: 'print' });
        for (const side of [-0.36, 0.36]) legs.push([x + tx * w * side - nx * 0.35, z + tz * w * side - nz * 0.35, b.h, b.h + 1.6 + h * 0.6]);
      }
    }
  }
  return { props, screens, legs };
}

/** the legs, as plain steel in the chunk's trim */
export function standLegs(q: Quads, legs: Signage['legs']) {
  for (const [x, z, y0, y1] of legs) {
    const s = 0.12, color = '#3a3842';
    const c = [[x - s, z - s], [x + s, z - s], [x + s, z + s], [x - s, z + s]];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4];
      q.quad([ax, y0, az], [ax, y1, az], [bx, y1, bz], [bx, y0, bz], color);
    }
  }
}
