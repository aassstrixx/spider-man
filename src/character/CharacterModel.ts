import {
  AnimationClip, AnimationMixer, BackSide, Bone, Color, Euler, Group, LoopOnce, LoopRepeat, Mesh,
  MeshBasicMaterial, MeshToonMaterial, Object3D, Quaternion, SkinnedMesh, Vector2, Vector3, Vector4,
  type AnimationAction, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { toonGradient } from '../fx/toon';
import { GLSL_SKY, skyUniform } from '../world/sky';
import heroUrl from '../assets/models/hero.glb?url';
import echoUrl from '../assets/models/echo.glb?url';
import gruntUrl from '../assets/models/grunt.glb?url';
import bruteUrl from '../assets/models/brute.glb?url';
import { BONES, FINGERS, clavicle, fingerQuat } from './rig';
import { isTrick } from './tricks';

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

type Surface = 'glow' | 'woven' | 'latex' | 'skin' | 'eye' | 'hair';

/**
 * The comic treatment of the figures, shared by all of them: `ink` scales the
 * outline weight and `dots` the halftone in the shadows (0 turns either off,
 * e.g. if a screen-wide pass draws its own).
 */
export const comic = { ink: { value: 1 }, dots: { value: 1 }, film: { value: 1 } };

/** hand-drawn timing: the fastest moves hold each pose for two frames of film */
const STRIKES = new Set(['punch1', 'punch2', 'kick', 'uppercut', 'airkick', 'burst', 'finisher', 'dodge', 'wallbounce']);
const HOLD = 1 / 12;
/** how rain-soaked the figures look, 0..1 (the weather may drive it) */
export const soak = { value: 1 };
/** size in pixels of the surface being drawn to, so line and dot sizes hold steady on screen */
const view = { value: new Vector2(1280, 720) };
const viewport = new Vector4();
const measure = (renderer: WebGLRenderer) => { renderer.getCurrentViewport(viewport); view.value.set(viewport.z, viewport.w); };

/** ink line: the back faces pushed out by a constant number of pixels */
function inkMaterial(uniforms: Record<string, { value: unknown }>, weight: number, drawn = false): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ color: '#0c0618', side: BackSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uView: view, uInk: comic.ink, uFilm: comic.film, uWeight: { value: weight } });
    s.vertexShader = 'uniform vec2 uView; uniform float uInk; uniform float uWeight; uniform float uFilm; uniform float uTime;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_SKINNING
        // (three flips the normal for back faces; flip it back)
        vec2 inkDir = -transformedNormal.xy;
        inkDir /= max(length(inkDir), 1e-4);
        // about 2.3 px at 1080p, thinning only when the figure is far away
        float inkPx = min(uView.y * 0.0021, 0.022 * projectionMatrix[1][1] * uView.y * 0.5 / max(gl_Position.w, 0.1)) * uWeight * uInk;
        ${drawn ? `// a pen line: swelling and thinning along the contour, redrawn twelve times a second
        float pen = sin(position.x * 31.0 + position.y * 17.0 + floor(uTime * 12.0) * 2.4) * sin(position.y * 23.0 - position.z * 29.0 + floor(uTime * 12.0) * 1.7);
        inkPx *= 1.0 + uFilm * (0.15 + 1.1 * pen);` : ''}
        gl_Position.xy += inkDir * max(inkPx, 0.0) * 2.0 / uView * gl_Position.w;
      #endif`);
    s.fragmentShader = 'uniform float uCamo; uniform vec3 uRim;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = mix(outgoingLight, uRim * 0.6, uCamo);
      diffuseColor.a *= 1.0 - uCamo * 0.8;
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `char-ink-${drawn}`;
  return mat;
}

/**
 * A pale edge just outside the pen line, so that the black figure stands off dark
 * streets and lit walls alike. Warm by day, a cool moonlit white after dark; it
 * grows a little as he gets smaller on screen.
 */
