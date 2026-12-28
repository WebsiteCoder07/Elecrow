// ============================================================
// VESPER BAY — traffic simulation: lane-graph driving AI,
// traffic lights, car-following, spawn/despawn around player.
// ============================================================
import * as THREE from 'three';
import { LINES, LANE_OFFSET, clamp, rand, pick, angleDiff } from './config.js';
import { Vehicle, steerToward } from './vehicles.js';

const CIVILIAN_TYPES = ['compact', 'sedan', 'suv', 'pickup', 'van', 'compact', 'sedan'];
const DIRS = [0, Math.PI, Math.PI / 2, -Math.PI / 2]; // +z, -z, +x, -x

function lanePoint(i, j, h) {
  const rx = Math.cos(h), rz = -Math.sin(h);
  return { x: LINES[i] + rx * LANE_OFFSET, z: LINES[j] + rz * LANE_OFFSET };
}
function nextIndices(i, j, h) {
  const N = LINES.length;
  if (h === 0) return j < N - 1 ? { i, j: j + 1 } : null;
  if (h === Math.PI) return j > 0 ? { i, j: j - 1 } : null;
  if (h === Math.PI / 2) return i < N - 1 ? { i: i + 1, j } : null;
  return i > 0 ? { i: i - 1, j } : null; // -PI/2
}
function axisOf(h) { return (h === 0 || h === Math.PI) ? 'NS' : 'EW'; }

class TrafficCar {
  constructor(scene) {
    const type = Math.random() < 0.12 ? 'taxi' : pick(CIVILIAN_TYPES);
    const color = pickColor(type);
    this.veh = new Vehicle(scene, type, color);
    this.state = 'parked';      // parked | ai | claimed
    this.i = 0; this.j = 0; this.h = 0;
    this.cruise = 10;
    this.target = { x: 0, z: 0 };
    this.claimTimer = 0;
  }
  spawnNear(world, playerPos) {
    const N = LINES.length;
    for (let tries = 0; tries < 20; tries++) {
      const i = Math.floor(rand(N)), j = Math.floor(rand(N));
      const h = pick(DIRS);
      const nxt = nextIndices(i, j, h);
      if (!nxt) continue;
      const start = lanePoint(i, j, h);
      const dx = start.x - playerPos.x, dz = start.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < 110 || d > 270) continue;
      this.i = nxt.i; this.j = nxt.j; this.h = h;
      this.target = lanePoint(nxt.i, nxt.j, h);
      this.veh.pos.set(start.x, 0, start.z);
      this.veh.heading = h;
      this.veh.speed = 0;
      this.veh.damage = 0;
      this.veh.fuel = 1;
      this.veh.engineOn = true;
      this.cruise = clamp(this.veh.spec.topSpeed * rand(0.4, 0.62), 7, 16);
      this.state = 'ai';
      this.veh.mesh.visible = true;
      return true;
    }
    return false;
  }
  park() {
    this.state = 'parked';
    this.veh.engineOn = false;
    this.veh.throttle = 0; this.veh.brake = 1; this.veh.steerInput = 0;
    this.veh.speed = 0;
    this.veh.mesh.visible = false;
  }
  arriveAtIntersection() {
    // choose next heading: straight / left / right (no U-turn unless boxed in)
    const options = [this.h, this.h + Math.PI / 2, this.h - Math.PI / 2].map(h => normHeading(h));
    const valid = options.filter(h => nextIndices(this.i, this.j, h) !== null);
    let nh;
    if (valid.length === 0) nh = normHeading(this.h + Math.PI);
    else nh = pick(valid);
    const nxt = nextIndices(this.i, this.j, nh);
    if (nxt) { this.i = nxt.i; this.j = nxt.j; this.h = nh; }
    else { this.h = normHeading(nh + Math.PI); const n2 = nextIndices(this.i, this.j, this.h); if (n2) { this.i = n2.i; this.j = n2.j; } }
    this.target = lanePoint(this.i, this.j, this.h);
  }
  update(dt, world, others) {
    const veh = this.veh;
    if (this.state !== 'ai') return;
    const dx = this.target.x - veh.pos.x, dz = this.target.z - veh.pos.z;
    const distToTarget = Math.hypot(dx, dz);
    if (distToTarget < 3.2) { this.arriveAtIntersection(); }
    const tx = this.target.x, tz = this.target.z;

    // desired speed
    let desired = this.cruise;
    const diff = Math.abs(angleDiff(Math.atan2(tx - veh.pos.x, tz - veh.pos.z), veh.heading));
    if (diff > 0.5) desired *= 0.55;
    else if (diff > 0.25) desired *= 0.8;

    // traffic light: stop before entering the intersection
    const light = world.getLight(axisOf(this.h));
    if (light === 'red' || (light === 'yellow' && distToTarget > 7)) {
      desired = Math.min(desired, clamp((distToTarget - 7.5) * 0.9, 0, desired));
    }

    // follow vehicle ahead (traffic, police, player car)
    const f = veh.forward(_f);
    for (const ov of others) {
      if (ov === veh) continue;
      const rx = ov.pos.x - veh.pos.x, rz = ov.pos.z - veh.pos.z;
      const along = rx * f.x + rz * f.z;
      if (along > 0 && along < 13) {
        const lat = Math.abs(rx * f.z - rz * f.x);
        if (lat < 1.9) {
          const gap = along - (veh.radius + ov.radius);
          desired = Math.min(desired, clamp(gap * 0.9, 0, this.cruise));
        }
      }
    }

    veh.steerInput = steerToward(veh, tx, tz);
    if (veh.speed < desired - 0.4) { veh.throttle = 1; veh.brake = 0; }
    else if (veh.speed > desired + 0.8) { veh.throttle = 0; veh.brake = 0.8; }
    else { veh.throttle = 0.25; veh.brake = 0; }
    if (desired <= 0.05 && veh.speed < 0.3) { veh.throttle = 0; veh.brake = 1; }
    veh.fuel = 1; // AI traffic doesn't manage fuel tanks
    veh.step(dt, world, world.weatherGrip);
    veh.updateVisuals(dt, performance.now() / 1000);
    if (world.nightFactor > 0.35 && !veh.lightsOn) veh.setLights(true);
  }
}

