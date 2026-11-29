// Pockets: the cloth rolled over the edge of the slate, a broad tan leather collar let into the
// rails, leather tabs lacing a white knotted net to it, and the net hanging in a notch cut out
// of the table frame.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const C = S.C;
  const Ex = C.HX + C.CUSHION_W; // back line of the cushions = inner edge of the rails
  const Ez = C.HZ + C.CUSHION_W;
  const SLATE_Y = -0.079; // where the throat ends and only the net carries on
  const RAIL_Y = 0.046; // top of the wooden rails, bevel included
  const FLARE = 0.008; // collar rows further out than this lie on the rails
  const MESHES = 9; // net diamonds round a pocket
  const MESH_H = 0.042; // height of one repeat of the net pattern

  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

  // Direction pointing out of the table, and the half angle of the pocket circle that is cut
  // into the rail (the rest of the circle is cut into the cloth).
  function angles(p) {
    const out = Math.atan2(p.az, p.ax);
    const half = Math.acos((Ez - Math.abs(p.holeZ)) / p.holeR) + (p.type === 'corner' ? Math.PI / 4 : 0);
    return { out, half };
  }

  // A surface swept round the pocket, `lim(dr)` radians to either side of `mid`. `profile` lists
  // [dr, y, shade] from the outer edge inwards and down; dr is relative to the pocket radius.
  // `taper` (radians) brings whatever stands proud of the rails down flush at both ends.
  function sweep(p, mid, profile, lim, taper) {
    const segs = 64;
    const n = profile.length;
    const pos = [];
    const uv = [];
    const col = [];
    const idx = [];
    for (let i = 0; i <= segs; i++) {
      const t = (2 * i) / segs - 1;
      for (let j = 0; j < n; j++) {
        let [dr, y, shade] = profile[j];
        const half = lim(dr);
        const a = mid + t * half;
        if (taper && y > RAIL_Y) y = RAIL_Y + (y - RAIL_Y) * smooth(((1 - Math.abs(t)) * half) / taper);
        const r = p.holeR + dr;
        pos.push(p.holeX + Math.cos(a) * r, y, p.holeZ + Math.sin(a) * r);
        // u is tied to the angle, so that the net's strings run on into the bag below
        uv.push((a / (2 * Math.PI)) * MESHES, y / MESH_H);
        col.push(shade, shade, shade);
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < n - 1; j++) {
        const a = i * n + j;
        const b = a + n;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    return geometry(pos, uv, col, idx);
  }

  function geometry(pos, uv, col, idx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // furthest angle either side of "out" at which a point at radius r still lies on the rail
  function reach(p, r) {
    const { out } = angles(p);
    const onRail = (a) => Math.abs(p.holeX + Math.cos(a) * r) > Ex + 0.001
      || Math.abs(p.holeZ + Math.sin(a) * r) > Ez + 0.001;
    let a = 0;
    while (a < Math.PI && onRail(out + a + 0.005) && onRail(out - a - 0.005)) a += 0.005;
    return a;
  }

  function texture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }

  function leatherTexture() {
    const t = texture(256, 256, (g) => {
      g.fillStyle = '#c58a58';
      g.fillRect(0, 0, 256, 256);
      // fine grain
      for (let i = 0; i < 5000; i++) {
        g.fillStyle = Math.random() < 0.5 ? 'rgba(110,60,28,0.16)' : 'rgba(240,190,140,0.14)';
        g.beginPath();
        g.arc(Math.random() * 256, Math.random() * 256, 0.5 + Math.random() * 1.6, 0, Math.PI * 2);
        g.fill();
      }
    });
    t.repeat.set(1, 0.6);
    return t;
  }

  function netTexture() {
    return texture(128, 128, (g) => {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 9;
      for (let k = -128; k <= 256; k += 64) {
        g.beginPath();
        g.moveTo(k, 0);
        g.lineTo(k + 128, 128);
        g.moveTo(k, 0);
        g.lineTo(k - 128, 128);
        g.stroke();
      }
      // knots where the strings cross
      g.fillStyle = '#ffffff';
      for (let x = 0; x <= 128; x += 32) {
        for (let y = 0; y <= 128; y += 32) {
          if ((x + y) % 64) continue;
          g.beginPath();
          g.ellipse(x, y, 10, 8, 0, 0, Math.PI * 2);
          g.fill();
        }
      }
    });
  }

  // cloth lip: [dr, y, shade]
  const LIP = [
    [0.0006, -0.0001, 1], [-0.0018, -0.0006, 1], [-0.0037, -0.0022, 0.9], [-0.0049, -0.005, 0.68],
    [-0.0053, -0.012, 0.34], [-0.0051, -0.028, 0.11], [-0.005, -0.05, 0.02], [-0.0048, SLATE_Y, 0],
  ];
  // leather collar, from where it meets the wood, over its rounded lip to its lower edge
  const COLLAR = [
    [0.034, 0.0461, 1], [0.0328, 0.0496, 1], [0.029, 0.0528, 1], [0.019, 0.0558, 1], [0.008, 0.0572, 1],
    [0.001, 0.0562, 1], [-0.0045, 0.053, 0.95], [-0.0072, 0.0475, 0.85], [-0.0076, 0.039, 0.58],
    [-0.0072, 0.03, 0.36], [-0.0058, 0.0275, 0.16], [-0.0046, 0.028, 0.05],
  ];
  const GLOSSY = 7; // bands of COLLAR, counted from the outside, that catch the light
  // the dark back wall of the pocket, seen through the net
  const LINER = [[-0.0043, 0.031, 0.1], [-0.0043, -0.02, 0.05], [-0.0045, SLATE_Y, 0]];
  // the net where it lines the back of the pocket, above the bag
  const DROP = [
    [-0.0058, 0.0285, 0.85], [-0.0062, 0.012, 0.8], [-0.0062, -0.012, 0.45], [-0.006, -0.036, 0.2], [-0.0045, -0.062, 0.12],
  ];
  // one of the leather tabs the net is laced to
  const TAB = [
    [-0.0066, 0.033, 0.4], [-0.0082, 0.028, 0.62], [-0.0088, 0.0175, 0.7], [-0.008, 0.0135, 0.45], [-0.0064, 0.0145, 0.15],
  ];

  // The bag: sags a little outwards and is closed at the bottom
  function netBag(p, mat) {
    const r = p.holeR;
    // [radius, y, outward shift, shade]
    const rings = [
      [r - 0.0045, -0.062, 0, 0.12], [r - 0.001, -0.095, 0.002, 0.22], [r + 0.003, -0.135, 0.006, 0.42],
      [r, -0.175, 0.01, 0.45], [r - 0.012, -0.205, 0.013, 0.38], [r - 0.028, -0.225, 0.014, 0.28], [0.003, -0.233, 0.014, 0.2],
    ];
    const segs = 48;
    const pos = [];
    const uv = [];
    const col = [];
    const idx = [];
    let v = rings[0][1] / MESH_H;
    rings.forEach(([rad, y, shift, shade], j) => {
      if (j) v -= Math.hypot(rad - rings[j - 1][0], y - rings[j - 1][1]) / MESH_H;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pos.push(p.holeX + p.ax * shift + Math.cos(a) * rad, y, p.holeZ + p.az * shift + Math.sin(a) * rad);
        uv.push((i / segs) * MESHES, v);
        col.push(shade, shade, shade);
      }
    });
    for (let j = 0; j < rings.length - 1; j++) {
      for (let i = 0; i < segs; i++) {
        const a = j * (segs + 1) + i;
        const b = a + segs + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return new THREE.Mesh(geometry(pos, uv, col, idx), mat);
  }

  // Outline of the table frame under the rails, notched at every pocket so the nets can hang.
  function frameShape(bx, bz) {
    const shape = new THREE.Shape();
    const P = S.Physics.TABLE.pockets;
    const find = (sx, sz) => P.find((q) => Math.sign(q.x) === sx && Math.sign(q.z) === sz);
    // anticlockwise; the table is symmetric, so shape y can stand for z
    for (const [sx, sz] of [[-1, -1], [0, -1], [1, -1], [1, 1], [0, 1], [-1, 1]]) {
      const p = find(sx, sz);
      const r = p.holeR + 0.022;
      const cx = p.holeX;
      const cz = p.holeZ;
      if (sx === 0) {
        shape.lineTo(sz * r, sz * bz);
        shape.lineTo(sz * r, cz);
        // clockwise on both long sides, so that the notch bites in towards the table
        shape.absarc(cx, cz, r, sz < 0 ? Math.PI : 0, sz < 0 ? 0 : Math.PI, true);
        shape.lineTo(-sz * r, sz * bz);
        continue;
      }
      // the two ends of a corner notch: one on the long side, one on the short side
      const long = [[cx - sx * r, sz * bz], [cx - sx * r, cz]];
      const short = [[sx * bx, cz - sz * r], [cx, cz - sz * r]];
      const [first, second] = sx * sz > 0 ? [short, long] : [long, short];
      if (sx === -1 && sz === -1) shape.moveTo(...first[0]);
      else shape.lineTo(...first[0]);
      shape.lineTo(...first[1]);
      const a0 = Math.atan2(first[1][1] - cz, first[1][0] - cx);
      const a1 = Math.atan2(second[1][1] - cz, second[1][0] - cx);
      const turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
      shape.absarc(cx, cz, r, a0, a1, turn < 0);
      shape.lineTo(...second[0]);
    }
    shape.closePath();
    return shape;
  }

  function build(group) {
    // no sheen here: it would light up the depths of the pocket
    const lipMat = new THREE.MeshStandardMaterial({ color: 0x23823f, roughness: 0.95, vertexColors: true });
    const leather = leatherTexture();
    const leatherMat = new THREE.MeshPhysicalMaterial({
      map: leather, bumpMap: leather, bumpScale: 0.4, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.35, vertexColors: true,
    });
    // inside the pocket the shading is painted on: the lamps barely reach those upright surfaces
    const shadeMat = new THREE.MeshBasicMaterial({ map: leather, vertexColors: true });
    const netMat = new THREE.MeshBasicMaterial({
      color: 0xeee7da, map: netTexture(), vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide,
    });
    const darkMat = new THREE.MeshBasicMaterial({ color: 0x020202 });

    for (const p of S.Physics.TABLE.pockets) {
      const { out, half } = angles(p);
      const lip = new THREE.Mesh(sweep(p, out + Math.PI, LIP, () => Math.PI - half + 0.12), lipMat);
      lip.receiveShadow = true;
      const ends = half + 0.12; // just over the ends of the cushions
      // further out, the collar spreads along the rails as far as the wood goes
      const spread = (dr) => (dr > FLARE ? reach(p, p.holeR + dr) : ends);
      const geo = sweep(p, out, COLLAR, spread, 0.3);
      // two materials on one surface: lit over the top, painted below the lip
      const bands = COLLAR.length - 1;
      for (let i = 0; i < geo.index.count / (6 * bands); i++) {
        geo.addGroup(i * 6 * bands, 6 * GLOSSY, 0);
        geo.addGroup(i * 6 * bands + 6 * GLOSSY, 6 * (bands - GLOSSY), 1);
      }
      const collar = new THREE.Mesh(geo, [leatherMat, shadeMat]);
      collar.castShadow = true;
      collar.receiveShadow = true;
      const liner = new THREE.Mesh(sweep(p, out, LINER, () => ends), shadeMat);
      const drop = new THREE.Mesh(sweep(p, out, DROP, () => half + 0.04), netMat);
      group.add(lip, collar, liner, drop, netBag(p, netMat));
      for (let k = -2; k <= 2; k++) {
        if (Math.abs(k * 0.5) > half - 0.1) continue;
        group.add(new THREE.Mesh(sweep(p, out + k * 0.5, TAB, () => 0.12), shadeMat));
      }
      const bottom = new THREE.Mesh(new THREE.CircleGeometry(p.holeR - 0.014, 32), darkMat);
      bottom.rotation.x = -Math.PI / 2;
      bottom.position.set(p.holeX + p.ax * 0.01, -0.195, p.holeZ + p.az * 0.01);
      group.add(bottom);
    }
  }

  S.Pockets = { build, frameShape };
})();
