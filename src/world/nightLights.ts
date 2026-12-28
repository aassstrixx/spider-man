// The city's lights as they carry over miles: every street lamp, the windows of
// towers too far off to be drawn, traffic running up the avenues, the lamps of
// the quays and bridges, their streaks on the water, and the towns across the
// rivers. Close by, the real windows and cars take over and these fade out; the
// glow of a lamp post never does, it sits on the post's own head at any distance.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, Points, ShaderMaterial, Vector2, type Vector3, type WebGLRenderer,
} from 'three';
import { rng } from '../core/math';
import { CHUNK, Flag, inRing, Kind, onLand, Style, data, type P } from './city/data';
import { Crown, crownDepth, crownHue, crownLight, lookOf, tiers, washedSetback } from './city/buildings';
import type { Lamp } from './city/landmarks';
import { shores, WATER_Y } from './city/ground';
import { worldUniforms } from './materials';
import type { Prop } from './layout';
import { GLSL_SKY, skyUniform } from './sky';

/** what a light is, and so from how far off it is worth a point */
const enum What { Lamp, Window, Traffic, Bridge, Post, Arch }

/** room kept for the lamps of the small parks, which are laid out after the start */
const LATER = 6000;

/** linear colours */
const SODIUM = [1, 0.36, 0.06], WARM = [1, 0.57, 0.26], LED = [1, 0.8, 0.6], COOL = [0.66, 0.8, 1], OFFICE = [0.8, 0.9, 1];

class Lights {
  at: number[] = [];
  color: number[] = [];
  move: number[] = [];
  /** phase, what, size */
  info: number[] = [];
  add(x: number, y: number, z: number, c: number[], what: What, size: number, phase: number, power = 1, dx = 0, dz = 0) {
    this.at.push(x, y, z);
    this.color.push(c[0] * power, c[1] * power, c[2] * power);
    this.move.push(dx, 0, dz);
    this.info.push(phase, what, size);
  }
  /**
   * The glow of a lamp post, set at the lamp's head as the post stands (the same
   * measures as its shape in props.ts). Road lamps take the tint of the pool
   * the ground shader paints under them.
   */
  post(p: Prop, phase: number) {
    const small = p.sx < 0.9;
    const c = small ? WARM : hash(Math.floor(p.x / 260), Math.floor(p.z / 260)) > 0.55 ? LED : WARM;
    this.add(p.x + Math.sin(p.rot) * 1.5 * p.sz, p.y + 6.26 * p.sy, p.z + Math.cos(p.rot) * 1.5 * p.sz, c, What.Post, small ? 1.1 : 1.6, phase, small ? 0.7 : 0.95 + 0.5 * phase);
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.at), 3));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.color), 3));
    g.setAttribute('aMove', new BufferAttribute(new Float32Array(this.move), 3));
    g.setAttribute('aInfo', new BufferAttribute(new Float32Array(this.info), 3));
    return g;
  }
}

/** the region that can be seen from the city */
const WEST = -4300, EAST = 7600, NORTH = -14500, SOUTH = 11000;
const seen = (x: number, z: number) => x > WEST && x < EAST && z > NORTH && z < SOUTH;

/** walk a polyline, calling `at` every `step` metres with the way it runs there */
function along(points: P[], step: number, from: number, at: (x: number, z: number, tx: number, tz: number, n: number) => void) {
  let next = from, done = 0, n = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.01) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    for (; next < done + L; next += step) at(ax + tx * (next - done), az + tz * (next - done), tx, tz, n++);
    done += L;
  }
}

/** the ground shader's hash, so that a lamp and its pool agree */
function hash(x: number, z: number): number {
  const f = Math.fround;
  let a = f(f(x * f(123.34)) % 1), b = f(f(z * f(456.21)) % 1);
  a = f(a - Math.floor(a)); b = f(b - Math.floor(b));
  const d = f(f(a * f(a + 45.32)) + f(b * f(b + 45.32)));
  a = f(a + d); b = f(b + d);
  const p = f(a * b);
  return p - Math.floor(p);
}

