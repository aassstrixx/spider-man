// Looking ahead along the flight path: bend it past walls and corners before
// they are met, and keep a body's width from the facades running alongside.
import { Vector3 } from 'three';
import type { Physics, Hit } from '../physics/Physics';
import { clamp, UP } from '../core/math';

/** the nearest wall within `dist` on the way of a body moving toward `dir` (flat, unit) */
function blocked(physics: Physics, pos: Vector3, dir: Vector3, dist: number): Hit | null {
  const side = new Vector3(-dir.z, 0, dir.x);
  let best: Hit | null = null;
  for (const [s, h] of [[0, 1.3], [0.9, 1], [-0.9, 1], [0, 0.1]]) {
    const hit = physics.raycast(pos.clone().addScaledVector(side, s).add(new Vector3(0, h, 0)), dir, dist);
    if (hit && Math.abs(hit.normal.y) < 0.45 && (!best || hit.distance < best.distance)) best = hit;
  }
  return best;
}

/** how far the way is open toward `dir` (flat, unit), up to `dist`, for a body's width */
export function room(physics: Physics, pos: Vector3, dir: Vector3, dist: number): { free: number; normal: Vector3 | null } {
  const hit = blocked(physics, pos, dir, dist);
  return hit ? { free: hit.distance, normal: hit.normal } : { free: dist, normal: null };
}

/**
 * Turns `velocity` away from anything it is about to hit. Returns the angle it
 * was turned by (so a rope can be turned with it). When there is no way round,
 * the flight is slowed; it is lifted only when something could lift it (`lift`:
 * a line or the wing). A body with nothing to hold never rises off thin air.
 */
export function steerClear(physics: Physics, pos: Vector3, velocity: Vector3, dt: number, gain = 1, meetHeadOn = false, lift = true): number {
  const speed = Math.hypot(velocity.x, velocity.z);
  // alongside: a gentle push off facades that are close enough to clip
  const dir = speed > 0.5 ? new Vector3(velocity.x, 0, velocity.z).divideScalar(speed) : new Vector3(0, 0, 1);
  const right = new Vector3(-dir.z, 0, dir.x);
  for (const s of [1, -1]) {
    for (const lean of [0, 0.7]) {
      const ray = right.clone().multiplyScalar(s).addScaledVector(dir, lean).normalize();
      const hit = physics.raycast(pos.clone().add(new Vector3(0, 1, 0)), ray, 3);
      if (hit && Math.abs(hit.normal.y) < 0.45) velocity.addScaledVector(hit.normal, (3 - hit.distance) * 9 * gain * dt);
    }
  }
  if (speed < 6) return 0;
  const look = clamp(speed * 0.8, 9, 34);
  const hit = blocked(physics, pos, dir, look);
  if (!hit) return 0;
  // flying free and square at a wall is a choice: let it happen, and bounce off
  if (meetHeadOn && -(dir.x * hit.normal.x + dir.z * hit.normal.z) > 0.93) return 0;
  // try the way the wall itself suggests first
  const prefer = Math.sign(dir.z * hit.normal.x - dir.x * hit.normal.z) || 1;
  for (const a of [0.22, 0.45, 0.7, 1.0, 1.35, 1.6]) {
    for (const s of [prefer, -prefer]) {
      if (blocked(physics, pos, dir.clone().applyAxisAngle(UP, a * s), look * 0.85)) continue;
      let rate = clamp((speed / Math.max(3, hit.distance - 1)) * 2.4, 1.2, 8) * gain;
      // seen in good time, the change of course is a curve, not a jerk
      // (nor, even in a hurry, an instant about-turn)
      rate = Math.min(rate, (hit.distance > speed * 0.22 ? 165 : 190) / speed);
      const turn = s * Math.min(a + 0.05, rate * dt);
      velocity.applyAxisAngle(UP, turn);
      return turn;
    }
  }
  // boxed in: brake (and climb, on a line or a wing), so that contact, if it comes, is soft
  const brake = 1 - Math.min(0.5, (speed / Math.max(4, hit.distance)) * 0.9 * dt * gain);
  velocity.x *= brake;
  velocity.z *= brake;
  if (lift) velocity.y = Math.max(velocity.y, Math.min(14, velocity.y + 42 * dt * gain));
  return 0;
}
