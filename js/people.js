// Realistic seated audience from the Microsoft Rocketbox avatar library (MIT, see
// models/people/CREDITS.md). Each rigged avatar is posed seated by aiming its bones, the pose
// is baked (positions and normals) into static meshes, and every avatar is drawn as an
// InstancedMesh across the stands. Clapping swaps between two more baked poses.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});

  const pad = (i) => String(i).padStart(2, '0');
  const AVATARS = [
    ...Array.from({ length: 21 }, (_, i) => `Male_Adult_${pad(i + 1)}`),
    ...Array.from({ length: 17 }, (_, i) => `Female_Adult_${pad(i + 1)}`),
    'Female_Party_01', 'Female_Party_02',
  ];
  // textures some avatars don't have (short hair painted on, or one combined texture)
  const NO_HAIR_TEX = new Set([...Array.from({ length: 11 }, (_, i) => `Male_Adult_${i + 11}`), 'Female_Adult_16']);
  const NO_HEAD_TEX = new Set(['Female_Adult_16']);
  const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMB/6XQyHgAAAAASUVORK5CYII=';

  // aim a bone so the direction to `child` points along `dir` (model space)
  function aim(bone, child, dir) {
    bone.updateWorldMatrix(true, true);
    const a = bone.getWorldPosition(new THREE.Vector3());
    const b = child.getWorldPosition(new THREE.Vector3());
    const cur = b.sub(a).normalize();
    const dq = new THREE.Quaternion().setFromUnitVectors(cur, dir.clone().normalize());
    const wq = bone.getWorldQuaternion(new THREE.Quaternion());
    const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(pq.invert().multiply(dq.multiply(wq)));
    bone.updateWorldMatrix(false, true);
  }

  // CPU skinning of positions and normals into a static geometry, in the character's (Y-up)
  // space: the FBX's Z-up-to-Y-up correction lives on the mesh's own transform, so apply it too
  function bake(mesh) {
    mesh.updateWorldMatrix(true, false);
    mesh.skeleton.update();
    const toWorld = mesh.matrixWorld;
    const toWorldN = new THREE.Matrix3().getNormalMatrix(toWorld);
    const g = mesh.geometry;
    const pos = g.attributes.position;
    const nrm = g.attributes.normal;
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    const bm = mesh.skeleton.boneMatrices;
    const out = new THREE.BufferGeometry();
    const P = new Float32Array(pos.count * 3);
    const N = new Float32Array(pos.count * 3);
    const M = new THREE.Matrix4();
    const tmp = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    for (let i = 0; i < pos.count; i++) {
      M.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (!w) continue;
        tmp.fromArray(bm, si.getComponent(i, k) * 16);
        for (let e = 0; e < 16; e++) M.elements[e] += tmp.elements[e] * w;
      }
      M.premultiply(mesh.bindMatrixInverse).multiply(mesh.bindMatrix);
      v.fromBufferAttribute(pos, i).applyMatrix4(M).applyMatrix4(toWorld);
      P.set([v.x, v.y, v.z], i * 3);
      n.fromBufferAttribute(nrm, i).applyMatrix3(nm.setFromMatrix4(M)).applyMatrix3(toWorldN).normalize();
      N.set([n.x, n.y, n.z], i * 3);
    }
    out.setAttribute('position', new THREE.BufferAttribute(P, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    out.setAttribute('uv', g.attributes.uv);
    if (g.index) out.setIndex(g.index);
    for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
    return out;
  }

  function materialsFor(name, fbxMats) {
    const tl = new THREE.TextureLoader();
    const tex = (f) => {
      const t = tl.load(`models/people/${name}/${f}.webp`);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const cache = {};
    const get = (f) => (cache[f] = cache[f] || tex(f));
    const body = { get map() { return get('body'); } };
    const head = { get map() { return NO_HEAD_TEX.has(name) ? get('body') : get('head'); } };
    const hair = { get map() { return NO_HAIR_TEX.has(name) ? get('body') : get('opacity'); } };
    return fbxMats.map((m) => {
      const nm = (m.name || '').toLowerCase();
      if (nm.includes('opacity')) {
        return new THREE.MeshStandardMaterial({ map: hair.map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 });
      }
      return new THREE.MeshStandardMaterial({ map: nm.includes('head') ? head.map : body.map, roughness: nm.includes('head') ? 0.6 : 0.85 });
    });
  }

  // Pose the avatar: 'rest' (hands on the lap), 'clapA' (hands apart), 'clapB' (hands together).
  function pose(root, kind) {
    const B = {};
    root.traverse((o) => { if (o.isBone) B[o.name] = o; });
    const get = (n) => B[`Bip01_${n}`];
    const wp = (n) => get(n).getWorldPosition(new THREE.Vector3());
    // measure the character's own axes once, from the T-pose: forward = heel to toe, left = right hip to left hip
    if (!root.userData.axes) {
      root.updateMatrixWorld(true);
      const fwd = wp('L_Toe0').sub(wp('L_Foot')).setY(0).normalize();
      const left = wp('L_Thigh').sub(wp('R_Thigh')).setY(0).normalize();
      root.userData.axes = { fwd, left };
    }
    const { fwd: F, left: Lft } = root.userData.axes;
    const U = new THREE.Vector3(0, 1, 0);
    // a direction in the character's frame: x = outward (to its own side), y = up, z = forward
    let sx = 1;
    const V = (x, y, z) => Lft.clone().multiplyScalar(x * sx).addScaledVector(U, y).addScaledVector(F, z);
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      sx = sign;
      aim(get(`${side}_Thigh`), get(`${side}_Calf`), V(0.12, -0.04, 1));
      aim(get(`${side}_Calf`), get(`${side}_Foot`), V(0.04, -1, -0.08)); // feet tucked a little under the knees
      aim(get(`${side}_Foot`), get(`${side}_Toe0`), V(0, -0.25, 1));
      if (kind === 'rest') {
        aim(get(`${side}_UpperArm`), get(`${side}_Forearm`), V(0.12, -1, 0.25));
        aim(get(`${side}_Forearm`), get(`${side}_Hand`), V(-0.2, -0.3, 1));
        aim(get(`${side}_Hand`), get(`${side}_Finger2`), V(-0.2, -0.45, 1));
      } else {
        const together = kind === 'clapB';
        aim(get(`${side}_UpperArm`), get(`${side}_Forearm`), V(0.28, -0.7, 0.65));
        aim(get(`${side}_Forearm`), get(`${side}_Hand`), V(together ? -0.85 : -0.45, 0.5, together ? 0.35 : 0.7));
        aim(get(`${side}_Hand`), get(`${side}_Finger2`), V(together ? -0.5 : -0.3, 0.75, 0.45));
      }
    }
    sx = 1;
    aim(get('Neck'), get('Head'), V(0, 1, 0.12)); // a slight forward lean, watching the table
    root.updateMatrixWorld(true);
    return get('Pelvis').getWorldPosition(new THREE.Vector3());
  }

  // Load all avatars; resolves to { avatars: [{ name, geo: {rest, clapA, clapB}, mats, pelvis }] }
  async function load(FBXLoader) {
    const mgr = new THREE.LoadingManager();
    mgr.setURLModifier((u) => (/\.tga$/i.test(u) ? BLANK : u)); // we supply our own textures
    const loader = new FBXLoader(mgr);
    const avatars = [];
    for (const name of AVATARS) {
      const obj = await loader.loadAsync(`models/people/${name}/${name}.fbx`);
      let mesh = null;
      obj.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
      if (!mesh) continue;
      const mats = materialsFor(name, Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
      const geo = {};
      let pelvis = null;
      for (const kind of ['clapA', 'clapB', 'rest']) {
        pelvis = pose(obj, kind);
        geo[kind] = bake(mesh);
        await new Promise((r) => requestAnimationFrame(r)); // keep the game smooth while we bake
      }
      avatars.push({ name, geo, mats, pelvis, fwd: obj.userData.axes.fwd.clone() });
    }
    return { avatars };
  }

  // Place the avatars on the seats. `seats` = [{ pos (row floor, m), fwd }]. Returns the crowd API.
  function populate(group, lib, seats) {
    const per = lib.avatars.map(() => []);
    // avatars kept for fixed seats (the lads) are not reused elsewhere in the crowd
    const reserved = new Set(seats.filter((s) => s.avatarName).map((s) => s.avatarName));
    const pool = lib.avatars.map((av, i) => i).filter((i) => !reserved.has(lib.avatars[i].name));
    const people = seats.map((s, i) => {
      const fixed = s.avatarName ? lib.avatars.findIndex((av) => av.name === s.avatarName) : -1;
      const a = fixed >= 0 ? fixed : pool[Math.floor(Math.random() * pool.length)];
      const p = { seat: s, a, slot: per[a].length, clapFrom: 0, clapUntil: -1, rate: 3.6 + Math.random() * 2, phase: Math.random() * 6.3, state: -1 };
      per[a].push(p);
      return p;
    });
    const meshes = lib.avatars.map((av, a) => {
      const n = Math.max(1, per[a].length);
      const make = (geo) => {
        const im = new THREE.InstancedMesh(geo, av.mats, n);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false;
        group.add(im);
        return im;
      };
      return { rest: make(av.geo.rest), clapA: make(av.geo.clapA), clapB: make(av.geo.clapB) };
    });
    const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const p of people) {
      const av = lib.avatars[p.a];
      const sc = 0.0094 + Math.random() * 0.001; // centimetres to metres, with a little height variety
      const q = new THREE.Quaternion().setFromUnitVectors(av.fwd, p.seat.fwd) // turn the character's own forward to the table
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.25));
      // hips just above the seat cushion
      const hip = av.pelvis.clone().multiplyScalar(sc).applyQuaternion(q);
      const at = p.seat.pos.clone().add(new THREE.Vector3(0, 0.47 + 0.1, 0)).sub(hip).addScaledVector(p.seat.fwd, -0.05);
      p.matrix = new THREE.Matrix4().compose(at, q, new THREE.Vector3(sc, sc, sc));
    }
    let time = 0;
    function show(p, state) {
      if (p.state === state) return;
      const m = meshes[p.a];
      const all = [m.rest, m.clapA, m.clapB];
      all.forEach((im, k) => {
        im.setMatrixAt(p.slot, k === state ? p.matrix : ZERO);
        im.instanceMatrix.needsUpdate = true;
      });
      p.state = state;
    }
    for (const p of people) show(p, 0);
    return {
      update(dt) {
        time += dt;
        for (const p of people) {
          const clapping = time >= p.clapFrom && time < p.clapUntil;
          const s = clapping ? (Math.sin((time - p.clapFrom) * p.rate * Math.PI * 2 + p.phase) > 0 ? 2 : 1) : 0;
          show(p, s);
        }
      },
      applause(kind) {
        const share = kind === 'big' ? 0.97 : kind === 'polite' ? 0.75 : 0.35;
        const dur = kind === 'big' ? [8, 12] : kind === 'polite' ? [4, 7] : [2.2, 4];
        for (const p of people) {
          if (p.seat.lad === undefined && Math.random() > share) continue; // the lads always clap
          p.clapFrom = time + Math.random() * 0.45;
          p.clapUntil = p.clapFrom + dur[0] + Math.random() * (dur[1] - dur[0]);
        }
      },
      count: people.length,
    };
  }

  S.People = { load, populate, AVATARS };
})();
