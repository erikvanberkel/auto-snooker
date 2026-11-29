// Broadcast-camera look: depth of field focused on the action, bloom on lights and
// highlights, then a lens/film finish (vignette, slight fringing, grade, grain).
(function () {
  const S = (globalThis.Snooker = globalThis.Snooker || {});

  const FinishShader = {
    uniforms: {
      tDiffuse: { value: null },
      time: { value: 0 },
      resolution: { value: null }, // set in create(): THREE is not loaded yet when this file runs
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float time;
      uniform vec2 resolution;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec2 d = vUv - 0.5;
        float r2 = dot(d, d);
        // a touch of lateral chromatic aberration towards the edges
        vec2 ca = d * r2 * 0.012;
        vec3 c = vec3(texture2D(tDiffuse, vUv + ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ca).b);
        // grade (linear light): cooler shadows, warmer highlights
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c *= mix(vec3(0.94, 1.0, 1.06), vec3(1.05, 1.0, 0.94), smoothstep(0.02, 0.5, l));
        // vignette
        c *= mix(1.0, 0.5, smoothstep(0.08, 0.45, r2));
        // film grain, strongest in the shadows
        float n = hash(vUv * resolution + fract(time * 7.13) * 100.0) - 0.5;
        c += n * 0.018 * (1.0 - smoothstep(0.0, 0.4, l));
        gl_FragColor = vec4(max(c, 0.0), 1.0);
      }`,
  };

  function create(renderer, scene, camera, addons) {
    const { EffectComposer, RenderPass, BokehPass, UnrealBloomPass, ShaderPass, OutputPass } = addons;
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bokeh = new BokehPass(scene, camera, { focus: 3, aperture: 0.00022, maxblur: 0.007 });
    composer.addPass(bokeh);
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.92);
    composer.addPass(bloom);
    const finish = new ShaderPass(FinishShader);
    finish.uniforms.resolution.value = new THREE.Vector2(1, 1);
    composer.addPass(finish);
    composer.addPass(new OutputPass());

    let focus = 3;
    let t = 0;
    return {
      enabled: true,
      setSize(w, h) {
        composer.setSize(w, h);
        finish.uniforms.resolution.value.set(w, h);
      },
      // keep the action sharp: focus eases towards `dist` (metres from the camera)
      setFocus(dist, dt) {
        focus += (dist - focus) * (1 - Math.exp(-dt * 4));
        bokeh.uniforms.focus.value = focus;
        // a wider camera gets a deeper field
        bokeh.uniforms.aperture.value = 0.00022 * Math.min(1.6, 2.6 / Math.max(1, focus));
      },
      render(dt) {
        t += dt;
        finish.uniforms.time.value = t;
        if (this.enabled) composer.render(dt);
        else renderer.render(scene, camera);
      },
    };
  }

  S.Post = { create };
})();
