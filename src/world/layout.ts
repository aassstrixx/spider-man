// Procedural layout of the game's New-York-inspired city. Pure data: rendering,
// physics and street life are all built from it.
import { rng } from '../core/math';
import {
  Builder, bank, bays, brickTower, chamfer, clockTower, construction, crownTower, deco, finned, glassTower, office, prewar,
  taper, twin, ziggurat, type Lot, type Side,
} from './architecture';
import { carsAllowed, streetKind, type StreetKind } from './streets';

export const PITCH = 80;
export const STREET = 18;
export const BLOCK = PITCH - STREET;
export const COLS = 13; // per bank
export const RIVER_HALF = 80;
export const HALF_X = RIVER_HALF + COLS * PITCH; // 1120
/** rows are numbered from here; the city reaches a few rows either side of 0..11 */
export const Z0 = -480;
export const ROW_MIN = -4, ROW_MAX = 15;
export const HALF_Z = 800;
export const SECTOR = PITCH * 2;

export type District = 'brooklyn' | 'midtown' | 'neon' | 'docks' | 'park' | 'finance' | 'uptown' | 'fair' | 'market';

/** massing volume; `style` selects the facade pattern in the shader */
export interface Box {
  x: number; z: number; y0: number; w: number; h: number; d: number;
  style: number; color: string; seed: number;
  /** 0 square, 1 round, 2 eight-sided */
  shape?: number;
  /** floodlit from its own foot, as crowns and landmarks are */
  flood?: boolean;
}
export type PropKind =
  | 'cornice' | 'dentil' | 'pier' | 'stoop' | 'escape' | 'balcony' | 'acwin' | 'awning' | 'sign' | 'vsign' | 'clock'
  | 'water' | 'ac' | 'vent' | 'antenna' | 'chimney' | 'bulkhead' | 'skylight' | 'dish' | 'planter' | 'duct' | 'rooflamp'
  | 'spire' | 'band' | 'sawtooth' | 'pyramid' | 'wedge' | 'frame' | 'crane'
  | 'lamp' | 'tree' | 'subway' | 'container' | 'hydrant' | 'trash' | 'mailbox' | 'bench' | 'cart' | 'busstop' | 'car' | 'van' | 'pond'
  | 'cafe' | 'stall' | 'kiosk' | 'marquee' | 'portico' | 'bollard' | 'bikerack' | 'grate' | 'fountain' | 'bandstand' | 'copse' | 'tent'
  | 'lantern' | 'globe' | 'excavator' | 'railing' | 'dumpster' | 'barrier' | 'cone' | 'meter' | 'alleyfloor' | 'bleachers';
export interface Prop {
  kind: PropKind;
  x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; variant: number; color?: string;
}
export interface Sector {
  key: string; cx: number; cz: number; district: District; boxes: Box[]; props: Prop[];
}

/** what somebody at a fixed spot is doing */
export type Activity = 'sit' | 'talk' | 'queue' | 'watch' | 'vendor' | 'guitar' | 'sax' | 'stroll';
export interface Spot { x: number; y: number; z: number; yaw: number; act: Activity }
/** a lit screen or billboard on a wall or roof */
export interface Screen { x: number; y: number; z: number; rot: number; w: number; h: number; kind: 'wide' | 'tall' | 'ticker' | 'gate'; seed: number }
export interface Zone { kind: 'park' | 'fair'; name: string; x0: number; x1: number; z0: number; z1: number }

export interface City {
  sectors: Sector[];
  roofs: { x: number; y: number; z: number; w: number; d: number; district: District }[];
  start: { x: number; y: number; z: number; yaw: number };
  /** places where people stand, sit and queue */
  spots: Spot[];
  screens: Screen[];
  /** bus stops, for the buses to pull in at */
  stops: { x: number; z: number }[];
  /** shop, café and lobby doors that people walk in and out of */
  doors: { x: number; z: number; nx: number; nz: number }[];
  zones: Zone[];
}

