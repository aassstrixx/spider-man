// The line takes hold of whatever is aimed at: lamps, trees, parked and moving
// cars, a bridge cable, the statue, boats. On something that moves, the line
// goes along with it.
// Usage: node tests/grapple.mjs [url]   (a dev or preview server must be running)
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

const results = await page.evaluate(() => {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  const props = g.world.city.sectors.flatMap((s) => s.props);
  const out = [];
  // a second goes by: the held spot must have gone just as far as the thing
  const ride = (window.ride = (follow, where, bite) => {
    const start = where()?.clone(), at = new V();
    for (let i = 0; i < 60; i++) g.step(1 / 60);
    const now = where();
    if (!start || !now || !follow(at)) return {};
    return { thingMoved: +now.distanceTo(start).toFixed(2), lineMoved: +at.distanceTo(bite).toFixed(2) };
  });
  /**
   * Stand near a thing, look straight at it and take a line. `where` says where
   * the thing is now; tries several sides until the way to it is open.
   */
  const hook = (name, where, near = 2.5, far = [12, 20, 8]) => {
    let tried = 0;
    for (const dist of far) for (let k = 0; k < 8; k++) {
      const t = where();
      if (!t) break;
      const a = (k / 8) * Math.PI * 2;
      const from = new V(t.x + Math.sin(a) * dist, t.y + 5, t.z + Math.cos(a) * dist);
      if (g.physics.raycast(from, new V(0, 1, 0), 0.5)) continue;
      g.begin(false);
      p.teleport(new V(from.x, from.y - 1.3, from.z), a + Math.PI);
      p.mode = 'air';
      p.aimDir.copy(t).sub(p.chest).normalize();
      p.aimOrigin.copy(p.chest).addScaledVector(p.aimDir, -3);
      tried++;
      const aim = p.aimed();
      if (!aim || aim.point.distanceTo(t) > near) continue;
      p.fresh = true;
      const held = p.tryAttach();
      if (!held) continue;
      const bite = p.anchor.point.clone();
      const r = { name, ok: bite.distanceTo(t) <= near, off: +bite.distanceTo(t).toFixed(2), moves: !!p.anchor.follow, haul: !!p.anchor.haul };
      if (p.anchor.follow) Object.assign(r, ride(p.anchor.follow, where, bite));
      out.push(r);
      return;
    }
    out.push({ name, ok: false, tried });
  };
  const first = (kind, ok = () => true) => {
    const list = props.filter((q) => q.kind === kind && ok(q) && Math.abs(q.x) < 420 && Math.abs(q.z) < 500);
    return list.length ? list : [];
  };
  const some = (name, kind, height, near, ok) => {
    const list = first(kind, ok);
    for (const q of list.slice(0, 12)) {
      const before = out.length;
      hook(name, () => new V(q.x, q.y + height * q.sy, q.z), near, [10, 16]);
      if (out[out.length - 1].ok) return;
      if (before < list.length - 1) out.pop();
    }
    out.push({ name, ok: false, found: list.length });
  };
  some('lamp post', 'lamp', 4, 1);
  some('tree', 'tree', 4.6, 3);
  some('parked car', 'car', 1.2, 2.6);
  some('water tower', 'water', 6, 3);
  some('traffic lights and signs', 'signpost', 2, 1);

  g.begin(false);
  for (let i = 0; i < 120; i++) g.step(1 / 60);
  const cars = g.life.traffic.list.filter((c) => c.t < 1e8 && c.v > 3);
  let got = false;
  for (const c of cars.slice(0, 15)) {
    hook('moving car', () => (c.t < 1e8 ? new V(c.x, c.y + 1.2, c.z) : null), 4, [9, 14]);
    if (out[out.length - 1].ok) { got = true; break; }
    out.pop();
  }
  if (!got) out.push({ name: 'moving car', ok: false, found: cars.length });
  return out;
});

const extra = await page.evaluate(async () => {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  const out = [];
  const tryAim = (name, target, near, froms) => {
    for (const f of froms) {
      g.begin(false);
      const t = target();
      p.teleport(new V(t.x + f[0], t.y + f[1], t.z + f[2]), 0);
      p.mode = 'air';
      p.aimDir.copy(t).sub(p.chest).normalize();
      p.aimOrigin.copy(p.chest).addScaledVector(p.aimDir, -3);
      const aim = p.aimed();
      if (!aim || aim.point.distanceTo(t) > near) continue;
      p.fresh = true;
      if (!p.tryAttach()) continue;
      const r = { name, ok: true, off: +p.anchor.point.distanceTo(t).toFixed(2), moves: !!p.anchor.follow };
      if (p.anchor.follow) Object.assign(r, window.ride(p.anchor.follow, target, p.anchor.point.clone()));
      out.push(r);
      return;
    }
    out.push({ name, ok: false });
  };
  const layout = await import('/src/world/layout.ts');
  const { LIBERTY } = await import('/src/world/shores.ts');
  // the main cable of the stone bridge, at the middle of the span
  tryAim('bridge cable', () => new V(0, layout.BRIDGE_Y + 3.2, layout.BRIDGE_Z + 7.35), 0.8, [[0, 4, 12], [3, 6, 16], [0, 8, 9]]);
  tryAim('statue', () => new V(LIBERTY.x, 70, LIBERTY.z), 8, [[0, 0, 45], [45, 0, 0], [0, 10, -45]]);
  for (let i = 0; i < 60; i++) g.step(1 / 60);
  const boat = g.life.harbour.boats[0].group;
  tryAim('river steamer', () => new V(boat.position.x, boat.position.y + 4, boat.position.z), 14, [[25, 8, 0], [-25, 8, 0], [0, 14, 25], [0, 14, -25]]);
  return out;
});

let ok = true;
for (const r of [...results, ...extra]) {
  const followed = !r.moves || (r.thingMoved > 0.5 && Math.abs(r.lineMoved - r.thingMoved) < 1.2);
  const good = r.ok && followed;
  console.log(`${good ? 'ok  ' : 'FAIL'} ${r.name} ${JSON.stringify(r)}`);
  ok &&= good;
}
console.log(`${errors.length ? 'FAIL' : 'ok  '} no page errors ${errors.slice(0, 3).join('; ')}`);
console.log(ok && !errors.length ? 'all good' : 'something failed');
await browser.close();
