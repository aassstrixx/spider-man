// What the Blender model of the hero (hero_body.py) has to agree with: the game's
// joints and hands, and the neck he shares with the head. Writes hero_rig.json.
//
//   npx vite-node tools/blender/hero_rig.ts
import { writeFileSync } from 'node:fs';
import { BONES, FINGER_JOINTS, HAND_FRAME, HAND_NARROW, HAND_SCALE } from '../../src/character/rig';
import { HEAD_DEEP, HEAD_SIZE, HEAD_WIDE, NECK, RADII, seat } from '../hero';

const k = HEAD_SIZE, kx = k * HEAD_WIDE, kz = k * HEAD_DEEP;
writeFileSync('tools/blender/hero_rig.json', JSON.stringify({
  joints: Object.fromEntries(BONES.map((b) => [b.name, b.pos])),
  hand: { wrist: HAND_FRAME.wrist, d: HAND_FRAME.d, across: HAND_FRAME.across, out: HAND_FRAME.out, scale: HAND_SCALE, narrow: HAND_NARROW },
  fingers: FINGER_JOINTS,
  radii: RADII,
  neck: {
    from: seat(NECK.from),
    along: NECK.along,
    stations: NECK.stations.map((s) => [s[0] * k, s[1] * kx, s[2] * kz, s[3] * kz, s[4] * kx, s[5] * kz, s[6]]),
    cords: NECK.cords.map((c) => ({ a: seat(c.a), b: seat(c.b), ra: c.ra * kx, rb: c.rb * kx })),
  },
}));
