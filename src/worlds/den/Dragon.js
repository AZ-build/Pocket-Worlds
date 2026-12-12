import * as THREE from 'three';
import { pushOut } from '../common/Collide.js';
import { Rig, pose, ellipsoid, limbMesh } from '../common/Rig.js';
import { scaleNormal, gradientTex } from '../common/tex.js';
import { haptic } from '../../core/haptics.js';
import { skinCreature, addScales } from '../common/SkinnedBody.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** three claws as one mesh (one draw instead of three) */
function clawSet(r, h, dx, z, mat) {
  const geos = [-1, 0, 1].map((c) => new THREE.ConeGeometry(r, h, 5).rotateX(Math.PI / 2).translate(c * dx, -0.01, z));
  return new THREE.Mesh(mergeGeometries(geos), mat);
}

export const DRAGON_BODY = './assets/creatures/dragon.bin';

/**
 * Cinder: an original, pocket-sized dragon. Teal scales, a golden belly,
 * coral wings, cream horns and very large golden eyes. Keeps the fire lit,
 * hoards anything shiny, loves spicy chilies (they give it the hiccups),
 * perches on the beam, naps on the gold and fogs up the glass to say hello.
 */
const P = Math.PI;
export const DRAGON_POSES = {
  stand: pose({ hipH: 0.46, pitch: 0.06, fS: 0.1, fE: -0.2, bS: -0.3, bK: 0.55, neckPitch: 0.35, headPitch: -0.3, tailLift: -0.15, tailCurl: 0.25, tailDroop: 0.5, wing: 0.05 }),
  sit: pose({ hipH: 0.24, pitch: 0.8, fS: 0.8, fE: -0.15, bS: -1.35, bK: 2.25, bZ: 0.2, neckPitch: 0.1, headPitch: -0.75, tailLift: -0.5, tailSide: 1.5, tailDroop: 0.7, wing: 0.05 }),
  proud: pose({ hipH: 0.26, pitch: 0.95, fS: 0.95, fE: -0.1, bS: -1.35, bK: 2.25, bZ: 0.2, neckPitch: 0.0, headPitch: -0.7, tailLift: -0.5, tailSide: -1.4, tailDroop: 0.7, wing: 0.75 }),
  sleep: pose({ hipH: 0.2, pitch: -0.06, fS: -1.1, fE: 2.2, bS: -1.25, bK: 2.5, neckPitch: -0.25, headPitch: -0.2, headYaw: 1.15, tailLift: -0.2, tailSide: 2.7, tailDroop: 0.3, eyesOpen: 0, wing: 0.15, squash: 0.93 }),
  fly: pose({ hipH: 0.5, pitch: 0.18, fS: -0.6, fE: 1.2, bS: 0.7, bK: 0.6, neckPitch: 0.25, headPitch: -0.25, tailLift: 0.05, tailCurl: 0.1, tailDroop: 0.2, wing: 1 }),
  glass: pose({ hipH: 0.48, pitch: 1.3, fSL: -0.35, fSR: -0.5, fE: -0.2, fZ: 0.2, bS: -0.2, bK: 0.35, neckPitch: 0.0, headPitch: -1.1, tailLift: -0.7, tailDroop: 0.9, wing: 0.25 }),
  breathe: pose({ hipH: 0.4, pitch: -0.05, fS: -0.15, fE: 0.2, bS: -0.6, bK: 1.1, neckPitch: 0.15, headPitch: 0.05, jaw: 1, tailLift: 0.3, tailCurl: 0.6, wing: 0.55 }),
  crouch: pose({ hipH: 0.32, pitch: -0.1, fS: -0.3, fE: 0.5, bS: -0.9, bK: 1.6, neckPitch: 0.1, headPitch: -0.1, tailLift: 0.25, tailCurl: 0.5, tailDroop: 0.25, wing: 0.2 }),
  pounce: pose({ hipH: 0.38, pitch: 0.3, fS: -1.1, fE: 0.2, bS: -0.5, bK: 1.0, neckPitch: 0.3, tailLift: 0.3, tailCurl: 0.4, tailDroop: 0.35, wing: 0.6 }),
  eat: pose({ hipH: 0.24, pitch: 0.8, fSL: 0.2, fSR: 0.25, fEL: -1.7, fER: -1.6, bS: -1.35, bK: 2.25, bZ: 0.2, neckPitch: 0.0, headPitch: -0.5, tailLift: -0.5, tailSide: 1.5, tailDroop: 0.7 }),
  land: pose({ hipH: 0.3, pitch: 0.05, fS: -0.2, fE: 0.5, bS: -1.0, bK: 1.8, wing: 0.7, squash: 0.9, tailLift: 0.2 }),
  // idle moments: a long front stretch with the rump in the air, and a big jaw-cracking yawn
  // sitting up, wings slowly opening and closing to soak up warmth (moth-like basking for Pip)
  bask: pose({ hipH: 0.24, pitch: 0.8, fS: 0.8, fE: -0.15, bS: -1.35, bK: 2.25, bZ: 0.2, neckPitch: 0.15, headPitch: -0.6, tailLift: -0.3, tailSide: 1.4, tailDroop: 0.6, wing: 0.9, eyesOpen: 0.5 }),
  stretch: pose({ hipH: 0.5, pitch: -0.42, fS: -1.15, fE: 0.1, bS: -0.05, bK: 0.25, neckPitch: -0.1, headPitch: 0.15, tailLift: 0.7, tailCurl: 0.2, tailDroop: 0.1, wing: 0.85 }),
  yawn: pose({ hipH: 0.24, pitch: 0.85, fS: 0.8, fE: -0.15, bS: -1.35, bK: 2.25, bZ: 0.2, neckPitch: -0.15, headPitch: 0.35, jaw: 1.2, eyesOpen: 0.15, tailLift: -0.5, tailSide: 1.5, tailDroop: 0.7, wing: 0.35, squash: 1.04 }),
  bind: pose({ hipH: 0.46, pitch: 0.06, fS: 0.1, fE: -0.2, bS: -0.3, bK: 0.55, neckPitch: 0.35, headPitch: -0.3, tailLift: 0.15, tailCurl: 0, tailDroop: 0, wing: 0.05 }),
};

