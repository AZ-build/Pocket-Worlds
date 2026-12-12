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
    { type: 'rockArch', x: 0.16, z: 0.62, scale: 1.0, rot: -0.25, moss: 0.55, seed: 2 },
    { type: 'rock', x: -0.34, z: 0.5, scale: 1.25, seed: 3, moss: 0.6 },
    { type: 'rock', x: 0.38, z: 0.3, scale: 0.8, seed: 7, moss: 0.35 },
    { type: 'rock', x: -0.08, z: 0.86, scale: 1.0, seed: 11, moss: 0.6 },
    { type: 'rock', x: 0.05, z: 0.2, scale: 0.45, seed: 21 },
    { type: 'rock', x: -0.24, z: 0.16, scale: 0.4, seed: 23 },
    { type: 'rock', x: 0.42, z: 0.75, scale: 0.65, seed: 29, moss: 0.5 },
    { type: 'pebbles', count: 140 },
    // plants: tall grass at the back, broad swords and red stems in the middle
    { type: 'seaGrass', x: -0.4, z: 0.88, count: 24, height: 11.5, spread: 1.5, seed: 31 },
    { type: 'seaGrass', x: 0.41, z: 0.95, count: 16, height: 10, spread: 1.2, seed: 33, base: '#2a5a22', tip: '#b4e07a' },
    { type: 'stemPlant', x: -0.16, z: 0.93, count: 12, height: 7.5, spread: 1.0, seed: 34, hue: 'red' },
    { type: 'stemPlant', x: 0.06, z: 0.97, count: 9, height: 5.5, spread: 0.9, seed: 36, hue: 'orange' },
    { type: 'swordPlant', x: -0.34, z: 0.66, height: 6.5, leaves: 20, width: 0.85, seed: 41, hue: 'green' },
    { type: 'swordPlant', x: 0.37, z: 0.86, height: 5.5, leaves: 16, width: 0.8, seed: 42, hue: 'olive' },
    { type: 'stemPlant', x: 0.44, z: 0.13, count: 6, height: 4.2, spread: 0.55, seed: 35, hue: 'green' },
    // corals and other reef life
    { type: 'staghorn', x: 0.33, z: 0.22, scale: 1.05, seed: 2, color: ['#d42e6a', '#ffb0cc'] },
    { type: 'staghorn', x: 0.3, z: 0.88, scale: 1.3, seed: 4, color: ['#d4502a', '#ffb070'] },
    { type: 'brainCoral', x: -0.04, z: 0.36, scale: 0.75, seed: 6, color: ['#5f8a2e', '#e8e08a'] },
    { type: 'tableCoral', x: -0.3, z: 0.5, y: 1.55, scale: 0.8, seed: 5, color: ['#e0601c', '#ffc070'] },
    { type: 'anemone', id: 'anemone', x: -0.24, z: 0.2, scale: 1.0, seed: 8, color: ['#b2458f', '#ffc2e6'] },
    { type: 'zoanthids', x: -0.38, z: 0.34, scale: 0.85, seed: 9, hue: 'violet', count: 60 },
    { type: 'zoanthids', x: 0.24, z: 0.42, scale: 0.7, seed: 19, hue: 'pink', count: 45 },
    { type: 'zoanthids', x: -0.02, z: 0.5, scale: 0.55, seed: 13, hue: 'teal', count: 30 },
    { type: 'bushCoral', x: 0.42, z: 0.5, scale: 0.6, seed: 15, color: ['#2a78d0', '#b0ecff'] },
    { type: 'bushCoral', x: -0.42, z: 0.62, scale: 0.5, seed: 21, color: ['#7a3cc4', '#e0b8ff'] },
    { type: 'brainCoral', x: 0.12, z: 0.62, scale: 0.45, seed: 23, color: ['#2f8f8a', '#c8f0a0'] },
    { type: 'starfish', x: -0.12, z: 0.14, rot: 0.6 },
    { type: 'shell', x: 0.2, z: 0.1, rot: 2.1 },
    { type: 'bubbler', id: 'bubbler', x: 0.36, z: 0.97 },
  ],


  // Lighting keyframes across the local day (hour → look). Blended smoothly.
  lighting: [
    { h: 0, name: 'night', sun: '#6f8fe0', sunI: 0.4, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.32, fog: '#031426', backTop: '#0d3566', backBot: '#01060f', surface: '#3d6db3', shafts: 0.14, caustic: 0.2, causticColor: '#9cc4ff', exposure: 1.0, glow: 1 },
    { h: 5.5, name: 'night', sun: '#6f8fe0', sunI: 0.4, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.32, fog: '#031426', backTop: '#0d3566', backBot: '#01060f', surface: '#3d6db3', shafts: 0.14, caustic: 0.2, causticColor: '#9cc4ff', exposure: 1.0, glow: 1 },
    { h: 7, name: 'dawn', sun: '#ffc79a', sunI: 2.0, sky: '#9fd8e8', ground: '#3a3424', hemiI: 0.9, fog: '#2a6f86', backTop: '#5cb4c9', backBot: '#0f3a4a', surface: '#ffe2c4', shafts: 0.55, caustic: 0.75, causticColor: '#ffe3c2', exposure: 1.0, glow: 0.2 },
    { h: 10, name: 'day', sun: '#fff0d6', sunI: 3.1, sky: '#a8ecff', ground: '#5a5236', hemiI: 1.1, fog: '#2a9cb4', backTop: '#5fd4ea', backBot: '#145a72', surface: '#d4f8ff', shafts: 1.05, caustic: 1.5, causticColor: '#fff6e0', exposure: 1.5, glow: 0 },
    { h: 16, name: 'day', sun: '#fff0d6', sunI: 3.1, sky: '#a8ecff', ground: '#5a5236', hemiI: 1.1, fog: '#2a9cb4', backTop: '#5fd4ea', backBot: '#145a72', surface: '#d4f8ff', shafts: 1.05, caustic: 1.5, causticColor: '#fff6e0', exposure: 1.5, glow: 0 },
    { h: 18.5, name: 'evening', sun: '#ffb070', sunI: 2.2, sky: '#ffcf9e', ground: '#3d2a20', hemiI: 0.9, fog: '#2b5f78', backTop: '#6aa9c0', backBot: '#10303f', surface: '#ffd7a8', shafts: 0.7, caustic: 0.8, causticColor: '#ffd2a0', exposure: 1.0, glow: 0.3 },
    { h: 20.5, name: 'dusk', sun: '#8a86d8', sunI: 1.0, sky: '#4a5f9a', ground: '#140f1c', hemiI: 0.65, fog: '#0d2c48', backTop: '#24507a', backBot: '#050f1c', surface: '#7d88c8', shafts: 0.3, caustic: 0.35, causticColor: '#c2c6ff', exposure: 0.95, glow: 0.7 },
    { h: 22, name: 'night', sun: '#6f8fe0', sunI: 0.4, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.32, fog: '#031426', backTop: '#0d3566', backBot: '#01060f', surface: '#3d6db3', shafts: 0.14, caustic: 0.2, causticColor: '#9cc4ff', exposure: 1.0, glow: 1 },
    { h: 24, name: 'night', sun: '#6f8fe0', sunI: 0.4, sky: '#1b3a6b', ground: '#06101c', hemiI: 0.32, fog: '#031426', backTop: '#0d3566', backBot: '#01060f', surface: '#3d6db3', shafts: 0.14, caustic: 0.2, causticColor: '#9cc4ff', exposure: 1.0, glow: 1 },
  ],
  fixedHours: { day: 12, night: 1 },

  // Behaviour tuning per species. Geometry and colouring live in fish/species.js
  species: {
    clown: { label: 'Clownfish', cruise: 1.5, max: 4.2, turn: 2.6, zone: [0.05, 0.55], home: 'anemone', wiggle: 1.25, pulse: 0.7 },
    betta: { label: 'Veiltail betta', cruise: 0.9, max: 3.0, turn: 1.6, zone: [0.35, 0.95], wiggle: 0.8, surfaceBreather: true, pulse: 0.3 },
    angel: { label: 'Silver angelfish', cruise: 1.1, max: 3.4, turn: 1.8, zone: [0.25, 0.85], wiggle: 0.7, pulse: 0.35 },
    puffer: { label: 'Spotted puffer', cruise: 0.9, max: 2.6, turn: 2.2, zone: [0.03, 0.4], wiggle: 1.6, puffs: true, pulse: 0.6 },
    neon: { label: 'Neon tetra', cruise: 2.0, max: 5.0, turn: 4.0, zone: [0.3, 0.8], wiggle: 1.8, school: true, pulse: 0.9 },
  },

  roster: [
    { species: 'clown', name: 'Ember' },
    { species: 'betta', name: 'Indigo' },
    { species: 'angel', name: 'Pearl' },
    { species: 'puffer', name: 'Biscuit' },
    { species: 'neon', name: 'The Sparks', count: 9 },
  ],
};
