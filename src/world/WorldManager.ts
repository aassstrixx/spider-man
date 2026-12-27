// Owns the standing city. Geography comes from the cooked map data (call
// loadCity() first). Walls, roofs, streets and water are built once, in patches
// culled by distance; round the hero each chunk is dressed with its parapets,
// furniture, cars and trees, and made solid.
import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  OctahedronGeometry, PlaneGeometry, Quaternion, Vector3, type Material, type Scene,
} from 'three';
import type { Physics } from '../physics/Physics';
import { Grapple } from '../traversal/Grapple';
import type { MapSource } from '../ui/mapData';
import { buildBridge } from './bridge';
import { Crowd, lean, type Piece, type Placed } from './crowd';
import { Harbour } from './boats';
import { parkFill, parkGround, parkSolids, parkSquares, parkWall, parkWater } from './city/park';
import { Quads, roofAt, shellGeometry, trim } from './city/buildings';
import { buildingsNear, CHUNK, chunksNear, data, inRing, onLand, ringArea, type CityChunk } from './city/data';
import { dressChunk, roofSpot, kerbs } from './city/dress';
import { frontage } from './city/frontage';
import { plantChunk, type Planting } from './city/greenery';
import { landSheet, parkSheet, pierWorks, quaySheet, Sheet, streetSheets, surveySheets, WATER_Y } from './city/ground';
import { landmarks } from './city/landmarks';
import { cityMap } from './city/map';
import { Solids } from './city/solid';
import { composeSquare, glowMesh } from './city/boards';
import { signage, standLegs } from './city/signage';
import { buildSquare, inSquare } from './city/square';
import { Detail } from './detail';
import { streetModels } from './streetModels';
import { signal, signalClock } from './traffic';
import type { Signal } from './city/dress';
import { BOUNDARY, districtAt, inPark, playEdge, type Box, type City, type Prop, type PropKind, type Spot } from './layout';
import { cityGroundMaterial, facadeMaterial, partMaterial, Surface, waterMaterial, worldUniforms } from './materials';
import { propStyles, signPlane } from './props';
import { NightLights } from './nightLights';
import { bulbs, lampCones } from './scenery';
import { buildScreens } from './screens';
import { bakeSunShade } from './sunShade';
import { signAtlas, signRect } from './textures';
import { Fleet, NEAR_CAR, vehicles, type VehicleName } from './vehicleModels';
import { paint, type Part } from './vehicles';
import { Rain } from './weather';

/** side of the patches the standing city is drawn in: two chunks */
const TILE = CHUNK * 2;
/** how far off the dressed fittings are still worth drawing */
const RANGE: Partial<Record<PropKind, number>> = {
  hydrant: 90, trash: 110, mailbox: 110, bollard: 90, grate: 80, bikerack: 100, bench: 130, cart: 160, subway: 160, busstop: 180,
  meter: 80, newsbox: 90, bags: 80, phone: 130, lamp: 260, car: 300, van: 300, tree: 420, ac: 240, vent: 200, chimney: 200,
  skylight: 200, duct: 220, bulkhead: 420, water: 800, antenna: 900, sign: 210, vsign: 230, awning: 190, stoop: 140, escape: 260,
  signal: 230, treepit: 80, flag: 220, clockpost: 220, planter: 130, cafe: 140, barrier: 110, cone: 80, kiosk: 170,
  shop_a: 150, shop_b: 140, shop_c: 140, shop_d: 150, fruitstand: 100, flowerstand: 90, halal: 160, menuboard: 70, hatch: 80, shed: 240,
  areaway: 90, binstore: 90, playset: 260, swings: 200, bike: 80, bikedock: 120, pipes: 90, litter: 42, freight: 90,
  shrub: 95, yew: 120, hedge: 90, bed: 65, bedwild: 70, ivywall: 150, planterbox: 95, vegbed: 90, reeds: 120, rock: 220,
};
/** what has leaves, drawn with the foliage material */
const LEAFY = new Set<PropKind>(['tree', 'shrub', 'yew', 'hedge', 'bed', 'bedwild', 'ivywall', 'planterbox', 'vegbed', 'reeds']);
/** small things that are many: gathered in hundred-metre squares and dropped with distance */
const PLANTS: PropKind[] = ['shrub', 'yew', 'hedge', 'bed', 'bedwild', 'ivywall', 'planterbox', 'vegbed', 'reeds', 'rock'];
/** what stands along the shop fronts */
const KIT: PropKind[] = ['shop_a', 'shop_b', 'shop_c', 'shop_d', 'fruitstand', 'flowerstand', 'halal', 'menuboard', 'hatch', 'shed', 'bike', 'bikedock', 'pipes', 'litter', 'freight', 'areaway', 'binstore', 'playset', 'swings'];
const SMALL = new Set<PropKind>([...PLANTS, ...KIT]);
/** of those, what a line may still take hold of */
const HOLDS = new Set<PropKind>(['shed', 'halal']);
/** how far off yards, courts and verges are given their grass and trees (the census's trees stand everywhere) */
const PLANTED = 1300;
/** side of the squares the crowns of the trees are drawn in, and how far off trees are still drawn leaf by leaf */
const CANOPY = 200;
const LEAF_RANGE = 130;
const CANOPIES = ['#3f7236', '#4a7c34', '#55863a', '#37663a', '#5e8434', '#2f5c38'];
/** roughly how far the city is drawn, by quality */
const VIEW = { low: 1700, medium: 2800, high: 3900 };

interface Tile { x: number; z: number; meshes: Mesh[]; shell: Mesh }
interface Near {
  group: Group;
  trim: Mesh | null;
  items: object[];
  spots: Spot[];
  lamps: Mesh | null;
  unhook: () => void;
  cars: Parked[];
  signals: Signal[];
}
interface Parked { model: VehicleName; matrix: Matrix4; color: Color; x: number; z: number }

