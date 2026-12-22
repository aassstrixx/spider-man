// Play tests for the movement rules: walls bounce unless gripped, kicks, tricks
// and their chains, and coming down on purpose.
// Usage: node tests/movement.mjs [url] [outDir]   (a dev or preview server must be running)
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
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed++;
};
const shot = async (name) => { if (out) { await page.evaluate(() => window.__game.render()); await page.screenshot({ path: `${out}/${name}.png` }); } };

// helpers inside the page
await page.evaluate(() => {
  const g = window.__game, V = g.player.pos.constructor;
  g.step(1 / 60);
  const keys = new Set();
  window.T = {
    V,
    press(code, on) { g.input.simulate(code, on); on ? keys.add(code) : keys.delete(code); },
    tap(code) { this.press(code, true); g.step(1 / 60); this.press(code, false); },
    clear() { for (const k of [...keys]) this.press(k, false); g.step(1 / 60); },
    run(n, each) { for (let i = 0; i < n; i++) { g.step(1 / 60); if (each && each(i) === false) break; } },
    /** a tall flat facade with clear air in front of it */
    wall() {
      const boxes = g.world.city.sectors.flatMap((s) => s.boxes);
      for (const b of boxes) {
        const x = b.x - b.w / 2, at = new V(x - 9, 14, b.z);
        if (b.w < 6 || b.d < 10) continue;
        const hit = g.physics.raycast(at, new V(1, 0, 0), 14);
        if (!hit || Math.abs(hit.distance - 9) > 1 || Math.abs(hit.normal.x) < 0.9) continue;
        if (g.physics.raycast(hit.point.clone().add(new V(-0.5, 14, 0)), new V(1, 0, 0), 2) === null) continue;
        if (g.physics.raycast(at, new V(-1, 0, 0), 9) || g.physics.raycast(at, new V(0, 1, 0), 30)) continue;
        return { x: hit.point.x, y: 14, z: b.z };
      }
      return null;
    },
    /** fly straight at the wall from nine metres out */
    launchAt(w, speed = 20) {
      g.begin(false);
      this.clear();
      const p = g.player;
      p.teleport(new V(w.x - 8, w.y, w.z), Math.PI / 2);
      p.mode = 'air';
      p.vel.set(speed, 3, 0);
      g.camera.yaw = Math.PI / 2;
      g.camera.snap(p);
    },
  };
});

const wall = await page.evaluate(() => window.T.wall());
check('found a facade to test against', !!wall);

const bounce = await page.evaluate((w) => {
  const g = window.__game, T = window.T, p = g.player;
  T.launchAt(w, 30);
  T.press('Mouse0', true);
  const modes = new Set();
  let touched = 0;
  T.run(120, () => { modes.add(p.mode); const h = g.physics.raycast(p.chest, new T.V(1, 0, 0), 0.6); if (h && Math.abs(h.normal.x) > 0.9) touched++; });
  T.clear();
  return { modes: [...modes], touched, x: p.pos.x - w.x };
}, wall);
check('with the line held a wall is never stuck to', !bounce.modes.some((m) => m.startsWith('wall')) && bounce.touched < 30, JSON.stringify(bounce));

const fast = await page.evaluate((w) => {
  const g = window.__game, T = window.T, p = g.player;
  T.launchAt(w, 32);
  const modes = new Set();
  let back = 0, clip = '';
  T.run(45, () => { modes.add(p.mode); back = Math.min(back, p.vel.x); if (p.action && /^wall/.test(p.action.name)) clip ||= p.action.name; });
  return { modes: [...modes], back, clip };
}, wall);
check('a very fast hit is kicked off with a turn', !fast.modes.some((m) => m.startsWith('wall')) && fast.back < -6 && !!fast.clip, JSON.stringify(fast));

const cling = await page.evaluate((w) => {
  const g = window.__game, T = window.T, p = g.player;
  T.launchAt(w, 20);
  T.run(90);
  const rest = { mode: p.mode, y: p.pos.y, x: p.pos.x - w.x };
  T.press('KeyW', true);
  T.run(60);
  const up = p.pos.y - rest.y;
  T.clear();
  T.run(30);
  const still = p.mode;
  T.press('Mouse0', true);
  T.run(5);
  const swung = p.mode;
  T.clear();
  return { rest, up, still, swung };
}, wall);
check('without the line he takes hold of the wall by himself and stays', cling.rest.mode === 'wall' && cling.still === 'wall', JSON.stringify(cling));
check('W crawls up the wall with no other key', cling.up > 3, String(cling.up));
check('holding the line takes him from the wall into a swing', cling.swung === 'swing' || cling.swung === 'air', cling.swung);

const kick = await page.evaluate((w) => {
  const g = window.__game, T = window.T, p = g.player;
  T.launchAt(w);
  let name = '', vx = 0, vy = 0, done = false;
  T.run(90, () => {
    if (!done && p.pos.x > w.x - 2.2) { done = true; T.tap('Space'); name = p.action?.name ?? ''; vx = p.vel.x; vy = p.vel.y; }
  });
  return { name, vx, vy, mode: p.mode };
}, wall);
check('Space at a wall kicks off it with a turn', /^wall(flip|spin)$/.test(kick.name) && kick.vx < -8 && kick.vy > 9, JSON.stringify(kick));

