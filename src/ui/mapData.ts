// What the city map is drawn from. The city hands it all over as `city.map`
// (see src/world/city/map.ts); this only says what shape it takes.
import type { City } from '../world/layout';
import { COURSES } from '../missions/courses';

type Point = [number, number];
export interface MapRoad { points: Point[]; width: number; kind: 'road' | 'avenue' | 'walk'; name?: string }
export interface MapPlace { name: string; x: number; z: number; kind: 'landmark' | 'square' | 'bridge' }

export interface MapSource {
  /** the outline of where one can go; also the extent of the map */
  boundary: Point[];
  isWater(x: number, z: number): boolean;
  /** land that the water rule does not know of: points of the island, islets */
  land: Point[][];
  greens: { name: string; x0: number; x1: number; z0: number; z1: number }[];
  buildings: { x: number; z: number; w: number; d: number; h: number; shape?: number }[];
  trees: Point[];
  ponds: { x: number; z: number; r: number }[];
  roads: MapRoad[];
  bridges: { name: string; a: Point; b: Point; width: number }[];
  piers: { x: number; z: number; w: number; d: number }[];
  rail: Point[] | null;
  places: MapPlace[];
  /** names written across a whole part of town */
  areas: { name: string; x: number; z: number; big?: boolean }[];
}

export function mapSource(city: City): MapSource {
  return (city as City & { map: MapSource }).map;
}

export const COURSE_LINES = () => COURSES.map((c) => ({ name: c.name, points: [c.start, ...c.points].map(([x, , z]) => [x, z] as Point) }));
