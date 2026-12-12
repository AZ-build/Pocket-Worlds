import * as THREE from 'three';
import { fbmField } from '../../core/textures.js';

/**
 * Detail texturing: a tiny shared grain texture sampled at a much higher
 * repeat than a material's own colour map, multiplied into it. Up close the
 * walls keep fine grain instead of turning into soft blur, which reads as a
 * much higher-resolution texture for one extra 256px greyscale map and two
 * texture lookups per pixel.
 */
let _tex = null;
export function detailTexture() {
  if (_tex) return _tex;
  const n = 256;
  const a = fbmField(n, { octaves: 4, base: 16, seed: 311, persistence: 0.6 });
  const b = fbmField(n, { octaves: 3, base: 6, seed: 312, persistence: 0.5 });
  const data = new Uint8Array(n * n * 4);
  const norm = (f) => { let lo = 1e9, hi = -1e9; for (const v of f) { lo = Math.min(lo, v); hi = Math.max(hi, v); } return (v) => (v - lo) / (hi - lo || 1); };
  const na = norm(a), nb = norm(b);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = na(a[i]) * 255;
    data[i * 4 + 1] = nb(b[i]) * 255;
    data[i * 4 + 2] = 128; data[i * 4 + 3] = 255;
  }
  _tex = new THREE.DataTexture(data, n, n);
  _tex.wrapS = _tex.wrapT = THREE.RepeatWrapping;
  _tex.magFilter = THREE.LinearFilter; _tex.minFilter = THREE.LinearMipmapLinearFilter;
  _tex.generateMipmaps = true; _tex.anisotropy = 4; _tex.needsUpdate = true;
  return _tex;
}

/** Add grain to a material that has a colour map. scale = detail repeats per colour-map tile. */
export function addDetail(mat, { scale = 8, strength = 0.6, emissive = true } = {}) {
  if (!mat || !mat.map || mat.userData.detail) return mat;
  mat.userData.detail = true;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.onBeforeCompile = (shader, r) => {
    prev?.call(mat, shader, r);
    shader.uniforms.uDetail = { value: detailTexture() };
    shader.uniforms.uDetailS = { value: scale };
    shader.uniforms.uDetailK = { value: strength };
    shader.fragmentShader = 'uniform sampler2D uDetail; uniform float uDetailS, uDetailK;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float dtl = texture2D(uDetail, vMapUv * uDetailS).r * 0.65 + texture2D(uDetail, vMapUv * uDetailS * 0.31 + 0.37).g * 0.35;
        float dtlK = mix(1.0, 0.45 + dtl * 1.1, uDetailK);
        diffuseColor.rgb *= dtlK;`)
      .replace('#include <emissivemap_fragment>', emissive ? `#include <emissivemap_fragment>
        totalEmissiveRadiance *= dtlK;` : '#include <emissivemap_fragment>')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (0.5 - dtl) * 0.25 * uDetailK, 0.04, 1.0);`);
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|detail' + (emissive ? 'e' : '');
  mat.needsUpdate = true;
  return mat;
}
