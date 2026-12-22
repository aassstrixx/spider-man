// What the city around the hero sounds like: traffic, voices, the river, the
// street musicians, crickets in the parks and the odd event.
// Everything is made here from noise and oscillators.
import type { Soundscape } from '../world/Life';
import { weather } from '../world/weather';
import { sky } from '../world/sky';

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** phrases for the players on the pavement */
const GUITAR = [52, 59, 64, 67, 64, 59, 48, 55, 60, 64, 60, 55, 43, 50, 55, 59, 55, 50, 50, 57, 62, 66, 62, 57];
const SAX: [number, number][] = [[64, 2], [67, 1], [69, 3], [71, 1], [69, 1], [67, 2], [64, 4], [0, 2], [62, 1], [64, 1], [67, 2], [62, 4], [0, 3]];

export class Ambience {
  private noise: AudioBuffer;
  private beds: Record<'traffic' | 'crowd' | 'water', { gain: GainNode; filter: BiquadFilterNode }>;
  private t = 0;
  private playAt = 0;
  private playStep = 0;
  private cricket = 0;
  private gust = 0;
  private bird = 0;
  private voice = 0;
  private lap = 0;
  private hiss: { gain: GainNode; filter: BiquadFilterNode };
  private drum: { gain: GainNode; filter: BiquadFilterNode };
  private drip = 0;

  constructor(private ctx: AudioContext, private out: AudioNode, private echo: AudioNode) {
    // two seconds of soft noise, looped
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let low = 0;
    for (let i = 0; i < d.length; i++) { low = low * 0.96 + (Math.random() * 2 - 1) * 0.2; d[i] = low + (Math.random() * 2 - 1) * 0.16; }
    const bed = (type: BiquadFilterType, freq: number, q: number, rate: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      src.playbackRate.value = rate;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(out);
      src.start(0, Math.random() * 2);
      return { gain, filter };
    };
    this.beds = { traffic: bed('lowpass', 240, 0.7, 0.6), crowd: bed('bandpass', 620, 1.4, 1), water: bed('lowpass', 900, 0.5, 0.8) };
    // rain: the high patter of it in the air and the drumming on things near the ground
    this.hiss = bed('highpass', 2600, 0.3, 1.7);
    this.drum = bed('bandpass', 700, 0.6, 1.3);
  }

