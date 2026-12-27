// The signs of Times Square, laid out the way the real square wears them: the
// frontages that look onto it are covered edge to edge from above the big
// stores, in boards of very different sizes that turn corners; the towers at
// the north and south ends are clad from foot to crown with news ribbons; the
// side streets carry theatre canopies. Footprints are real; every name,
// picture and word on them is invented.
import { AdditiveBlending, BufferAttribute, BufferGeometry, BoxGeometry, Mesh, MeshBasicMaterial } from 'three';
import { rng } from '../../core/math';
import type { Prop, Screen } from '../layout';
import { worldUniforms } from '../materials';
import { FLAGSHIP_COUNT, FLAGSHIP_FIRST } from '../textures';
import type { Part } from '../vehicles';
import { outline } from './buildings';
import { buildingAt, buildingsNear, data, type Block, type P } from './data';

/** one straight frontage, however many edges the survey drew it with */
interface Run { ax: number; az: number; bx: number; bz: number; L: number; nx: number; nz: number; off: number }

export interface Glow { x: number; z: number; tx: number; tz: number; nx: number; nz: number; w: number; color: [number, number, number]; phase: number }

export interface Boards {
  screens: Screen[];
  /** lettering over the big stores and under the canopies */
  signs: Prop[];
  canopies: Part[];
  /** the light the boards throw on the street */
  glows: Glow[];
}

/** the narrow tower at the south end, the square's landmark */
export const beaconTower = (): Block | null => {
  const s = data.index.sights.find((o) => o.id === 'onesquare');
  return s ? buildingAt(s.x, s.z) ?? buildingsNear(s.x, s.z, 8)[0] ?? null : null;
};
/** the stack of boards that closes the north end */
const north = (b: Block) => b.x > 8 && b.x < 46 && b.z > -275 && b.z < -200;

function frontages(ring: P[]): Run[] {
  const n = ring.length;
  const heading = (i: number) => Math.atan2(ring[(i + 1) % n][1] - ring[i][1], ring[(i + 1) % n][0] - ring[i][0]);
  const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  let start = 0;
  for (let i = 0; i < n; i++) if (turn(heading((i + n - 1) % n), heading(i)) > 0.22) { start = i; break; }
  const out: Run[] = [];
  for (let k = 0; k < n;) {
    const first = (start + k) % n, way = heading(first);
    let count = 1;
    while (k + count < n && turn(way, heading((start + k + count) % n)) <= 0.22) count++;
    const [ax, az] = ring[first], [bx, bz] = ring[(first + count) % n];
    const L = Math.hypot(bx - ax, bz - az);
    if (L > 0.5) {
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      // how far the wall bulges out past the straight line
      let off = 0;
      for (let i = 1; i < count; i++) { const [x, z] = ring[(first + i) % n]; off = Math.max(off, (x - ax) * nx + (z - az) * nz); }
      out.push({ ax, az, bx, bz, L, nx, nz, off });
    }
    k += count;
  }
  return out;
}

/** whether a frontage looks out onto the open square */
function looksOn(r: Run): boolean {
  const mx = (r.ax + r.bx) / 2 + r.nx * r.off, mz = (r.az + r.bz) / 2 + r.nz * r.off;
  if (Math.abs(mx) > 90 || mz < -300 || mz > 250) return false;
  for (let d = 1.5; d < 46; d += 3) {
    const x = mx + r.nx * d, z = mz + r.nz * d;
    if (buildingAt(x, z)) return false;
    if (Math.abs(x) <= 24 && z > -300 && z < 245) return true;
  }
  return false;
}

const TINTS: [number, number, number][] = [[1, 0.35, 0.45], [0.35, 0.6, 1], [1, 0.75, 0.35], [0.55, 1, 0.75], [0.85, 0.45, 1], [1, 0.95, 0.9]];

/**
 * A board wall does not stop dead at the corner of its block: it carries on
 * round it for a few metres onto the side street.
 */
