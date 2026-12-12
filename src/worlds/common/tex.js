import * as THREE from 'three';
import { fbmField, normalMapFromHeight, mulberry32 } from '../../core/textures.js';

/**
 * Procedural texture kit for the land worlds: bark, planks, stone, soil and
 * moss, leaves, fur. Everything is painted into canvases at start-up and
 * cached, so switching worlds back and forth costs nothing.
 */
const cache = new Map();
function cached(key, make) { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); }

function toTex(c, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const hex = (c) => new THREE.Color(c);

/** colour + normal pair from a height field and a palette function */
function fromField(size, height, paint, strength) {
  const c = canvas(size, size);
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const [r, gg, b] = paint(i, height[i]);
    img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return { map: toTex(c), normal: normalMapFromHeight(height, size, strength) };
}

export function barkTextures() {
  return cached('bark', () => {
    const n = 256;
    const f = fbmField(n, { octaves: 5, base: 4, seed: 71, persistence: 0.55 });
    const g2 = fbmField(n, { octaves: 3, base: 2, seed: 72 });
    const h = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      // vertical furrows that wander
      const u = x / n + g2[i] * 0.25 + f[i] * 0.05;
      const ridge = Math.abs(Math.sin(u * Math.PI * 9));
      h[i] = ridge * 0.6 + f[i] * 0.4;
    }
    const lo = hex('#2f2219'), hi = hex('#7a634c'), moss = hex('#4f6b2a');
    return fromField(n, h, (i, v) => {
      const c = lo.clone().lerp(hi, Math.pow(v, 1.3));
      if (g2[i] > 0.62) c.lerp(moss, (g2[i] - 0.62) * 2.2);
      return [c.r * 255, c.g * 255, c.b * 255];
    }, 4);
  });
}

/** the inside of a hollow trunk: warm heartwood with long fibres, growth bands and soft rot pockets */
export function heartwoodTextures() {
  return cached('heartwood', () => {
    const n = 512;
    const f = fbmField(n, { octaves: 5, base: 5, seed: 91, persistence: 0.55 });
    const g2 = fbmField(n, { octaves: 3, base: 2, seed: 92 });
    const g3 = fbmField(n, { octaves: 4, base: 8, seed: 93 });
    const h = new Float32Array(n * n), fib = new Float32Array(n * n);
    const rnd = mulberry32(94);
    const ph = Array.from({ length: 64 }, () => rnd());
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const u = x / n + g2[i] * 0.18 + f[i] * 0.03;
      // fine vertical fibres plus broader wandering ridges
      const k = Math.floor(u * 64 * 3) & 63;
      const fibre = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 70 + ph[k] * 6);
      const ridge = 1 - Math.abs(Math.sin(u * Math.PI * 7));
      fib[i] = fibre;
      const pocket = Math.max(0, g3[i] - 0.6) * 2.5; // rotted hollows
      h[i] = ridge * 0.3 + fibre * 0.06 + f[i] * 0.64 - pocket * 0.6;
    }
    const lo = hex('#5e4a3a'), mid = hex('#957a60'), hi = hex('#c8b090'), rot = hex('#33261c'), moss = hex('#5a7a2c');
    return fromField(n, h, (i, v) => {
      const c = lo.clone().lerp(mid, THREE.MathUtils.clamp(v * 1.4, 0, 1)).lerp(hi, THREE.MathUtils.clamp((v - 0.55) * 2, 0, 1));
      c.multiplyScalar(0.95 + fib[i] * 0.07);
      const pocket = Math.max(0, g3[i] - 0.6) * 2.5;
      if (pocket > 0) c.lerp(rot, Math.min(0.55, pocket * 0.9));
      if (g2[i] > 0.66) c.lerp(moss, Math.min(0.8, (g2[i] - 0.66) * 3));
      return [c.r * 255, c.g * 255, c.b * 255];
    }, 3.5);
  });
}

