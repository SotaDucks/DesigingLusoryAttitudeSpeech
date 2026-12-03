import * as THREE from 'three';
import {
  LAND_U,
  SHADOW_LAYER,
  createLandMaterial,
  getLeafAtlasTexture,
} from './land-core.js';

/**
 * Creates the Breath of the Wild-inspired sky dome with clear cerulean zenith,
 * luminous sky-mist horizon, warm solar bloom, and drifting sun-lit cumulus clouds.
 * Directly inspired by ssochi/land src/render/sky.js.
 */
function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(500, 48, 24);
  const skyMat = createLandMaterial(
    /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = position;
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = p.xyww;
    }
    `,
    /* glsl */ `
    varying vec3 vDir;
    float fbm5(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 5; i++) {
        v += a * vnoise(p);
        p = p * 2.07 + vec2(11.3, 3.9);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 d = normalize(vDir);
      float e = d.y;

      // Clear sky gradient: luminous sky-mist horizon smoothly rising to cerulean zenith
      vec3 col = mix(uFogColor, uZenith, pow(smoothstep(-0.02, 0.62, e), 0.75));
      // Subtle soft ground bounce below horizon (never visible past terrain, keeps PMREM clean)
      col = mix(col, mix(uFogColor, vec3(0.48, 0.64, 0.36), 0.55), smoothstep(0.01, -0.25, e));

      // Warm afternoon solar atmospheric scatter & soft sun disc
      float sd = max(dot(d, uSunDir), 0.0);
      col += uSunColor * (
        pow(sd, 4.0) * 0.14 * uGlare +
        pow(sd, 10.0) * 0.24 +
        pow(sd, 90.0) * 0.36
      );

      // Fair-weather drifting painterly cumulus clouds lit from the sun side
      if (e > 0.0) {
        vec2 uv = d.xz / (e + 0.095) * 1.48 + vec2(uTime * 0.013, uTime * 0.0045) * uCloudSpeed + vec2(1.8, -0.9);
        float detail = fbm5(uv * 2.1 + 4.0);
        float raw = fbm5(uv * 0.5) * 0.72 + detail * 0.28;
        float th = mix(0.66, 0.44, uCloudCover);
        float cov = smoothstep(th, th + 0.075, raw) * smoothstep(0.015, 0.15, e);

        // Directional self-shading toward the sun
        float toward = fbm5((uv + uSunDir.xz * 0.34) * 0.5) * 0.72 + detail * 0.28;
        float lit = smoothstep(0.20, 0.80, clamp(0.60 + (raw - toward) * 6.0, 0.0, 1.0));

        vec3 shade = mix(
          mix(uZenith, uFogColor, 0.62) * 0.87 + 0.10,
          uFogColor,
          smoothstep(0.26, 0.0, e) * 0.50
        );
        vec3 cc = mix(shade, mix(vec3(1.0), uSunColor, 0.26) * 0.99, lit);
        // Warm backlit silver lining along thin cloud edges near the sun
        cc += uSunColor * pow(sd, 8.0) * 0.44 * (1.0 - smoothstep(th, th + 0.25, raw));
        col = mix(col, cc, cov * 0.95);
      }

      col += uSunColor * smoothstep(0.9992, 0.9997, sd) * 0.85;
      // Linear light + alpha 0.0 marks sky for SSAO skip and full background tilt-shift bokeh
      gl_FragColor = vec4(srgbToLinear(botwGrade(col)), 0.0);
    }
    `,
    {},
    { side: THREE.BackSide, depthWrite: false, depthTest: true }
  );

  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.name = 'BotWSkyDome';
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Generates a cohesive outdoor blue-sky & sunlit meadow PMREM environment map
 * so the Game Boy's glass lens, buttons, and satin shell reflect crisp daylight.
 */
function createDioramaEnvironmentMap(renderer, sunDir) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Lightweight linear-compatible sky sphere for PMREM reflection capture
  const envSkyGeo = new THREE.SphereGeometry(40, 32, 16);
  const envSkyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 horizon = vec3(0.56, 0.74, 0.80);
        vec3 zenith = vec3(0.11, 0.29, 0.58);
        vec3 ground = vec3(0.16, 0.28, 0.11);
        vec3 col = mix(horizon, zenith, smoothstep(0.0, 0.65, max(h, 0.0)));
        col = mix(col, ground, smoothstep(0.02, -0.25, h));
        float sd = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0, 0.90, 0.68) * (pow(sd, 6.0) * 0.45 + pow(sd, 64.0) * 1.4);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(envSkyGeo, envSkyMat));

  const envRT = pmrem.fromScene(envScene, 0.04);
  envSkyGeo.dispose();
  envSkyMat.dispose();
  pmrem.dispose();
  return envRT.texture;
}

/**
 * Lightweight dedicated sun shadow pass (1024x1024 DepthTexture) for our custom
 * land-style terrain, GPU grass, and botanical props.
 * Renders all objects on SHADOW_LAYER (Game Boy, Grasshopper, rocks, trees).
 */
function createLandShadowPass(sunDir) {
  const SHADOW_SIZE = 1024;
  const SH_HALF = 17.5;

  const shadowRT = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE);
  shadowRT.depthTexture = new THREE.DepthTexture(SHADOW_SIZE, SHADOW_SIZE);
  shadowRT.depthTexture.type = THREE.UnsignedIntType;

  const lightCam = new THREE.OrthographicCamera(
    -SH_HALF,
    SH_HALF,
    SH_HALF,
    -SH_HALF,
    1,
    120
  );
  lightCam.layers.set(SHADOW_LAYER);

  // Depth override material supporting alpha-tested leaf cards & standard hero meshes
  const depthMat = new THREE.ShaderMaterial({
    uniforms: {
      uLeaf: { value: getLeafAtlasTexture() },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aUV;
      attribute float aCard;
      varying vec2 vUV;
      varying float vCard;
      void main() {
        vUV = aUV;
        vCard = aCard;
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uLeaf;
      varying vec2 vUV;
      varying float vCard;
      void main() {
        if (vCard > 0.5 && vCard < 1.5 && texture2D(uLeaf, vUV).a < 0.42) discard;
        gl_FragColor = vec4(1.0);
      }
    `,
    side: THREE.DoubleSide,
  });

  // Snap orthographic frustum around hero + near midground (Game Boy, Grasshopper, nearby trees/rocks)
  const center = new THREE.Vector3(1.2, 0.6, -4.5);
  const up = new THREE.Vector3(0, 1, 0);
  const zero = new THREE.Vector3(0, 0, 0);
  const negDir = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();

  function updateLightDirection(dir) {
    negDir.copy(dir).negate();
    rotMat.lookAt(zero, negDir, up);
    lightCam.position.copy(center).addScaledVector(dir, 52);
    lightCam.quaternion.setFromRotationMatrix(rotMat);
    lightCam.updateMatrixWorld();
    lightCam.updateProjectionMatrix();
    LAND_U.uShadowMatrix.value.multiplyMatrices(
      lightCam.projectionMatrix,
      lightCam.matrixWorldInverse
    );
  }

  LAND_U.uShadowMap.value = shadowRT.depthTexture;
  LAND_U.uShadowTexel.value = 1 / SHADOW_SIZE;
  updateLightDirection(sunDir);

  return {
    updateLightDirection,
    render(renderer, scene) {
      const prevTarget = renderer.getRenderTarget();
      const prevShadowEnabled = renderer.shadowMap.enabled;
      const prevOverride = scene.overrideMaterial;

      LAND_U.uShadowOn.value = 0;
      renderer.shadowMap.enabled = false;
      scene.overrideMaterial = depthMat;
      renderer.setRenderTarget(shadowRT);
      renderer.clear();
      renderer.render(scene, lightCam);

      scene.overrideMaterial = prevOverride;
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.enabled = prevShadowEnabled;
      LAND_U.uShadowOn.value = 1;
    },
  };
}

