// The silk line the hero travels on: a fine core and three twisted fibres of
// uneven thickness, ending in a small sticky tuft where it bites. Thrown, it
// flies out in loose curls that draw out as it goes, and as it bites it snaps
// taut with one quick shiver. While it bears weight it is dead straight from
// fist to bite and still; slack, it droops; stretched, it draws thinner and its
// twist opens out; let go, it curls back toward the bite as it drops and fades.
// All of this is how it looks: the length the body hangs on is Tether's alone.
import {
  BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial, Vector3, type Scene,
} from 'three';
import { rng } from '../core/math';

const FIBRES = 4, SEGMENTS = 56, SIDES = 4;
/** points of the simulated strand */
const KNOTS = 17;
const LAST = KNOTS - 1;
/** a long throw takes longer to get there, so it is seen to travel */
const shotTime = (length: number) => Math.min(0.17, 0.055 + length / 520);
const FALL_TIME = 0.55, PULSE_TIME = 0.22;
/** how long the shiver of its snapping taut lasts, and how long the arm takes before it leaves */
const SNAP_TIME = 0.26, DRAW = 0.035;
/** spare length that is not yet seen as slack (metres) */
const SLIGHT = 0.03;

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
    uP: { value: Array.from({ length: KNOTS }, () => new Vector3()) }, uExtend: { value: 0 }, uTight: { value: 1 }, uFade: { value: 1 },
    uStretch: { value: 0 }, uPulse: { value: -1 },
  };
  private shotFor = 0.1;
  private tuftU = { uFade: { value: 1 }, uGrow: { value: 0 } };
  readonly group = new Group();
  private tuft: Mesh;
  private age = 0;
  private fall = -1;
  private knots = this.u.uP.value;
  private a = new Vector3();
  private b = new Vector3();
  private lastA = new Vector3();
  private handVel = new Vector3();
  /** where each point was at the moment of letting go */
  private loose = Array.from({ length: KNOTS }, () => new Vector3());
  /** spare length beyond the straight distance, metres; zero while it bears weight */
  private spare = 0;
  /** how far the middle hangs below the straight line just now */
  private sag = 0;
  private fresh = true;
  /** how much of the throw it has crossed, 0..1 */
  private reach = 0;

  constructor(strand: BufferGeometry, tuft: BufferGeometry) {
    const line = new Mesh(strand, new ShaderMaterial({
      uniforms: this.u, transparent: false,
      vertexShader: `
        uniform vec3 uP[${KNOTS}]; uniform float uExtend, uTight, uStretch, uPulse;
        varying vec3 vN; varying vec3 vW; varying float vM; varying float vF; varying float vG;
        ${SHADE}
        vec3 path(float t){
          // a smooth curve through the simulated points
          float s = t * uExtend * ${(KNOTS - 1).toFixed(1)};
          int i = int(min(floor(s), ${(KNOTS - 2).toFixed(1)}));
          float f = s - float(i);
          vec3 p1 = uP[i], p2 = uP[i + 1], p0 = i > 0 ? uP[i - 1] : 2.0 * p1 - p2, p3 = i < ${KNOTS - 2} ? uP[i + 2] : 2.0 * p2 - p1;
          vec3 p = 0.5 * (2.0 * p1 + (p2 - p0) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f * f + (3.0 * (p1 - p2) + p3 - p0) * f * f * f);
          return p;
        }
        void main(){
          float t = position.x, ang = position.y, f = position.z;
          float len = length(uP[${KNOTS - 1}] - uP[0]) * max(uExtend, 0.001);
          float m = t * len;                       // metres from the wrist
          float g = length(uP[${KNOTS - 1}] - uP[0]) - m;   // metres from the bite: the texture stays put
          vec3 p = path(t);
          vec3 d = normalize(path(min(t + 0.01, 1.0)) - path(max(t - 0.01, 0.0)) + vec3(1e-5));
          vec3 side = normalize(cross(d, vec3(0.03, 1.0, 0.01)));
          vec3 over = cross(side, d);
          float dist = distance(cameraPosition, p);
          float thin = max(1.0, dist / 11.0);      // never thinner than about a pixel
          // it draws thinner under load and as it stretches, and its twist opens out
          float radius = (f < 0.5 ? 0.0092 : 0.0042) * (0.8 + 0.45 * wobble(g * 2.6 + f * 13.0)) * (1.22 - 0.2 * min(uTight, 1.0)) / (1.0 + 0.2 * uStretch);
          float twist = f * 2.0944 + g * 3.1 / (1.0 + 0.45 * uStretch) + wobble(g * 0.7 + f * 5.0) * 2.2;
          // the take-up: a swelling glint that runs from the bite back to the hand
          vG = uPulse < 0.0 ? 0.0 : exp(-pow((t - (1.0 - uPulse)) * 9.0, 2.0)) * (1.0 - uPulse);
          radius *= 1.0 + 0.9 * vG;
          float spread = f < 0.5 ? 0.0 : 0.005 + 0.006 * wobble(g * 1.35 + f * 31.0);
          spread *= (smoothstep(0.0, 0.7, m) * (1.0 - 0.5 * smoothstep(len - 0.5, len, m)) + 0.25) * (1.3 - 0.6 * min(uTight, 1.0));
          spread = min(spread, 0.014);
          p += (side * cos(twist) + over * sin(twist)) * spread * min(thin, 2.0);
          vec3 n = side * cos(ang) + over * sin(ang);
          vec3 w = p + n * radius * thin;
          vN = n; vW = w; vM = g; vF = f;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: `
        uniform float uFade;
        varying vec3 vN; varying vec3 vW; varying float vM; varying float vF; varying float vG;
        ${SHADE}
        void main(){
          if (uFade < 0.999 && wobble(vM * 4.0 + vF * 19.0) > uFade * 1.15 - 0.05) discard;
          vec3 col = silk(normalize(vN), vW);
          col *= 0.86 + 0.14 * wobble(vM * 9.0 + vF * 3.0);
          col = mix(col, vec3(0.96, 0.97, 1.0), vG);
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
          vec3 p = position * vec3(uGrow * 0.65, uGrow * 0.65, 0.8);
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
    this.shotFor = shotTime(from.distanceTo(to));
    this.reach = 0;
    this.u.uStretch.value = 0;
    this.u.uPulse.value = -1;
    this.u.uFade.value = this.tuftU.uFade.value = 1;
    this.group.visible = true;
    const n = normal ?? from.clone().sub(to).normalize();
    this.tuft.position.copy(to).addScaledVector(n, 0.03);
    this.tuft.lookAt(this.tuft.position.clone().add(n));
    this.tuft.rotateZ((to.x + to.y * 3.1) % 6.28);
  }

  /**
   * The state of the rope this step: the hand and the bite, the spare length the
   * body is not taking up, and how far the silk is stretched under its weight.
   */
  hold(from: Vector3, to: Vector3, spare: number, stretch: number) {
    this.a.copy(from);
    this.b.copy(to);
    this.spare = spare;
    if (this.fresh) {
      this.fresh = false;
      this.lastA.copy(from);
      this.handVel.set(0, 0, 0);
      this.sag = 0;
    }
    // thinner the harder it is drawn
    this.u.uTight.value = spare > SLIGHT ? Math.max(0, 1 - spare) : 1;
    this.u.uStretch.value = spare > SLIGHT ? 0 : Math.min(2.5, stretch * 0.7);
    const landed = this.age - DRAW - this.shotFor;
    this.tuftU.uGrow.value = landed < 0 ? 0 : Math.min(1, 0.35 + landed * 12);
    this.compose();
  }

  drop() {
    if (!this.group.visible || this.fall >= 0) return;
    this.fall = 0;
    this.u.uTight.value = 0;
    this.u.uStretch.value = 0;
    this.u.uPulse.value = -1;
    this.handVel.clampLength(0, 24);
    // none of the hand's speed stretches the silk away from its bite
    const out = new Vector3().subVectors(this.a, this.b).normalize();
    this.handVel.addScaledVector(out, -Math.max(0, this.handVel.dot(out)));
    this.knots.forEach((k, i) => this.loose[i].copy(k));
  }

  /**
   * The drawn points: the straight line, bent downward for whatever is slack,
   * with the curls of the throw while it flies and the shiver as it bites.
   */
  private compose() {
    const from = this.a;
    const chord = new Vector3().subVectors(this.b, from);
    const len = chord.length() || 1;
    chord.divideScalar(len);
    // slack hangs with gravity, square to the line
    const down = new Vector3(0, -1, 0).addScaledVector(chord, chord.y);
    const sideways = down.length();
    if (sideways > 1e-4) down.multiplyScalar(this.sag * Math.min(1, sideways * 2) / sideways); else down.set(0, 0, 0);
    // two directions square to the line, to curl in
    const side = new Vector3().crossVectors(chord, new Vector3(0.03, 1, 0.01)).normalize();
    const over = new Vector3().crossVectors(side, chord);
    const flying = this.reach < 1;
    const since = this.age - DRAW - this.shotFor;
    const snap = !flying && since < SNAP_TIME ? Math.exp(-since / 0.065) * Math.sin(since * 68) * Math.min(0.11, 0.02 + len / 500) : 0;
    this.knots.forEach((k, i) => {
      const t = i / LAST;
      k.lerpVectors(from, this.b, t).addScaledVector(down, 4 * t * (1 - t));
      if (flying && this.reach > 0) {
        // loose behind the tip, drawn out as the tip runs on
        const u = Math.min(1, t / this.reach);
        const amp = Math.sin(Math.PI * u) * (1 - this.reach * this.reach) * Math.min(0.42, 0.08 + len * 0.012);
        const phase = u * 9.5 - this.age * 55;
        k.addScaledVector(side, amp * Math.sin(phase)).addScaledVector(over, amp * 0.6 * Math.cos(phase * 0.8));
      } else if (snap) k.addScaledVector(over, snap * Math.sin(Math.PI * t)).addScaledVector(side, snap * 0.45 * Math.sin(Math.PI * 2 * t));
    });
  }

  /**
   * Let go: every point carries on as the hand was going, losing way, and drops,
   * the bite staying put. Each height is a damped rise less a growing fall, so it
   * can turn over once, from going up to coming down, and never back again.
   */
  private tumble(dt: number) {
    this.fall += dt;
    const t = this.fall / FALL_TIME;
    if (t >= 1) { this.group.visible = false; this.fall = -1; return; }
    this.u.uExtend.value = 1;
    this.u.uFade.value = this.tuftU.uFade.value = 1 - t * t;
    const drag = 0.3, carried = drag * (1 - Math.exp(-this.fall / drag)), drop = 7 * this.fall * this.fall;
    // elastic silk, let go, draws back toward where it is stuck
    const back = 0.75 * (1 - Math.exp(-this.fall * 5.5));
    // and curls up on itself as the tension leaves it, rolling toward the bite
    const chord = new Vector3().subVectors(this.loose[LAST], this.loose[0]);
    const len = chord.length();
    const side = new Vector3().crossVectors(chord, new Vector3(0.03, 1, 0.01)).normalize();
    const curl = Math.min(0.5, len * 0.016) * Math.min(1, this.fall * 7) * (1 - t);
    this.knots.forEach((k, i) => {
      const along = i / LAST, free = 1 - along;
      k.copy(this.loose[i]).lerp(this.loose[LAST], back * free).addScaledVector(this.handVel, carried * free * (1 - back));
      // the middle falls a little faster than the line between the ends, in one smooth bend
      k.y -= drop * free * (1 + 2 * along);
      k.addScaledVector(side, curl * free * Math.sin(along * 11 - this.fall * 16));
    });
  }

  update(dt: number) {
    if (!this.group.visible) return;
    this.age += dt;
    let want: number, ease: number;
    if (this.fall < 0) {
      // the arm snaps out first, then the silk leaves the hand
      this.reach = this.u.uExtend.value = Math.min(1, Math.max(0, this.age - DRAW) / this.shotFor);
      const taken = (this.age - DRAW - this.shotFor) / PULSE_TIME;
      this.u.uPulse.value = taken > 0 && taken < 1 ? taken : -1;
      if (dt > 0) this.handVel.lerp(new Vector3().subVectors(this.a, this.lastA).divideScalar(dt), 0.5);
      this.lastA.copy(this.a);
      // a shallow curve longer than its chord by the spare length
      want = this.spare > SLIGHT ? Math.min(3, Math.sqrt(0.375 * this.a.distanceTo(this.b) * (this.spare - SLIGHT))) : 0;
      // loosening is lazy, being pulled taut is quick; easing only, so it never swings back
      ease = want < this.sag ? 0.035 : 0.14;
    } else {
      this.tumble(dt);
      return;
    }
    this.sag += (want - this.sag) * (1 - Math.exp(-dt / ease));
    this.compose();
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
  set(hand: 0 | 1, from: Vector3 | null, to: Vector3 | null, normal: Vector3 | null = null, spare = 0, stretch = 0) {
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
    line.hold(from, to, spare, stretch);
  }

  update(dt: number) {
    for (const l of this.lines.flat()) l.update(dt);
  }
}
