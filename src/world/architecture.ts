// Building archetypes of the city. Each one writes massing boxes (drawn by the
// facade shader, used for collision) and props that give it depth and silhouette.
import type { Box, District, Prop, PropKind } from './layout';
import { MOOD, WALLS } from './palette';

export interface Side { nx: number; nz: number }
/** a building plot; `sides` are the walls that face a street */
export interface Lot { x: number; z: number; w: number; d: number; sides: Side[] }

/** cross-section of a massing volume */
export const SQUARE = 0, ROUND = 1, OCTAGON = 2;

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
  /** the district's wall colours */
  get walls() { return WALLS[this.district]; }
  /** a light colour that belongs to the district */
  lamp() {
    const m = MOOD[this.district === 'park' ? 'midtown' : this.district];
    return this.pick([m.accent, m.accent, m.street, '#ffd58a', m.horizon]);
  }

  box(x: number, z: number, y0: number, w: number, h: number, d: number, style: number, color: string, shape = SQUARE) {
    this.boxes({ x, z, y0, w, h, d, style, color, seed: this.r(), shape });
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
  /** glowing lines up the four corners of a shaft */
  edgeLights(x: number, z: number, w: number, d: number, y0: number, h: number, color: string) {
    for (const i of [-1, 1]) for (const j of [-1, 1]) this.prop('strip', x + (i * w) / 2, y0, z + (j * d) / 2, { sx: 0.34, sy: h, sz: 0.34, color });
  }

  spot(x: number, z: number, w: number, d: number, margin = 3) {
    return { x: x + (this.r() - 0.5) * Math.max(0, w - margin * 2), z: z + (this.r() - 0.5) * Math.max(0, d - margin * 2) };
  }
  quarter() { return ((this.r() * 4) | 0) * Math.PI / 2; }

  /** the usual clutter of a New York roof */
  rooftop(x: number, y: number, z: number, w: number, d: number, opts: { water?: number; garden?: number } = {}) {
    const at = () => this.spot(x, z, w, d, 2.2);
    if (w > 8 && d > 8 && this.r() < (opts.water ?? 0.4)) { const p = at(); this.prop('water', p.x, y, p.z, { sx: this.range(0.75, 1), sy: this.range(0.8, 1.15), sz: 0.9 }); }
    if (w > 7 && this.r() < 0.6) { const p = at(); this.prop('bulkhead', p.x, y, p.z, { rot: this.quarter(), color: this.pick(this.walls.stone) }); }
    for (let i = 0, n = (this.r() * Math.min(5, (w * d) / 70)) | 0; i < n; i++) { const p = at(); this.prop('ac', p.x, y, p.z, { rot: this.quarter(), sx: this.range(0.7, 1.4), sz: this.range(0.7, 1.3) }); }
    for (let i = 0, n = (this.r() * 3) | 0; i < n; i++) { const p = at(); this.prop(this.pick(['vent', 'skylight', 'chimney', 'dish'] as const), p.x, y, p.z, { rot: this.quarter() }); }
    if (this.r() < (opts.garden ?? 0.08)) for (let i = 0; i < 4; i++) { const p = at(); this.prop('planter', p.x, y, p.z, { rot: this.quarter(), color: this.pick(['#3fb07a', '#2f9a8a', '#9ab84a', '#d96a5a']) }); }
  }

  /** shop fronts: striped awnings and painted signs at street level */
  shopfront(lot: Lot, chance = 0.7) {
    for (const s of lot.sides) {
      const len = this.wallLength(lot, s);
      for (let u = -len / 2 + 4; u <= len / 2 - 3.5; u += 7.5) {
        if (this.r() > chance) continue;
        const color = this.pick(['#ff4f66', '#12a89a', '#ffab1f', '#5a62e8', '#2fae6a', '#e0479a', '#f4e2c8']);
        if (this.r() < 0.55) this.onWall('awning', lot, s, u, 2.95, { sx: this.range(3.6, 5.6), color });
        this.onWall('sign', lot, s, u, 3.85, { sx: this.range(4, 5.8), sy: 0.95, variant: (this.r() * 16) | 0 }, 0.09);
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
  for (let i = 0; i < 4; i++) { const p = b.spot(lot.x, lot.z, lot.w, lot.d, 1.5); b.prop('planter', p.x, height, p.z, { color: '#2f9a7a' }); }
}

/** brick residential high-rise: setbacks, fire escapes low down, a water tower on top */
export function brickTower(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.brick), trim = b.pick(b.walls.trim);
  const style = b.r() < 0.6 ? 2 : 1;
  const h1 = h * b.range(0.62, 0.78), h2 = h1 + (h - h1) * 0.62;
  b.box(lot.x, lot.z, 0, lot.w, h1, lot.d, style, color);
  b.cornice(lot.x, h1, lot.z, lot.w, lot.d, trim, 1.1, 0.8);
  b.dentils(lot, h1 - 1.45, trim);
  b.cornice(lot.x, 4.5, lot.z, lot.w, lot.d, trim, 0.45, 0.3);
  for (let y = 27; y < h1 - 12; y += 25.6) b.cornice(lot.x, y, lot.z, lot.w, lot.d, trim, 0.4, 0.28);
  const iron = b.pick(['#1a1430', '#3a1c34', '#10303c']);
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
  b.rooftop(lot.x, h, lot.z, w, d, { water: 0.85 });
  b.roof(lot.x, h, lot.z, w, d);
  for (const s of lot.sides) {
    b.onWall('awning', lot, s, 0, 3.4, { sx: 3.4, color: b.pick(['#12806a', '#b8264a', '#3244a8']) });
    if (b.r() < 0.3) for (let y = 10.5; y < Math.min(h1 - 8, 48); y += 3.2) b.onWall('balcony', lot, s, b.wallLength(lot, s) * 0.25, y, { color: '#241a38' });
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
  b.roof(lot.x, h, lot.z, w, d);
  b.rooftop(lot.x, h, lot.z, w, d, { water: 0.8 });
}

/** art deco tower: stepped tiers, vertical stone fins and a crown with a needle */
export function deco(b: Builder, lot: Lot, h: number, crown = true) {
  const color = b.pick(b.walls.deco), trim = b.pick(b.walls.trim.slice(0, 2));
  const tiers = h > 110 ? 4 : 3;
  let w = lot.w, d = lot.d, y = 0;
  const cuts = tiers === 4 ? [0.38, 0.66, 0.86, 1] : [0.55, 0.82, 1];
  for (let i = 0; i < tiers; i++) {
    const top = h * cuts[i];
    b.box(lot.x, lot.z, y, w, top - y, d, 4, color);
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
    b.edgeLights(lot.x, lot.z, w, d, h * cuts[tiers - 2], h * (1 - cuts[tiers - 2]), b.lamp());
  } else { b.roof(lot.x, h, lot.z, w, d); b.rooftop(lot.x, h, lot.z, w, d, { water: 0.7 }); }
}

/** wedding-cake setbacks, each terrace planted and edged with light */
export function ziggurat(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.r() < 0.5 ? b.walls.stone : b.walls.deco), trim = b.pick(b.walls.trim);
  const style = b.pick([3, 4, 13, 2]);
  const lamp = b.lamp();
  const steps = 6;
  let w = lot.w, d = lot.d, y = 0;
  for (let i = 0; i < steps; i++) {
    const top = i === steps - 1 ? h : h * (0.34 + (0.66 * (i + 1)) / steps);
    b.box(lot.x, lot.z, y, w, top - y, d, style, color);
    b.cornice(lot.x, top, lot.z, w, d, trim, 0.7, 0.35);
    if (i < steps - 1) {
      b.prop('crown', lot.x, top + 0.75, lot.z, { sx: w + 0.5, sy: 0.14, sz: d + 0.5, color: lamp });
      for (const s of [-1, 1]) b.prop('planter', lot.x + s * (w / 2 - 1.1), top, lot.z + b.range(-0.3, 0.3) * d, { rot: Math.PI / 2, color: '#2f9a7a' });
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
  const lamp = b.lamp(), ph = b.range(9, 13);
  podium(b, lot, ph);
  const s = Math.min(lot.w, lot.d) * 0.94;
  const h1 = h * b.range(0.82, 0.9);
  b.box(lot.x, lot.z, ph, s, h1 - ph, s, style, color, OCTAGON);
  b.prop('halo', lot.x, h1, lot.z, { sx: s * 1.02, sy: 0.6, sz: s * 1.02, color: lamp });
  b.box(lot.x, lot.z, h1, s * 0.68, h - h1, s * 0.68, style, color, OCTAGON);
  b.prop('halo', lot.x, h, lot.z, { sx: s * 0.71, sy: 1.1, sz: s * 0.71, color: lamp });
  b.prop('antenna', lot.x, h, lot.z, { sy: b.range(0.8, 1.5) });
  b.roof(lot.x + s * 0.17, h, lot.z, s * 0.22, s * 0.4);
}

/** a needle of stacked drums, each a little narrower than the last */
export function taper(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), lamp = b.lamp(), style = b.pick([0, 9, 14]);
  const ph = b.range(9, 13);
  podium(b, lot, ph);
  let s = Math.min(lot.w, lot.d) * 0.96, y = ph;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const top = y + (h - ph) / n;
    b.box(lot.x, lot.z, y, s, top - y, s, style, color, OCTAGON);
    b.prop('halo', lot.x, top - 0.2, lot.z, { sx: s * 1.015, sy: 0.35, sz: s * 1.015, color: lamp });
    y = top;
    if (i < n - 1) s *= 0.87;
  }
  b.prop('spire', lot.x, h, lot.z, { sx: s * 0.6, sy: h * 0.14, sz: s * 0.6, color: '#cfe0f0' });
}

/** dark shaft outlined in light, with a slanted or flat lit top */
export function finned(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), lamp = b.lamp(), ph = b.range(9, 14);
  podium(b, lot, ph);
  const w = lot.w * 0.74, d = lot.d * 0.74;
  const style = b.pick([12, 9, 0]);
  b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
  b.edgeLights(lot.x, lot.z, w, d, ph, h - ph + 3, lamp);
  b.prop('crown', lot.x, h + 3, lot.z, { sx: w + 0.34, sy: 0.5, sz: d + 0.34, color: lamp });
  b.prop('crown', lot.x, h, lot.z, { sx: w + 0.34, sy: 0.35, sz: d + 0.34, color: lamp });
  b.roof(lot.x, h, lot.z, w, d);
  b.rooftop(lot.x, h, lot.z, w * 0.8, d * 0.8, { water: 0 });
}

/** modern glass towers in several silhouettes */
export function glassTower(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), form = b.r();
  const style = b.pick([0, 0, 0, 9, 14, 14, 12]);
  const lit = b.lamp();
  const ph = b.range(9, 14);
  podium(b, lot, ph);
  const w = lot.w * 0.78, d = lot.d * 0.78;
  if (form < 0.22) {
    const s = Math.min(w, d);
    b.box(lot.x, lot.z, ph, s, h - ph, s, style, color, ROUND);
    for (let y = ph + 24; y < h - 10; y += 27) b.prop('halo', lot.x, y, lot.z, { sx: s * 1.012, sy: 0.3, sz: s * 1.012, color: lit });
    b.prop('halo', lot.x, h, lot.z, { sx: s * 0.9, sy: 1.6, sz: s * 0.9, color: lit });
    b.prop('antenna', lot.x, h, lot.z, { sy: b.range(0.8, 1.6) });
  } else if (form < 0.45) {
    b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
    b.prop('wedge', lot.x, h, lot.z, { rot: b.quarter() % Math.PI, sx: Math.min(w, d), sy: Math.min(w, d) * b.range(0.5, 1.1), sz: Math.min(w, d), color });
    b.edgeLights(lot.x, lot.z, w, d, h - 18, 18, lit);
  } else if (form < 0.7) {
    // stack of shifted slabs
    let y = ph;
    const n = 4;
    for (let i = 0; i < n; i++) {
      const seg = (h - ph) / n;
      const dx = (i % 2 ? 1 : -1) * w * 0.07, dz = (i % 3 === 1 ? 1 : -1) * d * 0.07;
      b.box(lot.x + dx, lot.z + dz, y, w * 0.86, seg, d * 0.86, style, color);
      b.cornice(lot.x + dx, y + seg, lot.z + dz, w * 0.86, d * 0.86, '#cfe4f4', 0.45, 0.35);
      b.prop('crown', lot.x + dx, y + seg - 0.1, lot.z + dz, { sx: w * 0.86 + 0.8, sy: 0.16, sz: d * 0.86 + 0.8, color: lit });
      y += seg;
    }
    b.roof(lot.x + w * 0.07, h, lot.z - d * 0.07, w * 0.86, d * 0.86);
    b.rooftop(lot.x, h, lot.z, w * 0.7, d * 0.7, { water: 0 });
  } else {
    b.box(lot.x, lot.z, ph, w, h - ph, d, style, color);
    b.cornice(lot.x, h, lot.z, w, d, '#cfd8f4', 1.4, 0.2);
    b.prop('crown', lot.x, h + 1.4, lot.z, { sx: w, sy: 0.5, sz: d, color: lit });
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
  if (b.r() < 0.35) b.prop('billboard', lot.x, h + 4.6, lot.z, { rot: b.quarter(), sx: 11, sy: 5.5, variant: (b.r() * 10) | 0 });
}

/** two slim towers joined high up by a lit bridge; needs a whole block */
export function twin(b: Builder, lot: Lot, h: number) {
  const color = b.pick(b.walls.glass), lamp = b.lamp(), style = b.pick([0, 9, 14, 12]);
  const ph = 12;
  podium(b, lot, ph);
  const w = lot.w * 0.32, d = lot.d * 0.56, off = lot.w * 0.29;
  for (const s of [-1, 1]) {
    const x = lot.x + s * off, top = h - (s > 0 ? 14 : 0);
    b.box(x, lot.z, ph, w, top - ph, d, style, color);
    b.edgeLights(x, lot.z, w, d, top - 26, 26, lamp);
    b.prop('spire', x, top, lot.z, { sx: w * 0.55, sy: 26, sz: w * 0.55, color: '#cfe0f0' });
  }
  const bridge = h * 0.6;
  b.box(lot.x, lot.z, bridge, off * 2 - w, 6, d * 0.34, 6, color);
  b.prop('crown', lot.x, bridge, lot.z, { sx: off * 2 - w, sy: 0.3, sz: d * 0.34 + 0.4, color: lamp });
}

/** landmark: Brooklyn clock tower above a brick base */
export function clockTower(b: Builder, x: number, z: number) {
  b.box(x, z, 0, 40, 52, 34, 5, '#d0663e');
  b.cornice(x, 52, z, 40, 34, '#ffe3b8', 1.2, 0.8);
  b.box(x, z, 52, 14, 80, 14, 10, '#efc488');
  b.cornice(x, 132, z, 14, 14, '#ffe3b8', 1, 0.8);
  for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) b.prop('clock', x + nx * 7.1, 122, z + nz * 7.1, { rot: Math.atan2(nx, nz), sx: 9, sy: 9 });
  b.prop('pyramid', x, 132, z, { sx: 14, sy: 14, sz: 14, color: '#1fa090' });
  b.edgeLights(x, z, 14, 14, 100, 32, '#ffb257');
  b.roof(x + 13, 52, z + 10, 14, 14);
}

/** landmark: a steel frame going up, with its crane */
export function construction(b: Builder, x: number, z: number) {
  const w = 34, d = 30;
  b.box(x, z, 0, w, 64, d, 6, '#a4c8cc');
  b.roof(x, 64, z, w, d);
  for (let f = 0; f < 12; f++) b.prop('frame', x, 64 + f * 4, z, { sx: w - 2, sy: 4, sz: d - 2, color: '#e0543a' });
  b.prop('crane', x + w / 2 + 4, 0, z - d / 2 + 4, { rot: b.quarter() });
  for (let i = 0; i < 6; i++) b.prop('container', x - 24 + i * 9, 0, z + 24, { color: b.pick(['#d6453d', '#148c9a', '#f0a01c']) });
}

/** landmark: the tallest tower of the skyline */
export function crownTower(b: Builder, x: number, z: number) {
  const lot: Lot = { x, z, w: 52, d: 52, sides: ALL_SIDES };
  deco(b, lot, 196);
  b.shopfront(lot, 0.8);
  for (const [dx, dz] of [[-19, -19], [19, -19], [-19, 19], [19, 19]]) b.prop('spire', x + dx, 196 * 0.38, z + dz, { sx: 6, sy: 16, sz: 6, color: '#f7e8c8' });
}
