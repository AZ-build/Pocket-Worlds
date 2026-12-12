import * as THREE from 'three';
import { Persistence } from '../../core/Persistence.js';
import { haptic } from '../../core/haptics.js';
import { Caustics, waterUniforms } from './caustics.js';
import { makeSandHeight, buildSand, buildWalls, buildSurface, buildShafts, buildEdges } from './tank.js';
import { DECOR_BUILDERS, swayUniforms, getRockMaterial } from './decor.js';
import { FLORA_BUILDERS, addMoss } from './flora.js';

const BUILDERS = { ...DECOR_BUILDERS, ...FLORA_BUILDERS };
import { Bubbles, Motes, Food, GlassOverlay } from './particles.js';
import { FishModel } from './fish/FishModel.js';
import { SPECIES } from './fish/species.js';
import { preloadSculpts } from './fish/sculpts.js';
import { resolveOverlaps, resolveSurfaces, SurfaceField } from './fish/collide.js';
import { Fish, School, TRAIT_WORDS } from './fish/creatures.js';
import { AquariumAudio } from './audio.js';

const SAVE_VERSION = 1;
const _v = new THREE.Vector3();
const _c = new THREE.Color();

export class AquariumWorld {
  /** the sculpted fish meshes download while the loading card shows */
  preload() { return preloadSculpts(); }

  constructor(config) {
    this.config = config;
    this.id = config.id;
    this.D = config.depth;
    this.lightMode = 'auto';
    this.audio = new AquariumAudio();
    this.creatures = [];
    this.finger = { active: false, pos: new THREE.Vector3(), lastRipple: 0 };
    this.push = { pos: new THREE.Vector3(0, -99, 0), strength: 0 };
    this.saveTimer = 0;
  }

  /* ================================================================ setup */
  attach(engine) {
    this.engine = engine;
    const scene = (this.scene = engine.scene);
    scene.background = new THREE.Color('#06202b');
    this.root = new THREE.Group();
    scene.add(this.root);

    // lights
    this.hemi = new THREE.HemisphereLight('#bdf2ff', '#4a4430', 1.1);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff6e8', 2.8);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);
    // soft fill from the viewer's side so faces at the glass aren't black
    this.fill = new THREE.DirectionalLight('#9fe0ff', 0.35);
    this.fill.position.set(0, 2, 20);
    scene.add(this.fill);

    scene.fog = new THREE.Fog('#1f8aa6', engine.view.eyeDistance - 1, engine.view.eyeDistance + this.D * 3.4);
    this._buildEnvironment();

    this.caustics = new Caustics(engine.renderer, 512);
    waterUniforms.uCausticTex.value = this.caustics.texture;

    this.wallUniforms = { uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uLight: { value: 1 } };
    this.surfUniforms = { uColor: { value: new THREE.Color() }, uDeep: { value: new THREE.Color() }, uBright: { value: 1 }, uSky: { value: new THREE.Color() } };

    // the camera look for this world (shared PostFX, see core/PostFX.js)
    const g = engine.grade;
    g.contrast = 1.1; g.saturation = 1.18; g.vignette = 0.55; g.aberration = 0.005; g.grain = 0.01;
    g.vignetteColor.set('#02121c');
    g.lift.setRGB(0.0, 0.012, 0.02);
    g.gain.setRGB(1.03, 1.0, 0.96);   // a touch warm, like the mockups' sunlit water
    g.dof.focus = 2; g.dof.range = this.D * 0.75; g.dof.far = 10; g.dof.amount = 0.8;

    this.bubbles = new Bubbles(260);
    this.bubbles.onPop = (b) => this.audio.bubble(b.r);
    this.food = new Food(90);
    this.food.onEat = () => this.audio.bubble(0.04);
    this.glass = new GlassOverlay();
    scene.add(this.bubbles.mesh, this.food.mesh, this.glass.mesh);

    this.ctx = {
      time: 0, night: 0, bounds: {}, colliders: [], floorAt: () => 0,
      spots: { rest: [], peck: [], cave: [], home: {} }, food: this.food.items, finger: this.finger, fish: [],
    };

    this.lighting = this._blendLighting(this._hourNow());
    this.lightTarget = { ...this.lighting };
  }

