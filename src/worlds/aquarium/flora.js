import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, canvasTexture } from '../../core/textures.js';
import { swayMaterial, glowMaterial, makeRockGeometry, getRockMaterial, fbm3 } from './decor.js';
import { underwater } from './caustics.js';

/**
 * Realism pass 2 — living things that grow in the tank:
 *   swordPlant   broad arching leaves from a crown (Amazon-sword-like rosette)
 *   stemPlant    upright stems with leaf pairs, green at the base, red/pink tips
 *   zoanthids    a rock carpeted with little glowing polyps (fluoresce at night)
 *   moss         fluffy tufts that cling to the tops of rocks (see addMoss)
 * Same builder contract as decor.js:
 *   { object, colliders: [{ c, r }], spots: { rest:[], peck:[] } }
 */

const _c = new THREE.Color();
const _v = new THREE.Vector3();

/* ---------------------------------------------------------------- leaf texture */
let leafTex = null;
function getLeafTexture() {
  if (leafTex) return leafTex;
  // u across the blade (0..1, midrib at 0.5), v along it (0 base → 1 tip)
  leafTex = canvasTexture(256, 512, (g, w, h) => {
    const rnd = mulberry32(12);
    g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, w, h);
    // soft mottling
    for (let i = 0; i < 380; i++) {
      const v = 200 + rnd() * 55;
      g.fillStyle = `rgba(${v},${v},${v},0.25)`;
      g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 6 + rnd() * 20, 10 + rnd() * 30, 0, 0, Math.PI * 2); g.fill();
    }
    // lateral veins, swept toward the tip
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2;
    for (let y = 18; y < h; y += 22 + rnd() * 6) {
      for (const sgn of [-1, 1]) {
        g.beginPath(); g.moveTo(w / 2, y);
        g.quadraticCurveTo(w / 2 + sgn * w * 0.25, y + 20, w / 2 + sgn * w * 0.5, y + 58);
        g.stroke();
      }
    }
    // darker between the veins near the edge
    const eg = g.createLinearGradient(0, 0, w, 0);
    eg.addColorStop(0, 'rgba(60,60,60,0.35)'); eg.addColorStop(0.2, 'rgba(0,0,0,0)'); eg.addColorStop(0.8, 'rgba(0,0,0,0)'); eg.addColorStop(1, 'rgba(60,60,60,0.35)');
    g.fillStyle = eg; g.fillRect(0, 0, w, h);
    // midrib
    const mg = g.createLinearGradient(w / 2 - 8, 0, w / 2 + 8, 0);
    mg.addColorStop(0, 'rgba(255,255,255,0)'); mg.addColorStop(0.5, 'rgba(255,255,240,0.95)'); mg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = mg; g.fillRect(w / 2 - 8, 0, 16, h);
  });
  leafTex.wrapS = leafTex.wrapT = THREE.ClampToEdgeWrapping;
  return leafTex;
}

