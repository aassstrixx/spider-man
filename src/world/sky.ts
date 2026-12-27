// Time of day and weather: what the player chose, how it runs on by itself, and
// the colours and lights that follow from it. The results are packed into one
// small array of uniforms (see `skyData`) that every shader of the city reads.
import { Color, ShaderLib, UniformsLib } from 'three';

export type TimeChoice = 'auto' | 'morning' | 'day' | 'sunset' | 'night';
export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'rain' | 'storm' | 'snow';
export type WeatherChoice = 'auto' | WeatherKind;

export const TIME_NAMES: [TimeChoice, string][] = [['auto', 'Идёт само'], ['morning', 'Утро'], ['day', 'День'], ['sunset', 'Закат'], ['night', 'Ночь']];
export const WEATHER_NAMES: [WeatherChoice, string][] = [['auto', 'Меняется сама'], ['clear', 'Ясно'], ['cloudy', 'Облачно'], ['fog', 'Туман'], ['rain', 'Дождь'], ['storm', 'Гроза'], ['snow', 'Снег']];

const KEY = 'broken-dimension.sky.v2';
const HOURS: Record<Exclude<TimeChoice, 'auto'>, number> = { morning: 7.6, day: 13, sunset: 18.5, night: 23 };
/** game hours that pass in a second when time runs by itself: a day in twelve minutes */
const PACE = 24 / 720;
/** where an automatic day begins: the sun going down */
const FIRST_HOUR = 18.2;

/** directions towards whatever lights the sky: morning, high day, evening, moon */
export const SUN_DIRS: [number, number, number][] = (
  [[0.74, 0.62, 0.26], [0.3, 0.86, 0.41], [-0.4, 0.34, 0.85], [-0.38, 0.55, -0.74]] as const
).map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; });

interface Look {
  top: string; mid: string; low: string; after: string; haze: string; horizon: string;
  /** how far haze and horizon give up the colour of the district for that of the hour */
  wash: number;
  sun: string; sunI: number; fill: string; fillI: number; hemiSky: string; hemiGround: string; hemiI: number;
  /** 1 when lamps and windows carry the picture, 0 in full daylight */
  night: number;
  dir: number; disc: string; cloud: string; cloudLit: string; grey: string; murk: string;
  /** the print grade: what shadows and lights are pushed towards, and saturation */
  shade: [number, number, number]; light: [number, number, number]; sat: number; bloom: number;
}

