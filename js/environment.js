import * as THREE from 'three';
import {
  GRASS_TONE_GLSL,
  LAND_PAL,
  createLandMaterial,
} from './land-core.js';
import { createLandProps } from './land-props.js';
import {
  HERO_LAYOUT,
  getTerrainHeight,
  smoothstep,
} from './utils.js';

/**
 * Breath of the Wild-inspired stylized open-world environment adapted from ssochi/land:
 * - Two-tier sculpted terrain (near high-res hero meadow + wide rolling hills & distant eroded mountains)
 *   using GPU-baked painted sward + triplanar rock cliff strata + shared grassTone + sky-blue aerial fog
 * - 4-level world-anchored GPU lattice grass (rank-based smooth distance LOD, terrain-blended normals,
 *   rolling wind-gust bright bands, real Game Boy/Grasshopper cast shadows, and subtle cursor parting)
 * - Stylized BotW oaks, pine groves, bushes, rounded mossy rocks, and delicate meadow wildflowers
 */

// Bounds of the baked 512x512 grass field DataTexture covering the hero meadow & near rolling hills
const FIELD_N = 512;
const FIELD_MIN_X = -34;
const FIELD_MIN_Z = -56;
const FIELD_SIZE = 68; // x in [-34, +34], z in [-56, +12]
const FIELD_STEP = FIELD_SIZE / (FIELD_N - 1);

const MEADOW_CIRCLE_GLSL = /* glsl */ `
uniform vec4 uMeadowCircle; // ellipse center and radii in world XZ
uniform float uMeadowCircleAmount;
uniform vec4 uInnerMeadowCircle;
uniform vec2 uInnerMeadowAxis;
uniform float uInnerMeadowCircleAmount;

mat2 innerMeadowRotation() {
  return mat2(uInnerMeadowAxis, vec2(-uInnerMeadowAxis.y, uInnerMeadowAxis.x));
}

float ellipsePress(vec2 q, vec2 radii) {
  float radial = length(q / radii);
  float edge = sin(dot(q, vec2(3.1, 2.3))) * 0.014
             + sin(dot(q, vec2(7.4, -4.1))) * 0.009;
  return 1.0 - smoothstep(0.0365, 0.059, abs(radial - 1.0 + edge));
}

vec2 pressedGrassAt(vec2 xz) {
  float outer = uMeadowCircleAmount > 0.0
    ? ellipsePress(xz - uMeadowCircle.xy, uMeadowCircle.zw) * uMeadowCircleAmount : 0.0;
  float inner = uInnerMeadowCircleAmount > 0.0
    ? ellipsePress((xz - uInnerMeadowCircle.xy) * innerMeadowRotation(), uInnerMeadowCircle.zw) * uInnerMeadowCircleAmount : 0.0;
  return vec2(outer, inner);
}
`;

/**
 * Computes baked contact ambient occlusion around the Game Boy, Grasshopper, and key midground oaks
 * so objects sit softly grounded in the meadow.
 */
function computeContactOcclusion(x, z) {
  const gbX = HERO_LAYOUT.gameboyPos.x;
  const gbZ = HERO_LAYOUT.gameboyPos.z;
  const ghX = HERO_LAYOUT.grasshopperPos.x;
  const ghZ = HERO_LAYOUT.grasshopperPos.z;

  const dGb = Math.hypot((x - gbX) * 0.85, (z - gbZ) * 1.25);
  const occGb = 0.62 * Math.exp(-dGb * dGb * 1.85);

  const dGh = Math.hypot(x - ghX, z - ghZ);
  const occGh = 0.45 * Math.exp(-dGh * dGh * 2.6);

  // Soft canopy shade under the two closest midground oaks
  const dOak1 = Math.hypot(x - 18.5, z + 27.5);
  const occOak1 = 0.48 * Math.exp(-(dOak1 * dOak1) / 14.0);

  return Math.min(1.0, Math.max(occGb, occGh, occOak1));
}

/**
 * Evaluates grass density (0..1) and target blade height at (x, z),
 * keeping the Game Boy casing, front button deck, grasshopper footing, and camera lens clear.
 */
