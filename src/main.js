// ============================================================
// VESPER BAY: THE CITY NEVER SLEEPS
// Browser open-world crime action game (Three.js / WebGL).
// main.js — game orchestration: renderer, player controller,
// cameras, driving, economy/shops, save/load, police/mission
// wiring, day-night/weather, and the main loop.
// ============================================================
import * as THREE from 'three';
import {
  WORLD_HALF, QUALITY, DENSITY_COUNTS, PED_COUNTS, DEFAULT_SETTINGS,
  VEHICLE_TYPES, START_MONEY, clamp, lerp, rand, pick, angleLerp, angleDiff,
} from './config.js';
import { createWorld } from './world.js';
import { Vehicle } from './vehicles.js';
import { TrafficSystem } from './traffic.js';
import { PedSystem, createPersonMesh, animatePerson } from './peds.js';
import { PoliceSystem } from './police.js';
import { MissionSystem, MISSIONS } from './missions.js';
import { AudioSys } from './audio.js';
import { UIManager, fmtMoney } from './ui.js';
import { Input } from './input.js';
import { Save } from './save.js';

// ---------------- renderer / scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xcfe8f5, 0.00085);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 3000);
camera.position.set(0, 60, 200);
Input.attach(renderer.domElement, locked => onLockChange(locked));

// ---------------- UI ----------------
const ui = new UIManager();
ui.h.onClickSound = () => { AudioSys.init(); AudioSys.playClick(); };
ui.h.onNewGame = () => startNewGame();
ui.h.onContinue = () => startContinue();
ui.h.onResume = () => resumeGame();
ui.h.onSave = () => { saveGame(true); };
ui.h.onMainMenu = () => toMenu();
ui.h.onEraseSave = () => { Save.clear(); ui.showMenu(false); ui.notify('SAVE ERASED', ''); AudioSys.playClick(); };
ui.h.onSettings = s => { G.settings = { ...G.settings, ...s }; savePrefs(); applySettings(); };
ui.h.onMapOpen = () => { exitLockIntentional(); refreshMapState(); };
ui.h.onMapClose = () => { ui.hideAllPanels(); resumeGame(); };
ui.h.onMissionsOpen = () => renderMissionsPanel();
ui.h.onPanelBack = () => backToPause();
ui.h.onShopClose = () => { ui.closeShop(); G.state = 'playing'; Input.lockAllowed = true; Input.requestLock(renderer.domElement); };
ui.h.onMissionReplay = id => {
  const idx = MISSIONS.findIndex(m => m.id === id);
  if (idx >= 0) { missions.startMission(idx); ui.closePause(); G.state = 'playing'; }
};
ui.h.onWaypoint = p => { G.waypoint = p; ui.notify('WAYPOINT SET', 'Follow the cyan marker'); };

