// ============================================================
// VESPER BAY — shared configuration, constants & helpers
// ============================================================

export const WORLD_SIZE = 1400;          // metres, square island
export const WORLD_HALF = WORLD_SIZE / 2;
export const LINES = [-500, -400, -300, -200, -100, 0, 100, 200, 300, 400, 500]; // road centre lines
export const ROAD_HALF = 7;              // half width of asphalt (14 m roads)
export const SIDEWALK_W = 3;
export const LANE_OFFSET = 2.3;          // traffic lane offset from road centre
export const SIDEWALK_OFFSET = ROAD_HALF + SIDEWALK_W / 2; // 8.5 m

// ---------- math helpers ----------
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function angleLerp(a, b, t) { return a + angleDiff(b, a) * t; }

// ---------- districts ----------
export function districtAt(x, z) {
  if (z > 430) return 'beach';
  if (z < -430) return 'mountains';
  if (x < -430 && z > -150 && z < 250) return 'port';
  if (x > 250 && z < -300) return 'airport';
  if (Math.abs(x) < 210 && z > -120 && z < 320) return 'downtown';
  if (x >= 210 && x < 430 && z > -120 && z < 320) return 'commercial';
  if (x < -210 && z >= -120 && z < 430) return 'residential';
  if (z < -120 && x > -430 && x <= 250) return 'industrial';
  if (x < -210 && z < -120) return 'suburb';
  if (x >= 210 && z >= 320) return 'commercial';
  return 'mixed';
}

// ---------- quality presets (target: 30–40 fps) ----------
export const QUALITY = {
  Low:    { pixelRatio: 0.75, shadow: 0,    groundTex: 1024, traffic: 16, peds: 18, rain: 500,  label: 'Low' },
  Medium: { pixelRatio: 1.0,  shadow: 1024, groundTex: 2048, traffic: 26, peds: 32, rain: 900,  label: 'Medium' },
  High:   { pixelRatio: 1.5,  shadow: 2048, groundTex: 2048, traffic: 38, peds: 52, rain: 1400, label: 'High' },
  Ultra:  { pixelRatio: 2.0,  shadow: 2048, groundTex: 4096, traffic: 46, peds: 68, rain: 1800, label: 'Ultra' },
};
export const DENSITY_COUNTS = { Low: 16, Medium: 26, High: 38, Ultra: 46 };
export const PED_COUNTS = { Low: 18, Medium: 32, High: 52, Ultra: 68 };

export const DEFAULT_SETTINGS = {
  quality: 'High',
  traffic: 'High',
  peds: 'High',
  weather: 'Auto',
  music: 0.5,
  sfx: 0.8,
  sensitivity: 1.0,
  invertY: false,
};

// ---------- vehicle catalogue (original fictional brands) ----------
export const VEHICLE_TYPES = {
  compact:  { name: 'Vesper Hatch S',  price: 2500,  topSpeed: 38, accel: 11, grip: 6.5, mass: 900,  len: 4.0, wid: 1.80, bodyH: 0.55, cabH: 0.50, wheelR: 0.32, colors: [0xd8d8d8, 0x3a6ea5, 0xc0392b, 0x2c3e50, 0x7d6608] },
  sedan:    { name: 'Vesper Saloon',   price: 4500,  topSpeed: 44, accel: 12, grip: 6.0, mass: 1200, len: 4.7, wid: 1.85, bodyH: 0.60, cabH: 0.50, wheelR: 0.33, colors: [0x8a8f98, 0x1f3a5f, 0x5d2a2a, 0x222222, 0x145a32] },
  sports:   { name: 'Kestrel GT',      price: 18000, topSpeed: 62, accel: 17, grip: 8.0, mass: 1150, len: 4.5, wid: 1.90, bodyH: 0.50, cabH: 0.42, wheelR: 0.34, colors: [0xd4a017, 0x8e44ad, 0x16a085, 0xe74c3c, 0x2e86c1] },
  supercar: { name: 'Aurelion V12',    price: 65000, topSpeed: 78, accel: 21, grip: 9.0, mass: 1250, len: 4.6, wid: 2.00, bodyH: 0.45, cabH: 0.38, wheelR: 0.35, colors: [0xf39c12, 0x2980b9, 0xecf0f1, 0x27ae60, 0x922b21] },
  suv:      { name: 'Borealis X5',     price: 9000,  topSpeed: 48, accel: 11, grip: 5.5, mass: 1900, len: 4.9, wid: 1.95, bodyH: 0.75, cabH: 0.60, wheelR: 0.38, colors: [0x4a4a4a, 0x7f8c8d, 0x1a5276, 0x6e2c00, 0x1e8449] },
  pickup:   { name: 'Frontier 4x4',    price: 6000,  topSpeed: 46, accel: 12, grip: 5.0, mass: 2100, len: 5.1, wid: 1.95, bodyH: 0.80, cabH: 0.55, wheelR: 0.40, colors: [0x922b21, 0x1e8449, 0x2e4053, 0xf0f0f0, 0xb7950b] },
  van:      { name: 'Meridian Van',    price: 5000,  topSpeed: 40, accel: 9,  grip: 4.5, mass: 2300, len: 5.2, wid: 2.00, bodyH: 1.10, cabH: 0.90, wheelR: 0.36, colors: [0xbdc3c7, 0x5d6d7e, 0x784212, 0x2c3e50] },
  taxi:     { name: 'City Cab',        price: 4000,  topSpeed: 44, accel: 12, grip: 6.0, mass: 1250, len: 4.7, wid: 1.85, bodyH: 0.60, cabH: 0.50, wheelR: 0.33, colors: [0xf1c40f] },
  police:   { name: 'VPD Interceptor', price: 0,     topSpeed: 58, accel: 16, grip: 7.5, mass: 1500, len: 4.8, wid: 1.90, bodyH: 0.60, cabH: 0.50, wheelR: 0.34, colors: [0x14161a] },
};

export const START_MONEY = 500;
