// Building archetypes of the city. Each one writes massing boxes (drawn by the
// facade shader, used for collision) and props that give it depth and silhouette.
import type { Box, District, Prop, PropKind } from './layout';

export interface Side { nx: number; nz: number }
/** a building plot; `sides` are the walls that face a street */
export interface Lot { x: number; z: number; w: number; d: number; sides: Side[] }

type Extra = Partial<Pick<Prop, 'rot' | 'sx' | 'sy' | 'sz' | 'variant' | 'color'>>;

export class Builder {
  district: District = 'midtown';
  constructor(
    readonly r: () => number,
    private boxes: (b: Box) => void,
    private props: (p: Prop) => void,
    private roofs: (x: number, y: number, z: number, w: number, d: number, district: District) => void,
  ) {}

  pick<T>(list: readonly T[]): T { return list[(this.r() * list.length) | 0]; }
  range(a: number, b: number) { return a + this.r() * (b - a); }

  box(x: number, z: number, y0: number, w: number, h: number, d: number, style: number, color: string, round = false) {
    this.boxes({ x, z, y0, w, h, d, style, color, seed: this.r(), round });
  }
  prop(kind: PropKind, x: number, y: number, z: number, e: Extra = {}) {
    this.props({ kind, x, y, z, rot: e.rot ?? 0, sx: e.sx ?? 1, sy: e.sy ?? 1, sz: e.sz ?? 1, variant: e.variant ?? 0, color: e.color });
  }
  /** a flat rooftop with nothing above it */
  roof(x: number, y: number, z: number, w: number, d: number) { this.roofs(x, y, z, w, d, this.district); }

  /** place a prop against a wall, `u` metres along it */
  onWall(kind: PropKind, lot: Lot, side: Side, u: number, y: number, e: Extra = {}, out = 0) {
    const rot = Math.atan2(side.nx, side.nz);
    this.prop(kind, lot.x + side.nx * (lot.w / 2 + out) + Math.cos(rot) * u, y, lot.z + side.nz * (lot.d / 2 + out) - Math.sin(rot) * u, { ...e, rot });
  }
  wallLength(lot: Lot, side: Side) { return side.nx ? lot.d : lot.w; }

  cornice(x: number, y: number, z: number, w: number, d: number, color: string, height = 0.7, over = 0.55) {
    this.prop('cornice', x, y, z, { sx: w + over * 2, sy: height, sz: d + over * 2, color });
  }
  /** a row of little stone teeth under the cornice on street walls */
  dentils(lot: Lot, y: number, color: string) {
    for (const s of lot.sides) this.onWall('dentil', lot, s, 0, y, { sx: this.wallLength(lot, s), color }, 0.02);
  }

  spot(x: number, z: number, w: number, d: number, margin = 3) {
    return { x: x + (this.r() - 0.5) * Math.max(0, w - margin * 2), z: z + (this.r() - 0.5) * Math.max(0, d - margin * 2) };
  }
  quarter() { return ((this.r() * 4) | 0) * Math.PI / 2; }

  /** the usual clutter of a New York roof */
  rooftop(x: number, y: number, z: number, w: number, d: number, opts: { water?: number; garden?: number } = {}) {
    const at = () => this.spot(x, z, w, d, 2.2);
    if (w > 8 && d > 8 && this.r() < (opts.water ?? 0.4)) { const p = at(); this.prop('water', p.x, y, p.z, { sx: this.range(0.75, 1), sy: this.range(0.8, 1.15), sz: 0.9 }); }
    if (w > 7 && this.r() < 0.6) { const p = at(); this.prop('bulkhead', p.x, y, p.z, { rot: this.quarter(), color: this.pick(['#b9a596', '#9a6a58', '#8d93a6']) }); }
    for (let i = 0, n = (this.r() * Math.min(5, (w * d) / 70)) | 0; i < n; i++) { const p = at(); this.prop('ac', p.x, y, p.z, { rot: this.quarter(), sx: this.range(0.7, 1.4), sz: this.range(0.7, 1.3) }); }
    for (let i = 0, n = (this.r() * 3) | 0; i < n; i++) { const p = at(); this.prop(this.pick(['vent', 'skylight', 'chimney', 'dish'] as const), p.x, y, p.z, { rot: this.quarter() }); }
    if (this.r() < (opts.garden ?? 0.08)) for (let i = 0; i < 4; i++) { const p = at(); this.prop('planter', p.x, y, p.z, { rot: this.quarter(), color: this.pick(['#5da85c', '#3f8f62', '#9ab84a', '#d98a4a']) }); }
  }