// ---------------- settings prefs ----------------
function loadPrefs() {
  try {
    const raw = localStorage.getItem('vesperbay_settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (e) { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}
function savePrefs() {
  try { localStorage.setItem('vesperbay_settings', JSON.stringify(G.settings)); } catch (e) { /* ignore */ }
}

// ---------------- game state ----------------
const OUTFITS = [
  { name: 'Street Casual', top: 0x2980b9, pants: 0x2e4053, price: 0 },
  { name: 'Neon Nights', top: 0x8e44ad, pants: 0x14161a, price: 200 },
  { name: 'Golden Hour', top: 0xf39c12, pants: 0x5d4037, price: 400 },
  { name: 'Midnight', top: 0x14161a, pants: 0x1b1b1b, price: 600 },
];

const G = {
  state: 'loading',           // loading | menu | playing | paused | busted | wasted
  settings: loadPrefs(),
  money: START_MONEY,
  health: 100,
  tod: 10,                    // hours 0..24
  weather: 'Clear',
  weatherTimer: 180,
  playerMesh: null,
  playerHeading: Math.PI,
  velY: 0,
  grounded: true,
  walkPhaseSpeed: 0,
  currentVehicle: null,       // Vehicle or null (on foot)
  owned: [],                  // [{veh, type, color}]
  outfitIdx: 0,
  waypoint: null,
  camYaw: Math.PI,
  camPitch: 0.32,
  camModeFoot: 0,             // dist presets index
  camModeVeh: 0,              // 0 chase far, 1 chase close, 2 hood
  camFreeYaw: 0, camFreePitch: 0,
  steerSmooth: 0,
  endTimer: 0,
  saveTimer: 0,
  refuelAssistCd: 0,
  lastCrashSnd: 0,
  fpsEMA: 60,
  perfStep: 0,
  perfNotified: false,
  menuOrbit: 0,
};
const FOOT_CAM_DISTS = [4.2, 6.5, 10];

let world, traffic, peds, police, missions;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

function loc(key) { const v = world.locations[key]; return { x: v.x, z: v.z }; }
function playerPos() {
  return G.currentVehicle ? G.currentVehicle.pos : G.playerMesh.group.position;
}
function inVehicle() { return !!G.currentVehicle; }

// ---------------- boot ----------------
const nextFrame = () => new Promise(r => requestAnimationFrame(r));

async function boot() {
  ui.setLoading(8, 'Building Vesper Bay…');
  await nextFrame();
  world = createWorld(scene, renderer);
  ui.setLoading(45, 'Raising skyscrapers…');
  await nextFrame();

  traffic = new TrafficSystem(scene, world);
  peds = new PedSystem(scene, world);
  police = new PoliceSystem(scene, world);

  missions = new MissionSystem(scene, world, {
    notify: (t, s) => {
      ui.notify(t, s);
      if (t.includes('COMPLETE')) AudioSys.playMissionDone();
      else if (t.includes('FAILED')) AudioSys.playBusted();
      else AudioSys.playObjective();
    },
    dialogue: (lines, cb) => ui.showDialogue(lines, cb),
    addMoney: (n, label) => { addMoney(n); AudioSys.playCash(); },
    setHeat: lvl => {
      police.setWantedExact(lvl);
      police.lastKnown = { x: playerPos().x, z: playerPos().z };
      police.seenTimer = 0;
    },
    objective: (text, pos, title) => ui.setObjective(title, text, pos),
    objectiveTick: sec => ui.objectiveTick(sec),
  });

  // player character
  G.playerMesh = createPersonMesh({ topColor: OUTFITS[0].top, pantsColor: OUTFITS[0].pants, skinColor: 0xe0b08a });
  scene.add(G.playerMesh.group);
  const plaza = loc('plaza');
  G.playerMesh.group.position.set(plaza.x, 0, plaza.z - 8);
  G.playerHeading = Math.PI;

  ui.setLoading(75, 'Warming engines…');
  await nextFrame();
  ui.applySettings(G.settings);
  applySettings();
  world.setQuality(QUALITY[G.settings.quality] || QUALITY.High);
  ui.setLoading(100, 'Welcome to Vesper Bay');
  await nextFrame();

  ui.hideLoading();
  G.state = 'menu';
  ui.showMenu(Save.hasSave());
  requestAnimationFrame(mainLoop);
}

// ---------------- settings application ----------------
function applySettings() {
  const s = G.settings;
  const q = QUALITY[s.quality] || QUALITY.High;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.pixelRatio));
  if (world) world.setQuality(q);
  if (traffic) traffic.setDensity(DENSITY_COUNTS[s.traffic] ?? 38);
  if (peds) peds.setDensity(PED_COUNTS[s.peds] ?? 52);
  AudioSys.setVolumes(s.music, s.sfx);
  G.perfStep = 0;
}

// ---------------- pointer lock handling ----------------
let intentionalUnlock = false;
function exitLockIntentional() {
  intentionalUnlock = true;
  Input.lockAllowed = false;
  Input.exitLock();
}
function onLockChange(locked) {
  if (!locked && G.state === 'playing' && !intentionalUnlock) {
    // User pressed Esc / browser took the lock: open pause.
    openPause();
  }
  if (locked) intentionalUnlock = false;
}
function openPause() {
  if (G.state !== 'playing') return;
  G.state = 'paused';
  intentionalUnlock = true;
  Input.lockAllowed = false;
  Input.exitLock();
  ui.openPause();
  AudioSys.setEngine(false);
  AudioSys.setSiren(0);
}
function resumeGame() {
  if (G.state !== 'paused') return;
  ui.closePause();
  G.state = 'playing';
  Input.lockAllowed = true;
  Input.requestLock(renderer.domElement);
}
function backToPause() {
  ui.hideAllPanels();
  ui.closePause();
  openPause();
  ui.openPause();
}

// ---------------- game start / reset ----------------
function resetWorldState() {
  // clear owned vehicles
  for (const o of G.owned) o.veh.dispose(scene);
  G.owned = [];
  if (G.currentVehicle) {
    G.currentVehicle.detachBeams();
    G.currentVehicle = null;
  }
  G.money = START_MONEY;
  G.health = 100;
  G.tod = 10;
  G.weather = 'Clear';
  G.weatherTimer = rand(150, 260);
  G.waypoint = null;
  G.velY = 0;
  police.clearHeat();
  ui.hideDialogue();
  ui.closeShop();
  ui.hideEndOverlays();
  // missions reset
  missions.completed = new Set();
  missions.active = false;
  missions.currentIndex = -1;
  missions.stepIndex = 0;
  missions._removePassenger();
  missions._updateGiverForNext();
  // player at plaza
  const plaza = loc('plaza');
  G.playerMesh.group.position.set(plaza.x, 0, plaza.z - 8);
  G.playerMesh.group.rotation.set(0, Math.PI, 0);
  G.playerMesh.group.visible = true;
  G.playerHeading = Math.PI;
  G.camYaw = Math.PI; G.camPitch = 0.3;
  // starter car near diner (Rosa's spare)
  const diner = loc('diner');
  const starter = spawnOwnedVehicle('compact', 0xc0392b, diner.x + 3, 497, Math.PI / 2);
  starter.fuel = 0.8;
  applyOutfit(0, true);
  ui.setObjective('Free Roam', `Visit ${MISSIONS[0].giver.name} at Rosa’s Diner`, missions.giverPos);
}

function startNewGame() {
  AudioSys.init(); AudioSys.resume();
  resetWorldState();
  Save.clear();
  beginPlay();
  ui.notify('WELCOME TO VESPER BAY', 'Follow the gold marker to Rosa’s Diner');
}
function startContinue() {
  AudioSys.init(); AudioSys.resume();
  resetWorldState();
  const data = Save.load();
  if (data) applySave(data);
  beginPlay();
  ui.notify('WELCOME BACK', 'Your Vesper Bay residency is restored');
}
function beginPlay() {
  G.state = 'playing';
  ui.showGameUI();
  Input.lockAllowed = true;
  Input.requestLock(renderer.domElement);
  saveGame(false);
}
function toMenu() {
  saveGame(false);
  G.state = 'menu';
  Input.lockAllowed = false;
  ui.showMenu(Save.hasSave());
  AudioSys.setEngine(false);
  AudioSys.setSiren(0);
}

// ---------------- economy ----------------
function addMoney(n) { G.money = Math.round(G.money + n); }
function spendMoney(n) {
  if (G.money < n) return false;
  G.money -= n;
  return true;
}

// ---------------- vehicles: owned ----------------
function spawnOwnedVehicle(type, color, x, z, heading) {
  const veh = new Vehicle(scene, type, color);
  veh.pos.set(x, 0, z);
  veh.heading = heading;
  veh.mesh.rotation.y = heading;
  veh.fuel = 1;
  const rec = { veh, type, color };
  G.owned.push(rec);
  return veh;
}
function isOwnedVehicle(veh) { return G.owned.some(o => o.veh === veh); }

// Comfortably place a car on a road near a location (for deliveries/retrieval)
function garageSpot() {
  const g = loc('garage');
  // on the z=0 road just south of the workshop, eastbound lane
  return { x: g.x + 8, z: -2.3, heading: Math.PI / 2 };
}

// ---------------- player / vehicle interaction ----------------
function nearestDrivable(maxDist) {
  const pp = G.playerMesh.group.position;
  let best = null, bd = maxDist * maxDist;
  const consider = veh => {
    if (!veh || !veh.mesh.visible || veh.isPolice) return;
    const dx = veh.pos.x - pp.x, dz = veh.pos.z - pp.z;
    const d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = veh; }
  };
  for (const c of traffic.cars) if (c.state === 'ai' || c.state === 'claimed') consider(c.veh);
  for (const o of G.owned) consider(o.veh);
  return best;
}

function crimeWitnessed(x, z) {
  // nearby pedestrians or police raise the heat properly
  if (peds.nearestPed && peds.peds.some(p => p.active && Math.hypot(p.pos.x - x, p.pos.z - z) < 35)) return true;
  for (const u of police.carsPool) if (u.active && Math.hypot(u.veh.pos.x - x, u.veh.pos.z - z) < 100) return true;
  if (Math.hypot(police.patrolCar.veh.pos.x - x, police.patrolCar.veh.pos.z - z) < 100) return true;
  return false;
}

