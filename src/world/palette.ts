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
  // violet and rose among the screens, deep blue and sodium orange by the water
  brooklyn: { haze: '#321a52', horizon: '#8c4054', street: '#ff9430', accent: '#ffc070' },
  midtown: { haze: '#0e3286', horizon: '#4a44c4', street: '#ffcc80', accent: '#c8d8ff' },
  neon: { haze: '#44186c', horizon: '#a03684', street: '#ff9c90', accent: '#ff66cc' },
  docks: { haze: '#0a2450', horizon: '#3a4a88', street: '#ff861c', accent: '#ffd090' },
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
/**
 * The materials themselves, in the colours they have by daylight: New York's red
 * and brown brick, brownstone, buff and limestone, grey stone, painted iron in
 * pale tones, and glass that is a dull blue-grey or bronze until the sky is in
 * it. No green and no bright paint: the variety is in which of these, and how pale.
 */
const brooklyn: Walls = {
  brick: ['#94422e', '#a85636', '#7c3430', '#b4763e', '#603630', '#8c523c', '#a0422e', '#bc925e', '#704436', '#804a36', '#ac6444', '#c8ac80'],
  stone: ['#cab492', '#a89078', '#dac6a0', '#948a80', '#bc9074', '#aaa69c', '#d4b47e', '#98989c'],
  deco: ['#ac9878', '#86705f', '#bcac90', '#726c6c', '#9c6c52', '#8c847a'], glass: ['#4c5c6e', '#565a68', '#6a625c', '#465466', '#4c5872'],
  office: ['#a29284', '#848086', '#b0a28a', '#9e705e', '#8e8a80'],
  trim: ['#80796c', '#706556', '#3d302e', '#34363c', '#4a3c34', '#5a2a28'],
};
const midtown: Walls = {
  brick: ['#846450', '#686870', '#945a44', '#b08a60', '#984434', '#bc9464', '#7c7268', '#80442e'],
  stone: ['#c4c2ba', '#a8acb0', '#dac49c', '#b0a8a8', '#c89c74', '#e2d2b0', '#a8a69e'],
  deco: ['#c2a874', '#848a94', '#98948c', '#c2beb8', '#b06c42', '#8c8680', '#cca462', '#8a5a52'],
  glass: ['#3e648c', '#425a86', '#505a66', '#506e9a', '#525668', '#7e6a50', '#426a96', '#3c64a0', '#38486a', '#8a6c46', '#605660'],
  office: ['#a8acb0', '#9094a0', '#bcb09a', '#a88a78', '#989894', '#cabeaa'],
  trim: ['#7b7d7b', '#79705c', '#40444c', '#343a48', '#5a4434', '#3a3c42'],
};
export const WALLS = {
  brooklyn,
  midtown,
  neon: {
    brick: ['#6c5456', '#605a66', '#865650', '#545460', '#94503e', '#a88660', '#5c6068'], stone: ['#b4aaac', '#9c9ca4', '#c4b2a6', '#ccb892', '#a4a6a4'],
    deco: ['#8c8088', '#9a7a72', '#747a88', '#a67a52', '#868a8c', '#98646a'], glass: ['#444a66', '#564c62', '#44586a', '#645058', '#48606e', '#3c5884', '#4c6676', '#7c6048'],
    office: ['#98929a', '#a29294', '#888e9c', '#ac9478', '#888a84'],
    trim: ['#797274', '#6e7175', '#312e38', '#5e5755', '#5a2a34'],
  },
  docks: {
    brick: ['#7e4a34', '#8e6440', '#5c5854', '#604640', '#8e4032', '#a6824c', '#56606a'], stone: ['#aca084', '#928e86', '#b6a890', '#a2765a'],
    deco: ['#90785a', '#74706a', '#706058', '#825040'], glass: ['#48586a', '#4a586a', '#665a4a'], office: ['#8e8c84', '#9e8e72', '#7a7c82', '#946654', '#6e7a88'],
    trim: ['#776e5c', '#6a685f', '#2c2c2e', '#3d2b21', '#5a2c22'],
  },
  /** banks: pale stone, bronze and dark glass */
  finance: {
    brick: ['#6c6460', '#7a6a58', '#8a4e40'], stone: ['#d4d0c2', '#b8b6aa', '#c6baa0', '#a4a6aa', '#ded6c6', '#b29c82'],
    deco: ['#baa880', '#8c847a', '#a8acb0', '#be9660', '#88888a'], glass: ['#384c60', '#3a4462', '#565042', '#465460', '#3c5a7c', '#745a36', '#4a525c'],
    office: ['#acaa9c', '#989ca2', '#c0baa6', '#a48e78', '#9ca0a4'],
    trim: ['#827d70', '#6c5e3f', '#303134', '#453b30', '#3a3c3c'],
  },
  /** the residential north: warm brick and limestone */
  uptown: {
    brick: ['#98482e', '#aa663e', '#86483c', '#bc925a', '#a23c2a', '#c89e64', '#7e382e', '#80706a', '#6c6468', '#be7656'],
    stone: ['#d0c2a6', '#b8a490', '#c4b8aa', '#cbae98', '#b4b2a6', '#d8c49a'],
    deco: ['#b49a72', '#927a6e', '#a4a096', '#a87458', '#88888a'], glass: ['#4e5e72', '#5a5a6e', '#48647c'], office: ['#b6a08a', '#989296', '#c0ae8e', '#a87e68', '#9a9a90'],
    trim: ['#847d6e', '#776953', '#3e2e27', '#34363a', '#4c4238', '#642e2a'],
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
vec3 accentColor(vec4 w){ return mix(mix(${mood('accent')}, ${vec3('#ffe2c0')}, PHOTO * 0.6 * (1.0 - PAINTED)), vec3(0.16, 0.34, 1.0), PAINTED * FALL * 0.6); }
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
vec3 windowLight(float k){ return k < 0.55 ? vec3(1.0, 0.5, 0.12) : k < 0.8 ? vec3(1.0, 0.76, 0.4) : vec3(0.72, 0.82, 1.0); }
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
