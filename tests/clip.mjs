// The hero must not sink into anything that can be seen. This puts them on many
// roof edges, against many walls and among the street fittings, plays each moment
// out, and counts body parts inside DRAWN geometry (building volumes and the very
// triangles of the props), so missing collision cannot hide from it.
//   node tests/clip.mjs [url] [out-dir]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('/opt/node-tools/node_modules/playwright');
const url = process.argv[2] || 'http://localhost:5173/';
const out = process.argv[3] || '/tmp/clip';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url);
await page.waitForFunction(() => window.__game, null, { timeout: 180000 });
await page.click('#btn-free', { timeout: 180000 });

await page.evaluate(async () => {
  const g = window.__game;
  g.manual = true;
  const { propStyles } = await import('/src/world/props.ts');
  const styles = propStyles();
  const city = g.world.city;
  const boxes = city.sectors.flatMap((s) => s.boxes);
  const V = g.player.pos.constructor;

  // ---- what is drawn: building volumes, and the triangles of every fitting ----
  const SOFT = new Set(['tree', 'tree1', 'tree2', 'bush', 'copse', 'ivy', 'vine', 'grate', 'alleyfloor', 'pond', 'bags']);
  const tris = {};
  for (const [kind, st] of Object.entries(styles)) {
    const geo = st.geometry.index ? st.geometry.toNonIndexed() : st.geometry;
    const a = geo.getAttribute('position').array;
    geo.computeBoundingBox();
    tris[kind] = { a, box: geo.boundingBox };
  }
  const CELL = 12, grid = new Map();
  const add = (x0, z0, x1, z1, item) => {
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
      for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
        const k = i + ',' + j;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(item);
      }
  };
  for (const b of boxes) add(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2, { box: b });
  for (const s of city.sectors) for (const p of s.props) {
    const t = tris[p.kind];
    if (!t || SOFT.has(p.kind)) continue;
    const c = Math.cos(p.rot), sn = Math.sin(p.rot), bb = t.box;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const x of [bb.min.x, bb.max.x]) for (const z of [bb.min.z, bb.max.z]) {
      const wx = p.x + c * x * p.sx + sn * z * p.sz, wz = p.z - sn * x * p.sx + c * z * p.sz;
      x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
    }
    add(x0, z0, x1, z1, { prop: p, t, c, sn, x0, x1, z0, z1, y0: p.y + bb.min.y * p.sy, y1: p.y + bb.max.y * p.sy });
  }

  // nearest hit of an axis ray against one closed mesh: depth if it is a back face, else 0
  const DIRS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
  const depthIn = (a, o, d) => {
    let best = 1e9, back = false;
    for (let i = 0; i < a.length; i += 9) {
      const e1x = a[i + 3] - a[i], e1y = a[i + 4] - a[i + 1], e1z = a[i + 5] - a[i + 2];
      const e2x = a[i + 6] - a[i], e2y = a[i + 7] - a[i + 1], e2z = a[i + 8] - a[i + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-10) continue;
      const tx = o[0] - a[i], ty = o[1] - a[i + 1], tz = o[2] - a[i + 2];
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t > 1e-5 && t < best) {
        best = t;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        back = nx * d[0] + ny * d[1] + nz * d[2] > 0;
      }
    }
    return back ? best : 0;
  };
  /** how deep inside drawn geometry a world point is (0: outside) */
  window.__depth = (p) => {
    const cell = grid.get(Math.floor(p.x / CELL) + ',' + Math.floor(p.z / CELL));
    let worst = 0, what = '';
    for (const item of cell ?? []) {
      if (item.box) {
        const b = item.box;
        if (p.y < b.y0 || p.y > b.y0 + b.h) continue;
        const inset = b.shape
          ? b.w / 2 * (b.shape === 2 ? 0.92 : 1) - Math.hypot(p.x - b.x, p.z - b.z)
          : Math.min(b.w / 2 - Math.abs(p.x - b.x), b.d / 2 - Math.abs(p.z - b.z));
        const d = Math.min(inset, b.y0 + b.h - p.y);
        if (d > worst) { worst = d; what = 'wall'; }
      } else {
        if (p.x < item.x0 || p.x > item.x1 || p.z < item.z0 || p.z > item.z1 || p.y < item.y0 || p.y > item.y1) continue;
        const q = item.prop, dx = p.x - q.x, dz = p.z - q.z;
        const o = [(item.c * dx - item.sn * dz) / q.sx, (p.y - q.y) / q.sy, (item.sn * dx + item.c * dz) / q.sz];
        // inside only if most ways out meet the inside of a face
        const ds = DIRS.map((d) => depthIn(item.t.a, o, d));
        const hit = ds.filter((d) => d > 0);
        if (hit.length >= 3) {
          const d = Math.min(...hit) * Math.min(q.sx, q.sy, q.sz);
          if (d > worst) { worst = d; what = q.kind; }
        }
      }
    }
    return { d: worst, what };
  };

  // ---- the body, as points --------------------------------------------------
  const PARTS = ['hips', 'chest', 'head', 'foreArmL', 'foreArmR', 'handL', 'handR', 'shinL', 'shinR', 'footL', 'footR'];
  const MIDS = [['hips', 'chest'], ['chest', 'head'], ['thighL', 'shinL'], ['thighR', 'shinR'], ['shinL', 'footL'], ['shinR', 'footR']];
  window.__body = () => {
    const m = g.player.model;
    m.root.updateMatrixWorld(true);
    const pts = PARTS.map((n) => [n, m.worldPos(n)]);
    for (const [a, b] of MIDS) pts.push([a + '-' + b, m.worldPos(a).add(m.worldPos(b)).multiplyScalar(0.5)]);
    return pts;
  };

  /** play frames; every other one, look for body parts inside things */
  window.__play = (n, keys, tally, pressAt) => {
    const p = g.player;
    for (const k of keys) g.input.simulate(k, true);
    for (let i = 0; i < n; i++) {
      if (pressAt && pressAt[i]) for (const [k, v] of pressAt[i]) g.input.simulate(k, v);
      g.step(1 / 60);
      if (i % 2) continue;
      let count = 0, worst = 0, what = '', part = '';
      for (const [name, at] of window.__body()) {
        const r = window.__depth(at);
        // a hand or a toe resting on a surface is touching it, not inside it
        if (r.d > 0.045) { count++; if (r.d > worst) { worst = r.d; what = r.what; part = name; } }
      }
      tally.frames++;
      if (count) {
        tally.bad++;
        tally.parts += count;
        tally.worst = Math.max(tally.worst, worst);
        tally.by[what] = (tally.by[what] ?? 0) + 1;
        tally.of[part] = (tally.of[part] ?? 0) + 1;
        if (!tally.first || worst > tally.first.worst) tally.first = { worst, what, part, at: p.pos.toArray().map((v) => +v.toFixed(2)), mode: p.mode };
      }
    }
    for (const k of keys) g.input.simulate(k, false);
    if (pressAt) for (const list of Object.values(pressAt)) for (const [k] of list) g.input.simulate(k, false);
    g.step(1 / 60);
  };
  window.__tally = () => ({ frames: 0, bad: 0, parts: 0, worst: 0, by: {}, of: {} });

  /** is there room for a body along the straight way from one point to another? */
  window.__clear = (x0, y0, z0, x1 = x0, y1 = y0, z1 = z0) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 0.5));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, at = new V(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t);
      for (const h of [0.45, 1, 1.6]) for (const [ox, oz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (window.__depth(at.clone().set(at.x + ox, at.y + h, at.z + oz)).d > 0.02) return false;
    }
    return true;
  };

  window.__place = (x, y, z, yaw, mode = 'ground') => {
    const p = g.player;
    p.pos.set(x, y, z);
    p.vel.set(0, 0, 0);
    p.mode = mode;
    p.anchor = null;
    p.action = null;
    p.yaw = yaw;
    g.camera.yaw = yaw;
    p.wallCooldown = 0;
    p.model.root.position.copy(p.pos);
  };

  // ---- places to try ---------------------------------------------------------
  const rand = (() => { let s = 12345; return () => ((s = (s * 48271) % 2147483647) / 2147483647); })();
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const props = city.sectors.flatMap((s) => s.props);
  const roofs = [];
  for (const c of props) {
    if (c.kind !== 'cornice') continue;
    const under = boxes.find((b) => !b.shape && Math.abs(b.x - c.x) < 0.1 && Math.abs(b.z - c.z) < 0.1 && Math.abs(b.y0 + b.h - c.y) < 0.1);
    if (!under || under.w < 9 || under.d < 9) continue;
    // nothing built on top of the edge
    if (boxes.some((b) => b !== under && b.y0 < c.y + 2 && b.y0 + b.h > c.y + 0.5 && Math.abs(b.x - c.x) < (b.w + under.w) / 2 - 0.5 && Math.abs(b.z - c.z) < (b.d + under.d) / 2 - 0.5)) continue;
    roofs.push({ c, b: under });
  }
  const walls = [];
  for (const c of props) {
    if (c.kind !== 'cornice' || c.y < 3 || c.y > 80) continue;
    const under = boxes.find((b) => !b.shape && Math.abs(b.x - c.x) < 0.1 && Math.abs(b.z - c.z) < 0.1 && b.y0 < c.y - 3 && b.y0 + b.h >= c.y - 0.1);
    if (under && under.w >= 8 && under.d >= 8) walls.push({ c, b: under });
  }
  const solidKinds = ['car', 'van', 'ac', 'bulkhead', 'water', 'kiosk', 'dumpster', 'bench', 'cart', 'busstop', 'vent', 'chimney', 'skylight', 'duct', 'planter', 'crates', 'barrels', 'mailbox', 'hydrant', 'booth', 'stall', 'container', 'barrier', 'newsbox'];
  const things = solidKinds.flatMap((k) => shuffle(props.filter((p) => p.kind === k && Math.abs(p.x) < 500 && Math.abs(p.z) < 500)).slice(0, 3));
  window.__places = { roofs: shuffle(roofs).slice(0, 36), walls: shuffle(walls).slice(0, 24), things };
});

