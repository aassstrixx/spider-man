// The living city round the player: people at their spots. (Walkers, traffic
// and boats follow the real streets and water; see city/street life.)
import type { Grapple } from '../traversal/Grapple';
import type { Scene, Vector3 } from 'three';
import type { City, Spot } from './layout';
import { Crowd, lookFor, newPose, pose, type Look, type Mood } from './people';
import { Traffic } from './traffic';
import { clamp } from '../core/math';

export type CitySound = 'honk' | 'bus' | 'siren' | 'horn' | 'bighorn' | 'pigeons' | 'gasp';
/** what can be heard from where the player is */
export interface Soundscape {
  traffic: number; crowd: number; water: number; park: number;
  music: number; instrument: 'guitar' | 'sax';
  events: { type: CitySound; level: number; x: number; z: number }[];
}

const CAPACITY = 320;

export class Life {
  private crowd: Crowd;
  private near: Spot[] = [];
  private looks = new WeakMap<Spot, Look>();
  private made = 0;
  private clock = 0;
  private scan = 0;
  private count = CAPACITY;
  private pose = newPose();
  /** pedestrians flee from fights */
  panic: Vector3 | null = null;
  readonly sound: Soundscape = { traffic: 0, crowd: 0, water: 0, park: 0, music: 0, instrument: 'guitar', events: [] };
  readonly traffic = new Traffic();

  hook(grapple: Grapple) { this.traffic.hook(grapple); }

  constructor(scene: Scene, private city: City) {
    this.crowd = new Crowd(scene, CAPACITY);
  }

  setDensity(k: number) {
    this.count = Math.round(CAPACITY * k);
    this.traffic.setDensity(k);
  }

  update(dt: number, focus: Vector3) {
    this.clock += dt;
    this.traffic.update(dt, focus, { pos: focus, grounded: focus.y < 2 });
    this.sound.events.length = 0;
    for (const e of this.traffic.events) {
      const level = 1 - Math.hypot(e.x - focus.x, e.z - focus.z, focus.y) / 90;
      if (level > 0.05) this.sound.events.push({ ...e, level });
    }
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.5;
      this.near = this.city.spots.filter((s) => Math.abs(s.x - focus.x) < 110 && Math.abs(s.z - focus.z) < 110);
    }
    this.crowd.begin();
    for (const s of this.near.slice(0, this.count)) {
      let look = this.looks.get(s);
      if (!look) this.looks.set(s, (look = lookFor(1000 + this.made++)));
      const mood: Mood = s.act === 'stroll' ? 'walk' : s.act;
      const d = Math.hypot(s.x - focus.x, s.z - focus.z);
      pose(this.pose, mood, this.clock + (this.made % 97) * 1.37, clamp(Math.atan2(focus.y - 1.5, Math.max(d, 2)), -0.2, 1.3) * 0);
      this.crowd.draw(s.x, s.y, s.z, s.yaw, look, this.pose);
    }
    this.crowd.end();
    this.sound.traffic = Math.max(0, 1 - focus.y / 90);
    this.sound.crowd = Math.min(1, this.near.length / 40) * Math.max(0, 1 - focus.y / 90);
  }
}
