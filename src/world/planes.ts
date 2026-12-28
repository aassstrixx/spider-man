// Airliners going over, high above the city, each drawing a white trail after it;
// at night only their lamps are to be seen, the strobes blinking. Three draws.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial,
  Points, PointsMaterial, Quaternion, Vector3, type Scene,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** how far from the player they fly before they come round again */
const SPAN = 2600;

interface Plane { x: number; z: number; y: number; heading: number; speed: number; phase: number }

const UP = new Vector3(0, 1, 0);

export class Planes {
  private planes: Plane[] = [];
  private hull: InstancedMesh;
  private trail: InstancedMesh;
  private lamps: Points;
  private clock = 0;
  private placed = false;

  constructor(scene: Scene) {
    // flight ways across the island, each at its own height
    for (const [y, heading, speed] of [[640, 0.5, 92], [880, 3.55, 118], [1150, 1.9, 135]]) this.planes.push({ x: 0, z: 0, y, heading, speed, phase: y / 97 });
    this.hull = new InstancedMesh(airliner(), new MeshBasicMaterial({ vertexColors: true, fog: false }), this.planes.length);
    this.trail = new InstancedMesh(contrail(), new MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, depthWrite: false, side: DoubleSide }), this.planes.length);
    const at = new BufferGeometry();
    at.setAttribute('position', new BufferAttribute(new Float32Array(this.planes.length * 9), 3).setUsage(DynamicDrawUsage));
    at.setAttribute('color', new BufferAttribute(new Float32Array(this.planes.length * 9), 3).setUsage(DynamicDrawUsage));
    this.lamps = new Points(at, new PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, fog: false }));
    for (const o of [this.hull, this.trail, this.lamps]) {
      o.frustumCulled = false;
      o.matrixAutoUpdate = false;
      o.userData = { noReflect: true, planes: true };
      scene.add(o);
    }
    this.trail.renderOrder = 2;
  }

  update(dt: number, focus: Vector3, night: number) {
    this.clock += dt;
    const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), one = new Vector3(1.3, 1.3, 1.3);
    const lamp = this.lamps.geometry.attributes.position, shade = this.lamps.geometry.attributes.color;
    this.planes.forEach((plane, n) => {
      const dx = Math.sin(plane.heading), dz = Math.cos(plane.heading);
      if (!this.placed) {
        const along = [-500, 300, -1100][n], aside = [350, -600, 900][n];
        plane.x = focus.x + dx * along - dz * aside;
        plane.z = focus.z + dz * along + dx * aside;
      }
      plane.x += dx * plane.speed * dt;
      plane.z += dz * plane.speed * dt;
      // (gone far off one side, it comes in again from the other)
      for (const axis of ['x', 'z'] as const) {
        const d = plane[axis] - focus[axis];
        if (d > SPAN) plane[axis] -= 2 * SPAN;
        else if (d < -SPAN) plane[axis] += 2 * SPAN;
      }
      p.set(plane.x, plane.y, plane.z);
      q.setFromAxisAngle(UP, plane.heading);
      m.compose(p, q, one);
      this.hull.setMatrixAt(n, m);
      this.trail.setMatrixAt(n, m);
      // wing tips red and green, and a white strobe at the tail
      const strobe = (this.clock * 0.9 + plane.phase) % 1 < 0.08 ? 2.2 : 0;
      for (const [k, side, back, r, g, b] of [[0, 22, -6, 1.6, 0.1, 0.1], [1, -22, -6, 0.1, 1.5, 0.3], [2, 0, -24, strobe, strobe, strobe]]) {
        const i = n * 3 + k;
        lamp.setXYZ(i, plane.x + (dz * side + dx * back) * 1.3, plane.y + (k === 2 ? 4 : 0), plane.z + (-dx * side + dz * back) * 1.3);
        shade.setXYZ(i, r, g, b);
      }
    });
    this.placed = true;
    lamp.needsUpdate = shade.needsUpdate = true;
    this.hull.instanceMatrix.needsUpdate = this.trail.instanceMatrix.needsUpdate = true;
    this.lamps.visible = night > 0.3;
    // (by night only a dim shape, and the trail all but lost)
    (this.hull.material as MeshBasicMaterial).color.setScalar(1 - 0.86 * night);
    (this.trail.material as MeshBasicMaterial).opacity = 1 - 0.9 * night;
  }
}

/** an airliner about forty metres long, its nose towards +z, painted as if lit from above */
function airliner(): BufferGeometry {
  const paint = (g: BufferGeometry, color: string) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute('uv');
    const n = flat.attributes.position.count, normal = flat.attributes.normal;
    const c = new Color(color), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const lit = 0.72 + 0.28 * Math.max(-0.6, normal.getY(i) + normal.getX(i) * 0.3);
      a.set([c.r * lit, c.g * lit, c.b * lit], i * 3);
    }
    flat.setAttribute('color', new BufferAttribute(a, 3));
    return flat;
  };
  const wing = (span: number, chord: number, sweep: number, z: number, y: number, side: number) => {
    const g = new BoxGeometry(span, 0.4, chord).translate((side * span) / 2, 0, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const out = Math.abs(p.getX(i)) / span;
      p.setZ(i, p.getZ(i) * (1 - 0.65 * out) - sweep * out);
    }
    return g.translate(0, y, z);
  };
  const parts = [
    paint(new CylinderGeometry(2.2, 2.2, 30, 8).rotateX(Math.PI / 2), '#eef0f4'),
    paint(new ConeGeometry(2.2, 6, 8).rotateX(Math.PI / 2).translate(0, 0, 18), '#dfe3ea'),
    paint(new ConeGeometry(2.2, 9, 8).rotateX(-Math.PI / 2).translate(0, 0, -19.5), '#dfe3ea'),
  ];
  for (const s of [-1, 1]) {
    parts.push(paint(wing(21, 8, 11, 1, -0.6, s), '#c4cad4'), paint(wing(8, 4, 5, -18, 0.6, s), '#c4cad4'));
    parts.push(paint(new CylinderGeometry(1.1, 0.9, 5, 7).rotateX(Math.PI / 2).translate(s * 7.5, -2, 1), '#8a94a4'));
  }
  const fin = new BoxGeometry(0.5, 8, 6).translate(0, 4, 0);
  const p = fin.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const up = p.getY(i) / 8;
    p.setZ(i, p.getZ(i) * (1 - 0.5 * up) - 4 * up - 17);
  }
  parts.push(paint(fin, '#c8443a'));
  return mergeGeometries(parts);
}

/** two thin white wakes behind the engines, widening and fading away */
function contrail(): BufferGeometry {
  const position: number[] = [], color: number[] = [];
  const STEPS = 14, LONG = 620;
  const at = (side: number, k: number, edge: number) => {
    const t = k / STEPS;
    return { p: [side * (7.5 + t * 3) + edge * (0.7 + t * 6), -2, -6 - t * LONG], a: (k === 0 ? 0 : 0.6 * Math.pow(1 - t, 1.4)) };
  };
  for (const side of [-1, 1]) {
    for (let k = 0; k < STEPS; k++) {
      // (flat, seen from below: bright along the middle, fading at the edges)
      for (const edge of [-1, 1]) {
        const a = at(side, k, 0), b = at(side, k + 1, 0), c = at(side, k + 1, edge), d = at(side, k, edge);
        for (const [v, soft] of [[a, 1], [b, 1], [c, 0], [a, 1], [c, 0], [d, 0]] as const) {
          position.push(...v.p);
          color.push(1, 1, 1, v.a * soft);
        }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 4));
  return g;
}
