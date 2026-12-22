// The open water: long flights across the harbour in every direction with the one
// hook button, checking that he never crosses the boundary, never drops through
// anything, never stalls; that the statue, bridge, ships and islands are solid;
// and what touching the water does. With a folder given, also saves views.
// Usage: node tests/harbour.mjs [url] [out-dir]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3];
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');

const res = await page.evaluate(async () => {
  const g = window.__game, p = g.player, V = p.pos.constructor, phys = g.physics;
  // the boundary, as the game has it
  const POLY = [[-1600, -1120], [-69.5, -1120], [-69.5, -2350], [-330, -2460], [-330, -2760], [330, -2760], [330, -2460], [69.5, -2350], [69.5, -1120],
    [1600, -1120], [1600, 2091], [470, 2091], [470, 2591], [-470, 2591], [-470, 2091], [-1600, 2091]];
  const inside = (x, z) => {
    let hit = false;
    for (let i = 0, j = POLY.length - 1; i < POLY.length; j = i++) {
      const [ax, az] = POLY[j], [bx, bz] = POLY[i];
      if ((bz > z) !== (az > z) && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) hit = !hit;
    }
    return hit;
  };
  // Hand the thread back now and then, as a frame would. Thousands of steps in one
  // go leave the browser unable to free the HUD's drawing and the finished sound
  // nodes: they reached 4.7 GB and the tab died in the views below.
  const breathe = () => new Promise((done) => setTimeout(done, 0));
  const fly = async (from, yaw, seconds, keys = ['KeyW', 'Mouse0']) => {
    g.begin(false);
    for (const c of ['Mouse0', 'KeyW']) g.input.simulate(c, false);
    g.step(1 / 60);
    p.teleport(new V(...from), yaw);
    p.mode = 'air';
    p.vel.set(Math.sin(yaw) * 18, 0, Math.cos(yaw) * 18);
    g.camera.yaw = yaw;
    g.camera.snap(p);
    for (const c of keys) g.input.simulate(c, true);
    const r = { out: 0, low: 1e9, stuck: 0, inside: 0, moved: 0, skims: 0, swings: 0, glide: 0, far: 0 };
    let last = p.pos.clone(), still = 0, anchor = null, vy = 0;
    for (let i = 0; i < seconds * 60; i++) {
      g.camera.yaw = yaw;
      g.step(1 / 60);
      if (i % 300 === 299) await breathe();
      if (!inside(p.pos.x, p.pos.z)) r.out++;
      r.low = Math.min(r.low, p.pos.y);
      if (p.anchor && p.anchor !== anchor) r.swings++;
      anchor = p.anchor;
      if (p.mode === 'glide') r.glide += 1 / 60;
      if (vy < -3 && p.vel.y > 18 && p.pos.y < 1) r.skims++;
      vy = p.vel.y;
      if (p.pos.distanceTo(last) > 6) r.moved++;
      still = p.pos.distanceTo(last) < 0.02 && p.mode !== 'ground' && p.mode !== 'wall' ? still + 1 : 0;
      if (still === 45) r.stuck++;
      if (i % 20 === 0 && phys.inside(p.pos.clone().add(new V(0, 1, 0)))) r.inside++;
      r.far = Math.max(r.far, Math.hypot(p.pos.x - from[0], p.pos.z - from[2]));
      last = p.pos.clone();
    }
    for (const c of keys) g.input.simulate(c, false);
    return r;
  };
  const flights = [];
  const starts = [[0, 60, 1300], [-900, 50, 1600], [900, 50, 1600], [-1400, 40, 1900], [0, 90, 2450], [0, 40, -1900]];
  for (const s of starts) for (let k = 0; k < 8; k++) flights.push({ from: s, k, ...(await fly(s, (k / 8) * Math.PI * 2, 20)) });
  const sum = (key) => flights.reduce((a, f) => a + f[key], 0);
  const worst = flights.filter((f) => f.out || f.stuck || f.inside).map((f) => ({ from: f.from, k: f.k, out: f.out, stuck: f.stuck, inside: f.inside }));
  // hands off: dropped onto open water with nothing held
  g.begin(false);
  for (const c of ['Mouse0', 'KeyW']) g.input.simulate(c, false);
  g.step(1 / 60);
  // standing on a quayside street first, then thrown out over the water
  p.teleport(new V(-400, 0.3, 1040), 0);
  for (let i = 0; i < 30; i++) g.step(1 / 60);
  p.pos.set(-500, 30, 1750);
  p.mode = 'air';
  p.vel.set(0, 0, 0);
  const drop = { skims: 0, home: null };
  let vy = 0;
  for (let i = 0; i < 40 * 60 && drop.home === null; i++) {
    g.step(1 / 60);
    if (i % 300 === 299) await breathe();
    if (vy < -3 && p.vel.y > 18 && p.pos.y < 1) drop.skims++;
    vy = p.vel.y;
    if (p.mode === 'ground' || p.mode === 'perch' || p.mode === 'wall') drop.home = i / 60;
  }
  const dropEnd = { y: +p.pos.y.toFixed(1), x: +p.pos.x.toFixed(0), z: +p.pos.z.toFixed(0), mode: p.mode };
  // solid things, met from above
  const solid = {};
  for (const [name, x, z] of [['statue pedestal', -70, 1686], ['strait bridge deck', 100, 2326], ['strait tower', -225, 2348], ['freighter', -830, 1560], ['island', -300, 2126], ['pier spire island', 0, -2700]]) {
    const hit = phys.raycast(new V(x, 400, z), new V(0, -1, 0), 500);
    solid[name] = hit ? +hit.point.y.toFixed(1) : null;
  }
  const t0 = performance.now();
  for (let i = 0; i < 30; i++) phys.step();
  return {
    flights: flights.length, out: sum('out'), stuck: sum('stuck'), inside: sum('inside'), moved: sum('moved'), skims: sum('skims'), swings: sum('swings'),
    glide: sum('glide'), far: flights.reduce((a, f) => a + f.far, 0) / flights.length, low: Math.min(...flights.map((f) => f.low)), worst: worst.slice(0, 6),
    drop, dropEnd, solid, stepMs: (performance.now() - t0) / 30,
  };
});