/** irregular dressed stone blocks (castle walls, flagstones): varied sizes, rounded arrises, deep mortar, per-block colour */
export function ashlarTextures({ key = 'ashlar', lo = '#5a5048', hi = '#a89a88', mortar = '#2a221c', rows = [6, 9], cols = [2.5, 5], warm = 0.08, seed = 5, moss = null } = {}) {
  return cached(key, () => {
    const n = 512;
    const rnd = mulberry32(seed);
    const f = fbmField(n, { octaves: 6, base: 6, seed: seed + 100, persistence: 0.55 });
    const g2 = fbmField(n, { octaves: 3, base: 3, seed: seed + 101 });
    // rows of random height that tile exactly
    const nr = rows[0] + Math.floor(rnd() * (rows[1] - rows[0] + 1));
    let hs = Array.from({ length: nr }, () => 0.55 + rnd() * 0.9); const hsum = hs.reduce((a, b) => a + b, 0); hs = hs.map((v) => (v / hsum) * n);
    const rowY = [0]; for (const v of hs) rowY.push(rowY[rowY.length - 1] + v);
    const rowsB = hs.map(() => {
      const nc = Math.max(2, Math.round(cols[0] + rnd() * (cols[1] - cols[0])));
      let ws = Array.from({ length: nc }, () => 0.35 + rnd() * 1.3); const ws0 = ws.reduce((a, b) => a + b, 0); ws = ws.map((v) => (v / ws0) * n);
      const xs = [0]; for (const v of ws) xs.push(xs[xs.length - 1] + v);
      const off = rnd() * n;
      return { xs, off, tint: ws.map(() => [0.75 + rnd() * 0.45, (rnd() - 0.5) * warm]) };
    });
    const h = new Float32Array(n * n), info = new Float32Array(n * n * 2), mort = new Uint8Array(n * n);
    let r = 0;
    for (let y = 0; y < n; y++) {
      while (y >= rowY[r + 1]) r++;
      const R = rowsB[r], ly = Math.min(y - rowY[r], rowY[r + 1] - y);
      let c = 0;
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        const xx = (x + R.off) % n;
        while (c > 0 && xx < R.xs[c]) c--;
        while (xx >= R.xs[c + 1]) c++;
        const lx = Math.min(xx - R.xs[c], R.xs[c + 1] - xx);
        const e = Math.min(lx, ly) + (f[i] - 0.5) * 6;
        const bevel = THREE.MathUtils.smoothstep(e, 2, 10);
        if (e < 2.5) mort[i] = 1;
        h[i] = mort[i] ? 0.05 + f[i] * 0.1 : 0.35 + bevel * 0.45 + (f[i] - 0.5) * 0.35;
        info[i * 2] = R.tint[c][0]; info[i * 2 + 1] = R.tint[c][1];
      }
    }
    const L = hex(lo), Hh = hex(hi), M = hex(mortar), Mo = moss ? hex(moss) : null, c = new THREE.Color();
    return fromField(n, h, (i, v) => {
      if (mort[i]) c.copy(M).multiplyScalar(0.8 + f[i] * 0.5);
      else {
        c.copy(L).lerp(Hh, THREE.MathUtils.clamp(f[i] * 0.9 + (h[i] - 0.5) * 0.6, 0, 1)).multiplyScalar(info[i * 2]);
        c.offsetHSL(info[i * 2 + 1] * 0.1, info[i * 2 + 1], 0);
        if (g2[i] > 0.6) c.multiplyScalar(1 - (g2[i] - 0.6) * 0.8); // weathered stains
      }
      if (Mo && g2[i] < 0.3) c.lerp(Mo, Math.min(0.7, (0.3 - g2[i]) * 3.5) * (mort[i] ? 1 : 0.5));
      return [Math.min(255, c.r * 255), Math.min(255, c.g * 255), Math.min(255, c.b * 255)];
    }, 5);
  });
}

export function plankTextures(tone = '#8a5a34') {
  return cached('planks' + tone, () => {
    const n = 256;
    const f = fbmField(n, { octaves: 5, base: 4, seed: 81 });
    const rnd = mulberry32(5);
    const h = new Float32Array(n * n);
    const planks = 4;
    const shade = Array.from({ length: planks }, () => 0.85 + rnd() * 0.3);
    const base = hex(tone);
    const cols = new Float32Array(n * n * 3);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const p = Math.floor((x / n) * planks);
      const px = ((x / n) * planks) % 1;
      const gap = px < 0.035 || px > 0.965 ? 1 : 0;
      const grain = Math.sin((x / n) * 220 + f[i] * 18 + p * 7) * 0.5 + 0.5;
      h[i] = gap ? 0 : 0.6 + grain * 0.12 + f[i] * 0.2;
      const k = gap ? 0.35 : shade[p] * (0.82 + grain * 0.12 + f[i] * 0.2);
      cols[i * 3] = base.r * k; cols[i * 3 + 1] = base.g * k; cols[i * 3 + 2] = base.b * k;
    }
    return fromField(n, h, (i) => [cols[i * 3] * 255, cols[i * 3 + 1] * 255, cols[i * 3 + 2] * 255], 3);
  });
}

