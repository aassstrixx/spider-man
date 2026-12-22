import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PlaneGeometry, Scene, ShaderMaterial,
  SphereGeometry, Vector3,
} from 'three';
import type { Quality, TimeOfDay } from '../core/Settings';
import { damp } from '../core/math';
import { worldUniforms } from './materials';

interface Preset {
  sun: string; sunI: number; dir: [number, number, number]; sky: string; horizon: string; hemiSky: string;
  hemiGround: string; hemiI: number; fog: string; night: number;
}
const PRESETS: Record<Exclude<TimeOfDay, 'auto'>, Preset> = {
  dawn: { sun: '#ffc4a0', sunI: 2.0, dir: [0.9, 0.35, -0.3], sky: '#5868b8', horizon: '#ffb3a1', hemiSky: '#c9c0ff', hemiGround: '#6a4a68', hemiI: 1.35, fog: '#d8a6b4', night: 0.3 },
  day: { sun: '#fff4dc', sunI: 2.5, dir: [0.45, 0.85, 0.3], sky: '#2f7fd6', horizon: '#bfe6f0', hemiSky: '#cfe8ff', hemiGround: '#7a6a72', hemiI: 1.5, fog: '#aacbe0', night: 0.0 },
  sunset: { sun: '#ff9b5e', sunI: 2.5, dir: [-0.75, 0.32, 0.45], sky: '#3b2a7e', horizon: '#ff7a6b', hemiSky: '#b39bff', hemiGround: '#6e3f5c', hemiI: 1.3, fog: '#b9637f', night: 0.45 },
  night: { sun: '#8fa8ff', sunI: 0.95, dir: [-0.3, 0.75, -0.45], sky: '#070a24', horizon: '#3a2a6e', hemiSky: '#6f7cd8', hemiGround: '#3a2250', hemiI: 1.05, fog: '#231d4e', night: 1.0 },
};
const CYCLE: Exclude<TimeOfDay, 'auto'>[] = ['dawn', 'day', 'sunset', 'night'];

/** Sky dome, sun, fog and the time-of-day blend. */
export class Environment {
  private sun = new DirectionalLight('#ffffff', 2);
  private hemi = new HemisphereLight('#ffffff', '#444444', 1.3);
  private sky: Mesh;
  private uniforms = {
    uTop: { value: new Color() }, uHorizon: { value: new Color() }, uSunDir: { value: new Vector3() },
    uSunColor: { value: new Color() }, uNight: worldUniforms.uNight, uTime: worldUniforms.uTime,
  };
  private current: Preset = { ...PRESETS.sunset };
  private auto = 2;
  private dir = new Vector3(...PRESETS.sunset.dir);
  mode: TimeOfDay = 'sunset';

  constructor(private scene: Scene) {
    scene.fog = new Fog('#b9637f', 140, 900);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.camera.left = s.camera.bottom = -55;
    s.camera.right = s.camera.top = 55;
    s.camera.near = 10;
    s.camera.far = 420;
    s.bias = -0.0004;
    s.normalBias = 0.35;
    scene.add(this.sun, this.sun.target, this.hemi);
    this.sky = new Mesh(new SphereGeometry(1400, 32, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: this.uniforms,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uNight; uniform float uTime;
        varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec3 d = normalize(vDir);
          float y = max(d.y, 0.0);
          // posterised gradient, like layered ink
          float t = pow(y, 0.55);
          t = mix(t, floor(t * 7.0 + 0.5) / 7.0, 0.55);
          vec3 col = mix(uHorizon, uTop, t);
          float sd = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * (smoothstep(0.9992, 0.9995, sd) * 1.2 + pow(sd, 24.0) * 0.35);
          vec2 cp = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.006, 0.0);
          float cloud = n(cp) * 0.55 + n(cp * 2.7) * 0.3 + n(cp * 7.0) * 0.15;
          cloud = smoothstep(0.52, 0.62, cloud) * smoothstep(0.02, 0.2, d.y);
          col = mix(col, mix(uHorizon, uSunColor, 0.5) * (1.0 - uNight * 0.55), cloud * 0.7);
          vec2 sp = vec2(atan(d.z, d.x) * 220.0, d.y * 220.0);
          float star = step(0.9965, h(floor(sp))) * step(length(fract(sp) - 0.5), 0.28);
          col += star * uNight * uNight * step(0.05, d.y) * 0.9 * (1.0 - cloud);
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.renderOrder = -1;
    scene.add(this.sky);
    this.apply(1);
  }

  setQuality(q: Quality) {
    this.sun.castShadow = q !== 'low';
    const size = q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    (this.scene.fog as Fog).far = q === 'low' ? 650 : 1000;
  }

  private target(): Preset {
    return PRESETS[this.mode === 'auto' ? CYCLE[this.auto % CYCLE.length] : this.mode];
  }
  private autoClock = 0;

  private apply(k: number) {
    const t = this.target(), c = this.current;
    const col = new Color(), to = new Color();
    for (const key of ['sun', 'sky', 'horizon', 'hemiSky', 'hemiGround', 'fog'] as const) c[key] = `#${col.set(c[key]).lerp(to.set(t[key]), k).getHexString()}`;
    // hex rounding would stall a slow blend, so snap once close
    if (k > 0.5) Object.assign(c, { sun: t.sun, sky: t.sky, horizon: t.horizon, hemiSky: t.hemiSky, hemiGround: t.hemiGround, fog: t.fog });
    c.sunI += (t.sunI - c.sunI) * k;
    c.hemiI += (t.hemiI - c.hemiI) * k;
    c.night += (t.night - c.night) * k;
    this.dir.lerp(new Vector3(...t.dir), k).normalize();
    this.sun.color.set(c.sun);
    this.sun.intensity = c.sunI;
    this.hemi.color.set(c.hemiSky);
    this.hemi.groundColor.set(c.hemiGround);
    this.hemi.intensity = c.hemiI;
    (this.scene.fog as Fog).color.set(c.fog);
    this.uniforms.uTop.value.set(c.sky);
    this.uniforms.uHorizon.value.set(c.horizon);
    this.uniforms.uSunDir.value.copy(this.dir);
    this.uniforms.uSunColor.value.set(c.sun);
    worldUniforms.uNight.value = c.night;
    worldUniforms.uSky.value.set(c.horizon).lerp(new Color(c.hemiSky), 0.5);
  }

  update(dt: number, focus: Vector3, camera: Vector3) {
    if (this.mode === 'auto') {
      this.autoClock += dt;
      if (this.autoClock > 75) { this.autoClock = 0; this.auto++; }
    }
    this.apply(Math.min(0.45, damp(0.9, dt)));
    this.sky.position.copy(camera);
    // snap the shadow frustum to texels to stop edges crawling
    const texel = 110 / this.sun.shadow.mapSize.x * 4;
    const x = Math.round(focus.x / texel) * texel, y = Math.round(focus.y / texel) * texel, z = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x, y, z).addScaledVector(this.dir, 220);
  }

  jumpTo(mode: TimeOfDay) { this.mode = mode; this.apply(1); }
}

export { PlaneGeometry };
