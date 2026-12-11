import * as THREE from 'three';
import { pose, ellipsoid, limbMesh } from '../common/Rig.js';
import { furNormal, gradientTex } from '../common/tex.js';
import { Dragon, DRAGON_POSES } from '../den/Dragon.js';
import { addFur } from '../common/SkinnedBody.js';

export const PIP_BODY = './assets/creatures/pip.bin';

/**
 * Pip: an original magical companion, part fox, part moth. Peach-and-cream
 * fluff, huge ears, feathery antennae, four little moth wings that flutter
 * when it hovers, and a fluffy tail with a glowing tip that lights its way.
 * It shares the dragon's brain (same kinds of activities) with a gentler,
 * magical flavour: it recharges the moon lantern with sparkles instead of
 * fire, collects buttons and acorns, and sneezes glitter after berries.
 */
const P = Math.PI;
const tweak = (base, o) => pose({ ...base, ...o });
export const PIP_POSES = {
  stand: tweak(DRAGON_POSES.stand, { hipH: 0.44, tailLift: 0.9, tailCurl: 0.9, tailDroop: 0.1, ears: 0.05, neckPitch: 0.3, headPitch: -0.25 }),
  sit: tweak(DRAGON_POSES.sit, { tailLift: -0.2, tailSide: 1.8, tailCurl: 0.4, tailDroop: 0.3 }),
  proud: tweak(DRAGON_POSES.proud, { tailLift: 0.6, tailCurl: 1.2, tailSide: 0, wing: 0.9 }),
  sleep: tweak(DRAGON_POSES.sleep, { tailSide: 2.8, tailLift: 0.1, tailCurl: 0.3, wing: 0.1 }),
  fly: tweak(DRAGON_POSES.fly, { tailLift: 0.3, tailCurl: 0.6, wing: 1 }),
  glass: tweak(DRAGON_POSES.glass, { tailLift: -0.3, tailCurl: 0.8, ears: 0.15 }),
  breathe: tweak(DRAGON_POSES.breathe, { tailLift: 1.0, tailCurl: 1.0, wing: 0.8, ears: 0.2 }),
  crouch: tweak(DRAGON_POSES.crouch, { tailLift: 0.6, tailCurl: 0.6, ears: -0.15 }),
  pounce: tweak(DRAGON_POSES.pounce, { tailLift: 0.8, tailCurl: 0.4 }),
  eat: tweak(DRAGON_POSES.eat, { tailSide: 1.8, tailLift: -0.2 }),
  land: tweak(DRAGON_POSES.land, { tailLift: 0.7 }),
  bind: tweak(DRAGON_POSES.bind, { hipH: 0.44, tailLift: 0.25, tailCurl: 0, tailDroop: 0, neckPitch: 0.3, headPitch: -0.25 }),
};

