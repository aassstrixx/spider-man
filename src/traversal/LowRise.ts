// Where the buildings are too low to swing from: what a long line can still take
// hold of. A far roof edge, pole, tree or water tower ahead to be drawn along
// by in a flat skim, or one roof on either side to be slung between. Every spot
// is something that is really there and in sight of the hand.
import { Vector3 } from 'three';
import type { Physics } from '../physics/Physics';
import { clamp } from '../core/math';
import { playEdge } from '../world/layout';
import type { Follow, Grapple } from './Grapple';
import { MAX_RANGE, MIN_SWING } from './Tether';

export interface Bite { point: Vector3; normal: Vector3; follow?: Follow }

/** how high over what is below a skim carries him; the dive key takes him lower */
export const SKIM_HEIGHT = 7.2;
export const SKIM_DIVE = 4;
export const SKIM_SPEED = 19;
/** a skim is let go while this much line is still out: never drawn in to the spot */
export const SKIM_LEFT = MIN_SWING + 0.5;

const DOWN = new Vector3(0, -1, 0);

/** can the hand see the spot? */
export function sighted(physics: Physics, from: Vector3, to: Vector3) {
  const way = to.clone().sub(from), len = way.length();
  const hit = physics.raycast(from, way.divideScalar(len || 1), len - 1);
  return !hit;
}

/**
 * Cast toward `az` off the heading and `el` up, and hand back what a line could
 * take there: a thing (pole, tree, tower, crane), the face met, and the roof
 * edge above that face.
 */
function cast(physics: Physics, grapple: Grapple, from: Vector3, base: number, az: number, el: number, things: boolean, visit: (b: Bite, thing: boolean) => void) {
  const a = base + az, c = Math.cos(el);
  const dir = new Vector3(Math.sin(a) * c, Math.sin(el), Math.cos(a) * c);
  const wall = physics.raycast(from, dir, MAX_RANGE);
  if (things) {
    const thing = grapple.raycast(from, dir, wall?.distance ?? MAX_RANGE);
    if (thing) { visit(thing, true); return; }
  }
  if (!wall || Math.abs(wall.normal.y) > 0.35) return;
  visit(wall, false);
  // the top of the same face
  const over = wall.point.clone().addScaledVector(wall.normal, -0.35);
  over.y += 40;
  const top = physics.raycast(over, DOWN, 40);
  if (!top || top.distance < 0.01) return;
  const edge = wall.point.clone().setY(top.point.y - 0.2);
  edge.addScaledVector(wall.normal, 0.05);
  if (sighted(physics, from, edge)) visit({ point: edge, normal: wall.normal.clone() }, false);
}

/** where a line for a skim may bite: far ahead, a little above, never to be steered into */
export function findSkim(physics: Physics, grapple: Grapple, from: Vector3, heading: Vector3, speed: number, side: number): Bite | null {
  const base = Math.atan2(heading.x, heading.z);
  // far enough that the skim has its second or so before the line is let go
  const near = SKIM_LEFT + clamp(speed, SKIM_SPEED, 40) * 0.8;
  let best: Bite | null = null, score = -1e9;
  const weigh = (b: Bite, thing: boolean) => {
    const rx = b.point.x - from.x, rz = b.point.z - from.z, rise = b.point.y - from.y;
    const d = Math.hypot(rx, rise, rz), flat = Math.hypot(rx, rz) || 1;
    if (d < near || d > MAX_RANGE || rise < 1 || rise > d * 0.62) return;
    const ahead = (rx * heading.x + rz * heading.z) / flat;
    if (ahead < 0.72 || playEdge(b.point.x, b.point.z).d < -1) return;
    const across = (rz * heading.x - rx * heading.z) / flat;
    const s = -Math.abs(d - near - 14) * 0.02 - Math.acos(Math.min(1, ahead)) * 1.6 - Math.max(0, rise - 14) * 0.04
      + (thing ? 0.25 : 0) + (Math.sign(across) === side ? 0.4 : 0);
    if (s > score) { score = s; best = b; }
  };
  for (const az of [0, 0.1, -0.1, 0.22, -0.22, 0.36, -0.36, 0.55, -0.55]) {
    for (const el of [0.04, 0.1, 0.18, 0.28, 0.42]) {
      cast(physics, grapple, from, base, az, el, Math.abs(az) < 0.3 && el > 0.05 && el < 0.3, weigh);
    }
  }
  return best;
}

/** one spot on either side ahead, high enough to throw him forward and up; null without both */
export function findTwin(physics: Physics, grapple: Grapple, from: Vector3, heading: Vector3): { left: Bite; right: Bite } | null {
  const base = Math.atan2(heading.x, heading.z);
  const pick = (side: number): Bite | null => {
    let best: Bite | null = null, score = -1e9;
    const weigh = (b: Bite, thing: boolean) => {
      const rx = b.point.x - from.x, rz = b.point.z - from.z, rise = b.point.y - from.y;
      const d = Math.hypot(rx, rise, rz), flat = Math.hypot(rx, rz) || 1;
      if (d < MIN_SWING + 1 || d > 80 || rise < 3) return;
      const ahead = (rx * heading.x + rz * heading.z) / flat, across = (rz * heading.x - rx * heading.z) / flat;
      if (ahead < 0.15 || across * side < 0.2 || playEdge(b.point.x, b.point.z).d < -1) return;
      const s = -Math.abs(d - 40) * 0.03 - Math.abs(Math.abs(across) - 0.6) + Math.min(rise, 16) * 0.05 + (thing ? 0.2 : 0);
      if (s > score) { score = s; best = b; }
    };
    // (on the heading's own scale a positive turn is to the hero's left)
    for (const az of [0.3, 0.5, 0.72, 0.95, 1.2]) {
      for (const el of [0.12, 0.24, 0.38, 0.54, 0.72]) cast(physics, grapple, from, base, -side * az, el, el > 0.2 && el < 0.6, weigh);
    }
    return best;
  };
  const left = pick(-1);
  if (!left) return null;
  const right = pick(1);
  return right ? { left, right } : null;
}