let ok = true;
const check = (name, cond, info) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`); ok &&= cond; };
console.log(`${res.flights} flights of 20 s: ${res.swings} lines, ${res.glide.toFixed(0)} s on the wing, ${res.skims} skims off the water, mean reach ${res.far.toFixed(0)} m`);
check('never past the boundary', res.out === 0, `${res.out} frames`);
check('never stuck', res.stuck === 0, `${res.stuck}`);
check('never inside anything', res.inside === 0, `${res.inside}`);
check('never below the water', res.low > -3, `lowest ${res.low.toFixed(1)} m`);
check('never picked up and moved while the button is held', res.moved === 0, `${res.moved}`);
check('a fall with nothing held ends on solid ground', res.drop.home !== null && res.dropEnd.y > -1, `${JSON.stringify(res.dropEnd)} after ${res.drop.skims} skims, ${res.drop.home?.toFixed(1)} s`);
check('statue, bridge, ships and islands are solid', Object.values(res.solid).every((y) => y !== null && y > -1), JSON.stringify(res.solid));
console.log(`physics step ${res.stepMs.toFixed(2)} ms`);
if (res.worst.length) console.log(JSON.stringify(res.worst));

if (out) {
  await page.evaluate(() => {
    const g = window.__game;
    document.querySelector('#ui').style.display = 'none';
    g.settings.set('quality', 'high');
    g.sky.setTime('day');
    g.sky.setWeather('clear');
    for (let i = 0; i < 100; i++) g.sky.advance(0.25);
  });
  const views = [
    ['river-to-harbour', [10, 170, 700], [-70, 20, 1900]],
    ['on-the-water', [-240, 12, 1430], [-70, 45, 1686]],
    ['statue-close', [-20, 80, 1610], [-70, 75, 1686]],
    ['strait-bridge', [-90, 90, 2060], [-200, 80, 2330]],
    ['freighters', [-700, 60, 1430], [-900, 15, 1700]],
    ['boundary', [1520, 40, 1700], [1650, 20, 1750]],
  ];
  for (const [name, at, to] of views) {
    await page.evaluate(({ at, to }) => {
      const g = window.__game, p = g.player, V = p.pos.constructor, cam = g.camera.camera;
      p.teleport(new V(to[0], Math.max(2, to[1]), to[2]), 0);
      g.world.update(0.016, new V(...at));
      cam.position.set(...at);
      cam.lookAt(new V(...to));
      cam.fov = 62;
      cam.updateProjectionMatrix();
      g.env.update(new V(...at), cam.position);
      g.render();
    }, { at, to });
    await page.screenshot({ path: `${out}/${name}.png`, timeout: 180000 });
  }
}
check('no page errors', !errors.length, errors.join('; '));
console.log(ok ? 'all good' : 'something failed');
await browser.close();
