// The crossing where the city's lights are: a long bow-tie made by one slanting
// promenade cutting across the avenue. Screen-hung towers step along both sides of
// it, a slim tower closes the south end, red steps close the north, and the
// triangles between are full of tables, carts and people. All of it, and every
// advert on it, is made for this game.
import { Builder, OCTAGON, ROUND, type Lot, type Side } from './architecture';

/** the promenade: x of its centre line at a given z, half its width, and how far it runs each way */
export const SLANT = 0.25, PROM_HALF = 8, SQUARE_REACH = 151;
export const promX = (z: number) => 400 + z * SLANT;
/** the avenue it crosses, and half the width between the building fronts there */
export const AVE_X = 400, AVE_HALF = 9;
/** the blocks given over to the square: columns and rows on the Manhattan bank */
export const SQUARE_COLS = [3, 4], SQUARE_ROWS = [4, 5, 6, 7];
/** where the story starts: the lip of a high roof at the north end, looking south down the square */
export const SQUARE_START = { x: 386.6, y: 97.1, z: -172.3, yaw: 0 };
const STEPS = { x: 383, z: -128 };

const ALL: Side[] = [{ nx: 0, nz: 1 }, { nx: 0, nz: -1 }, { nx: 1, nz: 0 }, { nx: -1, nz: 0 }];

/** screens stacked up one wall, from over the shops to as high as `high` */
function screenWall(b: Builder, lot: Lot, side: Side, from: number, high: number) {
  const len = b.wallLength(lot, side);
  let y = from;
  while (y < high) {
    const k = b.r();
    if (k < 0.3 && len > 13) {
      // a pair of upright banners side by side
      const sw = len * b.range(0.38, 0.46), sh = sw * 2;
      if (y + sh > high + 6) break;
      for (const u of [-0.25, 0.25]) b.screen(lot, side, u * len, y + sh / 2, sw, sh, 'tall');
      y += sh + b.range(0.5, 1.6);
    } else {
      const sw = len * (k < 0.8 ? b.range(0.86, 0.96) : b.range(0.55, 0.7)), sh = sw / 2;
      if (y + sh > high + 6) break;
      b.screen(lot, side, b.range(-0.5, 0.5) * Math.max(0, len - sw - 0.6), y + sh / 2, sw, sh, 'wide');
      y += sh + b.range(0.5, 1.6);
    }
    if (b.r() < 0.22 && y < high - 4) { b.screen(lot, side, 0, y + 0.8, len * 0.96, 1.5, 'ticker'); y += 2.4; }
  }
}

