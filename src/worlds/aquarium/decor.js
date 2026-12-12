import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ImprovedNoise } from 'three/examples/jsm/math/ImprovedNoise.js';
import { mulberry32, fbmField, normalMapFromHeight } from '../../core/textures.js';
import { underwater, waterUniforms } from './caustics.js';

/**
 * Procedural aquarium decor. Each builder returns
 *   { object, colliders: [{ c: Vector3(local), r }], spots: { rest:[], peck:[] }, update?(t) }
 * Positions are local to the object; the world places it on the sand.
 */
const noise = new ImprovedNoise();
const _v = new THREE.Vector3();
const _c = new THREE.Color();

// shared interaction uniforms for swaying things (plants, anemones)
export const swayUniforms = {
  uPushPos: { value: new THREE.Vector3(0, -999, 0) },
  uPushStrength: { value: 0 },
  uFlow: { value: new THREE.Vector2(0.15, 0.05) },
  uGlow: { value: 0 },
  // the bigger fish (xyz) and how hard they're swimming (w): their wake nudges plants
  uFish: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, -999, 0, 0)) },
};

export function fbm3(x, y, z, oct = 4) {
  let a = 1, f = 1, s = 0, t = 0;
  for (let i = 0; i < oct; i++) { s += a * noise.noise(x * f, y * f, z * f); t += a; a *= 0.5; f *= 2.03; }
  return s / t;
}

function cleanGeo(geo) {
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  const g = mergeVertices(geo);
  return g;
}

/* ---------------------------------------------------------------- rocks */
const ROCK_COLORS = { base: new THREE.Color('#c8ae8a'), dark: new THREE.Color('#6a5848'), moss: new THREE.Color('#5f9a38'), algae: new THREE.Color('#a8c45a'), coralline: new THREE.Color('#d0709e'), purple: new THREE.Color('#8a4fc0'), bleach: new THREE.Color('#efe2cc'), sponge: new THREE.Color('#e8792e'), lime: new THREE.Color('#c9d84a') };

function colorRock(geo, seed, { moss = 0.35, coralline = 0.4 } = {}) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    const ny = nrm.getY(i);
    const n1 = fbm3(_v.x * 0.9 + seed, _v.y * 0.9, _v.z * 0.9, 3);
    const n2 = fbm3(_v.x * 3.1, _v.y * 3.1 + seed, _v.z * 3.1, 2);
    _c.copy(ROCK_COLORS.base).lerp(ROCK_COLORS.dark, THREE.MathUtils.clamp(0.35 - n1 * 1.4 + (1 - ny) * 0.15, 0, 1));
    _c.offsetHSL(n2 * 0.03, 0, n2 * 0.12);
    const mossAmt = THREE.MathUtils.smoothstep(ny + n1 * 0.8 + n2 * 0.6, 0.55, 0.95) * moss;
    _c.lerp(n2 > 0 ? ROCK_COLORS.moss : ROCK_COLORS.algae, mossAmt);
    const cor = THREE.MathUtils.smoothstep(n2 + n1 * 0.5, 0.08, 0.32) * coralline * 1.15 * (1 - mossAmt);
    _c.lerp(ROCK_COLORS.coralline, cor);
    const n3 = fbm3(_v.x * 9 + seed, _v.y * 9, _v.z * 9, 2);
    if (n3 > 0.26) _c.lerp(ROCK_COLORS.purple, 0.65 * coralline);     // little encrusting patches
    else if (n3 < -0.32) _c.lerp(ROCK_COLORS.bleach, 0.5);
    // sparse bright encrusting sponge / lime algae dots, like live rock in the mockups
    const n4 = fbm3(_v.x * 5.3 - seed, _v.y * 5.3, _v.z * 5.3 + seed, 2);
    if (n4 > 0.3) _c.lerp(ROCK_COLORS.sponge, 0.8 * coralline * (1 - mossAmt));
    else if (n4 < -0.4) _c.lerp(ROCK_COLORS.lime, 0.5 * (1 - cor));
    // crevice darkening from the underside
    _c.multiplyScalar(0.55 + 0.45 * THREE.MathUtils.smoothstep(ny, -0.6, 0.4));
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

