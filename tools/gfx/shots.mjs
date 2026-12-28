// node shots.mjs url outdir quality cond[,cond...] view[,view...] [WxH]
// cond = time/weather, e.g. day/clear,night/rain ; view = a name from VIEWS or "all"
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/opt/node-tools/node_modules/playwright');
// camera position, look-at point
const VIEWS = {
  square: [6, 2.6, 118, -4, 16, -40],             // street level in the square
  crowd: [24, 28, 150, -12, 22, -60],             // the screens from above the crowd
  street: [250, 2.4, 251, 90, 9, 248],            // a cross street, pavement and road
  avenue: [268, 4, 330, 272, 16, 120],            // a wide avenue
  road: [262, 6, 215, 274, 0, 180],               // close on the asphalt
  river: [-1720, 16, 180, -1300, 60, -140],        // the Hudson with the bank mirrored
  towers: [-30, 4, -930, -135, 130, -1020],       // glass towers from below
  roof: [40, 184, -12, 5, 120, 220],              // over the roofs from the start
  skyline: [-1900, 180, 900, -300, 120, -300],    // the island from across the water
  canyon: [272, 60, -120, 268, 45, -420],         // down an avenue between the towers
};
const [url, out, quality, conds, views, size = '960x540'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const [W, H] = size.split('x').map(Number);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: W, height: H } });
page.setDefaultTimeout(600000);
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text().slice(0, 1500)}`); });
let t0 = Date.now();
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 600000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');
await page.evaluate((q) => {
  const g = window.__game;
  document.querySelector('#ui').style.display = 'none';
  g.settings.set('quality', q);
}, quality);
console.log('loaded', ((Date.now() - t0) / 1000).toFixed(1), 's');
const stats = existsSync(`${out}/stats.json`) ? JSON.parse(readFileSync(`${out}/stats.json`)) : {};
for (const cond of conds.split(',')) {
  const [time, weather] = cond.split('/');
  await page.evaluate(({ time, weather }) => {
    const g = window.__game;
    g.sky.setTime(time); g.sky.setWeather(weather);
    for (let i = 0; i < 20; i++) g.sky.advance(0.25);
  }, { time, weather });
  for (const name of views === 'all' ? Object.keys(VIEWS) : views.split(',')) {
    t0 = Date.now();
    const v = VIEWS[name] ?? name.split(':')[1].split('/').map(Number);
    const tag = name.split(':')[0];
    await page.evaluate(({ at, to }) => {
      const g = window.__game, p = g.player, V = p.pos.constructor, cam = g.camera.camera;
      // the hero stands well behind the camera
      const back = new V(...at).sub(new V(...to)).setY(0).normalize();
      p.teleport(new V(at[0] + back.x * 30, 200, at[2] + back.z * 30), 0);
      const eye = new V(...at);
      cam.position.set(...at);
      cam.lookAt(new V(...to));
      cam.fov = 62;
      cam.updateProjectionMatrix();
      g.world.prewarm(eye, cam);
      for (let i = 0; i < 40; i++) g.world.update(0.05, eye, cam);
      for (let i = 0; i < 40; i++) g.life.update(0.1, eye, cam);
      g.env.update(eye, cam.position);
      if (g.post.mirrors) g.post.mirrors.haveProbe = false;
      g.render();
    }, { at: v.slice(0, 3), to: v.slice(3, 6) });
    // a few frames apart, as in play: queries answer and the mirrors take turns
    for (let i = 0; i < 3; i++) await page.evaluate(() => new Promise((done) => { window.__game.render(); requestAnimationFrame(() => requestAnimationFrame(done)); }));
    const stat = await page.evaluate(() => {
      const g = window.__game, r = g.renderer;
      r.info.autoReset = false; r.info.reset();
      g.render();
      const out = { calls: r.info.render.calls, triangles: r.info.render.triangles, textures: r.info.memory.textures, geometries: r.info.memory.geometries, programs: r.info.programs.length, post: g.post.stats?.() };
      r.info.autoReset = true;
      return out;
    });
    const file = `${out}/${tag}_${time}_${weather}.png`;
    await page.screenshot({ path: file });
    stats[`${tag}_${time}_${weather}_${quality}`] = stat;
    console.log(file, JSON.stringify(stat), ((Date.now() - t0) / 1000).toFixed(1), 's');
  }
}
writeFileSync(`${out}/stats.json`, JSON.stringify(stats, null, 1));
if (errors.length) console.log(errors.slice(0, 12).join('\n'));
await b.close();
