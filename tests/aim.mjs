// The line must bite exactly where the crosshair is. Aims the camera at many
// spots (high, low, side walls, far and near), throws a line (swing and zip) and
// measures how far the anchor and the drawn end are from the spot.
// Usage: node tests/aim.mjs [url]   (a dev or preview server must be running)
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
  let seed = 7;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  g.step(1 / 60);
  const start = new V().copy(g.world.city.start);
  const boxes = g.world.city.sectors.flatMap((s) => s.boxes).filter((b) => b.w > 8 && b.d > 8);

  /** turn the camera until the centre of the view passes through `target` */
  const aimAt = (target) => {
    cam.snap(p);
    for (let i = 0; i < 90; i++) {
      const to = target.clone().sub(cam.camera.position).normalize();
      const have = cam.forward;
      let dy = Math.atan2(to.x, to.z) - Math.atan2(have.x, have.z);
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      cam.yaw += dy * 0.6;
      cam.pitch += (Math.asin(have.y) - Math.asin(to.y)) * 0.6;
      cam.idle = 0;
      cam.update(1 / 30, p);
      if (i > 30 && to.angleTo(cam.forward) < 1e-4) break;
    }
  };

  /** the nearest thing along a line: walls and ledges, or a slender thing (pole, tree, cable, car) within throwing range */
  const first = (from, dir, max) => {
    const a = g.physics.raycast(from, dir, max), b = g.world.grapple.raycast(from, dir, Math.min(a ? a.distance : max, 115));
    return b ?? a;
  };

  /** what the crosshair is really on, worked out independently of the game */
  const underCrosshair = () => {
    const o = cam.camera.position.clone(), d = cam.forward, chest = p.chest;
    const from = o.clone().addScaledVector(d, Math.max(0, chest.clone().sub(o).dot(d)));
    g.world.solidify(p.pos, p.vel, o, d);
    const seen = first(from, d, 450);
    if (!seen) return null;
    const to = seen.point.clone().sub(chest), len = to.length();
    const way = g.physics.raycast(chest, to.normalize(), len - 0.05);
    return way && way.point.distanceTo(seen.point) > 0.3 ? { hit: way, blocked: true } : { hit: seen, blocked: false };
  };

  /** can a line from here swing him from that spot */
  const swings = (hit) => {
    const c = p.chest, rise = hit.point.y - c.y;
    return rise >= 6.3 && rise >= 0.27 * hit.point.distanceTo(c) && !(hit.normal.y > 0.9 && hit.collider !== undefined);
  };

  const r = { swing: [], zip: [], moved: [], strand: [], blocked: 0, auto: 0, autoTried: 0, low: 0, side: 0, high: 0, markers: 0 };
  let tries = 0;
  while ((r.swing.length < 80 || r.zip.length < 40) && tries++ < 2000) {
    const zip = r.swing.length >= 80 || (r.zip.length < 40 && tries % 3 === 0);
    g.begin(false);
    for (const code of ['Mouse0', 'Mouse2', 'KeyW']) g.input.simulate(code, false);
    // somewhere beside a building, in the street or in the air
    const b = boxes[Math.floor(rand() * boxes.length)];
    const pos = new V(b.x - b.w / 2 - 6 - rand() * 10, rand() < 0.4 ? 0.3 : 6 + rand() * 40, b.z + (rand() - 0.5) * b.d);
    if (g.physics.inside(pos.clone().setY(pos.y + 1)) || Math.abs(pos.x) < 75) continue;
    p.teleport(pos, rand() * Math.PI * 2);
    if (pos.y > 1) p.mode = 'air';
    g.physics.step();
    // a spot on some surface within reach of the hand
    const az = rand() * Math.PI * 2, el = -0.15 + rand() * 1.1;
    const dir = new V(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const t = g.physics.raycast(p.chest, dir, 85);
    if (!t || t.distance < 5 || Math.abs(t.normal.y) > 0.5) continue;
    aimAt(t.point);
    const want = underCrosshair();
    if (!want) continue;
    const dist = want.hit.point.distanceTo(p.chest);
    if (dist < 3.5 || dist > 94 || (want.hit.normal.y > 0.7 && want.hit.point.y < p.pos.y + 0.6)) continue;
    // the hook button swings, so it takes the aimed spot only when that stands well above;
    // the zip button takes the spot its marker shows
    if (!zip && !swings(want.hit)) continue;
    const expected = want.hit.point.clone();
    if (zip) {
      g.step(1 / 60);
      if (!p.perchAim) continue;
      expected.copy(p.perchAim.bite);
    }
    g.input.simulate(zip ? 'Mouse2' : 'Mouse0', true);
    g.step(1 / 60);
    const got = zip ? p.zipPoint : p.anchor?.point;
    if (!got) { (zip ? r.zip : r.swing).push(999); continue; }
    (zip ? r.zip : r.swing).push(got.distanceTo(expected));
    if (want.blocked) r.blocked++;
    if (expected.y < p.pos.y + 4) r.low++;
    else if (expected.y > p.pos.y + 20) r.high++;
    if (Math.abs(Math.atan2(Math.sin(az - p.yaw), Math.cos(az - p.yaw))) > 1) r.side++;
    // the end of the drawn line, and whether it stays put while the hero moves
    let strand = 0, moved = 0;
    for (let i = 0; i < 20 && (zip ? p.mode === 'zip' : p.mode === 'swing'); i++) {
      g.step(1 / 60);
      const now = zip ? p.zipPoint : p.anchor?.point;
      if (!now || (zip ? p.mode !== 'zip' : p.mode !== 'swing')) break;
      moved = Math.max(moved, now.distanceTo(expected));
      for (const line of g.fx.strands.live) if (line) strand = Math.max(strand, line.u.uP.value.at(-1).distanceTo(expected));
    }
    r.moved.push(moved);
    r.strand.push(strand);
  }

  // something between the hand and what the camera sees: the line takes the thing in the way
  const inWay = [];
  for (let i = 0; i < 6000 && inWay.length < 8; i++) {
    g.begin(false);
    for (const code of ['Mouse0', 'Mouse2']) g.input.simulate(code, false);
    const b = boxes[Math.floor(rand() * boxes.length)];
    // close beside a facade, where the camera can see past edges the hand cannot
    const pos = new V(b.x - b.w / 2 - 0.6 - rand() * 3, 4 + rand() * 30, b.z + (rand() < 0.5 ? -1 : 1) * (b.d / 2 + rand() * 4 - 1.5));
    if (Math.abs(pos.x) < 75 || g.physics.inside(pos.clone().setY(pos.y + 1))) continue;
    p.teleport(pos, rand() * Math.PI * 2);
    p.mode = 'air';
    g.physics.step();
    cam.snap(p);
    cam.pitch = -0.5 + rand() * 0.6;
    cam.idle = 0;
    for (let k = 0; k < 8; k++) cam.update(1 / 30, p);
    const want = underCrosshair();
    if (!want || !want.blocked) continue;
    const d = want.hit.point.distanceTo(p.chest);
    // (nearer than this the hero is there at once and lets the line go in the same step)
    if (d < 4.5 || d > 94 || !swings(want.hit)) continue;
    g.input.simulate('Mouse0', true);
    g.step(1 / 60);
    inWay.push(p.anchor ? p.anchor.point.distanceTo(want.hit.point) : 999);
  }

  // open sky: the game picks a spot itself so that holding still keeps the hero going
  for (let i = 0; i < 20; i++) {
    g.begin(false);
    for (const code of ['Mouse0', 'Mouse2']) g.input.simulate(code, false);
    p.teleport(start.clone().setY(start.y + 2), rand() * Math.PI * 2);
    cam.snap(p);
    cam.pitch = -1.1;
    cam.idle = 0;
    for (let k = 0; k < 20; k++) cam.update(1 / 30, p);
    if (underCrosshair()) continue;
    r.autoTried++;
    g.input.simulate('Mouse0', true);
    g.step(1 / 60);
    if (p.anchor) r.auto++;
    if (p.aimState === 'far') r.markers++;
  }
  const stats = (list) => ({ n: list.length, max: +Math.max(0, ...list).toFixed(3), over5cm: list.filter((d) => d > 0.05).length });
  return { handBlocked: stats(inWay), swing: stats(r.swing), zip: stats(r.zip), anchorAfter: stats(r.moved), drawnEnd: stats(r.strand), low: r.low, high: r.high, side: r.side, sky: `${r.auto}/${r.autoTried}`, skyMarkedOutOfRange: r.markers };
});

console.log(result);
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
check('swing lines bite within 5 cm of the crosshair', result.swing.n >= 60 && result.swing.over5cm === 0);
check('zip lines bite within 5 cm of the crosshair', result.zip.n >= 30 && result.zip.over5cm === 0);
check('with the hand blocked, the line bites what is in the way', result.handBlocked.n > 0 && result.handBlocked.over5cm === 0);
check('the anchor stays on that spot', result.anchorAfter.over5cm === 0);
check('the drawn line ends on that spot', result.drawnEnd.over5cm === 0);
check('aiming at open sky still finds somewhere to hang', Number(result.sky.split('/')[0]) > 0);
check('no page errors', errors.length === 0);
if (errors.length) console.log(errors.slice(0, 4));
await browser.close();
process.exit(failed ? 1 : 0);
