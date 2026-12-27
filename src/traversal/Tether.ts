// Grapple-tether physics: anchor search, rope planning and the pendulum.
//
// The body swings about the very spot the line bites, on a line that keeps its
// length: what is seen is what carries him, so he never bobs along it. So that an
// arc runs down the street instead of into the wall it hangs from, the pendulum's
// weight is tipped a little toward the street (`down`), which brings the bottom of
// the arc out over the roadway without moving the point it swings about. Lines
// are long; a low arc is cleared by choosing a high enough spot, and where that
// is not enough the hand draws a little line in on the way down.
import { Vector3 } from 'three';
import type { Physics, Hit } from '../physics/Physics';
import { clamp } from '../core/math';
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
/** there are no short swings: a spot nearer than this is not swung from */
export const MIN_SWING = 30;
/** among low buildings, where no long line fits: the shortest it may be, tried longest first */
export const LOW_SWING = [18, 12];
/** the length a swing is happiest with */
const EASY_SWING = 50;
/** how hard the line can brake a fall caught on it, m/s a second: under four a frame, so never a jerk */
const CATCH = 200;
/** how fast a swinger takes line in: slowly, so that it is never felt as a pull */
export const REEL = 6;
/** how far the weight may be tipped toward the middle of the street (sine of the angle) */
const TIP = 0.42;

export interface Anchor {
  point: Vector3;
  normal: Vector3;
  /** what the body swings about: the bite itself */
  pivot: Vector3;
  /** which way the pendulum hangs: down, tipped toward the street */
  down: Vector3;
  /** the shortest this line may be drawn, when under MIN_SWING */
  least?: number;
  /** current rope length */
  length: number;
  target: number;
  /** how fast the rope is being taken in, m/s */
  reel: number;
  /** how far the line is drawn beyond its length just now: it keeps its length, so none */
  stretch?: number;
  /** the spot is on something that moves: where it is now */
  follow?: (out: Vector3) => boolean;
  /** a line that does not swing him: drawn along by it, or slung between two */
  kind?: 'skim' | 'sling';
  /** the other line of a sling, held in the other hand */
  twin?: { point: Vector3; normal: Vector3 };
}

export interface Search {
  /** -1 or 1: the side of the street the next line should prefer */
  side?: number;
  /** only ask whether anything is in reach */
  probe?: boolean;
  /** a spot this near will do (short lines among low buildings) */
  least?: number;
  /** last resort: look all the way round, and lower */
  wide?: boolean;
  /** nothing found yet: any long line will do, flatter or back over the shoulder */
  desperate?: boolean;
  /** how long a line suits the moment */
  length?: number;
  /** every usable spot is added here with its score, best not necessarily first */
  list?: { hit: Hit; score: number }[];
}

const DOWN = new Vector3(0, -1, 0);

/**
 * The length of line that suits the moment, always a long one: a little shorter for
 * tight turns, low flight and narrow streets, longer high up, at speed and along
 * wide avenues. `height` is what is clear underfoot, `width` the room across the
 * way, `turn` how far (radians) the player is steering off the present course.
 */
