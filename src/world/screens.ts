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

const SIZE = 2048;
const WIDE = 20, TALL = 8, TICKERS = 2;

type Motif = 'sun' | 'rings' | 'waves' | 'bottle' | 'bowl' | 'rocket' | 'shoe' | 'profile' | 'skyline' | 'note' | 'leaf' | 'ticket' | 'wing' | 'ball';
/** brand, second line, small print, background from, to, ink, motif */
type Ad = [string, string, string, string, string, string, Motif];
const ADS: Ad[] = [
  ['КРАФТ', 'КОЛА', 'газ и настроение', '#c8163c', '#5a0614', '#fff0d8', 'bottle'],
  ['NOVA', 'NOODLES', 'open 24/7', '#f07a14', '#8a2008', '#fff4dc', 'bowl'],
  ['ОРБИТА', 'РАДИО', '98.4 FM', '#0c6a8a', '#081a3a', '#e8fbff', 'rings'],
  ['ПИКСЕЛЬ', 'КИНО', 'сеанс в 23:00', '#2a1a5a', '#08060f', '#ffd257', 'ticket'],
  ['КРЫША', 'ЭКСПРЕСС', 'доставка за 20 минут', '#1440a8', '#06102e', '#f4f8ff', 'rocket'],
  ['МОРЕ', 'ЧАЯ', 'чай на углу', '#0e7a54', '#05332c', '#effff0', 'leaf'],
  ['LUNA', 'TAXI', 'звони: 5-55-55', '#f0b414', '#a85a08', '#140c04', 'sun'],
  ['ТИРАЖ', 'СЕГОДНЯ', 'вся правда на бумаге', '#e8e0d0', '#b8ac98', '#141014', 'skyline'],
  ['HYPER', 'SNEAKERS', 'беги по стенам*', '#101014', '#2a2a34', '#ff5a2a', 'shoe'],
  ['БРУКЛИН', 'ПИЦЦА', 'кусок за доллар', '#a81a28', '#3a0810', '#ffd878', 'ball'],
  ['ВЕРА', 'ЛУНЁВА', 'новый альбом', '#d8c4b4', '#7a5a5c', '#20100f', 'profile'],
  ['СЕВЕРНЫЕ', 'АВИАЛИНИИ', 'прямо к закату', '#0a3a7a', '#e08a5a', '#ffffff', 'wing'],
  ['ГРАНИТ', 'БАНК', 'надёжно с 1911', '#0e2a20', '#04100c', '#d8c48a', 'skyline'],
  ['ПОЛЁТ', 'ЧАСЫ', 'минута в минуту', '#14141c', '#343446', '#f0f0f4', 'rings'],
  ['ЭХО', 'НАУШНИКИ', 'слушай город', '#6a1a8a', '#1a0626', '#aef4ff', 'note'],
  ['ВОЛНА', 'МОРОЖЕНОЕ', 'с пирса и с любовью', '#ffd0c8', '#f08a8a', '#4a1420', 'waves'],
  ['ЛУННЫЙ', 'САД', 'цветы круглый год', '#0c1c4a', '#4a1a5a', '#ffe08a', 'leaf'],
  ['СОННЫЙ', 'ГОЛУБЬ', 'кофе навынос', '#3a2418', '#120a06', '#ffe4c0', 'sun'],
  ['АПЕЛЬСИН', 'МОБАЙЛ', 'связь без границ', '#f46414', '#7a1c04', '#ffffff', 'waves'],
  ['РЕКА', 'ПАРОМЫ', 'каждые 12 минут', '#0a4a5a', '#04141c', '#dff8ff', 'waves'],
];
const NEWS = [
  'ГОРОД НЕ СПИТ  •  ПАРОМЫ ХОДЯТ ДО НОЧИ  •  В ЛУННОМ САДУ ЗАЦВЕЛИ ЛИПЫ  •  КТО ТОТ ПАРЕНЬ В ЧЁРНОМ?  •  ',
  'БИРЖА: ГРАНИТ +2.4  •  ОРБИТА −0.8  •  ПОГОДА: +18, ЯСНО  •  ЦЕНТРАЛЬНЫЙ САД: КОНЦЕРТ У ЭСТРАДЫ  •  ',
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
  const tall = h > w;
  const mx = tall ? w * 0.5 : w * 0.77, my = tall ? h * 0.33 : h * 0.47;
  const glow = g.createRadialGradient(mx, my, 4, mx, my, Math.min(w, h) * 0.7);
  glow.addColorStop(0, 'rgba(255,255,255,0.28)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  motif(g, kind, mx, my, Math.min(w, h) * 0.42, ink, to);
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
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const tile = (x: number, y: number, w: number, h: number, draw: () => void) => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(); g.restore();
  };
  for (let i = 0; i < WIDE; i++) tile((i % 4) * 512, Math.floor(i / 4) * 256, 512, 256, () => poster(g, ADS[i], 512, 256));
  for (let i = 0; i < TALL; i++) tile(i * 256, 1280, 256, 512, () => poster(g, ADS[(i * 7 + 3) % ADS.length], 256, 512));
  for (let i = 0; i < TICKERS; i++) tile(0, 1792 + i * 64, SIZE, 64, () => {
    g.fillStyle = '#05070c'; g.fillRect(0, 0, SIZE, 64);
    g.fillStyle = i ? '#7affb0' : '#ffc46a';
    g.textBaseline = 'middle';
    g.font = '800 38px system-ui, sans-serif';
    // one loop of the message stretched to the strip, so that it scrolls without a seam
    g.save(); g.scale(SIZE / g.measureText(NEWS[i]).width, 1); g.fillText(NEWS[i], 0, 34); g.restore();
  });
  tile(0, 1920, 768, 128, () => {
    g.fillStyle = '#2a0a12'; g.fillRect(0, 0, 768, 128);
    g.fillStyle = '#ffe2a0'; g.textBaseline = 'middle';
    text(g, 'ЛУНА-ПАРК «МАЯК»', 384, 66, 72, 690, '900', 'center');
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
      varying vec2 vQ; varying vec4 vShow; varying vec2 vSizeM;
      #include <fog_pars_vertex>
      void main(){
        vQ = uv; vShow = aShow; vSizeM = aSizeM;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform sampler2D map; uniform float uTime;
      varying vec2 vQ; varying vec4 vShow; varying vec2 vSizeM;
      #include <fog_pars_fragment>
      // a tile of the atlas, q from its top left corner
      vec3 tile(int kind, float index, vec2 q){
        vec2 px;
        if (kind == 0) { float i = mod(index, ${WIDE}.0); px = vec2(mod(i, 4.0) * 512.0, floor(i / 4.0) * 256.0) + clamp(q, 0.004, 0.996) * vec2(512.0, 256.0); }
        else if (kind == 1) { float i = mod(index, ${TALL}.0); px = vec2(i * 256.0, 1280.0) + clamp(q, 0.004, 0.996) * vec2(256.0, 512.0); }
        else if (kind == 2) px = vec2(fract(q.x) * 2048.0, 1792.0 + mod(index, ${TICKERS}.0) * 64.0 + clamp(q.y, 0.03, 0.97) * 64.0);
        else px = vec2(0.0, 1920.0) + clamp(q, 0.004, 0.996) * vec2(768.0, 128.0);
        return texture2D(map, vec2(px.x / 2048.0, 1.0 - px.y / 2048.0)).rgb;
      }
      void main(){
        int kind = int(vShow.x + 0.5), mode = int(vShow.w + 0.5);
        vec2 q = vec2(vQ.x, 1.0 - vQ.y);
        float t = uTime + vShow.z * 40.0;
        vec3 col;
        if (kind == 2) {
          col = tile(kind, vShow.y, vec2(q.x * vSizeM.x / (vSizeM.y * 32.0) + t * 0.035, q.y)) * 1.15;
        } else if (kind == 3) {
          col = tile(kind, 0.0, q) * (0.95 + 0.25 * step(0.5, fract(t * 1.3)) * step(min(q.y, 1.0 - q.y), 0.16));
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
          vec2 led = q * vSizeM * 7.0;
          float near = 1.0 - smoothstep(0.25, 0.6, max(fwidth(led.x), fwidth(led.y)));
          col *= 1.0 - 0.45 * near * smoothstep(0.3, 0.5, max(abs(fract(led.x) - 0.5), abs(fract(led.y) - 0.5)));
          col *= 0.96 + 0.08 * sin((q.x + q.y) * 3.0 - t * 1.1);
        }
        // a little flatter against a bright sky
        if (mode != 0 || kind > 1) col *= mix(0.92, 1.0, NIGHT);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
  return material;
}

const KINDS: Screen['kind'][] = ['wide', 'tall', 'ticker', 'gate'];

/** the screens of one patch of city: faces and their frames, one draw each */
export function buildScreens(screens: Screen[]): Group {
  const g = new Group();
  const n = screens.length;
  const plane = new PlaneGeometry(1, 1);
  const show = new Float32Array(n * 4), size = new Float32Array(n * 2);
  const faces = new InstancedMesh(plane, screenMaterial(), n);
  frame ??= new MeshToonMaterial({ color: '#23222a', gradientMap: worldGradient() });
  const frames = new InstancedMesh(new BoxGeometry(1, 1, 1), frame, n);
  const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), up = new Vector3(0, 1, 0);
  screens.forEach((b, i) => {
    const r = rng(Math.floor(b.seed * 1e6) + 1);
    const kind = KINDS.indexOf(b.kind);
    const pick = r();
    // printed board, slideshow, moving picture or a still screen
    const mode = kind > 1 ? 1 : pick < 0.24 ? 0 : pick < 0.55 ? 2 : pick < 0.82 ? 3 : 1;
    const index = kind === 0 ? (r() * WIDE) | 0 : kind === 1 ? (r() * TALL) | 0 : (r() * TICKERS) | 0;
    show.set([kind, index, r(), mode], i * 4);
    size.set([b.w, b.h], i * 2);
    q.setFromAxisAngle(up, b.rot);
    faces.setMatrixAt(i, m.compose(p.set(b.x, b.y, b.z), q, s.set(b.w, b.h, 1)));
    p.set(b.x - Math.sin(b.rot) * 0.2, b.y, b.z - Math.cos(b.rot) * 0.2);
    frames.setMatrixAt(i, m.compose(p, q, s.set(b.w + 0.45, b.h + 0.45, 0.34)));
  });
  plane.setAttribute('aShow', new InstancedBufferAttribute(show, 4));
  plane.setAttribute('aSizeM', new InstancedBufferAttribute(size, 2));
  faces.computeBoundingSphere();
  frames.computeBoundingSphere();
  g.add(faces, frames);
  return g;
}
