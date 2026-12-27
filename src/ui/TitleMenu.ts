// The main menu over the living city: the logo, the list of ways in, and pages
// that open beside it for the courses, the settings and the guide.
import type { Input } from '../core/Input';
import type { Settings } from '../core/Settings';
import { COURSES, formatTime, type Course } from '../missions/courses';
import { data } from '../world/city/data';
import { desktop } from '../desktop/bridge';
import { logo } from './art';
import { mark } from './emblem';
import { button, el } from './dom';
import { guide } from './guide';
import { focusFirst } from './nav';
import { SettingsSheet, type SheetHooks } from './SettingsSheet';
import type { MenuActions } from './UI';

type Page = 'courses' | 'settings' | 'guide';

/** a course seen from above, drawn from its own rings (north is up) */
function route(c: Course): string {
  const points = [c.start, ...c.points].map(([x, , z]) => [x, z]);
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  const size = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...zs) - Math.min(...zs)) * 1.6) + 90;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cz = (Math.max(...zs) + Math.min(...zs)) / 2;
  const w = size, h = size / 1.6;
  const line = points.map(([x, z]) => `${x},${z}`).join(' ');
  // the real streets and bridges round the route
  let streets = '', bridges = '';
  const near = (x: number, z: number) => Math.abs(x - cx) < w * 0.7 && Math.abs(z - cz) < h * 0.9;
  for (const chunk of data?.chunks ?? []) {
    if (Math.abs(chunk.x - cx) > w * 0.7 + 200 || Math.abs(chunk.z - cz) > h * 0.9 + 200) continue;
    for (const st of chunk.streets) if (st.width > 8 && st.points.some(([x, z]) => near(x, z))) streets += 'M' + st.points.map(([x, z]) => `${x} ${z}`).join('L');
  }
  for (const b of data?.index.bridges ?? []) {
    const k = b.main / 2 + b.side;
    bridges += `M${b.mid[0] - b.dir[0] * k} ${b.mid[1] - b.dir[1] * k}L${b.mid[0] + b.dir[0] * k} ${b.mid[1] + b.dir[1] * k}`;
  }
  return `<svg viewBox="${cx - w / 2} ${cz - h / 2} ${w} ${h}" aria-hidden="true">
    <path d="${streets}" class="r-street" fill="none"/>
    <path d="${bridges}" class="r-bridge"/>
    <polyline points="${line}" class="r-line" style="stroke-width:${w / 60}"/>
    ${points.slice(1).map(([x, z]) => `<circle cx="${x}" cy="${z}" r="${w / 55}" class="r-ring"/>`).join('')}
    <circle cx="${points[0][0]}" cy="${points[0][1]}" r="${w / 34}" class="r-start"/>
  </svg>`;
}

const km = (c: Course) => {
  const p = [c.start, ...c.points];
  return (p.slice(1).reduce((a, b, i) => a + Math.hypot(b[0] - p[i][0], b[1] - p[i][1], b[2] - p[i][2]), 0) / 1000).toFixed(1).replace('.', ',');
};

export class TitleMenu {
  readonly root: HTMLElement;
  private pages: HTMLElement;
  private page: Page | null = null;
  private sheet: SettingsSheet | null = null;
  private opener: HTMLElement | null = null;

  constructor(parent: Element, private settings: Settings, private input: Input, private actions: MenuActions, private hooks: SheetHooks) {
    this.root = el('div', 'screen title hidden', parent);
    el('div', 'veil', this.root);
    const col = el('div', 'title-col', this.root);
    el('div', 'title-mark', col, mark());
    el('h1', '', col, logo());
    el('div', 'tagline', col, 'Разлом измерений');

    const nav = el('nav', 'menu', col);
    nav.dataset.zone = 'nav';
    const item = (id: string, name: string, note: string, fn: (b: HTMLButtonElement) => void) => {
      const b = button('item', nav, `<b>${name}</b><small>${note}</small>`, () => { this.actions.click(); fn(b); });
      b.id = id;
      b.addEventListener('pointerenter', () => b.focus({ preventScroll: true }));
      return b;
    };
    item('btn-play', 'Сюжет', 'Разлом тиража', () => this.actions.story()).classList.add('primary');
    item('btn-free', 'Свободный город', 'Крыши, дела, полёт', () => this.actions.play());
    item('btn-course', 'Трассы на время', `${COURSES.length} маршрута`, (b) => this.open('courses', b));
    item('btn-settings', 'Настройки', 'Картинка, звук, клавиши', (b) => this.open('settings', b));
    item('btn-guide', 'Как играть', 'Движения и удары', (b) => this.open('guide', b));
    if (desktop) item('btn-quit', 'Выход', 'Закрыть игру', () => desktop!.quit());

    this.pages = el('div', 'pages', this.root);
    el('div', 'credits', this.root, 'Оригинальная игра. Карта города: © OpenStreetMap contributors, NYC Open Data. Фактуры: Poly Haven (CC0)');
    el('div', 'legend', this.root, '<span><kbd>↑</kbd><kbd>↓</kbd> выбор</span><span><kbd>Enter</kbd> принять</span><span><kbd>Esc</kbd> назад</span>');
  }

  get visible() { return !this.root.classList.contains('hidden'); }

  show() {
    this.root.classList.remove('hidden');
    focusFirst(this.root);
  }

  hide() {
    this.close();
    this.root.classList.add('hidden');
  }

  /** close the open page; false when there was none */
  back(): boolean {
    if (!this.page) return false;
    const to = this.opener;
    this.close();
    to?.focus({ preventScroll: true });
    return true;
  }

  private close() {
    this.sheet?.destroy();
    this.sheet = null;
    this.page = null;
    this.pages.innerHTML = '';
    this.root.classList.remove('paged');
  }

  private open(page: Page, opener: HTMLElement) {
    if (this.page === page) return void this.back();
    this.close();
    this.page = page;
    this.opener = opener;
    this.root.classList.add('paged');
    const box = el('div', `page page-${page}`, this.pages);
    const head = el('header', '', box);
    el('h2', '', head, { courses: 'Трассы на время', settings: 'Настройки', guide: 'Как играть' }[page]);
    const shut = button('close', head, 'Назад <kbd>Esc</kbd>', () => { this.actions.click(); this.back(); });
    shut.tabIndex = -1;
    if (page === 'courses') this.courses(box);
    else if (page === 'settings') this.sheet = new SettingsSheet(box, this.settings, this.input, this.hooks);
    else {
      const body = el('div', 'sheet-body', el('section', 'sheet', box));
      guide(body, this.settings, this.hooks.portraits());
      // nothing in it takes the focus, so let it be scrolled from the keyboard
      body.tabIndex = 0;
      body.focus({ preventScroll: true });
      return;
    }
    focusFirst(box.querySelector('.sheet-body') ?? box);
  }

  private courses(box: Element) {
    const list = el('div', 'track-cards', box);
    list.dataset.zone = 'page';
    const bests = this.actions.courses();
    for (const c of COURSES) {
      const best = bests.find((b) => b.id === c.id)?.best ?? null;
      const card = button('track', list, `${route(c)}<h3>${c.name}</h3><p>${c.points.length} колец · ${km(c)} км</p><time>${best === null ? '<small>ещё не пройдена</small>' : `<small>лучшее</small>${formatTime(best)}`}</time>`,
        () => { this.actions.click(); this.actions.course(c.id); });
      card.dataset.course = c.id;
      card.addEventListener('pointerenter', () => card.focus({ preventScroll: true }));
    }
    el('p', 'hint', box, 'Пролетите все кольца по порядку. Стрелка сверху показывает на следующее.');
  }
}
