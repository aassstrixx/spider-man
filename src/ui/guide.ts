// "How to play": one card for each way of moving, with pictures of the hero and
// the keys as they are bound now.
import type { Settings } from '../core/Settings';
import { el, keyName } from './dom';
import type { PoseName, Portraits } from './portrait';

export function guide(parent: Element, settings: Settings, portraits: Portraits) {
  const b = settings.data.bindings;
  const k = (a: string) => `<kbd>${keyName(b[a])}</kbd>`;
  const move = `${k('forward')}${k('left')}${k('back')}${k('right')}`;
  const cards: [PoseName, string, string][] = [
    ['swing', 'Полёт на тросе', `Держите ${k('tether')}: герой сам отпускает трос на подъёме и бросает снова. ${move} поворачивают полёт, ${k('zip')} — рывок к точке.`],
    ['crawl', 'По стенам', `Долетели до стены — герой хватается сам. ${move} — ползти, ${k('jump')} — соскочить, ${k('sprint')} — разбег вверх.`],
    ['dive', 'Пике и крыло', `${k('dive')} — пикирование; на земле удержать и отпустить — рогатка. ${k('jump')} в чистом небе раскрывает крыло.`],
    ['trick', 'Трюки', `Крутятся сами. ${k('trick')} — свой трюк по направлению ${move}. Связки заряжают разряд.`],
    ['strike', 'Бой', `${k('attack')} — удар, ${k('dodge')} — уклонение, ${k('interact')} — добивание и действия.`],
    ['camo', 'Разряд и маскировка', `${k('power')} — разряд, удержать — взрыв. ${k('camo')} — маскировка.`],
  ];
  const grid = el('div', 'guide', parent);
  for (const [pose, title, text] of cards) {
    const card = el('article', 'card', grid);
    const art = el('div', 'card-art', card);
    if (portraits[pose]) el('img', '', art).src = portraits[pose]!;
    el('h4', '', card, title);
    el('p', '', card, text);
  }
  el('p', 'guide-foot', parent, `Мышь — камера · ${k('map')} — карта города · ${k('restart')} — трасса заново · ${k('pause')} — пауза и настройки`);
}
