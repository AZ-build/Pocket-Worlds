import * as THREE from 'three';
import { TubeChain } from './Chain.js';

/**
 * A small procedural skeleton for four-legged creatures (the lemur, the
 * dragon…). No skinning: every bone is a Group holding smooth meshes, so the
 * creature is cheap, crisp at any resolution and easy to pose.
 *
 *   group (on the ground, yaw)
 *    └ hips (height)
 *        ├ back legs (thigh → knee → shin → foot)
 *        └ body (pitch: 0 = on all fours, ~1.5 = upright)
 *            └ chest ─ front legs (shoulder → elbow → forearm → hand)
 *                   └ neck ─ head (look yaw / pitch)
 *   tail: a simulated chain rendered as a soft tube in world space.
 *
 * Poses are plain objects of joint angles. The rig eases toward the target
 * pose, and a gait cycle is layered on top while walking or climbing.
 */

export const POSE_KEYS = ['hipH', 'pitch', 'roll', 'headPitch', 'headYaw', 'headRoll', 'neckPitch',
  'fSL', 'fSR', 'fEL', 'fER', 'fZL', 'fZR', 'bSL', 'bSR', 'bKL', 'bKR', 'bZL', 'bZR',
  'tailLift', 'tailCurl', 'tailSide', 'tailDroop', 'wing', 'jaw', 'ears', 'eyesOpen', 'squash'];

export function pose(o) {
  const p = { hipH: 0.6, pitch: 0, roll: 0, headPitch: 0, headYaw: 0, headRoll: 0, neckPitch: 0,
    fSL: 0, fSR: 0, fEL: 0, fER: 0, fZL: 0, fZR: 0, bSL: 0, bSR: 0, bKL: 0, bKR: 0, bZL: 0, bZR: 0,
    tailLift: 0.5, tailCurl: 0.1, tailSide: 0, tailDroop: 0.2, wing: 0, jaw: 0, ears: 0, eyesOpen: 1, squash: 1 };
  for (const [k, v] of Object.entries(o)) {
    if (k === 'fS') { p.fSL = p.fSR = v; } else if (k === 'fE') { p.fEL = p.fER = v; } else if (k === 'fZ') { p.fZL = v; p.fZR = v; }
    else if (k === 'bS') { p.bSL = p.bSR = v; } else if (k === 'bK') { p.bKL = p.bKR = v; } else if (k === 'bZ') { p.bZL = v; p.bZR = v; }
    else p[k] = v;
  }
  return p;
}

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _dir = new THREE.Vector3(), _axis = new THREE.Vector3();

export class Rig {
  constructor(spec) {
    this.spec = spec;
    const g = (this.group = new THREE.Group());
    this.hips = new THREE.Group(); g.add(this.hips);
    this.body = new THREE.Group(); this.hips.add(this.body);
    this.chest = new THREE.Group(); this.chest.position.set(0, spec.chestY || 0, spec.bodyLen); this.body.add(this.chest);
    this.neck = new THREE.Group(); this.neck.position.copy(spec.neck); this.chest.add(this.neck);
    this.head = new THREE.Group(); this.neck.add(this.head);
    this.tailRoot = new THREE.Group(); this.tailRoot.position.copy(spec.tailBase || new THREE.Vector3(0, 0.05, -0.15)); this.body.add(this.tailRoot);
    this.limbs = {};
    const mkLimb = (name, parent, x, y, z, [l1, l2]) => {
      const root = new THREE.Group(); root.position.set(x, y, z); parent.add(root);
      const joint = new THREE.Group(); joint.position.y = -l1; root.add(joint);
      const end = new THREE.Group(); end.position.y = -l2; joint.add(end);
      return (this.limbs[name] = { root, joint, end, l1, l2, side: Math.sign(x) });
    };
    mkLimb('fl', this.chest, -spec.shoulderX, spec.shoulderY || 0, 0, spec.front);
    mkLimb('fr', this.chest, spec.shoulderX, spec.shoulderY || 0, 0, spec.front);
    mkLimb('bl', this.hips, -spec.hipX, 0, spec.hipZ || 0, spec.back);
    mkLimb('br', this.hips, spec.hipX, 0, spec.hipZ || 0, spec.back);

    this.cur = pose(spec.poses?.stand || {});
    this.target = pose(spec.poses?.stand || {});
    this.look = { yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0, weight: 0, targetWeight: 0 };
    this.blink = 0; this._blinkT = 2;
    this.breath = Math.random() * 10;
    this.eyes = [];      // { group } rotated toward look target
    this.lids = [];      // meshes scaled by eyesOpen
    this.ears = [];      // groups rotated by ears value
    this.wings = [];     // { group, side }
    this.jaw = null;
    this.gait = { kind: 'none', phase: 0, amp: 0 };
    spec.build(this);

    // tail
    if (spec.tail) {
      const t = spec.tail;
      this.tailN = t.count;
      const sc = spec.scale || 1;
      this.tailSeg = (t.length * sc) / (t.count - 1);
      this.tailPts = Array.from({ length: t.count }, () => new THREE.Vector3());
      this.tailTgt = Array.from({ length: t.count }, () => new THREE.Vector3());
      this.tail = new TubeChain(t.count, { radial: t.radial || 10, radius: (u) => t.radius(u) * sc, color: t.color, material: t.material, smooth: 2 });
      this._tailInit = false;
    }
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    if (spec.scale) this.group.scale.setScalar(spec.scale);
  }

