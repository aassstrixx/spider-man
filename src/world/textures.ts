import { CanvasTexture, SRGBColorSpace } from 'three';

// Billboards for invented brands, painted on canvas so no external art is needed.
const ADS: [string, string, string, string, string][] = [
  ['КРАФТ', 'КОЛА', '#ff4f87', '#fff3d6', 'газ и настроение'],
  ['NOVA', 'NOODLES', '#ffb224', '#1c1840', 'open 24/7'],
  ['ОРБИТА', 'РАДИО', '#14c4b4', '#10142e', '98.4 FM'],
  ['ПИКСЕЛЬ', 'КИНО', '#4a2f9e', '#ffd257', 'новый сеанс в 23:00'],
  ['КРЫША', 'ЭКСПРЕСС', '#2a2f8f', '#7dffe0', 'доставка за 20 минут'],
  ['МОРЕ', 'ЧАЯ', '#1f8a62', '#f6ffe8', 'бабл-ти на углу'],
  ['LUNA', 'TAXI', '#ffd257', '#161a45', 'звони: 5-55-55'],
  ['ТИРАЖ', 'СЕГОДНЯ', '#efe6cf', '#c2326b', 'вся правда на бумаге'],
  ['HYPER', 'SNEAKERS', '#ff6b35', '#fff', 'беги по стенам*'],
  ['БРУКЛИН', 'ПИЦЦА', '#b5252f', '#ffe9b0', 'кусок за доллар'],
];

export const AD_COUNT = ADS.length;

export function billboardTexture(i: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d')!;
  const [a, b, bg, fg, sub] = ADS[i % ADS.length];
  g.fillStyle = bg; g.fillRect(0, 0, 512, 256);
  const shade = g.createLinearGradient(0, 0, 512, 256);
  shade.addColorStop(0, 'rgba(255,255,255,0.18)');
  shade.addColorStop(1, 'rgba(0,0,0,0.28)');
  g.fillStyle = shade; g.fillRect(0, 0, 512, 256);
  g.textBaseline = 'alphabetic';
  g.font = '900 92px system-ui, sans-serif';
  g.lineWidth = 12; g.strokeStyle = bg; g.fillStyle = fg;
  for (const [text, y] of [[a, 104], [b, 190]] as const) {
    g.save();
    g.translate(24, y);
    g.scale(Math.min(1, 460 / g.measureText(text).width), 1);
    g.strokeText(text, 0, 0); g.fillText(text, 0, 0);
    g.restore();
  }
  g.font = 'italic 700 30px system-ui, sans-serif';
  g.fillText(sub, 28, 232);
  g.strokeStyle = fg; g.lineWidth = 10; g.strokeRect(5, 5, 502, 246);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const SHOPS = ['DELI · 24H', 'PIZZA', 'BODEGA LUNA', 'LAUNDROMAT', 'PHARMACY', 'BOOKS', 'BARBER SHOP', 'RECORDS',
  'BAGELS', 'FLOWERS', 'NOODLE BAR', 'HARDWARE', 'CAFÉ VERDE', 'SNEAKERS', 'BAKERY', 'TATTOO'];
const SIGN_COLORS: [string, string][] = [['#a8262f', '#ffe9b0'], ['#14413d', '#aef5dc'], ['#1d2450', '#ffd257'], ['#f0e6cf', '#8c2f3c'], ['#2a1c3c', '#ff7fb0'], ['#e59a28', '#2b1a12']];
const NEON = ['HOTEL', 'JAZZ', 'DINER', 'CINEMA', 'ARCADE', 'RAMEN', 'THEATRE', 'LIQUOR'];
export const SHOP_COUNT = SHOPS.length;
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

/** painted board above a shop window */
export function shopTexture(i: number): CanvasTexture {
  return canvasTexture(320, 64, (g) => {
    const [bg, fg] = SIGN_COLORS[i % SIGN_COLORS.length];
    g.fillStyle = bg; g.fillRect(0, 0, 320, 64);
    g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(5, 5, 310, 54);
    g.fillStyle = fg;
    g.font = `800 34px ${i % 2 ? 'Georgia, serif' : 'system-ui, sans-serif'}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(SHOPS[i % SHOPS.length], 160, 34, 290);
  });
}

/** vertical neon sign with stacked letters */
export function neonTexture(i: number): CanvasTexture {
  return canvasTexture(96, 384, (g) => {
    const color = ['#ff5d8f', '#4dffe0', '#ffd257', '#b98cff'][i % 4];
    g.fillStyle = '#171128'; g.fillRect(0, 0, 96, 384);
    g.strokeStyle = color; g.lineWidth = 5; g.strokeRect(6, 6, 84, 372);
    g.fillStyle = color; g.shadowColor = color; g.shadowBlur = 14;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const letters = [...NEON[i % NEON.length]];
    const step = 350 / letters.length;
    g.font = `900 ${Math.min(52, step)}px system-ui, sans-serif`;
    letters.forEach((ch, k) => g.fillText(ch, 48, 17 + step * (k + 0.5)));
  });
}

export function clockTexture(): CanvasTexture {
  return canvasTexture(256, 256, (g) => {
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
  });
}
