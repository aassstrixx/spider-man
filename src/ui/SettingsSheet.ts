// The settings page, the same one in the main menu and in the pause menu. All of
// its sections are on one scrolling sheet; the tabs jump between them.
import type { Input } from '../core/Input';
import type { Settings, Quality, Comic, HeroMotion } from '../core/Settings';
import { DEFAULT_BINDINGS } from '../core/Settings';
import { sky, TIME_NAMES, WEATHER_NAMES } from '../world/sky';
import { isFullscreen, onFullscreen, setFullscreen } from '../desktop/bridge';
import { ACTION_NAMES, button, el, keyName } from './dom';
import { guide } from './guide';
import type { Portraits } from './portrait';

export interface SheetHooks { click(): void; keysChanged(): void; portraits(): Portraits }

const TABS = [['picture', 'Картинка'], ['world', 'Мир'], ['sound', 'Звук и мышь'], ['keys', 'Клавиши'], ['guide', 'Как играть']] as const;
export type SectionId = (typeof TABS)[number][0];

let watchFull: ((on: boolean) => void) | null = null;
let watching = false;

export class SettingsSheet {
  readonly root: HTMLElement;
  private body: HTMLElement;
  private sections = new Map<SectionId, HTMLElement>();
  private tabs = new Map<SectionId, HTMLButtonElement>();
  private keys = new Map<string, HTMLButtonElement>();
  private capturedAt = 0;

  constructor(parent: Element, private settings: Settings, private input: Input, private hooks: SheetHooks) {
    this.root = el('section', 'sheet', parent);
    this.root.dataset.zone = 'sheet';
    const nav = el('div', 'tabs', this.root);
    this.body = el('div', 'sheet-body', this.root);
    for (const [id, name] of TABS) {
      this.tabs.set(id, button('tab', nav, name, () => { hooks.click(); this.go(id, true); }));
      const s = el('div', `section section-${id}`, this.body);
      el('h3', '', s, name);
      this.sections.set(id, s);
    }
    this.body.addEventListener('scroll', () => this.spy(), { passive: true });
    this.picture(this.sections.get('picture')!);
    this.world(this.sections.get('world')!);
    this.sound(this.sections.get('sound')!);
    this.bindings(this.sections.get('keys')!);
    guide(this.sections.get('guide')!, settings, hooks.portraits());
    this.mark('picture');
  }

  /** bring a section to the top */
  go(id: SectionId, smooth = false) {
    this.body.scrollTo({ top: this.sections.get(id)!.offsetTop, behavior: smooth ? 'smooth' : 'auto' });
    this.mark(id);
  }

  private mark(id: SectionId) {
    for (const [k, t] of this.tabs) t.classList.toggle('on', k === id);
  }

  private spy() {
    const at = this.body.scrollTop + this.body.clientHeight * 0.3;
    const end = this.body.scrollTop + this.body.clientHeight >= this.body.scrollHeight - 4;
    let id: SectionId = 'picture';
    for (const [k, s] of this.sections) if (s.offsetTop <= at || end) id = k;
    this.mark(id);
  }

  private row(parent: Element, label: string) {
    const r = el('div', 'row', parent);
    el('span', '', r, label);
    return r;
  }

  /** a choice stepped through with arrows: left and right keys, or a click */
  private choice<T extends string>(parent: Element, label: string, value: T, options: readonly (readonly [T, string])[], on: (v: T) => void) {
    const box = el('div', 'stepper', this.row(parent, label));
    box.tabIndex = 0;
    box.setAttribute('role', 'spinbutton');
    box.setAttribute('aria-label', label);
    let at = Math.max(0, options.findIndex((o) => o[0] === value));
    const prev = button('arrow', box, '‹', () => step(-1));
    const out = el('output', '', box);
    const next = button('arrow', box, '›', () => step(1));
    prev.tabIndex = next.tabIndex = -1;
    const pips = el('i', 'pips', box, options.map(() => '<b></b>').join(''));
    const show = () => {
      out.textContent = options[at][1];
      box.setAttribute('aria-valuetext', options[at][1]);
      [...pips.children].forEach((p, i) => p.classList.toggle('on', i === at));
    };
    const step = (d: number) => {
      at = (at + d + options.length) % options.length;
      show();
      this.hooks.click();
      on(options[at][0]);
    };
    box.addEventListener('keydown', (e) => {
      const d = e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'Enter' || e.code === 'Space' ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      step(d);
    });
    show();
    return { set: (v: T) => { at = Math.max(0, options.findIndex((o) => o[0] === v)); show(); } };
  }

