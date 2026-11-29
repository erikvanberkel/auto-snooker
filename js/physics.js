// 2D ball physics on the table plane with sliding/rolling friction, top/back spin,
// ball-ball and cushion collisions (with rewind to exact contact) and pockets.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const C = S.C;
  const R = C.R;
  const HX = C.HX;
  const HZ = C.HZ;
  const SQ = Math.SQRT1_2;

  // ---------- table geometry ----------
  function buildTable() {
    const cm = C.CORNER_MOUTH / Math.SQRT2; // along each cushion, corner -> jaw point
    const mg = C.MIDDLE_MOUTH / 2;
    const JL = 0.085;
    const cushions = [];
    const add = (p1, p2, d1, d2, n) => cushions.push({ p1, p2, d1, d2, n });
    for (const sz of [1, -1]) {
      const z = sz * HZ;
      add({ x: -HX + cm, z }, { x: -mg, z }, { x: -SQ, z: sz * SQ }, { x: 0, z: sz }, { x: 0, z: sz });
      add({ x: mg, z }, { x: HX - cm, z }, { x: 0, z: sz }, { x: SQ, z: sz * SQ }, { x: 0, z: sz });
    }
    for (const sx of [1, -1]) {
      const x = sx * HX;
      add({ x, z: -HZ + cm }, { x, z: HZ - cm }, { x: sx * SQ, z: -SQ }, { x: sx * SQ, z: SQ }, { x: sx, z: 0 });
    }
    const segs = [];
    for (const c of cushions) {
      segs.push([c.p1.x, c.p1.z, c.p2.x, c.p2.z]);
      segs.push([c.p1.x, c.p1.z, c.p1.x + c.d1.x * JL, c.p1.z + c.d1.z * JL]);
      segs.push([c.p2.x, c.p2.z, c.p2.x + c.d2.x * JL, c.p2.z + c.d2.z * JL]);
    }
    const pockets = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const ax = sx * SQ;
        const az = sz * SQ;
        const x = sx * HX;
        const z = sz * HZ;
        pockets.push({
          type: 'corner', x, z, ax, az,
          dropX: x + ax * 0.004, dropZ: z + az * 0.004, dropR: 0.045,
          aimX: x - ax * 0.03, aimZ: z - az * 0.03,
          holeX: x + ax * 0.012, holeZ: z + az * 0.012, holeR: 0.054,
        });
      }
    }
    for (const sz of [-1, 1]) {
      pockets.push({
        type: 'middle', x: 0, z: sz * HZ, ax: 0, az: sz,
        dropX: 0, dropZ: sz * (HZ + 0.03), dropR: 0.042,
        aimX: 0, aimZ: sz * (HZ + 0.006),
        holeX: 0, holeZ: sz * (HZ + 0.024), holeR: 0.052,
      });
    }
    return { cushions, segs, pockets };
  }
  const TABLE = buildTable();

  // ---------- balls ----------
  const KINDS = ['cue'];
  for (let i = 0; i < 15; i++) KINDS.push('red');
  KINDS.push(...C.COLOR_ORDER);

  function createBalls() {
    const balls = KINDS.map((kind, id) => ({
      id, kind, value: C.VALUES[kind],
      x: 0, z: 0, vx: 0, vz: 0, wx: 0, wz: 0,
      on: true, moving: false, pocket: -1,
    }));
    rack(balls);
    return balls;
  }

  function rack(balls) {
    for (const b of balls) {
      b.vx = b.vz = b.wx = b.wz = 0;
      b.on = true;
      b.moving = false;
      b.pocket = -1;
      if (b.kind !== 'red' && b.kind !== 'cue') {
        b.x = C.SPOTS[b.kind].x;
        b.z = C.SPOTS[b.kind].z;
      }
    }
    const gap = 0.0004;
    const apex = C.SPOTS.pink.x + 2 * R + 0.003;
    let id = 1;
    for (let row = 0; row < 5; row++) {
      for (let j = 0; j <= row; j++) {
        const b = balls[id++];
        b.x = apex + row * (Math.sqrt(3) * R + gap);
        b.z = (j - row / 2) * (2 * R + gap);
      }
    }
    const cue = balls[0];
    cue.x = C.BAULK_X - 0.05;
    cue.z = 0.12;
    cue.on = false; // starts in hand
  }

  function cloneBalls(balls) {
    return balls.map((b) => ({ ...b }));
  }

  // ---------- simulation ----------
  function newEvents(record) {
    return { firstHit: null, potted: [], cuePotted: false, cushions: 0, hits: record ? [] : null, time: 0 };
  }

  function strike(balls, shot) {
    const c = balls[0];
    c.vx = shot.dirX * shot.speed;
    c.vz = shot.dirZ * shot.speed;
    c.wx = c.vx * shot.spin;
    c.wz = c.vz * shot.spin;
    c.moving = true;
  }

  function pot(b, pi, ev) {
    b.on = false;
    b.moving = false;
    b.pocket = pi;
    b.vx = b.vz = b.wx = b.wz = 0;
    ev.potted.push(b.id);
    if (b.id === 0) ev.cuePotted = true;
    if (ev.hits) ev.hits.push({ t: ev.time, type: 'pot', id: b.id, pocket: pi });
  }

  function step(balls, h, ev) {
    const n = balls.length;
    const slide = C.MU_SLIDE * C.G * h;
    const roll = C.MU_ROLL * C.G * h;
    ev.time += h;

    // friction + integration
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (!b.on || !b.moving) continue;
      let rx = b.vx - b.wx;
      let rz = b.vz - b.wz;
      const rel = Math.hypot(rx, rz);
      if (rel > 1e-4) {
        if (rel <= 3.5 * slide) {
          const vx = (5 * b.vx + 2 * b.wx) / 7;
          const vz = (5 * b.vz + 2 * b.wz) / 7;
          b.vx = b.wx = vx;
          b.vz = b.wz = vz;
        } else {
          rx /= rel;
          rz /= rel;
          b.vx -= slide * rx;
          b.vz -= slide * rz;
          b.wx += 2.5 * slide * rx;
          b.wz += 2.5 * slide * rz;
        }
      } else {
        const sp = Math.hypot(b.vx, b.vz);
        if (sp <= roll || sp < 0.004) {
          b.vx = b.vz = b.wx = b.wz = 0;
          b.moving = false;
          continue;
        }
        const f = (sp - roll) / sp;
        b.vx *= f;
        b.vz *= f;
        b.wx = b.vx;
        b.wz = b.vz;
      }
      b.x += b.vx * h;
      b.z += b.vz * h;
    }

    // ball-ball collisions
    const D2 = 4 * R * R;
    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (!a.on) continue;
      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (!b.on || (!a.moving && !b.moving)) continue;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= D2) continue;
        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const bq = dx * rvx + dz * rvz;
        if (bq >= 0) continue; // separating
        // rewind both balls to the moment of contact
        const aq = rvx * rvx + rvz * rvz;
        const disc = bq * bq - aq * (d2 - D2);
        let s = aq > 1e-12 ? (-bq - Math.sqrt(Math.max(0, disc))) / aq : 0;
        if (s < -h * 1.5) s = -h * 1.5;
        a.x += a.vx * s; a.z += a.vz * s;
        b.x += b.vx * s; b.z += b.vz * s;
        dx = b.x - a.x;
        dz = b.z - a.z;
        const dl = Math.hypot(dx, dz) || 1e-9;
        const nx = dx / dl;
        const nz = dz / dl;
        const vn = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        const J = ((1 + C.E_BALL) / 2) * vn;
        a.vx -= J * nx; a.vz -= J * nz;
        b.vx += J * nx; b.vz += J * nz;
        a.x -= a.vx * s; a.z -= a.vz * s;
        b.x -= b.vx * s; b.z -= b.vz * s;
        a.moving = b.moving = true;
        if (ev.firstHit === null) {
          if (i === 0) ev.firstHit = j;
          else if (j === 0) ev.firstHit = i;
        }
        if (ev.hits) ev.hits.push({ t: ev.time, type: 'ball', speed: Math.abs(vn), x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
      }
    }

    // cushions and pockets
    const segs = TABLE.segs;
    for (let i = 0; i < n; i++) {
      const b = balls[i];
      if (!b.on || !b.moving) continue;
      const nearEdge = Math.abs(b.x) > HX - R - 0.002 || Math.abs(b.z) > HZ - R - 0.002;
      if (nearEdge) {
        for (let k = 0; k < segs.length; k++) {
          const sg = segs[k];
          const ex = sg[2] - sg[0];
          const ez = sg[3] - sg[1];
          let t = ((b.x - sg[0]) * ex + (b.z - sg[1]) * ez) / (ex * ex + ez * ez);
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = sg[0] + ex * t;
          const qz = sg[1] + ez * t;
          let dx = b.x - qx;
          let dz = b.z - qz;
          const d = Math.hypot(dx, dz);
          if (d >= R || d < 1e-9) continue;
          const nx = dx / d;
          const nz = dz / d;
          const vn = b.vx * nx + b.vz * nz;
          if (vn >= 0) {
            b.x = qx + nx * R;
            b.z = qz + nz * R;
            continue;
          }
          let s = (R - d) / -vn;
          if (s > h * 1.5) s = h * 1.5;
          b.x -= b.vx * s;
          b.z -= b.vz * s;
          const e = 0.82 - 0.1 * Math.min(1, -vn / 3.5);
          b.vx -= (1 + e) * vn * nx;
          b.vz -= (1 + e) * vn * nz;
          const wn = b.wx * nx + b.wz * nz;
          b.wx = (b.wx - wn * nx) * 0.85 - 0.25 * wn * nx;
          b.wz = (b.wz - wn * nz) * 0.85 - 0.25 * wn * nz;
          b.x += b.vx * s;
          b.z += b.vz * s;
          // guarantee separation
          dx = b.x - qx;
          dz = b.z - qz;
          const d2 = Math.hypot(dx, dz);
          if (d2 < R && d2 > 1e-9) {
            b.x = qx + (dx / d2) * R;
            b.z = qz + (dz / d2) * R;
          }
          ev.cushions++;
          if (ev.hits) ev.hits.push({ t: ev.time, type: 'cushion', speed: -vn, x: b.x, z: b.z });
        }
      }
      if (Math.abs(b.x) > HX - 0.075 || Math.abs(b.z) > HZ - 0.075) {
        const ps = TABLE.pockets;
        for (let p = 0; p < ps.length; p++) {
          const pk = ps[p];
          const dx = b.x - pk.dropX;
          const dz = b.z - pk.dropZ;
          if (dx * dx + dz * dz < pk.dropR * pk.dropR) {
            pot(b, p, ev);
            break;
          }
        }
        if (b.on && (Math.abs(b.x) > HX + 0.04 || Math.abs(b.z) > HZ + 0.04)) {
          pot(b, nearestPocket(b.x, b.z), ev);
        }
      }
    }
  }

  function nearestPocket(x, z) {
    let best = 0;
    let bd = Infinity;
    TABLE.pockets.forEach((p, i) => {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  function anyMoving(balls) {
    for (const b of balls) if (b.on && b.moving) return true;
    return false;
  }

  // Run a full shot to rest. Returns the event record.
  function simulate(balls, shot, maxT = 16, record = false) {
    const ev = newEvents(record);
    strike(balls, shot);
    const h = C.DT;
    while (anyMoving(balls) && ev.time < maxT) step(balls, h, ev);
    for (const b of balls) { b.vx = b.vz = b.wx = b.wz = 0; b.moving = false; }
    return ev;
  }

  S.Physics = { TABLE, createBalls, rack, cloneBalls, newEvents, strike, step, simulate, anyMoving, nearestPocket };
  if (typeof module !== 'undefined') module.exports = S;
})();
