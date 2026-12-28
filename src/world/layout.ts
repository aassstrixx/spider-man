// The game's geography: what the rest of the game may ask about the city. The
// city itself is real (New York, see src/world/city/data.ts); this holds the
// line round what can be visited, the names of places and the shared types.
import { data, inRing, onLand, type P } from './city/data';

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
  | 'lantern' | 'globe' | 'excavator' | 'railing' | 'dumpster' | 'barrier' | 'cone' | 'meter' | 'alleyfloor' | 'bleachers' | 'crates' | 'barrels' | 'bunting'
  | 'newsbox' | 'booth' | 'clockpost' | 'orb' | 'signpost' | 'scaffold' | 'bags' | 'phone' | 'ivy' | 'dome' | 'mansard' | 'bush'
  | 'column' | 'owl' | 'arch' | 'pediment' | 'vine' | 'signal' | 'treepit' | 'flag'
  | 'playset' | 'swings' | 'sandbox' | 'boulder' | 'lily' | 'rowboat' | 'blanket' | 'backstop'
  | 'gazebo' | 'parkfence' | 'flowerbed' | 'picnictable' | 'goal' | 'volleynet' | 'parasol' | 'kite' | 'dog' | 'dogsit' | 'chalk'
  | 'shrub' | 'yew' | 'hedge' | 'bed' | 'bedwild' | 'ivywall' | 'planterbox' | 'vegbed' | 'reeds' | 'rock'
  | 'shop_a' | 'shop_b' | 'shop_c' | 'shop_d' | 'fruitstand' | 'flowerstand' | 'halal' | 'menuboard' | 'hatch' | 'shed' | 'bike' | 'bikedock' | 'pipes' | 'litter' | 'freight' | 'areaway' | 'binstore';
export interface Prop {
  kind: PropKind;
  x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; variant: number; color?: string;
  /** how near it must be for its full shape, where that differs from its kind's */
  swap?: number;
  /** throws no shadow of its own */
  shadeless?: boolean;
  /** park furniture that is not scattered but built into one mesh with its neighbours (parkWorks.ts) */
  works?: boolean;
}

export type District = 'brooklyn' | 'midtown' | 'neon' | 'docks' | 'park' | 'finance' | 'uptown' | 'market';

/** what somebody at a fixed spot is doing */
export type Activity = 'sit' | 'talk' | 'queue' | 'watch' | 'vendor' | 'guitar' | 'sax' | 'stroll';
export interface Spot {
  x: number; y: number; z: number; yaw: number; act: Activity;
  /** for a stroll: the far end of it, walked there and back; `run` for a jogger */
  walk?: [number, number, number]; run?: boolean;
  /** smaller than a grown person, as a child is */
  size?: number;
  /** with a dog: at heel on a walk, or racing round the one who stands */
  dog?: boolean;
}
/** a lit screen or billboard on a wall or roof */
export interface Screen {
  x: number; y: number; z: number; rot: number; w: number; h: number; kind: 'wide' | 'tall' | 'ticker' | 'gate' | 'square'; seed: number;
  /** an LED screen (the default), a printed board lit by lamps, or paint on brick */
  mode?: 'led' | 'print' | 'paint';
  /** the slice of its picture that this face shows, for pictures that turn a corner */
  crop?: [number, number];
}
export interface Zone { kind: 'park'; name: string; x0: number; x1: number; z0: number; z1: number }

export interface Roof { x: number; y: number; z: number; w: number; d: number; district: District }

