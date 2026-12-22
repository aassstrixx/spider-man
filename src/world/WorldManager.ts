import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, FrontSide, Group,
  InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, PlaneGeometry,
  Quaternion, Vector3, type Material, type Scene, type Side,
} from 'three';
import type { Physics } from '../physics/Physics';
import { rng } from '../core/math';
import { facadeMaterial, groundMaterial, partMaterial, waterMaterial, worldGradient, worldUniforms } from './materials';
import { beacons, bulbs, lampCones, steam } from './scenery';
import { bakeSunShade } from './sunShade';
import { MOOD } from './palette';
import { billboardTexture, shopTexture, neonTexture, clockTexture, AD_COUNT, SHOP_COUNT, NEON_COUNT } from './textures';
import { propStyles, signPlane } from './props';
import { box, cyl, paint } from './vehicles';
import {
  BRIDGE_Y, BRIDGE_Z, HALF_X, HALF_Z, PITCH, RAIL_X, RAIL_Y, RIVER_HALF, STREET, generateCity,
  type Box, type City, type Prop, type PropKind, type Sector,
} from './layout';

interface SectorView { sector: Sector; base: InstancedMesh[]; detail: Group | null }

type TexturedKind = 'billboard' | 'sign' | 'vsign' | 'clock';
const TEXTURED = new Set<string>(['billboard', 'sign', 'vsign', 'clock']);

/** Owns the city: physics colliders, streamed sector visuals and landmarks. */
export class WorldManager {
  readonly city: City;
  private views: SectorView[] = [];
  private styles = propStyles();
  private facade = facadeMaterial();
  private propMat = partMaterial();
  private textured: Record<TexturedKind, MeshBasicMaterial[]>;
  private crownMat = new MeshBasicMaterial({ vertexColors: true, color: new Color(1.7, 1.7, 1.7), toneMapped: false });
  private unit = new BoxGeometry(1, 1, 1);
  private tube = new CylinderGeometry(0.5, 0.5, 1, 24);
  /** flat-faced prism whose sides line up with the streets */
  private prism = new CylinderGeometry(0.5, 0.5, 1, 8).rotateY(Math.PI / 8).toNonIndexed();
  private plane = signPlane();
  detailRadius = 260;
  readonly train = new Group();
  private trainT = 0;

  constructor(private scene: Scene, private physics: Physics) {
    this.city = generateCity();
    this.prism.computeVertexNormals();
    // lit signs are a little brighter than white so that the bloom picks them up
    const flat = (map: CanvasTexture, power = 1.1, side: Side = FrontSide) => new MeshBasicMaterial({ map, color: new Color(power, power, power), side });
    this.textured = {
      billboard: Array.from({ length: AD_COUNT }, (_, i) => flat(billboardTexture(i))),
      sign: Array.from({ length: SHOP_COUNT }, (_, i) => flat(shopTexture(i), 1.35)),
      vsign: Array.from({ length: NEON_COUNT }, (_, i) => flat(neonTexture(i), 1.9, DoubleSide)),
      clock: [flat(clockTexture(), 1.25)],
    };
    bakeSunShade(this.city.sectors.flatMap((s) => s.boxes));
    for (const s of this.city.sectors) this.buildSector(s);
    this.buildSkyline();
    this.buildTerrain();
    this.buildBridge();
    this.buildRail();
    this.buildScenery();
    physics.step();
  }

