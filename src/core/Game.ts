// Wires the systems together and runs the frame loop.
import { PCFShadowMap, Scene, Vector2, Vector3, WebGLRenderer } from 'three';
import { Settings, type Quality } from './Settings';
import { Input } from './Input';
import { Physics } from '../physics/Physics';
import { WorldManager } from '../world/WorldManager';
import { Environment } from '../world/Environment';
import { Life } from '../world/Life';
import { sky } from '../world/sky';
import { soak } from '../character/CharacterModel';
import { sortShadows } from '../world/materials';
import { placeName } from '../world/layout';
import { prepareLandmarks } from '../world/city/landmarks';
import { loadCity } from '../world/city/data';
import { Character, loadCharacters, comic } from '../character/CharacterModel';
import { look, publishLook, setStyle } from '../render/look';
import { Resolution } from '../render/resolution';
import { PlayerController } from '../character/PlayerController';
import { CameraController } from '../camera/CameraController';
import { CombatSystem } from '../combat/CombatSystem';
import { AbilitySystem } from '../abilities/AbilitySystem';
import { MissionManager } from '../missions/MissionManager';
import { buildMissions } from '../missions/definitions';
import { COURSES, CourseManager } from '../missions/courses';
import { EffectsManager } from '../fx/EffectsManager';
import { PostPipeline } from '../fx/PostPipeline';
import { AudioManager } from '../audio/AudioManager';
import { UI } from '../ui/UI';
import { MenuScene } from '../ui/MenuScene';
import { damp, smoothstep } from './math';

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
  /** the hour and the weather, also handy from tests */
  readonly sky = sky;
  life!: Life;
  fx!: EffectsManager;
  post!: PostPipeline;
  player!: PlayerController;
  camera!: CameraController;
  combat!: CombatSystem;
  abilities!: AbilitySystem;
  missions!: MissionManager;
  courses!: CourseManager;
  state: 'loading' | 'title' | 'playing' | 'paused' = 'loading';
  private last = 0;
  private acc = 0;
  private menu!: MenuScene;
  private downTimer = 0;
  private hadLock = false;
  /** automated tests drive the simulation themselves */
  manual = false;
  /** how many pixels the picture is drawn with */
  private sharpness = new Resolution();
  fps = 60;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    // (nothing moves the scene itself: were it updated, every still thing in it would be placed anew each frame)
    this.scene.matrixAutoUpdate = false;
    this.input = new Input(this.settings, canvas);
    this.ui = new UI(this.settings, this.input, {
      play: () => this.begin(false),
      story: () => this.begin(true),
      resume: () => this.resume(),
      pause: () => this.pause(),
      restart: () => this.restart(),
      click: () => this.audio.play('ui'),
      course: (id) => this.startCourse(id),
      freeRoam: () => { this.courses.stop(); this.missions.abort(); this.combat.clear(); this.resume(); },
      courses: () => COURSES.map((c) => ({ id: c.id, name: c.name, best: this.courses?.best(c.id) ?? null })),
    });
  }

  async init() {
    await this.ui.stage('models');
    await loadCharacters((p) => this.ui.progress(p));
    this.ui.portraits(this.renderer);
    await this.ui.stage('physics');
    await this.physics.init();
    await this.ui.stage('audio');
    this.audio.prepare();
    await this.ui.stage('city');
    await loadCity();
    await prepareLandmarks();
    this.world = new WorldManager(this.scene, this.physics);
    await this.ui.stage('sky');
    this.env = new Environment(this.scene);
    this.life = new Life(this.scene, this.world.city);
    this.life.hook(this.world.grapple);
    this.life.harbour = this.world.harbour;
    this.life.birds = this.world.birds;
    this.world.traffic = (fleet) => this.life.traffic.draw(fleet);
    this.fx = new EffectsManager(this.scene);
    this.fx.setQuality(this.settings.data.quality);
    this.post = new PostPipeline(this.renderer);
    this.camera = new CameraController(this.input, this.settings, this.physics);

    await this.ui.stage('hero');
    const hero = new Character('hero');
    this.scene.add(hero.root);
    this.player = new PlayerController(hero, this.physics, this.input, this.world.grapple, {
      tether: (point) => { this.audio.play('tether', 0, this.panOf(point) * 0.4); this.hookIn = 0.09; this.hookAt.copy(point); },
      release: () => { this.audio.play('release'); this.camera.kick(3); },
      jump: () => this.audio.play('jump'),
      land: (impact) => this.landed(impact),
      zip: () => { this.audio.play('zip'); this.camera.kick(5); },
      trick: () => { this.audio.play('trick'); this.abilities.gain(6); },
      trickDone: (chain) => { this.abilities.gain(3 + 2 * Math.min(chain, 5)); },
      splash: (at) => { this.audio.play('splash'); this.fx.burst(at.setY(-2.5), '#bfe6ff', 60, 12, 0.4); this.ui.notify('Вода! Возврат на твёрдую поверхность'); },
      boost: () => { this.audio.play('sling'); this.camera.kick(9); this.camera.impulse(0.12); },
    });
    this.combat = new CombatSystem(this.physics, this.scene, this.input, this.player, this.fx, this.audio, this.camera);
    this.abilities = new AbilitySystem(this.input, this.player, this.combat, this.fx, this.audio, this.camera, (t) => this.ui.notify(t));
    this.combat.abilities = this.abilities;
    this.combat.onPlayerDown = () => { this.downTimer = 2.4; };
    this.missions = new MissionManager(buildMissions(this.world), this.scene, this.physics, this.player, this.camera, this.combat, this.input, this.fx, this.audio, this.ui);

    this.courses = new CourseManager(this.scene, this.player, this.camera, this.fx, this.audio, () => this.missions.abort());
    this.ui.setMap(this.world.city.map);

    this.ui.setWorld(this.world.city);

    await this.ui.stage('streets');
    const s = this.world.city.start;
    this.player.teleport(new Vector3(s.x, s.y, s.z), s.yaw);
    this.camera.snap(this.player);
    this.world.prewarm(this.player.pos, this.camera.camera);
    sortShadows(this.scene);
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

    // the menu's view of the city, drawn once under the loading screen so that it opens warm
    await this.ui.stage('frame');
    this.menu = new MenuScene({ player: this.player, camera: this.camera.camera, physics: this.physics, world: this.world, env: this.env, life: this.life });
    this.menu.update(0);
    this.render();

    this.state = 'title';
    this.ui.ready();
    requestAnimationFrame((t) => this.frame(t));
  }

  private applySettings() {
    const s = this.settings.data;
    this.audio.setVolumes(s.sfx, s.music);
    this.applyQuality(s.quality);
    setStyle(s.comic);
    this.applyLook();
  }

  /** hand the switches of the look to whatever draws outside the post pass */
  applyLook() {
    publishLook();
    const { ink, halftone, cel, offset } = look;
    this.post.uniforms.uComic.value = Math.max(ink, halftone, cel, offset);
    // the hero is the drawn figure of a cartoon in every style but plain realism:
    // pen line and colours out of register; how he moves is the player's own choice
    const drawn = this.settings.data.comic === 'off' ? 0 : 1;
    comic.ink.value = drawn * 0.62;
    comic.dots.value = 0; // (on a small figure the dots read as pixels)
    comic.film.value = drawn;
    comic.twos.value = this.settings.data.motion === 'film' ? 1 : 0;
  }

  private quality: Quality | null = null;
  private applyQuality(q: Quality) {
    if (q === this.quality) return;
    this.quality = q;
    this.env.setQuality(q);
    this.post.setQuality(q);
    this.fx.setQuality(q);
    this.life.setDensity(q === 'low' ? 0.35 : q === 'medium' ? 0.7 : 1);
    this.world.detailRadius = q === 'low' ? 150 : q === 'medium' ? 240 : 340;
    this.renderer.shadowMap.enabled = q !== 'low';
    this.resize();
  }

  private resize() {
    const q = this.settings.data.quality;
    const ratio = this.sharpness.ratio(q, devicePixelRatio, innerWidth, innerHeight);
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
    this.courses.stop();
    this.missions.abort();
    this.abilities.reset();
    this.combat.hp = 100;
    this.downTimer = 0;
    this.player.model.setMasked(true);
    this.player.teleport(new Vector3(s.x, s.y, s.z), s.yaw);
    this.camera.skip();
    this.camera.snap(this.player);
    this.camera.pitch = 0.3;
    this.player.camYaw = this.camera.yaw;
    if (story) this.missions.start('misprint');
    else {
      this.ui.banner('Свободный город', 'Фиолетовые метки — дополнительные задания');
    }
  }

  /** from the title or the pause menu: drop whatever else is going on and fly a course */
  startCourse(id: string) {
    if (this.state === 'title') this.begin(false);
    else this.resume();
    this.combat.hp = 100;
    this.abilities.reset();
    this.downTimer = 0;
    this.ui.fade(false);
    this.courses.start(id);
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
    if (this.courses.active) return this.courses.restart();
    this.player.teleport(this.missions.active ? this.missions.respawn.clone() : new Vector3().copy(this.world.city.start as unknown as Vector3), this.player.yaw);
    this.camera.snap(this.player);
    this.missions.restartStep();
  }

  private landed(impact: number) {
    if (impact > 30) {
      this.audio.play('heavyland');
      this.camera.impulse(0.25, 0.5);
      this.fx.slam(this.player.pos.clone(), Math.min(1, (impact - 30) / 35 + 0.35));
      this.jolt(0.5);
    } else if (impact > 17) {
      this.fx.slam(this.player.pos.clone(), 0.1);
      this.audio.play('land');
      this.camera.impulse(0.08, 0.3);
    } else if (impact > 5) {
      this.audio.play('land');
      this.camera.impulse(0.02, Math.min(0.35, impact * 0.012));
    }
  }

  /** time until the fired line reaches the wall */
  private hookIn = 0;
  private hookAt = new Vector3();

  /** one fixed simulation step */
  step(dt: number) {
    const input = this.input, p = this.player;
    // hit-stop and slow motion scale the world, not the menus
    let scale = 1;
    if (this.combat.freeze > 0) { this.combat.freeze -= dt; scale = 0.04; }
    else if (this.combat.slowmo > 0) { this.combat.slowmo -= dt; scale = 0.32; }
    const h = dt * scale;

    const cam = this.camera.camera;
    p.aimDir.copy(this.camera.aim);
    p.aimOrigin.copy(this.camera.aimFrom);
    p.camYaw = this.camera.yaw;
    p.camPitch = this.camera.pitch;
    if (input.hit('zip') && !p.frozen && !p.action?.lock && this.combat.tetherStrike()) input.simulate(this.settings.data.bindings.zip, false);
    else if (input.hit('interact') && this.combat.finishTarget()) this.combat.finisher();

    this.world.solidify(p.pos, p.vel, p.aimOrigin, p.aimDir);
    p.update(h);
    this.abilities.update(h);
    const held = this.combat.freeze;
    this.combat.update(h);
    // a blow heavy enough to stop time for a moment also jars the printing plates
    if (this.combat.freeze > Math.max(held, 0.05)) this.jolt(0.3);
    this.missions.update(h);
    if (this.courses.active) {
      if (this.missions.active) this.courses.stop();
      else if (input.hit('restart')) this.courses.restart();
    }
    this.courses.update(h);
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
    this.world.update(h, p.pos, cam);
    this.env.update(p.pos, cam.position);
    soak.value = sky.wet;
    this.life.update(h, p.pos, cam);
    this.audio.surroundings(h, this.life.sound, (x, z) => this.panOf(new Vector3(x, p.pos.y, z)));
    this.silk();
    this.fx.perchMark(p.mode === 'zip' || p.frozen || this.missions.inCinematic ? null : p.perchAim?.bite ?? null);
    if (p.mode === 'glide') {
      this.fx.glider((['L', 'R'] as const).map((s) => ({ wrist: p.model.worldPos(`hand${s}`), shoulder: p.model.worldPos(`upperArm${s}`), hip: p.model.worldPos(`thigh${s}`) })));
    } else this.fx.glider(null);
    const airborne = p.mode === 'air' || p.mode === 'swing' || p.mode === 'glide' || p.mode === 'zip';
    this.fx.speed(h, p.vel, airborne);
    this.fx.update(h, cam.position);

    const u = this.post.uniforms;
    u.uStreak.value += ((airborne ? smoothstep(24, 56, p.speed) : 0) - u.uStreak.value) * damp(5, dt);
    if (u.uStreak.value > 0.01) {
      // the streaks pour out of the point ahead, or the middle of the view when heading away from it
      const ahead = cam.position.clone().addScaledVector(p.vel, 100 / Math.max(p.speed, 1)).project(cam);
      const inView = ahead.z < 1 && Math.abs(ahead.x) < 0.7 && Math.abs(ahead.y) < 0.7;
      u.uStreakCentre.value.lerp(new Vector2(inView ? ahead.x * 0.5 + 0.5 : 0.5, inView ? ahead.y * 0.5 + 0.5 : 0.5), damp(6, dt));
    }
    u.uTime.value += dt;
    u.uJolt.value *= Math.exp(-12 * dt);
    this.combat.flash = Math.max(0, this.combat.flash - dt * 2.5);
    u.uFlash.value = Math.max(this.combat.flash * 0.5, this.courses.glow * 0.16);
    u.uDanger.value = Math.max(this.combat.hurtPulse, this.combat.hp < 30 ? 0.5 : 0);
    u.uCamo.value = this.abilities.camoAmount;
    const chest = p.chest, far = cam.position.distanceTo(chest);
    const screen = chest.project(cam);
    u.uCamoCentre.value.set(screen.x * 0.5 + 0.5, screen.y * 0.5 + 0.5);
    // his own contour is on the figure: the city's is kept off him
    u.uHero.value.set(screen.x * 0.5 + 0.5, screen.y * 0.5 + 0.5, far);
    u.uHeroR.value = 1.25 / (Math.max(far, 0.5) * 2 * Math.tan((cam.fov * Math.PI) / 360));

    this.audio.intensity += ((this.combat.engaged ? 1 : 0) - this.audio.intensity) * damp(1.5, dt);
    if (this.hookIn > 0 && (this.hookIn -= dt) <= 0) {
      this.audio.play('hook', 0, this.panOf(this.hookAt) * 0.8);
      this.fx.burst(this.hookAt, '#f6f0ff', 12, 4.5, 0.11, 9, 0.35);
    }
    const motion = p.mode === 'swing' ? 'swing' : p.mode === 'glide' ? 'glide' : p.mode === 'zip' ? 'zip'
      : p.mode === 'air' ? (input.held('dive') ? 'dive' : 'air') : 'ground';
    this.audio.update(dt, p.speed, motion, p.vel.y);

    const boss = this.combat.boss;
    // the edge of the city: the flight turns back by itself, and says why
    this.edgeClock -= dt;
    if (p.nearEdge && this.edgeClock <= 0) {
      this.ui.notify('Дальше не пройти — поворачиваем назад');
      this.edgeClock = 7;
    }
    this.ui.update(dt, {
      hp: this.combat.hp, energy: this.abilities.energy, camo: this.abilities.camo,
      district: placeName(p.pos.x, p.pos.z),
      yaw: this.camera.yaw, position: p.pos, markers: this.courses.active ? [] : this.missions.markers,
      heroYaw: p.yaw, course: this.courses.state,
      tether: p.mode === 'swing' ? 'on' : p.noHook ? 'none' : p.aimState,
      hook: p.aimState === 'far' || p.noHook ? null : p.aimPoint,
      prompt: this.courses.active ? '' : this.combat.finishTarget() && p.mode === 'ground' ? 'E — добивание' : this.missions.prompt,
      combo: this.combat.combo, boss: boss ? { name: boss.name, frac: boss.hp / boss.max } : null,
      cinematic: this.missions.inCinematic, speed: p.speed,
    }, cam);
    input.endStep();
  }

  private edgeClock = 0;

  private jolt(amount: number) {
    if (look.offset > 0) this.post.uniforms.uJolt.value = amount;
  }

  /** how far to the right of the view a point lies, -1..1 */
  private panOf(point: Vector3) {
    const v = point.clone().sub(this.camera.camera.position).normalize();
    return v.dot(new Vector3(1, 0, 0).applyQuaternion(this.camera.camera.quaternion));
  }

  /** keep the silk lines between the wrists and whatever they are stuck to */
  private silk() {
    const p = this.player;
    if (p.mode === 'swing' && p.anchor) {
      const hand = p.tetherHand === 'L' ? 0 : 1;
      // always a taut straight line; it draws thinner as the load on it grows
      this.fx.tether(hand, p.grip(p.tetherHand), p.anchor.point, p.anchor.normal, 0, Math.max(0, p.load) * 1.4);
      // (a sling has a second line in the other hand)
      const twin = p.anchor.twin;
      if (twin) this.fx.tether(hand === 0 ? 1 : 0, p.grip(p.tetherHand === 'L' ? 'R' : 'L'), twin.point, twin.normal);
      else this.fx.tether(hand === 0 ? 1 : 0, null, null);
    } else if (p.mode === 'zip' && p.zipLines) {
      this.fx.tether(1, p.grip('R'), p.zipPoint, p.zipFace);
      this.fx.tether(0, p.grip('L'), p.zipPoint, p.zipFace);
    } else {
      this.fx.tether(0, null, null);
      this.fx.tether(1, null, null);
    }
  }

  render() { this.post.render(this.scene, this.camera.camera); }

  private frame(now: number) {
    requestAnimationFrame((t) => this.frame(t));
    if (this.manual) return;
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.fps += (1 / Math.max(dt, 1e-3) - this.fps) * 0.05;
    if (this.state === 'playing') {
      if (this.sharpness.watch(dt)) this.resize();
      // Each frame lives through the whole of its own time, in steps of a sixtieth at most, so motion
      // is as smooth as the screen is fast and never shows a frame with nothing moved, or two moves in one.
      // (capped: a machine too slow to keep up slows down instead)
      this.acc = Math.min(this.acc + dt, STEP * 4);
      const n = Math.ceil(this.acc / STEP - 0.1);
      if (n > 0) {
        const h = this.acc / n;
        for (let i = 0; i < n; i++) this.step(h);
        this.acc = 0;
      }
    } else if (this.state === 'title') { this.menu.update(dt); this.input.endStep(); }
    this.render();
  }
}
