import { CanvasTexture, SRGBColorSpace } from 'three';
import { SIGNS, type Business } from './businesses';

// Shop signs, blade signs and the clock face, painted on canvas so no external art is needed.
const SIGN_COLORS: [string, string][] = [['#2a0e14', '#ffd9b0'], ['#0a2420', '#dfffe8'], ['#10163a', '#ffd257'], ['#f0e6d0', '#3a1e14'], ['#341206', '#ffc890'], ['#0a1e3a', '#dceaff']];
/** how each kind of establishment letters its name */
const LOOK: Partial<Record<Business, [string, string, string]>> = {
  bank: ['#c9b98c', '#1c160c', '700 30px Georgia, serif'],
  cinema: ['#f4ead2', '#2a1210', '900 34px system-ui, sans-serif'],
  theatre: ['#240a10', '#ffdfa8', '700 32px Georgia, serif'],
};
const NEON = ['HOTEL', 'JAZZ', 'DINER', 'CINEMA', 'ARCADE', 'RAMEN', 'THEATRE', 'CAFE'];
export const SHOP_COUNT = SIGNS.length;
export const NEON_COUNT = NEON.length;

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const ATLAS_W = 1280, ATLAS_H = 896, CLOCK_X = 800;

/** where a sign sits in the atlas, as [u, v, width, height] in texture space */
export function signRect(kind: 'sign' | 'vsign' | 'clock', variant: number): [number, number, number, number] {
  const at = (x: number, y: number, w: number, h: number): [number, number, number, number] => [x / ATLAS_W, 1 - (y + h) / ATLAS_H, w / ATLAS_W, h / ATLAS_H];
  if (kind === 'vsign') return at((variant % NEON_COUNT) * 96, 512, 96, 384);
  if (kind === 'clock') return at(CLOCK_X, 512, 256, 256);
  const i = variant % SHOP_COUNT;
  return at((i % 4) * 320, Math.floor(i / 4) * 64, 320, 64);
}

/** every sign and the clock face on one sheet, so that a street's signs are one draw */
export function signAtlas(): CanvasTexture {
  return canvasTexture(ATLAS_W, ATLAS_H, (g) => {
    const cell = (x: number, y: number, draw: () => void) => { g.save(); g.translate(x, y); draw(); g.restore(); };
    for (let i = 0; i < SHOP_COUNT; i++) cell((i % 4) * 320, Math.floor(i / 4) * 64, () => shopSign(g, i));
    for (let i = 0; i < NEON_COUNT; i++) cell(i * 96, 512, () => bladeSign(g, i));
    cell(CLOCK_X, 512, () => clockFace(g));
  });
}

/** lit box sign above a door or a shop window */
function shopSign(g: CanvasRenderingContext2D, i: number) {
  const [kind, name] = SIGNS[i];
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