/* ---------------------------------------------------------------- geometry helpers */
function finishGeo(verts, uvs, cols, aT, aP, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(aP, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * One leaf blade along a path. frame(s) → { p, T, S } (position, tangent, side).
 * width(s) in world units, fold: V-shaped cross-section, ruffle: wavy edges.
 */
function leafBlade(out, { frame, width, segS = 12, segU = 4, fold = 0.25, ruffle = 0.0, ruffleF = 18, color, tipColor, sway, phase, colorJitter = 0 }) {
  const base = out.verts.length / 3;
  const N = new THREE.Vector3();
  for (let i = 0; i <= segS; i++) {
    const s = i / segS;
    const { p, T, S } = frame(s);
    N.crossVectors(T, S).normalize();
    const w = width(s);
    for (let j = 0; j <= segU; j++) {
      const u = (j / segU) * 2 - 1;
      const au = Math.abs(u);
      const off = au * w * 0.5;
      const lift = fold * off + Math.sin(s * ruffleF + phase * 3) * ruffle * au * w;
      out.verts.push(p.x + S.x * u * w * 0.5 + N.x * lift, p.y + S.y * u * w * 0.5 + N.y * lift, p.z + S.z * u * w * 0.5 + N.z * lift);
      out.uvs.push(j / segU, s);
      _c.copy(color).lerp(tipColor, Math.pow(s, 1.3));
      _c.multiplyScalar(1 - colorJitter * 0.5 + colorJitter * (0.5 + 0.5 * Math.sin(phase * 7)));
      // the edges catch less light than the midrib
      _c.multiplyScalar(0.82 + 0.18 * (1 - au));
      out.cols.push(_c.r, _c.g, _c.b);
      out.aT.push(sway(s)); out.aP.push(phase);
    }
  }
  const row = segU + 1;
  for (let i = 0; i < segS; i++) for (let j = 0; j < segU; j++) {
    const a = base + i * row + j, b = a + row;
    out.idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
}
const newBuf = () => ({ verts: [], uvs: [], cols: [], aT: [], aP: [], idx: [] });

/* ---------------------------------------------------------------- sword plant */
const SWORD_LOOKS = {
  green: { base: '#2c6a25', tip: '#8fd65a', old: '#24501f' },
  olive: { base: '#3d6a22', tip: '#c2e070', old: '#30521c' },
  red: { base: '#5c2a1e', tip: '#e2784a', old: '#4a221a' },
};
export function buildSwordPlant(o) {
  const rnd = mulberry32(o.seed || 1);
  const look = SWORD_LOOKS[o.hue] || SWORD_LOOKS.green;
  const cBase = new THREE.Color(look.base), cTip = new THREE.Color(look.tip), cOld = new THREE.Color(look.old);
  const buf = newBuf();
  const leaves = o.leaves || 16;
  const H = o.height || 4.5;
  const up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < leaves; k++) {
    const inner = k / leaves;                      // 0 = outer (older, longer, more arched)
    const a = k * 2.39996 + rnd() * 0.4;           // golden-angle rosette
    const L = H * (0.65 + (1 - inner) * 0.45) * (0.85 + rnd() * 0.3);
    const phi0 = 0.25 + (1 - inner) * 0.45 + rnd() * 0.15;   // start angle from vertical
    const bend = 0.5 + (1 - inner) * 0.9 + rnd() * 0.3;
    const Wm = (o.width || 0.62) * (0.8 + rnd() * 0.35);
    const dirH = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
    const twist = (rnd() - 0.5) * 0.6;
    // integrate the arching midrib
    const pts = [];
    const steps = 12;
    let p = new THREE.Vector3(dirH.x * 0.05, 0.05, dirH.z * 0.05);
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const phi = phi0 + bend * s * s;
      const T = dirH.clone().multiplyScalar(Math.sin(phi)).addScaledVector(up, Math.cos(phi)).normalize();
      pts.push({ p: p.clone(), T });
      p.addScaledVector(T, L / steps);
    }
    const color = cOld.clone().lerp(cBase, 0.3 + inner * 0.7);
    leafBlade(buf, {
      frame: (s) => {
        const f = s * 12, i = Math.min(11, Math.floor(f)), t = f - i;
        const P = pts[i].p.clone().lerp(pts[i + 1].p, t);
        const T = pts[i].T.clone().lerp(pts[i + 1].T, t).normalize();
        const S = side.clone().applyAxisAngle(T, twist * s);
        return { p: P, T, S };
      },
      // short petiole, then a broad lanceolate blade to a point
      width: (s) => (s < 0.18 ? Wm * 0.12 : Wm * Math.pow(Math.sin(Math.PI * Math.min(1, (s - 0.18) / 0.82)), 0.75) * (1 - 0.15 * s)),
      segS: 14, segU: 4, fold: 0.35, ruffle: 0.05, color, tipColor: cTip.clone().lerp(color, 0.35 * (1 - inner)),
      sway: (s) => s * (0.5 + (1 - inner) * 0.5), phase: rnd() * 6.28, colorJitter: 0.25,
    });
  }
  const geo = finishGeo(buf.verts, buf.uvs, buf.cols, buf.aT, buf.aP, buf.idx);
  const mat = swayMaterial({ vertexColors: true, map: getLeafTexture(), bumpMap: getLeafTexture(), bumpScale: 1.5, roughness: 0.48, metalness: 0, side: THREE.DoubleSide }, 'sword', 0.35, 0.9);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.scale.setScalar(o.scale || 1);
  const r = H * 0.45 * (o.scale || 1);
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, H * 0.3, 0), r }], spots: { rest: [new THREE.Vector3(r * 0.8, H * 0.35, r * 0.5)] } };
}

