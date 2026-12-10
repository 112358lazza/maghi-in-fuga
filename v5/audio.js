/* Maghi in Fuga — Synergy Edition Web Audio SFX Engine */
(() => {
  'use strict';

  const BGM_CANDIDATES = {
    overworld: [
      'assets/audio/bgm_overworld.mp3',
      'assets/audio/Maghi in Fuga v2 - Overworld GamePop.mp3',
      'assets/audio/Maghi in Fuga - Overworld Exploration.mp3'
    ],
    battle: [
      'assets/audio/bgm_battle.mp3',
      'assets/audio/Maghi in Fuga v2 - Battle GamePop.mp3',
      'assets/audio/Maghi in Fuga - Shonen Magic Battle.mp3'
    ],
    refuge: [
      'assets/audio/bgm_refuge.mp3',
      'assets/audio/Maghi in Fuga v2 - Refuge Zelda Minecraft.mp3',
      'assets/audio/Maghi in Fuga - Cozy Village Refuge.mp3'
    ]
  };

  // Catchy Game-Pop x Zelda x Minecraft fallback loops when MP3 files are not yet saved in assets/audio/
  const FALLBACK_LOOPS = {
    overworld: { stepMs: 220, notes: [659, 784, 988, 784, 880, 988, 1175, 988, 659, 784, 1319, 1175, 988, 880, 784, 0], bass: [261, 0, 293, 0, 329, 0, 196, 0], wave: 'triangle', vol: 0.11 },
    battle:    { stepMs: 145, notes: [523, 659, 784, 1046, 988, 784, 659, 587, 659, 784, 880, 1175, 1046, 880, 784, 659], bass: [130, 130, 146, 165, 174, 165, 146, 196], wave: 'triangle', vol: 0.10, drum: true },
    refuge:    { stepMs: 420, notes: [523, 659, 784, 1046, 880, 784, 659, 0, 440, 523, 659, 880, 784, 659, 523, 0], bass: [220, 0, 174, 0, 196, 0, 130, 0], wave: 'sine', vol: 0.10 }
  };

  const VOICE_KEYS = ['jump', 'cast_lampo', 'cast_braci', 'cast_rovo', 'cast_brina', 'cast_onda', 'cast_cura', 'ult', 'dragon', 'hit', 'victory', 'ambush', 'start', 'hero_laguna', 'hero_papavero', 'hero_salvia', 'hero_miele', 'hero_lilla'];
  const SPELL_SFX_KEYS = ['lampo', 'braci', 'rovo', 'brina', 'onda', 'cura'];

  const AudioEngine = {
    ctx: null,
    muted: false,
    master: null,
    bgmMode: 'none',
    bgmTracks: {},
    bgmTargetVol: 0.34,
    bgmFadeTimer: null,
    fallbackTimer: null,
    fallbackStep: 0,
    voiceBuffers: {},
    voiceLoading: false,
    spellBuffers: {},
    spellLoading: false,
    lastVoiceAt: 0,
    currentVoice: null,
    paused: false,
    // Separate user volumes (0..1) for Music / SFX / Japanese Voices
    vol: { music: 0.8, sfx: 0.9, voice: 0.9 },
    sfxBus: null,
    musicBus: null,
    voiceBus: null,
    _bus: null,

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended' && !this.paused) this.ctx.resume().catch(() => {});
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.24;
      this.master.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.voiceBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus.connect(this.master);
      this.voiceBus.connect(this.master);
      this._applyBusVolumes();
      this._preloadVoices();
      this._preloadSpellSfx();
    },

    _applyBusVolumes() {
      if (this.sfxBus) this.sfxBus.gain.value = this.vol.sfx;
      if (this.musicBus) this.musicBus.gain.value = this.vol.music;
      if (this.voiceBus) this.voiceBus.gain.value = this.vol.voice;
    },

    setVolumes(v = {}) {
      const c = (x, d) => (Number.isFinite(Number(x)) ? Math.max(0, Math.min(1, Number(x))) : d);
      this.vol = { music: c(v.music, this.vol.music), sfx: c(v.sfx, this.vol.sfx), voice: c(v.voice, this.vol.voice) };
      this._applyBusVolumes();
      if (Object.values(this.bgmTracks).some((e) => e?.el)) this._fadeBgm();
    },

    setMuted(m) {
      if (Boolean(m) !== this.muted) this.toggleMute();
      return this.muted;
    },

    pauseAll() {
      this.paused = true;
      this._stopFallbackBgm();
      if (this.bgmFadeTimer) { clearInterval(this.bgmFadeTimer); this.bgmFadeTimer = null; }
      Object.values(this.bgmTracks).forEach((entry) => {
        if (entry?.el && !entry.el.paused) entry.el.pause();
      });
      this._stopVoice();
      if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    },

    resumeAll() {
      if (!this.paused) return;
      this.paused = false;
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      this._restartCurrentBgm();
    },

    _restartCurrentBgm() {
      const mode = this.bgmMode;
      if (mode === 'none' || this.paused) return;
      const entry = this.bgmTracks[mode];
      if (!entry) return;
      if (entry.ready && entry.el) {
        entry.el.muted = this.muted;
        if (!this.muted) entry.el.play().catch(() => {});
        this._fadeBgm();
      } else if (entry.failed) {
        this._startFallbackBgm(mode);
      }
    },

    _stopVoice() {
      if (this.currentVoice) {
        try { this.currentVoice.stop(); } catch (e) { /* already stopped */ }
        this.currentVoice = null;
      }
    },

    _preloadVoices() {
      if (this.voiceLoading || !this.ctx) return;
      this.voiceLoading = true;
      const loadOne = (k, exts, i = 0) => {
        if (i >= exts.length) return;
        fetch(`assets/audio/voices/${k}.${exts[i]}?v=4.0`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
          .then((buf) => (this.ctx ? this.ctx.decodeAudioData(buf) : null))
          .then((decoded) => { if (decoded) this.voiceBuffers[k] = decoded; })
          .catch(() => loadOne(k, exts, i + 1));
      };
      // Prefer user-dropped .mp3/.wav studio voices, fallback to built-in Google Flow .m4a anime voices!
      VOICE_KEYS.forEach((k) => loadOne(k, ['mp3', 'wav', 'm4a']));
    },

    _preloadSpellSfx() {
      if (this.spellLoading || !this.ctx) return;
      this.spellLoading = true;
      SPELL_SFX_KEYS.forEach((k) => {
        fetch(`assets/audio/sfx/spell_${k}.m4a?v=5.1`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
          .then((buf) => (this.ctx ? this.ctx.decodeAudioData(buf) : null))
          .then((decoded) => { if (decoded) this.spellBuffers[k] = decoded; })
          .catch(() => {});
      });
      fetch('assets/audio/sfx/chest_open.m4a?v=5.1')
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((buf) => (this.ctx ? this.ctx.decodeAudioData(buf) : null))
        .then((decoded) => { if (decoded) this.spellBuffers.chest_open = decoded; })
        .catch(() => {});
    },

    heroVoice(skinId = 'laguna', vol = 0.96) {
      const k = `hero_${skinId}`;
      if (this.voiceBuffers[k]) {
        this.voice(k, 1.0, vol);
      } else {
        this.voice('start', 1.0, vol);
      }
    },

    chestOpen(vol = 0.95) {
      if (this.muted || this.paused) return;
      this.init();
      const buf = this.spellBuffers.chest_open;
      if (buf && this.ctx && this.sfxBus) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = vol;
        src.connect(g);
        g.connect(this.sfxBus);
        try { src.start(0); return; } catch (e) { /* fallback */ }
      }
      this.legendary();
    },

    voice(key, pitch = 1.0, vol = 0.92) {
      if (this.muted || this.paused) return;
      this.init();
      if (!this.ctx || !this.master) return;
      const nowMs = performance.now();
      if (key === 'jump' && nowMs - this.lastVoiceAt < 340) return;
      this.lastVoiceAt = nowMs;
      const buf = this.voiceBuffers[key];
      if (!buf || this.paused) return;
      // Interrupt the previous clip so battle voices never overlap into a mumble
      this._stopVoice();
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.max(0.65, Math.min(1.45, pitch));
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(g);
      g.connect(this.voiceBus || this.master);
      src.onended = () => { if (this.currentVoice === src) this.currentVoice = null; };
      this.currentVoice = src;
      src.start();
    },

    toggleMute() {
      this.muted = !this.muted;
      if (this.master) this.master.gain.value = this.muted ? 0 : 0.24;
      Object.values(this.bgmTracks).forEach((entry) => {
        if (entry?.el) entry.el.muted = this.muted;
      });
      if (this.muted) {
        this._stopVoice();
        this._fadeBgm();
      } else {
        // FIX: the fade pauses MP3s while muted, so restart playback on unmute
        this._restartCurrentBgm();
      }
      return this.muted;
    },

    _stopFallbackBgm() {
      if (this.fallbackTimer) { clearInterval(this.fallbackTimer); this.fallbackTimer = null; }
    },

    _startFallbackBgm(mode) {
      this._stopFallbackBgm();
      const pat = FALLBACK_LOOPS[mode];
      if (!pat) return;
      this.fallbackStep = 0;
      this.fallbackTimer = setInterval(() => {
        if (this.muted || this.paused || this.bgmMode !== mode) return;
        const i = this.fallbackStep++;
        this._bus = this.musicBus; // route synth loop to the Music bus
        const n = pat.notes[i % pat.notes.length];
        if (n) this.tone(n, (pat.stepMs / 1000) * 0.85, pat.wave, pat.vol, 0);
        if (i % 2 === 0) {
          const b = pat.bass[(i >> 1) % pat.bass.length];
          if (b) this.tone(b, (pat.stepMs / 1000) * 1.4, 'triangle', pat.vol * 0.85, 0);
        }
        if (pat.drum && i % 2 === 0) {
          this.tone(i % 4 === 0 ? 118 : 168, 0.08, 'sine', 0.14, 0, 52);
          if (i % 4 === 2) this.noise(0.05, 0.07, 2200, 0);
        }
        this._bus = null;
      }, pat.stepMs);
    },

    _tryLoadTrack(mode, idx = 0) {
      const list = BGM_CANDIDATES[mode] || [];
      if (idx >= list.length) {
        this.bgmTracks[mode] = { failed: true };
        if (this.bgmMode === mode) this._startFallbackBgm(mode);
        return;
      }
      const el = new Audio(list[idx]);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      el.muted = this.muted;
      const entry = { el, ready: false, failed: false };
      this.bgmTracks[mode] = entry;
      el.addEventListener('canplaythrough', () => {
        entry.ready = true;
        if (this.bgmMode === mode && !this.paused) {
          this._stopFallbackBgm();
          el.play().catch(() => {});
          this._fadeBgm();
        }
      }, { once: true });
      el.addEventListener('error', () => {
        this._tryLoadTrack(mode, idx + 1);
      }, { once: true });
      el.load();
    },

    _fadeBgm() {
      if (this.bgmFadeTimer) clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = setInterval(() => {
        let done = true;
        for (const [m, entry] of Object.entries(this.bgmTracks)) {
          if (!entry?.el || entry.failed) continue;
          const target = (m === this.bgmMode && !this.muted && !this.paused) ? this.bgmTargetVol * this.vol.music : 0;
          const cur = entry.el.volume;
          const step = 0.035;
          if (Math.abs(target - cur) <= step) {
            entry.el.volume = target;
            if (target === 0 && !entry.el.paused) entry.el.pause();
          } else {
            entry.el.volume = cur + (target > cur ? step : -step);
            done = false;
          }
        }
        if (done) { clearInterval(this.bgmFadeTimer); this.bgmFadeTimer = null; }
      }, 45);
    },

    setMusic(mode = 'none') {
      if (this.bgmMode === mode) return;
      this.bgmMode = mode;
      this.init();
      if (mode === 'none') {
        this._stopFallbackBgm();
        this._fadeBgm();
        return;
      }
      const entry = this.bgmTracks[mode];
      if (!entry) {
        this._tryLoadTrack(mode, 0);
        this._fadeBgm();
      } else if (entry.ready && entry.el) {
        this._stopFallbackBgm();
        entry.el.muted = this.muted;
        if (!this.paused && !this.muted) entry.el.play().catch(() => {});
        this._fadeBgm();
      } else if (entry.failed) {
        this._fadeBgm();
        this._startFallbackBgm(mode);
      }
    },

    tone(freq, dur = 0.12, type = 'triangle', vol = 0.5, delay = 0, freqEnd = null) {
      if (this.muted || this.paused) return;
      this.init();
      if (!this.ctx || !this.master) return;
      const safeDur = Math.max(0.02, dur);
      const now = this.ctx.currentTime + Math.max(0, delay);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(30, freq), now);
      if (freqEnd !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + safeDur);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(vol, now + Math.min(0.012, safeDur * 0.3));
      gain.gain.exponentialRampToValueAtTime(0.001, now + safeDur);
      osc.connect(gain);
      gain.connect(this._bus || this.sfxBus || this.master);
      osc.start(now);
      osc.stop(now + safeDur + 0.02);
    },

    noise(dur = 0.14, vol = 0.3, filterFreq = 1200, delay = 0) {
      if (this.muted || this.paused) return;
      this.init();
      if (!this.ctx || !this.master) return;
      const safeDur = Math.max(0.02, dur);
      const now = this.ctx.currentTime + Math.max(0, delay);
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * safeDur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(filterFreq, now);
      filter.Q.value = 1.2;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + safeDur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this._bus || this.sfxBus || this.master);
      src.start(now);
      src.stop(now + safeDur + 0.02);
    },

    uiClick() { this.tone(660, 0.055, 'triangle', 0.34, 0, 880); },
    jump() {
      this.tone(280, 0.14, 'sine', 0.32, 0, 660);
      this.noise(0.08, 0.14, 2000, 0);
    },
    land() {
      this.tone(150, 0.07, 'triangle', 0.24, 0, 80);
      this.noise(0.06, 0.15, 700, 0);
    },
    dash() { this.noise(0.16, 0.28, 1800, 0); this.tone(360, 0.14, 'sine', 0.25, 0, 720); },
    bush() { this.noise(0.11, 0.22, 2400, 0); this.noise(0.09, 0.18, 1800, 0.06); },
    splash() { this.noise(0.2, 0.26, 900, 0); this.tone(320, 0.16, 'sine', 0.22, 0.03, 540); },
    door(entering = true) {
      if (entering) {
        this.tone(330, 0.08, 'triangle', 0.32, 0, 440);
        this.tone(523, 0.14, 'triangle', 0.32, 0.07, 659);
      } else {
        this.tone(523, 0.08, 'triangle', 0.3, 0, 392);
        this.tone(330, 0.12, 'triangle', 0.28, 0.07, 294);
      }
    },
    talk() {
      this.tone(540, 0.05, 'triangle', 0.28, 0, 620);
      this.tone(660, 0.07, 'triangle', 0.26, 0.06, 740);
    },
    fountain() {
      [523, 659, 784, 988, 1319, 1568].forEach((f, i) => this.tone(f, 0.2, 'sine', 0.26, i * 0.055));
    },
    potion() {
      [440, 587, 784, 1046].forEach((f, i) => this.tone(f, 0.13, 'sine', 0.3, i * 0.05));
    },
    material(kind = 'wood') {
      if (kind === 'iron') {
        this.tone(880, 0.09, 'triangle', 0.32, 0, 1240);
        this.tone(1320, 0.11, 'sine', 0.24, 0.04, 1560);
      } else if (kind === 'concrete') {
        this.tone(360, 0.08, 'triangle', 0.34, 0, 480);
        this.tone(540, 0.09, 'triangle', 0.28, 0.05);
      } else {
        this.tone(420, 0.07, 'triangle', 0.34, 0, 560);
        this.tone(620, 0.08, 'triangle', 0.26, 0.045);
      }
    },
    build(kind = 'wood') {
      if (kind === 'iron') {
        this.tone(520, 0.08, 'square', 0.18, 0, 740);
        this.noise(0.08, 0.22, 2600, 0);
      } else if (kind === 'concrete') {
        this.tone(180, 0.1, 'triangle', 0.4, 0, 110);
        this.noise(0.11, 0.28, 850, 0);
      } else {
        this.tone(260, 0.08, 'triangle', 0.36, 0, 170);
        this.noise(0.08, 0.22, 1500, 0);
      }
    },
    wallHit(kind = 'wood', broke = false) {
      if (kind === 'iron') {
        this.tone(broke ? 420 : 760, broke ? 0.2 : 0.1, 'square', 0.2, 0, broke ? 160 : 580);
        this.noise(broke ? 0.18 : 0.07, 0.28, 2900, 0);
      } else if (kind === 'concrete') {
        this.tone(150, broke ? 0.18 : 0.09, 'triangle', 0.4, 0, 68);
        this.noise(broke ? 0.2 : 0.09, 0.35, 760, 0);
      } else {
        this.tone(230, broke ? 0.16 : 0.08, 'triangle', 0.36, 0, 105);
        this.noise(broke ? 0.18 : 0.08, 0.3, 1450, 0);
      }
    },
    truceTick(urgent = false) {
      this.tone(urgent ? 880 : 660, 0.065, 'triangle', urgent ? 0.28 : 0.2, 0, urgent ? 990 : 720);
    },
    truceEnd() {
      [392, 523, 659, 784].forEach((f, i) => this.tone(f, 0.18, 'sawtooth', 0.2, i * 0.07));
    },
    cantBuild() {
      this.tone(180, 0.09, 'triangle', 0.26, 0, 125);
    },
    shield() {
      this.tone(680, 0.11, 'sine', 0.26, 0, 960);
      this.tone(1020, 0.13, 'triangle', 0.2, 0.04, 1280);
    },
    escape() {
      this.noise(0.18, 0.28, 2200, 0);
      [660, 523, 392, 587].forEach((f, i) => this.tone(f, 0.09, 'triangle', 0.3, i * 0.045));
    },
    backpack() {
      [440, 554, 659, 880].forEach((f, i) => this.tone(f, 0.11, 'triangle', 0.34, i * 0.05));
    },
    dragonHatch() {
      [523, 659, 784, 1046, 1319, 1568].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.34, i * 0.07));
      this.noise(0.24, 0.26, 900, 0.22);
    },
    dragonRoar() {
      this.tone(240, 0.22, 'sawtooth', 0.22, 0, 135);
      this.noise(0.22, 0.32, 780, 0.03);
    },
    dragonWing() {
      this.noise(0.12, 0.2, 650, 0);
      this.tone(190, 0.1, 'sine', 0.18, 0, 290);
    },
    legendary() {
      [523, 659, 784, 1046, 1319, 1568, 2093].forEach((f, i) => {
        this.tone(f, 0.24, i % 2 ? 'sine' : 'triangle', 0.34, i * 0.06);
      });
    },
    dragonSummon() {
      this.tone(180, 0.28, 'sawtooth', 0.24, 0, 420);
      this.tone(523, 0.22, 'triangle', 0.3, 0.06, 1046);
      this.noise(0.26, 0.3, 1100, 0.04);
    },
    pickup(isScroll = false) {
      const notes = isScroll ? [523, 659, 784, 1046] : [587, 740, 880, 1175];
      notes.forEach((n, i) => this.tone(n, 0.12, 'triangle', 0.4, i * 0.06));
    },
    alert() {
      this.tone(988, 0.07, 'square', 0.22, 0);
      this.tone(1319, 0.14, 'square', 0.22, 0.07);
    },
    encounter(ambush = false) {
      const seq = ambush ? [440, 554, 659, 880, 1109] : [330, 392, 494, 587, 659];
      seq.forEach((n, i) => this.tone(n, 0.1, 'sawtooth', 0.2, i * 0.055));
    },
    spell(element, vol = 0.92) {
      if (this.muted || this.paused) return;
      this.init();
      const buf = this.spellBuffers[element];
      if (buf && this.ctx && this.sfxBus) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = 0.96 + Math.random() * 0.08;
        const g = this.ctx.createGain();
        g.gain.value = vol;
        src.connect(g);
        g.connect(this.sfxBus);
        try { src.start(0); return; } catch (e) { /* fallback to synth */ }
      }
      switch (element) {
        case 'lampo':
          this.tone(1100, 0.07, 'sawtooth', 0.28, 0, 380);
          this.tone(1420, 0.09, 'square', 0.24, 0.06, 520);
          this.noise(0.14, 0.25, 3400, 0.04);
          break;
        case 'braci':
          this.noise(0.28, 0.36, 620, 0);
          this.tone(240, 0.24, 'sawtooth', 0.22, 0, 110);
          break;
        case 'rovo':
          this.noise(0.12, 0.24, 2100, 0);
          this.tone(420, 0.14, 'triangle', 0.34, 0.04, 680);
          this.tone(310, 0.12, 'triangle', 0.28, 0.12, 520);
          break;
        case 'brina':
          [1175, 1480, 1760, 2093].forEach((f, i) => this.tone(f, 0.13, 'sine', 0.26, i * 0.04));
          break;
        case 'onda':
          this.noise(0.26, 0.32, 950, 0);
          this.tone(290, 0.22, 'sine', 0.3, 0, 520);
          break;
        case 'cura':
          [523, 659, 784, 1046, 1319].forEach((f, i) => this.tone(f, 0.18, 'sine', 0.26, i * 0.055));
          break;
        default:
          this.tone(520, 0.14, 'triangle', 0.3, 0, 300);
      }
    },
    hit(effectiveness = 1, critical = false) {
      if (critical) {
        this.noise(0.16, 0.42, 700, 0);
        this.tone(180, 0.18, 'sawtooth', 0.34, 0, 65);
        this.tone(880, 0.14, 'triangle', 0.32, 0.05, 1320);
      } else if (effectiveness > 1.1) {
        this.noise(0.12, 0.32, 1100, 0);
        this.tone(523, 0.1, 'triangle', 0.36, 0.02);
        this.tone(784, 0.15, 'triangle', 0.36, 0.08);
      } else if (effectiveness < 0.9) {
        this.tone(210, 0.12, 'triangle', 0.28, 0, 140);
      } else {
        this.noise(0.09, 0.26, 950, 0);
        this.tone(240, 0.1, 'triangle', 0.28, 0, 110);
      }
    },
    victory() {
      [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.34, i * 0.09));
      this.tone(1046, 0.36, 'sine', 0.3, 0.36);
    },
    defeat() {
      [392, 349, 311, 261].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.3, i * 0.13));
    }
  };

  window.GameAudio = AudioEngine;
})();
