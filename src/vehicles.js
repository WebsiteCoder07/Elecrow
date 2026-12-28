// ============================================================
// VESPER BAY — vehicles: procedural meshes + arcade physics
// Original fictional vehicle designs built from primitives.
// ============================================================
import * as THREE from 'three';
import { VEHICLE_TYPES, clamp, lerp, angleDiff } from './config.js';

// ---------- shared assets ----------
const geoCache = {};
function boxGeo(w, h, d) {
  const k = `b${w}|${h}|${d}`;
  if (!geoCache[k]) geoCache[k] = new THREE.BoxGeometry(w, h, d);
  return geoCache[k];
}
function wheelGeo(r) {
  const k = `w${r}`;
  if (!geoCache[k]) geoCache[k] = new THREE.CylinderGeometry(r, r, 0.26, 14);
  return geoCache[k];
}
const MAT = {
  tire: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 }),
  hub: new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.35, metalness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x10161f, roughness: 0.18, metalness: 0.4 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.6 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.5 }),
};
let policeDecalTex = null, taxiSignTex = null;
function makeTextSpriteTex(text, w, h, fg, bg, fontPx) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.font = `bold ${fontPx}px Arial`;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function policeDecal() {
  if (!policeDecalTex) policeDecalTex = makeTextSpriteTex('POLICE', 256, 64, '#f5f7fa', '#14161a', 40);
  return policeDecalTex;
}
function taxiSign() {
  if (!taxiSignTex) taxiSignTex = makeTextSpriteTex('TAXI', 128, 48, '#14161a', '#f7e017', 30);
  return taxiSignTex;
}

let vehicleSeq = 0;

