// Traffic on the river: a paddle steamer on her round trip, two ferries working
// between the piers and a tug. They trail wakes and smoke and sound their horns.
import {
  AdditiveBlending, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry,
  ShaderMaterial, SphereGeometry, Vector3, type Scene,
} from 'three';
import { partMaterial, worldUniforms } from './materials';
import type { Grapple } from '../traversal/Grapple';
import { box, cyl, paint, profile, type Part } from './vehicles';

const WATER = -3;

/** a hull with a raked bow, `len` long */
const hull = (len: number, width: number, color: string): Part[] => {
  const h = len / 2;
  return [
    [profile([[-h, -0.7], [h - 3.5, -0.7], [h, 1.4], [-h - 0.4, 1.4]], width, 0.25), color],
    [profile([[-h - 0.45, 1.4], [h + 0.1, 1.4], [h + 0.2, 1.62], [-h - 0.45, 1.62]], width + 0.1, 0.05), '#d8d0c0'],
    [profile([[-h + 0.1, -0.2], [h - 2.5, -0.2], [h - 2.2, 0.05], [-h + 0.1, 0.05]], width + 0.55, 0), '#8a2a2a'],
  ];
};

/** a deck house with a row of lit windows along each side and strings of lamps */
function house(z: number, len: number, width: number, y: number, h: number): Part[] {
  const parts: Part[] = [[box(width, h, len, 0, y + h / 2, z), '#e0dccc'], [box(width + 0.9, 0.16, len + 0.9, 0, y + h + 0.08, z), '#c8c0ac']];
  const n = Math.floor(len / 1.5);
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) parts.push([box(0.04, h * 0.52, 0.9, (s * width) / 2, y + h * 0.55, z - len / 2 + (i + 0.5) * (len / n)), '#ffd390', 1.25]);
  for (let i = 0; i <= len / 1.1; i++) for (const s of [-1, 1]) parts.push([box(0.1, 0.1, 0.1, s * (width / 2 + 0.42), y + h - 0.08, z - len / 2 + i * 1.1), '#ffe0a8', 3]);
  return parts;
}

interface Route { pos(t: number, out: Vector3): number; horn: number }

/** round trip: up one side of the river and down the other */
function loop(x: number, z0: number, z1: number, speed: number): Route {
  const straight = z1 - z0, bend = Math.PI * x, total = 2 * (straight + bend);
  return {
    horn: 40,
    pos(t, out) {
      let d = (t * speed) % total;
      if (d < straight) { out.set(x, WATER, z0 + d); return 0; }
      d -= straight;
      if (d < bend) { const a = d / x; out.set(Math.cos(a) * x, WATER, z1 + Math.sin(a) * x); return -a; }
      d -= bend;
      if (d < straight) { out.set(-x, WATER, z1 - d); return Math.PI; }
      const a = (d - straight) / x;
      out.set(-Math.cos(a) * x, WATER, z0 - Math.sin(a) * x);
      return Math.PI - a;
    },
  };
}

/** to and fro between two piers, waiting at each end */
function ferry(a: [number, number], b: [number, number], speed: number): Route {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), leg = len / speed, wait = 14, total = 2 * (leg + wait);
  const heading = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return {
    horn: total / 2,
    pos(t, out) {
      let k = t % total;
      const back = k >= total / 2;
      if (back) k -= total / 2;
      // ease out of one berth and into the next
      let u = Math.max(0, Math.min(1, (k - wait) / leg));
      u = u * u * (3 - 2 * u);
      const v = back ? 1 - u : u;
      out.set(a[0] + (b[0] - a[0]) * v, WATER, a[1] + (b[1] - a[1]) * v);
      return back ? heading + Math.PI : heading;
    },
  };
}

interface Boat { group: Group; route: Route; phase: number; funnels: [number, number, number][]; wake: Mesh; wheel?: Mesh; next: number; length: number }

export class Harbour {
  private boats: Boat[] = [];
  private smoke: InstancedMesh;
  private t = 0;
  /** horns sounded since the last update */
  readonly horns: { x: number; z: number; big: boolean }[] = [];

