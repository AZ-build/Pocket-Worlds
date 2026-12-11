# Decisions

| # | Decision | Why | Trade-off |
|---|----------|-----|-----------|
| 1 | Web app (PWA) with Three.js, hosted on GitHub Pages | One link works on any phone, no app store; Three.js is mature and fast on mobile GPUs | iOS asks for motion permission on every new session; no true background running |
| 2 | Not an embedded Claude artifact | Embedded pages are sandboxed and can't read motion sensors | Needs a public repo for free Pages hosting |
| 3 | Off-axis ("window") projection, not an orbiting camera | The screen stays a fixed window; the tank opening equals the screen, so tilting never shows gaps (US-02) | Real parallax is subtle, so a sensitivity multiplier (default 1.35×) exaggerates it |
| 4 | Head position estimated from phone rotation (head assumed still) | No camera / face tracking needed, no extra permission, works in the dark | If you move your head instead of the phone, nothing changes. Face tracking is a possible later upgrade |
| 5 | One-Euro filter + slow auto-recenter + big-change recenter | Smooth when still, responsive when moving; lying down or turning around re-centres itself | Holding a steep tilt for ~30 s slowly drifts back to neutral |
| 6 | Everything procedural (fish, coral, rocks, sand, sounds) | Tiny download (~200 KB gzipped), no licensing issues, every fish is an original design | Less photoreal than sculpted/scanned assets. Realism ceiling is the main open question (see backlog) |
| 7 | Caustics rendered once per frame into a small texture and projected onto all surfaces | Signature underwater look at the cost of one 512² pass | Caustics aren't physically traced |
| 8 | Utility-AI brain + steering per fish; boids for the neon school | Behaviour varies, stays in character, cheap | No learning; "relationship" is a single trust value for now |
| 9 | Worlds are plugins: `worlds/<name>/config.js` + a world class registered in `worlds/index.js` | Engine, motion, input, UI and saving know nothing about fish (PRD §9) | Each new world still needs its own creature models |
| 10 | Minimal UI: one auto-hiding dock; long-press a fish for its card; tap surface to feed | "Immersion over interface" | Some features are discovered rather than shown; first-run hints help |
| 11 | Auto quality: starts high on modern phones, steps down if FPS < 40 | 60 fps target with graceful degradation (PRD §11) | Brief hitch when it switches |
| 12 | Time passes gently while away: hunger rises but caps at 85%, nobody dies | "Relaxing, not demanding" | Less stakes, by design |
| 13 | Shared HDR camera pipeline (`core/PostFX.js`): half-float MSAA target → bloom → depth of field → filmic tone map + grade + vignette + grain | Every world gets the same "real camera" look; worlds only tweak `engine.grade` | Costs a few full-screen passes; low quality skips it entirely |
| 14 | Water surface seen from below is a rippling mirror (total internal reflection) with sky breaking through where ripples tilt | That is what a real tank surface looks like from inside, and it's what makes the mockups glow | Reflection is approximated, not a true mirror render |
| 15 | Distant reef drawn on virtual planes behind the back glass (in the shader) | Real parallax depth beyond the tank for almost no cost | Silhouettes only, no detail |
| 16 | Plants and fish fins let light through from behind (translucency term) | Backlit leaves and fins are a strong realism cue | Approximation of subsurface light |

| 17 | Aquarium fish sculpted in Blender (`tools/fish/`), shipped as meshopt-packed GLBs in `assets/fish/` (~520 KB for all five) | Real mouths and lips, gill covers, eye sockets and pleated, ray-by-ray fins that a loft can't express. Built from the same species profiles, so painted colours, eyes and the swim shader still line up | Rebuilding needs Blender + gltfpack (`tools/fish/pack.sh`). A tiny GLB reader in `fish/sculpts.js` instead of GLTFLoader. If a file fails to load the procedural fish stay; `?procfish` shows them for comparison |
