// The birds of the city: pigeons sitting along the parapets and pecking about the
// pavements, which get up in a clatter when the hero comes on them; flocks
// wheeling overhead; ducks on the water in the park. All of them are one
// instanced mesh of one little bird, whose wings the shader lifts and folds.
import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, MeshToonMaterial,
  type Scene, type Vector3,
} from 'three';
import { clamp, dist, rng } from '../core/math';
import { PARAPET, tiers } from './city/buildings';
import { buildingsNear, inRing } from './city/data';
import { parkHeight, waterAt } from './city/park';
import { inPark } from './layout';
import { worldGradient } from './materials';

const CAPACITY = 220;
/** so near a sitting bird that it takes wing, at a walk and at speed */
const SHY = 8, SHY_FAST = 15;

type Home = 'roof' | 'ground' | 'sky' | 'duck';
interface Bird { x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; phase: number; size: number; color: Color }
interface Flock {
  home: Home; birds: Bird[];
  /** the middle of it: where they sit, or what they wheel about */
  x: number; y: number; z: number;
  /** seconds since they took fright; below 0 while they sit */
  fled: number;
  radius: number; turn: number; angle: number;
}

const PIGEONS = ['#62697a', '#505666', '#767a86', '#3c404c', '#6a5a52', '#aaa8a4'].map((c) => new Color(c));
const GULLS = ['#f4f4f0', '#e4e6ea', '#cfd4dc'].map((c) => new Color(c));
const DUCKS = ['#8a6a44', '#a08058', '#2e6a4a', '#e8e4d8', '#6a5238'].map((c) => new Color(c));

export class Birds {
  private mesh: InstancedMesh;
  private pose: InstancedBufferAttribute;
  private flocks: Flock[] = [];
  private r = rng(9157);
  private clock = 0;
  private looked = 0;
  /** wings heard since the last update */
  readonly calls: { type: 'pigeons'; x: number; z: number; level: number }[] = [];

  constructor(scene: Scene) {
    const geometry = birdGeometry();
    this.pose = new InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2);
    this.pose.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aPose', this.pose);
    this.mesh = new InstancedMesh(geometry, birdMaterial(), CAPACITY);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.userData = { noReflect: true, birds: true };
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  private bird(x: number, y: number, z: number, yaw: number, size: number, colors: Color[]): Bird {
    return { x, y, z, yaw, vx: 0, vy: 0, vz: 0, phase: this.r() * 6.283, size, color: colors[(this.r() * colors.length) | 0] };
  }

