// Player movement state machine: run, jump, tether swing, zip, glide, walls and ceilings.
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Input } from '../core/Input';
import { CAPSULE_RADIUS, CENTRE, type Physics, type Hit } from '../physics/Physics';
import { angleDiff, clamp, damp, UP } from '../core/math';
import { AIMED_SLOPE, arcClear, attachImpulse, CLEARANCE, corridorOffset, findAnchor, floorBelow, lineFor, makeAnchor, MAX_RANGE, MIN_RISE, MIN_SWING, LOW_SWING, releaseImpulse, swingStep, swingTurn, type Anchor } from '../traversal/Tether';
import { room, steerClear } from '../traversal/Avoid';
import { findSkim, findTwin, sighted, SKIM_DIVE, SKIM_HEIGHT, SKIM_LEFT, SKIM_SPEED, type Bite } from '../traversal/LowRise';
import { CLOSING, crouches, findPerch, pathAt, perchNear, plan, type Path, type Spot } from '../traversal/Perch';
import { howMany, isTrick, STYLE_NAMES, styleGroup, trickGroup, TRICKS, Variety } from './tricks';
import { StuntTag } from '../fx/StuntTag';
import { GAITS, gaitSpeed } from './gait';
import { comic, HOLD, type Character } from './CharacterModel';
import type { Grapple, Snag } from '../traversal/Grapple';
import { playEdge } from '../world/layout';
import { onLand } from '../world/city/data';
import type RAPIER from '@dimforge/rapier3d-compat';

/** how far off a wall its face is looked for from: beyond any ledge */
const OUTSIDE = 2.7;

export type Mode = 'ground' | 'air' | 'swing' | 'zip' | 'glide' | 'wallrun' | 'wall' | 'ceiling';
export interface Action { name: string; t: number; dur: number; lock: boolean; drift: Vector3 }

export interface PlayerEvents {
  tether(point: Vector3): void;
  release(speed: number): void;
  jump(): void;
  land(impact: number): void;
  zip(point: Vector3): void;
  trick(): void;
  /** a trick finished cleanly; `chain` counts them since the last landing */
  trickDone?(chain: number, auto: boolean): void;
  splash(at: Vector3): void;
  boost(): void;
}

const GRAVITY = 27;

/** places along the arc at which the shapes of a set are reached */
const ARC = [-1, -0.55, 0, 0.45, 0.95];
/** a spot a line can take: a wall or roof, or one of the things hung about the city */
type Aim = Snag & { collider?: Hit['collider'] };

/** shapes of a swing: just caught, going down, at the foot, driving up, at the top */
const SHAPES = [
  ['hang_catch', 'line_tuck_down', 'hang_long', 'swing_low', 'swing_rise'],
  ['hang_catch', 'swing', 'hang_long', 'line_split', 'line_arch'],
  ['line_two', 'line_two', 'hang_long', 'line_two_low', 'line_two_rise'],
  ['hang_catch', 'line_stride', 'line_lance', 'line_pike', 'line_star'],
  ['hang_catch', 'line_wrap', 'line_curl', 'line_kick', 'line_swan'],
  ['hang_catch', 'line_surf', 'hang_long', 'line_flag', 'line_layback'],
  ['hang_catch', 'line_tuck', 'line_lance', 'line_lsit', 'line_invert'],
  ['hang_catch', 'line_pedal', 'swing_low', 'line_hurdle', 'line_arch'],
  ['line_two', 'line_curl', 'line_two_low', 'line_lsit', 'line_invert_split'],
  ['hang_catch', 'line_dangle', 'hang_long', 'line_stride_low', 'line_sit'],
  ['hang_catch', 'swing', 'line_lance', 'line_twirl', 'line_swan'],
];
/** how near the crosshair a thing must be to count as what is being aimed at */
const SAME_SPOT = 1.1;

/** shapes that show off with the second hand free */
const ONE_HANDED = new Set(['line_star', 'line_flag', 'line_dangle', 'line_sit', 'line_invert_split', 'line_surf']);
const ramp = (v: number, from: number, to: number) => clamp((v - from) / (to - from), 0, 1);

/** the ends of the figure whose speed says whether a pose is calm or quick */
const TIPS = ['head', 'handL', 'handR', 'footL', 'footR'];
/** metres a second past which a pose goes from twos to ones, and for how long after */
const QUICK = 2, QUICK_FOR = 0.12;
/** the blows: drawn on twos like the tricks, on the ground too */
const STRIKES = new Set(['punch1', 'punch2', 'kick', 'uppercut', 'airkick', 'burst', 'finisher', 'dodge', 'wallbounce']);

export class PlayerController {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  yaw = 0;
  mode: Mode = 'ground';
  anchor: Anchor | null = null;
  action: Action | null = null;
  /** movement is driven by cutscenes or finishers */
  frozen = false;
  zipTarget = new Vector3();
  private zipKind: 'perch' | 'strike' = 'perch';
  private zipNormal = new Vector3();
  private springFrom: { spot: Spot; far: number } | null = null;
  private zipTime = 0;
  private strikeDone: (() => void) | null = null;
  wallNormal = new Vector3(0, 0, 1);
  private coyote = 0;
  private airTime = 0;
  private wallCooldown = 0;
  private perched = false;
  /** the spot the zip button would take, for the marker */
  perchAim: Spot | null = null;
  private spotClock = 0;
  /** where the hero is on the arc, for the drive of the legs: + before the bottom, - rising past it */
  private tap = 0;
  /** how long a line suited the last catch, metres */
  private lineWant = 50;
  /** the flight under way to a spot */
  private run: { spot: Spot; path: Path; u: number; jumped: number; far: number; style: string; stuck: number } | null = null;
  /** standing on a spot: held to it, and carried along if it moves */
  private hold: Spot | null = null;
  /** just arrived: a jump now still springs on from the spot */
  private springTime = 0;
  private swingArm: 'L' | 'R' = 'R';
  private tetherWanted = false;
  private retry = 0;
  // ---- where the buildings are low
  /** a sling has been used: not another until a swing, a skim or a landing */
  private slung = false;
  /** running on across a low roof he has come down on, the button still held */
  private roof: { t: number; dir: Vector3 } | null = null;
  /** the shape of the skim in hand, and how often its line is looked at */
  private skimPose = 'skim_a';
  private sightClock = 0;
  /** the way and pace he brought into a sling */
  private slingFrom = new Vector3();
  /** the press that asked for a line has not been answered yet */
  private fresh = false;
  /** keeps a quick tap alive long enough to be answered */
  private hookBuffer = 0;
  /** the trick under way began by itself (no speed bonus, dropped early if room runs out) */
  private selfTrick = false;
  /** the trick now turning was a flourish on a fresh line */
  private quiet = false;
  /** the line just caught has not yet had its trick */
  /** he is in the air off his own jump, not off a line or a launch */
  private hop = false;
  /** turns to be made by himself on this line, and how many of them have been */
  private catches = 0;
  private caught = 0;
  /** turns still to follow the first one of this flight; the next one armed is one of those */
  private encores = 0;
  private encore = false;
  private trickWait = 0;
  /** the button is asking for a line and there is nothing to take */
  noHook = false;
  private lastSide = 1;
  /** time spent pushing against something without getting anywhere */
  private jam = 0;
  private safe = new Vector3();
  /** true when a tether could be attached right now */
  canTether = false;
  /** what the crosshair is on: a spot to swing from, one only good to zip to, or nothing in range */
  aimState: 'ready' | 'zip' | 'far' = 'far';
  readonly aimPoint = new Vector3();
  /** where the zip line bites (the hero may come to rest a little off it) */
  readonly zipPoint = new Vector3();
  private probeClock = 0;
  readonly collider: RAPIER.Collider;
  private visualQ = new Quaternion();
  camYaw = 0;
  camPitch = 0.12;
  /** slingshot charge while crouched, 0..1 */
  charge = 0;
  private charging = false;
  aimDir = new Vector3(0, 0, 1);
  aimOrigin = new Vector3();
  time = 0;
  /** tricks finished in a row without touching anything */
  chain = 0;
  /** a line has just been let go of and its one trick is still to come */
  private trickDue = false;
  /** the trick turning now was asked for with the stunt key */
  private called = false;
  private stunts = 0;
  private tag = new StuntTag();
  /** the crouch he is in, the ones that suit the spot, and how long until he shifts */
  private sit = { pose: 'perch', poses: ['perch'], shift: 6, yaw: 0, ease: 1, from: new Vector3() };
  /** a moment after a landing in which, standing still, he settles on an edge */
  private settling = 0;
  /** the one trick of this flight has been turned */
  private trickSpent = false;
  private sets = new Variety();
  private throws = new Variety();
  /** head first in a long fall */
  diving = false;
  /** how much of the second hand is on the line */
  private grip2 = 0;
  private oneHanded = 0;
  /** which way along a wall the body is pointing */
  /** how far the figure is held off a surface its pose would cross */
  private shove = new Vector3();
  private climb = new Vector3(0, 1, 0);
  /** cycles of the stride, and the lean of speeding up and braking */
  private phase = 0;
  private surge = 0;
  private hsWas = 0;
  private tricks = new Variety(7);
  private styles = new Variety();
  private clipNow = '';
  private clipClock = 0;
  /** how fast the flight path is turning, rad/s */
  private turning = 0;
  private lastHeading = 0;
  private lastSpeed = 0;
  private idleClock = 0;
  /** the wing opened by itself to break a fall while the line was held */
  private autoWing = false;
  private bounceWindow = 0;
  private bounceNormal = new Vector3();
  private kickBuffer = 0;
  /** each arm on its own: how much it reaches, at what, how straight, and how closed the fist */
  private arms = {
    L: { w: 0, at: new Vector3(), extend: 1, curl: 1 },
    R: { w: 0, at: new Vector3(), extend: 1, curl: 1 },
  };
  /** which shapes this swing runs through */
  private shapes = 0;
  /** where on the arc the body is: -1 just caught, 0 at the foot, 1 at the top */
  private arc = 0;
  /** weight the line is bearing beyond the body's own, 0..1 */
  load = 0;
  private sinceRelease = 9;
  private skims = 0;
  /** how far the free hand is raised for the coming shot */
  private ready = 0;
  private wallShare = 0;
  private brushing = 0;
  private lean = 0;
  private tuck = 0;
  private wallClock = 0;
  /** legs and the free arm trail behind changes of speed and swing through */
  private trail = new Vector3();
  private trailVel = new Vector3();
  private pace = new Vector3();
  /** a push still being fed into the velocity, so that catching and letting go never jerk */
  private ease: { axis: Vector3; angle: number; from: number; to: number; t: number; over: number } | null = null;
  private offset = new Vector3();
  /** close to the boundary of the city and heading for it (or right beside it) */
  nearEdge = false;
  private swingAge = 0;
  /** the pose last drawn: when, what of, and how the figure was turned and set then */
  private drawing = { clock: 0, quick: 0, mode: '', action: null as object | null, anchor: null as object | null, tips: TIPS.map(() => new Vector3()) };
  /** how long since the hook button was last down: while on the hook nothing takes him onto a wall */
  private sinceHook = 9;
  /** this flight has been on a line: until he lands, only steering into a wall takes hold of it */
  private webbed = false;
  /** walls met in quick succession on this line */
  private knocks = 0;
  private knockClock = 0;
  private lookClock = 0;
  private drift = 0;
  private dodge = 0;
  private dodgeRate = 2;
  /** the body hangs with weight: it lags behind changes of speed and swings back */
  private sway = new Vector3();
  private swayVel = new Vector3();
  private lastVel = new Vector3();

  constructor(readonly model: Character, private physics: Physics, private input: Input, private grapple: Grapple, private events: PlayerEvents) {
    this.collider = physics.addCharacter();
  }

  teleport(p: Vector3, yaw: number) {
    this.webbed = false;
    this.sinceHook = 9;
    this.pos.copy(p);
    this.safe.copy(p);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.mode = 'ground';
    this.anchor = null;
    this.action = null;
    this.perched = false;
    this.hold = this.run = null;
    this.settling = 0;
    this.roof = null;
    this.slung = false;
    this.called = false;
    this.stunts = 0;
    this.tag.clear();
    this.springTime = 0;
    this.perchAim = null;
    this.spotClock = 0;
    this.chain = 0;
    this.trickDue = this.trickSpent = false;
    this.diving = false;
    this.grip2 = 0;
    this.model.mirror = false;
    this.arms.L.w = this.arms.R.w = 0;
    this.trail.set(0, 0, 0);
    this.trailVel.set(0, 0, 0);
    this.pace.set(0, 0, 0);
    this.ease = null;
    this.load = 0;
    this.sinceRelease = 9;
    this.autoWing = false;
    this.hookBuffer = 0;
    this.fresh = false;
    this.retry = 0;
    this.tetherWanted = false;
    this.nearEdge = false;
    this.sway.set(0, 0, 0);
    this.swayVel.set(0, 0, 0);
    this.lastVel.set(0, 0, 0);
    this.offset.set(0, 0, 0);
    this.visualQ.setFromAxisAngle(UP, yaw);
  }

  /** how much spare line there is, metres */
  get slack() { return this.anchor ? this.anchor.length - this.chest.distanceTo(this.anchor.pivot) : 0; }

  get speed() { return this.vel.length(); }
  get chest() { return this.pos.clone().add(new Vector3(0, 1.3, 0)); }
  get tetherHand() { return this.swingArm; }
  /** the middle of a fist, where a line is held: just past the wrist */
  grip(side: 'L' | 'R'): Vector3 {
    const hand = this.model.worldPos(`hand${side}`);
    const elbow = this.model.worldPos(`foreArm${side}`);
    return hand.addScaledVector(hand.clone().sub(elbow).normalize(), 0.08);
  }
  /** surface direction where the zip line bites, if it bites a surface */
  get zipFace() { return this.zipKind === 'strike' ? null : this.zipNormal; }

  startAction(name: string, dur: number, lock = true, drift = new Vector3()) {
    this.action = { name, t: 0, dur, lock, drift };
    this.called = false;
    this.model.play(name, { once: true, restart: true, fade: 0.08, speed: this.model.duration(name) / dur });
  }

  private wish(): Vector3 {
    const f = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const r = new Vector3(-f.z, 0, f.x);
    const w = new Vector3();
    // with the stunt key down in the air the direction keys choose tricks instead
    if ((this.mode === 'air' || this.mode === 'swing') && this.input.held('stunt')) return w;
    if (this.input.held('forward')) w.add(f);
    if (this.input.held('back')) w.sub(f);
    if (this.input.held('right')) w.add(r);
    if (this.input.held('left')) w.sub(r);
    return w.lengthSq() > 0 ? w.normalize() : w;
  }

  private heading(): Vector3 {
    const cam = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const w = this.wish();
    const h = w.lengthSq() ? w : cam;
    const v = new Vector3(this.vel.x, 0, this.vel.z);
    if (v.lengthSq() > 64) h.addScaledVector(v.normalize(), 0.5);
    h.normalize();
    // nobody sets out past the edge of the city
    const e = playEdge(this.pos.x + h.x * 60, this.pos.z + h.z * 60);
    if (e.d < 12) {
      h.x += e.nx * clamp((12 - e.d) / 30, 0, 1.6);
      h.z += e.nz * clamp((12 - e.d) / 30, 0, 1.6);
      h.normalize();
    }
    return h;
  }

  /**
   * The spot under the crosshair, as a line thrown from the hand would really
   * meet it, or null when there is nothing to hook within range.
   */
  aimed(): Aim | null {
    const dir = this.aimDir, chest = this.chest;
    // whatever stands between the camera and the hero does not count
    const skip = Math.max(0, chest.clone().sub(this.aimOrigin).dot(dir));
    const from = this.aimOrigin.clone().addScaledVector(dir, skip);
    // look far past the line's reach: the hand's path to a distant spot may
    // still cross something near enough to take the line
    let seen: Aim | null = this.physics.raycast(from, dir, 450);
    // poles, trees, cables, vehicles and the rest: nearer than the walls, they take it
    const thing = this.grapple.raycast(from, dir, Math.min(seen?.distance ?? 450, MAX_RANGE + 20));
    if (thing) seen = thing;
    if (!seen || seen.distance < 0.01) return null;
    const to = seen.point.clone().sub(chest);
    const reach = to.length();
    // The player gets what is under the crosshair or nothing. Where something
    // stands in the hand's way well short of the spot, the line cannot go there,
    // and it is not moved onto whatever is in the way instead.
    const inWay: Aim | null = this.physics.raycast(chest, to.divideScalar(reach), reach - 0.05);
    let hit = seen;
    if (inWay && inWay.point.distanceTo(seen.point) > 0.3) {
      // (a lip or corner right beside the spot takes it: that is the same place)
      if (inWay.point.distanceTo(seen.point) < SAME_SPOT) hit = inWay;
      else {
        const raised = chest.clone().setY(chest.y + 0.9);
        const over = seen.point.clone().sub(raised);
        const len = over.length();
        if (this.physics.raycast(raised, over.divideScalar(len), len - 0.3)) return null;
      }
    }
    const distance = hit.point.distanceTo(chest);
    if (distance < 3 || distance > MAX_RANGE || playEdge(hit.point.x, hit.point.z).d < -1) return null;
    return hit;
  }

