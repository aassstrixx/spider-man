// The living backdrop of the main menu: the hero perched on a high ledge of the
// real city while the camera drifts. The ledge is found in the city's own data
// each time, so a rebuilt city or a redrawn hero shows up here by itself.
import { Vector3, type PerspectiveCamera } from 'three';
import type { PlayerController } from '../character/PlayerController';
import type { Physics } from '../physics/Physics';
import type { WorldManager } from '../world/WorldManager';
import type { Environment } from '../world/Environment';
import type { Life } from '../world/Life';
import { soak } from '../character/CharacterModel';
import { sky } from '../world/sky';

export interface MenuStage {
  player: PlayerController; camera: PerspectiveCamera; physics: Physics;
  world: WorldManager; env: Environment; life: Life;
}

interface Perch { at: Vector3; out: Vector3; side: Vector3 }

const FAR = 320;
/** camera relative to the perch: along the way the hero looks, to the side, and up */
const CAM = { out: 0.9, side: 3.7, up: 0.9 };
const LOOK = { out: 1.0, side: -1.5, up: 0.75 };

const place = (p: Perch, o: { out: number; side: number; up: number }) =>
  p.at.clone().addScaledVector(p.out, o.out).addScaledVector(p.side, o.side).add(new Vector3(0, o.up, 0));

/** the roof edge whose view, past the hero, runs furthest down the lit streets */
function findPerch(s: MenuStage): Perch {
  const { city } = s.world, start = city.start;
  const open = (from: Vector3, dir: Vector3) => s.physics.raycast(from, dir, FAR)?.distance ?? FAR;
  let best: Perch | null = null, score = -Infinity;
  // stay near the start: those streets are already built in full when play begins
  for (const reach of [340, 900]) {
    for (const r of city.roofs) {
      const far = Math.hypot(r.x - start.x, r.z - start.z);
      if (r.y < 38 || r.y > 140 || Math.min(r.w, r.d) < 9 || far > reach) continue;
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const at = new Vector3(r.x + nx * (r.w / 2 - 0.45), r.y, r.z + nz * (r.d / 2 - 0.45));
        // the ledge must be bare: nothing standing where the hero would
        const floor = s.physics.raycast(at.clone().setY(r.y + 3), new Vector3(0, -1, 0), 6);
        if (!floor || Math.abs(floor.distance - 3) > 0.25) continue;
        for (const hand of [1, -1]) {
          const p: Perch = { at, out: new Vector3(nx, 0, nz), side: new Vector3(-nz * hand, 0, nx * hand) };
          const eye = place(p, CAM), chest = at.clone().add(new Vector3(0, 0.9, 0));
          const to = chest.clone().sub(eye), gap = to.length();
          if (s.physics.inside(eye) || s.physics.raycast(eye, to.normalize(), gap - 0.5)) continue;
          // what fills the frame: a fan of rays from the camera
          const ahead = place(p, LOOK).sub(eye).normalize();
          let depth = 0, near = FAR;
          for (const turn of [-0.6, -0.35, -0.1, 0.15, 0.4]) {
            const dir = ahead.clone().applyAxisAngle(new Vector3(0, 1, 0), turn);
            const d = open(eye, dir);
            depth += Math.min(d, 220) / 5;
            near = Math.min(near, d);
          }
          const toLights = ((400 - at.x) * nx - at.z * nz) / (Math.hypot(400 - at.x, at.z) || 1);
          const value = depth + Math.min(near, 30) * 2.5 + Math.min(open(chest, p.out), 120) * 0.4 + toLights * 25 - Math.abs(r.y - 75) * 0.5 - far * 0.08;
          if (value > score) { score = value; best = p; }
        }
      }
    }
    if (best) break;
  }
  return best ?? { at: new Vector3(start.x, start.y, start.z), out: new Vector3(Math.sin(start.yaw), 0, Math.cos(start.yaw)), side: new Vector3(Math.cos(start.yaw), 0, -Math.sin(start.yaw)) };
}

export class MenuScene {
  private perch: Perch;
  private time = 0;
  private mouse = { x: 0, y: 0 };
  private drift = { x: 0, y: 0 };

  constructor(private s: MenuStage) {
    this.perch = findPerch(s);
    s.world.prewarm(this.perch.at, s.camera);
    addEventListener('mousemove', (e) => {
      this.mouse.x = (e.clientX / innerWidth) * 2 - 1;
      this.mouse.y = (e.clientY / innerHeight) * 2 - 1;
    });
  }

  update(dt: number) {
    this.time += dt;
    const { player: p, camera: cam, world, env, life } = this.s;
    const { at, out } = this.perch;
    p.pos.copy(at);
    if (p.model.currentName !== 'perch') p.model.play('perch', { fade: 0 });
    p.model.root.position.copy(at);
    p.model.root.rotation.set(0, Math.atan2(out.x, out.z), 0);
    p.model.update(dt);

    this.drift.x += (this.mouse.x - this.drift.x) * Math.min(1, dt * 2);
    this.drift.y += (this.mouse.y - this.drift.y) * Math.min(1, dt * 2);
    const sway = Math.sin(this.time * 0.11), breathe = Math.sin(this.time * 0.067);
    cam.position.copy(place(this.perch, {
      out: CAM.out + sway * 0.7 + this.drift.x * 0.12,
      side: CAM.side + breathe * 0.35,
      up: CAM.up + Math.sin(this.time * 0.09) * 0.22 - this.drift.y * 0.12,
    }));
    cam.lookAt(place(this.perch, { out: LOOK.out - sway * 0.25, side: LOOK.side, up: LOOK.up }));
    if (cam.fov !== 52) { cam.fov = 52; cam.updateProjectionMatrix(); }

    world.update(dt, at, cam);
    env.update(at, cam.position);
    soak.value = sky.wet;
    life.update(dt, at, cam);
  }
}
