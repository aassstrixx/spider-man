// Times Square. The geometry is the real square's: its footprints, streets,
// pedestrian islands, stair wedge and the places of its kiosks, carts and subway
// stairs come from open map data. Every picture and name on the boards is
// invented, and the statues and the rooftop beacon are original designs.
import { BoxGeometry, ConeGeometry, CylinderGeometry, IcosahedronGeometry, SphereGeometry, TorusGeometry, type BufferGeometry } from 'three';
import { rng } from '../../core/math';
import type { Physics } from '../../physics/Physics';
import type { Prop, PropKind, Spot } from '../layout';
import { paint, type Part } from '../vehicles';
import { beaconTower } from './boards';
import { buildingAt, chunksNear, data, inRing, type P } from './data';
import { Paving } from './roadbed';
import { Sheet } from './ground';

/** the reach of the square: the bow tie from 43rd to 48th */
export const inSquare = (x: number, z: number) => Math.abs(x) < 95 && z > -360 && z < 250;

// ---------------------------------------------------------------- the ground and what stands on it

export interface Square {
  /** the paving of the pedestrian islands */
  paving: Sheet;
  /** steps, statues, kerbs, signals and the beacon */
  solid: BufferGeometry;
  props: Prop[];
  spots: Spot[];
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0) => new BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z);
const cyl = (top: number, bottom: number, h: number, x: number, y: number, z: number, sides = 10) => new CylinderGeometry(top, bottom, h, sides).translate(x, y, z);

/** a standing figure in bronze, plain and of our own making */
function figure(parts: Part[], x: number, y: number, z: number, lean: number, color: string) {
  for (const s of [-1, 1]) parts.push([cyl(0.13, 0.16, 1.0, x + s * 0.2, y + 0.5, z, 7), color]);
  parts.push([cyl(0.3, 0.42, 1.25, x, y + 1.55, z, 9), color]);
  parts.push([new SphereGeometry(0.22, 9, 7).translate(x, y + 2.42, z), color]);
  for (const s of [-1, 1]) parts.push([cyl(0.08, 0.1, 0.95, 0, 0, 0, 6).rotateZ(s * (0.22 + (s > 0 ? lean : 0))).translate(x + s * (0.42 + (s > 0 ? lean * 0.35 : 0)), y + 1.7, z), color]);
}

