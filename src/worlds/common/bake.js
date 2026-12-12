import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();

/**
 * Merge every plain mesh inside a static group into one mesh per material.
 * Phones pay per draw call (twice with shadows), so a mushroom with nine spots
 * goes from eleven draws to three. Only use on groups that never move parts.
 */
export function bakeGroup(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const buckets = new Map();
  const drop = [];
  group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o === group) return;
    if (o.material.userData?.noBake) return;
    const key = o.material.uuid + (o.castShadow ? 's' : '') + (o.renderOrder || 0);
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, order: o.renderOrder, list: [] });
    buckets.get(key).list.push(o);
  });
  for (const b of buckets.values()) {
    if (b.list.length < 2) continue;
    // keep any extra attribute every mesh in the bucket has (e.g. a flame's per-card seed)
    const keep = new Set(['position', 'normal', 'uv']);
    for (const name of Object.keys(b.list[0].geometry.attributes)) {
      const sz = b.list[0].geometry.attributes[name].itemSize;
      if (b.list.every((o) => o.geometry.attributes[name]?.itemSize === sz)) keep.add(name);
    }
    const geos = b.list.map((o) => {
      let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!keep.has(name)) g.deleteAttribute(name);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.morphAttributes = {};
      g.applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld));
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const m = new THREE.Mesh(merged, b.mat);
    m.castShadow = b.cast; m.receiveShadow = b.recv; m.renderOrder = b.order;
    group.add(m);
    drop.push(...b.list);
  }
  for (const o of drop) o.parent?.remove(o);
  return group;
}
