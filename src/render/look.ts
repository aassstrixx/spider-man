// What the picture is made of: every removable element has its own switch, and
// the style setting picks a set of them. The shaders read the three they need
// from the spare slot of the sky's uniforms, so a change shows on the next frame
// without compiling anything again.
import type { Comic } from '../core/Settings';
import { sky, skyData } from '../world/sky';

export interface Look {
  /** physically based light and surfaces, a natural sky and a filmic tone curve */
  photo: boolean;
  /** 1: ink outlines, round the world and the hero, 0..1 */
  ink: number;
  /** 2: printed dots and hatching in the shade, 0..1 */
  halftone: number;
  /** 3: light in flat steps, 0..1 */
  cel: number;
  /** 4: colour plates out of register, 0..1 */
  offset: number;
  /** 5: a glow round things that shine */
  bloom: boolean;
  /** 6: light hanging in the air: lamps and screens in haze, shafts of sun */
  volumetric: boolean;
  /** 7: wet streets that mirror the city */
  wet: boolean;
  /** 8: the colour grade of the hour and the weather */
  grading: boolean;
}

const effects = { bloom: true, volumetric: true, wet: true, grading: true };

export const STYLES: Record<Comic, Look> = {
  /** the drawn page the game began with */
  full: { photo: false, ink: 1, halftone: 1, cel: 1, offset: 1, ...effects },
  /** comic and realism: real light and surfaces with a fine pen line, faint dots in the shade, soft steps and a hair of offset */
  light: { photo: true, ink: 0.75, halftone: 0.7, cel: 0.3, offset: 0.45, ...effects },
  /** realism alone */
  off: { photo: true, ink: 0, halftone: 0, cel: 0, offset: 0, ...effects },
};

export const look: Look = { ...STYLES.off };

/** hand the switches the shaders read to them, and let the sky follow */
export function publishLook() {
  skyData.set([look.photo ? 1 : 0, look.cel, look.wet ? 1 : 0], 19 * 3);
  sky.apply();
}

export function setStyle(style: Comic) {
  Object.assign(look, STYLES[style]);
  publishLook();
}

publishLook();
