// The fairgrounds: a big wheel, carousels, a chair swing, strings of lamps over
// the aisles and a gateway. Everything here moves or glows and nothing is solid.
import {
  BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, Group, InstancedMesh, LineBasicMaterial,
  LineSegments, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3, type Scene,
} from 'three';
import { partMaterial } from './materials';
import { fairRides, type Ride, type Zone } from './layout';
import { box, cyl, paint, type Part } from './vehicles';

const UP = new Vector3(0, 1, 0);
const bulbGeo = new SphereGeometry(1, 6, 4);

/** many little lamps in one draw */
function lamps(at: [number, number, number, string, number][], power = 2.6): InstancedMesh {
  const mesh = new InstancedMesh(bulbGeo, new MeshBasicMaterial({ toneMapped: false }), at.length);
  const m = new Matrix4(), c = new Color();
  at.forEach(([x, y, z, color, r], i) => {
    mesh.setMatrixAt(i, m.makeScale(r, r, r).setPosition(x, y, z));
    mesh.setColorAt(i, c.set(color).multiplyScalar(power));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

/** a rod from a to b */
function rod(a: [number, number, number], b: [number, number, number], r: number): BufferGeometry {
  const from = new Vector3(...a), dir = new Vector3(...b).sub(from), len = dir.length();
  const g = new CylinderGeometry(r, r, len, 6).translate(0, len / 2, 0);
  g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, dir.normalize()));
  return g.translate(...a);
}

interface Machine { centre: Vector3; group: Group; step(t: number, dt: number): void }

const BRIGHT = ['#ffd27a', '#ff7a6a', '#ffd27a', '#9ad8ff', '#ffd27a', '#ffb0d0'];

function wheel(o: Ride): Machine {
  const g = new Group(), R = o.r, hub = R + 4.5;
  g.position.set(o.x, 0, o.z);
  const mat = partMaterial();
  const spin = new Group();
  spin.position.y = hub;
  const rimParts: Part[] = [[new CylinderGeometry(1.4, 1.4, 3.4, 14).rotateX(Math.PI / 2), '#c8c4bc']];
  const lights: [number, number, number, string, number][] = [];
  const cars = Math.round(R * 0.62);
  for (const z of [-1.3, 1.3]) {
    rimParts.push([new TorusGeometry(R, 0.2, 6, 72).translate(0, 0, z), '#d8d4cc'], [new TorusGeometry(R * 0.72, 0.12, 5, 56).translate(0, 0, z), '#b8b4ac']);
    for (let i = 0; i < cars; i++) {
      const a = (i / cars) * Math.PI * 2, b = ((i + 0.5) / cars) * Math.PI * 2;
      rimParts.push([rod([0, 0, z], [Math.cos(a) * R, Math.sin(a) * R, z], 0.08), '#a8a4a0']);
      rimParts.push([rod([Math.cos(a) * R, Math.sin(a) * R, z], [Math.cos(b) * R * 0.72, Math.sin(b) * R * 0.72, z], 0.05), '#a8a4a0']);
      for (let k = 2; k < 9; k++) lights.push([Math.cos(a) * R * (k / 9), Math.sin(a) * R * (k / 9), z * 1.08, BRIGHT[k % BRIGHT.length], 0.13]);
    }
    const n = Math.round(R * 5);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; lights.push([Math.cos(a) * R, Math.sin(a) * R, z * 1.18, BRIGHT[(i >> 2) % BRIGHT.length], 0.17]); }
  }
  spin.add(new Mesh(paint(rimParts), mat), lamps(lights));
  g.add(spin);
  // the two A-frames that hold the axle
  const legs: Part[] = [[box(R * 0.9, 0.5, 8, 0, 0.25, 0), '#4a4650']];
  for (const z of [-3, 3]) {
    for (const x of [-R * 0.36, R * 0.36]) legs.push([rod([x, 0, z], [0, hub, z * 0.62], 0.42), '#d8d4cc']);
    legs.push([rod([-R * 0.2, hub * 0.45, z * 0.82], [R * 0.2, hub * 0.45, z * 0.82], 0.18), '#d8d4cc']);
  }
  legs.push([rod([0, hub, -2.2], [0, hub, 2.2], 0.6), '#6a6670']);
  const frame = new Mesh(paint(legs), mat);
  frame.castShadow = true;
  g.add(frame);
  // gondolas hang upright from the rim
  const car = paint([
    [box(2.3, 1.1, 1.9, 0, -2.1, 0), '#ffffff'], [box(2.34, 0.14, 1.94, 0, -1.5, 0), '#e8e0c8'], [new ConeGeometry(1.7, 0.6, 4).rotateY(Math.PI / 4).translate(0, -0.25, 0), '#ffffff'],
    ...[-1.05, 1.05].flatMap((x) => [-0.85, 0.85].map((z) => [box(0.09, 1.1, 0.09, x, -1, z), '#d8d4cc'] as Part)),
    [rod([0, 0, 0], [0, -0.55, 0], 0.07), '#888890'], [box(1.5, 0.08, 1.2, 0, -0.58, 0), '#ffe0a8', 2],
    [new SphereGeometry(0.22, 8, 6).translate(-0.45, -1.33, 0.1), '#8a6448'], [new SphereGeometry(0.22, 8, 6).translate(0.5, -1.36, -0.15), '#6a4434'],
  ]);
  const gondolas = new InstancedMesh(car, mat, cars);
  gondolas.frustumCulled = false;
  const c = new Color();
  for (let i = 0; i < cars; i++) gondolas.setColorAt(i, c.set(['#b8343c', '#1e6a8a', '#d89a20', '#3a7a4a', '#7a3a7a'][i % 5]));
  g.add(gondolas);
  const m = new Matrix4();
  let angle = 0;
  return {
    centre: new Vector3(o.x, hub, o.z), group: g,
    step(t, dt) {
      angle += dt * 0.11 * (0.75 + 0.25 * Math.sin(t * 0.2));
      spin.rotation.z = angle;
      for (let i = 0; i < cars; i++) {
        const a = angle + (i / cars) * Math.PI * 2;
        gondolas.setMatrixAt(i, m.makeTranslation(Math.cos(a) * R, hub + Math.sin(a) * R, 0));
      }
      gondolas.instanceMatrix.needsUpdate = true;
    },
  };
}

