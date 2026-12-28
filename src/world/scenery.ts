// City-wide dressing that is cheap because each kind is a single instanced draw:
// lamp light cones, rooftop beacons, strings of bulbs and steam from the streets.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, ConeGeometry, DoubleSide, InstancedBufferAttribute,
  InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, ShaderMaterial, type Vector3,
  CylinderGeometry,
} from 'three';
import { GLSL_PALETTE } from './palette';
import { skyUniform, GLSL_SKY } from './sky';
import { worldUniforms } from './materials';

/** soft shafts of light hanging under the street lamps */
export function lampCones(at: { x: number; y: number; z: number }[]): InstancedMesh {
  const geo = new ConeGeometry(2.3, 5.9, 14, 1, true).translate(0, -2.95, 0);
  const mat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, forceSinglePass: true, uniforms: { uSky: skyUniform },
    vertexShader: `
      varying vec3 vW; varying vec3 vN; varying float vDown;
      void main(){
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vW = w.xyz; vN = normal; vDown = -position.y / 5.9;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      varying vec3 vW; varying vec3 vN; varying float vDown;
      ${GLSL_PALETTE}
      void main(){
        vec3 v = cameraPosition - vW;
        float dist = length(v);
        float soft = pow(abs(dot(normalize(vec3(vN.x, 0.0, vN.z)), normalize(vec3(v.x, 0.0, v.z)))), 2.0);
        float a = soft * pow(max(1.0 - vDown, 0.0), 1.5) * (1.0 - smoothstep(50.0, 170.0, dist)) * smoothstep(1.5, 6.0, dist);
        vec3 col = mix(vec3(1.0, 0.55, 0.18), streetColor(districtW(vW.xz)), 0.5);
        gl_FragColor = vec4(col * a * 0.1 * NIGHT * (1.0 + 1.4 * FOGGY), 1.0);
      }`,
  });
  const mesh = new InstancedMesh(geo, mat, at.length);
  const m = new Matrix4();
  at.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  mesh.computeBoundingSphere();
  // each lamp stands on its own thin mast, so none hangs in the air
  const masts = new InstancedMesh(new CylinderGeometry(0.05, 0.08, 1.6, 5).translate(0, -0.95, 0), new MeshBasicMaterial({ color: '#15131c' }), at.length);
  at.forEach((p, i) => masts.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  masts.computeBoundingSphere();
  mesh.add(masts);
  return mesh;
}

/** bulbs that have to be turned down in daylight, with their full strength */
export const lamps: { material: MeshBasicMaterial; power: number }[] = [];

/** small glowing bulbs; `colors` may give each its own */
export function bulbs(at: Vector3[], radius: number, color: string, power = 3, colors?: string[]): InstancedMesh {
  const material = new MeshBasicMaterial({ color: new Color(power, power, power), toneMapped: false });
  lamps.push({ material, power });
  const mesh = new InstancedMesh(new OctahedronGeometry(radius, 0), material, at.length);
  const m = new Matrix4(), c = new Color();
  at.forEach((p, i) => {
    mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
    mesh.setColorAt(i, c.set(colors?.[i] ?? color));
  });
  mesh.computeBoundingSphere();
  return mesh;
}

/** red aircraft warning lights that breathe on the tallest roofs */
export function beacons(at: { x: number; y: number; z: number }[]): InstancedMesh {
  const geo = new OctahedronGeometry(0.22, 0);
  const mat = new ShaderMaterial({
    uniforms: { uTime: worldUniforms.uTime },
    vertexShader: `
      uniform float uTime; varying float vOn;
      void main(){
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vOn = pow(0.5 + 0.5 * sin(uTime * 2.2 + w.x * 0.07 + w.z * 0.11), 6.0);
        vec4 mv = viewMatrix * w;
        mv.xyz += normalize(position) * min(-mv.z * 0.0008, 0.5);   // never smaller than a few pixels
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: 'varying float vOn; void main(){ gl_FragColor = vec4(vec3(1.0, 0.04, 0.09) * (0.3 + 1.7 * vOn), 1.0); }',
  });
  const mesh = new InstancedMesh(geo, mat, at.length);
  const m = new Matrix4();
  at.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
  mesh.computeBoundingSphere();
  return mesh;
}

/** steam rolling out of manholes: a few soft puffs per vent, animated on the GPU */
export function steam(vents: { x: number; z: number }[], puffs = 6): Mesh {
  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new Float32Array(vents.length * puffs * 3);
  vents.forEach((v, i) => {
    for (let k = 0; k < puffs; k++) data.set([v.x, v.z, (k + (i * 0.37) % 1) / puffs], (i * puffs + k) * 3);
  });
  geo.setAttribute('aPuff', new InstancedBufferAttribute(data, 3));
  geo.instanceCount = vents.length * puffs;
  const mat = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: worldUniforms.uTime, uSky: skyUniform },
    vertexShader: `
      attribute vec3 aPuff; uniform float uTime; varying vec2 vQ; varying float vAge; varying float vDist; varying vec3 vCol;
      ${GLSL_PALETTE}
      void main(){
        float age = fract(uTime * 0.17 + aPuff.z);
        vec3 c = vec3(aPuff.x + sin(age * 3.0 + aPuff.z * 40.0) * 0.5 + age * age * 2.0, 0.2 + age * 6.5, aPuff.y);
        vec4 mv = viewMatrix * vec4(c, 1.0);
        float size = 0.45 + age * 2.3;
        mv.xy += position.xy * size;
        vQ = position.xy; vAge = age; vDist = -mv.z;
        vec4 w = districtW(c.xz);
        vCol = mix(streetColor(w), vec3(0.75, 0.8, 1.0), 0.45 + 0.4 * age);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vQ; varying float vAge; varying float vDist; varying vec3 vCol;
      ${GLSL_SKY}
      void main(){
        float d = 1.0 - smoothstep(0.2, 1.0, length(vQ));
        float a = d * sin(vAge * 3.1416) * 0.14 * (1.0 - smoothstep(80.0, 220.0, vDist)) * smoothstep(2.0, 8.0, vDist);
        if (a < 0.003) discard;
        gl_FragColor = vec4(mix(vec3(0.7, 0.72, 0.78), vCol * 0.55, NIGHT), a);
      }`,
  });
  const mesh = new Mesh(geo as unknown as BufferGeometry, mat);
  mesh.frustumCulled = false;
  return mesh;
}