/** one front on the square: shops and a canopy below, screens up the walls, a crown on top */
function frontTower(b: Builder, x: number, z: number, w: number, d: number, h: number, face: 1 | -1) {
  const lot: Lot = { x, z, w, d, sides: ALL };
  const front: Side = { nx: face, nz: 0 };
  const glass = b.pick(b.walls.glass), trim = b.pick(b.walls.trim);
  const form = b.r();
  const top = form < 0.55 ? h * b.range(0.74, 0.86) : h;
  b.box(x, z, 0, w, top, d, b.pick([0, 9, 14, 6]), glass);
  b.cornice(x, 5.2, z, w, d, trim, 0.6, 0.55);
  b.cornice(x, top, z, w, d, trim, 0.9, 0.6);
  b.shopfront({ ...lot, sides: ALL.filter((s) => s.nx !== -face) }, 0.95);
  b.onWall('marquee', lot, front, 0, 3.6, { sx: Math.min(14, d - 6) }, 0.05);
  screenWall(b, lot, front, 7.6, Math.min(top - 8, 74));
  for (const s of ALL) if (s.nz) screenWall(b, lot, s, 9, Math.min(top - 10, b.range(30, 56)));
  if (form < 0.3) {
    // set back twice, with lit bands at each step
    const w2 = w * 0.74, d2 = d * 0.74, mid = top + (h - top) * 0.6;
    b.box(x, z, top, w2, mid - top, d2, 4, b.pick(b.walls.deco), 0, true);
    b.cornice(x, mid, z, w2, d2, trim, 0.9, 0.5);
    b.box(x, z, mid, w2 * 0.62, h - mid, d2 * 0.62, 4, b.pick(b.walls.deco), 0, true);
    b.cornice(x, h, z, w2 * 0.62, d2 * 0.62, trim, 0.7, 0.4);
    b.prop('antenna', x, h, z, { sy: b.range(0.8, 1.4) });
    b.roof(x + w2 * 0.2, h, z, w2 * 0.2, d2 * 0.4);
  } else if (form < 0.55) {
    // a round or eight-sided drum on the shoulders
    const s = Math.min(w, d) * 0.82, shape = b.r() < 0.5 ? ROUND : OCTAGON;
    b.box(x, z, top, s, h - top, s, b.pick([0, 9, 14]), glass, shape);
    b.prop('band', x, h, z, { sx: s * 1.04, sy: 1.6, sz: s * 1.04, color: trim });
    if (b.r() < 0.5) b.prop('spire', x, h, z, { sx: s * 0.45, sy: h * 0.14, sz: s * 0.45, color: '#8a949c' });
    else b.prop('antenna', x, h, z, { sy: b.range(0.8, 1.5) });
    b.roof(x + s * 0.25, h, z, s * 0.2, s * 0.3);
  } else if (form < 0.8) {
    // a billboard held up over the roof
    b.roof(x, top, z, w, d);
    b.rooftop(x, top, z, w, d, { water: 0.3 });
    const rot = Math.atan2(face, 0);
    b.screens.push({ x: x + face * (w / 2 - 1), y: top + 6.2, z, rot, w: Math.min(d - 3, 18), h: Math.min(d - 3, 18) / 2, kind: 'wide', seed: b.r() });
    for (const k of [-5, 5]) b.prop('pier', x + face * (w / 2 - 2), top, z + k, { sx: 0.4, sy: 3, sz: 0.4, color: '#2a2a32' });
  } else {
    b.prop('wedge', x, top, z, { rot: Math.PI / 2, sx: Math.min(w, d), sy: Math.min(w, d) * b.range(0.4, 0.8), sz: Math.min(w, d), color: glass });
  }
}

/** the slim tower closing the south end, hung with screens from street to roof, a lit ball on its mast */
function southTower(b: Builder) {
  const x = 416, z = 142, w = 13, d = 17, h = 108;
  const lot: Lot = { x, z, w, d, sides: ALL };
  b.box(x, z, 0, w, h, d, 3, '#c8bca4');
  for (const y of [5.4, 82, h]) b.cornice(x, y, z, w, d, '#8a7a5a', 0.9, 0.7);
  b.box(x, z, h, w * 0.62, 7, d * 0.62, 4, '#c8bca4', 0, true);
  b.cornice(x, h + 7, z, w * 0.62, d * 0.62, '#8a7a5a', 0.7, 0.4);
  b.shopfront(lot, 0.9);
  const north: Side = { nx: 0, nz: -1 };
  // the north face is one column of screens after another
  let y = 6.6;
  for (const [hh, kind] of [[1.6, 'ticker'], [6.5, 'wide'], [6.5, 'wide'], [13, 'tall'], [1.6, 'ticker'], [6.5, 'wide'], [13, 'tall'], [6.5, 'wide'], [1.6, 'ticker'], [13, 'tall'], [6.5, 'wide']] as const) {
    if (kind === 'ticker') b.screen(lot, north, 0, y + hh / 2, w + 0.6, hh, 'ticker');
    else if (kind === 'wide') b.screen(lot, north, 0, y + hh / 2, w - 0.4, hh, 'wide');
    else b.screen(lot, north, 0, y + hh / 2, hh / 2, hh, 'tall');
    y += hh + 0.6;
  }
  for (const s of ALL) if (s.nx) { screenWall(b, lot, s, 8, 52); b.screen(lot, s, 0, 6.8, d * 0.96, 1.5, 'ticker'); }
  b.prop('pier', x, h + 7, z, { sx: 0.5, sy: 17, sz: 0.5, color: '#9aa0ac' });
  b.prop('orb', x, h + 21, z);
  b.roof(x - w * 0.2, h + 7, z, w * 0.2, d * 0.3);
}

