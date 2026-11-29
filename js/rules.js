// Snooker rules: ball on, fouls, penalties, re-spotting, frame end.
// Not modelled: free ball, the miss rule, touching ball, push/jump shots.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const C = S.C;
  const R = C.R;
  const ORDER = C.COLOR_ORDER;

  function newFrame(breaker) {
    return {
      scores: [0, 0], current: breaker, breaker, on: 'red', ballInHand: true,
      breakOff: true, frameOver: false, winner: -1, brk: 0, highBreak: [0, 0], respotBlack: false,
    };
  }

  const cloneState = (s) => ({ ...s, scores: [...s.scores], highBreak: [...s.highBreak] });
  const redsLeft = (balls) => balls.reduce((n, b) => n + (b.on && b.kind === 'red' ? 1 : 0), 0);
  const ballOfKind = (balls, kind) => balls.find((b) => b.kind === kind);

  function lowestColor(balls) {
    for (const k of ORDER) if (ballOfKind(balls, k).on) return k;
    return null;
  }

  function isLegalFirst(on, b) {
    if (!b || b.kind === 'cue') return false;
    if (on === 'red') return b.kind === 'red';
    if (on === 'color') return b.kind !== 'red';
    return b.kind === on;
  }

  function targets(on, balls) {
    return balls.filter((b) => b.on && isLegalFirst(on, b));
  }

  function judge(state, balls, ev) {
    const on = state.on;
    const first = ev.firstHit !== null ? balls[ev.firstHit] : null;
    const pots = ev.potted.filter((id) => id !== 0).map((id) => balls[id]);
    const reasons = [];
    let foul = false;
    const nominated = on === 'color' && first && first.kind !== 'red' ? first.kind : null;
    if (!first) { foul = true; reasons.push('missed every ball'); }
    else if (!isLegalFirst(on, first)) { foul = true; reasons.push(`hit the ${first.kind} first`); }
    if (ev.cuePotted) { foul = true; reasons.push('in-off'); }
    const legalPots = [];
    for (const b of pots) {
      let ok;
      if (on === 'red') ok = b.kind === 'red';
      else if (on === 'color') ok = nominated !== null && b.kind === nominated;
      else ok = b.kind === on;
      if (ok) legalPots.push(b);
      else { foul = true; reasons.push(`potted the ${b.kind}`); }
    }
    let penalty = 0;
    if (foul) {
      const onVal = on === 'red' ? 1 : on === 'color' ? (nominated ? C.VALUES[nominated] : 0) : C.VALUES[on];
      penalty = Math.max(4, onVal, first ? first.value : 0, ...pots.map((b) => b.value));
    }
    const points = foul ? 0 : legalPots.reduce((s, b) => s + b.value, 0);
    return { foul, penalty, points, legalPots, pots, reasons, nominated, first, cuePotted: ev.cuePotted };
  }

  function isFree(balls, self, x, z) {
    for (const b of balls) {
      if (!b.on || b === self) continue;
      if ((b.x - x) ** 2 + (b.z - z) ** 2 < (2 * R + 0.0005) ** 2) return false;
    }
    return true;
  }

  function respot(balls, b) {
    const place = (x, z) => { b.x = x; b.z = z; b.on = true; b.pocket = -1; b.vx = b.vz = b.wx = b.wz = 0; };
    const own = C.SPOTS[b.kind];
    if (isFree(balls, b, own.x, own.z)) return place(own.x, own.z);
    for (const k of [...ORDER].reverse()) {
      const sp = C.SPOTS[k];
      if (isFree(balls, b, sp.x, sp.z)) return place(sp.x, sp.z);
    }
    for (let d = 0.001; own.x + d < C.HX - R; d += 0.001) {
      if (isFree(balls, b, own.x + d, own.z)) return place(own.x + d, own.z);
    }
    for (let d = 0.001; own.x - d > -C.HX + R; d += 0.001) {
      if (isFree(balls, b, own.x - d, own.z)) return place(own.x - d, own.z);
    }
    return place(own.x, own.z);
  }

  function inD(x, z) {
    return x <= C.BAULK_X && Math.hypot(x - C.BAULK_X, z) <= C.D_R;
  }

  // Applies a judged shot to the frame state; re-spots balls. Returns a summary.
  function apply(state, balls, j) {
    const me = state.current;
    const opp = 1 - me;
    const onBefore = state.on;
    let cont = false;
    if (j.foul) {
      state.scores[opp] += j.penalty;
      for (const b of [...j.pots].sort((a, c) => c.value - a.value)) if (b.kind !== 'red') respot(balls, b);
    } else if (j.points > 0) {
      state.scores[me] += j.points;
      state.brk += j.points;
      state.highBreak[me] = Math.max(state.highBreak[me], state.brk);
      cont = true;
      if (onBefore === 'color') for (const b of j.legalPots) respot(balls, b);
    }
    state.breakOff = false;
    state.ballInHand = j.cuePotted;
    const reds = redsLeft(balls);

    // the black as last ball: first score or foul ends the frame
    if (onBefore === 'black' && (j.foul || j.points > 0)) {
      ballOfKind(balls, 'black').on = false;
      if (state.scores[0] === state.scores[1]) {
        respot(balls, ballOfKind(balls, 'black'));
        state.respotBlack = true;
        state.on = 'black';
        state.ballInHand = true;
        balls[0].on = false;
        state.current = Math.random() < 0.5 ? 0 : 1;
        state.brk = 0;
        return { cont: false, foul: j.foul, frameOver: false, respotBlack: true };
      }
      state.frameOver = true;
      state.winner = state.scores[0] > state.scores[1] ? 0 : 1;
      return { cont: false, foul: j.foul, frameOver: true };
    }

    if (cont) {
      if (onBefore === 'red') state.on = 'color';
      else if (onBefore === 'color') state.on = reds > 0 ? 'red' : lowestColor(balls);
      else state.on = lowestColor(balls);
    } else {
      state.current = opp;
      state.brk = 0;
      state.on = reds > 0 ? 'red' : lowestColor(balls);
    }
    if (state.on === null) {
      state.frameOver = true;
      state.winner = state.scores[0] >= state.scores[1] ? 0 : 1;
      return { cont, foul: j.foul, frameOver: true };
    }
    return { cont, foul: j.foul, frameOver: false };
  }

  function pointsRemaining(state, balls) {
    const reds = redsLeft(balls);
    if (reds > 0) return reds * 8 + 27 + (state.on === 'color' ? 7 : 0);
    if (state.on === 'color') return 34;
    return ORDER.reduce((s, k) => s + (ballOfKind(balls, k).on ? C.VALUES[k] : 0), 0);
  }

  S.Rules = {
    newFrame, cloneState, redsLeft, lowestColor, isLegalFirst, targets,
    judge, apply, respot, isFree, inD, pointsRemaining, ballOfKind,
  };
  if (typeof module !== 'undefined') module.exports = S;
})();