/** a tree seen from afar: a lumpy crown of a few faces, lit and snowed on like leaves */
function crownGeometry(lumps: 1 | 2) {
  const big: Part = [new OctahedronGeometry(lumps > 1 ? 1.9 : 2.1, 0).scale(1, 1.05, 1).translate(0.15, lumps > 1 ? 4.5 : 4.2, 0.1), '#ffffff', -0.4];
  const g = paint(lumps > 1 ? [big, [new OctahedronGeometry(1.35, 0).rotateY(0.8).translate(-0.7, 3.8, -0.5), '#d8d8d8', -0.4]] : [big]);
  // (x below zero: the solid heart of a crown, painted by its own place)
  const leaf = new Float32Array(g.attributes.position.count * 2);
  for (let i = 0; i < leaf.length; i += 2) leaf[i] = -1;
  g.setAttribute('aLeaf', new BufferAttribute(leaf, 2));
  return g;
}

/** a tree as seen from afar: where, how big (k) and how broad for its height (w) */
interface Crowned { x: number; y: number; z: number; k: number; w: number }

function crownMaterial(leafAt: { value: Vector3 }) {
  const m = partMaterial(), compile = m.onBeforeCompile.bind(m), key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, renderer) => {
    compile(s, renderer);
    s.uniforms.uLeafAt = leafAt;
    s.vertexShader = 'uniform vec3 uLeafAt;\n' + s.vertexShader.replace('#include <project_vertex>', `#ifdef USE_INSTANCING
      if (length(max(abs(uLeafAt.xy - (floor(instanceMatrix[3].xz / ${CANOPY}.0) + 0.5) * ${CANOPY}.0) - ${CANOPY / 2}.0, 0.0)) < uLeafAt.z) transformed = vec3(0.0);
      #endif
      #include <project_vertex>`);
  };
  m.customProgramCacheKey = () => `${key()}|crown`;
  return m;
}

/** distance from a point to a square of given half size */
const away = (px: number, pz: number, x: number, z: number, half: number) => Math.hypot(Math.max(Math.abs(px - x) - half, 0), Math.max(Math.abs(pz - z) - half, 0));

export class WorldManager {
  readonly city: City & { map: MapSource };
  /** everything besides walls and roofs that a line can take hold of */
  readonly grapple = new Grapple((x, z) => playEdge(x, z).d > -20);
  private rain: Rain;
  private detail: Detail;
  private solids: Solids;
  private styles = propStyles();
  private facade = facadeMaterial(true);
  private propMat = partMaterial();
  /** where leaves are drawn: x, z and how far */
  private leafAt = { value: new Vector3(1e9, 1e9, 0) };
  /** the same for trees near at hand, whose leaves are cut out of their cards */
  private treeMat = partMaterial(true);
  private signMat: MeshBasicMaterial;
  private plane = signPlane();
  private ground = [0, 1, 2, 3, 4].map((layer) => cityGroundMaterial(layer));
  private tiles: Tile[] = [];
  /** the crowns seen from afar, one mesh to a square of the city */
  private canopy = new Map<CityChunk, { mesh: InstancedMesh | null; trees: Crowned[]; /** in the great park: seen from further off */ wood: boolean }>();
  /** like propMat, but folds away the crowns of squares where the trees stand in full leaf */
  private crownMat = crownMaterial(this.leafAt);
  /** grass and walks laid over bare ground, by square */
  private turf: { x: number; z: number; meshes: Mesh[] }[] = [];
  private grown = new Set<CityChunk>();
  private waiting: CityChunk[] = [];
  private tendedAt = new Vector3(1e9, 0, 1e9);
  /** the planting of the squares last asked about: working one out takes some milliseconds */
  private planted = new Map<CityChunk, Planting>();
  /** the square being dressed, a step or two each frame */
  private job: { chunk: CityChunk; steps: Generator<void, void> } | null = null;
  private crown = crownGeometry(2);
  private crownFar = crownGeometry(1);
  private near = new Map<CityChunk, Near>();
  /** the small fittings of the dressed squares, one batch to a material: those that cast shadows, the rest, the leaved */
  private crowds!: Record<'shaded' | 'plain' | 'leafy', Crowd>;
  private pinned = new Set<CityChunk>();
  private screenGroups: { x: number; z: number; group: Group }[] = [];
  private squareProps: Group | null = null;
  private fleet: Fleet;
  /** whoever drives on the streets adds their cars to each frame */
  traffic: ((fleet: Fleet) => void) | null = null;
  detailRadius = 260;
  /** what stands in for each kind of tree further off */
  private treeFar = new Map<BufferGeometry, BufferGeometry>();
  /** the lit lens of each signal head nearby */
  private lenses = new InstancedMesh(new CircleGeometry(0.108, 10).rotateY(Math.PI / 2), new MeshBasicMaterial(), 640);

  readonly harbour: Harbour;
  private nightLights!: NightLights;

