// The tricks he turns by himself in flight: one as a new line takes him and one
// after he leaves it, with no key held. Flies the same streets twice, once with
// the catch tricks and release tricks switched off, and checks that the courses
// are the same to the millimetre.
// Usage: node tests/catchtrick.mjs [url]   (a dev or preview server must be running)
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const FLIGHTS = +(process.env.FLIGHTS ?? 8), SECONDS = +(process.env.SECONDS ?? 14);
const errors = [];

/** fly, with or without the tricks of his own (a fresh browser each time: two loads in one can run out of memory) */
async function fly(tricks) {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  page.setDefaultTimeout(0);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('#btn-play', { timeout: 240000 });
  await page.evaluate(() => { window.__game.manual = true; });
  await page.click('#btn-free');
  const result = await page.evaluate(({ tricks, FLIGHTS, SECONDS }) => {
    const g = window.__game, p = g.player, V = p.pos.constructor;
    g.life.update = () => {};
    g.ui.update = () => {};
    g.step(1 / 60);
    const down = new V(0, -1, 0);
    let seed = 11;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let rs = 5;
    Math.random = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    if (!tricks) { p.catchTrick = () => {}; p.autoTrick = () => {}; }
    const starts = [];
    const heights = [8, 16, 30, 55];
    for (let tries = 0; tries < 20000 && starts.length < FLIGHTS; tries++) {
      const x = (rand() - 0.5) * 1000, z = (rand() - 0.5) * 1000, h = heights[starts.length % heights.length];
      const at = new V(x, h, z);
      g.world.solidify?.(at, undefined, undefined, undefined, true);
      g.physics.step();
      const yaw = Math.floor(rand() * 4) * Math.PI / 2, dir = new V(Math.sin(yaw), 0, Math.cos(yaw));
      const eye = at.clone().setY(h + 1.5);
      if (g.physics.inside(eye) || g.physics.raycast(eye, dir, 110)) continue;
      starts.push({ at, yaw });
    }
    const path = [], shown = [], onLine = [], after = [], low = [];
    let lines = 0;
    for (const s of starts) {
      g.begin(false);
      for (const k of ['KeyW', 'Mouse0', 'Space']) g.input.simulate(k, false);
      g.step(1 / 60);
      p.teleport(s.at, s.yaw);
      g.world.solidify?.(s.at, undefined, undefined, undefined, true);
      p.mode = 'air';
      p.vel.set(Math.sin(s.yaw) * 14, 0, Math.cos(s.yaw) * 14);
      g.camera.snap(p);
      g.physics.step();
      g.input.simulate('KeyW', true);
      g.input.simulate('Mouse0', true);
      let was = null, mode = '';
      for (let i = 0; i < SECONDS * 60; i++) {
        g.step(1 / 60);
        if (p.mode === 'swing' && mode !== 'swing') lines++;
        mode = p.mode;
        const a = p.action;
        const name = a && /^(twist|screw|star|scissor|butterfly|grab|lotus|scorpion|flare|flip|pike|double|swan|webster|arabian|cannonball|backflip|jackknife|gainer|full_out|eagle|kickout|rodeo|straddle|knee_grab|heron|split_flip|reach_flip|hurdle_twist|pir_\w+|axel_[lr]|stag_[lr]|coil_[lr]|corkscrew_[lr]|line_\w+|snap_\w+|dive_(twist|screw))$/.test(a.name) ? a : null;
        if (name && name !== was) {
          shown.push(name.name);
          (p.mode === 'swing' ? onLine : after).push(name.name);
          low.push(+p.clearance(0.6).toFixed(1));
        }
        was = name;
        if (i % 6 === 0) path.push([p.pos.x, p.pos.y, p.pos.z, g.camera.camera?.position.y ?? 0]);
        if (p.mode === 'ground') break;
      }
    }
    return { path, shown, onLine, after, lines, low, flights: starts.length };
  }, { tricks, FLIGHTS, SECONDS });
  await browser.close();
  return result;
}

const a = await fly(true), b = await fly(false);
let bad = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!ok) bad++; };
let repeat = 0;
for (let i = 1; i < a.shown.length; i++) if (a.shown[i] === a.shown[i - 1]) repeat++;
let apart = Math.abs(a.path.length - b.path.length) ? Infinity : 0;
for (let i = 0; i < Math.min(a.path.length, b.path.length); i++) apart = Math.max(apart, Math.hypot(a.path[i][0] - b.path[i][0], a.path[i][1] - b.path[i][1], a.path[i][2] - b.path[i][2]));
console.log(`${a.flights} flights, ${a.lines} lines, ${a.onLine.length} tricks begun on a line, ${a.after.length} in the air, ${new Set(a.shown).size} different`);
console.log('order:', a.shown.join(' '));
check('tricks on fresh lines with no key', a.onLine.length > 0);
check('tricks after letting go with no key', a.after.length > 0);
check('never the same twice running', repeat === 0, `repeats ${repeat}`);
check('none begun close to the ground', a.low.every((h) => h >= 3.4), `lowest ${Math.min(...a.low)} m`);
check('the course is the same with and without them', apart < 0.002, `${apart} m apart, ${a.path.length} and ${b.path.length} samples`);
check('no page errors', errors.length === 0, errors.join('; '));
process.exit(bad ? 1 : 0);
