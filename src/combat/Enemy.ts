// Enemy agents: perception, chasing, telegraphed attacks, dodging and hit reactions.
import { Group, Mesh, MeshBasicMaterial, OctahedronGeometry, Sprite, TorusGeometry, Vector3, type Scene, MeshToonMaterial, SphereGeometry, ConeGeometry } from 'three';
import { Character } from '../character/CharacterModel';
import type { Physics } from '../physics/Physics';
import { angleDiff, damp, UP } from '../core/math';
import { toonGradient } from '../fx/toon';

export type EnemyType = 'grunt' | 'brute' | 'drone' | 'echo';
export type EnemyState = 'idle' | 'chase' | 'windup' | 'strike' | 'recover' | 'hurt' | 'launched' | 'down' | 'getup' | 'dodge' | 'dead';
export type HitKind = 'light' | 'heavy' | 'launch' | 'stun' | 'finisher';

export const STATS: Record<EnemyType, { hp: number; speed: number; reach: number; damage: number; windup: number; scale: number; name: string }> = {
  grunt: { hp: 70, speed: 6.5, reach: 1.9, damage: 8, windup: 0.6, scale: 1, name: 'Корректор' },
  brute: { hp: 180, speed: 4.2, reach: 2.5, damage: 18, windup: 0.9, scale: 1.28, name: 'Переплётчик' },
  drone: { hp: 36, speed: 8, reach: 26, damage: 7, windup: 0.8, scale: 1, name: 'Дрон-маркер' },
  echo: { hp: 440, speed: 9, reach: 2.2, damage: 12, windup: 0.5, scale: 1.03, name: 'Эхо' },
};

export interface EnemyWorld {
  physics: Physics;
  target(): Vector3;
  hidden(): boolean;
  /** only a couple of enemies may attack at once */
  claimAttack(e: Enemy): boolean;
  releaseAttack(e: Enemy): void;
  strikePlayer(e: Enemy, damage: number): void;
  shoot(from: Vector3, damage: number): void;
  alert(e: Enemy): void;
  slam(e: Enemy, radius: number, damage: number): void;
}

