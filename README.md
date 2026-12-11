# Pocket Worlds

A little living world inside your phone. The screen is a window: tilt the phone and you look *into* a tiny 3D aquarium behind the glass.

**Play:** https://az-build.github.io/Pocket-Worlds/

- `?world=test` opens the Phase 1 calibration room (grid box + shapes).
- `?light=day|night`, `?quality=high|medium|low`, `?nointro` are handy for testing.

## Run locally
No build step. Serve the folder with any static server, e.g. `npx http-server -c-1 .`, and open http://localhost:8080. GitHub Pages deploys straight from `main` (root).

## Structure
- `src/core` world-agnostic engine: off-axis window camera, device motion, input, persistence, haptics, `PostFX` (shared HDR camera look; worlds tune `engine.grade`)
- `src/ui` the thin shell (intro, dock, settings, creature card)
- `src/worlds/aquarium` World 01: config, tank, decor, flora (plants, moss, polyps), caustics, particles, fish (models, species, behaviour), audio
- `docs/` decisions and backlog