function wrapCorners(runs: Run[], lit: boolean[]) {
  const n = runs.length, REACH = 14, faced = [...lit];
  for (let i = 0; i < n; i++) {
    const f = runs[i];
    if (faced[i] || f.L < 7 || Math.abs((f.ax + f.bx) / 2) > 75) continue;
    const corner = (a: Run, b: Run) => Math.hypot(a.bx - b.ax, a.bz - b.az) < 0.6 && Math.abs(a.nx * b.nx + a.nz * b.nz) < 0.55;
    const next = runs[(i + 1) % n], prev = runs[(i + n - 1) % n];
    const head = faced[(i + n - 1) % n] && corner(prev, f), tail = faced[(i + 1) % n] && corner(f, next);
    if (!head && !tail) continue;
    const k = Math.min(1, REACH / f.L), tx = f.bx - f.ax, tz = f.bz - f.az;
    runs[i] = tail ? { ...f, ax: f.bx - tx * k, az: f.bz - tz * k, L: f.L * k } : { ...f, bx: f.ax + tx * k, bz: f.az + tz * k, L: f.L * k };
    lit[i] = true;
  }
}

export function composeSquare(): Boards {
  const screens: Screen[] = [], signs: Prop[] = [], canopies: Part[] = [], glows: Glow[] = [];
  const one = beaconTower();
  const sign = (x: number, y: number, z: number, rot: number, sx: number, sy: number, variant: number) => signs.push({ kind: 'sign', x, y, z, rot, sx, sy, sz: 1, variant, color: undefined });
  let store = 0;
  /** two boards on one plane would flicker through each other: the first there keeps the place */
  const hang = (s: Screen) => {
    const nx = Math.sin(s.rot), nz = Math.cos(s.rot);
    // (the survey has footprints that lap over one another: stand clear of all of them)
    const sunk = () => [-0.45, -0.2, 0, 0.2, 0.45].some((k) => buildingAt(s.x + nz * s.w * k - nx * 0.09, s.z - nx * s.w * k - nz * 0.09));
    for (let i = 0; i < 6 && sunk(); i++) { s.x += nx * 0.3; s.z += nz * 0.3; }
    for (const o of screens) {
      if (Math.abs(o.x - s.x) > 70 || Math.abs(o.z - s.z) > 70) continue;
      if (Math.sin(o.rot) * nx + Math.cos(o.rot) * nz < 0.9 || Math.abs((o.x - s.x) * nx + (o.z - s.z) * nz) > 0.9) continue;
      const along = Math.abs((o.x - s.x) * nz - (o.z - s.z) * nx);
      const wide = (o.w + s.w) / 2 - along, high = (o.h + s.h) / 2 - Math.abs(o.y - s.y);
      if (wide > 0.3 && high > 0.3) return;
    }
    screens.push(s);
  };
  for (const b of buildingsNear(0, -40, 320)) {
    const clad = b === one || north(b);
    const r = rng(b.seed * 331 + Math.round(b.x * 3) + Math.round(b.z * 5) + 9);
    const runs = frontages(outline(b));
    const lit = runs.map((f) => (clad ? f.L >= 3.5 : f.L >= 5 && looksOn(f)));
    wrapCorners(runs, lit);

    // ---- side streets: canopies over theatre doors
    runs.forEach((f, i) => {
      const mx = (f.ax + f.bx) / 2, mz = (f.az + f.bz) / 2;
      if (lit[i] || Math.abs(mx) > 130 || Math.abs(mx) < 26 || mz < -270 || mz > 250 || Math.abs(f.nz) < 0.8 || f.L < 10 || b.h < 9 || r() > 0.34) return;
      if (buildingAt(mx + f.nx * 3, mz + f.nz * 3)) return;
      const w = Math.min(f.L - 2, 7 + r() * 7), deep = 1.9, yaw = Math.atan2(f.nx, f.nz);
      const cx = mx + f.nx * (f.off + deep / 2), cz = mz + f.nz * (f.off + deep / 2);
      canopies.push([new BoxGeometry(w, 0.9, deep).rotateY(yaw).translate(cx, 4.6, cz), '#3a1420']);
      for (const y of [4.12, 5.08]) canopies.push([new BoxGeometry(w + 0.1, 0.09, deep + 0.1).rotateY(yaw).translate(cx, y, cz), '#ffd27a', 2.2]);
      sign(mx + f.nx * (f.off + deep + 0.06), 4.6, mz + f.nz * (f.off + deep + 0.06), yaw, w - 0.3, 0.74, 24 + ((r() * 4) | 0));
    });

    // ---- neighbouring lit frontages are one strip, so that pictures turn the corner
    const n = runs.length;
    const from = Math.max(0, lit.indexOf(false));
    let strip: Run[] = [];
    const strips: Run[][] = [];
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n, f = runs[i];
      const last = strip[strip.length - 1];
      const joined = last && Math.hypot(last.bx - f.ax, last.bz - f.az) < 0.6 && last.nx * f.nx + last.nz * f.nz > -0.15;
      if (strip.length && (!lit[i] || !joined)) { strips.push(strip); strip = []; }
      if (lit[i]) strip.push(f);
    }
    if (strip.length) strips.push(strip);

    const roof = clad ? b.h - 1 : Math.min(b.h - 0.8, 17 + r() * 36);
    for (const faces of strips) {
      const starts: number[] = [];
      let S = 0;
      for (const f of faces) { starts.push(S); S += f.L; }
      const panel = (s0: number, s1: number, y0: number, y1: number, ticker = false) => {
        const seed = r(), w = s1 - s0, h = y1 - y0;
        if (w < 1.4 || h < 1) return;
        faces.forEach((f, i) => {
          const a = Math.max(s0, starts[i]), c = Math.min(s1, starts[i] + f.L);
          if (c - a < 0.25) return;
          // a gap of steelwork between neighbours, but none where a picture turns a corner
          const lo = a + (a > s0 ? 0 : 0.11), hi = c - (c < s1 ? 0 : 0.11);
          const u = (lo + hi) / 2 - starts[i], out = f.off + 0.22;
          const aspect = w / h;
          hang({
            x: f.ax + ((f.bx - f.ax) * u) / f.L + f.nx * out, y: (y0 + y1) / 2, z: f.az + ((f.bz - f.az) * u) / f.L + f.nz * out,
            rot: Math.atan2(f.nx, f.nz), w: hi - lo, h: h - 0.22, seed,
            kind: ticker ? 'ticker' : aspect > 1.45 ? 'wide' : aspect < 0.7 ? 'tall' : 'square',
            crop: [(lo - s0) / w, (hi - s0) / w],
          });
        });
      };
      /** a cut along the strip, moved onto a corner if one is near */
      const snap = (s: number, s0: number, s1: number) => {
        for (const c of starts) if (c > s0 + 2.5 && c < s1 - 2.5 && Math.abs(c - s) < 4) return c;
        return s;
      };
      const split = (s0: number, s1: number, y0: number, y1: number, depth: number) => {
        const w = s1 - s0, h = y1 - y0;
        if (h > 15 && (depth === 0 || r() < 0.6)) {
          const at = y0 + h * (0.28 + 0.44 * r());
          if (r() < 0.3) { split(s0, s1, y0, at - 0.8, depth + 1); panel(s0, s1, at - 0.8, at + 0.8, true); split(s0, s1, at + 0.8, y1, depth + 1); }
          else { split(s0, s1, y0, at, depth + 1); split(s0, s1, at, y1, depth + 1); }
        } else if (w > 12 && depth < 5 && r() < (w > 30 ? 0.95 : 0.6)) {
          const at = snap(s0 + w * (0.28 + 0.44 * r()), s0, s1);
          split(s0, at, y0, y1, depth + 1);
          split(at, s1, y0, y1, depth + 1);
        } else if (h > 8 && depth < 5 && r() < 0.35) {
          const at = y0 + h * (0.35 + 0.3 * r());
          split(s0, s1, y0, at, depth + 1);
          split(s0, s1, at, y1, depth + 1);
        } else panel(s0, s1, y0, y1);
      };
      let y0 = 6.5;
      if (roof - y0 > 4) {
        if (clad) {
          // news ribbons round the foot of the tower and again high up
          panel(0, S, y0, y0 + 1.7, true);
          y0 += 1.7;
          if (roof > 55) {
            split(0, S, y0, 40, 1);
            panel(0, S, 40, 42, true);
            split(0, S, 42, roof, 1);
          } else split(0, S, y0, roof, 0);
        } else if (S > 16 && roof - y0 > 18 && r() < 0.35) {
          // one great board, with smaller ones over and under it
          const h = (roof - y0) * (0.45 + 0.2 * r()), lo = y0 + (roof - y0 - h) * r();
          if (lo - y0 > 2.5) split(0, S, y0, lo, 2);
          panel(0, S, lo, lo + h);
          if (roof - lo - h > 2.5) split(0, S, lo + h, roof, 2);
        } else split(0, S, y0, roof, 0);
      }
      // ---- the big stores under it all, and the light on the pavement
      faces.forEach((f) => {
        if (f.L < 6) return;
        const count = Math.max(1, Math.round(f.L / (11 + r() * 8)));
        const rot = Math.atan2(f.nx, f.nz), w = f.L / count;
        for (let i = 0; i < count; i++) {
          const u = (i + 0.5) / count, out = f.off + 0.24;
          sign(f.ax + (f.bx - f.ax) * u + f.nx * out, 5.28, f.az + (f.bz - f.az) * u + f.nz * out, rot, w - 0.4, Math.min(1.7, w * 0.22), FLAGSHIP_FIRST + (store++ % FLAGSHIP_COUNT));
        }
        if (roof - y0 > 4 && f.L > 8) {
          glows.push({ x: (f.ax + f.bx) / 2 + f.nx * f.off, z: (f.az + f.bz) / 2 + f.nz * f.off, tx: (f.bx - f.ax) / f.L, tz: (f.bz - f.az) / f.L, nx: f.nx, nz: f.nz, w: f.L, color: TINTS[(r() * TINTS.length) | 0], phase: r() });
        }
      });
    }
  }
  return { screens, signs, canopies, glows };
}

