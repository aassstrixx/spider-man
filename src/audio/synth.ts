// Offline sound design: every effect is rendered into a buffer in code, sample by
// sample, so that transients, grain and resonances are exactly as intended.
import { rng } from '../core/math';

export type Chan = Float32Array;

export class Synth {
  private r = rng(1234);
  constructor(readonly rate: number) {}

  rand(a = 0, b = 1) { return a + this.r() * (b - a); }
  buf(seconds: number): Chan { return new Float32Array(Math.ceil(seconds * this.rate)); }
  noise(seconds: number): Chan {
    const b = this.buf(seconds);
    for (let i = 0; i < b.length; i++) b[i] = this.r() * 2 - 1;
    return b;
  }

  /** resonant filter whose frequency may move; `freq` is called with the time in seconds */
  filter(x: Chan, type: 'lp' | 'hp' | 'bp', freq: number | ((t: number) => number), q = 0.707): Chan {
    const out = new Float32Array(x.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
    for (let i = 0; i < x.length; i++) {
      if (i % 64 === 0 && (i === 0 || typeof freq === 'function')) {
        const f = Math.min(this.rate * 0.45, Math.max(20, typeof freq === 'function' ? freq(i / this.rate) : freq));
        const w = (2 * Math.PI * f) / this.rate, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
        if (type === 'lp') { b0 = b2 = (1 - c) / 2 / a0; b1 = (1 - c) / a0; }
        else if (type === 'hp') { b0 = b2 = (1 + c) / 2 / a0; b1 = -(1 + c) / a0; }
        else { b0 = al / a0; b1 = 0; b2 = -al / a0; }
        a1 = (-2 * c) / a0;
        a2 = (1 - al) / a0;
      }
      const y = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = y;
      out[i] = y;
    }
    return out;
  }

  /** multiply by an envelope given as a function of time */
  shape(x: Chan, env: (t: number) => number): Chan {
    for (let i = 0; i < x.length; i++) x[i] *= env(i / this.rate);
    return x;
  }

  /** a sine (or soft square) whose pitch may glide */
  tone(seconds: number, freq: (t: number) => number, env: (t: number) => number, drive = 0): Chan {
    const b = this.buf(seconds);
    let phase = 0;
    for (let i = 0; i < b.length; i++) {
      const t = i / this.rate;
      phase += (2 * Math.PI * freq(t)) / this.rate;
      let v = Math.sin(phase);
      if (drive) v = Math.tanh(v * (1 + drive * 4)) / Math.tanh(1 + drive * 4);
      b[i] = v * env(t);
    }
    return b;
  }

  /** struck object: a handful of decaying partials [hz, decay seconds, level] */
  modes(seconds: number, partials: [number, number, number][], attack = 0.001): Chan {
    const b = this.buf(seconds);
    for (const [f, decay, level] of partials) {
      const w = (2 * Math.PI * f) / this.rate, phase = this.r() * 6.28;
      for (let i = 0; i < b.length; i++) {
        const t = i / this.rate;
        b[i] += Math.sin(w * i + phase) * level * Math.exp(-t / decay) * Math.min(1, t / attack);
      }
    }
    return b;
  }

  /** a shower of tiny resonant ticks: fibres, gravel, sparks */
  grains(seconds: number, count: number, when: () => number, lo: number, hi: number, decay: number, level: () => number): Chan {
    const b = this.buf(seconds);
    for (let k = 0; k < count; k++) {
      const start = Math.floor(when() * this.rate), f = this.rand(lo, hi), a = level(), d = decay * this.rand(0.5, 1.6);
      const n = Math.floor(d * 5 * this.rate), w = (2 * Math.PI * f) / this.rate;
      for (let i = 0; i < n && start + i < b.length; i++) b[start + i] += Math.sin(w * i) * Math.exp(-i / (d * this.rate)) * a * Math.min(1, i / 12);
    }
    return b;
  }

  mix(seconds: number, ...parts: [Chan, number, number?][]): Chan {
    const out = this.buf(seconds);
    for (const [p, level, at = 0] of parts) {
      const o = Math.floor(at * this.rate);
      for (let i = 0; i < p.length && o + i < out.length; i++) out[o + i] += p[i] * level;
    }
    return out;
  }

  /** scale to a given peak and soften both ends */
  finish(x: Chan, peak = 0.9): Chan {
    let m = 1e-6;
    for (const v of x) m = Math.max(m, Math.abs(v));
    const k = peak / m, fade = Math.min(x.length >> 1, Math.floor(0.004 * this.rate));
    for (let i = 0; i < x.length; i++) x[i] *= k;
    for (let i = 0; i < fade; i++) x[x.length - 1 - i] *= i / fade;
    for (let i = 0; i < 24 && i < x.length; i++) x[i] *= i / 24;
    return x;
  }

  /** fold the tail over the head so the buffer loops without a seam */
  seamless(x: Chan, overlap: number): Chan {
    const n = Math.floor(overlap * this.rate), out = x.slice(0, x.length - n);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      out[i] = x[i] * Math.sin((k * Math.PI) / 2) + x[x.length - n + i] * Math.cos((k * Math.PI) / 2);
    }
    return out;
  }
}