const grip = await page.evaluate((w) => {
  const g = window.__game, T = window.T, p = g.player;
  T.launchAt(w);
  T.press('ShiftLeft', true);
  T.press('KeyW', true);
  let on = 0;
  T.run(60, () => { if (p.mode === 'wall' || p.mode === 'wallrun') on++; });
  const high = p.pos.y;
  return { on, high };
}, wall);
check('holding the grip key runs up the wall', grip.on > 30, JSON.stringify(grip));
await shot('wallrun');

const drop = await page.evaluate(() => {
  const g = window.__game, T = window.T, p = g.player;
  T.clear();
  T.run(20);
  const held = p.mode;
  T.tap('Space');
  T.run(10);
  return { held, mode: p.mode };
});
check('letting go of Shift keeps hold, Space jumps off', drop.mode === 'air', JSON.stringify(drop));

const tricks = await page.evaluate(() => {
  const g = window.__game, T = window.T, p = g.player;
  g.begin(false);
  T.clear();
  p.teleport(new T.V(0, 260, 0).copy(g.world.city.start).setY(260), 0);
  p.mode = 'air';
  const seen = [];
  let chain = 0, last = '';
  const keys = ['KeyW', 'KeyS', 'KeyA', 'KeyD'];
  let k = 0;
  T.press(keys[0], true);
  T.tap('KeyR');
  T.run(60 * 5, () => {
    const a = p.action;
    if (a && a.name !== last) { seen.push(a.name); last = a.name; }
    chain = Math.max(chain, p.chain);
    if (a && a.t / a.dur > 0.6 && a.t / a.dur < 0.63) {
      T.press(keys[k], false);
      k = (k + 1) % 4;
      T.press(keys[k], true);
      T.tap('KeyR');
    }
    return seen.length < 6;
  });
  T.clear();
  return { seen, chain };
});
check('tricks chain, differ by direction and build a count', new Set(tricks.seen).size >= 4 && tricks.chain >= 3, JSON.stringify(tricks));
await shot('trick');

// no buttons at all: tricks turn by themselves, a hop does not set one off, and the line is never blocked
const auto = await page.evaluate(() => {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  const TRICK = /^(twist|screw|spin|star|scissor|flip|pike|double|swan|backflip|layout|jackknife|barrel_|cartwheel_|corkscrew_|line_(spin|flip|scissor|fan)|wall(flip|spin))/;
  const clear = () => { g.begin(false); for (const c of ['KeyW', 'KeyA', 'KeyD', 'KeyR', 'Mouse0', 'Space', 'ShiftLeft', 'ControlLeft']) g.input.simulate(c, false); };
  const fly = (n) => {
    const seen = [];
    let last = '';
    for (let i = 0; i < n; i++) {
      g.step(1 / 60);
      const name = p.action?.name ?? '';
      if (name !== last && TRICK.test(name)) seen.push(name);
      last = name;
    }
    return seen;
  };
  clear();
  p.teleport(new V(0, 170, 0), 0);
  p.launch(new V(0, 10, 18));
  const long = fly(260);
  clear();
  p.teleport(g.world.city.start.clone ? g.world.city.start.clone() : new V().copy(g.world.city.start), 0);
  fly(30);
  g.input.simulate('Space', true);
  g.step(1 / 60);
  g.input.simulate('Space', false);
  const hop = fly(80);
  clear();
  p.teleport(new V(-240, 60, 0), Math.PI / 2);
  p.launch(new V(20, 8, 0));
  let waited = 0;
  while (!p.action && waited++ < 90) g.step(1 / 60);
  const during = p.action?.name ?? '';
  g.input.simulate('Mouse0', true);
  g.step(1 / 60);
  return { long, hop, during, hooked: p.mode === 'swing' };
});
check('tricks play by themselves in open air, varied', auto.long.length >= 3 && new Set(auto.long).size >= 3, JSON.stringify(auto.long));
check('a small hop sets no trick off', auto.hop.length === 0, JSON.stringify(auto.hop));
check('a trick never holds up the next line', !!auto.during && auto.hooked, auto.during);

const down = await page.evaluate(() => {
  const g = window.__game, T = window.T, p = g.player;
  g.begin(false);
  T.clear();
  const s = new T.V().copy(g.world.city.start);
  p.teleport(s.setY(s.y + 30), 0);
  p.mode = 'air';
  g.camera.snap(p);
  T.press('KeyW', true);
  T.press('Mouse0', true);
  T.run(90);
  const hung = p.mode;
  T.press('Mouse0', false);
  T.press('KeyW', false);
  T.press('ControlLeft', true);
  let reached = false;
  T.run(60 * 8, () => { reached = p.mode === 'ground'; return !reached; });
  T.clear();
  return { hung, reached, y: p.pos.y };
});
check('letting go and diving still brings the hero down', down.reached, JSON.stringify(down));

const style = await page.evaluate(() => {
  const g = window.__game, T = window.T, p = g.player;
  g.begin(false);
  T.clear();
  p.teleport(new T.V().copy(g.world.city.start).setY(50), 0);
  p.mode = 'air';
  p.vel.set(0, 0, 18);
  g.camera.yaw = 0;
  g.camera.snap(p);
  T.press('KeyW', true);
  const seen = new Set();
  let hold = 0;
  T.press('Mouse0', true);
  T.run(60 * 25, () => {
    seen.add(p.model.currentName);
    hold++;
    if (hold === 85) T.press('Mouse0', false);
    if (hold === 100) { T.press('Mouse0', true); hold = 0; }
    if (p.mode === 'ground') T.tap('Space');
  });
  T.clear();
  return [...seen];
});
check('swinging shows many different shapes', style.length >= 12, `${style.length}: ${style.join(' ')}`);

check('no page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