export function lineFor(speed: number, height: number, width: number, turn: number, diving: boolean): number {
  let length = EASY_SWING + 0.4 * (clamp(speed, 8, 55) - 27) + 0.3 * (clamp(height, 4, 75) - 20);
  length *= clamp(width / 36, 0.85, 1.15);
  length *= 1 - 0.2 * clamp((turn - 0.3) / 0.9, 0, 1);
  if (diving) length *= 1.15;
  return clamp(length, MIN_SWING + 6, 70);
}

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
    if (rise < MIN_RISE || rise < h.distance * (search.desperate ? AIMED_SLOPE : MIN_SLOPE) || h.distance < (search.least ?? MIN_SWING) || h.normal.y > 0.9) return false;
    // nothing past the boundary of the city takes a line
    if (playEdge(h.point.x, h.point.z).d < -1) return false;
    const dx = h.point.x - from.x, dz = h.point.z - from.z;
    const ahead = dx * flat.x + dz * flat.z, across = dx * flat.z - dz * flat.x;
    // (the pendulum must lie ahead: a line thrown back over the shoulder drags the wrong way)
    if (ahead < -0.3 * h.distance && !search.desperate) return false;
    // (well up and not far out to the side: an arc that runs on down the street)
    const want = search.length ?? EASY_SWING;
    let score = bonus - Math.abs(h.distance - want) * 0.03 + Math.min(rise, 40) * 0.035 - Math.max(0, rise - 56) * 0.025 + clamp(ahead / 16, -1.3, 1)
      - Math.max(0, Math.abs(across) - rise * 0.45) * 0.05;
    if (search.side && Math.sign(across) === search.side && Math.abs(across) > 3) score += 0.45;
    search.list?.push({ hit: h, score });
    if (score > bestScore) { bestScore = score; best = h; }
    return true;
  };
  let lifted = 0;
  const consider = (dir: Vector3, bonus: number) => {
    const h = physics.raycast(from, dir, MAX_RANGE);
    if (!h || weigh(h, bonus) || Math.abs(h.normal.y) > 0.3 || h.distance >= (search.least ?? MIN_SWING) || lifted >= (search.wide ? 40 : 14)) return;
    // a wall too close at hand to swing from: the same face, further up it
    lifted++;
    for (const up of [12, 22, 34, 46]) {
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
export function makeAnchor(physics: Physics, hit: { point: Vector3; normal: Vector3 }, mass: Vector3, velocity: Vector3, heading: Vector3, drop: number, chosen = false, keep = 0.3, least = MIN_SWING): Anchor | null {
  const h = new Vector3(heading.x, 0, heading.z).normalize();
  const right = new Vector3(-h.z, 0, h.x);
  const rel = hit.point.clone().sub(mass);
  const length = rel.length();
  if (rel.y < MIN_RISE || rel.y < length * (chosen ? AIMED_SLOPE : MIN_SLOPE)) return null;
  if (length < least) return null;
  // (a short line swings low: it may pass nearer what is underneath)
  const clearance = least < MIN_SWING ? 3.5 : CLEARANCE;

  // the highest thing under the coming arc
  let floor = 0;
  const reachAhead = clamp(rel.x * h.x + rel.z * h.z, 10, 34);
  for (const s of [0, 0.3, 0.6, 0.9, 1.2, 1.5]) {
    const at = mass.clone().addScaledVector(h, reachAhead * s);
    at.y = mass.y + 1.5;
    const y = floorBelow(physics, at);
    if (y !== null) floor = Math.max(floor, y);
  }
  const bottom = Math.max(floor + clearance + CHEST, mass.y - drop);
  // (a spot picked for him must be high enough for a long line to clear what is below)
  if (!chosen && hit.point.y - bottom < length * 0.8) return null;

  // tip the weight so that the foot of the arc falls toward the middle of the street
  const offs = [0.3, 1]
    .map((s) => corridorOffset(physics, mass.clone().addScaledVector(h, reachAhead * s), right))
    .filter((v): v is number => v !== null);
  const off = offs.length ? clamp(offs.reduce((a, b) => a + b, 0) / offs.length, -11, 11) : 0;
  // where the foot should fall, sideways of the bite: the middle of the street, kept a
  // little toward the side of a spot the player picked himself
  const lateral = (off - rel.dot(right)) * (1 - keep * 0.4);
  const tip = clamp(lateral / length, -TIP, TIP);
  const down = right.multiplyScalar(tip);
  down.y = -Math.sqrt(1 - tip * tip);

  // caught low down, some line is drawn in on the way down, never to a stub
  const target = Math.max(least, Math.min(length, Math.max(hit.point.y - bottom, length * 0.93)));
  return { point: hit.point.clone(), normal: hit.normal.clone(), pivot: hit.point.clone(), down, length, target, reel: REEL, least };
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

/** bring the course round, keeping speed and keeping to the line: used for steering and for gliding past walls */
export function swingTurn(mass: Vector3, velocity: Vector3, anchor: Anchor, angle: number) {
  // about the line itself, which at the foot of an arc is as good as the vertical
  velocity.applyAxisAngle(anchor.pivot.clone().sub(mass).normalize(), angle);
}

/**
 * One physics step of the pendulum. `mass` is the hanging point of the body.
 * Returns the displacement to apply; `velocity` is updated. The line does not
 * spring: it gives only while a fast catch runs some silk out, and otherwise
 * holds the body at its length or, when the body rides inside it, is drawn in.
 */
export function swingStep(dt: number, mass: Vector3, velocity: Vector3, anchor: Anchor, forward: boolean): Vector3 {
  const steps = 4, h = dt / steps, pos = mass.clone(), c = anchor.pivot;
  const n = new Vector3();
  for (let i = 0; i < steps; i++) {
    n.copy(pos).sub(c);
    let dist = n.length();
    n.divideScalar(dist || 1);
    const hang = n.dot(anchor.down);
    // a moment of float over the top of an arc, full weight through the bottom
    const float = clamp(1 - Math.abs(velocity.y) / 12, 0, 1) * clamp((0.85 - hang) / 0.6, 0, 1);
    velocity.addScaledVector(anchor.down, SWING_GRAVITY * (1 - 0.3 * float) * h);
    const speed = velocity.length();
    // pumping: push harder through the bottom of the arc
    const low = clamp((hang - 0.45) / 0.5, 0, 1);
    if (forward && speed > 6 && speed < 50) velocity.addScaledVector(velocity, (low * 17 * h) / speed);
    velocity.multiplyScalar(1 - 0.001 * speed * h);

    // line drawn in, slowly; a shorter pendulum swings quicker
    if (anchor.length > anchor.target && dist > anchor.length - 0.3) {
      const next = Math.max(anchor.target, anchor.length - anchor.reel * h);
      velocity.multiplyScalar(1 + (anchor.length / next - 1) * 0.35);
      anchor.length = next;
    }

    // what is left of a fall's speed along the line when it comes taut is taken up over a few
    // steps, never at once: the silk runs out meanwhile, and does not come back
    const out = velocity.dot(n);
    let braking = false;
    if (dist > anchor.length - 0.05 && out > 0) {
      const cut = Math.min(out, CATCH * h);
      velocity.addScaledVector(n, -cut);
      braking = out > cut;
    }
    pos.addScaledVector(velocity, h);
    n.copy(pos).sub(c);
    dist = n.length();
    n.divideScalar(dist || 1);
    if (dist > anchor.length) {
      if (braking) anchor.length = dist;
      else {
        // back onto the sphere, the speed carried round with it
        pos.copy(c).addScaledVector(n, anchor.length);
        const speed = velocity.length();
        if (velocity.dot(n) > 0) velocity.addScaledVector(n, -velocity.dot(n)).setLength(speed);
      }
    } else if (dist < anchor.length - 0.05) {
      // riding inside it: the loose silk is drawn in, which never pulls on him
      anchor.length = Math.max(dist, anchor.length - 16 * h, (anchor.least ?? MIN_SWING) * 0.8);
    }
  }
  anchor.stretch = 0;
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
