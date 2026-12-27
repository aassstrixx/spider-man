// Grapple-tether physics: anchor search, rope planning and the pendulum.
//
// The line is drawn to a real surface (`point`), but the body swings about a
// `pivot` placed ahead, over the middle of the street, so that an arc runs down
// the street instead of into the wall it hangs from. The rope length is chosen
// from where the bottom of that arc will be, so that it clears whatever is below.
import { Vector3 } from 'three';
import type { Physics, Hit } from '../physics/Physics';
import { clamp, UP } from '../core/math';
import { playEdge } from '../world/layout';

export const SWING_GRAVITY = 32;
export const MAX_RANGE = 95;
/** height the feet should keep above the street or a roof at the bottom of an arc */
export const CLEARANCE = 6;
export const TOP_SPEED = 60;
const CHEST = 1.3;
/** a bite must stand this far above the body, and this steeply, to be swung from */
export const MIN_RISE = 6;
const MIN_SLOPE = 0.42;
/** a spot the player picked himself may be flatter than one picked for him */
export const AIMED_SLOPE = 0.25;
/** the radius of a swing: room enough to be a pendulum, short enough to stay lively */
const MIN_ROPE = 16, MAX_ROPE = 48;
/** how fast a swinger can take line in; anything quicker would be a winch, not a swing */
export const REEL = 10;
/** how stiffly the silk gives and how quickly its bounce dies (a supple line: about 1 Hz) */
const SPRING = 34, DAMPING = 4.6, MOST_PULL = 165;

export interface Anchor {
  point: Vector3;
  normal: Vector3;
  pivot: Vector3;
  /** current rope length, measured to the pivot */
  length: number;
  target: number;
  /** how fast the rope is being taken in, m/s */
  reel: number;
  /** how far the line is stretched beyond its length just now, metres */
  stretch?: number;
  /** line still free to run out while a fast catch is being taken up, metres */
  give?: number;
  /** the spot is on something that moves: where it is now */
  follow?: (out: Vector3) => boolean;
}

export interface Search {
  /** -1 or 1: the side of the street the next line should prefer */
  side?: number;
  /** only ask whether anything is in reach */
  probe?: boolean;
  /** last resort: look all the way round, and lower */
  wide?: boolean;
  /** every usable spot is added here with its score, best not necessarily first */
  list?: { hit: Hit; score: number }[];
}

const DOWN = new Vector3(0, -1, 0);

/** height of the highest surface below a point, or null when the point is inside a building */
export function floorBelow(physics: Physics, at: Vector3): number | null {
  const h = physics.raycast(at, DOWN, 600);
  if (!h) return 0;
  return h.distance < 0.01 ? null : h.point.y;
}

/**
 * Pick a real surface to hook onto: a fan of rays around the desired heading,
 * scored for a comfortable swing (ahead, well above, not a wall met head on),
 * alternating sides.
 */
