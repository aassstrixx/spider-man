// Long flights with nothing but the hook button held (the view drifts and turns,
// as a player's would), and runs straight at the boundary of the city from every
// side. Reports ground touches, hard wall hits, stalls and stuck moments per
// minute, and checks that the boundary is never crossed and nobody is moved by hand.
// Usage: node tests/longflight.mjs [url]   (a dev or preview server must be running)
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

/** one flight; runs inside the page */
function fly({ from, yaw, seconds, wander, seed }) {
  const g = window.__game, p = g.player, V = p.pos.constructor;
  const HX = 1600, HZ = 1120, LZ = 1166;
  // the boundary as the game has it: city, harbour, strait and the head of the river
  const POLY = [[-HX, -HZ], [-69.5, -HZ], [-69.5, -2350], [-330, -2460], [-330, -2760], [330, -2760], [330, -2460], [69.5, -2350], [69.5, -HZ],
    [HX, -HZ], [HX, LZ + 925], [470, LZ + 925], [470, LZ + 1425], [-470, LZ + 1425], [-470, LZ + 925], [-HX, LZ + 925]];
  const edge = (q) => {
    let best = 1e18, hit = false;
    for (let i = 0, j = POLY.length - 1; i < POLY.length; j = i++) {
      const [ax, az] = POLY[j], [bx, bz] = POLY[i], ex = bx - ax, ez = bz - az;
      const t = Math.min(1, Math.max(0, ((q.x - ax) * ex + (q.z - az) * ez) / (ex * ex + ez * ez)));
      best = Math.min(best, (q.x - ax - ex * t) ** 2 + (q.z - az - ez * t) ** 2);
      if ((bz > q.z) !== (az > q.z) && q.x < ((ax - bx) * (q.z - bz)) / (az - bz) + bx) hit = !hit;
    }
    return (hit ? 1 : -1) * Math.sqrt(best);
  };
  let s = seed;
  const rand = () => (s = (s * 48271) % 2147483647) / 2147483647;
  g.begin(false);
  for (const code of ['Mouse0', 'KeyW', 'Space']) g.input.simulate(code, false);
  g.step(1 / 60);
  p.teleport(new V(...from), yaw);
  p.mode = 'air';
  p.vel.set(Math.sin(yaw) * 16, 0, Math.cos(yaw) * 16);
  g.camera.yaw = yaw;
  g.camera.snap(p);
  g.input.simulate('Mouse0', true);
  const r = { ground: 0, hard: 0, stalls: 0, stuck: 0, inside: 0, jumps: 0, minEdge: 1e9, km: 0, swings: 0 };
  let turnAt = 6 + rand() * 6, ground = 1, wall = 1, slow = 0, still = 0, mode = p.mode, heading = yaw;
  const prev = p.pos.clone(), vel = p.vel.clone();
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) {
    const t = i * dt;
    if (wander && t > turnAt) { heading += (rand() < 0.5 ? 1 : -1) * (Math.PI / 2) * (rand() < 0.8 ? 1 : 0.4); turnAt = t + 6 + rand() * 7; }
    const d = Math.atan2(Math.sin(heading - g.camera.yaw), Math.cos(heading - g.camera.yaw));
    g.camera.yaw += Math.max(-2 * dt, Math.min(2 * dt, d));
    g.camera.pitch = 0.12;
    vel.copy(p.vel);
    g.step(dt);
    ground += dt;
    wall += dt;
    const air = p.mode !== 'ground';
    if (t > 1.5 && p.mode === 'ground') { if (ground > 1) r.ground++; ground = 0; }
    let touch = null;
    for (let k = 0; k < 8 && !touch; k++) {
      const hit = g.physics.raycast(p.chest, new V(Math.sin(k * Math.PI / 4), 0, Math.cos(k * Math.PI / 4)), 0.6);
      if (hit && Math.abs(hit.normal.y) < 0.35) touch = hit;
    }
    if (touch) { if (wall > 0.5 && -(vel.x * touch.normal.x + vel.z * touch.normal.z) > 9) r.hard++; wall = 0; }
    slow = air && Math.hypot(p.vel.x, p.vel.z) < 5 ? slow + dt : 0;
    if (slow > 1 && slow - dt <= 1) r.stalls++;
    still = air && p.pos.distanceTo(prev) < 0.05 ? still + 1 : 0;
    if (still === 30) r.stuck++;
    if (g.physics.inside(p.chest)) r.inside++;
    const step = p.pos.distanceTo(prev);
    if (step > 3) { r.jumps++; r.where ??= { t: +t.toFixed(2), mode: p.mode, was: mode, step: +step.toFixed(1), from: prev.toArray().map(Math.round), to: p.pos.toArray().map(Math.round) }; }
    else r.km += step / 1000;
    r.minEdge = Math.min(r.minEdge, edge(p.pos));
    if (p.mode === 'swing' && mode !== 'swing') r.swings++;
    mode = p.mode;
    prev.copy(p.pos);
  }
  g.input.simulate('Mouse0', false);
  g.step(dt);
  return r;
}