/** attack then exponential fall */
export const hit = (attack: number, decay: number) => (t: number) => Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / decay);
/** a smooth swell that peaks at `peak` seconds and is gone at `end` */
export const swell = (peak: number, end: number) => (t: number) => (t < peak ? Math.sin((t / peak) * Math.PI / 2) ** 2 : t < end ? Math.cos(((t - peak) / (end - peak)) * Math.PI / 2) ** 2 : 0);

/** the whole library; each entry is a set of takes so repeats never sound identical */
export function renderLibrary(s: Synth) {
  const takes = (n: number, make: (i: number) => Chan) => Array.from({ length: n }, (_, i) => make(i));
  const k = () => s.rand(0.9, 1.1);

  // the line leaving the wrist: a snap, silk ripping out through the air, fibres peeling
  const shot = takes(4, () => {
    const p = k();
    return s.finish(s.mix(0.3,
      [s.shape(s.filter(s.noise(0.02), 'hp', 3500), hit(0.0006, 0.004)), 1.1],
      [s.shape(s.filter(s.noise(0.24), 'bp', (t) => p * (1300 + 6400 * Math.min(1, t / 0.085)), 2.4), swell(0.035, 0.22)), 1.5, 0.004],
      [s.grains(0.2, 90, () => s.rand() ** 0.6 * 0.12, 2600 * p, 9000 * p, 0.0012, () => s.rand(0.1, 0.5)), 0.55, 0.006],
      [s.tone(0.1, (t) => p * (260 - 1600 * t), hit(0.002, 0.026)), 0.5],
    ));
  });

  // it bites: a wet slap of fibres, a sticky crackle, then the silk snapping taut
  const stick = takes(4, () => {
    const p = k();
    const stretch = s.tone(0.34, (t) => p * (88 + 30 * Math.min(1, t / 0.09)), (t) => hit(0.004, 0.09)(t) * (1 + 0.35 * Math.sin(t * 260)), 0.35);
    return s.finish(s.mix(0.6,
      [s.shape(s.filter(s.noise(0.12), 'lp', (t) => 5200 - 34000 * t, 0.9), hit(0.001, 0.022)), 0.95],
      [s.tone(0.16, (t) => p * (165 * Math.exp(-t * 11) + 52), hit(0.001, 0.045), 0.25), 0.85],
      [s.grains(0.3, 130, () => s.rand() ** 2.2 * 0.17, 1500, 6800, 0.0016, () => s.rand(0.1, 0.8)), 0.7, 0.006],
      [stretch, 0.45, 0.045],
      // the line ringing as the weight comes on
      [s.modes(0.45, [[p * 392, 0.09, 0.5], [p * 587, 0.06, 0.3], [p * 1180, 0.03, 0.2]], 0.004), 0.3, 0.06],
      [s.grains(0.35, 16, () => s.rand() * 0.24, 700, 1400, 0.004, () => s.rand(0.2, 0.7)), 0.3, 0.07],
    ));
  });

  // let go: the slack line flicks and the air opens up
  const release = takes(3, () => {
    const p = k();
    return s.finish(s.mix(0.7,
      [s.modes(0.3, [[p * 210, 0.055, 1], [p * 318, 0.04, 0.5]], 0.002), 0.35],
      [s.shape(s.filter(s.noise(0.7), 'bp', (t) => p * (420 + 2100 * swell(0.22, 0.65)(t)), 1.1), swell(0.2, 0.68)), 1.6],
      [s.shape(s.filter(s.noise(0.4), 'lp', 320), swell(0.12, 0.38)), 1.2],
    ), 0.8);
  });

  // a pass through the bottom of the arc: the whole body tearing through the air
  const pass = takes(4, () => {
    const p = k();
    return s.finish(s.mix(1.0,
      [s.shape(s.filter(s.noise(1.0), 'bp', (t) => p * (260 + 1500 * swell(0.4, 0.95)(t)), 1.3), swell(0.42, 0.98)), 1.5],
      [s.shape(s.filter(s.noise(1.0), 'lp', (t) => 120 + 460 * swell(0.45, 0.95)(t)), swell(0.46, 0.98)), 1.4],
      [s.shape(s.filter(s.noise(1.0), 'bp', (t) => p * (2400 + 1500 * swell(0.38, 0.8)(t)), 5), swell(0.38, 0.82)), 0.35],
    ), 0.85);
  });

  // one crack of loose cloth
  const flap = takes(6, () => {
    const p = s.rand(0.7, 1.4);
    return s.finish(s.mix(0.12,
      [s.shape(s.filter(s.noise(0.07), 'bp', p * 760, 0.9), hit(0.003, 0.012)), 1],
      [s.shape(s.filter(s.noise(0.05), 'hp', p * 2600), hit(0.001, 0.006)), 0.3, 0.004],
      [s.tone(0.06, () => p * 140, hit(0.002, 0.01)), 0.3],
    ));
  });

  // the line complaining under load: stick and slip
  const creak = takes(5, () => {
    const p = s.rand(0.8, 1.25);
    let at = 0;
    return s.finish(s.mix(0.4,
      [s.grains(0.4, 14, () => (at = Math.min(0.3, at + s.rand(0.008, 0.032))), 420 * p, 520 * p, 0.0065, () => s.rand(0.4, 1)), 1],
      [s.shape(s.filter(s.noise(0.34), 'bp', p * 1750, 16), swell(0.1, 0.32)), 0.8],
    ));
  });

  const whip = takes(3, () => s.finish(s.mix(0.75,
    [s.shape(s.filter(s.noise(0.75), 'bp', (t) => 500 + 5200 * Math.min(1, t / 0.34), 1.8), swell(0.3, 0.7)), 1.6],
    [s.tone(0.6, (t) => 130 + 620 * Math.min(1, t / 0.3), swell(0.2, 0.55), 0.3), 0.22],
    // the reel ticking faster and faster
    [(() => { let at = 0, gap = 0.04; return s.grains(0.5, 24, () => (at += (gap *= 0.9)), 1900, 2500, 0.0022, () => s.rand(0.3, 0.8)); })(), 0.5],
  ), 0.85));

  const sling = takes(2, () => s.finish(s.mix(1.2,
    [s.tone(0.4, (t) => 62 + 90 * Math.exp(-t * 9), hit(0.002, 0.11), 0.4), 1.1],
    [s.tone(0.35, (t) => 150 + 900 * t, swell(0.04, 0.3), 0.6), 0.25],
    [s.shape(s.filter(s.noise(1.2), 'bp', (t) => 300 + 3600 * swell(0.25, 1.0)(t), 1.2), swell(0.18, 1.15)), 1.6, 0.02],
    [s.shape(s.filter(s.noise(0.06), 'hp', 3000), hit(0.001, 0.01)), 0.7],
  )));

  const flick = takes(3, () => s.finish(s.mix(0.62,
    [s.shape(s.filter(s.noise(0.3), 'bp', (t) => 380 + 5200 * t, 1.7), swell(0.15, 0.29)), 1.4],
    [s.shape(s.filter(s.noise(0.34), 'bp', (t) => 1900 - 4300 * t, 1.7), swell(0.13, 0.33)), 1.2, 0.26],
  ), 0.6));

  const jump = takes(3, () => s.finish(s.mix(0.3,
    [s.shape(s.filter(s.noise(0.06), 'lp', 1100), hit(0.002, 0.012)), 1],
    [s.shape(s.filter(s.noise(0.28), 'bp', (t) => 500 + 2600 * t, 1), swell(0.07, 0.26)), 0.8, 0.01],
  ), 0.6));

  const step = takes(6, () => {
    const p = s.rand(0.8, 1.2);
    return s.finish(s.mix(0.14,
      [s.shape(s.filter(s.noise(0.08), 'lp', 900 * p), hit(0.002, 0.014)), 1],
      [s.tone(0.07, (t) => p * (130 - 700 * t), hit(0.002, 0.016)), 0.7],
      [s.grains(0.1, 12, () => s.rand() * 0.05, 1800, 4200, 0.001, () => s.rand(0.05, 0.25)), 0.6],
    ), 0.7);
  });

  const land = takes(3, () => {
    const p = k();
    return s.finish(s.mix(0.4,
      [s.tone(0.25, (t) => p * (55 + 110 * Math.exp(-t * 20)), hit(0.002, 0.06), 0.3), 1],
      [s.shape(s.filter(s.noise(0.2), 'lp', (t) => 1900 - 8000 * t), hit(0.002, 0.035)), 0.8],
      [s.grains(0.35, 40, () => s.rand() ** 2 * 0.2, 1200, 4500, 0.0012, () => s.rand(0.05, 0.4)), 0.5],
    ));
  });

  const slam = takes(2, () => s.finish(s.mix(1.6,
    [s.tone(1.2, (t) => 30 + 90 * Math.exp(-t * 8), hit(0.003, 0.26), 0.5), 1.3],
    [s.shape(s.filter(s.noise(0.8), 'lp', (t) => 3200 * Math.exp(-t * 7) + 120), hit(0.001, 0.15)), 1.1],
    [s.grains(1.4, 160, () => s.rand() ** 2.4 * 1.1, 600, 3800, 0.002, () => s.rand(0.05, 0.6)), 0.55, 0.03],
    [s.shape(s.filter(s.noise(1.5), 'bp', 420, 0.6), swell(0.2, 1.4)), 0.35, 0.05],
  ), 0.95));

  const punch = takes(3, () => {
    const p = k();
    return s.finish(s.mix(0.25,
      [s.tone(0.18, (t) => p * (60 + 180 * Math.exp(-t * 30)), hit(0.001, 0.04), 0.5), 1],
      [s.shape(s.filter(s.noise(0.1), 'bp', p * 1700, 0.8), hit(0.0008, 0.018)), 1.2],
    ));
  });
  const smash = takes(3, () => s.finish(s.mix(0.5,
    [s.tone(0.4, (t) => 42 + 150 * Math.exp(-t * 18), hit(0.001, 0.09), 0.9), 1],
    [s.shape(s.filter(s.noise(0.3), 'lp', (t) => 4200 * Math.exp(-t * 14) + 200), hit(0.001, 0.06)), 1],
    [s.grains(0.3, 40, () => s.rand() ** 2 * 0.15, 900, 3000, 0.002, () => s.rand(0.1, 0.5)), 0.6],
  )));
  const swipe = takes(3, () => s.finish(s.shape(s.filter(s.noise(0.2), 'bp', (t) => 700 + 9000 * t, 1.5), swell(0.08, 0.19)), 0.6));

  const zap = takes(3, () => s.finish(s.mix(0.45,
    [s.grains(0.4, 220, () => s.rand() ** 1.4 * 0.3, 900, 7000, 0.0009, () => s.rand(0.2, 1)), 1],
    [s.tone(0.35, (t) => 110 + 40 * Math.sin(t * 190), hit(0.002, 0.11), 1), 0.45],
    [s.shape(s.filter(s.noise(0.4), 'hp', 2500), (t) => hit(0.001, 0.08)(t) * (Math.sin(t * 700) > 0.2 ? 1 : 0.15)), 0.7],
  ), 0.85));

  const burst = [s.finish(s.mix(2.0,
    [s.tone(1.6, (t) => 34 + 260 * Math.exp(-t * 9), hit(0.004, 0.35), 0.7), 1.2],
    [s.shape(s.filter(s.noise(1.6), 'lp', (t) => 7000 * Math.exp(-t * 5) + 150), hit(0.002, 0.3)), 1],
    [s.grains(1.6, 420, () => s.rand() ** 1.7 * 1.1, 800, 6000, 0.0012, () => s.rand(0.1, 0.6)), 0.6],
  ), 0.95)];

  const bell = (f: number, len = 0.9) => s.modes(len, [[f, len * 0.32, 1], [f * 2.01, len * 0.18, 0.35], [f * 3.03, len * 0.1, 0.16], [f * 4.17, len * 0.06, 0.1]], 0.003);
  const chime = [s.finish(s.mix(1.1, [bell(659), 0.8], [bell(988), 0.7, 0.07], [bell(1319), 0.6, 0.14]), 0.6)];
  const checkpoint = [s.finish(s.mix(1.0, [bell(784), 1], [bell(1175), 0.8, 0.06],
    [s.shape(s.filter(s.noise(0.6), 'bp', (t) => 2000 + 9000 * t, 2), swell(0.1, 0.55)), 0.5]), 0.75)];
  const count = [s.finish(s.modes(0.25, [[523, 0.05, 1], [1046, 0.03, 0.4], [1620, 0.015, 0.2]]), 0.6)];
  const go = [s.finish(s.mix(1.1, [bell(523), 0.8], [bell(784), 0.8], [bell(1047), 0.8],
    [s.shape(s.filter(s.noise(0.8), 'bp', (t) => 600 + 6000 * t, 1.4), swell(0.25, 0.75)), 0.6]), 0.75)];
  const win = [s.finish(s.mix(2.2, ...[523, 659, 784, 988, 1175, 1568].map((f, i) => [bell(f, 1.3), 0.7, i * 0.1] as [Chan, number, number])), 0.75)];
  const fail = [s.finish(s.mix(1.2, ...[330, 262, 196].map((f, i) => [bell(f, 0.7), 0.9, i * 0.2] as [Chan, number, number])), 0.6)];
  const ui = [s.finish(s.modes(0.14, [[880, 0.03, 1], [1320, 0.025, 0.6]], 0.004), 0.4)];
  const camo = [s.finish(s.mix(0.8,
    [s.modes(0.8, [[620, 0.3, 1], [627, 0.3, 1], [1244, 0.2, 0.5], [1873, 0.12, 0.3]], 0.25), 0.5],
    [s.shape(s.filter(s.noise(0.7), 'bp', (t) => 1500 + 9000 * t, 6), swell(0.35, 0.68)), 0.9]), 0.45)];
  const uncamo = [s.finish(s.mix(0.6,
    [s.tone(0.5, (t) => 1300 * Math.exp(-t * 3.2) + 180, swell(0.03, 0.46)), 0.7],
    [s.shape(s.filter(s.noise(0.5), 'bp', (t) => 6000 * Math.exp(-t * 5) + 400, 4), swell(0.05, 0.45)), 0.8]), 0.45)];
  const hurt = takes(2, () => s.finish(s.mix(0.4,
    [s.tone(0.3, (t) => 70 + 180 * Math.exp(-t * 10), hit(0.002, 0.08), 0.8), 1],
    [s.shape(s.filter(s.noise(0.2), 'lp', 900), hit(0.001, 0.04)), 0.8]), 0.8));
  const defeat = [s.finish(s.mix(0.9,
    [s.tone(0.8, (t) => 480 * Math.exp(-t * 3) + 60, hit(0.005, 0.25), 0.6), 0.6],
    [s.grains(0.8, 90, () => s.rand() ** 1.5 * 0.6, 500, 2600, 0.002, () => s.rand(0.1, 0.6)), 0.6]), 0.7)];
  const pew = takes(2, () => s.finish(s.tone(0.28, (t) => 160 + 1100 * Math.exp(-t * 18), hit(0.002, 0.06), 0.5), 0.6));
  const splash = [s.finish(s.mix(1.5,
    [s.shape(s.filter(s.noise(1.0), 'lp', (t) => 5000 * Math.exp(-t * 3) + 300), hit(0.004, 0.25)), 1.3],
    [s.grains(1.4, 60, () => 0.1 + s.rand() * 0.9, 300, 1500, 0.012, () => s.rand(0.1, 0.5)), 0.5]), 0.85)];

  // the evening street: distant car horns, a siren, swifts going to roost
  const horn = takes(3, (i) => {
    const f = [349, 415, 311][i];
    const body = s.mix(0.7,
      [s.tone(0.5, () => f, (t) => swell(0.04, 0.48)(t), 0.8), 1],
      [s.tone(0.5, () => f * 1.26, (t) => swell(0.04, 0.48)(t), 0.8), 0.8]);
    return s.finish(s.filter(body, 'lp', 900), 0.5);
  });
  const siren = [s.finish(s.filter(s.tone(5, (t) => 640 + 300 * (0.5 - 0.5 * Math.cos(t * 2.6)), swell(2.4, 5), 0.3), 'lp', 1500), 0.4)];
  const birds = takes(3, () => {
    let at = 0;
    return s.finish(s.mix(1.4, ...Array.from({ length: 7 }, () => {
      const f = s.rand(3600, 5600);
      return [s.tone(0.09, (t) => f - 9000 * t + 500 * Math.sin(t * 380), swell(0.02, 0.085)), s.rand(0.3, 1), (at += s.rand(0.05, 0.2))] as [Chan, number, number];
    })), 0.3);
  });

  // music kit
  const kick = [s.finish(s.mix(0.45, [s.tone(0.45, (t) => 46 + 120 * Math.exp(-t * 28), hit(0.002, 0.12), 0.35), 1], [s.shape(s.noise(0.01), hit(0.0005, 0.002)), 0.3]), 0.95)];
  const snare = takes(2, () => s.finish(s.mix(0.3,
    [s.shape(s.filter(s.noise(0.25), 'bp', 2100, 0.7), hit(0.001, 0.055)), 1],
    [s.tone(0.12, () => 188, hit(0.001, 0.03)), 0.6]), 0.8));
  const hat = takes(4, () => s.finish(s.shape(s.filter(s.noise(0.09), 'hp', s.rand(6800, 8200), 1), hit(0.001, s.rand(0.01, 0.022))), 0.7));

  return {
    shot, stick, release, pass, flap, creak, whip, sling, flick, jump, step, land, slam, punch, smash, swipe, zap, burst,
    chime, checkpoint, count, go, win, fail, ui, camo, uncamo, hurt, defeat, pew, splash, horn, siren, birds, kick, snare, hat,
  };
}

