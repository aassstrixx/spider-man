// The sense of speed and height: the air is full of seeds and glints hanging in
// the evening light, and the faster the hero moves past them the longer they smear.
// Also the dust thrown up by hard landings. Both are animated entirely on the GPU.
import {
  AdditiveBlending, BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry,
  Mesh, ShaderMaterial, Vector3, type Scene,
} from 'three';
import { rng, smoothstep } from '../core/math';
import type { Quality } from '../core/Settings';

const AIR = 320, DUST = 96;

function quad(): InstancedBufferGeometry {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

export class SpeedFX {
  private air: Mesh;
  private airGeo = quad();
  private airU = { uDir: { value: new Vector3(0, -1, 0) }, uStreak: { value: 0 }, uGlint: { value: 0 }, uTime: { value: 0 } };
  private dustStart = new InstancedBufferAttribute(new Float32Array(DUST * 4).fill(-100), 4).setUsage(DynamicDrawUsage);
  private dustVel = new InstancedBufferAttribute(new Float32Array(DUST * 4), 4).setUsage(DynamicDrawUsage);
  private dustHead = 0;
  private dustU = { uTime: { value: 0 } };
  private enabled = 1;

  constructor(scene: Scene) {
    const r = rng(91);
    const seed = new Float32Array(AIR * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = r();
    this.airGeo.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4));
    this.airGeo.instanceCount = AIR;
    this.air = new Mesh(this.airGeo, new ShaderMaterial({
      uniforms: this.airU, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `
        attribute vec4 aSeed; uniform vec3 uDir; uniform float uStreak, uGlint, uTime;
        varying float vA; varying vec2 vQ; varying vec3 vCol;
        void main(){
          const float BOX = 36.0;
          bool mote = aSeed.w > 0.72;
          // fixed in the world, wrapped around the camera
          vec3 home = aSeed.xyz * BOX + vec3(0.6, 0.15, 0.3) * uTime * (0.6 + aSeed.w);
          vec3 p = mod(home - cameraPosition, BOX) - BOX * 0.5 + cameraPosition;
          vec3 view = p - cameraPosition;
          float d = length(view);
          float len = mote ? 0.07 : mix(0.3, 4.8, uStreak) * (0.45 + aSeed.w);
          float wid = (mote ? 0.02 : 0.008) + d * 0.0007;
          vec3 dir = mote ? normalize(vec3(uDir.x, uDir.y + 0.001, uDir.z)) : uDir;
          vec3 side = normalize(cross(dir, view) + vec3(1e-4));
          vec3 w = p + dir * (position.x - 0.5) * max(len, wid * 2.0) + side * position.y * wid;
          float edge = 1.0 - smoothstep(BOX * 0.34, BOX * 0.5, d);
          float near = smoothstep(2.0, 6.0, d);
          float twinkle = mote ? 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (3.0 + aSeed.y * 5.0) + aSeed.z * 40.0), 3.0) : 1.0;
          vA = edge * near * twinkle * (mote ? uGlint * 0.9 : uStreak * uStreak * 0.26);
          vQ = vec2(position.x, position.y);
          vCol = mix(vec3(1.0, 0.72, 0.42), aSeed.y > 0.6 ? vec3(0.62, 0.78, 1.0) : vec3(1.0, 0.93, 0.86), aSeed.x);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
          if (vA < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `
        varying float vA; varying vec2 vQ; varying vec3 vCol;
        void main(){
          float soft = (1.0 - abs(vQ.y)) * sin(clamp(vQ.x, 0.0, 1.0) * 3.14159);
          gl_FragColor = vec4(vCol * vA * soft * 1.6, 1.0);
        }`,
    }));
    this.air.frustumCulled = false;
    this.air.renderOrder = 3;
    this.air.userData.noReflect = true;
    scene.add(this.air);

    const dustGeo = quad();
    dustGeo.setAttribute('aStart', this.dustStart);
    dustGeo.setAttribute('aVel', this.dustVel);
    dustGeo.instanceCount = DUST;
    const dust = new Mesh(dustGeo, new ShaderMaterial({
      uniforms: this.dustU, transparent: true, depthWrite: false,
      vertexShader: `
        attribute vec4 aStart; attribute vec4 aVel; uniform float uTime;
        varying vec2 vQ; varying float vA;
        void main(){
          float age = uTime - aStart.w;
          float u = clamp(age / 1.1, 0.0, 1.0);
          float run = (1.0 - exp(-age * 3.5)) / 3.5;
          vec3 c = aStart.xyz + aVel.xyz * run + vec3(0.0, age * 0.5, 0.0);
          vec4 mv = viewMatrix * vec4(c, 1.0);
          vQ = vec2(position.x * 2.0 - 1.0, position.y);
          mv.xy += vQ * aVel.w * (0.35 + u);
          vA = age < 0.0 || age > 1.1 ? 0.0 : (1.0 - u) * (1.0 - u) * 0.55;
          gl_Position = projectionMatrix * mv;
          if (vA <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: `
        varying vec2 vQ; varying float vA;
        void main(){
          float d = 1.0 - smoothstep(0.35, 1.0, length(vQ));
          if (d * vA < 0.004) discard;
          gl_FragColor = vec4(mix(vec3(0.3, 0.16, 0.26), vec3(0.85, 0.52, 0.38), clamp(vQ.y * 0.5 + 0.5, 0.0, 1.0)), d * vA);
          #include <colorspace_fragment>
        }`,
    }));
    dust.frustumCulled = false;
    dust.userData.noReflect = true;
    scene.add(dust);
  }

  setQuality(q: Quality) {
    this.enabled = q === 'low' ? 0 : 1;
    this.airGeo.instanceCount = q === 'high' ? AIR : AIR >> 1;
    this.air.visible = q !== 'low';
  }

  /** `velocity` of the hero; `airborne` is false on the ground and on walls */
  update(dt: number, velocity: Vector3, airborne: boolean) {
    this.airU.uTime.value += dt;
    this.dustU.uTime.value += dt;
    const speed = velocity.length();
    const streak = airborne ? smoothstep(24, 58, speed) * this.enabled : 0;
    const glint = airborne ? smoothstep(10, 30, speed) * this.enabled : 0;
    const k = 1 - Math.exp(-5 * dt);
    this.airU.uStreak.value += (streak - this.airU.uStreak.value) * k;
    this.airU.uGlint.value += (glint - this.airU.uGlint.value) * k;
    if (speed > 4) this.airU.uDir.value.lerp(velocity.clone().divideScalar(speed), 1 - Math.exp(-12 * dt)).normalize();
  }

  /** dust kicked up in uneven puffs from the point of impact */
  dust(at: Vector3, strength: number) {
    if (!this.enabled) return;
    const n = Math.round(10 + strength * 18), now = this.dustU.uTime.value;
    for (let i = 0; i < n; i++) {
      const k = this.dustHead++ % DUST;
      const a = Math.random() * Math.PI * 2, v = (0.6 + Math.random() * 6) * (0.5 + strength);
      this.dustStart.setXYZW(k, at.x + Math.cos(a) * 0.4, at.y + 0.2 + Math.random() * 0.25, at.z + Math.sin(a) * 0.4, now);
      this.dustVel.setXYZW(k, Math.cos(a) * v, Math.random() * 1.2, Math.sin(a) * v, 0.45 + Math.random() * 0.55 * (0.5 + strength));
    }
    this.dustStart.needsUpdate = this.dustVel.needsUpdate = true;
  }
}
