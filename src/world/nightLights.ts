// The city's lights as they carry over miles: every street lamp, the windows of
// towers too far off to be drawn, traffic running up the avenues, the lamps of
// the quays and bridges, their streaks on the water, and the towns across the
// rivers. Close by, the real lamps, windows and cars take over and these fade out.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, Points, ShaderMaterial, Vector2, type Vector3, type WebGLRenderer,
} from 'three';
import { rng } from '../core/math';
import { CHUNK, Flag, inRing, Kind, onLand, Style, data, type P } from './city/data';
import { shores, WATER_Y } from './city/ground';
import { inPark } from './layout';
import { worldUniforms } from './materials';
import { GLSL_SKY, skyUniform } from './sky';

/** what a light is, and so from how far off it is worth a point */
const enum What { Lamp, Window, Traffic, Bridge }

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

function streets(out: Lights) {
  const r = rng(4177);
  for (const chunk of data.chunks) {
    // (the lamps were changed to LED in two batches, warm and whiter)
    const lamp = r() < 0.28 ? LED : WARM;
    for (const s of chunk.streets) {
      if (s.kind === Kind.Path || s.kind === Kind.Steps) {
        // the park's own post-top lamps: small dots in the dark
        along(s.points, 34, 8, (x, z) => { if (inPark(x, z)) out.add(x, 4, z, WARM, What.Lamp, 1.1, r(), 0.55); });
        continue;
      }
      const major = s.kind === Kind.Highway || s.kind === Kind.Ramp || s.lanes >= 3;
      const half = s.width / 2 + 0.8, shift = s.shift ?? 0;
      along(s.points, major ? 17 : 23, 6 + r() * 14, (x, z, tx, tz, n) => {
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
  uniform float uTime, uView, uScale;
  uniform vec2 uFocus;
  varying vec3 vColor;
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
    else show = smoothstep(170.0, 420.0, dist);
    // light comes through the air better than shapes do
    float air = exp(-dist * 0.00012 * (1.0 + 7.0 * FOGGY + 1.6 * FALL + 1.6 * SNOW));
    float night = smoothstep(0.55, 0.95, NIGHT);
    float twinkle = 0.88 + 0.12 * sin(uTime * 2.3 + phase * 71.0);
    // (far off many lamps share a pixel: each gives less, or they burn into a slab;
    // and the furthest towns sink into the haze)
    air *= 1.0 - 0.72 * smoothstep(4500.0, 12000.0, dist);
    // (the painted picture keeps a quieter blue night: the lamps are a little turned down)
    vColor = col * show * night * air * twinkle * clamp(1300.0 / dist, 0.3, 1.1) * (1.0 - 0.2 * PAINTED);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    // (never cut off by the far plane: the lights run to the horizon)
    gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99998);
    gl_PointSize = clamp(size * 900.0 / dist, 1.45, 4.0) * uScale;
    if (dot(vColor, vColor) < 0.00002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const POINTS_FRAGMENT = `
  varying vec3 vColor;
  void main(){
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = 1.0 - smoothstep(0.45, 1.0, d);
    if (a < 0.02) discard;
    gl_FragColor = vec4(vColor * a * 1.2, a * 0.3);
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
    vColor = aColor * air * smoothstep(0.55, 0.95, NIGHT) * (1.0 - 0.25 * PAINTED);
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
    uTime: worldUniforms.uTime, uSky: skyUniform, uView: { value: 3000 }, uScale: { value: 1 }, uFocus: { value: new Vector2() },
  };
  /** how many lights were placed, for the record */
  readonly count: number;

  /** `bridge`: every lamp the bridges hang */
  constructor(bridge: Vector3[]) {
    const lights = new Lights();
    streets(lights);
    windows(lights);
    const banks = quays(lights);
    townsAcross(lights);
    const r = rng(1931);
    for (const p of bridge) lights.add(p.x, p.y, p.z, LED, What.Bridge, 2.2, r(), 0.9);
    this.count = lights.info.length / 3;

    const points = new Points(lights.geometry(), new ShaderMaterial({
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

  /** `view`: how far the city's buildings are drawn round `focus` */
  update(focus: Vector3, view: number, night: number) {
    this.group.visible = night > 0.5;
    this.uniforms.uView.value = view;
    this.uniforms.uFocus.value.set(focus.x, focus.z);
  }
}
