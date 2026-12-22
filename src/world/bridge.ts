// Suspension bridges with granite towers pierced by two pointed arches: a straight
// deck with its pavements, truss and lamps, approach ramps that meet the street,
// two sagging main cables with evenly spaced hangers, and the fan of diagonal
// stays that gives these old bridges their web.
import { BufferGeometry, ExtrudeGeometry, Path, Quaternion, Shape, Vector3 } from 'three';
import type { Physics } from '../physics/Physics';
import { box, cyl, type Part } from './vehicles';

export interface BridgeSpec {
  /** middle of the span */
  x: number; z: number;
  /** which way it runs */
  axis: 'x' | 'z';
  /** height of the roadway, half the level span, and width of the deck */
  deck: number; half: number; width: number;
  /** distance of each tower from the middle, and the height of the tower tops */
  tower: number; top: number;
  /** length of the ramps and where the cables are anchored */
  ramp: number; anchor: number;
}

export interface BridgeBuild {
  physics: Physics;
  part: (p: Part, z: number) => void;
  lights: Vector3[];
}

const UP = new Vector3(0, 1, 0);
const GRANITE = '#a8907a', GRANITE_D = '#8a7462', STEEL = '#5a6472', CABLE = '#c8ccd4';

export function buildBridge(spec: BridgeSpec, out: BridgeBuild) {
  const { axis, deck, half: D, width: W, tower: T, top, ramp: R, anchor: A } = spec;
  const alongX = axis === 'x';
  /** local (along, height, across) to the world */
  const at = (u: number, y: number, v: number) => (alongX ? new Vector3(spec.x + u, y, spec.z + v) : new Vector3(spec.x + v, y, spec.z + u));
  const add = (g: BufferGeometry, color: string, z: number, glow = 0) => out.part([g, color, glow], z);
  /** a box given along, up and across */
  const slab = (lu: number, h: number, lv: number, u: number, y: number, v: number, color: string, glow = 0) => {
    const p = at(u, y, v);
    add(box(alongX ? lu : lv, h, alongX ? lv : lu, p.x, p.y, p.z), color, p.z, glow);
  };
  const solid = (lu: number, h: number, lv: number, u: number, y: number, v: number) => {
    const p = at(u, y, v);
    out.physics.addBox(p.x, p.y, p.z, alongX ? lu : lv, h, alongX ? lv : lu);
  };
  const rod = (a: Vector3, b: Vector3, r: number, color: string, seg = 5) => {
    const d = b.clone().sub(a), len = d.length();
    if (len < 0.05) return;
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
    const tilt = (g: BufferGeometry) => (alongX ? g.rotateZ(-s * angle) : g.rotateX(s * angle));
    const piece = (lv: number, h: number, v: number, dy: number, color: string) => {
      const p = at(u, deck / 2 + dy, v);
      add(tilt(box(alongX ? len + 0.3 : lv, h, alongX ? lv : len + 0.3)).translate(p.x, p.y, p.z), color, p.z);
    };
    piece(W - 1, 1, 0, -0.5 / Math.cos(angle), '#44404a');
    piece(road, 0.05, 0, 0.02, '#26252c');
    for (const k of [-1, 1]) { piece(0.14, 0.06, k * 0.22, 0.04, '#c8901c'); piece(0.12, 0.1, k * (W / 2 - 0.6), 1.05, STEEL); piece(0.35, 0.4, k * (W / 2 - 0.7), 0.2, '#8a7a6a'); }
    out.physics.addBox(mid.x, mid.y, mid.z, alongX ? len + 0.3 : W - 1, 1, alongX ? W - 1 : len + 0.3, alongX ? -s * angle : 0, alongX ? 0 : s * angle);
    // piers under the ramp
    for (let k = 14; k < R - 12; k += 15) {
      const uu = s * (D + k), h = deckY(uu) - 1.2;
      for (const v of [-W / 2 + 2, W / 2 - 2]) { slab(1.6, h, 1.6, uu, h / 2 - 0.2, v, GRANITE_D); solid(1.6, h, 1.6, uu, h / 2, v); }
    }
  }

  // ---- the two towers ----
  const Wt = W / 2 + 3, spring = deck + (top - deck) * 0.5, apex = deck + (top - deck) * 0.76;
  for (const s of [-1, 1]) {
    const u = s * T;
    // footing in the river, with pointed cutwaters
    slab(10, deck + 1, Wt * 2 + 2, u, (deck - 1) / 2 - 3, 0, GRANITE_D);
    solid(10, deck + 1, Wt * 2 + 2, u, (deck - 1) / 2 - 3, 0);
    for (const k of [-1, 1]) {
      const p = at(u, -1, k * (Wt + 1));
      add(cyl(5.6, 5.8, 5, p.x, p.y, p.z, 4), GRANITE_D, p.z);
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
    if (alongX) g.rotateY(Math.PI / 2);
    const p = at(u, 0, 0);
    add(g.translate(p.x, 0, p.z), GRANITE, p.z);
    // courses, cornice and cap
    for (const y of [spring, apex + 3]) slab(6.2, 0.45, Wt * 2 + 0.2, u, y, 0, '#c4ac90');
    slab(7.2, 1, Wt * 2 + 1.2, u, top - 3.6, 0, '#c4ac90');
    slab(5.6, 2.2, Wt * 2 - 0.8, u, top - 2, 0, GRANITE);
    slab(6.4, 0.7, Wt * 2, u, top - 0.55, 0, '#d4bc9c');
    for (const v of [-Wt + 0.7, 0, Wt - 0.7]) slab(6.8, deck + 7, 0.9, u, (deck + 7) / 2 + deck * 0.5 - 3, v, GRANITE_D);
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
  for (const s of [-1, 1]) {
    const v = s * (W / 2 + 0.35);
    // points every few metres, meeting exactly at the saddles and anchorages
    const us: number[] = [];
    for (const [from, to] of [[-A, -T], [-T, T], [T, A]]) {
      const n = Math.ceil((to - from) / 4);
      for (let i = from === -A ? 0 : 1; i <= n; i++) us.push(from + ((to - from) * i) / n);
    }
    for (let i = 0; i < us.length - 1; i++) {
      const a = at(us[i], cable(us[i]), v), b = at(us[i + 1], cable(us[i + 1]), v);
      rod(a, b, 0.32, CABLE, 7);
      for (let k = 0; k < 2; k++) out.lights.push(a.clone().lerp(b, k / 2).add(new Vector3(0, 0.5, 0)));
    }
    for (let u = -A + 6; u < A - 3; u += 5.2) {
      if (Math.abs(Math.abs(u) - T) < 4) continue;
      const yTop = cable(u), yBot = deckY(u) + 0.1;
      if (yTop - yBot > 0.8) rod(at(u, yBot, v), at(u, yTop, v), 0.07, CABLE, 4);
    }
    for (const t of [-T, T]) for (let k = 1; k <= 5; k++) for (const dir of [-1, 1]) {
      const u = t + dir * k * ((T * 0.8) / 5);
      if (Math.abs(u) > D) continue;
      rod(at(t + dir * 2.8, saddle - 2 - k * 0.4, v), at(u, deck + 0.1, v), 0.055, CABLE, 4);
    }
    // the masonry that holds the cable's end
    for (const end of [-A, A]) {
      const y = deckY(end);
      slab(5, y + 2.6, 1.8, end, (y + 2.6) / 2 - 1.4, v, GRANITE_D);
      solid(5, y + 2.6, 1.8, end, (y + 2.6) / 2 - 1.4, v);
    }
    // lamp posts along the pavement
    for (let u = -D + 8; u < D; u += 18) {
      slab(0.14, 4.6, 0.14, u, deck + 2.3, s * (W / 2 - 0.55), '#1c2028');
      slab(0.12, 0.12, 1, u, deck + 4.6, s * (W / 2 - 1), '#1c2028');
      out.lights.push(at(u, deck + 4.45, s * (W / 2 - 1.5)));
    }
  }
}
