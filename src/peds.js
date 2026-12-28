// ============================================================
// VESPER BAY — pedestrians: procedural people, sidewalk network,
// flee behaviour, vehicle avoidance, hit reactions.
// ============================================================
import * as THREE from 'three';
import { LINES, SIDEWALK_OFFSET, clamp, lerp, rand, pick, angleLerp } from './config.js';

const SKIN = [0xf2c9a0, 0xe0b08a, 0xc6885a, 0x9a5f3c, 0x6e4226, 0xf7d7b5];
const CLOTHES = [0xc0392b, 0x2980b9, 0x27ae60, 0xf39c12, 0x8e44ad, 0x16a085, 0xdfe6e9, 0x2c3e50, 0xe67e22, 0x7d6608, 0x935116, 0x1a5276];
const PANTS = [0x2e4053, 0x1b1b1b, 0x5d4037, 0x283747, 0x6e5100, 0x4a235a];

let personSeq = 0;

// Build a low-poly articulated person facing +z. Returns refs for animation.
export function createPersonMesh({ topColor, pantsColor, skinColor, scale = 1, police = false } = {}) {
  const g = new THREE.Group();
  const topMat = new THREE.MeshStandardMaterial({ color: police ? 0x1c2f5e : topColor, roughness: 0.85 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: police ? 0x141c33 : pantsColor, roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.7 });

  const legL = new THREE.Group(), legR = new THREE.Group();
  const legGeo = new THREE.BoxGeometry(0.16, 0.78, 0.18);
  const legLMesh = new THREE.Mesh(legGeo, pantsMat); legLMesh.position.y = -0.39;
  const legRMesh = new THREE.Mesh(legGeo, pantsMat); legRMesh.position.y = -0.39;
  legL.add(legLMesh); legR.add(legRMesh);
  legL.position.set(-0.11, 0.82, 0); legR.position.set(0.11, 0.82, 0);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.62, 0.24), topMat);
  torso.position.y = 1.13;

  const armL = new THREE.Group(), armR = new THREE.Group();
  const armGeo = new THREE.BoxGeometry(0.12, 0.62, 0.14);
  const armLM = new THREE.Mesh(armGeo, topMat); armLM.position.y = -0.28;
  const armRM = new THREE.Mesh(armGeo, topMat); armRM.position.y = -0.28;
  const handGeo = new THREE.BoxGeometry(0.11, 0.12, 0.12);
  const handL = new THREE.Mesh(handGeo, skinMat); handL.position.y = -0.62;
  const handR = new THREE.Mesh(handGeo, skinMat); handR.position.y = -0.62;
  armL.add(armLM, handL); armR.add(armRM, handR);
  armL.position.set(-0.29, 1.38, 0); armR.position.set(0.29, 1.38, 0);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.26), skinMat);
  head.position.y = 1.62;
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.28), new THREE.MeshStandardMaterial({ color: pick([0x2b2b2b, 0x4a3220, 0x7d7668, 0x191919, 0x8a6d3b]), roughness: 1 }));
  hair.position.y = 1.78;

  g.add(legL, legR, torso, armL, armR, head, hair);
  if (police) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.3), new THREE.MeshStandardMaterial({ color: 0x141c33, roughness: 0.8 }));
    cap.position.y = 1.8;
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.03), new THREE.MeshStandardMaterial({ color: 0xffd54a, metalness: 0.8, roughness: 0.3 }));
    badge.position.set(0.13, 1.28, 0.13);
    g.add(cap, badge);
  }
  g.scale.setScalar(scale);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  return { group: g, legL, legR, armL, armR, head, torso, phase: rand(10), mats: [topMat, pantsMat, skinMat] };
}

// Animate limbs for a walking/running/idle person. speedNorm 0..1 (0 idle, 1 run)
export function animatePerson(p, speedNorm, dt) {
  p.phase += dt * (3.2 + speedNorm * 7.5) * (speedNorm > 0.02 ? 1 : 0);
  const amp = 0.15 + speedNorm * 0.75;
  const s = Math.sin(p.phase);
  p.legL.rotation.x = s * amp * (speedNorm > 0.02 ? 1 : 0) + (speedNorm <= 0.02 ? 0.04 : 0);
  p.legR.rotation.x = -s * amp * (speedNorm > 0.02 ? 1 : 0) + (speedNorm <= 0.02 ? -0.04 : 0);
  p.armL.rotation.x = -s * amp * 0.8 * (speedNorm > 0.02 ? 1 : 0);
  p.armR.rotation.x = s * amp * 0.8 * (speedNorm > 0.02 ? 1 : 0);
  if (speedNorm > 0.85) { p.armL.rotation.x *= 1.5; p.armR.rotation.x *= 1.5; }
  p.group.position.y += 0; // y handled by caller (ground)
  p.torso.position.y = 1.13 + Math.abs(Math.cos(p.phase)) * 0.045 * (speedNorm > 0.02 ? 1 : speedNorm);
  p.head.position.y = 1.62 + Math.abs(Math.cos(p.phase)) * 0.05 * (speedNorm > 0.02 ? 1 : 0);
}

