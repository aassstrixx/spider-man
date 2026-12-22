import type { Settings } from './Settings';

/** Action-based input so keys can be rebound without touching gameplay code. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private released = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  locked = false;
  enabled = true;
  /** set while the settings menu waits for a new key */
  capture: ((code: string) => void) | null = null;

  constructor(private settings: Settings, private canvas: HTMLElement) {
    const press = (code: string) => {
      if (this.capture) { const c = this.capture; this.capture = null; c(code); return; }
      if (!this.down.has(code)) this.pressed.add(code);
      this.down.add(code);
    };
    const release = (code: string) => { if (this.down.delete(code)) this.released.add(code); };
    addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code.startsWith('Control') || e.code === 'Tab') e.preventDefault();
      if (!e.repeat) press(e.code);
    });
    addEventListener('keyup', (e) => release(e.code));
    addEventListener('mousedown', (e) => {
      if (this.capture || e.target === this.canvas) press(`Mouse${e.button}`);
    });
    addEventListener('mouseup', (e) => release(`Mouse${e.button}`));
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      // without pointer lock (e.g. sandboxed iframe) the camera is rotated by dragging
      if (this.locked || e.buttons) { this.mouseX += e.movementX; this.mouseY += e.movementY; }
    });
    addEventListener('blur', () => { this.down.clear(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; });
  }

  lock() {
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      p?.catch?.(() => {});
    } catch { /* pointer lock unsupported: drag to look */ }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  private code(action: string) { return this.settings.data.bindings[action]; }
  private match(set: Set<string>, action: string) {
    if (!this.enabled) return false;
    const c = this.code(action);
    if (set.has(c)) return true;
    // treat left/right modifiers as the same key
    if (c === 'ShiftLeft') return set.has('ShiftRight');
    if (c === 'ControlLeft') return set.has('ControlRight');
    return false;
  }
  held(action: string) { return this.match(this.down, action); }
  hit(action: string) { return this.match(this.pressed, action); }
  up(action: string) { return this.match(this.released, action); }
  rawHit(code: string) { return this.pressed.has(code); }

  /** call once per simulation step, after consumers have read edges */
  endStep() { this.pressed.clear(); this.released.clear(); }
  consumeMouse() { const r = [this.mouseX, this.mouseY]; this.mouseX = this.mouseY = 0; return r; }

  /** test/automation hook */
  simulate(code: string, isDown: boolean) {
    if (isDown) { if (!this.down.has(code)) this.pressed.add(code); this.down.add(code); }
    else if (this.down.delete(code)) this.released.add(code);
  }
}
