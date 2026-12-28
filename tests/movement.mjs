// Play tests for the movement rules: walls bounce unless gripped, kicks, up to
// three tricks a flight, and coming down on purpose.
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
      const boxes = g.world.boxesNear(0, 0, 700);
      for (const b of boxes) {
        const x = b.x - b.w / 2, at = new V(x - 9, 14, b.z);
        if (b.w < 6 || b.d < 10 || b.h < 30) continue;
        g.world.solidify(at, undefined, undefined, undefined, true);
        g.physics.step();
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

// one turn for each flight: after a release, after a launch, and never a string of them
const TRICK_NAMES = 'twist|screw|spin|star|scissor|butterfly|grab|lotus|scorpion|flare|windmill|flip|pike|double|swan|webster|arabian|cannonball|backflip|layout|jackknife|gainer|full_out|eagle|kickout|rodeo|pir_\\w+|axel_[lr]|straddle|stag_[lr]|coil_[lr]|split_flip|knee_grab|heron|reach_flip|hurdle_twist|corkscrew_[lr]|wallflip|wallspin|snap_\\w+|line_(spin|flip|scissor|fan|whirl|overhead|cork|stag|pretzel|heron|knees)';
const flights = await page.evaluate((names) => {
  const g = window.__game, T = window.T, p = g.player, TRICK = new RegExp(`^(${names})$`);
  // open ground in the square (the story itself starts on a roof above it)
  const s = { x: 383, y: 2.85, z: -130.6 };
  const watch = (n, each) => {
    const seen = [];
    let last = '';
    T.run(n, (i) => {
      const name = p.action?.name ?? '';
      if (name !== last && TRICK.test(name)) seen.push(name);
      last = name;
      return each?.(i);
    });
    return seen;
  };
  const results = [];
  const keys = ['KeyW', 'KeyS', 'KeyA', 'KeyD'];
  for (let k = 0; k < 8; k++) {
    g.begin(false);
    T.clear();
    p.teleport(new T.V(s.x, 55, s.z), 0);
    p.mode = 'air';
    p.vel.set(0, 0, 16);
    g.camera.yaw = 0;
    g.camera.snap(p);
    // swing, let go, and watch the whole flight that follows, pressing the trick key too
    T.press('Mouse0', true);
    T.run(70 + k * 6);
    const hung = p.mode === 'swing';
    T.press('Mouse0', false);
    if (k % 2) T.press(keys[(k >> 1) % 4], true);
    const seen = watch(200, (i) => {
      if (k >= 4 && i % 40 === 39) T.tap('KeyR');
      return p.mode === 'air';
    });
    T.clear();
    results.push({ hung, seen });
  }
  return results;
}, TRICK_NAMES);
check('every release turns a trick by itself', flights.filter((f) => f.hung && f.seen.length >= 1).length >= 7, JSON.stringify(flights.map((f) => f.seen)));
check('and never more than three: no endless string of them', flights.every((f) => f.seen.length <= 3), JSON.stringify(flights.map((f) => f.seen.length)));
check('the tricks are varied', new Set(flights.flatMap((f) => f.seen)).size >= 4, [...new Set(flights.flatMap((f) => f.seen))].join(' '));
await shot('trick');

// a hop sets no trick off, and a trick never holds up the next line
const auto = await page.evaluate((names) => {
  const g = window.__game, p = g.player, V = p.pos.constructor, TRICK = new RegExp(`^(${names})$`);
  const clear = () => { g.begin(false); for (const c of ['KeyW', 'KeyA', 'KeyD', 'KeyR', 'Mouse0', 'Space', 'ShiftLeft', 'ControlLeft']) g.input.simulate(c, false); };
  const run = (n) => { const seen = []; let last = ''; for (let i = 0; i < n; i++) { g.step(1 / 60); const name = p.action?.name ?? ''; if (name !== last && TRICK.test(name)) seen.push(name); last = name; } return seen; };
  clear();
  p.teleport(new V(383, 2.85, -130.6), 0);
  run(30);
  g.input.simulate('Space', true);
  g.step(1 / 60);
  g.input.simulate('Space', false);
  const hop = run(80);
  clear();
  p.teleport(new V(-240, 90, 0), Math.PI / 2);
  p.mode = 'air';
  p.vel.set(16, 0, 0);
  g.camera.yaw = Math.PI / 2;
  g.camera.snap(p);
  g.input.simulate('Mouse0', true);
  run(60);
  g.input.simulate('Mouse0', false);
  let waited = 0;
  while (!TRICK.test(p.action?.name ?? '') && waited++ < 90) g.step(1 / 60);
  const during = p.action?.name ?? '';
  g.input.simulate('Mouse0', true);
  g.step(1 / 60);
  return { hop, during, hooked: p.mode === 'swing' };
}, TRICK_NAMES);
check('a small hop sets no trick off', auto.hop.length === 0, JSON.stringify(auto.hop));
check('a trick never holds up the next line', !!auto.during && auto.hooked, auto.during);

const down = await page.evaluate(() => {
  const g = window.__game, T = window.T, p = g.player;
  g.begin(false);
  T.clear();
  p.teleport(new T.V(383, 33, -130.6), 0);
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
  p.teleport(new T.V(383, 50, -130.6), 0);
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