/** run one kind of moment at every place */
const scenario = (name, list, step) => page.evaluate(({ name, list, src }) => {
  const g = window.__game;
  const run = new Function('g', 'place', 'i', 'tally', src);
  const tally = window.__tally();
  window.__places[list].forEach((place, i) => run(g, place, i, tally));
  return { name, ...tally };
}, { name, list, src: step });

/** a point on one side of a roof: centre of an edge, outward normal */
const EDGE = `const { c, b } = place; const side = i % 4;
  const nx = [1, 0, -1, 0][side], nz = [0, 1, 0, -1][side];
  const hw = nx ? b.w / 2 : b.d / 2, along = ((i * 0.37) % 1 - 0.5) * (nx ? b.d : b.w) * 0.6;
  const at = (inset) => [c.x + nx * (hw - inset) + nz * along, c.z + nz * (hw - inset) + nx * along];
  const yaw = Math.atan2(nx, nz), top = c.y;`;

const results = [];
results.push(await scenario('walking to a roof edge', 'roofs', `${EDGE}
  const [x, z] = at(3.2);
  if (!window.__clear(x, top, z)) return;
  window.__place(x, top + 0.02, z, yaw);
  window.__play(20, [], window.__tally());
  window.__play(70, ['KeyW'], tally);
  window.__play(20, [], tally);`));
