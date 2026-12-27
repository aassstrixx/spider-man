// What closes the views over the water, all of our own design: a long suspension
// bridge across the strait at the harbour's mouth, wooded islands, a lighthouse,
// landmarks on the far shore, a port with its cranes, big ships with wakes, a
// helicopter and a plane, and a spire at the head of the river. What stands over
// the water inside the boundary is solid: the bridges, islands, lighthouse, spire,
// cranes and ships can all take a line or be stood on.
import {
  BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, IcosahedronGeometry,
  InstancedMesh, Matrix4, Mesh, Quaternion, ShaderMaterial, Shape, SphereGeometry, TorusGeometry, TubeGeometry,
  Vector3, type Material, type Scene,
} from 'three';
import { rng } from '../core/math';
import type { Grapple } from '../traversal/Grapple';
import { bulbs } from './scenery';
import { GLSL_SKY, skyUniform } from './sky';
import { box, cyl, paint, type Part } from './vehicles';
import { LAND_Z, HARBOUR, OUT_N, type Box } from './layout';
import type { Physics, RAPIER } from '../physics/Physics';

export interface HorizonContext {
  scene: Scene;
  propMat: Material;
  tree: BufferGeometry;
  buildings: (boxes: Box[]) => InstancedMesh;
  physics: Physics;
  /** a flat piece of built-up ground */
  ground: (w: number, d: number, x: number, z: number) => void;
}

/** the far shore of the harbour */
const FAR_S = LAND_Z + HARBOUR;

const GREENS = ['#2c6a3c', '#4f7a34', '#2a5c4c'].map((c) => new Color(c));
const M = new Matrix4(), Q = new Quaternion(), UP = new Vector3(0, 1, 0), P = new Vector3(), S = new Vector3(1, 1, 1);

interface Ship { mesh: InstancedMesh; wake: InstancedMesh; index: number; z: number; x0: number; x1: number; v: number; at: number; solids: { c: InstanceType<typeof RAPIER.Collider>; along: number; y: number }[] }

/** hull and deckhouse of each kind of ship, for standing on and hooking to: [along, height, length, width] from the keel line */
export const SHIP_SOLIDS: Record<'container' | 'liner' | 'tanker', [number, number, number, number, number][]> = {
  container: [[0, -1.5, 10.5, 170, 26.5], [0, 9, 9, 100, 24], [-68, 9, 20, 11, 22], [-74, 29, 9, 6, 6]],
  liner: [[0, -1.5, 13, 188, 28.4], [0, 11.5, 15.2, 130, 24], [-48, 26.7, 14, 9, 9], [-20, 26.7, 14, 9, 9]],
  tanker: [[0, -1.5, 9, 160, 30.6], [-62, 7.5, 17, 12, 24], [-22, 7.5, 9, 18, 18], [6, 7.5, 9, 18, 18], [34, 7.5, 9, 18, 18]],
};

