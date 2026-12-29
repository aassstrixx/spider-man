// The mirrors of the city, drawn before the picture that shows them:
//  - a planar mirror of the streets for wet asphalt, one of the river for water;
//    only one of the two is redrawn in a frame, and neither unless it can be seen;
//  - a panorama of the real surroundings for window glass, one face now and then.
import {
  CubeCamera, DataTexture, InstancedMesh, LinearFilter, Matrix4, Mesh, PerspectiveCamera, RGBAFormat, Sphere, Vector2, Vector3, Vector4,
  WebGLCubeRenderTarget, HalfFloatType, type Material, type Object3D, type Scene, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { sky } from '../world/sky';
import { buffer, draw, material } from './pass';
import type { RenderLevel } from './quality';

const black = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, RGBAFormat);
black.minFilter = black.magFilter = LinearFilter;
black.needsUpdate = true;

export const reflectUniforms = {
  uProbe: { value: black as unknown }, uProbeAt: { value: new Vector4() },
  uMirrorG: { value: black as unknown }, uMirrorW: { value: black as unknown },
  uMirrorGM: { value: new Matrix4() }, uMirrorWM: { value: new Matrix4() },
  uMirrorOn: { value: new Vector2() },
};

/** for a material's onBeforeCompile, after it has written its fragment shader */
export function useReflections(s: { uniforms: object; fragmentShader: string }) {
  Object.assign(s.uniforms, reflectUniforms);
  s.fragmentShader = '#define REFLECTIONS\n' + s.fragmentShader;
}

const kind = (o: Object3D) => ((o as Mesh).material as Material | undefined)?.customProgramCacheKey?.() ?? '';
const WATER_Y = -3;

class Mirror {
  readonly target = buffer('mip');
  readonly matrix = new Matrix4();
  private camera = new PerspectiveCamera();
  /** has it been drawn since it was last needed */
  fresh = false;

  constructor(private plane: number) {
    this.target.depthBuffer = true;
  }

  render(renderer: WebGLRenderer, scene: Scene, from: PerspectiveCamera, far: number) {
    const cam = this.camera, h = this.plane;
    const eye = new Vector3().setFromMatrixPosition(from.matrixWorld);
    const look = new Vector3(0, 0, -1).transformDirection(from.matrixWorld);
    const up = new Vector3(0, 1, 0).transformDirection(from.matrixWorld);
    cam.position.set(eye.x, 2 * h - eye.y, eye.z);
    cam.up.set(up.x, -up.y, up.z);
    cam.lookAt(eye.x + look.x, 2 * h - eye.y - look.y, eye.z + look.z);
    cam.near = from.near;
    cam.far = far * 2;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(from.projectionMatrix);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();

    // the near plane is tilted to lie in the mirror, so nothing behind it is drawn
    const normal = new Vector3(0, 1, 0).transformDirection(cam.matrixWorldInverse);
    const point = new Vector3(eye.x, h, eye.z).applyMatrix4(cam.matrixWorldInverse);
    const clip = new Vector4(normal.x, normal.y, normal.z, -point.dot(normal));
    const p = cam.projectionMatrix.elements;
    const q = new Vector4((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, cam);
    this.fresh = true;
  }
}

export class Reflections {
  private level: RenderLevel['mirror'] = null;
  private probeLevel: RenderLevel['probe'] = null;
  private ground = new Mirror(0.12);
  private water = new Mirror(WATER_Y);
  private turn = 0;
  private frame = 0;
  private w = 2;
  private h = 2;

  private cube: WebGLCubeRenderTarget | null = null;
  private cubeCamera: CubeCamera | null = null;
  private panorama = buffer('mip');
  private unwrap = material({ tCube: { value: null } }, `
    uniform samplerCube tCube; varying vec2 vUv;
    void main(){
      float a = (vUv.x - 0.5) * 6.283185, e = (vUv.y - 0.5) * 3.141593;
      vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a));
      gl_FragColor = vec4(min(textureCube(tCube, vec3(-d.x, d.y, d.z)).rgb, 6.0), 1.0);
    }`);
  private probeAt = new Vector3();
  private taking = new Vector3();
  private face = 0;
  private haveProbe = false;

  // whether any water came through the depth test lately
  private waterMesh: Mesh | null = null;
  private query: WebGLQuery | null = null;
  private asking = false;
  private counting = false;
  private waterSeen = 0;

