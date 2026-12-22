import { Vector3, type PerspectiveCamera } from 'three';
import type { Settings, Quality } from '../core/Settings';
import { DEFAULT_BINDINGS } from '../core/Settings';
import type { Input } from '../core/Input';
import type { Line } from '../missions/types';
import type { Marker, MissionUI } from '../missions/MissionManager';
import { angleDiff } from '../core/math';

export interface HudState {
  hp: number; energy: number; camo: boolean; district: string; yaw: number; position: Vector3; markers: Marker[];
  tether: 'none' | 'ready' | 'on'; prompt: string; combo: number; boss: { name: string; frac: number } | null; cinematic: boolean; speed: number;
}
export interface MenuActions { play(): void; resume(): void; restart(): void; story(): void; click(): void }

const ACTION_NAMES: Record<string, string> = {
  forward: 'Вперёд', back: 'Назад', left: 'Влево', right: 'Вправо', sprint: 'Ускорение', jump: 'Прыжок / крыло', tether: 'Трос (держать)',
  zip: 'Рывок к точке', dive: 'Пикирование', interact: 'Действие / добивание', power: 'Разряд', camo: 'Маскировка', attack: 'Удар', dodge: 'Уклонение', trick: 'Трюк', pause: 'Пауза',
};

export const keyName = (code: string) =>
  ({ Mouse0: 'ЛКМ', Mouse1: 'СКМ', Mouse2: 'ПКМ', Space: 'Пробел', ShiftLeft: 'Shift', ControlLeft: 'Ctrl', Escape: 'Esc' } as Record<string, string>)[code]
  ?? code.replace(/^Key|^Digit/, '');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

export class UI implements MissionUI {
  private root = el('div');
  private hud: HTMLElement;
  private hpBar: HTMLElement;
  private enBar: HTMLElement;
  private obj: HTMLElement;
  private compass: HTMLElement;
  private district: HTMLElement;
  private reticle: HTMLElement;
  private promptEl: HTMLElement;
  private hints: HTMLElement;
  private comboEl: HTMLElement;
  private bossEl: HTMLElement;
  private sub: HTMLElement;
  private toast: HTMLElement;
  private markerPool: HTMLElement[] = [];
  private title: HTMLElement;
  private pauseEl: HTMLElement;
  private fadeEl: HTMLElement;
  private toastTimer = 0;
  private objectiveKey = '';
  private subKey = '';

  constructor(private settings: Settings, private input: Input, private actions: MenuActions) {
    this.root.id = 'ui';
    document.body.appendChild(this.root);
    this.hud = el('div', 'hud hidden', this.root);
    const bars = el('div', 'bars', this.hud);
    el('small', '', bars, 'ЗДОРОВЬЕ');
    this.hpBar = el('i', '', el('div', 'bar hp', bars));
    el('small', '', bars, 'ЗАРЯД');
    this.enBar = el('i', '', el('div', 'bar en', bars));
    this.obj = el('div', 'objective', this.hud);
    this.compass = el('div', 'compass', this.hud);
    this.district = el('div', 'district', this.hud);
    this.reticle = el('div', 'reticle', this.hud);
    this.promptEl = el('div', 'prompt hidden', this.hud);
    this.hints = el('div', 'hints', this.hud);
    this.comboEl = el('div', 'combo hidden', this.hud);
    this.bossEl = el('div', 'boss hidden', this.hud);
    this.sub = el('div', 'subtitle hidden', this.root);
    this.toast = el('div', 'toast hidden', this.root);
    el('div', 'skip', this.root, 'Пробел — пропустить');
    this.fadeEl = el('div', 'fade', this.root);

    this.title = el('div', 'screen title', this.root);
    const t = el('div', '', this.title);
    el('h1', '', t, 'The Broken<br>Dimension');
    el('h4', '', t, 'Разлом измерений');
    el('p', '', t, 'Нико Вега, крыши Бруклина и трещина в небе. Раскачивайся на тросе, бегай по стенам, бей разрядом и уходи в невидимость.');
    el('div', 'load', t, '<i></i>');

    this.pauseEl = el('div', 'screen pause hidden', this.root);
    this.renderHints();
  }

  progress(p: number) {
    const i = this.title.querySelector('.load i') as HTMLElement | null;
    if (i) i.style.width = `${Math.round(p * 100)}%`;
  }