/* ---------------------------------------------------------------- stem plant */
const STEM_LOOKS = {
  red: { low: '#3f6a2a', high: '#e0566a', tip: '#ff9a8a' },
  orange: { low: '#4d6b2a', high: '#e07a3c', tip: '#ffc078' },
  green: { low: '#2f6b2a', high: '#7fd05a', tip: '#c8f28a' },
};
export function buildStemPlant(o) {
  const rnd = mulberry32(o.seed || 3);
  const look = STEM_LOOKS[o.hue] || STEM_LOOKS.red;
  const cLow = new THREE.Color(look.low), cHigh = new THREE.Color(look.high), cTip = new THREE.Color(look.tip);
  const buf = newBuf();
  const stems = o.count || 10;
  const up = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < stems; k++) {
    const root = new THREE.Vector3((rnd() - 0.5) * (o.spread || 1) * 2, 0, (rnd() - 0.5) * (o.spread || 1) * 1.4);
    const H = (o.height || 6) * (0.55 + rnd() * 0.45);
    const lean = new THREE.Vector3((rnd() - 0.5) * 0.5 + root.x * 0.12, 0, (rnd() - 0.5) * 0.4);
    const ph = rnd() * 6.28;
    const at = (s) => root.clone().add(new THREE.Vector3(lean.x * s * s * H * 0.4, s * H, lean.z * s * s * H * 0.4));
    const nodeGap = 0.17 + rnd() * 0.04;
    const nodes = Math.floor(H / nodeGap);
    // the stem itself: a thin ribbon pair is enough at this scale
    leafBlade(buf, {
      frame: (s) => { const p = at(s); const T = at(Math.min(1, s + 0.01)).sub(at(Math.max(0, s - 0.01))).normalize(); return { p, T, S: new THREE.Vector3(1, 0, 0) }; },
      width: (s) => 0.06 * (1 - s * 0.4), segS: 10, segU: 2, fold: 0.9, color: cLow.clone().multiplyScalar(0.7), tipColor: cHigh.clone().multiplyScalar(0.6),
      sway: (s) => s, phase: ph,
    });
    for (let n = 1; n <= nodes; n++) {
      const s = n / nodes;
      const P = at(s);
      const Tstem = at(Math.min(1, s + 0.01)).sub(at(Math.max(0, s - 0.01))).normalize();
      const rot = n * (Math.PI / 2) + rnd() * 0.3;        // decussate pairs
      const L = 0.7 * (1 - s * 0.4) * (0.85 + rnd() * 0.3);
      const W = 0.24 * (1 - s * 0.3) * (0.85 + rnd() * 0.3);
      const leafCol = cLow.clone().lerp(cHigh, Math.pow(s, 1.4));
      const leafTip = leafCol.clone().lerp(cTip, Math.pow(s, 2));
      for (const sgn of [1, -1]) {
        const out = new THREE.Vector3(Math.cos(rot) * sgn, 0, Math.sin(rot) * sgn);
        const rise = 0.3 + s * 0.6 + (rnd() - 0.5) * 0.2;   // lower leaves spread, upper ones cup the tip
        const twist = (rnd() - 0.5) * 0.8;
        const T0 = out.clone().multiplyScalar(Math.cos(rise)).addScaledVector(up, Math.sin(rise)).normalize();
        const S0 = new THREE.Vector3().crossVectors(T0, up).normalize();
        leafBlade(buf, {
          frame: (t) => {
            const droop = t * t * 0.55 * (1 - s * 0.7);
            const T = T0.clone().addScaledVector(up, -droop).normalize();
            const S = S0.clone().applyAxisAngle(T, twist * t);
            return { p: P.clone().addScaledVector(T0, t * L).addScaledVector(up, -droop * L * 0.4), T, S };
          },
          // lanceolate: narrow stalk, widest a third of the way out, long pointed tip
          width: (t) => W * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(t, 0.85))), 0.65) * Math.min(1, t * 6 + 0.2),
          segS: 6, segU: 2, fold: 0.45, color: leafCol, tipColor: leafTip,
          sway: () => s, phase: ph + n * 0.37, colorJitter: 0.3,
        });
      }
    }
  }
  const geo = finishGeo(buf.verts, buf.uvs, buf.cols, buf.aT, buf.aP, buf.idx);
  const mat = swayMaterial({ vertexColors: true, map: getLeafTexture(), bumpMap: getLeafTexture(), bumpScale: 1.5, roughness: 0.5, metalness: 0, side: THREE.DoubleSide }, 'stem', 0.55, 0.8);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  const sp = o.spread || 1;
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, 1, 0), r: sp * 0.9 }], spots: { rest: [new THREE.Vector3(sp * 0.7, (o.height || 6) * 0.3, sp * 0.8)] } };
}

