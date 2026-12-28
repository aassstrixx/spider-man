// The townspeople's bodies: a jointed figure built from a handful of instanced
// parts, so that a few hundred of them cost a dozen draw calls. Every frame the
// simulation poses whoever is near and the figures are written out afresh.
import { sky } from './sky';
import {
  CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3,
  type BufferGeometry, type Material, type Object3D,
} from 'three';
import { partMaterial, used } from './materials';
import { peopleModels } from './streetModels';
import { box, cyl, paint } from './vehicles';
import { rng } from '../core/math';

export interface Look {
  skin: string; hair: string; top: string; legs: string;
  /** coat, jacket, dress or suit */
  body: number;
  /** short, long, bun, cap or hat */
  style: number;
  height: number; girth: number;
  /** what colour of umbrella they carry when it rains, if they have one */
  umbrella: string | null;
}

/** angles in radians; limbs swing forwards with positive values */
export interface Pose {
  /** hips lowered by this much (sitting) */
  drop: number;
  lean: number; sway: number; twist: number;
  headYaw: number; headPitch: number;
  hipL: number; hipR: number; kneeL: number; kneeR: number;
  armL: number; armR: number; outL: number; outR: number; elbowL: number; elbowR: number;
  /** what the hands hold */
  item: 'none' | 'phone' | 'guitar' | 'sax';
}

export const newPose = (): Pose => ({ drop: 0, lean: 0, sway: 0, twist: 0, headYaw: 0, headPitch: 0, hipL: 0, hipR: 0, kneeL: 0, kneeR: 0, armL: 0, armR: 0, outL: 0.1, outR: 0.1, elbowL: 0.15, elbowR: 0.15, item: 'none' });

const SKIN = ['#8a5a3c', '#c8906c', '#dcae8c', '#6a422c', '#b27654', '#e8c0a0'];
const HAIR = ['#1a1210', '#3a2418', '#6a4424', '#a8763c', '#8a8886', '#5a1c14', '#14141c'];
const TOPS = ['#5c2e32', '#2a3650', '#3a4a3e', '#8a6a44', '#4a4a4e', '#1c1c20', '#b8b2a8', '#4e3c48', '#3c5660', '#7a5440', '#52483a', '#c8c8cc', '#22262c', '#6a6e74'];
const UMBRELLAS = ['#1c1c2a', '#24345a', '#7a2430', '#c8c0b0', '#1e5a4c', '#a86c18', '#14141a', '#4a2a5a'];
const TROUSERS = ['#232a3a', '#17171a', '#3c3c42', '#453a2e', '#31425a', '#57524a', '#1e2430', '#6a6456'];

/** a stable appearance for a given person number */
export function lookFor(n: number): Look {
  const r = rng(n * 2654435761 + 97);
  const pick = <T>(l: T[]) => l[(r() * l.length) | 0];
  return { skin: pick(SKIN), hair: pick(HAIR), top: pick(TOPS), legs: pick(TROUSERS), body: (r() * 4) | 0, style: (r() * 5) | 0, height: 0.9 + r() * 0.17, girth: 0.9 + r() * 0.22, umbrella: r() < 0.72 ? pick(UMBRELLAS) : null };
}

const W = '#ffffff';
const capsule = (radius: number, length: number, y: number, seg = 6) => new CapsuleGeometry(radius, length, 2, seg).translate(0, y, 0);