  /** shop fronts: striped awnings and painted signs at street level */
  shopfront(lot: Lot, chance = 0.7) {
    for (const s of lot.sides) {
      const len = this.wallLength(lot, s);
      for (let u = -len / 2 + 4; u <= len / 2 - 3.5; u += 7.5) {
        if (this.r() > chance) continue;
        const color = this.pick(['#d94f5c', '#1f8f86', '#e59a28', '#5b6fd6', '#4f9a52', '#b5578f', '#e8e2d2']);
        if (this.r() < 0.55) this.onWall('awning', lot, s, u, 2.95, { sx: this.range(3.6, 5.6), color });
        this.onWall('sign', lot, s, u, 3.65, { sx: this.range(4, 5.8), sy: 0.95, variant: (this.r() * 16) | 0 }, 0.09);
      }
    }
  }
}

const BROWN = ['#8a4a36', '#7c3f33', '#9c5a40', '#6f4438', '#a5694a'];
const BRICK = ['#b04a34', '#c4603c', '#96423c', '#c9774a', '#8f5347', '#d08a52', '#7f3a45'];
const PAINTED = ['#6f9ab5', '#d9a35c', '#8fae8a', '#c97a80', '#e3cfa6', '#8b7fb0', '#5f8f95'];
const STONE = ['#d9c7a3', '#c9b08a', '#e2d6c0', '#b79c80', '#d2a679', '#c7c0b4'];
const LOFT = ['#e6dfd0', '#9fae9c', '#8d99ad', '#c0765a', '#d8c49a', '#6f7f8f'];
const DECO = ['#c9a878', '#a9836a', '#d6c3a0', '#8f8a94', '#b5825c', '#7d8aa6'];
const GLASS = ['#3f78a8', '#4f9ba6', '#35608f', '#7d93b5', '#a8825a', '#5b7f74', '#8a6f9a'];
const OFFICE = ['#b9b4aa', '#9aa0aa', '#c7a98c', '#8e877f', '#aeb9bd'];
const TRIM = ['#e8dcc4', '#d7c3a1', '#b9a48a', '#6b5246', '#5c6b7a', '#2f4858'];