function streets(out: Lights) {
  const r = rng(4177);
  for (const chunk of data.chunks) {
    // (the lamps were changed to LED in two batches, warm and whiter)
    const lamp = r() < 0.28 ? LED : WARM;
    for (const s of chunk.streets) {
      // (walks and city streets have real posts: their lights are set on those)
      if (s.kind === Kind.Path || s.kind === Kind.Steps) continue;
      const major = s.kind === Kind.Highway || s.kind === Kind.Ramp || s.lanes >= 3;
      const half = s.width / 2 + 0.8, shift = s.shift ?? 0;
      if (s.kind !== Kind.Street) along(s.points, major ? 17 : 23, 6 + r() * 14, (x, z, tx, tz, n) => {
        const v = (n % 2 ? half : -half) + shift;
        out.add(x - tz * v, 8, z + tx * v, major && s.kind === Kind.Highway ? SODIUM : lamp, What.Lamp, major ? 1.8 : 1.35, r(), 0.95 + 0.6 * r());
      });
      // head and tail lights: they run the way the traffic does
      if (!major || s.kind === Kind.Path) continue;
      const ways = s.flags & Flag.With ? [1] : s.flags & Flag.Against ? [-1] : s.flags & Flag.Both ? [1, -1] : [];
      for (const way of ways) {
        for (let i = 0; i < s.points.length - 1; i++) {
          const [ax, az] = s.points[i], [bx, bz] = s.points[i + 1];
          const L = Math.hypot(bx - ax, bz - az);
          if (L < 4) continue;
          const v = shift + way * s.width * 0.22, ox = (-(bz - az) / L) * v, oz = ((bx - ax) / L) * v;
          const cars = Math.floor(L / 24 + r());
          for (let k = 0; k < cars; k++) {
            const sx = way > 0 ? ax : bx, sz = way > 0 ? az : bz;
            out.add(sx + ox, 1, sz + oz, WARM, What.Traffic, 1.5, r(), 1, (bx - ax) * way, (bz - az) * way);
          }
        }
      }
    }
  }
}

/** a few lit windows for each building, to stand in for it once it is too far to be drawn */
function windows(out: Lights) {
  const r = rng(9091);
  for (const chunk of data.chunks) {
    for (const b of chunk.buildings) {
      if (b.h < 9 || b.ring.length < 3) continue;
      const office = b.style === Style.Glass;
      let around = 0;
      for (let i = 0; i < b.ring.length; i++) {
        const [ax, az] = b.ring[i], [bx, bz] = b.ring[(i + 1) % b.ring.length];
        around += Math.hypot(bx - ax, bz - az);
      }
      const n = Math.min(26, Math.floor((b.h * around) / (office ? 320 : 700) + r()));
      for (let k = 0; k < n; k++) {
        // a place on one of the walls
        let d = r() * around, i = 0, x = b.x, z = b.z;
        for (; i < b.ring.length; i++) {
          const [ax, az] = b.ring[i], [bx, bz] = b.ring[(i + 1) % b.ring.length];
          const L = Math.hypot(bx - ax, bz - az);
          if (d <= L && L > 0) { x = ax + ((bx - ax) * d) / L; z = az + ((bz - az) * d) / L; break; }
          d -= L;
        }
        const t = r();
        const c = office ? (t < 0.5 ? OFFICE : t < 0.8 ? COOL : t < 0.9 ? LED : WARM) : t < 0.6 ? WARM : t < 0.85 ? LED : COOL;
        out.add(x, 3 + r() * Math.max(1, b.h - 5), z, c, What.Window, 1.2, r(), 0.5 + 0.6 * r());
      }
    }
  }
}

/**
 * A halo for every lamp of the architectural lighting: along the foot of each
 * washed crown and setback, along each lit strip, and on the corner of those
 * with a red warning light. They carry to any distance, as the street lamps do.
 */
