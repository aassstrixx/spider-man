// Building archetypes of the city. Each one writes massing boxes (drawn by the
// facade shader, used for collision) and props that give it depth and silhouette.
import type { Activity, Box, City, District, Prop, PropKind, Screen, Spot } from './layout';
import { WALLS, type Walls } from './palette';
import { SIGN_SETS, type Business } from './businesses';

export interface Side { nx: number; nz: number }
/** a building plot; `sides` are the walls that face a street */
export interface Lot { x: number; z: number; w: number; d: number; sides: Side[] }

/** cross-section of a massing volume */
export const SQUARE = 0, ROUND = 1, OCTAGON = 2;

type Extra = Partial<Pick<Prop, 'rot' | 'sx' | 'sy' | 'sz' | 'variant' | 'color'>>;

/** the shader's hash, so that fittings line up with the windows it draws */
const fract = (x: number) => x - Math.floor(x);
function h21(x: number, y: number) {
  let px = fract(x * 123.34), py = fract(y * 456.21);
  const d = px * (px + 45.32) + py * (py + 45.32);
  px += d; py += d;
  return fract(px * py);
}

export class Builder {
  district: District = 'midtown';
  /** what the next shopfront must be, when a block is given over to it */
  business: Business | null = null;
  readonly spots: Spot[] = [];
  readonly screens: Screen[] = [];
  readonly stops: City['stops'] = [];
  readonly doors: City['doors'] = [];
  constructor(
    readonly r: () => number,
    private boxes: (b: Box) => void,
    private props: (p: Prop) => void,
    private roofs: (x: number, y: number, z: number, w: number, d: number, district: District) => void,
  ) {}

  pick<T>(list: readonly T[]): T { return list[(this.r() * list.length) | 0]; }
  range(a: number, b: number) { return a + this.r() * (b - a); }
  /** the district's wall colours */
  get walls(): Walls { return (WALLS as Partial<Record<District, Walls>>)[this.district] ?? WALLS.brooklyn; }

  /** returns the seed the facade is drawn with */
  box(x: number, z: number, y0: number, w: number, h: number, d: number, style: number, color: string, shape = SQUARE, flood = false): number {
    const seed = this.r();
    this.boxes({ x, z, y0, w, h, d, style, color, seed, shape, flood });
    return seed;
  }
  prop(kind: PropKind, x: number, y: number, z: number, e: Extra = {}) {
    this.props({ kind, x, y, z, rot: e.rot ?? 0, sx: e.sx ?? 1, sy: e.sy ?? 1, sz: e.sz ?? 1, variant: e.variant ?? 0, color: e.color });
  }
  /** a flat rooftop with nothing above it */
  roof(x: number, y: number, z: number, w: number, d: number) { this.roofs(x, y, z, w, d, this.district); }

