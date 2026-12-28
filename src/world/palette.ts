// The night palette: late dusk has just gone, a high moon is the key light, and
// the city is lit the way real cities are, by windows, street lamps, shopfronts,
// floodlit crowns and screens. Colour comes from those sources, not from tinted
// walls. Districts differ only subtly, in the warmth of their haze and lamps.
import { Color } from 'three';
import { GLSL_REFLECT } from '../render/reflectGLSL';
import { GLSL_SKY } from './sky';

/** colours per mood, sRGB */
interface Mood {
  /** mid-distance haze */
  haze: string;
  /** light pollution along the horizon */
  horizon: string;
  /** the street lamps and the light they throw up */
  street: string;
  /** a second lamp colour: shopfronts, quay lights, reflections */
  accent: string;
}
export const MOOD: Record<'brooklyn' | 'midtown' | 'neon' | 'docks', Mood> = {
  // each quarter has its own night: plum and tangerine, cobalt and cream,
  // violet and rose among the screens, deep teal and sodium orange by the water
  brooklyn: { haze: '#321a52', horizon: '#8c4054', street: '#ff9430', accent: '#ffc070' },
  midtown: { haze: '#0e3286', horizon: '#4a44c4', street: '#ffcc80', accent: '#9ce0ff' },
  neon: { haze: '#44186c', horizon: '#a03684', street: '#ff9c90', accent: '#ff66cc' },
  docks: { haze: '#06424e', horizon: '#1c8274', street: '#ff861c', accent: '#78ffd0' },
};

const unit = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
/** direction towards the moon: well up in the north-west, so roofs and one face of each tower catch it */
export const MOON_DIR = unit(-0.38, 0.55, -0.74);
/** where the last of the dusk still lingers */
export const DUSK_DIR = unit(-1, 0, -0.3);

export interface Walls { brick: string[]; stone: string[]; deco: string[]; glass: string[]; office: string[]; trim: string[] }
/** the materials themselves, in the colours they have by daylight */
const brooklyn: Walls = {
  // brownstone, red and buff brick, and here and there a house its owner has painted
  brick: ['#8e4434', '#a45a3c', '#73353a', '#b07a50', '#5e3438', '#8a5444', '#a8382c', '#c89a54', '#6a7a62', '#566c86', '#c87a62', '#d8b46a'],
  stone: ['#c8b294', '#a89080', '#d8c8a8', '#948478', '#c99a86', '#a9b49c', '#e0c48c', '#9aaab8'],
  deco: ['#b09870', '#8a6a5c', '#c4b090', '#6c6470', '#a86a4a', '#5f8078'], glass: ['#4a6470', '#56586a', '#706058', '#3f7474', '#4a5c8a'],
  office: ['#a89484', '#807a84', '#b8a488', '#a86e5a', '#7e8e76'],
  trim: ['#80796c', '#706556', '#3d302e', '#30383e', '#2e4a40', '#5a2a28'],
};
const midtown: Walls = {
  brick: ['#76665e', '#5c6272', '#8a6258', '#a08468', '#94463a', '#b49060', '#5a6e64', '#7a4a52'],
  stone: ['#c6c8c0', '#a8b0b8', '#d4c8ac', '#b4aab4', '#c8a890', '#e2d8c0', '#9cb0a8'],
  deco: ['#bca880', '#7c8698', '#8a9a94', '#c4c0c4', '#b4724c', '#5e8a84', '#c8a04c', '#8a5a6a'],
  glass: ['#3c6478', '#3a5484', '#386c68', '#4a6496', '#4e5270', '#7a6c58', '#2c7088', '#2e5ca0', '#3e7a5a', '#8a6a42', '#7a4658'],
  office: ['#a4b0b4', '#8c94a8', '#c0b49c', '#b08a78', '#8aa098', '#d0c4b0'],
  trim: ['#7b807d', '#79705c', '#3d4850', '#2e384b', '#5a4434', '#284a48'],
};
export const WALLS = {
  brooklyn,
  midtown,
  neon: {
    brick: ['#6c5058', '#585468', '#8a5450', '#4c4c5c', '#a4483c', '#b48a58', '#4a6470'], stone: ['#b8aab0', '#9898a8', '#ccb4a8', '#d8c090', '#8ca8a8'],
    deco: ['#8c7c94', '#a07874', '#6c7890', '#b07a48', '#4e8480', '#a85a6a'], glass: ['#40486c', '#5a4868', '#38586c', '#6c4858', '#3c6470', '#2a5c98', '#2c7a78', '#8a5a40'],
    office: ['#98909c', '#a89098', '#8490a0', '#b49478', '#788e86'],
    trim: ['#797274', '#6e7477', '#312b3e', '#5e5755', '#5a2a34'],
  },
  docks: {
    brick: ['#80482e', '#94643a', '#4c5c50', '#60443c', '#9a3a2c', '#b08446', '#3e5a6a'], stone: ['#b0a080', '#8c9484', '#bcaa8c', '#a8765a'],
    deco: ['#947450', '#5c7468', '#706058', '#88503c'], glass: ['#3c5c5a', '#46586a', '#6a5c44'], office: ['#8c9080', '#a49070', '#748080', '#9a6650', '#5e7a8a'],
    trim: ['#776e5c', '#696e60', '#262e2b', '#3d2b21', '#5a2c22'],
  },
  /** banks: pale stone, bronze and dark glass */
  finance: {
    brick: ['#6c6460', '#7a6a58', '#8a4e40'], stone: ['#d8d4c4', '#bcb8ac', '#c8bca0', '#a4a8ac', '#e4dccc', '#b8a084'],
    deco: ['#c0ac7c', '#8c8478', '#a8b0b4', '#c89a52', '#6e928a'], glass: ['#2e4c5c', '#34406c', '#54503c', '#3a5a5a', '#246484', '#7a5c30', '#2c6a50'],
    office: ['#b0ac9c', '#989ca4', '#c4bca8', '#a89078', '#8ca0a8'],
    trim: ['#827d70', '#6c5e3f', '#303134', '#453b30', '#2a4640'],
  },
  /** the residential north: warm brick and limestone */
  uptown: {
    brick: ['#94503c', '#a86c4c', '#805048', '#b48c64', '#a83e30', '#c8a260', '#7a3a34', '#6e8068', '#607890', '#c27c66'],
    stone: ['#d4c4a4', '#bca48c', '#c8b8a8', '#d8b098', '#b4bca4', '#e4cc94'],
    deco: ['#bc9c6c', '#98786c', '#a8a498', '#b47452', '#6a8c86'], glass: ['#4c6474', '#5c5c74', '#3e7280'], office: ['#bca48c', '#9c9094', '#c8b490', '#b27e66', '#90a08a'],
    trim: ['#847d6e', '#776953', '#3e2e27', '#31383b', '#2e4c3e', '#642e2a'],
  },
} satisfies Record<string, Walls>;

