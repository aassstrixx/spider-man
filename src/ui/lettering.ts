// "Broken Display": the game's own heavy condensed capitals, Cyrillic and Latin,
// drawn for it as strokes on a 4 × 8 grid. The strokes are turned into outlines
// and packed into a TrueType font in memory, so headings look the same on every
// system without shipping or fetching anyone else's typeface.

export const FONT_FAMILY = 'BrokenDisplay';

const CAP = 700, STROKE = 132, HALF = STROKE / 2, BEARING = 38, NORMAL = 430;
const ASCENT = 930, DESCENT = 230;

/** [width, strokes]: strokes parted by '|', points "x,y" with x 0..4 and y 0..8 (baseline to cap) */
type Glyph = [number, string];
const O = '1,0 3,0 4,1 4,7 3,8 1,8 0,7 0,1 1,0';
const E = '4,8 0,8 0,0 4,0|0,4 3,4';
const I_ = '0,8 0,0 4,8 4,0';
const R = '0,0 0,8 3,8 4,7 4,5 3,4 0,4';

const CYRILLIC: Record<string, Glyph> = {
  А: [NORMAL, '0,0 0,6 1.3,8 2.7,8 4,6 4,0|0,2.8 4,2.8'],
  Б: [NORMAL, '4,8 0,8 0,0 3,0 4,1 4,3 3,4 0,4'],
  В: [NORMAL, '0,0 0,8 3,8 4,7 4,5 3,4 0,4|3,4 4,3 4,1 3,0 0,0'],
  Г: [390, '0,0 0,8 4,8'],
  Д: [500, '0,-1.5 0,0 4,0 4,-1.5|0.5,0 1.2,2 1.2,8 3.5,8 3.5,0'],
  Е: [400, E],
  Ё: [400, `${E}|0.9,9.9 0.9,9.9|3,9.9 3,9.9`],
  Ж: [620, '0,8 2,4 0,0|4,8 2,4 4,0|2,0 2,8'],
  З: [NORMAL, '0,7 1,8 3,8 4,7 4,5 3,4 1.2,4|3,4 4,3 4,1 3,0 1,0 0,1'],
  И: [460, I_],
  Й: [460, `${I_}|1,10.4 1.5,9.8 2.5,9.8 3,10.4`],
  К: [NORMAL, '0,0 0,8|4,8 4,7.2 1.2,4 0,4|1.2,4 4,0.8 4,0'],
  Л: [470, '0,0 0.6,0 1.1,1 1.1,8 4,8 4,0'],
  М: [560, '0,0 0,8 2,4.4 4,8 4,0'],
  Н: [NORMAL, '0,0 0,8|4,0 4,8|0,4 4,4'],
  О: [NORMAL, O],
  П: [NORMAL, '0,0 0,8 4,8 4,0'],
  Р: [NORMAL, R],
  С: [410, '4,6.4 4,7 3,8 1,8 0,7 0,1 1,0 3,0 4,1 4,1.6'],
  Т: [410, '0,8 4,8|2,8 2,0'],
  У: [NORMAL, '0,8 0,5 1,4 4,4|4,8 4,1 3,0 0.6,0'],
  Ф: [580, '2,0 2,8|1,6.8 3,6.8 4,5.8 4,3.2 3,2.2 1,2.2 0,3.2 0,5.8 1,6.8'],
  Х: [NORMAL, '0,8 4,0|4,8 0,0'],
  Ц: [490, '0,8 0,0 3.3,0 3.3,8|3.3,0 4,0 4,-1.5'],
  Ч: [NORMAL, '0,8 0,5 1,4 4,4|4,8 4,0'],
  Ш: [580, '0,8 0,0 4,0 4,8|2,0 2,8'],
  Щ: [630, '0,8 0,0 3.4,0 3.4,8|1.7,0 1.7,8|3.4,0 4,0 4,-1.5'],
  Ъ: [520, '0,8 1.1,8 1.1,0 3,0 4,1 4,3 3,4 1.1,4'],
  Ы: [580, '0,8 0,0 1.7,0 2.4,0.9 2.4,3.1 1.7,4 0,4|4,0 4,8'],
  Ь: [NORMAL, '0,8 0,0 3,0 4,1 4,3 3,4 0,4'],
  Э: [410, '0,6.4 0,7 1,8 3,8 4,7 4,1 3,0 1,0 0,1 0,1.6|1.6,4 4,4'],
  Ю: [600, '0,0 0,8|0,4 1.6,4|2.6,0 3,0 4,1 4,7 3,8 2.6,8 1.6,7 1.6,1 2.6,0'],
  Я: [NORMAL, '4,0 4,8 1,8 0,7 0,5 1,4 4,4|2.2,4 0,0'],
};