  constructor(private scene: Scene, private physics: Physics) {
    this.signMat = new MeshBasicMaterial({ map: signAtlas(), color: new Color(1.08, 1.08, 1.08), side: DoubleSide, alphaTest: 0.35 });
    this.signMat.onBeforeCompile = (s) => {
      s.vertexShader = 'attribute vec4 aCell;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n  vMapUv = aCell.xy + uv * aCell.zw;\n#endif');
    };
    this.solids = new Solids(physics);
    this.crowds = { shaded: new Crowd(this.propMat), plain: new Crowd(this.propMat), leafy: new Crowd(this.treeMat) };
    for (const [name, crowd] of Object.entries(this.crowds)) {
      crowd.castShadow = name === 'shaded';
      crowd.receiveShadow = true;
      scene.add(crowd);
    }
    this.fleet = new Fleet(scene, this.propMat);
    // (what a line takes hold of, on a parked car)
    this.styles.car = { geometry: vehicles.sedan.near.body, shadow: true };
    this.styles.van = { geometry: vehicles.van.near.body, shadow: true };
    // the Blender-built trees and furniture take the place of the plain ones
    const table = this.styles as Partial<Record<string, { geometry: BufferGeometry; shadow?: boolean; solid?: number[] }>>;
    const shaded = new Set(['tree', 'tree1', 'tree2', 'lamp', 'signal', 'cart', 'busstop', 'kiosk', 'cafe', 'planter', 'subway', 'clockpost', 'flag', 'mailbox']);
    for (const [name, geometry] of streetModels) table[name] = { ...table[name], geometry, shadow: shaded.has(name) };
    table.cafe1 = table.cafe;
    for (const name of ['tree', 'tree1', 'tree2', 'tree3', 'tree4', 'shrub', 'yew', 'hedge']) this.treeFar.set(table[name]!.geometry, streetModels.get(`${name}_far`)!);
    table.kiosk!.solid = [3.1, 2.6, 1.7, 1.3];
    scene.add(this.lenses);
    this.lenses.frustumCulled = false;
    this.detail = new Detail(physics, this.styles);
    this.city = {
      roofs: [], spots: [], screens: [], stops: [], doors: [],
      zones: data.index.parks.filter((p) => p.rings[0]).map((p) => {
        const xs = p.rings[0].map((q) => q[0]), zs = p.rings[0].map((q) => q[1]);
        return { kind: 'park' as const, name: p.name, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
      }),
      start: this.findStart(),
      map: null as unknown as MapSource,
    };
    this.findRoofs();
    this.buildGround();
    this.buildTiles();
    this.buildBridges();
    this.buildScreens();
    this.buildTimesSquare();
    this.buildLandmarks();
    this.harbour = new Harbour(scene, this.propMat, physics, this.grapple);
    this.city.map = cityMap();
    this.standTrees();
    this.waiting = [...data.chunks];
    this.rain = new Rain(scene, physics);
    bakeSunShade(this.city.start.x, this.city.start.z);
    physics.step();
  }

  // ---------------------------------------------------------------- the start

  /** the top of a tall building at the north end of the square, facing down it */
  private findStart(): City['start'] {
    let best: { x: number; y: number; z: number; yaw: number } | null = null, score = -Infinity;
    for (const b of buildingsNear(0, -80, 180)) {
      if (b.h < 45 || b.h > 190 || Math.abs(b.x) > 130) continue;
      // a place to stand near the edge that looks down the square
      const tx = -b.x, tz = 140 - b.z, far = Math.hypot(tx, tz) || 1;
      let at: [number, number] | null = null;
      for (let d = 0; d < 60; d += 1) {
        const x = b.x + (tx / far) * d, z = b.z + (tz / far) * d;
        if (inRing(x, z, b.ring)) at = [x, z];
      }
      if (!at) continue;
      const x = at[0] - (tx / far) * 1.6, z = at[1] - (tz / far) * 1.6;
      if (!inRing(x, z, b.ring)) continue;
      // and an open view from it: nothing near as high between him and the square
      let open = 0;
      const yaw = Math.atan2(tx, tz);
      for (const turn of [-0.3, 0, 0.3]) {
        let d = 4;
        for (; d < 220; d += 6) {
          const px = x + Math.sin(yaw + turn) * d, pz = z + Math.cos(yaw + turn) * d;
          if (buildingsNear(px, pz, 0.5).some((o) => o !== b && o.h > b.h - 14 && inRing(px, pz, o.ring))) break;
        }
        open += d;
      }
      const s = open * 0.6 + Math.min(b.h, 110) - Math.abs(at[0]) * 1.2 - Math.abs(at[1] + 120) * 0.3;
      if (s > score) { score = s; best = { x, y: b.h + 0.1, z, yaw }; }
    }
    return best ?? { x: 0, y: 1, z: -40, yaw: 0 };
  }

  private findRoofs() {
    for (const b of buildingsNear(0, 0, 1400)) {
      const w = b.x1 - b.x0, d = b.z1 - b.z0;
      if (b.h < 20 || Math.min(w, d) < 16 || !inRing(b.x, b.z, b.ring)) continue;
      this.city.roofs.push({ x: b.x, y: roofAt(b, b.x, b.z), z: b.z, w, d, district: districtAt(b.x, b.z) });
    }
  }

