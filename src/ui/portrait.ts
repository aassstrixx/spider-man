// Pictures of the hero for the loading screen and the move guide, taken from the
// game's own model at start-up, so that they follow every change made to him.
import {
  Color, DirectionalLight, HemisphereLight, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { BONE_NAMES, Character } from '../character/CharacterModel';

export interface Pose {
  /** clip to hold, and how far through it (0..1) */
  clip: string; at: number;
  /** where the camera stands, in radians round the figure and up from level */
  yaw: number; pitch?: number;
  /** tip the whole figure, for swings and dives */
  lean?: number;
}

export const POSES = {
  swing: { clip: 'line_arch', at: 0.5, yaw: 1.25, lean: 0.5 },
  crawl: { clip: 'crawl', at: 0.3, yaw: 2.7, pitch: 0.25 },
  dive: { clip: 'dive', at: 0.5, yaw: 1.4, lean: 0.9 },
  strike: { clip: 'kick', at: 0.45, yaw: 1.1 },
  trick: { clip: 'star', at: 0.5, yaw: 0.25 },
  camo: { clip: 'guard', at: 0.3, yaw: 0.55 },
} satisfies Record<string, Pose>;

export type PoseName = keyof typeof POSES;
export type Portraits = Partial<Record<PoseName, string>> & {
  /** where the upper hand is in the swinging picture, as fractions of its width and height */
  hand?: [number, number];
};

export function takePortraits(renderer: WebGLRenderer, size = 512): Portraits {
  const out: Portraits = {};
  const target = new WebGLRenderTarget(size, size, { samples: 4, colorSpace: SRGBColorSpace });
  const scene = new Scene(), camera = new PerspectiveCamera(30, 1, 0.1, 50);
  const key = new DirectionalLight('#ffd2a0', 2.6), rim = new DirectionalLight('#6fd8ff', 2.2);
  scene.add(new HemisphereLight('#9a8cff', '#c0583c', 1.5), key, rim);
  const clear = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(size * size * 4);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  let hero: Character | null = null;
  try {
    hero = new Character('hero');
    scene.add(hero.root);
    for (const [name, pose] of Object.entries(POSES) as [PoseName, Pose][]) {
      if (!ctx || !hero.has(pose.clip)) continue;
      hero.play(pose.clip, { fade: 0, restart: true, once: true });
      hero.update(Math.max(1e-3, hero.duration(pose.clip) * pose.at));
      hero.root.rotation.set(pose.lean ?? 0, 0, 0);
      hero.root.updateMatrixWorld(true);
      // frame the figure by where its bones are now
      const points = BONE_NAMES.filter((b) => hero!.bones.has(b)).map((b) => hero!.worldPos(b));
      const low = points.reduce((a, b) => a.min(b), new Vector3(Infinity, Infinity, Infinity));
      const high = points.reduce((a, b) => a.max(b), new Vector3(-Infinity, -Infinity, -Infinity));
      const mid = low.clone().add(high).multiplyScalar(0.5);
      const radius = Math.max(...points.map((p) => p.distanceTo(mid))) + 0.22;
      const dist = radius / Math.sin((camera.fov * Math.PI) / 360) * 0.92;
      const pitch = pose.pitch ?? 0.05;
      camera.position.set(Math.sin(pose.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(pose.yaw) * Math.cos(pitch)).multiplyScalar(dist).add(mid);
      camera.lookAt(mid);
      key.position.copy(camera.position).add(new Vector3(2, 3, 1));
      rim.position.set(-camera.position.x, 2, -camera.position.z);
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
      const image = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) image.data.set(pixels.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      ctx.putImageData(image, 0, 0);
      out[name] = canvas.toDataURL('image/png');
      if (name === 'swing') {
        camera.updateMatrixWorld();
        const hands = ['handL', 'handR'].map((b) => hero!.worldPos(b).project(camera));
        const top = hands[0].y > hands[1].y ? hands[0] : hands[1];
        out.hand = [top.x * 0.5 + 0.5, 0.5 - top.y * 0.5];
      }
    }
  } catch (e) {
    console.warn('portraits unavailable', e);
  } finally {
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, alpha);
    hero?.dispose(scene);
    target.dispose();
  }
  return out;
}
