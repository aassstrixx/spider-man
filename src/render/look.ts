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
  /** 9: the colours of a printed story: richer, cooler shade, warmer light, 0..1 */
  colour: number;
  /** 10: a clean edge of light on the figures, warm towards the sun and cool away from it, 0..1 */
  rim: number;
  /** 11: painted as an animated comic: saturated hours with their own skies, a hue for every
   * house, coloured key and rim light, distance in flat layers, 0..1 */
  paint: number;
  /** 12: the hero's contour carried over to the city, 0..1 */
  edge: number;
}

const effects = { bloom: true, volumetric: true, wet: true, grading: true };
export const STYLES: Record<Comic, Look> = {
  /** the drawn page the game began with */
  full: { photo: false, ink: 1, halftone: 1, cel: 1, offset: 1, colour: 0, rim: 0, paint: 0, edge: 1, ...effects },
  /**
   * The game's own look, comic and realism: real light and materials, figures lit
   * in soft steps, and over them the palette, light and haze of a painted comic
   * film (see docs/spiderverse-look.md). No lines, dots, plate offset or motion
   * blur: on a screen they read as dirt, pixels and broken buildings. The city does
   * carry the hero's coloured contour, soft, near and middle distance only.
   */
  light: { photo: true, ink: 0, halftone: 0, cel: 0.6, offset: 0, colour: 1, rim: 1, paint: 1, edge: 1, ...effects },
  /** realism alone */
  off: { photo: true, ink: 0, halftone: 0, cel: 0, offset: 0, colour: 0, rim: 0, paint: 0, edge: 0, ...effects },
};

export const look: Look = { ...STYLES.light };

/** hand the switches the shaders read to them, and let the sky follow */
export function publishLook() {
  skyData.set([look.photo ? 1 : 0, look.cel, look.wet ? 1 : 0, look.rim, look.paint], 19 * 3);
  sky.apply();
}

export function setStyle(style: Comic) {
  Object.assign(look, STYLES[style]);
  publishLook();
}

publishLook();