const night: Look = {
  top: '#05083a', mid: '#111e7c', low: '#3e1e9c', after: '#b0406e', haze: '#321a60', horizon: '#8c4484', wash: 0,
  sun: '#82a8ff', sunI: 1.35, fill: '#6c58c4', fillI: 0.46, hemiSky: '#5670d0', hemiGround: '#a85030', hemiI: 1.5,
  night: 1, dir: 3, disc: '#eef3ff', cloud: '#24127a', cloudLit: '#5a3a9a', grey: '#1a1c3a', murk: '#2c3054',
  shade: [0.98, 0.96, 1.18], light: [1.12, 1.0, 0.86], sat: 1.32, bloom: 0.78,
};
const dawn: Look = {
  top: '#101a5e', mid: '#2c3298', low: '#b0588e', after: '#ff8a70', haze: '#54407e', horizon: '#d87884', wash: 0.6,
  sun: '#ffaa90', sunI: 1.15, fill: '#6c64c8', fillI: 0.55, hemiSky: '#7a80d8', hemiGround: '#b06a60', hemiI: 1.45,
  night: 0.7, dir: 0, disc: '#ffd0b0', cloud: '#50388c', cloudLit: '#ff9a8a', grey: '#4a4664', murk: '#8a7a92',
  shade: [0.98, 0.96, 1.16], light: [1.13, 0.99, 0.9], sat: 1.25, bloom: 0.6,
};
const morning: Look = {
  top: '#2456b8', mid: '#5c94e0', low: '#f6c0a4', after: '#ffc486', haze: '#aab4da', horizon: '#ffd0ac', wash: 0.75,
  sun: '#ffd4a4', sunI: 2.5, fill: '#98a0e0', fillI: 0.95, hemiSky: '#bccaff', hemiGround: '#d8a084', hemiI: 2.2,
  night: 0.14, dir: 0, disc: '#fff0c8', cloud: '#d8a8b8', cloudLit: '#fff0dc', grey: '#98a0b4', murk: '#d6ccc8',
  shade: [0.94, 0.98, 1.14], light: [1.08, 1.0, 0.9], sat: 1.22, bloom: 0.34,
};
const day: Look = {
  top: '#0c4cc4', mid: '#2e8ae8', low: '#9cdcf8', after: '#d8f4ff', haze: '#94bce8', horizon: '#cce8fa', wash: 0.82,
  sun: '#fff0d8', sunI: 3.0, fill: '#a8b8e8', fillI: 1.3, hemiSky: '#cfe2ff', hemiGround: '#e0bc98', hemiI: 2.9,
  night: 0, dir: 1, disc: '#fffbe8', cloud: '#a8c4ea', cloudLit: '#ffffff', grey: '#a2acbc', murk: '#c6ced8',
  shade: [0.95, 0.98, 1.09], light: [1.05, 1.0, 0.94], sat: 1.2, bloom: 0.22,
};
const sunset: Look = {
  top: '#1e1668', mid: '#6626a0', low: '#ee4a6c', after: '#ffa030', haze: '#923a80', horizon: '#ff7c48', wash: 0.7,
  sun: '#ff9448', sunI: 2.5, fill: '#7458c8', fillI: 0.78, hemiSky: '#9c80e0', hemiGround: '#e07a48', hemiI: 1.75,
  night: 0.55, dir: 2, disc: '#ffd27a', cloud: '#7a2c86', cloudLit: '#ff9a50', grey: '#5c4866', murk: '#a47c8c',
  shade: [0.95, 0.92, 1.2], light: [1.15, 0.99, 0.82], sat: 1.3, bloom: 0.58,
};
const dusk: Look = {
  top: '#0a0e4e', mid: '#1c228c', low: '#63289e', after: '#d44a6a', haze: '#402470', horizon: '#aa4672', wash: 0.45,
  sun: '#8ca0ff', sunI: 1.15, fill: '#6c54c4', fillI: 0.52, hemiSky: '#6472d4', hemiGround: '#b05438', hemiI: 1.48,
  night: 0.9, dir: 3, disc: '#eef0ff', cloud: '#2e1680', cloudLit: '#b04a8a', grey: '#28264a', murk: '#40385e',
  shade: [0.97, 0.95, 1.19], light: [1.13, 1.0, 0.85], sat: 1.32, bloom: 0.74,
};

const TIMELINE: [number, Look][] = [
  [0, night], [4.6, night], [5.7, dawn], [7.4, morning], [9.8, day], [16.4, day], [18.4, sunset], [19.7, dusk], [21, night], [24, night],
];

