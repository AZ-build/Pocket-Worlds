import * as THREE from 'three';

/**
 * SkinnedBody: one smooth, seamless skin for a procedural creature.
 *
 * The creatures are built from simple parts (ellipsoids, capsules, a tube for
 * the tail) hung on a Rig. That is great for animation, but the seams between
 * parts make them look like toys. So, offline, we:
 *   1. dump every body part in a "bind" pose (dumpRig, run by tools/dump-rig.js)
 *   2. fuse them in Blender into one remeshed, smoothed surface, and give every
 *      vertex colours + weights from the parts it came from (tools/blender/body.py)
 *   3. load that surface here as a SkinnedMesh whose "bones" simply follow the
 *      rig's own nodes (and the simulated tail), so all the existing animation
 *      and behaviour code drives the new body unchanged.
 * Eyes, claws, ears, wings and other small or shiny parts stay as they were.
 */

const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _q = new THREE.Quaternion(), _d = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1), _one = new THREE.Vector3(1, 1, 1);

/** the rig nodes that become bones, in a fixed order */
export function rigDrivers(rig) {
  const out = [['hips', rig.hips], ['body', rig.body], ['chest', rig.chest], ['neck', rig.neck], ['head', rig.head]];
  if (rig.jaw) out.push(['jaw', rig.jaw]);
  for (const k of ['fl', 'fr', 'bl', 'br']) { const l = rig.limbs[k]; out.push([k + '0', l.root], [k + '1', l.joint], [k + '2', l.end]); }
  rig.ears.forEach((e, i) => out.push(['ear' + i, e.group]));
  if (rig.tail) for (let i = 0; i < rig.tailN - 1; i++) out.push(['tail' + i, null]);
  return out;
}

const TRUNK = /^(hips|body|chest|neck|head|fl[0-2]|fr[0-2]|bl[0-2]|br[0-2])$/;

function driverOf(obj, map) {
  for (let o = obj.parent; o; o = o.parent) { if (o.userData.rigidPart) return null; const n = map.get(o); if (n) return n; }
  return null;
}

/** is this part fused into the skin (true) or left as its own rigid mesh? */
export function isSkinPart(mesh, driver) {
  if (!driver || !TRUNK.test(driver)) return false;
  const m = mesh.material;
  if (!m || Array.isArray(m) || m.isMeshBasicMaterial || m.transparent || m.userData?.keepRigid) return false;
  if (!m.userData?.skin && (m.clearcoat > 0.3 || m.roughness < 0.45)) return false; // eyes, noses, claws: keep crisp
  if (/^(Cone|Tube|Shape|Plane|Extrude|Ring|Circle)Geometry$/.test(mesh.geometry.type)) return false; // ears, antennae, horns, wings
  mesh.geometry.computeBoundingSphere();
  const s = mesh.geometry.boundingSphere.radius * Math.max(mesh.scale.x, mesh.scale.y, mesh.scale.z);
  return s > 0.025;
}

function tailMatrix(rig, i, out) {
  const P = rig.tailPts;
  const a = P[i], b = P[Math.min(i + 1, P.length - 1)];
  _d.subVectors(b, a).normalize();
  _q.setFromUnitVectors(_z, _d);
  return out.compose(a, _q, _one);
}

function sampleMap(map, uv) {
  const img = map?.image;
  if (!img || !img.getContext) return null;
  if (!img._px) img._px = img.getContext('2d').getImageData(0, 0, img.width, img.height);
  const x = Math.min(img.width - 1, Math.max(0, Math.floor(uv.x * img.width)));
  const y = Math.min(img.height - 1, Math.max(0, Math.floor((map.flipY ? 1 - uv.y : uv.y) * img.height)));
  const i = (y * img.width + x) * 4, d = img._px.data;
  return new THREE.Color().setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace);
}

/** dev tool: describe the rig's body parts in its current pose (call after rig.update) */
function markRigid(rig) { for (const w of rig.wings) w.group.userData.rigidPart = true; }