function makeDrone(): Group {
  const g = new Group();
  const mat = (c: string) => new MeshToonMaterial({ color: c, gradientMap: toonGradient() });
  const body = new Mesh(new OctahedronGeometry(0.55, 1), mat('#2b3150'));
  body.scale.set(1.2, 0.75, 1.2);
  const eye = new Mesh(new SphereGeometry(0.17, 12, 8), new MeshBasicMaterial({ color: '#ff4f87' }));
  eye.position.z = 0.55;
  const ring = new Mesh(new TorusGeometry(0.85, 0.05, 6, 24), mat('#e9e2cf'));
  ring.rotation.x = Math.PI / 2;
  ring.name = 'ring';
  const nib = new Mesh(new ConeGeometry(0.14, 0.5, 8), mat('#e9e2cf'));
  nib.position.y = -0.6;
  nib.rotation.x = Math.PI;
  g.add(body, eye, ring, nib);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

export class Enemy {
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  yaw = 0;
  hp: number;
  readonly max: number;
  state: EnemyState = 'idle';
  private t = 0;
  private cooldown = 1;
  private combo = 0;
  stunned = 0;
  readonly model: Character | null = null;
  readonly obj: Group;
  private home = new Vector3();
  private seen: Vector3 | null = null;
  private flash = 0;
  private struck = false;
  private hover = Math.random() * 6;
  marker: Sprite | null = null;
  removed = false;
  private specialClock = 6;

  constructor(readonly type: EnemyType, at: Vector3, scene: Scene, aggressive: boolean) {
    const s = STATS[type];
    this.hp = this.max = s.hp;
    this.pos.copy(at);
    this.home.copy(at);
    if (type === 'drone') this.obj = makeDrone();
    else {
      this.model = new Character(type);
      this.model.uniforms.uRim.value.set(type === 'echo' ? '#c6ff3d' : '#ff6fa3');
      this.obj = this.model.root;
      this.obj.scale.setScalar(s.scale);
    }
    this.obj.position.copy(at);
    scene.add(this.obj);
    if (aggressive) { this.state = 'chase'; this.seen = at.clone(); }
  }

  get name() { return STATS[this.type].name; }
  get alive() { return this.state !== 'dead'; }
  get centre() { return this.pos.clone().add(new Vector3(0, this.type === 'drone' ? 0 : 1.1 * STATS[this.type].scale, 0)); }
  /** wind-up in progress: the player can counter it */
  get threatening() { return this.state === 'windup' || (this.state === 'strike' && !this.struck); }
  get finishable() { return this.alive && (this.hp <= this.max * (this.type === 'echo' ? 0.12 : 0.3) || (this.stunned > 0 && this.hp <= this.max * 0.5 && this.type !== 'echo')); }

  private play(name: string, once = false, dur?: number) {
    const m = this.model;
    if (!m) return;
    m.play(name, { once, restart: once, fade: 0.1, speed: dur ? m.duration(name) / dur : 1 });
  }

  private setState(s: EnemyState) {
    this.state = s;
    this.t = 0;
  }

  /** returns damage actually dealt */
  hit(damage: number, kind: HitKind, from: Vector3, world: EnemyWorld): number {
    if (!this.alive) return 0;
    const away = this.pos.clone().sub(from).setY(0).normalize();
    // the rival reads light attacks and slips away
    if (this.type === 'echo' && kind === 'light' && this.stunned <= 0 && this.state !== 'recover' && Math.random() < 0.35) {
      this.vel.copy(new Vector3().crossVectors(away, UP).multiplyScalar(Math.random() < 0.5 ? 11 : -11)).setY(4);
      this.setState('dodge');
      this.play('dodge', true, 0.45);
      world.releaseAttack(this);
      return 0;
    }
    let d = damage;
    const armoured = this.type === 'brute' && this.stunned <= 0 && kind !== 'stun' && kind !== 'finisher';
    if (armoured) d *= 0.35;
    this.hp -= d;
    this.flash = 0.12;
    this.seen = from.clone();
    world.alert(this);
    if (kind === 'stun') this.stunned = this.type === 'echo' ? 1.2 : 3;
    if (this.hp <= 0 || kind === 'finisher') {
      this.hp = 0;
      this.setState('dead');
      world.releaseAttack(this);
      this.vel.copy(away.multiplyScalar(7)).setY(6);
      this.play('knockdown', true, 0.6);
      return d;
    }
    // heavy frames shrug off light hits while attacking
    if (armoured && kind !== 'launch') return d;
    world.releaseAttack(this);
    if (kind === 'launch' && this.type !== 'brute') {
      this.vel.set(away.x * 2, this.type === 'echo' ? 8 : 12, away.z * 2);
      this.setState('launched');
      this.play('fall');
    } else if (kind === 'heavy' && this.type !== 'brute' && this.type !== 'echo') {
      this.vel.copy(away.multiplyScalar(11)).setY(5);
      this.setState('launched');
      this.play('knockdown', true, 0.55);
    } else {
      this.vel.addScaledVector(away, kind === 'light' ? 2.5 : 6);
      if (this.state === 'launched') this.vel.y = 4;
      else { this.setState('hurt'); this.play('hurt', true, 0.35); }
    }
    return d;
  }

  private ground(): number {
    const h = this.requestRay(this.pos.clone().add(new Vector3(0, 1.2, 0)), new Vector3(0, -1, 0), 300);
    return h ? h.point.y : -20;
  }
  private requestRay!: Physics['raycast'];

  private face(to: Vector3, dt: number, rate = 9) {
    this.yaw += angleDiff(Math.atan2(to.x - this.pos.x, to.z - this.pos.z), this.yaw) * damp(rate, dt);
  }

  update(dt: number, world: EnemyWorld) {
    this.requestRay = world.physics.raycast.bind(world.physics);
    this.t += dt;
    this.cooldown -= dt;
    this.stunned = Math.max(0, this.stunned - dt);
    this.flash = Math.max(0, this.flash - dt);
    if (this.model) this.model.uniforms.uFlash.value = this.flash > 0 ? 0.8 : 0;
    if (this.type === 'drone') this.updateDrone(dt, world);
    else this.updateWalker(dt, world);
    this.obj.position.copy(this.pos);
    this.obj.rotation.y = this.yaw;
    this.model?.update(dt);
  }

  private perceive(world: EnemyWorld): Vector3 | null {
    if (world.hidden()) return null;
    const p = world.target();
    const d = p.distanceTo(this.pos);
    if (this.state === 'idle') {
      const fwd = new Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const inView = p.clone().sub(this.pos).normalize().dot(fwd) > 0.2;
      if (!(d < 9 || (d < 40 && inView))) return null;
      world.alert(this);
    }
    this.seen = p.clone();
    return p;
  }

  private updateWalker(dt: number, world: EnemyWorld) {
    const s = STATS[this.type];
    const floor = this.ground();
    const airborne = this.pos.y > floor + 0.08 || this.vel.y > 0.1;

    if (this.state === 'dead') {
      this.fly(dt, floor, world);
      if (this.t > 2.6) this.pos.y -= (this.t - 2.6) * 0.9;
      if (this.t > 3.6) this.removed = true;
      return;
    }
    const seen = this.perceive(world);

    switch (this.state) {
      case 'launched':
        this.fly(dt, floor, world);
        if (!airborne && this.t > 0.25) { this.setState('down'); this.play('knockdown', true, 0.3); }
        return;
      case 'down':
        this.slide(dt, floor, world);
        if (this.t > 1.1) { this.setState('getup'); this.play('getup', true, 0.6); }
        return;
      case 'getup':
        if (this.t > 0.6) this.setState('chase');
        return;
      case 'hurt':
        this.slide(dt, floor, world);
        if (this.t > (this.stunned > 0 ? 1.4 : 0.42)) this.setState('chase');
        return;
      case 'dodge':
        this.fly(dt, floor, world);
        if (this.t > 0.45) { this.setState('chase'); this.cooldown = Math.min(this.cooldown, 0.25); }
        return;
      default:
    }
    if (airborne) { this.fly(dt, floor, world); return; }
    this.pos.y = floor;

    if (this.stunned > 0) { this.play('hurt'); this.slide(dt, floor, world); return; }

    switch (this.state) {
      case 'idle': {
        this.play('idle');
        this.yaw += Math.sin(this.t * 0.4 + this.hover) * dt * 0.3;
        break;
      }
      case 'chase': {
        if (!seen) {
          // lost the trail: go to where the player was last seen
          if (!this.seen || this.pos.distanceTo(this.seen) < 2) { this.play('guard'); this.yaw += dt * 0.9; return; }
          this.walk(this.seen, s.speed * 0.45, dt, world, 'walk');
          return;
        }
        const flat = Math.hypot(seen.x - this.pos.x, seen.z - this.pos.z), rise = seen.y - this.pos.y;
        this.face(seen, dt);
        if (this.type === 'echo') {
          this.specialClock -= dt;
          // the rival leaps after you and across rooftops
          if ((flat > 10 || Math.abs(rise) > 3) && this.cooldown <= 0.4) {
            const T = 0.8;
            this.vel.set((seen.x - this.pos.x) / T, rise / T + 0.5 * 27 * T, (seen.z - this.pos.z) / T);
            this.pos.y += 0.3;
            this.setState('dodge');
            this.t = -0.4;
            this.play('jump', true, 0.5);
            this.cooldown = 1.4;
            return;
          }
          if (this.specialClock <= 0 && flat < 8) {
            this.specialClock = 7;
            this.setState('windup');
            this.combo = 9; // area slam
            this.play('burst', true, 1.3);
            return;
          }
        }
        if (flat < s.reach && Math.abs(rise) < 2) {
          if (this.cooldown <= 0 && world.claimAttack(this)) {
            this.setState('windup');
            this.play('guard');
          } else this.play('guard');
        } else this.walk(seen, s.speed, dt, world, 'run');
        break;
      }
      case 'windup': {
        const wind = this.combo === 9 ? 0.75 : s.windup;
        if (seen) this.face(seen, dt, 5);
        if (this.t > wind * 0.6 && this.combo !== 9) {
          const names = this.type === 'brute' ? ['uppercut', 'punch2'] : ['punch1', 'punch2', 'kick'];
          if (this.model && !names.includes(this.model.currentName)) this.play(names[this.combo % names.length], true, wind * 0.4 + 0.3);
        }
        if (this.t >= wind) { this.setState('strike'); this.struck = false; }
        break;
      }
      case 'strike': {
        if (!this.struck) {
          this.struck = true;
          if (this.combo === 9) world.slam(this, 8, 22);
          else {
            const p = world.target();
            if (p.distanceTo(this.pos) < s.reach + 0.7) world.strikePlayer(this, s.damage);
          }
        }
        if (this.t > 0.18) {
          this.combo = this.combo === 9 ? 0 : this.combo + 1;
          this.setState('recover');
        }
        break;
      }
      case 'recover': {
        if (this.t > (this.type === 'echo' ? 0.3 : 0.55)) {
          world.releaseAttack(this);
          this.cooldown = this.type === 'echo' ? (this.combo % 3 ? 0.1 : 1.3) : 1.2 + Math.random() * 1.4;
          this.setState('chase');
        }
        break;
      }
      default:
    }
    this.slide(dt, floor, world);
  }

  private walk(to: Vector3, speed: number, dt: number, world: EnemyWorld, clip: string) {
    const dir = new Vector3(to.x - this.pos.x, 0, to.z - this.pos.z).normalize();
    this.face(to, dt);
    const next = this.pos.clone().addScaledVector(dir, speed * dt);
    const edge = world.physics.raycast(next.clone().addScaledVector(dir, 0.5).add(new Vector3(0, 0.8, 0)), new Vector3(0, -1, 0), 2.4);
    const wall = world.physics.raycast(this.pos.clone().add(new Vector3(0, 0.8, 0)), dir, 0.8);
    if (!edge || wall) { this.play('guard'); return; } // never walk off a roof
    this.pos.copy(next);
    this.pos.y = edge.point.y;
    this.play(clip);
  }

  /** ground friction for knockback */
  private slide(dt: number, floor: number, world: EnemyWorld) {
    this.vel.x *= Math.exp(-9 * dt);
    this.vel.z *= Math.exp(-9 * dt);
    this.vel.y = 0;
    this.moveBlocked(dt, world);
  }

  private fly(dt: number, floor: number, world: EnemyWorld) {
    this.vel.y -= 27 * dt;
    this.moveBlocked(dt, world);
    if (this.pos.y <= floor && this.vel.y <= 0) {
      this.pos.y = floor;
      this.vel.set(this.vel.x * 0.6, 0, this.vel.z * 0.6);
    }
    if (this.pos.y < -2) { this.hp = 0; this.removed = true; this.state = 'dead'; world.releaseAttack(this); }
  }

  private moveBlocked(dt: number, world: EnemyWorld) {
    const h = new Vector3(this.vel.x, 0, this.vel.z);
    const len = h.length();
    if (len > 0.05) {
      const hit = world.physics.raycast(this.pos.clone().add(new Vector3(0, 1, 0)), h.clone().normalize(), len * dt + 0.45);
      if (hit) { this.vel.x = 0; this.vel.z = 0; }
    }
    this.pos.addScaledVector(this.vel, dt);
  }

  private updateDrone(dt: number, world: EnemyWorld) {
    this.hover += dt;
    const ring = this.obj.getObjectByName('ring');
    if (ring) ring.rotation.z += dt * 4;
    this.obj.scale.setScalar(this.flash > 0 ? 1.25 : 1);
    if (this.state === 'dead') {
      this.vel.y -= 20 * dt;
      this.pos.addScaledVector(this.vel, dt);
      this.obj.rotation.x += dt * 6;
      if (this.t > 1.6) this.removed = true;
      return;
    }
    const seen = this.perceive(world);
    if (this.state === 'hurt' || this.state === 'launched') {
      this.vel.multiplyScalar(Math.exp(-3 * dt));
      this.pos.addScaledVector(this.vel, dt);
      if (this.t > 0.7) this.setState('chase');
      return;
    }
    if (this.stunned > 0) { this.pos.y += Math.sin(this.hover * 20) * dt; return; }
    const goal = seen
      ? seen.clone().add(new Vector3(Math.cos(this.hover * 0.5) * 11, 5 + Math.sin(this.hover) * 1.2, Math.sin(this.hover * 0.5) * 11))
      : this.home.clone().add(new Vector3(Math.cos(this.hover * 0.4) * 4, 3 + Math.sin(this.hover), Math.sin(this.hover * 0.4) * 4));
    const to = goal.sub(this.pos);
    if (to.length() > 1) this.pos.addScaledVector(to.normalize(), STATS.drone.speed * dt);
    if (seen) {
      this.face(seen, dt);
      if (this.state === 'windup') {
        if (this.t > STATS.drone.windup) {
          world.shoot(this.pos.clone(), STATS.drone.damage);
          world.releaseAttack(this);
          this.cooldown = 2.2 + Math.random() * 1.5;
          this.setState('chase');
        }
      } else if (this.cooldown <= 0 && seen.distanceTo(this.pos) < STATS.drone.reach && world.claimAttack(this)) this.setState('windup');
      else if (this.state !== 'chase') this.setState('chase');
    }
  }

  dispose(scene: Scene) {
    if (this.model) this.model.dispose(scene);
    else scene.remove(this.obj);
  }
}
