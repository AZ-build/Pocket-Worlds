/**
 * World 03 — Dragon's Den. A cosy stone room with a crackling fireplace, a
 * hoard of treasure, a cushion, shelves of books and potions, and a little
 * dragon who keeps the fire going, collects shiny things and naps on gold.
 */
const night = { sun: '#ff9a4a', sunI: 1.6, sky: '#4a3a4a', ground: '#1c120c', hemiI: 0.7, fill: 0.15, bg: '#0c0806', exposure: 1.35, env: 0.35, bloom: 0.6, night: 1, window: '#1a2850', winI: 0.15, shafts: 0.0, candles: 1.0, stars: 1, bounce: 0.06 };
const day = { sun: '#ffb070', sunI: 1.4, sky: '#b8c4d8', ground: '#3a2a1c', hemiI: 1.05, fill: 0.35, bg: '#1a120c', exposure: 1.5, env: 0.5, bloom: 0.35, night: 0, window: '#cfe6ff', winI: 2.2, shafts: 0.45, candles: 0.55, stars: 0, bounce: 0.14 };

export const denConfig = {
  id: 'den',
  grade: { contrast: 1.1, saturation: 1.1, vignette: 0.78, vignetteColor: '#140804', lift: [0.012, 0.004, 0.0], gain: [1.05, 0.99, 0.9], grain: 0.014, dof: { focus: 3.5, range: 8, far: 6, amount: 0.7 } },
  bodies: ['./assets/creatures/dragon.bin'],
  name: "Dragon's Den",
  saveVersion: 1,
  depth: 13,
  background: '#0c0806',
  fingerDepth: 3,
  env: { top: '#c8b8a8', mid: '#5a3a28', bottom: '#1a100a', sun: '#ffb060', sunDir: [0, 0.3, -1], sunPower: 6 },
  glass: { vignette: 0.55, fog: true },
  lighting: [
    { h: 0, ...night }, { h: 6, ...night },
    { h: 7.5, ...day, window: '#ffd2a8', winI: 1.6, sky: '#d8b8a8' },
    { h: 10, ...day }, { h: 16.5, ...day },
    { h: 19, ...day, window: '#ffa86a', winI: 1.4, sky: '#c89a88', candles: 0.8 },
    { h: 20.5, ...night, window: '#3a3a78', winI: 0.4 },
    { h: 24, ...night },
  ],
  fixedHours: { day: 12, night: 1 },
  hints: [
    { id: 'tilt', text: 'Tilt your phone to peek around the den', when: 'sensor' },
    { id: 'look', text: 'Move your pointer to look around', when: 'pointer' },
    { id: 'feed', text: 'Tap the top to drop something shiny' },
    { id: 'drag', text: 'Hold and drag. Someone may follow.' },
    { id: 'fog', text: 'If the glass fogs up, wipe it with a finger' },
    { id: 'mouse', text: 'Watch the little hole under the treasure' },
  ],
  arrival: 'Cinder lives here. Drop something shiny from the top.',
  dragon: { name: 'Cinder' },
};