  /** a row of pigeons along the edge of a roof near by, and not far above or below */
  private onRoof(focus: Vector3): Flock | null {
    const r = this.r;
    const near = buildingsNear(focus.x, focus.z, 55).filter((b) => b.h > 7 && b.h < focus.y + 60 && b.h > focus.y - 90);
    if (!near.length) return null;
    const b = near[(r() * near.length) | 0];
    const steps = tiers(b).filter((t) => !t.extra), tier = steps[(r() * steps.length) | 0];
    if (!tier) return null;
    const ring = tier.ring, k = (r() * ring.length) | 0;
    const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 2.5) return null;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    // (which side of the edge is out of doors)
    const out = inRing((ax + bx) / 2 - tz * 0.4, (az + bz) / 2 + tx * 0.4, ring) ? -1 : 1;
    const nx = -tz * out, nz = tx * out, y = tier.y1 + PARAPET, face = Math.atan2(nx, nz);
    const birds: Bird[] = [];
    let u = 0.4 + r() * Math.max(0, L - 4);
    for (let n = 2 + ((r() * 6) | 0); n > 0 && u < L - 0.3; n--, u += 0.3 + r() * r() * 1.4) {
      const x = ax + tx * u - nx * 0.1, z = az + tz * u - nz * 0.1;
      // (most look out over the street, a few the other way)
      birds.push(this.bird(x, y, z, face + (r() < 0.2 ? Math.PI : 0) + (r() - 0.5) * 0.9, 1.25, PIGEONS));
    }
    const m = birds[birds.length >> 1];
    if (!m || dist(m.x - focus.x, m.y - focus.y, m.z - focus.z) < SHY * 2) return null;
    // (not where another step of the building stands on them)
    if (steps.some((t) => t !== tier && t.y1 > y && t.y0 < y && inRing(m.x, m.z, t.ring))) return null;
    return { home: 'roof', birds, x: m.x, y, z: m.z, fled: -1, radius: 0, turn: 0, angle: 0 };
  }

  /** pigeons about a patch of pavement or grass */
  private onGround(focus: Vector3): Flock | null {
    const r = this.r;
    const u = r() * 6.283, far = 20 + r() * 40, cx = focus.x + Math.sin(u) * far, cz = focus.z + Math.cos(u) * far;
    const park = inPark(cx, cz);
    const clear = (x: number, z: number) => (park ? waterAt(x, z) === null : !buildingsNear(x, z, 1.5).some((b) => inRing(x, z, b.ring)));
    // (off the park they keep to the walls, out of the traffic)
    if (!clear(cx, cz) || (!park && !buildingsNear(cx, cz, 4).length)) return null;
    const birds: Bird[] = [];
    for (let n = 5 + ((r() * 7) | 0); n > 0; n--) {
      const x = cx + (r() - 0.5) * 4, z = cz + (r() - 0.5) * 4;
      if (clear(x, z)) birds.push(this.bird(x, park ? parkHeight(x, z) : 0.02, z, r() * 6.283, 1.25, PIGEONS));
    }
    return birds.length ? { home: 'ground', birds, x: cx, y: birds[0].y, z: cz, fled: -1, radius: 0, turn: 0, angle: 0 } : null;
  }

  /** ducks idling on a lake */
  private onWater(focus: Vector3): Flock | null {
    const r = this.r;
    for (let t = 0; t < 8; t++) {
      const u = r() * 6.283, far = 14 + r() * 80, cx = focus.x + Math.sin(u) * far, cz = focus.z + Math.cos(u) * far;
      const level = waterAt(cx, cz);
      if (level === null || waterAt(cx + 3, cz) === null || waterAt(cx - 3, cz) === null || waterAt(cx, cz + 3) === null || waterAt(cx, cz - 3) === null) continue;
      const birds: Bird[] = [];
      for (let n = 3 + ((r() * 5) | 0); n > 0; n--) birds.push(this.bird((r() - 0.5) * 4, level - 0.07, (r() - 0.5) * 4, 0, 1.5 + r() * 0.3, DUCKS));
      return { home: 'duck', birds, x: cx, y: level, z: cz, fled: -1, radius: 1, turn: (r() < 0.5 ? -1 : 1) * 0.05, angle: r() * 6.283 };
    }
    return null;
  }

  /** a flock wheeling in the open sky */
  private inSky(focus: Vector3): Flock {
    const r = this.r;
    const u = r() * 6.283, far = 50 + r() * 170;
    const gulls = r() < 0.4;
    const birds: Bird[] = [];
    for (let n = 8 + ((r() * 9) | 0); n > 0; n--) birds.push(this.bird((r() - 0.5) * 12, (r() - 0.5) * 5, (r() - 0.5) * 12, 0, gulls ? 2.6 : 1.5, gulls ? GULLS : PIGEONS));
    const radius = 22 + r() * 34;
    return {
      home: 'sky', birds, x: focus.x + Math.sin(u) * far, z: focus.z + Math.cos(u) * far, y: clamp(focus.y + 25 + r() * 70, 45, 320),
      fled: -1, radius, turn: ((r() < 0.5 ? -1 : 1) * (7 + r() * 4)) / radius, angle: r() * 6.283,
    };
  }

  /** flocks that are out of sight go, and new ones settle elsewhere */
  private settle(focus: Vector3) {
    const REACH: Record<Home, number> = { roof: 100, ground: 90, sky: 380, duck: 150 };
    this.flocks = this.flocks.filter((f) => (f.fled < 0 || f.fled < 7) && dist(f.x - focus.x, f.z - focus.z) < REACH[f.home] && (f.home !== 'roof' || Math.abs(f.y - focus.y) < 110));
    const many = (home: Home) => this.flocks.reduce((n, f) => n + (f.home === home ? 1 : 0), 0);
    const add = (f: Flock | null) => { if (f) this.flocks.push(f); };
    if (many('sky') < 4) add(this.inSky(focus));
    for (let i = 0; i < 3 && many('roof') < 11; i++) add(this.onRoof(focus));
    if (focus.y < 45 && many('ground') < 3) add(this.onGround(focus));
    if (many('duck') < 4 && inPark(focus.x, focus.z)) add(this.onWater(focus));
  }

  update(dt: number, focus: Vector3, speed: number) {
    this.clock += dt;
    this.calls.length = 0;
    if ((this.looked -= dt) <= 0) {
      this.looked = 0.35;
      this.settle(focus);
    }
    const shy = speed > 16 ? SHY_FAST : SHY;
    const m = this.mesh.instanceMatrix.array as Float32Array, c = this.mesh.instanceColor!.array as Float32Array, pose = this.pose.array as Float32Array;
    let n = 0;
    const draw = (b: Bird, x: number, y: number, z: number, yaw: number, pitch: number, wing: number, open: number) => {
      if (n >= CAPACITY) return;
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), s = b.size;
      const at = n * 16;
      m[at] = cy * s; m[at + 1] = 0; m[at + 2] = -sy * s; m[at + 3] = 0;
      m[at + 4] = sy * sp * s; m[at + 5] = cp * s; m[at + 6] = cy * sp * s; m[at + 7] = 0;
      m[at + 8] = sy * cp * s; m[at + 9] = -sp * s; m[at + 10] = cy * cp * s; m[at + 11] = 0;
      m[at + 12] = x; m[at + 13] = y; m[at + 14] = z; m[at + 15] = 1;
      c[n * 3] = b.color.r; c[n * 3 + 1] = b.color.g; c[n * 3 + 2] = b.color.b;
      pose[n * 2] = wing; pose[n * 2 + 1] = open;
      n++;
    };
    for (const f of this.flocks) {
      if ((f.home === 'roof' || f.home === 'ground') && f.fled < 0 && dist(f.x - focus.x, f.y - focus.y, f.z - focus.z) < shy + 5) {
        if (f.birds.some((b) => dist(b.x - focus.x, b.y - focus.y, b.z - focus.z) < shy)) this.fright(f, focus);
      }
      if (f.fled >= 0) f.fled += dt;
      if (f.home === 'sky' || f.home === 'duck') f.angle += f.turn * dt;
      if (f.home === 'sky') {
        const cx = f.x + Math.sin(f.angle) * f.radius, cz = f.z + Math.cos(f.angle) * f.radius;
        const yaw = f.angle + (f.turn > 0 ? Math.PI / 2 : -Math.PI / 2);
        for (const b of f.birds) {
          const t = this.clock + b.phase * 3;
          // (a spell of beating, then a glide)
          const beating = Math.sin(t * 0.7 + b.phase) > -0.2;
          draw(b, cx + b.x + Math.sin(t * 0.9) * 1.4, f.y + b.y + Math.sin(t * 1.3 + b.phase) * 0.8, cz + b.z + Math.cos(t * 0.8) * 1.4, yaw, 0, beating ? Math.sin(t * 9) * 0.75 : 0.18, 1);
        }
      } else if (f.home === 'duck') {
        for (const b of f.birds) {
          const a = f.angle + b.phase * 0.25, far = 1.5 + Math.abs(b.x) * 1.6;
          draw(b, f.x + Math.sin(a) * far + b.x, b.y + Math.sin(this.clock * 2 + b.phase) * 0.012, f.z + Math.cos(a) * far + b.z, a + (f.turn > 0 ? Math.PI / 2 : -Math.PI / 2), 0, 0, 0);
        }
      } else if (f.fled < 0) {
        for (const b of f.birds) {
          const t = this.clock * 0.8 + b.phase * 5;
          // (now and then a turn, and on the ground a peck at something)
          const look = Math.floor(t * 0.45) * 1.7 + b.phase;
          const peck = f.home === 'ground' ? Math.max(0, Math.sin(t * 6)) * (Math.sin(t * 0.9) > 0.3 ? 0.75 : 0) : 0;
          draw(b, b.x, b.y, b.z, b.yaw + Math.sin(look) * (f.home === 'ground' ? 1.4 : 0.25), peck, 0, 0);
        }
      } else {
        for (const b of f.birds) {
          // (each a moment after the next; then away, climbing, and levelling off)
          const t = f.fled - (b.phase % 1) * 0.3;
          if (t > 0) {
            b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
            b.vy += (0.6 - b.vy) * Math.min(1, dt * 0.55);
          }
          draw(b, b.x, b.y, b.z, t > 0 ? Math.atan2(b.vx, b.vz) : b.yaw, t > 0 ? -Math.min(0.5, b.vy * 0.08) : 0, t > 0 ? Math.sin(t * 21 + b.phase) * 1.05 : 0, t > 0 ? 1 : 0);
        }
      }
    }
    this.mesh.count = n;
    for (const [attribute, size] of [[this.mesh.instanceMatrix, 16], [this.mesh.instanceColor!, 3], [this.pose, 2]] as const) {
      attribute.clearUpdateRanges();
      if (!n) continue;
      attribute.addUpdateRange(0, n * size);
      attribute.needsUpdate = true;
    }
  }

  private fright(f: Flock, from: Vector3) {
    f.fled = 0;
    const r = this.r;
    for (const b of f.birds) {
      const u = Math.atan2(b.x - from.x, b.z - from.z) + (r() - 0.5) * 1.8, speed = 5 + r() * 4;
      b.vx = Math.sin(u) * speed; b.vz = Math.cos(u) * speed; b.vy = 3 + r() * 3;
    }
    const d = dist(f.x - from.x, f.z - from.z);
    this.calls.push({ type: 'pigeons', x: f.x, z: f.z, level: clamp(1 - d / 40, 0.2, 1) });
  }
}

