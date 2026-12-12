import * as THREE from 'three';
import { eyeshine } from '../common/Rig.js';
import { bumpBall } from '../common/Collide.js';
import { RoomWorld } from '../common/RoomWorld.js';
import { Foliage, rockGeometry, trunkGeometry, vineGeometry } from '../common/plants.js';
import { barkTextures, plankTextures, stoneTextures, soilTextures, leafAtlas, canvas, toTex, soilSectionCanvas } from '../common/tex.js';
import { swayMaterial } from '../common/sway.js';
import { Motes, buildShafts } from '../common/Particles.js';
import { TubeChain } from '../common/Chain.js';
import { Ambience } from '../common/Ambience.js';
import { fbmField, normalMapFromHeight, mulberry32 } from '../../core/textures.js';
import { haptic } from '../../core/haptics.js';
import { bakeGroup } from '../common/bake.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addMossTop } from '../common/detail.js';
import { Lemur } from './Lemur.js';
import { grassField, leafLitter } from '../common/groundcover.js';
import { Flutterers, FallingLeaves, headVisit, watchNearby } from '../common/Flutter.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q0 = new THREE.Quaternion();
const _fq = new THREE.Quaternion(), _fm = new THREE.Matrix4(), _fs = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

const _moonTint = new THREE.Color('#7fa4e0');
let _fruitTex = null;
/** a ripe mango skin: green at the stem shading through gold to a red blush, with fine lenticel dots */
function fruitTexture() {
  if (_fruitTex) return _fruitTex;
  const c = canvas(128, 128), g = c.getContext('2d'), r = mulberry32(321);
  const grd = g.createLinearGradient(0, 0, 0, 128); // sphere v: 0 at the bottom pole, 1 at the stem (canvas top)
  grd.addColorStop(0, '#6a9a2a'); grd.addColorStop(0.22, '#c8b030'); grd.addColorStop(0.55, '#ffb030'); grd.addColorStop(1, '#ff8a2a');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const bl = g.createRadialGradient(40, 80, 4, 40, 80, 60); bl.addColorStop(0, 'rgba(220,50,40,0.75)'); bl.addColorStop(1, 'rgba(220,50,40,0)');
  g.fillStyle = bl; g.fillRect(0, 0, 128, 128); g.save(); g.translate(128, 0); g.fillRect(-128, 0, 128, 128); g.restore();
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,240,180,${0.25 + r() * 0.35})`; g.fillRect(r() * 128, r() * 128, 1, 1); }
  _fruitTex = toTex(c);
  return _fruitTex;
}

const _sqM = new THREE.Matrix4();
export class JungleWorld extends RoomWorld {
  setup() {
    this.audio = new Ambience({
      beds: [{ color: 'white', type: 'bandpass', freq: 1400, q: 0.4, gain: 0.08, lfo: 0.05 }, { color: 'brown', freq: 500, gain: 0.25 }],
      events: [
        { kind: 'bird', every: [3, 9], pitch: 2600, when: () => this.night < 0.5 },
        { kind: 'bird', every: [6, 14], pitch: 1500, gain: 0.025, when: () => this.night < 0.5 },
        { kind: 'chime', every: [5, 11], gain: 0.012, scale: [1760, 1980, 2349], when: () => this.night > 0.5 },
        { kind: 'cricket', every: [1.5, 4], when: () => this.night > 0.5 },
        { kind: 'cricket', every: [2.5, 6], pitch: 3600, gain: 0.007, when: () => this.night > 0.5 },
      ],
    });
    this.fruits = [];
    this.fruitMeshes = [];
    this.ball = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), r: 0.3, mesh: null, spin: new THREE.Quaternion() };
    this.rope = { ax: 0.25, az: 0.05, vx: 0, vz: 0, len: 7.9, anchor: new THREE.Vector3(), end: new THREE.Vector3(), load: 0 };
    this.splashT = 0;
  }

  /* ================================================================ room */
  build(W, H, group) {
    const D = this.D, f = -H / 2 + 1.4; // a slice of soil shows under the floor, like a terrarium
    this.floorY = f;
    const rnd = mulberry32(11);
    // key places (scale with the window width so any phone works)
    const P = (this.places = {
      trunk: new THREE.Vector3(-0.3 * W, f, -11.0), trunkR: 0.78,
      deck: new THREE.Vector3(-0.17 * W, -1.3, -9.6), deckR: 1.85,
      ladderBottom: new THREE.Vector3(0.08 * W, f, -7.0), ladderTop: new THREE.Vector3(0.065 * W, -1.3, -7.95),
      ropeAnchor: new THREE.Vector3(0.18 * W, 6.4, -7.4),
      lip: new THREE.Vector3(0.31 * W, 1.0, -12.7),
      pool: new THREE.Vector3(0.27 * W, f, -11.0), poolR: 1.45,
      sun: new THREE.Vector3(0.05 * W, f, -4.4),
      nest: new THREE.Vector3(-0.17 * W - 0.75, -1.3, -9.25),
      hut: new THREE.Vector3(-0.17 * W + 1.0, -1.3, -10.75),
    });
    this.rope.anchor.copy(P.ropeAnchor);

    // floor height: gentle bumps, berms at the back and sides, a bowl for the pool
    const floorAt = (this.floorAt = (x, z) => {
      let h = f + 0.06 * Math.sin(x * 1.7 + z * 0.4) + 0.05 * Math.sin(z * 2.3 - x * 0.9);
      const zf = -z / D;
      h += Math.pow(Math.max(0, zf - 0.8), 2) * 6;
      h += Math.pow(Math.max(0, Math.abs(x) / (W / 2) - 0.82), 2) * 9;
      const dp = Math.hypot(x - P.pool.x, z - P.pool.z);
      if (dp < P.poolR + 0.5) h -= 0.35 * THREE.MathUtils.smoothstep(P.poolR + 0.5 - dp, 0, 0.7);
      return h;
    });

    this._buildShell(W, H, D, group);
    this._buildTree(W, H, D, group, P);
    this._buildDeck(group, P, H);
    this._buildLadder(group, P);
    this._buildWaterfall(group, P, W, H, D);
    this._buildPlants(group, P, W, H, D, rnd);
    this._buildRope(group);
    this._buildBall(group, P);
    this._buildRain(group, W, H, D);
    this._buildGlowShrooms(group);
    this._buildFrog(group);
    this._buildFlock(group);
    this._buildDragonfly(group);

    // light shafts slanting through the canopy toward the sun spot
    this.shafts = buildShafts(6, { from: new THREE.Vector3(-0.15 * W, H / 2, -7), spread: new THREE.Vector3(W * 0.6, 0, 6), length: H * 1.25, width: 1.5, color: '#fff3cf', seed: 4 });
    this.shafts.children.forEach((m) => { m.rotation.z = 0.26 + (Math.random() - 0.5) * 0.08; });
    group.add(this.shafts);

    if (this.motes) { this.scene.remove(this.motes.points, this.flies.points); }
    const box = new THREE.Box3(new THREE.Vector3(-W / 2 + 0.3, f + 0.2, -D + 0.5), new THREE.Vector3(W / 2 - 0.3, H / 2 - 1, -0.8));
    this.motes = new Motes(this.engine.quality.detail >= 1 ? 220 : 120, box, { color: '#fff4c8', size: 0.05, speed: 0.12, opacity: 0.5, rise: 0.05 });
    this.flies = new Motes(this.engine.quality.detail >= 1 ? 60 : 40, new THREE.Box3(new THREE.Vector3(-W / 2 + 0.5, f + 0.3, -D + 1), new THREE.Vector3(W / 2 - 0.5, 2, -1.5)), { color: '#d8ff7a', size: 0.17, speed: 0.25, blink: 1, opacity: 1, glow: 3.2 });
    this.scene.add(this.motes.points, this.flies.points);
    // butterflies by day, settling on the red flowers now and then; leaves letting go of the canopy
    const perches = [[W / 2 - 0.9, -6.4], [-W / 2 + 1.1, -8.2], [P.pool.x - 1.2, P.pool.z + 1.6]].map(([x, z]) => new THREE.Vector3(x, this.floorAt(x, z) + 1.0, z));
    this.butterflies = new Flutterers(this.engine.quality.detail >= 1 ? 5 : 3, new THREE.Box3(new THREE.Vector3(-W / 2 + 0.8, f + 0.8, -D + 2), new THREE.Vector3(W / 2 - 0.8, f + 5, -2)), { kind: 'monarch', size: 0.3, perches, seed: 3 });
    group.add(this.butterflies.group);
    // at night a few moths dance round the treehouse lantern
    if (this.lanternPos) { const L0 = this.lanternPos;
      this.lanternMoths = new Flutterers(3, new THREE.Box3(new THREE.Vector3(L0.x - 1.1, L0.y - 0.5, L0.z - 0.6), new THREE.Vector3(L0.x + 1.1, L0.y + 1.0, L0.z + 0.9)), { kind: 'moth', size: 0.26, speed: 2.2, perches: [L0.clone().add(new THREE.Vector3(0.15, 0.32, 0.12)), L0.clone().add(new THREE.Vector3(-0.2, -0.1, 0.18))], seed: 17 });
      group.add(this.lanternMoths.group); }
    this.leavesFalling = new FallingLeaves(6, new THREE.Box3(new THREE.Vector3(-W / 2 + 0.5, f, -D + 1), new THREE.Vector3(W / 2 - 0.5, H / 2 - 1.5, -1.5)), f);
    group.add(this.leavesFalling.mesh);

    // sun from the upper left, through the leaves → dappled light
    this.sun.position.set(-0.45 * W - 3, H / 2 + 16, -3);
    this.sun.target.position.set(0.1 * W, f, -6);

    // lantern on the treehouse
    if (!this.lanternLight) { this.lanternLight = new THREE.PointLight('#ffb35c', 0, 9, 1.6); this.scene.add(this.lanternLight); }
    this.lanternLight.position.copy(this.lanternPos);

    this.nav = {
      floorAt, W, D, f,
      bounds: { minX: -W / 2 + 0.7, maxX: W / 2 - 0.7, minZ: -D + 1.6, maxZ: -1.1 },
      obstacles: [
        { x: P.trunk.x, z: P.trunk.z, r: 1.5 },
        { x: P.pool.x, z: P.pool.z, r: P.poolR + 0.35 },
        { x: P.lip.x + 0.3, z: P.lip.z - 0.3, r: 1.6 },
        { x: P.deck.x - 1.3, z: P.deck.z + 0.6, r: 0.35 },
        { x: P.ladderBottom.x + 0.05, z: P.ladderBottom.z - 0.15, r: 0.25 },
      ],
      deck: { c: P.deck, r: P.deckR - 0.35, y: P.deck.y, avoid: [{ x: P.trunk.x, z: P.trunk.z, r: 1.05 }, { x: P.hut.x, z: P.hut.z, r: 0.95 }] },
      ladder: { bottom: P.ladderBottom, top: P.ladderTop },
      leapFrom: new THREE.Vector3(P.ladderTop.x - 0.05, P.deck.y, P.ladderTop.z - 0.3),
      rope: this.rope,
      pool: P.pool, poolR: P.poolR,
      sun: P.sun, nest: P.nest,
      hut: P.hut,
      deckSpots: [
        new THREE.Vector3(P.deck.x - 0.6, P.deck.y, P.deck.z + 1.25),
        new THREE.Vector3(P.deck.x + 0.55, P.deck.y, P.deck.z + 1.25),
        new THREE.Vector3(P.deck.x + 1.1, P.deck.y, P.deck.z + 0.45),
        new THREE.Vector3(P.deck.x - 1.25, P.deck.y, P.deck.z + 0.55),
      ],
    };
    this.nav.obstacles.push({ x: -0.9, z: -3.4, r: 0.55 }); // the front glow-mushroom cluster: walk round, not through
  }

  relayout() { this.lemur?.relayout(this.nav); }

  _buildShell(W, H, D, group) {
    const f = this.floorY;
    // floor: mossy soil
    const soil = soilTextures();
    const fg = new THREE.PlaneGeometry(W + 0.4, D + 0.4, 60, 90);
    fg.rotateX(-Math.PI / 2); fg.translate(0, 0, -D / 2);
    const pos = fg.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.floorAt(pos.getX(i), pos.getZ(i)));
    fg.computeVertexNormals();
    const uv = fg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 4, pos.getZ(i) / 4);
    const floor = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: soil.map, normalMap: soil.normal, roughness: 0.95, color: '#c9c0a8' }));
    floor.receiveShadow = true;
    group.add(floor);
    (this.wetMats ||= []).push([floor.material, 0.95]);
    // the cut edge of the ground at the glass (soil cross-section, like a terrarium)
    const edgeH = f + H / 2 + 0.05;
    const eg = new THREE.PlaneGeometry(W, edgeH, 40, 1);
    const ep = eg.attributes.position;
    for (let i = 0; i < ep.count; i++) { const x = ep.getX(i); const top = ep.getY(i) > 0; ep.setY(i, top ? this.floorAt(x, -0.2) : f - edgeH); ep.setZ(i, -0.2); }
    // rainforest soil: a thick layer of fallen leaves on top, red-brown earth below, roots and a shiny beetle
    const edgeTex = soilSectionCanvas({
      pal: [[0, '#2a1a10'], [0.25, '#4a2a18'], [0.55, '#5a3420'], [0.85, '#4a2c1c'], [1, '#2a1a10']], worm: true,
      extra: (g, EW) => {
        for (let i = 0; i < 700; i++) { const x = Math.random() * EW, y = 6 + Math.random() * 34 * Math.random(); const hue = Math.random();
          g.fillStyle = hue < 0.4 ? `rgb(${150 + Math.random() * 60 | 0},${80 + Math.random() * 40 | 0},${30})` : hue < 0.75 ? `rgb(${90 + Math.random() * 40 | 0},${55 + Math.random() * 20 | 0},${25})` : `rgb(${60},${80 + Math.random() * 30 | 0},${30})`;
          g.beginPath(); g.ellipse(x, y, 3 + Math.random() * 6, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 0.8, 0, 7); g.fill(); }
        const bx = 300, by = 120; g.fillStyle = '#10301e'; g.beginPath(); g.ellipse(bx, by, 9, 6, 0.2, 0, 7); g.fill();
        g.fillStyle = 'rgba(120,255,180,0.5)'; g.beginPath(); g.ellipse(bx - 2, by - 2, 4, 2, 0.2, 0, 7); g.fill();
        g.strokeStyle = '#0a1a10'; g.lineWidth = 1; for (const d of [-5, 0, 5]) { g.beginPath(); g.moveTo(bx + d, by + 4); g.lineTo(bx + d * 1.4, by + 10); g.stroke(); }
      },
    });
    const edgeMap = toTex(edgeTex, { repeat: false });
    group.add(new THREE.Mesh(eg, new THREE.MeshStandardMaterial({ map: edgeMap, roughness: 1, emissiveMap: edgeMap, emissive: '#4a3a2a' })));

    // the rainforest beyond: a hazy sky and four layers of foliage at real depths, so
    // tilting the phone shows true parallax between near and far trees
    this.backdropMats = [];
    const eye = this.engine.view.eyeDistance;
    const sky = new THREE.MeshBasicMaterial({ map: backdropTexture(), fog: false });
    this.backdropMats.push(sky);
    const layerDefs = [[-D - 26, 3, 0.62], [-D - 14, 2, 0.42], [-D - 6, 1, 0.22], [-D - 0.6, 0, 0.0]];
    const skyZ = -D - 40, sw = W * (eye - skyZ) / eye * 1.6, shh = H * (eye - skyZ) / eye * 1.4;
    const skyM = new THREE.Mesh(new THREE.PlaneGeometry(sw, shh), sky);
    skyM.position.set(0, shh * 0.12, skyZ); skyM.userData.noShadow = true; skyM.renderOrder = -10;
    group.add(skyM);
    // after a daytime shower a faint rainbow arcs over the far canopy (behind the tree layers)
    {
      const bz = -D - 32, bw = W * (eye - bz) / eye * 1.4, bh = bw * 0.6;
      this.bowU = { uI: { value: 0 } };
      const bm = new THREE.ShaderMaterial({
        uniforms: this.bowU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float uI; varying vec2 vUv;
          void main(){
            if (uI < 0.005) discard;
            vec2 p = (vUv - vec2(0.42, -0.05)) * vec2(1.0, 0.6);
            float r = length(p) / 0.62, b = (r - 0.82) / 0.12;
            if (b < 0.0 || b > 1.0) discard;
            vec3 c = clamp(vec3(abs(b * 6.0 - 3.0) - 1.0, 2.0 - abs(b * 6.0 - 2.0), 2.0 - abs(b * 6.0 - 4.0)), 0.0, 1.0);
            float edge = smoothstep(0.0, 0.25, b) * smoothstep(1.0, 0.75, b);
            float fade = smoothstep(0.05, 0.4, vUv.y) * smoothstep(0.98, 0.6, vUv.x);
            gl_FragColor = vec4(c * edge * fade * uI * 0.5, 1.0);
          }`,
      });
      const bow = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), bm);
      bow.position.set(bw * 0.05, f * (eye - bz) / eye + bh * 1.25, bz); bow.userData.noShadow = true; bow.renderOrder = -9.5;
      group.add(bow);
    }
    layerDefs.forEach(([z, li, haze], k) => {
      const fw = W * (eye - z) / eye * 1.5, fh = H * (eye - z) / eye * 1.25;
      const mat = new THREE.MeshBasicMaterial({ map: forestLayerTexture(li, haze), transparent: true, alphaTest: 0.02, depthWrite: false, fog: false });
      this.backdropMats.push(mat);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), mat);
      // keep the bottom of every layer just below the floor line, as seen from the eye
      const floorAtZ = f * (eye - z) / eye;
      m.position.set((k % 2 ? 0.08 : -0.06) * fw, floorAtZ - f * 0.0 + fh / 2 - fh * 0.08, z);
      m.userData.noShadow = true; m.renderOrder = -9 + k;
      group.add(m);
    });
    // side walls: mossy rock
    const stone = stoneTextures({ key: 'jungleRock2', lo: '#5a5a48', hi: '#a8a68c', moss: '#6a9a34' });
    const wallMat = new THREE.MeshStandardMaterial({ map: stone.map, normalMap: stone.normal, roughness: 0.95, color: '#d8d8c0', emissiveMap: stone.map, emissive: '#000000' });
    this.wallRockMat = wallMat;
    this.detailMats = [wallMat];
    for (const s of [-1, 1]) {
      const g = new THREE.PlaneGeometry(D, H, 30, 40);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i); p.setZ(i, 0.25 * Math.sin(x * 1.3 + y * 0.7) + 0.15 * Math.sin(y * 2.1 - x)); }
      g.computeVertexNormals();
      g.attributes.uv.array.forEach((_, i, a) => { a[i] *= i % 2 ? H / 6 : D / 6; });
      const m = new THREE.Mesh(g, wallMat);
      m.userData.noShadow = true;
      m.rotation.y = -s * Math.PI / 2;
      m.position.set(s * (W / 2 + 0.1), 0, -D / 2);
      group.add(m);
    }
    // canopy ceiling
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W + 1, D + 1), new THREE.MeshStandardMaterial({ color: '#1f3516', roughness: 1 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H / 2 + 0.2, -D / 2);
    group.add(ceil);
  }

  _buildTree(W, H, D, group, P) {
    const bark = barkTextures();
    bark.map.repeat.set(2, 1); bark.normal.repeat.set(2, 1);
    const barkMat = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normal, normalScale: new THREE.Vector2(1.4, 1.4), roughness: 0.92, color: new THREE.Color('#d8ccb8').multiplyScalar(3.0), emissiveMap: bark.map, emissive: '#9db376' }); // bark map is dark in linear space; green forest bounce keeps the shaded side from going black
    this.barkMat = barkMat;
    (this.wetMats ||= []).push([barkMat, 0.92]);
    barkMat.userData.detailOpts = { scale: 6, strength: 0.5 };
    (this.detailMats ||= []).push(barkMat);
    const trunk = new THREE.Mesh(trunkGeometry(P.trunkR, H + 1, { seed: 5, flare: 2.0, roots: 7 }), barkMat);
    trunk.position.set(P.trunk.x, P.trunk.y - 0.3, P.trunk.z);
    trunk.castShadow = true;
    group.add(trunk);
    // a branch reaching over the room: the swing hangs from it
    const a = P.ropeAnchor;
    const pts = [new THREE.Vector3(P.trunk.x + 0.3, 4.6, P.trunk.z + 0.2), new THREE.Vector3(P.trunk.x + 1.6, 5.7, P.trunk.z + 1.6), new THREE.Vector3(a.x - 0.4, a.y + 0.25, a.z - 0.3), new THREE.Vector3(a.x + 1.0, a.y + 0.6, a.z + 0.4), new THREE.Vector3(W / 2 + 0.4, a.y + 1.2, a.z + 0.2)];
    const curve = new THREE.CatmullRomCurve3(pts);
    const bg = new THREE.TubeGeometry(curve, 40, 0.3, 12, false);
    // taper the branch
    const bp = bg.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const seg = Math.floor(i / 13) / 40;
      const c = curve.getPointAt(Math.min(1, seg));
      _v.fromBufferAttribute(bp, i).sub(c).multiplyScalar(1 - seg * 0.45).add(c);
      bp.setXYZ(i, _v.x, _v.y, _v.z);
    }
    bg.computeVertexNormals();
    /* tile the bark along the branch (tube uv.x runs 0..1 over its whole length, which smeared the texture into a smooth brown pipe) */
    const tileTube = (g, len) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 1.2); };
    tileTube(bg, curve.getLength());
    const branch = new THREE.Mesh(bg, barkMat);
    branch.castShadow = true;
    group.add(branch);
    this.branchCurve = curve;
    // a second, lower branch on the other side
    const c2 = new THREE.CatmullRomCurve3([new THREE.Vector3(P.trunk.x - 0.2, 2.2, P.trunk.z), new THREE.Vector3(P.trunk.x - 1.0, 3.0, P.trunk.z + 0.8), new THREE.Vector3(-W / 2 - 0.3, 3.6, P.trunk.z + 1.6)]);
    const b2g = new THREE.TubeGeometry(c2, 20, 0.2, 10, false); tileTube(b2g, c2.getLength());
    const b2 = new THREE.Mesh(b2g, barkMat);
    b2.castShadow = true;
    group.add(b2);
    this.branch2 = c2;
  }

  _buildDeck(outer, P, H) {
    // everything up here is static: built into its own group and merged by material at the end
    const group = new THREE.Group(); outer.add(group);
    const planks = plankTextures('#9a6a40');
    const map = planks.map.clone(); map.needsUpdate = true; map.repeat.set(1.2, 1.2);
    const wood = new THREE.MeshStandardMaterial({ map, normalMap: planks.normal, roughness: 0.8, color: '#e0c8a8' });
    (this.wetMats ||= []).push([wood, 0.8]);
    const darkWood = new THREE.MeshStandardMaterial({ color: '#5a3d26', roughness: 0.85, map: planks.map });
    // round poles and the rim log are lashed timber, so they get bark rather than planks
    const bk = barkTextures();
    const poleMap = bk.map.clone(); poleMap.needsUpdate = true; poleMap.repeat.set(1, 3);
    const poleNrm = bk.normal.clone(); poleNrm.needsUpdate = true; poleNrm.repeat.set(1, 3);
    const pole = new THREE.MeshStandardMaterial({ map: poleMap, normalMap: poleNrm, color: new THREE.Color('#c8a07a').multiplyScalar(2.2), roughness: 0.9, emissiveMap: poleMap, emissive: '#3a3420' });
    const d = new THREE.Mesh(new THREE.CylinderGeometry(P.deckR, P.deckR * 0.97, 0.22, 40), wood);
    d.position.set(P.deck.x, P.deck.y - 0.11, P.deck.z);
    d.castShadow = true;
    group.add(d);
    // the walking surface: separate boards laid across the round frame, cut to its curve, with small gaps and uneven ends
    { const boards = [], R = P.deckR - 0.02, bw = 0.2, rr = mulberry32(31);
      for (let x = -R + bw / 2; x < R; x += bw + 0.018) {
        const half = Math.sqrt(Math.max(0, R * R - x * x)) - 0.02 + rr() * 0.05;
        if (half < 0.15) continue;
        const g = new THREE.BoxGeometry(bw, 0.045, half * 2, 1, 1, 1);
        const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 0.18 + rr() * 0 + (x + R) * 0.37 % 1, uv.getY(k) * half * 0.5);
        g.rotateY((rr() - 0.5) * 0.02); g.translate(x, 0.0225 + (rr() - 0.5) * 0.012, (rr() - 0.5) * 0.04);
        boards.push(g);
      }
      const bm = new THREE.Mesh(mergeGeometries(boards), wood); bm.position.set(P.deck.x, P.deck.y - 0.02, P.deck.z); bm.receiveShadow = true; bm.castShadow = true;
      group.add(bm); }
    // rim log
    const rim = new THREE.Mesh(new THREE.TorusGeometry(P.deckR, 0.1, 10, 64), pole);
    rim.rotation.x = Math.PI / 2; rim.position.set(P.deck.x, P.deck.y - 0.1, P.deck.z);
    group.add(rim);
    // supports
    for (const [dx, dz] of [[-1.25, 0.65], [1.0, -0.2]]) {
      const len = P.deck.y - this.floorY;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, len, 12), pole);
      post.position.set(P.deck.x + dx, this.floorY + len / 2 - 0.1, P.deck.z + dz);
      post.castShadow = true;
      group.add(post);
      // rope lashing where the post meets the deck
      for (let k = 0; k < 3; k++) { const lash = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.022, 5, 16), this._rope()); lash.rotation.x = Math.PI / 2 + (k - 1) * 0.12; lash.position.set(P.deck.x + dx, P.deck.y - 0.3 - k * 0.06, P.deck.z + dz); group.add(lash); }
    }
    // railing at the back half, rope rail
    const railPts = [];
    for (let i = 0; i <= 7; i++) {
      const a = Math.PI * (0.62 + (i / 7) * 0.95);
      const x = P.deck.x + Math.cos(a) * (P.deckR - 0.08), z = P.deck.z - Math.sin(a) * (P.deckR - 0.08) * -1;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.75, 8), pole);
      post.position.set(x, P.deck.y + 0.37, z);
      group.add(post);
      railPts.push(new THREE.Vector3(x, P.deck.y + 0.72 - (i % 2 ? 0.05 : 0), z));
    }
    const ropeMat = this._rope();
    this.ropeMat = ropeMat;
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 40, 0.03, 5), ropeMat));

    // the hut: plank walls, thatched cone roof, glowing round window
    const hut = new THREE.Group();
    hut.position.copy(P.hut);
    const walls = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 1.25, 10, 1, true), new THREE.MeshStandardMaterial({ map: planks.map, normalMap: planks.normal, color: '#c9a27a', roughness: 0.85, side: THREE.DoubleSide, emissiveMap: planks.map, emissive: '#4a3420' }));
    walls.position.y = 0.62;
    const floorDisk = new THREE.Mesh(new THREE.CircleGeometry(0.75, 10), darkWood); floorDisk.rotation.x = -Math.PI / 2; floorDisk.position.y = 0.02;
    // thatch in three overlapping tiers, each with a ragged, drooping hem, and a bound top knot
    const thatchMat = new THREE.MeshStandardMaterial({ map: thatchTexture(), color: '#d9b878', roughness: 1, side: THREE.DoubleSide });
    const roof = new THREE.Group(); roof.position.y = 1.65; roof.rotation.y = 0.2;
    const trnd = mulberry32(77);
    [[1.14, 0.62, -0.22], [0.86, 0.55, 0.1], [0.55, 0.48, 0.38]].forEach(([r, h, y], tier) => {
      const g = new THREE.ConeGeometry(r, h, 28, 3, true);
      const pp = g.attributes.position;
      for (let i = 0; i < pp.count; i++) {
        if (pp.getY(i) < -h / 2 + 0.01) { // hem ring: tufts of straw of uneven length
          const a = Math.atan2(pp.getZ(i), pp.getX(i));
          const ragged = 0.05 + 0.07 * Math.abs(Math.sin(a * 9 + tier)) + trnd() * 0.06;
          pp.setY(i, pp.getY(i) - ragged); pp.setX(i, pp.getX(i) * 1.04); pp.setZ(i, pp.getZ(i) * 1.04);
        }
      }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, thatchMat); m.position.y = y; m.rotation.y = tier * 0.7;
      roof.add(m);
    });
    const knot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, 0.22, 8), darkWood); knot.position.y = 0.72; roof.add(knot);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.035, 6, 30), darkWood); band.rotation.x = Math.PI / 2; band.position.y = 1.2;
    // round window facing the viewer
    this.windowMat = new THREE.MeshStandardMaterial({ color: '#2a1a10', emissive: '#ffb860', emissiveIntensity: 0, roughness: 0.4 });
    const win = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), this.windowMat);
    win.position.set(-0.28, 0.78, 0.69); win.rotation.y = -0.38;
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.035, 6, 20), darkWood); frame.position.copy(win.position); frame.rotation.y = -0.38;
    const door = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.8), new THREE.MeshStandardMaterial({ color: '#160d07', roughness: 1 }));
    door.position.set(0.34, 0.41, 0.66); door.rotation.y = 0.5;
    // bamboo-pole walls lashed round the plank core: gaps left for the doorway, short poles under and over the window
    { const bc = canvas(32, 256), bx = bc.getContext('2d');
      const gr = bx.createLinearGradient(0, 0, 32, 0); gr.addColorStop(0, '#8a6a34'); gr.addColorStop(0.45, '#e0c078'); gr.addColorStop(1, '#7a5a2a');
      bx.fillStyle = gr; bx.fillRect(0, 0, 32, 256);
      for (let y = 0; y < 256; y += 64) { bx.fillStyle = 'rgba(60,40,15,0.75)'; bx.fillRect(0, y + 30, 32, 4); bx.fillStyle = 'rgba(255,240,190,0.35)'; bx.fillRect(0, y + 34, 32, 2); }
      for (let i = 0; i < 60; i++) { bx.fillStyle = 'rgba(80,55,20,0.18)'; bx.fillRect(Math.random() * 32, Math.random() * 256, 1, 6 + Math.random() * 20); }
      const bt = toTex(bc); 
      const bamboo = new THREE.MeshStandardMaterial({ map: bt, roughness: 0.6, emissiveMap: bt, emissive: '#4a3a20' });
      const geos = [], winA = Math.atan2(0.69, -0.28), doorA = Math.atan2(0.66, 0.34);
      const N = 30;
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2, rr = 0.8;
        const da = (x) => Math.abs(Math.atan2(Math.sin(a - x), Math.cos(a - x)));
        if (da(doorA) < 0.36) continue;
        const spans = da(winA) < 0.3 ? [[0, 0.55], [1.02, 1.3]] : [[0, 1.3]];
        for (const [y0, y1] of spans) { const g = new THREE.CylinderGeometry(0.045, 0.05, y1 - y0, 7, 1); const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) * (y1 - y0) * 1.3 + i * 0.37); g.translate(Math.cos(a) * rr, (y0 + y1) / 2, Math.sin(a) * rr); geos.push(g); }
      }
      // two lashing bands of rope
      for (const y of [0.3, 1.05]) { const t = new THREE.TorusGeometry(0.84, 0.018, 4, 40); t.rotateX(Math.PI / 2); t.translate(0, y, 0); t.deleteAttribute('uv'); t.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(t.attributes.position.count * 2), 2)); geos.push(t); }
      const poles = new THREE.Mesh(mergeGeometries(geos), bamboo); hut.add(poles); }
    // window: cross mullions and a warm sill
    { const mull = new THREE.Group(); mull.position.copy(win.position); mull.rotation.y = -0.38;
      for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.03, 0.03), darkWood); b.rotation.z = r; b.position.z = 0.01; mull.add(b); }
      win.position.z += 0.1; frame.position.z += 0.1; mull.position.z += 0.1; win.position.x -= 0.04; frame.position.x -= 0.04; mull.position.x -= 0.04;
      hut.add(mull); }
    hut.add(walls, floorDisk, roof, win, frame, door, band);
    hut.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(hut);
    // lantern hanging off the roof edge
    this.lanternPos = new THREE.Vector3(P.hut.x - 0.95, P.deck.y + 1.15, P.hut.z + 0.55);
    this.lanternMat = new THREE.MeshStandardMaterial({ color: '#ffcf8a', emissive: '#ffae4a', emissiveIntensity: 0, roughness: 0.3, transparent: true, opacity: 0.95 });
    const lant = new THREE.Group();
    const glassL = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), this.lanternMat); glassL.scale.y = 1.25;
    const capT = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.1, 8), darkWood); capT.position.y = 0.2;
    const capB = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.05, 8), darkWood); capB.position.y = -0.17;
    lant.add(glassL, capT, capB);
    // a paper lantern: split-bamboo ribs over the glowing shade and a little tassel under it
    for (let k = 0; k < 6; k++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(0.133, 0.006, 3, 14, Math.PI), darkWood); rib.rotation.set(0, (k / 6) * Math.PI, Math.PI / 2); rib.scale.set(1.25, 1, 1); lant.add(rib); }
    for (const y of [-0.1, 0.1]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.006, 3, 18), darkWood); band.rotation.x = Math.PI / 2; band.position.y = y; lant.add(band); }
    const tas = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.12, 6), new THREE.MeshStandardMaterial({ color: '#c0402a', roughness: 0.8 })); tas.rotation.x = Math.PI; tas.position.y = -0.27; lant.add(tas);
    lant.position.copy(this.lanternPos);
    group.add(lant);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(this.lanternPos.clone().add(new THREE.Vector3(0, 0.22, 0)), this.lanternPos.clone().add(new THREE.Vector3(0.25, 0.75, -0.2))), 2, 0.012, 4), ropeMat));

    // nest: woven bowl lined with leaves
    const nest = new THREE.Group();
    nest.position.copy(P.nest);
    const weave = new THREE.MeshStandardMaterial({ map: thatchTexture(), color: '#a88456', roughness: 1 });
    const bowl = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.16, 10, 28), weave);
    bowl.rotation.x = Math.PI / 2; bowl.position.y = 0.12; bowl.scale.z = 1.3;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.4, 0.12, 20), weave); base.position.y = 0.06;
    const lining = new THREE.Mesh(new THREE.CircleGeometry(0.46, 20), new THREE.MeshStandardMaterial({ color: '#5d7a30', roughness: 0.9 }));
    lining.rotation.x = -Math.PI / 2; lining.position.y = 0.14;
    nest.add(bowl, base, lining);
    nest.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    group.add(nest);
    bakeGroup(group);
  }

  _buildLadder(group, P) {
    // a rustic branch ladder: crooked bark-covered rails, rungs of thinner branches lashed on with rope
    const bk = barkTextures();
    const map = bk.map.clone(); map.needsUpdate = true; map.repeat.set(1, 4);
    const nrm = bk.normal.clone(); nrm.needsUpdate = true; nrm.repeat.set(1, 4);
    const mat = new THREE.MeshStandardMaterial({ map, normalMap: nrm, color: new THREE.Color('#f0cca0').multiplyScalar(2.4), roughness: 0.9, emissiveMap: map, emissive: new THREE.Color('#6a5838') });
    const rope = this._rope();
    const rnd = mulberry32(404);
    const a = P.ladderBottom, b = P.ladderTop.clone().add(new THREE.Vector3(0, 0.45, 0));
    const dir = _v.subVectors(b, a);
    const len = dir.length();
    const lad = new THREE.Group();
    lad.position.copy(a);
    lad.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    const railX = (s, y) => s * 0.3 + Math.sin(y * 1.7 + s * 2) * 0.025;
    const railZ = (s, y) => Math.sin(y * 1.1 + s) * 0.03;
    for (const s of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= 8; k++) { const y = (k / 8) * (len + 0.12) - 0.06; pts.push(new THREE.Vector3(railX(s, y), y, railZ(s, y))); }
      const rg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.055, 8, false);
      { const uv = rg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (len / 0.5)); } /* bark grain tiles up the rail */
      const rail = new THREE.Mesh(rg, mat);
      lad.add(rail);
      // a stub where a side twig was cut off
      const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, 0.12, 6), mat);
      const sy = len * (0.3 + rnd() * 0.4); stub.position.set(railX(s, sy) + s * 0.07, sy, railZ(s, sy)); stub.rotation.z = -s * 1.1; lad.add(stub);
    }
    for (let y = 0.4; y < len - 0.1; y += 0.48) {
      const yy = y + (rnd() - 0.5) * 0.05, tilt = (rnd() - 0.5) * 0.06;
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.72, 7), mat);
      rung.rotation.z = Math.PI / 2 + tilt; rung.position.set(0, yy, 0.05); lad.add(rung);
      for (const s of [-1, 1]) {
        // a few turns of rope where rung crosses rail
        for (let k = 0; k < 2; k++) {
          const lash = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.012, 4, 12), rope);
          lash.position.set(railX(s, yy) + (k - 0.5) * 0.03 * s, yy + s * tilt * 0.3, railZ(s, yy) + 0.02);
          lash.rotation.set(0, Math.PI / 2, 0.6 * (k ? 1 : -1)); lad.add(lash);
        }
      }
    }
    lad.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    group.add(lad);
    bakeGroup(lad);
  }

  _buildWaterfall(group, P, W, H, D) {
    const f = this.floorY;
    // cliff of mossy boulders in the back-right corner
    const stone = stoneTextures({ key: 'jungleBoulder', lo: '#3a3b33', hi: '#8f8f80', moss: '#557d2b' });
    // green forest light bounces into the shaded rocks (see applyLighting)
    const rockMat = new THREE.MeshStandardMaterial({ map: stone.map, normalMap: stone.normal, roughness: 0.9, color: '#d0d0c0', emissiveMap: stone.map, emissive: '#000000' });
    const wetMat = new THREE.MeshStandardMaterial({ map: stone.map, normalMap: stone.normal, roughness: 0.35, color: '#8a8a80', emissiveMap: stone.map, emissive: '#000000' });
    (this.wetMats ||= []).push([rockMat, 0.9]);
    this.rockMats = [rockMat, wetMat];
    this.detailMats?.push(rockMat, wetMat);
    addMossTop(rockMat, { color: '#5e8a30' }); addMossTop(wetMat, { color: '#3e6a28', amount: 0.6 });
    const L = P.lip;
    const rockG = new THREE.Group(); group.add(rockG); // static boulders and pool stones, baked below
    // boulders behind and beside the fall (never in front of it)
    const rocks = [
      [L.x + 0.1, L.y - 0.6, L.z - 1.0, 1.5, 1.6, 0.9, 1], [L.x + 1.25, L.y - 1.4, L.z - 0.2, 0.9, 2.0, 1.0, 2], [L.x - 1.2, L.y - 1.8, L.z - 0.5, 0.75, 1.5, 0.8, 3],
      [L.x + 1.1, f + 0.6, L.z + 0.9, 0.8, 1.2, 0.8, 4], [L.x - 1.25, f + 0.4, L.z + 0.6, 0.7, 1.0, 0.7, 5], [L.x + 0.05, L.y + 0.05, L.z - 0.35, 0.85, 0.35, 0.6, 6],
      [L.x + 1.0, L.y + 1.3, L.z - 0.9, 1.0, 1.2, 0.8, 13], [L.x + 0.1, f + 2.2, L.z - 1.1, 1.3, 2.2, 0.8, 14],
    ];
    for (const [x, y, z, sx, sy, sz, s] of rocks) {
      const m = new THREE.Mesh(rockGeometry(s, { lumpy: 0.22, flat: 0.9, detail: 4 }), rockMat);
      m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = s;
      m.castShadow = true; rockG.add(m);
    }
    // stones ringing the pool
    const pr = P.poolR;
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + 0.3;
      if (Math.sin(a) < -0.6 && Math.abs(Math.cos(a)) < 0.5) continue; // leave a gap at the back for the fall
      const s = 0.22 + ((i * 37) % 10) / 30;
      const m = new THREE.Mesh(rockGeometry(20 + i, { detail: 2 }), i % 3 ? rockMat : wetMat);
      m.position.set(P.pool.x + Math.cos(a) * (pr + 0.1), this.floorAt(P.pool.x + Math.cos(a) * (pr + 0.1), P.pool.z + Math.sin(a) * (pr + 0.1)) + s * 0.3, P.pool.z + Math.sin(a) * (pr + 0.1));
      // stones on the viewer's side are low flat pebbles so the water stays visible over them
      const front = THREE.MathUtils.smoothstep(Math.sin(a), 0.0, 0.7);
      m.scale.set(s * 1.4, s * (1 - front * 0.7), s * 1.2); m.position.y -= front * s * 0.22;
      m.castShadow = true; rockG.add(m);
    }
    bakeGroup(rockG);
    // pool surface
    const n = 128;
    const h = fbmField(n, { octaves: 4, base: 4, seed: 7 });
    if (!this.waterNormal) { this.waterNormal = normalMapFromHeight(h, n, 2.5); this.waterNormal.repeat.set(2, 2); }
    this.poolMat = new THREE.MeshStandardMaterial({ color: '#5fb7b0', roughness: 0.22, metalness: 0.05, normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.86, envMapIntensity: 0.9 });
    { // depth: deep teal-dark in the middle, light shallow edge where the stones show through
      const c = new THREE.Vector3(P.pool.x, 0, P.pool.z);
      this.poolMat.onBeforeCompile = (sh) => {
        sh.uniforms.uPoolC = { value: c }; sh.uniforms.uPoolR = { value: pr + 0.05 };
        sh.vertexShader = 'varying vec3 vPw;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vPw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = 'uniform vec3 uPoolC; uniform float uPoolR; varying vec3 vPw;\n' + sh.fragmentShader.replace('#include <color_fragment>',
          `#include <color_fragment>
          { float d = length(vPw.xz - uPoolC.xz) / uPoolR;
            float deep = smoothstep(0.95, 0.15, d);
            diffuseColor.rgb *= mix(vec3(1.25, 1.2, 1.0), vec3(0.42, 0.62, 0.66), deep);
            diffuseColor.a = mix(diffuseColor.a * 0.7, min(1.0, diffuseColor.a * 1.1), deep); }`);
      };
    }
    const pool = new THREE.Mesh(new THREE.CircleGeometry(pr + 0.05, 40), this.poolMat);
    pool.rotation.x = -Math.PI / 2; pool.position.set(P.pool.x, f + 0.02, P.pool.z);
    pool.receiveShadow = true;
    group.add(pool);
    const bed = new THREE.Mesh(new THREE.CircleGeometry(pr, 30), new THREE.MeshStandardMaterial({ color: '#1f3b35', roughness: 1 }));
    bed.rotation.x = -Math.PI / 2; bed.position.set(P.pool.x, f - 0.38, P.pool.z);
    group.add(bed);

    // the falling water: a curved ribbon with streaming foam
    this.fallUniforms = { uTime: { value: 0 }, uLight: { value: 1 }, uTint: { value: new THREE.Color('#e8fbff') } };
    const top = L.clone(), bottom = new THREE.Vector3(L.x - 0.2, f + 0.02, P.pool.z - 0.55);
    const fallH = top.y - bottom.y;
    const g = new THREE.PlaneGeometry(1, 1, 6, 40);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), v = 0.5 - p.getY(i); // v: 0 at top → 1 at bottom
      const y = top.y - v * fallH;
      const out = Math.sqrt(v) * 0.9 * (1 - v * 0.4);
      p.setXYZ(i, top.x + x * (0.85 + v * 0.35) + (bottom.x - top.x) * v, y, top.z + out + (bottom.z - top.z - 0.4) * v * v);
    }
    g.computeVertexNormals();
    const fallMat = new THREE.ShaderMaterial({
      uniforms: this.fallUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uLight; uniform vec3 uTint; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          float v = 1.0 - vUv.y;
          float x = vUv.x;
          // streaks: long stretched noise columns falling at slightly different speeds
          float c1 = n(vec2(x * 18.0, v * 1.6 - uTime * 2.2));
          float c2 = n(vec2(x * 41.0 + 3.0, v * 2.8 - uTime * 3.4));
          float c3 = n(vec2(x * 90.0 + 7.0, v * 5.0 - uTime * 5.2));
          float s = c1 * 0.45 + c2 * 0.35 + c3 * 0.2;
          // water accelerates, so the sheet thins and breaks up lower down
          float breakup = mix(0.25, 0.6, v);
          float edgeW = mix(0.12, 0.26, v);
          float edge = smoothstep(0.0, edgeW, x + (c2 - 0.5) * 0.1 * v) * smoothstep(1.0, 1.0 - edgeW, x - (c1 - 0.5) * 0.1 * v);
          float body = smoothstep(breakup, breakup + 0.35, s);
          float a = edge * (0.22 + 0.78 * body) * smoothstep(0.0, 0.03, v);
          // the lip: a smooth glassy roll before it breaks into streaks
          float lip = smoothstep(0.0, 0.03, v) * smoothstep(0.12, 0.02, v);
          a = max(a, lip * edge * 0.9);
          // foam churn at the bottom
          float foam = smoothstep(0.78, 1.0, v) * (0.55 + 0.45 * n(vec2(x * 22.0, v * 10.0 - uTime * 6.0)));
          a = max(a, foam * edge * 0.95);
          vec3 deep = uTint * vec3(0.55, 0.72, 0.78);
          vec3 col = mix(deep, uTint, smoothstep(0.45, 0.85, s) * 0.85 + lip * 0.4 + foam * 0.6);
          // sparkle where sunlight catches falling streaks
          col += uTint * pow(c3, 8.0) * 1.6 * (1.0 - foam);
          col *= uLight;
          gl_FragColor = vec4(col * a, a * 0.82);
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const fall = new THREE.Mesh(g, fallMat);
    fall.renderOrder = 3;
    group.add(fall);
    this.fallBottom = bottom;
    this.fallTop = top;

    // ripples spreading from where the water lands, plus a churned bright patch
    const rip = new THREE.Mesh(new THREE.CircleGeometry(pr + 0.02, 48), new THREE.ShaderMaterial({
      uniforms: { uTime: this.fallUniforms.uTime, uLight: this.fallUniforms.uLight, uHit: { value: new THREE.Vector2(bottom.x - P.pool.x, -(bottom.z + 0.2 - P.pool.z)) }, uR: { value: pr },
        uDrops: { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 0, -99)) } },
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uLight, uR; uniform vec2 uHit; uniform vec3 uDrops[6]; varying vec2 vP;
        void main(){
          // short-lived rings where something touched the water (a lemur lapping, a tap)
          float drops = 0.0;
          for (int i = 0; i < 6; i++) {
            float age = uTime - uDrops[i].z;
            if (age < 0.0 || age > 2.2) continue;
            float dd = length(vP - uDrops[i].xy);
            float rr = age * 0.55;
            float fade = (1.0 - age / 2.2); fade *= fade;
            drops += (smoothstep(0.035, 0.0, abs(dd - rr)) + 0.6 * smoothstep(0.03, 0.0, abs(dd - rr * 0.62))) * fade;
          }
          float d = length(vP - uHit);
          float rings = 0.0;
          for (int i = 0; i < 4; i++) {
            float ph = fract(uTime * 0.45 + float(i) * 0.25);
            float r = ph * uR * 1.6;
            rings += smoothstep(0.06, 0.0, abs(d - r)) * (1.0 - ph) * (1.0 - ph);
          }
          float churn = smoothstep(0.75, 0.0, d);
          float edgeFade = smoothstep(uR, uR - 0.25, length(vP));
          float a = (rings * 0.35 + churn * 0.45 + drops * 0.55) * edgeFade;
          gl_FragColor = vec4(vec3(0.92, 0.98, 1.0) * uLight * a, a * 0.6);
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    rip.rotation.x = -Math.PI / 2; rip.position.set(P.pool.x, f + 0.03, P.pool.z); rip.renderOrder = 2;
    this._drops = rip.material.uniforms.uDrops.value; this._dropI = 0;
    group.add(rip);
    // soft standing mist at the base, two crossed billows that drift
    const mistMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.fallUniforms.uTime, uLight: this.fallUniforms.uLight },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uLight; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 q = vUv;
          float b = n(q * vec2(4.0, 3.0) + vec2(uTime * 0.15, -uTime * 0.35)) * 0.6 + n(q * vec2(9.0, 6.0) + vec2(-uTime * 0.2, -uTime * 0.6)) * 0.4;
          float shape = smoothstep(0.5, 0.15, abs(q.x - 0.5)) * smoothstep(1.0, 0.25, q.y) * smoothstep(0.0, 0.12, q.y);
          float a = shape * smoothstep(0.25, 0.85, b) * 0.38;
          gl_FragColor = vec4(vec3(0.93, 0.98, 1.0) * uLight * a, a);
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.9), mistMat);
      m.position.set(bottom.x, f + 0.85, bottom.z + 0.35);
      m.rotation.y = i ? 0.9 : -0.5;
      m.renderOrder = 4;
      group.add(m);
    }
    // a little spray-bow in the mist by day: a short shimmering arc of colour that comes and goes with the spray
    this.sprayBowU = { uTime: this.fallUniforms.uTime, uI: { value: 0 } };
    const sb = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.0), new THREE.ShaderMaterial({
      uniforms: this.sprayBowU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime, uI; varying vec2 vUv;
        void main(){
          if (uI < 0.005) discard;
          vec2 p = (vUv - vec2(0.5, 0.0)) * vec2(1.0, 0.75);
          float b = (length(p) / 0.62 - 0.8) / 0.14;
          if (b < 0.0 || b > 1.0) discard;
          vec3 c = clamp(vec3(abs(b * 6.0 - 3.0) - 1.0, 2.0 - abs(b * 6.0 - 2.0), 2.0 - abs(b * 6.0 - 4.0)), 0.0, 1.0);
          float edge = smoothstep(0.0, 0.3, b) * smoothstep(1.0, 0.7, b);
          float arc = smoothstep(0.02, 0.3, vUv.x) * smoothstep(0.98, 0.7, vUv.x) * smoothstep(0.0, 0.2, vUv.y); // only part of the arc shows, where the spray is
          float shimmer = 0.55 + 0.45 * sin(uTime * 1.3 + vUv.x * 7.0) * sin(uTime * 0.7 - vUv.y * 5.0);
          gl_FragColor = vec4(c * edge * arc * shimmer * uI * 0.32, 1.0);
        }`,
    }));
    sb.position.set(bottom.x - 0.5, f + 0.75, bottom.z + 0.9); sb.renderOrder = 5; sb.userData.noShadow = true; group.add(sb);
    // wet, glistening rock right behind the curtain
    const sheen = new THREE.Mesh(rockGeometry(31, { lumpy: 0.15, flat: 0.6 }), new THREE.MeshPhysicalMaterial({ map: stone.map, normalMap: stone.normal, color: '#6f7a72', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 }));
    sheen.position.set((top.x + bottom.x) / 2 + 0.05, (top.y + bottom.y) / 2, top.z - 0.45);
    sheen.scale.set(0.9, fallH * 0.55, 0.45);
    group.add(sheen);
  }

  _buildPlants(group, P, W, H, D, rnd) {
    const f = this.floorY;
    const fo = new Foliage(this.sway, { seed: 21 });
    // canopy: leaves hanging from the ceiling, denser at the edges so light comes through the middle
    for (let i = 0; i < 70; i++) {
      const x = (rnd() - 0.5) * (W + 1), z = -0.5 - rnd() * (D - 0.5);
      const edge = Math.abs(x) / (W / 2);
      if (edge < 0.45 && rnd() < 0.55 && z > -9) continue;
      fo.hang(rnd() < 0.5 ? 'broad' : rnd() < 0.5 ? 'palm' : 'monstera', new THREE.Vector3(x, H / 2 + 0.2, z), { count: 3 + Math.floor(rnd() * 3), size: [1.0, 2.0], color: rnd() < 0.5 ? '#9cc070' : '#7fa858' });
    }
    // around the tree base and back
    fo.clump('fern', new THREE.Vector3(P.trunk.x + 1.1, this.floorAt(P.trunk.x + 1.1, P.trunk.z + 1.0), P.trunk.z + 1.0), { count: 9, size: [1.2, 1.9], tilt: [0.5, 1.1], color: '#a6cf78' });
    fo.clump('monstera', new THREE.Vector3(-W / 2 + 0.6, this.floorAt(-W / 2 + 0.6, -6), -6), { count: 6, size: [1.4, 2.2], tilt: [0.3, 0.9], color: '#9cc77a' });
    fo.clump('palm', new THREE.Vector3(-W / 2 + 0.5, f, -12.8), { count: 7, size: [2.5, 3.6], tilt: [0.2, 0.8], color: '#b8d890' });
    fo.clump('broad', new THREE.Vector3(W / 2 - 0.4, this.floorAt(W / 2 - 0.4, -7.5), -7.5), { count: 7, size: [1.3, 2.0], tilt: [0.4, 1.0], color: '#9ccc78' });
    fo.clump('fern', new THREE.Vector3(W / 2 - 0.6, this.floorAt(W / 2 - 0.6, -9.2), -9.2), { count: 8, size: [1.2, 1.6], tilt: [0.6, 1.2], color: '#a6cf78' });
    fo.clump('fern', new THREE.Vector3(P.pool.x - 1.6, f, P.pool.z - 1.4), { count: 7, size: [1.1, 1.5], tilt: [0.5, 1.1], color: '#98c46a' });
    // foreground framing leaves, close to the glass (big parallax)
    fo.clump('monstera', new THREE.Vector3(-W / 2 + 0.2, this.floorAt(-W / 2 + 0.2, -1.4), -1.4), { count: 5, size: [1.6, 2.3], tilt: [0.5, 1.0], color: '#7fb062' });
    fo.clump('broad', new THREE.Vector3(W / 2 - 0.15, this.floorAt(W / 2 - 0.15, -1.6), -1.6), { count: 5, size: [1.2, 1.8], tilt: [0.5, 1.1], color: '#8fbc6c' });
    fo.clump('heart', new THREE.Vector3(-0.2 * W, f, -2.2), { count: 4, size: [0.6, 0.9], tilt: [0.7, 1.2], color: '#a6d080' });
    // ferns and leaves sprouting from the rock walls
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1;
      const y = f + 0.5 + rnd() * (H * 0.75), z = -0.8 - rnd() * (D - 1.5);
      const kinds = ['fern', 'broad', 'heart', 'palm'];
      const k = kinds[Math.floor(rnd() * kinds.length)];
      const n = 2 + Math.floor(rnd() * 3);
      for (let j = 0; j < n; j++) fo.leaf(k, new THREE.Vector3(side * (W / 2 + 0.05), y + (rnd() - 0.5) * 0.4, z + (rnd() - 0.5) * 0.6), -side * Math.PI / 2 + (rnd() - 0.5) * 1.2, 0.9 + rnd() * 0.6, (k === 'heart' ? 0.5 : 0.9) + rnd() * 0.7, new THREE.Color('#a8cc80').offsetHSL(0, 0, (rnd() - 0.5) * 0.15));
    }
    // dense swaying grass and fallen leaves over the floor
    const detail = this.engine?.quality?.detail ?? 1;
    const clear = (x, z) => Math.hypot(x - P.pool.x, z - P.pool.z) < P.poolR + 0.15 || Math.hypot(x - P.trunk.x, z - P.trunk.z) < 0.9;
    grassField(group, this.sway, {
      count: [400, 950, 1500][detail], seed: 11, size: [0.22, 0.5], root: '#1d3315', tip: '#93bb52',
      place: (r) => {
        const x = (r() - 0.5) * (W - 0.3), z = -0.35 - Math.pow(r(), 0.8) * (D - 1.2);
        if (clear(x, z)) return null;
        // clumpy: thin out in patches so the soil shows through
        if (Math.sin(x * 1.3 + z * 0.7) * Math.sin(z * 1.1 - x * 0.4) > 0.1 && r() < 0.85) return null;
        return { x, y: this.floorAt(x, z), z, dry: r() < 0.12 };
      },
    });
    leafLitter(group, {
      count: [200, 500, 800][detail], seed: 12,
      place: (r) => {
        const x = (r() - 0.5) * (W - 0.2), z = -0.3 - r() * (D - 1.0);
        if (clear(x, z)) return null;
        return { x, y: this.floorAt(x, z), z };
      },
    });
    // red heliconia-ish flowers near the ferns
    const flowerSpots = [[W / 2 - 0.9, -6.4], [-W / 2 + 1.1, -8.2], [P.pool.x - 1.2, P.pool.z + 1.6]];
    for (const [x, z] of flowerSpots) fo.clump('heart', new THREE.Vector3(x, this.floorAt(x, z) + 0.6, z), { count: 5, size: [0.35, 0.5], tilt: [0.6, 1.3], color: '#ff5a3a', colorVar: 0.06 });
    // leaves around the branch
    for (let i = 0; i < 16; i++) {
      const pt = this.branchCurve.getPointAt(0.25 + (i / 16) * 0.75);
      fo.hang(rnd() < 0.5 ? 'broad' : 'heart', pt, { count: 2, size: [0.7, 1.2], color: '#a4cc80' });
    }
    for (let i = 0; i < 6; i++) fo.hang('broad', this.branch2.getPointAt(0.4 + i * 0.1), { count: 2, size: [0.8, 1.2], color: '#a4cc80' });
    group.add(fo.build());
    this.foliage = fo;

    // hanging vines with little leaves
    const vineMat = swayMaterial(new THREE.MeshStandardMaterial({ color: '#4d6b2c', roughness: 0.9 }), this.sway, { amount: 1.4, freq: 0.7, useAttr: true });
    const vf = new Foliage(this.sway, { seed: 77 });
    const vineSpots = [[-0.4, -12.5, 6], [0.35, -13.2, 7.5], [-0.05, -13.4, 4.5], [-0.46, -4.5, 6.5], [0.45, -3.2, 5], [0.02, -10.5, 3.5]];
    for (const [fx, z, len] of vineSpots) {
      const x = fx * W, y0 = H / 2 + 0.2;
      const pts = [];
      for (let k = 0; k <= 6; k++) pts.push(new THREE.Vector3(x + Math.sin(k * 1.3 + fx * 9) * 0.25, y0 - (k / 6) * len, z + Math.cos(k * 0.9) * 0.15));
      const { geo, curve } = vineGeometry(pts, 0.035);
      group.add(new THREE.Mesh(geo, vineMat));
      for (let k = 1; k < 12; k++) {
        const pt = curve.getPointAt(k / 12);
        vf.leaf('heart', pt, rnd() * 6.3, Math.PI * 0.5 + (rnd() - 0.5), 0.28 + rnd() * 0.2, '#b4d88c');
      }
    }
    group.add(vf.build({ amount: 1.3 }));

    // fruit hanging in the canopy (decor) + mushrooms by the tree
    const fruitMat = new THREE.MeshPhysicalMaterial({ map: fruitTexture(), roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.35, sheen: 0.3 });
    // each fruit hangs from the branch on a thin stalk and swings gently in the breeze
    const stalkMat = new THREE.MeshStandardMaterial({ color: '#5a6a2a', roughness: 0.8 });
    this.hangFruit = [];
    for (let i = 0; i < 5; i++) {
      const pt = this.branchCurve.getPointAt(0.2 + i * 0.15);
      const piv = new THREE.Group(); piv.position.set(pt.x + (rnd() - 0.5) * 0.3, pt.y - 0.05, pt.z + (rnd() - 0.5) * 0.3);
      const len = 0.25 + rnd() * 0.25;
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, len, 5), stalkMat); stalk.position.y = -len / 2; piv.add(stalk);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), fruitMat);
      m.scale.set(1, 1.25, 1); m.position.y = -len - 0.18; m.castShadow = true; piv.add(m);
      group.add(piv);
      this.hangFruit.push({ piv, fruit: m, ph: rnd() * 6, f: 1.6 / Math.sqrt(len + 0.2), grow: 1 });
    }
    // a little troop of bonnet mushrooms at the roots: domed caps with a paler rim and gill fringe,
    // fibrous stems; merged into a few draws
    const mc = canvas(64, 64), mg = mc.getContext('2d');
    const mgr = mg.createLinearGradient(0, 0, 0, 64); mgr.addColorStop(0, '#8a3a1a'); mgr.addColorStop(0.6, '#d8673f'); mgr.addColorStop(0.9, '#f0b080'); mgr.addColorStop(1, '#f8e0c0');
    mg.fillStyle = mgr; mg.fillRect(0, 0, 64, 64);
    for (let k = 0; k < 40; k++) { mg.fillStyle = `rgba(90,30,10,${0.08 + rnd() * 0.1})`; mg.fillRect(rnd() * 64, 0, 1, 40 + rnd() * 24); }
    const capMat = new THREE.MeshStandardMaterial({ map: toTex(mc), roughness: 0.55, side: THREE.DoubleSide });
    const stemMat = new THREE.MeshStandardMaterial({ color: '#f0e4cc', roughness: 0.8 });
    const troop = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const a = 2.2 + i * 0.45, r = P.trunkR * 1.9 + (i % 2) * 0.2;
      const x = P.trunk.x + Math.cos(a) * r, z = P.trunk.z + Math.sin(a) * r * 0.8;
      const s = 0.12 + (i % 3) * 0.05, y0 = this.floorAt(x, z), lean = (rnd() - 0.5) * 0.3;
      const sp = []; for (let k = 0; k <= 6; k++) { const u = k / 6; sp.push(new THREE.Vector2(s * (0.42 - u * 0.12 + (k === 0 ? 0.08 : 0)), u * s * 1.6)); }
      const stem = new THREE.Mesh(new THREE.LatheGeometry(sp, 10), stemMat);
      stem.position.set(x, y0, z); stem.rotation.z = lean;
      const cp = []; for (let k = 0; k <= 10; k++) { const t = k / 10 * Math.PI * 0.5; cp.push(new THREE.Vector2(Math.sin(t) * s * (1 + 0.08 * Math.sin(t * 5)), Math.cos(t) * s * 0.75)); }
      cp.push(new THREE.Vector2(s * 0.92, -0.01)); cp.push(new THREE.Vector2(s * 0.3, 0.02));
      const cap = new THREE.Mesh(new THREE.LatheGeometry(cp.reverse(), 18), capMat);
      cap.position.set(x - Math.sin(lean) * s * 1.6, y0 + Math.cos(lean) * s * 1.55, z); cap.rotation.z = lean * 1.3;
      stem.castShadow = cap.castShadow = true;
      troop.add(stem, cap);
    }
    group.add(troop); bakeGroup(troop);
  }

  _buildRope(group) {
    if (!this.ropeTube) {
      this.ropeTube = new TubeChain(8, { radial: 6, radius: () => 0.045, material: this.ropeMat, smooth: 2 });
      this.ropePts = Array.from({ length: 8 }, () => new THREE.Vector3());
      const toggle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 8), new THREE.MeshStandardMaterial({ color: '#6b4a2c', roughness: 0.8 }));
      toggle.rotation.z = Math.PI / 2; toggle.castShadow = true;
      this.ropeToggle = new THREE.Group(); this.ropeToggle.add(toggle);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), this.ropeMat); this.ropeToggle.add(knot);
    }
    this.root.add(this.ropeTube.mesh, this.ropeToggle);
    this._updateRope(0);
  }

  _updateRope(dt) {
    const R = this.rope;
    // two-axis pendulum; the lemur's weight adds momentum
    const g = 9.8, L = R.len;
    const damp = R.load ? 0.08 : 0.25;
    R.vx += (-(g / L) * Math.sin(R.ax) - R.vx * damp) * dt;
    R.vz += (-(g / L) * Math.sin(R.az) - R.vz * damp) * dt;
    R.ax += R.vx * dt; R.az += R.vz * dt;
    // keep it inside the room
    R.ax = THREE.MathUtils.clamp(R.ax, -0.5, 0.6);
    R.az = THREE.MathUtils.clamp(R.az, -0.35, 0.35);
    const dirv = _v.set(Math.sin(R.az), -Math.cos(R.ax) * Math.cos(R.az), Math.sin(R.ax)).normalize();
    R.end.copy(R.anchor).addScaledVector(dirv, L);
    // slight sag/whip
    for (let i = 0; i < 8; i++) {
      const u = i / 7;
      this.ropePts[i].copy(R.anchor).addScaledVector(dirv, L * u);
      this.ropePts[i].x += Math.sin(u * Math.PI) * -R.vz * 0.25;
      this.ropePts[i].z += Math.sin(u * Math.PI) * -R.vx * 0.25;
    }
    this.ropeTube.update(this.ropePts);
    this.ropeToggle.position.copy(R.end);
    this.ropeToggle.rotation.set(R.ax, 0, -R.az);
  }

  _buildBall(group, P) {
    const B = this.ball;
    if (!B.mesh) {
      // a well-loved beach ball: vinyl panels with welded seams, white pole caps, a valve, grass and mud scuffs
      const c = canvas(512, 256), g = c.getContext('2d'), br = mulberry32(515);
      const bump = canvas(512, 256), bg = bump.getContext('2d');
      bg.fillStyle = '#808080'; bg.fillRect(0, 0, 512, 256);
      const cols = ['#e8423b', '#ffd23f', '#2f8fd8', '#ffffff', '#e8423b', '#ffd23f'];
      cols.forEach((col, i) => { g.fillStyle = col; g.fillRect((i * 512) / cols.length, 0, 512 / cols.length + 1, 256); });
      for (let i = 0; i <= cols.length; i++) {
        const x = (i * 512) / cols.length;
        g.fillStyle = 'rgba(60,30,20,0.35)'; g.fillRect(x - 1.5, 0, 3, 256);
        bg.fillStyle = '#c0c0c0'; bg.fillRect(x - 2.5, 0, 5, 256); bg.fillStyle = '#505050'; bg.fillRect(x - 0.7, 0, 1.4, 256);
      }
      // pole caps (lathe v runs pole to pole)
      for (const y of [0, 256]) { g.fillStyle = '#f4f0e8'; g.fillRect(0, y === 0 ? 0 : 240, 512, 16); bg.fillStyle = '#b0b0b0'; bg.fillRect(0, y === 0 ? 14 : 240, 512, 2); }
      g.fillStyle = '#e8e4dc'; g.fillRect(250, 3, 12, 6); // valve
      // scuffs: grass-green smudges and dusty mud on one side
      for (let i = 0; i < 70; i++) { g.fillStyle = br() < 0.6 ? `rgba(70,110,40,${0.05 + br() * 0.1})` : `rgba(90,70,40,${0.05 + br() * 0.12})`; g.beginPath(); g.ellipse(br() * 512, 128 + (br() - 0.5) * 180, 4 + br() * 16, 2 + br() * 6, br() * 3, 0, 7); g.fill(); }
      const bt = toTex(bump, { srgb: false, repeat: false });
      const mat = new THREE.MeshPhysicalMaterial({ map: toTex(c, { repeat: false }), bumpMap: bt, bumpScale: 1.2, roughness: 0.42, clearcoat: 0.8, clearcoatRoughness: 0.18 });
      B.mesh = new THREE.Mesh(new THREE.SphereGeometry(B.r, 28, 20), mat);
      B.mesh.castShadow = true;
      this.root.add(B.mesh);
      B.pos.set(P.sun.x + 1.2, 0, P.sun.z - 1.2);
      B.pos.y = this.floorAt(B.pos.x, B.pos.z) + B.r;
    }
  }

  /* ================================================================ creatures */
  spawn(saved) {
    const s = saved?.creatures?.[0];
    this.lemur = new Lemur(this, this.nav, { id: 1, name: this.config.lemur.name, ...(s || {}) });
    this.root.add(this.lemur.rig.group, this.lemur.rig.tail.mesh);
    this.creatures = [this.lemur];
  }

  /* ================================================================ frame */
  /** twisted three-strand rope: diagonal strands with fibre noise, shared by the swing, rails and lashings */
  _rope() {
    if (this.ropeMat) return this.ropeMat;
    const c = canvas(64, 64), g = c.getContext('2d');
    g.fillStyle = '#9a7a4a'; g.fillRect(0, 0, 64, 64);
    for (let k = -3; k < 6; k++) {
      const y0 = k * 21.3;
      const gr = g.createLinearGradient(0, y0, 0, y0 + 21); gr.addColorStop(0, '#6a4e2a'); gr.addColorStop(0.5, '#d8bc88'); gr.addColorStop(1, '#6a4e2a');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, y0); g.lineTo(64, y0 + 32); g.lineTo(64, y0 + 52); g.lineTo(0, y0 + 20); g.closePath(); g.fill();
    }
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,240,200' : '60,40,20'},0.15)`; g.fillRect(Math.random() * 64, Math.random() * 64, 3, 1); }
    const t = toTex(c); t.repeat.set(1, 30);
    return (this.ropeMat = new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 1.2, color: '#e8d8c0', roughness: 0.9 }));
  }

  _shroomGlow() {
    const k = this._shroomK || 0, b = 1 + (this._shroomKick || 0) * 1.6;
    this.shroomCapMat.emissiveIntensity = (0.05 + k * 2.6) * b; this.shroomStemMat.emissiveIntensity = k * 0.5 * b; this.shroomPoolMat.opacity = k * 0.35 * Math.min(b, 1.8);
  }

  _buildDragonfly(group) {
    // a dragonfly patrols the pool by day: darts, hovers, darts again; wings a shimmering blur
    const G = new THREE.Group();
    const body = new THREE.MeshPhysicalMaterial({ color: '#2ab8c8', metalness: 0.5, roughness: 0.25, iridescence: 1, iridescenceIOR: 1.6, emissive: '#1a6a78', emissiveIntensity: 0.6 });
    const ab = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.012, 0.42, 6), body); ab.rotation.x = Math.PI / 2; ab.position.z = -0.2; G.add(ab);
    const th = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), body); th.scale.z = 1.4; G.add(th);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshStandardMaterial({ color: '#2a5a3a', roughness: 0.2, metalness: 0.4 })); hd.scale.x = 1.4; hd.position.z = 0.06; G.add(hd);
    const wm = new THREE.MeshBasicMaterial({ color: '#e8f8ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, fog: false });
    const wings = [];
    for (const [sx, wz] of [[1, 0.02], [-1, 0.02], [1, -0.05], [-1, -0.05]]) {
      const piv = new THREE.Group(); piv.position.set(0, 0.02, wz);
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.07), wm); w.rotation.x = -Math.PI / 2; w.position.x = sx * 0.16; piv.add(w);
      G.add(piv); wings.push({ piv, sx });
    }
    G.scale.setScalar(1.8); group.add(G);
    const P = this.places;
    this.dfly = { G, wings, pos: new THREE.Vector3(P.pool.x, this.floorY + 0.8, P.pool.z), from: new THREE.Vector3(), to: new THREE.Vector3(), k: 1, hover: 1, yaw: 0 };
  }

  _updateDragonfly(dt, t) {
    const d = this.dfly; if (!d) return;
    const night = this.lighting?.night || 0, rain = this.rain?.k || 0;
    d.G.visible = night < 0.5 && rain < 0.5;
    if (!d.G.visible) return;
    const P = this.places;
    if (d.k >= 1) {
      d.hover -= dt;
      if (d.hover < 0) {
        const a = Math.random() * 6.28, r = Math.random() * (P.poolR + 0.6);
        d.from.copy(d.pos); d.to.set(P.pool.x + Math.cos(a) * r, this.floorY + 0.5 + Math.random() * 1.1, P.pool.z + Math.sin(a) * r * 0.8 + 0.4);
        d.k = 0; d.hover = 0.8 + Math.random() * 2.5;
        const ty = Math.atan2(d.to.x - d.from.x, d.to.z - d.from.z); d.yaw = ty;
      }
    } else {
      d.k = Math.min(1, d.k + dt / 0.35);
      const e = d.k * d.k * (3 - 2 * d.k);
      d.pos.lerpVectors(d.from, d.to, e);
    }
    let dy = d.yaw - d.G.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); d.G.rotation.y += dy * Math.min(1, dt * 14);
    d.G.position.set(d.pos.x + Math.sin(t * 7) * 0.015, d.pos.y + Math.sin(t * 5.3) * 0.02, d.pos.z);
    for (const w of d.wings) w.piv.rotation.z = w.sx * Math.sin(t * 60 + (w.piv.position.z > 0 ? 0 : 1.6)) * 0.6;
  }

  _buildFlock(group) {
    // now and then a small flock crosses the far canopy: parrots by day, bats by night (instanced, 2 draws)
    const N = 7, eye = this.engine.view.eyeDistance, z = -this.D - 9;
    const wing = new THREE.PlaneGeometry(0.62, 0.22); wing.translate(0.31, 0, 0); wing.rotateX(-Math.PI / 2);
    const body = new THREE.SphereGeometry(0.1, 8, 6); body.scale(0.8, 0.7, 2.4);
    this.flockMat = new THREE.MeshBasicMaterial({ color: '#2c3a2c', side: THREE.DoubleSide, fog: false });
    const wings = new THREE.InstancedMesh(wing, this.flockMat, N * 2), bodies = new THREE.InstancedMesh(body, this.flockMat, N);
    for (const m of [wings, bodies]) { m.frustumCulled = false; m.renderOrder = -8.5; m.userData.noShadow = true; m.count = 0; group.add(m); }
    this.flock = { wings, bodies, N, z, halfW: this.W / 2 * (eye - z) / eye * 1.1, yAt: this.floorY * (eye - z) / eye, next: 20 + Math.random() * 30, run: null };
  }

  _updateFlock(dt, t) {
    const F = this.flock; if (!F) return;
    const night = this.lighting?.night || 0;
    if (!F.run) {
      F.next -= dt;
      if (F.next < 0 && (this.rain?.k || 0) < 0.2) {
        const n = 3 + Math.floor(Math.random() * (F.N - 2)), dir = Math.random() < 0.5 ? 1 : -1, bats = night > 0.5;
        const H = this.H * (this.engine.view.eyeDistance - F.z) / this.engine.view.eyeDistance;
        F.run = { n, dir, bats, x: -dir * F.halfW, y: F.yAt + H * (0.4 + Math.random() * 0.12), sp: bats ? 3.2 : 2.6, birds: Array.from({ length: n }, (_, i) => ({ dx: -Math.ceil(i / 2) * 0.9, dz: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5, dy: (Math.random() - 0.5) * 0.4, ph: Math.random() * 6 })) };
        this.flockMat.color.set(bats ? '#0c1014' : '#2c3a2c');
      }
      F.wings.count = F.bodies.count = 0;
      return;
    }
    const R = F.run; R.x += R.dir * R.sp * dt;
    if (Math.abs(R.x) > F.halfW + 4) { F.run = null; F.next = 35 + Math.random() * 50; return; }
    const yaw = R.dir > 0 ? Math.PI / 2 - 0.75 : -Math.PI / 2 + 0.75; // a three-quarter view reads as wings, not edge-on strokes
    R.birds.forEach((b, i) => {
      const flapF = R.bats ? 13 : 9, glide = R.bats ? 1 : (Math.sin(t * 0.7 + b.ph) > 0.4 ? 0.25 : 1);
      const flap = Math.sin(t * flapF + b.ph) * 0.7 * glide;
      const wob = R.bats ? Math.sin(t * 3 + b.ph * 2) * 0.35 : Math.sin(t * 1.3 + b.ph) * 0.12;
      _v.set(R.x + R.dir * b.dx, R.y + b.dy + wob + Math.sin(t * flapF + b.ph + 1.5) * 0.04, F.z + b.dz);
      _fq.setFromEuler(new THREE.Euler(0, yaw, 0));
      _fm.compose(_v, _fq, _fs.set(1.4, 1.4, 1.4)); F.bodies.setMatrixAt(i, _fm);
      for (let k = 0; k < 2; k++) {
        const sgn = k ? -1 : 1;
        _fq.setFromEuler(new THREE.Euler(0, yaw, sgn * flap, 'YXZ'));
        _fm.compose(_v, _fq, _fs.set(sgn * 1.4, 1.4, 1.4)); F.wings.setMatrixAt(i * 2 + k, _fm);
      }
    });
    F.bodies.count = R.n; F.wings.count = R.n * 2;
    F.bodies.instanceMatrix.needsUpdate = F.wings.instanceMatrix.needsUpdate = true;
  }

  _buildFrog(group) {
    // a little tree frog on the pool's front stones: throat pumping, croaks at night and in the rain, plops into the water if Mango comes close
    const P = this.places, f = this.floorY;
    const skin = new THREE.MeshPhysicalMaterial({ color: '#4fae3a', roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.3 });
    const belly = new THREE.MeshStandardMaterial({ color: '#e8e0a8', roughness: 0.5 });
    const F = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), skin); body.scale.set(1, 0.7, 1.25); body.position.set(0, 0.09, -0.02); body.rotation.x = -0.35; F.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), skin); head.scale.set(1.25, 0.75, 1); head.position.set(0, 0.13, 0.09); F.add(head);
    const throatM = belly.clone(); throatM.userData.noBake = true;
    const throat = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), throatM); throat.position.set(0, 0.075, 0.12); F.add(throat);
    const eyeM = new THREE.MeshStandardMaterial({ color: '#e04a1a', roughness: 0.1 }), pupM = new THREE.MeshBasicMaterial({ color: '#000' });
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), eyeM); e.position.set(sx * 0.065, 0.185, 0.1); F.add(e);
      const pp = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), pupM); pp.scale.set(1, 0.5, 1); pp.position.set(sx * 0.075, 0.19, 0.135); F.add(pp);
      const thigh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), skin); thigh.scale.set(0.7, 0.6, 1.5); thigh.position.set(sx * 0.11, 0.05, -0.06); thigh.rotation.y = sx * 0.4; F.add(thigh);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.09, 6), skin); arm.position.set(sx * 0.07, 0.04, 0.12); arm.rotation.z = sx * 0.2; F.add(arm);
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 5), belly); toe.position.set(sx * 0.08, 0.005, 0.14); F.add(toe);
    }
    F.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    bakeGroup(F); // one draw per material; only the throat moves
    F.scale.setScalar(1.7);
    group.add(F);
    const a = Math.PI * 0.62, rr = P.poolR + 0.12;
    const rock = new THREE.Vector3(P.pool.x + Math.cos(a) * rr, 0, P.pool.z + Math.sin(a) * rr); rock.y = this.floorAt(rock.x, rock.z) + 0.1;
    F.position.copy(rock);
    const tongue = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 5), new THREE.MeshStandardMaterial({ color: '#ff6a8a', roughness: 0.3 }));
    tongue.geometry.translate(0, 0.5, 0); tongue.visible = false; group.add(tongue);
    this.frog = { F, throat, rock, tongue, snap: 0, snapCd: 0, state: 'sit', t: 0, wait: 8, croak: 0, hop: null, yaw: Math.atan2(-Math.cos(a), 1.2) * 0.4 };
  }

  _updateFrog(dt, t) {
    const g = this.frog; if (!g) return;
    const P = this.places, l = this.lemur;
    const near = l && Math.hypot(l.pos.x - g.rock.x, l.pos.z - g.rock.z) < 1.9;
    g.wait -= dt;
    const water = (dx, dz) => new THREE.Vector3(P.pool.x + dx, this.floorY - 0.05, P.pool.z + dz);
    if (g.state === 'sit') {
      // a croak now and then: more at night and in the rain
      const chorus = (this.lighting?.night || 0) * 0.6 + (this.rain?.k || 0);
      if (g.croak <= 0 && Math.random() < dt * (0.03 + chorus * 0.25)) { g.croak = 1.2; this.audio?.voice?.({ base: 180, slide: 0.7, dur: 0.12, gain: 0.03, type: 'square', count: 2 }); }
      // the dragonfly strays too close: a lightning tongue flick (always a near miss) and it darts off
      const df = this.dfly; g.snapCd -= dt;
      if (df?.G.visible && g.snap <= 0 && g.snapCd < 0) {
        g.F.localToWorld(_v.set(0, 0.1, 0.16));
        if (_v.distanceTo(df.pos) < 1.0) { g.snap = 0.28; g.snapCd = 6; g.mouth = _v.clone(); g.aim = df.pos.clone(); }
      }
      if (g.snap > 0) {
        g.snap -= dt; const k = Math.sin((1 - g.snap / 0.28) * Math.PI);
        const dir = _v2.subVectors(g.aim, g.mouth); const L = dir.length() * 0.85 * k; dir.normalize();
        g.tongue.visible = L > 0.02; g.tongue.position.copy(g.mouth); g.tongue.quaternion.setFromUnitVectors(_up, dir); g.tongue.scale.set(1, L, 1);
        if (g.snap < 0.14 && this.dfly.k >= 1) this.dfly.hover = 0;
        if (g.snap <= 0) g.tongue.visible = false;
      }
      if (near || g.wait < -40 - Math.random() * 60) { g.state = 'hop'; g.hop = { from: g.F.position.clone(), to: water(-0.3, 0.2), k: 0, into: true }; }
    } else if (g.state === 'hop') {
      const h = g.hop; h.k = Math.min(1, h.k + dt / 0.45);
      g.F.position.lerpVectors(h.from, h.to, h.k); g.F.position.y += Math.sin(h.k * Math.PI) * 0.45;
      g.F.rotation.x = (h.into ? 0.5 : -0.3) * Math.sin(h.k * Math.PI);
      if (h.k >= 1) {
        if (h.into) { this.addRipple(h.to.x, h.to.z); this.audio?.tap?.(520); g.F.visible = false; g.state = 'swim'; g.wait = 12 + Math.random() * 15; }
        else { g.state = 'sit'; g.wait = 0; g.F.rotation.x = 0; }
      }
      return;
    } else if (g.state === 'swim') {
      if (g.wait < 0 && !near) { const from = water(-0.2, 0.3); this.addRipple(from.x, from.z); g.F.visible = true; g.state = 'hop'; g.hop = { from, to: g.rock.clone(), k: 0, into: false }; }
      return;
    }
    g.croak = Math.max(0, g.croak - dt);
    const sac = g.croak > 0 ? Math.abs(Math.sin(g.croak * Math.PI * 2.5)) : 0;
    g.throat.scale.setScalar(1 + Math.sin(t * 5) * 0.08 + sac * 0.9);
    g.F.position.copy(g.rock); g.F.rotation.set(0, g.yaw, 0);
  }

  _buildGlowShrooms(group) {
    // little clusters of glowing fungi at the tree roots and the edges: pale by day, they light the floor at night
    const f = this.floorY, rnd = mulberry32(77), stems = [], caps = [];
    const T = this.places.trunk;
    const spots = [[T.x + 0.85, T.z + 0.55, 6], [T.x - 0.7, T.z + 0.75, 4], [-3.05, -4.6, 5], [3.1, -8.4, 5], [-0.9, -3.4, 3]];
    for (const [cx, cz, n] of spots) {
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.28, rr = rnd() * 0.45, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
        const h = 0.3 + rnd() * 0.45, cr = 0.13 + rnd() * 0.15, lean = (rnd() - 0.5) * 0.35;
        const st = new THREE.CylinderGeometry(cr * 0.22, cr * 0.3, h, 6, 1, true); st.translate(0, h / 2, 0); st.rotateZ(lean); st.translate(x, f, z); stems.push(st);
        const cp = new THREE.SphereGeometry(cr, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2); cp.scale(1, 0.55, 1);
        cp.translate(-Math.sin(lean) * h, Math.cos(lean) * h - cr * 0.05, 0); cp.translate(x, f, z); caps.push(cp);
      }
    }
    this.shroomStemMat = new THREE.MeshStandardMaterial({ color: '#d8e0c8', roughness: 0.7, emissive: '#3affb0', emissiveIntensity: 0 });
    const capTex = (() => { /* crown darker and greener, pale rim, a scatter of tiny freckles (sphere uv: canvas top half = upper hemisphere) */
      const c = canvas(64, 128), g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64), r = mulberry32(9);
      gr.addColorStop(0, '#6f9a74'); gr.addColorStop(0.55, '#b9dcb4'); gr.addColorStop(0.9, '#eef6e4'); gr.addColorStop(1, '#f6fbef');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64); g.fillStyle = '#f6fbef'; g.fillRect(0, 64, 64, 64);
      for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(250,255,240,${0.5 + r() * 0.4})`; const y = r() * 40; g.beginPath(); g.arc(r() * 64, y, 0.6 + r() * 1.3, 0, 7); g.fill(); }
      return toTex(c, { repeat: false });
    })();
    this.shroomCapMat = new THREE.MeshStandardMaterial({ map: capTex, emissiveMap: capTex, color: '#d8f0d0', roughness: 0.45, emissive: '#5affd0', emissiveIntensity: 0, side: THREE.DoubleSide });
    const sm = new THREE.Mesh(mergeGeometries(stems), this.shroomStemMat), cm = new THREE.Mesh(mergeGeometries(caps), this.shroomCapMat);
    sm.castShadow = cm.castShadow = false; sm.receiveShadow = cm.receiveShadow = true;
    group.add(sm, cm);
    // a soft pool of their light on the ground under each cluster
    const c = canvas(64, 64), g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(120,255,210,0.9)'); rg.addColorStop(1, 'rgba(120,255,210,0)'); g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    this.shroomPoolMat = new THREE.MeshBasicMaterial({ map: toTex(c, { repeat: false }), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (const [cx, cz, n] of spots) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.shroomPoolMat); const sz = 0.9 + n * 0.12;
      m.scale.set(sz, sz, 1); m.rotation.x = -Math.PI / 2; m.position.set(cx, f + 0.03, cz); m.userData.noShadow = true; m.renderOrder = 2;
      group.add(m);
    }
  }

  _buildRain(group, W, H, D) {
    // a passing tropical shower every few minutes: slanting streaks in two depth sheets, rings on the pool
    this.rainU = { uTime: { value: 0 }, uI: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.rainU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uI; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float streaks(vec2 uv, float cols, float sp, float len){
          uv.x += uv.y * 0.08; vec2 g = vec2(uv.x * cols, uv.y * cols * 0.12 + uTime * sp);
          vec2 id = floor(g), f = fract(g); float r = h(id);
          if (r > 0.35) return 0.0;
          float x = abs(f.x - 0.5 - (h(id + 1.7) - 0.5) * 0.6);
          return smoothstep(0.06, 0.0, x) * smoothstep(0.0, len, f.y) * smoothstep(1.0, 1.0 - len * 0.2, f.y); }
        void main(){
          if (uI < 0.01) discard;
          float a = streaks(vUv, 90.0, 2.6, 0.7) * 0.6 + streaks(vUv + 0.31, 55.0, 2.0, 0.8);
          gl_FragColor = vec4(vec3(0.75, 0.85, 0.9) * a * 0.32 * uI, 1.0);
        }`,
    });
    for (const z of [-2.5, -7.5]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.1, H * 1.1), mat);
      m.position.set(0, 0, z); m.userData.noShadow = true; m.renderOrder = 5; m.frustumCulled = false;
      group.add(m);
    }
    this.rain = { next: 90 + Math.random() * 120, until: 0, k: 0 };
  }

  tick(dt, t) {
    this._updateFrog(dt, t);
    this._updateFlock(dt, t);
    this._updateDragonfly(dt, t);
    if (this.rainU) { // passing showers: fade in, rain ~40 s, fade out; pool gets rain rings
      const R = this.rain; this.rainU.uTime.value = t;
      if (t > R.next && t > R.until) { R.until = t + 35 + Math.random() * 20; R.next = R.until + 150 + Math.random() * 200; }
      const want = t < R.until ? 1 : 0; R.k += (want - R.k) * Math.min(1, dt * 0.4);
      // the rainbow: once a daytime shower thins out, glow for ~40 s then fade
      if (R.k > 0.5) R.bowArm = true;
      if (R.bowArm && R.k < 0.35) { R.bowArm = false; R.bowUntil = t + 40; }
      const bowWant = t < (R.bowUntil || 0) ? Math.max(0, 1 - (this.lighting?.night || 0) * 2) : 0;
      R.bow = (R.bow || 0) + (bowWant - (R.bow || 0)) * Math.min(1, dt * 0.25);
      if (this.bowU) this.bowU.uI.value = R.bow;
      if (this.glass) this.glass.uniforms.uRain.value = R.k; // drops bead and run down the front glass
      if (this.sprayBowU) this.sprayBowU.uI.value = Math.max(0, 1 - (this.lighting?.night || 0) * 2) * (1 - R.k);
      this.rainU.uI.value = R.k;
      this.audio?.setRain(R.k);
      // things stay wet for a while after the shower: glossier and a touch darker, then slowly dry
      R.wet = Math.max(R.k, (R.wet || 0) - dt / 90);
      if (this.wetMats && Math.abs((R.wetShown ?? -1) - R.wet) > 0.01) { R.wetShown = R.wet; for (const e of this.wetMats) { const m = e[0]; e[2] ||= m.color.clone(); m.roughness = e[1] - R.wet * 0.5; m.color.copy(e[2]).multiplyScalar(1 - R.wet * 0.28); } }
      // raindrops splashing on the ground and the deck
      if (R.k > 0.25) for (let i = 0, n = Math.floor(dt * 14 * R.k + Math.random()); i < n; i++) {
        const onDeck = Math.random() < 0.25, P = this.places;
        let x, z, y;
        if (onDeck) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * (P.deckR - 0.2); x = P.deck.x + Math.cos(a) * r; z = P.deck.z + Math.sin(a) * r; y = P.deck.y + 0.08; }
        else { x = (Math.random() - 0.5) * (this.W - 1.2); z = -1.5 - Math.random() * (this.D - 3.5); y = this.floorAt(x, z) + 0.05; if (Math.hypot(x - P.pool.x, z - P.pool.z) < P.poolR) continue; }
        for (let k = 0; k < 2; k++) this.sparks.spawn(_v.set(x, y, z), _v2.set((Math.random() - 0.5) * 0.8, 0.8 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8), { life: 0.3, size: 0.035, color: '#dff2ff', alpha: 0.7, gravity: 6, drag: 0.5 });
      }
      if (R.k > 0.3 && Math.random() < dt * 6 * R.k) { const P = this.places.pool, a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * this.places.poolR * 0.9; this.addRipple(P.x + Math.cos(a) * rr, P.z + Math.sin(a) * rr); }
    }
    if (this.hangFruit) { // now and then a ripe one lets go by itself (and slowly grows back)
      this._ripeT = (this._ripeT ?? 200 + Math.random() * 200) - dt;
      for (const h of this.hangFruit) if (h.grow < 1) { h.grow = Math.min(1, h.grow + dt / 150); h.fruit.scale.set(h.grow, h.grow * 1.25, h.grow); h.fruit.visible = h.grow > 0.05; }
      if (this._ripeT < 0 && this.fruits.length < 2) {
        this._ripeT = 240 + Math.random() * 240;
        const ripe = this.hangFruit.filter((h) => h.grow >= 1); const h = ripe[Math.floor(Math.random() * ripe.length)];
        if (h) {
          h.fruit.getWorldPosition(_v); this.onFeed(_v.x, Math.max(_v.z, -this.D + 1.6));
          const fr = this.fruits[this.fruits.length - 1]; if (fr) { fr.pos.y = _v.y; fr.mesh.position.copy(fr.pos); }
          h.grow = 0; h.fruit.visible = false; this.audio?.tap?.(300);
        }
      }
    }
    if (this.hangFruit) { const gust = 1 + (this.sway?.uGust.value || 0); for (const h of this.hangFruit) { h.piv.rotation.z = Math.sin(t * h.f + h.ph) * 0.06 * gust; h.piv.rotation.x = Math.sin(t * h.f * 0.8 + h.ph * 1.3) * 0.04 * gust; } }
    const L = this.lighting;
    if (this.motes) { this.motes.update(t); this.flies.update(t); }
    { // Mango's eyes follow a leaf that drifts down close by
      const l = this.lemur, LF = this.leavesFalling;
      if (l && LF && l.lookUntil < l.t && Math.random() < dt * 0.6) {
        l.rig.head.getWorldPosition(_v);
        const lf = LF.list.find((q) => q.pos.y > this.floorY + 0.3 && q.pos.distanceTo(_v) < 2.6);
        if (lf) { l.lookAt = lf.pos; l.lookUntil = l.t + 2.2; }
      }
    }
    if (this.butterflies?.group.visible) watchNearby(this.butterflies.list, this.lemur, dt, { rate: 0.3 });
    if (this.butterflies?.group.visible && Math.random() < dt * 0.3) { // a butterfly dancing right past his nose: up on his hind legs to reach for it
      const l = this.lemur; l.rig.head.getWorldPosition(_v);
      const b = this.butterflies.list.find((q) => !q.perch && q.pos.distanceTo(_v) < 1.3 && q.pos.y > _v.y - 0.2);
      if (b && l.surface === 'floor' && l.plan[0]?.type !== 'pose' && l._interruptible()) l.plan.unshift({ type: 'pose', pose: 'upright', dur: 1.4, look: b.pos });
    }
    if (this.dfly?.G.visible) watchNearby([this.dfly], this.lemur, dt, { r: 2.2, rate: 0.4, dur: 1.5 });
    if (this.shroomCapMat) { // the glow-mushrooms brighten when Mango brushes past them, then slowly settle
      const l = this.lemur, near = l && Math.hypot(l.pos.x + 0.9, l.pos.z + 3.4) < 1.25 && l.pos.y < this.floorY + 0.5;
      if (near && !this._shroomNear) this._shroomKick = 1;
      this._shroomNear = near;
      if (this._shroomKick > 0) { this._shroomKick = Math.max(0, this._shroomKick - dt * 0.4); this._shroomGlow(); }
    }
    if (this.flies) { // some nights the fireflies fall into step and flash in rolling waves for a while
      const S = this._sync || (this._sync = { next: 40 + Math.random() * 60, until: 0, k: 0 });
      const night = this.lighting?.night || 0;
      if (t > S.next && night > 0.6) { S.until = t + 20 + Math.random() * 15; S.next = S.until + 90 + Math.random() * 120; }
      S.k += ((t < S.until ? 1 : 0) - S.k) * Math.min(1, dt * 0.5);
      this.flies.uniforms.uSync.value = S.k;
    }
    eyeshine(this.lemur?.rig, this.engine.view.camera.position, this.lighting?.night || 0, dt); // amber eyeshine at night when he looks your way
    headVisit(this.butterflies, this.lemur, this._bfVisit || (this._bfVisit = {}), dt);
    this.butterflies?.update(dt, t); this.leavesFalling?.update(dt, t, 0.15 + this.sway.uGust.value * 0.3);
    if (this.butterflies) this.butterflies.group.visible = L.night < 0.6;
    if (this.lanternMoths) { this.lanternMoths.group.visible = L.night > 0.5; if (this.lanternMoths.group.visible) this.lanternMoths.update(dt, t); }
    this.fallUniforms.uTime.value = t;
    this.waterNormal.offset.set(t * 0.02, t * 0.013);
    this._updateRope(dt);
    this._updateBall(dt);
    this._updateFruit(dt);
    // spray where the water lands
    this.splashT -= dt;
    if (this.splashT < 0 && this.fallBottom) {
      this.splashT = 0.06;
      const b = this.fallBottom;
      this.puffs.spawn(_v.set(b.x + (Math.random() - 0.5) * 0.9, b.y + 0.05, b.z + 0.2), _v2.set((Math.random() - 0.5) * 0.6, 1 + Math.random() * 1.2, 0.3 + Math.random() * 0.6),
        { life: 1.2, size: 0.25, grow: 0.5, color: '#eaf8ff', alpha: 0.28 * (0.6 + L.motes * 0.4), gravity: 2, drag: 1.2 });
    }
    // fireflies drift toward a still finger at night
    if (L.fireflies > 0.3 && this.finger.active && Math.random() < dt * 3) {
      this.sparks.spawn(this.finger.pos.clone().add(_v.set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2)), _v2.set(0, 0, 0), { life: 2.5, size: 0.1, color: '#d8ff7a', alpha: 0.9, drag: 0.1 });
    }
  }

  applyLighting(L) {
    const rk = this.rain?.k || 0; // a passing shower greys the light and hides the sunbeams
    this.backdropMats?.forEach((m) => m.color.copy(L.backdrop).multiplyScalar(1 - rk * 0.3));
    if (rk > 0.001) this.sun.intensity *= 1 - rk * 0.45;
    if (this.sway.uTrans) this.sway.uTrans.value = 0.7 * (1 - L.night);
    if (this.shafts) { const u = this.shafts.userData.uniforms; u.uI.value = (L.shafts * 0.16 + L.night * 0.07) * (1 - rk * 0.85); u.uColor.value.set('#fff3cf').lerp(_moonTint, L.night); }
    if (this.motes) { this.motes.uniforms.uLight.value = L.motes; this.flies.uniforms.uLight.value = L.fireflies; }
    if (this.shroomCapMat) { this._shroomK = L.night; this._shroomGlow(); }
    if (this.lanternLight) this.lanternLight.intensity = L.lantern * 6;
    if (this.lanternMat) this.lanternMat.emissiveIntensity = 0.3 + L.lantern * 2.6;
    if (this.windowMat) this.windowMat.emissiveIntensity = L.lantern * 1.6;
    if (this.fallUniforms) { this.fallUniforms.uLight.value = 0.14 + (1 - L.night) * 0.86; this.fallUniforms.uTint.value.set('#e8fbff').lerp(_moonTint, L.night * 0.7); }
    if (this.poolMat) this.poolMat.color.copy(L.water);
    if (this.wallRockMat && this.rockMats && !this.rockMats.includes(this.wallRockMat)) this.rockMats.push(this.wallRockMat);
    this.rockMats?.forEach((m) => m.emissive.setRGB(0.55, 0.7, 0.45).multiplyScalar(0.06 + (1 - L.night) * 0.32));
  }

  /* ================================================================ objects */
  _updateBall(dt) {
    const B = this.ball, nav = this.nav;
    if (!B.mesh || !nav) return;
    B.vel.y -= 9.8 * dt;
    B.pos.addScaledVector(B.vel, dt);
    const gy = this.floorAt(B.pos.x, B.pos.z) + B.r;
    if (B.pos.y < gy) {
      B.pos.y = gy;
      if (B.vel.y < -1) { B.sqV = (B.sqV || 0) + Math.min(6, -B.vel.y * 1.6); B.vel.y *= -0.45; this.audio?.tap(220); } else B.vel.y = 0;
      B.vel.x *= Math.exp(-dt * 1.2); B.vel.z *= Math.exp(-dt * 1.2);
    }
    const b = nav.bounds;
    if (B.pos.x < b.minX - 0.3 || B.pos.x > b.maxX + 0.3) { B.vel.x *= -0.6; B.pos.x = THREE.MathUtils.clamp(B.pos.x, b.minX - 0.3, b.maxX + 0.3); }
    if (B.pos.z < b.minZ || B.pos.z > -0.5) { B.vel.z *= -0.6; B.pos.z = THREE.MathUtils.clamp(B.pos.z, b.minZ, -0.5); }
    for (const o of nav.obstacles) {
      const dx = B.pos.x - o.x, dz = B.pos.z - o.z, d = Math.hypot(dx, dz), r = o.r * 0.8 + B.r;
      if (d < r && d > 1e-4) {
        B.pos.x = o.x + (dx / d) * r; B.pos.z = o.z + (dz / d) * r;
        const vn = (B.vel.x * dx + B.vel.z * dz) / d;
        if (vn < 0) { B.vel.x -= 1.6 * vn * dx / d; B.vel.z -= 1.6 * vn * dz / d; }
      }
    }
    // roll
    const sp = Math.hypot(B.vel.x, B.vel.z);
    if (sp > 0.01) {
      _v.set(B.vel.z, 0, -B.vel.x).normalize();
      B.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(_v, (sp * dt) / B.r));
    }
    /* squash on landing: a damped spring on vertical scale, applied in world space so it stays upright as the ball spins */
    B.sq = B.sq || 0; B.sqV = B.sqV || 0;
    B.sqV += (-B.sq * 260 - B.sqV * 14) * dt; B.sq += B.sqV * dt; B.sq = THREE.MathUtils.clamp(B.sq, -0.25, 0.25);
    B.mesh.matrixAutoUpdate = false;
    const m = B.mesh.matrix.makeRotationFromQuaternion(B.mesh.quaternion), k = B.sq;
    m.premultiply(_sqM.makeScale(1 + k * 0.5, 1 - k, 1 + k * 0.5));
    m.setPosition(B.pos.x, B.pos.y - B.r * Math.max(0, k), B.pos.z);
    B.mesh.position.copy(B.pos);
  }

  collide(dt) { const l = this.lemur; if (l) bumpBall(l, this.ball, { len: 0.8, r: 0.27, floorY: this.floorAt(l.pos.x, l.pos.z), onFloor: l.surface === 'floor', dt }); }
  kickBall(dir, power = 3) {
    const B = this.ball;
    B.vel.x += dir.x * power; B.vel.z += dir.z * power; B.vel.y += power * 0.45;
    haptic(6);
    this.audio?.tap(300);
  }

  onFeed(x, z) {
    if (this.fruits.length >= 3) { this.engine.ui?.toast(`${this.lemur.name} has plenty for now`); return; }
    if (x === undefined) { x = (Math.random() - 0.5) * this.W * 0.6; z = -2.5 - Math.random() * 5; }
    const tints = ['#ffffff', '#ffe8d0', '#fff4c0', '#ffd8c8'];
    const mat = new THREE.MeshPhysicalMaterial({ map: fruitTexture(), color: tints[Math.floor(Math.random() * tints.length)], roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.35 });
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), mat); body.scale.set(1, 1.25, 0.95);
    const leafMat = this._fruitLeafMat || (this._fruitLeafMat = new THREE.MeshStandardMaterial({ color: '#4f8a2a', roughness: 0.6, side: THREE.DoubleSide }));
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 4), leafMat); leaf.scale.set(0.035, 0.008, 0.11); leaf.position.set(0.04, 0.215, 0.05); leaf.rotation.set(0.4, 0.6, 0.3);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.07, 5), new THREE.MeshStandardMaterial({ color: '#5a4020', roughness: 0.9 })); stalk.position.y = 0.23;
    g.add(body, leaf, stalk); g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const fr = { mesh: g, pos: new THREE.Vector3(x, this.H / 2 - 0.4, z), vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0, 0), spin: (Math.random() - 0.5) * 6, landed: false, held: false, bites: 0, id: Math.random() };
    g.position.copy(fr.pos);
    this.root.add(g);
    this.fruits.push(fr);
    // a few leaves flutter down with it
    for (let i = 0; i < 4; i++) this.puffs.spawn(fr.pos.clone().add(_v.set((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8)), _v2.set((Math.random() - 0.5) * 0.6, -0.4, 0), { life: 3.5, size: 0.14, color: '#7fae4c', alpha: 0.9, gravity: 0.25, drag: 1.5, floor: this.floorY + 0.05 });
    this.audio?.whoosh({ freq: 1600, dur: 0.4, gain: 0.05 });
    haptic(6);
  }

  _updateFruit(dt) {
    const deck = this.nav?.deck;
    for (const fr of this.fruits) {
      if (fr.held) continue;
      if (!fr.landed) {
        fr.vel.y -= 9.8 * dt;
        fr.pos.addScaledVector(fr.vel, dt);
        fr.mesh.rotation.z += fr.spin * dt;
        let gy = this.floorAt(fr.pos.x, fr.pos.z) + 0.2;
        const onDeck = deck && Math.hypot(fr.pos.x - deck.c.x, fr.pos.z - deck.c.z) < deck.r + 0.3 && fr.pos.y > deck.y - 0.2;
        if (onDeck) gy = deck.y + 0.2;
        if (fr.pos.y < gy) {
          fr.pos.y = gy;
          if (fr.vel.y < -2) { fr.vel.y *= -0.3; fr.vel.x += (Math.random() - 0.5) * 0.8; fr.vel.z += (Math.random() - 0.5) * 0.8; this.audio?.tap(180); }
          else { fr.landed = true; fr.onDeck = onDeck; fr.mesh.rotation.z = Math.PI / 2 * (Math.random() < 0.5 ? 1 : -1); }
        }
        fr.pos.x = THREE.MathUtils.clamp(fr.pos.x, -this.W / 2 + 0.4, this.W / 2 - 0.4);
        fr.mesh.position.copy(fr.pos);
      }
    }
  }

  removeFruit(fr) {
    this.root.remove(fr.mesh);
    fr.mesh.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.fruits = this.fruits.filter((x) => x !== fr);
  }

  handleTap(info) {
    const ray = info.ray;
    // the lemur itself
    const c = this.creatureAtRay(ray, 1.0);
    if (c) { c.onPoked(); haptic(10); return true; }
    const fr = this.frog;
    if (fr?.F.visible && fr.state === 'sit' && this.rayDist(ray, fr.F.position) < 0.5) { // poke the frog: a croak, and sometimes a plop
      fr.croak = 1.2; this.audio?.voice?.({ base: 200, slide: 0.7, dur: 0.12, gain: 0.04, type: 'square', count: 2 });
      if (Math.random() < 0.4) fr.wait = -999; this.lemur?._glance?.(fr.F.position, 2); haptic(6); return true;
    }
    // the ball
    if (this.rayDist(ray, this.ball.pos) < this.ball.r + 0.35) {
      const d = _v.copy(ray.dir).setY(0).normalize();
      this.kickBall(d, 3.2);
      this.lemur?.notice(this.ball.pos, 'ball');
      return true;
    }
    // the rope: nudge it
    const R = this.rope;
    for (let i = 2; i < 8; i++) {
      if (this.rayDist(ray, this.ropePts[i]) < 0.35) { R.vx += 0.6 * (R.ax > 0 ? -1 : 1) + 0.4; R.vz += (Math.random() - 0.5) * 0.4; haptic(6); this.lemur?.notice(R.end, 'rope'); return true; }
    }
    // the pool: splash
    const ph = this.hitY(ray, this.floorY);
    if (ph && Math.hypot(ph.x - this.places.pool.x, ph.z - this.places.pool.z) < this.places.poolR) {
      this.addRipple(ph.x, ph.z); setTimeout(() => this.addRipple(ph.x + 0.05, ph.z - 0.03), 180);
      for (let i = 0; i < 18; i++) this.puffs.spawn(ph, _v.set((Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2), { life: 0.9, size: 0.12, color: '#e8fbff', alpha: 0.7, gravity: 9, drag: 0.3 });
      this.audio?.whoosh({ freq: 900, dur: 0.35, gain: 0.08 });
      haptic(8);
      return true;
    }
    // the canopy: shake loose a fruit
    if (info.ndc.y > 0.78) {
      const p = this.pointAtDepth(ray, -2.5 - Math.random() * 4);
      this.onFeed(THREE.MathUtils.clamp(p.x, -this.W / 2 + 0.6, this.W / 2 - 0.6), p.z);
      return true;
    }
    return false;
  }

  /** A ring spreading across the pool from a world-space point. */
  addRipple(x, z) {
    if (!this._drops) return;
    const P = this.places.pool;
    this._drops[this._dropI++ % this._drops.length].set(x - P.x, -(z - P.z), this.fallUniforms.uTime.value);
  }

  serializeExtra() { return {}; }
  resetExtra() { for (const fr of [...this.fruits]) this.removeFruit(fr); this.lemur?.dispose(); }

  dispose() { super.dispose(); }
}

