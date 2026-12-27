// Looks for faults in the streets as the game will draw and drive them, and
// counts them. No browser: the game's own modules are run on the packed data.
//
//   npx vite-node tools/map/checkRoads.ts [--list kind]
//
// Exit code 0 always: it is a report, to be compared before and after.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';

const root = process.cwd();
const real = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = String(input);
  if (!url.includes('.pack')) return real(input as string, init);
  return new Response(readFileSync(join(root, url.replace(/^.*?(src\/)/, '$1').split('?')[0])));
}) as typeof fetch;

const city = await import('../../src/world/city/data');
const { loadCity, onLand, onRoadway, buildingsNear, inRing } = city;
const { Kind } = await import('../../src/world/city/format');
const { Marks } = await import('../../src/world/city/roadbed');
const { drawnStreets } = await import('../../src/world/city/ground');
const { Traffic } = await import('../../src/world/traffic');
const { parkHeight } = await import('../../src/world/city/park');

await loadCity();
const data = city.data;
const { clearGround } = await import('../../src/world/city/landmarks');
clearGround(data);

const listed = process.argv.includes('--list') ? process.argv[process.argv.indexOf('--list') + 1] : '';
const counts: Record<string, number> = {};
const examples: Record<string, string[]> = {};
const fault = (kind: string, x: number, z: number, note = '') => {
  counts[kind] = (counts[kind] ?? 0) + 1;
  const list = (examples[kind] ??= []);
  if (list.length < (kind === listed ? 60 : 5)) list.push(`${x.toFixed(0)},${z.toFixed(0)}${note ? ' ' + note : ''}`);
};

const inBuilding = (x: number, z: number) => buildingsNear(x, z, 2).some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inRing(x, z, b.ring));
/** Manhattan and what is next to it: the parts one plays in */
const played = (x: number, z: number) => x > -2000 && x < 3000 && z > -14000 && z < 9000;

// ---------------------------------------------------------------- what is drawn

let metres = 0;
for (const chunk of data.chunks) {
  for (const d of drawnStreets(chunk)) {
    const { points, width, shift, kind } = d;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.1) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      const half = width / 2;
      for (let u = Math.min(2, L / 2); u < L; u += 4) {
        const cx = ax + ((bx - ax) * u) / L + nx * shift, cz = az + ((bz - az) * u) / L + nz * shift;
        if (!played(cx, cz)) continue;
        metres += 4;
        let wet = false, built = false, off = 0;
        for (const v of [-half + 0.1, 0, half - 0.1]) {
          const x = cx + nx * v, z = cz + nz * v;
          if (!onLand(x, z)) wet = true;
          else if (inBuilding(x, z)) built = true;
          else if (d.surveyed && !onRoadway(x, z)) off++;
        }
        if (wet) fault(`${kind}-over-water`, cx, cz);
        if (built) fault(`${kind}-through-building`, cx, cz);
        // painted road laid over ground the survey says is not roadway
        if (off) fault('paint-off-roadway', cx, cz);
        if (parkHeight(cx, cz) > 0.4) fault(`${kind}-under-park-ground`, cx, cz);
      }
    }
  }
}

// ---------------------------------------------------------------- dead ends

const ends = new Map<string, number>();
const key = (p: [number, number]) => `${Math.round(p[0])},${Math.round(p[1])}`;
const segs = new Map<string, [number, number, number, number, object][]>();
for (const chunk of data.chunks) {
  for (const s of chunk.streets) {
    if (s.kind !== Kind.Street && s.kind !== Kind.Highway && s.kind !== Kind.Ramp && s.kind !== Kind.Bridge) continue;
    for (const p of [s.points[0], s.points[s.points.length - 1]]) ends.set(key(p), (ends.get(key(p)) ?? 0) + 1);
    for (let i = 1; i < s.points.length; i++) {
      const [ax, az] = s.points[i - 1], [bx, bz] = s.points[i];
      for (let ci = Math.floor((Math.min(ax, bx) - 4) / 40); ci <= Math.floor((Math.max(ax, bx) + 4) / 40); ci++) {
        for (let cj = Math.floor((Math.min(az, bz) - 4) / 40); cj <= Math.floor((Math.max(az, bz) + 4) / 40); cj++) {
          const k = `${ci},${cj}`;
          (segs.get(k) ?? segs.set(k, []).get(k)!).push([ax, az, bx, bz, s]);
        }
      }
    }
  }
}
const touches = (x: number, z: number, self: object) => (segs.get(`${Math.floor(x / 40)},${Math.floor(z / 40)}`) ?? []).some(([ax, az, bx, bz, s]) => {
  if (s === self) return false;
  const ex = bx - ax, ez = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(x - ax - ex * t, z - az - ez * t) < 3;
});
for (const chunk of data.chunks) {
  for (const s of chunk.streets) {
    if (s.kind !== Kind.Street || s.width < 6) continue;
    for (const p of [s.points[0], s.points[s.points.length - 1]]) {
      if (played(p[0], p[1]) && ends.get(key(p)) === 1 && !touches(p[0], p[1], s)) fault('dead-end', p[0], p[1]);
    }
  }
}

// ---------------------------------------------------------------- the cars

const traffic = new Traffic();
const places: [number, number][] = [[0, 0], [-290, -2323], [600, 1725], [300, 3200], [900, 4800], [300, 6500], [-700, 2600], [1200, -1200], [200, -5600], [-900, -7600], [-800, -10500], [1500, 500], [-1300, -600], [1700, 4300], [0, 1800], [500, -3600]];
let looks = 0;
for (const [x, z] of places) {
  const focus = new Vector3(x, 1, z), hero = { pos: new Vector3(x, 60, z), grounded: false };
  for (let t = 0; t < 900; t++) {
    traffic.update(1 / 15, focus, hero);
    if (t % 15) continue;
    for (const car of traffic.out()) {
      looks++;
      const hx = Math.sin(car.yaw), hz = Math.cos(car.yaw);
      // nose, middle and tail
      const pts = [-car.length * 0.42, 0, car.length * 0.42].map((u) => [car.x + hx * u, car.z + hz * u]);
      if (pts.some(([px, pz]) => !onLand(px, pz))) fault('car-over-water', car.x, car.z);
      else if (pts.some(([px, pz]) => inBuilding(px, pz))) fault('car-in-building', car.x, car.z);
      else if (car.surveyed && pts.some(([px, pz]) => !onRoadway(px, pz))) fault('car-off-roadway', car.x, car.z);
    }
    for (const [a, b] of traffic.overlaps()) fault('cars-inside-each-other', a.x, a.z, `${b.x.toFixed(0)},${b.z.toFixed(0)}`);
  }
}

console.log(`street drawn: ${(metres / 1000).toFixed(0)} km looked at; car positions looked at: ${looks}`);
for (const k of Object.keys(counts).sort()) console.log(k.padEnd(34), String(counts[k]).padStart(7), '  e.g.', examples[k].slice(0, k === listed ? 60 : 3).join(' | '));
