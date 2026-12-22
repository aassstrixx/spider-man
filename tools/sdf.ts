// Small signed-distance-field toolkit used to sculpt the original characters:
// smooth-blended tapered capsules/ellipsoids -> surface-nets mesh -> smoothing.
import type { Vec3 } from '../src/character/rig';

export interface Prim {
  bone: string;
  dist(x: number, y: number, z: number): number;
  k: number; // smooth-union radius
  /** 'sub' carves this shape out of everything listed before it */
  op?: 'sub';
  min: Vec3;
  max: Vec3;
}

/** Tapered capsule from a (radius ra) to b (radius rb). sx/sz squash the cross-section. */
export function cone(bone: string, a: Vec3, b: Vec3, ra: number, rb: number, k = 0.02, sx = 1, sz = 1): Prim {
  const bax = (b[0] - a[0]) / sx, bay = b[1] - a[1], baz = (b[2] - a[2]) / sz;
  const len2 = bax * bax + bay * bay + baz * baz || 1e-9;
  const s = Math.min(sx, sz, 1);
  const R = Math.max(ra, rb) * Math.max(sx, sz, 1) + k;
  return {
    bone, k,
    min: [Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.min(a[2], b[2]) - R],
    max: [Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, Math.max(a[2], b[2]) + R],
    dist(x, y, z) {
      const pax = (x - a[0]) / sx, pay = y - a[1], paz = (z - a[2]) / sz;
      let h = (pax * bax + pay * bay + paz * baz) / len2;
      h = h < 0 ? 0 : h > 1 ? 1 : h;
      const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
      return (Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h)) * s;
    },
  };
}

export function ellipsoid(bone: string, c: Vec3, r: Vec3, k = 0.02): Prim {
  return {
    bone, k,
    min: [c[0] - r[0] - k, c[1] - r[1] - k, c[2] - r[2] - k],
    max: [c[0] + r[0] + k, c[1] + r[1] + k, c[2] + r[2] + k],
    dist(x, y, z) {
      const px = x - c[0], py = y - c[1], pz = z - c[2];
      const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
      const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
      return k1 === 0 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
    },
  };
}

export function fieldDist(prims: Prim[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (const p of prims) {
    const { min, max } = p;
    if (x < min[0] - 0.03 || x > max[0] + 0.03 || y < min[1] - 0.03 || y > max[1] + 0.03 || z < min[2] - 0.03 || z > max[2] + 0.03) continue;
    const e = p.dist(x, y, z);
    if (p.op === 'sub') {
      const h = Math.max(p.k - Math.abs(d + e), 0) / p.k;
      d = Math.max(d, -e) + h * h * p.k * 0.25;
    } else {
      const h = Math.max(p.k - Math.abs(d - e), 0) / p.k;
      d = Math.min(d, e) - h * h * p.k * 0.25;
    }
  }
  return d;
}

export interface RawMesh { positions: number[]; indices: number[] }

/** Naive surface nets over the union of prims. */
export function surfaceNets(prims: Prim[], voxel: number): RawMesh {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of prims) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.min[i]); hi[i] = Math.max(hi[i], p.max[i]); }
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / voxel) + 3);
  for (let i = 0; i < 3; i++) lo[i] -= voxel;
  const [nx, ny, nz] = n;
  const field = new Float32Array(nx * ny * nz);
  // evaluate in blocks: each block only tests the shapes that can reach it
  const B = 8, reach = (B * voxel * Math.sqrt(3)) / 2;
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const a = [lo[0] + bi * voxel, lo[1] + bj * voxel, lo[2] + bk * voxel];
    const near = prims.filter((p) => p.min.every((m, c) => m - 0.03 <= a[c] + B * voxel) && p.max.every((m, c) => m + 0.03 >= a[c]));
    const mid = near.length ? fieldDist(near, a[0] + (B * voxel) / 2, a[1] + (B * voxel) / 2, a[2] + (B * voxel) / 2) : 1e3;
    const skip = Math.abs(mid) > reach * 1.8 + 0.008;
    for (let k = bk; k < Math.min(nz, bk + B); k++) for (let j = bj; j < Math.min(ny, bj + B); j++) for (let i = bi; i < Math.min(nx, bi + B); i++)
      field[i + nx * (j + ny * k)] = skip ? mid : fieldDist(near, lo[0] + i * voxel, lo[1] + j * voxel, lo[2] + k * voxel);
  }

  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const positions: number[] = [];
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Array<number>(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      v[c] = field[i + corner[c][0] + nx * (j + corner[c][1] + ny * (k + corner[c][2]))];
      if (v[c] < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += corner[a][0] + (corner[b][0] - corner[a][0]) * t;
      sy += corner[a][1] + (corner[b][1] - corner[a][1]) * t;
      sz += corner[a][2] + (corner[b][2] - corner[a][2]) * t;
      count++;
    }
    vid[i + nx * (j + ny * k)] = positions.length / 3;
    positions.push(lo[0] + (i + sx / count) * voxel, lo[1] + (j + sy / count) * voxel, lo[2] + (k + sz / count) * voxel);
  }

  const indices: number[] = [];
  const stride = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const at = i + nx * (j + ny * k);
    const inside = field[at] < 0;
    for (let axis = 0; axis < 3; axis++) {
      if ((field[at + stride[axis]] < 0) === inside) continue;
      const u = stride[(axis + 1) % 3], w = stride[(axis + 2) % 3];
      const a = vid[at], b = vid[at - u], c = vid[at - u - w], d = vid[at - w];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      if (inside) indices.push(a, b, c, a, c, d);
      else indices.push(a, c, b, a, d, c);
    }
  }
  return { positions, indices };
}