function carousel(o: Ride): Machine {
  const g = new Group(), R = o.r, mat = partMaterial();
  g.position.set(o.x, 0, o.z);
  const turn = new Group();
  const parts: Part[] = [
    [cyl(R, R + 0.3, 0.45, 0, 0.22, 0, 28), '#6a4a34'], [cyl(1.1, 1.1, 5, 0, 2.7, 0, 12), '#c8a860'], [cyl(1.16, 1.16, 2.2, 0, 2.6, 0, 12), '#e8d8b0', 0.35],
    [cyl(R + 0.3, R + 0.3, 0.55, 0, 5.3, 0, 28), '#8a2430'], [new ConeGeometry(R + 0.35, 2.6, 24).translate(0, 6.85, 0), '#e8e0cc'],
    [cyl(0.08, 0.08, 1.2, 0, 8.6, 0, 6), '#c8a860'], [new SphereGeometry(0.3, 8, 6).translate(0, 9.3, 0), '#ffd27a', 2],
  ];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    parts.push([new ConeGeometry(R + 0.36, 2.62, 3, 1, true, a, Math.PI / 24).translate(0, 6.86, 0), '#8a2430']);
    parts.push([cyl(0.05, 0.05, 4.8, Math.sin(a) * (R - 1.3), 2.85, Math.cos(a) * (R - 1.3), 6), '#e0c878']);
  }
  const body = new Mesh(paint(parts), mat);
  body.castShadow = true;
  const lights: [number, number, number, string, number][] = [];
  for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; lights.push([Math.sin(a) * (R + 0.36), 5.05 + (i % 2) * 0.5, Math.cos(a) * (R + 0.36), BRIGHT[(i >> 1) % BRIGHT.length], 0.09]); }
  turn.add(body, lamps(lights));
  const horse = paint([
    [box(0.36, 0.42, 1.15, 0, 0, 0), '#ffffff'], [box(0.24, 0.62, 0.3, 0, 0.36, 0.55), '#ffffff'], [box(0.22, 0.24, 0.52, 0, 0.66, 0.74), '#ffffff'],
    [box(0.08, 0.42, 0.5, 0, 0.55, 0.38), '#c8901c'], [box(0.4, 0.1, 0.42, 0, 0.25, -0.05), '#8a2430'], [box(0.1, 0.5, 0.14, 0, 0, -0.68), '#c8901c'],
    ...[-0.13, 0.13].flatMap((x) => [[rod([x, -0.15, 0.42], [x, -0.72, 0.62], 0.055), '#ffffff'], [rod([x, -0.15, -0.42], [x, -0.72, -0.56], 0.055), '#ffffff']] as Part[]),
  ]);
  const horses = new InstancedMesh(horse, mat, 12);
  horses.frustumCulled = false;
  const c = new Color();
  for (let i = 0; i < 12; i++) horses.setColorAt(i, c.set(['#e8e0d0', '#6a4230', '#2a2a32', '#c89858'][i % 4]));
  turn.add(horses);
  g.add(turn);
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), one = new Vector3(1, 1, 1);
  return {
    centre: new Vector3(o.x, 3, o.z), group: g,
    step(t, dt) {
      turn.rotation.y += dt * 0.5;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        q.setFromAxisAngle(UP, a + Math.PI / 2);
        horses.setMatrixAt(i, m.compose(p.set(Math.sin(a) * (R - 1.3), 1.75 + Math.sin(t * 2.4 + i * 1.7) * 0.34, Math.cos(a) * (R - 1.3)), q, one));
      }
      horses.instanceMatrix.needsUpdate = true;
    },
  };
}

