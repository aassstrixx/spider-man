import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshToonMaterial, PlaneGeometry, Quaternion, Vector3, type Material, type Scene,
} from 'three';
import type { Physics } from '../physics/Physics';
import { rng } from '../core/math';
import { facadeMaterial, groundMaterial, partMaterial, waterMaterial, worldGradient, worldUniforms } from './materials';
import { beacons, bulbs, lampCones, steam } from './scenery';
import { bakeSunShade } from './sunShade';
import { signAtlas, signRect } from './textures';
import { streetTexture } from './streets';
import { Rain } from './weather';
import { propStyles, signPlane } from './props';
import { buildScreens } from './screens';
import { box, cyl, paint, type Part } from './vehicles';
import {
  BRIDGE2_Z, BRIDGE_Y, BRIDGE_Z, HALF_X, HALF_Z, PIERS, PIER_LENGTH, PITCH, RAIL_X, RAIL_Y, RIVER_HALF, STREET, generateCity,
  type Box, type City, type Prop, type PropKind, type Sector,
} from './layout';

interface SectorView { sector: Sector; detail: Group | null }
/** something drawn once and then only shown or hidden by how far off it is */
interface Patch { object: { visible: boolean }; x: number; z: number; half: number; range: number; casters?: InstancedMesh[] }

/** size of the patches the standing city is drawn in */
const REGION = 320;
/** silhouettes that must be seen from across the city */
const LANDMARK = new Set<string>(['spire', 'pyramid', 'wedge', 'crane', 'frame', 'copse', 'fountain', 'bandstand', 'pond', 'sawtooth']);
/** how far off the streamed fittings are still worth drawing */
const RANGE: Partial<Record<PropKind, number>> = {
  dentil: 130, hydrant: 110, trash: 130, mailbox: 130, bollard: 100, grate: 80, bikerack: 120, acwin: 150, planter: 160, stoop: 160, cafe: 160,
  bench: 160, kiosk: 200, cart: 180, subway: 180, busstop: 200, stall: 260, balcony: 180, escape: 200, awning: 220, sign: 240, vsign: 320,
  lantern: 300, globe: 300, dumpster: 200, barrier: 180, cone: 130, excavator: 300, railing: 220, meter: 90, alleyfloor: 220, bleachers: 400,
  ac: 260, vent: 200, chimney: 200, skylight: 200, dish: 200, duct: 220, rooflamp: 260,
  car: 260, van: 260, lamp: 300, tree: 300, container: 300, portico: 320, clock: 600,
};

/** Owns the standing city: physics colliders, streamed and culled visuals, landmarks. */
export class WorldManager {
  readonly city: City;
  private rain!: Rain;
  private views: SectorView[] = [];
  private patches: Patch[] = [];
  private styles = propStyles();
  private facade = facadeMaterial();
  private propMat = partMaterial();
  private signMat: MeshBasicMaterial;
  private unit = new BoxGeometry(1, 1, 1);
  private tube = new CylinderGeometry(0.5, 0.5, 1, 20);
  /** flat-faced prism whose sides line up with the streets */
  private prism = new CylinderGeometry(0.5, 0.5, 1, 8).rotateY(Math.PI / 8).toNonIndexed();
  private plane = signPlane();
  /** bridges, viaduct and piers: gathered up and drawn as one mesh per stretch */
  private fixed: { z: number; part: Part }[] = [];
  detailRadius = 260;
  readonly train = new Group();
  private trainT = 0;

