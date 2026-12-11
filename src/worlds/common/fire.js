import * as THREE from 'three';

/**
 * Procedural flames: crossed vertical cards with a rising noise shader.
 * One shared material per world, intensity via a uniform (fire can die down
 * to embers and be relit). Additive, so they glow through bloom.
 */
export function flameUniforms() {
  return { uTime: { value: 0 }, uI: { value: 1 } };
}

export function flameMaterial(uniforms, { hot = '#fff1b0', mid = '#ff9a2a', cool = '#c4300a', boost = 2.2 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uHot: { value: new THREE.Color(hot) }, uMid: { value: new THREE.Color(mid) }, uCool: { value: new THREE.Color(cool) }, uBoost: { value: boost } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: 'attribute float aSeed; varying vec2 vUv; varying float vSeed; void main(){ vUv = uv; vSeed = aSeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime, uI, uBoost; uniform vec3 uHot, uMid, uCool; varying vec2 vUv; varying float vSeed;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        vec2 p = vUv; float s = vSeed * 13.0;
        float t = uTime * 1.6;
        float q = n(vec2(p.x * 4.0 + s, p.y * 3.0 - t * 1.4)) * 0.6 + n(vec2(p.x * 9.0 - s, p.y * 6.0 - t * 2.3)) * 0.4;
        float w = 0.5 - abs(p.x - 0.5 + (q - 0.5) * 0.25 * p.y);
        float height = mix(0.35, 1.0, uI) * (0.75 + q * 0.35);
        float body = smoothstep(0.0, 0.32 * (1.0 - p.y * 0.75), w) * smoothstep(height, height * 0.35, p.y);
        body *= smoothstep(0.0, 0.06, p.y);
        float core = smoothstep(0.18, 0.42, w) * smoothstep(height * 0.6, 0.0, p.y);
        vec3 col = mix(uCool, uMid, smoothstep(0.0, 0.6, body)) ;
        col = mix(col, uHot, core);
        float a = body * (0.55 + 0.45 * q) * uI;
        gl_FragColor = vec4(col * a * uBoost, 0.0);
      }`,
  });
}

/** crossed flame cards standing on y = 0 */
export function flameMesh(mat, w, h, cards = 3, seed = 1) {
  const g = new THREE.Group();
  for (let i = 0; i < cards; i++) {
    const geo = new THREE.PlaneGeometry(w, h);
    geo.translate(0, h / 2, 0);
    geo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(4).fill(seed * 0.37 + i * 0.61), 1));
    const m = new THREE.Mesh(geo, mat);
    m.rotation.y = (i / cards) * Math.PI;
    m.renderOrder = 7;
    g.add(m);
  }
  return g;
}

/** a candle: wax column, wick and a little flame */
export function candle(flameMat, waxMat, { r = 0.07, h = 0.35, seed = 1 } = {}) {
  const g = new THREE.Group();
  const wax = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, h, 12), waxMat);
  wax.position.y = h / 2; wax.castShadow = true;
  const fl = flameMesh(flameMat, r * 2.2, r * 3.4, 2, seed);
  fl.position.y = h;
  g.add(wax, fl);
  g.userData.flameTop = h + r * 1.6;
  return g;
}
