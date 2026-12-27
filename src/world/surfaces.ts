// What things are made of: photo-scanned brick, stone, asphalt, bark and the
// rest (CC0, cooked by tools/textures.py), held in two texture arrays that the
// city's shaders sample by metres of real surface. The colour sheet multiplies
// a surface's own tint; the relief sheet bends its normal and says how rough it is.
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three';
import albedoUrl from '../assets/textures/albedo.jpg?url';
import reliefUrl from '../assets/textures/relief.jpg?url';

export const enum Tex { Brick, OldBrick, Ashlar, Blocks, Concrete, Plaster, Flags, Asphalt, Cracked, Granite, Grass, Bark, Sheet, Gravel, Planks, Path, Leaves }
const LAYERS = 17;

function array(data: Uint8Array, size: number, depth: number): DataArrayTexture {
  const t = new DataArrayTexture(data, size, size, depth);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 16;   // (three lowers it to what the card can do)
  t.needsUpdate = true;
  return t;
}

/** until the sheets arrive every surface is plain and flat */
function plain(r: number, g: number, b: number) {
  const data = new Uint8Array(LAYERS * 4);
  for (let i = 0; i < LAYERS; i++) data.set([r, g, b, 255], i * 4);
  return array(data, 1, LAYERS);
}

export const surfaceUniforms = { uAlbedo: { value: plain(128, 128, 128) }, uRelief: { value: plain(128, 128, 210) } };

async function sheet(url: string): Promise<DataArrayTexture> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const size = image.width;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, size, image.height).data;
  return array(new Uint8Array(pixels.buffer), size, image.height / size);
}

let loading: Promise<void> | null = null;

export function loadSurfaces(): Promise<void> {
  return (loading ??= Promise.all([sheet(albedoUrl), sheet(reliefUrl)]).then(([albedo, relief]) => {
    surfaceUniforms.uAlbedo.value = albedo;
    surfaceUniforms.uRelief.value = relief;
  }));
}

/**
 * For fragment shaders. `st` is in metres on the surface, `span` how many
 * metres one repeat of the texture covers.
 */
export const GLSL_SURFACES = `
uniform sampler2DArray uAlbedo;
uniform sampler2DArray uRelief;
// the animated style paints the city in flat planes: its shader sets this (render/toonSurface.ts)
#define HAS_SURFACES
float gPaint = 0.0;
// colour of the material, as a multiple of its mean
vec3 surfColour(int layer, vec2 st, float span){ return mix(texture(uAlbedo, vec3(st / span, float(layer))).rgb * 2.0, vec3(1.0), 0.78 * gPaint); }
// xy: the lean of the surface along st, z: roughness
vec3 surfRelief(int layer, vec2 st, float span){
  vec3 s = texture(uRelief, vec3(st / span, float(layer))).rgb;
  return vec3((s.rg * 2.0 - 1.0) * (1.0 - 0.85 * gPaint), s.b);
}
`;
