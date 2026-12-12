import * as THREE from 'three';
import { TubeChain } from '../common/Chain.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * A drifter: an original, jelly-like moon creature. A glowing bell with two
 * big dark eyes, a bright core and six trailing tentacles. It swims in soft
 * pulses, loves light (fingers, spores, the crystal) and its friends: when
 * two meet they circle each other and their glows fall into step.
 */
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
const TRAIT_WORDS = { curiosity: ['Cautious', 'Curious'], sociability: ['Loner', 'Social'], boldness: ['Shy', 'Bold'], appetite: ['Picky', 'Hungry'] };

/**
 * Bell: a lathe of a real jelly profile (dome, then a flared, scalloped
 * margin). The contraction travels from the top of the bell to the rim, so it
 * ripples like a real medusa instead of just scaling. Fresnel makes the thin
 * edges glow; radial canals and rim spots add structure.
 */
function bellGeometry(r, inner = false) {
  const pts = [];
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const v = i / N;
    const a = v * Math.PI * 0.62;
    let x = Math.sin(a) * r, y = Math.cos(a) * r * 0.78;
    if (v > 0.72) { const k = (v - 0.72) / 0.28; x += k * k * r * 0.12; y -= k * r * 0.08; } // flared margin
    if (inner) { x *= 0.9; y = y * 0.86 - r * 0.06; }
    pts.push(new THREE.Vector2(Math.max(0.0001, x), y));
  }
  const g = new THREE.LatheGeometry(pts, 64);
  return g;
}

