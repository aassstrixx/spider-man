// Niko's own mark, the one on the suit: a spider put together from shards, as if
// a pane had broken in its shape. The figures are the ones the suit is built from
// (tools/hero.ts); keep the two in step. Here it is drawn as cut red glass.
import { rng } from '../core/math';

export type Flat = [number, number];

const SHARDS: { poly: Flat[]; dark?: boolean }[] = [
  // head: a chipped wedge
  { poly: [[-0.02, 0.33], [0.12, 0.22], [0.03, 0.14], [-0.1, 0.21]] },
  // fore body in two facets
  { poly: [[-0.12, 0.14], [0.02, 0.11], [-0.02, -0.08], [-0.13, 0]] },
  { poly: [[0.04, 0.11], [0.14, 0.04], [0.09, -0.06], [0.01, -0.07]], dark: true },
  // the tail: a long splinter, cracked from a shorter one beside it
  { poly: [[-0.11, -0.1], [0.015, -0.11], [-0.01, -0.33], [-0.05, -0.6], [-0.14, -0.27]] },
  { poly: [[0.045, -0.1], [0.14, -0.2], [0.035, -0.44], [0.015, -0.3]], dark: true },
];
/** each leg: the line of its joints; it tapers from the body to a point */
const LEGS: Flat[][] = [
  [[-0.06, 0.1], [-0.2, 0.25], [-0.18, 0.3], [-0.33, 0.62]],
  [[-0.1, 0.05], [-0.34, 0.14], [-0.37, 0.09], [-0.58, 0.2]],
  [[-0.11, -0.01], [-0.3, -0.08], [-0.42, -0.2], [-0.44, -0.44]],
  [[-0.08, -0.06], [-0.22, -0.22], [-0.17, -0.3], [-0.26, -0.66]],
  [[0.05, 0.1], [0.22, 0.2], [0.21, 0.29], [0.26, 0.55]],
  [[0.11, 0.05], [0.3, 0.2], [0.38, 0.17], [0.57, 0.36]],
  [[0.11, -0.01], [0.33, -0.02], [0.36, -0.08], [0.55, -0.3]],
  [[0.07, -0.05], [0.24, -0.2], [0.23, -0.34], [0.33, -0.58]],
];

function legPoly(line: Flat[], wide: number): Flat[] {
  const left: Flat[] = [], right: Flat[] = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: Flat = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
    const w = i === line.length - 1 ? 0.003 : (wide / 2) * (1 - 0.62 * (i / (line.length - 1)));
    left.push([p[0] + n[0] * w, p[1] + n[1] * w]);
    right.push([p[0] - n[0] * w, p[1] - n[1] * w]);
  });
  return [...left, ...right.reverse()];
}

/** the proportions of the large mark on the suit's back */
const TALL = 1.07, LEG = 0.062;
/** from the suit's units (y up) to the drawing's (y down) */
const flip = (poly: Flat[]): Flat[] => poly.map(([x, y]) => [x, -y * TALL]);
/** the frame the whole mark fits in */
export const BOX = { x: -0.61, y: -0.69, w: 1.22, h: 1.42 };

export interface Piece { poly: Flat[]; dark: boolean; tone: number }

/** the mark broken small: the body in splinters, each leg at its joints */
export function pieces(): Piece[] {
  const r = rng(77), out: Piece[] = [];
  for (const s of SHARDS) {
    const poly = flip(s.poly);
    const mid: Flat = [
      poly.reduce((a, p) => a + p[0], 0) / poly.length + (r() - 0.5) * 0.03,
      poly.reduce((a, p) => a + p[1], 0) / poly.length + (r() - 0.5) * 0.05,
    ];
    poly.forEach((p, i) => out.push({ poly: [mid, p, poly[(i + 1) % poly.length]], dark: !!s.dark, tone: r() }));
  }
  for (const line of LEGS) {
    const whole = flip(legPoly(line, LEG)), n = line.length;
    for (let i = 0; i < n - 1; i++) out.push({ poly: [whole[i], whole[i + 1], whole[2 * n - 2 - i], whole[2 * n - 1 - i]], dark: false, tone: r() });
  }
  return out;
}

export const points = (poly: Flat[]) => poly.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(' ');

/** light falls from the upper left: edges facing it shine, the others sink */
export function bevel(poly: Flat[]): string {
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  let lit = '', shade = '';
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    let nx = b[1] - a[1], ny = a[0] - b[0];
    if (nx * ((a[0] + b[0]) / 2 - cx) + ny * ((a[1] + b[1]) / 2 - cy) < 0) { nx = -nx; ny = -ny; }
    const d = `M${a[0].toFixed(4)} ${a[1].toFixed(4)}L${b[0].toFixed(4)} ${b[1].toFixed(4)}`;
    if (-(nx + ny) > 0) lit += d;
    else shade += d;
  });
  return `<path d="${shade}" class="em-shade"/><path d="${lit}" class="em-lit"/>`;
}

/** the glass every piece is cut from, one set of gradients for the whole page */
export function defs(): string {
  const grad = (id: string, stops: [number, string, number?][]) =>
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="-0.5" y1="-0.65" x2="0.45" y2="0.7">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
  return `<defs>${grad('em-red', [[0, '#ff5a68'], [0.28, '#e3142f'], [0.62, '#9c0a20'], [1, '#48040f']])
    }${grad('em-deep', [[0, '#a3101f'], [0.45, '#66071a'], [1, '#24020a']])
    }${grad('em-gloss', [[0, '#fff', 0], [0.3, '#fff', 0.03], [0.36, '#fff', 0.32], [0.41, '#fff', 0.02], [0.55, '#fff', 0], [0.6, '#fff', 0.14], [0.66, '#fff', 0]])
    }</defs>`;
}

/** one piece as glass: the red light behind it, the glass, its sheen and edges */
export function glass({ poly, dark, tone }: Piece): string {
  const p = points(poly);
  return `<polygon points="${p}" fill="url(#${dark ? 'em-deep' : 'em-red'})" class="em-glass"/>`
    + `<polygon points="${p}" fill="${tone > 0.5 ? '#fff' : '#000'}" opacity="${(Math.abs(tone - 0.5) * 0.3).toFixed(3)}"/>`
    + `<polygon points="${p}" fill="url(#em-gloss)"/>${bevel(poly)}`;
}

const view = `${BOX.x} ${BOX.y} ${BOX.w} ${BOX.h}`;

/** the whole mark, mended: glass with the light still showing in the breaks */
export function mark(cls = '', withDefs = false): string {
  return `<svg class="emblem ${cls}" viewBox="${view}" aria-hidden="true">${withDefs ? defs() : ''}${pieces().map(glass).join('')}</svg>`;
}

/** the mark in flat colour, for where it is very small */
export function sign(cls = ''): string {
  const shapes = [...SHARDS.map((s) => ({ poly: flip(s.poly), dark: s.dark })), ...LEGS.map((l) => ({ poly: flip(legPoly(l, LEG * 1.25)), dark: false }))];
  return `<svg class="emblem-sign ${cls}" viewBox="${view}" aria-hidden="true">${shapes.map((s) => `<polygon points="${points(s.poly)}"${s.dark ? ' class="deep"' : ''}/>`).join('')}</svg>`;
}