function buildPip(rig) {
  const fur = (color, map = null) => new THREE.MeshPhysicalMaterial({ color, map, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color('#fff0e0'), sheenRoughness: 0.6, normalMap: furNormal(), normalScale: new THREE.Vector2(0.55, 0.55) });
  const bodyMap = gradientTex([[0, '#e8a070'], [0.45, '#f2b98a'], [0.6, '#fbe8d4'], [1, '#fff6ea']]);
  const body = fur('#ffffff', bodyMap);
  const peach = fur('#eeac7c');
  const cream = fur('#fff2e2');
  const sock = fur('#8a5a44');
  const dark = new THREE.MeshPhysicalMaterial({ color: '#1a1012', roughness: 0.2, clearcoat: 1 });
  const glint = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const antMat = new THREE.MeshStandardMaterial({ color: '#c89a7a', roughness: 0.7 });

  const torso = ellipsoid(0.27, 0.26, 0.4, body, 26); torso.position.set(0, 0.02, 0.26); rig.body.add(torso);
  const rump = ellipsoid(0.25, 0.25, 0.26, body, 22); rump.position.set(0, 0.02, 0.0); rig.body.add(rump);
  const ruff = ellipsoid(0.24, 0.26, 0.2, cream, 20); ruff.position.set(0, -0.02, 0.55); rig.body.add(ruff);
  const neck = ellipsoid(0.17, 0.18, 0.18, cream, 16); neck.position.set(0, 0.06, 0.04); rig.chest.add(neck);

  const H = rig.head;
  const skull = ellipsoid(0.23, 0.21, 0.21, peach, 24); skull.position.set(0, 0.04, 0); H.add(skull);
  const face = ellipsoid(0.19, 0.15, 0.15, cream, 20); face.position.set(0, -0.03, 0.08); H.add(face);
  for (const s of [-1, 1]) { const cheek = ellipsoid(0.11, 0.09, 0.1, cream, 14); cheek.position.set(s * 0.17, -0.05, 0.02); cheek.rotation.z = s * 0.4; H.add(cheek); }
  const snout = ellipsoid(0.075, 0.065, 0.13, cream, 16); snout.position.set(0, -0.05, 0.2); H.add(snout);
  const nose = ellipsoid(0.035, 0.026, 0.025, dark, 10); nose.position.set(0, -0.025, 0.325); H.add(nose);
  rig.jaw = new THREE.Group(); rig.jaw.position.set(0, -0.09, 0.1); H.add(rig.jaw);
  const chin = ellipsoid(0.055, 0.03, 0.09, cream, 12); chin.position.set(0, 0, 0.07); rig.jaw.add(chin);
  rig.mouth = new THREE.Group(); rig.mouth.position.set(0, 0.0, 0.2); rig.jaw.add(rig.mouth);
  for (const s of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(s * 0.1, 0.04, 0.155); H.add(eye);
    const ball = ellipsoid(0.07, 0.078, 0.045, dark, 20); eye.add(ball);
    const g1 = ellipsoid(0.022, 0.022, 0.006, glint, 8); g1.position.set(-0.022, 0.03, 0.042); eye.add(g1);
    const g2 = ellipsoid(0.01, 0.01, 0.005, glint, 6); g2.position.set(0.02, -0.022, 0.04); eye.add(g2);
    eye.rotation.y = s * 0.3;
    rig.eyes.push({ group: eye, baseYaw: s * 0.3 });
    rig.lids.push(eye);
    // big fox ears with dark tips and cream fluff inside
    const ear = new THREE.Group(); ear.position.set(s * 0.13, 0.17, -0.02); H.add(ear);
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 12), peach); outer.position.y = 0.13; outer.scale.z = 0.45; ear.add(outer);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 10), sock); tip.position.y = 0.25; tip.scale.z = 0.5; ear.add(tip);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.22, 10), cream); inner.position.set(0, 0.11, 0.025); inner.scale.z = 0.3; ear.add(inner);
    ear.rotation.set(-0.1, 0, s * -0.35);
    rig.ears.push({ group: ear, base: s * -0.35, side: s });
    // feathery moth antennae
    const pts = [new THREE.Vector3(s * 0.05, 0.19, 0.1), new THREE.Vector3(s * 0.1, 0.33, 0.16), new THREE.Vector3(s * 0.2, 0.42, 0.12)];
    const ant = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.008, 5), antMat); H.add(ant);
    const plume = ellipsoid(0.03, 0.07, 0.012, antMat, 10); plume.position.copy(pts[2]); plume.rotation.z = s * -0.6; H.add(plume);
  }
  const L = rig.limbs;
  for (const k of ['fl', 'fr']) {
    const l = L[k];
    l.root.add(limbMesh(l.l1 + 0.04, 0.075, 0.055, cream)); l.joint.add(limbMesh(l.l2 + 0.03, 0.055, 0.045, sock));
    const paw = ellipsoid(0.055, 0.035, 0.07, sock, 10); paw.position.set(0, 0, 0.025); l.end.add(paw);
  }
  for (const k of ['bl', 'br']) {
    const l = L[k];
    l.root.add(limbMesh(l.l1 + 0.06, 0.12, 0.07, body)); l.joint.add(limbMesh(l.l2 + 0.03, 0.065, 0.05, sock));
    const foot = ellipsoid(0.06, 0.04, 0.1, sock, 10); foot.position.set(0, 0, 0.04); l.end.add(foot);
  }
  // four small moth wings with eye-spots
  const wc = document.createElement('canvas'); wc.width = wc.height = 128;
  const g = wc.getContext('2d');
  const grd = g.createRadialGradient(40, 64, 4, 64, 64, 70); grd.addColorStop(0, '#fff6ff'); grd.addColorStop(0.5, '#c8a8f0'); grd.addColorStop(1, '#8a6ad8');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#ffd8a8'; g.beginPath(); g.arc(80, 60, 16, 0, 7); g.fill();
  g.fillStyle = '#5a3a8a'; g.beginPath(); g.arc(80, 60, 8, 0, 7); g.fill();
  const wtex = new THREE.CanvasTexture(wc); wtex.colorSpace = THREE.SRGBColorSpace;
  const wingMat = new THREE.MeshStandardMaterial({ map: wtex, side: THREE.DoubleSide, roughness: 0.6, transparent: true, opacity: 0.88, emissive: '#6a4aaa', emissiveIntensity: 0.25 });
  const mkWing = (len, wid) => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0); sh.bezierCurveTo(len * 0.3, wid, len * 0.95, wid * 0.9, len, 0); sh.bezierCurveTo(len * 0.9, -wid * 0.7, len * 0.3, -wid * 0.6, 0, 0);
    const geo = new THREE.ShapeGeometry(sh, 12);
    const uv = geo.attributes.uv, p = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / len, p.getY(i) / (wid * 2) + 0.5);
    geo.rotateX(P / 2);
    return geo;
  };
  for (const s of [-1, 1]) {
    for (const [i, len, wid, z, back] of [[0, 0.55, 0.3, 0.42, 0.25], [1, 0.4, 0.22, 0.28, -0.35]]) {
      const root = new THREE.Group(); root.position.set(s * 0.12, 0.22, z); rig.body.add(root);
      const geo = mkWing(len, wid); if (s < 0) geo.scale(-1, 1, 1);
      const m = new THREE.Mesh(geo, wingMat); root.add(m);
      rig.wings.push({
        group: root, side: s,
        update(spread, t) {
          const flap = rig.flap || 0;
          const f = Math.sin((rig.flapPhase || 0) * 1.4 + i * 0.6) * flap;
          root.rotation.set(0, s * (back + (1 - spread) * 0.9), s * (0.5 + spread * 0.5 + f * 0.9 + Math.sin(t * 2 + i) * 0.05), 'YXZ');
          root.scale.setScalar(0.65 + 0.35 * Math.min(1, spread + flap));
        },
      });
    }
  }
}

