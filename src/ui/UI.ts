import { Vector3, type PerspectiveCamera } from 'three';
import { sky, TIME_NAMES, WEATHER_NAMES, type TimeChoice, type WeatherChoice } from '../world/sky';
import type { Settings, Quality, Comic } from '../core/Settings';
import { DEFAULT_BINDINGS } from '../core/Settings';
import type { Input } from '../core/Input';
import type { Line } from '../missions/types';
import type { Marker, MissionUI } from '../missions/MissionManager';
import { angleDiff } from '../core/math';
import { formatTime, type CourseState } from '../missions/courses';
import { Minimap, type MapBuilding } from './Minimap';

export interface HudState {
  hp: number; energy: number; camo: boolean; district: string; yaw: number; position: Vector3; markers: Marker[];
  tether: 'far' | 'zip' | 'ready' | 'on' | 'none'; hook: Vector3 | null; prompt: string; combo: number; boss: { name: string; frac: number } | null; cinematic: boolean; speed: number;
  heroYaw: number; course: CourseState | null;
}
export interface MenuActions {
  play(): void; resume(): void; restart(): void; story(): void; click(): void;
  course(id: string): void; freeRoam(): void; courses(): { id: string; name: string; best: number | null }[];
}

const ACTION_NAMES: Record<string, string> = {
  forward: 'Вперёд', back: 'Назад', left: 'Влево', right: 'Вправо', sprint: 'Бег / вверх по стене', jump: 'Прыжок / отскок / крыло', tether: 'Трос (держать)',
  zip: 'Рывок к точке', dive: 'Пикирование', interact: 'Действие / добивание', power: 'Разряд', camo: 'Маскировка', attack: 'Удар', dodge: 'Уклонение', trick: 'Трюк', restart: 'Трасса заново', pause: 'Пауза',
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
  private hookMark!: HTMLElement;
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
  private minimap: Minimap;
  private courseEl: HTMLElement;
  private courseInfo: HTMLElement;
  private arrowEl: HTMLElement;
  private countEl: HTMLElement;
  private courseKey = '';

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
    this.hookMark = el('div', 'hookmark hidden', this.hud);
    this.promptEl = el('div', 'prompt hidden', this.hud);
    this.hints = el('div', 'hints', this.hud);
    this.comboEl = el('div', 'combo hidden', this.hud);
    this.bossEl = el('div', 'boss hidden', this.hud);
    this.minimap = new Minimap(this.hud);
    this.courseEl = el('div', 'course hidden', this.hud);
    this.courseInfo = el('div', 'course-info', this.courseEl);
    this.arrowEl = el('div', 'course-arrow', this.courseEl, '<i></i><b></b>');
    this.countEl = el('div', 'countdown hidden', this.hud);
    this.sub = el('div', 'subtitle hidden', this.root);
    this.toast = el('div', 'toast hidden', this.root);
    el('div', 'skip', this.root, 'Пробел — пропустить');
    this.fadeEl = el('div', 'fade', this.root);

    this.title = el('div', 'screen title', this.root);
    const t = el('div', '', this.title);
    el('h1', '', t, 'The Broken<br>Dimension');
    el('h4', '', t, 'Разлом измерений');
    el('p', '', t, 'Нико Вега, крыши большого города и трещина в небе. Раскачивайся на тросе, ползай по стенам, бей разрядом и уходи в невидимость.');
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
    const timed = el('button', 'btn alt', t, 'Трассы на время');
    timed.id = 'btn-course';
    timed.onclick = () => this.actions.course(this.actions.courses()[0].id);
    el('p', '', t, '<br>Мышь — камера · ЛКМ — трос · ПКМ — рывок · Esc — меню и настройки');
  }

  error(message: string) {
    const t = this.title.firstElementChild as HTMLElement;
    el('p', '', t, `Не удалось запустить игру: ${message}`);
  }

  /** the buildings the minimap is drawn from */
  setMap(buildings: MapBuilding[]) { this.minimap.build(buildings); }

  showGame() {
    this.title.classList.add('hidden');
    this.hud.classList.remove('hidden');
  }

  private renderHints() {
    const b = this.settings.data.bindings;
    const k = (a: string) => `<kbd>${keyName(b[a])}</kbd>`;
    this.hints.innerHTML = [
      `${k('tether')} держать — герой летит сам · ${k('zip')} рывок`,
      `${k('forward')}${k('left')}${k('back')}${k('right')} куда лететь и ползти`,
      `Стены, трюки, уступы — сами`,
      `${k('jump')} прыжок или соскочить · ${k('dive')} пике / рогатка`,
      `${k('attack')} удар · ${k('dodge')} уклонение · ${k('power')} разряд`,
      `${k('camo')} маскировка · ${k('interact')} действие · ${k('pause')} меню и трассы`,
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
    button('Свободный полёт', () => this.actions.freeRoam(), true);
    const tracks = el('div', 'tracks', panel);
    el('small', '', tracks, 'ТРАССЫ НА ВРЕМЯ');
    for (const c of this.actions.courses()) {
      const b = el('button', 'key', tracks, `${c.name} · ${c.best === null ? '—' : formatTime(c.best)}`);
      b.dataset.course = c.id;
      b.onclick = () => { this.actions.click(); this.actions.course(c.id); };
    }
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
    row(left, 'Комикс-стиль', select<Comic>(s.comic, [['full', 'Полный'], ['light', 'Мягкий'], ['off', 'Выключен']], (v) => this.settings.set('comic', v)));
    row(left, 'Время суток', select<TimeChoice>(sky.time, TIME_NAMES, (v) => sky.setTime(v)));
    row(left, 'Погода', select<WeatherChoice>(sky.choice, WEATHER_NAMES, (v) => sky.setWeather(v)));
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

  private course(s: HudState, camera: PerspectiveCamera) {
    const c = s.course;
    this.courseEl.classList.toggle('hidden', !c);
    this.countEl.classList.toggle('hidden', !c || (c.countdown <= 0 && c.time > 0.8) || c.finished);
    if (!c) return;
    this.countEl.textContent = c.countdown > 0 ? String(Math.ceil(c.countdown / 0.8)) : 'ПОЛЁТ';
    const restart = keyName(this.settings.data.bindings.restart);
    const key = `${c.name}|${c.index}|${c.finished}`;
    if (key !== this.courseKey) {
      this.courseKey = key;
      this.courseInfo.innerHTML = `<small>${c.name}</small><strong></strong><span></span>`;
    }
    this.courseInfo.children[1].textContent = formatTime(c.time);
    this.courseInfo.children[2].textContent = c.finished
      ? `${c.record ? 'Новый рекорд!' : `Лучшее ${formatTime(c.best!)}`} · ${restart} — ещё раз`
      : `Кольцо ${c.index + 1} из ${c.total}${c.best === null ? '' : ` · лучшее ${formatTime(c.best)}`} · ${restart} — заново`;

    // the arrow turns towards the next ring relative to where the camera looks
    this.arrowEl.style.visibility = c.finished ? 'hidden' : 'visible';
    const off = angleDiff(s.yaw, Math.atan2(c.target.x - s.position.x, c.target.z - s.position.z));
    (this.arrowEl.firstElementChild as HTMLElement).style.transform = `rotate(${off}rad)`;
    const rise = c.target.y - s.position.y;
    const behind = c.target.clone().applyMatrix4(camera.matrixWorldInverse).z > 0;
    (this.arrowEl.lastElementChild as HTMLElement).textContent =
      `${Math.round(c.target.distanceTo(s.position))} м${rise > 8 ? ' · выше' : rise < -8 ? ' · ниже' : ''}${behind ? ' · сзади' : ''}`;
  }

  update(dt: number, s: HudState, camera: PerspectiveCamera) {
    if (this.toastTimer > 0 && (this.toastTimer -= dt) <= 0) this.toast.classList.add('hidden');
    this.root.classList.toggle('cinebars', s.cinematic);
    this.hpBar.style.transform = `scaleX(${s.hp / 100})`;
    this.enBar.style.transform = `scaleX(${s.energy / 100})`;
    const d = `${s.district}${s.camo ? ' · маскировка' : ''}${s.speed > 14 ? ` · ${Math.round(s.speed * 3.6)} км/ч` : ''}`;
    if (this.district.textContent !== d) this.district.textContent = d;
    this.reticle.className = `reticle ${s.tether}`;
    // a ring on the very spot the line would take
    const spot = s.tether !== 'on' && !s.cinematic ? s.hook : null;
    this.hookMark.classList.toggle('hidden', !spot);
    if (spot) {
      const at = spot.clone().project(camera);
      this.hookMark.className = `hookmark ${s.tether}`;
      this.hookMark.style.left = `${(at.x * 0.5 + 0.5) * innerWidth}px`;
      this.hookMark.style.top = `${(-at.y * 0.5 + 0.5) * innerHeight}px`;
      this.hookMark.textContent = `${Math.round(spot.distanceTo(s.position))} м`;
    }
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
    this.course(s, camera);
    this.minimap.draw(dt, s.position, s.yaw, s.heroYaw, s.course && !s.course.finished ? [{ pos: s.course.target, kind: 'ring', label: '' }] : s.markers);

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
