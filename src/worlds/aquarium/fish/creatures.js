import * as THREE from 'three';
import { avoidFish } from './collide.js';

/**
 * Creature behaviour: a small utility-based brain on top of steering.
 *
 *   needs      hunger, energy (rest), familiarity with you
 *   traits     curiosity, boldness, energy, sociability, appetite (0..1)
 *   activities wander · rest · sleep · socialize · explore · glass (come see
 *              you) · home (clownfish ↔ anemone) · surface (betta gulps air)
 *   reactions  eat food · follow finger · investigate a tap · startle/hide ·
 *              puff up (puffer)
 *
 * Activities are scored with weights from traits and needs, then picked by
 * weighted random choice so behaviour is varied but in character.
 */

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _desired = new THREE.Vector3();
const _force = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export const TRAIT_WORDS = {
  curiosity: ['Cautious', 'Curious'], boldness: ['Shy', 'Bold'], energy: ['Mellow', 'Energetic'],
  sociability: ['Independent', 'Social'], appetite: ['Picky eater', 'Always hungry'],
};

export function randomTraits() {
  const r = () => Math.round(Math.min(1, Math.max(0, 0.5 + (Math.random() - 0.5) * 1.1)) * 100) / 100;
  return { curiosity: r(), boldness: r(), energy: r(), sociability: r(), appetite: r() };
}

function weightedPick(options) {
  let total = 0;
  for (const o of options) total += Math.max(0, o.w) ** 2;
  let x = Math.random() * total;
  for (const o of options) { x -= Math.max(0, o.w) ** 2; if (x <= 0) return o; }
  return options[0];
}

/* ------------------------------------------------------------------ steering */
export class Mover {
  constructor(model, cfg, ctx) {
    this.model = model;
    this.cfg = cfg;
    this.ctx = ctx;
    this.size = model.size;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3(1, 0, 0);
    this.heading = new THREE.Vector3(1, 0, 0);
    this._look = new THREE.Vector3();
    this.lookDir = null;   // when set and slow, face this way (e.g. at the viewer)
    this.speed = 0;
    this.yawRate = 0;
    this.roll = 0;
    this.inflate = 0;
    this._prevYaw = 0;
  }

  /** forces that keep the fish inside the tank and off the decor */
  avoid(out, ahead = 0.7) {
    const { bounds: b, colliders, floorAt } = this.ctx;
    const p = _a.copy(this.pos).addScaledVector(this.vel, ahead);
    const m = 1.4 + this.size * 0.5;
    const push = (d, dir) => { if (d < m) out.addScaledVector(dir, ((m - d) / m) ** 2 * 9); };
    push(p.x - b.minX, _b.set(1, 0, 0)); push(b.maxX - p.x, _b.set(-1, 0, 0));
    push(b.maxY - p.y, _b.set(0, -1, 0));
    push(p.z - b.minZ, _b.set(0, 0, 1)); push(b.maxZ - p.z, _b.set(0, 0, -1));
    const fl = floorAt(p.x, p.z) + 0.45 + this.size * 0.3;
    if (p.y < fl + 1.2) out.y += ((fl + 1.2 - p.y) / 1.2) ** 2 * 10;
    for (const c of colliders) {
      _b.subVectors(p, c.c);
      const d = _b.length();
      const R = c.r + this.size * 0.45 + 0.35;
      if (d < R + 0.8) {
        const k = THREE.MathUtils.clamp((R + 0.8 - d) / 0.8, 0, 2);
        _b.normalize();
        out.addScaledVector(_b, k * k * 7);
        // slide around rather than bounce: add a tangential component
        const tang = _a.crossVectors(_b, UP).normalize();
        if (tang.dot(this.vel) < 0) tang.negate();
        out.addScaledVector(tang, k * 3);
        p.copy(this.pos).addScaledVector(this.vel, ahead);
      }
    }
    if (this.ctx.movers) avoidFish(this, this.ctx.movers, out);
    return out;
  }

