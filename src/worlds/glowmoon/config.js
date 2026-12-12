/**
 * World 04 — Glowmoon Terrarium. A slice of an alien moon under glass: a
 * violet sky with two moons, floating rock islands, bioluminescent plants, an
 * energy crystal, and three drifting jelly-like creatures that glow.
 */
const night = { sun: '#7a8cff', sunI: 0.6, sky: '#6a5ac8', ground: '#1a1038', hemiI: 0.9, fill: 0.1, bg: '#06041a', fog: '#120a30', exposure: 1.0, env: 0.3, bloom: 0.9, night: 1, skyTint: '#ffffff', glow: 1.0, veins: 1.0 };
const day = { sun: '#ffc8e8', sunI: 1.4, sky: '#a898ff', ground: '#2a1a50', hemiI: 1.2, fill: 0.25, bg: '#2a1a5a', fog: '#3a2a70', exposure: 1.0, env: 0.5, bloom: 0.55, night: 0.35, skyTint: '#ffd8f0', glow: 0.55, veins: 0.5 };

export const glowmoonConfig = {
  id: 'glowmoon',
  grade: { contrast: 1.1, saturation: 1.22, vignette: 0.72, vignetteColor: '#0a0420', aberration: 0.008, lift: [0.006, 0.0, 0.016], grain: 0.012, dof: { focus: 3, range: 10, far: 7, amount: 0.7 } },
  name: 'Glowmoon Terrarium',
  saveVersion: 1,
  depth: 14,
  background: '#06041a',
  fog: '#120a30',
  fogFar: 5,
  fingerDepth: 4,
  env: { top: '#8a7aff', mid: '#2a1a5a', bottom: '#0a0618', sun: '#c8b8ff', sunDir: [0.3, 1, -0.6], sunPower: 3 },
  glass: { vignette: 0.6 },
  lighting: [
    { h: 0, ...night }, { h: 6, ...night },
    { h: 8, ...day, skyTint: '#ffc8d8' }, { h: 16, ...day },
    { h: 19, ...day, skyTint: '#ffb0c8', glow: 0.7 },
    { h: 21, ...night }, { h: 24, ...night },
  ],
  fixedHours: { day: 12, night: 1 },
  hints: [
    { id: 'tilt', text: 'Tilt your phone to look under the islands', when: 'sensor' },
    { id: 'look', text: 'Move your pointer to look around', when: 'pointer' },
    { id: 'drag', text: 'Hold your finger still. They love light.' },
    { id: 'feed', text: 'Tap the top to drift some glow-spores down' },
    { id: 'crystal', text: 'Tap the crystal' },
    { id: 'crab', text: 'A crab lives behind the pool. It is shy.' },
  ],
  arrival: 'Lumi, Wisp and Nim drift here. They love a still finger.',
  roster: [
    { name: 'Lumi', color: '#4af0ff', accent: '#b8fbff' },
    { name: 'Wisp', color: '#ff5ad8', accent: '#ffc8f4' },
    { name: 'Nim', color: '#a8ff5a', accent: '#e8ffc8' },
  ],
};
