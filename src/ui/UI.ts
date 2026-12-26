// The whole interface: loading screen, main menu, pause, map and the HUD.
import { Vector3, type PerspectiveCamera, type WebGLRenderer } from 'three';
import type { Settings } from '../core/Settings';
import type { Input } from '../core/Input';
import type { City } from '../world/layout';
import type { Line } from '../missions/types';
import type { Marker, MissionUI } from '../missions/MissionManager';
import { angleDiff } from '../core/math';
import { formatTime, type CourseState } from '../missions/courses';
import { Minimap, type MapBuilding, type MapMark } from './Minimap';
import { paperGrain, tornEdges } from './art';
import { el, keyName } from './dom';
import { loadLettering } from './lettering';
import { LoadingScreen, type Stage } from './LoadingScreen';
import { TitleMenu } from './TitleMenu';
import { PauseMenu } from './PauseMenu';
import { WorldMap } from './WorldMap';
import { navigate } from './nav';
import { takePortraits, type Portraits } from './portrait';
import type { SheetHooks } from './SettingsSheet';

export { keyName };

export interface HudState {
  hp: number; energy: number; camo: boolean; district: string; yaw: number; position: Vector3; markers: Marker[];
  tether: 'far' | 'zip' | 'ready' | 'on' | 'none'; hook: Vector3 | null; prompt: string; combo: number; boss: { name: string; frac: number } | null; cinematic: boolean; speed: number;
  heroYaw: number; course: CourseState | null;
}
export interface MenuActions {
  play(): void; resume(): void; pause(): void; restart(): void; story(): void; click(): void;
  course(id: string): void; freeRoam(): void; courses(): { id: string; name: string; best: number | null }[];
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
  private hookMark: HTMLElement;
  private promptEl: HTMLElement;
  private hints: HTMLElement;
  private comboEl: HTMLElement;
  private bossEl: HTMLElement;
  private sub: HTMLElement;
  private toast: HTMLElement;
  private markerPool: HTMLElement[] = [];
  private loading: LoadingScreen;
  private title: TitleMenu;
  private pauseMenu: PauseMenu;
  private map: WorldMap;
  private fadeEl: HTMLElement;
  private toastTimer = 0;
  private objectiveKey = '';
  private subKey = '';
  private promptKey = '';
  private minimap: Minimap;
  private courseEl: HTMLElement;
  private courseInfo: HTMLElement;
  private arrowEl: HTMLElement;
  private countEl: HTMLElement;
  private courseKey = '';
  private portraitSet: Portraits = {};
  /** interface pixels to a design pixel: the whole layout scales with the window */
  private unit = 1;
  /** what the HUD last showed, for the map and the pause menu */
  private last: { position: Vector3; heading: number; district: string; markers: Marker[] } = { position: new Vector3(), heading: 0, district: '', markers: [] };
  private waypoint: { x: number; z: number } | null = null;
  private mapFromGame = false;

  constructor(private settings: Settings, private input: Input, private actions: MenuActions) {
    this.root.id = 'ui';
    document.body.appendChild(this.root);
    paperGrain();
    tornEdges();
    void loadLettering();

    this.hud = el('div', 'hud hidden', this.root);
    const bars = el('div', 'bars', this.hud);
    el('div', 'crest', bars, '<svg viewBox="0 0 40 46" aria-hidden="true"><path d="M20 2L38 12v22L20 44 2 34V12z"/><path class="split" d="M24 4l-9 16 9 5-10 19"/></svg>');
    const hp = el('div', 'gauge hp', bars), en = el('div', 'gauge en', bars);
    el('small', '', hp, 'Здоровье');
    this.hpBar = el('i', '', el('div', 'bar', hp));
    el('small', '', en, 'Заряд');
    this.enBar = el('i', '', el('div', 'bar', en));
    this.obj = el('div', 'objective', this.hud);
    this.compass = el('div', 'compass', this.hud);
    this.district = el('div', 'district', this.hud);
    this.reticle = el('div', 'reticle', this.hud);
    this.hookMark = el('div', 'hookmark hidden', this.hud);
    this.promptEl = el('div', 'prompt hidden', this.hud);
    this.hints = el('div', 'hints', this.hud);
    this.comboEl = el('div', 'combo hidden', this.hud);
    this.bossEl = el('div', 'boss hidden', this.hud);
    this.minimap = new Minimap(el('div', 'radar', this.hud));
    this.courseEl = el('div', 'course hidden', this.hud);
    this.courseInfo = el('div', 'course-info', this.courseEl);
    this.arrowEl = el('div', 'course-arrow', this.courseEl, '<i></i><b></b>');
    this.countEl = el('div', 'countdown hidden', this.hud);
    this.sub = el('div', 'subtitle hidden', this.root);
    this.toast = el('div', 'toast hidden', this.root);
    el('div', 'skip', this.root, `<kbd>Пробел</kbd> пропустить`);
    this.fadeEl = el('div', 'fade', this.root);

    const hooks: SheetHooks = { click: () => actions.click(), keysChanged: () => this.renderHints(), portraits: () => this.portraitSet };
    this.title = new TitleMenu(this.root, settings, input, actions, hooks);
    this.pauseMenu = new PauseMenu(this.root, settings, input, actions, hooks);
    this.map = new WorldMap(this.root, settings, {
      close: () => this.closeMap(),
      click: () => actions.click(),
      waypoint: (at) => { this.waypoint = at; },
    });
    this.loading = new LoadingScreen(this.root, settings);
    document.getElementById('boot')?.remove();

    this.renderHints();
    this.resize();
    addEventListener('resize', () => this.resize());
    // ahead of the game's own listeners, so that a key spent on a menu goes no further
    addEventListener('keydown', (e) => this.key(e), true);
  }