export function buildSquare(physics: Physics): Square {
  const r = rng(9090);
  const layer = data.square;
  const parts: Part[] = [], props: Prop[] = [], spots: Spot[] = [];
  const paving = new Sheet();
  const put = (kind: PropKind, x: number, z: number, rot: number, extra: Partial<Prop> = {}) => props.push({ kind, x, y: 0, z, rot, sx: 1, sy: 1, sz: 1, variant: 0, ...extra });
  const free = (x: number, z: number) => !buildingAt(x, z);

  // ---- the stair wedge at the north end, glowing from within
  const stair = (layer.lines.steps ?? []).find((l) => (l.w ?? 0) >= 6 && l.p.every(([x, z]) => inSquare(x, z)));
  const climb: { x: number; z: number; ux: number; uz: number; len: number; w: number } | null = stair ? (() => {
    const [a, b] = [stair.p[0], stair.p[stair.p.length - 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { x: a[0], z: a[1], ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, len, w: stair.w! };
  })() : null;
  if (climb) {
    const { x, z, ux, uz, len, w } = climb;
    const yaw = Math.atan2(ux, uz), n = 27, deep = len / n, rise = 4.9 / n;
    const at = (u: number, v: number): P => [x + ux * u - uz * v, z + uz * u + ux * v];
    for (let i = 0; i < n; i++) {
      const top = rise * (i + 1), [cx, cz] = at((i + 0.5) * deep, 0);
      parts.push([box(w, top, deep, cx, top / 2, cz, yaw), '#7e1424']);
      parts.push([box(w - 0.3, 0.05, deep * 0.86, cx, top + 0.02, cz, yaw), '#e8303a', 0.85]);
      physics.addTurned(cx, top / 2, cz, w, top, deep, yaw);
      // people rest on them, looking down the square
      if (i % 3 === 2) for (let v = -w / 2 + 0.7; v < w / 2 - 0.4; v += 0.85) {
        if (r() > 0.55) continue;
        const [px, pz] = at((i + 0.5) * deep, v);
        spots.push({ x: px, y: top, z: pz, yaw: yaw + Math.PI, act: 'sit' });
      }
    }
    // glass cheeks either side and the ticket windows at the back
    for (const s of [-1, 1]) {
      for (let i = 0; i < 9; i++) {
        const u = (i + 0.5) * (len / 9), [cx, cz] = at(u, s * (w / 2 + 0.12)), h = 4.9 * (u / len) + 1;
        parts.push([box(0.14, h, len / 9 - 0.08, cx, h / 2, cz, yaw), '#5a1020']);
      }
    }
    const [bx, bz] = at(len + 0.5, 0);
    parts.push([box(w + 0.4, 4.2, 1, bx, 2.1, bz, yaw), '#2a2440']);
    physics.addTurned(bx, 2.1, bz, w + 0.4, 4.2, 1, yaw);
    for (let v = -w / 2 + 1.1; v < w / 2; v += 1.9) {
      const [px, pz] = at(len + 1.03, v);
      parts.push([box(1.3, 1.1, 0.05, px, 1.75, pz, yaw), '#ffd9a0', 1.3]);
    }
    const [sx, sz] = at(len + 1.04, 0);
    parts.push([box(w - 1, 0.7, 0.05, sx, 3.3, sz, yaw), '#e8303a', 1.6]);

    // ---- in front of the steps: a tall stone and a chaplain of our own design
    const [mx, mz] = at(-7, 0);
    parts.push([box(2.6, 0.7, 2.2, mx, 0.35, mz, yaw), '#8a8690']);
    parts.push([box(1.3, 3.2, 0.5, mx, 2.3, mz + 0.55, yaw), '#a8a2a8']);
    parts.push([cyl(0.65, 0.65, 0.5, 0, 0, 0, 14).rotateX(Math.PI / 2).translate(mx, 3.9, mz + 0.55), '#a8a2a8']);
    figure(parts, mx, 0.7, mz - 0.25, 0, '#3c5c50');
    physics.addTurned(mx, 0.35, mz, 2.6, 0.7, 2.2, yaw);
    physics.addTurned(mx, 2.3, mz, 1.4, 3.6, 1.2, yaw);
    spots.push({ x: mx - 2.5, y: 0, z: mz - 3.5, yaw: 0.6, act: 'watch' });
  }

  // ---- the bronze further down: an original spiral of ribbons on a plinth
  const stone = (layer.points.monument ?? []).find(([x, z]) => inSquare(x, z) && climb && Math.hypot(x - climb.x, z - climb.z) > 25);
  if (stone) {
    const [x, z] = stone;
    parts.push([box(2.4, 1.4, 2.4, x, 0.7, z), '#8a8690']);
    for (let i = 0; i < 4; i++) parts.push([new TorusGeometry(0.95 - i * 0.16, 0.09, 6, 20, Math.PI * 1.5).rotateX(Math.PI / 2).rotateY(i * 1.7).rotateZ(0.2 * (i % 2 ? 1 : -1)).translate(x, 1.9 + i * 0.62, z), '#b0742c']);
    parts.push([new IcosahedronGeometry(0.34, 0).translate(x, 4.45, z), '#ffcf66', 0.6]);
    physics.addBox(x, 0.7, z, 2.4, 1.4, 2.4);
    physics.addCylinder(x, 2.9, z, 0.7, 3);
  }

  // ---- the beacon on the tower: a mast and a faceted lantern, ready to drop at midnight
  const one = beaconTower();
  if (one) {
    const s = data.index.sights.find((o) => o.id === 'onesquare')!;
    const x = inRing(s.x, s.z, one.ring) ? s.x : one.x, z = inRing(s.x, s.z, one.ring) ? s.z : one.z, H = one.h;
    parts.push([box(4, 2.4, 4, x, H + 1.2, z), '#3a3552']);
    parts.push([cyl(0.22, 0.4, 22, x, H + 13, z, 8), '#8a8a96']);
    for (const y of [7, 12, 17]) parts.push([box(2.2, 0.14, 0.14, x, H + y, z), '#8a8a96'], [box(0.14, 0.14, 2.2, x, H + y, z), '#8a8a96']);
    parts.push([new IcosahedronGeometry(2.1, 1).translate(x, H + 21.5, z), '#bfe8ff', 1.5]);
    parts.push([new TorusGeometry(2.5, 0.12, 6, 24).rotateX(Math.PI / 2).translate(x, H + 21.5, z), '#ff4f9a', 2]);
    parts.push([new ConeGeometry(0.3, 2.2, 8).translate(x, H + 25, z), '#c8c8d4']);
    physics.addBox(x, H + 1.2, z, 4, 2.4, 4);
    physics.addCylinder(x, H + 13, z, 0.45, 22);
  }

  // ---- the pedestrian islands: paving, café tables, planters and bollards
  const plazas = chunksNear(0, 0, 320).flatMap((c) => c.patches.filter((p) => p.kind === Paving.Plaza).map((p) => p.rings[0]));
  for (const ring of plazas) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (x1 < -90 || x0 > 100 || z0 > 260 || z1 < -300) continue;
    // steel posts along the kerb side, leaving ways through
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      for (let u = 1.2; u < L - 1; u += 2.1) {
        const x = ax + ((bx - ax) * u) / L, z = az + ((bz - az) * u) / L;
        if (free(x, z) && L > 5) put('bollard', x, z, 0);
      }
    }
    for (let x = x0 + 2.2; x < x1 - 1.5; x += 3.6) {
      for (let z = z0 + 3; z < z1 - 2; z += 4.4) {
        const px = x + (r() - 0.5) * 1.4, pz = z + (r() - 0.5) * 1.6;
        if (!inRing(px, pz, ring) || !free(px, pz) || !inRing(px + 1.6, pz, ring) || !inRing(px - 1.6, pz, ring)) continue;
        if (climb && Math.hypot(px - (climb.x + climb.ux * 6), pz - (climb.z + climb.uz * 6)) < 20) continue;
        const roll = r();
        if (roll < 0.14) {
          put('cafe', px, pz, r() * 6, { variant: roll < 0.05 ? 1 : 0, color: roll < 0.07 ? '#c8283c' : '#1a8a8a' });
          if (r() < 0.7) spots.push({ x: px + 0.75, y: 0, z: pz, yaw: -Math.PI / 2, act: 'sit' });
          if (r() < 0.4) spots.push({ x: px - 0.75, y: 0, z: pz, yaw: Math.PI / 2, act: 'sit' });
        } else if (roll < 0.18) put('planter', px, pz, Math.PI / 2, { color: '#3a7a44' });
        else if (roll < 0.21) spots.push({ x: px, y: 0, z: pz, yaw: r() * 6.28, act: roll < 0.2 ? 'watch' : 'talk' });
      }
    }
  }

  // ---- signals, and the furniture the survey found
  for (const [x, z] of layer.points.signal ?? []) {
    if (!inSquare(x, z)) continue;
    // at the corner of the crossing, its arm out over the road
    const px = x + 8.6, pz = z + 7.6;
    if (!free(px, pz)) continue;
    parts.push([cyl(0.11, 0.15, 6.4, px, 3.2, pz, 8), '#2a2a32'], [box(5.4, 0.14, 0.14, px - 2.6, 6.2, pz), '#2a2a32']);
    for (const [hx, hz] of [[px - 4.8, pz], [px - 2.6, pz], [px, pz - 0.3]] as P[]) {
      parts.push([box(0.42, 1.1, 0.34, hx, 5.55, hz), '#c8961c']);
      parts.push([box(0.22, 0.22, 0.04, hx, 5.9, hz - 0.19), '#ff3040', 2.4], [box(0.22, 0.22, 0.04, hx, 5.55, hz - 0.19), '#5a4408'], [box(0.22, 0.22, 0.04, hx, 5.2, hz - 0.19), '#0c3a20']);
    }
    physics.addCylinder(px, 3.2, pz, 0.15, 6.4);
  }
  const along = Math.PI / 2;
  const kinds: [string, PropKind, number][] = [['subway', 'subway', along], ['cart', 'cart', along], ['bench', 'bench', along], ['mailbox', 'mailbox', along], ['busstop', 'busstop', along], ['bikerack', 'bikerack', along], ['lamp', 'lamp', 0], ['bin', 'trash', 0]];
  for (const [from, kind, rot] of kinds) {
    for (const [x, z] of layer.points[from] ?? []) {
      if (!inSquare(x, z) || !free(x, z)) continue;
      put(kind, x, z, x < 0 ? rot : -rot, kind === 'cart' ? { color: ['#c8283c', '#e0a018', '#1a8a7a'][(r() * 3) | 0] } : {});
      if (kind === 'cart') spots.push({ x, y: 0, z: z + 1.3, yaw: Math.PI, act: 'vendor' }, { x: x - 1.6, y: 0, z, yaw: along, act: 'queue' });
      if (kind === 'bench' && r() < 0.8) spots.push({ x, y: 0, z, yaw: x < 0 ? along : -along, act: 'sit' });
    }
  }
  // lamps down both edges of the avenues through the square
  for (const x of [-9.8, 9.8]) for (let z = -330; z < 240; z += 27) if (free(x, z) && !(climb && Math.abs(z - (climb.z - 8)) < 30 && x < 0)) put('lamp', x, z, x < 0 ? along : -along);

  return { paving, solid: paint(parts), props, spots };
}
