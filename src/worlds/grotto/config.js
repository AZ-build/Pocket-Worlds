/**
 * World 05 — Mossglow Hollow. The inside of an old hollow tree: bark walls,
 * a mossy floor, roots overhead strung with fairy lights, glowing mushrooms,
 * a tiny pond, a round doorway out to the forest, and Pip the fox-moth, who
 * keeps the moon lantern topped up with sparkles and hoards little treasures.
 */
const night = { sun: '#9ab0ff', sunI: 0.5, sky: '#5a5aa0', ground: '#1e1810', hemiI: 0.6, fill: 0.08, bg: '#06070c', exposure: 1.2, env: 0.3, bloom: 0.75, night: 1, door: '#2a3670', doorI: 0.2, shafts: 0, fairy: 1.0, mush: 1.0, stars: 1, bounce: 0.14 };
const day = { sun: '#ffe2b0', sunI: 2.0, sky: '#eef4dc', ground: '#5a4a30', hemiI: 1.25, fill: 0.45, bg: '#1a1a10', exposure: 1.3, env: 0.55, bloom: 0.4, night: 0, door: '#e8f4ff', doorI: 2.4, shafts: 0.6, fairy: 0.45, mush: 0.35, stars: 0, bounce: 0.55 };

export const grottoConfig = {
  id: 'grotto',
  grade: { contrast: 1.08, saturation: 1.1, vignette: 0.5, vignetteColor: '#06080a', lift: [0.0, 0.006, 0.01], gain: [1.03, 1.0, 0.95], grain: 0.012, dof: { focus: 3, range: 8, far: 6, amount: 0.7 } },
  bodies: ['./assets/creatures/pip.bin'],
  name: 'Mossglow Hollow',
  saveVersion: 1,
  depth: 12,
  background: '#06070c',
  fingerDepth: 3,
  env: { top: '#d8e8c8', mid: '#4a4028', bottom: '#120e08', sun: '#ffe0a0', sunDir: [0.2, 0.6, -1], sunPower: 5 },
  glass: { vignette: 0.6, fog: true },
  lighting: [
    { h: 0, ...night }, { h: 5.5, ...night },
    { h: 7.5, ...day, door: '#ffd8b0', doorI: 1.8, sun: '#ffc890' },
    { h: 10, ...day }, { h: 16.5, ...day },
    { h: 19, ...day, door: '#ffa880', doorI: 1.5, sun: '#ffa070', fairy: 0.8, mush: 0.6 },
    { h: 20.5, ...night, door: '#4a4a90', doorI: 0.4 },
    { h: 24, ...night },
  ],
  fixedHours: { day: 12, night: 1 },
  hints: [
    { id: 'tilt', text: 'Tilt your phone to peek around the hollow', when: 'sensor' },
    { id: 'look', text: 'Move your pointer to look around', when: 'pointer' },
    { id: 'feed', text: 'Tap the top to drop a little treasure' },
    { id: 'drag', text: 'Hold and drag. Pip loves to follow.' },
    { id: 'lantern', text: 'Tap the moon lantern or the mushrooms' },
    { id: 'snail', text: 'Someone small is climbing the pink mushroom' },
  ],
  arrival: 'Pip lives here. Drop a treasure from the top.',
  pip: { name: 'Pip' },
};
