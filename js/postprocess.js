import * as THREE from 'three';

/**
 * Cinema-grade 3D Tilt-Shift Miniature Photography Post-Processing Pipeline:
 * 1. Multisampled Linear HDR Scene Capture (4x MSAA + 24-bit resolved DepthTexture)
 * 2. Miniature-Scale Contact SSAO (half-res depth-reconstructed SAO + bilateral depth blur)
 *    grounding the Game Boy, Grasshopper, and mossy stones tangibly into the turf
 * 3. Unified Linear Display Prep + Exact Three.js ACESFilmic for PBR Heroes + Signed Optical CoC
 * 4. Two-Pass Artifact-Free Vogel-Disc Optical Tilt-Shift Bokeh DOF (in true Linear light):
 *    - Keeps the entire Grasshopper & Game Boy tack-sharp (zero edge bleeding!)
 *    - Melts close foreground grass & distant BotW hills/oaks/mountains into creamy macro bokeh
 * 5. Final Full-Res Composite with delicate miniature photographic vibrance, soft lens vignette,
 *    exact Linear-to-sRGB encoding, and anti-banding dither.
 */
export function createTiltShiftPost(renderer, scene, camera) {
  const gl2 = renderer.capabilities.isWebGL2;
  const type = gl2 ? THREE.HalfFloatType : THREE.UnsignedByteType;

  // 1. Primary 4x MSAA Linear HDR Scene Render Target + 24-bit Resolved Depth Texture
  const depthTex = new THREE.DepthTexture(4, 4);
  depthTex.type = THREE.UnsignedIntType;

  const rtScene = new THREE.WebGLRenderTarget(4, 4, {
    type,
    samples: gl2 ? 4 : 0,
    depthTexture: depthTex,
  });
  rtScene.resolveDepthBuffer = true;

  // Auxiliary render targets (SSAO half-res, unified linear color+CoC full-res, 2-stage bokeh half-res)
  const rtAO = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  const rtAOBlur = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  const rtPrep = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false });
  const rtBokehA = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false });
  const rtBokehB = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: false });

  // Fullscreen quad harness
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const qScene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  qScene.add(quad);

  const VS = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `;

  const makeMat = (fs, uniforms) =>
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VS,
      fragmentShader: fs,
      depthTest: false,
      depthWrite: false,
    });

  const LIN_Z = /* glsl */ `
    uniform vec2 uNF;
    float linZ(float d) {
      return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x));
    }
  `;

  // =========================================================================
  // PASS 1: Miniature-Scale Contact SSAO (adapted from ssochi/land post.js)
  // =========================================================================
  const aoMat = makeMat(
    /* glsl */ `
    uniform sampler2D tDepth;
    uniform sampler2D tScene;
    uniform vec2 uTan;
    uniform vec2 uRes;
    uniform float uRadius;
    varying vec2 vUv;
    ${LIN_Z}

    vec3 viewPos(vec2 uv) {
      float z = linZ(texture2D(tDepth, uv).r);
      return vec3((uv * 2.0 - 1.0) * uTan * z, -z);
    }

    void main() {
      float d0 = texture2D(tDepth, vUv).r;
      float a0 = texture2D(tScene, vUv).a;
      // Skip sky (alpha ~0) and very distant horizon
      if (d0 >= 0.99998 || a0 < 0.12) {
        gl_FragColor = vec4(1.0);
        return;
      }

      vec2 px = 1.0 / uRes;
      vec2 q = 2.5 * px;
      vec3 P = viewPos(vUv);
      vec3 pr = viewPos(vUv + vec2(q.x, 0.0));
      vec3 pl = viewPos(vUv - vec2(q.x, 0.0));
      vec3 pu = viewPos(vUv + vec2(0.0, q.y));
      vec3 pd = viewPos(vUv - vec2(0.0, q.y));
      vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl;
      vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
      vec3 N = normalize(cross(dx, dy));

      float z = -P.z;
      float rpx = clamp(uRadius * uRes.y / (2.0 * uTan.y * z), 1.5, 64.0);
      float ang = 6.283185 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float occ = 0.0;

      for (int i = 0; i < 12; i++) {
        float t = (float(i) + 0.5) / 12.0;
        float a = ang + float(i) * 2.39996;
        vec2 uv = clamp(vUv + vec2(cos(a), sin(a)) * sqrt(t) * rpx * px, 0.001, 0.999);
        // Only solid surfaces (terrain/rocks/trees alpha 0.5, heroes alpha 1.0) cast AO; grass (0.25) skips casting
        if (texture2D(tScene, uv).a < 0.40) continue;
        vec3 v = viewPos(uv) - P;
        float vv = dot(v, v);
        occ += max(0.0, dot(v, N) - 0.014 * z - 0.012) / (vv + 0.018) * max(0.0, 1.0 - vv / (uRadius * uRadius));
      }

      float k = clamp(1.0 - occ * uRadius / 12.0 * 3.1, 0.0, 1.0);
      // Fade SSAO softly past the near miniature diorama stage
      k = mix(k, 1.0, smoothstep(14.0, 32.0, z));
      gl_FragColor = vec4(vec3(k), 1.0);
    }
    `,
    {
      tDepth: { value: depthTex },
      tScene: { value: rtScene.texture },
      uNF: { value: new THREE.Vector2(0.1, 900) },
      uTan: { value: new THREE.Vector2() },
      uRes: { value: new THREE.Vector2() },
      uRadius: { value: 0.52 },
    }
  );

  const aoBlurMat = makeMat(
    /* glsl */ `
    uniform sampler2D tSrc;
    uniform sampler2D tDepth;
    uniform vec2 uDir;
    varying vec2 vUv;
    ${LIN_Z}

    void main() {
      float z0 = linZ(texture2D(tDepth, vUv).r);
      float s = 0.0;
      float w = 0.0;
      for (int i = -4; i <= 4; i++) {
        vec2 uv = clamp(vUv + uDir * float(i), 0.001, 0.999);
        float z1 = linZ(texture2D(tDepth, uv).r);
        float wt = exp(-float(i * i) / 10.0) * exp(-abs(z1 - z0) / (0.035 * z0 + 0.04));
        s += texture2D(tSrc, uv).r * wt;
        w += wt;
      }
      gl_FragColor = vec4(vec3(s / max(w, 1e-4)), 1.0);
    }
    `,
    {
      tSrc: { value: null },
      tDepth: { value: depthTex },
      uNF: { value: new THREE.Vector2(0.1, 900) },
      uDir: { value: new THREE.Vector2() },
    }
  );

  // =========================================================================
  // PASS 2: Unified Linear Display Prep + Hero ACESFilmic + Optical CoC Pack
  // =========================================================================
  // Packs display-ready linear RGB in .rgb and signed Tilt-Shift CoC in .a:
  //   a = 0.50 -> Tack-sharp focal plane (Grasshopper + entire Game Boy)
  //   a < 0.50 -> Foreground macro blur (closer grass blades)
  //   a > 0.50 -> Background tilt-shift blur (hills, trees, mountains, clouds)
  const prepMat = makeMat(
    /* glsl */ `
    uniform sampler2D tScene;
    uniform sampler2D tDepth;
    uniform sampler2D tAO;
    uniform float uExposure;
    uniform float uFocusDist;
    uniform float uFocusOffset;
    uniform float uFocusNearPad;
    uniform float uFocusFarPad;
    uniform float uNearFalloff;
    uniform float uFarFalloff;
    uniform float uSkyBlur;
    uniform float uTiltEdgeBoost;
    uniform float uTiltCenterY;
    uniform float uHeroFocusLock;
    uniform float uDofEnabled;
    uniform float uAOStrength;
    varying vec2 vUv;
    ${LIN_Z}

    // Exact Three.js ACESFilmicToneMapping (Stephen Hill RRT+ODT fit)
    vec3 RRTAndODTFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }

    vec3 ACESFilmic(vec3 color) {
      const mat3 ACESInputMat = mat3(
        vec3(0.59719, 0.07600, 0.02840),
        vec3(0.35458, 0.90834, 0.13383),
        vec3(0.04823, 0.01566, 0.83777)
      );
      const mat3 ACESOutputMat = mat3(
        vec3(1.60475, -0.10208, -0.00327),
        vec3(-0.53108, 1.10813, -0.07276),
        vec3(-0.07367, -0.00605, 1.07602)
      );
      color *= uExposure / 0.6;
      color = ACESInputMat * color;
      color = RRTAndODTFit(color);
      color = ACESOutputMat * color;
      return clamp(color, 0.0, 1.0);
    }

    void main() {
      vec4 sc = texture2D(tScene, vUv);
      float rawD = texture2D(tDepth, vUv).r;
      float z = linZ(rawD);

      // Apply ACESFilmic smoothly to PBR hero pixels (alpha ~1.0) while scaling landscape subtly with relative exposure
      float heroW = smoothstep(0.56, 0.94, sc.a);
      float envExp = pow(max(uExposure / 1.06, 0.05), 1.45);
      vec3 col = mix(sc.rgb * envExp, ACESFilmic(sc.rgb), heroW);

      // Apply exquisite contact SSAO (tinted slightly cool-emerald so crevices feel rich, never muddy gray)
      if (sc.a > 0.12) {
        float ao = texture2D(tAO, vUv).r;
        float grassSoft = mix(0.68, 1.0, smoothstep(0.28, 0.48, sc.a));
        float aoAmt = uAOStrength * grassSoft;
        vec3 aoTint = mix(vec3(0.76, 0.86, 0.84), vec3(1.0), ao);
        col *= mix(vec3(1.0), ao * aoTint, aoAmt);
      }

      // Compute true 3D Optical Tilt-Shift Circle of Confusion (signed in [-1, +1])
      float effectiveFocus = max(1.2, uFocusDist + uFocusOffset);
      float focusNear = effectiveFocus - uFocusNearPad;
      float focusFar = effectiveFocus + uFocusFarPad;

      // Foreground macro defocus (grass blades approaching the bottom of the lens)
      float nearCoC = smoothstep(focusNear, max(0.4, focusNear - uNearFalloff), z);

      // Background tilt-shift defocus (ramps gracefully behind the Game Boy across rolling hills & trees)
      float farCoC = smoothstep(focusFar, focusFar + uFarFalloff, z);
      farCoC = mix(farCoC, 1.0, smoothstep(focusFar + uFarFalloff, focusFar + uFarFalloff * 4.0, z) * 0.45);
      if (rawD >= 0.99998 || sc.a < 0.12) {
        farCoC = uSkyBlur;
      }

      // Scheimpflug tilt-plane boost on non-hero foreground/background
      float tiltEdge = smoothstep(0.08, 0.52, abs(vUv.y - uTiltCenterY));
      nearCoC = clamp(nearCoC * (0.92 + uTiltEdgeBoost * tiltEdge), 0.0, 1.0);
      farCoC = clamp(farCoC * (0.86 + uTiltEdgeBoost * 0.78 * tiltEdge), 0.0, 1.0);

      // Hero safety lock: keep Game Boy & Grasshopper pixels tack-sharp
      float signedCoC = (farCoC - nearCoC) * uDofEnabled;
      signedCoC *= (1.0 - heroW * uHeroFocusLock);

      gl_FragColor = vec4(col, clamp(signedCoC * 0.5 + 0.5, 0.0, 1.0));
    }
    `,
    {
      tScene: { value: rtScene.texture },
      tDepth: { value: depthTex },
      tAO: { value: rtAO.texture },
      uNF: { value: new THREE.Vector2(0.1, 900) },
      uExposure: { value: 1.06 },
      uFocusDist: { value: 6.72 },
      uFocusOffset: { value: 0.0 },
      uFocusNearPad: { value: 1.05 },
      uFocusFarPad: { value: 1.15 },
      uNearFalloff: { value: 2.9 },
      uFarFalloff: { value: 11.5 },
      uSkyBlur: { value: 0.88 },
      uTiltEdgeBoost: { value: 0.32 },
      uTiltCenterY: { value: 0.46 },
      uHeroFocusLock: { value: 0.98 },
      uDofEnabled: { value: 1.0 },
      uAOStrength: { value: 0.62 },
    }
  );

  // =========================================================================
  // PASS 3A: Half-Res 24-Tap Vogel-Disc Optical Bokeh Gather (Linear Light!)
  // =========================================================================
  const bokehGatherMat = makeMat(
    /* glsl */ `
    uniform sampler2D tPrep;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform float uMaxRadius;
    uniform float uBokehHighlight;
    varying vec2 vUv;
    ${LIN_Z}

    void main() {
      vec4 center = texture2D(tPrep, vUv);
      float cCoC = center.a * 2.0 - 1.0; // -1 near .. 0 sharp .. +1 far
      float cAbs = abs(cCoC);
      float cZ = linZ(texture2D(tDepth, vUv).r);

      vec3 acc = center.rgb * 0.15;
      float wSum = 0.15;
      float nearSpread = max(0.0, -cCoC);

      float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283185;
      float searchR = uMaxRadius * max(cAbs, 0.38);

      for (int i = 0; i < 24; i++) {
        float fi = float(i);
        float r = sqrt((fi + 0.5) / 24.0);
        float a = fi * 2.3999632 + jitter;
        vec2 off = vec2(cos(a), sin(a)) * (r * searchR) * uTexel;
        vec2 suv = clamp(vUv + off, 0.001, 0.999);

        vec4 s = texture2D(tPrep, suv);
        float sCoC = s.a * 2.0 - 1.0;
        float sAbs = abs(sCoC);
        float sZ = linZ(texture2D(tDepth, suv).r);

        if (sCoC < -0.06) {
          nearSpread = max(nearSpread, (-sCoC) * (1.0 - r * 0.65));
        }

        float w = 0.0;
        if (sCoC < -0.04) {
          float discReach = (-sCoC) * uMaxRadius;
          w = smoothstep(discReach + 1.5, max(0.0, discReach - 1.5), r * searchR) * 1.15;
        } else if (cCoC > 0.02) {
          float behind = smoothstep(-0.35, 0.25, sZ - cZ);
          float sBg = smoothstep(0.04, 0.22, sCoC);
          float discReach = max(cAbs, sAbs) * uMaxRadius;
          w = max(behind, sBg) * smoothstep(0.02, 0.18, sAbs) * smoothstep(discReach + 1.5, max(0.0, discReach - 1.5), r * searchR);
        }

        // Optical macro bokeh highlight bloom in linear light
        float luma = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722));
        float bokehLift = 1.0 + pow(clamp(luma, 0.0, 1.5), 2.0) * uBokehHighlight;

        w *= bokehLift;
        acc += s.rgb * w;
        wSum += w;
      }

      vec3 outCol = acc / max(wSum, 1e-4);
      gl_FragColor = vec4(outCol, clamp(nearSpread, 0.0, 1.0));
    }
    `,
    {
      tPrep: { value: rtPrep.texture },
      tDepth: { value: depthTex },
      uNF: { value: new THREE.Vector2(0.1, 900) },
      uTexel: { value: new THREE.Vector2() },
      uMaxRadius: { value: 11.5 },
      uBokehHighlight: { value: 1.65 },
    }
  );

  // =========================================================================
  // PASS 3B: Half-Res Creamy Optical Tent/Disc Polish (removes any spiral grain)
  // =========================================================================
  const bokehPolishMat = makeMat(
    /* glsl */ `
    uniform sampler2D tBokeh;
    uniform sampler2D tPrep;
    uniform vec2 uTexel;
    varying vec2 vUv;

    void main() {
      float cCoC = abs(texture2D(tPrep, vUv).a * 2.0 - 1.0);
      vec4 sum = texture2D(tBokeh, vUv) * 0.24;
      float wSum = 0.24;
      float rad = mix(0.6, 2.15, cCoC);

      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.785398 + 0.3927;
        vec2 suv = clamp(vUv + vec2(cos(a), sin(a)) * rad * uTexel, 0.001, 0.999);
        float sCoC = abs(texture2D(tPrep, suv).a * 2.0 - 1.0);
        // Keep sharp edges clean by weighing neighbor polish by blurriness compatibility
        float w = 0.095 * smoothstep(0.0, 0.16, max(cCoC, sCoC));
        sum += texture2D(tBokeh, suv) * w;
        wSum += w;
      }
      gl_FragColor = sum / max(wSum, 1e-4);
    }
    `,
    {
      tBokeh: { value: rtBokehA.texture },
      tPrep: { value: rtPrep.texture },
      uTexel: { value: new THREE.Vector2() },
    }
  );

  // =========================================================================
  // PASS 4: Full-Res Tilt-Shift Composite + Miniature Polish + Linear->sRGB
  // =========================================================================
  const compositeMat = makeMat(
    /* glsl */ `
    uniform sampler2D tPrep;
    uniform sampler2D tBokeh;
    uniform float uSaturation;
    uniform float uContrast;
    uniform float uTemperature;
    uniform float uTint;
    uniform float uHighlightsWarm;
    uniform float uShadowsCool;
    uniform float uVignette;
    uniform float uDofEnabled;
    varying vec2 vUv;

    vec3 linearToSrgb(vec3 c) {
      c = max(c, 0.0);
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
      return mix(lo, hi, step(vec3(0.0031308), c));
    }

    void main() {
      vec4 sharp = texture2D(tPrep, vUv);
      vec4 bokeh = texture2D(tBokeh, vUv);

      float signedCoC = sharp.a * 2.0 - 1.0;
      float farBlur = smoothstep(0.03, 0.38, signedCoC);
      float nearBlur = smoothstep(0.04, 0.36, max(-signedCoC, bokeh.a * 0.82));
      float blurMix = clamp(max(farBlur, nearBlur), 0.0, 1.0) * uDofEnabled;

      // Blend tack-sharp hero plane seamlessly with creamy linear-light optical bokeh
      vec3 col = mix(sharp.rgb, bokeh.rgb, blurMix);

      // Convert unified linear result to crisp sRGB display space
      col = linearToSrgb(col);

      // 1. Overall contrast around perceptual mid-gray
      col = (col - 0.5) * uContrast + 0.5;

      // 2. White-balance temperature (cool <-> warm) & green-magenta tint
      col *= vec3(1.0 + uTemperature * 0.32 + uTint * 0.14, 1.0 - uTint * 0.22, 1.0 - uTemperature * 0.36 + uTint * 0.14);

      // 3. Miniature photographic saturation / vibrancy
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, uSaturation);

      // 4. Split-tone highlights (warm sunlight) & shadows (cool airy BotW shadow tint)
      vec3 coolMul = mix(vec3(1.0), vec3(0.985, 0.995, 1.018), uShadowsCool);
      vec3 warmMul = mix(vec3(1.0), vec3(1.018, 1.005, 0.982), uHighlightsWarm);
      col = mix(col * coolMul, col, smoothstep(0.08, 0.45, luma));
      col = mix(col, col * warmMul, smoothstep(0.65, 1.0, luma));

      // 5. Soft macro-lens corner vignette
      vec2 q = vUv - 0.5;
      col *= 1.0 - dot(q, q) * uVignette;

      // 6. Micro-dither to eliminate 8-bit sky gradient banding
      float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
      col = clamp(col + dither, 0.0, 1.0);

      gl_FragColor = vec4(col, 1.0);
    }
    `,
    {
      tPrep: { value: rtPrep.texture },
      tBokeh: { value: rtBokehB.texture },
      uSaturation: { value: 1.07 },
      uContrast: { value: 1.0 },
      uTemperature: { value: 0.0 },
      uTint: { value: 0.0 },
      uHighlightsWarm: { value: 1.0 },
      uShadowsCool: { value: 1.0 },
      uVignette: { value: 0.22 },
      uDofEnabled: { value: 1.0 },
    }
  );

  const size = new THREE.Vector2();
  let bokehRadiusScale = 1.0;

  function updateBokehRadius() {
    const hh = Math.max(2, rtBokehA.height);
    bokehGatherMat.uniforms.uMaxRadius.value = Math.max(0.5, (11.5 * hh) / 450) * bokehRadiusScale;
  }

  function resize() {
    renderer.getDrawingBufferSize(size);
    const w = Math.max(2, size.x);
    const h = Math.max(2, size.y);
    const hw = Math.max(2, w >> 1);
    const hh = Math.max(2, h >> 1);

    rtScene.setSize(w, h);
    rtPrep.setSize(w, h);
    rtAO.setSize(hw, hh);
    rtAOBlur.setSize(hw, hh);
    rtBokehA.setSize(hw, hh);
    rtBokehB.setSize(hw, hh);

    updateBokehRadius();
  }

  function runPass(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(qScene, qCam);
  }

  // Hero world midpoint right between the Grasshopper & Game Boy so both stay 100% locked in focus
  const heroFocusPoint = new THREE.Vector3(1.12, 1.25, 0.12);
  const camFwd = new THREE.Vector3();
  const toHero = new THREE.Vector3();

  function render() {
    // 1. Render main 3D scene into 4x MSAA Linear HDR + 24-bit Depth target
    const prevAutoClear = renderer.autoClear;
    renderer.setRenderTarget(rtScene);
    renderer.clear();
    renderer.render(scene, camera);

    // Compute exact view-space focus distance onto the Grasshopper + Game Boy hero stage
    camera.getWorldDirection(camFwd);
    toHero.copy(heroFocusPoint).sub(camera.position);
    const focusDist = Math.max(2.0, toHero.dot(camFwd));

    const tanHalfFov = Math.tan((camera.fov * Math.PI) / 360);
    const nfX = camera.near;
    const nfY = camera.far;

    // Disable Three.js shadow map updates & built-in tone mapping during fullscreen post passes
    const prevShadowEnabled = renderer.shadowMap.enabled;
    const prevTone = renderer.toneMapping;
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.NoToneMapping;

    // 2. Contact SSAO + bilateral depth blur
    aoMat.uniforms.uNF.value.set(nfX, nfY);
    aoMat.uniforms.uTan.value.set(tanHalfFov * camera.aspect, tanHalfFov);
    aoMat.uniforms.uRes.value.set(rtAO.width, rtAO.height);
    runPass(aoMat, rtAO);

    aoBlurMat.uniforms.uNF.value.set(nfX, nfY);
    aoBlurMat.uniforms.tSrc.value = rtAO.texture;
    aoBlurMat.uniforms.uDir.value.set(1 / rtAO.width, 0);
    runPass(aoBlurMat, rtAOBlur);

    aoBlurMat.uniforms.tSrc.value = rtAOBlur.texture;
    aoBlurMat.uniforms.uDir.value.set(0, 1 / rtAO.height);
    runPass(aoBlurMat, rtAO);

    // 3. Unified linear display prep + Hero ACESFilmic + optical CoC pack
    prepMat.uniforms.uNF.value.set(nfX, nfY);
    prepMat.uniforms.uFocusDist.value = focusDist;
    runPass(prepMat, rtPrep);

    // 4. Two-stage linear-light Vogel-disc Tilt-Shift Optical Bokeh DOF
    bokehGatherMat.uniforms.uNF.value.set(nfX, nfY);
    bokehGatherMat.uniforms.uTexel.value.set(1 / rtBokehA.width, 1 / rtBokehA.height);
    runPass(bokehGatherMat, rtBokehA);

    bokehPolishMat.uniforms.uTexel.value.set(1 / rtBokehB.width, 1 / rtBokehB.height);
    runPass(bokehPolishMat, rtBokehB);

    // 5. Full-res composite to screen
    runPass(compositeMat, null);

    // Restore renderer state
    renderer.shadowMap.enabled = prevShadowEnabled;
    renderer.toneMapping = prevTone;
    renderer.autoClear = prevAutoClear;
  }

  resize();
  return {
    resize,
    render,
    setOptions(opts) {
      if (opts.dofEnabled !== undefined) {
        const v = opts.dofEnabled ? 1.0 : 0.0;
        prepMat.uniforms.uDofEnabled.value = v;
        compositeMat.uniforms.uDofEnabled.value = v;
      }
      if (opts.bokehRadius !== undefined) {
        bokehRadiusScale = opts.bokehRadius;
        updateBokehRadius();
      }
      if (opts.focusOffset !== undefined) prepMat.uniforms.uFocusOffset.value = opts.focusOffset;
      if (opts.focusNearPad !== undefined) prepMat.uniforms.uFocusNearPad.value = opts.focusNearPad;
      if (opts.focusFarPad !== undefined) prepMat.uniforms.uFocusFarPad.value = opts.focusFarPad;
      if (opts.nearFalloff !== undefined) prepMat.uniforms.uNearFalloff.value = opts.nearFalloff;
      if (opts.farFalloff !== undefined) prepMat.uniforms.uFarFalloff.value = opts.farFalloff;
      if (opts.skyBlur !== undefined) prepMat.uniforms.uSkyBlur.value = opts.skyBlur;
      if (opts.tiltEdgeBoost !== undefined) prepMat.uniforms.uTiltEdgeBoost.value = opts.tiltEdgeBoost;
      if (opts.tiltCenterY !== undefined) prepMat.uniforms.uTiltCenterY.value = opts.tiltCenterY;
      if (opts.bokehHighlight !== undefined) bokehGatherMat.uniforms.uBokehHighlight.value = opts.bokehHighlight;
      if (opts.heroFocusLock !== undefined) prepMat.uniforms.uHeroFocusLock.value = opts.heroFocusLock;
      if (opts.aoStrength !== undefined) prepMat.uniforms.uAOStrength.value = opts.aoStrength;
      if (opts.aoRadius !== undefined) aoMat.uniforms.uRadius.value = opts.aoRadius;

      if (opts.exposure !== undefined) prepMat.uniforms.uExposure.value = opts.exposure;
      if (opts.saturation !== undefined) compositeMat.uniforms.uSaturation.value = opts.saturation;
      if (opts.contrast !== undefined) compositeMat.uniforms.uContrast.value = opts.contrast;
      if (opts.temperature !== undefined) compositeMat.uniforms.uTemperature.value = opts.temperature;
      if (opts.tint !== undefined) compositeMat.uniforms.uTint.value = opts.tint;
      if (opts.highlightsWarm !== undefined) compositeMat.uniforms.uHighlightsWarm.value = opts.highlightsWarm;
      if (opts.shadowsCool !== undefined) compositeMat.uniforms.uShadowsCool.value = opts.shadowsCool;
      if (opts.vignette !== undefined) compositeMat.uniforms.uVignette.value = opts.vignette;
    },
  };
}
