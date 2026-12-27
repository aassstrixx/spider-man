// What each graphics level draws. One table, so that the cost of a level can be
// read at a glance; the post chain and the mirrors both take their sizes here.
import type { Quality } from '../core/Settings';

export interface RenderLevel {
  /** multisamples of the scene target */
  samples: number;
  /** bloom: how many times the picture is halved, and from what size (1 = half the screen) */
  bloomLevels: number;
  bloomStart: number;
  /** ambient occlusion: taps per pixel at half size, 0 to leave it out */
  aoSamples: number;
  /** light in the air: size of its target (of the screen), steps down each ray and lamps counted; null to leave it out */
  air: { scale: number; steps: number; lights: number } | null;
  /** planar mirror for wet streets and water: size of its target (of the screen) and how far it sees; null to leave it out */
  mirror: { scale: number; far: number } | null;
  /** panorama of the streets about, for glass: face size, panorama width, frames between faces; null to leave it out */
  probe: { face: number; width: number; every: number } | null;
  /** smear at speed */
  smear: boolean;
}

export const LEVELS: Record<Quality, RenderLevel> = {
  low: { samples: 0, bloomLevels: 3, bloomStart: 2, aoSamples: 0, air: null, mirror: null, probe: null, smear: false },
  medium: { samples: 2, bloomLevels: 4, bloomStart: 1, aoSamples: 8, air: { scale: 0.25, steps: 12, lights: 12 }, mirror: { scale: 0.35, far: 450 }, probe: { face: 96, width: 384, every: 4 }, smear: true },
  high: { samples: 4, bloomLevels: 5, bloomStart: 1, aoSamples: 12, air: { scale: 0.5, steps: 20, lights: 24 }, mirror: { scale: 0.5, far: 700 }, probe: { face: 192, width: 768, every: 2 }, smear: true },
};
