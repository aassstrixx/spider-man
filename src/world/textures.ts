import { CanvasTexture, SRGBColorSpace } from 'three';

// Billboards and signs for invented brands, painted on canvas so no external art is needed.
const ADS: [string, string, string, string, string, string][] = [
  ['КРАФТ', 'КОЛА', '#ff2f7d', '#5a0f6e', '#ffe7b0', 'газ и настроение'],
  ['NOVA', 'NOODLES', '#ff9a1f', '#8a1a4a', '#fff2d0', 'open 24/7'],
  ['ОРБИТА', 'РАДИО', '#10c8c0', '#141a6a', '#eafcff', '98.4 FM'],
  ['ПИКСЕЛЬ', 'КИНО', '#6a2ad0', '#12083a', '#ffd257', 'новый сеанс в 23:00'],
  ['КРЫША', 'ЭКСПРЕСС', '#1a44c8', '#0a0e3a', '#62ffd8', 'доставка за 20 минут'],
  ['МОРЕ', 'ЧАЯ', '#12a070', '#063a48', '#f0ffd8', 'бабл-ти на углу'],
  ['LUNA', 'TAXI', '#ffc21f', '#e0453a', '#140a3a', 'звони: 5-55-55'],
  ['ТИРАЖ', 'СЕГОДНЯ', '#ffd9b0', '#ff7a6a', '#3a0f4a', 'вся правда на бумаге'],
  ['HYPER', 'SNEAKERS', '#ff5a2a', '#9a0f7a', '#ffffff', 'беги по стенам*'],
  ['БРУКЛИН', 'ПИЦЦА', '#d8243a', '#4a0a3a', '#ffdc7a', 'кусок за доллар'],
];

export const AD_COUNT = ADS.length;

export function billboardTexture(i: number): CanvasTexture {
  const [a, b, from, to, fg, sub] = ADS[i % ADS.length];
  return canvasTexture(512, 256, (g) => {
    const wash = g.createLinearGradient(0, 0, 420, 256);
    wash.addColorStop(0, from);
    wash.addColorStop(1, to);
    g.fillStyle = wash; g.fillRect(0, 0, 512, 256);
    // one bold shape per advert: a setting sun, a ring or a stack of waves
    g.save();
    g.globalAlpha = 0.42;
    g.fillStyle = fg; g.strokeStyle = fg; g.lineWidth = 22;
    if (i % 3 === 0) {
      g.beginPath(); g.arc(404, 112, 92, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.fillStyle = wash;
      for (let y = 128; y < 210; y += 22) g.fillRect(300, y, 212, 4 + (y - 128) / 10);
    } else if (i % 3 === 1) {
      for (let r = 36; r < 150; r += 44) { g.beginPath(); g.arc(440, 60, r, 0, Math.PI * 2); g.stroke(); }
    } else {
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        for (let x = 250; x <= 512; x += 8) g.lineTo(x, 60 + k * 44 + Math.sin(x / 34 + k) * 18);
        g.stroke();
      }
    }
    g.restore();
    g.textBaseline = 'alphabetic';
    g.font = '900 94px system-ui, sans-serif';
    g.fillStyle = fg;
    g.shadowColor = 'rgba(10,4,30,0.55)'; g.shadowBlur = 14; g.shadowOffsetY = 5;
    for (const [text, y] of [[a, 112], [b, 196]] as const) {
      g.save();
      g.translate(24, y);
      g.scale(Math.min(1, 440 / g.measureText(text).width), 1);
      g.fillText(text, 0, 0);
      g.restore();
    }
    g.font = '700 28px system-ui, sans-serif';
    g.fillText(sub, 28, 234);
  });
}

const SHOPS = ['DELI · 24H', 'PIZZA', 'BODEGA LUNA', 'LAUNDROMAT', 'PHARMACY', 'BOOKS', 'BARBER SHOP', 'RECORDS',
  'BAGELS', 'FLOWERS', 'NOODLE BAR', 'HARDWARE', 'CAFÉ VERDE', 'SNEAKERS', 'BAKERY', 'TATTOO'];
const SIGN_COLORS: [string, string][] = [['#3a0a2a', '#ff6a9a'], ['#062a30', '#5affd8'], ['#141046', '#ffd257'], ['#2a0e4a', '#c79cff'], ['#3a1406', '#ffa23a'], ['#08244a', '#6ad8ff']];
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

/** lit box sign above a shop window */
export function shopTexture(i: number): CanvasTexture {
  return canvasTexture(320, 64, (g) => {
    const [bg, fg] = SIGN_COLORS[i % SIGN_COLORS.length];
    g.fillStyle = bg; g.fillRect(0, 0, 320, 64);
    g.shadowColor = fg; g.shadowBlur = 10;
    g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(6, 6, 308, 52);
    g.fillStyle = fg;
    g.font = `800 34px ${i % 2 ? 'Georgia, serif' : 'system-ui, sans-serif'}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(SHOPS[i % SHOPS.length], 160, 34, 290);
  });
}

/** vertical neon sign: glass tubing around stacked letters */
export function neonTexture(i: number): CanvasTexture {
  return canvasTexture(96, 384, (g) => {
    const [color, frame] = [['#ff3d8f', '#45dcff'], ['#3dffd8', '#ff5ab0'], ['#ffc23a', '#ff4a5a'], ['#a878ff', '#45ffd0']][i % 4];
    g.fillStyle = '#12082a'; g.fillRect(0, 0, 96, 384);
    g.shadowBlur = 16;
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
      g.fillStyle = 'rgba(255,255,255,0.55)'; g.shadowBlur = 0; g.fillText(ch, 48, y); g.shadowBlur = 16;
    });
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
