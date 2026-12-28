// What falls from the sky: rain streaks or snow round the camera, splashes on
// whatever lies underneath, and lightning with its thunder to follow. Which of
// these is under way comes from sky.ts; the wet or snowy look of the surfaces is
// in the materials.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, MeshBasicMaterial, ShaderMaterial, Vector3, type Scene,
} from 'three';
import type { Physics } from '../physics/Physics';
import { worldUniforms } from './materials';
import { sky, skyUniform, GLSL_SKY } from './sky';

/** what the rest of the game may want to know about the weather around the hero */
export const weather = {
  /** 0 in the open, 1 under a roof or a deck */
  cover: 0,
  /** metres from the hero down to whatever is underneath */
  height: 0,
  speed: 0,
  /** thunder still on its way: seconds until it is heard, and how loud */
  thunder: [] as { wait: number; level: number }[],
};

const DROPS = 7000;
const SPLASHES = 260;
const LIFE = 0.34;
const FLAKES = 6000;

/** slow flakes in the same kind of box, drifting and tumbling */
function snowfall() {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(Array.from({ length: FLAKES * 4 }, () => Math.random())), 4));
  const mesh = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
    uniforms: { uTime: worldUniforms.uTime, uSky: skyUniform },
    vertexShader: `
      uniform float uTime; attribute vec4 aSeed; varying float vA; varying vec2 vQ;
      ${GLSL_SKY}
      void main() {
        vec3 size = vec3(44.0, 30.0, 44.0);
        vec3 fall = vec3(0.9, -1.6 - aSeed.w * 1.3, 0.4);
        vec3 drift = vec3(sin(uTime * (0.6 + aSeed.w) + aSeed.x * 30.0), 0.0, cos(uTime * (0.5 + aSeed.w) + aSeed.z * 30.0)) * 0.7;
        vec3 p = mod(aSeed.xyz * size + fall * uTime + drift - cameraPosition + size * 0.5, size) - size * 0.5 + cameraPosition;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        float r = max(0.012 + 0.03 * fract(aSeed.w * 9.1), d * 0.0014);
        mv.xy += position.xy * r;
        vQ = position.xy;
        vA = smoothstep(0.8, 2.5, d) * (1.0 - smoothstep(14.0, 24.0, d)) * SNOW;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vA; varying vec2 vQ;
      void main() {
        float a = vA * (1.0 - smoothstep(0.55, 1.0, length(vQ)));
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(0.82, 0.87, 0.98), a * 0.85);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return { mesh, geo };
}

/** falling streaks in a box that travels with the camera */
function streaks() {
  const geo = new InstancedBufferGeometry();
  // x is across the streak (-1..1), y along it (0..1)
  geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(Array.from({ length: DROPS * 4 }, () => Math.random())), 4));
  const uniforms = { uTime: worldUniforms.uTime, uSky: skyUniform, uFlash: worldUniforms.uFlash, uVel: { value: new Vector3() }, uCover: { value: 0 } };
  const mesh = new Mesh(geo, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, forceSinglePass: true,
    vertexShader: `
      uniform float uTime, uCover; uniform vec3 uVel; attribute vec4 aSeed; varying float vA; varying vec2 vQ;
      ${GLSL_SKY}
      void main() {
        vec3 size = vec3(34.0, 26.0, 34.0);
        vec3 fall = vec3(1.7, -17.0 - aSeed.w * 6.0, 0.9);
        vec3 p = mod(aSeed.xyz * size + fall * uTime - cameraPosition + size * 0.5, size) - size * 0.5 + cameraPosition;
        // drawn along the way the drop seems to move, which at speed is mostly towards us
        vec3 seen = fall - uVel * 0.55;
        float len = clamp(length(seen) * 0.028, 0.3, 1.5) * (0.7 + 0.6 * fract(aSeed.w * 7.3));
        vec3 dir = normalize(seen);
        vec3 toCam = cameraPosition - p;
        float d = length(toCam);
        vec3 side = normalize(cross(dir, toCam));
        float wide = max(0.0035, d * 0.00085);
        vec3 w = p + side * position.x * wide - dir * position.y * len;
        vA = smoothstep(1.4, 4.0, d) * (1.0 - smoothstep(9.0, 17.0, d)) * FALL;
        vA *= 1.0 - uCover * (1.0 - smoothstep(6.0, 14.0, d));
        vQ = position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: `
      uniform float uFlash; varying float vA; varying vec2 vQ;
      ${GLSL_SKY}
      void main() {
        float a = vA * (1.0 - abs(vQ.x)) * sin(3.14159 * clamp(vQ.y, 0.0, 1.0));
        gl_FragColor = vec4(mix(vec3(0.62, 0.68, 0.8), vec3(0.3, 0.37, 0.56), NIGHT) * (1.0 + uFlash * 2.0), a * 0.62);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  // how fast the camera itself is going
  const last = new Vector3(), now = new Vector3();
  let at = 0;
  mesh.onBeforeRender = (_r, _s, camera) => {
    const t = worldUniforms.uTime.value, dt = t - at;
    if (dt <= 0) return;
    now.copy(camera.position).sub(last).divideScalar(dt);
    if (now.length() > 90 || dt > 0.25) now.set(0, 0, 0);
    uniforms.uVel.value.lerp(now, 0.2);
    last.copy(camera.position);
    at = t;
  };
  return { mesh, geo, uniforms };
}

/** a ring spreading on the ground and a few droplets jumping out of it */
function splashes() {
  const geo = new InstancedBufferGeometry();
  // two quads: one lying flat for the ring, one upright for the droplets
  const flat = [-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, -1, 1, 0, 1, -1, 0, 1];
  const up = [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0];
  geo.setAttribute('position', new BufferAttribute(new Float32Array([...flat, ...up]), 3));
  geo.setAttribute('aKind', new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]), 1));
  const at = new InstancedBufferAttribute(new Float32Array(SPLASHES * 4).fill(-100), 4);
  at.setUsage(DynamicDrawUsage);
  geo.setAttribute('aAt', at);
  const mesh = new Mesh(geo, new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, forceSinglePass: true,
    uniforms: { uTime: worldUniforms.uTime, uSky: skyUniform },
    vertexShader: `
      uniform float uTime; attribute vec4 aAt; attribute float aKind; varying vec2 vQ; varying float vKind, vAge, vSeed;
      void main() {
        float age = (uTime - aAt.w) / ${LIFE.toFixed(2)};
        vAge = age; vKind = aKind; vSeed = fract(aAt.x * 7.31 + aAt.z * 3.17);
        vec3 w = aAt.xyz;
        float d = distance(cameraPosition, w);
        if (aKind < 0.5) {
          float r = (0.05 + 0.2 * age) * (0.7 + 0.6 * vSeed);
          w += vec3(position.x * r, 0.015, position.z * r);
          vQ = position.xz;
        } else {
          vec3 side = normalize(vec3(cameraPosition.z - w.z, 0.0, w.x - cameraPosition.x));
          w += side * position.x * 0.16 + vec3(0.0, position.y * 0.2, 0.0);
          vQ = position.xy;
        }
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        if (age < 0.0 || age > 1.0 || d > 45.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vQ; varying float vKind, vAge, vSeed;
      ${GLSL_SKY}
      void main() {
        float a;
        if (vKind < 0.5) {
          float r = length(vQ);
          a = smoothstep(0.55, 0.78, r) * (1.0 - smoothstep(0.82, 1.0, r)) * 0.55;
        } else {
          a = 0.0;
          for (int i = 0; i < 4; i++) {
            float fi = float(i);
            float x = (fract(vSeed * (3.0 + fi * 2.7)) - 0.5) * 1.8 * vAge;
            float y = (0.35 + 0.6 * fract(vSeed * (5.0 + fi * 1.9))) * 4.0 * vAge * (1.0 - vAge);
            a = max(a, 1.0 - smoothstep(0.05, 0.12, length((vQ - vec2(x, y)) * vec2(1.0, 0.8))));
          }
        }
        gl_FragColor = vec4(mix(vec3(0.7, 0.76, 0.86), vec3(0.45, 0.55, 0.8), NIGHT), a * (1.0 - vAge) * FALL * 0.7);
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return { mesh, geo, at };
}

/** a jagged stroke from cloud to skyline with a couple of forks, facing `toward` */
function boltGeometry(from: Vector3, height: number, toward: Vector3): BufferGeometry {
  const side = new Vector3(toward.z - from.z, 0, from.x - toward.x).normalize();
  const pos: number[] = [];
  const stroke = (start: Vector3, fallen: number, width: number, steps: number) => {
    let p = start.clone();
    for (let i = 0; i < steps; i++) {
      const n = p.clone().addScaledVector(side, (Math.random() - 0.5) * fallen * 0.16).add(new Vector3(0, -fallen / steps, 0));
      const w = width * (1 - (i / steps) * 0.7), w2 = width * (1 - ((i + 1) / steps) * 0.7);
      const a = p.clone().addScaledVector(side, -w), b = p.clone().addScaledVector(side, w);
      const c = n.clone().addScaledVector(side, w2), d = n.clone().addScaledVector(side, -w2);
      for (const v of [a, b, c, a, c, d]) pos.push(v.x, v.y, v.z);
      if (width > 1 && Math.random() < 0.18) stroke(n, fallen * 0.3, width * 0.4, 5);
      p = n;
    }
  };
  stroke(from, height, 1.7, 18);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  return g;
}

export class Rain {
  private drops = streaks();
  private flakes = snowfall();
  private hits = splashes();
  private bolt = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: '#dfe6ff', transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false, blending: AdditiveBlending, toneMapped: false }));
  private slot = 0;
  private probe = 0;
  private cover = 0;
  private next = 6;
  private since = 10;
  private last = new Vector3();

  constructor(scene: Scene, private physics: Physics) {
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    // drops and splashes are not worth a place in the mirrors
    for (const o of [this.drops.mesh, this.flakes.mesh, this.hits.mesh]) o.userData.noReflect = true;
    scene.add(this.drops.mesh, this.flakes.mesh, this.hits.mesh, this.bolt);
  }

  /** `detail` is the streaming radius, which stands for the graphics quality */
  update(dt: number, focus: Vector3, detail: number) {
    const u = worldUniforms;
    const { fall: amount, snow, storm } = sky.air;
    const share = detail < 200 ? 0.3 : detail < 300 ? 0.6 : 1;
    this.drops.geo.instanceCount = Math.round(DROPS * share);
    this.hits.geo.instanceCount = Math.round(SPLASHES * share);
    this.flakes.geo.instanceCount = Math.round(FLAKES * share);
    this.drops.mesh.visible = this.hits.mesh.visible = amount > 0.001;
    this.flakes.mesh.visible = snow > 0.001;
    if (dt > 0) {
      const v = focus.distanceTo(this.last) / dt;
      weather.speed = v > 150 ? 0 : weather.speed + (v - weather.speed) * Math.min(1, dt * 5);
    }
    this.last.copy(focus);

    // is there a roof overhead, and how far down is the ground?
    this.probe -= dt;
    if (this.probe <= 0) {
      this.probe = 0.2;
      const head = focus.clone().add(new Vector3(0, 2.2, 0));
      this.cover = this.physics.raycast(head, new Vector3(0, 1, 0), 40) ? 1 : 0;
      const floor = this.physics.raycast(focus.clone().add(new Vector3(0, 0.5, 0)), new Vector3(0, -1, 0), 300);
      weather.height = floor ? Math.max(0, floor.distance - 0.5) : 300;
    }
    weather.cover += (this.cover - weather.cover) * Math.min(1, dt * 4);
    this.drops.uniforms.uCover.value = weather.cover;

    // drop new splashes onto whatever is really there: road, roof, car or awning
    if (amount > 0.001 && dt > 0) {
      const count = this.hits.geo.instanceCount;
      const fresh = Math.min(count, Math.ceil((count * Math.min(dt, 0.05)) / LIFE));
      const from = new Vector3(), down = new Vector3(0, -1, 0);
      for (let i = 0; i < fresh; i++) {
        this.slot = (this.slot + 1) % count;
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() ** 0.8 * 26;
        from.set(focus.x + Math.sin(a) * r, focus.y + 12, focus.z + Math.cos(a) * r);
        const hit = this.physics.raycast(from, down, 45);
        if (hit && hit.distance > 0.1) this.hits.at.setXYZW(this.slot, hit.point.x, hit.point.y, hit.point.z, u.uTime.value);
        // over the river there is nothing to hit but the water
        else if (!hit && Math.abs(from.x) < 70 && focus.y < 30) this.hits.at.setXYZW(this.slot, from.x, -3, from.z, u.uTime.value);
      }
      this.hits.at.needsUpdate = true;
    }

    // lightning: two quick flickers, and the thunder after however far it was
    this.next -= dt;
    this.since += dt;
    if (amount > 0.6 && this.next <= 0) {
      this.next = storm > 0.5 ? 5 + Math.random() * 12 : 30 + Math.random() * 40;
      this.since = 0;
      const a = Math.random() * Math.PI * 2, far = 600 + Math.random() * 450;
      const top = new Vector3(focus.x + Math.sin(a) * far, 430 + Math.random() * 120, focus.z + Math.cos(a) * far);
      this.bolt.geometry.dispose();
      this.bolt.geometry = boltGeometry(top, top.y - 60, focus);
      weather.thunder.push({ wait: far / 340, level: 1.3 - far / 1300 });
      if (weather.thunder.length > 3) weather.thunder.shift();
    }
    const t = this.since;
    const flicker = t < 0.09 ? 1 : t < 0.17 ? 0.15 : t < 0.26 ? 0.75 : t < 0.8 ? 0.75 * Math.exp(-(t - 0.26) * 7) : 0;
    u.uFlash.value = flicker * amount;
    this.bolt.visible = flicker > 0.12;
    (this.bolt.material as MeshBasicMaterial).opacity = flicker;
  }
}
