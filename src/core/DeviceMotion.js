import * as THREE from 'three';

/**
 * DeviceMotion — turns the phone's orientation into an eye position.
 *
 * Model: at calibration time the viewer's eye sits straight in front of the
 * screen. We assume the head stays put while the phone rotates, so the eye's
 * position *in phone coordinates* is the inverse of the phone's rotation since
 * calibration applied to (0, 0, d). That gives a true, physically-based
 * parallax. A sensitivity multiplier exaggerates it a little because real
 * people move their head and phone together.
 *
 * Fallbacks (US-03): mouse position on desktop, two-finger drag on touch
 * devices, and a slow "breathing" drift when nothing else is available.
 */

const _euler = new THREE.Euler();
const _q = new THREE.Quaternion();
const _qScreen = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();

class OneEuro {
  // One Euro filter: smooth when still, responsive when moving.
  constructor(minCutoff = 1.2, beta = 0.6, dCutoff = 1.0) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = null; this.dx = 0;
  }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(v, dt) {
    if (this.x === null) { this.x = v; return v; }
    const dv = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (dv - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
  reset() { this.x = null; this.dx = 0; }
}

export class DeviceMotion {
  constructor() {
    this.sensitivity = 1.35;       // >1 exaggerates parallax a little
    this.maxAngle = THREE.MathUtils.degToRad(38);
    this.mode = 'none';            // 'sensor' | 'pointer' | 'touch' | 'none'
    this.hasSensorData = false;
    this.permission = 'unknown';   // 'unknown' | 'needed' | 'granted' | 'denied'
    this.offset = new THREE.Vector2(); // eye offset as a fraction of eye distance
    this.zScale = 1;
    this.angularSpeed = 0;         // rad/s, for "physical" reactions (US-14)
    this.jolt = new THREE.Vector2(); // recent sideways shake, decays

    this._qNow = new THREE.Quaternion();
    this._qNeutral = null;
    this._qPrev = new THREE.Quaternion();
    this._fx = new OneEuro();
    this._fy = new OneEuro();
    this._raw = new THREE.Vector2();
    this._manual = new THREE.Vector2();
    this._manualTarget = new THREE.Vector2();
    this._lastSensorTime = 0;
    this._t = 0;
    this._onOrient = this._onOrient.bind(this);

    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') this.permission = 'needed';
  }

  get needsPermission() { return this.permission === 'needed'; }

  /** Must be called from a user gesture on iOS. */
  async requestPermission() {
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        this.permission = res === 'granted' ? 'granted' : 'denied';
      } catch (e) {
        // iOS throws when the call isn't inside a real tap (e.g. pointerdown).
        // That's not a "no" from the person, so stay askable and retry on the next tap.
        this.permission = 'needed';
      }
    } else {
      this.permission = 'granted';
    }
    if (this.permission === 'granted') this.listen();
    return this.permission;
  }

  listen() {
    if (this._listening) return;
    this._listening = true;
    window.addEventListener('deviceorientation', this._onOrient, true);
  }

  start() {
    if (!this.needsPermission) this.listen();
  }

  recalibrate() {
    this._qNeutral = null;
    this._fx.reset(); this._fy.reset();
  }

  /** Desktop / touch fallback: x, y in -1..1 */
  setManual(x, y, source = 'pointer') {
    this._manualTarget.set(THREE.MathUtils.clamp(x, -1, 1), THREE.MathUtils.clamp(y, -1, 1));
    this._manualTime = performance.now();
    if (!this._sensorActive()) this.mode = source;
  }

  _sensorActive() { return performance.now() - this._lastSensorTime < 1500; }

  _screenAngle() {
    const so = screen.orientation;
    if (so && typeof so.angle === 'number') return so.angle;
    return typeof window.orientation === 'number' ? window.orientation : 0;
  }

  _onOrient(e) {
    if (e.beta == null || e.gamma == null) return;
    const d2r = Math.PI / 180;
    // W3C: device→world rotation = Rz(alpha) · Rx(beta) · Ry(gamma)
    _euler.set((e.beta || 0) * d2r, (e.gamma || 0) * d2r, (e.alpha || 0) * d2r, 'ZXY');
    _q.setFromEuler(_euler);
    // account for the screen being rotated relative to the device body
    _qScreen.setFromAxisAngle(_zAxis, -this._screenAngle() * d2r);
    _q.multiply(_qScreen);
    this._qNow.copy(_q);
    this._lastSensorTime = performance.now();
    this.hasSensorData = true;
    this.mode = 'sensor';
    if (!this._qNeutral) { this._qNeutral = this._qNow.clone(); this._qPrev.copy(this._qNow); }
  }

  update(dt) {
    this._t += dt;
    const sensor = this._sensorActive() && this._qNeutral;
    let tx = 0, ty = 0, tz = 1;

    if (sensor) {
      // relative rotation: eye_device = q_now^-1 · q_neutral · (0,0,1)
      const rel = _q.copy(this._qNow).invert().multiply(this._qNeutral);
      // posture changes: if the phone has been rotated a lot, quietly recentre
      let angle = 2 * Math.acos(Math.min(1, Math.abs(rel.w)));
      const recenterRate = angle > THREE.MathUtils.degToRad(55) ? 2.5 : 0.035;
      this._qNeutral.slerp(this._qNow, 1 - Math.exp(-recenterRate * dt));

      // exaggerate and clamp angle
      if (angle > 1e-5) {
        const s = Math.sin(angle / 2);
        const axis = _v.set(rel.x / s, rel.y / s, rel.z / s);
        if (rel.w < 0) axis.negate();
        let a = Math.min(angle * this.sensitivity, this.maxAngle);
        rel.setFromAxisAngle(axis, a);
      }
      const eye = _v.set(0, 0, 1).applyQuaternion(rel);
      tx = eye.x; ty = eye.y; tz = Math.max(0.6, eye.z);

      // angular speed (for physical reactions)
      const dq = this._qPrev.clone().invert().multiply(this._qNow);
      const da = 2 * Math.acos(Math.min(1, Math.abs(dq.w)));
      this.angularSpeed = THREE.MathUtils.lerp(this.angularSpeed, da / Math.max(dt, 1e-3), 0.3);
      this._qPrev.copy(this._qNow);
    } else {
      const manualRecent = this._manualTime && performance.now() - this._manualTime < 4000;
      if (manualRecent) {
        this._manual.lerp(this._manualTarget, 1 - Math.exp(-6 * dt));
      } else {
        // gentle breathing drift so the depth still reads with no input
        const t = this._t;
        this._manualTarget.set(Math.sin(t * 0.21) * 0.35 + Math.sin(t * 0.07) * 0.2, Math.sin(t * 0.17 + 1) * 0.25);
        this._manual.lerp(this._manualTarget, 1 - Math.exp(-1.5 * dt));
        if (this.mode !== 'sensor') this.mode = 'none';
      }
      const maxOff = Math.sin(this.maxAngle) * 0.9;
      tx = this._manual.x * maxOff;
      ty = this._manual.y * maxOff;
      tz = Math.sqrt(Math.max(0.36, 1 - tx * tx - ty * ty));
    }

    const fdt = Math.max(dt, 1 / 240);
    const x = this._fx.filter(tx, fdt);
    const y = this._fy.filter(ty, fdt);
    this._raw.set(tx, ty);
    const prevX = this.offset.x, prevY = this.offset.y;
    this.offset.set(x, y);
    this.zScale = tz;
    // jolt: quick lateral motion of the view, decays — used to slosh things
    this.jolt.x = THREE.MathUtils.lerp(this.jolt.x, (x - prevX) / fdt, 0.2);
    this.jolt.y = THREE.MathUtils.lerp(this.jolt.y, (y - prevY) / fdt, 0.2);
  }
}
