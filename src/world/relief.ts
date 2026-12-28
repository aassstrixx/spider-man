// What stands out from the walls close by: sills, lintels, shutters, piers and
// ledges, window units and flower boxes. The facade shader paints the windows;
// this puts real stone round them where the eye is near enough to tell. All of
// it is one instanced mesh of one little box. Each building's pieces are worked
// out once, when first come near, and the mesh is refilled with those rows of
// those walls that are close, face the eye and lie in view.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, Vector3,
  type Material, type PerspectiveCamera, type Scene,
} from 'three';
import { dist } from '../core/math';
import { lookOf, tiers } from './city/buildings';
import { buildingsNear, ringArea, type Block } from './city/data';
import { facing } from './city/signage';
import type { Screen } from './layout';

/** how near the eye the stonework is built, by the quality's stretch of 1 */
const REACH = 52;
/** the most boxes drawn at once (ten triangles each) */
const MOST = 11000;
/** milliseconds a frame for working out buildings newly come near */
const BUDGET = 1.2;

// ---- the facade shader's own measures, so that the stone meets the painted windows

const f32 = Math.fround;
const fract = (x: number) => f32(x - Math.floor(x));
/** the shader's hash of two numbers */
export function h21(px: number, py: number): number {
  let x = fract(f32(f32(px) * f32(123.34))), y = fract(f32(f32(py) * f32(456.21)));
  const d = f32(f32(x * f32(x + f32(45.32))) + f32(y * f32(y + f32(45.32))));
  x = f32(x + d); y = f32(y + d);
  return fract(f32(x * y));
}

/** per facade style: bay width, storey height, window as parts of them, and the foot of the first storey */
const GRID: Record<number, [number, number, number, number, number, number, number]> = {
  1: [2.3, 3.3, 0.23, 0.77, 0.16, 0.83, 1.2], 2: [2.2, 3.2, 0.23, 0.77, 0.21, 0.8, 4.6], 3: [3.8, 3.2, 0.11, 0.89, 0.22, 0.81, 4.6],
  4: [2.6, 3.4, 0.25, 0.75, 0.3, 0.97, 4.6], 5: [2.8, 4.1, 0.13, 0.87, 0.13, 0.92, 4.6], 6: [3.2, 3.5, 0, 1, 0.34, 0.85, 4.6],
  7: [2.6, 3.3, 0.3, 0.7, 0.19, 0.8, 1.2], 8: [5.0, 4.4, 0.1, 0.9, 0.34, 0.86, 0.4], 9: [1.35, 3.8, 0.07, 0.93, 0.03, 0.98, 0.4],
  10: [4.6, 9.0, 0.34, 0.66, 0.18, 0.84, 0.4], 12: [1.6, 3.7, 0.14, 0.86, 0.06, 0.95, 0.4], 13: [2.9, 3.4, 0.14, 0.86, 0.15, 0.86, 0.4],
  14: [2.4, 3.6, 0, 1, 0.27, 0.97, 0.4], 15: [1.9, 3.3, 0.19, 0.81, 0.17, 0.85, 0.4],
};

/** a run of boxes on one wall, row by row and bay by bay, so that a slice of it is a slice of the wall */
interface Strip {
  ax: number; az: number; tx: number; tz: number; L: number; nx: number; nz: number;
  y0: number; rowH: number; rows: number;
  x0: number; colW: number; cols: number;
  /** where each bay's boxes begin, and after the last where they end */
  from: Uint32Array;
  m: Float32Array; c: Float32Array;
}
interface Built { strips: Strip[]; x: number; z: number; r: number }

type Rgb = [number, number, number];
const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const AC: Rgb = [0.3, 0.31, 0.33], AC_GRILL: Rgb = [0.05, 0.055, 0.07], BOX: Rgb = [0.24, 0.09, 0.05];
const BLOOMS: Rgb[] = [[0.55, 0.03, 0.05], [0.75, 0.42, 0.02], [0.35, 0.05, 0.4], [0.7, 0.7, 0.62]];
const LEAF: Rgb = [0.05, 0.17, 0.035];
const tint = new Color(), grey = new Color();
/** filled for one wall at a time */
const boxes: number[] = [], colours: number[] = [];