/* ---------------------------------------------------------------- moss */
let tuftGeo = null;
function getTuftGeometry() {
  if (tuftGeo) return tuftGeo;
  // a little fuzzy ball of short blades
  const rnd = mulberry32(5);
  const parts = [];
  for (let i = 0; i < 34; i++) {
    const len = 0.1 + rnd() * 0.1;
    const g = new THREE.ConeGeometry(0.012 + rnd() * 0.008, len, 3, 1, true);
    g.translate((rnd() - 0.5) * 0.08, len / 2, (rnd() - 0.5) * 0.08);
    const a = rnd() * 6.28, tilt = 0.2 + rnd() * 1.2;
    g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.cos(a) * tilt, 0, Math.sin(a) * tilt)));
    g.deleteAttribute('uv');
    parts.push(g.toNonIndexed());
  }
  const s = new THREE.IcosahedronGeometry(0.075, 1); s.scale(1, 0.6, 1); s.deleteAttribute('uv'); s.translate(0, 0.03, 0);
  parts.push(s.toNonIndexed());
  tuftGeo = mergeGeometries(parts);
  tuftGeo.computeVertexNormals();
  return tuftGeo;
}
let mossMat = null;
function getMossMaterial() {
  if (!mossMat) mossMat = underwater(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), { causticAmount: 1.1 });
  return mossMat;
}
const MOSS_TINTS = ['#3f7326', '#557f2a', '#2f5e22', '#6f9a38', '#4a7a2c'].map((h) => new THREE.Color(h));

/**
 * Cover the upward-facing parts of a rock geometry with moss tufts.
 * Returns an InstancedMesh in the geometry's local space (add it to the rock).
 */
export function addMoss(geo, { seed = 1, density = 0.5, minUp = 0.5, scale = 1, max = 1400 } = {}) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  const rnd = mulberry32(seed);
  const picks = [];
  for (let i = 0; i < pos.count; i++) {
    const ny = nrm.getY(i);
    if (ny < minUp) continue;
    _v.fromBufferAttribute(pos, i);
    const patch = fbm3(_v.x * 1.4 + seed, _v.y * 1.4, _v.z * 1.4, 3);
    if (patch + (ny - minUp) * 0.6 < 0.12 - density * 0.4) continue;
    picks.push(i);
  }
  const n = Math.min(max, Math.floor(picks.length * (0.6 + density)));
  const mesh = new THREE.InstancedMesh(getTuftGeometry(), getMossMaterial(), Math.max(1, n));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), N = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    const i = picks[Math.floor(rnd() * picks.length)];
    _v.fromBufferAttribute(pos, i);
    N.fromBufferAttribute(nrm, i).lerp(new THREE.Vector3(0, 1, 0), 0.5).normalize();
    q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), N);
    const sc = (0.7 + rnd() * 0.8) * scale;
    s.set(sc, sc * (0.7 + rnd() * 0.5), sc);
    m.compose(_v.clone().addScaledVector(N, -0.03), q, s);
    mesh.setMatrixAt(k, m);
    mesh.setColorAt(k, MOSS_TINTS[Math.floor(rnd() * MOSS_TINTS.length)].clone().multiplyScalar(0.85 + rnd() * 0.3));
  }
  mesh.count = n;
  mesh.castShadow = false; mesh.receiveShadow = true;
  return mesh;
}

