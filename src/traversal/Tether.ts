// Grapple-tether physics: anchor search, pendulum constraint and zip pull.
import { Vector3 } from 'three';
import type { Physics, Hit } from '../physics/Physics';
import { clamp } from '../core/math';

export const SWING_GRAVITY = 32;
export const MAX_RANGE = 95;

export interface Anchor { point: Vector3; normal: Vector3; length: number; target: number }

export interface Search {
  /** -1 or 1: the side of the street the next line should prefer */
  side?: number;
  /** only ask whether anything is in reach */
  probe?: boolean;
}

/**
 * Pick a real surface to hook onto: a fan of rays around the desired heading,
 * scored for a comfortable swing (ahead, well above, not a wall met head on),
 * alternating sides, and finally checked so that the arc does not run into a building.
 */
export function findAnchor(physics: Physics, from: Vector3, heading: Vector3, aim: Vector3 | null, search: Search = {}): Hit | null {
  const found: { hit: Hit; score: number }[] = [];
  const flat = new Vector3(heading.x, 0, heading.z);
  if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1);
  flat.normalize();
  const base = Math.atan2(flat.x, flat.z);
  const consider = (dir: Vector3, bonus: number) => {
    const h = physics.raycast(from, dir, MAX_RANGE);
    if (!h) return;
    const rise = h.point.y - from.y;
    if (rise < 5 || h.distance < 9 || h.normal.y > 0.9) return;
    const dx = h.point.x - from.x, dz = h.point.z - from.z;
    const ahead = dx * flat.x + dz * flat.z, across = dx * flat.z - dz * flat.x;
    let score = bonus - Math.abs(h.distance - 36) * 0.03 + Math.min(rise, 32) * 0.04 - Math.max(0, rise - 48) * 0.025 + clamp(ahead / 16, -1.3, 1);
    // a wall square in front would be swung straight into
    if (-(h.normal.x * flat.x + h.normal.z * flat.z) > 0.75 && Math.abs(across) < 8 && h.distance < 48) score -= 1.4;
    if (search.side && Math.sign(across) === search.side && Math.abs(across) > 3) score += 0.45;
    found.push({ hit: h, score });
  };
  if (aim) consider(aim, 1.6);
  for (const az of [0, 0.25, -0.25, 0.55, -0.55, 0.95, -0.95, 1.45, -1.45]) {
    for (const el of [0.45, 0.75, 1.05, 1.3]) {
      const a = base + az, c = Math.cos(el);
      consider(new Vector3(Math.sin(a) * c, Math.sin(el), Math.cos(a) * c), -Math.abs(az) * 0.8);
    }
  }
  found.sort((a, b) => b.score - a.score);
  if (search.probe) return found[0]?.hit ?? null;
  let best: Hit | null = null, bestScore = -1e9;
  for (const c of found.slice(0, 6)) {
    if (c.score <= bestScore) break;
    const score = c.score - arcBlocked(physics, from, c.hit.point, flat) * 2.2;
    if (score > bestScore) { bestScore = score; best = c.hit; }
  }
  return best;
}

/** how many of the two chords of the coming arc are obstructed */
function arcBlocked(physics: Physics, mass: Vector3, anchor: Vector3, flat: Vector3): number {
  const length = Math.min(mass.distanceTo(anchor), Math.max(8, anchor.y - 4));
  const bottom = new Vector3((mass.x + anchor.x) / 2, anchor.y - length, (mass.z + anchor.z) / 2);
  const rise = bottom.clone().addScaledVector(flat, length * 0.75);
  rise.y += length * 0.3;
  let n = 0;
  for (const [a, b] of [[mass, bottom], [bottom, rise]]) {
    const d = b.clone().sub(a);
    const len = d.length();
    if (len > 1 && physics.raycast(a, d.divideScalar(len), len)) n++;
  }
  return n;
}

/** Build the rope for a hit: never longer than what clears the ground. */
export function makeAnchor(physics: Physics, hit: Hit, mass: Vector3): Anchor {
  const point = hit.point.clone();
  const length = point.distanceTo(mass);
  const mid = new Vector3((point.x + mass.x) / 2, mass.y, (point.z + mass.z) / 2);
  const down = new Vector3(0, -1, 0);
  const under = physics.raycast(mid, down, 400);
  const own = physics.raycast(mass, down, 400);
  const ground = Math.max(under ? under.point.y : 0, own ? own.point.y : 0);
  const clear = point.y - ground - 3.5;
  const target = clamp(Math.min(length * 0.94, clear), 7, MAX_RANGE);
  return { point, normal: hit.normal.clone(), length, target };
}

/** Redirect incoming momentum along the arc so attaching never kills speed. */
export function attachImpulse(velocity: Vector3, mass: Vector3, anchor: Anchor, heading: Vector3) {
  const radial = mass.clone().sub(anchor.point).normalize();
  const speed = velocity.length();
  const tangent = velocity.clone().addScaledVector(radial, -velocity.dot(radial));
  if (tangent.lengthSq() < 4) tangent.copy(heading).addScaledVector(radial, -heading.dot(radial)).multiplyScalar(8);
  const keep = Math.max(speed * 0.88, tangent.length(), 14);
  velocity.copy(tangent.normalize().multiplyScalar(keep));
}

/**
 * One physics step of the pendulum. `mass` is the hanging point of the body.
 * Returns the displacement to apply; `velocity` is updated.
 */
export function swingStep(dt: number, mass: Vector3, velocity: Vector3, anchor: Anchor, wish: Vector3, forward: boolean): Vector3 {
  velocity.y -= SWING_GRAVITY * dt;
  const radial = mass.clone().sub(anchor.point).normalize();

  if (wish.lengthSq() > 0) {
    // steering acts only perpendicular to the rope
    const steer = wish.clone().addScaledVector(radial, -wish.dot(radial));
    velocity.addScaledVector(steer, 17 * dt);
  }
  const speed = velocity.length();
  // pumping: push harder through the bottom of the arc
  const bottom = clamp((-radial.y - 0.6) / 0.4, 0, 1);
  if (forward && speed > 6 && speed < 52) velocity.addScaledVector(velocity, (bottom * 13 * dt) / speed);
  velocity.multiplyScalar(1 - 0.0012 * speed * dt);

  // reel the rope in gradually; shortening it speeds the swing up
  if (anchor.length > anchor.target) {
    const next = Math.max(anchor.target, anchor.length - 22 * dt);
    const gain = 1 + (anchor.length / next - 1) * 0.55;
    velocity.multiplyScalar(gain);
    anchor.length = next;
  }

  const nextPos = mass.clone().addScaledVector(velocity, dt);
  const d = nextPos.clone().sub(anchor.point);
  const dist = d.length();
  if (dist > anchor.length) {
    d.multiplyScalar(1 / dist);
    nextPos.copy(anchor.point).addScaledVector(d, anchor.length);
    const out = velocity.dot(d);
    if (out > 0) velocity.addScaledVector(d, -out);
  }
  if (velocity.length() > 68) velocity.setLength(68);
  return nextPos.sub(mass);
}

export function releaseImpulse(velocity: Vector3) {
  if (velocity.y > 0) {
    velocity.multiplyScalar(1.07);
    velocity.y += 4;
  } else velocity.y += 2;
}