function bodies(): BufferGeometry[] {
  // torsos start at the hips (y = 0) and reach the neck at about 0.58
  const chest = (w: number) => new SphereGeometry(0.19, 9, 6).scale(w, 0.75, 0.68).translate(0, 0.43, 0);
  return [
    // long coat with a scarf
    paint([[new CylinderGeometry(0.17, 0.26, 0.74, 9).scale(1, 1, 0.66).translate(0, 0.14, 0), W], [chest(1.1), W], [cyl(0.085, 0.11, 0.09, 0, 0.55, 0, 8), '#e8c070']]),
    // zip jacket with a backpack
    paint([[capsule(0.175, 0.22, 0.28, 9).scale(1.05, 1, 0.68), W], [chest(1.15), W], [box(0.28, 0.36, 0.14, 0, 0.31, -0.19), '#3a3a44'], [box(0.015, 0.42, 0.01, 0, 0.29, 0.122), '#404040']]),
    // dress
    paint([[new CylinderGeometry(0.13, 0.29, 0.62, 10).scale(1, 1, 0.8).translate(0, -0.08, 0), W], [capsule(0.135, 0.18, 0.33, 9).scale(1.05, 1, 0.72), W], [cyl(0.14, 0.14, 0.05, 0, 0.21, 0, 9), '#3a2a2a']]),
    // suit: jacket, shirt front and tie
    paint([[new CylinderGeometry(0.18, 0.19, 0.6, 9).scale(1.05, 1, 0.65).translate(0, 0.24, 0), W], [chest(1.18), W], [box(0.09, 0.22, 0.01, 0, 0.4, 0.128), '#f0f0ea'], [box(0.03, 0.2, 0.014, 0, 0.38, 0.131), '#8a1a24']]),
  ];
}

function hairs(): BufferGeometry[] {
  // relative to the neck; the head's centre is 0.16 up
  const cap = (s: number) => new SphereGeometry(0.128 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI / 1.85).rotateX(-0.35).translate(0, 0.17, -0.008);
  return [
    paint([[cap(1), W]]),
    paint([[cap(1.05), W], [capsule(0.1, 0.14, 0.08, 8).scale(1.1, 1, 0.6).translate(0, 0, -0.07), W]]),
    paint([[cap(1.02), W], [new SphereGeometry(0.065, 7, 5).translate(0, 0.25, -0.12), W]]),
    paint([[cap(1.06), '#9a9a9a'], [box(0.16, 0.022, 0.11, 0, 0.215, 0.13), '#8a8a8a']]),
    paint([[cyl(0.2, 0.2, 0.016, 0, 0.23, 0, 12), '#777777'], [cyl(0.105, 0.125, 0.11, 0, 0.285, 0, 10), '#777777'], [cyl(0.127, 0.127, 0.028, 0, 0.247, 0, 10), '#222222']]),
  ];
}

const tones = new Map<string, Color>();
/** a colour by its name, read once: reading one for every limb of every passer-by each frame adds up */
function tone(name: string): Color {
  let c = tones.get(name);
  if (!c) tones.set(name, (c = new Color(name)));
  return c;
}

export class Crowd {
  private torso: InstancedMesh[];
  private hair: InstancedMesh[];
  private head: InstancedMesh;
  private upper: InstancedMesh;
  private fore: InstancedMesh;
  private hand: InstancedMesh;
  private thigh: InstancedMesh;
  private shin: InstancedMesh;
  private phone: InstancedMesh;
  private guitar: InstancedMesh;
  private sax: InstancedMesh;
  private umbrella: InstancedMesh;
  private all: InstancedMesh[] = [];
  private m = new Matrix4();
  private root = new Matrix4();
  private chest = new Matrix4();
  private limb = new Matrix4();
  private q = new Quaternion();
  private v = new Vector3();
  private s = new Vector3();
  private c = new Color();
  private arm = new Matrix4();
  private fore3 = new Matrix4();
  private end3 = new Matrix4();
  private up = new Vector3(0, 1, 0);

