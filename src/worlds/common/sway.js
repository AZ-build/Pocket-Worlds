import * as THREE from 'three';

/**
 * Wind sway for foliage, patched into standard materials. Each world owns one
 * uniforms object so plants in different worlds never fight over state.
 * Geometry tells the shader how bendy each vertex is via the "aBend" attribute
 * (0 at the root, 1 at the tip); without it uv.y is used.
 */
export function makeSwayUniforms() {
  return {
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector2(0.18, 0.06) },
    uGust: { value: 0 },
    uPushPos: { value: new THREE.Vector3(0, -99, 0) },
    uPushStrength: { value: 0 },
    // sunlight glowing through thin leaves and blades (0 = off); worlds drive it from their lighting
    uTrans: { value: 0 },
    uTransColor: { value: new THREE.Color(1, 0.95, 0.7) },
  };
}

export function swayMaterial(mat, uniforms, { amount = 1, freq = 1, useAttr = false, glow = null } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.uniforms.uSwayAmt = { value: amount };
    sh.uniforms.uSwayFreq = { value: freq };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime, uGust, uSwayAmt, uSwayFreq, uPushStrength; uniform vec2 uWind; uniform vec3 uPushPos;
        ${useAttr ? 'attribute float aBend;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float bend = ${useAttr ? 'aBend' : 'uv.y'};
          bend = bend * bend;
          vec4 wp = modelMatrix * vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          #endif
          float ph = wp.x * 0.7 + wp.z * 0.45;
          float s = sin(uTime * 1.3 * uSwayFreq + ph) * 0.6 + sin(uTime * 2.7 * uSwayFreq + ph * 1.9) * 0.25;
          vec3 off = vec3(uWind.x * (s + 0.4) * (1.0 + uGust), 0.0, uWind.y * s) * uSwayAmt * bend;
          vec3 d = wp.xyz - uPushPos;
          float near = exp(-dot(d, d) * 0.35) * uPushStrength;
          off.xz += normalize(d.xz + 0.0001) * near * 0.9 * bend;
          // convert world offset back into local space of the instance/model (approx: no scale)
          #ifdef USE_INSTANCING
            off = (inverse(mat3(modelMatrix) * mat3(instanceMatrix)) * off);
          #else
            off = inverse(mat3(modelMatrix)) * off;
          #endif
          transformed += off;
        }`);
    if (sh.fragmentShader.includes('#include <emissivemap_fragment>') && uniforms.uTrans) {
      // cheap translucency: the leaf's own colour lets light through, strongest on the side facing away
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTrans; uniform vec3 uTransColor;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * uTransColor * uTrans * (gl_FrontFacing ? 0.45 : 1.0);');
    }
  };
  mat.customProgramCacheKey = () => 'sway' + (useAttr ? 'A' : 'U');
  return mat;
}