/** a rectangle of whole blocks: bank, first and last column, first and last row */
const zone = (kind: Zone['kind'], name: string, side: -1 | 1, c0: number, c1: number, r0: number, r1: number): Zone => {
  const a = side * (RIVER_HALF + PITCH * c0), b = side * (RIVER_HALF + PITCH * (c1 + 1));
  return { kind, name, x0: Math.min(a, b), x1: Math.max(a, b), z0: Z0 + PITCH * r0, z1: Z0 + PITCH * (r1 + 1) };
};
export const ZONES: Zone[] = [
  zone('park', 'Центральный сад', 1, 8, 10, 4, 8),
  zone('park', 'Бруклинские холмы', -1, 9, 11, 0, 2),
  zone('park', 'Сквер Ткачей', -1, 5, 5, 4, 5),
  zone('park', 'Сквер Фонарей', 1, 4, 4, 8, 9),
  zone('park', 'Южный сад', 1, 2, 3, 13, 14),
  zone('fair', 'Луна-парк «Маяк»', -1, 0, 2, 12, 14),
  zone('fair', 'Ярмарка на холме', 1, 9, 10, -3, -2),
];
export interface Ride { kind: 'wheel' | 'carousel' | 'swing' | 'ship' | 'bumper'; x: number; z: number; r: number }
/** where the rides of a fairground stand; also keeps the crowd out from under them */
export function fairRides(q: Zone): Ride[] {
  const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2;
  if (q.x1 - q.x0 < 200) return [
    { kind: 'wheel', x: cx - 36, z: cz - 40, r: 18 }, { kind: 'carousel', x: cx + 36, z: cz + 40, r: 9 },
    { kind: 'ship', x: cx + 36, z: cz - 36, r: 8 }, { kind: 'bumper', x: cx - 36, z: cz + 36, r: 10 },
  ];
  return [
    { kind: 'wheel', x: cx - 68, z: cz - 62, r: 32 }, { kind: 'carousel', x: cx + 58, z: cz - 56, r: 10 },
    { kind: 'swing', x: cx + 60, z: cz + 60, r: 11 }, { kind: 'carousel', x: cx - 62, z: cz + 62, r: 8 },
    { kind: 'ship', x: cx - 38, z: cz + 30, r: 9 }, { kind: 'bumper', x: cx + 40, z: cz + 30, r: 11 },
    { kind: 'ship', x: cx + 90, z: cz - 34, r: 9 }, { kind: 'bumper', x: cx - 40, z: cz - 26, r: 9 },
  ];
}
export const zoneAt = (x: number, z: number) => ZONES.find((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);

export const DISTRICT_NAMES: Record<District, string> = {
  brooklyn: 'Бруклин', midtown: 'Манхэттен · Мидтаун', neon: 'Манхэттен · Таймс-сквер', docks: 'Бруклин · Доки', park: 'Парк',
  finance: 'Манхэттен · Банковский квартал', uptown: 'Жилые высотки', fair: 'Луна-парк', market: 'Рынок',
};

export function districtAt(x: number, z: number): District {
  const q = zoneAt(x, z);
  if (q) return q.kind;
  if (x < -RIVER_HALF) return z > 240 && x > -500 ? 'docks' : z < Z0 || x < -720 ? 'uptown' : 'brooklyn';
  if (x > 220 && x < 560 && z > -210 && z < 210) return 'neon';
  if (z < Z0 && x < 720) return 'finance';
  return z > 480 || x > 720 ? 'uptown' : 'midtown';
}

/** centre of block (col,row) on a bank (-1 Brooklyn, +1 Manhattan) */
export function blockCentre(bank_: -1 | 1, col: number, row: number) {
  return { x: bank_ * (RIVER_HALF + PITCH * col + PITCH / 2), z: Z0 + PITCH * row + PITCH / 2 };
}

/** x coordinate of the elevated railway */
export const RAIL_X = -(RIVER_HALF + PITCH * 4);
export const RAIL_Y = 11;
export const BRIDGE_Z = Z0 + PITCH * 3; // on a street line
/** a second crossing further south */
export const BRIDGE2_Z = Z0 + PITCH * 11;
export const BRIDGE_Y = 16;
/** wooden piers reaching into the river, by their position along it */
export const PIERS: { side: -1 | 1; z: number }[] = [
  { side: -1, z: -640 }, { side: 1, z: -600 }, { side: -1, z: -80 }, { side: 1, z: 120 }, { side: -1, z: 200 },
  { side: -1, z: 560 }, { side: 1, z: 560 }, { side: 1, z: 720 },
];
export const PIER_LENGTH = 24;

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
/** open market squares with stalls */
const MARKETS: [-1 | 1, number, number][] = [[-1, 4, 7], [1, 6, 9], [-1, 7, 1], [1, 3, -2], [-1, 2, 10]];
/** a picture palace and a playhouse, both among the screens */
const CINEMAS: [-1 | 1, number, number][] = [[1, 2, 6], [1, 4, 4], [-1, 3, 8]];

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

  for (const side of [-1, 1] as const) {
    for (let col = 0; col < COLS; col++) {
      for (let row = ROW_MIN; row <= ROW_MAX; row++) {
        const c = blockCentre(side, col, row);
        const district = districtAt(c.x, c.z);
        const at = (bk: number, cl: number, rw: number) => side === bk && col === cl && row === rw;
        const listed = (l: [-1 | 1, number, number][]) => l.some(([bk, cl, rw]) => at(bk, cl, rw));
        const isStart = at(START_BLOCK.bank, START_BLOCK.col, START_BLOCK.row);
        b.district = district;
        const arena = Object.values(ARENAS).find((a) => at(a.bank, a.col, a.row));

        if (district === 'park') { parkBlock(b, c.x, c.z); continue; }
        if (district === 'fair') continue;
        if (arena) arenaBlock(b, c.x, c.z, arena.height);
        else if (isStart) start = startBlock(b, c.x, c.z);
        else if (at(-1, 0, 2)) clockTower(b, c.x, c.z);
        else if (at(1, 0, 7)) construction(b, c.x, c.z);
        else if (at(1, 2, 5)) crownTower(b, c.x, c.z);
        else if (listed(MARKETS)) { b.district = 'market'; marketBlock(b, c.x, c.z); }
        // the four blocks round the crossing where the diagonal avenue cuts the grid
        else if (at(1, 3, 5) || at(1, 4, 6)) wedgeBlock(b, c.x, c.z, at(1, 3, 5));
        else if (at(1, 4, 5) || at(1, 3, 6)) screenBlock(b, c.x, c.z);
        else towerBlock(b, c.x, c.z, district, listed(CINEMAS));

        streetFurniture(b, c.x, c.z, district);
      }
    }
  }
  for (const q of ZONES) {
    if (q.kind === 'park') parkGrounds(b, q); else fairGrounds(b, q);
    perimeterLamps(b, q);
  }
  return { sectors: [...sectors.values()], roofs, start, spots: b.spots, screens: b.screens, stops: b.stops, doors: b.doors, zones: ZONES };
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
  brooklyn: [52, 142], docks: [50, 124], midtown: [84, 224], neon: [62, 188], finance: [96, 240], uptown: [56, 150],
  park: [0, 0], fair: [0, 0], market: [60, 120],
};

type Archetype = (b: Builder, lot: Lot, h: number) => void;
const decoMaybeCrowned: Archetype = (b, lot, h) => deco(b, lot, h, b.r() < 0.65);
/** how often each silhouette appears, per kind of district */
const OUTER: [number, Archetype][] = [
  [0.3, brickTower], [0.16, prewar], [0.14, bays], [0.12, decoMaybeCrowned], [0.1, ziggurat],
  [0.06, office], [0.06, glassTower], [0.06, chamfer],
];
const CORE: [number, Archetype][] = [
  [0.22, glassTower], [0.11, finned], [0.11, chamfer], [0.09, taper], [0.14, decoMaybeCrowned],
  [0.09, ziggurat], [0.08, prewar], [0.06, office], [0.05, bays], [0.05, brickTower],
];
const BANKING: [number, Archetype][] = [
  [0.26, decoMaybeCrowned], [0.18, bank], [0.18, glassTower], [0.12, prewar], [0.1, office], [0.08, ziggurat], [0.08, chamfer],
];
const HOMES: [number, Archetype][] = [
  [0.36, prewar], [0.26, brickTower], [0.14, bays], [0.1, ziggurat], [0.08, decoMaybeCrowned], [0.06, glassTower],
];
const TABLES: Partial<Record<District, [number, Archetype][]>> = { brooklyn: OUTER, docks: OUTER, finance: BANKING, uptown: HOMES };