  spot(x: number, y: number, z: number, yaw: number, act: Activity) { this.spots.push({ x, y, z, yaw, act }); }
  /** a few people together: a circle that faces inwards */
  group(x: number, z: number, n: number, act: Activity) {
    const turn = this.range(0, 6.28);
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2;
      const gx = x + Math.sin(a) * 0.65, gz = z + Math.cos(a) * 0.65;
      this.spot(gx, 0, gz, a + Math.PI, act);
    }
  }

  /** place a prop against a wall, `u` metres along it */
  onWall(kind: PropKind, lot: Lot, side: Side, u: number, y: number, e: Extra = {}, out = 0) {
    const p = this.wallPoint(lot, side, u, out);
    this.prop(kind, p.x, y, p.z, { ...e, rot: p.rot });
  }
  wallPoint(lot: Lot, side: Side, u: number, out = 0) {
    const rot = Math.atan2(side.nx, side.nz);
    return { x: lot.x + side.nx * (lot.w / 2 + out) + Math.cos(rot) * u, z: lot.z + side.nz * (lot.d / 2 + out) - Math.sin(rot) * u, rot };
  }
  wallLength(lot: Lot, side: Side) { return side.nx ? lot.d : lot.w; }

  /** a lit screen on a wall */
  screen(lot: Lot, side: Side, u: number, y: number, w: number, h: number, kind: Screen['kind']) {
    const p = this.wallPoint(lot, side, u, kind === 'ticker' ? 0.7 : 0.45);
    this.screens.push({ x: p.x, y, z: p.z, rot: p.rot, w, h, kind, seed: this.r() });
  }
  /** a narrow sign standing out from the wall at right angles */
  blade(lot: Lot, side: Side, u: number, y: number) {
    this.onWall('vsign', lot, side, u, y, { sx: 1.1, sy: 4.4, variant: (this.r() * 8) | 0 }, 0.75);
  }

  cornice(x: number, y: number, z: number, w: number, d: number, color: string, height = 0.7, over = 0.55) {
    this.prop('cornice', x, y, z, { sx: w + over * 2, sy: height, sz: d + over * 2, color });
  }
  /** a row of little stone teeth under the cornice on street walls */
  dentils(lot: Lot, y: number, color: string) {
    for (const s of lot.sides) this.onWall('dentil', lot, s, 0, y, { sx: this.wallLength(lot, s), color }, 0.02);
  }
  /** a random point on a roof, clear of its edge */
  within(x: number, z: number, w: number, d: number, margin = 3) {
    return { x: x + (this.r() - 0.5) * Math.max(0, w - margin * 2), z: z + (this.r() - 0.5) * Math.max(0, d - margin * 2) };
  }
  quarter() { return ((this.r() * 4) | 0) * Math.PI / 2; }

  /** the usual clutter of a New York roof */
  rooftop(x: number, y: number, z: number, w: number, d: number, opts: { water?: number; garden?: number } = {}) {
    const at = () => this.within(x, z, w, d, 2.2);
    if (w > 8 && d > 8 && this.r() < (opts.water ?? 0.4)) { const p = at(); this.prop('water', p.x, y, p.z, { sx: this.range(0.75, 1), sy: this.range(0.8, 1.15), sz: 0.9 }); }
    if (w > 7 && this.r() < 0.6) { const p = at(); this.prop('bulkhead', p.x, y, p.z, { rot: this.quarter(), color: this.pick(this.walls.stone) }); }
    for (let i = 0, n = (this.r() * Math.min(5, (w * d) / 70)) | 0; i < n; i++) { const p = at(); this.prop('ac', p.x, y, p.z, { rot: this.quarter(), sx: this.range(0.7, 1.4), sz: this.range(0.7, 1.3) }); }
    for (let i = 0, n = (this.r() * 3) | 0; i < n; i++) { const p = at(); this.prop(this.pick(['vent', 'skylight', 'chimney', 'dish'] as const), p.x, y, p.z, { rot: this.quarter() }); }
    if (w > 10 && this.r() < 0.6) { const p = at(); this.prop('duct', p.x, y, p.z, { rot: this.quarter(), sx: this.range(0.8, 1.3) }); }
    if (w > 8 && this.r() < 0.22) { const p = at(); this.prop('rooflamp', p.x, y, p.z, { rot: this.quarter() }); }
    if (this.r() < (opts.garden ?? 0.34)) for (let i = 0; i < 4; i++) {
      const p = at(), color = this.pick(['#3a8a52', '#2f7a5a', '#6a8a34', '#8a7a30']);
      if (this.r() < 0.5) this.prop('bush', p.x, y, p.z, { sx: this.range(0.9, 1.6), sy: this.range(0.9, 1.8), sz: this.range(0.9, 1.6), rot: this.range(0, 6), color });
      else this.prop('planter', p.x, y, p.z, { rot: this.quarter(), color });
    }
  }

  /** what moves into a street-level bay */
  private tenant(): Business {
    if (this.business) return this.business;
    const bank = this.district === 'finance' ? 0.3 : 0.03;
    const food = this.district === 'brooklyn' || this.district === 'uptown' ? 0.3 : 0.36;
    const t = this.r();
    if (t < bank) return 'bank';
    if (t < bank + food * 0.55) return 'cafe';
    if (t < bank + food) return 'diner';
    return 'shop';
  }

  /** street level: shops, cafés with their tables, banks with their columns, picture palaces */
  shopfront(lot: Lot, chance = 0.7) {
    for (const s of lot.sides) {
      const len = this.wallLength(lot, s);
      // the doorway people walk in and out of
      const door = this.wallPoint(lot, s, this.range(-0.25, 0.25) * len, 0.2);
      this.doors.push({ x: door.x, z: door.z, nx: s.nx, nz: s.nz });
      const special = this.business ?? (len > 13 && this.r() < (this.district === 'finance' ? 0.34 : 0.035) ? 'bank' : null);
      if (special === 'bank' || special === 'cinema' || special === 'theatre') { this.frontage(lot, s, special); continue; }
      for (let u = -len / 2 + 4; u <= len / 2 - 3.5; u += 7.5) {
        if (this.r() > chance) continue;
        let kind = this.tenant();
        if (kind === 'bank') kind = 'shop';
        const color = this.pick(kind === 'cafe' ? ['#1e5a48', '#7a2a34', '#8a5a20', '#2a3a6a'] : kind === 'diner' ? ['#7a1e2a', '#14463a', '#3a2440'] : ['#8a3440', '#146a64', '#9a6a18', '#38406a', '#2a6a44', '#c8bca0']);
        if (kind !== 'shop' || this.r() < 0.55) this.onWall('awning', lot, s, u, 2.95, { sx: this.range(3.6, 5.6), color });
        this.onWall('sign', lot, s, u, 3.85, { sx: this.range(4, 5.8), sy: 0.95, variant: this.pick(SIGN_SETS[kind]) }, 0.09);
        if (kind === 'cafe' || kind === 'diner') this.terrace(lot, s, u, color);
      }
    }
  }

  /** tables on the pavement, with people at them */
  private terrace(lot: Lot, side: Side, u: number, color: string) {
    for (const du of [-1.6, 1.6]) {
      if (this.r() < 0.2) continue;
      const p = this.wallPoint(lot, side, u + du, 1.55);
      this.prop('cafe', p.x, 0, p.z, { rot: p.rot, variant: this.r() < 0.5 ? 1 : 0, color });
      // a chair either side of the table, along the wall
      for (const k of [-1, 1]) {
        if (this.r() < 0.35) continue;
        this.spot(p.x + Math.cos(p.rot) * 0.66 * k, 0, p.z - Math.sin(p.rot) * 0.66 * k, p.rot - (k * Math.PI) / 2, 'sit');
      }
    }
  }

  /** a whole side given to one establishment */
  private frontage(lot: Lot, side: Side, kind: 'bank' | 'cinema' | 'theatre') {
    const len = this.wallLength(lot, side), w = Math.min(len - 2, 16);
    const sign = this.pick(SIGN_SETS[kind]);
    if (kind === 'bank') {
      this.onWall('portico', lot, side, 0, 0, { sx: w }, 0.05);
      this.onWall('sign', lot, side, 0, 5.75, { sx: w * 0.62, sy: 0.9, variant: sign }, 1.32);
    } else {
      this.onWall('marquee', lot, side, 0, 3.5, { sx: w }, 0.05);
      this.onWall('sign', lot, side, 0, 4.25, { sx: w * 0.8, sy: 1.15, variant: sign }, 2.42);
      this.onWall('vsign', lot, side, w * 0.44, 10.5, { sx: 1.6, sy: 8, variant: kind === 'cinema' ? 3 : 6 }, 1.1);
      // a queue along the pavement
      const n = 5 + ((this.r() * 8) | 0);
      for (let i = 0; i < n; i++) {
        const p = this.wallPoint(lot, side, -w / 2 + 1 + i * 0.72, 1.5 + (i % 2) * 0.15);
        this.spot(p.x, 0, p.z, p.rot + Math.PI / 2, 'queue');
      }
    }
  }

  /** ivy climbing from the pavement up one wall or two */
  creeper(lot: Lot) {
    for (const s of lot.sides) {
      if (this.r() > 0.22) continue;
      const len = this.wallLength(lot, s), at = (this.r() < 0.5 ? -1 : 1) * (len / 2 - 2);
      for (let k = 0, n = 2 + ((this.r() * 4) | 0); k < n; k++) {
        this.onWall('ivy', lot, s, at + this.range(-0.9, 0.9), 0.1 + k * 3.1, { sx: this.range(1, 1.7), sy: this.range(1, 1.3), color: this.pick(['#3a7a3c', '#4f8a30', '#2c6a44', '#8a5a2a']) }, 0.02);
      }
    }
  }

  /** a rounded bay standing out of a street corner, capped like a little tower */
  turret(lot: Lot, h: number, style: number, color: string, trim: string) {
    if (this.r() > 0.4) return;
    const sx = lot.sides.find((s) => s.nx)?.nx, sz = lot.sides.find((s) => s.nz)?.nz;
    if (!sx || !sz) return;
    const s = 6.4, x = lot.x + sx * (lot.w / 2 - 1.9), z = lot.z + sz * (lot.d / 2 - 1.9);
    this.box(x, z, 5.2, s, h - 3.6, s, style, color, ROUND);
    this.prop('band', x, 5.2, z, { sx: s * 1.06, sy: 0.6, sz: s * 1.06, color: trim });
    this.prop('band', x, h + 1.6, z, { sx: s * 1.08, sy: 0.7, sz: s * 1.08, color: trim });
    this.prop('dome', x, h + 2.3, z, { sx: s * 0.98, sy: s * 0.9, sz: s * 0.98 });
  }

  /** air conditioners hanging out of the windows, lined up with the shader's grid */
  windowUnits(lot: Lot, seed: number, cellW: number, top: number) {
    const sd = Math.floor(seed * 997 + 0.5) / 997;
    const cw = cellW * (0.9 + 0.22 * h21(sd, 7));
    for (const s of lot.sides) {
      const len = this.wallLength(lot, s), cols = Math.max(1, Math.floor((len - 0.6) / cw)), margin = (len - cols * cw) / 2;
      for (let f = 0; 4.6 + (f + 1) * 3.2 < Math.min(top, 46); f++) for (let i = 0; i < cols; i++) {
        if (this.r() > 0.09) continue;
        this.onWall('acwin', lot, s, -len / 2 + margin + (i + 0.5) * cw, 4.6 + f * 3.2 + 0.56, {}, 0);
      }
    }
  }
}