function sampleGrassRules(x, z) {
  const gbX = HERO_LAYOUT.gameboyPos.x;
  const gbZ = HERO_LAYOUT.gameboyPos.z;
  const ghX = HERO_LAYOUT.grasshopperPos.x;
  const ghZ = HERO_LAYOUT.grasshopperPos.z;

  // Transform into Game Boy's local horizontal footprint
  const relGbX = x - gbX;
  const relGbZ = z - gbZ;
  const cosY = Math.cos(-HERO_LAYOUT.gameboyYaw);
  const sinY = Math.sin(-HERO_LAYOUT.gameboyYaw);
  const localGbX = relGbX * cosY - relGbZ * sinY;
  const localGbZ = relGbX * sinY + relGbZ * cosY;

  let density = 1.0;

  // Exclude blades strictly inside the Game Boy plastic casing footprint
  if (Math.abs(localGbX) < 0.86 && Math.abs(localGbZ) < 0.29) {
    return { density: 0.0, height: 0.0 };
  }

  // Keep immediate front control deck (SELECT / START / speaker grille) neatly clear
  if (Math.abs(localGbX) < 0.96 && localGbZ >= 0.22 && localGbZ < 1.12) {
    const clearX = smoothstep(0.96, 0.72, Math.abs(localGbX));
    const clearZ = smoothstep(1.12, 0.48, localGbZ);
    density *= 1.0 - 0.82 * clearX * clearZ;
  }

  // Keep immediate stance directly beneath the grasshopper's feet crisp & uncluttered
  const dGh = Math.hypot(x - ghX, z - ghZ);
  if (dGh < 0.72) {
    density *= 0.22 + 0.78 * smoothstep(0.28, 0.72, dGh);
  }

  // Soften right in front of the camera lens so no giant close-up blade blocks the view
  const dCam = Math.hypot((x + 0.55) * 0.7, z - 5.9);
  density *= smoothstep(0.85, 2.35, dCam);

  // Fade grass smoothly near the outer edges of the baked field texture
  const edgeX = smoothstep(FIELD_MIN_X, FIELD_MIN_X + 3.0, x) * smoothstep(FIELD_MIN_X + FIELD_SIZE, FIELD_MIN_X + FIELD_SIZE - 3.0, x);
  const edgeZ = smoothstep(FIELD_MIN_Z, FIELD_MIN_Z + 4.0, z) * smoothstep(FIELD_MIN_Z + FIELD_SIZE, FIELD_MIN_Z + FIELD_SIZE - 2.0, z);
  density *= edgeX * edgeZ;

  // Exquisite miniature-diorama meadow turf height:
  // Plush, finely scaled velvety grass (0.20~0.34 near hero) so the Grasshopper's legs & Game Boy deck
  // sit cleanly grounded in lush miniature turf, swelling softly across the rolling hills behind.
  const dHeroCenter = Math.hypot(x - 1.15, z - 0.1);
  const collarBoost = Math.exp(-Math.pow((dHeroCenter - 1.85) / 1.35, 2)) * 0.06;
  const leftCalm = 1.0 - 0.18 * smoothstep(-0.3, -4.5, x) * smoothstep(-5.0, 2.5, z);
  const midGrow = smoothstep(-3.0, -14.0, z) * 0.13;

  let height = (0.24 + collarBoost + midGrow) * leftCalm;

  // Keep grass extra neat & velvety directly under the grasshopper's feet and Game Boy front deck
  if (dGh < 1.05) {
    height *= 0.42 + 0.58 * smoothstep(0.36, 1.05, dGh);
  }
  if (Math.abs(localGbX) < 1.12 && localGbZ > 0.15 && localGbZ < 1.35) {
    height *= 0.44 + 0.56 * smoothstep(0.34, 1.35, localGbZ);
  }

  // Cozy slightly fuller miniature tufts tucking right behind/beside the Game Boy base
  if (Math.abs(localGbX) > 0.78 && Math.abs(localGbX) < 1.4 && localGbZ > -0.85 && localGbZ < 0.42) {
    height *= 1.16;
  }

  return { density, height };
}

/**
 * Builds the shared BotW stylized terrain material (adapted from ssochi/land src/render/terrain-mesh.js).
 */
