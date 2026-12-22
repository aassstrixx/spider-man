import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Quality } from '../core/Settings';
import './atmosphere';
import { worldUniforms } from './materials';
import { GLSL_PALETTE, GLSL_SUN, LIGHT, SKY, moodColor, vec3 } from './palette';

// The game always takes place at sunset. A low apricot sun rakes the city as the
// key light, the blue evening sky fills the shadow side, and the street throws
// each district's own colour back up.

/** Sky dome, lights and haze. */
export class Environment {
  private sun = new DirectionalLight(LIGHT.key, LIGHT.keyIntensity);
  private fill = new DirectionalLight(LIGHT.fill, LIGHT.fillIntensity);
  private hemi = new HemisphereLight(LIGHT.hemiSky, '#a0584a', LIGHT.hemiIntensity);
  private sky: Mesh;
  private dir = new Vector3(...LIGHT.keyDir).normalize();
  private fillDir = new Vector3(...LIGHT.fillDir).normalize();
  private ground = new Color();

  constructor(private scene: Scene) {
    scene.fog = new Fog('#8a5a8c', 90, 1550);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.camera.left = s.camera.bottom = -55;
    s.camera.right = s.camera.top = 55;
    s.camera.near = 10;
    s.camera.far = 460;
    s.bias = -0.0006;
    s.normalBias = 0.5;
    scene.add(this.sun, this.sun.target, this.fill, this.fill.target, this.hemi);
    // lamps and windows are only just coming on
    worldUniforms.uNight.value = 0.45;
    this.sky = new Mesh(new SphereGeometry(1400, 32, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { uTime: worldUniforms.uTime },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: `
        uniform float uTime;
        varying vec3 vDir;
        ${GLSL_PALETTE}
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(nightHash(i), nightHash(i+vec2(1,0)), f.x), mix(nightHash(i+vec2(0,1)), nightHash(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p = p * 2.13 + 7.1; a *= 0.5; } return v; }
        // one ring of distant towers: mask in .a, colour in .rgb
        vec4 ring(vec3 d, float dens, float base, float range, float key, vec4 w){
          float az = atan(d.z, d.x) * dens;
          float c = floor(az), x = fract(az);
          float r = nightHash(vec2(c, key)), r2 = nightHash(vec2(c, key + 7.0));
          float top = base + range * r * r;
          float half_ = 0.34 + 0.16 * r2;
          float body = step(abs(x - 0.5), half_) * step(d.y, top);
          // setbacks and the odd needle
          body = max(body, step(abs(x - 0.5), half_ * 0.55) * step(d.y, top + 0.012 + 0.02 * r2));
          body = max(body, step(abs(x - 0.5), 0.035) * step(d.y, top + 0.075) * step(0.82, r2));
          body = max(body, step(d.y, base * 0.55));
          vec2 cell = vec2(floor(x * 6.0) + c * 11.0, floor(d.y * 190.0));
          float on = step(0.91, nightHash(cell + key)) * step(abs(fract(x * 6.0) - 0.5), 0.26) * step(abs(fract(d.y * 190.0) - 0.5), 0.3) * step(abs(x - 0.5), half_ - 0.05);
          vec3 lamp = mix(streetColor(w), accentColor(w), step(0.62, nightHash(cell + 3.0)));
          return vec4(lamp * on, body);
        }
        void main(){
          vec3 d = normalize(vDir);
          vec4 w = districtW(cameraPosition.xz + d.xz * 420.0);
          vec3 col = skyGradient(d, cameraPosition.xz);
          vec3 sun = ${GLSL_SUN};
          float md = max(dot(d, sun), 0.0), t = sunward(d);
          // the sun itself: a big soft disc sliced by thin bars of cloud as it sinks
          float disc = smoothstep(0.99855, 0.99885, md);
          float bars = 1.0 - smoothstep(0.55, 0.9, sin(d.y * 330.0 + 1.5)) * smoothstep(sun.y + 0.012, sun.y - 0.05, d.y);
          // a few early stars high up, away from the sun
          vec2 sp = vec2(atan(d.z, d.x) * 230.0, d.y * 230.0);
          float sh = nightHash(floor(sp));
          float star = step(0.996, sh) * (1.0 - smoothstep(0.08, 0.34, length(fract(sp) - 0.5))) * smoothstep(0.5, 0.8, d.y) * (1.0 - t);
          col += vec3(0.8, 0.86, 1.0) * star * (0.5 + 0.3 * sin(uTime * 2.0 + sh * 4000.0));
          col = mix(col, ${vec3(SKY.sun)} * 1.2, disc * bars);
          // two layers of painted cloud: bellies lit rose and gold, tops in blue shade
          for (int k = 0; k < 2; k++) {
            float fk = float(k);
            vec2 cp = d.xz / (d.y + 0.16 + fk * 0.1) * vec2(0.7, 1.55) * (1.0 + fk * 0.6) + vec2(uTime * (0.004 + fk * 0.003), fk * 17.0);
            vec2 warp = vec2(fbm(cp * 1.7), fbm(cp * 1.7 + 4.0)) - 0.5;
            float c1 = fbm(cp + warp * 0.9);
            float cloud = smoothstep(0.5, 0.63, c1) * smoothstep(0.02, 0.13, d.y) * (1.0 - smoothstep(0.6, 0.95, d.y));
            if (cloud <= 0.001) continue;
            vec2 toSun = normalize(sun.xz - d.xz + 1e-4) * 0.12;
            float lit = clamp((c1 - fbm(cp + warp * 0.9 + toSun)) * 5.0 + 0.15, 0.0, 1.0);
            float belly = clamp((fbm(cp * 0.92 + warp * 0.9) - c1) * 4.0 + 0.6, 0.0, 1.0);
            vec3 shade = mix(${vec3('#4a3a86')}, ${vec3('#8a4a8c')}, t * 0.7 + fk * 0.2);
            vec3 glowC = mix(${vec3('#ff7a9c')}, ${vec3('#ffb25a')}, t);
            vec3 c = mix(shade, glowC, belly * (0.35 + 0.65 * t) * (1.0 - smoothstep(0.3, 0.75, d.y)));
            c += ${vec3('#ffd690')} * lit * (0.15 + 0.85 * pow(md, 4.0));
            col = mix(col, c, cloud * (0.9 - fk * 0.3));
          }
          // glow lying along the horizon
          col = mix(col, horizonColor(w) * 1.1, (1.0 - smoothstep(0.0, 0.1, abs(d.y))) * 0.4 * t);
          // the rest of the city, far beyond the streets one can reach: two tones of haze
          vec3 glowH = mix(hazeColor(w), horizonColor(w), t * t);
          vec4 back = ring(d, 52.0, 0.016, 0.075, 1.0, w);
          col = mix(col, mix(col, glowH * 0.62, 0.6) + back.rgb * 0.2, back.a);
          vec4 front = ring(d, 34.0, 0.006, 0.048, 5.0, w);
          col = mix(col, mix(${vec3('#2a1a50')}, glowH, 0.34) + front.rgb * 0.35, front.a);
          col = mix(col, glowH * 0.6, 1.0 - smoothstep(-0.12, 0.004, d.y));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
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
    (this.scene.fog as Fog).far = q === 'low' ? 850 : 1550;
  }

  update(focus: Vector3, camera: Vector3) {
    this.sky.position.copy(camera);
    // snap the shadow frustum to texels to stop edges crawling
    const texel = 110 / this.sun.shadow.mapSize.x * 4;
    const x = Math.round(focus.x / texel) * texel, y = Math.round(focus.y / texel) * texel, z = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(x, y, z);
    this.sun.position.set(x, y, z).addScaledVector(this.dir, 220);
    this.fill.target.position.set(x, y, z);
    this.fill.position.set(x, y, z).addScaledVector(this.fillDir, 220);
    // the bounce light takes the colour of the district underfoot
    this.hemi.groundColor.copy(moodColor('street', focus.x, focus.z, this.ground)).multiplyScalar(0.34);
  }
}
