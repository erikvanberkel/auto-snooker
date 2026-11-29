// Bot player: finds pots geometrically, then simulates power/spin variants to
// pick the one that leaves the best next shot. Falls back to simulated safeties.
// plan() is a generator so the work can be spread over animation frames.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const C = S.C;
  const P = S.Physics;
  const Rules = S.Rules;
  const R = C.R;

  function erf(x) {
    const t = 1 / (1 + 0.3275911 * Math.abs(x));
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return x >= 0 ? y : -y;
  }

  function distPointSeg(px, pz, ax, az, bx, bz) {
    const ex = bx - ax;
    const ez = bz - az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 0 ? ((px - ax) * ex + (pz - az) * ez) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - ax - ex * t, pz - az - ez * t);
  }

  function pathClear(balls, ax, az, bx, bz, ign1, ign2, clearance) {
    for (const b of balls) {
      if (!b.on || b.id === ign1 || b.id === ign2) continue;
      if (distPointSeg(b.x, b.z, ax, az, bx, bz) < clearance) return false;
    }
    return true;
  }

  // All geometrically possible pots for the cue ball at (cx, cz).
  function potOptions(balls, cx, cz, tgts, sigma) {
    const out = [];
    const pockets = P.TABLE.pockets;
    for (const t of tgts) {
      for (let pi = 0; pi < pockets.length; pi++) {
        const p = pockets[pi];
        let ux = p.aimX - t.x;
        let uz = p.aimZ - t.z;
        const dObj = Math.hypot(ux, uz);
        ux /= dObj;
        uz /= dObj;
        const cosA = ux * p.ax + uz * p.az;
        if (cosA < (p.type === 'corner' ? 0.4 : 0.6)) continue;
        const gx = t.x - ux * 2 * R;
        const gz = t.z - uz * 2 * R;
        if (Math.abs(gx) > C.HX - R || Math.abs(gz) > C.HZ - R) continue;
        let dx = gx - cx;
        let dz = gz - cz;
        const dCue = Math.hypot(dx, dz);
        if (dCue < 0.002) continue;
        dx /= dCue;
        dz /= dCue;
        const cosCut = dx * ux + dz * uz;
        if (cosCut < 0.2) continue;
        if (!pathClear(balls, cx, cz, gx, gz, 0, t.id, 2 * R - 0.0005)) continue;
        if (!pathClear(balls, t.x, t.z, p.aimX, p.aimZ, 0, t.id, 2 * R)) continue;
        const halfW = p.type === 'corner' ? 0.021 * (0.3 + 0.7 * cosA) : 0.027 * Math.max(0.05, (cosA - 0.6) / 0.4);
        const eps = halfW / dObj;
        const dl = Math.hypot((sigma * dCue) / (2 * R * cosCut), 0.0015 + 0.001 * dObj);
        const prob = erf(eps / (Math.SQRT2 * dl));
        out.push({ t, pi, gx, gz, dirX: dx, dirZ: dz, dCue, dObj, cosCut, prob });
      }
    }
    return out.sort((a, b) => b.prob - a.prob);
  }

  function minSpeed(o) {
    const a = C.MU_ROLL * C.G;
    const vObj = Math.sqrt(2 * a * (o.dObj + 0.1)) * 1.3 + 0.05;
    const vContact = vObj / (o.cosCut * ((1 + C.E_BALL) / 2));
    return Math.min(Math.sqrt(vContact * vContact + 2 * a * o.dCue * 1.4), C.MAX_SPEED);
  }

  // How good is the next shot for whoever is on `on` with the cue ball where it is.
  function leaveQuality(balls, on, sigma) {
    const c = balls[0];
    if (!c.on) return 0;
    const opts = potOptions(balls, c.x, c.z, Rules.targets(on, balls), sigma);
    if (!opts.length) return 0;
    let best = 0;
    let good = 0;
    for (const o of opts) {
      best = Math.max(best, o.prob * (1 + 0.06 * o.t.value));
      if (o.prob > 0.6) good++;
    }
    return best + 0.05 * Math.min(good, 4);
  }

  function anyVisible(balls, on) {
    const c = balls[0];
    return Rules.targets(on, balls).some((t) => pathClear(balls, c.x, c.z, t.x, t.z, 0, t.id, 2 * R - 0.001));
  }

  function nearCushion(b) {
    return Math.min(C.HX - Math.abs(b.x), C.HZ - Math.abs(b.z)) - R;
  }

  // Simulate one candidate and score it from the shooter's point of view.
  function evaluate(state, balls, shot, prof, potProb) {
    const b2 = P.cloneBalls(balls);
    const ev = P.simulate(b2, shot, 14);
    const j = Rules.judge(state, b2, ev);
    if (j.foul) return { score: -j.penalty - 3, j, ev };
    const st2 = Rules.cloneState(state);
    const res = Rules.apply(st2, b2, j);
    if (res.frameOver) return { score: 50, j, ev };
    if (j.points > 0) {
      const q = leaveQuality(b2, st2.on, prof.sigma);
      const cushionPenalty = nearCushion(b2[0]) < 0.012 ? 0.25 : 0;
      return { score: j.points + 8 * q - cushionPenalty - 0.04 * shot.speed, j, ev, q };
    }
    // nothing potted: the opponent plays next
    const opp = leaveQuality(b2, st2.on, prof.sigma);
    const snookered = !anyVisible(b2, st2.on);
    const tg = Rules.targets(st2.on, b2);
    let nearest = 9;
    for (const t of tg) nearest = Math.min(nearest, Math.hypot(t.x - b2[0].x, t.z - b2[0].z));
    const cush = nearCushion(b2[0]) < 0.03 ? 0.25 : 0;
    return { score: 1.2 - 4.5 * opp + (snookered ? 1.4 : 0) + Math.min(nearest, 2) * 0.25 + cush, j, ev, opp };
  }

  function choosePlacement(state, balls, prof) {
    const cands = [];
    for (let r = 0.02; r <= C.D_R - 0.005; r += 0.065) {
      for (let a = -90; a <= 90; a += 15) {
        const ang = (a * Math.PI) / 180;
        const x = C.BAULK_X - Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        if (Rules.inD(x, z) && Rules.isFree(balls, balls[0], x, z)) cands.push({ x, z });
      }
    }
    if (state.breakOff) {
      const z = 0.06 + Math.random() * 0.18;
      return { x: C.BAULK_X, z: Math.random() < 0.5 ? z : -z };
    }
    let best = cands[0] || { x: C.BAULK_X, z: 0.1 };
    let bs = -1;
    const tg = Rules.targets(state.on, balls);
    for (const c of cands) {
      const o = potOptions(balls, c.x, c.z, tg, prof.sigma)[0];
      const s = o ? o.prob : 0;
      if (s > bs) { bs = s; best = c; }
    }
    return best;
  }

  function* plan(state, ballsIn, prof) {
    const balls = P.cloneBalls(ballsIn);
    let place = null;
    if (state.ballInHand) {
      place = choosePlacement(state, balls, prof);
      Object.assign(balls[0], { x: place.x, z: place.z, on: true });
    }
    const cue = balls[0];
    const tg = Rules.targets(state.on, balls);
    let best = null;
    const consider = (shot, r, kind, extra) => {
      if (!best || r.score > best.score) best = { shot, score: r.score, kind, ...extra };
    };

    if (!state.breakOff) {
      const opts = potOptions(balls, cue.x, cue.z, tg, prof.sigma).slice(0, 5);
      for (const o of opts) {
        if (o.prob < 0.12) continue;
        const base = minSpeed(o);
        for (const mul of [1.05, 1.35, 1.8, 2.5, 3.3]) {
          const speed = Math.min(base * mul, C.MAX_SPEED);
          for (const spin of [-1.25, -0.6, 0, 0.5, 1.0, 1.4]) {
            const shot = { dirX: o.dirX, dirZ: o.dirZ, speed, spin };
            const r = evaluate(state, balls, shot, prof, o.prob);
            if (r.j.foul || !r.ev.potted.includes(o.t.id)) { yield; continue; }
            const score = o.prob * r.score - (1 - o.prob) * 3.2;
            consider(shot, { score }, 'pot', { target: o.t.kind, pocket: o.pi, prob: o.prob });
            yield;
          }
          if (base * mul >= C.MAX_SPEED) break;
        }
      }
    }

    if (!best || best.prob < prof.safetyAbove) {
      // safeties: shots at the legal balls with varied thickness, pace and spin
      const shots = [];
      const sorted = tg
        .map((t) => ({ t, d: Math.hypot(t.x - cue.x, t.z - cue.z) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, state.breakOff ? 15 : 6);
      const offsets = state.breakOff ? [0.82, 0.88, 0.93, 0.97, -0.82, -0.88, -0.93, -0.97] : [-0.92, -0.65, -0.35, 0, 0.35, 0.65, 0.92];
      const speeds = state.breakOff ? [2.6, 3.1, 3.6, 4.2] : [0.8, 1.3, 2.0, 2.9, 3.8];
      for (const { t, d } of sorted) {
        const ux = (t.x - cue.x) / d;
        const uz = (t.z - cue.z) / d;
        for (const f of offsets) {
          const sinT = Math.max(-0.99, Math.min(0.99, f));
          // aim so the cue ball passes the target centre with impact parameter f*2R
          const ang = Math.atan2(uz, ux) + Math.asin((sinT * 2 * R) / d);
          for (const speed of speeds) {
            for (const spin of [0, 0.8, -0.6]) shots.push({ dirX: Math.cos(ang), dirZ: Math.sin(ang), speed, spin });
          }
        }
      }
      // shuffle and cap, plus some random escapes for snookers
      for (let i = shots.length - 1; i > 0; i--) {
        const k = Math.floor(Math.random() * (i + 1));
        [shots[i], shots[k]] = [shots[k], shots[i]];
      }
      const cap = state.breakOff ? 150 : 110;
      const pool = shots.slice(0, cap);
      const escapes = anyVisible(balls, state.on) ? 0 : 70;
      for (let i = 0; i < escapes; i++) {
        const a = Math.random() * Math.PI * 2;
        pool.push({ dirX: Math.cos(a), dirZ: Math.sin(a), speed: 0.9 + Math.random() * 3, spin: Math.random() * 1.6 - 0.6 });
      }
      for (const shot of pool) {
        const r = evaluate(state, balls, shot, prof, 1);
        const kind = r.j.points > 0 ? 'pot' : r.j.foul ? 'foul' : 'safety';
        // a safety is only worth it if it beats the best pot option
        const score = kind === 'pot' ? r.score * 0.8 : r.score;
        consider(shot, { score }, kind, { prob: 0 });
        yield;
      }
    }

    // execution error
    const g = () => {
      let u = 0;
      for (let i = 0; i < 6; i++) u += Math.random();
      return (u - 3) / Math.sqrt(0.5);
    };
    const s = best.shot;
    const a = Math.atan2(s.dirZ, s.dirX) + g() * prof.sigma;
    const exec = {
      dirX: Math.cos(a), dirZ: Math.sin(a),
      speed: Math.min(C.MAX_SPEED, s.speed * (1 + g() * prof.powerSigma)),
      spin: Math.max(-1.45, Math.min(1.45, s.spin + g() * prof.spinSigma)),
    };
    return { place, shot: exec, plan: best };
  }

  S.Bot = { plan, potOptions, leaveQuality, erf };
  if (typeof module !== 'undefined') module.exports = S;
})();