  constructor(private scene: Scene, private physics: Physics) {
    this.city = generateCity();
    this.prism.computeVertexNormals();
    // signs are lit, a touch brighter than white, and each takes its own cell of the sheet
    this.signMat = new MeshBasicMaterial({ map: signAtlas(), color: new Color(1.08, 1.08, 1.08), side: DoubleSide });
    this.signMat.onBeforeCompile = (s) => {
      s.vertexShader = 'attribute vec4 aCell;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = aCell.xy + uv * aCell.zw;\n#endif');
    };
    bakeSunShade(this.city.sectors.flatMap((s) => s.boxes));
    this.buildCollision();
    this.buildStanding();
    for (const s of this.city.sectors) this.views.push({ sector: s, detail: null });
    this.buildTerrain();
    this.buildBridge(BRIDGE_Z);
    this.buildBridge(BRIDGE2_Z);
    this.buildPiers();
    this.buildRail();
    this.buildFixed();
    this.buildScenery();
    this.rain = new Rain(scene, physics);
    physics.step();
  }

  private buildCollision() {
    for (const sector of this.city.sectors) {
      for (const b of sector.boxes) {
        if (b.shape) this.physics.addCylinder(b.x, b.y0 + b.h / 2, b.z, (b.w / 2) * (b.shape === 2 ? 0.96 : 1), b.h);
        else this.physics.addBox(b.x, b.y0 + b.h / 2, b.z, b.w, b.h, b.d);
      }
      for (const p of sector.props) {
        const solid = this.styles[p.kind]?.solid;
        if (!solid) continue;
        const [w, h, d, y] = solid;
        const turned = Math.abs(Math.sin(p.rot)) > 0.7;
        // wall props sit in front of their wall
        const out = p.kind === 'stoop' ? 1.2 : 0;
        this.physics.addBox(p.x + Math.sin(p.rot) * out, p.y + y * p.sy, p.z + Math.cos(p.rot) * out,
          (turned ? d * p.sz : w * p.sx), h * p.sy, (turned ? w * p.sx : d * p.sz));
      }
    }
  }

  private instanceBoxes(boxes: Box[], geometry: BufferGeometry, shape: number): InstancedMesh {
    const n = boxes.length;
    const geo = geometry.clone();
    const size = new Float32Array(n * 3), info = new Float32Array(n * 3);
    const mesh = new InstancedMesh(geo, this.facade, n);
    const m = new Matrix4(), c = new Color();
    boxes.forEach((b, i) => {
      m.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y0 + b.h / 2, b.z);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(b.color));
      size.set([b.w, b.h, b.d], i * 3);
      info.set([b.style, b.seed, shape + (b.flood ? 4 : 0)], i * 3);
    });
    geo.setAttribute('aSize', new InstancedBufferAttribute(size, 3));
    geo.setAttribute('aInfo', new InstancedBufferAttribute(info, 3));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = mesh.castShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** split things into square patches of the city */
  private regions<T extends { x: number; z: number }>(list: T[], size: number): { x: number; z: number; list: T[] }[] {
    const map = new Map<string, { x: number; z: number; list: T[] }>();
    for (const item of list) {
      const i = Math.floor((item.x + HALF_X) / size), j = Math.floor((item.z + HALF_Z) / size);
      const key = `${i},${j}`;
      let r = map.get(key);
      if (!r) map.set(key, (r = { x: -HALF_X + size * (i + 0.5), z: -HALF_Z + size * (j + 0.5), list: [] }));
      r.list.push(item);
    }
    return [...map.values()];
  }

  /** everything that stands for the whole game: walls, rooflines, screens and lamp light */
  private buildStanding() {
    const boxes = this.city.sectors.flatMap((s) => s.boxes);
    const geos = [this.unit, this.tube, this.prism];
    for (const r of this.regions(boxes, REGION)) {
      const casters: InstancedMesh[] = [];
      geos.forEach((geometry, shape) => {
        const of = r.list.filter((b) => (b.shape ?? 0) === shape);
        if (of.length) casters.push(this.instanceBoxes(of, geometry, shape));
      });
      this.patches.push({ object: { visible: true }, x: r.x, z: r.z, half: REGION / 2, range: 1e9, casters });
    }
    const far = this.city.sectors.flatMap((s) => s.props.filter((p) => this.styles[p.kind]?.far));
    for (const [list, size, range] of [[far.filter((p) => !LANDMARK.has(p.kind)), REGION, 430], [far.filter((p) => LANDMARK.has(p.kind)), REGION * 2, 1300]] as const) {
      for (const r of this.regions(list, size)) {
        const group = this.buildProps(r.list);
        const casters = group.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh && o.castShadow);
        this.patches.push({ object: group, x: r.x, z: r.z, half: size / 2, range, casters });
      }
    }
    for (const r of this.regions(this.city.screens, REGION)) {
      const group = buildScreens(r.list);
      this.scene.add(group);
      this.patches.push({ object: group, x: r.x, z: r.z, half: REGION / 2, range: 1000 });
    }
    const lamps = this.city.sectors.flatMap((s) => s.props.filter((p) => p.kind === 'lamp'))
      .map((p) => ({ x: p.x + Math.sin(p.rot) * 1.5, y: 6.2, z: p.z + Math.cos(p.rot) * 1.5 }));
    for (const r of this.regions(lamps, REGION)) {
      const cones = lampCones(r.list);
      this.scene.add(cones);
      this.patches.push({ object: cones, x: r.x, z: r.z, half: REGION / 2, range: 180 });
    }
  }

  private buildFixed() {
    const bands = new Map<number, Part[]>();
    for (const { z, part } of this.fixed) {
      const k = Math.floor((z + HALF_Z) / (REGION * 2));
      (bands.get(k) ?? bands.set(k, []).get(k)!).push(part);
    }
    for (const parts of bands.values()) {
      const mesh = new Mesh(paint(parts), this.propMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    this.fixed = [];
  }

  private buildScenery() {
    const boxes = this.city.sectors.flatMap((s) => s.boxes);
    const tall = boxes.filter((b) => b.y0 + b.h > 120);
    // one beacon per tower: only on the box nothing else stands on
    const tops = tall.filter((b) => !tall.some((o) => o !== b && o.y0 + o.h > b.y0 + b.h + 1 && Math.abs(o.x - b.x) < 6 && Math.abs(o.z - b.z) < 6));
    this.scene.add(beacons(tops.map((b) => ({ x: b.x + b.w * 0.3, y: b.y0 + b.h + 1.6, z: b.z + b.d * 0.3 }))));
    this.scene.add(steam(this.city.sectors.flatMap((s) => s.props.filter((p) => p.kind === 'grate'))));
  }

  /** instance a list of props, one mesh per look */
  private buildProps(props: Prop[]): Group {
    const g = new Group();
    const groups = new Map<string, Prop[]>();
    for (const p of props) {
      const key = p.kind === 'sign' || p.kind === 'vsign' || p.kind === 'clock' ? 'signs:' + p.kind
        : p.kind === 'tree' && p.variant ? `tree${p.variant}` : p.kind === 'cafe' && p.variant ? 'cafe1' : p.kind;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(p);
    }
    const m = new Matrix4(), q = new Quaternion(), pos = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0), c = new Color();
    const inst = (geo: BufferGeometry, mat: Material, list: Prop[], turn = 0) => {
      const mesh = new InstancedMesh(geo, mat, list.length);
      const tinted = list.some((p) => p.color);
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.rot + turn);
        mesh.setMatrixAt(i, m.compose(pos.set(p.x, p.y, p.z), q, scale.set(p.sx, p.sy, p.sz)));
        if (tinted) mesh.setColorAt(i, c.set(p.color ?? '#ffffff'));
      });
      mesh.computeBoundingSphere();
      g.add(mesh);
      return mesh;
    };
    for (const [key, list] of groups) {
      const kind = list[0].kind;
      if (kind === 'sign' || kind === 'vsign' || kind === 'clock') {
        const geo = this.plane.clone();
        const cells = new Float32Array(list.length * 4);
        list.forEach((p, i) => cells.set(signRect(kind, p.variant), i * 4));
        geo.setAttribute('aCell', new InstancedBufferAttribute(cells, 4));
        // blade signs stick out from the wall at right angles
        const mesh = inst(geo, this.signMat, list.map((p) => ({ ...p, color: undefined })), kind === 'vsign' ? Math.PI / 2 : 0);
        mesh.userData = { kind, own: true };
        continue;
      }
      const style = this.styles[key as PropKind];
      if (!style) continue;
      const mesh = inst(style.geometry, this.propMat, list);
      mesh.castShadow = !!style.shadow;
      mesh.receiveShadow = true;
      mesh.userData = { kind };
    }
    this.scene.add(g);
    return g;
  }

  private buildDetail(sector: Sector): Group {
    return this.buildProps(sector.props.filter((p) => !this.styles[p.kind]?.far));
  }

  private buildTerrain() {
    const w = HALF_X - RIVER_HALF + 500, d = HALF_Z * 2 + 900;
    const mat = groundMaterial(PITCH, STREET, RIVER_HALF, HALF_Z, this.city.zones, streetTexture());
    const stone = new MeshToonMaterial({ color: '#5a524c', gradientMap: worldGradient() });
    for (const s of [-1, 1]) {
      const ground = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
      ground.position.x = s * (RIVER_HALF - STREET / 2 + 3 + (w - STREET / 2) / 2);
      ground.receiveShadow = true;
      this.scene.add(ground);
      // the collider comes in tiles: one slab the size of the whole bank is too coarse
      // for the character controller, which then sinks into it and sticks
      const inner = ground.position.x - s * (w / 2), reach = HALF_X + 80 - Math.abs(inner);
      const nx = Math.ceil(reach / 160), nz = Math.ceil((HALF_Z * 2 + 160) / 160), sx = reach / nx, sz = (HALF_Z * 2 + 160) / nz;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) this.physics.addBox(inner + s * sx * (i + 0.5), -2, -HALF_Z - 80 + sz * (j + 0.5), sx, 4, sz);
      const quay = new Mesh(box(3, 5, d), stone);
      quay.position.set(ground.position.x - s * (w / 2), -2.55, 0);
      this.scene.add(quay);
    }
    // lamps let into the quay wall just above the water
    const quayLights: Vector3[] = [];
    for (const s of [-1, 1]) for (let z = -HALF_Z; z <= HALF_Z; z += 13) quayLights.push(new Vector3(s * (RIVER_HALF - 12.2), -0.6, z));
    this.scene.add(bulbs(quayLights, 0.16, '#ffc478', 2.6));
    const water = new Mesh(new PlaneGeometry(RIVER_HALF * 2 + 40, d, 1, 1).rotateX(-Math.PI / 2), waterMaterial(RIVER_HALF, HALF_Z, PITCH));
    water.position.y = -3;
    this.scene.add(water);
    // distant skyline ring so the horizon never ends abruptly
    const r = rng(31), far: Box[] = [];
    const tints = ['#5c5a68', '#6a5a60', '#48606a', '#6c5648', '#525874', '#706858'];
    const tower = (x: number, z: number, base: number, reach: number) => {
      const h = base + r() * r() * r() * reach, w = 14 + r() * 26, style = [0, 3, 4, 6, 9, 13, 15][(r() * 7) | 0];
      const color = tints[(r() * tints.length) | 0];
      far.push({ x, z, y0: -2, w, h, d: w * (0.7 + r() * 0.6), style, color, seed: r() });
      if (h > 90) far.push({ x, z, y0: h - 2, w: w * 0.55, h: h * (0.12 + r() * 0.22), d: w * 0.5, style, color, seed: r(), flood: r() < 0.08 });
    };
    // staggered rows out to the haze, leaving the river open
    for (let gx = -HALF_X - 640; gx <= HALF_X + 640; gx += 60) for (let gz = -HALF_Z - 660; gz <= HALF_Z + 660; gz += 66) {
      const x = gx + (r() - 0.5) * 30, z = gz + (r() - 0.5) * 34;
      const out = Math.max(Math.abs(x) - HALF_X - 30, Math.abs(z) - HALF_Z - 30);
      if (out < 0 || Math.abs(x) < RIVER_HALF + 30 || r() < 0.16 + out / 1100) continue;
      tower(x, z, x > 0 ? 66 : 46, x > 0 ? 220 : 150);
    }
    const ring = this.instanceBoxes(far, this.unit, 0);
    ring.castShadow = ring.receiveShadow = false;
  }

  /** a piece of the standing structures, with a collider to match */
  private solid(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rotZ = 0) {
    this.fixed.push({ z, part: [box(w, h, d).rotateZ(rotZ).translate(x, y, z), color] });
    this.physics.addBox(x, y, z, w, h, d, rotZ);
  }

  /** a stone-towered suspension bridge with strings of lamps along its cables */
  private buildBridge(z: number) {
    const y = BRIDGE_Y, span = RIVER_HALF + 6;
    this.solid(span * 2, 1.4, 14, 0, y - 0.7, z, '#4a4650');
    const ramp = 70, angle = Math.atan2(y, ramp), len = Math.hypot(ramp, y);
    for (const s of [-1, 1]) this.solid(len + 0.4, 1, 12, s * (span + ramp / 2), y / 2 - 0.5, z, '#3e3a44', -s * angle);
    const lights: Vector3[] = [];
    const rod = (a: Vector3, b: Vector3, r: number) => {
      const dir = b.clone().sub(a), mid = a.clone().add(b).multiplyScalar(0.5);
      const g = cyl(r, r, dir.length(), 0, 0, 0, 5);
      g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize()));
      this.fixed.push({ z: mid.z, part: [g.translate(mid.x, mid.y, mid.z), '#8a8890'] });
    };
    const lamps: Part[] = [];
    for (const s of [-1, 1]) {
      const tx = s * 44;
      for (const dz of [-8.5, 8.5]) this.solid(5, 82, 3, tx, 38, z + dz, '#8a7866');
      for (const h of [44, 62, 77]) this.solid(4.4, 3.4, 14.6, tx, h, z, '#7a6a5a');
      // floodlights at the foot of each pier, washing the stone
      for (const dz of [-10.2, 10.2]) for (const dx of [-1.6, 1.6]) lamps.push([box(0.5, 0.25, 0.4, tx + dx, y + 0.4, z + dz), '#ffdca0', 3.2], [box(0.5, 0.25, 0.4, tx + dx, -1.4, z + dz), '#ffdca0', 3.2]);
    }
    this.scene.add(new Mesh(paint(lamps), this.propMat));
    for (const dz of [-8.5, 8.5]) {
      const pts: Vector3[] = [];
      const curve = (x: number) => (Math.abs(x) <= 44 ? y + 6 + (x / 44) ** 2 * 56 : y + 1 + ((span + 40 - Math.abs(x)) / (span + 40 - 44)) * 61);
      for (let i = -22; i <= 22; i++) { const x = (i / 22) * (span + 36); pts.push(new Vector3(x, curve(x), z + dz)); }
      for (let i = 0; i < pts.length - 1; i++) {
        for (let k = 0; k < 3; k++) lights.push(pts[i].clone().lerp(pts[i + 1], k / 3).add(new Vector3(0, 0.45, 0)));
        rod(pts[i], pts[i + 1], 0.3);
        if (Math.abs(pts[i].x) < span) rod(pts[i], new Vector3(pts[i].x, y, z + dz), 0.07);
      }
      for (let x = -span; x <= span; x += 12) lights.push(new Vector3(x, y + 1.4, z + dz * 0.82));
    }
    this.scene.add(bulbs(lights, 0.2, '#ffe0b0', 2.8));
  }

  /** timber piers for the ferries, with a lamp or two */
  private buildPiers() {
    const lights: Vector3[] = [], posts: Part[] = [];
    for (const p of PIERS) {
      const from = p.side * (RIVER_HALF - 10.5), to = p.side * (RIVER_HALF - 10.5 - PIER_LENGTH), mid = (from + to) / 2;
      this.solid(PIER_LENGTH, 0.5, 9, mid, -0.3, p.z, '#4a382c');
      for (let k = 0; k <= 4; k++) for (const dz of [-4.2, 4.2]) {
        const x = from + ((to - from) * k) / 4;
        posts.push([cyl(0.22, 0.26, 4, x, -1.6, p.z + dz, 7), '#2a201a']);
        if (k % 2 === 0) { posts.push([cyl(0.05, 0.05, 1.1, x, 0.5, p.z + dz, 5), '#1c1c24']); lights.push(new Vector3(x, 1.12, p.z + dz)); }
      }
      // the waiting shed at the landward end
      for (const [dx, dz] of [[-2.2, -2.6], [2.2, -2.6], [-2.2, 2.6], [2.2, 2.6]]) posts.push([box(0.16, 2.8, 0.16, from - p.side * 6 + dx, 1.35, p.z + dz), '#2a3a34']);
      posts.push([box(5.2, 0.2, 6.2, from - p.side * 6, 2.85, p.z), '#1e3a30'], [box(3.6, 0.06, 0.2, from - p.side * 6, 2.72, p.z), '#ffe0b0', 2.4]);
    }
    const mesh = new Mesh(paint(posts), this.propMat);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.scene.add(bulbs(lights, 0.14, '#ffd090', 3));
  }

  private buildRail() {
    const zLen = HALF_Z * 2 - 40;
    this.solid(10, 1, zLen, RAIL_X, RAIL_Y - 0.5, 0, '#2a2c34');
    for (let z = -zLen / 2 + 10; z < zLen / 2; z += 20) {
      for (const dx of [-4.2, 4.2]) this.solid(0.7, RAIL_Y - 1, 0.7, RAIL_X + dx, (RAIL_Y - 1) / 2, z, '#24262e');
    }
    for (const dx of [-1.6, -0.6, 0.6, 1.6]) this.fixed.push({ z: 0, part: [box(0.12, 0.16, zLen, RAIL_X + dx, RAIL_Y + 0.08, 0), '#7a808c'] });
    // station platforms
    for (const z of [-200, 120]) {
      this.solid(4, 1.2, 46, RAIL_X - 7, RAIL_Y - 0.4, z, '#6a6460');
      this.solid(4.6, 0.3, 46, RAIL_X - 7, RAIL_Y + 4.4, z, '#1e4a40');
      for (let k = -18; k <= 18; k += 9) this.solid(0.25, 4.1, 0.25, RAIL_X - 8.4, RAIL_Y + 2.2, z + k, '#24242c');
    }
    const car = paint([[box(3.2, 3, 15, 0, 1.9, 0), '#a8acb8'], [box(3.26, 0.9, 13.6, 0, 2.45, 0), '#101828'],
      ...Array.from({ length: 9 }, (_, k) => [box(3.3, 0.72, 1.05, 0, 2.45, -6 + k * 1.5), '#ffe0ac', 1.2] as Part),
      [box(3.3, 0.22, 15.02, 0, 1.15, 0), '#a83238'], [box(2.9, 0.3, 14.4, 0, 3.55, 0), '#4a4c58']]);
    for (let i = 0; i < 4; i++) {
      const mesh = new Mesh(car, this.propMat);
      mesh.position.z = i * 16;
      mesh.castShadow = true;
      this.train.add(mesh);
    }
    this.train.position.set(RAIL_X, RAIL_Y, -HALF_Z);
    this.scene.add(this.train);
  }

  /** stream fittings in and out around the player and hide what is too far to matter */
  update(dt: number, focus: Vector3) {
    this.trainT += dt * 22;
    const span = HALF_Z * 2 - 100;
    const t = this.trainT % (span * 2);
    this.train.position.z = -HALF_Z + 30 + (t < span ? t : span * 2 - t);
    worldUniforms.uTime.value += dt;
    this.rain.update(dt, focus, this.detailRadius);
    const reach = this.detailRadius / 260;
    const away = (x: number, z: number, half: number) => Math.hypot(Math.max(Math.abs(focus.x - x) - half, 0), Math.max(Math.abs(focus.z - z) - half, 0));
    for (const p of this.patches) {
      const d = away(p.x, p.z, p.half);
      p.object.visible = d < p.range * reach;
      if (p.casters) for (const mesh of p.casters) mesh.castShadow = d < 90;
    }
    let built = 0;
    for (const v of this.views) {
      const d = away(v.sector.cx, v.sector.cz, 80);
      const limit = this.detailRadius + 40;
      if (d < limit && !v.detail && built < 1) { v.detail = this.buildDetail(v.sector); built++; }
      else if (v.detail && d > limit + 90) { this.disposeDetail(v); continue; }
      if (!v.detail) continue;
      v.detail.visible = d < limit + 40;
      for (const o of v.detail.children) {
        const mesh = o as InstancedMesh;
        mesh.visible = d < (RANGE[mesh.userData.kind as PropKind] ?? 400) * reach;
        if (d > 90) mesh.castShadow = false;
        else mesh.castShadow = !!this.styles[mesh.userData.kind as PropKind]?.shadow;
      }
    }
  }

  private disposeDetail(v: SectorView) {
    if (!v.detail) return;
    this.scene.remove(v.detail);
    v.detail.traverse((o) => {
      if (!(o instanceof InstancedMesh)) return;
      if (o.userData.own) o.geometry.dispose();
      o.dispose();
    });
    v.detail = null;
  }

  prewarm(focus: Vector3) {
    for (const v of this.views) {
      if (!v.detail && Math.hypot(v.sector.cx - focus.x, v.sector.cz - focus.z) < this.detailRadius) v.detail = this.buildDetail(v.sector);
    }
    this.update(0, focus);
  }

  get loadedSectors() { return this.views.filter((v) => v.detail).length; }

  /** largest rooftop near a point, used to place missions deterministically */
  roofNear(x: number, z: number, radius = 60): Vector3 {
    let best: Vector3 | null = null, score = -1e9;
    for (const r of this.city.roofs) {
      const d = Math.hypot(r.x - x, r.z - z);
      if (d > radius) continue;
      const s = Math.min(r.w, r.d) * 2 - d * 0.3;
      if (s > score) { score = s; best = new Vector3(r.x, r.y, r.z); }
    }
    return best ?? (radius < 600 ? this.roofNear(x, z, radius * 2) : new Vector3(x, 0, z));
  }
}