  /** largest rooftop near a point, used to place missions deterministically */
  roofNear(x: number, z: number, radius = 60): Vector3 {
    let best: Vector3 | null = null, score = -1e9;
    let seed = 1;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const b of buildingsNear(x, z, radius)) {
      if (b.h < 12) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      const s = Math.min(b.x1 - b.x0, b.z1 - b.z0) * 2 - d * 0.3 - Math.max(0, b.h - 160) * 0.3;
      if (s <= score) continue;
      const at = inRing(b.x, b.z, b.ring) ? [b.x, b.z] : roofSpot(b, 2, r);
      if (!at) continue;
      score = s;
      best = new Vector3(at[0], roofAt(b, at[0], at[1]), at[1]);
    }
    return best ?? (radius < 600 ? this.roofNear(x, z, radius * 2) : new Vector3(x, 0, z));
  }

  // ---------------------------------------------------------------- standing city

  private add(sheet: Sheet, layer: number, x?: number, z?: number): Mesh | null {
    if (sheet.empty) return null;
    const mesh = new Mesh(sheet.geometry(), this.ground[layer]);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    if (x !== undefined && z !== undefined) mesh.userData = { x, z };
    this.scene.add(mesh);
    return mesh;
  }

  private buildGround() {
    this.add(landSheet(), 0);
    const quays = quaySheet();
    if (!quays.empty) {
      const material = cityGroundMaterial(0);
      material.side = DoubleSide;
      this.scene.add(new Mesh(quays.geometry(), material));
      for (const sheet of pierWorks()) this.scene.add(new Mesh(sheet.geometry(), material));
    }
    this.add(parkSheet(), 1);
    this.buildCentralPark();
    const water = new Mesh(new PlaneGeometry(40000, 60000, 8, 12).rotateX(-Math.PI / 2), waterMaterial(-1, 1, 80));
    water.position.set(0, WATER_Y, -2000);
    this.scene.add(water);
  }

  private buildTiles() {
    const tiles = new Map<string, CityChunk[]>();
    for (const c of data.chunks) {
      const k = `${Math.floor(c.i / 2)},${Math.floor(c.j / 2)}`;
      (tiles.get(k) ?? tiles.set(k, []).get(k)!).push(c);
    }
    for (const [key, chunks] of tiles) {
      const [i, j] = key.split(',').map(Number);
      const shell = new Mesh(shellGeometry(chunks.flatMap((c) => c.buildings)), this.facade);
      shell.receiveShadow = true;
      shell.matrixAutoUpdate = false;
      this.scene.add(shell);
      const tile: Tile = { x: (i + 0.5) * TILE, z: (j + 0.5) * TILE, meshes: [shell], shell };
      const roads = new Sheet(), paths = new Sheet(), asphalt = new Sheet(), medians = new Sheet(), plazas = new Sheet();
      for (const c of chunks) {
        streetSheets(c, roads, paths, (x, z) => inPark(x, z));
        surveySheets(c, asphalt, medians, plazas);
      }
      // from the bottom up: paths, the roadway, its paint, then what is raised or closed off on top
      for (const mesh of [this.add(paths, 1), this.add(asphalt, 2), this.add(roads, 3), this.add(medians, 4), this.add(plazas, 4)]) if (mesh) tile.meshes.push(mesh);
      this.tiles.push(tile);
    }
  }

  /** the big park: its land, water, wall and the solid ground under them */
  private buildCentralPark() {
    for (const { sheet, layer } of parkGround()) this.add(sheet, layer);
    const lakes = parkWater();
    if (lakes) {
      // (pulled forward past everything laid on the ground, which is pulled forward too)
      const water = waterMaterial(-1, 1, 80);
      water.polygonOffset = true;
      water.polygonOffsetFactor = -6;
      water.polygonOffsetUnits = -24;
      this.scene.add(new Mesh(lakes, water));
    }
    const stone = cityGroundMaterial(0);
    stone.side = DoubleSide;
    this.scene.add(new Mesh(parkWall().geometry(), stone));
    for (const { vertices, indices } of parkSolids()) this.physics.addTrimesh(vertices, indices);
    for (const [i, j] of parkSquares()) data.ensure(i, j);
  }

  private buildBridges() {
    const lights: Vector3[] = [];
    for (const span of data.index.bridges) {
      const parts: Part[] = [];
      const A = span.main / 2 + span.side;
      buildBridge({
        x: span.mid[0], z: span.mid[1], dir: span.dir, deck: span.deck, half: A, width: span.width, tower: span.main / 2,
        top: span.tower, ramp: span.deck / 0.062, anchor: A, steel: span.id !== 'brooklyn', walk: span.id === 'brooklyn',
      }, { physics: this.physics, part: (p) => parts.push(p), lights, wire: (a, b, r) => this.grapple.wire(a, b, r) });
      const mesh = new Mesh(paint(parts), this.propMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.grapple.addMesh(mesh);
    }
    this.scene.add(bulbs(lights, 0.2, '#ffe0b0', 2.8));
    this.nightLights = new NightLights(lights);
    this.scene.add(this.nightLights.group);
  }

  /** lit boards on the walls round the square */
  private buildScreens() {
    const boards = composeSquare();
    this.city.screens = boards.screens;
    if (!boards.screens.length) return;
    this.detail.add([], boards.screens);
    const group = buildScreens(boards.screens);
    this.scene.add(group);
    this.screenGroups.push({ x: 0, z: 0, group });
    const lettering = this.buildProps(boards.signs);
    this.scene.add(lettering);
    this.screenGroups.push({ x: 0, z: 0, group: lettering });
    const canopies = new Mesh(paint(boards.canopies), this.propMat);
    canopies.castShadow = canopies.receiveShadow = true;
    canopies.matrixAutoUpdate = false;
    this.scene.add(canopies);
    this.grapple.addMesh(canopies);
    this.scene.add(glowMesh(boards.glows));
  }

  /** the islands, stairs, statues and fittings of the square */
  private buildTimesSquare() {
    const square = buildSquare(this.physics);
    this.add(square.paving, 3);
    const mesh = new Mesh(square.solid, this.propMat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    this.grapple.addMesh(mesh);
    const group = this.buildProps(square.props);
    this.place(group);
    this.scene.add(group);
    this.detail.add(square.props);
    this.hook(square.props);
    this.squareProps = group;
    this.city.spots.push(...square.spots);
  }

  /** the modelled landmarks: seen from across the city, solid and catching lines */
  private buildLandmarks() {
    for (const mark of landmarks.list) {
      for (const [geometry, material] of [[mark.walls, this.facade], [mark.paint, this.propMat]] as const) {
        if (!geometry) continue;
        const mesh = new Mesh(geometry, material);
        mesh.name = `landmark:${mark.id}`;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.scene.add(mesh);
        this.grapple.addMesh(mesh);
      }
    }
    for (const hull of landmarks.hulls) this.physics.addHull(hull);
  }

  // ---------------------------------------------------------------- dressing

  /** instance a list of props, one mesh per look */
  private buildProps(props: Prop[]): Group {
    const g = new Group();
    const groups = new Map<string, Prop[]>();
    // signs and trees have meshes of their own; all else goes into the batches (see place)
    const pieces: [keyof WorldManager['crowds'], Piece][] = (g.userData.pieces = []);
    for (const p of props) {
      // (trees are gathered in hundred-metre squares too, so that only those close by are drawn in full leaf)
      const square = (side = 100) => `@${Math.floor(p.x / side)},${Math.floor(p.z / side)}`;
      const key = p.kind === 'sign' || p.kind === 'vsign' || p.kind === 'clock' ? 'signs:' + p.kind
        : p.kind === 'tree' ? `tree${p.variant || ''}${square()}` : null;
      if (!key) {
        const piece = this.piece(p);
        if (piece) pieces.push(piece);
        continue;
      }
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
      mesh.matrixAutoUpdate = false;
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
        const mesh = inst(geo, this.signMat, list.map((p) => ({ ...p, color: undefined })), kind === 'vsign' ? Math.PI / 2 : 0);
        mesh.userData = { kind, own: true };
        continue;
      }
      const style = this.styles[key.split('@')[0] as PropKind];
      if (!style) continue;
      const mesh = inst(style.geometry, LEAFY.has(kind) ? this.treeMat : this.propMat, list);
      mesh.castShadow = !!style.shadow;
      mesh.receiveShadow = true;
      mesh.userData = { kind };
      // (a tree's crown stands in for it from far off, square by square)
      if (kind === 'tree') mesh.userData.cell = `${Math.floor(list[0].x / CANOPY)},${Math.floor(list[0].z / CANOPY)}`;
    }
    return g;
  }

  /** a fitting as a piece of one of the batches */
  private piece(p: Prop): [keyof WorldManager['crowds'], Piece] | null {
    const style = this.styles[p.kind === 'cafe' && p.variant ? 'cafe1' : p.kind];
    if (!style) return null;
    const leaved = LEAFY.has(p.kind), simple = this.treeFar.get(style.geometry);
    const matrix = new Matrix4().compose(new Vector3(p.x, p.y, p.z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), p.rot), new Vector3(p.sx, p.sy, p.sz));
    // (a range is from the thing itself, a little beyond the old one that went by its whole square)
    const range = (RANGE[p.kind] ?? 300) + (SMALL.has(p.kind) ? 30 : 100);
    return [leaved ? 'leafy' : style.shadow ? 'shaded' : 'plain',
      { geometry: style.geometry, plain: simple ?? (leaved ? undefined : lean(style.geometry)), matrix, color: p.color, range, swap: simple ? 30 : p.kind === 'cafe' ? 34 : 48 }];
  }

  /** hand a group's pieces to the batches; take them back with unplace */
  private place(group: Group) {
    const placed: Record<string, Placed[]> = { shaded: [], plain: [], leafy: [] };
    for (const [name, piece] of group.userData.pieces as [keyof WorldManager['crowds'], Piece][]) placed[name].push(this.crowds[name].place(piece));
    group.userData.pieces = [];
    group.userData.placed = placed;
  }

  private unplace(group: Group) {
    for (const [name, list] of Object.entries((group.userData.placed ?? {}) as Record<keyof WorldManager['crowds'], Placed[]>)) this.crowds[name as keyof WorldManager['crowds']].take(list);
  }

  private hook(props: Prop[]) {
    /** thin parts, as lengths from foot to head in the prop's own space */
    const WIRES: Partial<Record<PropKind, [number, number, number, number, number, number, number][]>> = {
      lamp: [[0, 0, 0, 0, 6.4, 0, 0.1], [0, 6.6, 0.3, 0, 6.6, 1.5, 0.08]], tree: [[0, 0, 0, 0, 3, 0, 0.2]], antenna: [[0, 0, 0, 0, 16, 0, 0.12]],
    };
    // (a line takes no hold of a bush or a flower)
    const flat = new Set<PropKind>(['grate', 'bags', 'skylight', ...[...SMALL].filter((k) => !HOLDS.has(k))]);
    const m = new Matrix4(), q = new Quaternion(), pos = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0);
    const a = new Vector3(), b = new Vector3();
    const enter = (p: Prop) => {
      if (flat.has(p.kind)) return;
      const style = this.styles[(p.kind === 'tree' && p.variant ? `tree${p.variant}` : p.kind) as PropKind];
      if (!style) return;
      q.setFromAxisAngle(up, p.rot);
      m.compose(pos.set(p.x, p.y, p.z), q, scale.set(p.sx, p.sy, p.sz));
      this.grapple.add(style.geometry, m);
      for (const [ax, ay, az, bx, by, bz, r] of WIRES[p.kind] ?? []) this.grapple.wire(a.set(ax, ay, az).applyMatrix4(m), b.set(bx, by, bz).applyMatrix4(m), r * p.sx);
    };
    // gathered by squares, each entered when a line first looks that way
    const squares = new Map<string, Prop[]>();
    for (const p of props) {
      const k = `${Math.floor(p.x / 80)},${Math.floor(p.z / 80)}`;
      (squares.get(k) ?? squares.set(k, []).get(k)!).push(p);
    }
    for (const [k, list] of squares) {
      const [i, j] = k.split(',').map(Number);
      this.grapple.later((i + 0.5) * 80, (j + 0.5) * 80, 40, () => list.forEach(enter));
    }
  }

  private lightSignals(focus: Vector3) {
    const m = new Matrix4(), q = new Quaternion(), one = new Vector3(1, 1, 1), at = new Vector3(), up = new Vector3(0, 1, 0);
    const colours = [new Color(3.2, 0.25, 0.18), new Color(3, 1.9, 0.2), new Color(0.3, 2.8, 1.3)];
    let n = 0;
    for (const chunk of this.near.values()) {
      for (const s of chunk.signals) {
        if (n + 2 > 640 || Math.abs(s.px - focus.x) > 180 || Math.abs(s.pz - focus.z) > 180) continue;
        const state = signal(signalClock.t, s.x, s.z, s.avenue);
        const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
        q.setFromAxisAngle(up, s.yaw);
        for (const [y, z] of [[4.97, 3.45], [3.39, 0.24]]) {
          // (red on top, amber, green below)
          m.compose(at.set(s.px + 0.165 * c + z * sn, y + (2 - state) * 0.3, s.pz - 0.165 * sn + z * c), q, one);
          this.lenses.setMatrixAt(n, m);
          this.lenses.setColorAt(n++, colours[state]);
        }
      }
    }
    this.lenses.count = n;
    this.lenses.instanceMatrix.needsUpdate = true;
    if (this.lenses.instanceColor) this.lenses.instanceColor.needsUpdate = true;
  }

  /** cars are not built into their chunk: the fleet draws them all */
  private park(props: Prop[]): Parked[] {
    const up = new Vector3(0, 1, 0), q = new Quaternion(), one = new Vector3(1, 1, 1);
    return props.filter((p) => p.kind === 'car' || p.kind === 'van').map((p) => ({
      model: p.kind === 'van' ? 'van' as const : p.variant === 1 ? 'taxi' as const : p.variant === 2 ? 'suv' as const : 'sedan' as const,
      matrix: new Matrix4().compose(new Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.rot), one),
      color: new Color(p.color ?? '#ffffff'), x: p.x, z: p.z,
    }));
  }

  /** dress a square at once */
  private dress(chunk: CityChunk) {
    if (this.job?.chunk === chunk) this.finishJob();
    else for (const _ of this.dressing(chunk));
  }

  private finishJob() {
    if (!this.job) return;
    while (!this.job.steps.next().done);
    this.job = null;
  }

  /**
   * Dressing a square, in steps small enough to be spread over several frames of
   * flight. Nothing shows until the last step, when it all comes in together.
   */
  private *dressing(chunk: CityChunk): Generator<void, void> {
    const { props, spots, signals } = dressChunk(chunk, inSquare);
    const green = parkFill(chunk.i, chunk.j);
    if (green) {
      for (const p of green.props) props.push(p);
      for (const s of green.spots) spots.push(s);
    }
    yield;
    const fronts = frontage(chunk);
    for (const p of fronts.props) props.push(p);
    for (const s of fronts.spots) spots.push(s);
    yield;
    const planting = this.grow(chunk);
    // (not one at a time through push(...): there can be thousands)
    for (const p of planting.props) props.push(p);
    for (const s of planting.spots) spots.push(s);
    yield;

    const q = new Quads();
    for (let i = 0; i < chunk.buildings.length; i++) {
      trim(q, chunk.buildings[i]);
      if (i % 30 === 29) yield;
    }
    yield;
    kerbs(q, chunk);
    yield;
    // shop signs hang with the other props; painted walls and roof boards are screens
    const street = signage(chunk);
    standLegs(q, street.legs);
    const boards = street.screens.length ? buildScreens(street.screens) : null;
    for (const p of street.props) props.push(p);
    yield;
    const group = this.buildProps(props.filter((p) => p.kind !== 'car' && p.kind !== 'van'));
    yield;

    // ---- everything is ready: into the city with it
    let edges: Mesh | null = null;
    if (!q.empty) {
      edges = new Mesh(q.geometry(), this.propMat);
      edges.castShadow = edges.receiveShadow = true;
      edges.matrixAutoUpdate = false;
      this.scene.add(edges);
    }
    this.scene.add(group);
    this.place(group);
    if (boards) group.add(...boards.children);
    const lampAt = props.filter((p) => p.kind === 'lamp').map((p) => ({ x: p.x + Math.sin(p.rot) * 1.5, y: 6.2, z: p.z + Math.cos(p.rot) * 1.5 }));
    const lamps = lampAt.length ? lampCones(lampAt) : null;
    if (lamps) this.scene.add(lamps);
    const items = this.detail.add(props, street.screens.filter((s) => s.mode !== 'paint'));
    const unhook = this.grapple.scope(() => this.hook(props));
    this.near.set(chunk, { group, trim: edges, items, spots, lamps, unhook, cars: this.park(props), signals });
    this.city.spots.push(...spots);
  }

  private undress(chunk: CityChunk) {
    const n = this.near.get(chunk)!;
    this.scene.remove(n.group);
    this.unplace(n.group);
    n.group.traverse((o) => {
      if (!(o instanceof InstancedMesh)) return;
      if (o.userData.own) o.geometry.dispose();
      o.dispose();
    });
    if (n.trim) { this.scene.remove(n.trim); n.trim.geometry.dispose(); }
    if (n.lamps) { this.scene.remove(n.lamps); n.lamps.geometry.dispose(); }
    this.detail.remove(n.items);
    n.unhook();
    const gone = new Set(n.spots);
    this.city.spots = this.city.spots.filter((s) => !gone.has(s));
    this.near.delete(chunk);
  }

  // ---------------------------------------------------------------- per frame

  /** make things solid around a point, ahead of anything that moves there */
  solidify(at: Vector3, vel?: Vector3, eye?: Vector3, look?: Vector3, all = false) {
    const sight = eye && look && { x: eye.x, z: eye.z, dx: look.x, dz: look.z };
    this.solids.update(at.x, at.z, vel?.x, vel?.z, sight, all);
    this.detail.update(at.x, at.z, vel?.x, vel?.z, sight);
  }

  /** `budget` is how many squares may be dressed outright; a single frame gives one a few milliseconds */
  private stream(focus: Vector3, budget: number) {
    const reach = this.detailRadius * 0.9;
    const want: [number, CityChunk][] = [];
    for (let i = Math.floor((focus.x - reach) / CHUNK); i <= Math.floor((focus.x + reach) / CHUNK); i++) {
      for (let j = Math.floor((focus.z - reach) / CHUNK); j <= Math.floor((focus.z + reach) / CHUNK); j++) {
        const c = data.chunk(i, j);
        if (!c || this.near.has(c)) continue;
        const d = away(focus.x, focus.z, c.x, c.z, CHUNK / 2);
        if (d < reach) want.push([d, c]);
      }
    }
    want.sort((a, b) => a[0] - b[0]);
    if (budget > 1) {
      for (const [, c] of want.slice(0, budget)) this.dress(c);
      this.tend(focus, 40);
    } else if (this.job || want.length) {
      // (what is left behind before it is done is dropped)
      if (this.job && away(focus.x, focus.z, this.job.chunk.x, this.job.chunk.z, CHUNK / 2) > reach + 130) this.job = null;
      // ground the hero is all but standing on cannot wait
      if (want.length && want[0][0] < 40) this.dress(want[0][1]);
      else {
        this.job ??= want.length ? { chunk: want[0][1], steps: this.dressing(want[0][1]) } : null;
        const until = performance.now() + 7;
        while (this.job && performance.now() < until) if (this.job.steps.next().done) this.job = null;
      }
    } else this.tend(focus, 4);
    for (const c of this.near.keys()) {
      if (!this.pinned.has(c) && away(focus.x, focus.z, c.x, c.z, CHUNK / 2) > reach + 130) { this.undress(c); break; }
    }
  }

  update(dt: number, focus: Vector3) {
    worldUniforms.uTime.value += dt;
    this.rain.update(dt, focus, this.detailRadius);
    this.harbour.update(dt, focus);
    bakeSunShade(focus.x, focus.z);
    this.stream(focus, 1);
    const k = this.detailRadius / 260;
    for (const crowd of Object.values(this.crowds)) crowd.scaleRange = k;
    const view = this.detailRadius < 200 ? VIEW.low : this.detailRadius < 300 ? VIEW.medium : VIEW.high;
    this.nightLights.update(focus, view, worldUniforms.uNight.value);
    for (const t of this.tiles) {
      const d = away(focus.x, focus.z, t.x, t.z, TILE / 2);
      for (const mesh of t.meshes) mesh.visible = d < view;
      t.shell.castShadow = d < 80;
    }
    for (const [c, n] of this.near) {
      const d = away(focus.x, focus.z, c.x, c.z, CHUNK / 2);
      for (const o of n.group.children) {
        const mesh = o as InstancedMesh, kind = mesh.userData.kind as PropKind;
        mesh.visible = d < (RANGE[kind] ?? 300) * k;
        mesh.castShadow = d < 60 && !!this.styles[kind]?.shadow;
        const s = mesh.boundingSphere;
        const near = s ? Math.hypot(s.center.x - focus.x, s.center.z - focus.z) - s.radius : d;
        if (mesh.userData.cell) {
          const [i, j] = (mesh.userData.cell as string).split(',').map(Number);
          mesh.visible = away(focus.x, focus.z, (i + 0.5) * CANOPY, (j + 0.5) * CANOPY, CANOPY / 2) < LEAF_RANGE * k;
        }
        // trees and bushes in full leaf only close by
        const which = (mesh.userData.model ??= mesh.geometry) as BufferGeometry;
        const plain = this.treeFar.get(which);
        if (plain && s) {
          mesh.geometry = near < (kind === 'tree' ? 45 : 30) ? which : plain;
          mesh.castShadow = near < 45 && kind === 'tree';
        }
      }
      if (n.trim) { n.trim.visible = d < 450 * k; n.trim.castShadow = d < 60; }
      if (n.lamps) n.lamps.visible = d < 120;
    }
    this.fleet.begin();
    const reach = (RANGE.car ?? 300) * k;
    for (const n of this.near.values()) {
      for (const c of n.cars) {
        const d = Math.hypot(c.x - focus.x, c.z - focus.z);
        if (d < reach) this.fleet.draw(c.model, c.matrix, c.color, false, d < NEAR_CAR && focus.y < 60);
      }
    }
    this.traffic?.(this.fleet);
    this.fleet.end();
    this.lightSignals(focus);
    this.leafAt.value.set(focus.x, focus.z, LEAF_RANGE * k);
    for (const [chunk, f] of this.canopy) {
      if (!f.mesh) continue;
      const d = away(focus.x, focus.z, chunk.x, chunk.z, CHUNK / 2);
      f.mesh.visible = d < view * (f.wood ? 1.1 : 0.7);
      f.mesh.material = this.near.has(chunk) ? this.crownMat : this.propMat;
      // (one lump to a tree far off)
      f.mesh.geometry = d < 420 ? this.crown : this.crownFar;
    }
    for (const t of this.turf) {
      const visible = away(focus.x, focus.z, t.x, t.z, CHUNK / 2) < view;
      for (const mesh of t.meshes) mesh.visible = visible;
    }
    if (this.squareProps) {
      const d = away(focus.x, focus.z, 0, -60, 260);
      for (const o of this.squareProps.children) o.visible = d < (RANGE[o.userData.kind as PropKind] ?? 300) * k;
    }
    for (const s of this.screenGroups) s.group.visible = away(focus.x, focus.z, s.x, s.z, 300) < 1500;
  }

  // ---------------------------------------------------------------- what grows

  /** a crown of a few faces for every tree of the census and of the great park, over the whole city from the start */
  private standTrees() {
    for (const chunk of data.chunks) {
      this.crowns(chunk, [
        ...chunk.trees.filter((t) => !inPark(t.x, t.z)).map((t) => ({ x: t.x, y: 0, z: t.z, k: 0.62 + Math.min(t.trunk, 36) / 44, w: 1 })),
        // (the park's crowns as broad as they are close to, so that its woods close over from the air)
        ...(parkFill(chunk.i, chunk.j)?.props ?? []).filter((p) => p.kind === 'tree').map((p) => ({ x: p.x, y: p.y, z: p.z, k: p.sy, w: (p.sx / p.sy) * (p.variant === 1 ? 1.15 : 1.36) })),
      ]);
    }
  }

  /** add trees to a square's far crowns, and build its mesh afresh */
  private crowns(chunk: CityChunk, more: Crowned[]) {
    if (!more.length) return;
    let wood = this.canopy.get(chunk);
    if (!wood) this.canopy.set(chunk, (wood = { mesh: null, trees: [], wood: inPark(chunk.x, chunk.z) }));
    for (const t of more) wood.trees.push(t);
    const mesh = new InstancedMesh(this.crown, this.propMat, wood.trees.length);
    const m = new Matrix4(), c = new Color(), q = new Quaternion(), up = new Vector3(0, 1, 0), at = new Vector3(), size = new Vector3();
    wood.trees.forEach((t, i) => {
      // (a little turned and spread, so that a wood does not look like a crop)
      const turn = (t.x * 12.9 + t.z * 7.3) % 6.283;
      mesh.setMatrixAt(i, m.compose(at.set(t.x, t.y, t.z), q.setFromAxisAngle(up, turn), size.set(t.k * t.w * 1.34, t.k * 1.05, t.k * t.w * 1.34)));
      mesh.setColorAt(i, c.set(CANOPIES[Math.abs(Math.round(t.x * 3 + t.z * 5)) % CANOPIES.length]));
    });
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    if (wood.mesh) { this.scene.remove(wood.mesh); wood.mesh.dispose(); }
    this.scene.add((wood.mesh = mesh));
  }

  /**
   * A square's planting. The first time it is asked for, what lasts of it is laid
   * down: grass over its bare ground, walks in its parks and crowns for the trees
   * beyond the census, to be seen from any distance.
   */
  private grow(chunk: CityChunk): Planting {
    let planting = this.planted.get(chunk);
    if (!planting) {
      planting = plantChunk(chunk);
      this.planted.set(chunk, planting);
      if (this.planted.size > 12) this.planted.delete(this.planted.keys().next().value!);
    }
    if (this.grown.has(chunk)) return planting;
    this.grown.add(chunk);
    const lawns = new Sheet(), walks = new Sheet();
    for (const [x0, z0, x1, z1] of planting.lawns) lawns.fill([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], 0, Surface.Lawn, 1e4);
    for (const w of planting.walks) walks.ribbon(w.line, w.width, 0.012, [Surface.Path, 1, 4, 0]);
    const meshes: Mesh[] = [];
    for (const sheet of [lawns, walks]) {
      const mesh = this.add(sheet, 1);
      if (mesh) meshes.push(mesh);
    }
    if (meshes.length) this.turf.push({ x: chunk.x, z: chunk.z, meshes });
    this.crowns(chunk, planting.props.filter((p) => p.kind === 'tree').map((p) => ({ x: p.x, y: p.y, z: p.z, k: p.sy, w: p.variant === 1 ? 0.8 : 1 })));
    return planting;
  }

  /** grow what is wanted next round a point, out to the middle distance, for as long as `budget` milliseconds allows */
  private tend(focus: Vector3, budget: number) {
    if (!this.waiting.length) return;
    if (Math.hypot(focus.x - this.tendedAt.x, focus.z - this.tendedAt.z) > 150) {
      this.tendedAt.copy(focus);
      // (furthest first, so that the next one is at the end of the list)
      this.waiting.sort((a, b) => Math.hypot(b.x - focus.x, b.z - focus.z) - Math.hypot(a.x - focus.x, a.z - focus.z));
    }
    const until = performance.now() + budget;
    do {
      const c = this.waiting[this.waiting.length - 1];
      if (!c || Math.hypot(c.x - focus.x, c.z - focus.z) > PLANTED) return;
      this.waiting.pop();
      if (!this.grown.has(c)) this.grow(c);
    } while (performance.now() < until);
  }

  /** everything round a point, at once: for when the hero is put somewhere new */
  prewarm(focus: Vector3) {
    this.stream(focus, 99);
    this.solidify(focus, undefined, undefined, undefined, true);
    this.update(0, focus);
  }

  // ---------------------------------------------------------------- for tests

  /** dress and make solid a whole neighbourhood, and keep it so */
  pin(x: number, z: number, reach: number) {
    for (const c of chunksNear(x, z, reach)) {
      this.pinned.add(c);
      if (!this.near.has(c)) this.dress(c);
    }
    this.solids.pin(x, z, reach);
    this.detail.pin(x, z, reach);
    this.physics.step();
  }

  /** the near-rectangular buildings round a point, as boxes */
  boxesNear(x: number, z: number, reach: number): Box[] {
    const out: Box[] = [];
    for (const b of buildingsNear(x, z, reach)) {
      const w = b.x1 - b.x0, d = b.z1 - b.z0;
      if (Math.abs(ringArea(b.ring)) > w * d * 0.94) out.push({ x: b.x, z: b.z, y0: 0, w, h: b.h, d, style: 0, color: '#888888', seed: b.seed / 255 });
    }
    return out;
  }

  /** the fittings dressed round a point */
  propsNear(x: number, z: number, reach: number): Prop[] {
    const out: Prop[] = [];
    for (const c of chunksNear(x, z, reach)) {
      for (const p of dressChunk(c, inSquare).props) if (Math.abs(p.x - x) < reach && Math.abs(p.z - z) < reach) out.push(p);
    }
    return out;
  }

  /** how many chunks are dressed just now */
  get loadedSectors() { return this.near.size; }
  get colliderCount() { return this.solids.colliders; }

  /** whether a point stands over dry land */
  dry(x: number, z: number) { return onLand(x, z); }
  get line() { return BOUNDARY; }
}
