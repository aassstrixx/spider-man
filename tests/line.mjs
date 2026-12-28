// The hook button held down. How long each line carries him and why it lets go,
// whether he bobs in and out along it like a weight on a spring, how long the
// lines are, and, in long flights steered at random, whether anything ever
// sticks him to a building.
// Usage: node tests/line.mjs [url] [out.json]   (a dev or preview server must be running)
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
page.setDefaultTimeout(0);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');

const r = await page.evaluate(({ flights, wild }) => {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  g.life.update = () => {};
  g.ui.update = () => {};
  g.step(1 / 60);
  const down = new V(0, -1, 0);
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let rs = 99;
  Math.random = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
  const clear = (at, dir, len) => !g.physics.raycast(at, dir, len);

  /** places with a long way ahead: on a street or roof, or in the air at some height */
  const starts = [];
  const heights = [0, 8, 16, 30, 55];
  for (let tries = 0; tries < 20000 && starts.length < flights; tries++) {
    const x = (rand() - 0.5) * 1100, z = (rand() - 0.5) * 1100;
    const h = heights[starts.length % heights.length];
    const at = new V(x, h || 0, z);
    // (the city is made solid round a place before anything is asked of it)
    g.world.solidify?.(at, undefined, undefined, undefined, true);
    g.physics.step();
    if (!h) {
      const floor = g.physics.raycast(new V(x, 3, z), down, 6);
      if (!floor) continue;
      at.y = floor.point.y + 0.05;
    }
    const yaw = Math.floor(rand() * 4) * Math.PI / 2, dir = new V(Math.sin(yaw), 0, Math.cos(yaw));
    const eye = at.clone().setY(at.y + 1.5);
    if (g.physics.inside(eye)) continue;
    const side = new V(dir.z, 0, -dir.x);
    if (!clear(eye, dir, 110) || !clear(eye.clone().addScaledVector(side, 3), dir, 80) || !clear(eye.clone().addScaledVector(side, -3), dir, 80)) continue;
    starts.push({ at, yaw, h });
  }

  const lines = [];
  let line = null, why = null, seconds = 0;
  const stuck = { wall: 0, wallrun: 0, ceiling: 0, zip: 0 };
  const wrap = (name, note) => {
    const real = p[name].bind(p);
    p[name] = (...a) => { note(...a); return real(...a); };
  };
  const reason = (text) => { if (p.mode === 'swing' && line) why = text; };
  wrap('release', (flip, auto) => {
    if (p.mode !== 'swing') return;
    if (!g.input.held('tether')) return reason('button released');
    if (!auto) return reason('let go by code');
    const rope = p.anchor.pivot.clone().sub(p.chest);
    reason(rope.y < -3 ? 'above the anchor' : p.vel.y > 1.5 ? 'spent: still rising' : 'spent: topped out');
  });
  wrap('bounce', () => reason('kicked off a wall'));
  wrap('enterWall', (n, mode) => { reason('ran onto a wall'); stuck[mode]++; });

  const keys = ['KeyW', 'KeyA', 'KeyD', 'ShiftLeft', 'Mouse0', 'Space'];
  const begin = (s) => {
    g.begin(false);
    for (const k of keys) g.input.simulate(k, false);
    g.step(1 / 60);
    p.teleport(s.at, s.yaw);
    g.world.solidify?.(s.at, undefined, undefined, undefined, true);
    if (s.h) { p.mode = 'air'; p.vel.set(Math.sin(s.yaw) * 14, 0, Math.cos(s.yaw) * 14); }
    g.camera.snap(p);
    g.physics.step();
    g.input.simulate('KeyW', true);
    if (!s.h) { g.input.simulate('Space', true); g.step(1 / 60); g.input.simulate('Space', false); }
    g.input.simulate('Mouse0', true);
    line = null;
  };
  let contact = 0, longest = 0, mode = 'air', flying = 0;
  const step = (record) => {
    why = null;
    g.step(1 / 60);
    seconds += 1 / 60;
    // ---- anything that holds him to a building
    if (p.mode === 'zip' && mode !== 'zip') stuck.zip++;
    if ((p.mode === 'wall' || p.mode === 'wallrun' || p.mode === 'ceiling') && mode !== p.mode) { /* counted on entry */ }
    mode = p.mode;
    if (p.mode === 'swing' || p.mode === 'air') {
      flying++;
      // pressed against a face: something solid a hand's breadth away to the side
      let touching = false;
      const at = p.pos.clone().setY(p.pos.y + 0.9);
      for (let k = 0; k < 8 && !touching; k++) {
        const d = new V(Math.sin((k * Math.PI) / 4), 0, Math.cos((k * Math.PI) / 4));
        touching = !!g.physics.raycast(at, d, 0.62);
      }
      contact = touching ? contact + 1 : 0;
      longest = Math.max(longest, contact);
    } else contact = 0;
    if (line && (p.mode !== 'swing' || p.anchor !== line.anchor)) {
      line.end = why ?? (!g.input.held('tether') ? 'button released' : p.mode === 'ground' ? 'touched down' : p.mode === 'swing' ? 'swapped' : p.mode === 'air' ? 'other' : p.mode);
      line.wild = record === 'wild';
      lines.push(line);
      line = null;
    }
    if (p.mode !== 'swing' || !p.anchor) return;
    const a = p.anchor, chest = p.chest;
    const seen = chest.distanceTo(a.point), held = chest.distanceTo(a.pivot);
    if (!line) line = { anchor: a, t: 0, seen0: seen, held0: held, len0: a.length, minLen: a.length, seen: [], held: [] };
    line.t += 1 / 60;
    line.minLen = Math.min(line.minLen, a.length);
    line.seen.push(seen);
    line.held.push(held);
  };

  for (const s of starts) {
    begin(s);
    for (let i = 0; i < 60 * 9; i++) {
      g.camera.yaw = s.yaw; g.camera.pitch = 0.1; g.camera.idle = 0;
      step('calm');
    }
  }
  const calm = { ...stuck };
  const calmContact = longest;

  // ---- long flights steered at random, the hook held or tapped: nothing may stick him
  for (const k in stuck) stuck[k] = 0;
  longest = 0;
  let wildSeconds = 0;
  for (let n = 0; n < wild; n++) {
    const s = starts[(n * 3 + 1) % starts.length];
    begin(s);
    let yaw = s.yaw, drift = 0, keyFor = 0, key = null, hold = 3, gap = 0, shiftFor = 0;
    mode = p.mode;
    for (let i = 0; i < 60 * 30; i++) {
      drift += (rand() - 0.5) * 0.14 - drift * 0.02;
      yaw += drift / 10;
      if ((keyFor -= 1 / 60) <= 0) {
        if (key) g.input.simulate(key, false);
        key = [null, 'KeyA', 'KeyD', null][Math.floor(rand() * 4)];
        if (key) g.input.simulate(key, true);
        keyFor = 0.3 + rand() * 1.2;
      }
      if ((shiftFor -= 1 / 60) <= 0) { g.input.simulate('ShiftLeft', n % 2 === 1 && rand() < 0.5); shiftFor = 0.5 + rand() * 2; }
      // (the button is let go for an instant now and then, as a hand does)
      if (gap > 0) { if ((gap -= 1 / 60) <= 0) { g.input.simulate('Mouse0', true); hold = 0.8 + rand() * 4; } }
      else if ((hold -= 1 / 60) <= 0) { g.input.simulate('Mouse0', false); gap = 0.05 + rand() * 0.25; }
      g.camera.yaw = yaw; g.camera.pitch = 0.05; g.camera.idle = 0;
      step('wild');
      wildSeconds += 1 / 60;
      // back to the air when he has come to rest or gone to the edge
      if (p.mode === 'ground' && i % 90 === 89) { g.input.simulate('Space', true); g.step(1 / 60); g.input.simulate('Space', false); }
      if (Math.abs(p.pos.x) > 620 || Math.abs(p.pos.z) > 620) yaw = Math.atan2(-p.pos.x, -p.pos.z);
    }
  }
  for (const k of keys) g.input.simulate(k, false);

  /** times the distance turns from growing to shrinking or back by enough to be seen (80 cm) */
  const turns = (d) => {
    let way = 0, far = d[0], n = 0;
    for (const x of d) {
      if (way >= 0 && x > far) far = x;
      if (way < 0 && x < far) far = x;
      if (way === 0 && Math.abs(x - d[0]) > 0.8) { way = Math.sign(x - d[0]); far = x; }
      else if (way && (far - x) * way > 0.8) { way = -way; far = x; n++; }
    }
    return n;
  };
  const all_ = lines.map((l) => ({ wild: l.wild,
    t: +l.t.toFixed(2), len: +l.len0.toFixed(1), seen: +l.seen0.toFixed(1), min: +l.minLen.toFixed(1), end: l.end, turnsSeen: turns(l.seen), turnsHeld: turns(l.held),
    stretch: +(Math.max(...l.seen) - Math.min(...l.seen)).toFixed(1),
    // how far it ran out again after drawing in (a spring's way), past the first moment of the catch
    rebound: +l.seen.slice(24).reduce((m, d) => ({ low: Math.min(m.low, d), most: Math.max(m.most, d - m.low) }), { low: l.seen[24] ?? 0, most: 0 }).most.toFixed(1),
  }));
  const rows = all_.filter((l) => !l.wild), wildRows = all_.filter((l) => l.wild);
  return { rows, wildRows, seconds, starts: starts.length, calm, calmContact, stuck, longest, wildSeconds };
}, { flights: +(process.env.FLIGHTS ?? 40), wild: +(process.env.WILD ?? 16) });