const LATIN: Record<string, Glyph> = {
  A: CYRILLIC.А, B: CYRILLIC.В, C: CYRILLIC.С,
  D: [NORMAL, '0,0 0,8 2.6,8 4,6.6 4,1.4 2.6,0 0,0'],
  E: CYRILLIC.Е,
  F: [390, '4,8 0,8 0,0|0,4 3,4'],
  G: [NORMAL, '4,6.4 4,7 3,8 1,8 0,7 0,1 1,0 3,0 4,1 4,3.6 2.2,3.6'],
  H: CYRILLIC.Н,
  I: [STROKE, '0,0 0,8'],
  J: [390, '4,8 4,1 3,0 1,0 0,1 0,2'],
  K: CYRILLIC.К,
  L: [390, '0,8 0,0 4,0'],
  M: CYRILLIC.М,
  N: [460, '0,0 0,8 4,0 4,8'],
  O: CYRILLIC.О, P: CYRILLIC.Р,
  Q: [NORMAL, `${O}|2.4,2.2 4,0`],
  R: [NORMAL, `${R}|2,4 4,0`],
  S: [NORMAL, '4,6.6 4,7 3,8 1,8 0,7 0,5 1,4 3,4 4,3 4,1 3,0 1,0 0,1 0,1.4'],
  T: CYRILLIC.Т,
  U: [NORMAL, '0,8 0,1 1,0 3,0 4,1 4,8'],
  V: [NORMAL, '0,8 2,0 4,8'],
  W: [620, '0,8 1,0 2,5 3,0 4,8'],
  X: CYRILLIC.Х,
  Y: [NORMAL, '0,8 2,4 4,8|2,4 2,0'],
  Z: [410, '0,8 4,8 0,0 4,0'],
};

