// Arena: tiered stands on all four sides with a seated, instanced audience. Spectators
// have faces (eyes that follow the ball and blink, brows and mouths that show emotion) and
// jointed arms with hands; they react to the play and clap with the applause.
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
  const IRIS = [0x3b2416, 0x5a3a1e, 0x2f4f6f, 0x4f6a3a, 0x1e1410];
  // facial targets per mood: smile (-1 frown .. 1 smile), brow (-1 lowered .. 1 raised),
  // sad (inner brow ends up), open (mouth open 0..1)
  const MOODS = {
    neutral: { smile: 0.15, brow: 0, sad: 0, open: 0 },
    tense: { smile: -0.1, brow: -0.6, sad: 0, open: 0 },
    happy: { smile: 1, brow: 0.35, sad: 0, open: 0.25 },
    ooh: { smile: -0.25, brow: 1, sad: 0.2, open: 0.9 },
    pained: { smile: -0.8, brow: 0.2, sad: 1, open: 0.15 },
  };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  // the lads, left to right from the table: four white guys and one black guy, all middle-aged
  // (Rocketbox avatars; nobody else in the crowd gets their faces)
  const LADS = ['Male_Adult_03', 'Male_Adult_05', 'Male_Adult_18', 'Male_Adult_13', 'Male_Adult_14'];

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
    for (const x of [512, 1536]) g.fillText('SNOOKER PRO MIRAGE CHAMPIONSHIP', x, 66, 960);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }

  // A limb hanging from its pivot along -y. Both ends are rounded caps centred on the joints
  // (radius rTop at the pivot, rEnd at `len`), so consecutive segments overlap into a smooth
  // joint instead of showing a ball. `body` is [[fraction, radius], ...] between the caps.
  function limb(len, rTop, body, rEnd) {
    const pts = [];
    for (let a = 90; a > 0; a -= 15) {
      const t = (a * Math.PI) / 180;
      pts.push(new THREE.Vector2(rTop * Math.cos(t), rTop * Math.sin(t)));
    }
    for (const [f, r] of body) pts.push(new THREE.Vector2(r, -f * len));
    for (let a = 0; a >= -90; a -= 15) {
      const t = (a * Math.PI) / 180;
      pts.push(new THREE.Vector2(Math.max(1e-4, rEnd * Math.cos(t)), -len + rEnd * Math.sin(t)));
    }
    // LatheGeometry faces outward only when the profile runs bottom to top
    return new THREE.LatheGeometry(pts.reverse(), 14);
  }


  // ---------- painted textures (generated at start-up; tinted by each person's colours) ----------
  const canvasOf = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const toTexture = (c, repeat = false) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  function grain(g, x, y, w, h, amt) {
    const img = g.getImageData(x, y, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * amt;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(img, x, y);
  }

  // Clothing atlas, 4 x 2 garments, each a 512 px tile wrapped around the torso: u runs round
  // the body with the front at u = 0.5, v follows the torso profile points (see TORSO_V).
  const CLOTH_TILES = 8;
  const TORSO_V = { waist: 0.2, chest: 0.5, collar: 0.72, neck: 0.86 };
  function clothingAtlas() {
    const T = 512;
    const c = canvasOf(T * 4, T * 2);
    const g = c.getContext('2d');
    const Y = (v) => (1 - v) * T; // tile-local y for a v value
    for (let k = 0; k < CLOTH_TILES; k++) {
      const ox = (k % 4) * T;
      const oy = Math.floor(k / 4) * T;
      g.save();
      g.translate(ox, oy);
      g.beginPath();
      g.rect(0, 0, T, T);
      g.clip();
      g.fillStyle = '#ececec';
      g.fillRect(0, 0, T, T);
      const cx = T / 2; // front centre line
      const collar = (open = 34, dark = '#9a9a9a') => {
        // pointed shirt collar either side of the front
        g.fillStyle = '#f7f7f7';
        g.strokeStyle = dark;
        g.lineWidth = 3;
        for (const sd of [-1, 1]) {
          g.beginPath();
          g.moveTo(cx, Y(TORSO_V.collar - 0.04));
          g.lineTo(cx + sd * open, Y(TORSO_V.neck));
          g.lineTo(cx + sd * (open + 40), Y(TORSO_V.neck - 0.01));
          g.lineTo(cx + sd * 18, Y(TORSO_V.collar - 0.09));
          g.closePath();
          g.fill();
          g.stroke();
        }
      };
      const buttons = (from, to, n) => {
        g.strokeStyle = '#b4b4b4';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(cx - 9, Y(to));
        g.lineTo(cx - 9, Y(from));
        g.stroke();
        g.fillStyle = '#d8d8d8';
        for (let i = 0; i < n; i++) {
          const v = to - ((to - from) * (i + 0.5)) / n;
          g.beginPath();
          g.arc(cx, Y(v), 4.5, 0, Math.PI * 2);
          g.fill();
        }
      };
      switch (k) {
        case 0: // dress shirt
          collar();
          buttons(TORSO_V.waist, TORSO_V.collar - 0.06, 6);
          g.strokeStyle = '#cfcfcf';
          g.strokeRect(cx + 40, Y(TORSO_V.chest + 0.06), 46, 52); // pocket
          break;
        case 1: // striped shirt
          for (let x = 0; x < T; x += 14) { g.fillStyle = (x / 14) % 2 ? '#d2d2d2' : '#f4f4f4'; g.fillRect(x, 0, 7, T); }
          collar();
          buttons(TORSO_V.waist, TORSO_V.collar - 0.06, 6);
          break;
        case 2: // checked shirt
          for (let x = 0; x < T; x += 32) { g.fillStyle = 'rgba(90,90,90,0.35)'; g.fillRect(x, 0, 10, T); g.fillRect(0, x, T, 10); }
          for (let x = 16; x < T; x += 32) { g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x, 0, 3, T); g.fillRect(0, x, T, 3); }
          collar(34, '#6a6a6a');
          buttons(TORSO_V.waist, TORSO_V.collar - 0.06, 6);
          break;
        case 3: // T-shirt with a chest print
          g.strokeStyle = '#a8a8a8';
          g.lineWidth = 10;
          g.beginPath();
          g.ellipse(cx, Y(TORSO_V.neck) - 6, 70, 26, 0, 0, Math.PI);
          g.stroke();
          g.fillStyle = '#7d7d7d';
          g.beginPath();
          g.arc(cx, Y(TORSO_V.chest), 34, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#ececec';
          g.font = 'bold 30px sans-serif';
          g.textAlign = 'center';
          g.fillText('147', cx, Y(TORSO_V.chest) + 11);
          break;
        case 4: // polo
          collar(30, '#8a8a8a');
          buttons(TORSO_V.collar - 0.2, TORSO_V.collar - 0.06, 3);
          g.fillStyle = '#d0d0d0';
          g.fillRect(0, Y(TORSO_V.waist) - 4, T, 10); // hem band
          break;
        case 5: { // suit jacket over a white shirt and tie
          g.fillStyle = '#7a7a7a';
          g.fillRect(0, 0, T, T);
          g.fillStyle = '#ffffff';
          g.beginPath();
          g.moveTo(cx - 62, Y(TORSO_V.neck));
          g.lineTo(cx + 62, Y(TORSO_V.neck));
          g.lineTo(cx, Y(TORSO_V.chest - 0.08));
          g.closePath();
          g.fill();
          g.fillStyle = '#2a2a2a'; // tie
          g.beginPath();
          g.moveTo(cx - 10, Y(TORSO_V.neck - 0.02));
          g.lineTo(cx + 10, Y(TORSO_V.neck - 0.02));
          g.lineTo(cx + 14, Y(TORSO_V.chest - 0.03));
          g.lineTo(cx, Y(TORSO_V.chest - 0.07));
          g.lineTo(cx - 14, Y(TORSO_V.chest - 0.03));
          g.closePath();
          g.fill();
          g.strokeStyle = '#5a5a5a'; // lapels
          g.lineWidth = 5;
          for (const sd of [-1, 1]) {
            g.beginPath();
            g.moveTo(cx + sd * 62, Y(TORSO_V.neck));
            g.lineTo(cx + sd * 92, Y(TORSO_V.collar - 0.06));
            g.lineTo(cx + sd * 4, Y(TORSO_V.chest - 0.08));
            g.stroke();
          }
          g.fillStyle = '#4a4a4a';
          for (const v of [TORSO_V.chest - 0.14, TORSO_V.waist + 0.06]) { g.beginPath(); g.arc(cx + 8, Y(v), 6, 0, Math.PI * 2); g.fill(); }
          g.fillRect(cx + 60, Y(TORSO_V.chest + 0.02), 50, 6); // breast pocket
          break;
        }
        case 6: // cable-knit sweater
          for (let x = 18; x < T; x += 44) {
            g.strokeStyle = 'rgba(120,120,120,0.55)';
            g.lineWidth = 5;
            g.beginPath();
            for (let y = 0; y < T; y += 6) g.lineTo(x + Math.sin(y / 9) * 7, y);
            g.stroke();
          }
          g.fillStyle = 'rgba(150,150,150,0.6)';
          for (let x = 0; x < T; x += 8) g.fillRect(x, Y(TORSO_V.waist + 0.05), 4, 40); // ribbed hem
          g.strokeStyle = '#9c9c9c';
          g.lineWidth = 12;
          g.beginPath();
          g.ellipse(cx, Y(TORSO_V.neck) - 6, 66, 24, 0, 0, Math.PI);
          g.stroke();
          break;
        case 7: // zip hoodie
          g.strokeStyle = '#8c8c8c';
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(cx, Y(TORSO_V.neck));
          g.lineTo(cx, Y(TORSO_V.waist));
          g.stroke();
          g.fillStyle = '#c8c8c8';
          g.fillRect(cx - 4, Y(TORSO_V.collar - 0.02), 8, 20);
          g.strokeStyle = '#a0a0a0';
          g.lineWidth = 3;
          g.strokeRect(cx - 80, Y(TORSO_V.waist + 0.16), 160, 60); // pocket
          g.lineWidth = 18;
          g.beginPath();
          g.ellipse(cx, Y(TORSO_V.neck) + 4, 86, 34, 0, 0, Math.PI); // hood rim
          g.stroke();
          break;
        default: break;
      }
      // soft side shading so the front reads as rounded
      const grad = g.createLinearGradient(0, 0, T, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.25)');
      grad.addColorStop(0.3, 'rgba(0,0,0,0)');
      grad.addColorStop(0.7, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.25)');
      g.fillStyle = grad;
      g.fillRect(0, 0, T, T);
      g.restore();
      grain(g, ox, oy, T, T, 14);
    }
    return toTexture(c);
  }

  // Face atlas, 2 x 2 variants on a 512 x 256 sphere map; the face centre is at u = 0.25.
  const FACE_TILES = 4; // 0 plain, 1 stubble, 2 rosy, 3 glasses
  function faceAtlas() {
    const W = 512;
    const H = 256;
    const c = canvasOf(W * 2, H * 2);
    const g = c.getContext('2d');
    const P = (u, v) => [u * W, (1 - v) * H];
    for (let k = 0; k < FACE_TILES; k++) {
      const ox = (k % 2) * W;
      const oy = Math.floor(k / 2) * H;
      g.save();
      g.translate(ox, oy);
      g.beginPath();
      g.rect(0, 0, W, H);
      g.clip();
      g.fillStyle = '#f4f0ee';
      g.fillRect(0, 0, W, H);
      const spot = (u, v, rx, ry, color) => {
        const [x, y] = P(u, v);
        const gr = g.createRadialGradient(x, y, 0, x, y, rx);
        gr.addColorStop(0, color);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.save();
        g.translate(x, y);
        g.scale(1, ry / rx);
        g.translate(-x, -y);
        g.fillRect(x - rx, y - rx, rx * 2, rx * 2);
        g.restore();
      };
      // eye sockets, nose bridge, cheeks, under the chin
      for (const u of [0.185, 0.315]) spot(u, 0.545, 30, 20, 'rgba(120,70,60,0.35)');
      spot(0.25, 0.5, 14, 34, 'rgba(255,255,255,0.35)');
      spot(0.25, 0.68, 60, 26, 'rgba(255,255,255,0.25)'); // forehead sheen
      for (const u of [0.17, 0.33]) spot(u, 0.43, 34, 24, k === 2 ? 'rgba(220,70,70,0.45)' : 'rgba(210,90,80,0.2)');
      spot(0.25, 0.3, 70, 26, 'rgba(90,50,40,0.3)');
      if (k === 1) { // stubble on jaw, chin and upper lip
        for (let i = 0; i < 1400; i++) {
          const u = 0.25 + (Math.random() - 0.5) * 0.26;
          const v = 0.27 + Math.random() * 0.13;
          // jaw band below the mouth, plus a thin moustache line; fade towards the edges
          const du = Math.abs(u - 0.25) / 0.13;
          const jaw = v < 0.345;
          const lip = v > 0.365 && v < 0.385 && du < 0.35;
          if (!jaw && !lip) continue;
          const [x, y] = P(u, v);
          g.fillStyle = `rgba(55,42,35,${(0.1 + Math.random() * 0.18) * (1 - 0.6 * du)})`;
          g.fillRect(x, y, 1.2, 1.2);
        }
      }
      if (k === 2) for (const u of [0.185, 0.315]) spot(u, 0.565, 22, 10, 'rgba(110,60,90,0.35)'); // eyeshadow
      if (k === 3) { // glasses
        g.strokeStyle = 'rgba(25,22,22,0.95)';
        g.lineWidth = 5;
        for (const u of [0.185, 0.315]) {
          const [x, y] = P(u, 0.54);
          g.beginPath();
          g.ellipse(x, y, 26, 18, 0, 0, Math.PI * 2);
          g.stroke();
        }
        const [a] = P(0.21, 0.55);
        const [b, yb] = P(0.29, 0.55);
        g.beginPath();
        g.moveTo(a, yb);
        g.lineTo(b, yb);
        g.stroke();
        for (const [u0, u1] of [[0.16, 0.06], [0.34, 0.44]]) { // arms back to the ears
          const [x0, y0] = P(u0, 0.55);
          const [x1, y1] = P(u1, 0.53);
          g.beginPath();
          g.moveTo(x0, y0);
          g.lineTo(x1, y1);
          g.stroke();
        }
      }
      g.restore();
      grain(g, ox, oy, W, H, 6);
    }
    return toTexture(c);
  }

  function hairTexture() {
    const c = canvasOf(512, 256);
    const g = c.getContext('2d');
    g.fillStyle = '#d8d8d8';
    g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 256;
      g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '40,40,40'},${0.15 + Math.random() * 0.25})`;
      g.lineWidth = 1 + Math.random();
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + (Math.random() - 0.5) * 10, y + 20, x + (Math.random() - 0.5) * 16, y + 40 + Math.random() * 30);
      g.stroke();
    }
    return toTexture(c, true);
  }

  function fabricTexture() {
    const c = canvasOf(128, 128);
    const g = c.getContext('2d');
    g.fillStyle = '#e6e6e6';
    g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 2) { g.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.04})`; g.fillRect(0, y, 128, 1); }
    for (let x = 0; x < 128; x += 2) { g.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.05})`; g.fillRect(x, 0, 1, 128); }
    grain(g, 0, 0, 128, 128, 18);
    const t = toTexture(c, true);
    t.repeat.set(4, 3);
    return t;
  }

  // A material that picks its tile from a texture atlas per instance (attribute `atlasTile`).
  function atlasMaterial(params, cols, rows) {
    const mat = new THREE.MeshStandardMaterial(params);
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 atlasTile;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv = (vMapUv + atlasTile) * vec2(${(1 / cols).toFixed(6)}, ${(1 / rows).toFixed(6)});
#endif`);
    };
    mat.customProgramCacheKey = () => `atlas${cols}x${rows}`;
    return mat;
  }

  function build(scene, floorY) {
    const group = new THREE.Group();
    scene.add(group);
    const UP = new THREE.Vector3(0, 1, 0);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const Z = new THREE.Vector3(0, 0, 1);

    // ---------- stands, hoardings, seats ----------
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
          // chair at the back of its step, leaving legroom so seated feet stay on the step
          const pos = along.clone().multiplyScalar(a).addScaledVector(n, front + DEPTH * 0.77);
          pos.y = floorY + h;
          // face the table, turned a little towards its centre
          const toCentre = pos.clone().setY(0).negate().normalize();
          const fwd = n.clone().negate().lerp(toCentre, 0.45).normalize();
          const seat = { pos, fwd };
          // "the lads": five old friends, front row of the top-end stand (seen behind the pack)
          if (st.axis === 'z' && st.sign === 1 && r === 0 && i >= 5) {
            seat.lad = i - 5;
            seat.avatarName = LADS[seat.lad];
          }
          seats.push(seat);
        }
      }
      const hl = 2 * st.half + 0.8;
      const hoardGeo = new THREE.PlaneGeometry(hl, 0.85);
      // tile the slogan along each board (the texture holds it twice; ~2.5 m per slogan)
      const uv = hoardGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (hl / 5));
      const hoard = new THREE.Mesh(hoardGeo, hoardMat);
      // boards stand on the arena floor a step in front of the first row, clear of its legs
      hoard.position.copy(n).multiplyScalar(st.dist - 0.27).add(new THREE.Vector3(0, floorY + 0.425, 0));
      hoard.lookAt(new THREE.Vector3(0, hoard.position.y, 0));
      group.add(hoard);
    }

    const chairMat = new THREE.MeshStandardMaterial({ color: 0x5c1420, roughness: 0.85 });
    const seatIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.1, 0.45), chairMat, seats.length);
    const backIM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.55, 0.07), chairMat, seats.length);
    seats.forEach((s, i) => {
      q.setFromUnitVectors(Z, s.fwd);
      m.compose(s.pos.clone().add(new THREE.Vector3(0, 0.42, 0)), q, one);
      seatIM.setMatrixAt(i, m);
      m.compose(s.pos.clone().addScaledVector(s.fwd, -0.22).add(new THREE.Vector3(0, 0.72, 0)), q, one);
      backIM.setMatrixAt(i, m);
    });
    group.add(seatIM, backIM);

    // ---------- spectators: geometry ----------
    const people = seats.filter((s) => s.lad !== undefined || Math.random() < 0.9);
    const ladSeats = seats.filter((s) => s.lad !== undefined);
    const ladsCentre = ladSeats.reduce((c, s) => c.add(s.pos), new THREE.Vector3()).divideScalar(Math.max(1, ladSeats.length));
    const N = people.length;
    const skinMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    const clothMat = new THREE.MeshStandardMaterial({ roughness: 0.92, map: fabricTexture() });
    const hairMat = new THREE.MeshStandardMaterial({ roughness: 0.95, map: hairTexture() });
    const browMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    const torsoMat = atlasMaterial({ roughness: 0.9, map: clothingAtlas() }, 4, 2);
    const faceMat = atlasMaterial({ roughness: 0.68, map: faceAtlas() }, 2, 2);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.3 });
    const irisMat = new THREE.MeshStandardMaterial({ roughness: 0.2 });
    const lipMat = new THREE.MeshStandardMaterial({ color: 0x7a3a34, roughness: 0.6 });
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0x2a0d0e });

    const prof = [[0, -0.36], [0.15, -0.34], [0.165, -0.24], [0.158, -0.1], [0.17, 0.05], [0.195, 0.17], [0.2, 0.22],
      [0.17, 0.28], [0.1, 0.32], [0.05, 0.335], [0, 0.34]];
    const torsoGeo = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24, Math.PI, Math.PI * 2);
    torsoGeo.scale(1, 1, 0.6);
    const neckGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.12, 12);
    // head: an egg shape, face forward along +z
    const headGeo = new THREE.SphereGeometry(0.1, 20, 14);
    headGeo.scale(0.88, 1.1, 0.98);
    const hairGeo = new THREE.SphereGeometry(0.106, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    hairGeo.rotateX(-0.35); // hairline higher at the front
    hairGeo.translate(0, 0.014, -0.012);
    const unitSphere = new THREE.SphereGeometry(1, 10, 8);
    const browGeo = new THREE.CapsuleGeometry(0.0035, 0.022, 2, 6);
    browGeo.rotateZ(Math.PI / 2); // lies along x
    // mouth: a U-shaped arc; instance y-scale bends it (1 smile, small straight, -1 frown)
    const mouthArcGeo = new THREE.TorusGeometry(0.019, 0.0034, 6, 14, Math.PI);
    mouthArcGeo.rotateZ(Math.PI);
    mouthArcGeo.translate(0, 0.01, 0);

    const UPPER = 0.27;
    const FORE = 0.26;
    const upperGeo = limb(UPPER, 0.056, [[0.12, 0.058], [0.35, 0.06], [0.7, 0.055], [0.95, 0.048]], 0.047);
    const foreGeo = limb(FORE, 0.046, [[0.15, 0.047], [0.55, 0.04], [0.92, 0.031]], 0.03);
    // short sleeve: a fitted tube over the top of the upper arm, ending in a hem
    const sleeveGeo = new THREE.LatheGeometry([[0.0001, -0.12], [0.064, -0.12], [0.064, -0.06], [0.063, 0], [0.06, 0.02], [0.05, 0.04], [0.03, 0.054], [0.0001, 0.062]]
      .map(([r, y]) => new THREE.Vector2(r, y)), 14); // bottom to top, so it faces outward
    // hand in its own frame: fingers along -y, palm facing +z
    const palmGeo = new THREE.SphereGeometry(1, 10, 8);
    palmGeo.scale(0.036, 0.042, 0.016);
    palmGeo.translate(0, -0.035, 0);
    const fingerGeo = new THREE.CapsuleGeometry(0.017, 0.035, 3, 8);
    fingerGeo.scale(1.05, 1, 0.55);
    fingerGeo.translate(0, -0.088, 0.004);
    const thumbGeo = new THREE.CapsuleGeometry(0.01, 0.03, 3, 6);
    thumbGeo.rotateZ(-0.6);
    thumbGeo.translate(-0.033, -0.045, 0.012);

    const personMeshes = []; // everything that makes up the spectators (hidden when the audience is off)
    const IM = (geo, mat, count) => {
      const im = new THREE.InstancedMesh(geo, mat, count);
      personMeshes.push(im);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      group.add(im);
      return im;
    };
    const torsoTile = new Float32Array(N * 2);
    const faceTile = new Float32Array(N * 2);
    torsoGeo.setAttribute('atlasTile', new THREE.InstancedBufferAttribute(torsoTile, 2));
    headGeo.setAttribute('atlasTile', new THREE.InstancedBufferAttribute(faceTile, 2));
    const torsoIM = IM(torsoGeo, torsoMat, N);
    const neckIM = IM(neckGeo, skinMat, N);
    const headIM = IM(headGeo, faceMat, N);
    const hairIM = IM(hairGeo, hairMat, N);
    const eyeIM = IM(unitSphere, eyeMat, 2 * N);
    const irisIM = IM(unitSphere, irisMat, 2 * N);
    const browIM = IM(browGeo, browMat, 2 * N);
    const noseIM = IM(unitSphere, skinMat, N);
    const earIM = IM(unitSphere, skinMat, 2 * N);
    const lipIM = IM(mouthArcGeo, lipMat, N);
    const openIM = IM(unitSphere, mouthMat, N);
    const sleeveIM = IM(sleeveGeo, clothMat, 2 * N);

    const upperIM = IM(upperGeo, clothMat, 2 * N);
    const foreIM = IM(foreGeo, clothMat, 2 * N);
    const palmIM = IM(palmGeo, skinMat, 2 * N);
    const fingerIM = IM(fingerGeo, skinMat, 2 * N);
    const thumbIM = IM(thumbGeo, skinMat, 2 * N);

    // ---------- spectators: instances ----------
    const col = new THREE.Color();
    const P = people.map((s, i) => {
      const right = new THREE.Vector3().crossVectors(s.fwd, UP).normalize();
      const sc = 0.92 + Math.random() * 0.18;
      const torso = s.pos.clone().add(new THREE.Vector3(0, 0.45 + 0.36 * sc, 0)).addScaledVector(s.fwd, -0.06);
      const lean = (Math.random() - 0.5) * 0.1;
      const tq = new THREE.Quaternion().setFromUnitVectors(Z, s.fwd)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.04 + Math.random() * 0.08))
        .multiply(new THREE.Quaternion().setFromAxisAngle(Z, lean));
      const S3 = new THREE.Vector3(sc, sc, sc);
      torsoIM.setMatrixAt(i, m.compose(torso, tq, S3));
      neckIM.setMatrixAt(i, m.compose(torso.clone().add(new THREE.Vector3(0, 0.38 * sc, 0)), tq, S3));
      const cloth = pick(CLOTHES);
      const skin = pick(SKIN);
      const hair = Math.random() < 0.12 ? skin : pick(HAIR);
      const brow = Math.random() < 0.12 ? pick(HAIR) : hair;
      const garment = Math.floor(Math.random() * CLOTH_TILES);
      torsoTile[2 * i] = garment % 4;
      torsoTile[2 * i + 1] = 1 - Math.floor(garment / 4); // atlas rows count from the bottom
      const r = Math.random();
      const faceVar = r < 0.3 ? 1 : r < 0.48 ? 2 : r < 0.66 ? 3 : 0;
      faceTile[2 * i] = faceVar % 2;
      faceTile[2 * i + 1] = 1 - Math.floor(faceVar / 2);
      // jackets and sweaters have long sleeves; T-shirts and polos often short
      const shortSleeves = (garment === 3 || garment === 4) ? Math.random() < 0.7 : garment === 5 || garment === 6 || garment === 7 ? false : Math.random() < 0.15;
      torsoIM.setColorAt(i, col.set(cloth));
      neckIM.setColorAt(i, col.set(skin));
      headIM.setColorAt(i, col.set(skin));
      hairIM.setColorAt(i, col.set(hair));
      noseIM.setColorAt(i, col.set(skin).multiplyScalar(0.97));
      const iris = pick(IRIS);
      for (const k of [2 * i, 2 * i + 1]) {
        irisIM.setColorAt(k, col.set(iris));
        browIM.setColorAt(k, col.set(brow).multiplyScalar(0.8));
        earIM.setColorAt(k, col.set(skin).multiplyScalar(0.95));
        sleeveIM.setColorAt(k, col.set(cloth));
        upperIM.setColorAt(k, col.set(shortSleeves ? skin : cloth));
        foreIM.setColorAt(k, col.set(shortSleeves ? skin : cloth));
        palmIM.setColorAt(k, col.set(skin));
        fingerIM.setColorAt(k, col.set(skin));
        thumbIM.setColorAt(k, col.set(skin));
      }
      // shoulders at the edge of the chest, so the arms hang outside the shirt
      const shoulderY = 0.185 * sc;
      const shoulders = [-1, 1].map((sd) => torso.clone().add(new THREE.Vector3(0, shoulderY, 0)).addScaledVector(right, sd * 0.228 * sc));
      return {
        fwd: s.fwd, right, sc,
        head: torso.clone().add(new THREE.Vector3(0, 0.5 * sc, 0)),
        shoulder: shoulders,
        chest: torso.clone().add(new THREE.Vector3(0, 0.04 * sc, 0)).addScaledVector(s.fwd, 0.27 * sc),
        lap: torso.clone().add(new THREE.Vector3(0, -0.3 * sc, 0)).addScaledVector(s.fwd, 0.26 * sc),
        yaw: 0, pitch: 0, lag: 1.5 + Math.random() * 3, jitter: Math.random() * 10,
        clapFrom: 0, clapUntil: -1, clapRate: 3.6 + Math.random() * 2.2, phase: Math.random() * 6.28,
        armW: 0, armsDirty: true,
        face: { ...MOODS.neutral }, mood: 'neutral', moodFrom: 0, moodUntil: 0, react: 0.6 + Math.random() * 0.6,
        delay: Math.random() * 0.5, nextBlink: Math.random() * 4, blinkT: -1,
      };
    });


    // ---------- photo audience: real crowd photos laid along the tiers ----------
    // Each stand gets a panel at head height over the seats, sloping with the rows, showing a
    // crowd photo mirror-tiled along its length. Unlit (the photo carries its own light), darkened
    // to sit below the table, and softened by the fog and depth of field.
    const photoGroup = new THREE.Group();
    photoGroup.visible = false;
    group.add(photoGroup);
    // Each photo is cropped to its band of densely packed, distant rows and repeated in BANDS
    // strips up the stand at its true aspect ratio, so heads come out at life size.
    const BANDS = 3;
    const PHOTOS = {
      dense: { url: 'textures/crowd-dense.jpg', top: 0.18, bottom: 0.55 },
    };
    const panels = [];
    for (const st of STANDS) {
      const kind = 'dense';
      const n = st.axis === 'x' ? new THREE.Vector3(0, 0, st.sign) : new THREE.Vector3(st.sign, 0, 0);
      let along = st.axis === 'x' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const d0 = st.dist + 0.12;
      const h0 = floorY + 0.8;
      const d1 = st.dist + ROWS * DEPTH;
      const h1 = floorY + BASE + (ROWS - 1) * RISE + 1.55;
      const slope = n.clone().multiplyScalar(d1 - d0).add(new THREE.Vector3(0, h1 - h0, 0));
      const height = slope.length();
      slope.normalize();
      let nrm = new THREE.Vector3().crossVectors(along, slope);
      if (nrm.dot(n) > 0) { along = along.negate(); nrm = new THREE.Vector3().crossVectors(along, slope); } // face the table
      const W = 2 * st.half + 0.8;
      const mat = new THREE.MeshBasicMaterial({ color: 0x8c8078 });
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(W, height), mat);
      panel.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(along, slope, nrm));
      panel.position.copy(n).multiplyScalar((d0 + d1) / 2).add(new THREE.Vector3(0, (h0 + h1) / 2, 0));
      photoGroup.add(panel);
      panels.push({ kind, mat, W, height, shift: panels.length * 0.37 }); // a different slice per stand
    }
    const loader = new THREE.TextureLoader();
    for (const [kind, ph] of Object.entries(PHOTOS)) {
      loader.load(ph.url, (tex) => {
        // stack BANDS copies of the crowd band, each slid sideways by a different amount, so the
        // joins between repeats never line up (and nothing is mirrored)
        const img = tex.image;
        const bh = Math.round(img.height * (ph.bottom - ph.top));
        const sy = img.height * ph.top;
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = bh * BANDS;
        const g = c.getContext('2d');
        for (let k = 0; k < BANDS; k++) {
          const shift = Math.round(((k * 0.41) % 1) * img.width);
          const y = (BANDS - 1 - k) * bh;
          g.drawImage(img, 0, sy, img.width, bh, -shift, y, img.width, bh);
          g.drawImage(img, 0, sy, img.width, bh, img.width - shift, y, img.width, bh);
        }
        const strip = new THREE.CanvasTexture(c);
        strip.colorSpace = THREE.SRGBColorSpace;
        strip.wrapS = THREE.RepeatWrapping;
        strip.anisotropy = 8;
        const aspect = c.width / bh; // one band's aspect ratio
        for (const pn of panels) {
          if (pn.kind !== kind) continue;
          const t = strip.clone();
          t.needsUpdate = true;
          t.repeat.set(pn.W / ((pn.height / BANDS) * aspect), 1);
          t.offset.set(pn.shift, 0);
          pn.mat.map = t;
          pn.mat.needsUpdate = true;
        }
      });
    }

    // ---------- lighting rig and house lights ----------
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
    canGeo.rotateX(Math.PI / 2);
    const lensGeo = new THREE.CircleGeometry(0.11, 20);
    lensGeo.translate(0, 0, 0.171);
    const cans = new THREE.InstancedMesh(canGeo, new THREE.MeshStandardMaterial({ color: 0x111215, roughness: 0.4, metalness: 0.6 }), fixtures.length);
    const lenses = new THREE.InstancedMesh(lensGeo, new THREE.MeshBasicMaterial({ color: 0xfff1d6 }), fixtures.length);
    const rig = []; // lamp positions and aims, for the light beams in the haze
    fixtures.forEach(([x, z], i) => {
      const pos = new THREE.Vector3(x, rigY - 0.32, z);
      const aim = i % 3 === 0 ? new THREE.Vector3(x * 1.6, floorY + 1.5, z * 1.6) : new THREE.Vector3(x * 0.15, 0, z * 0.15);
      const dir = aim.sub(pos).normalize();
      rig.push({ pos: pos.clone().addScaledVector(dir, 0.18), dir: dir.clone() });
      q.setFromUnitVectors(Z, dir);
      m.compose(pos, q, one);
      cans.setMatrixAt(i, m);
      lenses.setMatrixAt(i, m);
    });
    group.add(cans, lenses);
    for (const st of STANDS) {
      const n = st.axis === 'x' ? new THREE.Vector3(0, 0, st.sign) : new THREE.Vector3(st.sign, 0, 0);
      const l = new THREE.SpotLight(0xffe2c4, 2, 0, 0.75, 1, 1.6); // audience stays well below the table's brightness
      l.position.copy(n).multiplyScalar(st.dist - 1.2).add(new THREE.Vector3(0, floorY + 5.2, 0));
      l.target.position.copy(n).multiplyScalar(st.dist + ROWS * DEPTH * 0.5).add(new THREE.Vector3(0, floorY + 1.6, 0));
      group.add(l, l.target);
    }

    // ---------- animation ----------
    let time = 0;
    let crowdMood = 'neutral';
    const headM = new THREE.Matrix4();
    const loc = new THREE.Matrix4();
    const hq = new THREE.Quaternion();
    const hq2 = new THREE.Quaternion();
    const lq = new THREE.Quaternion();
    const e = new THREE.Euler();
    const tmp = new THREE.Vector3();
    const gaze = new THREE.Vector3();
    const lp = new THREE.Vector3();
    const ls = new THREE.Vector3();
    const hand = new THREE.Vector3();
    const elbow = new THREE.Vector3();
    const u = new THREE.Vector3();
    const bend = new THREE.Vector3();
    const seg = new THREE.Vector3();
    const palmN = new THREE.Vector3();
    const hx = new THREE.Vector3();
    const hy = new THREE.Vector3();
    const DOWN = new THREE.Vector3(0, -1, 0);
    const segQ = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    const invHead = new THREE.Quaternion();
    const FEATURES = ['smile', 'brow', 'sad', 'open'];

    // a feature placed in head space (metres, before the person's scale), then into the world
    function feature(im, idx, x, y, z, sx, sy, sz, rz = 0) {
      lq.setFromAxisAngle(Z, rz);
      loc.compose(lp.set(x, y, z), lq, ls.set(sx, sy, sz));
      im.setMatrixAt(idx, m.multiplyMatrices(headM, loc));
    }

    function face(p, i, dt, toFocus) {
      // ease each feature toward this person's current mood, with their own reaction strength
      const own = time >= p.moodFrom && time < p.moodUntil;
      const target = MOODS[own ? p.mood : crowdMood] || MOODS.neutral;
      const k = 1 - Math.exp(-dt * 6);
      for (const key of FEATURES) {
        const t = key === 'smile' && target === MOODS.neutral ? target[key] : target[key] * p.react;
        p.face[key] += (t - p.face[key]) * k;
      }
      const f = p.face;
      // blink every few seconds
      if (time > p.nextBlink && p.blinkT < 0) p.blinkT = 0;
      let lid = 1;
      if (p.blinkT >= 0) {
        p.blinkT += dt;
        lid = Math.max(0.08, Math.abs(1 - p.blinkT / 0.07));
        if (p.blinkT > 0.14) { p.blinkT = -1; p.nextBlink = time + 2 + Math.random() * 5; }
      }
      // gaze: the eyes lead the head towards the focus
      gaze.copy(toFocus).applyQuaternion(invHead).normalize();
      const gx = Math.max(-1, Math.min(1, gaze.x * 2.2)) * 0.0055;
      const gy = Math.max(-1, Math.min(1, gaze.y * 2.2)) * 0.004;
      const eyeOpen = (0.85 + 0.25 * f.brow) * lid;
      for (const side of [-1, 1]) {
        const k2 = 2 * i + (side > 0 ? 1 : 0);
        feature(eyeIM, k2, side * 0.032, 0.012, 0.083, 0.0165, 0.0115 * eyeOpen, 0.009);
        feature(irisIM, k2, side * 0.032 + gx, 0.012 + gy, 0.0905, 0.0068, 0.0068 * Math.min(1, eyeOpen * 1.2), 0.003);
        const tilt = side * (0.3 * f.sad + 0.2 * Math.max(0, -f.brow));
        feature(browIM, k2, side * 0.033, 0.036 + 0.009 * f.brow, 0.087, 1, 1, 1, tilt);
        feature(earIM, k2, side * 0.087, 0.004, -0.004, 0.011, 0.024, 0.016);
      }
      feature(noseIM, i, 0, -0.006, 0.097, 0.011, 0.016, 0.014);
      let bendY = Math.max(-1, Math.min(1, f.smile));
      if (Math.abs(bendY) < 0.12) bendY = bendY < 0 ? -0.12 : 0.12; // never a degenerate line
      feature(lipIM, i, 0, -0.047 - 0.004 * f.open, 0.087, 1 - 0.25 * f.open, bendY * 0.6, 1);
      const o = Math.max(0.0001, f.open);
      feature(openIM, i, 0, -0.05, 0.088, 0.011 + 0.003 * o, 0.0001 + 0.013 * o, 0.004);
    }

    // one arm (two-bone IK): shoulder -> elbow -> hand, elbow bending down, back and out
    function arm(p, idx, side, target, clapping) {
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
      scl.set(p.sc, p.sc, p.sc);
      seg.copy(elbow).sub(sh).normalize();
      segQ.setFromUnitVectors(DOWN, seg);
      upperIM.setMatrixAt(idx, m.compose(sh, segQ, scl));
      sleeveIM.setMatrixAt(idx, m.compose(sh, segQ, scl));
      seg.copy(hand).sub(elbow).normalize();
      segQ.setFromUnitVectors(DOWN, seg);
      foreIM.setMatrixAt(idx, m.compose(elbow, segQ, scl));
      // hand frame: the fingers continue the forearm; palms face each other when clapping
      // and face down onto the lap at rest
      hy.copy(seg).negate();
      if (clapping) palmN.copy(p.right).multiplyScalar(-side);
      else palmN.copy(DOWN);
      palmN.addScaledVector(hy, -palmN.dot(hy)).normalize();
      hx.crossVectors(hy, palmN);
      basis.makeBasis(hx, hy, palmN);
      segQ.setFromRotationMatrix(basis);
      m.compose(hand, segQ, scl);
      palmIM.setMatrixAt(idx, m);
      fingerIM.setMatrixAt(idx, m);
      thumbIM.setMatrixAt(idx, m);
    }

    let visible = true;
    let real = null; // realistic seated people (js/people.js), once loaded
    let realGroup = null;
    function update(dt, focus, look) {
      time += dt;
      if (real && mode === '3d') real.update(dt, look || { ball: focus, player: focus, mix: 0 });
      if (!visible) return;
      const k = 1 - Math.exp(-dt * 3);
      let armsMoved = false;
      P.forEach((p, i) => {
        // the head follows the action with this person's own lag and fidget
        tmp.copy(focus).sub(p.head);
        const yawT = Math.atan2(tmp.dot(p.right), tmp.dot(p.fwd)) + Math.sin(time * 0.3 + p.jitter) * 0.08;
        const pitchT = Math.atan2(tmp.y, Math.hypot(tmp.dot(p.right), tmp.dot(p.fwd)));
        p.yaw += (Math.max(-1.1, Math.min(1.1, yawT)) - p.yaw) * (1 - Math.exp(-dt * p.lag));
        p.pitch += (Math.max(-0.7, Math.min(0.4, pitchT)) - p.pitch) * k;
        hq.setFromUnitVectors(Z, p.fwd);
        e.set(-p.pitch, p.yaw, 0, 'YXZ');
        hq.multiply(hq2.setFromEuler(e));
        headM.compose(p.head, hq, scl.set(p.sc, p.sc, p.sc));
        headIM.setMatrixAt(i, headM);
        hairIM.setMatrixAt(i, headM);
        invHead.copy(hq).invert();
        face(p, i, dt, tmp);

        // arms: blend between resting on the lap and clapping in front of the chest
        const clapping = time >= p.clapFrom && time < p.clapUntil;
        const w = p.armW + ((clapping ? 1 : 0) - p.armW) * (1 - Math.exp(-dt * 8));
        if (!clapping && Math.abs(w - p.armW) < 1e-4 && !p.armsDirty) return;
        p.armW = w;
        p.armsDirty = false;
        armsMoved = true;
        const spread = clapping
          ? 0.025 + 0.07 * (0.5 + 0.5 * Math.sin((time - p.clapFrom) * p.clapRate * Math.PI * 2 + p.phase))
          : 0.09;
        for (const side of [-1, 1]) {
          tmp.copy(p.lap).lerp(p.chest, w).addScaledVector(p.right, side * spread * p.sc);
          arm(p, 2 * i + (side > 0 ? 1 : 0), side, tmp, w > 0.5);
        }
      });
      for (const im of [headIM, hairIM, eyeIM, irisIM, browIM, noseIM, earIM, lipIM, openIM]) im.instanceMatrix.needsUpdate = true;
      if (armsMoved) for (const im of [sleeveIM, upperIM, foreIM, palmIM, fingerIM, thumbIM]) im.instanceMatrix.needsUpdate = true;
    }

    // kind: 'small' | 'polite' | 'big' — clapping, with smiles
    function applause(kind) {
      const share = kind === 'big' ? 0.97 : kind === 'polite' ? 0.75 : 0.35;
      const dur = kind === 'big' ? [8, 12] : kind === 'polite' ? [4, 7] : [2.2, 4];
      if (real) real.applause(kind);
      for (const p of P) {
        if (Math.random() > share) continue;
        p.clapFrom = time + Math.random() * 0.45;
        p.clapUntil = p.clapFrom + dur[0] + Math.random() * (dur[1] - dur[0]);
        p.mood = 'happy';
        p.moodFrom = p.clapFrom;
        p.moodUntil = p.clapUntil + 1;
      }
    }

    // a reaction to the play: 'miss' -> an "ooh", 'foul' -> a pained wince
    function react(kind) {
      const mood = kind === 'foul' ? 'pained' : 'ooh';
      if (real) real.react(kind);
      for (const p of P) {
        if (Math.random() > 0.7) continue;
        p.mood = mood;
        p.moodFrom = time + p.delay;
        p.moodUntil = p.moodFrom + 1.4 + Math.random() * 1.2;
      }
    }

    // the crowd's baseline mood: 'neutral' between shots, 'tense' while a player is down on one
    function setMood(next) {
      crowdMood = next;
      if (real) real.setMood(next);
    }

    // audience style: '3d' (realistic people; the procedural spectators until those load),
    // 'photo' (crowd photos on the tiers) or 'off'; the stands, hoardings and lights always stay
    let mode = '3d';
    function applyMode() {
      if (realGroup) realGroup.visible = mode === '3d';
      const procedural = mode === '3d' && !real;
      if (procedural && !visible) for (const p of P) p.armsDirty = true;
      visible = procedural;
      for (const im of personMeshes) im.visible = procedural;
      photoGroup.visible = mode === 'photo';
      seatIM.visible = backIM.visible = mode !== 'photo';
    }
    function setMode(next) {
      mode = next;
      applyMode();
    }
    // swap the stand-in spectators for the realistic people on the same seats
    function attachPeople(lib) {
      realGroup = new THREE.Group();
      group.add(realGroup);
      real = S.People.populate(realGroup, lib, people);
      applyMode();
    }

    update(0, new THREE.Vector3(0, 0, 0));
    return { group, update, applause, react, setMood, setMode, attachPeople, getMode: () => mode, count: N, rig, ladsCentre, getPeople: () => real };
  }

  S.Crowd = { build };
})();
