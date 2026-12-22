// The sunset palette. Every colour the city uses is chosen here, so that sky, haze,
// facades, windows, streets and water stay one scheme: a low apricot sun, long
// cobalt-violet shade, and a district identity on top of both. Brooklyn is ember
// and terracotta, Midtown gold over teal glass, the neon quarter rose and orchid,
// the docks amber against bottle green.
import { Color } from 'three';
import type { District } from './layout';

/** colours per district, sRGB */
interface Mood {
  /** mid-distance haze */
  haze: string;
  /** glow along the horizon */
  horizon: string;
  /** light thrown up from the street */
  street: string;
  /** rim and reflection accent */
  accent: string;
}
export const MOOD: Record<Exclude<District, 'park'>, Mood> = {
  brooklyn: { haze: '#b4546e', horizon: '#ff9448', street: '#ff8a3c', accent: '#ffc266' },
  midtown: { haze: '#6070b4', horizon: '#ffc466', street: '#ffc070', accent: '#62e8dc' },
  neon: { haze: '#9a4c9c', horizon: '#ff6c86', street: '#ff4a92', accent: '#6ad0ff' },
  docks: { haze: '#8a6a78', horizon: '#ffae3a', street: '#ffa228', accent: '#54d8a4' },
};

export const SKY = { top: '#16225c', mid: '#3c4aa0', low: '#a866ac', lowSun: '#ff8862', away: '#b4689e', sun: '#ffefbc', halo: '#ff8a34' };

/** direction towards the sun: low over the north-west, raking the streets and the river */
export const SUN_DIR = ((): [number, number, number] => {
  const x = -0.42, y = 0.37, z = -0.83, l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
})();

export const LIGHT = {
  key: '#ffa654', keyIntensity: 2.5, keyDir: SUN_DIR,
  fill: '#6a7cff', fillIntensity: 0.6, fillDir: [0.55, 0.45, 0.7] as const,
  hemiSky: '#b0a0f4', hemiIntensity: 1.45,
};

export interface Walls { brick: string[]; stone: string[]; deco: string[]; glass: string[]; office: string[]; trim: string[] }
export const WALLS: Record<District, Walls> = {
  brooklyn: {
    brick: ['#c4472f', '#dd6a34', '#a92f45', '#e08e34', '#8e2d55', '#b8543a'], stone: ['#efbd88', '#d98f6c', '#f5d4a2', '#c47a70'],
    deco: ['#d0904e', '#a35a5e', '#e8b26a', '#7c4a78'], glass: ['#2a7590', '#7e3a7c', '#b86a46'], office: ['#cf967a', '#946f90', '#dcb07a'],
    trim: ['#ffe3b8', '#f7c48a', '#5a2a3e', '#2f4a5c'],
  },
  midtown: {
    brick: ['#2b7490', '#3b5ab0', '#a8495e', '#d27a45'], stone: ['#d2e4da', '#98c8d0', '#edd4a4', '#bba6dc'],
    deco: ['#dba862', '#4d76c0', '#28948c', '#cdc4ea'], glass: ['#0f84a0', '#1b55c4', '#0c9e8c', '#3a70e8', '#5a46bc', '#c68c48'], office: ['#a4c8cc', '#8da0d8', '#e0ccaa'],
    trim: ['#e8f7ee', '#fadfae', '#175a70', '#28408a'],
  },
  neon: {
    brick: ['#622a96', '#942a8c', '#b82c68', '#343492'], stone: ['#bd8ad0', '#8a80da', '#ea9ab4'],
    deco: ['#7e46bc', '#c04480', '#365cc4'], glass: ['#3a28a4', '#9222a8', '#0f60a6', '#c82e70', '#128cae'], office: ['#8064bc', '#b0589e', '#4868ba'],
    trim: ['#ffd0ee', '#a8f4ff', '#3a1a60', '#ff8ac8'],
  },
  docks: {
    brick: ['#a44c24', '#c4742a', '#246c60', '#70383a'], stone: ['#d2ac70', '#86ac90', '#e2bc88'],
    deco: ['#b4722a', '#35806a', '#805a48'], glass: ['#17736a', '#345a80', '#956a28'], office: ['#859e80', '#c29660', '#56807e'],
    trim: ['#ffdca0', '#d0ecc0', '#1f3c38', '#5a2e1e'],
  },
  park: {
    brick: ['#b8543a'], stone: ['#e8cfa0'], deco: ['#d0904e'], glass: ['#2a7590'], office: ['#a4c8cc'], trim: ['#ffe3b8'],
  },
};