/** every block is high-rise: usually four towers, often six slender ones, sometimes two slabs or one giant */
function towerBlock(b: Builder, cx: number, cz: number, district: District, picturePalace: boolean) {
  const half = EDGE - 1.4, [lo, hi] = HEIGHTS[district];
  const k = b.r(), alongX = b.r() < 0.5;
  const core = district === 'midtown' || district === 'neon' || district === 'finance';
  const plots: { u: number; v: number; w: number; d: number }[] = [];
  const giant = !picturePalace && k < 0.08;
  // an alley right through the middle, with the backs of the buildings facing it
  const alley = !picturePalace && k >= 0.2 && k < 0.44 && district !== 'finance' && district !== 'neon';
  if (alley) for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const w = half - 3.5 - b.range(0.1, 0.9);
    plots.push({ u: i * (3.5 + w / 2), v: (j * half) / 2, w, d: half - b.range(0.8, 3) });
  }
  else if (giant) plots.push({ u: 0, v: 0, w: half * 1.7, d: half * 1.7 });
  else if (!picturePalace && k > (core ? 0.82 : 0.9)) {
    // a thicket of needles: three slender towers on each side of the block
    const pitch = (half * 2) / 3;
    for (const i of [-1, 0, 1]) for (const j of [-1, 1]) {
      const thin = pitch - b.range(1.4, 3.4), deep = half - b.range(1, 4);
      plots.push(alongX ? { u: i * pitch, v: (j * half) / 2, w: thin, d: deep } : { u: (j * half) / 2, v: i * pitch, w: deep, d: thin });
    }
  } else if (!picturePalace && k < 0.18) for (const i of [-1, 1]) {
    plots.push(alongX ? { u: 0, v: (i * half) / 2, w: half * 1.8, d: half - 1.6 } : { u: (i * half) / 2, v: 0, w: half - 1.6, d: half * 1.8 });
  } else for (const i of [-1, 1]) for (const j of [-1, 1]) {
    plots.push({ u: (i * half) / 2, v: (j * half) / 2, w: half - b.range(0.8, 3), d: half - b.range(0.8, 3) });
  }
  plots.forEach((plot, index) => {
    const x = cx + plot.u, z = cz + plot.v;
    const lot: Lot = { x, z, w: plot.w, d: plot.d, sides: sidesOf(x, z, plot.w, plot.d, cx, cz) };
    // mostly middling, some far above their neighbours: the skyline is never level
    const h = b.r() < 0.07 ? hi * b.range(1.05, 1.28) : lo + (hi - lo) * Math.pow(b.r(), 1.35);
    let t = b.r();
    if (picturePalace && index < 2) b.business = index ? 'theatre' : 'cinema';
    if (giant && t < 0.6) twin(b, lot, h + 20);
    else {
      t = b.r();
      const table = TABLES[district] ?? CORE;
      let chosen = table[table.length - 1][1];
      for (const [p, make] of table) { if (t < p) { chosen = make; break; } t -= p; }
      chosen(b, lot, h);
    }
    b.business = null;
    dressing(b, lot, district);
  });
  if (district === 'docks' && b.r() < 0.3) b.prop('crane', cx + 33, 0, cz + 20, { rot: b.quarter() });
  if (alley) alleyWay(b, cx, cz, plots);
}

/** fire escapes, bins and steam down the narrow way between two rows of buildings */
function alleyWay(b: Builder, cx: number, cz: number, plots: { u: number; v: number; w: number; d: number }[]) {
  b.prop('alleyfloor', cx, 0.01, cz, { sz: BLOCK });
  for (const plot of plots) {
    const inner = { nx: -Math.sign(plot.u), nz: 0 };
    const lot: Lot = { x: cx + plot.u, z: cz + plot.v, w: plot.w, d: plot.d, sides: [inner] };
    const along = () => b.range(-plot.d / 2 + 2, plot.d / 2 - 2);
    if (b.r() < 0.8) for (let f = 1; f < 9; f++) b.onWall('escape', lot, inner, f % 2 ? 2 : 1.1, 4.55 + (f - 1) * 3.2, { color: '#24202c' });
    for (let f = 0; f < 6; f++) if (b.r() < 0.35) b.onWall('acwin', lot, inner, along(), 3 + f * 3.2);
    if (b.r() < 0.7) b.onWall('dumpster', lot, inner, along(), 0, { color: b.pick(['#24503c', '#2a3a5a', '#5a2a24']) }, 0.75);
    if (b.r() < 0.6) b.onWall('trash', lot, inner, along(), 0, {}, 0.7);
    if (b.r() < 0.5) b.onWall('rooflamp', lot, inner, along(), 0.6, {}, 0.3);
  }
  if (b.r() < 0.7) b.prop('grate', cx + b.range(-1.5, 1.5), 0.05, cz + b.range(-20, 20));
}

/** a plain shaft hung with screens from the shops to high up, on every street face */
function screenTower(b: Builder, x: number, z: number, w: number, d: number, h: number, high = 62) {
  const sides: Side[] = [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }];
  const lot: Lot = { x, z, w, d, sides };
  b.box(x, z, 0, w, h, d, b.pick([0, 9, 14]), b.pick(b.walls.glass));
  b.cornice(x, h, z, w, d, b.walls.trim[0], 0.8, 0.5);
  b.shopfront(lot, 0.9);
  b.roof(x, h, z, w, d);
  for (const s of sides) {
    const len = b.wallLength(lot, s);
    let y = 8;
    while (y < Math.min(h - 8, high)) {
      const tall = b.r() < 0.3 && len > 12;
      const sw = tall ? len * b.range(0.36, 0.46) : len * b.range(0.6, 0.94);
      const sh = tall ? sw * 2 : sw / 2;
      if (y + sh > h - 2) break;
      const u = b.range(-0.5, 0.5) * Math.max(0, len - sw - 0.6);
      b.screen(lot, s, tall ? -len * 0.25 : u, y + sh / 2, sw, sh, tall ? 'tall' : 'wide');
      if (tall) b.screen(lot, s, len * 0.25, y + sh / 2, sw, sh, 'tall');
      y += sh + b.range(0.6, 2.4);
    }
    if (b.r() < 0.6) b.screen(lot, s, 0, 6.6, len * 0.92, 1.4, 'ticker');
  }
}

/** two towers in opposite corners, leaving the diagonal avenue open between them */
function wedgeBlock(b: Builder, cx: number, cz: number, pointed: boolean) {
  screenTower(b, cx - 18.5, cz + 18.5, 21, 21, b.range(86, 130));
  // at the point of the wedge stands a slim tower, lit from street to crown
  if (pointed) {
    screenTower(b, cx + 21, cz - 6, 10, 15, 118, 104);
    b.prop('antenna', cx + 21, 118, cz - 6);
  } else {
    screenTower(b, cx + 18.5, cz - 18.5, 21, 21, b.range(96, 150));
    // red steps to sit on, facing the crossing
    const sx = cx - 9, sz = cz - 9;
    b.prop('bleachers', sx, 0, sz, { rot: Math.PI });
    for (let row = 0; row < 6; row++) for (let u = -4.2; u <= 4.3; u += 1.4) if (b.r() < 0.45) b.spot(sx + u, 0.4 + row * 0.4, sz - 1.9 + row * 0.75, Math.PI, 'sit');
  }
  // the crowd in the open wedge
  for (let i = 0; i < 16; i++) {
    const t = b.range(-24, 24), off = b.range(-6, 6);
    if (b.r() < 0.5) b.group(cx + t + off, cz + t - off, 2 + ((b.r() * 2) | 0), 'talk');
    else b.spot(cx + t + off, 0, cz + t - off, b.range(0, 6.28), 'stroll');
  }
}