// ---------- sidewalk network helpers ----------
// Corner nodes at every intersection: index by [i][j][sx+1][sz+1] flattened.
function cornerPos(i, j, sx, sz) {
  return { x: LINES[i] + sx * SIDEWALK_OFFSET, z: LINES[j] + sz * SIDEWALK_OFFSET };
}
function nearestCorner(x, z) {
  let bi = 0, bj = 0, bd = 1e9;
  for (let i = 0; i < LINES.length; i++) for (let j = 0; j < LINES.length; j++) {
    const dx = x - LINES[i], dz = z - LINES[j];
    const d = dx * dx + dz * dz;
    if (d < bd) { bd = d; bi = i; bj = j; }
  }
  const sx = x >= LINES[bi] ? 1 : -1, sz = z >= LINES[bj] ? 1 : -1;
  return { i: bi, j: bj, sx, sz };
}

class Ped {
  constructor(scene) {
    this.id = ++personSeq;
    this.mesh = createPersonMesh({
      topColor: pick(CLOTHES), pantsColor: pick(PANTS), skinColor: pick(SKIN), scale: rand(0.94, 1.05),
    });
    this.group = this.mesh.group;
    this.pos = this.group.position;
    this.heading = 0;
    this.speed = 0;
    this.state = 'walk';       // walk | flee | idle | down
    this.target = null;        // {x,z} network target
    this.node = null;          // current corner node {i,j,sx,sz}
    this.fleeFrom = null;
    this.fleeTimer = 0;
    this.downTimer = 0;
    this.walkSpeed = rand(1.1, 1.6);
    this.runSpeed = rand(3.4, 4.6);
    this.active = false;
    this.isOfficer = false;
    scene.add(this.group);
  }
  placeAtNode(node) {
    this.node = { ...node };
    const p = cornerPos(node.i, node.j, node.sx, node.sz);
    this.pos.set(p.x + rand(-0.8, 0.8), 0, p.z + rand(-0.8, 0.8));
    this.pickNext();
  }
  pickNext() {
    const n = this.node;
    if (!n) return;
    const opts = [];
    const N = LINES.length;
    if (n.i > 0) opts.push({ i: n.i - 1, j: n.j, sx: n.sx, sz: n.sz });
    if (n.i < N - 1) opts.push({ i: n.i + 1, j: n.j, sx: n.sx, sz: n.sz });
    if (n.j > 0) opts.push({ i: n.i, j: n.j - 1, sx: n.sx, sz: n.sz });
    if (n.j < N - 1) opts.push({ i: n.i, j: n.j + 1, sx: n.sx, sz: n.sz });
    opts.push({ i: n.i, j: n.j, sx: -n.sx, sz: n.sz });   // cross vertical road
    opts.push({ i: n.i, j: n.j, sx: n.sx, sz: -n.sz });   // cross horizontal road
    // avoid immediate backtrack
    const next = pick(opts);
    this.node = next;
    this.target = cornerPos(next.i, next.j, next.sx, next.sz);
  }
  flee(fromX, fromZ, dur = 3.5) {
    if (this.state === 'down') return;
    this.state = 'flee';
    this.fleeFrom = { x: fromX, z: fromZ };
    this.fleeTimer = dur;
  }
  knockDown() {
    this.state = 'down';
    this.downTimer = rand(6, 10);
    this.speed = 0;
  }
  update(dt, world, vehicles) {
    let moveSpeed = 0;
    if (this.state === 'down') {
      this.downTimer -= dt;
      this.group.rotation.x = lerp(this.group.rotation.x, -Math.PI / 2 + 0.12, clamp(dt * 6, 0, 1));
      this.group.position.y = 0.25;
      if (this.downTimer <= 0) {
        this.state = 'walk';
        this.group.rotation.x = 0;
        this.group.position.y = 0;
        const n = nearestCorner(this.pos.x, this.pos.z);
        this.placeAtNode(n);
      }
      animatePerson(this.mesh, 0, dt);
      return;
    }

    if (this.state === 'flee' && this.fleeTimer > 0) {
      this.fleeTimer -= dt;
      const dx = this.pos.x - this.fleeFrom.x, dz = this.pos.z - this.fleeFrom.z;
      const len = Math.hypot(dx, dz) || 1;
      const want = Math.atan2(dx / len, dz / len);
      this.heading = angleLerp(this.heading, want, clamp(dt * 7, 0, 1));
      moveSpeed = this.runSpeed;
      if (this.fleeTimer <= 0) {
        this.state = 'walk';
        const n = nearestCorner(this.pos.x, this.pos.z);
        // if inside a building footprint after fleeing, snap out to nearest corner
        if (world.pointInBuilding(this.pos.x, this.pos.z)) this.placeAtNode(n);
        else { this.node = n; this.pickNext(); }
      }
    } else if (this.target) {
      const dx = this.target.x - this.pos.x, dz = this.target.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.9) {
        this.pickNext();
      } else {
        const want = Math.atan2(dx, dz);
        this.heading = angleLerp(this.heading, want, clamp(dt * 5, 0, 1));
        moveSpeed = this.walkSpeed;
      }
    }

