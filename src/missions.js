// ============================================================
// VESPER BAY — mission system (data-driven campaign)
// Original story: Rosa Delgado, Marco Reyes, dispatcher Vance,
// street racer Suki Lin, dealer Vince Krol.
// ============================================================
import * as THREE from 'three';
import { clamp, rand } from './config.js';
import { createPersonMesh, animatePerson } from './peds.js';

function L(name, text) { return { name, text }; }
function S(type, text, opts = {}) { return { type, text, ...opts }; }

export const MISSIONS = [
  {
    id: 'm1', title: 'Welcome to Vesper Bay', reward: 300,
    giver: { name: 'Rosa Delgado', loc: 'diner', offset: [7, 3], topColor: 0xe8dcc0, pantsColor: 0x5d4037 },
    briefing: [
      L('Rosa Delgado', "Well, look what the tide dragged in. You're the courier everyone's been whispering about."),
      L('Marco Reyes', "Kid's got a reputation from the mainland. Needs wheels, a roof, and maybe a little luck."),
      L('Rosa Delgado', "Take my spare hatchback out front, kid. Drive it to Marco's garage at Tuner Works. Try not to scratch it."),
    ],
    steps: [
      S('talk', 'Talk to Rosa at Rosa’s Diner'),
      S('goto', 'Drive Rosa’s car to Tuner Garage', { loc: 'garage', vehicle: true, radius: 14 }),
    ],
  },
  {
    id: 'm2', title: 'First Delivery', reward: 450,
    giver: { name: 'Marco Reyes', loc: 'garage', offset: [-8, 6], topColor: 0x922b21, pantsColor: 0x2e4053 },
    briefing: [
      L('Marco Reyes', "A crate at the port warehouse. Bring it to the 24H Mart downtown. Simple."),
      L('Marco Reyes', "Simple, Rosa keeps reminding me, is how good drivers end up retired. Keep it clean, kid."),
    ],
    steps: [
      S('talk', 'Talk to Marco at Tuner Garage'),
      S('goto', 'Collect the crate at the port warehouse', { loc: 'portPickup', vehicle: true, radius: 12 }),
      S('pickup', 'Pick up the crate', { loc: 'portPickup', vehicle: true, radius: 8 }),
      S('deliver', 'Deliver the crate to the 24H Mart', { loc: 'mart', vehicle: true, radius: 12 }),
    ],
  },
  {
    id: 'm3', title: 'Night Shift Cabbie', reward: 600,
    giver: { name: 'Dispatcher Vance', loc: 'plaza', offset: [10, -8], topColor: 0x2980b9, pantsColor: 0x222222 },
    briefing: [
      L('Dispatcher Vance', "Cab 12 lost a driver, you've got a pulse and a licence. Plaza fountain, fare waiting."),
      L('Dispatcher Vance', "Hospital on the east side. Smooth driving earns tips. Smooth."),
    ],
    steps: [
      S('talk', 'Talk to the dispatcher at the plaza'),
      S('taxiPickup', 'Pick up the fare at the fountain', { loc: 'plaza', vehicle: true, radius: 9 }),
      S('taxiDrop', 'Drop the fare at the hospital', { loc: 'hospital', vehicle: true, radius: 12 }),
    ],
  },
  {
    id: 'm4', title: 'Hot Wheels', reward: 1200,
    giver: { name: 'Marco Reyes', loc: 'garage', offset: [-8, 6], topColor: 0x922b21, pantsColor: 0x2e4053 },
    briefing: [
      L('Marco Reyes', "Change of plan. The crate's hot — manifest says otherwise, port authority already sniffing."),
      L('Marco Reyes', "Grab it, then run it to the old hangars at Vesper Bay Airport. Lose the heat or lose the payout, kid."),
    ],
    steps: [
      S('talk', 'Talk to Marco at Tuner Garage'),
      S('goto', 'Collect the crate at the port warehouse', { loc: 'portPickup', vehicle: true, radius: 12 }),
      S('pickup', 'Grab the crate — quickly', { loc: 'portPickup', vehicle: true, radius: 8, heat: 2 }),
      S('escape', 'Lose the VPD and reach the airport hangars', { loc: 'airport', vehicle: true, radius: 16 }),
    ],
  },
  {
    id: 'm5', title: 'Bayfront Time Trial', reward: 800,
    giver: { name: 'Suki Lin', loc: 'garage', offset: [9, -6], topColor: 0x8e44ad, pantsColor: 0x1b1b1b },
    briefing: [
      L('Suki Lin', "You drive like you owe the road money. Prove it: three checkpoints, 80 seconds, beach road to the marina."),
      L('Suki Lin', "Beat my time and the purse is yours. Scrape the car and I keep the purse for repairs."),
    ],
    steps: [
      S('talk', 'Talk to Suki at Tuner Garage'),
      S('goto', 'Checkpoint 1 — south beach road', { loc: 'diner', vehicle: true, radius: 14, timeLimit: 80 }),
      S('goto', 'Checkpoint 2 — downtown plaza', { loc: 'plaza', vehicle: true, radius: 14 }),
      S('goto', 'Checkpoint 3 — finish at the airport', { loc: 'airport', vehicle: true, radius: 16 }),
    ],
  },
  {
    id: 'm6', title: 'Hospital Run', reward: 700,
    giver: { name: 'Rosa Delgado', loc: 'diner', offset: [7, 3], topColor: 0xe8dcc0, pantsColor: 0x5d4037 },
    briefing: [
      L('Rosa Delgado', "My cousin took a fall off a ladder at the 24H Mart. He refuses an ambulance — pride, the fool."),
      L('Rosa Delgado', "Get him to the hospital in ninety seconds or less. Gentle, kid. Gentle and fast."),
    ],
    steps: [
      S('talk', 'Talk to Rosa at Rosa’s Diner'),
      S('taxiPickup', 'Pick up Rosa’s cousin at the 24H Mart', { loc: 'mart', vehicle: true, radius: 10, timeLimit: 90 }),
      S('taxiDrop', 'Deliver him to the hospital — gently', { loc: 'hospital', vehicle: true, radius: 12 }),
    ],
  },
  {
    id: 'm7', title: 'The Dry Run', reward: 5000,
    giver: { name: 'Vince Krol', loc: 'dealership', offset: [-10, 8], topColor: 0xf39c12, pantsColor: 0x14161a },
    briefing: [
      L('Vince Krol', "Kid, I sell cars. Occasionally the same car sells itself twice. Tonight's a collector piece — port crate, meet showroom floor."),
      L('Vince Krol', "Bring the port crate to my lot, then the Aurelion to the east hangars. VPD will be enthusiastic. Be more so."),
    ],
    steps: [
      S('talk', 'Talk to Vince at Vesper Motors'),
      S('goto', 'Collect the crate at the port warehouse', { loc: 'portPickup', vehicle: true, radius: 12 }),
      S('pickup', 'Load the crate', { loc: 'portPickup', vehicle: true, radius: 8 }),
      S('deliver', 'Deliver it to the Vesper Motors lot', { loc: 'dealership', vehicle: true, radius: 14, heat: 2 }),
      S('escape', 'Run the showroom car to the airport hangars', { loc: 'airport', vehicle: true, radius: 16, heat: 3 }),
    ],
  },
];

