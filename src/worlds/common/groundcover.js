import * as THREE from 'three';
import { swayMaterial } from './sway.js';
import { mulberry32 } from '../../core/textures.js';

/**
 * Ground cover: dense swaying grass tufts and scattered fallen leaves, each one
 * instanced mesh (one draw call). Real blade geometry, not cut-out cards, so it
 * reads well up close and casts no alpha-sorting problems.
 */

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

/** one tuft: a fan of tapered, curving blades. Vertex colors run dark root → light tip. */
function tuftGeometry({ blades = 7, segs = 4, seed = 3, root = '#2c4a17', tip = '#b7d86a', width = 0.045 } = {}) {
  const rnd = mulberry32(seed);
  const P = [], N = [], C = [], B = [];
  const cr = new THREE.Color(root), ct = new THREE.Color(tip), c = new THREE.Color();
  for (let b = 0; b < blades; b++) {
    const yaw = rnd() * Math.PI * 2, lean = 0.15 + rnd() * 0.55, h = 0.55 + rnd() * 0.5, w = width * (0.7 + rnd() * 0.6);
    const ox = (rnd() - 0.5) * 0.08, oz = (rnd() - 0.5) * 0.08;
    const dx = Math.cos(yaw), dz = Math.sin(yaw);
    const px = -dz, pz = dx; // blade width direction
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const out = lean * t * t * h; // curves outward more near the tip
      const y = h * t * (1 - 0.25 * lean * t);
      const half = w * (1 - t) * (1 - t * 0.2) + 0.002;
      const cx = ox + dx * out, cz = oz + dz * out;
      pts.push([cx - px * half, y, cz - pz * half, cx + px * half, y, cz + pz * half, t]);
    }
    for (let i = 0; i < segs; i++) {
      const a = pts[i], d = pts[i + 1];
      const quad = [[a[0], a[1], a[2], a[6]], [a[3], a[4], a[5], a[6]], [d[3], d[4], d[5], d[6]], [d[0], d[1], d[2], d[6]]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const v = quad[k];
        P.push(v[0], v[1], v[2]);
        // normals bent upward: grass looks lit from the sky instead of black on the back side
        N.push(dx * 0.35, 0.9, dz * 0.35);
        c.copy(cr).lerp(ct, Math.pow(v[3], 0.8));
        C.push(c.r, c.g, c.b);
        B.push(v[3]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aBend', new THREE.Float32BufferAttribute(B, 1));
  return g;
}

/**
 * Scatter grass. `place(rnd)` returns {x, y, z} or null to skip.
 * Returns the InstancedMesh (already added to group).
 */
export function grassField(group, sway, { count = 900, place, size = [0.35, 0.7], root, tip, hueVar = 0.04, lightVar = 0.18, seed = 5, unlit = false } = {}) {
  const rnd = mulberry32(seed);
  const geo = tuftGeometry({ seed, root, tip });
  // unlit: self-glowing blades (bioluminescent), colour straight from the vertex/instance colours
  const mat = unlit ? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, metalness: 0 });
  swayMaterial(mat, sway, { amount: 0.9, freq: 1.2, useAttr: true });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const col = new THREE.Color();
  let n = 0;
  for (let i = 0; i < count * 3 && n < count; i++) {
    const p = place(rnd);
    if (!p) continue;
    const s = size[0] + rnd() * (size[1] - size[0]);
    _e.set((rnd() - 0.5) * 0.15, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.15);
    _q.setFromEuler(_e);
    _m.compose(_p.set(p.x, p.y - 0.02, p.z), _q, _s.set(s * (0.8 + rnd() * 0.4), s, s * (0.8 + rnd() * 0.4)));
    mesh.setMatrixAt(n, _m);
    col.setRGB(1, 1, 1).offsetHSL((rnd() - 0.5) * hueVar, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * lightVar);
    if (p.dry) col.offsetHSL(-0.06, -0.15, 0.08);
    mesh.setColorAt(n, col);
    n++;
  }
  mesh.count = n;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}

/** a fallen leaf: pointed oval, slightly cupped, with a midrib crease */
function litterGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 4, 6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i);
    const t = y + 0.5; // 0 stem → 1 tip
    const wdt = Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.5;
    x *= wdt * 2 * 0.42;
    const cup = Math.abs(x) * 0.35 - Math.abs(x) * Math.abs(x) * 0.2;
    p.setXYZ(i, x, cup + Math.sin(t * 3.1) * 0.04, -y);
  }
  g.computeVertexNormals();
  return g;
}

export function leafLitter(group, { count = 400, place, size = [0.12, 0.26], colors = ['#7a5a2e', '#9a6b33', '#5d6b2c', '#a8823f', '#6e3f22'], seed = 9 } = {}) {
  const rnd = mulberry32(seed);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(litterGeometry(), mat, count);
  const col = new THREE.Color();
  let n = 0;
  for (let i = 0; i < count * 3 && n < count; i++) {
    const p = place(rnd);
    if (!p) continue;
    const s = size[0] + rnd() * (size[1] - size[0]);
    _e.set((rnd() - 0.5) * 0.4, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.4, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_p.set(p.x, p.y + 0.012, p.z), _q, _s.set(s, s, s));
    mesh.setMatrixAt(n, _m);
    col.set(colors[Math.floor(rnd() * colors.length)]).offsetHSL((rnd() - 0.5) * 0.03, 0, (rnd() - 0.5) * 0.12);
    mesh.setColorAt(n, col);
    n++;
  }
  mesh.count = n;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}
