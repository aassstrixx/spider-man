// Grapple-tether physics: anchor search, rope planning and the pendulum.
//
// The line is drawn to a real surface (`point`), but the body swings about a
// `pivot` placed ahead, over the middle of the street, so that an arc runs down
// the street instead of into the wall it hangs from. The rope length is chosen
// from where the bottom of that arc will be, so that it clears whatever is below.
import { Vector3 } from 'three';
import type { Physics, Hit } from '../physics/Physics';
import { clamp, UP } from '../core/math';

export const SWING_GRAVITY = 32;
export const MAX_RANGE = 95;
/** height the feet should keep above the street or a roof at the bottom of an arc */
export const CLEARANCE = 6;
export const TOP_SPEED = 60;
const CHEST = 1.3;

export interface Anchor {
  point: Vector3;
  normal: Vector3;
  pivot: Vector3;
  /** current rope length, measured to the pivot */
  length: number;
  target: number;
  /** how fast the rope is being taken in, m/s */
  reel: number;
}

export interface Search {
  /** -1 or 1: the side of the street the next line should prefer */
  side?: number;
  /** only ask whether anything is in reach */
  probe?: boolean;
  /** last resort: look all the way round, and lower */
  wide?: boolean;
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
  const consider = (dir: Vector3, bonus: number) => {
    const h = physics.raycast(from, dir, MAX_RANGE);
    if (!h) return;
    const rise = h.point.y - from.y;
    if (rise < (search.wide ? 2.5 : 5) || h.distance < (search.wide ? 6 : 9) || h.normal.y > 0.9) return;
    const dx = h.point.x - from.x, dz = h.point.z - from.z;
    const ahead = dx * flat.x + dz * flat.z, across = dx * flat.z - dz * flat.x;
    let score = bonus - Math.abs(h.distance - 36) * 0.03 + Math.min(rise, 32) * 0.04 - Math.max(0, rise - 48) * 0.025 + clamp(ahead / 16, -1.3, 1);
    if (search.side && Math.sign(across) === search.side && Math.abs(across) > 3) score += 0.45;
    if (score > bestScore) { bestScore = score; best = h; }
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
function corridorOffset(physics: Physics, at: Vector3, right: Vector3): number | null {
  const REACH = 26, ROOM = 11;
  const r = physics.raycast(at, right, REACH), l = physics.raycast(at, right.clone().negate(), REACH);
  if (r && l) return (r.distance - l.distance) / 2;
  if (l && l.distance < ROOM) return ROOM - l.distance;
  if (r && r.distance < ROOM) return r.distance - ROOM;
  return null;
}

/**
 * Plan the rope for a hit. Returns null when no safe swing can be hung from it,
 * unless the player chose the spot (`chosen`): then the line bites exactly
 * there, and safety is left to where the pivot goes and how short the rope is.
 * `drop` is how far below the present height the arc may dip.
 */
export function makeAnchor(physics: Physics, hit: Hit, mass: Vector3, velocity: Vector3, heading: Vector3, drop: number, chosen = false): Anchor | null {
  const h = new Vector3(heading.x, 0, heading.z).normalize();
  const right = new Vector3(-h.z, 0, h.x);
  const rel = hit.point.clone().sub(mass);
  let ahead = clamp(rel.x * h.x + rel.z * h.z, 12, 38);
  // the pivot goes over the middle of the street
  const offs = [0.3, 1]
    .map((s) => corridorOffset(physics, mass.clone().addScaledVector(h, ahead * s), right))
    .filter((v): v is number => v !== null);
  const off = offs.length ? clamp(offs.reduce((a, b) => a + b, 0) / offs.length, -11, 11) : clamp(rel.dot(right), -8, 8) * 0.4;

  // the highest thing under the coming arc
  let floor = 0;
  for (const s of [0, 0.3, 0.6, 0.9, 1.2, 1.5]) {
    const at = mass.clone().addScaledVector(h, ahead * s).addScaledVector(right, off * Math.min(1, s * 1.4));
    at.y = mass.y + 1.5;
    const y = floorBelow(physics, at);
    if (y !== null) floor = Math.max(floor, y);
  }
  const bottom = Math.max(floor + CLEARANCE + CHEST, mass.y - drop);

  const pivot = mass.clone().addScaledVector(h, ahead).addScaledVector(right, off);
  pivot.y = Math.min(Math.max(hit.point.y, bottom + 14), Math.max(hit.point.y + 16, mass.y + 12));
  // a long rope swings slowly: keep it to a lively length
  pivot.y = Math.min(pivot.y, bottom + 55);
  if (chosen) pivot.y = Math.max(pivot.y, bottom + 12);
  const fit = pivot.y - bottom;
  if (fit < 7 && !chosen) return null;

  const length = mass.distanceTo(pivot);
  const target = clamp(Math.min(length * 0.97, fit), 6, MAX_RANGE);
  const time = ahead / Math.max(14, Math.hypot(velocity.x, velocity.z));
  return {
    point: hit.point.clone(), normal: hit.normal.clone(), pivot, length, target,
    reel: clamp((length - target) / Math.max(0.3, time * 0.8), 14, 44),
  };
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
  velocity.copy(tangent).multiplyScalar(clamp(speed, 15, TOP_SPEED));
}

/** turn the arc about the vertical, keeping speed: used for steering and for gliding past walls */
export function swingTurn(mass: Vector3, velocity: Vector3, anchor: Anchor, angle: number) {
  velocity.applyAxisAngle(UP, angle);
  anchor.pivot.sub(mass).applyAxisAngle(UP, angle).add(mass);
}

/**
 * One physics step of the pendulum. `mass` is the hanging point of the body.
 * Returns the displacement to apply; `velocity` is updated.
 */
export function swingStep(dt: number, mass: Vector3, velocity: Vector3, anchor: Anchor, forward: boolean): Vector3 {
  velocity.y -= SWING_GRAVITY * dt;
  const radial = mass.clone().sub(anchor.pivot).normalize();
  const speed = velocity.length();
  // pumping: push harder through the bottom of the arc
  const bottom = clamp((-radial.y - 0.6) / 0.4, 0, 1);
  if (forward && speed > 6 && speed < 46) velocity.addScaledVector(velocity, (bottom * 13 * dt) / speed);
  velocity.multiplyScalar(1 - 0.0012 * speed * dt);

  // reel the rope in gradually; shortening it speeds the swing up
  if (anchor.length > anchor.target) {
    const next = Math.max(anchor.target, anchor.length - anchor.reel * dt);
    const gain = 1 + (anchor.length / next - 1) * (speed < 40 ? 0.5 : 0.15);
    velocity.multiplyScalar(gain);
    anchor.length = next;
  }

  const nextPos = mass.clone().addScaledVector(velocity, dt);
  const d = nextPos.clone().sub(anchor.pivot);
  const dist = d.length();
  if (dist > anchor.length) {
    d.multiplyScalar(1 / dist);
    nextPos.copy(anchor.pivot).addScaledVector(d, anchor.length);
    const out = velocity.dot(d);
    if (out > 0) velocity.addScaledVector(d, -out);
  }
  if (velocity.length() > TOP_SPEED) velocity.setLength(TOP_SPEED);
  return nextPos.sub(mass);
}

export function releaseImpulse(velocity: Vector3) {
  if (velocity.y > 0) {
    velocity.multiplyScalar(1.06);
    velocity.y += 5;
  } else velocity.y += 3;
}