const ALL_SIDES: Side[] = [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }];

/** a low stone base with shops that many shafts stand on */
function podium(b: Builder, lot: Lot, height: number) {
  b.box(lot.x, lot.z, 0, lot.w, height, lot.d, 6, b.pick(b.walls.office));
  b.cornice(lot.x, height, lot.z, lot.w, lot.d, b.walls.trim[0], 0.6, 0.4);
  b.shopfront(lot, 0.55);
  for (let i = 0; i < 4; i++) { const p = b.within(lot.x, lot.z, lot.w, lot.d, 1.5); b.prop('planter', p.x, height, p.z, { color: '#2f6a50' }); }
}

/** brick residential high-rise: setbacks, fire escapes low down, a water tower on top */
export function brickTower(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.brick), trim = b.pick(b.walls.trim);
  const style = b.r() < 0.6 ? 2 : 1;
  const h1 = h * b.range(0.62, 0.78), h2 = h1 + (h - h1) * 0.62;
  const seed = b.box(lot.x, lot.z, 0, lot.w, h1, lot.d, style, color);
  b.windowUnits(lot, seed, style === 2 ? 2.2 : 2.3, h1 - 3);
  b.cornice(lot.x, h1, lot.z, lot.w, lot.d, trim, 1.1, 0.8);
  b.dentils(lot, h1 - 1.45, trim);
  b.cornice(lot.x, 4.5, lot.z, lot.w, lot.d, trim, 0.45, 0.3);
  for (let y = 27; y < h1 - 12; y += 25.6) b.cornice(lot.x, y, lot.z, lot.w, lot.d, trim, 0.4, 0.28);
  const iron = b.pick(['#16141c', '#2a1a1e', '#16282c']);
  for (const s of lot.sides) {
    const len = b.wallLength(lot, s), u = b.range(-0.2, 0.2) * len;
    if (b.r() < 0.6) for (let f = 1; f < 9; f++) b.onWall('escape', lot, s, u + (f % 2 ? 0.45 : -0.45), 4.55 + (f - 1) * 3.2, { color: iron });
  }
  b.shopfront(lot, 0.8);
  b.creeper(lot);
  b.turret(lot, h1, style, color, trim);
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
  const color = b.pick(b.walls.stone), trim = b.pick(b.walls.trim);
  const h1 = h * b.range(0.72, 0.85);
  b.box(lot.x, lot.z, 0, lot.w, h1, lot.d, 3, color);
  b.cornice(lot.x, h1, lot.z, lot.w, lot.d, trim, 0.9, 0.7);
  b.cornice(lot.x, 7.2, lot.z, lot.w, lot.d, trim, 0.5, 0.4);
  b.cornice(lot.x, h1 - 6.4, lot.z, lot.w, lot.d, trim, 0.4, 0.3);
  b.dentils(lot, h1 - 1.25, trim);
  const w = lot.w * 0.68, d = lot.d * 0.68;
  b.box(lot.x, lot.z, h1, w, h - h1, d, 3, color);
  b.cornice(lot.x, h, lot.z, w, d, trim, 0.8, 0.5);
  b.creeper(lot);
  b.turret(lot, h1, 3, color, trim);
  // many of the old blocks are finished with a slate mansard
  if (b.r() < 0.45) {
    const mw = w * 0.82, md = d * 0.82, mh = Math.min(9, mw * 0.36);
    b.prop('mansard', lot.x, h, lot.z, { sx: mw, sy: mh, sz: md });
    b.box(lot.x, lot.z, h, mw * 0.74, mh, md * 0.74, 3, color);
    b.roof(lot.x, h + mh + 0.06, lot.z, mw * 0.68, md * 0.68);
  } else {
    b.rooftop(lot.x, h, lot.z, w, d, { water: 0.85 });
    b.roof(lot.x, h, lot.z, w, d);
  }
  for (const s of lot.sides) {
    b.onWall('awning', lot, s, 0, 3.4, { sx: 3.4, color: b.pick(['#14584a', '#7a2034', '#283470']) });
    if (b.r() < 0.3) for (let y = 10.5; y < Math.min(h1 - 8, 48); y += 3.2) b.onWall('balcony', lot, s, b.wallLength(lot, s) * 0.25, y, { color: '#1c1a22' });
  }
}