/** the other two corners of the square: four shafts, all screens */
function screenBlock(b: Builder, cx: number, cz: number) {
  for (const i of [-1, 1]) for (const j of [-1, 1]) screenTower(b, cx + i * 15.5, cz + j * 15.5, b.range(24, 28), b.range(24, 28), b.range(74, 170));
  // yellow cabs waiting along the kerbs
  for (let u = -22; u <= 22; u += 6.2) for (const side of [-1, 1]) if (b.r() < 0.5) b.prop('car', cx + u, 0, cz + side * (EDGE + 4.4), { rot: Math.PI / 2, color: '#c89210' });
}

/** the lines that the big avenues run along */
const onAvenue = (x: number, z: number, nx: number, nz: number) =>
  nx ? [240, 560, -240].some((a) => Math.abs(x + nx * 10 - a) < 6) : [-240, 80].some((a) => Math.abs(z + nz * 10 - a) < 6);

/** screens and billboards: a blaze of them in the entertainment quarter and along the avenues */
function dressing(b: Builder, lot: Lot, district: District) {
  const busy = district === 'neon';
  for (const s of lot.sides) {
    const len = b.wallLength(lot, s);
    const avenue = !busy && onAvenue(lot.x + (s.nx * lot.w) / 2, lot.z + (s.nz * lot.d) / 2, s.nx, s.nz);
    const chance = busy ? 0.85 : avenue ? 0.4 : 0.025;
    if (b.r() < chance) {
      const tall = b.r() < 0.4;
      const w = Math.min(len * 0.84, tall ? b.range(5, 8.5) : b.range(8, busy ? 20 : 13));
      const h = tall ? w * 2 : w / 2;
      const y = b.range(9.5, 15) + h / 2;
      b.screen(lot, s, b.range(-0.5, 0.5) * Math.max(0, len - w - 1), y, w, h, tall ? 'tall' : 'wide');
      // a second one higher up where the crowds are
      if (busy && b.r() < 0.5) {
        const w2 = Math.min(len * 0.8, b.range(7, 16));
        b.screen(lot, s, b.range(-0.5, 0.5) * Math.max(0, len - w2 - 1), y + h / 2 + w2 * 0.25 + b.range(1.5, 10), w2, w2 / 2, 'wide');
      }
    }
    if (busy && b.r() < 0.3) b.screen(lot, s, 0, 7.4, len * 0.92, 1.5, 'ticker');
    for (let i = 0; i < 2; i++) if (b.r() < (busy ? 0.45 : 0.06)) b.blade(lot, s, b.range(-len / 2 + 1, len / 2 - 1), b.range(10, 20));
  }
}

/** green ground inside a park: clumps of trees */
function parkBlock(b: Builder, cx: number, cz: number) {
  const q = zoneAt(cx, cz)!;
  const mx = (q.x0 + q.x1) / 2, mz = (q.z0 + q.z1) / 2;
  for (let i = 0; i < 18; i++) {
    const x = cx + b.range(-38, 38), z = cz + b.range(-38, 38);
    // leave the paths that cross in the middle clear, and the street around the edge
    if (Math.abs(x - mx) < 8 || Math.abs(z - mz) < 8 || x < q.x0 + 10 || x > q.x1 - 10 || z < q.z0 + 10 || z > q.z1 - 10) continue;
    b.prop('tree', x, 0, z, { sy: b.range(0.8, 1.7), sx: b.range(0.9, 1.4), sz: 1.1, rot: b.range(0, 6), variant: (b.r() * 3) | 0, color: b.pick(['#2c5a3c', '#3f6a34', '#556a30', '#2a4c44', '#5a5a2c']) });
  }
  // cheap crowns that keep the park green seen from far off
  for (let i = 0; i < 7; i++) {
    const x = cx + b.range(-31, 31), z = cz + b.range(-31, 31);
    if (Math.abs(x - mx) < 12 || Math.abs(z - mz) < 12) continue;
    b.prop('copse', x, 0, z, { sx: b.range(5, 9), sy: b.range(3, 6), sz: b.range(5, 9), color: b.pick(['#1e3628', '#2a4228', '#223430']) });
  }
}

/** what a whole park holds beyond its trees */
function parkGrounds(b: Builder, q: Zone) {
  const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, w = q.x1 - q.x0, d = q.z1 - q.z0;
  b.district = 'park';
  b.prop('pond', cx + w * 0.22, 0.06, cz - d * 0.2, { sx: Math.min(80, w * 0.34), sz: Math.min(60, d * 0.22) });
  if (w > 150) {
    b.prop('fountain', cx, 0, cz);
    // a band plays in the bandstand, with its audience around
    const bx = cx - w * 0.24, bz = cz + d * 0.22;
    b.prop('bandstand', bx, 0, bz);
    b.spot(bx - 1.4, 0.55, bz, 0, 'guitar');
    b.spot(bx + 1.4, 0.55, bz, 0, 'sax');
    for (let i = 0; i < 24; i++) {
      const a = b.range(-1.1, 1.1), rr = b.range(6, 14);
      b.spot(bx + Math.sin(a) * rr, 0, bz + Math.cos(a) * rr, a + Math.PI, 'watch');
    }
  }
  // lamps and benches along the cross walk, people on and around it
  for (let x = q.x0 + 22; x < q.x1 - 14; x += 17) for (const side of [-1, 1]) {
    b.prop('lamp', x, 0, cz + side * 4.6, { rot: side > 0 ? Math.PI : 0 });
    if (b.r() < 0.65 && Math.abs(x + 6 - cx) > 8) {
      b.prop('bench', x + 6, 0, cz + side * 4.4, { rot: side > 0 ? Math.PI : 0 });
      for (const u of [-0.55, 0.5]) if (b.r() < 0.6) b.spot(x + 6 + u, 0, cz + side * 4.4, side > 0 ? Math.PI : 0, 'sit');
    }
  }
  // and around the oval walk
  for (let i = 0; i < PARK_LAMPS; i++) {
    const a = ((i + 0.5) / PARK_LAMPS) * Math.PI * 2;
    const x = cx + Math.cos(a) * (w * 0.34 + 4), z = cz + Math.sin(a) * (d * 0.36 + 4);
    b.prop('lamp', x, 0, z, { rot: Math.atan2(cx - x, cz - z) });
  }
  const people = Math.round((w * d) / 560);
  for (let i = 0; i < people; i++) {
    const x = b.range(q.x0 + 12, q.x1 - 12), z = b.range(q.z0 + 12, q.z1 - 12), k = b.r();
    if (k < 0.55) b.spot(x, 0, z, b.range(0, 6.28), 'stroll');
    else b.group(x, z, 2 + ((b.r() * 3) | 0), 'talk');
  }
}

