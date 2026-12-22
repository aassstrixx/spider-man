import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry,
  InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, PlaneGeometry,
  Quaternion, SphereGeometry, Vector3, type Material, type Scene,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Physics } from '../physics/Physics';
import { toonGradient } from '../fx/toon';
import { facadeMaterial, groundMaterial, waterMaterial, worldUniforms } from './materials';
import { billboardTexture, AD_COUNT } from './textures';
import {
  BRIDGE_Y, BRIDGE_Z, HALF_X, HALF_Z, PITCH, RAIL_X, RAIL_Y, RIVER_HALF, STREET, generateCity,
  type City, type Prop, type Sector,
} from './layout';

/** merge coloured primitives into one vertex-coloured geometry */
function paint(parts: [BufferGeometry, string][]): BufferGeometry {
  const geos = parts.map(([g, hex]) => {
    const n = g.index ? g.toNonIndexed() : g;
    const c = new Color(hex);
    const col = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new InstancedBufferAttribute(col, 3).clone());
    n.deleteAttribute('uv');
    return n;
  });
  return mergeGeometries(geos)!;
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (rt: number, rb: number, h: number, x = 0, y = 0, z = 0, seg = 10) => new CylinderGeometry(rt, rb, h, seg).translate(x, y, z);

function propGeometries(): Record<string, BufferGeometry> {
  const legs: [BufferGeometry, string][] = [];
  for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) legs.push([box(0.22, 3, 0.22, x, 1.5, z), '#2b2530']);
  const escape: [BufferGeometry, string][] = [];
  // fire escape is authored 1 unit tall and stretched to the building height
  for (let i = 1; i <= 5; i++) {
    const y = i / 6;
    escape.push([box(4.6, 0.006, 1.2, 0, y, 0.6), '#262130'], [box(4.6, 0.003, 0.06, 0, y + 0.05, 1.18), '#262130']);
    for (let k = -2; k <= 2; k++) escape.push([box(0.05, 0.05, 0.05, k * 1.12, y + 0.025, 1.18), '#262130']);
    escape.push([new BoxGeometry(0.5, 0.19, 0.08).applyMatrix4(new Matrix4().makeShear(0, 0, 14 * (i % 2 ? 1 : -1), 0, 0, 0)).translate(0, y - 0.083, 0.75), '#3a3344']);
  }
  return {
    water: paint([...legs, [cyl(2.3, 2.3, 4.2, 0, 5.1, 0, 14), '#8a5a3c'], [cyl(2.34, 2.34, 0.18, 0, 4.2, 0, 14), '#2b2530'],
      [cyl(2.34, 2.34, 0.18, 0, 6.2, 0, 14), '#2b2530'], [new ConeGeometry(2.55, 1.5, 14).translate(0, 7.95, 0), '#3f4a52']]),
    ac: paint([[box(2, 1.1, 1.6, 0, 0.55, 0), '#aeb4bd'], [cyl(0.55, 0.55, 0.12, 0, 1.16, 0), '#3a3f4c'], [box(1.7, 0.5, 0.05, 0, 0.55, 0.81), '#6b7280']]),
    vent: paint([[cyl(0.25, 0.25, 1.2, 0, 0.6, 0), '#8d95a3'], [cyl(0.45, 0.45, 0.3, 0, 1.35, 0), '#c9ced6'], [box(1.8, 0.5, 0.7, 1.4, 0.25, 0.3), '#848b99']]),
    antenna: paint([[cyl(0.06, 0.28, 16, 0, 8, 0, 5), '#c9ced6'], [box(2.6, 0.08, 0.08, 0, 9, 0), '#c9ced6'], [box(1.6, 0.08, 0.08, 0, 12, 0), '#c9ced6'], [new SphereGeometry(0.28, 8, 6).translate(0, 16.1, 0), '#ff3d5a']]),
    escape: paint(escape),
    awning: paint([[box(1, 0.12, 1.5, 0, 0, 0.75), '#ffffff'], [box(1, 0.35, 0.06, 0, -0.18, 1.5), '#e8e4da']]),
    lamp: paint([[cyl(0.08, 0.13, 6.4, 0, 3.2, 0, 6), '#2b2740'], [box(0.1, 0.1, 1.6, 0, 6.35, 0.75), '#2b2740'], [box(0.45, 0.18, 0.7, 0, 6.25, 1.5), '#3b3658']]),
    tree: paint([[cyl(0.18, 0.28, 2.6, 0, 1.3, 0, 6), '#4d342c'], [new IcosahedronGeometry(2.1, 0).translate(0, 4, 0), '#2e7d5b'],
      [new IcosahedronGeometry(1.5, 0).translate(1.1, 3.2, 0.5), '#3c9468'], [new IcosahedronGeometry(1.4, 0).translate(-1, 3.5, -0.6), '#256b56']]),
    signal: paint([[cyl(0.09, 0.11, 5, 0, 2.5, 0, 6), '#2b2740'], [box(0.4, 1.1, 0.35, 0, 5.3, 0), '#1c1a2c'], [new SphereGeometry(0.12, 8, 6).translate(0, 5.65, 0.18), '#ff4a4a'], [new SphereGeometry(0.12, 8, 6).translate(0, 5.0, 0.18), '#4dffa0']]),
    subway: paint([[box(4.2, 1, 0.12, 0, 0.5, -1), '#1f6b4a'], [box(0.12, 1, 2, -2.1, 0.5, 0), '#1f6b4a'], [box(0.12, 1, 2, 2.1, 0.5, 0), '#1f6b4a'],
      [box(3.8, 0.06, 1.8, 0, 0.04, 0), '#0c0b14'], [cyl(0.07, 0.07, 2.6, 2.1, 1.3, 1, 6), '#2b2740'], [new SphereGeometry(0.32, 10, 8).translate(2.1, 2.8, 1), '#4dffa0']]),
    container: paint([[box(8, 2.6, 2.8, 0, 1.3, 0), '#ffffff'], ...[-3, -2, -1, 0, 1, 2, 3].map((x) => [box(0.18, 2.3, 2.86, x, 1.3, 0), '#d5d0c8'] as [BufferGeometry, string])]),
    cornice: paint([[box(1, 1, 1, 0, 0, 0), '#ffffff']]),
  };
}

