import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * PostFX — the "camera" look shared by every world.
 *
 *   scene ─► HDR target (half-float, MSAA, depth)
 *         ─► bloom (adds glow back into the HDR target)
 *         ─► soft copy (¼ res, blurred) for depth of field
 *         ─► final: lens (chromatic fringe, vignette) + DOF + filmic tone map
 *                   + colour grade + dither ─► screen
 *
 * A world tunes the look through `engine.post.grade` (all optional):
 *   contrast, saturation, vignette, vignetteColor, aberration, grain,
 *   lift / gamma / gain (THREE.Color, per channel), tint,
 *   dof: { focus, range, far, amount }   (world units from the glass)
 * Exposure follows renderer.toneMappingExposure so worlds keep working
 * the same with or without post.
 */

const finalFrag = /* glsl */ `
precision highp float;
uniform sampler2D tColor, tBlur, tDepth;
uniform vec2 uRes;
uniform float uExposure, uContrast, uSaturation, uVignette, uAberration, uGrain, uTime, uSharpen;
uniform float uNear, uFar, uEyeZ, uFocus, uRange, uFarBlur, uDof;
uniform vec3 uLift, uGamma, uGain, uTint, uVigColor;
varying vec2 vUv;

// ACES fitted (S. Hill), the same curve three uses, in a form we can grade after
vec3 RRTAndODTFit(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
vec3 aces(vec3 c){
  const mat3 IN = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777);
  const mat3 OUT = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
  c = IN * c; c = RRTAndODTFit(c); c = OUT * c; return clamp(c, 0.0, 1.0);
}
vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
// FXAA (lite): when the scene buffer has no MSAA (iPhones at medium), smooth
// stair-stepped edges along their direction. Luma is compressed first since
// the buffer is HDR. ~9 taps, only does real work on edges.
float lumaC(vec3 c){ float l = dot(c, vec3(0.299, 0.587, 0.114)); return l / (1.0 + l); }
vec3 fxaa(vec2 uv, vec2 px, vec3 rgbM){
  vec3 rgbNW = texture2D(tColor, uv + vec2(-1.0, -1.0) * px).rgb, rgbNE = texture2D(tColor, uv + vec2(1.0, -1.0) * px).rgb;
  vec3 rgbSW = texture2D(tColor, uv + vec2(-1.0, 1.0) * px).rgb, rgbSE = texture2D(tColor, uv + vec2(1.0, 1.0) * px).rgb;
  float lNW = lumaC(rgbNW), lNE = lumaC(rgbNE), lSW = lumaC(rgbSW), lSE = lumaC(rgbSE), lM = lumaC(rgbM);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE))), lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.0312, lMax * 0.125)) return rgbM;
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -8.0, 8.0) * px;
  vec3 a = 0.5 * (texture2D(tColor, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tColor, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture2D(tColor, uv - dir * 0.5).rgb + texture2D(tColor, uv + dir * 0.5).rgb);
  float lB = lumaC(b);
  return (lB < lMin || lB > lMax) ? a : b;
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }

float viewDist(float d){
  // perspective depth → distance along the view axis → distance behind the glass
  float z = (uNear * uFar) / ((uFar - uNear) * d - uFar);
  return -z - uEyeZ;
}

void main(){
  vec2 uv = vUv;
  vec2 d = uv - 0.5;
  float r2 = dot(d, d);

  // lens: a touch of chromatic fringing toward the edges
  vec2 ca = d * vec2(1.0, 0.35) * r2 * uAberration;
  vec3 col;
  col.r = texture2D(tColor, uv - ca).r;
  col.g = texture2D(tColor, uv).g;
  col.b = texture2D(tColor, uv + ca).b;
  #ifdef USE_FXAA
  col = fxaa(uv, 1.0 / uRes, col);
  #endif

  // sharpening (contrast-adaptive, 4 taps): recovers crispness lost to the
  // lower render resolution phones need, clamped to the local range so edges
  // don't ring. Nearly free, so the whole scene reads as higher definition.
  if (uSharpen > 0.0) {
    vec2 px = 1.0 / uRes;
    vec3 n1 = texture2D(tColor, uv + vec2(px.x, 0.0)).rgb, n2 = texture2D(tColor, uv - vec2(px.x, 0.0)).rgb;
    vec3 n3 = texture2D(tColor, uv + vec2(0.0, px.y)).rgb, n4 = texture2D(tColor, uv - vec2(0.0, px.y)).rgb;
    vec3 mn = min(col, min(min(n1, n2), min(n3, n4))), mx = max(col, max(max(n1, n2), max(n3, n4)));
    vec3 sharp = col + (col - 0.25 * (n1 + n2 + n3 + n4)) * uSharpen;
    col = clamp(sharp, mn, mx);
  }

  #ifdef USE_DOF
  {
    float behind = viewDist(texture2D(tDepth, uv).x);
    float coc = smoothstep(uFocus + uRange, uFocus + uRange + uFarBlur, behind);
    vec3 soft = texture2D(tBlur, uv).rgb;
    col = mix(col, soft, coc * uDof);
  }
  #endif

  col *= uExposure * uTint;
  col = aces(col);

  // grade in display space: lift / gamma / gain, contrast, saturation
  col = toSRGB(col);
  col = uGain * (col + uLift * (1.0 - col));
  col = pow(max(col, 0.0), 1.0 / uGamma);
  col = (col - 0.5) * uContrast + 0.5;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);

  // vignette (tinted, soft) — keeps the eye inside the box
  // (mostly horizontal on a tall phone, so the bright surface and sand stay bright)
  vec2 vd = d * vec2(2.0, 1.0);
  float v = smoothstep(1.15, 0.45, length(vd));
  col = mix(col, col * uVigColor, (1.0 - v) * uVignette);

  // grain + dither (kills banding in the dark gradients)
  float n = hash(uv * uRes + fract(uTime) * 61.0) - 0.5;
  col += n * (uGrain + 1.0 / 255.0);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const blurFrag = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += texture2D(tSrc, vUv + uDir * 1.384615).rgb * 0.316216;
  c += texture2D(tSrc, vUv - uDir * 1.384615).rgb * 0.316216;
  c += texture2D(tSrc, vUv + uDir * 3.230769).rgb * 0.070270;
  c += texture2D(tSrc, vUv - uDir * 3.230769).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}`;
