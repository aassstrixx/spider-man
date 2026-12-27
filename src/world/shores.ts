// Where the city ends: embankments and quays round both islands, the southern
// tip with its park and ferry terminal, finger piers, the harbour with its boats,
// lighthouses and the statue with her torch, and across the water the far shores —
// streets of lower buildings, works and cranes, and wooded hills that fade into
// the haze.
import {
  AdditiveBlending, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry,
  Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshToonMaterial,
  PlaneGeometry, Quaternion, ShaderMaterial, Shape, ShapeGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3,
  type Material, type Scene,
} from 'three';
import type { Physics } from '../physics/Physics';
import { rng } from '../core/math';
import type { Grapple } from '../traversal/Grapple';
import { worldGradient, worldUniforms } from './materials';
import { bulbs } from './scenery';
import { Horizon, containerShip, tanker, foamMaterial, wakeGeometry, SHIP_SOLIDS } from './horizon';
import { GLSL_SKY, skyUniform } from './sky';
import { box, cyl, paint, sedanBody, wheels, type Part } from './vehicles';
import { BANK_IN, BRIDGE2_Z, BRIDGE_Z, HALF_X, HALF_Z, HARBOUR, LAND_X, LAND_Z, OUT_N, OUT_X, TIP, type Box } from './layout';

export interface ShoreContext {
  scene: Scene;
  physics: Physics;
  propMat: Material;
  tree: BufferGeometry;
  crane: BufferGeometry;
  /** draw a batch of windowed buildings */
  buildings: (boxes: Box[]) => InstancedMesh;
}

export const FAR_S = LAND_Z + HARBOUR;
/** the statue's island, on the line of the river so that it closes the view down it */
export const LIBERTY = { x: -70, z: LAND_Z + 520 };

const M = new Matrix4(), Q = new Quaternion(), UP = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1), P = new Vector3(), S = new Vector3();

type Placed = { x: number; y: number; z: number; rot?: number; s?: number; sy?: number; color?: string };

function instances(scene: Scene, geo: BufferGeometry, mat: Material, list: Placed[]) {
  const mesh = new InstancedMesh(geo, mat, list.length);
  const c = new Color(), tinted = list.some((p) => p.color);
  list.forEach((p, i) => {
    Q.setFromAxisAngle(UP, p.rot ?? 0);
    const s = p.s ?? 1;
    mesh.setMatrixAt(i, M.compose(P.set(p.x, p.y, p.z), Q, S.set(s, p.sy ?? s, s)));
    if (tinted) mesh.setColorAt(i, c.set(p.color ?? '#ffffff'));
  });
  mesh.computeBoundingSphere();
  scene.add(mesh);
  return mesh;
}

