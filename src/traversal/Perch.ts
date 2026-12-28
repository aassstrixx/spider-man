// Point pull (the zip button): which spot the crosshair offers to fly to, and the
// path that takes the hero there. A spot is something he can end on: the edge or
// corner of a roof, the top of a lamp, pole, tank or vehicle, a clear patch of
// floor, or a wall to cling to. Spots are read off the real surfaces around the
// aim, so it works for whatever the city is built of.
import { Vector3 } from 'three';
import type { Physics } from '../physics/Physics';
import type { Follow, Grapple } from './Grapple';
import { clamp, UP } from '../core/math';
import { playEdge } from '../world/layout';

export const ZIP_RANGE = 75;
const ZIP_NEAR = 4;

export interface Spot {
  /** where the feet come to rest */
  stand: Vector3;
  /** where the lines bite */
  bite: Vector3;
  /** out of the face held: for an edge, the side the drop is on */
  normal: Vector3;
  kind: 'ledge' | 'thing' | 'ground' | 'wall';
  /** the spot is on something that moves: where the bite is now */
  follow?: Follow;
}

interface Seen { point: Vector3; normal: Vector3; thing: boolean; follow?: Follow }

const DOWN = new Vector3(0, -1, 0);

function cast(physics: Physics, grapple: Grapple | null, from: Vector3, dir: Vector3): Seen | null {
  const wall = physics.raycast(from, dir, ZIP_RANGE + 12);
  const thing = grapple?.raycast(from, dir, wall?.distance ?? ZIP_RANGE + 12);
  if (thing) return { point: thing.point, normal: thing.normal, thing: true, follow: thing.follow };
  return wall && wall.distance > 0.01 ? { point: wall.point, normal: wall.normal, thing: false } : null;
}

/** is there floor within a step of height `y` under this point */
function floorAt(physics: Physics, at: Vector3, y: number): boolean {
  const hit = physics.raycast(new Vector3(at.x, y + 0.6, at.z), DOWN, 1.3);
  return !!hit && hit.distance > 0.01;
}

/** how far from `from` the floor at height `y` runs out along `dir`, up to `reach` */
function edgeAt(physics: Physics, from: Vector3, dir: Vector3, reach: number): number | null {
  if (floorAt(physics, from.clone().addScaledVector(dir, reach), from.y)) return null;
  let on = 0, off = reach;
  for (let i = 0; i < 6; i++) {
    const mid = (on + off) / 2;
    if (floorAt(physics, from.clone().addScaledVector(dir, mid), from.y)) on = mid;
    else off = mid;
  }
  return on;
}

