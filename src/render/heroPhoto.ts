// Skin and hair as a camera would see them: no painted tones, only what the
// surface is, for the lights of photoLight.ts to work on. The hero's latex, his
// emblem and lenses answer to the real lights already (CharacterModel's own
// shading) and are left exactly as they are.

/** surfaces whose painted shading gives way to physical light in a photograph */
export const PHOTO_SURFACES = new Set(['skin', 'hair']);

/** the comic touch on a figure: a clean edge of light that also keeps them clear of dark walls */
const RIM = `
    if (RIMLIGHT > 0.0) {
      float turned = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      float sunSide = smoothstep(-0.25, 0.35, dot(normal, normalize((viewMatrix * vec4(SUNDIR, 0.0)).xyz)));
      vec3 edgeLight = mix(vec3(0.16, 0.3, 0.62), mix(vec3(0.75, 0.48, 0.24), vec3(0.3, 0.36, 0.6), NIGHT), sunSide);
      totalEmissiveRadiance += edgeLight * smoothstep(0.62, 0.86, turned) * 0.3 * RIMLIGHT;
    }`;

const SURFACES: Record<string, string> = {
  skin: `
    gRough = 0.55; gF0 = vec3(0.028); gCel = 1.0;${RIM}`,
  hair: `
    gRough = 0.45; gCel = 1.0;${RIM}`,
  woven: `
    gRough = 0.86; gCel = 1.0;`,
};

/**
 * After dark, black latex under a natural sky has almost nothing to show. A dim
 * fill from the camera's side keeps the shape, and the style's edge of light keeps
 * the outline clear of dark walls. Nothing is added by day.
 */
const NIGHT_LATEX = `
    float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
    outgoingLight += vec3(0.007, 0.010, 0.020) * (0.35 + 0.65 * (1.0 - facing) * (1.0 - facing) + 0.5 * pow(facing, 3.0)) * NIGHT;
    // (broad and soft: anything narrow along a silhouette reads as a drawn line)
    outgoingLight += vec3(0.10, 0.19, 0.38) * smoothstep(0.2, 1.0, 1.0 - facing) * 0.22 * NIGHT * RIMLIGHT;`;

/** the painted style's two-colour rim on the suit: warm and violet by day, cyan and magenta after dark */
const TOON_LATEX = `
    float grazing = smoothstep(0.45, 0.95, 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0));
    float lightSide = smoothstep(-0.25, 0.3, dot(normal, normalize((viewMatrix * vec4(SUNDIR, 0.0)).xyz)));
    vec3 keyRim = mix(mix(vec3(0.04, 0.35, 0.55), vec3(0.95, 0.5, 0.22), lightSide), mix(vec3(0.85, 0.04, 0.26), vec3(0.02, 0.5, 0.82), lightSide), NIGHT);
    outgoingLight += keyRim * grazing * mix(0.16, 0.22, NIGHT) * (1.0 + FALL) * PAINTED;
    // (and a little of the night's colour on the black, so that he does not become a hole)
    outgoingLight += vec3(0.012, 0.009, 0.038) * (0.4 + 0.6 * grazing) * NIGHT * PAINTED;`;

/** GLSL to run after a figure's own shading has written outgoingLight */
export function heroAfter(surface: string): string {
  return surface === 'latex' || surface === 'mark' ? `if (PHOTO > 0.5 && PAINTED < 0.5) {${NIGHT_LATEX}\n}\nif (PAINTED > 0.0) {${TOON_LATEX}\n}` : '';
}

/** GLSL for a figure's surface, to run before the lights are summed */
export function heroPhoto(surface: string): string {
  const body = SURFACES[surface];
  return body ? `if (PHOTO > 0.5) {${body}\n}` : '';
}
