// All sound is synthesised at runtime: effects, the air of flight, city ambience
// and an original score. Nothing is downloaded or sampled.
import { Synth, renderBeds, renderLibrary } from './synth';
import { Ambience } from './ambience';
import type { Soundscape } from '../world/Life';

/** what the hero is doing, for the continuous flight layers */
export type Motion = 'ground' | 'air' | 'swing' | 'glide' | 'dive' | 'zip';

export type Sfx = 'hook' | 'trick' | 'sling' | 'tether' | 'release' | 'zip' | 'jump' | 'land' | 'heavyland' | 'punch' | 'whoosh' | 'hit' |
  'zap' | 'burst' | 'camo' | 'uncamo' | 'hurt' | 'defeat' | 'ui' | 'ring' | 'splash' | 'shot' | 'horn' | 'siren' | 'win' | 'fail' |
  'checkpoint' | 'count' | 'go';

type Library = ReturnType<typeof renderLibrary>;
type Kit = keyof Library;
interface Bed { gain: GainNode; filter: BiquadFilterNode }

/** which take set each game event uses, its level, how much echo it throws and how far its pitch may wander */
const EVENTS: Record<Sfx, [Kit, number, number, number]> = {
  tether: ['shot', 0.75, 0.25, 0.08], hook: ['stick', 0.85, 0.4, 0.07], release: ['release', 0.5, 0.2, 0.08], zip: ['whip', 0.65, 0.25, 0.05],
  sling: ['sling', 0.8, 0.35, 0.04], trick: ['flick', 0.45, 0.1, 0.1], jump: ['jump', 0.4, 0.1, 0.1], land: ['land', 0.6, 0.25, 0.08],
  heavyland: ['slam', 0.95, 0.5, 0.04], punch: ['punch', 0.7, 0.15, 0.1], whoosh: ['swipe', 0.45, 0.1, 0.15], hit: ['smash', 0.8, 0.25, 0.08],
  zap: ['zap', 0.55, 0.3, 0.1], burst: ['burst', 0.9, 0.5, 0.03], camo: ['camo', 0.5, 0.4, 0.02], uncamo: ['uncamo', 0.5, 0.3, 0.02],
  hurt: ['hurt', 0.65, 0.15, 0.08], defeat: ['defeat', 0.55, 0.4, 0.06], ui: ['ui', 0.45, 0, 0], ring: ['chime', 0.55, 0.35, 0],
  splash: ['splash', 0.75, 0.3, 0.05], shot: ['pew', 0.35, 0.3, 0.08], horn: ['horn', 0.3, 0.9, 0.04], siren: ['siren', 0.3, 0.9, 0.04],
  win: ['win', 0.6, 0.4, 0], fail: ['fail', 0.55, 0.3, 0], checkpoint: ['checkpoint', 0.6, 0.35, 0], count: ['count', 0.45, 0.2, 0], go: ['go', 0.6, 0.35, 0],
};

