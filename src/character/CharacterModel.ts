import {
  AnimationClip, AnimationMixer, BackSide, Bone, Color, Euler, Group, LoopOnce, LoopRepeat, Matrix4, Mesh,
  MeshBasicMaterial, MeshToonMaterial, Object3D, Quaternion, SkinnedMesh, Vector2, Vector3, Vector4,
  type AnimationAction, type WebGLRenderer, Texture, TextureLoader,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { toonGradient } from '../fx/toon';
import { GLSL_SKY, skyUniform } from '../world/sky';
import { heroAfter, heroPhoto, PHOTO_SURFACES } from '../render/heroPhoto';
import heroUrl from '../assets/models/hero.glb?url';
import echoUrl from '../assets/models/echo.glb?url';
import gruntUrl from '../assets/models/grunt.glb?url';
import bruteUrl from '../assets/models/brute.glb?url';
import emblemUrl from '../assets/textures/emblem_a.png?url';
import { BONES, FINGERS, clavicle, fingerQuat } from './rig';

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

/** the same clip with left and right exchanged: the line in the other hand */
function mirrored(clip: AnimationClip): AnimationClip {
  const tracks = clip.tracks.map((t) => {
    const [bone, prop] = t.name.split('.');
    const other = bone.endsWith('L') ? `${bone.slice(0, -1)}R` : bone.endsWith('R') ? `${bone.slice(0, -1)}L` : bone;
    const out = t.clone();
    out.name = `${other}.${prop}`;
    const v = out.values;
    if (prop === 'quaternion') for (let i = 0; i < v.length; i += 4) { v[i + 1] = -v[i + 1]; v[i + 2] = -v[i + 2]; }
    else for (let i = 0; i < v.length; i += 3) v[i] = -v[i];
    return out;
  });
  return new AnimationClip(`${clip.name}~`, clip.duration, tracks);
}

/**
 * Loads the rigged GLB characters. Any model that keeps the bone names from
 * rig.ts and the same clip names can be dropped into assets/models.
 */
export async function loadCharacters(progress: (p: number) => void): Promise<void> {
  const kinds = Object.keys(URLS) as CharacterKind[];
  let done = 0;
  emblem.value = await new TextureLoader().loadAsync(emblemUrl);
  emblem.value.anisotropy = 4;
  await Promise.all(kinds.map(async (k) => {
    const gltf = await parse(URLS[k]);
    if (k === 'hero') for (const c of [...gltf.animations]) if (/^(line_|hang_|swing|catch_|release)/.test(c.name)) gltf.animations.push(mirrored(c));
    templates.set(k, { scene: gltf.scene as Group, clips: gltf.animations });
    progress(++done / kinds.length);
  }));
}

type Surface = 'glow' | 'woven' | 'latex' | 'skin' | 'eye' | 'hair' | 'mark';

/**
 * The comic treatment of the figures, shared by all of them: `ink` scales the
 * outline weight and `dots` the halftone in the shadows (0 turns either off,
 * e.g. if a screen-wide pass draws its own).
 */
export const comic = { ink: { value: 1 }, dots: { value: 1 }, film: { value: 1 }, twos: { value: 1 } };

/** the hero is drawn like a cartoon figure: a new pose twelve times a second */
export const HOLD = 1 / 12;

/** the spider painted on the suit; another painting can be put in its place */
export const emblem = { value: null as Texture | null };

/** how rain-soaked the figures look, 0..1 (the weather may drive it) */
export const soak = { value: 1 };
/** size in pixels of the surface being drawn to, so dot sizes hold steady on screen */
const view = { value: new Vector2(1280, 720) };
const viewport = new Vector4();
const measure = (renderer: WebGLRenderer) => { renderer.getCurrentViewport(viewport); view.value.set(viewport.z, viewport.w); };

/** ink line: the back faces pushed out by a constant number of pixels */
function inkMaterial(uniforms: Record<string, { value: unknown }>, weight: number): MeshBasicMaterial {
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
        // a pen line: swelling and thinning along the contour, redrawn twelve times a second
        float pen = sin(position.x * 31.0 + position.y * 17.0 + floor(uTime * 12.0) * 2.4) * sin(position.y * 23.0 - position.z * 29.0 + floor(uTime * 12.0) * 1.7);
        inkPx *= 1.0 + uFilm * (0.15 + 1.1 * pen);
        gl_Position.xy += inkDir * max(inkPx, 0.0) * 2.0 / uView * gl_Position.w;
        if (uInk <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      #endif`);
    s.fragmentShader = 'uniform float uCamo; uniform vec3 uRim;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight = mix(outgoingLight, uRim * 0.6, uCamo);
      diffuseColor.a *= 1.0 - uCamo * 0.8;
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'char-ink';
  return mat;
}

/**
 * An edge of light just outside the pen line, so that the black figure stands off
 * dark streets and lit walls alike: cool down one side of him, red down the other.
 * It grows a little as he gets smaller on screen.
 */
function haloMaterial(uniforms: Record<string, { value: unknown }>): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({ color: '#ffffff', side: BackSide, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 16 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uView: view, uInk: comic.ink, uSky: skyUniform });
    s.vertexShader = 'uniform vec2 uView; uniform float uInk; varying float vSide;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_SKINNING
        vec2 haloDir = -transformedNormal.xy;
        haloDir /= max(length(haloDir), 1e-4);
        vSide = haloDir.x;
        float near = 0.022 * projectionMatrix[1][1] * uView.y * 0.5 / max(gl_Position.w, 0.1);
        float inkPx = min(uView.y * 0.0021, near);
        float edgePx = min(uView.y * 0.0024, near * 1.2) * mix(0.8, 1.2, smoothstep(5.0, 14.0, gl_Position.w));
        gl_Position.xy += haloDir * (inkPx + edgePx) * uInk * 2.0 / uView * gl_Position.w;
        if (uInk <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      #endif`);
    s.fragmentShader = GLSL_SKY + 'uniform float uCamo; varying float vSide;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `
      if (uCamo > 0.3) discard;
      outgoingLight = mix(mix(vec3(0.62, 0.8, 1.0), vec3(1.0, 0.09, 0.1), smoothstep(-0.25, 0.25, vSide)), mix(vec3(0.3, 0.55, 1.0), vec3(0.9, 0.05, 0.12), smoothstep(-0.25, 0.25, vSide)), NIGHT);
      #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'char-halo';
  return mat;
}

/**
 * Misregistered colour behind the contour, one shade to each side, which drags
 * out into jagged streaks behind a fast figure, the strokes redrawn with him.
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

/**
 * The colouring of the hero's own suit, worked out on the figure at rest so that
 * it moves with him: black latex, a red shard down each flank and red boots, all
 * cut in straight facets like the rift spider. No seams or stripes on the black.
 */
const CLOTH = `
  float inside(float d) { float a = fwidth(d) + 1e-5; return smoothstep(-a, a, d); }
  /**
   * The spider painted across his chest, and larger across his back (see
   * tools/emblem.py): x paint, y glow, z how deep a red. Laid on from the front
   * and from behind, so it keeps to the trunk and moves with it.
   */
  vec3 suitMark(vec3 p, vec3 rn) {
    float front = smoothstep(0.04, 0.3, rn.z), back = smoothstep(0.04, 0.3, -rn.z);
    float trunk = 1.0 - smoothstep(0.138, 0.156, abs(p.x));
    vec2 q = p.z > -0.02 ? p.xy : vec2(-p.x, (p.y - 1.262) / 1.1 + 1.262);
    q.x /= p.z > -0.02 ? 1.0 : 1.1;
    vec2 uv = (q - vec2(-0.17, 1.07)) / vec2(0.34, 0.38);
    float within = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    return texture2D(uEmblem, uv).rgb * (p.z > -0.02 ? front : back) * trunk * within;
  }
  /** straight from (x0, y0) to (x1, y1), for x between them */
  float facet(float x, float x0, float y0, float x1, float y1) { return mix(y0, y1, clamp((x - x0) / (x1 - x0), 0.0, 1.0)); }
  /**
   * x: red, y: the darker red of the boot's own lines. No branches: an edge found
   * inside one leaves a hairline of wrong pixels where the branch begins.
   */
  vec2 suitCut(vec3 p) {
    float ax = abs(p.x), y = p.y;
    // the flanks: from under the arm to the waist, the inner edge broken twice
    float edge = y < 1.015 ? facet(y, 0.94, 0.104, 1.015, 0.064) : y < 1.14 ? facet(y, 1.015, 0.064, 1.14, 0.098) :
      y < 1.19 ? facet(y, 1.14, 0.098, 1.19, 0.086) : facet(y, 1.19, 0.086, 1.33, 0.15);
    float flank = min(min(ax - edge, 0.19 - ax), min(y - 0.945 - (ax - 0.09) * 0.6, 1.29 + (ax - 0.13) * 1.5 - y));
    // the boots: over the ankle to low on the shin, the top cut into shards
    // (the way round the leg: 0 in front, positive to the outside, pi behind)
    float round_ = atan(ax - 0.104, p.z + 0.005);
    float t = abs(round_);
    float top = round_ >= 0.0
      ? (t < 0.75 ? facet(t, 0.0, 0.362, 0.75, 0.292) : t < 1.6 ? facet(t, 0.75, 0.292, 1.6, 0.338) : facet(t, 1.6, 0.338, 3.1416, 0.27))
      : (t < 0.95 ? facet(t, 0.0, 0.362, 0.95, 0.284) : facet(t, 0.95, 0.284, 3.1416, 0.27));
    float boot = inside(top - y);
    // the boot's own lines: along its top, round the sole, and down the front
    float stripe = min(min(0.0042 - abs(ax - 0.104 - p.z * 0.05), p.z - 0.02), y - 0.05);
    float dark = boot * max(max(inside(y - top + 0.017), inside(0.022 - y)), inside(stripe));
    return vec2(max(inside(flank), boot), dark);
  }
`;

/**
 * Gloss that answers to the light as a real surface does: the sun, the sky above,
 * the street below and a bright band along the horizon mirrored in it. Expects
 * `base` (colour) and `rough`.
 */
const GLOSS = `
  vec3 view = normalize(vViewPosition);
  #if NUM_DIR_LIGHTS > 0
    vec3 sunDir = directionalLights[0].direction, sunCol = directionalLights[0].color;
  #else
    vec3 sunDir = vec3(0.6, 0.5, 0.6), sunCol = vec3(2.0, 1.5, 1.0);
  #endif
  #if NUM_HEMI_LIGHTS > 0
    vec3 skyCol = hemisphereLights[0].skyColor, groundCol = hemisphereLights[0].groundColor, upDir = hemisphereLights[0].direction;
  #else
    vec3 skyCol = vec3(0.6, 0.6, 0.8), groundCol = vec3(0.25, 0.2, 0.2), upDir = vec3(0.0, 1.0, 0.0);
  #endif
  vec3 n = normal;
  float nv = clamp(dot(view, n), 0.02, 1.0);
  float ndl = max(dot(n, sunDir), 0.0);
  vec3 sky = mix(groundCol, skyCol, dot(n, upDir) * 0.5 + 0.5);
  // diffuse, with a little light from the camera's side so the shape always reads
  vec3 painted = base * (sunCol * ndl * 0.32 + sky * 0.36 + (sunCol + skyCol) * 0.05 * nv);
  vec3 hv = normalize(sunDir + view);
  float a2 = rough * rough * rough * rough;
  float nh = max(dot(n, hv), 0.0), vh = max(dot(view, hv), 0.0), k = rough * rough * 0.5;
  float D = a2 / (3.14159 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  float F = 0.045 + 0.955 * pow(1.0 - vh, 5.0);
  float G = 0.25 / ((ndl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  painted += sunCol * D * F * G * ndl;
  // what the skin mirrors
  vec3 rw = inverseTransformDirection(reflect(-view, n), viewMatrix);
  vec3 env = mix(groundCol * 0.35, skyCol, smoothstep(-0.2, 0.5, rw.y));
  env += (skyCol + sunCol * 0.2) * exp(-pow((rw.y - 0.1) / 0.13, 2.0)) * 0.9;
  env += skyCol * exp(-pow((rw.y - 0.72) / 0.1, 2.0)) * 0.6;
  painted += env * (0.022 + 0.34 * pow(1.0 - nv, 4.0));
`;

const SHADING: Record<Exclude<Surface, 'glow'>, string> = {
  // the emblem and lenses: the same gloss in red, holding their colour after dark
  mark: `
    vec3 base = diffuseColor.rgb;
    float rough = 0.3;
    ${GLOSS}
    painted += base * 0.2;
    outgoingLight = painted;`,
  // the enemies' woven coats
  woven: `
    vec3 view = normalize(vViewPosition);
    float nv = clamp(dot(view, normal), 0.0, 1.0);
    vec2 wv = vec2(vRest.x + vRest.z, vRest.y) * 190.0;
    float weave = sin(wv.x + wv.y) * sin(wv.x - wv.y);
    outgoingLight *= 1.0 + 0.09 * weave * (1.0 - smoothstep(0.6, 2.2, fwidth(wv.x)));
    outgoingLight += uRim * step(0.72, 1.0 - nv) * 0.2;`,
  // black latex, lit as a real surface, with a soft rim kept from the comic look
  latex: `
    vec3 base = diffuseColor.rgb;
    float rough = 0.38;
    vec3 mark = vec3(0.0);
    float red = 0.0;
    if (uSuit > 0.5) {
      vec2 cut = suitCut(vRest);
      mark = suitMark(vRest, vRestN);
      // deep satin black, not wet latex
      base = vec3(0.003, 0.0034, 0.0058);
      rough = 0.6;
      base = mix(base, vec3(0.6, 0.008, 0.018), cut.x);
      base = mix(base, vec3(0.16, 0.002, 0.008), cut.y);
      base = mix(base, mix(vec3(0.75, 0.008, 0.016), vec3(0.16, 0.001, 0.006), mark.z), mark.x);
      red = max(cut.x * (1.0 - cut.y), mark.x * (1.0 - 0.75 * mark.z));
    }
    ${GLOSS}
    // drawn styles: the light on the latex in flat steps with a brushed edge, the
    // gleams cut out hard as an inker leaves them, printed dots down the shade
    if (uFilm > 0.0) {
      vec3 key = normalize(sunDir * 0.95 + vec3(0.3, 0.45, 0.75) * 0.42);
      float brush = paintNoise(vRest * 46.0) * 0.65 + paintNoise(vRest * 120.0) * 0.35 - 0.5;
      float facing = dot(n, key) + brush * 0.2;
      float halfLit = smoothstep(-0.16, -0.1, facing), lit = smoothstep(0.4, 0.45, facing);
      vec3 cel = base * (sunCol * (0.1 * halfLit + 0.24 * lit) + sky * 0.34 + (sunCol + skyCol) * 0.03) * mix(vec3(0.6, 0.46, 0.95), vec3(1.0), halfLit);
      cel += sunCol * 0.1 * smoothstep(0.11, 0.14, D * F * G * ndl);
      cel += (skyCol + sunCol * 0.2) * 0.07 * smoothstep(0.6, 0.66, 1.0 - nv + brush * 0.08) * (0.4 + 0.6 * halfLit);
      float pitch = max(4.0, uView.y * 0.0056);
      vec2 cell = mat2(0.7071, 0.7071, -0.7071, 0.7071) * gl_FragCoord.xy / pitch;
      float turned = 1.0 - smoothstep(-0.75, -0.08, dot(n, key));
      float radius = 0.1 + 0.27 * turned;
      float speck = (1.0 - smoothstep(radius - 0.09, radius + 0.09, length(fract(cell) - 0.5))) * smoothstep(0.0, 0.25, turned) * uDots;
      cel = mix(cel, cel * 0.45 + vec3(0.02, 0.008, 0.05), speck);
      painted = mix(painted, cel, 0.7 * uFilm);
    }
    // far from the camera the rim widens and brightens, or he would sink into dark walls
    float far = smoothstep(5.0, 14.0, length(vViewPosition));
    if (uSuit > 0.5) {
      // painted like a panel of a film: the form picked out in cool brush
      // strokes that run down the body, broad and faint, then narrow and bright
      float stroke = paintNoise(vRest * vec3(84.0, 11.0, 46.0)) * 0.7 + paintNoise(vRest * vec3(190.0, 24.0, 110.0)) * 0.3 - 0.5;
      float key = dot(n, vec3(-0.53, 0.5, 0.685)) + stroke * 0.13;
      float counter = dot(n, vec3(0.82, 0.12, 0.56)) + stroke * 0.12;
      // under the mirrored sky of latex the black would turn grey: most of it goes
      painted = mix(painted, base * (sky * 0.5 + sunCol * ndl * 0.34), 0.72 * (1.0 - red));
      vec3 cool = vec3(0.002, 0.004, 0.012) * smoothstep(0.66, 0.72, key) + vec3(0.007, 0.014, 0.04) * smoothstep(0.87, 0.9, key)
        + vec3(0.075, 0.14, 0.3) * smoothstep(0.962, 0.976, key) + vec3(0.004, 0.007, 0.022) * smoothstep(0.91, 0.95, counter);
      painted += cool * (1.0 - red) * (0.8 + 0.25 * (1.0 - far));
      // the red holds its colour in shade and at night, and glows round the spider
      painted = mix(painted, painted * (0.78 + 0.5 * stroke) + base * 0.42, red);
      painted += vec3(0.85, 0.012, 0.03) * mark.y * (0.055 + 0.2 * far);
    }
    // (the style can switch this edge of light off, see render/look.ts)
    painted += smoothstep(0.62 - 0.14 * far, 0.95, 1.0 - nv) * uRim * (0.1 + 0.22 * far) * (PHOTO > 0.5 ? RIMLIGHT : 1.0);
    // the hero's drawn edge of light: a thin cool line down the side of him turned
    // left on screen, a red one down the side turned right
    if (uSuit > 0.5) {
      vec3 edgeLight = mix(vec3(0.3, 0.52, 0.95), vec3(0.95, 0.04, 0.06), smoothstep(-0.2, 0.2, n.x));
      painted = mix(painted, edgeLight, 0.85 * smoothstep(0.71, 0.8, 1.0 - nv) * (PHOTO > 0.5 ? RIMLIGHT : 1.0));
    }
    // rain: thin runs creeping down the latex and beads that catch the light
    float run = paintNoise(vec3(vRest.x * 70.0, vRest.y * 11.0 + uTime * 0.7, vRest.z * 70.0));
    float bead = paintNoise(vRest * 130.0 + vec3(0.0, uTime * 0.25, 0.0));
    painted += (skyCol + sunCol * 0.2) * 0.022 * (smoothstep(0.73, 0.8, run) * 0.6 + smoothstep(0.8, 0.86, bead) * (1.0 - uSuit)) * uSoak * (1.0 - 0.6 * uSuit);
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
  /** every bone, the pose last drawn and the live one put by while the drawing shows (10 numbers a bone) */
  private skeleton: Bone[] = [];
  private drawn = new Float32Array(0);
  private live = new Float32Array(0);
  private covered = false;
  /** each aimed arm as it was last posed */
  private aimed = { L: { upper: new Quaternion(), fore: new Quaternion(), at: -1 }, R: { upper: new Quaternion(), fore: new Quaternion(), at: -1 } };
  /** the line is in the left hand: clips drawn for the right are played mirrored */
  mirror = false;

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
    model.traverse((o) => { if ((o as Bone).isBone) this.skeleton.push(o as Bone); });
    this.drawn = new Float32Array(this.skeleton.length * 10);
    this.live = new Float32Array(this.skeleton.length * 10);
    for (const mesh of meshes) {
      const surface = this.surfaceOf(mesh.name);
      const glow = surface === 'glow';
      const mat = glow
        ? new MeshBasicMaterial({ vertexColors: true, color: new Color(1.5, 1.5, 1.5) })
        : new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
      mat.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.uniforms, { uView: view, uDots: comic.dots, uSoak: soak, uFilm: comic.film, uSuit: { value: this.kind === 'hero' ? 1 : 0 }, uEmblem: emblem });
        s.vertexShader = 'varying vec3 vRest; varying vec3 vRestN;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;\nvRestN = normal;');
        s.fragmentShader = 'uniform vec3 uRim; uniform float uCamo; uniform float uTime; uniform float uFlash; uniform vec2 uView; uniform float uDots; uniform float uSoak; uniform float uFilm; uniform float uSuit; uniform sampler2D uEmblem; varying vec3 vRest; varying vec3 vRestN;\n' + NOISE + CLOTH +
          s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            ${heroPhoto(surface)}`).replace('#include <opaque_fragment>', `
            ${surface === 'glow' ? '' : PHOTO_SURFACES.has(surface) ? `if (PHOTO < 0.5) {${SHADING[surface]}}` : `{${SHADING[surface]}}`}
            ${heroAfter(surface)}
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
      // (the emblem lies a hair off the suit)
      if (surface === 'mark') Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
      mesh.material = mat;
      this.materials.push(mat);
      mesh.castShadow = !glow;
      mesh.frustumCulled = false;
      mesh.onBeforeRender = measure;
      // the hero's pen line, pale edge and colours out of register; none round his
      // lenses or emblem, and a fine line only on skin and hair so faces don't clot
      if (this.kind !== 'hero' || glow || surface === 'eye' || surface === 'mark') continue;
      const layers = [
        ['ink', inkMaterial(this.uniforms, surface === 'hair' ? 0.45 : surface === 'skin' ? 0.7 : 1)],
        ['halo', haloMaterial(this.uniforms)],
        ['fringe', fringeMaterial(this.uniforms, '#d02c6c', -1)],
        ['fringe', fringeMaterial(this.uniforms, '#22a6c0', 1)],
      ] as const;
      for (const [name, material] of layers) {
        const layer = new SkinnedMesh(mesh.geometry, material);
        layer.name = name;
        layer.bind(mesh.skeleton, mesh.bindMatrix);
        layer.frustumCulled = false;
        layer.onBeforeRender = measure;
        mesh.add(layer); // a child, so it hides together with a swapped mask
        this.materials.push(material);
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
    if (name.endsWith('mark')) return 'mark';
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
  private action(name: string) { return (this.mirror ? this.actions.get(`${name}~`) : undefined) ?? this.actions.get(name); }
  duration(name: string) { return this.actions.get(name)?.getClip().duration ?? 0.4; }

  play(name: string, o: PlayOptions = {}) {
    const next = this.action(name);
    if (!next) return;
    next.timeScale = o.speed ?? 1;
    if (this.current === next && !o.restart) return;
    const fade = o.fade ?? 0.18;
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
      const a = this.action(clip);
      if (!a || w <= 1e-3) continue;
      if (!this.weights.has(a)) {
        a.reset().setLoop(LoopRepeat, Infinity).play();
        a.timeScale = 1;
      }
      want.set(a, w);
    }
    this.mixTo(want, fade);
    this.current = null;
    this.currentName = name;
  }

  /**
   * Walking, running and sprinting mixed by speed, every stride at the same
   * moment of its cycle so that the feet agree. `phase` counts cycles.
   */
  stride(shares: Record<string, number>, name: string, phase: number, fade = 0.18) {
    const want = new Map<AnimationAction, number>();
    for (const [clip, w] of Object.entries(shares)) {
      const a = this.actions.get(clip);
      if (!a || w <= 1e-3) continue;
      if (!this.weights.has(a)) a.reset().setLoop(LoopRepeat, Infinity).play();
      a.paused = false;
      a.timeScale = 0;
      a.time = (phase - Math.floor(phase)) * a.getClip().duration;
      want.set(a, w);
    }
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

  /**
   * The joints nothing animates by itself: half-way bones inside elbows, knees,
   * shoulders and hips, and the share of the wrist's turn carried up the forearm.
   * Call after anything has posed the limbs, or bent joints pinch.
   */
  joints() {
    for (const side of ['L', 'R']) {
      for (const [helper, of, swell] of [['elbow', 'foreArm', 0.09], ['knee', 'shin', 0.07], ['delt', 'upperArm', 0], ['groin', 'thigh', 0]] as const) {
        const h = this.bones.get(`${helper}${side}`), b = this.bones.get(`${of}${side}`);
        if (!h || !b) continue;
        h.quaternion.identity().slerp(b.quaternion, 0.5);
        if (swell) {
          const k = 1 + swell * Math.min(1, (2 * Math.acos(Math.min(1, Math.abs(b.quaternion.w)))) / 2.4);
          h.scale.set(k, 1, k);
        }
      }
      const twist = this.bones.get(`twist${side}`), hand = this.bones.get(`hand${side}`);
      if (!twist || !hand) continue;
      // the part of the hand's rotation that is about the forearm's own length
      const axis = hand.position.clone().normalize(), q = hand.quaternion;
      const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
      const about = new Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w);
      if (about.lengthSq() < 1e-8) about.identity(); else about.normalize();
      twist.quaternion.identity().slerp(about, 0.55);
    }
  }

  private read(into: Float32Array) {
    let i = 0;
    for (const b of this.skeleton) {
      b.quaternion.toArray(into, i);
      b.position.toArray(into, i + 4);
      b.scale.toArray(into, i + 7);
      i += 10;
    }
  }

  private write(from: Float32Array) {
    let i = 0;
    for (const b of this.skeleton) {
      b.quaternion.fromArray(from, i);
      b.position.fromArray(from, i + 4);
      b.scale.fromArray(from, i + 7);
      i += 10;
    }
  }

  /**
   * Drawn on twos. Call after everything has posed the body: with `fresh` this
   * pose becomes the new drawing, without it the last drawing is shown again
   * and the live pose is put by until the next update.
   */
  show(fresh: boolean) {
    if (fresh) { this.read(this.drawn); return; }
    this.read(this.live);
    this.write(this.drawn);
    this.covered = true;
  }

  update(dt: number) {
    if (this.covered) { this.write(this.live); this.covered = false; }
    this.uniforms.uTime.value += dt;
    // the mixer only writes bones whose value changed, so hand them back first
    for (const [bone, q] of this.bent) bone.quaternion.copy(q);
    this.bent.clear();
    // every frame is posed: nothing is held over, whatever the move
    this.settle(dt);
    this.mixer.update(dt);
    this.joints();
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
    this.settleArm(side, upper, fore);
    hand.quaternion.slerp(new Quaternion(), weight);
    this.close(side, curl, weight);
  }

  /**
   * Put a fist on a point in the world: the elbow and shoulder are solved for it
   * (two bones), the elbow falling out and down, the fingers closed by `curl`.
   * This is how both hands take hold of the line.
   */
  reachArm(side: 'L' | 'R', target: Vector3, weight: number, curl = 1) {
    const shoulder = this.bones.get(`shoulder${side}`), upper = this.bones.get(`upperArm${side}`);
    const fore = this.bones.get(`foreArm${side}`), hand = this.bones.get(`hand${side}`), chest = this.bones.get('chest');
    if (!shoulder || !upper || !fore || !hand || !chest || weight <= 0) return;
    const s = side === 'L' ? 1 : -1;
    this.root.updateMatrixWorld(true);
    for (const b of [shoulder, upper, fore, hand, this.bones.get(`delt${side}`)]) this.bend(b);
    const chestQ = chest.getWorldQuaternion(new Quaternion());
    // the collarbone lifts toward what is being reached for
    const first = target.clone().sub(upper.getWorldPosition(new Vector3())).normalize();
    const inChest = first.applyQuaternion(shoulder.parent!.getWorldQuaternion(new Quaternion()).invert());
    const lift = clavicle([inChest.x, inChest.y, inChest.z], s);
    shoulder.quaternion.slerp(new Quaternion().setFromEuler(new Euler(lift[0], lift[1], lift[2], 'YXZ')), weight);
    shoulder.updateMatrixWorld(true);

    const root = upper.getWorldPosition(new Vector3());
    const l1 = fore.position.length(), l2 = hand.position.length() + 0.07;
    const u = target.clone().sub(root);
    const d = Math.max(Math.abs(l1 - l2) + 0.03, Math.min(l1 + l2 - 0.004, u.length()));
    u.normalize();
    const pole = new Vector3(0.85 * s, -0.45, -0.3).applyQuaternion(chestQ);
    pole.addScaledVector(u, -pole.dot(u));
    if (pole.lengthSq() < 1e-4) pole.set(s, 0, 0).applyQuaternion(chestQ).addScaledVector(u, -u.dot(pole));
    pole.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const elbow = root.clone().addScaledVector(u, a).addScaledVector(pole, Math.sqrt(Math.max(0, l1 * l1 - a * a)));
    const inv = shoulder.getWorldQuaternion(new Quaternion()).invert();
    const up = elbow.clone().sub(root).normalize().applyQuaternion(inv);
    const low = root.addScaledVector(u, d).sub(elbow).normalize().applyQuaternion(inv);
    // the elbow is a hinge: the upper arm rolls until the forearm can fold its way
    const restUpper = fore.position.clone().normalize(), restFore = hand.position.clone().normalize();
    const forward = new Vector3(0, 0, 1).addScaledVector(restUpper, -restUpper.z).normalize();
    const hinge = new Vector3().crossVectors(restUpper, forward).normalize();
    const flex = up.angleTo(low);
    const bend = low.clone().addScaledVector(up, -low.dot(up));
    if (bend.lengthSq() < 1e-6) bend.copy(forward).addScaledVector(up, -forward.dot(up));
    bend.normalize();
    const frame = (x: Vector3, y: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
    const qu = frame(up, bend).multiply(frame(restUpper, forward).invert());
    const qf = new Quaternion().setFromAxisAngle(hinge, flex - Math.atan2(restFore.dot(forward), restFore.dot(restUpper)));
    upper.quaternion.slerp(qu, weight);
    fore.quaternion.slerp(qf, weight);
    this.settleArm(side, upper, fore);
    hand.quaternion.slerp(new Quaternion(), weight);
    this.close(side, curl, weight);
  }

  /** however two poses lie to each other, a joint never jumps between steps */
  /**
   * Bring the end of a two-bone limb to a spot, keeping the way it is already
   * bent: the elbow or knee opens or closes, then the whole limb swings over.
   */
  limbTo(kind: 'arm' | 'leg', side: 'L' | 'R', target: Vector3) {
    const upper = this.bend(this.bones.get(`${kind === 'arm' ? 'upperArm' : 'thigh'}${side}`));
    const fore = this.bend(this.bones.get(`${kind === 'arm' ? 'foreArm' : 'shin'}${side}`));
    const end = this.bones.get(`${kind === 'arm' ? 'hand' : 'foot'}${side}`);
    if (!upper?.parent || !fore?.parent || !end) return;
    this.root.updateMatrixWorld(true);
    const a = upper.getWorldPosition(new Vector3()), b = fore.getWorldPosition(new Vector3()), c = end.getWorldPosition(new Vector3());
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c);
    const d = Math.max(Math.abs(l1 - l2) + 0.04, Math.min(l1 + l2 - 0.002, a.distanceTo(target)));
    const turn = (bone: Bone, q: Quaternion) => {
      const parent = bone.parent!.getWorldQuaternion(new Quaternion());
      bone.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent));
      bone.updateMatrixWorld(true);
    };
    const ba = a.clone().sub(b).normalize(), bc = c.clone().sub(b).normalize();
    const axis = new Vector3().crossVectors(ba, bc);
    if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0).applyQuaternion(upper.getWorldQuaternion(new Quaternion()));
    const want = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))));
    turn(fore, new Quaternion().setFromAxisAngle(axis.normalize(), want - ba.angleTo(bc)));
    const now = end.getWorldPosition(new Vector3()).sub(a).normalize();
    turn(upper, new Quaternion().setFromUnitVectors(now, target.clone().sub(a).normalize()));
  }

  private settleArm(side: 'L' | 'R', upper: Bone, fore: Bone) {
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
  }

  private close(side: 'L' | 'R', curl: number, weight: number) {
    const s = side === 'L' ? 1 : -1, grip = 0.15 + 1.2 * curl;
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