function enterVehicle(veh) {
  const wasTraffic = traffic.cars.some(c => c.veh === veh && c.state === 'ai');
  if (wasTraffic) {
    traffic.claimVehicle(veh);
    const witnessed = crimeWitnessed(veh.pos.x, veh.pos.z);
    police.reportCrime('carjack', veh.pos.x, veh.pos.z, witnessed);
    if (witnessed) ui.notify('CARJACKED!', 'VPD dispatch notified');
    peds.alertFlee(veh.pos.x, veh.pos.z, 30);
  }
  G.currentVehicle = veh;
  veh.attachBeams();
  veh.setLights(veh.lightsOn || world.nightFactor > 0.3);
  veh.engineOn = veh.fuel > 0;
  G.playerMesh.group.visible = false;
  G.camModeVeh = G.camModeVeh; // keep
  G.camFreeYaw = 0; G.camFreePitch = 0;
  AudioSys.playDoor();
  ui.updateHUD({ vehName: veh.spec.name });
}
function exitVehicle() {
  const veh = G.currentVehicle;
  if (!veh) return;
  const r = veh.right(new THREE.Vector3());
  const pp = G.playerMesh.group.position;
  pp.set(veh.pos.x - r.x * (veh.spec.wid / 2 + 0.9), 0, veh.pos.z - r.z * (veh.spec.wid / 2 + 0.9));
  world.collideCircle(pp, 0.5);
  G.playerHeading = veh.heading + Math.PI / 2;
  G.playerMesh.group.visible = true;
  veh.detachBeams();
  veh.engineOn = false;
  veh.throttle = 0; veh.brake = 0; veh.steerInput = 0;
  G.currentVehicle = null;
  traffic.releaseVehicle(veh);
  AudioSys.playDoor();
  AudioSys.setEngine(false);
  ui.setPrompt(null);
}

// ---------------- outfits ----------------
function applyOutfit(idx, silent = false) {
  G.outfitIdx = clamp(idx, 0, OUTFITS.length - 1);
  const o = OUTFITS[G.outfitIdx];
  const mats = G.playerMesh.mats;
  if (mats[0]) mats[0].color.setHex(o.top);
  if (mats[1]) mats[1].color.setHex(o.pants);
  if (!silent) ui.notify('OUTFIT CHANGED', o.name);
}

// ---------------- shops ----------------
function openShopAt(kind) {
  exitLockIntentional();
  const shopDefs = {
    dealership: () => {
      const items = Object.entries(VEHICLE_TYPES)
        .filter(([t]) => t !== 'police')
        .map(([t, spec]) => ({
          id: 'buy:' + t, name: spec.name, price: spec.price,
          desc: `${Math.round(spec.topSpeed * 3.6)} km/h top speed · delivered to the lot`,
          disabled: G.money < spec.price, disabledLabel: 'Not enough $',
        }));
      ui.openShop('Vesper Motors — Dealership', items, id => {
        const type = id.split(':')[1];
        const spec = VEHICLE_TYPES[type];
        if (spendMoney(spec.price)) {
          const d = loc('dealership');
          // park on the road in front of the showroom (z=300 road, eastbound lane)
          const idx = G.owned.length;
          const veh = spawnOwnedVehicle(type, pick(spec.colors), d.x - 24 + (idx % 6) * 8, 297.2, Math.PI / 2);
          veh.fuel = 0.9;
          AudioSys.playCash();
          ui.notify('NEW CAR!', `${spec.name} parked outside`);
          saveGame(false);
          openShopAt('dealership');
        } else { ui.notify('NOT ENOUGH MONEY', ''); }
      });
    },
    garage: () => {
      const items = [];
      const veh = G.currentVehicle;
      const nearVeh = veh || nearestDrivable(10);
      if (nearVeh && nearVeh.damage > 0.02) {
        items.push({ id: 'repair', name: `Repair ${nearVeh.spec.name}`, desc: `Damage ${Math.round(nearVeh.damage * 100)}% — back to showroom shine`, price: 120, disabled: G.money < 120, disabledLabel: 'Not enough $' });
      }
      for (const [i, o] of G.owned.entries()) {
        items.push({ id: 'retrieve:' + i, name: `Retrieve ${o.veh.spec.name}`, desc: 'Bring it to the garage bay', price: 0 });
      }
      if (!items.length) items.push({ id: 'none', name: 'No services available', desc: 'Buy a car at Vesper Motors first', price: 0, disabled: true, disabledLabel: '—' });
      ui.openShop('Tuner Garage', items, id => {
        if (id === 'repair') {
          const v = G.currentVehicle || nearestDrivable(10);
          if (v && spendMoney(120)) {
            v.damage = 0;
            AudioSys.playCash();
            ui.notify('REPAIRED', v.spec.name + ' restored');
            openShopAt('garage');
          }
        } else if (id.startsWith('retrieve:')) {
          const o = G.owned[Number(id.split(':')[1])];
          if (o && o.veh !== G.currentVehicle) {
            const s = garageSpot();
            o.veh.pos.set(s.x, 0, s.z);
            o.veh.heading = s.heading; o.veh.speed = 0; o.veh.damage = Math.max(0, o.veh.damage);
            o.veh.mesh.rotation.y = s.heading;
            ui.notify('DELIVERED', o.veh.spec.name + ' is in the bay area');
            AudioSys.playDoor();
          }
        }
      });
    },
    clothing: () => {
      const items = OUTFITS.map((o, i) => ({
        id: 'outfit:' + i, name: o.name,
        desc: i === G.outfitIdx ? 'Currently wearing' : 'Fresh threads',
        price: i === G.outfitIdx ? 0 : o.price,
        disabled: i !== G.outfitIdx && G.money < o.price, disabledLabel: 'Not enough $',
      }));
      ui.openShop('Threads & Co.', items, id => {
        const i = Number(id.split(':')[1]);
        if (i === G.outfitIdx) return;
        if (spendMoney(OUTFITS[i].price)) { applyOutfit(i); AudioSys.playCash(); openShopAt('clothing'); }
        else ui.notify('NOT ENOUGH MONEY', '');
      });
    },
    diner: () => {
      ui.openShop("Rosa's Diner", [
        { id: 'meal', name: 'Bayfront Breakfast', desc: '+40 health', price: 15, disabled: G.money < 15 || G.health >= 100, disabledLabel: G.health >= 100 ? 'Full' : 'Not enough $' },
        { id: 'coffee', name: 'Rosa’s Rocket Coffee', desc: '+10 health', price: 5, disabled: G.money < 5 || G.health >= 100, disabledLabel: G.health >= 100 ? 'Full' : 'Not enough $' },
      ], id => {
        if (id === 'meal' && spendMoney(15)) { G.health = clamp(G.health + 40, 0, 100); AudioSys.playCash(); openShopAt('diner'); }
        if (id === 'coffee' && spendMoney(5)) { G.health = clamp(G.health + 10, 0, 100); AudioSys.playCash(); openShopAt('diner'); }
      });
    },
    mart: () => {
      ui.openShop('24H Mart', [
        { id: 'medkit', name: 'Medkit', desc: '+60 health', price: 40, disabled: G.money < 40 || G.health >= 100, disabledLabel: G.health >= 100 ? 'Full' : 'Not enough $' },
        { id: 'drink', name: 'Energy Drink', desc: '+20 health', price: 8, disabled: G.money < 8 || G.health >= 100, disabledLabel: G.health >= 100 ? 'Full' : 'Not enough $' },
      ], id => {
        if (id === 'medkit' && spendMoney(40)) { G.health = clamp(G.health + 60, 0, 100); AudioSys.playCash(); openShopAt('mart'); }
        if (id === 'drink' && spendMoney(8)) { G.health = clamp(G.health + 20, 0, 100); AudioSys.playCash(); openShopAt('mart'); }
      });
    },
    hospital: () => {
      ui.openShop('Vesper General Hospital', [
        { id: 'heal', name: 'Full check-up', desc: 'Restore health to 100', price: 100, disabled: G.money < 100 || G.health >= 100, disabledLabel: G.health >= 100 ? 'Healthy' : 'Not enough $' },
      ], id => {
        if (id === 'heal' && spendMoney(100)) { G.health = 100; AudioSys.playCash(); ui.notify('ALL BETTER', ''); openShopAt('hospital'); }
      });
    },
  };
  (shopDefs[kind] || shopDefs.dealership)();
}

