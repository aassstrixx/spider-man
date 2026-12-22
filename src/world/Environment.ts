import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Quality } from '../core/Settings';
import './atmosphere';
import { worldUniforms } from './materials';
import { GLSL_MOON, GLSL_PALETTE, LIGHT, SKY, moodColor, vec3 } from './palette';

// The game takes place at night, just after dusk. A high moon is the key light,
// the deep blue sky fills the shadow side, and the lamps of the street throw a
// warm light back up.

/** Sky dome, lights and haze. */
export class Environment {
  private moon = new DirectionalLight(LIGHT.key, LIGHT.keyIntensity);
  private fill = new DirectionalLight(LIGHT.fill, LIGHT.fillIntensity);
  private hemi = new HemisphereLight(LIGHT.hemiSky, LIGHT.hemiGround, LIGHT.hemiIntensity);
  private sky: Mesh;
  private dir = new Vector3(...LIGHT.keyDir).normalize();
  private fillDir = new Vector3(...LIGHT.fillDir).normalize();
  private ground = new Color();

  constructor(private scene: Scene) {
    scene.fog = new Fog('#2a2c50', 90, 1700);
    this.moon.castShadow = true;
    const s = this.moon.shadow;
    s.camera.left = s.camera.bottom = -55;
    s.camera.right = s.camera.top = 55;
    s.camera.near = 10;
    s.camera.far = 460;
    s.bias = -0.0006;
    s.normalBias = 0.5;
    scene.add(this.moon, this.moon.target, this.fill, this.fill.target, this.hemi);
    worldUniforms.uNight.value = 1;
    this.sky = new Mesh(new SphereGeometry(1400, 32, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { uTime: worldUniforms.uTime, uRain: worldUniforms.uRain, uFlash: worldUniforms.uFlash },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: `
        uniform float uTime, uRain, uFlash;
        varying vec3 vDir;
        ${GLSL_PALETTE}
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(nightHash(i), nightHash(i+vec2(1,0)), f.x), mix(nightHash(i+vec2(0,1)), nightHash(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p = p * 2.13 + 7.1; a *= 0.5; } return v; }
        // one ring of distant towers: mask in .a, its lit windows in .rgb
        vec4 ring(vec3 d, float dens, float base, float range, float key){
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
          float on = step(0.84, nightHash(cell + key)) * step(abs(fract(x * 6.0) - 0.5), 0.26) * step(abs(fract(d.y * 190.0) - 0.5), 0.3) * step(abs(x - 0.5), half_ - 0.05);
          // they stand on the horizon and not below it, and seen from high up they
          // would only float, so they give way to the real city there
          body *= step(-0.003, d.y) * (1.0 - smoothstep(70.0, 190.0, cameraPosition.y));
          return vec4(windowLight(nightHash(cell + 3.0)) * on * body, body);
        }
        void main(){
          vec3 d = normalize(vDir);
          vec4 w = districtW(cameraPosition.xz + d.xz * 420.0);
          vec3 col = skyGradient(d, cameraPosition.xz);
          vec3 moon = ${GLSL_MOON};
          float md = max(dot(d, moon), 0.0), t = duskward(d);
          // stars, fewer near the glow of the streets
          vec2 sp = vec2(atan(d.z, d.x) * 230.0, d.y * 230.0);
          float sh = nightHash(floor(sp));
          float star = step(0.993, sh) * (1.0 - smoothstep(0.08, 0.34, length(fract(sp) - 0.5))) * smoothstep(0.12, 0.6, d.y);
          col += vec3(0.8, 0.86, 1.0) * star * (0.3 + 0.55 * nightHash(floor(sp) + 9.0)) * (0.85 + 0.15 * sin(uTime * 2.0 + sh * 4000.0)) * (1.0 - uRain);
          // the moon with its seas
          vec3 mr = normalize(cross(moon, vec3(0.0, 1.0, 0.0))), mu = cross(mr, moon);
          vec2 mq = vec2(dot(d, mr), dot(d, mu)) / 0.021;
          float disc = (1.0 - smoothstep(0.94, 1.03, length(mq))) * step(0.5, dot(d, moon));
          float seas = smoothstep(0.42, 0.66, fbm(mq * 2.1 + 3.0));
          col = mix(col, ${vec3(SKY.moon)} * (1.15 - 0.3 * seas - 0.18 * dot(mq, mq)), disc * (1.0 - 0.8 * uRain));
          // thin cloud: its belly picks up the glow of the city, its edge the moon
          for (int k = 0; k < 2; k++) {
            float fk = float(k);
            vec2 cp = d.xz / (d.y + 0.16 + fk * 0.1) * vec2(0.7, 1.55) * (1.0 + fk * 0.6) + vec2(uTime * (0.003 + fk * 0.002), fk * 17.0);
            vec2 warp = vec2(fbm(cp * 1.7), fbm(cp * 1.7 + 4.0)) - 0.5;
            float c1 = fbm(cp + warp * 0.9);
            // in the rain the gaps close up into an overcast
            float cloud = smoothstep(0.53 - 0.22 * uRain, 0.72 - 0.2 * uRain, c1) * smoothstep(0.02, 0.13, d.y) * (1.0 - smoothstep(0.55 + 0.4 * uRain, 0.95 + 0.4 * uRain, d.y));
            if (cloud <= 0.001) continue;
            vec3 c = mix(${vec3('#24127a')}, horizonColor(w) * 0.9, (1.0 - smoothstep(0.02, 0.4, d.y)) * 0.8);
            c += vec3(0.16, 0.2, 0.34) * pow(md, 8.0) * (1.0 - smoothstep(0.55, 0.8, c1));
            // lightning lights the cloud from inside, unevenly
            c += vec3(0.5, 0.55, 0.8) * uFlash * smoothstep(0.45, 0.85, c1 + warp.x * 0.4);
            col = mix(col, c, cloud * (0.72 - fk * 0.25 + 0.2 * uRain));
          }
          col += vec3(0.07, 0.085, 0.15) * uFlash * smoothstep(-0.02, 0.3, d.y);
          // the glow of a whole city lying along the horizon
          col = mix(col, horizonColor(w) * 1.15, (1.0 - smoothstep(0.0, 0.11, abs(d.y))) * 0.45);
          // and the rest of it, far beyond the streets one can reach: two tones of haze
          vec3 glowH = mix(hazeColor(w), horizonColor(w), 0.3 + 0.4 * t * t);
          vec4 back = ring(d, 52.0, 0.016, 0.075, 1.0);
          col = mix(col, mix(col, glowH * 0.55, 0.65) + back.rgb * 0.16, back.a);
          vec4 front = ring(d, 34.0, 0.006, 0.048, 5.0);
          col = mix(col, mix(${vec3('#080a18')}, glowH, 0.3) + front.rgb * 0.34, front.a);
          col = mix(col, glowH * 0.55, 1.0 - smoothstep(-0.12, 0.004, d.y));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    scene.add(this.sky);
  }

  private reach = 1700;

  setQuality(q: Quality) {
    this.moon.castShadow = q !== 'low';
    const size = q === 'high' ? 2048 : 1024;
    if (this.moon.shadow.mapSize.x !== size) {
      this.moon.shadow.mapSize.set(size, size);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    this.reach = q === 'low' ? 950 : 1700;
  }

  update(focus: Vector3, camera: Vector3) {
    this.sky.position.copy(camera);
    // rain thickens the air; lightning lights everything for an instant
    const rain = worldUniforms.uRain.value, flash = worldUniforms.uFlash.value;
    const fog = this.scene.fog as Fog;
    fog.far = this.reach * (1 - 0.36 * rain);
    fog.near = 90 - 35 * rain;
    this.hemi.intensity = LIGHT.hemiIntensity * (1 + 2.2 * flash);
    this.moon.intensity = LIGHT.keyIntensity * (1 - 0.3 * rain) + 2.2 * flash;
    // snap the shadow frustum to texels to stop edges crawling
    const texel = 110 / this.moon.shadow.mapSize.x * 4;
    const x = Math.round(focus.x / texel) * texel, y = Math.round(focus.y / texel) * texel, z = Math.round(focus.z / texel) * texel;
    this.moon.target.position.set(x, y, z);
    this.moon.position.set(x, y, z).addScaledVector(this.dir, 220);
    this.fill.target.position.set(x, y, z);
    this.fill.position.set(x, y, z).addScaledVector(this.fillDir, 220);
    // the bounce light takes the colour of the district underfoot
    this.hemi.groundColor.copy(moodColor('street', focus.x, focus.z, this.ground)).multiplyScalar(0.3);
  }
}