/** the north triangle: the red steps, the ticket booth behind them */
function redSteps(b: Builder) {
  const { x, z } = STEPS;
  b.prop('bleachers', x, 0, z, { rot: 0 });
  b.prop('booth', x, 0, z - 8, {});
  // people sitting on the lower rows, the top one left free
  for (let row = 0; row < 5; row++) for (let u = -4.2; u <= 4.3; u += 1.4) if (b.r() < 0.4) b.spot(x + u, 0.4 + row * 0.4, z + 1.9 - row * 0.75, 0, 'sit');
  for (let i = 0; i < 6; i++) b.spot(x - 3 + i * 0.75, 0, z - 10.4, 0, 'queue');
  b.prop('clockpost', x - 5.5, 0, z + 6);
}

/** everything that stands about on the paving of the square */
function promenade(b: Builder) {
  const edge = (z: number, side: 1 | -1, inset: number) => promX(z) + side * (PROM_HALF - inset);
  const clear = (z: number) => Math.abs(((z + 480) % 80 + 80) % 80 - 40) < 29;   // off the cross streets
  for (let z = -148; z <= 148; z += 3.4) {
    if (!clear(z)) continue;
    // bollards and planters mark the edges
    for (const side of [-1, 1] as const) {
      const x = edge(z, side, -0.4);
      if (Math.abs(x - AVE_X) < AVE_HALF) continue;
      if (b.r() < 0.6) b.prop('bollard', x, 0, z);
      else if (b.r() < 0.35) b.prop('planter', x, 0, z, { rot: Math.PI / 2 + Math.atan(SLANT), color: b.pick(['#2f7a4a', '#3f8a34', '#6a8a30']) });
    }
  }
  for (let z = -143; z <= 126; z += 11) {
    if (!clear(z)) continue;
    const x = promX(z) + b.range(-4.5, 4.5), k = b.r();
    if (Math.abs(x - AVE_X) < AVE_HALF + 1) continue;
    if (k < 0.34) {
      const colour = b.pick(['#c8303c', '#1c7a8a', '#e8a020', '#3a5ab0']);
      for (const [du, dz] of [[-1.7, 0], [1.4, 1.6], [0.2, -2.2]]) {
        b.prop('cafe', x + du, 0, z + dz, { rot: b.range(0, 6), variant: 1, color: colour });
        if (b.r() < 0.7) b.spot(x + du + 0.66, 0, z + dz, -Math.PI / 2, 'sit');
        if (b.r() < 0.5) b.spot(x + du - 0.66, 0, z + dz, Math.PI / 2, 'sit');
      }
    } else if (k < 0.5) {
      b.prop('cart', x, 0, z, { rot: Math.PI / 2, color: b.pick(['#c8303c', '#e8a020', '#1c7a8a']) });
      b.spot(x, 0, z - 1.3, 0, 'vendor');
      for (let i = 0; i < 3; i++) b.spot(x + 0.9 * i, 0, z + 1.4, Math.PI, 'queue');
    } else if (k < 0.62) {
      b.prop('kiosk', x, 0, z, { rot: Math.PI / 2 });
    } else if (k < 0.74) {
      // a busker and the ring of people watching
      b.spot(x, 0, z, 0, b.r() < 0.5 ? 'guitar' : 'sax');
      for (let i = -4; i <= 4; i++) b.spot(x + Math.sin(i * 0.3) * 4, 0, z + Math.cos(i * 0.3) * 4, i * 0.3 + Math.PI, 'watch');
    } else {
      b.prop('bench', x, 0, z, { rot: Math.PI / 2 });
      for (const u of [-0.55, 0.5]) b.spot(x, 0, z + u, Math.PI / 2, 'sit');
      b.prop('tree', x + 2.2, 0, z + 1, { sx: 0.8, sy: 0.9, sz: 0.8, color: '#3f8a44', variant: 1 });
    }
  }
  // street furniture at the corners and the crowd itself
  for (let z = -147; z <= 147; z += 6) {
    if (!clear(z)) continue;
    for (let i = 0; i < 3; i++) {
      const x = promX(z) + b.range(-7, 7), dz = b.range(-2.6, 2.6);
      if (Math.abs(x - AVE_X) < AVE_HALF - 1.4 || (Math.abs(x - STEPS.x) < 7 && Math.abs(z + dz - STEPS.z) < 12)) continue;
      if (b.r() < 0.4) b.group(x, z + dz, 2 + ((b.r() * 3) | 0), 'talk');
      else b.spot(x, 0, z + dz, b.r() < 0.5 ? 0 : Math.PI, b.r() < 0.7 ? 'stroll' : 'watch');
    }
  }
  // newspaper boxes, rubbish and subway stairs along the avenue kerbs; cabs waiting there
  for (let z = -146; z <= 146; z += 7.4) {
    if (!clear(z)) continue;
    for (const side of [-1, 1] as const) {
      const x = AVE_X + side * (AVE_HALF - 1), k = b.r();
      if (k < 0.3) b.prop('newsbox', x, 0, z, { rot: -side * Math.PI / 2, color: b.pick(['#c8303c', '#1c5ac8', '#e8a020', '#1c8a4a']) });
      else if (k < 0.45) b.prop('trash', x, 0, z, { rot: b.range(0, 6) });
      else if (k < 0.53) b.prop('hydrant', x, 0, z, { color: '#c8303c' });
      if (b.r() < 0.4) b.prop('car', AVE_X + side * 5.3, 0, z, { rot: side > 0 ? Math.PI : 0, color: '#e8b010' });
    }
  }
  for (const [x, z, rot] of [[391.2, -92, -Math.PI / 2], [408.8, 66, Math.PI / 2], [408.8, -20, Math.PI / 2]]) b.prop('subway', x, 0, z, { rot });
}