  hardClamp() {
    const { bounds: b, colliders, floorAt } = this.ctx;
    const p = this.pos;
    p.x = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
    p.y = Math.min(p.y, b.maxY);
    p.z = THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
    const fl = floorAt(p.x, p.z) + 0.3 + this.size * 0.25;
    if (p.y < fl) p.y = fl;
    for (const c of colliders) {
      _b.subVectors(p, c.c);
      const d = _b.length();
      const R = c.r + this.size * 0.3;
      if (d < R) p.copy(c.c).addScaledVector(_b.normalize(), R);
    }
  }

  steer(dt, desiredVel, { accel = 3, turn = this.cfg.turn, avoidAhead = 0.7 } = {}) {
    _force.set(0, 0, 0);
    this.avoid(_force, avoidAhead);
    _desired.copy(desiredVel);
    // burst and coast: real fish swim in pulses of a few tail beats, then glide
    if (!Number.isFinite(this._cycle)) this._cycle = Math.random() * 10;
    this._cycle += dt * (this.cfg.pulse ?? 0.55) * (0.8 + 0.4 * Math.sin(this._cycle * 0.37));
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(this._cycle * Math.PI * 2), 2);
    this.coast = 1 - pulse;
    _desired.multiplyScalar(0.72 + 0.5 * pulse).add(_force);
    // fish rarely swim steeply
    _desired.y *= 0.65;
    const maxSpd = this.cfg.max;
    if (_desired.length() > maxSpd) _desired.setLength(maxSpd);
    // gliding fish lose speed slowly (water drag), thrusting fish gain it quickly
    const gaining = _desired.lengthSq() > this.vel.lengthSq();
    this.vel.lerp(_desired, 1 - Math.exp(-accel * dt * (gaining ? 1 : 0.55)));
    this.pos.addScaledVector(this.vel, dt);
    if (!Number.isFinite(this.pos.x + this.pos.y + this.pos.z + this.vel.x + this.vel.y + this.vel.z)) { const b = this.ctx.bounds; this.pos.set(0, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2); this.vel.set(0.5, 0, 0); }
    this.hardClamp();
    const prevSpeed = this.speed;
    this.speed = this.vel.length();
    this.thrust = THREE.MathUtils.lerp(this.thrust ?? 0, (this.speed - prevSpeed) / Math.max(dt, 1e-3), 0.12);

    // heading follows velocity when moving, or lookDir when hovering
    let target = _a.copy(this.vel);
    if (this.lookDir && this.speed < 0.6) target = _a.copy(this.lookDir).multiplyScalar(0.6).add(this.vel);
    if (target.lengthSq() > 1e-4) {
      target.normalize();
      const ang = this.heading.angleTo(target);
      const maxTurn = turn * dt;
      const k = ang > 1e-4 ? Math.min(1, maxTurn / ang) : 1;
      this.heading.lerp(target, k).normalize();
    }
    // orientation
    const h = this.heading;
    const yaw = Math.atan2(-h.z, h.x);
    let dyaw = yaw - this._prevYaw;
    if (dyaw > Math.PI) dyaw -= Math.PI * 2; if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this._prevYaw = yaw;
    this.yawRate = THREE.MathUtils.lerp(this.yawRate, dyaw / Math.max(dt, 1e-3), 0.15);
    const pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(h.y, -1, 1)), -0.6, 0.6);
    this.roll = THREE.MathUtils.lerp(this.roll, THREE.MathUtils.clamp(-this.yawRate * 0.12, -0.45, 0.45), 0.1);
    const g = this.model.group;
    g.position.copy(this.pos);
    g.rotation.set(this.roll, yaw, pitch, 'YZX');
    this.model.animate(dt, { speed: this.speed / this.size, turn: this.yawRate, pitch: 0, wiggle: this.cfg.wiggle, inflate: this.inflate, thrust: this.thrust / this.size, coast: this.coast ?? 0 });
  }
}