  /** a swing started into a wall ends on it: turn the arc to where there is room */
  private openHeading(from: Vector3, heading: Vector3) {
    const need = clamp(this.speed * 1.2, 26, 48);
    const room = (dir: Vector3) => {
      let d = this.physics.raycast(from, dir, need)?.distance ?? need;
      for (let t = 10; t <= need; t += 9) if (playEdge(from.x + dir.x * t, from.z + dir.z * t).d < 8) { d = Math.min(d, t - 8); break; }
      return d;
    };
    const first = room(heading);
    if (first >= need * 0.7) return;
    const start = heading.clone();
    let best = first;
    for (const turn of [0.6, -0.6, 1.1, -1.1, 1.6, -1.6, 2.3, -2.3, Math.PI]) {
      const dir = start.clone().applyAxisAngle(UP, turn);
      const score = room(dir) - Math.abs(turn) * 4;
      if (score > best + 4) { best = score; heading.copy(dir); }
    }
  }

  /** a line can only swing him from something well above (and never from the ground underfoot) */
  private swingable(hit: Aim) {
    const c = this.chest, rise = hit.point.y - c.y;
    const far = hit.point.distanceTo(c);
    // (nothing near at hand: there are no short swings)
    return far >= MIN_SWING && rise >= MIN_RISE && rise >= AIMED_SLOPE * far && !(hit.normal.y > 0.9 && hit.collider !== undefined);
  }

  /** a spot picked for the player, when the crosshair offers none */
  private search(probe = false): Hit | null {
    return findAnchor(this.physics, this.chest, this.heading(), null, { probe, side: -this.lastSide });
  }

  /** feet above the street or roof, here and a moment ahead */
  clearance(lead = 0.45): number {
    const probe = (t: number) => {
      const at = this.pos.clone().add(new Vector3(this.vel.x * t, 0.8, this.vel.z * t));
      return floorBelow(this.physics, at);
    };
    const here = probe(0) ?? 0;
    let floor = here;
    for (const t of [lead * 0.5, lead]) floor = Math.max(floor, probe(t) ?? here);
    return this.pos.y - floor;
  }

  /**
   * The next line of a chain, when the button is simply held: of the best spots
   * around, the one whose arc stays clear longest. The crosshair counts as a
   * strong wish, not an order.
   */
  private pickAnchor(mass: Vector3, heading: Vector3, wish: Aim | null, drop: number): { hit: Aim; anchor: Anchor } | null {
    const list: { hit: Hit; score: number }[] = [];
    findAnchor(this.physics, mass, heading, null, { side: -this.lastSide, list, length: this.lineWant });
    list.sort((a, b) => b.score - a.score);
    // the best few, spread out: neighbouring rays mostly strike the same wall
    const spots: { hit: Aim; score: number }[] = [];
    for (const c of list) {
      if (spots.every((o) => o.hit.point.distanceToSquared(c.hit.point) > 30)) spots.push(c);
      if (spots.length >= 9) break;
    }
    if (wish) spots.unshift({ hit: wish, score: (spots[0]?.score ?? 0) + 0.8 });
    let best: { hit: Aim; anchor: Anchor } | null = null, bestScore = -1e9;
    for (let i = 0; i < spots.length; i++) {
      const c = spots[i];
      const anchor = makeAnchor(this.physics, c.hit, mass, this.vel, heading, drop);
      if (!anchor) continue;
      const v = this.vel.clone();
      attachImpulse(v, mass, anchor, heading);
      const clear = arcClear(this.physics, mass, v, anchor, 1.3);
      const score = c.score + clear * 4;
      if (score > bestScore) { bestScore = score; best = { hit: c.hit, anchor }; }
      if (i < 2 && clear >= 1.3) break;
    }
    return best;
  }

  private tryAttach(): boolean {
    const aim = this.aimed();
    const usable = aim && this.swingable(aim) ? aim : null;
    // a press takes exactly what is under the crosshair; a held button chooses well
    const chosen = this.fresh ? usable : null;
    const heading = this.heading();
    const grounded = this.mode === 'ground';
    const mass = this.chest;
    // a spot ahead is a wish to go that way; one off to the side only hangs the line there
    if (chosen) {
      const to = chosen.point.clone().sub(mass).setY(0).normalize();
      if (to.dot(heading) > 0.5) {
        const turn = heading.clone().lerp(to, 0.7).normalize();
        if (!this.physics.raycast(mass, turn, 40)) heading.copy(turn);
      }
    }
    this.openHeading(mass, heading);
    // diving arcs may dig deeper; high above the roofs there is room to swing big; low down, hardly at all
    const clear = this.clearance();
    const drop = this.input.held('dive') ? 40 : clear > 45 ? 20 : clear < 14 ? 5 : 11;
    // and the line is as long as the place and the moment call for
    const across = new Vector3(-heading.z, 0, heading.x);
    const room = (k: number) => this.physics.raycast(mass, across.clone().multiplyScalar(k), 40)?.distance ?? 40;
    const wish = this.wish();
    const turn = wish.lengthSq() ? Math.abs(angleDiff(Math.atan2(wish.x, wish.z), Math.atan2(heading.x, heading.z))) : 0;
    this.lineWant = lineFor(this.speed, clear, room(1) + room(-1), turn, this.input.held('dive'));
    // the aimed spot; failing that a picked one; failing that anything at all.
    // The button only ever swings: a spot too low to swing from merely says
    // which way the hero is to go (pulling in to a spot is the other button's work)
    let hit: Aim | null = chosen;
    let anchor = hit && this.hang_from(hit, mass, heading, drop);
    if (!anchor) ({ hit, anchor } = this.pickAnchor(mass, heading, usable, drop) ?? { hit: null, anchor: null });
    // (look further: every long line there is, best first, before giving up)
    const wider = (desperate: boolean, chosen: boolean) => {
      const list: { hit: Hit; score: number }[] = [];
      findAnchor(this.physics, mass, heading, null, { side: -this.lastSide, wide: true, desperate, list, length: this.lineWant });
      for (const c of list.sort((a, b) => b.score - a.score).slice(0, 16)) {
        anchor = makeAnchor(this.physics, c.hit, mass, this.vel, heading, drop, chosen);
        if (anchor) { hit = c.hit; break; }
      }
    };
    // first, anything a full swing fits under
    if (!anchor) wider(false, false);
    // nothing does, and there is little room underneath: the buildings are low
    // here, and he goes on by the low moves instead
    // nothing long fits and the buildings are low here: the line takes its length
    // from how far off the roofs are, as long a one as there is room for
    if (!anchor && clear < 30) {
      for (const least of LOW_SWING) {
        const list: { hit: Hit; score: number }[] = [];
        findAnchor(this.physics, mass, heading, null, { side: -this.lastSide, wide: true, list, length: least + 10, least });
        for (const c of list.sort((a, b) => b.score - a.score).slice(0, 16)) {
          anchor = makeAnchor(this.physics, c.hit, mass, this.vel, heading, drop, false, 0.3, least);
          if (anchor) { hit = c.hit; break; }
        }
        if (anchor) break;
      }
    }
    if (!anchor && clear < 30 && this.lowMove(mass, heading)) return true;
    // flatter or back over the shoulder, only from high up: lower down such a
    // line drags him back to where he has been (the wing takes him down to where
    // the low moves can be made)
    if (!anchor && clear >= 30) for (const desperate of [false, true]) { if (!anchor) wider(desperate, true); }
    if (!hit || !anchor) return false;
    this.roof = null;
    anchor.follow = hit.follow;
    if (grounded) { this.vel.y = Math.max(this.vel.y, 11); this.pos.y += 0.3; }
    if (this.mode === 'wall' || this.mode === 'wallrun') this.vel.addScaledVector(this.wallNormal, 9).y += 6;
    const fast = this.vel.y < -22 || this.clipNow.startsWith('dive');
    this.anchor = anchor;
    const turned = this.vel.clone();
    attachImpulse(turned, mass, anchor, heading);
    // the faster the change of course, the longer it is taken over
    const over = clamp(turned.distanceTo(this.vel) / 85, 0.2, 0.55);
    this.swerve(turned, over);
    this.knocks = 0;
    this.webbed = true;
    this.lastSide = Math.sign((hit.point.x - mass.x) * heading.z - (hit.point.z - mass.z) * heading.x) || -this.lastSide;
    this.takeLine();
    // out of a dive the legs have to swing through from overhead first; otherwise
    // the throw and catch are never made the same way twice running
    if (fast) this.startAction('swing_drop', 0.45, false);
    else {
      const way = this.throws.pick(['catch_a', 'catch_b', 'catch_c', 'catch_d', 'plain']);
      if (way !== 'plain') this.startAction(way, way === 'catch_d' ? 0.4 : 0.34, false);
    }
    this.events.tether(hit.point);
    return true;
  }

  // ---------------------------------------------------------------- low buildings

  /**
   * No swing fits: a sling between two roofs if he has all but lost his way or
   * is nearly down, and otherwise a skim on a long line to something far ahead.
   */
  private lowMove(mass: Vector3, heading: Vector3): boolean {
    // a roof he is running is run to its edge
    if (this.roof) return false;
    const flat = Math.hypot(this.vel.x, this.vel.z);
    if (!this.slung && (flat < 14 || this.mode === 'ground' || this.clearance(0.4) < 3.5)) {
      const twin = findTwin(this.physics, this.grapple, mass, heading);
      if (twin && !twin.left.follow && !twin.right.follow) { this.startSling(twin, heading); return true; }
    }
    const bite = findSkim(this.physics, this.grapple, mass, heading, flat, -this.lastSide);
    if (!bite || bite.follow) return false;
    this.startSkim(bite, heading);
    return true;
  }

  /** a line that is not a pendulum's: taut to the spot, and drawn as any other */
  private lowAnchor(bite: Bite, kind: 'skim' | 'sling'): Anchor {
    const d = bite.point.distanceTo(this.chest);
    return { point: bite.point.clone(), normal: bite.normal.clone(), pivot: bite.point.clone(), down: new Vector3(0, -1, 0), length: d, target: d, reel: 0, kind };
  }

  private leaveFooting() {
    if (this.mode === 'ground') { this.vel.y = Math.max(this.vel.y, 9); this.pos.y += 0.3; }
    if (this.mode === 'wall' || this.mode === 'wallrun') this.vel.addScaledVector(this.wallNormal, 9).y += 6;
    this.roof = null;
  }

  private startSkim(bite: Bite, heading: Vector3) {
    const mass = this.chest;
    this.leaveFooting();
    this.takeLine();
    this.catches = 0;
    this.slung = false;
    this.anchor = this.lowAnchor(bite, 'skim');
    // on along the way he is going, never toward the spot
    const flat = Math.hypot(this.vel.x, this.vel.z);
    const to = heading.clone().setY(0).normalize().multiplyScalar(clamp(flat, SKIM_SPEED, 38));
    to.y = this.vel.y;
    this.swerve(to, clamp(to.distanceTo(this.vel) / 85, 0.2, 0.5));
    this.knocks = 0;
    this.webbed = true;
    this.lastSide = Math.sign((bite.point.x - mass.x) * heading.z - (bite.point.z - mass.z) * heading.x) || -this.lastSide;
    this.skimPose = this.sets.pick(['skim_a', 'skim_b', 'skim_c']);
    this.startAction(this.throws.pick(['catch_a', 'catch_b', 'catch_c']), 0.34, false);
    this.events.tether(bite.point);
  }

  /** drawn along a flat path well over the street while the line is still long */
  private updateSkim(dt: number, a: Anchor) {
    this.swingAge += dt;
    if (this.input.hit('jump')) { this.endSkim(true); return; }
    const wish = this.wish();
    let flat = Math.hypot(this.vel.x, this.vel.z);
    // A and D bear him gently round
    if (wish.lengthSq() && flat > 3) {
      const d = angleDiff(Math.atan2(wish.x, wish.z), Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(d) < 2.4) this.turnCourse(d, 1.1 * dt, false);
    }
    // the speed he brought, and never too little; a lean forward gives a little more
    flat = Math.hypot(this.vel.x, this.vel.z) || 1e-3;
    const want = flat < SKIM_SPEED ? Math.min(SKIM_SPEED, flat + 26 * dt)
      : this.input.held('forward') && flat < 27 ? flat + 4 * dt : flat * (1 - 0.02 * dt);
    this.vel.x *= want / flat;
    this.vel.z *= want / flat;
    // eased to a height over what is below and just ahead, without bobbing
    let floor = 0;
    for (const s of [0, 0.25, 0.55]) {
      const at = this.pos.clone().add(new Vector3(this.vel.x * s, 1.5, this.vel.z * s));
      floor = Math.max(floor, floorBelow(this.physics, at) ?? 0);
    }
    const level = floor + (this.input.held('dive') ? SKIM_DIVE : SKIM_HEIGHT);
    const w = 4.2;
    this.vel.y += clamp(w * w * (level - this.pos.y) - 2 * w * this.vel.y, -30, 42) * dt;
    this.vel.y = clamp(this.vel.y, -15, 14);
    // down the middle of the street, and round whatever is in the way
    this.lookClock -= dt;
    if (this.lookClock <= 0) {
      this.lookClock = 0.1;
      const right = new Vector3(-this.vel.z, 0, this.vel.x).normalize();
      this.drift = wish.lengthSq() && wish.x * this.vel.x + wish.z * this.vel.z < want * 0.8 ? 0 : clamp(corridorOffset(this.physics, this.chest, right) ?? 0, -6, 6);
    }
    if (this.drift) {
      const k = (this.drift * 0.7 * dt) / want, vx = this.vel.x;
      this.vel.x -= this.vel.z * k;
      this.vel.z += vx * k;
    }
    steerClear(this.physics, this.pos, this.vel, dt, 1);
    this.face(this.vel, dt, 9);
    const before = this.vel.clone();
    const res = this.integrate(dt);
    a.length = a.target = this.chest.distanceTo(a.point);
    const flatHit = res.normals.find((n) => Math.abs(n.y) < 0.4);
    if (flatHit) { this.endSkim(false); this.bounce(flatHit, before, false); return; }
    if (res.grounded && before.y <= 0.5) { this.vel.y = 8; this.pos.y += 0.15; }
    // let go with plenty of line still out, or when the spot is falling behind,
    // or when something has come between it and the hand
    const to = a.point.clone().sub(this.chest).setY(0).normalize();
    this.sightClock -= dt;
    let hidden = false;
    if (this.sightClock <= 0) { this.sightClock = 0.1; hidden = !sighted(this.physics, this.chest, a.point); }
    if (a.length <= SKIM_LEFT || this.swingAge >= 1.6 || (this.swingAge >= 1 && a.length < SKIM_LEFT + 5)
      || (this.swingAge > 0.3 && (to.x * this.vel.x + to.z * this.vel.z) / want < 0.4) || hidden) this.endSkim(false);
  }

  /** the line is let go and he hops on; jump makes it a higher one */
  private endSkim(high: boolean) {
    const off = this.settled();
    off.y = Math.max(off.y + (high ? 7 : 0), high ? 13 : 6);
    this.swerve(off, 0.16);
    this.sinceRelease = 0;
    this.anchor = null;
    this.mode = 'air';
    this.airTime = 0.3;
    this.clipNow = '';
    this.action = null;
    this.events.release(this.speed);
    this.trickDue = true;
    this.trickSpent = false;
    this.trickWait = 0;
    // (a beat of free flight before the other hand throws)
    this.retry = 0.22;
    this.startAction(this.styles.pick(['release', 'release_b', 'release_c']), 0.45, false);
  }

  private startSling(twin: { left: Bite; right: Bite }, heading: Vector3) {
    const flat = Math.hypot(this.vel.x, this.vel.z);
    this.leaveFooting();
    this.takeLine();
    this.catches = 0;
    this.slung = true;
    const [lead, other] = this.swingArm === 'R' ? [twin.right, twin.left] : [twin.left, twin.right];
    this.anchor = this.lowAnchor(lead, 'sling');
    this.anchor.twin = { point: other.point.clone(), normal: other.normal.clone() };
    this.slingFrom.copy(heading).setY(0).normalize().multiplyScalar(flat);
    this.ease = null;
    this.webbed = true;
    this.startAction('sling_pull', 0.36, false);
    this.events.tether(lead.point);
    this.events.tether(other.point);
  }

  /** a moment with both lines stretching, then away forward and up */
  private updateSling(dt: number, a: Anchor) {
    this.swingAge += dt;
    // he all but stops, sinking a little as they take his weight
    const ahead = this.slingFrom.lengthSq() > 1 ? this.slingFrom.clone().normalize() : this.heading();
    this.vel.x += (ahead.x * 5 - this.vel.x) * damp(7, dt);
    this.vel.z += (ahead.z * 5 - this.vel.z) * damp(7, dt);
    this.vel.y += (-1.5 - this.vel.y) * damp(9, dt);
    this.face(ahead, dt, 12);
    this.integrate(dt);
    a.length = a.target = this.chest.distanceTo(a.point);
    if (this.swingAge >= 0.36 || this.input.hit('jump')) this.fling();
  }

