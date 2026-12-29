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
    if (PAINTED > 0.0) {
      // painted air: distance in layers, each paler than the one before, so the far
      // city flattens into calm shapes
      float layered = 0.03 * smoothstep(60.0, 200.0, dist) + 0.09 * smoothstep(170.0, 240.0, dist) + 0.14 * smoothstep(360.0, 460.0, dist)
        + 0.2 * smoothstep(660.0, 820.0, dist) + 0.3 * smoothstep(1150.0, 1450.0, dist);
      layered *= mix(1.0, 0.85, smoothstep(60.0, 320.0, up)) * (1.0 + 0.1 * NIGHT);
      layered = min(layered, 0.9);
      vec3 air = mix(haze, horizonColor(fw), 0.25 + 0.35 * t * t);
      // lit things carry through the air more than what they stand on
      float bright = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
      float carried = smoothstep(mix(0.5, 0.1, NIGHT), mix(1.3, 0.5, NIGHT), bright);
      float through = mix(0.55, 0.85, NIGHT) * carried;
      #if defined(TOON) && defined(OPAQUE)
        // (what shines of itself says so in its alpha, see glowMask.ts: a lit window
        // or crown goes through the layers as it would through clear air)
        through = max(through, 0.92 * gl_FragColor.a * smoothstep(0.2, 0.45, NIGHT) * smoothstep(0.08, 0.4, bright));
      #endif
      gl_FragColor.rgb = mix(gl_FragColor.rgb, air, layered * (1.0 - through));
      // and after dark the depth of the streets holds the pale light of their lamps
      float canyon = exp(-up / 20.0) * smoothstep(40.0, 380.0, dist) * smoothstep(0.55, 0.9, NIGHT) * mix(0.25, 1.0, CYANWIN);
      // (seen steeply from above it thins, or the streets turn into flat pale bands)
      canyon *= 1.0 - 0.6 * smoothstep(0.25, 0.7, -ray.y);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.42, 0.3, 0.28), canyon * 0.22 * (1.0 - carried));
      if (FOGGY > 0.01) {
        float murk = (1.0 - exp(-max(dist - 14.0, 0.0) * 0.0085)) * FOGGY * mix(1.0, 0.45, smoothstep(40.0, 260.0, up));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uSky[18] + haze * 0.25, murk);
      }
      if (dist > ff * 0.6) {
        vec3 beyond = skyGradient(normalize(vec3(ray.x, max(ray.y, 0.0) * 0.5 + 0.035, ray.z)), cameraPosition.xz);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, beyond * 0.95, smoothstep(ff * 0.6, ff * 1.45, dist) * 0.85);
      }
    } else if (PHOTO > 0.5) {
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
