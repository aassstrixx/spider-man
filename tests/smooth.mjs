// Motion must be drawn smoothly at any refresh rate: every frame moves him by the
// time that frame took, poses him afresh, and nothing about him is held over.
//   node tests/smooth.mjs [url]
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const url = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.setDefaultTimeout(0);
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');
await page.evaluate(() => { const g = window.__game; g.life.update = () => {}; g.ui.update = () => {}; g.step(1 / 60); });
let failed = 0;
const check = (name, ok, note = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${note}`); };

const r = await page.evaluate(() => {
  const g = window.__game;
  g.manual = true;
  // drive the real frame loop by hand: the browser's own callbacks are stopped
  window.requestAnimationFrame = () => 0;
  g.render = () => {};
  const p = g.player, V = p.pos.constructor;
  const bone = p.model.bones.get('upperArmL');
  const run = (name, gap, count) => {
    p.teleport(new V(0, 60, 0), 0);
    g.camera.snap(p);
    g.input.simulate('KeyW', true);
    g.manual = false;
    let now = 1e6, stood = 0, held = 0, frames = 0, worst = 0, last = 0;
    g.last = now; g.acc = 0;
    const speeds = [];
    for (let i = 0; i < count; i++) {
      if (i === 20) g.input.simulate('Mouse0', true);
      const dt = gap(i);
      const before = p.pos.clone(), pose = bone.quaternion.clone();
      now += dt;
      g.frame(now);
      frames++;
      const moved = p.pos.distanceTo(before);
      const speed = moved / (dt / 1000);
      if (i > 40) {
        if (moved < 1e-4) stood++;
        if (bone.quaternion.angleTo(pose) === 0) held++;
        if (last > 8) { const jump = Math.abs(speed - last) / last; speeds.push(jump); worst = Math.max(worst, jump); }
      }
      last = speed;
    }
    g.manual = true;
    g.input.simulate('Mouse0', false);
    g.input.simulate('KeyW', false);
    speeds.sort((a, b) => a - b);
    return { name, frames, stood, held, p99: speeds[Math.floor(speeds.length * 0.95)] ?? 0, speed: p.speed, mode: p.mode };
  };
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out = [
    run('144 Hz', () => 1000 / 144, 500),
    run('120 Hz', () => 1000 / 120, 420),
    run('60 Hz, uneven', () => 1000 / 60 + (rand() - 0.5) * 9, 240),
    run('30 Hz', () => 1000 / 30, 120),
  ];
  // every move is posed every frame, tricks and strikes included
  g.manual = true;
  let heldPose = 0, posed = 0;
  for (const clip of ['corkscrew_l', 'punch1', 'kick', 'wallflip', 'gainer']) {
    if (!p.model.has?.(clip) && !p.model.duration(clip)) continue;
    p.model.play(clip, { once: true, restart: true, fade: 0.02 });
    const bones = ['upperArmL', 'thighR', 'spine', 'foreArmR'].map((n) => p.model.bones.get(n));
    const span = Math.min(40, Math.floor(p.model.duration(clip) * 144 * 0.8));
    for (let i = 0; i < span; i++) {
      const was = bones.map((b) => b.quaternion.clone());
      p.model.update(1 / 144);
      if (i > 3) { posed++; if (bones.every((b, k) => b.quaternion.angleTo(was[k]) === 0)) { heldPose++; (window.heldAt ||= []).push(clip + ':' + i); } }
    }
  }
  return { out, heldPose, posed, at: (window.heldAt || []).slice(0, 30) };
});

for (const o of r.out) {
  check(`${o.name}: he moves every frame`, o.stood === 0, `${o.stood} still frames of ${o.frames}`);
  check(`${o.name}: speed runs on evenly`, o.p99 < 0.12, `95 in 100 frames within ${(o.p99 * 100).toFixed(1)}% of the last`);
}
check('tricks and strikes are posed every frame', r.posed > 50 && r.heldPose === 0, `${r.heldPose} held of ${r.posed} ${r.at.join(' ')}`);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
