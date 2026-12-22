import { PROM_HALF, SLANT, SQUARE_REACH } from './square';
import { Color, DataTexture, LinearFilter, MeshToonMaterial, RGBAFormat, ShaderChunk, Vector4 } from 'three';
import './atmosphere';
import { GLSL_SKY } from './sky';
import { GLSL_PALETTE } from './palette';
import { KINDS, ROAD_HALF } from './streets';
import { COLS, HALF_Z } from './layout';
import { PARK_LAMPS, type Zone } from './layout';
import { GLSL_SHADE, shadeUniforms } from './sunShade';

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
export function facadeMaterial(): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: worldGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'attribute vec3 aSize; attribute vec3 aInfo; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec3 vInfo; varying vec3 vWorld; varying float vBase;\n' +
      s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vLocal = position * aSize; vSize = aSize; vN = normal; vInfo = aInfo; vBase = instanceMatrix[3][1] - aSize.y * 0.5;
      vWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;`);
    s.fragmentShader = 'uniform float uNight; uniform float uTime; uniform float uRain; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec3 vInfo; varying vec3 vWorld; varying float vBase;\n' + GLSL_PALETTE + NOISE + RIPPLES + PULSE + ROOM +
      s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        int style = int(vInfo.x + 0.5);
        float seed = floor(vInfo.y * 997.0 + 0.5) / 997.0;
        int form = int(vInfo.z + 0.5);
        int shape = form > 3 ? form - 4 : form;  // 0 box, 1 round, 2 eight-sided
        bool floodlit = form > 3;
        vec3 base = diffuseColor.rgb;
        vec4 dw = districtW(vWorld.xz);
        vec3 V = normalize(vWorld - cameraPosition);
        vec3 glow = vec3(0.0);
        if (vN.y > 0.5) {
          // roofs: membrane patches, gravel, plant and hatches with their moon shadows,
          // puddles that hold the sky, and a plain stone coping
          vec2 q = vLocal.xz;
          vec3 roof = base * 0.22 + mix(vec3(0.085, 0.07, 0.075), vec3(0.07, 0.08, 0.1), h21(vec2(seed, 61.0)));
          roof *= 0.75 + 0.5 * vnoise(q * 0.22 + seed * 31.0);
          float seen = 1.0 - smoothstep(0.25, 0.9, max(fwidth(q.x), fwidth(q.y)) * 0.6);
          roof *= 1.0 - 0.3 * max(band(fract(q.x / 3.0), 0.0, 0.025), band(fract(q.y / 5.0), 0.0, 0.018)) * seen;
          roof += (h21(floor(q * 5.0)) - 0.5) * 0.035 * (1.0 - smoothstep(0.2, 0.6, fwidth(q.x * 5.0)));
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
            glow += vec3(0.05, 0.065, 0.11) * ring.z * puddle;
            roof *= 1.0 - 0.6 * puddle;
          }
          roof = mix(roof, base * 0.14 + vec3(0.036, 0.034, 0.038), 1.0 - smoothstep(0.5, 0.6, edge));
          roof = mix(roof, ${SNOW_COL}, SNOW * smoothstep(0.1, 0.55, vnoise(q * 0.3 + seed * 3.0) + SNOW * 0.4));
          diffuseColor.rgb = roof * (1.0 - 0.45 * band(edge, 0.56, 0.75));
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
          else                  { cell = vec2(4.0, 2.0);  win = vec4(0.0); }
          if (vBase > 0.5) first = 0.4;
          cell.x *= 0.9 + 0.22 * h21(vec2(seed, 7.0));
          bool curtainWall = style == 0 || style == 9 || style == 12 || style == 14;
          bool homes = style == 1 || style == 2 || style == 3 || style == 7 || style == 15;

          // centre the window columns on each wall
          float cols = max(1.0, floor((width - (shape == 1 ? 0.0 : 0.6)) / cell.x));
          if (shape == 1) cell.x = width / cols;
          float margin = (width - cols * cell.x) * 0.5;
          vec2 g = vec2((u - margin) / cell.x, (h - first) / cell.y);
          vec2 id = floor(g), f = fract(g);
          float inside = step(0.0, g.x) * step(g.x, cols) * step(0.0, g.y) * step(first + (id.y + 1.0) * cell.y, vSize.y + 0.05);
          if (style == 11) inside = 0.0;
          if (style == 15) inside *= step(mod(id.x, 4.0), 2.5);   // a blind pier after every third window

          // painted wall: broad washes of colour and long upright brush strokes
          vec3 wall = base * (0.8 + 0.36 * vnoise(vec2(u, h) * 0.17 + seed * 53.0));
          wall = mix(wall, wall * vec3(1.12, 0.96, 0.92), vnoise(vec2(u, h) * 0.055 + seed * 17.0));
          wall *= 0.9 + 0.2 * vnoise(vec2(u * 1.9, h * 0.16) + seed * 29.0);
          vec3 trim = mix(vec3(0.4, 0.32, 0.24), vec3(0.4, 0.39, 0.37), h21(vec2(seed, 3.0)));
          vec3 frameCol = h21(vec2(seed, 11.0)) < 0.5 ? vec3(0.34, 0.3, 0.26) : h21(vec2(seed, 12.0)) < 0.5 ? vec3(0.035, 0.028, 0.035) : vec3(0.03, 0.07, 0.065);

          float fine = 1.0 - smoothstep(0.22, 0.6, max(fwidth(g.x), fwidth(g.y)));
          if (style == 2 || style == 3 || style == 10 || style == 15) {
            float row = floor(h / 0.3);
            float mortar = max(band(fract(h / 0.3), 0.0, 0.14), band(fract(u / 0.62 + row * 0.5), 0.0, 0.06));
            float near = 1.0 - smoothstep(0.2, 0.6, fwidth(h / 0.3));
            wall *= 1.0 + (h21(vec2(floor(u / 0.62 + row * 0.5), row)) - 0.5) * 0.36 * near;
            wall = mix(wall, wall * 1.55 + 0.02, mortar * near * 0.6);
          }
          if (style == 1) wall *= 1.0 - 0.14 * band(fract(h / 3.3), 0.0, 0.03) * fine;
          if ((style == 1 || style == 3) && h < first + 3.2) wall *= 1.0 - 0.3 * band(fract(h / 0.55), 0.0, 0.1) * fine;
          if (style == 7) wall *= 1.0 - 0.1 * band(fract(h / 0.24), 0.0, 0.18) * (1.0 - smoothstep(0.2, 0.6, fwidth(h / 0.24)));
          if (style == 8) wall *= 0.84 + 0.16 * step(0.5, fract(u * 1.6)) * (1.0 - smoothstep(0.2, 0.6, fwidth(u * 1.6)));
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

          // graphic light: one broad slanting shape of shade across each wall
          float cut = vSize.y * (0.12 + 0.55 * h21(vec2(seed, face + 1.0))) + (u - width * 0.5) * (h21(vec2(seed, face + 2.0)) - 0.5) * 3.2;
          float above = shape == 1 ? smoothstep(-25.0, 25.0, h - cut) : smoothstep(-1.2, 1.2, h - cut);
          wall *= mix(0.8, 1.06, above);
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
            chance = 0.23 * habit;
            // neighbouring windows often belong to one flat
            float flat_ = h21(vec2(floor((id.x + floor(seed * 3.0)) / 2.0), id.y) + seed * 7.0);
            lit = max(step(1.0 - chance * 0.6, rnd), step(1.0 - chance * 0.5, flat_) * step(0.2, rnd));
            float tone = h21(id.yx + seed * 5.0 + face);
            lampCol = tone < 0.4 ? vec3(1.0, 0.54, 0.2) : tone < 0.7 ? vec3(1.0, 0.68, 0.36) : tone < 0.92 ? vec3(1.0, 0.82, 0.6) : vec3(0.7, 0.82, 1.0);
          } else {
            chance = 0.2 * habit;
            float floorOn = step(1.0 - chance * 0.85, h21(vec2(id.y, seed * 41.0 + face * 0.1)));
            float run = step(0.3, h21(vec2(floor((id.x + floor(h21(vec2(id.y, seed)) * 5.0)) / 5.0), id.y + seed * 13.0)));
            lit = max(floorOn * run, step(0.955, rnd));
            lampCol = kind < 0.5 ? vec3(0.95, 0.93, 0.84) : kind < 0.8 ? vec3(0.76, 0.87, 1.0) : vec3(1.0, 0.78, 0.5);
          }

          // glazing: dark glass that mirrors the painted city around it
          vec3 R = reflect(V, N);
          R.xy += (vec2(h21(id + seed), h21(id.yx + seed + 4.0)) - 0.5) * 0.022 * fine;   // no two panes sit quite flat
          float fres = pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 3.0);
          float mirror = curtainWall ? 0.32 + 0.68 * fres : 0.12 + 0.68 * fres;   // faint head on, bright at a glance
          vec3 tint = curtainWall ? mix(vec3(0.75), base * 2.0 + 0.2, 0.5) : vec3(0.85, 0.9, 1.0);
          vec3 reflection = envCity(normalize(R), vWorld.xz) * tint * mirror;
          vec3 pane = curtainWall ? base * 0.1 : vec3(0.012, 0.015, 0.03);
          // whole bays of glass catch the moon where they throw it towards the eye
          float gleam = pow(max(dot(normalize(R), SUNDIR), 0.0), 40.0) * gSun * (1.0 - OVERCAST);
          reflection += mix(SUNCOL * 1.4, vec3(0.5, 0.62, 1.0), NIGHT) * gleam * (0.25 + 0.4 * h21(id.yx + seed)) * (curtainWall ? 1.0 : 0.5)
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
            }
            room = mix(room, deep, fine);
          } else if (homes) {
            // drawn blinds in dark rooms
            pane += vec3(0.07, 0.045, 0.09) * step(0.55, blindR) * step(1.0 - (blindR - 0.55) * 1.8, wuv.y);
          }
          float power = 0.6 + 0.55 * h21(id + 9.0);
          // by daylight a lit room hardly shows behind the sky in the glass
          float dayLit = mix(0.14, 1.0, NIGHT);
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
          if (style == 3 && abs(f.x - 0.5) < 0.06) { pane = wall; paneGlow *= 1.0 - fine; }
          pane = mix(pane, frameCol, frames);
          paneGlow *= 1.0 - frames * 0.92;

          vec3 col = mix(wall, pane, glass);
          glow += paneGlow * glass;
          // light spilling onto the stone around a lit window
          if (lit > 0.5 && inside > 0.5 && !curtainWall) {
            vec2 out2 = max(max(win.xz - f, f - win.yw), vec2(0.0)) * cell;
            glow += lampCol * exp(-length(out2) * 14.0) * 0.05 * (1.0 - glass) * fine * NIGHT;
          }

          if (style == 0) {
            float mull = max(band(f.x, 0.0, 0.035), band(f.y, 0.155, 0.175));
            col = mix(col, vec3(0.2, 0.25, 0.32) * (0.3 + base), mull * inside * fine);
            col = mix(col, base * 0.3, step(f.y, 0.16) * inside * fine);
            glow *= 1.0 - mull * inside * fine;
          }
          if (style == 6) { float bar = band(fract(g.x * 2.0), 0.0, 0.05) * glass * fine; col = mix(col, wall * 0.45, bar); glow *= 1.0 - bar; }
          if (style == 9) { float fin = band(f.x, 0.0, 0.09) * inside * (0.4 + 0.6 * fine); col = mix(col, vec3(0.24, 0.27, 0.34), fin); glow *= 1.0 - fin; }
          if (style == 12) {
            // bronze piers
            float pier = (1.0 - band(f.x, 0.12, 0.88)) * step(0.0, g.x) * step(g.x, cols);
            col = mix(col, vec3(0.24, 0.16, 0.08), pier);
            glow *= 1.0 - pier;
          }

          // far away: the same grid, box filtered, so rows and columns stay crisp to the horizon
          float far = 1.0 - fine;
          if (far > 0.001 && style != 11) {
            vec2 fw = fwidth(vec2((u - margin) / cell.x, (h - first) / cell.y));
            float within = step(0.0, g.x) * step(g.x, cols) * step(0.0, g.y) * step(first + (floor(g.y) + 1.0) * cell.y, vSize.y + 0.05);
            float cover = pulse(g.x, win.x, win.y, fw.x) * pulse(g.y, win.z, win.w, fw.y) * within;
            if (style == 15) cover *= step(mod(id.x, 4.0), 2.5);
            float blur = smoothstep(0.35, 0.85, max(fw.x, fw.y));
            float share = mix(lit, chance, blur);
            vec3 farGlow = mix(reflection * 0.95, lampCol * 0.9 * mix(0.12, 1.0, NIGHT) + reflection * 0.8 * (1.0 - NIGHT), share);
            vec3 farWall = wall * (1.0 + 0.16 * (step(0.12, fract(g.y)) - 0.88) * (1.0 - blur));
            col = mix(col, mix(farWall, pane, cover), far);
            glow = mix(glow, farGlow * cover, far);
          }

          // street level: shops with real depth behind the glass
          if (vBase < 0.5 && wy < 4.5 && vSize.y > 8.0 && style != 8 && style != 11) {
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
            float fascia = band(wy, 3.4, 4.3);
            col = mix(col, frameCol * 0.14 + 0.012, fascia * 0.92);
            // gooseneck lamps throw small warm scallops onto the sign board
            float scallop = exp(-pow((fract(u / 1.4) - 0.5) * 3.2, 2.0) - max(4.3 - wy, 0.0) * 2.6);
            glow += vec3(1.0, 0.7, 0.4) * scallop * fascia * (1.0 - shutter) * 0.14 * NIGHT;
          }

          // architectural floodlighting: warm white lamps along the foot of a crown,
          // each throwing its own scallop that fades as it climbs the stone
          if (floodlit) {
            float scallop = 0.62 + 0.38 * pow(abs(cos(u * 0.62)), 2.0);
            float reach = 0.8 * exp(-h / 5.5) * scallop + 0.14 * exp(-h / 28.0);
            glow += vec3(1.0, 0.8, 0.55) * (col * 0.85 + 0.012) * reach * (1.0 - glass * 0.7) * NIGHT;
          }
          col *= mix(0.7, 1.0, clamp(wy / 10.0, 0.0, 1.0));
          col *= 1.0 - 0.16 * smoothstep(vSize.y - 2.6, vSize.y - 0.4, h);
          // the street lamps light the lower storeys
          glow += streetColor(dw) * col * 0.42 * exp(-max(wy - 3.0, 0.0) / 9.0) * (1.0 - glass) * NIGHT;
          diffuseColor.rgb = col;
        }
        totalEmissiveRadiance += glow;
      }`);
  };
  const build = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    build.call(m, s, r);
    // test just outside the wall so a building does not shade its own sunny face
    shaded(s, 'vWorld + vec3(vN.x, 0.0, vN.z) * 3.0 + vec3(0.0, vN.y * 1.8, 0.0)');
  };
  m.customProgramCacheKey = () => 'facade';
  return m;
}