  setPose(p) { this.target = p; }

  /** a world point to look at (null to look ahead) */
  lookAt(world, weight = 1) {
    if (!world) { this.look.targetWeight = 0; return; }
    this.neck.updateWorldMatrix(true, false);
    _m.copy(this.neck.matrixWorld).invert();
    _v.copy(world).applyMatrix4(_m);
    const yaw = Math.atan2(_v.x, _v.z);
    const pitch = Math.atan2(_v.y, Math.hypot(_v.x, _v.z));
    const lim = this.spec.lookLimit || 1.2;
    this.look.targetYaw = THREE.MathUtils.clamp(yaw, -lim, lim);
    this.look.targetPitch = THREE.MathUtils.clamp(pitch, -0.9, 0.9);
    this.look.targetWeight = weight;
  }

  update(dt, t, ground = null) {
    const c = this.cur, T = this.target;
    const k = 1 - Math.exp(-dt * (this.spec.poseRate || 7));
    for (const key of POSE_KEYS) c[key] += (T[key] - c[key]) * k;
    const lk = 1 - Math.exp(-dt * 6);
    this.look.yaw += (this.look.targetYaw - this.look.yaw) * lk;
    this.look.pitch += (this.look.targetPitch - this.look.pitch) * lk;
    this.look.weight += (this.look.targetWeight - this.look.weight) * lk;
    const lw = this.look.weight;

    // gait overlay
    const G = this.gait;
    const ph = G.phase, a = G.amp;
    let bob = 0, fsl = 0, fsr = 0, fel = 0, fer = 0, bsl = 0, bsr = 0, bkl = 0, bkr = 0, pitchOff = 0;
    if (G.kind === 'bound' && a > 0.001) {
      // lemur-ish bound: front pair then back pair
      const s = Math.sin(ph), s2 = Math.sin(ph + Math.PI * 0.9);
      fsl = s * 0.8 * a; fsr = Math.sin(ph + 0.35) * 0.8 * a;
      fel = Math.max(0, -Math.cos(ph)) * 0.9 * a; fer = Math.max(0, -Math.cos(ph + 0.35)) * 0.9 * a;
      bsl = s2 * 0.9 * a; bsr = Math.sin(ph + Math.PI * 0.9 + 0.35) * 0.9 * a;
      bkl = Math.max(0, Math.cos(ph + Math.PI * 0.9)) * 1.1 * a; bkr = Math.max(0, Math.cos(ph + Math.PI * 0.9 + 0.35)) * 1.1 * a;
      bob = Math.abs(Math.sin(ph)) * 0.12 * a;
      pitchOff = Math.sin(ph) * 0.12 * a;
    } else if (G.kind === 'trot' && a > 0.001) {
      const s = Math.sin(ph);
      fsl = s * 0.6 * a; fsr = -s * 0.6 * a; bsl = -s * 0.6 * a; bsr = s * 0.6 * a;
      fel = Math.max(0, Math.cos(ph)) * 0.6 * a; fer = Math.max(0, -Math.cos(ph)) * 0.6 * a;
      bkl = Math.max(0, -Math.cos(ph)) * 0.8 * a; bkr = Math.max(0, Math.cos(ph)) * 0.8 * a;
      bob = Math.abs(Math.cos(ph)) * 0.05 * a;
      this.body.rotation.z = Math.sin(ph) * 0.06 * a;
    } else if (G.kind === 'climb' && a > 0.001) {
      const s = Math.sin(ph);
      fsl = s * 0.5 * a; fsr = -s * 0.5 * a; fel = (0.5 + s * 0.5) * 0.6 * a; fer = (0.5 - s * 0.5) * 0.6 * a;
      bsl = -s * 0.5 * a; bsr = s * 0.5 * a; bkl = (0.5 - s * 0.5) * 0.8 * a; bkr = (0.5 + s * 0.5) * 0.8 * a;
      bob = s * 0.04 * a;
    }

    this.breath += dt * (this.spec.breathRate || 1.6) * (T === this.spec.poses?.sleep ? 0.6 : 1);
    const br = Math.sin(this.breath) * 0.025;

    this.hips.position.y = c.hipH + bob;
    this.body.rotation.x = -(c.pitch + pitchOff);
    if (G.kind !== 'trot') this.body.rotation.z = c.roll;
    this.body.scale.set(1 + br, (1 + br) * c.squash, 1);
    this.neck.rotation.x = -c.neckPitch;
    // the pose's head angle when idle; when looking, aim straight at the target
    this.head.rotation.set(-(c.headPitch * (1 - lw) + this.look.pitch * lw), c.headYaw * (1 - lw) + this.look.yaw * lw, c.headRoll, 'YXZ');
    const L = this.limbs;
    L.fl.root.rotation.set(c.fSL + fsl, 0, -c.fZL); L.fl.joint.rotation.x = c.fEL + fel;
    L.fr.root.rotation.set(c.fSR + fsr, 0, c.fZR); L.fr.joint.rotation.x = c.fER + fer;
    L.bl.root.rotation.set(c.bSL + bsl, 0, -c.bZL); L.bl.joint.rotation.x = c.bKL + bkl;
    L.br.root.rotation.set(c.bSR + bsr, 0, c.bZR); L.br.joint.rotation.x = c.bKR + bkr;
    for (const e of this.ears) e.group.rotation.z = e.base + e.side * c.ears;
    for (const w of this.wings) w.update(c.wing, t);
    if (this.jaw) this.jaw.rotation.x = c.jaw * 0.6;

    // blink
    this._blinkT -= dt;
    if (this._blinkT < 0) { this.blink = 0.16; this._blinkT = 2 + Math.random() * 4; }
    this.blink = Math.max(0, this.blink - dt);
    const open = c.eyesOpen * (this.blink > 0 ? 0.08 : 1);
    for (const l of this.lids) l.scale.y = Math.max(0.06, open);
    for (const e of this.eyes) { e.group.rotation.set(-this.look.pitch * 0.3 * lw, e.baseYaw + this.look.yaw * 0.25 * lw, 0); }

    this.group.updateMatrixWorld(true);
    if (this.tail) this._updateTail(dt, ground);
    if (this.skinned) this.skinned.update();
  }