function bellMaterial(color, accent, inner = false) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uAccent: { value: new THREE.Color(accent) }, uTime: { value: 0 }, uGlow: { value: 1 }, uFlash: { value: 0 }, uPhase: { value: 0 }, uAmp: { value: 0.16 }, uR: { value: 1 } },
    transparent: true, depthWrite: false, side: inner ? THREE.BackSide : THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      uniform float uPhase, uAmp, uTime;
      varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP;
      void main(){
        vUv = uv; vec3 p = position;
        // contraction wave: starts at the apex (uv.y = 0) and reaches the rim a beat later
        float v = uv.y;
        float s = max(0.0, sin(uPhase - v * 1.6));
        float lobe = 0.5 + 0.5 * cos(uv.x * 6.2831 * 16.0);
        float squeeze = uAmp * s * (0.25 + v * v * 1.4);
        p.xz *= 1.0 - squeeze;
        p.y += squeeze * 0.9 * (1.0 - v) * 0.6;
        // scalloped, fluttering rim
        float rim = smoothstep(0.8, 1.0, v);
        p.y -= rim * lobe * 0.05 * length(p.xz);
        p.xz *= 1.0 + rim * sin(uTime * 3.0 + uv.x * 6.2831 * 4.0) * 0.025;
        vP = p;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uAccent; uniform float uTime, uGlow, uFlash; varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vP;
      void main(){
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float rim = pow(f, 2.0);
        float ang = vUv.x * 6.2831;
        float canals = pow(0.5 + 0.5 * cos(ang * 8.0), 24.0) * smoothstep(0.15, 0.4, vUv.y) * (1.0 - smoothstep(0.85, 1.0, vUv.y));
        float ring = smoothstep(0.02, 0.0, abs(vUv.y - 0.86));
        float spots = pow(0.5 + 0.5 * cos(ang * 16.0), 12.0) * smoothstep(0.9, 1.0, vUv.y);
        float travel = 0.5 + 0.5 * sin(vUv.y * 18.0 - uTime * 2.4);
        vec3 col = uColor * (0.18 + rim * 1.5) + uAccent * (canals * 0.9 + ring * 0.7 + spots * 2.2 + travel * 0.08) * uGlow;
        col *= (0.5 + 0.7 * uGlow) * (1.0 + uFlash * 2.0);
        float a = clamp(${inner ? '0.12 + rim * 0.25' : '0.2 + rim * 0.6'} + canals * 0.25 + spots * 0.3, 0.0, 0.95);
        gl_FragColor = vec4(col * a, a);
      }`,
  });
}

/** a wavy ribbon (oral arm), flat along its length, fluttering */
function ribbonMaterial(color) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.0), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
}

const _pool = new THREE.Vector3();
export class Drifter {
  constructor(world, s, def) {
    this.world = world;
    this.id = s.id; this.name = s.name; this.speciesId = 'drifter';
    this.color = new THREE.Color(def.color); this.accent = new THREE.Color(def.accent);
    this.traits = s.traits || { curiosity: Math.random(), sociability: 0.4 + Math.random() * 0.6, boldness: Math.random(), appetite: 0.3 + Math.random() * 0.7 };
    this.hunger = s.hunger ?? 0.4; this.energy = s.energy ?? 0.8; this.trust = s.trust ?? 0.15;
    this.size = 0.55 + (s.id % 3) * 0.08;
    this.pickRadius = this.size * 1.6;
    const b = world.bounds;
    this.pos = new THREE.Vector3((Math.random() - 0.5) * world.W * 0.5, world.floorY + 3 + Math.random() * 6, -3 - Math.random() * 7);
    this.vel = new THREE.Vector3();
    this.heading = new THREE.Vector3(0, 1, 0);
    this.target = this.pos.clone();
    this.activity = 'wander'; this.until = 0; this.t = 0;
    this.pulse = Math.random() * 6; this.glow = 1; this.flash = 0;
    this.lookAt = null;

    const g = (this.group = new THREE.Group());
    const r = this.size;
    this.bellMat = bellMaterial(def.color, def.accent);
    this.innerMat = bellMaterial(def.color, def.accent, true);
    const bell = new THREE.Mesh(bellGeometry(r), this.bellMat);
    bell.renderOrder = 8;
    const innerBell = new THREE.Mesh(bellGeometry(r, true), this.innerMat);
    innerBell.renderOrder = 7;
    bell.add(innerBell);
    this.bell = bell;
    // four glowing horseshoe organs seen through the bell
    const organMat = new THREE.MeshBasicMaterial({ color: this.accent.clone().multiplyScalar(1.3), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
    this.organMat = organMat;
    { /* all four baked into one geometry: one draw call instead of four */
      const parts = [];
      for (let i = 0; i < 4; i++) {
        const o = new THREE.Object3D(), a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        o.position.set(Math.cos(a) * r * 0.24, r * 0.44, Math.sin(a) * r * 0.24);
        o.rotation.set(-Math.PI / 2, 0, a + Math.PI * 0.8); o.updateMatrix();
        parts.push(new THREE.TorusGeometry(r * 0.16, r * 0.035, 6, 20, Math.PI * 1.4).applyMatrix4(o.matrix));
      }
      const organs = new THREE.Mesh(mergeGeometries(parts), organMat); organs.renderOrder = 7;
      bell.add(organs);
    }
    const coreMat = new THREE.MeshBasicMaterial({ color: this.accent.clone().multiplyScalar(2.2) });
    this.core = new THREE.Mesh(new THREE.SphereGeometry(r * 0.15, 16, 12), coreMat);
    this.core.position.set(0, r * 0.45, -r * 0.2);
    this.coreMat = coreMat;
    const frillMat = new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(1.4), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
    const frill = new THREE.Mesh(new THREE.TorusGeometry(r * 0.86, r * 0.06, 8, 40), frillMat);
    frill.rotation.x = Math.PI / 2; frill.position.y = r * 0.16; frill.scale.setScalar(1.08);
    frill.visible = false; // the new bell has its own glowing rim
    this.frill = frill;
    // face: two big glossy eyes on the front of the bell
    this.face = new THREE.Group();
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#05030c', roughness: 0.1, metalness: 0.2, emissive: '#000000' });
    const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.eyes = [];
    for (const sx of [-1, 1]) {
      const e = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r * 0.18, 16, 12), eyeMat); ball.scale.set(1, 1.2, 0.55); ball.renderOrder = 9;
      const gl = new THREE.Mesh(new THREE.SphereGeometry(r * 0.05, 8, 6), glintMat); gl.position.set(-r * 0.05, r * 0.08, r * 0.1); gl.renderOrder = 10;
      e.add(ball, gl);
      e.position.set(sx * r * 0.32, r * 0.42, r * 0.8);
      e.lookAt(e.position.clone().multiplyScalar(3));
      this.face.add(e); this.eyes.push(e);
    }
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(r * 0.08, r * 0.018, 6, 16, Math.PI), new THREE.MeshBasicMaterial({ color: '#05030c' }));
    mouth.position.set(0, r * 0.22, r * 0.88); mouth.renderOrder = 9; mouth.rotation.set(-0.3, 0, Math.PI);
    this.face.add(mouth);
    g.add(bell, this.core, frill, this.face);

    // tentacles
    this.tentMat = new THREE.MeshBasicMaterial({ color: this.color.clone().multiplyScalar(1.1), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
    // a bead of light runs from the bell down every tentacle with each swim stroke
    this.tentU = { uPh: { value: 0 } };
    this.tentMat.onBeforeCompile = (sh) => {
      sh.uniforms.uPh = this.tentU.uPh;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vAlong;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = uv.y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAlong; uniform float uPh;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 0.75 + 1.6 * pow(max(0.0, sin(vAlong * 7.0 - uPh)), 10.0) * (1.0 - vAlong * 0.6);');
    };
    this.tentMat.customProgramCacheKey = () => 'tentBead';
    this.tents = [];
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const len = r * (2.0 + (i % 4) * 0.55);
      const pts = Array.from({ length: 10 }, () => this.pos.clone());
      const tube = new TubeChain(10, { radial: 4, radius: (u) => r * 0.022 * (1 - u * 0.7), material: this.tentMat, smooth: 2 });
      tube.mesh.castShadow = false;
      this.tents.push({ a, len, pts, tube, ph: Math.random() * 6, rim: 0.86 });
    }
    // oral arms: wide frilly ribbons from the centre
    this.armMat = ribbonMaterial(new THREE.Color(def.color).lerp(new THREE.Color(def.accent), 0.35).multiplyScalar(0.55));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const pts = Array.from({ length: 9 }, () => this.pos.clone());
      const tube = new TubeChain(9, { radial: 6, radius: (u) => r * 0.075 * (1 - u * 0.6) * (0.7 + 0.3 * Math.sin(u * 22)), material: this.armMat, smooth: 2 });
      tube.mesh.castShadow = false; tube.mesh.scale.set(1, 1, 1);
      this.tents.push({ a, len: r * 1.25, pts, tube, ph: Math.random() * 6, rim: 0.14, arm: true });
    }
  }

  addTo(parent) { parent.add(this.group); parent.add(this._tentMesh()); }

  /** all of a drifter's tentacles in one mesh: one draw call instead of ten; each frame the
   *  individual tubes are rebuilt as before and their vertices copied in */
  _tentMesh() {
    if (this.tentMesh) return this.tentMesh;
    let nv = 0; const idx = [];
    for (const t of this.tents) {
      const g = t.tube.geo; t.off = nv;
      for (const i of g.index.array) idx.push(i + nv);
      nv += g.attributes.position.count;
    }
    const geo = new THREE.BufferGeometry();
    const uv = new Float32Array(nv * 2);
    for (const t of this.tents) uv.set(t.tube.geo.attributes.uv.array, t.off * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    this.tentMesh = new THREE.Mesh(geo, this.tentMat);
    this.tentMesh.frustumCulled = false; this.tentMesh.castShadow = true;
    return this.tentMesh;
  }

  get eye() { return this.world.engine.view.eye; }
  pickCenter() { return this.group.position; }

  /* ------------------------------------------------------------ choices */
  _choose() {
    const w = this.world, T = this.traits, t = this.t;
    const opts = [['wander', 1.0]];
    if (w.spores.some((s) => !s.eaten)) opts.push(['feed', 1 + this.hunger * 2 + T.appetite]);
    opts.push(['rest', 0.3 + (1 - this.energy) * 1.2 + (1 - w.night) * 0.6]);
    if (t > (this.coolGlass || 0)) opts.push(['glass', 0.25 + T.curiosity * 0.5 + this.trust * 0.5]);
    if (t > (this.coolSocial || 0)) opts.push(['social', 0.3 + T.sociability * 0.8]);
    if (t > (this.coolCrystal || 0)) opts.push(['crystal', 0.3]);
    if (w.pool && t > (this.coolPool || 0)) opts.push(['pool', 0.35 + T.curiosity * 0.3]);
    if (w.bulbs?.length && t > (this.coolLantern || 0)) opts.push(['lantern', 0.3 + T.curiosity * 0.3]);
    if (t > (this.coolTwirl || 0)) opts.push(['twirl', 0.2 + T.boldness * 0.4 + this.energy * 0.3]);
    const pick = opts.map(([k, s]) => [k, s * (0.5 + Math.random())]).sort((a, b) => b[1] - a[1])[0][0];
    this.start(pick);
  }

  start(kind, arg) {
    const w = this.world, t = this.t, b = w.bounds;
    this.activity = kind; this.partner = null; this.spot = null;
    if (kind === 'wander') {
      this.target.set(b.minX + Math.random() * (b.maxX - b.minX), b.minY + 1 + Math.random() * (b.maxY - b.minY - 2), b.minZ + Math.random() * (b.maxZ - b.minZ));
      this.until = t + 5 + Math.random() * 6;
    } else if (kind === 'rest') {
      const free = w.restSpots.filter((s) => !s.taken);
      this.spot = free[Math.floor(Math.random() * free.length)] || null;
      if (this.spot) this.spot.taken = this;
      this.until = t + 14 + Math.random() * 16;
    } else if (kind === 'glass') {
      this.coolGlass = t + 40 + Math.random() * 40;
      this.target.set(THREE.MathUtils.clamp(this.eye.x * 0.3 + (Math.random() - 0.5) * 2, b.minX + 0.5, b.maxX - 0.5), THREE.MathUtils.clamp(this.eye.y * 0.3 + (Math.random() - 0.5) * 3, b.minY + 2, b.maxY - 2), -1.4);
      this.until = t + 8 + this.trust * 6;
    } else if (kind === 'social') {
      this.coolSocial = t + 30 + Math.random() * 30;
      const others = w.creatures.filter((c) => c !== this);
      this.partner = arg || others[Math.floor(Math.random() * others.length)];
      this.until = t + 10;
    } else if (kind === 'crystal') {
      this.coolCrystal = t + 50;
      this.until = t + 8;
    } else if (kind === 'pool') {
      this.coolPool = t + 45 + Math.random() * 30;
      this.until = t + 9 + Math.random() * 6;
      this.poolAng = Math.random() * 6.3;
    } else if (kind === 'twirl') {
      this.coolTwirl = t + 35 + Math.random() * 40;
      this.until = t + 4.5;
      this.twirlFrom = this.pos.clone(); this.twirlT0 = t; this.twirlDir = Math.random() < 0.5 ? -1 : 1;
      this.flash = Math.max(this.flash || 0, 0.4);
    } else if (kind === 'lantern') {
      // visit a lantern flower: hover beside the bulb and nuzzle it until it glows brighter
      this.coolLantern = t + 40 + Math.random() * 40;
      this.until = t + 8 + Math.random() * 5;
      this.bulbI = Math.floor(Math.random() * w.bulbs.length); this.bulbSide = Math.random() * 6.3;
    } else if (kind === 'feed') {
      this.until = t + 15;
    } else if (kind === 'follow') {
      this.until = t + 999;
    } else if (kind === 'startle') {
      this.until = t + 1.5;
    }
  }

  onTap(p, strength) {
    const d = p.distanceTo(this.pos);
    if (d < 4) {
      this.flash = 1;
      if (this.traits.boldness < 0.6 || d < 2) {
        this.vel.add(_v.subVectors(this.pos, p).normalize().multiplyScalar(3 * strength));
        if (this.activity === 'rest' && this.spot) { this.spot.taken = null; }
        this.start('startle');
      }
    }
    this.lookAt = p.clone(); this.lookUntil = this.t + 2;
  }
  onPoked() { this.flash = 1.3; this.trust = Math.min(1, this.trust + 0.03); this.world.audio?.voice({ base: 1200 + this.id * 200, slide: 1.3, dur: 0.2, gain: 0.03, type: 'sine' }); this.lookAt = this.eye; this.lookUntil = this.t + 3; this.vel.y += 1.2; }
  greet() { this.start('glass'); }
  onFocus() { this.start('glass'); this.until = this.t + 30; }
  onUnfocus() { this.until = this.t + 1; }
  energize() { this.flash = 1.6; this.energy = 1; }

  /* ------------------------------------------------------------ frame */
  update(dt, t) {
    this.t = t;
    const w = this.world, b = w.bounds, T = this.traits;
    this.hunger = Math.min(1, this.hunger + dt / 700);
    this.energy = this.activity === 'rest' ? Math.min(1, this.energy + dt / 60) : Math.max(0, this.energy - dt / 500);
    this.flash = Math.max(0, this.flash - dt * 1.5);

    // light is irresistible: a held finger pulls them in
    if (w.finger.active && w.finger.since > 0.25 && this.activity !== 'follow' && (T.boldness + this.trust > 0.4 || w.finger.since > 2.5)) {
      if (this.spot) this.spot.taken = null;
      this.start('follow');
    }
    if (this.activity === 'follow' && !w.finger.active) { this.trust = Math.min(1, this.trust + 0.02); this.start('wander'); }
    if (this.activity !== 'feed' && this.activity !== 'follow' && w.spores.some((s) => !s.eaten) && this.hunger > 0.25 && Math.random() < dt * 0.6) this.start('feed');
    if (t > this.until) this._choose();

    // where do I want to be?
    let speed = 0.9, swim = 1;
    const tgt = _v2;
    switch (this.activity) {
      case 'wander': tgt.copy(this.target); if (this.pos.distanceTo(this.target) < 0.8) this.until = Math.min(this.until, t + 1); break;
      case 'rest': {
        if (this.spot) { tgt.copy(this.spot.pos).add(_v.set(0, this.size * 0.65, 0)); speed = 0.7; if (this.pos.distanceTo(tgt) < 0.25) { swim = 0.15; } }
        else tgt.copy(this.pos);
        break;
      }
      case 'glass': tgt.copy(this.target); this.lookAt = this.eye; this.lookUntil = t + 0.5; speed = 1.1; if (this.pos.distanceTo(tgt) < 0.5) swim = 0.35; if (this.pos.distanceTo(tgt) < 0.6 && Math.random() < dt * 0.6) w.glass?.tap(this.pos.x + (Math.random() - 0.5) * this.size, this.pos.y - this.size * (0.6 + Math.random() * 0.8), t, 0.22); /* tentacle tips brushing the glass */ this.trust = Math.min(1, this.trust + dt * 0.002); break;
      case 'social': {
        const p = this.partner;
        if (!p) { this.until = 0; tgt.copy(this.pos); break; }
        // circle around a shared centre
        const mid = _v.addVectors(this.pos, p.pos).multiplyScalar(0.5);
        const ang = t * 0.9 + (this.id < p.id ? 0 : Math.PI);
        tgt.set(mid.x + Math.cos(ang) * 0.9, mid.y + Math.sin(t * 0.7) * 0.3, mid.z + Math.sin(ang) * 0.9);
        this.lookAt = p.pos; this.lookUntil = t + 0.5;
        if (this.pos.distanceTo(p.pos) < 2) { this.pulse += (p.pulse - this.pulse) * dt * 0.8; this.synced = 1; }
        break;
      }
      case 'crystal': tgt.copy(w.crystalTop).add(_v.set(Math.cos(t * 0.8 + this.id * 2) * 1.2, Math.sin(t * 0.6 + this.id) * 0.4 + 0.4, Math.sin(t * 0.8 + this.id * 2) * 1.2)); break;
      case 'feed': {
        let best = null, bd = Infinity;
        for (const s of w.spores) { if (s.eaten) continue; const d = s.pos.distanceTo(this.pos); if (d < bd) { bd = d; best = s; } }
        if (!best) { this.until = 0; tgt.copy(this.pos); break; }
        tgt.copy(best.pos); speed = 1.7;
        this.lookAt = best.pos; this.lookUntil = t + 0.3;
        if (bd < this.size * 0.9) { w.eatSpore(best, this); this.hunger = Math.max(0, this.hunger - 0.18); this.flash = 0.8; }
        break;
      }
      case 'follow': {
        const F = w.finger.pos;
        const keep = 0.9 + (1 - T.boldness) * (1 - this.trust) * 1.6;
        const ang = t * 0.7 + this.id * 2.1;
        tgt.set(F.x + Math.cos(ang) * keep, F.y + Math.sin(ang * 1.3) * keep * 0.5, F.z - 0.6 + Math.sin(ang) * keep * 0.6);
        this.lookAt = this.eye; this.lookUntil = t + 0.3;
        speed = 1.6;
        this.trust = Math.min(1, this.trust + dt * 0.003);
        break;
      }
      case 'startle': tgt.copy(this.pos).addScaledVector(this.vel, 0.5); speed = 2.2; break;
      case 'pool': {
        // drift low over the moon-pool, circling slowly and gazing down at its reflection
        const P = w.pool; this.poolAng += dt * 0.25;
        tgt.set(P.x + Math.cos(this.poolAng) * P.r * 0.5, w.floorY + 1.1 + this.size * 0.6 + Math.sin(t * 0.9 + this.id) * 0.2, P.z + Math.sin(this.poolAng) * P.r * 0.4);
        this.lookAt = _pool.set(P.x, w.floorY, P.z); this.lookUntil = t + 0.5; speed = 0.6;
        if (this.pos.distanceTo(tgt) < 0.8) {
          swim = 0.3;
          /* trailing tentacle tips brush the water now and then: a ring spreads under it */
          const U = w.poolU;
          if (U && w._poolUV && t > (this._dipT || 0)) { this._dipT = t + 3 + Math.random() * 4; if (U.uTime.value - U.uDrip.value.z > 2.5) { const [u, v] = w._poolUV(this.pos.x, this.pos.z); U.uDrip.value.set(u, v, U.uTime.value); } }
        }
        break;
      }
      case 'lantern': {
        const bp = w.bulbPerchList?.[this.bulbI], bb = w.bulbs?.[this.bulbI];
        if (!bp || !bb) { this.until = 0; break; }
        this.bulbSide += dt * 0.15;
        const r = 0.45 + this.size * 0.6;
        tgt.set(bp.x + Math.cos(this.bulbSide) * r, bp.y - 0.3 + Math.sin(t * 0.8 + this.id) * 0.08, bp.z + Math.sin(this.bulbSide) * r * 0.6 + 0.2);
        this.lookAt = _pool.set(bp.x, bp.y - 0.3, bp.z); this.lookUntil = t + 0.5; speed = 0.7;
        if (this.pos.distanceTo(tgt) < 0.7) { swim = 0.3; bb.boost = Math.min(1, (bb.boost || 0) + dt * 0.6); }
        break;
      }
      case 'twirl': {
        // a happy corkscrew upward, glowing a touch brighter
        const k = t - this.twirlT0, a = k * 2.6 * this.twirlDir;
        tgt.copy(this.twirlFrom).add(_v.set(Math.cos(a) * 0.9 - 0.9, k * 0.4, Math.sin(a) * 0.9));
        speed = 1.7; this.flash = Math.max(this.flash || 0, 0.15);
        break;
      }
    }
    tgt.x = THREE.MathUtils.clamp(tgt.x, b.minX, b.maxX); tgt.y = THREE.MathUtils.clamp(tgt.y, b.minY, b.maxY); tgt.z = THREE.MathUtils.clamp(tgt.z, b.minZ, b.maxZ);

    // swim in pulses: thrust while the bell squeezes
    this.pulse += dt * (1.6 + speed * 0.9) * (0.4 + swim * 0.6);
    const squeeze = Math.max(0, Math.sin(this.pulse));
    const want = _v.subVectors(tgt, this.pos);
    const dist = want.length();
    if (dist > 0.01) want.multiplyScalar(1 / dist);
    this.heading.lerp(want.lengthSq() > 0 ? want : _up, Math.min(1, dt * 1.6)).normalize();
    const thrust = squeeze * speed * 2.6 * Math.min(1, dist / 1.2) * swim;
    this.vel.addScaledVector(this.heading, thrust * dt);
    // keep a polite distance from friends
    for (const o of w.creatures) {
      if (o === this) continue;
      const d = _v.subVectors(this.pos, o.pos); const l = d.length();
      const min = (this.size + o.size) * 1.1;
      if (l < min && l > 1e-3) this.vel.addScaledVector(d, ((min - l) / l) * dt * 4);
    }
    // gentle buoyancy, drag
    this.vel.y += Math.sin(t * 0.5 + this.id) * dt * 0.05;
    this.vel.multiplyScalar(Math.exp(-dt * 1.1));
    this.pos.addScaledVector(this.vel, dt);
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, b.minX, b.maxX); this.pos.y = THREE.MathUtils.clamp(this.pos.y, b.minY, b.maxY); this.pos.z = THREE.MathUtils.clamp(this.pos.z, b.minZ, b.maxZ);
    // solid things: never overlap a friend, an island or the crystal; slide off them instead
    for (const o of w.creatures) {
      if (o === this) continue;
      const d = _v.subVectors(this.pos, o.pos), l = d.length(), min = (this.size + o.size) * 1.02;
      if (l < min && l > 1e-3) { const k = (min - l) * 0.5 / l; this.pos.addScaledVector(d, k); o.pos.addScaledVector(d, -k); const vn = this.vel.dot(d) / l; if (vn < 0) this.vel.addScaledVector(d, -vn / l); }
    }
    for (const isl of w.islands || []) {
      if (this.activity === 'rest' && this.spot?.island === isl) continue;
      const c = isl.group.position, R = isl.r * 0.9 + this.size * 0.55;
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
      // squash vertically: islands are wide and shallow (underside cone ~0.75r deep)
      const cy = c.y - isl.r * 0.25, dy = (this.pos.y - cy) * 1.7, l = Math.hypot(dx, dy, dz);
      if (l < R && l > 1e-3) { const k = (R - l) / l; this.pos.x += dx * k; this.pos.y += dy * k / 1.7; this.pos.z += dz * k; const vn = (this.vel.x * dx + this.vel.y * dy + this.vel.z * dz) / l; if (vn < 0) { this.vel.x -= vn * dx / l; this.vel.y -= vn * dy / l; this.vel.z -= vn * dz / l; } }
      // the hanging cone of rock under the island: at this height, how wide is it? (mirrors the
      // island's shape in GlowmoonWorld: depth d below the rim maps to y = 0.15 - 2.3d - 0.8d²)
      const s = isl.r, ly = (this.pos.y - c.y) / (s * 0.8);
      if (ly >= 0.15 && Math.hypot(dx, dz / 0.85) < s * 0.95) {
        // above the top: float clear of the moss and lumps
        const minY = c.y + 0.3 * s * 0.8 + this.size * 0.55;
        if (this.pos.y < minY) { this.pos.y = minY; if (this.vel.y < 0) this.vel.y = 0; }
      } else if (ly < 0.15 && ly > -5) {
        const d = (-2.3 + Math.sqrt(5.29 + 3.2 * (0.15 - ly))) / 1.6;
        const rad = Math.sqrt(Math.max(0, 1 - (0.15 - d) * (0.15 - d))) * Math.max(0.12, 1 - d * 0.75) * 1.12;
        if (rad > 0.02) {
          const ex = dx, ez = dz / 0.85, h = Math.hypot(ex, ez), Rc = rad * s + this.size * 0.6;
          if (h < Rc && h > 1e-3) {
            const k = (Rc - h) / h; this.pos.x += ex * k; this.pos.z += ez * k * 0.85;
            const vn = (this.vel.x * ex + this.vel.z * ez) / h; if (vn < 0) { this.vel.x -= vn * ex / h; this.vel.z -= vn * ez / h; }
          }
        }
      }
    }
    if (this.activity !== 'rest') for (const bp of w.bulbPerchList || []) {
      // lantern bulbs (the perch point sits just above each bulb)
      const d = _v.set(this.pos.x - bp.x, this.pos.y - (bp.y - 0.3), this.pos.z - bp.z), min = 0.35 + this.size * 0.55, l = d.length();
      if (l < min && l > 1e-3) this.pos.addScaledVector(d, (min - l) / l);
    }
    for (const st of w.stalactites || []) {
      // hanging stalactites: keep the bell clear of the cone (treated as a vertical post down to its tip)
      if (this.pos.y + this.size * 0.5 < st.bottom) continue;
      const dx = this.pos.x - st.x, dz = this.pos.z - st.z, l = Math.hypot(dx, dz), min = st.r + 0.3 + this.size * 0.55;
      if (l < min && l > 1e-3) { this.pos.x += dx / l * (min - l); this.pos.z += dz / l * (min - l); }
    }
    if (w.crystal) {
      const d = _v.subVectors(this.pos, w.crystal.position), min = 1.0 + this.size * 0.5, l = d.length();
      if (l < min && l > 1e-3) this.pos.addScaledVector(d, (min - l) / l);
    }

    // pose: bell points along motion, but leans upright when slow; turns its face to what it looks at
    const sp = this.vel.length();
    const dir = _v.copy(this.vel).normalize();
    const upright = THREE.MathUtils.clamp(1 - sp * 0.8, 0.2, 1);
    const axis = _v.lerpVectors(sp > 0.02 ? dir : _up, _up, upright).normalize();
    _q.setFromUnitVectors(_up, axis);
    this.group.quaternion.slerp(_q, Math.min(1, dt * 3));
    // face yaw toward look target
    const look = this.lookUntil > t && this.lookAt ? this.lookAt : null;
    const lp = look ? _v.subVectors(look, this.pos) : _v.copy(this.vel).setY(0).lengthSq() > 0.001 ? _v.copy(this.vel) : null;
    if (lp) { const yaw = Math.atan2(lp.x, lp.z); let d = yaw - this.face.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); this.face.rotation.y += d * Math.min(1, dt * 3); this.bell.rotation.y = this.face.rotation.y; }

    // bell squeeze animation + glow
    const amp = 0.2 * (0.35 + swim * 0.65);
    this.tentU.uPh.value = this.pulse; for (const m of [this.bellMat, this.innerMat]) { m.uniforms.uPhase.value = this.pulse; m.uniforms.uAmp.value = amp; m.uniforms.uTime.value = t; m.uniforms.uGlow.value = this.glow * (0.75 + 0.25 * Math.sin(this.pulse)); m.uniforms.uFlash.value = this.flash; }
    this.organMat.color.copy(this.accent).multiplyScalar((0.7 + this.glow * 0.9) * (1 + this.flash));
    this.group.position.copy(this.pos);
    const restDim = this.activity === 'rest' && swim < 0.5 ? 0.42 + 0.2 * Math.sin(t * 0.55 + this.size * 9) : 1; /* resting: the glow rises and falls like slow sleepy breathing */
    this.glow += ((w.lighting.glow * restDim + (this.synced ? 0.2 : 0)) - this.glow) * Math.min(1, dt * 1.5);
    this.synced = 0;
    const beat = 0.75 + 0.25 * Math.sin(this.pulse);
    this.bellMat.uniforms.uTime.value = t;
    this.bellMat.uniforms.uGlow.value = this.glow * beat;
    this.bellMat.uniforms.uFlash.value = this.flash;
    this.coreMat.color.copy(this.accent).multiplyScalar((1.2 + this.glow * 1.8 * beat) * (1 + this.flash * 2));
    // blink
    if (Math.random() < dt * 0.25) this._blink = 0.15;
    this._blink = Math.max(0, (this._blink || 0) - dt);
    for (const e of this.eyes) e.scale.y = this._blink > 0 ? 0.1 : 1;

    // a faint wake of glowing motes shed from the trailing tentacles as it swims
    const spd = this.vel.length();
    if (spd > 0.25 && Math.random() < dt * 4 * Math.min(1, spd) * (0.4 + this.glow * 0.6)) {
      this._hex ??= '#' + this.color.clone().lerp(new THREE.Color('#ffffff'), 0.3).getHexString();
      const r = this.size;
      w.sparks.spawn(_v.set(this.pos.x + (Math.random() - 0.5) * r, this.pos.y - r * (0.8 + Math.random()), this.pos.z + (Math.random() - 0.5) * r),
        _v2.set(-this.vel.x * 0.1, 0.05, -this.vel.z * 0.1), { life: 1.8 + Math.random(), size: 0.05 + Math.random() * 0.03, grow: -0.02, color: this._hex, alpha: 0.8, drag: 0.8 });
    }
    this._tentacles(dt, t);
  }

  _tentacles(dt, t) {
    const r = this.size;
    const q = this.group.quaternion;
    for (const T of this.tents) {
      const P = T.pts;
      P[0].set(Math.cos(T.a) * r * T.rim, T.arm ? r * 0.2 : r * 0.02, Math.sin(T.a) * r * T.rim).applyQuaternion(q).add(this.pos);
      const seg = T.len / (P.length - 1);
      const down = _v.set(0, -1, 0).applyQuaternion(q);
      for (let i = 1; i < P.length; i++) {
        // each point trails behind, with a lazy wave
        // a smooth travelling wave (offsets add up down the chain, so keep each one small)
        const w = Math.sin(t * (T.arm ? 1.1 : 1.6) - i * 0.45 + T.ph) * r * (T.arm ? 0.05 : 0.07) * (0.4 + i / P.length);
        _v2.copy(P[i - 1]).addScaledVector(down, seg).add(_v2.set(0, 0, 0));
        const target = P[i - 1].clone().addScaledVector(down, seg);
        target.x += Math.cos(T.a + 1.57) * w; target.z += Math.sin(T.a + 1.57) * w;
        // water drag: tentacles stream out behind when the bell swims
        target.addScaledVector(this.vel, -seg * 0.55 * (i / P.length));
        P[i].lerp(target, Math.min(1, dt * (6 - i * 0.5)));
        // tentacles drape around friends rather than through their bells
        for (const o of this.world.creatures) {
          if (o === this) continue;
          const dd = _v2.subVectors(P[i], o.pos), ll = dd.length(), mn = o.size * 0.95;
          if (ll < mn && ll > 1e-4) P[i].addScaledVector(dd, (mn - ll) / ll);
        }
        // and over the islands (when resting on top they drape over the edge)
        for (const isl of this.world.islands || []) {
          const c = isl.group.position, R = isl.r * 0.88, cy = c.y - isl.r * 0.25;
          const dx = P[i].x - c.x, dy = (P[i].y - cy) * 1.7, dz = P[i].z - c.z, ll = Math.hypot(dx, dy, dz);
          if (ll < R && ll > 1e-4) { const k = (R - ll) / ll; P[i].x += dx * k; P[i].y += dy * k / 1.7; P[i].z += dz * k; }
        }
        const d = _v2.subVectors(P[i], P[i - 1]); const l = d.length() || 1e-4;
        P[i].copy(P[i - 1]).addScaledVector(d, seg / l);
      }
      T.tube.update(P);
    }
    const M = this.tentMesh;
    if (M) {
      const pos = M.geometry.attributes.position, nor = M.geometry.attributes.normal;
      for (const T of this.tents) { pos.array.set(T.tube.geo.attributes.position.array, T.off * 3); nor.array.set(T.tube.geo.attributes.normal.array, T.off * 3); }
      pos.needsUpdate = true; nor.needsUpdate = true;
    }
  }

  info() {
    const words = [];
    for (const [k, [lo, hi]] of Object.entries(TRAIT_WORDS)) { const v = this.traits[k]; if (v >= 0.62) words.push(hi); else if (v <= 0.38) words.push(lo); }
    if (!words.length) words.push('Easygoing');
    const moods = { rest: 'Resting on a glow-plant, dimmed right down.', glass: 'Floating right up to the glass to look at you.', social: 'Circling a friend. Their glows are falling into step.', crystal: 'Bathing in the crystal’s hum.', feed: 'Chasing glow-spores.', follow: 'Drawn to your finger’s light.', startle: 'Startled! It’ll calm down.' };
    return {
      id: this.id, name: this.name, species: 'Moon drifter', traits: words.slice(0, 4),
      meters: [{ label: 'Full', value: 1 - this.hunger }, { label: 'Energy', value: this.energy }, { label: 'Trust', value: Math.max(0.03, this.trust) }],
      mood: moods[this.activity] || ({ pool: 'Admiring its reflection in the moon-pool.', twirl: 'Twirling for joy.', lantern: 'Nuzzling a lantern flower.' })[this.activity] || 'Drifting around the terrarium.',
    };
  }
  serialize() { return { id: this.id, name: this.name, traits: this.traits, hunger: this.hunger, energy: this.energy, trust: this.trust }; }
  dispose() { this.group.parent?.remove(this.group); this.tentMesh?.parent?.remove(this.tentMesh); this.tentMesh?.geometry.dispose(); for (const t of this.tents) { t.tube.mesh.parent?.remove(t.tube.mesh); t.tube.geo.dispose(); } if (this.spot) this.spot.taken = null; }
}