/** lamps standing round the oval walk of a park; the ground shader lights the same places */
export const PARK_LAMPS = 26;

/** the fairground's stalls and crowds; its rides are built separately */
function fairGrounds(b: Builder, q: Zone) {
  const cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2, w = q.x1 - q.x0, d = q.z1 - q.z0;
  b.district = 'fair';
  const cloths = ['#8a2a34', '#1c5a6c', '#9a6820', '#4a3a74', '#2a6a44'];
  // two rows of stalls along the cross aisle
  for (let x = q.x0 + 20; x < q.x1 - 18; x += 8) for (const side of [-1, 1]) {
    if (Math.abs(x - cx) < 14) continue;
    const z = cz + side * 9;
    b.prop('stall', x, 0, z, { rot: side > 0 ? Math.PI : 0, color: b.pick(cloths) });
    b.spot(x, 0, z + side * 1.5, side > 0 ? Math.PI : 0, 'vendor');
    if (b.r() < 0.55) for (let k = 0, n = 1 + ((b.r() * 3) | 0); k < n; k++) b.spot(x + b.range(-1, 1), 0, z - side * (2.2 + k * 0.8), side > 0 ? 0 : Math.PI, 'queue');
  }
  const rides = fairRides(q);
  const tents: [number, number, number][] = [];
  const under = (x: number, z: number) => rides.some((o) => Math.hypot(x - o.x, z - o.z) < (o.kind === 'wheel' ? 9 : o.r + 1.5))
    || tents.some(([tx, tz, s]) => Math.hypot(x - tx, z - tz) < 3.6 * s);
  // show tents in the gaps between the rides
  for (let i = 0; i < 80 && tents.length < (w > 200 ? 16 : 7); i++) {
    const x = b.range(q.x0 + 20, q.x1 - 20), z = b.range(q.z0 + 24, q.z1 - 20), s = b.range(1, 1.7);
    if (Math.abs(x - cx) < 16 || Math.abs(z - cz) < 17 || under(x, z)) continue;
    if (rides.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + 4 * s + 3 || (Math.abs(x - o.x) < 8 && z > o.z && z < o.z + o.r + 14))) continue;
    if (tents.some(([tx, tz, ts]) => Math.hypot(x - tx, z - tz) < 3.6 * (s + ts) + 2)) continue;
    tents.push([x, z, s]);
    b.prop('tent', x, 0, z, { rot: Math.atan2(cx - x, cz - z), sx: s, sy: s, sz: s, color: b.pick(['#ffffff', '#c8d8ff', '#ffe0b0']) });
  }
  // and more stalls down the other aisle, with ticket booths by its ends
  for (let z = q.z0 + 24; z < q.z1 - 18; z += 8) for (const side of [-1, 1]) {
    if (Math.abs(z - cz) < 16) continue;
    const x = cx + side * 9;
    if (under(x, z)) continue;
    b.prop('stall', x, 0, z, { rot: side > 0 ? -Math.PI / 2 : Math.PI / 2, color: b.pick(cloths) });
    b.spot(x + side * 1.5, 0, z, side > 0 ? -Math.PI / 2 : Math.PI / 2, 'vendor');
    if (b.r() < 0.5) for (let k = 0, n = 1 + ((b.r() * 3) | 0); k < n; k++) b.spot(x - side * (2.2 + k * 0.8), 0, z + b.range(-1, 1), side > 0 ? Math.PI / 2 : -Math.PI / 2, 'queue');
  }
  for (const side of [-1, 1]) b.prop('kiosk', cx + side * 13, 0, q.z0 + 15, { rot: Math.PI });
  // trees and lamps around the edge
  for (let x = q.x0 + 16; x < q.x1 - 12; x += 11) for (const z of [q.z0 + 13, q.z1 - 13]) if (Math.abs(x - cx) > 18) b.prop('tree', x, 0, z, { variant: (b.r() * 3) | 0, color: b.pick(['#3a5a3a', '#5a6a34', '#6a4a2a']) });
  // a queue at every ride
  for (const o of rides) {
    const from = o.kind === 'wheel' ? 10 : o.r + 2.5;
    for (let i = 0; i < 9; i++) b.spot(o.x + (i % 2) * 0.3, 0, o.z + from + i * 0.75, Math.PI, 'queue');
    for (let i = 0; i < 9; i++) { const a = b.range(0, 6.28), rr = o.r * b.range(0.4, 0.6) + from; const x = o.x + Math.sin(a) * rr, z = o.z + Math.cos(a) * rr; b.spot(x, 0, z, a + Math.PI, 'watch'); }
  }
  const crowd = Math.round((w * d) / 250);
  for (let i = 0; i < crowd; i++) {
    const x = b.range(q.x0 + 12, q.x1 - 12), z = b.range(q.z0 + 12, q.z1 - 12), k = b.r();
    if (under(x, z)) continue;
    if (k < 0.6) b.spot(x, 0, z, b.range(0, 6.28), 'stroll');
    else if (k < 0.8) b.group(x, z, 2 + ((b.r() * 3) | 0), 'talk');
    else b.spot(x, 0, z, Math.atan2(cx - x, cz - z), 'watch');
  }
  for (let i = 0; i < 26; i++) {
    const x = b.range(q.x0 + 12, q.x1 - 12), z = b.range(q.z0 + 12, q.z1 - 12);
    if (Math.abs(z - cz) < 14) continue;
    b.prop(b.pick(['trash', 'bench', 'trash'] as const), x, 0, z, { rot: b.range(0, 6) });
  }
  // the gate over the way in, facing the city
  b.screens.push({ x: cx, y: 9.2, z: q.z0 + 9, rot: Math.PI, w: 20, h: 3.4, kind: 'gate', seed: b.r() });
}

/** street lamps along a park or fairground, where no block places them */
function perimeterLamps(b: Builder, q: Zone) {
  for (let x = q.x0 + 20; x < q.x1; x += 34) {
    b.prop('lamp', x, 0, q.z0 + 6.8, { rot: Math.PI });
    b.prop('lamp', x, 0, q.z1 - 6.8);
  }
  for (let z = q.z0 + 26; z < q.z1; z += 34) {
    b.prop('lamp', q.x0 + 6.8, 0, z, { rot: -Math.PI / 2 });
    b.prop('lamp', q.x1 - 6.8, 0, z, { rot: Math.PI / 2 });
  }
}

