// Moving about a menu with the keyboard: arrows or WASD go to the nearest
// control that way, Enter and Space press it.

const CONTROLS = 'button:not([tabindex="-1"]):not(:disabled), .stepper, input[type=range]';

const visible = (root: Element) => [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter((e) => e.getClientRects().length);

export function focusFirst(root: Element) {
  visible(root)[0]?.focus({ preventScroll: true });
}

/** true when the key was used up here */
export function navigate(e: KeyboardEvent, root: Element): boolean {
  const code = e.code;
  const active = document.activeElement as HTMLElement | null;
  const inside = !!active && root.contains(active) && active !== root;
  if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
    if (!inside || !(active instanceof HTMLButtonElement)) return false;
    active.click();
    return true;
  }
  const dir = ({ ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] } as Record<string, [number, number]>)[code];
  if (!dir) return false;
  const [dx, dy] = dir;
  // left and right belong to the control when it has values to step through
  if (dx && inside && (active.classList.contains('stepper') || active.tagName === 'INPUT')) return false;
  const all = visible(root);
  if (!inside) { all[0]?.focus({ preventScroll: true }); return true; }
  const zone = active.closest('[data-zone]');
  const from = active.getBoundingClientRect();
  const centre = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2];
  const [x, y] = centre(from);
  let best: HTMLElement | null = null, score = Infinity, wrap: HTMLElement | null = null, far = 0;
  for (const other of all) {
    if (other === active) continue;
    const same = other.closest('[data-zone]') === zone;
    if (dy && !same) continue;
    const [u, v] = centre(other.getBoundingClientRect());
    const along = (u - x) * dx + (v - y) * dy, across = Math.abs((u - x) * dy) + Math.abs((v - y) * dx);
    if (along > 4) {
      // in another part of the screen, prefer what is level with us
      const s = along + across * (dy ? 3 : 2);
      if (s < score) { score = s; best = other; }
    } else if (dy && -along > far && across < from.width) { far = -along; wrap = other; }
  }
  const next = best ?? wrap;
  next?.focus({ preventScroll: true });
  next?.scrollIntoView({ block: 'nearest' });
  return true;
}
