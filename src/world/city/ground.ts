// The ground of the real city: the islands and banks as they are drawn on the
// map, their quay walls, the small parks and squares, and every street at its
// true place and width with its markings.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import { Surface } from '../materials';
import { data, onLand, SHORE_EXTRA, type CityChunk, type P } from './data';
import { Kind, type Street } from './format';
import { Marks, Paving } from './roadbed';

/** gathers flat triangles with what each one is */
export class Sheet {
  private position: number[] = [];
  private surf: number[] = [];
  private road: number[] = [];
  private ends: number[] = [];
  private index: number[] = [];

  vertex(x: number, y: number, z: number, surf: [number, number, number, number], road: [number, number, number, number] = [0, 0, 0, 0], ends: [number, number] = [0, 0]): number {
    this.position.push(x, y, z);
    this.surf.push(...surf);
    this.road.push(...road);
    this.ends.push(...ends);
    return this.position.length / 3 - 1;
  }
  /** a triangle wound to face the sky */
  tri(a: number, b: number, c: number) {
    const p = this.position;
    const up = (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]) - (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) > 0;
    this.index.push(a, up ? b : c, up ? c : b);
  }
  face(a: number, b: number, c: number) { this.index.push(a, b, c); }

  /** a filled outline; long edges are cut so that no triangle spans kilometres */
  fill(ring: P[], y: number | ((x: number, z: number) => number), kind: Surface, longest = 500, holes: P[][] = [], keep?: (x: number, z: number) => boolean) {
    if (ring.length < 3) return;
    const flat = [ring, ...holes].flat();
    const faces = ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), holes.map((h) => h.map(([x, z]) => new Vector2(x, z))));
    const s: [number, number, number, number] = [kind, 0, 0, 0];
    const at = typeof y === 'number' ? () => y : y;
    const emit = (a: P, b: P, c: P, depth: number) => {
      const ab = Math.hypot(a[0] - b[0], a[1] - b[1]), bc = Math.hypot(b[0] - c[0], b[1] - c[1]), ca = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const most = Math.max(ab, bc, ca);
      let split = most > longest && depth <= 9;
      // (trimmed to what `keep` allows: halved along its edge until the pieces are a few metres)
      if (keep && !split) {
        const held = [a, b, c].filter((p) => keep(p[0], p[1])).length + (keep((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3) ? 1 : 0);
        if (most > 7 && depth <= 16 && (most > 40 || (held > 0 && held < 4))) split = true;
        else if (!keep((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3)) return;
      }
      if (!split) {
        this.tri(this.vertex(a[0], at(a[0], a[1]), a[1], s), this.vertex(b[0], at(b[0], b[1]), b[1], s), this.vertex(c[0], at(c[0], c[1]), c[1], s));
        return;
      }
      const [p, q, r]: [P, P, P] = most === ab ? [a, b, c] : most === bc ? [b, c, a] : [c, a, b];
      const m: P = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      emit(p, m, r, depth + 1);
      emit(m, q, r, depth + 1);
    };
    for (const [a, b, c] of faces) emit(flat[a], flat[b], flat[c], 0);
  }

  /** a band of given width along a line, mitred at its bends */
  ribbon(points: P[], width: number, y: number | ((x: number, z: number) => number), surf: [number, number, number, number], ends: [number, number] = [0, 0], trim = 0, shift = 0) {
    const n = points.length;
    if (n < 2) return;
    let total = 0;
    for (let i = 1; i < n; i++) total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const at = typeof y === 'number' ? () => y : y;
    const half = width / 2;
    let along = 0, lastL = -1, lastR = -1;
    for (let i = 0; i < n; i++) {
      const [x, z] = points[i];
      const a = points[Math.max(0, i - 1)], b = points[Math.min(n - 1, i + 1)];
      // across: square to the line, stretched at a bend so the width holds
      // (an end has only the one neighbour, and takes its direction)
      const d0 = i ? unit(x - a[0], z - a[1]) : unit(b[0] - x, b[1] - z);
      const d1 = i < n - 1 ? unit(b[0] - x, b[1] - z) : d0;
      // (a line doubling back on itself has no bisector)
      const t = d0[0] * d1[0] + d0[1] * d1[1] < -0.99 ? d0 : unit(d0[0] + d1[0], d0[1] + d1[1]);
      const k = Math.min(1.8, 1 / Math.max(0.4, t[0] * d0[0] + t[1] * d0[1]));
      const wide = Math.max(0.2, half - trim);
      const nx = -t[1] * wide * k, nz = t[0] * wide * k;
      // (the roadway's true middle may lie a little to one side of the city's line)
      const sx = -t[1] * shift * k, sz = t[0] * shift * k;
      if (i) along += Math.hypot(x - a[0], z - a[1]);
      const l = this.vertex(x + sx - nx, at(x - nx, z - nz), z + sz - nz, surf, [along, -wide, total, half], ends);
      const r = this.vertex(x + sx + nx, at(x + nx, z + nz), z + sz + nz, surf, [along, wide, total, half], ends);
      if (i) { this.tri(lastL, lastR, r); this.tri(lastL, r, l); }
      lastL = l;
      lastR = r;
    }
  }

  get empty() { return !this.index.length; }

  geometry(): BufferGeometry {
    const g = new BufferGeometry(), n = this.position.length / 3;
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    const up = new Int8Array(n * 3);
    for (let i = 0; i < n; i++) up[i * 3 + 1] = 127;
    g.setAttribute('normal', new BufferAttribute(up, 3, true));
    g.setAttribute('aSurf', new BufferAttribute(new Float32Array(this.surf), 4));
    g.setAttribute('aRoad', new BufferAttribute(new Float32Array(this.road), 4));
    g.setAttribute('aEnds', new BufferAttribute(new Float32Array(this.ends), 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

const unit = (x: number, z: number): P => {
  const l = Math.hypot(x, z);
  return l > 1e-6 ? [x / l, z / l] : [1, 0];
};

/** the level of the water, and the foot of the quays */
export const WATER_Y = -3;

/** every bank: Manhattan, the other boroughs' water fronts and the far shore */
export const shores = (): P[][] => [...data.index.land.map((l) => l.ring), ...SHORE_EXTRA];

export function landSheet(): Sheet {
  const sheet = new Sheet();
  for (const ring of shores()) sheet.fill(ring, 0, Surface.Pavement);
  return sheet;
}

/**
 * The timber along the water's edge: piles standing out from the quays and piers
 * and a baulk to walk along on top, in patches so that only what is in view is drawn.
 */
export function pierWorks(): Sheet[] {
  const PATCH = 600, STEP = 3.6;
  const patches = new Map<string, Sheet>();
  const wood: [number, number, number, number] = [Surface.Boards, 0, 0, 0];
  for (const { ring } of data.index.land) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 2) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      let nx = -tz, nz = tx;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const one = onLand(mx + nx * 9, mz + nz * 9), other = onLand(mx - nx * 9, mz - nz * 9);
      if (one === other) continue;
      if (one) { nx = -nx; nz = -nz; }
      const key = `${Math.floor(mx / PATCH)},${Math.floor(mz / PATCH)}`;
      let sheet = patches.get(key);
      if (!sheet) patches.set(key, (sheet = new Sheet()));
      const quad = (p: number[][]) => {
        const [a, b, c, d] = p.map(([x, y, z]) => sheet!.vertex(x, y, z, wood));
        sheet!.face(a, b, c);
        sheet!.face(a, c, d);
      };
      const at = (u: number, out: number, y: number) => [ax + tx * u + nx * out, y, az + tz * u + nz * out];
      // the baulk
      quad([at(0, 0.3, -0.35), at(L, 0.3, -0.35), at(L, 0.3, 0.3), at(0, 0.3, 0.3)]);
      quad([at(0, 0.3, 0.3), at(L, 0.3, 0.3), at(L, -0.1, 0.3), at(0, -0.1, 0.3)]);
      // the piles: a face to the water and two sides
      for (let u = STEP / 2; u < L; u += STEP) {
        const y0 = WATER_Y - 0.8, y1 = 0.55;
        quad([at(u - 0.2, 0.62, y0), at(u + 0.2, 0.62, y0), at(u + 0.2, 0.62, y1), at(u - 0.2, 0.62, y1)]);
        quad([at(u - 0.27, 0.05, y0), at(u - 0.2, 0.62, y0), at(u - 0.2, 0.62, y1), at(u - 0.27, 0.05, y1)]);
        quad([at(u + 0.2, 0.62, y0), at(u + 0.27, 0.05, y0), at(u + 0.27, 0.05, y1), at(u + 0.2, 0.62, y1)]);
        quad([at(u - 0.27, 0.05, y1), at(u - 0.2, 0.62, y1), at(u + 0.2, 0.62, y1), at(u + 0.27, 0.05, y1)]);
      }
    }
  }
  return [...patches.values()];
}

/** stone walls from the street down into the water, wherever land ends */
export function quaySheet(): Sheet {
  const sheet = new Sheet();
  const s: [number, number, number, number] = [Surface.Stone, 0, 0, 0];
  for (const ring of shores()) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      // (only where there is water on one side of the edge)
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = (-(bz - az) / L) * 9, nz = ((bx - ax) / L) * 9;
      if (onLand(mx + nx, mz + nz) && onLand(mx - nx, mz - nz)) continue;
      const a = sheet.vertex(ax, 0.02, az, s), b = sheet.vertex(bx, 0.02, bz, s);
      const c = sheet.vertex(bx, WATER_Y - 0.8, bz, s), d = sheet.vertex(ax, WATER_Y - 0.8, az, s);
      sheet.face(a, b, c);
      sheet.face(a, c, d);
    }
  }
  return sheet;
}

