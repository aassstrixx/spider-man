// Procedural layout of the game's New-York-inspired city. Pure data: rendering
// and physics are built from it.
import { rng } from '../core/math';
import {
  Builder, church, clockTower, construction, crownTower, deco, glassTower, loft, office, prewar, rowhouse, tenement, warehouse,
  type Lot, type Side,
} from './architecture';

export const PITCH = 80;
export const STREET = 18;
export const BLOCK = PITCH - STREET;
export const COLS = 8; // per bank
export const ROWS = 12;
export const RIVER_HALF = 80;
export const HALF_X = RIVER_HALF + COLS * PITCH; // 720
export const HALF_Z = (ROWS * PITCH) / 2; // 480
export const SECTOR = PITCH * 2;

export type District = 'brooklyn' | 'midtown' | 'neon' | 'docks' | 'park';

/** massing volume; `style` selects the facade pattern in the shader */
export interface Box {
  x: number; z: number; y0: number; w: number; h: number; d: number;
  style: number; color: string; seed: number; round?: boolean;
}
export type PropKind =
  | 'cornice' | 'dentil' | 'pier' | 'stoop' | 'escape' | 'balcony' | 'acwin' | 'awning' | 'sign' | 'vsign' | 'billboard' | 'clock'
  | 'water' | 'ac' | 'vent' | 'antenna' | 'chimney' | 'bulkhead' | 'skylight' | 'dish' | 'planter'
  | 'spire' | 'crown' | 'gable' | 'sawtooth' | 'pyramid' | 'wedge' | 'frame' | 'crane' | 'tank'
  | 'lamp' | 'signal' | 'tree' | 'subway' | 'container' | 'hydrant' | 'trash' | 'mailbox' | 'bench' | 'cart' | 'busstop' | 'car' | 'van' | 'pond';
export interface Prop {
  kind: PropKind;
  x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; variant: number; color?: string;
}
export interface Sector {
  key: string; cx: number; cz: number; district: District; boxes: Box[]; props: Prop[];
}
export interface City {
  sectors: Sector[];
  roofs: { x: number; y: number; z: number; w: number; d: number; district: District }[];
  start: { x: number; y: number; z: number; yaw: number };
}

export const DISTRICT_NAMES: Record<District, string> = {
  brooklyn: 'Бруклин', midtown: 'Манхэттен · Мидтаун', neon: 'Манхэттен · Неоновый квартал', docks: 'Бруклин · Доки', park: 'Парк',
};

export function districtAt(x: number, z: number): District {
  if (x < -RIVER_HALF) return z > 240 && x > -500 ? 'docks' : 'brooklyn';
  if (x > 220 && x < 540 && z > -170 && z < 170) return 'neon';
  return 'midtown';
}

/** centre of block (col,row) on a bank (-1 Brooklyn, +1 Manhattan) */
export function blockCentre(bank: -1 | 1, col: number, row: number) {
  return { x: bank * (RIVER_HALF + PITCH * col + PITCH / 2), z: -HALF_Z + PITCH * row + PITCH / 2 };
}

/** x coordinate of the elevated railway */
export const RAIL_X = -(RIVER_HALF + PITCH * 4);
export const RAIL_Y = 11;
export const BRIDGE_Z = -HALF_Z + PITCH * 3; // on a street line
export const BRIDGE_Y = 16;

export const START_BLOCK = { bank: -1 as const, col: 1, row: 6 };
/** wide flat rooftops reserved for the story fights */
export const ARENAS = {
  ambush: { bank: -1 as const, col: 1, row: 3, height: 18 },
  binder: { bank: -1 as const, col: 3, row: 4, height: 22 },
  rival: { bank: 1 as const, col: 1, row: 3, height: 64 },
};
export function arenaPoint(name: keyof typeof ARENAS) {
  const a = ARENAS[name], c = blockCentre(a.bank, a.col, a.row);
  return { x: c.x, y: a.height, z: c.z };
}

