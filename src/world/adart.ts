// The artwork of the city's advertising, all for houses that do not exist: the
// goods themselves painted with light and shade, the bills for shows with their
// scenes, the travel pictures, and the loud price flashes. Drawn once onto the
// atlas of screens.ts.
import { rng } from '../core/math';

type G = CanvasRenderingContext2D;
/** brand, second line, small print, background from, to, ink */
export type AdText = [string, string, string, string, string, string];

/** what is shown and how it is laid out; `flash` the sticker, `cta` the button */
interface Plan { art?: Art; layout?: 'show' | 'view' | 'loud'; flash?: string; cta?: string; pop?: string }
type Art = 'can' | 'bottle' | 'cup' | 'bowl' | 'burger' | 'pizza' | 'cone' | 'shoe' | 'phone' | 'headphones' | 'watch' | 'car' | 'face' | 'specs' | 'camera' | 'comic' | 'jeans' | 'cat' | 'tooth' | 'kite' | 'parcel' | 'radio';

const PLANS: Record<string, Plan> = {
  FIZZWELL: { art: 'can', flash: 'NEW!', pop: '#ffd23a' }, NOVA: { art: 'bowl', cta: 'ORDER NOW', pop: '#ffe070' }, ORBITWAVE: { art: 'radio', cta: 'TUNE IN', pop: '#40e0ff' },
  'THE LAST': { layout: 'show', cta: 'TICKETS' }, ROOFTOP: { art: 'parcel', flash: 'FREE', cta: 'GET THE APP', pop: '#ff7a2a' }, KETTLE: { art: 'cup', pop: '#c8f0a0' },
  LUNA: { art: 'car', layout: 'loud', cta: 'CALL NOW', pop: '#f0c020' }, 'THE DAILY': { art: 'comic', flash: '50¢', pop: '#c8201c' }, VELOCITY: { art: 'shoe', flash: '−30%', cta: 'SHOP NOW', pop: '#ff5a2a' },
  'BIG SAL’S': { art: 'pizza', flash: '$1', pop: '#ffd23a' }, VERA: { art: 'face', layout: 'show', cta: 'LISTEN', pop: '#ffb0c0' }, NORTHBOUND: { layout: 'view', flash: '$59', cta: 'FLY', pop: '#ffd060' },
  GRANITE: { layout: 'view' }, ONTIME: { art: 'watch', pop: '#e8c070' }, HUSHWAVE: { art: 'headphones', flash: 'NEW', cta: 'SHOP NOW', pop: '#40e8ff' },
  'PIER NINE': { art: 'cone', pop: '#ff5a7a' }, MOONLIT: { layout: 'view', cta: 'VISIT' }, SLEEPY: { art: 'cup', flash: '$2', pop: '#ffb050' },
  TANGERINE: { art: 'phone', flash: '5G', cta: 'SWITCH', pop: '#2a1a5a' }, RIVERLINE: { layout: 'view', cta: 'RIDE' }, STARFALL: { layout: 'show', cta: 'TICKETS' },
  'BRIGHT EYE': { art: 'specs', flash: '2 FOR 1', pop: '#e83a6a' }, SNAPJACK: { art: 'camera', pop: '#ffc020' }, COPPER: { art: 'bowl', pop: '#ffd880' },
  CRISSCROSS: { art: 'jeans', layout: 'loud', flash: 'SALE', pop: '#e8503a' }, SKYHOOK: { layout: 'view' }, 'HAPPY TOOTH': { art: 'tooth', cta: 'BOOK', pop: '#ffe040' },
  ATLAS: { layout: 'view' }, 'VOLT UP': { art: 'can', flash: 'ZERO', pop: '#101404' }, HALCYON: { layout: 'view', cta: 'BOOK' },
  PAPERKITE: { art: 'kite', layout: 'loud', pop: '#ffe040' }, BOROUGH: { art: 'burger', flash: '$4.99', cta: 'ORDER', pop: '#c8201c' }, HALOGEN: { art: 'car', cta: 'TEST DRIVE', pop: '#40c8ff' },
  INKWELL: { art: 'comic', flash: '#1', pop: '#e82a5a' }, DOUBLE: { art: 'cone', flash: '2×', pop: '#ff6a90' }, BODEGA: { art: 'cat', pop: '#e8702a' },
  MERIDIAN: { layout: 'view', cta: 'TICKETS' }, FERNWOOD: { layout: 'view', cta: 'JOIN' }, GLASSHOUSE: { art: 'phone', flash: 'PANE 7', cta: 'PRE-ORDER', pop: '#5a3ae8' },
  'LATE SHIFT': { art: 'cup', flash: '24H', pop: '#ff5a5a' },
};

// ---------------------------------------------------------------- brushes

const path = (g: G, pts: number[]) => {
  g.beginPath();
  for (let i = 0; i < pts.length; i += 2) i ? g.lineTo(pts[i], pts[i + 1]) : g.moveTo(pts[i], pts[i + 1]);
  g.closePath();
};
const disc = (g: G, x: number, y: number, r: number, fill: string | CanvasGradient) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
const oval = (g: G, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, turn = 0) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2); g.fill(); };
const box = (g: G, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const ramp = (g: G, x0: number, y0: number, x1: number, y1: number, stops: string[]) => {
  const s = g.createLinearGradient(x0, y0, x1, y1);
  stops.forEach((c, i) => s.addColorStop(i / (stops.length - 1), c));
  return s;
};
/** lighter for k above nought, darker below */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [16, 8, 0].map((s) => { const c = (n >> s) & 255; return Math.round(k > 0 ? c + (255 - c) * k : c * (1 + k)).toString(16).padStart(2, '0'); }).join('');
}
/** across a round thing: dark edges, the light off to one side */
const round = (g: G, x0: number, x1: number, color: string) => ramp(g, x0, 0, x1, 0, [shade(color, -0.45), shade(color, 0.05), shade(color, 0.55), color, shade(color, -0.55)]);

