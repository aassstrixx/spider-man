// What the city's footprints cost as plain extrusions, in triangles, all told
// and within reach of a spot: the numbers the streaming distances are set from.
//
//   npx vite-node tools/map/cost.ts <datadir>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decode, chunkName, chunkCentre } from '../../src/world/city/format';

const src = process.argv[2];
const index = JSON.parse(readFileSync(join(src, 'index.json'), 'utf8'));
const chunks = (index.chunks as number[][]).map(([i, j]) => {
  const b = readFileSync(join(src, chunkName(i, j)));
  const c = decode(i, j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  return { at: chunkCentre(i, j), buildings: c.buildings.length, tris: c.buildings.reduce((s, x) => s + x.ring.length * 3 - 2, 0), trees: c.trees.length };
});
const sum = (list: typeof chunks) => list.reduce((s, c) => ({ buildings: s.buildings + c.buildings, tris: s.tris + c.tris, trees: s.trees + c.trees }), { buildings: 0, tris: 0, trees: 0 });
console.log('all', sum(chunks));
for (const r of [450, 900, 1600, 3000]) {
  console.log(`within ${r} m of Times Square`, sum(chunks.filter((c) => Math.hypot(c.at[0], c.at[1]) < r)));
}