function swingRide(o: Ride): Machine {
  const g = new Group(), mat = partMaterial(), seats = 16, top = 16, arm = 6;
  g.position.set(o.x, 0, o.z);
  const mast = new Mesh(paint([[cyl(0.7, 1, top, 0, top / 2, 0, 12), '#d8d4cc'], [cyl(3, 3.4, 0.6, 0, 0.3, 0, 16), '#4a4650']]), mat);
  mast.castShadow = true;
  const head = new Group();
  head.position.y = top;
  const lights: [number, number, number, string, number][] = [];
  for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; lights.push([Math.sin(a) * arm, -0.1, Math.cos(a) * arm, BRIGHT[(i >> 1) % BRIGHT.length], 0.12], [Math.sin(a) * 2.2, 1.9, Math.cos(a) * 2.2, '#ffd27a', 0.1]); }
  head.add(new Mesh(paint([[cyl(arm, arm, 0.5, 0, 0, 0, 20), '#1e5a7a'], [new ConeGeometry(arm * 0.9, 2.4, 20).translate(0, 1.4, 0), '#e8b030']]), mat), lamps(lights));
  g.add(mast, head);
  const seat = paint([[rod([-0.3, 0, 0], [-0.3, -7.4, 0], 0.025), '#9a9aa4'], [rod([0.3, 0, 0], [0.3, -7.4, 0], 0.025), '#9a9aa4'], [box(0.8, 0.08, 0.45, 0, -7.45, 0), '#8a2430'], [box(0.8, 0.4, 0.08, 0, -7.22, -0.2), '#8a2430'],
    [box(0.4, 0.55, 0.3, 0, -7.1, 0), '#2a3a6a'], [new SphereGeometry(0.17, 8, 6).translate(0, -6.65, 0), '#a8704e'], [box(0.3, 0.1, 0.5, 0, -7.42, 0.3), '#1c1c28']]);
  const chairs = new InstancedMesh(seat, mat, seats);
  chairs.frustumCulled = false;
  g.add(chairs);
  const m = new Matrix4(), q = new Quaternion(), out = new Quaternion(), p = new Vector3(), one = new Vector3(1, 1, 1), axis = new Vector3();
  let angle = 0;
  return {
    centre: new Vector3(o.x, 9, o.z), group: g,
    step(t, dt) {
      // it winds up, flies and slows again
      const speed = 0.25 + 1.0 * Math.max(0, Math.min(1, Math.sin(t * 0.14) * 1.6 + 0.5));
      angle += dt * speed;
      const fly = Math.atan((speed * speed * (arm + 3)) / 9.8);
      head.rotation.y = angle;
      for (let i = 0; i < seats; i++) {
        const a = angle + (i / seats) * Math.PI * 2;
        // the chair faces the way it travels and swings out from the middle
        q.setFromAxisAngle(UP, a + Math.PI / 2);
        out.setFromAxisAngle(axis.set(Math.cos(a), 0, -Math.sin(a)), -fly);
        chairs.setMatrixAt(i, m.compose(p.set(Math.sin(a) * arm, top - 0.2, Math.cos(a) * arm), out.multiply(q), one));
      }
      chairs.instanceMatrix.needsUpdate = true;
    },
  };
}

