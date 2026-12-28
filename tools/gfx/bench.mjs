// What a frame costs, pass by pass, on the level HIGH.
//   node bench.mjs URL out.json [other URL] [part,part]
// Plays into a swing off the start roof and draws it with every pass timed on its own (a pixel is
// read back around each, so that its whole work is waited for). With a second URL (a server of
// another commit) the two are drawn turn and turn about, so that whatever else the machine is
// doing falls on both alike. Parts: compare, and the trials of one setting against another in
// VARIANTS. In software (swiftshader) the milliseconds say what is heavy relative to what; they
// are not the frame times of a graphics card. Run again with the same out file to carry on.
import { createRequire } from 'node:module';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('/opt/node-tools/node_modules/playwright');

const [url, out, other, partList] = process.argv.slice(2);
const SCENES = { rain: ['night', 'rain'], day: ['day', 'clear'] };
const VARIANTS = ['facades-plain', 'mirror-35', 'mirror-off', 'probe-small', 'probe-off', 'shadow-2048', 'shadow-off', 'air-lite', 'air-off', 'ao-off', 'bloom-off', 'msaa-2', 'res-70'];
const parts = partList ? partList.split(',') : ['compare', ...VARIANTS];
const results = existsSync(out) ? JSON.parse(readFileSync(out)) : {};

const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];

async function open(at) {
  const page = await b.newPage({ viewport: { width: 960, height: 540 } });
  page.setDefaultTimeout(900000);
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(at);
  await page.waitForSelector('#btn-play', { timeout: 900000 });
  await page.evaluate(() => { window.__game.manual = true; });
  await page.click('#btn-free');
  await page.evaluate(async () => {
    const g = window.__game; window.__start = g.player.pos.clone();
    g.settings.set('quality', 'high'); g.settings.set('comic', 'light');
    document.querySelector('#ui').style.display = 'none';
    const { LEVELS } = await import('/src/render/quality.ts');
    const R = g.renderer, post = g.post, m = post.mirrors, gl = R.getContext(), px = new Uint8Array(4);
    const sync = () => {
      const was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was);
    };
    const T = {};
    const wrap = (obj, name, label, when) => {
      const f = obj[name];
      obj[name] = function (...a) {
        if (when && !when(a)) return f.apply(this, a);
        sync();
        const t = performance.now(), res = f.apply(this, a);
        sync();
        const l = typeof label === 'function' ? label() : label;
        T[l] = (T[l] ?? 0) + performance.now() - t;
        return res;
      };
    };
    wrap(m, 'capture', 'probe');
    for (const mirror of [m.ground, m.water]) wrap(mirror, 'render', 'mirror');
    wrap(R.shadowMap, 'render', 'shadow', () => R.shadowMap.autoUpdate);
    wrap(R, 'render', 'scene+shadow', (a) => a[0] === g.scene && a[1] === g.camera.camera);
    wrap(post.occlusion, 'render', 'ao');
    wrap(post.air, 'render', 'air');
    wrap(post.bloom, 'render', 'bloom');

    const undo = [];
    const set = (o, k, v) => { const was = o[k]; o[k] = v; undo.push(() => { o[k] = was; }); };
    const size = (ratio) => { R.setPixelRatio(ratio); R.setSize(innerWidth, innerHeight); post.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio)); };
    const key = g.env.key;
    const shadowSize = (n) => { key.shadow.mapSize.set(n, n); key.shadow.map?.dispose(); key.shadow.map = null; };
    const apply = {
      'facades-plain': () => {
        const plain = new Map();
        g.scene.traverse((o) => {
          const mat = o.material;
          if (!o.isMesh || Array.isArray(mat) || !String(mat?.customProgramCacheKey?.()).startsWith('facade')) return;
          let p = plain.get(mat);
          if (!p) { p = new mat.constructor({ gradientMap: mat.gradientMap, vertexColors: mat.vertexColors }); plain.set(mat, p); }
          set(o, 'material', p);
        });
      },
      'mirror-35': () => { set(m, 'level', { ...LEVELS.high.mirror, scale: 0.35, far: 450 }); m.setSize(m.w, m.h); undo.unshift(() => m.setSize(m.w, m.h)); },
      'mirror-off': () => set(m, 'level', null),
      'probe-small': () => { const was = LEVELS.high.probe; m.configure(m.level, { face: 128, width: 512, every: 3 }); undo.push(() => m.configure(m.level, was)); },
      'probe-off': () => set(m, 'probeLevel', null),
      'shadow-2048': () => { const was = key.shadow.mapSize.x; shadowSize(2048); undo.push(() => shadowSize(was)); },
      'shadow-off': () => set(key, 'castShadow', false),
      'air-lite': () => { post.air.configure(0.35, 14, 16); set(post.air, 'maxLights', 16); undo.push(() => post.air.configure(LEVELS.high.air.scale, LEVELS.high.air.steps, LEVELS.high.air.lights)); post.air.setSize(post.size.x, post.size.y); },
      'air-off': () => set(post, 'level', { ...post.level, air: null }),
      'ao-off': () => set(post, 'level', { ...post.level, aoSamples: 0 }),
      'bloom-off': () => { const tex = post.uniforms.tBloom.value; set(post.bloom, 'render', () => tex); },
      'msaa-2': () => { const was = post.target.samples; post.target.samples = 2; post.target.dispose(); undo.push(() => { post.target.samples = was; post.target.dispose(); }); },
      'res-70': () => { size(0.7); undo.push(() => size(1)); },
    };
    window.__bench = {
      apply: (name) => { while (undo.length) undo.pop()(); if (name) apply[name](); },
      frame: () => {
        for (const k in T) delete T[k];
        R.info.autoReset = false; R.info.reset();
        sync();
        const t = performance.now();
        g.render();
        sync();
        const total = performance.now() - t;
        const res = { ...T, total, calls: R.info.render.calls, tris: R.info.render.triangles };
        R.info.autoReset = true;
        res.scene = (res['scene+shadow'] ?? 0) - (res.shadow ?? 0);
        delete res['scene+shadow'];
        res.composite = total - ['probe', 'mirror', 'shadow', 'scene', 'ao', 'air', 'bloom'].reduce((s, k) => s + (res[k] ?? 0), 0);
        return res;
      },
      scene: (time, weather) => {
        const p = g.player, V = p.pos.constructor;
        g.sky.setTime(time); g.sky.setWeather(weather);
        for (let i = 0; i < 20; i++) g.sky.advance(0.25);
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
        run(34, ['KeyW', 'Mouse0']);
        g.env.update(p.pos, g.camera.camera.position);
        for (let i = 0; i < 3; i++) g.render();
      },
    };
  });
  return page;
}