  private slider(parent: Element, label: string, value: number, min: number, max: number, on: (v: number) => void) {
    const box = el('div', 'slider', this.row(parent, label));
    const r = el('input', '', box), out = el('output', '', box);
    Object.assign(r, { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(value) });
    r.setAttribute('aria-label', label);
    const show = () => {
      out.textContent = `${Math.round(Number(r.value) * 100)}%`;
      r.style.setProperty('--fill', `${((Number(r.value) - min) / (max - min)) * 100}%`);
    };
    r.oninput = () => { show(); on(Number(r.value)); };
    show();
  }

  private picture(s: Element) {
    const set = this.settings, d = set.data;
    this.choice<Quality>(s, 'Качество графики', d.quality, [['low', 'Низкое'], ['medium', 'Среднее'], ['high', 'Высокое']], (v) => set.set('quality', v));
    this.choice<Comic>(s, 'Стиль картинки', d.comic, [['full', 'Комикс'], ['light', 'Комикс + реализм'], ['off', 'Реализм']], (v) => set.set('comic', v));
    this.choice<HeroMotion>(s, 'Анимация героя', d.motion, [['film', 'Как в мультфильме'], ['smooth', 'Плавная']], (v) => set.set('motion', v));
    const full = this.choice<'0' | '1'>(s, 'Полный экран', '0', [['0', 'Нет'], ['1', 'Да']], (v) => setFullscreen(v === '1'));
    watchFull = (on) => full.set(on ? '1' : '0');
    if (!watching) { watching = true; onFullscreen((on) => watchFull?.(on)); }
    void isFullscreen().then((on) => full.set(on ? '1' : '0'));
  }

  private world(s: Element) {
    this.choice(s, 'Время суток', sky.time, TIME_NAMES, (v) => sky.setTime(v));
    this.choice(s, 'Погода', sky.choice, WEATHER_NAMES, (v) => sky.setWeather(v));
  }

  private sound(s: Element) {
    const set = this.settings, d = set.data;
    this.slider(s, 'Музыка', d.music, 0, 1, (v) => set.set('music', v));
    this.slider(s, 'Эффекты', d.sfx, 0, 1, (v) => set.set('sfx', v));
    this.slider(s, 'Чувствительность мыши', d.sensitivity, 0.2, 2.5, (v) => set.set('sensitivity', v));
    this.choice<'0' | '1'>(s, 'Инверсия по вертикали', d.invertY ? '1' : '0', [['0', 'Нет'], ['1', 'Да']], (v) => set.set('invertY', v === '1'));
  }

  private showKeys() {
    for (const [action, b] of this.keys) {
      b.classList.remove('wait');
      b.textContent = keyName(this.settings.data.bindings[action]);
    }
  }

  private bindings(s: Element) {
    el('p', 'hint', s, 'Нажмите на кнопку, затем новую клавишу или кнопку мыши. Esc — отмена.');
    const grid = el('div', 'keys-grid', s);
    for (const action of Object.keys(DEFAULT_BINDINGS)) {
      if (action === 'pause') continue;
      const b = button('key', this.row(grid, ACTION_NAMES[action]), '', () => this.capture(action, b));
      this.keys.set(action, b);
    }
    button('key reset', s, 'Сбросить клавиши', () => {
      this.hooks.click();
      this.input.capture = null;
      this.settings.set('bindings', { ...DEFAULT_BINDINGS });
      this.showKeys();
      this.hooks.keysChanged();
    });
    this.showKeys();
  }

  private capture(action: string, b: HTMLButtonElement) {
    if (performance.now() - this.capturedAt < 300) return;
    this.input.capture = null;
    this.showKeys();
    b.classList.add('wait');
    b.textContent = 'Нажмите…';
    // ignore the click that opened the capture
    setTimeout(() => {
      this.input.capture = (code) => {
        // a mouse button that was caught also ends in a click, which must not start over
        if (code.startsWith('Mouse')) this.capturedAt = performance.now();
        if (code !== 'Escape' && code !== this.settings.data.bindings.pause) {
          const next = { ...this.settings.data.bindings };
          const other = Object.keys(next).find((k) => next[k] === code);
          if (other) next[other] = next[action];
          next[action] = code;
          this.settings.set('bindings', next);
          this.hooks.keysChanged();
        }
        this.showKeys();
      };
    }, 0);
  }

  destroy() {
    this.input.capture = null;
    watchFull = null;
    this.root.remove();
  }
}
