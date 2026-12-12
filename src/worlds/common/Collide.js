import * as THREE from 'three';

/**
 * Collide — keeps creatures from passing through toys and furniture.
 *
 * A creature is approximated by a short chain of circles along its spine
 * (chest, middle, hips) on the floor plane. Toys are light, so when a body
 * overlaps one the toy is pushed out and given the body's momentum, the way
 * a real ball gets nudged when a pet trots into it. Furniture is heavy, so
 * the creature is pushed out instead.
 */

const _f = new THREE.Vector2();

function circles(c, len, r) {
  _f.set(Math.sin(c.yaw), Math.cos(c.yaw));
  const p = c.pos;
  return [
    { x: p.x + _f.x * len * 0.85, z: p.z + _f.y * len * 0.85, r: r * 0.65 }, // head
    { x: p.x + _f.x * len * 0.45, z: p.z + _f.y * len * 0.45, r: r * 0.9 },
    { x: p.x, z: p.z, r },
    { x: p.x - _f.x * len * 0.4, z: p.z - _f.y * len * 0.4, r: r * 0.85 },
  ];
}

/**
 * Bump a ball out of a creature's body. ball: { pos, vel, r }.
 * opts: { len, r, floorY, onFloor, dt }. Returns true on contact.
 */
export function bumpBall(c, ball, { len = 0.8, r = 0.3, floorY = 0, onFloor = true, dt = 1 / 60 } = {}) {
  const prev = c._colPrev || (c._colPrev = c.pos.clone());
  const vx = (c.pos.x - prev.x) / Math.max(dt, 1e-3), vz = (c.pos.z - prev.z) / Math.max(dt, 1e-3);
  prev.copy(c.pos);
  if (!onFloor || !ball) return false;
  // only when the ball is down at body height
  if (ball.pos.y - floorY > r * 2.2 + ball.r) return false;
  let hit = false;
  for (const k of circles(c, len, r)) {
    const dx = ball.pos.x - k.x, dz = ball.pos.z - k.z, d = Math.hypot(dx, dz), min = k.r + ball.r;
    if (d >= min) continue;
    hit = true;
    const nx = d > 1e-4 ? dx / d : _f.x, nz = d > 1e-4 ? dz / d : _f.y;
    ball.pos.x = k.x + nx * min; ball.pos.z = k.z + nz * min;
    // transfer the body's motion along the contact normal, plus a little to get it rolling
    const vn = (vx - ball.vel.x) * nx + (vz - ball.vel.z) * nz;
    const push = Math.max(0, vn) * 1.25 + 0.25;
    ball.vel.x += nx * push; ball.vel.z += nz * push;
  }
  return hit;
}

/**
 * Keep a point (a creature's centre) outside furniture circles.
 * `except` is a point the creature is deliberately heading to; an obstacle
 * containing it is ignored so the creature can still reach its goal.
 */
export function pushOut(pos, r, obstacles, except = null, shrink = 0.85) {
  for (const o of obstacles || []) {
    const R = o.r * shrink + r;
    if (except && Math.hypot(except.x - o.x, except.z - o.z) < R) continue;
    const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz);
    if (d < R && d > 1e-4) { pos.x = o.x + (dx / d) * R; pos.z = o.z + (dz / d) * R; }
  }
}