/** an open square full of stalls, with two towers along one edge */
function marketBlock(b: Builder, cx: number, cz: number) {
  const north = b.r() < 0.5 ? -1 : 1;
  for (const i of [-1, 1]) {
    const lot: Lot = { x: cx + i * 15, z: cz + north * 18, w: 27, d: 22, sides: [{ nx: i, nz: 0 }, { nx: 0, nz: north }, { nx: 0, nz: -north }] };
    (b.r() < 0.5 ? brickTower : prewar)(b, lot, b.range(62, 118));
    dressing(b, lot, 'market');
  }
  for (const row of [-18, -10, -2]) for (let x = -22; x <= 22; x += 7.5) {
    if (b.r() < 0.15) continue;
    const z = cz + north * row, face = b.r() < 0.5 ? 0 : Math.PI;
    b.prop('stall', cx + x, 0, z, { rot: face, color: b.pick(['#8a2a34', '#1c5a6c', '#9a6820', '#3a5a2a', '#6a3a5a']) });
    b.spot(cx + x, 0, z - Math.cos(face) * 1.5, face, 'vendor');
    if (b.r() < 0.6) for (let k = 0, n = 1 + ((b.r() * 2) | 0); k < n; k++) b.spot(cx + x + b.range(-1.2, 1.2), 0, z + Math.cos(face) * (2 + k * 0.8), face + Math.PI, 'queue');
  }
  for (let i = 0; i < 6; i++) b.group(cx + b.range(-24, 24), cz + north * b.range(-24, 4), 2, 'talk');
}

/** a big building whose roof stays clear in the middle */
function arenaBlock(b: Builder, cx: number, cz: number, h: number) {
  const lot: Lot = { x: cx, z: cz, w: 52, d: 52, sides: [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }] };
  b.box(cx, cz, 0, lot.w, h, lot.d, h > 40 ? 3 : 2, b.pick(h > 80 ? b.walls.stone : b.walls.brick));
  b.cornice(cx, h, cz, lot.w, lot.d, b.walls.trim[0], 0.9, 0.7);
  b.dentils(lot, h - 1.25, b.walls.trim[0]);
  b.cornice(cx, 4.6, cz, lot.w, lot.d, b.walls.trim[0], 0.45, 0.3);
  b.shopfront(lot, 0.8);
  b.prop('water', cx - 22, h, cz - 22);
  b.prop('water', cx + 22, h, cz + 22, { sx: 0.85, sy: 0.9, sz: 0.85 });
  b.prop('bulkhead', cx + 22, h, cz - 22, { color: '#7a5a4a' });
  for (let i = -2; i <= 2; i++) b.prop('ac', cx - 23.5, h, cz + i * 7 + 4, { rot: Math.PI / 2 });
  for (const s of lot.sides) if (h < 40) b.onWall('escape', lot, s, 18, 4.55, { color: '#2b2633' });
  b.roof(cx, h, cz, lot.w, lot.d);
}

/** the roof where the story begins */
function startBlock(b: Builder, cx: number, cz: number) {
  const H = 134;
  const tall = { x: cx + 14, z: cz, w: 30, d: 30, sides: [{ nx: 1, nz: 0 }, { nx: 0, nz: 1 }, { nx: 0, nz: -1 }] as Side[] };
  b.box(tall.x, tall.z, 0, tall.w, H, tall.d, 2, '#8e4434');
  b.cornice(tall.x, H, tall.z, tall.w, tall.d, b.walls.trim[0], 1.1, 0.8);
  b.dentils(tall, H - 1.5, b.walls.trim[0]);
  for (let y = 8; y < H - 12; y += 32) b.cornice(tall.x, y, tall.z, tall.w, tall.d, b.walls.trim[0], 0.5, 0.35);
  for (let f = 1; f < 17; f++) b.onWall('escape', tall, tall.sides[1], f % 2 ? 4.45 : 3.55, 4.55 + (f - 1) * 3.2, { color: '#2b2633' });
  b.shopfront(tall, 0.9);
  b.prop('water', tall.x - 8, H, tall.z - 8);
  b.prop('bulkhead', tall.x - 9, H, tall.z + 9, { color: '#7a5a4a' });
  for (const [dx, dz] of [[-3, -11], [-11, 2], [2, 11]]) b.prop('ac', tall.x + dx, H, tall.z + dz);
  b.prop('rooflamp', tall.x - 13, H, tall.z + 3);
  b.roof(tall.x, H, tall.z, tall.w, tall.d);
  for (const dz of [-16, 16]) {
    const lot = { x: cx - 18, z: cz + dz, w: 24, d: 26, sides: [{ nx: -1, nz: 0 }, { nx: 0, nz: Math.sign(dz) }] as Side[] };
    brickTower(b, lot, dz < 0 ? 92 : 108);
  }
  return { x: cx + 14 + 13.9, y: H + 0.05, z: cz, yaw: Math.PI / 2 };
}

const CARS = ['#b8b8bc', '#1e2440', '#6a1a28', '#1e4470', '#164a44', '#54545c', '#121218', '#8a8478'];