  _buildEnvironment() {
    // tiny gradient "sky" seen from underwater → PMREM, gives fish and eyes real reflections
    const envScene = new THREE.Scene();
    const geo = new THREE.SphereGeometry(10, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP; void main(){
        float y = vP.y;
        vec3 top = vec3(1.4, 1.9, 2.0), mid = vec3(0.10, 0.45, 0.55), bot = vec3(0.22, 0.19, 0.13);
        vec3 c = y > 0.0 ? mix(mid, top, pow(y, 0.8)) : mix(mid, bot, pow(-y, 0.6));
        c += vec3(4.0, 3.8, 3.4) * pow(max(dot(vP, normalize(vec3(0.2, 1.0, 0.3))), 0.0), 64.0);
        gl_FragColor = vec4(c, 1.0); }`,
    });
    envScene.add(new THREE.Mesh(geo, mat));
    const pmrem = new THREE.PMREMGenerator(this.engine.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    this.scene.environmentIntensity = 0.6;
    pmrem.dispose();
  }

  /* ================================================================ layout (depends on screen aspect) */
  onResize(W, H) {
    if (this._lastW === W && this._lastH === H) return;
    this._lastW = W; this._lastH = H;
    this.W = W; this.H = H;
    const D = this.D;
    const sandHeight = (this.sandHeight = makeSandHeight(W, H, D));
    waterUniforms.uSurfaceY.value = H / 2;

    // tank shell
    if (this.shell) { this.root.remove(this.shell); this.shell.traverse((o) => { o.geometry?.dispose(); if (o.material && !o.material.userData.shared) o.material.dispose?.(); }); }
    const shell = (this.shell = new THREE.Group());
    shell.add(buildSand(W, H, D, sandHeight));
    shell.add(buildWalls(W, H, D, this.wallUniforms));
    shell.add(buildSurface(W, H, D, this.surfUniforms));
    this.shafts = buildShafts(W, H, D, 7);
    shell.add(this.shafts);
    this.edges = buildEdges(W, H, D);
    shell.add(this.edges);
    this.root.add(shell);

    if (this.motes) this.scene.remove(this.motes.points);
    this.motes = new Motes([200, 380, 600][this.engine.quality.detail] ?? 380, W, H, D);
    this.motes.uniforms.uSize.value = 46 * this.engine.renderer.getPixelRatio();
    this.scene.add(this.motes.points);

    this.glass.resize(W, H);

    // light & shadow camera fit the tank
    this.sun.position.set(W * 0.2, H / 2 + 14, -D * 0.35);
    this.sun.target.position.set(0, -H / 2, -D / 2);
    const sc = this.sun.shadow.camera;
    const ext = Math.max(W, D) * 0.75 + 2;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = H + 40;
    sc.updateProjectionMatrix();
    this._applyShadowSize();

    // swim volume
    const m = 0.9;
    Object.assign(this.ctx.bounds, { minX: -W / 2 + m, maxX: W / 2 - m, minY: -H / 2 + 1, maxY: H / 2 - 1.1, minZ: -D + m, maxZ: -1.0 });
    this.ctx.floorAt = sandHeight;

    this._placeDecor();
    if (!this.creatures.length) this._spawnCreatures();
    this.engine.renderer.shadowMap.needsUpdate = true;
  }

  _placeDecor() {
    const { W, D } = this;
    if (!this.decor) {
      this.decorGroup = new THREE.Group();
      this.root.add(this.decorGroup);
      this.decor = this.config.decor.filter((d) => d.type !== 'pebbles').map((d) => {
        const built = BUILDERS[d.type](d, this.engine.quality);
        if (d.moss) {
          // moss tufts on the upward faces of every rock in this piece
          let k = 0;
          built.object.traverse((m) => {
            if (m.isMesh && m.material === getRockMaterial()) m.add(addMoss(m.geometry, { seed: (d.seed || 1) * 7 + k++, density: d.moss, scale: d.mossScale || 1.25, max: [350, 800, 1400][this.engine.quality.detail] ?? 800 }));
          });
        }
        this.decorGroup.add(built.object);
        return { def: d, ...built };
      });
    }
    // pebbles are scattered in absolute coords → rebuilt per layout
    if (this.pebbles) { this.decorGroup.remove(this.pebbles.object); }
    const pd = this.config.decor.find((d) => d.type === 'pebbles');
    if (pd) { this.pebbles = DECOR_BUILDERS.pebbles(pd, { W, D, sandHeight: this.sandHeight }); this.decorGroup.add(this.pebbles.object); }

    const ctx = this.ctx;
    ctx.colliders.length = 0;
    const spots = (ctx.spots = { rest: [], peck: [], cave: [], home: {} });
    for (const d of this.decor) {
      const x = d.def.x * W, z = -d.def.z * D;
      const y = this.sandHeight(x, z) + (d.object.userData.lift || 0) - 0.05;
      d.object.position.set(x, y, z);
      if (d.def.type === 'bubbler') {
        const p = d.object.position.clone().add(new THREE.Vector3(0, 0.3, 0));
        if (!this.bubbler) this.bubbler = this.bubbles.addEmitter(p, 14, 0.1);
        else this.bubbler.pos.copy(p);
        this.bubblerPos = p;
      }
      const base = d.object.position;
      for (const c of d.colliders) ctx.colliders.push({ c: c.c.clone().add(base), r: c.r, decor: d });
      for (const [k, list] of Object.entries(d.spots || {})) {
        for (const s of list) {
          const w = s.clone().add(base);
          if (k === 'home') spots.home[d.def.id || 'home'] = w;
          else if (k === 'emit') continue;
          else (spots[k] || (spots[k] = [])).push(w);
        }
      }
    }
    if (!spots.rest.length) spots.rest.push(new THREE.Vector3(0, -this.H / 4, -D / 2));
    if (!spots.peck.length) spots.peck.push(new THREE.Vector3(0, -this.H / 4, -D / 2));
    // the real shapes of the hard decor, so fish never clip into stone or coral
    const SOLID = new Set(['rock', 'rockArch', 'staghorn', 'bushCoral', 'tableCoral', 'brainCoral', 'zoanthids']);
    ctx.surfaces = new SurfaceField(0.5);
    for (const d of this.decor) if (SOLID.has(d.def.type)) ctx.surfaces.addObject(d.object);
  }

  _spawnCreatures() {
    const saved = Persistence.loadWorld(this.id);
    const valid = saved && saved.v === SAVE_VERSION && Array.isArray(saved.creatures) && saved.creatures.length;
    const list = valid ? saved.creatures : this.config.roster.map((r, i) => ({ id: i + 1, species: r.species, name: r.name, count: r.count }));
    for (const s of list) this._addCreature(s, valid ? s : null);
    this.ctx.fish = this.creatures.filter((c) => c instanceof Fish);
    this._collectMovers();
    if (valid) this._welcomeBack(saved);
  }

  /** every individual body (schools contribute each member) for collisions */
  _collectMovers() {
    this.ctx.movers = this.creatures.flatMap((c) => (c instanceof School ? c.members : [c]));
  }

  _addCreature(def, saved) {
    const sp = SPECIES[def.species];
    const cfg = this.config.species[def.species];
    if (!sp || !cfg) return;
    if (cfg.school) {
      const n = def.count || 8;
      const models = Array.from({ length: n }, () => {
        const m = new FishModel(sp, { size: sp.size * (0.9 + Math.random() * 0.2) });
        this.root.add(m.group);
        return m;
      });
      this.creatures.push(new School({ id: def.id, name: def.name, speciesId: def.species, cfg, models, ctx: this.ctx, saved }));
    } else {
      const model = new FishModel(sp, { size: sp.size * (0.95 + Math.random() * 0.1) });
      this.root.add(model.group);
      this.creatures.push(new Fish({ id: def.id, name: def.name, speciesId: def.species, cfg, model, ctx: this.ctx, saved }));
    }
  }

  _welcomeBack(saved) {
    const away = (Date.now() - (saved.savedAt || Date.now())) / 1000;
    if (away <= 0) return;
    // time passes gently: hunger grows but never to a crisis, everyone rests
    for (const c of this.creatures) {
      c.hunger = Math.min(0.85, c.hunger + away / (4 * 3600));
      if ('energy' in c && away > 1800) c.energy = 1;
    }
    if (away > 2 * 3600) {
      const fav = this.ctx.fish.slice().sort((a, b) => b.familiarity + b.traits.curiosity - (a.familiarity + a.traits.curiosity))[0];
      if (fav) {
        setTimeout(() => {
          fav.startActivity('glass');
          this.engine.ui?.toast(`${fav.name} noticed you’re back`);
        }, 2500);
      }
    }
  }

  /* ================================================================ lighting */
  _hourNow() { const d = new Date(); return d.getHours() + d.getMinutes() / 60; }

  _blendLighting(h) {
    const ks = this.config.lighting;
    let i = 0;
    while (i < ks.length - 2 && h >= ks[i + 1].h) i++;
    const a = ks[i], b = ks[i + 1];
    const k = THREE.MathUtils.clamp((h - a.h) / (b.h - a.h || 1), 0, 1);
    const s = k * k * (3 - 2 * k);
    const out = {};
    for (const key of Object.keys(a)) {
      if (key === 'h' || key === 'name') continue;
      if (typeof a[key] === 'number') out[key] = a[key] + (b[key] - a[key]) * s;
      else out[key] = new THREE.Color(a[key]).lerp(new THREE.Color(b[key]), s);
    }
    return out;
  }

  setLighting(mode) { this.lightMode = mode; }

  _updateLighting(dt) {
    const h = this.lightMode === 'auto' ? this._hourNow() : this.config.fixedHours[this.lightMode];
    if (!this._lightCheck || this.ctx.time > this._lightCheck || this._lastMode !== this.lightMode) {
      this.lightTarget = this._blendLighting(h);
      this._lightCheck = this.ctx.time + 20;
      this._lastMode = this.lightMode;
    }
    const L = this.lighting, T = this.lightTarget;
    const k = this._lightInit ? 1 - Math.exp(-dt * 0.8) : 1; // gradual transitions (snap on first frame)
    this._lightInit = true;
    for (const key of Object.keys(T)) {
      if (typeof T[key] === 'number') L[key] += (T[key] - L[key]) * k;
      else L[key].lerp(T[key], k);
    }
    this.sun.color.copy(L.sun); this.sun.intensity = L.sunI;
    this.hemi.color.copy(L.sky); this.hemi.groundColor.copy(L.ground); this.hemi.intensity = L.hemiI;
    this.fill.intensity = 0.25 + L.hemiI * 0.15;
    this.scene.fog.color.copy(L.fog);
    this.scene.background.copy(L.fog);
    this.wallUniforms.uTop.value.copy(L.backTop); this.wallUniforms.uBot.value.copy(L.backBot); this.wallUniforms.uFog.value.copy(L.fog);
    this.wallUniforms.uLight.value = L.shafts;
    this.surfUniforms.uColor.value.copy(L.surface); this.surfUniforms.uDeep.value.copy(L.backTop).multiplyScalar(0.6); this.surfUniforms.uSky.value.copy(L.sky);
    this.surfUniforms.uBright.value = 0.4 + L.caustic * 0.6;
    if (this.shafts) { this.shafts.userData.uniforms.uI.value = L.shafts * 0.42; this.shafts.userData.uniforms.uColor.value.copy(L.surface); }
    waterUniforms.uCausticStrength.value = L.caustic * 1.2;
    waterUniforms.uCausticColor.value.copy(L.causticColor);
    waterUniforms.uRimColor.value.copy(L.backTop).multiplyScalar(0.55);
    swayUniforms.uGlow.value = L.glow;
    this.engine.renderer.toneMappingExposure = L.exposure;
    this.scene.environmentIntensity = 0.25 + L.hemiI * 0.35;
    if (this.motes) { this.motes.uniforms.uColor.value.copy(L.surface); this.motes.uniforms.uOpacity.value = 0.25 + L.caustic * 0.25; }
    this.bubbles.uniforms.uBright.value = 0.5 + L.hemiI * 0.45;
    this.bubbles.uniforms.uTint.value.copy(L.surface);
    if (this.edges) this.edges.userData.material.opacity = 0.1 + L.caustic * 0.14;
    if (this.engine.bloom) {
      this.engine.bloom.strength = 0.28 + L.glow * 0.35;
      // at night the fluorescent corals and polyps should glow, so lower the bloom threshold
      if (this.engine.post?.hdr) this.engine.bloom.threshold = 1.4 - L.glow * 0.85;
    }
    this.ctx.night = L.glow;
  }

  /* ================================================================ frame */
  update(dt, t) {
    const ctx = this.ctx;
    ctx.time = t;
    waterUniforms.uTime.value = t;
    this.caustics.update(t, this.engine.qualityName === 'low');
    this._updateLighting(dt);

    // plant / anemone disturbance from finger and taps
    if (this.finger.active) { this.push.pos.copy(this.finger.pos); this.push.strength = Math.min(1, this.push.strength + dt * 3); }
    else this.push.strength = Math.max(0, this.push.strength - dt * 0.8);
    swayUniforms.uPushPos.value.copy(this.push.pos);
    swayUniforms.uPushStrength.value = this.push.strength;
    // plants feel the wake of the five biggest fish
    const uf = swayUniforms.uFish.value;
    const fish = this.ctx.fish || [];
    for (let k = 0; k < uf.length; k++) {
      const f = fish[k];
      if (f) uf[k].set(f.pos.x, f.pos.y, f.pos.z, Math.min(1.2, f.speed * 0.35) * f.size * 0.6);
      else uf[k].set(0, -999, 0, 0);
    }
    const j = this.engine.motion.jolt;
    swayUniforms.uFlow.value.set(0.12 + Math.sin(t * 0.13) * 0.06 - j.x * 0.05, 0.04 + Math.sin(t * 0.09) * 0.04);

    // shaking the phone stirs things up (US-14)
    const shake = this.engine.motion.angularSpeed;
    if (shake > 5 && t > (this._lastShake || 0) + 1.5) {
      this._lastShake = t;
      this.bubbles.burst(new THREE.Vector3((Math.random() - 0.5) * this.W * 0.6, -this.H / 2 + 1, -this.D * 0.5), 14, 3);
      for (const c of this.creatures) c.onTap(new THREE.Vector3(0, 0, -this.D * 0.4), 0.5);
    }

    for (const c of this.creatures) c.update(dt);
    if (this.ctx.movers) { resolveOverlaps(this.ctx.movers, this.ctx.colliders); resolveSurfaces(this.ctx.movers, this.ctx.surfaces); }
    this.bubbles.update(dt, t, this.H / 2);
    this.food.update(dt, t, this.sandHeight, this.H / 2, { x: -j.x * 0.6 });

    // random little things so it never loops: a fish lets out a bubble now and then
    if (Math.random() < dt * 0.08 && ctx.fish.length) {
      const f = ctx.fish[Math.floor(Math.random() * ctx.fish.length)];
      _v.set(f.size * 0.5, 0.05, 0).applyQuaternion(f.model.group.quaternion).add(f.pos);
      this.bubbles.spawn(_v, 0.04 + Math.random() * 0.04, 0.02);
    }

    this.glass.uniforms.uTime.value = t;
    this.glass.uniforms.uVignette.value = this.engine.post ? 0.12 : 0.55;
    this.glass.uniforms.uEye.value.set(this.engine.motion.offset.x, this.engine.motion.offset.y);

    this.saveTimer += dt;
    if (this.saveTimer > 15) { this.saveTimer = 0; this.save(); }
  }

  save() {
    Persistence.saveWorld(this.id, { v: SAVE_VERSION, creatures: this.creatures.map((c) => c.serialize()) });
  }

  onVisibility(visible) { if (!visible) this.save(); }

  onQuality(q) { this._applyShadowSize(q); }
  _applyShadowSize(q = this.engine.quality) {
    if (!this.sun) return;
    const size = q.shadowSize || 512;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    }
  }

  /* ================================================================ interaction */
  _pointAtDepth(ray, z) {
    const s = (z - ray.origin.z) / ray.dir.z;
    return ray.origin.clone().addScaledVector(ray.dir, s);
  }

  _surfaceHit(ray) {
    if (ray.dir.y <= 0) return null;
    const s = (this.H / 2 - ray.origin.y) / ray.dir.y;
    const p = ray.origin.clone().addScaledVector(ray.dir, s);
    if (p.z < 0 && p.z > -this.D && Math.abs(p.x) < this.W / 2) return p;
    return null;
  }

  _creatureAtRay(ray, slack = 1.0) {
    let best = null, bd = Infinity;
    const test = (c, pos, size) => {
      _v.subVectors(pos, ray.origin);
      const along = _v.dot(ray.dir);
      if (along < 0) return;
      const perp = _v.addScaledVector(ray.dir, -along).length();
      const r = size * 0.7 * slack + 0.3;
      if (perp < r && along < bd) { bd = along; best = c; }
    };
    for (const c of this.creatures) {
      if (c instanceof School) c.members.forEach((m) => test(c, m.pos, m.size * 1.6));
      else test(c, c.pos, c.size);
    }
    return best;
  }

  onTap(info) {
    const t = this.ctx.time;
    if (info.ndc.y < -0.9 && this.engine.ui?.revealUI()) return;
    if (this.engine.ui?.sheetOpen) return;
    const ray = info.ray;
    const gp = ray.glassPoint;
    this.audio.wake();

    // bubbler: tap it for a burst
    if (this.bubblerPos) {
      _v.subVectors(this.bubblerPos, ray.origin);
      const along = _v.dot(ray.dir);
      const perp = _v.addScaledVector(ray.dir, -along).length();
      if (perp < 0.9) { this.bubbles.burst(this.bubblerPos, 40, 0.5); this.audio.bubble(0.05); haptic(8); return; }
    }

    // the water surface (or the top strip of the screen) → feed
    const sh = this._surfaceHit(ray);
    if (sh || info.ndc.y > 0.84) {
      const p = sh || this._pointAtDepth(ray, -this.D * 0.35);
      this.feed(p.x, sh ? p.z : -this.D * (0.15 + Math.random() * 0.3));
      return;
    }

    // tap the glass
    this.glass.tap(gp.x, gp.y, t, 1);
    haptic(12);
    this.audio.tap(1);
    const p = this._pointAtDepth(ray, -1.6);
    for (const c of this.creatures) c.onTap(p, 1);
    this.push.pos.copy(this._pointAtDepth(ray, -this.D * 0.5));
    this.push.strength = 0.8;
  }

  onDragStart(info) {
    if (this.engine.ui?.sheetOpen) return;
    this.finger.active = true;
    this.onDragMove(info);
  }

  onDragMove(info) {
    if (!this.finger.active) return;
    const p = this._pointAtDepth(info.ray, -4.2);
    const b = this.ctx.bounds;
    p.x = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
    p.y = THREE.MathUtils.clamp(p.y, Math.max(b.minY, this.sandHeight(p.x, p.z) + 1.2), b.maxY);
    this.finger.pos.copy(p);
    const t = this.ctx.time;
    if (t - this.finger.lastRipple > 0.22) {
      this.finger.lastRipple = t;
      this.glass.tap(info.ray.glassPoint.x, info.ray.glassPoint.y, t, 0.28);
    }
  }

  onDragEnd() { this.finger.active = false; }

  onLongPress(info) {
    const c = this._creatureAtRay(info.ray, 1.3);
    if (!c) return false;
    haptic(15);
    this._focus = c;
    if (c instanceof Fish) { c.startActivity('glass'); c.activity.until += 20; c.activity.target.x = THREE.MathUtils.clamp(c.pos.x, this.ctx.bounds.minX, this.ctx.bounds.maxX); }
    this.engine.ui?.showCreature(this.creatureInfo(c));
    return true;
  }

  onCardClosed() { if (this._focus instanceof Fish && this._focus.activity?.type === 'glass') this._focus.activity.until = this.ctx.time + 2; this._focus = null; }

  creatureInfo(c) {
    const words = [];
    for (const [k, [lo, hi]] of Object.entries(TRAIT_WORDS)) {
      const v = k === 'boldness' && c.boldness !== undefined ? c.boldness : c.traits[k];
      if (v >= 0.62) words.push(hi); else if (v <= 0.38) words.push(lo);
    }
    if (!words.length) words.push('Easygoing');
    const label = this.config.species[c.speciesId].label;
    return {
      id: c.id, name: c.name,
      species: c instanceof School ? `${c.members.length} ${label}s, a little school` : label,
      traits: words.slice(0, 4),
      meters: [
        { label: 'Full', value: 1 - c.hunger },
        ...(c.energy !== undefined ? [{ label: 'Energy', value: c.energy }] : []),
        { label: 'Trust', value: Math.max(0.03, c.familiarity) },
      ],
      mood: c.mood(),
    };
  }

  renameCreature(id, name) {
    const c = this.creatures.find((x) => x.id === id);
    if (c && name) { c.name = name; this.save(); }
  }

  feed(x, z) {
    const W = this.W, D = this.D;
    if (x === undefined) { x = (Math.random() - 0.5) * W * 0.5; z = -D * (0.15 + Math.random() * 0.35); }
    this.food.drop(x, z, this.H / 2, 9 + Math.floor(Math.random() * 5));
    this.audio.sprinkle();
    haptic(6);
  }

  setSound(on) { this.audio.setEnabled(on); if (on) this.audio.wake(); }
  wakeAudio() { this.audio.wake(); }

  resetWorld() {
    Persistence.clearWorld(this.id);
    for (const c of this.creatures) {
      const models = c instanceof School ? c.members.map((m) => m.model) : [c.model];
      models.forEach((m) => { this.root.remove(m.group); m.dispose(); });
    }
    this.creatures = [];
    this._spawnCreatures();
    this.save();
  }
}
