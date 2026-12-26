// What the desktop build adds to the page. In a browser `desktop` is undefined
// and everything here falls back to plain web behaviour.

export interface DesktopApi {
  quit(): void;
  setFullscreen(on: boolean): void;
  isFullscreen(): Promise<boolean>;
  onFullscreen(listener: (on: boolean) => void): void;
  /** every data file there is, as paths relative to the data folders, '/'-separated */
  listData(): Promise<string[]>;
}

export const desktop = (window as unknown as { desktop?: DesktopApi }).desktop;

export const isFullscreen = () => (desktop ? desktop.isFullscreen() : Promise.resolve(!!document.fullscreenElement));

export function setFullscreen(on: boolean) {
  if (desktop) desktop.setFullscreen(on);
  else if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

export function onFullscreen(listener: (on: boolean) => void) {
  if (desktop) desktop.onFullscreen(listener);
  else document.addEventListener('fullscreenchange', () => listener(!!document.fullscreenElement));
}

/**
 * Read a data file that lies beside the game (city chunks and the like). In the
 * desktop build the `data` folders next to the program are served at this
 * address; on the web it is the `data` folder next to the page.
 */
export async function loadData(path: string): Promise<ArrayBuffer> {
  const res = await fetch(`data/${path.split('/').map(encodeURIComponent).join('/')}`);
  if (!res.ok) throw new Error(`data file ${path}: ${res.status}`);
  return res.arrayBuffer();
}

/** the data files to be had; on the web there is no way to ask, so none */
export const listData = () => desktop?.listData() ?? Promise.resolve([] as string[]);
