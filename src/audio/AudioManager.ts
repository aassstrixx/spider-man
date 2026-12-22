// All sound is synthesised at runtime: effects, city ambience and an original score.

/** what the hero is doing, for the continuous flight layers */
export type Motion = 'ground' | 'air' | 'swing' | 'glide' | 'dive' | 'zip';

export type Sfx = 'hook' | 'trick' | 'sling' | 'tether' | 'release' | 'zip' | 'jump' | 'land' | 'heavyland' | 'punch' | 'whoosh' | 'hit' |
  'zap' | 'burst' | 'camo' | 'uncamo' | 'hurt' | 'defeat' | 'ui' | 'ring' | 'splash' | 'shot' | 'horn' | 'siren' | 'win' | 'fail';

interface Layer { gain: GainNode; filter: BiquadFilterNode; pan: StereoPannerNode }

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noiseBuf!: AudioBuffer;
  private wet!: GainNode;
  private layers!: Record<'body' | 'rush' | 'whistle' | 'flutter' | 'strain', Layer>;
  private flapDepth!: GainNode;
  private flapRate!: OscillatorNode;
  private gust = 0;
  private lastVy = 0;
  private swoosh = 0;
  private variant = 0;
  private nextStep = 0;
  private step = 0;
  private ambientClock = 4;
  intensity = 0;
  private sfxVol = 0.8;
  private musicVol = 0.5;

  /** must be called from a user gesture */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.setVolumes(this.sfxVol, this.musicVol);
    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // short city slap-back so every effect sits between buildings
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.32;
    const verb = ctx.createConvolver();
    const ir = ctx.createBuffer(2, ctx.sampleRate * 1.4, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = ir.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3.2;
      for (const echo of [0.061, 0.103, 0.177]) data[Math.floor((echo + c * 0.007) * ctx.sampleRate)] += 0.9;
    }
    verb.buffer = ir;
    this.wet.connect(verb).connect(this.sfxBus);

    const loop = (type: BiquadFilterType, freq: number, q: number, pan = 0) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const stereo = ctx.createStereoPanner();
      stereo.pan.value = pan;
      src.connect(filter).connect(gain).connect(stereo).connect(this.sfxBus);
      src.start(0, Math.random() * 1.5);
      return { gain, filter, pan: stereo };
    };
    this.layers = {
      body: loop('lowpass', 320, 0.7),       // air pressing on the ears
      rush: loop('bandpass', 900, 0.7, -0.3),
      whistle: loop('bandpass', 2400, 9, 0.35),
      flutter: loop('bandpass', 420, 1.4),   // fabric of the suit and wing
      strain: loop('bandpass', 1300, 14),    // the line under load
    };
    // flutter is chopped by a slow square wave
    this.flapRate = ctx.createOscillator();
    this.flapRate.type = 'triangle';
    this.flapRate.frequency.value = 14;
    this.flapDepth = ctx.createGain();
    this.flapDepth.gain.value = 0;
    this.flapRate.connect(this.flapDepth).connect(this.layers.flutter.gain.gain);
    this.flapRate.start();
    loop('lowpass', 180, 0.7).gain.gain.value = 0.16; // distant traffic rumble
    this.nextStep = ctx.currentTime + 0.1;
  }

  get running() { return !!this.ctx; }
  setVolumes(sfx: number, music: number) {
    this.sfxVol = sfx;
    this.musicVol = music;
    if (!this.ctx) return;
    this.sfxBus.gain.value = sfx;
    this.musicBus.gain.value = music * 0.55;
  }
  suspend(on: boolean) { if (this.ctx) void (on ? this.ctx.suspend() : this.ctx.resume()); }

  private tone(freq: number, to: number, dur: number, vol: number, type: OscillatorType, at = 0, bus = this.sfxBus) {
    const ctx = this.ctx!;
    const t = at || ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus);
    if (bus === this.sfxBus) g.connect(this.wet);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(freq: number, to: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass', q = 1, at = 0, bus = this.sfxBus, attack = 0) {
    const ctx = this.ctx!;
    const t = at || ctx.currentTime;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noiseBuf;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
    g.gain.setValueAtTime(attack ? 0.0001 : vol, t);
    if (attack) g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus);
    if (bus === this.sfxBus) g.connect(this.wet);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  play(name: Sfx) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (name) {
      // shot: a wet snap out of the wrist, then the line hissing away
      case 'tether': {
        const k = 1 + ((this.variant++ % 4) - 1.5) * 0.07;
        this.noise(7000 * k, 2500, 0.035, 0.9, 'highpass', 0.8);
        this.tone(2600 * k, 420, 0.07, 0.22, 'triangle');
        this.noise(1500 * k, 5200 * k, 0.17, 0.55, 'bandpass', 3.5, t + 0.012, this.sfxBus, 0.02);
        this.tone(330 * k, 110, 0.09, 0.3, 'sine');
        break;
      }
      // hook: the end slaps onto stone, sticks, and the line snaps taut
      case 'hook':
        this.noise(2600, 300, 0.07, 0.75, 'lowpass', 1.5);
        this.tone(150, 60, 0.11, 0.55, 'sine');
        for (let i = 0; i < 4; i++) this.noise(3400 - i * 500, 1200, 0.018, 0.28, 'bandpass', 6, t + 0.018 + i * 0.011 + Math.random() * 0.006);
        this.tone(96, 128, 0.22, 0.3, 'triangle', t + 0.05);
        this.tone(640, 560, 0.3, 0.06, 'sine', t + 0.05);
        break;
      case 'release':
        this.tone(520, 190, 0.12, 0.16, 'triangle');
        this.noise(700, 2600, 0.34, 0.34, 'bandpass', 1.1, 0, this.sfxBus, 0.09);
        break;
      case 'zip':
        this.noise(7000, 3000, 0.04, 0.8, 'highpass', 0.8);
        this.noise(500, 5200, 0.42, 0.6, 'bandpass', 2.4, t + 0.02, this.sfxBus, 0.18);
        this.tone(120, 720, 0.34, 0.14, 'sawtooth', t + 0.03);
        this.tone(1900, 1500, 0.3, 0.05, 'sine', t + 0.05);
        break;
      case 'sling':
        this.tone(80, 320, 0.2, 0.5, 'triangle');
        this.noise(300, 4000, 0.6, 0.7, 'bandpass', 1.2, t + 0.03, this.sfxBus, 0.12);
        this.noise(6000, 2000, 0.05, 0.6, 'highpass');
        break;
      case 'trick':
        this.noise(350, 1900, 0.3, 0.3, 'bandpass', 1.6, t, this.sfxBus, 0.14);
        this.noise(1900, 420, 0.34, 0.26, 'bandpass', 1.6, t + 0.26, this.sfxBus, 0.12);
        break;
      case 'jump': this.noise(500, 1400, 0.14, 0.22); break;
      case 'land': this.tone(130, 45, 0.16, 0.5, 'sine'); this.noise(700, 150, 0.14, 0.3, 'lowpass'); break;
      case 'heavyland': this.tone(95, 28, 0.55, 0.9, 'sine'); this.noise(1500, 80, 0.5, 0.6, 'lowpass'); break;
      case 'whoosh': this.noise(900, 2600, 0.12, 0.3); break;
      case 'punch': this.tone(190, 55, 0.13, 0.7, 'triangle'); this.noise(2400, 400, 0.09, 0.5); break;
      case 'hit': this.tone(120, 40, 0.22, 0.75, 'square'); this.noise(3000, 200, 0.18, 0.55, 'lowpass'); break;
      case 'zap': for (let i = 0; i < 7; i++) { this.tone(400 + Math.random() * 2400, 80, 0.06, 0.2, 'sawtooth', t + i * 0.025); this.noise(5000, 2000, 0.04, 0.3, 'highpass', 1, t + i * 0.03); } break;
      case 'burst': this.tone(700, 30, 0.9, 0.6, 'sawtooth'); this.noise(6000, 100, 0.9, 0.7, 'lowpass'); for (let i = 0; i < 10; i++) this.tone(900 + Math.random() * 2000, 100, 0.07, 0.15, 'square', t + i * 0.04); break;
      case 'camo': this.tone(300, 1500, 0.45, 0.16, 'sine'); this.tone(303, 1520, 0.45, 0.16, 'sine'); this.noise(2000, 7000, 0.4, 0.12, 'highpass'); break;
      case 'uncamo': this.tone(1400, 260, 0.35, 0.16, 'sine'); break;
      case 'hurt': this.tone(260, 70, 0.3, 0.45, 'sawtooth'); break;
      case 'defeat': this.tone(500, 60, 0.6, 0.3, 'square'); this.noise(1200, 100, 0.4, 0.25); break;
      case 'ui': this.tone(880, 1320, 0.08, 0.18, 'triangle'); break;
      case 'ring': [660, 880, 1320].forEach((f, i) => this.tone(f, f, 0.22, 0.2, 'triangle', t + i * 0.06)); break;
      case 'win': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, f, 0.45, 0.22, 'triangle', t + i * 0.11)); break;
      case 'fail': [392, 311, 233].forEach((f, i) => this.tone(f, f * 0.9, 0.4, 0.22, 'sawtooth', t + i * 0.18)); break;
      case 'splash': this.noise(2500, 200, 0.7, 0.6, 'lowpass'); break;
      case 'shot': this.tone(900, 180, 0.2, 0.2, 'square'); break;
      case 'horn': this.tone(392, 388, 0.28, 0.05, 'square'); this.tone(493, 489, 0.28, 0.05, 'square'); break;
      case 'siren': for (let i = 0; i < 6; i++) this.tone(i % 2 ? 900 : 650, i % 2 ? 650 : 900, 0.55, 0.035, 'triangle', t + i * 0.55); break;
    }
  }

  /** continuous layers: air, fabric and line follow the flight; then ambience and score */
  update(dt: number, speed: number, motion: Motion, vy: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const w = Math.min(1, Math.max(0, (speed - 7) / 48));
    const flying = motion !== 'ground';
    const set = (p: AudioParam, v: number, lag = 0.1) => p.setTargetAtTime(v, now, lag);
    this.gust += dt;
    const sway = Math.sin(this.gust * 1.7) * 0.5 + Math.sin(this.gust * 4.3) * 0.3;
    const { body, rush, whistle, flutter, strain } = this.layers;
    set(body.gain.gain, flying ? 0.05 + w * w * 0.75 : w * 0.12, 0.18);
    set(body.filter.frequency, 220 + w * 520);
    set(rush.gain.gain, (flying ? 1 : 0.3) * w * w * (0.55 + sway * 0.12));
    set(rush.filter.frequency, 450 + w * 1900 + sway * 180 + (motion === 'dive' ? 700 : 0));
    set(rush.pan.pan, sway * 0.4, 0.3);
    const thin = motion === 'dive' ? 0.16 : motion === 'zip' ? 0.1 : 0.05;
    set(whistle.gain.gain, flying ? Math.max(0, w - 0.35) * thin * 3 : 0, 0.2);
    set(whistle.filter.frequency, 1500 + w * 2300 + sway * 260);
    const flap = motion === 'glide' ? 0.22 + w * 0.2 : motion === 'dive' ? 0.18 : flying ? w * 0.07 : 0;
    set(flutter.gain.gain, flap, 0.15);
    set(this.flapDepth.gain, flap * 0.85, 0.15);
    set(this.flapRate.frequency, 9 + w * 17 + sway * 2);
    const load = motion === 'swing' ? Math.min(1, speed / 42) * (1 - Math.min(1, Math.abs(vy) / 25)) : 0;
    set(strain.gain.gain, load * 0.11, 0.07);
    set(strain.filter.frequency, 700 + load * 900 + Math.sin(this.gust * 23) * 90, 0.04);
    // a whoosh each time the swing passes through the bottom of its arc
    this.swoosh -= dt;
    if (motion === 'swing' && this.lastVy < -2 && vy >= -2 && speed > 18 && this.swoosh <= 0) {
      this.swoosh = 0.6;
      this.noise(300, 1400 + w * 1600, 0.28, 0.2 + w * 0.4, 'bandpass', 1.3, now, this.sfxBus, 0.14);
      this.noise(1400 + w * 1600, 260, 0.4, 0.2 + w * 0.35, 'bandpass', 1.3, now + 0.24, this.sfxBus, 0.08);
    }
    this.lastVy = vy;
    this.ambientClock -= dt;
    if (this.ambientClock <= 0) {
      this.ambientClock = 3 + Math.random() * 7;
      this.play(Math.random() < 0.22 ? 'siren' : 'horn');
    }
    this.score(w);
  }

  /** original 16-step loop, Dm9 - Bbmaj7 - Gm9 - A7; layers follow the action */
  private score(speed: number) {
    const ctx = this.ctx!;
    const beat = 60 / 96 / 4;
    const chords = [[146.8, 174.6, 220, 261.6, 329.6], [116.5, 146.8, 174.6, 220], [98, 116.5, 146.8, 174.6, 220], [110, 138.6, 164.8, 196]];
    const drive = Math.max(this.intensity, speed * 0.9);
    if (this.nextStep < ctx.currentTime - 0.5) this.nextStep = ctx.currentTime;
    while (this.nextStep < ctx.currentTime + 0.15) {
      const t = this.nextStep, s = this.step % 16, bar = (this.step >> 4) % 4, chord = chords[bar], bus = this.musicBus;
      if (s === 0) chord.slice(1).forEach((f) => this.tone(f * 2, f * 2, beat * 15, 0.035, 'triangle', t, bus));
      if (s === 0 || s === 6 || s === 10) this.tone(chord[0] / 2, chord[0] / 2, beat * 3, 0.28, 'sine', t, bus);
      if (s === 0 || s === 10 || (drive > 0.4 && s === 7)) this.tone(140, 42, 0.16, 0.5, 'sine', t, bus);
      if (s === 4 || s === 12) this.noise(1800, 900, 0.14, 0.22, 'bandpass', 0.8, t, bus);
      if (s % 2 === 0 || drive > 0.6) this.noise(8000, 7000, 0.035, 0.07 + drive * 0.06, 'highpass', 1, t, bus);
      if (drive > 0.25 && [0, 3, 6, 9, 11, 14].includes(s)) {
        const f = chord[(s + bar) % chord.length] * 4;
        this.tone(f, f, beat * 1.6, 0.05 * drive, 'square', t, bus);
      }
      if (this.intensity > 0.6 && s % 2 === 1) this.tone(chord[0], chord[0], beat * 0.8, 0.12, 'sawtooth', t, bus);
      this.step++;
      this.nextStep += beat;
    }
  }
}