export function dumpRig(rig) {
  markRigid(rig);
  rig.group.updateMatrixWorld(true);
  const invG = _inv.copy(rig.group.matrixWorld).invert();
  const drivers = rigDrivers(rig);
  const map = new Map(drivers.filter(([, n]) => n).map(([k, n]) => [n, k]));
  const names = drivers.map(([k]) => k);
  const bind = drivers.map(([k, n], i) => (n ? _m.multiplyMatrices(invG, n.matrixWorld) : _m.multiplyMatrices(invG, tailMatrix(rig, i - names.indexOf('tail0'), new THREE.Matrix4()))).toArray());
  const prims = [];
  const v = new THREE.Vector3(), uv = new THREE.Vector2();
  rig.group.traverse((o) => {
    if (!o.isMesh) return;
    const d = driverOf(o, map);
    if (!isSkinPart(o, d)) return;
    const g = o.geometry, pos = g.attributes.position, uva = g.attributes.uv, mat = o.material;
    const M = new THREE.Matrix4().multiplyMatrices(invG, o.matrixWorld);
    const P = [], C = [];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(M); P.push(+v.x.toFixed(5), +v.y.toFixed(5), +v.z.toFixed(5));
      const c = mat.color.clone();
      if (mat.map && uva) { const s = sampleMap(mat.map, uv.fromBufferAttribute(uva, i)); if (s) c.multiply(s); }
      C.push(+c.r.toFixed(4), +c.g.toFixed(4), +c.b.toFixed(4));
    }
    const idx = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    prims.push({ driver: names.indexOf(d), pos: P, col: C, idx });
  });
  // the tail: a capsule chain along the simulated points, each vertex tied to its segment
  if (rig.tail) {
    const pts = rig.tailPts.map((p) => p.clone().applyMatrix4(invG));
    const sc = rig.spec.scale || 1, t = rig.spec.tail, n = pts.length, t0 = names.indexOf('tail0');
    const radial = 14, P = [], C = [], D = [], idx = [];
    const ring = (center, dir, r, col, drv) => {
      const up = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const a = new THREE.Vector3().crossVectors(dir, up).normalize(), b = new THREE.Vector3().crossVectors(a, dir).normalize();
      for (let k = 0; k < radial; k++) {
        const th = (k / radial) * Math.PI * 2;
        const p = center.clone().addScaledVector(a, Math.cos(th) * r).addScaledVector(b, Math.sin(th) * r);
        P.push(p.x, p.y, p.z); C.push(col.r, col.g, col.b); D.push(drv);
      }
    };
    const steps = 4; // rings per segment
    let rings = 0;
    for (let i = 0; i < n - 1; i++) {
      for (let s = 0; s < steps; s++) {
        const f = s / steps, u = (i + f) / (n - 1);
        const c = pts[i].clone().lerp(pts[i + 1], f), dir = pts[i + 1].clone().sub(pts[i]).normalize();
        const col = t.color(u); const cc = col.isColor ? col : new THREE.Color(col);
        ring(c, dir, (t.radius(u) * sc) / sc /* group space */, cc, t0 + i);
        rings++;
      }
    }
    const last = pts[n - 1], ldir = last.clone().sub(pts[n - 2]).normalize(), lc = t.color(1);
    ring(last, ldir, t.radius(1) * 0.8, lc.isColor ? lc : new THREE.Color(lc), t0 + n - 2); rings++;
    for (let r = 0; r < rings - 1; r++) for (let k = 0; k < radial; k++) {
      const a = r * radial + k, b = r * radial + ((k + 1) % radial), c = a + radial, d = b + radial;
      idx.push(a, c, b, b, c, d);
    }
    // caps
    const capC = (ri, center, flip) => { const ci = P.length / 3; P.push(center.x, center.y, center.z); const col = C.slice(ri * radial * 3, ri * radial * 3 + 3); C.push(...col); D.push(D[ri * radial]); for (let k = 0; k < radial; k++) { const a = ri * radial + k, b = ri * radial + ((k + 1) % radial); if (flip) idx.push(ci, b, a); else idx.push(ci, a, b); } };
    capC(0, pts[0], false); capC(rings - 1, last.clone().addScaledVector(ldir, t.radius(1) * 0.8), true);
    prims.push({ driver: -1, drivers: D, pos: P.map((x) => +x.toFixed(5)), col: C.map((x) => +x.toFixed(4)), idx });
  }
  return { names, bind, prims };
}

/* ------------------------------------------------------------------ runtime */
const cache = new Map();
export function fetchBody(url) {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error('body ' + r.status); return r.arrayBuffer(); }));
  return cache.get(url);
}

function parse(buf) {
  const dv = new DataView(buf);
  const hl = dv.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
  let o = 4 + hl; o = (o + 3) & ~3;
  const take = (Ctor, n) => { const a = new Ctor(buf, o, n); o += a.byteLength; o = (o + 3) & ~3; return a; };
  const n = head.n;
  const position = take(Float32Array, n * 3);
  const normal = take(Int8Array, n * 3);
  const color = take(Uint8Array, n * 3);
  const skinIndex = take(Uint8Array, n * 4);
  const skinWeight = take(Uint8Array, n * 4);
  const index = head.idx32 ? take(Uint32Array, head.nIdx) : take(Uint16Array, head.nIdx);
  return { head, position, normal, color, skinIndex, skinWeight, index };
}

