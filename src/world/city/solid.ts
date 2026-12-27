// What can be stood on, run up and hooked: the buildings and the ground, made
// solid only around the hero (and ahead of him, and where he is aiming). Each
// footprint is cut into convex pieces so that every collider is a true solid.
import { ShapeUtils, Vector2 } from 'three';
import type { Physics } from '../../physics/Physics';
import { PARAPET, tiers } from './buildings';
import { buildingsNear, onLand, ringArea, type Block, type P } from './data';

const CELL = 96, NEAR = 70, SIGHT = 120;

/** a footprint cut into convex rings: ears, joined back wherever they stay convex */
export function convexParts(ring: P[]): P[][] {
  const faces = ShapeUtils.triangulateShape(ring.map(([x, z]) => new Vector2(x, z)), []);
  const sign = Math.sign(ringArea(ring)) || 1;
  const turn = (a: number, b: number, c: number) => ((ring[b][0] - ring[a][0]) * (ring[c][1] - ring[b][1]) - (ring[b][1] - ring[a][1]) * (ring[c][0] - ring[b][0])) * sign;
  const parts: (number[] | null)[] = faces.map(([a, b, c]) => (turn(a, b, c) < 0 ? [a, c, b] : [a, b, c]));
  const owner = new Map<number, number>();
  const key = (a: number, b: number) => a * 4096 + b;
  parts.forEach((p, i) => p!.forEach((a, k) => owner.set(key(a, p![(k + 1) % p!.length]), i)));
  for (const [edge, i] of owner) {
    const a = Math.floor(edge / 4096), b = edge % 4096;
    const j = owner.get(key(b, a));
    if (j === undefined) continue;
    const p = parts[i], q = parts[j];
    if (!p || !q || i === j) continue;
    const pi = p.indexOf(a), qi = q.indexOf(b);
    if (pi < 0 || qi < 0 || p[(pi + 1) % p.length] !== b || q[(qi + 1) % q.length] !== a) continue;
    // p from b round to a, then q's far side from a back to b
    const merged: number[] = [];
    for (let k = 1; k <= p.length; k++) merged.push(p[(pi + k) % p.length]);
    for (let k = 2; k < q.length; k++) merged.push(q[(qi + k) % q.length]);
    const n = merged.length;
    const convex = [a, b].every((v) => {
      const m = merged.indexOf(v);
      return turn(merged[(m + n - 1) % n], v, merged[(m + 1) % n]) > -0.05;
    });
    if (!convex) continue;
    parts[i] = merged;
    parts[j] = null;
    merged.forEach((v, k) => owner.set(key(v, merged[(k + 1) % n]), i));
  }
  return parts.filter((p): p is number[] => !!p).map((p) => p.map((v) => ring[v]));
}

interface Made { handles: number[]; refs: number }

export class Solids {
  private cells = new Map<number, { blocks: Block[]; ground: number[] }>();
  private made = new Map<Block, Made>();
  private stale = false;
  private wait = 0;
  private pinned = new Set<number>();

  constructor(private physics: Physics) {}

  get colliders() {
    let n = 0;
    for (const m of this.made.values()) n += m.handles.length;
    for (const c of this.cells.values()) n += c.ground.length;
    return n;
  }

