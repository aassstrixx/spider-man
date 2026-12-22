import { DataTexture, NearestFilter, RGBAFormat } from 'three';

let gradient: DataTexture | null = null;
/** Three hard light bands shared by every toon material. */
export function toonGradient(): DataTexture {
  if (gradient) return gradient;
  const steps = [105, 105, 175, 255, 255];
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  gradient = new DataTexture(data, steps.length, 1, RGBAFormat);
  gradient.minFilter = gradient.magFilter = NearestFilter;
  gradient.needsUpdate = true;
  return gradient;
}