/* ================================================================== textures */
const _layers = {};
/** one layer of rainforest: trunks, then clusters of real leaf shapes from the leaf atlas, fading with distance */
function forestLayerTexture(li, haze) {
  if (_layers[li]) return _layers[li];
  const w = 512, h = 1024;
  const c = canvas(w, h), g = c.getContext('2d');
  const rnd = mulberry32(100 + li * 7);
  const atlas = leafAtlas(), img = atlas.map.image, kinds = ['broad', 'monstera', 'fern', 'palm', 'heart', 'grass'];
  const cw = img.width / kinds.length, chh = img.height;
  const stamp = (kind, x, y, size, rot, flip = 1) => {
    const i = kinds.indexOf(kind);
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(flip, 1);
    g.drawImage(img, i * cw, 0, cw, chh, -size * 0.25, -size, size * 0.5, size);
    g.restore();
  };
  const sc = [0.45, 0.65, 0.85, 1.1][li];
  // trunks with simple light/dark shading
  const nT = [7, 5, 3, 2][li];
  for (let i = 0; i < nT; i++) {
    const x = rnd() * w, tw = (10 + rnd() * 18) * sc * (li === 3 ? 2 : 1);
    const grd = g.createLinearGradient(x - tw, 0, x + tw, 0);
    grd.addColorStop(0, '#2a2418'); grd.addColorStop(0.45, '#6a5a44'); grd.addColorStop(1, '#1e1a12');
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(x - tw, h); g.quadraticCurveTo(x - tw * 0.6 + (rnd() - 0.5) * 30, h * 0.5, x - tw * 0.4, 0); g.lineTo(x + tw * 0.4, 0); g.quadraticCurveTo(x + tw * 0.6 + (rnd() - 0.5) * 30, h * 0.5, x + tw, h); g.fill();
    // vines down the trunk
    g.strokeStyle = 'rgba(60,90,40,0.8)'; g.lineWidth = 2 * sc;
    for (let v = 0; v < 2; v++) { g.beginPath(); g.moveTo(x + (rnd() - 0.5) * tw, 0); g.bezierCurveTo(x + (rnd() - 0.5) * tw * 3, h * 0.3, x + (rnd() - 0.5) * tw * 2, h * 0.6, x + (rnd() - 0.5) * tw, h * (0.6 + rnd() * 0.4)); g.stroke(); }
  }
  // canopy clusters (top) and undergrowth (bottom)
  const clusters = [26, 22, 18, 14][li];
  for (let i = 0; i < clusters; i++) {
    const top = rnd() < 0.55;
    const x = rnd() * w, y = top ? rnd() * h * 0.35 : h * (0.72 + rnd() * 0.3);
    const n = 8 + Math.floor(rnd() * 8);
    const kind = top ? (rnd() < 0.5 ? 'broad' : 'palm') : ['fern', 'monstera', 'heart', 'broad', 'grass'][Math.floor(rnd() * 5)];
    for (let k = 0; k < n; k++) {
      const size = (60 + rnd() * 90) * sc;
      const rot = top ? Math.PI + (rnd() - 0.5) * 2.2 : (rnd() - 0.5) * 2.0;
      stamp(kind, x + (rnd() - 0.5) * size * 0.8, y + (rnd() - 0.5) * size * 0.3, size, rot, rnd() < 0.5 ? -1 : 1);
    }
  }
  // depth: darken near layers a touch, wash far ones into the haze
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgba(10,30,12,${0.25 - li * 0.06})`; g.fillRect(0, 0, w, h);
  const hz = g.createLinearGradient(0, 0, 0, h);
  hz.addColorStop(0, `rgba(226,240,206,${haze})`); hz.addColorStop(1, `rgba(170,200,150,${haze * 0.7})`);
  g.fillStyle = hz; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  const t = toTex(c, { repeat: false });
  _layers[li] = t;
  return t;
}

let _backdrop = null;
function backdropTexture() {
  if (_backdrop) return _backdrop;
  const w = 512, h = 1024;
  const c = canvas(w, h), g = c.getContext('2d');
  const rnd = mulberry32(8);
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#f4fbdc'); grd.addColorStop(0.35, '#c4dca0'); grd.addColorStop(0.7, '#7fa466'); grd.addColorStop(1, '#3d5a32');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  const glow = g.createRadialGradient(w * 0.3, h * 0.18, 10, w * 0.3, h * 0.18, w * 0.8);
  glow.addColorStop(0, 'rgba(255,250,220,0.9)'); glow.addColorStop(1, 'rgba(255,250,220,0)');
  g.fillStyle = glow; g.fillRect(0, 0, w, h);
  const layers = [
    { col: [168, 196, 140], a: 0.55, trunks: 7, blobs: 70, scale: 0.6 },
    { col: [110, 150, 92], a: 0.7, trunks: 5, blobs: 60, scale: 0.85 },
    { col: [62, 96, 56], a: 0.85, trunks: 4, blobs: 55, scale: 1.1 },
    { col: [32, 56, 34], a: 0.95, trunks: 2, blobs: 45, scale: 1.4 },
  ];
  layers.forEach((L, li) => {
    const col = `rgba(${L.col[0]},${L.col[1]},${L.col[2]},${L.a})`;
    g.fillStyle = col; g.strokeStyle = col;
    for (let i = 0; i < L.trunks; i++) {
      const x = rnd() * w, tw = (8 + rnd() * 14) * L.scale;
      g.beginPath(); g.moveTo(x - tw, h); g.quadraticCurveTo(x + (rnd() - 0.5) * 40, h * 0.5, x - tw * 0.4 + (rnd() - 0.5) * 30, 0); g.lineTo(x + tw * 0.4, 0); g.quadraticCurveTo(x + (rnd() - 0.5) * 40, h * 0.5, x + tw, h); g.fill();
    }
    for (let i = 0; i < L.blobs; i++) {
      const x = rnd() * w, y = li < 3 ? rnd() * h * (0.35 + li * 0.2) : h * (0.6 + rnd() * 0.4);
      const r = (14 + rnd() * 30) * L.scale;
      for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + (rnd() - 0.5) * r * 1.6, y + (rnd() - 0.5) * r, r * (0.5 + rnd() * 0.5), r * (0.25 + rnd() * 0.3), rnd() * 3, 0, Math.PI * 2); g.fill(); }
    }
    // hanging vines
    g.lineWidth = 1.5 * L.scale;
    for (let i = 0; i < 6; i++) { const x = rnd() * w; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + (rnd() - 0.5) * 30, h * 0.2, x + (rnd() - 0.5) * 20, h * (0.2 + rnd() * 0.4)); g.stroke(); }
    // haze between layers
    const hz = g.createLinearGradient(0, 0, 0, h);
    hz.addColorStop(0, 'rgba(240,250,220,0.25)'); hz.addColorStop(1, 'rgba(200,230,180,0.05)');
    g.fillStyle = hz; g.fillRect(0, 0, w, h);
  });
  // beams
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const x = w * (0.1 + i * 0.18);
    const bg = g.createLinearGradient(x, 0, x + 160, h * 0.8);
    bg.addColorStop(0, 'rgba(255,250,210,0.18)'); bg.addColorStop(1, 'rgba(255,250,210,0)');
    g.fillStyle = bg; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 40, 0); g.lineTo(x + 220, h * 0.8); g.lineTo(x + 140, h * 0.8); g.fill();
  }
  _backdrop = toTex(c, { repeat: false });
  return _backdrop;
}

let _thatch = null;
function thatchTexture() {
  if (_thatch) return _thatch;
  const c = canvas(256, 256), g = c.getContext('2d');
  const rnd = mulberry32(14);
  g.fillStyle = '#8a6a3a'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * 256, y = rnd() * 256, l = 10 + rnd() * 30;
    g.strokeStyle = `hsla(${35 + rnd() * 12}, ${40 + rnd() * 20}%, ${30 + rnd() * 35}%, 0.8)`;
    g.lineWidth = 1 + rnd() * 2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 4, y + l); g.stroke();
  }
  _thatch = toTex(c);
  return _thatch;
}
