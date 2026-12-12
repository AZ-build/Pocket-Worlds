import * as THREE from 'three';
import { fbmField, normalMapFromHeight, canvasTexture, mulberry32 } from '../../core/textures.js';
import { underwater, waterUniforms } from './caustics.js';

/**
 * The tank shell: sand bed, back and side walls, the water surface overhead,
 * light shafts and glass seams. Rebuilt when the window's aspect changes.
 */

export function makeSandHeight(W, H, D) {
  const floor = -H / 2;
  return (x, z) => {
    const zf = THREE.MathUtils.clamp(-z / D, 0, 1);
    const xf = x / W;
    let h = floor + 0.45 + zf * 0.7 + zf * zf * 1.7;                       // slopes up toward the back
    h += 0.22 * Math.sin(x * 0.8 + zf * 3.1) + 0.12 * Math.sin(x * 2.1 - zf * 6.3 + 1.3);
    h += 0.5 * Math.exp(-((xf + 0.36) ** 2) * 40) * zf;          // mound under left plants
    h += 0.35 * Math.exp(-((xf - 0.18) ** 2) * 30 - ((zf - 0.62) ** 2) * 18); // base of arch
    return h;
  };
}

let sandTextures = null;
function getSandTextures() {
  if (sandTextures) return sandTextures;
  const size = 512;
  const rnd = mulberry32(42);
  const grain = fbmField(size, { octaves: 6, base: 8, seed: 5, persistence: 0.62 });
  const big = fbmField(size, { octaves: 4, base: 2, seed: 9, persistence: 0.5 });
  // ripples baked into the height
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    const rip = Math.sin((x / size) * Math.PI * 2 * 6 + big[i] * 6) * 0.5 + 0.5;
    height[i] = grain[i] * 0.55 + rip * 0.25 + (rnd() < 0.04 ? rnd() * 0.4 : 0);
  }
  const normal = normalMapFromHeight(height, size, 3.2);
  const map = canvasTexture(size, size, (g) => {
    const img = g.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const v = grain[i], b = big[i];
      const speck = rnd();
      let r = 230 + (v - 0.5) * 70 + (b - 0.5) * 40;
      let gg = 216 + (v - 0.5) * 64 + (b - 0.5) * 34;
      let bb = 184 + (v - 0.5) * 56 + (b - 0.5) * 26;
      if (speck < 0.025) { r *= 0.55; gg *= 0.55; bb *= 0.58; }            // dark grains
      else if (speck > 0.985) { r = 250; gg = 246; bb = 236; }              // bright quartz
      else if (speck > 0.975) { r *= 1.05; gg *= 0.86; bb *= 0.8; }         // pinkish shell bits
      img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = bb; img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, { repeat: true });
  sandTextures = { map, normal };
  return sandTextures;
}

