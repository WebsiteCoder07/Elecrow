# VESPER BAY — Feature Status

Honest status as of v1.0 (browser/WebGL build). "Done" = implemented and wired into gameplay.
Simplifications vs. a native-engine AAA scope are listed under Known limitations.

## Implemented

### World
- [x] Procedural island city (~1.4 km²) with road grid, sidewalks, crosswalks
- [x] Districts: downtown, commercial, residential, suburban, industrial, port, airport, beach, mountains
- [x] Instanced buildings with per-district facade palettes + night window emissive maps
- [x] Special buildings: VPD precinct, hospital, dealership, Tuner Garage, diner, clothing, 24H Mart, gas stations (3)
- [x] Port cranes + container yard, airport runway/hangars/parked planes, fountain plaza
- [x] Streetlights (instanced poles/heads + ground light pools at night), traffic lights with full cycle
- [x] Animated water, drifting clouds, stars, sun/moon sky shader

### Player
- [x] Third-person controller: walk/sprint/jump, camera-relative movement, building collision
- [x] Articulated character mesh with walk/run/idle animation; 4 buyable outfits
- [x] Enter/exit vehicles with door positioning (carjacking traffic cars raises heat)

### Vehicles
- [x] 9 original vehicle types with distinct top speed/acceleration/grip/mass and dimensions
- [x] Arcade bicycle physics: engine curve, braking/reverse, steering by speed, handbrake
- [x] Fuel consumption + gas-station refuelling + roadside assist
- [x] Damage model (power loss, dull paint) + garage repairs
- [x] Headlights with real spotlight beams on the player's car; brake lights; police lightbar
- [x] Chase far/close + hood cameras; on-foot camera distances cycle
- [x] Vehicle ownership: buy at dealership, vehicles persist, retrieval at garage

### City simulation
- [x] Traffic AI on the lane graph: lights, queuing behind vehicles, turning, spawn/despawn rings
- [x] Pedestrians on sidewalk-corner network: crossing, fleeing, knock-downs, player-vehicle hits
- [x] Adjustable traffic/pedestrian density (Low–Ultra)

### Police & wanted
- [x] Heat-based 5-star wanted ladder from crimes (hits, carjacking, reckless driving, scripted heat)
- [x] Witness model (peds/police proximity) affecting heat gain
- [x] Dispatch & last-known-position tracking; line-of-sight checks through buildings
- [x] Patrol / respond / pursue / search states; on-foot officers at wanted ≥ 2
- [x] Escape by breaking sight/search timeout; arrest meter → BUSTED (fine + precinct respawn)
- [x] Siren lightbars + proximity siren audio; ambient patrol car at wanted 0

### Missions & story
- [x] Data-driven mission framework (talk / goto / pickup / deliver / taxi / timed / escape steps)
- [x] 7-mission original campaign with named characters and dialogue scenes
- [x] 3D beacon + objective markers, HUD objective tracker with countdowns, fail states
- [x] Mission replay from the pause menu; progress persists in saves

### Economy & persistence
- [x] Cash economy: mission pay, shops (vehicles, repairs, clothes, food, medkits, hospital)
- [x] Save/load (manual, autosave, Continue): money, position, vehicles, missions, outfit, settings
- [x] Turn-yourself-in at the precinct

### Environment
- [x] Day/night cycle (sun path, dusk, moonlit night, lit windows/streetlights)
- [x] Weather: Clear/Cloudy/Rain/Storm/Fog — fog density, sun dimming, wet-road roughness,
      grip multiplier, rain particles, weather audio; Auto rotation or manual override

### UI / audio / performance
- [x] Main menu, pause, settings, controls, credits; HUD (money, clock, stars, health,
      speedo/gear/fuel, objective, prompts, notifications, dialogue, arrest meter, FPS)
- [x] Minimap (player, objective, waypoint, police blips, POIs) + full city map with click waypoint
- [x] Synthesized audio: engine, sirens, rain, horn, crashes, UI, music loop
- [x] Gamepad support; quality presets Low–Ultra + adaptive resolution guard (30–40 fps target)

## Known limitations / simplifications

- Vehicles are built from boxes/prisms (no authored 3D models, interiors, or deformation);
  damage is functional + cosmetic dulling rather than visual crumpling.
- Building interiors are not enterable; shops are menu-based interaction points.
  (Shops are interaction points at ground level rather than interior spaces.)
- Pedestrian routines are network-based wandering, not full daily schedules/indoors.
- No weapons/combat (deliberate scope choice); conflict is driving/pursuit focused.
- Police roadblocks/spike strips/helicopter are not implemented; pursuit is car + foot based.
- The starter safehouse/garage storage is the Tuner Garage retrieval system (no multi-bay UI).
- No voice acting; dialogue is text. Music/SFX are synthesized, not recorded performances.
- Multiplayer is out of scope (single-player design).

## Roadmap candidates (post-v1.0)

- Interior shells for shops with enterable doors
- More vehicle variants (motorcycles, bus), traffic-light pedestrian phases
- Race/time-trial leaderboard side activities and collectibles
- Expanded dynamic events (breakdowns, roadworks, convoys)
- Native-engine port plan (UE5): see README "Notes on scope"