/** narrow house of a row: brownstone with stoop and bay, or a painted/brick walk-up */
export function rowhouse(b: Builder, lot: Lot) {
  const kind = b.r();
  const style = kind < 0.45 ? 1 : kind < 0.72 ? 7 : 2;
  const color = b.pick(style === 1 ? BROWN : style === 7 ? PAINTED : BRICK);
  const trim = b.pick(TRIM);
  const floors = 3 + ((b.r() * 3) | 0);
  const h = 1.2 + floors * 3.3 + b.range(0, 1.4);
  b.box(lot.x, lot.z, 0, lot.w, h, lot.d, style, color);
  const main = lot.sides[0];
  const len = b.wallLength(lot, main);
  if (style === 1 && len > 6.5) {
    // a bay window column gives the row its rhythm
    const side = b.r() < 0.5 ? -1 : 1, u = side * len * 0.22, bw = Math.min(3, len * 0.4);
    const rot = Math.atan2(main.nx, main.nz);
    const bx = lot.x + main.nx * ((main.nx ? lot.w : 0) / 2 + 0.55) + Math.cos(rot) * u;
    const bz = lot.z + main.nz * ((main.nz ? lot.d : 0) / 2 + 0.55) - Math.sin(rot) * u;
    const bwx = main.nx ? 1.1 : bw, bwd = main.nx ? bw : 1.1;
    b.box(bx, bz, 0, bwx, h - 1.3, bwd, style, color);
    b.cornice(bx, h - 1.3, bz, bwx, bwd, trim, 0.35, 0.25);
    b.onWall('stoop', lot, main, -u, 0);
  } else if (b.r() < 0.6) b.onWall('stoop', lot, main, b.range(-1, 1), 0);
  if (style === 7 && b.r() < 0.45) {
    const alongX = main.nz !== 0;
    b.prop('gable', lot.x, h, lot.z, { rot: alongX ? 0 : Math.PI / 2, sx: (alongX ? lot.d : lot.w) + 0.4, sy: b.range(2, 3.2), sz: (alongX ? lot.w : lot.d) + 0.3, color: b.pick(['#5a4a5e', '#8a4038', '#3f5c66', '#6b6f80']) });
    b.prop('chimney', lot.x + lot.w * 0.25, h + 0.6, lot.z - lot.d * 0.2);
    return;
  }
  b.cornice(lot.x, h, lot.z, lot.w, lot.d, trim, b.range(0.45, 0.85), b.range(0.25, 0.6));
  b.dentils(lot, h - 0.95, trim);
  b.roof(lot.x, h, lot.z, lot.w, lot.d);
  b.rooftop(lot.x, h, lot.z, lot.w, lot.d, { water: 0.1, garden: 0.12 });
}

/** brick apartment house with fire escapes, shops below and a water tower above */
export function tenement(b: Builder, lot: Lot) {
  const color = b.pick(BRICK), trim = b.pick(TRIM);
  const floors = 5 + ((b.r() * 3) | 0);
  const h = 4.4 + (floors - 1) * 3.2;
  b.box(lot.x, lot.z, 0, lot.w, h, lot.d, 2, color);
  b.cornice(lot.x, h, lot.z, lot.w, lot.d, trim, 1.0, 0.7);
  b.dentils(lot, h - 1.35, trim);
  b.cornice(lot.x, 4.5, lot.z, lot.w, lot.d, trim, 0.35, 0.22);
  const iron = b.pick(['#2b2633', '#4a2f2c', '#24413f']);
  for (const s of lot.sides) {
    const len = b.wallLength(lot, s);
    const u = b.range(-0.15, 0.15) * len;
    if (b.r() < 0.75) for (let f = 1; f < floors; f++) b.onWall('escape', lot, s, u + (f % 2 ? 0.45 : -0.45), 4.55 + (f - 1) * 3.2, { color: iron });
    for (let f = 1; f < floors; f++) if (b.r() < 0.3) b.onWall('acwin', lot, s, b.range(-len / 2 + 1, len / 2 - 1), 4.4 + (f - 1) * 3.2);
  }
  b.shopfront(lot, 0.75);
  b.roof(lot.x, h, lot.z, lot.w, lot.d);
  b.rooftop(lot.x, h, lot.z, lot.w, lot.d, { water: 0.65 });
}

/** cast-iron loft: tall arched windows and a heavy bracketed cornice */
export function loft(b: Builder, lot: Lot) {
  const color = b.pick(LOFT), trim = b.pick(['#f0e8d8', '#3b4a55', '#a5533c', '#d8c9a8']);
  const floors = 4 + ((b.r() * 3) | 0);
  const h = 4.6 + floors * 4.1;
  b.box(lot.x, lot.z, 0, lot.w, h, lot.d, 5, color);
  b.cornice(lot.x, h, lot.z, lot.w, lot.d, trim, 1.35, 0.95);
  b.dentils(lot, h - 1.75, trim);
  b.cornice(lot.x, 4.7, lot.z, lot.w, lot.d, trim, 0.5, 0.35);
  for (const s of lot.sides) {
    const len = b.wallLength(lot, s);
    if (b.r() < 0.4) for (let f = 1; f <= floors - 1; f++) b.onWall('escape', lot, s, len * 0.2 + (f % 2 ? 0.45 : -0.45), 4.75 + (f - 1) * 4.1, { color: '#2b2633' });
    if (b.r() < 0.35) b.onWall('vsign', lot, s, -len * 0.3, b.range(9, h - 5), { sx: 1.5, sy: 6, variant: (b.r() * 8) | 0 }, 1.05);
  }
  b.shopfront(lot, 0.8);
  b.roof(lot.x, h, lot.z, lot.w, lot.d);
  b.rooftop(lot.x, h, lot.z, lot.w, lot.d, { water: 0.6 });
}