/* ---------------------------------------------------------------- zoanthids */
const ZOA_LOOKS = {
  violet: { stalk: '#4a2a5e', rim: '#9a5cd6', disc: '#6b3a9e', eye: '#a6ff4a' },
  pink: { stalk: '#5e2a44', rim: '#ff7ab8', disc: '#b04a86', eye: '#ffe14a' },
  teal: { stalk: '#24464e', rim: '#4ad6c8', disc: '#2a7a86', eye: '#ff9a3c' },
};
export function buildZoanthids(o, q = { detail: 2 }) {
  const rnd = mulberry32(o.seed || 9);
  const look = ZOA_LOOKS[o.hue] || ZOA_LOOKS.violet;
  const cs = new THREE.Color(look.stalk), cr = new THREE.Color(look.rim), cd = new THREE.Color(look.disc), ce = new THREE.Color(look.eye);
  const group = new THREE.Group();
  // the rock they live on
  const rockGeo = makeRockGeometry((o.seed || 9) + 70, q.detail >= 1 ? 8 : 4, { flat: 0.62, rough: 0.3, moss: 0.1 });
  const rock = new THREE.Mesh(rockGeo, getRockMaterial());
  rock.castShadow = rock.receiveShadow = true;
  group.add(rock);

  // polyp: stalk flaring into a disc with a fringe of short tentacles
  const prof = [
    [0.05, 0.0, 0], [0.052, 0.06, 0], [0.055, 0.12, 0.05], [0.075, 0.16, 0.25], [0.115, 0.19, 0.55], [0.125, 0.2, 0.7],
    [0.105, 0.205, 0.8], [0.06, 0.19, 0.9], [0.02, 0.18, 1.0], [0.0, 0.178, 1.0],
  ];
  const SEG = 16;
  const parts = [];
  const pos = rockGeo.attributes.position, nrm = rockGeo.attributes.normal;
  const want = o.count || 70;
  let placed = 0, tries = 0;
  const used = [];
  while (placed < want && tries < want * 40) {
    tries++;
    const i = Math.floor(rnd() * pos.count);
    if (nrm.getY(i) < 0.35) continue;
    _v.fromBufferAttribute(pos, i);
    if (used.some((u) => u.distanceToSquared(_v) < 0.06)) continue;
    used.push(_v.clone());
    placed++;
    const N = new THREE.Vector3().fromBufferAttribute(nrm, i).lerp(new THREE.Vector3(0, 1, 0), 0.4).normalize();
    const sc = 1.25 + rnd() * 0.6, hgt = 0.8 + rnd() * 0.8;
    const verts = [], cols = [], tip = [];
    const idx = [];
    const tw = rnd() * 6.28;
    const lean = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), N);
    for (let r = 0; r < prof.length; r++) {
      const [rad, y, t] = prof[r];
      for (let j = 0; j <= SEG; j++) {
        const th = (j / SEG) * Math.PI * 2 + tw;
        const fringe = r === 5 ? 1 + 0.22 * Math.sin(th * 12) : 1;
        const p = new THREE.Vector3(Math.cos(th) * rad * fringe * sc, y * hgt * sc, Math.sin(th) * rad * fringe * sc);
        p.applyQuaternion(lean).add(_v);
        verts.push(p.x, p.y, p.z);
        if (t < 0.3) _c.copy(cs).lerp(cr, t / 0.3 * 0.4);
        else if (t < 0.75) _c.copy(cr);
        else if (t < 0.95) _c.copy(cd);
        else _c.copy(ce);
        cols.push(_c.r, _c.g, _c.b);
        tip.push(t > 0.95 ? 1 : t > 0.5 ? 0.55 : 0.0);
      }
    }
    for (let r = 0; r < prof.length - 1; r++) for (let j = 0; j < SEG; j++) {
      const a = r * (SEG + 1) + j, b = a + SEG + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
    g.setIndex(idx);
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  const polyps = new THREE.Mesh(geo, glowMaterial({ vertexColors: true, roughness: 0.45, metalness: 0 }, 'zoa'));
  polyps.castShadow = true; polyps.receiveShadow = true;
  group.add(polyps);
  group.scale.setScalar(o.scale || 1);
  const sc = o.scale || 1;
  return { object: group, colliders: [{ c: new THREE.Vector3(0, 0.2 * sc, 0), r: 1.2 * sc }], spots: { peck: [new THREE.Vector3(0, 0.75 * sc, 0)] } };
}

