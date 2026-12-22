// What kind of street runs where. The grid lines stay where they are, so walls
// and swinging are unchanged; what differs is the paving, the paint, who may
// drive there and what stands along it. The ground shader, the traffic, the
// walkers and the street furniture all ask here.
import { DataTexture, NearestFilter, RGBAFormat } from 'three';
import { COLS, HALF_Z, PITCH, RIVER_HALF, ROW_MAX, ROW_MIN, Z0 } from './layout';

export type Axis = 'x' | 'z';
/** in the order the ground shader numbers them */
export const KINDS = ['standard', 'avenue', 'side', 'oneway', 'pedestrian', 'market', 'cobble', 'promenade', 'works', 'boulevard'] as const;
export type StreetKind = (typeof KINDS)[number];

/** half the width of the carriageway: the rest of the 18 m is pavement */
export const ROAD_HALF: Record<StreetKind, number> = {
  standard: 6, avenue: 6.5, side: 3.7, oneway: 5.6, pedestrian: 0, market: 0, cobble: 5.6, promenade: 0, works: 6, boulevard: 5.8,
};
export const carsAllowed = (k: StreetKind) => ROAD_HALF[k] > 0;

/** the number of a line: across the river for z-running ones, down the city for x-running */
const column = (line: number) => Math.round((Math.abs(line) - RIVER_HALF) / PITCH);
const row = (line: number) => Math.round((line - Z0) / PITCH);

/** short stretches that differ from the rest of their street: [axis, line number, bank or 0, from, to] */
type Stretch = [Axis, number, number, number, number, StreetKind];
const STRETCHES: Stretch[] = [
  // the square among the billboards, and a smaller one by the banks
  ['x', 6, 1, 3, 4, 'pedestrian'], ['z', 4, 1, 5, 6, 'pedestrian'], ['z', 1, 1, -2, -1, 'pedestrian'],
  // market streets beside the open markets
  ['x', 8, -1, 4, 4, 'market'], ['x', 10, 1, 6, 6, 'market'], ['x', 1, -1, 7, 7, 'market'], ['x', -1, 1, 3, 3, 'market'], ['x', 10, -1, 2, 2, 'market'],
  // old setts by the docks
  ['x', 10, -1, 0, 1, 'cobble'], ['x', 12, -1, 0, 4, 'cobble'], ['z', 1, -1, 9, 13, 'cobble'], ['z', 2, -1, 9, 11, 'cobble'],
  // somebody is always digging somewhere
  ['z', 1, 1, 10, 10, 'works'], ['z', 5, -1, 8, 8, 'works'], ['x', 4, -1, 6, 6, 'works'], ['x', 4, 1, 5, 5, 'works'], ['z', 1, -1, 5, 5, 'works'], ['x', 8, 1, 1, 1, 'works'],
];

function base(axis: Axis, line: number): StreetKind {
  if (axis === 'z') {
    const c = column(line);
    if (c === 0) return 'promenade';
    if (c === 3 || c === 7 || c === 11 || c === 15) return 'avenue';
    if (c === 2 || c === 12) return 'oneway';
    if (c === 5 || c === 9 || c === 17) return 'side';
    return 'standard';
  }
  const k = row(line);
  if (k === 3 || k === 11) return 'standard'; // the bridge streets
  if (k === 7) return 'avenue';
  if (k === -2 || k === 14 || k === 19 || k === -6) return 'boulevard';
  if (k === 5 || k === 9) return 'oneway';
  if (k === 1 || k === 13 || k === 17) return 'side';
  return 'standard';
}

/** the kind of the street on `line` (running along `axis`) at position `t` along it */
export function streetKind(axis: Axis, line: number, t: number): StreetKind {
  const n = axis === 'z' ? column(line) : row(line);
  const side = Math.sign(axis === 'z' ? line : t);
  const seg = axis === 'z' ? row(Z0 + PITCH * Math.floor((t - Z0) / PITCH)) : Math.floor((Math.abs(t) - RIVER_HALF) / PITCH);
  for (const [a, num, bank, from, to, kind] of STRETCHES) if (a === axis && num === n && bank === side && seg >= from && seg <= to) return kind;
  return base(axis, line);
}

/** which way a one-way street runs, or 0 where traffic goes both ways */
export function oneWay(axis: Axis, line: number): -1 | 0 | 1 {
  if (base(axis, line) !== 'oneway') return 0;
  if (axis === 'z') return ((line < 0) === (column(line) === 2)) ? 1 : -1;
  return row(line) === 5 ? 1 : -1;
}

/**
 * The same as a picture for the ground shader, one texel per block: red is the
 * z-running street through it, green the x-running one, blue and alpha the way
 * each runs if one-way (1 forwards, 2 back).
 */
export function streetTexture(): DataTexture {
  const w = (COLS + 1) * 2, h = ROW_MAX - ROW_MIN + 2;
  const data = new Uint8Array(w * h * 4);
  for (let bank = 0; bank < 2; bank++) for (let i = 0; i <= COLS; i++) for (let j = 0; j < h; j++) {
    const s = bank ? 1 : -1, at = (j * w + bank * (COLS + 1) + i) * 4;
    const zLine = s * (RIVER_HALF + PITCH * i), zMid = -HALF_Z + PITCH * (j + 0.5);
    const xLine = -HALF_Z + PITCH * j, xMid = s * (RIVER_HALF + PITCH * (i + 0.5));
    data[at] = KINDS.indexOf(streetKind('z', zLine, zMid));
    data[at + 1] = KINDS.indexOf(streetKind('x', xLine, xMid));
    const way = (v: number) => (v > 0 ? 1 : v < 0 ? 2 : 0);
    data[at + 2] = way(oneWay('z', zLine));
    data[at + 3] = way(oneWay('x', xLine));
  }
  const tex = new DataTexture(data, w, h, RGBAFormat);
  tex.minFilter = tex.magFilter = NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
