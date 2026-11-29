// Realistic seated audience from the Microsoft Rocketbox avatar library (MIT, see
// models/people/CREDITS.md). Each rigged avatar is posed seated by aiming its bones and the
// pose is baked (positions and normals) into static meshes, drawn as InstancedMeshes across the
// stands. The arms are baked separately from the rest of the body, once per arm pose: several
// ways of resting the hands in the lap (so neighbours don't all sit alike) and two clapping
// poses that are swapped flip-book style. On top of that a small vertex-shader rig turns each
// person's head and bends their upper body: they follow the player and the cue ball, breathe,
// shift in their seats and chat to their neighbours.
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

  // Ways of resting the hands, per side (L, R), and how often each is chosen.
  const RESTS = {
    thighs: { L: 'thigh', R: 'thigh', share: 0.28 },
    clasped: { L: 'clasp', R: 'clasp', share: 0.22 },
    knees: { L: 'knee', R: 'knee', share: 0.14 },
    mixedL: { L: 'thigh', R: 'knee', share: 0.11 },
    mixedR: { L: 'knee', R: 'thigh', share: 0.11 },
    folded: { L: 'fold', R: 'fold', share: 0.14 },
  };
  const REST_KINDS = Object.keys(RESTS);
  function pickRest() {
    let r = Math.random();
    for (const k of REST_KINDS) if ((r -= RESTS[k].share) < 0) return k;
    return REST_KINDS[0];
  }

  // Per-instance idle motion, applied to the baked pose in the character's own space:
  // aIdle = (head yaw, head pitch, upper-body lean, upper-body sway) in radians. The head turns
  // about the base of the skull, the upper body bends from the hips (and twists a quarter of
  // the head's yaw); the weights fade with height so the legs and the lap stay put.
  const IDLE_DECL = `
attribute vec4 aIdle;
uniform vec3 uIdlePelvis;
uniform vec3 uIdleNeck;
uniform vec3 uIdleHead;
uniform vec3 uIdleFwd;
uniform vec3 uIdleLeft;
uniform float uIdleShoulder;
mat3 idleRot(vec3 k, float a) {
  float s = sin(a), c = cos(a), o = 1.0 - c;
  return mat3(c + o * k.x * k.x, o * k.x * k.y + s * k.z, o * k.x * k.z - s * k.y,
              o * k.x * k.y - s * k.z, c + o * k.y * k.y, o * k.y * k.z + s * k.x,
              o * k.x * k.z + s * k.y, o * k.y * k.z - s * k.x, c + o * k.z * k.z);
}`;
  const IDLE_NORMAL = `
float idSpan = uIdleNeck.y - uIdlePelvis.y;
float idLat = abs(dot(position - uIdleHead, uIdleLeft));
float idWH = smoothstep(uIdleNeck.y, mix(uIdleNeck.y, uIdleHead.y, 0.8), position.y)
  * (1.0 - smoothstep(0.3 * uIdleShoulder, 0.48 * uIdleShoulder, idLat));
float idWT = smoothstep(uIdlePelvis.y + 0.12 * idSpan, uIdleNeck.y, position.y);
vec3 idUp = vec3(0.0, 1.0, 0.0);
mat3 idRH = idleRot(idUp, aIdle.x * idWH) * idleRot(uIdleLeft, aIdle.y * idWH);
mat3 idRT = idleRot(uIdleLeft, aIdle.z * idWT) * idleRot(uIdleFwd, aIdle.w * idWT) * idleRot(idUp, 0.25 * aIdle.x * idWT);
objectNormal = idRT * (idRH * objectNormal);`;
  const IDLE_POSITION = `
transformed = uIdleHead + idRH * (transformed - uIdleHead);
transformed = uIdlePelvis + idRT * (transformed - uIdlePelvis);`;
  function addIdleRig(mats, uniforms) {
    for (const m of mats) {
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\n${IDLE_DECL}`)
          .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${IDLE_NORMAL}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${IDLE_POSITION}`);
      };
    }
  }

  // ---------- bone helpers (all in the character's model space) ----------
  // aim a bone so the direction to `child` points along `dir`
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
  // turn a bone about a model-space axis through its own joint
  function roll(bone, axis, angle) {
    const wq = bone.getWorldQuaternion(new THREE.Quaternion());
    const r = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(pq.invert().multiply(r.multiply(wq)));
    bone.updateWorldMatrix(false, true);
  }
  // signed angle from a to b about `axis` (both projected onto the plane across the axis)
  function signedAngle(a, b, axis) {
    const pa = a.clone().addScaledVector(axis, -a.dot(axis));
    const pb = b.clone().addScaledVector(axis, -b.dot(axis));
    return Math.atan2(axis.dot(pa.clone().cross(pb)), pa.dot(pb));
  }

  // ---------- splitting and baking ----------
  // Split the mesh into the arms (every triangle touching a vertex skinned to an arm bone) and
  // the rest of the body. Vertices on the seam carry no arm weight, so both parts bake them
  // to the same place and the join stays closed in every arm pose.
  function split(mesh) {
    const g = mesh.geometry;
    const armBone = mesh.skeleton.bones.map((b) => /_(UpperArm|Forearm|Hand|Finger)/.test(b.name));
    const si = g.attributes.skinIndex;
    const sw = g.attributes.skinWeight;
    const nv = si.count;
    const isArm = new Uint8Array(nv);
    for (let i = 0; i < nv; i++) {
      for (let k = 0; k < 4; k++) {
        if (sw.getComponent(i, k) > 0 && armBone[si.getComponent(i, k)]) { isArm[i] = 1; break; }
      }
    }
    const idx = g.index ? g.index.array : Uint32Array.from({ length: nv }, (_, i) => i);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: idx.length, materialIndex: 0 }];
    const body = [];
    const arms = [];
    for (const gr of groups) {
      const b = [];
      const a = [];
      for (let t = gr.start; t < gr.start + gr.count; t += 3) {
        const tri = [idx[t], idx[t + 1], idx[t + 2]];
        (isArm[tri[0]] || isArm[tri[1]] || isArm[tri[2]] ? a : b).push(...tri);
      }
      if (b.length) body.push({ m: gr.materialIndex, tris: b });
      if (a.length) arms.push({ m: gr.materialIndex, tris: a });
    }
    return { body: compact(body, g), arms: compact(arms, g) };
  }
  function compact(list, g) {
    const map = new Map();
    const verts = [];
    const index = [];
    const groups = [];
    for (const { m, tris } of list) {
      const start = index.length;
      for (const v of tris) {
        let j = map.get(v);
        if (j === undefined) { j = verts.length; map.set(v, j); verts.push(v); }
        index.push(j);
      }
      groups.push({ start, count: tris.length, materialIndex: m });
    }
    const uv = new Float32Array(verts.length * 2);
    verts.forEach((v, j) => { uv[j * 2] = g.attributes.uv.getX(v); uv[j * 2 + 1] = g.attributes.uv.getY(v); });
    return {
      verts,
      groups,
      index: new THREE.BufferAttribute(verts.length > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1),
      uv: new THREE.BufferAttribute(uv, 2), // shared by every pose of this part
    };
  }

  // CPU skinning of one part's positions and normals into a static geometry, in the character's
  // (Y-up) space: the FBX's Z-up-to-Y-up correction lives on the mesh's own transform, so apply it too
  function bake(mesh, part) {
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
    const n = part.verts.length;
    const P = new Float32Array(n * 3);
    const N = new Float32Array(n * 3);
    const M = new THREE.Matrix4();
    const tmp = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const nn = new THREE.Vector3();
    const nm = new THREE.Matrix3();
    for (let j = 0; j < n; j++) {
      const i = part.verts[j];
      M.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (!w) continue;
        tmp.fromArray(bm, si.getComponent(i, k) * 16);
        for (let e = 0; e < 16; e++) M.elements[e] += tmp.elements[e] * w;
      }
      M.premultiply(mesh.bindMatrixInverse).multiply(mesh.bindMatrix);
      v.fromBufferAttribute(pos, i).applyMatrix4(M).applyMatrix4(toWorld);
      P[j * 3] = v.x; P[j * 3 + 1] = v.y; P[j * 3 + 2] = v.z;
      nn.fromBufferAttribute(nrm, i).applyMatrix3(nm.setFromMatrix4(M)).applyMatrix3(toWorldN).normalize();
      N[j * 3] = nn.x; N[j * 3 + 1] = nn.y; N[j * 3 + 2] = nn.z;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(P, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    out.setAttribute('uv', part.uv);
    out.setIndex(part.index);
    for (const gr of part.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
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

  // ---------- posing ----------
  // the furthest the T-pose skin reaches along `dir` from `at`, among vertices within `box`
  // (half-sizes along `side` and up) of it: how thick a body part is in front of its bone
  function reachOf(mesh, at, dir, side, box) {
    const pos = mesh.geometry.attributes.position;
    const v = new THREE.Vector3();
    let best = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).sub(at);
      if (Math.abs(v.y) > box[1] || Math.abs(v.dot(side)) > box[0]) continue;
      best = Math.max(best, v.dot(dir));
    }
    return best;
  }

  // Pose the avatar seated. kind: 'clapA' (hands apart), 'clapB' (hands together), or one of
  // REST_KINDS (hands resting). Returns the pelvis position.
  function pose(root, kind, mesh) {
    const B = {};
    root.traverse((o) => { if (o.isBone) B[o.name] = o; });
    const get = (n) => B[`Bip01_${n}`];
    const wp = (n) => get(n).getWorldPosition(new THREE.Vector3());
    const U = new THREE.Vector3(0, 1, 0);
    // first call, still in the T-pose: measure the character's own axes and proportions
    if (!root.userData.axes) {
      root.updateMatrixWorld(true);
      const fwd = wp('L_Toe0').sub(wp('L_Foot')).setY(0).normalize();
      const left = wp('L_Thigh').sub(wp('R_Thigh')).setY(0).normalize();
      const bind = new Map();
      root.traverse((o) => { if (o.isBone) bind.set(o, o.quaternion.clone()); });
      const hinge = {};
      const palmSign = {};
      for (const [side, s] of [['L', 1], ['R', -1]]) {
        // the elbow bends forward from the T-pose: remember that hinge in the upper arm's own frame
        const flex = left.clone().multiplyScalar(s).cross(fwd);
        hinge[side] = flex.applyQuaternion(get(`${side}_UpperArm`).getWorldQuaternion(new THREE.Quaternion()).invert());
        palmSign[side] = 1;
      }
      root.userData.axes = { fwd, left };
      // how thick the chest, thigh and knee are, measured on the skin (clothes included)
      mesh.updateWorldMatrix(true, false);
      const chestAt = wp('Pelvis').lerp(wp('Neck'), 0.55);
      const thighAt = wp('L_Thigh').lerp(wp('L_Calf'), 0.5);
      const kneeAt = wp('L_Calf');
      root.userData.rig = {
        bind, hinge, palmSign,
        hips: wp('L_Thigh').distanceTo(wp('R_Thigh')),
        shoulders: wp('L_UpperArm').distanceTo(wp('R_UpperArm')),
        chest: reachOf(mesh, chestAt, fwd, left, [5, 4]),
        thigh: reachOf(mesh, thighAt, fwd, left, [5, 3]),
        knee: reachOf(mesh, kneeAt, fwd, left, [5, 3]),
      };
      // which way the palm faces, from the finger bones (the T-pose has the palms down)
      for (const side of ['L', 'R']) root.userData.rig.palmSign[side] = palmRaw(side).dot(U) < 0 ? 1 : -1;
    }
    const { fwd: F, left: Lft } = root.userData.axes;
    const rig = root.userData.rig;
    // a direction in the character's frame: x = outward (to its own side), y = up, z = forward
    let sx = 1;
    const V = (x, y, z) => Lft.clone().multiplyScalar(x * sx).addScaledVector(U, y).addScaledVector(F, z);
    function palmRaw(side) {
      const f = wp(`${side}_Finger2`).sub(wp(`${side}_Hand`));
      const across = wp(`${side}_Finger1`).sub(wp(`${side}_Finger4`));
      return (side === 'L' ? f.cross(across) : across.cross(f)).normalize();
    }
    const palm = (side) => palmRaw(side).multiplyScalar(rig.palmSign[side]);

    // legs: seated, feet tucked a little under the knees
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      sx = sign;
      aim(get(`${side}_Thigh`), get(`${side}_Calf`), V(0.12, -0.04, 1));
      aim(get(`${side}_Calf`), get(`${side}_Foot`), V(0.04, -1, -0.08));
      aim(get(`${side}_Foot`), get(`${side}_Toe0`), V(0, -0.25, 1));
    }
    sx = 1;
    aim(get('Neck'), get('Head'), V(0, 1, 0.12)); // a slight forward lean, watching the table
    root.updateMatrixWorld(true);

    // place one arm so the wrist lands on `T`: two-bone IK with the elbow towards `pole` and
    // bending about its own hinge, then the forearm and wrist turned so the palm faces `palmDir`
    function reach(side, T, pole, fingers, palmDir, curl) {
      const up = get(`${side}_UpperArm`);
      const fo = get(`${side}_Forearm`);
      const ha = get(`${side}_Hand`);
      const chains = [1, 2, 3, 4].map((f) => [`${side}_Finger${f}`, `${side}_Finger${f}1`, `${side}_Finger${f}2`].map(get).filter(Boolean));
      for (const b of [up, fo, ha, ...chains.flat()]) b.quaternion.copy(rig.bind.get(b));
      up.updateWorldMatrix(true, true);
      const Sp = up.getWorldPosition(new THREE.Vector3());
      const a = Sp.distanceTo(fo.getWorldPosition(new THREE.Vector3()));
      const b = fo.getWorldPosition(new THREE.Vector3()).distanceTo(ha.getWorldPosition(new THREE.Vector3()));
      const toT = T.clone().sub(Sp);
      const d = Math.min((a + b) * 0.995, Math.max(Math.abs(a - b) + 0.5, toT.length()));
      const dir = toT.normalize();
      const x = (a * a - b * b + d * d) / (2 * d);
      const h = Math.sqrt(Math.max(0, a * a - x * x));
      const pn = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
      const E = Sp.clone().addScaledVector(dir, x).addScaledVector(pn, h);
      const W = Sp.clone().addScaledVector(dir, d);
      const ua = E.clone().sub(Sp).normalize();
      aim(up, fo, ua);
      const want = ua.clone().cross(W.clone().sub(E)).normalize();
      const have = rig.hinge[side].clone().applyQuaternion(up.getWorldQuaternion(new THREE.Quaternion()));
      roll(up, ua, signedAngle(have, want, ua));
      const fa = W.clone().sub(E).normalize();
      aim(fo, ha, fa);
      // pronation, shared between the elbow end and the wrist end (the rig has no twist bones)
      const pd = palmDir.clone().normalize();
      const turn = signedAngle(palm(side), pd, fa);
      roll(fo, fa, turn * 0.5);
      roll(ha, fa, turn * 0.5);
      aim(ha, get(`${side}_Finger2`), fingers);
      const fd = fingers.clone().normalize();
      roll(ha, fd, Math.max(-0.5, Math.min(0.5, signedAngle(palm(side), pd, fd))));
      // curl the fingers towards the palm, each joint a little more than the one before
      const across = fd.clone().cross(palm(side)).normalize();
      for (const chain of chains) chain.forEach((b, k) => roll(b, across, curl * (0.8 + 0.2 * k)));
    }

    const cm = 1; // the models are in centimetres
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      sx = sign;
      if (kind === 'clapA' || kind === 'clapB') {
        const together = kind === 'clapB';
        aim(get(`${side}_UpperArm`), get(`${side}_Forearm`), V(0.28, -0.7, 0.65));
        aim(get(`${side}_Forearm`), get(`${side}_Hand`), V(together ? -0.85 : -0.45, 0.5, together ? 0.35 : 0.7));
        aim(get(`${side}_Hand`), get(`${side}_Finger2`), V(together ? -0.5 : -0.3, 0.75, 0.45));
        continue;
      }
      const at = RESTS[kind][side];
      const H = wp(`${side}_Thigh`);
      const K = wp(`${side}_Calf`);
      if (at === 'thigh') {
        // palm flat on the middle of the thigh
        reach(side, H.clone().lerp(K, 0.5).addScaledVector(U, rig.thigh + 2.5 * cm).add(V(-1 * cm, 0, 0)),
          V(0.4, -0.3, -1), V(-0.12, -0.15, 1), V(-0.2, -1, 0), 0.12);
      } else if (at === 'knee') {
        // hand cupped over the knee
        reach(side, H.clone().lerp(K, 0.8).addScaledVector(U, 0.4 * rig.thigh + 0.6 * rig.knee + 4.5 * cm),
          V(0.5, -0.2, -0.8), V(-0.05, -0.75, 1), V(-0.15, -1, 0.2), 0.3);
      } else if (at === 'clasp') {
        // hands together in the lap, the left one on top
        const mid = wp('L_Thigh').add(wp('R_Thigh')).multiplyScalar(0.5)
          .lerp(wp('L_Calf').add(wp('R_Calf')).multiplyScalar(0.5), 0.38);
        reach(side, mid.addScaledVector(U, rig.thigh + 3 * cm + (side === 'L' ? 2.8 * cm : 0)).add(V(5 * cm, 0, 0)),
          V(0.7, -0.4, -0.6), V(-1, -0.25, 0.45), V(0, -1, 0), 0.35);
      } else {
        // arms folded across the chest, the left forearm over the right, each hand holding the
        // other arm just above the elbow
        const Q = wp('Pelvis').lerp(wp('Neck'), 0.55).addScaledVector(F, rig.chest + 5 * cm);
        reach(side, Q.add(V(-0.4 * rig.shoulders, side === 'L' ? 4.5 * cm : -4.5 * cm, side === 'L' ? 2 * cm : 0)),
          V(1, -0.8, 0.1), V(-0.3, -0.35, -1), V(0, -0.2, -1), 0.7);
      }
    }
    sx = 1;
    root.updateMatrixWorld(true);
    // pivots for the idle rig (the spine is the same in every pose)
    root.userData.pivots = { neck: wp('Neck'), head: wp('Head'), shoulder: rig.shoulders };
    return get('Pelvis').getWorldPosition(new THREE.Vector3());
  }

  // Load all avatars; resolves to { avatars: [{ name, body, arms: {kind: geometry}, mats, ... }] }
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
      const parts = split(mesh);
      const arms = {};
      let pelvis = null;
      for (const kind of ['clapA', 'clapB', ...REST_KINDS]) {
        pelvis = pose(obj, kind, mesh);
        arms[kind] = bake(mesh, parts.arms);
        await new Promise((r) => requestAnimationFrame(r)); // keep the game smooth while we bake
      }
      const body = bake(mesh, parts.body);
      const { fwd, left } = obj.userData.axes;
      const pv = obj.userData.pivots;
      addIdleRig(mats, {
        uIdlePelvis: { value: pelvis.clone() }, uIdleNeck: { value: pv.neck }, uIdleHead: { value: pv.head },
        uIdleFwd: { value: fwd.clone() }, uIdleLeft: { value: left.clone() }, uIdleShoulder: { value: pv.shoulder },
      });
      avatars.push({ name, body, arms, mats, pelvis, fwd: fwd.clone(), left: left.clone(), head: pv.head });
    }
    return { avatars };
  }

  // Place the avatars on the seats. `seats` = [{ pos (row floor, m), fwd }]. Returns the crowd API.
  function populate(group, lib, seats) {
    const per = lib.avatars.map(() => []);
    // avatars kept for fixed seats (the lads) are not reused elsewhere in the crowd
    const reserved = new Set(seats.filter((s) => s.avatarName).map((s) => s.avatarName));
    const pool = lib.avatars.map((av, i) => i).filter((i) => !reserved.has(lib.avatars[i].name));
    // scatter the avatars: nobody shares an outfit with anyone within two metres (the seats beside,
    // in front, behind and diagonally), and every avatar is used about equally often
    const uses = lib.avatars.map(() => 0);
    const placed = [];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const people = seats.map((s) => {
      const fixed = s.avatarName ? lib.avatars.findIndex((av) => av.name === s.avatarName) : -1;
      let a = fixed;
      if (a < 0) {
        const near = new Set();
        for (const q of placed) if (q.pos.distanceToSquared(s.pos) < 4) near.add(q.a);
        let cand = pool.filter((i) => !near.has(i));
        if (!cand.length) cand = pool;
        const least = Math.min(...cand.map((i) => uses[i]));
        cand = cand.filter((i) => uses[i] <= least + 1);
        a = cand[Math.floor(Math.random() * cand.length)];
      }
      uses[a]++;
      placed.push({ pos: s.pos, a });
      const p = {
        seat: s, a, slot: per[a].length, rest: pickRest(), rslot: 0,
        clapFrom: 0, clapUntil: -1, rate: 3.6 + Math.random() * 2, phase: Math.random() * 6.3, state: -1,
      };
      // idle motion: current and target angles, timers, and a personality
      p.idle = {
        yaw: 0, pitch: 0, lean: 0, sway: 0,
        tLean: rnd(-0.03, 0.06), tSway: rnd(-0.03, 0.03),
        glance: null, nextGlance: rnd(1, 14), nextShift: rnd(3, 15),
        speed: rnd(2.5, 5), breath: rnd(0, 6.3), breathRate: rnd(1.2, 1.8),
        bias: rnd(0.3, 1.2), aim: new THREE.Vector3(rnd(-0.12, 0.12), rnd(0, 0.1), rnd(-0.12, 0.12)),
        chatty: s.lad !== undefined ? 0.75 : rnd(0.15, 0.5),
      };
      per[a].push(p);
      return p;
    });

    // per avatar: the body (everyone), the arms resting (one mesh per way of resting, holding
    // just the people who sit like that) and the arms clapping (everyone, shown only while
    // somebody claps); the idle attribute follows each mesh's own instance order
    const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
    const idleAttr = (n) => {
      const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      at.setUsage(THREE.DynamicDrawUsage);
      return at;
    };
    const meshes = lib.avatars.map((av, a) => {
      const n = per[a].length;
      if (!n) return null;
      const make = (geo, count, idle) => {
        geo.setAttribute('aIdle', idle);
        const im = new THREE.InstancedMesh(geo, av.mats, count);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false;
        for (let i = 0; i < count; i++) im.setMatrixAt(i, ZERO);
        group.add(im);
        return im;
      };
      const idle = idleAttr(n);
      // the clap geometries are shared by every instance of the avatar, and so is their idle attribute
      const m = {
        idle,
        body: make(av.body, n, idle),
        clapA: make(av.arms.clapA, n, idle),
        clapB: make(av.arms.clapB, n, idle),
        rest: {},
        clapping: 0,
      };
      for (const kind of REST_KINDS) {
        const who = per[a].filter((p) => p.rest === kind);
        if (!who.length) continue;
        who.forEach((p, i) => { p.rslot = i; });
        // a resting-arms mesh needs its own geometry to carry its own idle attribute, but it
        // shares the baked buffers (no copy)
        const src = av.arms[kind];
        const geo = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, src.getAttribute(k));
        geo.setIndex(src.index);
        for (const gr of src.groups) geo.addGroup(gr.start, gr.count, gr.materialIndex);
        const at = idleAttr(who.length);
        m.rest[kind] = { im: make(geo, who.length, at), idle: at };
      }
      return m;
    });
    for (const p of people) {
      const av = lib.avatars[p.a];
      const sc = 0.0094 + Math.random() * 0.001; // centimetres to metres, with a little height variety
      const q = new THREE.Quaternion().setFromUnitVectors(av.fwd, p.seat.fwd) // turn the character's own forward to the table
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.25));
      // hips just above the seat cushion
      const hip = av.pelvis.clone().multiplyScalar(sc).applyQuaternion(q);
      const at = p.seat.pos.clone().add(new THREE.Vector3(0, 0.47 + 0.1, 0)).sub(hip).addScaledVector(p.seat.fwd, -0.05);
      p.matrix = new THREE.Matrix4().compose(at, q, new THREE.Vector3(sc, sc, sc));
      p.headW = av.head.clone().applyMatrix4(p.matrix);
      p.fwdW = av.fwd.clone().applyQuaternion(q);
      p.leftW = av.left.clone().applyQuaternion(q);
      meshes[p.a].body.setMatrixAt(p.slot, p.matrix);
    }
    let time = 0;
    // which arms a person shows: 0 = resting, 1 = clapping (hands apart), 2 = clapping (together)
    function show(p, state) {
      if (p.state === state) return;
      const m = meshes[p.a];
      const rest = m.rest[p.rest].im;
      rest.setMatrixAt(p.rslot, state === 0 ? p.matrix : ZERO);
      m.clapA.setMatrixAt(p.slot, state === 1 ? p.matrix : ZERO);
      m.clapB.setMatrixAt(p.slot, state === 2 ? p.matrix : ZERO);
      rest.instanceMatrix.needsUpdate = m.clapA.instanceMatrix.needsUpdate = m.clapB.instanceMatrix.needsUpdate = true;
      p.state = state;
    }
    for (const p of people) show(p, 0);

    let mood = 'neutral';
    const tgt = new THREE.Vector3();
    const d = new THREE.Vector3();
    const ease = (cur, to, k, dt) => cur + (to - cur) * (1 - Math.exp(-dt * k));
    // look = { ball, player, mix }: mix 1 = the player is the centre of attention, 0 = the cue ball
    function idle(p, dt, look) {
      const I = p.idle;
      const tense = mood === 'tense';
      // where this person looks: somewhere between the player and the cue ball
      tgt.copy(look.ball).lerp(look.player, Math.min(1, look.mix * I.bias)).add(I.aim);
      d.copy(tgt).sub(p.headW);
      const fwd = d.dot(p.fwdW);
      const gaze = Math.max(-1.25, Math.min(1.25, Math.atan2(d.dot(p.leftW), fwd)));
      let yawT = gaze / 1.25; // the upper body turns a quarter as much as the head
      let pitchT = Math.max(-0.2, Math.min(0.4, 0.8 * Math.atan2(-d.y, Math.hypot(fwd, d.dot(p.leftW))) - 0.12));
      // now and then: a word with a neighbour, or a look around the arena (never during a shot:
      // then everyone's own countdown simply pauses, so afterwards they don't all turn at once)
      if (tense) {
        I.glance = null;
        I.nextGlance += dt;
      } else if (!I.glance && time >= I.nextGlance) {
        const chat = Math.random() < I.chatty;
        I.glance = {
          chat,
          yaw: chat ? (Math.random() < 0.5 ? -1 : 1) * rnd(0.6, 0.9) : rnd(-0.7, 0.7),
          pitch: chat ? rnd(0, 0.08) : rnd(-0.25, 0.1),
          until: time + (chat ? rnd(1.5, 4) : rnd(0.8, 2.2)),
        };
      }
      if (I.glance) {
        yawT = I.glance.yaw;
        pitchT = I.glance.pitch + (I.glance.chat ? 0.05 * Math.sin(time * 4.5 + I.breath) : 0); // nodding along
        if (time >= I.glance.until) {
          I.glance = null;
          I.nextGlance = time + rnd(4, 16);
        }
      }
      // shifting in the seat every so often; leaning in while a player is down on a shot
      if (time >= I.nextShift) {
        I.tLean = rnd(-0.04, 0.07);
        I.tSway = rnd(-0.035, 0.035);
        I.nextShift = time + rnd(5, 18);
      }
      I.yaw = ease(I.yaw, yawT, I.speed, dt);
      I.pitch = ease(I.pitch, pitchT, I.speed, dt);
      I.lean = ease(I.lean, I.tLean + (tense ? 0.06 : 0), 0.9, dt);
      I.sway = ease(I.sway, I.tSway, 0.7, dt);
      const lean = I.lean + 0.012 * Math.sin(time * I.breathRate + I.breath); // breathing
      const m = meshes[p.a];
      m.idle.setXYZW(p.slot, I.yaw, I.pitch, lean, I.sway);
      m.rest[p.rest].idle.setXYZW(p.rslot, I.yaw, I.pitch, lean, I.sway);
    }

    const still = { ball: new THREE.Vector3(), player: new THREE.Vector3(), mix: 0 };
    return {
      update(dt, look = still) {
        time += dt;
        for (const m of meshes) if (m) m.clapping = 0;
        for (const p of people) {
          const clapping = time >= p.clapFrom && time < p.clapUntil;
          const s = clapping ? (Math.sin((time - p.clapFrom) * p.rate * Math.PI * 2 + p.phase) > 0 ? 2 : 1) : 0;
          show(p, s);
          if (clapping) meshes[p.a].clapping++;
          idle(p, dt, look);
        }
        for (const m of meshes) {
          if (!m) continue;
          m.idle.needsUpdate = true;
          for (const k in m.rest) m.rest[k].idle.needsUpdate = true;
          m.clapA.visible = m.clapB.visible = m.clapping > 0; // nobody clapping: don't draw those arms at all
        }
      },
      setMood(next) { mood = next; },
      // after a miss or a foul, people turn to their neighbours: "did you see that?"
      react() {
        for (const p of people) {
          if (Math.random() > 0.35) continue;
          p.idle.glance = null;
          p.idle.nextGlance = time + rnd(0.3, 1.2);
          p.idle.chatty = Math.max(p.idle.chatty, 0.9);
          setTimeout(() => { p.idle.chatty = p.seat.lad !== undefined ? 0.75 : rnd(0.15, 0.5); }, 4000);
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
      people,
    };
  }

  S.People = { load, populate, AVATARS, RESTS };
})();
