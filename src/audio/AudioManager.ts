// All sound is synthesised at runtime: effects, city ambience and an original score.

export type Sfx = 'tether' | 'release' | 'zip' | 'jump' | 'land' | 'heavyland' | 'punch' | 'whoosh' | 'hit' |
  'zap' | 'burst' | 'camo' | 'uncamo' | 'hurt' | 'defeat' | 'ui' | 'ring' | 'splash' | 'shot' | 'horn' | 'siren' | 'win' | 'fail';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noiseBuf!: AudioBuffer;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private creak!: { gain: GainNode; osc: OscillatorNode };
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

    const loop = (type: BiquadFilterType, freq: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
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
    this.wind = loop('bandpass', 500);
    this.wind.filter.Q.value = 0.6;
    loop('lowpass', 180).gain.gain.value = 0.16; // distant traffic rumble

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const cg = ctx.createGain();
    cg.gain.value = 0;
    const cf = ctx.createBiquadFilter();
    cf.type = 'bandpass';
    cf.frequency.value = 900;
    cf.Q.value = 8;
    osc.connect(cf).connect(cg).connect(this.sfxBus);
    osc.start();
    this.creak = { gain: cg, osc };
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
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(freq: number, to: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass', q = 1, at = 0, bus = this.sfxBus) {
    const ctx = this.ctx!;
    const t = at || ctx.currentTime;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noiseBuf;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  play(name: Sfx) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    switch (name) {
      case 'tether': this.noise(3800, 900, 0.16, 0.5, 'bandpass', 2); this.tone(1400, 300, 0.14, 0.18, 'square'); this.tone(180, 90, 0.1, 0.3, 'sine', t + 0.08); break;
      case 'release': this.noise(1800, 500, 0.18, 0.18); break;
      case 'zip': this.noise(600, 4200, 0.35, 0.45, 'bandpass', 3); this.tone(200, 900, 0.3, 0.16, 'sawtooth'); break;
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

  /** continuous layers: wind with speed, cable tension while swinging, ambience, score */
  update(dt: number, speed: number, tension: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = Math.min(1, Math.max(0, (speed - 9) / 45));
    this.wind.gain.gain.setTargetAtTime(0.03 + w * w * 0.9, ctx.currentTime, 0.15);
    this.wind.filter.frequency.setTargetAtTime(350 + w * 1500, ctx.currentTime, 0.2);
    this.creak.gain.gain.setTargetAtTime(tension * 0.035, ctx.currentTime, 0.08);
    this.creak.osc.frequency.setTargetAtTime(55 + tension * 60, ctx.currentTime, 0.1);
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