let rockMat = null, rockDetail = null;
export function getRockMaterial() {
  if (rockMat) return rockMat;
  // tiling detail normal, applied tri-planar in world space (rocks have no UVs)
  const size = 256;
  const h = fbmField(size, { octaves: 6, base: 6, seed: 13, persistence: 0.6 });
  for (let i = 0; i < h.length; i++) h[i] = Math.pow(h[i], 1.4) + (Math.random() < 0.02 ? 0.15 : 0);
  rockDetail = normalMapFromHeight(h, size, 6);
  rockDetail.colorSpace = THREE.NoColorSpace;
  rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  rockMat.userData.variant = 'rock';
  rockMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetail = { value: rockDetail };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uDetail;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 wn = normalize(vWNormal);
          vec3 bw = pow(abs(wn), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
          float sc = 0.8;
          vec3 tx = texture2D(uDetail, vWPos.zy * sc).xyz * 2.0 - 1.0;
          vec3 ty = texture2D(uDetail, vWPos.xz * sc).xyz * 2.0 - 1.0;
          vec3 tz = texture2D(uDetail, vWPos.xy * sc).xyz * 2.0 - 1.0;
          vec3 pert = vec3(0.0, tx.y, tx.x) * bw.x + vec3(ty.x, 0.0, ty.y) * bw.y + vec3(tz.x, tz.y, 0.0) * bw.z;
          // a second, finer octave: grit and pores up close
          float sc2 = 3.1;
          vec3 fx = texture2D(uDetail, vWPos.zy * sc2 + 0.37).xyz * 2.0 - 1.0;
          vec3 fy = texture2D(uDetail, vWPos.xz * sc2 + 0.71).xyz * 2.0 - 1.0;
          vec3 fz = texture2D(uDetail, vWPos.xy * sc2 + 0.13).xyz * 2.0 - 1.0;
          pert += (vec3(0.0, fx.y, fx.x) * bw.x + vec3(fy.x, 0.0, fy.y) * bw.y + vec3(fz.x, fz.y, 0.0) * bw.z) * 0.55;
          vec3 nw = normalize(wn + pert * 1.3);
          normal = normalize((viewMatrix * vec4(nw, 0.0)).xyz);
          // cavities: darker where the detail dips; ridges catch a little sheen
          float cav = (tz.z * bw.z + ty.z * bw.y + tx.z * bw.x);
          float cav2 = (fz.z * bw.z + fy.z * bw.y + fx.z * bw.x);
          diffuseColor.rgb *= 0.8 + 0.26 * cav + 0.1 * cav2;
          roughnessFactor = clamp(roughnessFactor - 0.25 * max(0.0, cav - 0.6), 0.45, 1.0);
        }`);
  };
  underwater(rockMat, { causticAmount: 1.0 });
  return rockMat;
}

let pebbleMat = null;
function getPebbleMaterial() {
  if (!pebbleMat) pebbleMat = underwater(new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0 }), { causticAmount: 1.2 });
  return pebbleMat;
}

export function makeRockGeometry(seed, detail = 5, { flat = 0.7, rough = 0.38, moss = 0.35 } = {}) {
  let geo = cleanGeo(new THREE.IcosahedronGeometry(1, detail));
  const pos = geo.attributes.position;
  const rnd = mulberry32(seed);
  const sx = 0.9 + rnd() * 0.5, sz = 0.8 + rnd() * 0.4;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    const n = fbm3(_v.x * 1.3 + seed * 3.1, _v.y * 1.3, _v.z * 1.3 + seed, 5);
    const ridge = 1 - Math.abs(fbm3(_v.x * 2.6, _v.y * 2.6 + seed, _v.z * 2.6, 3));
    let d = 1 + n * rough * 2 + ridge * 0.12;
    _v.multiplyScalar(d);
    _v.x *= sx; _v.z *= sz; _v.y *= flat;
    if (_v.y < -0.15) _v.y = -0.15 + (_v.y + 0.15) * 0.25; // flatten base into the sand
    pos.setXYZ(i, _v.x, _v.y, _v.z);
  }
  geo.computeVertexNormals();
  colorRock(geo, seed, { moss });
  return geo;
}

export function buildRock({ seed = 1, scale = 1 }, q) {
  const geo = makeRockGeometry(seed, q.detail >= 2 ? 12 : q.detail >= 1 ? 8 : 5);
  const mesh = new THREE.Mesh(geo, getRockMaterial());
  mesh.scale.setScalar(scale * 1.25);
  mesh.castShadow = mesh.receiveShadow = true;
  geo.computeBoundingSphere();
  const r = 1.15 * scale * 1.25;
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, 0.2 * scale, 0), r }], spots: { peck: [new THREE.Vector3(0, 0.9 * scale, 0)] } };
}

export function buildRockArch({ scale = 1, rot = 0 }, q) {
  const group = new THREE.Group();
  const s = scale;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.9, -0.4, 0.2), new THREE.Vector3(-1.7, 1.2, 0), new THREE.Vector3(-0.8, 2.6, -0.2),
    new THREE.Vector3(0.4, 2.8, 0.1), new THREE.Vector3(1.5, 1.8, 0), new THREE.Vector3(1.9, 0.2, -0.1), new THREE.Vector3(2.0, -0.4, 0.1),
  ]);
  let geo = new THREE.TubeGeometry(curve, q.detail >= 2 ? 140 : 90, 0.85, q.detail >= 2 ? 40 : 28, false);
  geo = cleanGeo(geo);
  const pos = geo.attributes.position;
  // thicken feet, roughen everything
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    const n = fbm3(_v.x * 0.9 + 4, _v.y * 0.9, _v.z * 0.9, 5);
    const foot = THREE.MathUtils.smoothstep(1.2 - _v.y, 0, 1.6);
    const cx = _v.x < 0 ? -1.8 : 1.8;
    _v.x = cx + (_v.x - cx) * (1 + foot * 0.6);
    _v.z *= 1 + foot * 0.5;
    _v.addScaledVector(_v.clone().setY(0).normalize(), n * 0.55);
    _v.y += n * 0.35;
    if (_v.y < -0.2) _v.y = -0.2 + (_v.y + 0.2) * 0.2;
    pos.setXYZ(i, _v.x, _v.y, _v.z);
  }
  geo.computeVertexNormals();
  colorRock(geo, 17, { moss: 0.5, coralline: 0.45 });
  // darken the inside of the cave
  const col = geo.attributes.color;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    const inner = Math.exp(-(_v.x * _v.x) * 0.25) * THREE.MathUtils.smoothstep(2.4 - _v.y, 0, 2.2);
    const k = 1 - inner * 0.55;
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
  const arch = new THREE.Mesh(geo, getRockMaterial());
  arch.castShadow = arch.receiveShadow = true;
  group.add(arch);
  // back boulder makes it read as a cave
  const back = new THREE.Mesh(makeRockGeometry(41, q.detail >= 2 ? 12 : q.detail >= 1 ? 8 : 5, { flat: 0.85 }), getRockMaterial());
  back.scale.set(1.9, 1.7, 1.3); back.position.set(0.1, 0.2, -1.5);
  back.castShadow = back.receiveShadow = true;
  group.add(back);
  // dark cave interior
  const hole = new THREE.Mesh(new THREE.SphereGeometry(0.95, 24, 16), new THREE.MeshBasicMaterial({ color: '#0b1a1d', fog: true }));
  hole.scale.set(1.0, 0.9, 0.45); hole.position.set(0, 0.55, -1.1);
  group.add(hole);
  group.scale.setScalar(s);
  group.rotation.y = rot;
  const toWorld = (v) => v.multiplyScalar(s).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot);
  return {
    object: group,
    colliders: [
      { c: toWorld(new THREE.Vector3(-1.9, 0.5, 0)), r: 1.2 * s }, { c: toWorld(new THREE.Vector3(1.9, 0.5, 0)), r: 1.2 * s },
      { c: toWorld(new THREE.Vector3(-1.1, 2.2, 0)), r: 1.0 * s }, { c: toWorld(new THREE.Vector3(1.0, 2.3, 0)), r: 1.0 * s },
      { c: toWorld(new THREE.Vector3(0.1, 1.0, -1.6)), r: 1.6 * s },
    ],
    spots: {
      rest: [toWorld(new THREE.Vector3(0, 0.9, -0.2))], // inside the cave
      peck: [toWorld(new THREE.Vector3(-1.2, 3.2, 0)), toWorld(new THREE.Vector3(1.5, 2.7, 0))],
      cave: [toWorld(new THREE.Vector3(0, 0.9, 0.1))],
    },
  };
}

export function buildPebbles({ count = 120 }, { W, D, sandHeight }) {
  const variants = [0, 1, 2, 3].map((k) => {
    const g = makeRockGeometry(100 + k, 2, { flat: 0.55, rough: 0.25, moss: 0 });
    return g;
  });
  const group = new THREE.Group();
  const rnd = mulberry32(77);
  const tints = ['#c9c0b2', '#9c9388', '#e8dfd0', '#7d7872', '#b89f80', '#d7c9b3', '#a7b0b5'].map((h) => new THREE.Color(h));
  variants.forEach((g, k) => {
    const n = Math.ceil(count / variants.length);
    g.deleteAttribute('color');
    const mesh = new THREE.InstancedMesh(g, getPebbleMaterial(), n);
    const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      // cluster near rocks and the front edge, like real aquascapes
      const x = (rnd() - 0.5) * W * 0.96;
      const zf = Math.pow(rnd(), 0.8);
      const z = -zf * D * 0.97;
      const sc = (0.08 + Math.pow(rnd(), 3) * 0.28);
      p.set(x, sandHeight(x, z) + sc * 0.05, z);
      qq.setFromEuler(new THREE.Euler(rnd() * 0.4, rnd() * 6.28, rnd() * 0.4));
      s.set(sc, sc, sc);
      m.compose(p, qq, s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, tints[Math.floor(rnd() * tints.length)]);
    }
    mesh.castShadow = false; mesh.receiveShadow = true;
    mesh.userData.absolute = true;
    group.add(mesh);
  });
  group.userData.absolute = true;
  return { object: group, colliders: [], spots: {} };
}

/* ---------------------------------------------------------------- corals */
export function glowMaterial(params, variant, { pores = 0, poreScale = 2.6 } = {}) {
  const mat = new THREE.MeshStandardMaterial(params);
  mat.userData.variant = variant + (pores ? '-p' : '');
  if (pores) getRockMaterial(); // builds the shared detail texture
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = swayUniforms.uGlow;
    if (pores) {
      // living tissue: fine polyp pits, tri-planar so branches need no UVs
      shader.uniforms.uDetail = { value: rockDetail };
      shader.uniforms.uPores = { value: pores };
      shader.uniforms.uPoreScale = { value: poreScale };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uDetail; uniform float uPores, uPoreScale;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 wn = normalize(vWNormal);
          vec3 bw = pow(abs(wn), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
          vec3 tx = texture2D(uDetail, vWPos.zy * uPoreScale).xyz * 2.0 - 1.0;
          vec3 ty = texture2D(uDetail, vWPos.xz * uPoreScale).xyz * 2.0 - 1.0;
          vec3 tz = texture2D(uDetail, vWPos.xy * uPoreScale).xyz * 2.0 - 1.0;
          vec3 pert = vec3(0.0, tx.y, tx.x) * bw.x + vec3(ty.x, 0.0, ty.y) * bw.y + vec3(tz.x, tz.y, 0.0) * bw.z;
          normal = normalize((viewMatrix * vec4(normalize(wn + pert * uPores), 0.0)).xyz);
          float cav = tz.z * bw.z + ty.z * bw.y + tx.z * bw.x;
          diffuseColor.rgb *= 0.82 + 0.26 * cav;
        }`);
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aTip;\nvarying float vTip;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTip = aTip;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlow;\nvarying float vTip;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.03 + uGlow * 1.25) * pow(vTip, 3.0);');
  };
  return underwater(mat, { causticAmount: 0.9 });
}

