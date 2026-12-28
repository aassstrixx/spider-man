export type Quality = 'low' | 'medium' | 'high';
export type Comic = 'off' | 'light' | 'full';
export type HeroMotion = 'film' | 'smooth';

export interface SettingsData {
  quality: Quality;
  /** the style of the picture: 'full' the drawn page, 'light' comic and realism, 'off' realism */
  comic: Comic;
  /** how the hero moves: 'film' drawn like a cartoon figure, 'smooth' on every frame */
  motion: HeroMotion;
  /** which defaults these settings were saved under */
  rev: number;
  sensitivity: number;
  invertY: boolean;
  music: number;
  sfx: number;
  bindings: Record<string, string>;
}

export const DEFAULT_BINDINGS: Record<string, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  sprint: 'ShiftLeft', jump: 'Space', tether: 'Mouse0', zip: 'Mouse2', dive: 'ControlLeft',
  interact: 'KeyE', power: 'KeyQ', camo: 'KeyC', attack: 'KeyF', dodge: 'KeyV', trick: 'KeyR', stunt: 'KeyX', restart: 'KeyT', map: 'KeyM', pause: 'Escape',
};

const KEY = 'broken-dimension.settings.v1';
const DEFAULTS: SettingsData = {
  quality: 'medium', comic: 'light', motion: 'film', rev: 2, sensitivity: 1, invertY: false, music: 0.5, sfx: 0.8,
  bindings: { ...DEFAULT_BINDINGS },
};

export class Settings {
  data: SettingsData;
  private listeners: (() => void)[] = [];

  constructor() {
    let saved: Partial<SettingsData> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { /* storage may be unavailable */ }
    // (the default look changed to comic and realism: settings saved before that carry the old one)
    if (Object.keys(saved).length && (saved.rev ?? 1) < 2) delete saved.comic;
    // (the animated film was a style of its own for a while; it is part of 'light' now)
    if ((saved.comic as string) === 'toon') saved.comic = 'light';
    this.data = { ...DEFAULTS, ...saved, rev: 2, bindings: { ...DEFAULT_BINDINGS, ...(saved.bindings ?? {}) } };
  }

  set<K extends keyof SettingsData>(k: K, v: SettingsData[K]) {
    this.data[k] = v;
    this.save();
    for (const l of this.listeners) l();
  }
  onChange(fn: () => void) { this.listeners.push(fn); }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
  }
}