function text(g: G, s: string, x: number, y: number, size: number, max: number, weight = '900', align: CanvasTextAlign = 'left') {
  g.font = `${weight} ${size}px system-ui, sans-serif`;
  g.textAlign = align;
  g.save();
  g.translate(x, y);
  g.scale(Math.min(1, max / g.measureText(s).width), 1);
  g.fillText(s, 0, 0);
  g.restore();
}

/** the goods, painted about the origin in a square some 200 across */
function goods(g: G, art: Art, label: string, brand: string, pop: string, ink: string) {
  const r = rng(label.length * 977 + art.length * 31);
  // the shadow it stands on
  oval(g, 6, 92, 74, 13, 'rgba(0,0,0,0.32)');
  switch (art) {
    case 'can': {
      box(g, -48, -84, 96, 172, 14, round(g, -48, 48, label));
      oval(g, 0, -84, 46, 11, '#c8ccd4'); oval(g, 0, -84, 36, 7, '#8a909c'); box(g, -8, -90, 20, 8, 4, '#e8ecf4');
      g.fillStyle = round(g, -48, 48, pop); path(g, [-48, 2, 48, -34, 48, 18, -48, 54]); g.fill();
      g.fillStyle = '#ffffff'; g.save(); g.rotate(-0.36); text(g, brand, 0, 14, 30, 86, '900', 'center'); g.restore();
      // cold beads on the metal
      for (let i = 0; i < 70; i++) { const x = -42 + r() * 84, y = -74 + r() * 150, s = 0.8 + r() * 2.6; disc(g, x, y, s, 'rgba(255,255,255,0.55)'); disc(g, x + s * 0.3, y + s * 0.4, s * 0.6, 'rgba(0,0,0,0.18)'); }
      break;
    }
    case 'bottle': {
      box(g, -36, -36, 72, 124, 22, round(g, -36, 36, label)); box(g, -15, -76, 30, 48, 8, round(g, -15, 15, label)); box(g, -18, -90, 36, 20, 4, round(g, -18, 18, pop));
      box(g, -36, 4, 72, 46, 2, '#fff6e8'); g.fillStyle = label; text(g, brand, 0, 35, 22, 64, '900', 'center');
      break;
    }
    case 'cup': {
      g.fillStyle = round(g, -56, 56, '#f4ece0'); path(g, [-56, -44, 56, -44, 40, 88, -40, 88]); g.fill();
      g.fillStyle = round(g, -52, 52, label); path(g, [-50, -2, 50, -2, 44, 50, -44, 50]); g.fill();
      box(g, -62, -60, 124, 20, 8, round(g, -62, 62, '#3a2a22')); oval(g, 0, -60, 54, 8, '#4a362c');
      g.fillStyle = '#ffffff'; text(g, brand, 0, 32, 22, 82, '900', 'center');
      g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 7; g.lineCap = 'round';
      for (const u of [-24, 6, 32]) { g.beginPath(); for (let v = -68; v > -112; v -= 4) g.lineTo(u + Math.sin(v / 9) * 8, v); g.stroke(); }
      break;
    }
    case 'bowl': {
      g.strokeStyle = '#c89a5a'; g.lineWidth = 7; g.lineCap = 'round';
      for (const k of [0, 16]) { g.beginPath(); g.moveTo(24 + k, -14); g.lineTo(66 + k, -92); g.stroke(); }
      oval(g, 0, 0, 82, 26, '#f4e8d8'); oval(g, 0, 2, 72, 20, '#e8a030');
      g.strokeStyle = '#ffe49a'; g.lineWidth = 5;
      for (let i = 0; i < 11; i++) { g.beginPath(); const x = -58 + i * 11; g.moveTo(x, 0); g.bezierCurveTo(x + 14, -24 - r() * 14, x + 24, 16, x + 34, -2); g.stroke(); }
      oval(g, -26, -8, 17, 12, '#fff8ea'); disc(g, -26, -8, 7, '#f8a818'); oval(g, 30, -6, 20, 9, '#d8503a', -0.3);
      for (let i = 0; i < 16; i++) box(g, -50 + r() * 100, -14 + r() * 20, 8, 4, 2, '#3a9a3a');
      g.fillStyle = ramp(g, -82, 0, 82, 0, [shade(label, -0.4), shade(label, 0.4), label, shade(label, -0.5)]);
      g.beginPath(); g.moveTo(-82, 2); g.bezierCurveTo(-72, 66, -40, 88, 0, 88); g.bezierCurveTo(40, 88, 72, 66, 82, 2); g.bezierCurveTo(40, 34, -40, 34, -82, 2); g.fill();
      g.fillStyle = '#ffffff'; text(g, brand, 0, 66, 22, 96, '900', 'center');
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      for (const u of [-30, 4]) { g.beginPath(); for (let v = -30; v > -90; v -= 4) g.lineTo(u + Math.sin(v / 9) * 8, v); g.stroke(); }
      break;
    }
    case 'burger': {
      const bun = (y: number, top: boolean) => {
        g.fillStyle = ramp(g, 0, y - 46, 0, y + 20, ['#f8c468', '#d8862a', '#a85a18']);
        g.beginPath();
        if (top) { g.moveTo(-78, y); g.bezierCurveTo(-78, y - 74, 78, y - 74, 78, y); g.closePath(); }
        else g.roundRect(-76, y, 152, 26, [6, 6, 22, 22]);
        g.fill();
      };
      bun(58, false);
      box(g, -82, 36, 164, 24, 12, ramp(g, 0, 36, 0, 60, ['#7a3a18', '#3a1608']));
      g.fillStyle = '#ffc828'; path(g, [-80, 30, 80, 30, 80, 40, 50, 40, 40, 58, 28, 40, -48, 40, -58, 52, -66, 40, -80, 40]); g.fill();
      box(g, -78, 14, 156, 18, 9, '#d8341c'); box(g, -76, 2, 152, 14, 7, '#7a2a50');
      g.fillStyle = '#5ab830'; g.beginPath(); g.moveTo(-86, 4);
      for (let x = -86; x <= 86; x += 12) g.quadraticCurveTo(x + 6, -14 + (x % 24 ? 26 : 2), x + 12, 2);
      g.lineTo(86, -6); g.lineTo(-86, -6); g.fill();
      bun(-4, true);
      for (let i = 0; i < 24; i++) oval(g, -54 + r() * 108, -46 + r() * 28, 4.2, 2.2, '#fff0c8', r() * 3);
      oval(g, -26, -40, 26, 8, 'rgba(255,255,255,0.25)', -0.2);
      break;
    }
    case 'pizza': {
      g.save(); g.rotate(-0.16);
      g.fillStyle = ramp(g, 0, -60, 0, 80, ['#ffd45a', '#f0a02c']); path(g, [-84, -52, 84, -52, 4, 96]); g.fill();
      box(g, -92, -78, 184, 32, 16, ramp(g, 0, -78, 0, -46, ['#f0b862', '#a86020']));
      for (const [x, y, s] of [[-40, -24, 20], [28, -28, 18], [-8, 16, 19], [22, 30, 11], [-4, 60, 10]]) { disc(g, x, y, s, '#b82a18'); disc(g, x - s * 0.25, y - s * 0.25, s * 0.55, '#d8452a'); for (let i = 0; i < 5; i++) disc(g, x + (r() - 0.5) * s, y + (r() - 0.5) * s, 1.8, '#7a1408'); }
      for (let i = 0; i < 22; i++) box(g, -50 + r() * 100, -40 + r() * 60, 7, 4, 2, '#3a8a2a');
      g.fillStyle = '#ffe07a'; path(g, [-36, 36, -26, 48, -30, 78, -38, 74]); g.fill();
      g.restore();
      break;
    }
    case 'cone': {
      g.fillStyle = ramp(g, -40, 0, 40, 0, ['#a86a24', '#f0b45a', '#8a5018']); path(g, [-40, 6, 40, 6, 0, 96]); g.fill();
      g.strokeStyle = 'rgba(90,50,10,0.55)'; g.lineWidth = 2.5;
      for (let k = -3; k < 4; k++) { g.beginPath(); g.moveTo(k * 14 - 14, 6); g.lineTo(k * 6 + 8, 70); g.moveTo(k * 14 + 14, 6); g.lineTo(k * 6 - 8, 70); g.stroke(); }
      const scoop = (x: number, y: number, c: string) => {
        const lit = g.createRadialGradient(x - 14, y - 18, 4, x, y, 44);
        lit.addColorStop(0, shade(c, 0.6)); lit.addColorStop(0.55, c); lit.addColorStop(1, shade(c, -0.3));
        disc(g, x, y, 40, lit);
        for (let i = -2; i <= 2; i++) disc(g, x + i * 17, y + 28 + Math.abs(i) * -3 + (i % 2) * 6, 11, shade(c, -0.08));
      };
      scoop(0, -14, label); scoop(-2, -60, pop);
      disc(g, 6, -100, 11, '#d81c3a'); g.strokeStyle = '#3a6a1a'; g.lineWidth = 3; g.beginPath(); g.moveTo(6, -108); g.quadraticCurveTo(14, -122, 26, -118); g.stroke();
      break;
    }
    case 'shoe': {
      g.save(); g.rotate(-0.2);
      g.fillStyle = ramp(g, 0, -50, 0, 46, [shade(pop, 0.35), pop, shade(pop, -0.4)]);
      g.beginPath(); g.moveTo(-92, 34); g.bezierCurveTo(-96, -8, -84, -40, -58, -44); g.bezierCurveTo(-40, -20, -20, -12, -4, -16); g.lineTo(34, 2); g.bezierCurveTo(70, 8, 98, 14, 98, 36); g.lineTo(-92, 40); g.fill();
      box(g, -96, 32, 196, 26, 13, ramp(g, 0, 32, 0, 58, ['#ffffff', '#b8bcc8']));
      box(g, -96, 52, 196, 9, 4, '#20242c');
      g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.lineCap = 'round';
      for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(-32 + k * 15, -12 + k * 4); g.lineTo(-14 + k * 15, -28 + k * 6); g.stroke(); }
      g.strokeStyle = ink; g.lineWidth = 9; g.beginPath(); g.moveTo(-70, 16); g.quadraticCurveTo(-10, 30, 62, 10); g.stroke();
      g.restore();
      for (let k = 0; k < 3; k++) box(g, -108, -30 + k * 26, 36 - k * 6, 5, 2, 'rgba(255,255,255,0.65)');
      break;
    }
    case 'phone': {
      g.save(); g.rotate(0.12);
      box(g, -50, -100, 100, 190, 18, ramp(g, -50, 0, 50, 0, ['#5a606c', '#15171d', '#3a3f4a']));
      box(g, -44, -93, 88, 176, 13, ramp(g, -40, -90, 40, 80, [pop, shade(label, 0.2), label]));
      box(g, -16, -88, 32, 9, 5, '#0a0a10');
      g.fillStyle = '#ffffff'; text(g, '9:41', 0, -46, 30, 70, '300', 'center');
      for (let i = 0; i < 12; i++) box(g, -36 + (i % 4) * 20, -22 + Math.floor(i / 4) * 24, 16, 16, 5, ['#ff6a5a', '#ffd040', '#50d890', '#60b0ff', '#c080ff', '#ffffff'][(i * 5) % 6]);
      box(g, -36, 56, 72, 16, 8, 'rgba(255,255,255,0.8)');
      g.fillStyle = 'rgba(255,255,255,0.14)'; path(g, [-44, -93, 4, -93, -44, 40]); g.fill();
      g.restore();
      break;
    }
    case 'headphones': {
      g.strokeStyle = ramp(g, -70, -80, 70, 0, ['#e8ecf4', '#5a606c']); g.lineWidth = 18; g.beginPath(); g.arc(0, 0, 70, Math.PI, 0); g.stroke();
      g.strokeStyle = '#1a1c24'; g.lineWidth = 8; g.beginPath(); g.arc(0, 0, 62, Math.PI * 1.15, -Math.PI * 0.15); g.stroke();
      for (const s of [-1, 1]) { box(g, s * 70 - 24, -10, 48, 82, 22, round(g, s * 70 - 24, s * 70 + 24, pop)); box(g, s * 48 - 9, -2, 18, 66, 9, '#1a1c24'); disc(g, s * 74, 30, 13, 'rgba(255,255,255,0.45)'); }
      break;
    }
    case 'watch': {
      box(g, -30, -104, 60, 208, 12, round(g, -30, 30, '#4a3428'));
      for (let y = -96; y < 100; y += 12) box(g, -24, y, 48, 2, 1, 'rgba(255,255,255,0.18)');
      disc(g, 0, 0, 70, ramp(g, -60, -60, 60, 60, ['#fff0c0', '#a87828', '#f8d888', '#7a5418']));
      disc(g, 0, 0, 58, '#101420');
      g.fillStyle = '#e8ecf4';
      for (let i = 0; i < 12; i++) { g.save(); g.rotate((i * Math.PI) / 6); g.fillRect(-2, -52, 4, i % 3 ? 7 : 14); g.restore(); }
      g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(-24, -20); g.lineTo(0, 0); g.lineTo(30, -26); g.stroke();
      g.strokeStyle = '#ff4a3a'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 14); g.lineTo(6, -46); g.stroke(); disc(g, 0, 0, 5, '#ff4a3a');
      oval(g, -20, -28, 26, 12, 'rgba(255,255,255,0.14)', -0.7); box(g, 68, -9, 14, 18, 3, '#c89a40');
      break;
    }
    case 'car': {
      g.save(); g.translate(0, 18);
      g.fillStyle = ramp(g, 0, -56, 0, 40, [shade(pop, 0.55), pop, shade(pop, -0.55)]);
      g.beginPath(); g.moveTo(-104, 36); g.quadraticCurveTo(-106, 0, -74, -6); g.quadraticCurveTo(-46, -54, 6, -54); g.quadraticCurveTo(50, -50, 70, -8); g.quadraticCurveTo(108, -2, 106, 36); g.closePath(); g.fill();
      g.fillStyle = ramp(g, -50, -48, 40, -10, ['#bfe8ff', '#1a2a44']);
      g.beginPath(); g.moveTo(-60, -8); g.quadraticCurveTo(-38, -44, 0, -46); g.lineTo(0, -8); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(8, -46); g.quadraticCurveTo(42, -42, 56, -8); g.lineTo(8, -8); g.closePath(); g.fill();
      box(g, -102, 16, 206, 6, 3, 'rgba(255,255,255,0.4)'); box(g, 90, 4, 16, 9, 4, '#fff4c0'); box(g, -105, 6, 10, 12, 3, '#ff3a2a');
      for (const x of [-60, 62]) { disc(g, x, 38, 27, '#0c0c10'); disc(g, x, 38, 16, '#c8ccd8'); for (let i = 0; i < 6; i++) { g.save(); g.translate(x, 38); g.rotate((i * Math.PI) / 3); g.fillStyle = '#6a707c'; g.fillRect(-2.5, 3, 5, 13); g.restore(); } disc(g, x, 38, 5, '#3a3e48'); }
      g.restore();
      break;
    }
    case 'face': {
      // a singer in profile against her own moon
      disc(g, 0, -8, 92, ramp(g, -60, -90, 60, 70, [shade(pop, 0.5), '#e86a8a']));
      g.fillStyle = '#1a0c1c';
      g.beginPath(); g.moveTo(-10, -84); g.bezierCurveTo(44, -86, 56, -40, 46, -14); g.lineTo(62, 14); g.lineTo(46, 20); g.bezierCurveTo(50, 46, 40, 56, 16, 54); g.lineTo(22, 98); g.lineTo(-58, 98); g.bezierCurveTo(-30, 46, -96, 36, -76, -26); g.bezierCurveTo(-68, -64, -40, -82, -10, -84); g.fill();
      g.strokeStyle = '#ffd0a0'; g.lineWidth = 4; g.beginPath(); g.moveTo(8, -78); g.bezierCurveTo(48, -70, 52, -34, 46, -14); g.lineTo(60, 12); g.stroke();
      disc(g, -26, 14, 9, '#ffd060');
      break;
    }
    case 'specs': {
      for (const s of [-1, 1]) {
        box(g, s * 50 - 42, -34, 84, 68, 30, '#1a1420');
        box(g, s * 50 - 33, -25, 66, 50, 22, ramp(g, s * 50 - 30, -30, s * 50 + 30, 30, ['#c8f0ff', '#3a7ac8', '#1a2a5a']));
        g.fillStyle = 'rgba(255,255,255,0.55)'; path(g, [s * 50 - 22, -22, s * 50 - 4, -22, s * 50 - 28, 14, s * 50 - 32, 0]); g.fill();
      }
      g.strokeStyle = '#1a1420'; g.lineWidth = 9; g.beginPath(); g.arc(0, -6, 14, Math.PI * 1.1, -Math.PI * 0.1); g.stroke();
      break;
    }
    case 'camera': {
      box(g, -92, -46, 184, 120, 16, ramp(g, 0, -46, 0, 74, ['#5a6070', '#1c1f28'])); box(g, -54, -72, 70, 34, 8, '#2a2e38'); box(g, 40, -60, 34, 18, 4, '#e83a2a');
      box(g, -92, -20, 184, 16, 0, pop);
      disc(g, -4, 16, 54, '#0c0e14'); disc(g, -4, 16, 44, '#8a90a0'); disc(g, -4, 16, 36, '#10131c');
      disc(g, -4, 16, 25, ramp(g, -24, -6, 20, 40, ['#9ad8ff', '#1a2a6a', '#3a0a4a'])); disc(g, -16, 4, 9, 'rgba(255,255,255,0.75)'); disc(g, 8, 28, 4, 'rgba(255,255,255,0.5)');
      break;
    }
    case 'comic': {
      g.save(); g.rotate(-0.12);
      box(g, -66, -92, 132, 180, 3, '#fdf8e8'); box(g, -58, -84, 116, 34, 2, pop); g.fillStyle = '#ffffff'; text(g, brand, 0, -59, 26, 106, '900', 'center');
      box(g, -58, -44, 116, 124, 2, ramp(g, 0, -44, 0, 80, ['#3ac0e8', '#f8d040']));
      g.fillStyle = '#ffffff'; path(g, [-30, -30, -8, -14, 16, -36, 14, -8, 46, -12, 22, 8, 50, 30, 14, 24, 10, 54, -6, 28, -34, 46, -26, 18, -54, 8, -24, -2]); g.fill();
      g.fillStyle = '#e82a3a'; text(g, 'ZAP!', 0, 20, 32, 80, '900', 'center');
      for (let y = 44; y < 76; y += 9) box(g, -48, y, 96 - ((y * 7) % 23), 4, 2, 'rgba(40,20,60,0.6)');
      g.restore();
      break;
    }
    case 'jeans': {
      g.fillStyle = ramp(g, -60, 0, 60, 0, ['#1c3a6a', '#4a78b8', '#26467a', '#4a78b8', '#16305a']);
      path(g, [-56, -92, 56, -92, 66, 96, 20, 96, 2, -18, -2, -18, -20, 96, -66, 96]); g.fill();
      box(g, -56, -92, 112, 18, 3, '#16305a'); g.strokeStyle = '#e8b050'; g.lineWidth = 2.5; g.setLineDash([6, 4]);
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 52, -72); g.quadraticCurveTo(s * 22, -70, s * 18, -44); g.stroke(); g.beginPath(); g.moveTo(s * 56, -70); g.lineTo(s * 62, 92); g.stroke(); }
      g.setLineDash([]); disc(g, 0, -83, 5, '#e8b050'); box(g, 18, -90, 22, 12, 2, '#a86a2a');
      break;
    }
    case 'cat': {
      box(g, 26, 18, 66, 70, 8, round(g, 26, 92, pop)); oval(g, 59, 18, 33, 8, '#c8ccd4'); g.fillStyle = '#fff4e0'; text(g, 'TUNA', 59, 62, 20, 56, '900', 'center');
      const fur = '#2a2430';
      oval(g, -30, 46, 46, 50, fur); disc(g, -30, -24, 40, fur);
      g.fillStyle = fur; path(g, [-68, -36, -60, -84, -32, -56]); g.fill(); path(g, [8, -36, 0, -84, -28, -56]); g.fill();
      for (const x of [-46, -14]) { oval(g, x, -28, 9, 11, '#f8d030'); oval(g, x, -28, 2.6, 9, '#100c14'); }
      g.fillStyle = '#e8808a'; path(g, [-35, -12, -25, -12, -30, -6]); g.fill();
      g.strokeStyle = '#d8d0e0'; g.lineWidth = 1.6; for (const s of [-1, 1]) for (const k of [-4, 2, 8]) { g.beginPath(); g.moveTo(-30 + s * 14, -8); g.lineTo(-30 + s * 48, -10 + k); g.stroke(); }
      break;
    }
    case 'tooth': {
      g.fillStyle = ramp(g, -60, -70, 60, 60, ['#ffffff', '#f0f8ff', '#b8d8e8']);
      g.beginPath(); g.moveTo(0, -62); g.bezierCurveTo(40, -92, 86, -58, 68, -4); g.bezierCurveTo(54, 36, 58, 92, 32, 90); g.bezierCurveTo(14, 88, 20, 34, 0, 34); g.bezierCurveTo(-20, 34, -14, 88, -32, 90); g.bezierCurveTo(-58, 92, -54, 36, -68, -4); g.bezierCurveTo(-86, -58, -40, -92, 0, -62); g.fill();
      disc(g, -22, -22, 8, '#20404a'); disc(g, 22, -22, 8, '#20404a');
      g.strokeStyle = '#20404a'; g.lineWidth = 6; g.lineCap = 'round'; g.beginPath(); g.arc(0, -12, 24, 0.25, Math.PI - 0.25); g.stroke();
      for (const [x, y, s] of [[74, -66, 18], [-78, 30, 12]]) { g.fillStyle = pop; path(g, [x, y - s, x + s * 0.28, y - s * 0.28, x + s, y, x + s * 0.28, y + s * 0.28, x, y + s, x - s * 0.28, y + s * 0.28, x - s, y, x - s * 0.28, y - s * 0.28]); g.fill(); }
      break;
    }
    case 'kite': {
      const c = ['#ff4a5a', '#ffd030', '#30c0e8', '#58d060'];
      [[0, -96, 62, -30], [62, -30, 0, 46], [0, 46, -62, -30], [-62, -30, 0, -96]].forEach(([ax, ay, bx, by], i) => { g.fillStyle = c[i]; path(g, [0, -30, ax, ay, bx, by]); g.fill(); });
      g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -96); g.lineTo(0, 46); g.moveTo(-62, -30); g.lineTo(62, -30); g.stroke();
      g.beginPath(); g.moveTo(0, 46); g.bezierCurveTo(30, 62, -34, 76, 6, 100); g.stroke();
      for (let i = 0; i < 3; i++) { g.fillStyle = c[(i + 1) % 4]; const x = [14, -10, 2][i], y = 58 + i * 17; path(g, [x - 12, y - 6, x, y, x - 12, y + 6]); g.fill(); path(g, [x + 12, y - 6, x, y, x + 12, y + 6]); g.fill(); }
      break;
    }
    case 'parcel': {
      g.save(); g.rotate(0.08);
      g.fillStyle = '#d89a52'; path(g, [-70, -26, 0, -56, 70, -26, 0, 4]); g.fill();
      g.fillStyle = '#a86a30'; path(g, [-70, -26, 0, 4, 0, 82, -70, 50]); g.fill();
      g.fillStyle = '#c08040'; path(g, [70, -26, 0, 4, 0, 82, 70, 50]); g.fill();
      g.fillStyle = pop; path(g, [-44, -37, 26, -7, 26, 22, 12, 14, -2, 26, -2, 3, -58, -21]); g.fill();
      g.restore();
      for (let k = 0; k < 3; k++) box(g, -112 + k * 8, -10 + k * 26, 34, 6, 3, '#ffffff');
      break;
    }
    case 'radio': {
      g.strokeStyle = pop; g.lineCap = 'round';
      for (let i = 1; i < 4; i++) { g.lineWidth = 9 - i * 1.6; for (const s of [-1, 1]) { g.beginPath(); g.arc(0, -40, 26 + i * 24, s > 0 ? -0.7 : Math.PI - 0.7, s > 0 ? 0.7 : Math.PI + 0.7); g.stroke(); } }
      g.strokeStyle = '#d8dce8'; g.lineWidth = 6; g.beginPath(); g.moveTo(20, -8); g.lineTo(0, -44); g.stroke(); disc(g, 0, -46, 8, pop);
      box(g, -72, -8, 144, 92, 16, ramp(g, 0, -8, 0, 84, ['#e8503a', '#8a2018']));
      disc(g, -32, 38, 30, '#20141a'); for (let i = 6; i < 28; i += 7) { g.strokeStyle = '#6a4a52'; g.lineWidth = 2.5; g.beginPath(); g.arc(-32, 38, i, 0, Math.PI * 2); g.stroke(); }
      box(g, 10, 12, 50, 24, 4, '#fff0c0'); g.fillStyle = '#20141a'; text(g, '98.4', 35, 30, 17, 44, '800', 'center'); disc(g, 22, 58, 10, '#f4e8d8'); disc(g, 48, 58, 10, '#f4e8d8');
      break;
    }
  }
}