export function generateCity(seed = 7): City {
  const r = rng(seed);
  const sectors = new Map<string, Sector>();
  const roofs: City['roofs'] = [];
  const sectorFor = (x: number, z: number): Sector => {
    const i = Math.floor((x + HALF_X) / SECTOR), j = Math.floor((z + HALF_Z) / SECTOR);
    const key = `${i},${j}`;
    let s = sectors.get(key);
    if (!s) {
      const cx = -HALF_X + SECTOR * (i + 0.5), cz = -HALF_Z + SECTOR * (j + 0.5);
      s = { key, cx, cz, district: districtAt(cx, cz), boxes: [], props: [] };
      sectors.set(key, s);
    }
    return s;
  };
  let start = { x: 0, y: 40, z: 0, yaw: Math.PI / 2 };
  const b = new Builder(r,
    (box) => sectorFor(box.x, box.z).boxes.push(box),
    (prop) => sectorFor(prop.x, prop.z).props.push(prop),
    (x, y, z, w, d, district) => roofs.push({ x, y, z, w, d, district }));

  for (const bank of [-1, 1] as const) {
    for (let col = 0; col < COLS; col++) {
      for (let row = 0; row < ROWS; row++) {
        const c = blockCentre(bank, col, row);
        let district = districtAt(c.x, c.z);
        const at = (bk: number, cl: number, rw: number) => bank === bk && col === cl && row === rw;
        const isStart = at(START_BLOCK.bank, START_BLOCK.col, START_BLOCK.row);
        if (at(-1, 5, 4) || at(-1, 5, 5) || at(1, 4, 8) || at(1, 4, 9)) district = 'park';
        b.district = district;
        const arena = Object.values(ARENAS).find((a) => at(a.bank, a.col, a.row));

        if (arena) arenaBlock(b, c.x, c.z, arena.height);
        else if (isStart) start = startBlock(b, c.x, c.z);
        else if (at(-1, 2, 4)) church(b, c.x, c.z);
        else if (at(-1, 0, 2)) clockTower(b, c.x, c.z);
        else if (at(1, 0, 7)) construction(b, c.x, c.z);
        else if (at(1, 2, 5)) crownTower(b, c.x, c.z);
        else if (district === 'park') park(b, c.x, c.z);
        else if (district === 'brooklyn') brooklynBlock(b, c.x, c.z);
        else if (district === 'docks') docksBlock(b, c.x, c.z);
        else manhattanBlock(b, c.x, c.z, district);

        streetFurniture(b, c.x, c.z, district);
      }
    }
  }
  return { sectors: [...sectors.values()], roofs, start };
}

const EDGE = BLOCK / 2;
/** street-facing walls of a lot inside the block centred at (cx, cz) */
function sidesOf(x: number, z: number, w: number, d: number, cx: number, cz: number): Side[] {
  const out: Side[] = [];
  if (z + d / 2 > cz + EDGE - 3) out.push({ nx: 0, nz: 1 });
  if (z - d / 2 < cz - EDGE + 3) out.push({ nx: 0, nz: -1 });
  if (x + w / 2 > cx + EDGE - 3) out.push({ nx: 1, nz: 0 });
  if (x - w / 2 < cx - EDGE + 3) out.push({ nx: -1, nz: 0 });
  return out.length ? out : [{ nx: 0, nz: 1 }];
}

/** cut a length into pieces between `min` and `max` */
function split(r: () => number, length: number, min: number, max: number): number[] {
  const out: number[] = [];
  let left = length;
  while (left > 0) {
    let w = min + r() * (max - min);
    if (left - w < min) w = left <= max ? left : left / 2;
    out.push(w);
    left -= w;
  }
  return out;
}

/** perimeter block: a wall of narrow houses around a green back court */
function brooklynBlock(b: Builder, cx: number, cz: number) {
  const depth = 15, inset = 1.6;
  const half = EDGE - inset;
  for (const side of [-1, 1]) {
    // north and south rows run the full width
    let x = cx - half;
    for (const w of split(b.r, half * 2, 7, 15)) {
      const lot = { x: x + w / 2, z: cz + side * (half - depth / 2), w, d: depth, sides: [{ nx: 0, nz: side }] as Side[] };
      if (x === cx - half) lot.sides.push({ nx: -1, nz: 0 });
      if (x + w >= cx + half - 0.1) lot.sides.push({ nx: 1, nz: 0 });
      house(b, lot, w);
      x += w;
    }
    // east and west rows fill the gap between them
    let z = cz - half + depth;
    for (const d of split(b.r, half * 2 - depth * 2, 7, 14)) {
      house(b, { x: cx + side * (half - depth / 2), z: z + d / 2, w: depth, d, sides: [{ nx: side, nz: 0 }] }, d);
      z += d;
    }
  }
  for (let i = 0; i < 7; i++) b.prop('tree', cx + b.range(-13, 13), 0, cz + b.range(-13, 13), { sy: b.range(0.7, 1.3), variant: (b.r() * 3) | 0, color: b.pick(['#4f9a5c', '#6aa84f', '#c98f3c']) });
}

