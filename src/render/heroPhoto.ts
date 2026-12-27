// The figures as a camera would see them: no painted tones, only what each
// surface is (gloss latex, knit, skin, hair) for the lights of photoLight.ts to
// work on. The cut of the hero's suit comes from CharacterModel's own suitCut
// and knit, so his design is the same in every style.

const SURFACES: Record<string, string> = {
  latex: `
    gRough = 0.3; gF0 = vec3(0.045); gEnv = 1.5;
    float panel = 0.0;
    if (uSuit > 0.5) {
      vec3 cut = suitCut(vRest);
      float near = 1.0 - smoothstep(7.0, 16.0, length(vViewPosition));
      panel = cut.x;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.014, 0.024) * (1.0 + knit(vRest) * 1.1), cut.x);
      diffuseColor.rgb *= 1.0 + knit(vRest * 1.7) * 0.35 * (1.0 - cut.x);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0012), cut.y * near);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.13, 0.135), cut.z * near * 0.7);
      gRough = mix(gRough, 0.72, cut.x);
    }
    // wet latex is a mirror, wet knit only darker
    gRough = mix(gRough, 0.13, uSoak * (1.0 - panel) * 0.7);`,
  mark: `
    gRough = 0.36;
    totalEmissiveRadiance += diffuseColor.rgb * 0.05 * NIGHT;`,
  skin: `
    gRough = 0.55; gF0 = vec3(0.028);`,
  hair: `
    gRough = 0.45;`,
  woven: `
    gRough = 0.86;
    vec2 wv = vec2(vRest.x + vRest.z, vRest.y) * 190.0;
    diffuseColor.rgb *= 1.0 + 0.09 * sin(wv.x + wv.y) * sin(wv.x - wv.y) * (1.0 - smoothstep(0.6, 2.2, fwidth(wv.x)));`,
  eye: `
    gRough = 0.08;`,
};

/** GLSL for a figure's surface, to run before the lights are summed */
export function heroPhoto(surface: string): string {
  const body = SURFACES[surface];
  return body ? `if (PHOTO > 0.5) {${body}\n}` : '';
}
