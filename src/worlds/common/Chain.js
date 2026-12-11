import * as THREE from 'three';

const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _tmp = new THREE.Vector3();

/**
 * A soft tube through a list of world-space points (tails, ropes, vines,
 * tentacles). The buffer is rebuilt in place each frame with parallel-
 * transport frames so it never twists. Optional per-ring colours give the
 * lemur its rings and the dragon its fading tail.
 */
export class TubeChain {
  constructor(count, { radial = 10, radius = (u) => 0.1 * (1 - u), color = null, material, smooth = 2 } = {}) {
    this.count = count;
    this.smooth = smooth; // extra rings between control points (Catmull-Rom)
    this.rings = (count - 1) * smooth + 1;
    this.radial = radial;
    this.radius = radius;
    const nv = this.rings * (radial + 1) + 1;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3);
    const idx = [];
    for (let r = 0; r < this.rings - 1; r++) for (let s = 0; s < radial; s++) {
      const a = r * (radial + 1) + s, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    // tip cap
    const tip = this.rings * (radial + 1);
    const last = (this.rings - 1) * (radial + 1);
    for (let s = 0; s < radial; s++) idx.push(last + s, tip, last + s + 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (color) {
      for (let r = 0; r < this.rings; r++) {
        const c = color(r / (this.rings - 1));
        for (let s = 0; s <= radial; s++) { const i = r * (radial + 1) + s; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      }
      const c = color(1); col[tip * 3] = c.r; col[tip * 3 + 1] = c.g; col[tip * 3 + 2] = c.b;
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    for (let r = 0; r < this.rings; r++) for (let s = 0; s <= radial; s++) {
      const i = r * (radial + 1) + s; uv[i * 2] = s / radial; uv[i * 2 + 1] = r / (this.rings - 1);
    }
    uv[tip * 2 + 1] = 1;
    geo.setIndex(idx);
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this._pts = Array.from({ length: this.rings }, () => new THREE.Vector3());
    this._prevN = new THREE.Vector3(1, 0, 0);
  }

  /** points: array of THREE.Vector3 (length = count) */
  update(points) {
    const P = this._pts, sm = this.smooth, n = this.count;
    for (let i = 0; i < n - 1; i++) {
      const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(n - 1, i + 2)];
      for (let k = 0; k < sm; k++) {
        const t = k / sm, t2 = t * t, t3 = t2 * t;
        P[i * sm + k].set(
          0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
          0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3));
      }
    }
    P[this.rings - 1].copy(points[n - 1]);
    const pos = this.geo.attributes.position.array, nor = this.geo.attributes.normal.array;
    const R = this.radial, rings = this.rings;
    // initial normal: perpendicular to first tangent
    _t.subVectors(P[1], P[0]).normalize();
    _n.copy(Math.abs(_t.y) > 0.9 ? _tmp.set(1, 0, 0) : _up).cross(_t).normalize();
    for (let r = 0; r < rings; r++) {
      if (r > 0) {
        const nt = _tmp.subVectors(P[Math.min(rings - 1, r + 1)], P[r - 1]).normalize();
        // parallel transport: project previous normal onto plane of new tangent
        _n.addScaledVector(nt, -_n.dot(nt)).normalize();
        _t.copy(nt);
      }
      _b.crossVectors(_t, _n);
      const u = r / (rings - 1);
      const rad = this.radius(u);
      for (let s = 0; s <= R; s++) {
        const a = (s / R) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const nx = _n.x * ca + _b.x * sa, ny = _n.y * ca + _b.y * sa, nz = _n.z * ca + _b.z * sa;
        const i = (r * (R + 1) + s) * 3;
        pos[i] = P[r].x + nx * rad; pos[i + 1] = P[r].y + ny * rad; pos[i + 2] = P[r].z + nz * rad;
        nor[i] = nx; nor[i + 1] = ny; nor[i + 2] = nz;
      }
    }
    const tip = rings * (R + 1) * 3;
    const end = P[rings - 1];
    pos[tip] = end.x + _t.x * this.radius(1) * 0.8 + _t.x * 0.02; pos[tip + 1] = end.y + _t.y * 0.02; pos[tip + 2] = end.z + _t.z * 0.02;
    nor[tip] = _t.x; nor[tip + 1] = _t.y; nor[tip + 2] = _t.z;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.computeBoundingSphere();
  }
}

/**
 * Verlet rope with pinned ends (vines, swing ropes, tentacles).
 */
export class Rope {
  constructor(count, a, b, { gravity = 9, damping = 0.98, iterations = 6 } = {}) {
    this.n = count;
    this.p = []; this.o = [];
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3().lerpVectors(a, b, i / (count - 1));
      this.p.push(v.clone()); this.o.push(v.clone());
    }
    this.seg = a.distanceTo(b) / (count - 1);
    this.gravity = gravity; this.damping = damping; this.iterations = iterations;
    this.pinA = a.clone(); this.pinB = null;
  }
  step(dt, wind = null) {
    const g = this.gravity * dt * dt;
    for (let i = 1; i < this.n; i++) {
      const p = this.p[i], o = this.o[i];
      const vx = (p.x - o.x) * this.damping, vy = (p.y - o.y) * this.damping, vz = (p.z - o.z) * this.damping;
      o.copy(p);
      p.x += vx + (wind ? wind.x * dt * dt : 0); p.y += vy - g; p.z += vz + (wind ? wind.z * dt * dt : 0);
    }
    for (let k = 0; k < this.iterations; k++) {
      this.p[0].copy(this.pinA);
      if (this.pinB) this.p[this.n - 1].copy(this.pinB);
      for (let i = 0; i < this.n - 1; i++) {
        const a = this.p[i], b = this.p[i + 1];
        _tmp.subVectors(b, a);
        const d = _tmp.length() || 1e-6;
        const diff = (d - this.seg) / d;
        const wa = i === 0 ? 0 : 0.5, wb = (this.pinB && i + 1 === this.n - 1) ? 0 : 0.5;
        const sum = wa + wb || 1;
        a.addScaledVector(_tmp, diff * wa / sum);
        b.addScaledVector(_tmp, -diff * wb / sum);
      }
    }
  }
}
