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
    constructor(player, cueBall, shot, onImpact, balls = []) {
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
      const T = [];
      let t = 0;
      const seg = (name, dur, data = {}) => { T.push({ name, t0: t, dur, ...data }); t += dur; };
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

    // stroke offset of the cue along its axis (m, + towards the ball) and hand presence
    sample(t) {
      let x = 0;
      let presence = 1;
      let phase = 'retreat';
      for (const s of this.timeline) {
        if (t < s.t0 || t > s.t0 + s.dur) continue;
        const u = (t - s.t0) / s.dur;
        phase = s.name;
        switch (s.name) {
          case 'approach': presence = ease(u); break;
          case 'feather': x = (-s.amp * (1 - Math.cos(2 * Math.PI * u))) / 2; break;
          case 'backswing': x = -this.back * ease(u); break;
          case 'pause': x = -this.back; break;
          case 'strike': {
            const D = this.back + this.gap;
            x = -this.back + D * u * u;
            break;
          }
          case 'follow': x = this.gap + this.follow * (2 * u - u * u); break;
          case 'staydown': x = this.gap + this.follow; break;
          case 'retreat': x = this.gap + this.follow * (1 - ease(u)); presence = 1 - ease(u); break;
          default: break;
        }
        break;
      }
      if (t >= this.total) { presence = 0; phase = 'done'; }
      return { x, presence, phase };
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
      const pr = s.presence;
      const lift = 1 - pr;
      // bridge hand drops in from above while the fingers spread
      bh.setPose(S.Hands.blendPose(S.Hands.POSES.relaxed, this.bridgePose, ease((pr - 0.25) / 0.75), this._pose));
      bh.mesh.quaternion.copy(this.bridgeQuat);
      bh.mesh.position.copy(this.bridgePos).addScaledVector(this.f, -0.16 * lift).add(new THREE.Vector3(0, 0.22 * lift, 0));
      // cue line: lifted and pulled back while approaching
      const dir = this.dir.clone();
      if (lift > 0) {
        const side = dir.clone().cross(UP()).normalize();
        dir.applyAxisAngle(side, 0.2 * lift).normalize();
      }
      const tip = this.tip0.clone().addScaledVector(dir, s.x - 0.5 * lift).add(new THREE.Vector3(0, 0.3 * lift, 0));
      cue.position.copy(tip);
      cue.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().negate());
      cue.visible = pr > 0.001;
      // grip hand rides on the cue, wrist swinging like a pendulum, fingers loosening at the back
      const loose = clamp01(-s.x / Math.max(0.05, this.back)) * 0.7;
      gh.setPose(S.Hands.blendPose(S.Hands.POSES.grip, S.Hands.POSES.gripLoose, loose, this._pose));
      const anchor = tip.clone().addScaledVector(dir, -this.gripS);
      gh.placeGrip(anchor, dir, -s.x * 1.1, S.Scene.cueRadius(this.gripS));
      const op = clamp01(pr * 1.6);
      for (const hnd of [bh, gh]) {
        hnd.mesh.visible = op > 0.001;
        hnd.material.opacity = op;
        hnd.nailMaterial.transparent = op < 1;
        hnd.nailMaterial.opacity = op;
      }
      cue.traverse((o) => {
        if (o.material) { o.material.transparent = op < 1; o.material.opacity = op; }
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
      else if (anim && !rolling) {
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
      this.camera.lookAt(this.look);
    }
  }

  S.Director = { ShotAnim, CameraDirector, bridgeCandidates, clearance };
})();