export class Vehicle {
  constructor(scene, type, color) {
    this.id = ++vehicleSeq;
    this.type = type;
    this.spec = VEHICLE_TYPES[type];
    this.color = color ?? this.spec.colors[0];
    this.heading = 0;
    this.speed = 0;             // m/s, signed
    this.throttle = 0;          // 0..1
    this.brake = 0;             // 0..1 (brake or reverse)
    this.handbrake = false;
    this.steerInput = 0;        // -1..1
    this.steerVis = 0;
    this.fuel = 1;              // 0..1
    this.damage = 0;            // 0..1
    this.lightsOn = false;
    this.engineOn = false;
    this.sirenOn = false;
    this.isPolice = type === 'police';
    this.isTaxi = type === 'taxi';
    this.lastImpact = 0;
    this.radius = Math.max(this.spec.wid, this.spec.len * 0.52) * 0.62;
    this._beams = null;
    this._roll = 0; this._pitch = 0;

    const { len, wid, bodyH, cabH, wheelR } = this.spec;
    const group = new THREE.Group();
    this.mesh = group;
    this.body = new THREE.Group();
    group.add(this.body);

    const paint = new THREE.MeshStandardMaterial({ color: this.color, roughness: 0.32, metalness: 0.45 });
    this.paintMat = paint;

    // lower body
    const bodyY = wheelR + bodyH / 2 - 0.06;
    const lower = new THREE.Mesh(boxGeo(wid, bodyH, len), paint);
    lower.position.y = bodyY;
    lower.castShadow = true; lower.receiveShadow = true;
    this.body.add(lower);
    // hood slope suggestion: thinner nose box
    const nose = new THREE.Mesh(boxGeo(wid * 0.96, bodyH * 0.45, len * 0.24), paint);
    nose.position.set(0, bodyY - bodyH * 0.16, len * 0.38);
    nose.castShadow = true;
    this.body.add(nose);

    // cabin / upper
    if (type === 'van') {
      const cab = new THREE.Mesh(boxGeo(wid * 0.98, cabH, len * 0.82), paint);
      cab.position.set(0, wheelR + bodyH + cabH / 2 - 0.12, -len * 0.04);
      cab.castShadow = true;
      this.body.add(cab);
      const shield = new THREE.Mesh(boxGeo(wid * 0.8, cabH * 0.55, 0.08), MAT.glass);
      shield.position.set(0, wheelR + bodyH + cabH * 0.42, len * 0.38);
      this.body.add(shield);
    } else if (type === 'pickup') {
      const cab = new THREE.Group();
      const cabGlass = new THREE.Mesh(boxGeo(wid * 0.92, cabH, len * 0.34), MAT.glass);
      cabGlass.position.set(0, cabH / 2, 0); cabGlass.castShadow = true;
      const cabRoof = new THREE.Mesh(boxGeo(wid * 0.94, 0.09, len * 0.36), paint);
      cabRoof.position.set(0, cabH + 0.03, 0);
      cab.add(cabGlass, cabRoof);
      cab.position.set(0, wheelR + bodyH - 0.1, len * 0.14);
      this.body.add(cab);
      // cargo bed walls
      const bedFloor = new THREE.Mesh(boxGeo(wid * 0.9, 0.1, len * 0.42), MAT.trim);
      bedFloor.position.set(0, wheelR + bodyH + 0.02, -len * 0.27);
      this.body.add(bedFloor);
      for (const sx of [-1, 1]) {
        const wall = new THREE.Mesh(boxGeo(0.09, 0.42, len * 0.42), paint);
        wall.position.set(sx * (wid * 0.45 - 0.04), wheelR + bodyH + 0.24, -len * 0.27);
        this.body.add(wall);
      }
    } else {
      const cabGlass = new THREE.Mesh(boxGeo(wid * 0.86, cabH, len * (type === 'sports' || type === 'supercar' ? 0.42 : 0.52)), MAT.glass);
      cabGlass.position.set(0, wheelR + bodyH + cabH / 2 - 0.14, type === 'sports' || type === 'supercar' ? -len * 0.06 : -len * 0.03);
      cabGlass.castShadow = true;
      this.body.add(cabGlass);
      const roof = new THREE.Mesh(boxGeo(wid * 0.8, 0.08, len * 0.34), paint);
      roof.position.set(0, wheelR + bodyH + cabH - 0.09, cabGlass.position.z);
      this.body.add(roof);
      if (type === 'supercar') {
        const spoiler = new THREE.Mesh(boxGeo(wid * 0.9, 0.07, 0.34), MAT.trim);
        spoiler.position.set(0, wheelR + bodyH + 0.34, -len * 0.47);
        this.body.add(spoiler);
        for (const sx of [-1, 1]) {
          const strut = new THREE.Mesh(boxGeo(0.07, 0.3, 0.07), MAT.trim);
          strut.position.set(sx * wid * 0.34, wheelR + bodyH + 0.18, -len * 0.47);
          this.body.add(strut);
        }
      }
    }

    // bumpers / grille
    const grille = new THREE.Mesh(boxGeo(wid * 0.62, bodyH * 0.3, 0.06), MAT.trim);
    grille.position.set(0, bodyY - bodyH * 0.12, len / 2 + 0.02);
    this.body.add(grille);
    const plateF = new THREE.Mesh(boxGeo(0.52, 0.14, 0.03), MAT.plate);
    plateF.position.set(0, bodyY - bodyH * 0.36, len / 2 + 0.03);
    this.body.add(plateF);

    // lights
    this.headlightMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, emissive: new THREE.Color(0xfff3cf), emissiveIntensity: 0 });
    this.taillightMat = new THREE.MeshStandardMaterial({ color: 0x5a1010, emissive: new THREE.Color(0xff2222), emissiveIntensity: 0.25 });
    for (const sx of [-1, 1]) {
      const hl = new THREE.Mesh(boxGeo(wid * 0.2, bodyH * 0.22, 0.05), this.headlightMat);
      hl.position.set(sx * wid * 0.33, bodyY + bodyH * 0.1, len / 2 + 0.02);
      this.body.add(hl);
      const tl = new THREE.Mesh(boxGeo(wid * 0.2, bodyH * 0.18, 0.05), this.taillightMat);
      tl.position.set(sx * wid * 0.34, bodyY + bodyH * 0.08, -len / 2 - 0.02);
      this.body.add(tl);
    }

    // wheels
    this.wheels = [];
    this.steerPivots = [];
    const wb = len * 0.32;
    const wg = wheelGeo(wheelR);
    for (const [sx, sz, front] of [[-1, 1, true], [1, 1, true], [-1, -1, false], [1, -1, false]]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (wid / 2 - 0.06), wheelR, sz * wb);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(wg, MAT.tire);
      tire.rotation.z = Math.PI / 2;
      const hub = new THREE.Mesh(wg, MAT.hub);
      hub.rotation.z = Math.PI / 2;
      hub.scale.set(0.55, 1.06, 0.55);
      spin.add(tire, hub);
      pivot.add(spin);
      this.body.add(pivot);
      this.wheels.push(spin);
      if (front) this.steerPivots.push(pivot);
    }

    // police extras
    if (this.isPolice) {
      const decalMat = new THREE.MeshBasicMaterial({ map: policeDecal() });
      for (const sx of [-1, 1]) {
        const d = new THREE.Mesh(boxGeo(0.03, 0.42, 1.7), decalMat);
        d.position.set(sx * (wid / 2 + 0.01), bodyY, len * 0.02);
        this.body.add(d);
      }
      const barBase = new THREE.Mesh(boxGeo(0.5, 0.09, 1.1), MAT.trim);
      barBase.position.set(0, wheelR + bodyH + cabH - 0.02, -len * 0.03);
      this.body.add(barBase);
      this.sirenRedMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: new THREE.Color(0xff1a1a), emissiveIntensity: 0 });
      this.sirenBlueMat = new THREE.MeshStandardMaterial({ color: 0x000055, emissive: new THREE.Color(0x2244ff), emissiveIntensity: 0 });
      const red = new THREE.Mesh(boxGeo(0.44, 0.16, 0.5), this.sirenRedMat);
      red.position.set(-0.28, wheelR + bodyH + cabH + 0.1, -len * 0.03);
      const blue = new THREE.Mesh(boxGeo(0.44, 0.16, 0.5), this.sirenBlueMat);
      blue.position.set(0.28, wheelR + bodyH + cabH + 0.1, -len * 0.03);
      this.body.add(red, blue);
      // push bar
      const push = new THREE.Mesh(boxGeo(wid * 0.7, 0.34, 0.08), MAT.trim);
      push.position.set(0, bodyY - bodyH * 0.18, len / 2 + 0.16);
      this.body.add(push);
    }
    if (this.isTaxi) {
      const signMat = new THREE.MeshBasicMaterial({ map: taxiSign() });
      const s = new THREE.Mesh(boxGeo(0.3, 0.22, 0.85), signMat);
      s.position.set(0, wheelR + bodyH + cabH + 0.06, -len * 0.03);
      this.body.add(s);
    }

    group.traverse(o => { if (o.isMesh) o.matrixAutoUpdate = true; });
    scene.add(group);
  }

  get pos() { return this.mesh.position; }
  forward(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }
  right(out = new THREE.Vector3()) {
    return out.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
  }
  get speedKmh() { return Math.abs(this.speed) * 3.6; }

  setLights(on) {
    this.lightsOn = on;
    this.headlightMat.emissiveIntensity = on ? 2.4 : 0;
    this.taillightMat.emissiveIntensity = on ? 1.1 : 0.25;
  }

  // Real spotlight beams — only fitted to the player's current car to save perf.
  attachBeams() {
    if (this._beams) return;
    const { wid, wheelR, bodyH, len } = this.spec;
    const beams = [];
    for (const sx of [-1, 1]) {
      const sp = new THREE.SpotLight(0xffe9bd, 0, 55, 0.42, 0.55, 1.2);
      sp.position.set(sx * wid * 0.33, wheelR + bodyH + 0.1, len / 2);
      const tgt = new THREE.Object3D();
      tgt.position.set(sx * wid * 0.5, 0, len / 2 + 26);
      this.body.add(tgt);
      sp.target = tgt;
      this.body.add(sp);
      beams.push(sp);
    }
    this._beams = beams;
    this._syncBeams();
  }
  detachBeams() {
    if (!this._beams) return;
    for (const b of this._beams) {
      this.body.remove(b); this.body.remove(b.target);
    }
    this._beams = null;
  }
  _syncBeams() {
    if (!this._beams) return;
    const on = this.lightsOn && this.engineOn;
    for (const b of this._beams) b.intensity = on ? 260 : 0;
  }

  // ---------- physics ----------
  step(dt, world, gripMul = 1) {
    this.lastImpact = 0;
    const spec = this.spec;
    const damagedPower = 1 - this.damage * 0.45;
    const topSpeed = spec.topSpeed * (1 - this.damage * 0.25);

    let throttle = this.engineOn ? this.throttle : 0;
    if (this.fuel <= 0) throttle = 0;

    // engine / drag
    if (this.speed >= 0) {
      const eff = spec.accel * throttle * (1 - clamp(this.speed / Math.max(topSpeed, 1), 0, 1) * 0.82) * damagedPower;
      this.speed += eff * dt;
    } else {
      // rolling backward: throttle brakes
      this.speed += spec.accel * 0.8 * throttle * dt;
    }
    // brake / reverse
    if (this.brake > 0) {
      if (this.speed > 0.4) {
        this.speed -= 15 * this.brake * dt * (0.75 + 0.25 * gripContribution(spec));
        if (this.speed < 0) this.speed = 0;
      } else {
        this.speed -= spec.accel * 0.55 * this.brake * dt;
        if (this.speed < -11) this.speed = -11;
      }
    }
    // drag & rolling resistance
    this.speed -= this.speed * 0.22 * dt;
    if (throttle <= 0 && this.brake <= 0) {
      const dec = 1.6 * dt * Math.sign(this.speed);
      if (Math.abs(this.speed) <= Math.abs(dec)) this.speed = 0; else this.speed -= dec;
    }
    if (this.handbrake) {
      const dec = 9 * dt * Math.sign(this.speed);
      if (Math.abs(this.speed) <= Math.abs(dec)) this.speed = 0; else this.speed -= dec;
    }
    this.speed = clamp(this.speed, -11, topSpeed + 6);

    // steering (bicycle-ish)
    const speedAbs = Math.abs(this.speed);
    const maxSteer = 0.62 / (1 + speedAbs * 0.05);
    this.steerVis = lerp(this.steerVis, this.steerInput * maxSteer, clamp(dt * 9, 0, 1));
    if (speedAbs > 0.05) {
      const wheelbase = Math.max(1.6, spec.len * 0.62);
      const gripFactor = (0.55 + (spec.grip / 9) * 0.6) * gripMul;
      let yaw = (this.speed / wheelbase) * Math.tan(this.steerVis) * dt * gripFactor * (this.handbrake ? 1.55 : 1);
      this.heading += yaw;
    }

    // integrate position
    const f = this.forward(_v1);
    this.pos.x += f.x * this.speed * dt;
    this.pos.z += f.z * this.speed * dt;

    // building collision (two-point: front & rear axles)
    const r = this.spec.wid * 0.55;
    const wb = this.spec.len * 0.32;
    let hit = false;
    for (const s of [wb, -wb]) {
      _v2.set(this.pos.x + f.x * s, 0, this.pos.z + f.z * s);
      if (world.collideCircle(_v2, r)) {
        hit = true;
        // pull vehicle centre towards the corrected axle point
        this.pos.x += (_v2.x - (this.pos.x + f.x * s));
        this.pos.z += (_v2.z - (this.pos.z + f.z * s));
      }
    }
    if (hit) {
      const impact = Math.abs(this.speed);
      if (impact > 2) {
        this.lastImpact = impact;
        this.damage = clamp(this.damage + impact * 0.011, 0, 1);
      }
      this.speed *= 0.22;
    }
    world.clampToWorld(this.pos, 2);

    // fuel
    if (this.engineOn) {
      this.fuel -= dt * (0.0009 + Math.abs(throttle) * 0.0032 + speedAbs * 0.0001);
      if (this.fuel < 0) this.fuel = 0;
    }

    this._syncBeams();
  }

  updateVisuals(dt, t) {
    const spec = this.spec;
    this.mesh.rotation.y = this.heading;
    // wheel spin + steer
    const spinRate = this.speed / Math.max(0.2, spec.wheelR);
    for (const w of this.wheels) w.rotation.x += spinRate * dt;
    for (const p of this.steerPivots) p.rotation.y = this.steerVis;

    // body roll / pitch (visual only)
    const targetRoll = clamp(-this.steerVis * this.speed * 0.012, -0.09, 0.09);
    const targetPitch = clamp((this._lastThrottle ?? 0) * 0.02 - this.brake * 0.03, -0.045, 0.045);
    this._lastThrottle = this.throttle;
    this._roll = lerp(this._roll, targetRoll, clamp(dt * 6, 0, 1));
    this._pitch = lerp(this._pitch, targetPitch, clamp(dt * 6, 0, 1));
    this.body.rotation.z = this._roll;
    this.body.rotation.x = this._pitch;
    this.body.position.y = Math.sin(t * 31 + this.id * 7) * 0.004 * clamp(Math.abs(this.speed) / 20, 0, 1);

    // brake lights
    if (this.taillightMat) {
      this.taillightMat.emissiveIntensity = this.lightsOn ? 1.1 : 0.25;
      if (this.brake > 0.1) this.taillightMat.emissiveIntensity = 3.2;
    }
    // damage visuals: dull paint
    if (this.damage > 0.02) {
      this.paintMat.roughness = 0.32 + this.damage * 0.45;
    }
    // siren lightbar flash
    if (this.isPolice) {
      const on = this.sirenOn;
      const phase = Math.floor(t * 5) % 2 === 0;
      this.sirenRedMat.emissiveIntensity = on && phase ? 4.5 : on ? 0.25 : 0;
      this.sirenBlueMat.emissiveIntensity = on && !phase ? 4.5 : on ? 0.25 : 0;
    }
  }

  dispose(scene) {
    this.detachBeams();
    scene.remove(this.mesh);
    this.paintMat.dispose();
    this.headlightMat.dispose();
    this.taillightMat.dispose();
    if (this.sirenRedMat) { this.sirenRedMat.dispose(); this.sirenBlueMat.dispose(); }
  }
}

function gripContribution(spec) { return clamp(spec.grip / 9, 0.6, 1); }

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

// Pure-pursuit steering toward a world point. Returns steer in [-1,1].
export function steerToward(veh, tx, tz) {
  const dx = tx - veh.pos.x, dz = tz - veh.pos.z;
  const desired = Math.atan2(dx, dz);
  const diff = angleDiff(desired, veh.heading);
  return clamp(diff * 2.1, -1, 1);
}
// Signed angle between vehicle heading and direction to a point.
export function headingTo(veh, tx, tz) {
  return Math.atan2(tx - veh.pos.x, tz - veh.pos.z);
}
