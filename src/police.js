// ============================================================
// VESPER BAY — police & wanted system
// 5-star wanted ladder driven by heat, dispatch awareness based on
// last-known position, patrol / respond / pursue / search states,
// on-foot officers, and an arrest (busted) meter.
// ============================================================
import * as THREE from 'three';
import { LINES, clamp, rand, pick, angleLerp } from './config.js';
import { Vehicle, steerToward } from './vehicles.js';
import { createPersonMesh, animatePerson } from './peds.js';

const CRIME_HEAT = {
  hitVehicle: 0.9,      // reckless collision
  hardImpact: 0.5,      // hitting walls/objects hard while witnessed
  carjack: 1.3,         // taking an occupied car
  hitPed: 2.0,          // running someone down
  mission: 1.0,         // generic scripted heat
};

function hasLineOfSight(world, x1, z1, x2, z2) {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  const steps = Math.floor(dist / 5);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    if (world.pointInBuilding(x1 + (x2 - x1) * t, z1 + (z2 - z1) * t)) return false;
  }
  return true;
}

class PoliceCarUnit {
  constructor(scene) {
    this.veh = new Vehicle(scene, 'police', 0x14161a);
    this.veh.engineOn = true;
    this.state = 'patrol';    // patrol | respond | pursue | search
    this.target = { x: 0, z: 0 };
    this.searchIdx = 0;
    this.active = false;
    this.veh.mesh.visible = false;
  }
  place(world, x, z, heading) {
    this.veh.pos.set(x, 0, z);
    this.veh.heading = heading;
    this.veh.speed = 0;
    this.veh.damage = 0;
    this.veh.fuel = 1;
    this.veh.mesh.visible = true;
    this.active = true;
  }
  randomRoadPointNear(world, cx, cz, minD, maxD) {
    for (let t = 0; t < 16; t++) {
      const a = rand(Math.PI * 2), d = rand(minD, maxD);
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (Math.abs(x) > 545 || Math.abs(z) > 545) continue;
      if (world.pointInBuilding(x, z)) continue;
      return { x, z };
    }
    return { x: cx, z: cz };
  }
  driveTo(dt, world, tx, tz, cruiseSpeed) {
    const veh = this.veh;
    const dx = tx - veh.pos.x, dz = tz - veh.pos.z;
    const dist = Math.hypot(dx, dz);
    let desired = cruiseSpeed;
    if (dist < 26) desired = Math.min(desired, clamp(dist * 0.55, 2.5, cruiseSpeed));
    veh.steerInput = steerToward(veh, tx, tz);

    // simple unstuck: if wedged against geometry, reverse out briefly
    if (this._unstuckT > 0) {
      this._unstuckT -= dt;
      veh.throttle = 0; veh.brake = 1; veh.steerInput = -veh.steerInput;
    } else {
      if (Math.abs(veh.speed) < 1 && desired > 4 && dist > 8) {
        this._stuckT = (this._stuckT || 0) + dt;
        if (this._stuckT > 2) { this._unstuckT = 0.9; this._stuckT = 0; }
      } else {
        this._stuckT = 0;
      }
      if (veh.speed < desired - 0.5) { veh.throttle = 1; veh.brake = 0; }
      else if (veh.speed > desired + 1) { veh.throttle = 0; veh.brake = 0.85; }
      else { veh.throttle = 0.3; veh.brake = 0; }
    }
    veh.fuel = 1; // police units don't run dry mid-pursuit
    veh.step(dt, world, world.weatherGrip);
    return dist;
  }
}

class OfficerUnit {
  constructor(scene) {
    this.mesh = createPersonMesh({ police: true, scale: rand(0.98, 1.04) });
    this.group = this.mesh.group;
    this.pos = this.group.position;
    this.heading = 0;
    this.active = false;
    this.group.visible = false;
    scene.add(this.group);
  }
  place(world, x, z) {
    this.pos.set(x, 0, z);
    world.collideCircle(this.pos, 0.5);
    this.heading = rand(Math.PI * 2);
    this.active = true;
    this.group.visible = true;
    this.group.rotation.set(0, this.heading, 0);
  }
  update(dt, world, tx, tz, runSpeed = 4.6) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz);
    this.heading = angleLerp(this.heading, want, clamp(dt * 6, 0, 1));
    if (dist > 1.4) {
      this.pos.x += Math.sin(this.heading) * runSpeed * dt;
      this.pos.z += Math.cos(this.heading) * runSpeed * dt;
      world.collideCircle(this.pos, 0.45);
      world.clampToWorld(this.pos, 1);
    }
    this.group.rotation.y = this.heading;
    animatePerson(this.mesh, dist > 1.4 ? 1 : 0.25, dt);
    return dist;
  }
  dispose(scene) {
    scene.remove(this.group);
    for (const m of this.mesh.mats) m.dispose();
  }
}

