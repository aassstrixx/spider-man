// Two faults the hook button once had, checked beside many facades at height:
//   - it reeled the hero in to what he aimed at instead of swinging him;
//   - boxed in by a wall it threw no line, and the hero hopped up off thin air.
// Usage: node tests/hookfaults.mjs [url]   (a dev or preview server must be running)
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
  const g = window.__game, p = g.player, V = p.pos.constructor;
  g.step(1 / 60);
  let s = 7; const rand = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const spots = [];
  for (let tries = 0; tries < 6000 && spots.length < 150; tries++) {
    const from = new V((rand() - 0.5) * 900, 14 + rand() * 90, (rand() - 0.5) * 900);
    if (g.physics.inside(from) || Math.abs(from.x) < 90) continue;
    const a = Math.floor(rand() * 4) * Math.PI / 2;
    const d = new V(Math.sin(a), 0, Math.cos(a));
    const hit = g.physics.raycast(from, d, 30);
    if (!hit || Math.abs(hit.normal.y) > 0.2 || hit.distance < 6) continue;
    spots.push({ wall: hit.point.toArray(), n: hit.normal.toArray() });
  }
  const out = { total: 0, noAttach: 0, short: 0, hop: 0, pulled: 0, samples: [] };
  for (const [k, spot] of spots.entries()) {
    const n = new V(...spot.n), w = new V(...spot.wall);
    const side = new V(-n.z, 0, n.x);
    const dist = 2 + rand() * 9;
    const at = w.clone().addScaledVector(n, dist); at.y = w.y - 1.3;
    g.begin(false);
    for (const c of ['Mouse0', 'KeyW', 'KeyA', 'KeyD', 'Space', 'ControlLeft']) g.input.simulate(c, false);
    g.step(1 / 60);
    p.teleport(at, 0);
    p.mode = 'air';
    const kind = k % 4;
    if (kind === 0) p.vel.set(0, 0, 0);
    else if (kind === 1) p.vel.set(0, -18, 0);
    else if (kind === 2) p.vel.copy(side).multiplyScalar(18);
    else p.vel.copy(n).multiplyScalar(-10);
    p.airTime = 1;
    const look = k % 3; // at the wall up, at the wall level/down, along the wall
    const dir = look === 2 ? side : n.clone().negate();
    g.camera.yaw = Math.atan2(dir.x, dir.z);
    g.camera.pitch = look === 0 ? -0.5 : look === 1 ? 0.45 : -0.1;
    g.camera.snap(p);
    g.camera.yaw = Math.atan2(dir.x, dir.z);
    g.step(1 / 60);
    // is there anything at all to hang a long line from? (none under 30 m: there are no short swings)
    let exists = false;
    for (let i = 0; i < 72 && !exists; i++) for (const el of [0.3, 0.45, 0.6, 0.75, 0.9, 1.05, 1.2, 1.35, 1.45]) {
      const a = (i / 72) * Math.PI * 2;
      const h = g.physics.raycast(p.chest, new V(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)), 95);
      if (h && h.distance >= 31 && h.normal.y < 0.9 && h.point.y - p.chest.y >= Math.max(8, 0.42 * h.distance)) { exists = true; break; }
    }
    g.input.simulate('Mouse0', true);
    let attached = -1, lasted = 0, maxUp = 0, vyWas = p.vel.y, hopped = false, pulled = false, modes = [];
    let lenWas = null, anchorWas = null, reel = 0;
    for (let i = 0; i < 45; i++) {
      g.step(1 / 60);
      if (p.mode === 'swing') { if (attached < 0) attached = i; lasted++; }
      const dvy = p.vel.y - vyWas; vyWas = p.vel.y;
      if (p.mode !== 'swing') maxUp = Math.max(maxUp, dvy);
      if (p.mode !== 'swing' && attached < 0 && p.vel.y > 2) hopped = true;
      // (a skim or a sling is no pendulum: its line shortens because he flies along past the spot,
      // never toward it; tests/lowrise.mjs watches those)
      if (p.anchor && !p.anchor.kind && p.anchor === anchorWas) reel = Math.max(reel, (lenWas - p.anchor.length) * 60);
      anchorWas = p.anchor; lenWas = p.anchor?.length;
      if (p.anchor?.haul) pulled = true;
      if (modes.at(-1) !== p.mode) modes.push(p.mode);
    }
    // with nothing high enough for a long line he falls on, and catches as soon as something is
    let late = -1;
    for (let i = 45; attached < 0 && i < 240 && p.mode !== 'ground'; i++) {
      const vy = p.vel.y;
      g.step(1 / 60);
      if (p.mode === 'swing') late = +(i / 60).toFixed(1);
      if (p.mode !== 'swing' && late < 0 && p.vel.y > 2 && p.vel.y > vy) hopped = true;
      if (late >= 0) break;
    }
    if (attached < 0) (out.waits ||= []).push({ k, late, mode: p.mode, y: +p.pos.y.toFixed(0) });
    g.input.simulate('Mouse0', false);
    out.total++;
    if (attached < 0) { if (exists && late < 0) out.noAttach++; if (!exists) out.bare = (out.bare || 0) + 1; }
    else if (lasted < 15) out.short++;
    if (hopped) out.hop++;
    if (pulled || reel > 16) out.pulled++;
    if ((attached < 0 || lasted < 15 || hopped || pulled) && out.samples.length < 12) out.samples.push({ k, kind, look, dist: +dist.toFixed(1), y: +at.y.toFixed(0), attached, lasted, hopped, pulled, reel: +reel.toFixed(0), modes: modes.join('>') });
  }
  return out;
});
await browser.close();

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); };
check('the hook button never reels the hero in', r.pulled === 0, `${r.pulled} of ${r.total} reeled (taking in more than 16 m of line a second)`);
check('nothing lifts him without a line', r.hop === 0, `${r.hop} of ${r.total} hopped`);
check('a press beside a wall gets a line', r.noAttach <= r.total * 0.03 && r.short <= r.total * 0.03, `${r.noAttach} without a line, ${r.short} lost within a quarter second (${r.bare || 0} more had nothing 30 m off to hang from)`);
check('no page errors', !errors.length, errors.join(' | '));
if (r.waits) console.log(`presses with no long line in reach at once: ${JSON.stringify(r.waits)}`);
if (failed) console.log(JSON.stringify(r.samples));
process.exit(failed ? 1 : 0);
