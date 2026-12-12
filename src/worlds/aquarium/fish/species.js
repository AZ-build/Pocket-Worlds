import * as THREE from 'three';
import { normalMapFromHeight, mulberry32 } from '../../../core/textures.js';

/**
 * Fish species: shape (profile + fins), colouring (painters) and material
 * hints. Shapes are in body-length units: x 0.5 = nose, -0.5 = tail end of
 * body; y up. Every design here is an original, naturalistic take on a real
 * aquarium species, not any film or game character.
 *
 * Body texture: u (x) runs nose→tail, v (y) runs dorsal→belly→dorsal.
 * Painters draw one flank in "side space" (y: 0 = back, H = belly) which is
 * mirrored onto the other flank.
 */

let scaleNormal = null;
export function getScaleNormal() {
  if (scaleNormal) return scaleNormal;
  const size = 128;
  const h = new Float32Array(size * size);
  // overlapping scale cups on an offset grid
  const cell = 16;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let best = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const cy = (Math.floor(y / cell) + oy) * cell;
      const shift = (Math.floor(y / cell) + oy) % 2 ? cell / 2 : 0;
      const cx = (Math.floor((x - shift) / cell) + ox) * cell + shift;
      const dx = x - cx, dy = y - cy;
      const d = Math.hypot(dx * 0.9, dy) / (cell * 0.95);
      if (dy > -2 && d < 1) best = Math.max(best, (1 - d) * (0.6 + 0.4 * (dy / cell)));
    }
    h[y * size + x] = best;
  }
  scaleNormal = normalMapFromHeight(h, size, 1.6);
  return scaleNormal;
}

/* ---------------------------------------------------------------- paint helpers */
function side(g, w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h / 2;
  const s = c.getContext('2d');
  fn(s, w, h / 2);
  g.drawImage(c, 0, 0);
  g.save(); g.translate(0, h); g.scale(1, -1); g.drawImage(c, 0, 0); g.restore();
}
function vgrad(g, w, H, stops) {
  const gr = g.createLinearGradient(0, 0, 0, H);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  g.fillStyle = gr; g.fillRect(0, 0, w, H);
}
function hgrad(g, w, H, stops, alpha = 1, op = 'source-over') {
  const gr = g.createLinearGradient(0, 0, w, 0);
  stops.forEach(([o, c]) => gr.addColorStop(o, c));
  g.save(); g.globalAlpha = alpha; g.globalCompositeOperation = op; g.fillStyle = gr; g.fillRect(0, 0, w, H); g.restore();
}
function grain(g, w, H, n, color, seed = 1, rmin = 1, rmax = 3, alpha = 0.18) {
  const rnd = mulberry32(seed);
  g.save(); g.fillStyle = color; g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) { g.beginPath(); g.arc(rnd() * w, rnd() * H, rmin + rnd() * (rmax - rmin), 0, Math.PI * 2); g.fill(); }
  g.restore();
}
function scaleShade(g, w, H, alpha = 0.08) {
  // fine crescent rows to break up flat colour
  g.save(); g.globalAlpha = alpha; g.strokeStyle = '#000'; g.lineWidth = 1;
  const cw = 14, ch = 10;
  for (let y = 0; y < H + ch; y += ch) for (let x = (y / ch) % 2 ? cw / 2 : 0; x < w + cw; x += cw) {
    g.beginPath(); g.arc(x, y, cw * 0.55, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  }
  g.restore();
}
let rayStrength = 1;
/** sculpted fins carry real rays in their geometry, so painted ones fade back */
export function setFinRayStrength(k) { rayStrength = k; }
function finBase(g, w, h, { base, mid, edge, alphaBase = 0.85, alphaEdge = 0.35, rays = 22, rayColor = 'rgba(0,0,0,0.25)', margin = null, marginW = 0.06 }) {
  // x: 0 = base (body) → w = outer edge · y: along the fin
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, base); gr.addColorStop(0.55, mid); gr.addColorStop(1, edge);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // rays
  g.strokeStyle = rayColor; g.lineWidth = 2; g.globalAlpha = rayStrength;
  for (let i = 0; i <= rays; i++) {
    const y = (i / rays) * h;
    g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.4, y, w * 0.7, y + (i % 2 ? 3 : -3), w, y); g.stroke();
  }
  g.globalAlpha = 1;
  if (margin) { g.fillStyle = margin; g.fillRect(w * (1 - marginW - 0.03), 0, w * marginW, h); }
  // alpha ramp
  const a = g.createLinearGradient(0, 0, w, 0);
  a.addColorStop(0, `rgba(0,0,0,${alphaBase})`); a.addColorStop(0.92, `rgba(0,0,0,${alphaEdge})`); a.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = a; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
}
function eyeMask(g, w, H, u, color = 'rgba(0,0,0,0.3)') {
  g.save(); g.fillStyle = color; g.beginPath(); g.ellipse(u * w, H * 0.34, w * 0.03, H * 0.2, 0, 0, Math.PI * 2); g.fill(); g.restore();
}

