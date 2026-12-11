/**
 * World 01 — Living Aquarium. Pure data: layout, lighting, species tuning and
 * the starting roster. The engine and shell know nothing about fish; a new
 * world is a new config + world class registered in worlds/index.js.
 *
 * Coordinates for decor: x ∈ [-0.5, 0.5] of tank width, z ∈ [0, 1] of tank
 * depth (0 = front glass, 1 = back wall), scale in world units.
 */
export const aquariumConfig = {
  id: 'aquarium',
  name: 'Living Aquarium',
  depth: 15,

  decor: [
    { type: 'rockArch', x: 0.16, z: 0.62, scale: 1.0, rot: -0.25 },
    { type: 'rock', x: -0.34, z: 0.5, scale: 1.25, seed: 3 },
    { type: 'rock', x: 0.38, z: 0.3, scale: 0.8, seed: 7 },
    { type: 'rock', x: -0.08, z: 0.86, scale: 1.0, seed: 11 },
    { type: 'rock', x: 0.05, z: 0.2, scale: 0.45, seed: 21 },
    { type: 'rock', x: -0.24, z: 0.16, scale: 0.4, seed: 23 },
    { type: 'rock', x: 0.42, z: 0.75, scale: 0.65, seed: 29 },
    { type: 'pebbles', count: 140 },
    { type: 'staghorn', x: 0.33, z: 0.22, scale: 1.05, seed: 2, color: ['#e2577a', '#ffb3c2'] },
    { type: 'staghorn', x: 0.3, z: 0.88, scale: 1.3, seed: 4, color: ['#e0673f', '#ffc39a'] },
    { type: 'staghorn', x: -0.38, z: 0.33, scale: 0.75, seed: 9, color: ['#7a4fd6', '#d4b8ff'] },
    { type: 'tableCoral', x: -0.3, z: 0.5, y: 1.55, scale: 0.95, seed: 5, color: ['#d4561f', '#ffb36b'] },
    { type: 'anemone', id: 'anemone', x: -0.24, z: 0.2, scale: 1.0, seed: 8, color: ['#b2458f', '#ffc2e6'] },
    { type: 'anemone', x: 0.12, z: 0.36, scale: 0.55, seed: 12, color: ['#6fbf73', '#d9ffb8'] },
    { type: 'bushCoral', x: -0.05, z: 0.55, scale: 0.7, seed: 14, color: ['#5a3fb0', '#b49bff'] },
    { type: 'bushCoral', x: 0.42, z: 0.5, scale: 0.6, seed: 15, color: ['#2e6fb8', '#9fe0ff'] },
    { type: 'plants', x: -0.4, z: 0.85, count: 26, height: 11, spread: 1.6, seed: 31, hue: 'green' },
    { type: 'plants', x: -0.43, z: 0.62, count: 14, height: 7.5, spread: 1.0, seed: 32, hue: 'lime' },
    { type: 'plants', x: 0.4, z: 0.95, count: 18, height: 9, spread: 1.3, seed: 33, hue: 'green' },
    { type: 'plants', x: 0.02, z: 0.97, count: 10, height: 6, spread: 1.4, seed: 34, hue: 'red' },
    { type: 'plants', x: 0.44, z: 0.12, count: 8, height: 4.5, spread: 0.6, seed: 35, hue: 'lime' },
    { type: 'starfish', x: -0.12, z: 0.14, rot: 0.6 },
    { type: 'shell', x: 0.2, z: 0.1, rot: 2.1 },
    { type: 'bubbler', id: 'bubbler', x: 0.36, z: 0.97 },
  ],

  // Lighting keyframes across the local day (hour → look). Blended smoothly.
  lighting: [
    { h: 0, name: 'night', sun: '#5b7fd6', sunI: 0.55, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.55, fog: '#041726', backTop: '#0b2d52', backBot: '#020a14', surface: '#3d6db3', shafts: 0.12, caustic: 0.18, causticColor: '#9cc4ff', exposure: 0.95, glow: 1 },
    { h: 5.5, name: 'night', sun: '#5b7fd6', sunI: 0.55, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.55, fog: '#041726', backTop: '#0b2d52', backBot: '#020a14', surface: '#3d6db3', shafts: 0.12, caustic: 0.18, causticColor: '#9cc4ff', exposure: 0.95, glow: 1 },
    { h: 7, name: 'dawn', sun: '#ffc79a', sunI: 2.0, sky: '#9fd8e8', ground: '#3a3424', hemiI: 0.9, fog: '#2a6f86', backTop: '#5cb4c9', backBot: '#0f3a4a', surface: '#ffe2c4', shafts: 0.55, caustic: 0.75, causticColor: '#ffe3c2', exposure: 1.0, glow: 0.2 },
    { h: 10, name: 'day', sun: '#fff6e8', sunI: 2.9, sky: '#bdf2ff', ground: '#4a4430', hemiI: 1.15, fog: '#1f8aa6', backTop: '#52c7e0', backBot: '#0b4a5c', surface: '#e8fbff', shafts: 0.8, caustic: 1.0, causticColor: '#ffffff', exposure: 1.05, glow: 0 },
    { h: 16, name: 'day', sun: '#fff6e8', sunI: 2.9, sky: '#bdf2ff', ground: '#4a4430', hemiI: 1.15, fog: '#1f8aa6', backTop: '#52c7e0', backBot: '#0b4a5c', surface: '#e8fbff', shafts: 0.8, caustic: 1.0, causticColor: '#ffffff', exposure: 1.05, glow: 0 },
    { h: 18.5, name: 'evening', sun: '#ffb070', sunI: 2.2, sky: '#ffcf9e', ground: '#3d2a20', hemiI: 0.9, fog: '#2b5f78', backTop: '#6aa9c0', backBot: '#10303f', surface: '#ffd7a8', shafts: 0.7, caustic: 0.8, causticColor: '#ffd2a0', exposure: 1.0, glow: 0.3 },
    { h: 20.5, name: 'dusk', sun: '#8a86d8', sunI: 1.0, sky: '#4a5f9a', ground: '#140f1c', hemiI: 0.65, fog: '#0d2c48', backTop: '#24507a', backBot: '#050f1c', surface: '#7d88c8', shafts: 0.3, caustic: 0.35, causticColor: '#c2c6ff', exposure: 0.95, glow: 0.7 },
    { h: 22, name: 'night', sun: '#5b7fd6', sunI: 0.55, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.55, fog: '#041726', backTop: '#0b2d52', backBot: '#020a14', surface: '#3d6db3', shafts: 0.12, caustic: 0.18, causticColor: '#9cc4ff', exposure: 0.95, glow: 1 },
    { h: 24, name: 'night', sun: '#5b7fd6', sunI: 0.55, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.55, fog: '#041726', backTop: '#0b2d52', backBot: '#020a14', surface: '#3d6db3', shafts: 0.12, caustic: 0.18, causticColor: '#9cc4ff', exposure: 0.95, glow: 1 },
  ],
  fixedHours: { day: 12, night: 1 },

  // Behaviour tuning per species. Geometry and colouring live in fish/species.js
  species: {
    clown: { label: 'Clownfish', cruise: 1.5, max: 4.2, turn: 2.6, zone: [0.05, 0.55], home: 'anemone', wiggle: 1.25 },
    betta: { label: 'Veiltail betta', cruise: 0.9, max: 3.0, turn: 1.6, zone: [0.35, 0.95], wiggle: 0.8, surfaceBreather: true },
    angel: { label: 'Silver angelfish', cruise: 1.1, max: 3.4, turn: 1.8, zone: [0.25, 0.85], wiggle: 0.7 },
    puffer: { label: 'Spotted puffer', cruise: 0.9, max: 2.6, turn: 2.2, zone: [0.03, 0.4], wiggle: 1.6, puffs: true },
    neon: { label: 'Neon tetra', cruise: 2.0, max: 5.0, turn: 4.0, zone: [0.3, 0.8], wiggle: 1.8, school: true },
  },

  roster: [
    { species: 'clown', name: 'Ember' },
    { species: 'betta', name: 'Indigo' },
    { species: 'angel', name: 'Pearl' },
    { species: 'puffer', name: 'Biscuit' },
    { species: 'neon', name: 'The Sparks', count: 9 },
  ],
};