  constructor(scene: Object3D, readonly capacity: number) {
    const mat: Material = partMaterial();
    const make = (geo: BufferGeometry, n: number, shadow = true) => {
      const mesh = new InstancedMesh(geo, mat, n);
      mesh.frustumCulled = false;
      mesh.castShadow = shadow;
      mesh.count = 0;
      mesh.setColorAt(0, this.c);
      scene.add(mesh);
      this.all.push(mesh);
      return mesh;
    };
    // the Blender-built parts, or the plain shapes if they have not loaded
    const part = (name: string, plain: () => BufferGeometry) => peopleModels.get(name) ?? plain();
    this.torso = bodies().map((g, i) => make(part(`torso${i}`, () => g), capacity));
    this.hair = hairs().map((g, i) => make(part(`hair${i}`, () => g), capacity, false));
    this.head = make(part('head', () => paint([[new SphereGeometry(0.118, 10, 8).scale(0.95, 1.1, 1).translate(0, 0.16, 0), W]])), capacity, false);
    this.upper = make(part('upper', () => paint([[capsule(0.056, 0.22, -0.14), W]])), capacity * 2, false);
    this.fore = make(part('fore', () => paint([[capsule(0.047, 0.19, -0.13), W]])), capacity * 2, false);
    this.hand = make(part('hand', () => paint([[new SphereGeometry(0.047, 6, 5), W]])), capacity * 2, false);
    this.thigh = make(part('thigh', () => paint([[capsule(0.078, 0.33, -0.22), W]])), capacity * 2);
    this.shin = make(part('shin', () => paint([[capsule(0.062, 0.33, -0.21), W]])), capacity * 2);
    this.phone = make(paint([[box(0.085, 0.15, 0.016), '#15151c'], [box(0.074, 0.132, 0.004, 0, 0, -0.01), '#cfe4ff', 1.3]]), capacity, false);
    this.guitar = make(paint([
      [new CylinderGeometry(0.19, 0.19, 0.1, 12).rotateX(Math.PI / 2).translate(0.08, 0, 0), '#a8642c'], [new CylinderGeometry(0.14, 0.14, 0.102, 12).rotateX(Math.PI / 2).translate(-0.14, 0.02, 0), '#a8642c'],
      [new CylinderGeometry(0.055, 0.055, 0.104, 10).rotateX(Math.PI / 2).translate(0.01, 0, 0), '#1a1008'], [box(0.48, 0.055, 0.04, -0.46, 0.03, 0.02), '#3a2414'], [box(0.12, 0.09, 0.035, -0.74, 0.04, 0.02), '#1a120c'],
    ]), 32, false);
    this.sax = make(paint([
      [capsule(0.035, 0.42, 0).rotateX(0.25), '#d8a838', 0.12], [new TorusGeometry(0.09, 0.038, 6, 10, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(0, -0.27, 0.03), '#d8a838', 0.12],
      [new CylinderGeometry(0.11, 0.045, 0.18, 10, 1, true).translate(0, -0.18, 0.12), '#e8b848', 0.15], [capsule(0.016, 0.1, 0).rotateX(1.2).translate(0, 0.27, -0.07), '#c8c8c8'],
    ]), 32, false);
    // the canopy sits over the head; the shaft comes down to the right hand
    this.umbrella = make(paint([
      [new ConeGeometry(0.62, 0.22, 8).translate(0.12, 1.14, -0.04), W], [cyl(0.012, 0.012, 0.86, 0, 0.66, 0.06, 5), '#8a8a92'],
      [cyl(0.008, 0.008, 0.12, 0.12, 1.3, -0.04, 4), '#8a8a92'],
    ]), capacity);
  }

  begin() { for (const mesh of this.all) mesh.count = 0; }

  private put(mesh: InstancedMesh, m: Matrix4, color?: string) {
    const i = mesh.count;
    if (i >= mesh.instanceMatrix.count) return;
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, tone(color ?? '#ffffff'));
    mesh.count = i + 1;
  }

