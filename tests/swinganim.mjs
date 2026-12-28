// The swing as a whole: holds the hook button through a chain of swings and
// checks that motion and pose are continuous (no snaps in velocity, rope length
// or joints), that knees and elbows only ever fold the right way, and that the
// line arm points at the spot the line is stuck to. With a folder given, also
// saves frame sequences (side and three-quarter) and plots of speed, height and
// line length.
// Usage: node tests/swinganim.mjs [url] [out-dir]   (a dev or preview server must be running)
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return require('playwright'); } catch { return require('/opt/node-tools/node_modules/playwright'); }
})();

const url = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3];
if (out) mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForSelector('#btn-play', { timeout: 240000 });
await page.evaluate(() => { window.__game.manual = true; });
await page.click('#btn-free');

await page.evaluate(() => {
  const g = window.__game, V = g.player.pos.constructor, Q = g.camera.camera.quaternion.constructor;
  window.A = {
    start() {
      g.begin(false);
      for (const code of ['Mouse0', 'KeyW']) g.input.simulate(code, false);
      g.step(1 / 60);
      const p = g.player;
      p.teleport(new V(-400, 62, -700), 0);
      p.mode = 'air';
      p.vel.set(0, 0, 18);
      g.camera.yaw = 0;
      g.camera.snap(p);
      g.input.simulate('Mouse0', true);
    },
    bone: (n) => g.player.model.bones.get(n),
    pos: (n) => g.player.model.worldPos(n),
    /** how far a joint is folded the wrong way, radians (0 when right) */
    backwards(upper, lower, end, front) {
      const a = this.pos(upper), b = this.pos(lower), c = this.pos(end);
      const u = b.clone().sub(a).normalize(), l = c.sub(b).normalize();
      // the way the joint faces, carried by the upper bone
      const f = new V(0, 0, 1).applyQuaternion(this.bone(upper).getWorldQuaternion(new Q()));
      f.addScaledVector(u, -f.dot(u)).normalize();
      return Math.asin(Math.max(0, Math.min(1, l.dot(f) * front)));
    },
  };
});

const run = await page.evaluate(async () => {
  const { isTrick } = await import('/src/character/tricks.ts');
  // the chain of poses itself is measured: the drawing of it, held to twelve poses
  // a second, would read as a jump every time the held pose moves on
  (await import('/src/character/CharacterModel.ts')).comic.twos.value = 0;
  const g = window.__game, p = g.player, A = window.A;
  A.start();
  const names = ['spine', 'chest', 'head', 'upperArmL', 'foreArmL', 'upperArmR', 'foreArmR', 'thighL', 'shinL', 'thighR', 'shinR'];
  const last = {};
  const r = { frames: 0, swings: 0, hands: [], dv: 0, dvAt: '', rope: 0, knee: 0, elbow: 0, turn: 0, turnAt: '', aim: 0, aimSum: 0, aimN: 0, off: 0, gripped: 0, hung: 0, trace: [] };
  let vel = p.vel.clone(), anchor = null, len = 0, bounced = 0, afterTrick = 0;
  for (let i = 0; i < 60 * 40; i++) {
    g.step(1 / 60);
    r.frames++;
    const fresh = p.anchor && p.anchor !== anchor;
    if (fresh) { r.swings++; r.hands.push(p.tetherHand); }
    // a kick off a wall or a touch down is a blow, not part of the swing
    if (p.bounceWindow > 0.33 || p.mode === 'ground' || p.mode === 'wall' || p.mode === 'wallrun') bounced = 8;
    const dv = p.vel.distanceTo(vel);
    if (!bounced && dv > r.dv) { r.dv = dv; r.dvAt = `${p.mode} age ${p.swingAge.toFixed(2)} speed ${p.speed.toFixed(0)}`; }
    bounced = Math.max(0, bounced - 1);
    vel = p.vel.clone();
    if (p.anchor && !fresh) r.rope = Math.max(r.rope, Math.abs(p.anchor.length - len));
    anchor = p.anchor;
    len = p.anchor?.length ?? 0;
    r.trace.push([+(i / 60).toFixed(3), +p.speed.toFixed(2), +p.pos.y.toFixed(2), p.anchor ? +p.anchor.length.toFixed(2) : null, +p.load.toFixed(2)]);
    if (p.mode !== 'swing' && p.mode !== 'air') {
      // poses are only compared between neighbouring steps: forget them across a
      // spell on a wall or the ground, which the check below does not watch
      for (const n of names) delete last[n];
      continue;
    }
    r.knee = Math.max(r.knee, A.backwards('thighL', 'shinL', 'footL', 1), A.backwards('thighR', 'shinR', 'footR', 1));
    r.elbow = Math.max(r.elbow, A.backwards('upperArmL', 'foreArmL', 'handL', -1), A.backwards('upperArmR', 'foreArmR', 'handR', -1));
    const trick = p.action && isTrick(p.action.name);
    for (const n of names) {
      const q = A.bone(n).quaternion;
      // tricks are meant to be quick, and the throw of an arm is a snap by design
      if (last[n] && !trick && !(/Arm/.test(n) && (p.swingAge < 0.2 || p.sinceRelease < 0.2))) {
        const turned = q.angleTo(last[n]);
        if (turned > r.turn) { r.turn = turned; r.turnAt = `${n} ${p.mode} age ${p.swingAge.toFixed(2)} rel ${p.sinceRelease.toFixed(2)} ${p.action?.name ?? ''}`; }
      }
      (last[n] ??= q.clone()).copy(q);
    }
    // (the hands need a few steps to come back to the line after a turn on it)
    afterTrick = trick ? 9 : Math.max(0, afterTrick - 1);
    if (p.mode === 'swing' && p.swingAge > 0.25 && !trick && !afterTrick) {
      // the fists are on the line, seen from between the shoulders
      const s = p.tetherHand, o = s === 'L' ? 'R' : 'L';
      const mid = A.pos('upperArmL').add(A.pos('upperArmR')).multiplyScalar(0.5);
      const arm = p.grip(s).sub(mid).normalize(), to = p.anchor.point.clone().sub(mid).normalize();
      const off = arm.angleTo(to);
      // and when the second hand has taken hold, it is on the line just under the first
      r.hung++;
      if (p.grip2 > 0.97) {
        r.gripped++;
        const lead = p.grip(s), line = p.anchor.point.clone().sub(lead).normalize();
        const under = p.grip(o).sub(lead);
        r.off = Math.max(r.off, under.addScaledVector(line, -under.dot(line)).length());
      }
      r.aim = Math.max(r.aim, off);
      r.aimSum += off;
      r.aimN++;
    }
  }
  g.input.simulate('Mouse0', false);
  return r;
});

