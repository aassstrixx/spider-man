// Checks every frame of every clip in the baked character models against human
// joint limits: knees only fold backwards, hips and ankles stay within range,
// elbows do not fold through themselves. Blends between clips are sampled too.
// Usage: node tests/joints.mjs [model.glb ...]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Quaternion, Vector3 } from 'three';

const deg = 180 / Math.PI;
const LIMITS = {
  kneeMin: -6, kneeMax: 156, kneeSide: 14, // flexion, and how far off the hinge plane
  hipBack: -58, hipFront: 142, hipOut: 72, hipIn: -34, hipTwist: 68,
  ankleUp: -48, ankleDown: 74, ankleYaw: 55,
  elbowMax: 156,
};

function load(path) {
  const buf = readFileSync(path);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = buf.subarray(20 + jsonLen + 8);
  const read = (i) => {
    const a = gltf.accessors[i], view = gltf.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type];
    const at = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = view.byteStride ?? n * 4;
    const out = [];
    const data = new DataView(bin.buffer, 0);
    for (let k = 0; k < a.count; k++) out.push(Array.from({ length: n }, (_, c) => data.getFloat32(at + k * stride + c * 4, true)));
    return out;
  };
  const rest = {};
  gltf.nodes.forEach((n) => { if (n.name) rest[n.name] = new Vector3(...(n.translation ?? [0, 0, 0])); });
  const clips = (gltf.animations ?? []).map((an) => {
    const tracks = {};
    let duration = 0;
    for (const ch of an.channels) {
      if (ch.target.path !== 'rotation') continue;
      const s = an.samplers[ch.sampler];
      const times = read(s.input).map((v) => v[0]);
      tracks[gltf.nodes[ch.target.node].name] = { times, values: read(s.output).map((v) => new Quaternion(...v)) };
      duration = Math.max(duration, times[times.length - 1]);
    }
    return { name: an.name, tracks, duration };
  });
  return { rest, clips };
}

function sample(track, t) {
  const { times, values } = track;
  let i = 0;
  while (i < times.length - 1 && times[i + 1] <= t) i++;
  if (i >= times.length - 1) return values[values.length - 1].clone();
  const u = (t - times[i]) / (times[i + 1] - times[i] || 1);
  return values[i].clone().slerp(values[i + 1], Math.max(0, Math.min(1, u)));
}

const BONES = ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR'];
const poseAt = (clip, t) => Object.fromEntries(BONES.map((b) => [b, clip.tracks[b] ? sample(clip.tracks[b], t) : new Quaternion()]));
const Z = new Vector3(0, 0, 1);
const across = (v, axis) => v.clone().addScaledVector(axis, -v.dot(axis)).normalize();

/** every limit broken by a pose, as [joint, value] */
function check(rest, q) {
  const bad = [];
  const fail = (name, value) => bad.push([name, Math.round(value)]);
  for (const S of ['L', 'R']) {
    const s = S === 'L' ? 1 : -1;
    const tu = rest[`shin${S}`].clone().normalize(), tl = rest[`foot${S}`].clone().normalize();
    const front = across(Z, tu);
    // knee: the shin seen from the thigh
    const d = tl.clone().applyQuaternion(q[`shin${S}`]);
    const flex = Math.atan2(-d.dot(front), d.dot(tu)) * deg;
    const side = Math.asin(Math.min(1, Math.abs(d.dot(new Vector3().crossVectors(tu, front))))) * deg;
    if (flex < LIMITS.kneeMin || flex > LIMITS.kneeMax) fail('knee', flex);
    if (side > LIMITS.kneeSide) fail('knee sideways', side);
    // hip: the thigh seen from the pelvis
    const t = tu.clone().applyQuaternion(q[`thigh${S}`]);
    const out = Math.asin(Math.max(-1, Math.min(1, t.x * s))) * deg;
    let sag = Math.atan2(t.z, -t.y);
    if (sag < -2.4) sag += Math.PI * 2;
    if (Math.abs(out) < 80 && (sag * deg < LIMITS.hipBack || sag * deg > LIMITS.hipFront)) fail('hip swing', sag * deg);
    if (out > LIMITS.hipOut || out < LIMITS.hipIn) fail('hip spread', out);
    const want = across(new Vector3(0, Math.sin(sag), Math.cos(sag)), t);
    const have = across(front.clone().applyQuaternion(q[`thigh${S}`]), t);
    const twist = have.angleTo(want) * deg;
    if (twist > LIMITS.hipTwist) fail('hip twist', twist);
    // ankle: the toes seen from the shin
    const toe = Z.clone().applyQuaternion(q[`foot${S}`]);
    const pitch = Math.atan2(-toe.y, toe.z) * deg;
    const yaw = Math.asin(Math.max(-1, Math.min(1, toe.x))) * deg;
    if (pitch < LIMITS.ankleUp || pitch > LIMITS.ankleDown) fail('ankle', pitch);
    if (Math.abs(yaw) > LIMITS.ankleYaw) fail('ankle turn', yaw);
    // elbow
    const au = rest[`foreArm${S}`].clone().normalize(), al = rest[`hand${S}`].clone().normalize();
    const elbow = al.applyQuaternion(q[`foreArm${S}`]).angleTo(au) * deg;
    if (elbow > LIMITS.elbowMax) fail('elbow', elbow);
  }
  return bad;
}

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['hero', 'echo', 'grunt', 'brute'].map((n) => here(`../src/assets/models/${n}.glb`));
let total = 0;
for (const file of files) {
  const { rest, clips } = load(file);
  const worst = new Map();
  let frames = 0, blends = 0, broken = 0;
  const note = (where, list, what = '') => {
    if (list.length) broken++;
    for (const [joint, value] of list) {
      const key = `${where}: ${joint}`;
      const w = worst.get(key) ?? { n: 0, value, what };
      w.n++;
      if (Math.abs(value) > Math.abs(w.value)) { w.value = value; w.what = what; }
      worst.set(key, w);
    }
  };
  const stills = [];
  for (const clip of clips) {
    const n = Math.ceil(clip.duration * 60) + 1;
    for (let i = 0; i < n; i++) {
      const q = poseAt(clip, (i / Math.max(1, n - 1)) * clip.duration);
      frames++;
      note(clip.name, check(rest, q), `at ${(i / Math.max(1, n - 1)).toFixed(2)}`);
      if (i % Math.max(1, Math.floor(n / 5)) === 0) stills.push({ name: clip.name, q, t: (i / Math.max(1, n - 1)).toFixed(2) });
    }
  }
  // cross-fades: half-way and quarter mixes of poses from different clips
  for (let a = 0; a < stills.length; a++) {
    for (let b = a + 1; b < stills.length; b += 3) {
      if (stills[a].name === stills[b].name) continue;
      for (const u of [0.25, 0.5, 0.75]) {
        const q = Object.fromEntries(BONES.map((n) => [n, stills[a].q[n].clone().slerp(stills[b].q[n], u)]));
        blends++;
        note('blend', check(rest, q), `${stills[a].name}@${stills[a].t} → ${stills[b].name}@${stills[b].t} at ${u}`);
      }
    }
  }
  total += broken;
  console.log(`${file.split('/').pop()}: ${clips.length} clips, ${frames} frames and ${blends} blended poses checked, ${broken} break a limit`);
  for (const [key, w] of [...worst].sort((a, b) => b[1].n - a[1].n).slice(0, 25)) console.log(`   ${key} ×${w.n} (worst ${w.value}°, ${w.what})`);
}
console.log(total ? 'JOINT LIMITS BROKEN' : 'all joints within limits');
process.exit(total ? 1 : 0);
