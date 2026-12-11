import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/**
 * Sculpted fish meshes made in Blender (tools/fish/build_fish.py), packed with
 * gltfpack (meshopt). Each GLB holds two meshes, "body" and "fins", in the same
 * body-length units and UV layout as the procedural fish, plus:
 *   TEXCOORD_1 -> aFin   (flex, kind) for the swim shader
 *   COLOR_0    -> color  baked ambient occlusion
 *
 * A tiny GLB reader instead of GLTFLoader: these files only ever contain
 * meshes, so this keeps ~130 KB of loader off the phone. Fetching starts as
 * soon as this module loads; if anything fails the procedural fish stay.
 */

const BASE = new URL('../../../../assets/fish/', import.meta.url);
export const SCULPTED = ['clown', 'betta', 'angel', 'puffer', 'neon'];
const ASSET_VERSION = 1;

const TYPED = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const NAMES = { POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv', TEXCOORD_1: 'aFin', COLOR_0: 'color' };

async function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  let off = 12, json = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = new Uint8Array(buf, off + 8, len);
    off += 8 + len;
  }
  await MeshoptDecoder.ready;
  // decode every buffer view up front (meshopt-compressed ones point into the BIN chunk)
  const views = json.bufferViews.map((v) => {
    const ext = v.extensions?.EXT_meshopt_compression || v.extensions?.KHR_meshopt_compression;
    if (ext) {
      const src = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
      const out = new Uint8Array(ext.count * ext.byteStride);
      MeshoptDecoder.decodeGltfBuffer(out, ext.count, ext.byteStride, src, ext.mode, ext.filter);
      return { data: out, stride: ext.byteStride };
    }
    return { data: bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), stride: v.byteStride || 0 };
  });
  const read = (i) => {
    const a = json.accessors[i], v = views[a.bufferView];
    const T = TYPED[a.componentType], n = SIZE[a.type], bpe = T.BYTES_PER_ELEMENT;
    const stride = v.stride || n * bpe;
    const out = new T(a.count * n);
    const src = new DataView(v.data.buffer, v.data.byteOffset + (a.byteOffset || 0));
    const get = { 1: 'getInt8', 2: 'getInt16', 4: 'getInt32' }[bpe];
    const getter = T === Float32Array ? 'getFloat32' : (T === Uint8Array || T === Uint16Array || T === Uint32Array) ? get.replace('Int', 'Uint') : get;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = src[getter](k * stride + c * bpe, true);
    return { array: out, itemSize: n, normalized: !!a.normalized };
  };
  const meshes = {};
  const visit = (ni, name, parentM) => {
    const node = json.nodes[ni];
    const m = new THREE.Matrix4();
    if (node.matrix) m.fromArray(node.matrix);
    else m.compose(new THREE.Vector3().fromArray(node.translation || [0, 0, 0]), new THREE.Quaternion().fromArray(node.rotation || [0, 0, 0, 1]), new THREE.Vector3().fromArray(node.scale || [1, 1, 1]));
    m.premultiply(parentM);
    const nm = node.name || name;
    if (node.mesh !== undefined) {
      const prim = json.meshes[node.mesh].primitives[0];
      const g = new THREE.BufferGeometry();
      for (const [k, idx] of Object.entries(prim.attributes)) {
        if (!NAMES[k]) continue;
        const { array, itemSize, normalized } = read(idx);
        if (k === 'POSITION') {
          // quantized positions: bake the dequantizing node transform into floats
          g.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from(array), 3));
        } else g.setAttribute(NAMES[k], new THREE.BufferAttribute(array, itemSize, normalized));
      }
      if (prim.indices !== undefined) g.setIndex(new THREE.BufferAttribute(read(prim.indices).array, 1));
      g.applyMatrix4(m);
      g.computeBoundingSphere();
      meshes[nm] = g;
    }
    for (const c of node.children || []) visit(c, nm, m);
  };
  for (const ni of json.scenes[json.scene || 0].nodes) visit(ni, null, new THREE.Matrix4());
  if (!meshes.body || !meshes.fins) throw new Error('GLB missing body/fins');
  return meshes;
}

const pending = new Map();
const loaded = new Map();
/** the geometries if they have already arrived (null if they failed), else undefined */
export function loadedSculpt(id) { return loaded.get(id); }
/** Promise of { body, fins } geometries, or null when unavailable. */
export function loadSculpt(id) {
  if (!SCULPTED.includes(id)) return Promise.resolve(null);
  if (!pending.has(id)) {
    pending.set(id, fetch(new URL(`${id}.glb?v=${ASSET_VERSION}`, BASE))
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(parseGLB)
      .catch((e) => { console.warn('[fish] sculpt unavailable for', id, e); return null; })
      .then((g) => { loaded.set(id, g); return g; }));
  }
  return pending.get(id);
}

/** ?procfish shows the old procedural fish (for comparisons) */
export const sculptsEnabled = () => typeof location === 'undefined' || !new URLSearchParams(location.search).has('procfish');

/** for the world's preload: resolves when every fish has arrived or failed (never rejects) */
export function preloadSculpts(timeoutMs = 12000) {
  if (!sculptsEnabled()) return Promise.resolve();
  return Promise.race([Promise.all(SCULPTED.map(loadSculpt)), new Promise((r) => setTimeout(r, timeoutMs))]);
}