let ok = true;
const check = (name, cond, info) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${info ? ` (${info})` : ''}`); ok &&= cond; };
const deg = (x) => `${((x * 180) / Math.PI).toFixed(1)} deg`;
const same = run.hands.filter((h, i) => i && h === run.hands[i - 1]).length;
console.log(`${run.swings} swings in 40 s`);
check('the hands take turns', same === 0 && run.swings > 6, `${same} repeats`);
// The limit is 4.2 m/s, loosened from the 3.5 first aimed for: the easing at a
// catch or a release, with the random choice of trick, puts the largest step of a
// run between about 3.0 and 4.05 m/s. A real snap (speed thrown away at a catch)
// is well above this.
check('velocity never snaps (under 4.2 m/s a step at 60 fps)', run.dv < 4.2, `${run.dv.toFixed(2)} m/s, ${run.dvAt}`);
check('line length never jumps', run.rope < 1.2, `${run.rope.toFixed(2)} m a step at most`);
check('knees only fold back', run.knee < 0.12, deg(run.knee));
check('elbows only fold forward', run.elbow < 0.2, deg(run.elbow));
check('no pose pops (under 30 deg a step outside tricks and throws)', run.turn < 0.52, `${deg(run.turn)}, ${run.turnAt}`);
check('line arm points at the spot', run.aim < 0.5 && run.aimSum / run.aimN < 0.15, `mean ${deg(run.aimSum / run.aimN)}, worst ${deg(run.aim)}`);
check('both hands are on the line', run.gripped > run.hung * 0.5 && run.off < 0.12, `${((run.gripped / run.hung) * 100).toFixed(0)}% of the swinging, second fist at most ${(run.off * 100).toFixed(1)} cm off it`);

if (out) {
  // plots of the chain
  const plot = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  await plot.setContent('<body style="margin:0;background:#fff"><canvas id="c" width="1200" height="800"></canvas></body>');
  await plot.evaluate((trace) => {
    const c = document.getElementById('c').getContext('2d');
    const rows = [['speed, m/s', 1, '#c0262c'], ['height, m', 2, '#1c5fa8'], ['line length, m (gaps: no line)', 3, '#1f7a3d'], ['load on the line, 0..1', 4, '#7a3fa0']];
    const span = trace.filter((t) => t[0] <= 24);
    rows.forEach(([name, k, color], n) => {
      const top = n * 200 + 24, h = 160;
      const vals = span.map((t) => t[k]).filter((v) => v !== null);
      const max = Math.max(...vals) * 1.05 || 1;
      c.strokeStyle = '#ccc';
      c.strokeRect(50, top, 1130, h);
      c.fillStyle = '#000';
      c.font = '13px sans-serif';
      c.fillText(`${name} (0 to ${max.toFixed(k === 4 ? 1 : 0)}), 24 s`, 54, top - 6);
      c.strokeStyle = color;
      c.lineWidth = 1.6;
      c.beginPath();
      let drawing = false;
      for (const t of span) {
        if (t[k] === null) { drawing = false; continue; }
        const x = 50 + (t[0] / 24) * 1130, y = top + h - (t[k] / max) * h;
        if (drawing) c.lineTo(x, y); else c.moveTo(x, y);
        drawing = true;
      }
      c.stroke();
      c.lineWidth = 1;
    });
  }, run.trace);
  await plot.screenshot({ path: `${out}/plots.png` });
  await plot.close();
  writeFileSync(`${out}/trace.json`, JSON.stringify(run.trace));

  await page.evaluate(() => {
    const g = window.__game;
    document.querySelector('#ui').style.display = 'none';
    g.settings.set('quality', 'high');
    g.sky.setTime('day');
    g.sky.setWeather('clear');
    for (let i = 0; i < 100; i++) g.sky.advance(0.25);
  });
  const shot = async (name, view) => {
    await page.evaluate((view) => {
      const g = window.__game, p = g.player, cam = g.camera.camera, V = p.pos.constructor;
      const f = new V(p.vel.x, 0, p.vel.z);
      if (f.lengthSq() < 4) f.set(Math.sin(p.yaw), 0, Math.cos(p.yaw));
      f.normalize();
      const right = new V(-f.z, 0, f.x);
      const at = p.model.worldPos('chest');
      const from = view === 'side' ? right.clone().multiplyScalar(5.2) : right.clone().multiplyScalar(3.4).addScaledVector(f, -3.2).add(new V(0, 1, 0));
      cam.position.copy(at).add(from);
      cam.lookAt(at.add(new V(0, 0.2, 0)));
      cam.fov = 48;
      cam.updateProjectionMatrix();
      g.env.update(at, cam.position);
      g.render();
    }, view);
    await page.screenshot({ path: `${out}/${name}-${view}.png`, timeout: 180000 });
  };
  const step = (n) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__game.step(1 / 60); }, n);
  // one full cycle, frame by frame: find the second catch and follow it through
  for (const view of ['side', 'quarter']) {
    await page.evaluate(() => {
      const g = window.__game, p = g.player;
      window.A.start();
      let swings = 0, anchor = null;
      for (let i = 0; i < 600 && swings < 2; i++) {
        g.step(1 / 60);
        if (p.anchor && p.anchor !== anchor) swings++;
        anchor = p.anchor;
      }
    });
    // shot and catch: 2, 5, 9, 15, 27 steps after the hook
    let at = 1;
    for (const [n, t] of [['1-shot', 2], ['2-shot', 5], ['3-catch', 9], ['4-catch', 15], ['5-down', 27]]) {
      await step(t - at);
      at = t;
      await shot(n, view);
    }
    // the foot of the arc and the way up, while still on the line
    const until = (cond) => page.evaluate((cond) => {
      const g = window.__game, p = g.player, f = new Function('p', `return ${cond}`);
      for (let i = 0; i < 300 && !f(p); i++) g.step(1 / 60);
    }, cond);
    await until('p.mode !== "swing" || p.arc > -0.05');
    await shot('6-foot', view);
    await until('p.mode !== "swing" || p.arc > 0.55');
    await shot('7-up', view);
    await until('p.mode !== "swing"');
    at = 0;
    for (const [n, t] of [['8-release', 3], ['9-release', 9], ['a-float', 22], ['b-float', 40]]) {
      await step(t - at);
      at = t;
      await shot(n, view);
    }
  }
}
check('no page errors', !errors.length, errors.join('; '));
console.log(ok ? 'all good' : 'something failed');
await browser.close();
process.exit(ok ? 0 : 1);
