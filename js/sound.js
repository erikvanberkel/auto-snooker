// Sound engine: real recordings (see sounds/CREDITS.md) cut into sprites, placed in the
// stereo field relative to the camera, plus a referee voice via speech synthesis.
// Three layers can be toggled independently: crowd, ball roll, referee.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});

  const FILES = [
    'single-hit-dry', 'percussive-hits', 'potting', 'ball-ball', 'hit-and-sink',
    'chalk', 'rolling', 'cue-on-table', 'murmur', 'audience-coughs',
    'applause-small', 'applause-short', 'applause-polite', 'applause-big',
  ];
  // [file, start s, duration s] — event positions found by onset/spectral analysis of each clip.
  // Every click/cue sprite must hold exactly one impact: windows that also caught a second hit
  // were heard as an echo.
  const SPRITES = {
    // ball on ball: one dry recording of two billiard balls; ballHit() varies pitch, level and tone
    click: [['single-hit-dry', 0, 0.08]],
    // cue tip on ball: a single hit, cut before the recording's second ball contact, plus two
    // clean hits that cueHit() plays lower and duller
    cue: [['ball-ball', 0, 0.07], ['percussive-hits', 13.17, 0.12], ['percussive-hits', 16.205, 0.12]],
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
    on: true, // on by default; browsers still hold audio back until the first click or key press
    layers: { crowd: true, roll: true, referee: true },
    buf: {}, camera: null, voice: null,

    loadPrefs() {
      try {
        const p = JSON.parse(localStorage.getItem('snooker.sound') || '{}');
        Object.assign(this.layers, p.layers || {});
        if (typeof p.on === 'boolean') this.on = p.on;
      } catch (e) { /* ignore */ }
    },
    savePrefs() {
      try { localStorage.setItem('snooker.sound', JSON.stringify({ on: this.on, layers: this.layers })); } catch (e) { /* ignore */ }
    },

    async init() {
      if (this.ready || this.loading) return;
      this.loading = true;
      const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
      ctx.onstatechange = () => this.onState && this.onState();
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
      this.savePrefs();
      this.unlock();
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
    // Audio can only start after a user gesture; call this from any click/key handler.
    unlock() {
      if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    },
    running() { return !!this.ctx && this.ctx.state === 'running'; },
    // nothing is scheduled while the context is suspended, or it would all fire at once on unlock
    active() { return this.ready && this.on && this.running(); },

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
      this.play(pick(SPRITES.cue), { gain: (0.35 + 0.65 * k) * att, rate: 0.84 + Math.random() * 0.06, lp: 1800 + 5000 * k, pan, fade: 0.02 });
      this.synthThump(210, 140, 0.05, 0.12 * (0.4 + k) * att, pan); // leather tip body
    },
    ballHit(v, x, z) {
      if (!this.active() || v < 0.03) return;
      const { pan, att } = this.spatial(x, z);
      const k = Math.min(1, v / 2.2);
      this.play(SPRITES.click[0], {
        gain: Math.pow(k, 0.85) * att,
        rate: 0.94 + Math.random() * 0.12,
        lp: 1800 + 15000 * Math.pow(Math.min(1, v / 1.4), 1.5),
        pan,
      });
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
    // a generic two-tone mobile ringtone from somewhere in the stands
    phone(x, z) {
      if (!this.active()) return;
      const ctx = this.ctx;
      const { pan, att } = this.spatial(x, z);
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      const g = ctx.createGain();
      g.gain.value = 0.07 * Math.max(0.4, att);
      const speaker = ctx.createBiquadFilter(); // a small phone speaker
      speaker.type = 'bandpass';
      speaker.frequency.value = 1500;
      speaker.Q.value = 0.7;
      speaker.connect(g).connect(p).connect(this.sfx);
      const t0 = ctx.currentTime + 0.05;
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < 8; i++) {
          const o = ctx.createOscillator();
          o.type = 'square';
          o.frequency.value = i % 2 ? 1318 : 1046;
          const e = ctx.createGain();
          const s = t0 + r * 1.1 + i * 0.1;
          e.gain.setValueAtTime(0, s);
          e.gain.linearRampToValueAtTime(1, s + 0.005);
          e.gain.setValueAtTime(1, s + 0.08);
          e.gain.linearRampToValueAtTime(0, s + 0.09);
          o.connect(e).connect(speaker);
          o.start(s);
          o.stop(s + 0.1);
        }
      }
    },
    cueDown() {
      if (!this.active()) return;
      this.play(SPRITES.cueDown[0], { gain: 0.35, lp: 5000 });
    },

    // ---- rolling: a looped recording, level follows the moving balls ----
    startBeds() {
      const ctx = this.ctx;
      // The rolling recording ends with the ball knocking into something (0.66 s on); looping
      // across that replayed the knock every cycle and was heard as an echo after each hit.
      // Build a seamless texture from short overlapping grains of the clean part only.
      const x = this.buf.rolling.getChannelData(0);
      const sr = this.buf.rolling.sampleRate;
      const a = Math.floor(0.28 * sr);
      const b = Math.floor(0.63 * sr);
      const G = Math.floor(0.2 * sr);
      const N = Math.floor(4 * sr);
      const tex = ctx.createBuffer(1, N + G, sr);
      const out = tex.getChannelData(0);
      for (let pos = 0; pos < N; pos += G >> 1) {
        const st = a + Math.floor(Math.random() * (b - a - G));
        for (let i = 0; i < G; i++) out[pos + i] += x[st + i] * Math.sin((Math.PI * i) / G) ** 2;
      }
      for (let i = 0; i < G; i++) out[i] += out[N + i]; // wrap the overlap so the loop seam is smooth
      let rms = 0;
      for (let i = 0; i < N; i++) rms += out[i] * out[i];
      rms = Math.sqrt(rms / N);
      for (let i = 0; i < N; i++) out[i] *= 0.06 / rms;
      const roll = ctx.createBufferSource();
      roll.buffer = tex;
      roll.loop = true;
      roll.loopStart = 0;
      roll.loopEnd = N / sr;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700; // a soft rumble, not the clatter of the recording
      this.rollGain = ctx.createGain();
      this.rollGain.gain.value = 0;
      roll.connect(lp).connect(this.rollGain).connect(this.sfx);
      roll.start(0);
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
      // kept ~30 dB under a firm ball hit so it never smears the impacts
      const target = this.on && this.layers.roll ? Math.min(0.07, 0.025 * sum) : 0;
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
  Sound.SPRITES = SPRITES;
  S.Sound = Sound;
})();
