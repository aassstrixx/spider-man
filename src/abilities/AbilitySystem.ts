// Bio-electric powers and camouflage, both fed by one rechargeable meter.
import { Vector3 } from 'three';
import type { Input } from '../core/Input';
import type { PlayerController } from '../character/PlayerController';
import type { CombatSystem } from '../combat/CombatSystem';
import type { EffectsManager } from '../fx/EffectsManager';
import type { AudioManager } from '../audio/AudioManager';
import type { CameraController } from '../camera/CameraController';
import { clamp } from '../core/math';

export class AbilitySystem {
  energy = 100;
  camo = false;
  camoAmount = 0;
  private holding = -1;
  private pulse = 0;

  constructor(
    private input: Input, private player: PlayerController, private combat: CombatSystem,
    private fx: EffectsManager, private audio: AudioManager, private camera: CameraController,
    private notify: (text: string) => void,
  ) {}

  reset() {
    this.energy = 100;
    this.camo = false;
    this.camoAmount = 0;
    this.holding = -1;
    this.player.model.setCamo(0);
  }

  gain(v: number) { this.energy = clamp(this.energy + v, 0, 100); }

  private spend(v: number): boolean {
    if (this.energy < v) { this.notify('Не хватает заряда'); return false; }
    this.energy -= v;
    return true;
  }

  private hands(dur: number) {
    for (const bone of ['handL', 'handR', 'foreArmL', 'foreArmR']) {
      this.fx.bolt(() => this.player.model.worldPos(bone), () => this.player.model.worldPos(bone).add(new Vector3((Math.random() - 0.5), (Math.random() - 0.3), (Math.random() - 0.5))), '#ffd257', dur, 0.12);
    }
  }

  setCamo(on: boolean) {
    if (on === this.camo) return;
    if (on && this.energy < 12) { this.notify('Не хватает заряда'); return; }
    this.camo = on;
    this.audio.play(on ? 'camo' : 'uncamo');
    if (on && this.player.mode === 'ground' && !this.player.action) this.player.startAction('camo', 0.4, false);
  }

  /** single strike: dash into the target with a charged fist */
  strike() {
    if (!this.spend(22)) return;
    this.player.startAction('charge', 0.55, true);
    this.audio.play('zap');
    this.hands(0.5);
    this.combat.powerStrike();
  }

  burst() {
    if (!this.spend(45)) return;
    this.player.startAction('burst', 0.8, true);
    this.audio.play('burst');
    this.hands(0.8);
    const at = this.player.chest;
    this.fx.ring(this.player.pos.clone().add(new Vector3(0, 0.2, 0)), '#ffd257', 11, 0.55);
    this.fx.ring(at, '#a98bff', 8, 0.45);
    this.fx.burst(at, '#ffd257', 70, 16, 0.18, 4, 0.6);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const end = at.clone().add(new Vector3(Math.cos(a) * 9, Math.random() * 2 - 1, Math.sin(a) * 9));
      this.fx.bolt(() => this.player.chest, () => end, i % 2 ? '#a98bff' : '#ffd257', 0.45, 0.5);
    }
    this.fx.word('БДЫЩ!', at, '#a98bff', 1.5);
    this.camera.impulse(0.25);
    this.combat.areaHit(this.player.pos, 10, 45, 'stun');
  }

  jump() {
    if (!this.spend(20)) return;
    this.player.superJump();
    this.audio.play('zap');
    this.hands(0.6);
    this.fx.ring(this.player.pos.clone(), '#ffd257', 6);
    this.fx.burst(this.player.pos, '#ffd257', 40, 9);
    this.combat.areaHit(this.player.pos, 4.5, 16, 'launch');
  }

  update(dt: number) {
    if (this.input.hit('camo')) this.setCamo(!this.camo);
    // Q: tap for a strike, hold for a burst, together with Space for a charged jump
    if (this.input.hit('power')) this.holding = 0;
    if (this.holding >= 0) {
      this.holding += dt;
      const grounded = this.player.mode === 'ground';
      if (grounded && (this.input.hit('jump') || this.input.held('jump'))) { this.jump(); this.holding = -1; }
      else if (this.holding > 0.42) { this.burst(); this.holding = -1; }
      else if (!this.input.held('power')) { this.strike(); this.holding = -1; }
    }

    if (this.camo) {
      this.energy -= 11 * dt;
      if (this.energy <= 0) { this.energy = 0; this.setCamo(false); }
    } else this.energy = clamp(this.energy + 7 * dt, 0, 100);

    const target = this.camo ? 1 : 0;
    this.camoAmount += clamp(target - this.camoAmount, -dt * 2.6, dt * 2.6);
    this.player.model.setCamo(this.camoAmount);

    // idle sparks when the meter is full
    this.pulse -= dt;
    if (this.pulse <= 0 && this.energy > 99 && !this.camo && this.combat.engaged) {
      this.pulse = 0.5;
      const bone = Math.random() < 0.5 ? 'handL' : 'handR';
      this.fx.burst(this.player.model.worldPos(bone), '#ffd257', 4, 1.6, 0.05, 1, 0.3);
    }
  }
}
