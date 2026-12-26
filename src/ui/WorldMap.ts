// The full-screen city map. North is up. Drag or the arrow keys move it, the
// wheel or + and - zoom, a click drops a waypoint. It is drawn afresh only when
// something on it changes, as the game stands still while it is open.
import type { Vector3 } from 'three';
import type { City } from '../world/layout';
import type { Settings } from '../core/Settings';
import type { Marker } from '../missions/MissionManager';
import { FONT_FAMILY } from './lettering';
import { COURSE_LINES, mapSource, type MapSource } from './mapData';
import { button, el, keyName } from './dom';
import { printMarks } from './art';

export interface MapState { hero: Vector3; heading: number; district: string; markers: Marker[]; waypoint: { x: number; z: number } | null }
export interface MapHooks { close(): void; click(): void; waypoint(at: { x: number; z: number } | null): void }

const INK = '#170d2b', PAPER = '#fff1dc';
const COURSE_COLOURS = ['#ffb648', '#46d9ee', '#ff5a9a', '#86f0dc'];
const WATER_STEP = 4;

export class WorldMap {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private readout: HTMLElement;
  private keysEl: HTMLElement;
  private source: MapSource | null = null;
  private city: City | null = null;
  private water: [number, number, number][] = [];
  private bounds = { x0: -1, x1: 1, z0: -1, z1: 1 };
  private state: MapState | null = null;
  private cx = 0;
  private cz = 0;
  /** screen pixels to a metre */
  private zoom = 0.5;
  private frame = 0;
  private drag: { x: number; y: number; moved: number } | null = null;
  private hatch: CanvasPattern | null = null;

  constructor(parent: Element, private settings: Settings, private hooks: MapHooks) {
    this.root = el('div', 'worldmap hidden', parent);
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Карта города');
    this.canvas = el('canvas', '', this.root);
    const head = el('div', 'map-title', this.root);
    el('h2', '', head, 'Карта города');
    this.readout = el('p', '', head);
    const legend = el('div', 'map-legend', this.root);
    el('h4', '', legend, 'Обозначения');
    const row = (cls: string, text: string) => el('div', 'legend-row', legend, `<i class="${cls}"></i>${text}`);
    row('l-hero', 'Нико');
    row('l-way', 'Ваша метка');
    row('l-goal', 'Цель задания');
    row('l-side', 'Дополнительное задание');
    row('l-course', 'Трасса на время');
    row('l-place', 'Приметное место');
    row('l-park', 'Парк, сквер');
    row('l-water', 'Вода');
    row('l-bridge', 'Мост');
    row('l-edge', 'Граница полётов');
    const tools = el('div', 'map-tools', this.root);
    const tool = (label: string, title: string, fn: () => void) => { const b = button('tool', tools, label, () => { hooks.click(); fn(); }); b.title = title; b.tabIndex = -1; };
    tool('+', 'Приблизить', () => this.scale(1.4));
    tool('−', 'Отдалить', () => this.scale(1 / 1.4));
    tool('◎', 'К герою', () => this.centre());
    tool('×', 'Закрыть', () => hooks.close());
    this.keysEl = el('div', 'legend', this.root);
    this.root.insertAdjacentHTML('beforeend', printMarks());
    this.listen();
    addEventListener('resize', () => this.redraw());
  }

  get open() { return !this.root.classList.contains('hidden'); }

  setCity(city: City) { this.city = city; this.source = null; }

  /** the map's data is put together the first time it is looked at */
  private prepare() {
    if (this.source || !this.city) return;
    const s = (this.source = mapSource(this.city));
    const xs = s.boundary.map((p) => p[0]), zs = s.boundary.map((p) => p[1]);
    this.bounds = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    // water as runs along each row: [x, z, length]
    this.water = [];
    const { x0, x1, z0, z1 } = this.bounds;
    for (let z = z0; z < z1; z += WATER_STEP) {
      let from: number | null = null;
      for (let x = x0; x <= x1; x += WATER_STEP) {
        const wet = x < x1 && s.isWater(x + WATER_STEP / 2, z + WATER_STEP / 2);
        if (wet && from === null) from = x;
        else if (!wet && from !== null) { this.water.push([from, z, x - from]); from = null; }
      }
    }
  }