  _updateTail(dt, ground) {
    const c = this.cur, P = this.tailPts, T = this.tailTgt, n = this.tailN, seg = this.tailSeg;
    this.tailRoot.getWorldPosition(T[0]);
    // start direction: backwards along the body, lifted
    _q.setFromRotationMatrix(this.body.matrixWorld);
    _dir.set(0, 0, -1).applyAxisAngle(_axis.set(1, 0, 0), c.tailLift).applyQuaternion(_q);
    const tw = this.breath * 0.5;
    for (let i = 1; i < n; i++) {
      const u = i / (n - 1);
      // curl bends the tail up (around the body's local x), side curls sideways
      _axis.set(1, 0, 0).applyQuaternion(_q);
      _dir.applyAxisAngle(_axis, c.tailCurl * (0.4 + u) * 0.35);
      _axis.set(0, 1, 0).applyQuaternion(_q);
      _dir.applyAxisAngle(_axis, (c.tailSide + Math.sin(tw + u * 3) * 0.04) * (0.3 + u) * 0.3);
      _dir.y -= c.tailDroop * u * 0.12; _dir.normalize();
      T[i].copy(T[i - 1]).addScaledVector(_dir, seg);
    }
    if (!this._tailInit) { for (let i = 0; i < n; i++) P[i].copy(T[i]); this._tailInit = true; }
    P[0].copy(T[0]);
    const stiff = this.spec.tail.stiffness || 10;
    for (let i = 1; i < n; i++) {
      const kk = 1 - Math.exp(-dt * stiff * (1 - (i / n) * 0.75));
      P[i].lerp(T[i], kk);
    }
    // keep segment lengths, stay above the ground
    for (let i = 1; i < n; i++) {
      _v.subVectors(P[i], P[i - 1]);
      const d = _v.length() || 1e-5;
      P[i].copy(P[i - 1]).addScaledVector(_v, seg / d);
      if (ground !== null) {
        const r = this.spec.tail.radius(i / (n - 1)) * (this.spec.scale || 1) + 0.01;
        const gy = typeof ground === 'function' ? ground(P[i].x, P[i].z) : ground;
        if (P[i].y < gy + r) P[i].y = gy + r;
      }
    }
    this.tail.update(P);
  }

  /** world-space sphere(s) for picking */
  pickCenter(out = new THREE.Vector3()) { return this.body.localToWorld(out.set(0, 0, this.spec.bodyLen * 0.5)); }

  dispose() {
    this.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
    this.tail?.geo.dispose();
  }
}

/* --------------------------------------------------------- mesh helpers */
export function ellipsoid(rx, ry, rz, mat, seg = 24) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)), mat);
  m.scale.set(rx, ry, rz);
  return m;
}

/** capsule hanging down from its top (for limbs). r0 at top, r1 at bottom. */
export function limbMesh(len, r0, r1, mat) {
  const pts = [];
  const N = 10;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1, -len + Math.sin(a) * r1 + r1)); }
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r0, Math.sin(a) * r0 - r0 * 0.2)); }
  // reorder so the profile goes bottom → top
  pts.sort((a, b) => a.y - b.y);
  const geo = new THREE.LatheGeometry(pts, 14);
  return new THREE.Mesh(geo, mat);
}