export function findAnchor(physics: Physics, from: Vector3, heading: Vector3, aim: Vector3 | null, search: Search = {}): Hit | null {
  let best: Hit | null = null, bestScore = -1e9;
  const flat = new Vector3(heading.x, 0, heading.z);
  if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1);
  flat.normalize();
  const base = Math.atan2(flat.x, flat.z);
  const weigh = (h: Hit, bonus: number): boolean => {
    const rise = h.point.y - from.y;
    if (rise < MIN_RISE || rise < h.distance * MIN_SLOPE || h.distance < 9 || h.normal.y > 0.9) return false;
    // nothing past the boundary of the city takes a line
    if (playEdge(h.point.x, h.point.z).d < -1) return false;
    const dx = h.point.x - from.x, dz = h.point.z - from.z;
    const ahead = dx * flat.x + dz * flat.z, across = dx * flat.z - dz * flat.x;
    // (the pendulum must lie ahead: a line thrown back over the shoulder drags the wrong way)
    if (ahead < -0.3 * h.distance) return false;
    let score = bonus - Math.abs(h.distance - 34) * 0.03 + Math.min(rise, 32) * 0.04 - Math.max(0, rise - 48) * 0.025 + clamp(ahead / 16, -1.3, 1);
    if (search.side && Math.sign(across) === search.side && Math.abs(across) > 3) score += 0.45;
    search.list?.push({ hit: h, score });
    if (score > bestScore) { bestScore = score; best = h; }
    return true;
  };
  let lifted = 0;
  const consider = (dir: Vector3, bonus: number) => {
    const h = physics.raycast(from, dir, MAX_RANGE);
    if (!h || weigh(h, bonus) || Math.abs(h.normal.y) > 0.3 || h.distance > 24 || lifted >= 14) return;
    // a wall too close at hand to swing from: the same face, further up it
    lifted++;
    for (const up of [12, 22]) {
      const to = h.point.clone();
      to.y += up;
      to.addScaledVector(h.normal, -0.05).sub(from);
      const len = to.length();
      const higher = physics.raycast(from, to.divideScalar(len), Math.min(MAX_RANGE, len + 1.5));
      if (higher && weigh(higher, bonus - 0.2)) break;
    }
  };
  if (aim) consider(aim, 1.6);
  const spread = [0, 0.25, -0.25, 0.55, -0.55, 0.95, -0.95, 1.45, -1.45];
  if (search.wide) spread.push(0.75, -0.75, 1.2, -1.2, 1.9, -1.9, 2.35, -2.35, 2.8, -2.8, Math.PI);
  for (const az of spread) {
    for (const el of search.wide ? [0.12, 0.3, 0.55, 0.85, 1.15, 1.45] : [0.45, 0.75, 1.05, 1.3]) {
      const a = base + az, c = Math.cos(el);
      consider(new Vector3(Math.sin(a) * c, Math.sin(el), Math.cos(a) * c), -Math.abs(az) * 0.8);
      if (search.probe && best) return best;
    }
  }
  return best;
}

/** sideways shift from here to the middle of the street (positive = right of `ahead`) */
export function corridorOffset(physics: Physics, at: Vector3, right: Vector3): number | null {
  const REACH = 26, ROOM = 11;
  const r = physics.raycast(at, right, REACH), l = physics.raycast(at, right.clone().negate(), REACH);
  if (r && l) return (r.distance - l.distance) / 2;
  if (l && l.distance < ROOM) return ROOM - l.distance;
  if (r && r.distance < ROOM) return r.distance - ROOM;
  return null;
}

/**
 * Plan the swing for a bite. The pivot lies on the line itself (only nudged
 * sideways toward the middle of the street), and the rope is exactly as long as
 * the body is from it, so catching never drags the body anywhere: from there on
 * it is a pendulum. Returns null when no pendulum can be hung from the spot: too
 * low, too flat or too near to the body.
 * `drop` is how far below the present height the arc may dip; `keep` how much of
 * the bite's own sideways offset the pivot holds on to.
 */