  ready() {
    const t = this.title.firstElementChild as HTMLElement;
    this.title.querySelector('.load')?.remove();
    const go = el('button', 'btn', t, 'Играть: сюжет');
    go.id = 'btn-play';
    go.onclick = () => this.actions.story();
    const free = el('button', 'btn alt', t, 'Свободный город');
    free.id = 'btn-free';
    free.onclick = () => this.actions.play();
    el('p', '', t, '<br>Мышь — камера · ЛКМ — трос · ПКМ — рывок · Esc — меню и настройки');
  }

  error(message: string) {
    const t = this.title.firstElementChild as HTMLElement;
    el('p', '', t, `Не удалось запустить игру: ${message}`);
  }

  showGame() {
    this.title.classList.add('hidden');
    this.hud.classList.remove('hidden');
  }

  private renderHints() {
    const b = this.settings.data.bindings;
    const k = (a: string) => `<kbd>${keyName(b[a])}</kbd>`;
    this.hints.innerHTML = [
      `${k('forward')}${k('left')}${k('back')}${k('right')} движение · ${k('sprint')} ускорение`,
      `${k('tether')} трос · ${k('zip')} рывок · ${k('jump')} прыжок / крыло`,
      `${k('dive')} пике, на земле — рогатка · ${k('trick')} трюк`,
      `${k('attack')} удар · ${k('dodge')} уклонение · ${k('power')} разряд`,
      `${k('camo')} маскировка · ${k('interact')} действие · ${k('pause')} меню`,
    ].join('<br>');
  }

  pause(open: boolean) {
    this.pauseEl.classList.toggle('hidden', !open);
    if (open) this.renderPause();
  }

  private renderPause() {
    const s = this.settings.data;
    this.pauseEl.innerHTML = '';
    const panel = el('div', 'panel', this.pauseEl);
    el('h2', '', panel, 'Пауза');
    const button = (label: string, fn: () => void, alt = false) => {
      const b = el('button', alt ? 'btn alt' : 'btn', panel, label);
      b.onclick = () => { this.actions.click(); fn(); };
      return b;
    };
    button('Продолжить', () => this.actions.resume()).id = 'btn-resume';
    button('С контрольной точки', () => this.actions.restart(), true);
    button('Сюжет заново', () => this.actions.story(), true);
    const cols = el('div', 'cols', panel);
    const left = el('div', '', cols), right = el('div', '', cols);
    const row = (parent: HTMLElement, label: string, control: HTMLElement) => {
      const r = el('label', 'row', parent);
      el('span', '', r, label);
      r.appendChild(control);
    };
    const select = <T extends string>(value: T, options: [T, string][], on: (v: T) => void) => {
      const sel = el('select');
      for (const [v, label] of options) sel.add(new Option(label, v, false, v === value));
      sel.onchange = () => on(sel.value as T);
      return sel;
    };
    const range = (value: number, min: number, max: number, on: (v: number) => void) => {
      const r = el('input');
      Object.assign(r, { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(value) });
      r.oninput = () => on(Number(r.value));
      return r;
    };
    row(left, 'Качество графики', select<Quality>(s.quality, [['low', 'Низкое'], ['medium', 'Среднее'], ['high', 'Высокое']], (v) => this.settings.set('quality', v)));
    row(left, 'Чувствительность мыши', range(s.sensitivity, 0.2, 2.5, (v) => this.settings.set('sensitivity', v)));
    row(left, 'Инверсия по вертикали', select(s.invertY ? '1' : '0', [['0', 'Нет'], ['1', 'Да']], (v) => this.settings.set('invertY', v === '1')));
    row(left, 'Музыка', range(s.music, 0, 1, (v) => this.settings.set('music', v)));
    row(left, 'Эффекты', range(s.sfx, 0, 1, (v) => this.settings.set('sfx', v)));
    for (const action of Object.keys(DEFAULT_BINDINGS)) {
      if (action === 'pause') continue;
      const b = el('button', 'key', undefined, keyName(s.bindings[action]));
      b.onclick = (e) => {
        e.preventDefault();
        b.classList.add('wait');
        b.textContent = 'Нажмите…';
        // ignore the click that opened the capture
        setTimeout(() => {
          this.input.capture = (code) => {
            if (code !== 'Escape') {
              const next = { ...this.settings.data.bindings };
              const other = Object.keys(next).find((k) => next[k] === code);
              if (other) next[other] = next[action];
              next[action] = code;
              this.settings.set('bindings', next);
              this.renderHints();
            }
            this.renderPause();
          };
        }, 0);
      };
      row(right, ACTION_NAMES[action], b);
    }
    const reset = el('button', 'key', right, 'Сбросить клавиши');
    reset.onclick = () => { this.settings.set('bindings', { ...DEFAULT_BINDINGS }); this.renderHints(); this.renderPause(); };
  }