export class MissionSystem {
  constructor(scene, world, hooks) {
    this.scene = scene;
    this.world = world;
    this.hooks = hooks; // {notify, dialogue(lines,cb), addMoney, setHeat, objective(text,pos,title)}
    this.completed = new Set();
    this.currentIndex = -1;
    this.stepIndex = 0;
    this.active = false;
    this.timer = 0;
    this.failed = false;

    // beacon marker
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffb300, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 42, 20, 1, true), beaconMat);
    this.beacon.position.y = 21;
    this.beacon.visible = false;
    scene.add(this.beacon);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffb300, transparent: true, opacity: 0.85, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.2, 2.9, 32), ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.15;
    scene.add(this.ring);

    this.giverMesh = null;      // {mesh parts, group}
    this.giverPos = null;
    this.passengerMesh = null;
    this.passengerPhase = 'none'; // none | waiting | aboard
    this._updateGiverForNext();
  }

  locPos(key) {
    const v = this.world.locations[key] || this.world.locations.plaza;
    return { x: v.x, z: v.z };
  }

  currentMission() {
    return this.active ? MISSIONS[this.currentIndex] : null;
  }
  currentStep() {
    const m = this.currentMission();
    return m ? m.steps[this.stepIndex] : null;
  }
  nextAvailableIndex() {
    for (let i = 0; i < MISSIONS.length; i++) if (!this.completed.has(MISSIONS[i].id)) return i;
    return -1;
  }

  _clearGiver() {
    if (this.giverMesh) {
      this.scene.remove(this.giverMesh.group);
      for (const m of this.giverMesh.mats) m.dispose();
      this.giverMesh = null;
      this.giverPos = null;
    }
  }
  _spawnGiver(mission) {
    this._clearGiver();
    const base = this.locPos(mission.giver.loc);
    const [ox, oz] = mission.giver.offset || [6, 4];
    const x = base.x + ox, z = base.z + oz;
    const mesh = createPersonMesh({ topColor: mission.giver.topColor, pantsColor: mission.giver.pantsColor, skinColor: 0xe0b08a });
    mesh.group.position.set(x, 0, z);
    mesh.group.rotation.y = rand(Math.PI * 2);
    this.scene.add(mesh.group);
    this.giverMesh = mesh;
    this.giverPos = { x, z };
  }
  _removePassenger() {
    if (this.passengerMesh) {
      this.scene.remove(this.passengerMesh.group);
      for (const m of this.passengerMesh.mats) m.dispose();
      this.passengerMesh = null;
    }
    this.passengerPhase = 'none';
  }
  _spawnPassengerAt(step) {
    this._removePassenger();
    const base = this.locPos(step.loc);
    const mesh = createPersonMesh({ topColor: 0x16a085, pantsColor: 0x2c3e50, skinColor: 0xc6885a });
    mesh.group.position.set(base.x + 4, 0, base.z + 5);
    this.scene.add(mesh.group);
    this.passengerMesh = mesh;
    this.passengerPhase = 'waiting';
  }

  _updateGiverForNext() {
    const idx = this.active ? this.currentIndex : this.nextAvailableIndex();
    if (idx < 0) { this._clearGiver(); this.beacon.visible = false; this.ring.visible = false; return; }
    if (!this.active) {
      this._spawnGiver(MISSIONS[idx]);
      const p = this.giverPos;
      this.beacon.visible = true; this.ring.visible = true;
      this.beacon.position.set(p.x, 21, p.z);
      this.ring.position.set(p.x, 0.15, p.z);
    }
  }

  startMission(index) {
    if (index < 0 || index >= MISSIONS.length) return;
    const m = MISSIONS[index];
    this.currentIndex = index;
    this.stepIndex = 0;
    this.active = true;
    this.failed = false;
    this.timer = 0;
    this._removePassenger();
    this._spawnGiver(m);
    this.hooks.notify(m.title.toUpperCase(), 'New mission');
    this._announceStep();
  }

  _announceStep() {
    const step = this.currentStep();
    const m = this.currentMission();
    if (!step || !m) return;
    if (step.timeLimit) this.timer = step.timeLimit;
    if (step.type === 'taxiPickup') this._spawnPassengerAt(step);
    const target = this.getObjectivePos();
    this.hooks.objective(step.text, target, m.title);
    this._placeBeaconOnStep();
  }

  _placeBeaconOnStep() {
    const p = this.getObjectivePos();
    if (!p) { this.beacon.visible = false; this.ring.visible = false; return; }
    this.beacon.visible = true; this.ring.visible = true;
    this.beacon.position.set(p.x, 21, p.z);
    this.ring.position.set(p.x, 0.15, p.z);
  }

  getObjectivePos() {
    const step = this.currentStep();
    if (!step) {
      if (!this.active) {
        const idx = this.nextAvailableIndex();
        if (idx >= 0 && this.giverPos) return { ...this.giverPos };
      }
      return null;
    }
    if (step.type === 'talk') return this.giverPos ? { ...this.giverPos } : null;
    if (step.loc) return this.locPos(step.loc);
    return null;
  }

  getTalkTarget() {
    const step = this.currentStep();
    if (step && step.type === 'talk' && this.giverPos) {
      const m = this.currentMission();
      return { pos: this.giverPos, name: m.giver.name };
    }
    return null;
  }

  // Called by main when player presses E near the giver.
  handleTalk() {
    const step = this.currentStep();
    const m = this.currentMission();
    if (!step || step.type !== 'talk' || !m) return;
    this.hooks.dialogue(m.briefing, () => {
      this._advanceStep();
    });
  }

  _advanceStep() {
    const m = this.currentMission();
    if (!m) return;
    this.stepIndex++;
    if (this.stepIndex >= m.steps.length) {
      this._completeMission(m);
      return;
    }
    const step = this.currentStep();
    if (step.heat) {
      this.hooks.setHeat(step.heat);
      this.hooks.notify('POLICE ALERTED', 'VPD dispatch has your plate');
    }
    this._announceStep();
  }

  _completeMission(m) {
    this.completed.add(m.id);
    this.active = false;
    this._removePassenger();
    this.hooks.addMoney(m.reward, 'Mission complete');
    this.hooks.notify('MISSION COMPLETE', `${m.title} — $${m.reward}`);
    if (this.nextAvailableIndex() < 0) {
      this.hooks.notify('CHAPTER COMPLETE', 'Vesper Bay is yours now, courier.');
    }
    this.currentIndex = -1;
    this.stepIndex = 0;
    this._updateGiverForNext();
    if (!this.active && this.nextAvailableIndex() >= 0) {
      this.hooks.objective(`Visit ${MISSIONS[this.nextAvailableIndex()].giver.name} to continue`, this.giverPos, 'Free Roam');
    } else {
      this.hooks.objective('Free roam — explore Vesper Bay', null, 'Free Roam');
    }
    this.beacon.visible = this.nextAvailableIndex() >= 0;
    this.ring.visible = this.beacon.visible;
  }

  _failMission() {
    const m = this.currentMission();
    if (!m) return;
    this.hooks.notify('MISSION FAILED', m.title);
    this._removePassenger();
    this.active = false;
    this.stepIndex = 0;
    this.currentIndex = -1;
    this._updateGiverForNext();
    this.hooks.objective('Return to the mission giver to retry', this.giverPos, 'Free Roam');
  }

  update(dt, ctx) {
    const t = performance.now() / 1000;
    // giver idle animation / Passenger waiting animation
    if (this.giverMesh) {
      animatePerson(this.giverMesh, 0, dt);
      this.giverMesh.group.rotation.y += Math.sin(t * 0.6) * dt * 0.15;
    }
    if (this.passengerMesh && this.passengerPhase === 'waiting') {
      animatePerson(this.passengerMesh, 0, dt);
    }
    // beacon pulse
    if (this.beacon.visible) {
      const s = 1 + Math.sin(t * 3) * 0.12;
      this.ring.scale.set(s, s, 1);
      this.beacon.material.opacity = 0.22 + Math.sin(t * 3) * 0.08;
    }

    if (!this.active) return;
    const step = this.currentStep();
    if (!step) return;

    // timer
    if (step.timeLimit) {
      this.timer -= dt;
      if (this.timer <= 0) { this._failMission(); return; }
      this.hooks.objectiveTick?.(Math.ceil(this.timer));
    }

    if (step.type === 'talk') return;

    const target = this.getObjectivePos();
    if (!target) return;
    const radius = step.radius || 12;
    const d = Math.hypot(ctx.playerPos.x - target.x, ctx.playerPos.z - target.z);
    if (step.vehicle && !ctx.inVehicle) return;
    if (d > radius) return;

    if (step.type === 'taxiPickup') {
      if (Math.abs(ctx.speed) > 1.2) return; // must stop to pick up
      this.passengerPhase = 'aboard';
      if (this.passengerMesh) this.passengerMesh.group.visible = false;
      this.hooks.notify('PASSENGER ABOARD', 'Drive smoothly...');
      this._advanceStep();
      return;
    }
    if (step.type === 'taxiDrop') {
      if (Math.abs(ctx.speed) > 2) return;
      this._removePassenger();
      this.hooks.notify('FARE DELIVERED', 'Passenger tipped you');
      this._advanceStep();
      return;
    }
    if (step.type === 'pickup' && Math.abs(ctx.speed) > 6) return; // slow down to load
    // goto / deliver / pickup / escape
    if (step.heat && step.type !== 'escape') this.hooks.setHeat(step.heat);
    this._advanceStep();
  }

  // Distance (for HUD arrow) — main can compute itself from getObjectivePos.
  timeLeft() { return this.timer; }

  serialize() {
    return {
      completed: [...this.completed],
      currentIndex: this.active ? this.currentIndex : -1,
      stepIndex: this.stepIndex,
    };
  }
  deserialize(data) {
    if (!data) return;
    this.completed = new Set(data.completed || []);
    if (data.currentIndex >= 0 && data.currentIndex < MISSIONS.length) {
      this.startMission(data.currentIndex);
      // jump to saved step silently
      this.stepIndex = clamp(data.stepIndex || 0, 0, MISSIONS[data.currentIndex].steps.length - 1);
      const step = this.currentStep();
      if (step.type === 'taxiPickup') this._spawnPassengerAt(step);
      this._announceStep();
    } else {
      this._updateGiverForNext();
    }
  }
  dispose(scene) {
    this._clearGiver();
    this._removePassenger();
    scene.remove(this.beacon);
    scene.remove(this.ring);
  }
}
