import * as THREE from 'three';

/**
 * Phase 1 "prove the illusion" room: a gridded box with objects at several
 * depths. Open with ?world=test. Kept as a calibration tool.
 */
function gridTexture(color = '#e9edf2', line = '#9aa6b4') {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = color; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = line; g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);
  g.lineWidth = 1; g.globalAlpha = 0.5;
  g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export class TestRoomWorld {
  constructor() { this.id = 'test'; this.depth = 16; }

  attach(engine) {
    this.engine = engine;
    const scene = engine.scene;
    scene.background = new THREE.Color('#0b0f14');
    this.root = new THREE.Group();
    scene.add(this.root);
    scene.add(new THREE.HemisphereLight('#ffffff', '#445566', 1.2));
    const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    sun.position.set(3, 12, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -10; sun.shadow.camera.right = 10;
    sun.shadow.camera.top = 10; sun.shadow.camera.bottom = -10;
    scene.add(sun);
    this.sun = sun;
  }

  onResize(W, H) {
    this.root.clear();
    const D = this.depth;
    const mk = (w, h, color) => {
      const tex = gridTexture(color);
      tex.repeat.set(Math.round(w / 2), Math.round(h / 2));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
      m.receiveShadow = true;
      return m;
    };
    const back = mk(W, H, '#e8ecf1'); back.position.z = -D; this.root.add(back);
    const floor = mk(W, D, '#f1e7d6'); floor.rotation.x = -Math.PI / 2; floor.position.set(0, -H / 2, -D / 2); this.root.add(floor);
    const ceil = mk(W, D, '#dfe6ee'); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, H / 2, -D / 2); this.root.add(ceil);
    const left = mk(D, H, '#e3e9f0'); left.rotation.y = Math.PI / 2; left.position.set(-W / 2, 0, -D / 2); this.root.add(left);
    const right = mk(D, H, '#e3e9f0'); right.rotation.y = -Math.PI / 2; right.position.set(W / 2, 0, -D / 2); this.root.add(right);

    const colors = ['#ff6b4a', '#2fb5a3', '#f4c542', '#5b7cfa', '#e45bbf'];
    this.objs = [];
    const items = [
      [-0.25, -0.35, 0.12, 'box'], [0.22, -0.1, 0.35, 'sphere'], [-0.1, 0.2, 0.6, 'box'],
      [0.25, 0.3, 0.85, 'sphere'], [0, -0.42, 0.9, 'cyl'],
    ];
    items.forEach(([x, y, z, k], i) => {
      const s = 1.6;
      const geo = k === 'box' ? new THREE.BoxGeometry(s, s, s) : k === 'sphere' ? new THREE.SphereGeometry(s * 0.6, 48, 32) : new THREE.CylinderGeometry(0.5, 0.5, 3, 32);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: colors[i], roughness: 0.35, metalness: 0.05 }));
      m.position.set(x * W, y * H, -z * D);
      m.castShadow = m.receiveShadow = true;
      this.root.add(m);
      this.objs.push(m);
    });
  }

  update(dt, t) {
    this.objs?.forEach((o, i) => { o.rotation.y = t * 0.3 + i; o.rotation.x = Math.sin(t * 0.2 + i) * 0.3; });
  }
}