/** what can be made of a point the eye has found */
function read(physics: Physics, grapple: Grapple | null, seen: Seen, chest: Vector3, plain = false): Spot | null {
  const d = seen.point.distanceTo(chest);
  if (d < ZIP_NEAR || d > ZIP_RANGE || playEdge(seen.point.x, seen.point.z).d < 0) return null;
  const n = seen.normal.clone().normalize(), point = seen.point;
  const toward = chest.clone().sub(point).setY(0).normalize();
  let spot: Spot;
  if (seen.thing) {
    // the top of whatever it is, if that is close above
    const probe = point.clone().add(new Vector3(0, 1.5, 0));
    const a = grapple?.raycast(probe, DOWN, 1.55), b = physics.raycast(probe, DOWN, 1.55);
    let top: Vector3 | null = a && a.point.y >= point.y - 0.05 ? a.point : null;
    if (b && b.distance > 0.01 && b.point.y >= point.y - 0.05 && (!top || b.point.y > top.y)) top = b.point;
    const stand = (top ?? point).clone();
    spot = { stand, bite: stand.clone(), normal: toward, kind: 'thing', follow: seen.follow };
    // (the line is followed where it bites, the feet keep their offset from it)
    if (seen.follow) spot.bite.copy(point);
  } else if (n.y > 0.7) {
    // floor or roof: an edge close by is taken in preference to the flat
    let best: { dir: Vector3; at: number } | null = null;
    for (let k = 0; k < 8; k++) {
      const dir = new Vector3(Math.sin((k * Math.PI) / 4), 0, Math.cos((k * Math.PI) / 4));
      const at = plain ? null : edgeAt(physics, point, dir, 1.1);
      if (at !== null && (!best || at < best.at)) best = { dir, at };
    }
    if (best) {
      const stand = point.clone().addScaledVector(best.dir, best.at - 0.28);
      spot = { stand, bite: stand.clone(), normal: best.dir, kind: 'ledge' };
    } else spot = { stand: point.clone(), bite: point.clone(), normal: toward, kind: 'ground' };
  } else if (n.y > -0.5) {
    const out = n.clone().setY(0).normalize();
    // close under the top of the wall: up onto its edge
    const probe = point.clone().addScaledVector(out, -0.3).add(new Vector3(0, 1.1, 0));
    const top = plain ? null : physics.raycast(probe, DOWN, 1.3);
    if (top && top.distance > 0.02 && top.normal.y > 0.7 && top.point.y >= point.y - 0.2) {
      const stand = point.clone().addScaledVector(out, -0.28).setY(top.point.y);
      // and along the edge to the corner, when one is near
      const along = new Vector3().crossVectors(UP, out).normalize();
      for (const s of [1, -1]) {
        const dir = along.clone().multiplyScalar(s);
        const at = edgeAt(physics, stand, dir, 1.1);
        if (at === null) continue;
        stand.addScaledVector(dir, at - 0.3);
        break;
      }
      spot = { stand, bite: stand.clone(), normal: out, kind: 'ledge' };
    } else spot = { stand: point.clone().addScaledVector(out, 0.45).add(new Vector3(0, -0.9, 0)), bite: point.clone(), normal: out, kind: 'wall' };
  } else return null;

  if (spot.kind !== 'wall' && (physics.inside(spot.stand.clone().add(new Vector3(0, 0.45, 0))) || physics.inside(spot.stand.clone().add(new Vector3(0, 1.4, 0))))) return null;
  // the hand must see the spot
  const mark = spot.bite.clone().addScaledVector(spot.normal, 0.12);
  mark.y += spot.kind === 'wall' ? 0 : 0.15;
  const to = mark.clone().sub(chest);
  const len = to.length();
  const way = physics.raycast(chest, to.divideScalar(len), len - 0.15);
  if (way && way.point.distanceTo(mark) > (seen.thing ? 0.8 : 0.35)) return null;
  return spot;
}

/** how far round his feet a place to sit on is looked for */
const NEAR = [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5], [1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]] as const;

/**
 * The place to crouch on within a step of the feet: the top of a pole, lamp or
 * fitting, or the edge of whatever he is standing on. Null out on the flat.
 */
/** something at the height of the feet within a body's width of them */
function beside(physics: Physics, feet: Vector3): Vector3 | null {
  for (const r of [0.3, 0.5]) {
    for (let k = 0; k < 16; k++) {
      const at = new Vector3(feet.x + Math.sin((k * Math.PI) / 8) * r, feet.y + 0.6, feet.z + Math.cos((k * Math.PI) / 8) * r);
      const hit = physics.raycast(at, DOWN, 0.9);
      if (hit && hit.distance > 0.01 && Math.abs(hit.point.y - feet.y) < 0.25) return hit.point;
    }
  }
  return null;
}

