// Flies long chains of swings down many streets and through turns, and counts what
// went wrong: touches of the ground, contacts with walls, and the clearance left.
// It only presses keys and turns the camera, so it measures any build fairly.
// Usage: node tests/flight.mjs [url] [report.json]   (a dev or preview server must be running)
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const report = process.argv[3];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');
// the crowds, traffic and screen furniture take half of every step and have no
// say in the flight: stilled, so that a run takes minutes rather than half an hour
await page.evaluate(() => { const g = window.__game; g.life.update = () => {}; g.ui.update = () => {}; });

/**
 * The avenues and the wider cross streets of the real midtown (game metres: the
 * avenues run along z, the streets along x; the square lies at the origin).
 */
const list = [
  ...[-276.2, -1.8, 272.2, 583.6, 738.7].map((at) => ({ axis: 'z', at, a: -820, b: 820 })),
  ...[889.6, 249.5, -392.7, -154, 412.8].map((at) => ({ axis: 'x', at, a: -900, b: 850 })),
];
const streets = { list, maxX: 1150, maxZ: 1000 };
console.log(await page.evaluate(() => `colliders at start ${window.__game.world.colliderCount}`));

/** one flight; runs inside the page */
function fly({ street, seconds, start, style, pattern, seed, maxX, maxZ, crossing }) {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  let s = seed;
  const rand = () => (s = (s * 48271) % 2147483647) / 2147483647;
  g.begin(false);
  g.step(1 / 60);
  const { axis, at, a, b } = street;
  const forwardSign = rand() < 0.5 ? 1 : -1;
  const from = forwardSign > 0 ? a + 12 : b - 12;
  const place = (u, h) => (axis === 'x' ? new V(u, h, at) : new V(at, h, u));
  let yaw = axis === 'x' ? (forwardSign > 0 ? Math.PI / 2 : -Math.PI / 2) : forwardSign > 0 ? 0 : Math.PI;
  const down = new V(0, -1, 0);
  const floorUnder = (pos, lift) => {
    const h = g.physics.raycast(pos.clone().add(new V(0, lift, 0)), down, 500);
    return h ? h.distance - lift : pos.y + 100;
  };
  p.teleport(place(from, start === 'low' ? 0.4 : 48), yaw);
  p.mode = start === 'low' ? 'ground' : 'air';
  if (start === 'high') p.vel.set(Math.sin(yaw) * 16, 0, Math.cos(yaw) * 16);
  g.camera.snap(p);
  const press = (code, on) => g.input.simulate(code, on);
  if (start === 'low') { press('Space', true); g.step(1 / 60); press('Space', false); }
  press('KeyW', true);

  const r = { lines: [], dv: [], speed: [], frames: 0, airFrames: 0, ground: 0, walls: 0, hardWalls: 0, minClear: 1e9, clear: [], distance: 0, swings: 0, stuck: 0, inside: 0, splash: 0, events: [] };
  const history = [];
  let holdFor = 0, gapFor = 0, holding = false, wallQuiet = 1, groundQuiet = 1, still = 0, prevMode = p.mode, turnAt = 4 + rand() * 3, turned = 0, drift = 0, key = null, keyFor = 0;
  const prevPos = p.pos.clone(), prevVel = p.vel.clone();
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) {
    const t = i * dt;
    // the hand on the line
    if (pattern === 'hold') { if (!holding) { holding = true; press('Mouse0', true); } }
    else if (holding) {
      if ((holdFor -= dt) <= 0) { holding = false; press('Mouse0', false); gapFor = 0.08 + rand() * 0.3; }
    } else if ((gapFor -= dt) <= 0) { holding = true; press('Mouse0', true); holdFor = 0.7 + rand() * 1.0; }

    if (style === 'turns' && t > turnAt) {
      // turn a corner: wait for a cross street, then swing the view into it
      const u = axis === 'x' ? p.pos.x : p.pos.z;
      const near = turned === 0 ? crossing.find((c) => c.axis !== axis && Math.abs(c.at - u) < 14) : null;
      if (near || t > turnAt + 4) { yaw += (rand() < 0.5 ? 1 : -1) * Math.PI / 2; turned++; turnAt = t + 5 + rand() * 3; }
    }
    if (style === 'random') {
      drift += (rand() - 0.5) * 0.12 - drift * 0.02;
      yaw += drift * dt * 6;
      if ((keyFor -= dt) <= 0) {
        if (key) press(key, false);
        key = [null, 'KeyA', 'KeyD', null][Math.floor(rand() * 4)];
        if (key) press(key, true);
        keyFor = 0.3 + rand() * 1.0;
      }
    }
    // head back into the city rather than out of it
    const ahead = new V(p.pos.x + Math.sin(yaw) * 70, 0, p.pos.z + Math.cos(yaw) * 70);
    if (Math.abs(ahead.x) > maxX - 5 || Math.abs(ahead.z) > maxZ - 5) {
      const home = Math.atan2(-p.pos.x, -p.pos.z);
      let d = home - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      yaw += Math.sign(d) * Math.min(Math.abs(d), 1.6 * dt);
    }
    g.camera.yaw = yaw;
    g.camera.pitch = 0.12;
    prevVel.copy(p.vel);
    g.step(dt);
    if (i % 15 === 0) { history.push(`${p.mode[0]}${p.mode === 'swing' ? `(L${p.anchor.length.toFixed(0)}/${p.anchor.target.toFixed(0)},py${p.anchor.pivot?.y.toFixed(0)})` : ''}:${p.pos.y.toFixed(0)},${p.vel.y.toFixed(0)},${holding ? 'h' : '-'}`); if (history.length > 8) history.shift(); }
    r.frames++;

    const airborne = p.mode === 'air' || p.mode === 'swing' || p.mode === 'glide';
    const clear = floorUnder(p.pos, 0.6);
    const overRiver = !g.world.dry(p.pos.x, p.pos.z);
    if (airborne) {
      r.airFrames++;
      // the take-off from the street is not counted against the clearance
      if (t > 2 && !overRiver) { r.minClear = Math.min(r.minClear, clear); if (i % 3 === 0) r.clear.push(clear); }
    }
    // a touch of the street (or a roof) after take-off
    groundQuiet += dt;
    if (t > 1.2 && (p.mode === 'ground' || (airborne && clear < 0.35))) {
      if (groundQuiet > 0.5) {
        r.ground++;
        r.events.push(`t=${t.toFixed(1)} mode=${p.mode} was=${prevMode} y=${p.pos.y.toFixed(1)} vy=${prevVel.y.toFixed(1)} hs=${Math.hypot(prevVel.x, prevVel.z).toFixed(1)} held=${holding} x=${p.pos.x.toFixed(0)} z=${p.pos.z.toFixed(0)} hist=${history.join(' ')}`);
      }
      groundQuiet = 0;
      // get back into the air to carry on
      if (p.mode === 'ground' && holding) { press('Space', true); g.step(dt); press('Space', false); }
    }
    // a wall within reach of the body
    wallQuiet += dt;
    let touch = null;
    for (const h of [0.35, 1.3]) {
      for (let k = 0; k < 8 && !touch; k++) {
        const dir = new V(Math.sin(k * Math.PI / 4), 0, Math.cos(k * Math.PI / 4));
        const hit = g.physics.raycast(p.pos.clone().add(new V(0, h, 0)), dir, 0.6);
        if (hit && Math.abs(hit.normal.y) < 0.35) touch = hit;
      }
      if (touch) break;
    }
    if (p.mode === 'wall' || p.mode === 'wallrun') touch = touch ?? { normal: p.wallNormal };
    if (touch) {
      if (wallQuiet > 0.35) {
        r.walls++;
        const into = -(prevVel.x * touch.normal.x + prevVel.z * touch.normal.z);
        if (into > 9) r.hardWalls++;
        r.events.push(`wall t=${t.toFixed(1)} into=${into.toFixed(1)} mode=${p.mode} was=${prevMode} y=${p.pos.y.toFixed(1)} hs=${Math.hypot(prevVel.x, prevVel.z).toFixed(1)} v=(${prevVel.x.toFixed(0)},${prevVel.y.toFixed(0)},${prevVel.z.toFixed(0)}) n=(${touch.normal.x.toFixed(1)},${touch.normal.z.toFixed(1)}) dist=${touch.distance?.toFixed(2)} x=${p.pos.x.toFixed(0)} z=${p.pos.z.toFixed(0)} steer=${key} yaw=${yaw.toFixed(2)} held=${holding} hist=${history.slice(-5).join(' ')}`);
      }
      wallQuiet = 0;
    }
    if (g.physics.inside(p.chest)) r.inside++;
    still = airborne && p.pos.distanceTo(prevPos) < 0.05 ? still + 1 : 0;
    if (still === 20) r.stuck++;
    if (p.mode === 'swing' && prevMode !== 'swing') {
      r.swings++;
      // the line as thrown, and what it was thrown into
      const c = p.chest, dir = new V(p.vel.x, 0, p.vel.z).normalize(), right = new V(-dir.z, 0, dir.x);
      const side = (k) => g.physics.raycast(c, right.clone().multiplyScalar(k), 45)?.distance ?? 45;
      r.lines.push({ d: c.distanceTo(p.anchor.point), h: clear, v: p.speed, w: side(1) + side(-1) });
    }
    if (airborne && i > 0) {
      r.dv.push(p.vel.distanceTo(prevVel));
      r.speed.push(p.speed);
    }
    if (p.pos.distanceTo(prevPos) < 8) r.distance += p.pos.distanceTo(prevPos);
    else r.splash++;
    prevPos.copy(p.pos);
    prevMode = p.mode;
  }
  for (const code of ['KeyW', 'KeyA', 'KeyD', 'Mouse0']) press(code, false);
  g.step(dt);
  return r;
}