const bright = (c: string) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.6 + (n & 255) * 0.1 > 140; };

/** a sticker with the price or the news on it */
function sticker(g: G, label: string, x: number, y: number, r: number, color: string) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.18);
  const pts: number[] = [];
  for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, k = i % 2 ? r * 0.86 : r; pts.push(Math.cos(a) * k, Math.sin(a) * k); }
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.translate(3, 4); path(g, pts); g.fill(); g.translate(-3, -4);
  g.fillStyle = color; path(g, pts); g.fill();
  g.fillStyle = bright(color) ? '#1a0c10' : '#ffffff';
  g.textBaseline = 'middle';
  text(g, label, 0, 2, r * 0.66, r * 1.55, '900', 'center');
  g.restore();
}

function button(g: G, label: string, x: number, y: number, h: number, back: string, ink: string, align: 'left' | 'center') {
  g.font = `900 ${h * 0.55}px system-ui, sans-serif`;
  const w = g.measureText(label).width + h * 1.3, left = align === 'center' ? x - w / 2 : x;
  box(g, left, y, w, h, h / 2, back);
  g.fillStyle = ink; g.textBaseline = 'middle';
  text(g, label, left + w / 2, y + h / 2 + 1, h * 0.55, w, '900', 'center');
  g.textBaseline = 'alphabetic';
}

