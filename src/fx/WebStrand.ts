// The silk line the hero travels on: a core and three twisted fibres of uneven
// thickness, shot with a travelling wave that pulls straight, ending in a small
// sticky tuft where it bites. Geometry is built once; the shape lives in shaders.
import {
  BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial, Vector3, type Scene,
} from 'three';
import { rng } from '../core/math';

const FIBRES = 4, SEGMENTS = 56, SIDES = 4;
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
    uA: { value: new Vector3() }, uB: { value: new Vector3() }, uExtend: { value: 0 }, uSag: { value: 0 },
    uWave: { value: 0 }, uTime: { value: 0 }, uFade: { value: 1 },
  };
  private tuftU = { uFade: { value: 1 }, uGrow: { value: 0 } };
  readonly group = new Group();
  private tuft: Mesh;
  private age = 0;
  private fall = -1;
  private free = new Vector3();

  constructor(strand: BufferGeometry, tuft: BufferGeometry) {
    const line = new Mesh(strand, new ShaderMaterial({
      uniforms: this.u, transparent: false,
      vertexShader: `
        uniform vec3 uA; uniform vec3 uB; uniform float uExtend, uSag, uWave, uTime;
        varying vec3 vN; varying vec3 vW; varying float vM; varying float vF;
        ${SHADE}
        vec3 path(float t){
          float s = t * uExtend;
          vec3 p = mix(uA, uB, s);
          p.y -= uSag * 4.0 * s * (1.0 - s);
          vec3 d = normalize(uB - uA + vec3(1e-4));
          vec3 side = normalize(cross(d, vec3(0.03, 1.0, 0.01)));
          vec3 over = cross(side, d);
          float len = length(uB - uA);
          float env = sin(3.14159 * t);
          p += (side * sin(s * len * 1.45 - uTime * 62.0) + over * 0.6 * cos(s * len * 1.1 - uTime * 49.0)) * uWave * env;
          return p;
        }
        void main(){
          float t = position.x, ang = position.y, f = position.z;
          float len = length(uB - uA) * max(uExtend, 0.001);
          float m = t * len;                       // metres from the wrist
          vec3 p = path(t);
          vec3 d = normalize(path(min(t + 0.01, 1.0)) - path(max(t - 0.01, 0.0)) + vec3(1e-5));
          vec3 side = normalize(cross(d, vec3(0.03, 1.0, 0.01)));
          vec3 over = cross(side, d);
          float dist = distance(cameraPosition, p);
          float thin = max(1.0, dist / 24.0);      // never thinner than about a pixel
          float radius = (f < 0.5 ? 0.0165 : 0.0085) * (0.65 + 0.75 * wobble(m * 2.6 + f * 13.0));
          float twist = f * 2.0944 + m * 3.1 + wobble(m * 0.7 + f * 5.0) * 2.2;
          float spread = f < 0.5 ? 0.0 : 0.02 + 0.026 * wobble(m * 1.35 + f * 31.0);
          spread *= smoothstep(0.0, 0.7, m) * (1.0 - 0.5 * smoothstep(len - 0.5, len, m)) + 0.25;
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
    this.u.uFade.value = this.tuftU.uFade.value = 1;
    this.group.visible = true;
    const n = normal ?? from.clone().sub(to).normalize();
    this.tuft.position.copy(to).addScaledVector(n, 0.03);
    this.tuft.lookAt(this.tuft.position.clone().add(n));
    this.tuft.rotateZ((to.x + to.y * 3.1) % 6.28);
  }

  /** `slack` 0 = drawn tight by the hero's weight, 1 = hanging loose */
  hold(from: Vector3, to: Vector3, slack: number) {
    this.u.uA.value.copy(from);
    this.u.uB.value.copy(to);
    const len = from.distanceTo(to);
    const settled = Math.max(0, this.age - SHOT_TIME);
    this.u.uExtend.value = Math.min(1, this.age / SHOT_TIME);
    // the throw ripples, then the pull straightens it out
    this.u.uWave.value = Math.min(0.55, 0.08 + len * 0.008) * Math.exp(-settled * 13) + slack * 0.02;
    this.u.uSag.value += (slack * Math.min(3.5, len * 0.07) - this.u.uSag.value) * 0.25;
    this.tuftU.uGrow.value = this.age < SHOT_TIME ? 0 : Math.min(1, 0.35 + settled * 12);
  }

  drop() {
    if (!this.group.visible) return;
    this.fall = 0;
    this.free.copy(this.u.uA.value);
  }

  update(dt: number) {
    if (!this.group.visible) return;
    this.age += dt;
    this.u.uTime.value += dt;
    if (this.fall < 0) return;
    // let go: the loose end drops and swings in under the tuft while the silk frays away
    this.fall += dt;
    const t = this.fall / FALL_TIME;
    if (t >= 1) { this.group.visible = false; this.fall = -1; return; }
    const b = this.u.uB.value, a = this.u.uA.value;
    a.copy(this.free);
    a.y -= 14 * this.fall * this.fall;
    a.x += (b.x - a.x) * t * t * 0.5;
    a.z += (b.z - a.z) * t * t * 0.5;
    this.u.uSag.value = Math.min(4, this.u.uSag.value + dt * 9);
    this.u.uWave.value = 0.12 * (1 - t);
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