/** long seamless beds the flight and the city are built from, two channels each */
export function renderBeds(s: Synth) {
  const wander = (rate: number) => {
    // smooth random movement: gusts
    const pts = Array.from({ length: 64 }, () => s.rand());
    return (t: number) => {
      const x = t * rate, i = Math.floor(x), f = x - i, k = f * f * (3 - 2 * f);
      return pts[i % 64] * (1 - k) + pts[(i + 1) % 64] * k;
    };
  };
  const stereo = (make: () => Chan, seconds: number) => [0, 1].map(() => s.finish(s.seamless(make(), seconds), 0.8));
  /** the deep push of air against the body */
  const body = stereo(() => {
    const g = wander(2.2);
    return s.shape(s.filter(s.filter(s.noise(5), 'lp', 340), 'lp', 520), (t) => 0.65 + 0.7 * g(t));
  }, 1);
  /** the broad hiss that tears past the ears */
  const rush = stereo(() => {
    const f = wander(3.1), g = wander(5.3);
    return s.shape(s.filter(s.noise(5), 'bp', (t) => 700 + 900 * f(t), 0.55), (t) => 0.55 + 0.9 * g(t));
  }, 1);
  /** thin whistle at the top end of speed */
  const whistle = stereo(() => {
    const f = wander(1.7), g = wander(2.9);
    return s.shape(s.filter(s.noise(5), 'bp', (t) => 2100 + 900 * f(t), 11), (t) => 0.3 + g(t));
  }, 1);
  /** the city below: traffic rumble with tyres sweeping by */
  const city = stereo(() => {
    const swish = Array.from({ length: 7 }, () => ({ at: s.rand(0, 7), f: s.rand(500, 1300), a: s.rand(0.2, 0.7) }));
    const parts: [Chan, number, number?][] = [[s.filter(s.noise(9), 'lp', 190), 2.2]];
    for (const c of swish) parts.push([s.shape(s.filter(s.noise(2), 'bp', c.f, 0.9), swell(1, 2)), c.a * 0.5, c.at]);
    return s.mix(9, ...parts);
  }, 1.5);
  return { body, rush, whistle, city };
}