export function buildSand(W, H, D, sandHeight) {
  const { map, normal } = getSandTextures();
  const segX = 80, segZ = 90;
  const geo = new THREE.PlaneGeometry(W, D, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -D / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, sandHeight(x, z));
  }
  geo.computeVertexNormals();
  // world-space UVs so texel density stays constant
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 5, pos.getZ(i) / 5);
  const sandMat = new THREE.MeshStandardMaterial({
    map, color: '#fff2dc', normalMap: normal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.95, metalness: 0,
  });
  // Real aquarium sand: soft current ripples, a finer second grain, and patchy
  // colour (darker damp hollows, paler crests, scattered dark grains). All in
  // the shader from the existing textures, so no extra memory.
  sandMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float sNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 sw = vMapUv * 5.0;                      // world x/z
        float big = sNoise(sw * 0.35) * 0.6 + sNoise(sw * 0.9) * 0.4;
        // finer grain: sample the sand texture again at another scale and angle
        vec3 fine = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 3.7).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), fine * 1.25, 0.35);
        diffuseColor.rgb *= 0.86 + 0.22 * big;      // damp hollows / pale patches
        float speck = step(0.985, sHash(floor(sw * 38.0)));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.45, 0.4, 0.36), speck * 0.8);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 sw2 = vMapUv * 5.0;
          float warp = sNoise(sw2 * 0.5) * 3.0;
          float ph = sw2.x * 2.6 + sw2.y * 0.9 + warp;
          // asymmetric ripples: gentle up-current face, steeper lee
          float r = sin(ph) + 0.35 * sin(2.0 * ph + 0.8);
          float amp = 0.34 * smoothstep(0.15, 0.6, sNoise(sw2 * 0.3 + 7.0));
          vec3 rn = normalize(vec3(-r * amp * 2.6, 1.0, -r * amp * 0.9));
          vec3 vrn = normalize((viewMatrix * vec4(rn, 0.0)).xyz);
          vec3 vup = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          normal = normalize(normal + (vrn - vup));
          diffuseColor.rgb *= 1.0 + 0.06 * r * amp * 4.0;
        }`);
  };
  const mat = underwater(sandMat, { causticAmount: 2.3 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'sand';
  mesh.add(buildSandCut(W, H, sandHeight, map));
  return mesh;
}

// the cross-section of the sand bed seen through the front glass
let cutTex = null;
function buildSandCut(W, H, sandHeight) {
  if (!cutTex) {
    cutTex = canvasTexture(512, 256, (g, w, h) => {
      const rnd = mulberry32(7);
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#d9c49c'); gr.addColorStop(0.5, '#b49a72'); gr.addColorStop(1, '#6e5c44');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 26; i++) {
        const y = rnd() * h; g.strokeStyle = `rgba(${rnd() < 0.5 ? '255,240,210' : '70,55,35'},${0.08 + rnd() * 0.1})`; g.lineWidth = 1 + rnd() * 4;
        g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 4); g.stroke();
      }
      for (let i = 0; i < 2600; i++) { const v = 90 + rnd() * 150; g.fillStyle = `rgba(${v},${v * 0.9},${v * 0.75},${0.35 + rnd() * 0.4})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
      for (let i = 0; i < 70; i++) { const v = 60 + rnd() * 140; g.fillStyle = `rgb(${v},${v * 0.95},${v * 0.88})`; g.beginPath(); g.ellipse(rnd() * w, h * 0.2 + rnd() * h * 0.8, 3 + rnd() * 9, 2 + rnd() * 6, rnd() * 3, 0, Math.PI * 2); g.fill(); }
    }, { repeat: true });
  }
  const N = 80;
  const pos = [], uv = [], idx = [];
  const bottom = -H / 2 - 0.3;
  for (let i = 0; i <= N; i++) {
    const x = -W / 2 + (i / N) * W;
    const top = sandHeight(x, -0.06);
    pos.push(x, top, -0.06, x, bottom, -0.06);
    uv.push(x / 6, (top - bottom) / 3.5, x / 6, 0);
    if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 0.3, 1);
  const m = underwater(new THREE.MeshStandardMaterial({ map: cutTex, roughness: 1, side: THREE.DoubleSide }), { causticAmount: 0.2 });
  return new THREE.Mesh(g, m);
}

/* ---------------------------------------------------------------- walls */
// Back wall: glass with the deep blue beyond it. Silhouettes of a distant reef
// are ray-marched on a few virtual planes *behind* the glass, so they shift
// with true parallax when you tilt the phone — the tank feels like it sits in
// a much larger sea. Side walls: glass seen at a grazing angle, which mirrors
// the bright water and throws wavering caustic streaks.
const wallVert = /* glsl */ `
varying vec3 vWPos; varying vec2 vUv;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vWPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const wallFrag = /* glsl */ `
uniform vec3 uTop, uBot, uFog; uniform float uH, uW, uSide, uTime, uD, uLight;
uniform sampler2D uCausticTex; uniform float uCausticStrength; uniform vec3 uCausticColor;
varying vec3 vWPos; varying vec2 vUv;

float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x){ float i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f); return mix(h1(i), h1(i+1.0), f); }
float ridge(float x, float s){ return n1(x*0.35+s)*0.6 + n1(x*0.9+s*2.0)*0.28 + n1(x*2.3+s*3.0)*0.12; }

// one distant layer: rocky skyline + a few swaying weed stalks
float layer(vec2 p, float s, float floorY, float height){
  float sky = floorY + ridge(p.x, s) * height;
  float rock = smoothstep(0.12, -0.12, p.y - sky);
  float cell = floor(p.x * 0.55 + s);
  float cx = (cell + 0.2 + 0.6 * h1(cell * 3.1 + s)) / 0.55 - s / 0.55;
  float sway = sin(uTime * 0.6 + cell) * 0.25 * clamp((p.y - floorY) / 8.0, 0.0, 1.0);
  float stalkH = floorY + height * (0.8 + 1.6 * h1(cell + s * 7.0));
  float stalk = smoothstep(0.16, 0.04, abs(p.x - cx - sway)) * step(p.y, stalkH) * step(0.45, h1(cell * 1.7 + s));
  return max(rock, stalk * 0.9);
}

