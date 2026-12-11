/**
 * Synthesised ambience — no audio files. A soft filtered-noise water bed,
 * bubble blips, a glass "tock" for taps and a gentle sprinkle for food.
 * Everything is off until the user turns sound on.
 */
export class AquariumAudio {
  constructor() { this.ctx = null; this.enabled = false; this.master = null; }

  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // water bed: brown noise → low-pass, slow swell
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const bed = ctx.createGain(); bed.gain.value = 0.35;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.12;
    lfo.connect(lfoGain); lfoGain.connect(bed.gain);
    src.connect(lp); lp.connect(bed); bed.connect(this.master);
    src.start(); lfo.start();
    this.setEnabled(this.enabled);
  }

  setEnabled(on) {
    this.enabled = on;
    if (!this.ctx) return;
    if (on && this.ctx.state === 'suspended') this.ctx.resume();
    const g = this.master.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.4);
  }

  get live() { return this.ctx && this.enabled && this.ctx.state === 'running'; }

  bubble(size = 0.1) {
    if (!this.live || Math.random() > 0.35) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    const f = 500 + (0.25 - Math.min(size, 0.25)) * 3500 + Math.random() * 200;
    o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.9, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.1);
  }

  tap(strength = 1) {
    if (!this.live) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain(), bp = c.createBiquadFilter();
    o.type = 'triangle'; o.frequency.setValueAtTime(950, t); o.frequency.exponentialRampToValueAtTime(420, t + 0.08);
    bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 2;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25 * strength, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(bp); bp.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.2);
  }

  sprinkle() {
    if (!this.live) return;
    for (let i = 0; i < 6; i++) setTimeout(() => {
      const c = this.ctx, t = c.currentTime;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = 2200 + Math.random() * 1600;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.025, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.06);
    }, i * 35 + Math.random() * 30);
  }
}