/** pre-war apartment block: limestone or pale brick with setback top floors */
export function prewar(b: Builder, lot: Lot, h: number) {
  const color = b.pick(STONE), trim = b.pick(TRIM);
  const h1 = h * b.range(0.72, 0.85);
  b.box(lot.x, lot.z, 0, lot.w, h1, lot.d, 3, color);
  b.cornice(lot.x, h1, lot.z, lot.w, lot.d, trim, 0.9, 0.7);
  b.cornice(lot.x, 7.2, lot.z, lot.w, lot.d, trim, 0.5, 0.4);
  b.cornice(lot.x, h1 - 6.4, lot.z, lot.w, lot.d, trim, 0.4, 0.3);
  b.dentils(lot, h1 - 1.25, trim);
  const w = lot.w * 0.68, d = lot.d * 0.68;
  b.box(lot.x, lot.z, h1, w, h - h1, d, 3, color);
  b.cornice(lot.x, h, lot.z, w, d, trim, 0.8, 0.5);
  b.rooftop(lot.x, h, lot.z, w, d, { water: 0.85 });
  b.roof(lot.x, h, lot.z, w, d);
  for (const s of lot.sides) {
    b.onWall('awning', lot, s, 0, 3.4, { sx: 3.4, color: b.pick(['#2f6b52', '#8c2f3c', '#27406e']) });
    if (b.r() < 0.3) for (let y = 10.5; y < h1 - 8; y += 3.2) b.onWall('balcony', lot, s, b.wallLength(lot, s) * 0.25, y, { color: '#3b3440' });
  }
}

/** art deco tower: stepped tiers, vertical stone fins and a crown with a needle */
export function deco(b: Builder, lot: Lot, h: number, crown = true) {
  const color = b.pick(DECO), trim = b.pick(['#e6d3ac', '#f0e6cf', '#b98f63']);
  const tiers = h > 110 ? 4 : 3;
  let w = lot.w, d = lot.d, y = 0;
  const cuts = tiers === 4 ? [0.38, 0.66, 0.86, 1] : [0.55, 0.82, 1];
  for (let i = 0; i < tiers; i++) {
    const top = h * cuts[i];
    b.box(lot.x, lot.z, y, w, top - y, d, 4, color);
    b.cornice(lot.x, top, lot.z, w, d, trim, 0.9, 0.3);
    const tier: Lot = { x: lot.x, z: lot.z, w, d, sides: [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }] };
    for (const s of tier.sides) {
      const len = b.wallLength(tier, s), n = Math.max(2, Math.round(len / 5.2));
      for (let k = 0; k <= n; k++) b.onWall('pier', tier, s, -len / 2 + (k / n) * len, y, { sx: k === 0 || k === n ? 1.1 : 0.55, sy: top - y + (k % 2 ? 1 : 2.4), sz: 0.5, color: trim });
    }
    y = top;
    w *= 0.76; d *= 0.76;
  }
  w /= 0.76; d /= 0.76;
  if (crown) b.prop('spire', lot.x, h, lot.z, { sx: w * 0.82, sy: h * b.range(0.16, 0.26), sz: d * 0.82, color: trim });
  else { b.roof(lot.x, h, lot.z, w, d); b.rooftop(lot.x, h, lot.z, w, d, { water: 0.7 }); }
}