/**
 * Sets up the entire sunlit BotW-inspired sky, drifting cumulus clouds, crisp daylight lighting,
 * PMREM outdoor reflections, and dedicated shadow map pass.
 * (No floating particles or cheap additive beam planes.)
 */
export function createAtmosphere(scene, renderer) {
  // Warm slanting sun from upper back-right, shared across PBR lights and land shaders
  const sunDirection = LAND_U.uSunDir.value.clone().normalize();
  const sunPosition = sunDirection.clone().multiplyScalar(11.5);

  // Clear built-in linear fog (custom shaders handle BotW height fog + blue aerial perspective)
  scene.fog = null;

  // 1. BotW sky dome with drifting cumulus clouds + matching PMREM reflection environment
  const skyDome = createSkyDome();
  scene.add(skyDome);

  const envMap = createDioramaEnvironmentMap(renderer, sunDirection);
  scene.environment = envMap;
  if ('environmentIntensity' in scene) {
    scene.environmentIntensity = 0.52;
  }

  // 2. Key Directional Sun (crisp warm daylight + soft shadows for Game Boy & Grasshopper PBR)
  const keySun = new THREE.DirectionalLight('#fff2d2', 2.48);
  keySun.position.copy(sunPosition);
  keySun.target.position.set(1.1, 0.7, 0.0);
  keySun.castShadow = true;
  keySun.shadow.mapSize.set(2048, 2048);
  keySun.shadow.camera.near = 1.5;
  keySun.shadow.camera.far = 24.0;
  const d = 4.6;
  keySun.shadow.camera.left = -d;
  keySun.shadow.camera.right = d;
  keySun.shadow.camera.top = d;
  keySun.shadow.camera.bottom = -d;
  keySun.shadow.bias = -0.0005;
  keySun.shadow.normalBias = 0.024;
  keySun.shadow.radius = 3.0;
  scene.add(keySun);
  scene.add(keySun.target);

  // 3. Hemisphere Light (clear BotW cerulean sky + vibrant meadow bounce)
  const hemiLight = new THREE.HemisphereLight('#c4e3f6', '#6b9448', 1.28);
  hemiLight.position.set(0, 14, 0);
  scene.add(hemiLight);

  // 4. Warm Back-Rim Kicker Light (keeps Game Boy & Grasshopper silhouette crisp against the sky)
  const rimLight = new THREE.DirectionalLight('#ffdb94', 0.98);
  rimLight.position.set(3.4, 4.0, -6.2);
  rimLight.target.position.set(1.1, 1.0, 0.2);
  scene.add(rimLight);
  scene.add(rimLight.target);

  // 5. Crisp Front-Left Sky Fill (keeps Grasshopper eyes & Game Boy front inviting and readable)
  const fillLight = new THREE.DirectionalLight('#e3f2fa', 0.58);
  fillLight.position.set(-5.2, 3.6, 5.4);
  fillLight.target.position.set(1.2, 0.9, 0.0);
  scene.add(fillLight);
  scene.add(fillLight.target);

  // 6. Dedicated shadow map pass for terrain, GPU grass & stylized foliage
  const shadowPass = createLandShadowPass(sunDirection);

  // Live setters for the hidden tuning panel
  function setSunAngles(elevDeg, azimDeg) {
    const elev = THREE.MathUtils.degToRad(elevDeg);
    const azim = THREE.MathUtils.degToRad(azimDeg);
    const ce = Math.cos(elev);
    sunDirection.set(ce * Math.sin(azim), Math.sin(elev), -ce * Math.cos(azim)).normalize();
    LAND_U.uSunDir.value.copy(sunDirection);
    keySun.position.copy(sunDirection).multiplyScalar(11.5);
    rimLight.position.set(
      sunDirection.x * 6.5,
      Math.max(2.2, sunDirection.y * 7.2),
      sunDirection.z * 9.5
    );
    shadowPass.updateLightDirection(sunDirection);
  }

  function setSunAppearance(hexColor, intensityScale) {
    const h = parseInt(hexColor.replace('#', ''), 16);
    const r = ((h >> 16) & 255) / 255;
    const g = ((h >> 8) & 255) / 255;
    const b = (h & 255) / 255;
    // Slight sunlit energy boost in BotW shader matching default [1.08, 1.01, 0.87]
    LAND_U.uSunColor.value.set(r * 1.08 * intensityScale, g * 1.06 * intensityScale, b * 1.05 * intensityScale);
    keySun.color.set(hexColor);
    keySun.intensity = 2.48 * intensityScale;
    rimLight.intensity = 0.98 * intensityScale;
  }

  function setSkyColors(zenithHex, horizonHex) {
    const parse = (hex) => {
      const h = parseInt(hex.replace('#', ''), 16);
      return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
    };
    const [zr, zg, zb] = parse(zenithHex);
    const [hr, hg, hb] = parse(horizonHex);
    LAND_U.uZenith.value.set(zr, zg, zb);
    LAND_U.uFogColor.value.set(hr, hg, hb);
    // Keep sky ambient light harmoniously derived from zenith + horizon
    LAND_U.uSkyAmb.value.set(
      (zr * 0.45 + hr * 0.55) * 0.68,
      (zg * 0.45 + hg * 0.55) * 0.68,
      (zb * 0.45 + hb * 0.55) * 0.72
    );
    hemiLight.color.set(horizonHex).lerp(new THREE.Color(zenithHex), 0.35);
    const stageEl = document.getElementById('presentation-stage');
    if (stageEl) {
      stageEl.style.backgroundColor = horizonHex;
    } else {
      document.body.style.backgroundColor = horizonHex;
    }
  }

  return {
    sunDirection,
    setSunAngles,
    setSunAppearance,
    setSkyColors,
    update(elapsedTime, camera) {
      LAND_U.uTime.value = elapsedTime;
      if (camera) {
        skyDome.position.copy(camera.position);
      }
    },
    renderShadows(targetScene) {
      shadowPass.render(renderer, targetScene);
    },
    onResize() {},
  };
}