function createTerrainMaterial(textures, circleUniforms) {
  return createLandMaterial(
    /* glsl */ `
    attribute float aCover;
    attribute float aOcc;
    attribute float aHide;
    varying vec3 vWP;
    varying vec3 vN;
    varying float vCover;
    varying float vOcc;

    void main() {
      vec3 p = position;
      p.y -= aHide * 5.0;
      vec4 w = modelMatrix * vec4(p, 1.0);
      vWP = w.xyz;
      vN = normalize(mat3(modelMatrix) * normal);
      vCover = aCover;
      vOcc = aOcc;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
    `,
    /* glsl */ `
    uniform vec3 uRoot, uMid, uTipA, uTipB, uRockTint;
    uniform sampler2D uSwardA, uSwardN, uRockA, uRockN;
    varying vec3 vWP;
    varying vec3 vN;
    varying float vCover;
    varying float vOcc;
    ${GRASS_TONE_GLSL}
    ${MEADOW_CIRCLE_GLSL}

    float triN(vec3 p, vec3 w) {
      return vnoise(p.zy) * w.x + vnoise(p.xz) * w.y + vnoise(p.xy) * w.z;
    }
    vec4 triT(sampler2D t, vec3 p, vec3 w, float s) {
      return texture2D(t, p.zy * s) * w.x + texture2D(t, p.xz * s) * w.y + texture2D(t, p.xy * s) * w.z;
    }
    vec3 triNormal(sampler2D t, vec3 p, vec3 n, vec3 w, float s, float k, out float cav) {
      vec4 ax = texture2D(t, p.zy * s);
      vec4 ay = texture2D(t, p.xz * s);
      vec4 az = texture2D(t, p.xy * s);
      vec3 tx = ax.xyz * 2.0 - 1.0;
      vec3 ty = ay.xyz * 2.0 - 1.0;
      vec3 tz = az.xyz * 2.0 - 1.0;
      tx.xy *= k; ty.xy *= k; tz.xy *= k;
      tx = vec3(tx.xy + n.zy, abs(tx.z) * n.x);
      ty = vec3(ty.xy + n.xz, abs(ty.z) * n.y);
      tz = vec3(tz.xy + n.xy, abs(tz.z) * n.z);
      cav = ax.w * w.x + ay.w * w.y + az.w * w.z;
      return normalize(tx.zyx * w.x + ty.xzy * w.y + tz.xyz * w.z);
    }

    void main() {
      vec3 Ng = normalize(vN);
      vec3 N = Ng;
      float slope = 1.0 - Ng.y;
      vec3 tw = pow(abs(Ng), vec3(4.0));
      tw /= max(tw.x + tw.y + tw.z, 1e-4);

      float dist = length(vWP - cameraPosition);
      float near = 1.0 - smoothstep(80.0, 320.0, dist);
      float px = length(fwidth(vWP.xz));
      vec3 g1 = vnoiseD(vWP.xz * 0.14);
      vec3 g2 = vnoiseD(vWP.xz * 0.42 + 5.0);
      vec3 g3 = vnoiseD(vWP.xz * 1.05 + 3.7);
      float tuftK = 1.0 - smoothstep(0.16, 0.65, px);
      N = normalize(N - vec3(g1.y + g2.y * 0.45, 0.0, g1.z + g2.z * 0.45) * 0.042 * near - vec3(g3.y, 0.0, g3.z) * 0.055 * tuftK * (1.0 - slope));

      float n1 = vnoise(vWP.xz * 0.07);
      float alt = vWP.y;

      // Shared meadow colour so blade-covered foreground and blade-less rolling hills are ONE seamless carpet
      vec3 gMid, gTip;
      grassTone(vWP.xz, gMid, gTip);
      float clump = mix(0.5, grassClump(vWP.xz), tuftK);
      float tuft = mix(0.5, vnoise(vWP.xz * 0.28 + 9.0), 1.0 - smoothstep(1.2, 4.0, px));
      float mottle = 0.80 + 0.26 * clump + 0.12 * tuft + 0.10 * fbm(vWP.xz * 0.032 + 4.0);

      // Painted sward strokes at two scales, softened in toon mode for clean painterly breadth
      vec4 sw1 = texture2D(uSwardA, vWP.xz / 1.5);
      vec4 sw2 = texture2D(uSwardA, vWP.xz / 5.4 + 0.37);
      float swB = mix(sw1.r, sw2.r, 0.4) / 0.8;
      float swT = mix(sw1.g, sw2.g, 0.4);
      float swK = 1.0 - 0.55 * uToon;

      vec3 meadow = mix(gMid, gTip, clamp(0.24 + swT * 0.52 * swK, 0.0, 1.0)) * 0.87 * mottle * mix(1.0, swB, 0.52 * swK);
      // Warm sun-kissed upland grasses and cooler alpine slopes on high mountain flanks
      meadow = mix(meadow, vec3(0.58, 0.64, 0.36), smoothstep(10.0, 26.0, alt + n1 * 6.0) * 0.36);
      meadow = mix(meadow, vec3(0.39, 0.53, 0.34), smoothstep(20.0, 38.0, alt) * 0.45);

      // Slightly deeper shaded velvety moss-sward beneath dense grass blades up close
      vec3 sward = mix(gMid, gTip, 0.16 + swT * 0.22 * swK) * 0.82 * mottle * mix(1.0, swB, 0.34 * swK);
      vec3 base = mix(meadow, sward, clamp(vCover, 0.0, 1.0) * (1.0 - smoothstep(4.0, 24.0, dist)) * 0.90);
      vec2 bands = pressedGrassAt(vWP.xz);
      float pressed = max(bands.x, bands.y);
      vec3 straw = vec3(0.63, 0.60, 0.31) * mix(0.82, 1.16, swT) * mix(0.86, 1.08, swB);
      base = mix(base, straw, pressed * 0.9);

      float cavS;
      vec3 Ns = triNormal(uSwardN, vWP, N, vec3(0.0, 1.0, 0.0), 1.0 / 1.5, 0.22, cavS);
      N = normalize(mix(N, Ns, (1.0 - slope) * tuftK * swK * 0.65));

      // Fractured alpine rock strata on steep distant mountain faces
      float rockAmt = smoothstep(0.22, 0.44, slope + (n1 - 0.5) * 0.12) * smoothstep(26.0, 75.0, dist);
      float alpine = smoothstep(16.0, 34.0, alt + (n1 - 0.5) * 10.0) * smoothstep(60.0, 125.0, dist);
      rockAmt = max(rockAmt, alpine * 0.62);

      if (rockAmt > 0.01) {
        float c1, c2;
        vec3 rn1 = triNormal(uRockN, vWP, Ng, tw, 1.0 / 7.5, 0.75, c1);
        vec3 rn2 = triNormal(uRockN, vWP + 11.0, Ng, tw, 1.0 / 28.0, 1.4, c2);
        vec3 Nrock = normalize(rn1 + rn2 - Ng);
        vec3 rAlb = triT(uRockA, vWP, tw, 1.0 / 7.5).rgb * 0.5 + triT(uRockA, vWP + 11.0, tw, 1.0 / 28.0).rgb * 0.5;
        vec3 tint = mix(vec3(0.86, 0.82, 0.78), vec3(0.98, 0.94, 0.88), triN(vWP * 0.035 + 4.0, tw));
        tint = mix(tint, vec3(0.76, 0.80, 0.84), smoothstep(0.52, 0.75, triN(vWP * 0.015 + 8.0, tw)) * 0.48);
        vec3 rock = rAlb * tint * uRockTint;
        // Soft lichen/moss clinging to upper rock shelves
        rock = mix(rock, vec3(0.42, 0.50, 0.34), smoothstep(0.54, 0.80, triN(vWP * 0.07 + 2.0, tw)) * smoothstep(0.32, 0.78, Nrock.y) * 0.55);
        rock *= mix(0.74 + 0.10 * uToon, 1.04, c1) * mix(0.52 + 0.16 * uToon, 1.08, c2);
        base = mix(base, rock, rockAmt);
        N = normalize(mix(N, Nrock, rockAmt));
      }

      vec3 c = lighting(base, N, vWP, 0.30) * (1.0 - vOcc * 0.28);
      // Soft wind-wave sheen on distant grassy hills beyond the blade range
      float farGust = gustAt(vWP.xz) * uWind * smoothstep(14.0, 42.0, dist) * (1.0 - rockAmt);
      c += vec3(0.11, 0.13, 0.06) * farGust * gShadow;

      // Output linear light + alpha 0.5 (landscape surface: participates in SSAO & tilt-shift DOF)
      gl_FragColor = vec4(srgbToLinear(botwGrade(applyFog(c, vWP))), 0.5);
    }
    `,
    {
      uRoot: { value: LAND_PAL.root },
      uMid: { value: LAND_PAL.mid },
      uTipA: { value: LAND_PAL.tipA },
      uTipB: { value: LAND_PAL.tipB },
      uRockTint: { value: LAND_PAL.rockTint },
      uSwardA: { value: textures.sward.albedo },
      uSwardN: { value: textures.sward.normal },
      uRockA: { value: textures.rock.albedo },
      uRockN: { value: textures.rock.normal },
      ...circleUniforms,
    }
  );
}