const NAMES = ['brooklyn', 'midtown', 'neon', 'docks'] as const;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** blend weights [brooklyn, midtown, entertainment, docks] at a point; mirrors the GLSL below */
export function districtWeights(x: number, z: number): [number, number, number, number] {
  const west = 1 - smooth(-100, 100, x);
  const docks = west * smooth(200, 280, z) * smooth(-540, -460, x);
  const neon = (1 - west) * smooth(180, 260, x) * (1 - smooth(540, 620, x)) * smooth(-260, -170, z) * (1 - smooth(240, 320, z));
  return [west - docks, 1 - west - neon, neon, docks];
}

export function moodColor(key: keyof Mood, x: number, z: number, out = new Color()): Color {
  const w = districtWeights(x, z), tmp = new Color();
  out.setRGB(0, 0, 0);
  NAMES.forEach((d, i) => out.add(tmp.set(MOOD[d][key]).multiplyScalar(w[i])));
  return out;
}

/** a colour as a linear-space GLSL literal */
export function vec3(hex: string): string {
  const c = new Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

const mood = (key: 'street' | 'accent') => `(${NAMES.map((d, i) => `${vec3(MOOD[d][key])} * w.${'xyzw'[i]}`).join(' + ')})`;
const glsl = (v: number[]) => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;
/** haze and horizon change with the hour, so they come from the sky's uniforms */
const live = (first: number) => `(${NAMES.map((_, i) => `uSky[${first + i}] * w.${'xyzw'[i]}`).join(' + ')})`;

/** district blend, sky gradient and the lit city that glass and water mirror */
export const GLSL_PALETTE = `
#ifndef NIGHT_PALETTE
#define NIGHT_PALETTE
${GLSL_SKY}
vec4 districtW(vec2 p){
  float west = 1.0 - smoothstep(-100.0, 100.0, p.x);
  float docks = west * smoothstep(200.0, 280.0, p.y) * smoothstep(-540.0, -460.0, p.x);
  float neon = (1.0 - west) * smoothstep(180.0, 260.0, p.x) * (1.0 - smoothstep(540.0, 620.0, p.x))
    * smoothstep(-260.0, -170.0, p.y) * (1.0 - smoothstep(240.0, 320.0, p.y));
  return vec4(west - docks, 1.0 - west - neon, neon, docks);
}
vec3 hazeColor(vec4 w){ return ${live(0)}; }
vec3 horizonColor(vec4 w){ return ${live(4)}; }
// (in a photograph the street lamps are near enough one warm white everywhere)
vec3 streetColor(vec4 w){ return mix(mix(${mood('street')}, ${vec3('#ffc88a')}, PHOTO * (0.8 - 0.55 * PAINTED)), vec3(1.0, 0.07, 0.24), PAINTED * FALL * 0.6); }
vec3 accentColor(vec4 w){ return mix(mix(${mood('accent')}, ${vec3('#ffe2c0')}, PHOTO * 0.6 * (1.0 - PAINTED)), vec3(0.05, 0.75, 1.0), PAINTED * FALL * 0.6); }
float nightHash(vec2 p){ p = fract(p * vec2(127.34, 311.7)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
/** how much a direction looks towards where the sun goes down, 0..1 */
float duskward(vec3 d){ return smoothstep(-0.2, 1.0, dot(normalize(d.xz + 1e-4), normalize(${glsl(DUSK_DIR)}.xz))); }
vec3 skyGradient(vec3 d, vec2 origin){
  vec4 w = districtW(origin + d.xz * 420.0);
  float y = max(d.y, 0.0), t = duskward(d);
  vec3 col = mix(horizonColor(w), uSky[10], smoothstep(0.0, 0.16, y));
  col = mix(col, uSky[9], smoothstep(0.1, 0.42, y));
  col = mix(col, uSky[8], smoothstep(0.36, 0.9, y));
  col += uSky[11] * t * t * (1.0 - smoothstep(0.0, 0.3, y)) * 0.75;
  float s = max(dot(d, SUNDIR), 0.0);
  return col + SUNCOL * (0.14 + 0.14 * (1.0 - NIGHT)) * (pow(s, 12.0) * 0.5 + pow(s, 90.0));
}
/** the colour of one lit window: mostly warm, some neutral, some cool */
vec3 windowLight(float k){ return k < 0.55 ? vec3(1.0, 0.5, 0.12) : k < 0.8 ? vec3(1.0, 0.76, 0.4) : vec3(0.42, 0.78, 1.0); }
// an imagined skyline for reflections: broad towers by azimuth with large soft
// lights, smooth everywhere so that glass and water never break into speckle
vec3 envCity(vec3 d, vec2 origin){
  vec3 col = skyGradient(d, origin);
  vec4 w = districtW(origin + d.xz * 60.0);
  float az = atan(d.z, d.x) * 3.8197;     // 24 towers round the compass
  float c = floor(az), f = smoothstep(0.3, 0.7, fract(az));
  float c0 = mod(c, 24.0), c1 = mod(c + 1.0, 24.0);
  float h0 = nightHash(vec2(c0, 3.0)), h1 = nightHash(vec2(c1, 3.0));
  float top = mix(0.06 + 0.5 * h0 * h0, 0.06 + 0.5 * h1 * h1, f);
  float tone = mix(nightHash(vec2(c0, 9.0)), nightHash(vec2(c1, 9.0)), f);
  vec3 body = mix(mix(vec3(0.12, 0.13, 0.17), vec3(0.006, 0.008, 0.022), NIGHT), hazeColor(w), 0.25 + 0.45 * tone);
  // a wide glow of lit floors part way up each, and the street's light along the foot
  float blob = 1.0 - smoothstep(0.1, 0.5, abs(fract(az) - 0.5));
  float level = top * (0.3 + 0.5 * nightHash(vec2(c0, 17.0)));
  float high = (d.y - level) / 0.07;
  body += windowLight(nightHash(vec2(c0, 5.0))) * blob * exp(-high * high) * 0.16 * NIGHT;
  body += streetColor(w) * 0.2 * exp(-abs(d.y) / 0.07) * NIGHT;
  col = mix(body, col, smoothstep(top - 0.035, top + 0.035, d.y));
  return mix(col, mix(${vec3('#6a6460')}, ${vec3('#2a1e22')}, NIGHT), smoothstep(0.0, -0.3, d.y));
}
${GLSL_REFLECT}
#endif
`;
