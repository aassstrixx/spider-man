// The harbour: boats lying at the piers and quays, a marina, and traffic on the
// two rivers and the bay. Ferries cross, a tug shoves its barge, sails lean past.
// Models are built in tools/blender/boats.py; every name and livery is our own.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector3, type Material, type Scene,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import url from '../assets/models/boats.glb?url';
import { dist, rng, UP } from '../core/math';
import type { Physics } from '../physics/Physics';
import type { Grapple } from '../traversal/Grapple';
import { data, onLand, type P } from './city/data';
import { WATER_Y } from './city/ground';
import { playEdge } from './layout';
import { used, whiten, worldUniforms } from './materials';
import { dress } from './vehicleModels';

const KINDS = ['ferry', 'tug', 'tour', 'taxi', 'sail', 'speed', 'barge', 'ship'] as const;
export type BoatKind = (typeof KINDS)[number];

interface Spec {
  length: number; width: number; speed: number;
  colours: string[];
  /** what can be stood on: [x, z, width, length, top above the water], in the boat's own frame */
  decks: [number, number, number, number, number][];
  funnels: [number, number, number][];
  horn?: 'horn' | 'bighorn';
}
const SPECS: Record<BoatKind, Spec> = {
  ferry: { length: 34, width: 9.6, speed: 7.5, colours: ['#1e6a6a', '#2a4a8a', '#8a2a3a'], decks: [[0, 0, 8.2, 24, 4.77], [0, 0, 5.6, 13, 7.4]], funnels: [[0, 9.6, -3], [0, 9.6, 3]], horn: 'bighorn' },
  tug: { length: 17, width: 6.8, speed: 4, colours: ['#a83a2a', '#2a6a4a', '#c87a18'], decks: [[0, -0.5, 4.4, 6.4, 3.93], [0, 1.2, 3.2, 2.8, 6.27]], funnels: [[0, 7, -2.4]], horn: 'horn' },
  tour: { length: 40, width: 9.2, speed: 5.5, colours: ['#1a5aa8', '#a82a3a', '#1a7a5a'], decks: [[0, -2, 8.2, 27, 4.67], [0, -4, 7.4, 20, 7.3]], funnels: [[0, 8.2, -15]], horn: 'bighorn' },
  taxi: { length: 15, width: 5.2, speed: 9, colours: ['#e0a818'], decks: [[0, -1, 4.1, 8.6, 3.67]], funnels: [], horn: 'horn' },
  sail: { length: 10, width: 3.2, speed: 3, colours: ['#2a3a6a', '#a83a30', '#1a6a6a', '#e8e4d8'], decks: [], funnels: [] },
  speed: { length: 7.4, width: 2.7, speed: 15, colours: ['#c82a3a', '#1a2a3a', '#e8e4d8', '#2a8aa8'], decks: [], funnels: [] },
  barge: { length: 42, width: 11, speed: 4, colours: ['#b03a2e', '#2a5a8a', '#2e6e4e'], decks: [[0, -3, 10, 32, 3.8]], funnels: [] },
  ship: { length: 150, width: 24, speed: 5, colours: ['#2a4a7a', '#8a2a2a', '#2a5a4a'], decks: [[0, -5, 23, 130, 7], [0, 5, 18, 82, 12], [0, -50, 17, 9, 21]], funnels: [[0, 25, -62]], horn: 'bighorn' },
};

interface Shape { body: BufferGeometry; rest: BufferGeometry; all: BufferGeometry }
let shapes: Record<BoatKind, Shape>;

export async function loadBoats() {
  if (shapes) return;
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const parts = new Map<string, { body: BufferGeometry[]; rest: BufferGeometry[] }>();
  gltf.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const id = o.name.split('|')[1];
    let p = parts.get(id);
    if (!p) parts.set(id, (p = { body: [], rest: [] }));
    const made = dress(o);
    (made.body ? p.body : p.rest).push(made.geometry);
  });
  shapes = Object.fromEntries(KINDS.map((k) => {
    const p = parts.get(k)!;
    const body = mergeGeometries(p.body)!, rest = mergeGeometries(p.rest)!, all = mergeGeometries([body, rest])!;
    for (const g of [body, rest, all]) { g.computeBoundingSphere(); g.computeBoundingBox(); }
    return [k, { body, rest, all }];
  })) as Record<BoatKind, Shape>;
}

// ---------------------------------------------------------------- routes (checked against the shore)

