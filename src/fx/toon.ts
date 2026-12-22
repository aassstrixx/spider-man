import { DataTexture, LinearFilter, RGBAFormat } from 'three';

let gradient: DataTexture | null = null;
/** Soft painted light ramp shared by every toon material. */
export function toonGradient(): DataTexture {
  if (gradient) return gradient;
  const steps = [92, 96, 108, 140, 190, 226, 244, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  gradient = new DataTexture(data, steps.length, 1, RGBAFormat);
  gradient.minFilter = gradient.magFilter = LinearFilter;
  gradient.needsUpdate = true;
  return gradient;
}