const TAIL_A = new THREE.Color('#eeac7c'), TAIL_B = new THREE.Color('#fff6ea');
export const PIP_SPEC = {
  scale: 1.3, bodyLen: 0.55, chestY: 0.05, shoulderX: 0.14, shoulderY: -0.12, hipX: 0.15, hipZ: 0.0,
  neck: new THREE.Vector3(0, 0.22, 0.1),
  tailBase: new THREE.Vector3(0, 0.08, -0.2),
  front: [0.2, 0.19], back: [0.23, 0.21],
  poses: PIP_POSES, poseRate: 7, lookLimit: 1.5, breathRate: 1.6,
  build: buildPip,
  tail: {
    count: 14, length: 1.25, stiffness: 8,
    radius: (u) => 0.1 + Math.sin(Math.min(1, u * 1.2) * P) * 0.1 * (1 - u * 0.3),
    color: (u) => TAIL_A.clone().lerp(TAIL_B, Math.min(1, u * 1.4)),
    material: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color('#fff0e0'), sheenRoughness: 0.6, normalMap: furNormal(), normalScale: new THREE.Vector2(0.7, 0.7) }),
  },
};

export function makePip(world, nav, saved) {
  return new Dragon(world, nav, saved, {
    spec: PIP_SPEC, poses: PIP_POSES, speciesId: 'pip',
    body: PIP_BODY,
    skinMaterial: () => new THREE.MeshPhysicalMaterial({ roughness: 0.9, sheen: 0.5, sheenColor: new THREE.Color('#fff0e0'), sheenRoughness: 0.5 }),
    coat: (b, detail) => addFur(b, { layers: [0, 8, 12][detail], length: 0.045, density: 150, droop: 0.5, tipLight: 0.45, lengths: { '^(head|jaw)$': 0.55, '2$': 0.35, '^tail': 2.2, '^(neck|chest)$': 1.5 } }),
    species: (w) => `Lantern fox-moth · ${w.hoardCount} treasures`,
    tip: () => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe8a0').multiplyScalar(2.2) }));
      m.userData.glow = true;
      return m;
    },
    voices: { chirp: { base: 1300, slide: 1.5, dur: 0.1, count: 2, gain: 0.035, type: 'sine' }, rumble: { base: 520, slide: 1.3, dur: 0.4, gain: 0.035, type: 'sine' }, hic: { base: 1800, slide: 1.8, dur: 0.06, gain: 0.03, type: 'sine' } },
    moods: {
      sleep: 'Curled up in the teacup, tail-light glowing softly.', nap: 'Napping in the teacup.', collect: 'Carrying a treasure to the nook.', eat: 'Nibbling a moonberry. Sparkly sneezes incoming.',
      glass: 'Nose to the glass. It left a little smudge.', perch: 'Sitting on top of a mushroom.', yarn: 'Bopping the bubble.', warm: 'Sitting by the moon lantern.',
      relight: 'Filling the moon lantern with sparkles.', admire: 'Admiring its treasure nook.', follow: 'Following your finger.', default: 'Exploring the hollow.', hungry: 'Hungry. The treat button drops a moonberry.',
    },
  });
}
