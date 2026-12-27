// Crouching on a spot and the tricks done on demand: the stunt key sits him down
// on a roof edge and holds him there, a landing by an edge settles him, moving or
// jumping gets him up; held in the air it turns one trick after another, chosen
// by the direction held, and gives way near the ground.
// Usage: node tests/perch.mjs [url]   (a dev or preview server must be running)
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
  g.life.update = () => {};
  let seed = 11;
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  g.step(1 / 60);
  const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Mouse0', 'Mouse2', 'Space', 'ShiftLeft', 'ControlLeft', 'KeyX'];
  const reset = () => { g.begin(false); for (const c of keys) g.input.simulate(c, false); g.step(1 / 60); };
  const run = (seconds, each) => { for (let i = 0; i < seconds * 60; i++) { g.step(1 / 60); each?.(); } };
  const tap = (code) => { g.input.simulate(code, true); g.step(1 / 60); g.input.simulate(code, false); };
  const down = new V(0, -1, 0);

  /** a flat roof edge: a point just inside it and the way out over the drop */
  const edge = () => {
    for (let tries = 0; tries < 3000; tries++) {
      const x = (rand() - 0.5) * 900, z = (rand() - 0.5) * 900;
      const top = g.physics.raycast(new V(x, 400, z), down, 420);
      if (!top || top.point.y < 8 || top.normal.y < 0.99) continue;
      const a = Math.floor(rand() * 4) * Math.PI / 2, out = new V(Math.sin(a), 0, Math.cos(a));
      let on = 0, off = 14;
      const floor = (d) => !!g.physics.raycast(top.point.clone().addScaledVector(out, d).setY(top.point.y + 0.6), down, 1.3);
      if (floor(off)) continue;
      for (let i = 0; i < 12; i++) { const m = (on + off) / 2; if (floor(m)) on = m; else off = m; }
      if (on < 1.5) continue;
      const lip = top.point.clone().addScaledVector(out, on);
      if (g.physics.inside(lip.clone().addScaledVector(out, -0.6).setY(lip.y + 1))) continue;
      return { lip, out };
    }
    return null;
  };

  const out = { sits: 0, sat: 0, stayed: 0, lipMax: 0, inside: 0, poses: {}, rose: 0, leapt: 0, lands: 0, settled: 0, errors: 0 };
  for (let n = 0; n < 30; n++) {
    reset();
    const e = edge();
    if (!e) break;
    const at = e.lip.clone().addScaledVector(e.out, -0.9);
    p.teleport(at, Math.atan2(e.out.x, e.out.z));
    run(0.4);
    if (p.mode !== 'ground') continue;
    out.sits++;
    tap('KeyX');
    run(0.5);
    if (!p.hold) continue;
    out.sat++;
    const spot = p.hold.stand.clone();
    // (a fitting on the roof is sat on where it is; only a ledge must be at the edge)
    if (p.hold.kind === 'ledge') {
      // a drop within arm's length, on one side or another
      const drop = (r) => [...Array(16).keys()].some((k) => !g.physics.raycast(p.pos.clone().add(new V(Math.sin(k * Math.PI / 8) * r, 0.6, Math.cos(k * Math.PI / 8) * r)), down, 1.3));
      out.lipMax = Math.max(out.lipMax, [0.3, 0.45, 0.6].find(drop) ?? 0.9);
    }
    run(12, () => { if (p.clipNow) out.poses[p.clipNow] = (out.poses[p.clipNow] ?? 0) + 1; });
    if (p.hold && p.pos.distanceTo(spot) < 0.05) out.stayed++;
    if (g.physics.inside(p.pos.clone().setY(p.pos.y + 0.6))) out.inside++;
    if (n % 2) {
      // walk off it, back onto the roof
      g.camera.yaw = Math.atan2(-e.out.x, -e.out.z);
      g.input.simulate('KeyW', true); run(0.6); g.input.simulate('KeyW', false);
      if (!p.hold && p.mode === 'ground' && p.pos.distanceTo(spot) > 0.5) out.rose++;
    } else {
      g.camera.yaw = Math.atan2(e.out.x, e.out.z);
      tap('Space'); run(0.35);
      if (!p.hold && p.mode === 'air' && p.pos.clone().sub(spot).dot(e.out) > 1) out.leapt++;
    }
  }
  // coming down beside an edge, he settles on it
  for (let n = 0; n < 20; n++) {
    reset();
    const e = edge();
    if (!e) break;
    p.teleport(e.lip.clone().addScaledVector(e.out, -0.6).setY(e.lip.y + 2.5), Math.atan2(e.out.x, e.out.z));
    p.mode = 'air'; p.vel.set(0, 0, 0);
    out.lands++;
    run(2.2);
    if (p.hold) out.settled++;
  }

  // ---- the called tricks
  const stunt = { flights: 0, started: 0, chain: 0, names: {}, byHeld: {}, endedSafe: 0, nearGround: 0, drift: 0 };
  const dirs = [[], ['KeyW'], ['KeyS'], ['KeyA'], ['KeyD']];
  for (let n = 0; n < 20; n++) {
    reset();
    const dir = dirs[n % 5];
    let at = null;
    for (let t = 0; t < 200 && !at; t++) {
      const c = new V((rand() - 0.5) * 700, 130, (rand() - 0.5) * 700);
      g.world.solidify?.(c, undefined, undefined, undefined, true);
      if (Math.abs(c.x) > 100 && !g.physics.inside(c) && !g.physics.raycast(c, down, 25)) at = c;
    }
    p.teleport(at, rand() * 6.28);
    g.camera.yaw = p.yaw;
    p.mode = 'air'; p.vel.set(Math.sin(p.yaw) * 8, 6, Math.cos(p.yaw) * 8);
    run(0.3);
    stunt.flights++;
    for (const k of dir) g.input.simulate(k, true);
    g.input.simulate('KeyX', true);
    const seen = new Set();
    let low = 0;
    const flat0 = Math.hypot(p.vel.x, p.vel.z);
    for (let i = 0; i < 600 && p.mode !== 'ground' && p.mode !== 'wall'; i++) {
      g.step(1 / 60);
      const a = p.action;
      if (a && p.called) {
        seen.add(a.name);
        (stunt.byHeld[dir[0] ?? 'none'] ??= new Set()).add(a.name);
        if (p.clearance(0.5) < 1.5 && a.t / a.dur < 0.7) low++;
      }
      if (i === 90) stunt.drift = Math.max(stunt.drift, Math.hypot(p.vel.x, p.vel.z) - flat0);
    }
    if (seen.size) stunt.started++;
    else (stunt.none ??= []).push({ n, mode: p.mode, clip: p.clipNow, y: Math.round(p.pos.y), air: +(low).toFixed(0) });
    stunt.chain = Math.max(stunt.chain, p.stunts, seen.size);
    for (const s of seen) stunt.names[s] = (stunt.names[s] ?? 0) + 1;
    if (!low) stunt.endedSafe++;
    stunt.nearGround += low;
  }
  for (const k in stunt.byHeld) stunt.byHeld[k] = [...stunt.byHeld[k]];
  return { out, stunt };
});