results.push(await scenario('standing and crouching on the lip', 'roofs', `${EDGE}
  const [x, z] = at(-(c.sx - (nx ? b.w : b.d)) / 4);
  if (!window.__clear(x, top + c.sy + 0.05, z)) return;
  window.__place(x, top + c.sy + 0.05, z, yaw);
  window.__play(30, [], tally);
  window.__play(30, ['ShiftLeft'], tally);
  window.__play(30, [], tally);`));
results.push(await scenario('landing on the edge from height', 'roofs', `${EDGE}
  const [x, z] = at(0.1);
  if (!window.__clear(x, top + c.sy + 0.1, z, x, top + c.sy + 11, z)) return;
  window.__place(x, top + c.sy + 11, z, yaw, 'air');
  window.__play(100, [], tally);`));
results.push(await scenario('running at a parapet', 'roofs', `${EDGE}
  const [x, z] = at(4);
  if (!window.__clear(x, top, z)) return;
  window.__place(x, top + 0.02, z, yaw);
  window.__play(15, [], window.__tally());
  window.__play(50, ['KeyW', 'ShiftLeft'], tally);`));

/** hang on a face a few metres under a ledge */
const WALL = `const { c, b } = place; const side = i % 4;
  const nx = [1, 0, -1, 0][side], nz = [0, 1, 0, -1][side];
  const hw = nx ? b.w / 2 : b.d / 2, along = ((i * 0.53) % 1 - 0.5) * (nx ? b.d : b.w) * 0.5;
  const x = c.x + nx * (hw + 0.38) + nz * along, z = c.z + nz * (hw + 0.38) + nx * along;
  const y = Math.max(b.y0 + 0.5, c.y - 4.5);
  const yaw = Math.atan2(-nx, -nz);
  const open = window.__clear(x, y, z, x, c.y + 1, z);
  const hang = () => { window.__place(x, y, z, yaw, 'wall'); g.player.wallNormal.set(nx, 0, nz); g.player.climb?.set(0, 1, 0); g.camera.yaw = yaw; };`;
