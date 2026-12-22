// Shared humanoid rig definition (used by the model generator and the runtime).
// Bind pose: character faces +Z, up +Y, the character's left is +X. All bones
// have identity rest rotation, so rotations are expressed in character axes.

export type Vec3 = [number, number, number];

export interface BoneDef {
  name: string;
  parent: string | null;
  pos: Vec3; // world position in bind pose
}

const half: BoneDef[] = [
  { name: 'shoulderL', parent: 'chest', pos: [0.055, 1.42, -0.005] },
  { name: 'upperArmL', parent: 'shoulderL', pos: [0.185, 1.415, -0.01] },
  { name: 'foreArmL', parent: 'upperArmL', pos: [0.315, 1.165, -0.02] },
  { name: 'handL', parent: 'foreArmL', pos: [0.425, 0.935, 0.01] },
  { name: 'thighL', parent: 'hips', pos: [0.095, 0.93, 0.0] },
  { name: 'shinL', parent: 'thighL', pos: [0.11, 0.52, 0.01] },
  { name: 'footL', parent: 'shinL', pos: [0.12, 0.095, -0.02] },
  { name: 'toeL', parent: 'footL', pos: [0.125, 0.035, 0.11] },
];

const mirror = (b: BoneDef): BoneDef => ({
  name: b.name.replace(/L$/, 'R'),
  parent: b.parent ? b.parent.replace(/L$/, 'R') : null,
  pos: [-b.pos[0], b.pos[1], b.pos[2]],
});

export const BONES: BoneDef[] = [
  { name: 'hips', parent: null, pos: [0, 0.98, 0] },
  { name: 'spine', parent: 'hips', pos: [0, 1.09, -0.005] },
  { name: 'chest', parent: 'spine', pos: [0, 1.25, -0.01] },
  { name: 'neck', parent: 'chest', pos: [0, 1.48, -0.005] },
  { name: 'head', parent: 'neck', pos: [0, 1.565, 0.005] },
  ...half,
  ...half.map(mirror),
];

export const BONE_INDEX: Record<string, number> = Object.fromEntries(BONES.map((b, i) => [b.name, i]));
export const bonePos = (name: string): Vec3 => BONES[BONE_INDEX[name]].pos;
export const HAND_END_L: Vec3 = [0.49, 0.82, 0.025];