/** Taubin smoothing removes voxel stair-stepping without shrinking the volume. */
export function smooth(mesh: RawMesh, iterations: number): void {
  const count = mesh.positions.length / 3;
  const nb: Set<number>[] = Array.from({ length: count }, () => new Set<number>());
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const t = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    for (let e = 0; e < 3; e++) { nb[t[e]].add(t[(e + 1) % 3]); nb[t[(e + 1) % 3]].add(t[e]); }
  }
  let p = Float64Array.from(mesh.positions);
  for (let it = 0; it < iterations * 2; it++) {
    const f = it % 2 === 0 ? 0.55 : -0.57;
    const q = Float64Array.from(p);
    for (let i = 0; i < count; i++) {
      if (!nb[i].size) continue;
      for (let a = 0; a < 3; a++) {
        let s = 0;
        for (const j of nb[i]) s += p[j * 3 + a];
        q[i * 3 + a] = p[i * 3 + a] + f * (s / nb[i].size - p[i * 3 + a]);
      }
    }
    p = q;
  }
  mesh.positions = Array.from(p);
}

/** Vertex clustering decimation: keeps silhouettes while cutting triangle count. */
export function cluster(mesh: RawMesh, cell: number): RawMesh {
  const map = new Map<string, number>();
  const sum: number[] = [], cnt: number[] = [], remap: number[] = [];
  for (let i = 0; i < mesh.positions.length / 3; i++) {
    const x = mesh.positions[i * 3], y = mesh.positions[i * 3 + 1], z = mesh.positions[i * 3 + 2];
    const key = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let id = map.get(key);
    if (id === undefined) { id = cnt.length; map.set(key, id); sum.push(0, 0, 0); cnt.push(0); }
    sum[id * 3] += x; sum[id * 3 + 1] += y; sum[id * 3 + 2] += z; cnt[id]++;
    remap[i] = id;
  }
  const positions = sum.map((s, i) => s / cnt[(i / 3) | 0]);
  const indices: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = remap[mesh.indices[i]], b = remap[mesh.indices[i + 1]], c = remap[mesh.indices[i + 2]];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((m, n) => m - n).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    indices.push(a, b, c);
  }
  return { positions, indices };
}

/** Turns a union shape into a carving one (see Prim.op). */
export const carve = (p: Prim): Prim => ({ ...p, op: 'sub' });

/** [s, halfWidth(e1), radius(+e2), radius(-e2), offset(e1), offset(e2), squareness] */
export type Station = [number, number, number, number, number, number, number];

/**
 * A spline tube: smoothly interpolated (super)elliptical cross-sections along one
 * axis. One tube per limb segment gives clean anatomy without the creases that a
 * chain of tapered capsules leaves behind.
 */
