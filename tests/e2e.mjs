// Plays the game in headless Chromium: drives the fixed step directly, takes screenshots.
// Usage: node tests/e2e.mjs [url] [outDir]   (a dev or preview server must be running)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? 'tests/shots';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 180000 });
await page.evaluate(() => { window.__game.manual = true; });

const shot = async (name) => {
  await page.evaluate(() => window.__game.render());
  await page.screenshot({ path: `${out}/${name}.png` });
};
/** advance the simulation; keys are held for the whole span */
const run = (seconds, keys = [], render = false) => page.evaluate(({ seconds, keys, render }) => {
  const g = window.__game;
  const modes = {};
  let top = 0;
  for (const k of keys) g.input.simulate(k, true);
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    g.step(1 / 60);
    modes[g.player.mode] = (modes[g.player.mode] ?? 0) + 1;
    top = Math.max(top, g.player.speed);
    if (render && i % 20 === 0) g.render();
  }
  for (const k of keys) g.input.simulate(k, false);
  g.step(1 / 60);
  return { modes, top };
}, { seconds, keys, render });
const state = () => page.evaluate(() => {
  const g = window.__game, p = g.player;
  return { mode: p.mode, pos: p.pos.toArray().map((v) => +v.toFixed(1)), speed: +p.speed.toFixed(1), hp: g.combat.hp, energy: +g.abilities.energy.toFixed(0),
    mission: g.missions.active?.id ?? null, step: g.missions.stepIndex, enemies: g.combat.alive.length };
});

