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
const STONE = ['#d9c7a3', '#c9b08a', '#e2d6c0', '#b79c80', '#d2a679', '#c7c0b4'];
const DECO = ['#c9a878', '#a9836a', '#d6c3a0', '#8f8a94', '#b5825c', '#7d8aa6'];
const GLASS = ['#3f78a8', '#4f9ba6', '#35608f', '#7d93b5', '#a8825a', '#5b7f74', '#8a6f9a'];
const OFFICE = ['#b9b4aa', '#9aa0aa', '#c7a98c', '#8e877f', '#aeb9bd'];
const TRIM = ['#e8dcc4', '#d7c3a1', '#b9a48a', '#6b5246', '#5c6b7a', '#2f4858'];

/** brick residential high-rise: setbacks, fire escapes low down, a water tower on top */
export function brickTower(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.r() < 0.7 ? BRICK : BROWN), trim = b.pick(TRIM);
  const style = b.r() < 0.6 ? 2 : 1;
  const h1 = h * b.range(0.62, 0.78), h2 = h1 + (h - h1) * 0.62;
  b.box(lot.x, lot.z, 0, lot.w, h1, lot.d, style, color);
  b.cornice(lot.x, h1, lot.z, lot.w, lot.d, trim, 1.1, 0.8);
  b.dentils(lot, h1 - 1.45, trim);
  b.cornice(lot.x, 4.5, lot.z, lot.w, lot.d, trim, 0.45, 0.3);
  for (let y = 27; y < h1 - 12; y += 25.6) b.cornice(lot.x, y, lot.z, lot.w, lot.d, trim, 0.4, 0.28);
  const iron = b.pick(['#2b2633', '#4a2f2c', '#24413f']);
  for (const s of lot.sides) {
    const len = b.wallLength(lot, s), u = b.range(-0.2, 0.2) * len;
    if (b.r() < 0.6) for (let f = 1; f < 9; f++) b.onWall('escape', lot, s, u + (f % 2 ? 0.45 : -0.45), 4.55 + (f - 1) * 3.2, { color: iron });
  }
  b.shopfront(lot, 0.8);
  const w = lot.w * 0.78, d = lot.d * 0.78;
  b.box(lot.x, lot.z, h1, w, h2 - h1, d, style, color);
  b.cornice(lot.x, h2, lot.z, w, d, trim, 0.8, 0.55);
  b.box(lot.x, lot.z, h2, w * 0.66, h - h2, d * 0.66, style, color);
  b.cornice(lot.x, h, lot.z, w * 0.66, d * 0.66, trim, 0.9, 0.6);
  b.roof(lot.x, h, lot.z, w * 0.66, d * 0.66);
  b.rooftop(lot.x, h, lot.z, w * 0.66, d * 0.66, { water: 0.9 });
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
    if (b.r() < 0.3) for (let y = 10.5; y < Math.min(h1 - 8, 48); y += 3.2) b.onWall('balcony', lot, s, b.wallLength(lot, s) * 0.25, y, { color: '#3b3440' });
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

/** landmark: Brooklyn clock tower above a brick base */
export function clockTower(b: Builder, x: number, z: number) {
  b.box(x, z, 0, 40, 52, 34, 5, '#c0765a');
  b.cornice(x, 52, z, 40, 34, '#efe3cc', 1.2, 0.8);
  b.box(x, z, 52, 14, 80, 14, 10, '#d8c49a');
  b.cornice(x, 132, z, 14, 14, '#efe3cc', 1, 0.8);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) b.prop('clock', x + nx * 7.1, 122, z + nz * 7.1, { rot: Math.atan2(nx, nz), sx: 9, sy: 9 });
  b.prop('pyramid', x, 132, z, { sx: 14, sy: 14, sz: 14, color: '#3f7a70' });
  b.roof(x + 13, 52, z + 10, 14, 14);
}

/** landmark: a steel frame going up, with its crane */
export function construction(b: Builder, x: number, z: number) {
  const w = 34, d = 30;
  b.box(x, z, 0, w, 64, d, 6, '#b9b4aa');
  b.roof(x, 64, z, w, d);
  for (let f = 0; f < 12; f++) b.prop('frame', x, 64 + f * 4, z, { sx: w - 2, sy: 4, sz: d - 2, color: '#c4553a' });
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
