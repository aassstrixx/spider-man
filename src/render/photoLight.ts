// Physically based light for every surface of the game. All of them are toon
// materials, so this replaces three's toon lighting: with PHOTO off it is the
// stepped ramp as before; with it on, light falls off by the cosine, a
// microfacet highlight sits on top, and what is smooth mirrors the city.
// A material says how its surface behaves by setting gRough, gF0, gMetal and
// gEnv in its own code before the lights are summed.
import { ShaderChunk, ShaderLib } from 'three';
import { GLSL_SKY } from '../world/sky';

const PARS = /* glsl */`
varying vec3 vViewPosition;
${GLSL_SKY}

struct ToonMaterial {
  vec3 diffuseColor;
};

float gRough = 0.82;
vec3 gF0 = vec3(0.04);
float gMetal = 0.0;
/** share of the mirrored surroundings; 0 where a material brings its own reflections */
float gEnv = 1.0;
/** how far this surface takes light in steps: figures and things do, textured walls and ground never (it blotches them) */
float gCel = 0.0;

void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  if (PHOTO < 0.5) {
    vec3 flat_ = mix(vec3(saturate(dot(geometryNormal, directLight.direction))), getGradientIrradiance( geometryNormal, directLight.direction ), CEL);
    reflectedLight.directDiffuse += flat_ * directLight.color * BRDF_Lambert( material.diffuseColor );
    return;
  }
  float nl = saturate(dot(geometryNormal, directLight.direction));
  // (in soft steps, if the look asks for it)
  float steps = smoothstep(0.02, 0.09, nl) * 0.4 + smoothstep(0.46, 0.54, nl) * 0.46;
  reflectedLight.directDiffuse += mix(nl, steps, CEL * gCel) * directLight.color * BRDF_Lambert( material.diffuseColor ) * (1.0 - gMetal);
  if (nl <= 0.0) return;
  vec3 h = normalize(directLight.direction + geometryViewDir);
  float nh = saturate(dot(geometryNormal, h)), nv = saturate(dot(geometryNormal, geometryViewDir)) + 1e-4;
  float a = max(gRough * gRough, 0.035), a2 = a * a;
  float d = nh * nh * (a2 - 1.0) + 1.0;
  float spread = a2 / (PI * d * d);
  float seen = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2) + 1e-5);
  vec3 F = F_Schlick(gF0, 1.0, saturate(dot(geometryViewDir, h)));
  reflectedLight.directSpecular += min(spread * seen * F, vec3(6.0)) * nl * directLight.color;
}

void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor ) * (PHOTO > 0.5 ? 1.0 - gMetal : 1.0);
  #ifdef USE_FOG
  if (PHOTO > 0.5 && gEnv > 0.0) {
    float nv = saturate(dot(geometryNormal, geometryViewDir));
    vec3 F = gF0 + (max(vec3(1.0 - gRough), gF0) - gF0) * pow(1.0 - nv, 5.0);
    vec3 R = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
    // smooth surfaces show the city, rough ones only the light that fills the shade
    vec3 around = mix(envCity(R, vFogWorld.xz), irradiance * RECIPROCAL_PI, smoothstep(0.15, 0.8, gRough));
    reflectedLight.indirectSpecular += around * F * (1.0 - 0.7 * gRough) * gEnv;
  }
  #endif
}

#define RE_Direct RE_Direct_Toon
#define RE_IndirectDiffuse RE_IndirectDiffuse_Toon
`;

const SUM = 'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;';

ShaderChunk.lights_toon_pars_fragment = PARS;
if (!ShaderLib.toon.fragmentShader.includes(SUM)) console.warn('photoLight: the toon shader of this three.js differs; highlights are off');
ShaderLib.toon.fragmentShader = ShaderLib.toon.fragmentShader.replace(SUM,
  'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;');
