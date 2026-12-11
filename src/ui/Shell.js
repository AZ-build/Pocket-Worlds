import { Persistence } from '../core/Persistence.js';

/**
 * Shell — the thin layer of app UI over the world. The world is the
 * interface; this only provides: first-run intro + motion permission,
 * one-time hints, a collapsible dock, settings, a creature card and toasts.
 */
const ICONS = {
  feed: '<svg viewBox="0 0 24 24"><path d="M7 4h10v3H7z"/><path d="M6.5 7h11l-1 13h-9z"/><path d="M10 12.5h.01M13.5 14h.01M11 16.5h.01"/></svg>',
  light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  center: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M12 9v6M9 12h6"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  worlds: '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
  hide: '<svg viewBox="0 0 24 24"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><path d="M4 20L20 4"/></svg>',
};

const HINTS = [
  { id: 'tilt', text: 'Tilt your phone to look inside', when: 'sensor' },
  { id: 'look', text: 'Move your pointer to look around', when: 'pointer' },
  { id: 'tap', text: 'Tap the glass' },
  { id: 'drag', text: 'Hold and drag. Someone may follow.' },
  { id: 'feed', text: 'Tap the water’s surface to feed' },
];

export class Shell {
  constructor(root, engine, settings) {
    this.root = root;
    this.engine = engine;
    this.settings = settings;
    this.el = {};
    this._build();
    engine.input.onAny(() => this._onAnyTouch());
    // iOS only grants motion access inside a real tap (touchend/click), not on
    // pointerdown, so ask from those events anywhere on the page.
    const askMotion = () => this._askMotionFromTap();
    window.addEventListener('touchend', askMotion, { capture: true, passive: true });
    window.addEventListener('click', askMotion, { capture: true, passive: true });
  }

  async _askMotionFromTap() {
    const m = this.engine.motion;
    if (!this._permissionOnFirstTouch || !m.needsPermission || this._askingMotion) return;
    this._askingMotion = true;
    try {
      const res = await m.requestPermission();
      if (res !== 'needed') {
        this._permissionOnFirstTouch = false;
        if (res === 'granted') { m.recalibrate(); this.toast('Tilt is on'); }
        else this.toast('Motion is off. Drag with two fingers to look around.');
      }
    } finally { this._askingMotion = false; }
  }

  save() { Persistence.saveSettings(this.settings); }

  attachWorld(world) {
    this.world = world;
    world.setLighting?.(this.settings.lighting);
    world.setSound?.(this.settings.sound);
    this._syncDock();
    if (!this.settings.seenIntro) this._showIntro();
    else {
      this._wakeAudioOnFirstTouch = true;
      if (this.engine.motion.needsPermission) {
        this._permissionOnFirstTouch = true;
        if (!this._tiltHinted) { this._tiltHinted = true; setTimeout(() => { if (this.engine.motion.needsPermission) this.hint('Tap the screen to turn on tilt', 4200); }, 900); }
      }
      this._dockIdle();
    }
    if (this.settings.keepAwake) this._wakeLock(true);
  }

