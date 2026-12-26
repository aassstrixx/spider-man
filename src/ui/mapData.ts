// What the city map is drawn from. Everything comes out of the city's own data
// and layout functions at run time. A city that keeps its own geography (streets,
// coast, landmarks) can hand any of these fields over as `city.map`, and they
// replace what is worked out here.
import type { City, District } from '../world/layout';
import {
  BOUNDARY, BRIDGE2_Z, BRIDGE_Z, COLS, DISTRICT_NAMES, HALF_X, HALF_Z, PIERS, PIER_LENGTH, PITCH, RAIL_X, RIVER_HALF,
  ROW_MAX, ROW_MIN, STREET, TIP, Z0, blockCentre, districtAt, overWater,
} from '../world/layout';
import { streetKind, type StreetKind } from '../world/streets';
import { PROM_HALF, SQUARE_REACH, promX } from '../world/square';
import { LIBERTY } from '../world/shores';
import { COURSES } from '../missions/courses';

type Point = [number, number];
export interface MapRoad { points: Point[]; width: number; kind: 'road' | 'avenue' | 'walk'; name?: string }
export interface MapPlace { name: string; x: number; z: number; kind: 'landmark' | 'square' | 'bridge' }

export interface MapSource {
  /** the outline of where one can go; also the extent of the map */
  boundary: Point[];
  isWater(x: number, z: number): boolean;
  /** land that the water rule does not know of: points of the island, islets */
  land: Point[][];
  greens: { name: string; x0: number; x1: number; z0: number; z1: number }[];
  buildings: { x: number; z: number; w: number; d: number; h: number; shape?: number }[];
  trees: Point[];
  ponds: { x: number; z: number; r: number }[];
  roads: MapRoad[];
  bridges: { name: string; a: Point; b: Point; width: number }[];
  piers: { x: number; z: number; w: number; d: number }[];
  rail: Point[] | null;
  places: MapPlace[];
  /** names written across a whole part of town */
  areas: { name: string; x: number; z: number; big?: boolean }[];
}

const WALKS: StreetKind[] = ['pedestrian', 'market', 'promenade'];
const WIDE: StreetKind[] = ['avenue', 'boulevard'];

/** the grid's streets, block by block, so that stretches that differ show as they are */
function streets(): MapRoad[] {
  const out: MapRoad[] = [];
  const kindOf = (k: StreetKind): MapRoad['kind'] => (WALKS.includes(k) ? 'walk' : WIDE.includes(k) ? 'avenue' : 'road');
  const push = (axis: 'x' | 'z', line: number, from: number, to: number) => {
    const points: Point[] = axis === 'z' ? [[line, from], [line, to]] : [[from, line], [to, line]];
    out.push({ points, width: STREET, kind: kindOf(streetKind(axis, line, (from + to) / 2)) });
  };
  for (const side of [-1, 1]) {
    for (let col = 0; col <= COLS; col++) {
      const x = side * (RIVER_HALF + PITCH * col);
      for (let row = ROW_MIN; row <= ROW_MAX; row++) push('z', x, Z0 + PITCH * row, Z0 + PITCH * (row + 1));
    }
    for (let row = ROW_MIN; row <= ROW_MAX + 1; row++) {
      for (let col = 0; col < COLS; col++) {
        const a = side * (RIVER_HALF + PITCH * col), b = side * (RIVER_HALF + PITCH * (col + 1));
        push('x', Z0 + PITCH * row, Math.min(a, b), Math.max(a, b));
      }
    }
  }
  // the slanting promenade through the square
  out.push({ points: [[promX(-SQUARE_REACH), -SQUARE_REACH], [promX(SQUARE_REACH), SQUARE_REACH]], width: PROM_HALF * 2, kind: 'walk' });
  return out;
}

/** our own towers and sights, at the blocks the layout gives them */
function places(): MapPlace[] {
  const at = (name: string, bank: -1 | 1, col: number, row: number): MapPlace => ({ name, ...blockCentre(bank, col, row), kind: 'landmark' });
  return [
    { name: 'Площадь Фонарей', x: promX(0), z: 0, kind: 'square' },
    at('Совиная библиотека', 1, 5, 4),
    at('Фонарный вокзал', 1, 5, 6),
    at('Висячие сады', 1, 2, 8),
    at('Часовая башня', -1, 0, 2),
    at('Коронная башня', 1, 2, 5),
    at('Стройка', 1, 0, 7),
    { name: 'Статуя с факелом', x: LIBERTY.x, z: LIBERTY.z, kind: 'landmark' },
    { name: 'Северный мост', x: 0, z: BRIDGE_Z, kind: 'bridge' },
    { name: 'Южный мост', x: 0, z: BRIDGE2_Z, kind: 'bridge' },
  ];
}