function haloMaterial(uniforms: Record<string, { value: unknown }>): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ color: '#ffffff', side: BackSide, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 16 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uView: view, uInk: comic.ink, uSky: skyUniform });
    s.vertexShader = 'uniform vec2 uView; uniform float uInk;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_SKINNING
        vec2 haloDir = -transformedNormal.xy;
        haloDir /= max(length(haloDir), 1e-4);
        float near = 0.022 * projectionMatrix[1][1] * uView.y * 0.5 / max(gl_Position.w, 0.1);
        float inkPx = min(uView.y * 0.0021, near) * uInk;
        float edgePx = min(uView.y * 0.0024, near * 1.2) * mix(0.8, 1.2, smoothstep(5.0, 14.0, gl_Position.w));
        gl_Position.xy += haloDir * (inkPx + edgePx) * 2.0 / uView * gl_Position.w;
      #endif`);
    s.fragmentShader = GLSL_SKY + 'uniform float uCamo;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      if (uCamo > 0.3) discard;
      outgoingLight = mix(vec3(0.92, 0.84, 0.72), vec3(0.42, 0.66, 1.0), NIGHT);
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'char-halo';
  return mat;
}

/**
 * Misregistered colour behind the contour, one shade to each side, which drags
 * out into jagged streaks behind a fast figure.
 */
function fringeMaterial(uniforms: Record<string, { value: unknown }>, color: string, side: 1 | -1): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ color, side: BackSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uView: view, uFilm: comic.film, uSide: { value: side } });
    s.vertexShader = 'uniform vec2 uView; uniform float uFilm; uniform float uSide; uniform float uTime; uniform vec3 uSmear;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_SKINNING
        vec2 outDir = -transformedNormal.xy;
        outDir /= max(length(outDir), 1e-4);
        // (thinner with distance, or the colours would swallow the black figure)
        float scale = min(1.0, 2.0 * projectionMatrix[1][1] / max(gl_Position.w, 0.1)) * uView.y / 1080.0;
        vec2 shift = outDir * 2.6 + vec2(uSide * 3.4, uSide * 1.0);
        // smear: what trails the motion is pulled back in uneven strokes
        vec3 way = (viewMatrix * vec4(uSmear, 0.0)).xyz;
        float behind = max(0.0, -dot(-transformedNormal, way));
        float stroke = step(0.45, fract(sin(dot(floor(position * vec3(22.0, 14.0, 22.0)), vec3(12.99, 78.23, 37.72)) + floor(uTime * 12.0)) * 43758.5));
        shift -= way.xy * behind * stroke * (19.0 + uSide * 4.0);
        // the strokes lie behind the figure, never across him
        vec4 deeper = projectionMatrix * (mvPosition - vec4(0.0, 0.0, 0.3 + 0.6 * step(0.05, behind * stroke), 0.0));
        gl_Position.z = deeper.z / deeper.w * gl_Position.w;
        gl_Position.xy += shift * scale * uFilm * 2.0 / uView * gl_Position.w;
        if (uFilm <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      #endif`);
    s.fragmentShader = 'uniform float uCamo;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      if (uCamo > 0.3) discard;
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'char-fringe';
  return mat;
}

/**
 * The hero is painted like an animation cel: three stepped tones with a brushed
 * edge, cool violet shadows against warm light, and a crisp rim that takes the
 * sun's colour on one side and a cool sky on the other.
 */
