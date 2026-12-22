// The night palette: late dusk has just gone, a high moon is the key light, and
// the city is lit the way real cities are, by windows, street lamps, shopfronts,
// floodlit crowns and screens. Colour comes from those sources, not from tinted
// walls. Districts differ only subtly, in the warmth of their haze and lamps.
import { Color } from 'three';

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
  brooklyn: { haze: '#1f2342', horizon: '#4c3a48', street: '#ffaa55', accent: '#ffd9a8' },
  midtown: { haze: '#1c2a4c', horizon: '#46425e', street: '#ffd2a0', accent: '#dcebff' },
  neon: { haze: '#2a2648', horizon: '#5c4058', street: '#ffd0a8', accent: '#ffb8c8' },
  docks: { haze: '#1b2838', horizon: '#48403a', street: '#ffa040', accent: '#cfe8d8' },
};

export const SKY = { top: '#03061a', mid: '#0a1438', low: '#1d2450', after: '#6c3a50', moon: '#eef3ff' };

const unit = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
/** direction towards the moon: well up in the north-west, so roofs and one face of each tower catch it */
export const MOON_DIR = unit(-0.38, 0.55, -0.74);
/** where the last of the dusk still lingers */
export const DUSK_DIR = unit(-1, 0, -0.3);

export const LIGHT = {
  key: '#a9c0ff', keyIntensity: 1.15, keyDir: MOON_DIR,
  fill: '#5c66a8', fillIntensity: 0.45, fillDir: [0.55, 0.4, 0.73] as const,
  hemiSky: '#6474b4', hemiGround: '#6a4c3a', hemiIntensity: 1.5,
};

export interface Walls { brick: string[]; stone: string[]; deco: string[]; glass: string[]; office: string[]; trim: string[] }
/** the materials themselves, in the colours they have by daylight */
const brooklyn: Walls = {
  brick: ['#8e4434', '#a45a3c', '#73353a', '#b07a50', '#5e3438', '#8a5444'], stone: ['#c8b294', '#a89080', '#d8c8a8', '#948478'],
  deco: ['#b09870', '#8a6a5c', '#c4b090', '#6c6470'], glass: ['#4a6470', '#56586a', '#706058'], office: ['#a89484', '#807a84', '#b8a488'],
  trim: ['#e4d8c0', '#c8b49a', '#4a3a38', '#3a444c'],
};
const midtown: Walls = {
  brick: ['#76665e', '#5c6272', '#8a6258', '#a08468'], stone: ['#c6c8c0', '#a8b0b8', '#d4c8ac', '#b4aab4'],
  deco: ['#bca880', '#7c8698', '#8a9a94', '#c4c0c4'], glass: ['#3c6478', '#3a5484', '#386c68', '#4a6496', '#4e5270', '#7a6c58'], office: ['#a4b0b4', '#8c94a8', '#c0b49c'],
  trim: ['#dce4e0', '#d8c8a4', '#4a5862', '#38445c'],
};
export const WALLS = {
  brooklyn,
  midtown,
  neon: {
    brick: ['#6c5058', '#585468', '#8a5450', '#4c4c5c'], stone: ['#b8aab0', '#9898a8', '#ccb4a8'],
    deco: ['#8c7c94', '#a07874', '#6c7890'], glass: ['#40486c', '#5a4868', '#38586c', '#6c4858', '#3c6470'], office: ['#98909c', '#a89098', '#8490a0'],
    trim: ['#d8ccd0', '#c4d0d4', '#3c344c', '#a89c98'],
  },
  docks: {
    brick: ['#80482e', '#94643a', '#4c5c50', '#60443c'], stone: ['#b0a080', '#8c9484', '#bcaa8c'],
    deco: ['#947450', '#5c7468', '#706058'], glass: ['#3c5c5a', '#46586a', '#6a5c44'], office: ['#8c9080', '#a49070', '#748080'],
    trim: ['#d4c4a4', '#bcc4ac', '#2e3834', '#4a3428'],
  },
  /** banks: pale stone, bronze and dark glass */
  finance: {
    brick: ['#6c6460', '#7a6a58'], stone: ['#d8d4c4', '#bcb8ac', '#c8bca0', '#a4a8ac'],
    deco: ['#c0ac7c', '#8c8478', '#a8b0b4'], glass: ['#2e4c5c', '#34406c', '#54503c', '#3a5a5a'], office: ['#b0ac9c', '#989ca4', '#c4bca8'],
    trim: ['#e8e0c8', '#c0a870', '#3a3c40', '#54483a'],
  },
  /** the residential north: warm brick and limestone */
  uptown: {
    brick: ['#94503c', '#a86c4c', '#805048', '#b48c64'], stone: ['#d4c4a4', '#bca48c', '#c8b8a8'],
    deco: ['#bc9c6c', '#98786c', '#a8a498'], glass: ['#4c6474', '#5c5c74'], office: ['#bca48c', '#9c9094', '#c8b490'],
    trim: ['#ece0c4', '#d4bc94', '#4c3830', '#3c4448'],
  },
} satisfies Record<string, Walls>;

