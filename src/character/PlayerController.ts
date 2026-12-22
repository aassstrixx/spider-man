// Player movement state machine: run, jump, tether swing, zip, glide, walls and ceilings.
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Input } from '../core/Input';
import { CENTRE, type Physics, type Hit } from '../physics/Physics';
import { angleDiff, clamp, damp, UP } from '../core/math';
import { arcClear, attachImpulse, CLEARANCE, corridorOffset, findAnchor, floorBelow, makeAnchor, MAX_RANGE, releaseImpulse, swingStep, swingTurn, type Anchor } from '../traversal/Tether';
import { steerClear } from '../traversal/Avoid';
import { isTrick, trickGroup, TRICKS, Variety } from './tricks';
import { GAITS, gaitSpeed } from './gait';
import type { Character } from './CharacterModel';
import { RIVER_HALF, BRIDGE_Z, playEdge } from '../world/layout';
import type RAPIER from '@dimforge/rapier3d-compat';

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
  private zipKind: 'ground' | 'perch' | 'wall' | 'strike' = 'ground';
  private zipNormal = new Vector3();
  private zipTime = 0;
  private strikeDone: (() => void) | null = null;
  wallNormal = new Vector3(0, 0, 1);
  private coyote = 0;
  private airTime = 0;
  private wallCooldown = 0;
  private perched = false;
  private swingArm: 'L' | 'R' = 'R';
  private tetherWanted = false;
  private retry = 0;
  /** the press that asked for a line has not been answered yet */
  private fresh = false;
  /** keeps a quick tap alive long enough to be answered */
  private hookBuffer = 0;
  /** the trick under way began by itself (no speed bonus, dropped early if room runs out) */
  private selfTrick = false;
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
  private queued = false;
  private tricks = new Variety();
  private styles = new Variety();
  private clipNow = '';
  private clipClock = 0;
  private phase = '';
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
  private armWeight = 0;
  private armTarget = new Vector3();
  private twoHands = 0;
  private offset = new Vector3();
  /** close to the boundary of the city and heading for it (or right beside it) */
  nearEdge = false;
  private swingAge = 0;
  private lookClock = 0;
  private drift = 0;
  private dodge = 0;
  private dodgeRate = 2;
  /** the body hangs with weight: it lags behind changes of speed and swings back */
  private sway = new Vector3();
  private swayVel = new Vector3();
  private lastVel = new Vector3();

  constructor(readonly model: Character, private physics: Physics, private input: Input, private events: PlayerEvents) {
    this.collider = physics.addCharacter();
  }

  teleport(p: Vector3, yaw: number) {
    this.pos.copy(p);
    this.safe.copy(p);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.mode = 'ground';
    this.anchor = null;
    this.action = null;
    this.perched = false;
    this.chain = 0;
    this.queued = false;
    this.armWeight = 0;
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
  /** surface direction where the zip line bites, if it bites a surface */
  get zipFace() { return this.zipKind === 'strike' ? null : this.zipNormal; }

  startAction(name: string, dur: number, lock = true, drift = new Vector3()) {
    this.action = { name, t: 0, dur, lock, drift };
    this.model.play(name, { once: true, restart: true, fade: 0.08, speed: this.model.duration(name) / dur });
  }

  private wish(): Vector3 {
    const f = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const r = new Vector3(-f.z, 0, f.x);
    const w = new Vector3();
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
  aimed(): Hit | null {
    const dir = this.aimDir, chest = this.chest;
    // whatever stands between the camera and the hero does not count
    const skip = Math.max(0, chest.clone().sub(this.aimOrigin).dot(dir));
    const from = this.aimOrigin.clone().addScaledVector(dir, skip);
    // look far past the line's reach: the hand's path to a distant spot may
    // still cross something near enough to take the line
    const seen = this.physics.raycast(from, dir, 450);
    if (!seen || seen.distance < 0.01) return null;
    const to = seen.point.clone().sub(chest);
    const reach = to.length();
    // something in the way of the hand takes the line instead
    const inWay = this.physics.raycast(chest, to.divideScalar(reach), reach - 0.05);
    const hit = inWay && inWay.point.distanceTo(seen.point) > 0.3 ? inWay : seen;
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

  /** one cannot swing from the ground under one's feet */
  private swingable(hit: Hit) { return !(hit.normal.y > 0.7 && hit.point.y < this.pos.y + 0.5); }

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
  private pickAnchor(mass: Vector3, heading: Vector3, wish: Hit | null, drop: number): { hit: Hit; anchor: Anchor } | null {
    const list: { hit: Hit; score: number }[] = [];
    findAnchor(this.physics, mass, heading, null, { side: -this.lastSide, list });
    list.sort((a, b) => b.score - a.score);
    // the best few, spread out: neighbouring rays mostly strike the same wall
    const spots: { hit: Hit; score: number }[] = [];
    for (const c of list) {
      if (spots.every((o) => o.hit.point.distanceToSquared(c.hit.point) > 30)) spots.push(c);
      if (spots.length >= 9) break;
    }
    if (wish) spots.unshift({ hit: wish, score: (spots[0]?.score ?? 0) + 0.8 });
    let best: { hit: Hit; anchor: Anchor } | null = null, bestScore = -1e9;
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
    // the aimed spot; failing that a picked one; failing that anything at all
    let hit = chosen;
    let anchor = hit && makeAnchor(this.physics, hit, mass, this.vel, heading, drop, true);
    if (!anchor) ({ hit, anchor } = this.pickAnchor(mass, heading, usable, drop) ?? { hit: null, anchor: null });
    if (!anchor) {
      hit = findAnchor(this.physics, mass, heading, null, { side: -this.lastSide, wide: true });
      anchor = hit && makeAnchor(this.physics, hit, mass, this.vel, heading, drop, true);
    }
    if (!hit || !anchor) return false;
    if (grounded) { this.vel.y = Math.max(this.vel.y, 11); this.pos.y += 0.3; }
    if (this.mode === 'wall' || this.mode === 'wallrun') this.vel.addScaledVector(this.wallNormal, 9).y += 6;
    const fast = this.vel.y < -22 || this.clipNow.startsWith('dive');
    this.anchor = anchor;
    attachImpulse(this.vel, mass, anchor, heading);
    this.swingArm = this.swingArm === 'R' ? 'L' : 'R';
    this.lastSide = Math.sign((hit.point.x - mass.x) * heading.z - (hit.point.z - mass.z) * heading.x) || -this.lastSide;
    this.mode = 'swing';
    this.autoWing = false;
    this.jam = 0;
    this.chain = 0;
    this.queued = false;
    this.phase = '';
    this.action = null;
    this.swingAge = 0;
    this.lookClock = 0;
    this.dodge = 0;
    const catching = fast ? 'swing_drop' : this.styles.pick(['catch_a', 'catch_b']);
    this.startAction(catching, fast ? 0.45 : 0.3, false);
    this.events.tether(hit.point);
    return true;
  }

  private release(flip: boolean, auto = false) {
    if (this.mode !== 'swing') return;
    // letting go on the upswing is rewarded with extra height and speed
    const angle = Math.atan2(this.vel.y, Math.hypot(this.vel.x, this.vel.z));
    const perfect = !auto && angle > 0.3 && angle < 1.1 && this.speed > 22;
    const a = this.anchor;
    releaseImpulse(this.vel, a ? { dir: a.pivot.clone().sub(this.chest).normalize(), by: a.stretch ?? 0 } : undefined);
    if (perfect) { this.vel.multiplyScalar(1.07); this.vel.y += 4; }
    // never let go straight into the street
    if (!this.input.held('dive') && this.clearance() < CLEARANCE + 2) this.vel.y = Math.max(this.vel.y, 11);
    this.anchor = null;
    this.mode = 'air';
    this.airTime = 0.3;
    this.action = null;
    this.clipNow = '';
    this.events.release(this.speed);
    if (flip) this.autoTrick();
    if (!this.action) this.startAction(this.styles.pick(['release', 'release_b', 'release_c']), 0.5, false);
  }

  /** a pirouette chosen by the direction held; pressing again near its end chains the next */
  trick() {
    const onLine = this.mode === 'swing';
    if (this.mode !== 'air' && !onLine) return;
    const a = this.action;
    if (a && isTrick(a.name)) {
      if (a.t / a.dur > 0.45) this.queued = true;
      return;
    }
    if (a && a.lock) return;
    if (!onLine && this.clearance(0.3) < 3) return;
    const i = this.input;
    const x = (i.held('right') ? 1 : 0) - (i.held('left') ? 1 : 0), y = (i.held('forward') ? 1 : 0) - (i.held('back') ? 1 : 0);
    const name = this.tricks.pick(onLine ? TRICKS.line : TRICKS[trickGroup(x, y)]);
    this.selfTrick = false;
    this.startAction(name, this.model.duration(name), false);
    this.events.trick();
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

  /** in open air the hero turns tricks without being asked, to suit how he is flying */
  private autoTrick() {
    if (this.mode !== 'air' || this.action || this.airTime < 0.25 || this.clearance() < 6) return;
    const vy = this.vel.y, flat = Math.hypot(this.vel.x, this.vel.z);
    const list: readonly string[] = this.input.held('dive') ? ['twist', 'screw', 'spin', 'pike', 'jackknife']
      : Math.abs(this.turning) > 0.7 ? (this.turning > 0 ? [...TRICKS.left] : [...TRICKS.right])
        : vy > 8 ? ['backflip', 'layout', 'double', 'flip', 'twist']
          : vy < -22 ? ['swan', 'layout', 'star', 'screw', 'backflip', 'twist']
            : flat > 28 ? ['barrel_l', 'barrel_r', 'corkscrew_l', 'corkscrew_r', 'spin', 'screw', 'flip']
              : [...TRICKS.none, ...TRICKS.forward, ...TRICKS.back];
    const name = this.tricks.pick(list);
    const dur = this.model.duration(name);
    if (!this.room(dur + 0.15)) { this.trickWait = 0.3; return; }
    this.selfTrick = true;
    this.startAction(name, dur, false);
    this.events.trick();
  }

  /** a finished trick pays out: a little speed, and the chain grows */
  private trickFinished() {
    this.chain++;
    if (!this.selfTrick) { this.vel.x *= 1.04; this.vel.z *= 1.04; }
    this.trickWait = 0.15 + Math.random() * 0.3;
    this.events.trickDone?.(this.chain, this.selfTrick);
    if (this.queued) {
      this.queued = false;
      this.action = null;
      this.trick();
    }
  }

  /** Right mouse: pull quickly to the very spot under the crosshair. */
  zip(): boolean {
    const hit = this.aimed();
    if (!hit || playEdge(hit.point.x, hit.point.z).d < 0) return false;
    const target = hit.point.clone();
    this.zipNormal.copy(hit.normal);
    this.zipKind = 'ground';
    if (Math.abs(hit.normal.y) < 0.5) {
      this.zipKind = 'wall';
      // aimed just under the top of a wall: come to rest on the edge above it
      const probe = hit.point.clone().addScaledVector(hit.normal, -0.6).add(new Vector3(0, 2.5, 0));
      const top = this.physics.raycast(probe, new Vector3(0, -1, 0), 3);
      if (top && top.distance > 0.05 && top.point.y >= hit.point.y - 0.2) {
        target.copy(top.point);
        this.zipKind = 'perch';
      } else target.addScaledVector(hit.normal, 0.45).y -= 0.9;
    } else if (hit.normal.y < 0) target.y -= 2;
    this.zipPoint.copy(hit.point);
    this.beginZip(target);
    return true;
  }

  private beginZip(target: Vector3) {
    this.zipTarget.copy(target);
    this.zipTime = 0;
    this.anchor = null;
    this.mode = 'zip';
    this.action = null;
    this.swingArm = 'R';
    this.events.zip(target);
  }

  /** used by combat: fly to an enemy and call back on contact */
  strike(target: Vector3, done: () => void) {
    this.zipKind = 'strike';
    this.zipPoint.copy(target).y += 1;
    this.strikeDone = done;
    this.beginZip(target);
  }

  update(dt: number) {
    this.time += dt;
    this.wallCooldown -= dt;
    this.bounceWindow -= dt;
    this.kickBuffer -= dt;
    this.trickWait -= dt;
    if (this.action) {
      this.action.t += dt;
      if (this.action.t >= this.action.dur) {
        const done = this.action.name;
        this.action = null;
        if (isTrick(done) && (this.mode === 'air' || this.mode === 'swing')) this.trickFinished();
      }
    }
    if (this.frozen) { this.animate(dt); return; }
    const input = this.input;
    const locked = !!this.action?.lock;

    this.hookBuffer -= dt;
    // a press counts even in the middle of a landing or a trick
    if (input.hit('tether')) { this.hookBuffer = 0.35; this.fresh = true; this.retry = 0; }
    this.tetherWanted = input.held('tether') || this.hookBuffer > 0;
    if (!this.tetherWanted) {
      this.noHook = false;
      if (this.mode === 'swing') this.release(true);
      if (this.autoWing && this.mode === 'glide') { this.mode = 'air'; this.autoWing = false; }
    }
    // only being knocked about or a finishing blow holds the line back
    const busy = locked && ['hurt', 'knockdown', 'getup', 'finisher'].includes(this.action!.name);
    if (this.tetherWanted && !busy && this.mode !== 'swing' && this.mode !== 'zip') {
      this.retry -= dt;
      // a press is answered at once; a held line lets the rise and the trick play out first
      const a = this.action;
      const showing = !!a && isTrick(a.name) && a.t / a.dur < 0.7 && this.vel.y > -14 && this.clearance(0.6) > 14;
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
    if (input.hit('trick')) this.trick();

    const aim = this.aimed();
    this.aimState = !aim ? 'far' : this.swingable(aim) ? 'ready' : 'zip';
    if (aim) this.aimPoint.copy(aim.point);
    this.probeClock -= dt;
    if (this.probeClock <= 0) {
      this.probeClock = 0.15;
      this.canTether = this.mode === 'swing' || this.aimState === 'ready' || !!this.search(true);
    }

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

  private integrate(dt: number) {
    const before = this.pos.clone();
    const res = this.physics.move(this.collider, this.pos, this.vel.clone().multiplyScalar(dt));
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
    const wish = locked ? new Vector3() : this.wish();
    const sprint = this.input.held('sprint');
    const target = wish.clone().multiplyScalar(sprint ? 15.5 : 7);
    if (this.action?.drift.lengthSq()) target.copy(this.action.drift);
    // speed carried in from a swing or a roll bleeds off gradually instead of stopping dead
    const carried = Math.hypot(this.vel.x, this.vel.z) > target.length() + 1 && wish.dot(this.vel) > 0;
    const k = damp(this.action?.drift.lengthSq() ? 30 : carried ? 1.8 : wish.lengthSq() ? 9 : 13, dt);
    this.vel.x += (target.x - this.vel.x) * k;
    this.vel.z += (target.z - this.vel.z) * k;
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
        this.trick();
        return;
      }
    }

    if (this.input.hit('jump') && (!locked || this.action?.name === 'roll')) {
      this.jump(sprint ? 14 : 12);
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

  /** vault low obstacles automatically and run up walls when sprinting */
  private parkour(wish: Vector3, normals: Vector3[], speed: number, sprint: boolean) {
    const ahead = this.pos.clone().addScaledVector(wish, 1.1);
    const probe = ahead.clone().add(new Vector3(0, 2.4, 0));
    const top = this.physics.raycast(probe, new Vector3(0, -1, 0), 2.4);
    if (top && top.normal.y > 0.7) {
      const h = top.point.y - this.pos.y;
      if (h > 0.45 && h < 1.7 && speed > 4) {
        this.jump(Math.sqrt(2 * GRAVITY * (h + 0.6)));
        this.startAction('flip', 0.55, false);
        return;
      }
    }
    if (!sprint) return;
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
    this.chain = 0;
    this.vel.y = power;
    this.mode = 'air';
    this.airTime = 0;
    this.coyote = 0;
    this.perched = false;
    this.action = null;
    this.events.jump();
    this.clipNow = this.styles.pick(['jump', 'jump_b']);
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
    const name = this.styles.pick(TRICKS.wall);
    this.selfTrick = true;
    this.action = null;
    this.startAction(name, this.model.duration(name), false);
    this.events.jump();
    this.events.trick();
  }

  /** hitting a wall in flight without taking hold: kick off it, keeping the run of the flight */
  private bounce(n: Vector3, velocity: Vector3) {
    const flat = new Vector3(n.x, 0, n.z).normalize();
    const approach = -velocity.dot(flat);
    const out = clamp(approach * 0.55, 9, 18);
    this.vel.copy(velocity).addScaledVector(flat, approach + out).multiplyScalar(0.96);
    this.vel.y = Math.max(velocity.y * 0.35, approach > 8 ? 9 : 4);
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
    if (approach > 9 && this.clearance(0.3) > 4) {
      // a trick off the wall, all by itself
      const name = this.styles.pick(TRICKS.wall);
      this.selfTrick = true;
      this.startAction(name, this.model.duration(name), false);
      this.events.trick();
    } else this.startAction('wallbounce', 0.5, false);
    this.trickWait = 0;
    this.events.jump();
  }

  /** bio-electric leap used by the ability system */
  superJump() {
    this.jump(34);
    this.pos.y += 0.3;
  }

  launch(v: Vector3) {
    this.clipNow = '';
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
    this.vel.y -= (diving ? 48 : hang) * dt;
    if (wish.lengthSq()) {
      const flat = new Vector3(this.vel.x, 0, this.vel.z);
      const before = flat.length();
      flat.addScaledVector(wish, 18 * dt);
      const cap = Math.max(before, 15);
      if (flat.length() > cap) flat.setLength(cap);
      this.vel.x = flat.x;
      this.vel.z = flat.z;
    }
    // momentum along the ground plane survives much longer than the fall itself
    const air = this.vel.length() * dt;
    const along = 1 - (diving ? 0.001 : 0.0019) * air;
    this.vel.x *= along;
    this.vel.z *= along;
    this.vel.y *= 1 - (diving ? 0.0011 : 0.0042) * air;
    if (this.vel.y < -75) this.vel.y = -75;
    if (this.action?.drift.lengthSq()) this.vel.lerp(this.action.drift, damp(20, dt));
    else if (!grip && !diving && !locked && Math.hypot(this.vel.x, this.vel.z) > 11) steerClear(this.physics, this.pos, this.vel, dt, this.tetherWanted ? 1.2 : 0.8, !this.tetherWanted);
    this.face(this.vel.x * this.vel.x + this.vel.z * this.vel.z > 4 ? this.vel : wish, dt, 7);

    if (this.input.hit('jump') && !locked) {
      if (this.coyote > 0) { this.jump(12); return; }
      if (this.bounceWindow > 0) { this.wallKick(this.bounceNormal); return; }
      const wall = this.nearWall(2.6);
      if (wall) { this.wallKick(wall); return; }
      this.kickBuffer = 0.22;
      if (this.airTime > 0.15) { this.mode = 'glide'; this.autoWing = false; this.action = null; return; }
    }
    // tricks turn by themselves, and give way before the ground or a wall
    const a = this.action;
    if (a && this.selfTrick && isTrick(a.name) && a.t / a.dur < 0.8 && !this.room(0.22)) {
      this.action = null;
      this.trickWait = 0.5;
    } else if (!a && this.trickWait <= 0 && !locked) this.autoTrick();
    const fall = -this.vel.y;
    const hspeed = Math.hypot(this.vel.x, this.vel.z);
    const vy = this.vel.y;
    const before = this.vel.clone();
    const heading = new Vector3(this.vel.x, 0, this.vel.z).normalize();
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
      for (const n of res.normals) {
        if (n.y < -0.8 && grip && vy > 1) { this.mode = 'ceiling'; this.vel.set(0, 0, 0); return; }
        if (Math.abs(n.y) > 0.3) continue;
        const flat = new Vector3(n.x, 0, n.z).normalize();
        const approach = -before.dot(flat);
        const pushing = wish.dot(n) < -0.35 || heading.dot(n) < -0.5;
        // on the line, or coming in very fast: kick off and fly on (a graze just slides past)
        if (!(grip && pushing) && (this.tetherWanted || approach > 24)) {
          if (approach > 3.5) { this.bounce(flat, before); return; }
          continue;
        }
        // otherwise the hero takes hold of the wall by himself
        if (!diving && this.airTime > 0.12 && (approach > 0.8 || pushing) && this.confirmWall(n)) {
          const run = grip && vy > -20;
          this.enterWall(n, run ? 'wallrun' : 'wall');
          // a run keeps whatever speed was carried along the face; a cling slides to rest
          if (run) this.vel.set(before.x * 0.85, Math.max(12, hspeed * 0.55), before.z * 0.85);
          else {
            this.vel.copy(before).addScaledVector(flat, approach).multiplyScalar(0.3);
            this.vel.y = clamp(this.vel.y, -5, 6);
          }
          this.events.land(3);
          return;
        }
      }
    }
  }

  private touchDown(fall: number, hspeed: number) {
    const a = this.action;
    const botched = !!a && isTrick(a.name) && a.t / a.dur < 0.72;
    this.mode = 'ground';
    this.vel.y = 0;
    this.action = null;
    this.chain = 0;
    this.queued = false;
    this.autoWing = false;
    this.events.land(fall);
    if (botched) {
      this.vel.multiplyScalar(0.4);
      this.startAction('stumble', 0.7, true, new Vector3(this.vel.x, 0, this.vel.z).clampLength(0, 6));
    } else if (fall > 17 && hspeed > 6) this.startAction('roll', 0.6, true, new Vector3(this.vel.x, 0, this.vel.z).setLength(Math.min(hspeed, 21)));
    else if (fall > 26) { this.startAction('land_hard', 0.6, true); this.vel.set(0, 0, 0); }
    else if (fall > 16) { this.startAction('land', 0.4, true); this.vel.set(0, 0, 0); }
    else if (fall > 6) this.startAction('land', 0.3, false);
  }

  private updateSwing(dt: number) {
    const a = this.anchor!;
    const wish = this.wish();
    const forward = this.input.held('forward') || this.input.held('sprint');
    const diving = this.input.held('dive');
    const grip = this.input.held('sprint');
    if (diving) this.vel.y -= 14 * dt;
    this.swingAge += dt;
    if (this.input.hit('jump')) { this.release(false); this.vel.y += 6; this.trick(); return; }
    const mass = this.chest;

    // steering swings the whole arc round, without spending speed
    const flat = Math.hypot(this.vel.x, this.vel.z);
    if (wish.lengthSq() && flat > 3) {
      const d = angleDiff(Math.atan2(wish.x, wish.z), Math.atan2(this.vel.x, this.vel.z));
      if (Math.abs(d) > 2.7) { this.vel.x *= 1 - 1.3 * dt; this.vel.z *= 1 - 1.3 * dt; }
      else {
        const free = grip || !this.physics.raycast(mass, wish, clamp(flat * 0.5, 6, 18));
        if (free) swingTurn(mass, this.vel, a, clamp(d, -1.9 * dt, 1.9 * dt));
      }
    }
    // look down the coming arc and bend it early, unless a wall is being gone for
    if (!grip) {
      this.avoid(dt, a, mass, wish);
      const turned = steerClear(this.physics, this.pos, this.vel, dt, 1);
      if (turned) a.pivot.sub(mass).applyAxisAngle(UP, turned).add(mass);
    }
    if (!diving) this.floorGuard(dt, a);

    const pace = this.vel.length();
    const delta = swingStep(dt, mass, this.vel, a, forward);
    const from = this.pos.clone();
    const before = this.vel.clone();
    const res = this.physics.move(this.collider, this.pos, delta);
    let wall: Vector3 | null = null;
    for (const n of res.normals) {
      const into = this.vel.dot(n);
      if (into < 0) this.vel.addScaledVector(n, -into);
      if (Math.abs(n.y) < 0.4) wall = n;
    }
    if (wall) {
      // gripping turns the swing into a run along the wall
      if (grip && this.wallCooldown <= 0 && Math.hypot(this.vel.x, this.vel.z) > 8 && this.confirmWall(wall)) {
        this.enterWall(wall, 'wallrun');
        this.vel.y = Math.max(this.vel.y, 9);
        this.retry = 0.6;
        this.events.release(this.speed);
        return;
      }
      const flatN = new Vector3(wall.x, 0, wall.z).normalize();
      const approach = -before.dot(flatN);
      if (approach > 7 && this.wallCooldown <= 0 && this.swingAge > 0.15) {
        this.anchor = null;
        this.mode = 'air';
        this.airTime = 0.3;
        this.events.release(this.speed);
        this.bounce(flatN, before);
        return;
      }
      // a graze: keep most of the pace and push off instead of stopping dead
      if (this.vel.length() > 4 && this.vel.length() < pace * 0.9) this.vel.setLength(pace * 0.9);
      this.vel.addScaledVector(flatN, 3);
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
      // fast enough and hooked high: skim the surface and swing on up
      if (Math.hypot(this.vel.x, this.vel.z) > 9 && a.pivot.y - this.pos.y > 8 && !diving) {
        this.vel.y = 9;
        this.pos.y += 0.2;
        a.target = Math.max(5, Math.min(a.target, this.chest.distanceTo(a.pivot) - 6));
      } else {
        this.anchor = null;
        this.mode = 'ground';
        this.retry = 0.25;
        this.action = null;
        return;
      }
    }
    // let go at the best moment of the rise, and turn it into a trick
    const rope = a.pivot.clone().sub(this.chest);
    const len = rope.length() || 1;
    const past = rope.x * this.vel.x + rope.z * this.vel.z < 0;
    const lift = rope.y / len;
    const low = this.clearance() < 12;
    const spent = past && this.swingAge > 0.25 && ((this.vel.y > 1.5 && lift < (low ? 0.52 : 0.7)) || (this.vel.y <= 1.5 && lift < 0.9 && this.swingAge > 0.7));
    if (spent || rope.y < -3) { this.release(true, true); this.retry = 0.2; }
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
        // no way round: take in line and ride over it
        if (!this.dodge) { a.target = Math.max(5, Math.min(a.target, a.length - 7)); a.reel = 44; }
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
      a.target = Math.max(5, Math.min(a.target, a.length - (CLEARANCE - clear) * 2));
      a.reel = 44;
    }
    if (clear < 4.5 && this.vel.y < 2) {
      // bend the fall into forward flight
      const speed = this.vel.length();
      this.vel.y = Math.min(4, this.vel.y + (36 + (4.5 - clear) * 46) * dt);
      const flat = Math.hypot(this.vel.x, this.vel.z), want = Math.sqrt(Math.max(0, speed * speed - this.vel.y * this.vel.y));
      if (flat > 2 && want > flat) { const k = Math.min(want / flat, 1 + 2 * dt); this.vel.x *= k; this.vel.z *= k; }
      if (clear < 1.6) this.vel.y = Math.max(this.vel.y, 5);
    }
  }

  private updateZip(dt: number) {
    this.zipTime += dt;
    const goal = this.zipTarget;
    // a rooftop edge is taken from outside and above, so the body never drags up the wall
    const aim = goal.clone();
    if (this.zipKind === 'perch' && this.pos.y < goal.y + 0.3) aim.addScaledVector(this.zipNormal, 1.2).y += 1.4;
    const d = aim.sub(this.pos);
    const dist = goal.distanceTo(this.pos);
    const want = d.normalize().multiplyScalar(Math.min(58, 22 + this.zipTime * 130));
    this.vel.lerp(want, damp(16, dt));
    this.face(want, dt, 14);
    // point launch: jump just before arrival to keep flying
    if (this.input.hit('jump') && this.zipKind !== 'strike' && dist < 9) {
      const f = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      this.launch(f.multiplyScalar(30).setY(17));
      this.events.boost();
      this.trick();
      return;
    }
    const arrive = Math.max(1.6, this.vel.length() * dt * 1.3);
    const before = this.pos.distanceTo(goal);
    const res = this.integrate(dt);
    const after = this.pos.distanceTo(goal);
    const blocked = before - after < this.vel.length() * dt * 0.15;
    if (after > arrive && !(blocked && this.zipTime > 0.12) && this.zipTime < 3) return;
    const kind = this.zipKind;
    this.mode = 'air';
    this.airTime = 0.3;
    if (kind === 'strike') {
      this.vel.multiplyScalar(0.1);
      const cb = this.strikeDone;
      this.strikeDone = null;
      cb?.();
      return;
    }
    if (kind === 'perch' && after < 7) {
      this.pos.copy(goal).y += 0.05;
      this.vel.set(0, 0, 0);
      this.mode = 'ground';
      this.perched = true;
      this.events.land(4);
    } else if (kind === 'wall' && after < 5) {
      this.enterWall(this.zipNormal.clone(), 'wall');
      this.vel.set(0, 0, 0);
    } else if (res.grounded) {
      this.vel.multiplyScalar(0.25);
      this.mode = 'ground';
    } else this.vel.multiplyScalar(0.45);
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
    let heading = flat0 > 1 ? Math.atan2(this.vel.x, this.vel.z) : this.camYaw;
    const turn = (input.held('left') ? 1 : 0) - (input.held('right') ? 1 : 0);
    // the view steers the wing, except back out over the edge of the city
    const e = playEdge(this.pos.x, this.pos.z);
    const wanted = this.nearEdge && Math.sin(this.camYaw) * e.nx + Math.cos(this.camYaw) * e.nz < 0.2 ? Math.atan2(e.nx, e.nz) : this.camYaw + turn * 0.7;
    heading += angleDiff(wanted, heading) * damp(2.2, dt);

    // the camera points the nose; W and S push it further, the dive key folds the wings
    let aim = -(this.camPitch - 0.15);
    if (input.held('forward')) aim -= 0.4;
    if (input.held('back')) aim += 0.45;
    if (input.held('dive')) aim = -1.05;
    aim = clamp(aim, -1.2, 0.7);
    // opened by itself to save a fall: pull out briskly and hold a safe height
    const auto = this.autoWing && !input.held('dive');
    const clear = auto ? this.clearance(0.8) : 0;
    if (auto) aim = clamp((12 - clear) * 0.07, -0.08, 0.45);
    else if (v < 16) aim = Math.min(aim, -0.25 - (16 - v) * 0.04);   // stall
    gamma += (aim - gamma) * damp(auto && gamma < aim ? 6.5 : 2.6, dt);
    const drag = (input.held('dive') ? 0.0016 : 0.0023) * v * v;
    v = clamp(v + (-22 * Math.sin(gamma) - drag) * dt, auto ? 21 : 8, 64);

    const flat = v * Math.cos(gamma);
    this.vel.set(Math.sin(heading) * flat, v * Math.sin(gamma) - sink, Math.cos(heading) * flat);
    if (!input.held('sprint') && !input.held('dive')) steerClear(this.physics, this.pos, this.vel, dt, 0.9);
    this.face(this.vel, dt, 6);
    const res = this.integrate(dt);
    if (res.grounded) this.touchDown(Math.max(7, -this.vel.y), flat);
  }

  private enterWall(n: Vector3, mode: 'wall' | 'wallrun') {
    this.wallNormal.set(n.x, 0, n.z).normalize();
    this.mode = mode;
    this.action = null;
    this.anchor = null;
    this.chain = 0;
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
    const speed = sprint ? 14 : 6;
    const target = right.clone().multiplyScalar(ix * speed).addScaledVector(UP, iy * speed);
    // without steering, a run carries on the way it was going
    if (ix === 0 && this.mode === 'wallrun') target.addScaledVector(right, this.vel.dot(right) * 0.85);
    this.vel.lerp(target, damp(this.mode === 'wallrun' ? 3 : 10, dt));
    this.mode = this.vel.length() > 9 ? 'wallrun' : 'wall';

    if (this.input.hit('jump')) { this.wallKick(n); return; }
    if (this.input.held('dive')) { this.mode = 'air'; this.vel.copy(n).multiplyScalar(4); this.wallCooldown = 0.5; return; }

    const move = this.vel.clone().addScaledVector(n, -2).multiplyScalar(dt);
    const res = this.physics.move(this.collider, this.pos, move);
    // still touching? probe from the chest and the feet
    const into = n.clone().negate();
    const chest = this.physics.raycast(this.pos.clone().add(new Vector3(0, 1.3, 0)), into, 1.1);
    const feet = this.physics.raycast(this.pos.clone().add(new Vector3(0, 0.25, 0)), into, 1.1);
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
    const hit = chest ?? feet!;
    if (Math.abs(hit.normal.y) < 0.3) n.set(hit.normal.x, 0, hit.normal.z).normalize();
    if (res.grounded && this.vel.y < 0) { this.mode = 'ground'; this.vel.set(0, 0, 0); }
    if (res.normals.some((c) => c.y < -0.8)) this.vel.y = Math.min(0, this.vel.y);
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
    if (p.y < -2.6 || (Math.abs(p.x) < RIVER_HALF - 8 && p.y < -0.5 && Math.abs(p.z - BRIDGE_Z) > 7)) {
      this.events.splash(p.clone());
      this.teleport(this.safe.clone(), this.yaw);
      this.perched = false;
    }
  }

  private play(name: string, fade: number, speed = 1, once = false) {
    this.clipNow = name;
    this.model.play(name, { fade, speed, once });
  }

  /** hang style on the line, picked by speed, arc phase, turning and what is close by */
  private lineStyle(dt: number) {
    const vy = this.vel.y;
    const phase = vy > 7 ? 'rise' : vy > -8 ? 'low' : 'fall';
    const turn = Math.abs(this.turning) > 0.75 ? (this.turning > 0 ? 'l' : 'r') : '';
    const key = phase + turn;
    this.clipClock -= dt;
    if (key === this.phase && this.clipClock > 0 && this.clipNow) return;
    // never flicker: a style is held for a moment
    if (this.clipClock > 1.1 && this.clipNow.startsWith('line') && !turn) return;
    this.phase = key;
    this.clipClock = 1.6;
    let name: string;
    const low = this.clearance() < 9;
    if (turn) name = `line_carve_${turn}`;
    else if (this.nearWall(3.4)) name = 'line_wall';
    else if (phase === 'low') {
      name = low ? this.styles.pick(['line_skim', 'line_tuck', 'line_two_low'])
        : this.styles.pick(['swing_low', 'line_pike', 'line_two_low', 'line_stride_low', 'line_split', 'line_tuck']);
    } else if (phase === 'fall') {
      name = this.speed > 34 ? this.styles.pick(['line_lance', 'line_tuck_down', 'swing'])
        : this.styles.pick(['swing', 'line_tuck_down', 'line_two', 'line_stride', 'line_sit', 'line_lance']);
    } else {
      name = this.speed < 24 && !low ? this.styles.pick(['line_dangle', 'line_invert', 'line_star', 'swing_rise'])
        : this.styles.pick(['swing_rise', 'line_arch', 'line_two_rise', 'line_star', 'line_split']);
    }
    this.play(name, 0.28);
  }

  private groundClip(dt: number, hs: number) {
    const wishing = !this.action && this.wish().lengthSq() > 0;
    if (this.charging) { this.play('perch', 0.15); return; }
    const was = this.lastSpeed;
    if (wishing && was < 1 && hs >= 1) { this.startAction('run_start', 0.3, false); return; }
    if (!wishing && was > 9.5 && hs <= 9.5) { this.startAction('stop', 0.45, false); return; }
    if (wishing && hs > 6 && this.wish().dot(this.vel) < -0.5 * hs) { this.startAction('turn_back', 0.34, false); return; }
    if (hs < 0.8) {
      if (this.perched) { this.play('perch', 0.3); return; }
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
    const gait = hs < 3 ? 'walk' : hs < 10.5 ? 'run' : 'sprint';
    this.play(gait, 0.2, clamp(hs / gaitSpeed(GAITS[gait]), 0.5, 1.7));
  }

  private airClip(dt: number) {
    const vy = this.vel.y;
    if (this.input.held('dive') || vy < -40) {
      if (!this.clipNow.startsWith('dive')) this.play(this.styles.pick(['dive', 'dive_reach', 'dive_spin']), 0.25);
      return;
    }
    // rising from a jump: let the take-off play out
    if (this.clipNow.startsWith('jump') && vy > -5) return;
    if (vy < -9 && this.airTime > 0.5 && this.clearance() < 9) { this.play('brace', 0.25); return; }
    this.clipClock -= dt;
    const carried = vy > -9 && this.speed > 14;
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
    if (!this.action && !this.frozen) {
      switch (this.mode) {
        case 'ground': this.groundClip(dt, hs); break;
        case 'air': this.airClip(dt); break;
        case 'swing': this.lineStyle(dt); break;
        case 'zip': this.play('zip', 0.1); break;
        case 'glide': this.play('glide', 0.25); break;
        case 'wallrun': this.play('wallrun', 0.15, clamp(this.speed / gaitSpeed(GAITS.run), 0.8, 1.9)); break;
        case 'wall': case 'ceiling': this.play(this.vel.lengthSq() > 1 ? 'crawl' : 'cling', 0.25, this.vel.lengthSq() > 1 ? this.speed / 3.5 + 0.3 : 1); break;
      }
    } else if (this.action) this.clipNow = this.action.name;
    this.lastSpeed = this.mode === 'ground' ? hs : this.mode === 'air' ? 5 : 0;
    // speed lines drag behind the fastest flight and the hardest turns of the body
    const pace = this.speed;
    const smear = this.mode === 'ground' ? 0 : Math.max(clamp((pace - 30) / 28, 0, 1), this.action && isTrick(this.action.name) ? 0.45 : 0);
    m.uniforms.uSmear.value.copy(this.vel).multiplyScalar(pace > 1 ? smear / pace : 0);
    this.orient(dt);
    m.update(dt);

    // the line arm eases onto the rope and off it again
    const onLine = this.mode === 'swing' && !!this.anchor, zipping = this.mode === 'zip';
    if (onLine) this.armTarget.copy(this.anchor!.point);
    else if (zipping) this.armTarget.copy(this.zipPoint);
    this.armWeight += ((onLine || zipping ? 1 : 0) - this.armWeight) * damp(onLine || zipping ? 16 : 9, dt);
    this.twoHands += ((zipping || (onLine && this.clipNow.startsWith('line_two')) ? 1 : 0) - this.twoHands) * damp(8, dt);
    if (this.armWeight > 0.02) {
      const arm = zipping ? 'R' : this.swingArm;
      m.aimArm(arm, this.armTarget, this.armWeight);
      if (this.twoHands > 0.02) m.aimArm(arm === 'R' ? 'L' : 'R', this.armTarget, this.armWeight * this.twoHands * (zipping ? 0.85 : 0.95));
    }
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
      const up = this.anchor.pivot.clone().sub(this.chest).normalize().lerp(UP, 0.22).add(this.sway).normalize();
      const fwd = this.vel.lengthSq() > 4 ? this.vel.clone().normalize() : new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      if (Math.abs(fwd.dot(up)) < 0.98) q.copy(basis(up, fwd));
      // and the shoulders bank into a turn
      q.premultiply(new Quaternion().setFromAxisAngle(fwd, clamp(-this.turning * 0.16, -0.5, 0.5)));
      offset.copy(new Vector3(0, 1.1, 0)).addScaledVector(up, -1.1);
      rate = 12;
    } else if (this.mode === 'wall') {
      const climb = this.vel.lengthSq() > 1 ? this.vel.clone().normalize() : UP.clone();
      if (climb.y < -0.2) climb.negate();
      q.copy(basis(this.wallNormal, climb));
      offset.set(0, 0.9, 0).addScaledVector(this.wallNormal, -0.3);
    } else if (this.mode === 'wallrun') {
      const climb = this.vel.lengthSq() > 1 ? this.vel.clone().normalize() : UP.clone();
      q.copy(basis(this.wallNormal, climb));
      offset.set(0, 0.9, 0).addScaledVector(this.wallNormal, -0.3);
    } else if (this.mode === 'ceiling') {
      q.copy(basis(new Vector3(0, -1, 0), new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))));
      offset.set(0, 2 * CENTRE - 0.02, 0);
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
      rate = this.mode === 'ground' ? 18 : 10;
    }
    this.visualQ.slerp(q, damp(rate, dt));
    root.quaternion.copy(this.visualQ);
    this.offset.lerp(offset, damp(16, dt));
    root.position.copy(this.pos).add(this.offset);
  }
}
