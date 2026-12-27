import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshToonMaterial, PlaneGeometry, Quaternion, Vector3, type Material, type Scene,
} from 'three';
import type { Physics } from '../physics/Physics';
import { Detail } from './detail';
import { Grapple } from '../traversal/Grapple';
import { facadeMaterial, groundMaterial, partMaterial, waterMaterial, worldGradient, worldUniforms } from './materials';
import { beacons, bulbs, lampCones, steam } from './scenery';
import { bakeSunShade } from './sunShade';
import { signAtlas, signRect } from './textures';
import { streetTexture } from './streets';
import { Rain } from './weather';
import { Shores } from './shores';
import { buildBridge } from './bridge';
import { boundary, farCity } from './outskirts';
import { farTree, propStyles, signPlane } from './props';
import { buildScreens } from './screens';
import { box, cyl, paint, type Part } from './vehicles';
import {
  BANK_IN, BRIDGE2_Z, BRIDGE_Y, BRIDGE_Z, HALF_X, HALF_Z, LAND_X, LAND_Z, OUT_N, OUT_X, PIERS, PIER_LENGTH, PITCH, RAIL_X, RAIL_Y, RIVER_HALF, STREET, generateCity, playEdge,
  type Box, type City, type Prop, type PropKind, type Sector,
} from './layout';

interface SectorView { sector: Sector; detail: Group | null }
/** something drawn once and then only shown or hidden by how far off it is */
interface Patch { object: { visible: boolean }; x: number; z: number; half: number; range: number; casters?: InstancedMesh[] }

/** size of the patches the standing city is drawn in */
const REGION = 320;
/** silhouettes that must be seen from across the city */
const LANDMARK = new Set<string>(['column', 'owl', 'arch', 'pediment', 'vine', 'dome', 'mansard', 'orb', 'spire', 'pyramid', 'wedge', 'crane', 'frame', 'copse', 'fountain', 'bandstand', 'pond', 'sawtooth']);
/** how far off the streamed fittings are still worth drawing */
const RANGE: Partial<Record<PropKind, number>> = {
  dentil: 130, hydrant: 110, trash: 130, mailbox: 130, bollard: 100, grate: 80, bikerack: 120, acwin: 150, planter: 160, stoop: 160, cafe: 160,
  bench: 160, kiosk: 200, cart: 180, subway: 180, busstop: 200, stall: 260, balcony: 180, escape: 200, awning: 220, sign: 240, vsign: 320,
  lantern: 300, globe: 300, dumpster: 200, barrier: 180, cone: 130, excavator: 300, railing: 220, meter: 90, alleyfloor: 220, bleachers: 400,
  ac: 260, vent: 200, chimney: 200, skylight: 200, dish: 200, duct: 220, rooflamp: 260,
  signpost: 110, bags: 90, phone: 150, scaffold: 220, ivy: 170, bush: 160, newsbox: 110, clockpost: 200, booth: 300, car: 260, van: 260, lamp: 300, tree: 300, container: 300, portico: 320, clock: 600,
};

