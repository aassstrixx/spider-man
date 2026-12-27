import {
  BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import type { Quality } from '../core/Settings';
import './atmosphere';
import { worldUniforms } from './materials';
import { GLSL_PALETTE, moodColor } from './palette';
import { lamps } from './scenery';
import { sky, skyUniform } from './sky';
import { setShade } from './sunShade';

// The hour and the weather come from sky.ts. Here they light the scene: the sun
// or the moon as key light, the sky filling the shadow side, and a painted dome
// with its clouds, its disc and the far towers along the horizon.

const SKY_FRAGMENT = `
  uniform float uTime, uFlash;
  varying vec3 vDir;
  ${GLSL_PALETTE}
  float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(nightHash(i), nightHash(i+vec2(1,0)), f.x), mix(nightHash(i+vec2(0,1)), nightHash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p = mat2(1.7, 1.2, -1.2, 1.7) * p + 7.1; a *= 0.5; } return v; }
  // a line of far wooded hills: how high it stands in this direction
  float ridge(vec3 d, float dens, float base, float range, float key){
    vec2 az = normalize(d.xz + 1e-5) * dens;
    return base + range * (fbm(az + key) - 0.35) + 0.0025 * n(az * 14.0 + key);
  }
  // cloud as a painter would block it in: flat masses with torn, brushed edges
  float cloudAt(vec2 p){
    vec2 warp = vec2(fbm(p * 1.7), fbm(p * 1.7 + 4.0)) - 0.5;
    return fbm(p + warp * 0.9) + (n(p * vec2(38.0, 13.0)) - 0.5) * 0.035;
  }
  void main(){
    vec3 d = normalize(vDir);
    vec4 w = districtW(cameraPosition.xz + d.xz * 420.0);
    // the washes of the sky are not quite level: broad strokes drag through them
    float stroke = (fbm(vec2(atan(d.z, d.x) * 2.6, d.y * 17.0)) - 0.5) * (1.0 - PHOTO);
    vec3 col = skyGradient(normalize(d + vec3(0.0, stroke * (0.07 + 0.09 * PAINTED), 0.0)), cameraPosition.xz);
    if (PAINTED > 0.0) {
      // flat patches of paint, and here and there a thin stroke dragged across them
      vec2 sky_ = vec2(atan(d.z, d.x) * 5.0, d.y * 17.0);
      float patch_ = fbm(sky_ * vec2(1.0, 1.6) + fbm(sky_ * 2.0) * 1.3);
      col *= 1.0 + (smoothstep(0.4, 0.45, patch_) + smoothstep(0.56, 0.61, patch_) - 1.0) * 0.07 * PAINTED;
      vec2 cell_ = vec2(atan(d.z, d.x) * 7.0, d.y * 16.0), id_ = floor(cell_), at_ = fract(cell_) - 0.5;
      float pick_ = nightHash(id_ + 31.0);
      if (pick_ > 0.93) {
        float slant = (nightHash(id_ + 7.0) - 0.5) * 1.3;
        float off_ = abs(at_.y - at_.x * slant) / max(fwidth(cell_.y), 1e-4);
        float along_ = 1.0 - smoothstep(0.18, 0.42, abs(at_.x));
        col = mix(col, mix(vec3(1.0, 0.86, 0.9), vec3(0.16, 0.1, 0.34), step(0.965, pick_)),
          (1.0 - smoothstep(0.5, 1.3, off_)) * along_ * 0.5 * PAINTED * (1.0 - smoothstep(0.55, 0.9, NIGHT)) * step(0.02, d.y) * step(d.y, 0.55));
      }
    }
    vec3 sun = SUNDIR;
    float md = max(dot(d, sun), 0.0), t = duskward(d);
    // stars, fewer near the glow of the streets
    vec2 sp = vec2(atan(d.z, d.x) * 230.0, d.y * 230.0);
    float sh = nightHash(floor(sp));
    float star = step(0.993, sh) * (1.0 - smoothstep(0.08, 0.34, length(fract(sp) - 0.5))) * smoothstep(0.12, 0.6, d.y);
    // (over a lit city a camera hardly finds a star)
    col += vec3(0.8, 0.86, 1.0) * star * (1.0 - 0.82 * PHOTO) * (0.3 + 0.55 * nightHash(floor(sp) + 9.0)) * (0.85 + 0.15 * sin(uTime * 2.0 + sh * 4000.0))
      * smoothstep(0.75, 1.0, NIGHT) * (1.0 - OVERCAST) * (1.0 - FOGGY);
    // the moon with its seas, or the sun as a hard disc inside two printed halos
    float moonish = smoothstep(0.75, 0.9, NIGHT);
    vec3 mr = normalize(cross(sun, vec3(0.0, 1.0, 0.0))), mu = cross(mr, sun);
    vec2 mq = vec2(dot(d, mr), dot(d, mu)) / mix(0.028, 0.021, moonish);
    float rq = length(mq), front = step(0.5, dot(d, sun));
    float disc = (1.0 - smoothstep(0.94, 1.03, rq)) * front;
    float seas = smoothstep(0.42, 0.66, fbm(mq * 2.1 + 3.0)) * moonish;
    // (a photograph has a soft glare round the sun, not printed rings)
    col += SUNCOL * front * (1.0 - moonish) * mix((1.0 - smoothstep(1.9, 2.0, rq)) * 0.2 + (1.0 - smoothstep(3.5, 3.65, rq)) * 0.08, exp(-rq * 0.9) * 0.45, PHOTO);
    col = mix(col, SUNCOL * mix(1.5, 1.15 - 0.3 * seas - 0.18 * rq * rq, moonish), disc * step(0.01, max(SUNCOL.r, SUNCOL.b)));
    // clouds: two layers, each with a shaded body and an edge lit from the sun's side
    for (int k = 1; k >= 0; k--) {
      float fk = float(k);
      float lift = d.y + 0.14 + fk * 0.12;
      vec2 cp = d.xz / lift * vec2(0.62, 1.35) * (1.0 + fk * 0.55) + vec2(uTime * (0.003 + fk * 0.002), fk * 17.0);
      float c1 = cloudAt(cp);
      // overcast closes the gaps
      float edge = 0.55 - 0.3 * OVERCAST + fk * 0.02;
      // blocked-in masses on the drawn page, soft vapour in a photograph
      float cloud = smoothstep(edge - 0.04 * PHOTO, edge + 0.035 + 0.1 * OVERCAST + 0.2 * PHOTO, c1) * smoothstep(0.015, 0.11, d.y) * (1.0 - smoothstep(0.6 + 0.4 * OVERCAST, 0.98 + 0.4 * OVERCAST, d.y));
      if (cloud <= 0.001) continue;
      // sampled a little towards the sun: where the mass thins that way, it catches light
      float toward = cloudAt(cp + normalize(sun.xz + 1e-4) * 0.085 - vec2(0.0, 0.045));
      float lit = smoothstep(0.012 - 0.04 * PHOTO, 0.05 + 0.08 * PHOTO, c1 - toward);
      float core = smoothstep(edge + 0.1, edge + 0.135 + 0.2 * PHOTO, c1);
      vec3 c = mix(uSky[16], horizonColor(w) * 0.85, (1.0 - smoothstep(0.02, 0.4, d.y)) * 0.55);
      c = mix(c, c * 0.78, core * (1.0 - lit));
      c = mix(c, uSky[17], lit * (0.85 - 0.45 * OVERCAST));
      c += SUNCOL * pow(md, 10.0) * 0.3 * (1.0 - smoothstep(edge + 0.02, edge + 0.2, c1));
      // lightning lights the cloud from inside, unevenly
      c += vec3(0.55, 0.6, 0.85) * uFlash * smoothstep(0.4, 0.8, c1 + stroke * 0.4);
      col = mix(col, c, cloud * (0.94 - fk * 0.34 + 0.06 * OVERCAST));
    }
    col += vec3(0.07, 0.085, 0.15) * uFlash * smoothstep(-0.02, 0.3, d.y);
    // banks of heaped cloud standing low all round, their tops catching the light
    vec2 round_ = normalize(d.xz + 1e-5);
    float swell = fbm(round_ * 3.2 + 11.0);
    float heap = fbm(round_ * 11.0 + vec2(uTime * 0.004, d.y * 26.0));
    float top = 0.045 + 0.17 * swell * swell + (heap - 0.5) * 0.085;
    float bank = (1.0 - smoothstep(top - 0.006, top, d.y)) * smoothstep(0.006, 0.03, d.y) * smoothstep(0.34, 0.46, swell) * (1.0 - FOGGY) * (1.0 - OVERCAST * 0.6) * (1.0 - 0.75 * PHOTO);
    if (bank > 0.001) {
      vec3 c = mix(uSky[16], horizonColor(w) * 0.9, 1.0 - smoothstep(0.02, top, d.y));
      c = mix(c, uSky[17], smoothstep(top - 0.045, top - 0.006, d.y - (heap - 0.5) * 0.04) * 0.85);
      c += SUNCOL * pow(md, 8.0) * 0.2 * smoothstep(top - 0.03, top, d.y);
      col = mix(col, c, bank * 0.85);
    }
    // the glow of a whole city lying along the horizon
    col = mix(col, horizonColor(w) * 1.1, (1.0 - smoothstep(0.0, 0.11, abs(d.y))) * 0.45);
    // beyond the far shores only hills are left, two washes of haze; the towns
    // in front of them are real geometry
    vec3 glowH = mix(hazeColor(w), horizonColor(w), 0.3 + 0.4 * t * t);
    float low = 1.0 - smoothstep(120.0, 420.0, cameraPosition.y);
    col = mix(col, mix(col, glowH * 0.86, 0.55), step(d.y, ridge(d, 5.0, 0.026, 0.05, 1.0)) * low);
    col = mix(col, glowH * mix(0.8, 0.68, NIGHT), step(d.y, ridge(d, 9.0, 0.012, 0.032, 7.0)) * low);
    // (at night the far water and streets fade into the sky's own low colour, so seen
    // from height the dome past the edge of the drawn world has to be that colour
    // too, or the lamps beyond stand on a band cut off by a straight line)
    vec3 under = mix(glowH * mix(0.8, 0.55, NIGHT), skyGradient(normalize(vec3(d.x, 0.035, d.z)), cameraPosition.xz) * 0.93,
      smoothstep(0.55, 0.95, NIGHT) * PHOTO * smoothstep(120.0, 420.0, cameraPosition.y));
    col = mix(col, under, 1.0 - smoothstep(-0.12, 0.004, d.y));
    col = mix(col, uSky[18], FOGGY * (1.0 - smoothstep(0.02, 0.55, d.y)));
    // only the sun or moon itself shines enough to bloom, not the painted clouds
    gl_FragColor = vec4(col, disc * (1.0 - OVERCAST) * (1.0 - FOGGY));
    #include <colorspace_fragment>
  }`;

/** Sky dome, lights and haze. */
export class Environment {
  private key = new DirectionalLight();
  private fill = new DirectionalLight();
  private hemi = new HemisphereLight();
  private dome: Mesh;
  private dir = new Vector3();
  private fillDir = new Vector3(0.55, 0.4, 0.73).normalize();
  private ground = new Color();
  private last = 0;

  constructor(private scene: Scene) {
    scene.fog = new Fog('#2a2c50', 90, 1700);
    this.key.castShadow = true;
    const s = this.key.shadow;
    s.camera.left = s.camera.bottom = -55;
    s.camera.right = s.camera.top = 55;
    s.camera.near = 10;
    s.camera.far = 460;
    s.bias = -0.0006;
    s.normalBias = 0.5;
    scene.add(this.key, this.key.target, this.fill, this.fill.target, this.hemi);
    this.dome = new Mesh(new SphereGeometry(1400, 32, 16), new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false,
      uniforms: { uTime: worldUniforms.uTime, uFlash: worldUniforms.uFlash, uSky: skyUniform },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: SKY_FRAGMENT,
    }));
    this.dome.renderOrder = -1;
    this.dome.frustumCulled = false;
    scene.add(this.dome);
  }

  private reach = 1700;

  setQuality(q: Quality) {
    this.key.castShadow = q !== 'low';
    // (fine enough that the edge of a shadow never shows its texels)
    const size = q === 'high' ? 4096 : 2048;
    if (this.key.shadow.mapSize.x !== size) {
      this.key.shadow.mapSize.set(size, size);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.reach = q === 'low' ? 950 : 1900;
  }

  update(focus: Vector3, camera: Vector3) {
    this.dome.position.copy(camera);
    // the hour and the weather move on with the world's own clock
    const now = worldUniforms.uTime.value;
    sky.advance(Math.min(0.25, Math.max(0, now - this.last)));
    this.last = now;
    const light = sky.light, { fall, fog: mist } = sky.air;
    worldUniforms.uRain.value = sky.wet;
    worldUniforms.uNight.value = light.night;
    for (const l of lamps) l.material.color.setScalar(l.power * (0.3 + 0.7 * light.night));
    // rain thickens the air; lightning lights everything for an instant
    const flash = worldUniforms.uFlash.value;
    const fog = this.scene.fog as Fog;
    fog.far = this.reach * 1.6 * (1 - 0.3 * fall) * (1 - 0.7 * mist);
    fog.near = 90 - 35 * fall - 55 * mist;
    this.key.color.copy(light.sun);
    this.key.intensity = light.sunI + 2.2 * flash;
    this.fill.color.copy(light.fill);
    this.fill.intensity = light.fillI;
    this.hemi.color.copy(light.hemiSky);
    this.hemi.intensity = light.hemiI * (1 + 2.2 * flash);
    this.dir.set(...light.dir);
    setShade(light.from, light.to, light.mix);
    // snap the shadow frustum to texels to stop edges crawling
    const texel = 110 / this.key.shadow.mapSize.x * 4;
    const x = Math.round(focus.x / texel) * texel, y = Math.round(focus.y / texel) * texel, z = Math.round(focus.z / texel) * texel;
    this.key.target.position.set(x, y, z);
    this.key.position.set(x, y, z).addScaledVector(this.dir, 220);
    this.fill.target.position.set(x, y, z);
    this.fill.position.set(x, y, z).addScaledVector(this.fillDir, 220);
    // the bounce light takes the colour of the district underfoot when lamps rule
    moodColor('street', focus.x, focus.z, this.ground).multiplyScalar(0.3);
    this.hemi.groundColor.copy(light.hemiGround).lerp(this.ground, light.night);
  }
}
