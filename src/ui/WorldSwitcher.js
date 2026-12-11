import * as THREE from 'three';
import { WORLDS, WORLD_LIST } from '../worlds/index.js';

/**
 * Moving between worlds. A sheet of little "windows" (one card per world)
 * opens from the dock; picking one fades the glass to black, tears the old
 * world down, builds the new one in place and fades back in. No page reload,
 * so motion permission, sound and settings carry over.
 */
export class WorldSwitcher {
  constructor(shell, engine, settings, openWorld, onChange, onError) {
    this.shell = shell; this.engine = engine; this.settings = settings; this.openWorld = openWorld; this.onChange = onChange; this.onError = onError;
    this.busy = false;
    this.fade = document.createElement('div');
    this.fade.className = 'world-fade';
    document.body.appendChild(this.fade);
    this.sheet = shell._h(`<section class="sheet worlds-sheet" aria-label="Worlds">
      <h2>Pocket worlds <button class="close" aria-label="Close">✕</button></h2>
      <div class="world-grid"></div>
    </section>`);
    shell.root.appendChild(this.sheet);
    this.sheet.querySelector('.close').onclick = () => shell._closeSheets();
    this.sheet.querySelector('.world-grid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-world]');
      if (!card) return;
      const id = card.dataset.world;
      shell._closeSheets();
      if (id !== this.current) this.go(id);
    });
    shell.extraSheets = [this.sheet];
  }

  open() {
    const grid = this.sheet.querySelector('.world-grid');
    grid.innerHTML = WORLD_LIST.map((w) => `
      <button class="world-card${w.id === this.current ? ' here' : ''}" data-world="${w.id}" aria-label="${w.name}">
        <span class="thumb" style="background-image:url(./thumbs/${w.id}.jpg), ${w.swatch}"></span>
        <span class="wname">${w.name}</span>
        <span class="wsub">${w.id === this.current ? 'You are here' : w.blurb}</span>
      </button>`).join('');
    this.shell._openSheet(this.sheet);
  }

  async go(id) {
    if (this.busy || !WORLDS[id]) return;
    this.busy = true;
    this.shell._closeSheets();
    this.fade.classList.add('on');
    await wait(450);
    try {
      const old = this.engine.world;
      this.engine.paused = true;
      old?.dispose?.();
      if (old?.audio?.ctx && !old.audio.dispose) { try { old.audio.ctx.close(); } catch { /* ignore */ } }
      this.engine.world = null;
      clearScene(this.engine);
      this.fade.classList.remove('on'); // the loading card takes over from here
      const world = await this.openWorld(id);
      this.current = id;
      this.settings.world = id;
      this.shell.save();
      this.onChange?.(world, id);
    } catch (e) {
      console.error(e);
      this.onError?.(e);
    }
    this.fade.classList.remove('on');
    this.busy = false;
  }
}

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** remove and free everything the previous world put in the shared scene */
export function clearScene(engine) {
  const scene = engine.scene;
  const textures = new Set();
  scene.traverse((o) => {
    if (o.isLight && o.shadow?.map) { o.shadow.map.dispose(); o.shadow.map = null; }
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v && v.isTexture) textures.add(v);
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u?.value?.isTexture) textures.add(u.value);
      m.dispose();
    }
  });
  textures.forEach((t) => t.dispose());
  scene.environment?.dispose?.();
  scene.clear();
  scene.fog = null;
  scene.background = null;
  scene.environment = null;
  scene.environmentIntensity = 1;
  engine.renderer.toneMappingExposure = 1;
  if (engine.bloom) engine.bloom.strength = 0.35;
  engine.resetGrade?.();
  engine.renderer.renderLists.dispose();
  engine.renderer.shadowMap.needsUpdate = true;
}
