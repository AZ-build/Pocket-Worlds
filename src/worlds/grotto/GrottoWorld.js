import * as THREE from 'three';
import { eyeshine } from '../common/Rig.js';
import { bumpBall } from '../common/Collide.js';
import { RoomWorld } from '../common/RoomWorld.js';
import { barkTextures, heartwoodTextures, soilTextures, stoneTextures, canvas, toTex, soilSectionCanvas } from '../common/tex.js';
import { Foliage, rockGeometry, trunkGeometry, vineGeometry } from '../common/plants.js';
import { swayMaterial } from '../common/sway.js';
import { Motes, buildShafts } from '../common/Particles.js';
import { Ambience } from '../common/Ambience.js';
import { mulberry32 } from '../../core/textures.js';
import { haptic } from '../../core/haptics.js';
import { makePip } from './Pip.js';
import { bakeGroup } from '../common/bake.js';
import { addMossTop } from '../common/detail.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Flutterers, headVisit, watchNearby } from '../common/Flutter.js';
import { grassField, leafLitter } from '../common/groundcover.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();

/** a hanging root: thick where it leaves the ceiling, thinning to a hair at the tip, with knobbly variation */
function taperedRoot(pts, r0, segments = 24) {
  const { geo, curve } = vineGeometry(pts, 1, { radial: 6, segments });
  const P = geo.attributes.position, N = geo.attributes.normal;
  for (let v = 0; v < P.count; v++) {
    const u = Math.floor(v / 7) / segments, c = curve.getPointAt(Math.min(1, u));
    const r = r0 * (1 - u * 0.88) * (1 + Math.sin(u * 40) * 0.08);
    P.setXYZ(v, c.x + N.getX(v) * r, c.y + N.getY(v) * r, c.z + N.getZ(v) * r);
  }
  geo.computeVertexNormals();
  // colour along the root: dark weathered bark near the ceiling, paler fibrous middle, a fresh cream tip
  const col = new Float32Array(P.count * 3), dark = new THREE.Color('#5a4030'), mid = new THREE.Color('#a8865e'), tip = new THREE.Color('#f0e2c4'), c = new THREE.Color();
  for (let v = 0; v < P.count; v++) {
    const u = Math.min(1, Math.floor(v / 7) / segments), j = 0.92 + Math.sin(v * 12.9898) * 0.08;
    if (u < 0.6) c.copy(dark).lerp(mid, u / 0.6); else c.copy(mid).lerp(tip, Math.pow((u - 0.6) / 0.4, 1.5));
    c.multiplyScalar(j); col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return { geo, curve };
}

let _layers = null;
/** sky + three alpha layers for the doorway diorama */
function forestLayers() {
  if (_layers) return _layers;
  const rnd = mulberry32(55);
  const S = 512;
  const mk = (draw) => { const c = canvas(S, S), g = c.getContext('2d'); g.scale(S / 256, S / 256); draw(g); const t = toTex(c, { repeat: false }); return t; };
  const shade = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); };
  // soft round trees: tapered trunk shaded across its width, roots flaring at the base,
  // a canopy built from many overlapping leaf clumps lit from above
  const trees = (g, n, col, leaf, w, top, canopy, ground) => {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.2 + rnd() * 0.6) * (256 / n), ww = w * (0.7 + rnd() * 0.6), lean = (rnd() - 0.5) * ww * 0.6;
      const t0 = top + rnd() * 30;
      const tg = g.createLinearGradient(x - ww, 0, x + ww, 0);
      tg.addColorStop(0, shade(col, 0.7)); tg.addColorStop(0.45, shade(col, 1.12)); tg.addColorStop(1, shade(col, 0.62));
      g.fillStyle = tg; g.beginPath();
      g.moveTo(x + lean - ww * 0.32, t0);
      g.quadraticCurveTo(x - ww * 0.45, (t0 + ground) / 2, x - ww * 0.55, ground - 6);
      g.quadraticCurveTo(x - ww * 1.1, ground, x - ww * 1.4, ground + 4); g.lineTo(x + ww * 1.4, ground + 4);
      g.quadraticCurveTo(x + ww * 1.1, ground, x + ww * 0.55, ground - 6);
      g.quadraticCurveTo(x + ww * 0.45, (t0 + ground) / 2, x + lean + ww * 0.32, t0); g.fill();
      // bark furrows
      g.strokeStyle = shade(col, 0.55); g.globalAlpha = 0.35; g.lineWidth = 0.6;
      for (let k = 0; k < 4; k++) { const fx = x + (rnd() - 0.5) * ww * 0.6; g.beginPath(); g.moveTo(fx + lean * 0.8, t0 + 10); g.lineTo(fx, ground - 4); g.stroke(); }
      g.globalAlpha = 1;
      // canopy
      const R = ww * canopy;
      for (let k = 0; k < 16; k++) {
        const cx = x + lean + (rnd() - 0.5) * R * 2.2, cy = t0 - R * 0.2 + (rnd() - 0.6) * R * 1.1, r = R * (0.35 + rnd() * 0.35);
        const lg = g.createRadialGradient(cx - r * 0.3, cy - r * 0.45, r * 0.1, cx, cy, r);
        lg.addColorStop(0, shade(leaf, 1.25)); lg.addColorStop(0.7, leaf); lg.addColorStop(1, shade(leaf, 0.72));
        g.fillStyle = lg; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
        // break the clump into leaves: small dabs, sunlit on top, shadowed below, with dark gaps
        const dabs = Math.min(320, 20 + r * r * 1.6);
        for (let d = 0; d < dabs; d++) {
          const a = rnd() * 6.283, rr = Math.sqrt(rnd()) * r * 1.02, lx = cx + Math.cos(a) * rr, ly = cy + Math.sin(a) * rr;
          const lit = THREE.MathUtils.clamp(0.5 - (ly - cy) / (r * 2) - (lx - cx) / (r * 5), 0, 1);
          const gap = rnd() < 0.12 && rr > r * 0.5;
          g.fillStyle = gap ? shade(leaf, 0.5) : shade(leaf, 0.72 + lit * 0.7 + (rnd() - 0.5) * 0.15);
          g.beginPath(); g.ellipse(lx, ly, 0.7 + rnd() * 1.3, 0.45 + rnd() * 0.7, rnd() * 3.14, 0, 7); g.fill();
        }
      }
    }
  };
  // undergrowth along a ground line: low leafy mounds built from dabs
  const bushes = (g, y, leaf, h, n) => {
    for (let i = 0; i < n; i++) {
      const cx = rnd() * 256, r = h * (0.5 + rnd() * 0.7), cy = y - r * 0.35;
      for (let d = 0; d < r * r * 1.4 + 10; d++) {
        const a = rnd() * 6.283, rr = Math.sqrt(rnd()) * r, lx = cx + Math.cos(a) * rr * 1.4, ly = cy + Math.sin(a) * rr * 0.8;
        if (ly > y + 2) continue;
        const lit = THREE.MathUtils.clamp(0.55 - (ly - cy) / (r * 1.6), 0, 1);
        g.fillStyle = shade(leaf, 0.6 + lit * 0.75 + (rnd() - 0.5) * 0.18);
        g.beginPath(); g.ellipse(lx, ly, 0.7 + rnd() * 1.2, 0.4 + rnd() * 0.7, rnd() * 3.14, 0, 7); g.fill();
      }
    }
  };
  _layers = [
    mk((g) => { const sky = g.createLinearGradient(0, 0, 0, 256); sky.addColorStop(0, '#eef8ff'); sky.addColorStop(0.6, '#dcefdc'); sky.addColorStop(1, '#b8d8a8'); g.fillStyle = sky; g.fillRect(0, 0, 256, 256); }),
    mk((g) => { g.fillStyle = '#a8c8a0'; g.fillRect(0, 196, 256, 60); trees(g, 9, '#a8bca4', '#b4d0a8', 6, 92, 2.8, 200); bushes(g, 200, '#a4c49c', 7, 26); }),
    mk((g) => {
      g.fillStyle = '#7aa860'; g.fillRect(0, 206, 256, 50); trees(g, 5, '#6a5a48', '#5f9a50', 12, 78, 2.6, 210); bushes(g, 211, '#5a9048', 9, 22);
      // a few sun shafts slanting down between the trunks
      g.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 4; k++) { const x = 30 + k * 60 + rnd() * 20, sg = g.createLinearGradient(0, 0, 0, 220); sg.addColorStop(0, 'rgba(255,250,210,0.22)'); sg.addColorStop(1, 'rgba(255,250,210,0)'); g.fillStyle = sg; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 14, 0); g.lineTo(x + 44, 220); g.lineTo(x + 22, 220); g.fill(); }
      g.globalCompositeOperation = 'source-over';
    }),
    mk((g) => {
      g.fillStyle = '#5e9a44'; g.beginPath(); g.moveTo(0, 214); for (let x = 0; x <= 256; x += 16) g.lineTo(x, 210 + Math.sin(x * 0.05) * 6); g.lineTo(256, 256); g.lineTo(0, 256); g.fill();
      for (let i = 0; i < 90; i++) { g.fillStyle = ['#ffffff', '#ffe08a', '#ffb0c8', '#c8b0ff'][i % 4]; g.beginPath(); g.arc(rnd() * 256, 214 + rnd() * 42, 1.4 + rnd() * 1.6, 0, 7); g.fill(); }
      g.strokeStyle = '#3e7a30'; g.lineWidth = 2;
      for (let i = 0; i < 70; i++) { const x = rnd() * 256, y = 226 + rnd() * 30; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (rnd() - 0.5) * 8, y - 8, x + (rnd() - 0.5) * 10, y - 14 - rnd() * 10); g.stroke(); }
    }),
  ];
  return _layers;
}

let _mushTex = null;
/** a little deer in three frames (two walking, one grazing), drawn flat like the painted forest outside */
let _deer = null;
function deerAtlas() {
  if (_deer) return _deer;
  const c = canvas(384, 128), g = c.getContext('2d');
  const body = '#8a5a34', dark = '#5a3a22', pale = '#e8d8b8';
  for (let k = 0; k < 3; k++) {
    g.save(); g.translate(k * 128, 0); g.translate(0, 128); g.scale(1, -1); // flip so q.y = 0 is the hooves
    const legs = k === 0 ? [[40, 6], [52, -6], [80, -5], [90, 6]] : k === 1 ? [[40, -6], [52, 6], [80, 6], [90, -5]] : [[42, 0], [52, 0], [82, 0], [92, 0]];
    g.strokeStyle = dark; g.lineWidth = 4; g.lineCap = 'round';
    for (const [x, sw] of legs) { g.beginPath(); g.moveTo(x, 52); g.lineTo(x + sw * 0.5, 28); g.lineTo(x + sw, 6); g.stroke(); }
    g.fillStyle = body; g.beginPath(); g.ellipse(66, 58, 32, 14, 0, 0, 7); g.fill();
    g.fillStyle = pale; g.beginPath(); g.ellipse(36, 62, 6, 5, 0, 0, 7); g.fill(); // tail flash
    const graze = k === 2;
    g.fillStyle = body; g.beginPath(); g.moveTo(88, 64); g.lineTo(graze ? 104 : 98, graze ? 36 : 88); g.lineTo(graze ? 112 : 106, graze ? 38 : 86); g.lineTo(98, 54); g.fill(); // neck
    const hx = graze ? 110 : 104, hy = graze ? 20 : 94;
    g.beginPath(); g.ellipse(hx + 4, hy, 10, 6, graze ? -1.2 : 0.3, 0, 7); g.fill();
    g.fillStyle = dark; g.beginPath(); g.ellipse(hx - 2, hy + (graze ? 2 : 8), 3, 6, -0.4, 0, 7); g.fill(); // ear
    g.fillStyle = 'rgba(255,240,220,0.35)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(52 + i * 8, 62 + (i % 2) * 4, 2, 0, 7); g.fill(); } // fawn spots
    g.restore();
  }
  _deer = toTex(c, { repeat: false });
  return _deer;
}