  /** out = parent * translate(x,y,z) * rotate (yaw, then pitch, then roll) */
  private joint(out: Matrix4, parent: Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number): Matrix4 {
    const half = (a: number) => a * 0.5;
    const cx = Math.cos(half(rx)), sx = Math.sin(half(rx)), cy = Math.cos(half(ry)), sy = Math.sin(half(ry)), cz = Math.cos(half(rz)), sz = Math.sin(half(rz));
    // order y, x, z
    this.q.set(sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz);
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(1, 1, 1));
    return out.multiplyMatrices(parent, this.m);
  }

  draw(x: number, y: number, z: number, yaw: number, look: Look, p: Pose) {
    this.q.setFromAxisAngle(this.up, yaw);
    this.root.compose(this.v.set(x, y, z), this.q, this.s.set(look.height * look.girth, look.height, look.height * look.girth));
    const hips = 0.9 - p.drop;
    this.joint(this.chest, this.root, 0, hips, 0, p.lean, p.twist, p.sway);
    this.put(this.torso[look.body], this.chest, look.top);
    this.joint(this.limb, this.chest, 0, 0.56, 0, p.headPitch, p.headYaw, 0);
    this.put(this.head, this.limb, look.skin);
    this.put(this.hair[look.style], this.limb, look.hair);
    // with a free hand and somewhere to be, up goes the umbrella
    const sheltering = sky.air.fall > 0.35 && look.umbrella !== null && p.item === 'none' && p.drop < 0.1 && p.armR < 0.7 && p.armL < 0.7;
    const armR = sheltering ? 0.32 : p.armR, elbowR = sheltering ? 1.85 : p.elbowR, outR = sheltering ? 0.02 : p.outR;
    if (sheltering) this.put(this.umbrella, this.joint(this.limb, this.chest, -0.17, 0.02, 0.16, -p.lean, 0, -p.sway), look.umbrella!);
    const arm = this.arm, fore = this.fore3, end = this.end3;
    for (const side of [-1, 1]) {
      const l = side > 0;   // the figure's left is +x when it faces +z
      this.joint(arm, this.chest, side * 0.215, 0.47, 0, -(l ? p.armL : armR), 0, side * (l ? p.outL : outR));
      this.put(this.upper, arm, look.top);
      this.joint(fore, arm, 0, -0.28, 0, -(l ? p.elbowL : elbowR), 0, 0);
      this.put(this.fore, fore, look.top);
      this.joint(end, fore, 0, -0.26, 0, 0, 0, 0);
      this.put(this.hand, end, look.skin);
      if (!l && p.item === 'phone') this.put(this.phone, this.joint(end, fore, 0.05, -0.33, 0.02, 1.5, 0, 0));
      this.joint(arm, this.root, side * 0.095, hips + 0.02, 0, -(l ? p.hipL : p.hipR), 0, 0);
      this.put(this.thigh, arm, p.drop > 0.3 || look.body !== 2 ? look.legs : look.skin);
      this.joint(fore, arm, 0, -0.43, 0, l ? p.kneeL : p.kneeR, 0, 0);
      this.put(this.shin, fore, look.body === 2 ? look.skin : look.legs);
    }
    if (p.item === 'guitar') this.put(this.guitar, this.joint(this.limb, this.chest, 0, 0.17, 0.19, 0, 0, -0.28));
    if (p.item === 'sax') this.put(this.sax, this.joint(this.limb, this.chest, 0.02, 0.2, 0.26, -0.15, 0, 0));
  }

  end() {
    for (const mesh of this.all) used(mesh);
  }
}

export type Mood = 'carried' | 'stand' | 'walk' | 'run' | 'sit' | 'talk' | 'queue' | 'watch' | 'vendor' | 'guitar' | 'sax' | 'point' | 'photo' | 'wave' | 'cheer';

