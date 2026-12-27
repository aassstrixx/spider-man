// The mark on the spot the zip button would take: four slivers of the hero's
// rift shard that close in on the point as it is picked up, the same size on
// screen near or far.
import { CanvasTexture, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, type Scene } from 'three';

function shards(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.translate(64, 64);
  g.lineJoin = 'round';
  for (let k = 0; k < 4; k++) {
    g.save();
    g.rotate((k * Math.PI) / 2);
    // a long uneven sliver pointing in at the middle
    g.beginPath();
    g.moveTo(-1, -20);
    g.lineTo(11, -48);
    g.lineTo(2, -43);
    g.lineTo(-9, -52);
    g.closePath();
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(12, 6, 18, 0.85)';
    g.stroke();
    g.fillStyle = k === 0 ? '#ffffff' : '#ff3b52';
    g.fill();
    g.restore();
  }
  g.beginPath();
  g.arc(0, 0, 5, 0, Math.PI * 2);
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(12, 6, 18, 0.85)';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export class PerchMarker {
  private sprite: Sprite;
  private at = new Vector3();
  /** time since the mark last moved to a new spot */
  private age = 0;

  constructor(scene: Scene) {
    this.sprite = new Sprite(new SpriteMaterial({ map: shards(), depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false }));
    this.sprite.userData.noReflect = true;   // a mark for the player's eye, not a thing in the street
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
    scene.add(this.sprite);
  }

  set(at: Vector3 | null) {
    if (!at) { this.sprite.visible = false; return; }
    if (!this.sprite.visible || this.at.distanceToSquared(at) > 4) this.age = 0;
    this.at.copy(at);
    this.sprite.position.copy(at);
    this.sprite.visible = true;
  }

  update(dt: number) {
    if (!this.sprite.visible) return;
    this.age += dt;
    const close = Math.max(0, 1 - this.age / 0.18);
    this.sprite.scale.setScalar(0.045 * (1 + close * close * 1.2));
    const material = this.sprite.material;
    material.rotation = close * 0.8;
    material.opacity = Math.min(1, 0.3 + this.age * 8);
  }
}