/** one of the eight blocks of the square */
export function squareBlock(b: Builder, cx: number, cz: number) {
  b.district = 'neon';
  const west = cx < AVE_X;
  const inner = west ? cx + 31 : cx - 31;   // the avenue front
  for (const k of [-1, 1]) {
    const z = cz + k * 15.6, d = 29.6, z0 = z - d / 2, z1 = z + d / 2;
    // how far the fronts reach before the promenade takes over
    let near = inner;
    if (Math.abs(z) < SQUARE_REACH) near = west ? Math.min(inner, promX(z0) - PROM_HALF - 1) : Math.max(inner, promX(z1) + PROM_HALF + 1);
    // the south tower stands by itself in its corner
    if (!west && cz > 100 && k > 0) near = Math.max(near, 447);
    const outer = west ? cx - 31 : cx + 31;
    const width = Math.abs(near - outer);
    if (width < 11) continue;
    const front = width > 38 ? width * b.range(0.5, 0.58) : width;
    const face = west ? 1 : -1;
    frontTower(b, near - face * (front / 2), z, front, d, b.range(62, 150), face);
    if (width - front > 10) {
      const w = width - front - 0.6, x = outer + face * (w / 2);
      const lot: Lot = { x, z, w, d, sides: ALL.filter((s) => s.nx !== face) };
      const h = b.range(90, 186);
      b.box(x, z, 0, w, h * 0.8, d, b.pick([3, 4, 6, 13]), b.pick(b.r() < 0.5 ? b.walls.stone : b.walls.deco));
      b.cornice(x, h * 0.8, z, w, d, b.walls.trim[0], 1, 0.6);
      b.box(x, z, h * 0.8, w * 0.66, h * 0.2, d * 0.66, 4, b.pick(b.walls.deco), 0, true);
      b.cornice(x, h, z, w * 0.66, d * 0.66, b.walls.trim[0], 0.8, 0.45);
      b.shopfront(lot, 0.8);
      b.prop('water', x, h, z);
      b.roof(x + w * 0.25, h, z, w * 0.15, d * 0.4);
    }
  }
  // done once, with the first block of the square
  if (west && cz < -100) { redSteps(b); promenade(b); southTower(b); }
}
