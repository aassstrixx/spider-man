import { CanvasTexture, SRGBColorSpace } from 'three';
import { SIGNS, type Business } from './businesses';

// Shop signs, blade signs and the clock face, painted on canvas so no external art is needed.
const SIGN_COLORS: [string, string][] = [['#2a0e14', '#ffd9b0'], ['#24160e', '#fff0d8'], ['#10163a', '#ffd257'], ['#f0e6d0', '#3a1e14'], ['#341206', '#ffc890'], ['#0a1e3a', '#dceaff']];
/** how each kind of establishment letters its name */
const LOOK: Partial<Record<Business, [string, string, string]>> = {
  bank: ['#c9b98c', '#1c160c', '700 30px Georgia, serif'],
  cinema: ['#f4ead2', '#2a1210', '900 34px system-ui, sans-serif'],
  theatre: ['#240a10', '#ffdfa8', '700 32px Georgia, serif'],
};
const NEON = ['HOTEL', 'JAZZ', 'DINER', 'CINEMA', 'PIZZA', 'RAMEN', 'BOOKS', 'CAFE', 'DELI', 'NAILS', 'BAR', 'PHARMACY'];
/** more shop fronts than there are places of note, so that a street does not repeat */
const MORE: [Business, string][] = [
  ['shop', 'GOLDEN CRUST BAGELS'], ['shop', 'SUNRISE GROCERY'], ['shop', 'V & R LOCKSMITH'], ['shop', 'LINDEN DRY CLEANERS'], ['shop', 'KOSTA’S SHOE REPAIR'],
  ['shop', 'UPTOWN OPTICIANS'], ['shop', 'PAPER MOON GIFTS'], ['shop', 'CITY CYCLE WORKS'], ['shop', 'NINE LIVES PET SUPPLY'], ['shop', 'MARGO VINTAGE'],
  ['cafe', 'JUNIPER JUICE BAR'], ['cafe', 'LITTLE ANCHOR CAFÉ'], ['cafe', 'CRUMB & CO.'], ['diner', 'JADE LANTERN KITCHEN'], ['diner', 'EL FARO TAQUERIA'],
  ['diner', 'OLIVE & THYME'], ['diner', 'SMOKEHOUSE 88'], ['diner', 'CURRY CORNER'], ['shop', 'ABACUS PRINT & COPY'], ['shop', 'PINE STREET WINES'],
  ['shop', 'TOP NOTCH TAILORS'], ['shop', 'CLOUD NINE MATTRESS'], ['bank', 'HARBOR TRUST'], ['shop', 'ZED ELECTRONICS'],
];
const NAMES: [Business, string][] = [...SIGNS, ...MORE];
/** the big stores round the great square */
const FLAGSHIPS = ['STARFALL', 'VELOCITY', 'PAPERKITE TOYS', 'HUSHWAVE', 'ORBITWAVE', 'GLASSHOUSE', 'CRISSCROSS', 'BRIGHT EYE', 'FIZZWELL WORLD', 'MERIDIAN', 'ATLAS & OWL', 'HALCYON'];
/** neon that hangs inside the glass */
const WINDOW = ['OPEN', 'PIZZA', 'ATM', 'COFFEE', 'BAGELS', 'TAROT', '24 HOURS', 'HOT SLICE', 'FLOWERS', 'NAILS', 'DELI', 'KEYS'];
/** white lettering on the glass */
const LETTERS = ['EST. 1974', 'FRESH EVERY DAY', 'WE DELIVER', 'SINCE 1958', 'CASH & CARDS', 'WALK-INS WELCOME'];

export const SHOP_COUNT = NAMES.length;
export const NEON_COUNT = NEON.length;
export const FLAGSHIP_FIRST = 80, FLAGSHIP_COUNT = FLAGSHIPS.length;
export const WINDOW_FIRST = 100, WINDOW_COUNT = WINDOW.length;
export const LETTER_FIRST = 120, LETTER_COUNT = LETTERS.length;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const ATLAS_W = 1280, ATLAS_H = 1792, CLOCK_X = 1024, BLADES_Y = 1088;

/** where a sign sits in the atlas, as [x, y, width, height] in pixels */
function place(kind: 'sign' | 'vsign' | 'clock', variant: number): [number, number, number, number] {
  if (kind === 'vsign') return [(variant % NEON_COUNT) * 80, BLADES_Y, 80, 384];
  if (kind === 'clock') return [CLOCK_X, BLADES_Y, 256, 256];
  if (variant >= LETTER_FIRST) { const i = (variant - LETTER_FIRST) % LETTER_COUNT; return [(i % 3) * 320, 1664 + Math.floor(i / 3) * 64, 320, 64]; }
  if (variant >= WINDOW_FIRST) { const i = (variant - WINDOW_FIRST) % WINDOW_COUNT; return [(i % 6) * 192, 1536 + Math.floor(i / 6) * 64, 192, 64]; }
  if (variant >= FLAGSHIP_FIRST) { const i = (variant - FLAGSHIP_FIRST) % FLAGSHIP_COUNT; return [(i % 4) * 320, 896 + Math.floor(i / 4) * 64, 320, 64]; }
  const i = variant % SHOP_COUNT;
  return [(i % 4) * 320, Math.floor(i / 4) * 64, 320, 64];
}

/** where a sign sits in the atlas, as [u, v, width, height] in texture space */
export function signRect(kind: 'sign' | 'vsign' | 'clock', variant: number): [number, number, number, number] {
  const [x, y, w, h] = place(kind, variant);
  return [x / ATLAS_W, 1 - (y + h) / ATLAS_H, w / ATLAS_W, h / ATLAS_H];
}