const add = (into, r) => { for (const k of ['ground', 'hard', 'stalls', 'stuck', 'inside', 'jumps', 'km', 'swings']) into[k] = (into[k] ?? 0) + r[k]; into.minEdge = Math.min(into.minEdge ?? 1e9, r.minEdge); };

// long flights over different districts, the view turning every so often
const starts = [
  [[-400, 60, -640], 0], [[-880, 55, 80], Math.PI / 2], [[-1280, 60, 560], Math.PI], [[400, 60, 40], 0],
  [[880, 55, -560], -Math.PI / 2], [[1280, 60, 480], Math.PI], [[-240, 50, 400], -Math.PI / 2], [[640, 60, 800], Math.PI / 2],
];
const long = {};
for (let i = 0; i < starts.length; i++) add(long, await page.evaluate(fly, { from: starts[i][0], yaw: starts[i][1], seconds: 60, wander: true, seed: 101 + i * 977 }));
const minutes = starts.length;
const per = (v) => +(v / minutes).toFixed(2);
console.log(`held-button flights: ${minutes} min, ${long.km.toFixed(1)} km, ${long.swings} lines`);
console.table({ 'per minute': { groundTouches: per(long.ground), hardWallHits: per(long.hard), stalls: per(long.stalls), stuck: per(long.stuck), framesInside: per(long.inside), movedByHand: per(long.jumps) } });

// straight at the boundary: every side, low and high
const edges = {};
for (const [x, z, yaw] of [[-1450, 80, -Math.PI / 2], [1450, -240, Math.PI / 2], [-640, -980, Math.PI], [640, -980, Math.PI], [-640, 1040, 0], [368, 1330, 0], [1520, 1040, Math.PI / 4], [-1520, -1040, -Math.PI * 0.75], [0, 1060, 0], [0, -980, Math.PI], [1500, 1700, Math.PI / 2], [-1500, 1800, -Math.PI / 2], [-800, 1980, 0], [900, 1980, 0], [0, 2490, 0], [0, -2660, Math.PI], [380, 2400, Math.PI / 2]]) {
  for (const y of [14, 60, 190]) {
    const r = await page.evaluate(fly, { from: [x, y, z], yaw, seconds: 14, wander: false, seed: 7 });
    if (r.minEdge < -0.5 || r.jumps) console.log('  from', x, y, z, JSON.stringify({ minEdge: +r.minEdge.toFixed(1), jumps: r.jumps, where: r.where }));
    add(edges, r);
  }
}
console.log(`boundary runs: 51, nearest approach ${edges.minEdge.toFixed(1)} m inside, moved by hand ${edges.jumps}, stuck ${edges.stuck}`);
console.log(edges.minEdge > -0.5 ? 'ok   the boundary is never crossed' : 'FAIL the boundary was crossed');
console.log(errors.length ? `FAIL page errors: ${errors.join('; ')}` : 'ok   no page errors');
await browser.close();