const OTHER: Record<string, Glyph> = {
  '0': [390, O],
  '1': [370, '0.6,6.4 2.6,8 2.6,0|0.6,0 4,0'],
  '2': [NORMAL, '0,7 1,8 3,8 4,7 4,5 0,1 0,0 4,0'],
  '3': [NORMAL, '0,8 4,8 1.6,4.6 3,4.6 4,3.6 4,1 3,0 1,0 0,1'],
  '4': [NORMAL, '3,0 3,8 0,2.4 4,2.4'],
  '5': [NORMAL, '4,8 0,8 0,4.6 3,4.6 4,3.6 4,1 3,0 1,0 0,1'],
  '6': [NORMAL, '3.6,8 1.6,8 0,6 0,1 1,0 3,0 4,1 4,3.4 3,4.4 0,4.4'],
  '7': [NORMAL, '0,8 4,8 1.4,0'],
  '8': [NORMAL, '1,4 0,5 0,7 1,8 3,8 4,7 4,5 3,4 1,4 0,3 0,1 1,0 3,0 4,1 4,3 3,4'],
  '9': [NORMAL, '4,3.6 1,3.6 0,4.6 0,7 1,8 3,8 4,7 4,2 2.4,0 0.4,0'],
  '.': [STROKE, '0,0 0,0'],
  ',': [170, '2,0.3 0,-1.4'],
  ':': [STROKE, '0,1 0,1|0,5 0,5'],
  ';': [170, '2,0.6 0,-1.1|2,5 2,5'],
  '!': [STROKE, '0,8 0,3|0,0 0,0'],
  '?': [NORMAL, '0,7 1,8 3,8 4,7 4,5.2 2,3.6 2,2.8|2,0 2,0'],
  '-': [300, '0,3.6 4,3.6'],
  '–': [400, '0,3.6 4,3.6'],
  '—': [620, '0,3.6 4,3.6'],
  '_': [430, '0,0 4,0'],
  '·': [STROKE, '0,3.6 0,3.6'],
  '•': [STROKE, '0,3.6 0,3.6'],
  '…': [560, '0,0 0,0|2,0 2,0|4,0 4,0'],
  "'": [STROKE, '0,8 0,6'],
  '’': [STROKE, '0,8 0,6'],
  '"': [330, '0,8 0,6|4,8 4,6'],
  '«': [480, '2,6 0.3,3.8 2,1.6|4,6 2.3,3.8 4,1.6'],
  '»': [480, '0,6 1.7,3.8 0,1.6|2,6 3.7,3.8 2,1.6'],
  '‹': [270, '4,6 0.4,3.8 4,1.6'],
  '›': [270, '0,6 3.6,3.8 0,1.6'],
  '(': [260, '4,8.6 0,7 0,1 4,-0.6'],
  ')': [260, '0,8.6 4,7 4,1 0,-0.6'],
  '/': [390, '0,0 4,8'],
  '+': [430, '0,4 4,4|2,1.9 2,6.1'],
  '=': [400, '0,5.2 4,5.2|0,2.4 4,2.4'],
  '×': [400, '0,1.6 4,6.4|0,6.4 4,1.6'],
  '%': [520, '0,0 4,8|0.2,7.2 0.2,6|3.8,2 3.8,0.8'],
  '№': [700, '0,0 0,8 2.2,0 2.2,8|3,8 4,8 4,5.4 3,5.4 3,8|2.9,3.2 4,3.2'],
  '←': [520, '4,4 0.3,4|1.8,6.4 0.2,4 1.8,1.6'],
  '→': [520, '0,4 3.7,4|2.2,6.4 3.8,4 2.2,1.6'],
  '↑': [460, '2,0 2,7.6|0,5.6 2,8 4,5.6'],
  '↓': [460, '2,8 2,0.4|0,2.4 2,0 4,2.4'],
};

type P = [number, number];

/** keep the part of a polygon inside a box, one side at a time */
function clip(poly: P[], x0: number, y0: number, x1: number, y1: number): P[] {
  const sides: [(p: P) => number][] = [[(p) => p[0] - x0], [(p) => x1 - p[0]], [(p) => p[1] - y0], [(p) => y1 - p[1]]];
  let out = poly;
  for (const [dist] of sides) {
    const next: P[] = [];
    out.forEach((a, i) => {
      const b = out[(i + 1) % out.length], da = dist(a), db = dist(b);
      if (da >= 0) next.push(a);
      if ((da > 0 && db < 0) || (da < 0 && db > 0)) next.push([a[0] + (b[0] - a[0]) * da / (da - db), a[1] + (b[1] - a[1]) * da / (da - db)]);
    });
    out = next;
    if (out.length < 3) return [];
  }
  return out;
}

