// Everything a map of the city is drawn from, in one place: the outline one can
// visit, water and land, parks, footprints, streets, bridges and landmarks.
// The minimap and the full-screen map both read this (through `city.map`).
import type { MapPlace, MapRoad, MapSource } from '../../ui/mapData';
import { BOUNDARY, overWater } from '../layout';
import { data, ringArea, SHORE_EXTRA, type P } from './data';
import { Kind } from './format';

export function cityMap(): MapSource {
  const { index, park } = data;
  const roads: MapRoad[] = [];
  const names = index.names;
  for (const chunk of data.chunks) {
    for (const s of chunk.streets) {
      if (s.kind === Kind.Street || s.kind === Kind.Highway) roads.push({ points: s.points, width: s.width, kind: s.width >= 17 ? 'avenue' : 'road', name: names[s.name] || undefined });
    }
  }
  for (const key of ['drive', 'mall', 'path']) for (const l of park.lines[key] ?? []) roads.push({ points: l.p, width: l.w ?? (key === 'drive' ? 9 : 3), kind: key === 'drive' ? 'road' : 'walk' });
  const box = (ring: P[]) => {
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  };
  const places: MapPlace[] = [
    { name: 'Таймс-сквер', x: 0, z: -40, kind: 'square' },
    ...index.sights.map((s) => ({ name: s.name, x: s.x, z: s.z, kind: 'landmark' as const })),
    ...index.bridges.map((b) => ({ name: b.name, x: b.mid[0], z: b.mid[1], kind: 'bridge' as const })),
  ];
  return {
    boundary: BOUNDARY,
    isWater: overWater,
    land: [...index.land.map((l) => l.ring), ...SHORE_EXTRA],
    greens: [{ name: 'Центральный парк', ...box(park.outline) }, ...index.parks.filter((p) => p.name !== 'Central Park').flatMap((p) => p.rings.map((r) => ({ name: p.name, ...box(r) })))],
    buildings: [
      ...data.chunks.flatMap((c) => c.buildings.map((b) => ({ x: b.x, z: b.z, w: b.x1 - b.x0, d: b.z1 - b.z0, h: b.h }))),
      // (the modelled landmarks stand where their plain blocks were)
      ...index.sights.flatMap((s) => {
        if (!s.ring || !s.roof) return [];
        const xs = s.ring.map((p) => p[0]), zs = s.ring.map((p) => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
        return [{ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: s.roof }];
      }),
    ],
    trees: park.trees.filter((_, i) => i % 3 === 0).map((t) => [t[0], t[1]] as P),
    ponds: (park.areas.water ?? []).map((ring) => {
      const b = box(ring);
      return { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, r: Math.sqrt(Math.abs(ringArea(ring)) / Math.PI) };
    }),
    roads,
    bridges: index.bridges.map((s) => {
      const half = s.main / 2 + s.side;
      return { name: s.name, a: [s.mid[0] - s.dir[0] * half, s.mid[1] - s.dir[1] * half] as P, b: [s.mid[0] + s.dir[0] * half, s.mid[1] + s.dir[1] * half] as P, width: s.width };
    }),
    piers: [],
    rail: null,
    places,
    areas: [
      { name: 'Манхэттен', x: 300, z: -5200, big: true }, { name: 'Бруклин', x: 2900, z: 6100, big: true }, { name: 'Куинс', x: 3400, z: -1900, big: true }, { name: 'Нью-Джерси', x: -2900, z: 0, big: true },
      { name: 'Мидтаун', x: 200, z: 500 }, { name: 'Центральный парк', x: 330, z: -2200 }, { name: 'Верхний Вест-Сайд', x: -500, z: -2300 }, { name: 'Верхний Ист-Сайд', x: 1300, z: -2400 },
      { name: 'Гарлем', x: 100, z: -6800 }, { name: 'Вашингтон-Хайтс', x: -900, z: -10200 }, { name: 'Челси', x: -300, z: 1800 }, { name: 'Грамерси', x: 1200, z: 1900 },
      { name: 'Гринвич-Виллидж', x: 100, z: 2900 }, { name: 'Нижний Ист-Сайд', x: 1900, z: 3900 }, { name: 'Финансовый квартал', x: 700, z: 6200 }, { name: 'Дамбо', x: 2600, z: 5900 },
      { name: 'Река Гудзон', x: -1700, z: 3000 }, { name: 'Ист-Ривер', x: 2600, z: 1400 },
    ],
  };
}
