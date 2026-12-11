# Backlog (PRD user stories)

Status: ✅ done · 🟡 partial · ⬜ not started

## Epic 1 · Immersive 3D environment
- ✅ US-01 Enter my world: opens straight into the tank (first-run intro once)
- ✅ US-02 Look inside my phone: off-axis window, smoothing, recenter button; **needs real-phone tuning**
- ✅ US-03 Without motion sensors: gentle auto-drift, mouse on desktop, two-finger drag on touch, graceful iOS permission
- ✅ US-04 Depth: fish swim at all depths, occlusion, sun shadows on sand, depth fog

## Epic 2 · Living creatures
- ✅ US-05 Autonomous: wander, rest, explore, sleep, surface, avoid walls/rocks
- ✅ US-06 Interact: socialise/swim alongside, personal space, neon school
- ✅ US-07 Personalities: 5 traits drive behaviour (curious fish come to the glass, shy ones hide)
- ✅ US-08 Name: long-press a fish → card → tap name to rename
- 🟡 US-09 Relationships: trust grows with feeding/following and makes shy fish bolder; no visible milestones yet

## Epic 3 · Direct interaction
- ✅ US-10 Tap the glass: ripple, haptic (Android; iOS 18+), reactions by distance + personality; puffer puffs up
- ✅ US-11 Follow my finger: hold & drag; some fish follow, shy ones keep away; plants part around the finger
- ✅ US-12 Feed: tap the surface/top of screen or the Feed button; flakes float, sink, settle; hungry fish rush
- 🟡 US-13 Objects: tap the bubbler for a burst, plants/anemone react; no movable toys yet
- 🟡 US-14 Phone movement: shaking stirs bubbles, startles fish, sways plants; no water slosh yet

## Epic 4 · Living environment
- ✅ US-15 Dynamic habitat: swaying plants & anemones, gusty bubbles, drifting particles, caustics
- ✅ US-16 Day & night: follows local time with smooth blends; manual override; fish sleep at night, corals glow
- 🟡 US-17 Audio: synthesised water, bubbles, taps, feeding (off by default); no music yet

## Epic 5 · Personalisation
- ⬜ US-18 Customise habitat
- ⬜ US-19 Collect new creatures
- ✅ US-20 Return to my world: fish, names, traits, needs, settings saved locally; gentle time-away
- ⬜ US-21 Discover new worlds (engine ready; `?world=test` proves the plug-in path)

## Epic 6 · App experience
- ✅ US-22 Hide the interface
- ✅ US-23 Ambient display: keep-awake toggle (Wake Lock), pauses when hidden
- ✅ US-24 Quality & sensitivity settings + auto quality

## Realism pass 2 (Dec 11) ✅
HDR post (bloom, depth of field, grade), new water surface and glass walls, distant reef behind the back glass,
sword plants, stem plants, sea grass, zoanthids, moss, brain coral, plumper anemone, fish eyes/gills/rim light/backlit fins,
real air bubbles, moonlit night with fluorescent corals, quality tiers for all of it.

## Four more worlds (Dec 11) ✅
Jungle Treehouse (lemur, rope swing, waterfall, fruit), Dragon's Den (fire that burns down, hoard, yarn, foggy glass),
Glowmoon Terrarium (floating islands, three glowing drifters, energy crystal), Mossglow Hollow (fox-moth, moon lantern,
teacup bed, treasure nook, glowing mushrooms). World picker with thumbnails. All creatures are original designs.

## Next up (proposed)
1. Real-phone tuning of tilt feel (sensitivity, recenter speed, eye distance) and frame-rate check on iPhone
2. Sculpted fish models (glTF) to replace procedural bodies: the main gap left versus the mockups
3. Movable toy / decoration (US-13, US-18)
4. Face-tracking experiment for true head-coupled parallax (opt-in camera)
5. Ambient music + per-fish sounds
6. Land creatures: sculpted bodies and fur (they share one procedural rig today)
7. Per-world grade tuning in the new PostFX (only the aquarium sets one so far)