export function perchNear(physics: Physics, grapple: Grapple | null, feet: Vector3): Spot | null {
  if (grapple) {
    for (const [x, z] of NEAR) {
      const from = new Vector3(feet.x + x, feet.y + 0.8, feet.z + z);
      const top = grapple.raycast(from, DOWN, 1.5);
      // a thing he is on or at, not the roof beneath him showing through
      if (!top || Math.abs(top.point.y - feet.y) > 0.7) continue;
      return { stand: top.point.clone(), bite: top.point.clone(), normal: new Vector3(x, 0, z).normalize(), kind: 'thing', follow: top.follow };
    }
  }
  let seat = feet;
  if (!floorAt(physics, feet, feet.y)) {
    // resting on the rim of something with his middle out over the drop: the rim is the seat
    const rim = beside(physics, feet);
    if (!rim) return null;
    seat = rim;
  }
  let best: { dir: Vector3; at: number } | null = null;
  for (let k = 0; k < 16; k++) {
    const dir = new Vector3(Math.sin((k * Math.PI) / 8), 0, Math.cos((k * Math.PI) / 8));
    const at = edgeAt(physics, seat, dir, 1.6);
    if (at !== null && (!best || at < best.at)) best = { dir, at };
  }
  if (!best) return null;
  let stand = seat.clone().addScaledVector(best.dir, best.at - 0.24);
  // where the floor ends against a parapet, the seat is up on top of it, at its outer edge
  const past = seat.clone().addScaledVector(best.dir, best.at + 0.12);
  const top = physics.raycast(past.setY(seat.y + 1.5), DOWN, 1.3);
  if (top && top.distance > 0.01 && top.normal.y > 0.7) {
    const on = edgeAt(physics, top.point, best.dir, 1.2);
    stand = top.point.clone().addScaledVector(best.dir, on === null ? 0 : Math.max(-0.1, on - 0.24));
  }
  return { stand, bite: stand.clone(), normal: best.dir, kind: 'ledge' };
}

/** which crouches suit a spot: by how narrow it is and whether there is a drop to look down */
export function crouches(physics: Physics, grapple: Grapple | null, spot: Spot): string[] {
  if (spot.kind === 'thing') {
    let around = 0;
    for (const [x, z] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
      const from = new Vector3(spot.stand.x + x, spot.stand.y + 0.5, spot.stand.z + z);
      if (grapple?.raycast(from, DOWN, 0.9) || floorAt(physics, from, spot.stand.y)) around++;
    }
    return around < 3 ? ['perch_pole', 'perch'] : ['perch', 'perch_knees'];
  }
  if (spot.kind !== 'ledge') return ['perch', 'perch_knees'];
  const over = spot.stand.clone().addScaledVector(spot.normal, 0.8);
  over.y += 0.3;
  return physics.raycast(over, DOWN, 4) ? ['perch', 'perch_knees'] : ['perch', 'perch_knees', 'perch_peer'];
}

// ---------------------------------------------------------------- the way there
export interface Path {
  p0: Vector3; v0: Vector3; p1: Vector3; v1: Vector3;
  /** seconds */
  time: number;
  /** how far the middle is lifted to clear what lies between */
  lift: number;
}

/** feet position a share `u` (0..1) of the way along */
export function pathAt(path: Path, u: number, out = new Vector3()): Vector3 {
  const u2 = u * u, u3 = u2 * u, t = path.time;
  out.copy(path.p0).multiplyScalar(2 * u3 - 3 * u2 + 1)
    .addScaledVector(path.v0, (u3 - 2 * u2 + u) * t)
    .addScaledVector(path.p1, -2 * u3 + 3 * u2)
    .addScaledVector(path.v1, (u3 - u2) * t);
  // a hump with no speed of its own at either end
  out.y += path.lift * 16 * u2 * (1 - u) * (1 - u);
  return out;
}

/** the pull is flown against the world until this share of it: the last goes straight on to the spot */
export const CLOSING = 0.86;

/** whether the body as a whole passes: the rays of `clearWay` slip past corners and lips */
function clearBody(physics: Physics, path: Path): boolean {
  const last = pathAt(path, 0), at = new Vector3();
  for (let i = 1; i <= 20; i++) {
    pathAt(path, (i / 20) * CLOSING, at);
    if (physics.swept(last, at)) return false;
    last.copy(at);
  }
  return true;
}

function clearWay(physics: Physics, path: Path): boolean {
  const last = pathAt(path, 0), at = new Vector3();
  for (let i = 1; i <= 11; i++) {
    pathAt(path, (i / 12), at);
    const way = at.clone().sub(last);
    const len = way.length();
    if (len > 0.05) {
      way.divideScalar(len);
      // as wide as the body: its two sides and its height
      const side = new Vector3(-way.z, 0, way.x).normalize().multiplyScalar(0.42);
      for (const [h, s] of [[0.35, 0], [1.25, 0], [0.8, 1], [0.8, -1]]) {
        const from = last.clone().addScaledVector(side, s);
        from.y += h;
        if (physics.raycast(from, way, len + 0.25)) return false;
      }
    }
    last.copy(at);
  }
  return true;
}

