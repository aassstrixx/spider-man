// The interface's own artwork, all drawn by code: the glass the mark is cut from,
// film grain, the lettered name split by the rift, the fractures behind the
// loading screen and the red ink laid over the city behind the menus.
import { rng } from '../core/math';
import { defs } from './emblem';
import { letteringPath } from './lettering';

/** a tile of fine grain, handed to the style sheet as --grain */
function grain() {
  const size = 180, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return;
  const r = rng(11), image = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = r();
    image.data.set(v > 0.5 ? [255, 236, 232, (v - 0.5) * 22] : [0, 0, 0, (0.5 - v) * 60], i * 4);
  }
  g.putImageData(image, 0, 0);
  document.documentElement.style.setProperty('--grain', `url(${c.toDataURL()})`);
}

/**
 * What the whole page shares: the emblem's gradients and the two-ink filter that
 * prints the live city in black and red behind the menus (body.tinted).
 */
export function paint() {
  grain();
  const ramp = (ch: string, table: string) => `<feFunc${ch} type="table" tableValues="${table}"/>`;
  const grey = '.3 .56 .14 0 0 ';
  document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${defs()}
    <filter id="redink" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${grey}${grey}${grey}0 0 0 1 0"/>
    <feComponentTransfer>${ramp('R', '0.012 0.15 0.52 0.9 0.98')}${ramp('G', '0.008 0.012 0.045 0.16 0.87')}${ramp('B', '0.012 0.028 0.08 0.2 0.84')}</feComponentTransfer></filter></svg>`);
}

let ids = 0;

/** the game's name in its own lettering, cut across by the rift */
export function logo(cls = '', oneLine = false): string {
  const id = `rift${++ids}`, WIDE = oneLine ? 9000 : 4000;
  const lines = (oneLine ? ['THE BROKEN DIMENSION'] : ['THE BROKEN', 'DIMENSION']).map((text) => letteringPath(text, oneLine ? 150 : 14));
  let y = 0;
  const paths = lines.map(({ d, width }) => {
    const s = WIDE / width, at = y;
    y += 700 * s + 150;
    return `<path d="${d}" transform="translate(0 ${at.toFixed(0)}) scale(${s.toFixed(4)})"/>`;
  }).join('');
  const height = y - 150;
  // the cut runs rising from left to right
  const crack = [[-0.04, 0.68], [0.2, 0.58], [0.25, 0.66], [0.45, 0.47], [0.5, 0.55], [0.72, 0.4], [0.77, 0.46], [1.04, 0.3]]
    .map(([x, v]) => [x * WIDE, Math.round(v * height)]);
  const line = crack.map((p) => p.join(',')).join(' ');
  const half = (top: boolean, fill: string) =>
    `<g clip-path="url(#${id}${top ? 't' : 'b'})"><use href="#${id}p" transform="translate(${top ? '18 -14' : '-18 14'})" fill="${fill}"/></g>`;
  return `<svg class="logo ${cls}" viewBox="-60 -60 ${WIDE + 120} ${(height + 120).toFixed(0)}" role="img" aria-label="The Broken Dimension">
    <defs><g id="${id}p">${paths}</g><clipPath id="${id}t" clipPathUnits="userSpaceOnUse"><polygon points="-300,-300 ${WIDE + 400},-300 ${crack.slice().reverse().map((p) => p.join(',')).join(' ')}"/></clipPath>
    <clipPath id="${id}b" clipPathUnits="userSpaceOnUse"><polygon points="${line} ${WIDE + 400},${height + 300} -300,${height + 300}"/></clipPath></defs>
    ${half(true, '#f4eeea')}${half(false, '#f4eeea')}
    <polyline points="${line}" fill="none" stroke="#e0142f" stroke-width="${oneLine ? 26 : 30}" stroke-linejoin="bevel"/>
  </svg>`;
}

/** breaks running out from behind the mark towards the edges of the screen */
export function cracks(): string {
  const r = rng(29), f = (v: number) => v.toFixed(1);
  let d = '';
  const run = (x: number, y: number, a: number, length: number, forks: number) => {
    d += `M${f(x)} ${f(y)}`;
    for (let went = 0; went < length;) {
      const step = 26 + r() * 74, bend = a + (r() - 0.5) * 0.7;
      x += Math.cos(bend) * step;
      y += Math.sin(bend) * step;
      went += step;
      d += `L${f(x)} ${f(y)}`;
      if (forks > 0 && r() < 0.22) {
        forks--;
        run(x, y, a + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), (length - went) * 0.4, 0);
        d += `M${f(x)} ${f(y)}`;
      }
    }
  };
  for (const turn of [-2.85, -2.2, -0.95, -0.35, 0.3, 0.85, 2.3, 2.9]) {
    const a = turn + (r() - 0.5) * 0.2;
    run(800 + Math.cos(a) * 270, 345 + Math.sin(a) * 300, a, 420 + r() * 420, 2);
  }
  return `<svg class="cracks" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="${d}" class="glow"/><path d="${d}" class="line"/></svg>`;
}
