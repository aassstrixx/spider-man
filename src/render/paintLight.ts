// The painted colour of the light, for every lit material: warm where the sun
// strikes, cool violet in the shade, and a second colour along whatever turns
// away from the eye. It lies over the real materials and light and draws
// nothing of its own: no dots, strokes or lines.
import { ShaderLib } from 'three';
import './photoLight';

const SURFACE = /* glsl */`
if (PAINTED > 0.0) {
  const vec3 LUMA = vec3(0.299, 0.587, 0.114);
  float lumD = dot(reflectedLight.directDiffuse, LUMA), lumI = dot(reflectedLight.indirectDiffuse, LUMA);
  float shade = 1.0 - smoothstep(0.05, 0.42, lumD / (lumD + lumI + 1e-4));
  float shines = smoothstep(0.06, 0.4, dot(totalEmissiveRadiance, LUMA));
  vec3 toEye = normalize(vViewPosition);
  float toSun = dot(nonPerturbedNormal, normalize((viewMatrix * vec4(SUNDIR, 0.0)).xyz));
  float away = length(vViewPosition);

  vec3 cool = mix(vec3(0.86, 0.92, 1.12), vec3(0.8, 0.82, 1.28), NIGHT);
  outgoingLight *= mix(vec3(1.0), cool, shade * 0.7 * PAINTED * (1.0 - shines));
  outgoingLight *= mix(vec3(1.0), vec3(1.1, 1.02, 0.88), (1.0 - shade) * (1.0 - NIGHT) * PAINTED * (1.0 - shines));
  // (only near by: on a far silhouette such an edge would crawl)
  float up = inverseTransformDirection(nonPerturbedNormal, viewMatrix).y;
  float turned = smoothstep(0.42, 0.96, 1.0 - saturate(dot(nonPerturbedNormal, toEye))) * (1.0 - smoothstep(0.45, 0.8, up));
  float side = smoothstep(-0.2, 0.3, toSun);
  vec3 rimColour = mix(mix(vec3(0.12, 0.24, 0.6), vec3(1.0, 0.5, 0.2), side), mix(vec3(0.6, 0.05, 0.4), vec3(0.08, 0.24, 0.85), side), NIGHT);
  // more on a wet night and on small rounded things than on whole walls
  outgoingLight += rimColour * turned * mix(0.14, 0.05, NIGHT) * (1.0 + 2.0 * FALL) * PAINTED * (1.0 - shines) * (1.0 - smoothstep(40.0, 140.0, away));
}`;

const toon = ShaderLib.toon;
const SUM_END = 'reflectedLight.indirectSpecular + totalEmissiveRadiance;';
if (!toon.fragmentShader.includes(SUM_END)) console.warn('paintLight: the toon shader differs; the painted light is off');
else toon.fragmentShader = toon.fragmentShader.replace(SUM_END, SUM_END + '\n' + SURFACE);
