import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';

export { RAPIER };

export interface Hit { point: Vector3; normal: Vector3; distance: number; collider: RAPIER.Collider }

export const CAPSULE_RADIUS = 0.34;
export const CAPSULE_HALF = 0.55;
/** height of the capsule centre above the feet */
export const CENTRE = CAPSULE_HALF + CAPSULE_RADIUS;

export class Physics {
  world!: RAPIER.World;
  private controller!: RAPIER.KinematicCharacterController;
  private ray!: RAPIER.Ray;
  private bodies = new Set<number>();

  async init() {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.controller = this.world.createCharacterController(0.02);
    this.controller.setSlideEnabled(true);
    this.controller.setMaxSlopeClimbAngle(Math.PI * 0.3);
    this.controller.enableAutostep(0.4, 0.2, false);
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  private body: RAPIER.Capsule | null = null;

  /** whether the hero's whole body, flying straight from one place of his feet to another, would strike something */
  swept(from: Vector3, to: Vector3): boolean {
    this.body ??= new RAPIER.Capsule(CAPSULE_HALF, CAPSULE_RADIUS + 0.01);
    const hit = this.world.castShape(
      { x: from.x, y: from.y + CENTRE + 0.04, z: from.z }, { x: 0, y: 0, z: 0, w: 1 },
      { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, this.body, 0, 1, false,
      undefined, undefined, undefined, undefined, (c) => !this.bodies.has(c.handle) && !this.thin.has(c.handle));
    return !!hit;
  }

  /** static box given by centre and full size; optional rotation about Z (ramps) */
  /** slender things a flight passes by: see Detail */
  readonly thin = new Set<number>();

  /** a box turned about the upright */
  addTurned(x: number, y: number, z: number, w: number, h: number, d: number, yaw: number) {
    const desc = RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z);
    if (yaw) desc.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    return this.world.createCollider(desc);
  }
  /** uneven ground: a static shell of triangles */
  addTrimesh(vertices: Float32Array, indices: Uint32Array) {
    return this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices));
  }

  /** a convex solid from its corners, given in world space */
  addHull(points: Float32Array) {
    const desc = RAPIER.ColliderDesc.convexHull(points);
    return desc ? this.world.createCollider(desc) : null;
  }
  drop(handle: number) {
    const c = this.world.getCollider(handle);
    if (c) this.world.removeCollider(c, false);
    this.thin.delete(handle);
  }

  /** a sloping box: turned about the upright by `yaw`, then tipped along its length by `pitch` */
  addRamp(x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, pitch: number) {
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    const desc = RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z)
      .setRotation({ x: sy * sp, y: sy * cp, z: cy * sp, w: cy * cp });
    return this.world.createCollider(desc);
  }

  addCylinder(x: number, y: number, z: number, radius: number, h: number) {
    return this.world.createCollider(RAPIER.ColliderDesc.cylinder(h / 2, radius).setTranslation(x, y, z));
  }

  addBox(x: number, y: number, z: number, w: number, h: number, d: number, rotZ = 0, rotX = 0) {
    const desc = RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z);
    if (rotZ) desc.setRotation({ x: 0, y: 0, z: Math.sin(rotZ / 2), w: Math.cos(rotZ / 2) });
    else if (rotX) desc.setRotation({ x: Math.sin(rotX / 2), y: 0, z: 0, w: Math.cos(rotX / 2) });
    return this.world.createCollider(desc);
  }

  /** capsule used by a moving character; excluded from world raycasts */
  addCharacter(radius = CAPSULE_RADIUS, half = CAPSULE_HALF) {
    const c = this.world.createCollider(RAPIER.ColliderDesc.capsule(half, radius).setSensor(true));
    this.bodies.add(c.handle);
    return c;
  }
  removeCharacter(c: RAPIER.Collider) {
    this.bodies.delete(c.handle);
    this.world.removeCollider(c, false);
  }

  /** refresh the query structures after colliders are added or moved */
  step() { this.world.step(); }

  raycast(origin: Vector3, dir: Vector3, max: number): Hit | null {
    this.ray.origin = { x: origin.x, y: origin.y, z: origin.z };
    this.ray.dir = { x: dir.x, y: dir.y, z: dir.z };
    const h = this.world.castRayAndGetNormal(this.ray, max, true, undefined, undefined, undefined, undefined,
      (c) => !this.bodies.has(c.handle));
    if (!h) return null;
    return {
      point: new Vector3().copy(origin).addScaledVector(dir, h.timeOfImpact),
      normal: new Vector3(h.normal.x, h.normal.y, h.normal.z),
      distance: h.timeOfImpact,
      collider: h.collider,
    };
  }

  /** true when the point lies inside solid geometry */
  inside(p: Vector3): boolean {
    let found = false;
    this.world.intersectionsWithPoint(p, (c) => { if (this.bodies.has(c.handle)) return true; found = true; return false; });
    return found;
  }

  /** Collide-and-slide a character capsule. `feet` is updated in place. */
  move(collider: RAPIER.Collider, feet: Vector3, delta: Vector3, centre = CENTRE, flying = false) {
    collider.setTranslation({ x: feet.x, y: feet.y + centre, z: feet.z });
    // the step-up is for walking: in flight it would toss him up 0.4 m in a frame
    // (over 20 m/s from nowhere) whenever a toe met a lip
    if (flying) this.controller.disableAutostep();
    this.controller.computeColliderMovement(collider, delta, undefined, undefined, (c) => !this.bodies.has(c.handle) && !(flying && this.thin.has(c.handle)));
    if (flying) this.controller.enableAutostep(0.4, 0.2, false);
    const m = this.controller.computedMovement();
    feet.x += m.x; feet.y += m.y; feet.z += m.z;
    const normals: Vector3[] = [];
    for (let i = 0; i < this.controller.numComputedCollisions(); i++) {
      const col = this.controller.computedCollision(i);
      if (col) normals.push(new Vector3(col.normal1.x, col.normal1.y, col.normal1.z));
    }
    const grounded = this.controller.computedGrounded();
    collider.setTranslation({ x: feet.x, y: feet.y + centre, z: feet.z });
    return { grounded, normals };
  }
}