/** a great boat that swings higher and higher on its pivot */
function ship(o: Ride): Machine {
  const g = new Group(), mat = partMaterial(), top = o.r + 4;
  g.position.set(o.x, 0, o.z);
  const frame: Part[] = [[box(5, 0.5, o.r * 2, 0, 0.25, 0), '#3a3640'], [rod([-2.6, top, 0], [2.6, top, 0], 0.3), '#c8c4bc']];
  for (const x of [-2.4, 2.4]) for (const z of [-o.r * 0.7, o.r * 0.7]) frame.push([rod([x, 0, z], [x, top, 0], 0.28), '#d89a20']);
  g.add(new Mesh(paint(frame), mat));
  const boat = new Group();
  boat.position.y = top;
  const R = top - 1.6, parts: Part[] = [], lights: [number, number, number, string, number][] = [];
  for (const x of [-1.6, 1.6]) parts.push([rod([x * 0.4, 0, 0], [x, -R + 0.8, -o.r * 0.55], 0.14), '#c8c4bc'], [rod([x * 0.4, 0, 0], [x, -R + 0.8, o.r * 0.55], 0.14), '#c8c4bc']);
  // the curved hull, in planks
  for (let i = -5; i <= 5; i++) {
    const z = (i / 5) * o.r * 0.8, rise = (i / 5) ** 2 * 2.2;
    parts.push([box(3.4, 0.9, o.r * 0.17, 0, -R + rise, z), i % 2 ? '#8a2a34' : '#a8383c'], [box(3.5, 0.14, o.r * 0.17, 0, -R + rise + 0.52, z), '#e8c060']);
    for (const x of [-1.75, 1.75]) lights.push([x, -R + rise + 0.62, z, BRIGHT[(i + 5) % BRIGHT.length], 0.13]);
    if (i % 2 === 0 && Math.abs(i) < 5) for (const x of [-0.8, 0.8]) parts.push([box(0.44, 0.6, 0.3, x, -R + rise + 0.75, z), '#2a3a6a'], [new SphereGeometry(0.22, 8, 6).translate(x, -R + rise + 1.28, z), '#a8704e']);
  }
  boat.add(new Mesh(paint(parts), mat), lamps(lights));
  g.add(boat);
  let phase = 0;
  return {
    centre: new Vector3(o.x, top * 0.6, o.z), group: g,
    step(t, dt) {
      phase += dt * 1.25;
      boat.rotation.x = Math.sin(phase) * (0.35 + 0.7 * Math.max(0, Math.sin(t * 0.09)));
    },
  };
}