/* ------------------------------------------------------------------ individual fish */
export class Fish extends Mover {
  constructor({ id, name, speciesId, cfg, model, ctx, saved }) {
    super(model, cfg, ctx);
    this.id = id;
    this.name = name;
    this.speciesId = speciesId;
    this.traits = saved?.traits || randomTraits();
    this.hunger = saved?.hunger ?? 0.45;
    this.energy = saved?.energy ?? 0.8;
    this.familiarity = saved?.familiarity ?? 0;
    this.activity = null;
    this.reaction = null;
    this.memory = { lastTap: 0, lastFed: saved?.lastFed || 0 };
    this.model.group.userData.creature = this;
    this.model.body.userData.creature = this;
    const b = ctx.bounds;
    this.pos.set(rand(b.minX, b.maxX), rand(b.minY + 2, b.maxY - 2), rand(b.minZ, b.maxZ));
    this.vel.set(rand(-1, 1), 0, rand(-1, 1));
  }

  get boldness() { return Math.min(1, this.traits.boldness + this.familiarity * 0.5); }

  serialize() {
    return { id: this.id, name: this.name, species: this.speciesId, traits: this.traits, hunger: +this.hunger.toFixed(3), energy: +this.energy.toFixed(3), familiarity: +this.familiarity.toFixed(3), lastFed: this.memory.lastFed };
  }

  randomPoint(zone = this.cfg.zone) {
    const b = this.ctx.bounds;
    const x = rand(b.minX, b.maxX), z = b.maxZ - Math.pow(Math.random(), 1.4) * (b.maxZ - b.minZ);
    const fl = this.ctx.floorAt(x, z) + 1.0;
    const y = THREE.MathUtils.lerp(Math.max(fl, b.minY), b.maxY, rand(zone[0], zone[1]));
    return new THREE.Vector3(x, y, z);
  }

  chooseActivity() {
    const t = this.traits, ctx = this.ctx, night = ctx.night;
    const opts = [
      { type: 'wander', w: (0.55 + t.energy * 0.6) * (1 - night * 0.7) * rand(0.7, 1.3) },
      { type: 'rest', w: ((1 - this.energy) * 1.3 + (1 - t.energy) * 0.3) * rand(0.6, 1.3) },
      { type: 'sleep', w: night * 2.2 * rand(0.8, 1.2) },
      { type: 'explore', w: t.curiosity * 0.8 * (1 - night * 0.8) * rand(0.6, 1.4) },
      { type: 'glass', w: (t.curiosity * 0.5 + this.boldness * 0.4 + this.familiarity * 0.5) * 0.75 * (1 - night) * rand(0.5, 1.4) },
    ];
    const others = ctx.fish.filter((f) => f !== this);
    if (others.length) opts.push({ type: 'socialize', w: t.sociability * 0.8 * (1 - night * 0.6) * rand(0.6, 1.4) });
    if (this.cfg.home && ctx.spots.home[this.cfg.home]) opts.push({ type: 'home', w: (0.7 + night) * rand(0.7, 1.4) });
    if (this.cfg.surfaceBreather) opts.push({ type: 'surface', w: 0.25 * rand(0.5, 1.5) });
    if (this.hunger > 0.6) opts.push({ type: 'forage', w: this.hunger * t.appetite * 1.2 });
    const choice = weightedPick(opts);
    this.startActivity(choice.type);
  }

