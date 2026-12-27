// How the 'toon' style paints a building, on top of what the facade shader
// (world/materials.ts) has already worked out. Kept here so that the facade
// shader itself carries no more than the calls. Every function does nothing
// unless the style is on (PAINTED > 0).

/** goes after the facade's noise functions (h21, vnoise) and the sky's defines */
export const GLSL_TOON_FACADE = /* glsl */`
float toonBox(float x, float a, float b, float soft) { return smoothstep(a - soft, a + soft, x) * (1.0 - smoothstep(b - soft, b + soft, x)); }
// lit windows far off: separate small specks in sparse runs, never a block lit solid.
// Groups double in size with distance, so a speck stays a few pixels across.
float toonSpecks(vec2 g, float size, float key, float aa) {
  vec2 group = vec2(size, size);
  vec2 cell = floor(g / group), at = fract(g / group);
  // runs: some floors are busier than others, and neighbours along a floor go together
  float busy = h21(vec2(cell.y, key));
  float run = h21(vec2(floor((cell.x + busy * 7.0) / 3.0), cell.y) + key * 3.0);
  float on = step(1.0 - (0.04 + 0.2 * step(0.68, busy)), h21(cell + key * 17.0)) + step(0.9, run) * step(0.55, busy);
  float soft = clamp(aa / size, 0.02, 0.3);
  return min(on, 1.0) * toonBox(at.x, 0.14, 0.86, soft) * toonBox(at.y, 0.24, 0.72, soft) * (0.45 + 0.75 * h21(cell.yx + key * 5.0));
}

void toonFacade(inout vec3 col, inout vec3 glow, vec3 N, float u, float h, float wy, float width, float seed, float face,
    vec2 g, float cols, float first, float floorTall, vec3 lampCol, float fine) {
  if (PAINTED <= 0.0) return;
  const vec3 LUMA = vec3(0.299, 0.587, 0.114);
  float dist = distance(cameraPosition, vWorld);
  float nightK = smoothstep(0.55, 0.9, NIGHT) * PAINTED;
  float duskK = DUSK * PAINTED;
  float dayK = (1.0 - smoothstep(0.1, 0.45, NIGHT)) * (1.0 - DUSK) * PAINTED;
  float struck = smoothstep(0.0, 0.25, dot(N, SUNDIR));

  // a broken stroke along the top of some blocks and down one corner, light where
  // the sun strikes, dark where it does not
  if (h21(vec2(seed, 71.0)) < 0.6) {
    float wide = max(0.09, fwidth(h) * 1.3), tall = max(0.09, fwidth(u) * 1.3);
    float stroke = 1.0 - smoothstep(wide * 0.6, wide, vSize.y - h);
    if (h21(vec2(seed, 72.0)) < 0.5) stroke = max(stroke, (1.0 - smoothstep(tall * 0.6, tall, u)) * step(vSize.y * 0.35, h));
    stroke *= smoothstep(0.3, 0.42, vnoise(vec2(u * 0.35 + h * 0.35, seed * 19.0 + face))) * PAINTED;
    if (stroke > 0.0) {
      vec3 light = mix(mix(vec3(1.0, 0.82, 0.58), vec3(1.0, 0.5, 0.6), duskK), vec3(0.1, 0.42, 0.75), nightK);
      col = mix(col, mix(vec3(0.012, 0.014, 0.04), light, struck), stroke);
      glow = mix(glow, light * struck * 0.12 * NIGHT, stroke);
    }
  }

  // by day some blocks are washed whole in teal, orange, red or gold
  float pick = h21(vec2(seed, 83.0));
  if (pick < 0.6 && dayK > 0.0) {
    vec3 tone = pick < 0.2 ? vec3(0.05, 0.34, 0.42) : pick < 0.36 ? vec3(0.78, 0.27, 0.06) : pick < 0.46 ? vec3(0.54, 0.05, 0.09) : vec3(0.8, 0.5, 0.1);
    col = mix(col, tone * (0.3 + 1.5 * dot(col, LUMA)), 0.62 * dayK);
  }
  // day: the shade side goes deep teal and the foot of the street is darker still, so
  // that near things frame the washed distance
  if (dayK > 0.0) {
    float near = 1.0 - smoothstep(90.0, 320.0, dist);
    col *= mix(vec3(1.0), vec3(0.34, 0.6, 0.8), (1.0 - struck) * near * 0.8 * dayK);
    col *= 1.0 - 0.45 * near * (1.0 - smoothstep(10.0, 70.0, wy)) * dayK;
    glow *= mix(vec3(1.0), vec3(0.45, 0.7, 0.85), (1.0 - struck) * near * 0.7 * dayK);
  }
  // dusk: dark cool blocks near at hand, the far skyline flat shapes of pale paint
  if (duskK > 0.0) {
    float l = dot(col, LUMA);
    float near = 1.0 - smoothstep(110.0, 420.0, dist);
    col = mix(col, vec3(0.3, 0.72, 1.45) * l * 0.5 + vec3(0.003, 0.012, 0.035), near * 0.85 * duskK);
    glow *= mix(vec3(1.0), vec3(0.3, 0.45, 0.75), near * 0.8 * duskK * (1.0 - step(0.5, dot(glow, LUMA))));
    float gone = smoothstep(90.0, 420.0, dist) * duskK;
    vec3 flat_ = mix(vec3(0.62, 0.2, 0.4), vec3(0.92, 0.5, 0.58), h21(vec2(seed, 91.0))) * (0.78 + 0.34 * struck);
    col = mix(col, flat_, gone * 0.82);
    glow *= 1.0 - gone * 0.85;
    glow += flat_ * 0.12 * gone;
  }

  // night: walls sink to silhouettes and only specks of window stay alight
  if (nightK > 0.0) {
    vec2 aa = fwidth(g);
    float px = max(aa.x, aa.y);                         // windows under one pixel
    float away = smoothstep(0.1, 0.32, px);
    // (nearest the darkest: they stand against the paler distance)
    col *= 1.0 - mix(0.82, 0.55, smoothstep(120.0, 700.0, dist)) * nightK;
    if (away > 0.0) {
      float within = step(0.0, g.x) * step(g.x, cols) * step(0.0, g.y) * step(first + (floor(g.y) + 1.0) * floorTall, vSize.y + 0.05);
      float level = log2(max(px * 3.2, 1.0));
      float a = exp2(floor(level));
      float key = seed * 31.0 + face * 0.37;
      float specks = mix(toonSpecks(g, a, key, px), toonSpecks(g, a * 2.0, key, px), fract(level)) * within;
      // (in the blue hour they are the warm thing in the picture: brighter then)
      vec3 lamp = lampCol * specks * mix(1.35, 0.9, CYANWIN) * (1.0 - mix(0.2, 0.55, CYANWIN) * smoothstep(500.0, 1500.0, dist));
      // (before the dead of night the far windows burn orange)
      float across = smoothstep(350.0, 900.0, dist) * (1.0 - CYANWIN);
      lamp = mix(lamp, dot(lamp, LUMA) * vec3(3.0, 1.2, 0.26), across * 0.92);
      vec3 dark = lamp + min(glow, vec3(0.05)) * vec3(0.3, 0.5, 1.0);
      glow = mix(glow, dark, away * nightK);
    } else {
      glow *= mix(vec3(1.0), vec3(0.85), nightK);
    }
    // a small crimson lamp at one corner of a few tall roofs
    if (vSize.y > 45.0 && h21(vec2(seed, 97.0)) < 0.2 && h21(vec2(seed, face + 41.0)) < 0.5) {
      float r = max(0.35, max(fwidth(u), fwidth(h)) * 1.15);
      vec2 q = vec2(u - r, vSize.y - h - r);
      float lampAt = 1.0 - smoothstep(r * 0.55, r, length(q));
      col = mix(col, vec3(0.2, 0.0, 0.03), lampAt * nightK);
      glow = mix(glow, vec3(1.5, 0.02, 0.16), lampAt * nightK);
    }
  }
  // a wet night: one side of every street is lit magenta-red, the other cyan
  float wet = FALL * smoothstep(0.5, 0.9, NIGHT) * PAINTED;
  if (wet > 0.0) {
    vec3 side = N.x + N.z * 1.03 > 0.0 ? vec3(1.0, 0.025, 0.2) : vec3(0.02, 0.55, 0.85);
    float low = 0.3 + 0.7 * exp(-max(wy - 4.0, 0.0) / 34.0);
    float patch_ = 0.55 + 0.75 * smoothstep(0.35, 0.6, vnoise(vec2(u * 0.11 + seed * 9.0, h * 0.07)));
    glow += side * (col * 1.3 + 0.022) * low * patch_ * wet;
    float l = dot(glow, LUMA);
    glow = mix(glow, side * l * 2.2, 0.45 * wet * step(0.12, l));
  }
}

/** roofs: dark and cool under a pink or a night sky, a light stroke on some edges */
void toonRoof(inout vec3 roof, float edge, float seed) {
  if (PAINTED <= 0.0) return;
  float l = dot(roof, vec3(0.299, 0.587, 0.114));
  float cool = max(DUSK, smoothstep(0.5, 0.9, NIGHT)) * PAINTED;
  roof = mix(roof, vec3(0.35, 0.75, 1.6) * l * 0.55, cool * 0.8);
  float stroke = (1.0 - smoothstep(0.08, 0.08 + fwidth(edge) * 1.3, abs(edge - 0.35))) * step(h21(vec2(seed, 73.0)), 0.55);
  roof = mix(roof, mix(vec3(0.5, 0.36, 0.28), vec3(0.05, 0.22, 0.42), cool), stroke * 0.75 * PAINTED);
}
`;
