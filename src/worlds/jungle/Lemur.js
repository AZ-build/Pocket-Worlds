import * as THREE from 'three';
import { pushOut } from '../common/Collide.js';
import { Rig, pose, ellipsoid, limbMesh } from '../common/Rig.js';
import { furNormal, gradientTex } from '../common/tex.js';
import { haptic } from '../../core/haptics.js';
import { skinCreature, addFur } from '../common/SkinnedBody.js';

export const LEMUR_BODY = './assets/creatures/lemur.bin';

/**
 * The lemur: an original ring-tailed lemur character. Grey-brown fur, a cream
 * belly, a white face with dark eye patches and big amber eyes, and a long
 * black-and-white ringed tail that it holds up like a question mark.
 *
 * Behaviour is a small utility AI that picks an activity, turns it into a
 * plan of steps (walk, climb the ladder, leap, swing, sit, eat…) and runs it.
 * Fingers, taps and fruit can interrupt the plan whenever that looks natural.
 */

const P = Math.PI;
export const LEMUR_POSES = {
  stand: pose({ hipH: 0.6, pitch: -0.04, fS: 0.12, fE: -0.15, bS: -0.28, bK: 0.55, tailLift: 1.25, tailCurl: 1.5, tailDroop: 0.1, headPitch: 0.05 }),
  sit: pose({ hipH: 0.2, pitch: 1.05, fS: 0.9, fE: -0.2, bS: -1.45, bK: 2.25, bZ: 0.15, tailLift: -0.4, tailCurl: 0.2, tailSide: 1.2, tailDroop: 0.6, headPitch: -0.95, neckPitch: -0.1 }),
  upright: pose({ hipH: 0.55, pitch: 1.45, fS: 0.65, fE: -0.9, fZ: 0.15, bS: -0.25, bK: 0.4, tailLift: -0.6, tailCurl: -0.6, tailDroop: 0.9, headPitch: -1.3, ears: 0.1 }),
  glass: pose({ hipH: 0.56, pitch: 1.4, fSL: -0.5, fSR: -0.65, fEL: -0.25, fER: -0.1, fZ: 0.32, bS: -0.2, bK: 0.35, tailLift: -0.6, tailCurl: -0.5, tailDroop: 0.9, headPitch: -1.25 }),
  climb: pose({ hipH: 0.45, pitch: 1.5, fS: -0.9, fE: -0.4, fZ: 0.25, bS: -1.0, bK: 1.4, bZ: 0.3, tailLift: -0.9, tailCurl: 0.2, tailDroop: 1.2, headPitch: -1.3 }),
  hang: pose({ hipH: 0.4, pitch: 1.55, fS: -1.62, fE: 0, fZ: 0.12, bS: -0.7, bK: 1.3, bZ: 0.25, tailLift: -1.3, tailCurl: 0.6, tailDroop: 1.3, headPitch: -1.35 }),
  leap: pose({ hipH: 0.55, pitch: 0.25, fS: -1.15, fE: 0.1, bS: 0.9, bK: 0.1, tailLift: 0.4, tailCurl: 0.3, tailDroop: 0.1 }),
  crouch: pose({ hipH: 0.38, pitch: -0.12, fS: -0.2, fE: 0.4, bS: -0.9, bK: 1.6, tailLift: 0.9, tailCurl: 0.8, ears: -0.2 }),
  pounce: pose({ hipH: 0.42, pitch: 0.35, fS: -1.2, fE: 0.2, bS: -0.6, bK: 1.1, tailLift: 0.8, tailCurl: 0.5 }),
  eat: pose({ hipH: 0.2, pitch: 1.1, fSL: 0.3, fSR: 0.35, fEL: -2.0, fER: -1.9, fZL: -0.12, fZR: -0.12, bS: -1.45, bK: 2.25, bZ: 0.15, tailLift: -0.4, tailSide: 1.2, tailDroop: 0.6, headPitch: -0.75 }),
  sunbathe: pose({ hipH: 0.2, pitch: 1.25, fS: 1.1, fE: -0.25, fZ: 1.05, bS: -1.35, bK: 1.1, bZ: 0.45, tailLift: -0.5, tailSide: -1.2, tailDroop: 0.7, headPitch: -0.75, eyesOpen: 0.25 }),
  groom: pose({ hipH: 0.2, pitch: 1.05, fSL: 0.2, fEL: -2.2, fSR: 0.9, fER: -0.2, fZL: -0.2, bS: -1.45, bK: 2.25, tailLift: -0.4, tailSide: 1.0, tailDroop: 0.6, headPitch: -1.2, headYaw: -0.6, headRoll: 0.3 }),
  drink: pose({ hipH: 0.48, pitch: -0.35, fS: 0.0, fE: 0.5, bS: -0.5, bK: 1.0, tailLift: 0.9, tailCurl: 1.4, headPitch: -0.55, neckPitch: -0.3 }),
  sleep: pose({ hipH: 0.22, pitch: -0.08, fS: -1.1, fE: 2.3, bS: -1.25, bK: 2.55, tailLift: -0.2, tailSide: 2.6, tailCurl: 0.2, tailDroop: 0.3, headPitch: -0.45, headYaw: 0.9, neckPitch: -0.35, eyesOpen: 0, squash: 0.92 }),
  // the pose the smooth body is modelled in: tail straight so its rings never touch
  bind: pose({ hipH: 0.6, pitch: -0.04, fS: 0.12, fE: -0.15, bS: -0.28, bK: 0.55, tailLift: 0.25, tailCurl: 0, tailDroop: 0, headPitch: 0.05 }),
  // idle moments: a long front stretch with the rump up, and a big yawn sitting back on the haunches
  stretch: pose({ hipH: 0.56, pitch: -0.38, fS: -1.1, fE: 0.1, bS: -0.12, bK: 0.32, tailLift: 1.45, tailCurl: 1.1, tailDroop: 0.05, neckPitch: -0.1, headPitch: 0.2, ears: -0.15 }),
  yawn: pose({ hipH: 0.2, pitch: 1.1, fS: 0.9, fE: -0.2, bS: -1.45, bK: 2.25, bZ: 0.15, tailLift: -0.4, tailCurl: 0.2, tailSide: 1.2, tailDroop: 0.6, headPitch: -0.35, neckPitch: -0.2, jaw: 1.0, eyesOpen: 0.1, ears: -0.25, squash: 1.04 }),
  land: pose({ hipH: 0.32, pitch: 0.1, fS: -0.3, fE: 0.6, bS: -1.0, bK: 1.8, tailLift: 1.0, tailCurl: 1.0, squash: 0.9 }),
};