/** shared mushroom textures (greyscale, tinted by material colour): cap streaks, gill fans, fibrous stem */
function mushroomTextures() {
  if (_mushTex) return _mushTex;
  const rnd = mulberry32(77);
  // cap: lathe uv.x runs around, uv.y runs from the underside, out over the rim, up to the crown
  const c = canvas(256, 256), g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 256, 0, 0);
  grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.12, '#fff6ee'); grd.addColorStop(0.2, '#ffffff'); grd.addColorStop(0.55, '#e6dcd6'); grd.addColorStop(1, '#b8aaa4');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  // fine radial streaks running from crown to rim
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 256, w = 0.5 + rnd() * 1.5, a = 0.04 + rnd() * 0.08;
    g.fillStyle = rnd() < 0.5 ? `rgba(90,60,60,${a})` : `rgba(255,255,255,${a})`;
    g.fillRect(x, 0, w, 256 * (0.5 + rnd() * 0.5));
  }
  // mottled blotches near the crown
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(80,50,50,${0.03 + rnd() * 0.05})`; g.beginPath(); g.ellipse(rnd() * 256, rnd() * 110, 4 + rnd() * 14, 3 + rnd() * 8, 0, 0, 7); g.fill(); }
  // a pale band right at the rim
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 256 * 0.8, 256, 256 * 0.06);
  const cap = toTex(c);
  // gills: fine radial lines on the underside ring
  const gc = canvas(256, 256), gg = gc.getContext('2d');
  gg.fillStyle = '#6a6a6a'; gg.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 180; i++) {
    const a = (i / 180) * Math.PI * 2;
    gg.strokeStyle = i % 3 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,1)'; gg.lineWidth = 1;
    gg.beginPath(); gg.moveTo(128 + Math.cos(a) * (i % 2 ? 50 : 30), 128 + Math.sin(a) * (i % 2 ? 50 : 30)); gg.lineTo(128 + Math.cos(a) * 128, 128 + Math.sin(a) * 128); gg.stroke();
  }
  const rg = gg.createRadialGradient(128, 128, 20, 128, 128, 128); rg.addColorStop(0, 'rgba(0,0,0,0.6)'); rg.addColorStop(0.4, 'rgba(0,0,0,0)'); rg.addColorStop(1, 'rgba(0,0,0,0.2)');
  gg.fillStyle = rg; gg.fillRect(0, 0, 256, 256);
  const gills = toTex(gc, { repeat: false });
  // stem: fibres, a faint snakeskin of torn scales, soil staining at the foot and the
  // shadow the cap throws on the top of the stem (lathe uv.y runs from the foot up)
  const sc = canvas(256, 512), sg = sc.getContext('2d');
  const sgr = sg.createLinearGradient(0, 512, 0, 0);
  sgr.addColorStop(0, '#8a7462'); sgr.addColorStop(0.07, '#c4b2a0'); sgr.addColorStop(0.2, '#f0e6da'); sgr.addColorStop(0.75, '#fffaf2'); sgr.addColorStop(0.9, '#e2d6c8'); sgr.addColorStop(1, '#a8988a');
  sg.fillStyle = sgr; sg.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 420; i++) {
    const x = rnd() * 256, y = rnd() * 512, l = 30 + rnd() * 140, w = 0.5 + rnd() * 1.6;
    sg.fillStyle = rnd() < 0.65 ? `rgba(110,88,72,${0.05 + rnd() * 0.09})` : `rgba(255,255,255,${0.08 + rnd() * 0.1})`;
    sg.fillRect(x, y, w, l); if (x + w > 256) sg.fillRect(x - 256, y, w, l);
  }
  // snakeskin: rows of small upward-pointing torn scales on the lower two thirds
  for (let row = 0; row < 26; row++) {
    const y = 470 - row * 13 - rnd() * 4, a = 0.1 * (1 - row / 26);
    for (let x = (row % 2) * 9; x < 256; x += 18) {
      const xx = x + (rnd() - 0.5) * 5, ww = 6 + rnd() * 6;
      sg.strokeStyle = `rgba(120,95,78,${a + rnd() * 0.05})`; sg.lineWidth = 1;
      sg.beginPath(); sg.moveTo(xx - ww / 2, y); sg.quadraticCurveTo(xx, y - 6 - rnd() * 3, xx + ww / 2, y); sg.stroke();
    }
  }
  // speckles of soil splashed up the foot
  for (let i = 0; i < 260; i++) { const y = 512 - Math.pow(rnd(), 2.2) * 150; sg.fillStyle = `rgba(70,52,38,${0.15 + rnd() * 0.3})`; sg.fillRect(rnd() * 256, y, 1 + rnd() * 2, 1 + rnd() * 2); }
  const stem = toTex(sc);
  return (_mushTex = { cap, gills, stem });
}

const TREASURE_COLS = ['#e84a5a', '#4a9ae8', '#f2c84a', '#6ac86a', '#c87ae8', '#f2f2f2'];

/**
 * Mossglow Hollow. Built on the same RoomWorld shell as the den, and it
 * offers the den's "API" to Pip's brain (items, fire, hoard, toy, perches),
 * re-skinned: the fire is a moon lantern that Pip fills with sparkles, the
 * hoard is a treasure nook on top of an old stump, the cushion is a teacup,
 * the yarn ball is a soap-film bubble, and perches are mushroom caps.
 */
export class GrottoWorld extends RoomWorld {
  setup() {
    this.audio = new Ambience({
      beds: [{ color: 'brown', freq: 380, gain: 0.22, lfo: 0.12 }, { color: 'white', type: 'bandpass', freq: 5200, q: 2, gain: 0.012, lfo: 0.4 }],
      events: [
        { kind: 'bird', every: [6, 14], pitch: 2900, gain: 0.018, when: () => this.night < 0.5 },
        { kind: 'chime', every: [5, 11], gain: 0.012, scale: [523, 659, 784, 988, 1175] },
        { kind: 'cricket', every: [2.5, 6], pitch: 4800, gain: 0.006, when: () => this.night > 0.5 },
      ],
    });
    this.fire = 1;          // moon-lantern charge, slowly fades
    this.items = [];
    this.hoardCount = 0;
    this.yarn = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), r: 0.3, mesh: null };
    this.flash = new THREE.PointLight('#c8b0ff', 0, 6, 1.5);
    this.scene.add(this.flash);
    this.glowMats = [];
  }

  build(W, H, group) {
    this.dustColor = "#b4ac94"; // landings kick up loam, not stone dust
    const D = this.D, f = (this.floorY = -H / 2 + 2.4);
    const rnd = mulberry32(11);
    this.floorAt = () => f;
    const P = (this.places = {
      door: new THREE.Vector3(-0.1 * W, f, -D + 0.02), doorR: Math.min(2.2, W * 0.28),
      lantern: new THREE.Vector3(-0.3 * W, f + 1.55, -6.4),
      stump: new THREE.Vector3(0.26 * W, f, -D + 2.2), stumpR: 1.35, stumpH: 2.8,
      cup: new THREE.Vector3(-0.22 * W, f, -4.4),
      pond: new THREE.Vector3(0.2 * W, f, -3.1), pondR: 0.95,
      mush1: { x: -0.3 * W, z: -9.6, h: 5.2, r: 1.45 },
      mush2: { x: 0.34 * W, z: -6.2, h: 3.3, r: 1.0 },
    });

    this._buildShell(W, H, D, group, f, rnd);
    this._buildDoor(group, P, f, D);
    this._buildGlowMoss(group, W, H, D, f, rnd);
    this._buildRoots(group, W, H, D, f, rnd);
    this._buildMushrooms(group, P, W, D, f, rnd);
    this._buildSnail(group);
    this._buildBrackets(group, W, D, f, rnd);
    this._buildStump(group, P, f, rnd);
    this._buildLantern(group, P, f);
    this._buildFloorBits(group, P, W, D, f, rnd);

    // sunlight / moonlight pours in through the doorway and casts long shadows forward
    this.sun.position.set(P.door.x + 0.5, f + 4.5, -D - 3);
    this.sun.target.position.set(P.door.x * 0.3, f, -3);
    this.shafts = buildShafts(3, { from: new THREE.Vector3(P.door.x, f + P.doorR * 1.2, -D + 0.3), spread: new THREE.Vector3(P.doorR * 0.7, 0.4, 0.1), length: 9, width: 1.1, color: '#fff2c8', seed: 4 });
    this.shafts.children.forEach((m) => { m.rotation.set(-1.25, (Math.random() - 0.5) * 0.3, 0, 'YXZ'); });
    group.add(this.shafts);
    // a knot-hole high in the trunk lets a beam fall straight down
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.7, 24), this.holeMat || (this.holeMat = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false })));
    hole.rotation.x = Math.PI / 2; hole.scale.y = 0.7; hole.position.set(0.12 * W, H / 2 - 0.02, -6.8); hole.userData.noShadow = true;
    group.add(hole);
    // a ragged bark rim round the knot-hole, with moss trailing over its lip
    { const rimG = new THREE.TorusGeometry(0.72, 0.16, 6, 28); const rp = rimG.attributes.position;
      for (let i = 0; i < rp.count; i++) { const a = Math.atan2(rp.getY(i), rp.getX(i)); const k = 1 + Math.sin(a * 5) * 0.06 + Math.sin(a * 11 + 1) * 0.04; rp.setXY(i, rp.getX(i) * k, rp.getY(i) * k); }
      rimG.computeVertexNormals();
      const bk = barkTextures();
      const rim = new THREE.Mesh(rimG, new THREE.MeshStandardMaterial({ map: bk.map, color: new THREE.Color('#9a8670').multiplyScalar(2.2), roughness: 0.95, emissive: '#3a2e22' }));
      rim.rotation.x = Math.PI / 2; rim.scale.set(1, 0.7, 1); rim.position.set(0.12 * W, H / 2 - 0.05, -6.8); rim.userData.noShadow = true; group.add(rim);
      const mossM = new THREE.MeshStandardMaterial({ color: '#4a6a2a', roughness: 0.9, emissive: '#1a2a10' });
      const strands = [];
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2 + rnd() * 0.3, len = 0.15 + rnd() * rnd() * 0.9; const x0 = 0.12 * W + Math.cos(a) * 0.7, z0 = -6.8 + Math.sin(a) * 0.49; strands.push(vineGeometry([new THREE.Vector3(x0, H / 2 - 0.05, z0), new THREE.Vector3(x0 * 0.98 + 0.12 * W * 0.02, H / 2 - 0.05 - len * 0.5, z0), new THREE.Vector3(x0, H / 2 - 0.05 - len, z0 + 0.02)], 0.012 + rnd() * 0.01, { segments: 5, radial: 4 }).geo); }
      group.add(new THREE.Mesh(mergeGeometries(strands), mossM)); }
    // ivy climbing the back wall: wandering stems with heart-shaped leaves, so the big trunk wall isn't bare
    { const leafShape = new THREE.Shape(); leafShape.moveTo(0, 0); leafShape.bezierCurveTo(0.09, 0.03, 0.12, 0.12, 0, 0.2); leafShape.bezierCurveTo(-0.12, 0.12, -0.09, 0.03, 0, 0);
      const leafG = new THREE.ShapeGeometry(leafShape, 4);
      // leaf texture: midrib and side veins, a lighter edge; uvs of the shape are in leaf units, so scale them onto the canvas
      const lc = canvas(64, 64), lx = lc.getContext('2d');
      lx.fillStyle = '#ffffff'; lx.fillRect(0, 0, 64, 64);
      lx.strokeStyle = 'rgba(200,230,170,0.9)'; lx.lineWidth = 2.2; lx.beginPath(); lx.moveTo(32, 64); lx.lineTo(32, 4); lx.stroke();
      lx.lineWidth = 1.2; for (let i = 0; i < 4; i++) { const y = 54 - i * 12; for (const sx of [-1, 1]) { lx.beginPath(); lx.moveTo(32, y); lx.quadraticCurveTo(32 + sx * 12, y - 6, 32 + sx * 24, y - 14); lx.stroke(); } }
      const leafTex = toTex(lc, { repeat: false }); leafTex.repeat.set(1 / 0.26, 1 / 0.21); leafTex.offset.set(0.5, 0);
      const ivyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: leafTex, roughness: 0.5, side: THREE.DoubleSide, emissive: '#1e3412' });
      const stemMat = new THREE.MeshStandardMaterial({ color: '#5a4a32', roughness: 0.9, emissive: '#1a140c' });
      const stems = [], leaves = [];
      for (const [x0, top, seed] of [[0.06 * W, f + 8.5, 1], [-0.42 * W, f + 6.5, 2], [0.42 * W, f + 9.5, 3]]) {
        const pts = []; let x = x0;
        for (let y = f + 0.2; y < top; y += 0.6) { x += (rnd() - 0.5) * 0.5; pts.push(new THREE.Vector3(x, y, -D + 0.12 + rnd() * 0.04)); }
        const curve = new THREE.CatmullRomCurve3(pts);
        stems.push(vineGeometry(pts, 0.025, { segments: pts.length * 5, radial: 4 }).geo);
        const n = Math.floor((top - f) * 10);
        for (let i = 0; i < n; i++) { const u = i / n, pt = curve.getPointAt(u), side = i % 2 ? 1 : -1; leaves.push({ p: pt, side, s: 0.7 + rnd() * 0.7 - u * 0.25 }); }
      }
      group.add(new THREE.Mesh(mergeGeometries(stems.map((g) => { g.deleteAttribute('aBend'); return g; })), stemMat));
      const ivy = new THREE.InstancedMesh(leafG, ivyMat, leaves.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3();
      leaves.forEach((L, i) => { e.set(-0.35 + rnd() * 0.3, (rnd() - 0.5) * 0.6, L.side * (0.6 + rnd() * 0.9)); q.setFromEuler(e); sc.setScalar(L.s * 1.3); m4.compose(L.p.clone().add(new THREE.Vector3(L.side * (0.03 + rnd() * 0.14), (rnd() - 0.5) * 0.1, 0.03)), q, sc); ivy.setMatrixAt(i, m4); });
      { const ic = new THREE.Color(); for (let i = 0; i < leaves.length; i++) ivy.setColorAt(i, ic.set(['#5a8a3a', '#4a7a30', '#6a9a40', '#3e6a2a', '#7aa04a'][i % 5])); }
      ivy.castShadow = true; group.add(ivy); }
    this.holeShafts = buildShafts(2, { from: new THREE.Vector3(0.12 * W, H / 2 - 0.1, -6.8), spread: new THREE.Vector3(0.4, 0, 0.3), length: H - 2.4, width: 0.9, color: '#fff6d8', seed: 12 });
    this.holeShafts.children.forEach((m) => { m.rotation.set(-0.08, (Math.random() - 0.5) * 0.4, 0.05, 'YXZ'); });
    group.add(this.holeShafts);

    if (this.flies) this.scene.remove(this.flies.points, this.spores.points, this.dust.points);
    // pale moths drifting around the hollow, resting on the mushroom caps and the lantern post
    const mothPerches = [new THREE.Vector3(P.mush1.x, f + P.mush1.h + 0.75, P.mush1.z), new THREE.Vector3(P.mush2.x, f + P.mush2.h + 0.55, P.mush2.z), P.lantern.clone().add(new THREE.Vector3(0, 0.6, 0.2))];
    this.moths = new Flutterers(this.engine.quality.detail >= 1 ? 4 : 2, new THREE.Box3(new THREE.Vector3(-W / 2 + 0.8, f + 1, -D + 2), new THREE.Vector3(W / 2 - 0.8, f + 6.5, -2)), { kind: 'moth', size: 0.26, speed: 0.8, perches: mothPerches, seed: 7 });
    group.add(this.moths.group);
    this.flies = new Motes(36, new THREE.Box3(new THREE.Vector3(-W / 2 + 0.5, f + 0.4, -D + 1), new THREE.Vector3(W / 2 - 0.5, f + 6, -1.6)), { color: '#ffe89a', size: 0.11, speed: 0.22, blink: 1, opacity: 1, glow: 2.4 });
    this.spores = new Motes(60, new THREE.Box3(new THREE.Vector3(-W / 2, f, -D), new THREE.Vector3(W / 2, H / 2 - 1, -1)), { color: '#9ae8ff', size: 0.05, speed: 0.1, rise: 0.08, opacity: 0.8, blink: 0.4, glow: 1.6 });
    this.dust = new Motes(90, new THREE.Box3(new THREE.Vector3(P.door.x - 2, f, -D + 0.5), new THREE.Vector3(P.door.x + 2, f + 4, -4)), { color: '#fff2d0', size: 0.035, speed: 0.06, opacity: 0.5 });
    this.scene.add(this.flies.points, this.spores.points, this.dust.points);

    const m1 = P.mush1, m2 = P.mush2;
    this.nav = {
      f, W, D,
      bounds: { minX: -W / 2 + 0.8, maxX: W / 2 - 0.8, minZ: -D + 1.4, maxZ: -1.1 },
      obstacles: [
        { x: P.stump.x, z: P.stump.z, r: P.stumpR + 0.4 },
        { x: P.pond.x, z: P.pond.z, r: P.pondR + 0.1 },
        { x: m1.x, z: m1.z, r: 0.5 }, { x: m2.x, z: m2.z, r: 0.4 },
        { x: P.lantern.x - 0.35, z: P.lantern.z, r: 0.35 },
        { x: P.cup.x, z: P.cup.z, r: 1.4 },
      ],
      hearthFront: new THREE.Vector3(P.lantern.x + 0.35, f, P.lantern.z + 1.5),
      hoardTop: new THREE.Vector3(P.stump.x - 0.15, f + P.stumpH + 0.1, P.stump.z + 0.15),
      hoardEdge: new THREE.Vector3(P.stump.x - 0.6, f, P.stump.z + P.stumpR + 0.7),
      cushion: P.cup.clone().setY(f + 0.22), cushionR: 1.75,
      beam: [new THREE.Vector3(m1.x, f + m1.h + 0.38, m1.z + 0.1), new THREE.Vector3(m2.x, f + m2.h + 0.3, m2.z + 0.05)],
    };
  }

  relayout() { this.pip?.relayout(this.nav); }

  _buildShell(W, H, D, group, f, rnd) {
    this.wallMats = [];
    const bark = heartwoodTextures();
    const mk = (map, normal, rep, color) => {
      const m = map.clone(); m.needsUpdate = true; m.repeat.set(rep[0], rep[1]);
      const n = normal.clone(); n.needsUpdate = true; n.repeat.set(rep[0], rep[1]);
      // bounce light: the hollow is lit mostly by light bouncing around inside it, which
      // a hemisphere light can't give a curved interior, so the bark glows faintly with its own colour
      const mat = new THREE.MeshStandardMaterial({ map: m, normalMap: n, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.9, color, emissiveMap: m, emissive: '#000000' });
      this.wallMats.push(mat);
      return mat;
    };
    // gently curved inner bark: walls bulge so it reads as the inside of a trunk
    const curvedWall = (w, h, bulge, segW = 30) => {
      const g = new THREE.PlaneGeometry(w, h, segW, 30);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) / w + 0.5, vy = p.getY(i) / h + 0.5;
        p.setZ(i, -Math.sin(u * Math.PI) * bulge + Math.sin(vy * 9 + u * 4) * 0.08);
      }
      g.computeVertexNormals();
      return g;
    };
    const back = new THREE.Mesh(curvedWall(W, H, 0.9), mk(bark.map, bark.normal, [W / 6, H / 6], new THREE.Color('#e8d8c4').multiplyScalar(1.35)));
    back.position.set(0, 0, -D); group.add(back);
    this.backWall = back;
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(curvedWall(D, H, 0.5), mk(bark.map, bark.normal, [D / 6, H / 6], new THREE.Color('#dccab4').multiplyScalar(1.3)));
      wall.rotation.y = -s * Math.PI / 2; wall.position.set(s * W / 2, 0, -D / 2);
      wall.material.side = THREE.DoubleSide;
      group.add(wall);
    }
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mk(bark.map, bark.normal, [W / 6, D / 6], '#8a7660'));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H / 2, -D / 2); group.add(ceil);

    // mossy floor
    const soil = soilTextures();
    const fm = soil.map.clone(); fm.needsUpdate = true; fm.repeat.set(W / 4, D / 4);
    const fn = soil.normal.clone(); fn.needsUpdate = true; fn.repeat.set(W / 4, D / 4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: fm, normalMap: fn, roughness: 0.95, color: '#a8b890' }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, f, -D / 2);
    group.add(floor);
    // moss carpet patches (soft bumps)
    this._mossTex(); /* speckled cushion-moss texture, so the carpet patches aren't smooth green domes */
    const carpetT = this._cushionMoss.clone(); carpetT.needsUpdate = true; carpetT.repeat.set(5, 3);
    const mossMat = new THREE.MeshStandardMaterial({ color: '#b8c8a0', map: carpetT, bumpMap: carpetT, bumpScale: 3, roughness: 1 }), mossG = new THREE.Group();
    for (let i = 0; i < 16; i++) {
      const x = (rnd() - 0.5) * (W - 0.8), z = -1.5 - rnd() * (D - 2.5);
      const PL = this.places; if (PL && (Math.hypot(x - PL.pond.x, (z - PL.pond.z) / 1.0) < PL.pondR + 0.9 || Math.hypot(x - PL.cup.x, z - PL.cup.z) < 1.6)) continue; // keep the pond and teacup clear
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.5 + rnd() * 0.7, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mossMat);
      m.scale.y = 0.12 + rnd() * 0.08; m.position.set(x, f - 0.02, z); m.userData.noShadow = false;
      mossG.add(m);
    }
    group.add(mossG); bakeGroup(mossG);
    // soil cross-section at the glass, with roots and pebbles
    const edgeH = f + H / 2;
    // drawn like a terrarium side view (see soilSectionCanvas); Pip's has a worm and buried treasures
    const ec = soilSectionCanvas({ treasure: true });
    const edgeMap = toTex(ec, { repeat: false });
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(W, edgeH), new THREE.MeshStandardMaterial({ map: edgeMap, roughness: 1, emissiveMap: edgeMap, emissive: '#5a4a3a' })); // faint bounce so the cross-section isn't a black band
    edge.position.set(0, f - edgeH / 2, -0.15);
    group.add(edge);
  }

  _mossTex() {
    if (!this._cushionMoss) { const mc = canvas(128, 128), mx = mc.getContext('2d'); mx.fillStyle = '#4a7424'; mx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 2600; i++) { const v = Math.random(); mx.fillStyle = v < 0.4 ? '#6a9a30' : v < 0.7 ? '#38581a' : v < 0.95 ? '#82b040' : '#c8d880'; mx.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 2, 1 + Math.random() * 2); }
      this._cushionMoss = toTex(mc); this._cushionMoss.repeat.set(2, 2); }
    return this._cushionMoss;
  }

  _buildBrackets(group, W, D, f, rnd) {
    // shelf fungi stepping up the bare heartwood of the back wall: banded half-discs, each tier a little smaller
    const bc = canvas(16, 256), bg = bc.getContext('2d');
    const bands = ['#e8c890', '#c88a50', '#a86a3a', '#d8a868', '#8a5a34', '#c89058', '#6a4428', '#b07a48'];
    // canvas rows map to uv.y flipped: bottom rows = top-centre of the cap, top rows = underside centre
    for (let y = 128, i = 0; y < 256; i++) { const h = 6 + Math.random() * 12; bg.fillStyle = bands[i % bands.length]; bg.fillRect(0, y, 16, h); y += h; }
    bg.fillStyle = '#fff4e0'; bg.fillRect(0, 108, 16, 22); // pale growing rim
    bg.fillStyle = '#efe0c4'; bg.fillRect(0, 0, 16, 108); // creamy pored underside
    for (let i = 0; i < 200; i++) { bg.fillStyle = 'rgba(150,120,80,0.35)'; bg.fillRect(Math.random() * 16, Math.random() * 108, 1, 1); }
    { /* shade toward the wall (both ends of the half-lathe), so each shelf reads as growing out of the bark, not hovering in front of it */
      const sg = bg.createLinearGradient(0, 0, 16, 0);
      sg.addColorStop(0, 'rgba(30,18,8,0.85)'); sg.addColorStop(0.22, 'rgba(30,18,8,0)'); sg.addColorStop(0.78, 'rgba(30,18,8,0)'); sg.addColorStop(1, 'rgba(30,18,8,0.85)');
      bg.fillStyle = sg; bg.fillRect(0, 0, 16, 256); }
    const bm = toTex(bc, { repeat: false });
    const mat = new THREE.MeshStandardMaterial({ map: bm, roughness: 0.8, emissiveMap: bm, emissive: '#8a7058', side: THREE.DoubleSide });
    const g = new THREE.Group();
    const tiers = [[0.9, 5.2, 0.95], [1.55, 5.9, 0.7], [0.55, 6.5, 0.55], [-1.4, 7.4, 0.85], [-0.9, 8.1, 0.6], [1.5, 9.2, 0.5]];
    for (const [x, y, r] of tiers) {
      const prof = [[0, 0.2], [r * 0.45, 0.18], [r * 0.75, 0.12], [r * 0.93, 0.05], [r, 0], [r * 0.97, -0.05], [r * 0.7, -0.08], [0, -0.1]].map(([a, b]) => new THREE.Vector2(a, b * (r / 0.6)));
      const geo = new THREE.LatheGeometry(prof, 18, -Math.PI / 2, Math.PI);
      geo.scale(1, 1.2, 0.85);
      const m = new THREE.Mesh(geo, mat);
      const a = x / W + 0.5;
      m.position.set(x, f + y, -D - Math.sin(a * Math.PI) * 0.9 + 0.08);
      m.rotation.set(-0.3, 0, (rnd() - 0.5) * 0.12); m.castShadow = true; // seen from below: creamy undersides and banded rims
      g.add(m);
    }
    group.add(g); bakeGroup(g);
  }

  _buildGlowMoss(group, W, H, D, f, rnd) {
    // the hollow's namesake: cushions of moss creeping up the bark, speckled with
    // tiny glowing lichen that brightens as night falls
    const wallPoint = (side, a, b) => {
      // a: 0..1 along the wall, b: height 0..1. Returns point on the inner bark surface + inward normal
      if (side === 0) {
        const x = (a - 0.5) * W, y = f + b * (H / 2 - f);
        return [new THREE.Vector3(x, y, -D - Math.sin(a * Math.PI) * 0.9 + 0.06), new THREE.Vector3(0, 0, 1)];
      }
      const z = -D + a * D, y = f + b * (H / 2 - f);
      return [new THREE.Vector3(side * (W / 2 + Math.sin(a * Math.PI) * 0.5 - 0.06), y, z), new THREE.Vector3(-side, 0, 0)];
    };
    const blob = new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    const mossMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, normalMap: soilTextures().normal });
    const dotMat = (this.lichenMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
    const mossN = 480, dotN = 560;
    const moss = new THREE.InstancedMesh(blob, mossMat, mossN), dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), dotMat, dotN);
    const up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const mossCols = ['#4a6a22', '#5d7f2a', '#3d5a1c', '#6f8a34'], dotCols = ['#7affd8', '#9affa0', '#5ae0ff', '#c8ff7a'];
    let mi = 0, di = 0;
    for (let k = 0; k < 22; k++) {
      const side = [0, -1, 1][k % 3];
      const a0 = 0.08 + rnd() * 0.84, b0 = Math.pow(rnd(), 3) * 0.3;
      const bD = k % 2 ? rnd() * 0.5 : 0; // some lichen trails climb well above the moss
      const nM = 14 + Math.floor(rnd() * 10), nD = 18 + Math.floor(rnd() * 14);
      for (let i = 0; i < nM && mi < mossN; i++) {
        const [p, n] = wallPoint(side, a0 + (rnd() - 0.5) * 0.12, Math.max(0, b0 + (rnd() - 0.5) * 0.12));
        _q.setFromUnitVectors(up, n);
        const r = 0.06 + rnd() * 0.12;
        _m.compose(p, _q, _s.set(r * 1.6, r * 0.22, r * 1.2));
        moss.setMatrixAt(mi, _m); moss.setColorAt(mi, c.set(mossCols[Math.floor(rnd() * 4)])); mi++;
      }
      for (let i = 0; i < nD && di < dotN; i++) {
        const [p, n] = wallPoint(side, a0 + (rnd() - 0.5) * 0.16, Math.max(0, b0 + bD + (rnd() - 0.5) * 0.16));
        p.addScaledVector(n, 0.04);
        _m.compose(p, _q.identity(), _s.setScalar(0.012 + rnd() * 0.025));
        dots.setMatrixAt(di, _m); dots.setColorAt(di, c.set(dotCols[k % 4]).multiplyScalar(0.7 + rnd() * 0.6)); di++;
      }
    }
    moss.count = mi; dots.count = di;
    moss.receiveShadow = true; moss.frustumCulled = dots.frustumCulled = false; dots.userData.noShadow = true;
    group.add(moss, dots);
  }

  _buildDoor(group, P, f, D) {
    // a round doorway in the back of the hollow, looking out onto the forest
    const r = P.doorR;
    const shape = new THREE.Shape();
    shape.moveTo(-r, 0); shape.lineTo(r, 0); shape.lineTo(r, r * 0.6); shape.absarc(0, r * 0.6, r, 0, Math.PI, false); shape.lineTo(-r, 0);
    const wg = new THREE.ShapeGeometry(shape, 24);
    const uvs = wg.attributes.uv, wp = wg.attributes.position;
    for (let i = 0; i < uvs.count; i++) uvs.setXY(i, wp.getX(i) / (2 * r) + 0.5, wp.getY(i) / (r * 1.6));
    // the view out of the door is a little diorama: sky, far trees, near trees and the meadow sit at
    // different depths behind the opening, so tilting the phone slides them past each other
    const L = forestLayers();
    this.doorMat = new THREE.ShaderMaterial({
      uniforms: { uSky: { value: L[0] }, uFar: { value: L[1] }, uMid: { value: L[2] }, uNear: { value: L[3] }, uColor: { value: new THREE.Color('#ffffff') }, uTime: { value: 0 }, uRain: { value: 0 }, uDeer: { value: deerAtlas() }, uDeerS: { value: new THREE.Vector4(-1, 1, 0, 0) }, uEyes: { value: new THREE.Vector4(0.5, 0.2, 0, 0) }, uSize: { value: new THREE.Vector2(2 * r, r * 1.6) } },
      vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uSky, uFar, uMid, uNear, uDeer; uniform vec4 uDeerS, uEyes; uniform vec3 uColor; uniform vec2 uSize; uniform float uTime, uRain; varying vec2 vUv; varying vec3 vW;
        // canopies (upper part of a layer) sway in the breeze; amp scales with how near the layer is
        vec4 layer(sampler2D t, float d, vec3 dir, float amp){
          vec2 uv = (vUv - 0.5) * 0.78 + 0.5 + (dir.xy / max(0.05, -dir.z)) * d / uSize * 0.78;
          float up = smoothstep(0.35, 0.8, uv.y);
          uv.x += amp * up * (sin(uTime * 0.9 + uv.y * 7.0 + uv.x * 3.0) * 0.7 + sin(uTime * 2.1 + uv.x * 11.0) * 0.3);
          return texture2D(t, clamp(uv, 0.002, 0.998)); }
        // a few leaves tumbling down through the sunlit gap
        float leaves(vec2 uv){
          float a = 0.0;
          for (int i = 0; i < 6; i++) {
            float fi = float(i), sp = 0.035 + fract(fi * 0.37) * 0.03;
            float y = 1.0 - fract(uTime * sp + fi * 0.173);
            float x = fract(fi * 0.618 + 0.1) + sin(uTime * (0.7 + fi * 0.13) + fi) * 0.05;
            vec2 d = (uv - vec2(x, y)) * vec2(1.0, 1.25);
            float ang = uTime * (1.5 + fi * 0.3) + fi; vec2 r = vec2(cos(ang) * d.x - sin(ang) * d.y, sin(ang) * d.x + cos(ang) * d.y);
            a = max(a, smoothstep(1.0, 0.6, length(r / vec2(0.012, 0.005 + 0.004 * abs(sin(ang * 0.7))))) * smoothstep(0.2, 0.35, y));
          }
          return a; }
        void main(){
          vec3 dir = normalize(vW - cameraPosition);
          vec3 col = layer(uSky, 30.0, dir, 0.0).rgb;
          vec4 f = layer(uFar, 9.0, dir, 0.0012); col = mix(col, f.rgb, f.a);
          vec4 m = layer(uMid, 4.0, dir, 0.0035); col = mix(col, m.rgb, m.a);
          col = mix(col, vec3(0.62, 0.56, 0.22), leaves(vUv) * 0.85);
          if (uDeerS.w > 0.01) { // now and then a deer wanders across the meadow outside
            vec2 uv = (vUv - 0.5) * 0.78 + 0.5 + (dir.xy / max(0.05, -dir.z)) * 2.5 / uSize * 0.78;
            vec2 q = (uv - vec2(uDeerS.x, uDeerS.z)) / vec2(0.26, 0.26) + vec2(0.5, 0.0);
            if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
              if (uDeerS.y < 0.0) q.x = 1.0 - q.x;
              vec4 d = texture2D(uDeer, vec2((q.x + floor(uDeerS.w - 0.5 + 0.001)) / 3.0, q.y));
              col = mix(col, d.rgb * mix(vec3(1.0), vec3(0.85, 0.9, 0.95), 0.3), d.a);
            }
          }
          if (uEyes.z > 0.01) { // at night, a pair of eyes catches the light out in the dark meadow... and is gone
            vec2 uv = (vUv - 0.5) * 0.78 + 0.5 + (dir.xy / max(0.05, -dir.z)) * 2.5 / uSize * 0.78;
            vec2 e = (uv - uEyes.xy) * vec2(1.0, 1.6 / max(uEyes.w, 0.08));
            float g = exp(-dot(e - vec2(0.022, 0.0), e - vec2(0.022, 0.0)) * 7000.0) + exp(-dot(e + vec2(0.022, 0.0), e + vec2(0.022, 0.0)) * 7000.0);
            col += vec3(0.75, 1.0, 0.55) * g * uEyes.z * 4.0;
          }
          vec4 n = layer(uNear, 1.2, dir, 0.004); col = mix(col, n.rgb, n.a);
          if (uRain > 0.01) { // a soft shower outside: greyer light and fine slanting streaks
            col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(0.85, 0.9, 0.95), uRain * 0.45);
            vec2 g = vec2((vUv.x + vUv.y * 0.12) * 70.0, vUv.y * 3.0 + uTime * 1.6); vec2 id = floor(g);
            float r = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
            float st = r < 0.4 ? smoothstep(0.08, 0.0, abs(fract(g.x) - 0.5)) * smoothstep(0.0, 0.7, fract(g.y)) : 0.0;
            col += vec3(0.8, 0.88, 0.95) * st * 0.35 * uRain;
          }
          gl_FragColor = vec4(col * uColor, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.doorMat.color = this.doorMat.uniforms.uColor.value;
    const door = new THREE.Mesh(wg, this.doorMat);
    door.position.set(P.door.x, f, -D + 0.95); door.userData.noShadow = true;
    group.add(door);
    // thick bark rim around the opening
    const bark = barkTextures();
    const rimMat = (this.rimMat = new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normal, color: new THREE.Color('#8a7a64').multiplyScalar(2.4), roughness: 0.95, emissiveMap: bark.map, emissive: '#d8c8a0', emissiveIntensity: 0 })); /* bark map is very dark in linear space */
    const pts = [];
    for (let i = 0; i <= 40; i++) { const a = Math.PI * (i / 40); pts.push(new THREE.Vector3(P.door.x + Math.cos(a) * r, f + r * 0.6 + Math.sin(a) * r, -D + 1.0)); }
    pts.unshift(new THREE.Vector3(P.door.x + r, f - 0.1, -D + 1.0)); pts.push(new THREE.Vector3(P.door.x - r, f - 0.1, -D + 1.0));
    const rimCurve = new THREE.CatmullRomCurve3(pts), rimG = new THREE.TubeGeometry(rimCurve, 60, 0.32, 10, false);
    { const uv = rimG.attributes.uv, k = rimCurve.getLength() / 1.4; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k); } /* bark tiles round the rim instead of smearing */
    const rim = new THREE.Mesh(rimG, rimMat);
    rim.castShadow = true; group.add(rim);
    // the tunnel walls from the rim back to the bark wall (hides the gap)
    const tunnel = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.0, bevelEnabled: false, curveSegments: 24 }), new THREE.MeshStandardMaterial({ map: bark.map, color: '#5a4a3a', roughness: 1, side: THREE.BackSide }));
    tunnel.position.set(P.door.x, f, -D - 0.05); tunnel.userData.noShadow = true;
    group.add(tunnel);
    // a little doormat of moss and a pebble step
    const step = new THREE.Mesh(rockGeometry(31, { flat: 0.6 }), new THREE.MeshStandardMaterial({ color: '#7a7468', roughness: 0.9 }));
    step.scale.set(0.9, 0.18, 0.5); step.position.set(P.door.x, f + 0.03, -D + 1.6); step.castShadow = true;
    group.add(step);
  }

  _buildRoots(group, W, H, D, f, rnd) {
    const hw = heartwoodTextures();
    const rm = hw.map.clone(); rm.needsUpdate = true; rm.repeat.set(6, 1); rm.rotation = Math.PI / 2;
    const rn = hw.normal.clone(); rn.needsUpdate = true; rn.repeat.set(6, 1); rn.rotation = Math.PI / 2;
    const rootMat = new THREE.MeshStandardMaterial({ map: rm, normalMap: rn, color: '#d8c8b0', roughness: 0.85, emissiveMap: rm, emissive: '#000000' });
    rootMat.userData.bounce = 1.3;
    addMossTop(rootMat, { color: '#6a8a34', amount: 0.75, lo: 0.45, hi: 0.85 });
    this.wallMats.push(rootMat);
    // big roots twisting down the corners of the hollow
    for (const [sx, sz] of [[-1, -D + 0.5], [1, -D + 0.5], [-1, -2.2], [1, -2.6]]) {
      const pts = [];
      for (let k = 0; k <= 8; k++) {
        const u = k / 8;
        pts.push(new THREE.Vector3(sx * (W / 2 - 0.35 - Math.sin(u * 5 + sz) * 0.2), H / 2 + 0.5 - u * (H / 2 + 0.5 - f), sz + Math.sin(u * 4 + sx) * 0.4));
      }
      pts.push(new THREE.Vector3(sx * (W / 2 - 1.2), f - 0.15, sz + (sz < -6 ? 1 : -0.4)));
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.28, 10, false);
      const m = new THREE.Mesh(geo, rootMat); m.castShadow = true; group.add(m);
    }
    // thin hanging roots from the ceiling, swaying, some strung with fairy lights
    const hangMat = swayMaterial(new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, normalMap: barkTextures().normal, roughness: 0.85, emissive: '#6a5440', emissiveIntensity: 0.5 }), this.sway, { amount: 0.8, freq: 0.5, useAttr: true });
    const fo = new Foliage(this.sway, { seed: 23 });
    { const prevC = hangMat.onBeforeCompile; hangMat.onBeforeCompile = (sh, r) => { prevC?.(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb * 1.6;'); };
      hangMat.customProgramCacheKey = () => 'hangroot-vc'; }
    const bulbs = [], hangGeos = [], wireGeos = [];
    for (let i = 0; i < 9; i++) {
      const x = (rnd() - 0.5) * (W - 1), z = -2.5 - rnd() * (D - 4), len = 2 + rnd() * 3.5;
      const pts = [];
      for (let k = 0; k <= 6; k++) pts.push(new THREE.Vector3(x + Math.sin(k * 1.4 + i) * 0.15, H / 2 + 0.1 - (k / 6) * len, z + Math.cos(k + i) * 0.1));
      const r0 = 0.08 + rnd() * 0.05;
      const { geo, curve } = taperedRoot(pts, r0);
      hangGeos.push(geo);
      // a few fine rootlets splitting off
      for (let k = 0; k < 3; k++) {
        const u = 0.3 + k * 0.2 + rnd() * 0.1, p0 = curve.getPointAt(u), a = rnd() * 6.3, l = 0.4 + rnd() * 0.5;
        const rp = [p0, p0.clone().add(new THREE.Vector3(Math.cos(a) * l * 0.4, -l * 0.4, Math.sin(a) * l * 0.3)), p0.clone().add(new THREE.Vector3(Math.cos(a) * l * 0.6, -l, Math.sin(a) * l * 0.45))];
        hangGeos.push(taperedRoot(rp, r0 * 0.35, 8).geo);
      }
      for (let k = 2; k < 8; k += 2) fo.leaf('fern', curve.getPointAt(k / 8), rnd() * 6.3, Math.PI * 0.6, 0.3 + rnd() * 0.2, '#7a9a4a');
      if (i % 2 === 0) for (let k = 1; k <= 5; k++) { const bp = curve.getPoint(k / 5.5).clone(); bp.bend = k / 5.5; bulbs.push(bp); }
    }
    // one draw call for all the hanging roots (they share a material and the sway attributes)
    const hm = mergeGeometries(hangGeos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
    if (hm) group.add(new THREE.Mesh(hm, hangMat)); else hangGeos.forEach((g) => group.add(new THREE.Mesh(g, hangMat)));
    group.add(fo.build({ amount: 0.8 }));
    // fairy-light garlands draped across the ceiling
    for (const [z, sag] of [[-3.0, 2.6], [-6.2, 3.4], [-9.4, 2.2]]) {
      const n = 22;
      for (let k = 0; k <= n; k++) {
        const u = k / n, x = (u - 0.5) * (W - 0.6);
        bulbs.push(new THREE.Vector3(x, H / 2 - 0.4 - Math.sin(u * Math.PI) * sag, z + Math.sin(u * 7) * 0.2));
      }
      const wpts = []; for (let k = 0; k <= 30; k++) { const u = k / 30; wpts.push(new THREE.Vector3((u - 0.5) * (W - 0.6), H / 2 - 0.4 - Math.sin(u * Math.PI) * sag + 0.04, z + Math.sin(u * 7) * 0.2)); }
      wireGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wpts), 40, 0.012, 4));
    }
    group.add(new THREE.Mesh(mergeGeometries(wireGeos, false), new THREE.MeshBasicMaterial({ color: '#2a2a1a' })));
    const bulbCols = ['#ffd890', '#ffb8a0', '#c8e8ff', '#ffe8b0', '#d8c0ff'];
    // bulbs strung on the hanging roots sway with them (same wind as the roots, per-bulb bend); garland bulbs stay put
    this.fairyMat = swayMaterial(new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), this.sway, { amount: 0.8, freq: 0.5, useAttr: true });
    const bulbGeo = new THREE.SphereGeometry(0.06, 8, 6);
    bulbGeo.setAttribute('aBend', new THREE.InstancedBufferAttribute(new Float32Array(bulbs.map((p) => p.bend || 0)), 1));
    const im = new THREE.InstancedMesh(bulbGeo, this.fairyMat, bulbs.length);
    this.fairyBase = [];
    bulbs.forEach((p, i) => {
      im.setMatrixAt(i, _m.makeTranslation(p.x, p.y, p.z));
      const c = new THREE.Color(bulbCols[i % bulbCols.length]);
      this.fairyBase.push(c); im.setColorAt(i, c.clone().multiplyScalar(2));
    });
    im.userData.noShadow = true; im.frustumCulled = false;
    this.fairy = im; group.add(im);
    this.fairyLight?.removeFromParent();
    this.fairyLight = new THREE.PointLight('#ffd8a0', 0, 16, 1.2);
    this.fairyLight.position.set(0, H / 2 - 2, -6);
    group.add(this.fairyLight);
  }

  _mushroom(capR, h, color, glow, rnd, shared = null) {
    const g = new THREE.Group();
    // a cluster passes `shared` so its mushrooms reuse materials and can be merged into a few draws
    const fresh = !shared || !shared.stem;
    const stemMat = shared?.stem || new THREE.MeshStandardMaterial({ color: new THREE.Color('#f2e8d6').offsetHSL((rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.1, (rnd() - 0.5) * 0.06), map: mushroomTextures().stem, bumpMap: mushroomTextures().stem, emissiveMap: mushroomTextures().stem, bumpScale: 1.6, roughness: 0.78, emissive: glow, emissiveIntensity: 0 });
    const pts = [];
    for (let i = 0; i <= 10; i++) { const u = i / 10; pts.push(new THREE.Vector2(capR * 0.22 * (1 + (1 - u) * 0.6 + Math.sin(u * 3) * 0.08), u * h)); }
    const stem = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), stemMat); stem.castShadow = true;
    const lean = (rnd() - 0.5) * 0.12; stem.rotation.z = lean;
    g.add(stem); g.userData.lean = lean;
    if (h > 2.2) {
      // tall ones get a drooping skirt (annulus) under the cap and a bulb at the foot
      const r0 = capR * 0.22 * 1.06, sk = [];
      for (let i = 0; i <= 8; i++) { const u = i / 8; sk.push(new THREE.Vector2(r0 + u * capR * 0.2, -u * u * capR * 0.22 + Math.sin(u * 9) * 0.01)); }
      const skirt = new THREE.Mesh(new THREE.LatheGeometry(sk, 28), new THREE.MeshStandardMaterial({ color: '#f6eee2', map: mushroomTextures().stem, roughness: 0.75, side: THREE.DoubleSide, emissive: glow, emissiveIntensity: 0 }));
      skirt.position.y = h * 0.8; skirt.rotation.z = lean; skirt.position.x = -Math.sin(lean) * h * 0.8;
      this.glowMats.push({ mat: skirt.material, base: 0.12 });
      g.add(skirt);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(capR * 0.36, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), stemMat);
      bulb.scale.y = 0.55; bulb.position.y = 0.02; g.add(bulb);
    }
    const { cap: capTex, gills: gillTex } = mushroomTextures();
    const capMat = shared?.cap || new THREE.MeshPhysicalMaterial({ color, map: capTex, roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4, emissive: glow, emissiveMap: capTex, emissiveIntensity: 0.4, sheen: 0.6, sheenColor: new THREE.Color(glow), bumpMap: capTex, bumpScale: 1.6 });
    const cp = [];
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; cp.push(new THREE.Vector2(Math.sin(a) * capR * (1 + 0.06 * Math.sin(a * 6)), Math.cos(a) * capR * 0.55)); }
    cp.push(new THREE.Vector2(capR * 0.95, -0.05)); cp.push(new THREE.Vector2(capR * 0.2, -0.02));
    const capGeo = new THREE.LatheGeometry(cp.reverse(), 32);
    {
      // real caps are never perfect: a lumpy, slightly lopsided rim and crown
      const P = capGeo.attributes.position, ph = rnd() * 6, ph2 = rnd() * 6, tilt = (rnd() - 0.5) * 0.12;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = Math.atan2(z, x), rr = Math.hypot(x, z);
        const k = 1 + Math.sin(a * 3 + ph) * 0.04 + Math.sin(a * 7 + ph2) * 0.02;
        P.setXYZ(i, x * k, y + Math.sin(a * 5 + ph) * 0.02 * capR * (rr / capR) + x * tilt, z * k);
      }
      capGeo.computeVertexNormals();
    }
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.set(-Math.sin(lean) * h, h * Math.cos(lean) - 0.05, 0); cap.castShadow = true;
    g.add(cap);
    // gills underneath glow most
    const gillMat = shared?.gill || new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).multiplyScalar(1.6), map: gillTex, side: THREE.DoubleSide, toneMapped: false });
    const gills = new THREE.Mesh(new THREE.RingGeometry(capR * 0.22, capR * 0.95, 32, 1), gillMat);
    gills.rotation.x = -Math.PI / 2; gills.position.copy(cap.position); gills.position.y -= 0.03;
    g.add(gills);
    // spots
    const spotMat = shared?.spot || new THREE.MeshStandardMaterial({ color: '#fff8ea', roughness: 0.6, emissive: '#fff4d8', emissiveIntensity: 0.2 });
    for (let i = 0; i < 9; i++) {
      const a = rnd() * Math.PI * 2, el = 0.25 + rnd() * 0.9;
      const s = new THREE.Mesh(new THREE.SphereGeometry(capR * (0.06 + rnd() * 0.05), 8, 6), spotMat);
      s.position.set(cap.position.x + Math.sin(el) * Math.cos(a) * capR * 0.98, cap.position.y + Math.cos(el) * capR * 0.54, Math.sin(el) * Math.sin(a) * capR * 0.98);
      s.scale.set(1.25, 1, 0.3); s.lookAt(cap.position); g.add(s); // flattened along the surface normal (lookAt aims local z at the cap centre)
    }
    if (fresh) this.glowMats.push({ mat: capMat, base: 0.4 }, { mat: stemMat, base: 0.07 }, { mat: gillMat, gill: new THREE.Color(glow) });
    if (shared && fresh) Object.assign(shared, { stem: stemMat, cap: capMat, gill: gillMat, spot: spotMat });
    g.userData.capY = h;
    return bakeGroup(g);
  }

  _buildMushrooms(group, P, W, D, f, rnd) {
    this.glowMats = [];
    this.mushTaps = [];
    const big = [[P.mush1, '#c85a8a', '#ff7ad8'], [P.mush2, '#4a8ac8', '#5ae8ff']];
    for (const [m, col, glow] of big) {
      const g = this._mushroom(m.r, m.h, col, glow, rnd);
      if (m === P.mush1) this.snailStem = { x: m.x, z: m.z, capR: m.r, h: m.h, lean: g.userData.lean };
      g.position.set(m.x, f, m.z); group.add(g);
      this.mushTaps.push({ pos: new THREE.Vector3(m.x, f + m.h, m.z), r: m.r + 0.3, glow, kick: 0 });
    }
    // little clusters along the walls and roots
    const small = [['#d8a04a', '#ffd25a'], ['#a85ac8', '#d88aff'], ['#4ab8a8', '#5affd8']];
    const spots = [[-W / 2 + 0.7, -2.6], [W / 2 - 0.6, -8.6], [-W / 2 + 0.6, -6.0], [P.stump.x - 1.4, P.stump.z + 1.2], [P.door.x + P.doorR + 0.6, -D + 1.3], [W / 2 - 0.7, -3.8]];
    spots.forEach(([x, z], i) => {
      const [col, glow] = small[i % small.length];
      const count = 3 + Math.floor(rnd() * 3), shared = {}, cl = new THREE.Group();
      for (let k = 0; k < count; k++) {
        const s = 0.18 + rnd() * 0.25;
        const g = this._mushroom(s, s * (2 + rnd() * 1.6), col, glow, rnd, shared);
        g.position.set(x + (rnd() - 0.5) * 0.8, f, z + (rnd() - 0.5) * 0.8); g.rotation.y = rnd() * 6;
        cl.add(g);
      }
      group.add(cl); bakeGroup(cl);
    });
    // bracket fungi on the bark walls
    const brMat = new THREE.MeshStandardMaterial({ color: '#c89a6a', roughness: 0.8 }), brG = new THREE.Group();
    for (let i = 0; i < 7; i++) {
      const s = rnd() < 0.5 ? -1 : 1, z = -2.5 - rnd() * (D - 4), y = f + 2 + rnd() * 7;
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.4 + rnd() * 0.35, 16, 8, 0, Math.PI, 0, Math.PI / 2), brMat);
      b.scale.y = 0.25; b.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2; b.position.set(s * (W / 2 - 0.25), y, z); b.castShadow = true;
      brG.add(b);
    }
    group.add(brG); bakeGroup(brG);
    this.mushLight?.removeFromParent();
    this.mushLight = new THREE.PointLight('#c88aff', 0, 8, 1.5);
    this.mushLight.position.set(P.mush1.x + 0.4, f + P.mush1.h - 0.4, P.mush1.z + 0.8);
    group.add(this.mushLight);
  }

  _buildStump(group, P, f, rnd) {
    // an old stump inside the hollow: Pip's treasure nook sits on top
    const bark = barkTextures();
    const mat = addMossTop(new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normal, color: new THREE.Color('#e0c8a8').multiplyScalar(2.2), roughness: 0.95, emissiveMap: bark.map, emissive: '#c0a080' }), { color: '#5e8a30', amount: 0.7, lo: 0.4, hi: 0.8 });
    const st = new THREE.Mesh(trunkGeometry(P.stumpR, P.stumpH, { seed: 9, flare: 1.5, roots: 5 }), mat);
    st.position.copy(P.stump); st.castShadow = true; group.add(st);
    // rings on top
    const rc = canvas(256, 256), g = rc.getContext('2d');
    // weathered end grain: wobbly growth rings, radial checks (cracks), grey sapwood, dark bark edge
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, '#b8946a'); gr.addColorStop(0.8, '#a8865c'); gr.addColorStop(0.92, '#8a7a68'); gr.addColorStop(1, '#3a2a1c');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    for (let i = 1; i < 30; i++) {
      g.strokeStyle = `rgba(90,58,32,${0.18 + Math.random() * 0.3})`; g.lineWidth = 0.8 + Math.random() * 1.8; g.beginPath();
      for (let a = 0; a <= 6.3; a += 0.12) { const rr = i * 4 + Math.sin(a * 3 + i) * 1.6 + Math.sin(a * 7) * 0.8; const x = 128 + Math.cos(a) * rr, y = 128 + Math.sin(a) * rr; a ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath(); g.stroke();
    }
    g.strokeStyle = 'rgba(40,24,12,0.7)';
    for (let k = 0; k < 7; k++) { const a = Math.random() * 6.3, r0 = 10 + Math.random() * 40, r1 = r0 + 30 + Math.random() * 60; g.lineWidth = 1 + Math.random() * 2; g.beginPath(); g.moveTo(128 + Math.cos(a) * r0, 128 + Math.sin(a) * r0); g.lineTo(128 + Math.cos(a + 0.05) * r1, 128 + Math.sin(a + 0.05) * r1); g.stroke(); }
    const rtex = toTex(rc, { repeat: false });
    const top = new THREE.Mesh(new THREE.CircleGeometry(P.stumpR * 1.08, 40), new THREE.MeshStandardMaterial({ map: rtex, bumpMap: rtex, bumpScale: 2, roughness: 0.85, emissiveMap: rtex, emissive: '#2a1c10' }));
    top.rotation.x = -Math.PI / 2; top.position.set(P.stump.x, f + P.stumpH + 0.01, P.stump.z);
    group.add(top);
    // moss lip and a little ladder of shelf fungus up the side
    // cushion moss: speckled tones in the colour, a fine bump, and lumpy shapes rather than smooth domes
    this._mossTex();
    const mossG = new THREE.Group(), mossM = new THREE.MeshStandardMaterial({ color: '#c8d8b0', map: this._cushionMoss, roughness: 1, bumpMap: this._cushionMoss, bumpScale: 4 });
    for (let k = 0; k < 16; k++) {
      if (k % 5 === 2) continue; // gaps where the bare wood shows
      const a = k / 16 * Math.PI * 2 + Math.random() * 0.2, sz = 0.13 + Math.random() * 0.1;
      const blob = new THREE.Mesh(rockGeometry(70 + k, { lumpy: 0.3, detail: 2 }), mossM);
      blob.scale.set(sz * 1.8, sz * 0.7, sz * 1.2); blob.rotation.y = -a;
      blob.position.set(P.stump.x + Math.cos(a) * P.stumpR * 1.02, f + P.stumpH - 0.02, P.stump.z + Math.sin(a) * P.stumpR * 1.02);
      mossG.add(blob);
    }
    group.add(mossG); bakeGroup(mossG);
    const shelf = new THREE.MeshStandardMaterial({ color: '#d8b080', roughness: 0.8 });
    for (let i = 0; i < 3; i++) {
      const a = 2.2 + i * 0.35, y = f + 0.7 + i * 0.6;
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 6, 0, Math.PI, 0, Math.PI / 2), shelf);
      s.scale.y = 0.3; s.position.set(P.stump.x + Math.cos(a) * (P.stumpR + 0.05), y, P.stump.z + Math.sin(a) * (P.stumpR + 0.05)); s.rotation.y = -a + Math.PI / 2;
      s.castShadow = true; group.add(s);
    }
    // a tiny bunting of leaves pinned around the nook
    this.pileGroup = new THREE.Group(); group.add(this.pileGroup);
    this.treasureMats = TREASURE_COLS.map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.35, clearcoat: 1 }));
    this.acornMat = new THREE.MeshStandardMaterial({ color: '#a8682a', roughness: 0.5 });
    this.capMat = new THREE.MeshStandardMaterial({ color: '#6a4a2a', roughness: 0.9 });
    this.thimbleMat = new THREE.MeshStandardMaterial({ color: '#d8d0c0', metalness: 0.9, roughness: 0.3 });
    this._rebuildPile();
  }

  _treasureMesh(kind, i) {
    if (kind === 0) { // button
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 20), this.treasureMats[i % this.treasureMats.length]);
      return b;
    }
    if (kind === 1) { // acorn
      const g = new THREE.Group();
      const nut = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), this.acornMat); nut.scale.y = 1.3;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), this.capMat); cap.position.y = 0.05;
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.06, 5), this.capMat); stalk.position.y = 0.14;
      g.add(nut, cap, stalk);
      return g;
    }
    if (kind === 2) { // thimble
      return new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 14), this.thimbleMat);
    }
    // marble
    this._marbleMats = this._marbleMats || {};
    const ci = i % TREASURE_COLS.length;
    return new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), this._marbleMats[ci] || (this._marbleMats[ci] = new THREE.MeshPhysicalMaterial({ color: TREASURE_COLS[ci], roughness: 0.05, transmission: 0, clearcoat: 1, emissive: TREASURE_COLS[ci], emissiveIntensity: 0.15 })));
  }

  _rebuildPile() {
    if (!this.pileGroup) return;
    this.pileGroup.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.pileGroup.clear();
    const P = this.places, y0 = this.floorY + P.stumpH;
    const rnd = mulberry32(42);
    // a few starter treasures so the nook never looks empty
    const n = Math.min(this.hoardCount + 5, 46);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * P.stumpR * 0.8;
      const m = this._treasureMesh(Math.floor(rnd() * 4), i);
      const layer = Math.floor(i / 14);
      m.position.set(P.stump.x + Math.cos(a) * r * (1 - layer * 0.25), y0 + 0.05 + layer * 0.09 + (1 - r / P.stumpR) * 0.06 * layer, P.stump.z + Math.sin(a) * r * (1 - layer * 0.25));
      m.rotation.set((rnd() - 0.5) * 0.6, rnd() * 6, (rnd() - 0.5) * 0.6);
      m.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.pileGroup.add(m);
    }
    bakeGroup(this.pileGroup); // ~70 little meshes down to one per material
  }

  _buildLantern(group, P, f) {
    // a curled root post with a glass jar hanging from it, full of moonlight
    const bark = barkTextures();
    const post = [new THREE.Vector3(P.lantern.x - 0.35, f - 0.1, P.lantern.z), new THREE.Vector3(P.lantern.x - 0.4, f + 1.2, P.lantern.z), new THREE.Vector3(P.lantern.x - 0.3, f + 2.3, P.lantern.z), new THREE.Vector3(P.lantern.x + 0.05, f + 2.55, P.lantern.z), new THREE.Vector3(P.lantern.x + 0.15, f + 2.35, P.lantern.z)];
    const postCurve = new THREE.CatmullRomCurve3(post), postG = new THREE.TubeGeometry(postCurve, 30, 0.08, 8);
    { const uv = postG.attributes.uv, k = postCurve.getLength() / 0.6; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * k); }
    const pm = new THREE.Mesh(postG, new THREE.MeshStandardMaterial({ map: bark.map, color: new THREE.Color('#8a7460').multiplyScalar(2.2), roughness: 0.9, emissive: '#4a3a2c' }));
    pm.castShadow = true; group.add(pm);
    this.detailMats?.push(pm.material);
    // a few ivy leaves curling up the post
    const ivyMat = new THREE.MeshStandardMaterial({ color: '#6a9a48', roughness: 0.6, side: THREE.DoubleSide, emissive: '#2a4a1c' });
    const leafG = new THREE.CircleGeometry(0.1, 6); leafG.scale(0.8, 1, 1); leafG.translate(0, 0.06, 0);
    const curve = new THREE.CatmullRomCurve3(post);
    const ivy = new THREE.InstancedMesh(leafG, ivyMat, 14);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < 14; i++) {
      const u = 0.05 + i * 0.045, pt = curve.getPointAt(u), a = i * 2.4;
      pt.x += Math.cos(a) * 0.09; pt.z += Math.sin(a) * 0.09;
      e.set(-0.4 + Math.random() * 0.5, -a + Math.PI / 2, (Math.random() - 0.5) * 0.8); q.setFromEuler(e);
      m4.compose(pt, q, new THREE.Vector3(1, 1, 1).multiplyScalar(0.7 + Math.random() * 0.5));
      ivy.setMatrixAt(i, m4);
    }
    group.add(ivy);
    const L = new THREE.Group();
    L.position.set(P.lantern.x, P.lantern.y, P.lantern.z);
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.55, 4), new THREE.MeshBasicMaterial({ color: '#3a3020' }));
    string.position.y = 0.65; L.add(string);
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.6, 20, 1, true), new THREE.MeshPhysicalMaterial({ color: '#d8f0ff', roughness: 0.05, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
    L.add(jar);
    // soft inner glow on the glass and a little wire cage around it
    this.jarGlowMat = new THREE.MeshBasicMaterial({ color: '#a8c8ff', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.BackSide });
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.205, 0.56, 20, 1, true), this.jarGlowMat);
    L.add(glow);
    const wireMat = new THREE.MeshStandardMaterial({ color: '#6a5030', metalness: 0.7, roughness: 0.45 });
    const wires = [];
    for (const y of [-0.15, 0.12]) { const r = new THREE.TorusGeometry(0.235, 0.008, 4, 28); r.rotateX(Math.PI / 2); r.translate(0, y, 0); wires.push(r); }
    for (let i = 0; i < 4; i++) { const b = new THREE.CylinderGeometry(0.007, 0.007, 0.62, 4); const a = i * Math.PI / 2 + 0.4; b.translate(Math.cos(a) * 0.236, 0, Math.sin(a) * 0.236); wires.push(b); }
    const bail = new THREE.TorusGeometry(0.17, 0.009, 4, 20, Math.PI); bail.translate(0, 0.37, 0); wires.push(bail);
    L.add(new THREE.Mesh(mergeGeometries(wires), wireMat));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.08, 20), new THREE.MeshStandardMaterial({ color: '#8a6a3a', metalness: 0.6, roughness: 0.4 }));
    lid.position.y = 0.33; L.add(lid);
    const bottom = lid.clone(); bottom.position.y = -0.31; L.add(bottom);
    this.moonMat = new THREE.MeshBasicMaterial({ color: '#d8e8ff', toneMapped: false });
    this.moonOrb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), this.moonMat);
    L.add(this.moonOrb);
    this.lanternGroup = L;
    group.add(L);
    this.firePos = new THREE.Vector3(P.lantern.x, P.lantern.y, P.lantern.z);
    this.lanternLight?.removeFromParent();
    this.lanternLight = new THREE.PointLight('#c8dcff', 0, 9, 1.4);
    this.lanternLight.position.copy(this.firePos);
    group.add(this.lanternLight);
  }

  _buildFloorBits(group, P, W, D, f, rnd) {
    // ferns, grass and clover around the edges
    const fo = new Foliage(this.sway, { seed: 61 });
    const detail = this.engine?.quality?.detail ?? 1;
    const busy = (x, z) => Math.hypot(x - P.pond.x, (z - P.pond.z) / 1.0) < P.pondR + 0.2 || Math.hypot(x - P.cup.x, z - P.cup.z) < 1.4
      || Math.hypot(x - P.stump.x, z - P.stump.z) < P.stumpR + 0.3 || Math.abs(x - P.door.x) < P.doorR && z < -D + 2.2;
    grassField(group, this.sway, {
      count: [300, 700, 1100][detail], seed: 31, size: [0.18, 0.42], root: '#1c2e12', tip: '#8cb850',
      place: (r) => {
        // thicker toward the walls, sparse in the open middle where Pip plays
        const edge = r() < 0.65;
        const x = edge ? (r() < 0.5 ? -1 : 1) * (W / 2 - 0.25 - Math.pow(r(), 1.5) * 1.6) : (r() - 0.5) * (W - 0.6);
        const z = -0.4 - r() * (D - 0.8);
        if (busy(x, z)) return null;
        return { x, y: f, z, dry: r() < 0.08 };
      },
    });
    leafLitter(group, {
      count: [120, 280, 420][detail], seed: 32, colors: ['#8a5a2a', '#a8703a', '#6a4a24', '#c08a40', '#7a6a2a'],
      place: (r) => { const x = (r() - 0.5) * (W - 0.4), z = -0.3 - r() * (D - 0.6); return busy(x, z) ? null : { x, y: f, z }; },
    });
    for (const [x, z] of [[-W / 2 + 0.6, -9.4], [W / 2 - 0.5, -10.4], [-W / 2 + 0.5, -3.2], [P.door.x - P.doorR - 0.6, -D + 1.4], [W / 2 - 0.5, -2.0]]) {
      fo.clump('fern', new THREE.Vector3(x, f, z), { count: 7, size: [0.8, 1.3], tilt: [0.6, 1.1], color: '#8ab85a' });
    }
    for (let i = 0; i < 6; i++) fo.clump('heart', new THREE.Vector3((rnd() - 0.5) * (W - 1.5), f, -1.6 - rnd() * 2.5), { count: 4, size: [0.2, 0.3], tilt: [0.9, 1.3], color: '#6aa84a' });
    group.add(fo.build({ amount: 0.5, freq: 0.6 }));
    // pebbles
    const pebMat = addMossTop(new THREE.MeshStandardMaterial({ color: '#8a8478', roughness: 0.8 }), { color: '#6a9a3a', amount: 0.7 }), pebG = new THREE.Group();
    for (let i = 0; i < 14; i++) {
      const r = new THREE.Mesh(rockGeometry(100 + i, { detail: 1, flat: 0.5 }), pebMat);
      r.scale.setScalar(0.1 + rnd() * 0.18); r.position.set((rnd() - 0.5) * (W - 1), f, -1.5 - rnd() * (D - 3)); r.castShadow = true;
      pebG.add(r);
    }
    group.add(pebG); bakeGroup(pebG);
    // the teacup bed: painted porcelain with a gilt rim, and a knitted blanket
    const cupTex = (() => {
      const c = canvas(512, 256), g = c.getContext('2d'), r = mulberry32(919);
      const m = canvas(512, 256), mg = m.getContext('2d');
      g.fillStyle = '#fbf8f2'; g.fillRect(0, 0, 512, 256);
      mg.fillStyle = 'rgb(0,60,0)'; mg.fillRect(0, 0, 512, 256); // G = roughness, B = metalness
      // canvas y runs top-down, lathe v runs from the foot (bottom of texture) up to the rim (top)
      g.fillStyle = '#d8b060'; g.fillRect(0, 0, 512, 9); mg.fillStyle = 'rgb(0,70,255)'; mg.fillRect(0, 0, 512, 9);
      g.fillStyle = '#3a6ab8'; g.fillRect(0, 26, 512, 5);
      // sprigs: a curling stem, little leaves, a five-petal flower
      for (let i = 0; i < 14; i++) {
        const x = (i / 14) * 512 + r() * 20, y = 70 + r() * 110, s = 0.8 + r() * 0.5;
        g.strokeStyle = '#5a8a6a'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 18 * s, y + 20 * s); g.quadraticCurveTo(x - 4 * s, y + 4 * s, x, y); g.stroke();
        g.fillStyle = '#6a9a7a'; for (const [lx, ly, a] of [[-12, 14, -0.6], [-6, 8, 0.8]]) { g.save(); g.translate(x + lx * s, y + ly * s); g.rotate(a); g.beginPath(); g.ellipse(0, 0, 5 * s, 2.2 * s, 0, 0, 7); g.fill(); g.restore(); }
        const col = ['#3a6ab8', '#c86a8a', '#3a6ab8'][i % 3];
        g.fillStyle = col; for (let k = 0; k < 5; k++) { const a = k * 1.2566; g.beginPath(); g.ellipse(x + Math.cos(a) * 4.5 * s, y + Math.sin(a) * 4.5 * s, 3.6 * s, 2.4 * s, a, 0, 7); g.fill(); }
        g.fillStyle = '#e8c060'; g.beginPath(); g.arc(x, y, 1.8 * s, 0, 7); g.fill();
        for (let d = 0; d < 5; d++) { g.fillStyle = col; g.beginPath(); g.arc(x + (r() - 0.5) * 40, y + (r() - 0.5) * 34, 1 + r() * 1.2, 0, 7); g.fill(); }
      }
      g.fillStyle = '#d8b060'; g.fillRect(0, 246, 512, 10); mg.fillStyle = 'rgb(0,70,255)'; mg.fillRect(0, 246, 512, 10);
      const map = toTex(c), rm = toTex(m, { srgb: false });
      return { map, rm };
    })();
    const china = new THREE.MeshPhysicalMaterial({ color: '#ffffff', map: cupTex.map, roughnessMap: cupTex.rm, metalnessMap: cupTex.rm, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
    const plain = new THREE.MeshPhysicalMaterial({ color: '#f8f4ee', roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 });
    const cp = [];
    for (let i = 0; i <= 14; i++) { const u = i / 14; cp.push(new THREE.Vector2(0.45 + Math.pow(u, 0.7) * 0.5, u * 0.62)); }
    const cup = new THREE.Mesh(new THREE.LatheGeometry(cp, 48), china);
    cup.position.copy(P.cup); cup.position.y = f + 0.06; cup.castShadow = true;
    // the rim rolls over slightly, catching a gilt highlight
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.018, 6, 48), new THREE.MeshStandardMaterial({ color: '#e0b860', metalness: 1, roughness: 0.3 }));
    band.rotation.x = Math.PI / 2; band.position.set(P.cup.x, f + 0.68, P.cup.z);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.05, 8, 20, Math.PI * 1.3), plain);
    handle.position.set(P.cup.x - 0.98, f + 0.38, P.cup.z); handle.rotation.z = Math.PI * 0.35;
    // saucer: a foot ring, a shallow well and a raised rim
    const sp = [[0, 0.02], [0.95, 0.0], [1.0, 0.0], [1.02, 0.03], [0.9, 0.05], [0.9, 0.06], [1.15, 0.085], [1.32, 0.13], [1.34, 0.15], [1.3, 0.15], [1.12, 0.1], [0.88, 0.075], [0, 0.07]].map(([x, y]) => new THREE.Vector2(x, y));
    const saucer = new THREE.Mesh(new THREE.LatheGeometry(sp, 48), plain);
    saucer.position.set(P.cup.x, f, P.cup.z); saucer.receiveShadow = true;
    const sRim = new THREE.Mesh(new THREE.TorusGeometry(1.31, 0.012, 4, 56), band.material);
    sRim.rotation.x = Math.PI / 2; sRim.position.set(P.cup.x, f + 0.152, P.cup.z);
    const knit = (() => {
      const c = canvas(128, 128), g = c.getContext('2d');
      g.fillStyle = '#8a4a5a'; g.fillRect(0, 0, 128, 128);
      // columns of V stitches
      for (let y = -8; y < 136; y += 8) for (let x = 0; x < 128; x += 16) {
        for (const sd of [-1, 1]) {
          const gr = g.createLinearGradient(x + 8, y, x + 8 + sd * 7, y + 6);
          gr.addColorStop(0, '#f0b8c4'); gr.addColorStop(1, '#c87888');
          g.fillStyle = gr; g.beginPath(); g.ellipse(x + 8 + sd * 3.6, y + 5, 3.4, 5.6, -sd * 0.55, 0, 7); g.fill();
        }
      }
      const t = toTex(c); t.repeat.set(10, 3); return t;
    })();
    const blanket = new THREE.Mesh(new THREE.SphereGeometry(0.6, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#ffffff', map: knit, bumpMap: knit, bumpScale: 2, roughness: 1 }));
    blanket.scale.y = 0.32; blanket.position.set(P.cup.x, f + 0.16, P.cup.z);
    group.add(sRim);
    group.add(cup, band, handle, saucer, blanket);
    // the pond: a dark mirror with lily pads
    // dark water: deep in the middle, shallow and silty toward the edge, with a glassy clearcoat
    const pc = canvas(256, 256), pg = pc.getContext('2d');
    const prg = pg.createRadialGradient(128, 128, 10, 128, 128, 128);
    prg.addColorStop(0, '#081a1c'); prg.addColorStop(0.65, '#12302c'); prg.addColorStop(0.9, '#3a4a30'); prg.addColorStop(1, '#4a4a34');
    pg.fillStyle = prg; pg.fillRect(0, 0, 256, 256);
    const pondMat = new THREE.MeshPhysicalMaterial({ map: toTex(pc, { repeat: false }), roughness: 0.6, metalness: 0.1, envMapIntensity: 0.8 }); /* glossier water mirrored the grey env and read as stone at this grazing angle */
    const pond = new THREE.Mesh(new THREE.CircleGeometry(P.pondR, 48), pondMat);
    pond.rotation.x = -Math.PI / 2; pond.scale.y = 1.0; pond.position.set(P.pond.x, f + 0.02, P.pond.z);
    group.add(pond);
    this.pond = pond;
    // a glassy sheen on top: soft reflected light from the doorway, slow ripple rings and the odd water-strider dimple
    this.pondU = { uTime: { value: 0 }, uLight: { value: 1 } };
    const sheen = new THREE.Mesh(new THREE.CircleGeometry(P.pondR * 0.97, 48), new THREE.ShaderMaterial({
      uniforms: this.pondU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime, uLight; varying vec2 vP;
        void main(){
          vec2 p = vP / ${P.pondR.toFixed(2)};
          float r = length(p);
          float wob = sin(p.x * 11. + uTime * 0.8) * sin(p.y * 9. - uTime * 0.6) * 0.03;
          // reflected doorway glow toward the far side
          float refl = exp(-pow((p.x + 0.2 + wob) * 2.2, 2.) - pow((p.y - 0.45) * 2.6, 2.)) * 0.35;
          // ripple rings from two slow drips
          float rings = 0.;
          for (int i = 0; i < 2; i++) { float fi = float(i); vec2 c = vec2(sin(fi * 2.1 + 0.6) * 0.4, cos(fi * 1.7) * 0.3); float age = fract(uTime * 0.13 + fi * 0.5) * 7.; float d = length(p - c); rings += smoothstep(0.03, 0., abs(d - age * 0.18)) * (1. - age / 7.) * 0.5; }
          float edge = smoothstep(1., 0.85, r);
          vec3 col = vec3(0.75, 0.9, 0.85) * (refl + rings * 0.6) * edge * uLight;
          gl_FragColor = vec4(col, 1.);
        }`,
    }));
    sheen.rotation.x = -Math.PI / 2; sheen.scale.y = 1.0; sheen.position.set(P.pond.x, f + 0.025, P.pond.z); sheen.renderOrder = 2; sheen.userData.noShadow = true;
    group.add(sheen);
    // a ring of mossy stones instead of a smooth torus
    const pondG = new THREE.Group();
    const stoneMat = addMossTop(new THREE.MeshStandardMaterial({ color: '#7a7868', roughness: 0.85 }), { color: '#5a8a34', amount: 0.8 });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + rnd() * 0.15, rr = P.pondR + 0.02 + rnd() * 0.06, sz = 0.11 + rnd() * 0.08;
      const st = new THREE.Mesh(rockGeometry(300 + i, { detail: 1, flat: 0.6 }), stoneMat);
      st.scale.set(sz * 1.4, sz * 0.8, sz); st.rotation.y = a + rnd();
      st.position.set(P.pond.x + Math.cos(a) * rr, f + sz * 0.25, P.pond.z + Math.sin(a) * rr * 1.0); st.castShadow = true; pondG.add(st);
    }
    // lily pads: veined, notched, with a lighter rim; a pink water lily with layered petals
    const lc = canvas(128, 128), lg = lc.getContext('2d');
    const lrg = lg.createRadialGradient(64, 64, 4, 64, 64, 64); lrg.addColorStop(0, '#5a9a40'); lrg.addColorStop(0.85, '#3e7a30'); lrg.addColorStop(1, '#8aba5a');
    lg.fillStyle = lrg; lg.fillRect(0, 0, 128, 128);
    lg.strokeStyle = 'rgba(160,210,110,0.45)'; lg.lineWidth = 1;
    for (let k = 0; k < 22; k++) { const a = k / 22 * Math.PI * 2; lg.beginPath(); lg.moveTo(64, 64); lg.lineTo(64 + Math.cos(a) * 62, 64 + Math.sin(a) * 62); lg.stroke(); }
    const padMat = new THREE.MeshPhysicalMaterial({ map: toTex(lc, { repeat: false }), roughness: 0.35, clearcoat: 0.6, side: THREE.DoubleSide });
    for (let i = 0; i < 4; i++) {
      const pad = new THREE.Mesh(new THREE.CircleGeometry(0.18 + rnd() * 0.12, 24, 0.25, Math.PI * 2 - 0.35), padMat);
      pad.rotation.x = -Math.PI / 2; pad.rotation.z = rnd() * 6; pad.position.set(P.pond.x + (rnd() - 0.5) * 1.1, f + 0.035 + i * 0.002, P.pond.z + (rnd() - 0.5) * 0.6);
      pondG.add(pad);
    }
    const petalMat = new THREE.MeshStandardMaterial({ color: '#ffd8e8', emissive: '#ff8ac8', emissiveIntensity: 0.35, roughness: 0.5, side: THREE.DoubleSide });
    const fl = new THREE.Group();
    for (const [n, len, tilt, rot] of [[8, 0.09, 0.5, 0], [6, 0.075, 0.9, 0.3]]) {
      for (let k = 0; k < n; k++) {
        const pet = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), petalMat);
        pet.scale.set(len * 0.4, len * 0.12, len); pet.position.set(0, 0, len * 0.8); 
        const piv = new THREE.Group(); piv.rotation.set(0, k / n * Math.PI * 2 + rot, 0); const tl = new THREE.Group(); tl.rotation.x = -tilt; tl.add(pet); piv.add(tl); fl.add(piv);
      }
    }
    const heart = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshStandardMaterial({ color: '#ffd84a', emissive: '#ffb020', emissiveIntensity: 0.5 }));
    heart.position.y = 0.02; fl.add(heart);
    fl.position.set(P.pond.x + 0.3, f + 0.05, P.pond.z - 0.1); pondG.add(fl);
    group.add(pondG); bakeGroup(pondG);
    this.ripples = [];
    // bubble toy: a soap-film orb
    const Y = this.yarn;
    if (!Y.mesh) {
      Y.mesh = new THREE.Mesh(new THREE.SphereGeometry(Y.r, 28, 20), new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.02, metalness: 0, transmission: 0, transparent: true, opacity: 0.35, iridescence: 1, iridescenceIOR: 1.3, iridescenceThicknessMinimum: 200, iridescenceThicknessMaximum: 600, clearcoat: 1, envMapIntensity: 2.0, depthWrite: false }));
      Y.mesh.renderOrder = 5;
      /* a soap film is nearly invisible face-on and bright at the rim (fresnel), with swirling colour bands */
      Y.mesh.material.onBeforeCompile = (sh) => {
        sh.uniforms.uBT = this._bubbleT = { value: 0 };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uBT;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normal * (sin(position.y * 9.0 + uBT * 4.1) * sin(position.x * 7.0 - uBT * 3.3) * 0.012 + sin(position.z * 11.0 + uBT * 5.0) * 0.006); /* the film never quite holds still */');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBT;')
          .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          { float fr = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.2);
            float sw = sin(vViewPosition.y * 18.0 + vViewPosition.x * 9.0 + uBT * 1.3) * 0.5 + 0.5;
            vec3 band = 0.5 + 0.5 * cos(6.2831 * (sw * 0.8 + fr + vec3(0.0, 0.33, 0.67)));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.6 + band * 0.55, 0.45);
            gl_FragColor.a = clamp(0.05 + fr * 0.85, 0.0, 0.9); }`);
      };
      this.root.add(Y.mesh);
      Y.pos.set(0.05 * W, f + Y.r, -5.6);
    }
  }

  spawn(saved) {
    const s = saved?.creatures?.[0];
    this.hoardCount = saved?.extra?.hoard || 0;
    this._rebuildPile();
    this.pip = makePip(this, this.nav, { id: 1, name: this.config.pip.name, ...(s || {}) });
    this.root.add(this.pip.rig.group, this.pip.rig.tail.mesh);
    this.creatures = [this.pip];
  }

  serializeExtra() { return { hoard: this.hoardCount }; }
  resetExtra() { this.hoardCount = 0; this._rebuildPile(); for (const it of [...this.items]) this.removeItem(it); this.pip?.dispose(); }

  _buildSnail(group) {
    // a garden snail slowly working its way up and down the big pink mushroom's stem
    if (!this.snailStem) return;
    const S = new THREE.Group(), body = new THREE.Group(); S.add(body);
    const skin = new THREE.MeshPhysicalMaterial({ color: '#c9b48c', roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.2, sheen: 0.3 });
    const foot = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.3, 4, 10), skin); foot.scale.z = 0.55; foot.position.z = 0.03; body.add(foot);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), skin); head.scale.set(0.9, 1.1, 0.8); head.position.set(0, 0.19, 0.05); body.add(head);
    const stalks = [];
    for (const sx of [-1, 1]) {
      const st = new THREE.Group(); st.position.set(sx * 0.025, 0.22, 0.07); st.rotation.set(0.5, 0, -sx * 0.35);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.013, 0.12, 6), skin); c.position.y = 0.06; st.add(c);
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), new THREE.MeshStandardMaterial({ color: '#2a2018', roughness: 0.3 })); e.position.y = 0.125; st.add(e);
      body.add(st); stalks.push(st);
    }
    // the shell: two whorls and a tip, spiral face turned to the viewer, with growth bands from a canvas
    const c = canvas(128, 32), g = c.getContext('2d');
    g.fillStyle = '#8a5530'; g.fillRect(0, 0, 128, 32);
    for (let i = 0; i < 128; i += 6) { g.fillStyle = i % 18 === 0 ? 'rgba(240,210,150,0.55)' : 'rgba(60,30,15,0.35)'; g.fillRect(i, 0, 2, 32); }
    const shellMat = new THREE.MeshPhysicalMaterial({ map: toTex(c, { repeat: false }), roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.25 });
    const shell = new THREE.Group(); shell.position.set(0, -0.03, 0.1);
    const w1 = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.05, 10, 24), shellMat); shell.add(w1);
    const w2 = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.032, 8, 18), shellMat); w2.position.set(0.012, 0.012, 0.035); shell.add(w2);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), shellMat); tip.position.set(0.018, 0.018, 0.055); shell.add(tip);
    shell.rotation.y = 0.35; bakeGroup(shell); body.add(shell);
    S.scale.setScalar(1.4); S.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    group.add(S);
    this.snail = { S, body, stalks, y: 2.4, dir: 1, ang: 0, pause: 0, t: 0 };
  }

  _updateSnail(dt, t) {
    const n = this.snail; if (!n) return;
    const M = this.snailStem, f = this.floorY;
    if (n.pause > 0) n.pause -= dt;
    else {
      n.y += n.dir * dt * 0.045;
      if (Math.random() < dt * 0.03) n.pause = 4 + Math.random() * 8; // stops for a look about
      if (n.y > 3.7 || n.y < 1.7) { n.dir = -n.dir; n.y = THREE.MathUtils.clamp(n.y, 1.7, 3.7); n.pause = 3; }
    }
    const want = n.dir > 0 ? 0 : Math.PI;
    n.ang += (want - n.ang) * Math.min(1, dt * 0.6);
    const u = n.y / M.h, rad = M.capR * 0.22 * (1 + (1 - u) * 0.6 + Math.sin(u * 3) * 0.08);
    n.S.position.set(M.x - Math.sin(M.lean) * n.y, f + n.y * Math.cos(M.lean), M.z + rad + 0.015);
    n.S.rotation.z = M.lean + n.ang + Math.sin(t * 0.3) * 0.08;
    const moving = n.pause > 0 ? 0 : 1;
    n.body.scale.y = 1 + Math.sin(t * 3.2) * 0.04 * moving; // ripples along the foot
    n.tuck = Math.max(0, (n.tuck || 0) - dt * 0.25);
    n.stalks.forEach((st) => st.scale.setScalar(1 - Math.min(1, n.tuck * 1.6) * 0.85));
    n.stalks.forEach((st, i) => { st.rotation.x = 0.5 + Math.sin(t * 1.3 + i * 1.7) * 0.18; st.rotation.z = (i ? -1 : 1) * (0.35 + Math.sin(t * 0.9 + i) * 0.12); });
  }

  /** Pip's glowing tail tip throws a soft warm pool of light on the moss under it (stronger at night, fades as it rises) */
  _tailPool() {
    const pip = this.pip, tip = pip?.spade; if (!tip) return;
    if (!this._tailGlow) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      rg.addColorStop(0, 'rgba(255,232,160,0.9)'); rg.addColorStop(0.35, 'rgba(255,214,130,0.35)'); rg.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      this._tailGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
      this._tailGlow.rotation.x = -Math.PI / 2; this._tailGlow.renderOrder = 2; this._tailGlow.userData.noShadow = true;
      this.root.add(this._tailGlow);
    }
    tip.getWorldPosition(_v);
    const f = this.floorY, h = Math.max(0, _v.y - f);
    const k = Math.max(0, 1 - h / 2.2) * (0.25 + 0.75 * (this.lighting?.night || 0));
    this._tailGlow.visible = k > 0.02;
    this._tailGlow.position.set(_v.x, f + 0.03, _v.z);
    const sc = 0.7 + h * 0.5; this._tailGlow.scale.set(sc, sc, 1);
    this._tailGlow.material.opacity = Math.min(1, 1.1 * k);
  }

  /** a ring spreading on the pond where something touched it (Pip lapping) */
  lapRipple(x, z) {
    const P = this.places;
    if (Math.hypot(x - P.pond.x, (z - P.pond.z) / 1.0) > P.pondR) { x = P.pond.x + (x - P.pond.x) * 0.8; z = P.pond.z + (z - P.pond.z) * 0.8; }
    if (!this._laps) {
      this._laps = [];
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#dff4ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        m.visible = false; m.renderOrder = 3; m.userData.noShadow = true; this.root.add(m); this._laps.push({ m, age: 9 });
      }
    }
    const L = this._laps.reduce((a, b) => (a.age > b.age ? a : b));
    L.age = 0; L.m.position.set(x, this.floorY + 0.05, z); L.m.visible = true;
  }

  _updateLaps(dt) {
    for (const L of this._laps || []) {
      if (!L.m.visible) continue;
      L.age += dt; const r = 0.05 + L.age * 0.35;
      L.m.scale.set(r, 1, r); L.m.material.opacity = Math.max(0, 0.5 * (1 - L.age / 1.6));
      if (L.age > 1.6) L.m.visible = false;
    }
  }

  tick(dt, t) {
    this._updateLaps(dt);
    if (this._bubbleT) this._bubbleT.value = t;
    if (this.rimMat) this.rimMat.emissiveIntensity = 0.3 + 1.7 * (1 - (this.lighting?.night || 0)); /* daylight from the doorway catches the bark rim */
    this._updateSnail(dt, t);
    if (this.pondU) this.pondU.uTime.value = t;
    eyeshine(this.pip?.rig, this.engine.view.camera.position, this.lighting?.night || 0, dt, { glow: '#b8ff70', gain: 1.6 }); // foxes' eyes glow green-gold in the dark
    this._tailPool();
    if (this.pondU) { // a bead of water falls from the roots just before each of the shader's drip rings (same timing and centres)
      const P = this.places, R = P.pondR, f = this.floorY, h = 4.5, fall = Math.sqrt(2 * h / 9);
      this._dripPh = this._dripPh || [0, 0];
      for (let i = 0; i < 2; i++) {
        const ph = (t + fall) * 0.13 + i * 0.5, prev = this._dripPh[i]; this._dripPh[i] = ph;
        if (Math.floor(ph) !== Math.floor(prev) && prev > 0) {
          const cx = Math.sin(i * 2.1 + 0.6) * 0.4, cy = Math.cos(i * 1.7) * 0.3;
          const x = P.pond.x + cx * R, z = P.pond.z - cy * R * 1.0;
          this.sparks.spawn(_v.set(x, f + h, z), _v2.set(0, 0, 0), { life: fall + 0.05, size: 0.05, color: '#dff4ff', alpha: 0.9, gravity: 9, drag: 0, floor: f + 0.03 });
          this._splashAt = this._splashAt || []; this._splashAt.push({ at: t + fall, x, z });
        }
      }
      for (const sp of this._splashAt || []) if (t >= sp.at && !sp.done) { sp.done = true; for (let k = 0; k < 5; k++) { const a = Math.random() * 6.28; this.sparks.spawn(_v.set(sp.x, f + 0.04, sp.z), _v2.set(Math.cos(a) * 0.35, 0.9 + Math.random() * 0.5, Math.sin(a) * 0.35), { life: 0.4, size: 0.03, color: '#dff4ff', alpha: 0.8, gravity: 7, drag: 0.2 }); } }
      if (this._splashAt?.length > 4) this._splashAt = this._splashAt.filter((sp) => !sp.done);
    }
    if (this.doorMat) this.doorMat.uniforms.uTime.value = t;
    if (this.doorMat) { // the deer: walk in, maybe stop to graze, walk on (w = 1|2 walking frames, 3 grazing)
      const D = this._deer ??= { next: 30 + Math.random() * 60, x: 0, dir: 1, on: false, graze: 0, grazed: false };
      const u = this.doorMat.uniforms.uDeerS.value, night = this.lighting?.night || 0;
      if (!D.on && t > D.next && night < 0.5 && (this._rain?.k || 0) < 0.3) { D.on = true; D.dir = Math.random() < 0.5 ? 1 : -1; D.x = D.dir > 0 ? -0.2 : 1.2; D.grazed = false; }
      if (D.on) {
        if (D.graze > 0) { D.graze -= dt; u.w = 3; }
        else { D.x += D.dir * dt * 0.035; u.w = 1 + (Math.floor(t * 3) % 2); if (!D.grazed && Math.abs(D.x - 0.5) < 0.15 && Math.random() < dt * 0.4) { D.graze = 5 + Math.random() * 6; D.grazed = true; } }
        u.x = D.x; u.y = D.dir; u.z = 0.12;
        if (D.x < -0.25 || D.x > 1.25) { D.on = false; u.w = 0; D.next = t + 70 + Math.random() * 90; }
      } else u.w = 0;
    }
    if (this.doorMat) { // night eyes in the doorway: appear, blink once or twice, vanish
      const E = this._eyes ??= { next: 40 + Math.random() * 60, t0: -99, dur: 0 }, u = this.doorMat.uniforms.uEyes.value, night = this.lighting?.night || 0;
      if (t > E.next && night > 0.6) { E.t0 = t; E.dur = 5 + Math.random() * 4; E.next = t + 70 + Math.random() * 80; u.x = 0.25 + Math.random() * 0.5; u.y = 0.26 + Math.random() * 0.1; }
      const k = t - E.t0;
      if (k < E.dur) { u.z = Math.min(1, k / 0.6, (E.dur - k) / 0.4); const b = (k % 2.7); u.w = b > 2.45 ? 0.08 : 1; } else u.z = 0;
      if (k > 0 && k < 0.05 && this.pip) { this.pip.lookAt = this.places.door.clone().setY(this.floorY + 1); this.pip.lookUntil = this.pip.t + 3; }
    }
    if (this.doorMat) { // now and then a shower passes outside the doorway
      const R = (this._rain ||= { next: 120 + Math.random() * 120, until: 0, k: 0 });
      if (t > R.next && t > R.until) { R.until = t + 40 + Math.random() * 20; R.next = R.until + 180 + Math.random() * 240; }
      R.k += ((t < R.until ? 1 : 0) - R.k) * Math.min(1, dt * 0.35);
      this.doorMat.uniforms.uRain.value = R.k;
      this.audio?.setRain(R.k * 0.6); // muffled: it's outside
      if (R.k > 0.3 && Math.random() < dt * 5 * R.k) { // water gathers on the arch and drips just inside the doorway
        const P = this.places, r = P.doorR, x = (Math.random() * 2 - 1) * r * 0.85, f = this.floorY;
        this.sparks.spawn(_v.set(P.door.x + x, f + r * 0.6 + Math.sqrt(Math.max(0, r * r - x * x)) - 0.05, -this.D + 1.15), _v2.set(0, -0.2, 0.05), { life: 1.2, size: 0.04, color: '#d8ecff', alpha: 0.8, gravity: 9, drag: 0.1, floor: f + 0.03 });
      }
    }
    this.fire = Math.max(0.12, this.fire - dt / 300);
    const L = this.lighting;
    const shimmer = 0.92 + Math.sin(t * 2.3) * 0.05 + Math.sin(t * 5.7) * 0.03;
    // moon lantern
    const charge = this.fire;
    this.moonMat.color.setRGB(0.85, 0.92, 1).multiplyScalar(0.6 + charge * 2.4 * shimmer);
    this.moonOrb.scale.setScalar(0.7 + charge * 0.4 + Math.sin(t * 3) * 0.03);
    this.jarGlowMat.opacity = 0.12 + charge * 0.3 * shimmer;
    this.lanternLight.intensity = (1.2 + L.night * 3.5) * charge * shimmer;
    this.lanternGroup.rotation.z = Math.sin(t * 0.7) * 0.04;
    if (charge > 0.3 && Math.random() < dt * 3 * charge) this.sparks.spawn(_v.copy(this.firePos).add(_v2.set((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.3)), _v2.set(0, 0.15, 0), { life: 1.2, size: 0.05, color: '#d8e8ff', alpha: 1, drag: 0.5 });
    // fairy lights twinkle
    if (this.fairy) {
      const c = new THREE.Color();
      for (let i = 0; i < this.fairyBase.length; i++) {
        const tw = 0.65 + 0.35 * Math.sin(t * (0.8 + (i % 7) * 0.23) + i * 1.7);
        this.fairy.setColorAt(i, c.copy(this.fairyBase[i]).multiplyScalar((0.4 + L.fairy * 2.2) * tw));
      }
      this.fairy.instanceColor.needsUpdate = true;
    }
    // mushrooms pulse, brighter after you tap them
    for (const m of this.mushTaps || []) m.kick = Math.max(0, m.kick - dt * 0.6);
    if (this._pipSneeze && this.time > this._pipSneeze) { this._pipSneeze = 0; const p = this.pip; if (p && p.plan[0]?.type !== 'sleep' && p._interruptible()) p.plan.unshift({ type: 'sneeze' }); }
    { // the giant mushrooms answer Pip: a soft pulse when it brushes past a stem or lands on a cap
      const pp = this.pip?.pos;
      if (pp) for (const m of this.mushTaps || []) {
        const d = Math.hypot(pp.x - m.pos.x, pp.z - m.pos.z);
        const touch = (d < 1.3 && pp.y < this.floorY + 0.6) || (d < m.r + 0.2 && Math.abs(pp.y - m.pos.y) < 0.8);
        if (touch && !m.touching) m.kick = Math.max(m.kick, pp.y > this.floorY + 1 ? 0.7 : 0.4);
        m.touching = touch;
      }
    }
    const kick = Math.max(...(this.mushTaps || [{ kick: 0 }]).map((m) => m.kick));
    const pulse = 0.85 + Math.sin(t * 0.9) * 0.15;
    for (const g of this.glowMats) {
      if (g.gill) g.mat.color.copy(g.gill).multiplyScalar((0.3 + L.mush * 1.8) * pulse + kick * 1.5);
      else g.mat.emissiveIntensity = g.base * (0.3 + L.mush * 1.6) * pulse + kick * 0.6;
    }
    // now and then a big cap breathes out a slow drift of glowing spores from its gills (more at night)
    this.sporeT = (this.sporeT ?? 6) - dt * (0.3 + L.night * 0.9);
    if (this.sporeT < 0 && this.mushTaps?.length) {
      this.sporeT = 8 + Math.random() * 10;
      const m = this.mushTaps[Math.floor(Math.random() * this.mushTaps.length)];
      m.kick = Math.max(m.kick, 0.25);
      const pp = this.pip; // Pip perched under a puffing cap gets a noseful of spores
      if (pp && Math.hypot(pp.pos.x - m.pos.x, pp.pos.z - m.pos.z) < m.r + 0.6 && pp.pos.y > m.pos.y - 2.5) { this._pipSneeze = this.time + 1.2 + Math.random(); this.sneezeColor = m.glow; }
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * m.r * 0.8;
        this.sparks.spawn(_v.copy(m.pos).add(_v2.set(Math.cos(a) * rr, -0.15 - Math.random() * 0.1, Math.sin(a) * rr)),
          _v2.set(Math.cos(a) * 0.45 + 0.1, -0.2 + Math.random() * 0.25, Math.sin(a) * 0.45), { life: 3 + Math.random() * 2, size: 0.07 + Math.random() * 0.05, grow: -0.01, color: m.glow, alpha: 1, drag: 0.5, gravity: 0.04 });
      }
    }
    if (this.mushLight) this.mushLight.intensity = (L.mush * 3 + this.mushTaps[0].kick * 6 + this.mushTaps[1].kick * 3) * pulse;
    this.flash.intensity *= Math.exp(-dt * 5);
    this.flies?.update(t); this.spores?.update(t); this.dust?.update(t);
    headVisit(this.moths, this.pip, this._mVisit || (this._mVisit = {}), dt, { lift: 0.62, fwd: 0.1 });
    this.moths?.update(dt, t);
    watchNearby(this.moths?.list, this.pip, dt);
    if (this.flies) this.flies.uniforms.uLight.value = 0.25 + L.night * 0.75;
    this._updateYarn(dt);
    this._updateItems(dt);
  }

  applyLighting(L) {
    if (this.sway?.uTrans) this.sway.uTrans.value = 0.3 * (1 - (L.night ?? 0));
    if (this.doorMat) this.doorMat.color.copy(L.door);
    if (this.shafts) this.shafts.userData.uniforms.uI.value = L.shafts * 0.25;
    if (this.holeShafts) this.holeShafts.userData.uniforms.uI.value = L.shafts * 0.2;
    if (this.holeMat) this.holeMat.color.copy(L.door);
    if (this.dust) this.dust.uniforms.uLight.value = L.shafts;
    if (this.fairyLight) this.fairyLight.intensity = L.fairy * 4.5;
    if (this.lichenMat) this.lichenMat.color.setScalar(0.25 + L.mush * 1.6);
    if (this.wallMats) for (const m of this.wallMats) m.emissive.setRGB(1.0, 0.78, 0.55).multiplyScalar((L.bounce ?? 0.2) * (m.userData.bounce || 1));
    if (this.spores) this.spores.uniforms.uLight.value = 0.3 + L.night * 0.7;
  }

  /** Pip's "breath": a stream of lavender and gold sparkles */
  breathe(from, dir, power = 1) {
    for (let i = 0; i < 20 * power; i++) {
      const v = _v2.copy(dir).multiplyScalar(1.6 + Math.random() * 1.6).add(_v.set((Math.random() - 0.5) * 0.6, (Math.random() - 0.2) * 0.5, (Math.random() - 0.5) * 0.6));
      const k = Math.random();
      this.sparks.spawn(from, v, { life: 0.6 + Math.random() * 0.6, size: 0.06 + Math.random() * 0.1, color: k < 0.4 ? '#fff4c8' : k < 0.75 ? '#c8a8ff' : '#8ad8ff', alpha: 1, drag: 1.8, gravity: -0.4 });
    }
    this.flash.position.copy(from).addScaledVector(dir, 0.6);
    this.flash.intensity = 3 * power;
    this.audio?.chime({ gain: 0.02 * power });
    haptic(8);
  }

  /** sneezes and sighs come out as a little puff of glitter */
  smoke(from, n = 2) {
    for (let i = 0; i < n * 3; i++) this.sparks.spawn(from, _v.set((Math.random() - 0.5) * 0.5, 0.2 + Math.random() * 0.4, (Math.random() - 0.5) * 0.5), { life: 1.0 + Math.random(), size: 0.04, color: Math.random() < 0.5 ? '#ffe8a8' : '#d8b8ff', alpha: 1, drag: 1.2, gravity: 0.3 });
  }

  relight() {
    this.fire = 1;
    for (let i = 0; i < 40; i++) this.sparks.spawn(this.firePos, _v.set((Math.random() - 0.5) * 2, (Math.random() - 0.3) * 2, (Math.random() - 0.5) * 2), { life: 1.4, size: 0.07, color: '#d8e8ff', alpha: 1, drag: 1.4 });
    this.flash.position.copy(this.firePos); this.flash.intensity = 5;
  }

  /* -------------------------------------------------------------- toys & items */
  _updateYarn(dt) {
    const Y = this.yarn, n = this.nav;
    if (!Y.mesh || !n) return;
    // light and floaty: low gravity, gentle drag, springy bounce
    Y.vel.y -= 3.2 * dt; Y.pos.addScaledVector(Y.vel, dt);
    Y.vel.multiplyScalar(Math.exp(-dt * 0.4));
    const gy = this.floorY + Y.r;
    if (Y.pos.y < gy) { Y.pos.y = gy; Y.vel.y = Y.vel.y < -0.4 ? -Y.vel.y * 0.6 : 0; Y.vel.x *= Math.exp(-dt * 1.2); Y.vel.z *= Math.exp(-dt * 1.2); }
    const b = n.bounds;
    if (Y.pos.x < b.minX - 0.4 || Y.pos.x > b.maxX + 0.4) { Y.vel.x *= -0.6; Y.pos.x = THREE.MathUtils.clamp(Y.pos.x, b.minX - 0.4, b.maxX + 0.4); }
    if (Y.pos.z < b.minZ || Y.pos.z > -0.6) { Y.vel.z *= -0.6; Y.pos.z = THREE.MathUtils.clamp(Y.pos.z, b.minZ, -0.6); }
    if (Y.pos.y > this.H / 2 - 1) { Y.pos.y = this.H / 2 - 1; Y.vel.y = -Math.abs(Y.vel.y) * 0.5; }
    for (const o of n.obstacles) {
      const dx = Y.pos.x - o.x, dz = Y.pos.z - o.z, d = Math.hypot(dx, dz), r = o.r * 0.85 + Y.r;
      if (d < r && d > 1e-4 && Y.pos.y < this.floorY + 2.6) { Y.pos.x = o.x + dx / d * r; Y.pos.z = o.z + dz / d * r; const vn = (Y.vel.x * dx + Y.vel.z * dz) / d; if (vn < 0) { Y.vel.x -= 1.6 * vn * dx / d; Y.vel.z -= 1.6 * vn * dz / d; } }
    }
    Y.mesh.position.copy(Y.pos);
    Y.mesh.rotation.y += dt * 0.5;
    const wob = Math.min(0.12, Y.vel.length() * 0.03);
    Y.mesh.scale.set(1 + wob * Math.sin(this.time * 9), 1 - wob * Math.sin(this.time * 9), 1 + wob * Math.cos(this.time * 9));
  }
  collide(dt) { const p = this.pip; if (p) bumpBall(p, this.yarn, { len: 0.75, r: 0.26, floorY: this.floorY, onFloor: p.alt < 0.1, dt }); }
  kickYarn(dir, power) { const Y = this.yarn; Y.vel.x += dir.x * power * 0.8; Y.vel.z += dir.z * power * 0.8; Y.vel.y += power * 0.9; this.audio?.tap(1200); }

  /** drop something from the top: a treasure, or a moonberry (treat) */
  dropItem(kind, x, z) {
    if (this.items.length >= 4) { this.engine.ui?.toast(`${this.pip.name} has plenty to sort through already`); return; }
    if (x === undefined) { x = (Math.random() - 0.5) * this.W * 0.6; z = -2.5 - Math.random() * 4.5; }
    let mesh;
    const food = kind === 'berry';
    if (food) {
      mesh = new THREE.Group();
      const c = new THREE.Color('#6a8aff');
      const berryMat = new THREE.MeshPhysicalMaterial({ color: '#4a5ad8', roughness: 0.25, clearcoat: 1, emissive: c, emissiveIntensity: 0.6 });
      for (const [bx, by, bz] of [[0, 0, 0], [0.09, 0.03, 0.04], [-0.06, 0.05, 0.07]]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), berryMat); b.position.set(bx, by, bz); mesh.add(b); }
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), new THREE.MeshStandardMaterial({ color: '#4a8a3a' })); leaf.position.y = 0.14; mesh.add(leaf);
    } else {
      mesh = this._treasureMesh(Math.floor(Math.random() * 4), Math.floor(Math.random() * 6));
      mesh.scale.setScalar(1.4);
    }
    mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    // treasures drift down on a leaf-like flutter; berries just fall
    const it = { kind, food, mesh, pos: new THREE.Vector3(x, this.H / 2 - 0.6, z), vel: new THREE.Vector3(0, 0, 0), landed: false, held: false, spin: (Math.random() - 0.5) * 6, flutter: Math.random() * 6 };
    mesh.position.copy(it.pos);
    this.root.add(mesh);
    this.items.push(it);
    this.sparks.spawn(it.pos, _v.set(0, -0.5, 0), { life: 0.8, size: 0.3, color: food ? '#8ab8ff' : '#ffe8a8', alpha: 0.6 });
    this.audio?.chime({ gain: 0.03 });
    haptic(6);
  }

  _updateItems(dt) {
    for (const it of this.items) {
      if (it.held) continue;
      if (!it.landed) {
        it.vel.y -= 9.8 * dt;
        if (!it.food) { it.vel.y = Math.max(it.vel.y, -3.2); it.flutter += dt * 3; it.vel.x = Math.sin(it.flutter) * 0.8; }
        it.pos.addScaledVector(it.vel, dt);
        it.mesh.rotation.y += it.spin * dt; it.mesh.rotation.x += it.spin * 0.4 * dt;
        if (it.pos.y < this.floorY + 0.1) {
          it.pos.y = this.floorY + 0.1;
          if (it.vel.y < -2.5) { it.vel.y *= -0.3; it.vel.x = (Math.random() - 0.5) * 1.0; it.vel.z = (Math.random() - 0.5) * 1.0; this.audio?.tap(it.food ? 300 : 1000); }
          else { it.landed = true; it.mesh.rotation.set(0, it.mesh.rotation.y, 0); }
        }
        // don't land inside the pond or stump
        const P = this.places;
        if (Math.hypot(it.pos.x - P.pond.x, it.pos.z - P.pond.z) < P.pondR + 0.2) it.pos.z += 0.04;
        if (Math.hypot(it.pos.x - P.stump.x, it.pos.z - P.stump.z) < P.stumpR + 0.3) it.pos.z += 0.04;
        it.mesh.position.copy(it.pos);
      } else if (!it.food) it.mesh.rotation.y += dt * 0.6;
    }
  }

  removeItem(it) {
    it.mesh.parent?.remove(it.mesh);
    it.mesh.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.items = this.items.filter((x) => x !== it);
  }

  addToHoard() { this.hoardCount++; this._rebuildPile(); this.save(); }

  onFeed(x, z) { this.dropItem('berry', x, z); }

  handleTap(info) {
    const ray = info.ray;
    const c = this.creatureAtRay(ray, 1.0);
    if (c) { c.onPoked(); haptic(10); return true; }
    const sn = this.snail;
    if (sn && this.rayDist(ray, sn.S.position) < 0.45) { sn.tuck = 1; sn.pause = Math.max(sn.pause, 5); haptic(5); this.pip?.notice?.(sn.S.position, 'snail'); return true; } // eyes pull in
    if (this.rayDist(ray, this.yarn.pos) < this.yarn.r + 0.35) { this.kickYarn(_v.copy(ray.dir).setY(0).normalize(), 3); this.pip?.notice(this.yarn.pos, 'yarn'); return true; }
    if (this.rayDist(ray, this.firePos) < 0.6) {
      this.fire = Math.min(1, this.fire + 0.1);
      for (let i = 0; i < 16; i++) this.sparks.spawn(this.firePos, _v.set((Math.random() - 0.5) * 1.2, (Math.random() - 0.3) * 1.2, (Math.random() - 0.5) * 1.2), { life: 1.0, size: 0.06, color: '#d8e8ff', alpha: 1, drag: 1.2 });
      this.audio?.chime({ gain: 0.04 });
      haptic(8);
      return true;
    }
    for (const m of this.mushTaps || []) {
      if (this.rayDist(ray, m.pos) < m.r) {
        m.kick = 1;
        for (let i = 0; i < 26; i++) this.sparks.spawn(_v.copy(m.pos).add(_v2.set((Math.random() - 0.5) * m.r * 1.6, -0.1, (Math.random() - 0.5) * m.r * 1.6)), _v2.set((Math.random() - 0.5) * 0.3, -0.2 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3), { life: 2.4, size: 0.05, color: m.glow, alpha: 1, drag: 0.8, gravity: 0.15 });
        this.audio?.chime({ gain: 0.035 });
        this.pip?.notice(m.pos, 'mushroom');
        haptic(8);
        return true;
      }
    }
    if (info.ndc.y > 0.8) {
      const p = this.pointAtDepth(ray, -2.5 - Math.random() * 4);
      this.dropItem('treasure', THREE.MathUtils.clamp(p.x, -this.W / 2 + 0.8, this.W / 2 - 0.8), p.z);
      return true;
    }
    return false;
  }
}

let _forest = null;
function forestTexture() {
  if (_forest) return _forest;
  const c = canvas(256, 256), g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 256); sky.addColorStop(0, '#f4fbff'); sky.addColorStop(0.55, '#d8ecd8'); sky.addColorStop(1, '#8ab868');
  g.fillStyle = sky; g.fillRect(0, 0, 256, 256);
  // far tree trunks and canopy blobs, layered for depth
  for (const [n, col, w, alpha] of [[10, '#a8c8a0', 8, 0.7], [7, '#6a9a68', 14, 0.85], [5, '#3a5a3a', 22, 1]]) {
    g.globalAlpha = alpha;
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 256;
      g.fillStyle = col; g.fillRect(x - w / 2, 40 + Math.random() * 60, w, 220);
      g.beginPath(); g.ellipse(x, 40 + Math.random() * 40, w * 3, w * 2.2, 0, 0, 7); g.fill();
    }
  }
  g.globalAlpha = 1;
  // meadow and flowers
  g.fillStyle = '#7ab05a'; g.fillRect(0, 200, 256, 56);
  for (let i = 0; i < 60; i++) { g.fillStyle = ['#ffffff', '#ffe08a', '#ffb0c8', '#c8b0ff'][i % 4]; g.beginPath(); g.arc(Math.random() * 256, 205 + Math.random() * 50, 1.5 + Math.random() * 1.5, 0, 7); g.fill(); }
  _forest = toTex(c, { repeat: false });
  return _forest;
}