function branchCoral({ seed, scale, color, depth = 4, spread = 0.55, branches = 3, len = 1.0, radius = 0.13, upward = 0.7, base = 1 }) {
  const rnd = mulberry32(seed);
  const parts = [];
  const c0 = new THREE.Color(color[0]), c1 = new THREE.Color(color[1]);
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (start, dir, L, r, lvl) => {
    const segs = 3;
    let p = start.clone(), d = dir.clone();
    for (let s = 0; s < segs; s++) {
      d.add(new THREE.Vector3((rnd() - 0.5) * 0.35, (rnd() - 0.3) * 0.2, (rnd() - 0.5) * 0.35)).add(up.clone().multiplyScalar(upward * 0.15)).normalize();
      const segL = L / segs;
      const r0 = r * (1 - (s / segs) * 0.35), r1 = r * (1 - ((s + 1) / segs) * 0.35);
      const g = new THREE.CylinderGeometry(r1, r0, segL, 9, 2, true);
      g.translate(0, segL / 2, 0);
      // colour ramps smoothly along each segment (a constant per segment made bamboo-like bands)
      const tip0 = (depth - lvl + s / segs) / (depth + 1);
      const tip = (depth - lvl + (s + 1) / segs) / (depth + 1);
      const gp = g.attributes.position;
      const tipAttr = new Float32Array(gp.count);
      for (let k = 0; k < gp.count; k++) tipAttr[k] = THREE.MathUtils.clamp(THREE.MathUtils.lerp(tip0, tip, gp.getY(k) / segL), 0, 1);
      const qq = new THREE.Quaternion().setFromUnitVectors(up, d);
      g.applyQuaternion(qq); g.translate(p.x, p.y, p.z);
      g.setAttribute('aTip', new THREE.BufferAttribute(tipAttr, 1));
      parts.push(g);
      // joint ball
      const j = new THREE.SphereGeometry(r1 * 0.995, 9, 6); j.translate(p.x + d.x * segL, p.y + d.y * segL, p.z + d.z * segL);
      j.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(j.attributes.position.count).fill(THREE.MathUtils.clamp(tip, 0, 1)), 1));
      parts.push(j);
      p.addScaledVector(d, segL);
    }
    if (lvl <= 0) {
      const tipBall = new THREE.SphereGeometry(r * 0.75, 10, 8); tipBall.translate(p.x, p.y, p.z);
      tipBall.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(tipBall.attributes.position.count).fill(1), 1));
      parts.push(tipBall);
      return;
    }
    const n = branches - (rnd() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 1.5;
      const nd = d.clone().add(new THREE.Vector3(Math.cos(a) * spread, 0, Math.sin(a) * spread)).normalize();
      grow(p, nd, L * (0.68 + rnd() * 0.2), r * 0.72, lvl - 1);
    }
  };
  for (let b = 0; b < base; b++) {
    const a = rnd() * 6.28;
    const tilt = base > 1 ? 0.5 : 0.15;
    grow(new THREE.Vector3(Math.cos(a) * 0.2 * (base > 1 ? 1 : 0), 0, Math.sin(a) * 0.2 * (base > 1 ? 1 : 0)), new THREE.Vector3(Math.cos(a) * tilt, 1, Math.sin(a) * tilt).normalize(), len, radius, depth);
  }
  // strip uvs so all parts merge; keep each part's own smooth normals
  // (recomputing after toNonIndexed would make every branch faceted)
  const clean = parts.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; });
  const geo = mergeGeometries(clean);
  const tip = geo.attributes.aTip;
  const col = new Float32Array(tip.count * 3);
  for (let i = 0; i < tip.count; i++) {
    _c.copy(c0).lerp(c1, Math.pow(tip.getX(i), 1.6));
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(geo, glowMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }, 'coral', { pores: 0.8, poreScale: 3.2 }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.scale.setScalar(scale);
  return mesh;
}

