// The name of a called trick and how long the run of them is: a small slanted
// caption low on the right, which slips in and fades out by itself.

const CSS = `position:fixed;right:5vw;bottom:19vh;z-index:5;pointer-events:none;display:flex;align-items:stretch;
font:700 italic clamp(13px,1.9vw,22px)/1 'Russo One',Impact,'Arial Narrow',sans-serif;letter-spacing:.06em;text-transform:uppercase;
transform:skewX(-9deg);opacity:0;transition:opacity .25s,translate .25s;translate:24px 0;filter:drop-shadow(3px 3px 0 #070506)`;

export class StuntTag {
  private root: HTMLDivElement | null = null;
  private name!: HTMLSpanElement;
  private count!: HTMLSpanElement;
  private timer = 0;

  show(name: string, count: number) {
    if (typeof document === 'undefined') return;
    if (!this.root) {
      this.root = document.createElement('div');
      this.root.id = 'stunt-tag';
      this.root.style.cssText = CSS;
      this.name = document.createElement('span');
      this.name.style.cssText = 'background:#f4efe6;color:#101016;padding:.35em .7em';
      this.count = document.createElement('span');
      this.count.style.cssText = 'background:#d8202e;color:#f4efe6;padding:.35em .55em;min-width:1.6em;text-align:center';
      this.root.append(this.name, this.count);
      document.body.appendChild(this.root);
    }
    this.name.textContent = name;
    this.count.textContent = `×${count}`;
    this.count.style.display = count > 1 ? '' : 'none';
    this.root.style.opacity = '1';
    this.root.style.translate = '0 0';
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.clear(), 1700);
  }

  clear() {
    if (!this.root) return;
    this.root.style.opacity = '0';
    this.root.style.translate = '24px 0';
  }
}