function buildLemur(rig) {
  const fur = (color, map = null) => new THREE.MeshPhysicalMaterial({ color, map, roughness: 0.82, sheen: 1, sheenColor: new THREE.Color('#8f8a84'), sheenRoughness: 0.7, normalMap: furNormal(), normalScale: new THREE.Vector2(0.6, 0.6) });
  const bodyMap = gradientTex([[0, '#5d5148'], [0.35, '#7a6d61'], [0.58, '#d8d0c2'], [1, '#f0ebe2']]);
  const grey = fur('#ffffff', bodyMap);
  const limbGrey = fur('#857d74');
  const pale = fur('#e4ddd1');
  const dark = fur('#2a2725');
  const black = new THREE.MeshPhysicalMaterial({ color: '#141312', roughness: 0.4, clearcoat: 0.5 });
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: '#ff9b1f', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#5a2a00', emissiveIntensity: 0.25 }); rig.eyeMat = eyeMat;
  const pupilMat = new THREE.MeshBasicMaterial({ color: '#050505' });
  const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  rig.materials = [grey, limbGrey, pale, dark, black, eyeMat, pupilMat, glintMat];

  // torso: rump + chest, a lighter belly from the gradient
  const torso = ellipsoid(0.27, 0.25, 0.5, grey, 28); torso.position.set(0, 0.03, 0.36); rig.body.add(torso);
  const rump = ellipsoid(0.25, 0.24, 0.25, grey, 20); rump.position.set(0, 0.02, 0.02); rig.body.add(rump);
  const chestFur = ellipsoid(0.2, 0.22, 0.18, pale, 18); chestFur.position.set(0, -0.06, 0.66); rig.body.add(chestFur);
  // neck
  const neck = ellipsoid(0.15, 0.15, 0.18, grey, 16); neck.position.set(0, 0.06, 0.05); rig.chest.add(neck);

  // head
  const H = rig.head;
  const skull = ellipsoid(0.2, 0.18, 0.19, limbGrey, 24); skull.position.set(0, 0.04, 0.0); H.add(skull);
  // ring-tail face: a white mask over the brow and cheeks, a white muzzle with a dark tip
  const face = ellipsoid(0.18, 0.155, 0.14, pale, 22); face.position.set(0, 0.0, 0.105); H.add(face);
  const crown = ellipsoid(0.13, 0.08, 0.13, dark, 16); crown.position.set(0, 0.14, 0.02); H.add(crown);
  const snout = ellipsoid(0.075, 0.07, 0.16, pale, 16); snout.position.set(0, -0.045, 0.22); H.add(snout);
  const snoutTip = ellipsoid(0.05, 0.045, 0.06, dark, 12); snoutTip.position.set(0, -0.035, 0.335); H.add(snoutTip);
  const nose = ellipsoid(0.04, 0.03, 0.03, black, 10); nose.position.set(0, -0.025, 0.375); H.add(nose);
  // jaw (opens a little when eating / calling)
  rig.jaw = new THREE.Group(); rig.jaw.position.set(0, -0.08, 0.14); H.add(rig.jaw);
  const chin = ellipsoid(0.06, 0.03, 0.11, pale, 12); chin.position.set(0, -0.0, 0.08); rig.jaw.add(chin);
  for (const s of [-1, 1]) {
    const patch = ellipsoid(0.072, 0.088, 0.06, dark, 16);
    patch.position.set(s * 0.078, 0.025, 0.19); patch.rotation.set(0.1, s * 0.35, s * 0.55); H.add(patch);
    const eye = new THREE.Group(); eye.position.set(s * 0.08, 0.03, 0.238); H.add(eye);
    const ball = ellipsoid(0.05, 0.05, 0.04, eyeMat, 18); eye.add(ball);
    const pupil = ellipsoid(0.022, 0.024, 0.012, pupilMat, 10); pupil.position.set(0, 0, 0.034); eye.add(pupil);
    const glint = ellipsoid(0.009, 0.009, 0.004, glintMat, 6); glint.position.set(-0.014, 0.016, 0.04); eye.add(glint);
    eye.rotation.y = s * 0.2;
    rig.eyes.push({ group: eye, baseYaw: s * 0.2 });
    rig.lids.push(eye);
    // ears: dark-rimmed triangles with pale fringe
    const ear = new THREE.Group(); ear.position.set(s * 0.13, 0.15, -0.03); H.add(ear);
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.15, 10), limbGrey); outer.position.y = 0.06; outer.scale.z = 0.45; ear.add(outer);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.11, 8), pale); inner.position.set(0, 0.05, 0.02); inner.scale.z = 0.3; ear.add(inner);
    ear.rotation.set(-0.15, 0, s * -0.5);
    rig.ears.push({ group: ear, base: s * -0.5, side: s });
  }

  // limbs
  const L = rig.limbs;
  for (const k of ['fl', 'fr']) {
    const l = L[k];
    l.root.add(limbMesh(l.l1 + 0.04, 0.085, 0.06, limbGrey));
    l.joint.add(limbMesh(l.l2 + 0.02, 0.06, 0.045, limbGrey));
    const hand = ellipsoid(0.05, 0.03, 0.065, dark, 10); hand.position.set(0, -0.01, 0.025); l.end.add(hand);
  }
  for (const k of ['bl', 'br']) {
    const l = L[k];
    const thigh = limbMesh(l.l1 + 0.06, 0.13, 0.075, grey); l.root.add(thigh);
    l.joint.add(limbMesh(l.l2 + 0.02, 0.07, 0.05, limbGrey));
    const foot = ellipsoid(0.05, 0.035, 0.12, dark, 10); foot.position.set(0, 0.0, 0.07); l.end.add(foot);
  }
}

const BAND = new THREE.Color('#1b1a19'), WHITE = new THREE.Color('#d9d4cb');
export const LEMUR_SPEC = {
  scale: 1.45, bodyLen: 0.74, chestY: 0.04, shoulderX: 0.15, shoulderY: -0.1, hipX: 0.15, hipZ: 0.02,
  neck: new THREE.Vector3(0, 0.1, 0.16),
  tailBase: new THREE.Vector3(0, 0.1, -0.18),
  front: [0.31, 0.29], back: [0.35, 0.33],
  poses: LEMUR_POSES, poseRate: 6.5, lookLimit: 1.4,
  build: buildLemur,
  tail: {
    count: 18, length: 2.0, stiffness: 9,
    radius: (u) => 0.075 * (1 - u * 0.35) * (u < 0.04 ? 0.8 + u * 5 : 1),
    color: (u) => (u > 0.9 ? BAND : Math.floor(u * 15) % 2 ? BAND : WHITE),
    material: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color('#888888'), sheenRoughness: 0.7, normalMap: furNormal(), normalScale: new THREE.Vector2(0.6, 0.6) }),
  },
};

const TRAIT_WORDS = { curiosity: ['Cautious', 'Curious'], playfulness: ['Calm', 'Playful'], boldness: ['Shy', 'Bold'], appetite: ['Picky', 'Hungry'] };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

export class Lemur {
  constructor(world, nav, s) {
    this.world = world;
    this.nav = nav;
    this.id = s.id; this.name = s.name;
    this.speciesId = 'lemur';
    this.traits = s.traits || { curiosity: 0.5 + Math.random() * 0.5, playfulness: 0.45 + Math.random() * 0.55, boldness: 0.3 + Math.random() * 0.6, appetite: 0.3 + Math.random() * 0.6 };
    this.hunger = s.hunger ?? 0.4; this.energy = s.energy ?? 0.8; this.trust = s.trust ?? 0.15;
    this.rig = new Rig(LEMUR_SPEC); this.rig.tailObstacles = nav.obstacles;
    const detail = world.engine?.quality?.detail ?? 1;
    skinCreature(this.rig, LEMUR_BODY).then((b) => { this._fur = addFur(b, { layers: [0, 7, 11][detail], length: 0.032, density: 165, lengths: { '^(head|jaw)$': 0.45, '2$': 0.4, '^tail': 1.5, '^(neck|chest)$': 1.2 } }); });
    this.size = 1.4;
    this.pickRadius = 1.2;
    this.pos = new THREE.Vector3(nav.sun.x - 0.8, nav.floorAt(nav.sun.x - 0.8, nav.sun.z - 1), nav.sun.z - 1);
    this.yaw = 0.3;
    this.surface = 'floor';
    this.plan = [];
    this.activity = 'arrive';
    this.cool = {};
    this.lookAt = null; this.lookUntil = 0; this.lookWeight = 1;
    this.t = 0;
    this.taps = [];
    this.speed = 0;
    this.held = null;
    this.rig.setPose(LEMUR_POSES.sit);
    this.rig.cur = { ...LEMUR_POSES.sit };
    this._place();
    this.plan = [{ type: 'pose', pose: 'sit', dur: 2.5, look: 'eye' }];
  }

