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

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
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
    this._seed = Math.random() * 100; this._tilt = 0; this._tiltTimer = 2; this._earT = 2; this._earFlick = null;
    this.eyes = [];      // { group } rotated toward look target
    this.lids = [];      // meshes scaled by eyesOpen
    this.ears = [];      // groups rotated by ears value
    this.wings = [];     // { group, side }
    this.jaw = null;
    this.gait = { kind: 'none', phase: 0, amp: 0 };
    // foot planting: feet stick to the ground while they carry weight and step in arcs
    this.feet = {};
    for (const k of ['fl', 'fr', 'bl', 'br']) this.feet[k] = { pos: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), stance: true, init: false };
    this.walkPhase = 0; this._lastPos = new THREE.Vector3(); this._vel = new THREE.Vector3(); this._hasLast = false;
    spec.build(this);
    // wet corneas: a thin glossy shell over each eye that mirrors the room's lights
    if (!Rig._corneaMat) Rig._corneaMat = new THREE.MeshPhysicalMaterial({ color: '#000000', roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.4, depthWrite: false, envMapIntensity: 2.2, specularIntensity: 1 });
    for (const e of this.eyes) {
      const box = new THREE.Box3();
      e.group.children.forEach((ch) => { if (ch.isMesh) { ch.updateMatrix(); ch.geometry.computeBoundingBox(); const b = ch.geometry.boundingBox.clone().applyMatrix4(ch.matrix); box.union(b); } });
      if (box.isEmpty()) continue;
      const sz = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
      const cornea = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), Rig._corneaMat);
      cornea.scale.set(sz.x * 1.06, sz.y * 1.06, Math.max(sz.z, sz.x * 0.6) * 1.06); cornea.position.copy(ctr); cornea.renderOrder = 2; cornea.castShadow = false;
      e.group.add(cornea);
    }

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
    // turning: measure how fast the whole body is swinging round, so the head can lead the
    // turn and the body can lean into it (stops turns reading as a stiff turntable spin)
    const gy = this.group.rotation.y;
    if (this._gy === undefined) this._gy = gy;
    let dgy = gy - this._gy; dgy = Math.atan2(Math.sin(dgy), Math.cos(dgy)); this._gy = gy;
    const wRaw = dt > 0 ? THREE.MathUtils.clamp(dgy / dt, -8, 8) : 0;
    this._turnW = (this._turnW || 0) + (wRaw - (this._turnW || 0)) * (1 - Math.exp(-dt * 8));
    const turnLead = THREE.MathUtils.clamp(this._turnW * 0.16, -0.45, 0.45);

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

    const ikW = ground !== null && ground !== undefined && (G.kind === 'bound' || G.kind === 'trot') ? Math.min(1, a * 1.4) : 0;
    if (ikW > 0) { const k = 1 - ikW; fsl *= k; fsr *= k; fel *= k; fer *= k; bsl *= k; bsr *= k; bkl *= k; bkr *= k; bob *= k; }
    this.hips.position.y = c.hipH + bob;
    this.body.rotation.x = -(c.pitch + pitchOff);
    if (G.kind !== 'trot') this.body.rotation.z = c.roll;
    this.body.scale.set(1 + br, (1 + br) * c.squash, 1);
    this.neck.rotation.x = -c.neckPitch;
    // the pose's head angle when idle; when looking, aim straight at the target
    // idle life: small head drifts, curious tilts and weight shifts, quieter while moving or asleep
    const idle = (1 - Math.min(1, a * 2)) * c.eyesOpen;
    const tt = this.breath * 0.7 + this._seed;
    const nYaw = (Math.sin(tt * 0.53) * 0.6 + Math.sin(tt * 1.37 + 2) * 0.4) * 0.12 * idle;
    const nPitch = Math.sin(tt * 0.71 + 1) * 0.05 * idle;
    this._tilt += ((this._tiltT || 0) - this._tilt) * Math.min(1, dt * 4);
    this._tiltTimer -= dt;
    if (this._tiltTimer < 0) { this._tiltTimer = 3 + Math.random() * 6; this._tiltT = Math.random() < 0.35 ? (Math.random() - 0.5) * 0.7 : 0; }
    this.head.rotation.set(-(c.headPitch * (1 - lw) + this.look.pitch * lw) + nPitch, c.headYaw * (1 - lw) + this.look.yaw * lw + nYaw * (1 - lw * 0.7) + turnLead * (1 - lw * 0.8), c.headRoll + this._tilt * idle, 'YXZ');
    this.body.rotation.z += Math.sin(tt * 0.37) * 0.03 * idle;
    // lean into the turn while moving, a little twist of the neck toward it when standing
    this.body.rotation.z += THREE.MathUtils.clamp(-this._turnW * 0.05 * Math.min(1, a * 2), -0.18, 0.18);
    this.neck.rotation.y = turnLead * 0.5;
    const L = this.limbs;
    L.fl.root.rotation.set(c.fSL + fsl, 0, -c.fZL); L.fl.joint.rotation.x = c.fEL + fel;
    L.fr.root.rotation.set(c.fSR + fsr, 0, c.fZR); L.fr.joint.rotation.x = c.fER + fer;
    L.bl.root.rotation.set(c.bSL + bsl, 0, -c.bZL); L.bl.joint.rotation.x = c.bKL + bkl;
    L.br.root.rotation.set(c.bSR + bsr, 0, c.bZR); L.br.joint.rotation.x = c.bKR + bkr;
    if (ground !== null && ground !== undefined && (G.kind === 'bound' || G.kind === 'trot')) this._plantFeet(dt, ground, Math.min(1, a * 1.4));
    else this._resetFeet();
    this._earT -= dt;
    if (this._earT < 0) { this._earT = 1.5 + Math.random() * 5; this._earFlick = { i: Math.floor(Math.random() * 2), t: 0.25 }; }
    if (this._earFlick) this._earFlick.t -= dt;
    // ears jiggle: a little spring driven by how the head accelerates (bounces when trotting,
    // swings when turning, then settles)
    if (this.ears.length && dt > 0) {
      this.head.getWorldPosition(_v);
      if (!this._hp) { this._hp = _v.clone(); this._hv = new THREE.Vector3(); this._ha = new THREE.Vector3(); }
      const hv = _v2.subVectors(_v, this._hp).divideScalar(Math.max(dt, 1 / 120));
      this._ha.lerp(_v3.subVectors(hv, this._hv).divideScalar(Math.max(dt, 1 / 120)), 0.35);
      this._hv.copy(hv); this._hp.copy(_v);
      _q.setFromRotationMatrix(this.head.matrixWorld).invert();
      const la = _v3.copy(this._ha).clampLength(0, 40).applyQuaternion(_q);
      const h = Math.min(dt, 1 / 30);
      for (const e of this.ears) {
        e.th = e.th || 0; e.w = e.w || 0;
        const drive = la.y * 0.012 + la.x * e.side * 0.008;
        e.w += (-140 * e.th - 9 * e.w + drive * 140) * h; e.th += e.w * h;
        e.th = THREE.MathUtils.clamp(e.th, -0.5, 0.5);
      }
    }
    this.ears.forEach((e, i) => { const f = this._earFlick && this._earFlick.i === i && this._earFlick.t > 0 ? Math.sin(this._earFlick.t / 0.25 * Math.PI) * 0.35 : 0; e.group.rotation.z = e.base + e.side * (c.ears + f + (e.th || 0)); });
    for (const w of this.wings) w.update(c.wing, t);
    if (this.jaw) this.jaw.rotation.x = c.jaw * 0.6;

    // blink
    // blink: a quick close and a slower reopen; sometimes a double blink, and a blink
    // tends to come with a big head turn, as real animals do
    const BL = 0.2;
    this._blinkT -= dt;
    if (this._blinkT < 0 || (Math.abs(turnLead) > 0.25 && this.blink <= 0 && this._blinkT < 1.6)) {
      this.blink = BL; this._blinkT = Math.random() < 0.2 ? BL + 0.12 : 2 + Math.random() * 4;
    }
    this.blink = Math.max(0, this.blink - dt);
    const bp = this.blink > 0 ? 1 - this.blink / BL : 1; // 0..1 through the blink
    const shut = this.blink > 0 ? (bp < 0.35 ? bp / 0.35 : 1 - (bp - 0.35) / 0.65) : 0;
    const open = c.eyesOpen * (1 - 0.92 * shut * shut * (3 - 2 * shut));
    for (const l of this.lids) l.scale.y = Math.max(0.06, open);
    // eyes: small quick darts while idle, and they lead the head into a turn
    this._sacT = (this._sacT ?? 1) - dt;
    if (this._sacT < 0) { this._sacT = 0.5 + Math.random() * 2; this._sac = { y: (Math.random() - 0.5) * 0.3 * idle, x: (Math.random() - 0.5) * 0.14 * idle }; }
    const sc = this._sac || { x: 0, y: 0 }, ek = Math.min(1, dt * 30);
    this._eyeX = (this._eyeX || 0) + (sc.x - (this._eyeX || 0)) * ek;
    this._eyeY = (this._eyeY || 0) + (sc.y + turnLead * 0.6 - (this._eyeY || 0)) * ek;
    for (const e of this.eyes) { e.group.rotation.set(-this.look.pitch * 0.3 * lw + this._eyeX, e.baseYaw + this.look.yaw * 0.25 * lw + this._eyeY, 0); }

    this.group.updateMatrixWorld(true);
    if (this.tail) this._updateTail(dt, ground);
    if (this.skinned) this.skinned.update();
  }

  _resetFeet() { for (const k in this.feet) this.feet[k].init = false; this._hasLast = false; }

  /**
   * Procedural stepping: each foot is either planted (fixed in the world) or
   * swinging in an arc toward where it should land next. The pattern (which
   * feet move together) comes from the gait; the stride from the legs' length.
   * A two-bone IK then bends each leg to reach its foot, blended over the pose.
   */
  _plantFeet(dt, ground, w) {
    const G = this.gait, spec = this.spec, sc = spec.scale || 1;
    this.group.updateMatrixWorld(true);
    const gp = this.group.getWorldPosition(_v2);
    if (this._hasLast && dt > 0) this._vel.subVectors(gp, this._lastPos).divideScalar(dt).setY(0);
    else this._vel.set(0, 0, 0);
    this._lastPos.copy(gp); this._hasLast = true;
    const speed = this._vel.length();
    const front = spec.front, back = spec.back;
    const stride = (spec.stride || (back[0] + back[1]) * 1.5) * sc;
    const pat = G.kind === 'trot' ? { fl: 0, br: 0, fr: 0.5, bl: 0.5, duty: 0.58 } : { fl: 0, fr: 0.1, bl: 0.5, br: 0.6, duty: 0.42 };
    this.walkPhase += speed * dt / stride + (speed < 0.05 ? dt * 0.9 * w : 0);
    const gy = (x, z) => (typeof ground === 'function' ? ground(x, z) : ground);
    const footR = (spec.footR ?? 0.035) * sc;
    for (const k of ['fl', 'fr', 'bl', 'br']) {
      const L = this.limbs[k], F = this.feet[k];
      // neutral: where the pose puts this foot, dropped onto the ground
      const nP = L.end.getWorldPosition(_v);
      nP.y = gy(nP.x, nP.z) + footR;
      if (!F.init || F.pos.distanceTo(nP) > stride * 1.2) { F.pos.copy(nP); F.from.copy(nP); F.stance = true; F.init = true; }
      const ph = (this.walkPhase + pat[k]) % 1;
      const stance = ph < pat.duty;
      if (!stance) {
        const sw = (ph - pat.duty) / (1 - pat.duty);
        if (F.stance) { F.from.copy(F.pos); F.stance = false; }
        // land ahead of neutral by half the distance covered while planted
        const lead = speed > 0.05 ? stride * pat.duty * 0.5 / Math.max(speed, 1e-3) : 0;
        F.to.copy(nP).addScaledVector(this._vel, Math.min(lead, 0.6));
        F.to.y = gy(F.to.x, F.to.z) + footR;
        const e = sw * sw * (3 - 2 * sw);
        F.pos.lerpVectors(F.from, F.to, e);
        F.pos.y += Math.sin(sw * Math.PI) * stride * (G.kind === 'trot' ? 0.12 : 0.18);
      } else if (!F.stance) { F.stance = true; F.pos.copy(F.to); }
      this._solveLeg(L, F.pos, k[0] === 'b' ? 1 : -1, w);
    }
    // body bobs as weight shifts
    this.hips.position.y += -Math.abs(Math.sin(this.walkPhase * Math.PI * 2)) * 0.03 * w;
  }

  _solveLeg(L, target, s, w) {
    const parent = L.root.parent;
    const tl = parent.worldToLocal(_v.copy(target)).sub(L.root.position);
    const l1 = L.l1, l2 = L.l2;
    const d = THREE.MathUtils.clamp(Math.hypot(tl.y, tl.z), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    const aT = Math.atan2(-tl.z, -tl.y);
    const gam = Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    const alp = Math.acos(THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    const b = s * (Math.PI - gam), a = aT - s * alp;
    L.root.rotation.x += (a - L.root.rotation.x) * w;
    L.joint.rotation.x += (b - L.joint.rotation.x) * w;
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
      // a walking swish in time with the stride, travelling down the tail
      const swish = Math.sin((this.gait?.phase || 0) - u * 1.6) * 0.9 * (this.gait?.amp || 0);
      _dir.applyAxisAngle(_axis, (c.tailSide + swish + Math.sin(tw + u * 3) * 0.04) * (0.3 + u) * 0.3);
      _dir.y -= c.tailDroop * u * 0.12; _dir.normalize();
      T[i].copy(T[i - 1]).addScaledVector(_dir, seg);
    }
    if (!this._tailInit) { for (let i = 0; i < n; i++) P[i].copy(T[i]); this._tailV = P.map(() => new THREE.Vector3()); this._tailInit = true; }
    P[0].copy(T[0]);
    // springy follow-through: each segment chases its target with a little momentum, so the tail
    // keeps swinging and settles after a stop or a turn instead of tracking rigidly
    const stiff = this.spec.tail.stiffness || 10, V = this._tailV, h = Math.min(dt, 1 / 30);
    for (let i = 1; i < n; i++) {
      const k = stiff * (1 - (i / n) * 0.7), kSpring = k * k * 0.9, damp = 2 * k * 0.55;
      _v.subVectors(T[i], P[i]).multiplyScalar(kSpring).addScaledVector(V[i], -damp);
      V[i].addScaledVector(_v, h);
      P[i].addScaledVector(V[i], h);
      if (P[i].distanceToSquared(T[i]) > 4) { P[i].copy(T[i]); V[i].set(0, 0, 0); }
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
        // low-lying tail stays out of solid props (stumps, the teacup, the pool...) instead of passing through
        const obs = this.tailObstacles;
        if (obs && P[i].y < gy + 0.6) for (const o of obs) {
          if (Math.hypot(P[0].x - o.x, P[0].z - o.z) < o.r) continue; // sitting in or on it: let the tail lie there
          const dx = P[i].x - o.x, dz = P[i].z - o.z, d = Math.hypot(dx, dz), R = o.r * 0.85;
          if (d < R && d > 1e-4) { P[i].x = o.x + dx / d * R; P[i].z = o.z + dz / d * R; }
        }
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

/**
 * Night eyeshine: a creature's eyes (rig.eyeMat) catch the light and glow when it looks toward the viewer in the dark.
 * Call every frame with the world's night factor.
 */
export function eyeshine(rig, cam, night, dt, { glow = '#ff8a20', base = null, baseI = null, gain = 6 } = {}) {
  const m = rig?.eyeMat; if (!m) return;
  if (!m.userData.base) m.userData.base = { c: base ? new THREE.Color(base) : m.emissive.clone(), i: baseI ?? m.emissiveIntensity, g: new THREE.Color(glow) };
  const B = m.userData.base; let k = 0;
  if (night > 0.3) { rig.head.getWorldQuaternion(_q); _v.set(0, 0, 1).applyQuaternion(_q); rig.head.getWorldPosition(_v2); _v2.subVectors(cam, _v2).normalize(); k = Math.max(0, _v.dot(_v2) - 0.6) / 0.4; }
  const shine = k * k * (night - 0.3) * gain;
  m.emissiveIntensity += (B.i + shine - m.emissiveIntensity) * Math.min(1, dt * 4);
  m.emissive.copy(B.c).lerp(B.g, Math.min(1, shine * 2));
}
