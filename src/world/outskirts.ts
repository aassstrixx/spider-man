// Past the boundary the city simply carries on: the same streets, blocks of the
// same towers, thinning only far out in the haze. None of it can be visited, so
// it is drawn as plain windowed shafts. Where the two meet a low concrete line
// stands across the streets, and a veil of dots shows as one comes near.
import {
  AdditiveBlending, DoubleSide, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type Material, type Scene,
} from 'three';
import { rng } from '../core/math';
import { BANK_IN, BOUNDARY, FAR_QUAY, HALF_X, HALF_Z, LAND_Z, OUT_N, OUT_X, PITCH, RIVER_HALF, overWater, playEdge, type Box } from './layout';
import { worldUniforms } from './materials';
import { box, cyl, paint } from './vehicles';

const TINTS = ['#8e4a3c', '#a86a48', '#c89a6a', '#d8c4a0', '#6a7488', '#7a96a8', '#9a7a8a', '#a89c90', '#5a6a86', '#c8b090'];
const STYLES = [1, 2, 3, 4, 6, 7, 9, 13, 15, 0, 14, 12, 5];

/** the towers beyond the boundary, in patches that can be culled on their own */
export function farCity(): Box[][] {
  const r = rng(131), chunks = new Map<string, Box[]>();
  const cols = Math.floor((OUT_X - RIVER_HALF) / PITCH), rows = Math.floor((LAND_Z - OUT_N) / PITCH);
  for (const side of [-1, 1]) for (let col = 0; col < cols; col++) for (let row = 0; row < rows; row++) {
    const cx = side * (RIVER_HALF + PITCH * col + PITCH / 2), cz = -HALF_Z + PITCH * (row - (rows - Math.round((HALF_Z * 2) / PITCH))) + PITCH / 2;
    if (Math.abs(cx) < HALF_X && cz > -HALF_Z) continue;   // the part one can visit
    if (cz > LAND_Z - 46 || cz < OUT_N + 30) continue;
    // the rail yard
    if (cx < -HALF_X - 40 && cx > -HALF_X - 250 && cz > 410 && cz < 1100) continue;
    const beyond = Math.max(Math.abs(cx) - HALF_X, -HALF_Z - cz) / (OUT_X - HALF_X);
    const thin = Math.min(1, Math.max(0, (beyond - 0.35) / 0.65));
    const key = `${Math.floor(cx / 640)},${Math.floor(cz / 640)}`;
    const list = chunks.get(key) ?? chunks.set(key, []).get(key)!;
    // a few of the other centres that rise above the general roofline
    const lift = 1 + 0.9 * Math.max(0, Math.sin(cx * 0.0046) * Math.sin(cz * 0.0061));
    const alongX = r() < 0.5, plots: [number, number][] = beyond > 0.6 ? [[-1, 0], [1, 0]] : [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const [i, j] of plots) {
      if (r() < 0.04 + thin * 0.35) continue;
      const x = cx + (alongX ? i : j) * 15 + (r() - 0.5) * 3, z = cz + (alongX ? j : i) * 15 + (r() - 0.5) * 3;
      const h = (r() < 0.05 ? 150 + r() * 90 : 34 + r() * r() * 110) * lift * (1 - thin * 0.66);
      const w = 22 + r() * 7, d = plots.length === 2 ? 40 + r() * 16 : 22 + r() * 7, color = TINTS[(r() * TINTS.length) | 0];
      const style = STYLES[(r() * STYLES.length) | 0], seed = r();
      list.push({ x, z, y0: 0, w: alongX || plots.length > 2 ? w : d, d: alongX || plots.length > 2 ? d : w, h, style, color, seed });
      // setbacks and crowns, so the skyline is not all flat tops
      if (h > 60 && r() < 0.6) {
        list.push({ x, z, y0: h - 0.2, w: w * 0.68, d: w * 0.68, h: h * (0.1 + r() * 0.2), style, color, seed: r(), flood: r() < 0.06 });
        if (r() < 0.25) list.push({ x, z, y0: h * 1.1, w: 2, d: 2, h: 10 + r() * 24, style: 11, color: '#c8c4c0', seed: r() });
      }
    }
  }
  return [...chunks.values()];
}