function house(b: Builder, lot: Lot, width: number) {
  const k = b.r();
  if (width > 11 && k < 0.45) tenement(b, lot);
  else if (width > 11 && k < 0.6) loft(b, lot);
  else if (k < 0.12) tenement(b, lot);
  else rowhouse(b, lot);
}

/** Manhattan blocks: two strips of plots with very different heights and styles */
function manhattanBlock(b: Builder, cx: number, cz: number, district: District) {
  const neon = district === 'neon';
  const half = EDGE - 1.4;
  const alongX = b.r() < 0.6;
  if (!neon && b.r() < 0.12) {
    // one full-block giant
    const lot = { x: cx, z: cz, w: half * 1.7, d: half * 1.7, sides: [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }] };
    if (b.r() < 0.5) deco(b, lot, b.range(110, 165));
    else glassTower(b, lot, b.range(120, 175));
    return;
  }
  for (const side of [-1, 1]) {
    let u = -half;
    for (const len of split(b.r, half * 2, neon ? 13 : 15, neon ? 27 : 34)) {
      const along = u + len / 2, across = side * half / 2, gap = 0.5;
      const x = cx + (alongX ? along : across), z = cz + (alongX ? across : along);
      const w = alongX ? len - gap : half - gap, d = alongX ? half - gap : len - gap;
      const lot: Lot = { x, z, w, d, sides: sidesOf(x, z, w, d, cx, cz) };
      u += len;
      const k = b.r(), big = len > 21;
      if (neon) {
        if (k < 0.25) loft(b, lot);
        else if (k < 0.4) tenement(b, lot);
        else if (k < 0.75) office(b, lot, b.range(24, 62));
        else if (big) glassTower(b, lot, b.range(60, 110));
        else deco(b, lot, b.range(48, 80), false);
        neonDressing(b, lot);
      } else if (big && k < 0.3) glassTower(b, lot, b.range(85, 160));
      else if (big && k < 0.55) deco(b, lot, b.range(70, 140), b.r() < 0.7);
      else if (k < 0.68) prewar(b, lot, b.range(36, 72));
      else if (k < 0.82) office(b, lot, b.range(28, 68));
      else if (k < 0.92) loft(b, lot);
      else tenement(b, lot);
    }
  }
}

function neonDressing(b: Builder, lot: Lot) {
  for (const s of lot.sides) {
    const len = b.wallLength(lot, s);
    if (b.r() < 0.8) {
      const w = Math.min(len * 0.8, 6 + b.r() * 8), h = w * (b.r() < 0.5 ? 0.5 : 1.3);
      b.onWall('billboard', lot, s, b.range(-0.1, 0.1) * len, b.range(8, 17), { sx: w, sy: h, variant: (b.r() * 10) | 0 }, 0.7);
    }
    for (let i = 0; i < 2; i++) if (b.r() < 0.6) b.onWall('vsign', lot, s, b.range(-len / 2 + 1, len / 2 - 1), b.range(7, 20), { sx: 1.6, sy: 7, variant: (b.r() * 8) | 0 }, 1.1);
  }
}

