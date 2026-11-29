// Arena atmosphere: faint beams from the rig lamps in the haze,
// dust drifting in the light, and a little distance fog in the dark hall.
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});

  // additive "light in haze": brightest where the view crosses most of the volume
  function hazeMaterial(color, intensity, fade) {
    return new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(color) }, intensity: { value: intensity }, fade: { value: fade } },
      vertexShader: /* glsl */ `
        varying float vT;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vT = -position.y; // 0 at the lamp, 1 at the far end
          vec4 p = vec4(position, 1.0);
          vec3 n = normal;
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
            n = mat3(instanceMatrix) * n;
          #endif
          vec4 mv = modelViewMatrix * p;
          vN = normalize(normalMatrix * n);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform float intensity;
        uniform float fade;
        varying float vT;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float thick = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          float along = mix(1.0, pow(max(0.0, 1.0 - vT), 1.5), fade) * smoothstep(0.0, 0.06, vT);
          gl_FragColor = vec4(color * intensity * thick * along, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
  }

  function dustSprite() {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  }

  function build(scene, { rig = [] } = {}) {
    scene.fog = new THREE.FogExp2(0x0d0a0c, 0.028);

    // beams from the rig lamps
    if (rig.length) {
      const cone = new THREE.CylinderGeometry(0.1, 1, 1, 20, 1, true);
      cone.translate(0, -0.5, 0);
      const beams = new THREE.InstancedMesh(cone, hazeMaterial(0xffe6c4, 0.018, 1), rig.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const DOWN = new THREE.Vector3(0, -1, 0);
      rig.forEach((f, i) => {
        const len = 7.5;
        q.setFromUnitVectors(DOWN, f.dir);
        m.compose(f.pos, q, new THREE.Vector3(len * 0.07, len, len * 0.07));
        beams.setMatrixAt(i, m);
      });
      beams.renderOrder = 10;
      beams.frustumCulled = false;
      scene.add(beams);
    }

    // dust motes drifting in the table light
    const N = 900;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      seed[i * 3] = (Math.random() - 0.5) * 3.0;
      seed[i * 3 + 1] = 0.08 + Math.random() * 0.85;
      seed[i * 3 + 2] = (Math.random() - 0.5) * 1.1;
    }
    pos.set(seed);
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      size: 0.0045, map: dustSprite(), color: 0xfff2dc, transparent: true, opacity: 0.55,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    }));
    dust.frustumCulled = false;
    scene.add(dust);

    let t = 0;
    function update(dt) {
      t += dt;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        pos[k] = seed[k] + Math.sin(t * 0.11 + i * 1.7) * 0.06;
        pos[k + 1] = 0.06 + ((seed[k + 1] - 0.06 + t * 0.004 * (1 + (i % 5) * 0.2)) % 0.9);
        pos[k + 2] = seed[k + 2] + Math.cos(t * 0.09 + i * 2.3) * 0.05;
      }
      dustGeo.attributes.position.needsUpdate = true;
    }
    return { update };
  }

  S.Atmosphere = { build };
})();