function streetFurniture(b: Builder, cx: number, cz: number, district: District) {
  const s = EDGE + 2.2;
  // the street along each side of the block: +z, -z, +x, -x
  const lines: ['x' | 'z', number, number][] = [['x', cz + PITCH / 2, cx], ['x', cz - PITCH / 2, cx], ['z', cx + PITCH / 2, cz], ['z', cx - PITCH / 2, cz]];
  const kinds = lines.map(([axis, line, along]) => streetKind(axis, line, along));
  const lampFor = (k: StreetKind) => (!carsAllowed(k) ? 'globe' : k === 'side' || k === 'cobble' || district === 'brooklyn' || district === 'uptown' ? 'lantern' : 'lamp');
  for (const t of [-20, 14]) {
    b.prop(lampFor(kinds[1]), cx + t, 0, cz - s, { rot: Math.PI });
    b.prop(lampFor(kinds[0]), cx - t, 0, cz + s);
    b.prop(lampFor(kinds[3]), cx - s, 0, cz + t, { rot: -Math.PI / 2 });
    b.prop(lampFor(kinds[2]), cx + s, 0, cz - t, { rot: Math.PI / 2 });
  }
  // one kerb per side: a point `u` along it, `out` metres from the block, facing the road
  const kerb = (side: number, u: number, out = 2.4) => {
    const [nx, nz] = [[0, 1], [0, -1], [1, 0], [-1, 0]][side];
    return { x: cx + nx * (EDGE + out) + nz * u, z: cz + nz * (EDGE + out) - nx * u, rot: Math.atan2(nx, nz), nx, nz };
  };
  const busy = district === 'neon' || district === 'midtown';
  for (let side = 0; side < 4; side++) {
    const kind = kinds[side], driven = carsAllowed(kind);
    // streets given over to people, and those being dug up, are furnished once, from one side
    const own = side === 0 || side === 2;
    if (lines[side][0] === 'z' && Math.abs(lines[side][1]) === RIVER_HALF) { promenade(b, Math.sign(lines[side][1]), cz, kerb, side); continue; }
    if (kind === 'pedestrian') { if (own) square(b, kerb, side); continue; }
    if (kind === 'market') { if (own) marketStreet(b, kerb, side); continue; }
    if (kind === 'works' && own) roadworks(b, kerb, side);
    // small trees down the medians
    if (own && (kind === 'avenue' || kind === 'boulevard')) for (const u of [-18, -6, 6, 18]) {
      const p = kerb(side, u, MID);
      b.prop('tree', p.x, 0, p.z, { rot: b.range(0, 6), sx: 0.3, sy: b.range(0.5, 0.65), sz: 0.3, variant: (b.r() * 3) | 0, color: b.pick(['#2c5a3c', '#3f6a34', '#4a5a2c']) });
    }
    // meters by the marked bays
    if (kind === 'standard' || kind === 'oneway') for (let u = -19; u <= 19; u += 6.2) if (b.r() < 0.5) { const p = kerb(side, u, 2.7); b.prop('meter', p.x, 0, p.z, { rot: p.rot }); }
    // parked cars along the kerb
    for (let u = -22; u <= 22; u += 6.2) {
      if (kind !== 'standard' && kind !== 'oneway' && kind !== 'cobble' && kind !== 'boulevard') break;
      if (b.r() > 0.24) continue;
      const p = kerb(side, u, 4.4);
      const taxi = b.r() < 0.3;
      b.prop(!taxi && b.r() < 0.18 ? 'van' : 'car', p.x, 0, p.z, { rot: p.rot + Math.PI / 2, color: taxi ? '#c89210' : b.pick(CARS) });
    }
    if (b.r() < 0.5) { const p = kerb(side, b.range(-26, 26), 2.3); b.prop('hydrant', p.x, 0, p.z, { rot: p.rot, color: b.pick(['#8a2a28', '#9a7a1c']) }); }
    if (b.r() < 0.5) { const p = kerb(side, b.range(-26, 26), 0.7); b.prop('trash', p.x, 0, p.z, { rot: b.range(0, 6) }); }
    if (b.r() < 0.22) { const p = kerb(side, b.range(-26, 26), 1.6); b.prop('mailbox', p.x, 0, p.z, { rot: p.rot }); }
    if (b.r() < 0.28) {
      // a bench with somebody waiting on it
      const p = kerb(side, b.range(-24, 24), 1.5);
      b.prop('bench', p.x, 0, p.z, { rot: p.rot });
      if (b.r() < 0.7) b.spot(p.x, 0, p.z, p.rot, 'sit');
    }
    if (b.r() < (busy ? 0.2 : 0.09)) {
      // a street vendor and whoever is waiting for food
      const p = kerb(side, b.range(-22, 22), 1.5);
      b.prop('cart', p.x, 0, p.z, { rot: p.rot + Math.PI / 2, color: b.pick(['#8a2a38', '#9a6a14', '#146a60']) });
      b.spot(p.x - p.nx * 1.1, 0, p.z - p.nz * 1.1, p.rot, 'vendor');
      for (let k = 0, n = (b.r() * 3) | 0; k < n; k++) b.spot(p.x + p.nz * (1.5 + k * 0.8), 0, p.z - p.nx * (1.5 + k * 0.8), Math.atan2(-p.nz, p.nx), 'queue');
    }
    if (b.r() < (busy ? 0.14 : 0.07)) {
      const p = kerb(side, b.range(-22, 22), 1.3);
      b.prop('kiosk', p.x, 0, p.z, { rot: p.rot + Math.PI });
      b.spot(p.x - p.nx * 1.9, 0, p.z - p.nz * 1.9, p.rot, 'watch');
    }
    if (b.r() < (district === 'neon' ? 0.15 : 0.03)) {
      // a street musician and a half circle of listeners
      const p = kerb(side, b.range(-20, 20), 0.6);
      b.spot(p.x, 0, p.z, p.rot, b.r() < 0.6 ? 'guitar' : 'sax');
      for (let k = 0, n = 3 + ((b.r() * 5) | 0); k < n; k++) {
        const u = (k / n - 0.5) * 5 + b.range(-0.3, 0.3), out = b.range(1.7, 2.6);
        const x = p.x + p.nx * out + p.nz * u, z = p.z + p.nz * out - p.nx * u;
        b.spot(x, 0, z, Math.atan2(p.x - x, p.z - z), 'watch');
      }
    }
    if (driven && kind !== 'side' && kind !== 'works' && b.r() < 0.09) {
      const p = kerb(side, b.range(-22, 22), 1.8);
      b.prop('busstop', p.x, 0, p.z, { rot: p.rot });
      b.stops.push({ x: p.x, z: p.z });
      for (let k = 0, n = 1 + ((b.r() * 3) | 0); k < n; k++) b.spot(p.x + p.nz * (k - 1) * 0.9, 0, p.z - p.nx * (k - 1) * 0.9, p.rot, 'queue');
    }
    if (b.r() < 0.22) { const p = kerb(side, b.range(-24, 18), 2.8); for (let i = 0; i < 5; i++) b.prop('bollard', p.x + p.nz * i * 1.4, 0, p.z - p.nx * i * 1.4); }
    if (b.r() < 0.12) { const p = kerb(side, b.range(-22, 22), 1.9); b.prop('bikerack', p.x, 0, p.z, { rot: p.rot + Math.PI / 2 }); }
    if (b.r() < 0.2) { const p = kerb(side, b.range(-26, 26), 1.4); b.prop('grate', p.x, 0.02, p.z, { rot: p.rot }); }
    // street trees where people live
    if (district === 'brooklyn' || district === 'uptown' || kind === 'side' || kind === 'boulevard') for (let u = -22; u <= 22; u += 11) {
      if (b.r() > 0.45) continue;
      const p = kerb(side, u + b.range(-2, 2), 2.2);
      b.prop('tree', p.x, 0, p.z, { rot: b.range(0, 6), sx: 0.6, sy: b.range(0.6, 0.85), sz: 0.6, variant: (b.r() * 3) | 0, color: b.pick(['#2c5a3c', '#3f6a34', '#5a5a2c', '#6a3e2c']) });
    }
    // neighbours who have stopped to talk
    if (b.r() < (busy ? 0.26 : 0.12)) { const p = kerb(side, b.range(-24, 24), 0.9); b.group(p.x, p.z, 2 + ((b.r() * 2) | 0), 'talk'); }
  }
  if (b.r() < 0.16 && carsAllowed(kinds[1])) b.prop('subway', cx - 26, 0, cz - s + 0.6);
}