const NAMES = ['brooklyn', 'midtown', 'neon', 'docks'] as const;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** blend weights [brooklyn, midtown, neon, docks] at a point; mirrors the GLSL below */
export function districtWeights(x: number, z: number): [number, number, number, number] {
  const west = 1 - smooth(-100, 100, x);
  const docks = west * smooth(200, 280, z) * smooth(-540, -460, x);
  const neon = (1 - west) * smooth(180, 260, x) * (1 - smooth(500, 580, x)) * smooth(-220, -120, z) * (1 - smooth(120, 220, z));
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

export const GLSL_SUN = `vec3(${SUN_DIR.map((v) => v.toFixed(4)).join(', ')})`;

/** district blend, sky gradient and the painted city that glass and water mirror */
export const GLSL_PALETTE = `
#ifndef SUNSET_PALETTE
#define SUNSET_PALETTE
vec4 districtW(vec2 p){
  float west = 1.0 - smoothstep(-100.0, 100.0, p.x);
  float docks = west * smoothstep(200.0, 280.0, p.y) * smoothstep(-540.0, -460.0, p.x);
  float neon = (1.0 - west) * smoothstep(180.0, 260.0, p.x) * (1.0 - smoothstep(500.0, 580.0, p.x))
    * smoothstep(-220.0, -120.0, p.y) * (1.0 - smoothstep(120.0, 220.0, p.y));
  return vec4(west - docks, 1.0 - west - neon, neon, docks);
}
vec3 hazeColor(vec4 w){ return ${mood('haze')}; }
vec3 horizonColor(vec4 w){ return ${mood('horizon')}; }
vec3 streetColor(vec4 w){ return ${mood('street')}; }
vec3 accentColor(vec4 w){ return ${mood('accent')}; }
float nightHash(vec2 p){ p = fract(p * vec2(127.34, 311.7)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
/** how much of the horizon lies towards the sun, 0..1 */
float sunward(vec3 d){ return smoothstep(-0.35, 0.95, dot(normalize(d.xz + 1e-4), normalize(${GLSL_SUN}.xz))); }
vec3 skyGradient(vec3 d, vec2 origin){
  vec4 w = districtW(origin + d.xz * 420.0);
  float y = max(d.y, 0.0), t = sunward(d);
  vec3 col = mix(mix(${vec3(SKY.away)}, horizonColor(w), 0.35), horizonColor(w), t);
  col = mix(col, mix(${vec3(SKY.low)}, ${vec3(SKY.lowSun)}, t), smoothstep(0.0, 0.17, y));
  col = mix(col, ${vec3(SKY.mid)}, smoothstep(0.08 + 0.08 * t, 0.46, y));
  col = mix(col, ${vec3(SKY.top)}, smoothstep(0.34, 0.92, y));
  float s = max(dot(d, ${GLSL_SUN}), 0.0);
  return col + ${vec3(SKY.halo)} * (pow(s, 7.0) * 0.32 + pow(s, 70.0) * 0.55);
}
// a cheap imagined skyline for reflections: blocks by azimuth with a few lit windows
vec3 envCity(vec3 d, vec2 origin){
  vec3 col = skyGradient(d, origin);
  float az = atan(d.z, d.x) * 13.0;
  float c = floor(az), r = nightHash(vec2(c, 3.0));
  float top = 0.04 + 0.42 * r * r;
  if (d.y < top) {
    vec4 w = districtW(origin + d.xz * 60.0);
    vec3 body = mix(${vec3('#2a1c58')}, hazeColor(w), 0.3 + 0.35 * nightHash(vec2(c, 9.0)));
    // towers facing the sun are washed in gold
    body = mix(body, ${vec3('#ff9a58')}, (1.0 - sunward(d)) * 0.55 * step(0.45, nightHash(vec2(c, 5.0))));
    vec2 cell = vec2(floor(fract(az) * 7.0) + c * 7.0, floor(d.y * 80.0));
    body = mix(body, mix(streetColor(w), accentColor(w), step(0.6, nightHash(cell + 5.0))), step(0.84, nightHash(cell)) * 0.45);
    col = mix(body, col, smoothstep(top - 0.015, top, d.y));
  }
  return mix(col, ${vec3('#4a2c50')}, smoothstep(0.0, -0.3, d.y));
}
#endif
`;
