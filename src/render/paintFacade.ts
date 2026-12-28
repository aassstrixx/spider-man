// How the game's picture paints a building, on top of what the facade shader
// (world/materials.ts) has already worked out from real materials: by night a hue
// of its own for every block within the palette of the hour, by day the colour of
// its materials, windows that differ from
// house to house, flat calm tone far off. Kept here so that the facade shader
// itself carries no more than the calls. All of it does nothing unless the
// style paints (PAINTED > 0).
//
// Nothing here may shimmer: no detail smaller than a few pixels is drawn, far
// windows melt into their mean, and everything is fixed to the building.

/** goes after the facade's noise functions (h21, vnoise) and the sky's defines */
export const GLSL_PAINT_FACADE = /* glsl */`
float paintBox(float x, float a, float b, float soft) { return smoothstep(a - soft, a + soft, x) * (1.0 - smoothstep(b - soft, b + soft, x)); }

// the hue a block takes at night, and by day (w: how strongly)
vec3 paintNightTone(float seed) {
  float k = h21(vec2(seed, 83.0)) * 6.0;
  return k < 1.0 ? vec3(0.16, 0.18, 0.56) : k < 2.0 ? vec3(0.32, 0.16, 0.48) : k < 3.0 ? vec3(0.14, 0.22, 0.46)
    : k < 4.0 ? vec3(0.24, 0.28, 0.44) : k < 5.0 ? vec3(0.38, 0.16, 0.34) : vec3(0.1, 0.2, 0.6);
}
// by day a house differs from its neighbour only a little: warmer or cooler,
// paler or more weathered, never another colour than what it is built of
vec3 paintDayTone(float seed) {
  float k = h21(vec2(seed, 83.0)) * 7.0;
  return k < 1.0 ? vec3(1.08, 0.97, 0.89) : k < 2.0 ? vec3(0.93, 0.97, 1.04) : k < 3.0 ? vec3(1.12, 1.09, 1.03)
    : k < 4.0 ? vec3(0.84, 0.82, 0.81) : k < 5.0 ? vec3(1.08, 0.93, 0.87) : k < 6.0 ? vec3(1.05, 1.01, 0.92) : vec3(1.0);
}
// the other lights that turn up here and there: amber, warm white, now and then red or blue
vec3 paintAccent(float k) {
  return k < 0.45 ? vec3(1.0, 0.56, 0.12) : k < 0.78 ? vec3(1.0, 0.86, 0.62) : k < 0.9 ? vec3(1.0, 0.12, 0.07) : vec3(0.24, 0.4, 1.0);
}

/** the light in a window after dark: a lamp colour for the house, now and then an accent */
void paintLamp(inout vec3 lampCol, vec2 id, float seed) {
  float night = smoothstep(0.55, 0.9, NIGHT) * PAINTED;
  if (night <= 0.0) return;
  float house = h21(vec2(seed, 37.0));
  // (before the dead of night most houses burn warm)
  house = mix(house * 0.5 + 0.5, house, CYANWIN);
  vec3 lamp = house < 0.24 ? vec3(0.84, 0.9, 1.0) : house < 0.48 ? vec3(1.0, 0.93, 0.8) : house < 0.56 ? vec3(1.0, 0.68, 0.36)
    : house < 0.8 ? vec3(1.0, 0.82, 0.56) : vec3(1.0, 0.6, 0.22);
  float own = h21(id.yx * 1.7 + seed * 11.0);
  if (own > 0.955) lamp = paintAccent(fract(own * 71.0));
  else if (own < 0.14) lamp = mix(lamp, vec3(0.9, 0.95, 1.0), 0.6);
  lampCol = mix(lampCol, lamp, night * 0.9);
}

/** far windows, box filtered, would still beat against the pixels: they melt into their mean */
void paintCalm(inout float cover, inout vec3 farWall, vec3 wall, vec4 win, float within, vec2 fw, vec2 g, float seed) {
  if (PAINTED <= 0.0) return;
  float calm = PAINTED * smoothstep(0.16, 0.38, max(fw.x, fw.y));
  cover = mix(cover, (win.y - win.x) * (win.w - win.z) * within, calm);
  farWall = mix(farWall, wall, calm * 0.8);
  // (a few floors and bays at a time take one tone, while such a patch is still large on screen)
  float large = 1.0 - smoothstep(0.35, 0.8, max(fw.x, fw.y));
  farWall *= 1.0 + PAINTED * large * 0.22 * (h21(vec2(floor(g.y / 5.0), floor(g.x / 7.0) + seed * 31.0)) - 0.5);
}

// lit windows far off: irregular dashes, pairs and columns, one habit to a house.
// Groups double with distance, so that a mark is never under a few pixels.
float paintDashes(vec2 g, float size, float key, float habit, vec2 aa, out float tint) {
  vec2 group = size * (habit < 0.45 ? vec2(3.0, 1.0) : habit < 0.75 ? vec2(1.0, 1.0) : vec2(1.0, 3.0));
  float row = floor(g.y / group.y);
  // (rows start where they like, so no columns line up)
  float shifted = g.x + (habit < 0.75 ? h21(vec2(row, key)) * group.x : 0.0);
  vec2 cell = vec2(floor(shifted / group.x), row), at = vec2(fract(shifted / group.x), fract(g.y / group.y));
  float busy = h21(vec2(cell.y, key + 3.0));
  float pick = h21(cell + key * 17.0);
  float on = step(1.0 - (0.05 + 0.26 * step(0.62, busy)), pick);
  float len = 0.35 + 0.6 * h21(cell.yx + key * 5.0);
  vec2 soft = clamp(aa / group, vec2(0.02), vec2(0.45));
  vec2 span = habit < 0.45 ? vec2(len, 0.46) : habit < 0.75 ? vec2(0.62, 0.55) : vec2(0.5, len);
  tint = h21(cell * 1.31 + key);
  return on * paintBox(at.x, 0.5 - span.x * 0.5, 0.5 + span.x * 0.5, soft.x) * paintBox(at.y, 0.5 - span.y * 0.5, 0.5 + span.y * 0.5, soft.y)
    * (0.55 + 0.7 * h21(cell + key * 29.0));
}

void paintFacade(inout vec3 col, inout vec3 glow, vec3 N, float u, float h, float wy, float width, float seed, float face,
    vec2 g, float cols, float first, float floorTall, vec3 lampCol, float fine, float glass, vec4 win, float awake) {
  if (PAINTED <= 0.0) return;
  const vec3 LUMA = vec3(0.299, 0.587, 0.114);
  float dist = distance(cameraPosition, vWorld);
  float nightK = smoothstep(0.55, 0.9, NIGHT) * PAINTED;
  float duskK = DUSK * PAINTED;
  float dayK = (1.0 - smoothstep(0.1, 0.45, NIGHT)) * (1.0 - DUSK) * PAINTED;
  float struck = smoothstep(0.0, 0.25, dot(N, SUNDIR));
  // how much of this spot is glass, steady at any distance
  float pane = mix((win.y - win.x) * (win.w - win.z), glass, fine);
  float roofLine = vSize.y - h;
  // marks of light that never get under a few pixels: two sizes of them, one fading into the other
  vec2 aa = fwidth(g);
  float px = max(aa.x, aa.y);                          // windows under one pixel
  float habit = h21(vec2(seed, 43.0));
  float t = 0.0, m0 = 0.0, m1 = 0.0, tintA = 0.0, tintB = 0.0, within = 0.0;
  if (nightK > 0.0 || duskK > 0.0) {                    // (the day has no use for them)
    float level = log2(max(px * 4.5, 1.0)), a = exp2(floor(level)), key = seed * 31.0 + face * 0.37;
    t = fract(level);
    m0 = paintDashes(g, a, key, habit, aa, tintA);
    m1 = paintDashes(g, a * 2.0, key, habit, aa, tintB);
    within = step(0.0, g.x) * step(g.x, cols) * step(0.0, g.y) * step(first + (floor(g.y) + 1.0) * floorTall, vSize.y + 0.05);
  }

  // by day each block keeps the colour of its brick, stone or glass, a shade apart
  if (dayK > 0.0) {
    col *= mix(vec3(1.0), paintDayTone(seed), dayK);
    // (and a front that is mostly glass holds the blue of the sky)
    glow += vec3(0.018, 0.062, 0.15) * smoothstep(0.55, 0.85, pane) * (0.45 + 0.55 * struck) * dayK;
  }

  // upright reflections brushed down the glass
  float wide = 1.0 - smoothstep(0.5, 1.2, fwidth(u));
  float streak = smoothstep(0.55, 0.72, vnoise(vec2(u * 0.55 + seed * 17.0, h * 0.014))) * wide;
  glow += mix(vec3(0.6, 0.74, 0.95) * 0.13 * (1.0 - NIGHT), paintNightTone(seed + 0.3) * 0.07, nightK)
    * streak * pane * PAINTED * (1.0 - 0.6 * duskK);

  // day: the shade side goes deep and cool and the foot of the street is darker still, so
  // that near things frame the washed distance
  if (dayK > 0.0) {
    float near = 1.0 - smoothstep(90.0, 340.0, dist);
    col *= mix(vec3(1.0), vec3(0.6, 0.64, 0.74), (1.0 - struck) * near * 0.75 * dayK);
    col *= 1.0 - 0.45 * near * (1.0 - smoothstep(10.0, 70.0, wy)) * dayK;
    glow *= 1.0 - 0.5 * near * (1.0 - smoothstep(10.0, 90.0, wy)) * dayK;
    glow *= mix(vec3(1.0), vec3(0.66, 0.72, 0.84), (1.0 - struck) * near * 0.7 * dayK);
  }
  // dusk: dark cool blocks near at hand, the far skyline flat shapes of pale paint
  if (duskK > 0.0) {
    float l = dot(col, LUMA);
    float near = 1.0 - smoothstep(110.0, 420.0, dist);
    col = mix(col, vec3(0.74, 0.78, 1.12) * l * 0.6 + vec3(0.004, 0.006, 0.022), near * 0.65 * duskK);
    glow *= mix(vec3(1.0), vec3(0.5, 0.54, 0.74), near * 0.8 * duskK * (1.0 - step(0.5, dot(glow, LUMA))));
    float gone = smoothstep(120.0, 480.0, dist) * duskK;
    float k = h21(vec2(seed, 91.0));
    vec3 flat_ = (k < 0.34 ? vec3(0.36, 0.2, 0.22) : k < 0.67 ? vec3(0.5, 0.36, 0.32) : vec3(0.33, 0.28, 0.36)) * (0.8 + 0.32 * struck);
    col = mix(col, flat_, gone * 0.7);
    glow *= 1.0 - gone * 0.85;
    glow += flat_ * 0.12 * gone;
    // (the far shapes keep a drawing: pale strokes where windows catch the sky)
    glow += vec3(0.5, 0.3, 0.3) * mix(m0, m1, t) * within * gone;
  }

  if (nightK > 0.0) {
    vec3 tone = paintNightTone(seed);
    float away = smoothstep(0.1, 0.3, px);
    // near: the lit windows of a house share a habit, so that no two walls read alike
    vec2 id = floor(g), f = fract(g);
    float keep = 1.0;
    if (habit < 0.3) keep = mix(0.12, 1.0, paintBox(f.y, 0.5, 0.82, 0.02));                     // dashes
    else if (habit < 0.55) keep = mix(0.1, 1.0, step(0.52, vnoise(id / vec2(3.0, 2.0) + seed * 40.0)));  // clusters
    else if (habit < 0.8) keep = mix(0.1, 1.0, step(0.55, h21(vec2(floor((id.x + floor(h21(vec2(id.y, seed)) * 4.0)) / 4.0), id.y) + seed * 9.0)));  // runs
    float l = dot(col, LUMA);
    // the walls sink, but each keeps its hue: that is what tells the blocks apart at night
    col = mix(col, tone * (0.18 + 1.3 * l), 0.7 * nightK) * (1.0 - mix(0.45, 0.25, away) * nightK);
    vec3 ambient = tone * (0.028 + 0.1 * l) * (1.0 - 0.35 * pane) * (0.8 + 0.2 * struck);
    glow = mix(glow, glow * mix(1.0, keep, glass), nightK * (1.0 - away));
    if (away > 0.0) {
      vec3 c0 = tintA > 0.94 ? paintAccent(fract(tintA * 53.0)) : lampCol;
      vec3 c1 = tintB > 0.94 ? paintAccent(fract(tintB * 53.0)) : lampCol;
      vec3 marks = mix(c0 * m0, c1 * m1, t) * within;
      // (before the dead of night the far windows burn orange across the water)
      float across = smoothstep(350.0, 900.0, dist) * (1.0 - CYANWIN);
      marks = mix(marks, dot(marks, LUMA) * vec3(3.2, 1.45, 0.34), across);
      // (in the dead of night the very far marks give way in part to a faint even light)
      float gone = smoothstep(1300.0, 2800.0, dist) * CYANWIN * 0.75;
      // (and fewer of them burn as the city goes to bed)
      marks = mix(marks, lampCol * 0.06 * within, gone) * mix(1.6, 1.2, CYANWIN) * clamp(0.4 + 0.6 * awake, 0.5, 1.3);
      glow = mix(glow, marks, away * nightK);
    }
    glow += ambient * nightK;
    // the canyon below holds the light of the street up the foot of the walls
    glow += vec3(0.62, 0.42, 0.26) * (col * 0.9 + 0.012) * exp(-max(wy - 3.0, 0.0) / 24.0) * (1.0 - pane) * nightK;
  }

  // a wet night: one side of every street leans magenta, the other blue. The colour
  // lies on the stone and leaves the windows their own, so a wall keeps its drawing.
  float wet = FALL * smoothstep(0.5, 0.9, NIGHT) * PAINTED;
  if (wet > 0.0) {
    bool red = N.x + N.z * 1.03 > 0.0;
    vec3 side = red ? vec3(0.85, 0.06, 0.34) : vec3(0.08, 0.22, 0.85);
    float low = 0.22 + 0.78 * exp(-max(wy - 4.0, 0.0) / 30.0);
    // (the colour lies in patches and in runs of water down the stone, and not every house
    // takes as much of it: an even coat would turn a wall into one flat slab)
    float patch_ = 0.25 + 1.1 * smoothstep(0.3, 0.68, vnoise(vec2(u * 0.11 + seed * 9.0, h * 0.07)));
    float runs = smoothstep(0.5, 0.72, vnoise(vec2(u * 0.9 + seed * 23.0, h * 0.045))) * (1.0 - smoothstep(0.35, 0.8, fwidth(u)));
    float share = 0.45 + 0.55 * h21(vec2(seed, 53.0));
    vec3 lean = red ? vec3(1.3, 0.72, 0.95) : vec3(0.74, 0.9, 1.3);
    col *= mix(vec3(1.0), lean, wet * 0.75 * share * (1.0 - pane));
    // (what the glass shows leans the same way, and so does the street that mirrors it)
    glow *= mix(vec3(1.0), lean, wet * 0.6 * low * pane);
    // the glass itself stays a dark cool hole in the wall, so that the windows read
    glow += (side * (col * 1.3 + 0.005) * (patch_ + 0.9 * runs) * share * (1.0 - pane) + vec3(0.002, 0.008, 0.022) * pane) * low * wet;
  }

  // a broken light stroke along the top of some blocks and down one corner, close enough to read
  float nearby = 1.0 - smoothstep(160.0, 320.0, dist);
  if (nearby > 0.0 && h21(vec2(seed, 71.0)) < 0.5) {
    float thinH = max(0.09, fwidth(h) * 1.4), thinU = max(0.09, fwidth(u) * 1.4);
    float stroke = 1.0 - smoothstep(thinH * 0.6, thinH, roofLine);
    if (h21(vec2(seed, 72.0)) < 0.5) stroke = max(stroke, (1.0 - smoothstep(thinU * 0.6, thinU, u)) * step(vSize.y * 0.35, h));
    stroke *= smoothstep(0.3, 0.42, vnoise(vec2(u * 0.35 + h * 0.35, seed * 19.0 + face))) * nearby * PAINTED * struck;
    vec3 light = mix(mix(vec3(1.0, 0.82, 0.58), vec3(1.0, 0.62, 0.56), duskK), vec3(0.3, 0.36, 0.72), nightK);
    col = mix(col, light, stroke * 0.85);
    glow = mix(glow, light * 0.1 * NIGHT, stroke * 0.85);
  }
}

/** roofs: each with a tint of its house, dark and cool under a pink or a night sky */
void paintRoof(inout vec3 roof, float edge, float seed) {
  if (PAINTED <= 0.0) return;
  float l = dot(roof, vec3(0.299, 0.587, 0.114));
  float night = smoothstep(0.5, 0.9, NIGHT) * PAINTED;
  float cool = max(DUSK * PAINTED, night);
  vec3 tone = mix(vec3(0.6, 0.76, 1.35), paintNightTone(seed) * 3.2, 0.6 * night);
  roof = mix(roof, tone * l * 0.55, cool * 0.8);
  roof *= mix(vec3(1.0), paintDayTone(seed), (1.0 - cool) * PAINTED);
  roof *= 1.0 + 0.3 * (1.0 - cool) * PAINTED;          // (bright under the day's sun)
  float near = 1.0 - smoothstep(120.0, 260.0, distance(cameraPosition, vWorld));
  float stroke = (1.0 - smoothstep(0.08, 0.08 + fwidth(edge) * 1.3, abs(edge - 0.35))) * step(h21(vec2(seed, 73.0)), 0.5) * near;
  roof = mix(roof, mix(vec3(0.5, 0.36, 0.28), vec3(0.12, 0.18, 0.44), cool), stroke * 0.7 * PAINTED);
}
`;
