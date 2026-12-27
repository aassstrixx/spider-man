// The printed surface of the 'toon' style, for every lit material: coloured key
// and rim light, Ben-Day dots where the light does not reach and pen strokes
// where a face is turned away from it. The dots and strokes belong to the
// surface, not the screen, so they stay put as the camera or the thing moves;
// their size follows the distance in octaves, so on screen they stay equally fine.
import { ShaderLib } from 'three';
import './photoLight';

const VERTEX = /* glsl */`
  {
    // the surface's own coordinates, in metres
    vec3 inkAt = transformed;
    mat4 inkFrame = modelMatrix;
    #ifdef USE_INSTANCING
      inkFrame = modelMatrix * instanceMatrix;
    #endif
    vInk = inkAt * vec3(length(inkFrame[0].xyz), length(inkFrame[1].xyz), length(inkFrame[2].xyz));
  }`;

const PARS = /* glsl */`
varying vec3 vInk;
float toonHash(vec2 p) { p = fract(p * vec2(0.3183, 0.3678)) + 0.71; p *= 17.0; return fract(p.x * p.y * (p.x + p.y)); }
float toonNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(toonHash(i), toonHash(i + vec2(1, 0)), f.x), mix(toonHash(i + vec2(0, 1)), toonHash(i + vec2(1, 1)), f.x), f.y);
}
// flat dabs laid at a slant, their edges ragged
float toonDabs(vec2 q) {
  vec2 p = vec2(q.x + q.y * 0.35, q.y * 2.4);
  float n = toonNoise(p) * 0.75 + toonNoise(p * 2.7 + 13.0) * 0.25;
  return smoothstep(0.34, 0.42, n) * 0.5 + smoothstep(0.58, 0.66, n) * 0.5;
}
// coverage of a screen of dots, or of strokes, in one cell size; aa is a pixel in cells
float toonDots(vec2 q, float amount, float aa) {
  vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * q;
  float r = 0.52 * sqrt(amount);
  return (1.0 - smoothstep(r - aa, r + aa, length(fract(g) - 0.5))) * step(0.01, amount);
}
float toonStrokes(vec2 q, float amount, float aa) {
  float s = abs(fract(dot(q, vec2(0.62, 0.78))) - 0.5);
  float half_ = 0.2 * amount;
  return (1.0 - smoothstep(half_ - aa, half_ + aa, s)) * step(0.01, amount);
}
`;