/** one label for each connected stretch of each district, at its middle */
function districts(): MapSource['areas'] {
  const step = 80, nx = Math.floor((HALF_X * 2) / step), nz = Math.floor((HALF_Z * 2) / step);
  const cell = (i: number, j: number): District | null => {
    const x = -HALF_X + step * (i + 0.5), z = -HALF_Z + step * (j + 0.5);
    return overWater(x, z) ? null : districtAt(x, z);
  };
  const seen = new Set<number>(), out: MapSource['areas'] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const kind = cell(i, j);
    if (!kind || kind === 'park' || seen.has(i * nz + j)) continue;
    const queue: [number, number][] = [[i, j]], found: [number, number][] = [];
    seen.add(i * nz + j);
    while (queue.length) {
      const [a, b] = queue.pop()!;
      found.push([a, b]);
      for (const [c, d] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) {
        if (c >= 0 && d >= 0 && c < nx && d < nz && !seen.has(c * nz + d) && cell(c, d) === kind) { seen.add(c * nz + d); queue.push([c, d]); }
      }
    }
    if (found.length < 20) continue;
    const mi = found.reduce((s, p) => s + p[0], 0) / found.length, mj = found.reduce((s, p) => s + p[1], 0) / found.length;
    // the label sits on the cell of the district nearest its middle
    const [a, b] = found.reduce((best, p) => (Math.hypot(p[0] - mi, p[1] - mj) < Math.hypot(best[0] - mi, best[1] - mj) ? p : best));
    out.push({ name: DISTRICT_NAMES[kind].split('· ').pop()!, x: -HALF_X + step * (a + 0.5), z: -HALF_Z + step * (b + 0.5) });
  }
  out.push({ name: 'Бруклин', x: -HALF_X * 0.55, z: -HALF_Z - 40, big: true }, { name: 'Манхэттен', x: HALF_X * 0.55, z: -HALF_Z - 40, big: true });
  return out;
}

export function mapSource(city: City): MapSource {
  const own = (city as City & { map?: Partial<MapSource> }).map ?? {};
  const props = city.sectors.flatMap((s) => s.props);
  return {
    boundary: own.boundary ?? BOUNDARY,
    isWater: own.isWater ?? overWater,
    land: own.land ?? [TIP, Array.from({ length: 14 }, (_, i) => [LIBERTY.x + Math.cos((i / 14) * Math.PI * 2) * 55, LIBERTY.z + Math.sin((i / 14) * Math.PI * 2) * 55] as Point)],
    greens: own.greens ?? city.zones,
    buildings: own.buildings ?? city.sectors.flatMap((s) => s.boxes).filter((b) => b.y0 === 0),
    trees: own.trees ?? props.filter((p) => p.kind === 'tree' || p.kind === 'copse').map((p) => [p.x, p.z]),
    ponds: own.ponds ?? props.filter((p) => p.kind === 'pond').map((p) => ({ x: p.x, z: p.z, r: Math.max(p.sx, p.sz) / 2 })),
    roads: own.roads ?? streets(),
    bridges: own.bridges ?? [BRIDGE_Z, BRIDGE2_Z].map((z, i) => ({ name: i ? 'Южный мост' : 'Северный мост', a: [-RIVER_HALF - 6, z] as Point, b: [RIVER_HALF + 6, z] as Point, width: 14 })),
    piers: own.piers ?? PIERS.map((p) => ({ x: p.side * (RIVER_HALF - 10.5 - PIER_LENGTH / 2), z: p.z, w: PIER_LENGTH, d: 9 })),
    rail: own.rail !== undefined ? own.rail : [[RAIL_X, -HALF_Z + 30], [RAIL_X, HALF_Z - 70]],
    places: own.places ?? places(),
    areas: own.areas ?? districts(),
  };
}

export const COURSE_LINES = () => COURSES.map((c) => ({ name: c.name, points: [c.start, ...c.points].map(([x, , z]) => [x, z] as Point) }));