  // ---- start-up

  /** a stage of start-up begins; resolves once the screen has had a chance to show it */
  stage(id: Stage): Promise<void> {
    this.loading.stage(id);
    return new Promise((done) => {
      requestAnimationFrame(() => setTimeout(done, 0));
      // no frames come while the page is hidden
      setTimeout(done, 120);
    });
  }

  /** how far through the current stage, 0..1 */
  progress(p: number) { this.loading.set(p); }

  /** the models are in: take the hero's pictures for the loading screen and the guide */
  portraits(renderer: WebGLRenderer) {
    this.portraitSet = takePortraits(renderer);
    if (this.portraitSet.swing) this.loading.hero(this.portraitSet.swing, this.portraitSet.hand);
  }

  ready() {
    this.loading.done();
    this.title.show();
  }

  error(message: string) { this.loading.fail(message); }

  /** the buildings the minimap is drawn from */
  setMap(buildings: MapBuilding[]) { this.minimap.build(buildings); }

  /** the city the full map is drawn from */
  setWorld(city: City) { this.map.setCity(city); }

  // ---- screens

  showGame() {
    const fresh = this.title.visible;
    this.title.hide();
    this.map.hide();
    this.waypoint = null;
    (document.activeElement as HTMLElement | null)?.blur();
    this.hud.classList.remove('hidden');
    if (fresh) {
      // a page of ink swept away
      const wipe = el('div', 'wipe', this.root);
      setTimeout(() => wipe.remove(), 800);
    }
  }

  pause(open: boolean) {
    if (open) {
      const where = [this.last.district, this.obj.querySelector('p')?.textContent].filter(Boolean).join(' — ');
      this.pauseMenu.show(where, () => this.openMap(false));
    } else {
      this.map.hide();
      this.pauseMenu.hide();
      // the pointer moved about the menu; that must not turn the camera
      this.input.consumeMouse();
    }
    this.root.classList.toggle('paused', open);
  }

  private openMap(fromGame: boolean) {
    this.mapFromGame = fromGame;
    this.actions.click();
    (document.activeElement as HTMLElement | null)?.blur();
    this.map.show({ hero: this.last.position, heading: this.last.heading, district: this.last.district, markers: this.last.markers, waypoint: this.waypoint });
  }

  private closeMap() {
    this.map.hide();
    if (this.mapFromGame) this.actions.resume();
  }

  private key(e: KeyboardEvent) {
    const used = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    // a new key for an action: it is for the settings page alone
    if (this.input.capture) {
      used();
      if (e.repeat) return;
      const take = this.input.capture;
      this.input.capture = null;
      take(e.code);
      return;
    }
    const map = e.code === this.settings.data.bindings.map;
    if (this.map.open) { used(); this.map.key(e); return; }
    const playing = !this.title.visible && !this.pauseMenu.visible && !this.hud.classList.contains('hidden');
    if (map && playing) {
      used();
      if (e.repeat) return;
      this.actions.pause();
      this.openMap(true);
      return;
    }
    if (map && this.pauseMenu.visible) { used(); if (!e.repeat) this.openMap(false); return; }
    const menu = this.pauseMenu.visible ? this.pauseMenu.root : this.title.visible ? this.title.root : null;
    if (!menu) return;
    // leave the browser's own tabbing, which the game's input would otherwise cancel
    if (e.code === 'Tab') { e.stopImmediatePropagation(); return; }
    if (this.title.visible && (e.code === 'Escape' || e.code === 'Backspace') && this.title.back()) { used(); return; }
    if (navigate(e, menu)) used();
  }

  private resize() {
    this.unit = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    // keep the small map sharp at any size
    const canvas = this.hud.querySelector<HTMLCanvasElement>('canvas.minimap');
    if (!canvas) return;
    const k = Math.min(4, this.unit * Math.min(devicePixelRatio, 2));
    canvas.width = canvas.height = Math.round(172 * k);
    canvas.getContext('2d')?.setTransform(k, 0, 0, k, 0, 0);
  }

