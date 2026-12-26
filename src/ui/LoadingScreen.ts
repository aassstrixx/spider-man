// The loading screen: the mark from Niko's suit, broken, fitting itself back
// together shard by shard as the game is put together, red light in the breaks.
// Building the city holds the main thread, so everything that moves here does it
// with transforms and opacity, which the browser can keep running meanwhile.
import type { Settings } from '../core/Settings';
import { rng } from '../core/math';
import { cracks, logo } from './art';
import { el, keyName } from './dom';
import { BOX, glass, pieces, points, sign } from './emblem';

/** the stages of start-up in order, each with roughly its share of the wait */
const STAGES = [
  ['models', 'Герой и противники', 22],
  ['physics', 'Физика', 2],
  ['audio', 'Звуки и музыка', 11],
  ['city', 'Кварталы и мосты', 25],
  ['sky', 'Небо, свет и жители', 6],
  ['hero', 'Задания и трассы', 2],
  ['streets', 'Улицы вблизи', 6],
  ['frame', 'Первый кадр', 26],
] as const;
export type Stage = (typeof STAGES)[number][0];

/** height of the mark on the page, in rem */
const TALL = 27;

interface Shard { node: HTMLElement; at: number; x: number; y: number; turn: number; size: number }

export class LoadingScreen {
  private root: HTMLElement;
  private label: HTMLElement;
  private percent: HTMLElement;
  private fill: HTMLElement;
  private shards: Shard[] = [];
  private index = 0;

  constructor(parent: HTMLElement, settings: Settings) {
    this.root = el('div', 'loader', parent);
    this.root.setAttribute('role', 'status');
    this.root.innerHTML = cracks();
    this.build(el('div', 'pane', this.root));

    const head = el('div', 'loader-title', this.root, logo('', true));
    el('div', 'tagline', head, 'Разлом измерений');

    const foot = el('div', 'loader-foot', this.root);
    const top = el('div', 'loader-now', foot);
    this.label = el('span', '', top, 'Начинаем');
    this.percent = el('strong', '', top, '0%');
    this.fill = el('i', '', el('div', 'loader-bar', foot));

    const b = settings.data.bindings;
    const k = (a: string) => `<kbd>${keyName(b[a])}</kbd>`;
    const lines = [
      `Держите ${k('tether')} — герой сам бросает трос, крутит трюки и летит дальше.`,
      `${k('zip')} — рывок к точке под прицелом.`,
      `${k('jump')} в чистом небе раскрывает крыло.`,
      `${k('dive')} — пикирование. На земле удержите и отпустите — рогатка.`,
      `Переплётчика пробивает только разряд: ${k('power')}.`,
      `${k('map')} — карта города. Щёлкните по ней, чтобы поставить метку.`,
      `${k('pause')} — пауза: время суток, погода, трассы и настройки.`,
    ];
    const stack = el('div', 'tip-stack', foot);
    stack.style.setProperty('--n', String(lines.length));
    lines.forEach((html, i) => { el('p', '', stack, html).style.animationDelay = `${i * 5}s`; });
    this.set(0);
  }

  /** each shard is its own small layer, so that it can fly while the thread is busy */
  private build(pane: HTMLElement) {
    pane.style.width = `${(TALL * BOX.w) / BOX.h}rem`;
    pane.style.height = `${TALL}rem`;
    el('div', 'core', pane);
    // where the shards belong, barely there
    el('div', 'ghost', pane, sign());
    const r = rng(19), per = TALL / BOX.h;
    const all = pieces().map((p) => {
      const cx = p.poly.reduce((a, q) => a + q[0], 0) / p.poly.length, cy = p.poly.reduce((a, q) => a + q[1], 0) / p.poly.length;
      return { p, cx, cy, rank: Math.hypot(cx, cy) + r() * 0.3 };
    }).sort((a, b) => a.rank - b.rank);
    all.forEach(({ p, cx, cy }, i) => {
      const pad = 0.012;
      const x0 = Math.min(...p.poly.map((q) => q[0])) - pad, x1 = Math.max(...p.poly.map((q) => q[0])) + pad;
      const y0 = Math.min(...p.poly.map((q) => q[1])) - pad, y1 = Math.max(...p.poly.map((q) => q[1])) + pad;
      const node = el('i', 'shard', pane);
      node.style.cssText = `left:${((x0 - BOX.x) / BOX.w) * 100}%;top:${((y0 - BOX.y) / BOX.h) * 100}%;width:${((x1 - x0) / BOX.w) * 100}%;height:${((y1 - y0) / BOX.h) * 100}%`;
      node.innerHTML = `<svg viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}" preserveAspectRatio="none" style="animation-delay:${(-r() * 7).toFixed(2)}s">${glass(p)}<polygon points="${points(p.poly)}" class="em-seam"/></svg>`;
      // thrown outwards from the middle, the outer pieces furthest
      const away = Math.atan2(cy, cx) + (r() - 0.5) * 0.9, far = (0.16 + r() * 0.42 + Math.hypot(cx, cy) * 0.25) * per;
      this.shards.push({ node, at: (i / all.length) * 0.94, x: Math.cos(away) * far * 1.5, y: Math.sin(away) * far * (Math.sin(away) > 0 ? 0.16 : 0.62), turn: (r() - 0.5) * 150, size: 0.65 + r() * 0.75 });
    });
  }

  /** a stage begins; everything before it is done */
  stage(id: Stage) {
    this.index = STAGES.findIndex((s) => s[0] === id);
    this.label.textContent = STAGES[this.index][1];
    this.set(0);
  }

  /** how far through the stage under way, 0..1 */
  set(part: number) {
    const total = STAGES.reduce((a, s) => a + s[2], 0);
    const done = STAGES.slice(0, this.index).reduce((a, s) => a + s[2], 0);
    this.show((done + STAGES[this.index][2] * part) / total);
  }

  private show(p: number) {
    this.percent.textContent = `${Math.round(p * 100)}%`;
    this.fill.style.transform = `scaleX(${p})`;
    this.root.style.setProperty('--done', p.toFixed(3));
    for (const s of this.shards) {
      // each takes a tenth of the whole wait to come home
      const t = Math.min(1, Math.max(0, (p - s.at + 0.06) / 0.1));
      const off = 1 - t;
      s.node.style.transform = off ? `translate(${(s.x * off).toFixed(2)}rem, ${(s.y * off).toFixed(2)}rem) rotate(${(s.turn * off).toFixed(1)}deg) scale(${(1 + (s.size - 1) * off).toFixed(3)})` : 'none';
      s.node.style.opacity = String(0.34 + 0.66 * t);
      s.node.classList.toggle('home', t === 1);
    }
  }

  fail(message: string) {
    this.root.classList.add('failed');
    this.label.textContent = `Не удалось запустить игру: ${message}`;
  }

  /** the last shards land, the mark lights up, and the menu takes over */
  done() {
    this.show(1);
    this.root.classList.add('whole');
    setTimeout(() => this.root.classList.add('leaving'), 1100);
    setTimeout(() => this.root.remove(), 1800);
  }
}
