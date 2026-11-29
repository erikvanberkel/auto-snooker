// Runtime hands: skinned meshes, fingernails, poses and placement on the cue / cloth.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const DEG = Math.PI / 180;
  const NAMES = ['index', 'middle', 'ring', 'little'];

  // pose: per bone [flex, abduction(+radial), twist] in degrees; bone 0 is the wrist/root.
  function pose(o) {
    const a = new Float32Array(48);
    const set = (bi, f = 0, ab = 0, tw = 0) => { a[bi * 3] = f; a[bi * 3 + 1] = ab; a[bi * 3 + 2] = tw; };
    if (o.wrist) set(0, ...o.wrist);
    const t = o.thumb;
    set(1, t[0], t[1], t[2]);
    set(2, t[3], t[5] || 0, t[6] || 0);
    set(3, t[4]);
    NAMES.forEach((n, i) => {
      const f = o[n];
      const b = 4 + i * 3;
      set(b, f[0], f[1], f[4] || 0);
      set(b + 1, f[2]);
      set(b + 2, f[3]);
    });
    return a;
  }

  const POSES = {
    relaxed: pose({ thumb: [6, 0, 0, 12, 10], index: [16, 0, 22, 12], middle: [18, 0, 26, 14], ring: [20, 0, 29, 15], little: [22, 0, 32, 16] }),
    bridge: pose({
      wrist: [-10, 0, 0],
      thumb: [-5, -25, 0, 0, -5],
      index: [30, 10, 12, 5], middle: [33, 2, 12, 6], ring: [33, -8, 12, 6], little: [30, -19, 12, 6],
    }),
    bridgeHigh: pose({
      wrist: [-4, 0, 0],
      thumb: [-5, -25, 0, 0, -5],
      index: [64, 10, 10, 4], middle: [68, 2, 10, 4], ring: [68, -8, 10, 4], little: [64, -19, 10, 4],
    }),
    // chalk cube pinched between the thumb pad and the index/middle finger pads
    chalkHold: pose({ thumb: [54, -11, -70, -5, -15], index: [42, 2, 38, 16], middle: [46, -2, 42, 18], ring: [66, -4, 78, 36], little: [70, -8, 76, 36] }),
    grip: pose({ thumb: [40, -8, 30, 22, 18], index: [34, -2, 88, 42], middle: [28, 0, 92, 46], ring: [26, 3, 90, 44], little: [24, 7, 84, 40] }),
    gripLoose: pose({ thumb: [34, -6, 28, 16, 12], index: [28, -2, 76, 34], middle: [22, 0, 78, 36], ring: [20, 3, 74, 34], little: [16, 7, 66, 30] }),
  };

  function blendPose(a, b, t, out = new Float32Array(48)) {
    for (let i = 0; i < 48; i++) out[i] = a[i] + (b[i] - a[i]) * t;
    return out;
  }

  // A fingernail that follows the dorsal curvature of the distal phalanx (cm).
  function nailGeometry(Ld, r2, r3, flat) {
    const tipC = Ld - r3;
    const rAt = (y) => (y < tipC ? r2 + (r3 - r2) * (y / tipC) : Math.sqrt(Math.max(0, r3 * r3 - (y - tipC) ** 2)));
    const y0 = Ld * 0.36;
    const Lg = Ld * 0.6;
    const W = 2 * rAt(y0 + Lg * 0.4) * 0.8;
    const NS = 12;
    const NT = 14;
    const pos = [];
    const col = [];
    for (let it = 0; it <= NT; it++) {
      const t = it / NT;
      const y = y0 + t * Lg;
      const w = Math.pow(1 - Math.pow(Math.abs(2 * t - 1), 3), 1 / 3);
      const r = rAt(Math.min(y, Ld - 0.02));
      for (let is = 0; is <= NS; is++) {
        const s = -1 + (2 * is) / NS;
        const x = s * w * W * 0.5;
        const z = flat * Math.sqrt(Math.max(r * r - x * x, 0)) + 0.03 + 0.03 * (1 - s * s) * w;
        pos.push(x, y, z);
        const freeEdge = t > 0.86 ? 1 : 0;
        const lunula = Math.max(0, 1 - Math.hypot(s * 1.2, (t - 0.05) * 5));
        const k = Math.max(freeEdge * 0.9, lunula * 0.6);
        col.push(1 + 0.04 * k, 1 + 0.08 * k, 1 + 0.08 * k);
      }
    }
    const idx = [];
    for (let it = 0; it < NT; it++) {
      for (let is = 0; is < NS; is++) {
        const a = it * (NS + 1) + is;
        const b = a + 1;
        const c = a + NS + 2;
        const d = a + NS + 1;
        idx.push(a, b, c, a, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.scale(0.01, 0.01, 0.01);
    return g;
  }

  class Hand {
    constructor(data, side) {
      const m = data.mesh;
      const M = data.model;
      this.side = side;
      this.rad = M.rad;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(m.col, 4));
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.skinIndex, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
      geo.setIndex(new THREE.BufferAttribute(m.idx, 1));
      this.material = new THREE.MeshPhysicalMaterial({
        color: 0xe0ac8f, vertexColors: true, transparent: true, roughness: 0.56, metalness: 0,
        sheen: 0.45, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xff7b5c),
        clearcoat: 0.05, clearcoatRoughness: 0.7,
      });
      this.mesh = new THREE.SkinnedMesh(geo, this.material);
      this.mesh.castShadow = true;
      this.mesh.receiveShadow = true;
      this.mesh.frustumCulled = false;
      this.bones = [];
      this.restQ = [];
      const abs = [];
      M.bones.forEach((b, i) => {
        const bone = new THREE.Bone();
        bone.name = b.name;
        const A = new THREE.Matrix4().makeBasis(
          new THREE.Vector3(...b.x), new THREE.Vector3(...b.y), new THREE.Vector3(...b.z));
        A.setPosition(b.pos[0] * 0.01, b.pos[1] * 0.01, b.pos[2] * 0.01);
        abs.push(A);
        const local = b.parent < 0 ? A.clone() : abs[b.parent].clone().invert().multiply(A);
        local.decompose(bone.position, bone.quaternion, bone.scale);
        this.restQ.push(bone.quaternion.clone());
        (b.parent < 0 ? this.mesh : this.bones[b.parent]).add(bone);
        this.bones.push(bone);
      });
      this.mesh.updateMatrixWorld(true);
      this.mesh.bind(new THREE.Skeleton(this.bones));

      this.nailMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xf0c6b8, vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.22,
      });
      const F = S.HandModel.FINGERS;
      NAMES.forEach((n, i) => {
        const f = F[i];
        const nail = new THREE.Mesh(nailGeometry(f.len[2], f.r[2], f.r[3], S.HandModel.FLAT), this.nailMaterial);
        nail.castShadow = true;
        this.bones[6 + i * 3].add(nail);
      });
      const tn = new THREE.Mesh(nailGeometry(2.55, 0.97, 0.85, 1), this.nailMaterial);
      tn.castShadow = true;
      this.bones[3].add(tn);

      this.cur = new Float32Array(48);
      this._e = new THREE.Euler();
      this._q = new THREE.Quaternion();
      this._m = new THREE.Matrix4();
      // chalk cube (22 mm, with the worn cup on its working face)
      this.chalk = new THREE.Group();
      this.chalkMat = new THREE.MeshStandardMaterial({ color: 0x2b66b3, roughness: 0.95 });
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.021, 0.021, 0.021), this.chalkMat);
      cube.castShadow = true;
      this.chalkCupMat = new THREE.MeshStandardMaterial({ color: 0x1b4580, roughness: 1 });
      const cup = new THREE.Mesh(new THREE.CircleGeometry(0.0065, 24), this.chalkCupMat);
      cup.position.z = 0.01055;
      this.chalk.add(cube, cup);
      this.chalk.visible = false;
      this.mesh.add(this.chalk);

      this.setPose(POSES.relaxed);
    }

    setTone(skin, nail) {
      this.material.color.set(skin);
      this.nailMaterial.color.set(nail);
    }

    setPose(p) {
      this.cur.set(p);
      for (let bi = 0; bi < 16; bi++) {
        const f = p[bi * 3] * DEG;
        const ab = p[bi * 3 + 1] * DEG;
        const tw = p[bi * 3 + 2] * DEG;
        this._e.set(-f, -this.rad * tw, -this.rad * ab, 'ZXY');
        this._q.setFromEuler(this._e);
        this.bones[bi].quaternion.copy(this.restQ[bi]).multiply(this._q);
      }
    }

    // point given in a bone's frame (cm) -> mesh space (m)
    local(bi, off = [0, 0, 0]) {
      const chain = [];
      let b = this.bones[bi];
      while (b && b.isBone) { chain.unshift(b); b = b.parent; }
      const m = this._m.identity();
      for (const bb of chain) { bb.updateMatrix(); m.multiply(bb.matrix); }
      return new THREE.Vector3(off[0] * 0.01, off[1] * 0.01, off[2] * 0.01).applyMatrix4(m);
    }

    // ---- placement ----

    // Grip the cue: `anchor` is a point on the cue axis, `dir` points butt -> tip.
    placeGrip(anchor, dir, swing = 0, cueR = 0.0135) {
      const MCP = this.local(4);
      const PIP = this.local(5);
      const DIP = this.local(6);
      const MCP2 = this.local(7);
      const PIP2 = this.local(8);
      const DIP2 = this.local(9);
      const hook = (a, b, c) => {
        const d1 = b.clone().sub(a).normalize();
        const d2 = c.clone().sub(b).normalize();
        const cosPhi = Math.max(-0.99, Math.min(0.99, -d1.dot(d2)));
        const half = Math.acos(cosPhi) / 2;
        const bis = d2.clone().sub(d1).normalize();
        return { c: b.clone().addScaledVector(bis, (0.0075 + cueR) / Math.sin(half)), n: d1.clone().cross(d2).normalize() };
      };
      const h1 = hook(MCP, PIP, DIP);
      const h2 = hook(MCP2, PIP2, DIP2);
      const C = h1.c.clone().add(h2.c).multiplyScalar(0.5);
      const a = h1.n.clone().add(h2.n).normalize();
      if (a.x * this.rad < 0) a.negate();
      const w = C.clone().negate();
      w.addScaledVector(a, -w.dot(a)).normalize();
      const Lm = new THREE.Matrix4().makeBasis(a, w, a.clone().cross(w));
      const up = new THREE.Vector3(0, 1, 0);
      up.addScaledVector(dir, -up.dot(dir)).normalize();
      const Wm = new THREE.Matrix4().makeBasis(dir, up, dir.clone().cross(up));
      const R = Wm.multiply(Lm.transpose());
      const side = dir.clone().cross(up).normalize();
      R.premultiply(new THREE.Matrix4().makeRotationAxis(side, swing));
      this.mesh.quaternion.setFromRotationMatrix(R);
      const off = C.clone().applyQuaternion(this.mesh.quaternion);
      this.mesh.position.copy(anchor).sub(off);
    }

    // Pose the pinch and work out (in mesh space) where the chalk sits and which way its cup faces.
    prepareChalk() {
      this.setPose(POSES.chalkHold);
      const pi = this.local(6, [0, 1.5, -0.55]);
      const pm = this.local(9, [0, 1.6, -0.55]);
      const n = this.local(6, [0, 1.5, -1]).sub(this.local(6, [0, 1.5, 0]))
        .add(this.local(9, [0, 1.6, -1]).sub(this.local(9, [0, 1.6, 0]))).normalize();
      const C = pi.clone().add(pm).multiplyScalar(0.5).addScaledVector(n, 0.0115);
      // the cup faces out past the fingertips
      const face = this.local(6, [0, 2, 0]).sub(this.local(6)).add(this.local(9, [0, 2, 0]).sub(this.local(9))).normalize();
      face.addScaledVector(n, -face.dot(n)).normalize();
      const third = face.clone().cross(n);
      this.chalk.position.copy(C);
      this.chalk.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(n, third, face));
      this._chalkC = C;
      this._chalkFace = face;
    }

    // Hold the chalk on the cue tip: `tip` is the tip position, `dir` the cue direction (butt -> tip).
    placeChalk(tip, dir, twist = 0) {
      const C = this._chalkC;
      const face = this._chalkFace;
      const dz = new THREE.Vector3(0, 0, 1);
      dz.addScaledVector(face, -dz.dot(face)).normalize();
      const Lm = new THREE.Matrix4().makeBasis(face, dz, face.clone().cross(dz));
      const b1 = dir.clone().negate();
      const up = new THREE.Vector3(0, 1, 0);
      up.addScaledVector(b1, -up.dot(b1)).normalize().applyAxisAngle(b1, twist);
      const Wm = new THREE.Matrix4().makeBasis(b1, up, b1.clone().cross(up));
      this.mesh.quaternion.setFromRotationMatrix(Wm.multiply(Lm.transpose()));
      const centre = tip.clone().addScaledVector(dir, 0.0105);
      this.mesh.position.copy(centre).sub(C.clone().applyQuaternion(this.mesh.quaternion));
    }

    // Bridge on the cloth/rail. Returns the world point the cue axis passes through.
    placeBridge(bridgeXZ, fwd, surfaceY, cueR = 0.0058, high = false) {
      // tilt the wrist until the heel of the hand and the finger pads both rest on the surface
      // (a high bridge stands on the fingertips only, palm raised over an obstructing ball)
      const pose = (high ? POSES.bridgeHigh : POSES.bridge).slice();
      let bestW = pose[0];
      let bestE = Infinity;
      for (let w = -30; w <= 16 && !high; w += 1) {
        pose[0] = w;
        this.setPose(pose);
        const heelZ = this.local(0, HEEL).z;
        let tipZ = Infinity;
        for (const [bi, len] of F_TIPS) tipZ = Math.min(tipZ, this.local(bi, [0, len * 0.72, -0.55]).z);
        const e = Math.abs(heelZ - tipZ);
        if (e < bestE) { bestE = e; bestW = w; }
      }
      pose[0] = bestW;
      this.setPose(pose);
      this.bridgePose = pose;
      const tp = this.local(2);
      const ti = this.local(3);
      const t = ti.clone().sub(tp);
      t.z = 0;
      t.normalize();
      const n = new THREE.Vector3(0, 0, 1);
      const Lm = new THREE.Matrix4().makeBasis(t, n, t.clone().cross(n));
      const up = new THREE.Vector3(0, 1, 0);
      const f = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
      const Wm = new THREE.Matrix4().makeBasis(f, up, f.clone().cross(up));
      this.mesh.quaternion.setFromRotationMatrix(Wm.multiply(Lm.transpose()));
      const q = this.mesh.quaternion;
      // cue centre: resting on the index knuckle and against the raised thumb
      const K = this.local(4);
      const ax = ti.clone().sub(tp);
      const sAx = Math.max(0, Math.min(1.4, K.clone().sub(tp).dot(t) / ax.dot(t)));
      const Tc = tp.clone().addScaledVector(ax, sAx).sub(K);
      const e1 = new THREE.Vector3(0, 0, 1);
      const e2 = t.clone().cross(e1);
      const a = Tc.dot(e2);
      const b = Tc.dot(e1);
      const R1 = 0.0102 + cueR;
      const R2 = 0.0098 + cueR;
      const d = Math.hypot(a, b);
      let px = 0;
      let py = R1;
      if (d < R1 + R2 && d > 1e-5) {
        const l = (R1 * R1 - R2 * R2 + d * d) / (2 * d);
        const hh = Math.sqrt(Math.max(0, R1 * R1 - l * l));
        const bx = (a * l) / d;
        const by = (b * l) / d;
        const c1 = [bx - (b / d) * hh, by + (a / d) * hh];
        const c2 = [bx + (b / d) * hh, by - (a / d) * hh];
        [px, py] = c1[1] > c2[1] ? c1 : c2;
      }
      const V = K.clone().addScaledVector(e2, px).addScaledVector(e1, py);
      const Vw = V.clone().applyQuaternion(q);
      let minY = Infinity;
      F_TIPS.forEach(([bi, len]) => {
        const p = this.local(bi, [0, len * 0.72, -0.55]).applyQuaternion(q);
        minY = Math.min(minY, p.y);
      });
      if (!high) {
        const heel = this.local(0, HEEL).applyQuaternion(q);
        minY = Math.min(minY, heel.y + 0.002);
      }
      this.mesh.position.set(bridgeXZ.x - Vw.x, surfaceY - minY, bridgeXZ.z - Vw.z);
      return new THREE.Vector3(bridgeXZ.x, surfaceY - minY + Vw.y, bridgeXZ.z);
    }
  }
  const F_TIPS = [[6, 2.0], [9, 2.15], [12, 2.1], [15, 1.85]];
  const HEEL = [0, 2.2, -1.7];

  let built = null;
  function create() {
    if (!built) built = S.HandModel.buildAll();
    return { left: new Hand(built.left, 'left'), right: new Hand(built.right, 'right') };
  }

  S.Hands = { create, POSES, blendPose, pose };
})();