function buildDragon(rig) {
  const bodyMap = gradientTex([[0, '#226a5e'], [0.45, '#2f9a82'], [0.62, '#e8b85a'], [1, '#f6d58a']]);
  const scales = scaleNormal();
  const skin = (map, color = '#ffffff') => { const m = new THREE.MeshPhysicalMaterial({ color, map, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.5, normalMap: scales, normalScale: new THREE.Vector2(0.45, 0.45), sheen: 0.4, sheenColor: new THREE.Color('#9affe0') }); m.userData.skin = true; return m; };
  const body = skin(bodyMap);
  const teal = skin(null, '#2f9a82');
  const belly = skin(null, '#f2c870');
  const horn = new THREE.MeshStandardMaterial({ color: '#f4e6cc', roughness: 0.45 });
  // membrane texture in the wing shape's own coordinates (x 0..1, y -0.55..0.2): pale between
  // dark veins that fan out from the wrist to each finger tip, so firelight seems to glow through
  const vc = document.createElement('canvas'); vc.width = vc.height = 256; const vg = vc.getContext('2d');
  const toPx = (x, y) => [x * 256, (1 - (y + 0.55) / 0.75) * 256];
  vg.fillStyle = '#ffffff'; vg.fillRect(0, 0, 256, 256);
  const grd = vg.createRadialGradient(...toPx(0, 0), 10, ...toPx(0, 0), 260); grd.addColorStop(0, 'rgba(120,40,20,0.5)'); grd.addColorStop(1, 'rgba(120,40,20,0)');
  vg.fillStyle = grd; vg.fillRect(0, 0, 256, 256);
  vg.strokeStyle = 'rgba(90,20,10,0.75)'; vg.lineCap = 'round';
  for (const [tx, ty] of [[0.95, 0.18], [0.85, -0.32], [0.55, -0.5], [0.18, -0.52], [0.7, -0.05], [0.4, -0.35]]) {
    const [x0, y0] = toPx(0, 0), [x1, y1] = toPx(tx, ty); vg.lineWidth = 3;
    vg.beginPath(); vg.moveTo(x0, y0); vg.quadraticCurveTo((x0 + x1) / 2 + 8, (y0 + y1) / 2 + 6, x1, y1); vg.stroke();
    vg.lineWidth = 1.2;
    for (let k = 0; k < 5; k++) { const u = 0.3 + k * 0.14, bx = x0 + (x1 - x0) * u, by = y0 + (y1 - y0) * u; vg.beginPath(); vg.moveTo(bx, by); vg.lineTo(bx + (Math.random() - 0.5) * 30, by + 10 + Math.random() * 16); vg.stroke(); }
  }
  const veinTex = new THREE.CanvasTexture(vc); veinTex.colorSpace = THREE.SRGBColorSpace;
  veinTex.repeat.set(1, 1 / 0.75); veinTex.offset.set(0, 0.55 / 0.75);
  const wingMat = new THREE.MeshPhysicalMaterial({ color: '#f26a3a', map: veinTex, roughness: 0.55, side: THREE.DoubleSide, sheen: 0.6, sheenColor: new THREE.Color('#ffd0b0'), emissive: '#a02a08', emissiveMap: veinTex, emissiveIntensity: 0.25 });
  rig.wingMat = wingMat;
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: '#ffc838', roughness: 0.1, clearcoat: 1, emissive: '#ff9a00', emissiveIntensity: 0.35 }); rig.eyeMat = eyeMat;
  const pupilMat = new THREE.MeshBasicMaterial({ color: '#060403' });
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const dark = new THREE.MeshStandardMaterial({ color: '#10241f', roughness: 0.6 });

  const torso = ellipsoid(0.33, 0.31, 0.44, body, 28); torso.position.set(0, 0.02, 0.28); rig.body.add(torso);
  const rump = ellipsoid(0.3, 0.29, 0.3, body, 24); rump.position.set(0, 0.0, 0.02); rig.body.add(rump);
  const plate = ellipsoid(0.24, 0.2, 0.42, belly, 20); plate.position.set(0, -0.12, 0.3); rig.body.add(plate);
  // spine spikes
  rig.body.add(new THREE.Mesh(mergeGeometries(Array.from({ length: 5 }, (_, i) => new THREE.ConeGeometry(0.045 - i * 0.004, 0.13, 6).rotateX(-0.4).translate(0, 0.3 - Math.abs(i - 2) * 0.02, 0.5 - i * 0.14))), horn));
  // neck
  const neck = ellipsoid(0.17, 0.2, 0.22, body, 18); neck.position.set(0, 0.08, 0.02); neck.rotation.x = -0.5; rig.chest.add(neck);
  const neckSpike = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 6), horn); neckSpike.position.set(0, 0.27, -0.02); neckSpike.rotation.x = -0.5; rig.chest.add(neckSpike);

  const H = rig.head;
  const skull = ellipsoid(0.22, 0.2, 0.21, teal, 24); skull.position.set(0, 0.04, 0); H.add(skull);
  const snout = ellipsoid(0.15, 0.11, 0.18, teal, 20); snout.position.set(0, -0.03, 0.18); H.add(snout);
  for (const s of [-1, 1]) {
    const nos = ellipsoid(0.018, 0.014, 0.01, dark, 8); nos.position.set(s * 0.05, 0.0, 0.345); H.add(nos);
  }
  rig.jaw = new THREE.Group(); rig.jaw.position.set(0, -0.08, 0.06); H.add(rig.jaw);
  const lower = ellipsoid(0.12, 0.05, 0.18, belly, 16); lower.position.set(0, -0.01, 0.12); rig.jaw.add(lower);
  rig.mouth = new THREE.Group(); rig.mouth.position.set(0, 0.0, 0.26); rig.jaw.add(rig.mouth);
  for (const s of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(s * 0.115, 0.07, 0.14); H.add(eye);
    const ball = ellipsoid(0.075, 0.08, 0.055, eyeMat, 20); eye.add(ball);
    const pupil = ellipsoid(0.045, 0.055, 0.02, pupilMat, 14); pupil.position.set(0, 0, 0.045); eye.add(pupil);
    const glint = ellipsoid(0.014, 0.014, 0.005, white, 6); glint.position.set(-0.02, 0.025, 0.062); eye.add(glint);
    const glint2 = ellipsoid(0.007, 0.007, 0.004, white, 6); glint2.position.set(0.018, -0.02, 0.06); eye.add(glint2);
    eye.rotation.y = s * 0.35;
    rig.eyes.push({ group: eye, baseYaw: s * 0.35 });
    rig.lids.push(eye);
    const brow = ellipsoid(0.07, 0.03, 0.05, teal, 10); brow.position.set(s * 0.11, 0.15, 0.13); brow.rotation.z = s * -0.3; H.add(brow);
    // horns sweep back
    const hornG = new THREE.Group(); hornG.position.set(s * 0.1, 0.19, -0.05); H.add(hornG);
    const h1 = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.24, 8), horn); h1.position.y = 0.1; hornG.add(h1);
    hornG.rotation.set(-0.9, 0, s * -0.25);
    // ear frills
    const frill = new THREE.Group(); frill.position.set(s * 0.19, 0.06, -0.04); H.add(frill);
    const fm = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 3), wingMat); fm.position.y = 0.07; fm.scale.z = 0.25; frill.add(fm);
    frill.rotation.set(-0.5, 0, s * -1.1);
    rig.ears.push({ group: frill, base: s * -1.1, side: s });
  }
  const L = rig.limbs;
  for (const k of ['fl', 'fr']) {
    const l = L[k];
    l.root.add(limbMesh(l.l1 + 0.05, 0.1, 0.075, body)); l.joint.add(limbMesh(l.l2 + 0.03, 0.075, 0.06, teal));
    const paw = ellipsoid(0.07, 0.04, 0.08, teal, 10); paw.position.set(0, 0, 0.03); l.end.add(paw);
    l.end.add(clawSet(0.014, 0.05, 0.035, 0.1, horn));
  }
  for (const k of ['bl', 'br']) {
    const l = L[k];
    l.root.add(limbMesh(l.l1 + 0.08, 0.16, 0.09, body)); l.joint.add(limbMesh(l.l2 + 0.03, 0.085, 0.065, teal));
    const foot = ellipsoid(0.075, 0.045, 0.12, teal, 10); foot.position.set(0, 0, 0.05); l.end.add(foot);
    l.end.add(clawSet(0.016, 0.06, 0.04, 0.16, horn));
  }
  // wings: three finger bones with a scalloped membrane between
  for (const s of [-1, 1]) {
    const root = new THREE.Group(); root.position.set(s * 0.2, 0.24, 0.42); rig.body.add(root);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.95, 0.18);
    shape.quadraticCurveTo(0.8, -0.12, 0.85, -0.32);
    shape.quadraticCurveTo(0.6, -0.25, 0.55, -0.5);
    shape.quadraticCurveTo(0.35, -0.35, 0.18, -0.52);
    shape.quadraticCurveTo(0.1, -0.3, 0, -0.2);
    shape.lineTo(0, 0);
    const geo = new THREE.ShapeGeometry(shape, 10);
    geo.rotateX(P / 2); // lie flat (x out, z back)
    if (s < 0) geo.scale(-1, 1, 1);
    const mem = new THREE.Mesh(geo, wingMat);
    root.add(mem);
    for (const [tx, tz] of [[0.95, -0.18], [0.85, 0.32], [0.55, 0.5]]) {
      const len = Math.hypot(tx, tz);
      const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.025, len, 5), teal);
      bone.rotation.z = P / 2; bone.rotation.y = -Math.atan2(tz, tx) * s;
      bone.position.set(s * tx / 2, 0.005, tz / 2);
      bone.scale.x = 1;
      const holder = new THREE.Group(); holder.add(bone); root.add(holder);
      bone.position.set(s * tx / 2, 0.005, tz / 2);
      bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(s * tx, 0, tz).normalize());
    }
    rig.wings.push({
      group: root, side: s,
      update(spread, t) {
        const flap = rig.flap || 0;
        const f = Math.sin((rig.flapPhase || 0)) * flap;
        root.rotation.set(0, s * (1 - spread) * 1.55, s * (0.15 + spread * 0.4 + f * 0.9), 'YXZ'); /* folded wings lie back along the spine, tips raised a little, instead of sticking out sideways like spines */
        root.scale.set(0.35 + 0.65 * Math.min(1, spread + flap), 1, 0.6 + 0.4 * Math.min(1, spread + flap));
        { const k = Math.min(1, spread + flap) * 0.8 + 0.2; for (let i = 1; i < root.children.length; i++) root.children[i].scale.setScalar(k); } /* finger bones shrink as the wing folds, so a folded wing isn't a fan of spikes */
      },
    });
  }
}