/** fills a pose for what somebody is doing; `t` is their own clock and `up` how high they are looking */
export function pose(p: Pose, mood: Mood, t: number, up = 0): Pose {
  const breathe = Math.sin(t * 1.7);
  p.drop = 0; p.lean = 0.02; p.sway = Math.sin(t * 0.6) * 0.025; p.twist = 0;
  p.headYaw = Math.sin(t * 0.37) * 0.3; p.headPitch = 0.03 + breathe * 0.02;
  p.hipL = 0; p.hipR = 0; p.kneeL = 0; p.kneeR = 0;
  p.armL = 0.02 + breathe * 0.02; p.armR = 0.02 - breathe * 0.02; p.outL = 0.09; p.outR = 0.09; p.elbowL = 0.14; p.elbowR = 0.14;
  p.item = 'none';
  switch (mood) {
    case 'carried': {
      // piggyback: arms over the carrier's shoulders, knees round their waist
      p.lean = 0.34; p.sway = Math.sin(t * 2.1) * 0.03; p.twist = 0;
      p.armL = p.armR = 1.05; p.outL = p.outR = 0.24; p.elbowL = p.elbowR = 1.15;
      p.hipL = p.hipR = 1.3; p.kneeL = 1.35 + Math.sin(t * 3) * 0.06; p.kneeR = 1.35 - Math.sin(t * 3) * 0.06;
      p.headPitch = -0.12; p.headYaw = 0.35 + Math.sin(t * 0.9) * 0.15;
      break;
    }
    case 'walk':
    case 'run': {
      const run = mood === 'run', a = run ? 0.85 : 0.46, s = Math.sin(t), c = Math.cos(t);
      p.hipL = s * a; p.hipR = -s * a;
      p.kneeL = Math.max(0, c) * (run ? 1.5 : 0.85) + 0.05; p.kneeR = Math.max(0, -c) * (run ? 1.5 : 0.85) + 0.05;
      p.armL = -s * a * 0.8; p.armR = s * a * 0.8;
      p.elbowL = run ? 1.5 : 0.25 + Math.max(0, -s) * 0.3; p.elbowR = run ? 1.5 : 0.25 + Math.max(0, s) * 0.3;
      p.lean = run ? 0.24 : 0.04; p.twist = s * 0.07; p.sway = 0; p.drop = -Math.abs(c) * (run ? 0.06 : 0.025);
      p.headYaw = Math.sin(t * 0.09) * 0.25;
      break;
    }
    case 'sit': {
      p.drop = 0.4; p.hipL = 1.5; p.hipR = 1.45; p.kneeL = 1.5; p.kneeR = 1.4; p.lean = -0.05;
      p.armL = 0.35; p.armR = 0.35; p.elbowL = 1.05; p.elbowR = 1.05;
      // a sip now and then, and a turn towards whoever is across the table
      const sip = Math.max(0, Math.sin(t * 0.43) - 0.82) * 5.5;
      p.armR += sip * 0.45; p.elbowR += sip * 1.1; p.headYaw = Math.sin(t * 0.31) * 0.45; p.headPitch = -sip * 0.15 + 0.08;
      break;
    }
    case 'talk': {
      const g = Math.max(0, Math.sin(t * 0.8)), h = Math.max(0, Math.sin(t * 0.8 + 3.1));
      p.armR = g * (0.55 + 0.2 * Math.sin(t * 4)); p.elbowR = 0.15 + g * (1.1 + 0.3 * Math.sin(t * 3.3)); p.outR = 0.1 + g * 0.2;
      p.armL = h * 0.35; p.elbowL = 0.15 + h * 0.9;
      p.headPitch = Math.sin(t * 2.3) * 0.07 * g; p.headYaw = Math.sin(t * 0.5) * 0.22;
      break;
    }
    case 'queue': {
      p.sway = Math.sin(t * 0.45) * 0.05;
      if (Math.sin(t * 0.17) > 0.25) { p.item = 'phone'; p.armR = 0.35; p.elbowR = 1.35; p.headPitch = 0.45; p.headYaw = -0.1; }
      break;
    }
    case 'watch': {
      p.headYaw = Math.sin(t * 0.4) * 0.12;
      const clap = Math.max(0, Math.sin(t * 0.23) - 0.7) * 3.3;
      if (clap > 0) { p.armL = p.armR = 0.75 * clap; p.elbowL = p.elbowR = 1.2 * clap; p.outL = p.outR = 0.09 - (0.3 + Math.abs(Math.sin(t * 9)) * 0.14) * clap; }
      break;
    }
    case 'vendor': {
      p.armL = 0.5 + Math.sin(t * 1.3) * 0.2; p.armR = 0.55 + Math.sin(t * 1.9 + 1) * 0.25;
      p.elbowL = 1.1 + Math.sin(t * 2.1) * 0.25; p.elbowR = 1.15; p.headPitch = 0.2; p.lean = 0.08;
      break;
    }
    case 'guitar': {
      p.item = 'guitar';
      p.armL = 0.5; p.outL = 0.45; p.elbowL = 1.45; p.armR = 0.28; p.outR = -0.08; p.elbowR = 1.35 + Math.sin(t * 9) * 0.2;
      p.sway = Math.sin(t * 2.2) * 0.05; p.headPitch = 0.22 + Math.sin(t * 4.4) * 0.07; p.headYaw = Math.sin(t * 0.7) * 0.25;
      p.kneeR = Math.max(0, Math.sin(t * 4.4)) * 0.18; p.hipR = p.kneeR * 0.5;
      break;
    }
    case 'sax': {
      p.item = 'sax';
      p.armL = p.armR = 0.45; p.outL = p.outR = -0.14; p.elbowL = 1.55; p.elbowR = 1.3;
      p.lean = 0.1 + Math.sin(t * 1.4) * 0.14; p.sway = Math.sin(t * 0.9) * 0.09; p.headPitch = 0.12; p.headYaw = 0;
      p.kneeL = p.kneeR = 0.12 + Math.sin(t * 2.8) * 0.08; p.hipL = p.hipR = p.kneeL * 0.5;
      break;
    }
    case 'point': {
      p.armR = Math.PI / 2 + up; p.elbowR = 0.04; p.outR = 0.05; p.headPitch = -up * 0.8; p.headYaw = 0; p.lean = -up * 0.12;
      p.armL = 0.15; p.elbowL = 0.4;
      break;
    }
    case 'photo': {
      p.item = 'phone';
      p.armL = p.armR = 1.15 + up * 0.8; p.elbowL = p.elbowR = 0.85; p.outL = p.outR = -0.16;
      p.headPitch = -up * 0.7; p.headYaw = 0; p.lean = -up * 0.14; p.kneeL = p.kneeR = 0.08; p.hipL = p.hipR = 0.04;
      break;
    }
    case 'wave': {
      p.armR = 2.7; p.outR = 0.35 + Math.sin(t * 8) * 0.25; p.elbowR = 0.5; p.headPitch = -up * 0.7; p.headYaw = 0;
      break;
    }
    case 'cheer': {
      p.armL = p.armR = 2.75; p.outL = p.outR = 0.4; p.elbowL = p.elbowR = 0.3 + Math.sin(t * 9) * 0.2; p.headPitch = -up * 0.6; p.headYaw = 0;
      p.drop = -Math.max(0, Math.sin(t * 7)) * 0.09;
      break;
    }
  }
  return p;
}

/** one person who can be picked up and moved about, such as somebody to be rescued */
export class Townsperson {
  readonly group = new Group();
  private crowd = new Crowd(this.group, 1);
  private current = newPose();
  private look: Look;

  // jacket and trousers: somebody who is going to be carried should not be in a dress
  constructor(n: number) { this.look = { ...lookFor(n), body: 1, top: '#b07820', legs: '#24344e', umbrella: null }; }

  act(mood: Mood, t: number) {
    this.crowd.begin();
    this.crowd.draw(0, 0, 0, 0, this.look, pose(this.current, mood, t));
    this.crowd.end();
  }
}