  private fling() {
    const ahead = this.slingFrom.lengthSq() > 1 ? this.slingFrom.clone().normalize() : this.heading();
    this.openHeading(this.chest, ahead);
    const speed = clamp(this.slingFrom.length() + 10, SKIM_SPEED, 40);
    this.anchor = null;
    this.mode = 'air';
    this.airTime = 0.3;
    this.clipNow = '';
    this.sinceRelease = 0;
    // (up at 14 once the change is in: what gravity takes meanwhile is put on top)
    this.swerve(ahead.multiplyScalar(speed).setY(14 + GRAVITY * 0.2), 0.18);
    this.events.release(speed);
    this.events.boost();
    this.trickDue = true;
    this.trickSpent = false;
    this.trickWait = 0.1;
    this.retry = 0.6;
    this.startAction('sling_out', 0.55, false);
  }

  /** come down fast on a low roof with the button held: he runs straight on */
  private updateRoof(dt: number): boolean {
    const run = this.roof!;
    if (!this.tetherWanted || this.action?.name === 'land_hard') { this.roof = null; return false; }
    run.t += dt;
    const wish = this.wish();
    if (wish.lengthSq() && wish.dot(run.dir) > 0.2) run.dir.lerp(wish, damp(2.5, dt)).normalize();
    const speed = clamp(Math.hypot(this.vel.x, this.vel.z), 14, 24);
    this.vel.set(run.dir.x * speed, -4, run.dir.z * speed);
    this.face(run.dir, dt, 14);
    const res = this.integrate(dt);
    // what is a stride or two ahead
    const look = clamp(speed * 0.14, 1.6, 3.2);
    const probe = this.pos.clone().addScaledVector(run.dir, look);
    probe.y += 6;
    const under = this.physics.raycast(probe, new Vector3(0, -1, 0), 9);
    const step = under ? under.point.y - this.pos.y : -9;
    if (step > 1.7) {
      // a taller part of the roof: up and over it
      this.leap(speed * 0.8, Math.sqrt(2 * GRAVITY * (Math.min(step, 7) + 1)));
    } else if (step < -2.2 || run.t > 1.4 || (!res.grounded && run.t > 0.1)) {
      this.leap(Math.max(speed, 18), 11);
    } else if (step > 0.45 && !this.action) {
      // a parapet or a chimney, taken in his stride
      this.pos.y += step + 0.1;
      this.startAction('vault', 0.45, false);
    }
    return true;
  }

  private leap(speed: number, up: number) {
    const dir = this.roof!.dir;
    this.roof = null;
    this.jump(up);
    this.vel.x = dir.x * speed;
    this.vel.z = dir.z * speed;
    this.clipNow = 'roof_leap';
    this.startAction('roof_leap', 0.55, false);
    this.retry = 0.12;
  }

  /** the other hand, a fresh set of shapes and a new flight */
  private takeLine() {
    this.swingArm = this.swingArm === 'R' ? 'L' : 'R';
    this.model.mirror = this.swingArm === 'L';
    this.mode = 'swing';
    this.autoWing = false;
    this.jam = 0;
    this.trickDue = this.trickSpent = false;
    this.diving = false;
    this.action = null;
    this.swingAge = 0;
    this.hop = false;
    this.catches = howMany(true);
    this.caught = 0;
    this.encores = 0;
    this.encore = false;
    this.arc = -1;
    // never one of the last sets of shapes again
    this.shapes = +this.sets.pick(SHAPES.map((_, n) => String(n)));
    this.lookClock = 0;
    this.dodge = 0;
    this.trailVel.x += 2.6;
  }

  /**
   * The rope for a spot the player chose. Where the arc is clear the hero swings
   * from very near the bite itself; otherwise from over the middle of the street.
   */
  private hang_from(hit: Aim, mass: Vector3, heading: Vector3, drop: number): Anchor | null {
    for (const keep of [0.75, 0.45]) {
      const anchor = makeAnchor(this.physics, hit, mass, this.vel, heading, drop, true, keep);
      if (!anchor) continue;
      const v = this.vel.clone();
      attachImpulse(v, mass, anchor, heading);
      if (arcClear(this.physics, mass, v, anchor, 1.1) >= 1.1) return anchor;
    }
    return makeAnchor(this.physics, hit, mass, this.vel, heading, drop, true);
  }

  private release(flip: boolean, auto = false) {
    if (this.mode !== 'swing') return;
    if (this.anchor?.kind === 'skim') { this.endSkim(false); return; }
    if (this.anchor?.kind === 'sling') {
      // (let go before the lines have taken his weight, there is no fling in them)
      if (this.swingAge > 0.18) this.fling();
      else { this.anchor = null; this.mode = 'air'; this.action = null; this.airTime = 0.3; }
      return;
    }
    // letting go on the upswing is rewarded with extra height and speed
    const angle = Math.atan2(this.vel.y, Math.hypot(this.vel.x, this.vel.z));
    const perfect = !auto && angle > 0.3 && angle < 1.1 && this.speed > 22;
    // the push off the line builds over a few steps rather than all at once
    const off = this.settled();
    releaseImpulse(off);
    if (perfect) { off.multiplyScalar(1.07); off.y += 4; }
    // never let go straight into the street
    if (!this.input.held('dive') && this.clearance() < CLEARANCE + 2) off.y = Math.max(off.y, 11);
    this.swerve(off, 0.16);
    this.sinceRelease = 0;
    // (a trick still turning on the line carries on into the air rather than being cut)
    const carried = !!this.action && this.selfTrick && isTrick(this.action.name) && this.action.t / this.action.dur < 0.85;
    this.anchor = null;
    this.mode = 'air';
    this.airTime = 0.3;
    if (!carried) this.action = null;
    this.clipNow = '';
    this.events.release(this.speed);
    this.trickDue = !carried;
    this.trickSpent = carried;
    this.trickWait = 0;
    if (flip) this.autoTrick();
    if (!this.action) this.startAction(this.styles.pick(['release', 'release_b', 'release_c']), 0.5, false);
  }

  /**
   * Change the velocity into `to` over a moment, turning and changing pace
   * separately: a change of course then curves round without losing speed.
   */
  private swerve(to: Vector3, over: number) {
    const from = this.vel.length(), len = to.length();
    // from a near standstill there is no course to turn
    const axis = new Vector3().crossVectors(this.vel, to);
    if (from < 3 || len < 3 || axis.lengthSq() < 1e-6) {
      axis.set(0, 1, 0);
      if (from < 3 && len > 0.1) this.vel.copy(to).multiplyScalar(Math.max(from, 3) / len);
    }
    const angle = from < 3 ? 0 : this.vel.angleTo(to);
    // A big change takes longer, whoever asked for it: letting go just after a
    // catch must not squeeze the rest of that turn into an instant.
    const longest = from < 3 ? over : Math.max(over, Math.min(0.65, this.vel.distanceTo(to) / 85));
    this.ease = { axis: axis.normalize(), angle, from: Math.max(from, 3), to: len, t: 0, over: longest };
  }

  /** the velocity once what is still being fed in has arrived */
  private settled(): Vector3 {
    const v = this.vel.clone(), e = this.ease;
    if (!e) return v;
    const done = (1 - Math.cos((Math.PI * e.t) / e.over)) / 2;
    return v.applyAxisAngle(e.axis, e.angle * (1 - done)).multiplyScalar(e.to / Math.max(1, e.from + (e.to - e.from) * done));
  }

  /** feed this step's share of it: it swells and fades like a sine */
  private push(dt: number) {
    const e = this.ease;
    if (!e) return;
    const t = Math.min(e.over, e.t + dt);
    const a = (1 - Math.cos((Math.PI * e.t) / e.over)) / 2, b = (1 - Math.cos((Math.PI * t) / e.over)) / 2;
    const pace = (f: number) => Math.max(1, e.from + (e.to - e.from) * f);
    this.vel.applyAxisAngle(e.axis, e.angle * (b - a)).multiplyScalar(pace(b) / pace(a));
    e.t = t;
    if (t >= e.over) this.ease = null;
  }

  /** a pirouette chosen by the direction held: one for each flight, never a string of them */
  trick() {
    const onLine = this.mode === 'swing';
    if ((this.mode !== 'air' && !onLine) || this.trickSpent) return;
    const a = this.action;
    // (a flourish he made of his own gives way to one that is called for)
    if (a && (a.lock || (isTrick(a.name) && !this.quiet))) return;
    if (!onLine && this.clearance(0.3) < 3) return;
    const i = this.input;
    const x = (i.held('right') ? 1 : 0) - (i.held('left') ? 1 : 0), y = (i.held('forward') ? 1 : 0) - (i.held('back') ? 1 : 0);
    const headfirst = !onLine && (this.diving || this.input.held('dive') || this.vel.y < -17);
    this.turn(this.tricks.pick(onLine ? TRICKS.line : headfirst ? TRICKS.dive : TRICKS[trickGroup(x, y)]), false);
  }

  private turn(name: string, self: boolean) {
    this.selfTrick = self;
    this.quiet = false;
    this.trickDue = false;
    this.trickSpent = true;
    this.diving = false;
    // (his own turns are quick enough to be over before the next line takes him)
    this.startAction(name, Math.min(this.model.duration(name), self ? 1.1 : 9), false);
    this.events.trick();
  }

  /**
   * The tricks he does on demand: with the stunt key held, one after another for
   * as long as it is held and there is height, chosen by the direction held. A
   * fresh direction part way through one cuts across to the next.
   */
  private stunt(locked: boolean) {
    const i = this.input;
    if (this.mode === 'ground' || this.mode === 'wall' || this.mode === 'wallrun') { this.stunts = 0; return; }
    if (!i.held('stunt') || locked || this.mode === 'zip') return;
    if (this.mode === 'glide') {
      if (!i.hit('stunt') || this.clearance(0.8) < 16) return;
      this.mode = 'air';
      this.autoWing = false;
    }
    const onLine = this.mode === 'swing';
    const a = this.action;
    if (a?.lock) return;
    if (a && isTrick(a.name)) {
      const done = a.t / a.dur;
      const steer = i.hit('forward') || i.hit('back') || i.hit('left') || i.hit('right');
      // his own trick gives way at once; a called one once it has all but come round
      if (this.called ? done < (steer ? 0.55 : 0.86) : done < 0.2 && !i.hit('stunt')) return;
    }
    const x = (i.held('right') ? 1 : 0) - (i.held('left') ? 1 : 0), y = (i.held('forward') ? 1 : 0) - (i.held('back') ? 1 : 0);
    let name: string = this.tricks.pick(onLine ? TRICKS.line : TRICKS[styleGroup(x, y)]);
    if (!onLine && !this.room(this.model.duration(name) + 0.1)) {
      name = this.tricks.pick(TRICKS.snap);
      if (!this.room(this.model.duration(name))) return;
    }
    this.clipNow = '';
    this.diving = false;
    this.turn(name, false);
    this.called = true;
    this.tag.show(STYLE_NAMES[name] ?? (onLine ? 'На нити' : 'Рывок'), ++this.stunts);
  }

  /** is there height, and clear air ahead, for `time` more seconds of flight */
  private room(time: number) {
    const g = this.input.held('dive') ? 48 : GRAVITY;
    const height = this.clearance(0.6) - 2.5;
    const vy = this.vel.y;
    if (height <= 0 || (vy + Math.sqrt(vy * vy + 2 * g * height)) / g < time) return false;
    const flat = Math.hypot(this.vel.x, this.vel.z);
    if (flat < 3) return true;
    return !this.physics.raycast(this.chest, new Vector3(this.vel.x / flat, 0, this.vel.z / flat), flat * Math.min(time, 0.7) + 1.5);
  }

  /**
   * Once a new line has taken him up, and there is air under the whole of its
   * arc, he turns on it by himself: what he turns suits whether he is rising,
   * racing or dropping. Only the figure moves: the line, his course and the
   * camera are as they would be without it.
   */
  private catchTrick(a: Anchor) {
    // (the first as the line takes him; a second, on some lines, well into the arc)
    const second = this.caught === 1;
    if (this.catches > this.caught && this.swingAge > (second ? 1.9 : 0.95)) this.catches = this.caught;
    if (this.caught >= this.catches || this.swingAge < (second ? 1.2 : 0.32) || this.action || this.diving || this.input.held('dive') || this.input.held('stunt')) return;
    // how far the bottom of the arc will pass over what is below
    const floor = this.pos.y - this.clearance(0.6);
    if (this.clearance(0.6) < 7 || a.pivot.y - a.length - 1 - floor < 4) return;
    this.caught++;
    const vy = this.vel.y, fast = Math.hypot(this.vel.x, this.vel.z) > 30;
    const list: readonly string[] = vy > 3 ? TRICKS.lineRising : fast ? TRICKS.lineRacing : TRICKS.lineEasy;
    // decoration only: it earns nothing and joins no chain
    const name = this.tricks.pick(list);
    this.selfTrick = true;
    this.quiet = true;
    this.startAction(name, Math.min(this.model.duration(name), 0.95), false);
  }

  /**
   * After letting go of a line the hero turns one trick without being asked, to
   * suit how he is flying: a long one if there is room, a quick one if not.
   */
  private autoTrick() {
    if (!this.trickDue || this.mode !== 'air' || this.action || this.airTime < 0.25 || this.clearance() < 3.5) return;
    const vy = this.vel.y, flat = Math.hypot(this.vel.x, this.vel.z);
    // (one more that would still be turning when the fall gets fast is a diver's,
    // arms swept back, where there is the height for a dive at all)
    const late = this.encore && vy - GRAVITY * 0.7 < -17 && this.clearance(0.8) > 20;
    const headfirst = this.diving || this.input.held('dive') || vy < -17 || late;
    const list: readonly string[] = headfirst ? TRICKS.dive
      : Math.abs(this.turning) > 0.7 ? (this.turning > 0 ? TRICKS.left : TRICKS.right)
        : vy > 8 ? TRICKS.rising : vy < -22 ? TRICKS.falling : flat > 28 ? TRICKS.racing
          : [...TRICKS.none, ...TRICKS.forward, ...TRICKS.back];
    let name = this.tricks.pick(list);
    if (!this.room(this.model.duration(name) + 0.1)) {
      // (nothing quick enough keeps the arms back: in a dive he turns no trick then)
      if (headfirst) { this.trickWait = 0.15; return; }
      name = this.tricks.pick(TRICKS.snap);
      if (!this.room(this.model.duration(name))) { this.trickWait = 0.15; return; }
    }
    if (!this.encore) this.encores = howMany(false) - 1;
    this.encore = false;
    this.turn(name, true);
  }

  /** a finished trick pays out: a little speed, and the count of them grows */
  private trickFinished() {
    this.chain++;
    if (!this.selfTrick) { this.vel.x *= 1.04; this.vel.z *= 1.04; }
    this.events.trickDone?.(this.chain, this.selfTrick);
  }

  /** the spot the view offers, if there is a way to it from here */
  private findSpot() {
    const spot = findPerch(this.physics, this.grapple, this.chest, this.aimOrigin, this.aimDir);
    return spot && plan(this.physics, this.pos, this.vel, spot, this.mode === 'ground') ? spot : null;
  }

  /** Right mouse: two lines to the marked spot, and a haul that lands him on it. */
  zip(): boolean {
    // what the mark shows is what he takes
    const spot = this.perchAim ?? this.findSpot();
    if (!spot) return false;
    // the spot he is already bound for, or standing on, is no new one
    if (this.mode === 'zip' && this.run && spot.stand.distanceToSquared(this.run.path.p1) < 9) return false;
    if (this.hold && spot.stand.distanceToSquared(this.pos) < 4) return false;
    const grounded = this.mode === 'ground';
    const path = plan(this.physics, this.pos, this.vel, spot, grounded);
    if (!path) return false;
    const d = path.p1.clone().sub(path.p0);
    const far = d.length();
    const style = far < 13 ? 'zip_hop' : d.y > far * 0.45 ? 'zip_rise' : d.y < -far * 0.35 ? 'zip_stoop' : 'zip_dart';
    this.beginZip(spot.stand);
    this.zipKind = 'perch';
    this.run = { spot, path, u: 0, jumped: -1, far, style, stuck: 0 };
    this.zipPoint.copy(spot.bite);
    this.zipNormal.copy(spot.normal);
    this.startAction('zip_throw', 0.18, false);
    return true;
  }

  private beginZip(target: Vector3) {
    this.zipTarget.copy(target);
    this.zipTime = 0;
    this.run = this.hold = null;
    this.ease = null;
    this.anchor = null;
    this.mode = 'zip';
    this.perched = false;
    this.action = null;
    this.diving = false;
    this.trickDue = this.trickSpent = false;
    this.swingArm = 'R';
    this.model.mirror = false;
    this.events.zip(target);
  }

  /** the lines of a pull are let go once he is well on his way */
  get zipLines() { return !this.run || this.zipTime < Math.min(0.34, this.run.path.time * 0.45); }

  /** used by combat: fly to an enemy and call back on contact */
  strike(target: Vector3, done: () => void) {
    this.strikeDone = done;
    this.beginZip(target);
    this.zipKind = 'strike';
    this.zipPoint.copy(target).y += 1;
  }

