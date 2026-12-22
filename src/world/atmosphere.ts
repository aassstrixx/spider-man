// Depth layers of night air. Replaces three's flat fog for every material in the
// game: near towers keep their own colour, the middle distance takes the haze,
// and the far city dissolves into the glowing sky behind it.
import { ShaderChunk } from 'three';
import { GLSL_PALETTE } from './palette';

ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif
`;
ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = transpose(mat3(viewMatrix)) * mvPosition.xyz + cameraPosition;
#endif
`;
ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  ${GLSL_PALETTE}
#endif
`;
ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  {
    vec3 ray = vFogWorld - cameraPosition;
    float dist = length(ray);
    ray /= max(dist, 0.001);
    vec4 fw = districtW(vFogWorld.xz);
    float up = max(vFogWorld.y, 0.0);
    #ifdef FOG_EXP2
      float fn = 100.0, ff = 1100.0;
    #else
      float fn = fogNear, ff = fogFar;
    #endif
    // cool night air, a little warmer towards the last of the dusk
    float t = duskward(ray);
    vec3 haze = mix(hazeColor(fw), horizonColor(fw), t * t * 0.45);
    // looking down from height the air is clear; haze gathers along level lines of sight
    float level = 1.0 - smoothstep(0.1, 0.65, abs(ray.y));
    float mid = smoothstep(fn + 40.0, fn + 420.0, dist) * 0.6 * mix(1.0, 0.65, smoothstep(30.0, 190.0, up)) * (0.45 + 0.55 * level);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze * 0.95, mid);
    // the air over the streets catches the glow of the lamps
    float mist = exp(-up / 18.0) * smoothstep(50.0, 340.0, dist) * 0.24 * level;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze + streetColor(fw) * 0.09, mist);
    // far layer: silhouettes fading into the sky behind them
    float far = smoothstep(fn + 380.0, ff + 120.0, dist);
    vec3 behind = skyGradient(normalize(vec3(ray.x, max(ray.y, 0.0) * 0.5 + 0.035, ray.z)), cameraPosition.xz);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, behind * 0.9, far * 0.85);
  }
#endif
`;