export class Relief {
  private mesh: InstancedMesh;
  private built = new Map<Block, Built>();
  private boards = new Map<string, Screen[]>();
  private waiting: Block[] = [];
  private dirty = true;
  private eye = new Vector3(1e9, 0, 0);
  private look = new Vector3();
  private asked = new Vector3(1e9, 0, 0);
  private frustum = new Frustum();
  private view = new Matrix4();
  private ball = new Sphere();
  private shown: { s: Strip; d: number; r0: number; r1: number; c0: number; c1: number }[] = [];

  constructor(scene: Scene, material: Material) {
    this.mesh = new InstancedMesh(stoneBox(), material, MOST);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData = { noReflect: true, relief: true };
    this.mesh.count = 0;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** boards and painted walls, which no stone may stand through */
  avoid(screens: Screen[]) {
    for (const s of screens) {
      const reach = Math.ceil((s.w / 2 + 3) / 40);
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
        const k = `${Math.floor(s.x / 40) + i},${Math.floor(s.z / 40) + j}`;
        const list = this.boards.get(k) ?? this.boards.set(k, []).get(k)!;
        if (!list.some((o) => o.x === s.x && o.y === s.y && o.z === s.z)) list.push(s);
      }
    }
  }

  private covered(x: number, y: number, z: number, nx: number, nz: number, hw: number, hh: number): boolean {
    for (const s of this.boards.get(`${Math.floor(x / 40)},${Math.floor(z / 40)}`) ?? []) {
      const sx = Math.sin(s.rot), sz = Math.cos(s.rot);
      if (sx * nx + sz * nz < 0.7 || Math.abs((x - s.x) * sx + (z - s.z) * sz) > 1.6) continue;
      if (Math.abs((x - s.x) * sz - (z - s.z) * sx) < s.w / 2 + hw && Math.abs(y - s.y) < s.h / 2 + hh) return true;
    }
    return false;
  }

