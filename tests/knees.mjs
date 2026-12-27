// On foot in the game itself: walking, running, sprinting, turning hard,
// reversing and stopping, the knees must point where their own feet point.
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const url = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.setDefaultTimeout(0);
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');

const report = await page.evaluate(async () => {
  const g = window.__game, p = g.player, m = p.model, V = p.pos.constructor;
  g.life.update = () => {}; g.ui.update = () => {}; g.render = () => {};
  // the widest flat, empty piece of ground near the middle of the town
  const DOWN = new V(0, -1, 0);
  const clear = (x, z, r) => {
    for (let a = -r; a <= r; a += 2) for (let b = -r; b <= r; b += 2) {
      const hit = g.physics.raycast(new V(x + a, 40, z + b), DOWN, 60);
      if (!hit || Math.abs(hit.point.y) > 0.4) return false;
    }
    return true;
  };
  let spawn = null;
  for (let r = 0; r < 1500 && !spawn; r += 25) {
    for (let k = 0; k < 24 && !spawn; k++) {
      const x = Math.cos((k / 24) * 6.283) * r, z = Math.sin((k / 24) * 6.283) * r;
      if (clear(x, z, 14)) spawn = new V(x, 0.3, z);
    }
  }
  const Q = m.root.quaternion.constructor;
  const knee = (side) => {
    const s = side === 'L' ? 1 : -1;
    const inv = m.root.getWorldQuaternion(new Q()).invert();
    // measured in the figure's own frame, so that leaning into a turn is not read as splay
    const at = (n) => m.worldPos(n).applyQuaternion(inv);
    const h = at(`thigh${side}`), k = at(`shin${side}`), a = at(`foot${side}`);
    const u = a.clone().sub(h).normalize();
    const out = k.clone().sub(h);
    out.addScaledVector(u, -out.dot(u));
    const flex = 180 - (h.clone().sub(k).angleTo(a.clone().sub(k)) * 180) / Math.PI;
    const across = new V(1, 0, 0).applyQuaternion(inv.clone().multiply(m.bones.get(`foot${side}`).getWorldQuaternion(new Q()))).setY(0).normalize();
    const to = out.x * across.x + out.z * across.z, fore = out.z * across.x - out.x * across.z;
    return { turn: (Math.atan2(to * s, fore) * 180) / Math.PI, flex, flat: Math.hypot(to, fore) };
  };
  const runs = [
    ['walk', 150, (i) => ({ KeyW: i < 140 })],
    ['run', 200, () => ({ KeyW: true })],
    ['run, turning', 200, (i) => ({ KeyW: true, KeyA: i % 80 < 40, KeyD: i % 80 >= 40 })],
    ['sprint', 160, () => ({ KeyW: true, ShiftLeft: true })],
    ['sprint, turning', 200, (i) => ({ KeyW: true, ShiftLeft: true, KeyA: i % 100 < 50, KeyD: i % 100 >= 50 })],
    ['reversing', 220, (i) => ({ KeyW: i % 110 < 55, KeyS: i % 110 >= 55, ShiftLeft: i > 110 })],
    ['start and stop', 240, (i) => ({ KeyW: i % 80 < 45 })],
    ['sideways', 200, (i) => ({ KeyA: i % 100 < 50, KeyD: i % 100 >= 50 })],
  ];
  const out = [];
  for (const [name, frames, keys] of runs) {
    p.teleport(spawn.clone(), 0); g.camera.snap(p);
    for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft']) g.input.simulate(k, false);
    for (let i = 0; i < 40; i++) g.step(1 / 60);
    let n = 0, sum = 0, worst = 0, at = 0, top = 0, ground = 0;
    for (let i = 0; i < frames; i++) {
      const k = keys(i);
      for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft']) g.input.simulate(code, !!k[code]);
      g.step(1 / 60);
      if (p.mode !== 'ground' || p.action?.name === 'roll' || p.action?.name === 'vault') continue;
      ground++;
      top = Math.max(top, Math.hypot(p.vel.x, p.vel.z));
      m.root.updateMatrixWorld(true);
      for (const side of ['L', 'R']) {
        const q = knee(side);
        if (q.flex < 20 || q.flat < 0.035) continue;
        n++; sum += Math.abs(q.turn);
        if (Math.abs(q.turn) > Math.abs(worst)) { worst = q.turn; at = i; }
      }
    }
    for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft']) g.input.simulate(k, false);
    out.push({ name, ground, top: +top.toFixed(1), samples: n, mean: +(sum / Math.max(1, n)).toFixed(1), worst: +worst.toFixed(0), at });
  }
  return { spawn: spawn.toArray().map((v) => Math.round(v)), out };
});
let bad = 0;
console.log('running at', report.spawn.join(', '));
for (const r of report.out) {
  const ok = r.ground > 20 && r.mean < 8 && Math.abs(r.worst) < 25;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.name.padEnd(16)} ${r.ground} frames on foot, top ${String(r.top).padStart(4)} m/s  knee off its foot: mean ${r.mean}°, worst ${r.worst}° (frame ${r.at}), ${r.samples} samples`);
}
await browser.close();
process.exit(bad ? 1 : 0);