const results = [];
const check = (name, ok, info) => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${info ? JSON.stringify(info) : ''}`); };

await shot('01-title');
await page.click('#btn-free');
await run(1);
let s = await state();
check('hero stands on a high roof at the head of the square', s.mode === 'ground' && s.pos[1] > 90 && s.pos[1] < 100 && s.pos[0] > 378 && s.pos[0] < 396 && s.pos[2] < -160, s);
await shot('02-roof');

// along the roof: the parapet and the drop are straight ahead
await run(0.6, ['KeyD']);
const moved = await state();
check('running moves the hero', Math.hypot(moved.pos[0] - s.pos[0], moved.pos[2] - s.pos[2]) > 2, moved);

await run(0.1, ['Space']);
await run(0.15);
s = await state();
check('jump leaves the ground', s.mode === 'air', s);

// swing: sprint off the roof and hold the tether
await run(1.2, ['KeyW', 'ShiftLeft']);
let swingFrames = 0, top = 0, falls = 0;
for (let i = 0; i < 8; i++) {
  const r = await run(0.9, ['KeyW', 'Mouse0']);
  swingFrames += r.modes.swing ?? 0;
  top = Math.max(top, r.top);
  if (i === 1) await shot('03-swing');
  falls += (await run(0.25, ['KeyW'])).modes.ground ? 1 : 0;
}
check('tether swing engages', swingFrames > 120, { swingFrames, falls, ...(await state()) });
check('swinging builds speed', top > 22, { top: +top.toFixed(1) });

await page.evaluate(() => {
  const g = window.__game;
  // over the open river: beside a facade, Space means a wall kick instead of the wing
  g.player.pos.set(0, 120, 0);
  g.player.launch(g.player.vel.clone().set(0, 12, 20));
  g.camera.snap(g.player);
  g.camera.yaw = 0;
});
await run(0.3, ['KeyW']);
await run(0.05, ['Space']);
const glide = await run(1.5, ['KeyW']);
check('glide opens', (glide.modes.glide ?? 0) > 40, glide.modes);
await shot('04-glide');

// zip: aim at the nearest tall facade and pull in
await page.evaluate(() => { const g = window.__game; g.player.teleport(g.player.pos.clone().set(-240, 30, 0), Math.PI / 2); g.player.mode = 'air'; g.camera.snap(g.player); g.camera.pitch = 0.6; });
await run(0.05);
const zip = await run(1.2, ['Mouse2']);
check('zip pulls to a surface', !!zip.modes.zip, zip.modes);
await shot('05-zip');

// story: intro cinematic, checkpoints, chase
await page.evaluate(() => window.__game.begin(true));
await run(2.5);
await shot('06-intro');
s = await state();
check('story starts with a cutscene', s.mission === 'misprint' && s.step === 0, s);
await run(3.5);
await shot('07-intro-close');
await run(0.7);
await run(0.1, ['Space']);
await run(0.5);
s = await state();
check('cutscene ends and hands over control', s.step === 1, s);

/** fly the hero through the current waypoint */
const touch = () => page.evaluate(() => {
  const g = window.__game, st = g.missions.step, i = g.missions.sub;
  const goal = st.points[i];
  g.player.pos.copy(goal).y -= 1.3;
  g.player.vel.set(0, 0, 0);
  g.player.mode = 'air';
  g.step(1 / 60);
});
for (let i = 0; i < 3; i++) await touch();
s = await state();
check('waypoints advance to the chase', s.step === 2, s);
await run(2.5);
await shot('08-chase');
for (let i = 0; i < 60 && (await state()).step === 2; i++) {
  await page.evaluate(() => {
    const g = window.__game, q = g.missions.quarry;
    g.player.pos.copy(q.position).y -= 3;
    g.player.pos.x -= 6;
    g.player.vel.set(0, 0, 0);
    g.player.mode = 'air';
    for (let k = 0; k < 30; k++) g.step(1 / 60);
  });
}
s = await state();
check('chase can be completed', s.step === 3, s);

// combat: stand in the arena and fight with punches and the charge strike
const enterArena = () => page.evaluate(() => {
  const g = window.__game, at = g.missions.step.at;
  g.player.teleport(at.clone(), 0);
  g.camera.snap(g.player);
  g.step(1 / 60);
});
await enterArena();
await run(1.5);
await shot('09-fight');
s = await state();
check('enemies spawn in the arena', s.enemies > 0, s);

/** bot: face the nearest enemy, attack, use charge, dodge now and then */
const fight = (seconds) => page.evaluate((seconds) => {
  const g = window.__game, p = g.player;
  const tap = (code) => { g.input.simulate(code, true); g.step(1 / 60); g.input.simulate(code, false); };
  const first = g.missions.stepIndex;
  let hits = 0, frames = 0;
  for (let i = 0; i < seconds * 60 && g.missions.stepIndex === first; i++) {
    const foes = g.combat.alive;
    g.combat.hp = 100;
    if (foes.length) {
      const e = foes.reduce((a, b) => (a.pos.distanceTo(p.pos) < b.pos.distanceTo(p.pos) ? a : b));
      const d = e.pos.distanceTo(p.pos);
      if (d > 30 || Math.abs(e.pos.y - p.pos.y) > 12) { p.teleport(e.pos.clone().add({ x: 2, y: 0, z: 0 }), 0); g.camera.snap(p); }
      g.camera.yaw = Math.atan2(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
      // drones hang overhead: leave the ground to meet them, as a player would
      const high = e.pos.y - p.pos.y > 2.5 && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < 8;
      if (high && p.mode === 'ground' && i % 40 === 0) tap('Space');
      if (i % 14 === 0) { tap('KeyF'); hits++; }
      if (i % 100 === 50) { g.abilities.energy = 100; tap('KeyQ'); }
      if (i % 150 === 75) tap('KeyV');
    }
    g.step(1 / 60);
    frames++;
  }
  return { hits, frames, step: g.missions.stepIndex, alive: g.combat.alive.map((e) => `${e.type}:${Math.round(e.hp)}`) };
}, seconds);

let f = await fight(3);
await shot('10-combat');
f = await fight(90);
check('first fight can be won', f.step === 4, f);
await enterArena();
f = await fight(120);
check('second fight can be won', f.step === 5, f);
await run(1);
await shot('11-echo-intro');
await run(5);
s = await state();
check('rival cutscene leads to the boss', s.step === 6, s);
await enterArena();
await run(1.5);
await shot('12-boss');
f = await fight(180);
check('boss can be defeated', f.step === 7, f);
await run(2);
await shot('13-finale');
await run(10);
s = await state();
check('story completes', s.mission === null, s);

// side content, pause menu, quality and camouflage
await page.evaluate(() => { const g = window.__game; g.begin(false); });
await run(0.5);
await run(0.05, ['KeyC']);
await run(1);
const camo = await page.evaluate(() => ({ camo: window.__game.abilities.camo, amount: window.__game.abilities.camoAmount }));
check('camouflage engages', camo.camo && camo.amount > 0.8, camo);
await shot('14-camo');
await page.evaluate(() => window.__game.pause());
await shot('15-pause');
check('pause menu opens', await page.isVisible('#btn-resume'));
await page.click('#btn-resume');
for (const q of ['low', 'high', 'medium']) {
  await page.evaluate((q) => window.__game.settings.set('quality', q), q);
  await run(0.3);
  await shot(`16-quality-${q}`);
}
const info = await page.evaluate(() => {
  const g = window.__game;
  g.renderer.info.autoReset = false;
  g.renderer.info.reset();
  g.render();
  const r = { calls: g.renderer.info.render.calls, triangles: g.renderer.info.render.triangles };
  g.renderer.info.autoReset = true;
  return r;
});
console.log('render stats', info);

// parkour: sprint into a facade and keep running up it
await page.evaluate(() => {
  const g = window.__game, V = g.player.pos.constructor;
  g.begin(false);
  // any tall street wall with a clear approach
  const boxes = g.world.city.sectors.flatMap((c) => c.boxes).filter((b) => !b.shape && b.y0 === 0 && b.h > 30 && b.x > 80);
  let spot = null;
  for (const b of boxes) {
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const face = new V(b.x + nx * b.w / 2, 0, b.z + nz * b.d / 2);
      const into = new V(-nx, 0, -nz);
      const clear = [0.5, 1.5, 8, 16].every((y) => {
        const h = g.physics.raycast(face.clone().addScaledVector(into, -5).setY(y), into, 8);
        return h && Math.abs(h.distance - 5) < 0.3;
      });
      if (clear) { spot = { pos: face.addScaledVector(into, -4).setY(0.2), yaw: Math.atan2(-nx, -nz) }; break; }
    }
    if (spot) break;
  }
  g.player.teleport(spot.pos, spot.yaw);
  g.camera.snap(g.player);
  g.step(1 / 60);
});
const wall = await run(1.2, ['KeyW', 'ShiftLeft']);
check('sprinting into a wall runs up it', (wall.modes.wallrun ?? 0) > 20, wall.modes);
await shot('17-wallrun');

// side missions: walk up to the marker, press E, finish the rescue
const offer = await page.evaluate(() => {
  const g = window.__game;
  g.begin(false);
  g.step(1 / 60);
  return g.missions.markers.filter((m) => m.kind === 'side').length;
});
check('side missions are offered in the free city', offer >= 4, { offer });
const rescue = await page.evaluate(() => {
  const g = window.__game;
  const tap = () => { g.input.simulate('KeyE', true); g.step(1 / 60); g.input.simulate('KeyE', false); g.step(1 / 60); };
  g.missions.start('rescue');
  for (let n = 0; n < 2 && g.missions.active; n++) {
    const step = g.missions.step;
    g.player.teleport(g.missions.civilian.position.clone(), 0);
    g.step(1 / 60);
    tap();
    const carried = g.missions.isCarrying;
    g.player.teleport(step.safe.clone().setY(step.safe.y + 0.5), 0);
    for (let i = 0; i < 60; i++) g.step(1 / 60);
    if (!carried) return { carried, n };
  }
  return { done: g.missions.completed.has('rescue') };
});
check('rescue mission can be completed', rescue.done === true, rescue);

// timed courses: every ring is in open air, can be flown in order, and the best time is kept
const free = await page.evaluate(async () => {
  const g = window.__game, V = g.player.pos.constructor;
  g.begin(false);
  g.step(1 / 60);
  const ids = ['canyon', 'river', 'neon'], bad = [];
  for (const id of ids) {
    g.startCourse(id);
    const n = g.courses.state.total;
    for (let i = 0; i < n; i++) {
      const at = g.courses.state.target.clone();
      for (const [x, y, z] of [[0, 0, 0], [3, 0, 0], [-3, 0, 0], [0, 3, 0], [0, -3, 0], [0, 0, 3], [0, 0, -3]]) {
        if (g.physics.inside(at.clone().add(new V(x, y, z)))) { bad.push(`${id}:${i}`); break; }
      }
      // skip the countdown, then carry the hero through the ring
      for (let k = 0; k < 160 && g.courses.state.countdown > 0; k++) g.step(1 / 60);
      g.player.pos.copy(at).y -= 1.3;
      g.player.vel.set(0, 0, 0);
      g.player.mode = 'air';
      g.step(1 / 60);
    }
    if (!g.courses.state.finished) bad.push(`${id}: not finished`);
  }
  return { bad, saved: JSON.parse(localStorage.getItem('broken-dimension.times.v1') ?? '{}') };
});
check('course rings hang in open air and can all be flown', free.bad.length === 0, free.bad);
check('best course times are saved', ['canyon', 'river', 'neon'].every((id) => free.saved[id] > 0), free.saved);
await page.evaluate(() => window.__game.startCourse('canyon'));
await run(0.5);
const held = await state();
await run(2.5, ['KeyW']);
const gone = await state();
check('countdown holds the hero, then launches', held.speed < 0.1 && gone.speed > 5, { held: held.speed, gone: gone.speed });
await shot('18-course');
await run(0.05, ['KeyT']);
const again = await page.evaluate(() => ({ time: window.__game.courses.state.time, index: window.__game.courses.state.index, countdown: window.__game.courses.state.countdown }));
check('the course restarts at once', again.time === 0 && again.index === 0 && again.countdown > 0, again);
check('minimap and course panel are shown', await page.isVisible('.minimap') && await page.isVisible('.course'));
await page.evaluate(() => window.__game.courses.stop());

// traversal: chains of swings carry momentum down a street without sticking or entering walls
const chain = await page.evaluate(() => {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  g.begin(false);
  g.step(1 / 60);
  p.teleport(new V(160, 55, -420), 0);
  p.mode = 'air';
  p.vel.set(0, 0, 18);
  g.camera.snap(p);
  let inside = 0, still = 0, stuck = 0, swings = 0, prevMode = p.mode, top = 0, web = 0;
  const prev = p.pos.clone();
  g.input.simulate('KeyW', true);
  for (let i = 0; i < 12 * 60; i++) {
    g.camera.yaw = 0;
    g.camera.pitch = 0.12;
    g.input.simulate('Mouse0', i % 80 < 62);
    g.step(1 / 60);
    if (g.physics.inside(p.chest)) inside++;
    still = p.mode === 'swing' || p.mode === 'air' ? (p.pos.distanceTo(prev) < 0.04 ? still + 1 : 0) : 0;
    if (still > 20) stuck++;
    if (p.mode === 'swing' && prevMode !== 'swing') swings++;
    if (p.mode === 'swing' && i % 60 === 0) { g.render(); web++; }
    top = Math.max(top, p.speed);
    prevMode = p.mode;
    prev.copy(p.pos);
  }
  g.input.simulate('Mouse0', false);
  g.input.simulate('KeyW', false);
  return { dist: Math.round(p.pos.z + 420), inside, stuck, swings, top: Math.round(top), web };
});
check('chained swings travel far and stay out of walls', chain.dist > 180 && chain.inside === 0 && chain.stuck === 0 && chain.swings > 3 && chain.top > 35, chain);

// a long fall ends in a hard landing with a ring and dust, and no words on screen
const fall = await page.evaluate(() => {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  p.teleport(new V(160, 80, -240), 0);
  p.mode = 'air';
  p.vel.set(0, -45, 0);
  g.camera.snap(p);
  for (let i = 0; i < 180 && p.mode !== 'ground'; i++) g.step(1 / 60);
  g.step(1 / 60);
  g.render();
  return { mode: p.mode, words: document.querySelectorAll('.pow').length, text: /БУМ|БАЦ|ГРОХ/.test(document.body.innerText) };
});
check('hard landing shows no impact words', fall.mode === 'ground' && fall.words === 0 && !fall.text, fall);

// the comic treatment can be turned down or off
const comic = await page.evaluate(() => ['off', 'light', 'full'].map((v) => {
  window.__game.settings.set('comic', v);
  window.__game.render();
  return window.__game.post.uniforms.uComic.value;
}));
check('comic treatment follows the setting', comic[0] === 0 && comic[1] > 0 && comic[1] < comic[2], comic);

// settings: rebind a key in the pause menu and keep it after a reload
await page.evaluate(() => window.__game.pause());
await page.locator('.row', { hasText: 'Удар' }).locator('button').click();
await page.waitForTimeout(100);
await page.keyboard.press('KeyG');
await page.waitForTimeout(100);
await page.reload();
await page.waitForSelector('#btn-play', { timeout: 180000 });
const bound = await page.evaluate(() => window.__game.settings.data.bindings.attack);
check('rebound key is saved', bound === 'KeyG', { bound });

console.log(`\n${errors.length} console errors/warnings`);
for (const e of errors.slice(0, 20)) console.log('  ' + e.slice(0, 400));
await browser.close();
process.exit(results.some((r) => !r.ok) || errors.some((e) => !e.startsWith('warning')) ? 1 : 0);