results.push(await scenario('clinging under a ledge', 'walls', `${WALL} if (!open) return; hang(); window.__play(40, [], tally);`));
results.push(await scenario('crawling up over ledges', 'walls', `${WALL} if (!open) return; hang(); window.__play(150, ['KeyW'], tally);
  // a ledge must not hold them down: 2.5 s of crawling takes them past it
  tally.climbs = (tally.climbs ?? 0) + 1;
  if (g.player.pos.y > c.y - 0.2 || (g.player.mode !== 'wall' && g.player.mode !== 'wallrun' && g.player.pos.y > y + 3)) tally.passed = (tally.passed ?? 0) + 1;
  else (tally.stuck ??= []).push([+(c.y - g.player.pos.y).toFixed(1), g.player.mode, +c.y.toFixed(1), +c.sy.toFixed(2)]);`));
results.push(await scenario('crawling sideways and down', 'walls', `${WALL} if (!open) return; hang(); window.__play(40, ['KeyA'], tally); window.__play(50, ['KeyS'], tally);`));
results.push(await scenario('running up a wall', 'walls', `${WALL} if (!open) return; hang(); window.__play(80, ['KeyW', 'ShiftLeft'], tally);`));
results.push(await scenario('flying into a wall', 'walls', `${WALL}
  if (!window.__clear(x + nx * 0.2, c.y - 0.5, z + nz * 0.2, x + nx * 9, c.y - 0.5, z + nz * 9)) return;
  window.__place(x + nx * 9, c.y - 0.5, z + nz * 9, yaw, 'air');
  g.player.vel.set(-nx * 28, 2, -nz * 28);
  window.__play(70, [], tally);`));
results.push(await scenario('walking into fittings', 'things', `const p = place; const a = (i % 4) * Math.PI / 2 + p.rot;
  const x = p.x + Math.sin(a) * 4.2, z = p.z + Math.cos(a) * 4.2, yaw = a + Math.PI;
  if (!window.__clear(x, p.y + 0.3, z)) return;
  window.__place(x, p.y + 0.3, z, yaw);
  window.__play(20, [], window.__tally());
  window.__play(60, ['KeyW'], tally);`));
results.push(await scenario('landing on fittings', 'things', `const p = place;
  if (!window.__clear(p.x, p.y + 3, p.z, p.x, p.y + 9, p.z)) return;
  window.__place(p.x, p.y + 9, p.z, p.rot, 'air');
  window.__play(80, [], tally);`));

let frames = 0, bad = 0;
for (const r of results) {
  frames += r.frames;
  bad += r.bad;
  if (r.first) console.log('   first', JSON.stringify(r.first), JSON.stringify(r.of));
  console.log(`${r.name.padEnd(36)} frames with a part inside: ${String(r.bad).padStart(5)}/${r.frames}  (${(r.bad / r.frames * 100).toFixed(1)}%)  worst ${(r.worst * 100).toFixed(0)} cm  by ${JSON.stringify(r.by)}`);
}
console.log(`ALL  ${bad}/${frames} = ${(bad / frames * 100).toFixed(2)}%`);
writeFileSync(`${out}/clip.json`, JSON.stringify(results, null, 1));
if (errors.length) console.log('page errors', errors.slice(0, 5));
const climb = results.find((r) => r.climbs);
console.log(`crawled up past the ledge: ${climb.passed ?? 0}/${climb.climbs}`, climb.stuck ?? '');
const ok = bad / frames < 0.02 && (climb.passed ?? 0) >= climb.climbs * 0.85 && !errors.length;
console.log(ok ? 'PASS' : 'FAIL');
await browser.close();
process.exit(ok ? 0 : 1);
