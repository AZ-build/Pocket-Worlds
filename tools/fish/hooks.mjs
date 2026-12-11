export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: new URL('../../vendor/three/build/three.module.js', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