const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export const DEFAULT_GRADE = {
  contrast: 1.06, saturation: 1.08, vignette: 0.55, aberration: 0.005, grain: 0.012, sharpen: 0.7,
  lift: new THREE.Color(0, 0, 0), gamma: new THREE.Color(1, 1, 1), gain: new THREE.Color(1, 1, 1),
  tint: new THREE.Color(1, 1, 1), vignetteColor: new THREE.Color(0.05, 0.08, 0.12),
  dof: { focus: 4, range: 9, far: 8, amount: 0.85 },
};

export class PostFX {
  constructor(renderer, { msaa = 4, dof = true, bloom = true } = {}) {
    this.renderer = renderer;
    this.useDof = dof;
    this.useBloom = bloom;
    const gl2 = renderer.capabilities.isWebGL2;
    const canHalf = gl2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
    this.hdr = canHalf;
    const type = canHalf ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.target = new THREE.WebGLRenderTarget(1, 1, { type, samples: gl2 ? msaa : 0, depthBuffer: true });
    if (dof) {
      this.target.depthTexture = new THREE.DepthTexture(1, 1);
      this.target.depthTexture.type = THREE.UnsignedIntType;
    }
    const small = { type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.blurA = new THREE.WebGLRenderTarget(1, 1, small);
    this.blurB = new THREE.WebGLRenderTarget(1, 1, small);

    // in HDR only genuinely bright things (sun glints, glowing polyps) should bloom
    this.bloom = bloom ? new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.55, canHalf ? 1.4 : 0.85) : null;

    this.grade = structuredCloneGrade(DEFAULT_GRADE);
    this.finalMat = new THREE.ShaderMaterial({
      defines: { ...(dof ? { USE_DOF: '' } : {}), ...(!(gl2 && msaa > 0) ? { USE_FXAA: '' } : {}) },
      uniforms: {
        tColor: { value: this.target.texture }, tBlur: { value: this.blurB.texture }, tDepth: { value: this.target.depthTexture },
        uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
        uExposure: { value: 1 }, uContrast: { value: 1 }, uSaturation: { value: 1 }, uVignette: { value: 0.5 },
        uAberration: { value: 0 }, uGrain: { value: 0 }, uSharpen: { value: 0 },
        uLift: { value: new THREE.Color() }, uGamma: { value: new THREE.Color() }, uGain: { value: new THREE.Color() },
        uTint: { value: new THREE.Color() }, uVigColor: { value: new THREE.Color() },
        uNear: { value: 0.5 }, uFar: { value: 200 }, uEyeZ: { value: 34 },
        uFocus: { value: 4 }, uRange: { value: 9 }, uFarBlur: { value: 8 }, uDof: { value: 0.8 },
      },
      vertexShader: vert, fragmentShader: finalFrag, depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.blurMat = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }, vertexShader: vert, fragmentShader: blurFrag, depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.finalMat);
  }

