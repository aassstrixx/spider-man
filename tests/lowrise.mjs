// Flight where the buildings are low: the hook button held for a minute across
// Harlem, Inwood and the Brooklyn water front, and half a minute over the open
// park. He must get on, stay off the street, throw no stub of a line (short ones
// are for low buildings only, never under 12 m) and never be drawn into a wall.
// Usage: node tests/lowrise.mjs [url]   (a dev server must be running)
//   RUNS=harlem,park  only those   SECONDS=20  shorter   LOG=1  what happened
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.setDefaultTimeout(0);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');
await page.evaluate(() => { const g = window.__game; g.life.update = () => {}; g.ui.update = () => {}; });

const runs = [
  { name: 'harlem', x: -80, z: -7240, seconds: 60, low: true },
  { name: 'inwood', x: -1040, z: -11080, seconds: 60, low: true },
  { name: 'east', x: 400, z: -6040, seconds: 60, low: true },
  { name: 'park', x: 400, z: -1800, seconds: 30, low: false },
].filter((r) => !process.env.RUNS || process.env.RUNS.split(',').includes(r.name));

let failed = 0;
const check = (name, ok, note = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${note}`); if (!ok) failed++; };

for (const run of runs) {
  const r = await page.evaluate(async ({ run, seconds, log, trace }) => {
    const g = window.__game, p = g.player, V = p.pos.constructor;
    const city = await import('/src/world/city/data.ts');
    let rs = 1234;
    Math.random = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
    g.begin(false);
    g.step(1 / 60);
    g.world.pin(run.x, run.z, 260);
    // a street near the spot with a long way ahead, and the way down it
    let start = null, yaw = 0, best = 0;
    for (let k = 0; k < 1800 && best < 420; k++) {
      const a = k * 2.4, d = Math.sqrt(k % 900) * 6;
      const x = run.x + Math.cos(a) * d, z = run.z + Math.sin(a) * d;
      // (on a street; where no roadway is surveyed, any open ground)
      if (run.low && k < 900 && !city.onRoadway(x, z)) continue;
      if (!g.world.dry(x, z) || (g.physics.raycast(new V(x, 60, z), new V(0, -1, 0), 61)?.distance ?? 60) < 59) continue;
      for (const way of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const far = g.physics.raycast(new V(x, 14, z), new V(Math.sin(way), 0, Math.cos(way)), 420)?.distance ?? 420;
        if (far > best) { best = far; start = [x, z]; yaw = way; }
      }
    }
    // standing in the street; then the button is held and never let go
    p.teleport(new V(start[0], 0.3, start[1]), yaw);
    g.camera.snap(p);
    g.step(1 / 60);
    // (the park has nothing to jump up to from the grass: he comes into it flying)
    if (!run.low) { p.teleport(new V(start[0], 24, start[1]), yaw); p.mode = 'air'; p.airTime = 0.5; p.vel.set(Math.sin(yaw) * 22, 0, Math.cos(yaw) * 22); g.camera.snap(p); }
    g.input.simulate('KeyW', true);
    g.input.simulate('Mouse0', true);

    const dt = 1 / 60, down = new V(0, -1, 0);
    const out = {
      frames: 0, street: 0, roof: 0, streetTouches: 0, lines: [], kinds: {}, walls: 0, hardWalls: 0, inside: 0, stalls: 0, progress: 0, path: 0,
      speed: 0, heights: [], modes: {}, clips: {}, maxStep: 0, splash: 0, events: [], started: start.map(Math.round), yaw, ahead: Math.round(best),
    };
    const count = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
    const history = [];
    let anchor = null, wallQuiet = 1, onStreet = false, prevMode = p.mode, window3 = 0, kind = '';
    const from = p.pos.clone(), prev = p.pos.clone(), prevVel = p.vel.clone();
    let way = yaw;
    for (let i = 0; i < seconds * 60; i++) {
      // turned round before the edge of the city
      const ahead = new V(p.pos.x + Math.sin(way) * 120, 0, p.pos.z + Math.cos(way) * 120);
      if (!g.world.dry(ahead.x, ahead.z) && run.low) way += dt * 1.2;
      g.camera.yaw = way;
      g.camera.pitch = 0.12;
      prevVel.copy(p.vel);
      g.step(dt);
      out.frames++;
      // the last second or so, told with anything that goes wrong
      if (i % 5 === 0) { history.push(`${p.mode}${p.anchor?.kind ? `/${p.anchor.kind}` : ''} y ${p.pos.y.toFixed(1)} v ${Math.hypot(p.vel.x, p.vel.z).toFixed(0)},${p.vel.y.toFixed(0)}${p.action ? ` ${p.action.name}` : ''}`); if (history.length > 12) history.shift(); }
      const floor = g.physics.raycast(p.pos.clone().add(new V(0, 0.6, 0)), down, 600);
      const clear = floor ? floor.distance - 0.6 : p.pos.y;
      const level = p.pos.y - clear;
      if (trace && i >= trace[0] * 60 && i <= trace[1] * 60 && i % 3 === 0) {
        const a = p.anchor;
        out.events.push(`. ${(i / 60).toFixed(2)} ${p.mode}/${a?.kind ?? ''} at ${p.pos.x.toFixed(1)},${p.pos.y.toFixed(1)},${p.pos.z.toFixed(1)} v ${p.vel.x.toFixed(1)},${p.vel.y.toFixed(1)},${p.vel.z.toFixed(1)} ${a ? `bite ${a.point.x.toFixed(0)},${a.point.y.toFixed(0)},${a.point.z.toFixed(0)} len ${a.length.toFixed(1)}/${a.target.toFixed(1)}` : ''} clear ${clear.toFixed(1)} yaw ${way.toFixed(2)} ${p.action?.name ?? ''}`);
      }
      const feet = p.mode === 'ground' || clear < 0.3;
      const street = feet && level < 1.5;
      if (street && i > 60) { out.street++; if (!onStreet) { out.streetTouches++; out.events.push(`t=${(i / 60).toFixed(1)} street, was ${prevMode}, at ${p.pos.x.toFixed(0)},${p.pos.z.toFixed(0)} v=${Math.hypot(prevVel.x, prevVel.z).toFixed(0)},${prevVel.y.toFixed(0)}\n       ${history.join(' | ')}`); } }
      else if (feet) out.roof++;
      onStreet = street;
      count(out.modes, p.mode === 'swing' ? (p.anchor?.kind ?? 'swing') : p.mode);
      count(out.clips, p.clipNow);
      out.heights.push(clear);
      if (p.mode === 'swing' && p.anchor && p.anchor !== anchor) {
        anchor = p.anchor;
        kind = anchor.kind ?? 'swing';
        count(out.kinds, kind);
        const chest = p.chest;
        out.lines.push(chest.distanceTo(anchor.point));
        if (anchor.twin) out.lines.push(chest.distanceTo(anchor.twin.point));
        out.events.push(`t=${(i / 60).toFixed(1)} ${kind} ${chest.distanceTo(anchor.point).toFixed(0)} m, spot ${anchor.point.y.toFixed(0)} up, chest ${chest.y.toFixed(0)}, over ${clear.toFixed(0)}, v ${p.speed.toFixed(0)}`);
      }
      if (p.mode !== 'swing') anchor = null;
      if (p.mode === 'glide' && prevMode !== 'glide') count(out.kinds, 'glide');
      if (p.mode === 'ground' && prevMode !== 'ground' && level >= 1.5) count(out.kinds, 'roof');
      // a wall within reach of the body
      wallQuiet += dt;
      let touch = null;
      for (const h of [0.35, 1.3]) {
        for (let k = 0; k < 8 && !touch; k++) {
          const dir = new V(Math.sin(k * Math.PI / 4), 0, Math.cos(k * Math.PI / 4));
          let hit = g.physics.raycast(p.pos.clone().add(new V(0, h, 0)), dir, 0.6);
          // (posts and rails are passed by in flight: they are no wall)
          if (hit && g.physics.thin.has(hit.collider.handle)) hit = null;
          // (a parapet or a chimney vaulted on a roof is not a wall)
          if (hit && Math.abs(hit.normal.y) < 0.35 && g.physics.raycast(p.pos.clone().add(new V(0, 2.4, 0)), dir, 0.8)) touch = hit;
        }
        if (touch) break;
      }
      if (p.mode === 'wall' || p.mode === 'wallrun') touch = touch ?? { normal: p.wallNormal };
      if (touch) {
        if (wallQuiet > 0.35) {
          out.walls++;
          const into = -(prevVel.x * touch.normal.x + prevVel.z * touch.normal.z);
          if (into > 9) out.hardWalls++;
          out.events.push(`t=${(i / 60).toFixed(1)} wall into ${into.toFixed(1)} mode ${p.mode} was ${prevMode}/${kind} y ${p.pos.y.toFixed(1)} at ${p.pos.x.toFixed(0)},${p.pos.z.toFixed(0)}\n       ${history.join(' | ')}`);
        }
        wallQuiet = 0;
      }
      if (g.physics.inside(p.chest)) out.inside++;
      // (the way flown, not how far he got: a turn back at the river is no stall)
      window3 += Math.min(p.pos.distanceTo(prev), 8);
      if (i % 180 === 179) {
        if (window3 < 30) { out.stalls++; out.events.push(`t=${(i / 60).toFixed(1)} stalled, mode ${p.mode} at ${p.pos.x.toFixed(0)},${p.pos.y.toFixed(0)},${p.pos.z.toFixed(0)}\n       ${history.join(' | ')}`); }
        window3 = 0;
      }
      const step = p.pos.distanceTo(prev);
      if (step < 8) { out.path += step; out.speed += p.speed; } else out.splash++;
      if (i > 30) out.maxStep = Math.max(out.maxStep, p.vel.distanceTo(prevVel));
      prev.copy(p.pos);
      prevMode = p.mode;
    }
    out.progress = (p.pos.x - from.x) * Math.sin(yaw) + (p.pos.z - from.z) * Math.cos(yaw);
    g.input.simulate('KeyW', false);
    g.input.simulate('Mouse0', false);
    g.step(dt);
    out.heights.sort((a, b) => a - b);
    out.heights = [0.1, 0.5, 0.9].map((q) => Math.round(out.heights[Math.floor(q * (out.heights.length - 1))]));
    out.lines.sort((a, b) => a - b);
    out.lines = { n: out.lines.length, min: Math.round(out.lines[0] ?? 0), mid: Math.round(out.lines[out.lines.length >> 1] ?? 0), max: Math.round(out.lines.at(-1) ?? 0) };
    if (!log) out.events = [];
    return out;
  }, { run, seconds: Number(process.env.SECONDS) || run.seconds, log: !!process.env.LOG || !!process.env.TRACE, trace: process.env.TRACE ? process.env.TRACE.split(',').map(Number) : null });

  const share = (n) => +((100 * n) / r.frames).toFixed(1);
  console.log(`== ${run.name} from ${r.started} (${r.ahead} m clear ahead): ${Math.round(r.progress)} m forward, ${Math.round(r.path)} m flown, mean ${(r.speed / r.frames).toFixed(1)} m/s`);
  console.log(`   lines ${r.lines.n} (${r.lines.min}/${r.lines.mid}/${r.lines.max} m)  moves ${JSON.stringify(r.kinds)}  time ${JSON.stringify(Object.fromEntries(Object.entries(r.modes).map(([k, v]) => [k, `${share(v)}%`])))}`);
  console.log(`   height over what is below ${r.heights.join('/')} m  street ${share(r.street)}% (${r.streetTouches} touches)  roofs ${share(r.roof)}%  walls ${r.walls} (${r.hardWalls} hard)  biggest step of velocity ${r.maxStep.toFixed(1)}`);
  for (const e of r.events.filter((e) => !process.env.TRACE || e[0] === '.').slice(0, process.env.TRACE ? 200 : 40)) console.log(`     ${e}`);
  const seconds = r.frames / 60;
  check(`${run.name}: keeps moving on`, r.path > seconds * 13 && r.stalls === 0, `${Math.round(r.path)} m, ${r.stalls} stalls`);
  check(`${run.name}: off the street`, share(r.street) < 3, `${share(r.street)}%`);
  check(`${run.name}: no stub lines`, !r.lines.n || r.lines.min >= 12, `${r.lines.min} m at least`);
  check(`${run.name}: not drawn into walls`, r.hardWalls === 0 && r.inside === 0 && r.walls <= Math.ceil(seconds / 20), `${r.walls} contacts, ${r.hardWalls} hard, ${r.inside} frames inside`);
}
check('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