export function buildStaghorn(o) {
  const mesh = branchCoral({ seed: o.seed, scale: o.scale, color: o.color, depth: 3, branches: 3, len: 1.25, radius: 0.15, spread: 0.65, base: 3 });
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, 1.4 * o.scale, 0), r: 1.6 * o.scale }], spots: { peck: [new THREE.Vector3(0, 2.6 * o.scale, 0)] } };
}

export function buildBushCoral(o) {
  const mesh = branchCoral({ seed: o.seed, scale: o.scale, color: o.color, depth: 3, branches: 3, len: 0.6, radius: 0.1, spread: 0.9, upward: 0.2, base: 7 });
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, 0.7 * o.scale, 0), r: 1.2 * o.scale }], spots: { peck: [new THREE.Vector3(0, 1.4 * o.scale, 0)] } };
}

export function buildTableCoral(o) {
  const rnd = mulberry32(o.seed);
  const group = new THREE.Group();
  const c0 = new THREE.Color(o.color[0]), c1 = new THREE.Color(o.color[1]);
  const plates = [];
  for (let k = 0; k < 4; k++) {
    const R = 0.8 + rnd() * 0.45;
    const g = new THREE.CircleGeometry(R, 64, 0, Math.PI * (1.2 + rnd() * 0.6));
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const tip = new Float32Array(pos.count), col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const r = Math.hypot(x, z) / R, a = Math.atan2(z, x);
      const y = Math.sin(a * 7 + k) * 0.035 * r + r * r * 0.18 - r * 0.06;
      pos.setY(i, y);
      tip[i] = r;
      _c.copy(c0).lerp(c1, Math.pow(r, 3)).multiplyScalar(0.85 + 0.15 * Math.sin(a * 60) * r);
      col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
    }
    g.setAttribute('aTip', new THREE.BufferAttribute(tip, 1));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.rotateY(rnd() * 6.28);
    g.translate((rnd() - 0.5) * 0.8, k * 0.32, (rnd() - 0.5) * 0.6);
    g.deleteAttribute('uv');
    plates.push(g);
  }
  const mat = glowMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }, 'plate');
  const mesh = new THREE.Mesh(mergeGeometries(plates), mat);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  // supporting rock
  const rock = new THREE.Mesh(makeRockGeometry(o.seed + 50, 4), getRockMaterial());
  rock.scale.set(1.1, 1.4, 1.0); rock.position.y = -o.y;
  rock.castShadow = rock.receiveShadow = true;
  group.add(rock);
  mesh.position.y = 0;
  group.scale.setScalar(o.scale);
  group.userData.lift = o.y * o.scale;
  return { object: group, colliders: [{ c: new THREE.Vector3(0, 0, 0), r: 1.4 * o.scale }, { c: new THREE.Vector3(0, -o.y * o.scale * 0.7, 0), r: 1.2 * o.scale }], spots: { peck: [new THREE.Vector3(0, 0.6 * o.scale, 0)] } };
}

