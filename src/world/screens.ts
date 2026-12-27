// Screens and billboards: one atlas of advertising for invented brands, drawn on
// canvas, and one instanced draw per patch of city. Some are printed boards lit by
// their own lamps, the rest are LED screens that change, scroll and shimmer.
import {
  BoxGeometry, CanvasTexture, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshToonMaterial,
  PlaneGeometry, Quaternion, ShaderMaterial, SRGBColorSpace, UniformsLib, UniformsUtils, Vector3,
} from 'three';
import type { Screen } from './layout';
import { worldGradient, worldUniforms } from './materials';
import { skyUniform } from './sky';
import { rng } from '../core/math';

const SIZE_X = 4096, SIZE_Y = 3072;
const WIDE = 40, TALL = 16, SQUARE = 16, TICKERS = 2;

type Motif = 'sun' | 'rings' | 'waves' | 'bottle' | 'bowl' | 'rocket' | 'shoe' | 'profile' | 'skyline' | 'note' | 'leaf' | 'ticket' | 'wing' | 'ball' | 'star' | 'eye' | 'cup' | 'auto' | 'lens';
/** brand, second line, small print, background from, to, ink, motif */
type Ad = [string, string, string, string, string, string, Motif];
const ADS: Ad[] = [
  ['FIZZWELL', 'COLA', 'sparkle all night', '#c8163c', '#5a0614', '#fff0d8', 'bottle'],
  ['NOVA', 'NOODLES', 'open 24/7', '#f07a14', '#8a2008', '#fff4dc', 'bowl'],
  ['ORBITWAVE', 'RADIO', '98.4 on your dial', '#0c6a8a', '#081a3a', '#e8fbff', 'rings'],
  ['THE LAST', 'FERRY', 'a new musical · nightly at 8', '#2a1a5a', '#08060f', '#ffd257', 'ticket'],
  ['ROOFTOP', 'EXPRESS', 'dinner in 20 minutes', '#1440a8', '#06102e', '#f4f8ff', 'rocket'],
  ['KETTLE', '& FERN', 'tea on every corner', '#0e7a54', '#05332c', '#effff0', 'leaf'],
  ['LUNA', 'CABS', 'call 5-55-55', '#f0b414', '#a85a08', '#140c04', 'auto'],
  ['THE DAILY', 'LANTERN', 'all the city, every morning', '#e8e0d0', '#b8ac98', '#141014', 'skyline'],
  ['VELOCITY', 'SNEAKERS', 'made for running late', '#101014', '#2a2a34', '#ff5a2a', 'shoe'],
  ['BIG SAL’S', 'PIZZA', 'a slice for a dollar', '#a81a28', '#3a0810', '#ffd878', 'ball'],
  ['VERA', 'LUNE', 'MIDNIGHT ALBUM · out now', '#d8c4b4', '#7a5a5c', '#20100f', 'profile'],
  ['NORTHBOUND', 'AIRWAYS', 'straight into the sunset', '#0a3a7a', '#e08a5a', '#ffffff', 'wing'],
  ['GRANITE', 'BANK', 'steady since 1911', '#0e2a20', '#04100c', '#d8c48a', 'skyline'],
  ['ONTIME', 'WATCHES', 'to the very minute', '#14141c', '#343446', '#f0f0f4', 'rings'],
  ['HUSHWAVE', 'HEADPHONES', 'hear the city', '#6a1a8a', '#1a0626', '#aef4ff', 'note'],
  ['PIER NINE', 'GELATO', 'from the water, with love', '#ffd0c8', '#f08a8a', '#4a1420', 'waves'],
  ['MOONLIT', 'GARDENS', 'flowers all year round', '#0c1c4a', '#4a1a5a', '#ffe08a', 'leaf'],
  ['SLEEPY', 'PIGEON', 'coffee to go', '#3a2418', '#120a06', '#ffe4c0', 'cup'],
  ['TANGERINE', 'MOBILE', 'talk without borders', '#f46414', '#7a1c04', '#ffffff', 'waves'],
  ['RIVERLINE', 'FERRIES', 'every 12 minutes', '#0a4a5a', '#04141c', '#dff8ff', 'waves'],
  ['STARFALL', 'CINEMA', 'now showing · PAPER COMETS', '#14080e', '#4a0a20', '#ffd060', 'star'],
  ['BRIGHT EYE', 'OPTICAL', 'see the whole skyline', '#e8f0f4', '#a8c4d8', '#10263a', 'eye'],
  ['SNAPJACK', 'CAMERAS', 'catch him if you can', '#101820', '#26465a', '#ffe070', 'lens'],
  ['COPPER', 'KETTLE SOUP', 'warm in any weather', '#8a3a10', '#3a1404', '#ffe8c8', 'bowl'],
  ['CRISSCROSS', 'DENIM', 'stitched downtown', '#16305a', '#0a1428', '#f4e8d0', 'star'],
  ['SKYHOOK', 'ELEVATORS', 'going up', '#1a1a1e', '#4a4a56', '#ffc020', 'rocket'],
  ['HAPPY TOOTH', 'DENTAL', 'smile, you’re on 42nd floor', '#14a8b0', '#08606a', '#ffffff', 'star'],
  ['ATLAS', '& OWL', 'insurance for tall places', '#241c4a', '#0c0820', '#e8d8a0', 'eye'],
  ['VOLT UP', 'ENERGY', 'stay up with the lights', '#c8f018', '#4a7a08', '#101404', 'sun'],
  ['HALCYON', 'HOTEL', 'quiet rooms, loud views', '#3a0c24', '#14040e', '#f0c8a0', 'skyline'],
  ['PAPERKITE', 'TOYS', 'two floors of wonder', '#ff5a90', '#a81a58', '#fff4f8', 'wing'],
  ['BOROUGH', 'BURGER', 'stacked like the skyline', '#e8a818', '#a83a10', '#2a0c04', 'ball'],
  ['HALOGEN', 'MOTORS', 'drive the glow', '#0a0a0e', '#2a3448', '#d8e8ff', 'auto'],
  ['INKWELL', 'COMICS', 'new issue every Friday', '#f4e040', '#f08a10', '#1a0c2a', 'star'],
  ['DOUBLE', 'SCOOP', 'creamery since 1958', '#b8f0e0', '#58b8a8', '#0c3a34', 'sun'],
  ['BODEGA', 'CAT FOOD', 'approved by the night manager', '#f0e8d8', '#d8a058', '#3a1c08', 'eye'],
  ['MERIDIAN', 'TOWER', 'the view from 90 floors', '#1c4a8a', '#0a1a3a', '#ffffff', 'skyline'],
  ['FERNWOOD', 'PARK RUN', 'sunday · 9 a.m.', '#2a8a3a', '#0c3a18', '#f0ffe0', 'leaf'],
  ['GLASSHOUSE', 'PHONES', 'the Pane 7 is here', '#dfe4ee', '#8a94b0', '#14182a', 'lens'],
  ['LATE SHIFT', 'DINER', 'pie until sunrise', '#0a5a5a', '#062a30', '#ff9a8a', 'cup'],
];
const NEWS = [
  'THE CITY NEVER SLEEPS  •  FERRIES RUN ALL NIGHT  •  LINDENS IN BLOOM AT MOONLIT GARDENS  •  WHO IS THE KID IN BLACK?  •  ',
  'MARKETS: GRANITE +2.4  •  ORBITWAVE −0.8  •  WEATHER: 18°, CLEAR  •  CENTRAL GARDEN: CONCERT AT THE BANDSTAND  •  ',
];

