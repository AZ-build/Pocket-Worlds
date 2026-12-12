import * as THREE from 'three';

/**
 * Keeps fish solid: no fish ever passes through another fish or through the
 * rocks and coral. Each fish is a short capsule (three spheres along its
 * heading: head, middle, tail), so long bodies collide along their length,
 * not just at the centre. Runs after every brain has steered, as a final
 * position fix; the brains' own look-ahead steering (Mover.avoid) means this
 * rarely has to do much, so nobody visibly "bounces".
 */
const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();
const PTS = [-0.32, 0, 0.3];          // along the body, in body lengths (tail .. nose)

function point(m, k, out) { return out.copy(m.pos).addScaledVector(m.heading, PTS[k] * m.size); }
const radius = (m) => m.size * (m.bodyR ?? 0.17);

export function resolveOverlaps(movers, colliders, iterations = 2) {
  const n = movers.length;
  for (let it = 0; it < iterations; it++) {
    // fish against fish
    for (let i = 0; i < n; i++) {
      const a = movers[i];
      for (let j = i + 1; j < n; j++) {
        const b = movers[j];
        const reach = (a.size + b.size) * 0.7;
        if (Math.abs(a.pos.x - b.pos.x) > reach || Math.abs(a.pos.y - b.pos.y) > reach || Math.abs(a.pos.z - b.pos.z) > reach) continue;
        const R = radius(a) + radius(b);
        let best = 0;
        for (let ka = 0; ka < 3; ka++) {
          point(a, ka, _p);
          for (let kb = 0; kb < 3; kb++) {
            point(b, kb, _q);
            _d.subVectors(_p, _q);
            const dist = _d.length();
            if (dist < R && R - dist > best) {
              best = R - dist;
              if (dist < 1e-4) _d.set(0, 1, 0); else _d.multiplyScalar(1 / dist);
              _p.copy(_d); // remember the direction
            }
          }
          if (best > 0) break;
        }
        if (best > 0) {
          // the smaller fish gives way more
          const wa = b.size / (a.size + b.size), wb = 1 - wa;
          a.pos.addScaledVector(_p, best * wa);
          b.pos.addScaledVector(_p, -best * wb);
          // and neither keeps swimming into the other
          const va = a.vel.dot(_p), vb = b.vel.dot(_p);
          if (va < 0) a.vel.addScaledVector(_p, -va * 0.8);
          if (vb > 0) b.vel.addScaledVector(_p, -vb * 0.8);
        }
      }
    }
    // fish against rocks and coral
    for (const m of movers) {
      const r = radius(m);
      for (const c of colliders) {
        if (c.soft) continue;
        for (let k = 0; k < 3; k++) {
          point(m, k, _p);
          _d.subVectors(_p, c.c);
          const dist = _d.length(), R = c.r + r;
          if (dist < R) {
            _d.multiplyScalar(1 / Math.max(dist, 1e-4));
            m.pos.addScaledVector(_d, R - dist);
            const v = m.vel.dot(_d);
            if (v < 0) m.vel.addScaledVector(_d, -v);
          }
        }
      }
    }
  }
  for (const m of movers) m.model.group.position.copy(m.pos);
}

/**
 * Look-ahead avoidance of other fish: if we're on course to pass too close
 * within the next second or so, veer sideways (and a little up or down)
 * well before contact, the way real fish slip past each other.
 */
export function avoidFish(self, movers, out) {
  for (const o of movers) {
    if (o === self) continue;
    _d.subVectors(o.pos, self.pos);
    const dist = _d.length();
    const R = (self.size + o.size) * 0.55;
    if (dist > R + 3) continue;
    _q.subVectors(o.vel, self.vel);                       // relative velocity
    const vv = _q.lengthSq();
    let t = vv > 1e-5 ? -_d.dot(_q) / vv : 0;            // time of closest approach
    t = THREE.MathUtils.clamp(t, 0, 1.3);
    _p.copy(_d).addScaledVector(_q, t);                  // separation at that time
    const miss = _p.length();
    if (miss < R) {
      const urgency = (1 - miss / R) * (1 - t / 1.5) * (dist < R ? 2 : 1);
      if (miss < 1e-3) _p.set(-self.heading.z, 0.3, self.heading.x);
      out.addScaledVector(_p.normalize(), -urgency * 4.5);
    }
  }
}

/**
 * The actual surfaces of rocks, the arch and corals, as a point cloud of
 * (position, outward normal) in a spatial hash. Fish test their head, middle
 * and tail against it, so they can swim close to (and through the arch of)
 * the real shapes without clipping into them. Built once per layout.
 */
export class SurfaceField {
  constructor(cell = 0.5) { this.cell = cell; this.map = new Map(); this.count = 0; }
  key(x, y, z) { const c = this.cell; return `${Math.floor(x / c)},${Math.floor(y / c)},${Math.floor(z / c)}`; }

  addObject(obj, spacing = 0.14) {
    obj.updateMatrixWorld(true);
    const seen = new Set();
    const v = new THREE.Vector3(), nv = new THREE.Vector3(), nm = new THREE.Matrix3();
    obj.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || !m.geometry.attributes.normal) return;
      const pos = m.geometry.attributes.position, nrm = m.geometry.attributes.normal;
      nm.getNormalMatrix(m.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        const q = `${Math.round(v.x / spacing)},${Math.round(v.y / spacing)},${Math.round(v.z / spacing)}`;
        if (seen.has(q)) continue;
        seen.add(q);
        nv.fromBufferAttribute(nrm, i).applyMatrix3(nm);
        if (!(nv.lengthSq() > 1e-8) || !Number.isFinite(v.x + v.y + v.z)) continue;   // degenerate samples
        nv.normalize();
        const k = this.key(v.x, v.y, v.z);
        let list = this.map.get(k);
        if (!list) this.map.set(k, (list = []));
        list.push(v.x, v.y, v.z, nv.x, nv.y, nv.z);
        this.count++;
      }
    });
  }

  /** push point p (radius r) out of the surface; returns the correction vector or null */
  push(p, r, out) {
    const c = this.cell;
    const cx = Math.floor(p.x / c), cy = Math.floor(p.y / c), cz = Math.floor(p.z / c);
    let best = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = this.map.get(`${cx + dx},${cy + dy},${cz + dz}`);
      if (!list) continue;
      for (let i = 0; i < list.length; i += 6) {
        const ox = p.x - list[i], oy = p.y - list[i + 1], oz = p.z - list[i + 2];
        const d2 = ox * ox + oy * oy + oz * oz;
        if (d2 > r * r * 2.2) continue;
        // depth below this surface sample along its normal
        const h = ox * list[i + 3] + oy * list[i + 4] + oz * list[i + 5];
        const pen = r - h;
        if (pen > best && h > -r * 2) { best = pen; out.set(list[i + 3], list[i + 4], list[i + 5]); }
      }
    }
    if (best <= 0) return null;
    return out.multiplyScalar(best);
  }
}

const _fix = new THREE.Vector3();
export function resolveSurfaces(movers, field) {
  if (!field) return;
  for (const m of movers) {
    const r = radius(m) * 1.1;
    for (let k = 0; k < 3; k++) {
      point(m, k, _p);
      if (field.push(_p, r, _fix) && Number.isFinite(_fix.x + _fix.y + _fix.z)) {
        m.pos.add(_fix);
        _fix.normalize();
        const v = m.vel.dot(_fix);
        if (v < 0) m.vel.addScaledVector(_fix, -v);
      }
    }
    m.model.group.position.copy(m.pos);
  }
}
