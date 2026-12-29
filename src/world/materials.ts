import {
  Color, DataTexture, DoubleSide, FrontSide, InstancedBufferAttribute, InstancedMesh, LinearFilter, Mesh, MeshDepthMaterial, MeshToonMaterial, RGBAFormat, ShaderChunk,
  SkinnedMesh, type Object3D,
} from 'three';
import './atmosphere';
import { GLSL_SKY } from './sky';
import { GLSL_PALETTE } from './palette';
import { useReflections } from '../render/reflections';
import { GLSL_SHADE, shadeUniforms } from './sunShade';
import { GLSL_SURFACES, surfaceUniforms } from './surfaces';
import { GLSL_PAINT_FACADE } from '../render/paintFacade';

/** uRain is how wet the surfaces are, uNight how far the lamps carry the picture, uFlash a flash of lightning */
export const worldUniforms = { uNight: { value: 0 }, uTime: { value: 0 }, uRain: { value: 0 }, uFlash: { value: 0 } };

let ramp: DataTexture | null = null;
/** the city's own light ramp: deeper shade and a harder terminator than the hero's */
export function worldGradient(): DataTexture {
  if (ramp) return ramp;
  const steps = [46, 52, 66, 108, 200, 236, 252, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  ramp = new DataTexture(data, steps.length, 1, RGBAFormat);
  ramp.minFilter = ramp.magFilter = LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}

const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
// box filtered stripe: 1 inside [a,b] of a repeating cell, antialiased
float band(float x, float a, float b){ float w = fwidth(x) + 1e-4; return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
// step(from, fract(x)) averaged over the pixel: far off, stripes melt into their mean instead of shimmering
float pulses(float x, float from){
  float w = max(fwidth(x), 1e-4), d = 1.0 - from, a = x - 0.5 * w, b = x + 0.5 * w;
  return clamp(((floor(b) - floor(a)) * d + max(fract(b) - from, 0.0) - max(fract(a) - from, 0.0)) / w, 0.0, 1.0);
}
`;

/** the colour a building's lamps burn: the same sum as `crownHue` in city/buildings.ts */
const HUE = `
vec3 crownHue(int s){ int k = (s * 73 + 11) % 100; return k < 55 ? vec3(1.0, 0.76, 0.46) : k < 85 ? vec3(1.0, 0.5, 0.13) : k < 93 ? vec3(1.0, 0.09, 0.04) : vec3(0.2, 0.34, 1.0); }
`;

const SUNXZ = '(normalize(SUNDIR.xz + 1e-4))';
/** lying snow */
const SNOW_COL = 'vec3(0.62, 0.68, 0.8)';

// the sun or moon is directional light 0: the city-wide shade map switches it off behind towers
const SHADED_LIGHTS = ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight );\n\t\t#if UNROLLED_LOOP_INDEX == 0\n\t\tdirectLight.color *= gSun;\n\t\t#endif',
);
/** adds the moon shade lookup to a material; `expr` is GLSL for the world point to test */
function shaded(s: { uniforms: object; fragmentShader: string }, expr: string) {
  Object.assign(s.uniforms, shadeUniforms);
  s.fragmentShader = GLSL_SHADE + 'float gSun = 1.0;\n' + s.fragmentShader
    .replace('#include <emissivemap_fragment>', `gSun = sunReach(${expr});\n#include <emissivemap_fragment>`)
    .replace('#include <lights_fragment_begin>', SHADED_LIGHTS);
}

/** rings where drops strike standing water: slope in xy, the bright crest in z */
const RIPPLES = `
vec3 ripples(vec2 p, float t){
  vec3 sum = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (1.9 + float(k) * 0.7) + float(k) * 17.3;
    vec2 cell = floor(q), f = fract(q) - 0.5;
    float n = fract(sin(dot(cell, vec2(41.3, 289.1))) * 43758.5);
    float age = fract(t * (1.1 + n * 0.5) + n * 7.0);
    vec2 d = f - (vec2(fract(n * 13.7), fract(n * 31.1)) - 0.5) * 0.4;
    float r = length(d), edge = (r - age * 0.42) * 26.0;
    float wave = exp(-edge * edge * 0.25) * (1.0 - age) * (1.0 - age);
    sum += vec3(d / max(r, 0.01) * wave * sign(-edge), wave);
  }
  return sum;
}
`;

/** antialiased pulse train: the average of 'inside [a,b]' over a footprint w */
const PULSE = `
float pulseInt(float x, float a, float b){ return floor(x) * (b - a) + clamp(fract(x) - a, 0.0, b - a); }
float pulse(float x, float a, float b, float w){ w = max(w, 1e-3); return (pulseInt(x + w * 0.5, a, b) - pulseInt(x - w * 0.5, a, b)) / w; }
`;

/**
 * A room behind a window: the view ray is carried on into a box, so ceilings,
 * walls and furniture shift with the camera. p and d are in wall space
 * (right, up, inwards).
 */
const ROOM = `
vec3 roomColor(vec3 p, vec3 d, vec3 box, vec3 lamp, float r){
  float tx = d.x > 0.0 ? (box.x - p.x) / d.x : -p.x / min(d.x, -1e-4);
  float ty = d.y > 0.0 ? (box.y - p.y) / d.y : -p.y / min(d.y, -1e-4);
  float tz = (box.z - p.z) / d.z;
  float t = min(tz, min(tx, ty));
  vec3 q = (p + d * t) / box;
  vec3 col;
  if (t >= tz - 1e-4) {
    col = lamp * (0.34 + 0.34 * q.y);
    // furniture, a picture and sometimes somebody standing there
    float sofa = step(q.y, 0.3) * step(abs(q.x - 0.3 - 0.4 * r), 0.24);
    col = mix(col, lamp * vec3(0.2, 0.12, 0.3), sofa);
    float frame = step(abs(q.x - 0.72 + 0.4 * r), 0.1) * step(abs(q.y - 0.62), 0.12);
    col = mix(col, lamp.zxy * 0.3, frame);
    if (fract(r * 17.0) > 0.86) {
      vec2 who = vec2((q.x - fract(r * 7.0) * 0.6 - 0.2) * box.x, q.y * box.y);
      float body = max(step(length(who - vec2(0.0, 1.75)), 0.17), step(abs(who.x), 0.27 - 0.08 * step(who.y, 0.8)) * step(who.y, 1.52));
      col = mix(col, lamp * vec3(0.1, 0.05, 0.16), body);
    }
    col += lamp * 0.6 * exp(-9.0 * length((q.xy - vec2(0.2 + 0.6 * fract(r * 3.0), 0.55)) * vec2(1.6, 1.0)));
  } else if (t >= ty - 1e-4) {
    if (d.y > 0.0) col = lamp * (0.42 + 1.1 * exp(-7.0 * length(q.xz - vec2(0.5, 0.5))));
    else col = lamp * vec3(0.22, 0.14, 0.2);
  } else col = lamp * (0.26 + 0.2 * q.y) * vec3(1.0, 0.85, 0.9);
  return col * (1.0 - 0.3 * q.z);
}
`;

/** Facades evaluated per pixel on instanced boxes and prisms, one pattern per building style. */
/**
 * Windows, shopfronts and roofs painted on plain solids. Two kinds of geometry
 * can wear it: instanced boxes, and (`merged`) walls of any direction raised
 * from real footprints, which carry their place along the wall with them.
 */
export function facadeMaterial(merged = false): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: worldGradient(), vertexColors: merged });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms, surfaceUniforms);
    s.vertexShader = (merged ? 'attribute vec4 aWall; attribute vec4 aInfo;' : 'attribute vec3 aSize; attribute vec3 aInfo;')
      + ' varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec3 vInfo; varying vec3 vWorld; varying float vBase;\n' +
      s.vertexShader.replace('#include <begin_vertex>', merged ? `#include <begin_vertex>
      // aWall, in decimetres: along the wall, above its foot, its width and height
      vec4 wall4 = aWall * 0.1;
      vN = normal;
      if (normal.y > 0.5) { vLocal = position; vSize = vec3(1.0e6); }
      else {
        vLocal = vec3(normal.z, 0.0, -normal.x) * (wall4.x - wall4.z * 0.5) + vec3(0.0, wall4.y - wall4.w * 0.5, 0.0);
        vSize = vec3(wall4.z, wall4.w, wall4.z);
      }
      vInfo = vec3(aInfo.x, aInfo.y / 255.0, aInfo.z); vBase = aInfo.w;
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;` : `#include <begin_vertex>
      vLocal = position * aSize; vSize = aSize; vN = normal; vInfo = aInfo; vBase = instanceMatrix[3][1] - aSize.y * 0.5;
      vWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;`);
    s.fragmentShader = 'uniform float uNight; uniform float uTime; uniform float uRain; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec3 vInfo; varying vec3 vWorld; varying float vBase;\n' + GLSL_PALETTE + GLSL_SURFACES + NOISE + GLSL_PAINT_FACADE + RIPPLES + PULSE + ROOM + HUE +
      s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        int style = int(vInfo.x + 0.5);
        float seed = floor(vInfo.y * 997.0 + 0.5) / 997.0;
        int form = int(vInfo.z + 0.5);
        int shape = form & 3;                  // 0 box, 1 round, 2 eight-sided
        bool floodlit = (form & 4) != 0;
        bool homeFront = (form & 8) != 0;      // windows down to the ground, no shops
        bool bare = (form & 16) != 0;          // a party wall without windows
        // (pulled a little towards grey: masonry and paint are never pure)
        vec3 base = mix(vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), diffuseColor.rgb, 0.82);
        vec4 dw = districtW(vWorld.xz);
        vec3 V = normalize(vWorld - cameraPosition);
        vec3 glow = vec3(0.0);
        // the lamps and lit rooms alone, without what glass mirrors: the floor under
        // which the painting may never take the light (all styles burn as brightly)
        vec3 burns = vec3(0.0);
        if (vN.y > 0.5) {
          // roofs: membrane patches, gravel, plant and hatches with their moon shadows,
          // puddles that hold the sky, and a plain stone coping
          vec2 q = vLocal.xz;
          vec3 roof = base * 0.22 + mix(vec3(0.085, 0.07, 0.075), vec3(0.07, 0.08, 0.1), h21(vec2(seed, 61.0)));
          roof *= 0.82 + 0.36 * vnoise(q * 0.22 + seed * 31.0);
          int deck = h21(vec2(seed, 67.0)) < 0.6 ? 13 : 4;
          float deckSpan = deck == 13 ? 2.4 : 5.0;
          roof *= surfColour(deck, q, deckSpan);
          vec3 lie = surfRelief(deck, q, deckSpan);
          normal = normalize(normal + (viewMatrix * vec4(lie.x, 0.0, lie.y, 0.0)).xyz * 0.8);
          float seen = 1.0 - smoothstep(0.25, 0.9, max(fwidth(q.x), fwidth(q.y)) * 0.6);
          roof *= 1.0 - 0.3 * max(band(fract(q.x / 3.0), 0.0, 0.025), band(fract(q.y / 5.0), 0.0, 0.018)) * seen;
          float edge = shape > 0 ? vSize.x * 0.46 - length(q) : min(vSize.x * 0.5 - abs(q.x), vSize.z * 0.5 - abs(q.y));
          if (edge > 1.6) {
            vec2 cid = floor(q / 3.6), cf = fract(q / 3.6) - 0.5;
            float k = h21(cid + seed * 77.0);
            if (k > 0.55) {
              vec2 half_ = vec2(0.14 + 0.22 * h21(cid + 3.0), 0.12 + 0.2 * h21(cid + 5.0));
              vec2 d = abs(cf) - half_;
              float unit = 1.0 - smoothstep(-0.02, 0.03, max(d.x, d.y));
              vec2 sh = cf + ${SUNXZ} * 0.17;
              vec2 ds = abs(sh) - half_;
              float shadow = (1.0 - smoothstep(-0.02, 0.05, max(ds.x, ds.y))) * (1.0 - unit);
              roof *= 1.0 - 0.55 * shadow * gSun * seen;
              vec3 lid = k > 0.9 ? vec3(0.05, 0.09, 0.11) : mix(vec3(0.2, 0.17, 0.16), vec3(0.17, 0.18, 0.21), h21(cid + 9.0));
              lid *= 1.0 - 0.3 * band(fract(cf.x * 9.0), 0.0, 0.35) * step(0.72, k) * seen;
              roof = mix(roof, lid, unit);
            }
          }
          float puddle = smoothstep(0.58 - 0.14 * uRain, 0.68 - 0.1 * uRain, vnoise(q * 0.13 + seed * 7.0)) * smoothstep(0.8, 1.6, edge) * (0.15 + 0.85 * uRain) * (1.0 - SNOW);
          float fres = 0.1 + 0.9 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0);
          // in the rain the whole roof carries a thin film
          roof *= 1.0 - 0.28 * uRain;
          glow += envCity(vec3(V.x, -V.y, V.z), vWorld.xz) * fres * uRain * 0.1;
          if (puddle > 0.01) {
            vec3 ring = vec3(0.0);
            if (FALL > 0.01 && seen > 0.01) ring = ripples(vWorld.xz, uTime) * seen * FALL;
            // the moon in a ripple must not flare into a ball of light
            glow += min(envCity(vec3(V.x + ring.x * 0.12, -V.y, V.z + ring.y * 0.12), vWorld.xz) * fres * puddle * (0.6 + 0.2 * uRain), vec3(0.32, 0.36, 0.52));
            glow += vec3(0.05, 0.065, 0.11) * ring.z * puddle * (1.0 - 0.7 * PHOTO);   // (a bright crest reads as a printed ring)
            roof *= 1.0 - 0.6 * puddle;
          }
          roof = mix(roof, base * 0.14 + vec3(0.036, 0.034, 0.038), 1.0 - smoothstep(0.5, 0.6, edge));
          roof = mix(roof, ${SNOW_COL}, SNOW * smoothstep(0.1, 0.55, vnoise(q * 0.3 + seed * 3.0) + SNOW * 0.4));
          paintRoof(roof, edge, seed);
          // (at night roofs far off sink towards black, though not in the painted picture)
          diffuseColor.rgb = roof * (1.0 - 0.45 * band(edge, 0.56, 0.75)) * mix(1.0, mix(0.85, 0.45, smoothstep(60.0, 700.0, distance(cameraPosition, vWorld))), smoothstep(0.6, 1.0, NIGHT) * PHOTO * (1.0 - PAINTED));
        } else {
          float h = vLocal.y + vSize.y * 0.5;
          float wy = vBase + h;                       // height above the street
          vec3 N = normalize(vec3(vN.x, 0.0, vN.z));
          vec3 T = vec3(N.z, 0.0, -N.x);              // to the right, seen from outside
          float width, u, face = 0.0;
          if (shape == 1) {
            width = 3.14159 * vSize.x;
            u = (atan(vN.x, vN.z) + 3.14159) * vSize.x * 0.5;
          } else {
            width = shape == 2 ? vSize.x * 0.38268 : (abs(N.x) > 0.5 ? vSize.z : vSize.x);
            u = dot(vLocal, T) + width * 0.5;
            face = floor(atan(N.x, N.z) * 1.2732 + 8.5) * 7.0;
          }

          vec2 cell; vec4 win; float first = 0.4;
          if (style == 0)       { cell = vec2(1.7, 3.6);  win = vec4(0.03, 0.97, 0.16, 0.99); }
          else if (style == 1)  { cell = vec2(2.3, 3.3);  win = vec4(0.23, 0.77, 0.16, 0.83); first = 1.2; }
          else if (style == 2)  { cell = vec2(2.2, 3.2);  win = vec4(0.23, 0.77, 0.21, 0.8); first = 4.6; }
          else if (style == 3)  { cell = vec2(3.8, 3.2);  win = vec4(0.11, 0.89, 0.22, 0.81); first = 4.6; }
          else if (style == 4)  { cell = vec2(2.6, 3.4);  win = vec4(0.25, 0.75, 0.3, 0.97); first = 4.6; }
          else if (style == 5)  { cell = vec2(2.8, 4.1);  win = vec4(0.13, 0.87, 0.13, 0.92); first = 4.6; }
          else if (style == 6)  { cell = vec2(3.2, 3.5);  win = vec4(0.0, 1.0, 0.34, 0.85); first = 4.6; }
          else if (style == 7)  { cell = vec2(2.6, 3.3);  win = vec4(0.3, 0.7, 0.19, 0.8); first = 1.2; }
          else if (style == 8)  { cell = vec2(5.0, 4.4);  win = vec4(0.1, 0.9, 0.34, 0.86); }
          else if (style == 9)  { cell = vec2(1.35, 3.8); win = vec4(0.07, 0.93, 0.03, 0.98); }
          else if (style == 10) { cell = vec2(4.6, 9.0);  win = vec4(0.34, 0.66, 0.18, 0.84); }
          else if (style == 12) { cell = vec2(1.6, 3.7);  win = vec4(0.14, 0.86, 0.06, 0.95); }   // gilded piers
          else if (style == 13) { cell = vec2(2.9, 3.4);  win = vec4(0.14, 0.86, 0.15, 0.86); }   // deep stone grid
          else if (style == 14) { cell = vec2(2.4, 3.6);  win = vec4(0.0, 1.0, 0.27, 0.97); }     // ribbon glass
          else if (style == 15) { cell = vec2(1.9, 3.3);  win = vec4(0.19, 0.81, 0.17, 0.85); }   // grouped bays
          else if (style == 16) { cell = vec2(1.5, 2.6);  win = vec4(0.03, 0.97, 0.05, 0.93); first = 0.1; }   // a glazed pavilion
          else                  { cell = vec2(4.0, 2.0);  win = vec4(0.0); }
          if (homeFront) first = min(first, 1.2);
          if (vBase > 0.5) first = 0.4;
          if (style == 16) first = 0.1;
          cell.x *= 0.9 + 0.22 * h21(vec2(seed, 7.0));
          bool curtainWall = style == 0 || style == 9 || style == 12 || style == 14 || style == 16;
          bool curtainLike = style == 0 || style == 9 || style == 14 || style == 16;
          bool homes = style == 1 || style == 2 || style == 3 || style == 7 || style == 15;

          // centre the window columns on each wall
          float cols = max(1.0, floor((width - (shape == 1 ? 0.0 : 0.6)) / cell.x));
          if (shape == 1) cell.x = width / cols;
          float margin = (width - cols * cell.x) * 0.5;
          vec2 g = vec2((u - margin) / cell.x, (h - first) / cell.y);
          vec2 id = floor(g), f = fract(g);
          float inside = step(0.0, g.x) * step(g.x, cols) * step(0.0, g.y) * step(first + (id.y + 1.0) * cell.y, vSize.y + 0.05);
          if (style == 11 || bare || width < cell.x * 0.85) inside = 0.0;
          if (style == 15) inside *= step(mod(id.x, 4.0), 2.5);   // a blind pier after every third window

          // what the wall is built of, and how big one repeat of it is
          bool other = h21(vec2(seed, 23.0)) < 0.5;
          int stuff = 5; float span = 3.2;
          if (style == 1 || style == 12) { stuff = 2; span = 2.1; }
          else if (style == 2 || style == 15 || style == 10) { stuff = other ? 0 : 1; span = other ? 1.35 : 1.8; }
          else if (style == 3 || style == 8) { stuff = 1; span = 1.8; }
          else if (style == 4 || style == 13) { stuff = 3; span = 2.3; }
          else if (style == 6 || style == 11 || curtainLike) { stuff = 4; span = 4.0; }
          if (style == 8 && other) { stuff = 12; span = 2.4; }
          vec2 st = vec2(u, h);
          vec3 wall = base * surfColour(stuff, st, span);
          // weathering: broad stains, and soot washed down in streaks from the cornice
          wall *= 0.9 + 0.2 * vnoise(st * 0.17 + seed * 53.0);
          wall *= 1.0 - 0.2 * smoothstep(0.55, 0.85, vnoise(vec2(u * 2.1, h * 0.12) + seed * 29.0)) * smoothstep(vSize.y - 16.0, vSize.y, h);
          vec3 grain = surfColour(4, st, 2.0);
          vec3 trim = mix(vec3(0.36, 0.3, 0.24), vec3(0.36, 0.35, 0.33), h21(vec2(seed, 3.0))) * grain;
          vec3 frameCol = h21(vec2(seed, 11.0)) < 0.5 ? vec3(0.34, 0.3, 0.26) : h21(vec2(seed, 12.0)) < 0.5 ? vec3(0.035, 0.028, 0.035) : vec3(0.03, 0.07, 0.065);
          vec3 relief = surfRelief(stuff, st, span);

          float fine = 1.0 - smoothstep(0.22 - 0.06 * PAINTED, 0.6 - 0.24 * PAINTED, max(fwidth(g.x), fwidth(g.y)));
          if (style == 1) wall *= 1.0 - 0.14 * band(fract(h / 3.3), 0.0, 0.03) * fine;
          if ((style == 1 || style == 3) && h < first + 3.2) wall *= 1.0 - 0.3 * band(fract(h / 0.55), 0.0, 0.1) * fine;
          if (style == 7) wall *= 1.0 - 0.1 * band(fract(h / 0.24), 0.0, 0.18) * (1.0 - smoothstep(0.2, 0.6, fwidth(h / 0.24)));
          if (style == 11) wall *= (1.0 - 0.35 * band(fract(h / 2.0), 0.0, 0.08)) * (0.9 + 0.2 * step(0.5, fract(u / 1.2)));
          if (style == 6) wall *= 1.0 - 0.16 * band(fract(u / 1.6), 0.0, 0.03) * fine;
          if (style == 13) wall = mix(wall, wall * 1.5 + 0.04, max(band(f.x, 0.0, 0.07), band(f.y, 0.0, 0.07)) * inside);
          if (style == 14) wall = mix(vec3(0.28, 0.31, 0.34) * (0.55 + base), wall, step(0.09, f.y));
          if (style == 4) {
            float chev = step(0.5, fract((f.y - abs(f.x - 0.5) * 0.7) * 9.0));
            wall = mix(wall, wall * (0.55 + 0.4 * chev), band(f.x, win.x, win.y) * step(f.y, win.z) * inside * fine);
          }
          if (style == 2 || style == 3) {
            float quoin = step(min(u, width - u), 0.45 + 0.3 * step(0.5, fract(h / 1.0)));
            wall = mix(wall, trim * 0.8, quoin * fine * step(0.5, h21(vec2(seed, 19.0))));
          }

          // rain: the stone darkens and thin runs of water catch the sky as they slide down
          wall *= 1.0 - 0.14 * uRain;
          float nearWall = uRain * (1.0 - smoothstep(20.0, 55.0, distance(cameraPosition, vWorld)));
          if (nearWall > 0.01) {
            float lane = floor(u * 7.0);
            float run = fract(h * 0.22 + uTime * (0.25 + 0.3 * h21(vec2(lane, 2.0))) + h21(vec2(lane, 5.0)));
            float thread = (1.0 - smoothstep(0.08, 0.32, abs(fract(u * 7.0) - 0.5))) * step(0.72, h21(vec2(lane, 9.0))) * smoothstep(0.0, 0.7, run) * smoothstep(1.0, 0.86, run);
            float graze = pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 3.0);
            glow += (hazeColor(dw) * 0.35 + vec3(0.02, 0.028, 0.05)) * (thread * 0.18 + graze * 0.45) * nearWall;
          }

          // window opening, optionally with a round arch
          float glass;
          if (style == 5 || style == 10) {
            float halfW = (win.y - win.x) * 0.5 * cell.x, spring = win.w * cell.y - halfW;
            vec2 p = vec2((f.x - 0.5) * cell.x, f.y * cell.y);
            float rect = band(p.x, -halfW, halfW) * band(p.y, win.z * cell.y, spring);
            float top = step(spring, p.y) * (1.0 - smoothstep(halfW - 0.04, halfW + 0.04, length(vec2(p.x, p.y - spring))));
            glass = max(rect, top) * inside;
            float ringM = step(spring, p.y) * band(length(vec2(p.x, p.y - spring)), halfW, halfW + 0.22) * inside;
            wall = mix(wall, trim, ringM * fine);
            wall = mix(wall, wall * 1.25, band(f.x, 0.0, 0.07) * inside * fine);
          } else glass = band(f.x, win.x, win.y) * band(f.y, win.z, win.w) * inside;

          // lintels, sills and shutters
          if (homes) {
            float lintel = band(f.x, win.x - 0.06, win.y + 0.06) * band(f.y, win.w, win.w + (style == 1 ? 0.11 : 0.07));
            float sill = band(f.x, win.x - 0.05, win.y + 0.05) * band(f.y, win.z - 0.055, win.z);
            wall = mix(wall, style == 1 ? base * 1.5 + 0.05 : trim, max(lintel, sill) * inside * fine);
            wall *= 1.0 - 0.4 * band(f.x, win.x - 0.04, win.y + 0.08) * band(f.y, win.z - 0.11, win.z - 0.055) * inside * fine;
          }
          if (style == 7) {
            float shut = (band(f.x, win.x - 0.15, win.x - 0.02) + band(f.x, win.y + 0.02, win.y + 0.15)) * band(f.y, win.z, win.w) * inside;
            wall = mix(wall, frameCol * (0.75 + 0.25 * step(0.5, fract(h / 0.12))), shut * fine);
          }

          // who is still up: homes glow warm, window by window; offices keep whole
          // runs of a floor lit in plain white; now and then a switch is flicked
          float kind = h21(vec2(seed, 31.0));
          float habit = 0.45 + 1.15 * h21(vec2(seed, 29.0));
          float rnd = h21(id + seed * 91.7 + face);
          float restless = h21(id.yx * 1.3 + seed * 57.0 + face);
          if (restless < 0.06) rnd = h21(id + seed + floor(uTime / (6.0 + 260.0 * restless) + restless * 40.0));
          float lit, chance;
          vec3 lampCol;
          if (homes) {
            chance = 0.34 * habit * HOMES;
            // neighbouring windows often belong to one flat
            float flat_ = h21(vec2(floor((id.x + floor(seed * 3.0)) / 2.0), id.y) + seed * 7.0);
            lit = max(step(1.0 - chance * 0.6, rnd), step(1.0 - chance * 0.5, flat_) * step(0.2, rnd));
            float tone = h21(id.yx + seed * 5.0 + face);
            lampCol = tone < 0.4 ? vec3(1.0, 0.54, 0.2) : tone < 0.7 ? vec3(1.0, 0.68, 0.36) : tone < 0.92 ? vec3(1.0, 0.82, 0.6) : vec3(0.7, 0.82, 1.0);
          } else {
            chance = 0.3 * habit * OFFICES;
            float floorOn = step(1.0 - chance * 0.85, h21(vec2(id.y, seed * 41.0 + face * 0.1)));
            float run = step(0.3, h21(vec2(floor((id.x + floor(h21(vec2(id.y, seed)) * 5.0)) / 5.0), id.y + seed * 13.0)));
            lit = max(floorOn * run, step(1.0 - 0.05 * OFFICES, rnd));
            // fluorescent and LED white, mostly on the cool side; a tenant here
            // and there has warmer tubes
            lampCol = h21(vec2(id.y, seed * 67.0)) > 0.9 ? vec3(1.0, 0.74, 0.44)
              : kind < 0.42 ? vec3(0.84, 0.92, 1.0) : kind < 0.72 ? vec3(0.62, 0.78, 1.0) : kind < 0.88 ? vec3(0.96, 0.95, 0.9) : vec3(1.0, 0.76, 0.46);
            // the lowest floors of a tower stay lit: its halls and the floors over them
            if (vSize.y > 42.0 && vBase + h < 11.0) lit = max(lit, step(0.3, h21(id * 1.7 + seed * 13.0)));
          }

          paintLamp(lampCol, id, seed);

          // glazing: dark glass that mirrors the painted city around it
          vec3 R = reflect(V, N);
          R.xy += (vec2(h21(id + seed), h21(id.yx + seed + 4.0)) - 0.5) * 0.022 * fine;   // no two panes sit quite flat
          float fres = pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 3.0);
          float mirror = curtainWall ? 0.32 + 0.68 * fres : 0.12 + 0.68 * fres;   // faint head on, bright at a glance
          vec3 tint = curtainWall ? mix(vec3(0.75), base * 2.0 + 0.2, 0.5) : vec3(0.85, 0.9, 1.0);
          vec3 reflection = glassMirror(envCity(normalize(R), vWorld.xz), vWorld, normalize(R)) * tint * mirror;
          vec3 pane = curtainWall ? base * 0.1 : vec3(0.012, 0.015, 0.03);
          // whole bays of glass catch the moon where they throw it towards the eye
          float gleam = pow(max(dot(normalize(R), SUNDIR), 0.0), 40.0) * gSun * (1.0 - OVERCAST);
          reflection += mix(SUNCOL * 1.4, vec3(0.5, 0.62, 1.0), NIGHT) * gleam * (0.25 + 0.4 * h21(id.yx + seed)) * (curtainWall ? 1.0 : 0.5) * (1.0 - 0.75 * PHOTO)
            * (1.0 - 0.8 * smoothstep(60.0, 340.0, distance(cameraPosition, vWorld)));

          vec2 wuv = clamp((f - win.xz) / max(win.yw - win.xz, vec2(0.001)), 0.0, 1.0);
          float blindR = h21(id * 1.7 + seed * 13.0 + face);

          // lit rooms
          vec3 room = lampCol * (0.55 + 0.4 * wuv.y);
          if (lit > 0.5 && fine > 0.01) {
            vec3 d = vec3(dot(V, T), V.y, max(-dot(V, N), 0.06));
            vec3 deep = roomColor(vec3(f * cell, 0.0), d, vec3(cell, homes ? 2.6 : 4.0), lampCol, h21(id + seed * 7.7));
            if (homes) {
              float drape = step(0.55, blindR) * (1.0 - band(wuv.x, 0.2, 0.8));
              deep = mix(deep, lampCol * vec3(0.6, 0.3, 0.45) * (0.7 + 0.3 * step(0.5, fract(wuv.x * 14.0))), drape * 0.9);
              float blind = step(blindR, 0.24) * step(0.35 + blindR, wuv.y);
              deep = mix(deep, lampCol * (0.55 + 0.25 * step(0.4, fract(f.y * cell.y / 0.14))), blind);
            } else {
              float shade_ = step(h21(id + 17.0), 0.45) * step(0.35 + 0.6 * h21(id.yx + 23.0), wuv.y);
              deep = mix(deep, lampCol * (0.3 + 0.12 * step(0.45, fract(f.y * cell.y / 0.16))), shade_);
              deep *= 1.0 - 0.45 * (1.0 - smoothstep(0.04, 0.32, wuv.y));   // the dimmer foot of the room
              deep += lampCol * 0.5 * band(wuv.y, 0.93, 0.965) * band(fract(wuv.x * 2.0), 0.2, 0.8) * (1.0 - shade_);
            }
            room = mix(room, deep, fine);
          } else if (homes) {
            // drawn blinds in dark rooms
            pane += vec3(0.07, 0.045, 0.09) * step(0.55, blindR) * step(1.0 - (blindR - 0.55) * 1.8, wuv.y);
          }
          // (in a photograph offices are not all equally bright)
          float power = (0.6 + 0.55 * h21(id + 9.0)) * mix(1.0, 0.3 + 0.75 * h21(id.yx + seed * 3.0), PHOTO);
          // by daylight a lit room hardly shows behind the sky in the glass
          float dayLit = mix(0.035, 1.0, mix(NIGHT, smoothstep(0.3, 1.0, NIGHT), PHOTO));
          vec3 paneGlow = mix(reflection, room * power * dayLit + reflection * mix(0.9, 0.15, NIGHT), lit);
          if (lit < 0.5) {
            // a few televisions flicker in the dark
            float tv = step(0.985, h21(id.yx * 3.1 + seed * 23.0));
            paneGlow += tv * NIGHT * vec3(0.1, 0.35, 0.8) * (0.35 + 0.65 * vnoise(vec2(uTime * 5.0, id.x + id.y))) * (1.0 - wuv.y * 0.6);
          }

          // recess: the head and one jamb throw shade into the opening
          float sideIn = dot(T.xz, ${SUNXZ}) > 0.0 ? (win.y - f.x) * cell.x : (f.x - win.x) * cell.x;
          float reveal = max(1.0 - smoothstep(0.0, 0.3, (win.w - f.y) * cell.y), 0.8 * (1.0 - smoothstep(0.0, 0.18, sideIn)));
          if (!curtainWall && style != 6) paneGlow *= 1.0 - 0.6 * reveal * fine;

          float frames = 0.0;
          if (!curtainWall && style != 6) {
            vec2 m2 = vec2(0.09 / cell.x, 0.09 / cell.y);
            float border = 1.0 - band(f.x, win.x + m2.x, win.y - m2.x) * band(f.y, win.z + m2.y, win.w - m2.y);
            float bars = band(wuv.y, 0.49, 0.54);
            if (style == 3) bars = max(bars, band(f.x, 0.44, 0.56));
            if (style == 5) bars = max(band(wuv.x, 0.48, 0.52), band(wuv.y, 0.68, 0.71));
            if (style == 8) bars = max(band(fract(wuv.x * 4.0), 0.0, 0.07), band(fract(wuv.y * 3.0), 0.0, 0.07));
            if (style == 13) bars = band(wuv.x, 0.485, 0.515);
            frames = max(border, bars) * fine;
          }
          float shaded_ = !curtainWall && style != 6 ? 1.0 - 0.6 * reveal * fine : 1.0;
          vec3 paneLamp = lit > 0.5 ? room * power * dayLit * shaded_ : vec3(0.0);
          if (style == 3 && abs(f.x - 0.5) < 0.06) { pane = wall; paneGlow *= 1.0 - fine; paneLamp *= 1.0 - fine; }
          pane = mix(pane, frameCol, frames);
          paneGlow *= 1.0 - frames * 0.92;
          paneLamp *= 1.0 - frames * 0.92;

          vec3 col = mix(wall, pane, glass);
          glow += paneGlow * glass;
          burns += paneLamp * glass;
          float bump = (1.0 - glass) * (1.0 - smoothstep(30.0, 90.0, distance(cameraPosition, vWorld)));
          normal = normalize(normal + (viewMatrix * vec4(T * relief.x + vec3(0.0, relief.y, 0.0), 0.0)).xyz * bump);
          // light spilling onto the stone around a lit window
          if (lit > 0.5 && inside > 0.5 && !curtainWall) {
            vec2 out2 = max(max(win.xz - f, f - win.yw), vec2(0.0)) * cell;
            vec3 spill_ = lampCol * exp(-length(out2) * 14.0) * 0.05 * (1.0 - glass) * fine * NIGHT;
            glow += spill_;
            burns += spill_;
          }

          if (style == 0) {
            float mull = max(band(f.x, 0.0, 0.035), band(f.y, 0.155, 0.175));
            col = mix(col, vec3(0.2, 0.25, 0.32) * (0.3 + base), mull * inside * fine);
            col = mix(col, base * 0.3, step(f.y, 0.16) * inside * fine);
            glow *= 1.0 - mull * inside * fine;
            burns *= 1.0 - mull * inside * fine;
          }
          if (style == 6) { float bar = band(fract(g.x * 2.0), 0.0, 0.05) * glass * fine; col = mix(col, wall * 0.45, bar); glow *= 1.0 - bar; burns *= 1.0 - bar; }
          if (style == 9) { float fin = band(f.x, 0.0, 0.09) * inside * (0.4 + 0.6 * fine); col = mix(col, vec3(0.24, 0.27, 0.34), fin); glow *= 1.0 - fin; burns *= 1.0 - fin; }
          if (style == 12) {
            // bronze piers
            float pier = (1.0 - band(f.x, 0.12, 0.88)) * step(0.0, g.x) * step(g.x, cols);
            col = mix(col, vec3(0.24, 0.16, 0.08), pier);
            glow *= 1.0 - pier;
            burns *= 1.0 - pier;
          }

          // far away: the same grid, box filtered, so rows and columns stay crisp to the horizon
          float far = 1.0 - fine;
          if (far > 0.001 && style != 11) {
            vec2 fw = fwidth(vec2((u - margin) / cell.x, (h - first) / cell.y));
            float within = step(0.0, g.x) * step(g.x, cols) * step(0.0, g.y) * step(first + (floor(g.y) + 1.0) * cell.y, vSize.y + 0.05);
            float cover = pulse(g.x, win.x, win.y, fw.x) * pulse(g.y, win.z, win.w, fw.y) * within;
            if (style == 15) cover *= step(mod(id.x, 4.0), 2.5);
            float blur = smoothstep(0.16, 0.55, max(fw.x, fw.y));
            float share = mix(lit, chance, blur);
            // at night the grid calms with distance: near by each window has a
            // strength of its own, further off they run together into a soft glow,
            // a little uneven from floor to floor, never black and white squares
            float dusk_ = mix(NIGHT, smoothstep(0.3, 1.0, NIGHT), PHOTO);
            float m = max(fw.x, fw.y);
            float away_ = smoothstep(500.0, 2500.0, distance(cameraPosition, vWorld));
            float part = homes ? chance * 0.9 : chance * 0.66 + 0.05 * OFFICES;
            // a cell a pixel or two across, so floors read as fine broken lines of
            // light over a faint glow; no hard edges and no black squares
            vec2 q = g / vec2(max(2.0, m * 2.4), max(1.0, m * 1.3));
            vec2 qi = floor(q) + seed * 71.0 + face, qf = smoothstep(0.15, 0.85, fract(q));
            float grain = mix(mix(h21(qi), h21(qi + vec2(1.0, 0.0)), qf.x), mix(h21(qi + vec2(0.0, 1.0)), h21(qi + 1.0), qf.x), qf.y);
            float cut = 1.0 - clamp(part * 1.35, 0.05, 0.9);
            float runs = 0.07 + 0.3 * part + 0.62 * smoothstep(cut - 0.18, cut + 0.2, grain);
            float spark = mix(lit * (0.4 + 0.6 * h21(id + 4.0)), runs, smoothstep(0.25, 0.8, m));
            share = mix(share, spark, dusk_);
            float power_ = 1.0;
            vec3 farLamp = mix(lampCol, vec3(1.0, 0.8, 0.56), 0.3 * away_ * dusk_);
            // (the exposure a camera takes for a city at night: far windows stay bright points)
            float carry = 1.0 + 0.25 * smoothstep(120.0, 800.0, distance(cameraPosition, vWorld)) * NIGHT;
            vec3 farGlow = mix(reflection * 0.95, farLamp * power_ * carry * mix(0.9, 0.62, PHOTO) * mix(0.12, 1.0, dusk_) + reflection * 0.8 * (1.0 - NIGHT), share);
            vec3 farWall = wall * (1.0 + 0.16 * (step(0.12, fract(g.y)) - 0.88) * (1.0 - blur));
            // (the standing piers between bays, box filtered, and the crown and base of the block)
            float pilaster = pulse(g.x / 3.0, 0.0, 0.11, fw.x / 3.0 + 1e-3);
            farWall *= 1.0 + 0.5 * (pilaster - 0.11);
            cover *= 1.0 - 0.75 * pilaster;
            float crown = smoothstep(vSize.y - 2.6, vSize.y - 2.2, h) * step(9.0, vSize.y);
            farWall = mix(farWall, trim, crown * 0.75);
            cover *= 1.0 - crown;
            farWall *= 1.0 - 0.2 * (1.0 - smoothstep(5.5, 7.0, h)) * step(12.0, vSize.y);
            paintCalm(cover, farWall, wall, win, within, fw, g, seed);
            col = mix(col, mix(farWall, pane, cover), far);
            // (the foot of a tower, lit halls and the street, seen from far off)
            vec3 halls = vec3(1.0, 0.82, 0.58) * 0.42 * step(42.0, vSize.y) * (1.0 - smoothstep(3.0, 16.0, vBase + h)) * away_ * dusk_;
            glow = mix(glow, farGlow * cover + halls, far);
            vec3 farBurns = farLamp * carry * mix(0.9, 0.62, PHOTO) * mix(0.12, 1.0, dusk_) * share * cover;
            burns = mix(burns, farBurns + halls, far);
          }

          // street level: shops with real depth behind the glass
          if (vBase < 0.5 && wy < 4.5 && vSize.y > 8.0 && style != 8 && style != 11 && !homeFront && !bare) {
            float bay = floor(u / 4.2);
            float bx = fract(u / 4.2);
            float open = band(bx, 0.06, 0.94) * band(wy, 0.4, 3.25) * step(0.55, u) * step(u, width - 0.55);
            float pick = h21(vec2(bay, seed * 61.0 + face));
            vec3 shopLamp = pick < 0.42 ? vec3(1.0, 0.68, 0.38) : pick < 0.6 ? vec3(1.0, 0.52, 0.22) : pick < 0.85 ? vec3(1.0, 0.9, 0.74) : vec3(0.8, 0.9, 1.0);
            vec3 d = vec3(dot(V, T), V.y, max(-dot(V, N), 0.08));
            vec3 p = vec3(bx * 4.2, wy, 0.0);
            vec3 shopIn = roomColor(p, d, vec3(4.2, 3.4, 3.4), shopLamp * 0.85, fract(pick * 9.0));
            // inside: shelves of goods, or a counter with somebody behind it, or tables
            float tz = 3.4 / d.z;
            vec2 back = p.xy + d.xy * tz;
            float trade = fract(pick * 17.0);
            float wall01 = step(0.2, back.x) * step(back.x, 4.0);
            if (trade < 0.45 && wall01 > 0.5 && back.y > 0.6 && back.y < 2.7) {
              // packets and bottles of uneven height in quiet colours
              vec2 item = vec2(floor(back.x * 9.0), floor(back.y * 2.2));
              vec3 goods = mix(vec3(0.62), 0.5 + 0.5 * cos(6.283 * (h21(item + bay) + vec3(0.0, 0.33, 0.66))), 0.4);
              float shelf = step(fract(back.y * 2.2), 0.1);
              float stock = step(fract(back.y * 2.2), 0.4 + 0.45 * h21(item + 3.0)) * step(abs(fract(back.x * 9.0) - 0.5), 0.4) * step(0.18, h21(item + 5.0));
              shopIn = mix(shopIn, goods * shopLamp * 0.55, stock * 0.8);
              shopIn = mix(shopIn, shopLamp * 0.12, shelf);
            } else if (wall01 > 0.5) {
              // a counter, a lamp over it and a figure or two
              float counter = band(back.y, 0.0, 1.05) * band(back.x, 0.5, 2.7);
              float who = 1.3 + h21(vec2(bay, 4.0)) * 1.2;
              vec2 h = (back - vec2(who, 1.72)) * vec2(1.0, 0.85);
              float figure = max(1.0 - smoothstep(0.13, 0.16, length(h)), band(back.x, who - 0.24, who + 0.24) * band(back.y, 0.8, 1.55));
              shopIn = mix(shopIn, shopLamp * 0.07, figure);
              shopIn = mix(shopIn, shopLamp * vec3(0.26, 0.17, 0.11), counter);
              shopIn = mix(shopIn, shopLamp * 0.85, band(back.y, 1.02, 1.09) * band(back.x, 0.5, 2.7));
              // framed things on the wall
              vec2 f = vec2(fract(back.x * 0.9), back.y);
              shopIn = mix(shopIn, shopLamp * 0.2, band(f.x, 0.2, 0.75) * band(f.y, 2.2, 2.75) * step(0.4, h21(vec2(floor(back.x * 0.9), bay))));
            }
            float door = band(bx, 0.63, 0.86) * step(wy, 2.85) * step(0.4, pick);
            float posts = max(max(band(fract(bx * 3.0), 0.0, 0.035), band(wy, 2.55, 2.63)), 1.0 - band(bx, 0.09, 0.91) * band(wy, 0.52, 3.12));
            float shutter = step(0.9, fract(pick * 13.0));
            vec3 metal = base * 0.18 + vec3(0.05, 0.035, 0.1) * (0.6 + 0.4 * step(0.5, fract(wy * 7.0)));
            metal = mix(metal, shopLamp * 0.16, smoothstep(0.55, 0.7, vnoise(vec2(u, wy) * 1.3 + seed * 9.0)) * band(wy, 0.7, 2.3));
            col = mix(wall * 0.45, mix(frameCol * 0.25, metal, shutter), open);
            vec3 shopGlow = shopIn * (1.0 - door * 0.55) * (1.0 - posts * fine * 0.92) * (1.0 - shutter) * 1.05;
            glow = shopGlow * open * 0.7 * mix(0.4, 1.0, NIGHT);
            burns = glow;
            float fascia = band(wy, 3.4, 4.3);
            col = mix(col, frameCol * 0.14 + 0.012, fascia * 0.92);
            // gooseneck lamps throw small warm scallops onto the sign board
            float scallop = exp(-pow((fract(u / 1.4) - 0.5) * 3.2, 2.0) - max(4.3 - wy, 0.0) * 2.6);
            vec3 goose = vec3(1.0, 0.7, 0.4) * scallop * fascia * (1.0 - shutter) * 0.14 * NIGHT;
            glow += goose;
            burns += goose;
          }

          // architectural lighting, as the real city wears it: warm white and amber,
          // now and then red or blue. Bright enough to take the bloom, with a halo
          // about each lamp from nightLights.ts. Most go out in the small hours.
          // (kept apart and added after the painting, or far off the paint would cover them)
          // (switched on at sunset, as they are; the pink air of the painted dusk would
          // swallow them, so there they burn harder)
          float lightsUp = smoothstep(0.1, 0.8, NIGHT) * (1.0 - 0.85 * SMALLHOURS) * (1.0 + 0.6 * DUSK * PAINTED);
          vec3 arch = vec3(0.0);
          float roofLine = vSize.y - h;
          // floodlights along the foot of lit stone, each throwing its own scallop
          if (floodlit) {
            float scallop = 0.3 + 0.7 * pow(abs(cos(u * 0.35)), 4.0);
            float reach = 1.5 * exp(-h / 7.0) * scallop + 0.24 * exp(-h / 40.0);
            // (a part a storey high is a ledge or a course, not a wall with its own floodlights)
            reach *= 0.3 + 0.7 * smoothstep(3.0, 12.0, vSize.y);
            arch += vec3(1.0, 0.7, 0.38) * (col * 1.35 + 0.06) * reach * (1.0 - glass * 0.6) * lightsUp;
          }
          // a whole shaft lit white (the great art deco tower)
          if ((form & 32) != 0) arch += vec3(1.0, 0.93, 0.82) * (col * 1.5 + 0.22) * (1.0 - 0.45 * glass) * (0.75 + 0.35 * exp(-h / 12.0)) * lightsUp;
          // the lit head of a tower
          int crown = form >> 6;
          if (crown > 0 && vSize.y > 1.0) {
            vec3 hue = crownHue(int(vInfo.y * 255.0 + 0.5));
            float soft = fwidth(h) + 0.05;
            if (crown == 1) {
              // washed: lamps at the foot of the crown, the light climbing to the parapet
              float deep = min(vSize.y, clamp(vSize.y * 0.18, 5.0, 14.0));
              float up = deep - roofLine;          // metres above the lamps
              float within = smoothstep(-soft, soft, up);
              float fins = mix(0.8, 0.5 + 0.5 * band(fract(u / 3.2), 0.18, 0.82), fine);
              float wash = (0.55 + 1.0 * exp(-max(up, 0.0) / (deep * 0.4))) * fins + 1.3 * (1.0 - smoothstep(0.5, 0.5 + soft, abs(up - 0.6)));
              arch += hue * (col * 1.8 + 0.34) * wash * within * (1.0 - 0.3 * glass) * lightsUp;
              glow *= 1.0 - 0.7 * within * lightsUp;
            } else if (crown == 2) {
              // a strip of lamps round the head, on some with the corners drawn down
              float thick = max(0.75, fwidth(h) * 1.6);
              float strip = paintBox(roofLine, 1.3, 1.3 + thick, soft);
              if (int(vInfo.y * 255.0 + 0.5) % 3 == 0) {
                float line = max(0.4, fwidth(u) * 1.5);
                strip = max(strip, (1.0 - smoothstep(line * 0.6, line, min(u, width - u))) * step(roofLine, min(vSize.y, 16.0)));
              }
              arch += hue * (1.7 * strip + 0.3 * exp(-max(roofLine - 2.0, 0.0) / 4.0) * (col * 1.8 + 0.1)) * lightsUp;
              glow *= 1.0 - strip * lightsUp;
            } else {
              // a red warning lamp at a corner; it burns all night
              float size = max(0.45, max(fwidth(u), fwidth(h)) * 1.4);
              float lamp = 1.0 - smoothstep(size * 0.55, size, length(vec2(u - size, roofLine - size)));
              arch += vec3(2.2, 0.07, 0.03) * lamp * smoothstep(0.3, 0.8, NIGHT);
            }
          }
          col *= mix(mix(0.7, 0.86, PHOTO), 1.0, clamp(wy / 10.0, 0.0, 1.0));
          col *= 1.0 - 0.16 * smoothstep(vSize.y - 2.6, vSize.y - 0.4, h);
          // (the street's light on the stone, from the colour the stone has before the painting)
          vec3 fromStreet = streetColor(dw) * col * 0.42 * exp(-max(wy - 3.0, 0.0) / 9.0) * (1.0 - glass) * NIGHT;
          paintFacade(col, glow, N, u, h, wy, width, seed, face, g, cols, first, cell.y, lampCol, fine, glass, win, homes ? HOMES : OFFICES);
          // painting may add to the light of a window or a shop, never take from it
          glow = max(glow, burns * (1.0 + PAINTED * (0.15 + 0.7 * DUSK)));
          glow += arch + fromStreet;
          // at night a wall away from any lamp is all but black, more so far off
          col *= mix(1.0, mix(0.82, 0.4, smoothstep(60.0, 700.0, distance(cameraPosition, vWorld))), smoothstep(0.6, 1.0, NIGHT) * PHOTO * (1.0 - PAINTED));
          diffuseColor.rgb = col;
          // glass takes a sharp glint of the sun, stone and brick do not
          gRough = mix(clamp(relief.z + 0.1, 0.4, 0.95), 0.12, glass * (1.0 - frames));
        }
        gEnv = 0.0;   // windows and puddles here bring their own reflections
        totalEmissiveRadiance += glow;
      }`);
  };
  const build = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    build.call(m, s, r);
    // test just outside the wall so a building does not shade its own sunny face
    shaded(s, 'vWorld + vec3(vN.x, 0.0, vN.z) * 3.0 + vec3(0.0, vN.y * 1.8, 0.0)');
    useReflections(s);
  };
  m.customProgramCacheKey = () => (merged ? 'facade-merged' : 'facade');
  return m;
}

/** what a piece of the ground is, for `cityGroundMaterial` */
export const enum Surface { Pavement, Road, Highway, Lawn, Path, Plaza, Stone, Boards, Wild, Sand, Field, Rock, Asphalt }

/**
 * Everything underfoot in the real city, told apart by `aSurf` (kind, lanes,
 * flags, parking lanes) and, on roads, `aRoad` (metres along, metres across,
 * length of the block, half width). `layer` lifts one surface over another.
 */
export function cityGroundMaterial(layer: number): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: worldGradient(), polygonOffset: layer > 0, polygonOffsetFactor: -layer, polygonOffsetUnits: -layer * 4 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms, surfaceUniforms);
    s.vertexShader = 'attribute vec4 aSurf; attribute vec4 aRoad; attribute vec2 aEnds; varying vec3 vW; varying vec4 vSurf; varying vec4 vRoad; varying vec2 vEnds;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vW = (modelMatrix * vec4(position, 1.0)).xyz; vSurf = aSurf; vRoad = aRoad; vEnds = aEnds;`);
    s.fragmentShader = 'uniform float uNight; uniform float uTime; uniform float uRain; varying vec3 vW; varying vec4 vSurf; varying vec4 vRoad; varying vec2 vEnds;\n' + GLSL_PALETTE + GLSL_SURFACES + NOISE + RIPPLES + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        int kind = int(vSurf.x + 0.5);
        vec2 p = vW.xz;
        float reach = distance(cameraPosition, vW);
        float detail = 1.0 - smoothstep(0.08, 0.35, max(fwidth(p.x), fwidth(p.y)));
        float mottle = vnoise(p * 0.33) * 0.65 + vnoise(p * 2.3) * 0.35 * detail;
        vec3 col;
        float lampPool = 0.0, wet = 0.0;
        // the scanned material underfoot: which, how far one repeat reaches, where on it
        int stuff = -1;
        float span = 3.0;
        vec2 st = p;
        if (kind == 0) {
          // poured flags, some of them relaid, with old gum trodden into them
          stuff = 6; span = 3.2;
          col = vec3(0.27, 0.262, 0.25) * surfColour(stuff, st, span) * (0.86 + 0.26 * mottle);
          col *= 0.9 + 0.2 * vnoise(p * 0.55 + 11.0);
          vec2 gum = fract(p * 1.7) - 0.15 - 0.7 * vec2(h21(floor(p * 1.7)), h21(floor(p * 1.7) + 5.0));
          col *= 1.0 - 0.35 * (1.0 - smoothstep(0.03, 0.05, length(gum))) * step(0.8, h21(floor(p * 1.7) + 9.0)) * detail;
          wet = 0.55;
        } else if (kind == 1 || kind == 2 || kind == 12) {
          float along = vRoad.x, across = vRoad.y, len = vRoad.z, halfW = vRoad.w, a = abs(across);
          int lanes = int(vSurf.y + 0.5), flags = int(vSurf.z + 0.5);
          float park = vSurf.w;
          // old asphalt, cracked in places
          float old_ = smoothstep(0.55, 0.72, vnoise(p * 0.06 + 3.0));
          stuff = old_ > 0.5 ? 8 : 7; span = old_ > 0.5 ? 5.0 : 2.6;
          vec3 tar = mix(surfColour(7, st, 2.6), surfColour(8, st, 5.0), old_);
          col = vec3(0.045, 0.044, 0.045) * tar * (0.8 + 0.42 * mottle);
          // worn wheel tracks and tar repairs
          if (kind != 12) col *= 1.0 - 0.16 * band(abs(fract((across + halfW) / 3.3) - 0.5), 0.17, 0.3);
          // fresh tar over old cuts: ragged patches, longer along the road than across
          float tarred = vnoise((kind == 12 ? p : vec2(along * 0.6, across * 1.5)) * 0.55 + 31.0);
          float rim_ = fwidth(tarred) + 0.008;
          col *= 1.0 - 0.24 * smoothstep(0.76 - rim_, 0.76 + rim_, tarred);
          float line = 0.0, yellow = 0.0, open = 1.0;
          float thin = 1.0 - smoothstep(0.1, 0.5, fwidth(across));
          float travel = halfW - park * 2.3;
          bool both = (flags / 4) % 2 == 1;
          // (flag 64: the kerb and gutter come from the survey; flag 128: a red bus lane along the right-hand kerb)
          bool surveyed = (flags / 64) % 2 == 1;
          if ((flags / 128) % 2 == 1 && kind == 1) {
            float side = ((flags / 2) % 2 == 1) ? -across : across;
            float bus = band(side, travel - 3.4, travel - 0.15) * step(6.0, min(along - vEnds.x, len - along - vEnds.y));
            col = mix(col, vec3(0.2, 0.04, 0.035) * (0.8 + 0.3 * mottle), bus * 0.85);
          }
          if (kind == 12) {
            // surveyed roadway with no paint of its own: manhole covers and drain grates here and there
            vec2 cell = floor(p / 11.0);
            vec2 q = p - (cell + 0.2 + 0.6 * vec2(h21(cell), h21(cell + 7.0))) * 11.0;
            float d = length(q);
            float cover = step(0.55, h21(cell + 3.0));
            float iron = cover * (1.0 - smoothstep(0.4, 0.43, d));
            vec3 metal = vec3(0.075, 0.068, 0.062) * (1.0 + 0.5 * step(0.5, fract((q.x + q.y) * 7.0)) * step(d, 0.33) * detail);
            col = mix(col, metal, iron);
            col *= 1.0 - 0.45 * cover * band(d, 0.43, 0.5) * detail;
          } else if (kind == 2) {
            line = max(band(a, halfW - 0.7, halfW - 0.55), band(abs(fract((across + travel) / 3.4) - 0.5), 0.47, 0.5) * pulses(along / 9.0, 0.55) * step(a, travel - 1.0));
            if (both) yellow = band(a, 0.12, 0.32);
          } else {
            // metres past the near edge of the crossing street at whichever end is closer
            float fromA = along - vEnds.x, fromB = len - along - vEnds.y;
            float end = min(vEnds.x > 0.1 ? fromA : 999.0, vEnds.y > 0.1 ? fromB : 999.0);
            float mid = step(6.0, end);
            if (both && halfW > 4.0) yellow = band(a, 0.08, 0.22) * mid;
            if (lanes > 1) {
              float lane = travel * 2.0 / float(lanes);
              float at = (across + travel) / lane;
              line = (1.0 - smoothstep(0.05, 0.09, abs(at - floor(at + 0.5)) * lane)) * step(0.5, at) * step(at, float(lanes) - 0.5)
                * pulses(along / 7.0, 0.5) * mid * (both ? step(0.6, a) : 1.0);
            }
            if (park > 0.5) line = max(line, band(a, travel - 0.06, travel + 0.06) * mid);
            // a zebra crossing just clear of the corner, with a stop bar behind it
            if (len > 30.0 && halfW > 3.2) {
              float zebra = band(end, 0.8, 3.8) * pulses(across / 1.15, 0.5) * step(a, halfW - 0.5);
              float stop = band(end, 4.8, 5.3) * step(a, halfW - 0.5);
              line = max(line, max(zebra, stop));
            }
            open = step(0.0, end);
          }
          float worn = 0.55 + 0.45 * smoothstep(0.2, 0.6, vnoise(p * 0.9));
          // (paint follows the grain of the stones under it)
          vec3 chip = mix(vec3(1.0), tar, 0.45);
          col = mix(col, vec3(0.5, 0.5, 0.49) * chip, line * worn * thin);
          col = mix(col, vec3(0.55, 0.37, 0.055) * chip, yellow * worn * thin);
          // the gutter and the pale granite kerb
          if (!surveyed && kind != 12) {
            col *= 1.0 - 0.3 * band(a, halfW - 0.65, halfW - 0.25) * open;
            col = mix(col, vec3(0.34, 0.33, 0.31) * (0.85 + 0.3 * mottle), band(a, halfW - 0.25, halfW + 0.05) * open);
          }
          // pools of light under the lamps that line both kerbs
          if (kind == 1) {
            float da = mod(along, 32.0) - 16.0, dc = halfW - a;
            lampPool = exp(-(da * da + dc * dc) / 34.0);
          }
          wet = 1.0;
        } else if (kind == 3 || kind == 8 || kind == 10) {
          // grass: mown stripes on lawns and fields, rough tufts under trees
          col = vec3(0.07, 0.14, 0.045) * (0.7 + 0.65 * vnoise(p * 0.12) + 0.2 * vnoise(p * 1.7) * detail);
          col = mix(col, vec3(0.12, 0.13, 0.035), smoothstep(0.55, 0.8, vnoise(p * 0.035 + 7.0)));
          stuff = 10; span = 2.8;
          col *= surfColour(stuff, st, span);
          if (kind == 3) col *= 1.0 + 0.1 * pulses((p.x + p.y * 0.3) / 7.0, 0.5);
          if (kind == 8) col *= vec3(0.66, 0.7, 0.62) + 0.5 * smoothstep(0.55, 0.75, vnoise(p * 1.3)) * vec3(0.5, 0.35, 0.2);
          if (kind == 10) col *= 1.15 + 0.12 * pulses(p.x / 4.0, 0.5);
          wet = 0.15;
        } else if (kind == 4) {
          stuff = 15; span = 2.5;
          col = vec3(0.2, 0.17, 0.13) * surfColour(stuff, st, span) * (0.82 + 0.32 * mottle);
          wet = 0.5;
        } else if (kind == 5) {
          // granite pavers
          stuff = 9; span = 3.6;
          col = vec3(0.2, 0.192, 0.195) * surfColour(stuff, st, span) * (0.84 + 0.3 * mottle);
          wet = 0.85;
        } else if (kind == 6) {
          stuff = 2; span = 2.6;
          st = vec2(p.x + p.y, vW.y);
          col = vec3(0.19, 0.165, 0.15) * surfColour(stuff, st, span) * (0.85 + 0.3 * mottle);
          col *= mix(0.45, 1.0, smoothstep(-3.2, -1.6, vW.y));
        } else if (kind == 7) {
          stuff = 14; span = 2.4;
          st = p.yx;
          col = vec3(0.21, 0.145, 0.095) * surfColour(stuff, st, span) * (0.85 + 0.3 * mottle);
          wet = 0.5;
        } else if (kind == 9) {
          stuff = 15; span = 1.6;
          col = vec3(0.36, 0.29, 0.18) * mix(vec3(1.0), surfColour(stuff, st, span), 0.6) * (0.82 + 0.3 * mottle);
        } else {
          stuff = 4; span = 4.0;
          // bedrock with its glacial grooves
          col = vec3(0.14, 0.135, 0.14) * surfColour(stuff, st, span) * (0.65 + 0.7 * vnoise(p * vec2(0.5, 0.17))) * (1.0 - 0.3 * band(fract(p.x * 0.8 + vnoise(p * 0.2) * 3.0), 0.0, 0.08) * detail);
        }

        // rain: a film of water and puddles that hold the sky and the windows
        float pool = vnoise(p * 0.11) * 0.7 + vnoise(p * 0.47 + 9.0) * 0.3;
        float puddle = smoothstep(0.54 - 0.12 * uRain, 0.68 - 0.1 * uRain, pool) * wet * (0.06 + 0.94 * uRain) * (1.0 - SNOW);
        col *= (1.0 - 0.55 * puddle) * (1.0 - 0.16 * uRain);
        // relief under the light (standing water lies flat over it)
        if (stuff >= 0) {
          vec3 lie = surfRelief(stuff, st, span);
          if (kind == 7) lie.xy = lie.yx;
          gRough = clamp(lie.z + 0.1, 0.45, 0.95);
          vec3 lean = kind == 6 ? vec3(0.0) : vec3(lie.x, 0.0, lie.y);
          normal = normalize(normal + (viewMatrix * vec4(lean, 0.0)).xyz * (1.0 - puddle) * (1.0 - smoothstep(20.0, 60.0, reach)));
        }
        if (SNOW > 0.01) {
          // Snow does not wipe the city out: the roadway is ploughed to dark slush with the
          // wheels' tracks through it and banks along the gutters; feet wear paths into the
          // pavements; grass shows through here and there; only the rest lies deep.
          float drift = vnoise(p * 0.21 + 3.0) * 0.65 + vnoise(p * 1.3) * 0.35;
          vec3 white = ${SNOW_COL} * (0.82 + 0.26 * mottle);
          float deep;
          if (kind == 1 || kind == 2 || kind == 12) {
            float a = abs(vRoad.y), halfW = vRoad.w;
            // (where two streets cross their sheets lie in one another: there the snow must not depend on whose it is)
            float clear_ = min(vEnds.x > 0.1 ? vRoad.x - vEnds.x : 999.0, vEnds.y > 0.1 ? vRoad.z - vRoad.x - vEnds.y : 999.0);
            bool open_ = kind == 12 || clear_ < 0.5;
            float tracks = open_ ? smoothstep(0.35, 0.6, vnoise(p * 0.45 + 17.0)) : band(abs(fract((vRoad.y + halfW) / 3.3) - 0.5), 0.14, 0.33);
            float bank = open_ ? 0.0 : smoothstep(halfW - 1.5, halfW - 0.6, a);
            deep = mix(0.42, 0.07, tracks) * smoothstep(0.25, 0.75, drift + 0.15);
            deep = max(deep, bank * (0.45 + 0.45 * smoothstep(0.3, 0.6, drift)));
            // (what is left between is wet, dirty slush, darker than dry asphalt's neighbours)
            col = mix(col, vec3(0.085, 0.085, 0.095), 0.3 * SNOW * (1.0 - tracks));
            white = mix(vec3(0.3, 0.3, 0.32), white, bank);
          } else if (kind == 0 || kind == 5 || kind == 4) {
            float trodden = smoothstep(0.5, 0.68, vnoise(p * 0.55 + 41.0) * 0.7 + vnoise(p * 2.6) * 0.3);
            deep = 0.86 - 0.55 * trodden;
            // the joints of the flags still show
            vec2 joint = abs(fract(p / 1.6) - 0.5);
            deep *= 1.0 - 0.35 * step(0.475, max(joint.x, joint.y)) * detail;
          } else if (kind == 3 || kind == 8 || kind == 10) {
            deep = 0.9 - 0.45 * smoothstep(0.62, 0.8, vnoise(p * 1.9 + 7.0)) * detail - 0.12 * smoothstep(0.55, 0.75, vnoise(p * 0.07));
          } else {
            deep = 0.72 + 0.2 * drift;
          }
          col = mix(col, white, SNOW * deep * step(-0.5, vW.y));
        }
        diffuseColor.rgb = col;
        vec3 V = normalize(vW - cameraPosition);
        vec4 dw = districtW(p);
        vec3 glow = vec3(0.0);
        if (wet > 0.3) {
          vec2 wob = vec2(vnoise(p * 1.9), vnoise(p * 1.9 + 17.0)) - 0.5;
          vec3 n = normalize(vec3(wob.x * 0.07, 1.0, wob.y * 0.07));
          vec3 ring = vec3(0.0);
          float ringFade = FALL * (1.0 - smoothstep(14.0, 34.0, reach));
          if (ringFade > 0.01) ring = ripples(p, uTime) * ringFade * (0.3 + 0.7 * puddle);
          n = normalize(n + vec3(ring.x, 0.0, ring.y) * 0.3);
          vec3 R = reflect(V, n);
          float fres = 0.04 + 0.96 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0);
          glow += groundMirror(envCity(R, p), vW, V, R, fres, puddle, wet, wet * (0.02 + 0.5 * puddle + 0.14 * uRain)) * (1.0 - SNOW * 0.9) * WETLOOK;
          glow += vec3(0.05, 0.065, 0.11) * ring.z * puddle * (1.0 - 0.7 * PHOTO);   // (a bright crest reads as a printed ring)
        }
        // the city's lamps are LEDs of two vintages: warm, and whiter from the first years
        vec3 lampTint = mix(mix(vec3(1.0, 0.68, 0.38), vec3(1.0, 0.86, 0.66), step(0.55, h21(floor(p / 260.0)))), streetColor(dw), 0.12);
        glow += lampTint * (col * 2.3 + 0.032 + 0.05 * uRain) * lampPool * uNight;
        // from far off the roads themselves read as lines of light, the avenues and
        // highways brightest, with head and tail lights running along them
        float afar = smoothstep(160.0, 700.0, reach) * NIGHT;
        if (afar > 0.0 && (kind == 1 || kind == 2 || kind == 12)) {
          float big = kind == 2 ? 1.0 : kind == 1 && vSurf.y >= 2.5 ? 0.9 : 0.6;
          glow += mix(vec3(1.0, 0.5, 0.16), lampTint, 0.35) * 0.27 * big * afar * (0.6 + 0.8 * vnoise(p * 0.035)) * (1.0 - 0.5 * SNOW);
        }
        // the general spill of the street's light on the ground at night
        glow += streetColor(dw) * col * 0.16 * NIGHT;
        gRough = mix(gRough, 0.2, max(puddle, uRain * wet * 0.5) * WETLOOK);
        gEnv = 0.0;   // the wet film's reflections are drawn above
        totalEmissiveRadiance += glow;
      }`);
    shaded(s, 'vW + vec3(0.0, 0.4, 0.0)');
    useReflections(s);
  };
  m.customProgramCacheKey = () => 'cityground';
  return m;
}

export function waterMaterial(riverHalf: number, halfZ: number, pitch: number): MeshToonMaterial {
  const m = new MeshToonMaterial({ color: new Color('#101c36'), gradientMap: worldGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = 'uniform float uNight; uniform float uTime; uniform float uRain; varying vec3 vW;\n' + GLSL_PALETTE + NOISE + RIPPLES + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        // long swells and short chop bend the reflected ray, mostly up and down
        float n1 = vnoise(vW.xz * vec2(0.12, 0.09) + vec2(uTime * 0.18, uTime * 0.07));
        float n2 = vnoise(vW.xz * vec2(0.55, 0.42) - vec2(uTime * 0.45, -uTime * 0.2) + n1 * 2.0);
        float n3 = vnoise(vW.xz * 1.7 + vec2(uTime * 0.9, 0.0) + n2 * 2.0);
        vec3 V = normalize(vW - cameraPosition);
        float fade = 1.0 - smoothstep(60.0, 500.0, length(vW - cameraPosition));
        vec3 n = normalize(vec3((n2 - 0.5) * 0.1 + (n3 - 0.5) * 0.05 * fade, 1.0, (n1 - 0.5) * 0.12 + (n3 - 0.5) * 0.1 * fade));
        vec3 ring = vec3(0.0);
        float ringFade = FALL * (1.0 - smoothstep(20.0, 60.0, length(vW - cameraPosition)));
        if (ringFade > 0.01) ring = ripples(vW.xz * 0.7, uTime) * ringFade;
        vec3 R = reflect(V, normalize(n + vec3(ring.x, 0.0, ring.y) * 0.35));
        totalEmissiveRadiance += vec3(0.04, 0.055, 0.1) * ring.z * (1.0 - 0.7 * PHOTO);
        R.y = abs(R.y);
        vec4 dw = districtW(vW.xz);
        vec3 refl = waterMirror(envCity(R, vW.xz), vW, V, R);
        // trace to the towers lining the banks so their windows run down the water
        float side = sign(R.x);
        float t = (side * ${(riverHalf + 10.4).toFixed(1)} - vW.x) / (abs(R.x) < 0.02 ? 0.02 * side : R.x);
        // out in the harbour there is only the sky to mirror
        bool river = abs(vW.x) < ${riverHalf.toFixed(1)};
        if (!river) t = -1.0;
        float z = vW.z + t * R.z, y = vW.y + t * R.y;
        float blockZ = floor((z + ${halfZ.toFixed(1)}) / ${pitch.toFixed(1)});
        float gap = step(9.0, mod(z + ${halfZ.toFixed(1)}, ${pitch.toFixed(1)})) * step(mod(z + ${halfZ.toFixed(1)}, ${pitch.toFixed(1)}), ${(pitch - 9).toFixed(1)});
        float high = 55.0 + 120.0 * h21(vec2(blockZ, side)) * (side > 0.0 ? 1.0 : 0.6);
        if (t > 0.0 && t < 900.0 && y < high && gap > 0.5 && abs(z) < ${halfZ.toFixed(1)}) {
          vec4 bank = districtW(vec2(side * 130.0, z));
          vec2 cell = vec2(floor(z / 4.0), floor(y / 4.4));
          float on = smoothstep(0.48, 0.82, vnoise(vec2(z / 5.0 + blockZ * 7.0, y / 11.0)));
          float k = h21(vec2(blockZ, 3.0 + floor(y / 26.0)));
          vec3 lamp = windowLight(k);
          vec3 wallC = mix(vec3(0.14, 0.15, 0.19), vec3(0.012, 0.012, 0.03), NIGHT) + hazeColor(bank) * 0.3;
          refl = mix(refl, wallC + lamp * on * 0.45 * NIGHT, 0.9);
          // the promenade lamps along the quay
          refl = mix(refl, streetColor(bank) * 0.65, (1.0 - smoothstep(1.0, 5.0, y)) * (0.3 + 0.7 * pow(abs(cos(z * 0.2417)), 8.0)) * NIGHT);
        }
        float fres = mix(0.3 + 0.7 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 3.0), 0.08 + 0.92 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0), PHOTO);
        // after dark the river is nearly black, and the moon leaves little on it
        float black = smoothstep(0.75, 0.95, NIGHT) * PHOTO;
        totalEmissiveRadiance += refl * fres * (1.0 - 0.35 * black);
        if (PHOTO > 0.5) {
          // deep, silty river water, and the sun broken up by the chop
          diffuseColor.rgb = vec3(0.012, 0.022, 0.022);
          normal = normalize((viewMatrix * vec4(n, 0.0)).xyz);
          gRough = 0.2; gEnv = 0.0;
        }
        // the moon's broken road across the water
        float crest = smoothstep(0.7, 0.86, n3) * smoothstep(0.4, 0.75, n2) * fade;
        float toMoon = max(dot(R, SUNDIR), 0.0);
        totalEmissiveRadiance += mix(SUNCOL, vec3(0.45, 0.58, 1.0), NIGHT) * (pow(toMoon, 24.0) * 0.12 + pow(toMoon, 90.0) * smoothstep(0.55, 0.8, n3) * 1.4) * gSun * (1.0 - OVERCAST) * (1.0 - 0.85 * black);
        totalEmissiveRadiance += vec3(0.3, 0.38, 0.6) * crest * 0.05 * (1.0 - PHOTO);
        // far out, the low sun or the moon scatters into a road of hard flecks
        vec2 sa = normalize(SUNDIR.xz + 1e-4);
        vec2 flat_ = vW.xz - cameraPosition.xz;
        float reach = length(flat_);
        float path = pow(max(dot(flat_ / max(reach, 1.0), sa), 0.0), 55.0);
        if (path > 0.01) {
          vec2 q = vec2(dot(vW.xz, vec2(sa.y, -sa.x)) * 0.13, dot(vW.xz, sa) * 0.045);
          float fleck = smoothstep(0.6, 0.8, vnoise(q + vec2(uTime * 0.25, uTime * 0.6)) * 0.65 + vnoise(q * 3.1 - uTime * 0.4) * 0.35);
          totalEmissiveRadiance += mix(SUNCOL * mix(0.55, 1.5, smoothstep(0.1, 0.4, NIGHT)), vec3(0.42, 0.55, 0.95), smoothstep(0.75, 0.9, NIGHT))
            * path * (fleck * 0.9 + 0.08) * smoothstep(90.0, 420.0, reach) * (1.0 - OVERCAST) * (1.0 - FOGGY) * (1.0 - 0.92 * black);
        }
      }`);
  };
  const build = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    build.call(m, s, r);
    shaded(s, 'vW + vec3(0.0, 0.3, 0.0)');
    useReflections(s);
  };
  m.customProgramCacheKey = () => 'water';
  return m;
}