function motif(g: CanvasRenderingContext2D, kind: Motif, x: number, y: number, s: number, ink: string, bg: string) {
  g.save();
  g.translate(x, y);
  g.scale(s / 100, s / 100);
  g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = 7; g.lineCap = 'round'; g.lineJoin = 'round';
  const path = (pts: number[], close = true) => {
    g.beginPath();
    for (let i = 0; i < pts.length; i += 2) i ? g.lineTo(pts[i], pts[i + 1]) : g.moveTo(pts[i], pts[i + 1]);
    if (close) g.closePath();
  };
  const disc = (cx: number, cy: number, r: number) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); };
  switch (kind) {
    case 'sun': disc(0, 0, 62); g.fillStyle = bg; for (let k = 8; k < 62; k += 16) g.fillRect(-70, k, 140, 3 + k / 12); break;
    case 'rings': for (let r = 18; r < 86; r += 21) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); } disc(0, 0, 8); break;
    case 'waves': for (let k = -2; k < 3; k++) { g.beginPath(); for (let u = -80; u <= 80; u += 6) g.lineTo(u, k * 24 + Math.sin(u / 17 + k) * 10); g.stroke(); } break;
    case 'bottle': path([-13, -88, 13, -88, 13, -58, 30, -30, 30, 82, 22, 92, -22, 92, -30, 82, -30, -30, -13, -58]); g.fill(); g.fillStyle = bg; g.fillRect(-30, 4, 60, 36); g.fillStyle = ink; disc(0, 22, 11); break;
    case 'bowl': path([-74, 6, 74, 6, 44, 68, -44, 68]); g.fill(); g.beginPath(); g.ellipse(0, 6, 74, 16, 0, 0, Math.PI * 2); g.stroke(); for (const u of [-34, 0, 34]) { g.beginPath(); for (let v = -8; v > -76; v -= 8) g.lineTo(u + Math.sin(v / 11) * 8, v); g.stroke(); } break;
    case 'rocket': g.rotate(0.6); path([0, -92, 28, -40, 28, 36, -28, 36, -28, -40]); g.fill(); path([-28, 8, -56, 58, -28, 44]); g.fill(); path([28, 8, 56, 58, 28, 44]); g.fill(); path([-16, 46, 0, 90, 16, 46]); g.fill(); g.fillStyle = bg; disc(0, -26, 13); break;
    case 'shoe': path([-86, 30, -82, -26, -44, -34, -20, -6, 30, 6, 82, 22, 90, 44, 70, 52, -80, 50]); g.fill(); g.strokeStyle = bg; g.lineWidth = 6; for (let k = 0; k < 4; k++) { path([-34 + k * 17, -16 + k * 5, -14 + k * 17, -26 + k * 7], false); g.stroke(); } path([-80, 34, 88, 36], false); g.stroke(); break;
    case 'profile': g.beginPath(); g.moveTo(-10, -84); g.bezierCurveTo(44, -86, 56, -40, 46, -14); g.lineTo(62, 14); g.lineTo(46, 20); g.bezierCurveTo(50, 46, 40, 56, 16, 54); g.lineTo(18, 92); g.lineTo(-44, 92); g.bezierCurveTo(-30, 46, -76, 36, -66, -26); g.bezierCurveTo(-60, -64, -40, -82, -10, -84); g.fill(); break;
    case 'skyline': [[-84, 70], [-56, 120], [-30, 92], [-8, 156], [22, 106], [46, 132], [70, 80]].forEach(([u, h]) => { g.fillRect(u, 82 - h, 20, h); g.fillRect(u + 8, 82 - h - 14, 4, 14); }); break;
    case 'note': disc(-34, 46, 24); disc(46, 30, 24); g.fillRect(-18, -62, 9, 108); g.fillRect(62, -78, 9, 108); path([-18, -62, 71, -80, 71, -54, -18, -36]); g.fill(); break;
    case 'leaf': g.beginPath(); g.moveTo(-70, 62); g.bezierCurveTo(-70, -40, 10, -80, 76, -66); g.bezierCurveTo(78, 20, 10, 80, -70, 62); g.fill(); g.strokeStyle = bg; path([-62, 56, 54, -48], false); g.stroke(); break;
    case 'ticket': g.rotate(-0.25); g.fillRect(-82, -42, 164, 84); g.fillStyle = bg; disc(-82, 0, 15); disc(82, 0, 15); for (let v = -34; v < 40; v += 14) g.fillRect(38, v, 5, 7); g.fillRect(-56, -16, 70, 8); g.fillRect(-56, 8, 48, 8); break;
    case 'wing': path([-90, 26, 20, -6, 78, -48, 92, -40, 58, 8, 84, 36, 70, 42, 30, 26, -36, 40, -56, 66, -66, 62, -56, 34]); g.fill(); break;
    case 'star': { const pts: number[] = []; for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? 36 : 88; pts.push(Math.cos(a) * rr, Math.sin(a) * rr); } path(pts); g.fill(); break; }
    case 'eye': g.beginPath(); g.moveTo(-90, 0); g.quadraticCurveTo(0, -78, 90, 0); g.quadraticCurveTo(0, 78, -90, 0); g.stroke(); disc(0, 0, 32); g.fillStyle = bg; disc(0, 0, 13); g.fillStyle = ink; disc(9, -10, 6); break;
    case 'cup': path([-56, -18, 46, -18, 34, 72, -44, 72]); g.fill(); g.beginPath(); g.arc(52, 16, 26, -1.3, 1.5); g.stroke(); for (const u of [-26, 8]) { g.beginPath(); for (let v = -30; v > -86; v -= 8) g.lineTo(u + Math.sin(v / 10) * 9, v); g.stroke(); } break;
    case 'auto': path([-92, 34, -84, 4, -52, -4, -28, -40, 34, -40, 62, -4, 88, 6, 92, 34]); g.fill(); for (const u of [-52, 52]) { disc(u, 36, 22); g.fillStyle = bg; disc(u, 36, 9); g.fillStyle = ink; } g.fillStyle = bg; path([-24, -30, 0, -30, 0, -6, -40, -6]); g.fill(); path([8, -30, 30, -30, 46, -6, 8, -6]); g.fill(); break;
    case 'lens': g.fillRect(-84, -40, 168, 108); g.fillRect(-50, -62, 56, 26); g.fillStyle = bg; disc(6, 14, 42); g.fillStyle = ink; disc(6, 14, 28); g.fillStyle = bg; disc(16, 4, 9); g.fillRect(52, -28, 20, 12); break;
    case 'ball': disc(0, 0, 70); g.fillStyle = bg; for (let k = 0; k < 6; k++) { const a = k * 1.05; disc(Math.cos(a) * 38, Math.sin(a) * 38, 11); } disc(0, 0, 10); g.strokeStyle = bg; for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.52; path([0, 0, Math.cos(a) * 70, Math.sin(a) * 70], false); g.stroke(); } break;
  }
  g.restore();
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, max: number, font = '900', align: CanvasTextAlign = 'left') {
  g.font = `${font} ${size}px system-ui, sans-serif`;
  g.textAlign = align;
  g.save();
  g.translate(x, y);
  g.scale(Math.min(1, max / g.measureText(s).width), 1);
  g.fillText(s, 0, 0);
  g.restore();
}