/** the city's own small parks, gardens and paved triangles */
export function parkSheet(): Sheet {
  const sheet = new Sheet();
  for (const park of data.index.parks) {
    if (park.name === 'Central Park') continue;
    const paved = /Plaza|Playground|Courts|Institutions|Waterfront/.test(park.kind);
    // (some park outlines take in their water: the grass stops at the shore)
    for (const ring of park.rings) sheet.fill(ring, 0, paved ? Surface.Plaza : Surface.Lawn, 200, [], onLand);
  }
  return sheet;
}

// ---------------------------------------------------------------- streets

/** the surveyed roadway, its medians and the closed plazas of one chunk */
export function surveySheets(chunk: CityChunk, asphalt: Sheet, medians: Sheet, plazas: Sheet) {
  for (const patch of chunk.patches) {
    const [outer, ...holes] = patch.rings;
    if (patch.kind === Paving.Road) asphalt.fill(outer, 0, Surface.Asphalt, 600, holes);
    else if (patch.kind === Paving.Median) medians.fill(outer, 0.14, Surface.Pavement, 600, holes);
    else plazas.fill(outer, 0.012, Surface.Plaza, 600, holes);
  }
}

/** what meets at each junction, to know where to leave the paint off */
let junctions: Map<number, [number, number, number][]> | null = null;
const node = (p: P) => (Math.round(p[0] / 1.5) + 20000) * 40000 + Math.round(p[1] / 1.5) + 20000;

