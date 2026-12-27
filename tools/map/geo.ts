// Turning longitude and latitude into game metres, and the little polygon work
// the converter needs. The frame is turned with Manhattan's own street grid, so
// that avenues run along z and cross streets along x: +x is "grid east", +z is
// "grid south" (three.js has -z forward, so north is -z).

export type P = [number, number];

/** a spot among the screens at Broadway and Seventh Avenue: the city's (0, 0) */
export const ORIGIN = { lat: 40.758, lon: -73.9855 };
/** how far the street grid's north stands east of true north, in degrees (measured from the centreline data) */
export const GRID_BEARING = 29;

const phi = (ORIGIN.lat * Math.PI) / 180;
const M_PER_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const M_PER_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
const c = Math.cos((GRID_BEARING * Math.PI) / 180), s = Math.sin((GRID_BEARING * Math.PI) / 180);

export function toGame(lon: number, lat: number): P {
  const e = (lon - ORIGIN.lon) * M_PER_LON, n = (lat - ORIGIN.lat) * M_PER_LAT;
  return [e * c - n * s, -(e * s + n * c)];
}

export const feet = (v: unknown) => Number(v ?? 0) * 0.3048;

/** Douglas–Peucker on an open line */
export function simplifyLine(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1, far = tol;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i], pts[a], pts[b]);
      if (d > far) { far = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** simplify a closed ring (given without the repeated last point) */
export function simplifyRing(ring: P[], tol: number): P[] {
  if (ring.length <= 4) return ring;
  // split at the point farthest from the first, so neither half is degenerate
  let far = 1;
  for (let i = 2; i < ring.length; i++) if (dist(ring[i], ring[0]) > dist(ring[far], ring[0])) far = i;
  const a = simplifyLine(ring.slice(0, far + 1), tol), b = simplifyLine([...ring.slice(far), ring[0]], tol);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

export const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function segDist(p: P, a: P, b: P): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}

/** signed area (positive when counter-clockwise in x/z as numbers) */
export function area(ring: P[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function centroid(ring: P[]): P {
  const a = area(ring);
  if (Math.abs(a) < 0.01) return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  let x = 0, z = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], k = p[0] * q[1] - q[0] * p[1];
    x += (p[0] + q[0]) * k;
    z += (p[1] + q[1]) * k;
  }
  return [x / (6 * a), z / (6 * a)];
}

export function inRing(p: P, ring: P[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** a GeoJSON ring in game metres, without the closing point */
export function ringToGame(coords: number[][]): P[] {
  const out = coords.map(([lon, lat]) => toGame(lon, lat));
  if (out.length > 1 && dist(out[0], out[out.length - 1]) < 0.01) out.pop();
  return out;
}

export const r1 = (v: number) => Math.round(v * 10) / 10;
export const roundRing = (ring: P[]): P[] => ring.map(([x, z]) => [r1(x), r1(z)]);