/** the filled shapes of one glyph, in font units with y up; all wind the same way */
function outlines([width, strokes]: Glyph): P[][] {
  const out: P[][] = [];
  const add = (poly: P[]) => {
    if (poly.length < 3) return;
    let area = 0;
    poly.forEach(([x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]; area += x * v - u * y; });
    if (Math.abs(area) < 4) return;
    out.push(area > 0 ? [...poly].reverse() : poly);
  };
  for (const stroke of strokes.split('|')) {
    const grid = stroke.trim().split(' ').map((s) => s.split(',').map(Number) as P);
    const pts = grid.map(([x, y]) => [
      HALF + (x / 4) * (width - STROKE),
      HALF + (y / 8) * (CAP - STROKE),
    ] as P);
    const ys = pts.map((p) => p[1]);
    const box = [0, Math.min(0, Math.min(...ys) - HALF), width, Math.max(CAP, Math.max(...ys) + HALF)] as const;
    if (pts.length === 2 && pts[0][0] === pts[1][0] && pts[0][1] === pts[1][1]) {
      const [x, y] = pts[0];
      add([[x - HALF, y - HALF], [x + HALF, y - HALF], [x + HALF, y + HALF], [x - HALF, y + HALF]]);
      continue;
    }
    const closed = pts.length > 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1];
    const dirs = pts.slice(1).map((b, i) => {
      const a = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as P;
    });
    /** how far a loose end runs on: to be cut flat at the edge of the letter, or a square cap */
    const reach = (i: number, d: P) => {
      const [x, y] = grid[i];
      const slant = Math.abs(d[0]) > 0.05 && Math.abs(d[1]) > 0.05;
      if (!slant) return HALF;
      return x <= 0 || x >= 4 || y === 0 || y === 8 ? STROKE : 0;
    };
    dirs.forEach((d, i) => {
      const a = pts[i], b = pts[i + 1], n: P = [-d[1] * HALF, d[0] * HALF];
      const before = !closed && i === 0 ? reach(0, d) : 0, after = !closed && i === dirs.length - 1 ? reach(pts.length - 1, d) : 0;
      const s: P = [a[0] - d[0] * before, a[1] - d[1] * before], e: P = [b[0] + d[0] * after, b[1] + d[1] * after];
      add(clip([[s[0] + n[0], s[1] + n[1]], [e[0] + n[0], e[1] + n[1]], [e[0] - n[0], e[1] - n[1]], [s[0] - n[0], s[1] - n[1]]], ...box));
    });
    // fill the outer side of every bend out to a mitre
    for (let i = closed ? 0 : 1; i < dirs.length; i++) {
      const d1 = dirs[(i - 1 + dirs.length) % dirs.length], d2 = dirs[i], at = pts[i];
      const cross = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(cross) < 0.02) continue;
      const side = cross > 0 ? -1 : 1;
      const p1: P = [at[0] - d1[1] * HALF * side, at[1] + d1[0] * HALF * side];
      const p2: P = [at[0] - d2[1] * HALF * side, at[1] + d2[0] * HALF * side];
      const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / cross;
      const m: P = [p1[0] + d1[0] * t, p1[1] + d1[1] * t];
      add(clip([at, p1, Math.hypot(m[0] - at[0], m[1] - at[1]) < STROKE * 1.5 ? m : p1, p2], ...box));
    }
  }
  return out;
}

/** every character the face covers, by code point; lower case borrows the capitals */
function charset(): [number, Glyph][] {
  const map = new Map<number, Glyph>();
  for (const table of [OTHER, LATIN, CYRILLIC]) {
    for (const [ch, g] of Object.entries(table)) {
      map.set(ch.codePointAt(0)!, g);
      const low = ch.toLowerCase();
      if (low !== ch) map.set(low.codePointAt(0)!, g);
    }
  }
  const space: Glyph = [150, ''];
  map.set(32, space);
  map.set(160, space);
  return [...map].sort((a, b) => a[0] - b[0]);
}

class Bytes {
  data: number[] = [];
  u8(v: number) { this.data.push(v & 255); return this; }
  u16(v: number) { return this.u8(v >> 8).u8(v); }
  u32(v: number) { return this.u16(v >>> 16).u16(v & 0xffff); }
  zero(n: number) { while (n--) this.data.push(0); return this; }
  pad() { while (this.data.length % 4) this.data.push(0); return this; }
  get length() { return this.data.length; }
}