function docksBlock(b: Builder, cx: number, cz: number) {
  const north: Lot = { x: cx, z: cz - 16, w: 46 + b.r() * 14, d: 24, sides: [{ nx: 0, nz: -1 }] };
  warehouse(b, north);
  const k = b.r();
  if (k < 0.45) warehouse(b, { x: cx - 14, z: cz + 17, w: 28, d: 22, sides: [{ nx: 0, nz: 1 }] });
  else if (k < 0.65) for (const dx of [-18, 0, 18]) b.box(cx + dx, cz + 16, 0, 15, b.range(10, 15), 15, 11, b.pick(['#c9c4b4', '#8f9a86', '#b0795a']), true);
  for (let i = 0; i < 9; i++) if (k >= 0.65 || i < 3) {
    b.prop('container', cx + 4 + (i % 3) * 9, ((i / 3) | 0) * 2.7, cz + 16 + (((i / 3) | 0) % 2) * 0.6, { color: b.pick(['#c2493d', '#2f7d8c', '#d9962b', '#5a7a3a']) });
  }
  if (b.r() < 0.18) b.prop('crane', cx + 26, 0, cz + 20, { rot: b.quarter() });
}

function park(b: Builder, cx: number, cz: number) {
  b.prop('pond', cx, 0.06, cz, { sx: 20, sz: 14, rot: b.range(0, 3) });
  for (let i = 0; i < 42; i++) {
    const x = cx + b.range(-28, 28), z = cz + b.range(-28, 28);
    if (Math.hypot((x - cx) / 14, (z - cz) / 11) < 1) continue;
    b.prop('tree', x, 0, z, { sy: b.range(0.8, 1.7), sx: b.range(0.9, 1.3), sz: 1.1, variant: (b.r() * 3) | 0, color: b.pick(['#3f8f5a', '#6aa84f', '#d08a3a', '#b5533e', '#e0b24a']) });
  }
  for (let i = 0; i < 8; i++) b.prop('bench', cx + (i % 2 ? 17 : -17), 0, cz - 18 + ((i / 2) | 0) * 12, { rot: i % 2 ? -Math.PI / 2 : Math.PI / 2 });
}

/** a big building whose roof stays clear in the middle */
function arenaBlock(b: Builder, cx: number, cz: number, h: number) {
  const lot: Lot = { x: cx, z: cz, w: 52, d: 52, sides: [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }] };
  b.box(cx, cz, 0, lot.w, h, lot.d, h > 40 ? 3 : 2, h > 40 ? '#c9b08a' : '#a34a38');
  b.cornice(cx, h, cz, lot.w, lot.d, '#e8dcc4', 0.9, 0.7);
  b.dentils(lot, h - 1.25, '#e8dcc4');
  b.cornice(cx, 4.6, cz, lot.w, lot.d, '#e8dcc4', 0.45, 0.3);
  b.shopfront(lot, 0.8);
  b.prop('water', cx - 22, h, cz - 22);
  b.prop('water', cx + 22, h, cz + 22, { sx: 0.85, sy: 0.9, sz: 0.85 });
  b.prop('bulkhead', cx + 22, h, cz - 22, { color: '#9a6a58' });
  for (let i = -2; i <= 2; i++) b.prop('ac', cx - 23.5, h, cz + i * 7 + 4, { rot: Math.PI / 2 });
  for (const s of lot.sides) if (h < 40) b.onWall('escape', lot, s, 18, 4.55, { color: '#2b2633' });
  b.roof(cx, h, cz, lot.w, lot.d);
}

/** the roof where the story begins */
function startBlock(b: Builder, cx: number, cz: number) {
  const tall = { x: cx + 14, z: cz, w: 30, d: 30, sides: [{ nx: 1, nz: 0 }, { nx: 0, nz: 1 }, { nx: 0, nz: -1 }] as Side[] };
  b.box(tall.x, tall.z, 0, tall.w, 62, tall.d, 2, '#b04a34');
  b.cornice(tall.x, 62, tall.z, tall.w, tall.d, '#e8dcc4', 1.1, 0.8);
  b.dentils(tall, 60.5, '#e8dcc4');
  b.cornice(tall.x, 8, tall.z, tall.w, tall.d, '#e8dcc4', 0.5, 0.35);
  for (let f = 1; f < 17; f++) b.onWall('escape', tall, tall.sides[1], f % 2 ? 4.45 : 3.55, 4.55 + (f - 1) * 3.2, { color: '#2b2633' });
  b.shopfront(tall, 0.9);
  b.prop('water', tall.x - 8, 62, tall.z - 8);
  b.prop('bulkhead', tall.x - 9, 62, tall.z + 9, { color: '#9a6a58' });
  for (const [dx, dz] of [[-3, -11], [-11, 2], [2, 11]]) b.prop('ac', tall.x + dx, 62, tall.z + dz);
  b.roof(tall.x, 62, tall.z, tall.w, tall.d);
  for (const dz of [-16, 16]) {
    const lot = { x: cx - 18, z: cz + dz, w: 24, d: 26, sides: [{ nx: -1, nz: 0 }, { nx: 0, nz: Math.sign(dz) }] as Side[] };
    if (dz < 0) tenement(b, lot); else loft(b, lot);
  }
  return { x: cx + 14 + 13.9, y: 62.05, z: cz, yaw: Math.PI / 2 };
}

