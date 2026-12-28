// The vehicles modelled in Blender (tools/blender/vehicles.py): each as a body
// that takes the car's colour and the rest, near and far.
import { BufferAttribute, BufferGeometry, Color, InstancedMesh, Mesh, type Material, type Matrix4, type Scene } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import url from '../assets/models/vehicles.glb?url';
import { used, whiten } from './materials';

export const VEHICLES = ['sedan', 'taxi', 'suv', 'van', 'truck', 'bus'] as const;
export type VehicleName = (typeof VEHICLES)[number];
/** metres nose to tail */
export const LENGTHS: Record<VehicleName, number> = { sedan: 4.75, taxi: 4.75, suv: 4.75, van: 4.9, truck: 7.4, bus: 11 };

export interface Shape {
  /** painted in the car's own colour (white here) */
  body: BufferGeometry;
  /** glass, wheels, trim; lamps burning */
  lit: BufferGeometry;
  /** the same with its lamps out, for cars at the kerb */
  dark: BufferGeometry;
}

export let vehicles: Record<VehicleName, { near: Shape; far: Shape }>;

/** attach colour and light to a loaded part, by its material's name */
export function dress(mesh: Mesh): { geometry: BufferGeometry; body: boolean } {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const [head, hex] = material.name.split('_');
  const colour = new Color(`#${hex.slice(0, 6)}`);
  let g = (mesh.geometry as BufferGeometry).clone().applyMatrix4(mesh.matrixWorld);
  if (g.index) g = g.toNonIndexed();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const n = g.getAttribute('position').count;
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colours.set([colour.r, colour.g, colour.b], i * 3);
  const out = new BufferGeometry();
  out.setAttribute('position', g.getAttribute('position'));
  out.setAttribute('normal', g.getAttribute('normal'));
  out.setAttribute('color', new BufferAttribute(colours, 3));
  // lamps shine; paint ('b') and glass or polished metal ('s') are marked for the shader (see materials.ts)
  const mark = head[0] === 'g' ? parseInt(head.slice(1), 10) / 2.5 : head === 'b' ? -0.1 : head === 's' ? -0.25 : 0;
  out.setAttribute('aGlow', new BufferAttribute(new Float32Array(n).fill(mark), 1));
  return { geometry: out, body: head === 'b' };
}

export async function loadVehicles() {
  if (vehicles) return;
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const parts = new Map<string, { body: BufferGeometry[]; rest: BufferGeometry[] }>();
  gltf.scene.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const id = o.name.split('|')[1];
    let p = parts.get(id);
    if (!p) parts.set(id, (p = { body: [], rest: [] }));
    const made = dress(o);
    (made.body ? p.body : p.rest).push(made.geometry);
  });
  const shape = (id: string): Shape => {
    const p = parts.get(id)!;
    const body = mergeGeometries(p.body)!, lit = mergeGeometries(p.rest)!;
    const dark = lit.clone();
    const glow = dark.getAttribute('aGlow') as BufferAttribute;
    for (let i = 0; i < glow.count; i++) glow.setX(i, glow.getX(i) > 0 ? glow.getX(i) * 0.06 : glow.getX(i));
    for (const g of [body, lit, dark]) g.computeBoundingSphere();
    return { body, lit, dark };
  };
  vehicles = Object.fromEntries(VEHICLES.map((v) => [v, { near: shape(v), far: shape(`${v}_far`) }])) as typeof vehicles;
}

type Meshes = { body: InstancedMesh; lit: InstancedMesh; dark: InstancedMesh };

/** how close a car is drawn in full */
export const NEAR_CAR = 48;

/**
 * Every car in sight, parked or moving, in a handful of instanced meshes that
 * are written afresh each frame.
 */
export class Fleet {
  private meshes = new Map<string, InstancedMesh>();
  /** the same, by vehicle and distance, so that no name is put together for every car of every frame */
  private sets = new Map<VehicleName, { near: Meshes; far: Meshes }>();
  private white = new Color('#ffffff');

  constructor(scene: Scene, material: Material, near = 100, far = 900) {
    for (const name of VEHICLES) {
      for (const lod of ['near', 'far'] as const) {
        for (const part of ['body', 'lit', 'dark'] as const) {
          const mesh = new InstancedMesh(vehicles[name][lod][part], material, lod === 'near' ? near : far);
          mesh.name = `${name}/${lod}/${part}`;
          mesh.frustumCulled = false;
          mesh.castShadow = lod === 'near';
          mesh.receiveShadow = true;
          mesh.count = 0;
          if (part === 'body') mesh.setColorAt(0, this.white);
          else whiten(mesh);
          scene.add(mesh);
          this.meshes.set(`${name}/${lod}/${part}`, mesh);
        }
      }
      const of = (lod: 'near' | 'far') => ({ body: this.meshes.get(`${name}/${lod}/body`)!, lit: this.meshes.get(`${name}/${lod}/lit`)!, dark: this.meshes.get(`${name}/${lod}/dark`)! });
      this.sets.set(name, { near: of('near'), far: of('far') });
    }
  }

  begin() { for (const m of this.meshes.values()) m.count = 0; }

  draw(name: VehicleName, matrix: Matrix4, color: Color, lit: boolean, near: boolean) {
    const set = this.sets.get(name)![near ? 'near' : 'far'];
    const body = set.body, rest = lit ? set.lit : set.dark;
    if (body.count >= body.instanceMatrix.count || rest.count >= rest.instanceMatrix.count) return;
    body.setMatrixAt(body.count, matrix);
    body.setColorAt(body.count++, color);
    rest.setMatrixAt(rest.count++, matrix);
  }

  end() {
    for (const m of this.meshes.values()) used(m);
  }
}