/** bumper cars under a lit roof */
function bumper(o: Ride): Machine {
  const g = new Group(), mat = partMaterial(), R = o.r;
  g.position.set(o.x, 0, o.z);
  const hall: Part[] = [[box(R * 2, 0.24, R * 1.6, 0, 0.12, 0), '#3a3e4a'], [box(R * 2 + 1, 0.5, R * 1.6 + 1, 0, 4.4, 0), '#1e5a6a'], [box(R * 1.2, 0.8, R * 0.9, 0, 5, 0), '#e8b030']];
  for (const x of [-R, 0, R]) for (const z of [-R * 0.8, R * 0.8]) hall.push([box(0.24, 4.2, 0.24, x, 2.1, z), '#d8d4cc']);
  for (const z of [-R * 0.8, R * 0.8]) hall.push([box(R * 2, 0.4, 0.2, 0, 0.4, z), '#c8382a']);
  for (const x of [-R, R]) hall.push([box(0.2, 0.4, R * 1.6, x, 0.4, 0), '#c8382a']);
  const lights: [number, number, number, string, number][] = [];
  for (let x = -R; x <= R; x += 0.9) for (const z of [-R * 0.8 - 0.52, R * 0.8 + 0.52]) lights.push([x, 4.25, z, BRIGHT[Math.round(x + 20) % BRIGHT.length], 0.11]);
  for (let x = -R + 2; x < R; x += 4) for (const z of [-R * 0.4, R * 0.4]) lights.push([x, 4.08, z, '#ffe2b0', 0.2]);
  g.add(new Mesh(paint(hall), mat), lamps(lights));
  const n = 9;
  const car = paint([[box(1.3, 0.4, 1.8, 0, 0.5, 0), '#ffffff'], [box(1.5, 0.22, 2, 0, 0.36, 0), '#1c1c24'], [box(1, 0.4, 0.4, 0, 0.85, -0.6), '#ffffff'], [cyl(0.025, 0.025, 2.6, 0, 1.9, -0.8, 5), '#9a9aa4'],
    [box(0.46, 0.55, 0.32, 0, 1, -0.2), '#3a2a5a'], [new SphereGeometry(0.2, 8, 6).translate(0, 1.48, -0.2), '#a8704e'], [box(0.3, 0.1, 0.06, -0.4, 0.55, 0.92), '#ffe8c0', 2.6], [box(0.3, 0.1, 0.06, 0.4, 0.55, 0.92), '#ffe8c0', 2.6]]);
  const cars = new InstancedMesh(car, mat, n);
  cars.frustumCulled = false;
  const c = new Color();
  for (let i = 0; i < n; i++) cars.setColorAt(i, c.set(['#d8382a', '#2a7ad8', '#e8b020', '#2a9a5a', '#c84a9a'][i % 5]));
  g.add(cars);
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), one = new Vector3(1, 1, 1);
  return {
    centre: new Vector3(o.x, 1.5, o.z), group: g,
    step(t) {
      for (let i = 0; i < n; i++) {
        // each follows its own lopsided loop
        const a = t * (0.5 + (i % 3) * 0.17) + i * 2.1, b = t * (0.37 + (i % 4) * 0.11) + i * 1.3;
        const x = Math.sin(a) * (R - 1.6), z = Math.cos(b) * (R * 0.8 - 1.6);
        q.setFromAxisAngle(UP, Math.atan2(Math.cos(a) * (0.5 + (i % 3) * 0.17) * (R - 1.6), -Math.sin(b) * (0.37 + (i % 4) * 0.11) * (R * 0.8 - 1.6)));
        cars.setMatrixAt(i, m.compose(p.set(x, 0, z), q, one));
      }
      cars.instanceMatrix.needsUpdate = true;
    },
  };
}

