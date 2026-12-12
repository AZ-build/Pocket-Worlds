import * as THREE from 'three';
import { leafAtlas } from './tex.js';
import { swayMaterial } from './sway.js';
import { mulberry32 } from '../../core/textures.js';
import { fbmField } from '../../core/textures.js';

/**
 * Foliage + rocks kit. Leaves are curved cards cut from one atlas and drawn
 * with instancing (one draw call per leaf kind), swaying in the world's wind.
 */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

function leafGeometry(cell, { curve = 0.35, fold = 0.25, width = 0.55 } = {}) {
  const g = new THREE.PlaneGeometry(1, 1, 2, 7);
  g.translate(0, 0.5, 0);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    uv.setX(i, cell[0] + (x + 0.5) * (cell[1] - cell[0]));
    uv.setY(i, y);
    pos.setXYZ(i, x * width, y, -curve * y * y + Math.abs(x) * fold * width);
  }
  g.computeVertexNormals();
  return g;
}

export class Foliage {
  constructor(sway, { seed = 1, rough = 0.65, emissive = null } = {}) {
    this.sway = sway;
    this.rnd = mulberry32(seed);
    this.sets = {}; // kind → [{matrix, color}]
    this.rough = rough;
    this.emissive = emissive;
  }

  _push(kind, m, color) { (this.sets[kind] || (this.sets[kind] = [])).push({ m: m.clone(), c: new THREE.Color(color) }); }

  /** one leaf: base position, yaw, tilt from vertical (0 = up), size */
  leaf(kind, pos, yaw, tilt, size, color = '#ffffff', roll = 0) {
    _e.set(0, yaw, 0, 'YXZ');
    _q.setFromEuler(_e);
    const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, roll, 'XYZ'));
    _q.multiply(tq);
    _s.set(size, size, size);
    _m.compose(pos, _q, _s);
    this._push(kind, _m, color);
  }

  /** a rosette of leaves fanning out from a point */
  clump(kind, pos, { count = 8, size = [1, 1.6], tilt = [0.3, 1.0], color = '#ffffff', colorVar = 0.12, spread = 0.1 } = {}) {
    const r = this.rnd;
    for (let i = 0; i < count; i++) {
      const yaw = (i / count) * Math.PI * 2 + r() * 0.6;
      const t = tilt[0] + r() * (tilt[1] - tilt[0]);
      const s = size[0] + r() * (size[1] - size[0]);
      const c = new THREE.Color(color).offsetHSL((r() - 0.5) * 0.04, 0, (r() - 0.5) * colorVar);
      _p.set(pos.x + (r() - 0.5) * spread, pos.y, pos.z + (r() - 0.5) * spread);
      this.leaf(kind, _p, yaw, t, s, c, (r() - 0.5) * 0.4);
    }
  }

  /** leaves hanging down from a ceiling point */
  hang(kind, pos, { count = 5, size = [0.8, 1.4], color = '#ffffff' } = {}) {
    const r = this.rnd;
    for (let i = 0; i < count; i++) {
      const c = new THREE.Color(color).offsetHSL(0, 0, (r() - 0.5) * 0.12);
      this.leaf(kind, pos, r() * Math.PI * 2, Math.PI - 0.3 - r() * 0.9, size[0] + r() * (size[1] - size[0]), c);
    }
  }

  build(opts = {}) {
    const { map, cells } = leafAtlas();
    const group = new THREE.Group();
    for (const [kind, items] of Object.entries(this.sets)) {
      const geo = leafGeometry(cells[kind], kind === 'grass' ? { curve: 0.15, fold: 0, width: 1 } : kind === 'fern' || kind === 'palm' ? { curve: 0.45, fold: 0.05, width: 0.75 } : { curve: 0.35, fold: 0.22, width: 0.62 });
      const mat = swayMaterial(new THREE.MeshStandardMaterial({
        map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: this.rough, metalness: 0,
        emissive: this.emissive || '#000000', emissiveMap: this.emissive ? map : null, emissiveIntensity: this.emissive ? 0 : 1,
      }), this.sway, { amount: opts.amount ?? 1, freq: opts.freq ?? 1 });
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((it, i) => { mesh.setMatrixAt(i, it.m); mesh.setColorAt(i, it.c); });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.castShadow = opts.castShadow ?? true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.leafMaterial = mat;
      group.add(mesh);
    }
    return group;
  }
}

/** a lumpy rock: displaced icosphere with flattened base */
export function rockGeometry(seed = 1, { detail = 3, lumpy = 0.28, flat = 0.4 } = {}) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const rnd = mulberry32(seed);
  const o = [rnd() * 10, rnd() * 10, rnd() * 10];
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = Math.sin(v.x * 2.1 + o[0]) * Math.sin(v.y * 2.7 + o[1]) * Math.sin(v.z * 2.3 + o[2])
      + 0.5 * Math.sin(v.x * 5.3 + o[1]) * Math.sin(v.z * 4.7 + o[2]) + 0.25 * Math.sin(v.y * 9.1 + o[0]);
    v.multiplyScalar(1 + n * lumpy);
    if (v.y < -flat) v.y = -flat + (v.y + flat) * 0.2;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return smoothNormals(g);
}

/** average normals across the duplicated vertices of a non-indexed mesh, so lumpy rocks shade smoothly instead of as flat facets */
export function smoothNormals(g) {
  const pos = g.attributes.position, nor = g.attributes.normal, acc = new Map(), key = (i) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) { const k = key(i); const a = acc.get(k) || [0, 0, 0]; a[0] += nor.getX(i); a[1] += nor.getY(i); a[2] += nor.getZ(i); acc.set(k, a); }
  for (let i = 0; i < pos.count; i++) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1; nor.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
  nor.needsUpdate = true;
  return g;
}

/** a noisy, root-flared tree trunk standing on y = 0, height h */
export function trunkGeometry(radius, h, { seed = 3, flare = 1.8, roots = 6, twist = 0.5 } = {}) {
  const radial = 28, rows = 40;
  const g = new THREE.CylinderGeometry(1, 1, h, radial, rows, true);
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position;
  const rnd = mulberry32(seed);
  const ph = rnd() * 10;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const a = Math.atan2(v.z, v.x);
    const y = v.y;
    const low = Math.exp(-y * 1.3);
    let r = radius * (1 + 0.08 * Math.sin(a * 3 + y * 0.7 + ph) + 0.05 * Math.sin(a * 7 - y * 1.3));
    r *= 1 + low * (flare - 1) * (0.55 + 0.45 * Math.pow(Math.abs(Math.sin(a * roots * 0.5 + ph)), 3));
    const aa = a + y * twist * 0.05;
    pos.setXYZ(i, Math.cos(aa) * r + Math.sin(y * 0.3 + ph) * 0.12, y, Math.sin(aa) * r + Math.cos(y * 0.25) * 0.1);
  }
  g.computeVertexNormals();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * h / (radius * 6.28));
  return g;
}

/** a tube along a curve with an aBend attribute (for swaying vines) */
export function vineGeometry(points, radius = 0.04, { radial = 6, segments = 40, bendFromStart = true } = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, segments, radius, radial, false);
  const n = g.attributes.position.count;
  const bend = new Float32Array(n);
  for (let i = 0; i < n; i++) { const seg = Math.floor(i / (radial + 1)); const u = seg / segments; bend[i] = bendFromStart ? u : 1 - u; }
  g.setAttribute('aBend', new THREE.BufferAttribute(bend, 1));
  return { geo: g, curve };
}

export { fbmField };