const SURFACE = /* glsl */`
if (PAINTED > 0.0) {
  // brush dabs that belong to the surface: each a little warmer or cooler than the last
  vec3 dx = dFdx(vInk), dy = dFdy(vInk);
  vec3 face = abs(cross(dx, dy));
  vec2 q = face.y > max(face.x, face.z) ? vInk.xz : (face.x > face.z ? vInk.zy : vInk.xy);
  float level = log2(max(max(length(dx), length(dy)), 1e-4) * 34.0);   // a dab is some thirty pixels
  level = max(level, -0.5);
  float a = exp2(floor(level)), dab = mix(toonDabs(q / a), toonDabs(q / (a * 2.0)), fract(level));
  float shines_ = smoothstep(0.06, 0.4, dot(totalEmissiveRadiance, vec3(0.299, 0.587, 0.114)));
  outgoingLight *= mix(vec3(1.0), mix(vec3(0.82, 0.86, 1.04), vec3(1.16, 1.08, 0.94), dab), PAINTED * (1.0 - shines_));
}
if (DOTSK + HATCHK + KEYS > 0.0) {
  const vec3 LUMA = vec3(0.299, 0.587, 0.114);
  float lumD = dot(reflectedLight.directDiffuse, LUMA), lumI = dot(reflectedLight.indirectDiffuse, LUMA);
  float shade = 1.0 - smoothstep(0.05, 0.42, lumD / (lumD + lumI + 1e-4));
  float shines = smoothstep(0.06, 0.4, dot(totalEmissiveRadiance, LUMA));
  vec3 toEye = normalize(vViewPosition);
  float toSun = dot(nonPerturbedNormal, normalize((viewMatrix * vec4(SUNDIR, 0.0)).xyz));
  float far = length(vViewPosition);

  if (KEYS > 0.0) {
    // warm where the sun strikes, cool violet where it does not
    vec3 cool = mix(vec3(0.72, 0.95, 1.18), vec3(0.76, 0.8, 1.32), NIGHT);
    outgoingLight *= mix(vec3(1.0), cool, shade * 0.75 * KEYS * (1.0 - shines));
    outgoingLight *= mix(vec3(1.0), vec3(1.12, 1.02, 0.86), (1.0 - shade) * (1.0 - NIGHT) * KEYS * (1.0 - shines));
    // and a second colour along whatever turns away from the eye
    float up = inverseTransformDirection(nonPerturbedNormal, viewMatrix).y;
    float turned = smoothstep(0.42, 0.96, 1.0 - saturate(dot(nonPerturbedNormal, toEye))) * (1.0 - smoothstep(0.45, 0.8, up));
    float side = smoothstep(-0.2, 0.3, toSun);
    vec3 rimColour = mix(mix(vec3(0.04, 0.35, 0.55), vec3(1.0, 0.5, 0.2), side),
                         mix(vec3(0.9, 0.04, 0.26), vec3(0.02, 0.56, 0.85), side), NIGHT);
    // stronger on a wet night, and on small rounded things more than on whole walls
    outgoingLight += rimColour * turned * mix(0.16, 0.1, NIGHT) * (1.0 + 2.2 * FALL) * KEYS * (1.0 - shines) * (1.0 - smoothstep(60.0, 180.0, far));
  }

  float near = (1.0 - smoothstep(55.0, 150.0, far)) * (1.0 - shines);
  if (DOTSFINE > 0.0 && near > 0.0 && DOTSK + HATCHK > 0.0) {
    vec3 dx = dFdx(vInk), dy = dFdy(vInk);
    vec3 face = abs(cross(dx, dy));
    vec2 q = face.y > max(face.x, face.z) ? vInk.xz : (face.x > face.z ? vInk.zy : vInk.xy);
    float pixel = max(max(length(dx), length(dy)), 1e-5);      // metres under one screen pixel
    float level = log2(pixel * 5.0 * DOTSFINE);                // a cell of five pixels of a 720p picture
    float step0 = exp2(floor(level)), mixUp = fract(level), step1 = step0 * 2.0;
    // dots where the light turns into shade, a faint screen of them in the shade close
    // by, and strokes on faces turned from the sun: print, not a mesh over everything
    float turn = smoothstep(-0.03, 0.07, toSun) * smoothstep(0.42, 0.16, toSun);
    float close = 1.0 - smoothstep(18.0, 45.0, far);
    float away = smoothstep(-0.05, -0.4, toSun);
    float dotted = max(turn * 0.3, shade * (1.0 - away) * close * 0.09) * near * DOTSK;
    float struck = shade * away * close * 0.6 * HATCHK;
    float ink = mix(toonDots(q / step0, dotted, pixel / step0), toonDots(q / step1, dotted, pixel / step1), mixUp);
    float pen = mix(toonStrokes(q / (step0 * 1.3), struck, pixel / step0), toonStrokes(q / (step1 * 1.3), struck, pixel / step1), mixUp);
    outgoingLight *= mix(vec3(1.0), vec3(0.79, 0.73, 0.9), ink);
    outgoingLight *= mix(vec3(1.0), vec3(0.8, 0.75, 0.9), pen);
  }
}`;

const toon = ShaderLib.toon;
const SUM_END = 'reflectedLight.indirectSpecular + totalEmissiveRadiance;';
if (!toon.fragmentShader.includes(SUM_END) || !toon.vertexShader.includes('#include <fog_vertex>')) {
  console.warn('toonSurface: the toon shader differs; the printed surface is off');
} else {
  toon.vertexShader = 'varying vec3 vInk;\n' + toon.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>' + VERTEX);
  toon.fragmentShader = toon.fragmentShader
    // (surfaces.ts, where a material includes it, reads gPaint as it samples)
    .replace('void main() {', PARS + '\nvoid main() {\n#ifdef HAS_SURFACES\n  gPaint = PAINTED;\n#endif')
    .replace(SUM_END, SUM_END + '\n' + SURFACE);
}