export class PoliceSystem {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.heat = 0;                 // 0..5+
    this.lastKnown = null;         // {x,z}
    this.seenTimer = 99;           // seconds since last sighting
    this.searchTimer = 0;
    this.arrestProgress = 0;       // 0..1
    this.carsPool = [];
    this.officersPool = [];
    this.crimeCooldown = {};
    this._spawnTimer = 0;
    // ambient patrol car (always around, even at wanted 0)
    this.patrolCar = new PoliceCarUnit(scene);
    this.patrolCar.state = 'patrol';
  }

  get wanted() {
    if (this.heat < 0.75) return 0;
    return clamp(Math.ceil(this.heat - 0.25), 1, 5);
  }

  reportCrime(kind, x, z, witnessed = true) {
    const base = CRIME_HEAT[kind] ?? 0.5;
    const now = performance.now() / 1000;
    // small per-kind cooldown so one crash doesn't machine-gun heat
    if (this.crimeCooldown[kind] && now - this.crimeCooldown[kind] < 2.5) return;
    this.crimeCooldown[kind] = now;
    const mul = witnessed ? 1 : 0.45;
    this.heat = clamp(this.heat + base * mul, 0, 5.6);
    this.lastKnown = { x, z };
    if (witnessed) this.seenTimer = 0;
  }

  clearHeat() {
    this.heat = 0;
    this.lastKnown = null;
    this.seenTimer = 99;
    this.arrestProgress = 0;
  }

  setWantedExact(level) {
    this.heat = level <= 0 ? 0 : level + 0.4;
  }

  // ctx: {playerPos, inVehicle, playerSpeed}
  update(dt, ctx, peds) {
    const world = this.world;
    const playerPos = ctx.playerPos;
    this.seenTimer += dt;
    const wanted = this.wanted;

    // ---- sighting check (any nearby unit with LOS refreshes last known) ----
    let spotted = false;
    const sightRange = ctx.inVehicle ? 115 : 75;
    const checkSpot = (ux, uz) => {
      const d = Math.hypot(playerPos.x - ux, playerPos.z - uz);
      if (d < sightRange && hasLineOfSight(world, ux, uz, playerPos.x, playerPos.z)) return true;
      return false;
    };
    if (wanted > 0) {
      for (const u of this.carsPool) if (u.active && u.veh.mesh.visible && checkSpot(u.veh.pos.x, u.veh.pos.z)) spotted = true;
      for (const o of this.officersPool) if (o.active && checkSpot(o.pos.x, o.pos.z)) spotted = true;
    }
    if (spotted) {
      this.lastKnown = { x: playerPos.x, z: playerPos.z };
      this.seenTimer = 0;
      this.searchTimer = 0;
    }

    // ---- heat decay / search resolution ----
    if (wanted > 0 && this.seenTimer > 5) {
      this.searchTimer += dt;
      const searchDuration = 10 + wanted * 3;
      if (this.searchTimer > searchDuration) {
        this.heat = Math.max(0, this.heat - dt * 0.22);
        this.searchTimer = searchDuration * 0.6; // keep searching a bit between drops
        if (this.heat < 0.75) { this.clearHeat(); }
      }
    } else if (wanted === 0) {
      this.searchTimer = 0;
    }

    // ---- unit management ----
    const desiredCars = wanted === 0 ? 0 : clamp(1 + wanted, 1, 6);
    const desiredOfficers = wanted >= 2 ? clamp(wanted - 1, 1, 4) : 0;
    this._ensureUnits(desiredCars, desiredOfficers, ctx);
    this._spawnTimer -= dt;

    const tNow = performance.now() / 1000;

    // ---- patrol car (ambient) ----
    {
      const u = this.patrolCar;
      if (!u.active) {
        const p = u.randomRoadPointNear(world, playerPos.x, playerPos.z, 90, 200);
        u.place(world, p.x, p.z, rand(Math.PI * 2));
        u.target = u.randomRoadPointNear(world, p.x, p.z, 120, 260);
      }
      const d = u.driveTo(dt, world, u.target.x, u.target.z, 9);
      u.veh.sirenOn = wanted > 0 && this.seenTimer < 6;
      u.veh.setLights(wanted > 0 || world.nightFactor > 0.35);
      u.veh.updateVisuals(dt, tNow);
      if (d < 7) u.target = u.randomRoadPointNear(world, playerPos.x, playerPos.z, 100, 240);
      const far = Math.hypot(u.veh.pos.x - playerPos.x, u.veh.pos.z - playerPos.z);
      if (far > 330) {
        const p = u.randomRoadPointNear(world, playerPos.x, playerPos.z, 100, 200);
        u.veh.pos.set(p.x, 0, p.z);
        u.target = u.randomRoadPointNear(world, p.x, p.z, 120, 260);
      }
    }

    // ---- active cars ----
    for (const u of this.carsPool) {
      if (!u.active) continue;
      let tx = u.target.x, tz = u.target.z, cruise = 13;
      if (wanted > 0 && this.lastKnown) {
        if (this.seenTimer < 5) {
          // pursue: aim at player with lead based on speed
          u.state = 'pursue';
          const lead = 0.35;
          tx = playerPos.x + (ctx.playerVel ? ctx.playerVel.x * lead : 0);
          tz = playerPos.z + (ctx.playerVel ? ctx.playerVel.z * lead : 0);
          cruise = 21 + wanted;
        } else {
          u.state = 'search';
          const pts = this._searchPoints(u);
          tx = pts.x; tz = pts.z;
          cruise = 14;
        }
      } else {
        u.state = 'patrol';
        if (Math.hypot(tx - u.veh.pos.x, tz - u.veh.pos.z) < 7) {
          const p = u.randomRoadPointNear(world, playerPos.x, playerPos.z, 90, 220);
          u.target = p; tx = p.x; tz = p.z;
        }
        cruise = 10;
      }
      u.driveTo(dt, world, tx, tz, cruise);
      u.veh.sirenOn = wanted > 0 && (u.state === 'pursue' || this.seenTimer < 8);
      u.veh.setLights(true);
      u.veh.updateVisuals(dt, tNow);
      const far = Math.hypot(u.veh.pos.x - playerPos.x, u.veh.pos.z - playerPos.z);
      if (far > 360) { u.active = false; u.veh.mesh.visible = false; u.veh.sirenOn = false; }
    }

    // ---- officers ----
    let arresting = false;
    for (const o of this.officersPool) {
      if (!o.active) continue;
      let tx = playerPos.x, tz = playerPos.z;
      if (this.seenTimer > 5 && this.lastKnown) { tx = this.lastKnown.x; tz = this.lastKnown.z; }
      const dist = o.update(dt, world, tx, tz, ctx.inVehicle ? 4.4 : 5.0);
      if (ctx.inVehicle) {
        if (Math.abs(ctx.playerSpeed) < 1.6 && dist < (ctx.playerVehicle ? ctx.playerVehicle.radius + 2.2 : 4)) arresting = true;
      } else if (dist < 2.3) arresting = true;
      const far = Math.hypot(o.pos.x - playerPos.x, o.pos.z - playerPos.z);
      if (far > 300 && this.seenTimer > 5) { o.active = false; o.group.visible = false; }
    }
    // police car pinning a stopped player car also builds arrest pressure
    if (ctx.inVehicle && Math.abs(ctx.playerSpeed) < 1.6) {
      for (const u of this.carsPool) {
        if (!u.active) continue;
        const d = Math.hypot(u.veh.pos.x - ctx.playerVehicle.pos.x, u.veh.pos.z - ctx.playerVehicle.pos.z);
        if (d < (ctx.playerVehicle.radius + u.veh.radius + 1.5)) { arresting = true; break; }
      }
    }

    if (wanted > 0 && arresting) this.arrestProgress = clamp(this.arrestProgress + dt / 2.2, 0, 1);
    else this.arrestProgress = clamp(this.arrestProgress - dt * 0.3, 0, 1);
  }

  _searchPoints(u) {
    // Sweep a few points around the last known position. Only advance to
    // the next point when reached (or after a timeout) to avoid jitter.
    const lk = this.lastKnown;
    const now = performance.now() / 1000;
    const reached = u._sp && Math.hypot(u.veh.pos.x - u._sp.x, u.veh.pos.z - u._sp.z) < 7;
    const expired = !u._sp || now - (u._spT || 0) > 6;
    if (!u._sp || reached || expired) {
      u.searchIdx = (u.searchIdx + 1) % 6;
      const ang = u.searchIdx * (Math.PI * 2 / 6);
      const r = 12 + u.searchIdx * 5;
      let x = lk.x + Math.cos(ang) * r, z = lk.z + Math.sin(ang) * r;
      if (this.world.pointInBuilding(x, z)) { x = lk.x; z = lk.z; }
      u._sp = { x, z };
      u._spT = now;
    }
    return u._sp;
  }

  _ensureUnits(desiredCars, desiredOfficers, ctx) {
    const world = this.world;
    const playerPos = ctx.playerPos;
    while (this.carsPool.length < desiredCars) this.carsPool.push(new PoliceCarUnit(this.scene));
    while (this.officersPool.length < desiredOfficers) this.officersPool.push(new OfficerUnit(this.scene));

    const activeCars = this.carsPool.filter(u => u.active).length;
    if (activeCars < desiredCars && this._spawnTimer <= 0 && this.lastKnown) {
      const unit = this.carsPool.find(u => !u.active);
      if (unit) {
        const anchor = this.lastKnown;
        for (let tries = 0; tries < 14; tries++) {
          const a = rand(Math.PI * 2), d = rand(70, 150);
          const x = anchor.x + Math.cos(a) * d, z = anchor.z + Math.sin(a) * d;
          if (Math.abs(x) > 550 || Math.abs(z) > 550) continue;
          if (world.pointInBuilding(x, z)) continue;
          if (Math.hypot(x - playerPos.x, z - playerPos.z) < 45) continue;
          unit.place(world, x, z, Math.atan2(playerPos.x - x, playerPos.z - z));
          unit.target = { x: anchor.x, z: anchor.z };
          this._spawnTimer = 1.2;
          break;
        }
      }
    }
    if (desiredCars === 0) {
      for (const u of this.carsPool) if (u.active && Math.hypot(u.veh.pos.x - playerPos.x, u.veh.pos.z - playerPos.z) > 120) { u.active = false; u.veh.mesh.visible = false; u.veh.sirenOn = false; }
    }

    const activeOff = this.officersPool.filter(o => o.active).length;
    if (activeOff < desiredOfficers && this._spawnTimer <= 0 && this.lastKnown) {
      const off = this.officersPool.find(o => !o.active);
      if (off) {
        for (let tries = 0; tries < 12; tries++) {
          const a = rand(Math.PI * 2), d = rand(35, 80);
          const x = playerPos.x + Math.cos(a) * d, z = playerPos.z + Math.sin(a) * d;
          if (Math.abs(x) > 550 || Math.abs(z) > 550) continue;
          if (world.pointInBuilding(x, z)) continue;
          off.place(world, x, z);
          this._spawnTimer = Math.max(this._spawnTimer, 0.8);
          break;
        }
      }
    }
    if (desiredOfficers === 0) {
      for (const o of this.officersPool) { o.active = false; o.group.visible = false; }
    }
  }

  // For audio: 0..1 siren intensity based on nearest active siren unit.
  sirenIntensity(playerPos) {
    let best = 1e9;
    const consider = (x, z, on) => { if (on) best = Math.min(best, Math.hypot(x - playerPos.x, z - playerPos.z)); };
    consider(this.patrolCar.veh.pos.x, this.patrolCar.veh.pos.z, this.patrolCar.veh.sirenOn);
    for (const u of this.carsPool) if (u.active) consider(u.veh.pos.x, u.veh.pos.z, u.veh.sirenOn);
    if (best === 1e9) return 0;
    return clamp(1 - best / 130, 0, 1);
  }

  getBlips() {
    const out = [];
    if (this.patrolCar.veh.mesh.visible) out.push({ x: this.patrolCar.veh.pos.x, z: this.patrolCar.veh.pos.z, type: 'car', patrol: true });
    for (const u of this.carsPool) if (u.active && u.veh.mesh.visible) out.push({ x: u.veh.pos.x, z: u.veh.pos.z, type: 'car' });
    for (const o of this.officersPool) if (o.active && o.group.visible) out.push({ x: o.pos.x, z: o.pos.z, type: 'foot' });
    return out;
  }

  get allVehicles() {
    const out = [this.patrolCar.veh];
    for (const u of this.carsPool) if (u.active) out.push(u.veh);
    return out;
  }

  dispose(scene) {
    this.patrolCar.veh.dispose(scene);
    for (const u of this.carsPool) u.veh.dispose(scene);
    for (const o of this.officersPool) o.dispose(scene);
    this.carsPool.length = 0; this.officersPool.length = 0;
  }
}