const sum = (d: number[]) => {
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s = (s + ((d[i] << 24) | ((d[i + 1] ?? 0) << 16) | ((d[i + 2] ?? 0) << 8) | (d[i + 3] ?? 0))) >>> 0;
  return s;
};

/** the whole face as TrueType bytes */
export function buildFont(): ArrayBuffer {
  const chars = charset();
  // glyph 0 is the box shown for anything missing
  const glyphs: { advance: number; polys: P[][] }[] = [{ advance: 500, polys: outlines([420, '0,0 0,8 4,8 4,0 0,0']) }];
  for (const [, g] of chars) {
    glyphs.push({ advance: g[1] ? g[0] + BEARING * 2 : g[0] + 70, polys: g[1] ? outlines(g).map((p) => p.map(([x, y]) => [x + BEARING, y] as P)) : [] });
  }

  const glyf = new Bytes(), loca = new Bytes(), hmtx = new Bytes();
  let maxPoints = 0, maxContours = 0, xMax = 0, yMin = 0, yMax = 0;
  for (const g of glyphs) {
    loca.u32(glyf.length);
    const points = g.polys.flat().map(([x, y]) => [Math.round(x), Math.round(y)] as P);
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const box = points.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0];
    hmtx.u16(g.advance).u16(box[0]);
    if (!points.length) continue;
    maxPoints = Math.max(maxPoints, points.length);
    maxContours = Math.max(maxContours, g.polys.length);
    xMax = Math.max(xMax, box[2]); yMin = Math.min(yMin, box[1]); yMax = Math.max(yMax, box[3]);
    glyf.u16(g.polys.length);
    for (const v of box) glyf.u16(v);
    let end = -1;
    for (const p of g.polys) glyf.u16(end += p.length);
    glyf.u16(0);
    for (let i = 0; i < points.length; i++) glyf.u8(1);
    let last = 0;
    for (const x of xs) { glyf.u16(x - last); last = x; }
    last = 0;
    for (const y of ys) { glyf.u16(y - last); last = y; }
    glyf.pad();
  }
  loca.u32(glyf.length);
  const count = glyphs.length;

  const head = new Bytes().u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(3).u16(1000).zero(16)
    .u16(0).u16(yMin).u16(xMax).u16(yMax).u16(0).u16(8).u16(2).u16(1).u16(0);
  const hhea = new Bytes().u32(0x00010000).u16(ASCENT).u16(-DESCENT).u16(0).u16(Math.max(...glyphs.map((g) => g.advance)))
    .u16(0).u16(0).u16(xMax).u16(1).u16(0).u16(0).zero(8).u16(0).u16(count);
  const maxp = new Bytes().u32(0x00010000).u16(count).u16(maxPoints).u16(maxContours).u16(0).u16(0).u16(2).zero(16);

  const first = chars[0][0], lastChar = chars[chars.length - 1][0];
  const os2 = new Bytes().u16(4).u16(450).u16(800).u16(4).u16(0)
    .u16(650).u16(600).u16(0).u16(75).u16(650).u16(600).u16(0).u16(350).u16(50).u16(300).u16(0)
    .zero(10).u32(0x00000203).u32(0).u32(0).u32(0);
  for (const c of 'BRKN') os2.u8(c.charCodeAt(0));
  os2.u16(0x40).u16(first).u16(Math.min(lastChar, 0xffff)).u16(ASCENT).u16(-DESCENT).u16(0).u16(ASCENT).u16(DESCENT)
    .u32(0x00000205).u32(0).u16(CAP).u16(CAP).u16(0).u16(32).u16(1);

  // cmap format 4: one segment for each run of neighbouring code points
  const runs: { from: number; to: number; glyph: number }[] = [];
  chars.forEach(([code], i) => {
    const run = runs[runs.length - 1];
    if (run && code === run.to + 1) run.to = code;
    else runs.push({ from: code, to: code, glyph: i + 1 });
  });
  runs.push({ from: 0xffff, to: 0xffff, glyph: 0 });
  const n = runs.length, pow = 2 ** Math.floor(Math.log2(n));
  const sub = new Bytes().u16(4).u16(16 + n * 8).u16(0).u16(n * 2).u16(pow * 2).u16(Math.log2(pow)).u16((n - pow) * 2);
  for (const r of runs) sub.u16(r.to);
  sub.u16(0);
  for (const r of runs) sub.u16(r.from);
  for (const r of runs) sub.u16(r.from === 0xffff ? 1 : r.glyph - r.from);
  for (let i = 0; i < n; i++) sub.u16(0);
  const cmap = new Bytes().u16(0).u16(1).u16(3).u16(1).u32(12);
  cmap.data.push(...sub.data);

  const names: [number, string][] = [[1, FONT_FAMILY], [2, 'Regular'], [3, `${FONT_FAMILY} 1.0`], [4, FONT_FAMILY], [5, 'Version 1.0'], [6, FONT_FAMILY]];
  const name = new Bytes().u16(0).u16(names.length).u16(6 + names.length * 12);
  let at = 0;
  for (const [id, text] of names) { name.u16(3).u16(1).u16(0x409).u16(id).u16(text.length * 2).u16(at); at += text.length * 2; }
  for (const [, text] of names) for (const c of text) name.u16(c.charCodeAt(0));

  const post = new Bytes().u32(0x00030000).u32(0).u16(-100).u16(50).zero(20);

  const tables: [string, Bytes][] = [['OS/2', os2], ['cmap', cmap], ['glyf', glyf], ['head', head], ['hhea', hhea], ['hmtx', hmtx], ['loca', loca], ['maxp', maxp], ['name', name], ['post', post]];
  const k = 2 ** Math.floor(Math.log2(tables.length));
  const file = new Bytes().u32(0x00010000).u16(tables.length).u16(k * 16).u16(Math.log2(k)).u16((tables.length - k) * 16);
  let offset = 12 + tables.length * 16, headAt = 0;
  for (const [tag, t] of tables) {
    for (const c of tag) file.u8(c.charCodeAt(0));
    file.u32(sum(t.data)).u32(offset).u32(t.length);
    if (tag === 'head') headAt = offset;
    offset += Math.ceil(t.length / 4) * 4;
  }
  for (const [, t] of tables) {
    for (const b of t.data) file.data.push(b);
    file.pad();
  }
  const adjust = (0xb1b0afba - sum(file.data)) >>> 0;
  for (let i = 0; i < 4; i++) file.data[headAt + 8 + i] = (adjust >>> (24 - i * 8)) & 255;
  return new Uint8Array(file.data).buffer;
}

/** register the face with the page; text falls back to system fonts if it fails */
export async function loadLettering(): Promise<void> {
  try {
    const face = new FontFace(FONT_FAMILY, buildFont());
    await face.load();
    document.fonts.add(face);
  } catch (e) {
    console.warn('display face unavailable', e);
  }
}

/** a line of lettering as one SVG path, y down, with its cap height at 700 units */
export function letteringPath(text: string, spacing = 0): { d: string; width: number } {
  const lookup = new Map(charset());
  let x = 0, d = '';
  for (const ch of text) {
    const g = lookup.get(ch.codePointAt(0)!);
    if (!g) continue;
    if (g[1]) {
      for (const poly of outlines(g)) d += poly.map(([px, py], i) => `${i ? 'L' : 'M'}${Math.round(px + x + BEARING)} ${Math.round(CAP - py)}`).join('') + 'Z';
      x += g[0] + BEARING * 2;
    } else x += g[0] + 70;
    x += spacing;
  }
  return { d, width: x - spacing };
}
