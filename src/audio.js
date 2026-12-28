// ============================================================
// VESPER BAY — synthesized audio (Web Audio API, no assets)
// Engine, sirens, rain, horns, crashes, UI, and a chill
// generative music loop. All sounds are original synthesis.
// ============================================================

class AudioSystem {
  constructor() {
    this.ctx = null;
    this.musicVol = 0.5;
    this.sfxVol = 0.8;
    this._musicTimer = null;
    this._nextNoteTime = 0;
    this._beat = 0;
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVol * 0.4;
      this.musicGain.connect(this.master);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVol;
      this.sfxGain.connect(this.master);

      // shared noise buffer
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      this._setupEngine();
      this._setupSiren();
      this._setupRain();
      this.startMusic();
    } catch (e) {
      this.ctx = null;
    }
  }
  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  setVolumes(music, sfx) {
    this.musicVol = music; this.sfxVol = sfx;
    if (!this.ctx) return;
    this.musicGain.gain.setTargetAtTime(music * 0.4, this.ctx.currentTime, 0.1);
    this.sfxGain.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.1);
  }

  _noiseSource() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    return src;
  }

  _setupEngine() {
    const ctx = this.ctx;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 500;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc1 = ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 60;
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 31;
    const g2 = ctx.createGain(); g2.gain.value = 0.5;
    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(g2); g2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxGain);
    this.engineOsc1.start(); this.engineOsc2.start();
  }
  setEngine(on, rpm01 = 0, load01 = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const vol = on ? 0.05 + load01 * 0.09 + rpm01 * 0.05 : 0;
    this.engineGain.gain.setTargetAtTime(vol, t, 0.09);
    const f = 52 + rpm01 * 240 + load01 * 30;
    this.engineOsc1.frequency.setTargetAtTime(f, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(f * 0.5, t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(380 + rpm01 * 1700, t, 0.08);
  }

  _setupSiren() {
    const ctx = this.ctx;
    this.sirenOsc = ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 800;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.16; // slow wail sweep
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 150;
    lfo.connect(lfoGain); lfoGain.connect(this.sirenOsc.frequency);
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(this.sirenGain);
    this.sirenGain.connect(this.sfxGain);
    this.sirenOsc.start(); lfo.start();
  }
  setSiren(intensity01) {
    if (!this.ctx) return;
    this.sirenGain.gain.setTargetAtTime(intensity01 * 0.055, this.ctx.currentTime, 0.25);
  }

  _setupRain() {
    const ctx = this.ctx;
    this.rainFilter = ctx.createBiquadFilter();
    this.rainFilter.type = 'bandpass';
    this.rainFilter.frequency.value = 1400;
    this.rainFilter.Q.value = 0.4;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    const src = this._noiseSource();
    src.connect(this.rainFilter);
    this.rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.sfxGain);
    src.start();
  }
  setRain(intensity01) {
    if (!this.ctx) return;
    this.rainGain.gain.setTargetAtTime(intensity01 * 0.12, this.ctx.currentTime, 0.4);
  }

  _tone(freq, dur, type = 'sine', vol = 0.15, delay = 0, dest = null, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(dest || this.sfxGain);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  _noiseBurst(dur, vol, filterFreq, type = 'lowpass', delay = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = filterFreq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxGain);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + dur + 0.05);
  }

  playClick() { this._tone(740, 0.07, 'square', 0.05); }
  playCash() { this._tone(880, 0.12, 'sine', 0.12); this._tone(1318, 0.22, 'sine', 0.12, 0.08); }
  playDoor() { this._noiseBurst(0.12, 0.18, 400); }
  playHorn() {
    this._tone(392, 0.45, 'square', 0.1);
    this._tone(494, 0.45, 'square', 0.1);
  }
  playCrash(severity01) {
    const v = 0.12 + severity01 * 0.4;
    this._noiseBurst(0.25 + severity01 * 0.3, v, 900);
    this._tone(70, 0.3, 'sine', v * 0.8, 0, null, 38);
  }
  playObjective() { this._tone(660, 0.1, 'sine', 0.1); this._tone(990, 0.16, 'sine', 0.1, 0.09); }
  playMissionDone() {
    [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.35, 'triangle', 0.12, i * 0.11));
  }
  playBusted() {
    [330, 262, 196, 147].forEach((f, i) => this._tone(f, 0.4, 'sawtooth', 0.07, i * 0.16));
  }
  playWasted() {
    this._tone(220, 1.2, 'sawtooth', 0.06, 0, null, 55);
  }
  playSkid(intensity01) {
    // handled as short noise ticks; main calls sparingly
    if (intensity01 <= 0.05) return;
    this._noiseBurst(0.18, intensity01 * 0.06, 2600, 'bandpass');
  }

  // ---------- generative chill music ----------
  startMusic() {
    if (!this.ctx || this._musicTimer) return;
    this._nextNoteTime = this.ctx.currentTime + 0.1;
    this._beat = 0;
    this._musicTimer = setInterval(() => this._scheduleMusic(), 400);
  }
  _scheduleMusic() {
    if (!this.ctx) return;
    // Am – F – C – G progression (original lounge groove)
    const chords = [
      [110.0, 261.6, 329.6, 392.0],   // Am
      [87.3, 261.6, 349.2, 440.0],    // F
      [130.8, 329.6, 392.0, 523.3],   // C
      [98.0, 293.7, 392.0, 493.9],    // G
    ];
    while (this._nextNoteTime < this.ctx.currentTime + 1.1) {
      const barDur = 3.6;
      const chord = chords[Math.floor(this._beat / 2) % 4];
      const isBarStart = this._beat % 2 === 0;
      // soft pad
      if (isBarStart) {
        for (const f of chord.slice(1)) {
          const o = this.ctx.createOscillator();
          o.type = 'triangle';
          o.frequency.value = f;
          const g = this.ctx.createGain();
          const t0 = this._nextNoteTime;
          g.gain.setValueAtTime(0, t0);
          g.gain.linearRampToValueAtTime(0.045, t0 + 0.7);
          g.gain.linearRampToValueAtTime(0.02, t0 + barDur * 2 - 0.6);
          g.gain.linearRampToValueAtTime(0, t0 + barDur * 2);
          o.connect(g); g.connect(this.musicGain);
          o.start(t0); o.stop(t0 + barDur * 2 + 0.1);
        }
        // bass pulse on bar start
        const b = this.ctx.createOscillator();
        b.type = 'sine'; b.frequency.value = chord[0];
        const bg = this.ctx.createGain();
        const t0 = this._nextNoteTime;
        bg.gain.setValueAtTime(0.14, t0);
        bg.gain.exponentialRampToValueAtTime(0.03, t0 + barDur * 0.9);
        b.connect(bg); bg.connect(this.musicGain);
        b.start(t0); b.stop(t0 + barDur);
      }
      // sparse melody pluck
      if (Math.random() < 0.4) {
        const f = chord[1 + Math.floor(Math.random() * 3)];
        const t0 = this._nextNoteTime + 0.3;
        const o = this.ctx.createOscillator();
        o.type = 'sine'; o.frequency.value = f * 2;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.05, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.9);
        o.connect(g); g.connect(this.musicGain);
        o.start(t0); o.stop(t0 + 1);
      }
      this._nextNoteTime += barDur / 2;
      this._beat++;
    }
  }
}

export const AudioSys = new AudioSystem();