  show(state: MapState) {
    this.prepare();
    this.state = state;
    const k = (code: string) => `<kbd>${code}</kbd>`;
    this.keysEl.innerHTML = [
      `<span>Мышь: тянуть и колесо</span>`, `<span>${k('↑')}${k('↓')}${k('←')}${k('→')} двигать</span>`, `<span>${k('+')}${k('−')} масштаб</span>`,
      `<span>${k('C')} к герою</span>`, `<span>щелчок или ${k('Enter')} метка</span>`, `<span>${k('Del')} убрать</span>`,
      `<span>${k(keyName(this.settings.data.bindings.map))}${k('Esc')} закрыть</span>`,
    ].join('');
    this.root.classList.remove('hidden');
    this.zoom = Math.max(innerHeight / 1100, this.fit());
    this.centre();
  }

  hide() {
    this.root.classList.add('hidden');
    this.drag = null;
  }

  key(e: KeyboardEvent) {
    const code = e.code, step = 90 / this.zoom;
    if (code === this.settings.data.bindings.map || code === 'Escape') { if (!e.repeat) this.hooks.close(); }
    else if (code === 'ArrowLeft' || code === 'KeyA') this.move(-step, 0);
    else if (code === 'ArrowRight' || code === 'KeyD') this.move(step, 0);
    else if (code === 'ArrowUp' || code === 'KeyW') this.move(0, -step);
    else if (code === 'ArrowDown' || code === 'KeyS') this.move(0, step);
    else if (code === 'Equal' || code === 'NumpadAdd') this.scale(1.3);
    else if (code === 'Minus' || code === 'NumpadSubtract') this.scale(1 / 1.3);
    else if (code === 'KeyC' || code === 'Home') this.centre();
    else if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') { if (!e.repeat) this.drop(this.cx, this.cz); }
    else if (code === 'Delete' || code === 'Backspace') this.drop(null);
  }

  private fit() {
    const { x0, x1, z0, z1 } = this.bounds;
    return Math.min(innerWidth / (x1 - x0 + 200), innerHeight / (z1 - z0 + 200));
  }
  private clampCentre() {
    const { x0, x1, z0, z1 } = this.bounds;
    this.cx = Math.min(x1, Math.max(x0, this.cx));
    this.cz = Math.min(z1, Math.max(z0, this.cz));
  }
  private centre() {
    if (this.state) { this.cx = this.state.hero.x; this.cz = this.state.hero.z; }
    this.redraw();
  }
  private move(dx: number, dz: number) {
    this.cx += dx;
    this.cz += dz;
    this.clampCentre();
    this.redraw();
  }
  /** zoom by a factor, keeping the point under (sx, sy) where it is */
  private scale(by: number, sx = innerWidth / 2, sy = innerHeight / 2) {
    const [x, z] = this.toWorld(sx, sy);
    this.zoom = Math.min(5, Math.max(this.fit(), this.zoom * by));
    this.cx = x - (sx - innerWidth / 2) / this.zoom;
    this.cz = z - (sy - innerHeight / 2) / this.zoom;
    this.clampCentre();
    this.redraw();
  }

  private toWorld(sx: number, sy: number): [number, number] {
    return [this.cx + (sx - innerWidth / 2) / this.zoom, this.cz + (sy - innerHeight / 2) / this.zoom];
  }
  private toScreen(x: number, z: number): [number, number] {
    return [(x - this.cx) * this.zoom + innerWidth / 2, (z - this.cz) * this.zoom + innerHeight / 2];
  }

  /** set the waypoint at a place, or take it up */
  private drop(x: number | null, z = 0) {
    if (!this.state) return;
    this.hooks.click();
    this.state.waypoint = x === null ? null : { x, z };
    this.hooks.waypoint(this.state.waypoint);
    this.redraw();
  }