  startActivity(type) {
    const ctx = this.ctx, now = ctx.time;
    const a = { type, start: now, until: now + 10, target: null, look: null };
    this.lookDir = null;
    switch (type) {
      case 'wander': a.target = this.randomPoint(); a.until = now + rand(5, 12); a.hops = Math.floor(rand(1, 4)); break;
      case 'rest': {
        const spots = [...ctx.spots.rest, ...ctx.spots.cave];
        const s = spots.length && Math.random() < 0.7 ? pick(spots).clone() : this.randomPoint([0.1, 0.4]);
        a.target = s.add(new THREE.Vector3(rand(-0.6, 0.6), rand(0, 0.5), rand(-0.6, 0.6)));
        a.until = now + rand(6, 14); break;
      }
      case 'sleep': {
        const s = this.cfg.home && ctx.spots.home[this.cfg.home] ? ctx.spots.home[this.cfg.home].clone() : pick([...ctx.spots.rest, ...ctx.spots.cave]).clone();
        a.target = s.add(new THREE.Vector3(rand(-0.4, 0.4), rand(0, 0.4), rand(-0.4, 0.4)));
        a.until = now + rand(20, 40); break;
      }
      case 'explore': a.target = pick(ctx.spots.peck).clone().add(new THREE.Vector3(rand(-0.5, 0.5), rand(0.3, 0.8), rand(-0.3, 0.6))); a.until = now + rand(6, 10); break;
      case 'glass': {
        const b = ctx.bounds;
        a.target = new THREE.Vector3(rand(b.minX * 0.6, b.maxX * 0.6), rand(b.minY + 3, b.maxY - 2.5), b.maxZ - rand(0, 0.6));
        a.look = new THREE.Vector3(0, 0, 1);
        a.until = now + rand(6, 11); break;
      }
      case 'socialize': {
        const others = ctx.fish.filter((f) => f !== this);
        a.friend = pick(others);
        a.offset = new THREE.Vector3(rand(-1.5, 1.5), rand(-0.5, 0.8), rand(-1.5, 1.5));
        a.until = now + rand(7, 14); break;
      }
      case 'home': a.target = ctx.spots.home[this.cfg.home].clone(); a.until = now + rand(8, 18); break;
      case 'surface': { const p = this.randomPoint(); p.y = ctx.bounds.maxY + 0.3; a.target = p; a.until = now + 8; break; }
      case 'forage': { const p = this.randomPoint([0.0, 0.15]); a.target = p; a.until = now + rand(5, 9); break; }
    }
    this.activity = a;
  }

  /* ---------- external stimuli */
  onTap(point, strength = 1) {
    const d = this.pos.distanceTo(point);
    if (d > 7.5) return;
    const near = 1 - d / 7.5;
    const t = this.traits;
    this.memory.lastTap = this.ctx.time;
    const startle = (1 - this.boldness) * near * 1.4 * strength + (d < 2.2 ? 0.3 : 0);
    const interest = t.curiosity * 0.8 + this.boldness * 0.4 + this.familiarity * 0.3;
    if (this.cfg.puffs && d < 4 && Math.random() < 0.6 + near * 0.4 && this.boldness < 0.85) {
      this.reaction = { type: 'puff', until: this.ctx.time + rand(3.5, 5), from: point.clone() };
      return;
    }
    if (startle > interest * 0.9 || (this.ctx.night > 0.6 && this.activity?.type === 'sleep')) {
      this.reaction = { type: 'startle', until: this.ctx.time + rand(0.7, 1.2), from: point.clone() };
    } else {
      this.reaction = { type: 'investigate', until: this.ctx.time + rand(3.5, 6), target: point.clone(), delay: this.ctx.time + rand(0.15, 0.6) * (1 + d * 0.1) };
      this.familiarity = Math.min(1, this.familiarity + 0.004);
    }
  }