export function tube(bone: string, origin: Vec3, u: Vec3, e1: Vec3, e2: Vec3, st: Station[], k = 0.004): Prim {
  const s0 = st[0][0], s1 = st[st.length - 1][0];
  const N = 256;
  const lut = new Float64Array((N + 1) * 6);
  for (let c = 1; c < 7; c++) {
    // monotone cubic so radii never overshoot between stations
    const n = st.length;
    const d = st.slice(0, -1).map((a, i) => (st[i + 1][c] - a[c]) / (st[i + 1][0] - a[0]));
    const m = st.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
    for (let j = 0; j <= N; j++) {
      const s = s0 + ((s1 - s0) * j) / N;
      let i = 0;
      while (i < n - 2 && s > st[i + 1][0]) i++;
      const h = st[i + 1][0] - st[i][0], t = (s - st[i][0]) / h, t2 = t * t, t3 = t2 * t;
      lut[j * 6 + c - 1] = (2 * t3 - 3 * t2 + 1) * st[i][c] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * st[i + 1][c] + (t3 - t2) * h * m[i + 1];
    }
  }
  const min: Vec3 = [1e9, 1e9, 1e9], max: Vec3 = [-1e9, -1e9, -1e9];
  for (const a of st) {
    const R = Math.max(a[1], a[2], a[3]) + k + 0.004;
    for (let i = 0; i < 3; i++) {
      const c = origin[i] + u[i] * a[0] + e1[i] * a[4] + e2[i] * a[5];
      min[i] = Math.min(min[i], c - R); max[i] = Math.max(max[i], c + R);
    }
  }
  return {
    bone, k, min, max,
    dist(x, y, z) {
      const rx = x - origin[0], ry = y - origin[1], rz = z - origin[2];
      const s = rx * u[0] + ry * u[1] + rz * u[2];
      const f = Math.max(0, Math.min(N, ((s - s0) / (s1 - s0)) * N));
      const j = Math.min(N - 1, f | 0), t = f - j, o = j * 6;
      const at = (c: number) => lut[o + c] + (lut[o + 6 + c] - lut[o + c]) * t;
      const lx = rx * e1[0] + ry * e1[1] + rz * e1[2] - at(3);
      const ly = rx * e2[0] + ry * e2[1] + rz * e2[2] - at(4);
      const a = at(0), b = ly >= 0 ? at(1) : at(2), n = at(5);
      const px = Math.abs(lx) / a, py = Math.abs(ly) / b;
      const q = Math.pow(Math.pow(px, n) + Math.pow(py, n), 1 / n);
      let d = -Math.min(a, b);
      if (q > 1e-3) {
        const g = Math.pow(q, 1 - n) * Math.hypot(Math.pow(px, n - 1) / a, Math.pow(py, n - 1) / b);
        if (g > 1e-6) d = Math.max(-Math.min(a, b), (q - 1) / g);
      }
      const cap = Math.max(s0 - s, s - s1);
      return cap > 0 ? Math.hypot(Math.max(d, 0), cap) : Math.max(d, cap);
    },
  };
}

/** Pull vertices back onto the exact isosurface (removes voxel stair-stepping). */
export function project(mesh: RawMesh, prims: Prim[], limit: number, iterations = 2): void {
  const e = 0.0006, p = mesh.positions;
  for (let it = 0; it < iterations; it++) for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    const d = fieldDist(prims, x, y, z);
    const gx = (fieldDist(prims, x + e, y, z) - fieldDist(prims, x - e, y, z)) / (2 * e);
    const gy = (fieldDist(prims, x, y + e, z) - fieldDist(prims, x, y - e, z)) / (2 * e);
    const gz = (fieldDist(prims, x, y, z + e) - fieldDist(prims, x, y, z - e)) / (2 * e);
    const g2 = gx * gx + gy * gy + gz * gz;
    if (g2 < 0.05) continue;
    let k = d / g2;
    const step = Math.abs(k) * Math.sqrt(g2);
    if (step > limit) k *= limit / step;
    p[i] = x - gx * k; p[i + 1] = y - gy * k; p[i + 2] = z - gz * k;
  }
}

/**
 * Quadric edge-collapse decimation. `maxEdge` keeps enough vertices where the
 * surface has to bend with a joint even though it is flat in the bind pose.
 */