/** Owns the standing city: physics colliders, streamed and culled visuals, landmarks. */
export class WorldManager {
  readonly city: City;
  /** everything beyond the walls that a line can take hold of */
  readonly grapple = new Grapple((x, z) => playEdge(x, z).d > -20);
  private rain!: Rain;
  /** ledges, roof clutter and street furniture, made solid around the hero */
  private detail!: Detail;
  private shores!: Shores;
  private barrier!: ReturnType<typeof boundary>;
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
    this.buildBridges();
    this.buildPiers();
    this.buildRail();
    this.buildFixed();
    this.buildScenery();
    this.hookProps();
    this.detail = new Detail(physics, this.city.sectors.flatMap((s) => s.props), this.city.screens, (kind) => this.styles[kind]?.geometry);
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
        for (const [w, h, d, y, off] of this.styles[p.kind]?.stairs ?? []) {
          this.physics.addTurned(p.x + Math.sin(p.rot) * off, p.y + y, p.z + Math.cos(p.rot) * off, w, h, d, p.rot);
        }
        const solid = this.styles[p.kind]?.solid;
        if (!solid) continue;
        const [w, h, d, y] = solid;
        // wall props sit in front of their wall
        const out = p.kind === 'stoop' ? 1.2 : 0;
        this.physics.addTurned(p.x + Math.sin(p.rot) * out, p.y + y * p.sy, p.z + Math.cos(p.rot) * out, w * p.sx, h * p.sy, d * p.sz, p.rot);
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
      this.grapple.addMesh(mesh);
    }
    this.fixed = [];
  }

  /** every standing fitting can take a line, whether or not it is drawn just now */
  private hookProps() {
    // (what lies flat against a wall is left to the wall)
    const flat = new Set<PropKind>(['grate', 'alleyfloor', 'pond', 'cornice', 'dentil', 'band', 'pier', 'acwin', 'ivy', 'vine']);
    /** thin parts, as lengths from foot to head in the prop's own space */
    const WIRES: Partial<Record<PropKind, [number, number, number, number, number, number, number][]>> = {
      lamp: [[0, 0, 0, 0, 6.4, 0, 0.1], [0, 6.6, 0.3, 0, 6.6, 1.5, 0.08]], tree: [[0, 0, 0, 0, 3, 0, 0.2]], lantern: [[0, 0, 0, 0, 4.4, 0, 0.08]],
      signpost: [[0, 0, 0, 0, 3.6, 0, 0.06]], clockpost: [[0, 0, 0, 0, 3.8, 0, 0.1]], rooflamp: [[0, 0, 0, 0, 2.4, 0, 0.06]], antenna: [[0, 0, 0, 0, 16, 0, 0.12]],
      globe: [[0, 0, 0, 0, 3.6, 0, 0.08]], bunting: [[-5, 0, 0, 5, 0, 0, 0.03]], crane: [[0, 64.6, -15, 0, 64.6, 36, 0.3], [0, 62, 0, 0, 71, 0, 0.2], [0, 43, 28, 0, 64, 28, 0.04]],
    };
    const m = new Matrix4(), q = new Quaternion(), pos = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0);
    const a = new Vector3(), b = new Vector3();
    const enter = (p: Prop) => {
      if (flat.has(p.kind)) return;
      const sign = p.kind === 'sign' || p.kind === 'vsign' || p.kind === 'clock';
      const style = sign ? undefined : this.styles[(p.kind === 'tree' && p.variant ? `tree${p.variant}` : p.kind === 'cafe' && p.variant ? 'cafe1' : p.kind) as PropKind];
      if (!sign && !style) return;
      q.setFromAxisAngle(up, p.rot + (p.kind === 'vsign' ? Math.PI / 2 : 0));
      m.compose(pos.set(p.x, p.y, p.z), q, scale.set(p.sx, p.sy, p.sz));
      this.grapple.add(sign ? this.plane : style!.geometry, m);
      for (const [ax, ay, az, bx, by, bz, r] of WIRES[p.kind] ?? []) this.grapple.wire(a.set(ax, ay, az).applyMatrix4(m), b.set(bx, by, bz).applyMatrix4(m), r * p.sx);
    };
    // gathered by squares, each entered when first looked into
    const squares = this.regions(this.city.sectors.flatMap((s) => s.props), 80);
    for (const sq of squares) this.grapple.later(sq.x, sq.z, 40, () => sq.list.forEach(enter));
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
    // the ground runs on far past the boundary to north, east and west
    const inner = BANK_IN, w = OUT_X - inner, d = LAND_Z - OUT_N, cz = (LAND_Z + OUT_N) / 2;
    const mat = groundMaterial(PITCH, STREET, RIVER_HALF, HALF_Z, this.city.zones, streetTexture());
    const stone = new MeshToonMaterial({ color: '#5a524c', gradientMap: worldGradient() });
    for (const s of [-1, 1]) {
      const ground = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
      ground.position.set(s * (inner + w / 2), 0, cz);
      ground.receiveShadow = true;
      this.scene.add(ground);
      // the collider comes in tiles: one slab the size of the whole bank is too coarse
      // for the character controller, which then sinks into it and sticks
      // only the part one can visit needs to be solid
      const solidW = LAND_X - inner, solidD = LAND_Z * 2;
      const nx = Math.ceil(solidW / 160), nz = Math.ceil(solidD / 160), sx = solidW / nx, sz = solidD / nz;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) this.physics.addBox(s * (inner + sx * (i + 0.5)), -2, -LAND_Z + sz * (j + 0.5), sx, 4, sz);
      const quay = new Mesh(box(3, 5, d), stone);
      quay.position.set(s * (inner + 1.5), -2.55, cz);
      this.scene.add(quay);
    }
    // lamps let into the quay wall just above the water
    const quayLights: Vector3[] = [];
    for (const s of [-1, 1]) for (let z = OUT_N; z <= LAND_Z; z += 13) quayLights.push(new Vector3(s * (BANK_IN - 1.7), -0.6, z));
    this.scene.add(bulbs(quayLights, 0.16, '#ffc478', 2.6));
    const water = new Mesh(new PlaneGeometry(16000, 16000, 1, 1).rotateX(-Math.PI / 2), waterMaterial(RIVER_HALF, HALF_Z, PITCH));
    water.position.y = -3;
    this.scene.add(water);
    for (const chunk of farCity()) {
      const mesh = this.instanceBoxes(chunk, this.unit, 0);
      mesh.castShadow = false;
    }
    this.barrier = boundary(this.scene, this.propMat);
    const before = this.scene.children.length;
    this.shores = new Shores({
      scene: this.scene, physics: this.physics, propMat: this.propMat,
      tree: farTree(), crane: this.styles.crane!.geometry,
      buildings: (boxes) => this.instanceBoxes(boxes, this.unit, 0),
    });
    // the harbour's standing things take a line as they are; what moves is followed
    for (const added of this.scene.children.slice(before)) added.traverse((o) => {
      if (!(o instanceof Mesh) || o.userData.moving) return;
      const mat = o.material as Material;
      // (not buildings, which have colliders, nor glows and washes of light)
      if (mat === this.facade || mat.transparent) return;
      this.grapple.addMesh(o);
    });
    this.shores.hook(this.grapple);
  }

  /** a piece of the standing structures, with a collider to match */
  private solid(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rotZ = 0) {
    this.fixed.push({ z, part: [box(w, h, d).rotateZ(rotZ).translate(x, y, z), color] });
    this.physics.addBox(x, y, z, w, h, d, rotZ);
  }

  /** the two crossings of the river, and the long ones out to the far shores */
  private buildBridges() {
    const lights: Vector3[] = [];
    const out = { physics: this.physics, part: (part: Part, z: number) => this.fixed.push({ z, part }), lights, wire: (a: Vector3, b: Vector3, r: number) => this.grapple.wire(a, b, r) };
    const near = { deck: BRIDGE_Y, half: RIVER_HALF + 6, width: 14, tower: 44, top: 79, ramp: 70, anchor: 118, axis: 'x' as const };
    buildBridge({ ...near, x: 0, z: BRIDGE_Z }, out);
    buildBridge({ ...near, x: 0, z: BRIDGE2_Z, steel: true }, out);
    // and two more upriver, out past the boundary
    for (const z of [-HALF_Z - 330, -HALF_Z - 820]) buildBridge({ ...near, x: 0, z, steel: z < -HALF_Z - 500 }, out);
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
    this.grapple.addMesh(mesh);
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
      this.grapple.mesh(mesh);
    }
    this.train.position.set(RAIL_X, RAIL_Y, -HALF_Z);
    this.scene.add(this.train);
  }

  /** stream fittings in and out around the player and hide what is too far to matter */
  /** make the small things solid around a point, ahead of anything that moves there */
  solidify(at: Vector3, vel?: Vector3, eye?: Vector3, look?: Vector3) {
    this.detail.update(at.x, at.z, vel?.x, vel?.z, eye && look && { x: eye.x, z: eye.z, dx: look.x, dz: look.z });
  }

  update(dt: number, focus: Vector3) {
    this.trainT += dt * 22;
    const span = HALF_Z * 2 - 100;
    const t = this.trainT % (span * 2);
    this.train.position.z = -HALF_Z + 30 + (t < span ? t : span * 2 - t);
    worldUniforms.uTime.value += dt;
    this.rain.update(dt, focus, this.detailRadius);
    this.shores.update(dt, focus);
    this.barrier.update(focus);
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