export function stoneTextures({ key = 'stone', lo = '#3d3a37', hi = '#8d8680', bricks = false, mortar = '#2a2522', moss = null } = {}) {
  return cached(key, () => {
    const n = 512;
    const f = fbmField(n, { octaves: 6, base: 4, seed: 91, persistence: 0.55 });
    const g2 = fbmField(n, { octaves: 3, base: 3, seed: 92 });
    const h = new Float32Array(n * n);
    const rnd = mulberry32(3);
    const tint = [];
    for (let k = 0; k < 64; k++) tint.push(0.8 + rnd() * 0.4);
    const L = hex(lo), Hh = hex(hi), M = hex(mortar), Mo = moss ? hex(moss) : null;
    const isMortar = new Uint8Array(n * n);
    const brickId = new Uint16Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = y * n + x;
      let v = f[i];
      if (bricks) {
        const rows = 8, bh = n / rows;
        const row = Math.floor(y / bh);
        const off = (row % 2) * 0.5;
        const bw = n / 4;
        const col = Math.floor(x / bw + off);
        const lx = ((x / bw + off) % 1), ly = (y / bh) % 1;
        const edge = Math.min(lx, 1 - lx, ly * 0.5, (1 - ly) * 0.5) + (f[i] - 0.5) * 0.05;
        brickId[i] = (row * 7 + col * 13) % 64;
        if (edge < 0.04) { isMortar[i] = 1; v = 0.1 + f[i] * 0.1; }
        else v = 0.55 + Math.min(edge, 0.12) * 2.5 + (f[i] - 0.5) * 0.5;
      }
      h[i] = v;
    }
    return fromField(n, h, (i, v) => {
      let c;
      if (isMortar[i]) c = M.clone().multiplyScalar(0.8 + f[i] * 0.4);
      else c = L.clone().lerp(Hh, THREE.MathUtils.clamp(f[i] * 1.2 - 0.1, 0, 1)).multiplyScalar(bricks ? tint[brickId[i]] : 1);
      if (Mo && g2[i] > 0.58) c.lerp(Mo, Math.min(1, (g2[i] - 0.58) * 3));
      return [Math.min(255, c.r * 255), Math.min(255, c.g * 255), Math.min(255, c.b * 255)];
    }, bricks ? 5 : 3.5);
  });
}

export function soilTextures() {
  return cached('soil', () => {
    const n = 512;
    const f = fbmField(n, { octaves: 6, base: 6, seed: 61, persistence: 0.6 });
    const g2 = fbmField(n, { octaves: 4, base: 3, seed: 62 });
    const rnd = mulberry32(9);
    const dirt = hex('#4a3524'), dirt2 = hex('#6b4e33'), moss = hex('#5d7a2a'), moss2 = hex('#8fa83c');
    const h = new Float32Array(n * n);
    const speck = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) { speck[i] = rnd(); h[i] = f[i] * 0.7 + (g2[i] > 0.5 ? (g2[i] - 0.5) * 0.8 : 0) + (speck[i] > 0.97 ? 0.3 : 0); }
    return fromField(n, h, (i) => {
      const c = dirt.clone().lerp(dirt2, f[i]);
      const m = THREE.MathUtils.smoothstep(g2[i], 0.42, 0.6);
      c.lerp(moss.clone().lerp(moss2, f[i] * 0.8), m);
      if (speck[i] > 0.985) c.multiplyScalar(1.4);
      if (speck[i] < 0.02) c.multiplyScalar(0.6);
      return [c.r * 255, c.g * 255, c.b * 255];
    }, 3);
  });
}

/** fine, directional fur strands as a normal map (for sheen + softness) */
export function furNormal() {
  return cached('fur', () => {
    const n = 256;
    const rnd = mulberry32(17);
    const h = new Float32Array(n * n);
    for (let s = 0; s < 5200; s++) {
      const x0 = rnd() * n, y0 = rnd() * n, len = 4 + rnd() * 10, a = -Math.PI / 2 + (rnd() - 0.5) * 0.6;
      const v = 0.4 + rnd() * 0.6;
      for (let k = 0; k < len; k++) {
        const x = Math.floor(x0 + Math.cos(a) * k + n) % n, y = Math.floor(y0 + Math.sin(a) * k + n) % n;
        h[y * n + x] = Math.max(h[y * n + x], v * (1 - k / len * 0.5));
      }
    }
    return normalMapFromHeight(h, n, 1.6);
  });
}

