import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PlaneGeometry, Scene, ShaderMaterial,
  SphereGeometry, Vector3,
} from 'three';
import type { Quality } from '../core/Settings';
import { worldUniforms } from './materials';

// The game always takes place at night: moonlight, violet street bounce, navy haze.
const NIGHT = {
  moon: '#9fb6ff', moonIntensity: 1.35, moonDir: [-0.35, 0.56, -0.62] as const,
  sky: '#040a22', horizon: '#35407f', glow: '#8a4f9e',
  hemiSky: '#7488e0', hemiGround: '#5a3466', hemiIntensity: 1.15, fog: '#1d2555',
};

/** Sky dome, sun, fog and the time-of-day blend. */
export class Environment {
  private sun = new DirectionalLight(NIGHT.moon, NIGHT.moonIntensity);
  private hemi = new HemisphereLight(NIGHT.hemiSky, NIGHT.hemiGround, NIGHT.hemiIntensity);
  private sky: Mesh;
  private dir = new Vector3(...NIGHT.moonDir).normalize();
  private uniforms = {
    uTop: { value: new Color(NIGHT.sky) }, uHorizon: { value: new Color(NIGHT.horizon) }, uGlow: { value: new Color(NIGHT.glow) },
    uMoonDir: { value: this.dir }, uTime: worldUniforms.uTime,
  };

  constructor(private scene: Scene) {
    scene.fog = new Fog(NIGHT.fog, 170, 1100);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.camera.left = s.camera.bottom = -55;
    s.camera.right = s.camera.top = 55;
    s.camera.near = 10;
    s.camera.far = 420;
    s.bias = -0.0004;
    s.normalBias = 0.35;
    scene.add(this.sun, this.sun.target, this.hemi);
    worldUniforms.uNight.value = 1;
    worldUniforms.uSky.value.set(NIGHT.horizon).lerp(new Color(NIGHT.hemiSky), 0.5);
    this.sky = new Mesh(new SphereGeometry(1400, 32, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, uniforms: this.uniforms,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uMoonDir; uniform float uTime;
        varying vec3 vDir;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p = p * 2.13 + 7.1; a *= 0.5; } return v; }
        void main(){
          vec3 d = normalize(vDir);
          float y = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 0.6, pow(y, 0.75)));
          // the moon: a soft disc with darker seas and a wide halo
          vec3 moon = normalize(uMoonDir);
          float md = max(dot(d, moon), 0.0);
          float disc = smoothstep(0.99935, 0.99955, md);
          vec3 face = vec3(0.92, 0.93, 1.0) * (0.78 + 0.3 * fbm(d.xy * 140.0));
          col += vec3(0.35, 0.42, 0.75) * (pow(md, 300.0) * 0.55 + pow(md, 12.0) * 0.16);
          // two layers of brushed clouds with silver edges near the moon
          vec2 cp = d.xz / (d.y + 0.16) * vec2(1.0, 1.9) + vec2(uTime * 0.004, 0.0);
          float c1 = fbm(cp * 1.25);
          float cloud = smoothstep(0.5, 0.76, c1) * smoothstep(0.015, 0.14, d.y);
          float lit = clamp((c1 - fbm(cp * 1.25 + moon.xz * 0.16)) * 4.0 + 0.4, 0.0, 1.0);
          vec3 shade = mix(uTop, uHorizon, 0.55) * 0.75;
          vec3 bright = mix(uHorizon, vec3(0.62, 0.68, 0.95), 0.35 + 0.45 * pow(md, 8.0));
          vec2 sp = vec2(atan(d.z, d.x) * 240.0, d.y * 240.0);
          float star = step(0.9955, h(floor(sp))) * step(length(fract(sp) - 0.5), 0.28) * step(0.05, d.y);
          col += star * (0.5 + 0.5 * sin(uTime * 2.0 + h(floor(sp) + 3.0) * 40.0)) * (1.0 - cloud);
          col = mix(col, face, disc);
          col = mix(col, mix(shade, bright, lit), cloud * 0.8 * (1.0 - disc * 0.6));
          // light pollution over the city
          col = mix(col, uGlow, (1.0 - smoothstep(0.0, 0.2, abs(d.y))) * 0.5 * (0.6 + 0.4 * fbm(d.xz * 3.0)));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.renderOrder = -1;
    scene.add(this.sky);
  }

  setQuality(q: Quality) {
    this.sun.castShadow = q !== 'low';
    const size = q === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    (this.scene.fog as Fog).far = q === 'low' ? 700 : 1150;
  }

  update(focus: Vector3, camera: Vector3) {
    this.sky.position.copy(camera);
    // snap the shadow frustum to texels to stop edges crawling
    const texel = 110 / this.sun.shadow.mapSize.x * 4;
    const x = Math.round(focus.x / texel) * texel, y = Math.round(focus.y / texel) * texel, z = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x, y, z).addScaledVector(this.dir, 220);
  }

}

export { PlaneGeometry };
