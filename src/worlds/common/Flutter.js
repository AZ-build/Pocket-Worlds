import * as THREE from 'three';
import { canvas, toTex } from './tex.js';

/**
 * Small flying life: butterflies or moths that wander on smooth looping paths,
 * flap, glide, and now and then settle to rest with slowly opening wings.
 * Also FallingLeaves: a few leaves that drift down from the canopy, rocking.
 * CPU-driven but tiny (a handful of instances, two draw calls).
 */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

const wingCache = new Map();
function wingTexture(kind) {
  if (wingCache.has(kind)) return wingCache.get(kind);
  const c = canvas(128, 128), g = c.getContext('2d');
  const pal = {
    monarch: { base: '#f08a1a', edge: '#1a0e08', vein: '#2a160a', spot: '#ffffff' },
    morpho: { base: '#2a8aff', edge: '#0a1430', vein: '#0a2a6a', spot: '#bfe8ff' },
    moth: { base: '#d8c8a8', edge: '#8a7a60', vein: '#a89878', spot: '#f8f0e0' },
    glow: { base: '#7affe0', edge: '#1a3a6a', vein: '#3ac8ff', spot: '#ffffff' },
  }[kind];
  // one right wing: fore + hind lobes drawn from the body (left edge, middle)
  g.fillStyle = pal.edge;
  g.beginPath(); g.moveTo(2, 64); g.bezierCurveTo(30, 4, 110, -6, 124, 30); g.bezierCurveTo(118, 56, 70, 62, 2, 66); g.fill();
  g.beginPath(); g.moveTo(2, 64); g.bezierCurveTo(60, 66, 104, 90, 92, 118); g.bezierCurveTo(60, 128, 24, 100, 2, 68); g.fill();
  g.fillStyle = pal.base;
  g.beginPath(); g.moveTo(8, 62); g.bezierCurveTo(32, 14, 100, 6, 112, 32); g.bezierCurveTo(106, 52, 66, 58, 8, 63); g.fill();
  g.beginPath(); g.moveTo(8, 67); g.bezierCurveTo(58, 70, 92, 90, 84, 110); g.bezierCurveTo(58, 118, 26, 96, 8, 69); g.fill();
  g.strokeStyle = pal.vein; g.lineWidth = 1.5;
  for (const [x, y] of [[110, 26], [96, 46], [70, 54], [80, 104], [56, 100], [40, 86]]) { g.beginPath(); g.moveTo(6, 65); g.quadraticCurveTo((x + 6) / 2, (y + 65) / 2 - 6, x, y); g.stroke(); }
  g.fillStyle = pal.spot;
  for (const [x, y, r] of [[114, 30, 3], [104, 40, 2.5], [92, 16, 2.5], [86, 108, 2.5], [74, 112, 2]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  const t = toTex(c, { repeat: false });
  wingCache.set(kind, t);
  return t;
}

export class Flutterers {
  /**
   * box: Box3 to wander in. perches: optional Vector3[] they may land on.
   */
  constructor(count, box, { kind = 'monarch', size = 0.32, speed = 1, perches = [], glow = false, seed = 1 } = {}) {
    this.box = box; this.perches = perches; this.size = size; this.speed = speed;
    const geo = new THREE.PlaneGeometry(1, 1); geo.translate(0.5, 0, 0); geo.rotateX(Math.PI / 2); // hinge on x=0, lying flat, forewing toward +z
    const mat = glow
      ? new THREE.MeshBasicMaterial({ map: wingTexture(kind), side: THREE.DoubleSide, alphaTest: 0.5, color: new THREE.Color('#ffffff').multiplyScalar(1.6), toneMapped: false })
      : new THREE.MeshStandardMaterial({ map: wingTexture(kind), side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.6 });
    this.mat = mat;
    this.wings = new THREE.InstancedMesh(geo, mat, count * 2);
    this.wings.frustumCulled = false; this.wings.castShadow = true;
    const bodyMat = new THREE.MeshStandardMaterial({ color: kind === 'moth' ? '#6a5a44' : '#1a120c', roughness: 0.7 });
    this.bodies = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.05, 0.4, 2, 6).rotateX(Math.PI / 2), bodyMat, count);
    this.bodies.frustumCulled = false;
    this.group = new THREE.Group(); this.group.add(this.wings, this.bodies);
    let r = seed * 9301 + 49297;
    const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    this.list = Array.from({ length: count }, () => ({
      ph: rnd() * 100, f: [0.13 + rnd() * 0.1, 0.17 + rnd() * 0.1, 0.11 + rnd() * 0.08], o: [rnd() * 6, rnd() * 6, rnd() * 6],
      flap: rnd() * 6, pos: new THREE.Vector3(), prev: new THREE.Vector3(), yaw: 0, rest: 0, restT: 4 + rnd() * 10, perch: null, s: 0.8 + rnd() * 0.4,
    }));
  }

  update(dt, t) {
    const B = this.box, c = _v;
    this.list.forEach((b, i) => {
      // wander target: smooth 3D lissajous inside the box
      const tt = t * this.speed;
      const tx = B.min.x + (B.max.x - B.min.x) * (0.5 + 0.45 * Math.sin(tt * b.f[0] + b.o[0]) * Math.cos(tt * b.f[1] * 0.7 + b.o[1]));
      const ty = B.min.y + (B.max.y - B.min.y) * (0.5 + 0.45 * Math.sin(tt * b.f[1] + b.o[1]));
      const tz = B.min.z + (B.max.z - B.min.z) * (0.5 + 0.45 * Math.sin(tt * b.f[2] + b.o[2]));
      b.restT -= dt;
      if (b.perch) {
        b.rest -= dt;
        b.pos.lerp(b.perch, Math.min(1, dt * 3));
        if (b.rest <= 0) { b.perch = null; b.restT = 8 + Math.random() * 14; }
      } else {
        if (b.restT <= 0 && this.perches.length) { b.perch = this.perches[Math.floor(Math.random() * this.perches.length)]; b.rest = 4 + Math.random() * 6; }
        b.prev.copy(b.pos);
        const bob = Math.sin(t * 9 + b.flap) * 0.06; // each wingbeat lifts it a little
        c.set(tx, ty + bob, tz);
        if (b.pos.lengthSq() === 0) b.pos.copy(c);
        b.pos.lerp(c, Math.min(1, dt * 1.6));
        const dx = b.pos.x - b.prev.x, dz = b.pos.z - b.prev.z;
        if (dx * dx + dz * dz > 1e-7) b.yaw = THREE.MathUtils.lerp(b.yaw, Math.atan2(dx, dz), Math.min(1, dt * 6));
      }
      // flapping: fast beats with glides; resting = slow open/close
      const resting = b.perch && b.pos.distanceToSquared(b.perch) < 0.01;
      const beat = resting ? 0.75 + Math.sin(t * 1.3 + b.flap) * 0.55 : (Math.sin(t * 6.5 + b.flap) > -0.2 || Math.sin(t * 0.7 + b.ph) > -0.6 ? Math.sin(t * 22 + b.flap) * 0.9 + 0.35 : 0.2);
      const sz = this.size * b.s;
      _q.setFromEuler(_e.set(resting ? 0 : -0.25, b.yaw, 0, 'YXZ'));
      for (const side of [1, -1]) {
        _q2.setFromAxisAngle(_s.set(0, 0, 1), side * beat).premultiply(_q);
        _m.compose(b.pos, _q2, _s.set(side * sz, 1, sz)); // left wing is the mirror image
        this.wings.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), _m);
      }
      _m.compose(b.pos, _q, _s.set(sz, sz, sz));
      this.bodies.setMatrixAt(i, _m);
    });
    this.wings.instanceMatrix.needsUpdate = true;
    this.bodies.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.group.parent?.remove(this.group); this.wings.geometry.dispose(); this.bodies.geometry.dispose(); }
}

