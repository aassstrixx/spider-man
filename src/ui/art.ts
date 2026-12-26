// The interface's own artwork, all drawn by code: paper grain, torn edges, the
// lettered logo split by the rift, the city on the loading screen and the icons.
import { rng } from '../core/math';
import { letteringPath } from './lettering';

/** a tile of paper grain, handed to the style sheet as --grain */
export function paperGrain() {
  const size = 180, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return;
  const r = rng(11), image = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = r();
    image.data.set(v > 0.5 ? [255, 244, 225, (v - 0.5) * 44] : [10, 4, 24, (0.5 - v) * 70], i * 4);
  }
  g.putImageData(image, 0, 0);
  // fibres
  g.lineWidth = 0.7;
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = r() > 0.5 ? 'rgba(255,244,225,.09)' : 'rgba(10,4,24,.14)';
    const x = r() * size, y = r() * size, a = r() * Math.PI * 2, l = 4 + r() * 9;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 3, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  document.documentElement.style.setProperty('--grain', `url(${c.toDataURL()})`);
}

/** clip paths with hand-torn edges, as --torn-a, --torn-b and --torn-c */
export function tornEdges() {
  ['a', 'b', 'c'].forEach((name, k) => {
    const r = rng(31 + k * 7), jag = () => `${(r() * 0.28).toFixed(2)}rem`, n = 22;
    const points: string[] = [];
    for (let i = 0; i <= n; i++) points.push(`${(i / n) * 100}% ${jag()}`);
    for (let i = 1; i <= n; i++) points.push(`calc(100% - ${jag()}) ${(i / n) * 100}%`);
    for (let i = n - 1; i >= 0; i--) points.push(`${(i / n) * 100}% calc(100% - ${jag()})`);
    for (let i = n - 1; i > 0; i--) points.push(`${jag()} ${(i / n) * 100}%`);
    document.documentElement.style.setProperty(`--torn-${name}`, `polygon(${points.join(',')})`);
  });
}

let ids = 0;

/** the game's name in its own lettering, cracked across by the rift, printed in three plates */
export function logo(cls = ''): string {
  const id = `rift${++ids}`, WIDE = 4000;
  const lines = ['THE BROKEN', 'DIMENSION'].map((text) => letteringPath(text, 6));
  let y = 0;
  const paths = lines.map(({ d, width }) => {
    const s = WIDE / width, at = y;
    y += 700 * s + 90;
    return `<path d="${d}" transform="translate(0 ${at.toFixed(0)}) scale(${s.toFixed(4)})"/>`;
  }).join('');
  const height = y - 90;
  // the crack runs rising from left to right across both lines
  const crack = [[-200, height * 0.72], [620, height * 0.6], [900, height * 0.68], [1700, height * 0.46], [1950, height * 0.56], [2750, height * 0.38], [3050, height * 0.45], [4200, height * 0.24]];
  const line = crack.map(([x, v]) => `${x},${v.toFixed(0)}`).join(' ');
  const half = (top: boolean, fill: string, extra = '') =>
    `<g clip-path="url(#${id}${top ? 't' : 'b'})"><use href="#${id}p" transform="translate(${top ? '34 -22' : '-34 22'})" fill="${fill}" ${extra}/></g>`;
  const plate = (name: string, fill: string) => `<g class="plate ${name}">${half(true, fill)}${half(false, fill)}</g>`;
  // the outline is given in the letters' own units, before they are scaled up
  const inked = 'stroke="#170d2b" stroke-width="80" paint-order="stroke"';
  return `<svg class="logo ${cls}" viewBox="-140 -140 ${WIDE + 300} ${(height + 300).toFixed(0)}" role="img" aria-label="The Broken Dimension">
    <defs><g id="${id}p">${paths}</g><clipPath id="${id}t" clipPathUnits="userSpaceOnUse"><polygon points="-300,-300 4300,-300 ${crack.slice().reverse().map(([x, v]) => `${x},${v.toFixed(0)}`).join(' ')}"/></clipPath>
    <clipPath id="${id}b" clipPathUnits="userSpaceOnUse"><polygon points="${line} 4300,${height + 300} -300,${height + 300}"/></clipPath></defs>
    <g transform="translate(46 62)" opacity=".8">${half(true, '#170d2b')}${half(false, '#170d2b')}</g>
    ${plate('cyan', '#46d9ee')}${plate('magenta', '#e0337f')}
    <g>${half(true, '#fff1dc', inked)}${half(false, '#ffd08a', inked)}</g>
    <polyline points="${line}" fill="none" stroke="#46d9ee" stroke-width="22" transform="translate(-8 -10)" class="crack"/>
    <polyline points="${line}" fill="none" stroke="#e0337f" stroke-width="12" transform="translate(8 14)" class="crack"/>
  </svg>`;
}

