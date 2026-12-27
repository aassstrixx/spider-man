// No aim assist onto walls: what is marked lies under the crosshair, the hook
// button bites exactly there, and the zip button goes there and nowhere else.
// Usage: node tests/noassist.mjs [url]   (a dev or preview server must be running)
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
  g.life.update = () => {};
  let seed = 23;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  g.step(1 / 60);
  const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Mouse0', 'Mouse2', 'Space', 'ShiftLeft', 'ControlLeft'];
  const reset = () => { g.begin(false); for (const c of keys) g.input.simulate(c, false); g.step(1 / 60); };
  /** how far a point lies from the line of sight */
  const off = (point) => {
    const d = p.aimDir.clone().normalize(), to = point.clone().sub(p.aimOrigin);
    return to.addScaledVector(d, -to.dot(d)).length();
  };
  const down = new V(0, -1, 0);
  /** how far a point is from the nearest edge of the floor it is on or under, sideways and up */
  const out = { looks: 0, marked: 0, worst: 0, strayed: [], hooks: 0, bit: 0, biteWorst: 0, zips: 0, zipWorst: 0, zipMoved: 0 };
  for (let n = 0; n < 500 && (out.hooks < 60 || out.zips < 60); n++) {
    reset();
    const at = new V((rand() - 0.5) * 900, 0, (rand() - 0.5) * 900);
    at.y = rand() < 0.4 ? 0.1 : 4 + rand() * 60;
    if (Math.abs(at.x) < 90 || g.physics.inside(at.clone().setY(at.y + 1))) continue;
    p.teleport(at, rand() * 6.28);
    g.world.solidify?.(at, undefined, undefined, undefined, true);
    if (at.y > 1) p.mode = 'air';
    g.physics.step();
    // look at something: walls mostly, a little up
    const az = rand() * 6.28, el = -0.2 + rand() * 0.9;
    cam.yaw = az; cam.pitch = -el; cam.idle = 0;
    for (let k = 0; k < 20; k++) cam.update(1 / 30, p);
    g.step(1 / 60);
    cam.idle = 0;
    out.looks++;
    // (judge by the very view the press will be read with)
    p.aimDir.copy(cam.forward);
    p.aimOrigin.copy(cam.camera.position);
    const aim = p.aimed();
    const spot = p.perchAim ?? null;
    if (aim) {
      out.marked++;
      const miss = off(aim.point);
      out.worst = Math.max(out.worst, miss);
      if (miss > 1.3) out.strayed.push(+miss.toFixed(2));
    }
    if (n % 2) {
      const swingable = !!aim && p.swingable(aim);
      if (!swingable) continue;
      const want = aim.point.clone();
      out.hooks++;
      g.input.simulate('Mouse0', true); g.step(1 / 60);
      if (p.anchor) {
        // (by angle: the view drifts a hair between the look and the press, far off that is metres)
        const miss = p.anchor.point.distanceTo(want) / Math.max(1, want.distanceTo(p.aimOrigin));
        out.biteWorst = Math.max(out.biteWorst, miss);
        if (miss < 0.035) out.bit++;
      }
      g.input.simulate('Mouse0', false);
    } else if (p.findSpot ? spot : aim) {
      const want = p.findSpot ? spot.bite.clone() : aim.point.clone();
      out.zips++;
      if (p.findSpot) {
        // the point-zip marker: only practically under the crosshair
        const miss = off(want) / Math.max(1, want.distanceTo(p.aimOrigin));
        out.zipWorst = Math.max(out.zipWorst, miss);
        continue;
      }
      g.input.simulate('Mouse2', true); g.step(1 / 60); g.input.simulate('Mouse2', false);
      if (p.mode !== 'zip') continue;
      const miss = p.zipPoint.distanceTo(want) / Math.max(1, want.distanceTo(p.aimOrigin));
      out.zipWorst = Math.max(out.zipWorst, miss);
      // (a ceiling is taken 2 m under the spot, a wall a step out from it)
      if (p.zipTarget.distanceTo(p.zipPoint) > 2.1) out.zipMoved++;
    }
  }
  out.point = !!p.findSpot;
  return out;
});

await browser.close();
console.log(JSON.stringify(r));
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${detail}`); if (!ok) failed++; };
check('the mark is under the crosshair', r.marked > 50 && !r.strayed.length, `${r.marked} marked, ${r.worst.toFixed(2)} m off at most`);
check('the hook bites where it was aimed', r.hooks >= 12 && r.bit === r.hooks, `${r.bit}/${r.hooks}, ${r.biteWorst.toFixed(3)} rad at most`);
if (r.point) check('the zip mark settles only under the crosshair', r.zips >= 30 && r.zipWorst < 0.036, `${r.zips} marks, ${r.zipWorst.toFixed(3)} rad at most`);
else check('the zip goes to the spot aimed at', r.zips >= 30 && r.zipWorst < 0.035 && !r.zipMoved, `${r.zips} pulls, ${r.zipWorst.toFixed(3)} rad, ${r.zipMoved} moved`);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
process.exit(failed ? 1 : 0);
