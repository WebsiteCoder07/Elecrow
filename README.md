# VESPER BAY — The City Never Sleeps

An original single-player **open-world crime-action game** that runs entirely in the browser
(Three.js / WebGL). Explore a living coastal island city: drive independently-simulated traffic,
dodge a 5-star wanted system with patrol/respond/pursue/search police AI, run a 7-mission story
campaign, buy cars and clothes, refuel, repair, and watch the city cycle through day, night,
and weather.

> All IP is original: city, characters, vehicle brands, businesses, dialogue, and audio are
> created for this project. No third-party game assets, maps, or music are used.

## Quick start

```bash
npm install
npm run dev        # development server (http://localhost:5173)
npm run build      # production build into dist/
npm run preview    # serve the production build
```

Open the page, click **New Game** (or **Continue**), then click the game view to capture the
mouse. WASD moves/drives, mouse orbits the camera, **E** interacts.

## What's in the game

- **Procedural island city (~1.4 km²)** — downtown towers, commercial blocks, residential
  streets, industrial warehouses, port with cranes/containers, airport with hangars and parked
  planes, beachfront, northern mountains, fountain plaza, gas stations, streetlights with
  night light pools, and a full traffic-light network.
- **Third-person character** — walk, sprint, jump, camera-relative movement, animated limbs.
- **Driving** — 9 original vehicle types (hatchback, sedan, sports coupe, supercar, SUV,
  pickup, van, taxi, police interceptor) with distinct speed/grip/mass, damage that saps
  performance, fuel consumption, headlights (real spot beams on your car), chase/hood cameras.
- **Living traffic** — cars follow the lane network, obey traffic lights, queue behind each
  other, and turn at intersections. Density is adjustable.
- **Pedestrians** — sidewalk network walking, street crossing, fleeing from crashes/chases/carjacks,
  getting knocked down (which the VPD takes very seriously).
- **Police & wanted system** — heat-driven 0–5 stars, dispatch based on last-known position,
  patrol/response/pursuit/search states for cars, on-foot officers, arrest pressure meter,
  escape by breaking line of sight, fines, jail respawn.
- **7-mission campaign** — Rosa, Marco, Suki, Dispatcher Vance and Vince Krol; dialogue scenes,
  a taxi job, timed runs, package deliveries, and scripted hot-pursuit escapes.
- **Economy & shops** — dealership (buy cars), Tuner Garage (repairs/retrieval), clothing,
  diner, 24H Mart, hospital, gas stations, roadside fuel assist, turn-yourself-in at the precinct.
- **Day/night & weather** — real-time sun cycle with moonlit nights, lit windows, streetlights;
  Clear/Cloudy/Rain/Storm/Fog affecting visibility, road grip, and visuals.
- **Audio** — 100% synthesized Web Audio: engine by RPM, sirens by proximity, rain, horns,
  crashes, UI, and a generative lounge music loop. No audio files.
- **Save/load** — localStorage persistence: money, position, missions, owned vehicles, outfit,
  settings; autosave every 75 s plus manual saves.
- **Performance scaling** — Low→Ultra presets (pixel ratio, shadows, traffic/pedestrian density,
  ground texture size, rain count) plus an adaptive-resolution guard that steps down render
  scale if FPS drops below ~27, targeting the 30–40 fps band.

## Controls

| Key | Action |
|---|---|
| W A S D | Move / drive |
| Mouse | Camera (click view to lock) |
| Shift | Sprint |
| Space | Jump / handbrake |
| E | Enter/exit vehicle, talk, interact (hold to refuel) |
| F | Headlights |
| H | Horn |
| C | Camera mode |
| R | Roadside fuel assist ($50) |
| M | City map (click to set waypoint) |
| Esc / P | Pause menu |
| Gamepad | Left stick move/steer · Right stick camera · RT/LT drive · A interact · Start pause |

## Project structure

```
index.html          UI markup + styles (menus, HUD, panels)
src/
  main.js           Game orchestration, player/camera controllers, loop
  world.js          Procedural city, sky, water, lighting, weather, collision
  vehicles.js       Vehicle meshes + arcade physics
  traffic.js        Lane-graph traffic AI
  peds.js           Pedestrian system + character factory/animation
  police.js         Wanted levels, dispatch, pursuit/search AI, arrests
  missions.js       Data-driven 7-mission campaign
  audio.js          Synthesized Web Audio soundscape
  ui.js             HUD, minimap, world map, dialogue, shops, settings
  input.js          Keyboard/mouse/gamepad input + pointer lock
  save.js           localStorage persistence
  config.js         Constants, vehicle catalogue, quality presets
```

See [FEATURES.md](FEATURES.md) for an honest completed/incomplete breakdown and
[CHANGELOG.md](CHANGELOG.md) for the development log.

## Notes on scope

This is a browser/WebGL build (the deliverable chosen for this milestone), architected so the
same system design — data-driven missions, dispatch AI, vehicle catalogue — can be ported to a
native engine (UE5/C++) later. It is a fully playable game, not a screenshot demo; features that
are simplified relative to a native AAA scope are listed honestly in FEATURES.md.
