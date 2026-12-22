// Locomotion cycles shared by the animation baker and the runtime, so that feet
// never slide: a cycle played at (ground speed / gaitSpeed) keeps the planted
// foot still on the floor.

export interface Gait {
  /** length of one full cycle (two steps), seconds */
  cycle: number;
  /** part of the cycle each foot spends on the ground */
  duty: number;
  /** how far ahead of the hips the foot lands, and how far behind it leaves (metres) */
  front: number;
  back: number;
}

export const GAITS = {
  walk: { cycle: 0.9, duty: 0.62, front: 0.32, back: -0.36 },
  run: { cycle: 0.6, duty: 0.24, front: 0.32, back: -0.46 },
  sprint: { cycle: 0.5, duty: 0.15, front: 0.3, back: -0.5 },
} satisfies Record<string, Gait>;

/** ground speed at which the clip's planted foot stands still (m/s) */
export const gaitSpeed = (g: Gait) => (g.front - g.back) / (g.duty * g.cycle);