void main(){
  float y = clamp(vWPos.y / uH + 0.5, 0.0, 1.0);
  vec3 col;
  if (uSide < 0.5) {
    vec3 dir = normalize(vWPos - cameraPosition);
    // open water beyond: bright from above, falling to deep blue
    col = mix(uBot, uTop, pow(y, 1.6));
    col += uTop * 0.35 * pow(y, 6.0);
    // distant reef on three planes behind the glass (far → near)
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float dz = 30.0 - fi * 10.0;                  // 30, 20, 10 units behind
      float t = (-(uD + dz) - cameraPosition.z) / dir.z;
      vec3 p = cameraPosition + dir * t;
      float a = layer(p.xy, fi * 17.0 + 3.0, -uH * 0.5 - 1.0 + fi * 0.3, 3.0 + fi * 1.4);
      float fogK = 0.82 - fi * 0.17;
      vec3 lc = mix(uBot * 0.55, mix(uBot, uTop, 0.35), 0.25 + 0.25 * y);
      lc = mix(lc, mix(uBot, uTop, pow(y, 1.6)), fogK);
      col = mix(col, lc, a);
    }
    // god-rays in the far water
    float rays = 0.5 + 0.5 * sin(vWPos.x * 0.9 + sin(vWPos.y * 0.15 + uTime * 0.15) * 2.0 + uTime * 0.12);
    rays *= 0.5 + 0.5 * sin(vWPos.x * 2.3 - uTime * 0.2);
    col += uTop * 0.18 * rays * smoothstep(0.2, 1.0, y) * uLight;
    // faint caustic dapple on the glass itself
    vec3 c = texture2D(uCausticTex, vWPos.xy * 0.09 + vec2(uTime * 0.004, 0.0), 2.0).rgb;
    col += c * uCausticColor * uCausticStrength * 0.03 * (0.3 + y);
  } else {
    // side glass at a grazing angle: mirrors the bright water, caustic light dances on it
    float zf = clamp(-vWPos.z / uD, 0.0, 1.0);
    col = mix(uBot, uTop, pow(y, 0.95)) * (0.82 + 0.28 * zf);
    // the glass half-mirrors the reef inside: soft, blurred silhouettes that slide as you tilt
    vec3 dir = normalize(vWPos - cameraPosition);
    float par = dir.z * 2.0;
    float reef = layer(vec2(vWPos.z * 1.2 + par, vWPos.y + uH * 0.08), 5.0 + uSide * 0.0, -uH * 0.5, uH * 0.32);
    vec3 reefCol = mix(vec3(0.05, 0.16, 0.12), uTop * 0.5, 0.35 + 0.4 * y);
    col = mix(col, reefCol, reef * 0.38 * (1.0 - smoothstep(0.35, 0.75, y)));
    // a slow sheen sweeping across the pane, like light on real glass
    float sheen = smoothstep(0.0, 1.0, 1.0 - abs(fract(vWPos.z * 0.07 - vWPos.y * 0.03 + par * 0.15) - 0.5) * 4.0);
    col += uTop * sheen * 0.06 * uLight;
    vec2 cuv = vec2(vWPos.z * 0.035, vWPos.y * 0.11) + vec2(uTime * 0.004, uTime * 0.005);
    vec3 c1 = texture2D(uCausticTex, cuv, 1.0).rgb;
    vec3 c2 = texture2D(uCausticTex, cuv * 1.7 + vec2(0.31, 0.17), 1.0).rgb;
    vec3 dance = c1 * 0.6 + c1 * c2 * 1.4;
    col += uCausticColor * dance * uCausticStrength * 0.16 * (0.25 + 0.75 * y) * uLight;
    // the surface seen in the side glass: a bright rippling band along the top
    float topBand = smoothstep(0.8, 1.0, y);
    col += uTop * topBand * (0.5 + c1.g * 1.2) * uLight;
    col = mix(col, uFog, 0.1);
    // glass edges catch the light: thin bright lines at the front and back corners
    float edge = smoothstep(0.035, 0.0, zf) + smoothstep(0.975, 1.0, zf) * 0.7;
    col += mix(uTop, vec3(1.0), 0.5) * edge * (0.25 + 0.5 * y) * (0.4 + 0.6 * uLight);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildWalls(W, H, D, uniforms) {
  const group = new THREE.Group();
  const mk = (w, h, side) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSide: { value: side }, uH: { value: H }, uW: { value: W }, uD: { value: D }, uCausticTex: waterUniforms.uCausticTex, uCausticStrength: waterUniforms.uCausticStrength, uCausticColor: waterUniforms.uCausticColor, uTime: waterUniforms.uTime },
      vertexShader: wallVert, fragmentShader: wallFrag,
    });
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  };
  const back = mk(W, H, 0); back.position.z = -D; group.add(back);
  const left = mk(D, H, 1); left.rotation.y = Math.PI / 2; left.position.set(-W / 2, 0, -D / 2); group.add(left);
  const right = mk(D, H, 1); right.rotation.y = -Math.PI / 2; right.position.set(W / 2, 0, -D / 2); group.add(right);
  return group;
}