type Kerb = (side: number, u: number, out?: number) => { x: number; z: number; rot: number; nx: number; nz: number };
/** metres from the block's edge to the middle of the street */
const MID = PITCH / 2 - BLOCK / 2;

/** the walk along the river: rail, lamps and benches facing the water */
function promenade(b: Builder, bank_: number, cz: number, kerb: Kerb, side: number) {
  const edge = bank_ * (RIVER_HALF - 5.8);
  for (let u = -38; u <= 38; u += 4) if (!PIERS.some((p) => p.side === bank_ && Math.abs(p.z - (cz + u)) < 6)) b.prop('railing', edge, 0, cz + u);
  // lamps on the water side, where the ground shader puts their pools
  for (const dz of bank_ > 0 ? [20, -14] : [-20, 14]) b.prop('globe', bank_ * (RIVER_HALF - 5.4), 0, cz + dz, { rot: Math.PI / 2 });
  const water = (-bank_ * Math.PI) / 2; // facing the river
  for (let u = -32; u <= 32; u += 16) {
    b.prop('bench', bank_ * (RIVER_HALF - 1), 0, cz + u, { rot: water });
    if (b.r() < 0.55) b.spot(bank_ * (RIVER_HALF - 1), 0, cz + u + 0.4, water, 'sit');
    if (b.r() < 0.45) b.group(edge + bank_ * 1.3, cz + u + 7, 2, 'watch');
    const p = kerb(side, u + 8, 2.6);
    b.prop('planter', p.x, 0, p.z, { rot: p.rot, color: b.pick(['#3f6a34', '#556a30']) });
  }
  for (let i = 0; i < 4; i++) b.spot(bank_ * (RIVER_HALF + b.range(-3, 4)), 0, cz + b.range(-34, 34), b.r() < 0.5 ? 0 : Math.PI, 'stroll');
}

/** a paved square: trees, tables, somebody playing and people with time to spare */
function square(b: Builder, kerb: Kerb, side: number) {
  for (const u of [-24, -8, 8, 24]) for (const off of [-4.6, 4.6]) {
    const p = kerb(side, u + off * 0.4, MID + off);
    if (b.r() < 0.5) b.prop('tree', p.x, 0, p.z, { rot: b.range(0, 6), sx: 0.55, sy: 0.7, sz: 0.55, variant: (b.r() * 3) | 0, color: b.pick(['#2c5a3c', '#3f6a34', '#6a3e2c']) });
    else b.prop('planter', p.x, 0, p.z, { rot: p.rot, color: b.pick(['#3f6a34', '#556a30']) });
  }
  for (const u of [-16, 16]) for (const off of [-2, 2.4]) {
    const p = kerb(side, u + off, MID + off);
    b.prop('cafe', p.x, 0, p.z, { rot: b.range(0, 6), color: b.pick(['#8a2a34', '#1c5a6c', '#9a6820']), variant: 1 });
    for (const k of [-1, 1]) if (b.r() < 0.6) b.spot(p.x + p.nz * k * 0.75, 0, p.z - p.nx * k * 0.75, Math.atan2(-p.nz * k, p.nx * k), 'sit');
  }
  const stage = kerb(side, 0, MID - 3);
  b.spot(stage.x, 0, stage.z, stage.rot, b.r() < 0.5 ? 'guitar' : 'sax');
  for (let k = 0; k < 9; k++) {
    const p = kerb(side, (k / 9 - 0.5) * 8, MID - 3 + b.range(2.4, 4));
    b.spot(p.x, 0, p.z, Math.atan2(stage.x - p.x, stage.z - p.z), 'watch');
  }
  for (let i = 0; i < 5; i++) { const p = kerb(side, b.range(-28, 28), MID + b.range(-6, 6)); b.group(p.x, p.z, 2 + ((b.r() * 2) | 0), 'talk'); }
  for (let i = 0; i < 6; i++) { const p = kerb(side, b.range(-28, 28), MID + b.range(-5, 5)); b.spot(p.x, 0, p.z, b.range(0, 6.28), 'stroll'); }
}

/** a street closed to cars, with stalls down both sides */
function marketStreet(b: Builder, kerb: Kerb, side: number) {
  const cloths = ['#8a2a34', '#1c5a6c', '#9a6820', '#3a5a2a', '#6a3a5a'];
  for (let u = -24; u <= 24; u += 5.5) for (const off of [-4.4, 4.4]) {
    if (b.r() < 0.14) continue;
    const p = kerb(side, u, MID + off), face = p.rot + (off > 0 ? Math.PI : 0);
    b.prop('stall', p.x, 0, p.z, { rot: face, color: b.pick(cloths) });
    b.spot(p.x - Math.sin(face) * 1.5, 0, p.z - Math.cos(face) * 1.5, face, 'vendor');
    if (b.r() < 0.55) b.spot(p.x + Math.sin(face) * 1.9, 0, p.z + Math.cos(face) * 1.9, face + Math.PI, 'queue');
  }
  for (let i = 0; i < 8; i++) { const p = kerb(side, b.range(-28, 28), MID + b.range(-1.6, 1.6)); b.spot(p.x, 0, p.z, b.range(0, 6.28), 'stroll'); }
}

/** a lane fenced off with its digger, cones and crew */
function roadworks(b: Builder, kerb: Kerb, side: number) {
  // fences stand between the works and the traffic lane
  for (let u = -14; u <= 14; u += 2.2) { const p = kerb(side, u, MID - 3.65); b.prop('barrier', p.x, 0, p.z, { rot: p.rot }); }
  for (let i = 0; i < 6; i++) for (const end of [-1, 1]) { const p = kerb(side, end * (15.4 + i * 1.1), MID - 3.7 - i * 0.42); b.prop('cone', p.x, 0, p.z); }
  const dig = kerb(side, -4, MID - 5.1);
  b.prop('excavator', dig.x, 0, dig.z, { rot: dig.rot + Math.PI / 2 });
  const vapour = kerb(side, 7, MID - 5);
  b.prop('grate', vapour.x, 0.02, vapour.z, { rot: vapour.rot });
  for (const u of [3, 9.5]) { const p = kerb(side, u, MID - 5.2); b.spot(p.x, 0, p.z, b.range(0, 6.28), 'vendor'); }
}