export interface City {
  roofs: Roof[];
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

/**
 * The line round everything one can visit: Manhattan, both its rivers out to the
 * far banks, the Brooklyn water front by the two old bridges, and the harbour as
 * far as the island with the statue. What lies past it is only to be looked at.
 */
export const BOUNDARY: P[] = [
  [-300, -14700], [-2150, -13500], [-2250, -10000], [-2150, -6000], [-2050, -2000], [-2000, 0], [-2050, 3000], [-1950, 5000], [-1950, 6600], [-1800, 8400],
  [-1500, 9750], [300, 9800], [1950, 8900], [2150, 7400], [2900, 6500], [3300, 5600], [3550, 4200], [3450, 3000], [2900, 2200], [2600, 600],
  [2650, -1500], [3000, -3000], [3200, -4600], [3550, -5200], [3450, -6700], [2700, -7200], [2000, -7400], [1350, -8000], [950, -8800], [350, -9700],
  [-100, -10800], [-250, -12000], [-100, -13800],
];

/**
 * Where a point stands to the boundary: its distance from the line (negative
 * outside) and the direction that leads back in.
 */
export function playEdge(x: number, z: number): { d: number; nx: number; nz: number } {
  let best = Infinity, qx = 0, qz = 0, inside = false;
  for (let i = 0, j = BOUNDARY.length - 1; i < BOUNDARY.length; j = i++) {
    const [ax, az] = BOUNDARY[j], [bx, bz] = BOUNDARY[i];
    const ex = bx - ax, ez = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    const cx = ax + ex * t, cz = az + ez * t, far = (x - cx) ** 2 + (z - cz) ** 2;
    if (far < best) { best = far; qx = cx; qz = cz; }
    if ((bz > z) !== (az > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
  }
  const d = (inside ? 1 : -1) * Math.sqrt(best);
  // right on the line: head for the middle of the city
  if (Math.abs(d) < 1e-3) { const k = Math.hypot(x - 500, z) || 1; return { d, nx: (500 - x) / k, nz: -z / k }; }
  return { d, nx: (x - qx) / d, nz: (z - qz) / d };
}

/** open water at a point */
export const overWater = (x: number, z: number) => !onLand(x, z);

/** the outline of the big park, for telling who is in it */
export const inPark = (x: number, z: number) => !!data && x > -200 && x < 900 && z > -3900 && z < -700 && inRing(x, z, data.park.outline);

export const DISTRICT_NAMES: Record<District, string> = {
  brooklyn: 'Бруклин · Дамбо', midtown: 'Манхэттен · Мидтаун', neon: 'Манхэттен · Таймс-сквер', docks: 'Манхэттен · Набережная',
  park: 'Центральный парк', finance: 'Манхэттен · Финансовый квартал', uptown: 'Манхэттен · Верхний город', market: 'Рынок',
};

export function districtAt(x: number, z: number): District {
  if (inPark(x, z)) return 'park';
  if (Math.abs(x) < 260 && z > -420 && z < 300) return 'neon';
  if (x > 2150 && z > 4200) return 'brooklyn';
  if (z > 4300) return 'finance';
  if (z < -900) return 'uptown';
  return x < -700 ? 'docks' : 'midtown';
}

/** what to call the place one is in */
export function placeName(x: number, z: number): string {
  if (overWater(x, z)) {
    if (z > 6900) return 'Нью-Йоркская гавань';
    if (x < 0) return 'Река Гудзон';
    return z < -6500 ? 'Река Гарлем' : 'Ист-Ривер';
  }
  const d = districtAt(x, z);
  if (d === 'park' || d === 'neon' || d === 'brooklyn') return DISTRICT_NAMES[d];
  const part = z > 5200 ? 'Финансовый квартал' : z > 4300 ? 'Сити-холл' : z > 3100 ? (x > 1400 ? 'Нижний Ист-Сайд' : 'Сохо')
    : z > 2200 ? 'Гринвич-Виллидж' : z > 1100 ? (x < 300 ? 'Челси' : 'Грамерси') : z > -900 ? (x < -350 ? 'Адская кухня' : 'Мидтаун')
    : z > -5600 ? (x < 250 ? 'Верхний Вест-Сайд' : x > 800 ? 'Верхний Ист-Сайд' : 'Верхний город')
    : z > -8400 ? 'Гарлем' : z > -11800 ? 'Вашингтон-Хайтс' : 'Инвуд';
  return `Манхэттен · ${part}`;
}