/* ---------------------------------------------------------------- surface */
// Seen from below, a water surface is mostly a rippling mirror (total internal
// reflection past ~49°). Where ripples tilt enough, light from the sky breaks
// through as bright, moving glints. Normals come from a sum of travelling
// waves (analytic gradient) plus a fine ripple layer from the caustic field.
const surfVert = /* glsl */ `
uniform float uTime; varying vec3 vWPos;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y += sin(wp.x * 1.3 + uTime * 1.1) * 0.05 + sin(wp.z * 0.9 - uTime * 0.8) * 0.06 + sin((wp.x + wp.z) * 0.7 + uTime * 0.6) * 0.04;
  vWPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const surfFrag = /* glsl */ `
uniform float uTime, uD, uW, uBright, uChop; uniform vec3 uColor, uDeep, uSky;
uniform sampler2D uCausticTex;
varying vec3 vWPos;

vec2 waveGrad(vec2 p, float t){
  vec2 g = vec2(0.0);
  // direction (unit), wavenumber, amplitude, speed
  #define W(dx,dz,k,a,s) { vec2 d = normalize(vec2(dx,dz)); float ph = dot(d,p)*k + t*s; g += d * (k*a*cos(ph)); }
  W( 1.0, 0.3, 0.9, 0.10, 0.9)
  W(-0.4, 1.0, 1.4, 0.06, 1.2)
  W( 0.7,-0.8, 2.3, 0.035, 1.6)
  W(-1.0,-0.2, 3.1, 0.022, 2.1)
  W( 0.2, 1.0, 4.7, 0.014, 2.7)
  W( 1.0,-1.0, 6.3, 0.009, 3.3)
  W(-0.6, 0.5, 8.9, 0.006, 4.1)
  return g;
}

void main(){
  vec2 p = vWPos.xz;
  vec2 g = waveGrad(p, uTime) * uChop;
  // fine ripples: gradient of the caustic field
  vec2 q = p * 0.07 + vec2(uTime * 0.01, -uTime * 0.007);
  float e = 0.004;
  float c0 = texture2D(uCausticTex, q).g;
  float cx = texture2D(uCausticTex, q + vec2(e, 0.0)).g;
  float cz = texture2D(uCausticTex, q + vec2(0.0, e)).g;
  g += vec2(cx - c0, cz - c0) * 1.6 * uChop;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));     // up-facing surface normal
  vec3 nd = -n;                                     // the side facing us (we're below)

  vec3 V = normalize(vWPos - cameraPosition);
  float cosi = clamp(-dot(V, nd), 0.0, 1.0);
  vec3 T = refract(V, nd, 1.333);
  float tir = step(dot(T, T), 0.0001);
  // Schlick for the water→air interface, forced to 1 past the critical angle
  float F = mix(0.02 + 0.98 * pow(1.0 - cosi, 5.0), 1.0, tir);
  F = clamp(F, 0.0, 1.0);

  // what the mirror shows: the lit water column below (brighter looking down at the sand)
  vec3 R = reflect(V, nd);
  float zf = clamp(-vWPos.z / uD, 0.0, 1.0);
  vec3 refl = mix(uDeep * 0.8, uDeep * 1.6 + uColor * 0.12, smoothstep(-0.2, -0.95, R.y));
  refl *= 0.7 + 0.6 * (1.0 - zf);

  // sky through the gaps: bright, a hot sun disc
  vec3 sunDir = normalize(vec3(0.25, 1.0, -0.35));
  float sd = max(dot(T, sunDir), 0.0);
  vec3 sky = uSky * (1.6 + 5.0 * pow(sd, 6.0)) + uSky * 40.0 * pow(sd, 300.0);
  vec3 col = mix(sky, refl, F);

  // bright ripple bands: light focused by the surface, seen from beneath
  float slope = length(g);
  float band = smoothstep(0.18, 0.55, slope) * (0.6 + 0.4 * c0);
  col += uColor * band * 2.4 * uBright;
  col += uColor * pow(c0, 2.5) * 1.4 * uBright * (1.0 - zf * 0.5);
  // a soft hotspot above, where the sun sits
  vec2 sp = vec2(vWPos.x / uW - 0.15, zf - 0.35);
  col += uColor * exp(-dot(sp, sp) * 7.0) * 0.9 * uBright;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildSurface(W, H, D, uniforms) {
  const geo = new THREE.PlaneGeometry(W, D, 40, 60);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: { uSky: { value: new THREE.Color('#bfefff') }, uChop: { value: 1 }, ...uniforms, uD: { value: D }, uW: { value: W }, uCausticTex: waterUniforms.uCausticTex, uTime: waterUniforms.uTime },
    vertexShader: surfVert, fragmentShader: surfFrag, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(0, H / 2, -D / 2);
  mesh.name = 'surface';
  return mesh;
}