/* ---------------------------------------------------------------- swaying (anemone, plants) */
/**
 * trans: how much sunlight passes through (leaves glow when lit from behind)
 */
export function swayMaterial(params, variant, amp = 1, trans = 0) {
  const mat = new THREE.MeshStandardMaterial(params);
  mat.userData.variant = variant + (trans > 0 ? '-t' : '');
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, swayUniforms);
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.uniforms.uAmp = { value: amp };
    shader.uniforms.uTrans = { value: trans };
    if (trans > 0) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTrans;')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          // thin leaves: light arriving on the far side shines through, warmer and greener
          float through = max(0.0, -dot(normal, directionalLights[0].direction));
          float facing = pow(max(0.0, dot(normalize(vViewPosition), directionalLights[0].direction) * -1.0 + 0.6), 2.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (through * 0.75 + facing * 0.25) * uTrans * vec3(1.0, 1.08, 0.72);
        }
        #endif`);
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aT; attribute float aPhase;
        uniform float uTime, uAmp, uPushStrength, uGlow; uniform vec3 uPushPos; uniform vec2 uFlow;
        uniform vec4 uFish[6];
        varying float vT;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vT = aT;
        {
          vec4 wp0 = modelMatrix * vec4(transformed, 1.0);
          float bend = pow(aT, 1.7) * uAmp;
          float t = uTime;
          // the current: a slow surge that travels across the tank, so plants
          // lean in sequence like a wave passing, plus their own lazy sway
          float surge = sin(wp0.x * 0.35 - t * 0.55 + sin(wp0.z * 0.3 + t * 0.2)) * 0.5 + 0.5;
          surge = surge * surge;
          vec3 off = vec3(
            sin(t * 0.9 + aPhase + wp0.y * 0.35) * 0.42 + sin(t * 2.1 + aPhase * 1.7) * 0.1 + (uFlow.x * 2.0) * (0.6 + 0.9 * surge),
            0.0,
            sin(t * 0.7 + aPhase * 1.3 + wp0.x * 0.2) * 0.3 + uFlow.y * 2.0 * (0.6 + 0.9 * surge));
          // tips flutter quickly and a little out of step
          float tip = pow(aT, 3.0);
          off.x += sin(t * 5.3 + aPhase * 9.0 + wp0.y * 2.0) * 0.06 * tip;
          off.z += cos(t * 4.7 + aPhase * 7.0 + wp0.x * 2.0) * 0.06 * tip;
          // swimming fish push the leaves aside as they pass
          for (int k = 0; k < 6; k++) {
            vec3 fd = wp0.xyz - uFish[k].xyz;
            float ff = exp(-dot(fd, fd) * 0.9) * uFish[k].w;
            off.xz += normalize(fd.xz + 1e-4) * ff * 1.2;
          }
          vec3 d = wp0.xyz - uPushPos; d.y *= 0.5;
          float fall = exp(-dot(d, d) * 0.18) * uPushStrength;
          off.xz += normalize(d.xz + 1e-4) * fall * 2.4;
          off *= bend;
          off.y = -(abs(off.x) + abs(off.z)) * 0.25 * bend;   // keep length roughly constant
          mat3 inv = mat3(inverse(modelMatrix));
          transformed += inv * off;
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vT;\nuniform float uGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.05 + uGlow * 0.35) * vT * vT;');
  };
  return underwater(mat, { causticAmount: 0.8, sideCaustics: 0.5 });
}

