// Suspension bridges: granite towers pierced by two pointed arches, or braced
// steel ones. Each has a straight
// deck with its pavements, truss and lamps, approach ramps that meet the street,
// two sagging main cables with evenly spaced hangers, and the fan of diagonal
// stays that gives these old bridges their web.
import { BufferGeometry, ExtrudeGeometry, Path, Quaternion, Shape, SphereGeometry, Vector3 } from 'three';
import type { Physics } from '../physics/Physics';
import { box, cyl, type Part } from './vehicles';

export interface BridgeSpec {
  /** middle of the span */
  x: number; z: number;
  /** which way it runs, as a unit vector on the ground */
  dir: [number, number];
  /** a boardwalk for walkers raised above the middle of the roadway */
  walk?: boolean;
  /** height of the roadway, half the level span, and width of the deck */
  deck: number; half: number; width: number;
  /** distance of each tower from the middle, and the height of the tower tops */
  tower: number; top: number;
  /** length of the ramps and where the cables are anchored */
  ramp: number; anchor: number;
  /** braced steel legs and paired cables in place of the stone towers and stays */
  steel?: boolean;
}

export interface BridgeBuild {
  physics: Physics;
  part: (p: Part, z: number) => void;
  lights: Vector3[];
  /** every rod and cable, so that a line can take hold of it */
  wire?: (a: Vector3, b: Vector3, r: number) => void;
}

const UP = new Vector3(0, 1, 0);
const GRANITE = '#a8907a', GRANITE_D = '#8a7462', STEEL = '#5a6472', CABLE = '#c8ccd4';
const BLUE = '#4a7294', BLUE_L = '#8ab0c8';