/* ---------------------------------------------------------------- light shafts */
const shaftFrag = /* glsl */ `
uniform float uTime, uI, uSeed; uniform vec3 uColor;
varying vec2 vUv;
void main(){
  float x = vUv.x, y = vUv.y;  // y = 1 at the surface
  float s = 0.0;
  s += 0.5 + 0.5 * sin(x * 13.0 + uSeed + uTime * 0.35);
  s *= 0.55 + 0.45 * sin(x * 31.0 - uSeed * 2.0 - uTime * 0.6);
  s += 0.35 * (0.5 + 0.5 * sin(x * 6.0 + uTime * 0.21 + uSeed * 3.0));
  float edge = smoothstep(0.0, 0.35, x) * smoothstep(1.0, 0.65, x);
  float fall = pow(y, 1.6);
  float flick = 0.75 + 0.25 * sin(uTime * 0.5 + uSeed * 7.0);
  float a = s * edge * fall * uI * flick;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;
export function buildShafts(W, H, D, count = 7, seed = 3) {
  const rnd = mulberry32(seed);
  const group = new THREE.Group();
  const shared = { uTime: waterUniforms.uTime, uI: { value: 0.8 }, uColor: { value: new THREE.Color('#d8fbff') } };
  for (let i = 0; i < count; i++) {
    const w = 1.2 + rnd() * 2.6;
    const h = H * (0.75 + rnd() * 0.3);
    const geo = new THREE.PlaneGeometry(w, h, 1, 1);
    geo.translate(0, -h / 2, 0);
    // widen toward the bottom
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) if (pos.getY(k) < -h / 2) pos.setX(k, pos.getX(k) * 1.9);
    const m = new THREE.ShaderMaterial({
      uniforms: { ...shared, uSeed: { value: rnd() * 100 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: shaftFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, m);
    const zf = 0.15 + (i / count) * 0.8 + (rnd() - 0.5) * 0.1;
    mesh.position.set((rnd() - 0.5) * W * 0.9, H / 2, -zf * D);
    mesh.rotation.z = -0.22 + (rnd() - 0.5) * 0.1;
    mesh.rotation.y = (rnd() - 0.5) * 0.6;
    mesh.renderOrder = 5;
    group.add(mesh);
  }
  group.userData.uniforms = shared;
  return group;
}

/* ---------------------------------------------------------------- glass seams */
export function buildEdges(W, H, D) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: '#cfefff', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  const r = 0.03;
  const add = (len, pos, axis) => {
    const g = new THREE.CylinderGeometry(r, r, len, 6, 1, true);
    const m = new THREE.Mesh(g, mat);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    m.position.copy(pos);
    group.add(m);
  };
  const hw = W / 2, hh = H / 2;
  add(H, new THREE.Vector3(-hw, 0, -D), 'y');
  add(H, new THREE.Vector3(hw, 0, -D), 'y');
  add(W, new THREE.Vector3(0, hh, -D), 'x');
  add(D, new THREE.Vector3(-hw, hh, -D / 2), 'z');
  add(D, new THREE.Vector3(hw, hh, -D / 2), 'z');
  group.userData.material = mat;
  return group;
}
