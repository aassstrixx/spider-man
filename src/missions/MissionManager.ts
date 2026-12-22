import {
  AdditiveBlending, BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshToonMaterial,
  OctahedronGeometry, Scene, SphereGeometry, TorusGeometry, Vector3,
} from 'three';
import type { MissionDef, Step, Line } from './types';
import type { CombatSystem } from '../combat/CombatSystem';
import type { PlayerController } from '../character/PlayerController';
import type { CameraController } from '../camera/CameraController';
import type { Physics } from '../physics/Physics';
import type { Input } from '../core/Input';
import type { EffectsManager } from '../fx/EffectsManager';
import type { AudioManager } from '../audio/AudioManager';
import { toonGradient } from '../fx/toon';

export interface Marker { pos: Vector3; kind: 'goal' | 'side' | 'enemy'; label: string }

export interface MissionUI {
  objective(title: string, text: string, detail?: string): void;
  subtitle(line: Line | null): void;
  banner(title: string, sub: string): void;
  notify(text: string): void;
}

export class MissionManager {
  active: MissionDef | null = null;
  stepIndex = 0;
  completed = new Set<string>();
  markers: Marker[] = [];
  prompt = '';
  private objects: Group = new Group();
  private t = 0;
  private sub = 0;
  private wave = 0;
  private collected = new Set<number>();
  private quarry: Group | null = null;
  private lost = 0;
  private carrying = false;
  private civilian: Group | null = null;
  private lineTimer = 0;
  private checkpoint = new Vector3();

  constructor(
    private defs: MissionDef[], scene: Scene, private physics: Physics, private player: PlayerController,
    private camera: CameraController, private combat: CombatSystem, private input: Input,
    private fx: EffectsManager, private audio: AudioManager, private ui: MissionUI,
  ) {
    scene.add(this.objects);
  }

  get step(): Step | null { return this.active?.steps[this.stepIndex] ?? null; }
  get inCinematic() { return this.step?.type === 'cine'; }
  get isCarrying() { return this.carrying; }
  /** where to put the player after a defeat */
  get respawn() { return this.checkpoint; }

  start(id: string) {
    const def = this.defs.find((d) => d.id === id);
    if (!def) return;
    this.abort();
    this.active = def;
    this.stepIndex = 0;
    this.checkpoint.copy(this.player.pos);
    this.ui.banner(def.title, def.kind === 'story' ? 'Сюжетное задание' : 'Дополнительное задание');
    this.enter();
  }

  abort() {
    this.clearObjects();
    this.combat.clear();
    this.active = null;
    this.carrying = false;
    this.player.frozen = false;
    this.ui.objective('', '');
    this.ui.subtitle(null);
  }

  restartStep() {
    if (!this.active) return;
    this.clearObjects();
    this.combat.clear();
    this.carrying = false;
    this.enter();
  }

  private clearObjects() {
    this.objects.clear();
    this.quarry = null;
    this.civilian = null;
  }

