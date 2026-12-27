// Which lamps and screens glow in the air about the camera. They are read off
// what the city has actually put in the scene, so that whoever builds the streets
// need not tell the renderer anything: street lamps are the instanced light cones
// of scenery.ts, screens the instanced faces of screens.ts.
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferAttribute, type ConeGeometry, type Object3D, type Scene, type ShaderMaterial } from 'three';

export interface AirLight {
  at: Vector3;
  color: Color;
  /** metres its haze reaches */
  reach: number;
  /** a lamp under a shade lights only what lies below it */
  cone: boolean;
  weight: number;
}

const LAMP = new Color('#ffb45a');
/** a street lamp: how far its haze reaches and how strong it is */
const LAMP_REACH = 12, LAMP_WEIGHT = 1.7;

/** a tiny copy of the screens' sheet, to take the average colour of an advert from */
const sheets = new WeakMap<object, { data: Uint8ClampedArray; w: number; h: number; scale: number }>();
function sheet(image: HTMLCanvasElement) {
  let s = sheets.get(image);
  if (!s) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = Math.max(1, Math.round((image.height * 256) / image.width));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0, c.width, c.height);
    s = { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height, scale: 256 / image.width };
    sheets.set(image, s);
  }
  return s;
}

/** where each kind of advert lies on the sheet, in its pixels (see screens.ts) */
function tile(kind: number, i: number): [number, number, number, number] {
  if (kind === 0) return [(i % 8) * 512, Math.floor(i / 8) * 256, 512, 256];
  if (kind === 1) return [i * 256, 1280, 256, 512];
  if (kind === 4) return [(i % 8) * 512, 2048 + Math.floor(i / 8) * 512, 512, 512];
  return [0, 1792, 2048, 128];
}

function average(image: HTMLCanvasElement, kind: number, index: number, out: Color): Color {
  const s = sheet(image), [x, y, w, h] = tile(kind, index);
  let r = 0, g = 0, b = 0, n = 0;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const px = Math.min(s.w - 1, Math.floor((x + (w * (i + 0.5)) / 4) * s.scale)), py = Math.min(s.h - 1, Math.floor((y + (h * (j + 0.5)) / 4) * s.scale));
    const k = (py * s.w + px) * 4;
    r += s.data[k]; g += s.data[k + 1]; b += s.data[k + 2]; n++;
  }
  return out.setRGB(r / n / 255, g / n / 255, b / n / 255, 'srgb');
}

const cache = new WeakMap<InstancedMesh, AirLight[]>();

function read(mesh: InstancedMesh): AirLight[] {
  const geo = mesh.geometry;
  const show = geo.getAttribute('aShow') as BufferAttribute | undefined;
  const cone = geo.type === 'ConeGeometry' && Math.abs((geo as ConeGeometry).parameters.height - 5.9) < 0.1;
  if (!show && !cone) return [];
  const out: AirLight[] = [];
  const m = new Matrix4(), q = new Quaternion(), scale = new Vector3();
  const image = show ? ((mesh.material as ShaderMaterial).uniforms.map?.value?.image as HTMLCanvasElement | undefined) : undefined;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    m.premultiply(mesh.matrixWorld);
    const at = new Vector3();
    m.decompose(at, q, scale);
    if (cone) out.push({ at, color: LAMP, reach: LAMP_REACH, cone: true, weight: LAMP_WEIGHT });
    else {
      const area = scale.x * scale.y;
      if (area < 6) continue;
      // the glow hangs a little way out from the face
      at.add(new Vector3(0, 0, Math.min(4, 1 + scale.x * 0.12)).applyQuaternion(q));
      const color = image ? average(image, Math.round(show!.getX(i)), Math.round(show!.getY(i)), new Color()) : new Color('#a0b0ff');
      out.push({ at, color, reach: Math.min(34, 8 + Math.sqrt(area) * 1.6), cone: false, weight: Math.min(3, Math.sqrt(area) / 6) });
    }
  }
  return out;
}

export class Lights {
  private all: AirLight[] = [];
  private since = Infinity;

  /** the `count` lights that matter most to this view */
  pick(scene: Scene, eye: Vector3, forward: Vector3, count: number): AirLight[] {
    // the streets come and go slowly, so looking now and then is enough
    if (++this.since > 30) {
      this.since = 0;
      this.all = [];
      const walk = (o: Object3D) => {
        if (!o.visible) return;
        if (o instanceof InstancedMesh) {
          let list = cache.get(o);
          if (!list) cache.set(o, (list = read(o)));
          for (const l of list) this.all.push(l);
        }
        for (const c of o.children) walk(c);
      };
      walk(scene);
    }
    const scored: [number, AirLight][] = [];
    const d = new Vector3();
    for (const l of this.all) {
      d.copy(l.at).sub(eye);
      const dist = d.length();
      if (dist > 140 || d.dot(forward) < -l.reach) continue;
      scored.push([(l.weight * l.reach) / (dist * dist + 400), l]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, count).map((s) => s[1]);
  }
}