const mean = (list) => Object.fromEntries(Object.keys(Object.assign({}, ...list)).map((k) => [k, Math.round(list.reduce((s, r) => s + (r[k] ?? 0), 0) / list.length)]));
const save = () => writeFileSync(out, JSON.stringify(results, null, 1));
const mine = await open(url);
const theirs = other && parts.includes('compare') && Object.keys(SCENES).some((s) => !results[s]?.compare) ? await open(other) : null;

for (const [scene, [time, weather]] of Object.entries(SCENES)) {
  results[scene] ??= {};
  const todo = parts.filter((p) => !results[scene][p] && (p !== 'compare' || theirs) && (scene === 'rain' || ['compare', 'facades-plain', 'shadow-2048', 'shadow-off', 'res-70'].includes(p)));
  if (!todo.length) continue;
  await mine.evaluate(([t, w]) => window.__bench.scene(t, w), [time, weather]);
  if (theirs) await theirs.evaluate(([t, w]) => window.__bench.scene(t, w), [time, weather]);
  for (const part of todo) {
    const a = [], c = [];
    if (part === 'compare') {
      for (let i = 0; i < 8; i++) {
        a.push(await mine.evaluate(() => window.__bench.frame()));
        c.push(await theirs.evaluate(() => window.__bench.frame()));
      }
      results[scene][part] = { new: mean(a), old: mean(c) };
    } else {
      // blocks of the usual and of the trial by turns; two frames to settle after every switch
      for (const trial of [false, true, false, true]) {
        await mine.evaluate((name) => { window.__bench.apply(name); window.__bench.frame(); window.__bench.frame(); }, trial ? part : null);
        for (let i = 0; i < 4; i++) (trial ? c : a).push(await mine.evaluate(() => window.__bench.frame()));
      }
      await mine.evaluate(() => window.__bench.apply(null));
      results[scene][part] = { usual: mean(a), trial: mean(c) };
    }
    console.log(scene, part, JSON.stringify(results[scene][part]));
    save();
  }
}
if (errors.length) console.log(errors.join('\n'));
await b.close();