const driveable = (s: Street) => s.kind === Kind.Street || s.kind === Kind.Highway || s.kind === Kind.Bridge || s.kind === Kind.Ramp;

function buildJunctions() {
  junctions = new Map();
  for (const chunk of data.chunks) {
    for (const s of chunk.streets) {
      if (!driveable(s) || s.points.length < 2) continue;
      const ends: [P, P][] = [[s.points[0], s.points[1]], [s.points[s.points.length - 1], s.points[s.points.length - 2]]];
      for (const [p, q] of ends) {
        const [dx, dz] = unit(q[0] - p[0], q[1] - p[1]);
        const k = node(p);
        (junctions.get(k) ?? junctions.set(k, []).get(k)!).push([dx, dz, s.width]);
      }
    }
  }
}

/** how far into each end of a street the crossing one reaches */
export function crossing(s: Street): [number, number] {
  if (!junctions) buildJunctions();
  const n = s.points.length;
  return ([[s.points[0], s.points[1]], [s.points[n - 1], s.points[n - 2]]] as [P, P][]).map(([p, q]) => {
    const [dx, dz] = unit(q[0] - p[0], q[1] - p[1]);
    let most = 0;
    for (const [ex, ez, w] of junctions!.get(node(p)) ?? []) if (Math.abs(dx * ez - dz * ex) > 0.45) most = Math.max(most, w / 2);
    return most;
  }) as [number, number];
}

/** one ribbon of street or path as it is to be drawn */
export interface Drawn {
  street: Street;
  kind: 'road' | 'highway' | 'path';
  points: P[];
  width: number;
  /** how far the ribbon's middle lies to the right of the line */
  shift: number;
  /** painted over roadway the survey has already given */
  surveyed: boolean;
  surface: Surface;
}

/** what of a chunk's streets and paths is laid on the ground */
export function drawnStreets(chunk: CityChunk, skip: (x: number, z: number) => boolean = () => false): Drawn[] {
  const out: Drawn[] = [];
  for (const s of chunk.streets) {
    if (s.points.length < 2) continue;
    const mid = s.points[s.points.length >> 1];
    if (skip(mid[0], mid[1])) continue;
    if (driveable(s)) {
      // crossings of the water are built as bridges
      if (s.kind === Kind.Bridge && !s.points.every((p) => onLand(p[0], p[1]))) continue;
      const highway = s.kind === Kind.Highway || s.kind === Kind.Ramp;
      const marks = s.marks ?? 0;
      // (a plaza closed to traffic has no lanes to paint)
      if (marks & Marks.Closed) continue;
      // over surveyed roadway only the inner part is drawn, for its paint
      const surveyed = !highway && (marks & Marks.Surveyed) !== 0;
      out.push({ street: s, kind: highway ? 'highway' : 'road', points: s.points, width: s.width - (surveyed ? 0.9 : 0), shift: s.shift ?? 0, surveyed, surface: highway ? Surface.Highway : Surface.Road });
    } else {
      const surface = s.kind === Kind.Boardwalk ? Surface.Boards : s.kind === Kind.Alley || s.kind === Kind.Driveway ? Surface.Highway : Surface.Path;
      out.push({ street: s, kind: 'path', points: s.points, width: s.width, shift: 0, surveyed: false, surface });
    }
  }
  return out;
}

/** the streets and paths filed under one chunk */
export function streetSheets(chunk: CityChunk, roads: Sheet, paths: Sheet, skip: (x: number, z: number) => boolean) {
  for (const d of drawnStreets(chunk, skip)) {
    const s = d.street;
    if (d.kind === 'path') paths.ribbon(d.points, d.width, 0, [d.surface, 1, 4, 0]);
    else {
      const flags = (s.flags & 15) | (d.surveyed ? 64 : 0) | ((s.marks ?? 0) & Marks.BusLane ? 128 : 0);
      roads.ribbon(d.points, d.surveyed ? d.width + 0.9 : d.width, 0, [d.surface, s.lanes, flags, s.park], d.kind === 'highway' ? [0, 0] : crossing(s), d.surveyed ? 0.45 : 0, d.shift);
    }
  }
}
