import * as THREE from 'three';
import { bumpBall } from '../common/Collide.js';
import { RoomWorld } from '../common/RoomWorld.js';
import { plankTextures, stoneTextures, ashlarTextures, barkTextures, canvas, toTex } from '../common/tex.js';
import { Motes, buildShafts } from '../common/Particles.js';
import { flameUniforms, flameMaterial, flameMesh, candle } from '../common/fire.js';
import { Ambience } from '../common/Ambience.js';
import { mulberry32 } from '../../core/textures.js';
import { haptic } from '../../core/haptics.js';
import { Dragon } from './Dragon.js';
import { eyeshine } from '../common/Rig.js';
import { bakeGroup } from '../common/bake.js';
import { TubeChain } from '../common/Chain.js';
import { Flutterers, headVisit, watchNearby } from '../common/Flutter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _c = new THREE.Color();

/** a little round-brilliant cut: flat table, faceted crown and a pointed pavilion (flat-shaded so each facet glints) */
const _gemGeos = new Map();
function gemGeometry(r) {
  const key = Math.round(r * 100);
  if (_gemGeos.has(key)) return _gemGeos.get(key);
  // culet, two pavilion steps, girdle band, bezel, star facets, table: reads as a real cut up close
  const pts = [new THREE.Vector2(0, -r * 0.95), new THREE.Vector2(r * 0.55, -r * 0.5), new THREE.Vector2(r, -r * 0.02), new THREE.Vector2(r, r * 0.06), new THREE.Vector2(r * 0.82, r * 0.24), new THREE.Vector2(r * 0.58, r * 0.4), new THREE.Vector2(r * 0.3, r * 0.44), new THREE.Vector2(0, r * 0.44)];
  const g = new THREE.LatheGeometry(pts, 10).toNonIndexed();
  g.computeVertexNormals();
  _gemGeos.set(key, g);
  return g;
}
export class DenWorld extends RoomWorld {
  setup() {
    this.audio = new Ambience({
      beds: [{ color: 'brown', freq: 260, gain: 0.35, lfo: 0.3 }, { color: 'white', type: 'bandpass', freq: 3000, q: 1, gain: 0.02 }],
      events: [{ kind: 'crackle', every: [0.3, 1.6], gain: 0.2, when: () => this.fire > 0.2 }, { kind: 'chime', every: [9, 18], gain: 0.012, scale: [392, 523, 587, 659] }],
    });
    this.flameU = flameUniforms();
    this.candleU = flameUniforms();
    this.fire = 1;          // fireplace intensity, slowly burns down
    this.items = [];        // shiny things & treats on the floor
    this.hoardCount = 0;
    this.yarn = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), r: 0.26, mesh: null };
    this.flash = new THREE.PointLight('#ff8a3a', 0, 6, 1.5);
    this.scene.add(this.flash);
  }

  build(W, H, group) {
    const D = this.D, f = (this.floorY = -H / 2 + 1.6);
    const rnd = mulberry32(5);
    this.floorAt = () => f;
    const P = (this.places = {
      hearth: new THREE.Vector3(-0.17 * W, f, -D + 0.3),
      fireW: Math.min(2.6, W * 0.36), fireH: 2.5,
      ledge: { y: f + 3.4, x0: 0.02 * W, z0: -D + 3.4 },
      hoard: new THREE.Vector3(0.27 * W, f + 3.4, -D + 1.7), hoardR: 1.35,
      cushion: new THREE.Vector3(-0.2 * W, f, -5.2),
      rug: new THREE.Vector3(0.02 * W, f, -6.4),
      beam: { y: f + 7.4, z: -7.6 },
      window: new THREE.Vector3(0.2 * W, f + 8.4, -D + 0.02),
    });

    this._buildShell(W, H, D, group, f);
    this._buildFireplace(group, P, f, D);
    this._buildHoard(group, P, f, rnd);
    this._buildGlints(group, P);
    this._buildMouse(group, P);
    this._buildFurniture(group, P, W, H, D, f, rnd);

    // window light from the right wall
    if (!this.winLight) { this.winLight = new THREE.DirectionalLight('#cfe6ff', 1); this.scene.add(this.winLight, this.winLight.target); }
    this.winLight.position.set(P.window.x, P.window.y + 6, -D - 10);
    this.winLight.target.position.set(0, f, -4);
    this.shafts = buildShafts(3, { from: new THREE.Vector3(P.window.x, P.window.y + 0.6, -D + 0.3), spread: new THREE.Vector3(1.0, 0, 0.1), length: 11, width: 1.0, color: '#e8f2ff', seed: 9 });
    this.shafts.children.forEach((m) => { m.rotation.set(-0.95, (Math.random() - 0.5) * 0.3, 0, 'YXZ'); });
    group.add(this.shafts);

    // the fire is the key light and casts the shadows
    this.sun.position.set(P.hearth.x, f + 2.6, P.hearth.z + 1.4);
    this.sun.target.position.set(P.hearth.x * 0.3, f, -1);
    if (!this.fireLight) { this.fireLight = new THREE.PointLight('#ff8a3a', 0, 14, 1.4); this.scene.add(this.fireLight); }
    this.fireLight.position.set(P.hearth.x, f + 1.0, P.hearth.z + 1.2);

    if (this.embers) this.scene.remove(this.embers.points, this.dust.points);
    this.embers = new Motes(50, new THREE.Box3(new THREE.Vector3(P.hearth.x - 1, f + 0.5, P.hearth.z), new THREE.Vector3(P.hearth.x + 1, f + 6, P.hearth.z + 2)), { color: '#ffa040', size: 0.05, speed: 0.4, rise: 1.0, opacity: 1, blink: 0.5, glow: 2 });
    this.dust = new Motes(120, new THREE.Box3(new THREE.Vector3(-W / 2, f, -D), new THREE.Vector3(W / 2, H / 2, -1)), { color: '#ffe8c8', size: 0.04, speed: 0.08, opacity: 0.4 });
    this.scene.add(this.embers.points, this.dust.points);

    this.nav = {
      f, W, D,
      bounds: { minX: -W / 2 + 0.8, maxX: W / 2 - 0.8, minZ: -D + 1.6, maxZ: -1.1 },
      obstacles: [
        { x: W / 4 + 0.2, z: -D + 1.7, r: 2.0 },
        { x: P.hearth.x, z: P.hearth.z + 0.4, r: 1.2 },
        { x: -W / 2 + 0.5, z: -9.5, r: 0.6 },
        { x: -W / 2 + 0.55, z: -D + 2.7, r: 0.9 },
      ],
      hearthFront: new THREE.Vector3(P.hearth.x + 0.2, f, P.hearth.z + 2.6),
      hoardTop: new THREE.Vector3(P.hoard.x - 0.1, P.hoard.y + 0.55, P.hoard.z + 0.3),
      hoardEdge: new THREE.Vector3(P.hoard.x - 0.4, f, -D + 3.4 + 1.3),
      cushion: P.cushion.clone().setY(f + 0.28),
      beam: [new THREE.Vector3(-0.15 * W, P.beam.y + 0.22, P.beam.z), new THREE.Vector3(0.2 * W, P.beam.y + 0.22, P.beam.z)],
    };
  }

  relayout() { this.dragon?.relayout(this.nav); }

  _buildShell(W, H, D, group, f) {
    const brick = ashlarTextures({ key: 'denWall', lo: '#6a5a4c', hi: '#b8a48c', mortar: '#2e241c', rows: [7, 9], cols: [2, 4], warm: 0.12, seed: 7 });
    const flag = ashlarTextures({ key: 'denFloor', lo: '#55493e', hi: '#9a8a76', mortar: '#1e1712', rows: [3, 4], cols: [2, 3], warm: 0.06, seed: 8 });
    this.wallMats = [];
    const wallMap = brick.map.clone(); wallMap.needsUpdate = true;
    const mk = (w, h, map, normal, rep) => {
      const m = map.clone(); m.needsUpdate = true; m.repeat.set(rep[0], rep[1]);
      const n = normal.clone(); n.needsUpdate = true; n.repeat.set(rep[0], rep[1]);
      const mat = new THREE.MeshStandardMaterial({ map: m, normalMap: n, roughness: 0.92, color: '#e8dcd0', emissiveMap: m, emissive: '#000000' });
      this.wallMats.push(mat);
      return mat;
    };
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mk(W, D, flag.map, flag.normal, [W / 5, D / 5]));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, f, -D / 2);
    group.add(floor);
    // floor slab cross-section at the glass
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(W, f + H / 2), mk(W, 1, brick.map, brick.normal, [W / 2.5, 0.5]));
    slab.position.set(0, (f - H / 2) / 2, -0.15);
    group.add(slab);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mk(W, H, brick.map, brick.normal, [W / 4.5, H / 4.5]));
    back.position.set(0, 0, -D);
    group.add(back);
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), mk(D, H, brick.map, brick.normal, [D / 4.5, H / 4.5]));
      wall.rotation.y = -s * Math.PI / 2; wall.position.set(s * W / 2, 0, -D / 2);
      group.add(wall);
    }
    // timber ceiling with beams
    const planks = plankTextures('#6a4a30');
    const ceilMap = planks.map.clone(); ceilMap.needsUpdate = true; ceilMap.repeat.set(W / 3, D / 3);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: ceilMap, roughness: 0.9, color: '#a08070', emissiveMap: ceilMap, emissive: '#000000' }));
    this.ceilMat = ceil.material; // lit from below by fire and candles: brighter bounce than the walls (see tick)
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H / 2, -D / 2);
    group.add(ceil);
    const beamMat = new THREE.MeshStandardMaterial({ map: planks.map, color: '#8a6040', roughness: 0.85, emissiveMap: planks.map, emissive: '#000000' });
    this.beamMat = beamMat;
    /* long beams: tile the grain along the length instead of stretching one plank texture across the whole room */
    const longBox = (w, h, d) => { const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) if (i >= 8) uv.setX(i, uv.getX(i) * w / 5); return g; }; /* faces 0-7 are the end caps (±x) */
    for (const z of [-3, -7.6, -11.5]) {
      const b = new THREE.Mesh(longBox(W, 0.55, 0.5), beamMat);
      b.position.set(0, H / 2 - 0.3, z); b.castShadow = true; group.add(b);
    }
    // the perch beam the dragon likes to sit on
    const perch = new THREE.Mesh(longBox(W + 0.2, 0.45, 0.55), beamMat);
    perch.position.set(0, this.places.beam.y, this.places.beam.z); perch.castShadow = true;
    group.add(perch);
    for (const s of [-1, 1]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 0.3), beamMat);
      brace.position.set(s * (W / 2 - 0.55), this.places.beam.y - 0.55, this.places.beam.z); brace.rotation.z = s * 0.7;
      group.add(brace);
    }
    // a tall arched window high on the back wall
    const P = this.places;
    this.windowMat = new THREE.MeshBasicMaterial({ map: windowSkyTexture(), color: '#cfe6ff', fog: false });
    const ww = 1.5, wh = 2.6;
    const shape = new THREE.Shape();
    shape.moveTo(-ww / 2, -wh / 2); shape.lineTo(ww / 2, -wh / 2); shape.lineTo(ww / 2, wh / 2 - ww / 2); shape.absarc(0, wh / 2 - ww / 2, ww / 2, 0, Math.PI, false); shape.lineTo(-ww / 2, -wh / 2);
    const wg = new THREE.ShapeGeometry(shape, 16);
    const uvs = wg.attributes.uv, wp = wg.attributes.position;
    for (let i = 0; i < uvs.count; i++) uvs.setXY(i, wp.getX(i) / ww + 0.5, wp.getY(i) / wh + 0.5);
    const win = new THREE.Mesh(wg, this.windowMat);
    win.position.copy(P.window); win.position.z += 0.03;
    { // a little owl sometimes lands on the outside sill at night: blinks, turns its head, flies off
      const c = canvas(384, 128), g = c.getContext('2d');
      for (let k = 0; k < 3; k++) {
        const ox = k * 128 + 64;
        g.fillStyle = '#4a4252'; g.beginPath(); g.ellipse(ox, 82, 30, 38, 0, 0, 7); g.fill(); // body
        g.beginPath(); g.ellipse(ox, 44, 26, 22, 0, 0, 7); g.fill(); // head
        g.beginPath(); g.moveTo(ox - 24, 34); g.lineTo(ox - 20, 14); g.lineTo(ox - 10, 28); g.fill(); g.beginPath(); g.moveTo(ox + 24, 34); g.lineTo(ox + 20, 14); g.lineTo(ox + 10, 28); g.fill(); // ear tufts
        g.strokeStyle = 'rgba(120,110,130,0.5)'; g.lineWidth = 2; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(ox, 74 + i * 9, 12, 0.5, 2.6); g.stroke(); } // breast barring
        const sh = k === 2 ? 9 : 0;
        if (k === 1) { g.strokeStyle = '#d8b040'; g.lineWidth = 3; for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(ox + sx * 11 - 6 + sh, 44); g.lineTo(ox + sx * 11 + 6 + sh, 44); g.stroke(); } }
        else for (const sx of [-1, 1]) { const rg = g.createRadialGradient(ox + sx * 11 + sh, 44, 0, ox + sx * 11 + sh, 44, 9); rg.addColorStop(0, '#fff6a0'); rg.addColorStop(0.5, '#f0c030'); rg.addColorStop(1, 'rgba(240,192,48,0)'); g.fillStyle = rg; g.beginPath(); g.arc(ox + sx * 11 + sh, 44, 9, 0, 7); g.fill(); g.fillStyle = '#000'; g.beginPath(); g.arc(ox + sx * 11 + sh, 44, 3, 0, 7); g.fill(); }
        g.fillStyle = '#c89a40'; g.beginPath(); g.moveTo(ox - 3 + sh, 50); g.lineTo(ox + 3 + sh, 50); g.lineTo(ox + sh, 57); g.fill(); // beak
      }
      const map = toTex(c, { repeat: false }); map.repeat.set(1 / 3, 1);
      this.owlMat = new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthWrite: false, fog: false });
      this.owl = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), this.owlMat);
      this.owl.position.set(P.window.x + 0.25, P.window.y - wh / 2 + 0.62, P.window.z + 0.035); this.owl.userData.noShadow = true; this.owl.visible = false;
      group.add(this.owl);
      this.owlS = { y0: this.owl.position.y, next: 40 + Math.random() * 60, on: 0, stay: 0, blink: 0, look: 0 };
    }
    // soft snow drifting past outside: three layers of flakes at different sizes and speeds, a gentle sideways wander
    // slow clouds drifting past the window (lit like the sky by day, dark shapes across the stars at night)
    this.cloudU = { uTime: { value: 0 }, uCol: { value: new THREE.Color('#ffffff') }, uA: { value: 0.7 } };
    const clouds = new THREE.Mesh(wg, new THREE.ShaderMaterial({
      uniforms: this.cloudU, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uA; uniform vec3 uCol; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p){ float v = 0., a = 0.5; for (int i = 0; i < 4; i++) { v += a * n(p); p *= 2.03; a *= 0.5; } return v; }
        void main(){
          vec2 p = vec2(vUv.x * 0.58, vUv.y) * 3.0 + vec2(uTime * 0.03, 0.);
          float c = fbm(p + fbm(p * 0.7 + uTime * 0.01));
          float a = smoothstep(0.5, 0.75, c) * smoothstep(0.1, 0.45, vUv.y);
          float shade = 0.5 + 0.5 * smoothstep(0.5, 0.9, fbm(p * 1.3 + vec2(0.0, 0.2)));
          gl_FragColor = vec4(uCol * shade, a * uA);
        }`,
    }));
    clouds.position.copy(P.window); clouds.position.z += 0.035; clouds.renderOrder = 1; clouds.userData.noShadow = true; group.add(clouds);
    this.snowU = { uTime: { value: 0 }, uI: { value: 1 }, uFog: { value: new THREE.Vector3(0.5, 0.3, 0) } };
    const snow = new THREE.Mesh(wg, new THREE.ShaderMaterial({
      uniforms: this.snowU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime, uI; uniform vec3 uFog; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float layer(vec2 uv, float sc, float sp, float sz){
          uv *= vec2(sc * 0.58, sc); uv.y += uTime * sp; uv.x += sin(uTime * 0.4 + uv.y * 0.6) * 0.35;
          vec2 id = floor(uv), f = fract(uv) - 0.5; float r = h(id);
          if (r > 0.55) return 0.0;
          vec2 o = vec2(h(id + 3.1), h(id + 7.7)) - 0.5; o *= 0.6;
          return smoothstep(sz, sz * 0.2, length(f - o)); }
        void main(){
          float a = layer(vUv, 9.0, 0.25, 0.09) * 0.55 + layer(vUv + 0.37, 6.0, 0.42, 0.11) * 0.8 + layer(vUv + 0.71, 3.5, 0.7, 0.12);
          // snow banked against the bottom of each pane, drifting up into the corners
          float bank = 0.06 + 0.025 * sin(vUv.x * 23.0) + 0.02 * sin(vUv.x * 61.0 + 1.3) + 0.1 * pow(abs(vUv.x - 0.5) * 2.0, 4.0);
          float s = smoothstep(bank + 0.01, bank - 0.01, vUv.y);
          vec2 fd = (vUv - uFog.xy) * vec2(0.58, 1.0); float fog = exp(-dot(fd, fd) * 90.0) * uFog.z; /* breath misting the glass */
          /* frost feathers creeping in from the frame: ragged reach, fine needle streaks */
          vec2 g = vUv * vec2(14.0, 24.0); vec2 gi = floor(g), gf = fract(g); gf = gf * gf * (3.0 - 2.0 * gf);
          float vn = mix(mix(h(gi), h(gi + vec2(1.0, 0.0)), gf.x), mix(h(gi + vec2(0.0, 1.0)), h(gi + vec2(1.0, 1.0)), gf.x), gf.y);
          float edge = min(min(vUv.x, 1.0 - vUv.x) * 1.7, vUv.y);
          float reach = 0.07 + 0.11 * vn;
          vec2 g2 = vUv * vec2(70.0, 120.0) + vn * 3.0; vec2 i2 = floor(g2), f2 = fract(g2) - 0.5; float hh = h(i2);
          float needles = 0.35 + 0.65 * smoothstep(0.12, 0.0, abs(f2.x * (hh > 0.5 ? 1.0 : -1.0) - f2.y * 0.9)) * step(0.35, hh);
          float frost = smoothstep(reach, reach * 0.3, edge) * needles * uI;
          gl_FragColor = vec4(vec3(0.9, 0.95, 1.0) * (a * 0.7 + s * 0.55) * uI + vec3(0.55, 0.6, 0.65) * fog + vec3(0.6, 0.7, 0.8) * frost * 0.32, 1.0);
        }`,
    }));
    snow.position.copy(P.window); snow.position.z += 0.04; snow.renderOrder = 1; group.add(snow);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#3a2618', roughness: 0.8 });
    const edge = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: false, curveSegments: 16 }), new THREE.MeshStandardMaterial({ color: '#6a5a4a', roughness: 0.95 }));
    edge.scale.set(1.18, 1.1, 1); edge.position.copy(P.window); edge.position.z -= 0.24; // front face just behind the glass, so it frames the sky instead of covering it
    // a dressed-stone surround: voussoirs round the arch and a keystone
    const vg = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI, r = ww / 2 + 0.12;
      const b = new THREE.BoxGeometry(i === 4 ? 0.3 : 0.25, 0.28, 0.12);
      b.rotateZ(a - Math.PI / 2); b.translate(Math.cos(a) * r, wh / 2 - ww / 2 + Math.sin(a) * r, 0.04); vg.push(b);
    }
    for (const sx of [-1, 1]) for (let j = 0; j < 3; j++) { const b = new THREE.BoxGeometry(j % 2 ? 0.2 : 0.28, 0.42, 0.11); b.translate(sx * (ww / 2 + 0.12 + (j % 2 ? 0 : 0.04)), -wh / 2 + 0.24 + j * 0.46, 0.035); vg.push(b); }
    const surround = new THREE.Mesh(mergeGeometries(vg), new THREE.MeshStandardMaterial({ color: '#9a8a76', roughness: 0.92, emissive: '#2a2018' }));
    surround.position.copy(P.window); surround.castShadow = true;
    this.detailMats = this.detailMats || []; this.detailMats.push(surround.material);
    group.add(surround);
    const bars = new THREE.Group();
    for (const x of [-0.25, 0.25]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, wh, 0.05), frameMat); b.position.set(x, 0, 0.06); bars.add(b); }
    for (const y of [-0.5, 0.3]) { const b = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.05, 0.05), frameMat); b.position.set(0, y, 0.06); bars.add(b); }
    bars.position.copy(P.window);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.5, 0.14, 0.5), new THREE.MeshStandardMaterial({ color: '#7a6a5a', roughness: 0.9 }));
    sill.position.set(P.window.x, P.window.y - wh / 2 - 0.07, -D + 0.25);
    group.add(edge, win, bars, sill);
    // a stitched banner with a little flame emblem
    const bc = canvas(256, 512), bgx = bc.getContext('2d');
    bgx.fillStyle = '#6a1e22'; bgx.fillRect(0, 0, 256, 512);
    bgx.strokeStyle = '#d8a84a'; bgx.lineWidth = 10; bgx.strokeRect(14, 14, 228, 484);
    bgx.fillStyle = '#e8b44a'; bgx.beginPath(); bgx.moveTo(128, 120); bgx.bezierCurveTo(200, 210, 190, 300, 128, 330); bgx.bezierCurveTo(66, 300, 56, 210, 128, 120); bgx.fill();
    bgx.fillStyle = '#ff7a2a'; bgx.beginPath(); bgx.moveTo(128, 190); bgx.bezierCurveTo(165, 240, 160, 290, 128, 305); bgx.bezierCurveTo(96, 290, 91, 240, 128, 190); bgx.fill();
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.2, 1, 8), new THREE.MeshStandardMaterial({ map: toTex(bc, { repeat: false }), roughness: 0.95, side: THREE.DoubleSide }));
    const bp = banner.geometry.attributes.position;
    for (let i = 0; i < bp.count; i++) bp.setZ(i, Math.sin(bp.getY(i) * 3) * 0.05);
    banner.geometry.computeVertexNormals();
    banner.position.set(this.places.hearth.x, f + 6.6, -D + 0.84);
    group.add(banner);
    // woven texture over the banner: fine warp/weft lines plus slub noise, so it reads as cloth up close
    { const wc = canvas(128, 128), wx = wc.getContext('2d');
      wx.fillStyle = '#808080'; wx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 128; i += 2) { wx.fillStyle = `rgba(255,255,255,${0.08 + Math.random() * 0.08})`; wx.fillRect(i, 0, 1, 128); wx.fillStyle = `rgba(0,0,0,${0.1 + Math.random() * 0.1})`; wx.fillRect(0, i, 128, 1); }
      const wt = toTex(wc); wt.repeat.set(6, 12);
      banner.material.bumpMap = wt; banner.material.bumpScale = 0.6; banner.material.sheen = 0; }
    // hanging rod with ball finials, cord, and tassels along the hem
    { const brass = new THREE.MeshStandardMaterial({ color: '#b08a4a', metalness: 0.8, roughness: 0.35 });
      const parts = [];
      const rod = new THREE.CylinderGeometry(0.03, 0.03, 1.4, 8); rod.rotateZ(Math.PI / 2); rod.translate(0, 1.13, 0); parts.push(rod);
      for (const sx of [-1, 1]) { const b = new THREE.SphereGeometry(0.06, 10, 8); b.translate(sx * 0.72, 1.13, 0); parts.push(b); }
      for (let i = 0; i < 7; i++) { const x = -0.48 + i * 0.16; const t = new THREE.ConeGeometry(0.03, 0.14, 6); t.rotateX(Math.PI); t.translate(x, -1.18, 0.02); parts.push(t); const k = new THREE.SphereGeometry(0.022, 6, 4); k.translate(x, -1.1, 0.02); parts.push(k); }
      const rm = new THREE.Mesh(mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g)), brass);
      rm.position.copy(banner.position); group.add(rm);
      const cord = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.66, 1.13, 0), new THREE.Vector3(0, 1.55, -0.02), new THREE.Vector3(0.66, 1.13, 0)]), 16, 0.012, 4), new THREE.MeshStandardMaterial({ color: '#8a2a20', roughness: 0.8 }));
      cord.position.copy(banner.position); group.add(cord); }
    // a woven star-chart roundel high on the back wall: a dragon traced in stars, rings and tick marks
    { const sc = canvas(512, 512), sx = sc.getContext('2d');
      const g = sx.createRadialGradient(256, 256, 30, 256, 256, 256); g.addColorStop(0, '#2a2a5a'); g.addColorStop(1, '#141432');
      sx.fillStyle = g; sx.fillRect(0, 0, 512, 512);
      sx.strokeStyle = '#d8b060'; sx.lineWidth = 10; sx.beginPath(); sx.arc(256, 256, 238, 0, 7); sx.stroke();
      sx.lineWidth = 3; sx.beginPath(); sx.arc(256, 256, 214, 0, 7); sx.stroke(); sx.beginPath(); sx.arc(256, 256, 120, 0, 7); sx.globalAlpha = 0.4; sx.stroke(); sx.globalAlpha = 1;
      for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2, r0 = i % 4 ? 218 : 200; sx.lineWidth = i % 4 ? 2 : 4; sx.beginPath(); sx.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0); sx.lineTo(256 + Math.cos(a) * 234, 256 + Math.sin(a) * 234); sx.stroke(); }
      const rr = mulberry32(21); sx.fillStyle = '#e8e0ff';
      for (let i = 0; i < 140; i++) { const a = rr() * 7, r = Math.sqrt(rr()) * 205; sx.globalAlpha = 0.3 + rr() * 0.6; sx.beginPath(); sx.arc(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, 0.8 + rr() * 1.6, 0, 7); sx.fill(); }
      sx.globalAlpha = 1;
      const drag = [[150, 330], [190, 300], [230, 310], [270, 280], [300, 230], [340, 210], [370, 170], [350, 150], [380, 140], [300, 230], [280, 190], [240, 170], [270, 280], [320, 320], [360, 350]];
      sx.strokeStyle = 'rgba(232,200,120,0.7)'; sx.lineWidth = 2.5; sx.beginPath(); drag.forEach(([x, y], i) => (i && !(i === 9 || i === 12) ? sx.lineTo(x, y) : sx.moveTo(x, y))); sx.stroke();
      sx.fillStyle = '#fff4d0'; for (const [x, y] of drag) { sx.beginPath(); sx.arc(x, y, 6, 0, 7); sx.fill(); }
      sx.fillStyle = '#e8c070'; sx.beginPath(); sx.arc(256, 256, 22, 0, 7); sx.fill();
      const st = toTex(sc, { repeat: false });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 48), new THREE.MeshStandardMaterial({ map: st, roughness: 0.9, emissiveMap: st, emissive: '#6a6080' }));
      disc.position.set(this.places.hearth.x, f + 9.6, -D + 0.86);
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.97, 0.04, 6, 48), new THREE.MeshStandardMaterial({ color: '#6a4a2a', roughness: 0.6, metalness: 0.2 }));
      hoop.position.copy(disc.position); hoop.position.z += 0.01;
      group.add(disc, hoop); }
    // hanging iron candle ring from the ceiling
    this.chandelier = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: '#2a2622', metalness: 0.6, roughness: 0.5 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.05, 8, 32), iron); ring.rotation.x = Math.PI / 2;
    this.chandelier.add(ring);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 3.2, 4), iron);
      ch.position.set(Math.cos(a) * 0.35, 1.6, Math.sin(a) * 0.35); ch.rotation.set(Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2);
      this.chandelier.add(ch);
    }
    this.chandelier.position.set(-0.05 * W, H / 2 - 3.4, -6.8);
    this.chandelierSpots = [];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; this.chandelierSpots.push(new THREE.Vector3(Math.cos(a) * 0.7, 0.04, Math.sin(a) * 0.7)); }
    group.add(this.chandelier);
  }

  _buildFireplace(group, P, f, D) {
    const stone = ashlarTextures({ key: 'denHearth', lo: '#5a5048', hi: '#aa9c8c', mortar: '#1e1814', rows: [5, 6], cols: [2, 3], seed: 9 });
    const sm = stone.map.clone(); sm.needsUpdate = true; sm.repeat.set(0.5, 0.5);
    const sn = stone.normal.clone(); sn.needsUpdate = true; sn.repeat.set(0.5, 0.5);
    const mat = new THREE.MeshStandardMaterial({ map: sm, normalMap: sn, roughness: 0.9, color: '#d8cfc4', emissiveMap: sm, emissive: '#000000' });
    this.wallMats.push(mat);
    const fw = P.fireW, fh = P.fireH, x = P.hearth.x, z = -D;
    const g = new THREE.Group();
    // surround: two pillars, a lintel, chimney breast
    const pillarW = 0.55, depth = 1.1;
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(pillarW, fh + 0.4, depth), mat);
      p.position.set(x + s * (fw / 2 + pillarW / 2), f + (fh + 0.4) / 2, z + depth / 2); g.add(p);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(fw + pillarW * 2 + 0.3, 0.5, depth + 0.15), mat);
    lintel.position.set(x, f + fh + 0.6, z + depth / 2 + 0.05); g.add(lintel);
    const mantel = new THREE.Mesh(new THREE.BoxGeometry(fw + pillarW * 2 + 0.6, 0.16, depth + 0.4), new THREE.MeshStandardMaterial({ color: '#5a3a24', roughness: 0.7 }));
    mantel.position.set(x, f + fh + 0.93, z + depth / 2 + 0.15); g.add(mantel);
    this.mantelY = f + fh + 1.01; this.mantelZ = z + depth / 2 + 0.25;
    const bm = stone.map.clone(); bm.needsUpdate = true; bm.repeat.set((fw + 0.6) / 4, 30 / 4);
    const bn = stone.normal.clone(); bn.needsUpdate = true; bn.repeat.set((fw + 0.6) / 4, 30 / 4);
    const breastMat = new THREE.MeshStandardMaterial({ map: bm, normalMap: bn, roughness: 0.9, color: '#c8bcb0', emissiveMap: bm, emissive: '#000000' });
    this.wallMats.push(breastMat);
    const breast = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.6, 30, 0.8), breastMat);
    breast.position.set(x, f + fh + 1 + 15, z + 0.4); g.add(breast);
    // the dark firebox and soot-stained back
    // firebrick back: small bricks, soot thickening toward the top, and a glow map so the fire lights it from below
    const fbc = canvas(256, 256), fbx = fbc.getContext('2d'), frr = mulberry32(17);
    fbx.fillStyle = '#1a0e08'; fbx.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 16; row++) for (let col = -1; col < 9; col++) {
      const bx = col * 32 + (row % 2) * 16, by = row * 16, l = 40 + frr() * 30;
      fbx.fillStyle = `rgb(${l * 1.5 | 0},${l * 0.85 | 0},${l * 0.55 | 0})`; fbx.fillRect(bx + 1, by + 1, 30, 14);
    }
    const soot = fbx.createLinearGradient(0, 0, 0, 256); soot.addColorStop(0, 'rgba(5,3,2,0.92)'); soot.addColorStop(0.55, 'rgba(5,3,2,0.55)'); soot.addColorStop(1, 'rgba(5,3,2,0.1)');
    fbx.fillStyle = soot; fbx.fillRect(0, 0, 256, 256);
    const fbt = toTex(fbc, { repeat: false });
    const glc = canvas(64, 64), glx = glc.getContext('2d'), gg = glx.createRadialGradient(32, 64, 0, 32, 64, 60);
    gg.addColorStop(0, '#ffb070'); gg.addColorStop(0.45, '#803818'); gg.addColorStop(1, '#000000'); glx.fillStyle = gg; glx.fillRect(0, 0, 64, 64);
    this.fireBackMat = new THREE.MeshStandardMaterial({ map: fbt, roughness: 1, emissiveMap: toTex(glc, { repeat: false }), emissive: '#ff8a40', emissiveIntensity: 0.6 });
    const box = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), this.fireBackMat);
    box.position.set(x, f + fh / 2, z + 0.02); g.add(box);
    // angled cheek walls so the firebox has depth
    for (const sd of [-1, 1]) {
      const ch = new THREE.Mesh(new THREE.PlaneGeometry(depth, fh), this.fireBackMat);
      ch.position.set(x + sd * (fw / 2 - 0.02), f + fh / 2, z + depth / 2); ch.rotation.y = -sd * Math.PI / 2; g.add(ch);
    }
    const hearthSlab = new THREE.Mesh(new THREE.BoxGeometry(fw + pillarW * 2 + 0.6, 0.14, 1.8), mat);
    hearthSlab.position.set(x, f + 0.07, z + 1.1); g.add(hearthSlab);
    // logs + coals
    // charred logs: blackened bark split by glowing fissures (the glow flickers with the coals)
    const lc = canvas(128, 256), lx = lc.getContext('2d'), lr = mulberry32(23);
    lx.fillStyle = '#000'; lx.fillRect(0, 0, 128, 256);
    lx.strokeStyle = '#ff7a20'; for (let i = 0; i < 26; i++) { let px = lr() * 128, py = lr() * 256; lx.lineWidth = 1 + lr() * 2.5; lx.beginPath(); lx.moveTo(px, py); for (let k = 0; k < 5; k++) { px += (lr() - 0.5) * 18; py += 8 + lr() * 16; lx.lineTo(px, py); } lx.stroke(); }
    for (let i = 0; i < 40; i++) { lx.fillStyle = `rgba(255,${80 + lr() * 80 | 0},20,${0.3 + lr() * 0.5})`; lx.fillRect(lr() * 128, lr() * 256, 2 + lr() * 6, 1 + lr() * 3); }
    const crack = toTex(lc);
    const lbk = barkTextures(); const logMat = new THREE.MeshStandardMaterial({ map: lbk.map, color: new THREE.Color('#6a5040').multiplyScalar(1.6), normalMap: lbk.normal, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.95, emissiveMap: crack, emissive: '#ff6a1a', emissiveIntensity: 1 });
    this.logMat = logMat;
    for (const [lx, ly, lz, rz, ry] of [[-0.3, 0.22, 0.6, 0.1, 0.3], [0.35, 0.22, 0.55, -0.1, -0.35], [0, 0.48, 0.55, 0, 0.05]]) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, fw * 0.6, 10), logMat);
      log.rotation.set(0, ry, Math.PI / 2 + rz); log.position.set(x + lx, f + ly, z + lz); g.add(log);
    }
    this.coalMat = new THREE.MeshStandardMaterial({ color: '#2a1208', emissive: '#ff5a10', emissiveIntensity: 1, roughness: 1 });
    { /* a lumpy mound of coals rather than a flat disc: dome with noisy chunks, glowing cracks between them */
      const cg = new THREE.SphereGeometry(1, 28, 7, 0, Math.PI * 2, 0, Math.PI / 2), cp = cg.attributes.position, cr = mulberry32(51);
      const bumps = Array.from({ length: 22 }, () => [cr() * 2 - 1, cr() * 2 - 1, 0.08 + cr() * 0.12]);
      for (let i = 0; i < cp.count; i++) {
        const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i); let b = 0;
        for (const [bx, bz, bh] of bumps) { const d = Math.hypot(vx - bx, vz - bz); b = Math.max(b, bh * Math.max(0, 1 - d / 0.32)); }
        cp.setXYZ(i, vx * fw * 0.4, (vy * 0.08 + b * Math.min(1, vy * 4 + 0.2)), vz * fw * 0.4);
      }
      cg.computeVertexNormals();
      this.coalMat.emissiveMap = crack; this.coalMat.color.set('#3a2216'); this.coalMat.roughness = 0.9;
      const coals = new THREE.Mesh(cg, this.coalMat);
      coals.position.set(x, f + 0.05, z + 0.6); g.add(coals);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = o !== breast; o.receiveShadow = true; } });
    const fmat = flameMaterial(this.flameU, { boost: 1.5 });
    const flames = new THREE.Group();
    for (const [dx, s] of [[-0.45, 0.7], [0.1, 0.95], [0.5, 0.65], [-0.1, 0.6]]) {
      const fl = flameMesh(fmat, 0.8 * s, 1.6 * s, 3, dx * 7 + 3);
      fl.position.set(x + dx, f + 0.3, z + 0.6);
      flames.add(fl);
    }
    g.add(flames); bakeGroup(flames); /* twelve flame cards, one draw (the shader animates them by uv and seed) */
    group.add(g);
    // warm pool of firelight spilling across the floor in front of the hearth (flickers with the fire)
    const gc = canvas(128, 128), gx = gc.getContext('2d'), rg = gx.createRadialGradient(64, 40, 0, 64, 64, 64);
    rg.addColorStop(0, 'rgba(255,170,90,0.85)'); rg.addColorStop(0.4, 'rgba(255,130,60,0.3)'); rg.addColorStop(1, 'rgba(255,110,40,0)');
    gx.fillStyle = rg; gx.fillRect(0, 0, 128, 128);
    this.floorGlowMat = new THREE.MeshBasicMaterial({ map: toTex(gc, { repeat: false }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0.5 });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(fw * 2.6, 4.2), this.floorGlowMat);
    glow.rotation.x = -Math.PI / 2; glow.position.set(x, f + 0.02, z + 2.3); glow.renderOrder = 1; glow.userData.noShadow = true;
    group.add(glow);
    this.firePos = new THREE.Vector3(x, f + 0.6, z + 0.6);
    { // an iron kettle hung on a pot-hook to one side of the fire, steam curling from the spout
      const iron = new THREE.MeshStandardMaterial({ color: '#3a3430', metalness: 0.7, roughness: 0.45 });
      const pts = []; for (let i = 0; i <= 12; i++) { const u = i / 12; pts.push(new THREE.Vector2(0.05 + Math.sin(u * Math.PI) * 0.2 + u * 0.02, u * 0.36)); }
      const k = new THREE.Group();
      const pot = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), iron); k.add(pot);
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), iron); lid.scale.y = 0.4; lid.position.y = 0.35; k.add(lid);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), iron); knob.position.y = 0.4; k.add(knob);
      const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.04, 0.24, 8), iron); spout.position.set(0.24, 0.2, 0); spout.rotation.z = -0.9; k.add(spout);
      const bail = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 5, 18, Math.PI), iron); bail.position.y = 0.36; k.add(bail);
      const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 5), iron); hook.position.y = 0.56 + 0.45; k.add(hook);
      k.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      bakeGroup(k);
      k.position.set(x + fw * 0.3, f + 0.85, z + 0.3); k.rotation.y = -0.5; k.scale.setScalar(1.25);
      group.add(k);
      this.kettle = { k, spout: new THREE.Vector3(x + fw * 0.3 + 0.36 * Math.cos(0.5), f + 0.85 + 0.38, z + 0.3 + 0.36 * Math.sin(0.5)), t: 0 };
    }
    // soot scorch on the flagstones where sparks land, and a scatter of straw blown about the floor
    { const sc = canvas(128, 128), sx = sc.getContext('2d'), rr = mulberry32(73);
      for (let i = 0; i < 14; i++) { const cx = 64 + (rr() - 0.5) * 60, cy = 40 + rr() * 50, r = 10 + rr() * 26; const g2 = sx.createRadialGradient(cx, cy, 0, cx, cy, r); g2.addColorStop(0, 'rgba(10,6,4,0.35)'); g2.addColorStop(1, 'rgba(10,6,4,0)'); sx.fillStyle = g2; sx.fillRect(0, 0, 128, 128); }
      const scorch = new THREE.Mesh(new THREE.PlaneGeometry(fw * 1.5, 1.6), new THREE.MeshBasicMaterial({ map: toTex(sc, { repeat: false }), transparent: true, depthWrite: false, toneMapped: false }));
      scorch.rotation.x = -Math.PI / 2; scorch.position.set(x, f + 0.145, z + 1.2); scorch.renderOrder = 1; scorch.userData.noShadow = true; group.add(scorch);
      const strawMat = new THREE.MeshStandardMaterial({ color: '#d8b868', roughness: 0.8, emissive: '#3a2a10' });
      const n = 46, straw = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 3), strawMat, n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sv = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        const near = i < 30, px = near ? x + (rr() - 0.5) * 3.2 : (rr() - 0.5) * (this.W - 1), pz = near ? z + 1.6 + rr() * 2.2 : -D + 2 + rr() * (D - 4);
        e.set(Math.PI / 2, 0, rr() * 6.3); q.setFromEuler(e); v.set(px, f + 0.01, pz); sv.set(1, 0.12 + rr() * 0.22, 1);
        straw.setMatrixAt(i, m4.compose(v, q, sv));
      }
      straw.receiveShadow = true; group.add(straw); }
  }

  _buildHoard(group, P, f, rnd) {
    const W = this.W, D = this.D;
    const stone = ashlarTextures({ key: 'denHearth', lo: '#5a5048', hi: '#aa9c8c', mortar: '#1e1814', rows: [5, 6], cols: [2, 3], seed: 9 });
    const lw = W / 2 - P.ledge.x0, ld = P.ledge.z0 + D, lh = P.ledge.y - f;
    const lmap = stone.map.clone(); lmap.needsUpdate = true; lmap.repeat.set(0.6, 0.6);
    const lnor = stone.normal.clone(); lnor.needsUpdate = true; lnor.repeat.set(0.6, 0.6);
    const lm = new THREE.MeshStandardMaterial({ map: lmap, normalMap: lnor, roughness: 0.9, color: '#d8ccc0', emissiveMap: lmap, emissive: '#000000' });
    this.wallMats.push(lm);
    const block = new THREE.Mesh(new THREE.BoxGeometry(lw, lh, ld), lm);
    block.position.set(P.ledge.x0 + lw / 2, f + lh / 2, -D + ld / 2); block.castShadow = true; block.receiveShadow = true;
    group.add(block);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(lw + 0.15, 0.18, ld + 0.15), new THREE.MeshStandardMaterial({ color: '#6a5a4a', roughness: 0.9 }));
    lip.position.set(P.ledge.x0 + lw / 2, P.ledge.y + 0.02, -D + ld / 2); group.add(lip);
    f = P.ledge.y + 0.1;
    // struck coins: raised rim, a beaded ring and a stamped flame, worn shiny on the high points
    const cc = canvas(128, 128), cg = cc.getContext('2d');
    cg.fillStyle = '#9a9a9a'; cg.fillRect(0, 0, 128, 128);
    cg.strokeStyle = '#ffffff'; cg.lineWidth = 9; cg.beginPath(); cg.arc(64, 64, 58, 0, 7); cg.stroke();
    cg.fillStyle = '#e0e0e0'; for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2; cg.beginPath(); cg.arc(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46, 2.2, 0, 7); cg.fill(); }
    cg.fillStyle = '#ffffff'; cg.beginPath(); cg.moveTo(64, 26); cg.bezierCurveTo(90, 52, 84, 92, 64, 98); cg.bezierCurveTo(44, 92, 40, 60, 58, 46); cg.bezierCurveTo(58, 62, 66, 66, 70, 58); cg.bezierCurveTo(72, 48, 66, 36, 64, 26); cg.fill();
    const coinBump = toTex(cc, { srgb: false, repeat: false });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#d8a23a', metalness: 0.9, roughness: 0.34, envMapIntensity: 0.7, bumpMap: coinBump, bumpScale: 1.4, roughnessMap: coinBump });
    this.goldMat = goldMat;
    // the mound itself
    const mound = new THREE.Mesh(new THREE.SphereGeometry(P.hoardR, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#a8741a', metalness: 0.8, roughness: 0.5, envMapIntensity: 0.5 }));
    mound.scale.y = 0.45; mound.position.copy(P.hoard); mound.position.y = f;
    group.add(mound);
    // coins scattered over it (instanced)
    const coinGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.022, 18);
    const n = 520;
    const coins = new THREE.InstancedMesh(coinGeo, goldMat, n);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (P.hoardR + 0.35);
      const hy = r < P.hoardR ? Math.sqrt(1 - (r / P.hoardR) ** 2) * P.hoardR * 0.45 : 0;
      _v.set(P.hoard.x + Math.cos(a) * r, f + hy + 0.01, P.hoard.z + Math.sin(a) * r);
      _q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 1.2, rnd() * 6, (rnd() - 0.5) * 1.2));
      _s.setScalar(0.8 + rnd() * 0.5);
      coins.setMatrixAt(i, _m.compose(_v, _q, _s));
    }
    coins.castShadow = true; coins.receiveShadow = true;
    group.add(coins);
    // a few coins have spilled over the ledge onto the floor below and rolled about
    const floorY = this.floorY, f0 = this.floorY, ns = 46;
    const spill = new THREE.InstancedMesh(coinGeo, goldMat, ns);
    for (let i = 0; i < ns; i++) {
      const stack = i < 10; // two little stacks, the rest lying flat or leaning
      let x, z, y, q;
      if (stack) { const sx = i < 5 ? -0.9 : 0.55, k = i % 5; x = P.hoard.x + sx + (rnd() - 0.5) * 0.03; z = P.ledge.z0 + 0.55 + (i < 5 ? 0.2 : 0.7); y = floorY + 0.012 + k * 0.024; q = _q.setFromEuler(new THREE.Euler(0, rnd() * 6, 0)); }
      else {
        const r = Math.pow(rnd(), 1.6) * 2.4, a = (rnd() - 0.5) * 2.6;
        x = P.hoard.x + Math.sin(a) * r * 1.1 - 0.2; z = P.ledge.z0 + 0.25 + Math.abs(Math.cos(a)) * r * 0.8; y = floorY + 0.012;
        const lean = rnd() < 0.2 ? 0.5 + rnd() * 0.6 : 0;
        q = _q.setFromEuler(new THREE.Euler(lean, rnd() * 6, 0)); if (lean) y += Math.sin(lean) * 0.08;
      }
      _v.set(x, y, z); _s.setScalar(0.85 + rnd() * 0.3);
      spill.setMatrixAt(i, _m.compose(_v, q, _s));
    }
    spill.receiveShadow = true; group.add(spill);
    // a midnight-blue tapestry hangs from the ledge lip: gold border, a curled-up dragon, stars, tasselled hem
    {
      const tc = canvas(512, 384), g = tc.getContext('2d');
      g.fillStyle = '#1c2a52'; g.fillRect(0, 0, 512, 384);
      for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '120,140,200'},0.08)`; g.fillRect(Math.random() * 512, Math.random() * 384, 2, 1); }
      g.strokeStyle = '#d8a84a'; g.lineWidth = 12; g.strokeRect(16, 10, 480, 340);
      g.lineWidth = 3; g.strokeRect(34, 26, 444, 308);
      g.fillStyle = '#e8c070';
      for (let i = 0; i < 26; i++) { const x = 50 + Math.random() * 412, y = 40 + Math.random() * 280; if (Math.hypot(x - 256, y - 180) < 100) continue; g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5, r = k % 2 ? 3 : 8; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.fill(); }
      // curled sleeping dragon emblem
      g.strokeStyle = '#e8b44a'; g.lineWidth = 16; g.lineCap = 'round';
      g.beginPath(); g.arc(256, 185, 70, 0.3, Math.PI * 1.85); g.stroke();
      g.lineWidth = 9; g.beginPath(); g.arc(256, 185, 38, Math.PI * 1.85, Math.PI * 3.3); g.stroke();
      g.fillStyle = '#e8b44a'; g.beginPath(); g.ellipse(322, 205, 24, 17, 0.5, 0, 7); g.fill();
      g.fillStyle = '#ff7a2a'; g.beginPath(); g.moveTo(205, 120); g.lineTo(230, 95); g.lineTo(245, 125); g.fill(); g.beginPath(); g.moveTo(250, 115); g.lineTo(275, 88); g.lineTo(287, 120); g.fill();
      const tw = Math.min(3.2, (this.W / 2 - P.ledge.x0) * 0.72), th = Math.min(2.2, (P.ledge.y - f0) * 0.75);
      const geo = new THREE.PlaneGeometry(tw, th, 32, 10), tp = geo.attributes.position;
      /* hangs in soft folds that deepen toward the hem, with a slight belly so the light rakes across it */
      for (let i = 0; i < tp.count; i++) { const y = tp.getY(i), x = tp.getX(i), down = 0.5 - y / th;
        tp.setZ(i, (Math.sin(x * 4.2) * 0.07 + Math.sin(x * 9.1 + 0.7) * 0.025) * (0.25 + down) + Math.sin(down * Math.PI) * 0.05 + (y / th < -0.3 ? 0.02 : 0)); }
      geo.computeVertexNormals();
      const tmat = new THREE.MeshStandardMaterial({ map: toTex(tc, { repeat: false }), roughness: 0.95, side: THREE.DoubleSide, emissiveMap: null });
      const tap = new THREE.Mesh(geo, tmat);
      const cx = (P.ledge.x0 + this.W / 2) / 2;
      tap.position.set(cx, P.ledge.y - 0.05 - th / 2, P.ledge.z0 + 0.06); tap.receiveShadow = true;
      group.add(tap);
      // tassels along the hem
      const tasselMat = new THREE.MeshStandardMaterial({ color: '#d8a84a', roughness: 0.6, metalness: 0.3 });
      const tg = new THREE.ConeGeometry(0.035, 0.16, 6);
      const tas = new THREE.InstancedMesh(tg, tasselMat, 9);
      for (let i = 0; i < 9; i++) { _v.set(cx - tw / 2 + 0.12 + (i / 8) * (tw - 0.24), P.ledge.y - 0.05 - th - 0.07, P.ledge.z0 + 0.08); _q.setFromEuler(new THREE.Euler(Math.PI, 0, 0)); _s.setScalar(1); tas.setMatrixAt(i, _m.compose(_v, _q, _s)); }
      group.add(tas);
    }
    // gems, a goblet and a little crown
    const gemCols = ['#ff3a6a', '#3ad0ff', '#6aff8a', '#c46aff', '#ffe04a'];
    this.gemMats = gemCols.map((c) => {
      const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.06, metalness: 0, transmission: 0, emissive: c, emissiveIntensity: 0.28, clearcoat: 0.3, flatShading: true, ior: 2.4, specularIntensity: 0.7, sheen: 0.4, sheenColor: new THREE.Color(c) });
      /* facets catch light unevenly: some flash bright, some go deep, like light bouncing inside a cut stone */
      m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float f1 = pow(max(0.0, dot(normal, normalize(vec3(0.35, 0.8, 0.5)))), 6.0), f2 = pow(max(0.0, dot(normal, normalize(vec3(-0.6, 0.3, 0.75)))), 10.0);
          totalEmissiveRadiance *= 0.35 + 3.0 * f1 + 2.0 * f2; totalEmissiveRadiance += vec3(1.0, 0.95, 0.85) * pow(f1, 4.0) * 1.2; }`); };
      m.customProgramCacheKey = () => 'gemFacets';
      return m;
    });
    const hoardG = new THREE.Group(); group.add(hoardG); // static treasure, merged per material below
    for (let i = 0; i < 12; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * P.hoardR * 0.9;
      const hy = Math.sqrt(Math.max(0, 1 - (r / P.hoardR) ** 2)) * P.hoardR * 0.45;
      const gem = new THREE.Mesh(gemGeometry(0.11 + rnd() * 0.06), this.gemMats[i % gemCols.length]);
      gem.position.set(P.hoard.x + Math.cos(a) * r, f + hy + 0.06, P.hoard.z + Math.sin(a) * r); gem.rotation.set(rnd(), rnd(), rnd());
      hoardG.add(gem);
    }
    // a turned goblet: knopped stem, flared foot, rolled rim, a gem set in the bowl
    const gobPts = [[0, 0], [0.12, 0], [0.13, 0.015], [0.1, 0.03], [0.035, 0.06], [0.028, 0.14], [0.05, 0.17], [0.028, 0.2], [0.03, 0.24], [0.1, 0.28], [0.15, 0.36], [0.165, 0.5], [0.175, 0.51], [0.168, 0.52], [0.155, 0.5], [0.14, 0.37], [0.0, 0.3]].map(([x, y]) => new THREE.Vector2(x, y));
    const goblet = new THREE.Group();
    const gob = new THREE.Mesh(new THREE.LatheGeometry(gobPts, 28), goldMat); gob.castShadow = true;
    const set = new THREE.Mesh(gemGeometry(0.05), this.gemMats[0]); set.position.set(0, 0.4, 0.15); set.rotation.x = Math.PI / 2;
    goblet.add(gob, set); goblet.position.set(P.hoard.x + 0.7, f + 0.42, P.hoard.z + 0.4); goblet.rotation.z = 0.3;
    hoardG.add(goblet);
    // crown: a band with a beaded edge and eight points, each tipped with a pearl, gems round the band
    const crownGeos = [];
    { const band = new THREE.CylinderGeometry(0.2, 0.19, 0.1, 24, 1, true); crownGeos.push(band);
      for (const y of [-0.05, 0.05]) { const t = new THREE.TorusGeometry(0.2 - (y < 0 ? 0.01 : 0), 0.012, 5, 32); t.rotateX(Math.PI / 2); t.translate(0, y, 0); crownGeos.push(t); }
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const c = new THREE.ConeGeometry(0.045, 0.14, 4); c.translate(Math.cos(a) * 0.2, 0.12, Math.sin(a) * 0.2); crownGeos.push(c); }
    }
    const crown = new THREE.Group();
    const cm = new THREE.Mesh(mergeGeometries(crownGeos.map((g) => g.index ? g.toNonIndexed() : g)), goldMat.clone()); cm.castShadow = true; crown.add(cm);
    const pearlMat = new THREE.MeshPhysicalMaterial({ color: '#f4ece0', roughness: 0.25, sheen: 1, sheenColor: new THREE.Color('#ffd8f0') });
    const pearls = new THREE.InstancedMesh(new THREE.SphereGeometry(0.022, 10, 8), pearlMat, 8);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; _v.set(Math.cos(a) * 0.2, 0.2, Math.sin(a) * 0.2); _q.identity(); _s.setScalar(1); pearls.setMatrixAt(i, _m.compose(_v, _q, _s)); }
    crown.add(pearls);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; const g = new THREE.Mesh(gemGeometry(0.035), this.gemMats[(i + 1) % this.gemMats.length]); g.position.set(Math.cos(a) * 0.205, 0, Math.sin(a) * 0.205); g.lookAt(Math.cos(a) * 2, 0, Math.sin(a) * 2); g.rotateX(Math.PI / 2); crown.add(g); }
    crown.position.set(P.hoard.x - 0.5, f + 0.62, P.hoard.z - 0.2); crown.rotation.set(0.4, 0, 0.2);
    hoardG.add(crown);
    bakeGroup(hoardG);
    // collected treasure gets piled on top
    this.pileGroup = new THREE.Group(); group.add(this.pileGroup);
    this._rebuildPile();
  }

  _buildMouse(group, P) {
    // a mouse lives in a hole at the foot of the treasure ledge: peeks out, sometimes scurries about, bolts when the dragon comes near
    const f = this.floorY, hx = (P.ledge.x0 + this.W / 2) / 2 + 0.9, hz = P.ledge.z0;
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.27, 20, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#050302' }));
    hole.scale.y = 1.4; hole.position.set(hx, f + 0.005, hz + 0.012); group.add(hole);
    const fur = new THREE.MeshStandardMaterial({ color: '#a08e7e', roughness: 0.85 });
    const pink = new THREE.MeshStandardMaterial({ color: '#e8a0a0', roughness: 0.6 });
    const eyeM = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.15 });
    const M = new THREE.Group(), head = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), fur); body.scale.set(1, 0.85, 1.55); body.position.y = 0.085; M.add(body);
    head.position.set(0, 0.11, 0.14); M.add(head);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), fur); hd.scale.set(0.95, 0.9, 1.2); head.add(hd);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.09, 8), fur); nose.rotation.x = Math.PI / 2; nose.position.z = 0.1; head.add(nose);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), pink); tip.position.z = 0.145; head.add(tip);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CircleGeometry(0.045, 12), pink); ear.material.side = THREE.DoubleSide; ear.position.set(sx * 0.045, 0.06, -0.01); ear.rotation.set(-0.2, sx * 0.4, 0); head.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), eyeM); eye.position.set(sx * 0.038, 0.02, 0.06); head.add(eye);
    }
    const tc = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.06, -0.14), new THREE.Vector3(0.05, 0.03, -0.25), new THREE.Vector3(-0.04, 0.01, -0.36), new THREE.Vector3(0.02, 0.01, -0.46)]);
    const tail = new THREE.Mesh(new THREE.TubeGeometry(tc, 12, 0.008, 5), pink); M.add(tail);
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 14), new THREE.MeshStandardMaterial({ color: '#e0aa40', metalness: 0.9, roughness: 0.3 }));
    coin.material.userData.noBake = true; coin.rotation.x = 1.2; coin.position.set(0, -0.05, 0.13); coin.visible = false; head.add(coin);
    M.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    bakeGroup(head);
    M.scale.setScalar(1.5);
    group.add(M);
    this.mouse = { M, head, home: new THREE.Vector3(hx, f, hz - 0.35), door: new THREE.Vector3(hx, f, hz + 0.12), pos: new THREE.Vector3(hx, f, hz - 0.35), state: 'in', wait: 15 + Math.random() * 20, yaw: 0, goal: null, coin, carry: false };
  }

  _updateMouse(dt, t) {
    const m = this.mouse; if (!m) return;
    const d = this.dragon, near = d ? Math.hypot(d.pos.x - m.pos.x, d.pos.z - m.pos.z) < 2.4 && d.alt < 0.3 : false;
    const go = (to, sp) => { const dx = to.x - m.pos.x, dz = to.z - m.pos.z, L = Math.hypot(dx, dz); if (L < 0.02) return true; const st = Math.min(L, sp * dt); m.pos.x += dx / L * st; m.pos.z += dz / L * st; const yw = Math.atan2(dx, dz); let dy = yw - m.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); m.yaw += dy * Math.min(1, dt * 12); return false; };
    let moving = false, sniff = 0;
    m.wait -= dt;
    switch (m.state) {
      case 'in': if (m.wait < 0 && !near) { m.state = 'peek'; m.wait = 3 + Math.random() * 3; } break;
      case 'peek': moving = !go(m.door, 0.6); sniff = 1;
        if (near) { m.state = 'flee'; break; }
        if (m.wait < 0) { if (Math.random() < 0.55) { m.state = 'roam'; m.goal = new THREE.Vector3(m.home.x + (Math.random() - 0.6) * 1.6, m.home.y, m.door.z + 0.4 + Math.random() * 0.9); m.wait = 12; } else m.state = 'flee'; }
        break;
      case 'roam': {
        if (near) { m.state = 'flee'; this.audio?.voice?.({ base: 2400, slide: 1.4, dur: 0.08, gain: 0.015, type: 'sine' }); break; }
        if (go(m.goal, 1.3)) { sniff = 1; if (!m.carry && Math.random() < dt * 0.12) { m.carry = true; m.coin.visible = true; m.state = 'home'; break; } /* pinches a coin and hurries home with it */ if (Math.random() < dt * 0.5) { m.goal.set(m.home.x + (Math.random() - 0.6) * 1.6, m.home.y, m.door.z + 0.3 + Math.random() * 1.0); } }
        else moving = true;
        if (m.wait < 0) m.state = 'flee';
        break;
      }
      case 'home': { const target = m.pos.z > m.door.z + 0.01 && Math.hypot(m.pos.x - m.door.x, m.pos.z - m.door.z) > 0.05 ? m.door : m.home; moving = !go(target, near ? 2.2 : 1.1);
        if (target === m.home && !moving) { m.state = 'in'; m.carry = false; m.coin.visible = false; m.wait = 30 + Math.random() * 40; } break; }
      case 'flee': { const target = Math.hypot(m.pos.x - m.door.x, m.pos.z - m.door.z) > 0.05 && m.pos.z > m.door.z + 0.01 ? m.door : m.home; moving = !go(target, 2.2);
        if (target === m.home && !moving) { m.state = 'in'; m.carry = false; m.coin.visible = false; m.wait = 25 + Math.random() * 40; } break; }
    }
    // hop-scurry bob, twitchy sniffing head
    const bob = moving ? Math.abs(Math.sin(t * 28)) * 0.025 : 0;
    m.M.position.set(m.pos.x, m.pos.y + bob, m.pos.z); m.M.rotation.y = m.yaw;
    m.head.rotation.x = sniff ? Math.sin(t * 17) * 0.08 - 0.1 : 0; m.head.rotation.y = sniff ? Math.sin(t * 2.3) * 0.5 : 0;
  }

  _buildGlints(group, P) {
    // star-shaped glints that wink on the gold now and then, brighter when the fire is high
    const c = canvas(64, 64), g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 10); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    for (const [w, h] of [[30, 1.6], [1.6, 30]]) { const lg = g.createRadialGradient(32, 32, 0, 32, 32, 30); lg.addColorStop(0, 'rgba(255,250,230,1)'); lg.addColorStop(1, 'rgba(255,220,150,0)'); g.fillStyle = lg; g.beginPath(); g.ellipse(32, 32, w, h, 0, 0, Math.PI * 2); g.fill(); }
    const map = toTex(c, { repeat: false });
    this.glints = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.SpriteMaterial({ map, color: '#ffe6b0', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, fog: false });
      m.color.setRGB(3.2, 2.7, 1.9); // HDR so the bloom catches it
      const sp = new THREE.Sprite(m); sp.visible = false; sp.renderOrder = 6; sp.userData.noShadow = true;
      group.add(sp); this.glints.push({ sp, t: 1, dur: 0.6 });
    }
    this.glintNext = 1;
  }

  _updateGlints(dt) {
    if (!this.glints) return;
    const P = this.places, R = P.hoardR;
    this.glintNext -= dt * (0.4 + this.fire * 1.2);
    if (this.glintNext < 0) {
      this.glintNext = 0.4 + Math.random() * 1.2;
      const G = this.glints.find((q) => q.t >= 1);
      if (G) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R * 0.95;
        const ledgeY = P.ledge.y + 0.1; // the mound sits on the ledge
        const hy = Math.sqrt(Math.max(0, 1 - (r / R) ** 2)) * R * 0.45;
        G.sp.position.set(P.hoard.x + Math.cos(a) * r, ledgeY + hy + 0.08, P.hoard.z + Math.sin(a) * r + 0.1);
        G.t = 0; G.dur = 0.45 + Math.random() * 0.4; G.size = 0.6 + Math.random() * 0.4; G.sp.material.rotation = Math.random() * 0.6;
      }
    }
    for (const G of this.glints) {
      if (G.t >= 1) { G.sp.visible = false; continue; }
      G.t = Math.min(1, G.t + dt / G.dur);
      const k = Math.sin(G.t * Math.PI) ** 2;
      G.sp.visible = true; G.sp.scale.setScalar(G.size * (0.3 + k * 0.7));
      G.sp.material.opacity = k * (0.5 + this.fire * 0.5); G.sp.material.rotation += dt * 0.6;
    }
  }

  _rebuildPile() {
    if (!this.pileGroup) return;
    this.pileGroup.clear();
    const P = this.places, f = P.ledge.y + 0.1;
    const rnd = mulberry32(99);
    for (let i = 0; i < Math.min(this.hoardCount, 40); i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * 0.7;
      const gem = new THREE.Mesh(gemGeometry(0.12), this.gemMats[i % this.gemMats.length]);
      gem.position.set(P.hoard.x + Math.cos(a) * r, f + 0.6 + rnd() * 0.1 + i * 0.002, P.hoard.z + Math.sin(a) * r); gem.rotation.set(rnd(), rnd(), rnd());
      this.pileGroup.add(gem);
    }
    bakeGroup(this.pileGroup); // up to 40 gems in five colours: five draws
  }

  _buildFurniture(group, P, W, H, D, f, rnd) {
    // round rug
    const rugTex = canvas(512, 512); {
      const g = rugTex.getContext('2d');
      const rings = ['#7a2a2a', '#c8903a', '#7a2a2a', '#2a4a5a', '#c8903a', '#5a2020', '#d8b070'];
      rings.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(256, 256, 256 - i * 34, 0, Math.PI * 2); g.fill(); });
      g.strokeStyle = 'rgba(255,230,180,0.35)'; g.lineWidth = 3;
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; g.beginPath(); g.arc(256 + Math.cos(a) * 150, 256 + Math.sin(a) * 150, 18, 0, Math.PI * 2); g.stroke(); }
      // a band of small diamonds and a border of stepped triangles, like a hand-knotted rug
      g.fillStyle = '#e8c890';
      for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, x = 256 + Math.cos(a) * 218, y = 256 + Math.sin(a) * 218; g.save(); g.translate(x, y); g.rotate(a); g.fillRect(-5, -5, 10, 10); g.restore(); }
      g.fillStyle = '#3a1818';
      for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; g.save(); g.translate(256, 256); g.rotate(a); g.beginPath(); g.moveTo(244, -10); g.lineTo(254, 0); g.lineTo(244, 10); g.fill(); g.restore(); }
      g.fillStyle = '#c8903a'; g.save(); g.translate(256, 256);
      for (let k = 0; k < 8; k++) { g.rotate(Math.PI / 4); g.beginPath(); g.moveTo(0, -30); g.lineTo(12, -52); g.lineTo(0, -74); g.lineTo(-12, -52); g.fill(); }
      g.restore();
      // knotted pile: per-knot speckle on a fine grid, plus wear toward the middle
      const img = g.getImageData(0, 0, 512, 512);
      for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
        const i = (y * 512 + x) * 4, knot = ((x >> 1) + (y >> 1)) & 1 ? 6 : -6, n = (Math.random() - 0.5) * 26 + knot;
        const wear = Math.max(0, 1 - Math.hypot(x - 256, y - 280) / 140) * 18;
        img.data[i] += n + wear; img.data[i + 1] += n + wear * 0.9; img.data[i + 2] += n + wear * 0.7;
      }
      g.putImageData(img, 0, 0);
    }
    const rugMap = toTex(rugTex, { repeat: false });
    const rug = new THREE.Mesh(new THREE.CircleGeometry(2.1, 64), new THREE.MeshStandardMaterial({ map: rugMap, bumpMap: rugMap, bumpScale: 0.6, roughness: 1 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(P.rug.x, f + 0.015, P.rug.z); rug.scale.y = 0.85;
    rug.material = new THREE.MeshPhysicalMaterial({ map: rugMap, bumpMap: rugMap, bumpScale: 0.6, roughness: 1, sheen: 0.6, sheenRoughness: 0.55, sheenColor: new THREE.Color('#8a6a48') });
    group.add(rug);
    // woollen pile: two thin shells above the weave, speckled cut-outs, so the rug has a soft knotted depth
    if (this.engine?.qualityName !== 'low') {
      const pc = canvas(256, 256), pg = pc.getContext('2d'); pg.fillStyle = '#000'; pg.fillRect(0, 0, 256, 256);
      let ps = 7; const prnd = () => ((ps = (ps * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 9000; i++) { const v = 120 + prnd() * 135 | 0; pg.fillStyle = `rgb(${v},${v},${v})`; pg.fillRect(prnd() * 256, prnd() * 256, 1.5, 1.5); }
      const pileA = toTex(pc); pileA.repeat.set(5, 5); pileA.colorSpace = THREE.NoColorSpace;
      for (let k = 1; k <= 2; k++) {
        const sm = new THREE.MeshStandardMaterial({ map: rugMap, alphaMap: pileA, alphaTest: 0.35 + k * 0.17, roughness: 1, color: new THREE.Color(1, 1, 1).multiplyScalar(0.92 + k * 0.04) });
        const sh = new THREE.Mesh(rug.geometry, sm);
        sh.rotation.x = -Math.PI / 2; sh.position.set(P.rug.x, f + 0.015 + k * 0.009, P.rug.z); sh.scale.y = 0.85; sh.userData.noShadow = true;
        group.add(sh);
      }
    }
    // fringe of tassels round the edge
    const frC = canvas(512, 32), fg = frC.getContext('2d');
    for (let x = 0; x < 512; x += 3) { fg.strokeStyle = `rgba(232,${200 + (x % 7) * 4},150,1)`; fg.lineWidth = 1.6; fg.beginPath(); fg.moveTo(x, 0); fg.lineTo(x + (Math.random() - 0.5) * 3, 18 + Math.random() * 13); fg.stroke(); }
    const fringe = new THREE.Mesh(new THREE.RingGeometry(2.08, 2.26, 96, 1), new THREE.MeshStandardMaterial({ map: toTex(frC, { repeat: false }), alphaTest: 0.5, roughness: 1, side: THREE.DoubleSide }));
    { // map u around the ring, v outward
      const uv = fringe.geometry.attributes.uv, pp = fringe.geometry.attributes.position;
      for (let i = 0; i < uv.count; i++) { const x = pp.getX(i), y = pp.getY(i); uv.setXY(i, (Math.atan2(y, x) / (Math.PI * 2) + 0.5) * 6, 1 - (Math.hypot(x, y) - 2.08) / 0.18); }
      fringe.material.map.wrapS = THREE.RepeatWrapping;
    }
    fringe.rotation.x = -Math.PI / 2; fringe.position.set(P.rug.x, f + 0.012, P.rug.z); fringe.scale.y = 0.85;
    group.add(fringe);
    // cushion bed
    // velvet cushion, buttoned: a tufting bump pattern and a soft sheen at grazing angles
    const tuftC = canvas(256, 128), tg2 = tuftC.getContext('2d');
    tg2.fillStyle = '#ffffff'; tg2.fillRect(0, 0, 256, 128);
    for (let row = 0; row < 3; row++) for (let k = 0; k < 8; k++) {
      const x = k * 32 + (row % 2) * 16 + 16, y = 24 + row * 40;
      const rg = tg2.createRadialGradient(x, y, 0, x, y, 20); rg.addColorStop(0, '#404040'); rg.addColorStop(0.25, '#9a9a9a'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      tg2.fillStyle = rg; tg2.fillRect(x - 20, y - 20, 40, 40);
    }
    const tuftTex = toTex(tuftC, { srgb: false });
    const cush = new THREE.Mesh(new THREE.SphereGeometry(0.9, 40, 18), new THREE.MeshPhysicalMaterial({ color: '#7a3a6a', roughness: 0.8, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color('#e0a0d0'), bumpMap: tuftTex, bumpScale: 3, aoMap: null }));
    cush.scale.set(1, 0.3, 0.85); cush.position.set(P.cushion.x, f + 0.18, P.cushion.z);
    const tuft = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.14, 10, 30), new THREE.MeshStandardMaterial({ color: '#c8903a', roughness: 0.7 }));
    tuft.rotation.x = Math.PI / 2; tuft.scale.y = 0.85; tuft.position.set(P.cushion.x, f + 0.16, P.cushion.z);
    group.add(cush, tuft);

    // shelves on the left wall: books and glowing potions
    const wood = new THREE.MeshStandardMaterial({ color: '#5a3a24', roughness: 0.8 });
    const bookCols = ['#7a2a2a', '#2a4a7a', '#3a6a3a', '#8a6a2a', '#5a2a5a', '#2a2a2a', '#9a4a2a'];
    // spine atlas: four designs (raised bands, title label, gilt lines) and a plain cover column, tinted per book
    const spC = canvas(320, 256), sp = spC.getContext('2d');
    sp.fillStyle = '#d8d8d8'; sp.fillRect(0, 0, 320, 256);
    for (let i = 0; i < 6000; i++) { sp.fillStyle = `rgba(0,0,0,${rnd() * 0.08})`; sp.fillRect(rnd() * 320, rnd() * 256, 2, 1); }
    for (let d = 0; d < 4; d++) {
      const x0 = d * 64;
      sp.fillStyle = 'rgba(0,0,0,0.12)'; sp.fillRect(x0, 0, 4, 256); sp.fillRect(x0 + 60, 0, 4, 256);
      const bands = d === 0 ? [30, 70, 186, 226] : d === 1 ? [20, 236] : d === 2 ? [50, 60, 196, 206] : [40, 120, 200];
      for (const y of bands) { sp.fillStyle = 'rgba(255,236,170,0.9)'; sp.fillRect(x0 + 6, y, 52, 4); sp.fillStyle = 'rgba(0,0,0,0.3)'; sp.fillRect(x0 + 6, y + 4, 52, 2); }
      if (d !== 3) { sp.fillStyle = d === 1 ? 'rgba(20,14,10,0.75)' : 'rgba(255,240,200,0.85)'; sp.fillRect(x0 + 14, 96, 36, 60); sp.fillStyle = d === 1 ? 'rgba(240,220,160,0.8)' : 'rgba(40,24,14,0.7)'; for (let k = 0; k < 4; k++) sp.fillRect(x0 + 19, 104 + k * 12, 26 - (k % 2) * 8, 3); }
    }
    { /* cover column (x 256-320): a tooled border, corner pieces and a small gilt emblem, for the covers that face you */
      const x0 = 256; sp.strokeStyle = 'rgba(255,236,170,0.75)'; sp.lineWidth = 2; sp.strokeRect(x0 + 8, 10, 48, 236);
      sp.strokeStyle = 'rgba(0,0,0,0.25)'; sp.strokeRect(x0 + 12, 14, 40, 228);
      sp.fillStyle = 'rgba(255,236,170,0.7)'; for (const [cx, cy] of [[x0 + 8, 10], [x0 + 56, 10], [x0 + 8, 246], [x0 + 56, 246]]) sp.fillRect(cx - 4, cy - 4, 8, 8);
      sp.beginPath(); sp.ellipse(x0 + 32, 128, 9, 16, 0, 0, Math.PI * 2); sp.fill(); sp.fillStyle = 'rgba(0,0,0,0.35)'; sp.beginPath(); sp.ellipse(x0 + 32, 128, 4, 9, 0, 0, Math.PI * 2); sp.fill();
    }
    const spineTex = toTex(spC, { repeat: false });
    const bookMats = bookCols.map((c) => new THREE.MeshStandardMaterial({ color: new THREE.Color(c).multiplyScalar(1.25), map: spineTex, roughness: 0.7 }));
    const bookGeo = (w, h, t, design) => {
      const g = new THREE.BoxGeometry(w, h, t), uv = g.attributes.uv;
      // only the +x face (the spine, facing into the room) shows a design; the rest use the plain column
      for (let i = 0; i < uv.count; i++) { if (i < 4) uv.setX(i, design * 0.2 + uv.getX(i) * 0.2); else if (i >= 16) uv.setX(i, 0.8 + uv.getX(i) * 0.2); /* covers */ else uv.setXY(i, 0.81, 0.5); /* plain cloth, left of the cover border */ }
      return g;
    };
    const shelfGroup = new THREE.Group(); const outer = group; group = shelfGroup;
    this.potionMats = [];
    for (const [y, z0, z1] of [[f + 4.2, -2.8, -6.2], [f + 5.9, -3.2, -6.8], [f + 2.4, -8.2, -10.8]]) {
      const len = z0 - z1;
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.1, len), wood);
      shelf.position.set(-W / 2 + 0.38, y, (z0 + z1) / 2); shelf.castShadow = true; group.add(shelf);
      // wrought-iron brackets: wall strap, arm under the board, a curled brace between them
      this._bracketMat = this._bracketMat || new THREE.MeshStandardMaterial({ color: '#5a4a3c', metalness: 0.5, roughness: 0.5, emissive: '#1a120c' });
      const nb = len > 3 ? 3 : 2;
      for (let b = 0; b < nb; b++) {
        const bz = z0 - 0.3 - (b / (nb - 1)) * (len - 0.6), wx = -W / 2 + 0.02;
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.05), this._bracketMat); strap.position.set(wx, y - 0.3, bz);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.05), this._bracketMat); arm.position.set(wx + 0.31, y - 0.065, bz);
        const curl = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.014, 4, 16, Math.PI / 2), this._bracketMat); curl.position.set(wx + 0.24, y - 0.29, bz); curl.rotation.z = Math.PI / 2;
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), this._bracketMat); knob.position.set(wx + 0.62, y - 0.065, bz);
        group.add(strap, arm, curl, knob);
      }
      let z = z0 - 0.15;
      while (z > z1 + 0.2) {
        if (rnd() < 0.3) {
          // potion bottle
          const c = new THREE.Color().setHSL(rnd(), 0.8, 0.55);
          // glass bottle (round flask or tall square-shouldered) with glowing liquid filled partway
          const pm = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.2, roughness: 0.3 });
          this.potionMats.push(pm);
          const glassM = this._potionGlass || (this._potionGlass = new THREE.MeshPhysicalMaterial({ color: '#e8f0f0', roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
          const tall = rnd() < 0.45, prof = [];
          if (tall) { for (const [r, h] of [[0.001, 0], [0.085, 0.005], [0.09, 0.02], [0.09, 0.24], [0.07, 0.28], [0.035, 0.31], [0.035, 0.38], [0.042, 0.39]]) prof.push(new THREE.Vector2(r, h)); }
          else { for (let k = 0; k <= 10; k++) { const t = k / 10 * Math.PI; prof.push(new THREE.Vector2(Math.max(0.001, Math.sin(t) * 0.13), 0.13 - Math.cos(t) * 0.13)); } prof.push(new THREE.Vector2(0.04, 0.27), new THREE.Vector2(0.04, 0.36), new THREE.Vector2(0.048, 0.37)); }
          const bx = -W / 2 + 0.38, fill = 0.4 + rnd() * 0.45;
          const glassB = new THREE.Mesh(new THREE.LatheGeometry(prof, 14), glassM); glassB.position.set(bx, y + 0.05, z); glassB.renderOrder = 3;
          const top = tall ? 0.24 * fill : 0.26 * fill;
          const lp = prof.filter((v) => v.y <= top).map((v) => new THREE.Vector2(v.x * 0.9, v.y)); lp.push(new THREE.Vector2(lp[lp.length - 1].x, top), new THREE.Vector2(0.001, top));
          const liquid = new THREE.Mesh(new THREE.LatheGeometry(lp, 14), pm); liquid.position.copy(glassB.position);
          const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.07, 8), wood); cork.position.set(bx, y + 0.05 + (tall ? 0.41 : 0.39), z);
          group.add(glassB, liquid, cork);
          z -= 0.36;
        } else {
          const th = 0.07 + rnd() * 0.1, bh = 0.34 + rnd() * 0.32;
          const bk = new THREE.Mesh(bookGeo(0.4 + rnd() * 0.12, bh, th, Math.floor(rnd() * 4)), bookMats[Math.floor(rnd() * bookCols.length)]);
          const lean = rnd() < 0.18 ? 0.18 + rnd() * 0.12 : 0;
          bk.position.set(-W / 2 + 0.36, y + 0.05 + bh / 2 * Math.cos(lean), z - Math.sin(lean) * bh * 0.5); bk.rotation.x = lean; bk.castShadow = true;
          group.add(bk);
          z -= th + 0.015;
        }
      }
    }
    group = outer; group.add(bakeGroup(shelfGroup));
    // candles: mantel, shelves, a cluster by the hoard
    const waxMat = new THREE.MeshStandardMaterial({ color: '#f2e6cc', roughness: 0.6, emissive: '#ff9a4a', emissiveIntensity: 0.15 });
    const cmat = flameMaterial(this.candleU, { boost: 2.6 });
    const spots = [[P.hearth.x - 1.2, this.mantelY, this.mantelZ, 0.42], [P.hearth.x - 0.9, this.mantelY, this.mantelZ, 0.3], [P.hearth.x + 1.1, this.mantelY, this.mantelZ, 0.36],
      [-W / 2 + 0.4, f + 4.25, -5.9, 0.3], [P.hoard.x - 1.15, P.ledge.y + 0.1, P.ledge.z0 - 0.35, 0.55], [P.hoard.x - 0.85, P.ledge.y + 0.1, P.ledge.z0 - 0.25, 0.38], [this.W / 2 - 0.4, P.ledge.y + 0.1, P.ledge.z0 - 0.3, 0.3]];
    // a couple of moths drawn to the candle flames at night: they flutter about and rest beside the mantel candles
    const mp = spots.slice(0, 5).map(([x, y, z, h]) => new THREE.Vector3(x + 0.12, y + h + 0.05, z + 0.12));
    this.moths = new Flutterers(2, new THREE.Box3(new THREE.Vector3(-W / 2 + 1, f + 2, -D + 1.5), new THREE.Vector3(W / 2 - 1, f + 6, -2.5)), { kind: 'moth', size: 0.32, speed: 0.9, perches: mp, seed: 11 });
    outer.add(this.moths.group);
    this.candleLights = [];
    // all the candles and sconces are static: merged into a few draws once built (see bakeGroup)
    const candleG = new THREE.Group(); group.add(candleG);
    spots.forEach(([x, y, z, h], i) => {
      const c = candle(cmat, waxMat, { r: 0.07, h, seed: i + 1 });
      c.position.set(x, y, z); candleG.add(c);
    });
    { // drip pans under each candle, a pricket spike, and S-scroll ties between the ring and the chains
      const iron = this.chandelier.children[0].material;
      const panG = new THREE.LatheGeometry([[0, 0], [0.11, 0.005], [0.13, 0.03], [0.125, 0.045], [0.1, 0.02], [0, 0.02]].map(([x, y]) => new THREE.Vector2(x, y)), 12);
      const scroll = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [0.12, 0.1, 0], [0.05, 0.22, 0], [-0.04, 0.3, 0], [0.02, 0.42, 0]].map((a) => new THREE.Vector3(...a))), 16, 0.012, 4);
      const parts = [];
      this.chandelierSpots.forEach((p, i) => {
        parts.push(panG.clone().translate(p.x, p.y - 0.01, p.z));
        const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
        parts.push(scroll.clone().rotateY(-a).translate(Math.cos(a) * 0.7, 0.02, Math.sin(a) * 0.7));
      });
      const bossG = new THREE.SphereGeometry(0.09, 10, 8); bossG.scale(1, 1.4, 1); parts.push(bossG.translate(0, 0.0, 0));
      const finial = new THREE.ConeGeometry(0.05, 0.3, 8); finial.rotateX(Math.PI); parts.push(finial.translate(0, -0.25, 0));
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const sp = new THREE.CylinderGeometry(0.012, 0.012, 0.7, 4); sp.rotateZ(Math.PI / 2); sp.rotateY(-a); parts.push(sp.translate(Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35)); }
      this.chandelier.add(new THREE.Mesh(mergeGeometries(parts), iron));
    }
    this.chandelierSpots.forEach((p, i) => { const c = candle(cmat, waxMat, { r: 0.06, h: 0.25, seed: 20 + i }); c.position.copy(p); c.position.y += 0.02; this.chandelier.add(c); });
    bakeGroup(this.chandelier);
    if (!this.chandLight) { this.chandLight = new THREE.PointLight('#ffb070', 0, 10, 1.5); this.scene.add(this.chandLight); }
    this.chandLight.position.copy(this.chandelier.position).add(new THREE.Vector3(0, 0.3, 0));
    // mantel trinkets: a little hourglass and a skull-free bowl of acorns
    {
      // hourglass: wooden ends and posts, a pinched glass, sand that really runs and flips over
      const hg = new THREE.Group(), inner = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: '#6a4426', roughness: 0.6, map: plankTextures('#7a5030').map });
      const H2 = 0.17, R = 0.085;
      for (const y of [-H2 - 0.015, H2 + 0.015]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.03, 0.03, 16), wood); d.position.y = y; inner.add(d); }
      for (let i = 0; i < 3; i++) { const a = i * 2.094, p = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, H2 * 2, 6), wood); p.position.set(Math.cos(a) * (R + 0.015), 0, Math.sin(a) * (R + 0.015)); inner.add(p); }
      const prof = []; for (let i = 0; i <= 20; i++) { const u = i / 20, y = (u - 0.5) * 2 * H2; prof.push(new THREE.Vector2(0.006 + (R - 0.006) * Math.pow(Math.sin(Math.abs(u - 0.5) * Math.PI), 0.55), y)); }
      const glass = new THREE.Mesh(new THREE.LatheGeometry(prof, 20), new THREE.MeshPhysicalMaterial({ color: '#e8f4ee', roughness: 0.05, transmission: 0, transparent: true, opacity: 0.28, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }));
      glass.renderOrder = 3;
      const sandMat = new THREE.MeshStandardMaterial({ color: '#e0b878', roughness: 0.9, emissive: '#5a3a18', emissiveIntensity: 0.3 });
      // top sand: a funnel pile hanging in the upper bulb; bottom: a heap growing from the floor of the lower bulb
      const top = new THREE.Mesh(new THREE.ConeGeometry(R * 0.9, H2 * 0.8, 16, 1, false).rotateX(Math.PI).translate(0, H2 * 0.4, 0), sandMat);
      top.position.y = 0.01;
      const bot = new THREE.Mesh(new THREE.ConeGeometry(R * 0.92, H2 * 0.75, 16).translate(0, H2 * 0.375, 0), sandMat);
      bot.position.y = -H2 + 0.004;
      const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, H2, 4).translate(0, -H2 / 2, 0), sandMat);
      inner.add(glass, top, bot, stream);
      hg.add(inner); hg.position.set(P.hearth.x + 0.4, this.mantelY + H2 + 0.03, this.mantelZ); group.add(hg);
      this.hourglass = { inner, top, bot, stream, run: 0, flip: 0, dur: 75 };
    }
    // a stack of split logs by the wall, end grain showing
    const endC = canvas(256, 256); {
      const g = endC.getContext('2d'), er = mulberry32(61);
      const base = g.createRadialGradient(128, 128, 4, 128, 128, 128); base.addColorStop(0, '#c89a62'); base.addColorStop(0.8, '#b8884e'); base.addColorStop(1, '#8a5e34');
      g.fillStyle = base; g.beginPath(); g.arc(128, 128, 128, 0, 7); g.fill();
      // growth rings: uneven spacing, slightly off-round, darker latewood lines
      let r = 4; while (r < 112) { r += 3 + er() * 6; g.strokeStyle = `rgba(110,64,30,${0.3 + er() * 0.35})`; g.lineWidth = 1 + er() * 1.6; g.beginPath(); g.ellipse(128 + (er() - 0.5) * 3, 128 + (er() - 0.5) * 3, r, r * (0.96 + er() * 0.06), er(), 0, 7); g.stroke(); }
      g.fillStyle = '#5a3418'; g.beginPath(); g.arc(128, 128, 4, 0, 7); g.fill();
      // radial drying checks from the pith
      g.strokeStyle = 'rgba(40,22,10,0.8)'; for (let i = 0; i < 4; i++) { const a = er() * 7, l = 40 + er() * 60; g.lineWidth = 1.5 + er() * 2; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * l * 0.5 + (er() - 0.5) * 6, 128 + Math.sin(a) * l * 0.5); g.lineTo(128 + Math.cos(a) * l, 128 + Math.sin(a) * l); g.stroke(); }
      // saw marks
      g.strokeStyle = 'rgba(255,240,210,0.08)'; g.lineWidth = 1; for (let y = 0; y < 256; y += 5) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y + 12); g.stroke(); }
      // bark ring
      g.strokeStyle = '#3a2414'; g.lineWidth = 16; g.beginPath(); g.arc(128, 128, 122, 0, 7); g.stroke();
      g.strokeStyle = '#6a4a2e'; g.lineWidth = 3; g.beginPath(); g.arc(128, 128, 113, 0, 7); g.stroke();
    }
    const endMat = new THREE.MeshStandardMaterial({ map: toTex(endC, { repeat: false }), roughness: 0.9 });
    const bkx = barkTextures(); const bmap = bkx.map.clone(); bmap.needsUpdate = true; bmap.repeat.set(1, 1.5);
    const barkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#7a5a3e').multiplyScalar(1.5), roughness: 0.95, map: bmap, normalMap: bkx.normal, emissive: '#2a1a10' });
    const logGeo = new THREE.CylinderGeometry(0.2, 0.2, 1.3, 12);
    const lx0 = -W / 2 + 0.55, lz0 = -D + 2.7;
    for (const [row, n] of [[0, 3], [1, 2], [2, 1]]) {
      for (let i = 0; i < n; i++) {
        const log = new THREE.Mesh(logGeo, [barkMat, endMat, endMat]);
        log.rotation.x = Math.PI / 2; log.rotation.y = (rnd() - 0.5) * 0.12;
        log.position.set(lx0 + (i - (n - 1) / 2) * 0.41, f + 0.2 + row * 0.35, lz0 + (rnd() - 0.5) * 0.15);
        log.castShadow = log.receiveShadow = true; group.add(log);
      }
    }
    // iron wall sconces with candles, each throwing a soft pool of light on the stone
    const iron = new THREE.MeshStandardMaterial({ color: '#2a2622', metalness: 0.6, roughness: 0.5 });
    const poolC = canvas(128, 128); {
      const g = poolC.getContext('2d'); const rg = g.createRadialGradient(64, 54, 0, 64, 64, 64);
      rg.addColorStop(0, 'rgba(255,200,140,0.9)'); rg.addColorStop(0.35, 'rgba(255,160,90,0.35)'); rg.addColorStop(1, 'rgba(255,140,60,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
    }
    this.poolMat = new THREE.MeshBasicMaterial({ map: toTex(poolC, { repeat: false }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const sconces = [
      { p: new THREE.Vector3(W / 2 - 0.9, f + 6.0, -D + 0.02), n: new THREE.Vector3(0, 0, 1) },
      { p: new THREE.Vector3(P.hearth.x - P.fireW / 2 - 0.9, f + 4.6, -D + 0.02), n: new THREE.Vector3(0, 0, 1) },
      { p: new THREE.Vector3(W / 2 - 0.02, f + 5.2, -4.2), n: new THREE.Vector3(-1, 0, 0) },
    ];
    for (const { p, n } of sconces) {
      const g = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.04), iron); plate.position.z = 0.02; g.add(plate);
      const arm = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 6, 16, Math.PI / 2), iron); arm.rotation.y = Math.PI / 2; arm.position.set(0, -0.02, 0.2); arm.rotation.z = Math.PI; g.add(arm);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.05, 0.06, 12), iron); cup.position.set(0, 0.16, 0.38); g.add(cup);
      const c = candle(cmat, waxMat, { r: 0.05, h: 0.26, seed: 40 + g.id }); c.position.set(0, 0.19, 0.38); g.add(c);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), this.poolMat); pool.position.set(0, 0.35, 0.03); pool.renderOrder = 2; pool.userData.noShadow = true; g.add(pool);
      g.position.copy(p); g.lookAt(p.clone().add(n));
      candleG.add(g);
    }
    bakeGroup(candleG);
    // bundles of drying herbs hanging upside down under the perch beam: crossed cards of
    // painted sprigs fanning out below a red tie
    const herbTex = (() => {
      const c = canvas(128, 256), g = c.getContext('2d'), r = mulberry32(611);
      for (let k = 0; k < 16; k++) {
        const x1 = 64 + (r() - 0.5) * 116, len = 170 + r() * 80;
        const x0 = 64 + (r() - 0.5) * 10;
        const pt = (u) => [x0 + (x1 - x0) * u * u * 0.9 + (x1 - x0) * u * 0.1, 6 + u * len];
        g.strokeStyle = `rgb(${110 + r() * 30},${100 + r() * 30},${60 + r() * 20})`; g.lineWidth = 2.2;
        g.beginPath(); for (let u = 0; u <= 1.001; u += 0.1) { const [x, y] = pt(u); u ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
        // small dry leaves along the stem, flowers at the hanging tips
        for (let u = 0.12; u < 1; u += 0.045 + r() * 0.03) {
          const [x, y] = pt(u), side = (Math.floor(u * 30) % 2 ? 1 : -1), l = 9 + r() * 9;
          g.fillStyle = `rgb(${150 + r() * 50},${160 + r() * 40},${110 + r() * 30})`;
          g.save(); g.translate(x, y); g.rotate(side * (0.6 + r() * 0.5) + (x1 - x0) * 0.004); g.beginPath(); g.ellipse(0, l * 0.5, l * 0.28, l * 0.55, 0, 0, 7); g.fill(); g.restore();
        }
        const [tx, ty] = pt(1);
        for (let f = 0; f < 6; f++) { g.fillStyle = `rgb(${220 + r() * 30},${210 + r() * 40},${200 + r() * 50})`; g.beginPath(); g.arc(tx + (r() - 0.5) * 9, ty + (r() - 0.5) * 9, 1.6 + r() * 1.4, 0, 7); g.fill(); }
      }
      const t = toTex(c, { repeat: false }); return t;
    })();
    const herbCols = ['#a8b878', '#c0a878', '#98a888', '#c89898'];
    const herbMats = herbCols.map((col) => new THREE.MeshStandardMaterial({ color: col, map: herbTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.95, emissive: col, emissiveMap: herbTex, emissiveIntensity: 0.12 }));
    const herbs = new THREE.Group();
    const cord = new THREE.MeshBasicMaterial({ color: '#3a3020' }), tieMat = new THREE.MeshStandardMaterial({ color: '#a8402a', roughness: 0.8 });
    for (let i = 0; i < 5; i++) {
      const x = -W / 2 + 1.2 + i * ((W - 2.4) / 4) + (rnd() - 0.5) * 0.3, drop = 0.35 + rnd() * 0.3;
      const str = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, drop, 4), cord);
      str.position.set(x, P.beam.y - 0.22 - drop / 2, P.beam.z); herbs.add(str);
      const topY = P.beam.y - 0.22 - drop, hgt = 0.5 + rnd() * 0.15;
      for (let k = 0; k < 4; k++) {
        const card = new THREE.Mesh(new THREE.PlaneGeometry(0.46, hgt), herbMats[i % 4]);
        card.position.set(x, topY - hgt / 2 + 0.02, P.beam.z);
        card.rotation.y = k * Math.PI / 4 + rnd() * 0.3; card.castShadow = true; herbs.add(card);
      }
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.014, 4, 10), tieMat);
      tie.rotation.x = Math.PI / 2; tie.position.set(x, topY - 0.03, P.beam.z); herbs.add(tie);
    }
    group.add(herbs); bakeGroup(herbs);
    // yarn ball toy
    const Y = this.yarn;
    if (!Y.mesh) {
      // wound yarn: bands of parallel strands criss-crossing at different angles, each strand
      // shaded like a little cylinder (dark edges, light crown) with a twisted-ply stripe
      const yc = canvas(256, 128), g = yc.getContext('2d'), yr = mulberry32(808);
      g.fillStyle = '#7a2418'; g.fillRect(0, 0, 256, 128);
      for (let band = 0; band < 14; band++) {
        const tilt = (yr() - 0.5) * 2.2, y0 = yr() * 128, amp = 6 + yr() * 18, ph = yr() * 6, n = 5 + Math.floor(yr() * 5);
        for (let k = 0; k < n; k++) {
          const off = k * 3.2;
          const path = () => { g.beginPath(); for (let x = -8; x <= 264; x += 6) { const y = y0 + off + tilt * (x - 128) * 0.25 + Math.sin(x / 256 * Math.PI * 2 + ph) * amp; x === -8 ? g.moveTo(x, y) : g.lineTo(x, y); } };
          g.strokeStyle = '#6a1c12'; g.lineWidth = 3.4; path(); g.stroke();
          g.strokeStyle = '#c84a3a'; g.lineWidth = 2.4; path(); g.stroke();
          g.strokeStyle = 'rgba(255,170,140,0.55)'; g.lineWidth = 0.9; g.setLineDash([2, 2]); path(); g.stroke(); g.setLineDash([]);
        }
      }
      // a few stray fuzzy fibres
      for (let i = 0; i < 160; i++) { g.strokeStyle = `rgba(255,200,180,${0.15 + yr() * 0.2})`; g.lineWidth = 0.5; const x = yr() * 256, y = yr() * 128; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (yr() - 0.5) * 8, y + (yr() - 0.5) * 8); g.stroke(); }
      const ym = toTex(yc);
      Y.mesh = new THREE.Mesh(new THREE.SphereGeometry(Y.r, 28, 18), new THREE.MeshPhysicalMaterial({ map: ym, bumpMap: ym, bumpScale: 2.5, roughness: 0.95, sheen: 0.6, sheenColor: new THREE.Color('#ffb0a0'), sheenRoughness: 0.6 }));
      Y.mesh.castShadow = true;
      this.root.add(Y.mesh);
      Y.pos.set(0.15 * W, f + Y.r, -4.2);
    }
  }

  spawn(saved) {
    const s = saved?.creatures?.[0];
    this.hoardCount = saved?.extra?.hoard || 0;
    this._rebuildPile();
    this.dragon = new Dragon(this, this.nav, { id: 1, name: this.config.dragon.name, ...(s || {}) });
    this.root.add(this.dragon.rig.group, this.dragon.rig.tail.mesh);
    this.creatures = [this.dragon];
  }

  serializeExtra() { return { hoard: this.hoardCount }; }
  resetExtra() { this.hoardCount = 0; this._rebuildPile(); for (const it of [...this.items]) this.removeItem(it); this.dragon?.dispose(); }

  tick(dt, t) {
    eyeshine(this.dragon?.rig, this.engine.view.camera.position, this.lighting?.night || 0, dt, { glow: '#ffb020', gain: 2 }); // golden dragon eyes glow in the dark
    this._updateRings(dt, t);
    this._candleGust ??= 0;
    if (this._candleGust > 0) { this._candleGust = Math.max(0, this._candleGust - dt * 0.9); this.candleU.uGust.value = this._candleGust * this._candleGust; }
    { // now and then, while settled, Cinder blows a smoke ring just for fun
      const d = this.dragon;
      if (d && (d.speed || 0) < 0.05 && d.alt < 0.05 && d.plan[0]?.type !== 'sleep' && d._interruptible() && Math.random() < dt * 0.008) d.plan.unshift({ type: 'puff' });
      // and sometimes the coin dust up on the hoard ledge makes it sneeze
      if (d && d.alt > 0.05 && Math.hypot(d.pos.x - this.places.hoard.x, d.pos.z - this.places.hoard.z) < 2 && d.plan[0]?.type !== 'sleep' && d.plan[0]?.type !== 'sneeze' && d._interruptible() && Math.random() < dt * 0.012) d.plan.unshift({ type: 'sneeze' });
    }
    if (this.moths) {
      this.moths.group.visible = (this.lighting?.night ?? 0) > 0.5;
      headVisit(this.moths, this.dragon, this._mVisit || (this._mVisit = {}), dt, { lift: 0.45, fwd: 0.05, rate: 0.02 });
      this.moths.update(dt, t);
      if (this.moths.group.visible) watchNearby(this.moths.list, this.dragon, dt);
      if (this.moths.group.visible && this.dragon && Math.random() < dt * 0.25) { // ...and sometimes snaps at one that strays too close
        const d = this.dragon; d.rig.head.getWorldPosition(_v);
        const m = this.moths.list.find((b) => !b.perch && b.pos.distanceTo(_v) < 1.1);
        if (m && d.alt < 0.05 && d.plan[0]?.type !== 'sleep' && d.plan[0]?.type !== 'snapAt' && d._interruptible()) { d.plan.unshift({ type: 'snapAt', target: m.pos }); m.restT = 0.5; }
      }
    }
    if (this.snowU) this.snowU.uTime.value = t;
    if (this.snowU && this.dragon) { // Cinder's breath mists the window while he watches the snow
      const d = this.dragon, F = this.snowU.uFog.value, P = this.places;
      const watching = d.activity === 'snowwatch' && d.alt > 0.5 && d.plan[0]?.type === 'pose';
      this._fogK = (this._fogK || 0) + ((watching ? 1 : 0) - (this._fogK || 0)) * Math.min(1, dt * (watching ? 0.5 : 0.15));
      if (watching) { d.rig.head.getWorldPosition(_v); F.x = (_v.x - P.window.x) / 1.5 + 0.5; F.y = THREE.MathUtils.clamp((_v.y - P.window.y) / 2.6 + 0.5, 0.08, 0.6); }
      F.z = this._fogK * (0.55 + 0.45 * Math.sin(t * 1.4));
    }
    if (this.cloudU) this.cloudU.uTime.value = t;
    if (this.owl) {
      const O = this.owlS, night = this.lighting?.night ?? 0;
      if (O.stay <= 0 && t > O.next && night > 0.5) { O.stay = 25 + Math.random() * 35; this.owl.visible = true; O.hoot = 3; }
      O.stay -= dt; O.on += ((O.stay > 0 ? 1 : 0) - O.on) * Math.min(1, dt * 2.5);
      this.owlMat.opacity = O.on;
      if (O.on < 0.01 && O.stay <= 0) { if (this.owl.visible) { this.owl.visible = false; O.next = t + 90 + Math.random() * 120; } }
      else {
        O.hoot = (O.hoot ?? 99) - dt; if (O.hoot < 0) { O.hoot = 12 + Math.random() * 14; this.audio?.voice?.({ base: 360, slide: 0.88, dur: 0.38, type: 'sine', gain: 0.03, count: 2 }); }
        O.blink -= dt; if (O.blink < -3 - Math.random() * 4) O.blink = 0.18;
        O.look -= dt; if (O.look < -6) O.look = 1.5 + Math.random() * 1.5;
        this.owlMat.map.offset.x = (O.blink > 0 ? 1 : O.look > 0 ? 2 : 0) / 3;
        this.owl.position.y = O.y0 + Math.sin(t * 1.7) * 0.01;
      }
    }
    this.flameU.uTime.value = t; this.candleU.uTime.value = t;
    const hg = this.hourglass;
    if (hg) {
      if (hg.flip > 0) {
        // someone (no one) turns it over
        hg.flip = Math.max(0, hg.flip - dt);
        hg.inner.rotation.z = Math.PI * (1 - hg.flip / 0.8) * (1 - hg.flip / 0.8) * (3 - 2 * (1 - hg.flip / 0.8));
        if (hg.flip === 0) { hg.inner.rotation.z = 0; hg.run = 0; }
      } else {
        hg.run = Math.min(1, hg.run + dt / hg.dur);
        const a = Math.cbrt(Math.max(0.001, 1 - hg.run)), b = Math.cbrt(Math.max(0.001, hg.run));
        hg.top.scale.set(a, a, a); hg.bot.scale.set(b, b, b);
        hg.stream.visible = hg.run < 0.995;
        if (hg.run >= 1) { hg.flip = 0.8; hg.stream.visible = false; }
      }
    }
    this.fire = Math.max(0.12, this.fire - dt / 260);
    { // now and then a log settles in the grate: a pop, a fountain of sparks and a brief flare
      const S = this._settle ??= { next: 30 + Math.random() * 40, k: 0 };
      if (t > S.next && this.fire > 0.4) { S.next = t + 45 + Math.random() * 60; S.k = 1;
        for (let i = 0; i < 26; i++) this.sparks.spawn(_v.copy(this.firePos).add(_v2.set((Math.random() - 0.5) * 0.8, -0.2, (Math.random() - 0.5) * 0.3)), _v2.set((Math.random() - 0.5) * 1.4, 1.2 + Math.random() * 2.4, (Math.random() - 0.3) * 0.8), { life: 0.8 + Math.random() * 0.9, size: 0.05 + Math.random() * 0.05, color: Math.random() < 0.5 ? '#ffd070' : '#ff8030', alpha: 1, drag: 0.7, gravity: 1.2 });
        this.audio?.crackle({ gain: 0.35 }); this.audio?.crackle({ gain: 0.2 });
        const d = this.dragon; if (d && d.lookUntil < d.t) { d.lookAt = this.firePos; d.lookUntil = d.t + 1.6; }
      }
      S.k = Math.max(0, S.k - dt * 1.4); this._flare = S.k * S.k;
    }
    const flick = (this._flare || 0) * 0.45 + 0.85 + Math.sin(t * 11) * 0.06 + Math.sin(t * 17.3) * 0.05 + Math.sin(t * 5.1) * 0.06;
    this.flameU.uI.value = this.fire;
    const L = this.lighting;
    this.sun.intensity = L.sunI * (0.3 + this.fire * 0.9) * flick;
    if (this.fireLight) this.fireLight.intensity = (3 + L.night * 5) * this.fire * flick;
    // light from the fire glows through the dragon's thin wing membranes
    if (this.dragon?.rig.wingMat) this.dragon.rig.wingMat.emissiveIntensity = 0.18 + this.fire * flick * 0.3;
    this.coalMat.emissiveIntensity = 0.6 + this.fire * 1.4 * flick;
    if (this.logMat) this.logMat.emissiveIntensity = (0.2 + this.fire * 0.75) * flick;
    if (this.fireBackMat) this.fireBackMat.emissiveIntensity = (0.1 + this.fire * 0.45) * flick;
    if (this.floorGlowMat) this.floorGlowMat.opacity = (0.18 + this.fire * 0.4) * flick;
    // firelight bouncing around the stone room (a hemisphere light can't do this)
    if (this.wallMats) { const b = (L.bounce ?? 0.15) + this.fire * flick * 0.12; for (const m of this.wallMats) m.emissive.setRGB(1.0, 0.74, 0.52).multiplyScalar(b); }
    if (this.ceilMat) { // the plank map is very dark in linear space, so the overhead bounce needs a strong multiplier to read
      const k = ((L.bounce ?? 0.15) * 2.2 + (L.candles ?? 0.5) * 0.25 + this.fire * flick * 0.2) * 3.5;
      this.ceilMat.emissive.setRGB(1.0, 0.68, 0.42).multiplyScalar(k); this.beamMat?.emissive.setRGB(1.0, 0.68, 0.42).multiplyScalar(k * 0.8);
    }
    this.candleU.uI.value = 0.85 + Math.sin(t * 9) * 0.05;
    this.flash.intensity *= Math.exp(-dt * 6);
    this.embers?.update(t); this.dust?.update(t);
    if (this.embers) this.embers.uniforms.uLight.value = this.fire;
    this._updateYarn(dt);
    this._updateItems(dt);
    this._updateGlints(dt);
    this._updateMouse(dt, t);
    if (this.kettle && this.fire > 0.35) { // steam once the fire is going
      const K = this.kettle; K.t -= dt;
      if (K.t < 0) { K.t = 0.18 + Math.random() * 0.2; this.puffs.spawn(_v.copy(K.spout), _v2.set(0.15 + Math.random() * 0.1, 0.5 + Math.random() * 0.3, 0.05), { life: 2.2, size: 0.12, grow: 0.5, color: '#f4eee8', alpha: 0.16 * Math.min(1, (this.fire - 0.35) * 3), gravity: -0.1, drag: 0.8 }); }
      K.k.rotation.z = Math.sin(t * 0.8) * 0.015; // the hook sways a touch in the draught
    }
    if (this.fire > 0.3 && Math.random() < dt * 4 * this.fire) {
      const fp = this.firePos;
      this.sparks.spawn(_v.set(fp.x + (Math.random() - 0.5) * 1.2, fp.y + 0.6, fp.z), _v2.set((Math.random() - 0.5) * 0.3, 1.2 + Math.random(), 0.2), { life: 1.6, size: 0.06, color: '#ffb050', alpha: 1, drag: 0.4 });
    }
  }

  applyLighting(L) {
    if (this.winLight) this.winLight.intensity = L.winI;
    if (this.snowU) this.snowU.uI.value = 0.5 + (L.winI ?? 1) * 0.5;
    if (this.cloudU) { const nt = L.night ?? 0; this.cloudU.uCol.value.copy(L.window).multiplyScalar(0.4 + (L.winI ?? 1) * 0.3).lerp(_c.set('#3a4766'), nt); this.cloudU.uA.value = 0.8; }
    if (this.windowMat) this.windowMat.color.copy(L.window).multiplyScalar(0.4 + (L.winI ?? 1) * 0.3); // HDR: a bright sky outside should bloom a little
    if (this.shafts) this.shafts.userData.uniforms.uI.value = L.shafts * 0.25;
    if (this.dust) this.dust.uniforms.uLight.value = 0.4 + (1 - L.night) * 0.6;
    if (this.chandLight) this.chandLight.intensity = L.candles * 3;
    if (this.poolMat) this.poolMat.opacity = 0.25 + L.candles * 0.45;
    this.potionMats?.forEach((m) => (m.emissiveIntensity = 0.5 + L.night * 1.4));
  }

  /** breath fire: a cone of sparks from the mouth, a flash of light */
  breathe(from, dir, power = 1) {
    for (let i = 0; i < 26 * power; i++) {
      const v = _v2.copy(dir).multiplyScalar(2.5 + Math.random() * 2.5).add(_v.set((Math.random() - 0.5) * 0.9, (Math.random() - 0.3) * 0.7, (Math.random() - 0.5) * 0.9));
      const hot = Math.random();
      this.sparks.spawn(from, v, { life: 0.45 + Math.random() * 0.4, size: 0.18 + Math.random() * 0.25, grow: 0.8, color: hot < 0.4 ? '#fff0a0' : hot < 0.8 ? '#ff9a2a' : '#ff4a10', alpha: 0.9, drag: 2.2, gravity: -1.5 });
    }
    // the flame burns out into curling smoke at its tip, and a few embers drift down and wink out
    for (let i = 0; i < 3 * power + 1; i++) {
      const p = _v.copy(from).addScaledVector(dir, 1.3 + Math.random() * 0.8);
      this.puffs.spawn(p, _v2.set((Math.random() - 0.5) * 0.4 + dir.x * 0.6, 0.5 + Math.random() * 0.4, (Math.random() - 0.5) * 0.4 + dir.z * 0.6), { life: 1.6 + Math.random(), size: 0.18, grow: 0.7, color: Math.random() < 0.5 ? '#5a524a' : '#7a7068', alpha: 0.32, drag: 0.9 });
    }
    for (let i = 0; i < 2; i++) {
      const p = _v.copy(from).addScaledVector(dir, 0.6 + Math.random());
      this.sparks.spawn(p, _v2.set((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.6, (Math.random() - 0.5) * 0.8), { life: 1.0 + Math.random() * 0.8, size: 0.05 + Math.random() * 0.03, grow: -0.02, color: '#ffb040', alpha: 1, drag: 1.2, gravity: 1.2 });
    }
    this.flash.position.copy(from).addScaledVector(dir, 0.8);
    this.flash.intensity = 6 * power;
    this.audio?.whoosh({ freq: 500, dur: 0.6, gain: 0.18 * power, type: 'lowpass' });
    haptic(12);
  }

  /** a real smoke ring: a soft torus that drifts out of Cinder's mouth, widens, wobbles and fades */
  smokeRing(from, dir) {
    if (!this.rings) {
      this.rings = [];
      const geo = new THREE.TorusGeometry(0.22, 0.07, 10, 32);
      for (let i = 0; i < 2; i++) {
        const u = { uA: { value: 0 }, uC: { value: new THREE.Color('#e0d6cc') } };
        const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false,
          vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
          fragmentShader: 'uniform float uA; uniform vec3 uC; varying vec3 vN; varying vec3 vV; void main(){ float f = abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uC * (0.7 + 0.3 * f), pow(f, 1.6) * uA); }' });
        const r = new THREE.Mesh(geo, m); r.visible = false; r.frustumCulled = false; this.root.add(r);
        this.rings.push({ r, u, age: 9, v: new THREE.Vector3(), q: new THREE.Quaternion() });
      }
    }
    const R = this.rings.find((x) => x.age > 3) || this.rings[0];
    this._candleGust = 1; // the puff of air makes the candles gutter
    R.age = 0; R.r.visible = true; R.r.position.copy(from).addScaledVector(dir, 0.3);
    R.v.copy(dir).setY(Math.max(dir.y, 0) * 0.5).normalize().multiplyScalar(0.8); R.v.y += 0.12;
    R.r.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _v.copy(R.v).normalize()); R.q.copy(R.r.quaternion);
  }

  _updateRings(dt, t) {
    for (const R of this.rings || []) {
      if (R.age > 3) { R.r.visible = false; continue; }
      R.age += dt; const k = R.age / 3;
      R.v.multiplyScalar(Math.exp(-dt * 0.7)); R.v.y += dt * 0.06; // slows, then rises with the warm air
      R.r.position.addScaledVector(R.v, dt);
      const s = 0.8 + k * 2.2; R.r.scale.set(s * (1 + Math.sin(t * 3.1) * 0.05), s * (1 + Math.cos(t * 2.7) * 0.05), s);
      R.r.quaternion.copy(R.q); R.r.rotateX(Math.sin(R.age * 1.7) * 0.15 + k * 0.4);
      R.u.uA.value = Math.min(1, R.age * 6) * (1 - k) * (1 - k) * 0.8;
    }
  }

  smoke(from, n = 2) {
    for (let i = 0; i < n; i++) this.puffs.spawn(from, _v.set((Math.random() - 0.5) * 0.15, 0.35 + Math.random() * 0.2, (Math.random() - 0.5) * 0.15), { life: 2.2, size: 0.12, grow: 0.35, color: '#9a928a', alpha: 0.35, drag: 0.6 });
  }

  relight() { this.fire = 1; for (let i = 0; i < 30; i++) this.sparks.spawn(this.firePos, _v.set((Math.random() - 0.5) * 2, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 1), { life: 1.2, size: 0.1, color: '#ffc060', alpha: 1, drag: 0.8 }); }

  /* -------------------------------------------------------------- toys & items */
  _updateYarn(dt) {
    const Y = this.yarn, n = this.nav;
    if (!Y.mesh || !n) return;
    Y.vel.y -= 9.8 * dt; Y.pos.addScaledVector(Y.vel, dt);
    const gy = this.floorY + Y.r;
    if (Y.pos.y < gy) { Y.pos.y = gy; Y.vel.y = Y.vel.y < -1 ? -Y.vel.y * 0.35 : 0; Y.vel.x *= Math.exp(-dt * 1.6); Y.vel.z *= Math.exp(-dt * 1.6); }
    const b = n.bounds;
    if (Y.pos.x < b.minX - 0.4 || Y.pos.x > b.maxX + 0.4) { Y.vel.x *= -0.5; Y.pos.x = THREE.MathUtils.clamp(Y.pos.x, b.minX - 0.4, b.maxX + 0.4); }
    if (Y.pos.z < b.minZ || Y.pos.z > -0.5) { Y.vel.z *= -0.5; Y.pos.z = THREE.MathUtils.clamp(Y.pos.z, b.minZ, -0.5); }
    for (const o of n.obstacles) {
      const dx = Y.pos.x - o.x, dz = Y.pos.z - o.z, d = Math.hypot(dx, dz), r = o.r * 0.85 + Y.r;
      if (d < r && d > 1e-4) { Y.pos.x = o.x + dx / d * r; Y.pos.z = o.z + dz / d * r; const vn = (Y.vel.x * dx + Y.vel.z * dz) / d; if (vn < 0) { Y.vel.x -= 1.5 * vn * dx / d; Y.vel.z -= 1.5 * vn * dz / d; } }
    }
    const sp = Math.hypot(Y.vel.x, Y.vel.z);
    if (sp > 0.01) Y.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(_v.set(Y.vel.z, 0, -Y.vel.x).normalize(), sp * dt / Y.r));
    Y.mesh.position.copy(Y.pos);
    this._updateStrand(dt);
  }

  /** a loose end of yarn: unwound from the ball's surface, it trails and drags across the floor as the ball rolls */
  _updateStrand(dt) {
    const Y = this.yarn;
    if (!Y.strand) {
      const N = 10, mat = new THREE.MeshStandardMaterial({ color: '#9a3424', roughness: 0.9 });
      Y.strand = { N, seg: 0.13, pts: Array.from({ length: N }, () => Y.pos.clone()), prev: Array.from({ length: N }, () => Y.pos.clone()), anchor: new THREE.Vector3(0.2, -0.6, 0.77).normalize().multiplyScalar(Y.r * 0.97) };
      Y.strand.tube = new TubeChain(N, { radial: 5, radius: () => 0.022, material: mat, smooth: 2 });
      Y.strand.tube.mesh.castShadow = true; Y.strand.tube.mesh.frustumCulled = false;
      this.root.add(Y.strand.tube.mesh);
    }
    const S = Y.strand, f = this.floorY + 0.03, h = Math.min(dt, 1 / 30);
    S.pts[0].copy(S.anchor).applyQuaternion(Y.mesh.quaternion).add(Y.pos);
    for (let i = 1; i < S.N; i++) { /* verlet: keep momentum, fall, rest on the floor with friction */
      const p = S.pts[i], q = S.prev[i], vx = (p.x - q.x) * 0.9, vy = (p.y - q.y) * 0.98, vz = (p.z - q.z) * 0.9;
      q.copy(p); p.x += vx; p.y += vy - 9.8 * h * h; p.z += vz;
      if (p.y < f) { p.y = f; q.x = p.x - vx * 0.5; q.z = p.z - vz * 0.5; }
    }
    for (let it = 0; it < 3; it++) for (let i = 1; i < S.N; i++) {
      const a = S.pts[i - 1], b = S.pts[i], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-4, k = (d - S.seg) / d;
      if (i === 1) { b.x -= dx * k; b.y -= dy * k; b.z -= dz * k; } else { b.x -= dx * k * 0.5; b.y -= dy * k * 0.5; b.z -= dz * k * 0.5; a.x += dx * k * 0.5; a.y += dy * k * 0.5; a.z += dz * k * 0.5; }
      /* the strand can't pass through the ball */
      const ox = b.x - Y.pos.x, oy = b.y - Y.pos.y, oz = b.z - Y.pos.z, od = Math.hypot(ox, oy, oz);
      if (od < Y.r + 0.03 && od > 1e-4) { const m = (Y.r + 0.03) / od; b.set(Y.pos.x + ox * m, Y.pos.y + oy * m, Y.pos.z + oz * m); }
      if (b.y < f) b.y = f;
    }
    S.tube.update(S.pts);
  }
  collide(dt) { const d = this.dragon; if (d) bumpBall(d, this.yarn, { len: 0.85, r: 0.3, floorY: this.floorY, onFloor: d.alt < 0.1, dt }); }
  kickYarn(dir, power) { const Y = this.yarn; Y.vel.x += dir.x * power; Y.vel.z += dir.z * power; Y.vel.y += power * 0.4; this.audio?.tap(260); }

  /** drop something from the top: a gem/coin (shiny) or a chili (treat) */
  dropItem(kind, x, z) {
    if (this.items.length >= 4) { this.engine.ui?.toast(`${this.dragon.name} is busy with all that already`); return; }
    if (x === undefined) { x = (Math.random() - 0.5) * this.W * 0.6; z = -2.5 - Math.random() * 4.5; }
    let mesh;
    if (kind === 'chili') {
      mesh = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.26, 4, 10), new THREE.MeshStandardMaterial({ color: '#e0281a', roughness: 0.3 }));
      body.rotation.z = 0.3;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.1, 6), new THREE.MeshStandardMaterial({ color: '#3a8a2a' })); stem.position.set(-0.05, 0.2, 0);
      mesh.add(body, stem);
    } else {
      const m = this.gemMats[Math.floor(Math.random() * this.gemMats.length)];
      mesh = new THREE.Mesh(gemGeometry(0.15), Math.random() < 0.4 ? this.goldMat : m);
    }
    mesh.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const it = { kind, food: kind === 'chili', mesh, pos: new THREE.Vector3(x, this.H / 2 - 0.6, z), vel: new THREE.Vector3(0, 0, 0), landed: false, held: false, spin: (Math.random() - 0.5) * 8 };
    mesh.position.copy(it.pos);
    this.root.add(mesh);
    this.items.push(it);
    this.sparks.spawn(it.pos, _v.set(0, -0.5, 0), { life: 0.8, size: 0.3, color: kind === 'chili' ? '#ff6a3a' : '#ffe08a', alpha: 0.6 });
    this.audio?.chime({ gain: 0.03 });
    haptic(6);
  }

  _updateItems(dt) {
    for (const it of this.items) {
      if (it.held) continue;
      if (!it.landed) {
        it.vel.y -= 9.8 * dt; it.pos.addScaledVector(it.vel, dt);
        it.mesh.rotation.y += it.spin * dt; it.mesh.rotation.x += it.spin * 0.5 * dt;
        if (it.pos.y < this.floorY + 0.12) {
          it.pos.y = this.floorY + 0.12;
          if (it.vel.y < -2) { it.vel.y *= -0.35; it.vel.x = (Math.random() - 0.5) * 1.2; it.vel.z = (Math.random() - 0.5) * 1.2; this.audio?.tap(it.kind === 'chili' ? 200 : 900); }
          else { it.landed = true; it.mesh.rotation.set(it.kind === 'chili' ? Math.PI / 2 : 0.3, it.mesh.rotation.y, 0); }
        }
        it.mesh.position.copy(it.pos);
      } else if (it.kind !== 'chili') it.mesh.rotation.y += dt * 0.8; // gems glint as they turn
    }
  }

  removeItem(it) {
    it.mesh.parent?.remove(it.mesh);
    it.mesh.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
    this.items = this.items.filter((x) => x !== it);
  }

  addToHoard() { this.hoardCount++; this._rebuildPile(); this.save(); }

  onFeed(x, z) { this.dropItem('chili', x, z); }

  handleTap(info) {
    const ray = info.ray;
    const c = this.creatureAtRay(ray, 1.0);
    if (c) { c.onPoked(); haptic(10); return true; }
    const mo = this.mouse;
    if (mo && this.rayDist(ray, mo.state === 'in' ? mo.door : mo.M.position) < 0.5) { // knock at the mouse hole, or shoo it home
      if (mo.state === 'in') mo.wait = Math.min(mo.wait, 0.5); else { mo.state = 'flee'; this.audio?.voice?.({ base: 2400, slide: 1.4, dur: 0.08, gain: 0.02, type: 'sine' }); }
      haptic(5); return true;
    }
    if (this.rayDist(ray, this.yarn.pos) < this.yarn.r + 0.35) { this.kickYarn(_v.copy(ray.dir).setY(0).normalize(), 3); this.dragon?.notice(this.yarn.pos, 'yarn'); return true; }
    // the fireplace: poke the fire
    if (this.rayDist(ray, this.firePos) < 1.2) {
      this.fire = Math.min(1, this.fire + 0.08);
      for (let i = 0; i < 20; i++) this.sparks.spawn(this.firePos, _v.set((Math.random() - 0.5) * 1.5, 1 + Math.random() * 2, 0.3), { life: 1.2, size: 0.07, color: '#ffb050', alpha: 1, drag: 0.6 });
      this.audio?.crackle({ gain: 0.3 });
      haptic(8);
      return true;
    }
    if (info.ndc.y > 0.8) {
      const p = this.pointAtDepth(ray, -2.5 - Math.random() * 4);
      this.dropItem('gem', THREE.MathUtils.clamp(p.x, -this.W / 2 + 0.8, this.W / 2 - 0.8), p.z);
      return true;
    }
    return false;
  }
}

let _sky = null;
function windowSkyTexture() {
  if (_sky) return _sky;
  const c = canvas(128, 128), g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 128); grd.addColorStop(0, '#ffffff'); grd.addColorStop(1, '#b8c8d8');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 30; i++) { g.beginPath(); g.arc(Math.random() * 128, Math.random() * 60, 1 + Math.random() * 10, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(80,110,90,0.8)';
  for (let i = 0; i < 12; i++) { g.beginPath(); g.ellipse(Math.random() * 128, 110 + Math.random() * 18, 20, 12, 0, 0, 7); g.fill(); }
  _sky = toTex(c, { repeat: false });
  return _sky;
}