const HUDSON: P[] = [[-2090, -8997], [-2030, -5998], [-2000, -2999], [-1990, 1], [-1960, 2005], [-1830, 4010], [-1629, 6212], [-1371, 6188], [-1570, 3990], [-1700, 1995], [-1730, -1], [-1740, -3001], [-1770, -6002], [-1830, -9003]];
const EAST: P[] = [[219, 7821], [1310, 6840], [1499, 6514], [1785, 6013], [2013, 5541], [2383, 5146], [2615, 4994], [2865, 4854], [3089, 4701], [3254, 4495], [3381, 4241], [3453, 4000], [3388, 3495], [3267, 2994], [3156, 2490], [2863, 1986], [2586, 1489], [2446, 990], [2257, 594], [2278, 248], [2206, -10], [2073, -304], [2098, -748], [2138, -1197], [2213, -1697], [2268, -2248], [2318, -2898], [2262, -2902], [2212, -2252], [2157, -1703], [2082, -1203], [2042, -752], [2017, -296], [2154, 10], [2222, 252], [2203, 606], [2394, 1010], [2534, 1511], [2815, 2014], [3104, 2510], [3213, 3006], [3332, 3505], [3397, 4000], [3329, 4219], [3206, 4465], [3051, 4659], [2835, 4806], [2585, 4946], [2345, 5104], [1967, 5509], [1735, 5987], [1451, 6486], [1270, 6800], [181, 7779]];
const BAY: P[] = [[-1500, 7300], [-300, 7600], [900, 7900], [400, 8700], [-500, 9500], [-1650, 9250]];

interface Route { at(t: number, out: Vector3): number }

/** round and round a closed line, turning as a long hull does */
function circuit(line: P[], speed: number, start: number, length: number): Route {
  const marks = [0];
  for (let i = 0; i < line.length; i++) marks.push(marks[i] + dist(line[(i + 1) % line.length][0] - line[i][0], line[(i + 1) % line.length][1] - line[i][1]));
  const total = marks[line.length];
  const point = (s: number, out: P): P => {
    const d = ((s % total) + total) % total;
    let i = 0;
    while (marks[i + 1] < d) i++;
    const [ax, az] = line[i], [bx, bz] = line[(i + 1) % line.length], u = (d - marks[i]) / (marks[i + 1] - marks[i]);
    out[0] = ax + (bx - ax) * u;
    out[1] = az + (bz - az) * u;
    return out;
  };
  const a: P = [0, 0], b: P = [0, 0], p: P = [0, 0];
  const reach = Math.max(12, length / 2);
  return {
    at(t, out) {
      const s = start * total + t * speed;
      point(s - reach, a);
      point(s + reach, b);
      point(s, p);
      out.set(p[0], WATER_Y, p[1]);
      return Math.atan2(b[0] - a[0], b[1] - a[1]);
    },
  };
}

/** to and fro between two landings, waiting at each; a double-ender never turns */
function crossing(a: P, b: P, speed: number, start: number): Route {
  const leg = dist(b[0] - a[0], b[1] - a[1]) / speed, wait = 20, total = 2 * (leg + wait);
  const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return {
    at(t, out) {
      let k = (t + start * total) % total;
      const back = k >= total / 2;
      if (back) k -= total / 2;
      let u = Math.max(0, Math.min(1, (k - wait) / leg));
      u = u * u * (3 - 2 * u);
      const v = back ? 1 - u : u;
      out.set(a[0] + (b[0] - a[0]) * v, WATER_Y, a[1] + (b[1] - a[1]) * v);
      return heading;
    },
  };
}

interface Moored { kind: BoatKind; matrix: Matrix4; colour: Color; x: number; z: number }
interface Sailing { kind: BoatKind; route: Route; phase: number; matrix: Matrix4; colour: Color; pos: Vector3; yaw: number; speed: number; wake: Mesh; next: number }

/** how far off boats are still drawn */
const SEEN = 2600;

export class Harbour {
  private moored: Moored[] = [];
  private sailing: Sailing[] = [];
  private meshes = new Map<string, InstancedMesh>();
  private smoke: InstancedMesh;
  private t = 0;
  /** horns sounded since the last update */
  readonly horns: { type: 'horn' | 'bighorn'; x: number; z: number; level: number }[] = [];