/**
 * Builds a sculpted terrain grid mesh over [minX..maxX] x [minZ..maxZ].
 */
function buildTerrainGrid({ minX, maxX, minZ, maxZ, segX, segZ, material, hideInner = null, name }) {
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate((minX + maxX) * 0.5, 0, (minZ + maxZ) * 0.5);

  const pos = geo.attributes.position;
  const cover = new Float32Array(pos.count);
  const occ = new Float32Array(pos.count);
  const hide = new Float32Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getTerrainHeight(x, z));

    const rule = sampleGrassRules(x, z);
    cover[i] = rule.density;
    occ[i] = computeContactOcclusion(x, z);

    if (hideInner) {
      const margin = 3.2;
      const inside =
        x > hideInner.minX + margin &&
        x < hideInner.maxX - margin &&
        z > hideInner.minZ + margin &&
        z < hideInner.maxZ - margin;
      hide[i] = inside ? 1 : 0;
    }
  }

  geo.setAttribute('aCover', new THREE.BufferAttribute(cover, 1));
  geo.setAttribute('aOcc', new THREE.BufferAttribute(occ, 1));
  geo.setAttribute('aHide', new THREE.BufferAttribute(hide, 1));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  return mesh;
}

/**
 * Builds both the high-resolution near meadow terrain and the sweeping far hills + mountain range.
 */
