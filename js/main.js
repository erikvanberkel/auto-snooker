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

  const Sound = S.Sound;

  function main(addons) {
    const canvas = document.getElementById('c');
    const view = S.Scene.create(canvas, addons);
    const { renderer, scene, camera } = view;
    const atmos = S.Atmosphere.build(scene, { rig: view.crowd.rig });
    const post = S.Post.create(renderer, scene, camera, addons);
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
      post.setSize(w, h);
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
    G.addons = addons;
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
    const togglePause = () => {
      G.paused = !G.paused;
      pauseBtn.textContent = G.paused ? 'Resume' : 'Pause';
      if (Sound.ready) G.paused ? Sound.ctx.suspend() : Sound.ctx.resume();
      if ('speechSynthesis' in window) G.paused ? speechSynthesis.pause() : speechSynthesis.resume();
    };
    pauseBtn.addEventListener('click', togglePause);
    const sndBtn = $('sound');
    const layerBtns = document.querySelectorAll('[data-layer]');
    const syncSoundUi = () => {
      sndBtn.textContent = Sound.failed ? 'Sound unavailable' : Sound.on ? 'Sound on' : 'Sound off';
      sndBtn.classList.toggle('on', Sound.on && !Sound.failed);
      $('soundHint').classList.toggle('show', Sound.on && !Sound.failed && !Sound.running());
      layerBtns.forEach((b) => {
        b.classList.toggle('on', Sound.layers[b.dataset.layer]);
        b.disabled = !Sound.on;
      });
    };
    sndBtn.addEventListener('click', () => {
      // while sound is on but still waiting for the first gesture, this click just starts it
      if (Sound.on && !Sound.running()) Sound.unlock();
      else if (!Sound.failed) Sound.setEnabled(!Sound.on);
      syncSoundUi();
    });
    // sound is on by default: load it now, start it at the first click or key press
    Sound.onState = syncSoundUi;
    Sound.init().then(syncSoundUi);
    for (const evt of ['pointerdown', 'keydown', 'touchstart']) {
      window.addEventListener(evt, () => Sound.unlock(), { capture: true });
    }
    layerBtns.forEach((b) => b.addEventListener('click', () => {
      Sound.setLayer(b.dataset.layer, !Sound.layers[b.dataset.layer]);
      syncSoundUi();
    }));
    syncSoundUi();
    Sound.camera = camera;

    const humor = S.Humor.create(scene, {
      say: (t, c) => say(t, c), referee: (t) => Sound.say(t), sound: Sound, R: C.R, ladsPos: view.crowd.ladsCentre,
    });
    G.humor = humor;
    const fun = (type, ctx) => humor.onEvent(type, ctx);

    // audience: realistic 3D people (default), crowd photo, or off; remembered;
    // independent of the crowd sound layer
    const AUD_MODES = ['3d', 'photo', 'off'];
    const AUD_LABEL = { photo: 'Audience: photo', '3d': 'Audience: 3D', off: 'Audience off' };
    const audBtn = $('audience');
    const setAudience = (mode) => {
      view.crowd.setMode(mode);
      audBtn.textContent = AUD_LABEL[mode];
      audBtn.classList.toggle('on', mode !== 'off');
      try { localStorage.setItem('snooker.audience', mode); } catch (e) { /* ignore */ }
    };
    const nextAudience = () => setAudience(AUD_MODES[(AUD_MODES.indexOf(view.crowd.getMode()) + 1) % AUD_MODES.length]);
    let savedAudience = null;
    try { savedAudience = localStorage.getItem('snooker.audience'); } catch (e) { /* ignore */ }
    setAudience(AUD_MODES.includes(savedAudience) ? savedAudience : '3d');
    // the realistic people load in the background and replace the stand-in spectators
    S.People.load(addons.FBXLoader)
      .then((lib) => {
        view.crowd.attachPeople(lib);
        console.log(`[snooker] ${view.crowd.count} realistic spectators seated (${lib.avatars.length} avatars)`);
      })
      .catch((e) => console.warn('[snooker] realistic people could not be loaded; keeping the stand-ins', e));
    audBtn.addEventListener('click', nextAudience);

    // effects (depth of field, bloom, film look) on/off, remembered
    const fxBtn = $('effects');
    const setEffects = (on) => {
      post.enabled = on;
      fxBtn.textContent = on ? 'Effects on' : 'Effects off';
      fxBtn.classList.toggle('on', on);
      try { localStorage.setItem('snooker.effects', on ? '1' : '0'); } catch (e) { /* ignore */ }
    };
    let savedFx = null;
    try { savedFx = localStorage.getItem('snooker.effects'); } catch (e) { /* ignore */ }
    setEffects(savedFx !== '0');
    fxBtn.addEventListener('click', () => setEffects(!post.enabled));

    // humour (quips, the moth, phones in the crowd) on/off, remembered
    const funBtn = $('fun');
    const setFun = (on) => {
      humor.setEnabled(on);
      funBtn.textContent = on ? 'Fun on' : 'Fun off';
      funBtn.classList.toggle('on', on);
      try { localStorage.setItem('snooker.fun', on ? '1' : '0'); } catch (e) { /* ignore */ }
    };
    let savedFun = null;
    try { savedFun = localStorage.getItem('snooker.fun'); } catch (e) { /* ignore */ }
    setFun(savedFun !== '0');
    funBtn.addEventListener('click', () => setFun(!humor.isEnabled()));
    window.addEventListener('keydown', (e) => {
      if (e.key === ' ') { togglePause(); e.preventDefault(); }
      const modes = ['tv', 'hands', 'top', 'free'];
      if (e.key === 'c') setCam(modes[(modes.indexOf(director.mode) + 1) % modes.length]);
      if (['1', '2', '3', '4'].includes(e.key)) setSpeed([0.5, 1, 2, 4][Number(e.key) - 1]);
      if (e.key === 'a') nextAudience();
      if (e.key === 'e') setEffects(!post.enabled);
      if (e.key === 'f') setFun(!humor.isEnabled());
      // backtick hides or shows the settings (matched by the physical key too, since on
      // US-International keyboards the backtick is a dead key); H the game info
      if (e.code === 'Backquote' || e.key === '`') document.body.classList.toggle('nosettings');
      if (e.key === 'h') document.body.classList.toggle('noinfo');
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
      Sound.say(`${PLAYERS[G.state.current].name} to break off.`, 900);
      G.snookersCalled = [false, false];
      G.phase = 'intro';
      G.timer = 2.4;
    }

    function startThink() {
      G.phase = 'think';
      G.thinkT = 0;
      G.result = null;
      G.gen = S.Bot.plan(G.state, G.balls, PLAYERS[G.state.current].bot);
      humor.player = PLAYERS[G.state.current].name;
      humor.onThink(G.balls[0]);
    }

    function startShot(res) {
      if (res.place) Object.assign(G.balls[0], { x: res.place.x, z: res.place.z, on: true, pocket: -1 });
      G.plan = res.plan;
      const pl = handsFor(G.state.current);
      G.playerSide = pl.side;
      G.playerHands = [pl.gripHand, pl.bridgeHand];
      G.ev = null;
      G.hitIdx = 0;
      G.rolling = false;
      const cb = G.balls[0];
      G.anim = new S.Director.ShotAnim(pl, cb, res.shot, () => {
        G.ev = P.newEvents(true);
        P.strike(G.balls, res.shot);
        G.rolling = true;
        G.acc = 0;
        Sound.cueHit(res.shot.speed, cb.x, cb.z);
      }, G.balls, {
        chalk: Math.random() < 0.45,
        onChalk: (tip) => Sound.chalk(tip.x, tip.z),
      });
      G.phase = 'shot';
    }

    // the crowd claps (visible) and is heard (when sound is on)
    const applaud = (kind) => {
      Sound.applause(kind);
      view.crowd.applause(kind);
    };
    const KIND_LABEL = (b) => (b.kind === 'red' ? 'red' : b.kind);
    function judge() {
      const st = G.state;
      const me = st.current;
      const name = PLAYERS[me].name;
      const other = PLAYERS[1 - me].name;
      const j = Rules.judge(st, G.balls, G.ev);
      const onBefore = st.on;
      const wasBreak = st.breakOff;
      const brkBefore = st.brk;
      const res = Rules.apply(st, G.balls, j);
      G.potAnims.clear();
      if (j.foul) {
        say(`Foul by ${name}: ${j.reasons.join(', ')}. ${j.penalty} to ${other}`, 'foul');
        banner(`Foul<small>${j.penalty} points to ${other}</small>`, 1.8);
        Sound.foulCall(j.penalty);
        view.crowd.react('foul');
        fun(j.cuePotted ? 'inoff' : 'foul', { p: name, o: other });
      } else if (j.points > 0) {
        const what = j.legalPots.map(KIND_LABEL).join(' + ');
        say(`${name} pots the ${what} (+${j.points}) · break ${st.brk}`, 'pot');
        if (brkBefore < 100 && st.brk >= 100) {
          say(`Century break for ${name}!`, 'sys');
          applaud('big');
          fun('century', { p: name, o: other });
        } else if (brkBefore < 50 && st.brk >= 50) {
          applaud('polite');
          fun('fifty', { p: name, o: other });
        } else if (G.plan && G.plan.kind !== 'pot' && !wasBreak) {
          fun('fluke', { p: name, o: other }); // potted while playing safe
        } else if (G.plan && G.plan.kind === 'pot' && G.plan.prob > 0 && G.plan.prob < 0.5) {
          applaud('small'); // a difficult pot
          fun('pot', { p: name, o: other });
        }
      } else if (wasBreak) {
        say(`${name} breaks off`, 'safe');
        fun('breakoff', { p: name, o: other });
      } else if (G.plan && G.plan.kind === 'pot' && G.plan.prob > 0) {
        const missed = onBefore === 'color' ? G.plan.target : onBefore;
        say(`${name} misses the ${missed}`, 'miss');
        view.crowd.react('miss');
        fun('miss', { p: name, o: other, ball: missed });
      } else {
        say(`${name} plays safe`, 'safe');
        fun('safety', { p: name, o: other });
      }
      if (!res.cont && !res.frameOver && brkBefore >= 30) applaud('polite');
      if (res.respotBlack) {
        Sound.say('Re-spotted black.', 400);
        fun('respot');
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
        applaud('big');
        setTimeout(() => Sound.cueDown(), 1400);
        fun('frame', { p: PLAYERS[w].name, o: PLAYERS[1 - w].name });
      } else {
        G.phase = 'between';
        G.timer = 0.45;
        const cur = st.current;
        if (!G.snookersCalled[cur] && st.scores[1 - cur] - st.scores[cur] > Rules.pointsRemaining(st, G.balls)) {
          G.snookersCalled[cur] = true;
          Sound.say('Snookers required.', 700);
          say(`${PLAYERS[cur].name} needs snookers`, 'sys');
          fun('snookers', { p: PLAYERS[cur].name, o: PLAYERS[1 - cur].name });
        }
      }
    }

    // ---------- per-frame updates ----------
    const tmpQ = new THREE.Quaternion();
    const crowdFocus = new THREE.Vector3();
    const crowdLook = { ball: crowdFocus, player: new THREE.Vector3(), mix: 0 };
    const handAt = new THREE.Vector3();
    const phoneAt = new THREE.Vector3();
    const DOWN_PHASES = new Set(['settle', 'feather', 'hold', 'address', 'backswing', 'pause', 'strike']);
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
        if (h.type === 'ball') Sound.ballHit(h.speed, h.x, h.z);
        else if (h.type === 'cushion') Sound.cushion(h.speed, h.x, h.z);
        else if (h.type === 'pot') {
          const pk = P.TABLE.pockets[h.pocket];
          Sound.pocket(pk.holeX, pk.holeZ);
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
        if (G.result && G.thinkT > 0.6 && !humor.blocking()) startShot(G.result); // wait for the moth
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
      // the lamp canopy is drawn only when the camera is below it, so high views see the table
      if (camera.position.y < 0.93) camera.layers.enable(1);
      else camera.layers.disable(1);
      const cb = G.balls[0];
      crowdFocus.set(cb.on ? cb.x : 0, 0, cb.on ? cb.z : 0);
      // until the cue ball is struck the player is the centre of attention (chalking, getting
      // down, feathering), roughly between the two hands; then everyone follows the cue ball
      crowdLook.mix = 0;
      if (anim && !anim.impacted && G.playerHands) {
        crowdLook.player.set(0, 0, 0);
        for (const h of G.playerHands) crowdLook.player.add(h.bones[0].getWorldPosition(handAt));
        crowdLook.player.multiplyScalar(0.5).y += 0.12;
        crowdLook.mix = 1;
      }
      // the audience concentrates while the player is down on the shot
      const down = G.phase === 'shot' && G.anim && DOWN_PHASES.has(G.anim.phase);
      view.crowd.setMood(down ? 'tense' : 'neutral');
      phoneAt.set((Math.random() - 0.5) * 8, 0, Math.random() < 0.5 ? 4.6 : -4.6);
      humor.update(G.paused ? 0 : dtReal, down, phoneAt);
      view.crowd.update(G.paused ? 0 : dtReal, crowdFocus, crowdLook);
      Sound.updateRoll(G.balls);
      Sound.crowdMood(G.phase === 'shot' && G.anim && G.anim.phase !== 'retreat' ? 'hush' : 'chatter');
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
    const focusPt = new THREE.Vector3();
    let last = performance.now();
    function loop(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (G.phase !== 'loading' && G.phase !== 'debug') update(dt);
      else if (G.phase === 'debug') controls.update();
      // keep the action in focus: the cue ball while it is in play, else what the camera looks at
      const cb = G.balls[0];
      if (director.mode === 'free' || G.phase === 'debug') focusPt.copy(controls.target);
      else if (cb.on) focusPt.set(cb.x, 0.03, cb.z);
      else focusPt.copy(director.look);
      post.setFocus(camera.position.distanceTo(focusPt), dt);
      atmos.update(G.paused ? 0 : dt);
      post.render(dt);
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