interface SectorView { sector: Sector; base: InstancedMesh; detail: Group | null }

/** Owns the city: physics colliders, streamed sector visuals and landmarks. */
export class WorldManager {
  readonly city: City;
  private views: SectorView[] = [];
  private geos = propGeometries();
  private facade = facadeMaterial();
  private propMat = new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  private adMats: MeshBasicMaterial[] = [];
  private glowMat = new MeshBasicMaterial({ color: '#ffd58a', toneMapped: false });
  private unit = new BoxGeometry(1, 1, 1);
  detailRadius = 260;
  readonly train = new Group();
  private trainT = 0;

  constructor(private scene: Scene, private physics: Physics) {
    this.city = generateCity();
    for (let i = 0; i < AD_COUNT; i++) this.adMats.push(new MeshBasicMaterial({ map: billboardTexture(i), color: '#d8d8d8' }));
    for (const s of this.city.sectors) this.buildSector(s);
    this.buildTerrain();
    this.buildBridge();
    this.buildRail();
    physics.step();
  }

  private buildSector(sector: Sector) {
    const n = sector.boxes.length;
    const geo = this.unit.clone();
    const size = new Float32Array(n * 3), info = new Float32Array(n * 2);
    const base = new InstancedMesh(geo, this.facade, Math.max(1, n));
    base.count = n;
    const m = new Matrix4(), c = new Color();
    sector.boxes.forEach((b, i) => {
      m.makeScale(b.w, b.h, b.d).setPosition(b.x, b.y0 + b.h / 2, b.z);
      base.setMatrixAt(i, m);
      base.setColorAt(i, c.set(b.color));
      size.set([b.w, b.h, b.d], i * 3);
      info.set([b.style, b.seed], i * 2);
      this.physics.addBox(b.x, b.y0 + b.h / 2, b.z, b.w, b.h, b.d);
    });
    geo.setAttribute('aSize', new InstancedBufferAttribute(size, 3));
    geo.setAttribute('aInfo', new InstancedBufferAttribute(info, 2));
    base.computeBoundingSphere();
    base.receiveShadow = true;
    base.castShadow = true;
    this.scene.add(base);
    for (const p of sector.props) {
      if (p.kind === 'water') { this.physics.addBox(p.x, p.y + 5.3, p.z, 4.2, 4.6, 4.2); }
      else if (p.kind === 'ac') {
        const rot = Math.abs(Math.sin(p.rot)) > 0.5;
        const w = 2 * p.sx, d = 1.6 * p.sz;
        this.physics.addBox(p.x, p.y + 0.55 * p.sy, p.z, rot ? d : w, 1.1 * p.sy, rot ? w : d);
      } else if (p.kind === 'container') this.physics.addBox(p.x, p.y + 1.3, p.z, 8, 2.6, 2.8);
    }
    this.views.push({ sector, base, detail: null });
  }