  setSize(w, h, dpr) {
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    this.target.setSize(W, H);
    this.blurA.setSize(Math.ceil(W / 4), Math.ceil(H / 4));
    this.blurB.setSize(Math.ceil(W / 4), Math.ceil(H / 4));
    this.bloom?.setSize(Math.ceil(W / 2), Math.ceil(H / 2));
    this.finalMat.uniforms.uRes.value.set(W, H);
  }

  _blur(src, dst, dx, dy) {
    this.blurMat.uniforms.tSrc.value = src.texture;
    this.blurMat.uniforms.uDir.value.set(dx / src.width, dy / src.height);
    this.quad.material = this.blurMat;
    this.renderer.setRenderTarget(dst);
    this.quad.render(this.renderer);
  }

  render(scene, camera, time, eyeZ) {
    const r = this.renderer;
    const prevTM = r.toneMapping;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    if (this.bloom) this.bloom.render(r, null, this.target, 0, false);

    if (this.useDof) {
      // quarter-res soft copy: downsample + two blur iterations
      this.blurMat.uniforms.tSrc.value = this.target.texture;
      this._blur(this.target, this.blurA, 0, 0);
      this._blur(this.blurA, this.blurB, 1.2, 0);
      this._blur(this.blurB, this.blurA, 0, 1.2);
      this._blur(this.blurA, this.blurB, 2.2, 0);
      this._blur(this.blurB, this.blurA, 0, 2.2);
      this.finalMat.uniforms.tBlur.value = this.blurA.texture;
    }

    const u = this.finalMat.uniforms, g = this.grade;
    u.uTime.value = time;
    u.uExposure.value = r.toneMappingExposure;
    u.uContrast.value = g.contrast; u.uSaturation.value = g.saturation; u.uVignette.value = g.vignette;
    u.uAberration.value = g.aberration; u.uGrain.value = g.grain; u.uSharpen.value = g.sharpen ?? 0.7;
    u.uLift.value.copy(g.lift); u.uGamma.value.copy(g.gamma); u.uGain.value.copy(g.gain);
    u.uTint.value.copy(g.tint); u.uVigColor.value.copy(g.vignetteColor);
    u.uNear.value = camera.near; u.uFar.value = camera.far; u.uEyeZ.value = eyeZ;
    u.uFocus.value = g.dof.focus; u.uRange.value = g.dof.range; u.uFarBlur.value = g.dof.far; u.uDof.value = g.dof.amount;

    this.quad.material = this.finalMat;
    r.setRenderTarget(null);
    this.quad.render(r);
    r.toneMapping = prevTM;
  }

  dispose() {
    this.target.dispose(); this.blurA.dispose(); this.blurB.dispose();
    this.bloom?.dispose(); this.finalMat.dispose(); this.blurMat.dispose(); this.quad.dispose();
  }
}

function structuredCloneGrade(g) {
  const out = {};
  for (const [k, v] of Object.entries(g)) out[k] = v?.isColor ? v.clone() : (typeof v === 'object' ? { ...v } : v);
  return out;
}