  update(dt: number) {
    this.time += dt;
    this.wallCooldown -= dt;
    this.bounceWindow -= dt;
    this.kickBuffer -= dt;
    this.trickWait -= dt;
    this.sinceRelease += dt;
    if (this.action) {
      this.action.t += dt;
      if (this.action.t >= this.action.dur) {
        const done = this.action.name;
        this.action = null;
        if (isTrick(done) && !this.quiet && (this.mode === 'air' || this.mode === 'swing')) this.trickFinished();
        // there may be another in him, after a breath
        if (isTrick(done) && !this.quiet && this.selfTrick && this.mode === 'air' && this.encores > 0) {
          this.encores--;
          this.encore = this.trickDue = true;
          this.trickWait = 0.06 + Math.random() * 0.3;
        }
      }
    }
    if (this.frozen) { this.animate(dt); return; }
    const input = this.input;
    const locked = !!this.action?.lock;

    this.hookBuffer -= dt;
    // a press counts even in the middle of a landing or a trick
    if (input.hit('tether')) { this.hookBuffer = 0.35; this.fresh = true; this.retry = 0; }
    this.tetherWanted = input.held('tether') || this.hookBuffer > 0;
    this.sinceHook = this.tetherWanted ? 0 : this.sinceHook + dt;
    if (!this.tetherWanted) {
      this.noHook = false;
      if (this.mode === 'swing') this.release(true);
      if (this.autoWing && this.mode === 'glide') { this.mode = 'air'; this.autoWing = false; }
    }
    // only being knocked about or a finishing blow holds the line back
    const busy = locked && ['hurt', 'knockdown', 'getup', 'finisher'].includes(this.action!.name);
    // (the first strides across a roof are his own: the landing has to read)
    if (this.tetherWanted && !busy && this.mode !== 'swing' && this.mode !== 'zip' && !(this.roof && this.roof.t < 0.3)) {
      this.retry -= dt;
      // a press is answered at once; a held line lets the rise and the trick play out first
      const a = this.action;
      // (after letting go the rise lasts long enough for a turn, whether or not
      // one is being turned: what he does of his own never changes his course)
      const called = !!a && !this.selfTrick && isTrick(a.name) && a.t / a.dur < 0.7;
      const showing = (called || this.sinceRelease < 0.8) && this.vel.y > -14 && this.clearance(0.6) > 14;
      const due = this.mode !== 'air' || this.airTime > 1.4 || (!showing && this.vel.y < 7) || (this.vel.y < 4 && this.clearance(0.6) < 12);
      if (this.retry <= 0 && (this.fresh || due)) {
        this.retry = 0.07;
        const caught = this.tryAttach();
        this.noHook = !caught;
        if (caught) this.fresh = false;
        // nothing to hold on to and the street is coming: spread the wing
        else if (this.mode === 'air' && this.vel.y < -3 && !input.held('dive') && this.clearance(0.8) < 9 + Math.max(0, -this.vel.y) * 1.15) {
          this.mode = 'glide';
          this.autoWing = true;
          this.action = null;
        }
      }
    }
    if (input.hit('zip') && !locked) this.zip();
    this.spotClock -= dt;
    if (this.spotClock <= 0) {
      this.spotClock = 0.05;
      this.perchAim = this.findSpot();
    }
    this.springTime -= dt;
    if (this.springTime > 0 && this.springFrom && this.mode !== 'zip' && !locked && input.hit('jump')) this.spring(this.springFrom.spot, this.springTime > 0.1, this.springFrom.far);
    if (input.hit('trick')) this.trick();
    this.stunt(locked);

    const aim = this.aimed();
    this.aimState = !aim ? 'far' : this.swingable(aim) ? 'ready' : 'zip';
    if (aim) this.aimPoint.copy(aim.point);
    this.probeClock -= dt;
    if (this.probeClock <= 0) {
      this.probeClock = 0.15;
      this.canTether = this.mode === 'swing' || this.aimState === 'ready' || !!this.search(true);
    }

    if (this.mode !== 'ground') this.hold = null;
    if (this.mode === 'swing' || this.mode === 'air') this.push(dt);
    else this.ease = null;
    if (this.mode !== 'swing') this.load *= 1 - damp(6, dt);
    switch (this.mode) {
      case 'ground': this.updateGround(dt, locked); break;
      case 'air': this.updateAir(dt, locked); break;
      case 'swing': this.updateSwing(dt); break;
      case 'zip': this.updateZip(dt); break;
      case 'glide': this.updateGlide(dt); break;
      case 'wall': case 'wallrun': this.updateWall(dt); break;
      case 'ceiling': this.updateCeiling(dt); break;
    }
    this.bounds(dt);
    this.animate(dt);
  }

  private get flying() { return this.mode === 'air' || this.mode === 'swing' || this.mode === 'zip' || this.mode === 'glide'; }

  private integrate(dt: number) {
    const before = this.pos.clone();
    const res = this.physics.move(this.collider, this.pos, this.vel.clone().multiplyScalar(dt), CENTRE, this.flying);
    for (const n of res.normals) {
      const into = this.vel.dot(n);
      if (into < 0 && n.y < 0.7) this.vel.addScaledVector(n, -into);
    }
    return { ...res, moved: this.pos.clone().sub(before) };
  }

  private face(dir: Vector3, dt: number, rate = 12) {
    if (dir.x * dir.x + dir.z * dir.z < 0.01) return;
    this.yaw += angleDiff(Math.atan2(dir.x, dir.z), this.yaw) * damp(rate, dt);
  }

  private updateGround(dt: number, locked: boolean) {
    if (this.roof && this.updateRoof(dt)) return;
    const wish = locked ? new Vector3() : this.wish();
    const sprint = this.input.held('sprint');
    if (this.hold) { if (this.crouched(dt, locked, wish, sprint)) return; }
    else {
      const still = !wish.lengthSq() && Math.hypot(this.vel.x, this.vel.z) < 1.5 && !this.charging;
      if (this.input.hit('stunt') && !locked && Math.hypot(this.vel.x, this.vel.z) < 9) {
        // down into a crouch: on the edge or fitting at his feet, else where he stands
        const spot = perchNear(this.physics, this.grapple, this.pos)
          ?? { stand: this.pos.clone(), bite: this.pos.clone(), normal: this.heading(), kind: 'ground' as const };
        this.perch(spot, spot.kind === 'ledge' ? Math.atan2(spot.normal.x, spot.normal.z) : this.yaw);
        return;
      }
      if (this.settling > 0 && still && !locked) {
        this.settling -= dt;
        // having come down near an edge and stayed there, he crouches on it
        if (this.settling < 0.6) {
          this.settling = 0;
          const spot = perchNear(this.physics, this.grapple, this.pos);
          if (spot && spot.stand.distanceTo(this.pos) < 1.3) { this.perch(spot, this.yaw); return; }
        }
      }
      if (wish.lengthSq()) this.settling = 0;
    }
    const target = wish.clone().multiplyScalar(sprint ? 15.5 : 7);
    if (this.action?.drift.lengthSq()) target.copy(this.action.drift);
    if (this.action?.drift.lengthSq()) {
      const k = damp(30, dt);
      this.vel.x += (target.x - this.vel.x) * k;
      this.vel.z += (target.z - this.vel.z) * k;
    } else this.stride(target, wish, dt);
    this.vel.y = -4;
    if (wish.lengthSq()) { this.face(wish, dt); this.perched = false; }

    // slingshot: crouch with the dive key, let go to be thrown forward
    if (this.input.hit('dive') && !locked) this.charging = true;
    if (this.charging && this.input.held('dive') && !locked) {
      this.charge = Math.min(1, this.charge + dt / 1.1);
      this.vel.x *= 1 - damp(12, dt);
      this.vel.z *= 1 - damp(12, dt);
      this.yaw += angleDiff(this.camYaw, this.yaw) * damp(10, dt);
      if (!this.integrate(dt).grounded) { this.charging = false; this.charge = 0; this.mode = 'air'; }
      return;
    }
    if (this.charging) {
      const k = this.charge;
      this.charging = false;
      this.charge = 0;
      if (k > 0.3) {
        const f = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
        this.launch(f.multiplyScalar(18 + 30 * k).setY(16 + 20 * k));
        this.events.boost();
        this.trickDue = true;
        return;
      }
    }

    if (this.input.hit('jump') && (!locked || this.action?.name === 'roll')) {
      this.jump(sprint ? 14 : 12);
      this.hop = true;
      return;
    }
    const flatSpeed = Math.hypot(this.vel.x, this.vel.z);
    const res = this.integrate(dt);
    if (res.grounded) {
      this.coyote = 0.12;
      if (this.pos.y > -0.5) this.safe.copy(this.pos);
    } else {
      this.coyote -= dt;
      // follow small steps down instead of hopping off them
      const down = this.physics.raycast(this.pos.clone().add(new Vector3(0, 0.3, 0)), new Vector3(0, -1, 0), 0.75);
      if (down) this.pos.y = down.point.y + 0.01;
      else if (this.coyote <= 0) { this.mode = 'air'; this.vel.y = 0; this.airTime = 0; return; }
    }
    if (wish.lengthSq() && !locked) this.parkour(wish, res.normals, flatSpeed, sprint);
  }

  /**
   * Running has weight: speed is gathered and shed at what legs can give, and a
   * change of heading is run round, tighter the slower he goes. Turning right
   * back, he brakes first and then drives away.
   */
  private stride(target: Vector3, wish: Vector3, dt: number) {
    let speed = Math.hypot(this.vel.x, this.vel.z);
    const want = Math.hypot(target.x, target.z);
    let way = speed > 0.3 ? Math.atan2(this.vel.x, this.vel.z) : want > 0.01 ? Math.atan2(target.x, target.z) : this.yaw;
    const off = want > 0.01 ? angleDiff(Math.atan2(target.x, target.z), way) : 0;
    const back = want > 0.01 && Math.abs(off) > 2.3 && speed > 2.5;
    if (!back && want > 0.01) {
      const most = (16 - 9 * ramp(speed, 3, 14)) * dt;
      way += clamp(off, -most, most);
    }
    const goal = back ? 0 : want;
    // speed carried in from a swing or a roll bleeds off gradually instead of stopping dead
    if (speed > goal + 1 && wish.dot(this.vel) > 0 && !back) speed += (goal - speed) * damp(1.8, dt);
    else if (goal > speed) speed = Math.min(goal, speed + (speed < 7 ? 32 : 17) * dt);
    else speed = Math.max(goal, speed - (back ? 48 : 30) * dt);
    this.vel.x = Math.sin(way) * speed;
    this.vel.z = Math.cos(way) * speed;
  }

  private perch(spot: Spot, yaw: number) {
    this.webbed = false;
    const poses = crouches(this.physics, this.grapple, spot);
    this.sit = { pose: poses[0], poses, shift: 5 + Math.random() * 3, yaw, ease: 0, from: this.pos.clone().sub(spot.stand) };
    this.hold = spot;
    this.perched = true;
    this.action = null;
    this.clipNow = '';
    this.settling = 0;
    this.vel.set(0, 0, 0);
  }

  /** sat on a spot: true while he stays there */
  private crouched(dt: number, locked: boolean, wish: Vector3, sprint: boolean): boolean {
    const spot = this.hold!, sit = this.sit;
    if (spot.follow) {
      const now = new Vector3();
      if (!spot.follow(now) || now.distanceToSquared(spot.bite) >= 36) { this.hold = null; this.perched = false; return false; }
      const moved = now.sub(spot.bite);
      spot.stand.add(moved); spot.bite.add(moved);
    }
    const jump = this.input.hit('jump'), drop = this.input.hit('dive');
    if (!locked && (jump || drop)) {
      // off it: a leap the way he means to go, or over the edge and down
      const way = wish.lengthSq() ? wish.clone() : drop && spot.kind === 'ledge' ? spot.normal.clone() : new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      this.hold = null;
      this.perched = false;
      // (a rail or a parapet in the way of the leap is stepped up onto first, or it would stop him dead)
      const knee = this.pos.clone().setY(this.pos.y + 0.4);
      if (!drop && this.physics.raycast(knee, way.clone().normalize(), 0.9) && !this.physics.raycast(knee.setY(this.pos.y + 1.6), way.clone().normalize(), 1.2)) this.pos.y += 1.1;
      this.jump(drop ? 5 : sprint ? 17 : 13);
      this.vel.x = way.x * (drop ? 9 : sprint ? 18 : 9);
      this.vel.z = way.z * (drop ? 9 : sprint ? 18 : 9);
      this.yaw = Math.atan2(way.x, way.z);
      this.trickDue = !drop;
      if (!drop) this.startAction('zip_launch', 0.42, false);
      return true;
    }
    if (!locked && (wish.lengthSq() || this.input.hit('stunt'))) {
      this.hold = null;
      this.perched = false;
      this.startAction('perch_rise', 0.34, false);
      return false;
    }
    sit.shift -= dt;
    if (sit.shift <= 0 && sit.poses.length > 1) {
      sit.pose = sit.poses[(sit.poses.indexOf(sit.pose) + 1) % sit.poses.length];
      sit.shift = 5 + Math.random() * 4;
    }
    sit.ease = Math.min(1, sit.ease + dt / 0.22);
    this.pos.copy(spot.stand).addScaledVector(sit.from, 1 - sit.ease * sit.ease * (3 - 2 * sit.ease));
    this.yaw += angleDiff(sit.yaw, this.yaw) * damp(9, dt);
    this.vel.set(0, 0, 0);
    this.coyote = 0.12;
    // (held exactly: the capsule's own collision would shoulder him off a narrow spot)
    this.collider.setTranslation({ x: this.pos.x, y: this.pos.y + CENTRE, z: this.pos.z });
    return true;
  }

  /** vault low obstacles automatically and run up walls when sprinting */
  private parkour(wish: Vector3, normals: Vector3[], speed: number, sprint: boolean) {
    const ahead = this.pos.clone().addScaledVector(wish, 1.1);
    const probe = ahead.clone().add(new Vector3(0, 2.4, 0));
    const top = this.physics.raycast(probe, new Vector3(0, -1, 0), 2.4);
    if (top && top.normal.y > 0.7) {
      const h = top.point.y - this.pos.y;
      if (h > 0.45 && h < 1.7 && speed > 4) {
        this.jump(Math.sqrt(2 * GRAVITY * (h + 0.6)));
        // a hand down and over something low, a full turn over something tall
        this.startAction(h < 1.15 ? 'vault' : 'flip', 0.55, false);
        return;
      }
    }
    if (!sprint || this.tetherWanted) return;
    const wall = normals.find((n) => Math.abs(n.y) < 0.3 && n.dot(wish) < -0.6);
    if (wall && this.confirmWall(wall)) {
      this.enterWall(wall, 'wallrun');
      this.vel.set(0, 14, 0);
    }
  }

  private confirmWall(n: Vector3) {
    return !!this.physics.raycast(this.pos.clone().add(new Vector3(0, 1.9, 0)), n.clone().negate(), 1.2);
  }

  private jump(power: number) {
    this.ease = null;
    this.chain = 0;
    this.trickDue = this.trickSpent = false;
    this.vel.y = power;
    this.mode = 'air';
    this.airTime = 0;
    this.coyote = 0;
    this.perched = false;
    this.action = null;
    this.hop = false;
    this.events.jump();
    // off a run it is a stride thrown long, one leg reaching; standing, a spring off both
    this.clipNow = Math.hypot(this.vel.x, this.vel.z) > 6 ? this.styles.pick(['jump_run', 'jump_run_b']) : this.styles.pick(['jump', 'jump_b']);
    this.model.play(this.clipNow, { once: true, restart: true, fade: 0.06 });
  }

  /** the nearest wall within arm and leg reach, if any */
  private nearWall(reach: number): Vector3 | null {
    let best: Vector3 | null = null, near = reach;
    for (let k = 0; k < 8; k++) {
      const a = this.yaw + (k * Math.PI) / 4;
      const h = this.physics.raycast(this.pos.clone().add(new Vector3(0, 1, 0)), new Vector3(Math.sin(a), 0, Math.cos(a)), near);
      if (h && Math.abs(h.normal.y) < 0.3) { near = h.distance; best = h.normal.clone().setY(0).normalize(); }
    }
    return best;
  }

  /** push off a wall with the feet: out, up and along, turning over on the way */
  private wallKick(n: Vector3) {
    this.ease = null;
    this.hop = false;
    const along = new Vector3(this.vel.x, 0, this.vel.z);
    along.addScaledVector(n, -along.dot(n)).multiplyScalar(0.8);
    const cam = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    along.addScaledVector(n, 14);
    if (cam.dot(n) > 0) along.addScaledVector(cam, 8);
    this.vel.set(along.x, Math.max(14, this.vel.y + 6), along.z);
    this.mode = 'air';
    this.airTime = 0.3;
    this.wallCooldown = 0.25;
    this.bounceWindow = 0;
    this.kickBuffer = 0;
    this.yaw = Math.atan2(this.vel.x, this.vel.z);
    this.action = null;
    if (!this.trickSpent) this.turn(this.styles.pick(TRICKS.wall), true);
    else this.startAction('wallbounce', 0.5, false);
    this.events.jump();
  }