// ---------------- save / load ----------------
function saveGame(notifyUser) {
  if (!missions) return;
  const pp = playerPos();
  let ownedIdx = -1;
  if (G.currentVehicle) ownedIdx = G.owned.findIndex(o => o.veh === G.currentVehicle);
  const data = {
    v: 1,
    money: G.money, health: G.health, tod: G.tod,
    playerPos: [pp.x, pp.z], playerHeading: G.playerHeading,
    outfitIdx: G.outfitIdx,
    missions: missions.serialize(),
    owned: G.owned.map(o => ({
      type: o.type, color: o.color,
      x: o.veh.pos.x, z: o.veh.pos.z, heading: o.veh.heading,
      fuel: o.veh.fuel, damage: o.veh.damage,
    })),
    ownedIdx,
    settings: G.settings,
  };
  const ok = Save.write(data);
  if (notifyUser) {
    ui.notify(ok ? 'GAME SAVED' : 'SAVE FAILED', ok ? 'Progress stored locally' : 'Storage unavailable');
    AudioSys.playClick();
  }
  return ok;
}
function applySave(data) {
  G.money = data.money ?? START_MONEY;
  G.health = clamp(data.health ?? 100, 1, 100);
  G.tod = data.tod ?? 10;
  if (data.settings) { G.settings = { ...DEFAULT_SETTINGS, ...data.settings }; ui.applySettings(G.settings); applySettings(); savePrefs(); }
  // owned vehicles (replace starter spawned by reset)
  for (const o of G.owned) o.veh.dispose(scene);
  G.owned = [];
  for (const rec of (data.owned || [])) {
    const veh = spawnOwnedVehicle(rec.type, rec.color, rec.x, rec.z, rec.heading);
    veh.fuel = rec.fuel ?? 1;
    veh.damage = rec.damage ?? 0;
  }
  if (!G.owned.length) {
    const diner = loc('diner');
    spawnOwnedVehicle('compact', 0xc0392b, diner.x + 3, 497, Math.PI / 2);
  }
  applyOutfit(data.outfitIdx ?? 0, true);
  // player placement
  const pp = G.playerMesh.group.position;
  if (data.playerPos) pp.set(data.playerPos[0], 0, data.playerPos[1]);
  G.playerHeading = data.playerHeading ?? Math.PI;
  G.camYaw = G.playerHeading;
  // re-enter saved vehicle if any
  if (typeof data.ownedIdx === 'number' && data.ownedIdx >= 0 && G.owned[data.ownedIdx]) {
    G.currentVehicle = null;
    enterVehicle(G.owned[data.ownedIdx].veh);
  }
  missions.deserialize(data.missions);
}

// ---------------- input helpers ----------------
function key(...codes) { return codes.some(c => Input.isDown(c)); }
function pressed(...codes) { return codes.some(c => Input.wasPressed(c)); }

// ---------------- player on-foot update ----------------
function updatePlayerFoot(dt) {
  const g = G.playerMesh.group;
  const locked = Input.locked;
  let ix = 0, iz = 0;
  if (key('KeyW', 'ArrowUp')) iz += 1;
  if (key('KeyS', 'ArrowDown')) iz -= 1;
  if (key('KeyA', 'ArrowLeft')) ix -= 1;
  if (key('KeyD', 'ArrowRight')) ix += 1;
  if (Input.pad.active) { ix += Input.pad.moveX; iz -= Input.pad.moveY; }
  const len = Math.hypot(ix, iz);
  const sprint = key('ShiftLeft', 'ShiftRight');
  const maxSpeed = sprint ? 7.6 : 4.3;
  const moving = len > 0.05;
  let speedNorm = 0;

  if (moving && !ui.dialogueActive) {
    const inv = 1 / Math.max(1, len);
    // camera-relative movement. Screen-right = forward × up = (-cos yaw, sin yaw).
    const fx = Math.sin(G.camYaw), fz = Math.cos(G.camYaw);
    const rx = -Math.cos(G.camYaw), rz = Math.sin(G.camYaw);
    const wx = fx * iz * inv + rx * ix * inv;
    const wz = fz * iz * inv + rz * ix * inv;
    const sp = maxSpeed * clamp(len, 0, 1);
    g.position.x += wx * sp * dt;
    g.position.z += wz * sp * dt;
    G.playerHeading = angleLerp(G.playerHeading, Math.atan2(wx, wz), clamp(dt * 10, 0, 1));
    speedNorm = sprint ? 1 : 0.55;
    G.walkPhaseSpeed = sp;
  } else {
    G.walkPhaseSpeed = 0;
  }

  // jump / gravity
  if (pressed('Space') && G.grounded && !ui.dialogueActive) {
    G.velY = 8.2;
    G.grounded = false;
  }
  if (!G.grounded) {
    G.velY -= 24 * dt;
    g.position.y += G.velY * dt;
    if (g.position.y <= 0) {
      if (G.velY < -15) { hurtPlayer(10, 'hard landing'); }
      g.position.y = 0;
      G.velY = 0;
      G.grounded = true;
    }
  }
  world.collideCircle(g.position, 0.5);
  world.clampToWorld(g.position, 1);
  g.rotation.y = G.playerHeading;
  animatePerson(G.playerMesh, moving ? speedNorm : 0, dt);
}