// The same hours as a camera would see them: a plain sky, one hue of haze, warm
// sun and cool shade, and the orange-grey glow of a city after dark.
const clearNight: Look = {
  top: '#04060d', mid: '#070b16', low: '#10151f', after: '#1c1718', haze: '#181b25', horizon: '#2e2a30', wash: 1,
  sun: '#a9bcdc', sunI: 1.05, fill: '#666e94', fillI: 0.36, hemiSky: '#55668e', hemiGround: '#7e6048', hemiI: 1.9,
  night: 1, dir: 3, disc: '#eef2ff', cloud: '#1a1d2a', cloudLit: '#3c363c', grey: '#20232c', murk: '#2e2e36',
  shade: [1, 1, 1], light: [1, 1, 1], sat: 1, bloom: 0.62,
};
const clearDawn: Look = {
  top: '#25395c', mid: '#4d678e', low: '#c49c90', after: '#f09a6c', haze: '#8d8690', horizon: '#d4a794', wash: 1,
  sun: '#ffc39a', sunI: 2.0, fill: '#8090b4', fillI: 0.26, hemiSky: '#8c9cc4', hemiGround: '#80675c', hemiI: 1.6,
  night: 0.65, dir: 0, disc: '#ffd8b8', cloud: '#5c5870', cloudLit: '#f2b4a0', grey: '#5c6070', murk: '#8c8a92',
  shade: [1, 1, 1], light: [1, 1, 1], sat: 1, bloom: 0.45,
};
const clearMorning: Look = {
  top: '#3566a6', mid: '#6b97c8', low: '#d6cdc0', after: '#ffd0a0', haze: '#b4bbc6', horizon: '#e2d2c0', wash: 1,
  sun: '#ffddb4', sunI: 3.4, fill: '#a8bcdc', fillI: 0.3, hemiSky: '#bccee8', hemiGround: '#9a8470', hemiI: 2.3,
  night: 0.12, dir: 0, disc: '#fff0d0', cloud: '#b8bcc8', cloudLit: '#fff2e2', grey: '#98a2ae', murk: '#c2c4c6',
  shade: [1, 1, 1], light: [1, 1, 1], sat: 1, bloom: 0.26,
};
const clearDay: Look = {
  top: '#2a62ab', mid: '#558ccc', low: '#a2c3e4', after: '#cadcec', haze: '#a4b9d0', horizon: '#c6d6e4', wash: 1,
  sun: '#fff1de', sunI: 4.2, fill: '#bccce8', fillI: 0.32, hemiSky: '#d0daea', hemiGround: '#b0a08e', hemiI: 3.0,
  night: 0, dir: 1, disc: '#fff8ea', cloud: '#b6c1d2', cloudLit: '#ffffff', grey: '#9ca6b2', murk: '#bcc2c8',
  shade: [1, 1, 1], light: [1, 1, 1], sat: 1, bloom: 0.18,
};
const clearSunset: Look = {
  top: '#2c4270', mid: '#5e6c98', low: '#d89a7c', after: '#f68c48', haze: '#a48a88', horizon: '#eaa474', wash: 1,
  sun: '#ffa862', sunI: 3.6, fill: '#8494c4', fillI: 0.3, hemiSky: '#a0acd0', hemiGround: '#96745e', hemiI: 2.0,
  night: 0.45, dir: 2, disc: '#ffd494', cloud: '#6e6480', cloudLit: '#ffb47c', grey: '#5e5a6a', murk: '#9c8a88',
  shade: [1, 1, 1], light: [1, 1, 1], sat: 1, bloom: 0.36,
};
const clearDusk: Look = {
  top: '#131f3e', mid: '#243457', low: '#57506a', after: '#b26a52', haze: '#3e3e52', horizon: '#7e605e', wash: 1,
  sun: '#98a8d0', sunI: 1.0, fill: '#6872a0', fillI: 0.36, hemiSky: '#6272a2', hemiGround: '#765a46', hemiI: 1.8,
  night: 0.9, dir: 3, disc: '#eef0ff', cloud: '#262c44', cloudLit: '#8c5c60', grey: '#2a2c3a', murk: '#40404e',
  shade: [1, 1, 1], light: [1, 1, 1], sat: 1, bloom: 0.55,
};
const PHOTO_TIMELINE: [number, Look][] = [
  [0, clearNight], [4.6, clearNight], [5.7, clearDawn], [7.4, clearMorning], [9.8, clearDay], [16.4, clearDay], [18.4, clearSunset], [19.7, clearDusk], [21, clearNight], [24, clearNight],
];

