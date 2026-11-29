// Three.js scene: room, table, lighting, balls and cues.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});
  const C = S.C;
  const HX = C.HX;
  const HZ = C.HZ;
  const CW = C.CUSHION_W;
  const RW = C.RAIL_W;
  const RAIL_TOP = 0.042;
  const FLOOR_Y = -0.86;

  function canvasTex(w, h, draw, srgb = true) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  function noise(ctx, w, h, amt) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * amt;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }

  function clothTexture() {
    const Ex = HX + CW;
    const Ez = HZ + CW;
    return canvasTex(4096, 2048, (ctx, w, h) => {
      ctx.fillStyle = '#1f7a3a';
      ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, 14);
      const px = (x) => ((x + Ex) / (2 * Ex)) * w;
      const pz = (z) => ((z + Ez) / (2 * Ez)) * h;
      const s = w / (2 * Ex);
      ctx.strokeStyle = 'rgba(235,240,230,0.85)';
      ctx.lineWidth = 0.0022 * s;
      ctx.beginPath();
      ctx.moveTo(px(C.BAULK_X), pz(-HZ));
      ctx.lineTo(px(C.BAULK_X), pz(HZ));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px(C.BAULK_X), pz(0), C.D_R * s, Math.PI / 2, (3 * Math.PI) / 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(20,40,20,0.55)';
      for (const k of Object.keys(C.SPOTS)) {
        const sp = C.SPOTS[k];
        ctx.beginPath();
        ctx.arc(px(sp.x), pz(sp.z), 0.0035 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  function woodTexture(base, dark) {
    return canvasTex(1024, 256, (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 160; i++) {
        const y = Math.random() * h;
        ctx.strokeStyle = dark;
        ctx.globalAlpha = 0.08 + Math.random() * 0.22;
        ctx.lineWidth = 0.5 + Math.random() * 2.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.01 + i) * 4 + (Math.random() - 0.5) * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      noise(ctx, w, h, 10);
    });
  }

  // Outline of the rectangle (cushion back line) with every pocket circle either
  // bitten into it (cloth) or bulging out of it (rail opening).
  function pocketPath(path, bulgeOut) {
    const Ex = HX + CW;
    const Ez = HZ + CW;
    const P = S.Physics.TABLE.pockets;
    const seq = [[-1, -1], [0, -1], [1, -1], [1, 1], [0, 1], [-1, 1]];
    seq.forEach(([sx, sz], k) => {
      const p = P.find((q) => Math.sign(q.x) === sx && Math.sign(q.z) === sz);
      const cx = p.holeX;
      const cz = p.holeZ;
      const r = p.holeR;
      let entry;
      let exit;
      if (sx === 0) {
        const s = Math.sqrt(r * r - (Ez - Math.abs(cz)) ** 2);
        entry = sz < 0 ? [-s, -Ez] : [s, Ez];
        exit = sz < 0 ? [s, -Ez] : [-s, Ez];
      } else {
        const ph = [cx - sx * Math.sqrt(r * r - (Ez - Math.abs(cz)) ** 2), sz * Ez];
        const pv = [sx * Ex, cz - sz * Math.sqrt(r * r - (Ex - Math.abs(cx)) ** 2)];
        [entry, exit] = sx * sz > 0 ? [pv, ph] : [ph, pv];
      }
      const a0 = Math.atan2(entry[1] - cz, entry[0] - cx);
      const a1 = Math.atan2(exit[1] - cz, exit[0] - cx);
      if (k === 0) path.moveTo(entry[0], entry[1]);
      path.absarc(cx, cz, r, a0, a1, !bulgeOut);
    });
    path.closePath();
    return path;
  }

  function flatExtrude(shape, depth, top, opts = {}) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 28, ...opts });
    g.rotateX(-Math.PI / 2);
    // shape y maps to world -z; the table is symmetric so the mirror does not matter
    g.translate(0, top - depth, 0);
    return g;
  }

  function buildTable(scene) {
    const group = new THREE.Group();
    scene.add(group);
    const Ex = HX + CW;
    const Ez = HZ + CW;

    // cloth bed
    const clothMap = clothTexture();
    clothMap.repeat.set(1 / (2 * Ex), 1 / (2 * Ez));
    clothMap.offset.set(0.5, 0.5);
    const clothMat = new THREE.MeshPhysicalMaterial({
      map: clothMap, roughness: 0.92, sheen: 1, sheenRoughness: 0.75, sheenColor: new THREE.Color(0x3fa05a),
    });
    const bed = new THREE.Mesh(flatExtrude(pocketPath(new THREE.Shape(), false), 0.03, 0), clothMat);
    bed.receiveShadow = true;
    group.add(bed);

    // cushions
    const cushMat = new THREE.MeshPhysicalMaterial({
      color: 0x1d7537, roughness: 0.9, sheen: 1, sheenRoughness: 0.75, sheenColor: new THREE.Color(0x3fa05a),
    });
    for (const c of S.Physics.TABLE.cushions) {
      const back1 = { x: c.p1.x + c.d1.x * (CW / (c.d1.x * c.n.x + c.d1.z * c.n.z)), z: c.p1.z + c.d1.z * (CW / (c.d1.x * c.n.x + c.d1.z * c.n.z)) };
      const back2 = { x: c.p2.x + c.d2.x * (CW / (c.d2.x * c.n.x + c.d2.z * c.n.z)), z: c.p2.z + c.d2.z * (CW / (c.d2.x * c.n.x + c.d2.z * c.n.z)) };
      const sh = new THREE.Shape();
      const o = 0.003; // keep the bevel behind the physical nose line
      sh.moveTo(c.p1.x + c.n.x * o, c.p1.z + c.n.z * o);
      sh.lineTo(c.p2.x + c.n.x * o, c.p2.z + c.n.z * o);
      sh.lineTo(back2.x, back2.z);
      sh.lineTo(back1.x, back1.z);
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: C.CUSHION_H - 0.006, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 3 });
      g.rotateX(Math.PI / 2);
      g.translate(0, C.CUSHION_H - 0.003, 0);
      const m = new THREE.Mesh(g, cushMat);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }

    // wooden rails with pocket openings
    const wood = woodTexture('#5a2412', '#200a04');
    wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
    wood.repeat.set(1.2, 4);
    const woodMat = new THREE.MeshPhysicalMaterial({ map: wood, roughness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.25 });
    const railShape = new THREE.Shape();
    railShape.moveTo(-Ex - RW, -Ez - RW);
    railShape.lineTo(Ex + RW, -Ez - RW);
    railShape.lineTo(Ex + RW, Ez + RW);
    railShape.lineTo(-Ex - RW, Ez + RW);
    railShape.closePath();
    railShape.holes.push(pocketPath(new THREE.Path(), true));
    const rail = new THREE.Mesh(flatExtrude(railShape, 0.12, RAIL_TOP, { bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 }), woodMat);
    rail.castShadow = true;
    rail.receiveShadow = true;
    group.add(rail);

    // pockets: leather rims, dark interiors
    const pocketMat = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1, side: THREE.BackSide });
    const leatherMat = new THREE.MeshPhysicalMaterial({ color: 0x1b1410, roughness: 0.45, clearcoat: 0.4 });
    const bottomMat = new THREE.MeshBasicMaterial({ color: 0x020202 });
    for (const p of S.Physics.TABLE.pockets) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(p.holeR, p.holeR * 0.9, 0.114, 32, 1, true), pocketMat);
      cup.position.set(p.holeX, RAIL_TOP - 0.057, p.holeZ);
      group.add(cup);
      const bottom = new THREE.Mesh(new THREE.CircleGeometry(p.holeR, 32), bottomMat);
      bottom.rotation.x = -Math.PI / 2;
      bottom.position.set(p.holeX, -0.07, p.holeZ);
      group.add(bottom);
      const ang = Math.atan2(p.az, p.ax);
      const span = p.type === 'corner' ? 3.6 : 3.2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(p.holeR + 0.004, 0.008, 12, 48, span), leatherMat);
      rim.rotation.x = -Math.PI / 2;
      rim.rotation.z = -ang - span / 2;
      rim.position.set(p.holeX, RAIL_TOP + 0.003, p.holeZ);
      rim.castShadow = true;
      group.add(rim);
    }

    // body, legs
    const bodyMat = new THREE.MeshPhysicalMaterial({ map: wood, color: 0xb08070, roughness: 0.4, clearcoat: 0.5 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2 * (Ex + RW) - 0.04, 0.2, 2 * (Ez + RW) - 0.04), bodyMat);
    body.position.y = RAIL_TOP - 0.12 - 0.1;
    body.receiveShadow = true;
    group.add(body);
    const legPts = [];
    const lr = [0.085, 0.09, 0.07, 0.06, 0.075, 0.095, 0.1, 0.08, 0.07];
    lr.forEach((r, i) => legPts.push(new THREE.Vector2(r, (i / (lr.length - 1)) * 0.6)));
    const legGeo = new THREE.LatheGeometry(legPts, 32);
    for (const x of [-HX + 0.25, -HX / 3, HX / 3, HX - 0.25]) {
      for (const z of [-HZ + 0.12, HZ - 0.12]) {
        const leg = new THREE.Mesh(legGeo, bodyMat);
        leg.position.set(x, FLOOR_Y, z);
        leg.castShadow = true;
        group.add(leg);
      }
    }
    return { group, clothMat };
  }

  function buildRoom(scene) {
    const carpet = canvasTex(512, 512, (ctx, w, h) => {
      ctx.fillStyle = '#2a1416';
      ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, 30);
    });
    carpet.wrapS = carpet.wrapT = THREE.RepeatWrapping;
    carpet.repeat.set(22, 22);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(44, 44), new THREE.MeshStandardMaterial({ map: carpet, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;
    scene.add(floor);
    // the arena hall, big enough for the stands on all four sides
    const walls = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 26), new THREE.MeshStandardMaterial({ color: 0x0e0a0d, roughness: 0.95, side: THREE.BackSide }));
    // keep the box's bottom face 5 cm under the floor: when the two were coplanar they
    // z-fought and the floor flickered as the camera moved
    walls.position.y = FLOOR_Y + 5 - 0.05;
    scene.add(walls);

    // canopy with three shadow-casting lamps
    const canopy = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.12, 1.05), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.6 }));
    canopy.add(frame);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.95), new THREE.MeshBasicMaterial({ color: 0xfff4e0 }));
    glow.rotation.x = Math.PI / 2;
    glow.position.y = -0.061;
    canopy.add(glow);
    // suspension rods up to the roof
    const rodMat = new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.4, metalness: 0.8 });
    for (const [x, z] of [[-1.3, -0.45], [1.3, -0.45], [-1.3, 0.45], [1.3, 0.45]]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 9), rodMat);
      rod.position.set(x, 4.56, z);
      canopy.add(rod);
    }
    canopy.position.y = 1.05;
    // layer 1: shown only when the camera is below the lamps (main.js), so the high broadcast
    // and top views still see the whole table
    canopy.traverse((o) => o.layers.set(1));
    scene.add(canopy);
    for (const x of [-1.0, 0, 1.0]) {
      const l = new THREE.SpotLight(0xfff1dc, 4.6, 0, 1.05, 0.85, 1.4);
      l.position.set(x, 1.0, 0);
      l.target.position.set(x, 0, 0);
      l.castShadow = true;
      l.shadow.mapSize.set(2048, 2048);
      l.shadow.bias = -0.00015;
      l.shadow.normalBias = 0.004;
      l.shadow.camera.near = 0.3;
      l.shadow.camera.far = 3;
      l.shadow.radius = 4;
      scene.add(l, l.target);
    }
    scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x201010, 0.25));
    return { canopy };
  }

  function buildBalls(scene) {
    const geo = new THREE.SphereGeometry(C.R, 48, 32);
    const mats = {};
    for (const k of Object.keys(C.BALL_COLORS)) {
      mats[k] = new THREE.MeshPhysicalMaterial({
        color: C.BALL_COLORS[k], roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04,
        // Cast shadows from the lit (front) faces. By default three.js uses the back faces, so the
        // shadow map holds the ball's underside; the lights' normalBias then lifts cloth points
        // near the contact point above it and they render lit — a bright spot under every ball.
        shadowSide: THREE.FrontSide,
      });
    }
    return S.Physics.createBalls().map((b) => {
      const m = new THREE.Mesh(geo, mats[b.kind]);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
      return m;
    });
  }

  // Cue: tip at the local origin, butt along +z. 1.47 m long.
  const CUE_LEN = 1.47;
  function cueRadius(s) {
    if (s < 0.025) return 0.0049;
    if (s < 0.95) return 0.0049 + (0.0096 - 0.0049) * Math.pow((s - 0.025) / 0.925, 1.4);
    return 0.0096 + (0.0145 - 0.0096) * ((s - 0.95) / (CUE_LEN - 0.95));
  }
  function buildCue(buttColor) {
    const g = new THREE.Group();
    const lathe = (pts, mat) => {
      const geo = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), 32);
      geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      g.add(m);
      return m;
    };
    const tipMat = new THREE.MeshStandardMaterial({ color: 0x3b6aa0, roughness: 0.95 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a25a, roughness: 0.3, metalness: 1 });
    const ashTex = woodTexture('#d8b888', '#8a6a40');
    ashTex.wrapS = ashTex.wrapT = THREE.RepeatWrapping;
    ashTex.repeat.set(1, 6);
    const ash = new THREE.MeshPhysicalMaterial({ map: ashTex, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.3 });
    const butt = new THREE.MeshPhysicalMaterial({ color: buttColor, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.2 });
    lathe([[0, 0], [0.0032, 0.0004], [0.0045, 0.0018], [0.0048, 0.0035], [0.0048, 0.0075]], tipMat);
    lathe([[0.0049, 0.0075], [0.0049, 0.025]], brass);
    const shaft = [];
    for (let s = 0.025; s < 0.95; s += 0.05) shaft.push([cueRadius(s), s]);
    shaft.push([cueRadius(0.95), 0.95]); // end exactly at the joint ring (the 5 cm steps stop at 0.925)
    lathe(shaft, ash);
    lathe([[0.0097, 0.95], [0.0099, 0.958], [0.0099, 0.968], [0.0097, 0.975]], brass);
    const bp = [];
    for (let s = 0.975; s <= CUE_LEN - 0.012; s += 0.05) bp.push([cueRadius(s), s]);
    bp.push([cueRadius(CUE_LEN - 0.012), CUE_LEN - 0.012]);
    lathe(bp, butt);
    lathe([[0.0144, CUE_LEN - 0.012], [0.0144, CUE_LEN - 0.003], [0.012, CUE_LEN], [0, CUE_LEN]], new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.6 }));
    g.visible = false;
    return g;
  }

  function create(canvas, addons) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07060a);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new addons.RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.35;
    const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 60);
    const room = buildRoom(scene);
    const crowd = S.Crowd.build(scene, FLOOR_Y);
    const table = buildTable(scene);
    const balls = buildBalls(scene);
    const cues = [buildCue(0x150b07), buildCue(0x4a1c10)];
    cues.forEach((c) => scene.add(c));
    return { renderer, scene, camera, table, balls, cues, canopy: room.canopy, crowd, RAIL_TOP, CUE_LEN, cueRadius };
  }

  S.Scene = { create, RAIL_TOP, CUE_LEN, cueRadius };
})();