export function buildBridge(spec: BridgeSpec, out: BridgeBuild) {
  const { deck, half: D, width: W, tower: T, top, ramp: R, anchor: A } = spec;
  const [dx, dz] = spec.dir;
  const yaw = Math.atan2(-dz, dx);
  /** local (along, height, across) to the world */
  const at = (u: number, y: number, v: number) => new Vector3(spec.x + dx * u - dz * v, y, spec.z + dz * u + dx * v);
  const add = (g: BufferGeometry, color: string, z: number, glow = 0) => out.part([g, color, glow], z);
  /** a box given along, up and across */
  const slab = (lu: number, h: number, lv: number, u: number, y: number, v: number, color: string, glow = 0) => {
    const p = at(u, y, v);
    add(box(lu, h, lv).rotateY(yaw).translate(p.x, p.y, p.z), color, p.z, glow);
  };
  const solid = (lu: number, h: number, lv: number, u: number, y: number, v: number) => {
    const p = at(u, y, v);
    out.physics.addTurned(p.x, p.y, p.z, lu, h, lv, yaw);
  };
  const rod = (a: Vector3, b: Vector3, r: number, color: string, seg = 5) => {
    const d = b.clone().sub(a), len = d.length();
    if (len < 0.05) return;
    out.wire?.(a, b, r);
    const g = cyl(r, r, len, 0, 0, 0, seg);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, d.normalize()));
    add(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color, (a.z + b.z) / 2);
  };
  const deckY = (u: number) => (Math.abs(u) <= D ? deck : Math.max(0, (deck * (D + R - Math.abs(u))) / R));

  // ---- the level deck, in lengths so that each stays a tidy box ----
  const pieces = Math.ceil((D * 2) / 43);
  for (let i = 0; i < pieces; i++) {
    const len = (D * 2) / pieces, u = -D + len * (i + 0.5);
    slab(len, 1.2, W, u, deck - 0.6, 0, '#4a4650');
    solid(len, 1.2, W, u, deck - 0.6, 0);
  }
  const road = W - 4;
  slab(D * 2, 0.04, road, 0, deck + 0.02, 0, '#26252c');
  for (const s of [-1, 1]) {
    slab(D * 2, 0.16, 2, 0, deck + 0.08, s * (road / 2 + 1), '#9a8e80');
    slab(D * 2, 0.05, 0.14, 0, deck + 0.05, s * 0.22, '#c8901c');
    slab(D * 2, 0.05, 0.14, 0, deck + 0.05, s * (road / 2 - 0.35), '#c8c8cc');
    // railing: posts and two rails
    slab(D * 2, 0.1, 0.12, 0, deck + 1.18, s * (W / 2 - 0.08), STEEL);
    slab(D * 2, 0.06, 0.08, 0, deck + 0.72, s * (W / 2 - 0.08), STEEL);
    for (let u = -D + 1; u < D; u += 2.6) slab(0.09, 1.1, 0.09, u, deck + 0.62, s * (W / 2 - 0.08), STEEL);
    // the stiffening truss underneath
    slab(D * 2, 0.35, 0.3, 0, deck - 3.3, s * (W / 2 - 0.4), STEEL);
    for (let u = -D; u < D - 0.1; u += 5) {
      rod(at(u, deck - 1.2, s * (W / 2 - 0.4)), at(u, deck - 3.3, s * (W / 2 - 0.4)), 0.12, STEEL, 4);
      rod(at(u, deck - 3.3, s * (W / 2 - 0.4)), at(Math.min(D, u + 5), deck - 1.2, s * (W / 2 - 0.4)), 0.1, STEEL, 4);
    }
  }
  for (let u = -D + 2; u < D; u += 6) slab(3, 0.05, 0.14, u, deck + 0.055, -road / 4, '#c8c8cc'), slab(3, 0.05, 0.14, u, deck + 0.055, road / 4, '#c8c8cc');

  // ---- ramps that land level with the street ----
  const angle = Math.atan2(deck, R), len = Math.hypot(R, deck);
  for (const s of [-1, 1]) {
    const u = s * (D + R / 2), mid = at(u, deck / 2 - 0.5 / Math.cos(angle), 0);
    const tilt = (g: BufferGeometry) => g.rotateZ(-s * angle).rotateY(yaw);
    const piece = (lv: number, h: number, v: number, dy: number, color: string) => {
      const p = at(u, deck / 2 + dy, v);
      add(tilt(box(len + 0.3, h, lv)).translate(p.x, p.y, p.z), color, p.z);
    };
    piece(W - 1, 1, 0, -0.5 / Math.cos(angle), '#44404a');
    piece(road, 0.05, 0, 0.02, '#26252c');
    for (const k of [-1, 1]) { piece(0.14, 0.06, k * 0.22, 0.04, '#c8901c'); piece(0.12, 0.1, k * (W / 2 - 0.6), 1.05, STEEL); piece(0.35, 0.4, k * (W / 2 - 0.7), 0.2, '#8a7a6a'); }
    out.physics.addRamp(mid.x, mid.y, mid.z, len + 0.3, 1, W - 1, yaw, -s * angle);
    // piers under the ramp
    for (let k = 20; k < R - 24; k += 30) {
      const uu = s * (D + k), h = deckY(uu) - 1.2;
      for (const v of [-W / 2 + 2, W / 2 - 2]) { slab(1.6, h, 1.6, uu, h / 2 - 0.2, v, GRANITE_D); solid(1.6, h, 1.6, uu, h / 2, v); }
    }
  }

  // ---- the boardwalk over the roadway, parting round the middle of each tower ----
  if (spec.walk) {
    const high = deck + 5;
    for (let u = -D; u < D - 0.5; u += 12) {
      const L = Math.min(12, D - u), mid = u + L / 2;
      const split = Math.abs(Math.abs(mid) - T) < 12;
      for (const [v, wide] of split ? [[-2.6, 2.6], [2.6, 2.6]] : [[0, 7.8]]) {
        slab(L, 0.25, wide, mid, high, v, '#8a6444');
        solid(L, 0.3, wide, mid, high, v);
      }
      for (const v of [-3.85, 3.85]) {
        slab(L, 0.08, 0.1, mid, high + 1.1, v, STEEL);
        slab(0.1, 1.1, 0.1, u, high + 0.6, v, STEEL);
      }
      slab(0.3, high - deck, 0.3, mid, (high + deck) / 2, -1.6, STEEL);
      slab(0.3, high - deck, 0.3, mid, (high + deck) / 2, 1.6, STEEL);
    }
  }

  // ---- the two towers ----
  const Wt = W / 2 + 3, spring = deck + (top - deck) * 0.5, apex = deck + (top - deck) * 0.76;
  /** two tapering legs of riveted steel, tied by great crosses under an arched head */
  const steelTower = (u: number) => {
    const lv = Wt - 0.9;
    slab(9, deck - 1, Wt * 2 + 2, u, (deck - 1) / 2 - 4, 0, '#9a948a');
    solid(9, deck - 1, Wt * 2 + 2, u, (deck - 1) / 2 - 4, 0);
    for (const k of [-1, 1]) {
      slab(3.6, top - deck + 5, 1.9, u, (top + deck) / 2 - 3, k * lv, BLUE);
      solid(3.6, top - deck + 5, 1.9, u, (top + deck) / 2 - 3, k * lv);
      // raised flanges down each leg
      for (const du of [-1.85, 1.85]) slab(0.2, top - deck + 5, 2.1, u + du, (top + deck) / 2 - 3, k * lv, BLUE_L);
      // a gilt ball on each leg head
      slab(2.6, 0.5, 2.6, u, top - 0.2, k * lv, BLUE_L);
      const p = at(u, top + 1.1, k * lv);
      add(cyl(0.18, 0.18, 1.2, p.x, p.y - 0.4, p.z, 6), BLUE_L, p.z);
      add(new SphereGeometry(0.85, 10, 7).translate(p.x, p.y + 0.6, p.z), '#d8b050', p.z);
    }
    // crosses above the traffic and below the deck
    const base = deck + 9, bay = (top - 7 - base) / 2;
    for (let i = 0; i < 2; i++) {
      const y0 = base + i * bay, y1 = y0 + bay;
      rod(at(u, y0, -lv), at(u, y1, lv), 0.42, BLUE);
      rod(at(u, y0, lv), at(u, y1, -lv), 0.42, BLUE);
      slab(2.2, 0.7, lv * 2, u, y0, 0, BLUE);
    }
    rod(at(u, 1, -lv), at(u, deck - 1.6, lv), 0.4, BLUE);
    rod(at(u, 1, lv), at(u, deck - 1.6, -lv), 0.4, BLUE);
    // the head: a beam with a round arch beneath it
    slab(3, 2.4, lv * 2, u, top - 2.6, 0, BLUE);
    solid(3.6, 2.4, lv * 2, u, top - 2.6, 0);
    for (let i = 0; i < 10; i++) {
      const a0 = (i / 10) * Math.PI, a1 = ((i + 1) / 10) * Math.PI;
      rod(at(u, top - 7.4 + Math.sin(a0) * 3.6, -Math.cos(a0) * (lv - 1)), at(u, top - 7.4 + Math.sin(a1) * 3.6, -Math.cos(a1) * (lv - 1)), 0.3, BLUE_L, 6);
    }
    for (const v of [-Wt - 0.2, Wt + 0.2]) for (const du of [-2, 2]) slab(0.5, 0.25, 0.4, u + du, deck - 2.1, v, '#ffdca0', 3.2);
    slab(0.5, 0.5, 0.5, u, top - 1.2, 0, '#ff3a2a', 3);
  };
  for (const s of [-1, 1]) {
    const u = s * T;
    if (spec.steel) { steelTower(u); continue; }
    // footing in the river, with pointed cutwaters
    slab(10, deck + 1, Wt * 2 + 2, u, (deck - 1) / 2 - 3, 0, GRANITE_D);
    solid(10, deck + 1, Wt * 2 + 2, u, (deck - 1) / 2 - 3, 0);
    for (const k of [-1, 1]) {
      const p = at(u, -1, k * (Wt + 1));
      add(cyl(5.6, 5.8, 5, 0, 0, 0, 4).rotateY(yaw).translate(p.x, p.y, p.z), GRANITE_D, p.z);
    }
    for (const y of [1.6, deck - 2.6]) slab(10.6, 0.5, Wt * 2 + 2.6, u, y, 0, '#c4ac90');
    // the wall above the deck: one stone face with two pointed openings
    const face = new Shape();
    face.moveTo(-Wt, deck - 1.4); face.lineTo(Wt, deck - 1.4); face.lineTo(Wt - 0.6, top - 4); face.lineTo(-Wt + 0.6, top - 4);
    for (const k of [-1, 1]) {
      const a = k * 1.1, b = k * (Wt - 2.8), mid = (a + b) / 2, hole = new Path();
      hole.moveTo(a, deck); hole.lineTo(a, spring);
      hole.quadraticCurveTo(a, apex - (apex - spring) * 0.25, mid, apex);
      hole.quadraticCurveTo(b, apex - (apex - spring) * 0.25, b, spring);
      hole.lineTo(b, deck);
      face.holes.push(hole);
    }
    const g = new ExtrudeGeometry(face, { depth: 5.4, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.2, bevelSegments: 1, curveSegments: 10 }).translate(0, 0, -2.7);
    const p = at(u, 0, 0);
    // (the stone is washed by lamps of its own after dark)
    add(g.rotateY(Math.PI / 2).rotateY(yaw).translate(p.x, 0, p.z), GRANITE, p.z, 0.22);
    // courses, cornice and cap
    for (const y of [spring, apex + 3]) slab(6.2, 0.45, Wt * 2 + 0.2, u, y, 0, '#c4ac90');
    slab(7.2, 1, Wt * 2 + 1.2, u, top - 3.6, 0, '#c4ac90');
    slab(5.6, 2.2, Wt * 2 - 0.8, u, top - 2, 0, GRANITE, 0.3);
    slab(6.4, 0.7, Wt * 2, u, top - 0.55, 0, '#d4bc9c');
    for (const v of [-Wt + 0.7, 0, Wt - 0.7]) slab(6.8, deck + 7, 0.9, u, (deck + 7) / 2 + deck * 0.5 - 3, v, GRANITE_D);
    // the joints between the courses of stone, and a flagstaff
    for (let y = deck + 3; y < spring; y += 3.4) for (const [v, lv] of [[-Wt + 1.7, 2.9], [0, 2], [Wt - 1.7, 2.9]]) slab(5.95, 0.1, lv, u, y, v, '#7a6656');
    for (let y = apex + 5; y < top - 5; y += 2.6) slab(5.95, 0.1, Wt * 2 - 1.3, u, y, 0, '#7a6656');
    slab(0.14, 6, 0.14, u, top + 3, 0, STEEL);
    slab(2.4, 1.3, 0.08, u + 1.2, top + 5.3, 0, '#c8303c');
    slab(2.4, 0.3, 0.1, u + 1.2, top + 5.3, 0, '#f4f0e4');
    solid(5.6, spring - deck + 2, 2.2, u, (spring + deck) / 2, 0);
    for (const k of [-1, 1]) solid(5.6, top - deck, 2.8, u, (top + deck) / 2 - 0.5, k * (Wt - 1.4));
    solid(6.4, top - apex, Wt * 2, u, (top + apex) / 2, 0);
    // floodlights at the foot, and a red lamp on top
    for (const v of [-Wt - 0.2, Wt + 0.2]) for (const du of [-2, 2]) slab(0.5, 0.25, 0.4, u + du, deck - 2.1, v, '#ffdca0', 3.2);
    slab(0.5, 0.5, 0.5, u, top + 0.1, 0, '#ff3a2a', 3);
  }

  // ---- main cables, hangers and the diagonal stays ----
  const saddle = top - 3, low = deck + 3.2;
  const anchorY = deckY(A) + 0.5;
  const cable = (u: number) => {
    const a = Math.abs(u);
    if (a <= T) return low + (saddle - low) * (a / T) ** 2;
    return anchorY + (saddle - anchorY) * Math.max(0, (A - a) / (A - T)) ** 1.5;
  };
  // the old stone bridge hangs from four cables, the steel ones from two doubled
  for (const v of spec.steel ? [-(W / 2 + 0.35), W / 2 + 0.35] : [-(W / 2 + 0.35), -2.2, 2.2, W / 2 + 0.35]) {
    const s = Math.sign(v), outer = Math.abs(v) > 3;
    // points every few metres, meeting exactly at the saddles and anchorages
    const us: number[] = [];
    for (const [from, to] of [[-A, -T], [-T, T], [T, A]]) {
      const n = Math.ceil((to - from) / 4);
      for (let i = from === -A ? 0 : 1; i <= n; i++) us.push(from + ((to - from) * i) / n);
    }
    for (let i = 0; i < us.length - 1; i++) {
      const a = at(us[i], cable(us[i]), v), b = at(us[i + 1], cable(us[i + 1]), v);
      rod(a, b, 0.32, spec.steel ? BLUE_L : CABLE, 7);
      if (spec.steel) rod(at(us[i], cable(us[i]), v + s * 0.9), at(us[i + 1], cable(us[i + 1]), v + s * 0.9), 0.26, BLUE_L, 6);
      for (let k = 0; k < 2; k++) out.lights.push(a.clone().lerp(b, k / 2).add(new Vector3(0, 0.5, 0)));
    }
    for (let u = -A + 6; u < A - 3; u += outer ? 5.2 : 10.4) {
      if (Math.abs(Math.abs(u) - T) < 4) continue;
      const yTop = cable(u), yBot = deckY(u) + 0.1;
      if (yTop - yBot > 0.8) rod(at(u, yBot, v), at(u, yTop, v), 0.07, CABLE, 4);
    }
    if (!spec.steel) for (const t of [-T, T]) for (let k = 1; k <= 11; k++) for (const dir of [-1, 1]) {
      const u = t + dir * k * ((T * 0.9) / 11);
      if (Math.abs(u) > D) continue;
      rod(at(t + dir * 2.8, saddle - 2 - k * 0.4, v), at(u, deck + 0.1, v), 0.055, CABLE, 4);
    }
    // the masonry that holds the cable's end
    if (outer) for (const end of [-A, A]) {
      const y = deckY(end);
      slab(5, y + 2.6, 1.8, end, (y + 2.6) / 2 - 1.4, v, GRANITE_D);
      solid(5, y + 2.6, 1.8, end, (y + 2.6) / 2 - 1.4, v);
    }
    // lamp posts along the pavement
    if (outer) for (let u = -D + 8; u < D; u += 18) {
      slab(0.14, 4.6, 0.14, u, deck + 2.3, s * (W / 2 - 0.55), '#1c2028');
      slab(0.12, 0.12, 1, u, deck + 4.6, s * (W / 2 - 1), '#1c2028');
      out.lights.push(at(u, deck + 4.45, s * (W / 2 - 1.5)));
    }
  }
}