/**
 * Give a rig its smooth skin. `material` gets vertexColors. Returns the
 * SkinnedBody (rig.skinned) so callers can add fur etc.
 */
export function attachBody(rig, buf, material) {
  const d = parse(buf);
  markRigid(rig);
  const drivers = rigDrivers(rig);
  const names = drivers.map(([k]) => k);
  if (d.head.names.join() !== names.join()) throw new Error('skinned body does not match this rig');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(d.normal, 3, true));
  let col = d.color;
  if (d.head.srgb) { // decode sRGB-stored colours to linear floats
    const lut = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; lut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    col = new Float32Array(d.color.length); for (let i = 0; i < col.length; i++) col[i] = lut[d.color[i]];
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, !d.head.srgb));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(d.skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(d.skinWeight, 4, true));
  g.setIndex(new THREE.BufferAttribute(d.index, 1));
  g.computeBoundingSphere();

  const bones = names.map((k) => { const b = new THREE.Bone(); b.name = k; b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
  const inverses = d.head.bind.map((a) => new THREE.Matrix4().fromArray(a).invert());
  const skeleton = new THREE.Skeleton(bones, inverses);
  material.vertexColors = true;
  const mesh = new THREE.SkinnedMesh(g, material);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bindMatrix.identity(); mesh.bindMatrixInverse.identity();
  mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.name = 'skin';
  rig.group.add(mesh);

  // hide the parts that the skin replaces
  const map = new Map(drivers.filter(([, n]) => n).map(([k, n]) => [n, k]));
  rig.group.traverse((o) => { if (o.isMesh && o !== mesh && isSkinPart(o, driverOf(o, map))) o.visible = false; });
  if (rig.tail) rig.tail.mesh.visible = false;

  const t0 = names.indexOf('tail0');
  const body = {
    mesh, skeleton, bones, geometry: g, extra: [],
    update() {
      _inv.copy(rig.group.matrixWorld).invert();
      for (let i = 0; i < bones.length; i++) {
        const node = drivers[i][1];
        if (node) bones[i].matrixWorld.multiplyMatrices(_inv, node.matrixWorld);
        else bones[i].matrixWorld.multiplyMatrices(_inv, tailMatrix(rig, i - t0, _m));
      }
    },
    /** another SkinnedMesh sharing this skeleton (fur shells, outlines…) */
    addLayer(material, geometry = g) {
      const m = new THREE.SkinnedMesh(geometry, material);
      m.bind(skeleton, new THREE.Matrix4());
      m.bindMode = THREE.DetachedBindMode; m.bindMatrix.identity(); m.bindMatrixInverse.identity();
      m.frustumCulled = false;
      rig.group.add(m); body.extra.push(m);
      return m;
    },
    dispose() { g.dispose(); for (const m of [mesh, ...body.extra]) m.parent?.remove(m); },
  };
  rig.skinned = body;
  body.update();
  return body;
}

/** fetch + attach, keeping the old parts if anything goes wrong */
export function skinCreature(rig, url, material) {
  const mat = material || new THREE.MeshPhysicalMaterial({ roughness: 0.85, sheen: 0.5, sheenColor: new THREE.Color('#6a6560'), sheenRoughness: 0.5 });
  return fetchBody(url).then((buf) => attachBody(rig, buf, mat)).catch((e) => { console.warn('[PocketWorlds] smooth body unavailable', e); return null; });
}

/**
 * Shell fur: the skin drawn again a few times, each copy pushed out a little
 * along its normals, keeping only thin "strands" (3D cell noise in the body's
 * own rest space, so the fur sticks to the animal as it moves). Tips are
 * lighter, roots darker, and the outer layers droop with gravity.
 */
export function addFur(body, { layers = 8, length = 0.035, density = 140, droop = 0.4, tipLight = 0.35, rootDark = 0.45, sheen = 0.25, lengths = {} } = {}) {
  if (!body || layers <= 0) return [];
  const out = [];
  // per-vertex fur length from the bones it follows (short on faces and paws, long on tails)
  const g = body.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, names = body.bones.map((b) => b.name);
  const fac = names.map((k) => { for (const [re, v] of Object.entries(lengths)) if (new RegExp(re).test(k)) return v; return 1; });
  const fl = new Float32Array(si.count);
  for (let i = 0; i < si.count; i++) { let a = 0; for (let j = 0; j < 4; j++) a += fac[si.getComponent(i, j)] * sw.getComponent(i, j); fl[i] = a; }
  g.setAttribute('furLen', new THREE.BufferAttribute(fl, 1));
  const wet = { value: 0 }; /* shared: 0 dry .. 1 soaked (darker, clumped, glossy) */
  for (let i = 1; i <= layers; i++) {
    const h = i / layers;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uH = { value: h }; sh.uniforms.uLen = { value: length }; sh.uniforms.uDensity = { value: density }; sh.uniforms.uDroop = { value: droop };
      sh.uniforms.uTip = { value: tipLight }; sh.uniforms.uRoot = { value: rootDark }; sh.uniforms.uSheen = { value: sheen }; sh.uniforms.uWet = wet;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uH, uLen, uDroop, uWet; attribute float furLen; varying vec3 vRest; varying vec3 vRestN; varying float vFur;')
        .replace('#include <skinning_vertex>', `#include <skinning_vertex>
          vRest = position; vRestN = normal; vFur = furLen;
          transformed += normalize(objectNormal) * uLen * furLen * uH;
          transformed.y -= (uDroop + uWet * 0.8) * uLen * furLen * uH * uH; transformed -= normalize(objectNormal) * uLen * furLen * uH * uWet * 0.35;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uH, uDensity, uTip, uRoot, uSheen, uWet; varying vec3 vRest; varying vec3 vRestN; varying float vFur;
          float h31(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`)
        .replace('#include <alphatest_fragment>', `
          {
            vec3 q = vRest * uDensity;
            vec3 n = normalize(vRestN);
            vec3 c = floor(q); vec3 f = fract(q) - 0.5;
            float hgt = (0.35 + 0.65 * h31(c)) * min(1.0, vFur * 1.5);
            vec3 t = f - n * dot(f, n);
            float r = 0.48 * (1.0 - uH * (0.85 + uWet * 0.1));
            if (uH > hgt || length(t) > r) discard;
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= mix(1.0 - uRoot, 1.0 + uTip, uH) * (1.0 - uWet * 0.42);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, 0.35, uWet);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * uSheen * uH * pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);`);
    };
    mat.customProgramCacheKey = () => 'fur';
    const m = body.addLayer(mat);
    m.castShadow = false; m.receiveShadow = true;
    m.renderOrder = i;
    out.push(m);
  }
  out.wet = wet; body.furWet = wet;
  // the base skin reads as the dense undercoat
  body.mesh.material.color?.setScalar(1 - rootDark * 0.6);
  return out;
}