  private renderHints() {
    const b = this.settings.data.bindings;
    const k = (a: string) => `<kbd>${keyName(b[a])}</kbd>`;
    this.hints.innerHTML = [
      `${k('tether')} держать — герой летит сам · ${k('zip')} рывок`,
      `${k('forward')}${k('left')}${k('back')}${k('right')} куда лететь и ползти`,
      `${k('jump')} прыжок или соскочить · ${k('dive')} пике / рогатка`,
      `${k('attack')} удар · ${k('dodge')} уклонение · ${k('power')} разряд`,
      `${k('camo')} маскировка · ${k('interact')} действие`,
      `${k('map')} карта · ${k('pause')} меню и трассы`,
    ].map((line) => `<p>${line}</p>`).join('');
  }

  // ---- words on the screen

  objective(title: string, text: string, detail = '') {
    const key = `${title}|${text}|${detail}`;
    if (key === this.objectiveKey) return;
    this.objectiveKey = key;
    this.obj.innerHTML = title ? `<h3>${title}</h3><p>${text}</p>${detail ? `<span>${detail}</span>` : ''}` : '';
  }

  subtitle(line: Line | null) {
    const key = line ? line.who + line.text : '';
    if (key === this.subKey) return;
    this.subKey = key;
    this.sub.classList.toggle('hidden', !line);
    if (line) this.sub.innerHTML = `<b>${line.who}</b><p>${line.text}</p>`;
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
    const count = c.countdown > 0 ? String(Math.ceil(c.countdown / 0.8)) : 'ПОЛЁТ';
    if (this.countEl.textContent !== count) this.countEl.textContent = count;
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
    this.hpBar.parentElement!.parentElement!.classList.toggle('low', s.hp < 30);
    this.last = { position: s.position, heading: s.heroYaw, district: s.district, markers: s.markers };
    if (this.waypoint && Math.hypot(this.waypoint.x - s.position.x, this.waypoint.z - s.position.z) < 14) {
      this.waypoint = null;
      this.notify('Вы у метки');
    }
    const way = this.waypoint ? { pos: new Vector3(this.waypoint.x, Math.max(2, s.position.y), this.waypoint.z), kind: 'way' as const, label: 'Метка' } : null;
    const marks: MapMark[] = way ? [...s.markers, way] : s.markers;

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
    if (s.prompt !== this.promptKey) {
      this.promptKey = s.prompt;
      const parts = /^(\S{1,6}) — (.+)$/.exec(s.prompt);
      this.promptEl.innerHTML = parts ? `<kbd>${parts[1]}</kbd> ${parts[2]}` : s.prompt;
    }
    this.comboEl.classList.toggle('hidden', s.combo < 2);
    if (s.combo >= 2) {
      const html = `×${s.combo}<small>комбо</small>`;
      if (this.comboEl.dataset.n !== String(s.combo)) { this.comboEl.dataset.n = String(s.combo); this.comboEl.innerHTML = html; }
    }
    this.bossEl.classList.toggle('hidden', !s.boss);
    if (s.boss) {
      if (this.bossEl.dataset.name !== s.boss.name) { this.bossEl.dataset.name = s.boss.name; this.bossEl.innerHTML = `<b>${s.boss.name}</b><div class="bar"><i></i></div>`; }
      (this.bossEl.querySelector('i') as HTMLElement).style.transform = `scaleX(${s.boss.frac})`;
    }

    // compass: cardinal letters and goal diamonds relative to the camera yaw
    let html = '';
    const place = (bearing: number, label: string, cls = '') => {
      const off = angleDiff(s.yaw, bearing);
      if (Math.abs(off) < 1.5) html += `<b class="${cls}" style="left:${50 + off * 32.8}%">${label}</b>`;
    };
    for (const [bearing, label] of [[Math.PI, 'С'], [Math.PI / 2, 'В'], [0, 'Ю'], [-Math.PI / 2, 'З']] as const) place(bearing, label);
    for (const m of marks) if (m.kind !== 'side') place(Math.atan2(m.pos.x - s.position.x, m.pos.z - s.position.z), '◆', m.kind);
    this.compass.innerHTML = html;
    this.course(s, camera);
    const ring = s.course && !s.course.finished ? [{ pos: s.course.target, kind: 'ring' as const, label: '' }, ...(way ? [way] : [])] : marks;
    this.minimap.draw(dt, s.position, s.yaw, s.heroYaw, ring);

    // world markers, clamped to the screen edge when off-screen
    const w = innerWidth, h = innerHeight, v = new Vector3(), u = this.unit;
    const shown = s.markers.filter((m) => m.kind !== 'side' || m.label || m.pos.distanceTo(s.position) < 90).slice(0, 14) as MapMark[];
    if (way) shown.push(way);
    shown.forEach((m, i) => {
      const e = this.markerPool[i] ?? (this.markerPool[i] = el('div', 'marker', this.hud));
      const dist = m.pos.distanceTo(s.position);
      v.copy(m.pos).applyMatrix4(camera.matrixWorldInverse);
      const behind = v.z > 0;
      v.copy(m.pos).project(camera);
      let x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
      // kept clear of the gauges along the bottom
      if (behind) { x = w - x; y = h - 120 * u; }
      x = Math.max(40 * u, Math.min(w - 40 * u, x));
      y = Math.max(90 * u, Math.min(h - 120 * u, y));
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