  /** hitting a wall in flight without taking hold: kick off it, keeping the run of the flight */
  private bounce(n: Vector3, velocity: Vector3, lift = true) {
    const flat = new Vector3(n.x, 0, n.z).normalize();
    const approach = -velocity.dot(flat);
    const out = clamp(approach * 0.55, 9, 18);
    this.ease = null;
    this.vel.copy(velocity).addScaledVector(flat, approach + out).multiplyScalar(0.96);
    this.vel.y = lift ? Math.max(velocity.y * 0.35, approach > 8 ? 9 : 4) : Math.min(velocity.y * 0.5, 1.5);
    // met square on, the kick goes off to the side the wish or the open air is on
    const side = new Vector3().crossVectors(UP, flat);
    const along = velocity.dot(side);
    const spare = clamp(approach * 0.7, 0, 20) - Math.abs(along);
    if (spare > 0) {
      const cam = this.heading().dot(side);
      let s = Math.abs(along) > 3 ? Math.sign(along) : Math.abs(cam) > 0.3 ? Math.sign(cam) : 0;
      if (!s) {
        const from = this.chest.addScaledVector(flat, 3);
        const room = (k: number) => this.physics.raycast(from, side.clone().multiplyScalar(k), 40)?.distance ?? 40;
        s = room(1) >= room(-1) ? 1 : -1;
      }
      this.vel.addScaledVector(side, s * spare);
    }
    this.wallCooldown = 0.2;
    this.bounceWindow = 0.35;
    this.bounceNormal.copy(flat);
    this.yaw = Math.atan2(this.vel.x, this.vel.z);
    this.retry = 0.18;
    if (this.kickBuffer > 0) { this.wallKick(flat); return; }
    this.action = null;
    // a turn off the wall if this flight still has its trick to give
    if (approach > 9 && this.clearance(0.3) > 4 && !this.trickSpent) this.turn(this.styles.pick(TRICKS.wall), true);
    else this.startAction('wallbounce', 0.5, false);
    this.trickWait = 0;
    this.events.jump();
  }

  /** bio-electric leap used by the ability system */
  superJump() {
    this.jump(34);
    this.pos.y += 0.3;
  }

  launch(v: Vector3) {
    this.hop = false;
    this.clipNow = '';
    this.ease = null;
    this.vel.copy(v);
    this.mode = 'air';
    this.anchor = null;
    this.airTime = 0;
    this.pos.y += 0.2;
  }

  private updateAir(dt: number, locked: boolean) {
    this.airTime += dt;
    this.coyote -= dt;
    const wish = locked ? new Vector3() : this.wish();
    const diving = this.input.held('dive');
    const grip = this.input.held('sprint');
    // a little hang at the top of an arc
    const hang = Math.abs(this.vel.y) < 7 && this.speed > 18 ? 20 : GRAVITY;
    // a jump of his own legs: cut short if the key is let go, floats a moment at
    // the top and comes down a shade faster than it went up
    const vault = this.vel.y;
    const jumped = !this.hop ? 1 : vault > 2.5 ? (this.input.held('jump') ? 1 : 1.4) : vault > -2.5 ? 0.72 : 1.12;
    this.vel.y -= (diving ? 48 : hang * jumped) * dt;
    if (wish.lengthSq()) {
      const flat = new Vector3(this.vel.x, 0, this.vel.z);
      const before = flat.length();
      const push = wish.clone().multiplyScalar(18);
      // (never into a face close ahead: nothing draws him on to a building)
      const free = room(this.physics, this.pos, wish, clamp(before * 0.6, 4, 22)).normal;
      if (free) push.addScaledVector(free, -Math.min(0, push.dot(free)));
      flat.addScaledVector(push, dt);
      const cap = Math.max(before, 15);
      if (flat.length() > cap) flat.setLength(cap);
      this.vel.x = flat.x;
      this.vel.z = flat.z;
      // and at speed the course itself comes round after the wish
      const d = angleDiff(Math.atan2(wish.x, wish.z), Math.atan2(flat.x, flat.z));
      if (before > 14 && Math.abs(d) < 2.4) this.turnCourse(d, 0.9 * dt, grip);
    }
    // momentum along the ground plane survives much longer than the fall itself
    const air = this.vel.length() * dt;
    const along = 1 - (diving ? 0.001 : 0.0019) * air;
    this.vel.x *= along;
    this.vel.z *= along;
    this.vel.y *= 1 - (diving ? 0.0011 : 0.0042) * air;
    if (this.vel.y < -75) this.vel.y = -75;
    if (this.action?.drift.lengthSq()) this.vel.lerp(this.action.drift, damp(20, dt));
    else if ((this.tetherWanted || (!grip && !diving)) && !locked && Math.hypot(this.vel.x, this.vel.z) > 11) steerClear(this.physics, this.pos, this.vel, dt, this.tetherWanted ? 1.2 : 0.8, !this.tetherWanted, false);
    this.face(this.vel.x * this.vel.x + this.vel.z * this.vel.z > 4 ? this.vel : wish, dt, 7);

    if (this.input.hit('jump') && !locked) {
      if (this.coyote > 0) { this.jump(12); this.hop = true; return; }
      if (this.bounceWindow > 0) { this.wallKick(this.bounceNormal); return; }
      const wall = this.nearWall(2.6);
      if (wall) { this.wallKick(wall); return; }
      this.kickBuffer = 0.22;
      if (this.airTime > 0.15) { this.mode = 'glide'; this.autoWing = false; this.action = null; return; }
    }
    // the trick turns by itself, and gives way before the ground or a wall
    const a = this.action;
    if (a && (this.selfTrick || this.called) && isTrick(a.name) && a.t / a.dur < 0.8 && !this.room(0.22)) this.action = null;
    else if (!a && this.trickWait <= 0 && !locked && !this.input.held('stunt')) this.autoTrick();
    this.fallIntoDive();
    const fall = -this.vel.y;
    const hspeed = Math.hypot(this.vel.x, this.vel.z);
    const vy = this.vel.y;
    const before = this.vel.clone();
    const res = this.integrate(dt);
    if (res.grounded && vy <= 0.5) { this.touchDown(fall, hspeed); return; }
    // wedged on a ledge or corner: shrug free
    this.jam = res.moved.lengthSq() < (dt * 1.5) ** 2 && res.normals.length ? this.jam + dt : 0;
    if (this.jam > 0.35) {
      this.jam = 0;
      for (const n of res.normals) this.vel.addScaledVector(n, 5);
      this.vel.y = Math.max(this.vel.y, 7);
      this.pos.y += 0.25;
    }
    if (this.wallCooldown <= 0 && !locked) {
      // On the hook he only ever kicks off a wall and flies on. He takes hold of
      // one when he is off the line and steering square into it, and only then.
      const hooked = this.tetherWanted || this.sinceHook < 0.35;
      for (const n of res.normals) {
        if (n.y < -0.8 && grip && !hooked && vy > 1) { this.mode = 'ceiling'; this.vel.set(0, 0, 0); return; }
        if (Math.abs(n.y) > 0.3) continue;
        const flat = new Vector3(n.x, 0, n.z).normalize();
        const approach = -before.dot(flat);
        // (a jump or a fall flown square at a wall still takes hold of it by itself)
        const square = !this.webbed && approach > 0.8 * Math.hypot(before.x, before.z) && approach > 2 && approach <= 24;
        const going = !hooked && !this.input.held('stunt') && (wish.dot(flat) < -0.6 || square);
        if (!going) {
          if (approach > (hooked ? 2 : 24)) { this.bounce(flat, before, !hooked); return; }
          // a graze on the hook: pushed clear, so that he never rides along the face
          if (hooked) this.vel.addScaledVector(flat, 4);
          continue;
        }
        if (!diving && this.airTime > 0.12 && this.confirmWall(n)) {
          const run = grip && vy > -20;
          this.enterWall(n, run ? 'wallrun' : 'wall');
          // a run keeps whatever speed was carried along the face; a cling slides to rest
          if (run) this.vel.set(before.x * 0.85, Math.max(12, hspeed * 0.55), before.z * 0.85);
          else {
            this.vel.copy(before).addScaledVector(flat, approach).multiplyScalar(0.3);
            this.vel.y = clamp(this.vel.y, -5, 6);
          }
          if (!run) this.startAction('wall_land', 0.4, false);
          this.events.land(3);
          return;
        }
      }
    }
  }

  /**
   * A long way to fall and falling fast: he tips over and goes down head first,
   * and swings his feet under again in time for whatever is below.
   */
  private fallIntoDive() {
    const vy = this.vel.y, held = this.input.held('dive');
    // (a turn of his own gives way at once to a dive that is asked for)
    const busy = !!this.action && (this.action.lock || (isTrick(this.action.name) && !(held && this.selfTrick)));
    if (!this.diving) {
      if (busy || this.airTime < 0.2) return;
      if ((vy < -17 && this.clearance(0.8) > 20) || (held && vy < -6 && this.clearance(0.8) > 9)) {
        this.diving = true;
        this.clipNow = '';
        this.startAction('dive_in', 0.5, false);
      }
    } else if (vy > -8 || this.clearance(0.5) < (held ? 6 : 8 - vy * 0.22)) {
      this.diving = false;
      this.clipNow = '';
      if (vy <= -8) this.startAction('dive_out', 0.42, false);
    }
  }

  private touchDown(fall: number, hspeed: number) {
    this.webbed = false;
    const a = this.action;
    // (only a trick he called for can be botched: one he turned by himself never costs him)
    const botched = !!a && !this.selfTrick && isTrick(a.name) && a.t / a.dur < 0.72;
    this.mode = 'ground';
    this.hop = false;
    this.vel.y = 0;
    this.action = null;
    this.chain = 0;
    this.trickDue = this.trickSpent = false;
    this.diving = false;
    this.autoWing = false;
    this.events.land(fall);
    this.stunts = 0;
    this.slung = false;
    // a low roof met at speed with the button held is run across, not stopped on
    if (this.tetherWanted && !botched && this.pos.y > 3 && this.pos.y < 45 && hspeed > 9 && fall < 34) {
      this.roof = { t: 0, dir: new Vector3(this.vel.x, 0, this.vel.z).normalize() };
      if (fall > 17) this.startAction('roll', 0.4, false);
      return;
    }
    this.settling = !botched && fall <= 16 && hspeed < 9 ? 0.9 : 0;
    if (botched) {
      this.vel.multiplyScalar(0.4);
      this.startAction('stumble', 0.7, true, new Vector3(this.vel.x, 0, this.vel.z).clampLength(0, 6));
    } else if (fall > 17 && hspeed > 6) this.startAction('roll', 0.6, true, new Vector3(this.vel.x, 0, this.vel.z).setLength(Math.min(hspeed, 21)));
    else if (fall > 26) { this.startAction('land_hard', 0.6, true); this.vel.set(0, 0, 0); }
    else if (fall > 16) { this.startAction('land', 0.44, true); this.vel.set(0, 0, 0); }
    else if (fall > 6) {
      // on the move the legs take it in their stride; standing, the knees soak it
      // up, the deeper and longer the harder he came down
      if (hspeed > 3.5 && this.wish().lengthSq() > 0) this.startAction('land_run', 0.26 + 0.012 * (fall - 6), false);
      else {
        this.vel.multiplyScalar(0.4);
        this.startAction('land', 0.26 + 0.016 * (fall - 6), false);
      }
    }
  }

  private updateSwing(dt: number) {
    const a = this.anchor!;
    if (a.kind === 'skim') { this.updateSkim(dt, a); return; }
    if (a.kind === 'sling') { this.updateSling(dt, a); return; }
    if (a.follow) {
      // the bite rides along with what it is stuck to, and the swing with it
      const now = new Vector3();
      if (!a.follow(now) || now.distanceToSquared(a.point) > 36) { this.release(false); return; }
      a.pivot.add(now.clone().sub(a.point));
      a.point.copy(now);
    }
    const wish = this.wish();
    const forward = this.input.held('forward') || this.input.held('sprint');
    const diving = this.input.held('dive');
    if (diving) this.vel.y -= 14 * dt;
    this.swingAge += dt;
    if (this.input.hit('jump')) { this.release(false); const up = this.settled(); up.y += 6; this.swerve(up, 0.16); this.trick(); return; }
    const mass = this.chest;

    // steering swings the whole arc round, without spending speed
    const flat = Math.hypot(this.vel.x, this.vel.z);
    if (wish.lengthSq() && flat > 3) {
      const d = angleDiff(Math.atan2(wish.x, wish.z), Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(d) > 2.7) { this.vel.x *= 1 - 1.3 * dt; this.vel.z *= 1 - 1.3 * dt; }
      else {
        const step = clamp(d, -1.9 * dt, 1.9 * dt);
        // (not toward a face close by)
        if (this.open(step)) swingTurn(mass, this.vel, a, step);
      }
    }
    const unsteered = this.vel.clone();
    // look down the coming arc and bend it early
    this.avoid(dt, a, mass, wish);
    steerClear(this.physics, this.pos, this.vel, dt, 1);
    if (!diving) this.floorGuard(dt, a);
    // all of that together is a firm push at most, never a jolt (harder only when
    // a roof is coming up fast and the alternative is hitting it)
    this.vel.sub(unsteered).clampLength(0, (unsteered.y < -10 && this.clearance(0.55) < 7 ? 300 : 170) * dt).add(unsteered);

    const pace = this.vel.length();
    const delta = swingStep(dt, mass, this.vel, a, forward);
    const from = this.pos.clone();
    const before = this.vel.clone();
    const res = this.physics.move(this.collider, this.pos, delta, CENTRE, true);
    let wall: Vector3 | null = null;
    for (const n of res.normals) {
      const into = this.vel.dot(n);
      if (into < 0) this.vel.addScaledVector(n, -into);
      if (Math.abs(n.y) < 0.4) wall = n;
    }
    this.knockClock -= dt;
    if (this.knockClock <= 0) this.knocks = 0;
    if (wall) {
      const flatN = new Vector3(wall.x, 0, wall.z).normalize();
      const approach = -before.dot(flatN);
      // a graze: keep most of the pace
      if (this.vel.length() > 4 && this.vel.length() < pace * 0.9) this.vel.setLength(pace * 0.9);
      // he kicks off it and swings on; the line is not given up for a touch
      this.vel.addScaledVector(flatN, approach > 2 ? Math.min(14, Math.max(5, approach * 0.8)) : 3);
      if (approach > 2 && this.wallCooldown <= 0) {
        this.wallCooldown = 0.25;
        this.knockClock = 1.2;
        // only a line that keeps throwing him at the wall is let go
        if (++this.knocks >= 3) {
          this.anchor = null;
          this.mode = 'air';
          this.airTime = 0.3;
          this.events.release(this.speed);
          this.bounce(flatN, before);
          return;
        }
        if (approach > 7 && !this.action) this.startAction('wallbounce', 0.5, false);
      }
    }
    // pinned against something: let go and hop clear
    const pinned = delta.lengthSq() > 0.002 && this.pos.distanceToSquared(from) < delta.lengthSq() * 0.09;
    // or left dangling with no way on
    const dangling = forward && this.vel.lengthSq() < 16 && a.length <= a.target + 0.1;
    this.jam = pinned || dangling ? this.jam + dt : 0;
    if (this.jam > (pinned ? 0.25 : 0.6)) {
      this.jam = 0;
      this.release(false);
      if (wall) this.vel.addScaledVector(wall, 7);
      else this.vel.addScaledVector(this.heading(), 9);
      this.vel.y += 7;
      this.retry = 0.35;
      return;
    }
    this.face(this.vel, dt, 9);
    if (res.grounded && this.vel.y <= 0.5) {
      // fast enough and hooked high: skim the surface and swing on up; just
      // caught, he hops off it rather than losing the line he has this moment taken
      if ((this.swingAge < 0.3 || Math.hypot(this.vel.x, this.vel.z) > 9) && a.pivot.y - this.pos.y > 8 && !diving) {
        this.vel.y = 6;
        this.pos.y += 0.2;
        a.target = Math.max(a.least ?? MIN_SWING, Math.min(a.target, this.chest.distanceTo(a.pivot) - 2));
      } else {
        this.anchor = null;
        this.mode = 'ground';
        this.retry = 0.25;
        this.action = null;
        return;
      }
    }
    // while the catch is still being taken up the hand draws in any loose silk, so
    // the line stays taut from the moment it bites
    if (this.swingAge < 0.6) a.length = Math.max(a.least ?? MIN_SWING, Math.min(a.length, this.chest.distanceTo(a.pivot) + 0.05));
    // let go at the best moment of the rise, and turn it into a trick
    const rope = a.pivot.clone().sub(this.chest);
    const len = rope.length() || 1;
    const upness = rope.y / len;
    const across = this.vel.lengthSq() - (this.vel.dot(rope) / len) ** 2;
    this.load += (clamp((across / len + 32 * upness - 30) / 60, 0, 1) - this.load) * damp(10, dt);
    // Let go when the arc is used up: well past the bite and climbing high on it,
    // or topped out on the far side. Never in the first moments after the catch.
    const past = rope.x * this.vel.x + rope.z * this.vel.z < 0;
    const hang = -(rope.x * a.down.x + rope.y * a.down.y + rope.z * a.down.z) / len;
    const low = this.clearance() < 12;
    const spent = (past && this.swingAge > 0.9 && (hang < (low ? 0.62 : 0.5) || (this.vel.y < 0.5 && hang < 0.86)))
      || (this.swingAge > 0.6 && hang < 0.2) || this.swingAge > 3.4
      || (this.swingAge > 1.4 && this.vel.lengthSq() < 64);
    if (spent || rope.y < -3) { this.release(true, true); this.retry = 0.2; }
    else this.catchTrick(a);
  }