  /**
   * Make solid what is near, near where the hero will be in a moment, and along
   * the line of sight, so that a throw bites the very wall aimed at. `all` does
   * it at once, for when he is put somewhere new.
   */
  update(x: number, z: number, vx = 0, vz = 0, sight?: { x: number; z: number; dx: number; dz: number }, all = false) {
    const want = new Map<number, boolean>();
    for (const k of this.pinned) want.set(k, true);
    const lead = Math.min(1.2, 90 / (Math.hypot(vx, vz) + 1e-6));
    const hx = Math.floor(x / CELL), hz = Math.floor(z / CELL);
    for (const [cx, cz] of [[x, z], [x + vx * lead * 0.5, z + vz * lead * 0.5], [x + vx * lead, z + vz * lead]]) {
      for (let i = Math.floor((cx - NEAR) / CELL); i <= Math.floor((cx + NEAR) / CELL); i++) {
        for (let j = Math.floor((cz - NEAR) / CELL); j <= Math.floor((cz + NEAR) / CELL); j++) {
          // (the square he is in, and those he touches, cannot wait)
          const urgent = all || (x > i * CELL - 30 && x < (i + 1) * CELL + 30 && z > j * CELL - 30 && z < (j + 1) * CELL + 30);
          want.set(key(i, j), urgent || !!want.get(key(i, j)));
        }
      }
    }
    if (sight) {
      for (let d = 0; d <= SIGHT; d += CELL / 4) {
        const k = key(Math.floor((sight.x + sight.dx * d) / CELL), Math.floor((sight.z + sight.dz * d) / CELL));
        want.set(k, true);
      }
    }
    let budget = 14, changed = false, near = false;
    for (const [k, urgent] of want) {
      if (this.cells.has(k) || (!urgent && budget <= 0)) continue;
      const i = Math.floor(k / 4096) - 2048, j = (k % 4096) - 2048;
      const cell = { blocks: buildingsNear((i + 0.5) * CELL, (j + 0.5) * CELL, CELL / 2), ground: this.ground(i, j) };
      this.cells.set(k, cell);
      for (const b of cell.blocks) {
        let m = this.made.get(b);
        if (!m) {
          this.made.set(b, (m = { handles: this.raise(b), refs: 0 }));
          budget--;
        }
        m.refs++;
      }
      changed = true;
      near ||= Math.abs(i - hx) <= 1 && Math.abs(j - hz) <= 1;
    }
    // let go well behind, so that pacing to and fro over a line costs nothing
    if (this.cells.size > want.size + 6) {
      // (pinned squares are in `want`, so are never let go)
      for (const [k, cell] of this.cells) {
        if (want.has(k)) continue;
        for (const h of cell.ground) this.physics.drop(h);
        for (const b of cell.blocks) {
          const m = this.made.get(b)!;
          if (--m.refs > 0) continue;
          for (const h of m.handles) this.physics.drop(h);
          this.made.delete(b);
        }
        this.cells.delete(k);
        changed = true;
      }
    }
    this.stale ||= changed;
    this.wait--;
    if (this.stale && (near || all || this.wait <= 0)) {
      this.physics.step();
      this.stale = false;
      this.wait = 6;
    }
  }

  /** keep a whole neighbourhood solid from now on (for tests that look about it) */
  pin(x: number, z: number, reach: number) {
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) this.pinned.add(key(i, j));
    }
    this.update(x, z, 0, 0, undefined, true);
  }

  /** one building: the convex pieces of each of its steps, and the low wall round each roof */
  private raise(b: Block): number[] {
    const out: number[] = [];
    for (const tier of tiers(b)) {
      for (const part of convexParts(tier.ring)) {
        if (Math.abs(ringArea(part)) < 0.6) continue;
        const points = new Float32Array(part.length * 6);
        part.forEach(([x, z], i) => points.set([x, tier.y0 || -1, z, x, tier.y1, z], i * 6));
        const c = this.physics.addHull(points);
        if (c) out.push(c.handle);
      }
      if (b.h < 6 || tier.extra) continue;
      const ring = ringArea(tier.ring) > 0 ? [...tier.ring].reverse() : tier.ring;
      for (let k = 0; k < ring.length; k++) {
        const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 1.2) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        out.push(this.physics.addTurned((ax + bx) / 2 - nx * 0.1, tier.y1 + PARAPET / 2, (az + bz) / 2 - nz * 0.1, 0.36, PARAPET, L, Math.atan2(bx - ax, bz - az)).handle);
      }
    }
    return out;
  }

  /** slabs under the dry part of a square */
  private ground(i: number, j: number): number[] {
    const S = 4, n = CELL / S, x0 = i * CELL, z0 = j * CELL;
    const rows: number[][] = [];
    let dry = 0;
    for (let b = 0; b < n; b++) {
      const runs: number[] = [];
      for (let a = 0, from = -1; a <= n; a++) {
        const land = a < n && onLand(x0 + (a + 0.5) * S, z0 + (b + 0.5) * S);
        if (land) dry++;
        if (land && from < 0) from = a;
        if (!land && from >= 0) { runs.push(from * 1000 + a); from = -1; }
      }
      rows.push(runs);
    }
    const slab = (a0: number, a1: number, b0: number, b1: number) =>
      this.physics.addBox(x0 + ((a0 + a1) / 2) * S, -2, z0 + ((b0 + b1) / 2) * S, (a1 - a0) * S, 4, (b1 - b0) * S).handle;
    if (dry === n * n) return [slab(0, n, 0, n)];
    const out: number[] = [];
    // runs that repeat from row to row become one slab
    const open = new Map<number, number>();
    for (let b = 0; b <= n; b++) {
      const runs = new Set(rows[b] ?? []);
      for (const [run, from] of open) {
        if (runs.has(run)) continue;
        out.push(slab(Math.floor(run / 1000), run % 1000, from, b));
        open.delete(run);
      }
      for (const run of runs) if (!open.has(run)) open.set(run, b);
    }
    return out;
  }
}

const key = (i: number, j: number) => (i + 2048) * 4096 + (j + 2048);
