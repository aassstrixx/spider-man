import {
  AnimationClip, AnimationMixer, BackSide, Bone, Color, Group, LoopOnce, LoopRepeat, Mesh, MeshBasicMaterial,
  MeshToonMaterial, Object3D, Quaternion, SkinnedMesh, Vector3, type AnimationAction,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { toonGradient } from '../fx/toon';
import heroUrl from '../assets/models/hero.glb?url';
import echoUrl from '../assets/models/echo.glb?url';
import gruntUrl from '../assets/models/grunt.glb?url';
import bruteUrl from '../assets/models/brute.glb?url';
import { BONES } from './rig';

export type CharacterKind = 'hero' | 'echo' | 'grunt' | 'brute';
const URLS: Record<CharacterKind, string> = { hero: heroUrl, echo: echoUrl, grunt: gruntUrl, brute: bruteUrl };

interface Template { scene: Group; clips: AnimationClip[] }
const templates = new Map<CharacterKind, Template>();

async function parse(url: string) {
  const loader = new GLTFLoader();
  if (!url.startsWith('data:')) return loader.loadAsync(url);
  // single-file builds inline the models; decode without a network request
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return loader.parseAsync(bytes.buffer, '');
}

/**
 * Loads the rigged GLB characters. Any model that keeps the bone names from
 * rig.ts and the same clip names can be dropped into assets/models.
 */
export async function loadCharacters(progress: (p: number) => void): Promise<void> {
  const kinds = Object.keys(URLS) as CharacterKind[];
  let done = 0;
  await Promise.all(kinds.map(async (k) => {
    const gltf = await parse(URLS[k]);
    templates.set(k, { scene: gltf.scene as Group, clips: gltf.animations });
    progress(++done / kinds.length);
  }));
}

function outlineMaterial(width: { value: number }, color: string) {
  const m = new MeshBasicMaterial({ color, side: BackSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uOutline = width;
    s.vertexShader = 'uniform float uOutline;\n' + s.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * uOutline;');
  };
  return m;
}

export interface PlayOptions { fade?: number; once?: boolean; speed?: number; restart?: boolean }

export class Character {
  readonly root = new Group();
  readonly bones = new Map<string, Bone>();
  private mixer: AnimationMixer;
  private actions = new Map<string, AnimationAction>();
  private current: AnimationAction | null = null;
  currentName = '';
  private materials: (MeshToonMaterial | MeshBasicMaterial)[] = [];
  private outlines: SkinnedMesh[] = [];
  readonly uniforms = { uRim: { value: new Color('#7fe9ff') }, uCamo: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 } };
  private outlineWidth = { value: 0.0065 };

  constructor(readonly kind: CharacterKind) {
    const t = templates.get(kind);
    if (!t) throw new Error(`character ${kind} not loaded`);
    const model = clone(t.scene) as Group;
    this.root.add(model);
    const meshes: SkinnedMesh[] = [];
    model.traverse((o) => {
      if ((o as Bone).isBone) this.bones.set(o.name, o as Bone);
      if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
    });
    for (const mesh of meshes) {
      const glow = mesh.name.endsWith('glow');
      // only the coated suit and mask are glossy, never skin or hair
      const glossy = (this.kind === 'hero' || this.kind === 'echo') && mesh.name !== 'face';
      const mat = glow
        ? new MeshBasicMaterial({ vertexColors: true, color: new Color(1.5, 1.5, 1.5) })
        : new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.uniforms);
        s.vertexShader = 'varying vec3 vRest;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
        s.fragmentShader = 'uniform vec3 uRim; uniform float uCamo; uniform float uTime; uniform float uFlash; varying vec3 vRest;\n' +
          s.fragmentShader.replace('#include <opaque_fragment>', `
            ${glow ? '' : `
            // woven fabric: fine diagonal threads that fade out with distance
            vec2 wv = vec2(vRest.x + vRest.z, vRest.y) * 190.0;
            float weave = sin(wv.x + wv.y) * sin(wv.x - wv.y);
            outgoingLight *= 1.0 + 0.09 * weave * (1.0 - smoothstep(0.6, 2.2, fwidth(wv.x)));
            float rim = 1.0 - abs(dot(normalize(vViewPosition), normal));
            outgoingLight += uRim * step(0.72, rim) * ${glossy ? '0.07' : '0.2'};
            // hard comic gloss on the coated panels
            float gloss = dot(reflect(-normalize(vec3(0.45, 0.75, 0.55)), normal), normalize(vViewPosition));
            float gloss2 = dot(reflect(-normalize(vec3(-0.75, 0.2, 0.45)), normal), normalize(vViewPosition));
            // latex: a soft sheen plus two hard highlights
            ${glossy ? 'outgoingLight += vec3(0.4, 0.46, 0.68) * (smoothstep(0.3, 1.0, gloss) * 0.07 + smoothstep(0.955, 0.99, gloss) * 0.09) + uRim * pow(rim, 3.5) * 0.08;' : ''}`}
            outgoingLight = mix(outgoingLight, vec3(1.0, 0.96, 0.85), uFlash);
            if (uCamo > 0.001) {
              float band = sin(vRest.y * 70.0 - uTime * 7.0 + sin(vRest.x * 30.0 + uTime * 2.0) * 2.0);
              float edge = ${glow ? '0.5' : 'pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0)'};
              diffuseColor.a = mix(1.0, 0.04 + edge * 0.45 + step(0.93, band) * 0.18, uCamo);
              outgoingLight = mix(outgoingLight, vec3(0.45, 0.85, 1.0), uCamo * 0.7);
            }
            #include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => (glow ? 'char-glow' : `char-toon-${glossy}`);
      mesh.material = mat;
      this.materials.push(mat);
      mesh.castShadow = !glow;
      mesh.frustumCulled = false;
      if (!glow) {
        // thinner ink on the face so eyes and nose stay clean
        const width = mesh.name === 'face' ? { value: 0.0022 } : this.outlineWidth;
        const line = new SkinnedMesh(mesh.geometry, outlineMaterial(width, kind === 'echo' ? '#2a0f45' : '#0d0b1e'));
        line.bind(mesh.skeleton, mesh.bindMatrix);
        line.frustumCulled = false;
        line.name = `${mesh.name}-outline`;
        mesh.parent!.add(line);
        this.outlines.push(line);
      }
    }
    this.mixer = new AnimationMixer(model);
    for (const c of t.clips) this.actions.set(c.name, this.mixer.clipAction(c));
    this.setMasked(true);
    this.play('idle', { fade: 0 });
  }

  /** swap the hero's mask for the bare face (models without a face ignore this) */
  setMasked(masked: boolean) {
    const hasFace = !!this.root.getObjectByName('face');
    this.root.traverse((o) => {
      if (o.name.startsWith('mask')) o.visible = masked || !hasFace;
      else if (o.name.startsWith('face')) o.visible = !masked;
    });
  }

  has(name: string) { return this.actions.has(name); }
  duration(name: string) { return this.actions.get(name)?.getClip().duration ?? 0.4; }

  play(name: string, o: PlayOptions = {}) {
    const next = this.actions.get(name);
    if (!next) return;
    next.timeScale = o.speed ?? 1;
    if (this.current === next && !o.restart) return;
    const fade = o.fade ?? 0.18;
    next.reset();
    next.setLoop(o.once ? LoopOnce : LoopRepeat, Infinity);
    next.clampWhenFinished = !!o.once;
    next.setEffectiveWeight(1);
    next.play();
    if (this.current && this.current !== next) {
      if (fade > 0) this.current.crossFadeTo(next, fade, false);
      else this.current.stop();
    }
    this.current = next;
    this.currentName = name;
  }

  update(dt: number) {
    this.uniforms.uTime.value += dt;
    this.mixer.update(dt);
  }

  setCamo(amount: number) {
    if (this.uniforms.uCamo.value === amount) return;
    this.uniforms.uCamo.value = amount;
    const on = amount > 0.001;
    for (const m of this.materials) {
      if (m.transparent !== on) { m.transparent = on; m.needsUpdate = true; }
      m.depthWrite = !on;
    }
    for (const o of this.outlines) o.visible = amount < 0.25;
  }

  worldPos(bone: string, out = new Vector3()) {
    const b = this.bones.get(bone);
    return b ? b.getWorldPosition(out) : out.copy(this.root.position);
  }

  /** Point an arm at a world position, blended over the current animation. */
  aimArm(side: 'L' | 'R', target: Vector3, weight: number) {
    const upper = this.bones.get(`upperArm${side}`), fore = this.bones.get(`foreArm${side}`), hand = this.bones.get(`hand${side}`);
    if (!upper || !fore || !hand || weight <= 0) return;
    this.root.updateMatrixWorld(true);
    const from = upper.getWorldPosition(new Vector3());
    const dir = target.clone().sub(from).normalize();
    const parentQ = upper.parent!.getWorldQuaternion(new Quaternion()).invert();
    dir.applyQuaternion(parentQ);
    const restUpper = fore.position.clone().normalize();
    const restFore = hand.position.clone().normalize();
    const qu = new Quaternion().setFromUnitVectors(restUpper, dir);
    const qf = new Quaternion().setFromUnitVectors(restFore, dir.clone().applyQuaternion(qu.clone().invert()));
    upper.quaternion.slerp(qu, weight);
    fore.quaternion.slerp(qf, weight);
  }

  dispose(parent: Object3D) {
    parent.remove(this.root);
    for (const m of this.materials) m.dispose();
    this.root.traverse((o) => { if ((o as Mesh).isMesh) (o as SkinnedMesh).skeleton?.dispose(); });
  }
}

export const BONE_NAMES = BONES.map((b) => b.name);