await browser.close();
const { rows } = r;
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(r));
const pct = (a, q) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))] : 0);
const share = (f) => rows.filter(f).length / Math.max(1, rows.length);
const bobs = (l) => l.turnsSeen > 1 || l.turnsHeld > 1;
const by = (list) => {
  const t = list.map((l) => l.t);
  return `${String(list.length).padStart(4)} lines, held ${pct(t, 0.1).toFixed(2)}/${pct(t, 0.5).toFixed(2)}/${pct(t, 0.9).toFixed(2)} s (10/50/90%), `
    + `${(100 * list.filter((l) => l.t < 0.6).length / Math.max(1, list.length)).toFixed(0)}% under 0.6 s, ${(100 * list.filter(bobs).length / Math.max(1, list.length)).toFixed(0)}% bob, `
    + `seen length changes ${pct(list.map((l) => l.stretch), 0.5).toFixed(1)} m`;
};
console.log(`${r.starts} starts, ${rows.length} lines; then ${r.wildSeconds.toFixed(0)} s steered at random`);
console.log('all          ', by(rows));
const we = {};
for (const l of r.wildRows.filter((l) => l.end !== 'button released')) (we[l.end] ??= []).push(l);
console.log('at random    ', by(r.wildRows.filter((l) => l.end !== 'button released')));
for (const k in we) console.log('  ends:', k.padEnd(20), by(we[k]));
for (const [name, lo, hi] of [['under 20 m', 0, 20], ['20-30 m', 20, 30], ['30-45 m', 30, 45], ['45 m and on', 45, 999]]) console.log(name.padEnd(13), by(rows.filter((l) => l.min >= lo && l.min < hi)));
const ends = {};
for (const l of rows) (ends[l.end] ??= []).push(l);
for (const k in ends) console.log('ends:', k.padEnd(20), by(ends[k]));