// ---------------- driving update ----------------
function updateDriving(dt) {
  const veh = G.currentVehicle;
  if (!veh) return;
  const wasSpeed = veh.speed;
  if (!ui.dialogueActive) {
    let throttle = 0, brake = 0, steer = 0, handbrake = false;
    if (key('KeyW', 'ArrowUp')) throttle = 1;
    if (key('KeyS', 'ArrowDown')) brake = 1;
    // heading convention: positive steer turns toward +x, which is screen-LEFT
    // in the chase camera, so D/right-stick must produce negative steer.
    if (key('KeyA', 'ArrowLeft')) steer += 1;
    if (key('KeyD', 'ArrowRight')) steer -= 1;
    if (Input.pad.active) {
      throttle = Math.max(throttle, Input.pad.throttle);
      brake = Math.max(brake, Input.pad.brake);
      steer -= Input.pad.moveX;
    }
    handbrake = key('Space');
    G.steerSmooth = lerp(G.steerSmooth, clamp(steer, -1, 1), clamp(dt * 7, 0, 1));
    veh.throttle = throttle;
    veh.brake = brake;
    veh.handbrake = handbrake;
    veh.steerInput = G.steerSmooth;
  } else {
    veh.throttle = 0; veh.brake = 0.6; veh.steerInput = 0;
  }
  veh.engineOn = veh.fuel > 0;
  veh.step(dt, world, world.weatherGrip);
  veh.updateVisuals(dt, performance.now() / 1000);

  // building impact feedback
  if (veh.lastImpact > 3) {
    const now = performance.now() / 1000;
    if (now - G.lastCrashSnd > 0.25) {
      G.lastCrashSnd = now;
      AudioSys.playCrash(clamp(veh.lastImpact / 18, 0.15, 1));
      ui.flashDamage(clamp(veh.lastImpact / 22, 0.1, 0.7));
      peds.alertFlee(veh.pos.x, veh.pos.z, 35);
    }
    if (veh.lastImpact > 11) hurtPlayer((veh.lastImpact - 10) * 0.9, 'crash');
    if (veh.lastImpact > 7) {
      police.reportCrime('hardImpact', veh.pos.x, veh.pos.z, crimeWitnessed(veh.pos.x, veh.pos.z));
    }
  }
  // skid audio
  if (veh.handbrake && Math.abs(veh.speed) > 9 && Math.random() < 0.2) AudioSys.playSkid(1);
  // engine audio
  const rpm = clamp(Math.abs(veh.speed) / veh.spec.topSpeed, 0, 1) * 0.75 + veh.throttle * 0.25;
  AudioSys.setEngine(veh.engineOn, rpm, veh.throttle);
  // camera yaw follows car heading unless free-looking
  const speedAbs = Math.abs(veh.speed);
  if (G.camModeVeh !== 2) {
    const rate = clamp(speedAbs * 0.06, 0.15, 2.2);
    const targetYaw = veh.heading + G.camFreeYaw;
    G.camYaw = angleLerp(G.camYaw, targetYaw, clamp(dt * rate, 0, 1));
    if (speedAbs > 3) G.camFreeYaw = lerp(G.camFreeYaw, 0, clamp(dt * 0.8, 0, 1));
  }
  return wasSpeed;
}

// ---------------- camera ----------------
function updateCamera(dt) {
  const sens = G.settings.sensitivity || 1;
  const locked = Input.locked;
  const { dx, dy } = Input.consumeMouse();
  let lookDX = dx * 0.0026 * sens;
  let lookDY = dy * 0.0026 * sens * (G.settings.invertY ? -1 : 1);
  if (Input.pad.active) {
    lookDX += Input.pad.lookX * dt * 2.4 * sens;
    lookDY += Input.pad.lookY * dt * 2.0 * sens * (G.settings.invertY ? -1 : 1);
  }

  const pp = playerPos();
  const target = _v.set(pp.x, pp.y + 1.7, pp.z);

  if (inVehicle() && G.camModeVeh === 2) {
    // hood cam
    const veh = G.currentVehicle;
    const f = veh.forward(_v2);
    const r = veh.right(new THREE.Vector3());
    camera.position.set(
      veh.pos.x + f.x * veh.spec.len * 0.3 + r.x * -0.38,
      veh.pos.y + veh.spec.wheelR + veh.spec.bodyH + veh.spec.cabH * 0.55,
      veh.pos.z + f.z * veh.spec.len * 0.3 + r.z * -0.38,
    );
    const look = new THREE.Vector3(
      veh.pos.x + f.x * 24, camera.position.y - 0.6, veh.pos.z + f.z * 24);
    camera.lookAt(look);
    return;
  }

  // In this yaw convention, mouse-right must DECREASE yaw to turn the view right.
  if (inVehicle()) {
    G.camFreeYaw = clamp(G.camFreeYaw - lookDX, -7, 7);
    G.camPitch = clamp(G.camPitch + lookDY, -0.15, 1.1);
  } else {
    G.camYaw -= lookDX;
    G.camPitch = clamp(G.camPitch + lookDY, -0.2, 1.25);
  }

  let dist, heightBase;
  if (inVehicle()) {
    dist = G.camModeVeh === 0 ? 10.5 : 7.2;
    heightBase = G.camModeVeh === 0 ? 1.6 : 1.1;
  } else {
    dist = FOOT_CAM_DISTS[G.camModeFoot];
    heightBase = 1.4;
  }
  const cp = Math.cos(G.camPitch), sp2 = Math.sin(G.camPitch);
  const dirX = Math.sin(G.camYaw) * cp, dirZ = Math.cos(G.camYaw) * cp;
  const desired = new THREE.Vector3(
    target.x - dirX * dist,
    target.y + heightBase + sp2 * dist * 0.55,
    target.z - dirZ * dist,
  );
  // don't go under ground
  desired.y = Math.max(desired.y, 0.6);
  // building-aware distance clamp
  const flatDir = new THREE.Vector3(
    (desired.x - target.x), 0, (desired.z - target.z)).normalize();
  const clear = world.cameraClear(target, flatDir, dist);
  if (clear < dist) {
    desired.x = target.x + flatDir.x * clear;
    desired.z = target.z + flatDir.z * clear;
  }
  const follow = inVehicle() ? clamp(dt * 6, 0, 1) : clamp(dt * 12, 0, 1);
  camera.position.lerp(desired, G.camModeVeh === 2 ? 1 : follow);
  // snap on first frames after teleport (menu -> game) handled by large lerp rates
  camera.lookAt(target.x, target.y + 0.3, target.z);
}