// The hours of the animated style ('toon'): each has one hue that leads, dark
// shapes near at hand and distance that goes paler in layers. Night is
// ultramarine with cyan windows; day washes to warm white behind teal shade;
// the sun sets pink over a dark foreground; the blue hour keeps its lamps orange.
const toonNight: Look = {
  top: '#020316', mid: '#060d40', low: '#14308c', after: '#2c2476', haze: '#12308a', horizon: '#1e48a8', wash: 1,
  sun: '#4a78ff', sunI: 0.8, fill: '#2a3cac', fillI: 0.4, hemiSky: '#2c46b8', hemiGround: '#181450', hemiI: 1.15,
  night: 1, dir: 3, disc: '#e4ecff', cloud: '#081250', cloudLit: '#101f68', grey: '#101a46', murk: '#1f2e6c',
  shade: [0.86, 0.9, 1.24], light: [1.0, 0.98, 1.06], sat: 1.22, bloom: 0.82,
};
const toonDawn: Look = {
  top: '#2a2a72', mid: '#6a5aa8', low: '#f09aa8', after: '#ffb496', haze: '#b084b0', horizon: '#ffc0b0', wash: 1,
  sun: '#ffaa9a', sunI: 1.7, fill: '#4a4c96', fillI: 0.6, hemiSky: '#8486c8', hemiGround: '#3c2c4c', hemiI: 1.5,
  night: 0.6, dir: 0, disc: '#ffe0cc', cloud: '#8a6aa8', cloudLit: '#ffc4bc', grey: '#5a5480', murk: '#b094b0',
  shade: [0.86, 0.94, 1.18], light: [1.1, 0.97, 0.96], sat: 1.22, bloom: 0.55,
};
const toonDay: Look = {
  top: '#3a7cc4', mid: '#86b8dc', low: '#f8e6cc', after: '#fff2d8', haze: '#f0dfce', horizon: '#fff0d8', wash: 1,
  sun: '#ffd694', sunI: 3.3, fill: '#2c7c9c', fillI: 0.95, hemiSky: '#74b4c8', hemiGround: '#5c3a4c', hemiI: 1.75,
  night: 0, dir: 1, disc: '#fff8e4', cloud: '#b8c8dc', cloudLit: '#fff8ea', grey: '#9aa4b4', murk: '#d8d0c8',
  shade: [0.8, 1.0, 1.14], light: [1.12, 1.0, 0.87], sat: 1.34, bloom: 0.34,
};
const toonSunset: Look = {
  top: '#9a4c94', mid: '#d8689e', low: '#f494ae', after: '#ffb8a8', haze: '#e488b0', horizon: '#fab4be', wash: 1,
  sun: '#ff86a0', sunI: 1.1, fill: '#173a62', fillI: 0.55, hemiSky: '#32507c', hemiGround: '#081c2a', hemiI: 1.05,
  night: 0.35, dir: 2, disc: '#ffdcc8', cloud: '#c86498', cloudLit: '#ffc0c4', grey: '#86547e', murk: '#cc7ea6',
  shade: [0.7, 0.92, 1.12], light: [1.08, 0.95, 1.01], sat: 1.22, bloom: 0.45,
};
const toonBlue: Look = {
  top: '#080e48', mid: '#19227a', low: '#4a3280', after: '#e0845c', haze: '#1e2368', horizon: '#6e4668', wash: 1,
  sun: '#6c80ff', sunI: 0.85, fill: '#343c9c', fillI: 0.5, hemiSky: '#4050bc', hemiGround: '#301c44', hemiI: 1.35,
  night: 0.95, dir: 3, disc: '#eef0ff', cloud: '#181c62', cloudLit: '#7a487e', grey: '#1c2050', murk: '#343470',
  shade: [0.88, 0.9, 1.22], light: [1.14, 0.98, 0.86], sat: 1.26, bloom: 0.78,
};
const TOON_TIMELINE: [number, Look][] = [
  [0, toonNight], [4.6, toonNight], [5.7, toonDawn], [7.4, toonDawn], [9.8, toonDay], [16.4, toonDay], [18.4, toonSunset], [19.7, toonBlue], [21, toonNight], [24, toonNight],
];

/** what the weather adds: each 0..1 */
interface Air { overcast: number; fog: number; fall: number; snow: number; storm: number }
const AIRS: Record<WeatherKind, Air> = {
  clear: { overcast: 0, fog: 0, fall: 0, snow: 0, storm: 0 },
  cloudy: { overcast: 0.72, fog: 0.04, fall: 0, snow: 0, storm: 0 },
  fog: { overcast: 0.45, fog: 1, fall: 0, snow: 0, storm: 0 },
  rain: { overcast: 0.82, fog: 0.16, fall: 1, snow: 0, storm: 0 },
  storm: { overcast: 1, fog: 0.22, fall: 1, snow: 0, storm: 1 },
  snow: { overcast: 0.68, fog: 0.26, fall: 0, snow: 1, storm: 0 },
};
/** how likely each is to come up next when the weather runs by itself */
const ODDS: [WeatherKind, number][] = [['clear', 0.36], ['cloudy', 0.2], ['rain', 0.18], ['fog', 0.09], ['storm', 0.09], ['snow', 0.08]];

