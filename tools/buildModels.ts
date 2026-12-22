// `npm run models` — sculpts, rigs and animates the characters and writes GLB files.
import { writeFileSync, mkdirSync } from 'node:fs';
import {
  Bone, BufferAttribute, BufferGeometry, Color, Group, MeshStandardMaterial, Scene, Skeleton, SkinnedMesh, SRGBColorSpace, Vector3,
  type AnimationClip,
} from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { BONES, BONE_INDEX, type Vec3 } from '../src/character/rig';
import { heroParts, correctorParts, HERO, ECHO, type Part } from './characters';
import { buildClips } from './clips';

// GLTFExporter expects the browser's FileReader when writing binary output.
(globalThis as any).FileReader = class {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(b: Blob) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend?.(); }); }
  readAsDataURL(b: Blob) {
    b.arrayBuffer().then((r) => { this.result = `data:${b.type};base64,${Buffer.from(r).toString('base64')}`; this.onloadend?.(); });
  }
};

function makeSkeleton(): { bones: Bone[]; skeleton: Skeleton } {
  const bones = BONES.map((d) => { const b = new Bone(); b.name = d.name; return b; });
  BONES.forEach((d, i) => {
    const parent = d.parent ? BONES[BONE_INDEX[d.parent]] : null;
    bones[i].position.set(...d.pos);
    if (parent) { bones[i].position.sub(new Vector3(...parent.pos)); bones[BONE_INDEX[parent.name]].add(bones[i]); }
  });
  bones[0].updateMatrixWorld(true);
  return { bones, skeleton: new Skeleton(bones) };
}

function geometryOf(parts: Part[]): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], skinI: number[] = [], skinW: number[] = [], idx: number[] = [];
  const c = new Color();
  for (const part of parts) {
    const s = part.surface;
    const map = new Map<string, number>();
    for (let t = 0; t < s.tris.length; t += 3) {
      const tri = [s.tris[t], s.tris[t + 1], s.tris[t + 2]];
      const centre = [0, 1, 2].map((a) => (s.verts[tri[0]].p[a] + s.verts[tri[1]].p[a] + s.verts[tri[2]].p[a]) / 3) as Vec3;
      const hex = part.paint ? '' : part.color(t / 3, centre);
      for (const vi of tri) {
        const key = `${vi}|${hex}`;
        let id = map.get(key);
        if (id === undefined) {
          id = pos.length / 3;
          const v = s.verts[vi];
          if (part.paint) c.setRGB(...part.paint(v.p), SRGBColorSpace);
          else c.set(hex);
          pos.push(...v.p); nor.push(...v.n); col.push(c.r, c.g, c.b);
          skinI.push(...v.bones); skinW.push(...v.weights);
          map.set(key, id);
        }
        idx.push(id);
      }
    }
  }
  const g = new BufferGeometry();
  // colours and weights are stored as normalised integers to keep the files small
  const u16 = (a: number[]) => Uint16Array.from(a, (v) => Math.round(Math.max(0, Math.min(1, v)) * 65535));
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('color', new BufferAttribute(u16(col), 3, true));
  g.setAttribute('skinIndex', new BufferAttribute(new Uint8Array(skinI), 4));
  g.setAttribute('skinWeight', new BufferAttribute(u16(skinW), 4, true));
  g.setIndex(idx);
  return g;
}

async function exportCharacter(name: string, parts: Part[], clips: AnimationClip[]) {
  const scene = new Scene();
  const root = new Group();
  root.name = name;
  const { bones, skeleton } = makeSkeleton();
  root.add(bones[0]);
  let tris = 0;
  // mesh names tell the runtime what glows, which head variant and which material a mesh gets
  const nameOf = (p: Part) => `${p.group ?? ''}${p.glow ? 'glow' : p.kind ?? ''}` || 'body';
  for (const name of new Set(parts.map(nameOf))) {
    const g = geometryOf(parts.filter((p) => nameOf(p) === name));
    tris += g.index!.count / 3;
    const mesh = new SkinnedMesh(g, new MeshStandardMaterial({ name, vertexColors: true, roughness: 0.8 }));
    mesh.name = name;
    root.add(mesh);
    mesh.bind(skeleton);
  }
  scene.add(root);
  scene.updateMatrixWorld(true);
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true, animations: clips })) as ArrayBuffer;
  writeFileSync(`src/assets/models/${name}.glb`, Buffer.from(glb));
  console.log(`${name}.glb  ${(glb.byteLength / 1024).toFixed(0)} KB, ${tris} triangles, ${clips.length} clips`);
}

mkdirSync('src/assets/models', { recursive: true });
const clips = buildClips();
const only = (names: string[]) => clips.filter((c) => names.includes(c.name));
const enemyClips = ['idle', 'walk', 'run', 'guard', 'punch1', 'punch2', 'kick', 'uppercut', 'hurt', 'knockdown', 'getup', 'dodge', 'shoot', 'fall'];
await exportCharacter('hero', heroParts(HERO, 'hero'), clips);
await exportCharacter('echo', heroParts(ECHO, 'echo'), only([...enemyClips, 'charge', 'burst', 'jump', 'airkick', 'victory', 'camo']));
await exportCharacter('grunt', correctorParts('grunt'), only(enemyClips));
await exportCharacter('brute', correctorParts('brute'), only(enemyClips));