  configure(level: RenderLevel['mirror'], probe: RenderLevel['probe']) {
    this.level = level;
    this.probeLevel = probe;
    this.ground.fresh = this.water.fresh = false;
    this.haveProbe = false;
    this.face = 0;
    this.cube?.dispose();
    this.cube = null;
    this.cubeCamera = null;
    reflectUniforms.uProbeAt.value.w = 0;
    if (probe) {
      this.cube = new WebGLCubeRenderTarget(probe.face, { type: HalfFloatType });
      this.cubeCamera = new CubeCamera(0.5, 700, this.cube);
      this.panorama.setSize(probe.width, probe.width / 2);
    }
    this.setSize(this.w, this.h);
  }

  setSize(w: number, h: number) {
    this.w = w;
    this.h = h;
    const s = this.level?.scale ?? 0.01;
    const mw = Math.max(2, Math.round(w * s)), mh = Math.max(2, Math.round(h * s));
    this.ground.target.setSize(mw, mh);
    this.water.target.setSize(mw, mh);
  }

  /** notice the river and ask, as it is drawn, whether any of it shows */
  private watch(renderer: WebGLRenderer, scene: Scene) {
    if (this.waterMesh?.parent) return;
    this.waterMesh = (scene.children.find((o) => (o as Mesh).isMesh && kind(o) === 'water') as Mesh | undefined) ?? null;
    if (!this.waterMesh) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    // drawn after everything solid, so that the count means what can be seen
    this.waterMesh.renderOrder = 1;
    this.waterMesh.onBeforeRender = () => {
      if (!this.counting || this.asking) return;
      this.query ??= gl.createQuery();
      gl.beginQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE, this.query!);
      this.asking = true;
      this.counting = false;
      this.open = true;
    };
    this.waterMesh.onAfterRender = () => {
      if (!this.open) return;
      gl.endQuery(gl.ANY_SAMPLES_PASSED_CONSERVATIVE);
      this.open = false;
    };
  }
  private open = false;
  private tick = 0;

