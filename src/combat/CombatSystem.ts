// Player attacks, combos, counters and finishers, plus the enemy roster.
import { CanvasTexture, Mesh, MeshBasicMaterial, Scene, SphereGeometry, Sprite, SpriteMaterial, Vector3 } from 'three';
import { Enemy, type EnemyType, type EnemyWorld, type HitKind } from './Enemy';
import type { Input } from '../core/Input';
import type { Physics } from '../physics/Physics';
import type { PlayerController } from '../character/PlayerController';
import type { EffectsManager } from '../fx/EffectsManager';
import type { AudioManager } from '../audio/AudioManager';
import type { CameraController } from '../camera/CameraController';
import type { AbilitySystem } from '../abilities/AbilitySystem';

interface Pending { t: number; fn: () => void }
interface Shot { mesh: Mesh; vel: Vector3; life: number; damage: number }

const WORDS = ['БАМ!', 'ХРЯСЬ!', 'БУМ!', 'ШМЯК!', 'КРАК!'];

export class CombatSystem implements EnemyWorld {
  enemies: Enemy[] = [];
  hp = 100;
  combo = 0;
  private comboClock = 0;
  private chain = 0;
  private chainClock = 0;
  private pending: Pending[] = [];
  private shots: Shot[] = [];
  private attackers = new Set<Enemy>();
  private counter = 0;
  private dodgeCooldown = 0;
  private invulnerable = 0;
  private regenDelay = 0;
  /** time-scale requests consumed by the game loop */
  slowmo = 0;
  freeze = 0;
  flash = 0;
  hurtPulse = 0;
  abilities!: AbilitySystem;
  onDefeat: (e: Enemy) => void = () => {};
  onPlayerDown: () => void = () => {};
  private warn: CanvasTexture;

