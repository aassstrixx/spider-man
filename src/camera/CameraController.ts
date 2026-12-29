import { PerspectiveCamera, Vector3 } from 'three';
import type { Input } from '../core/Input';
import type { Settings } from '../core/Settings';
import type { Physics } from '../physics/Physics';
import type { PlayerController } from '../character/PlayerController';
import { angleDiff, clamp, damp, smoothstep } from '../core/math';

const UP = new Vector3(0, 1, 0);

interface Shot { from: Vector3; to: Vector3; look: () => Vector3; t: number; dur: number; fov: number }

/** Third-person orbit camera with speed-aware framing, collision and cinematic shots. */
export class CameraController {
  readonly camera = new PerspectiveCamera(65, 1, 0.15, 4600);
  yaw = 0;
  pitch = 0.12;
  private dist = 6;
  private lift = 0;
  private roll = 0;
  private heading = 0;
  private focus = new Vector3();
  private idle = 0;
  private shake = 0;
  private dip = 0;
  private punch = 0;
  private fall = 0;
  private reach = 6;
  private time = 0;
  private side = 0.8;
  /** how far the framing has gone over from the close one on foot to the wide one in flight */
  private fly = 0;
  private height = 0;
  // the way a flight is filmed, on top of where the player looks: where the line
  // leans, the float at the top of an arc, and a swing round him as he lets go
  private lean = 0;
  private apex = 0;
  private orbitT = 9;
  private orbitSide = 1;
  private orbit = 0;
  private wasSwinging = false;
  private shots: Shot[] = [];
  private onShotsDone: (() => void) | null = null;
  combat = false;

  constructor(private input: Input, private settings: Settings, private physics: Physics) {}

  get forward() { return this.camera.getWorldDirection(new Vector3()); }
  // where the player is aiming: the sweep on release is for the picture only,
  // so the web goes where it would have without it
  get aim() { return this.forward.applyAxisAngle(UP, -this.orbit); }
  get aimFrom() { return this.camera.position.clone().sub(this.focus).applyAxisAngle(UP, -this.orbit).add(this.focus); }
  get cinematic() { return this.shots.length > 0; }

  snap(player: PlayerController) {
    this.yaw = player.yaw;
    this.fall = this.punch = this.fly = 0;
    this.lean = this.apex = this.orbit = 0;
    this.orbitT = 9;
    this.wasSwinging = false;
    this.focus.copy(player.pos).y += 1.5;
  }

  impulse(shake: number, dip = 0) {
    this.shake = Math.max(this.shake, shake);
    this.dip = Math.max(this.dip, dip);
  }

  /** a brief widening of the view, as if thrown forward */
  kick(degrees: number) { this.punch = Math.max(this.punch, degrees); }

  play(shots: Omit<Shot, 't'>[], done?: () => void) {
    this.shots = shots.map((s) => ({ ...s, t: 0 }));
    this.onShotsDone = done ?? null;
  }
  skip() {
    if (!this.shots.length) return;
    this.shots = [];
    const d = this.onShotsDone;
    this.onShotsDone = null;
    d?.();
  }

  private look(player: PlayerController) {
    const [mx, my] = this.input.consumeMouse();
    const k = 0.0023 * this.settings.data.sensitivity;
    if (mx || my) this.idle = 0;
    this.yaw -= mx * k;
    this.pitch = clamp(this.pitch + my * k * (this.settings.data.invertY ? -1 : 1), -1.25, 1.35);
    player.camYaw = this.yaw;
  }