/**
 * Vertex-coloured toon material for everything built from parts. Vertices marked
 * with `aGlow` shine on their own; things near the ground are lit by the street
 * lamps, and a thin moonlit edge keeps silhouettes apart.
 */
export function partMaterial(foliage = false): MeshToonMaterial {
  const m = new MeshToonMaterial({ vertexColors: true, gradientMap: worldGradient(), side: foliage ? DoubleSide : FrontSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = (foliage ? 'uniform float uTime;\n' : '') + 'attribute float aGlow; attribute vec2 aLeaf; varying vec2 vLeaf; varying float vCrown; varying vec3 vAcross; varying vec3 vUp; varying float vGloss; varying float vBark; varying vec3 vGlow; varying vec3 vPart; varying vec3 vOwn; varying vec3 vOwnN;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vGlow = color * max(aGlow, 0.0);
      // (-0.4: leaves; aLeaf is their place on the leaf picture, x < 0 the solid heart of a crown)
      vCrown = step(abs(aGlow + 0.4), 0.05);
      vLeaf = aLeaf;
      #ifdef FOLIAGE
      {
        // a light wind stirs the leaves: the more the higher they hang
        vec3 stand = vec3(0.0);
        #ifdef USE_INSTANCING
          stand = instanceMatrix[3].xyz;
        #endif
        float gust = sin(uTime * 1.5 + stand.x * 0.31 + stand.z * 0.23) + 0.45 * sin(uTime * 3.3 + position.x * 2.1 + position.y * 1.3 + position.z * 1.7);
        float give = vCrown * clamp(position.y * 0.22, 0.12, 1.0);
        transformed.x += gust * 0.034 * give;
        transformed.z += gust * 0.022 * give;
      }
      #endif
      // (-1: bark, its own colour and a little light of its own; -2: just its own colour)
      vBark = step(abs(aGlow + 1.0), 0.1);
      // (-0.1: vehicle paint; -0.25: glass and polished metal)
      vGloss = aGlow < -0.2 && aGlow > -0.3 ? 2.0 : aGlow < -0.05 && aGlow > -0.2 ? 1.0 : 0.0;
      // the surface is painted in the thing's own space, so it travels with it
      vOwn = position;
      vOwnN = normal;
      vec4 partW = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        partW = instanceMatrix * partW;
      #endif
      vPart = (modelMatrix * partW).xyz;
      // the way the grain runs, in view space
      vec3 across = abs(normal.x) > abs(normal.z) ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
      vec3 upright = vec3(0.0, 1.0, 0.0);
      #ifdef USE_INSTANCING
        across = mat3(instanceMatrix) * across;
        upright = mat3(instanceMatrix) * upright;
      #endif
      vAcross = normalize(mat3(viewMatrix) * mat3(modelMatrix) * across);
      vUp = normalize(mat3(viewMatrix) * mat3(modelMatrix) * upright);`).replace('#include <color_vertex>', `#include <color_vertex>
      // (a bough keeps its own colour on a tinted tree)
      #if defined(USE_INSTANCING_COLOR) && defined(USE_COLOR)
        if (aGlow < -0.5) vColor.rgb = color.rgb;
      #endif`);
    Object.assign(s.uniforms, worldUniforms, surfaceUniforms);
    s.fragmentShader = GLSL_SKY + GLSL_SURFACES + `uniform float uRain; varying vec2 vLeaf; varying float vCrown; varying vec3 vAcross; varying vec3 vUp; varying float vGloss; varying float vBark; varying vec3 vGlow; varying vec3 vPart; varying vec3 vOwn; varying vec3 vOwnN;
    ` + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * mix(0.2, 0.02, PHOTO) * vBark;
      // vehicle paint is glossy, its glass and polished metal nearly a mirror, the rest dull
      gRough = vGloss > 1.5 ? 0.07 : vGloss > 0.5 ? 0.24 : mix(0.82, 0.5, FALL);
      gF0 = vec3(vGloss > 1.5 ? 0.09 : vGloss > 0.5 ? 0.055 : 0.04);
      gCel = vBark > 0.5 || vCrown > 0.5 ? 0.0 : 1.0;
      {
        if (dot(vGlow, vGlow) < 0.0001) {
          // the grain of what it is made of, and grime towards the foot
          vec3 an = abs(vOwnN);
          vec2 st = an.y > max(an.x, an.z) ? vOwn.xz : an.x > an.z ? vOwn.zy : vOwn.xy;
          if (vCrown > 0.5) {
            vec2 at = vLeaf.x < -0.5 ? st / 0.8 : vLeaf;
            diffuseColor.rgb *= surfColour(16, at, 1.0);
            #ifdef FOLIAGE
              // (a leaf seen from behind is lit like its face)
              if (!gl_FrontFacing) normal = -normal;
              // (the picture thins as it shrinks, so ask less of it from far off)
              float shrink = clamp(length(fwidth(at)) * 40.0, 0.0, 1.0);
              if (vLeaf.x > -0.5 && texture(uRelief, vec3(at, 16.0)).b < mix(0.5, 0.22, shrink)) discard;
              // light comes through a leaf
              totalEmissiveRadiance += diffuseColor.rgb * vec3(0.5, 0.62, 0.2) * 0.16 * (1.0 - NIGHT) * gSun;
            #endif
          } else if (vBark > 0.5) {
            diffuseColor.rgb *= surfColour(11, st, 1.1);
            vec3 lie = surfRelief(11, st, 1.1);
            normal = normalize(normal + vAcross * lie.x + vUp * lie.y);
          } else if (vGloss < 0.5) {
            diffuseColor.rgb *= mix(vec3(1.0), surfColour(4, st, 1.7), 0.4);
            diffuseColor.rgb *= 1.0 - 0.14 * smoothstep(0.55, 0.0, vOwn.y) * step(an.y, 0.5) * step(0.0, vOwn.y);
          }
        }
        // lamps and lit panes are dim by day; snow settles on whatever faces the sky
        totalEmissiveRadiance += vGlow * mix(0.22, 1.0, NIGHT);
        float upward = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.8), SNOW * smoothstep(0.55, 0.85, upward) * step(length(vGlow), 0.01) * (1.0 - 0.72 * vCrown));
        #ifdef USE_FOG
          float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
          // (in a photograph lamp light falls from above, no brighter on a figure than on the ground at its feet)
          float lampward = mix(0.55, 0.1 + 0.16 * max(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0), PHOTO);
          totalEmissiveRadiance += diffuseColor.rgb * streetColor(districtW(vFogWorld.xz)) * lampward * exp(-max(vPart.y, 0.0) / 5.0) * NIGHT;
          // wet paint, metal and cloth shine along their edges and where they face the sky
          float sky = max(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0);
          totalEmissiveRadiance += vec3(0.028, 0.042, 0.085) * rim * (1.0 + 1.6 * uRain) * NIGHT * (1.0 - PHOTO);
          totalEmissiveRadiance += vec3(0.02, 0.028, 0.05) * pow(sky, 3.0) * uRain * (1.0 - PHOTO);
          // paint and glass hold the sky and the city in them, and flash where they throw the sun
          // (the drawn page only: a photograph gets all this from its own lights)
          if (vGloss > 0.5 && PHOTO < 0.5) {
            vec3 Vw = normalize(vPart - cameraPosition);
            vec3 Nw = inverseTransformDirection(normal, viewMatrix);
            vec3 Rw = reflect(Vw, Nw);
            float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(-Vw, Nw), 0.0, 1.0), 5.0);
            vec3 mirrored = envCity(Rw, vPart.xz);
            mirrored = mix(vec3(dot(mirrored, vec3(0.2126, 0.7152, 0.0722))), mirrored, 0.6);
            totalEmissiveRadiance += mirrored * (vGloss > 1.5 ? 0.07 + 0.6 * fres : 0.03 + 0.4 * fres);
            totalEmissiveRadiance += SUNCOL * pow(max(dot(Rw, SUNDIR), 0.0), 160.0) * 0.9 * gSun * (1.0 - OVERCAST);
          }
        #endif
      }`);
    shaded(s, 'vPart + vec3(0.0, 0.6, 0.0)');
  };
  if (foliage) m.defines = { ...m.defines, FOLIAGE: '' };
  m.customProgramCacheKey = () => (foliage ? 'parts-foliage' : 'parts');
  return m;
}

// Three chooses a material's program afresh, at the price of building its whole
// list of parameters, every time the kind of thing wearing it changes: a plain
// mesh, instances, instances with their own colours. So each material here is
// worn by one kind only, and the shadow pass has one of its own for each.
const depths = { plain: new MeshDepthMaterial(), instanced: new MeshDepthMaterial(), tinted: new MeshDepthMaterial() };

/** the material a thing's shadow is drawn with */
export function depthFor(mesh: Mesh): MeshDepthMaterial {
  return !(mesh instanceof InstancedMesh) ? depths.plain : mesh.instanceColor ? depths.tinted : depths.instanced;
}

/** give everything under `root` the shadow material of its kind (figures that bend keep three's own) */
export function sortShadows(root: Object3D) {
  root.traverse((o) => { if (o instanceof Mesh && !(o instanceof SkinnedMesh)) o.customDepthMaterial = depthFor(o); });
}

/** white instance colours, so that a mesh without its own shares a program with those that have */
export function whiten(mesh: InstancedMesh) {
  mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3).fill(1), 3);
}

/** send the card only as much of an instanced mesh's data as is in use */
export function used(mesh: InstancedMesh) {
  mesh.visible = mesh.count > 0;
  if (!mesh.visible) return;
  for (const [attribute, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]] as const) {
    if (!attribute) continue;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, mesh.count * size);
    attribute.needsUpdate = true;
  }
}
