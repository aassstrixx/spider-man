// The silk line the hero travels on: a core and three twisted fibres of uneven
// thickness, shot with a travelling wave that pulls straight, ending in a small
// sticky tuft where it bites. Geometry is built once; the shape lives in shaders.
import {
  BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial, Vector3, type Scene,
} from 'three';
import { rng } from '../core/math';

const FIBRES = 4, SEGMENTS = 56, SIDES = 4;
/** points of the simulated strand */
const KNOTS = 18;
const SHOT_TIME = 0.09, FALL_TIME = 0.6;

const SHADE = `
  vec3 silk(vec3 n, vec3 world){
    vec3 v = normalize(cameraPosition - world);
    float moon = max(dot(n, normalize(vec3(-0.35, 0.56, -0.62))), 0.0);
    float city = max(dot(n, normalize(vec3(0.78, 0.1, 0.55))), 0.0);
    float face = max(dot(n, v), 0.0);
    // soft, pearly and never bright enough to bloom
    vec3 col = vec3(0.30, 0.34, 0.47) + vec3(0.36, 0.42, 0.44) * moon + vec3(0.22, 0.07, 0.16) * city + vec3(0.14) * face;
    return min(col, vec3(0.74));
  }
  float grain(float x){ return fract(sin(x * 91.7) * 4375.85); }
  float wobble(float x){ float i = floor(x), f = fract(x); return mix(grain(i), grain(i + 1.0), f * f * (3.0 - 2.0 * f)); }
`;

function strandGeometry(): BufferGeometry {
  const count = FIBRES * (SEGMENTS + 1) * SIDES;
  const data = new Float32Array(count * 3);   // t along the line, angle round the fibre, fibre
  const index: number[] = [];
  let v = 0;
  for (let f = 0; f < FIBRES; f++) {
    const start = v;
    for (let s = 0; s <= SEGMENTS; s++) for (let k = 0; k < SIDES; k++) data.set([s / SEGMENTS, (k / SIDES) * Math.PI * 2, f], v++ * 3);
    for (let s = 0; s < SEGMENTS; s++) for (let k = 0; k < SIDES; k++) {
      const a = start + s * SIDES + k, b = start + s * SIDES + ((k + 1) % SIDES);
      index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(data, 3));
  g.setIndex(index);
  return g;
}

/** irregular short fibres splayed flat on the surface, +z pointing out of it */
function tuftGeometry(): BufferGeometry {
  const r = rng(23);
  const pos: number[] = [], nor: number[] = [], index: number[] = [];
  const up = new Vector3(0, 0, 1);
  const thread = (pts: Vector3[], width: number) => {
    const start = pos.length / 3;
    pts.forEach((p, i) => {
      const along = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();
      const side = new Vector3().crossVectors(along, up).normalize();
      const w = width * (1 - (i / (pts.length - 1)) * 0.75);
      for (const [a, b] of [[1, 0.2], [0, 1], [-1, 0.2]]) {
        const n = side.clone().multiplyScalar(a).addScaledVector(up, b).normalize();
        pos.push(p.x + n.x * w, p.y + n.y * w, p.z + n.z * w);
        nor.push(n.x, n.y, n.z);
      }
    });
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 2; k++) {
      const a = start + i * 3 + k;
      index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
    }
  };
  let angle = 0;
  for (let i = 0; i < 17; i++) {
    angle += 0.15 + r() * 0.75;
    const len = 0.14 + r() * r() * 0.52, bend = (r() - 0.5) * 0.7;
    const at = (t: number) => new Vector3(Math.cos(angle + bend * t) * len * t, Math.sin(angle + bend * t) * len * t, 0.015 + 0.05 * (1 - t) * r());
    thread([at(0), at(0.35), at(0.7), at(1)], 0.014 + r() * 0.012);
    // a few threads fork
    if (r() < 0.35) thread([at(0.6), at(0.6).add(new Vector3(Math.cos(angle + 0.9) * len * 0.35, Math.sin(angle + 0.9) * len * 0.35, 0))], 0.008);
  }
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.283, d = r() * 0.08, c = new Vector3(Math.cos(a) * d, Math.sin(a) * d, 0.04);
    thread([c.clone().add(new Vector3(-0.05, 0, -0.02)), c, c.clone().add(new Vector3(0.05, 0.01, -0.02))], 0.035);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(index);
  return g;
}

/** one line from a wrist to a surface */
class Line {
  private u = {
    uP: { value: Array.from({ length: KNOTS }, () => new Vector3()) }, uExtend: { value: 0 }, uTight: { value: 1 },
    uWave: { value: 0 }, uTime: { value: 0 }, uFade: { value: 1 },
  };
  private tuftU = { uFade: { value: 1 }, uGrow: { value: 0 } };
  readonly group = new Group();
  private tuft: Mesh;
  private age = 0;
  private fall = -1;
  private knots = this.u.uP.value;
  private old = Array.from({ length: KNOTS }, () => new Vector3());
  private a = new Vector3();
  private b = new Vector3();
  /** spare length beyond the straight distance, metres */
  private spare = 0;
  private fresh = true;