function poster(g: CanvasRenderingContext2D, ad: Ad, w: number, h: number) {
  const [a, b, small, from, to, ink, kind] = ad;
  const wash = g.createLinearGradient(0, 0, w * 0.8, h);
  wash.addColorStop(0, from);
  wash.addColorStop(1, to);
  g.fillStyle = wash; g.fillRect(0, 0, w, h);
  // a soft studio light behind the product
  const tall = h >= w * 0.9, even = tall && h < w * 1.2;
  const mx = tall ? w * 0.5 : w * 0.77, my = tall ? h * (even ? 0.29 : 0.33) : h * 0.47;
  const glow = g.createRadialGradient(mx, my, 4, mx, my, Math.min(w, h) * 0.7);
  glow.addColorStop(0, 'rgba(255,255,255,0.28)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  motif(g, kind, mx, my, Math.min(w, h) * (even ? 0.27 : 0.42), ink, to);
  g.fillStyle = ink;
  g.textBaseline = 'alphabetic';
  if (tall) {
    text(g, a, w / 2, h * 0.7, 56, w - 24, '900', 'center');
    text(g, b, w / 2, h * 0.81, 56, w - 24, '900', 'center');
    g.fillRect(w * 0.3, h * 0.845, w * 0.4, 4);
    text(g, small, w / 2, h * 0.92, 24, w - 28, '600', 'center');
  } else {
    text(g, a, 26, h * 0.4, 72, w * 0.55);
    text(g, b, 26, h * 0.7, 72, w * 0.55);
    g.fillRect(28, h * 0.76, 90, 5);
    text(g, small, 28, h * 0.91, 24, w * 0.56, '600');
  }
}

function atlas(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = SIZE_X;
  c.height = SIZE_Y;
  const g = c.getContext('2d')!;
  const tile = (x: number, y: number, w: number, h: number, draw: () => void) => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(); g.restore();
  };
  for (let i = 0; i < WIDE; i++) tile((i % 8) * 512, Math.floor(i / 8) * 256, 512, 256, () => poster(g, ADS[i % ADS.length], 512, 256));
  for (let i = 0; i < TALL; i++) tile(i * 256, 1280, 256, 512, () => poster(g, ADS[(i * 7 + 3) % ADS.length], 256, 512));
  for (let i = 0; i < TICKERS; i++) tile(0, 1792 + i * 64, SIZE_X, 64, () => {
    g.fillStyle = '#05070c'; g.fillRect(0, 0, SIZE_X, 64);
    g.fillStyle = i ? '#7affb0' : '#ffc46a';
    g.textBaseline = 'middle';
    g.font = '800 38px system-ui, sans-serif';
    // one loop of the message stretched to the strip, so that it scrolls without a seam
    g.save(); g.scale(SIZE_X / g.measureText(NEWS[i]).width, 1); g.fillText(NEWS[i], 0, 34); g.restore();
  });
  // square boards: the same houses, laid out on the middle of the sheet
  for (let i = 0; i < SQUARE; i++) tile((i % 8) * 512, 2048 + Math.floor(i / 8) * 512, 512, 512, () => { g.scale(2, 2); poster(g, ADS[(i * 5 + 1) % ADS.length], 256, 256); });
  tile(0, 1920, 768, 128, () => {
    g.fillStyle = '#2a0a12'; g.fillRect(0, 0, 768, 128);
    g.fillStyle = '#ffe2a0'; g.textBaseline = 'middle';
    text(g, 'LANTERN SQUARE', 384, 66, 72, 690, '900', 'center');
    for (let x = 14; x < 768; x += 30) for (const y of [11, 117]) { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let material: ShaderMaterial | null = null;
let frame: MeshToonMaterial | null = null;

function screenMaterial(): ShaderMaterial {
  if (material) return material;
  const uniforms = UniformsUtils.merge([UniformsLib.fog, { map: { value: null } }]);
  uniforms.map.value = atlas();
  uniforms.uTime = worldUniforms.uTime;
  uniforms.uSky = skyUniform;
  material = new ShaderMaterial({
    fog: true,
    uniforms,
    vertexShader: `
      attribute vec4 aShow;      // kind, first tile, phase, mode
      attribute vec2 aSizeM;
      attribute vec2 aCrop;
      varying vec2 vQ; varying vec4 vShow; varying vec2 vSizeM; varying vec2 vCrop;
      #include <fog_pars_vertex>
      void main(){
        vQ = uv; vShow = aShow; vSizeM = aSizeM; vCrop = aCrop;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform float uTime;
      varying vec2 vQ; varying vec4 vShow; varying vec2 vSizeM; varying vec2 vCrop;
      #include <fog_pars_fragment>
      // a tile of the atlas, q from its top left corner
      vec3 tile(int kind, float index, vec2 q){
        // (a whole number carried across a face wavers in its last digits, which
        // would flip mod() between the first tile and one off the sheet)
        index = floor(index + 0.5);
        vec2 px;
        if (kind == 0) { float i = mod(index, ${WIDE}.0); px = vec2(mod(i, 8.0) * 512.0, floor(i / 8.0) * 256.0) + clamp(q, 0.004, 0.996) * vec2(512.0, 256.0); }
        else if (kind == 1) { float i = mod(index, ${TALL}.0); px = vec2(i * 256.0, 1280.0) + clamp(q, 0.004, 0.996) * vec2(256.0, 512.0); }
        else if (kind == 2) px = vec2(fract(q.x) * 4096.0, 1792.0 + mod(index, ${TICKERS}.0) * 64.0 + clamp(q.y, 0.03, 0.97) * 64.0);
        else if (kind == 3) px = vec2(0.0, 1920.0) + clamp(q, 0.004, 0.996) * vec2(768.0, 128.0);
        else { float i = mod(index, ${SQUARE}.0); px = vec2(mod(i, 8.0) * 512.0, 2048.0 + floor(i / 8.0) * 512.0) + clamp(q, 0.004, 0.996) * vec2(512.0, 512.0); }
        return texture2D(map, vec2(px.x / ${SIZE_X}.0, 1.0 - px.y / ${SIZE_Y}.0)).rgb;
      }
      void main(){
        int kind = int(vShow.x + 0.5), mode = int(vShow.w + 0.5);
        vec2 q = vec2(vQ.x, 1.0 - vQ.y);
        float t = uTime + vShow.z * 40.0;
        // the whole picture may be wider than this face, where it turns a corner
        float span = vCrop.y - vCrop.x;
        float whole = vSizeM.x / span;
        q.x = vCrop.x + q.x * span;
        vec2 raw = q;
        // cover the board with the picture without stretching it
        if (kind == 0 || kind == 1 || kind == 4) {
          float shape = kind == 0 ? 2.0 : kind == 1 ? 0.5 : 1.0;
          float board = whole / vSizeM.y;
          if (board > shape) q.y = 0.5 + (q.y - 0.5) * max(shape / board, 0.72);
          else q.x = 0.5 + (q.x - 0.5) * max(board / shape, 0.72);
        }
        vec3 col;
        if (kind == 2) {
          col = tile(kind, vShow.y, vec2(q.x * whole / (vSizeM.y * 64.0) + t * 0.0175, q.y)) * 1.15;
        } else if (kind == 3) {
          col = tile(kind, 0.0, q) * (0.95 + 0.25 * step(0.5, fract(t * 1.3)) * step(min(q.y, 1.0 - q.y), 0.16));
        } else if (mode == 4) {
          // paint on brick: flat, faded and worn, lit only by the sky and the street
          col = tile(kind, vShow.y, q);
          col = mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))), col, 0.62) * 0.8 + 0.05;
          float grain = fract(sin(dot(floor(raw * vSizeM * vec2(4.0, 13.0)), vec2(12.99, 78.23))) * 43758.5);
          col *= (0.86 + 0.14 * step(0.3, grain)) * mix(0.8, 0.17, NIGHT);
        } else if (mode == 0) {
          // printed vinyl, lit from a row of lamps along its foot
          float lamp = 0.6 + 0.4 * pow(abs(cos(q.x * vSizeM.x * 1.1)), 3.0);
          col = tile(kind, vShow.y, q) * mix(0.82, 0.26 + 0.62 * exp(-(1.0 - q.y) * 1.5) * lamp, NIGHT);
        } else {
          float index = vShow.y;
          if (mode == 2) {
            // a slideshow: the next advert wipes down over the last
            float turn = t / 7.0, step_ = floor(turn), wipe = smoothstep(0.0, 0.09, fract(turn));
            index += (q.y > wipe ? step_ - 1.0 : step_) * 3.0;
          }
          vec2 p = q;
          if (mode == 3) p = (q - 0.5) * (0.94 - 0.05 * sin(t * 0.35)) + 0.5 + vec2(sin(t * 0.21), cos(t * 0.17)) * 0.022;
          col = tile(kind, index, p) * 1.05;
          // the LED grid, seen only close up, and a slow sweep of brightness
          vec2 led = raw * vec2(whole, vSizeM.y) * 7.0;
          float near = 1.0 - smoothstep(0.25, 0.6, max(fwidth(led.x), fwidth(led.y)));
          col *= 1.0 - 0.45 * near * smoothstep(0.3, 0.5, max(abs(fract(led.x) - 0.5), abs(fract(led.y) - 0.5)));
          col *= 0.96 + 0.08 * sin((q.x + q.y) * 3.0 - t * 1.1);
        }
        // a little flatter against a bright sky
        if ((mode != 0 && mode != 4) || kind == 2 || kind == 3) col *= mix(0.92, 1.0, NIGHT);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
  return material;
}

const KINDS: Screen['kind'][] = ['wide', 'tall', 'ticker', 'gate', 'square'];

/** the screens of one patch of city: faces and their frames, one draw each */
export function buildScreens(screens: Screen[]): Group {
  const g = new Group();
  const n = screens.length;
  const plane = new PlaneGeometry(1, 1);
  const show = new Float32Array(n * 4), size = new Float32Array(n * 2), crop = new Float32Array(n * 2);
  const faces = new InstancedMesh(plane, screenMaterial(), n);
  frame ??= new MeshToonMaterial({ color: '#23222a', gradientMap: worldGradient() });
  // (paint on a wall has no frame)
  const framed = screens.filter((b) => b.mode !== 'paint').length;
  const frames = new InstancedMesh(new BoxGeometry(1, 1, 1), frame, Math.max(1, framed));
  frames.count = framed;
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), up = new Vector3(0, 1, 0);
  let edge = 0;
  screens.forEach((b, i) => {
    const r = rng(Math.floor(b.seed * 1e6) + 1);
    const kind = KINDS.indexOf(b.kind);
    const pick = r();
    // printed board, slideshow, moving picture, still screen or paint
    const mode = kind === 2 || kind === 3 ? 1 : b.mode === 'paint' ? 4 : b.mode === 'print' ? 0 : pick < 0.1 ? 0 : pick < 0.45 ? 2 : pick < 0.8 ? 3 : 1;
    const index = (r() * (kind === 0 ? WIDE : kind === 1 ? TALL : kind === 4 ? SQUARE : TICKERS)) | 0;
    show.set([kind, index, r(), mode], i * 4);
    size.set([b.w, b.h], i * 2);
    crop.set(b.crop ?? [0, 1], i * 2);
    q.setFromAxisAngle(up, b.rot);
    faces.setMatrixAt(i, m.compose(p.set(b.x, b.y, b.z), q, s.set(b.w, b.h, 1)));
    if (b.mode === 'paint') return;
    // the housing, from the wall out to just behind the face
    p.set(b.x - Math.sin(b.rot) * 0.11, b.y, b.z - Math.cos(b.rot) * 0.11);
    frames.setMatrixAt(edge++, m.compose(p, q, s.set(b.w + 0.18, b.h + 0.18, 0.2)));
  });
  plane.setAttribute('aShow', new InstancedBufferAttribute(show, 4));
  plane.setAttribute('aSizeM', new InstancedBufferAttribute(size, 2));
  plane.setAttribute('aCrop', new InstancedBufferAttribute(crop, 2));
  faces.computeBoundingSphere();
  frames.computeBoundingSphere();
  faces.userData.own = frames.userData.own = true;
  g.add(faces, frames);
  return g;
}
