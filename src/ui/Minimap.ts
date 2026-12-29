// Round minimap, drawn afresh from the city's map data round the hero and turned
// so that the camera's forward is always up. Names are written the right way up
// however the ground is turned.
import type { Vector3 } from 'three';
import type { MapSource } from './mapData';

export interface MapBuilding { x: number; z: number; w: number; d: number; h: number; shape?: number }
export interface MapMark { pos: Vector3; kind: 'goal' | 'side' | 'enemy' | 'ring' | 'way'; label: string }

const SIZE = 172;
/** pixels per metre of the view */
const VIEW = 0.42;
/** the side of the squares things are filed in, and how far the view reaches */
const CELL = 200, REACH = SIZE / VIEW / 2 + 40;
const COLOURS = { goal: '#ff2e45', side: '#b7a9ac', enemy: '#ff9aa2', ring: '#f4eeea', way: '#ffffff' };

type Point = [number, number];
interface Cell { buildings: MapBuilding[]; roads: MapSource['roads']; greens: MapSource['greens'] }

export class Minimap {
  private canvas = document.createElement('canvas');
  private source: MapSource | null = null;
  private cells = new Map<string, Cell>();
  private clock = 0;

  constructor(parent: HTMLElement) {
    this.canvas.className = 'minimap';
    const ratio = Math.min(devicePixelRatio, 2);
    this.canvas.width = this.canvas.height = SIZE * ratio;
    this.canvas.getContext('2d')?.scale(ratio, ratio);
    parent.appendChild(this.canvas);
  }

  build(source: MapSource) {
    this.source = source;
    this.cells.clear();
    const file = <K extends keyof Cell>(key: K, item: Cell[K][number], x0: number, z0: number, x1: number, z1: number) => {
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = `${i},${j}`;
        let cell = this.cells.get(k);
        if (!cell) this.cells.set(k, (cell = { buildings: [], roads: [], greens: [] }));
        (cell[key] as Cell[K][number][]).push(item);
      }
    };
    for (const b of source.buildings) file('buildings', b, b.x, b.z, b.x, b.z);
    for (const g of source.greens) file('greens', g, g.x0, g.z0, g.x1, g.z1);
    for (const r of source.roads) {
      const xs = r.points.map((p) => p[0]), zs = r.points.map((p) => p[1]);
      file('roads', r, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
    }
  }

  draw(dt: number, at: Vector3, camYaw: number, heroYaw: number, marks: MapMark[]) {
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = 1 / 15;
    const c = this.canvas.getContext('2d');
    if (!c || !this.source) return;
    const mid = SIZE / 2, turn = camYaw - Math.PI;
    c.clearRect(0, 0, SIZE, SIZE);
    c.save();
    c.beginPath();
    c.arc(mid, mid, mid - 3, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#0b1420';
    c.fillRect(0, 0, SIZE, SIZE);
    c.translate(mid, mid);
    c.rotate(turn);
    c.scale(VIEW, VIEW);
    c.translate(-at.x, -at.z);
    this.ground(c, at);
    c.restore();

    const cos = Math.cos(turn), sin = Math.sin(turn);
    for (const m of marks) {
      if (m.kind === 'side' && !m.label && m.pos.distanceTo(at) > 200) continue;
      const dx = (m.pos.x - at.x) * VIEW, dz = (m.pos.z - at.z) * VIEW;
      let x = dx * cos - dz * sin, y = dx * sin + dz * cos;
      const r = Math.hypot(x, y), edge = mid - 9;
      if (r > edge) { x *= edge / r; y *= edge / r; }   // off the map: ride the rim
      c.fillStyle = COLOURS[m.kind];
      c.strokeStyle = '#070506';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(mid + x, mid + y, m.kind === 'ring' ? 5.5 : 4, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    // the hero: a dart pointing where the body faces
    c.save();
    c.translate(mid, mid);
    c.rotate(camYaw - heroYaw);
    c.fillStyle = '#f4eeea';
    c.strokeStyle = '#070506';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, -8);
    c.lineTo(5.5, 6);
    c.lineTo(0, 3);
    c.lineTo(-5.5, 6);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
    // north (towards -z) on the rim
    c.fillStyle = '#ff2e45';
    c.font = '800 11px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('С', mid + sin * (mid - 11), mid - cos * (mid - 11));
    // names of the sights close by, upright wherever the ground has turned
    c.font = '700 9px system-ui, sans-serif';
    c.fillStyle = '#f4eeea';
    c.strokeStyle = '#070506';
    c.lineWidth = 2.5;
    for (const p of this.source?.places ?? []) {
      const dx = (p.x - at.x) * VIEW, dz = (p.z - at.z) * VIEW;
      if (Math.hypot(dx, dz) > mid - 24) continue;
      const x = mid + dx * cos - dz * sin, y = mid + dx * sin + dz * cos;
      c.strokeText(p.name, x, y);
      c.fillText(p.name, x, y);
    }
  }

  /** land, parks, streets, roofs and the line nobody crosses, in city metres */
  private ground(c: CanvasRenderingContext2D, at: Vector3) {
    const m = this.source;
    if (!m) return;
    const path = (ring: Point[]) => {
      ring.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
      c.closePath();
    };
    c.fillStyle = '#2b2528';
    c.beginPath();
    for (const ring of m.land) path(ring);
    c.fill();
    const seen = new Set<object>(), near: Cell[] = [];
    for (let i = Math.floor((at.x - REACH) / CELL); i <= Math.floor((at.x + REACH) / CELL); i++) {
      for (let j = Math.floor((at.z - REACH) / CELL); j <= Math.floor((at.z + REACH) / CELL); j++) {
        const cell = this.cells.get(`${i},${j}`);
        if (cell) near.push(cell);
      }
    }
    c.fillStyle = '#1e3a26';
    for (const cell of near) for (const g of cell.greens) {
      if (seen.has(g)) continue;
      seen.add(g);
      c.fillRect(g.x0, g.z0, g.x1 - g.x0, g.z1 - g.z0);
    }
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const cell of near) for (const r of cell.roads) {
      if (seen.has(r)) continue;
      seen.add(r);
      c.strokeStyle = r.kind === 'walk' ? '#6a5c50' : r.kind === 'avenue' ? '#8d8284' : '#645a5e';
      c.lineWidth = Math.max(3, r.width);
      c.beginPath();
      r.points.forEach(([x, z], i) => (i ? c.lineTo(x, z) : c.moveTo(x, z)));
      c.stroke();
    }
    for (const cell of near) for (const b of cell.buildings) {
      if (Math.abs(b.x - at.x) > REACH || Math.abs(b.z - at.z) > REACH) continue;
      // taller towers are drawn lighter
      const k = Math.min(1, Math.max(0, (b.h - 50) / 160));
      c.fillStyle = `rgb(${Math.round(74 + 128 * k)}, ${Math.round(65 + 122 * k)}, ${Math.round(69 + 120 * k)})`;
      c.fillRect(b.x - b.w * 0.45, b.z - b.d * 0.45, b.w * 0.9, b.d * 0.9);
    }
    c.fillStyle = '#d6ccc8';
    for (const b of m.bridges) {
      c.strokeStyle = '#d6ccc8';
      c.lineWidth = b.width;
      c.beginPath();
      c.moveTo(b.a[0], b.a[1]);
      c.lineTo(b.b[0], b.b[1]);
      c.stroke();
    }
    c.strokeStyle = '#e0142f';
    c.lineWidth = 7;
    c.setLineDash([18, 12]);
    c.beginPath();
    path(m.boundary);
    c.stroke();
    c.setLineDash([]);
  }
}