  private instanceBoxes(boxes: Box[], geometry: BufferGeometry, shape: number, solid = true): InstancedMesh {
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
      info.set([b.style, b.seed, shape], i * 3);
      if (!solid) return;
      if (shape) this.physics.addCylinder(b.x, b.y0 + b.h / 2, b.z, (b.w / 2) * (shape === 2 ? 0.96 : 1), b.h);
      else this.physics.addBox(b.x, b.y0 + b.h / 2, b.z, b.w, b.h, b.d);
    });
    geo.setAttribute('aSize', new InstancedBufferAttribute(size, 3));
    geo.setAttribute('aInfo', new InstancedBufferAttribute(info, 3));
    mesh.computeBoundingSphere();
    mesh.receiveShadow = mesh.castShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  private buildSector(sector: Sector) {
    const base: InstancedMesh[] = [];
    [this.unit, this.tube, this.prism].forEach((geometry, shape) => {
      const boxes = sector.boxes.filter((b) => (b.shape ?? 0) === shape);
      if (boxes.length) base.push(this.instanceBoxes(boxes, geometry, shape));
    });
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
    this.views.push({ sector, base, detail: null });
  }

  /** everything that is drawn once for the whole city */
  private buildScenery() {
    const props = this.city.sectors.flatMap((s) => s.props);
    this.scene.add(lampCones(props.filter((p) => p.kind === 'lamp').map((p) => ({ x: p.x + Math.sin(p.rot) * 1.5, y: 6.2, z: p.z + Math.cos(p.rot) * 1.5 }))));
    const tall = this.city.sectors.flatMap((s) => s.boxes).filter((b) => b.y0 + b.h > 112);
    // one beacon per tower: only on the box nothing else stands on
    const tops = tall.filter((b) => !tall.some((o) => o !== b && o.y0 + o.h > b.y0 + b.h + 1 && Math.abs(o.x - b.x) < 6 && Math.abs(o.z - b.z) < 6));
    this.scene.add(beacons(tops.map((b) => ({ x: b.x + b.w * 0.3, y: b.y0 + b.h + 1.6, z: b.z + b.d * 0.3 }))));
    const r = rng(77);
    this.scene.add(steam(Array.from({ length: 90 }, () => {
      const bank = r() < 0.5 ? -1 : 1, along = r() < 0.5;
      const line = along ? RIVER_HALF + PITCH * (1 + ((r() * 7) | 0)) : 0;
      return along
        ? { x: bank * line + (r() < 0.5 ? -2.4 : 2.4), z: (r() - 0.5) * HALF_Z * 1.9 }
        : { x: bank * (RIVER_HALF + 10 + r() * 560), z: -HALF_Z + PITCH * (1 + ((r() * 11) | 0)) + (r() < 0.5 ? -2.4 : 2.4) };
    })));
  }

  /** instance a list of props, one mesh per look */
  private buildProps(props: Prop[]): Group {
    const g = new Group();
    const groups = new Map<string, Prop[]>();
    for (const p of props) {
      const key = TEXTURED.has(p.kind) ? `${p.kind}:${p.variant}` : p.kind === 'tree' && p.variant ? `tree${p.variant}` : p.kind;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(p);
    }
    const m = new Matrix4(), q = new Quaternion(), pos = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0), c = new Color();
    const inst = (geo: BufferGeometry, mat: Material, list: Prop[], fn?: (p: Prop) => void) => {
      const mesh = new InstancedMesh(geo, mat, list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.rot);
        m.compose(pos.set(p.x, p.y, p.z), q, scale.set(p.sx, p.sy, p.sz));
        fn?.(p);
        mesh.setMatrixAt(i, m);
        if (list[0].color && !TEXTURED.has(p.kind)) mesh.setColorAt(i, c.set(p.color ?? '#ffffff'));
      });
      mesh.computeBoundingSphere();
      g.add(mesh);
      return mesh;
    };
    for (const [key, list] of groups) {
      const kind = list[0].kind;
      if (TEXTURED.has(kind)) {
        // vertical neon signs stick out from the wall at right angles
        const side = kind === 'vsign';
        inst(this.plane, this.textured[kind as TexturedKind][list[0].variant % this.textured[kind as TexturedKind].length], list, (p) => {
          if (side) m.compose(pos, q.setFromAxisAngle(up, p.rot + Math.PI / 2), scale);
        });
        if (kind === 'billboard') {
          inst(this.unit, this.frameMat, list, (p) => m.compose(pos.set(p.x - Math.sin(p.rot) * 0.2, p.y, p.z - Math.cos(p.rot) * 0.2), q, scale.set(p.sx + 0.4, p.sy + 0.4, 0.3)));
        }
        continue;
      }
      const style = this.styles[key as PropKind];
      if (!style) continue;
      const mesh = inst(style.geometry, style.glow ? this.crownMat : this.propMat, list);
      mesh.castShadow = !!style.shadow;
      mesh.receiveShadow = !style.glow;
    }
    this.scene.add(g);
    return g;
  }
  private frameMat = new MeshToonMaterial({ color: '#3a2448', gradientMap: worldGradient() });

  /** crowns, cornices and water towers are visible from across the river */
  private buildSkyline() {
    this.buildProps(this.city.sectors.flatMap((s) => s.props.filter((p) => this.styles[p.kind]?.far)));
  }

  private buildDetail(sector: Sector): Group {
    return this.buildProps(sector.props.filter((p) => !this.styles[p.kind]?.far));
  }

  private buildTerrain() {
    const w = HALF_X - RIVER_HALF + 500, d = HALF_Z * 2 + 900;
    const mat = groundMaterial(PITCH, STREET, RIVER_HALF, HALF_Z);
    for (const s of [-1, 1]) {
      const ground = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
      ground.position.x = s * (RIVER_HALF - STREET / 2 + 3 + (w - STREET / 2) / 2);
      ground.receiveShadow = true;
      this.scene.add(ground);
      this.physics.addBox(ground.position.x, -2, 0, w, 4, d);
      const quay = new Mesh(box(3, 5, d), new MeshToonMaterial({ color: '#6a3a52', gradientMap: worldGradient() }));
      quay.position.set(ground.position.x - s * (w / 2), -2.4, 0);
      this.scene.add(quay);
    }
    const quayLights: Vector3[] = [], quayColors: string[] = [];
    for (const s of [-1, 1]) for (let z = -HALF_Z; z <= HALF_Z; z += 13) {
      quayLights.push(new Vector3(s * (RIVER_HALF - 5.7), -0.35, z));
      quayColors.push(s < 0 ? MOOD.brooklyn.street : MOOD.midtown.accent);
    }
    this.scene.add(bulbs(quayLights, 0.22, '#ffffff', 3, quayColors));
    const water = new Mesh(new PlaneGeometry(RIVER_HALF * 2 + 40, d, 1, 1).rotateX(-Math.PI / 2), waterMaterial(RIVER_HALF, HALF_Z, PITCH));
    water.position.y = -3;
    this.scene.add(water);
    // distant skyline ring so the horizon never ends abruptly
    const r = rng(31), far: Box[] = [];
    const tints = ['#7a62a8', '#a8507a', '#4a7a94', '#c07452', '#6a62a0', '#d29a68'];
    const tower = (x: number, z: number, base: number, reach: number) => {
      const h = base + r() * r() * r() * reach, w = 14 + r() * 26, style = [0, 3, 4, 6, 9, 13, 15][(r() * 7) | 0];
      const color = tints[(r() * tints.length) | 0];
      far.push({ x, z, y0: -2, w, h, d: w * (0.7 + r() * 0.6), style, color, seed: r() });
      if (h > 90) far.push({ x, z, y0: h - 2, w: w * 0.55, h: h * (0.12 + r() * 0.22), d: w * 0.5, style, color, seed: r() });
    };
    // staggered rows out to the haze, leaving the river open
    for (let gx = -HALF_X - 620; gx <= HALF_X + 620; gx += 58) for (let gz = -HALF_Z - 640; gz <= HALF_Z + 640; gz += 62) {
      const x = gx + (r() - 0.5) * 30, z = gz + (r() - 0.5) * 34;
      const out = Math.max(Math.abs(x) - HALF_X - 30, Math.abs(z) - HALF_Z - 30);
      if (out < 0 || Math.abs(x) < RIVER_HALF + 30 || r() < 0.16 + out / 1100) continue;
      tower(x, z, x > 0 ? 66 : 46, x > 0 ? 220 : 150);
    }
    const ring = this.instanceBoxes(far, this.unit, 0, false);
    ring.castShadow = ring.receiveShadow = false;
  }

  private solid(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rotZ = 0) {
    const mesh = new Mesh(box(w, h, d), new MeshToonMaterial({ color, gradientMap: worldGradient() }));
    mesh.position.set(x, y, z);
    mesh.rotation.z = rotZ;
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.physics.addBox(x, y, z, w, h, d, rotZ);
    return mesh;
  }

  private buildBridge() {
    const z = BRIDGE_Z, y = BRIDGE_Y, span = RIVER_HALF + 6;
    this.solid(span * 2, 1.4, 14, 0, y - 0.7, z, '#8a2f56');
    const ramp = 70, angle = Math.atan2(y, ramp), len = Math.hypot(ramp, y);
    for (const s of [-1, 1]) this.solid(len + 0.4, 1, 12, s * (span + ramp / 2), y / 2 - 0.5, z, '#6a2850', -s * angle);
    const cable = new MeshToonMaterial({ color: '#e8d3b0', gradientMap: worldGradient() });
    const lights: Vector3[] = [];
    const rod = (a: Vector3, b: Vector3, r: number) => {
      const dir = b.clone().sub(a);
      const mesh = new Mesh(cyl(r, r, dir.length(), 0, 0, 0, 5), cable);
      mesh.position.copy(a).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
      this.scene.add(mesh);
    };
    for (const s of [-1, 1]) {
      const tx = s * 44;
      for (const dz of [-8.5, 8.5]) this.solid(5, 82, 3, tx, 38, z + dz, '#d0503c');
      for (const h of [44, 62, 77]) this.solid(4, 3, 14, tx, h, z, '#d0503c');
    }
    for (const dz of [-8.5, 8.5]) {
      const pts: Vector3[] = [];
      const curve = (x: number) => (Math.abs(x) <= 44 ? y + 6 + (x / 44) ** 2 * 56 : y + 1 + ((span + 40 - Math.abs(x)) / (span + 40 - 44)) * 61);
      for (let i = -22; i <= 22; i++) { const x = (i / 22) * (span + 36); pts.push(new Vector3(x, curve(x), z + dz)); }
      for (let i = 0; i < pts.length - 1; i++) {
        for (let k = 0; k < 3; k++) lights.push(pts[i].clone().lerp(pts[i + 1], k / 3).add(new Vector3(0, 0.45, 0)));
        rod(pts[i], pts[i + 1], 0.35);
        if (Math.abs(pts[i].x) < span) rod(pts[i], new Vector3(pts[i].x, y, z + dz), 0.08);
      }
      for (let x = -span; x <= span; x += 6) lights.push(new Vector3(x, y + 0.15, z + dz * 0.82));
    }
    this.scene.add(bulbs(lights, 0.24, '#ffbf6a', 3.2));
  }

  private buildRail() {
    const zLen = HALF_Z * 2 - 40;
    this.solid(10, 1, zLen, RAIL_X, RAIL_Y - 0.5, 0, '#2f3a68');
    for (let z = -zLen / 2 + 10; z < zLen / 2; z += 20) {
      for (const dx of [-4.2, 4.2]) this.solid(0.7, RAIL_Y - 1, 0.7, RAIL_X + dx, (RAIL_Y - 1) / 2, z, '#232a54');
    }
    for (const dx of [-1.6, -0.6, 0.6, 1.6]) {
      const rail = new Mesh(box(0.12, 0.16, zLen), new MeshBasicMaterial({ color: '#4a5a94' }));
      rail.position.set(RAIL_X + dx, RAIL_Y + 0.08, 0);
      this.scene.add(rail);
    }
    // station platforms
    for (const z of [-200, 120]) {
      this.solid(4, 1.2, 46, RAIL_X - 7, RAIL_Y - 0.4, z, '#7a5a8a');
      this.solid(4.6, 0.3, 46, RAIL_X - 7, RAIL_Y + 4.4, z, '#12806a');
      for (let k = -18; k <= 18; k += 9) this.solid(0.25, 4.1, 0.25, RAIL_X - 8.4, RAIL_Y + 2.2, z + k, '#2b2740');
    }
    const car = paint([[box(3.2, 3, 15, 0, 1.9, 0), '#8a96c8'], [box(3.26, 0.9, 13.6, 0, 2.45, 0), '#16204a'],
      ...Array.from({ length: 9 }, (_, k) => [box(3.3, 0.72, 1.05, 0, 2.45, -6 + k * 1.5), '#ffd890', 1.5] as [BufferGeometry, string, number]),
      [box(3.3, 0.22, 15.02, 0, 1.15, 0), '#ff2f7d', 0.5], [box(2.9, 0.3, 14.4, 0, 3.55, 0), '#4a4c78']]);
    for (let i = 0; i < 4; i++) {
      const mesh = new Mesh(car, this.propMat);
      mesh.position.z = i * 16;
      mesh.castShadow = true;
      this.train.add(mesh);
    }
    this.train.position.set(RAIL_X, RAIL_Y, -HALF_Z);
    this.scene.add(this.train);
  }

  /** stream detail props in and out around the player */
  update(dt: number, focus: Vector3) {
    this.trainT += dt * 22;
    const span = HALF_Z * 2 - 100;
    const t = this.trainT % (span * 2);
    this.train.position.z = -HALF_Z + 30 + (t < span ? t : span * 2 - t);
    worldUniforms.uTime.value += dt;
    let built = 0;
    for (const v of this.views) {
      const d = Math.hypot(v.sector.cx - focus.x, v.sector.cz - focus.z);
      if (d < this.detailRadius && !v.detail && built < 1) { v.detail = this.buildDetail(v.sector); built++; }
      else if (v.detail && d > this.detailRadius + 80) { this.disposeDetail(v); continue; }
      if (v.detail) v.detail.visible = d < this.detailRadius + 40;
      for (const mesh of v.base) mesh.castShadow = d < 220;
    }
  }

  private disposeDetail(v: SectorView) {
    if (!v.detail) return;
    this.scene.remove(v.detail);
    v.detail.traverse((o) => { if (o instanceof InstancedMesh) o.dispose(); });
    v.detail = null;
  }

  prewarm(focus: Vector3) {
    for (const v of this.views) {
      if (!v.detail && Math.hypot(v.sector.cx - focus.x, v.sector.cz - focus.z) < this.detailRadius) v.detail = this.buildDetail(v.sector);
    }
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
