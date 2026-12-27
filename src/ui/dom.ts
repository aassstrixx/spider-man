// Small shared pieces of the interface: elements and the names of keys and actions.

export const ACTION_NAMES: Record<string, string> = {
  forward: 'Вперёд', back: 'Назад', left: 'Влево', right: 'Вправо', sprint: 'Бег / вверх по стене', jump: 'Прыжок / отскок / крыло', tether: 'Трос (держать)',
  zip: 'Рывок к точке', dive: 'Пикирование', interact: 'Действие / добивание', power: 'Разряд', camo: 'Маскировка', attack: 'Удар', dodge: 'Уклонение', trick: 'Трюк', stunt: 'Свои трюки (держать + WASD) / присесть', restart: 'Трасса заново', map: 'Карта города', pause: 'Пауза',
};

const KEY_NAMES: Record<string, string> = {
  Mouse0: 'ЛКМ', Mouse1: 'СКМ', Mouse2: 'ПКМ', Mouse3: 'Мышь 4', Mouse4: 'Мышь 5', Space: 'Пробел', ShiftLeft: 'Shift', ShiftRight: 'Пр. Shift',
  ControlLeft: 'Ctrl', ControlRight: 'Пр. Ctrl', AltLeft: 'Alt', AltRight: 'Пр. Alt', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', CapsLock: 'Caps',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Minus: '-', Equal: '=', Backspace: '⌫', Backslash: '\\',
  BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
};

export const keyName = (code: string) => KEY_NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: Element, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
}

export function button(cls: string, parent: Element | undefined, html: string, onClick: () => void) {
  const b = el('button', cls, parent, html);
  b.type = 'button';
  b.onclick = onClick;
  return b;
}