/** scales for the dragon */
export function scaleNormal() {
  return cached('scales', () => {
    const n = 256;
    const h = new Float32Array(n * n);
    const rows = 16, cols = 12;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const r = (y / n) * rows;
      const row = Math.floor(r);
      const c = (x / n) * cols + (row % 2) * 0.5;
      const lx = (c % 1) - 0.5, ly = (r % 1);
      const d = Math.sqrt(lx * lx * 1.4 + (ly - 0.15) ** 2);
      h[y * n + x] = Math.max(0, 1 - d * 1.6) ** 0.7;
    }
    return normalMapFromHeight(h, n, 3);
  });
}

/**
 * Leaf atlas: one canvas, several leaf shapes side by side (alpha masked).
 * Returns { map, cells } where cells[name] = [u0, u1].
 */
export function leafAtlas() {
  return cached('leaves', () => {
    const cw = 256, ch = 512;
    const kinds = ['broad', 'monstera', 'fern', 'palm', 'heart', 'grass'];
    const c = canvas(cw * kinds.length, ch);
    const g = c.getContext('2d');
    const rnd = mulberry32(33);
    kinds.forEach((k, idx) => {
      g.save();
      g.translate(idx * cw + cw / 2, ch);
      drawLeaf(g, k, cw, ch, rnd);
      g.restore();
    });
    const map = toTex(c, { repeat: false });
    map.generateMipmaps = true;
    const cells = {};
    kinds.forEach((k, i) => (cells[k] = [i / kinds.length, (i + 1) / kinds.length]));
    return { map, cells };
  });
}

function drawLeaf(g, kind, w, h, rnd) {
  const green = (l, s = 55, hue = 110) => `hsl(${hue + (rnd() - 0.5) * 14}, ${s}%, ${l}%)`;
  const veins = (x0, y0, x1, y1, n, spread) => {
    g.strokeStyle = 'rgba(220,255,170,0.35)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.lineWidth = 1.4; g.strokeStyle = 'rgba(210,255,170,0.22)';
    for (let i = 1; i < n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x - spread * 0.6, y - 18, x - spread, y - 34); g.stroke();
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + spread * 0.6, y - 18, x + spread, y - 34); g.stroke();
    }
  };
  const shade = (path) => {
    const grd = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    grd.addColorStop(0, 'rgba(0,0,0,0.25)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.08)'); grd.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = grd; g.fill(path);
  };
  if (kind === 'broad' || kind === 'heart' || kind === 'monstera') {
    const p = new Path2D();
    const wid = kind === 'heart' ? 0.46 : 0.4;
    p.moveTo(0, -6);
    p.bezierCurveTo(w * wid, -h * 0.1, w * wid * 1.05, -h * 0.7, 0, -h * 0.98);
    p.bezierCurveTo(-w * wid * 1.05, -h * 0.7, -w * wid, -h * 0.1, 0, -6);
    g.fillStyle = kind === 'monstera' ? green(26, 60, 120) : kind === 'heart' ? green(30, 55, 100) : green(33, 58, 105);
    g.fill(p);
    shade(p);
    veins(0, -6, 0, -h * 0.95, 9, w * 0.3);
    if (kind === 'monstera') {
      // fenestrations
      g.globalCompositeOperation = 'destination-out';
      for (let i = 1; i < 7; i++) {
        const y = -h * (0.15 + i * 0.11);
        for (const s of [-1, 1]) {
          g.beginPath(); g.ellipse(s * w * 0.2, y, w * 0.08, 10, s * 0.6, 0, Math.PI * 2); g.fill();
          g.beginPath(); g.moveTo(s * w * 0.3, y - 6); g.lineTo(s * w * 0.48, y - 30); g.lineTo(s * w * 0.48, y - 18); g.closePath(); g.fill();
        }
      }
      g.globalCompositeOperation = 'source-over';
    }
  } else if (kind === 'fern') {
    g.strokeStyle = green(28); g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -h * 0.97); g.stroke();
    for (let i = 0; i < 26; i++) {
      const t = i / 26, y = -h * (0.05 + t * 0.9), len = w * 0.46 * Math.sin((1 - t) * Math.PI * 0.85 + 0.25);
      for (const s of [-1, 1]) {
        const p = new Path2D();
        p.moveTo(0, y); p.quadraticCurveTo(s * len * 0.5, y - 14, s * len, y - 22); p.quadraticCurveTo(s * len * 0.5, y - 2, 0, y + 6);
        g.fillStyle = green(30 + rnd() * 8, 55); g.fill(p);
      }
    }
  } else if (kind === 'palm') {
    g.strokeStyle = green(30); g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -h * 0.97); g.stroke();
    for (let i = 0; i < 18; i++) {
      const t = i / 18, y = -h * (0.08 + t * 0.88), len = w * 0.5 * (1 - t * 0.6);
      for (const s of [-1, 1]) {
        const p = new Path2D();
        p.moveTo(0, y); p.quadraticCurveTo(s * len * 0.6, y - 30, s * len, y - 70); p.quadraticCurveTo(s * len * 0.55, y - 20, 0, y + 10);
        g.fillStyle = green(32 + rnd() * 10, 50, 100); g.fill(p);
      }
    }
  } else if (kind === 'grass') {
    for (let i = 0; i < 14; i++) {
      const x = (rnd() - 0.5) * w * 0.7, top = -h * (0.5 + rnd() * 0.48), bend = (rnd() - 0.5) * w * 0.5;
      const p = new Path2D();
      p.moveTo(x - 7, 0); p.quadraticCurveTo(x + bend * 0.3, top * 0.6, x + bend, top); p.quadraticCurveTo(x + bend * 0.3 + 4, top * 0.6, x + 7, 0);
      g.fillStyle = green(30 + rnd() * 16, 50, 95 + rnd() * 20); g.fill(p);
    }
  }
}