function normHeading(h) {
  while (h > Math.PI) h -= Math.PI * 2;
  while (h < -Math.PI) h += Math.PI * 2;
  return h;
}
function pickColor(type) {
  const spec = { compact: [0xd8d8d8, 0x3a6ea5, 0xc0392b, 0x2c3e50], sedan: [0x8a8f98, 0x1f3a5f, 0x5d2a2a, 0x222222], suv: [0x4a4a4a, 0x7f8c8d, 0x1a5276], pickup: [0x922b21, 0x1e8449, 0x2e4053], van: [0xbdc3c7, 0x5d6d7e], taxi: [0xf1c40f] }[type] || [0xcccccc];
  return pick(spec);
}
const _f = new THREE.Vector3();

export class TrafficSystem {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.cars = [];
    this.targetCount = 30;
    this.extraVehicles = [];   // police + player vehicles for car-following
    this._timer = 0;
  }
  setDensity(n) { this.targetCount = n; }
  get vehicles() { return this.cars.map(c => c.veh); }
  ensurePool() {
    while (this.cars.length < this.targetCount) {
      const c = new TrafficCar(this.scene);
      c.park();
      this.cars.push(c);
    }
    while (this.cars.length > this.targetCount) {
      // never dispose a car the player is currently driving
      let idx = -1;
      for (let i = this.cars.length - 1; i >= 0; i--) {
        if (this.cars[i].state !== 'claimed') { idx = i; break; }
      }
      if (idx < 0) break;
      const [c] = this.cars.splice(idx, 1);
      c.veh.dispose(this.scene);
    }
  }
  update(dt, playerPos) {
    this.ensurePool();
    const others = [...this.cars.map(c => c.veh).filter(v => v.mesh.visible), ...this.extraVehicles];
    for (const c of this.cars) {
      const veh = c.veh;
      if (c.state === 'claimed') {
        c.claimTimer -= dt;
        veh.updateVisuals(dt, performance.now() / 1000);
        continue;
      }
      if (c.state === 'parked') {
        if (veh.mesh.visible) veh.updateVisuals(dt, performance.now() / 1000);
        continue;
      }
      // AI car: despawn if too far
      const dx = veh.pos.x - playerPos.x, dz = veh.pos.z - playerPos.z;
      if (dx * dx + dz * dz > 340 * 340) {
        c.park();
        c.spawnNear(this.world, playerPos);
        continue;
      }
      c.update(dt, this.world, others);
    }
    // activate parked cars to reach density
    this._timer -= dt;
    if (this._timer <= 0) {
      this._timer = 0.4;
      const active = this.cars.filter(c => c.state === 'ai').length;
      if (active < this.targetCount) {
        const parked = this.cars.find(c => c.state === 'parked');
        if (parked) parked.spawnNear(this.world, playerPos);
      }
    }
  }
  claimVehicle(veh) {
    const rec = this.cars.find(c => c.veh === veh);
    if (rec) { rec.state = 'claimed'; rec.claimTimer = 5; veh.engineOn = true; }
    return rec ? true : false;
  }
  releaseVehicle(veh) {
    const rec = this.cars.find(c => c.veh === veh);
    if (rec) {
      rec.state = 'parked';
      veh.engineOn = false; veh.throttle = 0; veh.brake = 1; veh.speed = 0;
      // sync its route node so it can resume cleanly later on respawn teleport
      veh.mesh.visible = true;
    }
  }
  // vehicle-vehicle collision between AI cars and the player's car / police
  resolveCollisions(playerVehicle, onPlayerCrash) {
    const all = this.cars.map(c => c.veh).filter(v => v.mesh.visible);
    const targets = [];
    if (playerVehicle) targets.push(playerVehicle);
    for (const a of all) {
      for (const b of targets) {
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const rr = a.radius + b.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (rr - d) / 2;
          const nx = dx / d, nz = dz / d;
          a.pos.x -= nx * push; a.pos.z -= nz * push;
          b.pos.x += nx * push; b.pos.z += nz * push;
          const rel = Math.abs(b.speed - a.speed);
          if (rel > 3) {
            a.damage = clamp(a.damage + rel * 0.01, 0, 1);
            b.damage = clamp(b.damage + rel * 0.01, 0, 1);
            if (onPlayerCrash) onPlayerCrash(a, b, rel);
          }
          const avg = (a.speed + b.speed) / 2;
          a.speed = avg * 0.6; b.speed = avg * 0.6;
        }
      }
    }
  }
  dispose(scene) {
    for (const c of this.cars) c.veh.dispose(scene);
    this.cars.length = 0;
  }
}
