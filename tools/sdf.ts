// Small signed-distance-field toolkit used to sculpt the original characters:
// smooth-blended tapered capsules/ellipsoids -> surface-nets mesh -> smoothing.
import type { Vec3 } from '../src/character/rig';

export interface Prim {
  bone: string;
  dist(x: number, y: number, z: number): number;
  k: number; // smooth-union radius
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
    const h = Math.max(p.k - Math.abs(d - e), 0) / p.k;
    d = Math.min(d, e) - h * h * p.k * 0.25;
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
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    field[i + nx * (j + ny * k)] = fieldDist(prims, lo[0] + i * voxel, lo[1] + j * voxel, lo[2] + k * voxel);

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

/** [y, halfWidth, halfDepth, zCentre] */
export type Section = [number, number, number, number];

/**
 * Lofted elliptical cross-sections: gives exact control over a torso silhouette.
 * Only the sections between y0 and y1 are used, so one profile can be split per bone.
 */
export function loft(bone: string, sections: Section[], y0: number, y1: number, k = 0.002): Prim {
  const at = (y: number): Section => {
    let i = 0;
    while (i < sections.length - 2 && y > sections[i + 1][0]) i++;
    const p0 = sections[Math.max(0, i - 1)], p1 = sections[i], p2 = sections[i + 1], p3 = sections[Math.min(sections.length - 1, i + 2)];
    const t = Math.max(0, Math.min(1, (y - p1[0]) / (p2[0] - p1[0])));
    // Catmull-Rom so the outline has no kinks at the control sections
    const c = (j: number) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t * t * t);
    return [y, c(1), c(2), c(3)];
  };
  const W = Math.max(...sections.map((s) => s[1])) + 0.03;
  const D = Math.max(...sections.map((s) => s[2] + Math.abs(s[3]))) + 0.03;
  return {
    bone, k,
    min: [-W, y0 - 0.03, -D],
    max: [W, y1 + 0.03, D],
    dist(x, y, z) {
      const [, a, b, zc] = at(Math.max(y0, Math.min(y1, y)));
      const pz = z - zc;
      const q = Math.hypot(x / a, pz / b);
      const g = Math.hypot(x / (a * a), pz / (b * b));
      const side = g === 0 ? -Math.min(a, b) : (q * (q - 1)) / g;
      const cap = Math.max(y0 - y, y - y1);
      return cap > 0 ? Math.hypot(Math.max(side, 0), cap) : Math.max(side, cap);
    },
  };
}
