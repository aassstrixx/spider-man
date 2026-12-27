// The foot of every street front, given depth: shop fronts with their goods,
// stalls and terraces on the pavement, carts with a queue, sheds over the walk,
// cellar doors, pipes, bicycles and the day's litter. No two shops in a row are
// dressed alike. Deterministic per chunk.
import { rng } from '../../core/math';
import type { Activity, Prop, PropKind, Spot } from '../layout';
import { lookOf, outline } from './buildings';
import type { CityChunk, P } from './data';
import { Style } from './format';
import { facing } from './signage';
import { inSquare } from './square';

export interface Frontage { props: Prop[]; spots: Spot[] }

/** the shop bays the facades are painted with */
const BAY = 4.2;
const FRAMES = ['#1f4a38', '#6a2028', '#1c2c52', '#26262c', '#d8cdb4', '#1a5a62', '#a87820', '#7a3a26', '#3c4654', '#5a2a52', '#2f5a86', '#e4e0d4'];
type Shop = 'shop_a' | 'shop_b' | 'shop_c' | 'shop_d';

export function frontage(chunk: CityChunk): Frontage {
  const out: Frontage = { props: [], spots: [] };
  const put = (kind: PropKind, x: number, y: number, z: number, rot: number, extra: Partial<Prop> = {}) => out.props.push({ kind, x, y, z, rot, sx: 1, sy: 1, sz: 1, variant: 0, ...extra });
  const spot = (x: number, z: number, yaw: number, act: Activity) => out.spots.push({ x, y: 0, z, yaw, act });
  for (const b of chunk.buildings) {
    if (b.h < 5 || b.x0 > b.x1) continue;
    const style = lookOf(b).style;
    if (style === 8 || style === 11) continue;
    const ring = outline(b);
    for (let k = 0; k < ring.length; k++) {
      const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 4) continue;
      const f = facing(b, k, ax, az, bx, bz);
      if (!f.road) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz, nz = tx, rot = Math.atan2(nx, nz), along = rot + Math.PI / 2;
      const at = (u: number, off: number): P => [ax + tx * u + nx * off, az + tz * u + nz * off];
      const r = rng((b.seed * 1543 + k * 71 + Math.round(ax * 3) + Math.round(az * 7)) >>> 0);
      // the Great Square keeps its own front
      const grand = inSquare((ax + bx) / 2, (az + bz) / 2);
      const walk = f.walk;

      // a sidewalk shed along the whole of a front under repair
      const shed = !grand && b.h > 16 && L >= 12 && walk > 3 && r() < 0.06;
      if (shed) {
        const n = Math.floor((L - 1) / 6.1);
        for (let i = 0; i < n; i++) {
          const [x, z] = at((L - n * 6.1) / 2 + 3.05 + i * 6.1, 0);
          put('shed', x, 0, z, rot);
        }
      }

      if (f.front === 'shop') {
        let last: Shop | '' = '';
        for (let bay = 0; bay * BAY < L - 2.4; bay++) {
          const u0 = bay * BAY + 0.12, u1 = Math.min(L - 0.3, (bay + 1) * BAY - 0.12), w = u1 - u0;
          if (w < 2.2) continue;
          const um = (u0 + u1) / 2;
          let roll = r();
          let shop: Shop = roll < 0.34 ? 'shop_a' : roll < 0.62 ? 'shop_b' : roll < 0.86 ? 'shop_c' : 'shop_d';
          if (shop === last) shop = shop === 'shop_a' ? 'shop_b' : shop === 'shop_b' ? 'shop_c' : 'shop_a';
          last = shop;
          {
            const [x, z] = at(um, 0.012);
            put(shop, x, 0, z, rot, { sx: w / 3.96, color: FRAMES[(r() * FRAMES.length) | 0] });
          }
          if (grand) continue;
          roll = r();
          if (shop === 'shop_b') {
            if (walk > 1.9 && !shed && roll < 0.82) {
              const flowers = roll > 0.56;
              const [x, z] = at(um - 0.2, 0.3);
              put(flowers ? 'flowerstand' : 'fruitstand', x, 0, z, rot, { sx: Math.min(1, w / 3.2) });
              if (r() < 0.22) { const [u, v] = at(um + 0.6, 1.5); spot(u, v, rot + Math.PI, 'watch'); }
            }
            if (r() < 0.3) { const [x, z] = at(um + 1.3, 0.05); put('hatch', x, 0, z, rot); }
          } else if (shop === 'shop_c') {
            if (walk > 3.1 && !shed && roll < 0.75) {
              for (let n = 0, many = w > 3.6 && r() < 0.6 ? 2 : 1; n < many; n++) {
                const u = um + (many > 1 ? (n ? 1 : -1) : 0) * 1.05;
                const [x, z] = at(u, 1.55);
                put('cafe', x, 0, z, rot, { variant: r() < 0.4 ? 1 : 0, color: FRAMES[(r() * 4) | 0] });
                for (const s of [-1, 1]) {
                  if (r() > 0.55) continue;
                  const [sx, sz] = at(u + s * 0.72, 1.55);
                  spot(sx, sz, Math.atan2(-tx * s, -tz * s), 'sit');
                }
              }
            }
            if (walk > 1.8 && r() < 0.6) { const [x, z] = at(u0 + 0.5, Math.min(walk - 0.6, 1.9)); put('menuboard', x, 0, z, rot + (r() - 0.5)); }
          } else if (shop === 'shop_a') {
            if (walk > 1.6 && roll < 0.28) { const [x, z] = at(u0 + 0.4, 0.5); put('yew', x, 0, z, r() * 6, { sx: 0.5, sy: 0.6, sz: 0.5, color: '#2f6a3c' }); }
            if (walk > 2.2 && r() < 0.14) { const [x, z] = at(um, Math.min(walk - 0.6, 2.2)); put('menuboard', x, 0, z, rot); }
          } else {
            if (roll < 0.4) { const [x, z] = at(um + 0.8, 0.45); put('bags', x, 0, z, rot); }
            if (r() < 0.25 && walk > 1.8) { const [x, z] = at(um - 0.6, 0.45); put('bike', x, 0, z, rot); }
          }
          if (r() < 0.12 && walk > 2.6) { const [x, z] = at(um + 1.1, walk - 1); put('freight', x, 0, z, rot + (r() - 0.5)); if (r() < 0.5) spot(x + nx * 0.2 + tx * 0.9, z + nz * 0.2 + tz * 0.9, along + Math.PI, 'talk'); }
          if (r() < 0.45) { const [x, z] = at(um + (r() - 0.5) * 3, 0.5 + r() * Math.max(0.3, walk - 1)); put('litter', x, 0, z, r() * 6); }
          if (r() < 0.07 && walk > 2) { spot(...at(um, 1.1), rot + Math.PI, 'talk'); spot(...at(um + 0.7, 1.2), rot - 1.9, 'talk'); }
        }
        // a cart at the kerb, with its queue
        if (!grand && L > 9 && walk > 3 && r() < 0.11) {
          const u = 2.5 + r() * (L - 7), off = walk - 0.85;
          const [x, z] = at(u, off);
          put('halal', x, 0, z, rot + Math.PI);
          spot(...at(u, off + 0.78), rot + Math.PI, 'vendor');
          for (let n = 0, many = 1 + ((r() * 4) | 0); n < many; n++) spot(...at(u + 0.2 + n * 0.75, off - 1.15 - (n % 2) * 0.12), n ? along + Math.PI : rot, 'queue');
        }
        if (!grand && L > 14 && walk > 3.2 && r() < 0.05) { const [x, z] = at(L * 0.6, walk - 0.75); put('bikedock', x, 0, z, along); }
      } else if (f.front === 'home' && !grand) {
        if (b.style !== Style.Walkup && b.style !== Style.Prewar && b.style !== Style.LowBlock) continue;
        // an iron railing round the front yard, open here and there for the steps
        if (walk > 3 && L >= 6) {
          const n = Math.floor((L - 0.6) / 2.45);
          for (let i = 0; i < n; i++) {
            if (r() < 0.24) continue;
            const [x, z] = at((L - n * 2.45) / 2 + 1.22 + i * 2.45, 1.32);
            put('areaway', x, 0, z, rot);
          }
          // the household's bins behind it, and someone sitting out
          if (r() < 0.7) { const [x, z] = at(1.3 + r() * Math.max(0, L - 2.6), 0.95); put('binstore', x, 0, z, rot); }
          if (r() < 0.3) { const [x, z] = at(L * (0.2 + 0.6 * r()), 2.1); spot(x, z, rot + (r() - 0.5), r() < 0.5 ? 'talk' : 'watch'); }
        }
        for (let u = 1.4; u < L - 1.2; u += 3.4) {
          const roll = r();
          if (roll < 0.07 && walk > 1.6) { const [x, z] = at(u, 0.4); put('bags', x, 0, z, rot); }
          else if (roll < 0.13 && walk > 1.6) { const [x, z] = at(u, 0.42); put('bike', x, 0, z, rot); }
          else if (roll < 0.19) { const [x, z] = at(u, 0.04); put('hatch', x, 0, z, rot); }
          else if (roll < 0.26) { const [x, z] = at(u, 0.0); put('pipes', x, 0, z, rot); }
          else if (roll < 0.29 && walk > 2.4) { const [x, z] = at(u, 0.6); put('trash', x, 0, z, rot); }
          else if (roll < 0.36 && walk > 2.6) { const [x, z] = at(u, walk - 0.7); put('bags', x, 0, z, rot + (r() - 0.5)); }
          if (r() < 0.16) { const [x, z] = at(u + r(), 0.4 + r() * Math.max(0.3, walk - 0.8)); put('litter', x, 0, z, r() * 6); }
        }
      }
    }
  }
  return out;
}