function streetFurniture(b: Builder, cx: number, cz: number, district: District) {
  const s = EDGE + 2.2;
  for (const t of [-20, 14]) {
    b.prop('lamp', cx + t, 0, cz - s, { rot: Math.PI });
    b.prop('lamp', cx - t, 0, cz + s);
    b.prop('lamp', cx - s, 0, cz + t, { rot: -Math.PI / 2 });
    b.prop('lamp', cx + s, 0, cz - t, { rot: Math.PI / 2 });
  }
  b.prop('signal', cx + s, 0, cz + s, { rot: Math.PI / 4 });
  b.prop('signal', cx - s, 0, cz - s, { rot: -Math.PI * 0.75 });
  // one kerb per side: a point `u` along it, facing the road
  const kerb = (side: number, u: number, out = 2.4) => {
    const [nx, nz] = [[0, 1], [0, -1], [1, 0], [-1, 0]][side];
    return { x: cx + nx * (EDGE + out) + nz * u, z: cz + nz * (EDGE + out) - nx * u, rot: Math.atan2(nx, nz) };
  };
  for (let side = 0; side < 4; side++) {
    // parked cars along the kerb
    for (let u = -24; u <= 24; u += 6.2) {
      if (b.r() > 0.3) continue;
      const p = kerb(side, u, 4.4);
      const taxi = b.r() < 0.35;
      b.prop(!taxi && b.r() < 0.18 ? 'van' : 'car', p.x, 0, p.z, { rot: p.rot + Math.PI / 2, color: taxi ? '#ffc61a' : b.pick(['#d8d5cc', '#2f3b56', '#c2404e', '#3f74c4', '#2f9a85', '#8a8f9c', '#1d1c26']) });
    }
    if (b.r() < 0.6) { const p = kerb(side, b.range(-26, 26), 2.3); b.prop('hydrant', p.x, 0, p.z, { rot: p.rot, color: b.pick(['#e0413f', '#e8b52a']) }); }
    if (b.r() < 0.55) { const p = kerb(side, b.range(-26, 26), 0.7); b.prop('trash', p.x, 0, p.z, { rot: b.range(0, 6) }); }
    if (b.r() < 0.3) { const p = kerb(side, b.range(-26, 26), 1.6); b.prop(b.pick(['mailbox', 'bench'] as const), p.x, 0, p.z, { rot: p.rot }); }
    if (b.r() < (district === 'brooklyn' ? 0.06 : 0.2)) { const p = kerb(side, b.range(-24, 24), 1.7); b.prop('cart', p.x, 0, p.z, { rot: p.rot + Math.PI / 2, color: b.pick(['#ff5a5f', '#ffc61a', '#19b3a6']) }); }
    if (b.r() < 0.1) { const p = kerb(side, b.range(-22, 22), 1.8); b.prop('busstop', p.x, 0, p.z, { rot: p.rot }); }
    if (district === 'brooklyn') for (let u = -22; u <= 22; u += 11) {
      if (b.r() > 0.55) continue;
      const p = kerb(side, u + b.range(-2, 2), 1.5);
      b.prop('tree', p.x, 0, p.z, { rot: b.range(0, 6), sx: 0.6, sy: b.range(0.6, 0.85), sz: 0.6, variant: (b.r() * 3) | 0, color: b.pick(['#4f9a5c', '#6aa84f', '#d09a3c', '#c0683c']) });
    }
  }
  if (b.r() < 0.09) b.prop('subway', cx - 26, 0, cz - s + 0.6);
}