// ---------------- interactions ----------------
function shopZoneAt() {
  const pp = G.playerMesh.group.position;
  const zones = [
    { kind: 'dealership', loc: 'dealership', label: 'Vesper Motors', r: 10 },
    { kind: 'garage', loc: 'garage', label: 'Tuner Garage', r: 12 },
    { kind: 'clothing', loc: 'clothing', label: 'Threads & Co.', r: 9 },
    { kind: 'diner', loc: 'diner', label: 'Rosa’s Diner', r: 10 },
    { kind: 'mart', loc: 'mart', label: '24H Mart', r: 9 },
    { kind: 'hospital', loc: 'hospital', label: 'Vesper General', r: 10 },
  ];
  for (const z of zones) {
    const p = loc(z.loc);
    if (Math.hypot(pp.x - p.x, pp.z - p.z) < z.r) return z;
  }
  return null;
}

function handleInteractions(dt) {
  const veh = G.currentVehicle;
  const pp = playerPos();
  let prompt = null;
  let eAction = null;

  if (ui.dialogueActive) {
    ui.setPrompt(null);
    return;
  }

  if (veh) {
    // in-vehicle prompts
    let nearStation = null;
    for (const gs of world.gasStations) {
      if (Math.hypot(veh.pos.x - gs.x, veh.pos.z - gs.z) < gs.r) { nearStation = gs; break; }
    }
    const garage = loc('garage');
    const nearGarage = Math.hypot(veh.pos.x - garage.x, veh.pos.z - garage.z) < 16;
    const refueling = nearStation && Math.abs(veh.speed) < 0.5 && veh.fuel < 1 && G.money > 0;
    if (refueling) {
      prompt = '<b>Hold E</b> — Refuelling ($2/unit)';
      if (key('KeyE')) {
        const rate = dt * 0.22;
        const cost = rate * 60;
        if (spendMoney(cost)) veh.fuel = clamp(veh.fuel + rate, 0, 1);
        else ui.notify('NO MONEY', 'Roadside assist: press R ($50)');
      }
    } else if (nearGarage && veh.damage > 0.03) {
      prompt = '<b>E</b> — Repair vehicle ($120)';
      eAction = () => openShopAt('garage');
    } else if (nearStation) {
      prompt = veh.fuel >= 1 ? 'Tank full' : '<b>Stop</b> at the pumps to refuel';
    }
    if (pressed('KeyE', 'PadA') && !refueling && eAction) { eAction(); }
    if (pressed('KeyE', 'PadA') && !eAction && !refueling) {
      // exit vehicle only if not mid-shop
      if (!ui.shopOpen) exitVehicle();
    }
    if (pressed('KeyF')) { veh.setLights(!veh.lightsOn); veh._syncBeams?.(); }
    if (pressed('KeyH')) AudioSys.playHorn();
    if (pressed('KeyR') ) roadsideAssist(veh);
    if (pressed('KeyC')) { G.camModeVeh = (G.camModeVeh + 1) % 3; ui.notify('CAMERA', ['Chase — Far', 'Chase — Close', 'Hood'] [G.camModeVeh]); }
  } else {
    // on foot
    const talk = missions.getTalkTarget();
    const ppf = G.playerMesh.group.position;
    if (talk && Math.hypot(ppf.x - talk.pos.x, ppf.z - talk.pos.z) < 3.4) {
      prompt = `<b>E</b> — Talk to ${talk.name}`;
      eAction = () => missions.handleTalk();
    }
    const zone = shopZoneAt();
    if (!eAction && zone) {
      prompt = `<b>E</b> — ${zone.label}`;
      eAction = () => openShopAt(zone.kind);
    }
    const pol = loc('police');
    if (!eAction && police.wanted > 0 && Math.hypot(ppf.x - pol.x, ppf.z - pol.z) < 9) {
      prompt = '<b>E</b> — Turn yourself in';
      eAction = () => {
        const fine = Math.min(G.money, Math.max(150, Math.round(G.money * 0.15)));
        G.money -= fine;
        police.clearHeat();
        ui.notify('RELEASED', `Fine paid: ${fmtMoney(fine)}`);
        AudioSys.playCash();
      };
    }
    const nearVeh = nearestDrivable(3.6);
    if (!eAction && nearVeh) {
      prompt = `<b>E</b> — Drive ${nearVeh.spec.name}`;
      eAction = () => enterVehicle(nearVeh);
    }
    if (pressed('KeyF')) { /* flash player? no-op */ }
    if (pressed('KeyC')) { G.camModeFoot = (G.camModeFoot + 1) % FOOT_CAM_DISTS.length; }
    if (eAction && pressed('KeyE', 'PadA')) eAction();
  }
  ui.setPrompt(prompt);
}

function roadsideAssist(veh) {
  if (G.refuelAssistCd > 0) return;
  if (veh.fuel > 0.65) { ui.notify('TANK OK', 'You have plenty of fuel'); return; }
  if (!spendMoney(50)) { ui.notify('NO MONEY', 'Roadside assist costs $50'); return; }
  veh.fuel = clamp(veh.fuel + 0.4, 0, 1);
  G.refuelAssistCd = 6;
  ui.notify('ROADSIDE ASSIST', 'Fuel delivered (-$50)');
  AudioSys.playCash();
}

// ---------------- damage / busted / wasted ----------------
function hurtPlayer(amount, cause) {
  if (G.state !== 'playing') return;
  G.health = clamp(G.health - amount, 0, 100);
  ui.flashDamage(clamp(amount / 25, 0.25, 1));
  if (G.health <= 0) startWasted(cause);
}
function startBusted() {
  G.state = 'busted';
  G.endTimer = 3;
  exitLockIntentional();
  const fine = Math.min(G.money, Math.max(100, Math.round(G.money * 0.1)));
  G.money -= fine;
  ui.showBusted(`VPD booked you. Fine paid: ${fmtMoney(fine)}`);
  AudioSys.playBusted();
  AudioSys.setEngine(false);
  AudioSys.setSiren(0);
}
function startWasted(cause) {
  G.state = 'wasted';
  G.endTimer = 3.2;
  exitLockIntentional();
  const fee = Math.min(G.money, 150);
  G.money -= fee;
  ui.showWasted(`Hospital bill: ${fmtMoney(fee)}`);
  AudioSys.playWasted();
  AudioSys.setEngine(false);
  AudioSys.setSiren(0);
}
function respawnAt(locKey, tx, tz) {
  if (G.currentVehicle) exitVehicle();
  const p = loc(locKey);
  G.playerMesh.group.position.set(p.x + (tx || 0), 0, p.z + (tz || 0));
  G.playerMesh.group.visible = true;
  G.playerHeading = Math.PI;
  G.camYaw = Math.PI;
  G.velY = 0; G.grounded = true;
  // snap camera behind player
  camera.position.set(p.x, 4, p.z + 8);
}
function endEndState() {
  if (G.state === 'busted') {
    police.clearHeat();
    respawnAt('police', 8, 10);
  } else if (G.state === 'wasted') {
    police.clearHeat();
    G.health = 100;
    respawnAt('hospital', 8, 6);
  }
  ui.hideEndOverlays();
  G.state = 'playing';
  Input.lockAllowed = true;
  Input.requestLock(renderer.domElement);
}