/** Wet streets, sidewalks and crossings derived from world coordinates. */
export function groundMaterial(pitch: number, street: number, riverHalf: number, halfZ: number, zones: Zone[], streets: DataTexture): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: worldGradient() });
  // parks swallow the streets inside them
  const rects = zones.map((z) => new Vector4(z.x0, z.x1, z.z0, z.z1));
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms, { uZones: { value: rects }, uStreets: { value: streets } });
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = `uniform float uNight; uniform float uTime; uniform float uRain; uniform vec4 uZones[${zones.length}]; uniform sampler2D uStreets; varying vec3 vW;\n` + GLSL_PALETTE + NOISE + RIPPLES + `
    const float ROAD[${KINDS.length}] = float[](${KINDS.map((k) => ROAD_HALF[k].toFixed(2)).join(', ')});
    // stone setts laid in staggered courses
    vec3 setts(vec2 p, float detail){
      vec2 g = p / vec2(0.34, 0.24);
      g.x += 0.5 * mod(floor(g.y), 2.0);
      vec2 f = abs(fract(g) - 0.5);
      float joint = max(step(0.4, f.x), step(0.38, f.y)) * detail;
      return vec3(0.15, 0.135, 0.135) * (1.0 + (h21(floor(g)) - 0.5) * 0.7 * detail) * (1.0 - 0.45 * joint);
    }
    // pavements differ with the district: brick, granite, dark terrazzo, stained concrete
    vec3 pavement(vec2 p, vec4 dw, float detail){
      vec2 bk = p / vec2(0.6, 0.3);
      bk.x += 0.5 * mod(floor(bk.y), 2.0);
      vec3 brick = vec3(0.23, 0.125, 0.1) * (1.0 + (h21(floor(bk)) - 0.5) * 0.45 * detail)
        * (1.0 - 0.3 * max(step(0.45, abs(fract(bk.x) - 0.5)), step(0.4, abs(fract(bk.y) - 0.5))) * detail);
      vec3 granite = vec3(0.23, 0.215, 0.215) * (0.86 + 0.28 * h21(floor(p / 2.0)) * detail)
        * (1.0 - 0.3 * max(band(fract(p.x / 2.0), 0.0, 0.035), band(fract(p.y / 2.0), 0.0, 0.035)) * detail);
      vec3 terrazzo = vec3(0.14, 0.13, 0.16) * (1.0 + step(0.95, h21(floor(p * 11.0))) * detail * 1.2)
        * (1.0 - 0.3 * max(band(fract(p.x / 3.0), 0.0, 0.02), band(fract(p.y / 3.0), 0.0, 0.02)) * detail);
      vec3 concrete = vec3(0.2, 0.185, 0.165) * (0.72 + 0.5 * vnoise(p * 0.45))
        * (1.0 - 0.35 * max(band(fract(p.x / 3.2), 0.0, 0.025), band(fract(p.y / 3.2), 0.0, 0.025)) * detail);
      return brick * dw.x + granite * dw.y + terrazzo * dw.z + concrete * dw.w;
    }
    // the surface of streets given over to people: paved square, market, boardwalk
    vec3 footway(int k, vec2 p, float detail){
      if (k == 4) {
        float diamond = 1.0 - step(0.24, abs(fract(p.x / 4.0) - 0.5) + abs(fract(p.y / 4.0) - 0.5));
        vec3 c = vec3(0.25, 0.22, 0.2) * (0.85 + 0.3 * h21(floor(p)) * detail);
        c = mix(c, vec3(0.13, 0.1, 0.11), diamond);
        return mix(c, vec3(0.3, 0.2, 0.14), max(band(fract((p.x + p.y) / 16.0), 0.0, 0.03), band(fract((p.x - p.y) / 16.0), 0.0, 0.03)));
      }
      if (k == 5) return setts(p, detail);
      vec2 g = vec2(p.x / 0.34, p.y / 3.2 + h21(vec2(floor(p.x / 0.34), 3.0)));
      return vec3(0.2, 0.135, 0.09) * (0.75 + 0.5 * h21(floor(g))) * (1.0 - 0.6 * max(step(0.43, abs(fract(g.x) - 0.5)), band(fract(g.y), 0.0, 0.012)) * detail);
    }
    // paint on one street: off is the distance across it, along the way down it,
    // way the direction of a one-way street, gap the distance to the crossing street
    vec4 roadPaint(int k, float way, float off, float along, float gap, float wear){
      float a = abs(off), cover = 0.0, yellow = 0.0;
      vec3 c = vec3(0.6, 0.6, 0.62);
      if (k == 0 || k == 8) {
        yellow = band(a, 0.1, 0.26);
        // parking bays marked out along both kerbs
        cover = max(band(a, 3.55, 3.68), step(3.6, a) * band(fract(along / 6.2), 0.0, 0.025)) * step(13.0, gap);
      } else if (k == 1) {
        // a bus lane in worn red against each kerb
        cover = band(a, 4.25, 4.45) * step(11.0, gap);
        if (cover < 0.5 && a > 4.3 && gap > 11.0) { c = vec3(0.24, 0.07, 0.05); cover = 0.85; }
      } else if (k == 9) {
        cover = band(a, 3.3, 3.45) * step(0.5, fract(along / 6.0));
      } else if (k == 2) {
        cover = band(a, 0.0, 0.08) * step(0.6, fract(along / 5.0)) * 0.6;
      } else if (k == 3) {
        // a green cycle lane down one side, and arrows showing the only way to go
        float side = off * way;
        if (side < -3.75) { c = vec3(0.05, 0.17, 0.12); cover = 0.85; }
        if (max(band(side, -3.75, -3.6), band(side, 3.55, 3.68)) > 0.5) { c = vec3(0.6, 0.6, 0.62); cover = 1.0; }
        vec2 p = vec2(a - 2.0, (mod(along, 22.0) - 11.0) * way);
        float shaft = step(abs(p.x), 0.12) * band(p.y, -1.6, 0.4);
        float head = band(p.y, 0.4, 1.7) * step(abs(p.x), 0.5 * (1.7 - p.y) / 1.3);
        if (max(shaft, head) > 0.5 && side > -3.6) { c = vec3(0.6, 0.6, 0.62); cover = 1.0; }
      }
      if (yellow > 0.5) { c = vec3(0.7, 0.45, 0.06); cover = 1.0; }
      return vec4(c, cover * wear);
    }
    // what a wet street mirrors: the windows of the wall across it
    vec3 wallMirror(float along, float y, vec4 dw, float soft){
      // broad smears of light and not single windows, as moving water gives back
      float on = smoothstep(0.52, 0.85, vnoise(vec2(along / 4.5, y / 9.0)));
      vec3 lamp = windowLight(h21(vec2(floor(along / 14.0), 7.0)));
      vec3 c = mix(vec3(0.16, 0.16, 0.19), vec3(0.012, 0.012, 0.028), NIGHT) + hazeColor(dw) * 0.3 + lamp * mix(on * 0.3, 0.09, soft) * NIGHT;
      vec3 shop = windowLight(h21(vec2(floor(along / 4.2), 2.0)) * 0.8);
      return mix(c, shop * 0.5, (1.0 - smoothstep(2.5, 4.5, y)) * (1.0 - soft * 0.4) * NIGHT);
    }
    // a street lamp: its pool of light and its long reflection towards the eye
    vec3 lampLight(vec2 at, vec3 tint, float ripple, vec3 col_){
      vec2 d = vW.xz - at;
      // a wide, faint pool under the head; it is the paving that lights up, not a disc of paint
      vec3 c = tint * col_ * exp(-dot(d, d) / 58.0) * 1.7 + tint * exp(-dot(d, d) / 40.0) * 0.035;
      vec2 eye = cameraPosition.xz;
      vec2 dir = at - eye;
      float dist = length(dir);
      dir /= max(dist, 0.01);
      float high = max(cameraPosition.y, 0.5);
      vec2 r = vW.xz - mix(eye, at, high / (high + 6.2));
      float along = dot(r, dir), across = r.x * dir.y - r.y * dir.x + ripple;
      float len = 0.7 + dist * 0.07;
      c += tint * exp(-across * across / 0.12) * exp(-along * along / (len * len)) * 0.34 * (1.0 - smoothstep(45.0, 100.0, dist));
      return c;
    }
    ` + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float P = ${pitch.toFixed(1)}, S = ${street.toFixed(1)};
        vec2 q = vec2(abs(vW.x) - ${riverHalf.toFixed(1)}, vW.z + ${halfZ.toFixed(1)});
        vec2 m = mod(q + P * 0.5, P) - P * 0.5;   // distance to the street centre lines
        vec2 a = abs(m);
        // which streets these are: one texel per block, see streets.ts
        float bankAt = step(0.0, vW.x) * ${(COLS + 1).toFixed(1)};
        ivec2 last = textureSize(uStreets, 0) - 1;
        ivec2 atZ = ivec2(int(floor((q.x + P * 0.5) / P) + bankAt), int(floor(q.y / P)));
        ivec2 atX = ivec2(int(floor(max(q.x, 0.0) / P) + bankAt), int(floor((q.y + P * 0.5) / P)));
        vec4 tz = texelFetch(uStreets, clamp(atZ, ivec2(0), last), 0), tx = texelFetch(uStreets, clamp(atX, ivec2(0), last), 0);
        int kz = int(tz.r * 255.0 + 0.5), kx = int(tx.g * 255.0 + 0.5);
        float wayZ = int(tz.b * 255.0 + 0.5) == 2 ? -1.0 : 1.0, wayX = int(tx.a * 255.0 + 0.5) == 2 ? -1.0 : 1.0;
        float hz = ROAD[kz], hx = ROAD[kx];
        float roadX = 1.0 - step(hz, a.x), roadZ = 1.0 - step(hx, a.y);   // carriageways of the z- and x-running streets
        float road = max(roadX, roadZ);
        float block = step(S * 0.5, a.x) * step(S * 0.5, a.y);
        vec4 dw = districtW(vW.xz);
        float detail = 1.0 - smoothstep(0.2, 0.7, fwidth(vW.x));
        vec3 col = pavement(vW.xz, dw, detail);
        // narrow side streets keep their brick
        if ((kz == 2 && a.x < S * 0.5) || (kx == 2 && a.y < S * 0.5)) col = pavement(vW.xz, vec4(1.0, 0.0, 0.0, 0.0), detail);
        if (hz == 0.0 && a.x < S * 0.5) col = footway(kz, vW.xz, detail);
        else if (hx == 0.0 && a.y < S * 0.5) col = footway(kx, vW.zx, detail);
        col = mix(col, vec3(0.15, 0.135, 0.14), block);
        vec3 asphalt = vec3(0.085, 0.082, 0.092) * (0.75 + 0.5 * vnoise(vW.xz * 0.35));
        asphalt += (h21(floor(vW.xz * 7.0)) - 0.5) * 0.02 * detail;
        // patched repairs and iron covers
        asphalt *= 1.0 - 0.3 * step(0.93, h21(floor(vW.xz / vec2(2.6, 4.2))));
        vec2 lidCell = floor(vW.xz / 13.0);
        vec2 lid = vW.xz - (lidCell + 0.3 + 0.4 * vec2(h21(lidCell), h21(lidCell + 5.0))) * 13.0;
        asphalt = mix(asphalt, vec3(0.13, 0.12, 0.12) * (1.0 + 0.5 * step(0.5, fract(length(lid) * 9.0))), (1.0 - smoothstep(0.42, 0.46, length(lid))) * detail);
        col = mix(col, asphalt, road);
        // streets still laid with setts
        if (roadX > 0.5 && kz == 6 && roadZ < 0.5) col = setts(vW.xz, detail);
        if (roadZ > 0.5 && kx == 6 && roadX < 0.5) col = setts(vW.zx, detail);
        // kerb stones
        float kerbLine = max(band(a.x, hz - 0.12, hz + 0.15) * step(0.1, hz) * (1.0 - roadZ), band(a.y, hx - 0.12, hx + 0.15) * step(0.1, hx) * (1.0 - roadX));
        col = mix(col, vec3(0.36, 0.34, 0.33), kerbLine * (1.0 - block));
        // worn paint, differing from street to street
        float wear = 0.55 + 0.45 * smoothstep(0.25, 0.6, vnoise(vW.xz * 1.7));
        if (roadX * (1.0 - roadZ) > 0.5) { vec4 pt = roadPaint(kz, wayZ, m.x * sign(vW.x), vW.z, a.y, wear); col = mix(col, pt.rgb, pt.a); }
        if (roadZ * (1.0 - roadX) > 0.5) { vec4 pt = roadPaint(kx, wayX, m.y, vW.x, a.x, wear); col = mix(col, pt.rgb, pt.a); }
        float zx = roadX * band(a.y, 6.6, 9.4) * step(0.5, fract(m.x / 1.3));
        float zz = roadZ * band(a.x, 6.6, 9.4) * step(0.5, fract(m.y / 1.3));
        col = mix(col, vec3(0.6, 0.6, 0.62), clamp(zx + zz, 0.0, 1.0) * wear);
        // planted medians down the avenues and boulevards, broken at the crossings
        float medZ = (kz == 1 || kz == 9) ? (1.0 - step(0.8, a.x)) * step(10.5, a.y) : 0.0;
        float medX = (kx == 1 || kx == 9) ? (1.0 - step(0.8, a.y)) * step(10.5, a.x) : 0.0;
        if (max(medZ, medX) > 0.5) col = max(a.x * medZ, a.y * medX) > 0.62 ? vec3(0.36, 0.34, 0.33) : vec3(0.05, 0.085, 0.045) * (0.6 + 0.9 * vnoise(vW.xz * 2.3));

        vec3 earth = vec3(0.0), lamps = vec3(0.0);
        // the square of lights: the slanting promenade and the two triangles between it and the avenue
        if (abs(vW.z) < ${SQUARE_REACH.toFixed(1)} && a.x > hz && a.y > hx && vW.x > 320.0 && vW.x < 480.0) {
          float bx = 400.0 + vW.z * ${SLANT.toFixed(3)};
          float off = abs(vW.x - bx);
          float tri = vW.z < 0.0 ? step(bx, vW.x) * step(vW.x, 391.0) : step(409.0, vW.x) * step(vW.x, bx);
          if (off < ${PROM_HALF.toFixed(1)} + 0.8 || tri > 0.5) {
            // pale granite setts in a slanting bond, with long inlaid bands of warm light
            vec2 st = vec2(vW.x - vW.z * ${SLANT.toFixed(3)}, vW.z);
            vec2 cell = vec2(st.x / 1.6, (st.y + step(0.5, fract(st.x / 3.2)) * 0.6) / 1.2);
            float joint = min(step(fract(cell.x), 0.04) + step(fract(cell.y), 0.05), 1.0) * detail;
            col = vec3(0.2, 0.185, 0.19) * (0.86 + 0.3 * h21(floor(cell))) * (1.0 - 0.4 * joint);
            float inlay = band(fract(st.x / 6.4) * 6.4, 2.9, 3.15) * step(0.3, fract(st.y / 9.0));
            col = mix(col, vec3(0.75, 0.42, 0.14), inlay);
            lamps += vec3(1.0, 0.55, 0.2) * inlay * 0.35 * NIGHT;
            col = mix(col, vec3(0.34, 0.06, 0.07), band(off, ${PROM_HALF.toFixed(1)}, ${PROM_HALF.toFixed(1)} + 0.8));
          }
        }

        // inside a park there are no streets: lawn and paths
        float open = 0.0;
        for (int i = 0; i < ${zones.length}; i++) {
          vec4 z = uZones[i];
          float inset = min(min(vW.x - z.x, z.y - vW.x), min(vW.z - z.z, z.w - vW.z)) - (S * 0.5 - 1.5);
          if (inset < 0.0) continue;
          vec2 c = vec2(z.x + z.y, z.z + z.w) * 0.5;
          open = 1.0;
          {
            vec3 grass = vec3(0.045, 0.085, 0.04) * (0.7 + 0.6 * vnoise(vW.xz * 0.23)) * (0.9 + 0.2 * h21(floor(vW.xz * 4.0)) * detail);
            float path = max(1.0 - smoothstep(3.4, 3.8, abs(vW.x - c.x)), 1.0 - smoothstep(3.4, 3.8, abs(vW.z - c.y)));
            float oval = length((vW.xz - c) / vec2((z.y - z.x) * 0.34, (z.w - z.z) * 0.36));
            path = max(path, 1.0 - smoothstep(0.014, 0.024, abs(oval - 1.0)));
            path = max(path, 1.0 - smoothstep(2.4, 2.8, inset));
            earth = mix(grass, vec3(0.2, 0.17, 0.14) * (0.85 + 0.3 * h21(floor(vW.xz * 2.0)) * detail), path);
            // pools under the lamps that line the cross walk
            float lx = z.x + 22.0 + 17.0 * clamp(floor((vW.x - z.x - 22.0) / 17.0 + 0.5), 0.0, floor((z.y - z.x - 36.0) / 17.0));
            float lz = c.y + (vW.z > c.y ? 3.1 : -3.1);
            vec2 d = vW.xz - vec2(lx, lz);
            lamps = vec3(1.0, 0.68, 0.36) * exp(-dot(d, d) / 22.0) * 0.5;
            // and under those round the oval walk
            vec2 radii = vec2((z.y - z.x) * 0.34, (z.w - z.z) * 0.36);
            float a0 = atan((vW.z - c.y) / radii.y, (vW.x - c.x) / radii.x) / 6.28318 * ${PARK_LAMPS}.0;
            float a1 = (floor(a0) + 0.5) / ${PARK_LAMPS}.0 * 6.28318;
            vec2 post = c + vec2(cos(a1), sin(a1)) * (radii + 4.0);
            vec2 dp = vW.xz - (post + normalize(c - post) * 1.5);
            lamps += vec3(1.0, 0.68, 0.36) * exp(-dot(dp, dp) / 26.0) * 0.5;
          }
        }
        col = mix(col, earth, open);

        // round the edge of the islands: the highway, a planted strip and the promenade
        // (only the harbour front: on the other sides the streets run on into the outer city)
        float ring_ = vW.z - ${HALF_Z.toFixed(1)};
        if (ring_ > 9.5) {
          open = 1.0;
          float along = vW.x;
          if (ring_ < 30.0) {
            col = vec3(0.08, 0.077, 0.09) * (0.75 + 0.5 * vnoise(vW.xz * 0.35));
            float solid = max(band(ring_, 10.8, 11.1), band(ring_, 28.9, 29.2));
            float dash = max(band(ring_, 15.3, 15.55), band(ring_, 24.4, 24.65)) * step(0.55, fract(along / 9.0));
            col = mix(col, vec3(0.6, 0.6, 0.62), max(solid, dash));
            col = mix(col, vec3(0.62, 0.45, 0.08), band(abs(ring_ - 20.0), 0.14, 0.34));
          } else if (ring_ < 37.0) {
            col = vec3(0.06, 0.12, 0.05) * (0.7 + 0.6 * vnoise(vW.xz * 0.7));
            col = mix(col, vec3(0.36, 0.34, 0.33), max(band(ring_, 30.0, 30.4), band(ring_, 36.6, 37.0)));
          } else {
            vec2 f = fract(vec2(along, ring_) / 1.5);
            col = vec3(0.24, 0.2, 0.175) * (0.85 + 0.25 * h21(floor(vec2(along, ring_) / 1.5))) * (1.0 - 0.3 * min(step(f.x, 0.05) + step(f.y, 0.05), 1.0) * detail);
            col = mix(col, vec3(0.45, 0.42, 0.4), band(ring_, 44.4, 46.5));
          }
        }

        // rain has been through: a film of water and deeper puddles by the kerbs
        float pool = vnoise(vW.xz * 0.11) * 0.7 + vnoise(vW.xz * 0.47 + 9.0) * 0.3;
        float puddle = smoothstep(0.52 - 0.1 * uRain, 0.66 - 0.09 * uRain, pool) * (1.0 - block);
        puddle *= (1.0 - open) * (0.08 + 0.92 * uRain) * (1.0 - SNOW);
        col *= (1.0 - 0.55 * puddle) * (1.0 - 0.16 * uRain);
        // snow lies deep on the pavements and in ruts on the road
        if (SNOW > 0.01) {
          float drift = 0.72 + 0.35 * vnoise(vW.xz * 0.6) + 0.15 * vnoise(vW.xz * 3.1) * detail;
          float ruts = road * (1.0 - block) * band(fract((roadX > 0.5 ? m.x : m.y) / 1.9 + 0.5), 0.3, 0.7);
          col = mix(col, ${SNOW_COL} * min(drift, 1.05), clamp(SNOW * (mix(0.95, 0.62, road) - 0.42 * ruts) * drift, 0.0, 1.0));
        }
        diffuseColor.rgb = col;

        vec3 V = normalize(vW - cameraPosition);
        vec2 wob = vec2(vnoise(vW.xz * 1.9), vnoise(vW.xz * 1.9 + 17.0)) - 0.5;
        vec3 n = normalize(vec3(wob.x * 0.09 * (1.0 - puddle * 0.8), 1.0, wob.y * 0.09 * (1.0 - puddle * 0.8)));
        vec3 ring = vec3(0.0);
        float ringFade = FALL * (1.0 - smoothstep(14.0, 34.0, distance(cameraPosition, vW)));
        if (ringFade > 0.01) ring = ripples(vW.xz, uTime) * ringFade * (0.25 + 0.75 * max(puddle, open * 0.3));
        n = normalize(n + vec3(ring.x, 0.0, ring.y) * 0.3);
        vec3 R = reflect(V, n);
        float fres = 0.05 + 0.95 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0);
        float inX = 1.0 - step(10.4, a.x), inZ = 1.0 - step(10.4, a.y);
        vec3 mirrored;
        float soft = mix(0.55 - 0.45 * puddle, 1.0, smoothstep(25.0, 110.0, distance(cameraPosition, vW)));
        if (inX > 0.5 && inZ < 0.5) {
          float dx = m.x * sign(vW.x);
          float t = (10.4 * sign(R.x) - dx) / (abs(R.x) < 0.02 ? 0.02 * sign(R.x + 1e-5) : R.x);
          mirrored = t * R.y < 90.0 ? wallMirror(vW.z + t * R.z, t * R.y, dw, soft) : skyGradient(R, vW.xz);
        } else if (inZ > 0.5 && inX < 0.5) {
          float t = (10.4 * sign(R.z) - m.y) / (abs(R.z) < 0.02 ? 0.02 * sign(R.z + 1e-5) : R.z);
          mirrored = t * R.y < 90.0 ? wallMirror(vW.x + t * R.x, t * R.y, dw, soft) : skyGradient(R, vW.xz);
        } else mirrored = envCity(R, vW.xz);
        // rain lays a film over the pavements too, so more of the city shows in them
        vec3 glow = mirrored * fres * (mix(0.07, 0.18, NIGHT) + 0.65 * puddle + 0.12 * uRain) * (1.0 - block * (0.8 - 0.4 * uRain)) * (1.0 - open) * (1.0 - SNOW * 0.9);

        // lamps stand 6.8 m either side of every centre line
        vec3 lampTint = mix(vec3(1.0, 0.74, 0.46), streetColor(dw), 0.2) * uNight * (1.0 - open);
        float ripple = wob.x * 0.3;
        vec2 rel = vec2(sign(vW.x) * (mod(q.x, P) - P * 0.5), mod(q.y, P) - P * 0.5);
        if (inX > 0.5) {
          float line = vW.x - m.x * sign(vW.x), zc = vW.z - rel.y;
          glow += lampLight(vec2(line + 5.4, zc - 20.0), lampTint, ripple, col) + lampLight(vec2(line + 5.4, zc + 14.0), lampTint, ripple, col);
          glow += lampLight(vec2(line - 5.4, zc + 20.0), lampTint, ripple, col) + lampLight(vec2(line - 5.4, zc - 14.0), lampTint, ripple, col);
          // light from the shop windows falls across the pavement
          float bay = floor(vW.z / 4.2);
          vec3 shop = windowLight(h21(vec2(bay, floor(vW.x / P))) * 0.8);
          glow += shop * NIGHT * smoothstep(6.4, 10.4, a.x) * (1.0 - roadZ) * (1.0 - step(11.6, a.x)) * (1.0 - open) * (0.012 + 0.05 * (1.0 - abs(fract(vW.z / 4.2) - 0.5) * 2.0));
        }
        if (inZ > 0.5) {
          float line = vW.z - m.y, xc = vW.x - rel.x;
          glow += lampLight(vec2(xc - 20.0, line + 5.4), lampTint, ripple, col) + lampLight(vec2(xc + 14.0, line + 5.4), lampTint, ripple, col);
          glow += lampLight(vec2(xc + 20.0, line - 5.4), lampTint, ripple, col) + lampLight(vec2(xc - 14.0, line - 5.4), lampTint, ripple, col);
          float bay = floor(vW.x / 4.2);
          vec3 shop = windowLight(h21(vec2(bay, floor(vW.z / P))) * 0.8);
          glow += shop * NIGHT * smoothstep(6.4, 10.4, a.y) * (1.0 - roadX) * (1.0 - step(11.6, a.y)) * (1.0 - open) * (0.012 + 0.05 * (1.0 - abs(fract(vW.x / 4.2) - 0.5) * 2.0));
        }
        glow += col * lamps * 1.8 * uNight;
        glow += vec3(0.05, 0.065, 0.11) * ring.z;
        totalEmissiveRadiance += glow;
      }`);
  };
  const build = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    build.call(m, s, r);
    shaded(s, 'vW + vec3(0.0, 0.3, 0.0)');
  };
  m.customProgramCacheKey = () => 'ground';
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
        totalEmissiveRadiance += vec3(0.04, 0.055, 0.1) * ring.z;
        R.y = abs(R.y);
        vec4 dw = districtW(vW.xz);
        vec3 refl = envCity(R, vW.xz);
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
        float fres = 0.3 + 0.7 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 3.0);
        totalEmissiveRadiance += refl * fres;
        // the moon's broken road across the water
        float crest = smoothstep(0.7, 0.86, n3) * smoothstep(0.4, 0.75, n2) * fade;
        float toMoon = max(dot(R, SUNDIR), 0.0);
        totalEmissiveRadiance += mix(SUNCOL, vec3(0.45, 0.58, 1.0), NIGHT) * (pow(toMoon, 24.0) * 0.12 + pow(toMoon, 90.0) * smoothstep(0.55, 0.8, n3) * 1.4) * gSun * (1.0 - OVERCAST);
        totalEmissiveRadiance += vec3(0.3, 0.38, 0.6) * crest * 0.05;
        // far out, the low sun or the moon scatters into a road of hard flecks
        vec2 sa = normalize(SUNDIR.xz + 1e-4);
        vec2 flat_ = vW.xz - cameraPosition.xz;
        float reach = length(flat_);
        float path = pow(max(dot(flat_ / max(reach, 1.0), sa), 0.0), 55.0);
        if (path > 0.01) {
          vec2 q = vec2(dot(vW.xz, vec2(sa.y, -sa.x)) * 0.13, dot(vW.xz, sa) * 0.045);
          float fleck = smoothstep(0.6, 0.8, vnoise(q + vec2(uTime * 0.25, uTime * 0.6)) * 0.65 + vnoise(q * 3.1 - uTime * 0.4) * 0.35);
          totalEmissiveRadiance += mix(SUNCOL * mix(0.55, 1.5, smoothstep(0.1, 0.4, NIGHT)), vec3(0.42, 0.55, 0.95), smoothstep(0.75, 0.9, NIGHT))
            * path * (fleck * 0.9 + 0.08) * smoothstep(90.0, 420.0, reach) * (1.0 - OVERCAST) * (1.0 - FOGGY);
        }
      }`);
  };
  const build = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    build.call(m, s, r);
    shaded(s, 'vW + vec3(0.0, 0.3, 0.0)');
  };
  m.customProgramCacheKey = () => 'water';
  return m;
}

