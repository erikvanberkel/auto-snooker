// Shot choreography (hands + cue animation) and camera direction.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const C = S.C;
  const R = C.R;
  const UP = () => new THREE.Vector3(0, 1, 0);
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const clamp01 = (t) => Math.max(0, Math.min(1, t));

  // Candidate bridge points in order of preference: on the cloth near the natural
  // bridge length, then on the cushion/rail when the cue ball is close to it.
  function bridgeCandidates(cx, cz, f, speed) {
    const OUT = C.CUSHION_W + C.RAIL_W - 0.05;
    const pref = 0.27 + 0.05 * (speed / C.MAX_SPEED);
    const at = (d) => ({ x: cx - f.x * d, z: cz - f.z * d });
    const inside = (p) => Math.min(C.HX - Math.abs(p.x), C.HZ - Math.abs(p.z));
    const mk = (d, rail) => ({ ...at(d), bd: d, surfaceY: rail ? S.Scene.RAIL_TOP : 0, onRail: rail });
    const list = [];
    const ds = [pref];
    for (let k = 1; k <= 16; k++) ds.push(pref - k * 0.015, pref + k * 0.015);
    for (const d of ds) if (d >= 0.15 && d <= 0.5 && inside(at(d)) >= 0.075) list.push(mk(d, false));
    for (let d = 0.08; d <= 0.5; d += 0.01) {
      const m = inside(at(d));
      if (m < -0.03 && m > -OUT) list.push(mk(d, true));
    }
    if (!list.length) list.push(mk(0.16, inside(at(0.16)) < 0.03));
    return list;
  }

  // sample points on the posed skeleton (bone, offset in cm)
  const SAMPLES = [[0, [0, 1.5, -1]], [0, [1.6, 4, -1]], [0, [-1.6, 4, -1]], [0, [0, 7, -1]], [3, [0, 2.2, 0]]];
  for (let bi = 2; bi < 16; bi++) SAMPLES.push([bi, [0, 0, 0]]);
  for (const bi of [6, 9, 12, 15]) SAMPLES.push([bi, [0, 1.7, 0]]);
  let _p = null;

  // smallest horizontal gap (m) between the bridge hand / cue line and any ball; < 0 means they touch
  function clearance(hand, balls, A, V) {
    _p = _p || new THREE.Vector3();
    hand.mesh.updateMatrixWorld(true);
    let minC = Infinity;
    for (const [bi, off] of SAMPLES) {
      _p.set(off[0] * 0.01, off[1] * 0.01, off[2] * 0.01);
      hand.bones[bi].localToWorld(_p);
      if (_p.y > 2 * R + 0.012) continue;
      for (const b of balls) {
        if (b.on) minC = Math.min(minC, Math.hypot(_p.x - b.x, _p.z - b.z) - R - 0.011);
      }
    }
    // the cue between the bridge and the cue ball must pass over other balls
    const ex = A.x - V.x;
    const ez = A.z - V.z;
    const l2 = ex * ex + ez * ez;
    for (const b of balls) {
      if (!b.on || b.id === 0) continue;
      const t = ((b.x - V.x) * ex + (b.z - V.z) * ez) / l2;
      if (t < 0 || t > 1) continue;
      const h = V.y + (A.y - V.y) * t;
      const dh = Math.hypot(V.x + ex * t - b.x, V.z + ez * t - b.z);
      if (h < 2 * R + 0.008 && dh < R + 0.008) minC = Math.min(minC, dh - R - 0.008);
    }
    return minC;
  }

  class ShotAnim {
    // player: { bridgeHand, gripHand, cue }; cueBall: {x,z}; shot: {dirX,dirZ,speed,spin}
    constructor(player, cueBall, shot, onImpact, balls = [], opts = {}) {
      this.p = player;
      this.shot = shot;
      this.onImpact = onImpact;
      this.t = 0;
      this.impacted = false;
      this.done = false;
      const f = new THREE.Vector3(shot.dirX, 0, shot.dirZ).normalize();
      this.f = f;
      const h = Math.max(-0.6, Math.min(0.6, 0.4 * shot.spin)) * R;
      const center = new THREE.Vector3(cueBall.x, R, cueBall.z);
      this.A = center.clone().addScaledVector(f, -Math.sqrt(R * R - h * h)).add(new THREE.Vector3(0, h, 0));
      this.cueBall = center;

      // choose a bridge where neither the hand nor the cue touches another ball
      const bh = player.bridgeHand;
      let best = null;
      const cands = bridgeCandidates(cueBall.x, cueBall.z, f, shot.speed);
      search: for (const high of [false, true]) {
        for (const c of cands) {
          const Vc = bh.placeBridge(c, f, c.surfaceY, S.Scene.cueRadius(c.bd), high);
          const cl = clearance(bh, balls, this.A, Vc);
          if (!best || cl > best.cl) best = { c, cl, high };
          if (cl >= 0) break search;
        }
      }
      this.bridge = best.c;
      this.highBridge = best.high;
      let V = bh.placeBridge(this.bridge, f, this.bridge.surfaceY, S.Scene.cueRadius(this.bridge.bd), best.high);
      if (best.cl < 0) {
        // nowhere clear: lift the bridge over the obstruction
        const lift = 2 * R + 0.006;
        bh.mesh.position.y += lift;
        V = V.clone();
        V.y += lift;
      }
      this.lifted = best.cl < 0;
      this.bridgePose = bh.bridgePose;
      this.bridgePos = bh.mesh.position.clone();
      this.bridgeQuat = bh.mesh.quaternion.clone();
      this.V = V;
      this.dir = this.A.clone().sub(V).normalize();
      this.gap = 0.012;
      this.tip0 = this.A.clone().addScaledVector(this.dir, -this.gap);
      this.gripS = 1.24;
      this.anchor0 = this.tip0.clone().addScaledVector(this.dir, -this.gripS);

      const sp = shot.speed / C.MAX_SPEED;
      this.back = 0.07 + 0.2 * sp + Math.random() * 0.02;
      this.follow = 0.05 + 0.17 * sp;
      this.vImp = Math.max(0.15, shot.speed / 1.42);
      const feathers = 2 + Math.floor(Math.random() * 3);
      this.chalking = !!opts.chalk;
      this.onChalk = opts.onChalk || (() => {});
      this.chalkSounded = false;
      if (this.chalking) {
        // chalk away from the table: step back past the rail, tip at chest height, cue angled up
        const outX = C.HX + C.CUSHION_W + C.RAIL_W + 0.35;
        const outZ = C.HZ + C.CUSHION_W + C.RAIL_W + 0.35;
        const p = new THREE.Vector3();
        for (let d = 0.3; d < 6; d += 0.05) {
          p.set(cueBall.x - f.x * d, 0, cueBall.z - f.z * d);
          if (Math.abs(p.x) > outX || Math.abs(p.z) > outZ) break;
        }
        this.chalkTip = p.setY(0.42);
        this.chalkDir = f.clone().multiplyScalar(Math.cos(0.96)).add(new THREE.Vector3(0, Math.sin(0.96), 0)).normalize();
      }
      const T = [];
      let t = 0;
      const seg = (name, dur, data = {}) => { T.push({ name, t0: t, dur, ...data }); t += dur; };
      if (this.chalking) {
        seg('gripin', 0.6);
        seg('chalk', 2.0);
      }
      seg('approach', 1.4);
      seg('settle', 0.35);
      for (let i = 0; i < feathers; i++) {
        seg('feather', 0.62 + Math.random() * 0.2, { amp: 0.04 + Math.random() * 0.025 });
        seg('hold', 0.08 + Math.random() * 0.1);
      }
      seg('address', 0.35 + Math.random() * 0.25);
      seg('backswing', 0.7 + this.back * 1.6);
      seg('pause', 0.18 + Math.random() * 0.12);
      const D = this.back + this.gap;
      seg('strike', (2 * D) / this.vImp);
      seg('follow', (2 * this.follow) / this.vImp);
      seg('staydown', 0.75);
      seg('retreat', 1.1);
      this.timeline = T;
      this.total = t;
      this._pose = new Float32Array(48);
    }

    // x: stroke offset along the cue (m, + towards the ball); lift: 1 = cue raised and pulled back;
    // cueOp / bridgeOp: visibility of the cue hand + cue and of the other hand; chalk: 0..1 or -1
    sample(t) {
      // cp: 1 = cue held up in the chalking position off the table, 0 = on the shot line
      const st = { x: 0, lift: 0, cueOp: 1, bridgeOp: 1, chalk: -1, cp: 0, phase: 'retreat' };
      for (const s of this.timeline) {
        if (t < s.t0 || t > s.t0 + s.dur) continue;
        const u = (t - s.t0) / s.dur;
        st.phase = s.name;
        switch (s.name) {
          case 'gripin': st.lift = 1; st.cp = 1; st.cueOp = ease(u); st.bridgeOp = 0; break;
          case 'chalk': st.lift = 1; st.cp = 1; st.chalk = u; break;
          case 'approach':
            st.cp = this.chalking ? 1 - ease(Math.min(1, u / 0.75)) : 0;
            st.lift = 1 - ease(u);
            st.bridgeOp = ease(u);
            st.cueOp = this.chalking ? 1 : ease(u);
            break;
          case 'feather': st.x = (-s.amp * (1 - Math.cos(2 * Math.PI * u))) / 2; break;
          case 'backswing': st.x = -this.back * ease(u); break;
          case 'pause': st.x = -this.back; break;
          case 'strike': {
            const D = this.back + this.gap;
            st.x = -this.back + D * u * u;
            break;
          }
          case 'follow': st.x = this.gap + this.follow * (2 * u - u * u); break;
          case 'staydown': st.x = this.gap + this.follow; break;
          case 'retreat':
            st.x = this.gap + this.follow * (1 - ease(u));
            st.lift = ease(u);
            st.cueOp = st.bridgeOp = 1 - ease(u);
            break;
          default: break;
        }
        break;
      }
      if (t >= this.total) { st.cueOp = st.bridgeOp = 0; st.phase = 'done'; }
      return st;
    }

    update(dt) {
      this.t += dt;
      const s = this.sample(this.t);
      this.phase = s.phase;
      const strikeSeg = this.timeline.find((q) => q.name === 'strike');
      if (!this.impacted && this.t >= strikeSeg.t0 + strikeSeg.dur) {
        this.impacted = true;
        this.onImpact();
      }
      if (this.t >= this.total) this.done = true;
      this.apply(s);
      return s;
    }

    apply(s) {
      const { bridgeHand: bh, gripHand: gh, cue } = this.p;
      const lift = s.lift;
      // cue line: raised and pulled back while the hands come in
      const dir = this.dir.clone();
      if (lift > 0) {
        const side = dir.clone().cross(UP()).normalize();
        dir.applyAxisAngle(side, 0.2 * lift).normalize();
      }
      const tip = this.tip0.clone().addScaledVector(dir, s.x - 0.5 * lift).add(new THREE.Vector3(0, 0.3 * lift, 0));
      let gripS = this.gripS;
      if (s.cp > 0 && this.chalkTip) {
        tip.lerp(this.chalkTip, s.cp);
        dir.lerp(this.chalkDir, s.cp).normalize();
        gripS += (0.8 - gripS) * s.cp; // hand higher up the cue while chalking
      }
      cue.position.copy(tip);
      cue.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().negate());
      cue.visible = s.cueOp > 0.001;

      let bridgeOp = s.bridgeOp;
      if (s.chalk >= 0) {
        // the free hand brings the chalk to the tip and twists it on, then takes it away
        const u = s.chalk;
        const IN = 0.22;
        const OUT = 0.82;
        const away = u < IN ? 1 - ease(u / IN) : u > OUT ? ease((u - OUT) / (1 - OUT)) : 0;
        const twist = u > IN && u < OUT ? 0.5 * Math.sin(((u - IN) / (OUT - IN)) * Math.PI * 2 * 3) : 0;
        if (!bh._chalkC || bh._chalkPoseSet !== this) { bh.prepareChalk(); bh._chalkPoseSet = this; }
        const side = dir.clone().cross(UP()).normalize().multiplyScalar(this.p.side || 1);
        const at = tip.clone().addScaledVector(side, -0.14 * away).add(new THREE.Vector3(0, 0.1 * away, 0));
        at.addScaledVector(side, 0.003 * Math.sin(u * 40));
        bh.placeChalk(at, dir, twist);
        bh.chalk.visible = true;
        bridgeOp = 1 - away;
        if (!this.chalkSounded && u >= IN) {
          this.chalkSounded = true;
          this.onChalk(tip);
        }
      } else {
        bh.chalk.visible = false;
        // bridge hand drops in from above while the fingers spread
        const pr = s.bridgeOp;
        const bl = s.phase === 'retreat' ? lift : 1 - pr;
        bh.setPose(S.Hands.blendPose(S.Hands.POSES.relaxed, this.bridgePose, ease((pr - 0.25) / 0.75), this._pose));
        bh.mesh.quaternion.copy(this.bridgeQuat);
        bh.mesh.position.copy(this.bridgePos).addScaledVector(this.f, -0.16 * bl).add(new THREE.Vector3(0, 0.22 * bl, 0));
      }

      // grip hand rides on the cue, wrist swinging like a pendulum, fingers loosening at the back
      const loose = clamp01(-s.x / Math.max(0.05, this.back)) * 0.7;
      gh.setPose(S.Hands.blendPose(S.Hands.POSES.grip, S.Hands.POSES.gripLoose, loose, this._pose));
      const anchor = tip.clone().addScaledVector(dir, -gripS);
      gh.placeGrip(anchor, dir, -s.x * 1.1, S.Scene.cueRadius(gripS));

      const setOp = (hnd, op) => {
        hnd.mesh.visible = op > 0.001;
        hnd.material.opacity = op;
        hnd.nailMaterial.transparent = op < 1;
        hnd.nailMaterial.opacity = op;
        hnd.chalkMat.transparent = hnd.chalkCupMat.transparent = op < 1;
        hnd.chalkMat.opacity = hnd.chalkCupMat.opacity = op;
      };
      setOp(bh, clamp01(bridgeOp * 1.6));
      const cop = clamp01(s.cueOp * 1.6);
      setOp(gh, cop);
      cue.traverse((o) => {
        if (o.material) { o.material.transparent = cop < 1; o.material.opacity = cop; }
      });
      this.tip = tip;
      this.anchor = anchor;
    }
  }

  class CameraDirector {
    constructor(camera, controls) {
      this.camera = camera;
      this.controls = controls;
      this.mode = 'tv';
      this.pos = new THREE.Vector3(-3.4, 2.4, 0);
      this.look = new THREE.Vector3(0.2, 0, 0);
      this.goalPos = this.pos.clone();
      this.goalLook = this.look.clone();
      camera.position.copy(this.pos);
      camera.lookAt(this.look);
    }

    setMode(m) {
      this.mode = m;
      this.controls.enabled = m === 'free';
      if (m === 'free') {
        this.controls.target.copy(this.look);
        this.controls.update();
      }
    }

    wide(f) {
      const end = f && f.x < 0 ? 1 : -1;
      this.goalPos.set(end * 3.3, 2.35, 0);
      this.goalLook.set(-end * 0.15, -0.15, 0);
    }

    top() {
      this.goalPos.set(0, 4.6, 0.0001);
      this.goalLook.set(0, 0, 0);
    }

    // called every frame with the current shot (may be null)
    update(dt, anim, rolling, playerSide) {
      if (this.mode === 'free') {
        this.controls.update();
        this.pos.copy(this.camera.position);
        this.look.copy(this.controls.target);
        return;
      }
      if (this.mode === 'top') this.top();
      else if (anim && anim.chalkTip && (anim.phase === 'gripin' || anim.phase === 'chalk')) {
        // look back from the table at the player chalking
        const side = new THREE.Vector3().crossVectors(anim.f, UP()).normalize().multiplyScalar(playerSide);
        this.goalPos.copy(anim.chalkTip).addScaledVector(anim.f, 0.95).addScaledVector(side, -0.45).add(new THREE.Vector3(0, 0.12, 0));
        this.goalLook.copy(anim.chalkTip).add(new THREE.Vector3(0, -0.05, 0));
      } else if (anim && !rolling) {
        const f = anim.f;
        const side = new THREE.Vector3().crossVectors(f, UP()).normalize().multiplyScalar(playerSide);
        if (this.mode === 'tv') {
          // over the shoulder: just behind and beside the cue hand, looking down the cue
          this.goalPos.copy(anim.anchor0).addScaledVector(f, -0.6).addScaledVector(side, -0.2).add(new THREE.Vector3(0, 0.27, 0));
          this.goalLook.copy(anim.anchor0).lerp(anim.cueBall, 0.62);
        } else {
          // hands close-up: low, in front of the bridge hand, looking back along the cue
          const B = new THREE.Vector3(anim.bridge.x, anim.bridge.surfaceY + 0.03, anim.bridge.z);
          this.goalPos.copy(B).addScaledVector(f, 0.62).addScaledVector(side, -0.34).add(new THREE.Vector3(0, 0.16, 0));
          this.goalLook.copy(B).addScaledVector(f, 0.06);
        }
      } else if (this.mode === 'hands' && anim) {
        // keep framing the hands while the balls run
      } else {
        this.wide(anim ? anim.f : null);
      }
      const k = 1 - Math.exp(-dt * (this.mode === 'top' ? 3 : 1.8));
      this.pos.lerp(this.goalPos, k);
      this.look.lerp(this.goalLook, k);
      this.camera.position.copy(this.pos);
      // a camera operator's breathing: a few millimetres of slow drift
      this.t = (this.t || 0) + dt;
      const tt = this.t;
      const drift = this.mode === 'top' ? 0 : 0.004;
      this._drift = (this._drift || new THREE.Vector3()).set(
        Math.sin(tt * 0.37) + 0.5 * Math.sin(tt * 0.91), Math.sin(tt * 0.29 + 1.3) + 0.4 * Math.sin(tt * 0.77), Math.sin(tt * 0.43 + 2.1),
      ).multiplyScalar(drift);
      this.camera.lookAt(this._drift.add(this.look));
    }
  }

  S.Director = { ShotAnim, CameraDirector, bridgeCandidates, clearance };
})();
