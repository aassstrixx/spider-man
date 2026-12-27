// Where the city hangs great boards and screens. Like the real one, it keeps
// them to the square, the next square down Broadway and the mouths of the great
// bridges and tunnels; everywhere else a street carries only its shop signs.

export interface AdZone { name: string; x0: number; x1: number; z0: number; z1: number; kind: 'square' | 'facade' | 'approach' }

const round = (name: string, x: number, z: number, r: number, kind: AdZone['kind']): AdZone => ({ name, x0: x - r, x1: x + r, z0: z - r, z1: z + r, kind });

export const AD_ZONES: AdZone[] = [
  { name: 'Times Square', x0: -110, x1: 110, z0: -330, z1: 270, kind: 'square' },
  round('Herald Square', 268, 930, 80, 'facade'),
  round('Lincoln Tunnel', -920, 480, 100, 'approach'),
  round('Queensboro Bridge', 1510, -1200, 100, 'approach'),
  round('Williamsburg Bridge', 2160, 3900, 110, 'approach'),
  round('Manhattan Bridge', 1540, 4500, 100, 'approach'),
];

export const adZone = (x: number, z: number) => AD_ZONES.find((a) => x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1) ?? null;
