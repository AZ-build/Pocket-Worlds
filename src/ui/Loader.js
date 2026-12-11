/**
 * The loading card shown while a world is built and its shaders are prepared.
 * It always ends in one of two states: hidden (the world is showing) or an
 * error card with buttons, so the screen is never just black.
 */
export class Loader {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'loader';
    this.el.innerHTML = `<div class="loader-card">
      <div class="loader-name"></div>
      <div class="loader-bar"><i></i></div>
      <div class="loader-msg"></div>
      <div class="loader-actions"></div>
    </div>`;
    document.body.appendChild(this.el);
    this.nameEl = this.el.querySelector('.loader-name');
    this.barEl = this.el.querySelector('.loader-bar i');
    this.msgEl = this.el.querySelector('.loader-msg');
    this.actEl = this.el.querySelector('.loader-actions');
    this.p = 0;
  }

  show(name) {
    this.el.classList.remove('err', 'hide');
    this.el.classList.add('on');
    this.nameEl.textContent = name;
    this.actEl.innerHTML = '';
    this.set(0, 'Getting ready');
  }

  set(p, msg) {
    this.p = Math.max(this.p * (p === 0 ? 0 : 1), p);
    this.barEl.style.transform = `scaleX(${Math.max(0.02, Math.min(1, this.p))})`;
    if (msg) this.msgEl.textContent = msg;
  }

  /** creep the bar toward `to` while something we can't measure is running */
  creep(to, msg, seconds = 20) {
    this.stopCreep();
    if (msg) this.msgEl.textContent = msg;
    const from = this.p, t0 = performance.now();
    this._creep = setInterval(() => {
      const k = 1 - Math.exp(-(performance.now() - t0) / 1000 / (seconds / 3));
      this.set(from + (to - from) * k);
    }, 100);
  }
  stopCreep() { clearInterval(this._creep); this._creep = null; }

  hide() {
    this.stopCreep();
    this.set(1, 'Ready');
    this.el.classList.add('hide');
    setTimeout(() => { if (this.el.classList.contains('hide')) this.el.classList.remove('on'); }, 600);
  }

  /** error card: message + buttons [{label, onClick}] */
  fail(title, detail, actions = []) {
    this.stopCreep();
    this.el.classList.remove('hide');
    this.el.classList.add('on', 'err');
    this.nameEl.textContent = title;
    this.msgEl.textContent = detail;
    this.actEl.innerHTML = '';
    for (const a of actions) {
      const b = document.createElement('button');
      b.textContent = a.label;
      b.onclick = a.onClick;
      this.actEl.appendChild(b);
    }
  }
}

export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
