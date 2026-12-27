// Diving and falling fast, the arms stay swept back along the body: no hand in
// front of the chest or reaching past the shoulders, save the one reach for a
// new line. Measured in the frame of the chest, so it holds whatever the body does.
//   node tests/dive.mjs [url] [frames-dir]
import { mkdirSync } from 'node:fs';
import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';

const url = process.argv[2] ?? 'http://localhost:5173/';
const shots = process.argv[3];
if (shots) mkdirSync(shots, { recursive: true });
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

await page.evaluate(() => {
  const g = window.__game;
  g.manual = true;
  const p = g.player, V = p.pos.constructor, Q = p.model.root.quaternion.constructor;
  const bone = (n) => p.model.bones.get(n);
  window.hands = () => {
    p.model.root.updateMatrixWorld(true);
    const chest = bone('chest'), at = chest.getWorldPosition(new V()), turn = chest.getWorldQuaternion(new Q()).invert();
    const neck = bone('neck').getWorldPosition(new V()).sub(at).applyQuaternion(turn);
    return ['L', 'R'].map((s) => {
      const h = bone(`hand${s}`).getWorldPosition(new V()).sub(at).applyQuaternion(turn);
      // (a second fist on the line itself, below the first, is holding it, not reaching)
      let held = false;
      if (p.mode === 'swing' && p.anchor) {
        const lead = bone(`hand${p.tetherHand}`).getWorldPosition(new V()), way = p.anchor.point.clone().sub(lead).normalize();
        const from = bone(`hand${s}`).getWorldPosition(new V()).sub(lead);
        held = from.addScaledVector(way, -from.dot(way)).length() < 0.22;
      }
      // up the trunk from the neck's base, and out in front of the chest
      return { side: s, held, y: +(h.y - neck.y).toFixed(2), z: +(h.z - neck.z).toFixed(2) };
    });
  };
});

const record = async (name, setups, keys, frames, line = false) => {
  const r = [];
  // (several starts where one may not serve: the samples are pooled)
  for (const setup of Array.isArray(setups[0]) ? setups : [setups]) r.push(...await page.evaluate(async ({ setup, keys, frames, line }) => {
    const g = window.__game, p = g.player, V = p.pos.constructor;
    for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Mouse0', 'KeyC', 'ControlLeft', 'Space']) g.input.simulate(k, false);
    g.step(1 / 60);
    p.teleport(new V(setup[0], setup[1], setup[2]), setup[3] ?? 0);
    g.world.solidify?.(p.pos, undefined, undefined, undefined, true);
    g.camera.snap(p);
    p.mode = 'air'; p.vel.set(0, setup[4] ?? 0, setup[5] ?? 0); p.airTime = 0.5;
    // (the down stroke being checked is the plain one, with no turn done on it)
    if (line) p.catchTrick = () => {};
    else delete p.catchTrick;
    const dive = g.settings.data.bindings.dive;
    const out = [];
    let falling = 0;
    for (let i = 0; i < frames; i++) {
      for (const [from, to, key] of keys) {
        if (i === from) g.input.simulate(key === 'dive' ? dive : key, true);
        if (i === to) g.input.simulate(key === 'dive' ? dive : key, false);
      }
      g.step(1 / 60);
      const headfirst = (p.mode === 'air' && (p.vel.y < -17 || g.input.held('dive'))) || (line && p.mode === 'swing' && p.vel.y < -7);
      falling = headfirst ? falling + 1 : 0;
      const reach = /swing_drop|catch|shot/.test(p.clipNow) || (p.mode === 'swing' && p.swingAge < 0.45);
      // (a fifth of a second to bring the arms round on the way in)
      if (falling > (line && p.mode === 'swing' ? 4 : 12) && !reach) {
        const hands = window.hands().filter((h) => !(p.mode === 'swing' && h.side === p.tetherHand));
        for (const h of hands) out.push({ i, clip: p.clipNow, mode: p.mode, ...h });
      }
      if (p.mode === 'ground') break;
    }
    return out;
  }, { setup, keys, frames, line }));
  const bad = r.filter((h) => !h.held && (h.z > 0.3 || h.y > 0.05));
  const clips = [...new Set(r.map((h) => h.clip))];
  const worst = bad.sort((a, b) => Math.max(b.z - 0.3, b.y) - Math.max(a.z - 0.3, a.y))[0];
  if (process.env.VERBOSE && bad.length) console.log(bad.sort((a, b) => a.i - b.i).map((h) => [h.i, h.side, h.clip, h.y, h.z].join(' ')).join(' | '));
  check(name, r.length > 20 && !bad.length, `${bad.length} of ${r.length} hand-frames forward${line ? ` (${r.filter((h) => h.held).length} holding the line)` : ''}; clips ${clips.join(',')}${worst ? `; worst ${JSON.stringify(worst)}` : ''}`);
};

await record('a held dive from high up', [0, 220, 0], [[10, 900, 'dive']], 200);
await record('a long fall with no key', [0, 220, 0], [], 200);
await record('a long fall going forward', [0, 220, 0, 0, 0, 12], [[0, 900, 'KeyW']], 200);
await record('dive on and off', [0, 240, 0], [[10, 50, 'dive'], [80, 130, 'dive'], [160, 900, 'dive']], 260);
await record('dive with trick presses', [0, 260, 0], [[10, 900, 'dive'], [40, 41, 'ControlLeft'], [90, 91, 'KeyA'], [92, 93, 'ControlLeft']], 240);
await record('falls after a swing', [0, 90, 0], [[0, 900, 'KeyW'], [5, 90, 'Mouse0']], 240, false);
await record('the down stroke of a swing, the free arm',
  [[0, 90, 0, 0, 0, 20], [0, 150, 0, 0, -20, 14], [-1.8, 140, 120, 0, -24, 14], [-1.8, 120, -200, 3.14159, -20, 16], [272, 130, 0, 0, -22, 14]],
  [[0, 900, 'KeyW'], [2, 900, 'Mouse0']], 300, true);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