const NAMES = ['brooklyn', 'midtown', 'neon', 'docks'] as const;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** blend weights [brooklyn, midtown, entertainment, docks] at a point; mirrors the GLSL below */
export function districtWeights(x: number, z: number): [number, number, number, number] {
  const west = 1 - smooth(-100, 100, x);
  const docks = west * smooth(200, 280, z) * smooth(-540, -460, x);
  const neon = (1 - west) * smooth(180, 260, x) * (1 - smooth(540, 620, x)) * smooth(-260, -170, z) * (1 - smooth(170, 260, z));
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

const mood = (key: keyof Mood) => `(${NAMES.map((d, i) => `${vec3(MOOD[d][key])} * w.${'xyzw'[i]}`).join(' + ')})`;
const glsl = (v: number[]) => `vec3(${v.map((n) => n.toFixed(4)).join(', ')})`;

export const GLSL_MOON = glsl(MOON_DIR);

/** district blend, sky gradient and the lit city that glass and water mirror */
export const GLSL_PALETTE = `
#ifndef NIGHT_PALETTE
#define NIGHT_PALETTE
vec4 districtW(vec2 p){
  float west = 1.0 - smoothstep(-100.0, 100.0, p.x);
  float docks = west * smoothstep(200.0, 280.0, p.y) * smoothstep(-540.0, -460.0, p.x);
  float neon = (1.0 - west) * smoothstep(180.0, 260.0, p.x) * (1.0 - smoothstep(540.0, 620.0, p.x))
    * smoothstep(-260.0, -170.0, p.y) * (1.0 - smoothstep(170.0, 260.0, p.y));
  return vec4(west - docks, 1.0 - west - neon, neon, docks);
}
vec3 hazeColor(vec4 w){ return ${mood('haze')}; }
vec3 horizonColor(vec4 w){ return ${mood('horizon')}; }
vec3 streetColor(vec4 w){ return ${mood('street')}; }
vec3 accentColor(vec4 w){ return ${mood('accent')}; }
float nightHash(vec2 p){ p = fract(p * vec2(127.34, 311.7)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
/** how much a direction looks towards the last of the dusk, 0..1 */
float duskward(vec3 d){ return smoothstep(-0.2, 1.0, dot(normalize(d.xz + 1e-4), normalize(${glsl(DUSK_DIR)}.xz))); }
vec3 skyGradient(vec3 d, vec2 origin){
  vec4 w = districtW(origin + d.xz * 420.0);
  float y = max(d.y, 0.0), t = duskward(d);
  vec3 col = mix(horizonColor(w), ${vec3(SKY.low)}, smoothstep(0.0, 0.16, y));
  col = mix(col, ${vec3(SKY.mid)}, smoothstep(0.1, 0.42, y));
  col = mix(col, ${vec3(SKY.top)}, smoothstep(0.36, 0.9, y));
  col += ${vec3(SKY.after)} * t * t * (1.0 - smoothstep(0.0, 0.3, y)) * 0.75;
  float s = max(dot(d, ${GLSL_MOON}), 0.0);
  return col + vec3(0.09, 0.12, 0.22) * (pow(s, 12.0) * 0.5 + pow(s, 90.0));
}
/** the colour of one lit window: mostly warm, some neutral, some cool */
vec3 windowLight(float k){ return k < 0.55 ? vec3(1.0, 0.6, 0.27) : k < 0.8 ? vec3(1.0, 0.82, 0.58) : vec3(0.74, 0.86, 1.0); }
// a cheap imagined skyline for reflections: blocks by azimuth with lit windows
vec3 envCity(vec3 d, vec2 origin){
  vec3 col = skyGradient(d, origin);
  float az = atan(d.z, d.x) * 13.0;
  float c = floor(az), r = nightHash(vec2(c, 3.0));
  float top = 0.05 + 0.46 * r * r;
  if (d.y < top) {
    vec4 w = districtW(origin + d.xz * 60.0);
    vec3 body = mix(vec3(0.006, 0.008, 0.02), hazeColor(w), 0.2 + 0.5 * nightHash(vec2(c, 9.0)));
    vec2 cell = vec2(floor(fract(az) * 7.0) + c * 7.0, floor(d.y * 80.0));
    float on = step(0.74, nightHash(cell)) * step(abs(fract(d.y * 80.0) - 0.5), 0.3) * step(abs(fract(fract(az) * 7.0) - 0.5), 0.34);
    body += windowLight(nightHash(cell + 5.0)) * on * 0.5;
    col = mix(body, col, smoothstep(top - 0.015, top, d.y));
  }
  return mix(col, ${vec3('#2a1e22')}, smoothstep(0.0, -0.3, d.y));
}
#endif
`;