export function buildAnemone(o) {
  const rnd = mulberry32(o.seed);
  const c0 = new THREE.Color(o.color[0]), c1 = new THREE.Color(o.color[1]);
  const parts = [];
  // tentacle profile with a bubble tip
  const prof = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    let r = 0.048 * (1 - 0.4 * t);
    if (t > 0.7) r += Math.sin(((t - 0.7) / 0.3) * Math.PI) * 0.03;   // bulb tip
    if (i === 12) r = 0.001;
    prof.push(new THREE.Vector2(r, t * 0.9));
  }
  const tentacle = new THREE.LatheGeometry(prof, 9);
  const N = 340;
  const up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < N; k++) {
    const g = tentacle.clone();
    const len = 0.8 + rnd() * 0.7;
    g.scale(1, len, 1);
    const ring = Math.sqrt(rnd()) * 0.85;
    const a = rnd() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(a) * (0.25 + ring * 0.9), 1, Math.sin(a) * (0.25 + ring * 0.9)).normalize();
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir));
    // curl outward along the length
    {
      const p = g.attributes.position;
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      for (let i = 0; i < p.count; i++) {
        const t = THREE.MathUtils.clamp(p.getY(i) / len, 0, 1);
        p.setX(i, p.getX(i) + out.x * t * t * 0.35 * (0.4 + ring));
        p.setZ(i, p.getZ(i) + out.z * t * t * 0.35 * (0.4 + ring));
        p.setY(i, p.getY(i) - t * t * 0.12 * ring);
        // a lazy S-bend so no two tentacles are straight
        const wob = Math.sin(t * 3.4 + a * 5.0) * 0.07 * t;
        p.setX(i, p.getX(i) - out.z * wob); p.setZ(i, p.getZ(i) + out.x * wob);
      }
    }
    g.computeVertexNormals();          // smooth, round tentacles (merging later must not facet them)
    g.translate(Math.cos(a) * ring, 0.35 + (1 - ring) * 0.08, Math.sin(a) * ring);
    const pos = g.attributes.position;
    const aT = new Float32Array(pos.count), aP = new Float32Array(pos.count), col = new Float32Array(pos.count * 3);
    const ph = rnd() * 6.28;
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp((pos.getY(i) - 0.3) / (len * 0.9), 0, 1);
      aT[i] = t; aP[i] = ph;
      _c.copy(c0).lerp(c1, Math.pow(t, 1.8));
      if (t > 0.82) _c.lerp(c1.clone().offsetHSL(0, -0.1, 0.18), (t - 0.82) / 0.18);   // pale glowing tips
      col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
    }
    g.setAttribute('aT', new THREE.BufferAttribute(aT, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(aP, 1));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  }
  // column / foot
  const col = new THREE.CylinderGeometry(0.85, 0.6, 0.45, 32, 2);
  col.translate(0, 0.2, 0);
  const cp = col.attributes.position;
  const z = (n) => new Float32Array(n);
  const ccol = new Float32Array(cp.count * 3);
  const cdark = c0.clone().multiplyScalar(0.55);
  for (let i = 0; i < cp.count; i++) { ccol[i * 3] = cdark.r; ccol[i * 3 + 1] = cdark.g; ccol[i * 3 + 2] = cdark.b; }
  col.setAttribute('aT', new THREE.BufferAttribute(z(cp.count), 1));
  col.setAttribute('aPhase', new THREE.BufferAttribute(z(cp.count), 1));
  col.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
  col.deleteAttribute('uv');
  parts.push(col.toNonIndexed());
  const geo = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  const mesh = new THREE.Mesh(geo, swayMaterial({ vertexColors: true, roughness: 0.28, metalness: 0 }, 'anemone', 0.7, 0.9));
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.scale.setScalar(o.scale * 1.15);
  return { object: mesh, colliders: [], spots: { home: [new THREE.Vector3(0, 0.95 * o.scale, 0)] } };
}

