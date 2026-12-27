// How the surfaces read what reflections.ts draws for them. Only materials that
// ask for it (useReflections) compile any of this; palette.ts includes it so that
// it sits beside the imagined skyline it replaces.

export const GLSL_REFLECT = /* glsl */`
#ifdef REFLECTIONS
uniform sampler2D uProbe, uMirrorG, uMirrorW;
uniform vec4 uProbeAt;                  // xyz: where the panorama was taken, w: how far to trust it
uniform mat4 uMirrorGM, uMirrorWM;
uniform vec2 uMirrorOn;                 // wet street, water

// What a window at p shows along R: the real streets, as seen from where the
// panorama was taken and slid along a wall round that spot to keep the parallax.
vec3 glassMirror(vec3 fallback, vec3 p, vec3 R){
  if (uProbeAt.w <= 0.0) return fallback;
  vec3 o = p - uProbeAt.xyz;
  float away = length(o);
  float trust = (1.0 - smoothstep(110.0, 300.0, away)) * uProbeAt.w;
  if (trust <= 0.0) return fallback;
  float r = max(42.0, length(o.xz) + 14.0);
  float a = max(dot(R.xz, R.xz), 1e-4), b = dot(o.xz, R.xz), c = dot(o.xz, o.xz) - r * r;
  float t = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
  if (R.y < -0.02) t = min(t, max(p.y, 0.0) / -R.y);
  vec3 d = normalize(o + R * t);
  vec2 uv = vec2(atan(d.z, d.x) * 0.159155 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.318310 + 0.5);
  // (painted: windows hold the street in upright strokes)
  uv.y += (fract(sin(floor(uv.x * 240.0) * 17.31) * 43758.5453) - 0.5) * 0.045 * PAINTED;
  return mix(fallback, textureLod(uProbe, uv, 0.7 + 1.4 * PAINTED).rgb, trust);
}

// The wet street: a sharp mirror in the puddles, and on the damp asphalt between
// them long smears of every light running towards the eye. Returns the light to
// add; \`plain\` is the weight the imagined sky had without a mirror.
vec3 groundMirror(vec3 fallback, vec3 p, vec3 V, vec3 R, float fres, float puddle, float wet, float plain){
  vec3 flat_ = fallback * fres * plain;
  if (uMirrorOn.x <= 0.0 || abs(p.y) > 1.6) return flat_;
  vec4 h = uMirrorGM * vec4(p.x, 0.0, p.z, 1.0);
  if (h.w <= 0.0) return flat_;
  vec3 tilt = R - reflect(V, vec3(0.0, 1.0, 0.0));
  vec2 uv = h.xy / h.w + tilt.xz * 0.11;
  // (painted: the mirror is dragged down in strokes, side by side)
  float strip = fract(sin(floor(p.x * 2.3 + p.z * 0.4) * 41.7) * 43758.5453) - 0.5;
  uv.x += strip * 0.006 * PAINTED;
  float rough = 1.0 - puddle;
  // grain of the road: broken up along the smear, never a perfect glass
  float grain = fract(sin(dot(floor(p.xz * 17.0), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  float len = (0.006 + 0.11 * rough) * (1.0 + 1.4 * PAINTED);
  vec3 seen = vec3(0.0); float total = 0.0;
  for (int i = -3; i <= 3; i++) {
    float k = (float(i) + grain * rough) / 3.0;
    float w = 1.0 - abs(k) * 0.7;
    vec2 q = clamp(uv + vec2(grain * 0.006 * rough, k * len), 0.002, 0.998);
    seen += min(textureLod(uMirrorG, q, rough * 2.6).rgb, vec3(2.5)) * w;
    total += w;
  }
  seen /= total;
  float f = 0.14 + 0.86 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 3.0);
  vec3 real = seen * f * wet * mix(0.42, 1.0, puddle);
  return mix(flat_, real, uMirrorOn.x);
}

// Open water: the far bank and its lights, broken up and drawn out by the chop.
vec3 waterMirror(vec3 fallback, vec3 p, vec3 V, vec3 R){
  if (uMirrorOn.y <= 0.0) return fallback;
  vec4 h = uMirrorWM * vec4(p, 1.0);
  if (h.w <= 0.0) return fallback;
  vec3 tilt = R - reflect(V, vec3(0.0, 1.0, 0.0));
  vec2 uv = h.xy / h.w + vec2(tilt.x * 0.16 + tilt.z * 0.05, tilt.y * 0.32 + tilt.z * 0.12);
  float len = 0.018 + abs(tilt.y) * 0.14;
  vec3 seen = textureLod(uMirrorW, clamp(uv, 0.002, 0.998), 0.6).rgb * 0.4
    + textureLod(uMirrorW, clamp(uv + vec2(0.0, len), 0.002, 0.998), 1.6).rgb * 0.3
    + textureLod(uMirrorW, clamp(uv - vec2(0.0, len), 0.002, 0.998), 1.6).rgb * 0.3;
  float inside = smoothstep(0.0, 0.04, uv.y) * smoothstep(0.0, 0.04, 1.0 - uv.y);
  // lights carry across water far better than the dim walls between them
  seen += max(seen - 0.16, vec3(0.0)) * 1.2;
  return mix(fallback, min(seen * 1.15, vec3(3.0)), inside * uMirrorOn.y);
}
#endif
`;