/**
 * Scales: a bump pattern of rounded cells in the body's rest space (so they
 * stay put as it moves), with darker crevices. For dragons and reptiles.
 */
export function addScales(body, { density = 38, depth = 0.9, crevice = 0.45, belly = null } = {}) {
  if (!body) return;
  const mat = body.mesh.material;
  const heat = { value: 0 }; /* 0..1: embers glowing in the crevices between scales */
  body.scaleHeat = heat;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSD = { value: density }; sh.uniforms.uSDepth = { value: depth }; sh.uniforms.uCrev = { value: crevice }; sh.uniforms.uHeat = heat;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uSD, uSDepth, uCrev, uHeat; varying vec3 vRest;
        vec3 h33(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453123); }
        float scaleH(vec3 p){ vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
          for (int z=-1; z<=1; z++) for (int y=-1; y<=1; y++) for (int x=-1; x<=1; x++) { vec3 g = vec3(x,y,z); vec3 o = h33(i+g); vec3 r = g + o - f; float d = dot(r,r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
          return clamp((sqrt(d2) - sqrt(d1)) * 2.2, 0.0, 1.0); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float sh_h = scaleH(vRest * uSD);
        float sh_fade = 1.0 - smoothstep(0.12, 0.45, length(fwidth(vRest * uSD)));
        sh_h = mix(0.6, sh_h, sh_fade);
        {
          vec3 dpdx = dFdx(-vViewPosition), dpdy = dFdy(-vViewPosition);
          float hx = dFdx(sh_h), hy = dFdy(sh_h);
          vec3 r1 = cross(dpdy, normal), r2 = cross(normal, dpdx);
          float det = dot(dpdx, r1);
          vec3 grad = sign(det) * (hx * r1 + hy * r2);
          normal = normalize(abs(det) * normal - grad * uSDepth * 0.02);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor + 0.25, roughnessFactor, smoothstep(0.0, 0.6, scaleH(vRest * uSD)));`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float sh_f2 = 1.0 - smoothstep(0.12, 0.45, length(fwidth(vRest * uSD)));
        diffuseColor.rgb *= mix(1.0 - uCrev * sh_f2, 1.0, smoothstep(0.0, 0.5, scaleH(vRest * uSD)));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uHeat > 0.001) totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * uHeat * (0.09 * (0.75 + 0.25 * sin(vRest.y * 18.0 + vRest.x * 11.0)) + 2.0 * (1.0 - smoothstep(0.0, 0.3, sh_h)) * sh_fade);`);
  };
  mat.customProgramCacheKey = () => 'scales';
  mat.needsUpdate = true;
}
