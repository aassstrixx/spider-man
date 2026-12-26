// Round minimap: the city drawn once from its building footprints, then rotated
// under the hero so that the camera's forward is always up.
import type { Vector3 } from 'three';
import { HALF_X, HALF_Z, RIVER_HALF, BRIDGE_Z, BRIDGE2_Z, LAND_Z, PIERS, PIER_LENGTH, PITCH, STREET, TIP, ZONES, BOUNDARY, FAR_QUAY, OUT_N } from '../world/layout';
import { promX, SQUARE_REACH } from '../world/square';

export interface MapBuilding { x: number; z: number; w: number; d: number; h: number; shape?: number }
export interface MapMark { pos: Vector3; kind: 'goal' | 'side' | 'enemy' | 'ring' | 'way'; label: string }

const SIZE = 172;
/** pixels per metre of the baked map and of the view */
const BAKE = 0.6, VIEW = 0.42;
const PAD = 480;
/** the map runs from beyond the head of the river to the far side of the strait */
const NORTH = -OUT_N + 620, SOUTH = FAR_QUAY + 760;
const COLOURS = { goal: '#ffd36a', side: '#c9a8ff', enemy: '#ff5a7a', ring: '#ffe39a', way: '#46d9ee' };

export class Minimap {
  private canvas = document.createElement('canvas');
  private map = document.createElement('canvas');
  private clock = 0;

  constructor(parent: HTMLElement) {
    this.canvas.className = 'minimap';
    const ratio = Math.min(devicePixelRatio, 2);
    this.canvas.width = this.canvas.height = SIZE * ratio;
    this.canvas.getContext('2d')?.scale(ratio, ratio);
    parent.appendChild(this.canvas);
  }

