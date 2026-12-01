export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.sfxEnabled = true;
    this.musicEnabled = true;
    this.initialized = false;

    this.lastGear = 1;
    this.wasAccelerating = false;
    this.shiftCutUntil = 0;
    this.musicTimer = null;
    this.musicStep = 0;
  }

  _makeDistortionCurve(amount = 22) {
    const samples = 256;
    const curve = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.sfxEnabled ? 0.34 : 0;
    this.sfxBus.connect(this.ctx.destination);

    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = this.musicEnabled ? 0.2 : 0;
    this.musicBus.connect(this.ctx.destination);

    // ==================== 1. REALISTIC F1 V6 1.6L TURBO-HYBRID POWER UNIT ====================
    this.engineShaper = this.ctx.createWaveShaper();
    this.engineShaper.curve = this._makeDistortionCurve(20);

    // Dual-stage exhaust formant filters for authentic metallic F1 rasp
    this.exhaustFormant1 = this.ctx.createBiquadFilter();
    this.exhaustFormant1.type = 'peaking';
    this.exhaustFormant1.frequency.value = 680;
    this.exhaustFormant1.Q.value = 2.4;
    this.exhaustFormant1.gain.value = 7.5;

    this.exhaustFormant2 = this.ctx.createBiquadFilter();
    this.exhaustFormant2.type = 'peaking';
    this.exhaustFormant2.frequency.value = 1520;
    this.exhaustFormant2.Q.value = 3.0;
    this.exhaustFormant2.gain.value = 5.5;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 720;
    this.engineFilter.Q.value = 1.6;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.03;

    // 4 firing-order harmonic oscillators (V6 fundamental, sub-rumble, 1.5x bark, 2x exhaust scream)
    this.engOsc1 = this.ctx.createOscillator();
    this.engOsc1.type = 'sawtooth';
    this.engOsc1.frequency.value = 115;

    this.engOsc2 = this.ctx.createOscillator();
    this.engOsc2.type = 'triangle';
    this.engOsc2.frequency.value = 57.5;

    this.engOsc3 = this.ctx.createOscillator();
    this.engOsc3.type = 'sawtooth';
    this.engOsc3.frequency.value = 172.5;
    this.engOsc3Gain = this.ctx.createGain();
    this.engOsc3Gain.gain.value = 0.32;

    this.engOsc4 = this.ctx.createOscillator();
    this.engOsc4.type = 'square';
    this.engOsc4.frequency.value = 230;
    this.engOsc4Gain = this.ctx.createGain();
    this.engOsc4Gain.gain.value = 0.12;

    // MGU-H / Turbocharger spool whine
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 1200;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;

    this.engOsc1.connect(this.engineShaper);
    this.engOsc2.connect(this.engineShaper);
    this.engOsc3.connect(this.engOsc3Gain);
    this.engOsc3Gain.connect(this.engineShaper);
    this.engOsc4.connect(this.engOsc4Gain);
    this.engOsc4Gain.connect(this.engineShaper);

    this.engineShaper.connect(this.exhaustFormant1);
    this.exhaustFormant1.connect(this.exhaustFormant2);
    this.exhaustFormant2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.sfxBus);

    this.turboOsc.connect(this.turboGain);
    this.turboGain.connect(this.sfxBus);

    this.engOsc1.start();
    this.engOsc2.start();
    this.engOsc3.start();
    this.engOsc4.start();
    this.turboOsc.start();

    // ==================== 2. NOISE BUFFER (WIND, TIRES, KERB, CRASH, OVERRUN) ====================
    const bufLen = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Aero wind rush
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 460;
    this.windFilter.Q.value = 0.7;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.sfxBus);
    windSrc.start();

    // Tire scrub / braking lockup screech
    const tireSrc = this.ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;
    this.tireFilter = this.ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 1650;
    this.tireFilter.Q.value = 6.0;
    this.tireGain = this.ctx.createGain();
    this.tireGain.gain.value = 0;
    tireSrc.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.sfxBus);
    tireSrc.start();

    // Kerb rumble
    this.kerbOsc = this.ctx.createOscillator();
    this.kerbOsc.type = 'square';
    this.kerbOsc.frequency.value = 44;
    this.kerbFilter = this.ctx.createBiquadFilter();
    this.kerbFilter.type = 'lowpass';
    this.kerbFilter.frequency.value = 130;
    this.kerbGain = this.ctx.createGain();
    this.kerbGain.gain.value = 0;
    this.kerbOsc.connect(this.kerbFilter);
    this.kerbFilter.connect(this.kerbGain);
    this.kerbGain.connect(this.sfxBus);
    this.kerbOsc.start();

    this.initialized = true;
    this._startF1MusicSequencer();
  }

  // ==================== 3. EPIC F1 BROADCAST ORCHESTRAL-BRASS THEME ====================
  _startF1MusicSequencer() {
    if (this.musicTimer) return;
    // 124 BPM epic F1 broadcast pulse (16th note = 121ms, 64-step 4-bar phrase in E minor)
    const stepMs = 121;

    // Driving cello/string spiccato ostinato (Em -> C -> G -> D | Em -> C -> Am -> B)
    const bassRoots = [
      82.41, 82.41, 164.81, 82.41, 123.47, 82.41, 164.81, 123.47, // Bar 1: Em (E2 - E3 - B2)
      65.41, 65.41, 130.81, 65.41, 98.00, 65.41, 130.81, 98.00,   // Bar 2: C  (C2 - C3 - G2)
      98.00, 98.00, 196.00, 98.00, 146.83, 98.00, 196.00, 146.83, // Bar 3: G  (G2 - G3 - D3)
      73.42, 73.42, 146.83, 73.42, 110.00, 73.42, 146.83, 123.47, // Bar 4: D  (D2 - D3 - A2)
      82.41, 82.41, 164.81, 82.41, 123.47, 82.41, 164.81, 123.47, // Bar 5: Em
      65.41, 65.41, 130.81, 65.41, 98.00, 65.41, 130.81, 98.00,   // Bar 6: C
      110.00, 110.00, 220.00, 110.00, 164.81, 110.00, 196.00, 164.81, // Bar 7: Am
      123.47, 123.47, 246.94, 123.47, 185.00, 146.83, 123.47, 110.00  // Bar 8: B turnaround
    ];

    // Soaring heroic F1 French Horn / Brass Theme melody (0 = sustain/rest)
    const brassMelody = [
      329.63, 0, 0, 0, 493.88, 0, 440.00, 0,    // E4 -> B4 -> A4 (heroic rising 5th!)
      392.00, 0, 0, 0, 329.63, 0, 293.66, 0,    // G4 -> E4 -> D4
      392.00, 0, 0, 440.00, 493.88, 0, 0, 0,    // G4 -> A4 -> B4
      587.33, 0, 0, 493.88, 440.00, 0, 0, 0,    // D5 -> B4 -> A4
      329.63, 0, 0, 0, 493.88, 0, 523.25, 0,    // E4 -> B4 -> C5 (dramatic minor 6th!)
      587.33, 0, 0, 523.25, 493.88, 0, 440.00, 0, // D5 -> C5 -> B4 -> A4
      440.00, 0, 493.88, 0, 523.25, 0, 0, 0,    // A4 -> B4 -> C5
      493.88, 0, 0, 0, 369.99, 0, 493.88, 0     // B4 -> F#4 -> B4 resolve
    ];

    // Sustained orchestral string pad chords triggered every 8 steps (half-bar)
    const stringChords = [
      [164.81, 196.00, 246.94], // Em
      [130.81, 164.81, 196.00], // C
      [196.00, 246.94, 293.66], // G
      [146.83, 185.00, 220.00], // D
      [164.81, 196.00, 246.94], // Em
      [130.81, 164.81, 196.00], // C
      [220.00, 261.63, 329.63], // Am
      [123.47, 185.00, 246.94]  // B
    ];

    this.musicTimer = setInterval(() => {
      if (!this.initialized || !this.musicEnabled || !this.ctx || this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const idx = this.musicStep % 64;
      this.musicStep++;

      // 1) Sweeping Orchestral String Pad (every 8 steps)
      if (idx % 8 === 0) {
        const chord = stringChords[Math.floor(idx / 8) % stringChords.length];
        for (const freq of chord) {
          const padOsc = this.ctx.createOscillator();
          const padFilt = this.ctx.createBiquadFilter();
          const padGain = this.ctx.createGain();
          padOsc.type = 'sawtooth';
          padOsc.frequency.setValueAtTime(freq, now);
          padFilt.type = 'lowpass';
          padFilt.frequency.setValueAtTime(620, now);
          padFilt.frequency.linearRampToValueAtTime(1050, now + 0.55);
          padGain.gain.setValueAtTime(0.002, now);
          padGain.gain.linearRampToValueAtTime(0.055, now + 0.16);
          padGain.gain.exponentialRampToValueAtTime(0.002, now + 0.96);
          padOsc.connect(padFilt);
          padFilt.connect(padGain);
          padGain.connect(this.musicBus);
          padOsc.start(now);
          padOsc.stop(now + 0.98);
        }
      }

      // 2) Driving Cello Spiccato 16th-Note Ostinato
      const bf = bassRoots[idx];
      const bOsc = this.ctx.createOscillator();
      const bFilt = this.ctx.createBiquadFilter();
      const bGain = this.ctx.createGain();
      bOsc.type = 'sawtooth';
      bOsc.frequency.setValueAtTime(bf, now);
      bFilt.type = 'lowpass';
      const accent = idx % 4 === 0;
      bFilt.frequency.setValueAtTime(accent ? 860 : 520, now);
      bGain.gain.setValueAtTime(accent ? 0.2 : 0.12, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      bOsc.connect(bFilt);
      bFilt.connect(bGain);
      bGain.connect(this.musicBus);
      bOsc.start(now);
      bOsc.stop(now + 0.115);

      // 3) Heroic French Horn / Brass Fanfare Melody
      const lf = brassMelody[idx];
      if (lf > 0) {
        const horn1 = this.ctx.createOscillator();
        const horn2 = this.ctx.createOscillator();
        const hornFilt = this.ctx.createBiquadFilter();
        const hornGain = this.ctx.createGain();
        horn1.type = 'sawtooth';
        horn2.type = 'triangle';
        horn1.frequency.setValueAtTime(lf, now);
        horn2.frequency.setValueAtTime(lf * 0.5, now); // Warm lower octave brass body
        hornFilt.type = 'lowpass';
        hornFilt.frequency.setValueAtTime(480, now);
        hornFilt.frequency.exponentialRampToValueAtTime(1900, now + 0.09);
        hornFilt.frequency.exponentialRampToValueAtTime(750, now + 0.42);
        hornGain.gain.setValueAtTime(0.005, now);
        hornGain.gain.linearRampToValueAtTime(0.16, now + 0.045);
        hornGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
        horn1.connect(hornFilt);
        horn2.connect(hornFilt);
        hornFilt.connect(hornGain);
        hornGain.connect(this.musicBus);
        horn1.start(now);
        horn2.start(now);
        horn1.stop(now + 0.46);
        horn2.stop(now + 0.46);
      }

      // 4) Cinematic Orchestral Timpani & Taiko Hits
      if (idx % 8 === 0 || idx % 8 === 3 || idx % 8 === 6) {
        const tOsc = this.ctx.createOscillator();
        const tGain = this.ctx.createGain();
        tOsc.type = 'sine';
        const hitStart = idx % 8 === 0 ? 115 : 95;
        tOsc.frequency.setValueAtTime(hitStart, now);
        tOsc.frequency.exponentialRampToValueAtTime(46, now + 0.14);
        tGain.gain.setValueAtTime(idx % 8 === 0 ? 0.34 : 0.2, now);
        tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        tOsc.connect(tGain);
        tGain.connect(this.musicBus);
        tOsc.start(now);
        tOsc.stop(now + 0.2);
      }

      // 5) Orchestral Snare March & Turnaround Rolls
      const isRoll = idx >= 60 || idx === 28 || idx === 30;
      if (idx % 8 === 4 || isRoll) {
        const nSrc = this.ctx.createBufferSource();
        nSrc.buffer = this.noiseBuffer;
        const nFilt = this.ctx.createBiquadFilter();
        const nGain = this.ctx.createGain();
        nFilt.type = 'bandpass';
        nFilt.frequency.setValueAtTime(isRoll ? 1600 : 1200, now);
        nGain.gain.setValueAtTime(isRoll ? 0.11 : 0.16, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
        nSrc.connect(nFilt);
        nFilt.connect(nGain);
        nGain.connect(this.musicBus);
        nSrc.start(now);
        nSrc.stop(now + 0.11);
      }
    }, stepMs);
  }

  // ==================== 4. TACTILE UI & GAMEPLAY SFX ====================
  playUiClick() {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.04);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playJoinChime() {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25].forEach((f, i) => {
      const t = now + i * 0.07;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.15, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  _playGearShift(isUpshift) {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.shiftCutUntil = now + (isUpshift ? 0.045 : 0.03);

    // Seamless F1 gearbox mechanical clunk + downshift rev-match bark
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isUpshift ? 'triangle' : 'sawtooth';
    osc.frequency.setValueAtTime(isUpshift ? 155 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(isUpshift ? 58 : 190, now + 0.075);
    gain.gain.setValueAtTime(isUpshift ? 0.2 : 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  _playOverrunCrackle() {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.055;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(520 + i * 180, t);
      filt.Q.value = 3.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.sfxBus);
      src.start(t);
      src.stop(t + 0.05);
    }
  }

  toggleSfx() {
    this.sfxEnabled = !this.sfxEnabled;
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxEnabled ? 0.34 : 0, this.ctx.currentTime, 0.05);
    }
    return this.sfxEnabled;
  }

  toggleMusic() {
    this.musicEnabled = !this.musicEnabled;
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.musicEnabled ? 0.2 : 0, this.ctx.currentTime, 0.08);
    }
    return this.musicEnabled;
  }

  playCrash(intensity = 0.7) {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(1, Math.max(0.2, intensity));

    // Heavy carbon chassis impact thud
    const thudOsc = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(150, now);
    thudOsc.frequency.exponentialRampToValueAtTime(30, now + 0.26);
    thudGain.gain.setValueAtTime(0.6 * vol, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    thudOsc.connect(thudGain);
    thudGain.connect(this.sfxBus);
    thudOsc.start(now);
    thudOsc.stop(now + 0.32);

    // Carbon-fiber shatter & metallic barrier crunch
    const crunchSrc = this.ctx.createBufferSource();
    crunchSrc.buffer = this.noiseBuffer;
    const crunchFilt = this.ctx.createBiquadFilter();
    crunchFilt.type = 'bandpass';
    crunchFilt.frequency.setValueAtTime(1050, now);
    crunchFilt.frequency.exponentialRampToValueAtTime(280, now + 0.3);
    crunchFilt.Q.value = 1.2;
    const crunchGain = this.ctx.createGain();
    crunchGain.gain.setValueAtTime(0.5 * vol, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);

    crunchSrc.connect(crunchFilt);
    crunchFilt.connect(crunchGain);
    crunchGain.connect(this.sfxBus);
    crunchSrc.start(now);
    crunchSrc.stop(now + 0.34);
  }

  playTone(freq = 660, duration = 0.22) {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playRouletteTick(progress01 = 0) {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freq = 420 + progress01 * 420;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + 0.045);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  playRouletteWin() {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.085;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (i === 3 ? 0.55 : 0.18));
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + (i === 3 ? 0.58 : 0.2));
    });
  }

  playWinFanfare() {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((freq, i) => {
      const t = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (i === 3 ? 0.65 : 0.25));
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + (i === 3 ? 0.68 : 0.28));
    });
  }

  playLoseTone() {
    if (!this.initialized || !this.sfxEnabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [293.66, 261.63, 220.0];
    notes.forEach((freq, i) => {
      const t = now + i * 0.18;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(650, t);
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.16, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + 0.42);
    });
  }

  update(carState, isPlaying, { onKerb = false, tireScrub = 0 } = {}) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (!isPlaying) {
      this.engineGain.gain.setTargetAtTime(0.012, now, 0.15);
      this.turboGain.gain.setTargetAtTime(0, now, 0.1);
      this.windGain.gain.setTargetAtTime(0, now, 0.1);
      this.tireGain.gain.setTargetAtTime(0, now, 0.1);
      this.kerbGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const speedKmh = carState.speed * 3.6;
    const gearBounds = [0, 58, 102, 145, 186, 224, 260, 290, 330];
    let gear = 1;
    let rpmRatio = 0.15;
    for (let g = 1; g <= 8; g++) {
      if (speedKmh <= gearBounds[g] || g === 8) {
        gear = g;
        const lo = gearBounds[g - 1];
        const hi = gearBounds[g];
        rpmRatio = Math.max(0.24, Math.min(1, (speedKmh - lo) / Math.max(1, hi - lo)));
        break;
      }
    }

    if (gear !== this.lastGear && carState.speed > 8) {
      this._playGearShift(gear > this.lastGear);
      this.lastGear = gear;
    }

    // Overrun exhaust crackle when lifting off throttle at high speed
    if (this.wasAccelerating && !carState.accelerating && speedKmh > 145) {
      this._playOverrunCrackle();
    }
    this.wasAccelerating = carState.accelerating;

    const inShiftCut = now < this.shiftCutUntil;
    const load = carState.accelerating ? 1.0 : 0.68;
    const baseFreq = 98 + gear * 16 + rpmRatio * 170;

    this.engOsc1.frequency.setTargetAtTime(baseFreq, now, 0.035);
    this.engOsc2.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.035);
    this.engOsc3.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.035);
    this.engOsc4.frequency.setTargetAtTime(baseFreq * 2.0, now, 0.035);

    this.exhaustFormant1.frequency.setTargetAtTime(520 + rpmRatio * 480, now, 0.06);
    this.exhaustFormant2.frequency.setTargetAtTime(1250 + rpmRatio * 950, now, 0.06);

    const cutoff = (420 + rpmRatio * 1850) * load;
    const engAmp = inShiftCut ? 0.035 : (0.08 + rpmRatio * 0.145) * load;
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.045);
    this.engineGain.gain.setTargetAtTime(engAmp, now, 0.03);

    // MGU-H / Turbocharger spool whistle + Nitro afterburner boost
    const nitroBonus = carState.nitroActive ? 1 : 0;
    this.turboOsc.frequency.setTargetAtTime(1150 + rpmRatio * 2200 + gear * 90 + nitroBonus * 750, now, 0.06);
    this.turboGain.gain.setTargetAtTime(
      carState.nitroActive ? 0.065 : (carState.accelerating ? 0.016 + rpmRatio * 0.028 : 0.006),
      now,
      0.08
    );

    // High-speed aero wind + nitro jet rush
    const windNorm = Math.max(0, (speedKmh - 85) / 235);
    this.windFilter.frequency.setTargetAtTime(360 + windNorm * 980 + nitroBonus * 420, now, 0.07);
    this.windGain.gain.setTargetAtTime(windNorm * windNorm * 0.2 + nitroBonus * 0.14, now, 0.07);

    // Tire scrub / braking lockup
    this.tireFilter.frequency.setTargetAtTime(1400 + tireScrub * 580, now, 0.04);
    this.tireGain.gain.setTargetAtTime(tireScrub * 0.16, now, 0.04);

    // Kerb rumble
    const kerbAmp = onKerb && carState.speed > 6 ? Math.min(0.16, carState.speed * 0.0028) : 0;
    this.kerbOsc.frequency.setTargetAtTime(30 + carState.speed * 0.65, now, 0.035);
    this.kerbGain.gain.setTargetAtTime(kerbAmp, now, 0.035);
  }
}