// ---------------- map / missions panels ----------------
const POI_DEFS = [
  ['police', '#4060ff', 'VPD Precinct'], ['hospital', '#ff5252', 'Hospital'],
  ['dealership', '#ffb300', 'Vesper Motors'], ['garage', '#ff8c42', 'Tuner Garage'],
  ['diner', '#ff6b9d', "Rosa's Diner"], ['clothing', '#c39bd3', 'Threads & Co.'],
  ['mart', '#7ee787', '24H Mart'], ['plaza', '#ffffff', 'Fountain Plaza'],
  ['airport', '#9fb2c3', 'Airport'], ['port', '#d4a017', 'Port'],
];
function pois() { return POI_DEFS.map(([k, c, label]) => { const p = loc(k); return { x: p.x, z: p.z, color: c, label }; }); }

function mapState() {
  const pp = playerPos();
  return {
    playerPos: { x: pp.x, z: pp.z },
    heading: inVehicle() ? G.currentVehicle.heading : G.playerHeading,
    objectivePos: missions.getObjectivePos(),
    waypoint: G.waypoint,
    blips: police.getBlips(),
    pois: pois(),
    t: performance.now() / 1000,
  };
}
function refreshMapState() { ui.setMapState(mapState()); }
function renderMissionsPanel() {
  const next = missions.nextAvailableIndex();
  const items = MISSIONS.map((m, i) => {
    let status = 'locked';
    if (missions.completed.has(m.id)) status = 'done';
    else if (missions.active && missions.currentIndex === i) status = 'current';
    else if (i === next) status = 'next';
    return { id: m.id, title: m.title, status, canReplay: status === 'done' };
  });
  ui.renderMissions(items);
}