  objective(title: string, text: string, detail = '') {
    const key = `${title}|${text}|${detail}`;
    if (key === this.objectiveKey) return;
    this.objectiveKey = key;
    this.obj.innerHTML = title ? `<h3>${title}</h3><p>${text}</p><span>${detail}</span>` : '';
  }

  subtitle(line: Line | null) {
    const key = line ? line.who + line.text : '';
    if (key === this.subKey) return;
    this.subKey = key;
    this.sub.classList.toggle('hidden', !line);
    if (line) this.sub.innerHTML = `<b>${line.who}</b>${line.text}`;
  }

  banner(title: string, sub: string) {
    this.root.querySelector('.banner')?.remove();
    const b = el('div', 'banner', this.root, `<h2>${title}</h2><p>${sub}</p>`);
    setTimeout(() => b.remove(), 3100);
  }

  notify(text: string) {
    this.toast.textContent = text;
    this.toast.classList.remove('hidden');
    this.toastTimer = 2.2;
  }

  fade(on: boolean) { this.fadeEl.style.opacity = on ? '1' : '0'; }

  update(dt: number, s: HudState, camera: PerspectiveCamera) {
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toast.classList.add('hidden');
    this.root.classList.toggle('cinebars', s.cinematic);
    this.hpBar.style.transform = `scaleX(${s.hp / 100})`;
    this.enBar.style.transform = `scaleX(${s.energy / 100})`;
    const d = `${s.district}${s.camo ? ' · маскировка' : ''}${s.speed > 14 ? ` · ${Math.round(s.speed * 3.6)} км/ч` : ''}`;
    if (this.district.textContent !== d) this.district.textContent = d;
    this.reticle.className = `reticle ${s.tether === 'none' ? '' : s.tether}`;
    this.promptEl.classList.toggle('hidden', !s.prompt);
    if (s.prompt) this.promptEl.textContent = s.prompt;
    this.comboEl.classList.toggle('hidden', s.combo < 2);
    if (s.combo >= 2) this.comboEl.innerHTML = `×${s.combo}<small>КОМБО</small>`;
    this.bossEl.classList.toggle('hidden', !s.boss);
    if (s.boss) this.bossEl.innerHTML = `${s.boss.name.toUpperCase()}<div class="bar"><i style="transform:scaleX(${s.boss.frac})"></i></div>`;

    // compass: cardinal letters and goal diamonds relative to the camera yaw
    let html = '';
    const place = (bearing: number, label: string, cls = '') => {
      const off = angleDiff(s.yaw, bearing);
      if (Math.abs(off) < 1.5) html += `<b class="${cls}" style="left:${160 + off * 105}px">${label}</b>`;
    };
    for (const [bearing, label] of [[Math.PI, 'С'], [Math.PI / 2, 'В'], [0, 'Ю'], [-Math.PI / 2, 'З']] as const) place(bearing, label);
    for (const m of s.markers) if (m.kind !== 'side') place(Math.atan2(m.pos.x - s.position.x, m.pos.z - s.position.z), '◆', m.kind);
    this.compass.innerHTML = html;

    // world markers, clamped to the screen edge when off-screen
    const w = innerWidth, h = innerHeight, v = new Vector3();
    const shown = s.markers.filter((m) => m.kind !== 'side' || m.label || m.pos.distanceTo(s.position) < 90).slice(0, 14);
    shown.forEach((m, i) => {
      const e = this.markerPool[i] ?? (this.markerPool[i] = el('div', 'marker', this.hud));
      const dist = m.pos.distanceTo(s.position);
      v.copy(m.pos).applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z > 0;
      v.copy(m.pos).project(camera);
      let x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      if (behind) { x = w - x; y = h - 60; }
      x = Math.max(40, Math.min(w - 40, x));
      y = Math.max(90, Math.min(h - 60, y));
      const visible = !(m.kind === 'side' && (behind || dist > 260)) && !(m.kind === 'enemy' && dist < 14);
      e.style.display = visible ? '' : 'none';
      e.className = `marker ${m.kind}`;
      e.style.left = `${x}px`;
      e.style.top = `${y}px`;
      e.innerHTML = `${m.label ? `${m.label} · ` : ''}${Math.round(dist)} м<i></i>`;
    });
    for (let i = shown.length; i < this.markerPool.length; i++) this.markerPool[i].style.display = 'none';
  }
}