// ---------------------------------------------------------------- layouts

/** a place, painted: sky, water or lawns, and what stands there */
function view(g: G, name: string, w: number, h: number, from: string, to: string) {
  const r = rng(name.length * 131 + name.charCodeAt(0));
  const low = h * 0.68;
  g.fillStyle = ramp(g, 0, 0, 0, low, [from, shade(to, 0.1), shade(to, 0.45)]);
  g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(w * 0.7, low - 20, 4, w * 0.7, low - 20, w * 0.45);
  glow.addColorStop(0, 'rgba(255,220,150,0.75)'); glow.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  disc(g, w * 0.7, low - h * 0.12, Math.min(w, h) * 0.09, '#fff0c0');
  for (let i = 0; i < 9; i++) oval(g, r() * w, r() * low * 0.55, 20 + r() * 50, 3 + r() * 5, 'rgba(255,255,255,0.22)');
  const lawn = name === 'MOONLIT' || name === 'FERNWOOD';
  // the far line of it: towers, or hills over the water and the gardens
  g.fillStyle = shade(to, -0.4);
  if (!lawn && name !== 'RIVERLINE') for (let x = 0; x < w; x += 8 + r() * 16) g.fillRect(x, low - 8 - r() * r() * h * 0.26, 8 + r() * 12, h * 0.4);
  else { g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w + 16; x += 16) g.lineTo(x, low - 22 - Math.sin(x / 70 + 1) * 18 - r() * 8); g.lineTo(w, h); g.fill(); }
  if (name === 'MERIDIAN' || name === 'SKYHOOK' || name === 'ATLAS' || name === 'GRANITE') {
    const x = w * (w > h ? 0.7 : 0.62), top = h * 0.14;
    g.fillStyle = ramp(g, x - 30, 0, x + 30, 0, ['#8ab0d8', '#e8f4ff', '#3a5478']);
    path(g, [x - 30, low + 40, x - 24, top + 46, x - 10, top + 40, x - 8, top + 12, x, top - 16, x + 8, top + 12, x + 10, top + 40, x + 24, top + 46, x + 30, low + 40]); g.fill();
    g.fillStyle = 'rgba(20,30,60,0.45)'; for (let y = top + 50; y < low + 30; y += 9) g.fillRect(x - 24, y, 48, 3);
  }
  // water or lawn at the foot
  g.fillStyle = ramp(g, 0, low, 0, h, lawn ? ['#3a7a34', '#0e2a14'] : [shade(to, -0.15), shade(from, -0.6)]);
  g.fillRect(0, low + 6, w, h);
  if (lawn) {
    for (let i = 0; i < 90; i++) { const x = r() * w, y = low + 14 + r() * (h - low - 14), s = 2 + ((y - low) / (h - low)) * 5; disc(g, x, y, s, ['#ff5a8a', '#ffd040', '#ffffff', '#b070ff'][(r() * 4) | 0]); }
    for (let i = 0; i < 9; i++) { const x = r() * w, y = low + 8 - r() * 8; box(g, x - 2, y - 6, 4, 22, 2, '#2a1a10'); disc(g, x, y - 14, 12 + r() * 10, shade('#2a6a2a', r() * 0.25)); }
  } else {
    for (let i = 0; i < 70; i++) box(g, r() * w, low + 10 + r() * (h - low - 12), 6 + r() * 30, 2, 1, 'rgba(255,235,190,0.5)');
  }
  if (name === 'RIVERLINE') {
    const x = w * 0.66, y = low + 16;
    g.fillStyle = '#f4f8fc'; path(g, [x - 70, y, x + 76, y, x + 56, y + 24, x - 60, y + 24]); g.fill();
    box(g, x - 46, y - 24, 88, 26, 4, '#e8eef4'); box(g, x - 10, y - 46, 18, 24, 2, '#e8503a');
    for (let k = -38; k < 36; k += 15) box(g, x + k, y - 17, 9, 11, 2, '#2a4a7a');
  }
  if (name === 'NORTHBOUND') {
    g.save(); g.translate(w * 0.66, h * 0.26); g.rotate(-0.24);
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(-160, 8); g.lineTo(-52, 2); g.stroke();
    oval(g, 0, 0, 56, 9, '#ffffff'); g.fillStyle = '#c8d0e0'; path(g, [-6, 2, 20, 2, -24, 40, -34, 38]); g.fill(); path(g, [-2, -2, 16, -2, -18, -30, -28, -28]); g.fill();
    g.fillStyle = '#e85a3a'; path(g, [-50, -2, -36, -4, -54, -28, -64, -28]); g.fill();
    g.restore();
  }
  if (name === 'HALCYON') for (let i = 0; i < 40; i++) disc(g, r() * w, r() * low * 0.6, 0.8 + r() * 1.4, '#ffffff');
}

