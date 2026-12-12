/**
 * World 02 — Jungle Treehouse. A sunlit pocket of rainforest with a treehouse,
 * a ladder, a rope swing, a waterfall pool, a toy ball and fruit. Home of a
 * ring-tailed lemur. Pure data; behaviour lives in JungleWorld.js / Lemur.js.
 */
const night = { sun: '#8aa8f0', sunI: 0.95, sky: '#34507f', ground: '#0c1410', hemiI: 0.95, fill: 0.22, bg: '#0a1612', fog: '#0b1a1a', exposure: 1.35, env: 0.25, bloom: 0.55, night: 1, backdrop: '#26385a', shafts: 0.0, lantern: 1.0, fireflies: 1, motes: 0.0, water: '#24496a' };
const day = { sun: '#fff1d0', sunI: 3.6, sky: '#e4f6d4', ground: '#5a4a30', hemiI: 1.5, fill: 0.6, bg: '#7fa86b', fog: '#a8c896', exposure: 1.12, env: 0.6, bloom: 0.18, night: 0, backdrop: '#ffffff', shafts: 0.55, lantern: 0.0, fireflies: 0, motes: 1, water: '#2f6a66' };

export const jungleConfig = {
  id: 'jungle',
  grade: { contrast: 1.12, saturation: 1.16, vignette: 0.62, vignetteColor: '#06120a', lift: [0.0, 0.008, 0.0], gain: [1.04, 1.0, 0.93], grain: 0.012, dof: { focus: 3, range: 9, far: 7, amount: 0.7 } },
  bodies: ['./assets/creatures/lemur.bin'],
  name: 'Jungle Treehouse',
  saveVersion: 1,
  depth: 14,
  background: '#7fa86b',
  fog: '#9cc08a',
  fogFar: 7,
  fingerDepth: 3.2,
  env: { top: '#e8ffd8', mid: '#5f8a4a', bottom: '#2b2416', sun: '#fff3d0', sunDir: [-0.4, 1, -0.3], sunPower: 4 },
  glass: { vignette: 0.42, fog: true },
  lighting: [
    { h: 0, ...night },
    { h: 5.3, ...night },
    { h: 7, ...day, sun: '#ffc690', sunI: 2.2, sky: '#ffd9b0', hemiI: 0.8, bg: '#c49a6e', fog: '#d0a77c', backdrop: '#ffd2a8', bloom: 0.25, shafts: 0.8, lantern: 0.3, motes: 1, water: '#4a7a78' },
    { h: 10, ...day },
    { h: 16.5, ...day },
    { h: 18.6, ...day, sun: '#ffa860', sunI: 2.4, sky: '#ffc9a0', hemiI: 0.75, bg: '#b5835c', fog: '#c0875e', backdrop: '#ffb98c', bloom: 0.3, shafts: 0.9, lantern: 0.5, water: '#3f6068' },
    { h: 20.3, ...night, sunI: 0.6, sky: '#4a4f80', hemiI: 0.6, bg: '#1a2034', fog: '#1d2436', backdrop: '#5b5f99', lantern: 0.9, fireflies: 0.6 },
    { h: 22, ...night },
    { h: 24, ...night },
  ],
  fixedHours: { day: 12, night: 1 },
  hints: [
    { id: 'tilt', text: 'Tilt your phone to look around the jungle', when: 'sensor' },
    { id: 'look', text: 'Move your pointer to look around', when: 'pointer' },
    { id: 'feed', text: 'Tap the leaves at the top to drop a fruit' },
    { id: 'drag', text: 'Hold and drag. Someone is curious.' },
    { id: 'ball', text: 'Tap the ball or the rope' },
    { id: 'frog', text: 'Listen for the frog by the pool at night' },
  ],
  arrival: 'Mango lives here. Drop a fruit from the canopy.',
  treat: 'fruit',
  lemur: { name: 'Mango' },
};
