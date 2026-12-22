// Missions are plain data: add an entry to definitions.ts, no engine changes needed.
import type { Vector3 } from 'three';
import type { EnemyType } from '../combat/Enemy';

export interface Line { who: string; text: string }

export type Step =
  /** camera shots with subtitles; `unmasked` shows the hero's face */
  | { type: 'cine'; shots: { from: Vector3; to: Vector3; look: Vector3; dur: number; fov?: number }[]; lines: Line[]; unmasked?: boolean }
  | { type: 'goto'; text: string; points: Vector3[]; radius: number; say?: Line }
  | { type: 'chase'; text: string; path: Vector3[]; speed: number; say?: Line }
  | { type: 'fight'; text: string; at: Vector3; waves: EnemyType[][]; say?: Line }
  | { type: 'rescue'; text: string; at: Vector3; safe: Vector3; say?: Line }
  | { type: 'collect'; text: string; points: Vector3[] }
  | { type: 'race'; text: string; points: Vector3[]; time: number };

export interface MissionDef {
  id: string;
  title: string;
  kind: 'story' | 'side';
  /** where the side mission is offered */
  start?: Vector3;
  steps: Step[];
}
