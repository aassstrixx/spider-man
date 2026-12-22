import { Color, MeshToonMaterial } from 'three';
import { toonGradient } from '../fx/toon';

export const worldUniforms = { uNight: { value: 0 }, uTime: { value: 0 }, uSky: { value: new Color('#9fc3ff') }, uLamp: { value: new Color('#ffd58a') } };

const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
// box filtered stripe: 1 inside [a,b] of a repeating cell, antialiased
float band(float x, float a, float b){ float w = fwidth(x) + 1e-4; return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
`;

/** Facades evaluated per pixel on instanced boxes and cylinders, one pattern per building style. */
export function facadeMaterial(): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: toonGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'attribute vec3 aSize; attribute vec3 aInfo; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec3 vInfo; varying float vBase;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position * aSize; vSize = aSize; vN = normal; vInfo = aInfo; vBase = instanceMatrix[3][1] - aSize.y * 0.5;');
    s.fragmentShader = 'uniform float uNight; uniform float uTime; uniform vec3 uSky; uniform vec3 uLamp; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec3 vInfo; varying float vBase;\n' + NOISE +
      s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        int style = int(vInfo.x + 0.5);
        float seed = floor(vInfo.y * 997.0 + 0.5) / 997.0;
        bool isRound = vInfo.z > 0.5;
        vec3 base = diffuseColor.rgb;
        if (vN.y > 0.5) {
          // tarred roof with patches, gravel and a stone coping
          vec2 q = vLocal.xz;
          vec3 roof = base * 0.16 + vec3(0.085, 0.08, 0.1);
          roof *= 0.82 + 0.36 * vnoise(q * 0.22 + seed * 31.0);
          roof *= 1.0 - 0.3 * max(band(fract(q.x / 3.0), 0.0, 0.025), band(fract(q.y / 5.0), 0.0, 0.018));
          roof += (h21(floor(q * 5.0)) - 0.5) * 0.08 * (1.0 - smoothstep(0.2, 0.6, fwidth(q.x * 5.0)));
          float edge = isRound ? vSize.x * 0.5 - length(q) : min(vSize.x * 0.5 - abs(q.x), vSize.z * 0.5 - abs(q.y));
          roof = mix(roof, base * 0.55 + vec3(0.18, 0.16, 0.14), 1.0 - smoothstep(0.5, 0.6, edge));
          diffuseColor.rgb = roof * (1.0 - 0.4 * band(edge, 0.56, 0.75));
        } else {
          float h = vLocal.y + vSize.y * 0.5;
          float wy = vBase + h;                       // height above the street
          bool xFace = abs(vN.x) > 0.5;
          float width = isRound ? 3.14159 * vSize.x : (xFace ? vSize.z : vSize.x);
          float u = isRound ? (atan(vN.x, vN.z) + 3.14159) * vSize.x * 0.5
                  : (xFace ? vLocal.z * -sign(vN.x) : vLocal.x * sign(vN.z)) + width * 0.5;
          float face = isRound ? 0.0 : (xFace ? 17.0 : 0.0) + sign(vN.x + vN.z * 2.0) * 7.0;

          vec2 cell; vec4 win; float first = 0.4;
          if (style == 0)       { cell = vec2(1.7, 3.6);  win = vec4(0.03, 0.97, 0.2, 0.99); }
          else if (style == 1)  { cell = vec2(2.3, 3.3);  win = vec4(0.25, 0.75, 0.17, 0.82); first = 1.2; }
          else if (style == 2)  { cell = vec2(2.2, 3.2);  win = vec4(0.24, 0.76, 0.22, 0.79); first = 4.4; }
          else if (style == 3)  { cell = vec2(3.8, 3.2);  win = vec4(0.11, 0.89, 0.23, 0.8); first = 4.4; }
          else if (style == 4)  { cell = vec2(2.6, 3.4);  win = vec4(0.25, 0.75, 0.32, 0.97); first = 4.4; }
          else if (style == 5)  { cell = vec2(2.8, 4.1);  win = vec4(0.13, 0.87, 0.13, 0.92); first = 4.6; }
          else if (style == 6)  { cell = vec2(3.2, 3.5);  win = vec4(0.0, 1.0, 0.36, 0.84); first = 4.6; }
          else if (style == 7)  { cell = vec2(2.6, 3.3);  win = vec4(0.3, 0.7, 0.19, 0.8); first = 1.2; }
          else if (style == 8)  { cell = vec2(5.0, 4.4);  win = vec4(0.1, 0.9, 0.34, 0.86); }
          else if (style == 9)  { cell = vec2(1.35, 3.8); win = vec4(0.08, 0.92, 0.03, 0.98); }
          else if (style == 10) { cell = vec2(4.6, 9.0);  win = vec4(0.34, 0.66, 0.18, 0.84); }
          else                  { cell = vec2(4.0, 2.0);  win = vec4(0.0); }
          if (vBase > 0.5) first = 0.4;
          cell.x *= 0.9 + 0.22 * h21(vec2(seed, 7.0));

          // centre the window columns on each wall
          float cols = max(1.0, floor((width - (isRound ? 0.0 : 0.7)) / cell.x));
          if (isRound) cell.x = width / cols;
          float margin = (width - cols * cell.x) * 0.5;
          vec2 g = vec2((u - margin) / cell.x, (h - first) / cell.y);
          vec2 id = floor(g), f = fract(g);
          float inside = step(0.0, g.x) * step(g.x, cols) * step(0.0, g.y) * step(first + (id.y + 1.0) * cell.y, vSize.y + 0.05);
          if (style == 11) inside = 0.0;

          // painted wall: soft blotches like brush work
          vec3 wall = base * (0.86 + 0.28 * vnoise(vec2(u, h) * 0.28 + seed * 53.0));
          wall = mix(wall, wall * vec3(1.14, 1.0, 0.9), vnoise(vec2(u, h) * 0.09 + seed * 17.0));
          vec3 trim = mix(vec3(0.84, 0.76, 0.6), vec3(0.93, 0.9, 0.82), h21(vec2(seed, 3.0)));
          vec3 frameCol = h21(vec2(seed, 11.0)) < 0.6 ? vec3(0.9, 0.87, 0.8) : h21(vec2(seed, 12.0)) < 0.5 ? vec3(0.1, 0.07, 0.08) : vec3(0.12, 0.28, 0.26);

          float fine = 1.0 - smoothstep(0.2, 0.55, max(fwidth(g.x), fwidth(g.y)));
          if (style == 2 || style == 3 || style == 10) {
            float row = floor(h / 0.3);
            float mortar = max(band(fract(h / 0.3), 0.0, 0.14), band(fract(u / 0.62 + row * 0.5), 0.0, 0.06));
            float near = 1.0 - smoothstep(0.2, 0.6, fwidth(h / 0.3));
            wall *= 1.0 + (h21(vec2(floor(u / 0.62 + row * 0.5), row)) - 0.5) * 0.3 * near;
            wall = mix(wall, wall * 1.5 + 0.03, mortar * near * 0.7);
          }
          if (style == 1) wall *= 1.0 - 0.14 * band(fract(h / 3.3), 0.0, 0.03) * fine;
          if ((style == 1 || style == 3) && h < first + 3.2) wall *= 1.0 - 0.3 * band(fract(h / 0.55), 0.0, 0.1) * fine;   // rusticated base
          if (style == 7) wall *= 1.0 - 0.1 * band(fract(h / 0.24), 0.0, 0.18) * (1.0 - smoothstep(0.2, 0.6, fwidth(h / 0.24)));   // clapboard
          if (style == 8) wall *= 0.84 + 0.16 * step(0.5, fract(u * 1.6)) * (1.0 - smoothstep(0.2, 0.6, fwidth(u * 1.6)));
          if (style == 11) wall *= (1.0 - 0.35 * band(fract(h / 2.0), 0.0, 0.08)) * (0.9 + 0.2 * step(0.5, fract(u / 1.2)));
          if (style == 6) wall *= 1.0 - 0.16 * band(fract(u / 1.6), 0.0, 0.03) * fine;
          if (style == 4) {
            // carved spandrels between the floors
            float chev = step(0.5, fract((f.y - abs(f.x - 0.5) * 0.7) * 9.0));
            wall = mix(wall, wall * (0.55 + 0.4 * chev), band(f.x, win.x, win.y) * step(f.y, win.z) * inside * fine);
          }
          if (style == 2 || style == 3) {
            // alternating corner stones
            float quoin = step(min(u, width - u), 0.45 + 0.3 * step(0.5, fract(h / 1.0)));
            wall = mix(wall, trim * 0.85, quoin * fine * step(0.5, h21(vec2(seed, 19.0))));
          }

          // window opening, optionally with a round arch
          float glass;
          if (style == 5 || style == 10) {
            float halfW = (win.y - win.x) * 0.5 * cell.x, spring = win.w * cell.y - halfW;
            vec2 p = vec2((f.x - 0.5) * cell.x, f.y * cell.y);
            float rect = band(p.x, -halfW, halfW) * band(p.y, win.z * cell.y, spring);
            float top = step(spring, p.y) * (1.0 - smoothstep(halfW - 0.04, halfW + 0.04, length(vec2(p.x, p.y - spring))));
            glass = max(rect, top) * inside;
            float ringM = step(spring, p.y) * band(length(vec2(p.x, p.y - spring)), halfW, halfW + 0.22) * inside;
            wall = mix(wall, trim, ringM * fine);
            wall = mix(wall, wall * 1.25, band(f.x, 0.0, 0.07) * inside * fine);   // columns
          } else glass = band(f.x, win.x, win.y) * band(f.y, win.z, win.w) * inside;

          // lintels, sills and shutters
          if (style == 1 || style == 2 || style == 3 || style == 7) {
            float lintel = band(f.x, win.x - 0.06, win.y + 0.06) * band(f.y, win.w, win.w + (style == 1 ? 0.11 : 0.07));
            float sill = band(f.x, win.x - 0.05, win.y + 0.05) * band(f.y, win.z - 0.055, win.z);
            wall = mix(wall, style == 1 ? base * 1.45 + 0.05 : trim, max(lintel, sill) * inside * fine);
            wall *= 1.0 - 0.35 * band(f.x, win.x - 0.04, win.y + 0.08) * band(f.y, win.z - 0.11, win.z - 0.055) * inside * fine;
          }
          if (style == 7) {
            float shut = (band(f.x, win.x - 0.15, win.x - 0.02) + band(f.x, win.y + 0.02, win.y + 0.15)) * band(f.y, win.z, win.w) * inside;
            wall = mix(wall, frameCol * (0.75 + 0.25 * step(0.5, fract(h / 0.12))), shut * fine);
          }

          // glazing: a view-dependent sky reflection, frames, sashes and blinds
          vec3 view = normalize(vViewPosition);
          float refl = vnoise(vec2(u * 0.09 + view.x * 2.5 + seed * 7.0, h * 0.05 + view.y * 1.5));
          vec3 pane = mix(vec3(0.035, 0.05, 0.11), uSky * 0.7, clamp(wy / 150.0 + 0.1, 0.0, 0.8));
          pane += uSky * smoothstep(0.55, 0.75, refl) * 0.35;
          if (style == 0) pane = mix(pane, base * (0.55 + refl * 0.9), 0.6);
          if (style == 9) pane = pane * 0.35 + uSky * smoothstep(0.62, 0.7, refl) * 0.3;
          vec2 wuv = clamp((f - win.xz) / max(win.yw - win.xz, vec2(0.001)), 0.0, 1.0);
          float blindR = h21(id * 1.7 + seed * 13.0 + face);
          float homey = (style == 1 || style == 2 || style == 3 || style == 7) ? 1.0 : 0.0;
          pane = mix(pane, vec3(0.75, 0.66, 0.5), homey * step(0.45, blindR) * step(1.0 - (blindR - 0.45) * 1.3, wuv.y) * 0.85);

          // lit rooms: every building has its own habits
          float habit = 0.3 + 1.4 * h21(vec2(seed, 29.0));
          float chance = clamp((0.05 + uNight * 0.2) * habit, 0.0, 0.7);
          float rnd = h21(id + seed * 91.7 + face);
          float lit = step(1.0 - chance, rnd);
          if (style == 0 || style == 6 || style == 9) {
            float floorOn = step(1.0 - 0.06 - uNight * 0.14, h21(vec2(id.y, seed * 41.0)));
            lit = max(lit * step(0.5, h21(id.yx + 3.0)), floorOn * step(0.25, h21(vec2(floor(id.x / 3.0), id.y))));
          }
          float tone = h21(id.yx + seed * 5.0);
          vec3 warm = tone < 0.5 ? vec3(1.0, 0.72, 0.36) : tone < 0.72 ? vec3(1.0, 0.56, 0.28) : tone < 0.93 ? vec3(0.86, 0.92, 1.0) : vec3(0.55, 0.5, 1.0);
          vec3 room = warm * (0.45 + 0.55 * wuv.y) * (1.0 - 0.4 * homey * (1.0 - band(wuv.x, 0.18, 0.82)));
          pane = mix(pane, room * (0.62 + 0.3 * h21(id + 9.0)), lit * (0.45 + 0.55 * uNight));

          if (style != 0 && style != 6 && style != 9) {
            vec2 m2 = vec2(0.09 / cell.x, 0.09 / cell.y);
            float border = 1.0 - band(f.x, win.x + m2.x, win.y - m2.x) * band(f.y, win.z + m2.y, win.w - m2.y);
            float bars = band(wuv.y, 0.49, 0.54);
            if (style == 3) bars = max(bars, band(f.x, 0.44, 0.56));
            if (style == 5) bars = max(band(wuv.x, 0.48, 0.52), band(wuv.y, 0.68, 0.71));
            if (style == 8) bars = max(band(fract(wuv.x * 4.0), 0.0, 0.07), band(fract(wuv.y * 3.0), 0.0, 0.07));
            vec3 fc = (style == 3 && abs(f.x - 0.5) < 0.06) ? wall : frameCol;
            pane = mix(pane, fc, max(border, bars) * fine);
          }

          vec3 col = mix(wall, pane, glass);
          if (style == 0) {
            float mull = max(band(f.x, 0.0, 0.035), band(f.y, 0.195, 0.215));
            col = mix(col, vec3(0.8, 0.85, 0.92) * (0.4 + base), mull * inside * fine);
            col = mix(col, base * 0.45, step(f.y, 0.2) * inside * fine);
          }
          if (style == 6) col = mix(col, wall * 0.45, band(fract(g.x * 2.0), 0.0, 0.05) * glass * fine);
          if (style == 9) col = mix(col, vec3(0.72, 0.76, 0.86), band(f.x, 0.0, 0.09) * inside * (0.4 + 0.6 * fine));

          // far away the pattern melts into its average
          float cover = clamp((win.y - win.x) * (win.w - win.z), 0.0, 1.0);
          float far = 1.0 - fine;
          col = mix(col, mix(wall, pane, cover * inside), far * inside);
          float emit = mix(glass * lit, cover * inside * chance, far);

          // street level shops
          if (vBase < 0.5 && wy < 4.4 && vSize.y > 8.0 && (style == 2 || style == 3 || style == 4 || style == 5 || style == 6)) {
            float bay = floor(u / 3.75);
            float bx = fract(u / 3.75);
            float shop = band(bx, 0.07, 0.93) * band(wy, 0.45, 3.05) * step(0.6, u) * step(u, width - 0.6);
            float pick = h21(vec2(bay, seed * 61.0));
            vec3 tint = 0.55 + 0.45 * cos(6.283 * (pick + vec3(0.0, 0.33, 0.66)));
            float shelves = 0.7 + 0.3 * step(0.45, fract(wy * 1.7)) + 0.25 * h21(floor(vec2(u * 3.0, wy * 1.7)));
            vec3 goods = mix(vec3(0.07, 0.07, 0.12), tint * 0.45, 0.42) * shelves;
            float door = band(bx, 0.62, 0.84) * step(wy, 2.8) * step(0.4, pick);
            goods = mix(goods, frameCol * 0.5, door);
            float posts = max(band(fract(bx * 4.0), 0.0, 0.07), band(wy, 2.45, 2.55));
            goods = mix(goods, frameCol * 0.35, max(posts * (1.0 - door), 1.0 - band(bx, 0.1, 0.9) * band(wy, 0.55, 2.95)) * fine);
            col = mix(wall * 0.55, goods, shop);
            col = mix(col, tint * 0.4 + 0.08, band(wy, 3.15, 4.15) * 0.8);   // fascia board
            warm = mix(vec3(1.0, 0.8, 0.5), tint, 0.4);
            emit = shop * (1.0 - door) * (0.08 + uNight * 0.55) * shelves * 0.55 * (1.0 - posts * fine);
            lit = 1.0;
          }
          // grime near the pavement and under the cornice
          col *= mix(0.62, 1.0, clamp(wy / 11.0, 0.0, 1.0));
          col *= 1.0 - 0.14 * smoothstep(vSize.y - 2.6, vSize.y - 0.4, h);
          diffuseColor.rgb = col;
          totalEmissiveRadiance += warm * emit * (0.08 + uNight * 0.38);
          // coloured night light: magenta on one side of the city, cyan on the other,
          // and the glow of the streets climbing the lowest floors
          float upY = vLocal.y + vSize.y * 0.5 + vBase;
          vec3 bounce = vec3(0.75, 0.16, 0.55) * max(-vN.x, 0.0) + vec3(0.08, 0.5, 0.75) * max(vN.x, 0.0)
            + vec3(0.32, 0.2, 0.62) * max(vN.z, 0.0);
          totalEmissiveRadiance += bounce * (0.035 + 0.075 * smoothstep(40.0, 190.0, upY));
          totalEmissiveRadiance += vec3(0.85, 0.32, 0.3) * exp(-upY / 17.0) * 0.07 * (1.0 - abs(vN.y));
        }
      }`);
  };
  m.customProgramCacheKey = () => 'facade';
  return m;
}