/** terracotta slab in grouped window bays with a tall lit attic */
export function bays(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.brick), trim = b.pick(b.walls.trim);
  const h1 = h - b.range(10, 16);
  b.box(lot.x, lot.z, 0, lot.w, h1, lot.d, 15, color);
  b.cornice(lot.x, 4.5, lot.z, lot.w, lot.d, trim, 0.5, 0.35);
  b.cornice(lot.x, h1, lot.z, lot.w, lot.d, trim, 1.4, 1.1);
  b.dentils(lot, h1 - 1.6, trim);
  const w = lot.w * 0.86, d = lot.d * 0.86;
  b.box(lot.x, lot.z, h1, w, h - h1, d, 5, b.pick(b.walls.stone));
  b.cornice(lot.x, h, lot.z, w, d, trim, 1, 0.7);
  b.shopfront(lot, 0.75);
  b.creeper(lot);
  if (b.r() < 0.35) {
    const s = Math.min(w, d) * 0.7;
    b.box(lot.x, lot.z, h, s * 0.96, 3.4, s * 0.96, 4, b.pick(b.walls.stone), OCTAGON);
    b.prop('dome', lot.x, h + 3.4, lot.z, { sx: s, sy: s * 0.9, sz: s });
    b.roof(lot.x + w * 0.4, h, lot.z, w * 0.14, d * 0.5);
  } else {
    b.roof(lot.x, h, lot.z, w, d);
    b.rooftop(lot.x, h, lot.z, w, d, { water: 0.8 });
  }
}

