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
  // halftone sweep and a burst shape for a printed-poster feel
  g.fillStyle = fg; g.globalAlpha = 0.22;
  for (let y = 0; y < 256; y += 14) for (let x = (y / 14) % 2 ? 7 : 0; x < 512; x += 14) {
    g.beginPath(); g.arc(x, y, Math.max(0.5, (x / 512) * 6), 0, Math.PI * 2); g.fill();
  }
  g.beginPath();
  for (let k = 0; k < 24; k++) {
    const r = k % 2 ? 60 : 140, t = (k / 24) * Math.PI * 2;
    g.lineTo(400 + Math.cos(t) * r, 70 + Math.sin(t) * r);
  }
  g.fill();
  g.globalAlpha = 1;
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
