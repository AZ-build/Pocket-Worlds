import * as THREE from 'three';

/**
 * The front pane. Taps leave a soft ring, the frame is a touch darker, a faint
 * sheen slides as you tilt, and (optionally) breath can fog it up and a finger
 * can wipe the fog away. Sits just behind z = 0 so it never clips the camera.
 */
export class Glass {
  constructor({ tint = new THREE.Color(0.9, 0.97, 1.0), vignette = 0.5, fog = false } = {}) {
    this.ripples = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -100, 0));
    this.fogSize = 64;
    this.fogData = new Uint8Array(this.fogSize * this.fogSize);
    this.fogTex = new THREE.DataTexture(this.fogData, this.fogSize, this.fogSize, THREE.RedFormat);
    this.fogTex.magFilter = this.fogTex.minFilter = THREE.LinearFilter;
    this.fogTex.needsUpdate = true;
    this.fogEnabled = fog;
    this._fogDirty = false;
    this.uniforms = {
      uRipples: { value: this.ripples }, uTime: { value: 0 }, uSize: { value: new THREE.Vector2(8, 16) },
      uEye: { value: new THREE.Vector2() }, uVignette: { value: vignette }, uTint: { value: tint },
      uFog: { value: this.fogTex }, uFogColor: { value: new THREE.Color(0.75, 0.72, 0.7) }, uRain: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec4 uRipples[6]; uniform float uTime, uVignette, uRain; uniform vec2 uSize, uEye; uniform vec3 uTint, uFogColor;
        uniform sampler2D uFog;
        varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        void main(){
          vec2 p = (vUv - 0.5) * uSize;
          float ring = 0.0, dark = 0.0;
          for (int i = 0; i < 6; i++) {
            vec4 r = uRipples[i];
            float age = uTime - r.z;
            if (age < 0.0 || age > 1.4) continue;
            float d = length(p - r.xy);
            float rad = age * 2.6 * (0.35 + 0.65 * r.w);
            float fade = (1.0 - age / 1.4) * r.w;
            ring += exp(-pow((d - rad) * 6.0, 2.0)) * fade * 0.35;
            dark += exp(-pow((d - rad + 0.3) * 6.0, 2.0)) * fade * 0.18;
            ring += exp(-d * d * 7.0) * max(0.0, 0.2 - age) * 2.5 * r.w;
          }
          vec2 q = vUv + uEye * 0.12;
          float sheen = smoothstep(0.2, 0.0, abs(q.x + q.y * 0.55 - 1.0)) * 0.022
                      + smoothstep(0.05, 0.0, abs(q.x + q.y * 0.55 - 1.18)) * 0.012;
          vec2 v = vUv - 0.5;
          float vig = smoothstep(0.3, 0.74, length(v * vec2(1.05, 0.8))) * uVignette;
          float fog = texture2D(uFog, vUv).r;
          fog *= 0.75 + 0.25 * hash(floor(vUv * vec2(180.0, 360.0)));
          // rain on the pane: still beads plus a few drops that run down in fits and starts, each with a bright rim and a darker lens
          float rb = 0.0, rd = 0.0;
          if (uRain > 0.01) {
            vec2 g = vUv * vec2(22.0, 22.0 * uSize.y / uSize.x); vec2 id = floor(g), f = fract(g) - 0.5;
            float h1 = hash(id), h2 = hash(id + 7.3);
            if (h1 < 0.3 * uRain) { vec2 o = vec2(h2 - 0.5, hash(id + 3.1) - 0.5) * 0.6; float r = 0.07 + 0.16 * h2 * h2; float d = length((f - o) * vec2(1.0, 0.85)) / r;
              vec2 q = (f - o) / r; float spec = exp(-dot(q - vec2(-0.32, 0.36), q - vec2(-0.32, 0.36)) * 22.0);
              float lower = smoothstep(0.6, 0.95, d) * smoothstep(1.0, 0.9, d) * smoothstep(0.1, -0.6, q.y);
              rb += (spec * 0.9 + lower * 0.25) * step(d, 1.0); rd += smoothstep(1.0, 0.7, d) * 0.1; }
            vec2 g2 = vUv * vec2(9.0, 1.0); float col2 = floor(g2.x), hx = hash(vec2(col2, 4.0));
            if (hx < 0.6 * uRain) { float sp = 0.06 + hx * 0.08; float y = 1.0 - fract(uTime * sp + hx * 13.0 + floor(uTime * sp * 0.0)); y += sin(uTime * 3.0 + hx * 20.0) * 0.004;
              float x = (col2 + 0.3 + 0.4 * hash(vec2(col2, 9.0))) / 9.0; vec2 dd = (vUv - vec2(x, y)) * vec2(uSize.x, uSize.y); float d = length(dd * vec2(1.0, 0.8)) / 0.09;
              vec2 q2 = dd / 0.09; rb += exp(-dot(q2 - vec2(-0.3, 0.35), q2 - vec2(-0.3, 0.35)) * 14.0) * 1.1 + smoothstep(0.7, 0.95, d) * smoothstep(1.0, 0.9, d) * 0.3; rd += smoothstep(1.0, 0.5, d) * 0.15;
              float trail = smoothstep(0.03, 0.0, abs(dd.x)) * step(0.0, dd.y) * exp(-dd.y * 1.6); rb += trail * 0.12; }
          }
          vec3 col = uTint * (ring + sheen + rb * uRain) + uFogColor * fog * 0.42;
          gl_FragColor = vec4(col, clamp(vig + dark + fog * 0.35 + rd * uRain, 0.0, 0.95));
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.renderOrder = 100;
    this.mesh.frustumCulled = false;
    this._i = 0;
  }

  resize(W, H) { this.W = W; this.H = H; this.mesh.scale.set(W, H, 1); this.mesh.position.set(0, 0, -0.05); this.uniforms.uSize.value.set(W, H); }
  tap(x, y, t, strength = 1) { this.ripples[this._i].set(x, y, t, strength); this._i = (this._i + 1) % this.ripples.length; }

  /** add (amount > 0) or wipe (amount < 0) fog around a glass point */
  fogAt(x, y, radius, amount) {
    if (!this.W) return;
    const n = this.fogSize, d = this.fogData;
    const cx = (x / this.W + 0.5) * n, cy = (y / this.H + 0.5) * n;
    const rx = (radius / this.W) * n, ry = (radius / this.H) * n;
    for (let j = Math.max(0, Math.floor(cy - ry)); j < Math.min(n, Math.ceil(cy + ry)); j++) {
      for (let i = Math.max(0, Math.floor(cx - rx)); i < Math.min(n, Math.ceil(cx + rx)); i++) {
        const dd = ((i - cx) / rx) ** 2 + ((j - cy) / ry) ** 2;
        if (dd > 1) continue;
        const k = j * n + i;
        const f = (1 - dd) * amount * 255;
        d[k] = Math.max(0, Math.min(255, d[k] + f));
      }
    }
    this._fogDirty = true;
  }

  update(t, eye, dt) {
    this.uniforms.uTime.value = t;
    this.uniforms.uEye.value.set(eye.x, eye.y);
    if (!this.fogEnabled) return;
    // fog evaporates
    this._evap = (this._evap || 0) + dt;
    if (this._evap > 0.1) {
      const d = this.fogData;
      let any = false;
      // thin edges vanish first, so a breath patch shrinks the way real condensation does (~8 s)
      for (let i = 0; i < d.length; i++) if (d[i]) { d[i] = Math.max(0, Math.floor(d[i] * 0.965) - 1); any = true; }
      this._evap = 0;
      if (any) this._fogDirty = true;
    }
    if (this._fogDirty) { this.fogTex.needsUpdate = true; this._fogDirty = false; }
  }
}
