// Procedural layout of the game's New-York-inspired city. Pure data: rendering
// and physics are built from it.
import { rng } from '../core/math';
import {
  Builder, brickTower, clockTower, construction, crownTower, deco, glassTower, office, prewar,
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
  ambush: { bank: -1 as const, col: 1, row: 3, height: 60 },
  binder: { bank: -1 as const, col: 3, row: 4, height: 72 },
  rival: { bank: 1 as const, col: 1, row: 3, height: 124 },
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
        else if (at(-1, 0, 2)) clockTower(b, c.x, c.z);
        else if (at(1, 0, 7)) construction(b, c.x, c.z);
        else if (at(1, 2, 5)) crownTower(b, c.x, c.z);
        else if (district === 'park') park(b, c.x, c.z);
        else towerBlock(b, c.x, c.z, district);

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

/** height range of the high-rises in each district */
const HEIGHTS: Record<District, [number, number]> = {
  brooklyn: [62, 128], docks: [58, 112], midtown: [105, 205], neon: [78, 165], park: [0, 0],
};

/** every block is high-rise: usually four towers, sometimes two slabs or one giant */
function towerBlock(b: Builder, cx: number, cz: number, district: District) {
  const half = EDGE - 1.4, [lo, hi] = HEIGHTS[district];
  const k = b.r(), alongX = b.r() < 0.5;
  const plots: { u: number; v: number; w: number; d: number }[] = [];
  if (k < 0.08) plots.push({ u: 0, v: 0, w: half * 1.7, d: half * 1.7 });
  else if (k < 0.24) for (const i of [-1, 1]) {
    plots.push(alongX ? { u: 0, v: (i * half) / 2, w: half * 1.8, d: half - 1.6 } : { u: (i * half) / 2, v: 0, w: half - 1.6, d: half * 1.8 });
  } else for (const i of [-1, 1]) for (const j of [-1, 1]) {
    plots.push({ u: (i * half) / 2, v: (j * half) / 2, w: half - b.range(0.8, 3), d: half - b.range(0.8, 3) });
  }
  for (const plot of plots) {
    const x = cx + plot.u, z = cz + plot.v;
    const lot: Lot = { x, z, w: plot.w, d: plot.d, sides: sidesOf(x, z, plot.w, plot.d, cx, cz) };
    const h = b.range(lo, hi), t = b.r();
    if (district === 'brooklyn' || district === 'docks') {
      if (t < 0.45) brickTower(b, lot, h);
      else if (t < 0.65) prewar(b, lot, h);
      else if (t < 0.8) deco(b, lot, h, b.r() < 0.6);
      else if (t < 0.9) office(b, lot, h);
      else glassTower(b, lot, h);
    } else {
      if (t < 0.42) glassTower(b, lot, h);
      else if (t < 0.68) deco(b, lot, h, b.r() < 0.7);
      else if (t < 0.8) prewar(b, lot, h);
      else if (t < 0.9) office(b, lot, h);
      else brickTower(b, lot, h);
    }
    if (district === 'neon') neonDressing(b, lot);
  }
  if (district === 'docks' && b.r() < 0.3) b.prop('crane', cx + 33, 0, cz + 20, { rot: b.quarter() });
}

function neonDressing(b: Builder, lot: Lot) {
  for (const s of lot.sides) {
    const len = b.wallLength(lot, s);
    if (b.r() < 0.8) {
      const w = Math.min(len * 0.8, 6 + b.r() * 8), h = w * (b.r() < 0.5 ? 0.5 : 1.3);
      b.onWall('billboard', lot, s, b.range(-0.1, 0.1) * len, b.range(9, 34), { sx: w, sy: h, variant: (b.r() * 10) | 0 }, 0.7);
    }
    for (let i = 0; i < 2; i++) if (b.r() < 0.6) b.onWall('vsign', lot, s, b.range(-len / 2 + 1, len / 2 - 1), b.range(7, 20), { sx: 1.6, sy: 7, variant: (b.r() * 8) | 0 }, 1.1);
  }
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
  const H = 134;
  const tall = { x: cx + 14, z: cz, w: 30, d: 30, sides: [{ nx: 1, nz: 0 }, { nx: 0, nz: 1 }, { nx: 0, nz: -1 }] as Side[] };
  b.box(tall.x, tall.z, 0, tall.w, H, tall.d, 2, '#b04a34');
  b.cornice(tall.x, H, tall.z, tall.w, tall.d, '#e8dcc4', 1.1, 0.8);
  b.dentils(tall, H - 1.5, '#e8dcc4');
  for (let y = 8; y < H - 12; y += 32) b.cornice(tall.x, y, tall.z, tall.w, tall.d, '#e8dcc4', 0.5, 0.35);
  for (let f = 1; f < 17; f++) b.onWall('escape', tall, tall.sides[1], f % 2 ? 4.45 : 3.55, 4.55 + (f - 1) * 3.2, { color: '#2b2633' });
  b.shopfront(tall, 0.9);
  b.prop('water', tall.x - 8, H, tall.z - 8);
  b.prop('bulkhead', tall.x - 9, H, tall.z + 9, { color: '#9a6a58' });
  for (const [dx, dz] of [[-3, -11], [-11, 2], [2, 11]]) b.prop('ac', tall.x + dx, H, tall.z + dz);
  b.roof(tall.x, H, tall.z, tall.w, tall.d);
  for (const dz of [-16, 16]) {
    const lot = { x: cx - 18, z: cz + dz, w: 24, d: 26, sides: [{ nx: -1, nz: 0 }, { nx: 0, nz: Math.sign(dz) }] as Side[] };
    brickTower(b, lot, dz < 0 ? 92 : 108);
  }
  return { x: cx + 14 + 13.9, y: H + 0.05, z: cz, yaw: Math.PI / 2 };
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
