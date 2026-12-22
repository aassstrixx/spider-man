// Three towers of our own to steer by: the Owl Library with its colonnade and
// stone owls, the Lantern Terminus with tall arched windows under a clock, and
// the Hanging Gardens, a tower whose every setback is planted.
import { Builder, OCTAGON, SQUARE } from './architecture';

const STONE = '#d8c8a8', PALE = '#e8dcc0', DARK = '#8a7a66';

/** a flight of broad steps running out from a front that faces +z */
function steps(b: Builder, x: number, z: number, w: number) {
  for (let i = 0; i < 5; i++) b.box(x, z + i * 0.9, 0, w, 2 - i * 0.4, 0.9, 3, STONE);
}

export function owlLibrary(b: Builder, x: number, z: number) {
  const front = z + 16;
  b.box(x, z - 4, 0, 52, 20, 40, 3, STONE);
  b.cornice(x, 20, z - 4, 52, 40, PALE, 1.3, 1);
  // the portico: eight columns under a gable
  for (let i = 0; i < 8; i++) {
    b.prop('column', x - 17.5 + i * 5, 2, front + 3.4, { sx: 1.5, sy: 14.5, sz: 1.5 });
    // a core inside the shaft, so that the colonnade is solid
    b.box(x - 17.5 + i * 5, front + 3.4, 2, 0.7, 14, 0.7, 3, STONE);
  }
  b.box(x, front + 2.6, 16.5, 41, 2.4, 5.2, 3, PALE);
  b.prop('pediment', x, 18.9, front + 2.6, { sx: 41, sy: 7, sz: 5.2 });
  for (let i = -2; i <= 2; i++) b.prop('arch', x + i * 7.2, 3, front + 0.12, { sx: 3.8, sy: 9, color: '#ffd9a0' });
  steps(b, x, front + 6.4, 36);
  for (const s of [-1, 1]) {
    b.box(x + s * 22, front + 6, 0, 5, 3, 5, 3, DARK);
    b.prop('owl', x + s * 22, 3, front + 6, { sx: 3.2, sy: 3.2, sz: 3.2 });
  }
  // the stacks rise behind as a tower
  b.box(x, z - 6, 20, 30, 92, 28, 5, STONE, SQUARE, true);
  b.cornice(x, 112, z - 6, 30, 28, PALE, 1.4, 1.1);
  for (const s of [-1, 1]) for (const t of [-1, 1]) b.prop('owl', x + s * 14, 113, z - 6 + t * 13, { sx: 4, sy: 4, sz: 4, rot: t > 0 ? 0 : Math.PI });
  b.box(x, z - 6, 112, 20, 18, 18, 5, PALE, SQUARE, true);
  b.cornice(x, 130, z - 6, 20, 18, PALE, 1, 0.8);
  b.prop('pyramid', x, 130, z - 6, { sx: 20, sy: 18, sz: 18, color: '#2a7a6a' });
  b.roof(x + 18, 20, z + 6, 12, 12);
}

export function lanternTerminus(b: Builder, x: number, z: number) {
  const front = z + 18;
  b.box(x, z, 0, 56, 26, 36, 3, '#d8b890');
  b.cornice(x, 26, z, 56, 36, PALE, 1.4, 1.1);
  for (const [f, rot] of [[front + 0.12, 0], [z - 18.12, Math.PI]]) {
    for (let i = -1; i <= 1; i++) b.prop('arch', x + i * 16, 2, f, { sx: 11, sy: 20, rot, color: '#ffd080' });
  }
  for (let i = 0; i < 4; i++) {
    b.prop('column', x - 24 + i * 16, 0, front + 1.2, { sx: 2.2, sy: 25, sz: 2.2 });
    b.box(x - 24 + i * 16, front + 1.2, 0, 1.1, 24, 1.1, 3, STONE);
  }
  // the clock over the middle door
  b.box(x, front - 2, 26, 12, 8, 4, 3, PALE);
  b.prop('clock', x, 30.4, front + 0.2, { sx: 6.5, sy: 6.5 });
  b.prop('owl', x, 34, front - 2, { sx: 5, sy: 5, sz: 5 });
  // the tower of offices behind, with its lantern
  b.box(x, z - 3, 26, 34, 70, 26, 2, '#a85a3c');
  b.cornice(x, 96, z - 3, 34, 26, PALE, 1.2, 0.9);
  b.box(x, z - 3, 96, 26, 40, 20, 2, '#b86a44');
  b.cornice(x, 136, z - 3, 26, 20, PALE, 1.2, 0.9);
  b.box(x, z - 3, 136, 14, 14, 14, 4, PALE, OCTAGON, true);
  b.prop('dome', x, 150, z - 3, { sx: 15, sy: 14, sz: 15 });
  b.roof(x - 21, 26, z, 12, 30);
  b.roof(x + 21, 26, z, 12, 30);
}

export function hangingGardens(b: Builder, x: number, z: number) {
  let y = 0;
  const tiers: [number, number][] = [[50, 34], [42, 30], [34, 28], [27, 26], [19, 24]];
  const greens = ['#3a8a48', '#57a03a', '#2f7a50', '#72a032', '#c87a9a'];
  for (const [i, [w, h]] of tiers.entries()) {
    b.box(x, z, y, w, h, w, i % 2 ? 4 : 8, i % 2 ? '#8ab8b0' : '#e8dcc4', OCTAGON);
    y += h;
    b.prop('band', x, y, z, { sx: w * 1.04, sy: 0.8, sz: w * 1.04, color: PALE });
    // the planted terrace, with creepers trailing over its lip
    const inner = (tiers[i + 1]?.[0] ?? 8) / 2, ring = (w / 2 + inner) / 2;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + i, s = 2.6 + b.r() * 2.2;
      b.prop('copse', x + Math.cos(a) * ring, y + 0.2, z + Math.sin(a) * ring, { sx: s, sy: s * (0.8 + b.r() * 0.6), sz: s, color: b.pick(greens) });
    }
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, rim = w * 0.462;
      b.prop('vine', x + Math.sin(a) * rim, y - 6.6, z + Math.cos(a) * rim, { rot: a, sx: 2 + b.r() * 2, sy: 1.8 + b.r(), color: b.pick(greens) });
    }
  }
  b.roof(x, y, z, 14, 14);
  b.prop('copse', x, y, z, { sx: 5, sy: 7, sz: 5, color: greens[1] });
}