/** the city under the split sky, for the loading screen */
export function cityArt(): string {
  const r = rng(5), f = (v: number) => v.toFixed(0);
  const windows: string[] = [];
  const layer = (base: number, fill: string, edge: string, low: number, high: number, lit: number, warm: string[]) => {
    let out = '', x = -30;
    while (x < 1640) {
      const w = 46 + r() * 92, h = low + r() * (high - low), top = base - h;
      let body = `M${f(x)} 900V${f(top)}h${f(w)}V900z`;
      if (r() < 0.4) body += `M${f(x + w * 0.18)} ${f(top)}v${f(-20 - r() * 50)}h${f(w * 0.64)}V${f(top)}z`;
      out += `<path d="${body}" fill="${fill}"/><path d="M${f(x)} ${f(base)}V${f(top)}h${f(w)}" fill="none" stroke="${edge}" stroke-width="2.5"/>`;
      const extra = r();
      if (extra < 0.18) {
        // a water tower on legs
        const tx = x + w * 0.5, ty = top - 30;
        out += `<path d="M${f(tx - 16)} ${f(top)}l5 -14h22l5 14h-5l-4 -10h-14l-4 10zM${f(tx - 18)} ${f(top - 14)}v-30h36v30zM${f(tx - 20)} ${f(ty - 14)}l20 -16 20 16z" fill="${fill}"/>`;
      } else if (extra < 0.3) out += `<path d="M${f(x + w * 0.5 - 2)} ${f(top - 20)}l2 -${f(40 + r() * 60)} 2 ${f(40 + r() * 20)}z" fill="${fill}"/>`;
      for (let wy = top + 14; wy < Math.min(base - 8, 890); wy += 17) {
        for (let wx = x + 9; wx < x + w - 12; wx += 15) {
          if (r() < lit) windows.push(`<rect x="${f(wx)}" y="${f(wy)}" width="6" height="8" fill="${warm[Math.floor(r() * warm.length)]}"/>`);
        }
      }
      out += windows.splice(0).join('');
      x += w + 2 + r() * 10;
    }
    return out;
  };
  const far = layer(640, '#57267a', '#8f3f8f', 80, 260, 0.07, ['#ff9a6a', '#d86a9a']);
  const mid = layer(770, '#331858', '#63307e', 90, 300, 0.11, ['#ffc46a', '#ff8a5a', '#6fd8ea']);
  const near = layer(905, '#170d2b', '#3d2364', 90, 250, 0.09, ['#ffd27a', '#ffb648', '#46d9ee']);
  // a suspension bridge between the far towers and the middle ones
  const tower = (x: number) => `<path d="M${x} 720V430h14v290zM${x + 46} 720V430h14v290zM${x - 6} 430h72v16h-72zM${x + 14} 446q16 -2 16 44q0 -46 16 -44v-4h-32zM${x + 14} 545h32v12h-32z" fill="#26103f"/>`;
  let cables = 'M-40 560Q80 640 190 432M250 432Q420 760 590 432M650 432Q760 640 880 600';
  for (let x = 265; x < 590; x += 25) { const t = (x - 250) / 340; cables += `M${x} ${f(432 + 656 * t * (1 - t))}V668`; }
  const bridge = `<g>${tower(190)}${tower(590)}<path d="${cables}" fill="none" stroke="#26103f" stroke-width="4"/><path d="M-40 668H900v16H-40z" fill="#26103f"/><path d="M-40 668H900" stroke="#a04a88" stroke-width="3"/></g>`;
  const crack = 'M905 -10L872 92L948 150L906 236L992 300L962 372L1008 452M948 150L1040 178L1066 232M906 236L838 268L826 322M992 300L1062 318';
  const shards = Array.from({ length: 26 }, () => {
    const a = r() * Math.PI * 2, d = 60 + r() * 250, x = 940 + Math.cos(a) * d, y = 220 + Math.sin(a) * d * 0.75, s = 5 + r() * 18;
    return `<path d="M${f(x)} ${f(y)}l${f(s)} ${f(-s * r())} ${f(-s * 0.3)} ${f(s)}z" fill="${['#fff1dc', '#46d9ee', '#e0337f'][Math.floor(r() * 3)]}" opacity="${(0.45 + r() * 0.5).toFixed(2)}"/>`;
  }).join('');
  return `<svg class="city-art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <linearGradient id="art-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#120a24"/><stop offset=".34" stop-color="#3a1866"/><stop offset=".6" stop-color="#a72a78"/><stop offset=".75" stop-color="#ff7a52"/></linearGradient>
      <pattern id="art-dots" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><circle cx="5.5" cy="5.5" r="2.4" fill="#120a24"/></pattern>
      <linearGradient id="art-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>
      <mask id="art-top"><rect width="1600" height="520" fill="url(#art-fade)"/></mask>
      <clipPath id="art-sun"><circle cx="1150" cy="520" r="205"/></clipPath>
    </defs>
    <rect width="1600" height="900" fill="url(#art-sky)"/>
    <rect width="1600" height="520" fill="url(#art-dots)" opacity=".55" mask="url(#art-top)"/>
    <circle cx="1150" cy="520" r="205" fill="#ffb648"/>
    <g clip-path="url(#art-sun)" fill="#e0337f">${Array.from({ length: 9 }, (_, i) => `<rect x="900" y="${488 + i * 27}" width="500" height="${3 + i * 2}"/>`).join('')}</g>
    <g class="rift" fill="none" stroke-linejoin="bevel">
      <path d="${crack}" stroke="#e0337f" stroke-width="26" opacity=".35"/>
      <path d="${crack}" stroke="#46d9ee" stroke-width="8" transform="translate(-7 0)"/>
      <path d="${crack}" stroke="#e0337f" stroke-width="8" transform="translate(7 2)"/>
      <path d="${crack}" stroke="#fff1dc" stroke-width="5"/>
    </g>
    ${shards}${far}${bridge}${mid}${near}
  </svg>`;
}