  private route(node: AudioNode, pan: number, send: number) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(p).connect(this.out);
    if (send > 0) {
      const g = this.ctx.createGain();
      g.gain.value = send;
      p.connect(g).connect(this.echo);
    }
  }

  private tone(freq: number, at: number, dur: number, vol: number, type: OscillatorType, o: { pan?: number; echo?: number; attack?: number; cutoff?: number; bend?: number; vibrato?: number } = {}) {
    const ctx = this.ctx, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (o.bend) osc.frequency.exponentialRampToValueAtTime(freq * o.bend, at + dur);
    if (o.vibrato) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = 5.2;
      depth.gain.value = freq * o.vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(at);
      lfo.stop(at + dur + 0.05);
    }
    const attack = o.attack ?? 0.01;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.03, dur));
    let tail: AudioNode = osc.connect(g);
    if (o.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.cutoff;
      tail = tail.connect(f);
    }
    this.route(tail, o.pan ?? 0, o.echo ?? 0);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  private burst(at: number, dur: number, vol: number, freq: number, type: BiquadFilterType, pan: number, echo = 0.1) {
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    src.loop = dur > 0.4;
    f.type = type;
    f.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), at + Math.min(0.03, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g);
    this.route(g, pan, echo);
    src.start(at, Math.random() * 1.5);
    src.stop(at + dur + 0.05);
  }

  /** rain louder and brighter the faster one flies through it, muffled under a roof */
  private rainfall(dt: number, now: number) {
    const rain = sky.air.fall, set = (p: AudioParam, v: number) => p.setTargetAtTime(v, now, 0.25);
    const rush = Math.min(1, weather.speed / 50), low = Math.max(0, 1 - weather.height / 45), roof = weather.cover;
    set(this.hiss.gain.gain, rain * (0.075 + 0.11 * rush) * (1 - 0.75 * roof));
    set(this.hiss.filter.frequency, 2200 + 2600 * rush - 900 * roof);
    set(this.drum.gain.gain, rain * (0.035 + 0.11 * low * (1 - rush * 0.5)) * (1 + 0.5 * roof));
    set(this.drum.filter.frequency, 640 - 320 * roof + 500 * rush);
    // single drops on metal and stone close by, and drips off the edge of a roof
    this.drip -= dt;
    if (rain > 0.3 && this.drip <= 0) {
      this.drip = roof > 0.5 ? 0.12 + Math.random() * 0.4 : 0.03 + Math.random() * 0.09 + (1 - low) * 0.3;
      if (roof > 0.5) this.tone(900 + Math.random() * 900, now, 0.07, rain * 0.022, 'sine', { pan: Math.random() * 1.6 - 0.8, bend: 1.7, echo: 0.3, attack: 0.003 });
      else if (low > 0.2) this.burst(now, 0.025, rain * low * 0.05, 1500 + Math.random() * 4000, 'bandpass', Math.random() * 1.8 - 0.9, 0.05);
    }
    // wind, gusting harder in a storm and hushed in snow
    const { storm, snow } = sky.air;
    this.gust -= dt;
    if ((storm > 0.3 || snow > 0.3) && this.gust <= 0) {
      this.gust = storm > 0.3 ? 1.2 + Math.random() * 2 : 3 + Math.random() * 4;
      this.burst(now, 1.4 + Math.random() * 1.6, (storm > 0.3 ? 0.09 : 0.035) * (1 - 0.7 * roof), 260 + Math.random() * 420, 'bandpass', Math.random() * 1.4 - 0.7, 0.3);
    }
    // birds sing while the day begins
    this.bird -= dt;
    if (sky.hour > 5.5 && sky.hour < 9.5 && rain < 0.2 && snow < 0.2 && this.bird <= 0) {
      this.bird = 0.6 + Math.random() * 2.4;
      const f = 2400 + Math.random() * 1800, side = Math.random() * 1.8 - 0.9;
      for (let i = 0, n = 2 + ((Math.random() * 4) | 0); i < n; i++) this.tone(f * (1 + 0.12 * Math.sin(i * 2.1)), now + i * 0.09, 0.06, 0.012 * (0.3 + 0.7 * low), 'sine', { pan: side, bend: 1.25, attack: 0.005, echo: 0.25 });
    }
    for (let i = weather.thunder.length - 1; i >= 0; i--) {
      const t = weather.thunder[i];
      t.wait -= dt;
      if (t.wait > 0) continue;
      weather.thunder.splice(i, 1);
      // a crack if it was near, then the rolling of it off the walls
      if (t.level > 0.75) this.burst(now, 0.22, t.level * 0.3, 1800, 'highpass', 0, 0.6);
      for (let k = 0; k < 6; k++) this.burst(now + k * (0.28 + Math.random() * 0.3), 1.1 + Math.random() * 1.2, t.level * (0.5 - k * 0.06), 90 + Math.random() * 170, 'lowpass', Math.random() * 1.2 - 0.6, 0.5);
    }
  }

  /** `pan` says where a point of the city is, left to right, from the listener */
  update(dt: number, s: Soundscape, pan: (x: number, z: number) => number) {
    const ctx = this.ctx, now = ctx.currentTime;
    this.t += dt;
    const set = (p: AudioParam, v: number, lag = 0.4) => p.setTargetAtTime(v, now, lag);
    set(this.beds.traffic.gain.gain, s.traffic * 0.42);
    set(this.beds.traffic.filter.frequency, 170 + s.traffic * 260);
    // voices swell and fall like a crowd talking, not like wind
    set(this.beds.crowd.gain.gain, s.crowd * (0.2 + 0.08 * Math.sin(this.t * 5.3) * Math.sin(this.t * 1.7)), 0.12);
    set(this.beds.crowd.filter.frequency, 520 + 190 * Math.sin(this.t * 2.9) + 90 * Math.sin(this.t * 7.1), 0.1);
    set(this.beds.water.gain.gain, s.water * (0.1 + 0.05 * Math.sin(this.t * 0.9)));

    // snatches of voices, and water slapping the quay
    this.voice -= dt;
    if (s.crowd > 0.15 && this.voice <= 0) {
      this.voice = 0.25 + Math.random() * 1.2 / (s.crowd + 0.4);
      const base = 150 + Math.random() * 170, side = Math.random() * 1.4 - 0.7;
      for (let i = 0, n = 2 + ((Math.random() * 4) | 0); i < n; i++) {
        this.tone(base * (0.85 + Math.random() * 0.4), now + i * 0.13, 0.11, s.crowd * 0.022, 'sawtooth', { pan: side, cutoff: 500 + Math.random() * 900, echo: 0.15, attack: 0.025 });
      }
    }
    this.lap -= dt;
    if (s.water > 0.2 && this.lap <= 0) {
      this.lap = 0.8 + Math.random() * 1.8;
      this.burst(now, 0.35 + Math.random() * 0.3, s.water * 0.09, 500 + Math.random() * 700, 'bandpass', Math.random() * 1.2 - 0.6);
    }
    this.cricket -= dt;
    if (s.park > 0.1 && this.cricket <= 0) {
      this.cricket = 0.35 + Math.random() * 0.9;
      const f = 3900 + Math.random() * 900, side = Math.random() * 1.8 - 0.9;
      for (let i = 0; i < 4; i++) this.tone(f, now + i * 0.045, 0.028, s.park * 0.012, 'sine', { pan: side, attack: 0.004 });
    }

    this.rainfall(dt, now);

    // whoever is busking nearby
    if (s.music > 0.02) {
      if (this.playAt < now - 0.3) this.playAt = now;
      while (this.playAt < now + 0.2) {
        const v = s.music * s.music;
        if (s.instrument === 'guitar') {
          const note = GUITAR[this.playStep % GUITAR.length];
          this.tone(hz(note), this.playAt, 0.9, v * 0.11, 'triangle', { echo: 0.25, attack: 0.004, cutoff: 2200 });
          this.tone(hz(note + 12), this.playAt, 0.25, v * 0.025, 'sawtooth', { cutoff: 1800, attack: 0.004 });
          this.playAt += 0.27;
        } else {
          const [note, len] = SAX[this.playStep % SAX.length];
          if (note) {
            this.tone(hz(note), this.playAt, len * 0.3, v * 0.085, 'sawtooth', { cutoff: 1300, echo: 0.45, attack: 0.07, vibrato: 0.008 });
            this.tone(hz(note), this.playAt, len * 0.3, v * 0.05, 'sine', { attack: 0.07, vibrato: 0.008 });
          }
          this.playAt += len * 0.3;
        }
        this.playStep++;
      }
    }

    for (const e of s.events) {
      const side = pan(e.x, e.z), v = e.level * e.level;
      if (e.type === 'honk') {
        const f = 330 + Math.random() * 130;
        for (let i = 0, n = Math.random() < 0.5 ? 2 : 1; i < n; i++) for (const k of [1, 1.26]) this.tone(f * k, now + i * 0.2, n === 2 ? 0.13 : 0.38, v * 0.09, 'sawtooth', { pan: side, cutoff: 1700, echo: 0.3 });
      } else if (e.type === 'bus') {
        this.burst(now, 0.7, v * 0.2, 3200, 'highpass', side, 0.15);
        this.tone(880, now + 0.75, 0.3, v * 0.04, 'sine', { pan: side });
        this.tone(660, now + 1.05, 0.45, v * 0.04, 'sine', { pan: side });
      } else if (e.type === 'siren') {
        for (let i = 0; i < 3; i++) this.tone(620, now + i * 0.7, 0.72, v * 0.05, 'square', { pan: side, cutoff: 1800, echo: 0.6, bend: i % 2 ? 0.72 : 1.45, attack: 0.08 });
      } else if (e.type === 'horn' || e.type === 'bighorn') {
        const base = e.type === 'bighorn' ? 87 : 147, long = e.type === 'bighorn' ? 2.6 : 1.4;
        for (const k of [1, 1.5, 2.01]) this.tone(base * k, now, long, v * 0.12 / k, 'sawtooth', { pan: side, cutoff: 700, echo: 0.8, attack: 0.18 });
        this.burst(now, long * 0.8, v * 0.03, 2500, 'highpass', side);
      } else if (e.type === 'pigeons') {
        for (let i = 0; i < 16; i++) this.burst(now + i * 0.055 * (1 - i / 40), 0.05, v * 0.16 * (1 - i / 20), 1400 + Math.random() * 900, 'bandpass', side);
      }
    }
  }
}
