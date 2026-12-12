/**
 * Synthesised ambience for the land worlds (no audio files). Each world picks
 * a recipe: a filtered-noise bed (waterfall, fire, wind, hum) plus little
 * procedural events (birdsong, crackles, chimes). Off until sound is turned on.
 */
export class Ambience {
  constructor(recipe) { this.recipe = recipe; this.ctx = null; this.enabled = false; this._timers = []; }

  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && this.enabled) this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    const r = this.recipe;
    for (const bed of r.beds || []) {
      const len = ctx.sampleRate * 4;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (bed.color === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; } else d[i] = w * 0.4;
      }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = bed.type || 'lowpass'; f.frequency.value = bed.freq || 600; f.Q.value = bed.q || 0.7;
      const g = ctx.createGain(); g.gain.value = bed.gain || 0.3;
      const lfo = ctx.createOscillator(); lfo.frequency.value = bed.lfo || 0.08;
      const lg = ctx.createGain(); lg.gain.value = (bed.gain || 0.3) * 0.3;
      lfo.connect(lg); lg.connect(g.gain);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(); lfo.start();
    }
    for (const tone of r.drones || []) {
      const o = ctx.createOscillator(); o.type = tone.type || 'sine'; o.frequency.value = tone.freq;
      const g = ctx.createGain(); g.gain.value = tone.gain || 0.02;
      const lfo = ctx.createOscillator(); lfo.frequency.value = tone.lfo || 0.1;
      const lg = ctx.createGain(); lg.gain.value = (tone.gain || 0.02) * 0.6;
      lfo.connect(lg); lg.connect(g.gain); o.connect(g); g.connect(this.master); o.start(); lfo.start();
    }
    this.setEnabled(this.enabled);
  }

  setEnabled(on) {
    this.enabled = on;
    if (!this.ctx) return;
    if (on && this.ctx.state === 'suspended') this.ctx.resume();
    const g = this.master.gain, now = this.ctx.currentTime;
    g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(on ? 0.8 : 0, now + 1.2);
    this._timers.forEach(clearTimeout); this._timers = [];
    if (on) for (const ev of this.recipe.events || []) this._schedule(ev);
  }

  _schedule(ev) {
    const next = () => {
      if (!this.enabled) return;
      if (!ev.when || ev.when()) this[ev.kind]?.(ev);
      this._timers.push(setTimeout(next, (ev.every[0] + Math.random() * (ev.every[1] - ev.every[0])) * 1000));
    };
    this._timers.push(setTimeout(next, 1000 + Math.random() * 3000));
  }

  _env(dur, peak = 0.1) {
    const g = this.ctx.createGain(), now = this.ctx.currentTime;
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(peak, now + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    g.connect(this.master); return g;
  }

  /** little warbling bird phrase */
  bird(ev = {}) {
    if (!this.ctx || !this.enabled) return;
    const base = (ev.pitch || 2400) * (0.8 + Math.random() * 0.5);
    const notes = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < notes; i++) {
      const t0 = this.ctx.currentTime + i * (0.09 + Math.random() * 0.08);
      const o = this.ctx.createOscillator(); o.type = 'sine';
      const f = base * (1 + (Math.random() - 0.3) * 0.4);
      o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * (0.7 + Math.random() * 0.6), t0 + 0.08);
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(ev.gain || 0.035, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
      const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; o.connect(g); g.connect(pan); pan.connect(this.master); } else { o.connect(g); g.connect(this.master); }
      o.start(t0); o.stop(t0 + 0.12);
    }
  }

  /** a cricket's chirp train: a few quick high pulses, panned somewhere off to the side */
  cricket(ev = {}) {
    if (!this.ctx || !this.enabled) return;
    const f = (ev.pitch || 4300) * (0.92 + Math.random() * 0.16), reps = 2 + Math.floor(Math.random() * 3), pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.8 - 0.9; pan.connect(this.master); }
    for (let r = 0; r < reps; r++) for (let i = 0; i < 4; i++) {
      const t0 = this.ctx.currentTime + r * 0.32 + i * 0.035;
      const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(ev.gain || 0.01, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.028);
      o.connect(g); g.connect(pan || this.master); o.start(t0); o.stop(t0 + 0.035);
    }
  }

  /** wood fire crackle */
  crackle(ev = {}) {
    if (!this.ctx || !this.enabled) return;
    const n = 1 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const len = Math.floor(this.ctx.sampleRate * 0.02);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / len, 3);
      const s = this.ctx.createBufferSource(); s.buffer = buf;
      const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200 + Math.random() * 2000;
      const g = this.ctx.createGain(); g.gain.value = (ev.gain || 0.15) * Math.random();
      s.connect(f); f.connect(g); g.connect(this.master);
      s.start(this.ctx.currentTime + Math.random() * 0.25);
    }
  }

  /** soft bell / chime */
  chime(ev = {}) {
    if (!this.ctx || !this.enabled) return;
    const scale = ev.scale || [523, 659, 784, 988, 1175];
    const f = scale[Math.floor(Math.random() * scale.length)];
    const t0 = this.ctx.currentTime;
    for (const [mul, gg] of [[1, 1], [2.76, 0.3], [5.4, 0.12]]) {
      const o = this.ctx.createOscillator(); o.frequency.value = f * mul;
      const g = this._env(2.4, (ev.gain || 0.03) * gg);
      o.connect(g); o.start(t0); o.stop(t0 + 2.5);
    }
  }

  /** a short soft "boop" for taps (pitch varies) */
  tap(pitch = 420) {
    if (!this.ctx || !this.enabled) return;
    const o = this.ctx.createOscillator(); o.type = 'sine';
    const t0 = this.ctx.currentTime;
    o.frequency.setValueAtTime(pitch, t0); o.frequency.exponentialRampToValueAtTime(pitch * 0.6, t0 + 0.12);
    const g = this._env(0.18, 0.08); o.connect(g); o.start(); o.stop(t0 + 0.2);
  }

  /** a creature voice: chirp/purr/squeak by recipe */
  voice({ base = 700, slide = 1.4, dur = 0.18, type = 'triangle', gain = 0.05, count = 1 } = {}) {
    if (!this.ctx || !this.enabled) return;
    for (let i = 0; i < count; i++) {
      const t0 = this.ctx.currentTime + i * dur * 1.1;
      const o = this.ctx.createOscillator(); o.type = type;
      const f = base * (0.9 + Math.random() * 0.2);
      o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * slide, t0 + dur * 0.6); o.frequency.exponentialRampToValueAtTime(f, t0 + dur);
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      const lp = this.ctx.createBiquadFilter(); lp.frequency.value = 2400;
      o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
    }
  }

  /** a long, slow, gliding call (a sky-whale's song): soft attack, pitch bends up then sighs down */
  song({ base = 140, dur = 3.2, gain = 0.035 } = {}) {
    if (!this.ctx || !this.enabled) return;
    const t0 = this.ctx.currentTime;
    for (const [mul, gm] of [[1, 1], [2.01, 0.35], [3.02, 0.12]]) {
      const o = this.ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(base * mul, t0); o.frequency.exponentialRampToValueAtTime(base * mul * 1.5, t0 + dur * 0.45); o.frequency.exponentialRampToValueAtTime(base * mul * 0.8, t0 + dur);
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain * gm, t0 + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + dur + 0.05);
    }
  }

  /** soft noise whoosh (flame, splash, wind) */
  whoosh({ freq = 900, dur = 0.6, gain = 0.12, type = 'bandpass' } = {}) {
    if (!this.ctx || !this.enabled) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let k = 0; k < len; k++) d[k] = (Math.random() * 2 - 1) * Math.sin((k / len) * Math.PI);
    const s = this.ctx.createBufferSource(); s.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 0.8;
    const g = this.ctx.createGain(); g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(this.master); s.start();
  }

  /** a hiss of rain on leaves, faded by k (0..1); built the first time it's needed */
  setRain(k) {
    if (!this.ctx) return;
    if (!this._rainG) {
      const ctx = this.ctx, len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.002 ? 3 : 0.5); // fine hiss with the odd louder drop
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.35;
      this._rainG = ctx.createGain(); this._rainG.gain.value = 0; this._rainK = 0;
      src.connect(f); f.connect(this._rainG); this._rainG.connect(this.master); src.start();
    }
    if (Math.abs(k - this._rainK) < 0.03) return;
    this._rainK = k; this._rainG.gain.setTargetAtTime(k * 0.22, this.ctx.currentTime, 0.4);
  }

  dispose() {
    this._timers.forEach(clearTimeout); this._timers = [];
    this.enabled = false;
    try { this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null;
  }
}
