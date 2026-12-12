import * as THREE from 'three';
import { RoomWorld } from '../common/RoomWorld.js';
import { rockGeometry, vineGeometry, Foliage } from '../common/plants.js';
import { stoneTextures, canvas, toTex, soilSectionCanvas } from '../common/tex.js';
import { swayMaterial } from '../common/sway.js';
import { Motes, buildShafts } from '../common/Particles.js';
import { Ambience } from '../common/Ambience.js';
import { mulberry32, fbmField } from '../../core/textures.js';
import { haptic } from '../../core/haptics.js';
import { Drifter } from './Drifter.js';
import { grassField } from '../common/groundcover.js';
import { Flutterers } from '../common/Flutter.js';
import { bakeGroup } from '../common/bake.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

const _white = new THREE.Color('#ffffff');
/** a hexagonal crystal: prism body with a faceted point (and optionally a point at both ends) */
function crystalGeometry(r, h, both = false) {
  const tip = r * 1.6;
  const pts = both ? [new THREE.Vector2(0, -h / 2), new THREE.Vector2(r, -h / 2 + tip), new THREE.Vector2(r, h / 2 - tip), new THREE.Vector2(0, h / 2)]
    : [new THREE.Vector2(0, 0), new THREE.Vector2(r, 0), new THREE.Vector2(r * 0.92, h - tip), new THREE.Vector2(0, h)];
  const g = new THREE.LatheGeometry(pts, 6).toNonIndexed();
  g.computeVertexNormals();
  return g;
}
/** crystals glow from their edges and facets, not as flat colour */
function facetGlow(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vCu;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvCu = uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCu;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { float fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2);
        /* bright facet edges (lathe uv.x wraps the 6 faces) and faint inner fracture streaks */
        float fu = fract(vCu.x * 6.0), ed = pow(1.0 - smoothstep(0.0, 0.22, min(fu, 1.0 - fu)), 2.0);
        float st = sin(vCu.y * 17.0 + fu * 5.0 + sin(vCu.x * 31.0) * 1.5); st = smoothstep(0.8, 1.0, st) * (0.5 + 0.5 * sin(vCu.x * 6.2832 * 2.0 + 1.3));
        totalEmissiveRadiance *= 0.2 + 1.7 * fr + 0.75 * ed + 0.35 * st; }`);
  };
  mat.customProgramCacheKey = () => 'facetGlow';
  return mat;
}
let _haloTex = null;
function haloTexture() {
  if (_haloTex) return _haloTex;
  const c = canvas(128, 128), g = c.getContext('2d'), rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(0.2, 'rgba(255,255,255,0.45)'); rg.addColorStop(0.5, 'rgba(255,255,255,0.12)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  return (_haloTex = toTex(c, { repeat: false }));
}

export class GlowmoonWorld extends RoomWorld {
  haloMat(col) { return new THREE.SpriteMaterial({ map: haloTexture(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5, fog: false }); }

  setup() {
    this.audio = new Ambience({
      beds: [{ color: 'brown', freq: 180, gain: 0.25, lfo: 0.05 }],
      drones: [{ freq: 55, gain: 0.03, lfo: 0.07 }, { freq: 82.5, gain: 0.015, lfo: 0.11 }],
      events: [{ kind: 'chime', every: [3, 8], gain: 0.02, scale: [440, 554, 659, 831, 988] }],
    });
    this.spores = [];
    this.pulseMats = [];
    this.arcs = [];
  }

  build(W, H, group) {
    const D = this.D, f = (this.floorY = -H / 2 + 1.4);
    this.floorAt = () => f;
    const rnd = mulberry32(31);
    this.bounds.minY = f + 0.8; this.bounds.maxY = H / 2 - 1.2;
    this.bounds.minX = -W / 2 + 0.8; this.bounds.maxX = W / 2 - 0.8; this.bounds.minZ = -D + 1.2; this.bounds.maxZ = -1.2;
    this.restSpots = [];
    this.bulbPerchList = [];

    this.pool = { x: 0.04 * W, z: -3.6, r: 1.6 };
    this._inPool = (x, z, pad = 0.15) => Math.hypot(x - this.pool.x, (z - this.pool.z) * 1.15) < this.pool.r + pad;
    this._buildShell(W, H, D, group, f);
    this._buildPool(group, f, rnd);
    this._buildCrab(group, f);
    this._buildLeaper(group, f);
    // faint moonbeams slanting down from the big moon through the cave mouth
    this.moonShafts = buildShafts(3, { from: new THREE.Vector3(0.12 * W, H * 0.3, -D + 1.0), spread: new THREE.Vector3(1.4, 0, 0.4), length: 14, width: 1.3, color: '#b8c8ff', seed: 21 });
    this.moonShafts.children.forEach((m, i) => { m.rotation.set(-0.75, 0.15 * (i - 1), 0.32 + (i - 1) * 0.06, 'YXZ'); m.renderOrder = 6; });
    group.add(this.moonShafts);
    this._buildIslands(group, W, H, D, f, rnd);
    this._buildPlants(group, W, H, D, f, rnd);
    this._buildCrystal(group, W, D, f);

    this.sun.position.set(W * 0.3, H / 2 + 10, -D - 4);
    this.sun.target.position.set(0, f, -5);

    if (this.motes) this.scene.remove(this.motes.points);
    this.motes = new Motes(this.engine.quality.detail >= 1 ? 180 : 100, new THREE.Box3(new THREE.Vector3(-W / 2, f, -D), new THREE.Vector3(W / 2, H / 2, -0.8)), { color: '#b8a8ff', size: 0.06, speed: 0.1, rise: 0.08, blink: 0.6, opacity: 0.8, glow: 2 });
    this.scene.add(this.motes.points);
    // glowing moon-moths that settle on the lantern bulbs
    const bulbPerches = (this.bulbPerchList || []).slice(0, 5);
    this.glowMoths = new Flutterers(this.engine.quality.detail >= 1 ? 4 : 2, new THREE.Box3(new THREE.Vector3(-W / 2 + 0.8, f + 1.2, -D + 2), new THREE.Vector3(W / 2 - 0.8, f + 8, -2)), { kind: 'glow', size: 0.24, speed: 0.7, glow: true, perches: bulbPerches, seed: 11 });
    group.add(this.glowMoths.group);
  }

  relayout() { for (const c of this.creatures) { if (c.spot) c.spot.taken = null; c.spot = null; c.start('wander'); } }

  _buildShell(W, H, D, group, f) {
    // floor: dark violet soil threaded with glowing veins
    const n = 512;
    const field = fbmField(n, { octaves: 5, base: 4, seed: 17 });
    const field2 = fbmField(n, { octaves: 3, base: 6, seed: 23 });
    const veinC = canvas(n, n), soilC = canvas(n, n);
    {
      const g = soilC.getContext('2d'), img = g.createImageData(n, n);
      const gv = veinC.getContext('2d'), iv = gv.createImageData(n, n);
      for (let i = 0; i < n * n; i++) {
        const v = field[i];
        // a soft-edged core plus a faint halo, brightness breaking up along its length so veins read as living light, not drawn lines
        const dv = v - 0.5, along = 0.55 + 0.45 * field2[i];
        const vein = (Math.exp(-(dv * 30) * (dv * 30)) + 0.22 * Math.exp(-(dv * 9) * (dv * 9))) * along;
        img.data[i * 4] = 30 + v * 40; img.data[i * 4 + 1] = 22 + v * 30; img.data[i * 4 + 2] = 52 + v * 60; img.data[i * 4 + 3] = 255;
        iv.data[i * 4] = Math.min(255, vein * 80); iv.data[i * 4 + 1] = Math.min(255, vein * 240); iv.data[i * 4 + 2] = Math.min(255, vein * 255); iv.data[i * 4 + 3] = 255;
      }
      g.putImageData(img, 0, 0); gv.putImageData(iv, 0, 0);
    }
    const soilMap = toTex(soilC), veinMap = toTex(veinC);
    this.veinMap = veinMap.clone(); this.veinMap.needsUpdate = true; this.veinMap.repeat.set(1, 1);
    soilMap.repeat.set(W / 6, D / 6); veinMap.repeat.set(W / 6, D / 6);
    this.veinMat = new THREE.MeshStandardMaterial({ map: soilMap, emissiveMap: veinMap, emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.85 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), this.veinMat);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, f, -D / 2);
    group.add(floor);
    // the cut edge at the glass: violet strata threaded with glowing root-threads and little crystal geodes
    const sec = soilSectionCanvas({
      pal: [[0, '#140e2a'], [0.3, '#22183e'], [0.6, '#2a1e4a'], [0.85, '#1e1638'], [1, '#100a20']], worm: false,
      rootCol: '110,230,255', lipCol: ['#1a4a5a', 40, 170, 200],
      extra: (g, EW, EH) => {
        for (let i = 0; i < 9; i++) {
          const cx = 60 + Math.random() * (EW - 120), cy = 110 + Math.random() * 120, r = 10 + Math.random() * 14;
          const hue = ['#b08aff', '#7ae0ff', '#ff8ad8'][i % 3];
          g.fillStyle = '#0a0614'; g.beginPath(); g.ellipse(cx, cy, r * 1.2, r, 0, 0, 7); g.fill();
          for (let k = 0; k < 7; k++) { const a = (k / 7) * 6.28 + Math.random() * 0.4, l = r * (0.6 + Math.random() * 0.5);
            g.fillStyle = hue; g.globalAlpha = 0.6 + Math.random() * 0.4; g.beginPath(); g.moveTo(cx + Math.cos(a + 0.25) * r * 1.05, cy + Math.sin(a + 0.25) * r * 0.9); g.lineTo(cx + Math.cos(a) * (r - l), cy + Math.sin(a) * (r - l) * 0.85); g.lineTo(cx + Math.cos(a - 0.25) * r * 1.05, cy + Math.sin(a - 0.25) * r * 0.9); g.fill(); }
          g.globalAlpha = 1;
        }
      },
    });
    const secMap = toTex(sec, { repeat: false });
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(W, f + H / 2), new THREE.MeshStandardMaterial({ map: secMap, emissiveMap: secMap, emissive: '#c8b8ff', emissiveIntensity: 0.55, roughness: 1 }));
    slab.position.set(0, (f - H / 2) / 2, -0.15);
    group.add(slab);
    // painted alien sky with two moons on the back and sides
    this.skyMat = new THREE.MeshBasicMaterial({ map: skyTexture(), fog: false });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), this.skyMat);
    back.position.set(0, 0, -D); group.add(back);
    { // now and then a shooting star streaks across the painted sky
      const sc = canvas(256, 16), sg = sc.getContext('2d'), gr = sg.createLinearGradient(0, 0, 256, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.85, 'rgba(200,220,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
      sg.fillStyle = gr; sg.beginPath(); sg.moveTo(0, 8); sg.lineTo(250, 4); sg.arc(250, 8, 4, -1.57, 1.57); sg.lineTo(0, 8); sg.fill();
      this.meteorMat = new THREE.MeshBasicMaterial({ map: toTex(sc, { repeat: false }), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 });
      this.meteor = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.15), this.meteorMat);
      this.meteor.position.set(0, 0, -D + 0.05); this.meteor.userData.noShadow = true; group.add(this.meteor);
      this.meteorS = { next: 8 + Math.random() * 15, t0: -1, from: new THREE.Vector2(), dir: new THREE.Vector2(), W, H };
    }
    { // a great sky-whale drifts across the painted sky every few minutes, spots glowing, tail slowly beating
      const c = canvas(512, 220), g = c.getContext('2d');
      const shape = () => { g.beginPath(); g.moveTo(500, 118); g.bezierCurveTo(490, 60, 380, 48, 270, 62); g.bezierCurveTo(190, 72, 120, 96, 70, 108);
        g.bezierCurveTo(48, 92, 26, 70, 8, 66); g.bezierCurveTo(24, 96, 30, 112, 40, 122); g.bezierCurveTo(26, 136, 18, 160, 10, 178); g.bezierCurveTo(36, 166, 58, 146, 74, 134);
        g.bezierCurveTo(150, 150, 260, 168, 360, 160); g.bezierCurveTo(440, 154, 504, 150, 500, 118); g.closePath(); };
      g.shadowColor = 'rgba(150,140,255,0.9)'; g.shadowBlur = 14; g.fillStyle = 'rgba(26,18,66,0.92)'; shape(); g.fill(); g.shadowBlur = 0;
      const belly = g.createLinearGradient(0, 100, 0, 165); belly.addColorStop(0, 'rgba(60,50,130,0)'); belly.addColorStop(1, 'rgba(90,80,170,0.6)');
      g.save(); shape(); g.clip(); g.fillStyle = belly; g.fillRect(0, 0, 512, 220);
      for (let i = 0; i < 9; i++) { g.strokeStyle = 'rgba(120,110,210,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(470 - i * 22, 140); g.lineTo(380 - i * 20, 163); g.stroke(); } // throat grooves
      g.restore();
      g.fillStyle = 'rgba(40,30,90,0.95)'; g.beginPath(); g.moveTo(330, 140); g.bezierCurveTo(300, 175, 270, 200, 238, 212); g.bezierCurveTo(268, 186, 290, 160, 300, 138); g.fill(); // pectoral fin
      for (let i = 0; i < 14; i++) { const x = 120 + i * 25 + Math.sin(i * 2.1) * 6, y = 74 + Math.pow((x - 300) / 200, 2) * 18 + Math.sin(i) * 3; const r = 2.5 + (i % 3);
        const rg = g.createRadialGradient(x, y, 0, x, y, r * 3); rg.addColorStop(0, 'rgba(160,255,240,1)'); rg.addColorStop(1, 'rgba(160,255,240,0)'); g.fillStyle = rg; g.fillRect(x - r * 3, y - r * 3, r * 6, r * 6); }
      g.fillStyle = 'rgba(200,255,250,1)'; g.beginPath(); g.arc(450, 112, 3.5, 0, 7); g.fill();
      this.whaleU = { map: { value: toTex(c, { repeat: false }) }, uTime: { value: 0 }, uA: { value: 0 } };
      const wm = new THREE.ShaderMaterial({ uniforms: this.whaleU, transparent: true, depthWrite: false, fog: false,
        vertexShader: `uniform float uTime; varying vec2 vUv; void main(){ vUv = uv; vec3 p = position; float k = pow(1.0 - uv.x, 2.2); p.y += sin(uTime * 0.9) * k * 0.35; p.y += sin(uTime * 0.9 + uv.x * 3.0) * 0.04; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: `uniform sampler2D map; uniform float uA, uTime; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); c.rgb *= 1.0 + 0.4 * sin(uTime * 1.3 + vUv.x * 9.0) * step(0.6, c.g); gl_FragColor = vec4(c.rgb, c.a * uA); }`,
      });
      this.whale = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.8, 16, 1), wm);
      this.whale.position.set(0, 0, -D + 0.08); this.whale.userData.noShadow = true; this.whale.visible = false; group.add(this.whale);
      this.whaleS = { next: 25 + Math.random() * 40, x: 0, dir: 1, y: 0, W, H };
    }
    { // every so often a soft aurora unrolls across the painted sky, ripples for a minute, then fades
      this.auroraU = { uTime: { value: 0 }, uA: { value: 0 } };
      const am = new THREE.ShaderMaterial({ uniforms: this.auroraU, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float uTime, uA; varying vec2 vUv;
          float h(float x){ return fract(sin(x * 127.1) * 43758.5453); }
          float n(float x){ float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h(i), h(i + 1.), f); }
          void main(){
            if (uA < 0.005) discard;
            float x = vUv.x, t = uTime;
            float band = 0.35 + 0.12 * sin(x * 4.0 + t * 0.12) + 0.06 * sin(x * 9.0 - t * 0.2);
            float d = vUv.y - band;
            float curtain = smoothstep(-0.06, 0.0, d) * exp(-max(d, 0.0) * 4.5); // sharp lower hem, long soft rise
            float rays = 0.45 + 0.55 * n(x * 38.0 + t * 0.35) * n(x * 13.0 - t * 0.2 + 5.0);
            vec3 col = mix(vec3(0.25, 1.0, 0.6), vec3(0.6, 0.35, 1.0), smoothstep(0.0, 0.35, d));
            float edges = smoothstep(0.0, 0.18, x) * smoothstep(1.0, 0.82, x);
            gl_FragColor = vec4(col * curtain * rays * edges * uA * 0.8, 1.0);
          }` });
      this.aurora = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.1, H * 0.42), am);
      this.aurora.position.set(0, H * 0.31, -D + 0.06); this.aurora.userData.noShadow = true; this.aurora.renderOrder = -1; this.aurora.visible = false; group.add(this.aurora);
      this.auroraS = { next: 60 + Math.random() * 90, until: 0 };
    }
    // dark rock walls with crystal seams
    const rock = stoneTextures({ key: 'moonRock', lo: '#2e2648', hi: '#7a6aa8' });
    // walls glow faintly with reflected garden light (rock at low strength) plus bright veins on top
    const wc = canvas(512, 512), wg = wc.getContext('2d');
    wg.globalAlpha = 0.35; wg.drawImage(rock.map.image, 0, 0, 512, 512);
    wg.globalAlpha = 1; wg.globalCompositeOperation = 'lighter'; wg.drawImage(veinC, 0, 0, 512, 512);
    const wallGlow = toTex(wc);
    this.wallT = { value: 0 };
    for (const s of [-1, 1]) {
      const g = new THREE.PlaneGeometry(D, H, 64, 84);
      const p = g.attributes.position;
      // big slow folds, then craggy ridges and small knobbly detail so it reads as rock, not silk
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i);
        const ridge = 1 - Math.abs(Math.sin(x * 1.9 + y * 0.7 + Math.sin(y * 0.9) * 1.3));
        p.setZ(i, 0.35 * Math.sin(x * 0.9 + y * 0.5) + 0.2 * Math.sin(y * 1.7 - x * 1.2) + ridge * ridge * 0.28 + 0.07 * Math.sin(x * 6.3 - y * 4.7) * Math.sin(y * 5.1 + x * 2.2) + 0.035 * Math.sin(x * 13.0 + y * 11.0)); }
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: rock.map, normalMap: rock.normal, roughness: 0.7, color: new THREE.Color('#c8c0ff').multiplyScalar(1.6), emissiveMap: wallGlow, emissive: '#9a7aff', emissiveIntensity: 0.8 }));
      m.rotation.y = -s * Math.PI / 2; m.position.set(s * W / 2, 0, -D / 2); m.userData.noShadow = true;
      m.material.side = THREE.DoubleSide;
      // light slowly travels along the veins in soft waves, like sap through the rock
      m.material.onBeforeCompile = (sh) => {
        sh.uniforms.uWallT = this.wallT;
        sh.fragmentShader = 'uniform float uWallT;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          { vec2 q = vEmissiveMapUv; float w = sin(uWallT * 0.7 - q.y * 9.0 + q.x * 4.0 + sin(q.x * 13.0) * 0.8);
            totalEmissiveRadiance *= 0.65 + 0.7 * smoothstep(-0.2, 1.0, w); }`);
      };
      group.add(m);
    }
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ color: '#08061a' }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H / 2, -D / 2); group.add(ceil);
  }

  _buildIslands(group, W, H, D, f, rnd) {
    const rock = stoneTextures({ key: 'moonIsle', lo: '#3a3058', hi: '#9a8ac0', moss: '#3aa8a0' });
    // lit from below by the glowing garden: rock map doubles as a faint violet bounce, veins glow cyan
    const mat = new THREE.MeshStandardMaterial({ map: rock.map, normalMap: rock.normal, roughness: 0.8, color: '#c8c0e0', emissiveMap: this.veinMap, emissive: '#5ad8ff', emissiveIntensity: 0.9 });
    mat.userData.detailOpts = { emissive: false, strength: 0.5 }; this.detailMats = [mat];
    // the hanging undersides: layered strata (bands of lighter and darker rock, a few glinting seams)
    const sc = canvas(256, 512), sg = sc.getContext('2d');
    { let y = 0; while (y < 512) { const h = 6 + rnd() * 34, l = 70 + rnd() * 90; sg.fillStyle = `rgb(${l * 0.74 | 0},${l * 0.68 | 0},${l * 0.92 | 0})`; sg.fillRect(0, y, 256, h); y += h; }
      for (let i = 0; i < 2600; i++) { const v = rnd(); sg.fillStyle = v < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.12)'; sg.fillRect(rnd() * 256, rnd() * 512, 1 + rnd() * 3, 1); }
      for (let i = 0; i < 9; i++) { const y0 = rnd() * 512; sg.strokeStyle = 'rgba(160,240,255,0.55)'; sg.lineWidth = 1.2; sg.beginPath(); for (let x = 0; x <= 256; x += 8) sg.lineTo(x, y0 + Math.sin(x * 0.05 + i) * 4); sg.stroke(); }
      // cracks running down
      sg.strokeStyle = 'rgba(10,6,24,0.55)'; for (let i = 0; i < 14; i++) { let x = rnd() * 256, y = rnd() * 300; sg.lineWidth = 1 + rnd() * 1.5; sg.beginPath(); sg.moveTo(x, y); for (let k = 0; k < 8; k++) { x += (rnd() - 0.5) * 14; y += 10 + rnd() * 18; sg.lineTo(x, y); } sg.stroke(); } }
    const strata = toTex(sc); strata.repeat.set(1, 1);
    const under = new THREE.MeshStandardMaterial({ map: strata, bumpMap: strata, bumpScale: 1.5, roughness: 0.75, color: '#b8b0d8', emissiveMap: strata, emissive: '#8a6af0', emissiveIntensity: 0.6 });
    this.detailMats.push(under);
    this.isleMats = [mat, under];
    const rootMat = new THREE.MeshStandardMaterial({ color: '#4a3a8a', emissive: '#7a5aff', emissiveIntensity: 0.6, roughness: 0.6 });
    const pearlMat = (this.pearlMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#9af0ff').multiplyScalar(2.2), toneMapped: false }));
    this.islands = [];
    const defs = [[-0.22, f + 7.2, -8.5, 1.5, 1], [0.24, f + 4.4, -6.0, 1.15, 2], [0.05, f + 10.3, -10.5, 1.3, 3]];
    for (const [fx, y, z, s, seed] of defs) {
      const g = new THREE.Group();
      const geo = rockGeometry(seed + 40, { detail: 3, lumpy: 0.25, flat: 0.15 });
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let yy = p.getY(i), k = 1;
        if (yy > 0.15) yy = 0.15 + (yy - 0.15) * 0.15;
        else {
          // the underside hangs like an uprooted cone of rock, narrowing to a craggy point
          const d = Math.max(0, 0.15 - yy);
          yy = 0.15 - d * 2.3 - d * d * 0.8;
          k = Math.max(0.08, 1 - d * 1.05 - d * d * 0.35);
          yy += Math.sin(p.getX(i) * 9 + p.getZ(i) * 7) * 0.06 * d;
          // craggy, uneven sides: the radius wobbles around the island and juts out in a few buttresses
          const ang = Math.atan2(p.getZ(i), p.getX(i));
          k *= 1 + (0.13 * Math.sin(ang * 5 + seed * 1.7) + 0.07 * Math.sin(ang * 11 + seed) + 0.05 * Math.sin(ang * 23 + d * 6)) * Math.min(1, d * 3);
        }
        p.setXYZ(i, p.getX(i) * k, yy, p.getZ(i) * k);
      }
      geo.computeVertexNormals();
      // wrap the underside's texture around it (strata run horizontally), keep the top's own uvs
      { const uv = geo.attributes.uv, pp = geo.attributes.position;
        for (let i = 0; i < pp.count; i++) { const y = pp.getY(i); const an = Math.atan2(pp.getZ(i), pp.getX(i)); uv.setXY(i, (an / (Math.PI * 2) + 0.5) * 3, Math.min(y, 0.16) * 1.4 + Math.sin(an * 7 + y * 4) * 0.07 + Math.sin(an * 17) * 0.025 + seed * 0.37 + Math.max(0, y - 0.16) * 3); } uv.needsUpdate = true; }
      const m = new THREE.Mesh(geo, [mat, under]); m.scale.set(s, s * 0.8, s * 0.85); m.castShadow = true; m.receiveShadow = true;
      // two material groups: the top half gets veins, the underside gets the soft violet bounce
      { const idx = geo.index, pp = geo.attributes.position; geo.clearGroups();
        const tri = idx ? idx.count / 3 : pp.count / 3, top = [], bot = [];
        for (let t = 0; t < tri; t++) { const a = idx ? idx.getX(t * 3) : t * 3; (Math.min(pp.getY(a), pp.getY(idx ? idx.getX(t * 3 + 1) : t * 3 + 1), pp.getY(idx ? idx.getX(t * 3 + 2) : t * 3 + 2)) > 0.148 ? top : bot).push(t); }
        if (idx) { const arr = []; for (const t of top) arr.push(idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)); for (const t of bot) arr.push(idx.getX(t * 3), idx.getX(t * 3 + 1), idx.getX(t * 3 + 2)); geo.setIndex(arr); geo.addGroup(0, top.length * 3, 0); geo.addGroup(top.length * 3, bot.length * 3, 1); }
        else { geo.addGroup(0, pp.count, 1); } }
      g.add(m);
      // glowing moss cap
      const cap = new THREE.Mesh(new THREE.CircleGeometry(s * 0.85, 24), new THREE.MeshStandardMaterial({ color: '#2a6a6a', emissive: '#2affd8', emissiveIntensity: 0.25, roughness: 0.9 }));
      cap.rotation.x = -Math.PI / 2; cap.position.y = 0.13 * s + 0.01; g.add(cap);
      // hanging root tendrils under the island
      for (let k = 0; k < 7; k++) {
        const a = rnd() * 6.3, r = rnd() * s * 0.55;
        const len = 0.6 + rnd() * 2.0, curl = (rnd() - 0.5) * 0.8;
        const pts = [];
        for (let q = 0; q <= 6; q++) { const u = q / 6; pts.push(new THREE.Vector3(Math.cos(a) * r * (1 + u * 0.3) + Math.sin(u * 4 + k) * curl * u, -s * 0.75 - u * len, Math.sin(a) * r * (1 + u * 0.3) + Math.cos(u * 3 + k) * curl * u * 0.6)); }
        const { geo: vg } = vineGeometry(pts, 0.03 * (0.7 + rnd() * 0.6), { segments: 14 });
        g.add(new THREE.Mesh(vg, rootMat));
        const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.045 + rnd() * 0.03, 8, 6), pearlMat);
        pearl.position.copy(pts[6]); g.add(pearl);
      }
      // glowing crystal shards breaking out of the hanging underside, pointing down and out
      if (!this._shardMat) this._shardMat = facetGlow(new THREE.MeshStandardMaterial({ color: '#3a5ab0', emissive: '#5ad8ff', emissiveIntensity: 1.3, roughness: 0.15, metalness: 0.1 }));
      { m.updateMatrixWorld(true); const rc = new THREE.Raycaster(), o = new THREE.Vector3(), dir = new THREE.Vector3();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + rnd() * 0.7, dn = 0.2 + rnd() * 0.5;
          dir.set(Math.cos(a), -0.25, Math.sin(a)).normalize(); o.set(0, -dn * s * 0.8, 0).addScaledVector(dir, 6); rc.set(o, dir.clone().negate()); /* from outside in: the rock is single-sided */
          const hit = rc.intersectObject(m, false)[0]; if (!hit) continue;
          const sh = new THREE.Mesh(crystalGeometry(0.05 + rnd() * 0.05, 0.3 + rnd() * 0.35), this._shardMat);
          sh.position.copy(hit.point).addScaledVector(dir, -0.06); /* root buried just under the rock surface */
          const out = new THREE.Vector3(Math.cos(a), -0.9 - rnd() * 0.6, Math.sin(a)).normalize();
          sh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out); g.add(sh);
        } }
      // moss fringe spilling over the rim, so the top reads as overgrown rather than a cut edge
      if (!this._fringeMat) this._fringeMat = new THREE.MeshStandardMaterial({ color: '#1a4a4a', emissive: '#3affd0', emissiveIntensity: 0.22, roughness: 0.9 });
      for (let k = 0; k < 44; k++) {
        const a = (k / 44) * Math.PI * 2 + rnd() * 0.25, rx = Math.cos(a) * s * 0.9, rz = Math.sin(a) * s * 0.85 * 0.9;
        const len = 0.06 + rnd() * rnd() * 0.75, out = 0.08 + rnd() * 0.06;
        const pts = [new THREE.Vector3(rx * 0.92, 0.125 * s, rz * 0.92), new THREE.Vector3(rx * (1 + out * 0.6), 0.1 * s, rz * (1 + out * 0.6)), new THREE.Vector3(rx * (1 + out), 0.1 * s - len * 0.5, rz * (1 + out)), new THREE.Vector3(rx * (1 + out * 0.8), 0.1 * s - len, rz * (1 + out * 0.8))];
        const { geo: fg } = vineGeometry(pts, 0.009 + rnd() * 0.012, { segments: 6 });
        g.add(new THREE.Mesh(fg, this._fringeMat));
      }
      // a few glowing toadstools on the cap
      if (!this._toadMats) this._toadMats = [new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff8ad8').multiplyScalar(1.6), toneMapped: false }), new THREE.MeshStandardMaterial({ color: '#d8d0f0', emissive: '#5a4a8a', roughness: 0.7 })];
      for (let k = 0; k < 4; k++) {
        const a = rnd() * 6.3, d = (0.35 + rnd() * 0.3) * s, x = Math.cos(a) * d, zz = Math.sin(a) * d * 0.8;
        if (Math.hypot(x - 0.3, zz) < 0.5) continue;
        const hgt = 0.08 + rnd() * 0.1;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, hgt, 5), this._toadMats[1]); stem.position.set(x, 0.12 * s + hgt / 2, zz); g.add(stem);
        const capG = new THREE.SphereGeometry(0.045 + rnd() * 0.03, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); capG.scale(1, 0.6, 1);
        const capM = new THREE.Mesh(capG, this._toadMats[0]); capM.position.set(x, 0.12 * s + hgt, zz); g.add(capM);
      }
      // a tuft-garden of glowing grass on top, leaving the drifters' landing spot clear
      grassField(g, this.sway, {
        count: 46, seed: seed + 60, size: [0.24, 0.48], root: '#0a0620', tip: seed % 2 ? '#7affd8' : '#c08aff', unlit: true,
        place: (r) => { const a = r() * 6.3, d = Math.sqrt(r()) * s * 0.72; const x = Math.cos(a) * d, zz = Math.sin(a) * d * 0.8; if (Math.hypot(x - 0.3, zz) < 0.45) return null; return { x, y: 0.12 * s, z: zz }; },
      });
      bakeGroup(g); // roots and pearls: 14 draws down to 2 per island (the island moves as one piece)
      if (seed === 1) { // a thin trickle of glowing water spills off the rim and frays into sparkles as it falls
        this.trickleU ??= { uTime: { value: 0 }, uGlow: { value: 1 } };
        const tm = new THREE.ShaderMaterial({ uniforms: this.trickleU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
          vertexShader: 'varying vec2 vUv; uniform float uTime; void main(){ vUv = uv; vec3 p = position; p.x += sin(uv.y * 6.0 - uTime * 1.3) * 0.04 * (1.0 - uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
          fragmentShader: `uniform float uTime, uGlow; varying vec2 vUv;
            float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
            void main(){
              float d = 1.0 - vUv.y; // 0 at the rim, 1 at the bottom
              float w = 0.5 - abs(vUv.x - 0.5);
              float core = smoothstep(0.0, 0.32 - d * 0.22, w);
              vec2 g = vec2(vUv.x * 6.0, vUv.y * 40.0 + uTime * 5.0); float n = h(floor(g));
              float drops = step(0.55, n) * smoothstep(0.5, 0.0, abs(fract(g.y) - 0.5));
              float body = mix(core * (0.7 + 0.3 * sin(vUv.y * 60.0 + uTime * 9.0)), drops * smoothstep(0.1, 0.45, w), smoothstep(0.15, 0.6, d));
              float a = body * (1.0 - smoothstep(0.55, 1.0, d)) * uGlow;
              gl_FragColor = vec4(vec3(0.25, 0.95, 0.85) * a * 0.9, 1.0);
            }` });
        const L = 5.5, strip = new THREE.Mesh(new THREE.PlaneGeometry(0.16, L, 1, 24), tm);
        strip.position.set(s * 0.78, 0.05 - L / 2, s * 0.25); strip.userData.noShadow = true; strip.renderOrder = 3; g.add(strip);
        this.trickleTop = { g, local: new THREE.Vector3(s * 0.78, 0.05, s * 0.25) };
      }
      g.position.set(fx * W, y, z);
      group.add(g);
      const isl = { group: g, base: y, ph: rnd() * 6, top: 0.15 * s, r: s };
      this.islands.push(isl);
      this.restSpots.push({ pos: new THREE.Vector3(fx * W + 0.3, y + isl.top, z), island: isl });
    }
  }

  /** a small still moon-pool: dark water that mirrors the moon, rings from drips, a rim of glowing pebbles */
  _buildPool(group, f, rnd) {
    const P = this.pool;
    this.poolU = { uTime: { value: 0 }, uGlow: { value: 1 }, uDrip: { value: new THREE.Vector3(0, 0, -10) }, uRefl: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uReflC: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()] } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.poolU, transparent: true, depthWrite: false,
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float uTime, uGlow; uniform vec3 uDrip; uniform vec4 uRefl[4]; uniform vec3 uReflC[4]; varying vec2 vUv; varying vec3 vW;
        float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        void main(){
          vec2 p = vUv * 2. - 1.; float r = length(p);
          if (r > 1.) discard;
          // gentle surface wobble + rings spreading from the last drip
          float wob = sin(p.x * 9. + uTime * 0.9) * sin(p.y * 7. - uTime * 0.7) * 0.02;
          float dr = length(p - uDrip.xy), age = uTime - uDrip.z;
          float ring = age > 0. && age < 4. ? sin((dr - age * 0.45) * 40.) * smoothstep(0.12, 0., abs(dr - age * 0.45)) * (1. - age / 4.) : 0.;
          vec2 q = p + vec2(wob + ring * 0.05);
          // dark violet depth, lighter toward the far edge where it reflects the sky
          vec3 col = mix(vec3(0.02, 0.01, 0.07), vec3(0.16, 0.10, 0.38), smoothstep(-0.3, 1., q.y));
          // the moon, smeared into a soft vertical streak
          float moon = exp(-pow((q.x - 0.15) * 5., 2.) - pow((q.y - 0.4) * 2.2, 2.));
          col += vec3(0.75, 0.8, 1.0) * moon * 0.9 * (0.4 + 0.6 * uGlow);
          // drifters overhead mirrored in the water: soft rippling smears of their colour
          for (int i = 0; i < 4; i++) { vec4 R = uRefl[i]; if (R.w <= 0.) continue; vec2 d = (q - R.xy) / vec2(R.z, R.z * 2.2); d.x += sin(q.y * 30. + uTime * 2.) * 0.12; col += uReflC[i] * exp(-dot(d, d)) * R.w; }
          // cyan glints that come and go
          vec2 g = floor(q * 22.); float tw = h(g); tw = smoothstep(0.985, 1., tw) * (0.5 + 0.5 * sin(uTime * 3. + tw * 50.));
          col += vec3(0.4, 0.9, 1.) * tw * 1.4;
          col += vec3(0.5, 0.8, 1.) * abs(ring) * 0.5;
          // shoreline glow
          col += vec3(0.25, 0.55, 1.) * smoothstep(0.8, 1., r) * 0.6 * uGlow;
          gl_FragColor = vec4(col, smoothstep(1., 0.94, r) * 0.96);
        }`,
    });
    const water = new THREE.Mesh(new THREE.CircleGeometry(1, 48), mat);
    water.rotation.x = -Math.PI / 2; water.scale.set(P.r, P.r / 1.15, 1); water.position.set(P.x, f + 0.03, P.z);
    water.renderOrder = 1; water.userData.noShadow = true;
    group.add(water);
    // a few floating moon-lily pads with glowing buds, drifting and bobbing on the pool
    { const pc = canvas(128, 128), px = pc.getContext('2d');
      const pg = px.createRadialGradient(64, 64, 4, 64, 64, 64); pg.addColorStop(0, '#2a6a6a'); pg.addColorStop(0.85, '#1a4a5a'); pg.addColorStop(1, '#5af0e0');
      px.fillStyle = pg; px.beginPath(); px.moveTo(64, 64); px.arc(64, 64, 62, 0.25, Math.PI * 2 - 0.25); px.closePath(); px.fill();
      px.strokeStyle = 'rgba(140,255,240,0.35)'; px.lineWidth = 1.5; for (let i = 0; i < 12; i++) { const a = 0.4 + (i / 12) * (Math.PI * 2 - 0.8); px.beginPath(); px.moveTo(64, 64); px.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); px.stroke(); }
      const padTex = toTex(pc, { repeat: false });
      const padMat = new THREE.MeshStandardMaterial({ map: padTex, alphaTest: 0.5, transparent: false, roughness: 0.4, emissiveMap: padTex, emissive: '#3adcd0', emissiveIntensity: 0.7, side: THREE.DoubleSide });
      const budMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb0f0').multiplyScalar(1.8), toneMapped: false });
      const petalMat = new THREE.MeshStandardMaterial({ color: '#f0d8ff', emissive: '#c07aff', emissiveIntensity: 0.6, roughness: 0.5, side: THREE.DoubleSide });
      this.lilies = [];
      for (let i = 0; i < 3; i++) {
        const lg = new THREE.Group();
        const s = 0.22 + rnd() * 0.12;
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(s * 2, s * 2), padMat); pad.rotation.x = -Math.PI / 2; pad.rotation.z = rnd() * 6; lg.add(pad);
        if (i !== 1) {
          for (let k = 0; k < 6; k++) { const pt = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 4, 0, Math.PI), petalMat); pt.scale.set(0.6, 1.6, 0.4); pt.position.set(Math.cos(k * 1.05) * 0.04, 0.05, Math.sin(k * 1.05) * 0.04); pt.rotation.set(0, -k * 1.05, 0.5); lg.add(pt); }
          const bud = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), budMat); bud.position.y = 0.06; lg.add(bud);
        }
        const a = rnd() * 6.3, rr = (0.3 + rnd() * 0.45) * P.r;
        lg.position.set(P.x + Math.cos(a) * rr, f + 0.045, P.z + Math.sin(a) * rr / 1.15);
        group.add(lg); bakeGroup(lg); // petals merge into one draw per lily
        this.lilies.push({ g: lg, a, rr, ph: rnd() * 6, base: lg.position.clone() });
      }
    }
    // pebbles around the rim: dark stones, with every third one glowing (unlit, so it reads as light)
    const n = 44, geo = new THREE.SphereGeometry(1, 10, 6);
    const dull = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: '#3a2e5a', roughness: 0.35 }), n);
    const glow = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color();
    let nd = 0, ng = 0;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.15, rr = P.r + 0.02 + rnd() * 0.1, s = 0.045 + rnd() * 0.06;
      v.set(P.x + Math.cos(a) * rr, f + s * 0.25, P.z + Math.sin(a) * rr / 1.15);
      q.setFromEuler(new THREE.Euler(0, rnd() * 6, 0)); sc.set(s * 1.3, s * 0.45, s);
      m.compose(v, q, sc);
      if (rnd() < 0.33) { glow.setMatrixAt(ng, m); glow.setColorAt(ng, c.set(['#5ad8ff', '#a07aff', '#ff7ad8'][ng % 3]).multiplyScalar(1.4)); ng++; }
      else dull.setMatrixAt(nd++, m);
    }
    dull.count = nd; glow.count = ng;
    group.add(dull, glow);
    this._nextDrip = 2;
  }

  _buildPlants(group, W, H, D, f, rnd) {
    const statics = new THREE.Group(); // fiddleheads and crystal clusters, merged into a few draws at the end
    // lantern stalks: tall curved stems with a pulsing glowing bulb
    const stemMat = swayMaterial(new THREE.MeshStandardMaterial({ color: '#3a2a6a', roughness: 0.6, emissive: '#2a1a6a', emissiveIntensity: 0.5 }), this.sway, { amount: 0.8, freq: 0.6, useAttr: true });
    const bulbCols = ['#4af0ff', '#ff6ad8', '#a8ff5a', '#ffd84a'];
    this.bulbs = [];
    const stems = new THREE.Group(); /* the nine stems never move as objects (the sway is in the shader): one draw for all */
    const spots = [[-0.4, -12], [-0.33, -11], [0.38, -12.5], [0.42, -9], [-0.42, -5], [0.12, -12.8], [-0.1, -11.8], [0.3, -3.2], [-0.25, -2.6]];
    spots.forEach(([fx, z], i) => {
      const x = fx * W, h = 2 + rnd() * 4.5 + (z < -9 ? 2 : 0);
      const pts = [new THREE.Vector3(x, f, z), new THREE.Vector3(x + (rnd() - 0.5) * 0.6, f + h * 0.5, z + (rnd() - 0.5) * 0.4), new THREE.Vector3(x + (rnd() - 0.5) * 1.0, f + h, z + (rnd() - 0.5) * 0.5)];
      const { geo, curve } = vineGeometry(pts, 0.05 + rnd() * 0.03, { segments: 16 });
      stems.add(new THREE.Mesh(geo, stemMat));
      const col = new THREE.Color(bulbCols[i % bulbCols.length]);
      const bm = new THREE.MeshPhysicalMaterial({ color: col.clone().multiplyScalar(0.4), emissive: col, emissiveIntensity: 0.6, roughness: 0.15, clearcoat: 1, transparent: true, opacity: 0.55, depthWrite: false });
      const br = 0.22 + rnd() * 0.12;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(br, 20, 14), bm);
      const top = curve.getPoint(1);
      // the bulb, its heart, halo and cap ride together on the swaying stem tip (moved in tick with the stem's own wind formula)
      const head = new THREE.Group(); head.position.copy(top); group.add(head);
      const top0 = top.clone(); top.set(0, 0, 0);
      bulb.position.copy(top); bulb.scale.y = 1.3; bulb.renderOrder = 3;
      head.add(bulb);
      // the glowing heart inside the bulb, and a soft halo around it
      const core = new THREE.Mesh(new THREE.SphereGeometry(br * 0.42, 12, 8), new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color('#ffffff'), 0.5).multiplyScalar(2.5), toneMapped: false }));
      core.position.copy(top); core.position.y -= br * 0.15; head.add(core);
      const halo = new THREE.Sprite(this.haloMat(col)); halo.scale.setScalar(br * 7); halo.position.copy(top); halo.renderOrder = 4; head.add(halo);
      // a curled cap leaf over the bulb
      const capL = new THREE.Mesh(new THREE.SphereGeometry(br * 1.15, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.32), stemMat);
      capL.position.copy(top); capL.position.y += br * 0.55; head.add(capL);
      top.copy(top0);
      (this.bulbPerchList || (this.bulbPerchList = [])).push(top.clone().add(new THREE.Vector3(0, br * 1.25, 0)));
      this.bulbs.push({ mat: bm, halo: halo.material, core: core.material, col, ph: rnd() * 6, base: 1.6 + rnd(), head, top: top0 });
      if (h > 4.5) this.restSpots.push({ pos: top.clone().add(new THREE.Vector3(0, 0.25, 0)) });
    });
    group.add(bakeGroup(stems));
    // glowing fiddleheads: tapered stems that rise and curl into a tight spiral, in little clumps
    const coilMat = new THREE.MeshStandardMaterial({ color: '#1a6a5a', emissive: '#2affc8', emissiveIntensity: 0.55, roughness: 0.5 });
    this.pulseMats.push(coilMat);
    for (let i = 0; i < 6; i++) {
      const cx = (rnd() - 0.5) * W * 0.85, cz = -1.8 - rnd() * (D - 3);
      if (Math.abs(cx) < 1.0 && cz < -7 && cz > -10) continue;
      if (this._inPool(cx, cz, 0.6)) continue;
      const n = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const x = cx + (rnd() - 0.5) * 0.5, z = cz + (rnd() - 0.5) * 0.5;
        const hgt = 0.6 + rnd() * 1.1, yaw = rnd() * 6.3, lean = 0.15 + rnd() * 0.25, R = 0.12 + rnd() * 0.08;
        const dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
        const pts = [];
        for (let q = 0; q <= 8; q++) { const u = q / 8; pts.push(new THREE.Vector3(x, f + u * hgt, z).addScaledVector(dir, lean * u * u)); }
        // the crozier: a shrinking spiral curling forward and down from the top
        const top = pts[8].clone();
        for (let q = 1; q <= 14; q++) {
          const a = q * 0.42, r = R * Math.exp(-q * 0.09);
          pts.push(top.clone().addScaledVector(dir, Math.sin(a) * r).add(new THREE.Vector3(0, (Math.cos(a) - 1) * r + r * 0.0, 0)));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const g = new THREE.TubeGeometry(curve, 48, 1, 6, false);
        const P = g.attributes.position, N = g.attributes.normal;
        // taper: thick at the base, fine at the curl's centre
        for (let v = 0; v < P.count; v++) {
          const seg = Math.floor(v / 7), u = seg / 48;
          const c = curve.getPointAt(Math.min(1, u)), r = 0.035 * (1 - u * 0.8);
          P.setXYZ(v, c.x + N.getX(v) * r, c.y + N.getY(v) * r, c.z + N.getZ(v) * r);
        }
        g.computeVertexNormals();
        statics.add(new THREE.Mesh(g, coilMat));
        // tightly furled leaflets: little glowing beads in pairs up the stem, smaller toward the curl
        this._beadMat = this._beadMat || new THREE.MeshBasicMaterial({ color: new THREE.Color('#9affe0').multiplyScalar(1.3), toneMapped: false });
        for (let q = 0; q < 9; q++) {
          const u = 0.3 + q * 0.07, c = curve.getPointAt(u), tng = curve.getTangentAt(u), side = new THREE.Vector3().crossVectors(tng, new THREE.Vector3(0, 1, 0)).normalize();
          if (side.lengthSq() < 0.1) side.set(1, 0, 0);
          for (const sd of [-1, 1]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.022 * (1 - u * 0.6), 5, 4), this._beadMat); b.position.copy(c).addScaledVector(side, sd * 0.045 * (1 - u * 0.5)); statics.add(b); }
        }
      }
    }
    // bioluminescent grass: dark roots, glowing tips, in drifts of cyan and violet
    const detail = this.engine?.quality?.detail ?? 1;
    this.glowGrass = [['#0a0620', '#3ae8ff', 41], ['#0a0620', '#a07aff', 42]].map(([root, tip, seed]) => grassField(group, this.sway, {
      count: [90, 220, 340][detail], seed, size: [0.3, 0.62], root, tip, unlit: true, hueVar: 0.06, lightVar: 0.3,
      place: (r) => {
        const x = (r() - 0.5) * (W - 0.4), z = -0.5 - r() * (D - 1.0);
        const drift = Math.sin(x * 0.9 + z * 0.35 + seed) * Math.cos(z * 0.5 - x * 0.3);
        if ((seed === 41 ? drift : -drift) < -0.1 && r() < 0.85) return null;
        if (Math.hypot(x + 0.02 * W, z + 8.6) < 1.2) return null;
        if (this._inPool(x, z, 0.05)) return null;
        return { x, y: f, z };
      },
    }));
    // a ring of brighter glow can roll out through the grass from the crystal (when it hums, and now and then on its own)
    this.waveU = { uWave: { value: new THREE.Vector4(0, 0, 99, 0) } };
    for (const g of this.glowGrass) {
      const m = g.material, prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev(sh, r); sh.uniforms.uWave = this.waveU.uWave;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW;').replace('#include <project_vertex>', 'vGW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW; uniform vec4 uWave;')
          .replace('#include <opaque_fragment>', 'float wr = uWave.z * 3.2; float wv = smoothstep(0.9, 0.0, abs(length(vGW.xz - uWave.xy) - wr)) * uWave.w;\noutgoingLight *= 1.0 + wv * 2.2;\n#include <opaque_fragment>');
      };
      m.customProgramCacheKey = () => 'swayAwave';
    }
    const fo = new Foliage(this.sway, { seed: 51, emissive: '#7a6aff' });
    for (let i = 0; i < 80; i++) {
      const x = (rnd() - 0.5) * (W - 0.4), z = -0.6 - rnd() * (D - 1.2);
      if (this._inPool(x, z)) continue;
      fo.leaf('grass', new THREE.Vector3(x, f - 0.02, z), rnd() * 6.3, (rnd() - 0.5) * 0.3, 0.4 + rnd() * 0.5, new THREE.Color().setHSL(0.5 + rnd() * 0.25, 0.8, 0.55));
    }
    for (const [x, z, c] of [[-W / 2 + 0.6, -2.0, '#8a5aff'], [W / 2 - 0.5, -2.4, '#3ad8ff'], [-W / 2 + 0.8, -9, '#ff5ad8'], [W / 2 - 0.7, -7, '#8a5aff']]) {
      fo.clump('heart', new THREE.Vector3(x, f, z), { count: 6, size: [0.9, 1.5], tilt: [0.5, 1.1], color: c, colorVar: 0.15 });
    }
    const leaves = fo.build({ amount: 0.6, freq: 0.5 });
    leaves.children.forEach((m) => { m.material.emissiveIntensity = 0.55; m.castShadow = false; this.pulseMats.push(m.material); });
    group.add(leaves);
    // crystal clusters
    const crysCols = ['#7a5aff', '#3ad8ff', '#ff5ad8'];
    for (let i = 0; i < 6; i++) {
      const x = (rnd() - 0.5) * W * 0.85, z = -2 - rnd() * (D - 3);
      if (this._inPool(x, z, 0.5)) continue;
      const col = new THREE.Color(crysCols[i % 3]);
      const cm = facetGlow(new THREE.MeshPhysicalMaterial({ color: col.clone().multiplyScalar(0.5), emissive: col, emissiveIntensity: 1.1, roughness: 0.08, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.9 }));
      for (let k = 0; k < 5; k++) {
        const h = 0.3 + rnd() * 0.8, r = 0.06 + rnd() * 0.06;
        const c = new THREE.Mesh(crystalGeometry(r, h), cm);
        c.position.set(x + (rnd() - 0.5) * 0.4, f - 0.05, z + (rnd() - 0.5) * 0.4); c.rotation.set((rnd() - 0.5) * 0.9, rnd() * 3, (rnd() - 0.5) * 0.9);
        statics.add(c);
      }
      const halo = new THREE.Sprite(this.haloMat(col)); halo.material.opacity = 0.35; halo.scale.setScalar(1.6); halo.position.set(x, f + 0.35, z); group.add(halo);
    }
    group.add(bakeGroup(statics));
  }

  _buildCrystal(group, W, D, f) {
    const x = -0.02 * W, z = -8.6;
    const base = new THREE.Mesh(rockGeometry(77, { detail: 2, flat: 0.2 }), new THREE.MeshStandardMaterial({ color: '#3a2e58', roughness: 0.8 }));
    base.scale.set(1.0, 0.5, 0.9); base.position.set(x, f + 0.2, z); base.castShadow = true;
    group.add(base);
    this.crystalMat = facetGlow(new THREE.MeshPhysicalMaterial({ color: '#6a58b0', emissive: '#8a6aff', emissiveIntensity: 1.5, roughness: 0.05, metalness: 0.1, clearcoat: 1, transparent: true, opacity: 0.92 }));
    const cr = new THREE.Mesh(crystalGeometry(0.42, 2.6, true), this.crystalMat);
    cr.position.set(x, f + 2.2, z);
    // satellite shards around the base
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.4, h = 0.5 + (i % 3) * 0.3; const sh = new THREE.Mesh(crystalGeometry(0.1 + (i % 2) * 0.05, h), this.crystalMat); sh.position.set(x + Math.cos(a) * 0.7, f + 0.25, z + Math.sin(a) * 0.55); sh.rotation.set(Math.sin(a) * 0.5, a, -Math.cos(a) * 0.5); group.add(sh); }
    const ch = new THREE.Sprite(this.haloMat(new THREE.Color('#9a7aff'))); ch.scale.setScalar(4.5); ch.position.set(x, f + 2.2, z); ch.material.opacity = 0.5; group.add(ch); this.crystalHalo = ch;
    group.add(cr);
    this.crystal = cr;
    this.crystalTop = new THREE.Vector3(x, f + 3.4, z);
    { // stalactites hanging from the cave roof, each tipped with a small glowing crystal
      const H = this.H, g = new THREE.Group();
      const rockM = facetGlow(new THREE.MeshStandardMaterial({ color: '#2a2246', roughness: 0.85, emissive: '#3a2a7a', emissiveIntensity: 0.9 })); /* ridged edges catch a faint violet rim so they read against the dark roof */
      let rs = 91; const r = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
      this.stalactites = [];
      for (let i = 0; i < 14; i++) {
        const side = i % 2 ? 1 : -1, sx = side * (W / 2) * (0.45 + r() * 0.5), sz = -1.5 - r() * 11, len = 0.8 + r() * 1.8, rad = 0.12 + r() * 0.18;
        const st = new THREE.Mesh(new THREE.ConeGeometry(rad, len, 6), rockM); st.rotation.x = Math.PI; st.position.set(sx, H / 2 - len / 2 + 0.05, sz); g.add(st);
        const tip = new THREE.Mesh(crystalGeometry(rad * 0.45, len * 0.35, true), this.crystalMat); tip.position.set(sx, H / 2 - len - len * 0.1, sz); g.add(tip);
        this.stalactites.push({ x: sx, z: sz, bottom: H / 2 - len * 1.3, r: rad + 0.1 });
      }
      group.add(g); bakeGroup(g);
    }
    // orbiting rings
    this.rings = [];
    // rings of drifting light: bright motes trailing fading tails, like dust caught in orbit
    const dc = canvas(256, 4), dg = dc.getContext('2d');
    for (let k = 0; k < 7; k++) {
      const x0 = k / 7 * 256 + Math.random() * 12, len = 18 + Math.random() * 30;
      const gr = dg.createLinearGradient(x0, 0, x0 + len, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.9, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
      dg.fillStyle = gr; dg.fillRect(x0, 0, len, 4);
    }
    dg.fillStyle = 'rgba(255,255,255,0.12)'; dg.fillRect(0, 0, 256, 4);
    const dashTex = toTex(dc, { srgb: false }); dashTex.repeat.set(2, 1);
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#d8c8ff').multiplyScalar(1.6), alphaMap: dashTex, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    for (let i = 0; i < 2; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.9 + i * 0.35, 0.025, 5, 64), ringMat);
      r.position.set(x, f + 2.2 + i * 0.4, z);
      group.add(r); this.rings.push(r);
    }
    if (!this.crystalLight) { this.crystalLight = new THREE.PointLight('#8a6aff', 3, 9, 1.4); this.scene.add(this.crystalLight); }
    this.crystalLight.position.set(x, f + 2.4, z);
    this.crystalHum = 0;
  }

  spawn(saved) {
    const list = saved?.creatures?.length ? saved.creatures : this.config.roster.map((r, i) => ({ id: i + 1, name: r.name }));
    this.creatures = list.map((s, i) => {
      const d = new Drifter(this, s, this.config.roster[i % this.config.roster.length]);
      d.addTo(this.root);
      return d;
    });
  }
  resetExtra() { for (const c of this.creatures) c.dispose(); for (const s of this.spores) this.root.remove(s.mesh); this.spores = []; }

  _buildLeaper(group, f) {
    // a little glowing pool fish that now and then leaps out of the moon-pool in an arc and plops back in
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: '#8affe8', emissive: '#4affd8', emissiveIntensity: 2.2, roughness: 0.25 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), m); body.scale.set(0.55, 0.8, 1.9); g.add(body);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 4), m); tail.rotation.x = Math.PI / 2; tail.scale.set(0.25, 1, 1); tail.position.z = -0.24; g.add(tail);
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 3), m); fin.position.set(0, 0.08, -0.02); fin.rotation.x = -0.6; fin.scale.z = 0.3; g.add(fin);
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 5), new THREE.MeshBasicMaterial({ color: '#0a0a18' })); e.position.set(sx * 0.045, 0.02, 0.12); g.add(e); }
    g.scale.setScalar(1.5); g.visible = false; group.add(g);
    this.leaper = { g, tail, m, f, next: 20 + Math.random() * 20, t: -1, a: new THREE.Vector3(), b: new THREE.Vector3(), dur: 0.9, hgt: 1 };
  }

  _poolUV(x, z) { const P = this.pool; return [(x - P.x) / P.r, -(z - P.z) / (P.r / 1.15)]; }

  _updateLeaper(dt, t) {
    const L = this.leaper; if (!L) return; const P = this.pool;
    if (L.t < 0) {
      if (t < L.next) return;
      // pick a takeoff and landing inside the pool, roughly across it
      const a0 = Math.random() * Math.PI * 2, r0 = 0.25 + Math.random() * 0.35, a1 = a0 + Math.PI + (Math.random() - 0.5) * 1.2, r1 = 0.25 + Math.random() * 0.35;
      L.a.set(P.x + Math.cos(a0) * r0 * P.r, L.f + 0.03, P.z + Math.sin(a0) * r0 * P.r / 1.15);
      L.b.set(P.x + Math.cos(a1) * r1 * P.r, L.f + 0.03, P.z + Math.sin(a1) * r1 * P.r / 1.15);
      L.dur = 0.8 + Math.random() * 0.3; L.hgt = 0.7 + Math.random() * 0.5; L.t = 0; L.g.visible = true;
      for (const c of this.creatures || []) if (c.activity !== 'rest' && c.pos && c.pos.distanceTo(L.a) < 7) { c.lookAt = L.g.position; c.lookUntil = c.t + 1.8; }
      this._splash(L.a, 0.6);
    }
    L.t += dt / L.dur;
    if (L.t >= 1) { L.g.visible = false; L.t = -1; L.next = t + 30 + Math.random() * 40; this._splash(L.b, 1); return; }
    const u = L.t;
    L.g.position.lerpVectors(L.a, L.b, u); L.g.position.y += 4 * u * (1 - u) * L.hgt;
    // face along the arc: yaw toward the landing, pitch from the slope of the parabola
    const dx = L.b.x - L.a.x, dz = L.b.z - L.a.z, run = Math.hypot(dx, dz);
    const slope = 4 * (1 - 2 * u) * L.hgt / Math.max(run, 0.01);
    L.g.rotation.set(0, 0, 0); L.g.rotation.order = 'YXZ'; L.g.rotation.y = Math.atan2(dx, dz); L.g.rotation.x = -Math.atan(slope);
    L.tail.rotation.y = Math.sin(t * 30) * 0.5;
    L.m.emissiveIntensity = 1.6 + (this.lighting.glow ?? 1) * 1.2;
    if (Math.random() < dt * 25) this.sparks.spawn(L.g.position, _v.set((Math.random() - 0.5) * 0.2, -0.1, (Math.random() - 0.5) * 0.2), { life: 0.5, size: 0.05, color: '#8affe8', alpha: 0.8, drag: 1, gravity: 1 });
  }

  _splash(p, k) {
    if (this.crab && k >= 1 && p.distanceTo(this.crab.pos) < 3.5) this.crab.hide = 1; // the plop sends the crab into its shell
    const [u, v] = this._poolUV(p.x, p.z); this.poolU.uDrip.value.set(u, v, this.poolU.uTime.value);
    this._nextDrip = Math.max(this._nextDrip || 0, this.poolU.uTime.value + 3);
    for (let i = 0; i < 10 * k; i++) { const a = Math.random() * Math.PI * 2, s = 0.4 + Math.random() * 0.5; this.sparks.spawn(p, _v.set(Math.cos(a) * s * 0.5, 1 + Math.random() * 0.8, Math.sin(a) * s * 0.5), { life: 0.7, size: 0.06, color: '#aaf6ff', alpha: 0.9, drag: 0.5, gravity: 4 }); }
  }

  _buildCrab(group, f) {
    // a little hermit crab wearing a glowing crystal for a shell: sidles about beside the pool, ducks in when a drifter comes low
    const C = new THREE.Group(), body = new THREE.Group(); C.add(body);
    const shellM = facetGlow(new THREE.MeshStandardMaterial({ color: '#b89aff', emissive: '#b08aff', emissiveIntensity: 2.0, roughness: 0.2 }));
    const skin = new THREE.MeshStandardMaterial({ color: '#ff9a7a', emissive: '#ff6a4a', emissiveIntensity: 0.35, roughness: 0.45 });
    const shell = new THREE.Group(); shell.position.set(0, 0.16, -0.03);
    [[0, 0, 0, 0.11, 0.34], [0.07, -0.03, 0.03, 0.07, 0.22], [-0.07, -0.04, -0.02, 0.06, 0.18]].forEach(([x, y, z, r, h], i) => {
      const c = new THREE.Mesh(crystalGeometry(r * 0.75, h * 1.1), shellM); c.position.set(x, y - 0.05, z); /* a little cluster of real hexagonal crystals */ c.rotation.set((i - 1) * 0.25, i, (i - 1) * -0.35); shell.add(c);
    });
    bakeGroup(shell); C.add(shell);
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), skin); torso.scale.set(1.25, 0.6, 0.9); torso.position.y = 0.09; body.add(torso);
    const legs = [];
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
      const piv = new THREE.Group(); piv.position.set(sx * 0.1, 0.09, 0.05 - k * 0.06); piv.rotation.z = sx * 0.9;
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.008, 0.16, 5), skin); l.position.y = -0.08; piv.add(l);
      body.add(piv); legs.push({ piv, sx, k });
    }
    const claws = [];
    for (const sx of [-1, 1]) {
      const piv = new THREE.Group(); piv.position.set(sx * 0.07, 0.1, 0.09);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.08, 5), skin); arm.rotation.x = Math.PI / 2; arm.position.z = 0.04; piv.add(arm);
      const cl = new THREE.Mesh(new THREE.SphereGeometry(sx > 0 ? 0.042 : 0.03, 8, 6), skin); cl.scale.set(0.8, 0.7, 1.3); cl.position.z = 0.1; piv.add(cl);
      body.add(piv); claws.push(piv);
    }
    for (const sx of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.08, 4), skin); st.position.set(sx * 0.03, 0.15, 0.07); body.add(st);
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshBasicMaterial({ color: '#111' })); e.position.set(sx * 0.03, 0.195, 0.07); body.add(e);
    }
    C.scale.setScalar(1.7);
    group.add(C);
    const P = this.pool;
    this.crab = { C, body, legs, claws, shellM, a: new THREE.Vector3(P.x - 1.4, f, P.z - 2.1), b: new THREE.Vector3(P.x + 1.3, f, P.z - 2.4), u: 0.3, dir: 1, pause: 2, hide: 0, phase: 0 };
    this.crab.pos = new THREE.Vector3().lerpVectors(this.crab.a, this.crab.b, 0.3);
  }

  _updateCrab(dt, t) {
    const c = this.crab; if (!c) return;
    // ducks into its shell when a drifter floats down close
    const scare = this.creatures.some((d) => d.pos && Math.hypot(d.pos.x - c.pos.x, d.pos.z - c.pos.z) < 1.6 && d.pos.y - c.pos.y < 2.2);
    c.hide = THREE.MathUtils.clamp(c.hide + (scare ? dt * 4 : -dt * 0.5), 0, 1);
    const L = Math.hypot(c.b.x - c.a.x, c.b.z - c.a.z);
    let walk = 0;
    if (c.hide > 0.05) { /* tucked in */ }
    else if (c.pause > 0) c.pause -= dt;
    else {
      c.u += c.dir * dt * 0.22 / L; walk = 1;
      if (c.u > 1 || c.u < 0) { c.u = THREE.MathUtils.clamp(c.u, 0, 1); c.dir = -c.dir; c.pause = 3 + Math.random() * 5; }
      else if (Math.random() < dt * 0.15) c.pause = 1.5 + Math.random() * 3;
    }
    c.pos.lerpVectors(c.a, c.b, c.u);
    c.phase += dt * walk * 14;
    // sideways: its body faces across the path toward the viewer-ish, so it scuttles crab-wise
    const yaw = Math.atan2(c.b.x - c.a.x, c.b.z - c.a.z) + Math.PI / 2;
    c.C.position.set(c.pos.x, c.pos.y + Math.abs(Math.sin(c.phase)) * 0.012 * walk, c.pos.z);
    c.C.rotation.y = yaw + Math.sin(t * 0.7) * 0.15;
    const h = c.hide * c.hide * (3 - 2 * c.hide);
    c.body.position.y = -h * 0.09; c.body.scale.setScalar(1 - h * 0.45);
    for (const g of c.legs) g.piv.rotation.x = Math.sin(c.phase + g.k * 2.1 + (g.sx > 0 ? Math.PI : 0)) * 0.5 * walk;
    c.claws.forEach((cl, i) => { cl.rotation.x = walk ? 0.2 : Math.sin(t * (i ? 3.1 : 2.3)) * 0.35 - 0.1; cl.rotation.y = (i ? -1 : 1) * 0.3; });
    c.shellM.emissiveIntensity = (1.0 + this.lighting.glow * 1.2) * (1 - h * 0.5) * (0.85 + Math.sin(t * 1.3) * 0.15);
  }

  tick(dt, t) {
    this._updateCrab(dt, t);
    this._updateLeaper(dt, t);
    if (this.aurora) {
      const A = this.auroraS; this.auroraU.uTime.value = t;
      if (t > A.next && !this.aurora.visible) { A.until = t + 50 + Math.random() * 30; A.next = A.until + 150 + Math.random() * 150; this.aurora.visible = true; A.greet = t + 4; }
      if (A.greet && t > A.greet) { A.greet = 0; // the drifters notice it: all look up, the boldest one twirls for joy
        for (const c of this.creatures || []) { if (c.activity === 'rest' || c.activity === 'follow') continue; c.lookAt = this.aurora.position; c.lookUntil = c.t + 4; }
        const b = (this.creatures || []).filter((c) => c.activity === 'wander').sort((a, b) => b.traits.boldness - a.traits.boldness)[0]; b?.start('twirl'); }
      const want = t < A.until ? 1 : 0, u = this.auroraU.uA;
      u.value += (want - u.value) * Math.min(1, dt * 0.25);
      if (!want && u.value < 0.01) { u.value = 0; this.aurora.visible = false; }
      if (u.value > 0.5 && Math.random() < dt * 0.15) this.audio?.chime({ gain: 0.014, scale: [1047, 1175, 1319, 1568, 1760] }); // faint glassy shimmer
    }
    if (this.whale) {
      const S = this.whaleS; this.whaleU.uTime.value = t;
      if (!this.whale.visible && t > S.next) { S.dir = Math.random() < 0.5 ? 1 : -1; S.x = -S.dir * (S.W / 2 + 2.4); S.y = S.H * (0.29 + Math.random() * 0.07); this.whale.visible = true; this.whale.scale.x = S.dir; }
      if (this.whale.visible) {
        S.x += S.dir * dt * 0.32;
        const edge = S.W / 2 + 2.4 - Math.abs(S.x);
        this.whaleU.uA.value = Math.min(1, edge / 1.5) * (0.55 + (this.lighting?.stars ?? 1) * 0.45);
        this.whale.position.x = S.x; this.whale.position.y = S.y + Math.sin(t * 0.25) * 0.25; this.whale.rotation.z = Math.sin(t * 0.25 + 1) * 0.04 * S.dir;
        if (Math.random() < dt * 0.08 && Math.abs(S.x) < S.W / 2) this.audio?.song?.({ base: 110 + Math.random() * 60, dur: 2.6 + Math.random() * 1.5 });
        for (const c of this.creatures || []) if (c.activity !== 'rest' && Math.random() < dt * 0.15) { c.lookAt = this.whale.position; c.lookUntil = c.t + 2.5; }
        if (Math.abs(S.x) > S.W / 2 + 2.5) { this.whale.visible = false; S.next = t + 120 + Math.random() * 120; }
      }
    }
    if (this.meteor) {
      const M = this.meteorS;
      if (t > M.next && M.t0 < 0) { M.t0 = t; M.from.set((Math.random() - 0.2) * M.W * 0.6, M.H * (0.2 + Math.random() * 0.25)); const a = -0.35 - Math.random() * 0.4; M.dir.set(-Math.cos(a), Math.sin(a)); }
      if (M.t0 >= 0) {
        const k = (t - M.t0) / 0.9;
        if (k > 1) { M.t0 = -1; M.next = t + 12 + Math.random() * 30; this.meteorMat.opacity = 0; }
        else { this.meteor.position.x = M.from.x + M.dir.x * k * 6; this.meteor.position.y = M.from.y + M.dir.y * k * 6; this.meteor.rotation.z = Math.atan2(M.dir.y, M.dir.x); this.meteorMat.opacity = Math.sin(k * Math.PI) * (this.lighting?.stars ?? 1);
          // the drifters all turn to watch it go by, with a little glow of delight
          for (const c of this.creatures || []) { if (c.activity === 'rest' || c.activity === 'follow') continue; c.lookAt = this.meteor.position; c.lookUntil = c.t + 1.2; if (k < 0.05) c.flash = Math.max(c.flash || 0, 0.5); }
        }
      }
    }
    if (this.wallT) this.wallT.value = t;
    // each drifter throws a soft pool of its own colour on the garden floor, brighter the lower it floats
    if (!this._glowTex) {
      const c = canvas(64, 64), g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(0.4, 'rgba(255,255,255,0.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64); this._glowTex = toTex(c, { repeat: false });
    }
    for (const c of this.creatures || []) {
      if (!c.pos) continue;
      if (!c._pool) {
        c._pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this._glowTex, color: (c.color || new THREE.Color('#6af')).clone(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
        c._pool.rotation.x = -Math.PI / 2; c._pool.renderOrder = 1; c._pool.userData.noShadow = true; this.root.add(c._pool);
      }
      const up = Math.max(0, c.pos.y - this.floorY), k = Math.max(0, 1 - up / 9);
      c._pool.visible = k > 0.03;
      c._pool.position.set(c.pos.x, this.floorY + 0.04, c.pos.z);
      c._pool.scale.setScalar(1.6 + up * 0.35);
      c._pool.material.opacity = 0.5 * k * (this.lighting?.glow ?? 1);
    }
    const L = this.lighting;
    this.motes?.update(t);
    this.glowMoths?.update(dt, t);
    if (this.trickleU) { this.trickleU.uTime.value = t; this.trickleU.uGlow.value = 0.6 + L.glow * 0.4;
      if (Math.random() < dt * 2) { const T = this.trickleTop; T.g.localToWorld(_v.copy(T.local)); this.sparks.spawn(_v, _v2.set((Math.random() - 0.5) * 0.3, 0.2, 0.1), { life: 0.8, size: 0.06, color: '#9affea', alpha: 0.8, drag: 1, gravity: 1.5 }); } }
    for (const isl of this.islands || []) {
      isl.group.position.y = isl.base + Math.sin(t * 0.4 + isl.ph) * 0.18;
      isl.group.rotation.y = Math.sin(t * 0.1 + isl.ph) * 0.1;
    }
    for (const s of this.restSpots || []) if (s.island) s.pos.y = s.island.group.position.y + s.island.top;
    for (const b of this.bulbs || []) {
      b.boost = Math.max(0, (b.boost || 0) - dt * 0.25);
      const k = (b.base + Math.sin(t * 1.2 + b.ph) * 0.6 + b.boost * 2.2) * L.glow;
      b.mat.emissiveIntensity = k * 0.35;
      b.halo.opacity = Math.min(1, 0.18 + k * 0.22);
      b.core.color.copy(b.col).lerp(_white, 0.5).multiplyScalar(0.6 + k * 1.1);
      if (b.head) { // same displacement the stem's sway shader gives its tip (bend 1, amount 0.8, freq 0.6)
        const S = this.sway, ut = S.uTime.value, ph = b.top.x * 0.7 + b.top.z * 0.45;
        const sw = Math.sin(ut * 1.3 * 0.6 + ph) * 0.6 + Math.sin(ut * 2.7 * 0.6 + ph * 1.9) * 0.25;
        b.head.position.set(b.top.x + S.uWind.value.x * (sw + 0.4) * (1 + S.uGust.value) * 0.8, b.top.y, b.top.z + S.uWind.value.y * sw * 0.8);
      }
    }
    this.veinMat.emissiveIntensity = (0.6 + Math.sin(t * 0.6) * 0.25) * L.veins;
    if (this.poolU) {
      this.poolU.uTime.value = t; this.poolU.uGlow.value = L.glow ?? 1;
      { // where each drifter's mirror image meets the water, as seen from the camera
        const P = this.pool, f = this.floorY + 0.03, cam = this.engine.view.camera.position, R = this.poolU.uRefl.value, C = this.poolU.uReflC.value; let n = 0;
        for (const c of this.creatures || []) { if (n >= 4 || !c.pos) continue;
          const hgt = c.pos.y - f; if (hgt <= 0) continue;
          const k = (cam.y - f) / (cam.y - f + hgt); // camera -> mirror point (x, f - hgt, z) crosses the surface at this fraction
          const x = cam.x + (c.pos.x - cam.x) * k, z = cam.z + (c.pos.z - cam.z) * k;
          const [u, v] = this._poolUV(x, z); if (u * u + v * v > 1.3) continue;
          R[n].set(u, v, 0.16 + (c.size || 1) * 0.1, 1.6 / (1 + hgt * 0.2)); C[n].copy(c.color); n++; }
        for (; n < 4; n++) R[n].w = 0;
      }
      for (const l of this.lilies || []) { const aa = l.a + Math.sin(t * 0.05 + l.ph) * 0.25; l.g.position.set(this.pool.x + Math.cos(aa) * l.rr, l.base.y + Math.sin(t * 1.1 + l.ph) * 0.008, this.pool.z + Math.sin(aa) * l.rr / 1.15); l.g.rotation.y = Math.sin(t * 0.07 + l.ph) * 0.6; }
      if (t > this._nextDrip) { this.poolU.uDrip.value.set(Math.random() * 1.2 - 0.6, Math.random() * 1.2 - 0.6, t); this._nextDrip = t + 4 + Math.random() * 5; }
    }
    // crystal hums; rings orbit
    this.crystalHum = Math.max(0, this.crystalHum - dt * 0.8);
    if (this.moonShafts) { const U = this.moonShafts.userData.uniforms; U.uTime.value = t; U.uI.value = 0.12 + (this.lighting?.glow ?? 1) * 0.08; }
    if (this.waveU) { const W = this.waveU.uWave.value, age = t - (this._waveT0 ?? -99);
      W.z = age; W.w = age < 4 ? (1 - age / 4) * (0.5 + (this.lighting?.glow ?? 1) * 0.5) : 0;
      if (t > (this._waveNext ??= t + 40 + Math.random() * 40)) { this._waveNext = t + 50 + Math.random() * 60; this._wave(t); this.crystalHum = Math.max(this.crystalHum, 0.5); } }
    if (this.crystal) {
      this.crystal.rotation.y = t * 0.3;
      this.crystal.position.y = this.floorY + 2.2 + Math.sin(t * 0.8) * 0.08;
      this.crystalMat.emissiveIntensity = (1.2 + Math.sin(t * 1.5) * 0.3) * (0.6 + L.glow * 0.6) + this.crystalHum * 3;
      this.rings.forEach((r, i) => { r.rotation.x = Math.PI / 2 + Math.sin(t * 0.5 + i) * 0.5; r.rotation.y = t * (0.6 + i * 0.3); });
      this.crystalLight.intensity = (2 + this.crystalHum * 8) * (0.5 + L.glow * 0.5);
    }
    this._updateSpores(dt, t);
    this._updateArcs(dt);
  }

  applyLighting(L) {
    this.skyMat?.color.copy(L.skyTint);
    if (this.motes) this.motes.uniforms.uLight.value = 0.5 + L.glow * 0.6;
    this.pulseMats?.forEach((m) => (m.emissiveIntensity = 0.25 + L.glow * 0.5));
    this.glowGrass?.forEach((g) => g.material.color.setScalar(0.3 + L.glow * 0.5));
  }

  /* ------------------------------------------------------------ spores (food) */
  onFeed(x, z) {
    if (x === undefined) { x = (Math.random() - 0.5) * this.W * 0.6; z = -3 - Math.random() * 6; }
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe8a8').multiplyScalar(2.5) });
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat);
      const s = { mesh: m, pos: new THREE.Vector3(x + (Math.random() - 0.5) * 1.4, this.H / 2 - 0.8 - Math.random() * 0.8, z + (Math.random() - 0.5) * 1.4), ph: Math.random() * 6, eaten: false, age: 0 };
      m.position.copy(s.pos); this.root.add(m); this.spores.push(s);
    }
    this.audio?.chime({ gain: 0.04 });
    haptic(6);
  }
  _updateSpores(dt, t) {
    for (const s of this.spores) {
      s.age += dt;
      s.pos.y -= dt * 0.35;
      s.pos.x += Math.sin(t * 0.8 + s.ph) * dt * 0.25;
      s.pos.z += Math.cos(t * 0.6 + s.ph) * dt * 0.2;
      if (s.pos.y < this.floorY + 0.15) s.pos.y = this.floorY + 0.15;
      s.mesh.position.copy(s.pos);
      s.mesh.scale.setScalar(0.8 + Math.sin(t * 5 + s.ph) * 0.25);
      if (Math.random() < dt * 3) this.sparks.spawn(s.pos, _v.set(0, 0.1, 0), { life: 0.8, size: 0.08, color: '#ffe8a8', alpha: 0.6 });
      if (s.age > 60) s.eaten = true;
    }
    for (const s of this.spores.filter((x) => x.eaten)) { this.root.remove(s.mesh); s.mesh.geometry.dispose(); }
    this.spores = this.spores.filter((x) => !x.eaten);
  }
  eatSpore(s, who) {
    s.eaten = true;
    for (let i = 0; i < 10; i++) this.sparks.spawn(s.pos, _v.set((Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 1.5), { life: 0.6, size: 0.1, color: '#' + who.color.getHexString(), alpha: 1, drag: 2 });
    this.audio?.voice({ base: 1400, slide: 1.4, dur: 0.1, gain: 0.025, type: 'sine' });
  }

  _wave(t) { const c = this.crystal.position; this.waveU?.uWave.value.set(c.x, c.z, 0, 1); this._waveT0 = t; }

  /* ------------------------------------------------------------ crystal arcs */
  zap() {
    this.crystalHum = 1;
    this._wave(this.time);
    haptic(14);
    this.audio?.whoosh({ freq: 2400, dur: 0.4, gain: 0.08, type: 'highpass' });
    const from = this.crystal.position.clone().add(_v.set(0, 1.2, 0));
    const targets = this.creatures.filter((c) => c.pos.distanceTo(from) < 6);
    for (const c of targets) { this._arc(from, c.pos); c.energize(); c.lookAt = from; c.lookUntil = this.time + 2; }
    for (let i = targets.length; i < 3; i++) this._arc(from, from.clone().add(_v.set((Math.random() - 0.5) * 4, Math.random() * 2, (Math.random() - 0.5) * 4)));
  }
  _arc(a, b) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#d8c8ff', transparent: true, blending: THREE.AdditiveBlending }));
    line.frustumCulled = false;
    this.root.add(line);
    this.arcs.push({ line, a: a.clone(), b: b.clone(), life: 0.5 });
  }
  _updateArcs(dt) {
    for (const A of this.arcs) {
      A.life -= dt;
      const p = A.line.geometry.attributes.position;
      for (let i = 0; i < 14; i++) {
        const u = i / 13; _v.lerpVectors(A.a, A.b, u);
        const j = Math.sin(u * Math.PI) * 0.35;
        p.setXYZ(i, _v.x + (Math.random() - 0.5) * j, _v.y + (Math.random() - 0.5) * j, _v.z + (Math.random() - 0.5) * j);
      }
      p.needsUpdate = true;
      A.line.material.opacity = Math.max(0, A.life * 2);
    }
    for (const A of this.arcs.filter((x) => x.life <= 0)) { this.root.remove(A.line); A.line.geometry.dispose(); A.line.material.dispose(); }
    this.arcs = this.arcs.filter((x) => x.life > 0);
  }

  handleTap(info) {
    const ray = info.ray;
    const c = this.creatureAtRay(ray, 1.0);
    if (c) { c.onPoked(); haptic(10); return true; }
    if (this.crab && this.rayDist(ray, this.crab.C.position) < 0.55) { this.crab.hide = 1; this.crab.pause = 3; this.audio?.tap?.(900); haptic(5); return true; } // ducks into its crystal
    if (this.crystal && this.rayDist(ray, this.crystal.position) < 1.3) { this.zap(); return true; }
    if (info.ndc.y > 0.8) { const p = this.pointAtDepth(ray, -3 - Math.random() * 5); this.onFeed(THREE.MathUtils.clamp(p.x, -this.W / 2 + 1, this.W / 2 - 1), p.z); return true; }
    return false;
  }

  onShake() { for (const isl of this.islands) isl.ph += 0.5; }
}

let _sky = null;
function skyTexture() {
  if (_sky) return _sky;
  const w = 512, h = 1024, c = canvas(w, h), g = c.getContext('2d');
  const rnd = mulberry32(12);
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#0a0628'); grd.addColorStop(0.45, '#2a1a6a'); grd.addColorStop(0.75, '#6a3aa8'); grd.addColorStop(0.9, '#3ab8c8'); grd.addColorStop(1, '#1a3a5a');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  // nebula wisps
  for (let i = 0; i < 40; i++) {
    const x = rnd() * w, y = rnd() * h * 0.6, r = 40 + rnd() * 120;
    const ng = g.createRadialGradient(x, y, 0, x, y, r);
    const col = rnd() < 0.5 ? '255,90,216' : '74,240,255';
    ng.addColorStop(0, `rgba(${col},0.08)`); ng.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = ng; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // stars
  for (let i = 0; i < 500; i++) { const s = rnd(); g.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.7})`; g.fillRect(rnd() * w, rnd() * h * 0.75, s < 0.95 ? 1 : 2, s < 0.95 ? 1 : 2); }
  // big moon with craters + a small pink moon
  const moon = (x, y, r, c1, c2) => {
    const mg = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    mg.addColorStop(0, c1); mg.addColorStop(1, c2);
    g.fillStyle = mg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 14; i++) { const a = rnd() * 6.3, d = rnd() * r * 0.8; g.fillStyle = 'rgba(0,0,40,0.12)'; g.beginPath(); g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * (0.04 + rnd() * 0.12), 0, 7); g.fill(); }
    const halo = g.createRadialGradient(x, y, r, x, y, r * 1.8); halo.addColorStop(0, 'rgba(200,220,255,0.25)'); halo.addColorStop(1, 'rgba(200,220,255,0)');
    g.fillStyle = halo; g.beginPath(); g.arc(x, y, r * 1.8, 0, 7); g.fill();
  };
  // big moon: maria, rimmed craters, a soft terminator and limb darkening
  { const x = w * 0.68, y = h * 0.2, r = 95;
    const halo = g.createRadialGradient(x, y, r, x, y, r * 2.1); halo.addColorStop(0, 'rgba(200,220,255,0.28)'); halo.addColorStop(1, 'rgba(200,220,255,0)');
    g.fillStyle = halo; g.beginPath(); g.arc(x, y, r * 2.1, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
    const mg = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r); mg.addColorStop(0, '#f0f6ff'); mg.addColorStop(0.8, '#c0d0ec'); mg.addColorStop(1, '#8aa0cc');
    g.fillStyle = mg; g.fillRect(x - r, y - r, r * 2, r * 2);
    for (let i = 0; i < 7; i++) { const mx = x + (rnd() - 0.4) * r * 1.1, my = y + (rnd() - 0.5) * r * 1.1, mr = r * (0.18 + rnd() * 0.25); const m = g.createRadialGradient(mx, my, 0, mx, my, mr); m.addColorStop(0, 'rgba(70,80,130,0.4)'); m.addColorStop(0.7, 'rgba(70,80,130,0.24)'); m.addColorStop(1, 'rgba(70,80,130,0)'); g.fillStyle = m; g.fillRect(mx - mr, my - mr, mr * 2, mr * 2); }
    for (let i = 0; i < 26; i++) { const a = rnd() * 6.3, d = Math.sqrt(rnd()) * r * 0.9, cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d, cr = r * (0.025 + rnd() * rnd() * 0.12);
      g.fillStyle = 'rgba(40,40,90,0.11)'; g.beginPath(); g.arc(cx + cr * 0.15, cy + cr * 0.15, cr, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = Math.max(1, cr * 0.25); g.beginPath(); g.arc(cx, cy, cr, Math.PI * 0.9, Math.PI * 1.7); g.stroke(); }
    const term = g.createLinearGradient(x - r * 0.2, y - r * 0.6, x + r, y + r * 0.6); term.addColorStop(0, 'rgba(10,6,40,0)'); term.addColorStop(0.55, 'rgba(10,6,40,0)'); term.addColorStop(1, 'rgba(10,6,40,0.75)');
    g.fillStyle = term; g.fillRect(x - r, y - r, r * 2, r * 2);
    const limb = g.createRadialGradient(x, y, r * 0.75, x, y, r); limb.addColorStop(0, 'rgba(20,20,70,0)'); limb.addColorStop(1, 'rgba(20,20,70,0.3)');
    g.fillStyle = limb; g.fillRect(x - r, y - r, r * 2, r * 2);
    g.restore(); }
  // small ringed planet: soft cloud bands, a tilted ring passing behind then in front
  { const x = w * 0.22, y = h * 0.33, r = 32, tilt = -0.35;
    const ring = (front) => { g.save(); g.translate(x, y); g.rotate(tilt); g.beginPath(); g.rect(-r * 2.4, front ? 0 : -r * 2.4, r * 4.8, r * 2.4); g.clip();
      for (let k = 0; k < 3; k++) { g.strokeStyle = ['rgba(255,220,240,0.55)', 'rgba(200,170,230,0.35)', 'rgba(255,230,250,0.45)'][k]; g.lineWidth = [5, 3, 2][k]; g.beginPath(); g.ellipse(0, 0, r * (1.55 + k * 0.22), r * (0.32 + k * 0.05), 0, 0, 7); g.stroke(); }
      g.restore(); };
    ring(false);
    const halo = g.createRadialGradient(x, y, r, x, y, r * 1.7); halo.addColorStop(0, 'rgba(255,170,220,0.22)'); halo.addColorStop(1, 'rgba(255,170,220,0)'); g.fillStyle = halo; g.beginPath(); g.arc(x, y, r * 1.7, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip(); g.translate(x, y); g.rotate(tilt);
    const bands = ['#ffd8f0', '#e8a8d8', '#f8c8e8', '#c87ab8', '#f0b8e0', '#d890c8', '#ffe0f4', '#b86aa8'];
    let yy = -r; for (let i = 0; yy < r; i++) { const bh = 4 + rnd() * 9; g.fillStyle = bands[i % bands.length]; g.fillRect(-r, yy, r * 2, bh + 1); yy += bh; }
    g.fillStyle = 'rgba(255,255,255,0.18)'; for (let i = 0; i < 30; i++) { g.beginPath(); g.ellipse((rnd() - 0.5) * r * 2, (rnd() - 0.5) * r * 2, 3 + rnd() * 8, 1 + rnd() * 1.5, 0, 0, 7); g.fill(); }
    g.rotate(-tilt); g.translate(-x, -y);
    const sh = g.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.2, x, y, r * 1.05); sh.addColorStop(0, 'rgba(40,10,60,0)'); sh.addColorStop(0.6, 'rgba(40,10,60,0.1)'); sh.addColorStop(1, 'rgba(40,10,60,0.65)');
    g.fillStyle = sh; g.fillRect(x - r, y - r, r * 2, r * 2); g.restore();
    ring(true); }
  // distant mesas
  g.fillStyle = '#140a30';
  g.beginPath(); g.moveTo(0, h);
  let y = h * 0.82;
  for (let x = 0; x <= w; x += 16) { y += (rnd() - 0.5) * 30; y = Math.min(h * 0.9, Math.max(h * 0.74, y)); g.lineTo(x, y); }
  g.lineTo(w, h); g.fill();
  _sky = toTex(c, { repeat: false });
  return _sky;
}