/** art deco tower: stepped tiers, vertical stone fins and a crown with a needle */
export function deco(b: Builder, lot: Lot, h: number, crown = true) {
  const color = b.pick(b.walls.deco), trim = b.pick(b.walls.trim.slice(0, 2));
  const tiers = h > 110 ? 4 : 3;
  let w = lot.w, d = lot.d, y = 0;
  const cuts = tiers === 4 ? [0.38, 0.66, 0.86, 1] : [0.55, 0.82, 1];
  for (let i = 0; i < tiers; i++) {
    const top = h * cuts[i];
    b.box(lot.x, lot.z, y, w, top - y, d, 4, color, SQUARE, crown && i >= tiers - 2);
    b.cornice(lot.x, top, lot.z, w, d, trim, 0.9, 0.3);
    const tier: Lot = { x: lot.x, z: lot.z, w, d, sides: ALL_SIDES };
    for (const s of tier.sides) {
      const len = b.wallLength(tier, s), n = Math.max(2, Math.round(len / 5.2));
      for (let k = 0; k <= n; k++) b.onWall('pier', tier, s, -len / 2 + (k / n) * len, y, { sx: k === 0 || k === n ? 1.1 : 0.55, sy: top - y + (k % 2 ? 1 : 2.4), sz: 0.5, color: trim });
    }
    y = top;
    w *= 0.76; d *= 0.76;
  }
  w /= 0.76; d /= 0.76;
  if (crown) {
    b.prop('spire', lot.x, h, lot.z, { sx: w * 0.82, sy: h * b.range(0.16, 0.26), sz: d * 0.82, color: trim });
  } else { b.roof(lot.x, h, lot.z, w, d); b.rooftop(lot.x, h, lot.z, w, d, { water: 0.7 }); }
}

