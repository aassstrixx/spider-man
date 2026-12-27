// Ambient occlusion from the depth buffer: the soft darkening where things meet
// the ground and in the corners of ledges, sills and doorways. Worked at half
// size and only near at hand, where it can be seen.
import { Matrix4, Vector2, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import { denoise } from './denoise';
import { buffer, draw, material } from './pass';

const shade = (samples: number) => material({
  tDepth: { value: null }, uRes: { value: new Vector2() }, uProj: { value: new Matrix4() }, uUnproject: { value: new Matrix4() },
}, `
  uniform sampler2D tDepth; uniform vec2 uRes; uniform mat4 uProj, uUnproject; varying vec2 vUv;
  vec3 at(vec2 uv){
    vec4 v = uUnproject * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
  }
  void main(){
    vec3 p = at(vUv);
    float dist = -p.z;
    float reach = 1.0 - smoothstep(70.0, 150.0, dist);
    if (reach <= 0.0) { gl_FragColor = vec4(1.0); return; }
    // the face of the surface, from whichever neighbours lie on the same one
    vec2 px = 1.0 / uRes;
    vec3 r = at(vUv + vec2(px.x, 0.0)) - p, l = p - at(vUv - vec2(px.x, 0.0));
    vec3 u = at(vUv + vec2(0.0, px.y)) - p, d = p - at(vUv - vec2(0.0, px.y));
    vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
    const float RADIUS = 1.6;
    float span = clamp(RADIUS * uProj[1][1] * 0.5 * uRes.y / dist, 4.0, 72.0);
    vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
    float turn = (cell.x * 4.0 + cell.y) / 16.0;
    float sum = 0.0;
    for (int i = 0; i < ${samples}; i++) {
      float k = (float(i) + 0.5 + turn * 0.6) / float(${samples});
      float a = float(i) * 2.39996 + turn * 6.28318;
      vec3 v = at(vUv + vec2(cos(a), sin(a)) * k * span * px) - p;
      float d2 = dot(v, v);
      sum += max(dot(v, n) - 0.012 - dist * 0.0016, 0.0) / (d2 + 0.12) * (1.0 - smoothstep(RADIUS * RADIUS, RADIUS * RADIUS * 4.0, d2));
    }
    float open = clamp(1.0 - 1.35 * sum / float(${samples}), 0.0, 1.0);
    gl_FragColor = vec4(vec3(mix(1.0, open, reach)), 1.0);
  }`);

export class Occlusion {
  private raw = buffer('nearest');
  private out = buffer('linear');
  private pass = shade(8);
  private samples = 8;

  setSamples(n: number) {
    if (n === this.samples || !n) return;
    this.samples = n;
    this.pass.dispose();
    this.pass = shade(n);
  }

  setSize(w: number, h: number) {
    this.raw.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.out.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
  }

  render(renderer: WebGLRenderer, depth: Texture, camera: PerspectiveCamera): Texture {
    const u = this.pass.uniforms;
    u.tDepth.value = depth;
    u.uRes.value.set(this.raw.width, this.raw.height);
    u.uProj.value.copy(camera.projectionMatrix);
    u.uUnproject.value.copy(camera.projectionMatrixInverse);
    draw(renderer, this.pass, this.raw);
    denoise(renderer, this.raw.texture, depth, camera.near, camera.far, this.out);
    return this.out.texture;
  }
}
