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
  /** 11: Ben-Day dots on the surfaces, in the shade and along the edge of the light, 0..1 */
  dots: number;
  /** 12: pen strokes on the surfaces turned away from the sun, 0..1 */
  hatch: number;
  /** 13: colour plates out of register with distance, in place of a lens's blur, 0..1 */
  plates: number;
  /** 14: coloured key and rim light: warm sun, violet shade, a second colour round things, 0..1 */
  keys: number;
  /** 15: the far city and sky painted with a loose brush, 0..1 */
  brush: number;
  /** 16: lamps and screens glow in dots, 0..1 */
  glowDots: number;
  /** 17: fine pen lines on near creases, 0..1 */
  lines: number;
  /** 18: the city itself painted: flat planes with brush dabs, windows merging into shapes,
   * accent strokes on some roofs, streaked reflections, a brushed sky, 0..1 */
  paint: number;
}

const effects = { bloom: true, volumetric: true, wet: true, grading: true };
const unprinted = { dots: 0, hatch: 0, plates: 0, keys: 0, brush: 0, glowDots: 0, lines: 0, paint: 0 };

export const STYLES: Record<Comic, Look> = {
  /** the drawn page the game began with */
  full: { photo: false, ink: 1, halftone: 1, cel: 1, offset: 1, colour: 0, rim: 0, ...effects, ...unprinted },
  /**
   * The game's own look, comic and realism: real light and surfaces, figures lit
   * in soft steps with a clean edge of light, and printed colour. No lines, dots
   * or plate offset: on a screen they read as dirt and pixels.
   */
  light: { photo: true, ink: 0, halftone: 0, cel: 0.6, offset: 0, colour: 1, rim: 1, ...effects, ...unprinted },
  /** realism alone */
  off: { photo: true, ink: 0, halftone: 0, cel: 0, offset: 0, colour: 0, rim: 0, ...effects, ...unprinted },
  /**
   * The animated film: painted skies and saturated hours, light in flat steps,
   * printed dots and strokes, plates out of register for distance, coloured
   * key and rim. No outlines and no motion blur. See docs/spiderverse-look.md.
   */
  toon: { photo: false, ink: 0, halftone: 0, cel: 1, offset: 0, colour: 0, rim: 0, ...effects,
    dots: 1, hatch: 1, plates: 1, keys: 1, brush: 1, glowDots: 1, lines: 0, paint: 1 },
};

export const look: Look = { ...STYLES.light };

/** dots and strokes are sized against a 720p picture; 0 while something else than the picture is drawn */
export function printScale(scale: number) {
  skyData[21 * 3 + 1] = scale;
}

/** hand the switches the shaders read to them, and let the sky follow */
export function publishLook() {
  skyData.set([look.photo ? 1 : 0, look.cel, look.wet ? 1 : 0, look.rim, look.dots, look.hatch, look.keys], 19 * 3);
  skyData[22 * 3] = look.paint;
  sky.apply();
}

export function setStyle(style: Comic) {
  Object.assign(look, STYLES[style]);
  publishLook();
}

publishLook();
