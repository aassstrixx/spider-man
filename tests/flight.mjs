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

/** streets long and open enough to fly down, found by casting rays along them */
const streets = await page.evaluate(() => {
  const g = window.__game, V = g.player.pos.constructor;
  g.step(1 / 60);
  const boxes = g.world.city.sectors.flatMap((s) => s.boxes);
  const maxX = Math.max(...boxes.map((b) => b.x + b.w / 2)), maxZ = Math.max(...boxes.map((b) => b.z + b.d / 2));
  const open = (from, to) => {
    const d = to.clone().sub(from), len = d.length();
    return !g.physics.raycast(from, d.divideScalar(len), len);
  };
  const found = [];
  for (const axis of ['x', 'z']) {
    const across = axis === 'x' ? maxZ : maxX;
    // along x each bank is flown on its own, the river lies between them
    const spans = axis === 'x' ? [[-maxX + 10, -95], [95, maxX - 10]] : [[-maxZ + 10, maxZ - 10]];
    for (const [a, b] of spans) {
      let run = [];
      const flush = () => {
        if (run.length) found.push({ axis, at: run[Math.floor(run.length / 2)], a, b });
        run = [];
      };
      for (let c = -across + 6; c <= across - 6; c += 3) {
        const at = (u, h, o) => (axis === 'x' ? new V(u, h, c + o) : new V(c + o, h, u));
        const clear = [[18, -4], [18, 4], [42, 0]].every(([h, o]) => open(at(a, h, o), at(b, h, o)));
        if (clear) run.push(c); else flush();
      }
      flush();
    }
  }
  return { list: found, maxX, maxZ };
});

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

  const r = { frames: 0, airFrames: 0, ground: 0, walls: 0, hardWalls: 0, minClear: 1e9, clear: [], distance: 0, swings: 0, stuck: 0, inside: 0, splash: 0, events: [] };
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
    const overRiver = Math.abs(p.pos.x) < 72;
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
        if (-(prevVel.x * touch.normal.x + prevVel.z * touch.normal.z) > 9) r.hardWalls++;
      }
      wallQuiet = 0;
    }
    if (g.physics.inside(p.chest)) r.inside++;
    still = airborne && p.pos.distanceTo(prevPos) < 0.05 ? still + 1 : 0;
    if (still === 20) r.stuck++;
    if (p.mode === 'swing' && prevMode !== 'swing') r.swings++;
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
for (let i = 0; i < 6; i++) {
  if (zs.length) picks.push(zs[Math.floor(((i + 0.5) / 6) * zs.length)]);
  if (xs.length) picks.push(xs[Math.floor(((i + 0.5) / 6) * xs.length)]);
}
console.log(`${streets.list.length} open streets found, flying ${picks.length}`);

const groups = {};
let seed = 11;
for (const style of ['straight', 'turns', 'random']) {
  const total = { flights: 0, seconds: 0, ground: 0, walls: 0, hardWalls: 0, stuck: 0, inside: 0, swings: 0, distance: 0, airFrames: 0, frames: 0, minClear: 1e9, clear: [] };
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
  }
  total.clear.sort((a, b) => a - b);
  const at = (q) => +(total.clear[Math.floor(q * (total.clear.length - 1))] ?? 0).toFixed(1);
  groups[style] = {
    flights: total.flights, seconds: total.seconds, swings: total.swings, km: +(total.distance / 1000).toFixed(1),
    groundTouches: total.ground, wallContacts: total.walls, hardWallHits: total.hardWalls, stuck: total.stuck, framesInsideGeometry: total.inside,
    airbornePercent: +((100 * total.airFrames) / total.frames).toFixed(1),
    clearanceMin: +total.minClear.toFixed(1), clearance1pc: at(0.01), clearance10pc: at(0.1), clearanceMedian: at(0.5),
  };
}
console.table(groups);
if (report) writeFileSync(report, JSON.stringify(groups, null, 2));
if (errors.length) console.log('page errors:', errors.slice(0, 5));
await browser.close();
