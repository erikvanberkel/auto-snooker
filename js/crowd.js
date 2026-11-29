// Arena: tiered stands on all four sides with a seated, instanced audience that follows
// the cue ball with their eyes and claps when the crowd applauds.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});

  const ROWS = 9;
  const DEPTH = 0.85; // row depth
  const RISE = 0.36; // step height per row
  const BASE = 0.35; // first row floor above the arena floor
  const SEAT_W = 0.56;
  // rows run along `axis`; `dist` = distance of the first row's front edge from the centre
  const STANDS = [
    { axis: 'x', sign: 1, dist: 3.3, half: 4.7 },
    { axis: 'x', sign: -1, dist: 3.3, half: 4.7 },
    { axis: 'z', sign: 1, dist: 4.35, half: 2.9 },
    { axis: 'z', sign: -1, dist: 4.35, half: 2.9 },
  ];
  const CLOTHES = [0x1b2233, 0x111114, 0x3a3d44, 0xd9d6cf, 0x5a1f24, 0x2c3b55, 0x6b5a45, 0x24402f, 0x8a8f99, 0x4a2c4f, 0xb7a58a, 0x203a6b];
  const SKIN = [0xf0c8a8, 0xe0ac8a, 0xc68863, 0x9a6646, 0x6e4630, 0xd9a37c, 0xf3d0b8];
  const HAIR = [0x1a1410, 0x3a2a1c, 0x5c4630, 0x8a6a45, 0xb8b2a8, 0xd8c39a, 0x2a2a2a];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  function hoardingTexture() {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#16244a');
    grad.addColorStop(1, '#0b132b');
    g.fillStyle = grad;
    g.fillRect(0, 0, 2048, 128);
    g.fillStyle = '#e9c46a';
    g.font = 'bold 52px "Segoe UI", sans-serif';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    // once per half, centred, so the slogan never runs over the texture's wrap edge
    for (const x of [512, 1536]) g.fillText('AUTO SNOOKER CHAMPIONSHIP', x, 66, 960);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }

  function build(scene, floorY) {
    const group = new THREE.Group();
    scene.add(group);
    const UP = new THREE.Vector3(0, 1, 0);
    const stepMat = new THREE.MeshStandardMaterial({ color: 0x1c1418, roughness: 0.95 });
    const hoardMat = new THREE.MeshStandardMaterial({ map: hoardingTexture(), roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.08 });
    hoardMat.emissiveMap = hoardMat.map;

    const seats = [];
    for (const st of STANDS) {
      const n = st.axis === 'x' ? new THREE.Vector3(0, 0, st.sign) : new THREE.Vector3(st.sign, 0, 0); // outward
      const along = st.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const back = st.dist + ROWS * DEPTH + 0.6;
      for (let r = 0; r < ROWS; r++) {
        const h = BASE + r * RISE;
        const front = st.dist + r * DEPTH;
        const len = 2 * st.half + 0.8;
        const deep = back - front;
        const box = new THREE.Mesh(new THREE.BoxGeometry(st.axis === 'x' ? len : deep, h, st.axis === 'x' ? deep : len), stepMat);
        box.position.copy(n).multiplyScalar(front + deep / 2).add(new THREE.Vector3(0, floorY + h / 2, 0));
        box.receiveShadow = true;
        group.add(box);
        const count = Math.floor((2 * st.half) / SEAT_W);
        for (let i = 0; i < count; i++) {
          if (i % 9 === 4) continue; // aisles
          const a = -st.half + SEAT_W * (i + 0.5);
          const pos = along.clone().multiplyScalar(a).addScaledVector(n, front + DEPTH * 0.55);
          pos.y = floorY + h;
          // face the table, turned a little towards its centre
          const toCentre = pos.clone().setY(0).negate().normalize();
          const fwd = n.clone().negate().lerp(toCentre, 0.45).normalize();
          seats.push({ pos, fwd });
        }
      }
      // advertising hoarding in front of the first row
      const hl = 2 * st.half + 0.8;
      const hoardGeo = new THREE.PlaneGeometry(hl, 0.85);
      // tile the slogan along each board (the texture holds it twice; ~2.5 m per slogan)
      const uv = hoardGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (hl / 5));
      const hoard = new THREE.Mesh(hoardGeo, hoardMat);
      hoard.position.copy(n).multiplyScalar(st.dist - 0.02).add(new THREE.Vector3(0, floorY + 0.425, 0));
      hoard.lookAt(new THREE.Vector3(0, hoard.position.y, 0));
      group.add(hoard);
    }

    // chairs (every seat) and spectators (most seats)
    const chairMat = new THREE.MeshStandardMaterial({ color: 0x5c1420, roughness: 0.85 });
    const seatGeo = new THREE.BoxGeometry(0.5, 0.1, 0.45);
    const backGeo = new THREE.BoxGeometry(0.5, 0.55, 0.07);
    const seatIM = new THREE.InstancedMesh(seatGeo, chairMat, seats.length);
    const backIM = new THREE.InstancedMesh(backGeo, chairMat, seats.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const Z = new THREE.Vector3(0, 0, 1);
    seats.forEach((s, i) => {
      q.setFromUnitVectors(Z, s.fwd);
      m.compose(s.pos.clone().add(new THREE.Vector3(0, 0.42, 0)), q, one);
      seatIM.setMatrixAt(i, m);
      m.compose(s.pos.clone().addScaledVector(s.fwd, -0.22).add(new THREE.Vector3(0, 0.72, 0)), q, one);
      backIM.setMatrixAt(i, m);
    });
    group.add(seatIM, backIM);

    const people = seats.filter(() => Math.random() < 0.9);
    const N = people.length;
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    const clothMat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
    const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    // torso with a waist, chest and shoulders (lathe profile, flattened front to back)
    const prof = [[0, -0.36], [0.15, -0.34], [0.165, -0.24], [0.158, -0.1], [0.17, 0.05], [0.195, 0.17], [0.2, 0.22],
      [0.17, 0.28], [0.1, 0.32], [0.05, 0.335], [0, 0.34]];
    const torsoGeo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 18);
    torsoGeo.scale(1, 1, 0.6);
    const neckGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.12, 10);
    const headGeo = new THREE.SphereGeometry(0.1, 16, 12);
    headGeo.scale(0.88, 1.1, 0.98);
    const hairGeo = new THREE.SphereGeometry(0.106, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    hairGeo.rotateX(-0.35); // hairline sits higher at the front than at the back
    hairGeo.translate(0, 0.014, -0.012);
    const UPPER = 0.27;
    const FORE = 0.26;
    const upperGeo = new THREE.CapsuleGeometry(0.047, UPPER - 0.07, 3, 8);
    upperGeo.translate(0, -UPPER / 2, 0); // pivot at the shoulder, along -y
    const foreGeo = new THREE.CapsuleGeometry(0.04, FORE - 0.06, 3, 8);
    foreGeo.translate(0, -FORE / 2, 0); // pivot at the elbow
    const handGeo = new THREE.SphereGeometry(0.043, 10, 8);
    handGeo.scale(0.8, 1.1, 0.55);
    const torsoIM = new THREE.InstancedMesh(torsoGeo, clothMat, N);
    const neckIM = new THREE.InstancedMesh(neckGeo, skinMat, N);
    const headIM = new THREE.InstancedMesh(headGeo, skinMat, N);
    const hairIM = new THREE.InstancedMesh(hairGeo, hairMat, N);
    const upperIM = new THREE.InstancedMesh(upperGeo, clothMat, N * 2);
    const foreIM = new THREE.InstancedMesh(foreGeo, clothMat, N * 2);
    const handIM = new THREE.InstancedMesh(handGeo, skinMat, N * 2);
    const col = new THREE.Color();
    const P = people.map((s, i) => {
      const right = new THREE.Vector3().crossVectors(s.fwd, UP).normalize();
      const sc = 0.92 + Math.random() * 0.18;
      const torso = s.pos.clone().add(new THREE.Vector3(0, 0.45 + 0.36 * sc, 0)).addScaledVector(s.fwd, -0.06);
      const lean = (Math.random() - 0.5) * 0.1;
      const tq = new THREE.Quaternion().setFromUnitVectors(Z, s.fwd)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.04 + Math.random() * 0.08))
        .multiply(new THREE.Quaternion().setFromAxisAngle(Z, lean));
      m.compose(torso, tq, new THREE.Vector3(sc, sc, sc));
      torsoIM.setMatrixAt(i, m);
      const neck = torso.clone().add(new THREE.Vector3(0, 0.38 * sc, 0));
      m.compose(neck, tq, new THREE.Vector3(sc, sc, sc));
      neckIM.setMatrixAt(i, m);
      const cloth = pick(CLOTHES);
      const skin = pick(SKIN);
      const shortSleeves = Math.random() < 0.22;
      torsoIM.setColorAt(i, col.set(cloth));
      neckIM.setColorAt(i, col.set(skin));
      headIM.setColorAt(i, col.set(skin));
      hairIM.setColorAt(i, col.set(Math.random() < 0.12 ? skin : pick(HAIR)));
      for (const k of [2 * i, 2 * i + 1]) {
        upperIM.setColorAt(k, col.set(cloth));
        foreIM.setColorAt(k, col.set(shortSleeves ? skin : cloth));
        handIM.setColorAt(k, col.set(skin));
      }
      const shoulderY = 0.2 * sc;
      return {
        fwd: s.fwd, right, sc,
        head: torso.clone().add(new THREE.Vector3(0, 0.5 * sc, 0)),
        shoulder: [torso.clone().add(new THREE.Vector3(0, shoulderY, 0)).addScaledVector(right, -0.19 * sc),
          torso.clone().add(new THREE.Vector3(0, shoulderY, 0)).addScaledVector(right, 0.19 * sc)],
        chest: torso.clone().add(new THREE.Vector3(0, 0.04 * sc, 0)).addScaledVector(s.fwd, 0.27 * sc),
        lap: torso.clone().add(new THREE.Vector3(0, -0.3 * sc, 0)).addScaledVector(s.fwd, 0.26 * sc),
        yaw: 0, pitch: 0, lag: 1.5 + Math.random() * 3, jitter: Math.random() * 10,
        clapFrom: 0, clapUntil: -1, clapRate: 3.6 + Math.random() * 2.2, phase: Math.random() * 6.28,
      };
    });
    for (const im of [torsoIM, neckIM, headIM, hairIM, upperIM, foreIM, handIM]) group.add(im);
    for (const im of [headIM, hairIM, upperIM, foreIM, handIM]) im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // lighting rig: a truss around the arena above the front rows, lined with lamps
    const rigY = floorY + 6.2;
    const RX = 5.3;
    const RZ = 4.2;
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.5, metalness: 0.7 });
    for (const [w, d, x, z] of [[2 * RX + 0.3, 0.3, 0, RZ], [2 * RX + 0.3, 0.3, 0, -RZ], [0.3, 2 * RZ, RX, 0], [0.3, 2 * RZ, -RX, 0]]) {
      const t = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), trussMat);
      t.position.set(x, rigY, z);
      group.add(t);
    }
    const fixtures = [];
    for (let x = -RX + 0.6; x <= RX - 0.6; x += 1.05) fixtures.push([x, RZ], [x, -RZ]);
    for (let z = -RZ + 0.9; z <= RZ - 0.9; z += 1.05) fixtures.push([RX, z], [-RX, z]);
    const canGeo = new THREE.CylinderGeometry(0.12, 0.15, 0.34, 16);
    canGeo.rotateX(Math.PI / 2); // aim along +z
    const lensGeo = new THREE.CircleGeometry(0.11, 20);
    lensGeo.translate(0, 0, 0.171);
    const cans = new THREE.InstancedMesh(canGeo, new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.4, metalness: 0.6 }), fixtures.length);
    const lenses = new THREE.InstancedMesh(lensGeo, new THREE.MeshBasicMaterial({ color: 0xfff1d6 }), fixtures.length);
    fixtures.forEach(([x, z], i) => {
      const pos = new THREE.Vector3(x, rigY - 0.32, z);
      // alternate: aim at the table, or at the stand behind
      const aim = i % 3 === 0 ? new THREE.Vector3(x * 1.6, floorY + 1.5, z * 1.6) : new THREE.Vector3(x * 0.15, 0, z * 0.15);
      q.setFromUnitVectors(Z, aim.sub(pos).normalize());
      m.compose(pos, q, one);
      cans.setMatrixAt(i, m);
      lenses.setMatrixAt(i, m);
    });
    group.add(cans, lenses);

    // house lights: a dim wash on each stand from above the table, no shadows
    for (const st of STANDS) {
      const n = st.axis === 'x' ? new THREE.Vector3(0, 0, st.sign) : new THREE.Vector3(st.sign, 0, 0);
      const l = new THREE.SpotLight(0xffe2c4, 2, 0, 0.75, 1, 1.6); // audience stays well below the table's brightness
      l.position.copy(n).multiplyScalar(st.dist - 1.2).add(new THREE.Vector3(0, floorY + 5.2, 0));
      l.target.position.copy(n).multiplyScalar(st.dist + ROWS * DEPTH * 0.5).add(new THREE.Vector3(0, floorY + 1.6, 0));
      group.add(l, l.target);
    }

    let time = 0;
    const hq = new THREE.Quaternion();
    const hq2 = new THREE.Quaternion();
    const e = new THREE.Euler();
    const tmp = new THREE.Vector3();
    const hand = new THREE.Vector3();
    const elbow = new THREE.Vector3();
    const u = new THREE.Vector3();
    const bend = new THREE.Vector3();
    const seg = new THREE.Vector3();
    const DOWN = new THREE.Vector3(0, -1, 0);
    const segQ = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    // place one arm (two-bone IK): shoulder -> elbow -> hand, elbow bending down, back and out
    function arm(p, idx, side, target) {
      const sh = p.shoulder[side > 0 ? 1 : 0];
      const L1 = UPPER * p.sc;
      const L2 = FORE * p.sc;
      hand.copy(target).sub(sh);
      let d = hand.length();
      const maxD = (L1 + L2) * 0.999;
      if (d > maxD) { hand.multiplyScalar(maxD / d); d = maxD; }
      u.copy(hand).divideScalar(d);
      hand.add(sh);
      const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      bend.copy(DOWN).multiplyScalar(0.6).addScaledVector(p.fwd, -0.5).addScaledVector(p.right, side * 0.5);
      bend.addScaledVector(u, -bend.dot(u)).normalize();
      elbow.copy(sh).addScaledVector(u, a).addScaledVector(bend, h);
      seg.copy(elbow).sub(sh).normalize();
      segQ.setFromUnitVectors(DOWN, seg);
      m.compose(sh, segQ, scl.set(p.sc, p.sc, p.sc));
      upperIM.setMatrixAt(idx, m);
      seg.copy(hand).sub(elbow).normalize();
      segQ.setFromUnitVectors(DOWN, seg);
      m.compose(elbow, segQ, scl);
      foreIM.setMatrixAt(idx, m);
      m.compose(hand, segQ, scl);
      handIM.setMatrixAt(idx, m);
    }

    function update(dt, focus) {
      time += dt;
      const k = 1 - Math.exp(-dt * 3);
      P.forEach((p, i) => {
        // heads follow the action, each with their own lag and fidget
        tmp.copy(focus).sub(p.head);
        const yawT = Math.atan2(tmp.dot(p.right), tmp.dot(p.fwd)) + Math.sin(time * 0.3 + p.jitter) * 0.08;
        const pitchT = Math.atan2(tmp.y, Math.hypot(tmp.dot(p.right), tmp.dot(p.fwd)));
        p.yaw += (Math.max(-1.1, Math.min(1.1, yawT)) - p.yaw) * (1 - Math.exp(-dt * p.lag));
        p.pitch += (Math.max(-0.7, Math.min(0.4, pitchT)) - p.pitch) * k;
        hq.setFromUnitVectors(Z, p.fwd);
        e.set(-p.pitch, p.yaw, 0, 'YXZ');
        hq.multiply(hq2.setFromEuler(e));
        m.compose(p.head, hq, scl.set(p.sc, p.sc, p.sc));
        headIM.setMatrixAt(i, m);
        hairIM.setMatrixAt(i, m);

        // hands resting on the lap, or clapping in front of the chest
        const clapping = time >= p.clapFrom && time < p.clapUntil;
        const target = clapping ? p.chest : p.lap;
        const spread = clapping
          ? 0.025 + 0.07 * (0.5 + 0.5 * Math.sin((time - p.clapFrom) * p.clapRate * Math.PI * 2 + p.phase))
          : 0.09;
        for (const side of [-1, 1]) {
          tmp.copy(target).addScaledVector(p.right, side * spread * p.sc);
          arm(p, 2 * i + (side > 0 ? 1 : 0), side, tmp);
        }
      });
      for (const im of [headIM, hairIM, upperIM, foreIM, handIM]) im.instanceMatrix.needsUpdate = true;
    }

    // kind: 'small' | 'polite' | 'big'
    function applause(kind) {
      const share = kind === 'big' ? 0.97 : kind === 'polite' ? 0.75 : 0.35;
      const dur = kind === 'big' ? [8, 12] : kind === 'polite' ? [4, 7] : [2.2, 4];
      for (const p of P) {
        if (Math.random() > share) continue;
        p.clapFrom = time + Math.random() * 0.45;
        p.clapUntil = p.clapFrom + dur[0] + Math.random() * (dur[1] - dur[0]);
      }
    }

    update(0, new THREE.Vector3(0, 0, 0));
    return { group, update, applause, count: N };
  }

  S.Crowd = { build };
})();