/** a few leaves that let go of the canopy and see-saw down to the floor, then fade and respawn */
export class FallingLeaves {
  constructor(count, box, floorY, { colors = ['#7a9a3a', '#a8a040', '#c88a30', '#6a8a30'], size = 0.22 } = {}) {
    this.box = box; this.floorY = floorY; this.size = size;
    const g = new THREE.PlaneGeometry(1, 1, 2, 2); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setX(i, x * (1 - Math.abs(y) * 0.9) * 0.6); p.setZ(i, x * x * 0.4); }
    g.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7 }), count);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    const col = new THREE.Color();
    this.list = Array.from({ length: count }, (_, i) => { this.mesh.setColorAt(i, col.set(colors[i % colors.length])); return this._spawn({ t: Math.random() * -12 }); });
  }
  _spawn(l) {
    const B = this.box;
    l.pos = new THREE.Vector3(B.min.x + Math.random() * (B.max.x - B.min.x), B.max.y, B.min.z + Math.random() * (B.max.z - B.min.z));
    l.ph = Math.random() * 6; l.spin = (Math.random() - 0.5) * 2; l.landed = 0; l.wait = l.t ?? Math.random() * 6; l.t = undefined;
    return l;
  }
  update(dt, t, wind = 0.2) {
    this.list.forEach((l, i) => {
      if (l.wait > 0) { l.wait -= dt; _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, _m); return; }
      let sc = this.size;
      if (l.pos.y > this.floorY + 0.03) {
        // falling leaf: pendulum see-saw while sinking
        const sw = Math.sin(t * 2.2 + l.ph);
        l.pos.x += (sw * 0.6 + wind) * dt;
        l.pos.y -= (0.35 + Math.abs(Math.cos(t * 2.2 + l.ph)) * 0.35) * dt;
        l.pos.z += Math.cos(t * 1.3 + l.ph) * 0.15 * dt;
        _q.setFromEuler(_e.set(sw * 0.7, t * l.spin + l.ph, Math.cos(t * 2.2 + l.ph) * 0.4, 'YXZ'));
      } else {
        l.landed += dt; l.pos.y = this.floorY + 0.03;
        _q.setFromEuler(_e.set(-Math.PI / 2, 0, l.ph, 'YXZ'));
        sc *= Math.max(0, 1 - Math.max(0, l.landed - 6) / 2);
        if (l.landed > 8) this._spawn(l);
      }
      _m.compose(l.pos, _q, _s.set(sc, sc * 1.4, sc));
      this.mesh.setMatrixAt(i, _m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/**
 * When a creature has sat still for a while, one of the flutterers may come and rest on its head;
 * it lifts off again as soon as the creature moves. Call every frame; `st` is a little state object kept by the caller.
 */
export function headVisit(F, c, st, dt, { lift = 0.3, fwd = 0, after = 6, rate = 0.03 } = {}) {
  if (!F || !c?.rig?.head) return;
  const hp = st.p || (st.p = new THREE.Vector3());
  c.rig.head.getWorldPosition(hp); hp.y += lift; hp.z += fwd;
  const still = (c.speed || 0) < 0.08 && c.surface !== 'climb' && c.surface !== 'air';
  st.still = still ? (st.still || 0) + dt : 0;
  const on = F.list.find((b) => b.perch === hp);
  if (on && !still) { on.perch = null; on.restT = 10 + Math.random() * 10; }
  else if (!on && st.still > after && F.group.visible && Math.random() < dt * rate) {
    const b = F.list.find((b) => !b.perch); if (b) { b.perch = hp; b.rest = 6 + Math.random() * 8; if (c.lookUntil !== undefined && c.lookUntil < c.t) { c.lookAt = b.pos; c.lookUntil = c.t + 1.8; } } // watches it come in
  }
  return on;
}

/** eyes follow a passing flutterer (or any item with .pos) that comes within `r` of the creature's head */
export function watchNearby(items, c, dt, { r = 2.4, rate = 0.5, dur = 2 } = {}) {
  if (!items?.length || !c?.rig?.head || c.lookUntil === undefined || c.lookUntil >= c.t || Math.random() > dt * rate) return;
  c.rig.head.getWorldPosition(_p);
  const it = items.find((q) => q.pos.distanceTo(_p) < r && q.pos.distanceTo(_p) > 0.5);
  if (it) { c.lookAt = it.pos; c.lookUntil = c.t + dur; }
}