interface Saved { time: TimeChoice; weather: WeatherChoice }
function saved(): Saved {
  const s: Saved = { time: 'auto', weather: 'auto' };
  try { Object.assign(s, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* storage may be unavailable */ }
  return s;
}

/** the size of the uniform array; the meaning of each slot is in `GLSL_SKY` */
const SLOTS = 24;
export const skyData = new Float32Array(SLOTS * 3);
export const skyUniform = { value: skyData };

export const GLSL_SKY = `
#ifndef SKY_STATE
#define SKY_STATE
uniform vec3 uSky[${SLOTS}];
#define SUNDIR uSky[12]
#define SUNCOL uSky[13]
#define NIGHT uSky[14].x
#define OVERCAST uSky[14].y
#define FOGGY uSky[14].z
#define SNOW uSky[15].x
#define FALL uSky[15].y
/* the switches of the look, see render/look.ts */
#define PHOTO uSky[19].x
#define CEL uSky[19].y
#define WETLOOK uSky[19].z
#define RIMLIGHT uSky[20].x
#define DOTSK uSky[20].y
#define HATCHK uSky[20].z
#define KEYS uSky[21].x
#define DOTSFINE uSky[21].y
#define CYANWIN uSky[21].z
#define PAINTED uSky[22].x
#define DUSK uSky[22].y
/* how much of the city is still up: offices and homes against their evening
   share, and 1 in the small hours when the crowns of towers are put out */
#define OFFICES uSky[23].x
#define HOMES uSky[23].y
#define SMALLHOURS uSky[23].z
#endif
`;
// every built-in material gets the array, so that the fog of all of them can read it
(UniformsLib.fog as Record<string, unknown>).uSky = skyUniform;
for (const lib of Object.values(ShaderLib)) (lib.uniforms as Record<string, unknown>).uSky = skyUniform;

/** the colours each district has at night: brooklyn, midtown, the screens, docks */
export const DISTRICT_AIR = [
  { haze: '#321a52', horizon: '#8c4054' }, { haze: '#0e3286', horizon: '#4a44c4' },
  { haze: '#44186c', horizon: '#a03684' }, { haze: '#06424e', horizon: '#1c8274' },
];

// Who is still up, hour by hour: offices empty through the evening, homes fill
// towards nine and go dark after midnight (see docs/nyc-night-lighting.md).
type Curve = [number, number][];
const OFFICES_BY_HOUR: Curve = [[0, 0.62], [2, 0.42], [4.5, 0.36], [6, 0.55], [8, 1.2], [17, 1.55], [20, 1.25], [22, 1], [24, 0.62]];
const HOMES_BY_HOUR: Curve = [[0, 0.6], [2, 0.27], [4.5, 0.2], [6, 0.65], [8, 0.7], [17, 0.85], [20, 1.35], [22, 1.15], [24, 0.6]];
function curve(c: Curve, h: number): number {
  let i = 0;
  while (i < c.length - 2 && c[i + 1][0] <= h) i++;
  const [a, x] = c[i], [b, y] = c[i + 1];
  return x + (y - x) * Math.min(1, Math.max(0, (h - a) / (b - a)));
}

const settings = saved();
let lookAt: [Look, Look, number] = [night, night, 0];
const firstWeather: WeatherKind = settings.weather === 'auto' ? 'clear' : settings.weather;

export const sky = {
  time: settings.time,
  choice: settings.weather,
  /** 0..24 */
  hour: settings.time === 'auto' ? FIRST_HOUR : HOURS[settings.time],
  /** the weather under way (when automatic it changes now and then) */
  weather: firstWeather,
  /** seconds till the automatic weather turns again */
  turn: 90,
  /** the mix of weather as it is this moment, easing towards `weather` */
  air: { ...AIRS[firstWeather] } as Air,
  /** how wet the surfaces are: fills fast in rain and dries slowly */
  wet: AIRS[firstWeather].fall ? 1 : settings.weather === 'auto' ? 0.3 : 0,
  /** what the lights of the scene and the print grade should be now */
  light: {
    dir: [...SUN_DIRS[3]] as [number, number, number], from: 3, to: 3, mix: 0,
    sun: new Color(), sunI: 1, fill: new Color(), fillI: 0.5, hemiSky: new Color(), hemiGround: new Color(), hemiI: 1.5,
    shade: [1, 1, 1] as [number, number, number], lights: [1, 1, 1] as [number, number, number], sat: 1.3, bloom: 0.7, night: 1,
  },

  setTime(t: TimeChoice) {
    this.time = t;
    if (t !== 'auto') this.hour = HOURS[t];
    this.save();
    this.apply();
  },
  setWeather(w: WeatherChoice) {
    this.choice = w;
    if (w !== 'auto') {
      this.weather = w;
      Object.assign(this.air, AIRS[w]);
      this.wet = AIRS[w].fall ? 1 : 0;
    } else this.turn = 45;
    this.save();
    this.apply();
  },
  save() {
    try { localStorage.setItem(KEY, JSON.stringify({ time: this.time, weather: this.choice })); } catch { /* storage may be unavailable */ }
  },

  /** let time and weather run on */
  advance(dt: number) {
    if (this.time === 'auto') this.hour = (this.hour + dt * PACE) % 24;
    if (this.choice === 'auto' && (this.turn -= dt) <= 0) {
      this.turn = 70 + Math.random() * 90;
      let t = Math.random();
      let next: WeatherKind = 'clear';
      for (const [kind, p] of ODDS) { if (t < p) { next = kind; break; } t -= p; }
      this.weather = next;
    }
    const to = AIRS[this.weather], step = dt * 0.14;
    for (const k of Object.keys(to) as (keyof Air)[]) this.air[k] += Math.max(-step, Math.min(step, to[k] - this.air[k]));
    this.wet = Math.max(0, Math.min(1, this.wet + (this.air.fall > 0.5 ? dt * 0.08 : -dt * 0.012)));
    this.apply();
  },

  /** work out every colour for the hour and the weather and hand them to the shaders */
  apply() {
    const h = this.hour;
    // (the photographic styles have skies of their own, see render/look.ts)
    const toon = skyData[21 * 3] > 0;
    const hours = skyData[19 * 3] > 0.5 ? PHOTO_TIMELINE : toon ? TOON_TIMELINE : TIMELINE;
    let i = 0;
    while (i < hours.length - 2 && hours[i + 1][0] <= h) i++;
    const [h0, a] = hours[i], [h1, b] = hours[i + 1];
    const raw = Math.min(1, Math.max(0, (h - h0) / Math.max(0.001, h1 - h0)));
    const t = raw * raw * (3 - 2 * raw);
    lookAt = [a, b, t];
    const { overcast, fog, fall, snow } = this.air;
    const grey = colour('grey'), murk = colour('murk');
    const put = (slot: number, c: Color) => skyData.set([c.r, c.g, c.b], slot * 3);
    const veil = (c: Color, over: number, mist: number) => c.lerp(grey, overcast * over).lerp(murk, fog * mist);
    const wash = num('wash');
    const night_ = num('night');
    DISTRICT_AIR.forEach((m, k) => {
      put(k, veil(new Color(m.haze).lerp(colour('haze'), wash), 0.55, 0.85));
      put(4 + k, veil(new Color(m.horizon).lerp(colour('horizon'), wash), 0.7, 0.9));
    });
    // how cyan the lit windows are: the dead of night yes, the blue hour and dusk keep them warm
    const night21 = Math.max(0, Math.min(1, this.hour > 12 ? (this.hour - 19.7) / 1.3 : (5.7 - this.hour) / 1.1));
    skyData[21 * 3 + 2] = toon ? night21 : 0;
    // how much it is the pink end of the day
    skyData[22 * 3 + 1] = toon ? Math.max(0, 1 - Math.abs(this.hour - 18.4) / 1.2) : 0;
    // and a wet night turns the streets' air magenta under a pale cyan distance
    const wetNight = toon ? fall * night_ : 0;
    if (wetNight > 0) DISTRICT_AIR.forEach((_, k) => {
      for (const [slot, c, much] of [[k, '#74175c', 0.75], [4 + k, '#62c4e4', 0.7]] as const) {
        const now = new Color().fromArray(skyData, slot * 3).lerp(new Color(c), much * wetNight);
        put(slot, now);
      }
    });
    put(8, veil(colour('top'), 0.75, 0.55));
    put(9, veil(colour('mid'), 0.78, 0.75));
    put(10, veil(colour('low'), 0.8, 0.9));
    put(11, colour('after').multiplyScalar((1 - overcast * 0.85) * (1 - fog)));

    const light = this.light;
    const da = SUN_DIRS[a.dir], db = SUN_DIRS[b.dir];
    light.from = a.dir;
    light.to = b.dir;
    light.mix = a.dir === b.dir ? 0 : t;
    const d = [0, 1, 2].map((k) => da[k] + (db[k] - da[k]) * light.mix);
    const len = Math.hypot(d[0], d[1], d[2]);
    light.dir = [d[0] / len, d[1] / len, d[2] / len];
    skyData.set(light.dir, 12 * 3);
    put(13, colour('disc').multiplyScalar((1 - overcast * 0.9) * (1 - fog * 0.9)));
    skyData.set([night_, overcast, fog], 14 * 3);
    skyData.set([snow, fall, this.wet], 15 * 3);
    put(16, veil(colour('cloud'), 0.6, 0.8));
    put(17, veil(colour('cloudLit'), 0.75, 0.8));
    put(18, veil(colour('grey'), 0, 0.8));
    skyData.set([curve(OFFICES_BY_HOUR, h), curve(HOMES_BY_HOUR, h), h >= 2 && h < 5.5 ? 1 : 0], 23 * 3);

    light.night = night_;
    light.sun.copy(colour('sun')).lerp(grey, overcast * 0.35);
    light.sunI = num('sunI') * (1 - 0.66 * overcast) * (1 - 0.5 * fog);
    light.fill.copy(colour('fill')).lerp(grey, overcast * 0.3);
    light.fillI = num('fillI') * (1 + 0.35 * overcast);
    light.hemiSky.copy(colour('hemiSky')).lerp(murk, fog * 0.5);
    light.hemiGround.copy(colour('hemiGround'));
    light.hemiI = num('hemiI') * (1 + 0.22 * overcast + 0.1 * snow);
    for (let k = 0; k < 3; k++) {
      light.shade[k] = a.shade[k] + (b.shade[k] - a.shade[k]) * t;
      light.lights[k] = a.light[k] + (b.light[k] - a.light[k]) * t;
    }
    light.sat = num('sat') * (1 - 0.16 * overcast - 0.12 * fog);
    light.bloom = num('bloom') * (1 + 0.3 * fog * night_);
    // two lamps against each other in the rain: cyan from one side, red from the other
    if (wetNight > 0) {
      light.sun.lerp(new Color('#3ac8ff'), 0.85 * wetNight);
      light.sunI += 0.5 * wetNight;
      light.fill.lerp(new Color('#ff1a50'), 0.9 * wetNight);
      light.fillI += 0.6 * wetNight;
      light.hemiSky.lerp(new Color('#6c34a0'), 0.7 * wetNight);
      light.hemiGround.lerp(new Color('#8a1240'), 0.8 * wetNight);
    }
  },
};

type ColourKey = 'top' | 'mid' | 'low' | 'after' | 'haze' | 'horizon' | 'sun' | 'fill' | 'hemiSky' | 'hemiGround' | 'disc' | 'cloud' | 'cloudLit' | 'grey' | 'murk';
/** a colour of the look between the two keyframes we are passing */
function colour(key: ColourKey): Color {
  const [a, b, t] = lookAt;
  return new Color(a[key]).lerp(new Color(b[key]), t);
}
function num(key: 'wash' | 'night' | 'sunI' | 'fillI' | 'hemiI' | 'sat' | 'bloom'): number {
  const [a, b, t] = lookAt;
  return a[key] + (b[key] - a[key]) * t;
}

sky.apply();