/** a bird of two dozen triangles, facing +z and standing on the origin */
function birdGeometry(): BufferGeometry {
  const position: number[] = [], color: number[] = [], wing: number[] = [];
  type V = [number, number, number];
  const tri = (a: V, b: V, c: V, shade: V, w: [number, number, number] = [0, 0, 0]) => {
    position.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) color.push(...shade);
    wing.push(...w);
  };
  /** eight faces about six points */
  const gem = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, top: V, under: V) => {
    const up: V = [cx, cy + ry, cz], down: V = [cx, cy - ry, cz];
    const round: V[] = [[cx, cy, cz + rz], [cx + rx, cy, cz], [cx, cy, cz - rz], [cx - rx, cy, cz]];
    for (let i = 0; i < 4; i++) {
      const a = round[i], b = round[(i + 1) % 4];
      tri(up, a, b, top);
      tri(down, b, a, under);
    }
  };
  const body: V = [1, 1, 1], belly: V = [0.82, 0.82, 0.86], head: V = [0.55, 0.6, 0.7], dark: V = [0.34, 0.34, 0.38], feet: V = [0.9, 0.3, 0.25];
  gem(0, 0.13, 0, 0.085, 0.085, 0.17, body, belly);
  gem(0, 0.235, 0.13, 0.048, 0.05, 0.058, head, head);
  tri([-0.015, 0.235, 0.18], [0.015, 0.235, 0.18], [0, 0.222, 0.232], [0.8, 0.55, 0.2]);
  tri([0, 0.14, -0.12], [-0.07, 0.13, -0.29], [0.07, 0.13, -0.29], dark);
  for (const s of [-1, 1]) {
    tri([s * 0.03, 0.07, 0.02], [s * 0.045, 0, 0.03], [s * 0.015, 0, 0.02], feet);
    // the wing: inner half, then the darker tip; its last number says how far out it is
    const root: V = [s * 0.06, 0.16, 0.08], rear: V = [s * 0.06, 0.16, -0.09], mid: V = [s * 0.22, 0.16, 0.06], back: V = [s * 0.2, 0.16, -0.07], tip: V = [s * 0.4, 0.16, -0.03];
    tri(root, mid, back, body, [0, 0.5, 0.5]);
    tri(root, back, rear, body, [0, 0.5, 0]);
    tri(mid, tip, back, dark, [0.5, 1, 0.5]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  g.setAttribute('aWing', new BufferAttribute(new Float32Array(wing), 1));
  g.computeVertexNormals();
  return g;
}

function birdMaterial(): MeshToonMaterial {
  const m = new MeshToonMaterial({ vertexColors: true, gradientMap: worldGradient(), side: DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute float aWing; attribute vec2 aPose;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float side = sign(position.x), root = 0.06;
        // (the wing's points lie level at this height, root and all)
        bool onWing = abs(position.y - 0.16) < 0.001 && abs(position.x) > 0.055;
        if (onWing) {
          if (aPose.y > 0.5) {
            float out_ = abs(position.x) - root;
            transformed.x = side * (root + out_ * cos(aPose.x));
            transformed.y += out_ * sin(aPose.x);
          } else {
            // folded along the back
            transformed.x = side * (0.088 - 0.06 * aWing);
            transformed.y += 0.012 * (1.0 - aWing) - 0.02 * aWing;
            transformed.z -= 0.2 * aWing;
          }
        }
      }`);
  };
  m.customProgramCacheKey = () => 'bird';
  return m;
}
