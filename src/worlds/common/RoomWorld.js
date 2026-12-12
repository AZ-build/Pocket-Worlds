import * as THREE from 'three';
import { Persistence } from '../../core/Persistence.js';
import { haptic } from '../../core/haptics.js';
import { blendKeys, easeLighting, hourNow } from './lighting.js';
import { Glass } from './Glass.js';
import { makeSwayUniforms } from './sway.js';
import { Puffs } from './Particles.js';
import { fetchBody } from './SkinnedBody.js';
import { addDetail } from './detail.js';

const _v = new THREE.Vector3();

/**
 * RoomWorld — the shared shell for every "land" world (jungle, den, grotto,
 * terrarium). It owns the boring-but-important parts so each world file can
 * be about its place and its creatures:
 *   lights + time-of-day blending, shadows, a reflection environment,
 *   the glass pane, foliage wind, small particles, saving, picking,
 *   tap / drag / long-press plumbing, and clean disposal when you leave.
 *
 * A world subclass fills in:
 *   setup()                       once, after attach
 *   build(W, H, group)            the room for this window size (rebuilt on resize)
 *   spawn(saved)                  creatures, first time only
 *   tick(dt, t)                   per-frame world logic
 *   applyLighting(L)              push blended lighting values into materials
 *   handleTap(info) → bool        world-specific taps (objects); default = glass tap
 *   onFeed(x, z)                  the treat button / tap the top
 */
export class RoomWorld {
  constructor(config) {
    this.config = config;
    this.id = config.id;
    this.D = config.depth;
    this.lightMode = 'auto';
    this.creatures = [];
    this.finger = { active: false, pos: new THREE.Vector3(), ndc: new THREE.Vector2(), lastRipple: 0, since: 0 };
    this.sway = makeSwayUniforms();
    this.push = { pos: new THREE.Vector3(0, -99, 0), strength: 0 };
    this.saveTimer = 0;
    this.time = 0;
    this.night = 0;
  }

  /** fetch anything the world needs before it is built (creature bodies) */
  preload() { return Promise.all((this.config.bodies || []).map((u) => fetchBody(u).catch(() => null))); }

  /* ---------------------------------------------------------------- setup */
  attach(engine) {
    this.engine = engine;
    const scene = (this.scene = engine.scene);
    scene.background = new THREE.Color(this.config.background || '#101010');
    this.root = new THREE.Group();
    scene.add(this.root);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#444444', 1);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.fill = new THREE.DirectionalLight('#ffffff', 0.3);
    this.fill.position.set(0, 3, 30);
    scene.add(this.hemi, this.sun, this.sun.target, this.fill);
    if (this.config.fog) scene.fog = new THREE.Fog(this.config.fog, engine.view.eyeDistance, engine.view.eyeDistance + this.D * this.config.fogFar);

    // this world's camera look (see core/PostFX.js)
    const gr = this.config.grade, G = engine.grade;
    if (gr && G) {
      for (const [k, v] of Object.entries(gr)) {
        if (k === 'dof') Object.assign(G.dof, v);
        else if (G[k]?.isColor) Array.isArray(v) ? G[k].setRGB(...v) : G[k].set(v);
        else G[k] = v;
      }
    }
    this.glass = new Glass(this.config.glass || {});
    this.puffs = new Puffs(260);
    this.sparks = new Puffs(200, { additive: true });
    scene.add(this.glass.mesh, this.puffs.mesh, this.sparks.mesh);

    if (this.config.env) this._buildEnv(this.config.env);
    this.lighting = blendKeys(this.config.lighting, this._hour());
    this.lightTarget = blendKeys(this.config.lighting, this._hour());
    this.setup();
  }