  update(dt: number, player: PlayerController) {
    this.idle += dt;
    this.time += dt;
    this.punch *= Math.exp(-4 * dt);
    this.shake *= Math.exp(-6 * dt);
    this.dip *= Math.exp(-7 * dt);
    const cam = this.camera;
    if (this.shots.length) {
      this.input.consumeMouse();
      this.orbit = 0;
      this.orbitT = 9;
      const s = this.shots[0];
      s.t += dt;
      const u = clamp(s.t / s.dur, 0, 1), e = u * u * (3 - 2 * u);
      cam.position.lerpVectors(s.from, s.to, e);
      cam.lookAt(s.look());
      cam.fov += (s.fov - cam.fov) * damp(5, dt);
      cam.updateProjectionMatrix();
      if (s.t >= s.dur) {
        this.shots.shift();
        if (!this.shots.length) {
          this.focus.copy(player.pos).y += 1.5;
          const d = this.onShotsDone;
          this.onShotsDone = null;
          d?.();
        }
      }
      return;
    }

    this.look(player);
    const speed = player.speed;
    const mode = player.mode;
    // drift behind the direction of travel when the mouse rests
    if (this.idle > (mode === 'swing' ? 0.35 : 1.1) && speed > 14 && mode !== 'wall' && mode !== 'wallrun' && mode !== 'glide' && !this.combat) {
      const v = player.vel;
      if (Math.hypot(v.x, v.z) > 8) this.yaw += angleDiff(Math.atan2(v.x, v.z), this.yaw) * damp(mode === 'swing' ? 2 : 1.3, dt);
      // on the arcs the eye follows late: down the street through the bottom,
      // and still tipped up at the sky as he hangs at the top
      const arc = mode === 'swing' || mode === 'air';
      this.pitch += (clamp(-v.y * (arc ? 0.015 : 0.011), arc ? -0.34 : -0.3, 0.75) + (arc ? 0.14 : 0.08) - this.pitch) * damp(arc ? 1.5 : 0.8, dt);
    }
    if (this.idle > 0.9 && (mode === 'wall' || mode === 'wallrun')) {
      const n = player.wallNormal;
      this.yaw += angleDiff(Math.atan2(-n.x, -n.z), this.yaw) * damp(1.6, dt);
    }

    // a long fall: the view opens up and tips forward to look past the hero at the street
    const falling = (mode === 'air' || mode === 'glide') && !this.combat ? smoothstep(20, 48, -player.vel.y) : 0;
    this.fall += (falling - this.fall) * damp(falling > this.fall ? 2.5 : 5, dt);
    if (this.idle > 0.35 && this.fall > 0.05) this.pitch += (0.76 - this.pitch) * this.fall * damp(1.8, dt);

    const head = player.pos.clone().add(new Vector3(0, mode === 'ceiling' ? 0.6 : 1.55, 0));
    if (this.focus.distanceTo(head) > 12) this.focus.copy(head);
    // along the ground the view follows closely; up and down the arcs of a swing, more softly
    // close on foot; in flight it stands back far enough for the arc to read, and no farther
    const flying = this.combat ? 0 : mode === 'swing' ? 1 : mode === 'glide' ? 0.75 : mode === 'zip' ? 0.6
      : mode === 'air' ? smoothstep(9, 24, speed) : mode === 'wallrun' && speed > 14 ? 0.6 : 0;
    this.fly += (flying - this.fly) * damp(flying > this.fly ? 1.8 : mode === 'ground' ? 4 : 2.2, dt);
    const fly = this.fly;

    // the eye behind the camera: it stops the moment the mouse takes over
    const free = this.combat ? 0 : smoothstep(0.2, 1.1, this.idle) * fly;
    // which side the line is on, -1 (left) to 1 (right)
    let toSide = 0;
    if (mode === 'swing' && player.anchor) {
      const ax = player.anchor.point.x - player.pos.x, az = player.anchor.point.z - player.pos.z;
      toSide = clamp((-Math.cos(this.yaw) * ax + Math.sin(this.yaw) * az) / Math.max(6, Math.hypot(ax, az)), -1, 1);
    }
    this.lean += (toSide * free - this.lean) * damp(2.2, dt);
    // the weightless moment at the top: hold back and rise a little
    const floating = mode === 'air' ? smoothstep(12, 2, Math.abs(player.vel.y)) * smoothstep(10, 22, speed) : 0;
    this.apex += (floating * free - this.apex) * damp(2.5, dt);
    // letting go at speed, the camera sweeps round to see the move from the side,
    // one way and then the other
    const swinging = mode === 'swing';
    if (this.wasSwinging && !swinging && mode === 'air' && speed > 20 && this.orbitT > 2) {
      this.orbitT = 0;
      this.orbitSide = -this.orbitSide;
    }
    this.wasSwinging = swinging;
    this.orbitT += dt;
    const sweep = this.orbitT < 1.5 && mode === 'air' ? Math.sin(Math.PI * this.orbitT / 1.5) ** 2 : 0;
    this.orbit += (sweep * this.orbitSide * 0.32 * free - this.orbit) * damp(5, dt);

    const k = damp(14 - fly * 6, dt), kv = damp(mode === 'swing' || mode === 'air' ? 11 - fly * 4 : 14, dt);
    this.focus.x += (head.x - this.focus.x) * k;
    this.focus.z += (head.z - this.focus.z) * k;
    this.focus.y += (head.y - this.focus.y) * kv;
    // (it lags him by half a metre or so at speed, and catches up as he slows)
    this.focus.x += player.vel.x * dt * (0.6 + fly * 0.32);
    this.focus.z += player.vel.z * dt * (0.6 + fly * 0.32);
    // (in a long fall it keeps up with him, or he would shrink away down the frame)
    this.focus.y += player.vel.y * dt * (0.45 + fly * 0.2 + this.fall * 0.25);

    // close over the shoulder on foot; just behind and above in flight
    let want = 2.7 + clamp((speed - 9) * 0.015, 0, 0.4);
    if (mode === 'swing') want -= 0.1;
    if (mode === 'ground') want = Math.min(want, 2.85);
    if (mode === 'glide') want += 0.5;
    if (mode === 'wall' || mode === 'wallrun' || mode === 'ceiling') want = 3.1;
    want += (3.75 + clamp((speed - 22) * 0.012, 0, 0.35) - want) * fly;
    want -= this.fall * 0.5;
    // the frame breathes with the arc: in close under load, out wide at the top
    want += this.apex * 0.4 - (swinging ? 0.3 * player.load * free : 0);
    if (this.combat) want = 4.6;
    this.dist += (want - this.dist) * damp(3, dt);
    // which shoulder: standing, the right one; in a turn he drifts to the far side of the frame
    const spin = speed > 12 && mode !== 'ground' ? angleDiff(Math.atan2(player.vel.x, player.vel.z), this.heading) / Math.max(dt, 1e-3) : 0;
    const side = this.combat ? 0.35 : mode === 'ground' ? 0.8 : clamp(0.55 - 0.3 * fly - spin * (0.5 + 0.1 * fly) + this.lean * 0.6, -0.9 - 0.1 * fly, 0.9 + 0.1 * fly);
    this.side += (side - this.side) * damp(mode === 'ground' ? 6 : 2.2, dt);
    // at the foot of an arc, bearing hard, the view sinks and opens
    const up = (mode === 'ground' ? 0.22 : 0.3) + 0.3 * fly - (mode === 'swing' ? 0.4 * player.load : 0);
    this.height += (up - this.height) * damp(4, dt);

    const yaw = this.yaw + this.orbit;
    const direction = (pitch: number) => new Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    let lift = 0;
    const probeFrom = player.pos.clone().add(new Vector3(0, 1.8, 0));
    while (lift < 1.0 && this.physics.raycast(probeFrom, direction(this.pitch + lift).negate(), 3)) lift += 0.25;
    this.lift += (lift - this.lift) * damp(6, dt);
    const dir = direction(Math.min(1.35, this.pitch + this.lift));
    const right = new Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
    // the shoulder offset never pushes the lens into a wall beside him
    let off = this.side;
    const reachSide = this.physics.raycast(this.focus, right.clone().multiplyScalar(Math.sign(off) || 1), Math.abs(off) + 0.35);
    if (reachSide) off = Math.sign(off) * Math.max(0, reachSide.distance - 0.35);
    const pivot = this.focus.clone().addScaledVector(right, off);
    // (in flight the lens sits lower, or so near he would hang out of the bottom of the frame)
    pivot.y += this.height + this.apex * 0.3 - this.dip - this.fall * 0.3 - 0.45 * fly * (1 - this.fall);

    // keep the lens out of buildings
    const back = dir.clone().negate();
    // a blow or a hard landing brings the view in for a moment
    let dist = this.dist - Math.min(0.8, this.dip * 1.4 + this.shake * 0.6);
    const hit = this.physics.raycast(pivot, back, dist + 0.4);
    if (hit) dist = Math.max(0.6, hit.distance - 0.35);
    for (const off of [right, right.clone().negate()]) {
      const side = this.physics.raycast(pivot.clone().addScaledVector(off, 0.3), back, dist + 0.2);
      if (side) dist = Math.max(0.6, Math.min(dist, side.distance - 0.25));
    }
    // pull in at once when something is in the way, drift back out gently
    this.reach = dist < this.reach ? dist : this.reach + (dist - this.reach) * damp(4.5, dt);
    cam.position.copy(pivot).addScaledVector(back, this.reach);
    // squeezed against something: rise over the shoulders instead of passing through him
    if (this.reach < 1.7) cam.position.y += (1.7 - this.reach) * 0.75;
    if (cam.position.y < -1.5) cam.position.y = -1.5;
    if (this.shake > 0.001) cam.position.add(new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(this.shake));
    // the air buffets the lens near top speed
    const rough = smoothstep(46, 70, speed) * 0.045;
    if (rough > 0) {
      const t = this.time;
      cam.position.x += Math.sin(t * 41) * Math.sin(t * 13.7) * rough;
      cam.position.y += Math.sin(t * 33) * Math.sin(t * 17.3) * rough;
      cam.position.z += Math.sin(t * 37) * Math.sin(t * 11.1) * rough;
    }
    cam.lookAt(cam.position.clone().add(dir));
    const heading = Math.atan2(player.vel.x, player.vel.z);
    const turning = speed > 16 && mode !== 'ground' ? angleDiff(heading, this.heading) / Math.max(dt, 1e-3) : 0;
    this.heading = heading;
    this.roll += (clamp(turning * (0.09 + 0.05 * fly) - this.lean * 0.13, -0.14 - 0.14 * fly, 0.14 + 0.14 * fly) - this.roll) * damp(3, dt);
    cam.rotateZ(this.roll);
    const fov = 62 + clamp((speed - 12) * 0.2, 0, 9) + fly * clamp((speed - 20) * 0.15, 0, 4) + this.fall * 4 + player.load * (3 + fly) - this.apex * 3 + this.punch;
    cam.fov += (fov - cam.fov) * damp(6, dt);
    // (as far out as the room behind him allows: depth is told apart the better for it far off, so
    // that things lying close together there do not flicker)
    cam.near = clamp(dist * 0.1, 0.15, 0.35);
    cam.updateProjectionMatrix();
  }
}