/**
 * Vertex-coloured toon material for everything built from parts. Vertices marked
 * with `aGlow` shine on their own; things near the ground are lit by the street
 * lamps, and a thin moonlit edge keeps silhouettes apart.
 */
export function partMaterial(): MeshToonMaterial {
  const m = new MeshToonMaterial({ vertexColors: true, gradientMap: worldGradient() });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute float aGlow; varying vec3 vGlow; varying vec3 vPart; varying vec3 vOwn; varying vec3 vOwnN;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vGlow = color * aGlow;
      // the surface is painted in the thing's own space, so it travels with it
      vOwn = position;
      vOwnN = normal;
      vec4 partW = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        partW = instanceMatrix * partW;
      #endif
      vPart = (modelMatrix * partW).xyz;`);
    Object.assign(s.uniforms, worldUniforms);
    s.fragmentShader = GLSL_SKY + `uniform float uRain; varying vec3 vGlow; varying vec3 vPart; varying vec3 vOwn; varying vec3 vOwnN;
    float pHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float pNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y); }
    ` + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        if (dot(vGlow, vGlow) < 0.0001) {
          // brushed-on texture: mottled paint, speckle, weathering towards the foot, and
          // printed hatching on the faces turned from the sky
          vec3 an = abs(vOwnN);
          vec2 st = an.y > max(an.x, an.z) ? vOwn.xz : an.x > an.z ? vOwn.zy : vOwn.xy;
          float near = 1.0 - smoothstep(0.02, 0.09, fwidth(st.x) + fwidth(st.y));
          float mottle = pNoise(st * 2.3) * 0.6 + pNoise(st * 6.0 + 7.0) * 0.4;
          diffuseColor.rgb *= 0.86 + 0.28 * mottle;
          diffuseColor.rgb *= 1.0 + (step(0.9, pHash(floor(st * 26.0))) - step(0.92, pHash(floor(st * 26.0) + 3.0))) * 0.16 * near;
          diffuseColor.rgb *= 1.0 - 0.14 * smoothstep(0.55, 0.0, vOwn.y) * step(an.y, 0.5) * step(0.0, vOwn.y);
          float away = 1.0 - smoothstep(-0.1, 0.35, dot(normalize(vOwnN), normalize(vec3(0.5, 0.75, 0.3))));
          float line = step(0.62, fract((st.x + st.y) * 11.0));
          diffuseColor.rgb *= 1.0 - 0.2 * away * line * near;
        }
        // lamps and lit panes are dim by day; snow settles on whatever faces the sky
        totalEmissiveRadiance += vGlow * mix(0.22, 1.0, NIGHT);
        float upward = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.68, 0.8), SNOW * smoothstep(0.55, 0.85, upward) * step(length(vGlow), 0.01));
        #ifdef USE_FOG
          float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * streetColor(districtW(vFogWorld.xz)) * 0.55 * exp(-max(vPart.y, 0.0) / 5.0) * NIGHT;
          // wet paint, metal and cloth shine along their edges and where they face the sky
          float sky = max(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)), 0.0);
          totalEmissiveRadiance += vec3(0.028, 0.042, 0.085) * rim * (1.0 + 1.6 * uRain) * NIGHT;
          totalEmissiveRadiance += vec3(0.02, 0.028, 0.05) * pow(sky, 3.0) * uRain;
        #endif
      }`);
    shaded(s, 'vPart + vec3(0.0, 0.6, 0.0)');
  };
  m.customProgramCacheKey = () => 'parts';
  return m;
}