    // vehicle avoidance: fast vehicle close in front -> sidestep/flee
    if (this.state === 'walk' && vehicles) {
      for (const v of vehicles) {
        const dx = v.pos.x - this.pos.x, dz = v.pos.z - this.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 49 && Math.abs(v.speed) > 7) {
          this.flee(v.pos.x, v.pos.z, 1.6);
          break;
        }
      }
    }

    if (moveSpeed > 0) {
      this.pos.x += Math.sin(this.heading) * moveSpeed * dt;
      this.pos.z += Math.cos(this.heading) * moveSpeed * dt;
      world.collideCircle(this.pos, 0.45);
      world.clampToWorld(this.pos, 1);
      this.speed = moveSpeed;
    } else {
      this.speed = 0;
    }
    this.group.rotation.y = this.heading;
    const norm = this.state === 'flee' ? 1 : (moveSpeed > 0 ? 0.45 : 0);
    animatePerson(this.mesh, norm, dt);
    // slight lean when running
    this.group.rotation.x = lerp(this.group.rotation.x, this.state === 'flee' ? 0.22 : 0, clamp(dt * 5, 0, 1));
  }
  dispose(scene) {
    scene.remove(this.group);
    for (const m of this.mesh.mats) m.dispose();
  }
}

export class PedSystem {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.peds = [];
    this.targetCount = 40;
    this._spawnTimer = 0;
  }
  setDensity(n) { this.targetCount = n; }
  // playerRef: {pos, speed} used for spawn ring + flee triggers
  update(dt, playerPos, vehicles) {
    // grow / shrink pool toward density
    while (this.peds.length < this.targetCount) {
      const p = new Ped(this.scene);
      this.peds.push(p);
      this._spawnNear(p, playerPos);
    }
    while (this.peds.length > this.targetCount) {
      const p = this.peds.pop();
      p.dispose(this.scene);
    }
    for (const p of this.peds) {
      if (!p.active) {
        // retry spawning occasionally so failed placements don't lose peds
        if (Math.random() < 0.03) this._spawnNear(p, playerPos);
        continue;
      }
      // despawn far peds (teleport-spawn near player instead)
      const dx = p.pos.x - playerPos.x, dz = p.pos.z - playerPos.z;
      if (dx * dx + dz * dz > 210 * 210) {
        this._spawnNear(p, playerPos);
        continue;
      }
      p.update(dt, this.world, vehicles);
    }
  }
  _spawnNear(p, playerPos) {
    for (let tries = 0; tries < 12; tries++) {
      const a = rand(Math.PI * 2), d = rand(45, 130);
      const x = playerPos.x + Math.cos(a) * d, z = playerPos.z + Math.sin(a) * d;
      if (Math.abs(x) > 560 || Math.abs(z) > 560) continue;
      if (this.world.pointInBuilding(x, z)) continue;
      const n = nearestCorner(x, z);
      const c = cornerPos(n.i, n.j, n.sx, n.sz);
      if (this.world.pointInBuilding(c.x, c.z)) continue;
      p.placeAtNode(n);
      p.active = true;
      p.state = 'walk';
      p.group.rotation.set(0, p.heading, 0);
      p.group.visible = true;
      return;
    }
    p.active = false;
    p.group.visible = false;
  }
  // Alerts nearby peds to flee from a point (gunshot-like bang, chase, crash).
  alertFlee(x, z, radius = 45) {
    for (const p of this.peds) {
      if (!p.active) continue;
      const dx = p.pos.x - x, dz = p.pos.z - z;
      if (dx * dx + dz * dz < radius * radius) p.flee(x, z, rand(2.5, 5));
    }
  }
  // Called by vehicle collision code: returns true if a ped was hit.
  checkVehicleHits(vehicles, onHit) {
    for (const v of vehicles) {
      if (Math.abs(v.speed) < 2.5) continue;
      const vr = v.radius + 0.5;
      for (const p of this.peds) {
        if (!p.active || p.state === 'down') continue;
        const dx = p.pos.x - v.pos.x, dz = p.pos.z - v.pos.z;
        if (dx * dx + dz * dz < vr * vr) {
          p.knockDown();
          if (onHit) onHit(p, v);
        }
      }
    }
  }
  nearestPed(x, z, maxDist = 3) {
    let best = null, bd = maxDist * maxDist;
    for (const p of this.peds) {
      if (!p.active || p.state === 'down') continue;
      const dx = p.pos.x - x, dz = p.pos.z - z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  dispose(scene) {
    for (const p of this.peds) p.dispose(scene);
    this.peds.length = 0;
  }
}
