// Which way the knees point, in every clip made on foot and every blend of the
// strides, measured on the posed skeleton.   npx vite-node tools/knees.ts
import { AnimationMixer, Bone, Object3D, Quaternion, Vector3 } from 'three';
import { BONES, BONE_INDEX } from '../src/character/rig';
import { buildClips } from './clips';

const bones = BONES.map((d) => { const b = new Bone(); b.name = d.name; return b; });
const root = new Object3D();
BONES.forEach((d, i) => {
  bones[i].position.set(...d.pos);
  if (d.parent) { bones[i].position.sub(new Vector3(...BONES[BONE_INDEX[d.parent]].pos)); bones[BONE_INDEX[d.parent]].add(bones[i]); }
  else root.add(bones[i]);
});
const at = (name: string) => bones[BONE_INDEX[name]].getWorldPosition(new Vector3());
const clips = Object.fromEntries(buildClips().map((c) => [c.name, c]));

/**
 * Degrees the knee points away from where its own foot points (+ out, - in),
 * looking down on the figure; and how far the knee stands to the side of the
 * upright plane through hip and ankle's heading (metres).
 */
function knee(side: 'L' | 'R') {
  const s = side === 'L' ? 1 : -1;
  const h = at(`thigh${side}`), k = at(`shin${side}`), a = at(`foot${side}`);
  const u = a.clone().sub(h).normalize();
  const out = k.clone().sub(h);
  out.addScaledVector(u, -out.dot(u));
  const flex = 180 - (h.clone().sub(k).angleTo(a.clone().sub(k)) * 180) / Math.PI;
  // the foot's heading from its own side-to-side axis, which holds when the toes point down
  const across = new Vector3(1, 0, 0).applyQuaternion(bones[BONE_INDEX[`foot${side}`]].getWorldQuaternion(new Quaternion())).setY(0).normalize();
  const ahead = new Vector3(-across.z, 0, across.x);
  const to = out.x * across.x + out.z * across.z, fore = out.x * ahead.x + out.z * ahead.z;
  return { turn: (Math.atan2(to * s, fore) * 180) / Math.PI, flex, side: to * s, lift: out.y, flat: Math.hypot(to, fore) };
}

function measure(name: string, shares: Record<string, number>, samples = 90) {
  const mixer = new AnimationMixer(root);
  const acts = Object.entries(shares).map(([n, w]) => {
    const a = mixer.clipAction(clips[n]);
    a.play(); a.setEffectiveWeight(w);
    return a;
  });
  let worst = 0, sum = 0, n = 0, spread = 0, where = 0, gap = 9;
  for (let i = 0; i < samples; i++) {
    const t = i / samples;
    for (const a of acts) a.time = t * a.getClip().duration;
    mixer.update(0);
    root.updateMatrixWorld(true);
    for (const side of ['L', 'R'] as const) {
      const q = knee(side);
      // (a knee bent less than this, or pointing almost straight down or up, has no heading to speak of)
      if (q.flex < 20 || q.flat < 0.035) continue;
      if (Math.abs(q.turn) > Math.abs(worst)) { worst = q.turn; where = t; }
      sum += Math.abs(q.turn); n++;
      spread = Math.max(spread, Math.abs(q.side));
    }
    gap = Math.min(gap, at('shinL').x - at('shinR').x);
  }
  mixer.stopAllAction();
  console.log(`${name.padEnd(22)} knee off its foot: mean ${(sum / Math.max(1, n)).toFixed(0).padStart(3)}°  worst ${worst.toFixed(0).padStart(4)}° at ${where.toFixed(2)}  sideways ${(spread * 100).toFixed(1).padStart(4)} cm  knees apart >= ${(gap * 100).toFixed(1)} cm`);
  return Math.abs(worst);
}

const only = process.argv.slice(2);
for (const n of ['idle', 'idle_look', 'walk', 'run', 'sprint', 'run_start', 'stop', 'turn_back', 'jump', 'jump_b', 'land', 'land_hard', 'stumble', 'roll', 'vault', 'guard']) {
  if (clips[n] && (!only.length || only.includes(n))) measure(n, { [n]: 1 });
}
if (!only.length) for (const [a, b] of [['walk', 'run'], ['run', 'sprint']]) for (const w of [0.25, 0.5, 0.75]) measure(`${a}+${b} ${w}`, { [a]: 1 - w, [b]: w });