  constructor(
    readonly physics: Physics, private scene: Scene, private input: Input, private player: PlayerController,
    private fx: EffectsManager, private audio: AudioManager, private camera: CameraController,
  ) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffd23f'; g.strokeStyle = '#17112e'; g.lineWidth = 8;
    g.beginPath(); g.moveTo(64, 6); g.lineTo(122, 112); g.lineTo(6, 112); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#17112e'; g.font = '900 72px system-ui'; g.textAlign = 'center'; g.fillText('!', 64, 100);
    this.warn = new CanvasTexture(c);
  }

  spawn(type: EnemyType, at: Vector3, aggressive = false): Enemy {
    const e = new Enemy(type, at, this.scene, aggressive);
    const marker = new Sprite(new SpriteMaterial({ map: this.warn, depthTest: false }));
    marker.scale.setScalar(0.6);
    marker.visible = false;
    marker.renderOrder = 9;
    this.scene.add(marker);
    e.marker = marker;
    this.enemies.push(e);
    return e;
  }

  clear() {
    for (const e of this.enemies) this.remove(e);
    this.enemies = [];
    for (const s of this.shots) this.scene.remove(s.mesh);
    this.shots = [];
    this.attackers.clear();
    this.pending = [];
    this.combo = 0;
  }

  private remove(e: Enemy) {
    e.dispose(this.scene);
    if (e.marker) this.scene.remove(e.marker);
    this.attackers.delete(e);
  }

  get alive() { return this.enemies.filter((e) => e.alive); }
  /** an active fight is going on nearby */
  get engaged() { return this.alive.some((e) => e.state !== 'idle' && e.pos.distanceTo(this.player.pos) < 24); }
  get boss() { return this.alive.find((e) => e.type === 'echo' && e.state !== 'idle') ?? null; }

  // ---- EnemyWorld -----------------------------------------------------
  target() { return this.player.pos; }
  hidden() { return this.abilities.camoAmount > 0.7; }
  claimAttack(e: Enemy) {
    if (this.attackers.has(e)) return true;
    if (this.attackers.size >= 2) return false;
    this.attackers.add(e);
    return true;
  }
  releaseAttack(e: Enemy) { this.attackers.delete(e); }
  alert(e: Enemy) {
    if (e.state === 'idle') e.state = 'chase';
    for (const o of this.enemies) if (o !== e && o.state === 'idle' && o.pos.distanceTo(e.pos) < 18) o.state = 'chase';
  }
  strikePlayer(e: Enemy, damage: number) {
    this.damagePlayer(damage, e.pos);
  }
  shoot(from: Vector3, damage: number) {
    const mesh = new Mesh(new SphereGeometry(0.22, 8, 6), new MeshBasicMaterial({ color: '#ff4f87' }));
    mesh.position.copy(from);
    this.scene.add(mesh);
    const aim = this.player.chest.addScaledVector(this.player.vel, 0.25);
    this.shots.push({ mesh, vel: aim.sub(from).normalize().multiplyScalar(24), life: 3, damage });
    this.audio.play('shot');
  }
  slam(e: Enemy, radius: number, damage: number) {
    this.fx.ring(e.pos.clone().add(new Vector3(0, 0.2, 0)), '#c6ff3d', radius);
    this.fx.burst(e.centre, '#c6ff3d', 50, 14, 0.16, 4);
    this.audio.play('burst');
    this.camera.impulse(0.2);
    if (this.player.pos.distanceTo(e.pos) < radius) this.damagePlayer(damage, e.pos);
  }

  damagePlayer(damage: number, from: Vector3) {
    if (this.invulnerable > 0 || this.hp <= 0 || this.player.frozen) return;
    this.hp = Math.max(0, this.hp - damage);
    this.invulnerable = 0.55;
    this.regenDelay = 5;
    this.combo = 0;
    this.hurtPulse = 1;
    this.audio.play('hurt');
    this.camera.impulse(0.18);
    this.abilities.setCamo(false);
    const away = this.player.pos.clone().sub(from).setY(0).normalize();
    this.player.vel.addScaledVector(away, 6);
    if (this.hp <= 0) {
      this.player.startAction('knockdown', 2.2, true);
      this.onPlayerDown();
    } else this.player.startAction('hurt', 0.3, true, away.multiplyScalar(5));
  }

  revive() {
    this.hp = 100;
    this.invulnerable = 2;
    this.player.startAction('getup', 0.7, true);
  }

  // ---- player offence -------------------------------------------------
  /** best target: close and roughly where the player is steering or looking */
  pick(range: number): Enemy | null {
    const camF = new Vector3(Math.sin(this.player.camYaw), 0, Math.cos(this.player.camYaw));
    let best: Enemy | null = null, score = 1e9;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceTo(this.player.pos);
      if (d > range) continue;
      const s = d - e.pos.clone().sub(this.player.pos).normalize().dot(camF) * 2.5;
      if (s < score) { score = s; best = e; }
    }
    return best;
  }

  private approach(e: Enemy, reach: number, time: number) {
    const to = e.pos.clone().sub(this.player.pos);
    const flat = Math.hypot(to.x, to.z);
    this.player.yaw = Math.atan2(to.x, to.z);
    const speed = Math.max(0, flat - reach) / time;
    return new Vector3(to.x, 0, to.z).normalize().multiplyScalar(Math.min(speed, 34));
  }

  private later(t: number, fn: () => void) { this.pending.push({ t, fn }); }

  private land(e: Enemy, damage: number, kind: HitKind, range = 3) {
    if (!e.alive || e.pos.distanceTo(this.player.pos) > range + (e.type === 'drone' ? 1.5 : 0)) return false;
    if (this.counter > 0) { damage *= 2; if (kind === 'light') kind = 'heavy'; this.counter = 0; }
    const wasAlive = e.alive;
    const dealt = e.hit(damage, kind, this.player.pos, this);
    if (dealt <= 0) { this.fx.word('МИМО', e.centre, '#8ad8ff', 0.7); return false; }
    this.combo++;
    this.comboClock = 3;
    this.abilities.gain(4);
    this.audio.play(kind === 'light' ? 'punch' : 'hit');
    this.fx.burst(e.centre, kind === 'stun' ? '#ffd257' : '#fff1c9', kind === 'light' ? 10 : 24, 7, 0.14, 6, 0.35);
    if (this.combo % 3 === 0 || kind !== 'light') this.fx.word(WORDS[(Math.random() * WORDS.length) | 0], e.centre, kind === 'stun' ? '#ffd23f' : '#ff4f87', kind === 'light' ? 0.75 : 1);
    this.camera.impulse(kind === 'light' ? 0.06 : 0.16);
    this.freeze = Math.max(this.freeze, kind === 'light' ? 0.035 : 0.07);
    if (wasAlive && !e.alive) this.defeated(e);
    return true;
  }

  private defeated(e: Enemy) {
    this.audio.play('defeat');
    this.fx.burst(e.centre, '#f3ecd9', 40, 6, 0.2, 5, 1);
    this.abilities.gain(10);
    this.onDefeat(e);
  }

  attack() {
    const p = this.player;
    const target = this.pick(9);
    const airborne = p.mode === 'air' || p.mode === 'glide';
    if (airborne) {
      p.mode = 'air';
      const drift = target ? target.centre.sub(p.chest).multiplyScalar(5).clampLength(0, 26) : p.vel.clone();
      p.startAction('airkick', 0.42, false, drift);
      this.audio.play('whoosh');
      if (target) this.later(0.18, () => { if (this.land(target, 18, 'heavy', 3.4)) p.vel.set(0, 7, 0); });
      return;
    }
    if (p.mode !== 'ground') return;
    if (this.chainClock <= 0) this.chain = 0;
    const moves = [
      { clip: 'punch1', dur: 0.3, dmg: 11, kind: 'light' as HitKind, at: 0.12 },
      { clip: 'punch2', dur: 0.32, dmg: 12, kind: 'light' as HitKind, at: 0.13 },
      { clip: 'kick', dur: 0.42, dmg: 16, kind: 'light' as HitKind, at: 0.18 },
      { clip: 'uppercut', dur: 0.5, dmg: 20, kind: 'launch' as HitKind, at: 0.2 },
    ];
    const m = moves[this.chain % moves.length];
    this.chain++;
    this.chainClock = 1;
    const drift = target ? this.approach(target, 1.15, m.at) : new Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(2);
    p.startAction(m.clip, m.dur, true, drift);
    this.audio.play('whoosh');
    if (target) this.later(m.at, () => {
      const hit = this.land(target, m.dmg, m.kind);
      // follow a launched enemy into the air when attack stays held
      if (hit && m.kind === 'launch' && this.input.held('attack') && target.alive) p.launch(new Vector3(0, 12.5, 0));
    });
  }

  powerStrike() {
    const target = this.pick(14);
    const p = this.player;
    if (target) {
      const drift = this.approach(target, 1.3, 0.22);
      if (p.action) p.action.drift.copy(drift);
      if (p.mode === 'air') p.vel.copy(target.centre.sub(p.chest).multiplyScalar(4));
    }
    this.later(0.28, () => {
      const fist = p.model.worldPos('handR');
      this.fx.burst(fist, '#ffd257', 30, 9, 0.14, 3);
      this.fx.ring(fist, '#ffd257', 3);
      if (target) {
        this.fx.bolt(() => p.model.worldPos('handR'), () => target.centre, '#ffd257', 0.3, 0.3);
        this.land(target, 40, 'stun', 4);
        this.areaHit(target.pos, 3, 14, 'stun', target);
      }
    });
  }

  areaHit(at: Vector3, radius: number, damage: number, kind: HitKind, skip?: Enemy) {
    for (const e of this.enemies) {
      if (e === skip || !e.alive || e.pos.distanceTo(at) > radius) continue;
      const dealt = e.hit(damage, kind, at, this);
      if (dealt > 0) { this.combo++; this.comboClock = 3; this.fx.burst(e.centre, '#ffd257', 14, 7); }
      if (!e.alive) this.defeated(e);
    }
  }

  dodge() {
    if (this.dodgeCooldown > 0) return;
    this.dodgeCooldown = 0.55;
    const p = this.player;
    const f = new Vector3(Math.sin(p.camYaw), 0, Math.cos(p.camYaw)), r = new Vector3(-f.z, 0, f.x);
    const dir = new Vector3();
    if (this.input.held('forward')) dir.add(f);
    if (this.input.held('back')) dir.sub(f);
    if (this.input.held('right')) dir.add(r);
    if (this.input.held('left')) dir.sub(r);
    const threat = this.enemies.find((e) => e.alive && e.threatening && e.pos.distanceTo(p.pos) < 6);
    if (!dir.lengthSq()) dir.copy(threat ? p.pos.clone().sub(threat.pos).setY(0) : f.negate());
    dir.normalize();
    this.invulnerable = Math.max(this.invulnerable, 0.45);
    p.startAction('dodge', 0.45, true, dir.multiplyScalar(14));
    this.audio.play('whoosh');
    const incoming = this.shots.some((s) => s.mesh.position.distanceTo(p.chest) < 7);
    if (threat || incoming) {
      this.slowmo = 0.7;
      this.counter = 1.6;
      this.fx.word('КОНТРА!', p.chest, '#7dffe0', 0.9);
    }
  }

  /** enemy currently open to a finishing move */
  finishTarget(): Enemy | null {
    return this.enemies.find((e) => e.finishable && e.pos.distanceTo(this.player.pos) < 6) ?? null;
  }

  finisher(): boolean {
    const e = this.finishTarget();
    const p = this.player;
    if (!e || p.mode !== 'ground' || p.action) return false;
    const drift = this.approach(e, 1.2, 0.45);
    p.startAction('finisher', 1.25, true, drift);
    this.later(0.5, () => { p.action?.drift.set(0, 0, 0); });
    this.invulnerable = 2;
    this.slowmo = 1.1;
    const side = new Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    const mid = p.pos.clone().lerp(e.pos, 0.6).add(new Vector3(0, 1.1, 0));
    this.camera.play([{ from: mid.clone().addScaledVector(side, 4.2).add(new Vector3(0, 0.3, 0)), to: mid.clone().addScaledVector(side, 3).add(new Vector3(0, 0.8, 0)), look: () => mid, dur: 0.95, fov: 50 }]);
    this.later(0.68, () => {
      if (!e.alive) return;
      e.hit(999, 'finisher', p.pos, this);
      this.defeated(e);
      this.freeze = 0.35;
      this.flash = 0.5;
      this.audio.play('hit');
      this.fx.word('ФИНАЛ!', e.centre, '#ffd23f', 1.4);
      this.fx.burst(e.centre, '#ffd257', 60, 12, 0.2);
    });
    return true;
  }

  /** zip-kick towards an enemy under the crosshair */
  tetherStrike(): boolean {
    const p = this.player;
    const o = p.aimOrigin, d = p.aimDir;
    let best: Enemy | null = null, bt = 60;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const rel = e.centre.sub(o);
      const t = rel.dot(d);
      if (t > 3 && t < bt && rel.addScaledVector(d, -t).length() < 1.6 + t * 0.025) { bt = t; best = e; }
    }
    if (!best || best.pos.distanceTo(p.pos) < 4) return false;
    const target = best;
    const goal = target.pos.clone().addScaledVector(p.pos.clone().sub(target.pos).setY(0).normalize(), 1.2);
    goal.y += 0.2;
    this.invulnerable = 1;
    p.strike(goal, () => {
      p.startAction('airkick', 0.35, false);
      this.land(target, 26, 'heavy', 4);
      p.vel.set(0, 6, 0);
    });
    return true;
  }

  update(dt: number) {
    this.comboClock -= dt;
    if (this.comboClock <= 0) this.combo = 0;
    this.chainClock -= dt;
    this.counter -= dt;
    this.dodgeCooldown -= dt;
    this.invulnerable -= dt;
    this.regenDelay -= dt;
    this.hurtPulse = Math.max(0, this.hurtPulse - dt * 2);
    if (this.regenDelay <= 0 && this.hp > 0) this.hp = Math.min(100, this.hp + 5 * dt);

    if (!this.player.frozen) {
      if (this.input.hit('attack') && !(this.player.action?.lock && this.player.action.t < this.player.action.dur * 0.6)) this.attack();
      if (this.input.hit('dodge')) this.dodge();
    }
    this.pending = this.pending.filter((p) => {
      p.t -= dt;
      if (p.t > 0) return true;
      p.fn();
      return false;
    });
    for (const e of this.enemies) {
      e.update(dt, this);
      if (e.marker) {
        e.marker.visible = e.alive && (e.threatening || e.finishable);
        e.marker.position.copy(e.centre).y += e.type === 'drone' ? 1.2 : 1.35;
        (e.marker.material as SpriteMaterial).color.set(e.threatening ? '#ffffff' : '#ff4f87');
      }
    }
    for (const e of this.enemies) if (e.removed) this.remove(e);
    this.enemies = this.enemies.filter((e) => !e.removed);
    this.shots = this.shots.filter((s) => {
      s.life -= dt;
      const step = s.vel.clone().multiplyScalar(dt);
      const hitWall = this.physics.raycast(s.mesh.position, s.vel.clone().normalize(), step.length());
      s.mesh.position.add(step);
      const hitPlayer = s.mesh.position.distanceTo(this.player.chest) < 0.8;
      if (hitPlayer) this.damagePlayer(s.damage, s.mesh.position.clone().sub(s.vel));
      if (hitPlayer || hitWall || s.life <= 0) {
        this.fx.burst(s.mesh.position, '#ff4f87', 8, 4);
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        return false;
      }
      return true;
    });
  }
}
