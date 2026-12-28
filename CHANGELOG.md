# Changelog — VESPER BAY

## v1.0 — First playable release (2026-12-28)

Complete browser-based open-world build (Three.js/WebGL), delivered as a website targeting
30–40 fps via quality presets + adaptive resolution.

### Added
- Procedural island city: road/sidewalk network, 9 districts, instanced buildings with day/night
  facades, special buildings (precinct, hospital, dealership, garage, diner, clothing, mart,
  gas stations), port, airport, plaza, streetlights, traffic lights, water/sky/clouds/stars.
- Third-person player controller (walk/sprint/jump, camera-relative) with animated character.
- Vehicle system: 9 original types, arcade physics, damage, fuel, headlights with real beams,
  chase/hood cameras, ownership + dealership purchases + garage retrieval/repair.
- Living city: lane-graph traffic AI (lights, queues, turns), pedestrian sidewalk AI with
  flee/knock-down reactions, density settings.
- Police simulation: heat-driven 5-star wanted system, witness model, dispatch with
  last-known position & LOS checks, patrol/respond/pursue/search AI, foot officers,
  arrest meter, escape mechanics, fines/respawns.
- Data-driven 7-mission campaign with original characters (Rosa, Marco, Suki, Vance, Vince),
  dialogue scenes, taxi/timed/pickup/escape steps, beacons, replay support.
- Economy: cash, shops (vehicles, repairs, clothing, food, medkits, hospital care),
  gas-station refuelling, roadside assist, precinct turn-in.
- Day/night cycle and dynamic weather (fog/rain/storm grip + visuals + audio).
- Full UI: main menu, pause, settings, controls, credits, HUD, minimap, clickable city map
  with waypoints, missions panel, shop panels, dialogue box, busted/wasted flows.
- Synthesized Web Audio: engine, sirens, rain, horn, crashes, UI sounds, generative music.
- Save/load via localStorage (manual + autosave) and standalone settings persistence.
- Performance: Low–Ultra presets and adaptive resolution scaling for a 30–40 fps target.

### Notes
- Environment inspection found no UE5/C++ toolchain in the sandbox; the playable deliverable
  was therefore built for the browser (per the project's final-directive website requirement),
  with an architecture designed to map onto a future native port. See FEATURES.md for honest
  limitations (box-built vehicles, menu shops, no interiors/weapons).