const PLANT_HUES = {
  green: { base: '#1f5a2a', tip: '#7fcf5a', width: 0.16, kind: 'ribbon' },
  lime: { base: '#2f6b1f', tip: '#b6e86a', width: 0.42, kind: 'sword' },
  red: { base: '#5a1f1a', tip: '#e2683c', width: 0.22, kind: 'sword' },
};

export function buildPlants(o) {
  const rnd = mulberry32(o.seed);
  const hue = PLANT_HUES[o.hue] || PLANT_HUES.green;
  const c0 = new THREE.Color(hue.base), c1 = new THREE.Color(hue.tip);
  const parts = [];
  const SEG = 14;
  for (let b = 0; b < o.count; b++) {
    const H = o.height * (0.45 + rnd() * 0.55);
    const wMax = hue.width * (0.7 + rnd() * 0.6);
    const lean = new THREE.Vector2((rnd() - 0.5) * 0.9, (rnd() - 0.5) * 0.6);
    const twist = (rnd() - 0.5) * 2.5;
    const root = new THREE.Vector3((rnd() - 0.5) * o.spread * 2, 0, (rnd() - 0.5) * o.spread * 1.4);
    const yaw = rnd() * Math.PI;
    const ph = rnd() * 6.28;
    const verts = [], idx = [], aT = [], aP = [], cols = [];
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG;
      const w = hue.kind === 'sword' ? wMax * Math.sin(Math.min(1, t * 1.15) * Math.PI) * (t < 0.12 ? t / 0.12 * 0.5 + 0.2 : 1) : wMax * (1 - t * 0.55) * Math.min(1, t * 8 + 0.3);
      const y = t * H;
      const cx = root.x + lean.x * t * t * H * 0.35;
      const cz = root.z + lean.y * t * t * H * 0.35;
      const ang = yaw + twist * t;
      const dx = Math.cos(ang) * w / 2, dz = Math.sin(ang) * w / 2;
      verts.push(cx - dx, y, cz - dz, cx + dx, y, cz + dz);
      aT.push(t, t); aP.push(ph, ph);
      _c.copy(c0).lerp(c1, Math.pow(t, 0.8)).multiplyScalar(0.85 + rnd() * 0.15);
      cols.push(_c.r, _c.g, _c.b, _c.r * 0.92, _c.g * 0.92, _c.b * 0.92);
      if (s < SEG) { const i = s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
    g.setAttribute('aPhase', new THREE.Float32BufferAttribute(aP, 1));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setIndex(idx);
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  const mat = swayMaterial({ vertexColors: true, roughness: 0.5, metalness: 0, side: THREE.DoubleSide }, 'plant', hue.kind === 'ribbon' ? 1.0 : 0.45);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, 0.8, 0), r: o.spread * 0.8 }], spots: { rest: [new THREE.Vector3(o.spread * 0.6, o.height * 0.3, o.spread * 0.9)] } };
}