  relayout(nav) { this.nav = nav; this.rig.tailObstacles = nav.obstacles; this.plan = []; this._dropHeld(); if (this.surface !== 'floor') { this.surface = 'floor'; } this._clampFloor(); this._place(); }

  /* ------------------------------------------------------------ helpers */
  get eye() { return this.world.engine.view.eye; }
  get night() { return this.world.night; }
  _groundY(p = this.pos) { return this.surface === 'deck' ? this.nav.deck.y : this.nav.floorAt(p.x, p.z); }
  _clampFloor() {
    const b = this.nav.bounds;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, b.minX, b.maxX);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, b.minZ, b.maxZ);
    this.pos.y = this.nav.floorAt(this.pos.x, this.pos.z);
  }
  _place() { this.rig.group.position.copy(this.pos); this.rig.group.rotation.y = this.yaw; }
  pickCenter() { return this.rig.pickCenter(_v2); }
  _voice(kind) {
    const a = this.world.audio;
    if (kind === 'chirp') a?.voice({ base: 900, slide: 1.6, dur: 0.12, count: 2, gain: 0.04 });
    else if (kind === 'call') a?.voice({ base: 520, slide: 1.9, dur: 0.35, count: 1, gain: 0.05, type: 'sawtooth' });
    else if (kind === 'purr') a?.voice({ base: 180, slide: 1.1, dur: 0.5, count: 2, gain: 0.04 });
  }

  randomFloorPoint(front = false) {
    const b = this.nav.bounds;
    for (let i = 0; i < 20; i++) {
      const x = b.minX + Math.random() * (b.maxX - b.minX);
      const z = front ? -1.2 - Math.random() * 4 : b.minZ + Math.random() * (b.maxZ - b.minZ);
      if (this.nav.obstacles.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + 0.3)) return new THREE.Vector3(x, this.nav.floorAt(x, z), z);
    }
    return new THREE.Vector3(0, this.nav.floorAt(0, -4), -4);
  }

  /** steps to get from wherever we are to a point on a surface */
  route(surface, to) {
    const n = this.nav, steps = [];
    const ladderFoot = n.ladder.bottom.clone().add(new THREE.Vector3(0.05, 0, 0.55));
    ladderFoot.y = n.floorAt(ladderFoot.x, ladderFoot.z);
    if (this.surface === 'floor' && surface === 'deck') {
      steps.push({ type: 'walk', to: ladderFoot }, { type: 'ladder', dir: 'up' }, { type: 'walk', to, surface: 'deck' });
    } else if (this.surface === 'deck' && surface === 'floor') {
      if (Math.random() < 0.55) {
        // leap down from the front edge
        const edge = new THREE.Vector3(n.deck.c.x - 0.35, n.deck.y, n.deck.c.z + n.deck.r - 0.1);
        const land = new THREE.Vector3(edge.x + 0.3, 0, edge.z + 1.6); land.y = n.floorAt(land.x, land.z);
        steps.push({ type: 'walk', to: edge, surface: 'deck' }, { type: 'leap', to: land, h: 0.8, surface: 'floor' });
      } else {
        steps.push({ type: 'walk', to: n.ladder.top.clone().add(new THREE.Vector3(0, 0, -0.4)), surface: 'deck' }, { type: 'ladder', dir: 'down' });
      }
      steps.push({ type: 'walk', to });
    } else steps.push({ type: 'walk', to, surface });
    return steps;
  }

  /* ------------------------------------------------------------ choosing what to do */
  _choose() {
    const n = this.nav, T = this.traits, t = this.t, w = this.world;
    const cd = (k) => (this.cool[k] || 0) < t;
    const opts = [];
    const fruit = w.fruits.find((f) => f.landed && !f.held);
    if (fruit) opts.push(['eat', 0.6 + this.hunger * 1.5 + T.appetite * 0.4]);
    if (this.night > 0.55) opts.push(['sleep', 2.5]);
    else if (this.energy < 0.18) opts.push(['sleep', 1.2]);
    if (cd('glass')) opts.push(['glass', 0.25 + T.curiosity * 0.4 + this.trust * 0.5]);
    if (cd('swing') && this.energy > 0.35 && this.night < 0.5) opts.push(['swing', 0.25 + T.playfulness * 0.6]);
    if (cd('ball') && this.night < 0.6) opts.push(['ball', 0.2 + T.playfulness * 0.55]);
    const raining = (w.rainU?.uniforms ?? w.rainU)?.uI?.value > 0.4;
    if (raining && cd('shelter')) opts.push(['shelter', 4]);
    if (cd('sun') && this.night < 0.15 && !raining) opts.push(['sunbathe', 0.35]);
    if (cd('lookout')) opts.push(['lookout', 0.45]);
    if (cd('drink')) opts.push(['drink', 0.25]);
    opts.push(['explore', 0.6], ['groom', 0.3]);
    let sum = 0;
    const scored = opts.map(([k, s]) => { const v = s * (0.5 + Math.random()); sum += v; return [k, v]; });
    scored.sort((a, b) => b[1] - a[1]);
    this.start(scored[0][0]);
  }

  start(kind, arg) {
    const n = this.nav, t = this.t;
    this.activity = kind;
    this._dropHeld();
    const P = [];
    if (kind === 'explore') {
      const onDeck = Math.random() < 0.3;
      const to = onDeck ? n.deckSpots[Math.floor(Math.random() * n.deckSpots.length)].clone() : this.randomFloorPoint();
      P.push(...this.route(onDeck ? 'deck' : 'floor', to));
      // now and then a stretch on arrival or a yawn before settling, so idle time isn't just sitting
      const r = Math.random();
      if (r < 0.16) P.push({ type: 'pose', pose: 'stretch', dur: 2.2, look: 'none' }, { type: 'pose', pose: 'stand', dur: 0.5 });
      // lemurs often rear up on their hind legs to scan around like a sentry
      if (r >= 0.16 && r < 0.3) P.push({ type: 'pose', pose: 'upright', dur: 2.5 + Math.random() * 2, look: 'around' });
      P.push({ type: 'pose', pose: Math.random() < 0.6 ? 'sit' : 'stand', dur: 2 + Math.random() * 4, look: Math.random() < 0.5 ? 'eye' : 'around' });
      if (r > 0.84 || (r > 0.7 && this.energy < 0.4)) P.push({ type: 'pose', pose: 'yawn', dur: 1.7, look: 'none' }, { type: 'pose', pose: 'sit', dur: 1.5 });
    } else if (kind === 'lookout') {
      this.cool.lookout = t + 40;
      const s = n.deckSpots[Math.floor(Math.random() * 2)].clone();
      P.push(...this.route('deck', s), { type: 'face', yaw: 0.2 * (Math.random() - 0.5) }, { type: 'pose', pose: 'sit', dur: 6 + Math.random() * 6, look: 'eye' });
    } else if (kind === 'glass') {
      this.cool.glass = t + 60 + Math.random() * 60;
      const x = THREE.MathUtils.clamp(this.eye.x * 0.3 + (Math.random() - 0.5) * 2, n.bounds.minX + 0.4, n.bounds.maxX - 0.4);
      const to = new THREE.Vector3(x, 0, -1.05); to.y = n.floorAt(to.x, to.z);
      P.push(...this.route('floor', to), { type: 'face', yaw: 0 }, { type: 'pose', pose: 'glass', dur: 6 + Math.random() * 5 + this.trust * 6, look: 'eye', glass: true });
    } else if (kind === 'swing') {
      this.cool.swing = t + 90 + Math.random() * 70;
      P.push(...this.route('deck', n.leapFrom.clone()), { type: 'face', target: n.rope.end }, { type: 'pose', pose: 'crouch', dur: 0.7, look: 'rope' }, { type: 'grabRope' }, { type: 'swing', dur: 6 + Math.random() * 6 });
    } else if (kind === 'ball') {
      this.cool.ball = t + 50;
      P.push(...this.route('floor', this._ballApproach()), { type: 'kick', n: 2 + Math.floor(Math.random() * 3) });
    } else if (kind === 'shelter') {
      // rain: dash up to the deck and huddle under the hut's thatch eaves until it passes
      this.cool.shelter = t + 30;
      const h = n.hut, spot = new THREE.Vector3(h.x + 0.15, n.deck.y, h.z + 1.05);
      P.push(...this.route('deck', spot), { type: 'face', yaw: 0 }, { type: 'pose', pose: 'sit', dur: 25 + Math.random() * 15, look: 'around' }, { type: 'pose', pose: 'stand', dur: 1.3, look: null, shake: true });
    } else if (kind === 'sunbathe') {
      this.cool.sun = t + 90;
      const s = n.sun.clone(); s.y = n.floorAt(s.x, s.z);
      P.push(...this.route('floor', s), { type: 'face', yaw: -0.6 }, { type: 'pose', pose: 'sunbathe', dur: 9 + Math.random() * 8, look: null });
    } else if (kind === 'drink') {
      this.cool.drink = t + 70;
      const a = Math.atan2(-1.5 - n.pool.z, -0.6 - n.pool.x) || 1.6;
      const edge = new THREE.Vector3(n.pool.x + Math.cos(a) * (n.poolR + 0.55), 0, n.pool.z + Math.sin(a) * (n.poolR + 0.55));
      edge.y = n.floorAt(edge.x, edge.z);
      P.push(...this.route('floor', edge), { type: 'face', target: n.pool }, { type: 'pose', pose: 'drink', dur: 3.5, look: null, drink: true }, { type: 'pose', pose: 'sit', dur: 1.5, look: 'eye' });
    } else if (kind === 'groom') {
      P.push({ type: 'pose', pose: 'groom', dur: 3 + Math.random() * 3, look: null }, { type: 'pose', pose: 'sit', dur: 1.5, look: 'eye' });
    } else if (kind === 'eat') {
      const fr = arg || this.world.fruits.find((f) => f.landed && !f.held);
      if (!fr) return this.start('explore');
      this.target = fr;
      P.push(...this.route(fr.onDeck ? 'deck' : 'floor', fr.pos.clone()), { type: 'eat' });
    } else if (kind === 'sleep') {
      P.push(...this.route('deck', n.nest.clone()), { type: 'face', yaw: 0.8 }, { type: 'sleep' });
    } else if (kind === 'follow') {
      P.push({ type: 'follow' });
    } else if (kind === 'greet') {
      return this.start('glass');
    }
    this.plan = P;
  }

  _ballApproach() {
    const B = this.world.ball.pos, n = this.nav;
    // stand on the side of the ball away from where we'd like to send it (toward the middle)
    const aim = _v.set(-B.x * 0.4 + (Math.random() - 0.5) * 2, 0, -5 - B.z + (Math.random() - 0.5) * 3).normalize();
    const p = new THREE.Vector3(B.x - aim.x * 0.75, 0, B.z - aim.z * 0.75);
    p.x = THREE.MathUtils.clamp(p.x, n.bounds.minX, n.bounds.maxX); p.z = THREE.MathUtils.clamp(p.z, n.bounds.minZ, n.bounds.maxZ);
    p.y = n.floorAt(p.x, p.z);
    return p;
  }

  /* ------------------------------------------------------------ world events */
  onTap(p, strength) {
    if (this.activity === 'sleep') { if (this.plan[0]?.type === 'sleep') this.plan[0].stir = 2.2; return; }
    const d = p.distanceTo(this.pos);
    this.taps.push(this.t); this.taps = this.taps.filter((x) => x > this.t - 5);
    this._glance(p, 2);
    if (d < 3.5 && this.surface === 'floor' && this._interruptible()) {
      this.plan.unshift({ type: 'hop', h: 0.25 + (1 - this.traits.boldness) * 0.2, dur: 0.4 });
      this.rig.target = LEMUR_POSES.crouch;
      if (this.traits.boldness < 0.4 && this.trust < 0.4) this._voice('chirp');
    }
    // knocking a few times invites a visit
    if (this.taps.length >= 3 && this.activity !== 'glass' && this._interruptible() && this.trust + this.traits.curiosity > 0.6) { this.taps = []; this.start('glass'); }
  }

  onPoked() {
    this.trust = Math.min(1, this.trust + 0.03);
    this._voice('chirp');
    if (this.activity === 'sleep') { if (this.plan[0]?.type === 'sleep') this.plan[0].stir = 3; return; }
    this._glance(this.eye, 3);
    if (this._interruptible() && (this.surface === 'floor' || this.surface === 'deck')) this.plan.unshift({ type: 'hop', h: 0.35, dur: 0.45, spin: Math.random() < 0.5 });
  }

  notice(p, kind) {
    this._glance(p, 2.5);
    if (kind === 'ball' && this._interruptible() && this.activity !== 'eat' && this.activity !== 'sleep' && Math.random() < 0.4 + this.traits.playfulness * 0.5) {
      setTimeout(() => { if (this._interruptible()) this.start('ball'); }, 700);
    }
  }

  greet() { if (this._interruptible()) this.start('glass'); }
  onFocus() { this._glance(this.eye, 30); this._focused = true; }
  onUnfocus() { this._focused = false; this.lookUntil = this.t + 1; }

  _glance(p, dur) { this.lookAt = p.clone ? p.clone() : p; this.lookUntil = this.t + dur; this._lookFixed = p === this.eye; }

  _interruptible() {
    const s = this.plan[0];
    if (!s) return true;
    if (this.surface !== 'floor' && this.surface !== 'deck') return false;
    return s.type === 'walk' || s.type === 'pose' || s.type === 'follow' || s.type === 'kick' || s.type === 'sleep';
  }

  _dropHeld() {
    if (this.held) {
      const fr = this.held; this.held = null;
      this.world.removeFruit(fr);
    }
  }

  /* ------------------------------------------------------------ per frame */
  update(dt, t) {
    this.t = t;
    // needs drift slowly
    this.hunger = Math.min(1, this.hunger + dt / 900);
    if (this.activity !== 'sleep') this.energy = Math.max(0, this.energy - dt / (this.activity === 'swing' || this.activity === 'ball' ? 300 : 1400));

    const w = this.world;
    // fur soaks in the rain (darker, clumped, glossy) unless huddled under the eaves; a shake throws most of it off
    if (this._fur?.wet) {
      const rk = w.rain?.k || 0, s0 = this.plan[0];
      const dry = this.activity === 'shelter' && s0?.type === 'pose' && s0.pose === 'sit';
      const W = this._fur.wet;
      if (rk > 0.25 && !dry) W.value = Math.min(1, W.value + dt * rk / 22);
      else W.value = Math.max(0, W.value - dt / 110);
      if (s0?.shake) W.value *= Math.exp(-dt * 0.9);
      /* caught out in the shower: once it eases off, stop and shake the water out */
      if (W.value > 0.45 && rk < 0.3 && !s0?.shake && t > (this._shookAt ?? -99) + 20 && (this.surface === 'floor' || this.surface === 'deck') && this._interruptible() && Math.random() < dt * 0.5) {
        this._shookAt = t; this.plan.unshift({ type: 'pose', pose: 'stand', dur: 1.3, look: null, shake: true });
      }
      if (W.value > 0.35 && Math.random() < dt * 3 * W.value) w.sparks?.spawn(_v.copy(this.pos).add(_v2.set((Math.random() - 0.5) * 0.3, 0.25 + Math.random() * 0.35, (Math.random() - 0.5) * 0.2)), _v2.set(0, -0.2, 0), { life: 0.45, size: 0.05, color: '#d8ecff', alpha: 0.7, gravity: 6, drag: 0.2 });
    }
    // a finger held on the glass is the most interesting thing in the world
    if (w.finger.active && w.finger.since > 0.3 && this.activity !== 'follow') {
      if (this.activity === 'sleep') { if (this.plan[0]?.type === 'sleep') this.plan[0].stir = 1; }
      else if (this._interruptible() && (this.traits.boldness + this.trust > 0.45 || Math.random() < dt)) {
        if (this.surface === 'deck') this.plan = [...this.route('floor', this.randomFloorPoint(true)), { type: 'follow' }], this.activity = 'follow';
        else this.start('follow');
      } else this._glance(w.finger.pos, 0.5);
    }
    // fruit lands: a hungry lemur drops what it's doing
    if (this.activity !== 'eat' && this.activity !== 'sleep' && this._interruptible() && w.fruits.some((f) => f.landed && !f.held) && this.hunger > 0.3 && !(w.finger.active)) {
      if (Math.random() < dt * 0.6) { this._voice('chirp'); this.start('eat'); }
    }

    if (!this.plan.length) this._choose();
    const step = this.plan[0];
    let done = false;
    let gaitKind = 'none', gaitAmp = 0;
    this.speed *= Math.exp(-dt * 6);

    switch (step.type) {
      case 'walk': {
        const sf = step.surface || 'floor';
            const to = step.to;
        const dx = to.x - this.pos.x, dz = to.z - this.pos.z;
        const dist = Math.hypot(dx, dz);
        step.age = (step.age || 0) + dt;
        /* pinned in place (target just past a wall or the glass): stop rather than walk on the spot */
        if (step.px !== undefined && Math.hypot(this.pos.x - step.px, this.pos.z - step.pz) < dt * 0.05) step.stuck = (step.stuck || 0) + dt; else step.stuck = 0;
        step.px = this.pos.x; step.pz = this.pos.z;
        if (dist < 0.08 || step.age > 12 || step.stuck > 0.9) { done = true; break; }
        let dirx = dx / dist, dirz = dz / dist;
        // steer around obstacles on the floor / deck
        const ball = this.world.ball;
        const obs = this.surface === 'deck' ? this.nav.deck.avoid : ball && this.activity !== 'ball' ? [...this.nav.obstacles, { x: ball.pos.x, z: ball.pos.z, r: 0.25 }] : this.nav.obstacles;
        for (const o of obs) {
          const ox = this.pos.x - o.x, oz = this.pos.z - o.z, od = Math.hypot(ox, oz);
          const reach = o.r + 0.6;
          if (od < reach && od > 1e-3) {
            const k = (reach - od) / reach;
            // slide around tangentially, plus a push out
            const side = Math.sign(ox * dirz - oz * dirx) || 1;
            dirx += (ox / od) * k * 1.2 + (-oz / od) * side * k * 1.4;
            dirz += (oz / od) * k * 1.2 + (ox / od) * side * k * 1.4;
          }
        }
        const dl = Math.hypot(dirx, dirz) || 1; dirx /= dl; dirz /= dl;
        const want = Math.atan2(dirx, dirz);
        let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += THREE.MathUtils.clamp(dy * (1 - Math.exp(-dt * 7)), -dt * 5, dt * 5);
        const align = Math.max(0, Math.cos(dy));
        const top = step.speed || (this.activity === 'follow' || this.activity === 'eat' || this.activity === 'ball' ? 2.2 : 1.5);
        const spT = top * align * Math.min(1, dist / 0.6 + 0.25);
        if (step.v === undefined) step.v = this.t - (this._walkT ?? -9) < 0.25 ? this._walkV || 0 : 0;
        step.v += (spT - step.v) * (1 - Math.exp(-dt * (spT > step.v ? 3 : 7)));
        const sp = step.v; this._walkV = sp; this._walkT = this.t;
        this.speed = sp;
        this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt;
        if (this.surface === 'deck') {
          const c = this.nav.deck.c, r = Math.max(this.nav.deck.r, Math.hypot(to.x - c.x, to.z - c.z) + 0.05);
          const ddx = this.pos.x - c.x, ddz = this.pos.z - c.z, dd = Math.hypot(ddx, ddz);
          if (dd > r) { this.pos.x = c.x + ddx / dd * r; this.pos.z = c.z + ddz / dd * r; }
          this.pos.y = this.nav.deck.y;
        } else { pushOut(this.pos, 0.28, this.nav.obstacles, to); this._clampFloor(); }
        this.rig.setPose(LEMUR_POSES.stand);
        gaitKind = 'bound'; gaitAmp = Math.min(1, sp / 1.6);
        this._lookDefault();
        break;
      }
      case 'face': {
        const want = step.target ? Math.atan2(step.target.x - this.pos.x, step.target.z - this.pos.z) : step.yaw;
        let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += THREE.MathUtils.clamp(dy, -dt * 4, dt * 4);
        if (Math.abs(dy) < 0.05) done = true;
        gaitKind = 'bound'; gaitAmp = Math.min(0.4, Math.abs(dy));
        this.rig.setPose(LEMUR_POSES.stand);
        break;
      }
      case 'pose': {
        step.el = (step.el || 0) + dt;
        this.rig.setPose(LEMUR_POSES[step.pose]);
        if (step.look === 'eye') this._glanceSoft(this.eye);
        else if (step.look === 'rope') this._glanceSoft(this.nav.rope.end);
        else if (step.look?.isVector3) { this.lookAt = step.look; this.lookUntil = this.t + 0.3; }
        else if (step.look === 'around') { if (!step.lt || step.lt < step.el) { step.lt = step.el + 1.5 + Math.random() * 2; step.lp = this.pos.clone().add(_v.set((Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6)); } this._glanceSoft(step.lp); }
        else this._lookDefault();
        if (step.glass) {
          // curious head tilt, and a hand pressed to the glass leaves a ripple
          this.rig.target = { ...LEMUR_POSES.glass, headRoll: Math.sin(step.el * 0.7) * 0.25 };
          if (!step.pressed && step.el > 0.8) { step.pressed = true; this._handPrint(); }
          if (step.el > 2 && Math.random() < dt * 0.3) this._handPrint();
          // breathing on the glass: a little fog patch at his nose with each breath (it's humid in here)
          if (Math.random() < dt * 0.8) { this.rig.head.getWorldPosition(_v); this.world.glass.fogAt(_v.x, _v.y - 0.08, 0.42, 0.28); }
          this.trust = Math.min(1, this.trust + dt * 0.002);
        }
        if (step.drink && Math.random() < dt * 2.5) {
          const m = this.rig.head.localToWorld(_v.set(0, -0.05, 0.4));
          this.world.puffs.spawn(m, _v2.set(0, 0.2, 0), { life: 0.8, size: 0.12, grow: 0.6, color: '#e8fbff', alpha: 0.3 });
        }
        // each lap of the tongue sends a ring across the water
        if (step.drink && step.el > 0.6) {
          step.lap = (step.lap || 0) + dt;
          if (step.lap > 0.55) { step.lap = 0; const m = this.rig.head.localToWorld(_v.set(0, -0.05, 0.42)); this.world.addRipple?.(m.x, m.z); }
        }
        if (step.shake) { // a quick wet-dog shake from the head back, flinging droplets
          const k = Math.min(1, step.el * 3) * Math.max(0, 1 - (step.el - step.dur + 0.3) / 0.3);
          this.rig.target = { ...LEMUR_POSES.stand, headYaw: Math.sin(step.el * 30) * 0.7 * k, headRoll: Math.sin(step.el * 30 + 1) * 0.35 * k, ears: -0.3 };
          if (Math.random() < dt * 40 * k) { const a = Math.random() * 6.28; this.world.sparks?.spawn(_v.copy(this.pos).add(_v2.set(0, 0.55 + Math.random() * 0.3, 0)), _v2.set(Math.cos(a) * 2.2, 0.6 + Math.random(), Math.sin(a) * 2.2), { life: 0.5, size: 0.07, color: '#d8ecff', alpha: 0.85, gravity: 7, drag: 0.4 }); }
        }
        if (step.pose === 'groom') this.rig.target = { ...LEMUR_POSES.groom, fEL: -2.2 + Math.sin(step.el * 9) * 0.3, headPitch: -1.2 + Math.sin(step.el * 9 + 1) * 0.08 };
        if (step.el > step.dur) done = true;
        break;
      }
      case 'hop': {
        step.el = (step.el || 0) + dt;
        const k = Math.min(1, step.el / step.dur);
        this.rig.group.position.y = this.pos.y + Math.sin(k * P) * step.h;
        this.rig.setPose(k < 0.5 ? LEMUR_POSES.leap : LEMUR_POSES.land);
        if (step.spin) this.yaw += dt * (P * 2 / step.dur);
        if (k >= 1) done = true;
        this.rig.group.rotation.y = this.yaw;
        this.rig.group.position.x = this.pos.x; this.rig.group.position.z = this.pos.z;
        this._tick(dt, t, gaitKind, gaitAmp, true);
        if (done) this.plan.shift();
        return;
      }
      case 'ladder': {
        const n = this.nav, a = n.ladder.bottom, b = n.ladder.top;
        if (step.u === undefined) { step.u = step.dir === 'up' ? 0 : 1; this.surface = 'ladder'; }
        const len = a.distanceTo(b);
        // hand-over-hand: the body surges while the limbs pull, and pauses as they reach for the next rung
        const surge = 0.3 + 1.1 * Math.abs(Math.cos(this.rig.gait.phase || 0));
        step.u += (step.dir === 'up' ? 1 : -1) * dt * 1.5 * surge / len;
        const u = THREE.MathUtils.clamp(step.u, 0, 1);
        this.pos.lerpVectors(a, b, u);
        this.pos.z += 0.22; this.pos.y += 0.05;
        // face the ladder: away from the viewer
        this.yaw += (Math.atan2(Math.sin(P - this.yaw), Math.cos(P - this.yaw))) * Math.min(1, dt * 8);
        this.rig.setPose(LEMUR_POSES.climb);
        gaitKind = 'climb'; gaitAmp = 1; this.speed = 1.5;
        this._lookDefault();
        if ((step.dir === 'up' && step.u >= 1) || (step.dir === 'down' && step.u <= 0)) {
          done = true;
          if (step.dir === 'up') {
            this.plan.splice(1, 0, { type: 'leap', to: b.clone().add(new THREE.Vector3(-0.1, 0, -0.45)), h: 0.4, surface: 'deck', dur: 0.4 });
          } else { this.surface = 'floor'; this.pos.copy(n.ladder.bottom).add(new THREE.Vector3(0.05, 0, 0.45)); this.pos.y = n.floorAt(this.pos.x, this.pos.z); }
        }
        break;
      }
      case 'leap': {
        if (!step.from) {
          step.from = this.pos.clone(); step.el = 0;
          const dist = step.from.distanceTo(step.to);
          step.dur = step.dur || THREE.MathUtils.clamp(0.35 + dist * 0.09, 0.4, 1.0);
          step.yawTo = Math.atan2(step.to.x - step.from.x, step.to.z - step.from.z) || this.yaw;
          step.crouch = 0;
        }
        // gather: turn toward the target and sink onto the haunches before springing
        if (step.crouch < 0.2) {
          step.crouch += dt;
          const dy = Math.atan2(Math.sin(step.yawTo - this.yaw), Math.cos(step.yawTo - this.yaw));
          this.yaw += dy * Math.min(1, dt * 14);
          this.rig.setPose(LEMUR_POSES.crouch);
          if (step.crouch >= 0.2) { this.yaw = step.yawTo; this.surface = 'air'; this._voice('chirp'); }
          break;
        }
        step.el += dt;
        const k = Math.min(1, step.el / step.dur);
        this.pos.lerpVectors(step.from, step.to, k);
        this.pos.y += Math.sin(k * P) * step.h;
        this.rig.setPose(LEMUR_POSES.leap);
        this._lookDefault();
        if (k >= 1) {
          done = true; this.surface = step.surface; this.pos.copy(step.to);
          if (step.surface === 'floor' || step.surface === 'deck') {
            this.plan.splice(1, 0, { type: 'pose', pose: 'land', dur: 0.35 });
            const dropH = step.from.y - step.to.y;
            if (dropH > 2) { haptic(6); for (let i = 0; i < 8; i++) this.world.puffs.spawn(this.pos.clone().add(_v.set((Math.random() - 0.5) * 0.6, 0.05, (Math.random() - 0.5) * 0.6)), _v2.set((Math.random() - 0.5) * 1.2, 0.4, (Math.random() - 0.5) * 1.2), { life: 0.9, size: 0.25, grow: 0.5, color: '#b5a383', alpha: 0.35 }); }
          }
        }
        break;
      }
      case 'grabRope': {
        const R = this.nav.rope;
        if (!step.from) { step.from = this.pos.clone(); step.el = 0; this.surface = 'air'; this._voice('call'); }
        step.el += dt;
        const k = Math.min(1, step.el / 0.55);
        const tgt = _v.copy(R.end).sub(this._hangOffset());
        this.pos.lerpVectors(step.from, tgt, k);
        this.pos.y += Math.sin(k * P) * 0.6;
        this.rig.setPose(k < 0.6 ? LEMUR_POSES.leap : LEMUR_POSES.hang);
        if (k >= 1) { done = true; this.surface = 'rope'; R.load = 1; R.vx += 0.5; }
        break;
      }
      case 'swing': {
        const R = this.nav.rope;
        step.el = (step.el || 0) + dt;
        // pump: lean into the swing to build height
        if (step.el < step.dur) R.vx += Math.sign(R.vx || 1) * dt * 0.35 * (Math.abs(R.ax) < 0.32 ? 1 : 0);
        this.pos.copy(R.end).sub(this._hangOffset());
        this.yaw += (Math.atan2(Math.sin(-this.yaw), Math.cos(-this.yaw))) * Math.min(1, dt * 3);
        this.rig.setPose({ ...LEMUR_POSES.hang, bS: -0.7 - R.vx * 0.35, tailSide: R.vz * 0.6, roll: -R.az * 0.6 });
        this.rig.body.rotation.z = 0;
        this._glanceSoft(this.eye);
        // let go at the front of a swing
        if (step.el > step.dur && R.ax > 0.2 && R.vx < 0.15 && R.vx > -0.4) {
          done = true; R.load = 0;
          const land = new THREE.Vector3(THREE.MathUtils.clamp(this.pos.x + (Math.random() - 0.5), this.nav.bounds.minX, this.nav.bounds.maxX), 0, THREE.MathUtils.clamp(this.pos.z + 2.2, -4, -1.6));
          land.y = this.nav.floorAt(land.x, land.z);
          this.plan.splice(1, 0, { type: 'leap', to: land, h: 0.6, surface: 'floor' }, { type: 'pose', pose: 'sit', dur: 2, look: 'eye' });
          this._voice('call');
        }
        if (step.el > step.dur + 12) { step.el = step.dur; }
        break;
      }
      case 'kick': {
        const B = this.world.ball;
        step.el = (step.el || 0) + dt;
        if (!step.phase) step.phase = 'aim';
        if (step.phase === 'aim') {
          const dx = B.pos.x - this.pos.x, dz = B.pos.z - this.pos.z, d = Math.hypot(dx, dz);
          if (d > 1.4) { this.plan.unshift({ type: 'walk', to: this._ballApproach(), speed: 2.4 }); break; }
          const want = Math.atan2(dx, dz);
          let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          this.yaw += THREE.MathUtils.clamp(dy, -dt * 6, dt * 6);
          this.rig.setPose(LEMUR_POSES.crouch);
          this._glanceSoft(B.pos);
          if (Math.abs(dy) < 0.15 && step.el > 0.5) { step.phase = 'pounce'; step.el = 0; }
        } else if (step.phase === 'pounce') {
          this.rig.setPose(LEMUR_POSES.pounce);
          const k = Math.min(1, step.el / 0.3);
          this.pos.x += Math.sin(this.yaw) * dt * 1.8; this.pos.z += Math.cos(this.yaw) * dt * 1.8;
          this._clampFloor();
          this.rig.group.position.y = this.pos.y + Math.sin(k * P) * 0.25;
          if (k >= 1) {
            const dx = B.pos.x - this.pos.x, dz = B.pos.z - this.pos.z;
            if (Math.hypot(dx, dz) < 1.1) this.world.kickBall(_v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 2 + Math.random() * 2);
            step.n--; step.phase = 'watch'; step.el = 0;
            if (Math.random() < 0.5) this._voice('chirp');
          }
        } else if (step.phase === 'watch') {
          this.rig.setPose(LEMUR_POSES.stand);
          this._glanceSoft(B.pos);
          if (step.el > 0.8) { if (step.n <= 0) done = true; else { step.phase = 'aim'; step.el = 0; this.plan.unshift({ type: 'walk', to: this._ballApproach(), speed: 2.4 }); } }
        }
        if (step.phase !== 'pounce') { this._place(); }
        this._tick(dt, t, 'none', 0, step.phase === 'pounce');
        if (done) this.plan.shift();
        return;
      }
      case 'eat': {
        const fr = this.target;
        step.el = (step.el || 0) + dt;
        if (!this.held) {
          if (!fr || !this.world.fruits.includes(fr) || fr.held || fr.pos.distanceTo(this.pos) > 0.9) { done = true; break; }
          fr.held = true; this.held = fr;
          this.rig.limbs.fr.end.add(fr.mesh);
          fr.mesh.position.set(0.06, -0.05, 0.1); fr.mesh.rotation.set(0, 0, 0);
          this._voice('purr');
        }
        this.rig.setPose({ ...LEMUR_POSES.eat, jaw: Math.max(0, Math.sin(step.el * 10)) * 0.6 });
        this._glanceSoft(step.el % 5 < 3.5 ? null : this.eye);
        if (Math.random() < dt * 3) {
          const m = this.rig.head.localToWorld(_v.set(0, -0.08, 0.3));
          this.world.puffs.spawn(m, _v2.set((Math.random() - 0.5) * 0.5, 0.2, (Math.random() - 0.5) * 0.5), { life: 1, size: 0.05, color: '#ffc04a', alpha: 0.9, gravity: 6, drag: 0.2, floor: this._groundY() + 0.02 });
        }
        const sc = Math.max(0.2, 1 - step.el / 7);
        this.held.mesh.scale.setScalar(sc);
        if (step.el > 7) {
          done = true; this._dropHeld();
          this.hunger = Math.max(0, this.hunger - 0.45); this.trust = Math.min(1, this.trust + 0.04);
          this.plan.splice(1, 0, { type: 'pose', pose: 'groom', dur: 2.5 }, { type: 'pose', pose: 'sit', dur: 2, look: 'eye' });
        }
        break;
      }
      case 'sleep': {
        step.el = (step.el || 0) + dt;
        this.rig.setPose(LEMUR_POSES.sleep);
        this.energy = Math.min(1, this.energy + dt / 240);
        if (step.stir > 0) {
          step.stir -= dt;
          this.rig.target = { ...LEMUR_POSES.sleep, headPitch: -0.1, headYaw: 0.4, eyesOpen: 0.4, ears: 0.15 };
          this._glanceSoft(this.eye);
        } else {
          this.lookAt = null;
          /* dreaming: an ear flicks, the head nuzzles deeper, or the tail tip curls and twitches */
          if (!step.dream && Math.random() < dt * 0.06) step.dream = { el: 0, kind: Math.floor(Math.random() * 3) };
          if (step.dream) {
            const D = step.dream, P = LEMUR_POSES.sleep; D.el += dt; const k = Math.sin(Math.min(1, D.el / 1.4) * Math.PI);
            if (D.kind === 0) this.rig.target = { ...P, ears: 0.35 * k * (0.5 + 0.5 * Math.sin(D.el * 18)) };
            else if (D.kind === 1) this.rig.target = { ...P, headYaw: P.headYaw + 0.15 * k, headPitch: P.headPitch - 0.1 * k, headRoll: Math.sin(D.el * 7) * 0.08 * k };
            else this.rig.target = { ...P, tailCurl: P.tailCurl + (0.5 + Math.sin(D.el * 12) * 0.2) * k };
            if (D.el > 1.4) step.dream = null;
          }
        }
        if (Math.random() < dt * 0.25) {
          const m = this.rig.head.localToWorld(_v.set(0, 0.3, 0.1));
          this.world.sparks.spawn(m, _v2.set(0.1, 0.25, 0), { life: 2.5, size: 0.08, color: '#9fc8ff', alpha: 0.35, drag: 0.1 });
        }
        if ((this.night < 0.35 && this.energy > 0.5) || (this.night < 0.5 && this.energy >= 1)) { done = true; this.plan.splice(1, 0, { type: 'pose', pose: 'sit', dur: 2, look: 'eye' }, { type: 'pose', pose: 'groom', dur: 2 }); this._voice('call'); }
        break;
      }
      case 'follow': {
        const F = this.world.finger;
        step.el = (step.el || 0) + dt;
        if (!F.active) { step.gone = (step.gone || 0) + dt; if (step.gone > 1.5) { done = true; this.plan.push({ type: 'pose', pose: 'sit', dur: 2, look: 'eye' }); } }
        else step.gone = 0;
        const fp = F.pos;
        const tx = THREE.MathUtils.clamp(fp.x, this.nav.bounds.minX, this.nav.bounds.maxX);
        const tz = THREE.MathUtils.clamp(fp.z - 0.4, this.nav.bounds.minZ, -1.1);
        const dx = tx - this.pos.x, dz = tz - this.pos.z, dist = Math.hypot(dx, dz);
        const keep = 0.6 + (1 - this.traits.boldness) * (1 - this.trust) * 1.5;
        if (dist > keep + 0.25 && F.active) {
          const want = Math.atan2(dx, dz);
          let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          this.yaw += THREE.MathUtils.clamp(dy, -dt * 6, dt * 6);
          const sp = 2.4 * Math.max(0, Math.cos(dy)) * Math.min(1, (dist - keep) / 0.6);
          this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt;
          this._clampFloor();
          this.speed = sp;
          this.rig.setPose(LEMUR_POSES.stand);
          gaitKind = 'bound'; gaitAmp = Math.min(1, sp / 1.6);
        } else {
          // reach up toward a finger above, sit and watch one below
          const high = fp.y > this.pos.y + 1.4;
          this.rig.setPose(high ? { ...LEMUR_POSES.glass, fSL: -0.9, fSR: -0.3, fEL: 0 } : LEMUR_POSES.sit);
          const want = Math.atan2(fp.x - this.pos.x, fp.z - this.pos.z);
          let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          this.yaw += THREE.MathUtils.clamp(dy, -dt * 3, dt * 3);
        }
        this._glanceSoft(F.active ? fp : this.eye);
        this.trust = Math.min(1, this.trust + dt * 0.004);
        break;
      }
    }
    if (done) this.plan.shift();
    this._place();
    this._tick(dt, t, gaitKind, gaitAmp);
  }

  _hangOffset() {
    return _v2.set(0, (0.4 + 0.74 + 0.62 - 0.05) * LEMUR_SPEC.scale, -0.05);
  }

  _handPrint() {
    const hand = this.rig.limbs[Math.random() < 0.5 ? 'fl' : 'fr'].end.getWorldPosition(_v);
    this.world.glass.tap(hand.x, hand.y, this.world.time, 0.35);
    this.world.glass.fogAt(hand.x, hand.y, 0.22, -0.9); // a palm print wiped clear in the fog
    haptic(4);
  }

  _glanceSoft(p) { if (this.lookUntil < this.t) { this.lookAt = p; this._lookFixed = false; } }
  _lookDefault() {
    if (this.lookUntil > this.t) return;
    // a croak or a plop from the frog turns its head
    const fr = this.world.frog;
    if (fr && fr.F.visible && (fr.croak > 0.6 || fr.state === 'hop') && Math.random() < 0.08) { this.lookAt = fr.F.position; this.lookUntil = this.t + 1.5 + Math.random() * 2; this._lookFixed = false; return; }
    // now and then, look at the viewer for a moment
    if (Math.random() < 0.004 * (0.5 + this.traits.curiosity)) { this._glance(this.eye, 1.2 + Math.random() * 1.5); return; }
    this.lookAt = null;
  }

  _tick(dt, t, gaitKind, gaitAmp, skipPlace = false) {
    const rig = this.rig;
    const g = rig.gait;
    g.kind = gaitKind === 'none' ? g.kind : gaitKind;
    g.amp += ((gaitKind === 'none' ? 0 : gaitAmp) - g.amp) * Math.min(1, dt * 8);
    g.phase += dt * (gaitKind === 'climb' ? 6 : 4 + this.speed * 3.2);
    if (this.lookUntil > this.t && this.lookAt) rig.lookAt(this.lookAt, 1);
    else if (this.lookAt) rig.lookAt(this.lookAt, 0.9);
    else rig.lookAt(null);
    if (!skipPlace) this._place();
    const ground = this.surface === 'deck' ? this.nav.deck.y : this.surface === 'floor' ? this.nav.floorAt : null;
    rig.update(dt, t, ground);
  }

  info() {
    const words = [];
    for (const [k, [lo, hi]] of Object.entries(TRAIT_WORDS)) { const v = this.traits[k]; if (v >= 0.62) words.push(hi); else if (v <= 0.38) words.push(lo); }
    if (!words.length) words.push('Easygoing');
    const moods = {
      sleep: 'Curled up in the nest, tail wrapped around like a blanket.', eat: 'Busy with a fruit. Crumbs everywhere.', swing: 'Swinging! Best day ever.',
      ball: 'Chasing the ball around.', sunbathe: 'Sunbathing with arms out wide. Very serious business.', glass: 'Pressed up to the glass, looking right at you.',
      shelter: 'Sheltering from the rain under the hut eaves.', follow: 'Following your finger.', lookout: 'Watching the world from the treehouse.', drink: 'Having a drink at the pool.', groom: 'Tidying its fur.',
    };
    let mood = moods[this.activity] || 'Exploring the jungle floor.';
    if (this.hunger > 0.7 && this.activity !== 'eat') mood = 'Hungry. Tap the leaves at the top to drop a fruit.';
    return {
      id: this.id, name: this.name, species: 'Ring-tailed lemur', traits: words.slice(0, 4),
      meters: [{ label: 'Full', value: 1 - this.hunger }, { label: 'Energy', value: this.energy }, { label: 'Trust', value: Math.max(0.03, this.trust) }],
      mood,
    };
  }

  serialize() { return { id: this.id, name: this.name, traits: this.traits, hunger: this.hunger, energy: this.energy, trust: this.trust }; }

  dispose() {
    this._dropHeld();
    this.rig.group.parent?.remove(this.rig.group);
    this.rig.tail.mesh.parent?.remove(this.rig.tail.mesh);
    this.rig.dispose();
  }
}
