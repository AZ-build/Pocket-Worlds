import * as THREE from 'three';

/**
 * Time-of-day lighting shared by every land world. A world lists keyframes
 * ({ h: hour, key: number | '#colour', … }); we blend the two around the
 * current hour with a smoothstep and ease the live values toward that.
 */
export function blendKeys(keys, h) {
  let i = 0;
  while (i < keys.length - 2 && h >= keys[i + 1].h) i++;
  const a = keys[i], b = keys[i + 1];
  const k = THREE.MathUtils.clamp((h - a.h) / (b.h - a.h || 1), 0, 1);
  const s = k * k * (3 - 2 * k);
  const out = {};
  for (const key of Object.keys(a)) {
    if (key === 'h' || key === 'name') continue;
    if (typeof a[key] === 'number') out[key] = a[key] + (b[key] - a[key]) * s;
    else out[key] = new THREE.Color(a[key]).lerp(new THREE.Color(b[key]), s);
  }
  return out;
}

export function easeLighting(L, T, k) {
  for (const key of Object.keys(T)) {
    if (typeof T[key] === 'number') L[key] += (T[key] - L[key]) * k;
    else L[key].lerp(T[key], k);
  }
}

export function hourNow() { const d = new Date(); return d.getHours() + d.getMinutes() / 60; }
