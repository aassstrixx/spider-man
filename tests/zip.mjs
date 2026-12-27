// The zip button: a marker on a reachable spot, two lines, a haul that lands the
// hero on it; a jump timed to the arrival springs him on; pulls chain from
// mid-air; and nothing about the flight steps or jolts.
// Usage: node tests/zip.mjs [url]   (a dev or preview server must be running)
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');

const r = await page.evaluate(() => {
  const g = window.__game, p = g.player, cam = g.camera, V = p.pos.constructor;
  let seed = 5;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  g.step(1 / 60);
  const keys = ['KeyW', 'KeyA', 'KeyD', 'Mouse0', 'Mouse2', 'Space', 'ShiftLeft', 'ControlLeft'];
  const reset = () => { g.begin(false); for (const c of keys) g.input.simulate(c, false); g.step(1 / 60); };
  const tap = (code) => { g.input.simulate(code, true); g.step(1 / 60); g.input.simulate(code, false); };
  const aim = (point) => {
    for (let i = 0; i < 4; i++) {
      const d = point.clone().sub(i ? g.camera.camera.position : p.chest).normalize();
      cam.yaw = Math.atan2(d.x, d.z);
      cam.pitch = Math.asin(-d.y);
      cam.idle = 0;
      for (let k = 0; k < 6; k++) cam.update(1 / 30, p);
    }
  };
  /** put him somewhere with a spot under the crosshair */
  const setup = () => {
    for (let tries = 0; tries < 400; tries++) {
      reset();
      const at = new V((rand() - 0.5) * 900, 0, (rand() - 0.5) * 900);
      at.y = rand() < 0.4 ? 0.1 : 4 + rand() * 45;
      if (Math.abs(at.x) < 90 || g.physics.inside(at.clone().setY(at.y + 1))) continue;
      p.teleport(at, rand() * 6.28);
      if (at.y > 1) p.mode = 'air';
      g.physics.step();
      const az = rand() * 6.28, el = -0.25 + rand() * 1.0;
      const seen = g.physics.raycast(p.chest, new V(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)), 70);
      if (!seen || seen.distance < 7) continue;
      aim(seen.point);
      g.step(1 / 60);
      if (p.perchAim && p.perchAim.stand.distanceTo(p.pos) > 6) return p.perchAim;
    }
    return null;
  };
  /** fly the pull that is under way; `jumpAt` presses jump that long before the arrival */
  const fly = (spot, jumpAt = -1) => {
    const out = { dv: 0, time: 0, pressed: false, speed: 0 };
    let was = p.vel.clone();
    for (let i = 0; i < 180 && p.mode === 'zip'; i++) {
      const left = p.run ? p.run.path.time - p.zipTime : 9;
      const press = jumpAt >= 0 && !out.pressed && left <= jumpAt;
      if (press) { out.pressed = true; g.input.simulate('Space', true); }
      g.step(1 / 60);
      if (press) g.input.simulate('Space', false);
      out.time += 1 / 60;
      if (p.mode === 'zip' && i > 0) out.dv = Math.max(out.dv, p.vel.distanceTo(was));
      was = p.vel.clone();
    }
    out.speed = p.speed;
    return out;
  };

  const out = { tries: 0, started: 0, moved: 0, arrived: 0, byKind: {}, held: 0, holds: 0, dv: 0, sprung: 0, springs: 0, chained: 0, chains: 0, misses: [] };
  for (let n = 0; n < 60; n++) {
    const spot = setup();
    if (!spot) break;
    out.tries++;
    const marked = spot.stand.clone(), kind = spot.kind;
    tap('Mouse2');
    if (p.mode !== 'zip') continue;
    out.started++;
    const stand = p.run.path.p1.clone();
    if (stand.distanceTo(marked) > 1.5) out.moved++;
    const f = fly(spot);
    out.dv = Math.max(out.dv, f.dv);
    const miss = p.pos.distanceTo(stand);
    // (a wall spot at the foot of a wall ends on the floor beside it)
    const landed = kind === 'wall' ? p.mode === 'wall' || p.mode === 'wallrun' || (miss < 1.5 && p.mode === 'ground') : miss < 0.8 && p.mode === 'ground';
    const k = out.byKind[kind] ??= [0, 0];
    k[1]++;
    if (landed) { out.arrived++; k[0]++; } else if (out.misses.length < 6) out.misses.push({ kind, miss: +miss.toFixed(2), mode: p.mode, time: +f.time.toFixed(2) });
    if (landed && (kind === 'ledge' || kind === 'thing')) {
      out.holds++;
      for (let i = 0; i < 60; i++) g.step(1 / 60);
      if (p.mode === 'ground' && p.pos.distanceTo(stand) < 1) out.held++;
    }
  }
  // the spring off the point
  for (let n = 0; n < 20; n++) {
    const spot = setup();
    if (!spot) break;
    tap('Mouse2');
    if (p.mode !== 'zip') continue;
    out.springs++;
    const f = fly(spot, 0.1);
    if (f.pressed && p.mode === 'air' && p.speed > 24) out.sprung++;
  }
  // a second pull taken from the middle of the first
  for (let n = 0; n < 20; n++) {
    const spot = setup();
    if (!spot) break;
    const first = spot.stand.clone();
    tap('Mouse2');
    if (p.mode !== 'zip') continue;
    for (let i = 0; i < 14 && p.mode === 'zip'; i++) g.step(1 / 60);
    if (p.mode !== 'zip') continue;
    let next = null;
    for (let t = 0; t < 40 && !next; t++) {
      const az = rand() * 6.28, el = -0.2 + rand() * 0.9;
      const seen = g.physics.raycast(p.chest, new V(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)), 60);
      if (!seen || seen.distance < 8) continue;
      aim(seen.point);
      g.step(1 / 60);
      if (p.mode !== 'zip') break;
      if (p.perchAim && p.perchAim.stand.distanceTo(first) > 6) next = p.perchAim.stand.clone();
    }
    if (!next || p.mode !== 'zip') continue;
    out.chains++;
    tap('Mouse2');
    if (p.mode === 'zip' && p.run && p.run.path.p1.distanceTo(first) > 3) out.chained++;
  }
  return out;
});
await browser.close();

console.log(JSON.stringify(r));
let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
check('a marked spot takes the lines', r.tries >= 40 && r.started >= r.tries * 0.95, `${r.started} of ${r.tries}`);
check('he goes to the spot that was marked', r.moved <= r.started * 0.05, `${r.moved} went elsewhere`);
check('the pull ends on the spot', r.arrived >= r.started * 0.9, `${r.arrived} of ${r.started}  ${JSON.stringify(r.byKind)}`);
check('perched on an edge or a fitting, he stays there', r.holds > 0 && r.held >= r.holds * 0.95, `${r.held} of ${r.holds}`);
check('the pull never jolts', r.dv < 6, `largest change in one step ${r.dv.toFixed(2)} m/s`);
check('a timed jump springs him on', r.springs > 0 && r.sprung >= r.springs * 0.9, `${r.sprung} of ${r.springs}`);
check('a second pull can be taken mid-air', r.chains > 0 && r.chained >= r.chains * 0.9, `${r.chained} of ${r.chains}`);
check('no page errors', !errors.length, errors.join(' | '));
process.exit(failed ? 1 : 0);
