# Pocket Worlds

A little living world inside your phone. The screen is a window: tilt the phone and you look *into* a tiny 3D aquarium behind the glass.

**Play:** https://az-build.github.io/Pocket-Worlds/

- `?world=jungle|den|glowmoon|grotto` opens a world directly; otherwise the last world you picked opens.
- `?world=test` opens the Phase 1 calibration room (grid box + shapes).
- `?light=day|night`, `?quality=high|medium|low`, `?nointro` are handy for testing.

## Run locally
No build step. Serve the folder with any static server, e.g. `npx http-server -c-1 .`, and open http://localhost:8080. GitHub Pages deploys straight from `main` (root).

## Structure
- `src/core` world-agnostic engine: off-axis window camera, device motion, input, persistence, haptics, `PostFX` (shared HDR camera look; worlds tune `engine.grade`)
- `src/ui` the thin shell (intro, dock, settings, creature card)
- `src/worlds/common` shared kit for land worlds: `RoomWorld` base class (lighting by local time, glass, saving, tap/drag), procedural `Rig` for creatures, foliage, textures, particles, fire, ambient synth
- `src/worlds/jungle` Jungle Treehouse (Mango the lemur), `den` Dragon's Den (Cinder), `glowmoon` Glowmoon Terrarium (Lumi, Wisp, Nim), `grotto` Mossglow Hollow (Pip the fox-moth; reuses the dragon brain with its own body)
- `src/ui/WorldSwitcher.js` the world picker (globe button in the dock); `thumbs/` holds its card images
- `src/worlds/aquarium` World 01: config, tank, decor, flora (plants, moss, polyps), caustics, particles, fish (models, species, behaviour), audio
- `assets/fish` the five aquarium fish, sculpted in Blender by `tools/fish/build_fish.py` (rebuild with `tools/fish/pack.sh`; preview them side by side at `tools/fish/studio.html`, `?procfish` for the old procedural ones)
- `docs/` decisions and backlog
