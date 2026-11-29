// Sound engine: real recordings (see sounds/CREDITS.md) cut into sprites, placed in the
// stereo field relative to the camera, plus a referee voice via speech synthesis.
// Three layers can be toggled independently: crowd, ball roll, referee.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});

  const FILES = [
    'clack', 'single-hit-dry', 'percussive-hits', 'potting', 'ball-ball', 'cue-strike', 'hit-and-sink',
    'chalk', 'rolling', 'cue-on-table', 'murmur', 'audience-coughs',
    'applause-small', 'applause-short', 'applause-polite', 'applause-big',
  ];
  // [file, start s, duration s] — event positions found by onset/spectral analysis of each clip
  const SPRITES = {
    click: [
      ['clack', 0, 0.24], ['single-hit-dry', 0, 0.08], ['ball-ball', 0.14, 0.13], ['potting', 3.17, 0.2],
      ['percussive-hits', 10.135, 0.3], ['percussive-hits', 11.65, 0.3], ['percussive-hits', 13.17, 0.3],
      ['percussive-hits', 14.685, 0.3], ['percussive-hits', 16.205, 0.3], ['percussive-hits', 17.72, 0.3],
      ['percussive-hits', 19.24, 0.3],
    ],
    cue: [['ball-ball', 0, 0.13], ['cue-strike', 0.295, 0.16]],
    pocket: [['potting', 4.38, 0.75], ['potting', 8.73, 0.55], ['hit-and-sink', 4.96, 0.7]],
    chalk: [['chalk', 2.75, 1.6]],
    cueDown: [['cue-on-table', 0.25, 1.9]],
    applauseSmall: [['applause-small', 0, 4.45], ['applause-short', 0, 4.85]],
    applausePolite: [['applause-polite', 0.5, 9.5]],
    applauseBig: [['applause-big', 0, 14]],
  };
  const WORDS = { 4: 'four', 5: 'five', 6: 'six', 7: 'seven' };
  const pick = (arr, avoid) => {
    let s = arr[Math.floor(Math.random() * arr.length)];
    if (arr.length > 1 && s === avoid) s = arr[(arr.indexOf(s) + 1) % arr.length];
    return s;
  };

  const Sound = {
    ctx: null, ready: false, loading: false, failed: false,
    on: false,
    layers: { crowd: true, roll: true, referee: true },
    buf: {}, camera: null, lastClick: null, voice: null,

    loadPrefs() {
      try {
        const p = JSON.parse(localStorage.getItem('snooker.sound') || '{}');
        Object.assign(this.layers, p.layers || {});
      } catch (e) { /* ignore */ }
    },
    savePrefs() {
      try { localStorage.setItem('snooker.sound', JSON.stringify({ layers: this.layers })); } catch (e) { /* ignore */ }
    },

    async init() {
      if (this.ready || this.loading) return;
      this.loading = true;
      const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
      this.master = ctx.createGain();
      this.master.gain.value = 0;
      // gentle limiter so a busy break-off never clips
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -8;
      lim.knee.value = 6;
      lim.ratio.value = 8;
      lim.attack.value = 0.002;
      lim.release.value = 0.15;
      this.master.connect(lim).connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      this.crowdBus = ctx.createGain();
      this.crowdBus.gain.value = 0;
      this.crowdBus.connect(this.master);
      // light hall reverb on the table sounds
      const ir = ctx.createBuffer(2, ctx.sampleRate * 1.1, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = ir.getChannelData(c);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2);
      }
      this.verb = ctx.createConvolver();
      this.verb.buffer = ir;
      const verbGain = ctx.createGain();
      verbGain.gain.value = 0.16;
      this.verb.connect(verbGain).connect(this.master);
      this.sfx.connect(this.verb);
      try {
        await Promise.all(FILES.map(async (f) => {
          const r = await fetch(`sounds/${f}.mp3`);
          if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
          this.buf[f] = await ctx.decodeAudioData(await r.arrayBuffer());
        }));
      } catch (e) {
        console.warn('[snooker] sound files could not be loaded (serve the folder over http):', e);
        this.failed = true;
        this.loading = false;
        return;
      }
      // per-sprite loudness normalisation
      for (const key of Object.keys(SPRITES)) {
        SPRITES[key] = SPRITES[key].map((s) => {
          const b = this.buf[s[0]];
          const x = b.getChannelData(0);
          const i0 = Math.floor(s[1] * b.sampleRate);
          const i1 = Math.min(x.length, Math.floor((s[1] + s[2]) * b.sampleRate));
          let pk = 1e-4;
          for (let i = i0; i < i1; i++) pk = Math.max(pk, Math.abs(x[i]));
          return { file: s[0], start: s[1], dur: s[2], norm: 0.8 / pk };
        });
      }
      this.startBeds();
      this.pickVoice();
      if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => this.pickVoice();
      this.ready = true;
      this.loading = false;
      this.apply();
    },

    setEnabled(on) {
      this.on = on;
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      this.apply();
      if (!on && 'speechSynthesis' in window) speechSynthesis.cancel();
    },
    setLayer(name, on) {
      this.layers[name] = on;
      this.savePrefs();
      this.apply();
      if (name === 'referee' && !on && 'speechSynthesis' in window) speechSynthesis.cancel();
    },
    apply() {
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.on ? 0.9 : 0, t, 0.05);
      this.crowdBus.gain.setTargetAtTime(this.on && this.layers.crowd ? 1 : 0, t, 0.3);
      if (!this.layers.roll) this.rollGain.gain.setTargetAtTime(0, t, 0.05);
    },
    active() { return this.ready && this.on; },

    // ---- positioning relative to the camera ----
    spatial(x, z) {
      if (!this.camera || x === undefined) return { pan: 0, att: 1 };
      const v = new THREE.Vector3(x, 0.03, z);
      const dist = v.distanceTo(this.camera.position);
      v.project(this.camera);
      const pan = Math.max(-0.85, Math.min(0.85, v.x * 0.75));
      return { pan, att: 1 / (1 + 0.32 * Math.max(0, dist - 0.8)) };
    },

    play(spr, { gain = 1, rate = 1, lp = 0, pan = 0, bus = null, fade = 0, delay = 0, dur = 0 } = {}) {
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.buf[spr.file];
      src.playbackRate.value = rate;
      let node = src;
      if (lp) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = lp;
        node.connect(f);
        node = f;
      }
      const g = ctx.createGain();
      const t = ctx.currentTime + delay;
      const len = dur || spr.dur;
      const level = Math.min(4, gain * spr.norm);
      g.gain.setValueAtTime(level, t);
      if (fade) {
        g.gain.setValueAtTime(level, t + Math.max(0, len / rate - fade));
        g.gain.linearRampToValueAtTime(0.0001, t + len / rate);
      }
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      node.connect(g).connect(p).connect(bus || this.sfx);
      src.start(t, spr.start, len);
      return g;
    },

    synthThump(freq0, freq1, dur, gain, pan) {
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(freq0, t);
      o.frequency.exponentialRampToValueAtTime(freq1, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      o.connect(g).connect(p).connect(this.sfx);
      o.start(t);
      o.stop(t + dur + 0.02);
    },

    // ---- table sounds ----
    cueHit(speed, x, z) {
      if (!this.active()) return;
      const { pan, att } = this.spatial(x, z);
      const k = Math.min(1, speed / 4.5);
      this.play(pick(SPRITES.cue), { gain: (0.35 + 0.65 * k) * att, rate: 0.96 + Math.random() * 0.08, lp: 2500 + 9000 * k, pan });
      this.synthThump(210, 140, 0.05, 0.12 * (0.4 + k) * att, pan); // leather tip body
    },
    ballHit(v, x, z) {
      if (!this.active() || v < 0.03) return;
      const { pan, att } = this.spatial(x, z);
      const k = Math.min(1, v / 2.2);
      const s = pick(SPRITES.click, this.lastClick);
      this.lastClick = s;
      this.play(s, { gain: Math.pow(k, 0.85) * att, rate: 0.97 + Math.random() * 0.06, lp: 1800 + 15000 * Math.pow(Math.min(1, v / 1.4), 1.5), pan });
    },
    cushion(v, x, z) {
      if (!this.active() || v < 0.06) return;
      const { pan, att } = this.spatial(x, z);
      const k = Math.min(1, v / 2.5);
      this.synthThump(120, 52, 0.12, 0.55 * k * att, pan);
      this.play(pick(SPRITES.click), { gain: 0.12 * k * att, lp: 1300, rate: 0.9, pan });
    },
    pocket(x, z) {
      if (!this.active()) return;
      const { pan, att } = this.spatial(x, z);
      this.play(pick(SPRITES.pocket), { gain: 0.85 * att, rate: 0.95 + Math.random() * 0.1, pan });
    },
    chalk(x, z) {
      if (!this.active()) return;
      const { pan, att } = this.spatial(x, z);
      this.play(SPRITES.chalk[0], { gain: 0.7 * Math.min(1, att * 1.3), pan, fade: 0.15 });
    },
    cueDown() {
      if (!this.active()) return;
      this.play(SPRITES.cueDown[0], { gain: 0.35, lp: 5000 });
    },

    // ---- rolling: a looped recording, level follows the moving balls ----
    startBeds() {
      const ctx = this.ctx;
      const roll = ctx.createBufferSource();
      roll.buffer = this.buf.rolling;
      roll.loop = true;
      roll.loopStart = 0.2;
      roll.loopEnd = 1.05;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      this.rollGain = ctx.createGain();
      this.rollGain.gain.value = 0;
      roll.connect(lp).connect(this.rollGain).connect(this.sfx);
      roll.start(0, 0.2);
      this.rollSrc = roll;

      // crowd beds: murmur + audience texture, faded between "chatter" and "hush"
      this.crowdBed = ctx.createGain();
      this.crowdBed.gain.value = 0;
      this.crowdBed.connect(this.crowdBus);
      for (const [f, g] of [['murmur', 0.5], ['audience-coughs', 0.22]]) {
        const s = ctx.createBufferSource();
        s.buffer = this.buf[f];
        s.loop = true;
        const gg = ctx.createGain();
        gg.gain.value = g * (0.6 / this.peak(f));
        s.connect(gg).connect(this.crowdBed);
        s.start(0, Math.random() * this.buf[f].duration);
      }
    },
    peak(f) {
      const x = this.buf[f].getChannelData(0);
      let pk = 1e-4;
      for (let i = 0; i < x.length; i += 7) pk = Math.max(pk, Math.abs(x[i]));
      return pk;
    },
    updateRoll(balls) {
      if (!this.ready) return;
      let sum = 0;
      let max = 0;
      for (const b of balls) {
        if (!b.on || !b.moving) continue;
        const v = Math.hypot(b.vx, b.vz);
        sum += v;
        max = Math.max(max, v);
      }
      const t = this.ctx.currentTime;
      const target = this.on && this.layers.roll ? Math.min(0.5, 0.16 * sum) : 0;
      this.rollGain.gain.setTargetAtTime(target, t, 0.06);
      this.rollSrc.playbackRate.setTargetAtTime(0.75 + 0.35 * Math.min(1, max / 2), t, 0.1);
    },

    // ---- crowd ----
    crowdMood(mood) {
      if (!this.ready || this.mood === mood) return;
      this.mood = mood;
      const level = mood === 'chatter' ? 0.32 : mood === 'hush' ? 0.035 : 0;
      this.crowdBed.gain.setTargetAtTime(level, this.ctx.currentTime, mood === 'hush' ? 0.5 : 1.2);
    },
    applause(kind) {
      if (!this.active() || !this.layers.crowd) return;
      if (kind === 'small') this.play(pick(SPRITES.applauseSmall), { gain: 0.32, bus: this.crowdBus, fade: 1.2 });
      if (kind === 'polite') this.play(SPRITES.applausePolite[0], { gain: 0.42, bus: this.crowdBus, fade: 2.5 });
      if (kind === 'big') this.play(SPRITES.applauseBig[0], { gain: 0.55, bus: this.crowdBus, fade: 4 });
    },

    // ---- referee ----
    pickVoice() {
      if (!('speechSynthesis' in window)) return;
      const vs = speechSynthesis.getVoices();
      const gb = vs.filter((v) => /en[-_]GB/i.test(v.lang));
      this.voice = gb.find((v) => /male|george|ryan|daniel|arthur/i.test(v.name) && !/female/i.test(v.name))
        || gb[0] || vs.find((v) => /^en/i.test(v.lang)) || null;
    },
    say(text, delay = 0) {
      if (!this.active() || !this.layers.referee || !('speechSynthesis' in window)) return;
      setTimeout(() => {
        if (!this.active() || !this.layers.referee) return;
        const u = new SpeechSynthesisUtterance(text);
        if (this.voice) u.voice = this.voice;
        u.lang = this.voice ? this.voice.lang : 'en-GB';
        u.rate = 0.9;
        u.pitch = 0.9;
        u.volume = 0.85;
        speechSynthesis.speak(u);
      }, delay);
    },
    foulCall(penalty) { this.say(`Foul. ${WORDS[penalty] || penalty}.`, 250); },
  };

  Sound.loadPrefs();
  S.Sound = Sound;
})();