/** wedding-cake setbacks, each terrace planted; some have their top floodlit */
export function ziggurat(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.r() < 0.5 ? b.walls.stone : b.walls.deco), trim = b.pick(b.walls.trim);
  const style = b.pick([3, 4, 13, 2]);
  const lit = b.r() < 0.45;
  const steps = 6;
  let w = lot.w, d = lot.d, y = 0;
  for (let i = 0; i < steps; i++) {
    const top = i === steps - 1 ? h : h * (0.34 + (0.66 * (i + 1)) / steps);
    b.box(lot.x, lot.z, y, w, top - y, d, style, color, SQUARE, lit && i >= steps - 2);
    b.cornice(lot.x, top, lot.z, w, d, trim, 0.7, 0.35);
    if (i < steps - 1) {
      for (const s of [-1, 1]) b.prop('planter', lot.x + s * (w / 2 - 1.1), top, lot.z + b.range(-0.3, 0.3) * d, { rot: Math.PI / 2, color: '#2f6a50' });
    }
    y = top;
    w -= lot.w * 0.095; d -= lot.d * 0.095;
  }
  w += lot.w * 0.095; d += lot.d * 0.095;
  b.shopfront(lot, 0.8);
  b.prop('antenna', lot.x, h, lot.z, { sy: b.range(0.7, 1.3) });
  b.roof(lot.x + w * 0.2, h, lot.z, w * 0.6, d);
}

/** eight-sided shaft with a slimmer crown drum */
export function chamfer(b: Builder, lot: Lot, h: number) {
  const curtain = b.r() < 0.6;
  const color = b.pick(curtain ? b.walls.glass : b.walls.stone);
  const style = curtain ? b.pick([0, 9, 14]) : b.pick([13, 4]);
  const metal = b.walls.trim[0], ph = b.range(9, 13);
  podium(b, lot, ph);
  const s = Math.min(lot.w, lot.d) * 0.94;
  const h1 = h * b.range(0.82, 0.9);
  b.box(lot.x, lot.z, ph, s, h1 - ph, s, style, color, OCTAGON);
  b.prop('band', lot.x, h1, lot.z, { sx: s * 1.02, sy: 0.6, sz: s * 1.02, color: metal });
  b.box(lot.x, lot.z, h1, s * 0.68, h - h1, s * 0.68, style, color, OCTAGON, !curtain);
  b.prop('band', lot.x, h, lot.z, { sx: s * 0.71, sy: 1.1, sz: s * 0.71, color: metal });
  b.prop('antenna', lot.x, h, lot.z, { sy: b.range(0.8, 1.5) });
  b.roof(lot.x + s * 0.17, h, lot.z, s * 0.22, s * 0.4);
}

/** a needle of stacked drums, each a little narrower than the last */
export function taper(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), metal = b.walls.trim[0], style = b.pick([0, 9, 14]);
  const ph = b.range(9, 13);
  podium(b, lot, ph);
  let s = Math.min(lot.w, lot.d) * 0.96, y = ph;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const top = y + (h - ph) / n;
    b.box(lot.x, lot.z, y, s, top - y, s, style, color, OCTAGON, i === n - 1);
    b.prop('band', lot.x, top - 0.2, lot.z, { sx: s * 1.015, sy: 0.35, sz: s * 1.015, color: metal });
    y = top;
    if (i < n - 1) s *= 0.87;
  }
  b.prop('spire', lot.x, h, lot.z, { sx: s * 0.6, sy: h * 0.14, sz: s * 0.6, color: '#8a949c' });
}