  constructor(strand: BufferGeometry, tuft: BufferGeometry) {
    const line = new Mesh(strand, new ShaderMaterial({
      uniforms: this.u, transparent: false,
      vertexShader: `
        uniform vec3 uP[${KNOTS}]; uniform float uExtend, uTight, uWave, uTime;
        varying vec3 vN; varying vec3 vW; varying float vM; varying float vF;
        ${SHADE}
        vec3 path(float t){
          // a smooth curve through the simulated points
          float s = t * uExtend * ${(KNOTS - 1).toFixed(1)};
          int i = int(min(floor(s), ${(KNOTS - 2).toFixed(1)}));
          float f = s - float(i);
          vec3 p1 = uP[i], p2 = uP[i + 1], p0 = i > 0 ? uP[i - 1] : 2.0 * p1 - p2, p3 = i < ${KNOTS - 2} ? uP[i + 2] : 2.0 * p2 - p1;
          vec3 p = 0.5 * (2.0 * p1 + (p2 - p0) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f * f + (3.0 * (p1 - p2) + p3 - p0) * f * f * f);
          vec3 d = normalize(uP[${KNOTS - 1}] - uP[0] + vec3(1e-4));
          vec3 side = normalize(cross(d, vec3(0.03, 1.0, 0.01)));
          vec3 over = cross(side, d);
          float len = length(uP[${KNOTS - 1}] - uP[0]);
          float env = sin(3.14159 * t);
          p += (side * sin(t * len * 1.45 - uTime * 62.0) + over * 0.6 * cos(t * len * 1.1 - uTime * 49.0)) * uWave * env;
          return p;
        }
        void main(){
          float t = position.x, ang = position.y, f = position.z;
          float len = length(uP[${KNOTS - 1}] - uP[0]) * max(uExtend, 0.001);
          float m = t * len;                       // metres from the wrist
          vec3 p = path(t);
          vec3 d = normalize(path(min(t + 0.01, 1.0)) - path(max(t - 0.01, 0.0)) + vec3(1e-5));
          vec3 side = normalize(cross(d, vec3(0.03, 1.0, 0.01)));
          vec3 over = cross(side, d);
          float dist = distance(cameraPosition, p);
          float thin = max(1.0, dist / 24.0);      // never thinner than about a pixel
          // it draws thinner under load
          float radius = (f < 0.5 ? 0.02 : 0.0095) * (0.65 + 0.75 * wobble(m * 2.6 + f * 13.0)) * (1.25 - 0.4 * uTight);
          float twist = f * 2.0944 + m * 3.1 + wobble(m * 0.7 + f * 5.0) * 2.2;
          float spread = f < 0.5 ? 0.0 : 0.02 + 0.026 * wobble(m * 1.35 + f * 31.0);
          spread *= (smoothstep(0.0, 0.7, m) * (1.0 - 0.5 * smoothstep(len - 0.5, len, m)) + 0.25) * (1.5 - 0.8 * uTight);
          p += (side * cos(twist) + over * sin(twist)) * spread * min(thin, 2.0);
          vec3 n = side * cos(ang) + over * sin(ang);
          vec3 w = p + n * radius * thin;
          vN = n; vW = w; vM = m; vF = f;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `
        uniform float uFade;
        varying vec3 vN; varying vec3 vW; varying float vM; varying float vF;
        ${SHADE}
        void main(){
          if (uFade < 0.999 && wobble(vM * 4.0 + vF * 19.0) > uFade * 1.15 - 0.05) discard;
          vec3 col = silk(normalize(vN), vW);
          col *= 0.86 + 0.14 * wobble(vM * 9.0 + vF * 3.0);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    line.frustumCulled = false;
    this.tuft = new Mesh(tuft, new ShaderMaterial({
      uniforms: this.tuftU, side: 2,
      vertexShader: `
        uniform float uGrow;
        varying vec3 vN; varying vec3 vW; varying float vR;
        void main(){
          vec3 p = position * vec3(uGrow, uGrow, 1.0);
          vec4 w = modelMatrix * vec4(p, 1.0);
          vN = normalize(mat3(modelMatrix) * normal); vW = w.xyz; vR = length(position.xy);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float uFade; varying vec3 vN; varying vec3 vW; varying float vR;
        ${SHADE}
        void main(){
          if (uFade < 0.999 && wobble(vR * 40.0) > uFade * 1.15 - 0.05) discard;
          gl_FragColor = vec4(silk(normalize(vN), vW), 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.group.add(line, this.tuft);
    this.group.visible = false;
  }

  get busy() { return this.group.visible; }

  shoot(to: Vector3, normal: Vector3 | null, from: Vector3) {
    this.age = 0;
    this.fall = -1;
    this.fresh = true;
    this.u.uFade.value = this.tuftU.uFade.value = 1;
    this.group.visible = true;
    const n = normal ?? from.clone().sub(to).normalize();
    this.tuft.position.copy(to).addScaledVector(n, 0.03);
    this.tuft.lookAt(this.tuft.position.clone().add(n));
    this.tuft.rotateZ((to.x + to.y * 3.1) % 6.28);
  }

  /** `slack` is how much spare line there is (negative when stretched), 0..1 */
  hold(from: Vector3, to: Vector3, slack: number) {
    this.a.copy(from);
    this.b.copy(to);
    const len = from.distanceTo(to);
    this.spare = Math.max(0, slack) * len * 0.16;
    this.u.uTight.value = 1 - Math.min(1, Math.max(0, slack) * 3);
    if (this.fresh) {
      this.fresh = false;
      // thrown with a flick: the points leave the hand with a sideways kick that rings down
      const side = new Vector3().subVectors(to, from).cross(new Vector3(0.1, 1, 0.05)).normalize();
      this.knots.forEach((k, i) => {
        const t = i / (KNOTS - 1);
        k.lerpVectors(from, to, t);
        this.old[i].copy(k).addScaledVector(side, Math.sin(t * Math.PI * 3) * 0.14).y += Math.sin(t * Math.PI) * 0.06;
      });
    }
    const settled = Math.max(0, this.age - SHOT_TIME);
    this.u.uExtend.value = Math.min(1, this.age / SHOT_TIME);
    this.u.uWave.value = Math.min(0.3, 0.05 + len * 0.004) * Math.exp(-settled * 11);
    this.tuftU.uGrow.value = this.age < SHOT_TIME ? 0 : Math.min(1, 0.35 + settled * 12);
  }

  drop() {
    if (!this.group.visible) return;
    this.fall = 0;
    this.spare = this.a.distanceTo(this.b) * 0.04;
  }

  /** a verlet strand: its end stays exactly on the spot it bit, the other in the hand or loose */
  private simulate(dt: number) {
    const k = this.knots, loose = this.fall >= 0, n = KNOTS - 1;
    const segment = (this.a.distanceTo(this.b) + this.spare) / n;
    const h = Math.min(dt, 1 / 30);
    for (let i = 0; i <= n; i++) {
      if (i === n || (i === 0 && !loose)) continue;
      const p = k[i], was = this.old[i];
      const drag = loose ? 0.975 : 0.9;
      const vx = (p.x - was.x) * drag, vy = (p.y - was.y) * drag, vz = (p.z - was.z) * drag;
      was.copy(p);
      p.x += vx; p.y += vy - (loose ? 16 : 9) * h * h; p.z += vz;
      if (loose) p.x += Math.sin(this.u.uTime.value * 13 + i * 1.7) * 0.012;
    }
    if (!loose) k[0].copy(this.a);
    k[n].copy(this.b);
    const d = new Vector3();
    for (let it = 0; it < 14; it++) {
      for (let j = 0; j < n; j++) {
        // alternate the direction of the passes so tension travels both ways
        const i = it % 2 ? n - 1 - j : j;
        const p = k[i], q = k[i + 1];
        d.subVectors(q, p);
        const len = d.length();
        if (len < 1e-5) continue;
        d.multiplyScalar((len - segment) / len);
        const pinP = i === 0 && !loose, pinQ = i + 1 === n;
        if (!pinP) p.addScaledVector(d, pinQ ? 1 : 0.5);
        if (!pinQ) q.addScaledVector(d, pinP ? -1 : -0.5);
      }
    }
  }

  update(dt: number) {
    if (!this.group.visible) return;
    this.age += dt;
    this.u.uTime.value += dt;
    if (dt > 0) this.simulate(dt);
    if (this.fall < 0) return;
    // let go: the loose end drops and flutters under the tuft while the silk frays away
    this.fall += dt;
    const t = this.fall / FALL_TIME;
    if (t >= 1) { this.group.visible = false; this.fall = -1; return; }
    this.u.uWave.value = 0.06 * (1 - t);
    this.u.uFade.value = this.tuftU.uFade.value = 1 - t * t;
  }
}

/** a small pool of lines per wrist, so a released one can fall while the next flies */
export class WebStrands {
  private lines: Line[][];
  private live: (Line | null)[] = [null, null];
  private ends = [new Vector3(), new Vector3()];

  constructor(scene: Scene) {
    const strand = strandGeometry(), tuft = tuftGeometry();
    this.lines = [0, 1].map(() => [new Line(strand, tuft), new Line(strand, tuft), new Line(strand, tuft)]);
    for (const l of this.lines.flat()) scene.add(l.group);
  }

  /** call every step; pass nulls to let go of the line in this `hand` */
  set(hand: 0 | 1, from: Vector3 | null, to: Vector3 | null, normal: Vector3 | null = null, slack = 0) {
    let line = this.live[hand];
    if (!from || !to) {
      line?.drop();
      this.live[hand] = null;
      return;
    }
    // a new target means a new shot; small moves are the same line following
    if (!line || this.ends[hand].distanceToSquared(to) > 9) {
      line?.drop();
      line = this.lines[hand].find((l) => !l.busy) ?? this.lines[hand][0];
      line.shoot(to, normal, from);
      this.live[hand] = line;
    }
    this.ends[hand].copy(to);
    line.hold(from, to, slack);
  }

  update(dt: number) {
    for (const l of this.lines.flat()) l.update(dt);
  }
}