const picks = [];
const xs = streets.list.filter((s) => s.axis === 'x'), zs = streets.list.filter((s) => s.axis === 'z');
// FLIGHTS=n flies fewer streets, for a quicker look
for (let i = 0; i < 6; i++) {
  if (zs.length) picks.push(zs[Math.floor(((i + 0.5) / 6) * zs.length)]);
  if (xs.length) picks.push(xs[Math.floor(((i + 0.5) / 6) * xs.length)]);
}
picks.length = Math.min(picks.length, Number(process.env.FLIGHTS) || picks.length);
console.log(`flying ${picks.length} streets`);

const groups = {};
const all = [];
let seed = 11;
for (const style of (process.env.FLIGHT_STYLES?.split(',') ?? ['straight', 'turns', 'random'])) {
  const total = { lines: [], dv: [], speed: [], flights: 0, seconds: 0, ground: 0, walls: 0, hardWalls: 0, stuck: 0, inside: 0, swings: 0, distance: 0, airFrames: 0, frames: 0, minClear: 1e9, clear: [] };
  for (let i = 0; i < picks.length; i++) {
    seed += 7919;
    const r = await page.evaluate(fly, {
      street: picks[i], seconds: 20, start: i % 2 ? 'low' : 'high', style, pattern: (i >> 1) % 3 === 2 ? 'hold' : 'tap',
      seed, maxX: streets.maxX, maxZ: streets.maxZ, crossing: streets.list,
    });
    total.flights++;
    total.seconds += 20;
    for (const k of ['ground', 'walls', 'hardWalls', 'stuck', 'inside', 'swings', 'distance', 'airFrames', 'frames']) total[k] += r[k];
    total.minClear = Math.min(total.minClear, r.minClear);
    if (process.env.FLIGHT_LOG) for (const e of r.events) console.log(style, i, e);
    total.clear.push(...r.clear);
    total.lines.push(...r.lines);
    total.dv.push(...r.dv);
    total.speed.push(...r.speed);
  }
  total.clear.sort((a, b) => a - b);
  const at = (q) => +(total.clear[Math.floor(q * (total.clear.length - 1))] ?? 0).toFixed(1);
  total.dv.sort((a, b) => a - b);
  const share = (list, q) => +(list[Math.floor(q * (list.length - 1))] ?? 0).toFixed(1);
  const lengths = total.lines.map((l) => l.d).sort((a, b) => a - b);
  const mean = (list) => +(list.reduce((a, b) => a + b, 0) / (list.length || 1)).toFixed(1);
  const of = (test) => mean(total.lines.filter(test).map((l) => l.d));
  all.push(...total.lines);
  groups[style] = {
    speedMean: mean(total.speed), dvPer99: share(total.dv, 0.99), dvMax: share(total.dv, 1), joltsOver6: total.dv.filter((d) => d > 6).length,
    line10: share(lengths, 0.1), line50: share(lengths, 0.5), line90: share(lengths, 0.9), lineMin: share(lengths, 0), lineMax: share(lengths, 1),
    lineLow: of((l) => l.h < 16), lineHigh: of((l) => l.h > 32), lineNarrow: of((l) => l.w < 30), lineWide: of((l) => l.w > 45), lineSlow: of((l) => l.v < 26), lineFast: of((l) => l.v > 36),
    flights: total.flights, seconds: total.seconds, swings: total.swings, km: +(total.distance / 1000).toFixed(1),
    groundTouches: total.ground, wallContacts: total.walls, hardWallHits: total.hardWalls, stuck: total.stuck, framesInsideGeometry: total.inside,
    airbornePercent: +((100 * total.airFrames) / total.frames).toFixed(1),
    clearanceMin: +total.minClear.toFixed(1), clearance1pc: at(0.01), clearance10pc: at(0.1), clearanceMedian: at(0.5),
  };
  console.log(style, JSON.stringify(groups[style]));
}
const spread = all.map((l) => l.d).sort((a, b) => a - b);
if (spread.length) console.log('lines', spread.length, 'thrown, 10/50/90%:', [0.1, 0.5, 0.9].map((q) => +spread[Math.floor(q * (spread.length - 1))].toFixed(1)).join(' / '), 'm');
if (report) writeFileSync(report, JSON.stringify(groups, null, 2));
if (errors.length) console.log('page errors:', errors.slice(0, 5));
await browser.close();