  private poll(renderer: WebGLRenderer) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (this.asking && this.query && gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE)) {
      this.asking = false;
      if (gl.getQueryParameter(this.query, gl.QUERY_RESULT)) this.waterSeen = 30;
    }
  }

  /**
   * leave out what a mirror cannot show or need not: particles, the ground itself, small things and the far city.
   * `strewn` is how far the things set out in numbers (cars, people, trees, fittings) are still drawn, 0 for none.
   */
  private trim(scene: Scene, eye: Vector3, far: number, flat: boolean, strewn: number): Object3D[] {
    const hidden: Object3D[] = [];
    const s = new Sphere();
    const walk = (o: Object3D) => {
      if (!o.visible) return;
      const mesh = o as Mesh;
      let drop = !!o.userData.noReflect;
      if (!drop && mesh.isMesh && mesh.geometry) {
        const geo = mesh.geometry;
        const k = kind(mesh);
        if (k === 'water') drop = true;
        else if (o instanceof InstancedMesh) {
          if (!geo.boundingBox) geo.computeBoundingBox();
          if (strewn === 0) drop = true;
          else if (o.boundingSphere) {
            s.copy(o.boundingSphere).applyMatrix4(o.matrixWorld);
            const low = geo.boundingBox!.max.y - geo.boundingBox!.min.y < 0.7 && geo.type !== 'PlaneGeometry';
            drop = s.center.distanceTo(eye) - s.radius > (low ? 60 : Math.min(far, strewn));
          }
        } else if (mesh.frustumCulled) {
          if (!geo.boundingSphere) geo.computeBoundingSphere();
          s.copy(geo.boundingSphere!).applyMatrix4(o.matrixWorld);
          drop = s.center.distanceTo(eye) - s.radius > far;
          // the flat sheets of the streets lie in the mirror or under it
          if (!drop && flat && k === 'cityground') {
            if (!geo.boundingBox) geo.computeBoundingBox();
            drop = geo.boundingBox!.max.y < 0.6 && geo.boundingBox!.min.y > -0.6;
          }
        }
      }
      if (drop) { o.visible = false; hidden.push(o); return; }
      for (const c of o.children) walk(c);
    };
    for (const c of scene.children) walk(c);
    return hidden;
  }

  update(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    this.watch(renderer, scene);
    this.poll(renderer);
    const u = reflectUniforms;
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const first = this.frame++ === 0;
    const wet = Math.min(1, sky.wet * 1.35) * (1 - sky.air.snow);
    const wantGround = !!this.level && wet > 0.04 && eye.y > 0.3 && eye.y < 130;
    if (this.waterSeen > 0) this.waterSeen--;
    const wantWater = !!this.level && this.waterSeen > 0 && eye.y > WATER_Y + 0.5 && eye.y < 320;
    if (!wantGround) this.ground.fresh = false;
    if (!wantWater) this.water.fresh = false;

    // the shadow map is not drawn yet on the very first frame
    if (!first && (wantGround || wantWater || this.probeLevel)) {
      const shadows = renderer.shadowMap.autoUpdate, matrices = scene.matrixWorldAutoUpdate;
      renderer.shadowMap.autoUpdate = false;
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      u.uMirrorOn.value.set(0, 0);
      u.uMirrorG.value = u.uMirrorW.value = black;

      // a mirror every other frame is plenty: a stale one still carries the matrix it was drawn with
      this.tick ^= 1;
      const bare = (wantGround && !this.ground.fresh) || (wantWater && !this.water.fresh);
      const mirrored = (wantGround || wantWater) && (this.tick === 1 || bare);
      if (this.probeLevel) this.capture(renderer, scene, eye, mirrored);
      if (mirrored) {
        // one mirror at a time: each keeps the matrix it was drawn with until its turn comes again
        const both = wantGround && wantWater;
        const mirror = both ? (this.turn++ % 2 ? this.water : this.ground) : wantGround ? this.ground : this.water;
        const hidden = this.trim(scene, eye, this.level!.far, mirror === this.ground, 220);
        mirror.render(renderer, scene, camera, this.level!.far);
        for (const o of hidden) o.visible = true;
      }

      renderer.shadowMap.autoUpdate = shadows;
      scene.matrixWorldAutoUpdate = matrices;
    }

    u.uMirrorG.value = this.ground.fresh ? this.ground.target.texture : black;
    u.uMirrorW.value = this.water.fresh ? this.water.target.texture : black;
    u.uMirrorGM.value.copy(this.ground.matrix);
    u.uMirrorWM.value.copy(this.water.matrix);
    u.uMirrorOn.value.set(this.ground.fresh ? wet : 0, this.water.fresh ? 1 : 0);
    this.counting = !!this.level;
  }

  /** frames since a face of the panorama was last taken */
  private since = 0;

  private capture(renderer: WebGLRenderer, scene: Scene, eye: Vector3, busy: boolean) {
    const cube = this.cube!, cam = this.cubeCamera!, level = this.probeLevel!;
    // the first one, and after a jump, all at once; otherwise a face at a time
    const all = !this.haveProbe || eye.distanceTo(this.probeAt) > 90;
    // (a face waits for a frame that has no mirror to draw)
    if (!all && (++this.since < level.every || busy)) return;
    this.since = 0;
    if (cam.coordinateSystem !== renderer.coordinateSystem) {
      cam.coordinateSystem = renderer.coordinateSystem;
      cam.updateCoordinateSystem();
    }
    if (all) this.face = 0;
    const hidden = this.trim(scene, eye, 350, false, 0);
    do {
      if (this.face === 0) this.taking.set(eye.x, Math.max(eye.y, 7), eye.z);
      cam.position.copy(this.taking);
      cam.updateMatrixWorld(true);
      renderer.setRenderTarget(cube, this.face);
      renderer.clear();
      renderer.render(scene, cam.children[this.face] as PerspectiveCamera);
      this.face = (this.face + 1) % 6;
    } while (all && this.face !== 0);
    for (const o of hidden) o.visible = true;
    if (this.face === 0) {
      this.unwrap.uniforms.tCube.value = cube.texture;
      draw(renderer, this.unwrap, this.panorama);
      this.probeAt.copy(this.taking);
      this.haveProbe = true;
      reflectUniforms.uProbe.value = this.panorama.texture;
      reflectUniforms.uProbeAt.value.set(this.probeAt.x, this.probeAt.y, this.probeAt.z, 1);
    }
  }

  /** the textures and targets in use, for the cost report */
  targets(): WebGLRenderTarget[] {
    return [...(this.level ? [this.ground.target, this.water.target] : []), ...(this.probeLevel ? [this.panorama] : [])];
  }
}