export const DRAGON_SPEC = {
  scale: 1.35, bodyLen: 0.6, chestY: 0.06, shoulderX: 0.17, shoulderY: -0.12, hipX: 0.18, hipZ: 0.0,
  neck: new THREE.Vector3(0, 0.26, 0.12),
  tailBase: new THREE.Vector3(0, 0.02, -0.2),
  front: [0.21, 0.19], back: [0.24, 0.22],
  poses: DRAGON_POSES, poseRate: 6, lookLimit: 1.5, breathRate: 1.3,
  build: buildDragon,
  tail: {
    count: 16, length: 1.75, stiffness: 7,
    radius: (u) => 0.15 * (1 - u * 0.82) + 0.012,
    color: (u) => new THREE.Color('#2f9a82').lerp(new THREE.Color('#1f6a5a'), u),
    material: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.35, normalMap: scaleNormal(), normalScale: new THREE.Vector2(0.4, 0.4) }),
  },
};

const TRAIT_WORDS = { curiosity: ['Cautious', 'Curious'], playfulness: ['Calm', 'Playful'], boldness: ['Shy', 'Bold'], greed: ['Generous', 'Collector'] };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

export class Dragon {
  /** opts lets another companion reuse this brain with its own body: { spec, poses, species, moods, voices, tip } */
  constructor(world, nav, s, opts = {}) {
    this.world = world; this.nav = nav;
    this.opts = opts;
    this.spec = opts.spec || DRAGON_SPEC; this.poses = opts.poses || DRAGON_POSES;
    this.id = s.id; this.name = s.name; this.speciesId = opts.speciesId || 'dragon';
    this.traits = s.traits || { curiosity: 0.5 + Math.random() * 0.5, playfulness: 0.4 + Math.random() * 0.6, boldness: 0.4 + Math.random() * 0.6, greed: 0.5 + Math.random() * 0.5 };
    this.hunger = s.hunger ?? 0.4; this.energy = s.energy ?? 0.8; this.trust = s.trust ?? 0.15;
    this.rig = new Rig(this.spec); this.rig.tailObstacles = nav.obstacles;
    const detail = world.engine?.quality?.detail ?? 1;
    const bodyUrl = opts.body === undefined ? DRAGON_BODY : opts.body;
    if (bodyUrl) {
      const mat = opts.skinMaterial ? opts.skinMaterial() : new THREE.MeshPhysicalMaterial({ roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.6, sheen: 0.35, sheenColor: new THREE.Color('#9affe0'), sheenRoughness: 0.5 });
      skinCreature(this.rig, bodyUrl, mat).then((b) => { if (opts.coat) opts.coat(b, detail); else { addScales(b, { density: 15, depth: 0.7, crevice: 0.35 }); this._heat = b?.scaleHeat; } });
    }
    this.pickRadius = 1.0;
    this.pos = nav.cushionR ? new THREE.Vector3(nav.cushion.x + nav.cushionR * 0.85, nav.f, nav.cushion.z + nav.cushionR * 0.55) : new THREE.Vector3(nav.cushion.x + 0.8, nav.f, nav.cushion.z + 0.5);
    this.yaw = 0.4; this.alt = 0; // height above the floor (perched / flying)
    this.surface = 'floor';
    this.plan = [{ type: 'pose', pose: 'sit', dur: 2.5, look: 'eye' }];
    this.activity = 'arrive'; this.cool = {}; this.t = 0; this.taps = [];
    this.speed = 0; this.carry = null;
    this.lookAt = null; this.lookUntil = 0;
    // spade at the tail tip
    if (opts.tip) this.spade = opts.tip();
    else {
      this.spade = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 4), DRAGON_SPEC.tail.material.clone());
      this.spade.material.vertexColors = false; this.spade.material.color.set('#1f6a5a');
      this.spade.scale.set(1.3, 1, 0.35); this.spade.castShadow = true;
    }
    this.rig.group.add(new THREE.Object3D());
    this.rig.cur = { ...this.poses.sit };
    this._place();
  }

  get eye() { return this.world.engine.view.eye; }
  get night() { return this.world.night; }
  relayout(nav) { this.nav = nav; this.rig.tailObstacles = nav.obstacles; this.plan = []; this.surface = 'floor'; this.alt = 0; this._clamp(); this._place(); }
  pickCenter() { return this.rig.pickCenter(_v2); }
  /** the last wingbeats kick up a little ring of dust where it touches down */
  _landDust() {
    const w = this.world; if (!w.puffs) return;
    const y = this.nav.f + this.alt + 0.05, n = this.alt < 0.05 ? 9 : 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5, sp = 0.9 + Math.random() * 0.6;
      w.puffs.spawn(_v.set(this.pos.x + Math.cos(a) * 0.35, y, this.pos.z + Math.sin(a) * 0.35), _v2.set(Math.cos(a) * sp, 0.15 + Math.random() * 0.2, Math.sin(a) * sp),
        { life: 1.1 + Math.random() * 0.5, size: 0.22, grow: 0.9, color: w.dustColor || '#d8ccc0', alpha: 0.22, drag: 2.5 });
    }
  }

  _place() { this.rig.group.position.set(this.pos.x, this.nav.f + this.alt, this.pos.z); this.rig.group.rotation.y = this.yaw; }
  _clamp() { const b = this.nav.bounds; this.pos.x = THREE.MathUtils.clamp(this.pos.x, b.minX, b.maxX); this.pos.z = THREE.MathUtils.clamp(this.pos.z, b.minZ, b.maxZ); }
  _mouth() { return this.rig.mouth.getWorldPosition(new THREE.Vector3()); }
  _headDir() { const q = new THREE.Quaternion(); this.rig.head.getWorldQuaternion(q); return new THREE.Vector3(0, 0, 1).applyQuaternion(q); }
  _voice(kind) {
    const a = this.world.audio;
    if (this.opts.voices?.[kind]) { a?.voice(this.opts.voices[kind]); return; }
    if (kind === 'chirp') a?.voice({ base: 620, slide: 1.5, dur: 0.14, count: 2, gain: 0.04 });
    else if (kind === 'rumble') a?.voice({ base: 110, slide: 0.8, dur: 0.6, gain: 0.06, type: 'sawtooth' });
    else if (kind === 'hic') a?.voice({ base: 900, slide: 2, dur: 0.08, gain: 0.05 });
  }

  randomPoint(front = false) {
    const b = this.nav.bounds;
    for (let i = 0; i < 20; i++) {
      const x = b.minX + Math.random() * (b.maxX - b.minX), z = front ? -1.3 - Math.random() * 4 : b.minZ + Math.random() * (b.maxZ - b.minZ);
      if (this.nav.obstacles.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + 0.3)) return new THREE.Vector3(x, this.nav.f, z);
    }
    return new THREE.Vector3(0, this.nav.f, -4);
  }

  /** get down to the floor first if perched */
  _down(to) {
    if (this.alt < 0.05) return [];
    const land = to || this.randomPoint(true);
    return [{ type: 'fly', to: land, alt: 0 }];
  }

  _choose() {
    const w = this.world, T = this.traits, t = this.t, cd = (k) => (this.cool[k] || 0) < t;
    const opts = [];
    const shiny = w.items.find((i) => i.landed && !i.held && !i.food);
    const chili = w.items.find((i) => i.landed && !i.held && i.food);
    if (shiny) opts.push(['collect', 1.2 + T.greed]);
    if (chili) opts.push(['eat', 0.8 + this.hunger * 1.4]);
    if (w.fire < 0.35) opts.push(['relight', 1.5]);
    if (this.night > 0.55) opts.push(['sleep', 2.2]);
    else if (this.energy < 0.2) opts.push(['nap', 1.2]);
    if (cd('glass')) opts.push(['glass', 0.3 + T.curiosity * 0.4 + this.trust * 0.5]);
    if (cd('perch') && this.night < 0.6) opts.push(['perch', 0.35 + T.boldness * 0.3]);
    if (cd('yarn')) opts.push(['yarn', 0.25 + T.playfulness * 0.5]);
    if (cd('warm')) opts.push(['warm', 0.45]);
    if (cd('hoard')) opts.push(['admire', 0.3 + T.greed * 0.3]);
    if (w.snowU && cd('snowwatch') && this.night < 0.8) opts.push(['snowwatch', 0.3 + T.curiosity * 0.3]); // Cinder: watch the snow from the beam under the window
    if (w.places?.door && w.flies && this.night > 0.4 && this.energy > 0.3 && cd('fireflies')) opts.push(['fireflies', 0.5 + T.playfulness * 0.6]); // Pip: leap at fireflies after dark
    if (w.mouse && cd('mousehole') && this.night < 0.8 && (w.mouse.state !== 'in' || Math.random() < 0.3)) opts.push(['mousehole', 0.25 + T.curiosity * 0.4]); // Cinder: stake out the mouse hole (it never works)
    if (w._rain?.k > 0.5 && w.places?.door && cd('rainwatch')) opts.push(['rainwatch', 3]);
    if (w._deer?.on && w.places?.door && cd('deerwatch')) opts.push(['deerwatch', 4]); // Pip: a fawn is passing outside, go and look // Pip: watch a shower from the doorway
    if (w.places?.pond && w.lapRipple && cd('drink')) opts.push(['drink', 0.3 + this.hunger * 0.4]); /* Pip: a drink from the pond */
    opts.push(['explore', 0.55]);
    const scored = opts.map(([k, s]) => [k, s * (0.5 + Math.random())]).sort((a, b) => b[1] - a[1]);
    this.start(scored[0][0]);
  }

  start(kind) {
    const n = this.nav, t = this.t, w = this.world;
    this.activity = kind;
    const Pn = [];
    if (kind === 'fireflies') {
      this.cool.fireflies = t + 60 + Math.random() * 60;
      Pn.push(...this._down());
      for (let i = 0; i < 3; i++) {
        const to = this.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 2));
        const p = this.randomPoint(); to.lerp(p, 0.3); to.y = n.f;
        Pn.push({ type: 'walk', to }, { type: 'pose', pose: 'stand', dur: 0.8 + Math.random(), look: 'around' }, { type: 'pose', pose: 'crouch', dur: 0.35 }, { type: 'hop', alt: 0, h: 0.6 + Math.random() * 0.3, dur: 0.6 });
      }
      Pn.push({ type: 'pose', pose: 'sit', dur: 3, look: 'eye' });
    } else if (kind === 'mousehole') {
      this.cool.mousehole = t + 150 + Math.random() * 90;
      const h = w.mouse.door, spot = new THREE.Vector3(h.x - 0.2, n.f, h.z + 1.25);
      Pn.push(...this._down(), { type: 'walk', to: spot }, { type: 'face', target: new THREE.Vector3(h.x, n.f, h.z) },
        { type: 'pose', pose: 'crouch', dur: 9 + Math.random() * 6, look: 'none' }, { type: 'pose', pose: 'pounce', dur: 0.35, look: 'none' }, { type: 'pose', pose: 'crouch', dur: 0.6, look: 'none' },
        { type: 'pose', pose: 'sit', dur: 2.5, look: 'eye' });
    } else if (kind === 'rainwatch' || kind === 'deerwatch') {
      this.cool[kind] = t + 90;
      const d = w.places.door, spot = new THREE.Vector3(d.x + (Math.random() - 0.5) * 0.6, n.f, d.z + 2.4);
      Pn.push(...this._down(), { type: 'walk', to: spot }, { type: 'face', target: new THREE.Vector3(d.x, n.f + 1, d.z) }, { type: 'pose', pose: 'sit', dur: 18 + Math.random() * 12, look: 'none' });
    } else if (kind === 'drink') {
      this.cool.drink = t + 120 + Math.random() * 80;
      const P = w.places, a = -Math.PI / 2 + (Math.random() - 0.5) * 1.6; /* on the near side of the pond, facing in */
      const spot = new THREE.Vector3(P.pond.x + Math.cos(a) * (P.pondR + 0.5), n.f, P.pond.z - Math.sin(a) * (P.pondR + 0.5));
      Pn.push(...this._down(), { type: 'walk', to: spot }, { type: 'face', target: new THREE.Vector3(P.pond.x, n.f, P.pond.z) },
        { type: 'pose', pose: 'crouch', dur: 4 + Math.random() * 3, look: 'none', drink: true }, { type: 'pose', pose: 'sit', dur: 2, look: 'eye' });
    } else if (kind === 'explore') {
      const to = this.randomPoint();
      const r = Math.random(), idle = [];
      if (r < 0.18 && this.poses.stretch) idle.push({ type: 'pose', pose: 'stretch', dur: 2.2, look: 'none' }, { type: 'pose', pose: 'stand', dur: 0.6 });
      const sit = Math.random() < 0.6;
      // like a dog settling: sometimes turn round in a little circle before sitting down
      const circle = sit && Math.random() < 0.3 ? [1, 2, 3].map(() => ({ type: 'face', turn: 2.1 })) : [];
      Pn.push(...this._down(), ...idle, { type: 'walk', to }, ...circle, { type: 'pose', pose: sit ? 'sit' : 'stand', dur: 2 + Math.random() * 4 + (circle.length ? 3 : 0), look: Math.random() < 0.6 ? 'eye' : 'around' });
      if (r > 0.6 && r <= 0.76 && this.poses.bask) Pn.push({ type: 'pose', pose: 'bask', dur: 4 + Math.random() * 3, look: 'none' }, { type: 'pose', pose: 'sit', dur: 1 });
      if (r > 0.82 && this.poses.yawn) Pn.push({ type: 'pose', pose: 'yawn', dur: 1.8, look: 'none' }, { type: 'pose', pose: 'sit', dur: 1.5 });
    } else if (kind === 'warm') {
      this.cool.warm = t + 60;
      Pn.push(...this._down(), { type: 'walk', to: n.hearthFront.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0, 0.3)) }, { type: 'face', target: w.firePos }, { type: 'pose', pose: 'sit', dur: 6 + Math.random() * 6, look: 'fire' });
    } else if (kind === 'relight') {
      Pn.push(...this._down(), { type: 'walk', to: n.hearthFront.clone() }, { type: 'face', target: w.firePos }, { type: 'pose', pose: 'crouch', dur: 0.8, look: 'fire' }, { type: 'breathe', target: w.firePos, relight: true }, { type: 'pose', pose: 'proud', dur: 3, look: 'eye' });
    } else if (kind === 'glass') {
      this.cool.glass = t + 55 + Math.random() * 50;
      const x = THREE.MathUtils.clamp(this.eye.x * 0.3 + (Math.random() - 0.5) * 2, n.bounds.minX + 0.3, n.bounds.maxX - 0.3);
      Pn.push(...this._down(), { type: 'walk', to: new THREE.Vector3(x, n.f, -1.0) }, { type: 'face', yaw: 0 }, { type: 'pose', pose: 'glass', dur: 7 + Math.random() * 5 + this.trust * 5, look: 'eye', glass: true });
    } else if (kind === 'snowwatch') {
      this.cool.snowwatch = t + 120 + Math.random() * 60;
      const b = n.beam[n.beam.length - 1], win = w.places.window;
      Pn.push({ type: 'pose', pose: 'crouch', dur: 0.5 }, { type: 'fly', to: new THREE.Vector3(b.x, n.f, b.z), alt: b.y - n.f }, { type: 'face', target: new THREE.Vector3(win.x, n.f, win.z) }, { type: 'pose', pose: 'sit', dur: 12 + Math.random() * 10, look: 'none' }, { type: 'face', yaw: 0 }, { type: 'pose', pose: 'sit', dur: 3, look: 'eye' });
    } else if (kind === 'perch') {
      this.cool.perch = t + 70 + Math.random() * 60;
      const b = n.beam[Math.floor(Math.random() * n.beam.length)];
      Pn.push({ type: 'pose', pose: 'crouch', dur: 0.5 }, { type: 'fly', to: new THREE.Vector3(b.x, n.f, b.z), alt: b.y - n.f }, { type: 'face', yaw: 0 }, { type: 'pose', pose: 'sit', dur: 8 + Math.random() * 8, look: 'eye' });
    } else if (kind === 'yarn') {
      this.cool.yarn = t + 45;
      Pn.push(...this._down(), { type: 'walk', to: this._yarnApproach() }, { type: 'kick', n: 2 + Math.floor(Math.random() * 3) });
    } else if (kind === 'admire') {
      this.cool.hoard = t + 80;
      Pn.push(...this._down(n.hoardEdge.clone()), { type: 'walk', to: n.hoardEdge.clone() }, { type: 'fly', to: new THREE.Vector3(n.hoardTop.x, n.f, n.hoardTop.z), alt: n.hoardTop.y - n.f, short: true }, { type: 'face', yaw: -0.3 }, { type: 'pose', pose: 'proud', dur: 5, look: 'eye' });
    } else if (kind === 'collect') {
      const it = w.items.find((i) => i.landed && !i.held && !i.food);
      if (!it) return this.start('explore');
      this.target = it;
      Pn.push(...this._down(it.pos.clone()), { type: 'walk', to: it.pos.clone(), speed: 2.2 }, { type: 'pickup' }, { type: 'walk', to: n.hoardEdge.clone() }, { type: 'fly', to: new THREE.Vector3(n.hoardTop.x, n.f, n.hoardTop.z), alt: n.hoardTop.y - n.f, short: true }, { type: 'stash' }, { type: 'pose', pose: 'proud', dur: 3, look: 'eye' });
    } else if (kind === 'eat') {
      const it = w.items.find((i) => i.landed && !i.held && i.food);
      if (!it) return this.start('explore');
      this.target = it;
      Pn.push(...this._down(it.pos.clone()), { type: 'walk', to: it.pos.clone(), speed: 2.2 }, { type: 'pickup' }, { type: 'eat' }, { type: 'hiccup', n: 2 + Math.floor(Math.random() * 3) });
    } else if (kind === 'sleep') {
      Pn.push(...this._down(n.hoardEdge.clone()), { type: 'walk', to: n.hoardEdge.clone() }, { type: 'fly', to: new THREE.Vector3(n.hoardTop.x, n.f, n.hoardTop.z), alt: n.hoardTop.y - n.f, short: true }, { type: 'sleep' });
    } else if (kind === 'nap') {
      if (n.cushionR) {
        // a cushion with sides (Pip's teacup): walk up to the rim, then flutter in over it
        const a = Math.atan2(this.pos.z - n.cushion.z, this.pos.x - n.cushion.x);
        const edge = new THREE.Vector3(n.cushion.x + Math.cos(a) * n.cushionR, n.f, n.cushion.z + Math.sin(a) * n.cushionR);
        Pn.push(...this._down(edge.clone()), { type: 'walk', to: edge }, { type: 'face', target: n.cushion.clone() }, { type: 'fly', to: new THREE.Vector3(n.cushion.x, n.f, n.cushion.z), alt: n.cushion.y - n.f, short: true }, { type: 'sleep', nap: true });
      } else Pn.push(...this._down(), { type: 'walk', to: new THREE.Vector3(n.cushion.x, n.f, n.cushion.z) }, { type: 'hop', alt: n.cushion.y - n.f }, { type: 'sleep', nap: true });
    } else if (kind === 'follow') {
      Pn.push(...this._down(), { type: 'follow' });
    }
    this.plan = Pn;
  }

  _yarnApproach() {
    const Y = this.world.yarn.pos, n = this.nav;
    const aim = _v.set(-Y.x * 0.4 + (Math.random() - 0.5) * 2, 0, -5 - Y.z).normalize();
    const p = new THREE.Vector3(Y.x - aim.x * 0.8, n.f, Y.z - aim.z * 0.8);
    this.pos.y = n.f;
    p.x = THREE.MathUtils.clamp(p.x, n.bounds.minX, n.bounds.maxX); p.z = THREE.MathUtils.clamp(p.z, n.bounds.minZ, n.bounds.maxZ);
    return p;
  }

  /* ---------------------------------------------------------------- events */
  _interruptible() { const s = this.plan[0]; if (!s) return true; if (this.alt > 0.05 && s.type !== 'pose' && s.type !== 'sleep') return false; return ['walk', 'pose', 'follow', 'kick', 'sleep'].includes(s.type); }
  _glance(p, dur) { this.lookAt = p.clone ? p.clone() : p; this.lookUntil = this.t + dur; }
  _glanceSoft(p) { if (this.lookUntil < this.t) this.lookAt = p; }

  onTap(p) {
    if (this.plan[0]?.type === 'sleep') { this.plan[0].stir = 2; this.world.smoke(this._mouth(), 3); return; }
    this._glance(p, 2);
    this.taps.push(this.t); this.taps = this.taps.filter((x) => x > this.t - 5);
    if (p.distanceTo(this.rig.group.position) < 3 && this.alt < 0.05 && this._interruptible()) {
      this.plan.unshift({ type: 'hop', alt: 0, h: 0.3, dur: 0.4 });
      if (this.traits.boldness < 0.5) this.world.smoke(this._mouth(), 2);
    }
    if (this.taps.length >= 3 && this._interruptible() && this.activity !== 'glass') { this.taps = []; this.start('glass'); }
  }

  onPoked() {
    this.trust = Math.min(1, this.trust + 0.03);
    this._voice('chirp');
    if (this.plan[0]?.type === 'sleep') { this.plan[0].stir = 3; this.world.smoke(this._mouth(), 4); return; }
    this._glance(this.eye, 3);
    if (this._interruptible()) this.plan.unshift({ type: 'puff' });
  }

  notice(p, kind) {
    this._glance(p, 2.5);
    if (kind === 'yarn' && this._interruptible() && Math.random() < 0.4 + this.traits.playfulness * 0.5) setTimeout(() => { if (this._interruptible()) this.start('yarn'); }, 600);
  }
  greet() { if (this._interruptible()) this.start('glass'); }
  onFocus() { this._glance(this.eye, 30); }
  onUnfocus() { this.lookUntil = this.t + 1; }

  /* ---------------------------------------------------------------- frame */
  update(dt, t) {
    this.t = t;
    const w = this.world, n = this.nav;
    // inner fire: embers glow between the scales while breathing flame and when basking by the hearth, then cool slowly
    if (this._heat) {
      const s0 = this.plan[0];
      const want = s0?.type === 'breathe' ? 1 : s0?.type === 'sleep' ? 0.1 + 0.08 * Math.sin(this.rig.breath || 0) : this.activity === 'warm' && s0?.type === 'pose' && s0.pose === 'sit' ? 0.35 * Math.min(1, (w.fire || 0) * 1.3) : 0;
      const H = this._heat; H.value += (want - H.value) * Math.min(1, dt * (want > H.value ? 1.5 : 0.12));
    }
    this.hunger = Math.min(1, this.hunger + dt / 900);
    if (this.activity !== 'sleep' && this.activity !== 'nap') this.energy = Math.max(0, this.energy - dt / 1300);

    if (w.finger.active && w.finger.since > 0.3 && this.activity !== 'follow' && this.plan[0]?.type !== 'sleep' && this._interruptible() && this.alt < 0.05) {
      if (this.traits.boldness + this.trust > 0.45) this.start('follow'); else this._glance(w.finger.pos, 0.5);
    } else if (w.finger.active && this.plan[0]?.type === 'sleep') this.plan[0].stir = Math.max(this.plan[0].stir || 0, 0.5);
    if (this._interruptible() && !['collect', 'eat', 'sleep', 'follow', 'relight'].includes(this.activity)) {
      if (w.items.some((i) => i.landed && !i.held) && Math.random() < dt * 0.8) this._choose();
      else if (w.fire < 0.3 && Math.random() < dt * 0.2) this.start('relight');
    }

    if (!this.plan.length) this._choose();
    const s = this.plan[0];
    let done = false, gait = 'none', amp = 0;
    this.rig.flap = Math.max(0, (this.rig.flap || 0) - dt * 2);

    switch (s.type) {
      case 'walk': {
        s.age = (s.age || 0) + dt;
        const dx = s.to.x - this.pos.x, dz = s.to.z - this.pos.z, dist = Math.hypot(dx, dz);
        /* stop when there, or when pinned in place (a target just past a wall or the glass would otherwise mean walking on the spot) */
        if (s.px !== undefined && Math.hypot(this.pos.x - s.px, this.pos.z - s.pz) < dt * 0.05) s.stuck = (s.stuck || 0) + dt; else s.stuck = 0;
        s.px = this.pos.x; s.pz = this.pos.z;
        if (dist < 0.1 || s.age > 12 || s.stuck > 0.6) { done = true; this.speed = 0; break; }
        let ux = dx / dist, uz = dz / dist;
        // walk around the toy too, unless we're going to play with it
        const toy = this.world.yarn, avoid = toy && this.activity !== 'yarn' && toy.pos.y < n.f + 0.8 ? [...n.obstacles, { x: toy.pos.x, z: toy.pos.z, r: 0.25 }] : n.obstacles;
        for (const o of avoid) {
          const ox = this.pos.x - o.x, oz = this.pos.z - o.z, od = Math.hypot(ox, oz), reach = o.r + 0.6;
          if (od < reach && od > 1e-3) { const k = (reach - od) / reach, side = Math.sign(ox * uz - oz * ux) || 1; ux += ox / od * k * 1.2 - oz / od * side * k * 1.4; uz += oz / od * k * 1.2 + ox / od * side * k * 1.4; }
        }
        const want = Math.atan2(ux, uz);
        let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        // ease into the new heading instead of swinging round at a fixed rate
        this.yaw += THREE.MathUtils.clamp(dy * (1 - Math.exp(-dt * 6)), -dt * 4, dt * 4);
        const spT = (s.speed || 1.3) * Math.max(0, Math.cos(dy)) * Math.min(1, dist / 0.6 + 0.25);
        // build up speed over a few strides, settle quicker when stopping
        if (s.v === undefined) s.v = this.t - (this._walkT ?? -9) < 0.25 ? this._walkV || 0 : 0;
        s.v += (spT - s.v) * (1 - Math.exp(-dt * (spT > s.v ? 2.6 : 6)));
        const sp = s.v; this._walkV = sp; this._walkT = this.t;
        this.speed = sp;
        this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt;
        this._clamp();
        if (this.alt < 0.05) pushOut(this.pos, 0.3, n.obstacles, s.to);
        this.rig.setPose(this.poses.stand);
        gait = 'trot'; amp = Math.min(1, sp / 1.1);
        this._lookIdle();
        break;
      }
      case 'face': {
        if (s.turn != null && s.yaw == null) s.yaw = this.yaw + s.turn; // relative turn, resolved when the step starts
        const want = s.target ? Math.atan2(s.target.x - this.pos.x, s.target.z - this.pos.z) : s.yaw;
        let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += THREE.MathUtils.clamp(dy, -dt * 3.5, dt * 3.5);
        if (Math.abs(dy) < 0.05) done = true;
        if (this.alt < 0.05) { gait = 'trot'; amp = Math.min(0.4, Math.abs(dy)); }
        this.rig.setPose(this.alt > 0.05 ? this.poses.sit : this.poses.stand);
        break;
      }
      case 'pose': {
        s.el = (s.el || 0) + dt;
        this.rig.setPose(this.poses[s.pose]);
        if (s.pose === 'bask') this.rig.target = { ...this.poses.bask, wing: 0.55 + 0.4 * Math.sin(s.el * 1.4) };
        if (s.look === 'eye') this._glanceSoft(this.eye);
        else if (s.look === 'fire') this._glanceSoft(w.firePos);
        else if (s.look === 'around') { if (!s.lt || s.lt < s.el) { s.lt = s.el + 1.5 + Math.random() * 2; s.lp = this.pos.clone().add(_v.set((Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6)); } this._glanceSoft(s.lp); }
        else this._lookIdle();
        if (s.drink) { /* head down to the water, lapping: each lap sends a ring out */
          this.rig.target = { ...this.poses.crouch, pitch: -0.3, headPitch: -0.6 + Math.sin(s.el * 11) * 0.08, neckPitch: -0.35, jaw: Math.max(0, Math.sin(s.el * 11)) * 0.3 }; this.lookAt = null;
          s.lap = (s.lap || 0) + dt;
          if (s.el > 0.6 && s.lap > 0.6) { s.lap = 0; const m = this._mouth(); w.lapRipple?.(m.x, m.z); }
        }
        if (s.glass) {
          this.rig.target = { ...this.poses.glass, headRoll: Math.sin(s.el * 0.6) * 0.2, jaw: s.fogT > s.el - 0.6 ? 0.5 : 0 };
          // breathe on the glass: a fog patch you can wipe away
          if (!s.fogT || s.el - s.fogT > 2.4) {
            s.fogT = s.el;
            const m = this._mouth();
            w.glass.fogAt(m.x, m.y + 0.15, 0.75 + Math.random() * 0.3, 0.9);
            w.puffs.spawn(m, _v.set(0, 0.1, 0.4), { life: 1, size: 0.2, grow: 0.8, color: '#e8e0d8', alpha: 0.25 });
          }
          if (!s.pressed && s.el > 0.8) { s.pressed = true; const h = this.rig.limbs.fl.end.getWorldPosition(_v); w.glass.tap(h.x, h.y, w.time, 0.35); }
          this.trust = Math.min(1, this.trust + dt * 0.002);
        }
        if (s.pose === 'sit' && s.look === 'fire' && Math.random() < dt * 0.2) w.smoke(this._mouth(), 1);
        if (s.el > s.dur) done = true;
        break;
      }
      case 'hop': {
        s.el = (s.el || 0) + dt;
        const dur = s.dur || 0.5;
        if (s.from === undefined) s.from = this.alt;
        const k = Math.min(1, s.el / dur);
        this.alt = s.from + (s.alt - s.from) * k + Math.sin(k * P) * (s.h || 0.4);
        this.rig.setPose(k < 0.5 ? this.poses.pounce : this.poses.land);
        this.rig.flap = 0.6; this.rig.flapPhase = (this.rig.flapPhase || 0) + dt * 18;
        if (k >= 1) { done = true; this.alt = s.alt; }
        break;
      }
      case 'fly': {
        if (!s.from) {
          s.from = new THREE.Vector3(this.pos.x, this.alt, this.pos.z); s.el = 0;
          const d = Math.hypot(s.to.x - s.from.x, s.to.z - s.from.z) + Math.abs(s.alt - this.alt);
          s.dur = s.short ? 0.9 : THREE.MathUtils.clamp(0.8 + d * 0.32, 1.0, 3.2);
          s.yawTo = d > 0.3 ? Math.atan2(s.to.x - s.from.x, s.to.z - s.from.z) : this.yaw;
          this.surface = 'air'; this._voice('chirp');
        }
        // a quick crouch before springing up (anticipation), only when taking off from a surface
        if (s.from.y < 0.05 && (s.crouch ?? 0) < 0.16) {
          s.crouch = (s.crouch || 0) + dt;
          this.rig.setPose(this.poses.crouch || this.poses.pounce); this.rig.flap = 0.3; this.rig.flapPhase = (this.rig.flapPhase || 0) + dt * 8;
          break;
        }
        s.el += dt;
        const k = Math.min(1, s.el / s.dur), e = k * k * (3 - 2 * k);
        this.pos.x = s.from.x + (s.to.x - s.from.x) * e; this.pos.z = s.from.z + (s.to.z - s.from.z) * e;
        const arc = Math.sin(k * P) * (s.short ? 0.7 : 1.2);
        const prevAlt = this.alt;
        // each downstroke lifts the body a little; strong beats to climb, a glide at the top, a flare to land
        const beat = (1.3 - 0.6 * Math.sin(k * P)) * (k > 0.8 ? 1.35 : 1);
        this.alt = s.from.y + (s.alt - s.from.y) * e + arc + Math.sin(this.rig.flapPhase || 0) * 0.03 * (1 - k * k);
        const climb = THREE.MathUtils.clamp((this.alt - prevAlt) / Math.max(dt, 1e-3) * 0.12, -0.3, 0.35);
        const flare = k > 0.78 ? (k - 0.78) * 1.6 : 0;
        const base = k > 0.85 ? this.poses.land : this.poses.fly;
        this.rig.setPose({ ...base, pitch: (base.pitch || 0) + climb + flare });
        let dy = s.yawTo - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.yaw += THREE.MathUtils.clamp(dy, -dt * 5, dt * 5);
        this.rig.flap = 1; this.rig.flapPhase = (this.rig.flapPhase || 0) + dt * 15 * beat;
        if (Math.random() < dt * 4) w.audio?.whoosh({ freq: 300, dur: 0.25, gain: 0.04 });
        this._lookIdle();
        if (k >= 1) { done = true; this.alt = s.alt; this.surface = this.alt > 0.05 ? 'perch' : 'floor'; if (this.alt < 0.05) haptic(5); this._landDust(); if (!s.short || this.alt < 0.05) this.plan.splice(1, 0, { type: 'pose', pose: 'land', dur: 0.28 }); }
        break;
      }
      case 'breathe': {
        s.el = (s.el || 0) + dt;
        this.rig.setPose(this.poses.breathe);
        if (s.target) this._glanceSoft(s.target);
        if (s.el > 0.35 && s.el < 1.6 && Math.random() < dt * 14) w.breathe(this._mouth(), this._headDir(), 0.35);
        if (s.el > 1.6) { done = true; if (s.relight) w.relight(); this._voice('rumble'); }
        break;
      }
      case 'puff': {
        // a happy little smoke ring + spark
        s.el = (s.el || 0) + dt;
        this.rig.setPose({ ...this.poses[this.alt > 0.05 ? 'sit' : 'stand'], jaw: 0.6, wing: 0.6 });
        if (!s.did && s.el > 0.3) { s.did = true; if (w.smokeRing) { w.smokeRing(this._mouth(), this._headDir()); w.smoke(this._mouth(), 1); } else w.smoke(this._mouth(), 4); w.sparks.spawn(this._mouth(), this._headDir().multiplyScalar(1.5), { life: 0.6, size: 0.2, color: '#ffb040', alpha: 0.8, drag: 2 }); }
        if (s.el > 0.9) done = true;
        break;
      }
      case 'snapAt': {
        // a moth flutters too close: a quick lunge and clap of the jaws (always misses)
        s.el = (s.el || 0) + dt;
        const base = this.poses[this.alt > 0.05 ? 'sit' : 'stand'];
        const k = s.el < 0.25 ? s.el / 0.25 : Math.max(0, 1 - (s.el - 0.25) / 0.4);
        this.rig.setPose({ ...base, jaw: s.el < 0.22 ? 0.9 : 0.05, headPitch: (base.headPitch || 0) + 0.35 * k, neckPitch: (base.neckPitch || 0) - 0.25 * k });
        if (s.target) { this.lookAt = s.target; this.lookUntil = this.t + 0.5; }
        if (!s.did && s.el > 0.22) { s.did = true; w.audio?.tap?.(260); }
        if (s.el > 0.8) done = true;
        break;
      }
      case 'sneeze': {
        // coin dust tickles: head lifts with a few hitching breaths... then snaps down in a sneeze of sparks and smoke
        s.el = (s.el || 0) + dt;
        const base = this.poses[this.alt > 0.05 ? 'sit' : 'stand'];
        if (s.el < 0.9) this.rig.setPose({ ...base, headPitch: (base.headPitch || 0) + 0.45 * Math.min(1, s.el / 0.6), jaw: 0.35 * Math.min(1, s.el / 0.6), eyesOpen: 0.25 });
        else this.rig.setPose({ ...base, headPitch: (base.headPitch || 0) - 0.5, jaw: 0.2, eyesOpen: 0 });
        if (!s.hic && s.el > 0.35) { s.hic = true; this._voice('hic'); }
        if (!s.did && s.el > 0.9) { s.did = true; const m = this._mouth(), d = this._headDir();
          for (let i = 0; i < 14; i++) w.sparks.spawn(m, _v.copy(d).multiplyScalar(1.2 + Math.random() * 1.5).add(_v2.set((Math.random() - 0.5) * 1.2, Math.random() * 0.6, (Math.random() - 0.5) * 1.2)), { life: 0.5 + Math.random() * 0.4, size: 0.07, color: w.sneezeColor || '#ffc060', alpha: 1, drag: 1.5 });
          w.smoke(m, 3); w.audio?.whoosh({ freq: 1400, dur: 0.25, gain: 0.08 }); if (w.mouse && w.mouse.state !== 'in' && w.mouse.state !== 'flee' && w.mouse.state !== 'home') w.mouse.state = 'flee'; if (w._candleGust !== undefined) w._candleGust = 0.6; }
        if (s.el > 1.6) done = true;
        break;
      }
      case 'pickup': {
        const it = this.target;
        s.el = (s.el || 0) + dt;
        this.rig.setPose({ ...this.poses.stand, neckPitch: -0.2, headPitch: -0.7, jaw: s.el < 0.4 ? 0.8 : 0.2 });
        if (!it || !w.items.includes(it) || it.held) { done = true; this.plan = []; break; }
        if (s.el > 0.45) {
          it.held = true; this.carry = it;
          this.rig.mouth.add(it.mesh); it.mesh.position.set(0, 0, 0.02); it.mesh.rotation.set(0, 0, 0);
          it.mesh.scale.setScalar(1 / this.spec.scale);
          done = true; this._voice('chirp');
        }
        break;
      }
      case 'stash': {
        s.el = (s.el || 0) + dt;
        this.rig.setPose({ ...this.poses.stand, neckPitch: -0.1, headPitch: -0.6, jaw: s.el > 0.4 ? 0.7 : 0.2 });
        if (s.el > 0.6) {
          done = true;
          if (this.carry) { w.removeItem(this.carry); this.carry = null; w.addToHoard(); this.trust = Math.min(1, this.trust + 0.03); }
          for (let i = 0; i < 12; i++) w.sparks.spawn(this._mouth(), _v.set((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2), { life: 0.8, size: 0.08, color: '#ffe08a', alpha: 1, drag: 1.5 });
          w.audio?.chime({ gain: 0.04 });
        }
        break;
      }
      case 'eat': {
        s.el = (s.el || 0) + dt;
        this.rig.setPose({ ...this.poses.eat, jaw: Math.max(0, Math.sin(s.el * 9)) * 0.7 });
        if (this.carry) this.carry.mesh.scale.setScalar(Math.max(0.2, 1 - s.el / 4) / this.spec.scale);
        if (s.el > 4) { done = true; if (this.carry) { w.removeItem(this.carry); this.carry = null; } this.hunger = Math.max(0, this.hunger - 0.4); this.trust = Math.min(1, this.trust + 0.04); }
        break;
      }
      case 'hiccup': {
        s.el = (s.el || 0) + dt;
        this.rig.setPose(this.poses.sit);
        this._glanceSoft(this.eye);
        if (!s.next) s.next = 0.6;
        if (s.el > s.next) {
          s.next = s.el + 0.9 + Math.random() * 0.8; s.n--;
          this.rig.cur.squash = 1.12; this.rig.cur.headPitch -= 0.4;
          const up = this._headDir().add(new THREE.Vector3(0, 0.8, 0)).normalize();
          w.breathe(this._mouth(), up, 0.45);
          this._voice('hic');
          if (s.n <= 0) done = true;
        }
        break;
      }
      case 'kick': {
        const Y = w.yarn;
        s.el = (s.el || 0) + dt;
        s.phase = s.phase || 'aim';
        if (s.phase === 'aim') {
          const dx = Y.pos.x - this.pos.x, dz = Y.pos.z - this.pos.z;
          if (Math.hypot(dx, dz) > 1.4) { this.plan.unshift({ type: 'walk', to: this._yarnApproach(), speed: 2.0 }); break; }
          let dy = Math.atan2(dx, dz) - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          this.yaw += THREE.MathUtils.clamp(dy, -dt * 5, dt * 5);
          this.rig.setPose({ ...this.poses.crouch, tailSide: Math.sin(s.el * 12) * 0.6 });
          this._glanceSoft(Y.pos);
          if (Math.abs(dy) < 0.15 && s.el > 0.6) { s.phase = 'pounce'; s.el = 0; }
        } else if (s.phase === 'pounce') {
          this.rig.setPose(this.poses.pounce); this.rig.flap = 0.5; this.rig.flapPhase = (this.rig.flapPhase || 0) + dt * 16;
          const k = Math.min(1, s.el / 0.32);
          this.pos.x += Math.sin(this.yaw) * dt * 1.8; this.pos.z += Math.cos(this.yaw) * dt * 1.8; this._clamp();
          this.alt = Math.sin(k * P) * 0.3;
          if (k >= 1) {
            this.alt = 0;
            if (Math.hypot(Y.pos.x - this.pos.x, Y.pos.z - this.pos.z) < 1.1) w.kickYarn(_v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), 2 + Math.random() * 2);
            s.n--; s.phase = 'watch'; s.el = 0;
          }
        } else {
          this.rig.setPose(this.poses.stand); this._glanceSoft(Y.pos);
          if (s.el > 0.8) { if (s.n <= 0) done = true; else { s.phase = 'aim'; s.el = 0; } }
        }
        break;
      }
      case 'sleep': {
        s.el = (s.el || 0) + dt;
        this.rig.setPose(this.poses.sleep);
        this.energy = Math.min(1, this.energy + dt / (s.nap ? 120 : 240));
        if (s.stir > 0) { s.stir -= dt; this.rig.target = { ...this.poses.sleep, headPitch: 0.1, headYaw: 0.5, eyesOpen: 0.35 }; this._glanceSoft(this.eye); }
        else {
          this.lookAt = null;
          /* dreaming: every so often a little twitch runs through it (a paw paddles, the head flicks, the wings shiver) */
          if (!s.dream && Math.random() < dt * 0.06) s.dream = { el: 0, kind: Math.floor(Math.random() * 3) };
          if (s.dream) {
            const D = s.dream; D.el += dt; const k = Math.sin(Math.min(1, D.el / 1.6) * Math.PI);
            const P = this.poses.sleep;
            if (D.kind === 0) this.rig.target = { ...P, fE: P.fE + Math.sin(D.el * 14) * 0.35 * k };
            else if (D.kind === 1) this.rig.target = { ...P, headYaw: P.headYaw + Math.sin(D.el * 9) * 0.12 * k, eyesOpen: 0.08 * k };
            else this.rig.target = { ...P, wing: P.wing + (0.2 + Math.sin(D.el * 20) * 0.08) * k };
            if (D.el > 1.6) s.dream = null;
          }
        }
        if (Math.random() < dt * 0.35) w.smoke(this._mouth(), 1);
        const wake = s.nap ? this.energy > 0.9 || this.night > 0.6 : (this.night < 0.35 && this.energy > 0.5);
        if (wake) { done = true; this.plan.push({ type: 'pose', pose: 'proud', dur: 1.5, look: 'eye' }, { type: 'puff' }); this._voice('rumble'); }
        break;
      }
      case 'follow': {
        const F = w.finger;
        s.el = (s.el || 0) + dt;
        if (!F.active) { s.gone = (s.gone || 0) + dt; if (s.gone > 1.5) { done = true; this.plan.push({ type: 'pose', pose: 'sit', dur: 2, look: 'eye' }); } } else s.gone = 0;
        const fp = F.pos;
        const tx = THREE.MathUtils.clamp(fp.x, n.bounds.minX, n.bounds.maxX), tz = THREE.MathUtils.clamp(fp.z - 0.4, n.bounds.minZ, -1.1);
        const dx = tx - this.pos.x, dz = tz - this.pos.z, dist = Math.hypot(dx, dz);
        const keep = 0.6 + (1 - this.traits.boldness) * (1 - this.trust) * 1.5;
        if (dist > keep + 0.25 && F.active) {
          let dy = Math.atan2(dx, dz) - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          this.yaw += THREE.MathUtils.clamp(dy, -dt * 5, dt * 5);
          const sp = 2.0 * Math.max(0, Math.cos(dy)) * Math.min(1, (dist - keep) / 0.6);
          this.pos.x += Math.sin(this.yaw) * sp * dt; this.pos.z += Math.cos(this.yaw) * sp * dt; this._clamp();
          this.speed = sp; this.rig.setPose(this.poses.stand); gait = 'trot'; amp = Math.min(1, sp / 1.1);
        } else {
          const high = fp.y > n.f + 1.8;
          this.rig.setPose(high ? { ...this.poses.glass, wing: 0.7 } : this.poses.sit);
          let dy = Math.atan2(fp.x - this.pos.x, fp.z - this.pos.z) - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          this.yaw += THREE.MathUtils.clamp(dy, -dt * 3, dt * 3);
        }
        this._glanceSoft(F.active ? fp : this.eye);
        this.trust = Math.min(1, this.trust + dt * 0.004);
        break;
      }
    }
    if (done) this.plan.shift();
    this._place();
    const g = this.rig.gait;
    g.kind = gait === 'none' ? g.kind : gait;
    g.amp += ((gait === 'none' ? 0 : amp) - g.amp) * Math.min(1, dt * 8);
    g.phase += dt * (5 + this.speed * 5);
    if (this.lookAt) this.rig.lookAt(this.lookAt, 1); else this.rig.lookAt(null);
    this.rig.update(dt, t, this.nav.f + (this.alt > 0.05 && this.surface === 'perch' ? this.alt - 0.15 : 0));
    // spade at the tail tip
    const pts = this.rig.tailPts;
    const a = pts[pts.length - 1], b = pts[pts.length - 2];
    if (!this.spade.parent && this.rig.group.parent) this.rig.group.parent.add(this.spade);
    this.spade.position.copy(a);
    if (this.spade.userData.glow) {
      // the tail-light breathes: a slow pulse, brighter when awake, with a soft halo
      const S = this.spade;
      if (!S.userData.base) {
        S.userData.base = S.material.color.clone();
        const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
        const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, 'rgba(255,236,170,0.9)'); rg.addColorStop(0.3, 'rgba(255,220,140,0.35)'); rg.addColorStop(1, 'rgba(255,200,120,0)');
        g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
        S.userData.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
        S.userData.halo.scale.setScalar(0.9); S.add(S.userData.halo);
      }
      const asleep = this.rig.cur.eyesOpen < 0.3;
      const p = 0.75 + 0.25 * Math.sin(this.rig.breath * (asleep ? 0.6 : 1.0));
      S.material.color.copy(S.userData.base).multiplyScalar((asleep ? 0.6 : 1) * p);
      S.userData.halo.material.opacity = (asleep ? 0.45 : 0.75) * p * (0.25 + 0.75 * (this.world.lighting?.night ?? 1)); /* a halo only reads in the dark: by day it was a pale disc */
      S.userData.halo.scale.setScalar(0.75 + 0.25 * p);
    }
    this.spade.quaternion.setFromUnitVectors(_v.set(0, 1, 0), _v2.subVectors(a, b).normalize());
  }

  _lookIdle() {
    if (this.lookUntil > this.t) return;
    // the den mouse is out: hard not to stare
    const mo = this.world.mouse;
    if (mo && (mo.state === 'peek' || mo.state === 'roam') && Math.random() < 0.04) { this.lookAt = mo.M.position; this.lookUntil = this.t + 1.5 + Math.random() * 2.5; return; } // live ref: eyes follow it
    const ow = this.world.owl; // the owl at the window is worth a long look
    if (ow?.visible && this.world.owlS.on > 0.8 && Math.random() < 0.01) { this._glance(ow.position, 2.5 + Math.random() * 2); return; }
    const sn = this.world.snail; // Pip keeps an eye on the slow neighbour
    if (sn && Math.random() < 0.003) { this.lookAt = sn.S.position; this.lookUntil = this.t + 2 + Math.random() * 2; return; }
    if (Math.random() < 0.004 * (0.5 + this.traits.curiosity)) { this._glance(this.eye, 1.2 + Math.random() * 1.5); return; }
    this.lookAt = null;
  }

  info() {
    const words = [];
    for (const [k, [lo, hi]] of Object.entries(TRAIT_WORDS)) { const v = this.traits[k]; if (v >= 0.62) words.push(hi); else if (v <= 0.38) words.push(lo); }
    if (!words.length) words.push('Easygoing');
    const moods = {
      sleep: 'Asleep on the hoard. Little puffs of smoke.', mousehole: 'Staking out the mouse hole. Very patient. Very obvious.', deerwatch: 'Watching the fawn outside.', snowwatch: 'Watching the snow from the beam.', nap: 'Napping on the cushion.', collect: 'Carrying something shiny to the hoard.', eat: 'Eating a chili. Uh oh, hiccups.',
      glass: 'Fogging up the glass to say hello. Wipe it with a finger.', perch: 'Watching everything from the beam.', yarn: 'Pouncing on the yarn.', warm: 'Warming up by the fire.',
      relight: 'Relighting the fire.', admire: 'Admiring the hoard.', follow: 'Following your finger.',
    };
    Object.assign(moods, this.opts.moods || {});
    let mood = moods[this.activity] || moods.default || 'Pottering around the den.';
    if (this.hunger > 0.7 && this.activity !== 'eat') mood = moods.hungry || 'Peckish. The treat button drops a chili.';
    return {
      id: this.id, name: this.name, species: this.opts.species ? this.opts.species(this.world) : `Hearth dragon · hoard of ${this.world.hoardCount}`, traits: words.slice(0, 4),
      meters: [{ label: 'Full', value: 1 - this.hunger }, { label: 'Energy', value: this.energy }, { label: 'Trust', value: Math.max(0.03, this.trust) }],
      mood,
    };
  }

  serialize() { return { id: this.id, name: this.name, traits: this.traits, hunger: this.hunger, energy: this.energy, trust: this.trust }; }
  dispose() {
    if (this.carry) { this.world.removeItem(this.carry); this.carry = null; }
    this.rig.group.parent?.remove(this.rig.group); this.rig.tail.mesh.parent?.remove(this.rig.tail.mesh); this.spade.parent?.remove(this.spade);
    this.rig.dispose();
  }
}