/* ---------------------------------------------------------------- sea grass (vallisneria) */
export function buildSeaGrass(o) {
  const rnd = mulberry32(o.seed || 4);
  const c0 = new THREE.Color(o.base || '#24602a'), c1 = new THREE.Color(o.tip || '#9ad86a');
  const buf = newBuf();
  const up = new THREE.Vector3(0, 1, 0);
  for (let b = 0; b < (o.count || 20); b++) {
    const H = (o.height || 9) * (0.45 + rnd() * 0.55);
    const W = 0.2 * (0.75 + rnd() * 0.5);
    const root = new THREE.Vector3((rnd() - 0.5) * (o.spread || 1) * 2, 0, (rnd() - 0.5) * (o.spread || 1) * 1.4);
    const lean = new THREE.Vector3((rnd() - 0.5) * 0.9, 0, (rnd() - 0.5) * 0.6);
    const yaw = rnd() * Math.PI, twist = (rnd() - 0.5) * 3;
    const ph = rnd() * 6.28;
    const at = (s) => root.clone().add(new THREE.Vector3(lean.x * s * s * H * 0.35, s * H, lean.z * s * s * H * 0.35));
    leafBlade(buf, {
      frame: (s) => {
        const T = at(Math.min(1, s + 0.01)).sub(at(Math.max(0, s - 0.01))).normalize();
        const ang = yaw + twist * s;
        const S = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
        S.addScaledVector(T, -S.dot(T)).normalize();
        return { p: at(s), T, S };
      },
      width: (s) => W * (1 - s * 0.35) * Math.min(1, s * 10 + 0.3) * (s > 0.96 ? (1 - s) / 0.04 : 1),
      segS: 16, segU: 2, fold: 0.12, ruffle: 0.06, ruffleF: 11, color: c0.clone().multiplyScalar(0.9 + rnd() * 0.2), tipColor: c1.clone().multiplyScalar(0.85 + rnd() * 0.25),
      sway: (s) => s, phase: ph, colorJitter: 0.2,
    });
  }
  const geo = finishGeo(buf.verts, buf.uvs, buf.cols, buf.aT, buf.aP, buf.idx);
  const mat = swayMaterial({ vertexColors: true, map: getLeafTexture(), bumpMap: getLeafTexture(), bumpScale: 1.5, roughness: 0.45, metalness: 0, side: THREE.DoubleSide }, 'grass', 1.0, 0.9);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = mesh.receiveShadow = true;
  const sp = o.spread || 1;
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, 0.8, 0), r: sp * 0.8 }], spots: { rest: [new THREE.Vector3(sp * 0.6, (o.height || 9) * 0.3, sp * 0.9)] } };
}

/* ---------------------------------------------------------------- brain coral */
export function buildBrainCoral(o, q = { detail: 2 }) {
  const seed = o.seed || 6;
  const geo = new THREE.IcosahedronGeometry(1, q.detail >= 2 ? 30 : q.detail >= 1 ? 20 : 10);
  geo.deleteAttribute('uv');
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const ridge = new THREE.Color(o.color?.[1] || '#d8c98a'), groove = new THREE.Color(o.color?.[0] || '#5f7a3a');
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i);
    // meandering valleys: zero-crossings of a warped noise field
    const w = fbm3(_v.x * 1.2 + seed, _v.y * 1.2, _v.z * 1.2, 2) * 1.6;
    const n = fbm3(_v.x * 3.2 + w, _v.y * 3.2 + seed, _v.z * 3.2 - w, 2);
    const valley = Math.exp(-(n * n) * 260);
    const lump = 1 + fbm3(_v.x * 0.8, _v.y * 0.8 + seed * 2, _v.z * 0.8, 3) * 0.25;
    let r = lump - valley * 0.07;
    _v.multiplyScalar(r);
    _v.y *= 0.72;
    if (_v.y < -0.1) _v.y = -0.1 + (_v.y + 0.1) * 0.15;
    pos.setXYZ(i, _v.x, _v.y, _v.z);
    _c.copy(ridge).lerp(groove, valley * 0.9).multiplyScalar(0.8 + 0.2 * Math.max(0, _v.y));
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(pos.count).fill(0.35), 1));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, glowMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 }, 'brain', { pores: 0.5, poreScale: 4 }));
  mesh.castShadow = mesh.receiveShadow = true;
  const sc = o.scale || 1;
  mesh.scale.setScalar(sc);
  return { object: mesh, colliders: [{ c: new THREE.Vector3(0, 0.3 * sc, 0), r: 1.05 * sc }], spots: { peck: [new THREE.Vector3(0, 0.8 * sc, 0)] } };
}

export const FLORA_BUILDERS = { swordPlant: buildSwordPlant, stemPlant: buildStemPlant, zoanthids: buildZoanthids, seaGrass: buildSeaGrass, brainCoral: buildBrainCoral };