/** pools of coloured light on the ground before the boards, slowly changing */
export function glowMesh(glows: Glow[]): Mesh {
  const position: number[] = [], color: number[] = [], phase: number[] = [], index: number[] = [];
  const REACH = 17;
  for (const g of glows) {
    const n = position.length / 3;
    // a strip by the wall, a brighter line in front of it and nothing far out
    const rows: [number, number][] = [[0.4, 0.55], [6, 1], [REACH, 0]];
    for (const [d, k] of rows) {
      for (const s of [-0.5, 0.5]) {
        const u = s * g.w * (1 + d / 24);
        position.push(g.x + g.tx * u + g.nx * d, 0.09, g.z + g.tz * u + g.nz * d);
        color.push(g.color[0] * k, g.color[1] * k, g.color[2] * k);
        phase.push(g.phase);
      }
    }
    for (const row of [0, 2]) {
      const a = n + row;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  geometry.setAttribute('aPhase', new BufferAttribute(new Float32Array(phase), 1));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  const material = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: 2, forceSinglePass: true });
  material.onBeforeCompile = (s) => {
    s.uniforms.uTime = worldUniforms.uTime;
    s.uniforms.uNight = worldUniforms.uNight;
    s.vertexShader = 'attribute float aPhase; uniform float uTime; uniform float uNight;\n' + s.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
    // the picture above changes, and its light with it
    float turn = uTime / 7.0 + aPhase * 9.0;
    float which = floor(turn), blend = smoothstep(0.0, 0.12, fract(turn));
    vec3 was = vColor.rgb, now = vColor.rgb;
    float a = fract(sin(which * 12.9898 + aPhase * 78.2) * 43758.5), b = fract(sin((which - 1.0) * 12.9898 + aPhase * 78.2) * 43758.5);
    now = a < 0.33 ? vColor.rgb : a < 0.66 ? vColor.gbr : vColor.brg;
    was = b < 0.33 ? vColor.rgb : b < 0.66 ? vColor.gbr : vColor.brg;
    vColor.rgb = mix(was, now, blend) * mix(0.015, 0.14, uNight);`);
  };
  const mesh = new Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 2;
  return mesh;
}