/** festoons over the aisles and the posts of the gateway */
function decorations(q: Zone): Group {
  const g = new Group(), cx = (q.x0 + q.x1) / 2, cz = (q.z0 + q.z1) / 2;
  const lights: [number, number, number, string, number][] = [], wires: number[] = [], posts: Part[] = [];
  const strand = (a: [number, number, number], b: [number, number, number], n: number) => {
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const k = i / n, p: [number, number, number] = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * 0.9, a[2] + (b[2] - a[2]) * k];
      wires.push(...prev, ...p);
      if (i < n) lights.push([p[0], p[1] - 0.12, p[2], '#ffcf80', 0.09]);
      prev = p;
    }
  };
  let flip = 1;
  for (let x = q.x0 + 20; x < q.x1 - 18; x += 8) {
    for (const s of [-1, 1]) posts.push([cyl(0.07, 0.09, 5, x, 2.5, cz + s * 7.6, 6), '#3a2e28']);
    strand([x, 4.9, cz - 7.6], [x, 4.9, cz + 7.6], 14);
    strand([x, 4.9, cz - 7.6 * flip], [x + 8, 4.9, cz + 7.6 * flip], 16);
    flip = -flip;
  }
  // the same down the other aisle, and a ring of lamp poles round every ride
  for (let z = q.z0 + 20; z < q.z1 - 16; z += 8) {
    if (Math.abs(z - cz) < 12) continue;
    for (const s of [-1, 1]) posts.push([cyl(0.07, 0.09, 5, cx + s * 7.6, 2.5, z, 6), '#3a2e28']);
    strand([cx - 7.6, 4.9, z], [cx + 7.6, 4.9, z], 14);
    strand([cx - 7.6 * flip, 4.9, z], [cx + 7.6 * flip, 4.9, z + 8], 16);
    flip = -flip;
  }
  for (const o of fairRides(q)) {
    const rr = o.kind === 'wheel' ? 14 : o.r * 1.35 + 3.5, n = Math.max(6, Math.round(rr * 0.6));
    const at = (i: number): [number, number, number] => { const a = (i / n) * Math.PI * 2 + 0.3; return [o.x + Math.sin(a) * rr, 4.6, o.z + Math.cos(a) * rr]; };
    for (let i = 0; i < n; i++) {
      const p = at(i);
      posts.push([cyl(0.07, 0.09, 4.7, p[0], 2.35, p[2], 6), '#3a2e28']);
      if (i % 4 !== 3) strand(p, at(i + 1), 8);
    }
  }
  for (const s of [-1, 1]) {
    posts.push([box(1.4, 11.6, 1.4, cx + s * 10.9, 5.8, q.z0 + 9), '#6a1c28'], [new SphereGeometry(0.8, 10, 8).translate(cx + s * 10.9, 12.2, q.z0 + 9), '#ffd27a', 1.4]);
    for (let y = 1; y < 11; y += 0.7) lights.push([cx + s * 10.9, y, q.z0 + 8.2, BRIGHT[Math.round(y) % BRIGHT.length], 0.1]);
  }
  const wire = new BufferGeometry();
  wire.setAttribute('position', new Float32BufferAttribute(wires, 3));
  g.add(new LineSegments(wire, new LineBasicMaterial({ color: '#1a1620' })), lamps(lights, 2.8), new Mesh(paint(posts), partMaterial()));
  return g;
}

const BUILD: Record<Ride['kind'], (o: Ride) => Machine> = { wheel, carousel, swing: swingRide, ship, bumper };

export class Fairs {
  private machines: Machine[] = [];
  private grounds: { q: Zone; decor: Group; centre: Vector3 }[] = [];

  constructor(scene: Scene, zones: Zone[]) {
    for (const q of zones) {
      if (q.kind !== 'fair') continue;
      for (const o of fairRides(q)) {
        const machine = BUILD[o.kind](o);
        this.machines.push(machine);
        scene.add(machine.group);
      }
      const decor = decorations(q);
      scene.add(decor);
      this.grounds.push({ q, decor, centre: new Vector3((q.x0 + q.x1) / 2, 0, (q.z0 + q.z1) / 2) });
    }
  }

  private t = 0;
  update(dt: number, focus: Vector3) {
    this.t += dt;
    for (const m of this.machines) {
      // the big wheel is a landmark; the rest only need drawing from nearby
      const d = Math.hypot(m.centre.x - focus.x, m.centre.z - focus.z);
      m.group.visible = d < (m.centre.y > 15 ? 1500 : 600);
      if (d < 700) m.step(this.t, dt);
    }
    for (const g of this.grounds) g.decor.visible = Math.hypot(g.centre.x - focus.x, g.centre.z - focus.z) < 650;
  }

  /** 0..1: how loud the fair is from here */
  level(focus: Vector3): number {
    let best = 0;
    for (const { q } of this.grounds) {
      const dx = Math.max(q.x0 - focus.x, 0, focus.x - q.x1), dz = Math.max(q.z0 - focus.z, 0, focus.z - q.z1);
      best = Math.max(best, 1 - Math.hypot(dx, dz, focus.y * 0.8) / 190);
    }
    return Math.max(0, best);
  }
}
