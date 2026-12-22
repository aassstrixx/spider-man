import { Color, MeshToonMaterial } from 'three';
import { toonGradient } from '../fx/toon';

export const worldUniforms = { uNight: { value: 0 }, uTime: { value: 0 }, uSky: { value: new Color('#9fc3ff') }, uLamp: { value: new Color('#ffd58a') } };

const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// box filtered stripe: 1 inside [a,b] of a repeating cell, antialiased
float band(float x, float a, float b){ float w = fwidth(x) + 1e-4; return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }
`;

/** Window/brick facades evaluated per pixel on instanced unit boxes. */
export function facadeMaterial(): MeshToonMaterial {
  const m = new MeshToonMaterial({ gradientMap: toonGradient() });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, worldUniforms);
    s.vertexShader = 'attribute vec3 aSize; attribute vec2 aInfo; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec2 vInfo;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position * aSize; vSize = aSize; vN = normal; vInfo = aInfo;');
    s.fragmentShader = 'uniform float uNight; uniform float uTime; uniform vec3 uSky; uniform vec3 uLamp; varying vec3 vLocal; varying vec3 vSize; varying vec3 vN; varying vec2 vInfo;\n' + NOISE +
      s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float style = vInfo.x, seed = vInfo.y;
        float h = vLocal.y + vSize.y * 0.5;          // height above the box base
        bool xFace = abs(vN.x) > 0.5;
        float u = (xFace ? vLocal.z * -sign(vN.x) : vLocal.x * sign(vN.z)) + (xFace ? vSize.z : vSize.x) * 0.5;
        float width = xFace ? vSize.z : vSize.x;
        vec3 base = diffuseColor.rgb;
        if (vN.y > 0.5) {
          // tarred roof with seams
          vec2 q = vLocal.xz;
          diffuseColor.rgb = base * 0.42 + vec3(0.05, 0.05, 0.07);
          diffuseColor.rgb *= 1.0 - 0.18 * max(band(fract(q.x / 3.0), 0.0, 0.04), band(fract(q.y / 5.0), 0.0, 0.03));
          diffuseColor.rgb += (h21(floor(q * 1.6)) - 0.5) * 0.025;
        } else {
          vec2 cell = style < 0.5 ? vec2(2.4, 3.4) : style < 1.5 ? vec2(3.0, 3.2) : style < 2.5 ? vec2(2.2, 3.6) : vec2(5.0, 5.0);
          vec2 g = vec2(u, h) / cell;
          vec2 id = floor(g), f = fract(g);
          vec4 win = style < 0.5 ? vec4(0.04, 0.96, 0.08, 0.93) : style < 1.5 ? vec4(0.26, 0.74, 0.24, 0.8)
                   : style < 2.5 ? vec4(0.22, 0.78, 0.1, 0.86) : vec4(0.12, 0.88, 0.45, 0.85);
          float glass = band(f.x, win.x, win.y) * band(f.y, win.z, win.w);
          float inside = step(1.0, u) * step(u, width - 1.0) * step(h, vSize.y - 1.2);
          glass *= inside;
          // fade fine detail to its average far away to avoid shimmering
          float far = smoothstep(0.25, 0.75, max(fwidth(g.x), fwidth(g.y)));
          float cover = (win.y - win.x) * (win.w - win.z);
          float rnd = h21(id + seed * 91.7 + (xFace ? 17.0 : 0.0) + sign(vN.x + vN.z * 2.0) * 7.0);
          float lit = step(1.0 - (0.04 + uNight * 0.4), rnd);
          vec3 wall = base;
          if (style > 0.5 && style < 1.5) {
            float row = floor(h / 0.36);
            float mortar = max(band(fract(h / 0.36), 0.0, 0.16), band(fract(u / 0.8 + row * 0.5), 0.0, 0.07));
            wall = mix(base, base * 1.45, mortar * (1.0 - smoothstep(0.2, 0.6, fwidth(h / 0.36))));
            wall = mix(wall, vec3(0.82, 0.74, 0.62), band(f.x, win.x - 0.05, win.y + 0.05) * band(f.y, win.w, win.w + 0.09) * inside * (1.0 - far));
          } else if (style > 1.5 && style < 2.5) {
            wall = base * (1.0 + 0.32 * band(f.x, 0.0, 0.12)) * (1.0 - 0.25 * band(f.y, 0.0, 0.08));
          } else if (style > 2.5) {
            wall = base * (0.86 + 0.14 * step(0.5, fract(u * 1.4)) * (1.0 - smoothstep(0.2, 0.6, fwidth(u * 1.4))));
          }
          // glazing: banded sky reflection that slides with the view
          vec3 view = normalize(vViewPosition);
          float refl = fract((h * 0.022 + u * 0.013) + view.x * 0.6 + seed);
          vec3 pane = mix(vec3(0.05, 0.07, 0.15), uSky * 0.62, clamp(h / 130.0 + 0.18, 0.0, 0.85));
          pane += uSky * (step(0.82, refl) * 0.3 + step(0.93, refl) * 0.25);
          if (style < 0.5) pane = mix(pane, base * 1.2, 0.35);
          float mull = style < 0.5 ? band(f.x, 0.48, 0.52) * (1.0 - far) : style < 2.5 ? max(band(f.x, 0.485, 0.515), band(f.y, 0.5, 0.54)) * (1.0 - far) : max(band(fract(f.x * 3.0), 0.0, 0.06), band(fract(f.y * 3.0), 0.0, 0.07));
          pane = mix(pane, wall * 0.5, mull);
          vec3 col = mix(wall, pane, glass);
          vec3 avg = mix(wall, pane, cover * inside);
          col = mix(col, avg, far);
          vec3 warm = mix(uLamp, vec3(0.6, 0.85, 1.0), step(0.7, h21(id.yx + seed)));
          float emit = mix(glass * lit, cover * inside * (0.04 + uNight * 0.4), far);
          // shop fronts at street level
          if (vInfo.x > 0.5 && h < 3.6 && vSize.y > 6.0) {
            float bay = floor(u / 4.5);
            float shop = band(fract(u / 4.5), 0.08, 0.92) * band(h, 0.3, 2.9) * step(1.0, u) * step(u, width - 1.0);
            vec3 tint = 0.5 + 0.5 * cos(6.283 * (h21(vec2(bay, seed)) + vec3(0.0, 0.33, 0.66)));
            col = mix(wall * 0.55, mix(vec3(0.08, 0.09, 0.16), tint * 0.7, 0.45), shop);
            emit = shop * (0.15 + uNight * 0.75);
            warm = mix(uLamp, tint, 0.55);
          }
          // soot gradient near the ground keeps streets grounded
          col *= mix(0.72, 1.0, clamp(h / 14.0, 0.0, 1.0));
          diffuseColor.rgb = col;
          totalEmissiveRadiance += warm * emit * (0.18 + uNight * 0.9);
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
        float w = sin(vW.z * 0.21 + uTime * 0.8 + sin(vW.x * 0.11) * 2.0) + sin(vW.z * 0.53 - uTime * 1.3 + vW.x * 0.27);
        float crest = smoothstep(1.35, 1.55, w);
        diffuseColor.rgb = mix(diffuseColor.rgb, uSky * 0.8, crest * 0.7 + 0.18);
        float streak = step(0.75, sin(vW.x * 0.9 + sin(vW.z * 0.07) * 4.0)) * smoothstep(0.3, 1.6, w);
        totalEmissiveRadiance += uLamp * streak * uNight * 0.45;
      }`);
  };
  m.customProgramCacheKey = () => 'water';
  return m;
}