/* ---------------------------------------------------------------- species */
export const SPECIES = {
  clown: {
    id: 'clown', size: 1.85, glint: 0.4, scaleEdge: 0.1,
    profile: [[0, 0.02, 0.018, -0.01], [0.03, 0.11, 0.075, -0.005], [0.1, 0.2, 0.115, 0.005], [0.28, 0.265, 0.14, 0.0], [0.48, 0.25, 0.128, -0.005], [0.68, 0.18, 0.088, 0.0], [0.85, 0.105, 0.05, 0.0], [1.0, 0.09, 0.035, 0.0]],
    belly: 1.05,
    eye: { t: 0.11, y: 0.05, r: 0.058, iris: '#e8902a', ring: '#3a1c06' },
    pectoralHz: 9, finFlow: 0.02, roughness: 0.42, clearcoat: 0.45, iridescence: 0.05, finIridescence: 0.0, finGlow: 0.5,
    fins: [
      { base: [[0.28, 0.22], [0.02, 0.24], [-0.36, 0.13]], edge: [[0.27, 0.27], [0.18, 0.37], [0.06, 0.36], [0.0, 0.31], [-0.1, 0.38], [-0.25, 0.35], [-0.37, 0.2]], ns: 6 },
      { base: [[-0.08, -0.22], [-0.36, -0.12]], edge: [[-0.09, -0.27], [-0.17, -0.38], [-0.3, -0.33], [-0.37, -0.17]], ns: 6 },
      { base: [[-0.47, 0.09], [-0.5, 0], [-0.47, -0.09]], edge: [[-0.5, 0.1], [-0.66, 0.2], [-0.78, 0.12], [-0.8, 0], [-0.78, -0.12], [-0.66, -0.2], [-0.5, -0.1]], tail: true, ns: 8 },
      { base: [[0.24, -0.02], [0.17, -0.08]], edge: [[0.23, -0.04], [0.1, -0.1], [0.0, -0.08], [0.04, -0.02]], kind: 1, side: 1, z: 0.12, splay: 0.12 },
      { base: [[0.24, -0.02], [0.17, -0.08]], edge: [[0.23, -0.04], [0.1, -0.1], [0.0, -0.08], [0.04, -0.02]], kind: 1, side: -1, z: 0.12, splay: 0.12 },
      { base: [[0.16, -0.2], [0.08, -0.22]], edge: [[0.15, -0.24], [0.04, -0.33], [0.06, -0.24]], kind: 1, side: 1, z: 0.03, splay: 0.05 },
      { base: [[0.16, -0.2], [0.08, -0.22]], edge: [[0.15, -0.24], [0.04, -0.33], [0.06, -0.24]], kind: 1, side: -1, z: 0.03, splay: 0.05 },
    ],
    paintBody(g, w, h) {
      side(g, w, h, (s, W, H) => {
        vgrad(s, W, H, [[0, '#e2540c'], [0.45, '#ff7a1e'], [1, '#ffab5c']]);
        scaleShade(s, W, H, 0.07);
        const band = (u, bulge, width) => {
          const x = u * W, bw = width * W;
          const path = () => { s.beginPath(); s.moveTo(x - bw / 2, -2); s.bezierCurveTo(x - bw / 2 - bulge * W, H * 0.35, x - bw / 2 - bulge * W, H * 0.65, x - bw / 2 + 2, H + 2); s.lineTo(x + bw / 2 + 2, H + 2); s.bezierCurveTo(x + bw / 2 - bulge * W, H * 0.65, x + bw / 2 - bulge * W, H * 0.35, x + bw / 2, -2); s.closePath(); };
          s.save(); path(); s.lineWidth = W * 0.022; s.strokeStyle = '#140805'; s.stroke(); s.fillStyle = '#fbfaf6'; s.fill(); s.restore();
        };
        band(0.16, 0.035, 0.065);
        band(0.5, 0.06, 0.08);
        band(0.93, 0.0, 0.06);
        grain(s, W, H, 400, '#7a2a00', 3, 1, 3, 0.08);
      });
    },
    paintFin(g, w, h) {
      finBase(g, w, h, { base: '#f05a00', mid: '#ff6c0a', edge: '#ff7a18', alphaBase: 0.95, alphaEdge: 0.9, rays: 16, rayColor: 'rgba(120,30,0,0.3)', margin: '#120604', marginW: 0.12 });
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.fillRect(w * 0.975, 0, w * 0.02, h);
    },
  },

  betta: {
    id: 'betta', size: 1.55, glint: 1.0, scaleEdge: 0.16,
    profile: [[0, 0.015, 0.015], [0.04, 0.09, 0.07], [0.14, 0.16, 0.1], [0.34, 0.2, 0.105], [0.6, 0.18, 0.085], [0.8, 0.13, 0.055], [1.0, 0.1, 0.03]],
    eye: { t: 0.1, y: 0.035, r: 0.05, iris: '#3a4bb8', ring: '#0c0f2a' },
    pectoralHz: 6, finFlow: 0.11, roughness: 0.3, metalness: 0.0, clearcoat: 0.7, iridescence: 0.75, finIridescence: 0.6,
    paintRough: (g, w, h) => { g.fillStyle = 'rgb(0,90,120)'; g.fillRect(0, 0, w, h); },
    fins: [
      { base: [[-0.02, 0.16], [-0.46, 0.1]], edge: [[-0.03, 0.2], [-0.2, 0.42], [-0.5, 0.52], [-0.72, 0.42], [-0.66, 0.12]], ns: 10, nu: 18 },
      { base: [[0.22, -0.15], [-0.1, -0.15], [-0.47, -0.08]], edge: [[0.2, -0.2], [0.05, -0.48], [-0.25, -0.62], [-0.58, -0.6], [-0.74, -0.32], [-0.6, -0.1]], ns: 10, nu: 20 },
      { base: [[-0.47, 0.09], [-0.5, 0], [-0.47, -0.09]], edge: [[-0.5, 0.12], [-0.72, 0.5], [-1.05, 0.55], [-1.32, 0.3], [-1.38, -0.05], [-1.3, -0.42], [-1.02, -0.66], [-0.72, -0.5], [-0.5, -0.12]], tail: true, ns: 14, nu: 22 },
      { base: [[0.22, 0.0], [0.17, -0.05]], edge: [[0.21, -0.01], [0.08, -0.06], [0.1, -0.02]], kind: 1, side: 1, z: 0.09 },
      { base: [[0.22, 0.0], [0.17, -0.05]], edge: [[0.21, -0.01], [0.08, -0.06], [0.1, -0.02]], kind: 1, side: -1, z: 0.09 },
      { base: [[0.2, -0.14], [0.16, -0.15]], edge: [[0.2, -0.16], [0.0, -0.48], [0.12, -0.18]], kind: 1, side: 1, z: 0.03, splay: 0.06 },
      { base: [[0.2, -0.14], [0.16, -0.15]], edge: [[0.2, -0.16], [0.0, -0.48], [0.12, -0.18]], kind: 1, side: -1, z: 0.03, splay: 0.06 },
    ],
    paintBody(g, w, h) {
      side(g, w, h, (s, W, H) => {
        vgrad(s, W, H, [[0, '#1b2a8a'], [0.45, '#2f4fd6'], [1, '#5a5fc8']]);
        hgrad(s, W, H, [[0, '#1a1650'], [0.18, 'rgba(26,22,80,0)'], [0.7, 'rgba(160,80,200,0)'], [1, 'rgba(170,80,210,0.7)']], 1);
        // iridescent scale glints
        const rnd = mulberry32(8);
        for (let i = 0; i < 900; i++) {
          const x = rnd() * W, y = rnd() * H;
          s.fillStyle = `hsla(${200 + rnd() * 60}, 90%, ${60 + rnd() * 20}%, ${0.15 + rnd() * 0.2})`;
          s.beginPath(); s.ellipse(x, y, 4 + rnd() * 4, 2 + rnd() * 3, 0, 0, Math.PI * 2); s.fill();
        }
        scaleShade(s, W, H, 0.12);
      });
    },
    paintFin(g, w, h) {
      finBase(g, w, h, { base: '#3a4fe0', mid: '#8a63ff', edge: '#ff8fd0', alphaBase: 0.92, alphaEdge: 0.55, rays: 40, rayColor: 'rgba(200,40,90,0.35)' });
      // fine iridescent streaks
      const rnd = mulberry32(4);
      g.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 160; i++) { g.strokeStyle = `hsla(${210 + rnd() * 110},90%,70%,0.18)`; const y = rnd() * h; g.beginPath(); g.moveTo(rnd() * w * 0.3, y); g.lineTo(w * (0.5 + rnd() * 0.5), y + (rnd() - 0.5) * 6); g.stroke(); }
      g.globalCompositeOperation = 'source-over';
    },
  },

  angel: {
    id: 'angel', size: 1.6, glint: 0.8, scaleEdge: 0.12,
    profile: [[0, 0.02, 0.015, -0.01], [0.05, 0.13, 0.045, 0.0], [0.18, 0.27, 0.065, 0.02], [0.38, 0.33, 0.07, 0.0], [0.58, 0.28, 0.06, -0.01], [0.78, 0.17, 0.042, 0.0], [1.0, 0.09, 0.022, 0.0]],
    eye: { t: 0.12, y: 0.05, r: 0.05, iris: '#c23a2a', ring: '#2a0a06', forward: 0.15 },
    pectoralHz: 5, finFlow: 0.05, roughness: 0.25, metalness: 0.25, clearcoat: 0.6, iridescence: 0.5, finIridescence: 0.2,
    fins: [
      { base: [[0.2, 0.3], [-0.05, 0.32], [-0.42, 0.13]], edge: [[0.18, 0.33], [0.0, 0.55], [-0.3, 0.95], [-0.48, 1.0], [-0.52, 0.5], [-0.46, 0.14]], ns: 10, nu: 18 },
      { base: [[0.1, -0.3], [-0.1, -0.29], [-0.42, -0.13]], edge: [[0.08, -0.34], [-0.06, -0.6], [-0.32, -1.0], [-0.5, -1.05], [-0.52, -0.5], [-0.46, -0.14]], ns: 10, nu: 18 },
      { base: [[-0.48, 0.08], [-0.5, 0], [-0.48, -0.08]], edge: [[-0.5, 0.09], [-0.78, 0.36], [-0.72, 0.12], [-0.74, 0], [-0.72, -0.12], [-0.78, -0.36], [-0.5, -0.09]], tail: true, ns: 8, nu: 18 },
      { base: [[0.22, -0.06], [0.18, -0.1]], edge: [[0.21, -0.07], [0.06, -0.14], [0.1, -0.08]], kind: 1, side: 1, z: 0.07 },
      { base: [[0.22, -0.06], [0.18, -0.1]], edge: [[0.21, -0.07], [0.06, -0.14], [0.1, -0.08]], kind: 1, side: -1, z: 0.07 },
      { base: [[0.22, -0.26], [0.2, -0.27]], edge: [[0.21, -0.28], [0.05, -0.9], [0.0, -1.05], [0.19, -0.28]], kind: 1, side: 1, z: 0.02, splay: 0.03, nu: 6 },
      { base: [[0.22, -0.26], [0.2, -0.27]], edge: [[0.21, -0.28], [0.05, -0.9], [0.0, -1.05], [0.19, -0.28]], kind: 1, side: -1, z: 0.02, splay: 0.03, nu: 6 },
    ],
    paintRough: (g, w, h) => { g.fillStyle = 'rgb(0,70,150)'; g.fillRect(0, 0, w, h); },
    paintBody(g, w, h) {
      side(g, w, h, (s, W, H) => {
        vgrad(s, W, H, [[0, '#b9b08a'], [0.25, '#e8e6dc'], [0.7, '#f4f4f0'], [1, '#d9d8d2']]);
        hgrad(s, W, H, [[0, 'rgba(210,160,60,0.5)'], [0.25, 'rgba(210,160,60,0)']]);
        const bar = (u, wd, a = 0.9) => { s.save(); s.globalAlpha = a; s.fillStyle = '#121212'; s.beginPath(); s.moveTo((u - wd / 2) * W, 0); s.quadraticCurveTo((u - wd / 2 - 0.02) * W, H / 2, (u - wd / 2) * W, H); s.lineTo((u + wd / 2) * W, H); s.quadraticCurveTo((u + wd / 2 - 0.02) * W, H / 2, (u + wd / 2) * W, 0); s.fill(); s.restore(); };
        bar(0.12, 0.05); bar(0.4, 0.08); bar(0.72, 0.06, 0.75); bar(0.97, 0.05, 0.6);
        scaleShade(s, W, H, 0.06);
        grain(s, W, H, 300, '#ffffff', 5, 1, 2, 0.25);
      });
    },
    paintFin(g, w, h) {
      finBase(g, w, h, { base: 'rgba(230,230,225,1)', mid: 'rgba(210,210,210,1)', edge: 'rgba(240,240,240,1)', alphaBase: 0.55, alphaEdge: 0.25, rays: 26, rayColor: 'rgba(0,0,0,0.3)' });
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(10,10,10,0.7)';
      g.fillRect(0, h * 0.62, w, h * 0.12); // bar continuing into the fin
      g.globalCompositeOperation = 'source-over';
    },
  },

  puffer: {
    id: 'puffer', size: 1.45, glint: 0.12, scaleEdge: 0.02,
    profile: [[0, 0.04, 0.04, -0.02], [0.05, 0.15, 0.14, -0.01], [0.18, 0.27, 0.26, 0.0], [0.38, 0.31, 0.29, -0.01], [0.58, 0.26, 0.23, 0.0], [0.8, 0.14, 0.11, 0.02], [1.0, 0.075, 0.045, 0.02]],
    belly: 1.12,
    eye: { t: 0.15, y: 0.1, r: 0.085, iris: '#2fa36a', ring: '#06301b', forward: 0.35, scale: 1.12 },
    pectoralHz: 14, finFlow: 0.03, roughness: 0.5, clearcoat: 0.4, iridescence: 0.05,
    fins: [
      { base: [[-0.28, 0.2], [-0.42, 0.12]], edge: [[-0.27, 0.22], [-0.34, 0.34], [-0.46, 0.3], [-0.45, 0.14]], ns: 5, nu: 8 },
      { base: [[-0.28, -0.18], [-0.42, -0.1]], edge: [[-0.27, -0.2], [-0.34, -0.3], [-0.46, -0.27], [-0.45, -0.12]], ns: 5, nu: 8 },
      { base: [[-0.48, 0.07], [-0.5, 0.02], [-0.48, -0.05]], edge: [[-0.5, 0.08], [-0.63, 0.17], [-0.73, 0.1], [-0.74, 0.0], [-0.7, -0.1], [-0.6, -0.12], [-0.5, -0.06]], tail: true, ns: 6 },
      { base: [[0.12, 0.06], [0.08, -0.04]], edge: [[0.11, 0.08], [0.02, 0.1], [-0.04, 0.02], [0.02, -0.06]], kind: 1, side: 1, z: 0.27, splay: 0.06 },
      { base: [[0.12, 0.06], [0.08, -0.04]], edge: [[0.11, 0.08], [0.02, 0.1], [-0.04, 0.02], [0.02, -0.06]], kind: 1, side: -1, z: 0.27, splay: 0.06 },
    ],
    paintBody(g, w, h) {
      side(g, w, h, (s, W, H) => {
        vgrad(s, W, H, [[0, '#8f7f3e'], [0.38, '#c9b56a'], [0.6, '#efe7c8'], [0.75, '#fbfaf3'], [1, '#ffffff']]);
        // spots on the back and flanks
        const rnd = mulberry32(12);
        for (let i = 0; i < 160; i++) {
          const x = rnd() * W, y = rnd() * H * 0.62;
          const r = 4 + rnd() * 10;
          s.fillStyle = `rgba(${50 + rnd() * 30},${38 + rnd() * 20},${18},${0.75})`;
          s.beginPath(); s.ellipse(x, y, r * 1.3, r, 0, 0, Math.PI * 2); s.fill();
        }
        // yellow cheek wash
        s.fillStyle = 'rgba(255,214,90,0.35)'; s.beginPath(); s.ellipse(W * 0.2, H * 0.6, W * 0.12, H * 0.18, 0, 0, Math.PI * 2); s.fill();
        grain(s, W, H, 800, '#3a2a10', 9, 0.6, 1.6, 0.18);
      });
    },
    paintFin(g, w, h) {
      finBase(g, w, h, { base: '#d9c890', mid: '#e8dcb0', edge: '#f4ecd0', alphaBase: 0.75, alphaEdge: 0.35, rays: 14 });
    },
  },

  neon: {
    id: 'neon', size: 0.7, glint: 0.9, scaleEdge: 0.08,
    profile: [[0, 0.015, 0.015], [0.05, 0.09, 0.06], [0.22, 0.16, 0.08], [0.5, 0.155, 0.075], [0.75, 0.1, 0.05], [1.0, 0.065, 0.025]],
    eye: { t: 0.1, y: 0.03, r: 0.06, iris: '#9ab8c8', ring: '#1a2a33', scale: 1.18 },
    pectoralHz: 12, finFlow: 0.02, roughness: 0.3, clearcoat: 0.5, iridescence: 0.6, scaleRepeat: [14, 6],
    paintRough: (g, w, h) => {
      // metal + smooth along the electric stripe so it flashes in the light
      g.fillStyle = 'rgb(0,110,0)'; g.fillRect(0, 0, w, h);
      side(g, w, h, (s, W, H) => { s.fillStyle = 'rgb(0,40,230)'; s.fillRect(W * 0.08, H * 0.34, W * 0.72, H * 0.16); });
    },
    fins: [
      { base: [[-0.02, 0.15], [-0.14, 0.12]], edge: [[-0.03, 0.17], [-0.1, 0.3], [-0.18, 0.2], [-0.15, 0.12]], ns: 4, nu: 6 },
      { base: [[-0.14, -0.13], [-0.4, -0.08]], edge: [[-0.15, -0.16], [-0.24, -0.25], [-0.42, -0.14], [-0.41, -0.08]], ns: 4, nu: 8 },
      { base: [[-0.48, 0.06], [-0.5, 0], [-0.48, -0.06]], edge: [[-0.5, 0.06], [-0.72, 0.22], [-0.64, 0.05], [-0.62, 0], [-0.64, -0.05], [-0.72, -0.22], [-0.5, -0.06]], tail: true, ns: 6 },
    ],
    paintBody(g, w, h) {
      side(g, w, h, (s, W, H) => {
        vgrad(s, W, H, [[0, '#6b6640'], [0.3, '#8c8a6a'], [0.42, '#3a3c3a'], [0.55, '#d9dbe0'], [1, '#f6f7fa']]);
        // electric stripe
        const gr = s.createLinearGradient(0, H * 0.33, 0, H * 0.52);
        gr.addColorStop(0, 'rgba(40,220,255,0)'); gr.addColorStop(0.3, '#20e0ff'); gr.addColorStop(0.7, '#1a7dff'); gr.addColorStop(1, 'rgba(30,90,255,0)');
        s.fillStyle = gr; s.beginPath(); s.moveTo(W * 0.08, H * 0.38); s.lineTo(W * 0.82, H * 0.36); s.lineTo(W * 0.82, H * 0.5); s.lineTo(W * 0.08, H * 0.48); s.fill();
        // red rear belly
        const rg = s.createLinearGradient(W * 0.38, 0, W * 0.5, 0);
        rg.addColorStop(0, 'rgba(230,30,40,0)'); rg.addColorStop(1, 'rgba(230,30,40,1)');
        s.fillStyle = rg; s.fillRect(W * 0.38, H * 0.5, W * 0.62, H * 0.5);
        scaleShade(s, W, H, 0.06);
      });
    },
    paintFin(g, w, h) {
      finBase(g, w, h, { base: '#e8eef0', mid: '#e0e8ea', edge: '#f2f6f7', alphaBase: 0.35, alphaEdge: 0.15, rays: 12, rayColor: 'rgba(255,255,255,0.4)' });
    },
  },
};