/** the line one cannot cross: barriers on the ground, and a veil that shows itself near the hero */
export function boundary(scene: Scene, propMat: Material) {
  const sides = BOUNDARY.map(([x, z], i) => {
    const [x1, z1] = BOUNDARY[(i + 1) % BOUNDARY.length];
    return [x, z, x1, z1] as [number, number, number, number];
  });

  const uniforms = { uTime: worldUniforms.uTime, uHero: { value: new Vector3() } };
  const material = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `
      uniform float uTime; uniform vec3 uHero; varying vec3 vW;
      void main(){
        float near = 1.0 - smoothstep(8.0, 42.0, distance(vW, uHero));
        if (near <= 0.0) discard;
        // printed dots on a slow drift, larger where the hero is closest
        vec2 p = vec2(vW.x + vW.z, vW.y - uTime * 0.8) / 2.2;
        p.x += 0.5 * mod(floor(p.y), 2.0);
        float dot_ = 1.0 - smoothstep(0.12 + 0.2 * near, 0.17 + 0.2 * near, length(fract(p) - 0.5));
        float band = smoothstep(0.97, 1.0, sin(vW.y * 0.13 - uTime * 1.3));
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.78) * (dot_ * 0.13 + band * 0.05) * near * near, 1.0);
      }`,
  });
  const posts: { x: number; z: number; rot: number }[] = [], buoys: { x: number; z: number }[] = [];
  for (const [x0, z0, x1, z1] of sides) {
    const len = Math.hypot(x1 - x0, z1 - z0), turn = Math.atan2(-(z1 - z0), x1 - x0);
    const veil = new Mesh(new PlaneGeometry(len, 420), material);
    veil.position.set((x0 + x1) / 2, 208, (z0 + z1) / 2);
    veil.rotation.y = turn;
    veil.renderOrder = 6;
    scene.add(veil);
    // concrete and lamps where the line runs on land, buoys where it crosses water
    for (let u = 3; u < len; u += 7) {
      const x = x0 + ((x1 - x0) * u) / len, z = z0 + ((z1 - z0) * u) / len;
      const quay = Math.abs(z - FAR_QUAY) < 1 || (Math.abs(Math.abs(x) - BANK_IN) < 1 && z < -HALF_Z);
      if (!quay && !overWater(x, z)) posts.push({ x, z, rot: turn });
      else if (!quay && (u / 7) % 4 < 1) buoys.push({ x, z });
    }
  }
  const barrier = paint([[box(3.6, 0.85, 0.5, 0, 0.42, 0), '#a8a49c'], [box(3.6, 0.2, 0.62, 0, 0.1, 0), '#8a867e'],
    ...[-1.2, 0, 1.2].map((x) => [box(0.6, 0.22, 0.54, x, 0.62, 0), '#e87a1c'] as [ReturnType<typeof box>, string]),
    [box(0.16, 0.16, 0.16, 0, 0.95, 0), '#ffb040', 2.4]]);
  const rail = new InstancedMesh(barrier, propMat, posts.length);
  const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), one = new Vector3(1, 1, 1), p = new Vector3();
  posts.forEach((b, i) => rail.setMatrixAt(i, m.compose(p.set(b.x, 0, b.z), q.setFromAxisAngle(up, b.rot), one)));
  rail.computeBoundingSphere();
  scene.add(rail);
  const buoy = paint([[cyl(1.3, 1.6, 1.1, 0, -2.6, 0, 10), '#e87a1c'], [cyl(0.9, 1.1, 0.5, 0, -1.8, 0, 10), '#f4ecdc'], [cyl(0.14, 0.2, 2.4, 0, -0.4, 0, 6), '#2a2e38'], [box(0.45, 0.45, 0.45, 0, 1, 0), '#ffb040', 2.6]]);
  const floats = new InstancedMesh(buoy, propMat, buoys.length);
  buoys.forEach((b, i) => floats.setMatrixAt(i, m.compose(p.set(b.x, 0, b.z), q.identity(), one)));
  floats.computeBoundingSphere();
  scene.add(floats);
  return {
    update(focus: Vector3) {
      uniforms.uHero.value.copy(focus);
      // nothing to draw while far from every side
      material.visible = playEdge(focus.x, focus.z).d < 60;
    },
  };
}
