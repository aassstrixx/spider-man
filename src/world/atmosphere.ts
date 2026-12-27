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
    vec4 fw = mix(districtW(vFogWorld.xz), districtW(cameraPosition.xz), smoothstep(150.0, 650.0, dist));
    float up = max(vFogWorld.y, 0.0);
    #ifdef FOG_EXP2
      float fn = 100.0, ff = 1100.0;
    #else
      float fn = fogNear, ff = fogFar;
    #endif
    // cool night air, a little warmer towards the last of the dusk
    float t = duskward(ray);
    vec3 haze = mix(hazeColor(fw), horizonColor(fw), t * t * 0.45);
    if (PHOTO > 0.5) {
      // clear air: things pale and cool evenly with distance, sooner in weather
      vec3 air = mix(hazeColor(fw), horizonColor(fw), 0.35 + 0.4 * t * t);
      float thickness = (0.00017 + 0.00029 * FALL + 0.00012 * SNOW) * mix(1.0, 0.5, smoothstep(40.0, 320.0, up));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, air, 1.0 - exp(-max(dist - 40.0, 0.0) * thickness));
      if (FOGGY > 0.01) {
        float murk = (1.0 - exp(-max(dist - 14.0, 0.0) * 0.0085)) * FOGGY * mix(1.0, 0.45, smoothstep(40.0, 260.0, up));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uSky[18] + haze * 0.25, murk);
      }
      float end = smoothstep(ff * 0.6, ff * 1.5, dist);
      vec3 beyond = skyGradient(normalize(vec3(ray.x, max(ray.y, 0.0) * 0.5 + 0.035, ray.z)), cameraPosition.xz);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, beyond * 0.95, end * 0.85);
    } else {
    // looking down from height the air is clear; haze gathers along level lines of sight
    float level = 1.0 - smoothstep(0.1, 0.65, abs(ray.y));
    float mid = smoothstep(fn + 120.0, ff * 0.55, dist) * 0.55 * mix(1.0, 0.65, smoothstep(30.0, 190.0, up)) * (0.45 + 0.55 * level);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze * 0.95, mid);
    // the air over the streets catches the glow of the lamps
    float mist = exp(-up / 18.0) * smoothstep(70.0, 520.0, dist) * 0.2 * level;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze + streetColor(fw) * 0.09, mist);
    // fog closes everything in, thinning with height
    if (FOGGY > 0.01) {
      float murk = (1.0 - exp(-max(dist - 14.0, 0.0) * 0.0085)) * FOGGY * mix(1.0, 0.45, smoothstep(40.0, 260.0, up));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, uSky[18] + haze * 0.25, murk);
    }
    // far layer: silhouettes fading into the sky behind them
    float far = smoothstep(ff * 0.5, ff * 1.45, dist);
    vec3 behind = skyGradient(normalize(vec3(ray.x, max(ray.y, 0.0) * 0.5 + 0.035, ray.z)), cameraPosition.xz);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, behind * 0.9, far * 0.8);
    }
  }
#endif
`;