/** the night of a show: beams, a crowd of heads, and what the piece is about */
function stage(g: G, name: string, w: number, h: number, from: string, to: string) {
  const r = rng(name.length * 59);
  g.fillStyle = ramp(g, 0, 0, w * 0.4, h, [from, to]);
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 4; i++) {
    const x = w * (0.1 + i * 0.27), lean = (r() - 0.5) * w * 0.5;
    g.fillStyle = ['rgba(255,120,170,0.16)', 'rgba(120,200,255,0.16)', 'rgba(255,220,120,0.18)', 'rgba(190,130,255,0.16)'][i];
    path(g, [x, -10, x + 8, -10, x + lean + 60, h, x + lean - 60, h]); g.fill();
  }
  for (let i = 0; i < 60; i++) disc(g, r() * w, r() * h * 0.8, 0.6 + r() * 1.8, 'rgba(255,240,200,0.7)');
  if (name === 'THE LAST') {
    const x = w * (w > h ? 0.76 : 0.5), y = h * (w > h ? 0.72 : 0.66);
    disc(g, x, y - 30, 52, '#ffb060');
    g.fillStyle = '#08060f'; path(g, [x - 86, y, x + 92, y, x + 66, y + 24, x - 70, y + 24]); g.fill();
    g.fillRect(x - 46, y - 26, 92, 28); g.fillRect(x - 8, y - 54, 18, 30);
    for (let k = -38; k < 36; k += 16) box(g, x + k, y - 18, 8, 11, 2, '#ffd257');
  }
  if (name === 'STARFALL') {
    for (let i = 0; i < 3; i++) {
      const x = w > h ? w * (0.66 + i * 0.13) : w * (0.28 + i * 0.22), y = h * ((w > h ? 0.55 : 0.62) - (i % 2) * 0.2);
      g.strokeStyle = 'rgba(255,220,150,0.6)'; g.lineWidth = 5; g.beginPath(); g.moveTo(x - 66, y - 46); g.lineTo(x - 10, y - 8); g.stroke();
      g.fillStyle = '#fff4e0'; path(g, [x - 16, y - 12, x + 24, y + 4, x - 8, y + 2, x - 14, y + 18]); g.fill();
    }
  }
  for (let x = -6; x < w + 12; x += 17 + r() * 9) { const y = h - 8 - r() * 12; disc(g, x, y, 9 + r() * 4, 'rgba(0,0,0,0.75)'); g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillRect(x - 11, y + 5, 22, 20); }
}