/** Streets, sidewalks and crossings derived from world coordinates. */
export function groundMaterial(pitch: number, street: number, riverHalf: number, halfZ: number): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: toonGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = 'uniform float uNight; uniform vec3 uLamp; varying vec3 vW;\n' + NOISE + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float P = ${pitch.toFixed(1)}, S = ${street.toFixed(1)};
        vec2 q = vec2(abs(vW.x) - ${riverHalf.toFixed(1)}, vW.z + ${halfZ.toFixed(1)});
        vec2 m = mod(q + P * 0.5, P) - P * 0.5;   // distance to the street centre lines
        vec2 a = abs(m);
        float roadX = 1.0 - step(S * 0.5 - 3.0, a.x), roadZ = 1.0 - step(S * 0.5 - 3.0, a.y);
        float road = max(roadX, roadZ);
        float block = step(S * 0.5, a.x) * step(S * 0.5, a.y);
        vec3 col = vec3(0.40, 0.34, 0.42);                          // sidewalk
        col *= 1.0 - 0.12 * max(band(fract(vW.x / 2.0), 0.0, 0.05), band(fract(vW.z / 2.0), 0.0, 0.05));
        col = mix(col, vec3(0.24, 0.2, 0.27), block);               // lot
        vec3 asphalt = vec3(0.075, 0.07, 0.13) + (h21(floor(vW.xz * 0.7)) - 0.5) * 0.012;
        col = mix(col, asphalt, road);
        // lane dashes and centre line
        float dashX = roadX * (1.0 - roadZ) * (band(a.x, 0.12, 0.3) + band(a.x, 3.0, 3.18) * step(0.5, fract(vW.z / 6.0)));
        float dashZ = roadZ * (1.0 - roadX) * (band(a.y, 0.12, 0.3) + band(a.y, 3.0, 3.18) * step(0.5, fract(vW.x / 6.0)));
        col = mix(col, vec3(0.95, 0.66, 0.16), clamp(dashX + dashZ, 0.0, 1.0));
        // zebra crossings before every junction
        float zx = roadX * band(a.y, 6.6, 9.4) * step(0.5, fract(m.x / 1.3));
        float zz = roadZ * band(a.x, 6.6, 9.4) * step(0.5, fract(m.y / 1.3));
        col = mix(col, vec3(0.85, 0.83, 0.76), clamp(zx + zz, 0.0, 1.0));
        diffuseColor.rgb = col;
        // pools of lamp light along the sidewalks at night
        float kerb = min(abs(a.x - S * 0.5 + 2.0), abs(a.y - S * 0.5 + 2.0));
        float pool = (1.0 - smoothstep(0.0, 5.0, kerb)) * (0.5 + 0.5 * cos((vW.x + vW.z) * 0.18));
        totalEmissiveRadiance += uLamp * uNight * pool * 0.22;
      }`);
  };
  m.customProgramCacheKey = () => 'ground';
  return m;
}

export function waterMaterial(): MeshToonMaterial {
  const m = new MeshToonMaterial({ color: '#1d5b7a', gradientMap: toonGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = 'uniform float uNight; uniform float uTime; uniform vec3 uSky; uniform vec3 uLamp; varying vec3 vW;\n' + NOISE + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        // rippled reflection of sky and city lights
        vec2 p = vW.xz * vec2(0.16, 0.075);
        float n1 = vnoise(p + vec2(uTime * 0.22, uTime * 0.05));
        float n2 = vnoise(p * 2.7 - vec2(uTime * 0.3, -uTime * 0.11) + n1 * 1.6);
        float n3 = vnoise(p * 7.0 + vec2(uTime * 0.5, 0.0) + n2);
        float ripple = n1 * 0.5 + n2 * 0.33 + n3 * 0.17;
        diffuseColor.rgb = mix(diffuseColor.rgb * 0.45, uSky * 0.42, smoothstep(0.38, 0.7, ripple));
        float streak = smoothstep(0.62, 0.8, vnoise(vec2(vW.x * 0.09, vW.z * 0.8 + n2 * 4.0))) * smoothstep(0.45, 0.75, n1);
        totalEmissiveRadiance += uLamp * streak * 0.22 + uSky * smoothstep(0.68, 0.85, ripple) * 0.04;
      }`);
  };
  m.customProgramCacheKey = () => 'water';
  return m;
}
