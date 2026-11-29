// Game loop: bots take turns, hands perform each shot, rules referee the frame.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const C = S.C;
  const P = S.Physics;
  const Rules = S.Rules;

  const PLAYERS = [
    { name: 'Vega', hand: 'right', skin: 0xe2ae92, nail: 0xe3ada0, cue: 0,
      bot: { sigma: 0.0008, powerSigma: 0.03, spinSigma: 0.06, safetyAbove: 0.45 } },
    { name: 'Orion', hand: 'left', skin: 0x8a5638, nail: 0xc08e7c, cue: 1,
      bot: { sigma: 0.0009, powerSigma: 0.035, spinSigma: 0.08, safetyAbove: 0.5 } },
  ];

  // ---------- synthesized sound ----------
  const SND = {
    ctx: null, on: false, buf: null,
    ensure() {
      if (!this.ctx) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        const n = this.ctx.sampleRate * 0.5;
        this.buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
        const d = this.buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    },
    env(gain, dur) {
      const g = this.ctx.createGain();
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.connect(this.ctx.destination);
      return g;
    },
    burst(freq, q, dur, gain, type = 'bandpass') {
      const s = this.ctx.createBufferSource();
      s.buffer = this.buf;
      const f = this.ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      s.connect(f).connect(this.env(gain, dur));
      s.start();
      s.stop(this.ctx.currentTime + dur + 0.02);
    },
    tone(freq, dur, gain) {
      const o = this.ctx.createOscillator();
      o.frequency.value = freq;
      o.connect(this.env(gain, dur));
      o.start();
      o.stop(this.ctx.currentTime + dur + 0.02);
    },
    ball(v) { if (!this.on || v < 0.04) return; const g = Math.min(1, v / 2.5) * 0.7; this.burst(3600, 1.4, 0.025, g); this.tone(2400 + Math.random() * 500, 0.04, g * 0.35); },
    cue(v) { if (!this.on) return; this.burst(1500, 1.1, 0.035, 0.35 + v * 0.08); this.tone(650, 0.05, 0.2); },
    cushion(v) { if (!this.on || v < 0.08) return; this.burst(240, 0.8, 0.09, Math.min(1, v / 2) * 0.6, 'lowpass'); },
    pot() { if (!this.on) return; this.tone(95, 0.22, 0.5); this.burst(420, 0.7, 0.18, 0.3, 'lowpass'); },
  };

  function main(addons) {
    const canvas = document.getElementById('c');
    const view = S.Scene.create(canvas, addons);
    const { renderer, scene, camera } = view;
    const controls = new addons.OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.maxPolarAngle = 1.52;
    controls.minDistance = 0.08;
    controls.maxDistance = 7;
    controls.enabled = false;
    const director = new S.Director.CameraDirector(camera, controls);
    const params = new URLSearchParams(location.search);

    const resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', resize);
    resize();

    const G = {
      balls: P.createBalls(), state: null, frames: [0, 0], frameNo: 0, phase: 'loading', timer: 0,
      gen: null, result: null, thinkT: 0, anim: null, ev: null, hitIdx: 0, rolling: false,
      speed: 1, paused: false, acc: 0, potAnims: new Map(), players: PLAYERS, director,
    };
    window.G = G;
    G.view = view;
    G.controls = controls;
    const $ = (id) => document.getElementById(id);

    // ---------- UI ----------
    const feed = [];
    function say(msg, cls = '') {
      feed.unshift({ msg, cls });
      feed.length = Math.min(feed.length, 6);
      $('feed').innerHTML = feed.map((f, i) => `<div class="${f.cls}" style="opacity:${1 - i * 0.14}">${f.msg}</div>`).join('');
    }
    let bannerT = 0;
    function banner(msg, secs = 2.5) {
      $('banner').innerHTML = msg;
      $('banner').classList.add('show');
      bannerT = secs;
    }
    function updateHud() {
      const st = G.state;
      if (!st) return;
      for (const i of [0, 1]) {
        $(`p${i}`).classList.toggle('active', st.current === i && !st.frameOver);
        $(`s${i}`).textContent = st.scores[i];
        $(`f${i}`).textContent = G.frames[i];
      }
      $('frn').textContent = G.frameNo;
      $('brk').textContent = st.brk > 0 ? `Break ${st.brk}` : '';
      const on = st.on === 'color' ? 'colour' : st.on;
      const dotColor = st.on === 'color' ? 'conic-gradient(#f0bd16,#0b6a33,#6b3817,#0d3fae,#f08bb0,#111,#f0bd16)' : '#' + C.BALL_COLORS[st.on === 'red' ? 'red' : st.on].toString(16).padStart(6, '0');
      $('on').innerHTML = `On: <i style="background:${dotColor}"></i>${on}`;
      $('rem').textContent = `Remaining ${Rules.pointsRemaining(st, G.balls)}`;
      $('think').classList.toggle('show', G.phase === 'think');
      $('think').textContent = `${PLAYERS[st.current].name} is thinking…`;
    }

    const camButtons = document.querySelectorAll('[data-cam]');
    const setCam = (m) => {
      director.setMode(m);
      camButtons.forEach((b) => b.classList.toggle('on', b.dataset.cam === m));
    };
    camButtons.forEach((b) => b.addEventListener('click', () => setCam(b.dataset.cam)));
    const speedButtons = document.querySelectorAll('[data-speed]');
    const setSpeed = (v) => {
      G.speed = v;
      speedButtons.forEach((b) => b.classList.toggle('on', Number(b.dataset.speed) === v));
    };
    speedButtons.forEach((b) => b.addEventListener('click', () => setSpeed(Number(b.dataset.speed))));
    const pauseBtn = $('pause');
    const togglePause = () => { G.paused = !G.paused; pauseBtn.textContent = G.paused ? 'Resume' : 'Pause'; };
    pauseBtn.addEventListener('click', togglePause);
    const sndBtn = $('sound');
    sndBtn.addEventListener('click', () => {
      SND.ensure();
      SND.on = !SND.on;
      sndBtn.textContent = SND.on ? 'Sound on' : 'Sound off';
      sndBtn.classList.toggle('on', SND.on);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === ' ') { togglePause(); e.preventDefault(); }
      const modes = ['tv', 'hands', 'top', 'free'];
      if (e.key === 'c') setCam(modes[(modes.indexOf(director.mode) + 1) % modes.length]);
      if (['1', '2', '3', '4'].includes(e.key)) setSpeed([0.5, 1, 2, 4][Number(e.key) - 1]);
    });

    // ---------- players' hands ----------
    let hands;
    function handsFor(i) {
      const pl = PLAYERS[i];
      const right = pl.hand === 'right';
      const gripHand = right ? hands.right : hands.left;
      const bridgeHand = right ? hands.left : hands.right;
      for (const h of [gripHand, bridgeHand]) h.setTone(pl.skin, pl.nail);
      view.cues.forEach((c, k) => { c.visible = false; c.userData.active = k === pl.cue; });
      return { gripHand, bridgeHand, cue: view.cues[pl.cue], side: right ? 1 : -1 };
    }
    function hideHands() {
      for (const h of [hands.left, hands.right]) h.mesh.visible = false;
      view.cues.forEach((c) => { c.visible = false; });
    }

    // ---------- flow ----------
    function startFrame() {
      G.frameNo++;
      P.rack(G.balls);
      G.potAnims.clear();
      G.state = Rules.newFrame((G.frameNo - 1) % 2);
      banner(`Frame ${G.frameNo}<small>${PLAYERS[G.state.current].name} to break off</small>`, 2.6);
      say(`Frame ${G.frameNo}: ${PLAYERS[G.state.current].name} breaks off`, 'sys');
      G.phase = 'intro';
      G.timer = 2.4;
    }

    function startThink() {
      G.phase = 'think';
      G.thinkT = 0;
      G.result = null;
      G.gen = S.Bot.plan(G.state, G.balls, PLAYERS[G.state.current].bot);
    }

    function startShot(res) {
      if (res.place) Object.assign(G.balls[0], { x: res.place.x, z: res.place.z, on: true, pocket: -1 });
      G.plan = res.plan;
      const pl = handsFor(G.state.current);
      G.playerSide = pl.side;
      G.ev = null;
      G.hitIdx = 0;
      G.rolling = false;
      G.anim = new S.Director.ShotAnim(pl, G.balls[0], res.shot, () => {
        G.ev = P.newEvents(true);
        P.strike(G.balls, res.shot);
        G.rolling = true;
        G.acc = 0;
        SND.cue(res.shot.speed);
      }, G.balls);
      G.phase = 'shot';
    }

    const KIND_LABEL = (b) => (b.kind === 'red' ? 'red' : b.kind);
    function judge() {
      const st = G.state;
      const me = st.current;
      const name = PLAYERS[me].name;
      const other = PLAYERS[1 - me].name;
      const j = Rules.judge(st, G.balls, G.ev);
      const onBefore = st.on;
      const wasBreak = st.breakOff;
      const res = Rules.apply(st, G.balls, j);
      G.potAnims.clear();
      if (j.foul) {
        say(`Foul by ${name}: ${j.reasons.join(', ')}. ${j.penalty} to ${other}`, 'foul');
        banner(`Foul<small>${j.penalty} points to ${other}</small>`, 1.8);
      } else if (j.points > 0) {
        const what = j.legalPots.map(KIND_LABEL).join(' + ');
        say(`${name} pots the ${what} (+${j.points}) · break ${st.brk}`, 'pot');
      } else if (wasBreak) {
        say(`${name} breaks off`, 'safe');
      } else if (G.plan && G.plan.kind === 'pot' && G.plan.prob > 0) {
        say(`${name} misses the ${onBefore === 'color' ? G.plan.target : onBefore}`, 'miss');
      } else {
        say(`${name} plays safe`, 'safe');
      }
      if (res.respotBlack) {
        banner('Scores level<small>Re-spotted black</small>', 2.5);
        say('Scores level — the black is re-spotted', 'sys');
      }
      if (res.frameOver) {
        const w = st.winner;
        G.frames[w]++;
        banner(`${PLAYERS[w].name} wins frame ${G.frameNo}<small>${st.scores[w]} – ${st.scores[1 - w]} · high break ${st.highBreak[w]}</small>`, 5);
        say(`${PLAYERS[w].name} takes frame ${G.frameNo} ${st.scores[w]}–${st.scores[1 - w]}`, 'sys');
        G.phase = 'frameEnd';
        G.timer = 5.5;
      } else {
        G.phase = 'between';
        G.timer = 0.45;
      }
    }

    // ---------- per-frame updates ----------
    const tmpQ = new THREE.Quaternion();
    const tmpV = new THREE.Vector3();
    function syncBalls(dt) {
      const pockets = P.TABLE.pockets;
      G.balls.forEach((b, i) => {
        const m = view.balls[i];
        if (b.on) {
          m.visible = true;
          m.position.set(b.x, C.R, b.z);
          const w = Math.hypot(b.wx, b.wz);
          if (w > 1e-5 && dt > 0) {
            tmpV.set(b.wz, 0, -b.wx).normalize();
            tmpQ.setFromAxisAngle(tmpV, (w / C.R) * dt);
            m.quaternion.premultiply(tmpQ);
          }
          return;
        }
        const pa = G.potAnims.get(i);
        if (!pa) { m.visible = false; return; }
        pa.t += dt;
        const u = Math.min(1, pa.t / 0.32);
        const pk = pockets[pa.pocket];
        m.visible = u < 1;
        m.position.set(pa.x + (pk.holeX - pa.x) * u, C.R - 0.075 * u * u, pa.z + (pk.holeZ - pa.z) * u);
      });
    }

    function stepPhysics(dt) {
      G.acc += dt;
      let n = 0;
      while (G.acc >= C.DT && n < 4000) {
        P.step(G.balls, C.DT, G.ev);
        G.acc -= C.DT;
        n++;
        if (!P.anyMoving(G.balls)) { G.rolling = false; G.acc = 0; break; }
      }
      const hits = G.ev.hits;
      for (; G.hitIdx < hits.length; G.hitIdx++) {
        const h = hits[G.hitIdx];
        if (h.type === 'ball') SND.ball(h.speed);
        else if (h.type === 'cushion') SND.cushion(h.speed);
        else if (h.type === 'pot') {
          SND.pot();
          const b = G.balls[h.id];
          G.potAnims.set(h.id, { t: 0, x: b.x, z: b.z, pocket: h.pocket });
        }
      }
      if (G.ev.time > 25) { // safety net: stop anything still creeping
        for (const b of G.balls) { b.vx = b.vz = b.wx = b.wz = 0; b.moving = false; }
        G.rolling = false;
      }
    }

    function update(dtReal) {
      if (bannerT > 0) {
        bannerT -= dtReal;
        if (bannerT <= 0) $('banner').classList.remove('show');
      }
      const dt = G.paused ? 0 : dtReal * G.speed;
      if (G.phase === 'intro' || G.phase === 'between') {
        G.timer -= dt;
        if (G.timer <= 0) startThink();
      } else if (G.phase === 'frameEnd') {
        G.timer -= dt;
        if (G.timer <= 0) startFrame();
      } else if (G.phase === 'think' && !G.paused) {
        G.thinkT += dt;
        const t0 = performance.now();
        while (!G.result && performance.now() - t0 < 11) {
          const r = G.gen.next();
          if (r.done) G.result = r.value;
        }
        if (G.result && G.thinkT > 0.6) startShot(G.result);
      } else if (G.phase === 'shot') {
        G.anim.update(dt);
        if (G.rolling) stepPhysics(dt);
        if (G.anim.done && G.anim.impacted && !G.rolling) {
          hideHands();
          judge();
        }
      }
      syncBalls(G.rolling || G.potAnims.size ? dt : 0);
      const anim = G.phase === 'shot' ? G.anim : null;
      const rollingView = anim && (anim.impacted || G.rolling) && anim.phase !== 'follow';
      director.update(dtReal, anim, rollingView, G.playerSide || 1);
      updateHud();
    }

    // ---------- debug: freeze a shot at address to inspect the hands ----------
    function debugSetup(which) {
      G.state = Rules.newFrame(0);
      const pl = handsFor(which === 'orion' ? 1 : 0);
      G.playerSide = pl.side;
      Object.assign(G.balls[0], { x: -0.6, z: 0.15, on: true });
      const anim = new S.Director.ShotAnim(pl, G.balls[0], { dirX: 1, dirZ: 0.18, speed: 2.2, spin: 0.3 }, () => {}, G.balls);
      const t = anim.timeline.find((s) => s.name === 'address').t0 + 0.01;
      anim.update(t);
      G.anim = anim;
      G.phase = 'debug';
      setCam('free');
      const focus = params.get('focus') === 'grip' ? anim.anchor : new THREE.Vector3(anim.bridge.x, 0.03, anim.bridge.z);
      controls.target.copy(focus);
      camera.position.copy(focus).add(new THREE.Vector3(0.12, 0.22, 0.32));
      controls.update();
    }

    // ---------- boot ----------
    let last = performance.now();
    function loop(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (G.phase !== 'loading' && G.phase !== 'debug') update(dt);
      else if (G.phase === 'debug') controls.update();
      renderer.render(scene, camera);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
    syncBalls(0);
    setTimeout(() => {
      const t0 = performance.now();
      hands = S.Hands.create();
      G.hands = hands;
      for (const h of [hands.left, hands.right]) { scene.add(h.mesh); h.mesh.visible = false; }
      console.log(`[snooker] hands sculpted in ${(performance.now() - t0).toFixed(0)} ms`);
      $('loading').classList.add('gone');
      if (params.has('debug')) debugSetup(params.get('debug'));
      else startFrame();
    }, 60);
  }

  S.main = main;
})();
