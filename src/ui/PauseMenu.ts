// The pause menu: what to do next on the left, the settings sheet on the right.
import type { Input } from '../core/Input';
import type { Settings } from '../core/Settings';
import { formatTime } from '../missions/courses';
import { desktop } from '../desktop/bridge';
import { sign } from './emblem';
import { button, el, keyName } from './dom';
import { focusFirst } from './nav';
import { SettingsSheet, type SheetHooks } from './SettingsSheet';
import type { MenuActions } from './UI';

export class PauseMenu {
  readonly root: HTMLElement;
  private sheet: SettingsSheet | null = null;

  constructor(parent: Element, private settings: Settings, private input: Input, private actions: MenuActions, private hooks: SheetHooks) {
    this.root = el('div', 'screen pause hidden', parent);
  }

  get visible() { return !this.root.classList.contains('hidden'); }

  /** `where` says where the hero is and what he is about; `openMap` shows the city map over this menu */
  show(where: string, openMap: () => void) {
    this.hide();
    this.root.classList.remove('hidden');
    el('div', 'veil', this.root);
    const nav = el('aside', 'pause-nav', this.root);
    nav.dataset.zone = 'nav';
    el('h2', '', nav, `${sign()}<span>Пауза</span>`);
    el('p', 'where', nav, where);
    const item = (label: string, fn: () => void, cls = '') => {
      const b = button(`item ${cls}`, nav, `<b>${label}</b>`, () => { this.actions.click(); fn(); });
      b.addEventListener('pointerenter', () => b.focus({ preventScroll: true }));
      return b;
    };
    item('Продолжить', () => this.actions.resume(), 'primary').id = 'btn-resume';
    item(`Карта <kbd>${keyName(this.settings.data.bindings.map)}</kbd>`, openMap).id = 'btn-map';
    item('С контрольной точки', () => this.actions.restart());
    item('Сюжет заново', () => this.actions.story());
    item('Свободный полёт', () => this.actions.freeRoam());
    if (desktop) item('Выйти из игры', () => desktop!.quit()).id = 'btn-exit';
    const tracks = el('div', 'tracks', nav);
    el('small', '', tracks, 'Трассы на время');
    for (const c of this.actions.courses()) {
      const b = button('track-row', tracks, `<span>${c.name}</span><time>${c.best === null ? '—' : formatTime(c.best)}</time>`, () => { this.actions.click(); this.actions.course(c.id); });
      b.dataset.course = c.id;
    }
    this.sheet = new SettingsSheet(this.root, this.settings, this.input, this.hooks);
    el('div', 'legend', this.root, '<span><kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd> выбор</span><span><kbd>Enter</kbd> принять</span><span><kbd>Esc</kbd> в игру</span>');
    focusFirst(nav);
  }

  hide() {
    this.sheet?.destroy();
    this.sheet = null;
    this.root.innerHTML = '';
    this.root.classList.add('hidden');
  }
}