  private listen() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: 0 };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (d) {
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        d.moved += Math.abs(dx) + Math.abs(dy);
        d.x = e.clientX;
        d.y = e.clientY;
        c.classList.add('dragging');
        this.move(-dx / this.zoom, -dy / this.zoom);
      }
      this.hover(e.clientX, e.clientY);
    });
    c.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      c.classList.remove('dragging');
      if (!d || d.moved > 6 || !this.state) return;
      const at = this.state.waypoint;
      const near = at && Math.hypot(...(this.toScreen(at.x, at.z).map((v, i) => v - [e.clientX, e.clientY][i]) as [number, number])) < 18;
      const [x, z] = this.toWorld(e.clientX, e.clientY);
      this.drop(near ? null : x, z);
    });
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); this.drop(null); });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.scale(Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY); }, { passive: false });
  }

  private hover(sx: number, sy: number) {
    if (!this.source || !this.state) return;
    const [x, z] = this.toWorld(sx, sy);
    const place = this.source.places.find((p) => Math.hypot(p.x - x, p.z - z) * this.zoom < 16);
    const green = this.source.greens.find((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
    const name = place?.name ?? green?.name ?? (this.source.isWater(x, z) ? 'Вода' : '');
    const d = Math.round(Math.hypot(x - this.state.hero.x, z - this.state.hero.z));
    this.readout.textContent = `${name ? `${name} · ` : ''}${d} м от Нико`;
  }

  private redraw() {
    if (!this.open || this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; if (this.open) this.draw(); });
  }

  private draw() {
    const s = this.source, st = this.state, g = this.canvas.getContext('2d');
    if (!s || !st || !g) return;
    const ratio = Math.min(devicePixelRatio, 2), W = innerWidth, H = innerHeight;
    if (this.canvas.width !== Math.round(W * ratio) || this.canvas.height !== Math.round(H * ratio)) {
      this.canvas.width = Math.round(W * ratio);
      this.canvas.height = Math.round(H * ratio);
    }
    const u = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    const z = this.zoom;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    // beyond the boundary: hatched paper
    g.fillStyle = '#1d1233';
    g.fillRect(0, 0, W, H);
    if (!this.hatch) {
      const t = document.createElement('canvas');
      t.width = t.height = 10;
      const h = t.getContext('2d')!;
      h.strokeStyle = 'rgba(255,241,220,.08)';
      h.lineWidth = 1.4;
      h.beginPath();
      h.moveTo(-2, 12); h.lineTo(12, -2);
      h.stroke();
      this.hatch = g.createPattern(t, 'repeat');
    }
    g.fillStyle = this.hatch!;
    g.fillRect(0, 0, W, H);

    const world = () => g.setTransform(ratio * z, 0, 0, ratio * z, ratio * (W / 2 - this.cx * z), ratio * (H / 2 - this.cz * z));
    const screen = () => g.setTransform(ratio, 0, 0, ratio, 0, 0);
    const [vx0, vz0] = this.toWorld(0, 0), [vx1, vz1] = this.toWorld(W, H);
    const seen = (x: number, y: number, r: number) => x + r > vx0 && x - r < vx1 && y + r > vz0 && y - r < vz1;
    const path = (points: [number, number][], close = false) => {
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (close) g.closePath();
    };

    world();
    g.save();
    path(s.boundary, true);
    g.clip();
    // land, then water over it
    g.fillStyle = '#3a2a5c';
    g.fillRect(this.bounds.x0, this.bounds.z0, this.bounds.x1 - this.bounds.x0, this.bounds.z1 - this.bounds.z0);
    g.fillStyle = '#14466e';
    for (const [x, y, w] of this.water) if (y + WATER_STEP > vz0 && y < vz1) g.fillRect(x, y, w, WATER_STEP + 0.6 / z);
    g.fillStyle = '#3a2a5c';
    for (const poly of s.land) { path(poly, true); g.fill(); }
    // streets
    g.lineCap = 'butt';
    for (const kind of ['road', 'avenue', 'walk'] as const) {
      g.strokeStyle = kind === 'walk' ? '#8a6a86' : kind === 'avenue' ? '#7a6494' : '#56467a';
      g.beginPath();
      let width = 0;
      for (const r of s.roads) {
        if (r.kind !== kind) continue;
        if (width && r.width !== width) { g.lineWidth = width; g.stroke(); g.beginPath(); }
        width = r.width;
        r.points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      }
      g.lineWidth = width;
      g.stroke();
    }
    // parks over the streets they swallow
    for (const q of s.greens) {
      g.fillStyle = '#2c7a58';
      g.fillRect(q.x0 + 6, q.z0 + 6, q.x1 - q.x0 - 12, q.z1 - q.z0 - 12);
      g.strokeStyle = '#86f0dc';
      g.lineWidth = 1.5 / z;
      g.strokeRect(q.x0 + 6, q.z0 + 6, q.x1 - q.x0 - 12, q.z1 - q.z0 - 12);
    }
    g.fillStyle = '#1f5f7e';
    for (const p of s.ponds) { g.beginPath(); g.arc(p.x, p.z, p.r, 0, Math.PI * 2); g.fill(); }
    if (z > 0.55) {
      g.fillStyle = '#4fae74';
      g.beginPath();
      for (const [x, y] of s.trees) if (seen(x, y, 3)) { g.moveTo(x + 2.6, y); g.arc(x, y, 2.6, 0, Math.PI * 2); }
      g.fill();
    }
    g.fillStyle = '#a0704c';
    for (const p of s.piers) g.fillRect(p.x - p.w / 2, p.z - p.d / 2, p.w, p.d);
    // buildings, taller ones paler, each with a printed shadow
    const boxes = s.buildings.filter((b) => seen(b.x, b.z, Math.max(b.w, b.d)));
    const block = (b: MapSource['buildings'][number], dx: number) => {
      if (b.shape) { g.beginPath(); g.arc(b.x + dx, b.z + dx, b.w / 2, 0, Math.PI * 2); g.fill(); }
      else g.fillRect(b.x - b.w / 2 + dx, b.z - b.d / 2 + dx, b.w, b.d);
    };
    g.fillStyle = INK;
    if (z > 0.35) for (const b of boxes) block(b, Math.min(5, b.h / 30));
    for (const b of boxes) {
      const k = Math.min(1, Math.max(0, (b.h - 40) / 180));
      g.fillStyle = `rgb(${Math.round(104 + 140 * k)}, ${Math.round(82 + 130 * k)}, ${Math.round(140 + 76 * k)})`;
      block(b, 0);
    }
    if (s.rail) {
      path(s.rail);
      g.strokeStyle = INK; g.lineWidth = 9; g.stroke();
      g.strokeStyle = PAPER; g.lineWidth = 3; g.setLineDash([10, 8]); g.stroke(); g.setLineDash([]);
    }
    g.restore();

    // bridges may run past the line
    for (const b of s.bridges) {
      path([b.a, b.b]);
      g.strokeStyle = INK; g.lineWidth = b.width + 8 / z; g.stroke();
      g.strokeStyle = '#ffd9a0'; g.lineWidth = b.width; g.stroke();
    }
    path(s.boundary, true);
    g.strokeStyle = '#ff8a52';
    g.lineWidth = 3 / z;
    g.setLineDash([12 / z, 8 / z]);
    g.stroke();
    g.setLineDash([]);

    // courses
    COURSE_LINES().forEach((c, i) => {
      path(c.points);
      g.lineJoin = 'round';
      g.strokeStyle = INK; g.lineWidth = 6 / z; g.stroke();
      g.strokeStyle = COURSE_COLOURS[i % COURSE_COLOURS.length]; g.lineWidth = 2.5 / z;
      g.setLineDash([9 / z, 6 / z]); g.stroke(); g.setLineDash([]);
    });

    // ---- everything below is drawn in screen pixels so that it keeps its size
    screen();
    const taken: [number, number, number, number][] = [];
    /** write a name unless it would land on another */
    const label = (text: string, x: number, y: number, size: number, colour: string, force = false) => {
      g.font = `${size * u}px ${FONT_FAMILY}, "Arial Narrow", sans-serif`;
      const w = g.measureText(text).width, h = size * u;
      const box: [number, number, number, number] = [x - w / 2 - 3, y - h, x + w / 2 + 3, y + 3];
      if (!force && (box[2] < 0 || box[0] > W || taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]))) return;
      taken.push(box);
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.lineJoin = 'round';
      g.lineWidth = Math.max(3, size * u * 0.28);
      g.strokeStyle = INK;
      g.strokeText(text, x, y);
      g.fillStyle = colour;
      g.fillText(text, x, y);
    };
    const shape = (x: number, y: number, r: number, fill: string, sides: number, turn = 0) => {
      g.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = turn + (i / sides) * Math.PI * 2, k = sides === 10 && i % 2 ? 0.45 : 1;
        g[i ? 'lineTo' : 'moveTo'](x + Math.sin(a) * r * k * u, y - Math.cos(a) * r * k * u);
      }
      g.closePath();
      g.lineWidth = 3 * u;
      g.strokeStyle = INK;
      g.stroke();
      g.fillStyle = fill;
      g.fill();
    };

    if (st.waypoint) {
      const [x, y] = this.toScreen(st.waypoint.x, st.waypoint.z);
      const [hx, hy] = this.toScreen(st.hero.x, st.hero.z);
      g.strokeStyle = '#46d9ee'; g.lineWidth = 2 * u; g.setLineDash([4 * u, 6 * u]);
      g.beginPath(); g.moveTo(hx, hy); g.lineTo(x, y); g.stroke(); g.setLineDash([]);
      shape(x, y - 9 * u, 11, '#46d9ee', 4);
      shape(x, y - 9 * u, 4, INK, 4);
      label(`Метка · ${Math.round(Math.hypot(st.waypoint.x - st.hero.x, st.waypoint.z - st.hero.z))} м`, x, y - 24 * u, 16, '#46d9ee', true);
    }
    for (const m of st.markers) {
      const [x, y] = this.toScreen(m.pos.x, m.pos.z);
      if (m.kind === 'enemy') shape(x, y, 5, '#ff4d6a', 8);
      else {
        shape(x, y, 9, m.kind === 'goal' ? '#ffb648' : '#b69cff', 4);
        if (m.label && z > 0.3) label(m.label, x, y - 12 * u, 15, m.kind === 'goal' ? '#ffb648' : '#d6c6ff');
      }
    }
    for (const p of s.places) {
      const [x, y] = this.toScreen(p.x, p.z);
      if (p.kind === 'bridge') { label(p.name, x, y - 10 * u, 14, '#ffd9a0'); continue; }
      shape(x, y, 8, p.kind === 'square' ? '#ff5a9a' : '#fff1dc', 10);
      label(p.name, x, y + 22 * u, 15, PAPER);
    }
    COURSE_LINES().forEach((c, i) => {
      const [x, y] = this.toScreen(...c.points[0]);
      shape(x, y, 8, COURSE_COLOURS[i % COURSE_COLOURS.length], 3, Math.PI / 2);
      if (z > 0.3) label(c.name, x, y - 11 * u, 14, COURSE_COLOURS[i % COURSE_COLOURS.length]);
    });
    if (z > 0.3) {
      for (const q of s.greens) {
        const [x, y] = this.toScreen((q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2);
        label(q.name, x, y, 13, '#b6ffe4');
      }
    }
    for (const a of s.areas) {
      const [x, y] = this.toScreen(a.x, a.z);
      g.globalAlpha = a.big ? 0.75 : 0.7;
      label(a.name.toUpperCase(), x, y, a.big ? 40 : 24, a.big ? '#ffb648' : '#d8c4ff');
      g.globalAlpha = 1;
    }

    const [hx, hy] = this.toScreen(st.hero.x, st.hero.z);
    const dart = (dx: number, fill: string, edge: boolean) => {
      g.save();
      g.translate(hx + dx, hy);
      g.rotate(Math.PI - st.heading);
      g.beginPath();
      g.moveTo(0, -15 * u); g.lineTo(10 * u, 11 * u); g.lineTo(0, 5 * u); g.lineTo(-10 * u, 11 * u);
      g.closePath();
      if (edge) { g.lineWidth = 4 * u; g.strokeStyle = INK; g.stroke(); }
      g.fillStyle = fill;
      g.fill();
      g.restore();
    };
    dart(-3, '#46d9ee', false); dart(3, '#e0337f', false); dart(0, PAPER, true);

    // crosshair for setting a waypoint from the keyboard
    g.strokeStyle = 'rgba(255,241,220,.55)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { g.moveTo(W / 2 + a * 5 * u, H / 2 + b * 5 * u); g.lineTo(W / 2 + a * 13 * u, H / 2 + b * 13 * u); }
    g.stroke();
    // scale bar and north
    const metres = [1000, 500, 250, 100, 50, 25].find((m) => m * z < 170 * u) ?? 25;
    const bx = 24 * u, by = H - 58 * u;
    g.fillStyle = INK;
    g.fillRect(bx - 4, by - 4, metres * z + 8, 7 * u + 8);
    for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#e0337f' : PAPER; g.fillRect(bx + (i * metres * z) / 4, by, (metres * z) / 4, 7 * u); }
    label(`${metres} м`, bx + (metres * z) / 2, by - 8 * u, 14, PAPER, true);
    const nx = bx + metres * z + 34 * u;
    shape(nx, by - 6 * u, 16, '#ffb648', 3);
    label('С', nx, by - 26 * u, 18, '#ffb648', true);
  }
}