/**
 * A flight from where the feet are, at the present speed, to the spot: quick in
 * the middle, arriving from a side it can be landed on. Null when something is
 * in the way that no arc gets over.
 */
export function plan(physics: Physics, feet: Vector3, velocity: Vector3, spot: Spot, grounded: boolean): Path | null {
  const dir = spot.stand.clone().sub(feet);
  const d = dir.length();
  dir.divideScalar(d || 1);
  const flat = new Vector3(dir.x, 0, dir.z).normalize();
  // it starts as he is moving now, so the lines take him up without a jolt
  const v0 = velocity.clone().clampLength(0, 32);
  if (grounded) v0.y = Math.max(v0.y, 5);
  const v1 = spot.kind === 'ledge' ? spot.normal.clone().multiplyScalar(-5).add(new Vector3(0, -5, 0))
    : spot.kind === 'wall' ? spot.normal.clone().multiplyScalar(-9).add(new Vector3(0, 1, 0))
      : spot.kind === 'thing' ? flat.clone().multiplyScalar(5).add(new Vector3(0, -5, 0))
        : flat.clone().multiplyScalar(13).add(new Vector3(0, -6, 0));
  const path: Path = { p0: feet.clone(), v0, p1: spot.stand.clone(), v1, time: clamp(0.24 + d / 46, 0.36, 1.5), lift: 0 };
  const quick = path.time;
  // the higher it must go over something, the longer it takes, or the hump would snap
  const lifted = (lift: number) => { path.lift = lift; path.time = Math.max(quick, Math.sqrt(lift * 0.19)); return path; };
  // the lowest arc the whole body passes along; failing that, the lowest that looks clear
  let fair: number | null = null;
  for (const lift of [0, 1, 2.5, 6, 11]) {
    if (!clearWay(physics, lifted(lift))) continue;
    if (clearBody(physics, path)) return path;
    fair ??= lift;
  }
  return fair === null ? null : lifted(fair);
}

/**
 * The spot the crosshair offers. An edge or a fitting just beside the aim is
 * preferred to the blank wall or flat floor under it. `origin`/`dir` are the
 * camera's line of sight.
 */
export function findPerch(physics: Physics, grapple: Grapple | null, chest: Vector3, origin: Vector3, dir: Vector3): Spot | null {
  const d = dir.clone().normalize();
  const skip = Math.max(0, chest.clone().sub(origin).dot(d));
  const from = origin.clone().addScaledVector(d, skip);
  // the mark settles on an edge or a thing only when the crosshair is practically on it
  const under = (spot: Spot) => {
    const to = spot.bite.clone().sub(origin), along = to.dot(d);
    return along > 0 && to.addScaledVector(d, -along).length() < along * 0.035;
  };
  const perchable = (spot: Spot | null | undefined): spot is Spot => !!spot && (spot.kind === 'thing' || spot.kind === 'ledge') && under(spot);
  const seen = cast(physics, grapple, from, d);
  let centre = seen && read(physics, grapple, seen, chest);
  if (perchable(centre)) return centre;
  if (seen && centre && !under(centre)) centre = read(physics, grapple, seen, chest, true);
  // nothing special dead ahead: look a hair's width round the aim
  const right = new Vector3().crossVectors(d, UP).normalize();
  const over = new Vector3().crossVectors(right, d);
  // upward first: that is where edges are
  for (const k of [0, 1, 5, 2, 4, 3]) {
    const a = (k * Math.PI) / 3;
    const ray = d.clone().addScaledVector(over, Math.cos(a) * 0.025).addScaledVector(right, Math.sin(a) * 0.025).normalize();
    const s = cast(physics, grapple, from, ray);
    const spot = s && read(physics, grapple, s, chest);
    if (perchable(spot)) return spot;
  }
  return centre && under(centre) ? centre : null;
}