  _buildEnv({ top, mid, bottom, sun = '#ffffff', sunDir = [0.3, 1, 0.4], sunPower = 3 }) {
    const envScene = new THREE.Scene();
    const c = (h) => new THREE.Color(h);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uTop: { value: c(top) }, uMid: { value: c(mid) }, uBot: { value: c(bottom) }, uSun: { value: c(sun).multiplyScalar(sunPower) }, uDir: { value: new THREE.Vector3(...sunDir).normalize() } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 uTop, uMid, uBot, uSun, uDir; varying vec3 vP; void main(){
        float y = vP.y; vec3 col = y > 0.0 ? mix(uMid, uTop, pow(y, 0.7)) : mix(uMid, uBot, pow(-y, 0.6));
        col += uSun * pow(max(dot(vP, uDir), 0.0), 48.0); gl_FragColor = vec4(col, 1.0); }`,
    });
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
    const pmrem = new THREE.PMREMGenerator(this.engine.renderer);
    this.envRT = pmrem.fromScene(envScene, 0.03);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();
    mat.dispose();
  }

  /* ---------------------------------------------------------------- layout */
  onResize(W, H) {
    if (this._lastW && Math.abs(this._lastW - W) < 0.02 && this._lastH === H) return;
    // phones fire many resizes (toolbars sliding in and out); rebuilding the room is heavy,
    // so the first build happens now and later ones wait until the size settles
    clearTimeout(this._resizeT);
    if (this.layout) { this._resizeT = setTimeout(() => this._rebuild(W, H), 400); return; }
    this._rebuild(W, H);
  }

  _rebuild(W, H) {
    if (this.disposed) return;
    this._lastW = W; this._lastH = H;
    this.W = W; this.H = H;
    if (this.layout) {
      this.root.remove(this.layout);
      const mats = new Set();
      this.layout.traverse((o) => {
        if (o.isMesh || o.isPoints || o.isInstancedMesh || o.isLine) {
          o.geometry?.dispose();
          for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (m) mats.add(m);
        }
        if (o.isLight && o.shadow?.map) { o.shadow.map.dispose(); o.shadow.map = null; }
      });
      for (const m of mats) {
        for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
        m.dispose();
      }
    }
    this.layout = new THREE.Group();
    this.root.add(this.layout);
    this.glass.resize(W, H);
    this.bounds = { minX: -W / 2 + 0.6, maxX: W / 2 - 0.6, minZ: -this.D + 0.6, maxZ: -0.7, floor: -H / 2, ceil: H / 2 };
    this.build(W, H, this.layout);
    // fine grain on the big surfaces so they stay crisp up close (see detail.js)
    if (this.engine?.qualityName !== 'low') for (const m of [...(this.wallMats || []), ...(this.detailMats || [])]) addDetail(m, m.userData.detailOpts);

    const s = this.sun;
    const ext = Math.max(W, this.D, H) * 0.75 + 2;
    const sc = s.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 0.5; sc.far = 80;
    sc.updateProjectionMatrix();
    this._applyShadowSize();
    this.layout.traverse((o) => { if (o.isMesh) o.receiveShadow = o.userData.noShadow !== true; });

    if (!this._spawned) {
      this._spawned = true;
      const saved = Persistence.loadWorld(this.id);
      const ok = saved && saved.v === this.config.saveVersion;
      this.spawn(ok ? saved : null);
      if (ok) this._welcomeBack(saved);
    } else this.relayout?.();
    this.engine.renderer.shadowMap.needsUpdate = true;
  }

  _welcomeBack(saved) {
    const away = (Date.now() - (saved.savedAt || Date.now())) / 1000;
    if (away <= 0) return;
    for (const c of this.creatures) {
      c.hunger = Math.min(0.85, (c.hunger || 0) + away / (4 * 3600));
      if (away > 1800) c.energy = 1;
    }
    if (away > 2 * 3600 && this.creatures.length) {
      const fav = this.creatures.slice().sort((a, b) => (b.trust || 0) - (a.trust || 0))[0];
      setTimeout(() => { fav.greet?.(); this.engine.ui?.toast(`${fav.name} noticed you’re back`); }, 2500);
    }
  }

  /* ---------------------------------------------------------------- lighting */
  _hour() { return this.lightMode === 'auto' ? hourNow() : this.config.fixedHours[this.lightMode]; }
  setLighting(mode) { this.lightMode = mode; this._lightCheck = 0; if (this.time < 3) this._lightInit = false; }

  _updateLighting(dt) {
    if (!this._lightCheck || this.time > this._lightCheck) {
      this.lightTarget = blendKeys(this.config.lighting, this._hour());
      this._lightCheck = this.time + 20;
    }
    const k = this._lightInit ? 1 - Math.exp(-dt * 0.8) : 1;
    this._lightInit = true;
    const L = this.lighting;
    easeLighting(L, this.lightTarget, k);
    if (L.sun) this.sun.color.copy(L.sun);
    if (L.sunI !== undefined) this.sun.intensity = L.sunI;
    if (L.sky) this.hemi.color.copy(L.sky);
    if (L.ground) this.hemi.groundColor.copy(L.ground);
    if (L.hemiI !== undefined) this.hemi.intensity = L.hemiI;
    if (L.fill !== undefined) this.fill.intensity = L.fill;
    if (L.bg) this.scene.background.copy(L.bg);
    if (L.fog && this.scene.fog) this.scene.fog.color.copy(L.fog);
    if (L.exposure !== undefined) this.engine.renderer.toneMappingExposure = L.exposure;
    if (L.env !== undefined) this.scene.environmentIntensity = L.env;
    if (L.bloom !== undefined && this.engine.bloom) this.engine.bloom.strength = L.bloom;
    this.night = L.night ?? 0;
    this.applyLighting(L);
  }

  /* ---------------------------------------------------------------- frame */
  update(dt, t) {
    this.time = t;
    this._updateLighting(dt);
    this.sway.uTime.value = t;
    if (this.finger.active) { this.finger.since += dt; this.push.pos.copy(this.finger.pos); this.push.strength = Math.min(1, this.push.strength + dt * 3); }
    else this.push.strength = Math.max(0, this.push.strength - dt * 0.8);
    this.sway.uPushPos.value.copy(this.push.pos);
    this.sway.uPushStrength.value = this.push.strength;
    const j = this.engine.motion.jolt;
    this.sway.uGust.value = Math.max(0, Math.sin(t * 0.21) * Math.sin(t * 0.13)) * 1.2 + Math.abs(j.x) * 2;

    const shake = this.engine.motion.angularSpeed;
    if (shake > 5 && t > (this._lastShake || 0) + 1.5) { this._lastShake = t; this.onShake?.(); for (const c of this.creatures) c.onTap?.(new THREE.Vector3(0, 0, -this.D * 0.4), 0.6); }

    this.tick(dt, t);
    for (const c of this.creatures) c.update(dt, t);
    this.collide?.(dt);
    this._contactShadows();
    this.puffs.update(dt);
    this.sparks.update(dt);
    this.glass.update(t, this.engine.motion.offset, dt);
    this.saveTimer += dt;
    if (this.saveTimer > 15) { this.saveTimer = 0; this.save(); }
  }

  /** soft ambient-occlusion pools under each creature: cheap, and grounds them far better than the shadow map alone */
  _contactShadows() {
    if (!this._aoTex) {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      rg.addColorStop(0, 'rgba(0,0,0,0.75)'); rg.addColorStop(0.45, 'rgba(0,0,0,0.38)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
      this._aoTex = new THREE.CanvasTexture(c);
    }
    for (const c of this.creatures || []) {
      const grp = c.rig?.group; if (!grp) continue;
      if (!c._ao) {
        c._ao = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this._aoTex, transparent: true, depthWrite: false, opacity: 0.8, toneMapped: false, fog: false }));
        c._ao.rotation.x = -Math.PI / 2; c._ao.renderOrder = 1; c._ao.userData.noShadow = true;
        this.root.add(c._ao);
      }
      const surf = c.surface, up = c.alt ?? 0;
      const grounded = surf === undefined || surf === 'floor' || surf === 'deck' || surf === 'stump';
      const k = grounded ? Math.max(0, 1 - up / 1.2) : 0;
      c._ao.visible = k > 0.02 && grp.visible !== false;
      if (!c._ao.visible) continue;
      const sc = (c.rig.spec?.scale || 1) * (c.rig.spec?.bodyLen || 0.6);
      c._ao.position.set(grp.position.x, grp.position.y - up + 0.015, grp.position.z);
      c._ao.rotation.z = -grp.rotation.y;
      c._ao.scale.set(sc * 1.5 * (1 + up * 0.4), sc * 2.3 * (1 + up * 0.4), 1);
      c._ao.material.opacity = 0.75 * k;
    }
  }

  save() { Persistence.saveWorld(this.id, { v: this.config.saveVersion, creatures: this.creatures.map((c) => c.serialize()), extra: this.serializeExtra?.() }); }
  onVisibility(visible) { if (!visible) this.save(); }
  onQuality(q) { this._applyShadowSize(q); this.qualityChanged?.(q); }
  _applyShadowSize(q = this.engine.quality) {
    const size = q.shadowSize || 512;
    if (this.sun.shadow.mapSize.x !== size) { this.sun.shadow.mapSize.set(size, size); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
  }

  /* ---------------------------------------------------------------- helpers */
  pointAtDepth(ray, z) { const s = (z - ray.origin.z) / ray.dir.z; return ray.origin.clone().addScaledVector(ray.dir, s); }
  /** where a ray meets a horizontal plane (null if it doesn't, or it's outside the room) */
  hitY(ray, y) {
    if (Math.abs(ray.dir.y) < 1e-4) return null;
    const s = (y - ray.origin.y) / ray.dir.y;
    if (s <= 0) return null;
    const p = ray.origin.clone().addScaledVector(ray.dir, s);
    if (p.z > 0 || p.z < -this.D || Math.abs(p.x) > this.W / 2) return null;
    return p;
  }
  /** distance from a ray to a point (for tapping objects) */
  rayDist(ray, p) { _v.subVectors(p, ray.origin); const along = _v.dot(ray.dir); if (along < 0) return Infinity; return _v.addScaledVector(ray.dir, -along).length(); }

  creatureAtRay(ray, slack = 1.2) {
    let best = null, bd = Infinity;
    for (const c of this.creatures) {
      const p = c.pickCenter();
      _v.subVectors(p, ray.origin);
      const along = _v.dot(ray.dir);
      if (along < 0) continue;
      const perp = _v.addScaledVector(ray.dir, -along).length();
      if (perp < c.pickRadius * slack && along < bd) { bd = along; best = c; }
    }
    return best;
  }

  /* ---------------------------------------------------------------- interaction */
  onTap(info) {
    if (info.ndc.y < -0.9 && this.engine.ui?.revealUI()) return;
    if (this.engine.ui?.sheetOpen) return;
    this.wakeAudio();
    if (this.handleTap?.(info)) return;
    const gp = info.ray.glassPoint;
    this.glass.tap(gp.x, gp.y, this.time, 1);
    haptic(12);
    this.audio?.tap?.();
    const p = this.pointAtDepth(info.ray, -1.6);
    for (const c of this.creatures) c.onTap?.(p, 1);
    this.push.pos.copy(this.pointAtDepth(info.ray, -this.D * 0.4));
    this.push.strength = 0.8;
  }

  onDragStart(info) {
    if (this.engine.ui?.sheetOpen) return;
    this.finger.active = true; this.finger.since = 0;
    this.onDragMove(info);
    this.dragStarted?.(info);
  }
  onDragMove(info) {
    if (!this.finger.active) return;
    const p = this.pointAtDepth(info.ray, -(this.config.fingerDepth || 3.5));
    this.finger.pos.copy(p);
    this.finger.ndc.set(info.ndc.x, info.ndc.y);
    if (this.time - this.finger.lastRipple > 0.22) {
      this.finger.lastRipple = this.time;
      this.glass.tap(info.ray.glassPoint.x, info.ray.glassPoint.y, this.time, 0.25);
      if (this.glass.fogEnabled) this.glass.fogAt(info.ray.glassPoint.x, info.ray.glassPoint.y, 0.55, -1);
    }
    this.dragMoved?.(info);
  }
  onDragEnd() { this.finger.active = false; this.dragEnded?.(); }

  onLongPress(info) {
    const c = this.creatureAtRay(info.ray, 1.4);
    if (!c) return false;
    haptic(15);
    this._focus = c;
    c.onFocus?.();
    this.engine.ui?.showCreature(c.info());
    return true;
  }
  onCardClosed() { this._focus?.onUnfocus?.(); this._focus = null; }
  creatureInfo(c) { return c.info(); }
  renameCreature(id, name) { const c = this.creatures.find((x) => x.id === id); if (c && name) { c.name = name; this.save(); } }

  feed(x, z) { this.onFeed?.(x, z); }
  setSound(on) { this.audio?.setEnabled(on); if (on) this.audio?.wake(); }
  wakeAudio() { this.audio?.wake(); }

  resetWorld() {
    Persistence.clearWorld(this.id);
    for (const c of this.creatures) c.dispose?.();
    this.creatures = [];
    this.resetExtra?.();
    this.spawn(null);
    this.save();
  }

  /** leaving this world: stop sound, save. The switcher clears the scene. */
  dispose() {
    this.disposed = true;
    clearTimeout(this._resizeT);
    this.save();
    this.audio?.dispose?.();
    this.envRT?.dispose();
  }
}