function crowns(out: Lights, landmarks: Lamp[]) {
  const r = rng(5119);
  // (aMove carries the way the wall faces: a lamp is not seen from behind it)
  const row = (ring: P[], y: number, step: number, color: number[], size: number, power: number) => {
    // (which way round the footprint runs tells which side is out)
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; area += ax * bz - bx * az; }
    const way = area > 0 ? 1 : -1;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 3) continue;
      const nx = (way * (bz - az)) / L, nz = (-way * (bx - ax)) / L;
      const n = Math.max(1, Math.round(L / step));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        out.add(ax + (bx - ax) * t + nx * 0.6, y, az + (bz - az) * t + nz * 0.6, color, What.Arch, size, r(), power, nx, nz);
      }
    }
  };
  for (const chunk of data.chunks) {
    for (const b of chunk.buildings) {
      if (b.h <= 28) continue;
      const kind = crownLight(b), look = lookOf(b), hue = crownHue(look.seed);
      for (const tier of tiers(b)) {
        const tall = tier.y1 - tier.y0;
        if (!tier.extra && washedSetback(b, look.style, tier.y0)) row(tier.ring, tier.y0 + 1, 10, [1, 0.66, 0.34], 1.1, 0.8);
        if (tier.y1 < b.h) continue;
        if (kind === Crown.Wash) row(tier.ring, tier.y1 - crownDepth(tall) + 0.8, 9, hue, 1.5, 1);
        else if (kind === Crown.Strip) row(tier.ring, tier.y1 - 1.7, 7, hue, 1.1, 0.9);
        else if (kind === Crown.Beacon && !tier.extra) {
          const [x, z] = tier.ring[0];
          out.add(x, tier.y1 + 1.2, z, [1, 0.05, 0.03], What.Post, 1.2, r(), 1.3);
        }
      }
    }
  }
  for (const l of landmarks) {
    // (the masts and crowns face every way: aMove stays nothing)
    out.add(l.x, l.y, l.z, l.color, What.Arch, l.size, r(), 1, l.nx, l.nz);
  }
}

interface Quay { x: number; z: number; /** unit vector out over the water */ nx: number; nz: number }

/** the lamps along every bank */
function quays(out: Lights): Quay[] {
  const r = rng(6007), found: Quay[] = [];
  for (const ring of shores()) {
    along([...ring, ring[0]], 21, 3, (x, z, tx, tz) => {
      if (!seen(x, z)) return;
      const one = onLand(x - tz * 9, z + tx * 9), other = onLand(x + tz * 9, z - tx * 9);
      if (one === other) return;
      const nx = one ? tz : -tz, nz = one ? -tx : tx;
      out.add(x - nx * 1.5, 4.5, z - nz * 1.5, r() < 0.3 ? SODIUM : r() < 0.6 ? WARM : LED, What.Lamp, 1.6, r(), 1.1);
      found.push({ x: x + nx * 1.2, z: z + nz * 1.2, nx, nz });
    });
  }
  return found;
}

/** the other boroughs and the far shore: streets of lights as far as the eye goes */
function townsAcross(out: Lights) {
  const r = rng(3301), CELL = 1200;
  const taken = new Set<number>();
  const key = (i: number, j: number) => (i + 512) * 1024 + j + 512;
  for (const c of data.chunks) if (c.streets.length > 2) taken.add(key(c.i, c.j));
  for (let cx = WEST; cx < EAST; cx += CELL) {
    for (let cz = NORTH; cz < SOUTH; cz += CELL) {
      // each neighbourhood laid out on a grid of its own
      const turn = (r() - 0.5) * 1.3, cos = Math.cos(turn), sin = Math.sin(turn);
      const reach = CELL * 0.72;
      for (const [across, spacing] of [[false, 88], [true, 250]] as const) {
        for (let v = -reach; v < reach; v += spacing * (0.85 + 0.3 * r())) {
          const main = r() < 0.12, tone = r();
          const c = main ? (tone < 0.5 ? SODIUM : LED) : tone < 0.55 ? SODIUM : tone < 0.86 ? WARM : COOL;
          for (let u = -reach; u < reach; u += main ? 24 : 46) {
            const a = across ? v : u + r() * 10, b = across ? u + r() * 10 : v;
            const x = cx + CELL / 2 + a * cos - b * sin, z = cz + CELL / 2 + a * sin + b * cos;
            if (x < cx || x >= cx + CELL || z < cz || z >= cz + CELL || r() < (main ? 0.05 : 0.3)) continue;
            if (!onLand(x, z) || taken.has(key(Math.floor(x / CHUNK), Math.floor(z / CHUNK))) || (x > -200 && x < 900 && z > -3900 && z < -700 && inRing(x, z, data.park.outline))) continue;
            out.add(x, 6, z, c, What.Lamp, main ? 1.7 : 1.15, r(), (main ? 1 : 0.55) + 0.5 * r());
          }
        }
      }
    }
  }
}

