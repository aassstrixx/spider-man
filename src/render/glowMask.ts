// Selective bloom: the alpha of the scene target says how far a pixel shines by
// itself. Lit surfaces (toon materials) write the strength of their own emissive
// light, so that a sunlit white wall never glows while a lamp or a lit window does.
// Unlit and hand-written shaders leave alpha at 1 and glow where they are bright.
import { ShaderLib } from 'three';

const toon = ShaderLib.toon;
if (!toon.fragmentShader.includes('GLOW_MASK')) {
  toon.fragmentShader = toon.fragmentShader.replace('#include <opaque_fragment>', /* glsl */`#include <opaque_fragment>
  #ifdef OPAQUE
    // GLOW_MASK
    gl_FragColor.a = smoothstep(0.1, 0.5, max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)));
  #endif`);
}
