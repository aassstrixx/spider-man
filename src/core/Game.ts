// Wires the systems together and runs the fixed-step loop.
import { PCFShadowMap, Scene, Vector3, WebGLRenderer } from 'three';
import { Settings, type Quality } from './Settings';
import { Input } from './Input';
import { Physics } from '../physics/Physics';
import { WorldManager } from '../world/WorldManager';
import { Environment } from '../world/Environment';
import { Life } from '../world/Life';
import { districtAt, DISTRICT_NAMES, RIVER_HALF } from '../world/layout';
import { Character, loadCharacters } from '../character/CharacterModel';
import { PlayerController } from '../character/PlayerController';
import { CameraController } from '../camera/CameraController';
import { CombatSystem } from '../combat/CombatSystem';
import { AbilitySystem } from '../abilities/AbilitySystem';
import { MissionManager } from '../missions/MissionManager';
import { buildMissions } from '../missions/definitions';
import { EffectsManager } from '../fx/EffectsManager';
import { PostPipeline } from '../fx/PostPipeline';
import { AudioManager } from '../audio/AudioManager';
import { UI } from '../ui/UI';
import { clamp, damp } from './math';

const STEP = 1 / 60;

export class Game {
  readonly settings = new Settings();
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly input: Input;
  readonly ui: UI;
  readonly audio = new AudioManager();
  readonly physics = new Physics();
  world!: WorldManager;
  env!: Environment;
  life!: Life;
  fx!: EffectsManager;
  post!: PostPipeline;
  player!: PlayerController;
  camera!: CameraController;
  combat!: CombatSystem;
  abilities!: AbilitySystem;
  missions!: MissionManager;
  state: 'loading' | 'title' | 'playing' | 'paused' = 'loading';
  private last = 0;
  private acc = 0;
  private attract = 0;
  private downTimer = 0;
  private hadLock = false;
  /** automated tests drive the simulation themselves */
  manual = false;
  fps = 60;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.input = new Input(this.settings, canvas);
    this.ui = new UI(this.settings, this.input, {
      play: () => this.begin(false),
      story: () => this.begin(true),
      resume: () => this.resume(),
      restart: () => this.restart(),
      click: () => this.audio.play('ui'),
    });
  }

  async init() {
    await loadCharacters((p) => this.ui.progress(p * 0.7));
    await this.physics.init();
    this.ui.progress(0.8);
    this.world = new WorldManager(this.scene, this.physics);
    this.env = new Environment(this.scene);
    this.life = new Life(this.scene);
    this.fx = new EffectsManager(this.scene);
    this.post = new PostPipeline(this.renderer);
    this.camera = new CameraController(this.input, this.settings, this.physics);

    const hero = new Character('hero');
    this.scene.add(hero.root);
    this.player = new PlayerController(hero, this.physics, this.input, {
      tether: (p) => { this.audio.play('tether'); this.fx.burst(p, '#ffd257', 12, 6, 0.3, 2, 0.35); },
      release: () => this.audio.play('release'),
      jump: () => this.audio.play('jump'),
      land: (impact) => this.landed(impact),
      zip: () => this.audio.play('zip'),
      trick: () => this.audio.play('whoosh'),
      splash: (at) => { this.audio.play('splash'); this.fx.burst(at.setY(-2.5), '#bfe6ff', 60, 12, 0.4); this.ui.notify('Вода! Возврат на твёрдую поверхность'); },
      boost: () => { this.audio.play('zip'); this.fx.ring(this.player.pos.clone(), '#ffd257', 4); },
    });
    this.combat = new CombatSystem(this.physics, this.scene, this.input, this.player, this.fx, this.audio, this.camera);
    this.abilities = new AbilitySystem(this.input, this.player, this.combat, this.fx, this.audio, this.camera, (t) => this.ui.notify(t));
    this.combat.abilities = this.abilities;
    this.combat.onPlayerDown = () => { this.downTimer = 2.4; };
    this.missions = new MissionManager(buildMissions(this.world), this.scene, this.physics, this.player, this.camera, this.combat, this.input, this.fx, this.audio, this.ui);

    for (const [bone, color] of [['handL', '#8d6bff'], ['handR', '#ffa62b'], ['footL', '#ffa62b'], ['footR', '#8d6bff']] as const) {
      this.fx.addTrail(() => hero.worldPos(bone), color, 0.09);
    }

    const s = this.world.city.start;
    this.player.teleport(new Vector3(s.x, s.y, s.z), s.yaw);
    this.camera.snap(this.player);
    this.world.prewarm(this.player.pos);
    this.applySettings();
    this.settings.onChange(() => this.applySettings());
    addEventListener('resize', () => this.resize());
    this.resize();
    document.addEventListener('pointerlockchange', () => {
      // Esc releases the pointer lock before the page sees the key
      if (this.input.locked) this.hadLock = true;
      else if (this.hadLock && this.state === 'playing') this.pause();
    });
    this.canvas.addEventListener('click', () => { if (this.state === 'playing' && !this.input.locked) this.input.lock(); });
    addEventListener('keydown', (e) => {
      if (e.code !== this.settings.data.bindings.pause || e.repeat || this.input.capture) return;
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing' && !this.manual) this.pause(); });

    this.state = 'title';
    this.ui.progress(1);
    this.ui.ready();
    requestAnimationFrame((t) => this.frame(t));
  }

  private applySettings() {
    const s = this.settings.data;
    this.audio.setVolumes(s.sfx, s.music);
    this.applyQuality(s.quality);
  }

  private quality: Quality | null = null;
  private applyQuality(q: Quality) {
    if (q === this.quality) return;
    this.quality = q;
    this.env.setQuality(q);
    this.post.setQuality(q);
    this.life.setDensity(q === 'low' ? 0.35 : q === 'medium' ? 0.7 : 1);
    this.world.detailRadius = q === 'low' ? 150 : q === 'medium' ? 240 : 340;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.resize();
  }

  private resize() {
    const q = this.settings.data.quality;
    const ratio = Math.min(devicePixelRatio, q === 'high' ? 2 : q === 'medium' ? 1.25 : 1) * (q === 'low' ? 0.75 : 1);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.camera.aspect = innerWidth / innerHeight;
    this.camera.camera.updateProjectionMatrix();
    this.post.setSize(Math.round(innerWidth * ratio), Math.round(innerHeight * ratio));
  }

  begin(story: boolean) {
    this.audio.start();
    this.audio.suspend(false);
    this.audio.setVolumes(this.settings.data.sfx, this.settings.data.music);
    this.ui.pause(false);
    this.ui.showGame();
    this.state = 'playing';
    this.input.lock();
    const s = this.world.city.start;
    this.missions.abort();
    this.abilities.reset();
    this.combat.hp = 100;
    this.downTimer = 0;
    this.player.model.setMasked(true);
    this.player.teleport(new Vector3(s.x, s.y, s.z), s.yaw);
    this.camera.skip();
    this.camera.snap(this.player);
    this.camera.pitch = 0.2;
    this.player.camYaw = this.camera.yaw;
    if (story) this.missions.start('misprint');
    else {
      this.ui.banner('Свободный город', 'Фиолетовые метки — дополнительные задания');
    }
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.unlock();
    this.input.enabled = false;
    this.ui.pause(true);
    this.audio.suspend(true);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.input.capture = null;
    this.input.enabled = true;
    this.input.endStep();
    this.ui.pause(false);
    this.audio.suspend(false);
    this.hadLock = false;
    this.input.lock();
  }

  private restart() {
    this.resume();
    this.combat.hp = 100;
    this.abilities.reset();
    this.player.teleport(this.missions.active ? this.missions.respawn.clone() : new Vector3().copy(this.world.city.start as unknown as Vector3), this.player.yaw);
    this.camera.snap(this.player);
    this.missions.restartStep();
  }

  private landed(impact: number) {
    const p = this.player.pos;
    if (impact > 30) {
      this.audio.play('heavyland');
      this.fx.ring(p.clone().add(new Vector3(0, 0.15, 0)), '#fff1c9', 7);
      this.fx.burst(p, '#c9b8a8', 40, 8, 0.3);
      this.camera.impulse(0.25, 0.5);
    } else if (impact > 5) {
      this.audio.play('land');
      this.fx.burst(p, '#c9b8a8', 10, 3, 0.18);
      this.camera.impulse(0.02, Math.min(0.35, impact * 0.012));
    }
  }

  /** one fixed simulation step */
  step(dt: number) {
    const input = this.input, p = this.player;
    // hit-stop and slow motion scale the world, not the menus
    let scale = 1;
    if (this.combat.freeze > 0) { this.combat.freeze -= dt; scale = 0.04; }
    else if (this.combat.slowmo > 0) { this.combat.slowmo -= dt; scale = 0.32; }
    const h = dt * scale;

    const cam = this.camera.camera;
    p.aimDir.copy(this.camera.forward);
    p.aimOrigin.copy(cam.position);
    p.camYaw = this.camera.yaw;
    if (input.hit('zip') && !p.frozen && !p.action?.lock && this.combat.tetherStrike()) input.simulate(this.settings.data.bindings.zip, false);
    else if (input.hit('interact') && this.combat.finishTarget()) this.combat.finisher();

    p.update(h);
    this.abilities.update(h);
    this.combat.update(h);
    this.missions.update(h);
    this.camera.combat = this.combat.engaged;
    this.camera.update(dt, p);

    if (this.downTimer > 0) {
      this.downTimer -= dt;
      this.ui.fade(this.downTimer < 0.6);
      if (this.downTimer <= 0) {
        this.ui.fade(false);
        this.combat.revive();
        this.abilities.reset();
        if (this.missions.active) {
          p.teleport(this.missions.respawn.clone(), p.yaw);
          this.missions.restartStep();
        }
        this.camera.snap(p);
      }
    }

    this.life.panic = this.combat.engaged ? p.pos : null;
    this.world.update(h, p.pos);
    this.env.update(p.pos, cam.position);
    this.life.update(h, p.pos);
    this.fx.tether(p.mode === 'swing' && p.anchor ? p.model.worldPos(`hand${p.tetherHand}`) : p.mode === 'zip' ? p.model.worldPos('handR') : null,
      p.mode === 'swing' && p.anchor ? p.anchor.point : p.mode === 'zip' ? p.zipTarget : null);
    if (p.mode === 'glide') {
      this.fx.glider((['L', 'R'] as const).map((s) => ({ wrist: p.model.worldPos(`hand${s}`), shoulder: p.model.worldPos(`upperArm${s}`), hip: p.model.worldPos(`thigh${s}`) })));
    } else this.fx.glider(null);
    this.fx.setTrail(p.mode === 'ground' ? 0 : clamp((p.speed - 20) / 25, 0, 1) * (1 - this.abilities.camoAmount));
    this.fx.update(h, cam.position);

    const u = this.post.uniforms;
    u.uTime.value += dt;
    this.combat.flash = Math.max(0, this.combat.flash - dt * 2.5);
    u.uFlash.value = this.combat.flash * 0.5;
    u.uDanger.value = Math.max(this.combat.hurtPulse, this.combat.hp < 30 ? 0.5 : 0);
    u.uCamo.value = this.abilities.camoAmount;
    const screen = p.chest.project(cam);
    u.uCamoCentre.value.set(screen.x * 0.5 + 0.5, screen.y * 0.5 + 0.5);

    this.audio.intensity += ((this.combat.engaged ? 1 : 0) - this.audio.intensity) * damp(1.5, dt);
    this.audio.update(dt, p.speed, p.mode === 'swing' ? clamp(p.speed / 45, 0, 1) : 0);

    const boss = this.combat.boss;
    this.ui.update(dt, {
      hp: this.combat.hp, energy: this.abilities.energy, camo: this.abilities.camo,
      district: Math.abs(p.pos.x) < RIVER_HALF ? 'Мост через реку' : DISTRICT_NAMES[districtAt(p.pos.x, p.pos.z)],
      yaw: this.camera.yaw, position: p.pos, markers: this.missions.markers,
      tether: p.mode === 'swing' ? 'on' : p.canTether ? 'ready' : 'none',
      prompt: this.combat.finishTarget() && p.mode === 'ground' ? 'E — добивание' : this.missions.prompt,
      combo: this.combat.combo, boss: boss ? { name: boss.name, frac: boss.hp / boss.max } : null,
      cinematic: this.missions.inCinematic, speed: p.speed,
    }, cam);
    input.endStep();
  }

  render() { this.post.render(this.scene, this.camera.camera); }

  private frame(now: number) {
    requestAnimationFrame((t) => this.frame(t));
    if (this.manual) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.fps += (1 / Math.max(dt, 1e-3) - this.fps) * 0.05;
    if (this.state === 'playing') {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n++ < 4) { this.step(STEP); this.acc -= STEP; }
      if (n >= 4) this.acc = 0;
    } else if (this.state === 'title') this.titleShot(dt);
    this.render();
  }

  /** slow orbit of the hero on the starting roof behind the title */
  private titleShot(dt: number) {
    this.attract += dt;
    const p = this.player, a = Math.PI * 0.72 + Math.sin(this.attract * 0.08) * 0.5;
    const cam = this.camera.camera;
    cam.position.set(p.pos.x + Math.sin(a) * 5.5, p.pos.y + 2.2, p.pos.z + Math.cos(a) * 5.5);
    cam.lookAt(p.pos.x - Math.cos(a) * 2.4, p.pos.y + 1.1, p.pos.z + Math.sin(a) * 2.4);
    p.model.update(dt);
    p.model.root.position.copy(p.pos);
    p.model.root.rotation.set(0, p.yaw, 0);
    this.world.update(dt, p.pos);
    this.env.update(p.pos, cam.position);
    this.life.update(dt, p.pos);
    this.input.endStep();
  }
}