  /**
   * May the course be turned by `angle`? Not when that swings it onto something
   * near enough to be met: steering must never argue with the flight's own sense
   * of the walls.
   */
  private open(angle: number) {
    const flat = Math.hypot(this.vel.x, this.vel.z);
    if (flat < 3) return true;
    const dir = new Vector3(this.vel.x / flat, 0, this.vel.z / flat);
    // (look a little further round than the turn goes, the way it is heading)
    const next = dir.clone().applyAxisAngle(UP, angle + Math.sign(angle) * 0.18);
    const look = clamp(flat * 0.8, 10, 34);
    const after = room(this.physics, this.pos, next, look).free;
    return after >= look || after > room(this.physics, this.pos, dir, look).free + 1;
  }

  /** bring the course round by up to `most` toward an angle `d` away, speed kept */
  private turnCourse(d: number, most: number, grip: boolean) {
    const turn = clamp(d, -most, most);
    if (grip || this.open(turn)) this.vel.applyAxisAngle(UP, turn);
  }

  /** bend the swing around what the arc ahead would meet, and keep to the middle of the street */
  private avoid(dt: number, a: Anchor, mass: Vector3, wish: Vector3) {
    this.lookClock -= dt;
    const flat = Math.hypot(this.vel.x, this.vel.z);
    if (this.lookClock <= 0) {
      this.lookClock = 0.1;
      this.dodge = 0;
      this.drift = 0;
      const HORIZON = 0.9;
      const clear = flat > 8 ? arcClear(this.physics, mass, this.vel, a, HORIZON) : HORIZON;
      const right = new Vector3(-this.vel.z, 0, this.vel.x).divideScalar(flat || 1);
      if (clear < HORIZON) {
        // try the side the player leans to first
        const lean = Math.sign((wish.lengthSq() ? wish : this.heading()).dot(right)) || 1;
        let best = clear;
        search: for (const angle of [0.25, 0.55, 0.95, 1.45]) {
          for (const s of [lean, -lean]) {
            // positive turns are to the left of the flight
            const turn = -s * angle;
            const t = arcClear(this.physics, mass, this.vel, a, HORIZON, turn);
            if (t > best + 0.12) { best = t; this.dodge = turn; }
            if (t >= HORIZON) break search;
          }
        }
        this.dodgeRate = clamp(0.9 / Math.max(0.15, clear), 1.4, 4.5);
        // with room to spare the line swings round in a curve
        if (clear > 0.4) this.dodgeRate = Math.min(this.dodgeRate, 150 / Math.max(30, flat));
        // no way round: take in line and ride over it
        if (!this.dodge) a.target = Math.max(a.least ?? MIN_SWING, Math.min(a.target, a.length - 6));
      }
      const wandering = !wish.lengthSq() || wish.x * this.vel.x + wish.z * this.vel.z > flat * 0.8;
      if (wandering && flat > 10) this.drift = clamp(corridorOffset(this.physics, mass, right) ?? 0, -7, 7);
    }
    if (this.dodge) {
      const step = clamp(this.dodge, -this.dodgeRate * dt, this.dodgeRate * dt);
      swingTurn(mass, this.vel, a, step);
      this.dodge -= step;
    }
    if (this.drift && flat > 10) {
      const k = (this.drift * 0.9 * dt) / flat;
      const vx = this.vel.x;
      this.vel.x -= this.vel.z * k;
      this.vel.z += vx * k;
    }
  }

  /** keep the feet well above whatever is underneath and ahead: take in line early, then cushion */
  private floorGuard(dt: number, a: Anchor) {
    const clear = this.clearance(0.55);
    if (clear < CLEARANCE && this.vel.y < 6) {
      a.target = Math.max(a.least ?? MIN_SWING, Math.min(a.target, a.length - (CLEARANCE - clear)));
    }
    // the faster the drop, the sooner the cushion starts
    const margin = 4.5 + Math.min(6, (this.vel.y * this.vel.y) / 220);
    if (clear < margin && this.vel.y < 2) {
      // bend the fall into forward flight
      const speed = this.vel.length();
      this.vel.y = Math.min(4, this.vel.y + (36 + (margin - clear) * 46) * dt);
      const flat = Math.hypot(this.vel.x, this.vel.z), want = Math.sqrt(Math.max(0, speed * speed - this.vel.y * this.vel.y));
      if (flat > 2 && want > flat) { const k = Math.min(want / flat, 1 + 2 * dt); this.vel.x *= k; this.vel.z *= k; }
      // about to scrape: a hard heave up, still a push and not a jump in speed
      if (clear < 1.6 && this.vel.y < 5) this.vel.y = Math.min(5, this.vel.y + 90 * dt);
    }
  }

  private updateZip(dt: number) {
    this.zipTime += dt;
    if (!this.run) { this.updateStrike(dt); return; }
    const run = this.run, { path, spot } = run;
    if (spot.follow) {
      // the spot rides along with what it belongs to
      const now = new Vector3();
      if (spot.follow(now) && now.distanceToSquared(spot.bite) < 36) {
        const moved = now.sub(spot.bite);
        path.p1.add(moved); spot.stand.add(moved); spot.bite.add(moved);
        this.zipPoint.copy(spot.bite);
        this.zipTarget.copy(spot.stand);
      } else spot.follow = undefined;
    }
    // jump, timed to the arrival, springs him on from the spot
    const left = path.time - this.zipTime;
    if (this.input.hit('jump') && left < 0.3) run.jumped = this.zipTime;
    const u = Math.min(1, this.zipTime / path.time);
    // follow the path's own pace; whatever he has fallen behind it by is made
    // up gently, so that brushing past something never turns into a lunge
    const goal = pathAt(path, u);
    const want = goal.clone().sub(pathAt(path, run.u));
    const lag = goal.sub(this.pos).sub(want);
    want.add(lag.clampLength(0, (u < 1 ? 5 : 9) * dt));
    run.u = u;
    // never a kick in one step: coming free of something that held him, the lines take him up again
    const carried = this.vel.clone().multiplyScalar(dt);
    want.sub(carried).clampLength(0, 5.5 * dt).add(carried);
    const before = this.pos.clone();
    // the last of the way goes straight on to the spot: there is room there, and
    // catching a toe on its lip would only jar
    const closing = u > CLOSING && this.pos.distanceTo(path.p1) < 4;
    let grounded = false;
    if (closing) {
      this.pos.add(want);
      this.collider.setTranslation({ x: this.pos.x, y: this.pos.y + CENTRE, z: this.pos.z });
    } else grounded = this.physics.move(this.collider, this.pos, want, CENTRE, true).grounded;
    this.vel.copy(this.pos).sub(before).divideScalar(Math.max(dt, 1e-4));
    this.face(u < 0.85 || spot.kind !== 'wall' ? this.vel : spot.normal.clone().negate(), dt, 14);
    // something got in the way after all: let go and fly on
    const off = pathAt(path, u).distanceTo(this.pos);
    run.stuck = off > 1.2 ? run.stuck + dt : 0;
    const late = this.zipTime - path.time;
    if ((run.stuck > 0.15 && u < 0.9) || (late > 0.25 && off > 0.7)) {
      this.run = null;
      this.mode = 'air';
      this.airTime = 0.3;
      this.vel.y = Math.max(this.vel.y, 4);
      return;
    }
    if (u < 1 || (off > 0.35 && late < 0.25)) return;
    this.run = null;
    if (run.jumped >= 0) { this.spring(spot, path.time - run.jumped < 0.14, run.far); return; }
    this.mode = 'air';
    this.airTime = 0.3;
    if (spot.kind === 'wall') {
      this.enterWall(spot.normal.clone(), 'wall');
      this.vel.set(0, 0, 0);
      this.startAction('wall_land', 0.4, false);
      this.events.land(4);
    } else if (spot.kind === 'ground') {
      this.mode = 'ground';
      this.vel.set(this.vel.x, 0, this.vel.z).multiplyScalar(0.3).clampLength(0, 7);
      this.events.land(8);
      this.startAction('land', 0.3, false);
    } else {
      this.pos.copy(spot.stand).y += 0.03;
      this.vel.set(0, 0, 0);
      this.mode = 'ground';
      this.perch(spot, this.camYaw);
      this.startAction('zip_perch', 0.34, false);
      this.events.land(4);
    }
    this.springTime = 0.25;
    this.springFrom = { spot, far: run.far };
    if (grounded) this.coyote = 0.12;
  }

  /** the combat pull: straight at the enemy */
  private updateStrike(dt: number) {
    const goal = this.zipTarget;
    const want = goal.clone().sub(this.pos).normalize().multiplyScalar(Math.min(58, 22 + this.zipTime * 130));
    this.vel.lerp(want, damp(16, dt));
    this.face(want, dt, 14);
    const arrive = Math.max(1.6, this.vel.length() * dt * 1.3);
    const before = this.pos.distanceTo(goal);
    this.integrate(dt);
    const after = this.pos.distanceTo(goal);
    const blocked = before - after < this.vel.length() * dt * 0.15;
    if (after > arrive && !(blocked && this.zipTime > 0.12) && this.zipTime < 3) return;
    this.mode = 'air';
    this.airTime = 0.3;
    this.vel.multiplyScalar(0.1);
    const cb = this.strikeDone;
    this.strikeDone = null;
    cb?.();
  }

  /** the launch off a point: on the way the view looks, higher and faster for good timing */
  private spring(spot: Spot, sharp: boolean, far: number) {
    this.hold = null;
    this.perched = false;
    this.springTime = 0;
    const f = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const speed = clamp(27 + far * 0.13, 28, 37) * (sharp ? 1.12 : 1);
    // off a wall with the view still on it: out and straight up past it
    if (spot.kind === 'wall' && f.dot(spot.normal) < -0.2) this.launch(spot.normal.clone().multiplyScalar(7).setY(sharp ? 27 : 24));
    else this.launch(f.multiplyScalar(speed).setY(sharp ? 19 : 16));
    this.wallCooldown = 0.3;
    this.yaw = Math.atan2(this.vel.x, this.vel.z) || this.yaw;
    this.trickDue = true;
    this.trickSpent = false;
    this.action = null;
    this.startAction('zip_launch', 0.42, false);
    this.events.boost();
  }

  /** wing flight: dive to gain speed, pull up to trade it for height */
  private updateGlide(dt: number) {
    const input = this.input;
    if (input.hit('jump')) {
      const wall = this.nearWall(2.6);
      if (wall) { this.wallKick(wall); return; }
      this.mode = 'air';
      this.autoWing = false;
      return;
    }
    const sink = 1.5;
    const flat0 = Math.hypot(this.vel.x, this.vel.z);
    let v = Math.hypot(flat0, this.vel.y + sink);
    let gamma = v > 0.01 ? Math.asin(clamp((this.vel.y + sink) / v, -1, 1)) : 0;
    // (all but still in the air, there is no climb to carry on with)
    if (flat0 < 6) gamma = Math.min(gamma, 0);
    let heading = flat0 > 1 ? Math.atan2(this.vel.x, this.vel.z) : this.camYaw;
    const turn = (input.held('left') ? 1 : 0) - (input.held('right') ? 1 : 0);
    // the view steers the wing, except back out over the edge of the city
    const e = playEdge(this.pos.x, this.pos.z);
    const wanted = this.nearEdge && Math.sin(this.camYaw) * e.nx + Math.cos(this.camYaw) * e.nz < 0.2 ? Math.atan2(e.nx, e.nz) : this.camYaw + turn * 0.7;
    // a wing that opened by itself minds what is ahead: a low block is cleared,
    // anything taller is gone round, whatever the view is doing
    const round = this.autoWing && !input.held('dive') ? this.glideRound(heading, v) : null;
    if (round?.way !== undefined) heading += clamp(angleDiff(round.way, heading), -2.6 * dt, 2.6 * dt);
    else heading += angleDiff(wanted, heading) * damp(2.2, dt);

    // the camera points the nose; W and S push it further, the dive key folds the wings
    let aim = -(this.camPitch - 0.15);
    if (input.held('forward')) aim -= 0.4;
    if (input.held('back')) aim += 0.45;
    if (input.held('dive')) aim = -1.05;
    aim = clamp(aim, -1.2, 0.7);
    // opened by itself to save a fall: pull out briskly and hold a safe height
    const auto = this.autoWing && !input.held('dive');
    const clear = auto ? this.clearance(0.8) : 0;
    // sinking some five metres a second; over street or water held off a few
    // metres up, over a low roof let down on to it to run across
    const sinking = -Math.asin(clamp(3.5 / v, 0, 0.3));
    if (auto) aim = this.tetherWanted && this.pos.y - clear > 3 && clear < 8 ? sinking : clamp((6 - clear) * 0.1, sinking, 0.45);
    else if (v < 16) aim = Math.min(aim, -0.25 - (16 - v) * 0.04);   // stall
    gamma += (aim - gamma) * damp(auto && gamma < aim ? 6.5 : 2.6, dt);
    const drag = (input.held('dive') ? 0.0016 : 0.0023) * v * v;
    v = clamp(v + (-22 * Math.sin(gamma) - drag) * dt, auto ? 21 : 8, 64);

    const flat = v * Math.cos(gamma);
    this.vel.set(Math.sin(heading) * flat, v * Math.sin(gamma) - sink, Math.cos(heading) * flat);
    if (this.tetherWanted || (!input.held('sprint') && !input.held('dive'))) steerClear(this.physics, this.pos, this.vel, dt, 0.9);
    if (auto) this.vel.y = round?.over ? Math.max(this.vel.y, Math.min(11, this.vel.y + 40 * dt)) : Math.min(this.vel.y, 1.5);
    this.face(this.vel, dt, 6);
    const res = this.integrate(dt);
    if (res.grounded) this.touchDown(Math.max(7, -this.vel.y), flat);
  }

  /** what stands in the way of a wing: to be cleared if low, else gone round */
  private glideRound(heading: number, speed: number): { over?: boolean; way?: number } | null {
    const dir = new Vector3(Math.sin(heading), 0, Math.cos(heading));
    const wall = this.physics.raycast(this.chest, dir, clamp(speed * 1.1, 16, 42));
    if (!wall || Math.abs(wall.normal.y) > 0.4) return null;
    const above = wall.point.clone().addScaledVector(wall.normal, -0.35);
    above.y += 30;
    const top = this.physics.raycast(above, new Vector3(0, -1, 0), 40);
    const climb = top && top.distance > 0.01 ? top.point.y + 2 - this.pos.y : 99;
    if (climb < 8 && climb < wall.distance * 0.45) return { over: true };
    const way = dir.clone();
    this.openHeading(this.chest, way);
    if (way.dot(dir) > 0.99) way.copy(dir).addScaledVector(wall.normal, 1.6).setY(0).normalize();
    return { way: Math.atan2(way.x, way.z) };
  }

  private enterWall(n: Vector3, mode: 'wall' | 'wallrun') {
    this.webbed = false;
    this.wallNormal.set(n.x, 0, n.z).normalize();
    this.mode = mode;
    this.action = null;
    this.anchor = null;
    this.chain = 0;
    this.trickDue = this.trickSpent = false;
    this.diving = false;
    this.climb.set(0, 1, 0);
  }

  private updateWall(dt: number) {
    const n = this.wallNormal;
    const sprint = this.input.held('sprint');
    const right = new Vector3().crossVectors(UP, n).normalize();
    let ix = 0, iy = 0;
    if (this.input.held('right')) ix += 1;
    if (this.input.held('left')) ix -= 1;
    if (this.input.held('forward')) iy += 1;
    if (this.input.held('back')) iy -= 1;
    const speed = sprint ? 14 : 5.2;
    const target = right.clone().multiplyScalar(ix * speed).addScaledVector(UP, iy * speed);
    // without steering, a run carries on the way it was going
    if (ix === 0 && this.mode === 'wallrun') target.addScaledVector(right, this.vel.dot(right) * 0.85);
    this.vel.lerp(target, damp(this.mode === 'wallrun' ? 3 : 10, dt));
    this.mode = this.vel.length() > 9 ? 'wallrun' : 'wall';

    if (this.input.hit('jump')) { this.wallKick(n); return; }
    if (this.input.held('dive')) { this.mode = 'air'; this.vel.copy(n).multiplyScalar(4); this.wallCooldown = 0.5; return; }

    // stand off the face far enough to pass whatever juts from it: ledges,
    // sills, pilasters, a landing of the fire stair; and draw back in after
    const gap = this.standOff(n, right) - (CAPSULE_RADIUS + 0.04);
    const move = this.vel.clone().multiplyScalar(dt).addScaledVector(n, -clamp(gap, -10 * dt, 2.5 * dt));
    const res = this.physics.move(this.collider, this.pos, move);
    // still by the wall? probe from the chest and the feet
    const chest = this.surface(n, this.pos.y + 1.3);
    const feet = this.surface(n, this.pos.y + 0.25);
    if (!chest && !feet) {
      if (this.turnCorner(n, right)) return;
      if (this.vel.y > 0.5) {
        // over the lip: hop onto the roof
        this.launch(n.clone().multiplyScalar(-6).setY(Math.min(17, 8 + this.vel.y * 0.45)));
        this.wallCooldown = 0.4;
        this.events.jump();
        this.startAction('flip', 0.55, false);
      } else { this.mode = 'air'; this.wallCooldown = 0.3; }
      return;
    }
    const hit = (chest ?? feet!).hit;
    if (Math.abs(hit.normal.y) < 0.3 && hit.normal.dot(n) > 0.8) n.set(hit.normal.x, 0, hit.normal.z).normalize();
    if (res.grounded && this.vel.y < 0) { this.mode = 'ground'; this.vel.set(0, 0, 0); }
    if (res.normals.some((c) => c.y < -0.8)) this.vel.y = Math.min(0, this.vel.y);
  }