  constructor(scene: Scene) {
    const mat = partMaterial();
    const wakeMat = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { uTime: worldUniforms.uTime },
      vertexShader: 'varying vec2 vQ; void main(){ vQ = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform float uTime; varying vec2 vQ;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          float back = vQ.y, side = abs(vQ.x - 0.5) * 2.0;
          // two spreading arms and churned water between them
          float arm = smoothstep(0.16, 0.0, abs(side - (0.25 + 0.7 * (1.0 - back))));
          float churn = smoothstep(0.55, 0.9, n(vec2(vQ.x * 14.0, vQ.y * 40.0 + uTime * 5.0))) * smoothstep(0.7, 0.0, side);
          float a = (arm * 0.5 + churn) * back * back;
          gl_FragColor = vec4(vec3(0.2, 0.26, 0.4) * a, 1.0);
        }`,
    });
    const launch = (parts: Part[], length: number, width: number, route: Route, phase: number, funnels: Boat['funnels']) => {
      const group = new Group();
      const body = new Mesh(paint(parts), mat);
      body.castShadow = true;
      const wake = new Mesh(new PlaneGeometry(width * 3.4, length * 2.4).rotateX(-Math.PI / 2).translate(0, 0.07, -length * 1.65), wakeMat);
      group.add(body, wake);
      scene.add(group);
      const boat: Boat = { group, route, phase, funnels, wake, next: 6 + phase % 20, length };
      this.boats.push(boat);
      return boat;
    };

    // the paddle steamer "Зарница"
    const steamer: Part[] = [...hull(32, 8, '#202430'), ...house(-1, 22, 6.4, 1.6, 2.6), ...house(0, 16, 5, 4.35, 2.3), ...house(5, 4, 3, 6.85, 1.7)];
    for (const z of [-4, 0]) {
      steamer.push([cyl(0.7, 0.8, 3.6, 0, 8.6, z, 12), '#a82a2a'], [cyl(0.76, 0.76, 0.5, 0, 10.6, z, 12), '#141418'], [cyl(0.78, 0.78, 0.25, 0, 8.6, z, 12), '#e8e0c8']);
    }
    steamer.push([box(0.12, 4, 0.12, 0, 6, 13.5), '#d8d0c0'], [box(0.24, 0.24, 0.24, 0, 8.1, 13.5), '#ffe0a8', 3]);
    const big = launch(steamer, 32, 8, loop(17, -700, 700, 5.5), 40, [[0, 10.9, -4], [0, 10.9, 0]]);
    // her stern wheel
    const paddle: Part[] = [[cyl(0.35, 0.35, 7.4, 0, 0, 0, 8).rotateZ(Math.PI / 2), '#3a2420']];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      for (const x of [-3.5, 3.5]) paddle.push([box(0.14, 2.7, 0.14, x, 1.35, 0).rotateX(a), '#8a2a2a']);
      paddle.push([box(7.1, 0.7, 0.1, 0, 2.5, 0).rotateX(a), '#a83a30']);
    }
    big.wheel = new Mesh(paint(paddle), mat);
    big.wheel.position.set(0, 0.9, -19);
    big.group.add(big.wheel);

    // ferries between the piers, and a tug
    const ferryBody = (color: string): Part[] => [...hull(20, 7.4, color), ...house(-0.5, 13, 6, 1.6, 2.5), ...house(1, 5, 3.6, 4.2, 1.9),
      [cyl(0.45, 0.5, 2, 0, 5.3, -4, 10), '#1c1c28'], [box(0.18, 0.18, 0.18, -3.8, 2, 8), '#30ff80', 3], [box(0.18, 0.18, 0.18, 3.8, 2, 8), '#ff3040', 3]];
    launch(ferryBody('#c89018'), 20, 7.4, ferry([-49, 560], [49, 560], 6), 0, [[0, 6.6, -4]]);
    launch(ferryBody('#1e6a5a'), 20, 7.4, ferry([-49, -80], [49, 120], 6), 17, [[0, 6.6, -4]]);
    launch([...hull(14, 5.4, '#6a1c1c'), ...house(0.5, 5, 3.6, 1.6, 2.2), [cyl(0.5, 0.55, 2.4, 0, 4.9, -2.6, 10), '#141418'], [box(0.2, 0.2, 0.2, 0, 6.6, 1.5), '#ffe0a8', 3]],
      14, 5.4, loop(28, -520, 640, 3.6), 260, [[0, 6.3, -2.6]]);

    this.smoke = new InstancedMesh(new SphereGeometry(1, 7, 5), new MeshBasicMaterial({ color: '#6a6c80', transparent: true, opacity: 0.2, depthWrite: false }), 72);
    this.smoke.frustumCulled = false;
    scene.add(this.smoke);
  }

  hook(grapple: Grapple) {
    for (const b of this.boats) grapple.mesh(b.group.children[0] as Mesh);
  }

  update(dt: number, focus: Vector3) {
    this.t += dt;
    this.horns.length = 0;
    const m = new Matrix4(), p = new Vector3();
    let puff = 0;
    for (const b of this.boats) {
      const t = this.t + b.phase;
      const before = b.group.position.clone();
      const yaw = b.route.pos(t, b.group.position);
      b.group.position.y = WATER + Math.sin(t * 0.9) * 0.08;
      b.group.rotation.set(Math.sin(t * 0.7) * 0.006, yaw, Math.sin(t * 1.1) * 0.012);
      const speed = Math.hypot(b.group.position.x - before.x, b.group.position.z - before.z) / Math.max(dt, 1e-4);
      b.wake.visible = speed > 0.6 && speed < 30;
      if (b.wheel) b.wheel.rotation.x -= speed * dt * 0.34;
      b.next -= dt;
      const near = Math.hypot(b.group.position.x - focus.x, b.group.position.z - focus.z);
      if (b.next <= 0) {
        b.next = b.route.horn * (0.8 + ((t * 7.31) % 1) * 0.5);
        if (near < 420) this.horns.push({ x: b.group.position.x, z: b.group.position.z, big: b.length > 25 });
      }
      for (const [fx, fy, fz] of b.funnels) for (let k = 0; k < 12 && puff < 72; k++) {
        const age = (this.t * 0.22 + k / 12 + fz) % 1, age1 = age < 0 ? age + 1 : age;
        p.set(fx, fy + age1 * 6, fz - age1 * age1 * 9).applyEuler(b.group.rotation).add(b.group.position);
        const r = 0.3 + age1 * 1.5;
        this.smoke.setMatrixAt(puff++, m.makeScale(r, r * 0.8, r).setPosition(p));
      }
    }
    this.smoke.count = puff;
    this.smoke.instanceMatrix.needsUpdate = true;
  }
}
