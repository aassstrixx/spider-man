import { Color, DataTexture, LinearFilter, MeshToonMaterial, RGBAFormat, ShaderChunk } from 'three';
import './atmosphere';
import { GLSL_PALETTE, GLSL_SUN, SUN_DIR, vec3 } from './palette';
import { GLSL_SHADE, shadeUniforms } from './sunShade';

export const worldUniforms = { uNight: { value: 0 }, uTime: { value: 0 } };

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

const SUNXZ = `vec2(${SUN_DIR[0].toFixed(3)}, ${SUN_DIR[2].toFixed(3)})`;
/** the colour the low sun paints on edges and glass */
const GOLD = vec3('#ffb45c');

// the sun is directional light 0: the city-wide shade map switches it off behind towers
const SHADED_LIGHTS = ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight );\n\t\t#if UNROLLED_LOOP_INDEX == 0\n\t\tdirectLight.color *= gSun;\n\t\t#endif',
);
/** adds the sun shade lookup to a material; `expr` is GLSL for the world point to test */
function shaded(s: { uniforms: object; fragmentShader: string }, expr: string) {
  Object.assign(s.uniforms, shadeUniforms);
  s.fragmentShader = GLSL_SHADE + 'float gSun = 1.0;\n' + s.fragmentShader
    .replace('#include <emissivemap_fragment>', `gSun = sunReach(${expr});\n#include <emissivemap_fragment>`)
    .replace('#include <lights_fragment_begin>', SHADED_LIGHTS);
}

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
    s.fragmentShader = 'uniform float uNight; uniform float uTime; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec3 vInfo; varying vec3 vWorld; varying float vBase;\n' + GLSL_PALETTE + NOISE + PULSE + ROOM +
      s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        int style = int(vInfo.x + 0.5);
        float seed = floor(vInfo.y * 997.0 + 0.5) / 997.0;
        int shape = int(vInfo.z + 0.5);          // 0 box, 1 round, 2 eight-sided
        vec3 base = diffuseColor.rgb;
        vec4 dw = districtW(vWorld.xz);
        vec3 V = normalize(vWorld - cameraPosition);
        vec3 glow = vec3(0.0);
        if (vN.y > 0.5) {
          // roofs: membrane patches, gravel, plant and hatches with their evening shadows,
          // puddles that hold the sky, and a stone coping the sun picks out
          vec2 q = vLocal.xz;
          vec3 roof = base * 0.3 + mix(vec3(0.16, 0.09, 0.11), vec3(0.09, 0.11, 0.2), h21(vec2(seed, 61.0)));
          roof *= 0.75 + 0.5 * vnoise(q * 0.22 + seed * 31.0);
          float seen = 1.0 - smoothstep(0.25, 0.9, max(fwidth(q.x), fwidth(q.y)) * 0.6);
          roof *= 1.0 - 0.3 * max(band(fract(q.x / 3.0), 0.0, 0.025), band(fract(q.y / 5.0), 0.0, 0.018)) * seen;
          roof += (h21(floor(q * 5.0)) - 0.5) * 0.05 * (1.0 - smoothstep(0.2, 0.6, fwidth(q.x * 5.0)));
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
              vec3 lid = k > 0.9 ? vec3(0.04, 0.16, 0.2) : mix(vec3(0.42, 0.27, 0.25), vec3(0.3, 0.32, 0.44), h21(cid + 9.0));
              lid *= 1.0 - 0.3 * band(fract(cf.x * 9.0), 0.0, 0.35) * step(0.72, k) * seen;
              roof = mix(roof, lid, unit);
              glow += ${GOLD} * unit * (1.0 - smoothstep(0.0, 0.06, min(cf.x + half_.x, cf.y + half_.y))) * 0.45 * gSun * seen;
            }
          }
          float puddle = smoothstep(0.58, 0.68, vnoise(q * 0.13 + seed * 7.0)) * smoothstep(0.8, 1.6, edge);
          if (puddle > 0.01) {
            float fres = 0.18 + 0.82 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0);
            glow += envCity(vec3(V.x, -V.y, V.z), vWorld.xz) * fres * puddle * 0.8;
            roof *= 1.0 - 0.7 * puddle;
          }
          roof = mix(roof, base * 0.75 + vec3(0.14, 0.09, 0.09), 1.0 - smoothstep(0.5, 0.6, edge));
          diffuseColor.rgb = roof * (1.0 - 0.45 * band(edge, 0.56, 0.75));
          // the coping rim blazes where it meets the sun
          glow += ${GOLD} * (1.0 - smoothstep(0.08, 0.3 + fwidth(edge), edge)) * 0.55 * min(1.0, 0.6 / (0.3 + fwidth(edge))) * gSun;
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
          wall = mix(wall, wall * vec3(1.3, 0.9, 0.85), vnoise(vec2(u, h) * 0.055 + seed * 17.0));
          wall *= 0.9 + 0.2 * vnoise(vec2(u * 1.9, h * 0.16) + seed * 29.0);
          vec3 trim = mix(vec3(0.9, 0.66, 0.42), vec3(0.9, 0.86, 0.82), h21(vec2(seed, 3.0)));
          vec3 frameCol = h21(vec2(seed, 11.0)) < 0.5 ? vec3(0.85, 0.74, 0.62) : h21(vec2(seed, 12.0)) < 0.5 ? vec3(0.07, 0.035, 0.1) : vec3(0.03, 0.2, 0.22);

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
          if (style == 14) wall = mix(vec3(0.62, 0.7, 0.75) * (0.55 + base), wall, step(0.09, f.y));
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
          wall *= mix(vec3(0.74, 0.66, 0.92), vec3(1.08, 1.04, 1.0), above);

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

          // who lives here: every building has its own temperature of light
          float kind = h21(vec2(seed, 31.0));
          float pNeon = dot(dw, vec4(0.05, 0.04, 0.46, 0.03)), pCool = dot(dw, vec4(0.1, 0.42, 0.3, 0.16));
          float tone = h21(id.yx + seed * 5.0 + face);
          vec3 warm = tone < 0.45 ? vec3(1.0, 0.56, 0.16) : tone < 0.75 ? vec3(1.0, 0.33, 0.13) : vec3(1.0, 0.74, 0.36);
          vec3 cool = tone < 0.6 ? vec3(0.18, 0.92, 0.8) : vec3(0.45, 0.74, 1.0);
          vec3 neon = tone < 0.6 ? vec3(1.0, 0.14, 0.5) : vec3(0.5, 0.24, 1.0);
          vec3 lampCol = kind < pNeon ? neon : kind < pNeon + pCool ? cool : warm;
          if (h21(id + seed * 3.3) > 0.88) lampCol = warm;

          float habit = 0.3 + 1.4 * h21(vec2(seed, 29.0));
          float chance = clamp((0.04 + uNight * 0.2) * habit, 0.0, 0.7);
          float rnd = h21(id + seed * 91.7 + face);
          float lit = step(1.0 - chance, rnd);
          if (!homes && style != 4 && style != 5 && style != 10) {
            float floorOn = step(1.0 - 0.06 - uNight * 0.14, h21(vec2(id.y, seed * 41.0)));
            lit = max(lit * step(0.5, h21(id.yx + 3.0)), floorOn * step(0.25, h21(vec2(floor(id.x / 3.0), id.y))));
          }

          // glazing: dark glass that mirrors the painted city around it
          vec3 R = reflect(V, N);
          R.xy += (vec2(h21(id + seed), h21(id.yx + seed + 4.0)) - 0.5) * 0.04 * fine;
          float fres = pow(1.0 - clamp(abs(dot(V, N)), 0.0, 1.0), 3.0);
          float mirror = curtainWall ? 0.6 + 0.4 * fres : 0.3 + 0.55 * fres;
          vec3 tint = curtainWall ? mix(vec3(0.75), base * 2.6 + 0.12, 0.6) : vec3(0.8, 0.85, 1.0);
          vec3 reflection = envCity(normalize(R), vWorld.xz) * tint * mirror;
          vec3 pane = curtainWall ? base * 0.12 : vec3(0.02, 0.022, 0.07);
          // whole bays of glass flash gold where they throw the sun towards the eye
          float gleam = pow(max(dot(normalize(R), ${GLSL_SUN}), 0.0), 22.0) * gSun;
          reflection += ${GOLD} * gleam * (0.7 + 0.8 * h21(id.yx + seed)) * (curtainWall ? 1.0 : 0.5)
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
          float power = 0.95 + 0.55 * h21(id + 9.0);
          vec3 paneGlow = mix(reflection, room * power + reflection * 0.15, lit);
          if (lit < 0.5) {
            // a few televisions flicker in the dark
            float tv = step(0.985, h21(id.yx * 3.1 + seed * 23.0));
            paneGlow += tv * vec3(0.1, 0.35, 0.8) * (0.35 + 0.65 * vnoise(vec2(uTime * 5.0, id.x + id.y))) * (1.0 - wuv.y * 0.6);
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
            glow += lampCol * exp(-length(out2) * 7.0) * 0.16 * (1.0 - glass) * fine;
          }

          if (style == 0) {
            float mull = max(band(f.x, 0.0, 0.035), band(f.y, 0.155, 0.175));
            col = mix(col, vec3(0.5, 0.66, 0.85) * (0.3 + base), mull * inside * fine);
            col = mix(col, base * 0.3, step(f.y, 0.16) * inside * fine);
            glow *= 1.0 - mull * inside * fine;
          }
          if (style == 6) { float bar = band(fract(g.x * 2.0), 0.0, 0.05) * glass * fine; col = mix(col, wall * 0.45, bar); glow *= 1.0 - bar; }
          if (style == 9) { float fin = band(f.x, 0.0, 0.09) * inside * (0.4 + 0.6 * fine); col = mix(col, vec3(0.55, 0.62, 0.85), fin); glow *= 1.0 - fin; }
          if (style == 12) {
            // gilded piers catch the street from below
            float pier = (1.0 - band(f.x, 0.12, 0.88)) * step(0.0, g.x) * step(g.x, cols);
            col = mix(col, vec3(0.75, 0.43, 0.13), pier);
            glow = mix(glow, vec3(0.34, 0.15, 0.04) * exp(-mod(h, 46.0) / 22.0), pier);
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
            vec3 farGlow = mix(reflection * 0.95, lampCol * 1.15, share);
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
            vec3 shopLamp = pick < 0.3 ? vec3(1.0, 0.62, 0.24) : pick < 0.5 ? vec3(1.0, 0.2, 0.42) : pick < 0.72 ? vec3(0.16, 0.9, 0.78) : pick < 0.9 ? mix(accentColor(dw), vec3(1.0), 0.15) : vec3(0.4, 0.24, 1.0);
            vec3 d = vec3(dot(V, T), V.y, max(-dot(V, N), 0.08));
            vec3 p = vec3(bx * 4.2, wy, 0.0);
            vec3 shopIn = roomColor(p, d, vec3(4.2, 3.4, 3.4), shopLamp * 0.85, fract(pick * 9.0));
            // shelves of goods along the back wall
            float tz = 3.4 / d.z;
            vec2 back = p.xy + d.xy * tz;
            if (back.x > 0.2 && back.x < 4.0 && back.y > 0.7 && back.y < 2.7) {
              vec2 item = vec2(floor(back.x * 4.0), floor(back.y * 2.2));
              vec3 goods = 0.5 + 0.5 * cos(6.283 * (h21(item + bay) + vec3(0.0, 0.33, 0.66)));
              float shelf = step(fract(back.y * 2.2), 0.14);
              shopIn = mix(shopIn, mix(goods * shopLamp * 0.75, shopLamp * 0.14, shelf), 0.85 * step(0.3, fract(back.x * 4.0) + h21(item)));
            }
            float door = band(bx, 0.63, 0.86) * step(wy, 2.85) * step(0.4, pick);
            float posts = max(max(band(fract(bx * 3.0), 0.0, 0.035), band(wy, 2.55, 2.63)), 1.0 - band(bx, 0.09, 0.91) * band(wy, 0.52, 3.12));
            float shutter = step(0.9, fract(pick * 13.0));
            vec3 metal = base * 0.18 + vec3(0.05, 0.035, 0.1) * (0.6 + 0.4 * step(0.5, fract(wy * 7.0)));
            metal = mix(metal, shopLamp * 0.16, smoothstep(0.55, 0.7, vnoise(vec2(u, wy) * 1.3 + seed * 9.0)) * band(wy, 0.7, 2.3));
            col = mix(wall * 0.45, mix(frameCol * 0.25, metal, shutter), open);
            vec3 shopGlow = shopIn * (1.0 - door * 0.55) * (1.0 - posts * fine * 0.92) * (1.0 - shutter) * 1.05;
            glow = shopGlow * open * 0.82;
            float fascia = band(wy, 3.4, 4.3);
            col = mix(col, frameCol * 0.14 + 0.012, fascia * 0.92);
            glow += shopLamp * band(wy, 3.46, 3.55) * step(0.3, u) * step(u, width - 0.3) * (1.0 - shutter) * 1.5;
            glow += shopLamp * fascia * 0.03;
          }

          // tall upper tiers are floodlit from their own setbacks
          if (vBase > 55.0 && h21(vec2(seed, 41.0)) < 0.3) {
            vec3 flood = h21(vec2(seed, 43.0)) < 0.5 ? accentColor(dw) : vec3(1.0, 0.55, 0.2);
            glow += flood * (col * 0.9 + 0.02) * exp(-h / 9.0);
          }
          if (vSize.y > 70.0 && h21(vec2(seed, 47.0)) < 0.18) glow += accentColor(dw) * band(h, vSize.y - 3.3, vSize.y - 2.8) * 1.5;

          // bright rims: the sunward corner and the top edge burn gold, the other corner stays cool
          if (shape != 1) {
            bool sunRight = dot(T.xz, ${SUNXZ}) > 0.0;
            float dSun = sunRight ? width - u : u, dCity = width - dSun;
            float rimW = 0.12 + fwidth(u) * 1.2;
            // as an edge shrinks below a pixel its light is shared, not spread
            glow += ${GOLD} * (1.0 - smoothstep(0.0, rimW, dSun)) * 0.8 * min(1.0, 0.45 / rimW) * gSun;
            glow += ${GOLD} * exp(-dSun * 1.6) * col * 0.5 * gSun;
            glow += accentColor(dw) * exp(-dCity * 8.0) * 0.08;
          }
          float topW = 0.18 + fwidth(h) * 1.2;
          glow += ${GOLD} * smoothstep(vSize.y - topW, vSize.y - 0.03, h) * 0.6 * min(1.0, 0.55 / topW) * gSun;

          // warm light up high, cool evening air down in the streets
          col *= mix(vec3(0.84, 0.88, 1.08), vec3(1.12, 1.0, 0.9), smoothstep(8.0, 130.0, wy));
          col *= mix(0.62, 1.0, clamp(wy / 10.0, 0.0, 1.0));
          col *= 1.0 - 0.16 * smoothstep(vSize.y - 2.6, vSize.y - 0.4, h);
          // shaded walls still catch the warm light thrown back off the sunlit side of the street
          glow += vec3(1.0, 0.42, 0.24) * col * 0.22 * smoothstep(2.0, 110.0, wy) * (1.0 - gSun);
          glow += streetColor(dw) * exp(-wy / 13.0) * (0.025 + col * 0.14);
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
export function groundMaterial(pitch: number, street: number, riverHalf: number, halfZ: number): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: worldGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = 'uniform float uNight; uniform float uTime; varying vec3 vW;\n' + GLSL_PALETTE + NOISE + `
    // what a wet street mirrors: the windows of the wall across it
    vec3 wallMirror(float along, float y, vec4 dw, float soft){
      vec2 cell = vec2(floor(along / 2.6), floor(y / 3.4));
      float on = step(0.72, h21(cell));
      vec3 lamp = mix(streetColor(dw), accentColor(dw), step(0.6, h21(cell + 7.0)));
      vec3 c = vec3(0.04, 0.02, 0.09) + hazeColor(dw) * 0.4 + lamp * mix(on * 0.5, 0.14, soft);
      vec3 shop = mix(streetColor(dw), accentColor(dw), h21(vec2(floor(along / 4.2), 2.0)));
      return mix(c, shop * 0.7, (1.0 - smoothstep(2.5, 4.5, y)) * (1.0 - soft * 0.4));
    }
    // a street lamp: its pool of light and its long reflection towards the eye
    vec3 lampLight(vec2 at, vec3 tint, float ripple){
      vec2 d = vW.xz - at;
      vec3 c = tint * exp(-dot(d, d) / 15.0) * 0.5;
      vec2 eye = cameraPosition.xz;
      vec2 dir = at - eye;
      float dist = length(dir);
      dir /= max(dist, 0.01);
      float high = max(cameraPosition.y, 0.5);
      vec2 r = vW.xz - mix(eye, at, high / (high + 6.2));
      float along = dot(r, dir), across = r.x * dir.y - r.y * dir.x + ripple;
      float len = 0.8 + dist * 0.11;
      c += tint * exp(-across * across / 0.09) * exp(-along * along / (len * len)) * 1.5 * (1.0 - smoothstep(60.0, 130.0, dist));
      return c;
    }
    ` + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float P = ${pitch.toFixed(1)}, S = ${street.toFixed(1)};
        vec2 q = vec2(abs(vW.x) - ${riverHalf.toFixed(1)}, vW.z + ${halfZ.toFixed(1)});
        vec2 m = mod(q + P * 0.5, P) - P * 0.5;   // distance to the street centre lines
        vec2 a = abs(m);
        float roadX = 1.0 - step(S * 0.5 - 3.0, a.x), roadZ = 1.0 - step(S * 0.5 - 3.0, a.y);
        float road = max(roadX, roadZ);
        float block = step(S * 0.5, a.x) * step(S * 0.5, a.y);
        vec4 dw = districtW(vW.xz);
        float detail = 1.0 - smoothstep(0.2, 0.7, fwidth(vW.x));
        vec3 col = vec3(0.25, 0.16, 0.19) * (0.85 + 0.3 * h21(floor(vW.xz / 2.0)) * detail);   // paving slabs
        col *= 1.0 - 0.3 * max(band(fract(vW.x / 2.0), 0.0, 0.035), band(fract(vW.z / 2.0), 0.0, 0.035)) * detail;
        col = mix(col, vec3(0.16, 0.1, 0.14), block);
        vec3 asphalt = vec3(0.05, 0.042, 0.095) * (0.75 + 0.5 * vnoise(vW.xz * 0.35));
        asphalt += (h21(floor(vW.xz * 7.0)) - 0.5) * 0.016 * detail;
        col = mix(col, asphalt, road);
        // kerb stones catching the light
        float kerbLine = max(band(a.x, S * 0.5 - 3.12, S * 0.5 - 2.85) * (1.0 - roadZ), band(a.y, S * 0.5 - 3.12, S * 0.5 - 2.85) * (1.0 - roadX));
        col = mix(col, vec3(0.42, 0.28, 0.45), kerbLine * (1.0 - block));
        // worn lane paint
        float wear = 0.55 + 0.45 * smoothstep(0.25, 0.6, vnoise(vW.xz * 1.7));
        float dashX = roadX * (1.0 - roadZ) * (band(a.x, 0.12, 0.3) + band(a.x, 3.0, 3.18) * step(0.5, fract(vW.z / 6.0)));
        float dashZ = roadZ * (1.0 - roadX) * (band(a.y, 0.12, 0.3) + band(a.y, 3.0, 3.18) * step(0.5, fract(vW.x / 6.0)));
        col = mix(col, vec3(0.95, 0.5, 0.06), clamp(dashX + dashZ, 0.0, 1.0) * wear);
        float zx = roadX * band(a.y, 6.6, 9.4) * step(0.5, fract(m.x / 1.3));
        float zz = roadZ * band(a.x, 6.6, 9.4) * step(0.5, fract(m.y / 1.3));
        col = mix(col, vec3(0.62, 0.55, 0.68), clamp(zx + zz, 0.0, 1.0) * wear);

        // rain has been through: a film of water and deeper puddles by the kerbs
        float puddle = smoothstep(0.52, 0.66, vnoise(vW.xz * 0.11) * 0.7 + vnoise(vW.xz * 0.47 + 9.0) * 0.3) * (1.0 - block);
        col *= 1.0 - 0.6 * puddle;
        diffuseColor.rgb = col;

        vec3 V = normalize(vW - cameraPosition);
        vec2 wob = vec2(vnoise(vW.xz * 1.9), vnoise(vW.xz * 1.9 + 17.0)) - 0.5;
        vec3 n = normalize(vec3(wob.x * 0.09 * (1.0 - puddle * 0.8), 1.0, wob.y * 0.09 * (1.0 - puddle * 0.8)));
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
        vec3 glow = mirrored * fres * (0.22 + 0.7 * puddle) * (1.0 - block * 0.8);

        // lamps stand 6.8 m either side of every centre line
        vec3 lampTint = mix(vec3(1.0, 0.62, 0.24), streetColor(dw), 0.45) * uNight;
        float ripple = wob.x * 0.7;
        vec2 rel = vec2(sign(vW.x) * (mod(q.x, P) - P * 0.5), mod(q.y, P) - P * 0.5);
        if (inX > 0.5) {
          float line = vW.x - m.x * sign(vW.x), zc = vW.z - rel.y;
          glow += lampLight(vec2(line + 5.4, zc - 20.0), lampTint, ripple) + lampLight(vec2(line + 5.4, zc + 14.0), lampTint, ripple);
          glow += lampLight(vec2(line - 5.4, zc + 20.0), lampTint, ripple) + lampLight(vec2(line - 5.4, zc - 14.0), lampTint, ripple);
          // shop windows wash the pavement in colour
          float bay = floor(vW.z / 4.2);
          vec3 shop = mix(streetColor(dw), accentColor(dw), h21(vec2(bay, floor(vW.x / P))));
          glow += shop * smoothstep(5.6, 10.4, a.x) * (1.0 - roadZ) * (0.01 + 0.035 * (1.0 - abs(fract(vW.z / 4.2) - 0.5) * 2.0));
        }
        if (inZ > 0.5) {
          float line = vW.z - m.y, xc = vW.x - rel.x;
          glow += lampLight(vec2(xc - 20.0, line + 5.4), lampTint, ripple) + lampLight(vec2(xc + 14.0, line + 5.4), lampTint, ripple);
          glow += lampLight(vec2(xc + 20.0, line - 5.4), lampTint, ripple) + lampLight(vec2(xc - 14.0, line - 5.4), lampTint, ripple);
          float bay = floor(vW.x / 4.2);
          vec3 shop = mix(streetColor(dw), accentColor(dw), h21(vec2(bay, floor(vW.z / P))));
          glow += shop * smoothstep(5.6, 10.4, a.y) * (1.0 - roadX) * (0.01 + 0.035 * (1.0 - abs(fract(vW.x / 4.2) - 0.5) * 2.0));
        }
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
  const m = new MeshToonMaterial({ color: new Color('#16305e'), gradientMap: worldGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = 'uniform float uNight; uniform float uTime; varying vec3 vW;\n' + GLSL_PALETTE + NOISE + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        // long swells and short chop bend the reflected ray, mostly up and down
        float n1 = vnoise(vW.xz * vec2(0.12, 0.09) + vec2(uTime * 0.18, uTime * 0.07));
        float n2 = vnoise(vW.xz * vec2(0.55, 0.42) - vec2(uTime * 0.45, -uTime * 0.2) + n1 * 2.0);
        float n3 = vnoise(vW.xz * 1.7 + vec2(uTime * 0.9, 0.0) + n2 * 2.0);
        vec3 V = normalize(vW - cameraPosition);
        float fade = 1.0 - smoothstep(60.0, 500.0, length(vW - cameraPosition));
        vec3 n = normalize(vec3((n2 - 0.5) * 0.1 + (n3 - 0.5) * 0.05 * fade, 1.0, (n1 - 0.5) * 0.12 + (n3 - 0.5) * 0.1 * fade));
        vec3 R = reflect(V, n);
        R.y = abs(R.y);
        vec4 dw = districtW(vW.xz);
        vec3 refl = envCity(R, vW.xz);
        // trace to the towers lining the banks so their windows run down the water
        float side = sign(R.x);
        float t = (side * ${(riverHalf + 10.4).toFixed(1)} - vW.x) / (abs(R.x) < 0.02 ? 0.02 * side : R.x);
        float z = vW.z + t * R.z, y = vW.y + t * R.y;
        float blockZ = floor((z + ${halfZ.toFixed(1)}) / ${pitch.toFixed(1)});
        float gap = step(9.0, mod(z + ${halfZ.toFixed(1)}, ${pitch.toFixed(1)})) * step(mod(z + ${halfZ.toFixed(1)}, ${pitch.toFixed(1)}), ${(pitch - 9).toFixed(1)});
        float high = 55.0 + 120.0 * h21(vec2(blockZ, side)) * (side > 0.0 ? 1.0 : 0.6);
        if (y < high && gap > 0.5 && abs(z) < ${halfZ.toFixed(1)}) {
          vec4 bank = districtW(vec2(side * 130.0, z));
          vec2 cell = vec2(floor(z / 4.0), floor(y / 4.4));
          float on = step(0.66, h21(cell + blockZ));
          float k = h21(cell.yx + 3.0);
          vec3 lamp = k < 0.6 ? streetColor(bank) : k < 0.85 ? accentColor(bank) : vec3(1.0, 0.82, 0.55);
          vec3 wallC = vec3(0.03, 0.015, 0.09) + hazeColor(bank) * 0.3;
          if (side > 0.0) wallC = mix(wallC, ${GOLD} * 0.8, 0.6 * smoothstep(20.0, 70.0, y));
          refl = mix(refl, wallC + lamp * on * 0.8, 0.9);
          refl = mix(refl, streetColor(bank) * 1.3, 1.0 - smoothstep(1.0, 6.0, y));
        }
        float fres = 0.42 + 0.58 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 3.0);
        totalEmissiveRadiance += refl * fres;
        // the sun's broken road across the water, and glints of the city on the crests
        float crest = smoothstep(0.7, 0.86, n3) * smoothstep(0.4, 0.75, n2) * fade;
        float toSun = max(dot(R, ${GLSL_SUN}), 0.0);
        totalEmissiveRadiance += ${GOLD} * (pow(toSun, 14.0) * 0.35 + pow(toSun, 60.0) * smoothstep(0.55, 0.8, n3) * 3.0) * gSun;
        totalEmissiveRadiance += mix(${GOLD}, streetColor(dw), step(0.55, n1)) * crest * 0.35;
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
 * with `aGlow` shine on their own, and silhouettes catch the district's colour.
 */
export function partMaterial(): MeshToonMaterial {
  const m = new MeshToonMaterial({ vertexColors: true, gradientMap: worldGradient() });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute float aGlow; varying vec3 vGlow; varying vec3 vPart;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vGlow = color * aGlow;
      vec4 partW = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        partW = instanceMatrix * partW;
      #endif
      vPart = (modelMatrix * partW).xyz;`);
    s.fragmentShader = 'varying vec3 vGlow; varying vec3 vPart;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        totalEmissiveRadiance += vGlow;
        #ifdef USE_FOG
          float rim = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
          vec3 sunView = normalize((viewMatrix * vec4(${GLSL_SUN}, 0.0)).xyz);
          totalEmissiveRadiance += (accentColor(districtW(vFogWorld.xz)) * 0.08 + ${GOLD} * smoothstep(-0.1, 0.6, dot(normal, sunView)) * 0.6 * gSun) * rim;
        #endif
      }`);
    shaded(s, 'vPart + vec3(0.0, 0.6, 0.0)');
  };
  m.customProgramCacheKey = () => 'parts';
  return m;
}
