import * as THREE from 'three';
import { PostFX, DEFAULT_GRADE } from './PostFX.js';
import { WindowCamera } from './WindowCamera.js';
import { DeviceMotion } from './DeviceMotion.js';
import { Input } from './Input.js';

/**
 * Engine — world-agnostic runtime. Owns the renderer, the window camera,
 * device motion, input, the frame loop and quality scaling. A World plugs in
 * via a small interface (see worlds/World.js) and never touches these
 * internals directly.
 */

export const QUALITY = {
  // post: HDR pipeline with bloom + grade · dof: depth of field · msaa: samples in the HDR target
  low: { dpr: 1.0, bloom: false, post: false, dof: false, msaa: 0, shadows: false, shadowSize: 0, detail: 0 },
  medium: { dpr: 1.5, bloom: true, post: true, dof: false, msaa: 2, shadows: true, shadowSize: 1024, detail: 1 },
  high: { dpr: 2.0, bloom: true, post: true, dof: true, msaa: 4, shadows: true, shadowSize: 2048, detail: 2 },
};

export class Engine {
  constructor(canvas, settings) {
    this.canvas = canvas;
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.view = new WindowCamera({ height: 16, eyeDistance: 34 });
    this.motion = new DeviceMotion();
    this.motion.sensitivity = settings.sensitivity ?? 1.35;
    this.input = new Input(canvas, this);
    this._last = performance.now();
    this.time = 0;
    this.world = null;
    this.running = true;
    this.frameTimes = [];
    this.autoQuality = settings.quality === 'auto';
    this.qualityName = this.autoQuality ? this._guessQuality() : settings.quality;
    this._fpsLow = 0;

    this.post = null;
    // the shared "camera look"; worlds tweak it (see PostFX.js), survives quality changes
    this.grade = cloneGrade(DEFAULT_GRADE);
    this._applyQuality();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.running = !document.hidden;
      if (this.running) { this._last = performance.now(); this._loop(); }
      this.world?.onVisibility?.(this.running);
    });
    this.resize();
  }

  _guessQuality() {
    const mem = navigator.deviceMemory || 4;
    const cores = navigator.hardwareConcurrency || 4;
    const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    if (!mobile) return 'high';
    if (mem <= 2 || cores <= 4) return 'medium';
    return 'high';
  }

  get quality() { return QUALITY[this.qualityName]; }

  setQuality(name) {
    this.autoQuality = name === 'auto';
    this.qualityName = this.autoQuality ? this._guessQuality() : name;
    this._applyQuality();
  }

  _applyQuality() {
    const q = this.quality;
    const dpr = Math.min(window.devicePixelRatio || 1, q.dpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = q.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    this.world?.onQuality?.(q, this.qualityName);
    this._buildComposer();
    this.resize();
  }

  _buildComposer() {
    const q = this.quality;
    const strength = this.bloom?.strength;
    if (this.post) { this.post.dispose(); this.post = null; }
    this.bloom = null;
    if (!q.post) return;
    try {
      this.post = new PostFX(this.renderer, { msaa: q.msaa, dof: q.dof, bloom: q.bloom });
      this.post.grade = this.grade;
      this.bloom = this.post.bloom; // worlds may set engine.bloom.strength / radius / threshold
      if (this.bloom && strength !== undefined) this.bloom.strength = strength;
    } catch (e) {
      console.warn('[PocketWorlds] post-processing unavailable', e);
      this.post = null;
    }
  }

  /** kept for older world code: the post chain used to be an EffectComposer */
  get composer() { return this.post; }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.view.setAspect(w / h);
    this.view.update();
    this.post?.setSize(w, h, this.renderer.getPixelRatio());
    this.world?.onResize?.(this.view.windowWidth, this.view.windowHeight);
  }

  /** back to the default camera look (used when switching worlds) */
  resetGrade() {
    const d = cloneGrade(DEFAULT_GRADE);
    for (const [k, v] of Object.entries(d)) {
      if (this.grade[k]?.isColor) this.grade[k].copy(v);
      else if (v && typeof v === 'object') Object.assign(this.grade[k] || (this.grade[k] = {}), v);
      else this.grade[k] = v;
    }
    if (this.bloom) { this.bloom.threshold = this.post?.hdr ? 1.4 : 0.85; this.bloom.radius = 0.55; }
  }

  setWorld(world) {
    this.world = world;
    world.attach(this);
    this.resize();
  }

  start() {
    this.motion.start();
    this._loop();
  }

  _loop = () => {
    if (!this.running) return;
    requestAnimationFrame(this._loop);
    const now = performance.now();
    let dt = (now - this._last) / 1000;
    this._last = now;
    this._trackPerf(dt);
    dt = Math.min(dt, 1 / 20); // don't explode after a hitch
    this.time += dt;

    this.motion.update(dt);
    const d = this.view.eyeDistance;
    this.view.setEyeOffset(this.motion.offset.x * d, this.motion.offset.y * d, this.motion.zScale);

    this.world?.update(dt, this.time);
    if (this.post) this.post.render(this.scene, this.view.camera, this.time, this.view.eye.z);
    else this.renderer.render(this.scene, this.view.camera);
    if (!this._firstFrame) { this._firstFrame = true; this.onFirstFrame?.(); }
  };

  _trackPerf(dt) {
    if (!this.autoQuality || this.time < 2.5) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    this.frameTimes.length = 0;
    // under ~40fps sustained: step quality down one notch
    if (median > 1 / 40) {
      this._fpsLow++;
      if (this._fpsLow >= 2) {
        this._fpsLow = 0;
        const order = ['high', 'medium', 'low'];
        const i = order.indexOf(this.qualityName);
        if (i < order.length - 1) {
          this.qualityName = order[i + 1];
          this._applyQuality();
          console.info('[PocketWorlds] quality →', this.qualityName);
        }
      }
    } else this._fpsLow = 0;
  }
}

function cloneGrade(g) {
  const out = {};
  for (const [k, v] of Object.entries(g)) out[k] = v?.isColor ? v.clone() : (v && typeof v === 'object' ? { ...v } : v);
  return out;
}