  update(dt) {
    const ctx = this.ctx, now = ctx.time;
    // needs drift slowly (a full cycle over a few hours)
    this.hunger = Math.min(1, this.hunger + dt / (3.5 * 3600) * (0.6 + this.traits.appetite * 0.8));
    const resting = this.activity && (this.activity.type === 'rest' || this.activity.type === 'sleep' || this.activity.type === 'home');
    this.energy = THREE.MathUtils.clamp(this.energy + dt * (resting ? 1 / 90 : -1 / 900) * (this.speed > 2 ? 2 : 1), 0, 1);
    this.inflate = 0;

    const cfg = this.cfg;
    let speed = cfg.cruise * (0.7 + this.traits.energy * 0.6) * (1 - ctx.night * 0.45);
    const desired = _desired;
    desired.set(0, 0, 0);
    let accel = 2.2, turn = cfg.turn;

    // ---- reactions override activities
    const r = this.reaction;
    const food = this._nearestFood();
    const finger = ctx.finger;
    let handled = false;

    if (r && now < r.until) {
      if (r.type === 'startle') {
        _a.subVectors(this.pos, r.from); _a.z -= 1.2; _a.normalize();
        desired.copy(_a).multiplyScalar(cfg.max * 1.1);
        accel = 7; turn = cfg.turn * 2.5; handled = true;
        if (now + dt >= r.until && this.boldness < 0.5) this.startActivity('rest');
      } else if (r.type === 'puff') {
        this.inflate = 1; speed = 0.2;
        desired.copy(this.vel).multiplyScalar(0.2);
        this.lookDir = this._look.subVectors(r.from, this.pos).normalize();
        handled = true;
      } else if (r.type === 'investigate' && now > r.delay) {
        const tp = _a.copy(r.target); tp.z = Math.min(tp.z, ctx.bounds.maxZ);
        desired.subVectors(tp, this.pos);
        const d = desired.length();
        desired.setLength(Math.min(cfg.max * 0.8, d * 1.3));
        if (d < 1.2) this.lookDir = this._look.set(0, 0, 1);
        accel = 3.5; handled = true;
      }
    } else if (r) { this.reaction = null; this.lookDir = null; }

    if (!handled && food && (this.hunger > 0.12 || Math.random() < 0.002)) {
      // swim to the food and snap it up
      desired.subVectors(food.pos, this.pos);
      const d = desired.length();
      const urgency = 0.6 + this.hunger * 0.8 + this.traits.appetite * 0.3;
      desired.setLength(Math.min(cfg.max * urgency, d * 2.2 + 0.4));
      accel = 3.5 + this.traits.appetite * 2;
      if (d < this.size * 0.45 + 0.25) {
        food.eat(this);
        this.hunger = Math.max(0, this.hunger - 0.14);
        this.memory.lastFed = Date.now();
        this.familiarity = Math.min(1, this.familiarity + 0.015);
        this.vel.multiplyScalar(0.3);
      }
      handled = true;
    }

    if (!handled && finger.active) {
      const d = this.pos.distanceTo(finger.pos);
      const interest = this.traits.curiosity * 0.6 + this.boldness * 0.5 + this.familiarity * 0.6 + this.hunger * 0.2;
      if (this._fingerMode === undefined || now > this._fingerDecideAt) {
        // decide (and re-decide now and then) whether to play along
        this._fingerMode = interest > rand(0.35, 0.8) ? 'follow' : this.boldness < 0.35 && d < 3.5 ? 'avoid' : 'ignore';
        this._fingerDecideAt = now + rand(2, 4);
      }
      if (this._fingerMode === 'follow') {
        const off = this._fingerOffset || (this._fingerOffset = new THREE.Vector3(rand(-1, 1), rand(-0.6, 0.6), rand(-1.2, -0.3)));
        desired.copy(finger.pos).add(off).sub(this.pos);
        const dd = desired.length();
        desired.setLength(Math.min(cfg.max * 0.9, dd * 1.6));
        if (dd < 1.2) this.lookDir = this._look.set(0, 0, 1);
        accel = 3.2; handled = true;
        this.familiarity = Math.min(1, this.familiarity + dt * 0.0008);
      } else if (this._fingerMode === 'avoid' && d < 4) {
        desired.subVectors(this.pos, finger.pos).setLength(cfg.max * 0.6);
        accel = 4; handled = true;
      }
    } else if (!finger.active) { this._fingerMode = undefined; this._fingerOffset = null; }

    if (!handled) {
      if (this.activity?.type === 'sleep' && ctx.night < 0.3) this.activity.until = now; // morning: wake up
      if (!this.activity || now > this.activity.until) this.chooseActivity();
      const a = this.activity;
      let target = a.target;
      if (a.type === 'socialize') {
        target = _a.copy(a.friend.pos).add(a.offset);
        speed = Math.max(speed, a.friend.speed * 0.95);
      }
      if (target) {
        desired.subVectors(target, this.pos);
        const d = desired.length();
        const arrive = a.type === 'wander' || a.type === 'forage' ? 1.5 : 2.5;
        let s = speed * Math.min(1, d / arrive);
        if (a.type === 'rest' || a.type === 'sleep' || a.type === 'home') s = Math.min(s, d * 0.8);
        desired.setLength(s);
        if (d < 0.9) {
          if (a.type === 'wander') {
            if (a.hops-- > 0) a.target = this.randomPoint(); else a.until = now;
          } else if (a.type === 'glass' || a.look) this.lookDir = this._look.set(0, 0, 1);
          else if (a.type === 'explore') {
            // peck: tiny nudges toward the surface you're investigating
            desired.add(_b.set(Math.sin(now * 3), -0.6, Math.cos(now * 2.3)).multiplyScalar(0.35));
          } else if (a.type === 'home' || a.type === 'sleep' || a.type === 'rest') {
            desired.add(_b.set(Math.sin(now * 0.7 + this.id) * 0.2, Math.sin(now * 0.9) * 0.08, Math.cos(now * 0.6) * 0.2));
            if (a.type === 'home') desired.y -= 0.12; // nestle into the tentacles
          } else if (a.type === 'surface') a.until = Math.min(a.until, now + 0.6);
        }
      }
      // gentle personal space
      for (const f of ctx.fish) {
        if (f === this) continue;
        _a.subVectors(this.pos, f.pos);
        const d = _a.length(), R = (this.size + f.size) * 0.65;
        if (d < R && d > 1e-3) desired.addScaledVector(_a.normalize(), (R - d) * 2.2);
      }
      // a touch of randomness so nothing looks on rails
      desired.x += Math.sin(now * 0.37 + this.id * 3.1) * 0.12;
      desired.y += Math.sin(now * 0.53 + this.id) * 0.06;
    }

    this.steer(dt, desired, { accel, turn });
  }