let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${detail}`); if (!ok) failed++; };
const times = rows.map((l) => l.t);
check('a held line carries him', pct(times, 0.5) >= 1 && share((l) => l.t < 0.6) < 0.08, `median ${pct(times, 0.5).toFixed(2)} s, ${(100 * share((l) => l.t < 0.6)).toFixed(0)}% under 0.6 s`);
check('he never bobs along it', share(bobs) < 0.02, `${rows.filter(bobs).length} of ${rows.length} lines turn about more than once`);
check('the line he sees does not run out again once drawn in', pct(rows.map((l) => l.rebound), 0.9) < 2.5,
  `9 in 10 run out by under ${pct(rows.map((l) => l.rebound), 0.9).toFixed(1)} m (drawn in over a line by ${pct(rows.map((l) => l.stretch), 0.9).toFixed(1)} m at most, 9 in 10)`);
const every = [...rows, ...r.wildRows];
// (long lines, but for the odd spot among low buildings where none fits: never under 12 m)
const stubs = every.filter((l) => l.len < 11.9 || l.min < 11.9);
const short = every.filter((l) => l.len < 29.5);
if (stubs.length) console.log('stubs:', JSON.stringify(stubs.slice(0, 5)));
check('no stub lines, short ones rare', !stubs.length && short.length < every.length * 0.05, `${short.length} of ${every.length} under 30 m; shortest catch ${Math.min(...every.map((l) => l.len)).toFixed(1)} m, shortest while swinging ${Math.min(...every.map((l) => l.min)).toFixed(1)} m`);
const all = (o) => Object.values(o).reduce((a, b) => a + b, 0);
check('nothing sticks him to a building', !all(r.calm) && !all(r.stuck), `flying straight ${JSON.stringify(r.calm)}, at random ${JSON.stringify(r.stuck)}`);
check('he is never held against a face', Math.max(r.longest, r.calmContact) < 24, `longest touch ${(Math.max(r.longest, r.calmContact) / 60).toFixed(2)} s`);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
process.exit(failed ? 1 : 0);
