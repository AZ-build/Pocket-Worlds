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
    let h = floor + 0.45 + zf * zf * 1.6;                       // slopes up toward the back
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
      let r = 214 + (v - 0.5) * 70 + (b - 0.5) * 40;
      let gg = 194 + (v - 0.5) * 64 + (b - 0.5) * 34;
      let bb = 158 + (v - 0.5) * 56 + (b - 0.5) * 26;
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
  const mat = underwater(new THREE.MeshStandardMaterial({
    map, color: '#f2dcb6', normalMap: normal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.95, metalness: 0,
  }), { causticAmount: 1.7 });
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
const wallVert = /* glsl */ `
varying vec3 vWPos; varying vec2 vUv;
void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position,1.0); vWPos = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const wallFrag = /* glsl */ `
uniform vec3 uTop, uBot, uFog; uniform float uH, uSide, uTime, uD, uLight;
uniform sampler2D uCausticTex; uniform float uCausticStrength; uniform vec3 uCausticColor;
varying vec3 vWPos; varying vec2 vUv;
void main(){
  float y = clamp(vWPos.y / uH + 0.5, 0.0, 1.0);
  vec3 col = mix(uBot, uTop, pow(y, 1.35));
  // the side walls are glass: reflections of the deep water + faint caustic shimmer
  vec2 cuv = (uSide > 0.5 ? vWPos.zy : vWPos.xy) * 0.16 + vec2(uTime * 0.004, 0.0);
  vec3 c = texture2D(uCausticTex, cuv, 1.5).rgb;
  col += c * uCausticColor * uCausticStrength * 0.045 * (0.2 + y);
  // soft vertical light streaks near the top
  float streak = 0.5 + 0.5 * sin((uSide > 0.5 ? vWPos.z : vWPos.x) * 1.3 + sin(vWPos.y * 0.25 + uTime * 0.2) * 1.5);
  col += uTop * 0.12 * streak * smoothstep(0.35, 1.0, y) * uLight;
  // sides darken toward the front (we see them at a grazing angle)
  if (uSide > 0.5) { float zf = clamp(-vWPos.z / uD, 0.0, 1.0); col = mix(col * 0.78, col, smoothstep(0.0, 0.9, zf)); col = mix(col, uFog, 0.25); }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildWalls(W, H, D, uniforms) {
  const group = new THREE.Group();
  const mk = (w, h, side) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSide: { value: side }, uH: { value: H }, uD: { value: D }, uCausticTex: waterUniforms.uCausticTex, uCausticStrength: waterUniforms.uCausticStrength, uCausticColor: waterUniforms.uCausticColor, uTime: waterUniforms.uTime },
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
const surfVert = /* glsl */ `
uniform float uTime; varying vec3 vWPos; varying vec2 vUv;
void main(){
  vUv = uv;
  vec3 p = position;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  wp.y += sin(wp.x * 1.3 + uTime * 1.1) * 0.06 + sin(wp.z * 0.9 - uTime * 0.8) * 0.07;
  vWPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const surfFrag = /* glsl */ `
uniform float uTime, uD, uW, uBright; uniform vec3 uColor, uDeep;
uniform sampler2D uCausticTex;
varying vec3 vWPos; varying vec2 vUv;
void main(){
  vec2 p = vWPos.xz * 0.11;
  vec3 c1 = texture2D(uCausticTex, p + vec2(uTime * 0.012, 0.0)).rgb;
  vec3 c2 = texture2D(uCausticTex, p * 1.7 + vec2(0.0, -uTime * 0.01)).rgb;
  float rip = dot(c1, vec3(0.33)) * 0.7 + dot(c2, vec3(0.33)) * 0.5;
  float zf = clamp(-vWPos.z / uD, 0.0, 1.0);
  // Snell's window: bright near the viewer, mirror-dark toward the back
  float window = 1.0 - smoothstep(0.0, 0.95, zf);
  vec3 col = mix(uDeep, uColor * 0.8, 0.25 + 0.55 * window);
  col += uColor * rip * (0.45 + 0.45 * window) * uBright;
  // sun hotspot
  vec2 sp = vec2(vWPos.x / uW - 0.12, zf - 0.35);
  col += uColor * exp(-dot(sp, sp) * 9.0) * 1.1 * uBright;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildSurface(W, H, D, uniforms) {
  const geo = new THREE.PlaneGeometry(W, D, 40, 60);
  geo.rotateX(Math.PI / 2);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uD: { value: D }, uW: { value: W }, uCausticTex: waterUniforms.uCausticTex, uTime: waterUniforms.uTime },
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