/** a flat band along a path, `width` wide: roads and walks */
export function ribbon(points: [number, number][], width: number, y: number, closed = false): BufferGeometry {
  const curve = new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, y, z)), closed, 'catmullrom', 0.4);
  const n = Math.max(2, Math.ceil(curve.getLength() / 6));
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  let along = 0;
  const prev = new Vector3();
  for (let i = 0; i <= n; i++) {
    const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n);
    if (i) along += p.distanceTo(prev);
    prev.copy(p);
    const sx = -t.z, sz = t.x, l = Math.hypot(sx, sz) || 1;
    for (const k of [-1, 1]) { pos.push(p.x + (sx / l) * k * width / 2, y, p.z + (sz / l) * k * width / 2); nor.push(0, 1, 0); uv.push(k * width / 2, along); }
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** open ground drawn in the shader: lawn, a planned town, a road or a paved walk */
function landMaterial(kind: 'lawn' | 'town' | 'road' | 'walk'): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: worldGradient(), side: DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms, { uSky: skyUniform });
    s.vertexShader = 'varying vec3 vW; varying vec2 vR;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz; vR = uv;');
    const body = {
      lawn: `col = vec3(0.075, 0.15, 0.055) * (0.65 + 0.7 * n(vW.xz * 0.045)) * (0.85 + 0.3 * n(vW.xz * 0.8) * near);
        col = mix(col, vec3(0.13, 0.19, 0.06), smoothstep(0.6, 0.66, n(vW.xz * 0.021 + 7.0)));
        col *= 1.0 - 0.14 * step(0.5, fract((vW.x + vW.z) / 7.0)) * near;`,
      town: `vec2 q = mod(vW.xz, vec2(58.0, 46.0));
        float street = 1.0 - step(7.0, q.x) * step(7.0, q.y);
        vec2 id = floor(vW.xz / 29.0);
        float k = h(id);
        col = k < 0.2 ? vec3(0.07, 0.14, 0.05) : mix(vec3(0.17, 0.13, 0.11), vec3(0.14, 0.14, 0.17), h(id + 4.0));
        col *= 0.8 + 0.4 * n(vW.xz * 0.13);
        col = mix(col, vec3(0.055, 0.055, 0.07), street);
        vec2 lamp = fract(vW.xz / 19.0) - 0.5;
        glow = vec3(1.0, 0.66, 0.3) * (1.0 - smoothstep(0.05, 0.11, length(lamp))) * step(0.45, h(floor(vW.xz / 19.0))) * NIGHT * 0.9;`,
      road: `col = vec3(0.075, 0.072, 0.085) * (0.8 + 0.4 * n(vW.xz * 0.4));
        float edge = step(abs(abs(vR.x) - 7.0), 0.14);
        float dash = step(abs(abs(vR.x) - 3.5), 0.1) * step(0.5, fract(vR.y / 9.0));
        float mid = step(abs(abs(vR.x) - 0.22), 0.09);
        col = mix(col, vec3(0.6, 0.6, 0.62), max(edge, dash) * near);
        col = mix(col, vec3(0.62, 0.45, 0.08), mid * near);`,
      walk: `vec2 f = fract(vW.xz / 1.6); float joint = step(f.x, 0.045) + step(f.y, 0.045);
        col = vec3(0.23, 0.19, 0.17) * (0.85 + 0.25 * h(floor(vW.xz / 1.6))) * (1.0 - 0.3 * min(joint, 1.0) * near);`,
    }[kind];
    s.fragmentShader = `uniform float uNight; uniform float uRain; varying vec3 vW; varying vec2 vR;
      ${GLSL_SKY}
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      ` + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float near = 1.0 - smoothstep(0.25, 0.8, fwidth(vW.x) + fwidth(vW.z));
        vec3 col = vec3(0.1), glow = vec3(0.0);
        ${body}
        col *= 1.0 - 0.22 * uRain;
        col = mix(col, vec3(0.62, 0.68, 0.8), SNOW * 0.85);
        diffuseColor.rgb = col;
        totalEmissiveRadiance += glow;
      }`);
  };
  m.customProgramCacheKey = () => 'land-' + kind;
  return m;
}

/** a ferry: a double-ended orange hull with two decks of windows, in our own lines */
function ferryGeometry(): BufferGeometry {
  const hull = new Shape();
  hull.moveTo(-5, -15); hull.quadraticCurveTo(-7, 0, -5, 15); hull.quadraticCurveTo(0, 23, 5, 15);
  hull.quadraticCurveTo(7, 0, 5, -15); hull.quadraticCurveTo(0, -23, -5, -15);
  const slab = (depth: number, y: number, s = 1) => new ExtrudeGeometry(hull, { depth, bevelEnabled: false, curveSegments: 6 }).rotateX(Math.PI / 2).scale(s, 1, s).translate(0, y + depth, 0);
  const parts: Part[] = [[slab(0.8, -0.4, 0.98), '#1c1c24'], [slab(2.6, 0.4), '#e8731c'], [slab(0.25, 3, 1.02), '#f4e6c8'], [slab(2.4, 3.25, 0.9), '#e8731c'], [slab(0.25, 5.65, 0.93), '#f4e6c8'], [slab(1.9, 5.9, 0.7), '#e8731c'], [slab(0.2, 7.8, 0.74), '#3a2a26']];
  for (let z = -11; z <= 11; z += 2.2) for (const x of [-1, 1]) parts.push([box(0.12, 1, 1.2, x * 6.05, 4.4, z), '#ffd9a0', 1.3], [box(0.12, 0.9, 1.1, x * 4.75, 6.9, z * 0.75), '#ffd9a0', 1]);
  for (const z of [-9, 9]) parts.push([box(3.2, 1.7, 2.6, 0, 8.8, z), '#f4e6c8'], [box(3.3, 0.7, 2.7, 0, 9.1, z), '#182040', 0.3]);
  parts.push([cyl(1, 1.2, 3.2, 0, 9.6, 0), '#e8731c'], [cyl(1.02, 1.02, 0.5, 0, 11.3, 0), '#14141a']);
  return paint(parts);
}

/** the statue: a star fort, a stepped pedestal and the copper figure with her torch */
function liberty(): { stone: BufferGeometry; copper: BufferGeometry; flame: BufferGeometry } {
  const stone: Part[] = [];
  const star = new Shape();
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2, r = i % 2 ? 24 : 34;
    if (i) star.lineTo(Math.cos(a) * r, Math.sin(a) * r); else star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  stone.push([new ExtrudeGeometry(star, { depth: 9, bevelEnabled: false }).rotateX(-Math.PI / 2), '#9a8a78']);
  const step = (w: number, h: number, y: number, c = '#cbb89c') => stone.push([box(w, h, w, 0, y + h / 2, 0), c]);
  step(30, 4, 9); step(25, 3, 13); step(19, 3, 16, '#b8a68c'); step(15, 17, 19); step(18, 1.6, 36, '#b8a68c'); step(16, 4, 37.6); step(17.5, 1.2, 41.6, '#b8a68c'); step(12, 3, 42.8);
  for (const side of [0, 1, 2, 3]) {
    const turn = (g: BufferGeometry) => g.rotateY((side * Math.PI) / 2);
    for (const u of [-4.6, -1.6, 1.6, 4.6]) stone.push([turn(cyl(0.65, 0.75, 11, u, 27.5, 8.2, 8)), '#dccaae']);
    stone.push([turn(box(12.4, 1.2, 2.2, 0, 33.6, 8)), '#dccaae'], [turn(box(2.4, 4.4, 0.4, 0, 22.5, 7.6)), '#2a2430'], [turn(box(12.4, 1.4, 2.2, 0, 21.3, 8)), '#dccaae']);
  }
  const C = '#6fb29c', D = '#579a86';
  const copper: Part[] = [];
  const base = 45.8;
  // the robe: a turned profile with deep folds running down it
  const profile: [number, number][] = [[5.6, 0], [5.3, 3], [4.5, 9], [3.9, 14], [3.7, 18], [4.0, 21], [3.5, 24], [1.9, 26.2], [1.15, 27.2], [1.1, 28]];
  const robe = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 48);
  const at = robe.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), a = Math.atan2(x, z);
    const fold = 1 + (Math.sin(a * 11 + y * 0.22) * 0.075 + Math.sin(a * 5 - y * 0.4) * 0.05) * (1 - y / 30);
    at.setXYZ(i, x * fold * 1.04, y, z * fold * 0.82);
  }
  robe.computeVertexNormals();
  copper.push([robe.translate(0, base, 0), C]);
  // the mantle thrown across from the shoulder
  copper.push([new TorusGeometry(3.3, 0.75, 6, 20, Math.PI * 1.25).rotateZ(-0.6).scale(1, 1.25, 0.8).translate(0.2, base + 20, 0.9), D]);
  const head = base + 29.8;
  copper.push([new SphereGeometry(1.9, 16, 12).scale(1, 1.12, 1).translate(0, head, 0.2), C], [new SphereGeometry(2.05, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).translate(0, head + 0.35, -0.15), D]);
  copper.push([cyl(2.15, 2.15, 0.6, 0, head + 1.45, 0, 20), D]);
  for (let i = 0; i < 7; i++) {
    const a = -1.45 + (i / 6) * 2.9;
    copper.push([new ConeGeometry(0.34, 3.6, 5).translate(0, 1.8, 0).rotateZ(-a).rotateX(-0.25).translate(Math.sin(a) * 1.9, head + 1.5 + Math.cos(a) * 1.2, 0.4), C]);
  }
  const limb = (from: Vector3, to: Vector3, r0: number, r1: number) => {
    const d = to.clone().sub(from), g = new CylinderGeometry(r1, r0, d.length(), 10);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, d.normalize()));
    copper.push([g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2), C], [new SphereGeometry(r1 * 1.05, 8, 6).translate(to.x, to.y, to.z), C]);
  };
  // the raised arm and torch
  limb(new Vector3(-2.6, base + 24, 0), new Vector3(-4.6, base + 31, 0.6), 1.35, 1.0);
  limb(new Vector3(-4.6, base + 31, 0.6), new Vector3(-4.9, base + 40.5, 0.9), 1.0, 0.6);
  copper.push([cyl(0.45, 0.2, 3.4, -4.9, base + 42.4, 0.9, 8), D], [cyl(1.5, 0.7, 0.9, -4.9, base + 44.4, 0.9, 14), D], [cyl(1.62, 1.62, 0.22, -4.9, base + 44.95, 0.9, 14), C]);
  // the other arm holds the tablet to her side
  limb(new Vector3(2.8, base + 23.5, 0), new Vector3(3.8, base + 18, 1.2), 1.25, 0.95);
  limb(new Vector3(3.8, base + 18, 1.2), new Vector3(2.6, base + 19.5, 2.9), 0.9, 0.6);
  copper.push([box(3.4, 5.4, 0.7).rotateZ(-0.2).rotateY(0.25).translate(3.1, base + 20.3, 2.9), D]);
  const flame = paint([[new ConeGeometry(1.05, 3, 9).translate(-4.9, base + 46.5, 0.9), '#ffb030', 2.6], [new SphereGeometry(0.95, 10, 8).translate(-4.9, base + 45.6, 0.9), '#ffd060', 3]]);
  return { stone: paint(stone), copper: paint(copper), flame };
}

export class Shores {
  private boats: { mesh: InstancedMesh; wake: InstancedMesh; stern: number; index: number; cx: number; cz: number; rx: number; rz: number; speed: number; phase: number }[] = [];
  private cars!: InstancedMesh;
  private lanes: { x: number; z: number; dx: number; dz: number; len: number; t: number; v: number }[] = [];
  private beams: Mesh[] = [];
  private t = 0;
  private horizon!: Horizon;

  constructor(private ctx: ShoreContext) {
    this.quays();
    this.tip();
    this.embankment();
    this.harbour();
    this.anchored();
    this.farShores();
    this.traffic();
    const town = landMaterial('town');
    this.horizon = new Horizon({
      scene: ctx.scene, propMat: ctx.propMat, tree: ctx.tree, buildings: ctx.buildings, physics: ctx.physics,
      ground: (w, d, x, z) => {
        const plate = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), town);
        plate.position.set(x, -0.9, z);
        const wall = new Mesh(paint([[box(w, 3.4, 3, x, -2.65, z + d / 2), '#6a5e54']]), ctx.propMat);
        ctx.scene.add(plate, wall);
      },
    });
  }

  /** stone walls along the river and the harbour front */
  private quays() {
    const { scene, propMat, physics } = this.ctx;
    const parts: Part[] = [];
    const wall = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), turn = Math.atan2(-(z1 - z0), x1 - x0), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      parts.push([box(len, 5, 1.6).rotateY(turn).translate(mx, -2.55, mz), '#6a5e54'], [box(len, 0.3, 1.9).rotateY(turn).translate(mx, -0.05, mz), '#a89c88'],
        [box(len, 0.45, 1.8).rotateY(turn).translate(mx, -1.9, mz), '#4a4038']);
    };
    for (const s of [-1, 1]) {
      wall(s * BANK_IN, LAND_Z, s * OUT_X, LAND_Z);
      wall(s * BANK_IN, OUT_N, s * BANK_IN, -LAND_Z);
    }
    physics.addBox(-(BANK_IN + LAND_X) / 2, -2.55, LAND_Z, LAND_X - BANK_IN, 5, 1.6);
    for (let i = 0; i < TIP.length - 1; i++) wall(TIP[i][0], TIP[i][1], TIP[i + 1][0], TIP[i + 1][1]);
    // timber fenders along the walls
    for (let x = BANK_IN + 8; x < LAND_X; x += 16) parts.push([cyl(0.3, 0.3, 3.6, -x, -2.4, LAND_Z + 1, 6), '#2a2018'], [cyl(0.3, 0.3, 3.6, Math.max(x, 780), -2.4, LAND_Z + 1, 6), '#2a2018']);
    const mesh = new Mesh(paint(parts), propMat);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }

  /** the island's southern point: a park with curving walks, the ferry terminal and its slips */
  private tip() {
    const { scene, propMat, physics, tree } = this.ctx;
    const shape = new Shape(TIP.map(([x, z]) => new Vector2(x, -z)));
    const ground = new Mesh(new ShapeGeometry(shape).rotateX(-Math.PI / 2), landMaterial('lawn'));
    ground.position.y = -0.03;
    ground.receiveShadow = true;
    scene.add(ground);
    // solid ground under it, in strips across
    for (let z = LAND_Z - 2; z < LAND_Z + 292; z += 14) {
      const xs: number[] = [];
      for (let i = 0; i < TIP.length - 1; i++) {
        const [ax, az] = TIP[i], [bx, bz] = TIP[i + 1], m = z + 7;
        if ((az - m) * (bz - m) <= 0 && az !== bz) xs.push(ax + ((bx - ax) * (m - az)) / (bz - az));
      }
      if (xs.length >= 2) physics.addBox((Math.min(...xs) + Math.max(...xs)) / 2, -2, z + 7, Math.max(...xs) - Math.min(...xs), 4, 14);
    }
    const z0 = LAND_Z;
    const inset: [number, number][] = [[118, z0 - 14], [122, z0 + 84], [178, z0 + 180], [270, z0 + 248], [368, z0 + 262], [466, z0 + 226], [588, z0 + 122], [724, z0 - 14]];
    const road = new Mesh(ribbon(inset, 16, 0.03), landMaterial('road'));
    const walk = landMaterial('walk');
    const paths = [
      ribbon([[108, z0 + 20], [112, z0 + 90], [170, z0 + 188], [268, z0 + 262], [368, z0 + 276], [472, z0 + 238], [598, z0 + 130], [690, z0 + 40]], 7, 0.02),
      ribbon([[180, z0 - 10], [250, z0 + 60], [210, z0 + 130], [290, z0 + 200], [360, z0 + 232]], 5, 0.045),
      ribbon([[610, z0 - 10], [500, z0 + 40], [530, z0 + 130], [430, z0 + 160], [378, z0 + 232]], 5, 0.047),
      ribbon([[135, z0 + 60], [240, z0 + 62], [330, z0 + 100], [420, z0 + 62], [640, z0 + 50]], 4.5, 0.055),
      ribbon([[330, z0 + 40], [392, z0 + 80], [380, z0 + 150], [316, z0 + 160], [280, z0 + 105]], 4, 0.065, true),
    ].map((g) => new Mesh(g, walk));
    for (const m of [road, ...paths]) { m.receiveShadow = true; scene.add(m); }
    // groves, kept off the walks and the road
    const r = rng(71), trees: Placed[] = [], lamps: Vector3[] = [];
    const inside = (x: number, z: number) => {
      let hit = false;
      for (let i = 0, j = inset.length - 1; i < inset.length; j = i++) {
        const [xi, zi] = inset[i], [xj, zj] = inset[j];
        if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
      }
      return hit;
    };
    for (let i = 0; i < 700 && trees.length < 260; i++) {
      const x = 130 + r() * 590, z = z0 + 8 + r() * 250;
      if (!inside(x, z) || !inside(x + 13, z) || !inside(x - 13, z) || !inside(x, z + 13) || (Math.abs(x - 368) < 56 && z > z0 + 196)) continue;
      trees.push({ x, y: 0, z, rot: r() * 6, s: 0.9 + r() * 0.8, color: ['#2c6a3c', '#4f7a34', '#6a7a30', '#2a5c4c', '#8a6a2c'][(r() * 5) | 0] });
    }
    instances(scene, tree, propMat, trees);
    for (let k = 0; k < 20; k++) lamps.push(new Vector3(160 + k * 27, 4.2, z0 + 54 + Math.sin(k) * 9));
    scene.add(bulbs(lamps, 0.34, '#ffd9a0', 3));
    scene.add(new Mesh(paint(lamps.map((p) => [cyl(0.1, 0.16, p.y, p.x, p.y / 2, p.z, 6), '#1c2420'] as Part)), propMat));

    // the ferry terminal at the very point: a long hall under a barrel roof, and three slips
    const cz = z0 + 220, hall: Part[] = [
      [box(96, 10, 22, 368, 5, cz), '#d8c8a8'], [box(100, 0.8, 25, 368, 10.4, cz), '#4f8a7a'],
      [new CylinderGeometry(11, 11, 96, 24, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.55, 1).translate(368, 10.8, cz), '#5c9a88'],
    ];
    for (let x = 326; x <= 410; x += 9.3) hall.push([box(5.6, 5, 0.3, x, 4.4, cz - 11.1), '#ffdca0', 1.4], [new CylinderGeometry(2.8, 2.8, 0.3, 14).rotateX(Math.PI / 2).translate(x, 6.9, cz - 11.1), '#ffdca0', 1.4], [box(5.6, 5, 0.3, x, 4.4, cz + 11.1), '#ffdca0', 1.4], [box(1.2, 10.4, 0.8, x + 4.65, 5.2, cz - 11.2), '#efe2c4'], [box(1.2, 10.4, 0.8, x + 4.65, 5.2, cz + 11.2), '#efe2c4']);
    hall.push([box(14, 7, 8, 368, 17, cz - 5), '#d8c8a8'], [new CylinderGeometry(3, 3, 0.5, 20).rotateX(Math.PI / 2).translate(368, 17.4, cz - 9.2), '#fff4d8', 1.6]);
    physics.addBox(368, 5.5, cz, 96, 11, 22);
    const slips: Part[] = [];
    for (const x of [292, 368, 444]) {
      const at = x === 368 ? z0 + 300 : z0 + 268;
      for (const s of [-1, 1]) for (let k = 0; k < 9; k++) slips.push([cyl(0.7, 0.8, 6 - k * 0.2, x + s * (10 - k * 0.35), -1.2, at + k * 5.2, 7), '#4a3424']);
      slips.push([box(16, 0.5, 14, x, -0.6, at - 4), '#6a5040']);
    }
    for (const parts of [hall, slips]) { const m = new Mesh(paint(parts), propMat); m.castShadow = m.receiveShadow = true; scene.add(m); }
    // one boat waiting in the middle slip
    const moored = new Mesh(ferryGeometry(), propMat);
    moored.position.set(368, -2.4, z0 + 326);
    scene.add(moored);
  }

  /** the promenade round both islands: trees, lamps, benches and bollards */
  private embankment() {
    const { scene, propMat, tree } = this.ctx;
    const r = rng(12), trees: Placed[] = [], posts: Part[] = [], lamps: Vector3[] = [];
    const run = (x0: number, z0: number, x1: number, z1: number, inx: number, inz: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / len, uz = (z1 - z0) / len;
      const rot = Math.atan2(ux, uz);
      for (let u = 14; u < len - 8; u += 11) {
        const x = x0 + ux * u, z = z0 + uz * u;
        if (Math.abs(z - BRIDGE_Z) < 14 || Math.abs(z - BRIDGE2_Z) < 14) continue;
        trees.push({ x: x + inx * 14, y: 0, z: z + inz * 14, rot: r() * 6, s: 0.75 + r() * 0.35, color: ['#3f7a3c', '#5a8a34', '#2c6a48'][(r() * 3) | 0] });
        if ((u / 11) % 2 < 1) {
          lamps.push(new Vector3(x + inx * 4, 4.3, z + inz * 4));
          posts.push([cyl(0.09, 0.15, 4.3, x + inx * 4, 2.15, z + inz * 4, 6), '#1c2420']);
        } else posts.push([box(0.6, 0.12, 2.2).rotateY(rot).translate(x + inx * 6.5, 0.5, z + inz * 6.5), '#8a5a34'], [box(0.5, 0.45, 0.12).rotateY(rot).translate(x + inx * 6.5, 0.22, z + inz * 6.5), '#20242c']);
        posts.push([cyl(0.14, 0.18, 0.9, x + inx * 1.6, 0.45, z + inz * 1.6, 7), '#20242c']);
      }
    };
    run(-LAND_X, LAND_Z, -BANK_IN, LAND_Z, 0, -1);
    run(780, LAND_Z, LAND_X, LAND_Z, 0, -1);
    instances(scene, tree, propMat, trees);
    scene.add(new Mesh(paint(posts), propMat));
    scene.add(bulbs(lamps, 0.3, '#ffd9a0', 3));
  }

  /** piers, boats, lighthouses, cranes and the statue */
  private harbour() {
    const { scene, propMat, physics, tree } = this.ctx;
    const deck: Part[] = [], lights: Vector3[] = [], r = rng(33);
    // finger piers off the south shore and the flanks of the point
    const pier = (x: number, z: number, len: number, alongZ: boolean, dir: number, shed: boolean) => {
      const w = 11, cx = alongZ ? x : x + (dir * len) / 2, cz = alongZ ? z + (dir * len) / 2 : z;
      deck.push([box(alongZ ? w : len, 0.6, alongZ ? len : w, cx, -0.35, cz), '#8a7460']);
      physics.addBox(cx, -0.35, cz, alongZ ? w : len, 0.6, alongZ ? len : w);
      for (let u = 3; u < len; u += 9) for (const v of [-w / 2 + 0.6, w / 2 - 0.6]) deck.push([cyl(0.35, 0.4, 3.6, alongZ ? x + v : x + dir * u, -2.4, alongZ ? z + dir * u : z + v, 6), '#3a2a1e']);
      if (shed) {
        const l = len * 0.66, sx = alongZ ? x : x + dir * (l / 2 + 6), sz = alongZ ? z + dir * (l / 2 + 6) : z, color = ['#a85a3c', '#4f7a8a', '#c89a54', '#7a8a6a'][(r() * 4) | 0];
        deck.push([box(alongZ ? w - 3 : l, 5, alongZ ? l : w - 3, sx, 2.45, sz), color]);
        const roof = new CylinderGeometry((w - 3) / 2, (w - 3) / 2, l, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.5, 1);
        deck.push([roof.rotateY(alongZ ? Math.PI / 2 : 0).translate(sx, 4.9, sz), '#5a5058']);
        physics.addBox(sx, 3, sz, alongZ ? w - 3 : l, 6, alongZ ? l : w - 3);
        for (let u = -l / 2 + 3; u < l / 2; u += 5) for (const v of [-1, 1]) deck.push([box(alongZ ? 0.12 : 2, 1.6, alongZ ? 2 : 0.12, sx + (alongZ ? v * (w - 3) / 2 : u), 2.6, sz + (alongZ ? u : v * (w - 3) / 2)), '#ffd9a0', 1.1]);
      }
      lights.push(new Vector3(alongZ ? x : x + dir * (len - 1), 1.4, alongZ ? z + dir * (len - 1) : z));
    };
    for (const x of [-560, -470, -380]) pier(x, LAND_Z, 60 + r() * 30, true, 1, r() < 0.65);
    for (const z of [LAND_Z + 40, LAND_Z + 92]) pier(94, z, 46, false, -1, false);
    for (const [x, z] of [[540, LAND_Z + 208], [625, LAND_Z + 140], [700, LAND_Z + 68]]) pier(x, z, 56, true, 1, true);
    const m = new Mesh(paint(deck), propMat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    scene.add(bulbs(lights, 0.45, '#ff9a5a', 3));

    // lighthouses on their rocks
    for (const [x, z] of [[760, LAND_Z + 620]]) {
      const parts: Part[] = [[new IcosahedronGeometry(16, 1).scale(1, 0.34, 1).translate(x, -2.6, z), '#5a5048']];
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * 6.283, d = 14 + ((i * 7) % 5);
        parts.push([new IcosahedronGeometry(2 + ((i * 3) % 4) * 0.8, 0).scale(1, 0.75, 1).rotateY(i * 1.7).translate(x + Math.cos(a) * d, -2.2 + ((i * 5) % 3) * 0.4, z + Math.sin(a) * d), i % 2 ? '#6a6058' : '#4e463e']);
      }
      // keeper's house with its lit windows, door in the tower and a railed gallery
      parts.push([box(9, 4.6, 6, x + 7.5, 4.6, z), '#e8dcc4'], [new ConeGeometry(5.2, 3.2, 4).rotateY(Math.PI / 4).scale(1.3, 1, 0.9).translate(x + 7.5, 8.5, z), '#a8503c']);
      for (const du of [-2.6, 0.2, 2.8]) parts.push([box(1.4, 1.6, 0.2, x + 7.5 + du, 4.8, z - 3.05), '#ffd9a0', 0.8]);
      parts.push([box(1.5, 3, 0.4, x, 3.2, z - 3.2), '#3a2a22'], [new TorusGeometry(2.9, 0.09, 5, 20).rotateX(Math.PI / 2).translate(x, 30.9, z), '#20242c']);
      for (let i = 0; i < 12; i++) parts.push([cyl(0.07, 0.07, 1.1, x + Math.cos((i / 12) * 6.283) * 2.9, 30.4, z + Math.sin((i / 12) * 6.283) * 2.9, 4), '#20242c']);
      for (let k = 1; k < 5; k++) parts.push([box(0.8, 1.3, 0.3, x, 4 + k * 4.6 - 0.4, z - (3.4 - k * 0.26 - 0.06)), '#26304a', 0.2]);
      physics.addBox(x + 7.5, 4.6, z, 9, 4.6, 6);
      for (let k = 0; k < 6; k++) parts.push([cyl(3.4 - (k + 1) * 0.26, 3.4 - k * 0.26, 4.6, x, 4 + k * 4.6, z, 16), k % 2 ? '#c8382c' : '#f4ecdc']);
      parts.push([cyl(2.8, 2.8, 0.5, x, 29.6, z, 16), '#20242c'], [cyl(1.5, 1.5, 2.6, x, 31, z, 12), '#ffe8a0', 2.6], [new ConeGeometry(2.3, 2, 16).translate(x, 33.2, z), '#c8382c']);
      const mesh = new Mesh(paint(parts), propMat);
      mesh.castShadow = true;
      scene.add(mesh);
      physics.addCylinder(x, 15, z, 3, 30);
      const beam = new Mesh(new ConeGeometry(9, 190, 16, 1, true).translate(0, -95, 0).rotateZ(Math.PI / 2), new ShaderMaterial({
        transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { uSky: skyUniform },
        vertexShader: 'varying float vX; void main(){ vX = position.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `${GLSL_SKY} varying float vX; void main(){ gl_FragColor = vec4(vec3(1.0, 0.86, 0.55) * 0.16 * exp(-abs(vX) / 80.0) * NIGHT, 1.0); }`,
      }));
      beam.position.set(x, 31, z);
      this.beams.push(beam);
      scene.add(beam);
    }

    // the statue on its island, facing the harbour's mouth
    const { stone, copper, flame } = liberty();
    const rim = new Shape();
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2, rr = 1 + 0.12 * Math.sin(a * 3) + 0.06 * Math.sin(a * 7);
      if (i) rim.lineTo(Math.cos(a) * 78 * rr, Math.sin(a) * 58 * rr); else rim.moveTo(Math.cos(a) * 78 * rr, Math.sin(a) * 58 * rr);
    }
    const island = paint([
      [new ExtrudeGeometry(rim, { depth: 4, bevelEnabled: true, bevelSize: 2, bevelThickness: 1, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, -4, 0), '#8a7a66'],
      [new ExtrudeGeometry(rim, { depth: 0.6, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(0.93, 1, 0.93).translate(0, 0.5, 0), '#4a7a38'],
    ]);
    const figure = (geo: BufferGeometry, cast = true) => {
      const mesh = new Mesh(geo, propMat);
      mesh.position.set(LIBERTY.x, 1, LIBERTY.z);
      mesh.rotation.y = -0.35;
      mesh.scale.setScalar(1.3);
      mesh.castShadow = cast;
      scene.add(mesh);
    };
    figure(stone); figure(copper); figure(flame, false);
    // walks, flower beds, lamps and a landing stage with its flags
    const walks: Part[] = [];
    for (let i = 0; i < 56; i++) {
      const a = (i / 56) * 6.283;
      walks.push([box(6.4, 0.14, 3.2, 0, 0, 0).rotateY(Math.atan2(Math.cos(a) * 46, Math.sin(a) * 62)).translate(LIBERTY.x + Math.cos(a) * 49, 1.06, LIBERTY.z + Math.sin(a) * 37), '#d0bc9c']);
    }
    for (let i = 0; i < 10; i++) walks.push([box(3.4, 0.16, 3.6, LIBERTY.x, 1.07, LIBERTY.z - 36 - i * 3.5), '#d0bc9c']);
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
      walks.push([box(3, 0.5, 2.2, LIBERTY.x + s * 4.2, 1.2, LIBERTY.z - 40 - i * 6), '#6a4a34'], [box(2.6, 0.5, 1.8, LIBERTY.x + s * 4.2, 1.55, LIBERTY.z - 40 - i * 6), i % 2 ? '#d84a6a' : '#e8b020']);
      walks.push([cyl(0.14, 0.18, 4, LIBERTY.x + s * 7, 3, LIBERTY.z - 40 - i * 6, 6), '#20242c'], [box(0.7, 0.7, 0.7, LIBERTY.x + s * 7, 5.2, LIBERTY.z - 40 - i * 6), '#ffe2b0', 2.4]);
    }
    walks.push([box(9, 0.6, 34, LIBERTY.x, 0.1, LIBERTY.z - 82), '#8a6a4a']);
    for (let u = 0; u < 34; u += 8) for (const s of [-4.2, 4.2]) walks.push([cyl(0.45, 0.5, 4.4, LIBERTY.x + s, -1.5, LIBERTY.z - 66 - u, 6), '#3a2a1e']);
    for (const s of [-3.8, 3.8]) walks.push([cyl(0.12, 0.12, 9, LIBERTY.x + s, 4.9, LIBERTY.z - 97, 5), '#c8ccd4'], [box(2.6, 1.6, 0.08, LIBERTY.x + s + 1.3, 8.6, LIBERTY.z - 97), s < 0 ? '#c8303c' : '#2a6a9a']);
    scene.add(new Mesh(paint(walks), propMat));
    physics.addBox(LIBERTY.x, 0.1, LIBERTY.z - 82, 9, 0.6, 34);
    const ground = new Mesh(island, propMat);
    ground.position.set(LIBERTY.x, 0, LIBERTY.z);
    scene.add(ground);
    physics.addBox(LIBERTY.x, -0.5, LIBERTY.z, 120, 3, 86);
    physics.addCylinder(LIBERTY.x, 6, LIBERTY.z, 31, 12);
    physics.addBox(LIBERTY.x, 36, LIBERTY.z, 21, 50, 21);
    // the figure, turned as she stands: robe, head, the raised arm and torch
    const part = (dx: number, y: number, dz: number, w: number, h: number) => {
      const c = Math.cos(-0.35), s = Math.sin(-0.35);
      physics.addBox(LIBERTY.x + (dx * c + dz * s) * 1.3, 1 + y * 1.3, LIBERTY.z + (dz * c - dx * s) * 1.3, w * 1.3, h * 1.3, w * 1.3);
    };
    part(0, 55, 0, 8, 18);
    part(0, 68, 0, 5, 9);
    part(0, 76, 0.2, 4, 6);
    part(-3.8, 77, 0.4, 2.6, 16);
    part(-4.9, 90, 0.9, 3.4, 8);
    const green: Placed[] = [], flood: Vector3[] = [];
    for (let i = 0; i < 46; i++) {
      const a = r() * 6.28, d = 0.62 + r() * 0.26;
      green.push({ x: LIBERTY.x + Math.cos(a) * 78 * d, y: 1, z: LIBERTY.z + Math.sin(a) * 56 * d, rot: r() * 6, s: 0.8 + r() * 0.6, color: ['#2c6a3c', '#4f7a34', '#2a5c4c'][(r() * 3) | 0] });
    }
    instances(scene, tree, propMat, green);
    for (let i = 0; i < 16; i++) flood.push(new Vector3(LIBERTY.x + Math.cos((i / 16) * 6.28) * 47, 2.4, LIBERTY.z + Math.sin((i / 16) * 6.28) * 47));
    scene.add(bulbs(flood, 0.7, '#cfe8ff', 4));

    // ferries, barges, tugs and sails at work
    const barge = paint([[box(12, 2.2, 34, 0, 0.4, 0), '#7a3428'], ...[-10, -2, 6].flatMap((z) => [-3, 3].map((x) => [box(5.6, 2.8, 7, x, 2.9, z), x > 0 ? '#2a6a9a' : '#d8a030'] as Part)), [box(6, 4, 5, 0, 3.4, 14), '#e8e0cc'], [box(6.1, 1, 5.1, 0, 4.2, 14), '#ffd9a0', 1]]);
    const tug = paint([[box(5, 1.8, 12, 0, 0.3, 0), '#2a2a34'], [box(3.8, 2.4, 5, 0, 2.3, -1), '#c8382c'], [box(3.9, 0.8, 5.1, 0, 2.8, -1), '#ffd9a0', 1], [box(2.6, 1.6, 2.8, 0, 4.3, -1), '#f4ecdc'], [cyl(0.5, 0.6, 2.4, 0, 5.4, -3, 10), '#14141a']]);
    const sail = paint([[box(2.2, 0.9, 7.5, 0, 0.1, 0), '#f4ecdc'], [cyl(0.09, 0.11, 9, 0, 4.8, 0.3, 5), '#4a3a2a'],
      [new ConeGeometry(2.3, 7.6, 3).scale(0.05, 1, 1).translate(0, 5.3, -1.1), '#fff6e4'], [new ConeGeometry(1.6, 6, 3).scale(0.05, 1, 1).translate(0, 4.4, 2), '#e86a3c']]);
    const foam = foamMaterial();
    const fleet = (geo: BufferGeometry, beam: number, long: number, list: [number, number, number, number, number][]) => {
      const mesh = new InstancedMesh(geo, propMat, list.length);
      const wake = new InstancedMesh(wakeGeometry(beam, long), foam, list.length);
      mesh.frustumCulled = wake.frustumCulled = false;
      mesh.userData.moving = wake.userData.moving = true;
      wake.renderOrder = 2;
      list.forEach(([cx, cz, rx, rz, speed], index) => this.boats.push({ mesh, wake, stern: long * 0.4, index, cx, cz, rx, rz, speed, phase: index * 2.4 + rx }));
      scene.add(mesh, wake);
    };
    // a yellow water taxi with a chequered band, and a white excursion boat with its top deck full
    const taxi = paint([
      [box(3.6, 1.3, 9, 0, 0.2, -0.5), '#f4b818'], [new ConeGeometry(1.8, 3.2, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2).scale(1, 0.52, 1).translate(0, 0.2, 5.6), '#f4b818'],
      [box(3.7, 0.3, 9.1, 0, 0.9, -0.5), '#1a1a22'], ...[-4, -2.4, -0.8, 0.8, 2.4].map((z): Part => [box(3.72, 0.3, 0.8, 0, 0.9, z), '#f4f0e4']),
      [box(3, 1.5, 4.6, 0, 1.8, -1), '#f4b818'], [box(3.05, 0.7, 4.65, 0, 2, -1), '#1c2c48', 0.2], [box(3.2, 0.14, 4.9, 0, 2.62, -1), '#f4f0e4'], [box(0.3, 0.3, 0.3, 0, 2.9, 0.4), '#ff5a3a', 3],
    ]);
    const tour: Part[] = [
      [box(8, 2, 28, 0, 0.4, -2), '#1c4a8a'], [new ConeGeometry(4, 8, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2).scale(1, 0.36, 1).translate(0, 0.4, 15.8), '#1c4a8a'],
      [box(8.2, 0.4, 28.2, 0, 1.5, -2), '#f4f0e4'], [box(7, 2.4, 20, 0, 2.9, -3), '#f4f0e4'], [box(7.05, 1.1, 19, 0, 3.1, -3), '#20345a', 0.25], [box(7.4, 0.2, 22, 0, 4.2, -3), '#c8382c'],
      [box(3.6, 1.8, 4, 0, 5.2, 4.5), '#f4f0e4'], [box(3.65, 0.8, 4.05, 0, 5.5, 4.5), '#20345a', 0.25], [cyl(0.7, 0.8, 2.2, 0, 5.4, -10, 8), '#c8382c'],
    ];
    const coats = ['#c8303c', '#2a6a9a', '#e8a020', '#3a7a48', '#7a3a7a', '#e8e4da'];
    for (let i = 0; i < 26; i++) {
      const x = (i % 4) * 1.6 - 2.4 + ((i * 7) % 3) * 0.12, z = -11 + Math.floor(i / 4) * 2;
      tour.push([box(0.5, 0.8, 0.35, x, 4.7, z), coats[(i * 5) % coats.length]], [box(0.3, 0.3, 0.3, x, 5.26, z), '#c89070']);
    }
    fleet(ferryGeometry(), 13, 90, [[180, LAND_Z + 640, 340, 230, 9], [180, LAND_Z + 640, 340, 230, -9], [-420, LAND_Z + 420, 250, 200, 7]]);
    fleet(barge, 12, 60, [[500, LAND_Z + 720, 700, 100, 3]]);
    fleet(tug, 5, 40, [[-520, LAND_Z + 310, 260, 110, 6], [900, LAND_Z + 420, 200, 160, -6]]);
    fleet(sail, 2.4, 22, [[-700, LAND_Z + 640, 260, 130, 3], [-500, LAND_Z + 720, 200, 140, -2.6], [900, LAND_Z + 560, 240, 140, 2.4], [-200, LAND_Z + 790, 300, 70, 2.8], [1300, LAND_Z + 420, 180, 140, -3]]);
    // traffic up and down the river, inside the bridge piers and clear of the landing stages
    fleet(taxi, 3.6, 34, [[0, -620, 24, 330, 9], [0, 120, 27, 300, -10], [0, 640, 22, 340, 8], [0, -200, 17, 420, -8]]);
    fleet(paint(tour), 8, 56, [[0, -260, 29, 380, 5], [0, 520, 19, 430, -5]]);
    fleet(tug, 5, 36, [[0, 300, 12, 520, 6], [0, -720, 26, 230, -6]]);
    fleet(barge, 11, 46, [[0, -40, 6, 760, 3]]);
    // more sails and taxis working the harbour
    fleet(taxi, 3.6, 34, [[-240, LAND_Z + 300, 150, 90, 9], [420, LAND_Z + 330, 180, 110, -9]]);
    fleet(sail, 2.4, 22, [[260, LAND_Z + 480, 110, 90, 2.6], [-640, LAND_Z + 300, 170, 80, -2.4], [620, LAND_Z + 690, 220, 120, 2.8]]);
  }

  /**
   * Freighters at anchor about the harbour, their derrick masts standing tall:
   * stepping stones for a line or a landing on the way across the open water.
   */
  private anchored() {
    const { scene, propMat, physics } = this.ctx;
    const container = containerShip(9), oil = tanker();
    const mast = (h: number): BufferGeometry => paint([
      [cyl(0.7, 1.1, h, 0, h / 2 + 6, 0, 8), '#c8a030'], [box(16, 0.7, 0.7, 0, h + 3, 0), '#c8a030'], [box(10, 0.5, 0.5, 0, h * 0.66 + 6, 0), '#c8a030'],
      [box(2.6, 1.6, 2.6, 0, h + 6.6, 0), '#e8e4da'], [box(0.7, 0.7, 0.7, 0, h + 8, 0), '#ff5a3a', 3],
    ]);
    // [x, z, heading (0 = bow to +z), kind]
    const at: [number, number, number, 'container' | 'tanker'][] = [
      [-1280, 1430, 1.571, 'tanker'], [-830, 1560, 0, 'container'], [-420, 1390, 1.571, 'tanker'], [330, 1490, 0, 'tanker'],
      [640, 1900, 1.571, 'container'], [1080, 1520, 0, 'container'], [1400, 1780, 1.571, 'tanker'], [-960, 1900, 1.571, 'container'],
    ];
    const poles = new InstancedMesh(mast(52), propMat, at.length * 2);
    const m = new Matrix4(), up = new Vector3(0, 1, 0), turn = new Quaternion(), one = new Vector3(1, 1, 1);
    const lamps: Vector3[] = [];
    let n = 0;
    for (const [x, z, rot, kind] of at) {
      const ship = new Mesh(kind === 'tanker' ? oil : container, propMat);
      ship.position.set(x, -2.6, z);
      ship.rotation.y = rot;
      scene.add(ship);
      const fx = Math.sin(rot), fz = Math.cos(rot), across = Math.abs(fx) > 0.5;
      for (const [along, y, h, l, w] of SHIP_SOLIDS[kind]) physics.addBox(x + fx * along, y + h / 2 - 2.6, z + fz * along, across ? l : w, h, across ? w : l);
      for (const along of [-38, 40]) {
        const px = x + fx * along, pz = z + fz * along;
        poles.setMatrixAt(n++, m.compose(new Vector3(px, -2.6, pz), turn.setFromAxisAngle(up, rot), one));
        physics.addBox(px, 29, pz, 2.2, 56, 2.2);
        physics.addBox(px, -2.6 + 55, pz, across ? 1 : 16, 0.8, across ? 16 : 1);
      }
      lamps.push(new Vector3(x + fx * 86, 9, z + fz * 86), new Vector3(x - fx * 86, 9, z - fz * 86));
    }
    poles.computeBoundingSphere();
    scene.add(poles, bulbs(lamps, 0.8, '#ffe6bc', 3));
  }

  /** the shore across the harbour, the rail yard and works out west, and the hills beyond it all */
  private farShores() {
    const { scene, propMat, buildings, tree } = this.ctx;
    const town = landMaterial('town'), quay: Part[] = [], lights: Vector3[] = [];
    const DEEP = 1300, X = OUT_X + 600, S0 = FAR_S, S1 = FAR_S + DEEP;
    // a strait is left open in the middle, where the long bridge stands
    const STRAIT = 430;
    for (const s of [-1, 1]) {
      const w = X - STRAIT, x = s * (STRAIT + w / 2);
      const plate = new Mesh(new PlaneGeometry(w, DEEP).rotateX(-Math.PI / 2), town);
      plate.position.set(x, -0.9, (S0 + S1) / 2);
      scene.add(plate);
      quay.push([box(w, 3.4, 3, x, -2.65, S0), '#6a5e54'], [box(w, 0.3, 4, x, -1.05, S0), '#9a8e7c'], [box(3, 3.4, DEEP, s * STRAIT, -2.65, (S0 + S1) / 2), '#6a5e54']);
    }
    scene.add(new Mesh(paint(quay), propMat));
    for (let x = -X; x <= X; x += 34) if (Math.abs(x) > STRAIT) lights.push(new Vector3(x, 3, S0 + 4));
    for (let z = S0 + 40; z < S1; z += 46) lights.push(new Vector3(-STRAIT, 2, z), new Vector3(STRAIT, 2, z));
    scene.add(bulbs(lights, 0.75, '#ffc478', 2.8));

    const r = rng(47), tints = ['#b0685a', '#c89a6a', '#8a8aa0', '#d8c4a0', '#7a96a8', '#a87860', '#9a7a8a', '#c8b090'];
    const styles = [1, 2, 3, 4, 6, 7, 13, 15, 0, 14];
    const clusters: [number, number, number, number][] = [[-640, S0 + 440, 320, 150], [660, S0 + 380, 320, 170], [1100, S0 + 220, 320, 140], [-2100, S0 + 300, 300, 80]];
    const chunks = new Map<string, Box[]>(), green: Placed[] = [];
    for (let x = -X; x <= X; x += 41) for (let z = S0; z <= S0 + 760; z += 41) {
      const gx = x + (r() - 0.5) * 12, gz = z + (r() - 0.5) * 12, inland = gz - S0;
      // open water in the strait, and room for the landmarks and the port
      if (inland < 26 || Math.abs(gx) < STRAIT + 14) continue;
      if (inland < 330 && ((gx > -790 && gx < -450) || (gx > 450 && gx < 750))) continue;
      if (inland < 150 && gx > 830 && gx < 1350) continue;
      let lift = 0;
      for (const [cx, cz, spread, h] of clusters) lift = Math.max(lift, h * Math.max(0, 1 - Math.hypot(gx - cx, gz - cz) / spread));
      const thin = Math.min(1, Math.max(0, (inland - 180) / 560));
      if (r() < thin * 0.9) { if (r() < 0.6) green.push({ x: gx, y: -1, z: gz, rot: r() * 6, s: 1.4 + r() * 1.6, color: ['#2c5a3c', '#3f6a34', '#2a4c44'][(r() * 3) | 0] }); continue; }
      const tall = r() * r(), h = 9 + tall * 46 * (1 - thin) + lift * (0.35 + 0.65 * r());
      const w = 17 + r() * 17, d = 17 + r() * 17, color = tints[(r() * tints.length) | 0];
      const style = h > 80 ? [0, 9, 14, 12, 4][(r() * 5) | 0] : styles[(r() * styles.length) | 0];
      const key = `${Math.floor(gx / 800)}`;
      const list = chunks.get(key) ?? chunks.set(key, []).get(key)!;
      list.push({ x: gx, z: gz, y0: -1.2, w, h, d, style, color, seed: r() });
      if (h > 55) list.push({ x: gx, z: gz, y0: h - 1.3, w: w * 0.66, h: h * (0.14 + r() * 0.2), d: d * 0.66, style, color, seed: r(), flood: r() < 0.07 });
    }
    for (const list of chunks.values()) { const mesh = buildings(list); mesh.castShadow = mesh.receiveShadow = false; }

    // wooded hills closing the view behind the towns, far out on every side
    const hill = new IcosahedronGeometry(1, 3);
    const at = hill.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      const hx = at.getX(i), hy = at.getY(i), hz = at.getZ(i);
      const k = 1 + 0.16 * Math.sin(hx * 7 + hz * 5) * Math.sin(hy * 9 + hx * 4) + 0.08 * Math.sin(hx * 19) * Math.sin(hz * 23);
      at.setXYZ(i, hx * k, Math.max(-0.05, hy) * k, hz * k);
    }
    hill.computeVertexNormals();
    const hills: Placed[] = [];
    const ridge = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      for (let u = 0; u <= len; u += 180) {
        const hx = x0 + ((x1 - x0) * u) / len + (r() - 0.5) * 160, hz = z0 + ((z1 - z0) * u) / len + (r() - 0.5) * 160, s = 150 + r() * 160;
        hills.push({ x: hx, y: -1.5, z: hz, rot: r() * 6, s, sy: 40 + r() * 90, color: ['#2f5a44', '#3a6a40', '#2a4c4c', '#4a6a3c'][(r() * 4) | 0] });
        for (let k = 0; k < 6; k++) green.push({ x: hx + (r() - 0.5) * s * 1.7, y: -1, z: hz + (r() - 0.5) * s * 1.7, rot: r() * 6, s: 2.4 + r() * 2, color: '#2c5a3c' });
      }
    };
    ridge(-X - 150, OUT_N - 250, -X - 150, S1);
    ridge(X + 150, OUT_N - 250, X + 150, S1);
    ridge(-X, OUT_N - 330, -900, OUT_N - 330);
    ridge(900, OUT_N - 330, X, OUT_N - 330);
    ridge(-X, S0 + 880, -STRAIT - 260, S0 + 880);
    ridge(STRAIT + 260, S0 + 880, X, S0 + 880);
    instances(scene, hill, new MeshToonMaterial({ gradientMap: worldGradient() }), hills);
    instances(scene, tree, propMat, green);

    // the rail yard out past the western boundary: tracks, rows of wagons and two gantries
    const yard: Part[] = [];
    for (let k = 0; k < 9; k++) {
      const rx = -HALF_X - 66 - k * 19;
      for (const dx of [-0.75, 0.75]) yard.push([box(0.14, 0.18, 680, rx + dx, 0.09, 760), '#8a8690']);
      let z = 450 + r() * 60;
      while (z < 1060) {
        if (r() < 0.7) yard.push([box(3, 2.8 + r(), 13, rx, 1.9, z), ['#8a3428', '#2a4a6a', '#5a5a3a', '#6a4a30'][(r() * 4) | 0]], [box(2.4, 0.5, 11, rx, 0.35, z), '#14141a']);
        z += 14.5;
      }
    }
    for (const z of [600, 900]) {
      yard.push([box(190, 0.8, 1.2, -HALF_X - 145, 11, z), '#3a3e48']);
      for (let k = 0; k <= 4; k++) yard.push([box(0.8, 12, 0.8, -HALF_X - 50 - k * 47, 5.6, z), '#3a3e48'], [box(0.5, 0.5, 0.5, -HALF_X - 50 - k * 47, 11.8, z), '#ff5a3a', 3]);
    }
    scene.add(new Mesh(paint(yard), propMat));

    // tanks and chimneys of the works across the harbour
    const works: Part[] = [];
    for (let i = 0; i < 18; i++) {
      const tx = -1800 + r() * 500, z = S0 + 40 + r() * 140;
      works.push([cyl(12, 12, 12 + r() * 8, tx, 6, z, 20), ['#d8d0c0', '#a89c90', '#8aa0a8'][(r() * 3) | 0]], [new SphereGeometry(12, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.3, 1).translate(tx, 12, z), '#c8c0b0']);
    }
    for (const [cx, z] of [[-1250, S0 + 60], [-1180, S0 + 60], [1900, S0 + 90]]) {
      works.push([cyl(3, 4.6, 96, cx, 47, z, 14), '#b07460'], [cyl(3.25, 3.25, 5, cx, 92, z, 14), '#e8e0d0'], [box(0.8, 0.8, 0.8, cx, 96, z), '#ff4a3a', 3]);
    }
    scene.add(new Mesh(paint(works), propMat));
  }

  /** the highway round each island, busy both ways */
  private traffic() {
    const { scene, propMat } = this.ctx;
    const geo = paint([...sedanBody(), ...wheels(1.4, -1.4)]);
    const r = rng(5);
    const road = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      for (const side of [1, -1]) for (let u = 0; u < len; u += 26 + r() * 40) {
        const off = side * (2.6 + (r() < 0.5 ? 0 : 3.5));
        this.lanes.push({ x: (side > 0 ? x0 : x1) - dz * off, z: (side > 0 ? z0 : z1) + dx * off, dx: dx * side, dz: dz * side, len, t: u, v: 13 + r() * 9 });
      }
    };
    road(-OUT_X, HALF_Z + 20, -(BANK_IN + 16), HALF_Z + 20);
    road(OUT_X, HALF_Z + 20, 730, HALF_Z + 20);
    this.cars = new InstancedMesh(geo, propMat, this.lanes.length);
    const paints = ['#c89410', '#c89410', '#8a1c28', '#1c3a7a', '#c4c4cc', '#14584a', '#181820', '#e8e4dc'].map((c) => new Color(c));
    this.lanes.forEach((_, i) => this.cars.setColorAt(i, paints[(r() * paints.length) | 0]));
    this.cars.frustumCulled = false;
    this.cars.userData.moving = true;
    scene.add(this.cars);
  }

  /** boats and cars under way can be hooked, and carry the line with them */
  hook(grapple: Grapple) {
    this.lanes.forEach((_, i) => grapple.instance(this.cars, i));
    for (const b of this.boats) grapple.instance(b.mesh, b.index);
    this.horizon.hook(grapple);
  }

  update(dt: number, focus?: Vector3) {
    this.t += dt;
    for (let i = 0; i < this.lanes.length; i++) {
      const c = this.lanes[i];
      c.t = (c.t + c.v * dt) % c.len;
      Q.setFromAxisAngle(UP, Math.atan2(c.dx, c.dz));
      this.cars.setMatrixAt(i, M.compose(P.set(c.x + c.dx * c.t, 0, c.z + c.dz * c.t), Q, ONE));
    }
    this.cars.instanceMatrix.needsUpdate = true;
    for (const b of this.boats) {
      const a = b.phase + (this.t * b.speed) / Math.max(b.rx, b.rz);
      const dir = Math.sign(b.speed);
      const yaw = Math.atan2(-Math.sin(a) * b.rx * dir, Math.cos(a) * b.rz * dir);
      Q.setFromAxisAngle(UP, yaw);
      const x = b.cx + Math.cos(a) * b.rx, z = b.cz + Math.sin(a) * b.rz;
      b.mesh.setMatrixAt(b.index, M.compose(P.set(x, -2.5 + Math.sin(this.t * 1.1 + b.index) * 0.12, z), Q, ONE));
      b.wake.setMatrixAt(b.index, M.compose(P.set(x - Math.sin(yaw) * b.stern, -2.52, z - Math.cos(yaw) * b.stern), Q, ONE));
      b.mesh.instanceMatrix.needsUpdate = b.wake.instanceMatrix.needsUpdate = true;
    }
    this.beams.forEach((beam, i) => { beam.rotation.y = this.t * 0.55 + i * 2.1; });
    this.horizon.update(dt, focus);
  }
}