  /** the wall (or what juts from it) level with a height, looking in from well outside */
  private surface(n: Vector3, y: number, along?: Vector3) {
    const into = n.clone().negate();
    // from well out; nearer in if that is already inside the house across a narrow gap
    for (const out of [OUTSIDE, 1.2, 0.5]) {
      const from = this.pos.clone().addScaledVector(n, out);
      from.y = y;
      if (along) from.add(along);
      const hit = this.physics.raycast(from, into, out + 2.8);
      if (!hit) return null;
      if (hit.distance > 0.01) return { hit, away: hit.distance - out };
    }
    return null;
  }

  /**
   * How far the nearest thing on the face is from the body's axis, counting a
   * little ahead of the way they are climbing, so that they are already out
   * round a ledge by the time they reach it.
   */
  private standOff(n: Vector3, right: Vector3) {
    const up = Math.max(0, this.vel.y) * 0.22, down = Math.max(0, -this.vel.y) * 0.16;
    const side = this.vel.dot(right);
    const lead = Math.abs(side) > 1 ? right.clone().multiplyScalar(Math.sign(side) * (0.35 + Math.abs(side) * 0.04)) : null;
    let near = Infinity;
    // (what is under the feet of someone climbing is already passed)
    for (let h = (this.vel.y > 0.5 ? 0.2 : -0.15) - down; h <= 2.05 + up; h += 0.23) {
      for (const along of lead ? [undefined, lead] : [undefined]) {
        const s = this.surface(n, this.pos.y + h, along);
        // (the ground underfoot and roofs are not the face)
        if (s && s.hit.normal.dot(n) > 0.5) near = Math.min(near, s.away);
      }
    }
    return near === Infinity ? CAPSULE_RADIUS + 0.04 : near;
  }

  /** running sideways off a wall: look round the corner for the next face */
  private turnCorner(n: Vector3, right: Vector3): boolean {
    const side = this.vel.dot(right);
    if (Math.abs(side) < 3) return false;
    const lateral = right.clone().multiplyScalar(Math.sign(side));
    const from = this.pos.clone().addScaledVector(lateral, 0.8).addScaledVector(n, -1.2);
    from.y += 1;
    const hit = this.physics.raycast(from, lateral.clone().negate(), 2.5);
    if (!hit || Math.abs(hit.normal.y) > 0.3 || hit.normal.dot(lateral) < 0.6) return false;
    const old = n.clone();
    const next = new Vector3(hit.normal.x, 0, hit.normal.z).normalize();
    const to = new Vector3(hit.point.x, this.pos.y, hit.point.z).addScaledVector(next, 0.5);
    // never step into something standing against that face
    if ([0.3, 1, 1.7].some((h) => this.physics.inside(to.clone().setY(to.y + h)))) return false;
    n.copy(next);
    this.pos.copy(to);
    this.vel.copy(old.multiplyScalar(-Math.abs(side))).setY(this.vel.y);
    return true;
  }

  private updateCeiling(dt: number) {
    const wish = this.wish();
    this.vel.copy(wish).multiplyScalar(this.input.held('sprint') ? 9 : 5);
    this.face(wish, dt);
    if (this.input.hit('jump') || this.input.held('dive')) { this.mode = 'air'; this.wallCooldown = 0.4; this.vel.y = -3; return; }
    this.physics.move(this.collider, this.pos, this.vel.clone().setY(2).multiplyScalar(dt));
    const up = this.physics.raycast(this.pos.clone().add(new Vector3(0, 1.4, 0)), UP, 1.2);
    if (!up) { this.mode = 'air'; this.wallCooldown = 0.3; }
  }

  /**
   * The city goes on past the part one can visit. Nearing its edge the course
   * bends back by itself: no stop, no jump back, no fall.
   */
  private turnBack(dt: number) {
    const p = this.pos, v = this.vel;
    const e = playEdge(p.x, p.z);
    const out = -(v.x * e.nx + v.z * e.nz);
    this.nearEdge = e.d < 12 || (out > 2 && e.d < 30 + out * 1.2);
    if (out > 0 && e.d < 16 + out * 1.5) {
      let side = Math.sign(v.z * e.nx - v.x * e.nz) || 1;
      // along the edge and back in; in a corner, along whichever side leads away
      const ahead = (k: number) => playEdge(p.x + (e.nx - e.nz * k * 0.7) * 40, p.z + (e.nz + e.nx * k * 0.7) * 40).d;
      if (ahead(-side) > ahead(side) + 8) side = -side;
      const want = Math.atan2(e.nx - e.nz * side * 0.7, e.nz + e.nx * side * 0.7);
      let rate = clamp((out / Math.max(2, e.d - 4)) * 2.4, 0.8, 8);
      // at the very line the turn is made whatever it takes, never a stop
      if (e.d < 4 + out * dt * 4) rate = 30;
      const turn = clamp(angleDiff(want, Math.atan2(v.x, v.z)), -rate * dt, rate * dt);
      v.applyAxisAngle(UP, turn);
      if (this.anchor) { const mass = this.chest; this.anchor.pivot.sub(mass).applyAxisAngle(UP, turn).add(mass); }
    }
    if (e.d < 0) {
      const back = Math.min(-e.d, 30 * dt);
      p.x += e.nx * back;
      p.z += e.nz * back;
    }
  }

  private bounds(dt: number) {
    const p = this.pos;
    this.turnBack(dt);
    // counted until he does something about it: a line, the wing, a footing
    if (this.mode !== 'air' && this.mode !== 'glide') this.skims = 0;
    // (over water there is nothing under the street's level to stand on)
    if (p.y < -2.3 || (p.y < -0.9 && !onLand(p.x, p.z))) this.skim();
  }

  /**
   * The water is not the end of anything: he skips off it and is thrown back up
   * to catch a line or open the wing. Only if he keeps dropping in with nothing
   * done about it is he put back on the last solid ground.
   */
  private skim() {
    this.events.splash(this.pos.clone());
    if (++this.skims > 3 && !this.tetherWanted) {
      this.skims = 0;
      this.teleport(this.safe.clone(), this.yaw);
      this.perched = false;
      return;
    }
    const way = this.heading();
    const run = Math.max(17, Math.min(34, Math.hypot(this.vel.x, this.vel.z) * 0.85));
    const up = clamp(-this.vel.y * 0.5, 23, 29);
    this.pos.y = Math.max(this.pos.y, -2.2);
    this.vel.set(way.x * run, up, way.z * run);
    this.mode = 'air';
    this.airTime = 0.3;
    this.anchor = null;
    this.ease = null;
    this.action = null;
    this.clipNow = '';
    this.retry = 0.2;
    this.wallCooldown = 0.2;
    const name = this.styles.pick(TRICKS.none);
    this.selfTrick = true;
    this.startAction(name, this.model.duration(name), false);
  }

  private play(name: string, fade: number, speed = 1, once = false) {
    this.clipNow = name;
    this.model.play(name, { fade, speed, once });
  }

  /**
   * On the line the body runs through a set of shapes as the arc goes by: drawn
   * behind the hand just after the catch, legs gathered on the way down, long and
   * stretched at the foot, then driving through and opening out at the top.
   */
  private hang(dt: number) {
    const a = this.anchor!;
    if (a.kind) { this.play(a.kind === 'skim' ? this.skimPose : 'sling_hold', 0.16); return; }
    const rope = this.chest.sub(a.pivot);
    const flat = Math.hypot(this.vel.x, this.vel.z) || 1;
    const along = (rope.x * this.vel.x + rope.z * this.vel.z) / flat;
    const at = clamp(Math.atan2(along, -rope.y) / 0.8, -1, 1);
    this.arc += (at - this.arc) * damp(10, dt);
    const set = SHAPES[this.shapes];
    const shares: Record<string, number> = {};
    const add = (name: string, w: number) => { shares[name] = (shares[name] ?? 0) + w; };
    let i = 0;
    while (i < ARC.length - 2 && this.arc > ARC[i + 1]) i++;
    const u = clamp((this.arc - ARC[i]) / (ARC[i + 1] - ARC[i]), 0, 1);
    const mix = u * u * (3 - 2 * u);
    // the first moments after the catch belong to the trailing shape, wherever the arc is
    const fresh = 1 - clamp((this.swingAge - 0.1) / 0.3, 0, 1);
    add(set[i], (1 - mix) * (1 - fresh));
    add(set[i + 1], mix * (1 - fresh));
    add(set[0], fresh);

    this.wallClock -= dt;
    if (this.wallClock <= 0) {
      this.wallClock = 0.2;
      this.wallShare = this.nearWall(3.4) ? 1 : 0;
    }
    // eased, so that a roof edge passing underneath or a wall coming near never jerks the pose
    const ease = damp(5, dt);
    this.lean += (clamp((Math.abs(this.turning) - 0.35) / 0.9, 0, 0.75) * Math.sign(this.turning) - this.lean) * ease;
    this.tuck += (clamp((10 - this.clearance(0.3)) / 4, 0, 1) * (1 - Math.abs(this.arc)) - this.tuck) * ease;
    this.brushing += (this.wallShare - this.brushing) * ease;
    const extra: [string, number][] = [
      [this.lean > 0 ? 'line_carve_l' : 'line_carve_r', Math.abs(this.lean)],
      ['line_wall', this.brushing * 0.8],
      ['line_skim', this.tuck],
    ];
    for (const [name, w] of extra) {
      if (w <= 0) continue;
      for (const k in shares) shares[k] *= 1 - w;
      add(name, w);
    }
    this.oneHanded = 0;
    for (const k in shares) if (ONE_HANDED.has(k)) this.oneHanded += shares[k];
    this.clipNow = 'hang';
    this.model.blend(shares, 'hang', 0.16);
  }

  private groundClip(dt: number, hs: number) {
    const wishing = !this.action && this.wish().lengthSq() > 0;
    if (this.charging) { this.play('perch', 0.15); return; }
    const was = this.lastSpeed;
    if (wishing && was < 1 && hs >= 1) { this.startAction('run_start', 0.3, false); return; }
    if (!wishing && was > 9.5 && hs <= 9.5) { this.startAction('stop', 0.45, false); return; }
    if (wishing && hs > 6 && this.wish().dot(this.vel) < -0.5 * hs) { this.startAction('turn_back', 0.34, false); return; }
    if (hs < 0.8) {
      if (this.perched) { this.play(this.sit.pose, 0.45); return; }
      // now and then a look around or a stretch
      this.idleClock += dt;
      if (this.idleClock > 7) {
        this.idleClock = 0;
        const name = this.styles.pick(['idle_look', 'idle_stretch']);
        this.startAction(name, this.model.duration(name), false);
        return;
      }
      this.play('idle', 0.3);
      return;
    }
    this.idleClock = 0;
    // walk, run and sprint pass into one another with the pace, feet in step
    const run = ramp(hs, 2.2, 4.6), sprint = ramp(hs, 9, 13.5);
    const shares = { walk: 1 - run, run: run * (1 - sprint), sprint: run * sprint };
    let len = 0;
    for (const g of ['walk', 'run', 'sprint'] as const) len += shares[g] * gaitSpeed(GAITS[g]) * GAITS[g].cycle;
    if (!this.clipNow.startsWith('stride')) this.phase = 0.05;
    this.phase += (dt * Math.max(hs, 0.8)) / Math.max(0.6, len);
    this.clipNow = 'stride';
    const lead = sprint > 0.5 ? 'sprint' : run > 0.5 ? 'run' : 'walk';
    this.model.stride(shares, lead, this.phase, 0.2);
  }

  private airClip(dt: number) {
    const vy = this.vel.y;
    if (this.diving) {
      if (!/^dive(_reach|_spin)?$/.test(this.clipNow)) this.play(this.styles.pick(['dive', 'dive_reach', 'dive_spin']), 0.3);
      return;
    }
    // rising from a jump: let the take-off play out
    if (this.clipNow.startsWith('jump') && vy > -5) return;
    if (vy < -9 && this.airTime > 0.5 && this.clearance() < 9) { this.play('brace', 0.25); return; }
    this.clipClock -= dt;
    const carried = vy > -9 && this.speed > 14 && !this.input.held('dive');
    const family = carried ? 'air' : 'fall';
    const playing = this.clipNow.startsWith(family);
    if (playing && (carried || this.clipClock > 0)) return;
    if (carried) this.play(this.styles.pick(['air_a', 'air_b', 'air_c']), 0.35);
    else {
      // a long drop shifts from one shape to another
      const name = this.clipNow.startsWith('fall') ? this.styles.pick(['fall', 'fall_back', 'fall_feet', 'fall_roll']) : 'fall';
      this.clipClock = 1.4 + Math.random() * 1.2;
      this.play(name, 0.45);
    }
  }

  /** choose the clip for the current state */
  private animate(dt: number) {
    const m = this.model;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    const heading = hs > 2 ? Math.atan2(this.vel.x, this.vel.z) : this.yaw;
    this.turning += (angleDiff(heading, this.lastHeading) / Math.max(dt, 1e-3) - this.turning) * damp(6, dt);
    this.lastHeading = heading;
    // a soft transition clip gives way as soon as it no longer fits
    if (this.action && !this.action.lock && this.mode === 'ground') {
      const wishing = this.wish().lengthSq() > 0, n = this.action.name;
      if ((n === 'run_start' && !wishing) || (n === 'stop' && wishing) || (n.startsWith('idle_') && (wishing || hs > 0.8))) this.action = null;
    }
    if (this.action?.name === 'wall_land' && this.speed > 1.5) this.action = null;
    if (!this.action && !this.frozen) {
      switch (this.mode) {
        case 'ground': this.groundClip(dt, hs); break;
        case 'air': this.airClip(dt); break;
        case 'swing': this.hang(dt); break;
        case 'zip': {
          const run = this.run;
          if (!run) this.play('zip', 0.1);
          else this.play(run.path.time - this.zipTime < 0.2 && run.spot.kind !== 'wall' ? 'zip_reach' : run.style, 0.14);
          break;
        }
        case 'glide': this.play('glide', 0.25); break;
        case 'wallrun': this.play('wallrun', 0.15, clamp(this.speed / gaitSpeed(GAITS.run), 0.8, 1.9)); break;
        case 'wall': case 'ceiling': {
          // hand over hand at a pace that matches the ground covered; a scramble when quick
          const v = this.speed;
          if (v < 0.8) this.play('cling', 0.3);
          else if (v < 2.6) this.play('crawl', 0.25, clamp(v / 0.85, 0.5, 2.6));
          else this.play('crawl_fast', 0.25, clamp(v / 2.33, 0.8, 2.8));
          break;
        }
      }
    } else if (this.action) this.clipNow = this.action.name;
    this.lastSpeed = this.mode === 'ground' ? hs : this.mode === 'air' ? 5 : 0;
    // speed lines drag behind the fastest flight and the hardest turns of the body
    const pace = this.speed;
    const smear = this.mode === 'ground' ? 0 : Math.max(clamp((pace - 30) / 28, 0, 1), this.action && isTrick(this.action.name) ? 0.45 : 0);
    m.uniforms.uSmear.value.copy(this.vel).multiplyScalar(pace > 1 ? smear / pace : 0);
    this.orient(dt);
    m.update(dt);

    this.limbs(dt);
    // no joint jumps as one pose gives way to the next (tricks and strikes are meant to snap)
    m.easePose(dt, this.action && (this.action.lock || isTrick(this.action.name)) ? Infinity : this.mode === 'ground' ? 40 : 27);
    this.keepOut(dt);
    // and the bends follow whatever the limbs have just been asked to do
    m.joints();
    this.twos(dt);
  }

  /**
   * In the comic styles his pose is timed the way the film times it, twos and
   * ones mixed: a pose that is calm is held for a twelfth of a second, one that
   * moves fast for a twenty-fourth, and a blow is always on twos. Only the
   * limbs are ever held. Where he is, how the whole figure is turned, the camera
   * and the line run on every frame.
   */
  private twos(dt: number) {
    const m = this.model, root = m.root, d = this.drawing;
    const flying = this.mode === 'air' || this.mode === 'swing' || this.mode === 'zip' || this.mode === 'glide';
    const name = this.action?.name;
    const strike = !!name && STRIKES.has(name);
    const held = comic.twos.value > 0 && (flying || strike || (!!name && isTrick(name)));
    // how fast head, hands and feet are moving within the figure itself
    root.updateMatrixWorld(true);
    let fastest = 0;
    TIPS.forEach((bone, i) => {
      const at = root.worldToLocal(m.worldPos(bone));
      if (dt > 0) fastest = Math.max(fastest, at.distanceTo(d.tips[i]) / dt);
      d.tips[i].copy(at);
    });
    // (and it stays on ones for a moment after, or the timing would stutter)
    d.quick = fastest > QUICK ? QUICK_FOR : Math.max(0, d.quick - dt);
    const hold = d.quick > 0 && !strike ? HOLD / 2 : HOLD;
    const fresh = !held || this.mode !== d.mode || this.action !== d.action || this.anchor !== d.anchor
      || (d.clock += dt) >= hold - 1e-4;
    if (fresh) {
      d.clock = d.clock >= hold - 1e-4 ? (d.clock - hold) % hold : 0;
      d.mode = this.mode;
      d.action = this.action;
      d.anchor = this.anchor;
    }
    m.show(fresh);
    root.updateMatrixWorld(true);
  }