/** modern glass towers in several silhouettes */
export function glassTower(b: Builder, lot: Lot, h: number) {
  const color = b.pick(GLASS), form = b.r();
  const style = b.r() < 0.22 ? 9 : 0;
  const lit = b.pick(['#7fe8ff', '#ffd07a', '#ff7fb0', '#b9a2ff']);
  // a low stone podium with shops
  const ph = b.range(9, 14);
  b.box(lot.x, lot.z, 0, lot.w, ph, lot.d, 6, b.pick(OFFICE));
  b.cornice(lot.x, ph, lot.z, lot.w, lot.d, '#d8d2c4', 0.6, 0.4);
  b.shopfront(lot, 0.55);
  for (let i = 0; i < 5; i++) { const p = b.spot(lot.x, lot.z, lot.w, lot.d, 1.5); b.prop('planter', p.x, ph, p.z, { color: '#4f9a62' }); }
  const w = lot.w * 0.78, d = lot.d * 0.78;
  if (form < 0.22) {
    const s = Math.min(w, d);
    b.box(lot.x, lot.z, ph, s, h - ph, s, style, color, true);
    b.prop('crown', lot.x, h, lot.z, { sx: s * 0.86, sy: 1.6, sz: s * 0.86, color: lit });
    b.prop('antenna', lot.x, h, lot.z, { sy: b.range(0.8, 1.6) });
  } else if (form < 0.45) {
    b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
    b.prop('wedge', lot.x, h, lot.z, { rot: b.quarter() % Math.PI, sx: Math.min(w, d), sy: Math.min(w, d) * b.range(0.4, 0.8), sz: Math.min(w, d), color });
  } else if (form < 0.7) {
    // stack of shifted slabs
    let y = ph;
    const n = 4;
    for (let i = 0; i < n; i++) {
      const seg = (h - ph) / n;
      const dx = (i % 2 ? 1 : -1) * w * 0.07, dz = (i % 3 === 1 ? 1 : -1) * d * 0.07;
      b.box(lot.x + dx, lot.z + dz, y, w * 0.86, seg, d * 0.86, style, color);
      b.cornice(lot.x + dx, y + seg, lot.z + dz, w * 0.86, d * 0.86, '#dfe6ee', 0.45, 0.35);
      y += seg;
    }
    b.roof(lot.x + w * 0.07, h, lot.z - d * 0.07, w * 0.86, d * 0.86);
    b.rooftop(lot.x, h, lot.z, w * 0.7, d * 0.7, { water: 0 });
  } else {
    b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
    b.cornice(lot.x, h, lot.z, w, d, '#cfd8e4', 1.4, 0.2);
    b.prop('crown', lot.x, h + 1.4, lot.z, { sx: w, sy: 0.5, sz: d, color: lit });
    b.roof(lot.x, h, lot.z, w, d);
    b.rooftop(lot.x, h, lot.z, w, d, { water: 0.1 });
  }
}

/** mid-century office slab with ribbon windows */
export function office(b: Builder, lot: Lot, h: number) {
  const color = b.pick(OFFICE);
  b.box(lot.x, lot.z, 0, lot.w, h, lot.d, 6, color);
  b.cornice(lot.x, h, lot.z, lot.w, lot.d, '#d9d2c2', 1.1, 0.15);
  b.cornice(lot.x, 4.6, lot.z, lot.w, lot.d, '#d9d2c2', 0.5, 0.9);
  b.shopfront(lot, 0.6);
  b.roof(lot.x, h, lot.z, lot.w, lot.d);
  b.rooftop(lot.x, h, lot.z, lot.w, lot.d, { water: 0.25 });
  if (b.r() < 0.25) b.prop('billboard', lot.x, h + 4.6, lot.z, { rot: b.quarter(), sx: 11, sy: 5.5, variant: (b.r() * 10) | 0 });
}