  // ---------------------------------------------------------------- build
  _h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }

  _build() {
    this.el.toast = this._h('<div class="toast" role="status"></div>');
    this.el.hint = this._h('<div class="hint" aria-live="polite"></div>');
    this.el.dock = this._h(`<nav class="dock collapsed" aria-label="Controls">
      <button class="handle" aria-label="Show controls"></button>
      <button class="dbtn" data-a="worlds" aria-label="Worlds">${ICONS.worlds}</button>
      <button class="dbtn" data-a="feed" aria-label="Feed">${ICONS.feed}</button>
      <button class="dbtn" data-a="light" aria-label="Lighting">${ICONS.auto}</button>
      <button class="dbtn" data-a="sound" aria-label="Sound">${ICONS.mute}</button>
      <button class="dbtn" data-a="center" aria-label="Recenter view">${ICONS.center}</button>
      <button class="dbtn" data-a="settings" aria-label="Settings">${ICONS.settings}</button>
      <button class="dbtn" data-a="hide" aria-label="Hide controls">${ICONS.hide}</button>
    </nav>`);
    this.el.settings = this._h(`<section class="sheet" aria-label="Settings">
      <h2>Settings <button class="close" aria-label="Close">✕</button></h2>
      <div class="row"><label>Visual quality<span class="sub">Lower it if your phone gets warm</span></label>
        <div class="seg" data-k="quality"><button data-v="auto">Auto</button><button data-v="high">High</button><button data-v="medium">Med</button><button data-v="low">Low</button></div></div>
      <div class="row"><label>Tilt sensitivity</label><input type="range" min="0.6" max="2.4" step="0.05" data-k="sensitivity" aria-label="Tilt sensitivity"></div>
      <div class="row"><label>Lighting<span class="sub">Auto follows your local time</span></label>
        <div class="seg" data-k="lighting"><button data-v="auto">Auto</button><button data-v="day">Day</button><button data-v="night">Night</button></div></div>
      <div class="row"><label>Sound</label><button class="toggle" data-k="sound" aria-label="Sound"></button></div>
      <div class="row"><label>Keep screen awake<span class="sub">For leaving it running on a stand. Uses more battery.</span></label><button class="toggle" data-k="keepAwake" aria-label="Keep screen awake"></button></div>
      <div class="row"><label>Recenter view<span class="sub">Or hold the phone how you like and tap here</span></label><button class="btn-ghost" data-act="center">Recenter</button></div>
      <div class="row"><label>Start this world over</label><button class="btn-ghost danger" data-act="reset">Reset…</button></div>
      <div class="confirm" data-confirm><button class="btn-ghost danger" data-act="reset-yes">Yes, start fresh</button><button class="btn-ghost" data-act="reset-no">Keep everyone</button></div>
      <div class="foot">Pocket Worlds · v0.2</div>
    </section>`);
    this.el.card = this._h(`<section class="sheet" aria-label="Creature">
      <h2><input class="card-name" maxlength="18" aria-label="Name"><button class="close" aria-label="Close">✕</button></h2>
      <div class="card-species"></div><div class="chips"></div><div class="meters"></div><div class="card-mood"></div>
    </section>`);
    [this.el.dock, this.el.hint, this.el.toast, this.el.settings, this.el.card].forEach((e) => this.root.appendChild(e));

    this.el.dock.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.classList.contains('handle')) { this._expandDock(); return; }
      this._dockAction(b.dataset.a);
      this._dockIdle();
    });
    this.el.settings.querySelector('.close').onclick = () => this._closeSheets();
    this.el.card.querySelector('.close').onclick = () => this._closeSheets();
    this.el.settings.addEventListener('click', (e) => this._settingsClick(e));
    this.el.settings.querySelector('input[type=range]').addEventListener('input', (e) => {
      this.settings.sensitivity = parseFloat(e.target.value);
      this.engine.motion.sensitivity = this.settings.sensitivity;
      this.save();
    });
    const nameInput = this.el.card.querySelector('.card-name');
    nameInput.addEventListener('change', () => {
      if (this._cardId != null) this.world.renameCreature?.(this._cardId, nameInput.value.trim());
    });
    nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameInput.blur(); });
  }

  // ---------------------------------------------------------------- intro
  _showIntro() {
    const intro = this._h(`<div class="intro">
      <h1>Pocket Worlds</h1>
      <p>Something small is living inside your phone. Hold it like a window and have a look.</p>
      <button class="btn-primary">Look inside</button>
      <small>Your phone may ask to use motion. That’s how the window works.</small>
    </div>`);
    this.root.appendChild(intro);
    this.el.dock.classList.add('gone');
    intro.querySelector('button').addEventListener('click', async () => {
      await this.engine.motion.requestPermission();
      this.engine.motion.recalibrate();
      if (this.engine.motion.needsPermission) this._permissionOnFirstTouch = true;
      this.world.wakeAudio?.();
      intro.classList.add('hide');
      setTimeout(() => intro.remove(), 1200);
      this.settings.seenIntro = true; this.save();
      this.el.dock.classList.remove('gone');
      this._dockIdle();
      setTimeout(() => this._runHints(), 1400);
      if (this.engine.motion.permission === 'denied') this.toast('Motion is off. Drag with two fingers to look around.');
    });
  }

  async _onAnyTouch() {
    if (this._wakeAudioOnFirstTouch) { this._wakeAudioOnFirstTouch = false; this.world?.wakeAudio?.(); }
    if (this.settings.hideUI) return;
    this.el.dock.classList.remove('dim');
    this._dockIdle();
  }

  // ---------------------------------------------------------------- hints
  _runHints() {
    const mode = this.engine.motion.mode;
    const list = (this.world?.config?.hints || HINTS).filter((h) => !h.when || h.when === mode || (h.when === 'pointer' && mode !== 'sensor' && !('ontouchstart' in window)));
    let i = 0;
    const next = () => {
      if (i >= list.length) return;
      const h = list[i++];
      this.hint(h.text, 3600);
      setTimeout(next, 5200);
    };
    next();
  }

  hint(text, ms = 3200) {
    const el = this.el.hint;
    el.textContent = text; el.classList.add('show');
    clearTimeout(this._hintT); this._hintT = setTimeout(() => el.classList.remove('show'), ms);
  }

  toast(text, ms = 2400) {
    const el = this.el.toast;
    el.textContent = text; el.classList.add('show');
    clearTimeout(this._toastT); this._toastT = setTimeout(() => el.classList.remove('show'), ms);
  }

  // ---------------------------------------------------------------- dock
  _expandDock() { this.el.dock.classList.remove('collapsed', 'dim'); this._dockIdle(); }

  _dockIdle() {
    clearTimeout(this._dockT);
    this._dockT = setTimeout(() => {
      this.el.dock.classList.add('collapsed');
      setTimeout(() => this.el.dock.classList.add('dim'), 2500);
    }, 5000);
  }

  _syncDock() {
    const d = this.el.dock;
    const light = d.querySelector('[data-a=light]');
    light.innerHTML = ICONS[{ auto: 'auto', day: 'light', night: 'moon' }[this.settings.lighting]];
    const snd = d.querySelector('[data-a=sound]');
    snd.innerHTML = this.settings.sound ? ICONS.sound : ICONS.mute;
    snd.classList.toggle('on', this.settings.sound);
    d.classList.toggle('gone', !!this.settings.hideUI);
    this._syncSettings();
  }

  _dockAction(a) {
    const s = this.settings;
    if (a === 'feed') { this.world.feed?.(); }
    if (a === 'worlds') { this.onWorlds?.(); }
    if (a === 'light') {
      s.lighting = { auto: 'day', day: 'night', night: 'auto' }[s.lighting];
      this.world.setLighting?.(s.lighting);
      this.toast({ auto: 'Lighting follows your clock', day: 'Daylight', night: 'Night time' }[s.lighting]);
    }
    if (a === 'sound') { s.sound = !s.sound; this.world.setSound?.(s.sound); this.toast(s.sound ? 'Sound on' : 'Sound off'); }
    if (a === 'center') { this.engine.motion.recalibrate(); this.toast('View recentered'); }
    if (a === 'settings') { this._openSheet(this.el.settings); }
    if (a === 'hide') {
      s.hideUI = true; this.toast('Tap the bottom edge to bring controls back', 3200);
    }
    this.save(); this._syncDock();
  }

  /** Called by worlds for taps on the very bottom edge while UI is hidden */
  revealUI() {
    if (!this.settings.hideUI) return false;
    this.settings.hideUI = false; this.save(); this._syncDock(); this._expandDock();
    return true;
  }

  // ---------------------------------------------------------------- sheets
  _openSheet(el) {
    this._closeSheets();
    el.classList.add('open');
    this.el.dock.classList.add('gone');
    this._sheetOpen = el;
  }
  _closeSheets() {
    this.el.settings.classList.remove('open');
    this.el.card.classList.remove('open');
    (this.extraSheets || []).forEach((el) => el.classList.remove('open'));
    this.el.settings.querySelector('[data-confirm]').classList.remove('show');
    this._sheetOpen = null; this._cardId = null;
    this.world?.onCardClosed?.();
    if (!this.settings.hideUI) this.el.dock.classList.remove('gone');
  }
  get sheetOpen() { return !!this._sheetOpen; }

  _syncSettings() {
    const s = this.settings, el = this.el.settings;
    el.querySelectorAll('.seg').forEach((seg) => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.v === String(s[seg.dataset.k]))));
    el.querySelectorAll('.toggle').forEach((t) => t.classList.toggle('on', !!s[t.dataset.k]));
    el.querySelector('input[type=range]').value = s.sensitivity;
  }

  _settingsClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    const s = this.settings;
    const seg = b.closest('.seg');
    if (seg) {
      const k = seg.dataset.k, v = b.dataset.v;
      s[k] = v;
      if (k === 'quality') this.engine.setQuality(v);
      if (k === 'lighting') this.world.setLighting?.(v);
    } else if (b.classList.contains('toggle')) {
      const k = b.dataset.k; s[k] = !s[k];
      if (k === 'sound') this.world.setSound?.(s.sound);
      if (k === 'keepAwake') this._wakeLock(s.keepAwake);
    } else if (b.dataset.act === 'center') { this.engine.motion.recalibrate(); this.toast('View recentered'); }
    else if (b.dataset.act === 'reset') this.el.settings.querySelector('[data-confirm]').classList.add('show');
    else if (b.dataset.act === 'reset-no') this.el.settings.querySelector('[data-confirm]').classList.remove('show');
    else if (b.dataset.act === 'reset-yes') { this.world.resetWorld?.(); this._closeSheets(); this.toast('A fresh start'); }
    this.save(); this._syncDock();
  }

  async _wakeLock(on) {
    try {
      if (on && 'wakeLock' in navigator) {
        this._lock = await navigator.wakeLock.request('screen');
        if (!this._wlBound) {
          this._wlBound = true;
          document.addEventListener('visibilitychange', () => { if (!document.hidden && this.settings.keepAwake) this._wakeLock(true); });
        }
      } else if (!on && this._lock) { await this._lock.release(); this._lock = null; }
      else if (on) this.toast('Keep awake isn’t supported on this browser');
    } catch { /* ignore */ }
  }

  // ---------------------------------------------------------------- creature card
  showCreature(info) {
    this._cardId = info.id;
    const c = this.el.card;
    c.querySelector('.card-name').value = info.name;
    c.querySelector('.card-species').textContent = info.species;
    c.querySelector('.chips').innerHTML = info.traits.map((t) => `<span class="chip">${escapeHtml(t)}</span>`).join('');
    c.querySelector('.meters').innerHTML = info.meters.map((m) => `<div class="meter"><span>${escapeHtml(m.label)}</span><i><b style="width:${Math.round(m.value * 100)}%"></b></i></div>`).join('');
    c.querySelector('.card-mood').textContent = info.mood;
    this._openSheet(c);
  }
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