/* ---------------------------------------------------------------- small things */
export function buildStarfish(o) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 0.62 : 0.24;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 4, curveSegments: 4 });
  geo.rotateX(-Math.PI / 2);
  const mat = underwater(new THREE.MeshStandardMaterial({ color: '#f08a4b', roughness: 0.8 }));
  const m = new THREE.Mesh(geo, mat);
  m.rotation.y = o.rot || 0;
  m.castShadow = m.receiveShadow = true;
  m.scale.setScalar(0.9);
  return { object: m, colliders: [], spots: {} };
}

export function buildShell(o) {
  const g = new THREE.SphereGeometry(0.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const a = Math.atan2(z, x);
    pos.setY(i, pos.getY(i) * 0.45 * (1 + 0.08 * Math.sin(a * 18)));
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, underwater(new THREE.MeshStandardMaterial({ color: '#f3e1d3', roughness: 0.55 })));
  m.rotation.y = o.rot || 0;
  m.castShadow = m.receiveShadow = true;
  return { object: m, colliders: [], spots: {} };
}

export function buildBubbler() {
  const g = new THREE.CylinderGeometry(0.35, 0.4, 0.3, 24);
  const m = new THREE.Mesh(g, underwater(new THREE.MeshStandardMaterial({ color: '#3a3f44', roughness: 0.9 })));
  m.position.y = 0.1;
  m.castShadow = true;
  return { object: m, colliders: [], spots: { emit: [new THREE.Vector3(0, 0.3, 0)] } };
}

export const DECOR_BUILDERS = {
  rock: buildRock, rockArch: buildRockArch, pebbles: buildPebbles, staghorn: buildStaghorn, bushCoral: buildBushCoral,
  tableCoral: buildTableCoral, anemone: buildAnemone, plants: buildPlants, starfish: buildStarfish, shell: buildShell, bubbler: buildBubbler,
};
