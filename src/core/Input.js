/**
 * Input — converts raw pointer events into world-level gestures:
 *   tap, drag (start/move/end), long-press, two-finger look, mouse look.
 * Worlds receive rays from the eye through the glass, never pixels.
 */
export class Input {
  constructor(canvas, engine) {
    this.canvas = canvas;
    this.engine = engine;
    this.pointers = new Map();
    this.dragging = false;
    this.listeners = new Set();
    canvas.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', (e) => this._up(e));
    window.addEventListener('pointercancel', (e) => this._up(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Any gesture at all (used by the UI to wake controls, iOS permission…) */
  onAny(fn) { this.listeners.add(fn); }

  _info(e) {
    const r = this.canvas.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const ray = this.engine.view.rayFromNDC(nx, ny);
    return { ndc: { x: nx, y: ny }, ray, clientX: e.clientX, clientY: e.clientY, pointerType: e.pointerType };
  }

  _down(e) {
    this.canvas.setPointerCapture?.(e.pointerId);
    this.listeners.forEach((fn) => fn(e));
    const p = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: performance.now(), mode: 'pending' };
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 2) {
      // second finger → look-around fallback; cancel any single-finger gesture
      if (this.dragging) { this.engine.world?.onDragEnd?.(); this.dragging = false; }
      this.pointers.forEach((q) => (q.mode = 'look'));
      clearTimeout(this._lpTimer);
      return;
    }
    clearTimeout(this._lpTimer);
    this._lpTimer = setTimeout(() => {
      if (p.mode !== 'pending') return;
      const moved = Math.hypot(p.x - p.x0, p.y - p.y0);
      if (moved < 10) {
        const handled = this.engine.world?.onLongPress?.(this._info(e));
        if (handled) { p.mode = 'done'; return; }
      }
      this._startDrag(p, e);
    }, 420);
  }

  _startDrag(p, e) {
    p.mode = 'drag';
    this.dragging = true;
    this.engine.world?.onDragStart?.(this._info({ clientX: p.x, clientY: p.y, pointerType: e.pointerType }));
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse' && e.target === this.canvas) {
        const r = this.canvas.getBoundingClientRect();
        this.engine.motion.setManual(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1), 'pointer');
      }
      return;
    }
    p.x = e.clientX; p.y = e.clientY;
    if (p.mode === 'look') {
      // average of both fingers drives the eye (only when no sensor)
      let sx = 0, sy = 0;
      this.pointers.forEach((q) => { sx += q.x - q.x0; sy += q.y - q.y0; });
      sx /= this.pointers.size; sy /= this.pointers.size;
      this.engine.motion.setManual(-sx / (window.innerWidth * 0.4), sy / (window.innerHeight * 0.4), 'touch');
      return;
    }
    if (p.mode === 'pending' && Math.hypot(p.x - p.x0, p.y - p.y0) > 12) this._startDrag(p, e);
    if (p.mode === 'drag') this.engine.world?.onDragMove?.(this._info(e));
  }

  _up(e, cancelled = false) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    clearTimeout(this._lpTimer);
    if (p.mode === 'pending' && !cancelled) {
      this.engine.world?.onTap?.(this._info(e));
    } else if (p.mode === 'drag') {
      this.dragging = false;
      this.engine.world?.onDragEnd?.(this._info(e));
    }
  }
}