function createTerrainMeshes(textures, circleUniforms) {
  const group = new THREE.Group();
  group.name = 'BotWTerrain';

  const detailMat = createTerrainMaterial(textures, circleUniforms);
  const farMat = detailMat.clone();
  farMat.uniforms = detailMat.uniforms;
  farMat.polygonOffset = true;
  farMat.polygonOffsetFactor = 2;
  farMat.polygonOffsetUnits = 2;

  const detailBounds = { minX: -34, maxX: 34, minZ: -56, maxZ: 14 };
  const detailMesh = buildTerrainGrid({
    ...detailBounds,
    segX: 168,
    segZ: 180,
    material: detailMat,
    name: 'DetailMeadowTerrain',
  });
  group.add(detailMesh);

  const farMesh = buildTerrainGrid({
    minX: -280,
    maxX: 300,
    minZ: -380,
    maxZ: 48,
    segX: 210,
    segZ: 185,
    material: farMat,
    hideInner: detailBounds,
    name: 'FarHillsAndMountains',
  });
  group.add(farMesh);

  return group;
}

// =====================================================================
// Multi-LOD GPU Meadow Grass (ported from ssochi/land src/render/grass.js)
// =====================================================================

function createCurvedBladeGeometry(segs) {
  const pos = [];
  const idx = [];
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const half = 0.5 * Math.pow(1 - t, 0.72);
    pos.push(-half, t, 0, half, t, 0);
  }
  pos.push(0, 1, 0);
  for (let i = 0; i < segs - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const l = (segs - 1) * 2;
  idx.push(l, l + 1, l + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/**
 * Bakes terrain height, grass density, blade height, and occlusion into a 512x512 RGBA Float DataTexture,
 * plus an 8-unit coarse summary grid for tile frustum culling.
 */
function bakeGrassField() {
  const data = new Float32Array(FIELD_N * FIELD_N * 4);
  const SUM = 4;
  const SN = Math.ceil(FIELD_SIZE / SUM);
  const dmax = new Float32Array(SN * SN);
  const hmin = new Float32Array(SN * SN).fill(1e9);
  const hmax = new Float32Array(SN * SN).fill(-1e9);

  for (let j = 0; j < FIELD_N; j++) {
    const z = FIELD_MIN_Z + j * FIELD_STEP;
    const sj = Math.min(SN - 1, Math.floor((j * FIELD_STEP) / SUM));
    for (let i = 0; i < FIELD_N; i++) {
      const x = FIELD_MIN_X + i * FIELD_STEP;
      const si = Math.min(SN - 1, Math.floor((i * FIELD_STEP) / SUM));

      const y = getTerrainHeight(x, z);
      const { density, height } = sampleGrassRules(x, z);
      const occ = computeContactOcclusion(x, z);

      const k = (j * FIELD_N + i) * 4;
      data[k] = y;
      data[k + 1] = density;
      data[k + 2] = height;
      data[k + 3] = occ;

      const c = sj * SN + si;
      if (density > dmax[c]) dmax[c] = density;
      if (y < hmin[c]) hmin[c] = y;
      if (y + height * 1.6 > hmax[c]) hmax[c] = y + height * 1.6;
    }
  }

  const tex = new THREE.DataTexture(data, FIELD_N, FIELD_N, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  return { tex, summary: { SUM, SN, dmax, hmin, hmax } };
}

function createGpuGrass(circleUniforms) {
  const LEVELS = 4;
  const N = 152; // cells per side per LOD level (divisible by TILES = 4 -> 38x38 per tile)
  const TILES = 4;
  const TN = N / TILES;
  const S0 = 0.078; // ultra-plush velvety miniature turf density near foreground & hero
  const D0 = (N * S0) / 4; // 2.964 units full density, smooth (D0/d)^2 thinning beyond
  const FAR = D0 * Math.pow(2, LEVELS); // ~47.4 units continuous grass carpet into rolling hills
  const SEGS = [5, 4, 3, 2];

  const { tex: fieldTex, summary } = bakeGrassField();
  const pushUniform = new THREE.Vector4(0, -999, 0, 0);
  const pushUniformA = new THREE.Vector4(0, -999, 0, 0);
  const pushUniformB = new THREE.Vector4(0, -999, 0, 0);

  const makeLevelMat = (level) =>
    createLandMaterial(
      /* glsl */ `
      attribute vec2 iCell;
      uniform sampler2D tField;
      uniform vec4 uFieldMinStep; // x: minX, y: minZ, z: step, w: N
      uniform vec4 uLod;          // x: cellSize, y: rankMin, z: rankMax, w: level
      uniform vec3 uRange;        // x: D0, y: farFadeStart, z: farFadeEnd
      uniform vec4 uPush;         // xz: pointer world pos, w: push strength
      uniform vec4 uPushA;        // xz: carrier grasshopper L world pos, w: parting strength
      uniform vec4 uPushB;        // xz: carrier grasshopper R world pos, w: parting strength
      uniform vec3 uMid, uTipA, uTipB;

      varying float vT;
      varying vec3 vWP;
      varying vec3 vN;
      varying float vRand;
      varying float vGust;
      varying float vOcc;
      varying float vPressed;

      ${GRASS_TONE_GLSL}
      ${MEADOW_CIRCLE_GLSL}

      vec4 hash42(vec2 p) {
        vec4 p4 = fract(p.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099));
        p4 += dot(p4, p4.wzxy + 33.33);
        return fract((p4.xxyz + p4.yzzw) * p4.zywx);
      }

      vec4 tap(vec2 ij) {
        return texture2D(tField, (ij + 0.5) / uFieldMinStep.w);
      }

      void main() {
        vec2 cell = floor(modelMatrix[3].xz / uLod.x + 0.5) + iCell;
        vec4 h1 = hash42(cell + uLod.w * 37.31);
        vec4 h2 = hash42(cell.yx * 1.731 + uLod.w * 11.7 + 71.3);
        vec2 xz = (cell + h1.xy) * uLod.x;

        vec2 f = (xz - uFieldMinStep.xy) / uFieldMinStep.z;
        vec2 i0 = floor(f);
        vec2 t = f - i0;
        if (i0.x < 0.0 || i0.y < 0.0 || i0.x > uFieldMinStep.w - 2.0 || i0.y > uFieldMinStep.w - 2.0) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }

        // Manual bilinear sample of Float DataTexture (height, density, bladeHeight, occlusion)
        vec4 a = tap(i0);
        vec4 b = tap(i0 + vec2(1.0, 0.0));
        vec4 c = tap(i0 + vec2(0.0, 1.0));
        vec4 d = tap(i0 + vec2(1.0, 1.0));
        vec4 F = mix(mix(a, b, t.x), mix(c, d, t.x), t.y);

        vec3 gN = normalize(vec3(
          -mix(b.x - a.x, d.x - c.x, t.y),
          uFieldMinStep.z,
          -mix(c.x - a.x, d.x - b.x, t.x)
        ));

        vec3 root = vec3(xz.x, F.x - 0.025, xz.y);
        float dist = length(cameraPosition - root);
        float keep = min(1.0, (uRange.x * uRange.x) / max(dist * dist, 1e-4));
        float rank = mix(uLod.y, uLod.z, h1.z);
        float vis = clamp((keep - rank) / max(rank * 0.42, 1e-4), 0.0, 1.0)
                  * clamp((F.y * uGrassDensityScale - h1.w) / 0.05, 0.0, 1.0)
                  * (1.0 - smoothstep(uRange.y, uRange.z, dist));

        if (vis < 0.02) {
          gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
          return;
        }

        float widen = min(inversesqrt(keep), 13.0);
        float clump = mix(0.5, grassClump(xz), uGrassClumpAmt);
        // Natural plush miniature tuft variation + soft shortening at far distance
        float h = F.z * uGrassHeightScale * (0.58 + 0.72 * clump + h2.y * 0.28) * (0.28 + 0.72 * vis) * mix(1.0, 0.65, smoothstep(2.0, 10.5, widen));
        float ang = h2.x * 6.2831;
        // Fine, delicate silky blades up close; proportionally widened far away for seamless velvety carpet
        float w = 0.0175 * uGrassWidthScale * (0.78 + 0.44 * h2.z) * widen * vis;
        float rnd = h2.w;
        float tt0 = position.y;

        vec3 side = vec3(cos(ang), 0.0, sin(ang));
        vec3 face = vec3(-side.z, 0.0, side.x);

        float gust = gustAt(xz);
        float flutter = sin(uTime * (1.85 + uWind * 2.8) + rnd * 6.2831 + dot(xz, vec2(0.85, 0.65))) * 0.5 + 0.5;
        float bend = uWind * (0.16 + gust * 1.05) + flutter * 0.065 * (0.35 + uWind);

        // Subtle interactive cursor grass parting + dynamic carrier grasshopper foot parting
        vec2 toP = xz - uPush.xz;
        float pd = length(toP);
        float push = (1.0 - smoothstep(0.15, 1.35, pd)) * uPush.w;

        vec2 toA = xz - uPushA.xz;
        float da = length(toA);
        float pushA = (1.0 - smoothstep(0.10, 0.85, da)) * uPushA.w;
        float flatA = (1.0 - smoothstep(0.12, 0.62, da)) * uPushA.w;

        vec2 toB = xz - uPushB.xz;
        float db = length(toB);
        float pushB = (1.0 - smoothstep(0.10, 0.85, db)) * uPushB.w;
        float flatB = (1.0 - smoothstep(0.12, 0.62, db)) * uPushB.w;

        // Gently part & trample blades right beneath the running/standing carrier grasshoppers
        h *= 1.0 - min(1.0, max(flatA, flatB)) * 0.56;

        vec2 dir =
          uWindDir * bend +
          face.xz * (0.14 + rnd * 0.34) +
          (toP / max(pd, 0.001)) * push * 1.35 +
          (toA / max(da, 0.001)) * pushA * 1.45 +
          (toB / max(db, 0.001)) * pushB * 1.45;
        float amt = length(dir);
        float tt = tt0 * tt0;

        vec3 p = side * position.x * w;
        p.y = tt0 * h;
        p.xz += dir * tt * h;
        p.y -= h * tt * min(amt * amt * 0.34, 0.58);

        // Lay the blades along the ellipse so the marking reads as pressed grass.
        vec2 bands = pressedGrassAt(xz);
        float pressed = max(bands.x, bands.y);
        if (pressed > 0.0) {
          bool inner = bands.y > bands.x;
          vec4 ring = inner ? uInnerMeadowCircle : uMeadowCircle;
          mat2 turn = inner ? innerMeadowRotation() : mat2(1.0);
          vec2 radial = ((xz - ring.xy) * turn) / (ring.zw * ring.zw);
          vec2 tangent = turn * normalize(vec2(-radial.y, radial.x));
          p.xz += tangent * (tt * h * pressed * 1.18);
          p.y = mix(p.y, tt0 * h * 0.14, pressed);
        }

        vec3 world = root + p;
        if (dot(face, cameraPosition - world) < 0.0) face = -face;

        // THE BotW SECRET (from ssochi/land): blend 92% toward terrain normal so blades read as a velvety painterly carpet!
        vN = normalize(mix(face, gN, 0.92));
        vT = tt0;
        vRand = rnd;
        vGust = gust * uWind * (1.0 - pressed * 0.9);
        vWP = world;
        vOcc = F.w;
        vPressed = pressed;

        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
      `,
      /* glsl */ `
      uniform vec3 uRoot, uMid, uTipA, uTipB;
      varying float vT;
      varying vec3 vWP;
      varying vec3 vN;
      varying float vRand;
      varying float vGust;
      varying float vOcc;
      varying float vPressed;
      ${GRASS_TONE_GLSL}

      void main() {
        vec3 midc, tip;
        grassTone(vWP.xz, midc, tip);

        // Gentle base-to-tip gradient so overlapping blades never create harsh zebra stripes
        vec3 body = mix(midc, tip, 0.32);
        vec3 col = mix(mix(uRoot, body, 0.76), body, smoothstep(0.0, 0.35, vT));
        col = mix(col, mix(body, tip, 0.76), smoothstep(0.60, 1.0, vT)) * (0.96 + vRand * 0.08);
        vec3 straw = vec3(0.68, 0.64, 0.34) * (0.79 + 0.17 * vT + 0.19 * vRand);
        col = mix(col, straw, vPressed);

        vec3 lit = lighting(col, normalize(vN), vWP, 0.20) * mix(0.87, 1.0, smoothstep(0.0, 0.48, vT));
        lit *= 1.0 - vOcc * 0.30;

        // Thin blades in shadow pass skylight (keeps Game Boy & Grasshopper shadows luminous emerald-teal)
        lit += col * uSkyAmb * 0.35 * (1.0 - gShadow) * (0.4 + 0.6 * vT);

        // Warm backlit translucency along blade tips toward the afternoon sun
        vec3 V = normalize(vWP - cameraPosition);
        lit += uSunColor * mix(tip, vec3(0.76, 0.90, 0.36), 0.35) * pow(max(dot(V, uSunDir), 0.0), 1.6) * vT * (0.45 + 0.55 * (1.0 - uSunDir.y)) * gShadow * uGrassBacklight;

        // Iconic BotW wind-gust bright wave bands sweeping across the meadow
        lit += vec3(0.21, 0.23, 0.12) * vGust * smoothstep(0.45, 1.0, vT) * gShadow * uGrassGustGlow;

        // Output linear light + alpha 0.25 (marks grass: receives soft SSAO without casting noisy blade AO)
        gl_FragColor = vec4(srgbToLinear(botwGrade(applyFog(lit, vWP))), 0.25);
      }
      `,
      {
        uRoot: { value: LAND_PAL.root },
        uMid: { value: LAND_PAL.mid },
        uTipA: { value: LAND_PAL.tipA },
        uTipB: { value: LAND_PAL.tipB },
        uPush: { value: pushUniform },
        uPushA: { value: pushUniformA },
        uPushB: { value: pushUniformB },
        ...circleUniforms,
        tField: { value: fieldTex },
        uFieldMinStep: { value: new THREE.Vector4(FIELD_MIN_X, FIELD_MIN_Z, FIELD_STEP, FIELD_N) },
        uLod: {
          value: new THREE.Vector4(
            S0 * Math.pow(2, level),
            level === LEVELS - 1 ? 0 : Math.pow(4, -(level + 1)),
            Math.pow(4, -level),
            level
          ),
        },
        uRange: { value: new THREE.Vector3(D0, FAR * 0.72, FAR * 0.94) },
      },
      { side: THREE.DoubleSide }
    );

  const group = new THREE.Group();
  group.name = 'BotWGpuGrass';

  const cells = new Float32Array(TN * TN * 2);
  for (let j = 0; j < TN; j++) {
    for (let i = 0; i < TN; i++) {
      cells.set([i, j], (j * TN + i) * 2);
    }
  }
  const iCell = new THREE.InstancedBufferAttribute(cells, 2);

  const levels = [];
  for (let k = 0; k < LEVELS; k++) {
    const blade = createCurvedBladeGeometry(SEGS[k]);
    const material = makeLevelMat(k);
    const tiles = [];
    for (let t = 0; t < TILES * TILES; t++) {
      const g = new THREE.InstancedBufferGeometry();
      g.index = blade.index;
      g.setAttribute('position', blade.attributes.position);
      g.setAttribute('iCell', iCell);
      g.instanceCount = TN * TN;
      g.boundingSphere = new THREE.Sphere();
      const m = new THREE.Mesh(g, material);
      m.matrixAutoUpdate = false;
      group.add(m);
      tiles.push(m);
    }
    levels.push({ size: S0 * Math.pow(2, k), tiles, ox: NaN, oz: NaN });
  }

  function placeTile(m, x0, z0, s) {
    const { SUM, SN, dmax, hmin, hmax } = summary;
    const a = Math.max(0, Math.floor((x0 - FIELD_MIN_X) / SUM));
    const b = Math.min(SN - 1, Math.floor((x0 + s - FIELD_MIN_X) / SUM));
    const c = Math.max(0, Math.floor((z0 - FIELD_MIN_Z) / SUM));
    const d = Math.min(SN - 1, Math.floor((z0 + s - FIELD_MIN_Z) / SUM));
    if (b < 0 || a >= SN || d < 0 || c >= SN) {
      m.visible = false;
      return;
    }
    let dm = 0;
    let lo = 1e9;
    let hi = -1e9;
    for (let j = c; j <= d; j++) {
      for (let i = a; i <= b; i++) {
        const q = j * SN + i;
        if (dmax[q] > 0) {
          if (dmax[q] > dm) dm = dmax[q];
          if (hmin[q] < lo) lo = hmin[q];
          if (hmax[q] > hi) hi = hmax[q];
        }
      }
    }
    m.visible = dm > 0;
    if (!m.visible) return;
    m.matrix.makeTranslation(x0, 0, z0);
    m.matrixWorld.copy(m.matrix);
    m.geometry.boundingSphere.center.set(s * 0.5, (lo + hi) * 0.5, s * 0.5);
    m.geometry.boundingSphere.radius = Math.SQRT1_2 * s + (hi - lo) * 0.5 + 1.5;
  }

  function update(camera) {
    const p = camera.position;
    for (const L of levels) {
      const ox = (Math.floor(p.x / L.size) - N / 2) * L.size;
      const oz = (Math.floor(p.z / L.size) - N / 2) * L.size;
      if (ox === L.ox && oz === L.oz) continue;
      L.ox = ox;
      L.oz = oz;
      const ts = TN * L.size;
      for (let t = 0; t < L.tiles.length; t++) {
        placeTile(L.tiles[t], ox + (t % TILES) * ts, oz + Math.floor(t / TILES) * ts, ts);
      }
    }
  }

  return { group, update, pushUniform, pushUniformA, pushUniformB };
}

/**
 * Main entry point creating the complete BotW-inspired meadow, rolling hills,
 * distant eroded mountains, GPU grass, trees, rocks, and wildflowers.
 */
export function createEnvironment(textures, outerCircle, innerCircle) {
  const root = new THREE.Group();
  root.name = 'DioramaEnvironment';
  const circleUniforms = {
    uMeadowCircle: { value: new THREE.Vector4(outerCircle.x, outerCircle.z, outerCircle.radiusX, outerCircle.radiusZ) },
    uMeadowCircleAmount: { value: 0 },
    uInnerMeadowCircle: { value: new THREE.Vector4(innerCircle.x, innerCircle.z, innerCircle.radiusX, innerCircle.radiusZ) },
    uInnerMeadowAxis: { value: new THREE.Vector2(Math.cos(innerCircle.angle), Math.sin(innerCircle.angle)) },
    uInnerMeadowCircleAmount: { value: 0 },
  };

  const terrain = createTerrainMeshes(textures, circleUniforms);
  root.add(terrain);

  const grass = createGpuGrass(circleUniforms);
  root.add(grass.group);

  const props = createLandProps(textures);
  root.add(props.group);

  return {
    group: root,
    pushUniform: grass.pushUniform,
    pushUniformA: grass.pushUniformA,
    pushUniformB: grass.pushUniformB,
    setGrassCircleAmount(amount) {
      circleUniforms.uMeadowCircleAmount.value = amount;
    },
    setInnerGrassCircleAmount(amount) {
      circleUniforms.uInnerMeadowCircleAmount.value = amount;
    },
    setTreesVisible(visible) {
      props.setTreesVisible(visible);
    },
    setRocksVisible(visible) {
      props.setRocksVisible(visible);
    },
    update(elapsedTime, camera) {
      if (camera) {
        grass.update(camera);
      }
    },
  };
}
