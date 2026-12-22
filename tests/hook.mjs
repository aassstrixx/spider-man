// Holding the hook button must give a line. Presses it from many places and
// states and counts how often a line holds; where nothing at all is in reach the
// crosshair must say so.
// Usage: node tests/hook.mjs [url]   (a dev or preview server must be running)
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

const result = await page.evaluate(() => {
  const g = window.__game, p = g.player, cam = g.camera, V = p.pos.constructor;
  let seed = 11;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  g.step(1 / 60);
  const boxes = g.world.city.sectors.flatMap((s) => s.boxes).filter((b) => b.w > 8 && b.d > 8 && Math.abs(b.x) < 700 && Math.abs(b.x) > 80);
  const box = () => boxes[Math.floor(rand() * boxes.length)];
  const down = (x, z, from = 500) => g.physics.raycast(new V(x, from, z), new V(0, -1, 0), from + 5)?.point.y ?? 0;
  const free = (at) => !g.physics.inside(at.clone().setY(at.y + 1));

  /** is there anything at all a line could reasonably take */
  const reachable = () => {
    const c = p.chest;
    for (let i = 0; i < 36; i++) for (const el of [0.12, 0.3, 0.55, 0.85, 1.15, 1.4]) {
      const a = (i / 36) * Math.PI * 2;
      const h = g.physics.raycast(c, new V(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)), 95);
      if (h && h.distance > 8 && h.normal.y < 0.9 && h.point.y - c.y > 4) return true;
    }
    return false;
  };

  const reset = () => {
    g.begin(false);
    for (const code of ['KeyW', 'KeyA', 'KeyD', 'Mouse0', 'Mouse2', 'Space', 'ShiftLeft', 'ControlLeft']) g.input.simulate(code, false);
  };
  const at = (pos, yaw, mode = 'ground') => {
    p.teleport(pos, yaw);
    p.mode = mode;
    g.physics.step();
    cam.snap(p);
    cam.pitch = -0.6 + rand() * 1.0;
    cam.idle = 0;
    g.step(1 / 60);
  };

  const street = () => {
    for (;;) {
      const b = box(), pos = new V(b.x + (rand() < 0.5 ? -1 : 1) * (b.w / 2 + 2 + rand() * 9), 0, b.z + (rand() - 0.5) * b.d);
      pos.y = down(pos.x, pos.z, 3) + 0.05;
      if (free(pos)) return pos;
    }
  };
  const states = {
    'street': () => at(street(), rand() * 6.28),
    'against a wall': () => { const b = box(); at(new V(b.x - b.w / 2 - 0.7, 0.1, b.z + (rand() - 0.5) * b.d * 0.6), Math.PI / 2); },
    'rooftop': () => { const b = box(), x = b.x + (rand() - 0.5) * b.w * 0.6, z = b.z + (rand() - 0.5) * b.d * 0.6; at(new V(x, down(x, z) + 0.05, z), rand() * 6.28); },
    'in the air': () => { const pos = street(); pos.y = 6 + rand() * 45; at(pos, rand() * 6.28, 'air'); },
    'high above': () => { const pos = street(); pos.y = 110 + rand() * 90; at(pos, rand() * 6.28, 'air'); },
    'just landed': () => { const pos = street(); pos.y += 16; at(pos, rand() * 6.28, 'air'); p.vel.set(rand() * 8, -20, rand() * 8); for (let i = 0; i < 90 && p.mode !== 'ground'; i++) g.step(1 / 60); },
    'mid trick': () => { const pos = street(); pos.y = 25 + rand() * 20; at(pos, rand() * 6.28, 'air'); p.vel.set(0, 6, 0); g.input.simulate('KeyR', true); g.step(1 / 60); g.input.simulate('KeyR', false); for (let i = 0; i < 10; i++) g.step(1 / 60); },
    'quick tap': () => { const pos = street(); pos.y = 8 + rand() * 30; at(pos, rand() * 6.28, 'air'); },
    'running': () => { at(street(), rand() * 6.28); g.input.simulate('KeyW', true); g.input.simulate('ShiftLeft', true); for (let i = 0; i < 25; i++) g.step(1 / 60); g.input.simulate('ShiftLeft', false); },
  };

  const out = {};
  for (const [name, setup] of Object.entries(states)) {
    const r = out[name] = { tries: 0, hooked: 0, nothingThere: 0, markedNothing: 0, failed: 0 };
    for (let n = 0; n < 24; n++) {
      reset();
      setup();
      const could = reachable();
      if (!could) r.nothingThere++;
      r.tries++;
      g.input.simulate('Mouse0', true);
      if (name === 'quick tap') g.input.simulate('Mouse0', false);
      let run = 0, best = 0, marked = false;
      for (let i = 0; i < 90; i++) {
        g.step(1 / 60);
        run = p.mode === 'swing' && p.anchor ? run + 1 : 0;
        best = Math.max(best, run);
        marked ||= !!p.noHook;
        if (best >= (name === 'quick tap' ? 6 : 20)) break;
      }
      if (best >= (name === 'quick tap' ? 6 : 20)) r.hooked++;
      else if (!could) { if (marked) r.markedNothing++; }
      else r.failed++;
    }
  }
  return out;
});

console.table(result);
const sum = (k) => Object.values(result).reduce((a, r) => a + r[k], 0);
const reach = sum('tries') - sum('nothingThere');
const rate = 1 - sum('failed') / Math.max(1, reach);
console.log(`line held in ${reach - sum('failed')}/${reach} presses with something in reach (${(rate * 100).toFixed(1)} %); ${sum('nothingThere')} had nothing in reach, ${sum('markedNothing')} of the unhooked ones were marked`);
console.log(errors.length ? errors.slice(0, 4) : 'no page errors');
await browser.close();
process.exit(rate >= 0.97 && !errors.length ? 0 : 1);
