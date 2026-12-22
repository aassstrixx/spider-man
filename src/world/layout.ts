// Procedural layout of the game's New-York-inspired city. Pure data: rendering
// and physics are built from it.
import { rng } from '../core/math';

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
export type Style = 0 | 1 | 2 | 3; // glass, brick, deco, warehouse

export interface Box {
  x: number; z: number; y0: number; w: number; h: number; d: number;
  style: Style; color: string; seed: number;
}
export interface Prop {
  kind: 'water' | 'ac' | 'vent' | 'antenna' | 'escape' | 'cornice' | 'awning' | 'billboard' | 'lamp' | 'tree' | 'signal' | 'subway' | 'container';
  x: number; y: number; z: number; rot: number; sx: number; sy: number; sz: number; variant: number;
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

const PALETTES: Record<District, string[]> = {
  brooklyn: ['#b5523b', '#c96f45', '#9c4a4a', '#d1915a', '#8e5a6b', '#a86b4c'],
  midtown: ['#3d6f9e', '#4a8fb0', '#35587f', '#6c86a8', '#2f7d8c', '#8d96ab'],
  neon: ['#5b3f8c', '#7a3f7d', '#3e3a78', '#8c4a68', '#46508f'],
  docks: ['#6d7b63', '#8a6b4f', '#5e6f78', '#94714a'],
  park: ['#b7a58a'],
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

  for (const bank of [-1, 1] as const) {
    for (let col = 0; col < COLS; col++) {
      for (let row = 0; row < ROWS; row++) {
        const c = blockCentre(bank, col, row);
        const sector = sectorFor(c.x, c.z);
        let district = districtAt(c.x, c.z);
        const isStart = bank === START_BLOCK.bank && col === START_BLOCK.col && row === START_BLOCK.row;
        if (!isStart && ((bank < 0 && col === 5 && (row === 4 || row === 5)) || (bank > 0 && col === 4 && (row === 8 || row === 9)))) district = 'park';
        const pick = () => PALETTES[district][(r() * PALETTES[district].length) | 0];
        const prop = (kind: Prop['kind'], x: number, y: number, z: number, rot = 0, sx = 1, sy = 1, sz = 1, variant = 0) =>
          sector.props.push({ kind, x, y, z, rot, sx, sy, sz, variant });

        const building = (x: number, z: number, w: number, d: number, h: number, style: Style, color: string) => {
          const s = r();
          const tiered = h > 70 && r() < 0.65;
          const h1 = tiered ? h * (0.55 + r() * 0.15) : h;
          sector.boxes.push({ x, z, y0: 0, w, h: h1, d, style, color, seed: s });
          let top = h1, tw = w, td = d;
          if (tiered) {
            tw = w * 0.72; td = d * 0.72;
            const h2 = (h - h1) * (r() < 0.5 ? 1 : 0.6);
            sector.boxes.push({ x, z, y0: h1, w: tw, h: h2, d: td, style, color, seed: s + 0.1 });
            roofs.push({ x, y: h1, z, w, d, district });
            top = h1 + h2;
            if (h2 < h - h1) {
              sector.boxes.push({ x, z, y0: top, w: tw * 0.6, h: h - top, d: td * 0.6, style, color, seed: s + 0.2 });
              tw *= 0.6; td *= 0.6; top = h;
            }
          }
          roofs.push({ x, y: top, z, w: tw, d: td, district });
          // cornice / parapet
          if (style !== 0) prop('cornice', x, top, z, 0, tw + 0.9, 0.7, td + 0.9, style);
          else prop('cornice', x, top, z, 0, tw + 0.25, 0.35, td + 0.25, style);
          // rooftop equipment
          const inside = () => ({ x: x + (r() - 0.5) * Math.max(0, tw - 6), z: z + (r() - 0.5) * Math.max(0, td - 6) });
          if (style === 1 && r() < 0.55) { const p = inside(); prop('water', p.x, top, p.z); }
          for (let i = 0, n = 1 + ((r() * 3) | 0); i < n; i++) { const p = inside(); prop('ac', p.x, top, p.z, (r() * 4 | 0) * Math.PI / 2, 1 + r(), 0.8 + r() * 0.6, 1 + r()); }
          if (r() < 0.5) { const p = inside(); prop('vent', p.x, top, p.z); }
          if (h > 85 && r() < 0.6) prop('antenna', x, top, z, 0, 1, 0.7 + r(), 1);
          // street-facing details
          const faces = [
            { nx: 0, nz: 1, len: w, ok: z + d / 2 > c.z + BLOCK / 2 - 4 },
            { nx: 0, nz: -1, len: w, ok: z - d / 2 < c.z - BLOCK / 2 + 4 },
            { nx: 1, nz: 0, len: d, ok: x + w / 2 > c.x + BLOCK / 2 - 4 },
            { nx: -1, nz: 0, len: d, ok: x - w / 2 < c.x - BLOCK / 2 + 4 },
          ].filter((f) => f.ok);
          for (const f of faces) {
            const fx = x + f.nx * (w / 2), fz = z + f.nz * (d / 2), rot = Math.atan2(f.nx, f.nz);
            if (style === 1 && h < 45 && r() < 0.6) prop('escape', fx, 0, fz, rot, 1, h1, 1);
            if (style !== 0 && r() < 0.7) prop('awning', fx, 3.6, fz, rot, f.len * (0.4 + r() * 0.4), 1, 1, (r() * 4) | 0);
            if (district === 'neon' && r() < 0.75) {
              const bw = Math.min(f.len * 0.8, 8 + r() * 10), bh = bw * (r() < 0.5 ? 0.5 : 1.4);
              prop('billboard', fx + f.nx * 0.35, Math.min(h1 - bh / 2 - 1, 9 + r() * 22), fz + f.nz * 0.35, rot, bw, bh, 1, (r() * 10) | 0);
            }
          }
          if (district !== 'neon' && h < 40 && r() < 0.035) prop('billboard', x, top + 4.6, z, (r() * 4 | 0) * Math.PI / 2, 12, 6, 1, (r() * 10) | 0);
        };

        const edge = BLOCK / 2;
        if (isStart) {
          building(c.x + 14, c.z, 30, 30, 62, 1, '#b5523b');
          building(c.x - 18, c.z - 16, 24, 26, 24, 1, '#d1915a');
          building(c.x - 18, c.z + 16, 24, 26, 30, 1, '#8e5a6b');
          start = { x: c.x + 14 + 14.2, y: 62.05, z: c.z, yaw: Math.PI / 2 };
        } else if (district === 'park') {
          for (let i = 0; i < 26; i++) prop('tree', c.x + (r() - 0.5) * (BLOCK - 6), 0, c.z + (r() - 0.5) * (BLOCK - 6), r() * 6, 1, 0.8 + r() * 0.7, 1);
        } else if (district === 'brooklyn') {
          // perimeter block of row houses with an occasional taller building
          for (const qx of [-1, 1]) for (const qz of [-1, 1]) {
            if (r() < 0.06) continue;
            const w = 22 + r() * 8, d = 22 + r() * 8;
            const tall = r() < 0.1;
            building(c.x + qx * (edge - w / 2), c.z + qz * (edge - d / 2), w, d, tall ? 40 + r() * 25 : 13 + r() * 18, tall ? 2 : 1, pick());
          }
        } else if (district === 'docks') {
          building(c.x, c.z - 16, 48 + r() * 10, 24, 11 + r() * 9, 3, pick());
          if (r() < 0.6) building(c.x - 14, c.z + 17, 26, 22, 10 + r() * 14, 3, pick());
          else for (let i = 0; i < 6; i++) prop('container', c.x + 4 + (i % 3) * 9, (i / 3 | 0) * 2.7, c.z + 14 + r() * 8, 0, 1, 1, 1, i % 4);
        } else if (district === 'neon') {
          for (const qx of [-1, 1]) {
            const h = 34 + r() * 55;
            building(c.x + qx * (edge - 14), c.z, 27 + r() * 1.5, BLOCK - r() * 8, h, r() < 0.5 ? 0 : 2, pick());
          }
        } else {
          const kind = r();
          const landmark = r() < 0.06 ? 70 : 0;
          if (kind < 0.35) building(c.x, c.z, 40 + r() * 16, 40 + r() * 16, 80 + r() * 90 + landmark, 0, pick());
          else if (kind < 0.7) {
            for (const qx of [-1, 1]) building(c.x + qx * (edge - 13), c.z, 26, BLOCK - r() * 12, 45 + r() * 85, r() < 0.6 ? 0 : 2, pick());
          } else {
            for (const qx of [-1, 1]) for (const qz of [-1, 1]) building(c.x + qx * (edge - 14), c.z + qz * (edge - 14), 27, 27, 28 + r() * 70, r() < 0.5 ? 2 : 0, pick());
          }
        }

        // street furniture along the block edges
        const s = BLOCK / 2 + 2.2;
        for (const t of [-20, 14]) {
          prop('lamp', c.x + t, 0, c.z - s, Math.PI);
          prop('lamp', c.x - t, 0, c.z + s, 0);
          prop('lamp', c.x - s, 0, c.z + t, -Math.PI / 2);
          prop('lamp', c.x + s, 0, c.z - t, Math.PI / 2);
        }
        prop('signal', c.x + s, 0, c.z + s, Math.PI / 4);
        prop('signal', c.x - s, 0, c.z - s, -Math.PI * 0.75);
        if (district === 'brooklyn') for (const t of [-8, 4, 24]) prop('tree', c.x + t, 0, c.z + s, r() * 6, 0.6, 0.6, 0.6);
        if (r() < 0.08) prop('subway', c.x - 26, 0, c.z - s + 0.6, 0);
      }
    }
  }
  return { sectors: [...sectors.values()], roofs, start };
}
