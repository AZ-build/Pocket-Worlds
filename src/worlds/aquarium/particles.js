import * as THREE from 'three';
import { underwater, waterUniforms } from './caustics.js';

/* ================================================================ bubbles */
const bubbleVert = /* glsl */ `
varying vec3 vN; varying vec3 vV;
void main(){
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const bubbleFrag = /* glsl */ `
uniform vec3 uTint; uniform float uBright;
varying vec3 vN; varying vec3 vV;
void main(){
  vec3 n = normalize(vN), v = normalize(vV);
  float ndv = abs(dot(n, v));
  // an air bubble in water: clear middle, a bright mirrored rim (total internal reflection),
  // a hot specular from the light above and a soft refracted glow on the underside
  float rim = pow(1.0 - ndv, 2.5);
  float ring = smoothstep(0.55, 0.95, 1.0 - ndv) * (1.0 - smoothstep(0.95, 1.0, 1.0 - ndv));
  float spec = pow(max(dot(n, normalize(vec3(-0.35, 0.75, 0.55))), 0.0), 90.0);
  float under = pow(max(dot(n, normalize(vec3(0.25, -0.8, 0.5))), 0.0), 8.0);
  vec3 col = uTint * (0.18 + rim * 1.2 + ring * 0.6) + vec3(spec * 6.0) + uTint * under * 0.7;
  float a = clamp(0.05 + rim * 0.85 + spec + under * 0.3, 0.0, 1.0);
  gl_FragColor = vec4(col * uBright, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Bubbles {
  constructor(max = 260) {
    this.max = max;
    this.list = [];
    this.uniforms = { uTint: { value: new THREE.Color('#dff8ff') }, uBright: { value: 1 } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: bubbleVert, fragmentShader: bubbleFrag, transparent: true, depthWrite: false });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.emitters = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
    this.onPop = null;
  }

  addEmitter(pos, rate = 10, spread = 0.12) { const e = { pos: pos.clone(), rate, spread, acc: 0, burst: 0 }; this.emitters.push(e); return e; }

  spawn(pos, r = 0.08 + Math.random() * 0.1, spread = 0.1) {
    if (this.list.length >= this.max) return;
    this.list.push({
      p: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, 0, (Math.random() - 0.5) * spread)),
      r, vy: 0.3 + Math.random() * 0.4, ph: Math.random() * 10, wob: 0.6 + Math.random() * 1.4,
    });
  }

  burst(pos, n = 24, spread = 0.5) { for (let i = 0; i < n; i++) this.spawn(pos, 0.05 + Math.random() * 0.17, spread); }

  update(dt, t, surfaceY) {
    for (const e of this.emitters) {
      // gusty: rate breathes in and out so it never looks like a loop
      const rate = e.rate * (0.6 + 0.4 * Math.sin(t * 0.43 + e.pos.x) + 0.25 * Math.sin(t * 1.7));
      e.acc += dt * Math.max(1, rate);
      while (e.acc > 1) { e.acc--; this.spawn(e.pos, 0.04 + Math.random() ** 2 * 0.18, e.spread); }
    }
    let n = 0;
    const m = this._m, q = this._q, s = this._s;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      // bigger bubbles rise faster; they wobble side to side
      b.vy = Math.min(b.vy + dt * (1.2 + b.r * 6), 1.4 + b.r * 9);
      b.p.y += b.vy * dt;
      b.p.x += Math.sin(t * 4.5 * b.wob + b.ph) * dt * (0.3 + b.r * 2);
      b.p.z += Math.cos(t * 3.7 * b.wob + b.ph) * dt * (0.2 + b.r * 1.5);
      if (b.p.y > surfaceY - b.r) { this.list.splice(i, 1); this.onPop?.(b); continue; }
    }
    for (const b of this.list) {
      const squash = 1 - Math.min(0.35, b.r * 1.6) * (0.6 + 0.4 * Math.sin(t * 9 * b.wob + b.ph));
      s.set(b.r / Math.sqrt(squash), b.r * squash, b.r / Math.sqrt(squash));
      m.compose(b.p, q, s);
      this.mesh.setMatrixAt(n++, m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* ================================================================ floating motes */
export class Motes {
  constructor(count, W, H, D) {
    this.count = count;
    const pos = new Float32Array(count * 3), seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * W; pos[i * 3 + 1] = (Math.random() - 0.5) * H; pos[i * 3 + 2] = -Math.random() * D;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.uniforms = { uTime: waterUniforms.uTime, uSize: { value: 40 }, uColor: { value: new THREE.Color('#d8f4ff') }, uOpacity: { value: 0.45 }, uBox: { value: new THREE.Vector3(W, H, D) } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime, uSize; uniform vec3 uBox; attribute float aSeed; varying float vA;
        void main(){
          vec3 p = position;
          p.x += sin(uTime * 0.13 + aSeed * 40.0) * 0.6 + uTime * 0.05;
          p.y += sin(uTime * 0.11 + aSeed * 17.0) * 0.5 + uTime * (0.03 + aSeed * 0.05);
          p.z += cos(uTime * 0.09 + aSeed * 23.0) * 0.5;
          p.x = mod(p.x + uBox.x * 0.5, uBox.x) - uBox.x * 0.5;
          p.y = mod(p.y + uBox.y * 0.5, uBox.y) - uBox.y * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = uSize * (0.35 + aSeed * 0.9) / -mv.z;
          vA = 0.35 + 0.65 * fract(aSeed * 7.13);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity; varying float vA;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); float a = smoothstep(0.25, 0.0, d); gl_FragColor = vec4(uColor * a * uOpacity * vA, 1.0); }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }
}

/* ================================================================ food */
const FOOD_COLORS = ['#e2672c', '#d8452e', '#f0a33a', '#7aa84a', '#c9a15a'].map((c) => new THREE.Color(c));
export class Food {
  constructor(max = 90) {
    this.max = max;
    this.items = [];
    const g = new THREE.PlaneGeometry(0.2, 0.15, 1, 1);
    const p = g.attributes.position;
    p.setXY(0, -0.12, 0.06); p.setXY(1, 0.09, 0.09); p.setXY(3, 0.1, -0.07); p.setXY(2, -0.07, -0.08);
    g.computeVertexNormals();
    const mat = underwater(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), { causticAmount: 0.6 });
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, FOOD_COLORS[i % FOOD_COLORS.length]);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3(1, 1, 1);
    this.onEat = null;
  }

  drop(x, z, surfaceY, n = 10) {
    for (let i = 0; i < n; i++) {
      if (this.items.length >= this.max) this.items.shift();
      const item = {
        pos: new THREE.Vector3(x + (Math.random() - 0.5) * 1.2, surfaceY - 0.05, z + (Math.random() - 0.5) * 1.0),
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3),
        rot: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3),
        float: 0.6 + Math.random() * 1.6, age: 0, alive: true, edible: true, settled: false, scale: 0.8 + Math.random() * 0.6,
        eat: null,
      };
      item.eat = (who) => { item.alive = false; this.onEat?.(item, who); };
      this.items.push(item);
    }
  }

  update(dt, t, floorAt, surfaceY, slosh) {
    let n = 0;
    const m = this._m, q = this._q, e = this._e, s = this._s;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const f = this.items[i];
      f.age += dt;
      if (!f.alive || f.age > 60) { this.items.splice(i, 1); continue; }
      if (f.age < f.float) {
        // floating on the surface, drifting
        f.pos.y = surfaceY - 0.05 + Math.sin(t * 2 + f.rot.x) * 0.02;
        f.pos.x += f.vel.x * dt; f.pos.z += f.vel.z * dt;
      } else if (!f.settled) {
        // sink with a flutter, terminal velocity
        f.vel.y = Math.max(f.vel.y - dt * 0.6, -0.55);
        f.vel.x += Math.sin(t * 1.9 + f.rot.y * 3) * dt * 0.5 + (slosh?.x || 0) * dt;
        f.vel.z += Math.cos(t * 1.5 + f.rot.z * 3) * dt * 0.4;
        f.vel.x *= 0.98; f.vel.z *= 0.98;
        f.pos.addScaledVector(f.vel, dt);
        f.rot.addScaledVector(f.spin, dt);
        const fl = floorAt(f.pos.x, f.pos.z) + 0.05;
        if (f.pos.y <= fl) { f.pos.y = fl; f.settled = true; f.rot.x = -Math.PI / 2; f.rot.z = 0; }
      }
      const fade = f.age > 50 ? 1 - (f.age - 50) / 10 : 1;
      e.set(f.rot.x, f.rot.y, f.rot.z); q.setFromEuler(e);
      s.setScalar(f.scale * fade);
      m.compose(f.pos, q, s);
      this.mesh.setMatrixAt(n++, m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* ================================================================ glass overlay */
export class GlassOverlay {
  constructor() {
    this.ripples = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -100, 0));
    this.uniforms = {
      uRipples: { value: this.ripples }, uTime: { value: 0 }, uSize: { value: new THREE.Vector2(8, 16) },
      uEye: { value: new THREE.Vector2() }, uVignette: { value: 0.55 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec4 uRipples[6]; uniform float uTime, uVignette; uniform vec2 uSize, uEye;
        varying vec2 vUv;
        void main(){
          vec2 p = (vUv - 0.5) * uSize;
          float ring = 0.0, dark = 0.0;
          for (int i = 0; i < 6; i++) {
            vec4 r = uRipples[i];
            float age = uTime - r.z;
            if (age < 0.0 || age > 1.6) continue;
            float d = length(p - r.xy);
            float rad = age * 3.2 * (0.35 + 0.65 * r.w);
            float fade = (1.0 - age / 1.6) * r.w;
            ring += exp(-pow((d - rad) * 5.0, 2.0)) * fade * 0.55;
            dark += exp(-pow((d - rad + 0.35) * 5.0, 2.0)) * fade * 0.25;
            ring += exp(-d * d * 6.0) * max(0.0, 0.25 - age) * 3.0 * r.w; // contact glint
          }
          // faint sheen on the glass that slides as you move
          vec2 q = vUv + uEye * 0.12;
          float sheen = smoothstep(0.22, 0.0, abs(q.x + q.y * 0.55 - 1.0)) * 0.018;
          // vignette: the window frame is slightly darker
          vec2 v = vUv - 0.5;
          float vig = smoothstep(0.3, 0.72, length(v * vec2(1.05, 0.8))) * uVignette;
          // premultiplied: light rings add, vignette/dark ring attenuate what's behind
          vec3 col = vec3(0.85, 0.97, 1.0) * (ring + sheen);
          gl_FragColor = vec4(col, clamp(vig + dark, 0.0, 0.95));
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.renderOrder = 100;
    this.mesh.frustumCulled = false;
    this._i = 0;
  }
  resize(W, H) { this.mesh.scale.set(W, H, 1); this.mesh.position.set(0, 0, -0.05); this.uniforms.uSize.value.set(W, H); }
  tap(x, y, t, strength = 1) { this.ripples[this._i].set(x, y, t, strength); this._i = (this._i + 1) % this.ripples.length; }
}
