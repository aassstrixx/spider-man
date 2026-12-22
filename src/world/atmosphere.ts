// Coloured depth layers. Replaces three's flat fog for every material in the game:
// near towers keep their own colour, the middle distance takes the district's
// haze (gold towards the sun), and the far city dissolves into the sky behind it.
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
    // warm towards the sun, cooler away from it
    float t = sunward(ray);
    vec3 haze = mix(hazeColor(fw), horizonColor(fw), t * t * 0.7);
    // looking down from height the air is clear; haze gathers along level lines of sight
    float level = 1.0 - smoothstep(0.1, 0.65, abs(ray.y));
    float mid = smoothstep(fn + 40.0, fn + 420.0, dist) * 0.56 * mix(1.0, 0.6, smoothstep(30.0, 190.0, up)) * (0.45 + 0.55 * level);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze * 0.85, mid);
    // street mist in the district's colour
    float mist = exp(-up / 18.0) * smoothstep(50.0, 340.0, dist) * 0.3 * level;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(haze, streetColor(fw), 0.4) * 0.8, mist);
    // far layer: silhouettes fading into the sky behind them
    float far = smoothstep(fn + 280.0, ff + 80.0, dist);
    vec3 behind = skyGradient(normalize(vec3(ray.x, max(ray.y, 0.0) * 0.5 + 0.035, ray.z)), cameraPosition.xz);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, behind * 0.95, far * 0.9);
  }
#endif
`;