/** dark finned shaft whose plant floors glow behind their louvres */
export function finned(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), metal = b.walls.trim[0], ph = b.range(9, 14);
  podium(b, lot, ph);
  const w = lot.w * 0.74, d = lot.d * 0.74;
  const style = b.pick([12, 9, 0]);
  b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
  b.cornice(lot.x, h, lot.z, w, d, metal, 0.6, 0.2);
  for (const i of [-1, 1]) for (const j of [-1, 1]) b.prop('pier', lot.x + (i * w) / 2, ph, lot.z + (j * d) / 2, { sx: 0.7, sy: h - ph + 3, sz: 0.7, color: metal });
  b.roof(lot.x, h, lot.z, w, d);
  b.rooftop(lot.x, h, lot.z, w * 0.8, d * 0.8, { water: 0 });
}

/** modern glass towers in several silhouettes */
export function glassTower(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), form = b.r();
  const style = b.pick([0, 0, 0, 9, 14, 14, 12]);
  const metal = b.walls.trim[0];
  const ph = b.range(9, 14);
  podium(b, lot, ph);
  const w = lot.w * 0.78, d = lot.d * 0.78;
  if (form < 0.22) {
    const s = Math.min(w, d);
    b.box(lot.x, lot.z, ph, s, h - ph, s, style, color, ROUND);
    for (let y = ph + 24; y < h - 10; y += 27) b.prop('band', lot.x, y, lot.z, { sx: s * 1.012, sy: 0.3, sz: s * 1.012, color: metal });
    b.prop('band', lot.x, h, lot.z, { sx: s * 0.9, sy: 1.6, sz: s * 0.9, color: metal });
    b.prop('antenna', lot.x, h, lot.z, { sy: b.range(0.8, 1.6) });
  } else if (form < 0.45) {
    b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
    b.prop('wedge', lot.x, h, lot.z, { rot: b.quarter() % Math.PI, sx: Math.min(w, d), sy: Math.min(w, d) * b.range(0.5, 1.1), sz: Math.min(w, d), color });
  } else if (form < 0.7) {
    // stack of shifted slabs
    let y = ph;
    const n = 4;
    for (let i = 0; i < n; i++) {
      const seg = (h - ph) / n;
      const dx = (i % 2 ? 1 : -1) * w * 0.07, dz = (i % 3 === 1 ? 1 : -1) * d * 0.07;
      b.box(lot.x + dx, lot.z + dz, y, w * 0.86, seg, d * 0.86, style, color);
      b.cornice(lot.x + dx, y + seg, lot.z + dz, w * 0.86, d * 0.86, metal, 0.45, 0.35);
      y += seg;
    }
    b.roof(lot.x + w * 0.07, h, lot.z - d * 0.07, w * 0.86, d * 0.86);
    b.rooftop(lot.x, h, lot.z, w * 0.7, d * 0.7, { water: 0 });
  } else {
    b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
    b.cornice(lot.x, h, lot.z, w, d, metal, 1.4, 0.2);
    b.roof(lot.x, h, lot.z, w, d);
    b.rooftop(lot.x, h, lot.z, w, d, { water: 0.1 });
  }
}

/** mid-century office slab with ribbon windows */
export function office(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.office), trim = b.walls.trim[0];
  b.box(lot.x, lot.z, 0, lot.w, h, lot.d, b.pick([6, 6, 13, 14]), color);
  b.cornice(lot.x, h, lot.z, lot.w, lot.d, trim, 1.1, 0.15);
  b.cornice(lot.x, 4.6, lot.z, lot.w, lot.d, trim, 0.5, 0.9);
  b.shopfront(lot, 0.6);
  b.roof(lot.x, h, lot.z, lot.w, lot.d);
  b.rooftop(lot.x, h, lot.z, lot.w, lot.d, { water: 0.25 });
  if (b.r() < 0.3 && h < 150) {
    const rot = b.quarter();
    b.screens.push({ x: lot.x, y: h + 4.6, z: lot.z, rot, w: 11, h: 5.5, kind: 'wide', seed: b.r() });
    for (const k of [-4, 4]) b.prop('pier', lot.x + Math.cos(rot) * k - Math.sin(rot) * 0.6, h, lot.z - Math.sin(rot) * k - Math.cos(rot) * 0.6, { sx: 0.3, sy: 3, sz: 0.3, color: '#2a2a32' });
  }
}

