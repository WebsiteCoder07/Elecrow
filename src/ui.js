// ============================================================
// VESPER BAY — UI manager: menus, HUD, minimap, world map,
// dialogue box, shops, missions panel, settings.
// ============================================================
import { LINES, clamp } from './config.js';

const $ = id => document.getElementById(id);
const fmtMoney = n => '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export class UIManager {
  constructor() {
    this.h = {}; // handlers assigned by main.js
    this._notifyTimer = null;
    this._lastStars = -1;
    this._settingsReturn = 'menu';
    this._dialogue = null; // {lines, index, onDone}
    this._objectiveTitle = '';
    this._objectiveText = '';
    this._objectiveTimer = null;
    this._mapState = null;
    this._shopBuy = null;
    this._buildStaticMap();
    this._bind();
  }

  // ---------------- static map prerender ----------------
  _buildStaticMap() {
    const S = 700;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const x = c.getContext('2d');
    x.fillStyle = '#14405c'; x.fillRect(0, 0, S, S);
    x.fillStyle = '#5d6b58';
    x.beginPath();
    for (let i = 0; i <= 80; i++) {
      const a = (i / 80) * Math.PI * 2;
      const r = 640 * (1 + 0.05 * Math.sin(3 * a + 1.3) + 0.035 * Math.sin(7 * a + 0.5) + 0.02 * Math.sin(13 * a));
      const px = (Math.cos(a) * r + 700) / 1400 * S;
      const pz = (40 + Math.sin(a) * r + 700) / 1400 * S;
      if (i === 0) x.moveTo(px, pz); else x.lineTo(px, pz);
    }
    x.closePath(); x.fill();
    // beach tint south
    x.fillStyle = 'rgba(194,178,128,0.55)';
    x.fillRect(0, (330 + 700) / 1400 * S, S, S);
    // roads
    x.strokeStyle = '#2c3034';
    x.lineWidth = 7;
    x.beginPath();
    for (const L of LINES) {
      const p = (L + 700) / 1400 * S;
      x.moveTo(p, 0); x.lineTo(p, S);
      x.moveTo(0, p); x.lineTo(S, p);
    }
    x.stroke();
    x.strokeStyle = 'rgba(255,255,255,0.25)';
    x.lineWidth = 1;
    x.beginPath();
    for (const L of LINES) {
      const p = (L + 700) / 1400 * S;
      x.moveTo(p, 0); x.lineTo(p, S);
      x.moveTo(0, p); x.lineTo(S, p);
    }
    x.stroke();
    this._staticMap = c;
  }

  _bind() {
    const click = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', () => { this.h.onClickSound?.(); fn(); }); };
    click('btn-new', () => this.h.onNewGame?.());
    click('btn-continue', () => this.h.onContinue?.());
    click('btn-settings', () => { this._settingsReturn = 'menu'; this.showOnly('settings-panel'); });
    click('btn-controls', () => this.showOnly('controls-panel'));
    click('btn-credits', () => this.showOnly('credits-panel'));
    click('btn-settings-back', () => this._backFromSettings());
    click('btn-controls-back', () => this.showOnly('menu'));
    click('btn-credits-back', () => this.showOnly('menu'));
    click('btn-resume', () => this.h.onResume?.());
    click('btn-map', () => { this.hideAllPanels(); $('map-panel').classList.remove('hidden'); this.drawWorldMap(); this.h.onMapOpen?.(); });
    click('btn-missions', () => { this.hideAllPanels(); $('missions-panel').classList.remove('hidden'); this.h.onMissionsOpen?.(); });
    click('btn-pause-settings', () => { this._settingsReturn = 'pause'; this.showOnly('settings-panel'); });
    click('btn-save', () => this.h.onSave?.());
    click('btn-mainmenu', () => this.h.onMainMenu?.());
    click('btn-map-back', () => this.h.onMapClose?.());
    click('btn-missions-back', () => this.h.onPanelBack?.());
    click('btn-shop-close', () => this.h.onShopClose?.());
    click('btn-reset-save', () => this.h.onEraseSave?.());

    // settings live-apply
    for (const id of ['set-quality', 'set-traffic', 'set-peds', 'set-weather', 'set-music', 'set-sfx', 'set-sens', 'set-invert']) {
      const el = $(id);
      if (el) el.addEventListener('change', () => this.h.onSettings?.(this.readSettings()));
      if (el && el.type === 'range') el.addEventListener('input', () => this.h.onSettings?.(this.readSettings()));
    }

    // world map click = set waypoint
    const wm = $('worldmap');
    if (wm) wm.addEventListener('click', e => {
      const r = wm.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
      const wx = px * 1400 - 700, wz = py * 1400 - 700;
      this.h.onWaypoint?.({ x: clamp(wx, -650, 650), z: clamp(wz, -650, 650) });
      this.drawWorldMap();
    });

    // dialogue click to advance
    const dlg = $('dialogue');
    if (dlg) dlg.addEventListener('click', () => this.advanceDialogue());
  }

  _backFromSettings() {
    if (this._settingsReturn === 'pause') { this.showOnly('pause'); }
    else this.showOnly('menu');
  }

  // ---------------- screens ----------------
  showOnly(id) {
    for (const s of ['menu', 'settings-panel', 'controls-panel', 'credits-panel', 'pause', 'map-panel', 'missions-panel']) {
      $(s).classList.toggle('hidden', s !== id);
    }
  }
  hideAllPanels() {
    for (const s of ['menu', 'settings-panel', 'controls-panel', 'credits-panel', 'pause', 'map-panel', 'missions-panel', 'shop-panel']) {
      $(s).classList.add('hidden');
    }
  }
  setLoading(pct, text) {
    $('loading-fill').style.width = pct + '%';
    if (text) $('loading-text').textContent = text;
  }
  hideLoading() { $('loading').classList.add('hidden'); }
  showMenu(hasSave) {
    this.hideAllPanels();
    this.hideEndOverlays();
    $('hud').classList.add('hidden');
    $('menu').classList.remove('hidden');
    $('btn-continue').disabled = !hasSave;
  }
  showGameUI() {
    this.hideAllPanels();
    this.hideEndOverlays();
    $('menu').classList.add('hidden');
    $('hud').classList.remove('hidden');
  }
  openPause() { this.hideAllPanels(); $('pause').classList.remove('hidden'); }
  closePause() { $('pause').classList.add('hidden'); $('settings-panel').classList.add('hidden'); $('map-panel').classList.add('hidden'); $('missions-panel').classList.add('hidden'); }

  showBusted(sub) { $('busted-sub').textContent = sub || ''; $('overlay-busted').classList.remove('hidden'); }
  showWasted(sub) { $('wasted-sub').textContent = sub || ''; $('overlay-wasted').classList.remove('hidden'); }
  hideEndOverlays() {
    $('overlay-busted').classList.add('hidden');
    $('overlay-wasted').classList.add('hidden');
  }

  // ---------------- settings ----------------
  readSettings() {
    return {
      quality: $('set-quality').value,
      traffic: $('set-traffic').value,
      peds: $('set-peds').value,
      weather: $('set-weather').value,
      music: $('set-music').value / 100,
      sfx: $('set-sfx').value / 100,
      sensitivity: $('set-sens').value / 100,
      invertY: $('set-invert').checked,
    };
  }
  applySettings(s) {
    if (!s) return;
    const set = (id, v) => { const el = $(id); if (el) el.value = v; };
    set('set-quality', s.quality || 'High');
    set('set-traffic', s.traffic || 'High');
    set('set-peds', s.peds || 'High');
    set('set-weather', s.weather || 'Auto');
    set('set-music', Math.round((s.music ?? 0.5) * 100));
    set('set-sfx', Math.round((s.sfx ?? 0.8) * 100));
    set('set-sens', Math.round((s.sensitivity ?? 1) * 100));
    $('set-invert').checked = !!s.invertY;
  }

  // ---------------- HUD ----------------
  updateHUD(s) {
    if (s.money !== undefined) $('money').textContent = fmtMoney(s.money);
    if (s.clock !== undefined) $('clock').textContent = s.clock;
    if (s.wanted !== undefined && s.wanted !== this._lastStars) {
      this._lastStars = s.wanted;
      let html = '';
      for (let i = 0; i < 5; i++) html += `<span class="${i < s.wanted ? '' : 'off'}">★</span>`;
      $('stars').innerHTML = html;
    }
    if (s.health !== undefined) $('health-fill').style.width = clamp(s.health, 0, 100) + '%';
    if (s.inVehicle !== undefined) {
      $('speedo').classList.toggle('hidden', !s.inVehicle);
      $('crosshair').classList.toggle('hidden', s.inVehicle);
    }
    if (s.speedKmh !== undefined) $('speed-val').innerHTML = `${Math.round(s.speedKmh)} <small>km/h</small>`;
    if (s.gear !== undefined) $('gear').textContent = s.gear;
    if (s.fuel !== undefined) $('fuel-fill').style.width = clamp(s.fuel * 100, 0, 100) + '%';
    if (s.vehName !== undefined) $('veh-name').textContent = s.vehName;
    if (s.fps !== undefined) $('fps').textContent = s.fps;
    if (s.arrest !== undefined) {
      const show = s.arrest > 0.02;
      $('busted-meter').classList.toggle('hidden', !show);
      if (show) $('busted-fill').style.width = (s.arrest * 100) + '%';
    }
  }
  flashDamage(intensity = 1) {
    const el = $('damage-vignette');
    el.style.transition = 'none';
    el.style.opacity = 0.85 * clamp(intensity, 0, 1);
    requestAnimationFrame(() => {
      el.style.transition = 'opacity .5s';
      el.style.opacity = 0;
    });
  }

  setObjective(title, text, pos) {
    this._objectiveTimer = null;
    this._objectiveTitle = title || '';
    this._objectiveText = text || '';
    this._objectivePos = pos || null;
    const box = $('objective');
    if (!text) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    $('obj-title').textContent = title || 'Objective';
    $('obj-text').textContent = this._objectiveText + (this._objectiveTimer ? `  (${this._objectiveTimer}s)` : '');
  }
  objectiveTick(secondsLeft) {
    this._objectiveTimer = secondsLeft;
    if (this._objectiveText) {
      $('obj-text').textContent = this._objectiveText + `  (${secondsLeft}s)`;
    }
  }

  notify(title, sub) {
    const n = $('notify');
    n.querySelector('.n-title').textContent = title || '';
    n.querySelector('.n-sub').textContent = sub || '';
    n.style.opacity = 1;
    clearTimeout(this._notifyTimer);
    this._notifyTimer = setTimeout(() => { n.style.opacity = 0; }, 2800);
  }

  setPrompt(html) {
    const p = $('prompt');
    if (!html) { p.classList.add('hidden'); return; }
    p.innerHTML = html;
    p.classList.remove('hidden');
  }

  // ---------------- dialogue ----------------
  showDialogue(lines, onDone) {
    this._dialogue = { lines, index: 0, onDone };
    $('dialogue').classList.remove('hidden');
    this._renderDialogueLine();
  }
  _renderDialogueLine() {
    const d = this._dialogue;
    if (!d) return;
    const line = d.lines[d.index];
    $('dlg-name').textContent = line.name;
    $('dlg-text').textContent = line.text;
    $('dlg-hint').textContent = d.index < d.lines.length - 1 ? '[E] Continue' : '[E] Close';
  }
  advanceDialogue() {
    const d = this._dialogue;
    if (!d) return false;
    d.index++;
    if (d.index >= d.lines.length) {
      this._dialogue = null;
      $('dialogue').classList.add('hidden');
      d.onDone?.();
      return true;
    }
    this._renderDialogueLine();
    return true;
  }
  get dialogueActive() { return !!this._dialogue; }
  hideDialogue() {
    this._dialogue = null;
    $('dialogue').classList.add('hidden');
  }

  // ---------------- minimap ----------------
  drawMinimap(state) {
    // state: {playerPos{x,z}, heading, objectivePos, waypoint, blips:[{x,z,type}], pois:[{x,z,color}], t}
    const cv = $('minimap');
    const x = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const range = 330; // metres visible radius-ish
    const scale = W / (range * 2);
    const cx = W / 2, cy = H / 2;
    // world -> minimap
    const mx = wx => cx + (wx - state.playerPos.x) * scale;
    const mz = wz => cy + (wz - state.playerPos.z) * scale;

    x.fillStyle = '#0d2233';
    x.fillRect(0, 0, W, H);
    // static map portion
    const srcSize = range * 2 / 1400 * 700;
    const srcX = (state.playerPos.x + 700) / 1400 * 700 - srcSize / 2;
    const srcY = (state.playerPos.z + 700) / 1400 * 700 - srcSize / 2;
    // clip source rect to the static map, offset dest proportionally (no distortion at edges)
    {
      const sx0 = Math.max(0, srcX), sy0 = Math.max(0, srcY);
      const sx1 = Math.min(700, srcX + srcSize), sy1 = Math.min(700, srcY + srcSize);
      const dx0 = (sx0 - srcX) / srcSize * W, dy0 = (sy0 - srcY) / srcSize * H;
      const dw = (sx1 - sx0) / srcSize * W, dh = (sy1 - sy0) / srcSize * H;
      if (dw > 0 && dh > 0) x.drawImage(this._staticMap, sx0, sy0, sx1 - sx0, sy1 - sy0, dx0, dy0, dw, dh);
    }

    // POI dots
    if (state.pois) for (const p of state.pois) {
      const px = mx(p.x), pz = mz(p.z);
      if (px < -10 || px > W + 10 || pz < -10 || pz > H + 10) continue;
      x.fillStyle = p.color;
      x.beginPath(); x.arc(px, pz, 2.5, 0, 7); x.fill();
    }
    // police blips (flash)
    const flash = Math.floor((state.t || 0) * 2.5) % 2 === 0;
    if (state.blips) for (const b of state.blips) {
      const px = mx(b.x), pz = mz(b.z);
      if (px < -8 || px > W + 8 || pz < -8 || pz > H + 8) continue;
      if (b.type === 'car') {
        x.fillStyle = flash ? '#ff4040' : '#4060ff';
        x.fillRect(px - 3, pz - 3, 6, 6);
      } else {
        x.fillStyle = '#7aa2ff';
        x.beginPath(); x.arc(px, pz, 2.2, 0, 7); x.fill();
      }
    }
    // waypoint (cyan X)
    const blip = (p, color, diamond) => {
      if (!p) return;
      let px = mx(p.x), pz = mz(p.z);
      // clamp to edge with margin
      px = clamp(px, 8, W - 8); pz = clamp(pz, 8, H - 8);
      x.fillStyle = color;
      if (diamond) {
        x.save(); x.translate(px, pz); x.rotate(Math.PI / 4);
        x.fillRect(-4, -4, 8, 8); x.restore();
      } else {
        x.beginPath(); x.arc(px, pz, 4, 0, 7); x.fill();
      }
    };
    if (state.waypoint) {
      const p = state.waypoint;
      x.strokeStyle = '#35c4ff'; x.lineWidth = 2;
      const px = clamp(mx(p.x), 8, W - 8), pz = clamp(mz(p.z), 8, H - 8);
      x.beginPath();
      x.moveTo(px - 5, pz - 5); x.lineTo(px + 5, pz + 5);
      x.moveTo(px + 5, pz - 5); x.lineTo(px - 5, pz + 5);
      x.stroke();
    }
    blip(state.objectivePos, '#ffb300', true);
    // player arrow
    x.save();
    x.translate(cx, cy);
    x.rotate(Math.PI - (state.heading || 0));
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.moveTo(0, -7); x.lineTo(5, 6); x.lineTo(-5, 6); x.closePath();
    x.fill();
    x.restore();
    // north label
    x.fillStyle = 'rgba(255,255,255,0.7)';
    x.font = 'bold 11px Arial';
    x.textAlign = 'center';
    x.fillText('N', cx, 14);
    // border vignette
    x.strokeStyle = 'rgba(255,255,255,0.15)';
    x.strokeRect(0.5, 0.5, W - 1, H - 1);
  }

  // ---------------- world map ----------------
  setMapState(state) { this._mapState = state; }
  drawWorldMap() {
    const st = this._mapState;
    if (!st) return;
    const cv = $('worldmap');
    const x = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const mx = wx => (wx + 700) / 1400 * W;
    const mz = wz => (wz + 700) / 1400 * H;
    x.fillStyle = '#0a1622';
    x.fillRect(0, 0, W, H);
    x.drawImage(this._staticMap, 0, 0, W, H);
    // POIs with labels
    if (st.pois) for (const p of st.pois) {
      const px = mx(p.x), pz = mz(p.z);
      x.fillStyle = p.color;
      x.beginPath(); x.arc(px, pz, 4, 0, 7); x.fill();
      if (p.label) {
        x.font = 'bold 11px Arial';
        x.textAlign = 'left';
        x.fillStyle = 'rgba(232,238,244,0.92)';
        x.fillText(p.label, px + 7, pz + 4);
      }
    }
    const flash = Math.floor((st.t || 0) * 2.5) % 2 === 0;
    if (st.blips) for (const b of st.blips) {
      x.fillStyle = b.type === 'car' ? (flash ? '#ff4040' : '#4060ff') : '#7aa2ff';
      x.fillRect(mx(b.x) - 3, mz(b.z) - 3, 6, 6);
    }
    if (st.waypoint) {
      const px = mx(st.waypoint.x), pz = mz(st.waypoint.z);
      x.strokeStyle = '#35c4ff'; x.lineWidth = 2.5;
      x.beginPath();
      x.moveTo(px - 6, pz - 6); x.lineTo(px + 6, pz + 6);
      x.moveTo(px + 6, pz - 6); x.lineTo(px - 6, pz + 6);
      x.stroke();
    }
    if (st.objectivePos) {
      const px = mx(st.objectivePos.x), pz = mz(st.objectivePos.z);
      x.save(); x.translate(px, pz); x.rotate(Math.PI / 4);
      x.fillStyle = '#ffb300'; x.fillRect(-6, -6, 12, 12);
      x.restore();
    }
    // player arrow
    x.save();
    x.translate(mx(st.playerPos.x), mz(st.playerPos.z));
    x.rotate(Math.PI - (st.heading || 0));
    x.fillStyle = '#fff';
    x.beginPath(); x.moveTo(0, -9); x.lineTo(6, 8); x.lineTo(-6, 8); x.closePath(); x.fill();
    x.restore();
    x.fillStyle = 'rgba(159,178,195,0.9)';
    x.font = '12px Arial';
    x.textAlign = 'left';
    x.fillText('Click anywhere to place a waypoint (cyan X). Gold diamond = current objective.', 10, H - 12);
  }

  // ---------------- missions panel ----------------
  renderMissions(items) {
    // items: [{id,title,status:'done'|'current'|'next'|'locked', canReplay}]
    const el = $('mission-list');
    el.innerHTML = '';
    for (const m of items) {
      const div = document.createElement('div');
      div.style.margin = '8px 0';
      const cls = m.status === 'done' ? 'm-done' : m.status === 'current' ? 'm-cur' : 'm-next';
      const suffix = m.status === 'done' ? ' ✓' : m.status === 'current' ? ' — in progress' : m.status === 'next' ? ' — available at giver' : ' — locked';
      div.innerHTML = `<span class="${cls}">${m.title}${suffix}</span>`;
      if (m.canReplay) {
        const btn = document.createElement('button');
        btn.className = 'btn';
        btn.style.width = 'auto';
        btn.style.display = 'inline-block';
        btn.style.marginLeft = '10px';
        btn.style.padding = '4px 12px';
        btn.style.fontSize = '13px';
        btn.textContent = 'Replay';
        btn.addEventListener('click', () => this.h.onMissionReplay?.(m.id));
        div.appendChild(btn);
      }
      el.appendChild(div);
    }
    if (!items.length) el.textContent = 'No missions available.';
  }

  // ---------------- shop ----------------
  openShop(title, items, onBuy) {
    $('shop-title').textContent = title;
    const wrap = $('shop-items');
    wrap.innerHTML = '';
    this._shopBuy = onBuy;
    for (const it of items) {
      const div = document.createElement('div');
      div.className = 'shop-item';
      const left = document.createElement('div');
      left.innerHTML = `<div class="si-name">${it.name}</div><div class="si-desc">${it.desc || ''}</div>`;
      const btn = document.createElement('button');
      btn.textContent = it.disabled ? (it.disabledLabel || '—') : (it.price === 0 ? 'Use' : fmtMoney(it.price));
      btn.disabled = !!it.disabled;
      btn.addEventListener('click', () => { this.h.onClickSound?.(); onBuy(it.id); });
      div.appendChild(left); div.appendChild(btn);
      wrap.appendChild(div);
    }
    this.hideAllPanels();
    $('shop-panel').classList.remove('hidden');
  }
  closeShop() { $('shop-panel').classList.add('hidden'); }
  get shopOpen() { return !$('shop-panel').classList.contains('hidden'); }
}

export { fmtMoney };