  private ring(at: Vector3, radius: number): Group {
    const g = new Group();
    const torus = new Mesh(new TorusGeometry(radius * 0.55, 0.3, 8, 40), new MeshBasicMaterial({ color: '#ffd257' }));
    const beam = new Mesh(new CylinderGeometry(0.5, 0.5, 60, 8, 1, true), new MeshBasicMaterial({ color: '#ffa62b', transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
    beam.position.y = 30;
    g.add(torus, beam);
    g.position.copy(at);
    this.objects.add(g);
    return g;
  }

  private person(at: Vector3): Group {
    const g = new Group();
    const mat = (c: string) => new MeshToonMaterial({ color: c, gradientMap: toonGradient() });
    const body = new Mesh(new CylinderGeometry(0.22, 0.28, 0.75, 8), mat('#ff8c42'));
    body.position.y = 0.95;
    const head = new Mesh(new SphereGeometry(0.19, 10, 8), mat('#c98f6e'));
    head.position.y = 1.55;
    g.add(body, head);
    for (const x of [-0.13, 0.13]) {
      const leg = new Mesh(new BoxGeometry(0.16, 0.62, 0.18), mat('#2d2a48'));
      leg.position.set(x, 0.31, 0);
      g.add(leg);
    }
    g.position.copy(at);
    this.objects.add(g);
    return g;
  }

  private ground(p: Vector3): Vector3 {
    const h = this.physics.raycast(p.clone().add(new Vector3(0, 4, 0)), new Vector3(0, -1, 0), 400);
    return h ? h.point : p.clone();
  }

  private spawnWave(step: Extract<Step, { type: 'fight' }>) {
    const types = step.waves[this.wave];
    types.forEach((type, i) => {
      const a = (i / types.length) * Math.PI * 2 + this.wave * 1.3;
      let at = this.ground(step.at.clone().add(new Vector3(Math.cos(a) * 5.5, 0, Math.sin(a) * 5.5)));
      if (Math.abs(at.y - step.at.y) > 3) at = this.ground(step.at.clone().add(new Vector3(Math.cos(a) * 2, 0, Math.sin(a) * 2)));
      if (type === 'drone') at.y += 6;
      const enemy = this.combat.spawn(type, at);
      enemy.yaw = a + Math.PI;
      this.fx.ring(at.clone().add(new Vector3(0, 0.2, 0)), '#ff4f87', 3);
    });
  }

  private enter() {
    const step = this.step;
    if (!step) return;
    this.clearObjects();
    this.t = 0;
    this.sub = 0;
    this.wave = 0;
    this.lost = 0;
    this.collected.clear();
    this.player.frozen = step.type === 'cine';
    this.player.model.setMasked(!(step.type === 'cine' && step.unmasked));
    this.ui.subtitle(null);
    if ('say' in step && step.say) { this.ui.subtitle(step.say); this.lineTimer = 5; }

    switch (step.type) {
      case 'cine': {
        this.player.vel.set(0, 0, 0);
        this.player.mode = 'ground';
        this.player.action = null;
        this.player.model.play('idle', { fade: 0 });
        this.camera.play(step.shots.map((s) => ({ from: s.from, to: s.to, look: () => s.look, dur: s.dur, fov: s.fov ?? 55 })));
        this.ui.objective('', '');
        break;
      }
      case 'goto': case 'race':
        this.checkpoint.copy(this.player.pos);
        this.ring(step.points[0], step.type === 'race' ? 8 : step.radius);
        break;
      case 'chase': {
        const g = new Group();
        const body = new Mesh(new OctahedronGeometry(0.9, 0), new MeshBasicMaterial({ color: '#ff4f87' }));
        const shard = new Mesh(new OctahedronGeometry(0.5, 0), new MeshBasicMaterial({ color: '#7dffe0' }));
        shard.position.y = -1.1;
        const halo = new Mesh(new TorusGeometry(1.6, 0.1, 6, 28), new MeshBasicMaterial({ color: '#ffd257' }));
        g.add(body, shard, halo);
        g.position.copy(step.path[0]);
        this.objects.add(g);
        this.quarry = g;
        break;
      }
      case 'fight':
        this.checkpoint.copy(step.at).x -= 2;
        this.ring(step.at.clone().add(new Vector3(0, 0.1, 0)), 3).visible = false;
        break;
      case 'rescue': {
        const at = this.ground(step.at);
        this.civilian = this.person(at);
        this.ring(step.safe.clone(), 6).visible = false;
        break;
      }
      case 'collect':
        step.points.forEach((p) => {
          const gem = new Mesh(new OctahedronGeometry(0.8, 0), new MeshBasicMaterial({ color: '#a98bff' }));
          gem.position.copy(p);
          this.objects.add(gem);
        });
        break;
    }
    this.refreshObjective();
  }

  private refreshObjective() {
    const step = this.step;
    if (!step || !this.active || step.type === 'cine') return;
    let detail = '';
    if (step.type === 'goto') detail = `Метка ${this.sub + 1} из ${step.points.length}`;
    if (step.type === 'race') detail = `Метка ${this.sub + 1} из ${step.points.length} · ${Math.max(0, step.time - this.t).toFixed(1)} с`;
    if (step.type === 'fight') detail = `Волна ${this.wave + 1} из ${step.waves.length}`;
    if (step.type === 'collect') detail = `${this.collected.size} из ${step.points.length}`;
    if (step.type === 'chase' && this.quarry) detail = `До дрона ${Math.round(this.quarry.position.distanceTo(this.player.pos))} м`;
    if (step.type === 'rescue' && this.carrying) detail = 'Отнеси к зелёной метке';
    this.ui.objective(this.active.title, step.text, detail);
  }

  private next() {
    this.stepIndex++;
    if (this.active && this.stepIndex >= this.active.steps.length) {
      const def = this.active;
      this.completed.add(def.id);
      this.audio.play('win');
      this.ui.banner('Задание выполнено', def.title);
      this.abort();
      this.player.model.setMasked(true);
      return;
    }
    if (this.step?.type !== 'cine') this.audio.play('ring');
    this.enter();
  }

  private fail(reason: string) {
    this.audio.play('fail');
    this.ui.notify(reason);
    this.restartStep();
  }

  /** skip the current cutscene */
  skip() {
    if (this.inCinematic) this.camera.skip();
  }

  update(dt: number) {
    this.prompt = '';
    this.markers = [];
    if (this.lineTimer > 0) {
      this.lineTimer -= dt;
      if (this.lineTimer <= 0) this.ui.subtitle(null);
    }
    const p = this.player.pos;
    if (!this.active) {
      for (const d of this.defs) {
        const at = d.kind === 'story' ? p : d.start;
        if (d.kind !== 'side' || !at) continue;
        this.markers.push({ pos: at.clone().add(new Vector3(0, 2.5, 0)), kind: 'side', label: d.title + (this.completed.has(d.id) ? ' ✓' : '') });
        if (p.distanceTo(at) < 6) {
          this.prompt = `E — начать «${d.title}»`;
          if (this.input.hit('interact')) this.start(d.id);
        }
      }
      return;
    }

    this.t += dt;
    const step = this.step!;
    for (const o of this.objects.children) if (step.type !== 'rescue' && step.type !== 'fight') o.rotation.y += dt * 1.4;

    switch (step.type) {
      case 'cine': {
        const total = step.shots.reduce((s, x) => s + x.dur, 0);
        const i = Math.min(step.lines.length - 1, Math.floor((this.t / total) * step.lines.length));
        this.ui.subtitle(step.lines[i]);
        if ((this.input.hit('jump') || this.input.hit('interact')) && this.t > 0.6) this.camera.skip();
        if (!this.camera.cinematic) {
          this.ui.subtitle(null);
          this.player.frozen = false;
          this.player.model.setMasked(true);
          this.next();
        }
        break;
      }
      case 'goto': case 'race': {
        const goal = step.points[this.sub];
        this.markers.push({ pos: goal, kind: 'goal', label: 'Метка' });
        if (step.type === 'race' && this.t > step.time) { this.fail('Время вышло — попробуй ещё раз'); this.player.teleport(this.checkpoint.clone(), this.player.yaw); return; }
        const radius = step.type === 'race' ? 8 : step.radius;
        if (this.player.chest.distanceTo(goal) < radius) {
          this.sub++;
          this.audio.play('ring');
          this.fx.burst(goal, '#ffd257', 40, 14, 0.3, 4);
          this.clearObjects();
          if (this.sub >= step.points.length) return this.next();
          this.ring(step.points[this.sub], radius);
        }
        break;
      }
      case 'chase': {
        const q = this.quarry!;
        const goal = step.path[this.sub + 1];
        const gap = q.position.distanceTo(p);
        // the drone waits for a while, then speeds up or slows down with the gap
        const pace = this.t < 1.5 ? 0 : step.speed * (gap < 14 ? 1.25 : gap > 55 ? 0.6 : 1);
        const to = goal.clone().sub(q.position);
        if (to.length() < pace * dt + 0.5) {
          this.sub++;
          if (this.sub >= step.path.length - 1) {
            this.fx.burst(q.position, '#7dffe0', 60, 12, 0.25);
            if (gap < 45) return this.next();
            return this.fail('Дрон ушёл — догоняй быстрее');
          }
        } else q.position.addScaledVector(to.normalize(), pace * dt);
        if (Math.random() < 0.5) this.fx.burst(q.position, '#ff4f87', 1, 1, 0.3, 0, 0.8);
        this.lost = gap > 110 ? this.lost + dt : 0;
        if (this.lost > 6) return this.fail('Ты отстал от дрона');
        this.markers.push({ pos: q.position.clone(), kind: 'enemy', label: 'Дрон' });
        break;
      }
      case 'fight': {
        const dist = p.distanceTo(step.at);
        if (!this.combat.enemies.length) {
          if (this.sub === 0) {
            this.markers.push({ pos: step.at.clone().add(new Vector3(0, 2, 0)), kind: 'goal', label: 'Бой' });
            if (dist < 45) { this.sub = 1; this.spawnWave(step); }
          } else {
            this.wave++;
            if (this.wave >= step.waves.length) return this.next();
            this.spawnWave(step);
          }
        }
        for (const e of this.combat.alive) this.markers.push({ pos: e.centre, kind: 'enemy', label: e.name });
        break;
      }
      case 'rescue': {
        const civ = this.civilian!;
        if (!this.carrying) {
          this.markers.push({ pos: civ.position.clone().add(new Vector3(0, 2, 0)), kind: 'goal', label: 'Житель' });
          civ.rotation.y = Math.sin(this.t * 5) * 0.4;
          if (p.distanceTo(civ.position) < 3) {
            this.prompt = 'E — подхватить';
            if (this.input.hit('interact')) { this.carrying = true; this.audio.play('ui'); }
          }
        } else {
          civ.position.copy(p).add(new Vector3(-Math.sin(this.player.yaw) * 0.35, 0.55, -Math.cos(this.player.yaw) * 0.35));
          civ.rotation.set(-0.5, this.player.yaw, 0, 'YXZ');
          this.markers.push({ pos: step.safe.clone().add(new Vector3(0, 2, 0)), kind: 'goal', label: 'Безопасно' });
          if (p.distanceTo(step.safe) < 7 && this.player.mode === 'ground') {
            this.carrying = false;
            this.ui.notify('Житель в безопасности');
            return this.next();
          }
        }
        break;
      }
      case 'collect': {
        step.points.forEach((pt, i) => {
          if (this.collected.has(i)) return;
          this.markers.push({ pos: pt, kind: 'side', label: '' });
          if (this.player.chest.distanceTo(pt) < 3.5) {
            this.collected.add(i);
            this.audio.play('ring');
            this.fx.burst(pt, '#a98bff', 30, 8, 0.2);
            const gem = this.objects.children.find((o) => o.position.equals(pt));
            if (gem) this.objects.remove(gem);
          }
        });
        if (this.collected.size === step.points.length) return this.next();
        break;
      }
    }
    this.refreshObjective();
  }
}