await browser.close();
const { out, stunt } = r;
console.log(JSON.stringify(r, null, 1));
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${detail}`); if (!ok) failed++; };
check('the stunt key sits him on a roof edge', out.sits >= 20 && out.sat >= out.sits - 1, `${out.sat}/${out.sits}`);
check('he is at the very edge', out.lipMax <= 0.6, `${out.lipMax.toFixed(2)} m at most`);
check('he stays put, outside the walls', out.stayed >= out.sat - 1 && !out.inside, `${out.stayed}/${out.sat}, ${out.inside} inside`);
check('he shifts between crouches', Object.keys(out.poses).filter((k) => k.startsWith('perch')).length >= 2, Object.keys(out.poses).join(' '));
check('moving or jumping gets him off', out.rose + out.leapt >= out.sat - 2, `${out.rose} walked, ${out.leapt} leapt`);
check('a landing by an edge settles him', out.settled >= out.lands * 0.8, `${out.settled}/${out.lands}`);
check('held in the air it does tricks', stunt.started === stunt.flights, `${stunt.started}/${stunt.flights}`);
check('one after another', stunt.chain >= 3, `${stunt.chain} in one fall`);
check('each direction its own', Object.keys(stunt.byHeld).length === 5 && Object.keys(stunt.names).length >= 8, `${Object.keys(stunt.names).length} different`);
check('the direction keys do not steer while it is held', stunt.drift < 1, `${stunt.drift.toFixed(2)} m/s`);
check('none still turning at the ground', stunt.endedSafe === stunt.flights, `${stunt.nearGround} frames`);
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
process.exit(failed ? 1 : 0);
