// How sharply the game is drawn. It starts at the screen's own pixels, within a
// budget for the quality level, and then follows the frame time: a machine with
// room to spare is given more, one that cannot keep up less, but never under the
// window's own size: below it the hero breaks into squares in flight, which is
// when frames are slowest (on low it is fixed, a little under).
import type { Quality } from '../core/Settings';

/** pixels a level starts with at most: about 1440p, and 4K on high */
const BUDGET: Record<Quality, number> = { low: 1.2e6, medium: 3.8e6, high: 8.3e6 };
/** of the window's own size: the least that is drawn when frames are slow */
const FLOOR = 1;

export class Resolution {
  /** the factor the frame time has brought us to */
  private scale = 1;
  private ceiling = Infinity;
  private frames = 0;
  private time = 0;
  private smooth = 0;
  private long = 0;
  private now = 1;
  private least = 1;
  private most = 1;

  /** canvas pixels to a CSS pixel for a window of w by h */
  ratio(q: Quality, dpr: number, w: number, h: number): number {
    const native = Math.min(dpr, 2);
    if (q === 'low') return Math.min(dpr, 1) * 0.75;
    const window_ = Math.min(native, 1);
    this.least = window_ * FLOOR;
    this.most = native;
    const start = Math.max(window_, Math.min(native, Math.sqrt(BUDGET[q] / Math.max(1, w * h))));
    this.now = Math.min(this.most, Math.max(this.least, start * this.scale));
    return this.now;
  }

  /** call with the time of every frame of play; true when the size should be set anew */
  watch(dt: number): boolean {
    if (dt <= 0) return false;
    // one very long frame is a hitch or a tab come back and says nothing; a run of them does
    this.long = dt > 0.09 ? this.long + 1 : 0;
    if (this.long > 0 && this.long < 4) return false;
    this.frames++;
    this.time += dt;
    if (this.time < 2) return false;
    const mean = this.time / this.frames;
    this.frames = this.time = 0;
    if (mean > 1 / 45 && this.now > this.least + 0.01) {
      this.ceiling = this.scale;
      // (a bigger step when far behind)
      this.scale *= mean > 1 / 30 ? 0.75 : 0.85;
      this.smooth = 0;
      return true;
    }
    this.smooth = mean < 1 / 56 ? this.smooth + 1 : 0;
    // (after a long spell without trouble, the size that once was too much is tried again)
    if (this.smooth >= 3 && this.now < this.most - 0.01 && (this.scale * 1.15 < this.ceiling || this.smooth >= 12)) {
      this.scale *= 1.15;
      this.smooth = 0;
      return true;
    }
    return false;
  }
}