/** broken white water, thinning out astern */
export function foamMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uSky: skyUniform },
    vertexShader: 'attribute float aAlpha; varying float vA; varying vec3 vW; void main(){ vA = aAlpha; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `${GLSL_SKY} varying float vA; varying vec3 vW;
      void main(){
        float fleck = 0.6 + 0.4 * step(0.35, fract(sin(dot(floor(vW.xz * 0.35), vec2(12.9898, 78.233))) * 43758.5453));
        gl_FragColor = vec4(mix(vec3(0.93, 0.96, 1.0), vec3(0.34, 0.4, 0.62), NIGHT), vA * fleck * 0.75);
        #include <colorspace_fragment>
      }`,
  });
}

/** a flat spreading trail astern (the ship points to +z), fading out */
export function wakeGeometry(beam: number, length: number): BufferGeometry {
  const pos: number[] = [], alpha: number[] = [];
  const tri = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => {
    for (const [x, z, k] of [a, b, c]) { pos.push(x, 0, z); alpha.push(k); }
  };
  const quad = (a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) => { tri(a, b, c); tri(a, c, d); };
  // churned water down the middle, and the two arms of the bow wave
  quad([-beam * 0.35, 0, 0.9], [beam * 0.35, 0, 0.9], [beam * 0.9, -length * 0.7, 0], [-beam * 0.9, -length * 0.7, 0]);
  for (const s of [-1, 1]) quad([s * beam * 0.5, length * 0.3, 0.8], [s * beam * 0.65, length * 0.3, 0.8], [s * beam * 3.2, -length, 0], [s * beam * 2.6, -length, 0]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aAlpha', new Float32BufferAttribute(alpha, 1));
  return g;
}

function hullShape(beam: number, length: number): Shape {
  const b = beam / 2, l = length / 2, s = new Shape();
  // drawn flat, then laid down so that the square stern is at -z and the sharp bow at +z
  s.moveTo(-b * 0.85, l);
  s.lineTo(b * 0.85, l);
  s.lineTo(b, l * 0.7);
  s.lineTo(b, -l * 0.55);
  s.quadraticCurveTo(b * 0.8, -l * 0.9, 0, -l);
  s.quadraticCurveTo(-b * 0.8, -l * 0.9, -b, -l * 0.55);
  s.lineTo(-b, l * 0.7);
  s.closePath();
  return s;
}
/** a slab of hull from height y to y + depth */
function slab(beam: number, length: number, depth: number, y: number): BufferGeometry {
  return new ExtrudeGeometry(hullShape(beam, length), { depth, bevelEnabled: false, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, y, 0);
}

export function containerShip(seed: number): BufferGeometry {
  const r = rng(seed), parts: Part[] = [
    [slab(26, 170, 3, -1.5), '#8a2c24'], [slab(26.4, 171, 7, 1.5), '#1e2a44'], [slab(27, 172, 0.7, 8.5), '#d8d0c0'],
  ];
  const tints = ['#b8432c', '#2a6a9a', '#d8a030', '#3f7a50', '#8a8a94', '#c86a2c', '#e8e4da'];
  for (let z = -46; z <= 52; z += 13) for (let x = -9; x <= 9; x += 6) {
    const n = 1 + ((r() * 4) | 0);
    for (let k = 0; k < n; k++) parts.push([box(5.6, 3, 12, x, 10.7 + k * 3.1, z), tints[(r() * tints.length) | 0]]);
  }
  // the house aft with its bridge, funnel and lights
  parts.push([box(22, 16, 11, 0, 17, -68), '#eee8dc'], [box(27, 3, 7, 0, 27, -67), '#eee8dc'], [box(27.2, 1.4, 7.2, 0, 27.4, -67), '#ffe2a8', 1.2], [cyl(2.6, 3, 9, 0, 33, -74, 12), '#c8382c'], [cyl(0.35, 0.35, 12, 0, 34, 76, 6), '#3a3e48']);
  for (let y = 12; y < 24; y += 4) parts.push([box(22.2, 1, 11.2, 0, y, -68), '#ffd9a0', 0.9]);
  return paint(parts);
}

function liner(): BufferGeometry {
  const parts: Part[] = [[slab(28, 190, 3, -1.5), '#2a3a5a'], [slab(28.4, 191, 10, 1.5), '#f4f0e6']];
  let y = 11.5;
  for (const [b, l] of [[27, 176], [26, 160], [24, 140], [21, 108]]) {
    parts.push([slab(b - 1, l - 2, 2.2, y), '#ffdca0', 1], [slab(b, l, 1.6, y + 2.2), '#f4f0e6']);
    y += 3.8;
  }
  for (let z = -80; z <= 80; z += 5) for (const s of [-1, 1]) parts.push([box(0.3, 1.5, 1.8, s * 14.3, 6.5, z), '#ffd9a0', 1.3]);
  for (const z of [-48, -20]) parts.push([cyl(3.6, 4.6, 14, 0, y + 6, z, 16), '#d8503c'], [cyl(3.65, 3.65, 2, 0, y + 12, z, 16), '#14141c']);
  parts.push([box(22, 3, 10, 0, y + 1, 44), '#f4f0e6'], [box(22.2, 1.2, 10.2, 0, y + 1.3, 44), '#2a3a5a', 0.3]);
  return paint(parts);
}

export function tanker(): BufferGeometry {
  const parts: Part[] = [[slab(30, 160, 3.5, -1.5), '#7a2a22'], [slab(30.4, 161, 5, 2), '#2c2c34'], [slab(30.8, 162, 0.5, 7), '#8a5a48']];
  for (let z = -30; z <= 54; z += 28) parts.push([new SphereGeometry(10, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 7.4, z), '#d8d4c8']);
  parts.push([box(1.2, 1.2, 120, 0, 18.6, 12), '#c8a030'], [box(24, 14, 12, 0, 14.5, -62), '#e8e2d4'], [box(28, 3, 7, 0, 23, -61), '#e8e2d4'], [box(28.2, 1.2, 7.2, 0, 23.4, -61), '#ffe2a8', 1.2], [cyl(2.8, 3.2, 8, 0, 28, -69, 12), '#2a6a5a']);
  for (let y = 10; y < 20; y += 4) parts.push([box(24.2, 1, 12.2, 0, y, -62), '#ffd9a0', 0.9]);
  return paint(parts);
}

export class Horizon {
  private ships: Ship[] = [];
  private helis: { group: Group; rotor: Mesh; tail: Mesh; lamp: Mesh; cx: number; cz: number; r: number; y: number; w: number; a: number }[] = [];
  private plane!: Group;
  private planeLamp!: Mesh;
  private t = 0;
  private frame = 0;

  constructor(private ctx: HorizonContext) {
    this.straitBridge(FAR_S + 260);
    this.islands();
    this.landmarks();
    this.port(880, FAR_S + 8);
    this.northHead();
    this.shipping();
    this.aircraft();
  }

  private add(parts: Part[]) {
    const mesh = new Mesh(paint(parts), this.ctx.propMat);
    this.ctx.scene.add(mesh);
    return mesh;
  }

  /** the long bridge over the harbour's mouth: two arched towers and two great cables */
  private straitBridge(z: number) {
    const { scene } = this.ctx;
    const parts: Part[] = [], lamps: Vector3[] = [], beacons: Vector3[] = [];
    const HALF = 225, ANCHOR = 455, DECK = 62, TOP = 235, C = '#56698e', D = '#3c4a6c';
    for (const x of [-HALF, HALF]) {
      for (const s of [-1, 1]) {
        // legs that lean in a little as they rise, in three stages
        for (const [y0, y1, w, off] of [[0, DECK, 17, 24], [DECK, 150, 13, 22], [150, TOP, 10, 20]]) parts.push([box(w, y1 - y0, w * 0.8, x, (y0 + y1) / 2 - 1, z + s * off), C]);
        parts.push([box(30, 9, 22, x, 2, z + s * 24), '#a89c8c']);
      }
      for (const [y, h] of [[DECK - 8, 7], [112, 6], [178, 6]]) parts.push([box(9, h, 46, x, y, z), D]);
      parts.push([new TorusGeometry(20, 4.2, 6, 24, Math.PI).rotateY(Math.PI / 2).translate(x, TOP - 24, z), C], [box(13, 7, 48, x, TOP + 1, z), D]);
      beacons.push(new Vector3(x, TOP + 8, z - 20), new Vector3(x, TOP + 8, z + 20));
    }
    // deck with its truss, and the approaches running inland on piers
    parts.push([box(ANCHOR * 2, 3, 40, 0, DECK, z), D], [box(ANCHOR * 2, 1, 42, 0, DECK + 2, z), '#3a3e4c'], [box(ANCHOR * 2, 1.4, 36, 0, DECK - 9, z), D]);
    for (let x = -ANCHOR; x < ANCHOR; x += 15) for (const s of [-1, 1]) parts.push([box(17.5, 1.1, 0.8).rotateZ((Math.round(x / 15) % 2 ? 1 : -1) * 0.58).translate(x + 7.5, DECK - 4.5, z + s * 18), C]);
    for (const s of [-1, 1]) {
      parts.push([box(46, DECK + 6, 56, s * ANCHOR, (DECK + 6) / 2 - 2, z), '#a89c8c'], [box(50, 4, 60, s * ANCHOR, DECK + 6, z), '#8a7e70']);
      for (let k = 0; k < 12; k++) {
        const x = s * (ANCHOR + 40 + k * 46), y = Math.max(6, DECK - k * 5);
        parts.push([box(48, 3, 30, x, y, z), D], [box(7, y, 20, x, y / 2 - 2, z), '#a89c8c']);
      }
    }
    for (const off of [-18, 18]) {
      const pts: Vector3[] = [];
      const at = (x: number) => {
        const a = Math.abs(x);
        if (a <= HALF) return DECK + 9 + (TOP - DECK - 9) * (x / HALF) ** 2;
        const u = (a - HALF) / (ANCHOR - HALF);
        return TOP + (DECK + 7 - TOP) * u - 30 * u * (1 - u);
      };
      for (let x = -ANCHOR; x <= ANCHOR; x += ANCHOR / 26) pts.push(new Vector3(x, at(x), z + off));
      parts.push([new TubeGeometry(new CatmullRomCurve3(pts), 110, 1.7, 5), '#46526c']);
      for (let x = -ANCHOR + 24; x < ANCHOR; x += 19) {
        const y = at(x);
        if (y > DECK + 8 && Math.abs(Math.abs(x) - HALF) > 9) parts.push([box(0.6, y - DECK, 0.6, x, (y + DECK) / 2, z + off), '#6a7894']);
      }
      for (let x = -ANCHOR; x <= ANCHOR; x += 13) lamps.push(new Vector3(x, at(x) + 1.6, z + off));
    }
    for (let x = -ANCHOR; x <= ANCHOR; x += 21) lamps.push(new Vector3(x, DECK + 4.5, z - 21));
    this.add(parts);
    const solid = this.ctx.physics;
    for (const x of [-HALF, HALF]) {
      for (const s of [-1, 1]) {
        for (const [y0, y1, w, off] of [[0, DECK, 17, 24], [DECK, 150, 13, 22], [150, TOP, 10, 20]]) solid.addBox(x, (y0 + y1) / 2 - 1, z + s * off, w, y1 - y0, w * 0.8);
        solid.addBox(x, 2, z + s * 24, 30, 9, 22);
      }
      for (const [y, h] of [[DECK - 8, 7], [112, 6], [178, 6], [TOP + 1, 7]]) solid.addBox(x, y, z, 9, h, 46);
    }
    solid.addBox(0, DECK, z, ANCHOR * 2, 4.5, 40);
    solid.addBox(0, DECK - 9, z, ANCHOR * 2, 1.4, 36);
    for (const s of [-1, 1]) solid.addBox(s * ANCHOR, (DECK + 6) / 2, z, 46, DECK + 10, 56);
    scene.add(bulbs(lamps, 1.25, '#ffe6bc', 2.6));
    scene.add(bulbs(beacons, 3, '#ff4636', 3));
  }

  /** an island of rock and grass with its woods */
  private island(x: number, z: number, rx: number, rz: number, woods: Part[], trees: { x: number; z: number; s: number }[], clear = 0, seed = 1) {
    const r = rng(seed), rim = new Shape();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, k = 1 + 0.16 * Math.sin(a * 3 + seed) + 0.09 * Math.sin(a * 7 + seed * 2);
      if (i) rim.lineTo(Math.cos(a) * rx * k, Math.sin(a) * rz * k); else rim.moveTo(Math.cos(a) * rx * k, Math.sin(a) * rz * k);
    }
    woods.push([new ExtrudeGeometry(rim, { depth: 3.6, bevelEnabled: true, bevelSize: 3, bevelThickness: 1.5, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(x, -4, z), '#8a7a68'],
      [new ExtrudeGeometry(rim, { depth: 0.8, bevelEnabled: false }).scale(0.88, 0.88, 1).rotateX(-Math.PI / 2).translate(x, 0.55, z), '#4c8a3a']);
    this.ctx.physics.addBox(x, -1.4, z, rx * 1.6, 5.2, rz * 1.2);
    this.ctx.physics.addBox(x, -1.4, z, rx * 1.1, 5.2, rz * 1.7);
    // boulders broken all round the shore
    const stones = ['#5a5048', '#6a6058', '#7a7064'];
    for (let i = 0, n = Math.round((rx + rz) / 3.4); i < n; i++) {
      const a = (i / n) * Math.PI * 2, k = 1.02 + 0.16 * Math.sin(a * 3 + seed) + 0.09 * Math.sin(a * 7 + seed * 2);
      const s = 1.4 + r() * 2.6;
      woods.push([new IcosahedronGeometry(s, 0).scale(1, 0.7, 1).rotateY(r() * 6).translate(x + Math.cos(a) * rx * k, -2.4 + r() * 1.6, z - Math.sin(a) * rz * k), stones[i % 3]]);
    }
    // a gravel walk round the middle, and a timber landing stage on the city side
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      woods.push([box((rx + rz) * 0.075, 0.12, 3, 0, 0, 0).rotateY(Math.atan2(Math.cos(a) * rz, Math.sin(a) * rx)).translate(x + Math.cos(a) * rx * 0.66, 1.38, z + Math.sin(a) * rz * 0.66), '#c8b494']);
    }
    woods.push([box(5, 0.5, 26, x + rx * 0.35, 0.2, z - rz - 8), '#8a6a4a']);
    this.ctx.physics.addBox(x + rx * 0.35, 0.2, z - rz - 8, 5, 0.5, 26);
    for (let u = -20; u <= 4; u += 6) for (const v of [-2.2, 2.2]) woods.push([cyl(0.35, 0.4, 4, x + rx * 0.35 + v, -1.6, z - rz + u, 6), '#4a3626']);
    const n = Math.round((rx * rz) / 70);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 0.85;
      const tx = x + Math.cos(a) * rx * d, tz = z + Math.sin(a) * rz * d;
      if (clear && Math.hypot(tx - x, tz - z) < clear) continue;
      trees.push({ x: tx, z: tz, s: 1.3 + r() * 1.3 });
    }
  }

  private plant(trees: { x: number; z: number; s: number }[]) {
    const mesh = new InstancedMesh(this.ctx.tree, this.ctx.propMat, trees.length);
    trees.forEach((t, i) => {
      Q.setFromAxisAngle(UP, i * 2.4);
      mesh.setMatrixAt(i, M.compose(P.set(t.x, 1.3, t.z), Q, new Vector3(t.s, t.s * (0.9 + (i % 5) * 0.08), t.s)));
      mesh.setColorAt(i, GREENS[i % GREENS.length]);
    });
    mesh.computeBoundingSphere();
    this.ctx.scene.add(mesh);
  }

  private islands() {
    const parts: Part[] = [], trees: { x: number; z: number; s: number }[] = [], lamps: Vector3[] = [];
    this.island(-300, FAR_S + 60, 95, 50, parts, trees, 0, 3);
    this.island(150, FAR_S + 90, 52, 34, parts, trees, 20, 5);
    this.island(-140, FAR_S + 820, 210, 90, parts, trees, 90, 8);
    this.island(300, FAR_S + 1050, 260, 100, parts, trees, 120, 11);
    // a lighthouse on the small island
    const lx = 150, lz = FAR_S + 90;
    for (let k = 0; k < 6; k++) parts.push([cyl(6.4 - (k + 1) * 0.5, 6.4 - k * 0.5, 8, lx, 4 + k * 8, lz, 16), k % 2 ? '#c8382c' : '#f4ecdc']);
    // the keeper's door and the little windows up the tower, and a railed gallery
    for (let k = 1; k < 6; k++) parts.push([box(1.2, 1.9, 0.5, lx, 4 + k * 8 - 1, lz - (6.4 - k * 0.5 - 0.1)), '#26304a', 0.2]);
    parts.push([box(2.4, 3.6, 0.6, lx, 3, lz - 6.1), '#3a2a22']);
    parts.push([new TorusGeometry(5.1, 0.14, 5, 24).rotateX(Math.PI / 2).translate(lx, 50.6, lz), '#20242c']);
    for (let i = 0; i < 16; i++) parts.push([cyl(0.1, 0.1, 1.3, lx + Math.cos((i / 16) * 6.283) * 5.1, 50, lz + Math.sin((i / 16) * 6.283) * 5.1, 4), '#20242c']);
    for (const [wx, wz] of [[-21, -5.6], [-16, -5.6], [-11, -5.6]]) parts.push([box(2, 2.4, 0.2, lx + wx, 3.8, lz + wz), '#ffd9a0', 0.7]);
    parts.push([cyl(5, 5, 1, lx, 49, lz, 16), '#20242c'], [cyl(2.6, 2.6, 5, lx, 52, lz, 12), '#ffe8a0', 3], [new ConeGeometry(4.2, 4, 16).translate(lx, 56.5, lz), '#c8382c'], [box(18, 8, 11, lx - 16, 4, lz), '#e8dcc4'], [new ConeGeometry(10, 5, 4).rotateY(Math.PI / 4).scale(1.3, 1, 0.8).translate(lx - 16, 10.5, lz), '#a8503c']);
    lamps.push(new Vector3(lx, 52, lz - 3.5));
    this.ctx.physics.addCylinder(lx, 25, lz, 5, 50);
    this.ctx.physics.addBox(lx - 16, 4, lz, 18, 8, 11);
    this.add(parts);
    this.plant(trees);
    this.ctx.scene.add(bulbs(lamps, 2.4, '#ffeab0', 4));
    // towns out on the far islands
    const r = rng(91), town: Box[] = [];
    const cluster = (cx: number, cz: number, rx: number, n: number, high: number) => {
      for (let i = 0; i < n; i++) {
        const u = r() * 2 - 1, x = cx + u * rx, z = cz + (r() - 0.5) * 70;
        const h = 22 + r() * high * (1 - u * u * 0.7), w = 15 + r() * 14;
        town.push({ x, z, y0: 0, w, h, d: w, style: [0, 4, 9, 12, 14][(r() * 5) | 0], color: ['#8a9ab4', '#c8b090', '#9a7a8a', '#7a96a8', '#d8c4a0'][(r() * 5) | 0], seed: r(), flood: r() < 0.12 });
        if (h > 90) town.push({ x, z, y0: h - 0.1, w: w * 0.6, h: h * 0.18, d: w * 0.6, style: 0, color: '#8a9ab4', seed: r(), flood: true });
      }
    };
    cluster(-150, FAR_S + 820, 170, 26, 110);
    cluster(300, FAR_S + 1050, 220, 30, 150);
    this.far(town);
    // and one tall beacon tower among them, the mark at the end of the view
    this.spire(40, FAR_S + 900, 310);
  }

  private far(list: Box[]) {
    const mesh = this.ctx.buildings(list);
    mesh.castShadow = mesh.receiveShadow = false;
  }

  /** a slender observation tower: a tapered shaft, a ringed pod and a needle */
  private spire(x: number, z: number, h: number) {
    const parts: Part[] = [], lamps: Vector3[] = [], k = h / 300;
    parts.push([cyl(5 * k, 14 * k, h * 0.72, x, h * 0.36, z, 12), '#c8c0d0']);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      parts.push([box(3 * k, h * 0.3, 12 * k).rotateX(-0.2).translate(0, h * 0.14, 17 * k).rotateY(a).translate(x, 0, z), '#a8a0b4']);
    }
    parts.push([cyl(26 * k, 13 * k, 12 * k, x, h * 0.72, z, 24), '#8a9ac0'], [cyl(27 * k, 27 * k, 5 * k, x, h * 0.72 + 8 * k, z, 24), '#ffd9a0', 1.6], [cyl(16 * k, 26 * k, 8 * k, x, h * 0.72 + 14 * k, z, 24), '#6a78a0'],
      [cyl(3 * k, 5 * k, h * 0.11, x, h * 0.82, z, 8), '#c8c0d0'], [cyl(9 * k, 9 * k, 3 * k, x, h * 0.86, z, 20), '#ff8a5a', 2], [cyl(0.5 * k, 2 * k, h * 0.14, x, h * 0.93, z, 6), '#e8e4ee']);
    for (let i = 0; i < 16; i++) lamps.push(new Vector3(x + Math.cos(i * 0.3927) * 28 * k, h * 0.72 + 2 * k, z + Math.sin(i * 0.3927) * 28 * k));
    this.add(parts);
    this.ctx.physics.addCylinder(x, h * 0.36, z, 9 * k, h * 0.72);
    this.ctx.physics.addCylinder(x, h * 0.72 + 8 * k, z, 25 * k, 20 * k);
    this.ctx.physics.addCylinder(x, h * 0.83, z, 4 * k, h * 0.14);
    this.ctx.scene.add(bulbs(lamps, 1.6 * k, '#cfe4ff', 3));
    this.ctx.scene.add(bulbs([new Vector3(x, h * 1.0, z)], 3.2 * k, '#ff4636', 4));
  }

  /** things to know the far shore by: a domed hall, a needle, twin towers and a stepped tower */
  private landmarks() {
    const parts: Part[] = [], lamps: Vector3[] = [];
    // the domed harbour hall with its colonnade
    const hx = -530, hz = FAR_S + 70;
    parts.push([box(120, 26, 52, hx, 11, hz), '#e0d0b0'], [box(126, 4, 58, hx, 26, hz), '#c8b490'], [cyl(26, 28, 22, hx, 39, hz, 24), '#e0d0b0'],
      [new SphereGeometry(27, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.15, 1).translate(hx, 49, hz), '#4f8a7a'], [cyl(6, 7, 10, hx, 84, hz, 12), '#e0d0b0'], [new ConeGeometry(7, 14, 12).translate(hx, 96, hz), '#e0b040', 0.5]);
    for (let x = -54; x <= 54; x += 9) parts.push([cyl(2, 2.3, 22, hx + x, 11, hz - 29, 10), '#f4e8cc']);
    for (let i = 0; i < 12; i++) parts.push([box(4, 12, 1).translate(0, 39, 27.2).rotateY(i * 0.5236).translate(hx, 0, hz), '#ffd9a0', 1.3]);
    for (let x = -60; x <= 60; x += 12) lamps.push(new Vector3(hx + x, 2, hz - 34));
    // a pair of stepped glass towers, one taller than the other
    const tx = -700, tz = FAR_S + 230;
    for (const [dx, k] of [[-34, 1], [30, 0.72]] as const) {
      let y = 0;
      for (const [w, h] of [[38, 96], [31, 68], [23, 40]]) {
        const tall = h * k, x = tx + dx;
        parts.push([box(w, tall, w * 0.7, x, y + tall / 2, tz), '#5f86b4'], [box(w + 0.8, 3, w * 0.7 + 0.8, x, y + tall - 1.5, tz), '#ffd9a0', 1.1]);
        for (let v = y + 7; v < y + tall - 4; v += 7) parts.push([box(w + 0.2, 1.6, w * 0.5, x, v, tz), '#c8dcff', 0.45], [box(w * 0.8, 1.6, w * 0.7 + 0.2, x, v + 3, tz), '#ffd9a0', 0.5]);
        y += tall;
      }
      parts.push([box(14 * k, 20 * k, 2, tx + dx + 3, y + 10 * k, tz), '#d8e0ec', 0.3]);
    }
    // a stepped tower with a lit crown
    const sx = 690, sz = FAR_S + 150;
    let y = 0;
    for (const [w, h] of [[62, 60], [50, 50], [39, 42], [28, 34], [18, 24]]) {
      parts.push([box(w, h, w, sx, y + h / 2, sz), '#c89a70'], [box(w + 3, 2.5, w + 3, sx, y + h, sz), '#e8d0a8']);
      for (let u = -w / 2 + 4; u < w / 2 - 2; u += 6) parts.push([box(1.6, h * 0.72, 0.4, sx + u, y + h / 2, sz - w / 2 - 0.2), '#ffd08a', 0.55]);
      y += h;
    }
    parts.push([new ConeGeometry(12, 34, 8).translate(sx, y + 17, sz), '#4f9a86', 0.4]);
    this.add(parts);
    this.ctx.scene.add(bulbs(lamps, 1.3, '#ffd9a0', 3));
    this.spire(505, FAR_S + 120, 270);
  }

  /** gantry cranes over a quay of stacked containers */
  private port(x0: number, z0: number) {
    const parts: Part[] = [], lamps: Vector3[] = [], r = rng(58);
    const crane = (x: number, z: number, color: string) => {
      for (const dx of [-14, 14]) for (const dz of [2, 30]) parts.push([box(2.6, 52, 2.6, x + dx, 26, z + dz), color]);
      for (const dx of [-14, 14]) parts.push([box(2.2, 2.2, 30, x + dx, 50, z + 16), color], [box(2.2, 2.2, 30, x + dx, 16, z + 16), color]);
      parts.push([box(30, 3, 3, x, 52, z + 2), color], [box(30, 3, 3, x, 52, z + 30), color],
        // the boom reaching out over the water, its stays and the cab
        [box(4, 3.4, 84, x, 56, z - 8), color], [box(1, 1, 52).rotateX(0.52).translate(x, 69, z - 8), color], [box(2.4, 30, 2.4, x, 70, z + 14), color],
        [box(7, 5, 7, x, 52, z - 22), '#e8e4da'], [box(7.2, 2, 7.2, x, 52.4, z - 22), '#ffd9a0', 1.3], [box(0.5, 20, 0.5, x, 45, z - 36), '#2a2a30'], [box(6, 3, 12, x, 34, z - 36), '#c86a2c']);
      lamps.push(new Vector3(x, 86, z + 14), new Vector3(x, 58, z - 49));
      const solid = this.ctx.physics;
      for (const dx of [-14, 14]) for (const dz of [2, 30]) solid.addBox(x + dx, 26, z + dz, 2.6, 52, 2.6);
      solid.addBox(x, 52, z + 16, 30, 3, 31);
      solid.addBox(x, 56, z - 8, 4, 3.4, 84);
      solid.addBox(x, 70, z + 14, 2.4, 30, 2.4);
      solid.addBox(x, 52, z - 22, 7, 5, 7);
    };
    for (let k = 0; k < 6; k++) crane(x0 + k * 82, z0 + 14, k % 3 === 2 ? '#3a78b8' : '#e8842c');
    const tints = ['#b8432c', '#2a6a9a', '#d8a030', '#3f7a50', '#8a8a94', '#c86a2c'];
    for (let x = x0 - 20; x < x0 + 450; x += 14) for (let z = z0 + 56; z < z0 + 120; z += 8) {
      const n = (r() * 5) | 0;
      for (let k = 0; k < n; k++) parts.push([box(12, 3.4, 6, x, 1 + k * 3.5, z), tints[(r() * tints.length) | 0]]);
    }
    this.add(parts);
    this.ctx.scene.add(bulbs(lamps, 1.8, '#ff5a3a', 3));
    // a second, smaller port beyond the bridge
    const far: Part[] = [];
    for (let k = 0; k < 3; k++) {
      const x = 250 + k * 70, z = FAR_S + 520;
      for (const dx of [-12, 12]) far.push([box(3, 56, 3, x + dx, 28, z), '#d8743c'], [box(3, 56, 3, x + dx, 28, z + 26), '#d8743c']);
      far.push([box(28, 4, 30, x, 56, z + 13), '#d8743c'], [box(4, 4, 80, x, 61, z - 14), '#d8743c'], [box(2.5, 34, 2.5, x, 74, z + 10), '#d8743c']);
    }
    far.push([box(260, 4, 80, 320, -0.5, FAR_S + 530), '#8a7e6c']);
    this.add(far);
  }

  /** the head of the river: an arched bridge, the tall spire and a town behind it */
  private northHead() {
    const parts: Part[] = [], lamps: Vector3[] = [], trees: { x: number; z: number; s: number }[] = [];
    const z = OUT_N - 60, DECK = 26, RISE = 112, HALF = 150;
    const arch = (x: number) => 8 + RISE * (1 - (x / HALF) ** 2);
    for (const off of [-13, 13]) {
      const pts: Vector3[] = [];
      for (let x = -HALF; x <= HALF; x += HALF / 15) pts.push(new Vector3(x, arch(x), z + off));
      parts.push([new TubeGeometry(new CatmullRomCurve3(pts), 60, 3.2, 6), '#c85a44']);
      for (let x = -HALF + 15; x < HALF; x += 15) {
        const y = arch(x);
        parts.push([box(0.9, Math.abs(y - DECK), 0.9, x, (y + DECK) / 2, z + off), '#8a4438']);
        lamps.push(new Vector3(x, y + 3.5, z + off));
      }
    }
    parts.push([box(520, 3, 34, 0, DECK, z), '#4a4e60']);
    for (const s of [-1, 1]) {
      parts.push([box(30, 70, 46, s * (HALF + 22), 31, z), '#c8b498'], [box(34, 5, 50, s * (HALF + 22), 68, z), '#a8947c'], [new ConeGeometry(20, 24, 4).rotateY(Math.PI / 4).translate(s * (HALF + 22), 82, z), '#4f8a7a']);
    }
    this.ctx.physics.addBox(0, DECK, z, 520, 3, 34);
    for (const s of [-1, 1]) this.ctx.physics.addBox(s * (HALF + 22), 31, z, 30, 78, 46);
    // the arches, in straight lengths
    for (let x = -HALF; x < HALF - 1; x += HALF / 5) {
      const a = arch(x), b = arch(x + HALF / 5);
      for (const off of [-13, 13]) this.ctx.physics.addBox(x + HALF / 10, (a + b) / 2, z + off, Math.hypot(HALF / 5, b - a), 6, 5, Math.atan2(b - a, HALF / 5));
    }
    for (let x = -240; x <= 240; x += 18) lamps.push(new Vector3(x, DECK + 4, z - 18));
    // an island of trees under the spire
    this.island(0, z - 280, 70, 120, parts, trees, 40, 21);
    this.add(parts);
    this.plant(trees);
    this.ctx.scene.add(bulbs(lamps, 1.2, '#ffe6bc', 2.6));
    this.spire(0, z - 280, 340);
    // a town behind, so that the vista ends in roofs and lights before the hills
    this.ctx.ground(1400, 520, 0, z - 790);
    const r = rng(19), town: Box[] = [];
    for (let x = -660; x <= 660; x += 46) for (let v = 0; v < 8; v++) {
      const gz = z - 560 - v * 56 + (r() - 0.5) * 16, gx = x + (r() - 0.5) * 16;
      const near = Math.max(0, 1 - Math.abs(gx) / 500);
      const h = 14 + r() * r() * 70 + near * r() * 130, w = 18 + r() * 16;
      town.push({ x: gx, z: gz, y0: -1, w, h, d: w, style: [0, 1, 4, 6, 9, 13][(r() * 6) | 0], color: ['#b0685a', '#c89a6a', '#8a8aa0', '#d8c4a0', '#7a96a8'][(r() * 5) | 0], seed: r(), flood: r() < 0.08 });
    }
    this.far(town);
  }

  /** big ships working across the harbour, each leaving its wake */
  private shipping() {
    const { scene, propMat } = this.ctx;
    const foam = foamMaterial();
    const fleet = (kind: keyof typeof SHIP_SOLIDS, geo: BufferGeometry, beam: number, long: number, list: [number, number, number, number, number][]) => {
      const mesh = new InstancedMesh(geo, propMat, list.length);
      const wake = new InstancedMesh(wakeGeometry(beam, long), foam, list.length);
      mesh.frustumCulled = wake.frustumCulled = false;
      mesh.userData.moving = wake.userData.moving = true;
      wake.renderOrder = 2;
      list.forEach(([z, at, x0, x1, v], index) => {
        const solids = SHIP_SOLIDS[kind].map(([along, y, h, l, w]) => ({ c: this.ctx.physics.addBox(0, -200, z, l, h, w), along, y: y + h / 2 - 2.6 }));
        this.ships.push({ mesh, wake, index, z, at, x0, x1, v, solids });
      });
      scene.add(mesh, wake);
    };
    // [line, start, west end, east end, speed]
    fleet('container', containerShip(4), 26, 260, [[FAR_S - 130, 60, -1500, 1500, 5], [FAR_S + 700, -520, -1200, 1200, -4]]);
    fleet('liner', liner(), 28, 300, [[FAR_S + 420, -40, -1100, 1100, -6], [FAR_S - 380, -1250, -1700, -700, 4]]);
    fleet('tanker', tanker(), 30, 220, [[FAR_S + 620, 210, -1000, 1000, 3.5], [FAR_S - 260, 1150, 500, 1800, -3]]);
  }

  private aircraft() {
    const { scene, propMat } = this.ctx;
    const lampGeo = new SphereGeometry(0.7, 6, 4);
    const heli = (cx: number, cz: number, r: number, y: number, w: number, a: number) => {
      const group = new Group();
      const body = new Mesh(paint([
        [new SphereGeometry(2.4, 14, 10).scale(0.85, 0.85, 1.35), '#c8382c'], [new SphereGeometry(1.9, 12, 8).scale(0.8, 0.7, 1).translate(0, 0.2, 1.7), '#8ab4d8', 0.5],
        [cyl(0.28, 0.65, 7, 0, 0, 0, 8).rotateX(Math.PI / 2).translate(0, 0.4, -6), '#c8382c'], [box(0.18, 2.2, 1.2, 0, 1.4, -9.2), '#f4ecdc'], [cyl(0.16, 0.16, 1, 0, 2.3, 0, 6), '#20242c'],
        [box(0.2, 0.2, 5.4, -1.6, -2.5, 0.3), '#20242c'], [box(0.2, 0.2, 5.4, 1.6, -2.5, 0.3), '#20242c'], [box(3.4, 0.15, 0.2, 0, -2.2, 1.4), '#20242c'], [box(3.4, 0.15, 0.2, 0, -2.2, -0.8), '#20242c'],
      ]), propMat);
      const rotor = new Mesh(paint([[box(15, 0.08, 0.55), '#2a2c34'], [box(0.55, 0.08, 15), '#2a2c34']]), propMat);
      rotor.position.y = 2.85;
      const tail = new Mesh(paint([[box(0.08, 3, 0.3), '#2a2c34'], [box(0.08, 0.3, 3), '#2a2c34']]), propMat);
      tail.position.set(0.35, 0.9, -9.3);
      const lamp = bulbs([new Vector3()], 0.45, '#ff5a48', 4);
      lamp.position.set(0, -1.9, -1);
      group.add(body, rotor, tail, lamp);
      group.traverse((o) => { o.userData.moving = true; });
      scene.add(group);
      this.helis.push({ group, rotor, tail, lamp, cx, cz, r, y, w, a });
    };
    heli(60, FAR_S - 420, 380, 150, 0.075, 4.4);
    heli(-120, -1750, 300, 210, -0.085, 1.2);
    this.plane = new Group();
    const body = new Mesh(paint([
      [cyl(3, 3, 34, 0, 0, 0, 12).rotateX(Math.PI / 2), '#eef0f6'], [new ConeGeometry(3, 8, 12).rotateX(Math.PI / 2).translate(0, 0, 21), '#eef0f6'], [new ConeGeometry(3, 11, 12).rotateX(-Math.PI / 2).translate(0, 0, -22.5), '#eef0f6'],
      [box(22, 0.5, 6).rotateY(0.42).translate(-11.5, -0.6, -2), '#d8dce8'], [box(22, 0.5, 6).rotateY(-0.42).translate(11.5, -0.6, -2), '#d8dce8'], [box(14, 0.4, 3.2, 0, 1, -23), '#d8dce8'], [box(0.5, 9, 5).rotateX(-0.4).translate(0, 6, -23), '#3a6ab8'],
      [box(6.1, 0.7, 26, 0, 0.6, 1), '#ffe2a8', 1],
    ]), propMat);
    this.planeLamp = new Mesh(lampGeo, bulbs([new Vector3()], 0.1, '#ffffff', 5).material);
    this.planeLamp.position.set(0, -3.4, 0);
    this.plane.add(body, this.planeLamp);
    this.plane.traverse((o) => { o.userData.moving = true; });
    scene.add(this.plane);
    this.update(0);
  }

  /** the ships and the helicopters, followed as they go */
  hook(grapple: Grapple) {
    for (const s of this.ships) grapple.instance(s.mesh, s.index);
    for (const h of this.helis) grapple.mesh(h.group.children[0] as Mesh);
  }

  update(dt: number, focus?: Vector3) {
    this.t += dt;
    let near = false;
    for (const s of this.ships) {
      const span = s.x1 - s.x0;
      const x = s.x0 + ((((s.at - s.x0 + this.t * s.v) % span) + span) % span);
      Q.setFromAxisAngle(UP, s.v > 0 ? Math.PI / 2 : -Math.PI / 2);
      s.mesh.setMatrixAt(s.index, M.compose(P.set(x, -2.6 + Math.sin(this.t * 0.6 + s.index * 3) * 0.2, s.z), Q, S));
      s.wake.setMatrixAt(s.index, M.compose(P.set(x - Math.sign(s.v) * 74, -2.9, s.z), Q, S));
      s.mesh.instanceMatrix.needsUpdate = s.wake.instanceMatrix.needsUpdate = true;
      for (const k of s.solids) k.c.setTranslation({ x: x + Math.sign(s.v) * k.along, y: k.y, z: s.z });
      near ||= !!focus && Math.abs(focus.x - x) < 260 && Math.abs(focus.z - s.z) < 120 && focus.y < 90;
    }
    // So that rays and the hero meet a moving ship where it is now. Refreshing the
    // query structures is costly, so only when he is close to one, and not every frame.
    if (near && ++this.frame % 4 === 0) this.ctx.physics.step();
    for (const h of this.helis) {
      const a = h.a + this.t * h.w;
      h.group.position.set(h.cx + Math.cos(a) * h.r, h.y + Math.sin(this.t * 0.7 + h.a) * 6, h.cz + Math.sin(a) * h.r);
      h.group.rotation.set(0.08, Math.atan2(-Math.sin(a) * h.w, Math.cos(a) * h.w), -0.1 * Math.sign(h.w));
      h.rotor.rotation.y = this.t * 23;
      h.tail.rotation.x = this.t * 31;
      h.lamp.visible = (this.t * 1.3 + h.a) % 1 < 0.22;
    }
    const x = ((this.t * 38 + 2100) % 6400) - 3200;
    this.plane.position.set(x, 560, FAR_S + 500 - x * 0.18);
    this.plane.rotation.y = Math.atan2(1, -0.18);
    this.planeLamp.visible = (this.t * 1.1) % 1 < 0.14;
  }
}