  _nearestFood() {
    let best = null, bd = 1e9;
    const range = 7 + this.traits.appetite * 6 + this.hunger * 6;
    for (const f of this.ctx.food) {
      if (!f.alive || !f.edible) continue;
      const d = this.pos.distanceTo(f.pos);
      if (d < bd && d < range) { bd = d; best = f; }
    }
    return best;
  }

  mood() {
    if (this.reaction?.type === 'puff') return 'All puffed up!';
    if (this.activity?.type === 'sleep') return 'Sleeping';
    if (this.hunger > 0.7) return 'Hungry';
    if (this.energy < 0.3) return 'A bit tired';
    if (this.familiarity > 0.6) return 'Happy to see you';
    if (this.activity?.type === 'glass') return 'Curious about you';
    if (this.activity?.type === 'explore') return 'Exploring';
    if (this.activity?.type === 'home') return 'Snug at home';
    return 'Content';
  }
}

/* ------------------------------------------------------------------ schooling fish */
export class School {
  constructor({ id, name, speciesId, cfg, models, ctx, saved }) {
    this.id = id; this.name = name; this.speciesId = speciesId; this.cfg = cfg; this.ctx = ctx;
    this.traits = saved?.traits || { ...randomTraits(), sociability: 1 };
    this.hunger = saved?.hunger ?? 0.45;
    this.familiarity = saved?.familiarity ?? 0;
    this.members = models.map((m) => {
      const mv = new Mover(m, cfg, ctx);
      mv.model.group.userData.creature = this;
      mv.model.body.userData.creature = this;
      mv.pos.set(rand(-1.5, 1.5), rand(-1, 3), rand(-9, -6));
      mv.phase = Math.random() * 10;
      return mv;
    });
    this.center = new THREE.Vector3(0, 1, -7);
    this.goal = new THREE.Vector3(0, 1, -7);
    this.goalUntil = 0;
    this.scatterUntil = 0;
    this.scatterFrom = new THREE.Vector3();
  }

  get size() { return this.members[0].size; }
  serialize() { return { id: this.id, name: this.name, species: this.speciesId, traits: this.traits, hunger: +this.hunger.toFixed(3), familiarity: +this.familiarity.toFixed(3), count: this.members.length }; }

  onTap(point) {
    const d = this.center.distanceTo(point);
    if (d < 6) { this.scatterUntil = this.ctx.time + 0.9; this.scatterFrom.copy(point); this.goalUntil = 0; }
  }

