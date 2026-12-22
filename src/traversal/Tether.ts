// Grapple-tether physics: anchor search, pendulum constraint and zip pull.
import { Vector3 } from 'three';
import type { Physics, Hit } from '../physics/Physics';
import { clamp } from '../core/math';

export const SWING_GRAVITY = 32;
export const MAX_RANGE = 95;

export interface Anchor { point: Vector3; length: number; target: number }

/**
 * Pick a real surface to hook onto: a fan of rays around the desired heading,
 * scored for comfortable distance, height gain and alignment.
 */
export function findAnchor(physics: Physics, from: Vector3, heading: Vector3, aim: Vector3 | null): Hit | null {
  let best: Hit | null = null, bestScore = -1e9;
  const flat = new Vector3(heading.x, 0, heading.z);
  if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1);
  const base = Math.atan2(flat.x, flat.z);
  const consider = (dir: Vector3, bonus: number) => {
    const h = physics.raycast(from, dir, MAX_RANGE);
    if (!h) return;
    const rise = h.point.y - from.y;
    if (rise < 5 || h.distance < 9 || h.normal.y > 0.9) return;
    const ahead = (h.point.x - from.x) * flat.x + (h.point.z - from.z) * flat.z;
    const score = bonus - Math.abs(h.distance - 36) * 0.03 + Math.min(rise, 35) * 0.035 + Math.sign(ahead) * 0.8;
    if (score > bestScore) { bestScore = score; best = h; }
  };
  if (aim) consider(aim, 1.4);
  for (const az of [0, 0.25, -0.25, 0.55, -0.55, 0.95, -0.95, 1.45, -1.45]) {
    for (const el of [0.45, 0.75, 1.05, 1.3]) {
      const a = base + az, c = Math.cos(el);
      consider(new Vector3(Math.sin(a) * c, Math.sin(el), Math.cos(a) * c), -Math.abs(az) * 0.9);
    }
  }
  return best;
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
  return { point, length, target };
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
  velocity.multiplyScalar(1 - 0.0016 * speed * dt);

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