export function simplify(mesh: RawMesh, target: number, maxEdge: (x: number, y: number, z: number) => number): RawMesh {
  const P = mesh.positions.slice();
  const count = P.length / 3;
  const tris = mesh.indices.slice();
  const alive = new Uint8Array(tris.length / 3).fill(1);
  const faces: Set<number>[] = Array.from({ length: count }, () => new Set<number>());
  const Q = new Float64Array(count * 10);
  const version = new Int32Array(count);

  const normal = (a: number[], b: number[], c: number[]) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const at = (i: number) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  let live = 0;
  for (let t = 0; t < alive.length; t++) {
    const [a, b, c] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]];
    const n = normal(at(a), at(b), at(c));
    const l = Math.hypot(n[0], n[1], n[2]);
    live++;
    faces[a].add(t); faces[b].add(t); faces[c].add(t);
    if (l < 1e-14) continue;
    const nx = n[0] / l, ny = n[1] / l, nz = n[2] / l, d = -(nx * P[a * 3] + ny * P[a * 3 + 1] + nz * P[a * 3 + 2]), w = l;
    const q = [nx * nx, nx * ny, nx * nz, nx * d, ny * ny, ny * nz, ny * d, nz * nz, nz * d, d * d];
    for (const v of [a, b, c]) for (let k = 0; k < 10; k++) Q[v * 10 + k] += q[k] * w;
  }

  interface Edge { cost: number; a: number; b: number; va: number; vb: number; x: number; y: number; z: number }
  const heap: Edge[] = [];
  const push = (e: Edge) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (heap[up].cost <= e.cost) break;
      heap[i] = heap[up]; i = up;
    }
    heap[i] = e;
  };
  const pop = (): Edge => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = i * 2 + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1].cost < heap[c].cost) c++;
        if (heap[c].cost >= last.cost) break;
        heap[i] = heap[c]; i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  const consider = (a: number, b: number) => {
    const q = Array.from({ length: 10 }, (_, k) => Q[a * 10 + k] + Q[b * 10 + k]);
    const err = (x: number, y: number, z: number) =>
      q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
    const pa = at(a), pb = at(b);
    const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2];
    // tiny length term keeps flat areas evenly spread instead of slivered
    const len2 = (pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2 + (pa[2] - pb[2]) ** 2;
    let best = mid, cost = err(mid[0], mid[1], mid[2]);
    for (const c of [pa, pb]) { const e = err(c[0], c[1], c[2]); if (e < cost) { cost = e; best = c; } }
    push({ cost: Math.max(0, cost) + len2 * len2 * 0.02, a, b, va: version[a], vb: version[b], x: best[0], y: best[1], z: best[2] });
  };
  const neighbours = (v: number) => {
    const out = new Set<number>();
    for (const t of faces[v]) for (let k = 0; k < 3; k++) if (tris[t * 3 + k] !== v) out.add(tris[t * 3 + k]);
    return out;
  };
  for (let i = 0; i < count; i++) for (const j of neighbours(i)) if (j > i) consider(i, j);

  while (live > target && heap.length) {
    const e = pop();
    if (e.va !== version[e.a] || e.vb !== version[e.b]) continue;
    const { a, b } = e;
    const na = neighbours(a), nb = neighbours(b);
    let shared = 0;
    for (const v of na) if (nb.has(v)) shared++;
    if (shared !== 2) continue;
    const limit = maxEdge(e.x, e.y, e.z) ** 2;
    let ok = true;
    for (const set of [na, nb]) for (const v of set) {
      if (v === a || v === b) continue;
      if ((P[v * 3] - e.x) ** 2 + (P[v * 3 + 1] - e.y) ** 2 + (P[v * 3 + 2] - e.z) ** 2 > limit) { ok = false; break; }
    }
    if (!ok) continue;
    for (const [v, other] of [[a, b], [b, a]]) {
      for (const t of faces[v]) {
        const ids = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]];
        if (ids.includes(other)) continue;
        const before = normal(at(ids[0]), at(ids[1]), at(ids[2]));
        const moved = ids.map((i) => (i === v ? [e.x, e.y, e.z] : at(i)));
        const after = normal(moved[0], moved[1], moved[2]);
        const dot = before[0] * after[0] + before[1] * after[1] + before[2] * after[2];
        if (dot <= 0.3 * Math.hypot(before[0], before[1], before[2]) * Math.hypot(after[0], after[1], after[2])) { ok = false; break; }
      }
      if (!ok) break;
    }
    if (!ok) continue;
    P[a * 3] = e.x; P[a * 3 + 1] = e.y; P[a * 3 + 2] = e.z;
    for (let k = 0; k < 10; k++) Q[a * 10 + k] += Q[b * 10 + k];
    for (const t of [...faces[b]]) {
      const ids = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]];
      if (ids.includes(a)) {
        alive[t] = 0; live--;
        for (const v of ids) faces[v].delete(t);
      } else {
        tris[t * 3 + ids.indexOf(b)] = a;
        faces[b].delete(t); faces[a].add(t);
      }
    }
    version[a]++; version[b]++;
    for (const v of neighbours(a)) consider(a, v);
  }

  const remap = new Int32Array(count).fill(-1);
  const positions: number[] = [], indices: number[] = [];
  for (let t = 0; t < alive.length; t++) {
    if (!alive[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = tris[t * 3 + k];
      if (remap[v] < 0) { remap[v] = positions.length / 3; positions.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
      indices.push(remap[v]);
    }
  }
  return { positions, indices };
}