  /**
   * The capsule keeps the body out of things, but a pose can reach past it: a
   * foot through a floor, a hand into a wall, the head into a ledge. Whatever
   * has gone through a surface is brought back to its face, the trunk by
   * shifting the whole figure, hands and feet by bending their own limbs.
   */
  private keepOut(dt: number) {
    const m = this.model, root = m.root;
    root.updateMatrixWorld(true);
    const core = this.pos.clone().add(new Vector3(0, CENTRE, 0));
    /** where the line from a sound point to a part meets something, if it does */
    const met = (from: Vector3, to: Vector3, room: number) => {
      const dir = to.clone().sub(from);
      const len = dir.length();
      if (len < 1e-3) return null;
      const hit = this.physics.raycast(from, dir.divideScalar(len), len + room);
      // (starting inside something tells nothing about where its face is)
      return hit && hit.distance > 1e-3 ? { hit, len } : null;
    };
    const push = new Vector3();
    for (const [name, room] of [['head', 0.12], ['chest', 0.14], ['hips', 0.13]] as const) {
      const at = m.worldPos(name).add(push);
      const found = met(core, at, room);
      if (!found) continue;
      const { hit } = found;
      const depth = room - at.clone().sub(hit.point).dot(hit.normal);
      if (depth > 0) push.addScaledVector(hit.normal, Math.min(depth, 0.7));
    }
    // out at once, back gently
    if (push.lengthSq() > this.shove.lengthSq()) this.shove.copy(push);
    else this.shove.lerp(push, damp(8, dt));
    root.position.add(this.shove);
    root.updateMatrixWorld(true);
    for (const side of ['L', 'R'] as const) {
      for (const [kind, from, end, mid] of [['leg', `thigh${side}`, `foot${side}`, `shin${side}`], ['arm', `upperArm${side}`, `hand${side}`, `foreArm${side}`]] as const) {
        // the knee or elbow first, then the end of the limb
        for (const [part, room] of [[mid, 0.07], [end, 0.075]] as const) {
          const origin = m.worldPos(from), at = m.worldPos(part);
          if (this.physics.inside(origin)) origin.copy(core);
          const found = met(origin, at, room);
          if (!found) continue;
          const { hit } = found;
          const depth = room - at.clone().sub(hit.point).dot(hit.normal);
          if (depth <= 0.01) continue;
          const to = m.worldPos(end).addScaledVector(hit.normal, Math.min(depth, 0.8));
          m.limbTo(kind, side, to);
          m.root.updateMatrixWorld(true);
        }
      }
    }
  }

  /**
   * What the clips cannot know: where the line goes. The body turns into a throw
   * and the arm snaps out at the very spot; the fist shuts as the line bites and
   * takes the weight; on letting go the fingers open and the arm follows through,
   * and the other hand is got ready for the next shot.
   */
  private limbs(dt: number) {
    const m = this.model;
    const onLine = this.mode === 'swing' && !!this.anchor, zipping = this.mode === 'zip';
    const lead = zipping ? 'R' : this.swingArm, other = lead === 'R' ? 'L' : 'R';
    const t = zipping ? this.zipTime : this.swingAge;
    const step = (from: number, to: number) => clamp((t - from) / (to - from), 0, 1);
    const target = onLine ? this.anchor!.point : zipping ? this.zipPoint : null;

    // shoulders, chest and eyes turn to where the line is going
    if (target) {
      const b = m.bearing(target);
      const yaw = clamp(b.yaw, -1.3, 1.3), pitch = clamp(b.pitch, -0.8, 0.6);
      const body = step(0, 0.06) * (1 - step(0.14, 0.42));
      const eyes = step(0, 0.05) * (1 - 0.65 * step(0.3, 0.6));
      m.nudge('spine', pitch * 0.12 * body, yaw * 0.2 * body);
      m.nudge('chest', pitch * 0.2 * body, yaw * 0.34 * body);
      m.nudge('neck', pitch * 0.25 * eyes, yaw * 0.25 * eyes);
      m.nudge('head', pitch * 0.35 * eyes, yaw * 0.3 * eyes);
    } else if (this.mode === 'air' && this.sinceRelease < 0.35) {
      // the push off the line: chest opens
      m.nudge('chest', -0.2 * Math.sin((Math.PI * this.sinceRelease) / 0.35));
    }

    // the legs and the free arm have weight of their own
    const free = this.mode === 'swing' || this.mode === 'air';
    const span = Math.max(dt, 1e-3);
    const acc = this.vel.clone().sub(this.pace).divideScalar(span).applyQuaternion(this.visualQ.clone().invert());
    this.pace.copy(this.vel);
    const want = free ? new Vector3(clamp(acc.z * 0.006 + acc.y * 0.002, -0.28, 0.4), 0, clamp(acc.x * 0.006, -0.25, 0.25)) : new Vector3();
    const h = Math.min(dt, 1 / 30);
    this.trailVel.addScaledVector(want.sub(this.trail), 55 * h).multiplyScalar(Math.exp(-7 * h));
    this.trail.addScaledVector(this.trailVel, h).clampLength(0, 0.5);
    if (free && !(this.action && isTrick(this.action.name))) {
      const x = this.trail.x, z = this.trail.z;
      m.nudge('thighL', x, 0, z);
      m.nudge('thighR', x * 0.7, 0, z);
      m.nudge('shinL', Math.max(0, x) * 0.8);
      m.nudge('shinR', Math.max(0, x) * 0.55);
      m.nudge(`upperArm${other}`, x * 0.6 * (1 - this.grip2), 0, z * 0.6 * (1 - this.grip2));
    }

    // and drive the arc as a gymnast's do on a high bar: trailing on the way
    // down, swung through ahead as he rises past the bottom
    let ahead = 0;
    if (onLine) {
      const rope = this.anchor!.pivot.clone().sub(this.chest);
      const flat = Math.hypot(this.vel.x, this.vel.z);
      if (flat > 4) ahead = clamp(((rope.x * this.vel.x + rope.z * this.vel.z) / (flat * (rope.length() || 1))) * 1.7, -1, 1) * clamp((this.speed - 10) / 18, 0, 1);
    }
    this.tap += (ahead - this.tap) * damp(7, dt);
    if (Math.abs(this.tap) > 0.01 && !(this.action && isTrick(this.action.name))) {
      const drive = this.tap > 0 ? this.tap * 0.28 : this.tap * 0.5;
      m.nudge('thighL', drive);
      m.nudge('thighR', drive * 0.75);
      m.nudge('shinL', Math.max(0, this.tap) * 0.3);
      m.nudge('shinR', Math.max(0, this.tap) * 0.2);
      // under the line's full pull the back bows and the chest is drawn open
      m.nudge('spine', -0.1 * this.load);
      m.nudge('chest', -0.14 * this.load);
    }

    // the second hand takes hold below the first as soon as the line has bitten
    // (a skim and a sling are flown with the other hand elsewhere)
    const gripping = onLine && !this.anchor!.kind && !(this.action && (this.action.lock || isTrick(this.action.name)));
    const flourish = this.oneHanded * ramp(this.arc, 0.35, 0.8);
    // (coming back to the line after a turn on it, the free arm has a long way to
    // travel, and takes it more gently than just after the catch)
    this.grip2 += ((gripping ? ramp(this.swingAge, 0.14, 0.3) * (1 - flourish) : 0) - this.grip2) * damp(gripping ? (this.swingAge > 0.7 ? 9 : 14) : 18, dt);

    // the next hand comes up, ready for the shot (not in a dive: there the arms stay back until it goes)
    const ready = this.mode === 'air' && this.tetherWanted && !this.diving && !this.input.held('dive') && this.vel.y > -12 && this.vel.y < 9 && this.sinceRelease > 0.18 && !(this.action && (this.action.lock || isTrick(this.action.name)));
    this.ready += ((ready ? 1 : 0) - this.ready) * damp(7, dt);
    if (this.ready > 0.02) {
      m.nudge(`upperArm${other}`, -0.75 * this.ready, 0, 0);
      m.nudge(`foreArm${other}`, -0.55 * this.ready);
    }
    for (const side of ['L', 'R'] as const) {
      // the two fists on the line are solved for points on it (below); here, the one-armed work
      if (onLine && this.grip2 > 0.001) break;
      const arm = this.arms[side];
      let w = 0, extend = arm.extend, curl = arm.curl, rate = 9;
      let at: Vector3 | null = null;
      if (target && side === lead && !(zipping && t > 0.18)) {
        // drawn back an instant, then straight out; the fist closes as the line bites
        w = 1; at = target; rate = 34;
        extend = 0.3 + 0.7 * step(0.025, 0.11);
        curl = 0.12 + 0.88 * step(0.09, 0.18);
      } else if (target && zipping) {
        // both hands on the lines for the haul, then the arms sweep back with it
        w = 0.85 * (1 - step(0.18, 0.34)); at = target; rate = 12;
        extend = 0.35 + 0.65 * step(0.08, 0.24);
        curl = step(0.14, 0.26);
      } else if (onLine && this.anchor!.twin && side === other) {
        // the second line of a sling, thrown with the other hand
        w = 1; at = this.anchor!.twin.point; rate = 34;
        extend = 0.3 + 0.7 * step(0.025, 0.11);
        curl = 0.12 + 0.88 * step(0.09, 0.18);
      } else if (this.mode === 'air' && this.sinceRelease < 0.22 && side === this.swingArm) {
        // letting go: the hand opens and the arm follows through towards where the line was
        rate = 7;
        curl = 1 - ramp(this.sinceRelease, 0, 0.07);
      }
      arm.w += (w - arm.w) * damp(rate, dt);
      if (at) {
        if (arm.w < 0.05) arm.at.copy(at);
        else arm.at.lerp(at, damp(28, dt));
      }
      arm.extend = extend;
      arm.curl = curl;
      if (arm.w > 0.02) m.aimArm(side, arm.at, arm.w, arm.extend, arm.curl);
    }
    if (onLine && this.grip2 > 0.001) this.twoHands(lead, other, target!);
  }

  /**
   * Both fists on the line, one above the other in front of the shoulders: the
   * lead high on it, the second just beneath, wherever the line runs.
   */
  private twoHands(lead: 'L' | 'R', other: 'L' | 'R', bite: Vector3) {
    const m = this.model, k = this.grip2;
    m.root.updateMatrixWorld(true);
    const shoulders = m.worldPos(`upperArm${lead}`).add(m.worldPos(`upperArm${other}`)).multiplyScalar(0.5);
    const dir = bite.clone().sub(shoulders).normalize();
    // the lead arm goes over from pointing down the line to gripping it
    const high = shoulders.clone().addScaledVector(dir, 0.5).lerp(m.worldPos(`upperArm${lead}`).addScaledVector(dir, 0.6), 1 - k);
    m.reachArm(lead, high, 1, 1);
    const first = this.grip(lead);
    const low = first.clone().addScaledVector(bite.clone().sub(first).normalize(), -0.17);
    m.reachArm(other, low, k, ramp(k, 0.3, 0.85));
    this.arms[lead].w = 1;
    this.arms[lead].at.copy(bite);
    this.arms[lead].extend = this.arms[lead].curl = 1;
    this.arms[other].w = 0;
  }

  /** place and rotate the model according to the movement surface */
  private orient(dt: number) {
    const root = this.model.root;
    // a damped spring driven by the change of velocity: hips and legs trail, then swing through
    const pull = this.lastVel.clone().sub(this.vel).divideScalar(Math.max(dt, 1e-3)).setY(0).clampLength(0, 60);
    this.lastVel.copy(this.vel);
    if (this.mode !== 'swing' && this.mode !== 'air') pull.set(0, 0, 0);
    pull.multiplyScalar(0.007).sub(this.sway).multiplyScalar(48).addScaledVector(this.swayVel, -6.5);
    this.swayVel.addScaledVector(pull, Math.min(dt, 1 / 30));
    this.sway.addScaledVector(this.swayVel, Math.min(dt, 1 / 30)).clampLength(0, 0.45);
    const q = new Quaternion().setFromAxisAngle(UP, this.yaw);
    const offset = new Vector3();
    const basis = (up: Vector3, fwd: Vector3) => {
      const z = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize();
      const x = new Vector3().crossVectors(up, z).normalize();
      return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, up, z));
    };
    let rate = 18;
    if (this.mode === 'swing' && this.anchor) {
      // hang from the hand: body axis follows the rope
      const toBite = this.anchor.point.clone().sub(this.chest).normalize();
      const up = this.anchor.pivot.clone().sub(this.chest).normalize().lerp(toBite, 0.55).lerp(UP, 0.18).add(this.sway).normalize();
      // (drawn along low, he rides it leaning, legs trailing; between two he hangs nearly upright)
      if (this.anchor.kind) up.copy(toBite).lerp(UP, this.anchor.kind === 'skim' ? 0.42 : 0.85).add(this.sway).normalize();
      const fwd = this.vel.lengthSq() > 4 ? this.vel.clone().normalize() : new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      if (Math.abs(fwd.dot(up)) < 0.98) q.copy(basis(up, fwd));
      // and the shoulders bank into a turn
      q.premultiply(new Quaternion().setFromAxisAngle(fwd, clamp(-this.turning * 0.16, -0.5, 0.5)));
      offset.copy(new Vector3(0, 1.1, 0)).addScaledVector(up, -1.1);
      rate = 12;
    } else if (this.mode === 'wall') {
      // the head leads: round to whichever way he is crawling, head first on the way down
      const want = this.vel.clone().addScaledVector(this.wallNormal, -this.vel.dot(this.wallNormal));
      const climb = this.climb.addScaledVector(this.wallNormal, -this.climb.dot(this.wallNormal));
      if (climb.lengthSq() < 1e-4) climb.copy(UP);
      climb.normalize();
      if (want.lengthSq() > 1) {
        want.normalize();
        const off = Math.atan2(new Vector3().crossVectors(climb, want).dot(this.wallNormal), climb.dot(want));
        climb.applyAxisAngle(this.wallNormal, clamp(off, -5.5 * dt, 5.5 * dt));
      }
      q.copy(basis(this.wallNormal, climb));
      offset.set(0, 0.9, 0).addScaledVector(this.wallNormal, -0.36);
    } else if (this.mode === 'wallrun') {
      const climb = this.vel.lengthSq() > 1 ? this.vel.clone().normalize() : UP.clone();
      q.copy(basis(this.wallNormal, climb));
      offset.set(0, 0.9, 0).addScaledVector(this.wallNormal, -0.36);
    } else if (this.mode === 'ceiling') {
      q.copy(basis(new Vector3(0, -1, 0), new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))));
      offset.set(0, 2 * CENTRE - 0.02, 0);
    } else if (this.mode === 'zip' && this.run) {
      // the body lies along the way it is being hauled, and swings upright to land
      const flat = Math.hypot(this.vel.x, this.vel.z);
      const climb = Math.atan2(this.vel.y, Math.max(flat, 1));
      const k = (this.run.style === 'zip_hop' ? 0.25 : this.run.style === 'zip_rise' ? 0.3 : 0.75)
        * clamp((this.run.path.time - this.zipTime - 0.05) / 0.22, 0, 1) * clamp(this.zipTime / 0.18, 0, 1);
      const pitch = this.run.style === 'zip_rise' ? (Math.PI / 2 - climb) * k : -climb * k;
      q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), clamp(pitch, -1.2, 1.2)));
      offset.set(0, CENTRE, 0).sub(new Vector3(0, CENTRE, 0).applyQuaternion(q));
      rate = 14;
    } else if (this.mode === 'ground' || this.mode === 'air') {
      // lean into turns
      const hs = Math.hypot(this.vel.x, this.vel.z);
      const bank = clamp(-this.turning * hs * 0.011, -0.3, 0.3) * (this.action?.lock ? 0 : 1);
      if (this.mode === 'air' && this.sway.lengthSq() > 1e-4) {
        q.premultiply(new Quaternion().setFromAxisAngle(new Vector3().crossVectors(UP, this.sway).normalize(), this.sway.length() * 0.7));
      }
      if (Math.abs(bank) > 0.01) {
        const lean = new Quaternion().setFromAxisAngle(new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), bank);
        q.premultiply(lean);
      }
      // into the start, back against the stop
      const gain = this.mode === 'ground' && !this.action?.lock ? clamp(((hs - this.hsWas) / Math.max(dt, 1e-3)) * 0.009, -0.16, 0.2) : 0;
      this.surge += (gain - this.surge) * damp(6, dt);
      if (Math.abs(this.surge) > 0.004) q.premultiply(new Quaternion().setFromAxisAngle(new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), this.surge));
      this.hsWas = hs;
      rate = this.mode === 'ground' ? 18 : 10;
    }
    this.visualQ.slerp(q, damp(rate, dt));
    root.quaternion.copy(this.visualQ);
    this.offset.lerp(offset, damp(16, dt));
    root.position.copy(this.pos).add(this.offset);
  }
}
