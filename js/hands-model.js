// Procedural anatomical hand: an SDF sculpture (cm units, rest pose flat, palm -z,
// fingers +y) polygonised with surface nets and skinned to a 16-bone skeleton.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const DEG = Math.PI / 180;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => mul(a, 1 / Math.hypot(a[0], a[1], a[2]));
  const lerp3 = (a, b, t) => add(a, mul(sub(b, a), t));

  // Finger anatomy (cm). mcp in (radial u, y, z); spread in degrees toward radial.
  const FINGERS = [
    { name: 'index', mcp: [3.0, 9.55, 0.05], spread: 7, len: [4.0, 2.35, 2.0], r: [0.98, 0.86, 0.75, 0.64] },
    { name: 'middle', mcp: [0.95, 10.05, 0.2], spread: 1.5, len: [4.45, 2.8, 2.15], r: [1.0, 0.88, 0.77, 0.66] },
    { name: 'ring', mcp: [-1.05, 9.7, 0.1], spread: -5, len: [4.1, 2.6, 2.1], r: [0.94, 0.83, 0.72, 0.62] },
    { name: 'little', mcp: [-2.85, 8.65, -0.1], spread: -12, len: [3.3, 1.95, 1.85], r: [0.83, 0.73, 0.63, 0.55] },
  ];
  const FLAT = 0.86; // finger cross-section thickness / width

  function cone(a, b, r1, r2, bones, sx = 1, sz = 1) {
    const ba = [(b[0] - a[0]) / sx, b[1] - a[1], (b[2] - a[2]) / sz];
    const l2 = dot(ba, ba);
    const rr = r1 - r2;
    return {
      k: 0, a, b, ax: a[0], ay: a[1], az: a[2], bax: ba[0], bay: ba[1], baz: ba[2],
      l2, rr, a2: l2 - rr * rr, il2: 1 / l2, r1, r2, isx: 1 / sx, isz: 1 / sz, sc: Math.min(sx, sz),
      bones, reach: Math.max(r1, r2) * Math.max(sx, sz),
    };
  }

  function ell(c, r, e1, e2, e3, bones) {
    return { k: 1, a: c, b: c, c, r, e: [...e1, ...e2, ...e3], bones, reach: Math.max(...r) };
  }

  function evalPrim(p, x, y, z) {
    if (p.k === 0) {
      const pax = (x - p.ax) * p.isx;
      const pay = y - p.ay;
      const paz = (z - p.az) * p.isz;
      const yv = pax * p.bax + pay * p.bay + paz * p.baz;
      const zv = yv - p.l2;
      const qx = pax * p.l2 - p.bax * yv;
      const qy = pay * p.l2 - p.bay * yv;
      const qz = paz * p.l2 - p.baz * yv;
      const x2 = qx * qx + qy * qy + qz * qz;
      const y2 = yv * yv * p.l2;
      const z2 = zv * zv * p.l2;
      const k = Math.sign(p.rr) * p.rr * p.rr * x2;
      let d;
      if (Math.sign(zv) * p.a2 * z2 > k) d = Math.sqrt(x2 + z2) * p.il2 - p.r2;
      else if (Math.sign(yv) * p.a2 * y2 < k) d = Math.sqrt(x2 + y2) * p.il2 - p.r1;
      else d = (Math.sqrt(x2 * p.a2 * p.il2) + yv * p.rr) * p.il2 - p.r1;
      return d * p.sc;
    }
    const dx = x - p.c[0];
    const dy = y - p.c[1];
    const dz = z - p.c[2];
    const e = p.e;
    const lx = (dx * e[0] + dy * e[1] + dz * e[2]) / p.r[0];
    const ly = (dx * e[3] + dy * e[4] + dz * e[5]) / p.r[1];
    const lz = (dx * e[6] + dy * e[7] + dz * e[8]) / p.r[2];
    const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
    const k1 = Math.sqrt((lx / p.r[0]) ** 2 + (ly / p.r[1]) ** 2 + (lz / p.r[2]) ** 2);
    return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(...p.r);
  }

  function smin(a, b, k) {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  }

  function buildModel(rad) {
    const U = (u, y, z) => [rad * u, y, z];
    const Z = [0, 0, 1];
    const bones = [];
    const prims = [];
    const groups = { palm: [], fingers: [], thumb: [] };
    const landmarks = {};
    const addBone = (name, parent, pos, y, zHint) => {
      const yy = norm(y);
      const zz = norm(sub(zHint, mul(yy, dot(zHint, yy))));
      bones.push({ name, parent, pos, x: cross(yy, zz), y: yy, z: zz });
      return bones.length - 1;
    };
    const P = (prim, list) => { prims.push(prim); list.push(prims.length - 1); return prim; };
    const root = addBone('root', -1, [0, 0, 0], [0, 1, 0], Z);

    // ---- thumb ----
    const tdir = (a, b) => U(Math.sin(a * DEG) * Math.cos(b * DEG), Math.cos(a * DEG) * Math.cos(b * DEG), Math.sin(b * DEG));
    const tCMC = U(2.3, 2.4, -0.7);
    const td = [tdir(42, -10), tdir(32, -5), tdir(22, 0)];
    const tl = [4.3, 3.1, 2.55];
    const tMCP = add(tCMC, mul(td[0], tl[0]));
    const tIP = add(tMCP, mul(td[1], tl[1]));
    const tTip = add(tIP, mul(td[2], tl[2]));
    const tz = U(0.75, 0, 0.66);
    const bTM = addBone('thumbMeta', root, tCMC, td[0], tz);
    const bTP = addBone('thumbProx', bTM, tMCP, td[1], tz);
    const bTD = addBone('thumbDist', bTP, tIP, td[2], tz);
    const tMid = lerp3(tMCP, tIP, 0.5);
    P(cone(tCMC, tMCP, 1.25, 1.08, [[bTM, 1]]), groups.thumb);
    P(cone(tMCP, tMid, 1.07, 0.99, [[bTP, 1]]), groups.thumb);
    P(cone(tMid, tIP, 0.99, 0.98, [[bTP, 1]]), groups.thumb);
    P(cone(tIP, sub(tTip, mul(td[2], 0.85)), 0.97, 0.85, [[bTD, 1]]), groups.thumb);
    const TD = bones[bTD];
    P(ell(sub(add(tIP, mul(td[2], 1.3)), mul(TD.z, 0.28)), [0.78, 1.0, 0.5], TD.x, TD.y, TD.z, [[bTD, 1]]), groups.thumb);
    landmarks.thumbTip = { bone: bTD, len: tl[2], r: 0.85 };

    // ---- fingers ----
    FINGERS.forEach((F) => {
      const A = F.spread * DEG;
      const dir = U(Math.sin(A), Math.cos(A), 0);
      const J0 = U(...F.mcp);
      const J1 = add(J0, mul(dir, F.len[0]));
      const J2 = add(J1, mul(dir, F.len[1]));
      const tip = add(J2, mul(dir, F.len[2]));
      const b0 = addBone(F.name + 'Prox', root, J0, dir, Z);
      const b1 = addBone(F.name + 'Mid', b0, J1, dir, Z);
      const b2 = addBone(F.name + 'Dist', b1, J2, dir, Z);
      const list = [];
      const phal = (a, b, ra, rb, bone, pinch) => {
        const m = lerp3(a, b, 0.5);
        const rm = pinch * (ra + rb) * 0.5;
        P(cone(a, m, ra, rm, [[bone, 1]], 1, FLAT), list);
        P(cone(m, b, rm, rb, [[bone, 1]], 1, FLAT), list);
      };
      phal(J0, J1, F.r[0], F.r[1], b0, 0.975);
      phal(J1, J2, F.r[1], F.r[2], b1, 0.975);
      P(cone(J2, sub(tip, mul(dir, F.r[3])), F.r[2], F.r[3], [[b2, 1]], 1, FLAT), list);
      const D = bones[b2];
      P(ell(add(add(J2, mul(dir, F.len[2] * 0.52)), [0, 0, -0.2]), [F.r[3] * 0.86, F.len[2] * 0.4, F.r[3] * 0.6], D.x, D.y, D.z, [[b2, 1]]), list);
      groups.fingers.push(list);
      // metacarpal running through the palm into the knuckle
      P(cone(U(F.mcp[0] * 0.62, 1.2, 0.0), J0, 1.25, 1.0, [[root, 1]]), groups.palm);
      landmarks[F.name + 'Tip'] = { bone: b2, len: F.len[2], r: F.r[3] };
    });

    // ---- palm volumes ----
    const ex = [1, 0, 0];
    const ey = [0, 1, 0];
    P(ell(U(0.2, 6.0, -0.5), [3.3, 3.4, 0.95], ex, ey, Z, [[root, 1]]), groups.palm);
    P(ell(U(0.05, 8.75, -0.55), [3.6, 1.15, 0.72], ex, ey, Z, [[root, 1]]), groups.palm);
    const then2 = norm(U(0.45, 1, 0));
    P(ell(U(2.55, 4.1, -0.85), [1.65, 2.7, 1.15], cross(then2, Z), then2, Z, [[bTM, 0.55], [root, 0.45]]), groups.palm);
    P(ell(U(-2.45, 4.3, -0.6), [1.25, 2.9, 0.95], ex, ey, Z, [[root, 1]]), groups.palm);
    P(cone(U(0, 1.8, 0.05), U(0, -4.6, 0.1), 1.85, 1.95, [[root, 1]], 1.6, 1), groups.palm);

    return { rad, bones, prims, groups, landmarks };
  }

  function sdf(M, x, y, z, dists) {
    const pr = M.prims;
    let palm = 1e9;
    for (const i of M.groups.palm) {
      const d = evalPrim(pr[i], x, y, z);
      if (dists) dists[i] = d;
      palm = smin(palm, d, 1.1);
    }
    let total = palm;
    for (const list of M.groups.fingers) {
      let fd = 1e9;
      for (const i of list) {
        const d = evalPrim(pr[i], x, y, z);
        if (dists) dists[i] = d;
        fd = smin(fd, d, 0.06);
      }
      total = smin(total, fd, 0.55);
    }
    let td = 1e9;
    for (const i of M.groups.thumb) {
      const d = evalPrim(pr[i], x, y, z);
      if (dists) dists[i] = d;
      td = smin(td, d, 0.08);
    }
    return smin(total, td, 1.0);
  }

  // Surface nets polygonisation of the SDF.
  function polygonize(M, h) {
    const lo = [1e9, 1e9, 1e9];
    const hi = [-1e9, -1e9, -1e9];
    for (const p of M.prims) {
      for (const q of [p.a, p.b]) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], q[k] - p.reach - 0.5);
          hi[k] = Math.max(hi[k], q[k] + p.reach + 0.5);
        }
      }
    }
    const nx = Math.ceil((hi[0] - lo[0]) / h) + 1;
    const ny = Math.ceil((hi[1] - lo[1]) / h) + 1;
    const nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
    const f = new Float32Array(nx * ny * nz);
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          f[i + nx * (j + ny * k)] = sdf(M, lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
        }
      }
    }
    const cx = nx - 1;
    const cy = ny - 1;
    const cz = nz - 1;
    const cell = new Int32Array(cx * cy * cz).fill(-1);
    const pos = [];
    const CORN = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const v = new Float32Array(8);
    for (let k = 0; k < cz; k++) {
      for (let j = 0; j < cy; j++) {
        for (let i = 0; i < cx; i++) {
          let mask = 0;
          for (let c = 0; c < 8; c++) {
            const o = CORN[c];
            v[c] = f[i + o[0] + nx * (j + o[1] + ny * (k + o[2]))];
            if (v[c] < 0) mask |= 1 << c;
          }
          if (mask === 0 || mask === 255) continue;
          let sx = 0;
          let sy = 0;
          let sz = 0;
          let cnt = 0;
          for (const [e0, e1] of EDGES) {
            if ((v[e0] < 0) === (v[e1] < 0)) continue;
            const t = v[e0] / (v[e0] - v[e1]);
            const a = CORN[e0];
            const b = CORN[e1];
            sx += a[0] + (b[0] - a[0]) * t;
            sy += a[1] + (b[1] - a[1]) * t;
            sz += a[2] + (b[2] - a[2]) * t;
            cnt++;
          }
          cell[i + cx * (j + cy * k)] = pos.length / 3;
          pos.push(lo[0] + (i + sx / cnt) * h, lo[1] + (j + sy / cnt) * h, lo[2] + (k + sz / cnt) * h);
        }
      }
    }
    const idx = [];
    const C = (i, j, k) => cell[i + cx * (j + cy * k)];
    const quad = (a, b, c, d, flip) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (flip) idx.push(a, c, b, a, d, c);
      else idx.push(a, b, c, a, c, d);
    };
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const f0 = f[i + nx * (j + ny * k)];
          const in0 = f0 < 0;
          if (i < cx && j > 0 && k > 0 && j < cy && k < cz) {
            if (in0 !== (f[i + 1 + nx * (j + ny * k)] < 0)) quad(C(i, j - 1, k - 1), C(i, j, k - 1), C(i, j, k), C(i, j - 1, k), !in0);
          }
          if (j < cy && i > 0 && k > 0 && i < cx && k < cz) {
            if (in0 !== (f[i + nx * (j + 1 + ny * k)] < 0)) quad(C(i - 1, j, k - 1), C(i - 1, j, k), C(i, j, k), C(i, j, k - 1), !in0);
          }
          if (k < cz && i > 0 && j > 0 && i < cx && j < cy) {
            if (in0 !== (f[i + nx * (j + ny * (k + 1))] < 0)) quad(C(i - 1, j - 1, k), C(i, j - 1, k), C(i, j, k), C(i - 1, j, k), !in0);
          }
        }
      }
    }
    return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
  }

  const smooth = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  // Mesh + skin weights + vertex colours for one hand (cm in, metres out).
  function buildMesh(M) {
    const { pos, idx } = polygonize(M, 0.155);
    const n = pos.length / 3;
    const nrm = new Float32Array(n * 3);
    const e = 0.01;
    for (let i = 0; i < n; i++) {
      let x = pos[i * 3];
      let y = pos[i * 3 + 1];
      let z = pos[i * 3 + 2];
      let gx = 0;
      let gy = 0;
      let gz = 1;
      for (let it = 0; it < 3; it++) {
        const d = sdf(M, x, y, z);
        gx = (sdf(M, x + e, y, z) - sdf(M, x - e, y, z)) / (2 * e);
        gy = (sdf(M, x, y + e, z) - sdf(M, x, y - e, z)) / (2 * e);
        gz = (sdf(M, x, y, z + e) - sdf(M, x, y, z - e)) / (2 * e);
        const g2 = gx * gx + gy * gy + gz * gz;
        if (it < 2 && g2 > 1e-6) {
          x -= (d * gx) / g2;
          y -= (d * gy) / g2;
          z -= (d * gz) / g2;
        }
      }
      const gl = Math.hypot(gx, gy, gz) || 1;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      nrm[i * 3] = gx / gl;
      nrm[i * 3 + 1] = gy / gl;
      nrm[i * 3 + 2] = gz / gl;
    }

    // skin weights: soft ownership by primitive distance
    const nb = M.bones.length;
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    const col = new Float32Array(n * 4);
    const dists = new Float32Array(M.prims.length);
    const acc = new Float32Array(nb);
    const TAU = 0.26;
    const joints = [];
    M.bones.forEach((b, bi) => { if (bi > 0) joints.push({ p: b.pos, dir: b.y, bi }); });
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      const z = pos[i * 3 + 2];
      sdf(M, x, y, z, dists);
      let dmin = 1e9;
      for (let p = 0; p < dists.length; p++) dmin = Math.min(dmin, dists[p]);
      acc.fill(0);
      for (let p = 0; p < dists.length; p++) {
        const w = Math.exp(-(dists[p] - dmin) / TAU);
        if (w < 1e-4) continue;
        for (const [bi, m] of M.prims[p].bones) acc[bi] += w * m;
      }
      const order = Array.from(acc.keys()).sort((a, b) => acc[b] - acc[a]).slice(0, 4);
      let sum = 0;
      for (const bi of order) sum += acc[bi];
      order.forEach((bi, k) => {
        skinIndex[i * 4 + k] = bi;
        skinWeight[i * 4 + k] = acc[bi] / sum;
      });

      // vertex colour (multiplies the skin tone of the material) + wrist fade alpha
      const nz = nrm[i * 3 + 2];
      const palmar = smooth(0.05, 0.75, -nz);
      let r = 1 + 0.05 * palmar;
      let g = 1 - 0.01 * palmar;
      let b = 1 - 0.03 * palmar;
      for (const J of joints) {
        const dx = x - J.p[0];
        const dy = y - J.p[1];
        const dz = z - J.p[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        const s = dx * J.dir[0] + dy * J.dir[1] + dz * J.dir[2];
        // knuckle redness on the back of joints
        const kn = Math.exp(-d2 / 0.45) * smooth(0.0, 0.7, nz);
        r -= 0.02 * kn;
        g -= 0.09 * kn;
        b -= 0.08 * kn;
        // palmar flexion creases just proximal to the joints
        if (J.bi !== 1 && d2 < 2.2) {
          const cr = Math.exp(-((s + 0.12) ** 2) / 0.006) * palmar;
          r -= 0.16 * cr;
          g -= 0.2 * cr;
          b -= 0.2 * cr;
        }
      }
      for (const key of Object.keys(M.landmarks)) {
        const L = M.landmarks[key];
        const B = M.bones[L.bone];
        const tip = add(B.pos, mul(B.y, L.len - L.r));
        const d2 = (x - tip[0]) ** 2 + (y - tip[1]) ** 2 + (z - tip[2]) ** 2;
        const t = Math.exp(-d2 / 0.7);
        r += 0.03 * t;
        g -= 0.05 * t;
        b -= 0.03 * t;
      }
      col[i * 4] = r;
      col[i * 4 + 1] = g;
      col[i * 4 + 2] = b;
      col[i * 4 + 3] = smooth(-4.3, -1.3, y);
    }
    for (let i = 0; i < pos.length; i++) pos[i] *= 0.01;
    return { pos, nrm, idx, skinIndex, skinWeight, col };
  }

  // Left hand = mirror image of the right hand.
  function mirrorMesh(m) {
    const pos = m.pos.slice();
    const nrm = m.nrm.slice();
    for (let i = 0; i < pos.length; i += 3) { pos[i] = -pos[i]; nrm[i] = -nrm[i]; }
    const idx = m.idx.slice();
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    return { ...m, pos, nrm, idx };
  }

  function buildAll() {
    const right = buildModel(-1);
    const left = buildModel(1);
    const meshR = buildMesh(right);
    return { right: { model: right, mesh: meshR }, left: { model: left, mesh: mirrorMesh(meshR) } };
  }

  S.HandModel = { buildAll, FINGERS, FLAT };
  if (typeof module !== 'undefined') module.exports = S;
})();
