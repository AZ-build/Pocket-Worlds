import * as THREE from 'three';
import { canvasTexture } from '../../../core/textures.js';
import { underwater, waterUniforms } from '../caustics.js';
import { getScaleNormal, setFinRayStrength } from './species.js';
import { loadSculpt, loadedSculpt, sculptsEnabled } from './sculpts.js';

/**
 * Procedural fish built from a species description:
 *   body  — lofted elliptical cross-sections along a profile curve
 *   fins  — grids between a base line on the body and an outline, so they
 *           can bend, ripple and trail
 *   eyes  — glossy spheres with a painted iris
 * All parts share one vertex "swim" deformation (travelling body wave,
 * turn bend, fin flutter, puffing) driven by a handful of uniforms.
 */

function catmull(points, t, k) {
  // points: [[t, ...values]] sorted by t; returns interpolated values[k]
  if (t <= points[0][0]) return points[0][k];
  const n = points.length;
  if (t >= points[n - 1][0]) return points[n - 1][k];
  let i = 0;
  while (i < n - 2 && t > points[i + 1][0]) i++;
  const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(n - 1, i + 2)];
  const u = (t - p1[0]) / (p2[0] - p1[0]);
  const a = p1[k], b = p2[k];
  const m1 = (p2[k] - p0[k]) / (p2[0] - p0[0] || 1) * (p2[0] - p1[0]);
  const m2 = (p3[k] - p1[k]) / (p3[0] - p1[0] || 1) * (p2[0] - p1[0]);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * b + (u3 - u2) * m2;
}

export function bodyAt(sp, t) {
  return { hh: catmull(sp.profile, t, 1), hw: catmull(sp.profile, t, 2), y: sp.profile[0].length > 3 ? catmull(sp.profile, t, 3) : 0 };
}

