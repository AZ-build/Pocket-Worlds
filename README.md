# Pocket Worlds

A little living world inside your phone. The screen is a window: tilt the phone and you look *into* a tiny 3D aquarium behind the glass.

**Play:** https://az-build.github.io/Pocket-Worlds/

- `?world=test` opens the Phase 1 calibration room (grid box + shapes).
- `?light=day|night`, `?quality=high|medium|low`, `?nointro` are handy for testing.

## Run locally
```
npm install
npm run dev
```

## Structure
- `src/core` world-agnostic engine: off-axis window camera, device motion, input, persistence, haptics
- `src/ui` the thin shell (intro, dock, settings, creature card)
- `src/worlds/aquarium` World 01: config, tank, decor, caustics, particles, fish (models, species, behaviour), audio
- `docs/` decisions and backlog