const PAINT = `
  vec3 view = normalize(vViewPosition);
  float nv = clamp(dot(view, normal), 0.0, 1.0);
  #if NUM_DIR_LIGHTS > 0
    vec3 sun = directionalLights[0].direction;
    vec3 sunColor = directionalLights[0].color;
  #else
    vec3 sun = vec3(0.6, 0.5, 0.6);
    vec3 sunColor = vec3(1.0, 0.75, 0.5);
  #endif
  vec3 tint = sunColor / max(0.001, max(sunColor.r, max(sunColor.g, sunColor.b)));
  // lean the key toward the camera so the side we see always has shape
  vec3 key = normalize(sun * 0.95 + vec3(0.3, 0.45, 0.75) * 0.42);
  float brush = paintNoise(vRest * 46.0) * 0.65 + paintNoise(vRest * 120.0) * 0.35 - 0.5;
  float facing = dot(normal, key) + brush * 0.2;
  float halfLit = smoothstep(-0.16, -0.1, facing);
  float lit = smoothstep(0.4, 0.45, facing);
  vec3 albedo = diffuseColor.rgb;
  vec3 shadow = albedo * vec3(0.4, 0.3, 0.66) + vec3(0.01, 0.005, 0.028);
  vec3 middle = albedo * vec3(0.8, 0.72, 0.84) + vec3(0.004);
  vec3 bright = albedo * mix(vec3(1.18, 1.1, 1.0), tint * 1.32, 0.42);
  vec3 painted = mix(mix(shadow, middle, halfLit), bright, lit);
  float edge = smoothstep(0.6, 0.66, 1.0 - nv + brush * 0.08);
  float sunSide = smoothstep(-0.15, 0.3, dot(normal.xy, normalize(sun.xy + vec2(0.001))));
  // halftone on the shadow side only: dots swell as the form turns from the light
  float pitch = max(4.0, uView.y * 0.0056);
  vec2 cell = mat2(0.7071, 0.7071, -0.7071, 0.7071) * gl_FragCoord.xy / pitch;
  float turned = 1.0 - smoothstep(-0.75, -0.08, dot(normal, key));
  float radius = 0.1 + 0.27 * turned;
  float dots = (1.0 - smoothstep(radius - 0.09, radius + 0.09, length(fract(cell) - 0.5))) * smoothstep(0.0, 0.25, turned) * uDots;
`;

