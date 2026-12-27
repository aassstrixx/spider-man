// The trees and street furniture built by tools/blender/street.py, made into the
// same kind of painted geometry as the rest of the props.
import { BufferAttribute, BufferGeometry, Color, Mesh, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import url from '../assets/models/street.glb?url';
import plantsUrl from '../assets/models/plants.glb?url';
import kitUrl from '../assets/models/streetkit.glb?url';
import peopleUrl from '../assets/models/people.glb?url';
import { loadSurfaces } from './surfaces';

/** filled by loadStreetModels(): one geometry to a prop name */
export const streetModels = new Map<string, BufferGeometry>();
/** and one to each part of a townsperson */
export const peopleModels = new Map<string, BufferGeometry>();

let loading: Promise<void> | null = null;

export function loadStreetModels(): Promise<void> {
  return (loading ??= Promise.all([build(url, streetModels), build(plantsUrl, streetModels), build(kitUrl, streetModels), build(peopleUrl, peopleModels), loadSurfaces()]).then(() => undefined));
}

async function build(from: string, into: Map<string, BufferGeometry>) {
  const gltf = await new GLTFLoader().loadAsync(from);
  gltf.scene.updateMatrixWorld(true);
  const parts = new Map<string, { geometry: BufferGeometry; leaf: boolean }[]>();
  gltf.scene.traverse((o: Object3D) => {
    if (!(o instanceof Mesh)) return;
    // the node is named "d|<prop>[~leaf]|<material>"
    const [, tag] = o.name.split('|');
    const [base, kind] = tag.split('~');
    const name = kind === 'far' ? `${base}_far` : base;
    const material = Array.isArray(o.material) ? o.material[0] : o.material;
    const [look, hex] = material.name.split('_');
    const source = (o.geometry as BufferGeometry).clone().applyMatrix4(o.matrixWorld);
    const g = source.index ? source.toNonIndexed() : source;
    const count = g.attributes.position.count;
    // a crown ('l') carries the corners of its leaf picture, as does all that is merged with it
    const uv = look === 'l' ? g.getAttribute('uv') : undefined;
    for (const key of Object.keys(g.attributes)) if (key !== 'position' && key !== 'normal') g.deleteAttribute(key);
    if (uv) g.setAttribute('aLeaf', uv);
    const c = new Color(`#${hex.slice(0, 6)}`);
    const color = new Float32Array(count * 3);
    for (let i = 0; i < color.length; i += 3) color.set([c.r, c.g, c.b], i);
    g.setAttribute('color', new BufferAttribute(color, 3));
    g.setAttribute('aGlow', new BufferAttribute(new Float32Array(count).fill(look[0] === 'g' ? Number(look.slice(1)) / 10 : look === 'k' ? -1 : look === 'u' ? -2 : look === 'l' ? -0.4 : 0), 1));
    (parts.get(name) ?? parts.set(name, []).get(name)!).push({ geometry: g, leaf: kind === 'leaf' || (kind === 'far' && look !== 'k') });
  });
  for (const [name, list] of parts) {
    // whatever is merged with leaf work needs the leaves' attribute too
    if (list.some((p) => p.geometry.getAttribute('aLeaf'))) {
      for (const { geometry } of list) if (!geometry.getAttribute('aLeaf')) geometry.setAttribute('aLeaf', new BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    }
    // a crown is lit as one soft mass: its normals point out from its own middle
    const leaves = list.filter((p) => p.leaf);
    let x = 0, y = 0, z = 0, n = 0;
    for (const { geometry } of leaves) {
      const p = geometry.getAttribute('position');
      for (let i = 0; i < p.count; i++, n++) { x += p.getX(i); y += p.getY(i); z += p.getZ(i); }
    }
    for (const { geometry } of leaves) {
      const p = geometry.getAttribute('position'), m = geometry.getAttribute('normal');
      for (let i = 0; i < p.count; i++) {
        const dx = p.getX(i) - x / n, dy = p.getY(i) - y / n + 0.5, dz = p.getZ(i) - z / n;
        const l = Math.hypot(dx, dy, dz) || 1;
        m.setXYZ(i, dx / l, dy / l, dz / l);
      }
    }
    into.set(name, mergeGeometries(list.map((p) => p.geometry))!);
  }
}