  private buildDetail(sector: Sector): Group {
    const g = new Group();
    const groups = new Map<string, Prop[]>();
    for (const p of sector.props) {
      const key = p.kind === 'billboard' ? `billboard:${p.variant}` : p.kind;
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(p);
    }
    const m = new Matrix4(), q = new Quaternion(), pos = new Vector3(), scale = new Vector3(), up = new Vector3(0, 1, 0), c = new Color();
    const inst = (geo: BufferGeometry, mat: Material, list: Prop[], fn: (p: Prop, i: number, mesh: InstancedMesh) => void) => {
      const mesh = new InstancedMesh(geo, mat, list.length);
      list.forEach((p, i) => fn(p, i, mesh));
      mesh.computeBoundingSphere();
      g.add(mesh);
      return mesh;
    };
    const place = (p: Prop, i: number, mesh: InstancedMesh, sx = p.sx, sy = p.sy, sz = p.sz, dy = 0) => {
      q.setFromAxisAngle(up, p.rot);
      m.compose(pos.set(p.x, p.y + dy, p.z), q, scale.set(sx, sy, sz));
      mesh.setMatrixAt(i, m);
    };
    const corniceTint = ['#3d5a78', '#e3c9a0', '#c9c1b5', '#5d6470'];
    const awnings = ['#ff4f87', '#14c4b4', '#ffb224', '#7d5cff'];
    const containers = ['#c2493d', '#2f7d8c', '#d9962b', '#5a7a3a'];
    for (const [key, list] of groups) {
      if (key.startsWith('billboard')) {
        const v = list[0].variant;
        inst(new PlaneGeometry(1, 1), this.adMats[v], list, (p, i, mesh) => place(p, i, mesh));
        inst(this.unit, this.propMat.clone(), list, (p, i, mesh) => {
          (mesh.material as MeshToonMaterial).vertexColors = false;
          (mesh.material as MeshToonMaterial).color.set('#1c1a2c');
          q.setFromAxisAngle(up, p.rot);
          m.compose(pos.set(p.x - Math.sin(p.rot) * 0.2, p.y, p.z - Math.cos(p.rot) * 0.2), q, scale.set(p.sx + 0.4, p.sy + 0.4, 0.3));
          mesh.setMatrixAt(i, m);
        });
        continue;
      }
      const geo = this.geos[key];
      if (!geo) continue;
      const mesh = inst(geo, this.propMat, list, (p, i, msh) => {
        if (key === 'cornice') place(p, i, msh, p.sx, p.sy, p.sz, -p.sy / 2 + 0.12);
        else if (key === 'water' || key === 'vent') place(p, i, msh, 1, 1, 1);
        else place(p, i, msh);
        if (key === 'cornice') msh.setColorAt(i, c.set(corniceTint[p.variant]));
        if (key === 'awning') msh.setColorAt(i, c.set(awnings[p.variant]));
        if (key === 'container') msh.setColorAt(i, c.set(containers[p.variant]));
      });
      mesh.castShadow = key === 'water' || key === 'tree' || key === 'ac' || key === 'container';
      if (key === 'lamp') {
        inst(new SphereGeometry(0.22, 8, 6), this.glowMat, list, (p, i, msh) => {
          m.makeTranslation(p.x + Math.sin(p.rot) * 1.5, 6.1, p.z + Math.cos(p.rot) * 1.5);
          msh.setMatrixAt(i, m);
        });
      }
    }
    this.scene.add(g);
    return g;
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
      const quay = new Mesh(box(3, 5, d), new MeshToonMaterial({ color: '#4a4458', gradientMap: toonGradient() }));
      quay.position.set(ground.position.x - s * (w / 2), -2.4, 0);
      this.scene.add(quay);
    }
    const water = new Mesh(new PlaneGeometry(RIVER_HALF * 2 + 40, d, 1, 1).rotateX(-Math.PI / 2), waterMaterial());
    water.position.y = -3;
    this.scene.add(water);
    // distant skyline ring so the horizon never ends abruptly
    const far = new InstancedMesh(this.unit, new MeshToonMaterial({ color: '#4b4a7c', gradientMap: toonGradient() }), 220);
    const m = new Matrix4();
    for (let i = 0; i < far.count; i++) {
      const a = (i / far.count) * Math.PI * 2, rx = HALF_X + 130 + ((i * 53) % 190), rz = HALF_Z + 130 + ((i * 97) % 210);
      const x = Math.cos(a) * rx * 1.12, z = Math.sin(a) * rz * 1.15;
      if (Math.abs(x) < RIVER_HALF + 30) { far.setMatrixAt(i, m.makeScale(0, 0, 0)); continue; }
      const h = 30 + ((i * 131) % 97) * (Math.cos(a) > 0 ? 1.7 : 0.6);
      far.setMatrixAt(i, m.makeScale(24 + (i % 5) * 7, h, 24 + (i % 3) * 9).setPosition(x, h / 2 - 2, z));
    }
    far.computeBoundingSphere();
    this.scene.add(far);
  }

  private solid(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rotZ = 0) {
    const mesh = new Mesh(box(w, h, d), new MeshToonMaterial({ color, gradientMap: toonGradient() }));
    mesh.position.set(x, y, z);
    mesh.rotation.z = rotZ;
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.physics.addBox(x, y, z, w, h, d, rotZ);
    return mesh;
  }

  private buildBridge() {
    const z = BRIDGE_Z, y = BRIDGE_Y, span = RIVER_HALF + 6;
    this.solid(span * 2, 1.4, 14, 0, y - 0.7, z, '#7b4b58');
    const ramp = 70, angle = Math.atan2(y, ramp), len = Math.hypot(ramp, y);
    for (const s of [-1, 1]) this.solid(len + 0.4, 1, 12, s * (span + ramp / 2), y / 2 - 0.5, z, '#6a4452', -s * angle);
    const cable = new MeshToonMaterial({ color: '#e8d3b0', gradientMap: toonGradient() });
    const rod = (a: Vector3, b: Vector3, r: number) => {
      const dir = b.clone().sub(a);
      const mesh = new Mesh(cyl(r, r, dir.length(), 0, 0, 0, 5), cable);
      mesh.position.copy(a).addScaledVector(dir, 0.5);
      mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
      this.scene.add(mesh);
    };
    for (const s of [-1, 1]) {
      const tx = s * 44;
      for (const dz of [-8.5, 8.5]) this.solid(5, 82, 3, tx, 38, z + dz, '#b06a58');
      for (const h of [44, 62, 77]) this.solid(4, 3, 14, tx, h, z, '#b06a58');
    }
    for (const dz of [-8.5, 8.5]) {
      const pts: Vector3[] = [];
      const curve = (x: number) => (Math.abs(x) <= 44 ? y + 6 + (x / 44) ** 2 * 56 : y + 1 + ((span + 40 - Math.abs(x)) / (span + 40 - 44)) * 61);
      for (let i = -22; i <= 22; i++) { const x = (i / 22) * (span + 36); pts.push(new Vector3(x, curve(x), z + dz)); }
      for (let i = 0; i < pts.length - 1; i++) {
        rod(pts[i], pts[i + 1], 0.35);
        if (Math.abs(pts[i].x) < span) rod(pts[i], new Vector3(pts[i].x, y, z + dz), 0.08);
      }
    }
  }

  private buildRail() {
    const zLen = HALF_Z * 2 - 40;
    this.solid(10, 1, zLen, RAIL_X, RAIL_Y - 0.5, 0, '#4d5a63');
    for (let z = -zLen / 2 + 10; z < zLen / 2; z += 20) {
      for (const dx of [-4.2, 4.2]) this.solid(0.7, RAIL_Y - 1, 0.7, RAIL_X + dx, (RAIL_Y - 1) / 2, z, '#3b4650');
    }
    for (const dx of [-1.6, -0.6, 0.6, 1.6]) {
      const rail = new Mesh(box(0.12, 0.16, zLen), new MeshBasicMaterial({ color: '#c9ced6' }));
      rail.position.set(RAIL_X + dx, RAIL_Y + 0.08, 0);
      this.scene.add(rail);
    }
    // station platforms
    for (const z of [-200, 120]) {
      this.solid(4, 1.2, 46, RAIL_X - 7, RAIL_Y - 0.4, z, '#8d8496');
      this.solid(4.6, 0.3, 46, RAIL_X - 7, RAIL_Y + 4.4, z, '#1f6b4a');
      for (let k = -18; k <= 18; k += 9) this.solid(0.25, 4.1, 0.25, RAIL_X - 8.4, RAIL_Y + 2.2, z + k, '#2b2740');
    }
    const car = paint([[box(3.2, 3, 15, 0, 1.9, 0), '#c9ced6'], [box(3.26, 0.9, 13.6, 0, 2.45, 0), '#1c2b4a'], [box(3.3, 0.22, 15.02, 0, 1.15, 0), '#ff4f87'], [box(2.9, 0.3, 14.4, 0, 3.55, 0), '#6b7280']]);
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
      v.base.castShadow = d < 200;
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

export { DynamicDrawUsage };