export function warehouse(b: Builder, lot: Lot) {
  const color = b.pick(['#8a6b52', '#6f7f74', '#9a5a44', '#7a7f8c', '#a58a5c']);
  const h = b.range(9, 16);
  b.box(lot.x, lot.z, 0, lot.w, h, lot.d, 8, color);
  b.cornice(lot.x, h, lot.z, lot.w, lot.d, '#b8a892', 0.5, 0.2);
  if (b.r() < 0.55) b.prop('sawtooth', lot.x, h, lot.z, { sx: lot.w - 1, sy: 3, sz: lot.d - 1, color: '#8b93a0' });
  else {
    b.roof(lot.x, h, lot.z, lot.w, lot.d);
    b.rooftop(lot.x, h, lot.z, lot.w, lot.d, { water: 0.5 });
  }
}

/** landmark: brick church with a tall steeple */
export function church(b: Builder, x: number, z: number) {
  const brick = '#9c5b48', slate = '#46586a', stone = '#e6dcc6';
  b.box(x - 6, z, 0, 34, 15, 18, 10, brick);
  b.prop('gable', x - 6, 15, z, { rot: Math.PI / 2, sx: 18.6, sy: 9, sz: 34.4, color: slate });
  b.box(x + 16, z, 0, 10, 34, 10, 10, brick);
  b.cornice(x + 16, 34, z, 10, 10, stone, 0.9, 0.5);
  b.cornice(x + 16, 22, z, 10, 10, stone, 0.5, 0.3);
  b.prop('pyramid', x + 16, 34, z, { sx: 9.4, sy: 22, sz: 9.4, color: slate });
  for (const dz of [-9.2, 9.2]) for (let dx = -20; dx <= 6; dx += 6.5) b.prop('pier', x + dx, 0, z + dz, { sx: 1.3, sy: 12.5, sz: 1.3, color: stone });
  for (let i = 0; i < 12; i++) b.prop('tree', x + b.range(-26, 24), 0, z + (b.r() < 0.5 ? -1 : 1) * b.range(16, 27), { sy: b.range(0.8, 1.2), variant: (b.r() * 3) | 0, color: b.pick(['#4f9a5c', '#c98f3c', '#b5623e']) });
}

/** landmark: Brooklyn clock tower above a row of lofts */
export function clockTower(b: Builder, x: number, z: number) {
  b.box(x, z, 0, 40, 24, 34, 5, '#c0765a');
  b.cornice(x, 24, z, 40, 34, '#efe3cc', 1.2, 0.8);
  b.box(x, z, 24, 13, 30, 13, 10, '#d8c49a');
  b.cornice(x, 54, z, 13, 13, '#efe3cc', 1, 0.8);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) b.prop('clock', x + nx * 6.6, 47, z + nz * 6.6, { rot: Math.atan2(nx, nz), sx: 8, sy: 8 });
  b.prop('pyramid', x, 54, z, { sx: 13, sy: 9, sz: 13, color: '#3f7a70' });
  b.roof(x + 12, 24, z + 9, 14, 14);
}

/** landmark: a steel frame going up, with its crane */
export function construction(b: Builder, x: number, z: number) {
  const w = 34, d = 30;
  b.box(x, z, 0, w, 14, d, 6, '#b9b4aa');
  b.roof(x, 14, z, w, d);
  for (let f = 0; f < 6; f++) b.prop('frame', x, 14 + f * 4, z, { sx: w - 2, sy: 4, sz: d - 2, color: '#c4553a' });
  b.prop('crane', x + w / 2 + 4, 0, z - d / 2 + 4, { rot: b.quarter() });
  for (let i = 0; i < 6; i++) b.prop('container', x - 24 + i * 9, 0, z + 24, { color: b.pick(['#c2493d', '#2f7d8c', '#d9962b']) });
}

/** landmark: the tallest tower of the skyline */
export function crownTower(b: Builder, x: number, z: number) {
  const lot: Lot = { x, z, w: 52, d: 52, sides: [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }] };
  deco(b, lot, 196);
  b.shopfront(lot, 0.8);
  for (const [dx, dz] of [[-19, -19], [19, -19], [-19, 19], [19, 19]]) b.prop('spire', x + dx, 196 * 0.38, z + dz, { sx: 6, sy: 16, sz: 6, color: '#f0e6cf' });
}