export function makeAnchor(physics: Physics, hit: { point: Vector3; normal: Vector3 }, mass: Vector3, velocity: Vector3, heading: Vector3, drop: number, chosen = false, keep = 0.3): Anchor | null {
  const h = new Vector3(heading.x, 0, heading.z).normalize();
  const right = new Vector3(-h.z, 0, h.x);
  const rel = hit.point.clone().sub(mass);
  const far = rel.length();
  if (rel.y < MIN_RISE || rel.y < far * (chosen ? AIMED_SLOPE : MIN_SLOPE)) return null;

  // the highest thing under the coming arc
  let floor = 0;
  const reachAhead = clamp(rel.x * h.x + rel.z * h.z, 10, 34);
  for (const s of [0, 0.3, 0.6, 0.9, 1.2, 1.5]) {
    const at = mass.clone().addScaledVector(h, reachAhead * s);
    at.y = mass.y + 1.5;
    const y = floorBelow(physics, at);
    if (y !== null) floor = Math.max(floor, y);
  }
  const bottom = Math.max(floor + CLEARANCE + CHEST, mass.y - drop);

  // how far along the line the pivot sits: the arc must not dig below `bottom`
  const spare = far - rel.y;
  let f = spare > 0.1 ? Math.max(0, mass.y - bottom) / spare : 1;
  f = Math.min(1, f, MAX_ROPE / far);
  f = Math.max(f, Math.min(1, MIN_ROPE / far));
  const length = far * f;
  if (length < 8 && !chosen) return null;

  // over toward the middle of the street, and ahead, where a pendulum has to be
  const offs = [0.3, 1]
    .map((s) => corridorOffset(physics, mass.clone().addScaledVector(h, reachAhead * s), right))
    .filter((v): v is number => v !== null);
  const off = offs.length ? clamp(offs.reduce((a, b) => a + b, 0) / offs.length, -11, 11) : 0;
  let side = rel.dot(right) * f;
  side = off + (side - off) * keep;
  let ahead = clamp((rel.x * h.x + rel.z * h.z) * f, length * 0.22, length * 0.7);
  const flat = Math.hypot(ahead, side), most = length * 0.78;
  if (flat > most) { ahead *= most / flat; side *= most / flat; }
  const pivot = mass.clone().addScaledVector(h, ahead).addScaledVector(right, side);
  pivot.y = mass.y + Math.sqrt(Math.max(0, length * length - ahead * ahead - side * side));

  // caught low down, some line is taken in on the way round, no faster than a hand can haul
  const target = Math.max(6, Math.min(length, Math.max(pivot.y - bottom, length * 0.65)));
  return { point: hit.point.clone(), normal: hit.normal.clone(), pivot, length, target, reel: REEL };
}

/** Redirect incoming momentum along the arc so attaching never kills speed. */
export function attachImpulse(velocity: Vector3, mass: Vector3, anchor: Anchor, heading: Vector3) {
  const radial = mass.clone().sub(anchor.pivot).normalize();
  const speed = velocity.length();
  const tangent = velocity.clone().addScaledVector(radial, -velocity.dot(radial));
  const along = heading.clone().addScaledVector(radial, -heading.dot(radial)).normalize();
  // falling or drifting backwards turns into forward motion
  if (tangent.lengthSq() < 16 || tangent.dot(along) < 0) tangent.copy(along);
  else tangent.normalize().lerp(along, 0.35).normalize();
  const out = velocity.dot(radial);
  velocity.copy(tangent).multiplyScalar(clamp(speed, 15, TOP_SPEED));
  if (out > 0) velocity.addScaledVector(radial, Math.min(out, 14) * 0.35);
}

/** turn the arc about the vertical, keeping speed: used for steering and for gliding past walls */
export function swingTurn(mass: Vector3, velocity: Vector3, anchor: Anchor, angle: number) {
  velocity.applyAxisAngle(UP, angle);
  anchor.pivot.sub(mass).applyAxisAngle(UP, angle).add(mass);
}

/**
 * One physics step of the pendulum on an elastic line. `mass` is the hanging
 * point of the body. Returns the displacement to apply; `velocity` is updated.
 */
