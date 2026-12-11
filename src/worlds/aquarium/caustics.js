import * as THREE from 'three';

/**
 * Animated, tileable, slightly chromatic caustics rendered into a small
 * render target every frame, then projected from above onto every lit
 * surface in the tank via a material patch. Cheap: one 512² pass per frame.
 */
const causticFrag = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec2 vUv;

vec2 hash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
// distance between nearest and 2nd nearest cell point (tileable on N grid)
float cellEdge(vec2 uv, float N, float t) {
  vec2 p = uv * N;
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 c = mod(ip + g, N);
    vec2 o = hash2(c);
    o = 0.5 + 0.38 * sin(t * (0.55 + o.yx * 0.7) + 6.2831 * o);
    vec2 r = g + o - fp;
    float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
  }
  return sqrt(f2) - sqrt(f1);
}
float caustic(vec2 uv, float t) {
  const float TAU = 6.2831853;
  // tileable warp (integer frequencies)
  vec2 w = vec2(sin(TAU * (uv.y * 2.0) + t * 0.6), cos(TAU * (uv.x * 2.0) - t * 0.5)) * 0.018;
  w += vec2(sin(TAU * (uv.x * 3.0 + uv.y) + t * 0.9), cos(TAU * (uv.y * 3.0 - uv.x) + t * 0.8)) * 0.008;
  vec2 q = uv + w;
  float a = cellEdge(q, 5.0, t * 0.9);
  float b = cellEdge(q + 0.31, 8.0, t * 1.2 + 3.0);
  float c = exp(-a * a * 70.0) + 0.55 * exp(-b * b * 120.0);
  return c;
}
void main() {
  float t = uTime;
  vec2 off = vec2(0.0022, 0.0015);
  float r = caustic(vUv + off, t);
  float g = caustic(vUv, t);
  float b = caustic(vUv - off, t);
  vec3 col = vec3(r, g, b);
  col = pow(col, vec3(1.35)) * 1.25;
  gl_FragColor = vec4(col, 1.0);
}`;

export class Caustics {
  constructor(renderer, size = 512) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(size, size, {
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      generateMipmaps: true, type: THREE.UnsignedByteType,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: causticFrag,
      depthTest: false, depthWrite: false,
    });
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    this.texture = this.target.texture;
    this._frame = 0;
  }

  update(t, everyOther = false) {
    this._frame++;
    if (everyOther && this._frame % 2) return;
    this.material.uniforms.uTime.value = t;
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.cam);
    this.renderer.setRenderTarget(prev);
  }
}

/**
 * Shared uniforms injected into every underwater material.
 */
export const waterUniforms = {
  uCausticTex: { value: null },
  uCausticStrength: { value: 1.0 },
  uCausticColor: { value: new THREE.Color(1, 1, 1) },
  uCausticScale: { value: 0.14 },
  uSurfaceY: { value: 8 },
  uTime: { value: 0 },
  uWaterTint: { value: new THREE.Color('#3aa7c4') },
  uAbsorb: { value: 0.03 },
  // light scattered by the water around a creature: tints its silhouette edge
  uRimColor: { value: new THREE.Color('#2a8fb0') },
};

/**
 * Patch a standard/physical material so it receives caustics and
 * depth-based colour absorption. Keeps everything else (shadows, PBR).
 */
export function underwater(material, { causticAmount = 1.0, sideCaustics = 0.35 } = {}) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    Object.assign(shader.uniforms, waterUniforms);
    shader.uniforms.uCausticAmount = { value: causticAmount };
    shader.uniforms.uSideCaustics = { value: sideCaustics };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 _wp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          _wp = instanceMatrix * _wp;
        #endif
        _wp = modelMatrix * _wp;
        vWPos = _wp.xyz;
        vWNormal = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        uniform sampler2D uCausticTex;
        uniform float uCausticStrength, uCausticScale, uSurfaceY, uTime, uAbsorb, uCausticAmount, uSideCaustics;
        uniform vec3 uCausticColor, uWaterTint;
        vec3 sampleCaustic(vec3 p, vec3 n) {
          float depth = max(uSurfaceY - p.y, 0.0);
          // light refracted from the surface: project along a slightly tilted sun
          vec2 base = (p.xz + vec2(0.18, 0.1) * depth) * uCausticScale;
          float blur = clamp(depth * 0.03, 0.0, 1.5);
          vec3 c1 = textureLod(uCausticTex, base, blur).rgb;
          vec3 c2 = textureLod(uCausticTex, base * 0.63 + vec2(0.37, 0.71), blur).rgb;
          vec3 c = c1 * 0.75 + c1 * c2 * 1.6;
          float up = clamp(n.y, 0.0, 1.0);
          float facing = mix(uSideCaustics, 1.0, up) * smoothstep(-0.4, 0.1, n.y);
          return c * facing * exp(-depth * 0.025);
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 cst = sampleCaustic(vWPos, normalize(vWNormal)) * uCausticStrength * uCausticAmount;
          reflectedLight.directDiffuse += diffuseColor.rgb * cst * uCausticColor;
        }`)
      .replace('#include <fog_fragment>', `
        {
          // light absorbed with water depth: reds go first
          float depth = max(uSurfaceY - vWPos.y, 0.0);
          vec3 absorb = exp(-vec3(0.9, 0.35, 0.22) * uAbsorb * depth);
          gl_FragColor.rgb *= absorb;
        }
        #include <fog_fragment>`);
  };
  material.customProgramCacheKey = () => 'underwater' + (material.userData.variant || '');
  return material;
}