/** every sign and the clock face on one sheet, so that a street's signs are one draw */
export function signAtlas(): CanvasTexture {
  return canvasTexture(ATLAS_W, ATLAS_H, (g) => {
    const cell = (kind: 'sign' | 'vsign' | 'clock', variant: number, draw: () => void) => {
      const [x, y] = place(kind, variant);
      g.save(); g.translate(x, y); draw(); g.restore();
    };
    for (let i = 0; i < SHOP_COUNT; i++) cell('sign', i, () => shopSign(g, i));
    for (let i = 0; i < FLAGSHIP_COUNT; i++) cell('sign', FLAGSHIP_FIRST + i, () => flagship(g, i));
    for (let i = 0; i < NEON_COUNT; i++) cell('vsign', i, () => bladeSign(g, i));
    for (let i = 0; i < WINDOW_COUNT; i++) cell('sign', WINDOW_FIRST + i, () => windowNeon(g, i));
    for (let i = 0; i < LETTER_COUNT; i++) cell('sign', LETTER_FIRST + i, () => lettering(g, i));
    cell('clock', 0, () => clockFace(g));
  });
}

/** the name of a great store: big letters in light on a dark band */
function flagship(g: CanvasRenderingContext2D, i: number) {
  const [bg, fg] = [['#0c0c14', '#ffffff'], ['#a8101c', '#fff4e0'], ['#f4f0e6', '#14141c'], ['#0a2a5a', '#7ae0ff'], ['#161018', '#ffc83a'], ['#e8b414', '#1a1004']][i % 6];
  g.fillStyle = bg; g.fillRect(0, 0, 320, 64);
  g.fillStyle = fg;
  g.fillRect(0, 2, 320, 2); g.fillRect(0, 60, 320, 2);
  g.font = `900 ${i % 3 === 1 ? 'italic ' : ''}40px ${i % 3 === 2 ? 'Georgia, serif' : 'system-ui, sans-serif'}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(FLAGSHIPS[i], 160, 34, 296);
}

/** (drawn on nothing: only the tube and its letters show) */
function windowNeon(g: CanvasRenderingContext2D, i: number) {
  const color = ['#ff4a5a', '#6a9cff', '#ffc23a', '#ffe6b8', '#ff7ad0'][i % 5];
  g.strokeStyle = color; g.lineWidth = 3;
  g.beginPath(); g.roundRect(5, 5, 182, 54, 24); g.stroke();
  g.fillStyle = color;
  g.font = '800 30px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(WINDOW[i], 96, 34, 160);
}

function lettering(g: CanvasRenderingContext2D, i: number) {
  g.fillStyle = '#f4ecd8';
  g.font = 'italic 700 34px Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(LETTERS[i], 160, 30, 300);
  g.fillRect(70, 52, 180, 3);
}

/** lit box sign above a door or a shop window */
function shopSign(g: CanvasRenderingContext2D, i: number) {
  const [kind, name] = NAMES[i];
  const look = LOOK[kind];
  const [bg, fg] = look ?? SIGN_COLORS[i % SIGN_COLORS.length];
  g.fillStyle = bg; g.fillRect(0, 0, 320, 64);
  g.strokeStyle = fg; g.lineWidth = 2; g.strokeRect(5, 5, 310, 54);
  g.fillStyle = fg;
  g.font = look?.[2] ?? `800 30px ${i % 2 ? 'Georgia, serif' : 'system-ui, sans-serif'}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(name, 160, 34, 290);
}

/** vertical neon sign: glass tubing around stacked letters */
function bladeSign(g: CanvasRenderingContext2D, i: number) {
    const [color, frame] = [['#ff5a6a', '#ffd9b0'], ['#ffd9a0', '#ff6a4a'], ['#ffc23a', '#fff0d0'], ['#bfe0ff', '#ff6a6a']][i % 4];
    g.save(); g.scale(80 / 96, 1);
    g.fillStyle = '#12082a'; g.fillRect(0, 0, 96, 384);
    g.shadowBlur = 10;
    g.strokeStyle = frame; g.shadowColor = frame; g.lineWidth = 4;
    g.strokeRect(7, 7, 82, 370);
    g.shadowColor = color;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const letters = [...NEON[i % NEON.length]];
    const step = 350 / letters.length;
    g.font = `900 ${Math.min(52, step)}px system-ui, sans-serif`;
    letters.forEach((ch, k) => {
      const y = 17 + step * (k + 0.5);
      g.fillStyle = color; g.fillText(ch, 48, y);
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.shadowBlur = 0; g.fillText(ch, 48, y); g.shadowBlur = 10;
    });
    g.restore();
}

function clockFace(g: CanvasRenderingContext2D) {
    g.fillStyle = '#f6ecd4'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#2b2233'; g.lineWidth = 10; g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.lineWidth = i % 3 ? 5 : 10;
      g.beginPath(); g.moveTo(128 + Math.sin(a) * 96, 128 - Math.cos(a) * 96); g.lineTo(128 + Math.sin(a) * 114, 128 - Math.cos(a) * 114); g.stroke();
    }
    g.lineCap = 'round';
    g.lineWidth = 12; g.beginPath(); g.moveTo(128, 128); g.lineTo(78, 100); g.stroke();
    g.lineWidth = 8; g.beginPath(); g.moveTo(128, 128); g.lineTo(150, 42); g.stroke();
}