/** two slim towers joined high up by a bridge; needs a whole block */
export function twin(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), metal = b.walls.trim[0], style = b.pick([0, 9, 14, 12]);
  const ph = 12;
  podium(b, lot, ph);
  const w = lot.w * 0.32, d = lot.d * 0.56, off = lot.w * 0.29;
  for (const s of [-1, 1]) {
    const x = lot.x + s * off, top = h - (s > 0 ? 14 : 0);
    b.box(x, lot.z, ph, w, top - ph, d, style, color);
    b.cornice(x, top, lot.z, w, d, metal, 0.8, 0.25);
    b.prop('spire', x, top, lot.z, { sx: w * 0.55, sy: 26, sz: w * 0.55, color: '#8a949c' });
  }
  const bridge = h * 0.6;
  b.box(lot.x, lot.z, bridge, off * 2 - w, 6, d * 0.34, 6, color);
}

/** a bank: a columned stone base and a tower whose head is floodlit */
export function bank(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.stone), trim = b.walls.trim[0], ph = 14;
  b.box(lot.x, lot.z, 0, lot.w, ph, lot.d, 5, color);
  b.cornice(lot.x, ph, lot.z, lot.w, lot.d, trim, 1.2, 0.9);
  b.dentils(lot, ph - 1.5, trim);
  b.business = 'bank';
  b.shopfront(lot);
  b.business = null;
  const w = lot.w * 0.82, d = lot.d * 0.82, h1 = h * 0.8;
  b.box(lot.x, lot.z, ph, w, h1 - ph, d, b.pick([13, 3, 4]), color);
  b.cornice(lot.x, h1, lot.z, w, d, trim, 1.2, 0.8);
  b.box(lot.x, lot.z, h1, w * 0.7, h - h1, d * 0.7, 5, color, SQUARE, true);
  b.cornice(lot.x, h, lot.z, w * 0.7, d * 0.7, trim, 1, 0.6);
  if (b.r() < 0.5) b.prop('pyramid', lot.x, h, lot.z, { sx: w * 0.7, sy: h * 0.09, sz: d * 0.7, color: '#2a5a50' });
  else { b.roof(lot.x, h, lot.z, w * 0.7, d * 0.7); b.rooftop(lot.x, h, lot.z, w * 0.7, d * 0.7, { water: 0.3 }); }
}

/** landmark: Brooklyn clock tower above a brick base */
export function clockTower(b: Builder, x: number, z: number) {
  b.box(x, z, 0, 40, 52, 34, 5, '#a8583a');
  b.cornice(x, 52, z, 40, 34, '#b8a488', 1.2, 0.8);
  b.box(x, z, 52, 14, 80, 14, 10, '#c8a878', SQUARE, true);
  b.cornice(x, 132, z, 14, 14, '#b8a488', 1, 0.8);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) b.prop('clock', x + nx * 7.1, 122, z + nz * 7.1, { rot: Math.atan2(nx, nz), sx: 9, sy: 9 });
  b.prop('pyramid', x, 132, z, { sx: 14, sy: 14, sz: 14, color: '#1a7a6e' });
  b.roof(x + 13, 52, z + 10, 14, 14);
}

/** landmark: a steel frame going up, with its crane */
export function construction(b: Builder, x: number, z: number) {
  const w = 34, d = 30;
  b.box(x, z, 0, w, 64, d, 6, '#7c8c90');
  b.roof(x, 64, z, w, d);
  for (let f = 0; f < 12; f++) b.prop('frame', x, 64 + f * 4, z, { sx: w - 2, sy: 4, sz: d - 2, color: '#a84a34' });
  b.prop('crane', x + w / 2 + 4, 0, z - d / 2 + 4, { rot: b.quarter() });
  for (let i = 0; i < 6; i++) b.prop('container', x - 24 + i * 9, 0, z + 24, { color: b.pick(['#a83a34', '#146a74', '#b07a1c']) });
}

/** landmark: the tallest tower of the skyline */
export function crownTower(b: Builder, x: number, z: number) {
  const lot: Lot = { x, z, w: 52, d: 52, sides: ALL_SIDES };
  deco(b, lot, 196);
  b.shopfront(lot, 0.8);
  for (const [dx, dz] of [[-19, -19], [19, -19], [-19, 19], [19, 19]]) b.prop('spire', x + dx, 196 * 0.38, z + dz, { sx: 6, sy: 16, sz: 6, color: '#b8ac90' });
}