export function swingStep(dt: number, mass: Vector3, velocity: Vector3, anchor: Anchor, forward: boolean): Vector3 {
  const radial = mass.clone().sub(anchor.pivot);
  const at = radial.length();
  radial.divideScalar(at || 1);
  // a moment of float over the top of an arc, full weight through the bottom
  const float = clamp(1 - Math.abs(velocity.y) / 12, 0, 1) * clamp((radial.y + 0.85) / 0.6, 0, 1);
  velocity.y -= SWING_GRAVITY * (1 - 0.3 * float) * dt;
  const speed = velocity.length();
  // pumping: push harder through the bottom of the arc
  const bottom = clamp((-radial.y - 0.6) / 0.4, 0, 1);
  if (forward && speed > 6 && speed < 46) velocity.addScaledVector(velocity, (bottom * 13 * dt) / speed);
  velocity.multiplyScalar(1 - 0.0012 * speed * dt);

  // reel the rope in gradually; shortening it speeds the swing up
  // (no hauling in while the silk is already drawn out hard)
  if (anchor.length > anchor.target && (anchor.stretch ?? 0) < 2) {
    const next = Math.max(anchor.target, anchor.length - anchor.reel * dt);
    const gain = 1 + (anchor.length / next - 1) * (speed < 40 ? 0.5 : 0.15);
    velocity.multiplyScalar(gain);
    anchor.length = next;
  }

  // the silk stretches under load and pulls back, so the catch is soft and the swing is springy
  const steps = 3, h = dt / steps, pos = mass.clone();
  for (let i = 0; i < steps; i++) {
    const d = pos.clone().sub(anchor.pivot);
    const dist = d.length();
    d.divideScalar(dist || 1);
    // a hard catch lets silk run out rather than stopping the body dead
    if (anchor.give && dist > anchor.length) {
      const run = Math.min(dist - anchor.length, anchor.give);
      anchor.length += run;
      anchor.give -= run;
    }
    // drawn out further than silk likes, it creeps rather than snatching
    const over = dist - anchor.length - (anchor.length * 0.1 + 1.5);
    if (over > 0) anchor.length += over * Math.min(1, 7 * h);
    const stretch = dist - anchor.length;
    if (stretch > 0) {
      const out = velocity.dot(d);
      // it firms up steadily the further it is drawn, and its pull has a ceiling,
      // so however hard the catch the velocity never steps
      const extra = Math.max(0, stretch - (anchor.length * 0.03 + 0.8));
      const pull = Math.min(MOST_PULL, SPRING * stretch + 16 * extra * extra + (out > 0 ? DAMPING * 1.8 : DAMPING) * out);
      if (pull > 0) velocity.addScaledVector(d, -pull * h);
    }
    pos.addScaledVector(velocity, h);
  }
  // but it never gives more than a little
  const d = pos.clone().sub(anchor.pivot);
  const dist = d.length(), most = anchor.length * 1.25 + 8;
  if (dist > most) {
    d.multiplyScalar(1 / dist);
    pos.copy(anchor.pivot).addScaledVector(d, most);
    const out = velocity.dot(d);
    if (out > 0) velocity.addScaledVector(d, -out);
  }
  anchor.stretch = Math.max(0, Math.min(dist, most) - anchor.length);
  if (velocity.length() > TOP_SPEED) velocity.setLength(TOP_SPEED);
  return pos.sub(mass);
}

/**
 * Where the coming arc would take the body: seconds until something is met, or
 * `horizon` when the way is clear. A body's width is swept along the path.
 */
export function arcClear(physics: Physics, mass: Vector3, velocity: Vector3, anchor: Anchor, horizon = 1.3, turn = 0): number {
  const at = mass.clone(), vel = velocity.clone(), a = { ...anchor, pivot: anchor.pivot.clone() };
  if (turn) swingTurn(at, vel, a, turn);
  const step = 0.1;
  for (let t = 0; t < horizon; t += step) {
    const from = at.clone();
    at.add(swingStep(step, at, vel, a, true));
    const way = at.clone().sub(from);
    const len = way.length();
    if (len < 0.05) continue;
    way.divideScalar(len);
    const side = new Vector3(-way.z, 0, way.x).normalize().multiplyScalar(0.9);
    for (const o of [new Vector3(), side, side.clone().negate(), new Vector3(0, -1.6, 0)]) {
      const hit = physics.raycast(from.clone().add(o), way, len + 0.4);
      if (hit) return t;
    }
    if (playEdge(at.x, at.z).d < 2) return t;
    // the arc is over once it climbs steeply again
    const rope = a.pivot.clone().sub(at);
    if (vel.y > 6 && rope.x * vel.x + rope.z * vel.z < 0 && rope.y < rope.length() * 0.7) return horizon;
  }
  return horizon;
}

export function releaseImpulse(velocity: Vector3, stretched?: { dir: Vector3; by: number }) {
  // a stretched line flings on letting go
  if (stretched && stretched.by > 0.1) velocity.addScaledVector(stretched.dir, Math.min(5, stretched.by * 2.2));
  if (velocity.y > 0) {
    velocity.multiplyScalar(1.06);
    velocity.y += 5;
  } else velocity.y += 3;
}
