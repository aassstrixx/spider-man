// Top-down plots of the cooked data, to judge it against the source and the
// game's renders against it. No browser: a tiny rasteriser and PNG writer.
//
//   npx vite-node tools/map/plot.ts <datadir> <outdir>
//
// city.png (everything), midtown.png, square.png (Times Square), park.png.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';
import { decode, chunkName, Kind } from '../../src/world/city/format';
import type { P } from './geo';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('usage: plot.ts <datadir> <outdir>');
mkdirSync(out, { recursive: true });
const json = (n: string) => JSON.parse(readFileSync(join(src, n), 'utf8'));
const index = json('index.json'), park = json('park.json'), square = json('square.json');
const chunks = (index.chunks as number[][]).map(([i, j]) => {
  const b = readFileSync(join(src, chunkName(i, j)));
  return decode(i, j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
});

type RGB = [number, number, number];

class Canvas {
  px: Uint8Array;
  constructor(readonly w: number, readonly h: number, readonly x0: number, readonly z0: number, readonly scale: number, bg: RGB) {
    this.px = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) this.px.set(bg, i * 3);
  }
  private to = ([x, z]: P): P => [(x - this.x0) * this.scale, (z - this.z0) * this.scale];
  private dot(x: number, y: number, c: RGB) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px.set(c, (y * this.w + x) * 3);
  }
  fill(ring: P[], c: RGB) {
    const p = ring.map(this.to);
    const ys = p.map((q) => q[1]);
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(this.h - 1, Math.ceil(Math.max(...ys))); y++) {
      const xs: number[] = [];
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const a = p[i], b = p[j];
        if ((a[1] > y + 0.5) !== (b[1] > y + 0.5)) xs.push(a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.max(0, Math.round(xs[i])); x < Math.min(this.w, Math.round(xs[i + 1])); x++) this.dot(x, y, c);
    }
  }
  line(pts: P[], metres: number, c: RGB) {
    const r = Math.max(0.5, (metres * this.scale) / 2);
    for (let i = 1; i < pts.length; i++) {
      const a = this.to(pts[i - 1]), b = this.to(pts[i]);
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
      if (Math.max(a[0], b[0]) < -r || Math.min(a[0], b[0]) > this.w + r || Math.max(a[1], b[1]) < -r || Math.min(a[1], b[1]) > this.h + r) continue;
      const nx = (-dy / len) * r, ny = (dx / len) * r;
      const q: P[] = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
      this.fill(q.map(([x, y]) => [x / this.scale + this.x0, y / this.scale + this.z0]), c);
    }
  }
  disc(at: P, metres: number, c: RGB) {
    this.fill(Array.from({ length: 10 }, (_, i) => [at[0] + Math.cos(i * 0.628) * metres, at[1] + Math.sin(i * 0.628) * metres] as P), c);
  }
  save(name: string) {
    const rows = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) Buffer.from(this.px.buffer, y * this.w * 3, this.w * 3).copy(rows, y * (this.w * 3 + 1) + 1);
    const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (b: Buffer) => { let c = 0xffffffff; for (const v of b) c = table[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const part = (type: string, data: Buffer) => {
      const head = Buffer.alloc(8), tail = Buffer.alloc(4);
      head.writeUInt32BE(data.length, 0); head.write(type, 4);
      tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
      return Buffer.concat([head, data, tail]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4); ihdr[8] = 8; ihdr[9] = 2;
    writeFileSync(join(out, name), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', ihdr), part('IDAT', deflateSync(rows)), part('IEND', Buffer.alloc(0))]));
    console.log(name, `${this.w}x${this.h}`);
  }
}

const tall = (h: number): RGB => (h > 150 ? [250, 215, 120] : h > 60 ? [214, 170, 140] : h > 25 ? [164, 140, 150] : [118, 110, 132]);
const AREA: Record<string, RGB> = {
  water: [40, 90, 140], rock: [120, 118, 112], wood: [34, 90, 52], grass: [78, 134, 62], garden: [96, 150, 84], sand: [184, 164, 116],
  diamond: [160, 120, 80], pitch: [96, 140, 90], playground: [170, 110, 90], zoo: [96, 120, 70], basin: [70, 140, 180], building: [170, 140, 130],
  paving: [150, 144, 140], plaza: [196, 150, 120], planter: [80, 140, 70], roof: [120, 120, 130],
};

function city(name: string, x0: number, z0: number, x1: number, z1: number, scale: number, detail: 'far' | 'near') {
  const c = new Canvas(Math.round((x1 - x0) * scale), Math.round((z1 - z0) * scale), x0, z0, scale, [28, 60, 100]);
  for (const l of index.land) c.fill(l.ring, l.borough === 'Manhattan' ? [58, 54, 66] : [44, 42, 52]);
  for (const p of index.parks) for (const r of p.rings) c.fill(r, [52, 100, 58]);
  for (const ch of chunks) {
    for (const s of ch.streets) c.line(s.points, s.kind === Kind.Path ? 2 : s.width, s.kind === Kind.Bridge ? [230, 90, 70] : s.kind === Kind.Path ? [130, 122, 108] : [22, 22, 30]);
  }
  if (scale > 0.2) {
    for (const k of ['grass', 'wood', 'sand', 'diamond', 'pitch', 'playground', 'garden', 'paving', 'rock', 'water', 'basin', 'building']) for (const r of park.areas[k] ?? []) c.fill(r, AREA[k]);
    for (const [k, w, col] of [['drive', 7, [90, 86, 90]], ['road', 12, [40, 40, 48]], ['path', 3, [196, 186, 160]], ['mall', 8, [214, 200, 170]], ['steps', 3, [240, 220, 180]], ['bridle', 3, [150, 110, 70]], ['stream', 3, [80, 150, 200]], ['wall', 1.5, [20, 20, 20]], ['bridgedeck', 4, [240, 150, 90]]] as [string, number, RGB][]) {
      for (const l of park.lines[k] ?? []) c.line(l.p, l.w ?? w, col);
    }
  }
  for (const ch of chunks) {
    for (const b of ch.buildings) c.fill(b.ring, tall(b.h));
    if (detail === 'near') for (const t of ch.trees) c.disc([t.x, t.z], 1.6, [70, 160, 80]);
  }
  if (detail === 'near') {
    for (const k of ['plaza', 'planter'] as const) for (const r of square.areas[k] ?? []) if (scale > 1) c.fill(r, AREA[k]);
    if (scale > 1) {
      for (const [k, w, col] of [['footway', 2, [170, 160, 150]], ['crosswalk', 3, [230, 230, 220]], ['kerb', 0.4, [250, 250, 250]], ['steps', 2.5, [220, 60, 60]]] as [string, number, RGB][]) for (const l of square.lines[k] ?? []) c.line(l.p, w, col);
      for (const p of square.points.subway ?? []) c.disc(p, 2, [60, 220, 120]);
      for (const p of square.points.monument ?? []) c.disc(p, 2, [255, 220, 60]);
    }
    for (const t of park.trees) c.disc([t[0], t[1]], 2, [60, 150, 70]);
    for (const p of park.points.tree ?? []) c.disc(p, 2, [60, 150, 70]);
  }
  for (const s of index.sights) if (s.x > x0 && s.x < x1 && s.z > z0 && s.z < z1) c.disc([s.x, s.z], 5 / Math.min(1, scale * 2), [255, 60, 90]);
  c.save(name);
}

const xs = index.land.filter((l: any) => l.borough === 'Manhattan').flatMap((l: any) => l.ring.map((p: P) => p[0]));
const zs = index.land.filter((l: any) => l.borough === 'Manhattan').flatMap((l: any) => l.ring.map((p: P) => p[1]));
city('city.png', Math.min(...xs) - 600, Math.min(...zs) - 300, Math.max(...xs) + 600, Math.max(...zs) + 300, 0.07, 'far');
city('midtown.png', -500, -900, 1900, 2100, 0.45, 'near');
city('square.png', -200, -330, 200, 330, 2.4, 'near');
const px = park.outline.map((p: P) => p[0]), pz = park.outline.map((p: P) => p[1]);
city('park.png', Math.min(...px) - 60, Math.min(...pz) - 60, Math.max(...px) + 60, Math.max(...pz) + 60, 0.55, 'near');