const POINTS_VERTEX = `
  attribute vec3 aColor, aMove, aInfo;
  uniform float uTime, uView, uScale, uOn;
  uniform vec2 uFocus;
  varying vec3 vColor;
  varying float vCore;
  ${GLSL_SKY}
  void main(){
    float phase = aInfo.x, size = aInfo.z;
    int what = int(aInfo.y + 0.5);
    vec3 p = position;
    float len = length(aMove);
    if (what == 2) p += aMove * fract(phase + uTime * 9.0 / max(len, 4.0));
    vec3 ray = p - cameraPosition;
    float dist = length(ray);
    vec3 col = aColor;
    float show;
    if (what == 1) {
      // only past where the buildings themselves are drawn, and fewer as the night goes on
      show = smoothstep(uView - 350.0, uView + 150.0, distance(p.xz, uFocus)) * step(phase, 0.45 * OFFICES + 0.2 * HOMES);
    } else if (what == 2) {
      // red going away, white coming on; fewer in the small hours
      col = dot(aMove.xz, ray.xz) > 0.0 ? vec3(1.0, 0.07, 0.04) : vec3(1.0, 0.9, 0.74);
      show = smoothstep(280.0, 460.0, dist) * step(fract(phase * 7.31), 0.35 + 0.65 * clamp(HOMES, 0.0, 1.0));
    } else if (what == 3) show = smoothstep(90.0, 220.0, dist);
    else if (what == 4) show = smoothstep(2.0, 9.0, dist);
    else if (what == 5) {
      // a building's lamp: not seen from behind its own wall
      vec2 faces = aMove.xz;
      show = smoothstep(4.0, 14.0, dist) * (dot(faces, faces) < 0.5 ? 1.0 : smoothstep(-0.02, 0.2, dot(faces, -normalize(ray.xz))));
    }
    else show = smoothstep(170.0, 420.0, dist);
    // light comes through the air better than shapes do
    float air = exp(-dist * 0.00012 * (1.0 + 7.0 * FOGGY + 1.6 * FALL + 1.6 * SNOW));
    float night = smoothstep(0.55, 0.95, NIGHT);
    float twinkle = 0.88 + 0.12 * sin(uTime * 2.3 + phase * 71.0);
    // (far off many lamps share a pixel: each gives less, or they burn into a slab;
    // and the furthest towns sink into the haze)
    air *= 1.0 - 0.72 * smoothstep(4500.0, 12000.0, dist);
    // (a lamp post is lit whenever the lamps are, and burns without a flicker)
    if (what == 4) { night = uOn; twinkle = 1.0; }
    // (floodlights come on as the dusk deepens, and most go out in the small hours)
    if (what == 5) { night = uOn * smoothstep(0.1, 0.8, NIGHT) * (1.0 - 0.85 * SMALLHOURS); twinkle = 1.0; air = sqrt(air) * (1.0 - 0.6 * smoothstep(1500.0, 5000.0, dist)); }
    vColor = col * show * night * air * twinkle * clamp(1300.0 / dist, what == 5 ? 0.5 : 0.3, 1.1);
    float core = clamp(size * 900.0 / dist, 1.45, 4.0), wide = core;
    if (what == 4) {
      // a soft halo about the lamp, as wide in the street as the lamp's glare is;
      // brought a little forward so that the lamp's own hood does not cut it
      wide = max(core, min(size * 650.0 / dist, 44.0));
      p -= ray * min(0.7 / dist, 0.3);
    } else if (what == 5) {
      // the glare about a floodlight: wide in the air, and never less than a few pixels
      wide = clamp(size * 1400.0 / dist, max(core * 2.6, mix(6.0, 3.0, smoothstep(700.0, 2500.0, dist))), 70.0);
      p -= ray * min(3.5 / dist, 0.3);
    }
    vCore = core / wide;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // (never cut off by the far plane: the lights run to the horizon)
    gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99998);
    gl_PointSize = wide * uScale;
    if (dot(vColor, vColor) < 0.00002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const POINTS_FRAGMENT = `
  varying vec3 vColor;
  varying float vCore;
  void main(){
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = 1.0 - smoothstep(0.45, 1.0, d / vCore);
    float halo = (1.0 - vCore) * pow(max(1.0 - d, 0.0), 2.0);
    float alpha = a * 0.3 + halo * 0.25;
    if (alpha < 0.005) discard;
    // (added light is colour × alpha: a point alone as before, and a post's halo about it)
    gl_FragColor = vec4(vColor * (a * a * 0.36 + halo * 0.9) / alpha, alpha);
  }`;

/** a broken streak on the water, drawn from under each light towards whoever looks */
const STREAK_VERTEX = `
  attribute vec3 aAt, aColor;
  uniform float uTime;
  varying vec3 vColor; varying vec2 vQ; varying float vLen;
  ${GLSL_SKY}
  void main(){
    vec2 to = cameraPosition.xz - aAt.xz;
    float flat_ = length(to);
    to /= max(flat_, 1.0);
    float dist = length(cameraPosition - aAt);
    float len = aAt.y * 4.0 * clamp(cameraPosition.y / 45.0, 0.7, 3.2);
    len = min(len, flat_ * 0.7);
    float wide = max(0.55, dist * 0.0011);
    vec2 side = vec2(-to.y, to.x);
    vec3 w = vec3(aAt.x + to.x * position.y * len + side.x * position.x * wide, ${(WATER_Y + 0.14).toFixed(2)}, aAt.z + to.y * position.y * len + side.y * position.x * wide);
    vQ = position.xy; vLen = len;
    float air = exp(-dist * 0.00016 * (1.0 + 9.0 * FOGGY + 2.0 * FALL));
    vColor = aColor * air * smoothstep(0.55, 0.95, NIGHT);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;
const STREAK_FRAGMENT = `
  uniform float uTime;
  varying vec3 vColor; varying vec2 vQ; varying float vLen;
  float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main(){
    float t = vQ.y * vLen;
    // the chop breaks the streak into short bright dashes that shift about
    float row = floor(t / 1.7 + uTime * 0.9);
    float broken = 0.25 + 0.75 * smoothstep(0.25, 0.8, h(vec2(row, floor(vLen))));
    float sway = (h(vec2(row, 7.0)) - 0.5) * 0.7;
    float a = (1.0 - smoothstep(0.25, 1.0, abs(vQ.x + sway))) * smoothstep(0.0, 0.06, vQ.y) * pow(1.0 - vQ.y, 1.3) * broken;
    gl_FragColor = vec4(vColor * a * 0.42, a * 0.2);
  }`;

export class NightLights {
  readonly group = new Group();
  private uniforms = {
    uTime: worldUniforms.uTime, uSky: skyUniform, uView: { value: 3000 }, uScale: { value: 1 }, uFocus: { value: new Vector2() }, uOn: { value: 0 },
  };
  /** how many lights were placed, for the record */
  readonly count: number;
  private geometry: BufferGeometry;
  /** where the next of the later lamps goes */
  private next: number;

  /** `bridge`: every lamp the bridges hang; `posts`: the lamp posts of streets, squares and the great park; `landmarks`: their floodlights */
  constructor(bridge: Vector3[], posts: Prop[], landmarks: Lamp[]) {
    const lights = new Lights();
    const phases = rng(2207);
    for (const p of posts) lights.post(p, phases());
    streets(lights);
    windows(lights);
    const banks = quays(lights);
    townsAcross(lights);
    crowns(lights, landmarks);
    const r = rng(1931);
    for (const p of bridge) lights.add(p.x, p.y, p.z, LED, What.Bridge, 2.2, r(), 0.9);
    this.count = lights.info.length / 3;
    // (dark, and so not drawn, until a lamp is put there)
    this.next = this.count;
    for (let i = 0; i < LATER; i++) lights.add(0, 0, 0, WARM, What.Post, 0, 0, 0);
    this.geometry = lights.geometry();

    const points = new Points(this.geometry, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: this.uniforms,
      vertexShader: POINTS_VERTEX, fragmentShader: POINTS_FRAGMENT,
    }));
    points.frustumCulled = false;
    const size = new Vector2();
    points.onBeforeRender = (renderer: WebGLRenderer) => {
      const target = renderer.getRenderTarget();
      this.uniforms.uScale.value = (target ? target.height : renderer.getDrawingBufferSize(size).y) / 720;
    };
    this.group.add(points);

    // streaks on the water under the quay lamps and the bridges
    const at: number[] = [], color: number[] = [];
    banks.forEach((q, i) => {
      if (i % 2) return;
      const c = r() < 0.35 ? SODIUM : r() < 0.6 ? WARM : r() < 0.88 ? LED : COOL, power = 0.5 + 0.9 * r();
      // (the middle number is the height of the light: the taller, the longer its streak)
      at.push(q.x, 5 + r() * r() * 12, q.z);
      color.push(c[0] * power, c[1] * power, c[2] * power);
    });
    bridge.forEach((p, i) => {
      if (i % 3 || onLand(p.x, p.z)) return;
      at.push(p.x, p.y * 0.35, p.z);
      color.push(LED[0] * 0.55, LED[1] * 0.55, LED[2] * 0.55);
    });
    const geo = new InstancedBufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 2, 1, 0, 3, 2]);
    geo.setAttribute('aAt', new InstancedBufferAttribute(new Float32Array(at), 3));
    geo.setAttribute('aColor', new InstancedBufferAttribute(new Float32Array(color), 3));
    geo.instanceCount = at.length / 3;
    const streaks = new Mesh(geo as unknown as BufferGeometry, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: this.uniforms,
      vertexShader: STREAK_VERTEX, fragmentShader: STREAK_FRAGMENT, side: 2, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -16,
    }));
    streaks.frustumCulled = false;
    this.group.add(streaks);
  }

  /** lamp posts found after the start */
  addPosts(posts: Prop[]) {
    const lights = new Lights();
    for (const p of posts.slice(0, this.count + LATER - this.next)) lights.post(p, (this.next * 0.618) % 1);
    const n = lights.info.length / 3;
    if (!n) return;
    for (const [name, from] of [['position', lights.at], ['aColor', lights.color], ['aInfo', lights.info]] as const) {
      const attribute = this.geometry.getAttribute(name) as BufferAttribute;
      attribute.array.set(from, this.next * 3);
      attribute.addUpdateRange(this.next * 3, n * 3);
      attribute.needsUpdate = true;
    }
    this.next += n;
  }

  /**
   * `view`: how far the city's buildings are drawn round `focus`; `murk`: how
   * thick the fog or storm is, which brings the lamps on before their hour
   */
  update(focus: Vector3, view: number, night: number, murk: number) {
    const dusk = Math.min(1, Math.max(0, (night - 0.12) / 0.38));
    const on = Math.max(dusk * dusk * (3 - 2 * dusk), 0.6 * murk);
    this.uniforms.uOn.value = on;
    this.group.visible = on > 0.02;
    this.uniforms.uView.value = view;
    this.uniforms.uFocus.value.set(focus.x, focus.z);
  }
}