/** one advertisement, filling w × h from the origin; `mark` draws the house's own sign */
export function drawAd(g: G, ad: AdText, w: number, h: number, mark: (x: number, y: number, s: number) => void) {
  const [a, b, small, from, to, ink] = ad;
  const plan = PLANS[a] ?? {};
  const tall = h >= w * 0.9, even = tall && h < w * 1.2;
  const pop = plan.pop ?? '#ffd23a';
  g.textBaseline = 'alphabetic';
  if (plan.layout === 'view' || plan.layout === 'show') {
    if (plan.layout === 'view') view(g, a, w, h, from, to);
    else stage(g, a, w, h, from, to);
    if (plan.art) {
      g.save(); g.translate(tall ? w * 0.5 : w * 0.77, tall ? h * 0.58 : h * 0.55);
      const s = Math.min(w, h) / (tall ? 330 : 250);
      g.scale(s, s);
      goods(g, plan.art, from, a, pop, ink);
      g.restore();
    }
    // the name across the head of the bill, over a dusk that keeps it legible
    g.fillStyle = ramp(g, 0, 0, 0, h * 0.72, ['rgba(0,0,0,0.65)', 'rgba(0,0,0,0.45)', 'rgba(0,0,0,0)']); g.fillRect(0, 0, w, h * 0.72);
    g.fillStyle = '#ffffff';
    g.textBaseline = 'alphabetic';
    if (tall) {
      text(g, a, w / 2, h * 0.14, even ? 40 : 52, w - 22, '900', 'center');
      text(g, b, w / 2, h * 0.245, even ? 40 : 52, w - 22, '900', 'center');
      g.fillStyle = pop; text(g, small.toUpperCase(), w / 2, h * 0.3, 16, w - 26, '700', 'center');
    } else {
      text(g, a, 22, h * 0.28, 56, w * 0.58);
      text(g, b, 22, h * 0.51, 56, w * 0.58);
      g.fillStyle = pop; text(g, small.toUpperCase(), 24, h * 0.62, 18, w * 0.55, '700');
    }
    if (plan.cta) button(g, plan.cta, tall ? w / 2 : 22, h - (tall ? 46 : 52), tall ? 30 : 34, '#ffffff', '#101018', tall ? 'center' : 'left');
    if (plan.flash) sticker(g, plan.flash, w - 46, tall ? h * 0.4 : 46, tall ? 34 : 36, pop);
    return;
  }
  const loud = plan.layout === 'loud';
  g.fillStyle = ramp(g, 0, 0, w * 0.8, h, [from, to]);
  g.fillRect(0, 0, w, h);
  const cx = tall ? w * 0.5 : w * 0.76, cy = tall ? h * (even ? 0.33 : 0.34) : h * 0.5;
  const light = g.createRadialGradient(cx, cy, 4, cx, cy, Math.max(w, h) * 0.55);
  light.addColorStop(0, 'rgba(255,255,255,0.4)'); light.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = light; g.fillRect(0, 0, w, h);
  g.save();
  if (loud) {
    // the house's name run huge and faint across the whole board, on the slant
    g.globalAlpha = 0.14; g.translate(w / 2, h / 2); g.rotate(-0.2); g.fillStyle = ink;
    for (let k = -3; k <= 3; k++) text(g, `${a} ${a} ${a}`, (k % 2) * 60, k * 66, 68, w * 2.6, '900', 'center');
  } else {
    // a round of the second colour behind the goods
    g.globalAlpha = 0.85; g.fillStyle = shade(pop, -0.1);
    g.beginPath(); g.arc(cx, cy + 4, Math.min(w, h) * (tall ? 0.33 : 0.38), 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.25; g.beginPath(); g.arc(cx, cy + 4, Math.min(w, h) * (tall ? 0.41 : 0.47), 0, Math.PI * 2); g.fill();
  }
  g.restore();
  const size = Math.min(w, h) / (tall ? (even ? 390 : 300) : 236);
  if (plan.art) { g.save(); g.translate(cx, cy); g.scale(size, size); goods(g, plan.art, plan.art === 'phone' ? from : shade(from, 0.12), a, pop, ink); g.restore(); }
  else mark(cx, cy, Math.min(w, h) * 0.36);
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  if (tall) {
    text(g, a, w / 2, h * 0.67, even ? 44 : 56, w - 22, '900', 'center');
    text(g, b, w / 2, h * (even ? 0.81 : 0.765), even ? 44 : 56, w - 22, '900', 'center');
    text(g, small, w / 2, h * (even ? 0.875 : 0.84), even ? 17 : 22, w - 26, '600', 'center');
    if (plan.cta) button(g, plan.cta, w / 2, h - (even ? 28 : 56), even ? 22 : 32, ink, to, 'center');
  } else {
    // the little sign by the name
    mark(36, h * 0.15, 17);
    g.fillStyle = ink;
    text(g, a, 22, h * 0.45, 66, w * 0.51);
    text(g, b, 22, h * 0.69, 66, w * 0.51);
    text(g, small, 24, h * 0.8, 19, w * 0.51, '600');
    if (plan.cta) button(g, plan.cta, 22, h - 42, 30, ink, to, 'left');
  }
  if (plan.flash) sticker(g, plan.flash, tall ? w - 44 : w * 0.57, tall ? h * (even ? 0.13 : 0.08) : h * 0.18, even ? 30 : 36, pop === from ? '#ffffff' : pop);
  // a thin printed edge
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10);
}