/** plain gradient strip, handy as a map for "fur fades to belly" etc. */
export function gradientTex(stops, { w = 4, h = 128, horizontal = false } = {}) {
  const key = 'grad' + JSON.stringify(stops) + horizontal;
  return cached(key, () => {
    const c = canvas(horizontal ? h : w, horizontal ? w : h);
    const g = c.getContext('2d');
    const grd = horizontal ? g.createLinearGradient(0, 0, h, 0) : g.createLinearGradient(0, 0, 0, h);
    stops.forEach(([o, col]) => grd.addColorStop(o, col));
    g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
    return toTex(c, { repeat: false });
  });
}

export { canvas, toTex };

/**
 * A terrarium-style soil cross-section (1024x256 canvas): strata, shaded pebbles, roots with
 * rootlets, a grassy lip. Options add a worm tunnel, buried treasures or custom drawing.
 */
export function soilSectionCanvas({ pal = [[0, '#2c2014'], [0.3, '#3a2a1a'], [0.55, '#4a3a26'], [0.8, '#3e2e20'], [1, '#2a1c12']], worm = true, treasure = false, extra = null, rootCol = '190,150,100', lipCol = ['#3a5a1c', 70, 110, 30], pebbles = true } = {}) {
    // drawn like a terrarium side view: grassy lip, dark topsoil full of fine rootlets, sandy middle with
    // shaded pebbles, clay at the bottom, a worm tunnel and a few things Pip would love to dig up
  const EW = 1024, EH = 256, ec = canvas(EW, EH), g = ec.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, EH);
    pal.forEach(([o, c]) => grd.addColorStop(o, c));
    g.fillStyle = grd; g.fillRect(0, 0, EW, EH);
    for (let i = 0; i < 9000; i++) { const y = Math.random() * EH; g.fillStyle = `rgba(${90 + Math.random() * 90 | 0},${70 + Math.random() * 60 | 0},${50 + Math.random() * 40 | 0},${0.15 + Math.random() * 0.3})`; g.fillRect(Math.random() * EW, y, 1 + Math.random() * 2, 1 + Math.random() * 1.5); }
    // wavy strata lines
    for (let k = 0; k < 5; k++) { const y0 = 50 + k * 42 + Math.random() * 10; g.strokeStyle = `rgba(${k % 2 ? 150 : 40},${k % 2 ? 120 : 28},${k % 2 ? 80 : 18},0.25)`; g.lineWidth = 2 + Math.random() * 3; g.beginPath(); for (let x = 0; x <= EW; x += 16) g.lineTo(x, y0 + Math.sin(x * 0.01 + k) * 5 + Math.sin(x * 0.037 + k * 2) * 2); g.stroke(); }
    // pebbles: lit from above, a dark contact shadow below
    for (let i = 0; i < 100; i++) {
      const x = Math.random() * EW, y = 70 + Math.random() * 180, rx = 3 + Math.random() * 12, ry = rx * (0.55 + Math.random() * 0.3), l = 110 + Math.random() * 90;
      g.fillStyle = 'rgba(10,6,2,0.5)'; g.beginPath(); g.ellipse(x + 1, y + ry * 0.5, rx, ry * 0.8, 0, 0, 7); g.fill();
      const pg = g.createRadialGradient(x - rx * 0.3, y - ry * 0.4, 1, x, y, rx);
      const tr = 0.9 + Math.random() * 0.25, tb = 0.6 + Math.random() * 0.25; pg.addColorStop(0, `rgb(${l * tr | 0},${l * 0.88 | 0},${l * tb | 0})`); pg.addColorStop(0.6, `rgb(${l * tr * 0.7 | 0},${l * 0.6 | 0},${l * tb * 0.65 | 0})`); pg.addColorStop(1, `rgb(${l * 0.35 | 0},${l * 0.3 | 0},${l * 0.22 | 0})`);
      g.fillStyle = pg; g.beginPath(); g.ellipse(x, y, rx, ry, (Math.random() - 0.5) * 0.6, 0, 7); g.fill();
    }
    // roots: thick ones tapering down, with hair rootlets
    for (let i = 0; i < 18; i++) {
      let x = Math.random() * EW, y = 0, w = 2 + Math.random() * 4;
      for (let k = 0; k < 14 && w > 0.4; k++) {
        const nx = x + (Math.random() - 0.5) * 30, ny = y + 10 + Math.random() * 14;
        g.strokeStyle = `rgba(${rootCol},0.75)`; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        if (Math.random() < 0.5) { g.strokeStyle = `rgba(${rootCol},0.35)`; g.lineWidth = 0.7; g.beginPath(); g.moveTo(nx, ny); g.lineTo(nx + (Math.random() - 0.5) * 24, ny + 6 + Math.random() * 10); g.stroke(); }
        x = nx; y = ny; w *= 0.86;
      }
    }
    // a worm tunnel and its worm
    if (worm) { g.strokeStyle = 'rgba(20,12,6,0.7)'; g.lineWidth = 7; g.beginPath(); g.moveTo(600, 90); g.bezierCurveTo(660, 120, 620, 170, 700, 190); g.stroke();
      g.strokeStyle = '#c87a6a'; g.lineWidth = 4.5; g.beginPath(); g.moveTo(655, 150); g.bezierCurveTo(650, 165, 665, 180, 690, 186); g.stroke(); }
    // buried treasures: an acorn, a brass button, a blue marble
    if (treasure) { const ac = (x, y) => { g.fillStyle = '#8a5a2a'; g.beginPath(); g.ellipse(x, y + 4, 6, 8, 0, 0, 7); g.fill(); g.fillStyle = '#5a3a1a'; g.beginPath(); g.ellipse(x, y - 2, 7, 4, 0, 0, 7); g.fill(); };
      ac(180, 150); ac(860, 205);
      const bt = g.createRadialGradient(408, 196, 1, 410, 200, 8); bt.addColorStop(0, '#fff0b0'); bt.addColorStop(1, '#a87a2a'); g.fillStyle = bt; g.beginPath(); g.arc(410, 200, 8, 0, 7); g.fill();
      g.fillStyle = '#5a3a10'; for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) { g.beginPath(); g.arc(410 + dx, 200 + dy, 1, 0, 7); g.fill(); }
      const mb = g.createRadialGradient(948, 128, 1, 950, 131, 7); mb.addColorStop(0, '#d8f0ff'); mb.addColorStop(1, '#2a5aa8'); g.fillStyle = mb; g.beginPath(); g.arc(950, 131, 7, 0, 7); g.fill(); }
    if (extra) extra(g, EW, EH);
    // grass and moss lip hanging over the top edge
    g.fillStyle = lipCol[0]; g.beginPath(); g.moveTo(0, 0); for (let x = 0; x <= EW; x += 8) g.lineTo(x, 5 + Math.sin(x * 0.05) * 2 + Math.random() * 4); g.lineTo(EW, 0); g.fill();
    for (let i = 0; i < 600; i++) { const x = Math.random() * EW; g.strokeStyle = `rgba(${lipCol[1] + Math.random() * 40 | 0},${lipCol[2] + Math.random() * 50 | 0},${lipCol[3]},0.8)`; g.lineWidth = 1; g.beginPath(); g.moveTo(x, 3); g.lineTo(x + (Math.random() - 0.5) * 4, 6 + Math.random() * 10); g.stroke(); }
  return ec;
}
