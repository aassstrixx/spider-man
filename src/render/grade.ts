// The colour grade and the state of the air for the hour and the weather. The
// tints and saturation of each time of day live with its other colours in
// sky.ts; what only the print pass needs is worked out here.
import { Color } from 'three';
import { sky } from '../world/sky';
import { look } from './look';

export interface Grade {
  exposure: number;
  /** strength of the S curve, and how far the darkest tones are raised */
  contrast: number;
  lift: number;
  shade: [number, number, number];
  /** light left in the darkest places, linear */
  deep: [number, number, number];
  light: [number, number, number];
  sat: number;
  bloom: number;
  /** how bright a lit thing must be before it glows */
  threshold: number;
  sunDir: [number, number, number];
  sun: Color;
  sunAir: number;
  lampAir: number;
}

const out: Grade = {
  exposure: 1, contrast: 0.2, lift: 0, shade: [1, 1, 1], deep: [0, 0, 0], light: [1, 1, 1], sat: 1.2, bloom: 0.7, threshold: 0.8,
  sunDir: [0, 1, 0], sun: new Color(), sunAir: 0, lampAir: 0,
};
const bell = (x: number, mid: number, half: number) => Math.max(0, 1 - Math.abs(x - mid) / half);

export function grade(): Grade {
  const l = sky.light, { overcast, fog, fall, snow, storm } = sky.air;
  const night = l.night, day = 1 - Math.min(1, night * 1.6);
  // the low sun of morning and evening lights the haze best
  const low = Math.max(bell(sky.hour, 7.4, 2.2), bell(sky.hour, 18.4, 2));
  out.exposure = 1 + 0.16 * day - 0.05 * storm + 0.05 * low;
  out.contrast = 0.12 + 0.14 * night - 0.1 * fog - 0.05 * overcast;
  out.lift = 0.028 * day + 0.02 * fog + 0.008 * overcast + 0.006 * snow;
  for (let k = 0; k < 3; k++) {
    // rain cools the picture, snow takes the warmth out of the lights
    const cool = [0.97, 1.0, 1.05][k];
    out.shade[k] = l.shade[k] * (1 + (cool - 1) * fall);
    out.light[k] = l.lights[k] * (1 + (cool - 1) * (fall * 0.6 + snow));
  }
  // (the weather already thins the colour of the look; take only part of that)
  out.sat = (1.3 + l.sat) * 0.5 * (1 - 0.06 * storm);
  out.deep[0] = 0.006 * night + 0.002 * day;
  out.deep[1] = 0.005 * night + 0.003 * day;
  out.deep[2] = 0.018 * night + 0.007 * day;
  out.bloom = l.bloom * (1 + 0.45 * fall * night);
  out.threshold = 1.15 - 0.55 * night - 0.08 * fall * night;
  out.sunDir = l.dir;
  out.sun.copy(l.sun).multiplyScalar(l.sunI);
  out.sunAir = (0.00022 + 0.0009 * low + 0.00012 * night + 0.0016 * fog + 0.0005 * fall + 0.0003 * snow) * (1 - 0.82 * overcast);
  out.lampAir = night * (0.02 + 0.06 * fall + 0.1 * fog + 0.04 * snow);
  if (look.paint) {
    // the painted picture: each hour pushed further towards its own two colours
    out.exposure = 1.0 + 0.1 * day - 0.05 * storm;
    out.contrast += 0.1 - 0.05 * fog;
    out.lift *= 0.4;                     // dark things stay dark: they frame the pale distance
    out.sat += 0.04 * (1 - fog * 0.5);
    // (real materials take light a little darker than the flat ones of the drawn page)
    out.exposure *= 1.04;
  }
  if (look.photo && !look.paint) {
    // one camera for every hour: exposure, then the filmic curve does the rest
    out.exposure = (1.13 + 0.03 * night + 0.1 * overcast * day - 0.14 * low * (1 - overcast)) * (1 - 0.06 * storm);
    out.contrast = 0.04 - 0.03 * fog;
    out.lift = 0.012 * fog;
    for (let k = 0; k < 3; k++) {
      // a restrained split: cool shade and warm light under a low sun, neutral at noon
      out.shade[k] = 1 + ([0.96, 1.0, 1.06][k] - 1) * (low + 0.4 * night + 0.5 * fall);
      out.light[k] = 1 + ([1.05, 1.0, 0.93][k] - 1) * (low + 0.3 * night) - 0.02 * fall * (k === 0 ? 1 : 0);
    }
    out.deep.fill(0.0015 * night);
    out.sat = (1.06 - 0.1 * overcast - 0.08 * fog - 0.04 * snow) * (1 - 0.05 * storm);
    out.bloom *= 0.8;
    out.lampAir *= 0.75;
    out.sunAir *= 0.4;
    // the colours of a printed story, over the camera's
    const c = look.colour;
    out.sat += 0.17 * c;
    out.contrast += 0.11 * c;
    for (let k = 0; k < 3; k++) {
      out.shade[k] *= 1 + ([0.92, 0.98, 1.14][k] - 1) * c;
      out.light[k] *= 1 + ([1.06, 1.0, 0.93][k] - 1) * c;
    }
  }
  if (!look.grading) {
    out.exposure = look.photo ? 1.1 : 1;
    out.contrast = out.lift = 0;
    out.shade.fill(1);
    out.light.fill(1);
    out.deep.fill(0);
    out.sat = 1;
  }
  return out;
}
