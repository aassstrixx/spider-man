// The drawn line: straight from fist to bite while it bears the hero's weight, at
// any frame rate, and never wriggling. Holds the hook button through many swings,
// measures how far the drawn strand strays from a straight line and whether any
// bend goes to and fro; with a folder given, also saves frame sequences of a
// catch and of a release, seen from the side.
// Usage: node tests/strand.mjs [url] [frames-dir]   (a dev or preview server must be running)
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

await page.evaluate(() => {
  const g = window.__game, V = g.player.pos.constructor;
  window.S = {
    start() {
      g.begin(false);
      for (const code of ['Mouse0', 'KeyW']) g.input.simulate(code, false);
      g.step(1 / 60);
      const p = g.player;
      p.teleport(new V(-400, 60, -640), 0);
      p.mode = 'air';
      p.vel.set(0, 0, 16);
      g.camera.yaw = 0;
      g.camera.snap(p);
      g.input.simulate('Mouse0', true);
    },
    // (the line in the hand that swings him: a sling has a second one in the other)
    line() { return g.fx.strands.live[g.player.tetherHand === 'L' ? 0 : 1] ?? g.fx.strands.live.find((l) => l) ?? null; },
    /** furthest the drawn strand is from the straight line between its ends */
    bend(line) {
      const k = line.u.uP.value, a = k[0], b = k[k.length - 1];
      const d = new V().subVectors(b, a), len = d.length();
      d.divideScalar(len);
      let max = 0;
      for (const q of k) {
        const r = new V().subVectors(q, a);
        max = Math.max(max, r.addScaledVector(d, -r.dot(d)).length());
      }
      return max;
    },
  };
});

const measure = (hz) => page.evaluate((hz) => {
  const g = window.__game, p = g.player, S = window.S;
  S.start();
  const r = { loaded: 0, worstLoaded: 0, shot: 0, slack: 0, worstSag: 0, fist: 0, bite: 0, swings: 0, reversals: 0, released: 0, wobbles: 0 };
  let line = null, age = 0, taut = 0, prev = 0, dir = 0, turned = -9, t = 0;
  const loose = new Map();
  for (let i = 0; i < hz * 40; i++) {
    g.step(1 / hz);
    t += 1 / hz;
    // let go strands: a point may swing up and then fall, but never goes quickly to and fro
    for (const l of g.fx.strands.lines.flat()) {
      if (l.fall < 0 || !l.group.visible) { loose.delete(l); continue; }
      const ys = l.u.uP.value.map((q) => q.y);
      const was = loose.get(l);
      if (!was) { loose.set(l, { ys, dir: ys.map(() => 0), turned: ys.map(() => -9) }); r.released++; continue; }
      ys.forEach((y, k) => {
        const s = Math.abs(y - was.ys[k]) < 0.004 ? 0 : Math.sign(y - was.ys[k]);
        if (s && was.dir[k] && s !== was.dir[k]) { if (t - was.turned[k] < 0.15) r.wobbles++; was.turned[k] = t; }
        if (s) was.dir[k] = s;
      });
      was.ys = ys;
    }
    const l = p.mode === 'swing' ? S.line() : null;
    if (!l) { line = null; continue; }
    if (l !== line) { line = l; age = 0; taut = 0; prev = 0; dir = 0; turned = -9; r.swings++; }
    age += 1 / hz;
    const k = l.u.uP.value;
    r.fist = Math.max(r.fist, k[0].distanceTo(p.grip(p.tetherHand)));
    r.bite = Math.max(r.bite, k[k.length - 1].distanceTo(p.anchor.point));
    const bend = S.bend(l);
    taut = p.slack <= 0.12 ? taut + 1 / hz : 0;
    if (age < 0.3 && p.slack <= 0.12) r.shot = Math.max(r.shot, bend);
    if (taut > 0.3 || (age < 0.3 && p.slack <= 0.12)) { r.loaded++; r.worstLoaded = Math.max(r.worstLoaded, bend); }
    if (p.slack > 0.12) { r.slack++; r.worstSag = Math.max(r.worstSag, bend); }
    // a bend that reverses twice within a fifth of a second would be a wriggle
    const s = Math.abs(bend - prev) < 0.01 ? 0 : Math.sign(bend - prev);
    if (s && dir && s !== dir) { if (t - turned < 0.2) r.reversals++; turned = t; }
    if (s) dir = s;
    prev = bend;
  }
  g.input.simulate('Mouse0', false);
  return r;
}, hz);

let ok = true;
const check = (name, cond, info) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`); ok &&= cond; };
for (const hz of [30, 60, 144]) {
  const r = await measure(hz);
  console.log(`${hz} fps: ${r.swings} swings, ${r.loaded} loaded frames; worst bend under load ${(r.worstLoaded * 100).toFixed(1)} cm (first 0.3 s: ${(r.shot * 100).toFixed(1)} cm); slack frames ${r.slack}, droop up to ${(r.worstSag * 100).toFixed(0)} cm; ${r.released} releases`);
  check(`${hz} fps: straight under load (within 4 cm)`, r.loaded > 100 && r.worstLoaded < 0.04, `${(r.worstLoaded * 100).toFixed(1)} cm`);
  check(`${hz} fps: never wriggles`, r.reversals === 0 && r.wobbles === 0, `${r.reversals} quick reversals held, ${r.wobbles} points to and fro let go`);
  check(`${hz} fps: ends in the fist and on the bite`, r.fist < 0.01 && r.bite < 0.01, `${r.fist.toFixed(3)} m, ${r.bite.toFixed(3)} m`);
}

if (out) {
  await page.evaluate(() => { document.querySelector('#ui').style.display = 'none'; window.__game.settings.set('quality', 'high'); window.__game.sky.setTime('day'); window.__game.sky.setWeather('clear'); for (let i = 0; i < 100; i++) window.__game.sky.advance(0.25); });
  // seen from the side: the whole line and the hero
  const frame = async (name) => {
    await page.evaluate(() => {
      const g = window.__game, cam = g.camera.camera, l = window.S.last;
      const k = l.u.uP.value, mid = k[0].clone().add(k[k.length - 1]).multiplyScalar(0.5);
      const span = Math.max(8, k[0].distanceTo(k[k.length - 1]));
      cam.position.set(mid.x - Math.min(8.5, span * 0.8), mid.y, mid.z);
      cam.lookAt(mid);
      cam.fov = 75;
      cam.updateProjectionMatrix();
      g.env.update(mid, cam.position);
      g.render();
    });
    await page.screenshot({ path: `${out}/${name}.png`, timeout: 180000 });
  };
  await page.evaluate(() => { window.S.start(); });
  const run = (seconds) => page.evaluate((s) => { const g = window.__game; for (let t = 0; t < s - 1e-6; t += 1 / 60) { g.step(1 / 60); window.S.last = window.S.line() ?? window.S.last; } }, seconds);
  let at = 0;
  for (const t of [0.05, 0.2, 0.45, 0.8]) {
    await run(t - at);
    at = t;
    await frame(`catch-${String(Math.round(t * 1000)).padStart(4, '0')}ms`);
  }
  await page.evaluate(() => { window.__game.input.simulate('Mouse0', false); });
  at = 0;
  for (const t of [0.05, 0.2, 0.4]) {
    await run(t - at);
    at = t;
    await frame(`release-${String(Math.round(t * 1000)).padStart(4, '0')}ms`);
  }
}
check('no page errors', !errors.length, errors.join('; '));
console.log(ok ? 'all good' : 'something failed');
await browser.close();
