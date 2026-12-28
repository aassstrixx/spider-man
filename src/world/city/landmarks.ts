// The landmarks, modelled in Blender (tools/blender/landmarks.py). The file's
// material names say how each surface is painted; here they are turned into the
// same geometry the rest of the city wears, with flat faces, and every loose
// solid part is kept as one convex collider.
import { BufferAttribute, BufferGeometry, Color, Mesh, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import url from '../../assets/models/landmarks.glb?url';
import { loadStreetModels } from '../streetModels';
import { loadVehicles } from '../vehicleModels';
import { loadBoats } from '../boats';
import { BELVEDERE, parkHeight } from './park';
import { data, inRing, reindex, type Block, type CityData } from './data';

export interface Landmark {
  id: string;
  /** walls with windows, for the facade material */
  walls: BufferGeometry | null;
  /** everything painted or glowing, for the fittings material */
  paint: BufferGeometry | null;
}

/** a lamp of a landmark, for the halo about it: where, which way it faces, its colour (linear) and size */
export interface Lamp { x: number; y: number; z: number; nx: number; nz: number; color: [number, number, number]; size: number }

export interface Landmarks {
  list: Landmark[];
  /** the floodlights at the feet of the lit stone, and the lit crowns and masts */
  lamps: Lamp[];
  /** corners of each solid part, in world space */
  hulls: Float32Array[];
}

/** sights whose plain footprint block gives way to the model */
const REPLACED = ['empire', 'chrysler', 'wtc', 'flatiron', 'rockefeller', 'woolworth', 'municipal', 'un', 'grandcentral', 'library', 'patrick', 'trinity',
  'exchange', 'federal', 'cityhall', 'met', 'guggenheim', 'garden', 'ellis', 'liberty'];

/** take the plain blocks out from under the models (before the city is raised) */
export function clearGround(city: CityData) {
  const gone = city.index.sights.filter((s) => REPLACED.includes(s.id));
  const under = (b: Block) => gone.some((s) => {
    if (s.ring && inRing(b.x, b.z, s.ring)) return true;
    // parts of the same house drawn as footprints of their own
    const reach = s.id === 'met' ? 90 : s.id === 'ellis' ? 140 : s.id === 'guggenheim' ? 26 : s.id === 'liberty' ? 60 : 0;
    return reach > 0 && Math.hypot(b.x - s.x, b.z - s.z) < reach;
  });
  for (const c of city.chunks) c.buildings = c.buildings.filter((b) => !under(b));
  reindex();
}

/** how one mesh's material name reads */
const read = (name: string) => {
  const [head, hex] = name.split('_');
  const kind = head[0], value = parseInt(head.slice(1), 10) || 0;
  return { kind, value, lit: head.endsWith('x'), color: new Color(`#${hex.slice(0, 6)}`) };
};

/** old stone lit from its own ledges after dark */
const FLOODLIT = new Set(['empire', 'woolworth', 'municipal', 'patrick', 'trinity', 'grandcentral', 'library', 'cityhall', 'met', 'federal', 'exchange', 'flatiron', 'rockefeller']);

interface Walls { position: number[]; normal: number[]; color: number[]; wall: number[]; info: number[] }
interface Paint { position: number[]; normal: number[]; color: number[]; glow: number[] }

function geometry(entries: [string, number[], number, boolean?][]): BufferGeometry {
  const g = new BufferGeometry();
  for (const [name, list, size] of entries) {
    const array = name === 'aWall' ? new Uint16Array(list) : name === 'aInfo' ? new Uint8Array(list) : new Float32Array(list);
    g.setAttribute(name, new BufferAttribute(array, size));
  }
  g.computeBoundingSphere();
  return g;
}

export async function loadLandmarks(): Promise<Landmarks> {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const byId = new Map<string, { walls: Walls; paint: Paint }>();
  const hulls: Float32Array[] = [];
  const lamps: Lamp[] = [];
  let part = 0;
  gltf.scene.traverse((o: Object3D) => {
    if (!(o instanceof Mesh)) return;
    const [solid, id] = o.name.split('|');
    const material = Array.isArray(o.material) ? o.material[0] : o.material;
    const look = read(material.name);
    const src = (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    // (the park's land rises: the castle goes up with its rock)
    if (id === 'belvedere') src.translate(0, parkHeight(...BELVEDERE), 0);
    const p = src.getAttribute('position');
    const index = src.getIndex()!.array;
    // the loose parts: corners joined by shared triangles
    const root = Array.from({ length: p.count }, (_, i) => i);
    const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
    for (let i = 0; i < index.length; i += 3) {
      const a = find(index[i]);
      root[find(index[i + 1])] = a;
      root[find(index[i + 2])] = a;
    }
    const groups = new Map<number, number[]>();
    for (let i = 0; i < index.length; i += 3) {
      const k = find(index[i]);
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(index[i], index[i + 1], index[i + 2]);
    }
    let out = byId.get(id);
    if (!out) byId.set(id, (out = { walls: { position: [], normal: [], color: [], wall: [], info: [] }, paint: { position: [], normal: [], color: [], glow: [] } }));
    for (const tris of groups.values()) {
      part++;
      let low = Infinity, high = -Infinity;
      for (const i of tris) { low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); }
      if (solid === 's') {
        const seen = [...new Set(tris)];
        hulls.push(new Float32Array(seen.flatMap((i) => [p.getX(i), p.getY(i), p.getZ(i)])));
      }
      // face normals, and for windowed walls the run of each side
      const faces: [number, number, number][] = [];
      // (and how far out along its normal that side lies)
      const runs = new Map<string, [number, number, number, number, number]>();
      for (let t = 0; t < tris.length; t += 3) {
        const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
        const ux = p.getX(b) - p.getX(a), uy = p.getY(b) - p.getY(a), uz = p.getZ(b) - p.getZ(a);
        const vx = p.getX(c) - p.getX(a), vy = p.getY(c) - p.getY(a), vz = p.getZ(c) - p.getZ(a);
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        faces.push([nx, ny, nz]);
        if (look.kind !== 'f' || Math.abs(ny) > 0.6) continue;
        const key = `${Math.round(nx * 12)},${Math.round(nz * 12)}`;
        const h = Math.hypot(nx, nz) || 1;
        const run = runs.get(key) ?? runs.set(key, [Infinity, -Infinity, -Infinity, nx / h, nz / h]).get(key)!;
        for (const i of [a, b, c]) {
          // (the way along the wall that the facade shader expects)
          const u = (p.getX(i) * nz - p.getZ(i) * nx) / h;
          run[0] = Math.min(run[0], u);
          run[1] = Math.max(run[1], u);
          run[2] = Math.max(run[2], p.getX(i) * run[3] + p.getZ(i) * run[4]);
        }
      }
      // the lamps that wash this part of the stone stand along its foot
      if (look.kind === 'f' && (look.lit || FLOODLIT.has(id)) && high - low > 6) {
        const white = id === 'empire' && low > 255;
        for (const [u0, u1, out, nx, nz] of runs.values()) {
          const long = u1 - u0;
          if (long < 4) continue;
          const n = Math.max(1, Math.round(long / 9));
          for (let k = 0; k < n; k++) {
            const u = u0 + ((k + 0.5) * long) / n;
            lamps.push({ x: nx * (out + 0.5) + nz * u, y: low + 1, z: nz * (out + 0.5) - nx * u, nx, nz, color: white ? [1, 0.92, 0.82] : [1, 0.66, 0.34], size: 1.3 });
          }
        }
      }
      // and lit crowns, masts and beacons high up burn as lamps of their own
      if (look.kind === 'g' && low > 120) {
        const at = [0, 0, 0];
        for (const i of tris) { at[0] += p.getX(i) / tris.length; at[1] += p.getY(i) / tris.length; at[2] += p.getZ(i) / tris.length; }
        lamps.push({ x: at[0], y: at[1], z: at[2], nx: 0, nz: 0, color: [look.color.r, look.color.g, look.color.b], size: Math.min(4, 1 + (high - low) * 0.25) });
      }
      for (let t = 0; t < tris.length; t += 3) {
        const [nx, ny, nz] = faces[t / 3];
        for (const i of [tris[t], tris[t + 1], tris[t + 2]]) {
          const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
          if (look.kind === 'f') {
            const w = out.walls;
            w.position.push(x, y, z);
            w.normal.push(nx, ny, nz);
            w.color.push(look.color.r, look.color.g, look.color.b);
            const run = Math.abs(ny) > 0.6 ? null : runs.get(`${Math.round(nx * 12)},${Math.round(nz * 12)}`);
            if (run) {
              const u = (x * nz - z * nx) / (Math.hypot(nx, nz) || 1) - run[0];
              w.wall.push(Math.round(u * 10), Math.round((y - low) * 10), Math.round((run[1] - run[0]) * 10), Math.round((high - low) * 10));
            } else w.wall.push(0, 0, 0, 0);
            // (8: windows down to the ground, and no shops in the foot of a monument)
            // (4: floodlit from below; 32: the whole shaft lit white, as the Empire State's top is)
            const lights = (look.lit || FLOODLIT.has(id) ? 4 : 0) | (id === 'empire' && low > 255 ? 32 : 0);
            w.info.push(look.value, (part * 37) % 255, 8 | lights, 0);
          } else {
            const q = out.paint;
            q.position.push(x, y, z);
            q.normal.push(nx, ny, nz);
            q.color.push(look.color.r, look.color.g, look.color.b);
            q.glow.push(look.kind === 'g' ? look.value / 10 : 0);
          }
        }
      }
    }
    src.dispose();
  });
  // (the stone of one front is many parts: one lamp to a few metres is enough)
  const taken = new Set<string>();
  const spread = lamps.filter((l) => {
    const key = `${Math.round(l.x / 8)},${Math.round(l.y / 8)},${Math.round(l.z / 8)}`;
    return !taken.has(key) && !!taken.add(key);
  });
  const list = [...byId].map(([id, { walls, paint }]): Landmark => ({
    id,
    walls: walls.position.length ? geometry([['position', walls.position, 3], ['normal', walls.normal, 3], ['color', walls.color, 3], ['aWall', walls.wall, 4], ['aInfo', walls.info, 4]]) : null,
    paint: paint.position.length ? geometry([['position', paint.position, 3], ['normal', paint.normal, 3], ['color', paint.color, 3], ['aGlow', paint.glow, 1]]) : null,
  }));
  return { list, hulls, lamps: spread };
}

export let landmarks: Landmarks;

/** load the models and clear their ground; after loadCity() */
export async function prepareLandmarks() {
  clearGround(data);
  await Promise.all([loadVehicles(), loadStreetModels(), loadBoats()]);
  landmarks ??= await loadLandmarks();
}