const ICONS = {
  story: 'M2 5c3.5-2 7-1.6 10 .8C15 3.4 18.500 3 22 5v13.500c-3.500-2-7-1.6-10 .8-3-2.4-6.500-2.8-10-.8zM12 6v13',
  city: 'M2 21V11h5V4h6v8h4V8h5v13zM9 7h2M9 10h2M9 13h2M4 14h1M19 11h1',
  timer: 'M12 7a7.500 7.500 0 1 0 .01 0zM12 14.500V10M9 2.500h6M12 2.500V7M18 8.500l2-2',
  gear: 'M10.300 2h3.400l.5 3 2 .9 2.500-1.800 2.400 2.400-1.800 2.500.9 2 3 .5v3.400l-3 .5-.9 2 1.800 2.500-2.400 2.400-2.500-1.800-2 .9-.5 3h-3.400l-.5-3-2-.9-2.500 1.800-2.400-2.400 1.800-2.500-.9-2-3-.5v-3.400l3-.5.9-2L3.100 6.500l2.400-2.400L8 5.900l2-.9zM12 9a3 3 0 1 0 .01 0z',
  guide: 'M2 6h20v12H2zM5 9.500h2M9.500 9.500h2M14 9.500h2M18 9.500h1M5 12.500h2M9.500 12.500h2M14 12.500h2M7 15.500h10',
  map: 'M2 5l6.500-2.500 7 2.500L22 2.500V19l-6.500 2.500-7-2.500L2 21.500zM8.500 2.500V19M15.500 5v16.500',
  exit: 'M13 3H4v18h9M10 12h11M17 8l4 4-4 4',
  play: 'M6 3.500L20 12 6 20.500z',
  flag: 'M5 22V3M5 4h14l-3.500 4.500L19 13H5',
  again: 'M4 4v6h6M4.500 10a8 8 0 1 1-.5 4',
  wing: 'M2 9c6-1 9-4 11-6 0 4 3 6 9 6-4 2-4 5-4 8-2-2-4-2-6 0-1-3-4-5-10-8z',
  home: 'M3 11l9-8 9 8M5.500 9.500V21h13V9.500M10 21v-6h4v6',
};
export type IconName = keyof typeof ICONS;

export const icon = (name: IconName) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/** a printer's marks for a corner of the page: the target and the four inks */
export const printMarks = () => `<div class="marks" aria-hidden="true"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="9"/><circle cx="20" cy="20" r="3"/><path d="M20 3v34M3 20h34"/></svg><i></i><i></i><i></i><i></i></div>`;