function buildBody(sp) {
  const SEG_T = 48, SEG_R = 28;
  const verts = [], uvs = [], idx = [], part = [];
  for (let i = 0; i <= SEG_T; i++) {
    const t = Math.pow(i / SEG_T, 1.15);
    const { hh, hw, y } = bodyAt(sp, t);
    const x = 0.5 - t;
    // round the nose
    const nose = i === 0 ? 0 : 1;
    for (let j = 0; j <= SEG_R; j++) {
      const th = (j / SEG_R) * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      // flatter back, fuller belly
      const yy = c > 0 ? c * hh : c * hh * (sp.belly ?? 1.0);
      verts.push(x, (y + yy) * nose, s * hw * nose);
      uvs.push(t, j / SEG_R);
      part.push(0, 0);
    }
  }
  for (let i = 0; i < SEG_T; i++) for (let j = 0; j < SEG_R; j++) {
    const a = i * (SEG_R + 1) + j, b = a + SEG_R + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aFin', new THREE.Float32BufferAttribute(part, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return withWhite(g);
}

// Materials always read vertex colours (baked AO on sculpted fish), so the
// procedural fallback carries plain white ones and swapping never recompiles.
function withWhite(g) {
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
  return g;
}

/**
 * Fin = grid between base(u) and edge(u). fin.base / fin.edge are arrays of
 * [x, y] in body-length units (x: 0.5 = nose, -0.5 = tail end of body).
 * kind: 0 median (dorsal/anal/caudal) · 1 paired (pectoral/pelvic)
 */
function resample(pts, u) {
  const n = pts.length - 1;
  const f = u * n, i = Math.min(n - 1, Math.floor(f)), k = f - i;
  return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k];
}
function smoothPts(pts, iters = 2) {
  let p = pts;
  for (let it = 0; it < iters; it++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

function buildFin(fin) {
  const NU = fin.nu || 16, NS = fin.ns || 8;
  const base = smoothPts(fin.base, 1), edge = smoothPts(fin.edge, 2);
  const verts = [], uvs = [], idx = [], aFin = [];
  const side = fin.side || 0;
  const z0 = fin.z || 0;
  for (let i = 0; i <= NU; i++) {
    const u = i / NU;
    const b = resample(base, u), e = resample(edge, u);
    for (let j = 0; j <= NS; j++) {
      const s = j / NS;
      let x = b[0] + (e[0] - b[0]) * s, y = b[1] + (e[1] - b[1]) * s;
      let z = z0;
      if (side) z = side * (z0 + s * (fin.splay ?? 0.08)); // paired fins splay out from the body
      // slight cupping
      z += (fin.cup || 0) * Math.sin(u * Math.PI) * s * (side || 1);
      verts.push(x, y, z);
      uvs.push(s, u);
      aFin.push(s, fin.kind === 1 ? side : (fin.tail ? 2 : 0));
    }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NS; j++) {
    const a = i * (NS + 1) + j, b = a + NS + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aFin', new THREE.Float32BufferAttribute(aFin, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------------------------------------------------------------- swim shader */
function patchSwim(material, u, variant) {
  material.userData.variant = variant;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aFin;
        uniform float uPhase, uAmp, uBend, uFlutter, uInflate, uFinFlow, uTime, uPitchBend, uFinPhase;
        vec3 swim(vec3 p, float flex, float kind) {
          float tb = clamp(0.5 - p.x, 0.0, 1.8);
          // inflate (puffers): body vertices move toward a sphere
          if (uInflate > 0.0) {
            vec3 c = vec3(0.08, 0.0, 0.0);
            vec3 d = p - c;
            float isBody = 1.0 - step(0.5, flex + abs(kind));
            float R = 0.36;
            vec3 sp = c + normalize(d) * R * (0.85 + 0.15 * length(d) / R);
            p = mix(p, sp, uInflate * (isBody * 0.9 + 0.1));
          }
          // breathing: gill covers flare and the mouth works, a little faster when tired
          float isHead = 1.0 - step(0.5, flex + abs(kind));
          float br = sin(uTime * (5.5 + uAmp * 30.0) + uFinPhase);
          // gill flare sits behind the eye, so the skin never swallows it
          float gill = isHead * smoothstep(0.2, 0.26, tb) * (1.0 - smoothstep(0.28, 0.36, tb)) * (0.5 + 0.5 * br);
          p.z *= 1.0 + gill * 0.035;
          p.y -= isHead * step(p.y, 0.0) * (1.0 - smoothstep(0.0, 0.07, tb)) * (0.5 + 0.5 * br) * 0.012;
          float env = 0.025 + 0.22 * tb * tb;
          float wave = sin(tb * 5.2 - uPhase);
          p.z += uAmp * env * wave;
          p.z += uBend * tb * tb;
          p.y += uPitchBend * tb * tb;
          // fins trail and ripple
          float trail = flex * flex;
          p.z += trail * uFinFlow * sin(tb * 4.0 + flex * 2.4 - uPhase * 0.85 + uFinPhase);
          p.z += trail * uAmp * 0.6 * sin(tb * 5.2 - uPhase - flex * 1.6);
          // paired fins flap around their base
          if (abs(kind) > 0.5 && abs(kind) < 1.5) {
            float flap = sin(uTime * uFlutter + kind * 1.3 + uFinPhase) * 0.5 + 0.35;
            p.z += kind * flex * flap * 0.09;
            p.x -= flex * flap * 0.03;
          }
          return p;
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = swim(transformed, aFin.x, aFin.y);`);
    prev?.(shader, r);
  };
  const base = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => 'swim-' + variant + (base ? base() : '');
  return material;
}

function makeEyeGeometry(r) {
  const g = new THREE.SphereGeometry(r, 24, 16);
  // planar uv facing +z (outwards) so the painted iris sits on the side
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / r * 0.5 + 0.5, pos.getY(i) / r * 0.5 + 0.5);
  g.scale(1, 1, 0.8);
  return g;
}

function eyeTexture(iris = '#d9a441', ring = '#2a1a08') {
  // fish have no visible white: the iris fills the eye, around a big pupil
  return canvasTexture(128, 128, (g, w) => {
    const cx = w / 2, cy = w / 2;
    g.fillStyle = ring; g.fillRect(0, 0, w, w);
    const grd = g.createRadialGradient(cx, cy, 18, cx, cy, 60);
    grd.addColorStop(0, iris); grd.addColorStop(0.55, iris); grd.addColorStop(0.85, ring); grd.addColorStop(1, '#050505');
    g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, 62, 0, Math.PI * 2); g.fill();
    // flecks and fibres in the iris
    g.globalAlpha = 0.35; g.strokeStyle = ring; g.lineWidth = 1.5;
    for (let a = 0; a < 56; a++) { const t = (a / 56) * Math.PI * 2; g.beginPath(); g.moveTo(cx + Math.cos(t) * 30, cy + Math.sin(t) * 30); g.lineTo(cx + Math.cos(t) * 50, cy + Math.sin(t) * 50); g.stroke(); }
    g.globalAlpha = 0.25; g.fillStyle = '#fff6d0';
    for (let a = 0; a < 24; a++) { const t = a * 2.4; g.beginPath(); g.arc(cx + Math.cos(t) * (34 + (a % 5) * 3), cy + Math.sin(t) * (34 + (a % 5) * 3), 1.5, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
    // pupil with a soft edge
    const pg = g.createRadialGradient(cx, cy, 22, cx, cy, 30);
    pg.addColorStop(0, '#020202'); pg.addColorStop(1, 'rgba(2,2,2,0)');
    g.fillStyle = pg; g.beginPath(); g.arc(cx, cy, 30, 0, Math.PI * 2); g.fill();
    // a small painted catch-light keeps it alive in dim light (the clearcoat adds the real one)
    // crisp catch-lights: the single biggest cue that an eye is wet and alive
    const cl = g.createRadialGradient(cx - 12, cy + 13, 0, cx - 12, cy + 13, 11);
    cl.addColorStop(0, 'rgba(255,255,255,1)'); cl.addColorStop(0.55, 'rgba(255,255,255,0.95)'); cl.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cl; g.beginPath(); g.arc(cx - 12, cy + 13, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.arc(cx + 10, cy - 11, 3.5, 0, Math.PI * 2); g.fill();
    // bright lower iris rim where light focuses through the lens
    g.strokeStyle = 'rgba(255,240,200,0.25)'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, 44, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  });
}

/** Anatomy every species shares, painted over its colours: gill cover, lips. */
function paintAnatomy(g, w, h, sp) {
  const u = (sp.gill ?? sp.eye.t + 0.11) * w;
  for (const flip of [false, true]) {
    g.save();
    if (flip) { g.translate(0, h); g.scale(1, -1); }
    const H = h / 2;
    const arc = (dx, color, lw) => {
      g.strokeStyle = color; g.lineWidth = lw; g.beginPath();
      g.moveTo(u + dx, H * 0.1); g.quadraticCurveTo(u + dx + w * 0.045, H * 0.55, u + dx - w * 0.01, H * 0.98); g.stroke();
    };
    arc(0, 'rgba(0,0,0,0.07)', 12);   // soft shadowed groove, not a hard seam
    arc(0, 'rgba(0,0,0,0.14)', 4);
    arc(5, 'rgba(255,255,255,0.1)', 4);
    g.restore();
  }
  // darker lips at the very nose
  const lg = g.createLinearGradient(0, 0, w * 0.035, 0);
  lg.addColorStop(0, 'rgba(20,10,5,0.55)'); lg.addColorStop(1, 'rgba(20,10,5,0)');
  g.fillStyle = lg; g.fillRect(0, 0, w * 0.035, h);
}

/**
 * Skin & fin shading on top of the physical material:
 *  - rim: water-coloured light wrapping the silhouette (they sit *in* water)
 *  - wrap: soft terminator, like light scattering just under the skin
 *  - trans: fins glow when the sun is behind them
 */
function patchSkin(material, { rim = 0.5, wrap = 0.25, trans = 0, transColor = '#ffffff', belly = 0, glint = 0, edge = 0 } = {}) {
  const prev = material.onBeforeCompile;
  const skin = (material.userData.skin = { value: new THREE.Vector3(rim, wrap, trans) });
  const bellyU = { value: belly };
  material.onBeforeCompile = (shader, r) => {
    prev?.(shader, r);
    shader.uniforms.uRimColor = waterUniforms.uRimColor;
    shader.uniforms.uSkin = skin;
    shader.uniforms.uTransColor = { value: new THREE.Color(transColor) };
    shader.uniforms.uBelly = bellyU;
    shader.uniforms.uGlint = { value: new THREE.Vector2(glint, edge) };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
      uniform vec3 uRimColor, uSkin, uTransColor;
      uniform float uBelly;
      uniform vec2 uGlint;
      float scaleHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef USE_NORMALMAP
        // scale rims read in the colour too, not only in the highlights
        float scaleTilt = 1.0 - texture2D(normalMap, vNormalMapUv).z;
        diffuseColor.rgb *= 1.0 - clamp(scaleTilt * 3.0, 0.0, 1.0) * uGlint.y;
      #endif`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        vec3 V = normalize(vViewPosition);
        float ndv = abs(dot(normal, V));
        float fres = pow(1.0 - ndv, 3.0);
        reflectedLight.indirectDiffuse += uRimColor * fres * uSkin.x * 2.0;
        // countershading: real fish bellies are silvery mirrors that throw back the bright sand and water
        float down = clamp(-(vec4(normal, 0.0) * viewMatrix).y, 0.0, 1.0);
        reflectedLight.indirectSpecular += mix(vec3(0.75, 0.85, 0.9), diffuseColor.rgb, 0.5) * down * down * uBelly * (0.4 + fres);
        #if NUM_DIR_LIGHTS > 0
          vec3 L = directionalLights[0].direction;
          float ndl = dot(normal, L);
          float w = max(0.0, (ndl + 0.5) / 1.5); w *= w;
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (w - max(ndl, 0.0)) * uSkin.y;
          float through = max(0.0, -ndl) + pow(max(0.0, dot(V, L)), 4.0) * 0.6;
          reflectedLight.directDiffuse += diffuseColor.rgb * uTransColor * directionalLights[0].color * through * uSkin.z;
          #ifdef USE_NORMALMAP
            // glitter: every scale is a tiny mirror with its own tilt, so a few flash as the fish turns
            vec2 cell = vNormalMapUv * 8.0;
            cell.x -= mod(floor(cell.y), 2.0) * 0.5;
            vec2 id = floor(cell);
            vec3 tilt = vec3(scaleHash(id), scaleHash(id + 17.3), scaleHash(id + 41.9)) * 2.0 - 1.0;
            vec3 gn = normalize(normal + tilt * 0.45);
            vec2 f = fract(cell) - 0.5;
            float round_ = 1.0 - smoothstep(0.12, 0.42, length(f));
            float g = pow(max(dot(reflect(-L, gn), V), 0.0), 28.0) * step(0.0, ndl) * round_ * round_ * 0.6;
            reflectedLight.directSpecular += directionalLights[0].color * g * uGlint.x * mix(vec3(1.0), diffuseColor.rgb * 1.6 + 0.2, 0.35);
          #endif
        #endif
      }`);
  };
  const base = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => 'skin-' + (base ? base() : '');
  return material;
}

const texCache = new Map();
// sculpted fins have real pleated rays, so their painted rays are kept faint
function finTexture(sp, sculpted) {
  return canvasTexture(512, 256, (g, w, h) => { setFinRayStrength(sculpted ? 0.35 : 1); sp.paintFin(g, w, h); setFinRayStrength(1); });
}
function speciesTextures(sp) {
  if (texCache.has(sp.id)) return texCache.get(sp.id);
  const body = canvasTexture(1024, 512, (g, w, h) => { sp.paintBody(g, w, h); paintAnatomy(g, w, h, sp); });
  const fin = sculpts.get(sp.id)?.finTex || finTexture(sp, false);
  const eye = eyeTexture(sp.eye.iris, sp.eye.ring);
  const rough = sp.paintRough ? canvasTexture(512, 256, (g, w, h) => sp.paintRough(g, w, h), { srgb: false }) : null;
  const t = { body, fin, eye, rough };
  texCache.set(sp.id, t);
  return t;
}

export class FishModel {
  constructor(sp, { size = sp.size, detail = 2 } = {}) {
    this.sp = sp;
    this.size = size;
    this.group = new THREE.Group();     // positioned & oriented by the brain
    this.pivot = new THREE.Group();     // scale + roll live here
    this.group.add(this.pivot);
    this.pivot.scale.setScalar(size);

    this.uniforms = {
      uPhase: { value: Math.random() * 10 }, uAmp: { value: 0.05 }, uBend: { value: 0 }, uFlutter: { value: 6 },
      uInflate: { value: 0 }, uFinFlow: { value: sp.finFlow ?? 0.02 }, uTime: waterUniforms.uTime, uPitchBend: { value: 0 },
      uFinPhase: { value: Math.random() * 6 },
    };
    const sculpt = sculptState(sp);   // Blender meshes, when they've arrived
    const tex = speciesTextures(sp);
    const scaleN = getScaleNormal().clone();

    const bodyMat = new THREE.MeshPhysicalMaterial({
      map: tex.body, roughness: tex.rough ? 1 : (sp.roughness ?? 0.42), metalness: tex.rough ? 1 : (sp.metalness ?? 0.0),
      roughnessMap: tex.rough, metalnessMap: tex.rough,
      clearcoat: sp.clearcoat ?? 0.5, clearcoatRoughness: 0.16, envMapIntensity: 1.3,
      iridescence: sp.iridescence ?? 0.2, iridescenceIOR: 1.6, iridescenceThicknessMinimum: 180, iridescenceThicknessMaximum: 520,
      normalMap: scaleN, normalScale: new THREE.Vector2(sp.scaleDepth ?? 0.55, sp.scaleDepth ?? 0.55),
      sheen: sp.sheen ?? 0.0, sheenColor: new THREE.Color(sp.sheenColor || '#ffffff'), vertexColors: true,
    });
    scaleN.repeat.set(sp.scaleRepeat?.[0] ?? 22, sp.scaleRepeat?.[1] ?? 9);
    underwater(bodyMat, { causticAmount: 0.6, sideCaustics: 0.5 });
    patchSkin(bodyMat, { rim: sp.rim ?? 0.45, wrap: 0.45, trans: 0.12, transColor: sp.glowColor || '#ffb080', belly: sp.bellySheen ?? 0.35, glint: sp.glint ?? 0.6, edge: sp.scaleEdge ?? 0.12 });
    patchSwim(bodyMat, this.uniforms, 'body');
    this.body = new THREE.Mesh(sculpt.ready ? sculpt.body : buildBodyCached(sp), bodyMat);
    this.body.castShadow = true;
    this.body.receiveShadow = false;
    this.pivot.add(this.body);

    const finMat = new THREE.MeshPhysicalMaterial({
      map: tex.fin, transparent: true, side: THREE.DoubleSide, roughness: 0.35, depthWrite: false,
      alphaTest: 0.02, iridescence: sp.finIridescence ?? 0.15, iridescenceIOR: 1.5, clearcoat: 0.2, vertexColors: true,
    });
    underwater(finMat, { causticAmount: 0.5, sideCaustics: 0.6 });
    patchSkin(finMat, { rim: 0.3, wrap: 0.5, trans: sp.finGlow ?? 0.9 });
    patchSwim(finMat, this.uniforms, 'fin');
    this.fins = new THREE.Mesh(sculpt.ready ? sculpt.fins : buildFinsCached(sp), finMat);
    this.fins.castShadow = true;
    this.fins.renderOrder = 2;
    this.pivot.add(this.fins);

    // wet, domed eyes: a mirror-smooth clearcoat picks up the tank's light like a cornea
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: tex.eye, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.0, envMapIntensity: 2.2, specularIntensity: 1, ior: 1.38 });
    patchSwim(eyeMat, this.uniforms, 'eye');
    const eyeR = sp.eye.r * (sp.eye.scale ?? 1.3);
    const eg = makeEyeGeometry(eyeR);
    eg.setAttribute('aFin', new THREE.Float32BufferAttribute(new Float32Array(eg.attributes.position.count * 2), 2));
    const { hw } = bodyAt(sp, sp.eye.t);
    for (const s of [1, -1]) {
      const e = new THREE.Mesh(eg, eyeMat);
      e.position.set(0.5 - sp.eye.t, sp.eye.y, s * (hw * 0.86 - (eyeR - sp.eye.r) * 0.45));
      if (s < 0) e.rotation.y = Math.PI;
      e.rotation.y += s * (sp.eye.forward ?? 0.25);
      this.pivot.add(e);
    }
    // or swap them in when they land
    if (!sculpt.ready) sculpt.waiting.add(this);
  }

  _useSculpt(s) {
    this.body.geometry = s.body;
    this.fins.geometry = s.fins;
    this.fins.material.map = s.finTex;
  }

  /** speed in body lengths / s drives tail beat; turn in rad/s drives bend */
  animate(dt, { speed = 0.5, turn = 0, pitch = 0, wiggle = 1, inflate = 0, thrust = 0, coast = 0 }) {
    const u = this.uniforms;
    // tail beats harder while speeding up and almost stops while gliding,
    // instead of a constant metronome wag
    const effort = THREE.MathUtils.clamp(0.55 + thrust * 0.9 - coast * 0.35, 0.18, 1.6);
    const beatHz = (0.9 + speed * 1.5) * wiggle * (0.65 + 0.35 * effort);
    u.uPhase.value += dt * beatHz * Math.PI * 2;
    const ampTarget = (0.02 + Math.min(speed, 3) * 0.035) * effort;
    u.uAmp.value += (ampTarget - u.uAmp.value) * Math.min(1, dt * 3);
    // turns: the body curves into a C, front leading
    u.uBend.value += (THREE.MathUtils.clamp(-turn * 0.14, -0.4, 0.4) - u.uBend.value) * Math.min(1, dt * 4);
    u.uPitchBend.value += (THREE.MathUtils.clamp(pitch * 0.05, -0.1, 0.1) - u.uPitchBend.value) * Math.min(1, dt * 4);
    // pectorals scull faster when hovering (that's how fish hold position)
    const hover = 1 - THREE.MathUtils.smoothstep(speed, 0.15, 0.8);
    u.uFlutter.value = (this.sp.pectoralHz ?? 7) * (0.75 + 0.5 * hover);
    u.uFinFlow.value = (this.sp.finFlow ?? 0.02) * (1 + coast * 0.6);
    u.uInflate.value += (inflate - u.uInflate.value) * Math.min(1, dt * (inflate > u.uInflate.value ? 7 : 1.5));
    // each tail stroke shoves the fish forward a touch: thrust comes in pulses, twice per beat
    this.pivot.position.x = Math.sin(u.uPhase.value * 2) * u.uAmp.value * 0.35 * this.pivot.scale.x;
  }

  dispose() {
    sculptState(this.sp).waiting.delete(this);
    this.body.material.dispose(); this.fins.material.dispose();
  }
}

const bodyCache = new Map(), finCache = new Map();
function buildBodyCached(sp) { if (!bodyCache.has(sp.id)) bodyCache.set(sp.id, buildBody(sp)); return bodyCache.get(sp.id); }
function buildFinsCached(sp) {
  if (!finCache.has(sp.id)) {
    const geos = sp.fins.map((f) => buildFin(f));
    const pos = [], uv = [], fin = [], idx = [];
    let off = 0;
    for (const g of geos) {
      pos.push(...g.attributes.position.array); uv.push(...g.attributes.uv.array); fin.push(...g.attributes.aFin.array);
      for (const i of g.index.array) idx.push(i + off);
      off += g.attributes.position.count;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    finCache.set(sp.id, withWhite(g));
  }
  return finCache.get(sp.id);
}

/* ---------------------------------------------------------------- sculpted meshes */
const sculpts = new Map();
function sculptState(sp) {
  if (sculpts.has(sp.id)) return sculpts.get(sp.id);
  const st = { ready: false, waiting: new Set() };
  sculpts.set(sp.id, st);
  const arrive = (geo) => {
    if (!geo || st.ready) return;
    Object.assign(st, geo, { ready: true, finTex: finTexture(sp, true) });
    for (const m of st.waiting) m._useSculpt(st);
    st.waiting.clear();
    // the procedural versions are no longer needed: free their GPU memory
    bodyCache.get(sp.id)?.dispose(); finCache.get(sp.id)?.dispose();
    bodyCache.set(sp.id, st.body); finCache.set(sp.id, st.fins);
    const t = texCache.get(sp.id);
    if (t) { t.fin.dispose(); t.fin = st.finTex; }
  };
  if (sculptsEnabled()) {
    // usually already here (the world preloads them); otherwise swap in when they land
    const now = loadedSculpt(sp.id);
    if (now !== undefined) arrive(now);
    else loadSculpt(sp.id).then(arrive);
  }
  return st;
}