/** rates the sound is rendered at; the long beds are dark enough for half */
const RATE = 44100, BED_RATE = 22050;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private data: { lib: ReturnType<typeof renderLibrary>; beds: ReturnType<typeof renderBeds> } | null = null;
  /** the last node before the speakers, for level measurements */
  output: AudioNode | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private wet!: GainNode;
  private lib!: Record<Kit, AudioBuffer[]>;
  private beds!: Record<'body' | 'rush' | 'whistle' | 'city', Bed>;
  private last: Partial<Record<Kit, number>> = {};
  private ambience: Ambience | null = null;
  private nextStep = 0;
  private step = 0;
  private ambientClock = 4;
  private flapClock = 0;
  private creakClock = 0;
  private footClock = 0;
  private swoosh = 0;
  private lastVy = 0;
  private gust = 0;
  private side = 1;
  intensity = 0;
  private sfxVol = 0.8;
  private musicVol = 0.5;

  /** render every sound ahead of time (needs no audio context), so starting is instant */
  prepare() {
    this.data ??= { lib: renderLibrary(new Synth(RATE)), beds: renderBeds(new Synth(BED_RATE)) };
    return this.data;
  }

  /** must be called from a user gesture */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    // a fast limiter keeps stacked effects from clipping
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -9;
    limit.knee.value = 6;
    limit.ratio.value = 14;
    limit.attack.value = 0.002;
    limit.release.value = 0.18;
    // and a soft knee at the very end means the output can never go over full scale
    const trim = ctx.createGain();
    trim.gain.value = 0.5;
    const soft = ctx.createWaveShaper();
    const curve = new Float32Array(1025);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 512 - 1) * 2, m = Math.abs(x);
      curve[i] = Math.sign(x) * (m < 0.7 ? m : 0.7 + 0.28 * Math.tanh((m - 0.7) / 0.28));
    }
    soft.curve = curve;
    this.master.connect(limit).connect(trim).connect(soft).connect(ctx.destination);
    this.output = soft;
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.setVolumes(this.sfxVol, this.musicVol);

    const data = this.prepare();
    const buffer = (rate: number, ...channels: Float32Array[]) => {
      const b = ctx.createBuffer(channels.length, channels[0].length, rate);
      channels.forEach((c, i) => b.getChannelData(i).set(c));
      return b;
    };
    this.lib = Object.fromEntries(Object.entries(data.lib).map(([k, takes]) => [k, takes.map((t) => buffer(RATE, t))])) as Record<Kit, AudioBuffer[]>;

    // the sound of a street canyon: hard early slaps, then a tail that dulls as it goes
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.5;
    const verb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.8);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = ir.getChannelData(c);
      let low = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        low += (Math.random() * 2 - 1 - low) * (0.65 - 0.55 * u);
        data[i] = low * (1 - u) ** 3 * 0.55;
      }
      for (const [at, a] of [[0.043, 0.7], [0.079, 0.55], [0.131, 0.45], [0.212, 0.3]]) {
        const o = Math.floor((at + c * 0.011) * ctx.sampleRate);
        for (let i = 0; i < 90; i++) data[o + i] += (Math.random() * 2 - 1) * a * (1 - i / 90);
      }
    }
    verb.buffer = ir;
    this.wet.connect(verb).connect(this.sfxBus);

    const beds = data.beds;
    const bed = (channels: Float32Array[], type: BiquadFilterType, freq: number): Bed => {
      const src = ctx.createBufferSource();
      src.buffer = buffer(BED_RATE, ...channels);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.sfxBus);
      src.start();
      return { gain, filter };
    };
    this.beds = {
      body: bed(beds.body, 'lowpass', 400), rush: bed(beds.rush, 'lowpass', 2000),
      whistle: bed(beds.whistle, 'highpass', 900), city: bed(beds.city, 'lowpass', 900),
    };
    this.ambience = new Ambience(ctx, this.sfxBus, this.wet);
    this.nextStep = ctx.currentTime + 0.1;
  }

  /** the sounds of the streets around the listener */
  surroundings(dt: number, scape: Soundscape, pan: (x: number, z: number) => number) {
    this.ambience?.update(dt, scape, pan);
  }

  get running() { return !!this.ctx; }
  setVolumes(sfx: number, music: number) {
    this.sfxVol = sfx;
    this.musicVol = music;
    if (!this.ctx) return;
    this.sfxBus.gain.value = sfx;
    this.musicBus.gain.value = music * 0.6;
  }
  suspend(on: boolean) { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }

  /** fire one take from a set; never the same take twice running */
  private fire(kit: Kit, level: number, o: { at?: number; rate?: number; pan?: number; echo?: number; bus?: AudioNode; lowpass?: number } = {}) {
    const ctx = this.ctx!;
    const takes = this.lib[kit];
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && i === this.last[kit]) i = (i + 1) % takes.length;
    this.last[kit] = i;
    const src = ctx.createBufferSource();
    src.buffer = takes[i];
    src.playbackRate.value = o.rate ?? 1;
    const gain = ctx.createGain();
    gain.gain.value = level;
    let tail: AudioNode = src.connect(gain);
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      tail = tail.connect(f);
    }
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, o.pan));
      tail = tail.connect(p);
    }
    tail.connect(o.bus ?? this.sfxBus);
    if (o.echo) {
      const send = ctx.createGain();
      send.gain.value = o.echo;
      tail.connect(send).connect(this.wet);
    }
    src.start(o.at ?? 0);
  }

  /** `amount` raises the pitch of progress chimes; `pan` places the sound left or right */
  play(name: Sfx, amount = 0, pan = 0) {
    if (!this.ctx) return;
    const [kit, level, echo, wander] = EVENTS[name];
    const city = name === 'horn' || name === 'siren';
    this.fire(kit, level, {
      echo, pan: city ? (Math.random() - 0.5) * 1.6 : pan,
      rate: (1 + (Math.random() - 0.5) * 2 * wander) * (name === 'checkpoint' ? 2 ** (Math.round(amount * 7) / 12) : 1),
    });
  }

  /** continuous layers: air, fabric and line follow the flight; then ambience and score */
  update(dt: number, speed: number, motion: Motion, vy: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const w = Math.min(1, Math.max(0, (speed - 6) / 56));
    const flying = motion !== 'ground';
    const set = (p: AudioParam, v: number, lag = 0.12) => p.setTargetAtTime(v, now, lag);
    this.gust += dt;
    const sway = Math.sin(this.gust * 1.3) * 0.5 + Math.sin(this.gust * 3.7) * 0.3;
    const dive = motion === 'dive' ? 1 : 0;
    const { body, rush, whistle, city } = this.beds;
    set(body.gain.gain, flying ? 0.04 + w * (0.25 + 0.55 * w) : w * 0.1, 0.2);
    set(body.filter.frequency, 240 + w * 520);
    set(rush.gain.gain, (flying ? 1 : 0.25) * w * w * (0.62 + dive * 0.15));
    set(rush.filter.frequency, 700 + w * 4600 + dive * 1600 + sway * 250);
    set(whistle.gain.gain, flying ? Math.max(0, w - 0.45) * (0.2 + dive * 0.22 + (motion === 'zip' ? 0.12 : 0)) : 0, 0.25);
    set(whistle.filter.frequency, 800 + w * 900);
    set(city.gain.gain, flying ? 0.14 * (1 - w) + 0.03 : 0.15, 0.5);

    // cloth cracking: faster and harder with speed
    this.flapClock -= dt;
    const loose = motion === 'glide' ? 1 : dive ? 0.95 : flying ? Math.max(0, w - 0.2) : 0;
    if (loose > 0.05 && this.flapClock <= 0) {
      this.flapClock = (0.03 + Math.random() * 0.09) / (0.4 + w * 1.6);
      this.side = -this.side;
      this.fire('flap', loose * (0.07 + w * 0.2) * (0.5 + Math.random()), { pan: this.side * Math.random() * 0.7, rate: 0.8 + w * 0.6 + Math.random() * 0.2 });
    }
    // the line creaks while it carries the weight through the bottom of the arc
    this.creakClock -= dt;
    const load = motion === 'swing' ? Math.min(1, speed / 42) * (1 - Math.min(1, Math.abs(vy) / 26)) : 0;
    if (load > 0.25 && this.creakClock <= 0) {
      this.creakClock = 0.22 + Math.random() * 0.3;
      this.fire('creak', load * 0.3, { rate: 0.85 + load * 0.35, pan: this.side * 0.25, echo: 0.1 });
    }
    // a rush of air each time the swing passes through the bottom
    this.swoosh -= dt;
    if (motion === 'swing' && this.lastVy < -2 && vy >= -2 && speed > 17 && this.swoosh <= 0) {
      this.swoosh = 0.6;
      this.fire('pass', 0.2 + w * 0.55, { rate: 0.85 + w * 0.45, pan: this.side * 0.35, echo: 0.2 });
    }
    this.lastVy = vy;
    // footsteps in time with the stride
    if (motion === 'ground' && speed > 1.5) {
      this.footClock -= dt;
      if (this.footClock <= 0) {
        this.footClock = Math.max(0.19, 0.5 - speed * 0.02);
        this.side = -this.side;
        this.fire('step', Math.min(0.4, 0.12 + speed * 0.018), { pan: this.side * 0.12, rate: 0.9 + Math.random() * 0.2 });
      }
    } else this.footClock = 0;

    this.ambientClock -= dt;
    if (this.ambientClock <= 0) {
      this.ambientClock = 6 + Math.random() * 12;
      const k = Math.random();
      // far-off voices of the city beyond the streets around
      this.play(k < 0.12 ? 'siren' : 'horn');
    }
    this.score(w);
  }

  private note(freq: number, at: number, dur: number, vol: number, type: OscillatorType, o: { attack?: number; cutoff?: number; detune?: number; pan?: number; echo?: number } = {}) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = o.detune ?? 0;
    const attack = o.attack ?? 0.006;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.02, dur));
    let tail: AudioNode = osc.connect(g);
    if (o.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.cutoff;
      tail = tail.connect(f);
    }
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      tail = tail.connect(p);
    }
    tail.connect(this.musicBus);
    if (o.echo) {
      const send = ctx.createGain();
      send.gain.value = o.echo * this.musicVol;
      tail.connect(send).connect(this.wet);
    }
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  /**
   * The score: a warm night-time loop of four bars (Bbmaj9, Am7, Gm9, C13) at 92.
   * Pads and keys while standing about; drums and bass as the hero gets moving;
   * a melody once the flight is fast; a harder pulse in a fight.
   */
  private score(speed: number) {
    const ctx = this.ctx!;
    const beat = 60 / 92 / 4;
    const chords = [[58, 62, 65, 69, 72], [57, 60, 64, 67, 71], [55, 58, 62, 65, 69], [48, 58, 62, 64, 69]];
    // the melody, two bars long, as [step, midi note, length in steps]
    const tune: [number, number, number][] = [[0, 77, 3], [3, 74, 3], [6, 72, 4], [12, 69, 2], [14, 72, 2], [16, 74, 6], [22, 72, 2], [24, 69, 4], [28, 67, 4]];
    const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
    const drive = Math.max(this.intensity, speed * 1.15);
    const fight = this.intensity > 0.55;
    if (this.nextStep < ctx.currentTime - 0.5) this.nextStep = ctx.currentTime;
    while (this.nextStep < ctx.currentTime + 0.18) {
      const s = this.step % 16, bar = (this.step >> 4) % 4, chord = chords[bar], bus = this.musicBus;
      // lazy swing on the off sixteenths
      const t = this.nextStep + (s % 2 ? beat * 0.16 : 0);
      if (s === 0) chord.slice(1).forEach((m, i) => {
        for (const d of [-7, 7]) this.note(hz(m), t, beat * 17, 0.016, 'sawtooth', { attack: beat * 5, cutoff: 900 + drive * 900, detune: d, pan: (i - 1.5) * 0.25 + d / 30, echo: 0.3 });
      });
      // electric keys
      if (s === 0 || s === 7 || (s === 10 && bar % 2)) chord.slice(1).forEach((m, i) => {
        this.note(hz(m + 12), t + i * 0.012, beat * 5, 0.035, 'sine', { echo: 0.35, pan: 0.2 });
        this.note(hz(m + 24), t + i * 0.012, beat * 1.2, 0.01, 'triangle', { pan: 0.2 });
      });
      const root = chord[0] - 24;
      if (s === 0 || s === 10 || (drive > 0.45 && (s === 6 || s === 14))) {
        this.note(hz(s === 14 ? root + 7 : s === 6 ? root + 12 : root), t, beat * 3, 0.22, 'sine');
        this.note(hz(root), t, beat * 1.5, 0.07, 'sawtooth', { cutoff: 320 });
      }
      if (drive > 0.22) {
        if (s === 0 || s === 10 || (fight && (s === 6 || s === 8))) this.fire('kick', 0.5, { bus, at: t });
        if (s === 4 || s === 12) this.fire('snare', 0.24, { bus, at: t, echo: 0.12 });
        if (s % 2 === 0 || drive > 0.6) this.fire('hat', s % 4 === 2 ? 0.14 : 0.07, { bus, at: t, pan: 0.3 });
      }
      if (drive > 0.55 && !fight) {
        const at = this.step % 32;
        for (const [when, m, len] of tune) if (when === at) {
          this.note(hz(m), t, beat * len * 1.4, 0.05, 'triangle', { echo: 0.6, pan: -0.2 });
          this.note(hz(m + 12), t, beat * len * 0.6, 0.012, 'sine', { pan: -0.2 });
        }
      }
      if (fight && s % 2 === 1) this.note(hz(root + 12), t, beat * 0.9, 0.1, 'sawtooth', { cutoff: 700 });
      this.step++;
      this.nextStep += beat;
    }
  }
}