  /** everything that stands out from one building */
  private build(b: Block): Built {
    const out: Built = { strips: [], x: b.x, z: b.z, r: dist(b.x1 - b.x0, b.z1 - b.z0) / 2 };
    const look = lookOf(b), style = look.style, grid = GRID[style];
    if (!grid || b.h < 6) return out;
    const seed = Math.floor((look.seed / 255) * 997 + 0.5) / 997;
    const homes = style === 1 || style === 2 || style === 3 || style === 7 || style === 15;
    // ---- the shader's colours, in linear light
    tint.set(look.color);
    const lum = tint.r * 0.2126 + tint.g * 0.7152 + tint.b * 0.0722;
    grey.setRGB(lum + (tint.r - lum) * 0.82, lum + (tint.g - lum) * 0.82, lum + (tint.b - lum) * 0.82);
    const base: Rgb = [grey.r, grey.g, grey.b];
    const h3 = h21(seed, 3);
    const trim: Rgb = [0.36, 0.3 + 0.05 * h3, 0.24 + 0.09 * h3];
    const stone: Rgb = style === 1 ? [base[0] * 1.5 + 0.05, base[1] * 1.5 + 0.05, base[2] * 1.5 + 0.05] : homes || style === 5 || style === 10 ? trim
      : [base[0] * 1.15 + 0.02, base[1] * 1.15 + 0.02, base[2] * 1.15 + 0.02];
    const h11 = h21(seed, 11), h12 = h21(seed, 12);
    const frame: Rgb = h11 < 0.5 ? [0.34, 0.3, 0.26] : h12 < 0.5 ? [0.035, 0.028, 0.035] : [0.03, 0.07, 0.065];
    // (what a building's tenants hang out: some have many, some none)
    const units = (style === 2 || style === 15 || style === 3) && h21(seed, 41) < 0.7 ? 0.04 + 0.13 * h21(seed, 43) : 0;
    const flowers = (style === 1 || style === 2 || style === 7) && h21(seed, 47) < 0.45 ? 0.05 + 0.2 * h21(seed, 53) : 0;

    for (const tier of tiers(b)) {
      const ring = ringArea(tier.ring) > 0 ? [...tier.ring].reverse() : tier.ring, n = ring.length, foot = tier.y0, H = tier.y1 - foot;
      const vBase = Math.min(255, Math.round(foot));
      for (let k = 0; k < n; k++) {
        const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % n];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 1.4) continue;
        const front = foot === 0 ? facing(b, k, ax, az, bx, bz).front : 'home';
        if (front === 'blank' || (tier.extra && H < 3.5)) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx;
        // (round the great square the walls belong to the boards)
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        if (Math.abs(mx) < 80 && mz > -305 && mz < 265) continue;
        // the shader keeps its measures in tenths of a metre, and lays windows by them
        const width = Math.floor(L * 10) / 10, tall = Math.floor(H * 10) / 10, su = L / width, sh = H / tall;
        let [cw, ch, x0, x1, z0, z1, first] = grid;
        if (front === 'home') first = Math.min(first, 1.2);
        if (vBase > 0.5) first = 0.4;
        cw *= 0.9 + 0.22 * h21(seed, 7);
        if (width < cw * 0.85) continue;
        const cols = Math.max(1, Math.floor((width - 0.6) / cw)), margin = (width - cols * cw) / 2;
        const rows = Math.floor((tall + 0.05 - first) / ch);
        if (rows < 1) continue;
        /** `rows` of `colsOf` bays; `fill` puts what belongs to one of them */
        const wall = (colsOf: number, xAt: number, colW: number, fill: (row: number, col: number, put: Put) => void) => {
          const from = new Uint32Array(rows * colsOf + 1);
          let at = 0;
          /** a box: centred `u` along and `v` up in the shader's measures, standing `deep` out */
          const put: Put = (u, v, w, h, deep, color, proud = 0) => {
            const x = ax + tx * u * su + nx * proud, z = az + tz * u * su + nz * proud, y = foot + v * sh;
            boxes.push(nz * w, 0, -nx * w, 0, 0, h, 0, 0, nx * deep, 0, nz * deep, 0, x, y, z, 1);
            colours.push(color[0], color[1], color[2]);
            at++;
          };
          boxes.length = colours.length = 0;
          for (let j = 0; j < rows; j++) {
            for (let i = 0; i < colsOf; i++) {
              fill(j, i, put);
              from[j * colsOf + i + 1] = at;
            }
          }
          if (at) out.strips.push({ ax, az, tx, tz, L, nx, nz, y0: foot + first * sh, rowH: ch * sh, rows, x0: xAt * su, colW: colW * su, cols: colsOf, from, m: new Float32Array(boxes), c: new Float32Array(colours) });
        };
        const ww = (x1 - x0) * cw, wh = (z1 - z0) * ch;
        const mid = (i: number) => margin + (i + (x0 + x1) / 2) * cw;
        const hidden = (i: number, j: number) => {
          if (!this.boards.size) return false;
          const u = mid(i) * su, v = first + (j + (z0 + z1) / 2) * ch;
          return this.covered(ax + tx * u + nx * 0.2, foot + v * sh, az + tz * u + nz * 0.2, nx, nz, ww / 2, wh / 2);
        };
        /** the long ledge that runs a storey */
        const ledge = (at_: number, high: number, deep: number, color: Rgb) => wall(1, margin, width, (j, _i, put) => {
          put(width / 2, first + j * ch + at_, cols * cw + 0.1, high, deep, color);
        });
        /** the piers that stand between the bays */
        const piers = (wide: number, deep: number, color: Rgb) => wall(cols + 1, margin - cw / 2, cw, (j, i, put) => {
          put(margin + i * cw, first + (j + 0.5) * ch, i === 0 || i === cols ? wide * 1.3 : wide, ch, deep, color);
        });

        if (style === 9 || style === 12) { piers(cw * (style === 9 ? 0.09 : 0.13), style === 9 ? 0.16 : 0.22, style === 9 ? [0.24, 0.27, 0.34] : [0.42, 0.3, 0.1]); continue; }
        if (style === 14) { ledge(0.05 * ch, 0.1 * ch, 0.14, [0.26, 0.29, 0.32]); continue; }
        if (style === 6) { ledge((z0 - 0.04) * ch, 0.07 * ch, 0.14, stone); continue; }
        if (style === 13) { piers(cw * 0.12, 0.2, stone); ledge(0.035 * ch, 0.08 * ch, 0.13, scale(stone, 1.08)); continue; }
        if (style === 4) piers(cw * 0.13, 0.15, stone);

        wall(cols, margin, cw, (j, i, put) => {
          // (grouped bays leave every fourth blind)
          if (style === 15 && i % 4 === 3) { put(margin + (i + 0.5) * cw, first + (j + 0.5) * ch, cw * 0.55, ch, 0.14, scale(base, 1.05)); return; }
          if (hidden(i, j)) return;
          const u = mid(i), foot_ = first + (j + z0) * ch, head = first + (j + z1) * ch;
          // the sill
          put(u, foot_ - 0.028 * ch, ww + 0.1 * cw, 0.055 * ch, 0.15, scale(stone, 1.06));
          if (style === 5 || style === 10) put(u, head, 0.24, 0.32, 0.12, scale(stone, 1.08));
          else if (style !== 4) {
            const up = style === 1 ? 0.11 : 0.07;
            put(u, head + (up * ch) / 2, ww + 0.12 * cw, up * ch, style === 1 ? 0.16 : 0.1, stone);
          }
          // (the painted pier in the middle of a wide window)
          if (style === 3) put(u, (foot_ + head) / 2, 0.11 * cw, head - foot_, 0.07, scale(base, 1.02));
          if (style === 7) {
            const open = h21(i + seed, j) < 0.82;
            if (open) for (const side of [-1, 1]) put(u + side * (ww / 2 + 0.085 * cw), (foot_ + head) / 2, 0.13 * cw, wh, 0.06, scale(frame, side > 0 ? 0.9 : 1));
          }
          const roll = h21(i * 7 + j * 13 + seed * 19, k + 1);
          if (roll < units && foot + foot_ > 3) {
            put(u, foot_ + 0.19, 0.62, 0.38, 0.34, AC);
            put(u, foot_ + 0.19, 0.5, 0.24, 0.015, AC_GRILL, 0.34);
          } else if (roll > 1 - flowers) {
            put(u, foot_ + 0.06, ww * 0.9, 0.17, 0.24, BOX, 0.02);
            put(u, foot_ + 0.2, ww * 0.82, 0.13, 0.19, LEAF, 0.05);
            put(u + ww * 0.08, foot_ + 0.28, ww * 0.5, 0.07, 0.12, BLOOMS[(h21(seed, i + j) * BLOOMS.length) | 0], 0.11);
          }
        });
      }
    }
    return out;
  }

  /** `k` stretches the reach with the quality */
  update(camera: PerspectiveCamera, k: number) {
    const e = camera.matrixWorld.elements;
    const ex = e[12], ey = e[13], ez = e[14], lx = -e[8], ly = -e[9], lz = -e[10];
    const reach = REACH * k;
    if (dist(ex - this.asked.x, ey - this.asked.y, ez - this.asked.z) > 8) {
      this.asked.set(ex, ey, ez);
      this.waiting = buildingsNear(ex, ez, reach + 12).filter((b) => !this.built.has(b) && b.h >= 6);
      // (nearest last, to be taken off the end first)
      this.waiting.sort((a, b) => dist(b.x - ex, b.z - ez) - dist(a.x - ex, a.z - ez));
      if (this.built.size > 500) for (const [b, v] of this.built) if (dist(v.x - ex, v.z - ez) - v.r > reach + 150) this.built.delete(b);
    }
    if (this.waiting.length) {
      const until = performance.now() + BUDGET;
      do {
        const b = this.waiting.pop()!;
        if (!this.built.has(b)) { this.built.set(b, this.build(b)); this.dirty = true; }
      } while (this.waiting.length && performance.now() < until);
    }
    if (!this.dirty && dist(ex - this.eye.x, ey - this.eye.y, ez - this.eye.z) < 3 && lx * this.look.x + ly * this.look.y + lz * this.look.z > 0.996) return;
    this.dirty = false;
    this.eye.set(ex, ey, ez);
    this.look.set(lx, ly, lz);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));

    const shown = this.shown;
    shown.length = 0;
    for (const v of this.built.values()) {
      if (!v.strips.length || dist(v.x - ex, v.z - ez) - v.r > reach) continue;
      for (const s of v.strips) {
        const dx = ex - s.ax, dz = ez - s.az;
        const out = dx * s.nx + dz * s.nz;
        if (out <= 0.3 || out > reach) continue;
        const t = dx * s.tx + dz * s.tz;
        const aside = Math.max(0, -t, t - s.L), d = dist(out, aside);
        if (d > reach) continue;
        const half = Math.sqrt(reach * reach - out * out);
        const r0 = Math.max(0, Math.floor((ey - half * 0.8 - s.y0) / s.rowH)), r1 = Math.min(s.rows, Math.ceil((ey + half * 0.8 - s.y0) / s.rowH));
        const c0 = Math.max(0, Math.floor((t - half - s.x0) / s.colW)), c1 = Math.min(s.cols, Math.ceil((t + half - s.x0) / s.colW));
        if (r1 <= r0 || c1 <= c0) continue;
        const u = s.x0 + ((c0 + c1) / 2) * s.colW;
        this.ball.center.set(s.ax + s.tx * u, s.y0 + ((r0 + r1) / 2) * s.rowH, s.az + s.tz * u);
        this.ball.radius = dist(((c1 - c0) * s.colW) / 2, ((r1 - r0) * s.rowH) / 2) + 5;
        if (!this.frustum.intersectsSphere(this.ball)) continue;
        shown.push({ s, d: dist(d, Math.max(0, s.y0 - ey, ey - s.y0 - s.rows * s.rowH)), r0, r1, c0, c1 });
      }
    }
    // the nearest walls first: should there be too much, it is the furthest that goes without
    shown.sort((a, b) => a.d - b.d);
    const m = this.mesh.instanceMatrix.array as Float32Array, c = this.mesh.instanceColor!.array as Float32Array;
    let n = 0;
    full: for (const { s, r0, r1, c0, c1 } of shown) {
      for (let j = r0; j < r1; j++) {
        const a = s.from[j * s.cols + c0], z = s.from[j * s.cols + c1];
        if (n + z - a > MOST) break full;
        m.set(s.m.subarray(a * 16, z * 16), n * 16);
        c.set(s.c.subarray(a * 3, z * 3), n * 3);
        n += z - a;
      }
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    for (const [attribute, size] of [[this.mesh.instanceMatrix, 16], [this.mesh.instanceColor!, 3]] as const) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * size);
      attribute.needsUpdate = true;
    }
  }
}

type Put = (u: number, v: number, w: number, h: number, deep: number, color: Rgb, out?: number) => void;

/** a box one unit each way, standing out from z = 0, with no back to it: white, to take its colour */
function stoneBox(): BufferGeometry {
  const box = new BoxGeometry(1, 1, 1).translate(0, 0, 0.5).toNonIndexed();
  const p = box.attributes.position, q = box.attributes.normal;
  const position: number[] = [], normal: number[] = [];
  for (let i = 0; i < p.count; i += 3) {
    if (q.getZ(i) < -0.5) continue;
    for (let k = i; k < i + 3; k++) { position.push(p.getX(k), p.getY(k), p.getZ(k)); normal.push(q.getX(k), q.getY(k), q.getZ(k)); }
  }
  const g = new BufferGeometry();
  const n = position.length / 3;
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  g.setAttribute('aGlow', new BufferAttribute(new Float32Array(n), 1));
  g.computeBoundingSphere();
  return g;
}
