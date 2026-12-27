// Counts the billboards and screens of the whole city, and those that hang
// outside the places that are meant to have them (there must be none).
//   npx vite-node tools/map/checkBoards.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const real = globalThis.fetch;
globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = String(input);
  if (!url.includes('.pack')) return real(input as string, init);
  return new Response(readFileSync(join(process.cwd(), url.replace(/^.*?(src\/)/, '$1').split('?')[0])));
}) as typeof fetch;

const city = await import('../../src/world/city/data');
await city.loadCity();
const { signage } = await import('../../src/world/city/signage');
const { composeSquare } = await import('../../src/world/city/boards');
const { AD_ZONES, adZone } = await import('../../src/world/city/adzones');

const count: Record<string, number> = {};
let outside = 0;
const add = (s: { x: number; z: number; mode?: string }) => {
  const zone = adZone(s.x, s.z);
  if (!zone) outside++;
  const k = zone?.name ?? `outside (${s.mode ?? 'led'})`;
  count[k] = (count[k] ?? 0) + 1;
};
for (const s of composeSquare().screens) add(s);
for (const chunk of city.data.chunks) for (const s of signage(chunk).screens) add(s);
console.log(count);
console.log(`zones: ${AD_ZONES.length}, boards outside them: ${outside}`);
if (outside) process.exit(1);
