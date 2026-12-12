import * as THREE from 'three';

const SOFT_DOT = /* glsl */ `
  float softDot(vec2 pc, float hard){ vec2 d = pc - 0.5; float r = length(d) * 2.0; return pow(clamp(1.0 - r, 0.0, 1.0), hard); }`;

/**
 * Ambient floaters animated entirely on the GPU: dust in sunbeams, fireflies,
 * pollen, magic sparkles, embers. One draw call.
 */
export class Motes {
  constructor(count, box, { color = '#fff2c8', size = 0.06, speed = 0.15, blink = 0, rise = 0, opacity = 0.6, additive = true, glow = 1.5 } = {}) {
    const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = box.min.x + Math.random() * (box.max.x - box.min.x);
      pos[i * 3 + 1] = box.min.y + Math.random() * (box.max.y - box.min.y);
      pos[i * 3 + 2] = box.min.z + Math.random() * (box.max.z - box.min.z);
      seed[i * 4] = Math.random() * 100; seed[i * 4 + 1] = 0.5 + Math.random();
      seed[i * 4 + 2] = Math.random(); seed[i * 4 + 3] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.uniforms = {
      uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uSize: { value: size }, uSpeed: { value: speed },
      uBlink: { value: blink }, uRise: { value: rise }, uOpacity: { value: opacity }, uGlow: { value: glow },
      uBoxMin: { value: box.min.clone() }, uBoxMax: { value: box.max.clone() }, uScale: { value: window.innerHeight / 16 },
      uLight: { value: 1 }, uSync: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; uniform float uTime, uSize, uSpeed, uBlink, uRise, uScale, uSync; uniform vec3 uBoxMin, uBoxMax;
        varying float vA;
        void main(){
          vec3 p = position;
          float t = uTime * uSpeed * aSeed.y + aSeed.x;
          p += vec3(sin(t * 1.1) + sin(t * 0.37 + 2.0) * 0.6, sin(t * 0.83 + 1.0) * 0.7, cos(t * 0.71) + sin(t * 0.29) * 0.5) * 0.6;
          vec3 span = uBoxMax - uBoxMin;
          p.y = uBoxMin.y + mod(p.y - uBoxMin.y + uTime * uRise * aSeed.y, span.y);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = mix(1.0, smoothstep(0.55, 1.0, sin(uTime * (0.6 + aSeed.z) * 1.7 + aSeed.x * 6.0)), uBlink);
          // synchronous mode: flashes roll across the scene in waves, everyone in step
          tw = mix(tw, smoothstep(0.8, 1.0, sin(uTime * 2.6 - p.x * 0.45 - p.z * 0.15)) * 1.4, uSync * uBlink);
          float edge = smoothstep(0.0, 0.08, (p.y - uBoxMin.y) / span.y) * smoothstep(1.0, 0.85, (p.y - uBoxMin.y) / span.y);
          vA = tw * edge * (0.5 + aSeed.w * 0.5);
          gl_PointSize = uSize * (0.6 + aSeed.w * 0.8) * uScale * 34.0 / -mv.z;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity, uGlow, uLight; varying float vA;
        ${SOFT_DOT}
        void main(){ float a = softDot(gl_PointCoord, uGlow) * vA * uOpacity * uLight; if (a < 0.003) discard; gl_FragColor = vec4(uColor * a, a); }`,
    });
    if (additive) { mat.blending = THREE.CustomBlending; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneFactor; }
    else { mat.blending = THREE.CustomBlending; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor; }
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  update(t) { this.uniforms.uTime.value = t; this.uniforms.uScale.value = window.innerHeight / 16; }
}

/**
 * Short-lived CPU particles: splashes, smoke, sparks, coins of light, crumbs.
 * Each has velocity, gravity, drag, growth and a colour.
 */
export class Puffs {
  constructor(max = 200, { additive = false, texture = 'soft' } = {}) {
    this.max = max;
    this.items = [];
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = geo;
    this.uniforms = { uScale: { value: window.innerHeight / 16 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vCol;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; vCol = aCol;
          gl_PointSize = aSize * uScale * 34.0 / -mv.z; }`,
      fragmentShader: /* glsl */ `
        varying vec4 vCol; ${SOFT_DOT}
        void main(){ float a = softDot(gl_PointCoord, ${texture === 'hard' ? '0.6' : '1.6'}) * vCol.a; if (a < 0.003) discard; gl_FragColor = vec4(vCol.rgb * a, ${additive ? '0.0' : 'a'}); }`,
    });
    this.mesh = new THREE.Points(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  spawn(p, v, { life = 1, size = 0.2, grow = 0, color = '#ffffff', alpha = 1, gravity = 0, drag = 0.5, floor = -Infinity } = {}) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({ p: p.clone(), v: v.clone(), age: 0, life, size, grow, c: new THREE.Color(color), alpha, gravity, drag, floor });
  }

  update(dt) {
    this.uniforms.uScale.value = window.innerHeight / 16;
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const q = it[i];
      q.age += dt;
      if (q.age >= q.life) { it.splice(i, 1); continue; }
      q.v.y -= q.gravity * dt;
      q.v.multiplyScalar(Math.exp(-q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      if (q.p.y < q.floor) { q.p.y = q.floor; q.v.y *= -0.3; q.v.x *= 0.6; q.v.z *= 0.6; }
    }
    for (let i = 0; i < this.max; i++) {
      const q = it[i];
      if (!q) { this.size[i] = 0; this.col[i * 4 + 3] = 0; continue; }
      const k = q.age / q.life;
      this.pos[i * 3] = q.p.x; this.pos[i * 3 + 1] = q.p.y; this.pos[i * 3 + 2] = q.p.z;
      this.size[i] = q.size + q.grow * q.age;
      const a = q.alpha * Math.min(1, k * 8) * (1 - k) * (1 - k * 0.3);
      this.col[i * 4] = q.c.r; this.col[i * 4 + 1] = q.c.g; this.col[i * 4 + 2] = q.c.b; this.col[i * 4 + 3] = a;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aCol.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
  }
}

/** Additive god-ray planes ("light shafts") from a slanted source. */
export function buildShafts(count, { from, spread, length, width = 1.2, color = '#fff1c4', seed = 1 }) {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 }, uI: { value: 0.5 }, uColor: { value: new THREE.Color(color) } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'varying vec2 vUv; varying float vSeed; attribute float aSeed; void main(){ vUv = uv; vSeed = aSeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uI; uniform vec3 uColor; varying vec2 vUv; varying float vSeed;
      void main(){
        float x = abs(vUv.x - 0.5) * 2.0;
        float a = pow(1.0 - x, 2.2) * smoothstep(0.0, 0.25, vUv.y) * pow(vUv.y, 0.6);
        a *= 0.65 + 0.35 * sin(uTime * (0.25 + vSeed * 0.2) + vSeed * 10.0);
        gl_FragColor = vec4(uColor * a * uI, 0.0);
      }`,
  });
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    const w = width * (0.6 + rnd() * 0.9);
    const geo = new THREE.PlaneGeometry(w, length, 1, 1);
    geo.translate(0, -length / 2, 0);
    // uv.y = 1 at the source
    const seedA = new Float32Array(4).fill(rnd());
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seedA, 1));
    const m = new THREE.Mesh(geo, mat);
    m.position.set(from.x + (rnd() - 0.5) * spread.x, from.y, from.z + (rnd() - 0.5) * spread.z);
    m.rotation.set(0, (rnd() - 0.5) * 0.5, 0.32 + (rnd() - 0.5) * 0.1, 'YXZ');
    m.renderOrder = 4;
    group.add(m);
  }
  group.userData.uniforms = uniforms;
  return group;
}