// ---------------- weather / time ----------------
function updateEnvironment(dt) {
  G.tod = (G.tod + dt * 0.04) % 24; // 24h in 10 min
  const override = G.settings.weather;
  if (override && override !== 'Auto') {
    G.weather = override;
  } else {
    G.weatherTimer -= dt;
    if (G.weatherTimer <= 0) {
      G.weatherTimer = rand(140, 300);
      const roll = Math.random();
      G.weather = roll < 0.5 ? 'Clear' : roll < 0.7 ? 'Cloudy' : roll < 0.82 ? 'Rain' : roll < 0.92 ? 'Fog' : 'Storm';
      if (G.weather === 'Rain' || G.weather === 'Storm') ui.notify('WEATHER', G.weather === 'Storm' ? 'Storm rolling in — roads are slick' : 'Rain over Vesper Bay');
    }
  }
  AudioSys.setRain(G.weather === 'Storm' ? 1 : G.weather === 'Rain' ? 0.6 : 0);
}
function clockStr() {
  const h = Math.floor(G.tod), m = Math.floor((G.tod - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ---------------- main loop ----------------
let lastTime = performance.now();
let fpsFrames = 0, fpsTime = 0;

function mainLoop() {
  requestAnimationFrame(mainLoop);
  const now = performance.now();
  let dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  // fps tracking + adaptive resolution (target 30-40 fps)
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 1) {
    const fps = fpsFrames / fpsTime;
    G.fpsEMA = fps;
    fpsFrames = 0; fpsTime = 0;
    if (G.state === 'playing') {
      const q = QUALITY[G.settings.quality] || QUALITY.High;
      if (fps < 27 && G.perfStep < 3) {
        G.perfStep++;
        const base = Math.min(devicePixelRatio || 1, q.pixelRatio);
        renderer.setPixelRatio(Math.max(0.55, base - G.perfStep * 0.22));
        if (!G.perfNotified) { ui.notify('PERFORMANCE MODE', 'Resolution lowered to keep 30–40 fps'); G.perfNotified = true; }
      }
    }
  }

  Input.pollGamepad();

  if (G.state === 'menu') {
    // cinematic orbit behind menu
    G.menuOrbit += dt * 0.045;
    const cx = Math.sin(G.menuOrbit) * 260, cz = Math.cos(G.menuOrbit) * 260 + 100;
    camera.position.set(cx, 95, cz);
    camera.lookAt(0, 18, 120);
    G.tod = (G.tod + dt * 0.01) % 24;
    world.update(dt, G.tod, 'Clear', _v.set(0, 0, 150));
    renderer.render(scene, camera);
    Input.endFrame();
    return;
  }

  if (G.state === 'busted' || G.state === 'wasted') {
    G.endTimer -= dt;
    world.update(dt * 0.2, G.tod, G.weather, playerPos());
    renderer.render(scene, camera);
    if (G.endTimer <= 0) endEndState();
    Input.endFrame();
    return;
  }

  const panelsOpen = G.state === 'paused' || ui.shopOpen || ui.dialogueActive;
  const simDt = (G.state === 'paused' || ui.shopOpen) ? 0 : dt;

  // global keys (playing only)
  if (G.state === 'playing') {
    if (pressed('Escape') && ui.shopOpen) { ui.h.onShopClose(); }
    else if (pressed('KeyP', 'PadStart', 'Escape')) { openPause(); }
    if (pressed('KeyM') && !ui.shopOpen) {
      // map overlay: pause-like
      exitLockIntentional();
      ui.hideAllPanels();
      $('map-panel').classList.remove('hidden');
      G.state = 'paused';
      // mark that we came from game (pause menu shown on back)
      refreshMapState(); ui.drawWorldMap();
    }
    if (ui.dialogueActive && pressed('KeyE', 'PadA')) ui.advanceDialogue();
  }

  if (simDt > 0) {
    updateEnvironment(simDt);
    G.refuelAssistCd = Math.max(0, G.refuelAssistCd - simDt);

    // player
    if (G.currentVehicle) updateDriving(simDt);
    else if (!ui.dialogueActive) updatePlayerFoot(simDt);
    else { /* frozen during dialogue: idle anim */ animatePerson(G.playerMesh, 0, simDt); }

    // traffic extra vehicles for car-following
    traffic.extraVehicles = [...police.allVehicles];
    if (G.currentVehicle && G.owned.some(o => o.veh === G.currentVehicle)) traffic.extraVehicles.push(G.currentVehicle);
    traffic.update(simDt, playerPos());
    traffic.resolveCollisions(G.currentVehicle, (other, mine, rel) => {
      if (rel > 4) {
        const now2 = performance.now() / 1000;
        if (now2 - G.lastCrashSnd > 0.3) {
          G.lastCrashSnd = now2;
          AudioSys.playCrash(clamp(rel / 16, 0.2, 1));
          ui.flashDamage(clamp(rel / 20, 0.1, 0.8));
        }
        if (rel > 8) hurtPlayer((rel - 6) * 0.7, 'collision');
        police.reportCrime('hitVehicle', mine.pos.x, mine.pos.z, crimeWitnessed(mine.pos.x, mine.pos.z));
        peds.alertFlee(mine.pos.x, mine.pos.z, 40);
      }
    });

    // police-vs-player vehicle bumps
    if (G.currentVehicle) {
      for (const pv of police.allVehicles) {
        if (!pv.mesh.visible) continue;
        const dx = pv.pos.x - G.currentVehicle.pos.x, dz = pv.pos.z - G.currentVehicle.pos.z;
        const rr = pv.radius + G.currentVehicle.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2), push = (rr - d) / 2;
          pv.pos.x += (dx / d) * push; pv.pos.z += (dz / d) * push;
          G.currentVehicle.pos.x -= (dx / d) * push; G.currentVehicle.pos.z -= (dz / d) * push;
          const rel = Math.abs(pv.speed - G.currentVehicle.speed);
          if (rel > 5) {
            pv.damage = clamp(pv.damage + rel * 0.008, 0, 1);
            G.currentVehicle.damage = clamp(G.currentVehicle.damage + rel * 0.008, 0, 1);
            AudioSys.playCrash(clamp(rel / 16, 0.2, 0.9));
          }
        }
      }
    }

    const allVehs = [
      ...traffic.vehicles.filter(v => v.mesh.visible),
      ...G.owned.map(o => o.veh),
      ...police.allVehicles.filter(v => v.mesh.visible),
    ];
    peds.update(simDt, playerPos(), allVehs);

    // pedestrian hits (only player's driving counts as a crime)
    peds.checkVehicleHits(allVehs, (ped, veh) => {
      peds.alertFlee(ped.pos.x, ped.pos.z, 40);
      if (veh === G.currentVehicle) {
        police.reportCrime('hitPed', ped.pos.x, ped.pos.z, crimeWitnessed(ped.pos.x, ped.pos.z));
        ui.notify('PEDESTRIAN STRUCK', 'VPD dispatch alerted');
        AudioSys.playCrash(0.5);
      }
    });

    // traffic cars hitting the on-foot player
    if (!G.currentVehicle) {
      const pp = G.playerMesh.group.position;
      for (const v of allVehs) {
        if (Math.abs(v.speed) < 4) continue;
        const dx = pp.x - v.pos.x, dz = pp.z - v.pos.z;
        const rr = v.radius + 0.5;
        if (dx * dx + dz * dz < rr * rr) {
          hurtPlayer(18, 'run over');
          pp.x += dx * 0.4; pp.z += dz * 0.4;
          break;
        }
      }
    }
    traffic.extraVehicles = [];

    // police simulation
    const ppNow = playerPos();
    const pVel = G.currentVehicle ? G.currentVehicle.forward(_v2).multiplyScalar(G.currentVehicle.speed) : null;
    police.update(simDt, {
      playerPos: ppNow,
      inVehicle: !!G.currentVehicle,
      playerVehicle: G.currentVehicle,
      playerSpeed: G.currentVehicle ? G.currentVehicle.speed : G.walkPhaseSpeed,
      playerVel: pVel ? { x: pVel.x, z: pVel.z } : null,
    }, peds);
    AudioSys.setSiren(police.sirenIntensity(ppNow));

    // missions
    missions.update(simDt, {
      playerPos: ppNow,
      inVehicle: !!G.currentVehicle,
      speed: G.currentVehicle ? G.currentVehicle.speed : 0,
    });

    // waypoint reached?
    if (G.waypoint && Math.hypot(ppNow.x - G.waypoint.x, ppNow.z - G.waypoint.z) < 16) {
      G.waypoint = null;
      ui.notify('WAYPOINT REACHED', '');
      AudioSys.playObjective();
    }

    // autosave
    G.saveTimer += simDt;
    if (G.saveTimer > 75) { G.saveTimer = 0; saveGame(false); }

    // busted check
    if (police.arrestProgress >= 1 && police.wanted > 0) { startBusted(); }

    handleInteractions(simDt);
  }

  // world ambience (always updates lightly when panels open)
  const worldDt = (G.state === 'paused' || ui.shopOpen) ? dt * 0.12 : dt;
  world.update(worldDt, G.tod, G.weather, playerPos());
  if (G.state === 'paused' && G.currentVehicle) AudioSys.setEngine(false, 0, 0);

  // HUD + minimap refresh (throttled-ish: every frame is OK for these sizes)
  if (G.state === 'playing' || G.state === 'paused') {
    const veh = G.currentVehicle;
    ui.updateHUD({
      money: G.money,
      clock: clockStr(),
      wanted: police.wanted,
      health: G.health,
      inVehicle: !!veh,
      speedKmh: veh ? veh.speedKmh : undefined,
      gear: veh ? (veh.speed < -0.4 ? 'R' : Math.abs(veh.speed) < 0.4 ? 'N' : 'D') : undefined,
      fuel: veh ? veh.fuel : undefined,
      arrest: police.arrestProgress,
      fps: `${Math.round(G.fpsEMA)} fps`,
    });
    if (G.state === 'playing') updateCamera(dt);
    // minimap is only drawn while playing (HUD visible)
    if (G.state === 'playing') {
      const ms = mapState();
      ui.drawMinimap(ms);
      if (!$('map-panel').classList.contains('hidden')) { ui.setMapState(ms); ui.drawWorldMap(); }
    }
  }

  renderer.render(scene, camera);
  Input.endFrame();
}

// ---------------- resize ----------------
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
document.addEventListener('contextmenu', e => e.preventDefault());

// first gesture enables audio (menu buttons also init)
addEventListener('pointerdown', () => { AudioSys.init(); AudioSys.resume(); }, { passive: true });
addEventListener('keydown', () => { AudioSys.init(); AudioSys.resume(); });

// ---------------- go ----------------
boot().catch(err => {
  console.error('Boot failed:', err);
  ui.setLoading(100, 'Failed to start: ' + err.message);
});