  build(buildings: MapBuilding[]) {
    this.map.width = (HALF_X + PAD) * 2 * BAKE;
    this.map.height = (NORTH + SOUTH) * BAKE;
    const c = this.map.getContext('2d');
    if (!c) return;
    const X = (x: number) => (x + HALF_X + PAD) * BAKE, Z = (z: number) => (z + NORTH) * BAKE;
    c.fillStyle = '#262640';
    c.fillRect(0, 0, this.map.width, this.map.height);
    // the dark river with its piers and two bridges
    // the city goes on past the part one can visit
    c.fillStyle = '#332f4a';
    for (let x = -HALF_X - PAD; x < HALF_X + PAD; x += PITCH) for (let z = -HALF_Z - PAD; z < LAND_Z; z += PITCH) c.fillRect(X(x + 4), Z(z + 4), (PITCH - STREET) * BAKE, (PITCH - STREET) * BAKE);
    c.fillStyle = '#122a4e';
    c.fillRect(X(-RIVER_HALF), 0, RIVER_HALF * 2 * BAKE, this.map.height);
    // the harbour, and the island's park running out into it
    c.fillRect(0, Z(LAND_Z), this.map.width, Z(FAR_QUAY) - Z(LAND_Z));
    c.fillRect(X(-470), Z(FAR_QUAY), 940 * BAKE, 500 * BAKE);
    c.fillRect(X(-330), Z(OUT_N - 340), 660 * BAKE, 300 * BAKE);
    c.fillStyle = '#24523a';
    c.beginPath();
    TIP.forEach(([x, z], i) => (i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z))));
    c.closePath();
    c.fill();
    c.fillStyle = '#8a7260';
    for (const p of PIERS) c.fillRect(X(p.side > 0 ? RIVER_HALF - 10.5 - PIER_LENGTH : -RIVER_HALF + 10.5), Z(p.z - 4.5), PIER_LENGTH * BAKE, 9 * BAKE);
    c.fillStyle = '#e8c890';
    for (const z of [BRIDGE_Z, BRIDGE2_Z]) c.fillRect(X(-RIVER_HALF - 4), Z(z - 6), (RIVER_HALF + 4) * 2 * BAKE, 12 * BAKE);
    c.fillStyle = '#5a5470';
    for (const s of [-1, 1]) {
      for (let x = RIVER_HALF; x <= HALF_X; x += PITCH) c.fillRect(X(s * x - 5), Z(-HALF_Z), 10 * BAKE, HALF_Z * 2 * BAKE);
      for (let z = -HALF_Z; z <= HALF_Z; z += PITCH) c.fillRect(X(s > 0 ? RIVER_HALF : -HALF_X), Z(z - 5), (HALF_X - RIVER_HALF) * BAKE, 10 * BAKE);
    }
    // parks
    for (const q of ZONES) {
      c.fillStyle = '#24523a';
      c.fillRect(X(q.x0 + 6), Z(q.z0 + 6), (q.x1 - q.x0 - 12) * BAKE, (q.z1 - q.z0 - 12) * BAKE);
    }
    // the diagonal avenue through Times Square
    c.strokeStyle = '#d8a860';
    c.lineWidth = 12 * BAKE;
    c.beginPath();
    c.moveTo(X(promX(-SQUARE_REACH)), Z(-SQUARE_REACH));
    c.lineTo(X(promX(SQUARE_REACH)), Z(SQUARE_REACH));
    c.stroke();
    // taller towers are drawn lighter
    for (const b of [...buildings].sort((a, z) => a.h - z.h)) {
      const k = Math.min(1, Math.max(0, (b.h - 50) / 160));
      c.fillStyle = `rgb(${Math.round(78 + 130 * k)}, ${Math.round(76 + 118 * k)}, ${Math.round(112 + 110 * k)})`;
      if (b.shape) { c.beginPath(); c.arc(X(b.x), Z(b.z), (b.w / 2) * BAKE, 0, Math.PI * 2); c.fill(); }
      else c.fillRect(X(b.x - b.w / 2), Z(b.z - b.d / 2), b.w * BAKE, b.d * BAKE);
    }
    // the line nobody crosses
    c.strokeStyle = '#ff9a5a';
    c.lineWidth = 7 * BAKE;
    c.setLineDash([18 * BAKE, 12 * BAKE]);
    c.beginPath();
    BOUNDARY.forEach(([x, z], i) => (i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z))));
    c.closePath();
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = '#fff2d0';
    c.font = `bold ${Math.round(24 * BAKE)}px sans-serif`;
    c.textAlign = 'center';
    c.fillText('Таймс-сквер', X(400), Z(-6));
  }

  draw(dt: number, at: Vector3, camYaw: number, heroYaw: number, marks: MapMark[]) {
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = 1 / 24;
    const c = this.canvas.getContext('2d');
    if (!c || !this.map.width) return;
    const mid = SIZE / 2, turn = camYaw - Math.PI;
    c.clearRect(0, 0, SIZE, SIZE);
    c.save();
    c.beginPath();
    c.arc(mid, mid, mid - 3, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#262640';
    c.fillRect(0, 0, SIZE, SIZE);
    c.translate(mid, mid);
    c.rotate(turn);
    c.scale(VIEW / BAKE, VIEW / BAKE);
    c.drawImage(this.map, -(at.x + HALF_X + PAD) * BAKE, -(at.z + NORTH) * BAKE);
    c.restore();

    const cos = Math.cos(turn), sin = Math.sin(turn);
    for (const m of marks) {
      if (m.kind === 'side' && !m.label && m.pos.distanceTo(at) > 200) continue;
      const dx = (m.pos.x - at.x) * VIEW, dz = (m.pos.z - at.z) * VIEW;
      let x = dx * cos - dz * sin, y = dx * sin + dz * cos;
      const r = Math.hypot(x, y), edge = mid - 9;
      if (r > edge) { x *= edge / r; y *= edge / r; }   // off the map: ride the rim
      c.fillStyle = COLOURS[m.kind];
      c.strokeStyle = '#1c1230';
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
    c.fillStyle = '#fff4da';
    c.strokeStyle = '#1c1230';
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
    c.fillStyle = '#ffd36a';
    c.font = '800 11px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('С', mid + sin * (mid - 11), mid - cos * (mid - 11));
  }
}