const SHADING: Record<Exclude<Surface, 'glow'>, string> = {
  // the enemies' woven coats
  woven: `
    vec3 view = normalize(vViewPosition);
    float nv = clamp(dot(view, normal), 0.0, 1.0);
    vec2 wv = vec2(vRest.x + vRest.z, vRest.y) * 190.0;
    float weave = sin(wv.x + wv.y) * sin(wv.x - wv.y);
    outgoingLight *= 1.0 + 0.09 * weave * (1.0 - smoothstep(0.6, 2.2, fwidth(wv.x)));
    outgoingLight += uRim * step(0.72, 1.0 - nv) * 0.2;`,
  // glossy black latex: deep violet shadow and three clean tones, one hard-edged
  // shape of gloss, then a rim that is the sun on one side and cool sky on the other
  latex: `${PAINT}
    vec3 refl = reflect(-view, normal);
    // crisp cel edges: no brush grain on polished latex
    float clean = dot(normal, key);
    halfLit = smoothstep(-0.14, -0.11, clean);
    lit = smoothstep(0.5, 0.53, clean);
    float grey = dot(albedo, vec3(0.33));
    vec3 black = mix(albedo, vec3(grey), 0.65);
    vec3 deep = black * vec3(0.36, 0.3, 0.48) + vec3(0.0016, 0.001, 0.0035);
    vec3 half_ = black * 0.75 + vec3(0.0034, 0.003, 0.006);
    vec3 full_ = black * mix(vec3(1.0), tint * 1.25, 0.5) + vec3(0.008, 0.008, 0.014) + tint * 0.007;
    painted = mix(mix(deep, half_, halfLit), full_, lit);
    painted += vec3(0.022, 0.008, 0.05) * dots * (1.0 - halfLit);
    float k1 = length(vec2((refl.x - 0.52) / 0.17, (refl.y - 0.42) / 0.46)) + brush * 0.03;
    float k2 = length(vec2((refl.x + 0.8) / 0.1, (refl.y - 0.06) / 0.5)) + brush * 0.03;
    painted += mix(vec3(0.1, 0.11, 0.15), tint * 0.18, 0.4) * smoothstep(1.0, 0.9, k1);
    painted += vec3(0.28, 0.29, 0.33) * smoothstep(0.46, 0.38, k1);
    painted += vec3(0.07, 0.03, 0.09) * smoothstep(1.0, 0.86, k2);
    // (a narrower rim than on skin: thin limbs seen at a slant must not wash out)
    // far from the camera the rim widens and brightens, or he would sink into dark walls
    float far = smoothstep(5.0, 14.0, length(vViewPosition));
    float rim = smoothstep(0.71 - 0.2 * far, 0.76 - 0.2 * far, 1.0 - nv);
    painted += rim * mix(uRim * 0.34, mix(vec3(1.0, 0.45, 0.12), tint, 0.35) * 0.75, sunSide) * (1.0 + 0.45 * far);
    // rain: thin runs creeping down the latex and beads that catch the light
    float run = paintNoise(vec3(vRest.x * 70.0, vRest.y * 11.0 + uTime * 0.7, vRest.z * 70.0));
    float bead = paintNoise(vRest * 130.0 + vec3(0.0, uTime * 0.25, 0.0));
    float glint = smoothstep(0.73, 0.8, run) * 0.6 + smoothstep(0.8, 0.86, bead);
    painted += mix(uRim * 0.16, tint * 0.2, 0.4) * glint * (0.25 + 0.75 * halfLit) * uSoak;
    // a bright coloured edge off the lamps and signs: warm one side, the district's colour the other
    float edgeLine = smoothstep(0.84, 0.9, 1.0 - nv + brush * 0.05);
    painted += edgeLine * mix(uRim * 0.9 + vec3(0.02, 0.05, 0.1), vec3(1.0, 0.2, 0.42), sunSide) * 0.3 * uFilm * (1.0 - 0.85 * far);
    // finer screen dots spilling from the shadow toward the half tone
    float fine = 1.0 - smoothstep(0.18, 0.3, length(fract(mat2(0.9659, 0.2588, -0.2588, 0.9659) * gl_FragCoord.xy / max(3.0, uView.y * 0.0036)) - 0.5));
    painted += vec3(0.05, 0.008, 0.07) * fine * (1.0 - smoothstep(-0.55, 0.05, dot(normal, key))) * uFilm * uDots;
    outgoingLight = painted;`,
  skin: `${PAINT}
    // faces take broader, gentler steps than cloth, without the brush grain, so features don't break up
    float smoothFacing = dot(normal, normalize(key + vec3(0.0, 0.15, 0.7)));
    halfLit = smoothstep(-0.28, 0.14, smoothFacing);
    lit = smoothstep(0.54, 0.86, smoothFacing);
    painted = mix(mix(albedo * vec3(0.7, 0.52, 0.62), albedo * vec3(1.08, 0.98, 0.95), halfLit), bright * 1.16, lit);
    painted += albedo * 0.06;
    painted *= 1.0 - 0.24 * dots * (1.0 - halfLit);
    painted += smoothstep(0.84, 0.94, 1.0 - nv) * sunSide * vec3(0.9, 0.4, 0.14) * 0.14;
    outgoingLight = painted;`,
  hair: `${PAINT}
    painted = mix(painted, painted * 1.35 + tint * 0.008, lit);
    painted += edge * mix(uRim * 0.1, vec3(0.9, 0.38, 0.12) * 0.22, sunSide);
    outgoingLight = painted;`,
  eye: `
    vec3 view = normalize(vViewPosition);
    vec3 refl = reflect(-view, normal);
    outgoingLight = diffuseColor.rgb * 0.92;
    outgoingLight += vec3(0.9, 0.93, 1.0) * step(0.985, dot(refl, normalize(vec3(-0.35, 0.4, 0.84)))) * 0.6;`,
};

