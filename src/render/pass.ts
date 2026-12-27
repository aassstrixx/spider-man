// The little machinery every full-screen pass shares.
import {
  HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, Scene,
  ShaderMaterial, WebGLRenderTarget, type IUniform, type WebGLRenderer,
} from 'three';

export const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const scene = new Scene();
const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
let quad: Mesh | null = null;

export function material(uniforms: Record<string, IUniform>, fragmentShader: string): ShaderMaterial {
  return new ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false });
}

export function draw(renderer: WebGLRenderer, mat: ShaderMaterial, out: WebGLRenderTarget | null) {
  if (!quad) {
    quad = new Mesh(new PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    scene.add(quad);
  }
  quad.material = mat;
  renderer.setRenderTarget(out);
  renderer.render(scene, camera);
}

/** an HDR colour target without depth */
export function buffer(filter: 'linear' | 'nearest' | 'mip' = 'linear'): WebGLRenderTarget {
  const t = new WebGLRenderTarget(2, 2, {
    type: HalfFloatType, depthBuffer: false,
    magFilter: filter === 'nearest' ? NearestFilter : LinearFilter,
    minFilter: filter === 'nearest' ? NearestFilter : filter === 'mip' ? LinearMipmapLinearFilter : LinearFilter,
    generateMipmaps: filter === 'mip',
  });
  return t;
}
