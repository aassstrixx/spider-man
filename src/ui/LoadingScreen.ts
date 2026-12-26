// The loading screen: the city under the rift, the logo whose three printing
// plates come into register as the game is put together, and tips on the keys.
// Building the city holds the main thread, so everything that moves here does it
// with transforms and opacity, which the browser can keep running meanwhile.
import type { Settings } from '../core/Settings';
import { cityArt, logo, printMarks } from './art';
import { el, keyName } from './dom';

/** the stages of start-up in order, each with roughly its share of the wait */
const STAGES = [
  ['models', 'Герой и противники', 22],
  ['physics', 'Физика', 2],
  ['audio', 'Звуки и музыка', 11],
  ['city', 'Кварталы и мосты', 25],
  ['sky', 'Небо, свет и жители', 6],
  ['hero', 'Задания и трассы', 2],
  ['streets', 'Улицы вблизи', 6],
  ['frame', 'Первый оттиск', 26],
] as const;
export type Stage = (typeof STAGES)[number][0];

export class LoadingScreen {
  private root: HTMLElement;
  private label: HTMLElement;
  private percent: HTMLElement;
  private fill: HTMLElement;
  private list: HTMLElement[] = [];
  private art: HTMLElement;
  private index = 0;

  constructor(parent: HTMLElement, settings: Settings) {
    this.root = el('div', 'loader', parent);
    this.root.setAttribute('role', 'status');
    this.root.innerHTML = `${cityArt()}<div class="loader-shade"></div>${printMarks()}`;
    this.art = el('div', 'loader-hero', this.root);
    const head = el('div', 'loader-head', this.root, logo());
    el('div', 'tagline', head, 'Разлом измерений');

    const tips = el('div', 'tips', this.root);
    el('b', '', tips, 'Подсказка');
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
    const stack = el('div', 'tip-stack', tips);
    stack.style.setProperty('--n', String(lines.length));
    lines.forEach((html, i) => { el('p', '', stack, html).style.animationDelay = `${i * 4}s`; });

    const foot = el('div', 'loader-foot', this.root);
    const top = el('div', 'loader-now', foot);
    el('div', 'spinner', top);
    this.label = el('span', '', top, 'Смешиваем краски');
    this.percent = el('strong', '', top, '0%');
    this.fill = el('i', '', el('div', 'loader-bar', foot));
    const ol = el('ol', 'loader-stages', foot);
    for (const [, name] of STAGES) this.list.push(el('li', '', ol, name));
    this.set(0);
  }

  /** a stage begins; everything before it is done */
  stage(id: Stage) {
    this.index = STAGES.findIndex((s) => s[0] === id);
    this.list.forEach((li, i) => { li.className = i < this.index ? 'done' : i === this.index ? 'now' : ''; });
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
    this.root.style.setProperty('--slip', String(Math.round((1 - p) * 36)));
  }

  /** the hero's picture, once the model is in; the line runs up from the higher hand */
  hero(src: string, hand: [number, number] = [0.5, 0.2]) {
    const rope = `left:calc(${(hand[0] * 100).toFixed(1)}% - .08rem);bottom:${((1 - hand[1]) * 100).toFixed(1)}%;height:calc(${(hand[1] * 100).toFixed(1)}% + 14rem)`;
    this.art.innerHTML = `<div class="swing"><span style="${rope}"></span><img alt="" src="${src}"></div>`;
  }

  fail(message: string) {
    this.root.classList.add('failed');
    this.label.textContent = `Не удалось запустить игру: ${message}`;
  }

  done() {
    this.show(1);
    this.list.forEach((li) => { li.className = 'done'; });
    this.root.classList.add('leaving');
    setTimeout(() => this.root.remove(), 700);
  }
}
