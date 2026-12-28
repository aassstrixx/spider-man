// node looks.mjs plan.json
// plan = { url, quality, size: [w,h], out, shots: [{ file, view, cond, style, set }] }
// view = name in VIEWS, "hero", "fly" (played: off the start roof and into a swing, the game's
// own camera), or [x,y,z, tx,ty,tz]; set = overrides of the look's switches
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/opt/node-tools/node_modules/playwright');

const VIEWS = {
  square: [6, 2.6, 118, -4, 16, -40],
  crowd: [24, 28, 150, -12, 22, -60],
  street: [250, 2.4, 251, 90, 9, 248],
  avenue: [268, 4, 330, 272, 16, 120],
  river: [-1720, 16, 180, -1300, 60, -140],
  towers: [-30, 4, -930, -135, 130, -1020],
};
const plan = JSON.parse(readFileSync(process.argv[2]));
const [W, H] = plan.size ?? [960, 540];
mkdirSync(plan.out, { recursive: true });
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(600000);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !m.text().includes('GPU stall'))) errors.push(`${m.type()}: ${m.text().slice(0, 3000)}`); });
let t0 = Date.now();
await page.goto(plan.url ?? 'http://localhost:5401/');
await page.waitForSelector('#btn-play', { timeout: 600000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');
await page.evaluate((q) => { const g = window.__game; window.__start = g.player.pos.clone(); g.settings.set('quality', q); document.querySelector('#ui').style.display = 'none'; }, plan.quality ?? 'medium');
console.log('loaded', ((Date.now() - t0) / 1000).toFixed(1), 's');
const statsFile = `${plan.out}/stats.json`;
const stats = existsSync(statsFile) ? JSON.parse(readFileSync(statsFile)) : {};

for (const shot of plan.shots) {
  t0 = Date.now();
  const [time, weather] = shot.cond.split('/');
  await page.evaluate(async ({ time, weather, style, set, hour }) => {
    const g = window.__game;
    g.settings.set('comic', style);
    if (set) { const { look, publishLook } = await import('/src/render/look.ts'); Object.assign(look, set); publishLook(); g.applyLook(); }
    g.sky.setTime(time); g.sky.setWeather(weather);
    for (let i = 0; i < 20; i++) g.sky.advance(0.25);
    if (hour !== undefined) { g.sky.hour = hour; g.sky.apply(); }
  }, { time, weather, style: shot.style, set: shot.set, hour: shot.hour });
  const view = typeof shot.view === 'string' && !['hero', 'fly'].includes(shot.view) ? VIEWS[shot.view] : shot.view;
  // hold: the very same frame again (traffic, people and camera untouched), only the look changes
  if (shot.hold) await page.evaluate(() => { const g = window.__game, c = g.camera.camera; g.env.update(window.__focus, c.position); if (g.post.mirrors) g.post.mirrors.haveProbe = false; g.render(); });
  else if (view === 'fly') await page.evaluate(({ frames }) => {
    const g = window.__game, p = g.player, V = p.pos.constructor;
    p.teleport(new V(...window.__start.toArray()), 0);
    g.camera.snap(p);
    g.world.prewarm(p.pos, g.camera.camera);
    const run = (n, keys) => {
      for (const k of keys) g.input.simulate(k, true);
      for (let i = 0; i < n; i++) g.step(1 / 60);
      for (const k of keys) g.input.simulate(k, false);
    };
    run(72, ['KeyW', 'ShiftLeft']);
    for (let i = 0; i < 2; i++) { run(54, ['KeyW', 'Mouse0']); run(15, ['KeyW']); }
    run(frames, ['KeyW', 'Mouse0']);
    window.__focus = p.pos.clone();
    g.env.update(p.pos, g.camera.camera.position);
    g.post.uniforms.uStreak.value = 0;
    g.post.uniforms.uDanger.value = 0;
    if (g.post.mirrors) g.post.mirrors.haveProbe = false;
    g.render();
  }, { frames: shot.frames ?? 34 });
  else await page.evaluate(({ view, hero }) => {
    const g = window.__game, p = g.player, V = p.pos.constructor, cam = g.camera.camera;
    let at, to, fov = 62;
    if (view === 'hero') {
      // (by default the hero stands where the game begins, on a roof)
      const spot = hero?.at ?? window.__start.toArray();
      p.teleport(new V(...spot), hero?.yaw ?? 0);
      const eye = new V(...spot);
      g.world.prewarm(eye, cam);
      for (let i = 0; i < 90; i++) g.step(1 / 60);
      const chest = p.chest;
      const a = hero?.angle ?? 0.55, d = hero?.dist ?? 2.3;
      at = [chest.x + Math.sin(a) * d, chest.y + 0.25, chest.z + Math.cos(a) * d];
      to = [chest.x, chest.y - 0.12, chest.z];
      fov = 46;
    } else {
      at = view.slice(0, 3); to = view.slice(3, 6);
      const back = new V(...at).sub(new V(...to)).setY(0).normalize();
      p.teleport(new V(at[0] + back.x * 30, 200, at[2] + back.z * 30), 0);
    }
    const eye = new V(...at);
    window.__focus = view === 'hero' ? p.pos.clone() : eye;
    cam.position.set(...at);
    cam.lookAt(new V(...to));
    cam.fov = fov;
    cam.updateProjectionMatrix();
    g.world.prewarm(eye, cam);
    for (let i = 0; i < 40; i++) g.world.update(0.05, view === 'hero' ? p.pos : eye, cam);
    for (let i = 0; i < 40; i++) g.life.update(0.1, eye, cam);
    g.env.update(view === 'hero' ? p.pos : eye, cam.position);
    g.post.uniforms.uStreak.value = 0;
    g.post.uniforms.uDanger.value = 0;
    if (g.post.mirrors) g.post.mirrors.haveProbe = false;
    g.render();
  }, { view, hero: shot.hero });

  for (let i = 0; i < 3; i++) await page.evaluate(() => new Promise((done) => { window.__game.render(); requestAnimationFrame(() => requestAnimationFrame(done)); }));
  const stat = await page.evaluate(() => {
    const g = window.__game, r = g.renderer;
    r.info.autoReset = false; r.info.reset();
    g.render();
    const out = { calls: r.info.render.calls, triangles: r.info.render.triangles, textures: r.info.memory.textures, programs: r.info.programs.length, post: g.post.stats?.() };
    r.info.autoReset = true;
    return out;
  });
  const file = `${plan.out}/${shot.file}.png`;
  await page.screenshot({ path: file });
  stats[shot.file] = stat;
  writeFileSync(statsFile, JSON.stringify(stats, null, 1));
  console.log(file, stat.calls, stat.triangles, ((Date.now() - t0) / 1000).toFixed(1), 's');
}
if (errors.length) console.log([...new Set(errors)].slice(0, 8).join('\n'));
await b.close();