const NOISE = `
  float paintHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float paintNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(paintHash(i), paintHash(i + vec3(1, 0, 0)), f.x), mix(paintHash(i + vec3(0, 1, 0)), paintHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(paintHash(i + vec3(0, 0, 1)), paintHash(i + vec3(1, 0, 1)), f.x), mix(paintHash(i + vec3(0, 1, 1)), paintHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;

export interface PlayOptions { fade?: number; once?: boolean; speed?: number; restart?: boolean }

export class Character {
  readonly root = new Group();
  readonly bones = new Map<string, Bone>();
  private mixer: AnimationMixer;
  private actions = new Map<string, AnimationAction>();
  private current: AnimationAction | null = null;
  currentName = '';
  /** the share each clip has in the pose now, what it is heading for, and how fast (per second) */
  private weights = new Map<AnimationAction, { now: number; to: number; rate: number }>();
  private materials: (MeshToonMaterial | MeshBasicMaterial)[] = [];
  readonly uniforms = { uRim: { value: new Color('#5fd0ff') }, uCamo: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uSmear: { value: new Vector3() } };
  /** each aimed arm as it was last posed */
  private aimed = { L: { upper: new Quaternion(), fore: new Quaternion(), at: -1 }, R: { upper: new Quaternion(), fore: new Quaternion(), at: -1 } };
  /** time waiting to be drawn while a pose is held */
  private held = 0;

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
      const surface = this.surfaceOf(mesh.name);
      const glow = surface === 'glow';
      const mat = glow
        ? new MeshBasicMaterial({ vertexColors: true, color: new Color(1.5, 1.5, 1.5) })
        : new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.uniforms, { uView: view, uDots: comic.dots, uSoak: soak, uFilm: comic.film });
        s.vertexShader = 'varying vec3 vRest;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
        s.fragmentShader = 'uniform vec3 uRim; uniform float uCamo; uniform float uTime; uniform float uFlash; uniform vec2 uView; uniform float uDots; uniform float uSoak; uniform float uFilm; varying vec3 vRest;\n' + NOISE +
          s.fragmentShader.replace('#include <opaque_fragment>', `
            ${surface === 'glow' ? '' : `{${SHADING[surface]}}`}
            outgoingLight = mix(outgoingLight, vec3(1.0, 0.96, 0.85), uFlash);
            if (uCamo > 0.001) {
              float band = sin(vRest.y * 70.0 - uTime * 7.0 + sin(vRest.x * 30.0 + uTime * 2.0) * 2.0);
              float edge = ${glow ? '0.5' : 'pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0)'};
              diffuseColor.a = mix(1.0, 0.04 + edge * 0.45 + step(0.93, band) * 0.18, uCamo);
              outgoingLight = mix(outgoingLight, vec3(0.45, 0.85, 1.0), uCamo * 0.7);
            }
            #include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => `char-${surface}`;
      mesh.material = mat;
      this.materials.push(mat);
      mesh.castShadow = !glow;
      mesh.frustumCulled = false;
      mesh.onBeforeRender = measure;
      // no lines around lights or eyes; hair gets a fine one so brows and curls don't clot
      if (!glow && surface !== 'eye') {
        const line = inkMaterial(this.uniforms, surface === 'hair' ? 0.45 : surface === 'skin' ? 0.7 : 1, this.kind === 'hero');
        const ink = new SkinnedMesh(mesh.geometry, line);
        ink.name = 'ink';
        ink.bind(mesh.skeleton, mesh.bindMatrix);
        ink.frustumCulled = false;
        ink.onBeforeRender = measure;
        mesh.add(ink); // a child, so it hides together with a swapped mask
        this.materials.push(line);
        if (this.kind === 'hero') {
          const halo = haloMaterial(this.uniforms);
          const glowEdge = new SkinnedMesh(mesh.geometry, halo);
          glowEdge.name = 'halo';
          glowEdge.bind(mesh.skeleton, mesh.bindMatrix);
          glowEdge.frustumCulled = false;
          glowEdge.onBeforeRender = measure;
          mesh.add(glowEdge);
          this.materials.push(halo);
        }
        if (this.kind === 'hero') for (const [color, side] of [['#d02c6c', -1], ['#22a6c0', 1]] as const) {
          const fringe = fringeMaterial(this.uniforms, color, side);
          const echo = new SkinnedMesh(mesh.geometry, fringe);
          echo.name = 'fringe';
          echo.bind(mesh.skeleton, mesh.bindMatrix);
          echo.frustumCulled = false;
          echo.onBeforeRender = measure;
          mesh.add(echo);
          this.materials.push(fringe);
        }
      }
    }
    this.mixer = new AnimationMixer(model);
    for (const c of t.clips) this.actions.set(c.name, this.mixer.clipAction(c));
    this.setMasked(true);
    this.play('idle', { fade: 0 });
  }

  /** mesh names written by tools/buildModels.ts decide the material */
  private surfaceOf(name: string): Surface {
    if (name.endsWith('glow')) return 'glow';
    if (this.kind === 'grunt' || this.kind === 'brute') return 'woven';
    if (name.endsWith('skin')) return 'skin';
    if (name.endsWith('eye')) return 'eye';
    if (name.endsWith('hair')) return 'hair';
    return 'latex';
  }

  /** swap the hero's mask for the bare face (models without a face ignore this) */
  setMasked(masked: boolean) {
    let hasFace = false;
    this.root.traverse((o) => { hasFace ||= o.name.startsWith('face'); });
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
    this.held = 0;
    const was = this.weights.get(next)?.now ?? 0;
    // a clip still showing in the mix carries on rather than jumping back to its start
    if (!was || (o.restart && was < 0.5)) next.reset();
    else if (o.restart) next.time = 0;
    // one stride hands over to the next in step
    const strides = ['walk', 'run', 'sprint'];
    if (this.current && strides.includes(name) && strides.includes(this.currentName)) {
      next.time = (this.current.time / this.current.getClip().duration) * next.getClip().duration;
    }
    next.setLoop(o.once ? LoopOnce : LoopRepeat, Infinity);
    next.clampWhenFinished = !!o.once;
    next.enabled = true;
    next.paused = false;
    next.play();
    this.mixTo(new Map([[next, 1]]), fade);
    this.current = next;
    this.currentName = name;
  }

  /**
   * Hold a pose mixed from several clips, for movement that runs through shapes
   * continuously. Call every step with the shares wanted; `name` labels the mix.
   */
  blend(shares: Record<string, number>, name: string, fade = 0.2) {
    const want = new Map<AnimationAction, number>();
    for (const [clip, w] of Object.entries(shares)) {
      const a = this.actions.get(clip);
      if (!a || w <= 1e-3) continue;
      if (!this.weights.has(a)) {
        a.reset().setLoop(LoopRepeat, Infinity).play();
        a.timeScale = 1;
      }
      want.set(a, w);
    }
    // time held back by a pose on twos belongs to the clip being left, not to the change
    if (this.currentName !== name) this.held = 0;
    this.mixTo(want, fade);
    this.current = null;
    this.currentName = name;
  }

  private mixTo(want: Map<AnimationAction, number>, fade: number) {
    const rate = fade > 0 ? 1 / fade : 1e6;
    for (const [a, w] of this.weights) {
      w.to = want.get(a) ?? 0;
      w.rate = rate;
    }
    for (const [a, to] of want) if (!this.weights.has(a)) this.weights.set(a, { now: this.weights.size ? 0 : to, to, rate });
  }

  /** move every share towards what it should be, keeping the whole at one */
  private settle(dt: number) {
    let sum = 0;
    for (const [a, w] of this.weights) {
      const step = w.rate * dt;
      w.now += Math.max(-step, Math.min(step, w.to - w.now));
      if (w.now <= 0 && w.to <= 0) {
        a.stop();
        this.weights.delete(a);
      } else sum += w.now;
    }
    for (const [a, w] of this.weights) a.setEffectiveWeight(sum > 0 ? w.now / sum : 0);
  }

  /** bones bent by code on top of the clip, with what the clip had */
  private bent = new Map<Bone, Quaternion>();
  private bend(bone: Bone | undefined) {
    if (bone && !this.bent.has(bone)) this.bent.set(bone, bone.quaternion.clone());
    return bone;
  }

  /** legs, back and head as they were last shown */
  private shown = new Map<Bone, Quaternion>();

  /**
   * Cross-fades between far-apart poses can turn a joint a long way in one step.
   * Called after everything has posed the body, this lets it travel no faster
   * than `rate` radians a second.
   */
  easePose(dt: number, rate: number) {
    for (const name of ['spine', 'chest', 'head', 'thighL', 'shinL', 'thighR', 'shinR']) {
      const bone = this.bones.get(name);
      if (!bone) continue;
      let was = this.shown.get(bone);
      if (!was) this.shown.set(bone, (was = bone.quaternion.clone()));
      if (bone.quaternion.angleTo(was) > rate * dt) {
        this.bend(bone);
        bone.quaternion.copy(was.rotateTowards(bone.quaternion, rate * dt));
      } else was.copy(bone.quaternion);
    }
  }

  update(dt: number) {
    this.uniforms.uTime.value += dt;
    // the mixer only writes bones whose value changed, so hand them back first
    for (const [bone, q] of this.bent) bone.quaternion.copy(q);
    this.bent.clear();
    this.held += dt;
    const onTwos = this.kind === 'hero' && comic.film.value > 0.8 && (STRIKES.has(this.currentName) || isTrick(this.currentName));
    if (onTwos && this.held < HOLD - 1e-4) return;
    this.settle(this.held);
    this.mixer.update(this.held);
    this.held = 0;
  }

  setCamo(amount: number) {
    if (this.uniforms.uCamo.value === amount) return;
    this.uniforms.uCamo.value = amount;
    const on = amount > 0.001;
    for (const m of this.materials) {
      if (m.transparent !== on) { m.transparent = on; m.needsUpdate = true; }
      m.depthWrite = !on;
    }
  }

  worldPos(bone: string, out = new Vector3()) {
    const b = this.bones.get(bone);
    return b ? b.getWorldPosition(out) : out.copy(this.root.position);
  }

  /**
   * Point an arm at a world position, blended over the current animation.
   * `extend` below one keeps the elbow folded (the draw before a throw, a hand
   * held ready); `curl` closes the fingers: open at 0, a fist on the rope at 1.
   */
  aimArm(side: 'L' | 'R', target: Vector3, weight: number, extend = 1, curl = 1) {
    const shoulder = this.bones.get(`shoulder${side}`), upper = this.bones.get(`upperArm${side}`);
    const fore = this.bones.get(`foreArm${side}`), hand = this.bones.get(`hand${side}`);
    if (!shoulder || !upper || !fore || !hand || weight <= 0) return;
    const s = side === 'L' ? 1 : -1;
    this.root.updateMatrixWorld(true);
    const world = target.clone().sub(upper.getWorldPosition(new Vector3())).normalize();
    // the collarbone lifts first, then the arm is solved relative to it
    const inChest = world.clone().applyQuaternion(shoulder.parent!.getWorldQuaternion(new Quaternion()).invert());
    const lift = clavicle([inChest.x, inChest.y, inChest.z], s);
    for (const b of [shoulder, upper, fore, hand, this.bones.get(`delt${side}`)]) this.bend(b);
    shoulder.quaternion.slerp(new Quaternion().setFromEuler(new Euler(lift[0], lift[1], lift[2], 'YXZ')), weight);
    shoulder.updateMatrixWorld(true);
    const dir = world.applyQuaternion(shoulder.getWorldQuaternion(new Quaternion()).invert());
    const restUpper = fore.position.clone().normalize();
    const restFore = hand.position.clone().normalize();
    const fold = (1 - Math.max(0, Math.min(1, extend))) * 1.9;
    // folding draws the elbow down and back while the hand stays on its way to the target
    const forward = new Vector3(0, 0, 1).addScaledVector(restUpper, -restUpper.z).normalize();
    const hinge = new Vector3().crossVectors(restUpper, forward).normalize();
    // raised by way of the front, so the shoulder never flips when the line is straight overhead
    const via = new Vector3(s * 0.5, 0.1, 0.86).normalize();
    const qu = new Quaternion().setFromUnitVectors(via, dir).multiply(new Quaternion().setFromUnitVectors(restUpper, via));
    const axis = hinge.clone().applyQuaternion(qu);
    qu.premultiply(new Quaternion().setFromAxisAngle(axis, -fold * 0.55));
    const qf = new Quaternion().setFromUnitVectors(restFore, restUpper).premultiply(new Quaternion().setFromAxisAngle(hinge, fold));
    upper.quaternion.slerp(qu, weight);
    fore.quaternion.slerp(qf, weight);
    // however the two poses lie to each other, a joint never jumps between steps
    const now = this.uniforms.uTime.value, was = this.aimed[side];
    if (now - was.at < 0.1) {
      const most = 21 * Math.max(now - was.at, 1 / 240);
      upper.quaternion.copy(was.upper.rotateTowards(upper.quaternion, most));
      fore.quaternion.copy(was.fore.rotateTowards(fore.quaternion, most));
    }
    was.upper.copy(upper.quaternion);
    was.fore.copy(fore.quaternion);
    was.at = now;
    this.bones.get(`delt${side}`)?.quaternion.identity().slerp(upper.quaternion, 0.5);
    hand.quaternion.slerp(new Quaternion(), weight);
    const grip = 0.15 + 1.2 * curl;
    for (const f of FINGERS) for (const j of [1, 2] as const) this.bend(this.bones.get(`${f}${j}${side}`))?.quaternion.slerp(fingerQuat(f, j, s, grip, (1 - curl) * 0.9), weight);
  }

  /**
   * Turn a bone a little on top of the clip, about axes of its parent: `x` leans
   * forward (or swings a hanging leg back), `y` turns to the left, `z` tips.
   */
  nudge(name: string, x: number, y = 0, z = 0) {
    const bone = this.bend(this.bones.get(name));
    if (bone) bone.quaternion.premultiply(new Quaternion().setFromEuler(new Euler(x, y, z, 'YXZ')));
  }

  /** how far the chest and head would have to turn to face a point: yaw (left +) and pitch (down +) */
  bearing(target: Vector3): { yaw: number; pitch: number } {
    const chest = this.bones.get('chest');
    if (!chest) return { yaw: 0, pitch: 0 };
    chest.updateWorldMatrix(true, false);
    const d = target.clone().sub(chest.getWorldPosition(new Vector3())).applyQuaternion(chest.getWorldQuaternion(new Quaternion()).invert());
    // the sine, not the bearing: a point overhead or behind must not make the shoulders flip
    const len = d.length() || 1;
    return { yaw: Math.asin(d.x / len), pitch: -Math.atan2(d.y, Math.hypot(d.x, d.z)) };
  }

  dispose(parent: Object3D) {
    parent.remove(this.root);
    for (const m of this.materials) m.dispose();
    this.root.traverse((o) => { if ((o as Mesh).isMesh) (o as SkinnedMesh).skeleton?.dispose(); });
  }
}

export const BONE_NAMES = BONES.map((b) => b.name);