  update(dt) {
    const ctx = this.ctx, now = ctx.time, cfg = this.cfg;
    this.hunger = Math.min(1, this.hunger + dt / (3 * 3600));
    const night = ctx.night;
    // group goal
    this.center.set(0, 0, 0);
    for (const m of this.members) this.center.add(m.pos);
    this.center.multiplyScalar(1 / this.members.length);
    if (now > this.goalUntil || this.center.distanceTo(this.goal) < 1.5) {
      const b = ctx.bounds;
      const x = rand(b.minX + 1, b.maxX - 1), z = rand(b.minZ + 1, b.maxZ - 0.5);
      const fl = ctx.floorAt(x, z) + 1.5;
      const zone = night > 0.5 ? [0.15, 0.35] : cfg.zone;
      this.goal.set(x, THREE.MathUtils.lerp(Math.max(fl, b.minY), b.maxY, rand(zone[0], zone[1])), z);
      this.goalUntil = now + rand(4, 9) * (1 + night);
    }
    let goal = this.goal;
    const finger = ctx.finger;
    const followFinger = finger.active && (this.traits.curiosity * 0.5 + this.familiarity + 0.25) > 0.45;
    if (followFinger) goal = (this._fg || (this._fg = new THREE.Vector3())).copy(finger.pos).add(new THREE.Vector3(0, 0, -1.6));

    const cruise = cfg.cruise * (1 - night * 0.6);
    const scatter = now < this.scatterUntil;
    // the school surges and glides together, with a ripple from fish to fish
    this._cyc = (this._cyc ?? Math.random() * 10) + dt * (cfg.pulse ?? 0.9);
    for (const m of this.members) {
      m._cycle = this._cyc - (m.phase % 1) * 0.12;
      const sep = new THREE.Vector3(), ali = new THREE.Vector3(), coh = new THREE.Vector3();
      let n = 0;
      for (const o of this.members) {
        if (o === m) continue;
        _a.subVectors(m.pos, o.pos);
        const d = _a.length();
        if (d < 3.2) {
          n++;
          ali.add(o.vel); coh.add(o.pos);
          if (d < 0.75) sep.addScaledVector(_a.normalize(), (0.75 - d) * 6);
        }
      }
      const des = _desired.set(0, 0, 0);
      if (n) {
        ali.multiplyScalar(1 / n); coh.multiplyScalar(1 / n).sub(m.pos);
        des.addScaledVector(ali, 0.85).addScaledVector(coh, 0.55 * (night > 0.5 ? 0.4 : 1));   // polarized: neighbours face the same way
      }
      des.add(sep);
      _a.subVectors(goal, m.pos);
      des.addScaledVector(_a, Math.min(1, _a.length() / 3) * (followFinger ? 1.4 : 0.8) / Math.max(1, _a.length()) * cruise);
      // other fish
      for (const f of ctx.fish) {
        _a.subVectors(m.pos, f.pos);
        const d = _a.length(), R = f.size * 0.9 + 0.5;
        if (d < R) des.addScaledVector(_a.normalize(), (R - d) * 3);
      }
      // food: individuals peel off for nearby flakes
      let best = null, bd = 4.5 + this.hunger * 4;
      for (const f of ctx.food) { if (!f.alive || !f.edible) continue; const d = m.pos.distanceTo(f.pos); if (d < bd) { bd = d; best = f; } }
      if (best) {
        _a.subVectors(best.pos, m.pos);
        des.addScaledVector(_a.normalize(), cfg.max * 0.9);
        if (bd < 0.32) { best.eat(m); this.hunger = Math.max(0, this.hunger - 0.03); this.familiarity = Math.min(1, this.familiarity + 0.004); }
      }
      if (scatter) {
        _a.subVectors(m.pos, this.scatterFrom); _a.z -= 1;
        des.addScaledVector(_a.normalize(), cfg.max * 1.3);
      }
      const len = des.length();
      const target = scatter ? cfg.max * 1.2 : cruise * (0.8 + 0.4 * Math.sin(now * 0.7 + m.phase));
      if (len > target) des.setLength(target);
      m.steer(dt, des, { accel: scatter ? 8 : 2.6, turn: cfg.turn, avoidAhead: 0.5 });
    }
  }

  mood() {
    if (this.ctx.night > 0.6) return 'Drifting quietly for the night';
    if (this.hunger > 0.7) return 'Hungry';
    if (this.familiarity > 0.5) return 'Following you around';
    return 'Shimmering together';
  }
}
