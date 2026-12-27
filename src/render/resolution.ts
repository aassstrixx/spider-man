// How sharply the game is drawn. It starts at the screen's own pixels, within a
// budget for the quality level, and then follows the frame time: a machine with
// room to spare is given more, one that cannot keep up a little less, and never
// less than the window's own size (except on low, which is for that).
import type { Quality } from '../core/Settings';

/** pixels a level starts with at most: about 1440p, and 4K on high */
const BUDGET: Record<Quality, number> = { low: 1.2e6, medium: 3.8e6, high: 8.3e6 };

export class Resolution {
  /** the factor the frame time has brought us to */
  private scale = 1;
  private ceiling = Infinity;
  private frames = 0;
  private time = 0;
  private smooth = 0;
  private now = 1;
  private least = 1;
  private most = 1;

  /** canvas pixels to a CSS pixel for a window of w by h */
  ratio(q: Quality, dpr: number, w: number, h: number): number {
    const native = Math.min(dpr, 2);
    if (q === 'low') return Math.min(dpr, 1) * 0.75;
    this.least = Math.min(native, 1);
    this.most = native;
    const start = Math.max(this.least, Math.min(native, Math.sqrt(BUDGET[q] / Math.max(1, w * h))));
    this.now = Math.min(this.most, Math.max(this.least, start * this.scale));
    return this.now;
  }

  /** call with the time of every frame of play; true when the size should be set anew */
  watch(dt: number): boolean {
    if (dt <= 0 || dt > 0.09) return false;   // a hitch or a paused tab says nothing
    this.frames++;
    this.time += dt;
    if (this.time < 2) return false;
    const mean = this.time / this.frames;
    this.frames = this.time = 0;
    if (mean > 1 / 45 && this.now > this.least + 0.01) {
      this.ceiling = this.scale;
      this.scale *= 0.85;
      this.smooth = 0;
      return true;
    }
    this.smooth = mean < 1 / 56 ? this.smooth + 1 : 0;
    if (this.smooth >= 3 && this.now < this.most - 0.01 && this.scale * 1.15 < this.ceiling) {
      this.scale *= 1.15;
      this.smooth = 0;
      return true;
    }
    return false;
  }
}
