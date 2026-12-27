// Turns a clip of Quaternius' Universal Animation Library (CC0, see ASSETS.md)
// into the terms our own pose solver takes: body turns, and limb directions seen
// from the chest and hips. The solver then keeps every joint within its range.
//   node tools/mocap/retarget.mjs <library.glb> <clip> <from s> <to s> <NAME> > tools/mocap/<name>.ts
import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';

const [path, clipName, from, to, name] = process.argv.slice(2);
const buf = readFileSync(path);
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const bin = buf.subarray(20 + jsonLen + 8);
const read = (i) => {
  const a = gltf.accessors[i], view = gltf.bufferViews[a.bufferView];
  const n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
  if (a.componentType !== 5126) throw new Error('floats expected');
  const at = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = view.byteStride ?? n * 4;
  return Array.from({ length: a.count }, (_, k) => Array.from({ length: n }, (_, c) => bin.readFloatLE(at + k * stride + c * 4)));
};

const nodes = gltf.nodes;
const parent = new Array(nodes.length).fill(-1);
nodes.forEach((n, i) => (n.children ?? []).forEach((c) => { parent[c] = i; }));
const index = new Map(nodes.map((n, i) => [n.name, i]));

/** the second library names its bones differently */
function second(bone) {
  const names = { 'DEF-hips': 'pelvis', 'DEF-spine.001': 'spine_01', 'DEF-spine.003': 'spine_03', 'DEF-neck': 'neck_01', 'DEF-head': 'Head', root: 'root' };
  if (names[bone]) return names[bone];
  const [, part, side] = bone.match(/^DEF-(\w+)\.([LR])$/);
  return `${{ upper_arm: 'upperarm', forearm: 'lowerarm', hand: 'hand', thigh: 'thigh', shin: 'calf', foot: 'foot', toe: 'ball' }[part]}_${side.toLowerCase()}`;
}

function channels(animation) {
  const an = gltf.animations.find((a) => a.name === animation);
  if (!an) throw new Error(`no clip ${animation}`);
  const out = new Map();
  for (const ch of an.channels) {
    const s = an.samplers[ch.sampler];
    out.set(`${ch.target.node}.${ch.target.path}`, { times: read(s.input).map((v) => v[0]), values: read(s.output) });
  }
  return out;
}

function sample(track, t, quat) {
  const { times, values } = track;
  let i = 0;
  while (i < times.length - 2 && times[i + 1] <= t) i++;
  const u = Math.max(0, Math.min(1, (t - times[i]) / (times[i + 1] - times[i] || 1)));
  const a = values[i], b = values[Math.min(i + 1, values.length - 1)];
  return quat ? new Quaternion(...a).slerp(new Quaternion(...b), u) : new Vector3(...a).lerp(new Vector3(...b), u);
}

/** every node's place and turn in the world at time `t` */
function pose(tracks, t) {
  const out = new Array(nodes.length);
  const at = (i) => {
    if (out[i]) return out[i];
    const n = nodes[i];
    const r = tracks.get(`${i}.rotation`), p = tracks.get(`${i}.translation`);
    const q = r ? sample(r, t, true) : new Quaternion(...(n.rotation ?? [0, 0, 0, 1]));
    const v = p ? sample(p, t, false) : new Vector3(...(n.translation ?? [0, 0, 0]));
    if (parent[i] < 0) return (out[i] = { q, p: v });
    const up = at(parent[i]);
    return (out[i] = { q: up.q.clone().multiply(q), p: v.applyQuaternion(up.q).add(up.p) });
  };
  nodes.forEach((_, i) => at(i));
  return (bone) => {
    const i = index.get(index.has('DEF-hips') ? bone : second(bone));
    if (i === undefined) throw new Error(`no bone ${bone}`);
    return out[i];
  };
}

const rest = pose(channels('A_TPose'), 0);
const tracks = channels(clipName);
const round = (v) => v.map((x) => Math.round(x * 1e4) / 1e4);
const FPS = 30, length = +to - +from, count = Math.round(length * FPS) + 1;
const frames = [];
for (let f = 0; f < count; f++) {
  const now = pose(tracks, +from + (length * f) / (count - 1));
  // how each part has turned from the rest pose
  const turn = (b) => now(b).q.clone().multiply(rest(b).q.clone().invert());
  const hips = turn('DEF-hips'), low = turn('DEF-spine.001'), chest = turn('DEF-spine.003'), neck = turn('DEF-neck'), head = turn('DEF-head');
  const local = (up, q) => round(up.clone().invert().multiply(q).toArray());
  const way = (a, b, frame) => now(b).p.clone().sub(now(a).p).normalize().applyQuaternion(frame.clone().invert());
  const frameOut = {
    hips: round(hips.toArray()), spine: local(hips, low), chest: local(low, chest), neck: local(chest, neck), head: local(neck, head),
    // the hips' travel within the body (any travel of the figure itself is left out:
    // the game moves him), as a share of their height at rest
    root: round(now('DEF-hips').p.clone().sub(now('root').p).sub(rest('DEF-hips').p.clone().sub(rest('root').p)).divideScalar(rest('DEF-hips').p.y).toArray()),
  };
  for (const [S, s] of [['L', 1], ['R', -1]]) {
    // (our solver takes x as "away from the middle" on either side)
    const out = (v) => round([v.x * s, v.y, v.z]);
    frameOut[`a${S}`] = out(way(`DEF-upper_arm.${S}`, `DEF-forearm.${S}`, chest));
    frameOut[`f${S}`] = out(way(`DEF-forearm.${S}`, `DEF-hand.${S}`, chest));
    frameOut[`t${S}`] = out(way(`DEF-thigh.${S}`, `DEF-shin.${S}`, hips));
    frameOut[`s${S}`] = out(way(`DEF-shin.${S}`, `DEF-foot.${S}`, hips));
    // how much further the foot points than it does standing
    const bend = (at) => at(`DEF-foot.${S}`).p.clone().sub(at(`DEF-shin.${S}`).p).angleTo(at(`DEF-toe.${S}`).p.clone().sub(at(`DEF-foot.${S}`).p));
    frameOut[`p${S}`] = Math.round((bend(rest) - bend(now)) * 1e3) / 1e3;
  }
  frames.push(frameOut);
}
console.log(`// Made by tools/mocap/retarget.mjs from "${clipName}" (${from}-${to} s) of Quaternius'
// Universal Animation Library, CC0. See ASSETS.md.
export const ${name} = [
${frames.map((f) => `  ${JSON.stringify(f)},`).join('\n')}
];`);