  constructor(scene: Scene, material: Material, solid: Material, private physics: Physics, grapple: Grapple) {
    this.marina(scene, solid);
    this.moorAll();
    this.launchAll(scene);
    const counts = new Map<BoatKind, number>();
    for (const b of [...this.moored, ...this.sailing]) counts.set(b.kind, (counts.get(b.kind) ?? 0) + 1);
    for (const [kind, n] of counts) {
      for (const part of ['body', 'rest'] as const) {
        const mesh = new InstancedMesh(shapes[kind][part], material, n);
        mesh.name = `boat/${kind}/${part}`;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.count = 0;
        if (part === 'body') mesh.setColorAt(0, new Color());
        else whiten(mesh);
        scene.add(mesh);
        this.meshes.set(`${kind}/${part}`, mesh);
      }
    }
    for (const b of this.moored) {
      const half = SPECS[b.kind].length / 2;
      grapple.later(b.x, b.z, half, () => grapple.add(shapes[b.kind].all, b.matrix));
    }
    for (const b of this.sailing) {
      grapple.moving({ geometry: shapes[b.kind].all, matrix: (out) => { out.copy(b.matrix); return true; } });
    }
    this.smoke = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ color: '#8a8ea0', transparent: true, opacity: 0.18, depthWrite: false }), 96);
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
  }

  /** a boat tied up, with what can be stood on made solid */
  private moor(kind: BoatKind, x: number, z: number, yaw: number, colour: string) {
    const matrix = new Matrix4().compose(new Vector3(x, WATER_Y, z), new Quaternion().setFromAxisAngle(UP, yaw), new Vector3(1, 1, 1));
    this.moored.push({ kind, matrix, colour: new Color(colour), x, z });
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [u, v, w, d, top] of SPECS[kind].decks) this.physics.addTurned(x + u * c + v * s, WATER_Y + top / 2, z - u * s + v * c, w, top, d, yaw);
  }

  private clear(x: number, z: number, yaw: number, length: number, width: number): boolean {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let i = -2; i <= 2; i++) {
      for (const u of [-width / 2, width / 2]) {
        const v = (i / 4) * length;
        if (onLand(x + u * c + v * s, z - u * s + v * c)) return false;
      }
    }
    return !this.moored.some((b) => dist(b.x - x, b.z - z) < (SPECS[b.kind].length + length) / 2 + 3);
  }

  /** along the faces of quays and piers, a few to each stretch of water front */
  private moorAll() {
    const r = rng(4021), cells = new Map<string, number>();
    for (const { ring } of data.index.land) {
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        const L = dist(bx - ax, bz - az);
        if (L < 12) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L;
        let nx = -tz, nz = tx;
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        const one = onLand(mx + nx * 9, mz + nz * 9), other = onLand(mx - nx * 9, mz - nz * 9);
        if (one === other) continue;
        if (one) { nx = -nx; nz = -nz; }
        if (playEdge(mx, mz).d < 30) continue;
        const cell = `${Math.floor(mx / 450)},${Math.floor(mz / 450)}`;
        if (cells.has(cell) || r() > 0.3) continue;
        const hudson = mx < -900;
        const fits = (['ship', 'tour', 'barge', 'ferry', 'tug', 'taxi', 'sail', 'speed'] as BoatKind[]).filter((k) => SPECS[k].length + 3 < L);
        if (!fits.length) continue;
        // (the big ships are few, and lie on the wide river)
        const liked = fits.filter((k) => (k !== 'ship' || (hudson && r() < 0.35)) && (k !== 'tour' || r() < 0.5) && (k !== 'barge' || !hudson || r() < 0.3));
        const kind = (liked.length ? liked : fits)[(r() * Math.min(4, (liked.length ? liked : fits).length)) | 0];
        const spec = SPECS[kind];
        const out = spec.width / 2 + 1.6, along = (r() - 0.5) * (L - spec.length - 2);
        const x = mx + tx * along + nx * out, z = mz + tz * along + nz * out;
        const yaw = Math.atan2(tx, tz) + (r() < 0.5 ? Math.PI : 0);
        if (!this.clear(x, z, yaw, spec.length, spec.width)) continue;
        this.moor(kind, x, z, yaw, spec.colours[(r() * spec.colours.length) | 0]);
        cells.set(cell, 1);
      }
    }
  }

  /** the boat basin uptown on the Hudson: floating walks with small craft alongside */
  private marina(scene: Scene, material: Material) {
    const r = rng(79), walks: BufferGeometry[] = [];
    const wood = new Color('#8a6a4a');
    const walk = (x: number, z: number, w: number, d: number) => {
      const g = new BoxGeometry(w, 0.5, d).toNonIndexed().translate(x, WATER_Y + 0.15, z);
      const n = g.getAttribute('position').count, colours = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) colours.set([wood.r, wood.g, wood.b], i * 3);
      g.setAttribute('color', new BufferAttribute(colours, 3));
      g.setAttribute('aGlow', new BufferAttribute(new Float32Array(n), 1));
      g.deleteAttribute('uv');
      walks.push(g);
    };
    for (let z = -2790; z <= -2520; z += 30) {
      let shore = -1800;
      while (shore < -800 && !onLand(shore, z)) shore += 2;
      if (shore >= -800 || shore <= -1795) continue;
      walk(shore - 31, z, 60, 2.2);
      for (let k = 0; k < 9; k++) {
        const x = shore - 9 - k * 6;
        for (const side of [-1, 1]) {
          if (r() < 0.3) continue;
          const kind: BoatKind = r() < 0.55 ? 'sail' : 'speed';
          const spec = SPECS[kind], bz = z + side * (spec.length / 2 + 1.6);
          if (onLand(x, bz)) continue;
          this.moor(kind, x, bz, side > 0 ? 0 : Math.PI, spec.colours[(r() * spec.colours.length) | 0]);
        }
      }
    }
    if (walks.length) scene.add(new Mesh(mergeGeometries(walks)!, material));
  }

  private launchAll(scene: Scene) {
    const wakeMat = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: worldUniforms.uTime },
      vertexShader: 'varying vec2 vQ; varying float vFar; void main(){ vQ = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFar = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `
        uniform float uTime; varying vec2 vQ; varying float vFar;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          float back = vQ.y, side = abs(vQ.x - 0.5) * 2.0;
          // two spreading arms and churned water between them
          float arm = smoothstep(0.16, 0.0, abs(side - (0.25 + 0.7 * (1.0 - back))));
          float churn = smoothstep(0.45, 0.9, n(vec2(vQ.x * 14.0, vQ.y * 40.0 + uTime * 5.0))) * smoothstep(0.7, 0.0, side);
          float a = (arm * 0.55 + churn) * back * back * smoothstep(1.0, 0.93, back) * exp(-max(vFar, 0.0) / 1400.0);
          gl_FragColor = vec4(vec3(0.34, 0.42, 0.55) * a, 1.0);
        }`,
    });
    const r = rng(311);
    const launch = (kind: BoatKind, route: (speed: number) => Route, phase = 0) => {
      const spec = SPECS[kind];
      const wake = new Mesh(new PlaneGeometry(spec.width * 3, spec.length * 2.6).rotateX(-Math.PI / 2).translate(0, 0.08, -spec.length * 1.7), wakeMat);
      wake.visible = false;
      scene.add(wake);
      this.sailing.push({ kind, route: route(spec.speed), phase, matrix: new Matrix4(), colour: new Color(spec.colours[(r() * spec.colours.length) | 0]), pos: new Vector3(), yaw: 0, speed: 0, wake, next: 8 + r() * 50 });
    };
    const on = (line: P[], kind: BoatKind, start: number) => launch(kind, (speed) => circuit(line, speed, start, SPECS[kind].length));
    const tow = (line: P[], start: number) => {
      // (a tug pushing its barge: one pace, the barge a length ahead)
      let total = 0;
      for (let i = 0; i < line.length; i++) total += dist(line[(i + 1) % line.length][0] - line[i][0], line[(i + 1) % line.length][1] - line[i][1]);
      launch('tug', () => circuit(line, 4, start, 17));
      launch('barge', () => circuit(line, 4, start + 31 / total, 42));
    };
    const on2 = (line: P[], list: [BoatKind, number][]) => list.forEach(([kind, start]) => on(line, kind, start));
    on2(HUDSON, [['ferry', 0.1], ['ferry', 0.62], ['ship', 0.3], ['tour', 0.47], ['taxi', 0.75], ['sail', 0.02], ['sail', 0.53], ['sail', 0.9], ['speed', 0.2], ['speed', 0.7]]);
    tow(HUDSON, 0.83);
    on2(EAST, [['taxi', 0.05], ['taxi', 0.55], ['tour', 0.36], ['speed', 0.8], ['sail', 0.18]]);
    tow(EAST, 0.68);
    on2(BAY, [['ship', 0.1], ['ferry', 0.45], ['tour', 0.7], ['sail', 0.25], ['sail', 0.85]]);
    for (const [a, b, start] of [[[-1520, -3600], [-2300, -3600], 0], [[-1520, -300], [-2230, -300], 0.4], [[-1520, 2400], [-2180, 2400], 0.75], [[-200, 7350], [200, 8500], 0.2]] as [P, P, number][]) {
      launch('ferry', (speed) => crossing(a, b, speed, start));
    }
  }

  /** (by kind, so that no name is put together for every boat of every frame) */
  private pairs = new Map<BoatKind, { body: InstancedMesh; rest: InstancedMesh }>();
  private scratch = { q: new Quaternion(), tilt: new Quaternion(), one: new Vector3(1, 1, 1), before: new Vector3(), p: new Vector3(), m: new Matrix4(), roll: new Vector3(0, 0, 1) };

  private draw(kind: BoatKind, matrix: Matrix4, colour: Color) {
    let pair = this.pairs.get(kind);
    if (!pair) this.pairs.set(kind, (pair = { body: this.meshes.get(`${kind}/body`)!, rest: this.meshes.get(`${kind}/rest`)! }));
    const { body, rest } = pair;
    body.setMatrixAt(body.count, matrix);
    body.setColorAt(body.count++, colour);
    rest.setMatrixAt(rest.count++, matrix);
  }

  update(dt: number, focus: Vector3) {
    this.t += dt;
    this.horns.length = 0;
    for (const m of this.meshes.values()) m.count = 0;
    for (const b of this.moored) if (dist(b.x - focus.x, b.z - focus.z) < SEEN) this.draw(b.kind, b.matrix, b.colour);
    const { q, tilt, one, before, p, m, roll } = this.scratch;
    let puff = 0;
    for (const b of this.sailing) {
      const spec = SPECS[b.kind];
      before.copy(b.pos);
      b.yaw = b.route.at(this.t, b.pos);
      b.speed = dt > 0 ? Math.min(30, dist(b.pos.x - before.x, b.pos.z - before.z) / dt) : 0;
      const swell = this.t * 0.9 + b.phase;
      b.pos.y = WATER_Y + Math.sin(swell) * 0.07;
      // (sails heel to the wind, the rest only rock)
      q.setFromAxisAngle(UP, b.yaw).multiply(tilt.setFromAxisAngle(roll, b.kind === 'sail' ? 0.12 + Math.sin(swell * 0.8) * 0.03 : Math.sin(swell * 1.2) * 0.012));
      b.matrix.compose(b.pos, q, one);
      const near = dist(b.pos.x - focus.x, b.pos.z - focus.z);
      b.wake.visible = near < 1800 && b.speed > 0.8;
      if (b.wake.visible) {
        // (a double-ender going home leaves its wake the other way)
        const forward = (b.pos.x - before.x) * Math.sin(b.yaw) + (b.pos.z - before.z) * Math.cos(b.yaw) >= 0;
        b.wake.position.set(b.pos.x, WATER_Y, b.pos.z);
        b.wake.rotation.y = forward ? b.yaw : b.yaw + Math.PI;
      }
      if (near < SEEN) this.draw(b.kind, b.matrix, b.colour);
      if (spec.horn) {
        b.next -= dt;
        if (b.next <= 0) {
          b.next = 45 + ((this.t * 7.31 + b.phase) % 1) * 60;
          const level = 1 - dist(near, focus.y) / 500;
          if (level > 0.05) this.horns.push({ type: spec.horn, x: b.pos.x, z: b.pos.z, level });
        }
      }
      if (near > 900) continue;
      for (const [fx, fy, fz] of spec.funnels) {
        for (let k = 0; k < 8 && puff < 96; k++) {
          const age = (this.t * 0.2 + k / 8 + fz * 0.01 + 1) % 1;
          p.set(fx, fy + age * 7, fz - age * age * 9).applyMatrix4(b.matrix);
          const s = 0.4 + age * 1.8;
          this.smoke.setMatrixAt(puff++, m.makeScale(s, s * 0.8, s).setPosition(p));
        }
      }
    }
    this.smoke.count = puff;
    this.smoke.instanceMatrix.needsUpdate = true;
    for (const mesh of this.meshes.values()) used(mesh);
  }

  /** for the tests: how many lie at berth and how many are under way */
  get stats() { return { moored: this.moored.length, sailing: this.sailing.length }; }
  /** where the boats of a kind are, moored first */
  find(kind: BoatKind): { x: number; z: number; moored: boolean }[] {
    return [...this.moored.filter((b) => b.kind === kind).map((b) => ({ x: b.x, z: b.z, moored: true })), ...this.sailing.filter((b) => b.kind === kind).map((b) => ({ x: b.pos.x, z: b.pos.z, moored: false }))];
  }
}
