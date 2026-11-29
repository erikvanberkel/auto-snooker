// A little humour: dry commentator quips in the feed, a moth that settles on the cue ball
// (play waits for it), and the occasional phone going off in the crowd.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});

  const QUIPS = {
    breakoff: [
      '{p} breaks off. The reds scatter like they have heard bad news.',
      '{p} breaks off with the confidence of someone who has read the manual.',
    ],
    pot: [
      '{p} pots that from somewhere near the car park.',
      'That went in so cleanly the pocket asked for a receipt.',
      '{p} did not so much pot that as file it.',
      'A shot of rare beauty. {o} is pretending to look at the scoreboard.',
      '{p} found the pocket. The pocket looked surprised.',
      'The kind of pot you practise for twenty years and then just do.',
      '{p} makes that look easy, which is frankly rude.',
      'That ball had a family. {p} did not care.',
    ],
    fluke: [
      '{p} pots one by accident and will absolutely claim it was planned.',
      'A fluke. {p} raises a hand in apology, but not very high.',
      'Nobody, including {p}, knows how that went in.',
    ],
    miss: [
      '{p} misses the {ball}. The {ball} appears unbothered.',
      'That {ball} was in the jaws. Then it remembered a prior engagement.',
      '{p} looks at the cue as if it has been replaced by a lookalike.',
      'The {ball} rattles, considers it, and declines.',
      '{p} will be thinking about that {ball} in the car on the way home.',
      '{p} gives the cloth a long look, as if it moved.',
      '{p} blames the chalk. The chalk declines to comment.',
      'Just a fraction thick. Or thin. Either way, not in.',
      '{p} misses, and {o} tries very hard not to smile.',
      'The {ball} stays put. It has seen things.',
    ],
    foul: [
      'Foul. {p} will be replaying that one at three in the morning.',
      'The referee calls the foul in the tone of a disappointed head teacher.',
      'Foul. Even the moth saw that one.',
      'That is a foul, and {o} accepts the points with enormous dignity.',
      '{p} touched the wrong ball. It is not personal. It just happens.',
    ],
    inoff: [
      'In-off. The cue ball wanted a closer look at the pocket.',
      'The cue ball follows the red in, out of loyalty.',
    ],
    safety: [
      'Another safety. Somewhere in row seven, a spectator gently falls asleep.',
      'A tactical masterpiece. The cue ball is now somewhere in Wales.',
      'Safety. Both players are playing chess, but with worse lighting.',
      'The safety battle continues. Snacks are being rationed.',
      'Both players are now playing for a draw in a game that does not have one.',
    ],
    fifty: [
      'Fifty up for {p}. Somebody fetch {o} a cup of tea.',
      '{p} is on a run. The scorer is starting to sweat.',
    ],
    century: [
      'A century! {p} briefly considers taking up golf. Too easy.',
      'One hundred. {o} has gone very quiet, and a little pale.',
    ],
    snookers: [
      '{p} now needs snookers. And possibly a small miracle.',
    ],
    frame: [
      '{p} takes the frame. {o} takes a deep breath.',
      'Frame to {p}. {o} heads for the interval with a face like a wet weekend.',
      '{p} wins the frame. {o} inspects the tip of the cue for clues.',
    ],
    respot: [
      'Re-spotted black. Nobody in the arena is breathing.',
    ],
    phone: [
      'A phone rings in row {row}. Its owner develops a sudden interest in the ceiling.',
      'A phone goes off mid-shot. {p} does not react. {p} has seen this before.',
    ],
    moth: [
      'Play is held up by a moth. The moth is not a registered player.',
      'A moth settles on the cue ball. It is a very small spectator with a very good seat.',
    ],
  };
  // the five friends in the front row of the top-end stand; set FRIENDS to their names and
  // {f} in a line becomes one of them
  const FRIENDS = [];
  const LADS_QUIPS = {
    pot: [
      'The lads in the front row have been arguing about that exact shot since 1995.',
      'One of the lads bet a pint on that going in. He is not buying tonight.',
      'The front row nods in unison. Thirty years of nodding. They have it down perfectly.',
      'One of the lads says that is exactly how he would have played it. The other four have heard that before. Since 1994.',
    ],
    miss: [
      'In the front row, somebody says "I would have potted that." Thirty years, and he still has not.',
      'The lads in row one go quiet. First time since the nineties.',
      'The lads in the front row exchange a look that has been perfected over three decades.',
      'Somewhere in the front row, a pint changes hands. It has been doing that for thirty years.',
    ],
    fluke: [
      'Thirty years of friendship, and the front row still cannot agree whether that was a fluke.',
    ],
    foul: [
      'The five lads in the front row all point at each other. Thirty years of practice.',
    ],
    safety: [
      'A long safety battle. In the front row, the lads start a side bet on who blinks first.',
    ],
    century: [
      'The lads in the front row have seen a century before. They bring it up every Christmas.',
    ],
    frame: [
      'The lads in the front row stand up to celebrate. Two of them sit straight back down. Knees.',
      'The lads in the front row start planning where to go afterwards. Same place as 1996.',
    ],
    breakoff: [
      'The lads in the front row settle in. Same seats, same banter, thirty years running.',
    ],
    fifty: [
      'Fifty up. In the front row, the lads start the traditional argument about the best break they ever saw.',
    ],
    phone: [
      'It is one of the lads\' phones. Of course it is. It is always one of the lads.',
      'A phone rings in the front row. Four of the lads look at the fifth. Thirty years, same routine.',
    ],
  };
  // chance of a quip for routine events; rarer events always get one
  const CHANCE = { pot: 0.4, miss: 0.55, foul: 0.7, breakoff: 0.6 };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const fill = (line, ctx = {}) => line
    .replace(/\{p\}/g, ctx.p || '').replace(/\{o\}/g, ctx.o || '').replace(/\{ball\}/g, ctx.ball || 'ball')
    .replace(/\{f\}/g, () => (FRIENDS.length ? pick(FRIENDS) : 'one of the lads'));

  function mothWingTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(10, 32, 4, 20, 32, 52);
    gr.addColorStop(0, '#8a7458');
    gr.addColorStop(0.6, '#a58e6e');
    gr.addColorStop(1, '#6e5a42');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(2, 32);
    g.bezierCurveTo(10, 2, 52, 0, 62, 20);
    g.bezierCurveTo(60, 44, 30, 62, 2, 36);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(60,45,30,0.6)';
    g.beginPath();
    g.arc(36, 24, 5, 0, Math.PI * 2);
    g.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function create(scene, { say, referee, sound, R, ladsPos }) {
    let enabled = true;
    let safeties = 0;
    let shotsSincePhone = 0;
    let phoneThisShot = false;

    // ---- moth ----
    const moth = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6b5638, roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.0022, 0.009, 3, 6), bodyMat);
    body.rotation.x = Math.PI / 2;
    moth.add(body);
    const wingMat = new THREE.MeshStandardMaterial({ map: mothWingTexture(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.9 });
    const wingGeo = new THREE.PlaneGeometry(0.016, 0.012);
    wingGeo.translate(0.008, 0, 0); // hinge along the body
    const wings = [1, -1].map((s) => {
      const pivot = new THREE.Group();
      const w = new THREE.Mesh(wingGeo, wingMat);
      w.rotation.x = -Math.PI / 2;
      if (s < 0) w.scale.x = -1;
      pivot.add(w);
      moth.add(pivot);
      return { pivot, s };
    });
    moth.visible = false;
    moth.traverse((o) => { o.castShadow = true; });
    scene.add(moth);
    const M = { state: 'away', t: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), seed: Math.random() * 100 };
    const wander = (t) => new THREE.Vector3(Math.sin(t * 0.7 + M.seed) * 1.1, 0.78 + Math.sin(t * 1.3) * 0.12, Math.cos(t * 0.9 + M.seed) * 0.35);

    function startMoth(cueBall) {
      M.state = 'arrive';
      M.t = 0;
      M.from.copy(wander(0)).add(new THREE.Vector3(0, 0.2, 0));
      M.to.set(cueBall.x, 2 * R + 0.0005, cueBall.z);
      moth.visible = true;
      say(pick(QUIPS.moth), 'fun');
    }

    function updateMoth(dt) {
      if (M.state === 'away') return;
      M.t += dt;
      let flap = 1;
      const p = moth.position;
      if (M.state === 'arrive') {
        // flutter down from the lights in a wobbly curve
        const u = Math.min(1, M.t / 3.2);
        const e = u * u * (3 - 2 * u);
        p.lerpVectors(M.from, M.to, e);
        p.x += Math.sin(M.t * 9) * 0.02 * (1 - u);
        p.y += Math.sin(M.t * 7) * 0.015 * (1 - u) + 0.05 * (1 - u) * Math.sin(u * Math.PI);
        p.z += Math.cos(M.t * 8) * 0.02 * (1 - u);
        if (u >= 1) { M.state = 'sit'; M.t = 0; }
      } else if (M.state === 'sit') {
        // resting on the ball, wings slowly opening and closing
        flap = 0.25;
        p.copy(M.to);
        if (M.t > 3.2) {
          M.state = 'leave';
          M.t = 0;
          M.from.copy(M.to);
        }
      } else if (M.state === 'leave') {
        const u = Math.min(1, M.t / 2.4);
        p.copy(M.from).add(new THREE.Vector3(Math.sin(M.t * 5) * 0.03 + u * 0.6, u * 1.1, Math.cos(M.t * 6) * 0.03));
        if (u >= 1) { M.state = 'away'; moth.visible = false; }
      }
      const k = Math.sin(M.t * (flap < 1 ? 3 : 38));
      for (const w of wings) w.pivot.rotation.z = w.s * (flap < 1 ? 0.25 + 0.2 * k : 0.15 + 0.9 * k);
      moth.rotation.y += dt * (flap < 1 ? 0 : 2.4);
    }

    return {
      setEnabled(on) { enabled = on; if (!on) { M.state = 'away'; moth.visible = false; } },
      isEnabled: () => enabled,
      // true while the moth is on its way to, or sitting on, the cue ball: the player waits
      blocking: () => M.state === 'arrive' || M.state === 'sit',

      // a new shot is about to be planned
      onThink(cueBall) {
        phoneThisShot = false;
        if (!enabled || !cueBall.on || M.state !== 'away') return;
        if (Math.random() < 0.06) startMoth(cueBall);
      },

      // called every frame; `down` = the player is down on the shot
      update(dt, down, crowdPos) {
        updateMoth(dt);
        if (!enabled || !down || phoneThisShot) return;
        phoneThisShot = true;
        shotsSincePhone++;
        if (shotsSincePhone > 6 && Math.random() < 0.05) {
          shotsSincePhone = 0;
          const row = 2 + Math.floor(Math.random() * 7);
          const lads = ladsPos && Math.random() < 0.5;
          const at = lads ? ladsPos : crowdPos;
          sound.phone(at.x, at.z);
          const line = lads ? pick(LADS_QUIPS.phone) : pick(QUIPS.phone);
          say(fill(line.replace(/\{row\}/g, row), { p: this.player || 'The player' }), 'fun');
          setTimeout(() => referee('Phones off, please, ladies and gentlemen.'), 1600);
        }
      },

      // a game event; ctx: { p, o, ball }
      onEvent(type, ctx = {}) {
        if (type === 'safety') safeties++;
        else if (type !== 'snookers') safeties = 0;
        if (!enabled) return;
        let key = type;
        if (type === 'safety') {
          if (safeties < 4 || Math.random() > 0.5) return;
          safeties = 0;
        } else if (CHANCE[type] !== undefined && Math.random() > CHANCE[type]) return;
        // about a third of the time the joke is on the lads in the front row
        const lines = LADS_QUIPS[key] && Math.random() < 0.35 ? LADS_QUIPS[key] : QUIPS[key];
        if (!lines) return;
        const text = fill(pick(lines), ctx);
        setTimeout(() => say(text, 'fun'), 900);
      },
    };
  }

  S.Humor = { create };
})();
