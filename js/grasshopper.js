import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import {
  copyPropTransform,
  createIdentityPropTransform,
  dampPropTransform,
  markPropGroup,
  normalizePropTransform,
  propTransformToQuat,
} from './prop-transforms.js';
import { damp, getTerrainHeight } from './utils.js';

/**
 * Splits a non-indexed or indexed BufferGeometry into connected polygon islands
 * by welding vertices within spatial tolerance.
 * For `grasshopper.fbx`, this cleanly isolates all 18 anatomical parts:
 * head, eyes, pupils, antennae (L/R), thorax, abdomen, wings, front/mid/hind legs (L/R)!
 */
function splitGeometryIntoIslands(geometry) {
  const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const posAttr = nonIndexed.attributes.position;
  const normAttr = nonIndexed.attributes.normal;
  const uvAttr = nonIndexed.attributes.uv;

  const vertCount = posAttr.count;
  const triCount = Math.floor(vertCount / 3);

  // Weld spatially identical vertices into canonical integer IDs
  const spatialMap = new Map();
  const weldedId = new Int32Array(vertCount);
  let nextWeldId = 0;

  for (let i = 0; i < vertCount; i++) {
    const x = Math.round(posAttr.getX(i) * 2000);
    const y = Math.round(posAttr.getY(i) * 2000);
    const z = Math.round(posAttr.getZ(i) * 2000);
    const key = `${x},${y},${z}`;
    let id = spatialMap.get(key);
    if (id === undefined) {
      id = nextWeldId++;
      spatialMap.set(key, id);
    }
    weldedId[i] = id;
  }

  // Union-Find over welded vertex IDs across triangles
  const parent = new Int32Array(nextWeldId);
  for (let i = 0; i < nextWeldId; i++) parent[i] = i;

  function find(a) {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  }
  function union(a, b) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  }

  for (let t = 0; t < triCount; t++) {
    const a = weldedId[t * 3];
    const b = weldedId[t * 3 + 1];
    const c = weldedId[t * 3 + 2];
    union(a, b);
    union(b, c);
  }

  // Group triangle indices by island root
  const islandTris = new Map();
  for (let t = 0; t < triCount; t++) {
    const root = find(weldedId[t * 3]);
    let list = islandTris.get(root);
    if (!list) {
      list = [];
      islandTris.set(root, list);
    }
    list.push(t);
  }

  // Convert each island into its own BufferGeometry with computed bounding box & centroid
  const islands = [];
  for (const tris of islandTris.values()) {
    const nVerts = tris.length * 3;
    const pArr = new Float32Array(nVerts * 3);
    const nArr = normAttr ? new Float32Array(nVerts * 3) : null;
    const uArr = uvAttr ? new Float32Array(nVerts * 2) : null;

    const box = new THREE.Box3();
    const centroid = new THREE.Vector3();
    const tmp = new THREE.Vector3();

    for (let i = 0; i < tris.length; i++) {
      const t = tris[i];
      for (let k = 0; k < 3; k++) {
        const srcIdx = t * 3 + k;
        const dstIdx = i * 3 + k;

        const vx = posAttr.getX(srcIdx);
        const vy = posAttr.getY(srcIdx);
        const vz = posAttr.getZ(srcIdx);
        pArr[dstIdx * 3] = vx;
        pArr[dstIdx * 3 + 1] = vy;
        pArr[dstIdx * 3 + 2] = vz;

        tmp.set(vx, vy, vz);
        box.expandByPoint(tmp);
        centroid.add(tmp);

        if (nArr) {
          nArr[dstIdx * 3] = normAttr.getX(srcIdx);
          nArr[dstIdx * 3 + 1] = normAttr.getY(srcIdx);
          nArr[dstIdx * 3 + 2] = normAttr.getZ(srcIdx);
        }
        if (uArr) {
          uArr[dstIdx * 2] = uvAttr.getX(srcIdx);
          uArr[dstIdx * 2 + 1] = uvAttr.getY(srcIdx);
        }
      }
    }

    centroid.divideScalar(nVerts);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    if (nArr) {
      geo.setAttribute('normal', new THREE.BufferAttribute(nArr, 3));
    } else {
      geo.computeVertexNormals();
    }
    if (uArr) {
      geo.setAttribute('uv', new THREE.BufferAttribute(uArr, 2));
    }

    islands.push({ geometry: geo, box, centroid, triCount: tris.length });
  }

  return islands;
}

/**
 * Classifies each connected mesh island in normalized canonical space:
 *   X: Left(+X) / Right(-X) in [-0.112, +0.112]
 *   Y: Up in [0.0, +0.222]
 *   Z: Forward(Head +Z) / Back(Tail -Z) in [-0.213, +0.203]
 */
function classifyIsland(island) {
  const { centroid: c, box } = island;
  const maxY = box.max.y;
  const minY = box.min.y;

  // Antennae reach highest above head (maxY > 0.19, Z > 0.14)
  if (maxY > 0.195 && c.z > 0.13) {
    return c.x >= 0 ? 'antennaL' : 'antennaR';
  }
  // Head & all eye layers sit in front (Z > 0.125)
  if (c.z > 0.12) {
    return 'headPart';
  }
  // Limbs sit off-center (|c.x| > 0.045) and reach down to ground (minY < 0.025)
  if (Math.abs(c.x) > 0.045 && minY < 0.03) {
    if (c.z > 0.045) return c.x >= 0 ? 'frontLegL' : 'frontLegR';
    if (c.z > -0.045) return c.x >= 0 ? 'midLegL' : 'midLegR';
    return c.x >= 0 ? 'hindLegL' : 'hindLegR';
  }
  // Core body segments (thorax, wings, abdomen)
  return 'bodyPart';
}

/**
 * Creates a stylized matte-satin PBR material using the 8x8 Grasshopper_BaseColor.png
 * palette with crisp NearestFilter (zero color bleed!) plus a warm afternoon Rim Light shader.
 */
function createGrasshopperMaterial(texture, sunDirection) {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.68,
    metalness: 0.03,
  });

  const rimUniforms = {
    uSunDir: { value: sunDirection },
    uRimColor: { value: new THREE.Color('#ffe29c') },
  };

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = rimUniforms.uSunDir;
    shader.uniforms.uRimColor = rimUniforms.uRimColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorldNormalRim;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vWorldNormalRim = normalize(mat3(modelMatrix) * objectNormal);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir;
        uniform vec3 uRimColor;
        varying vec3 vWorldNormalRim;
        `
      )
      .replace(
        '#include <dithering_fragment>',
        `
        // Warm afternoon backlit Rim Light hugging the stylized grasshopper silhouette
        vec3 nView = normalize(vNormal);
        vec3 vDir = normalize(vViewPosition);
        float fresnel = pow(1.0 - clamp(dot(nView, vDir), 0.0, 1.0), 2.35);
        float sunMask = smoothstep(-0.35, 0.85, dot(normalize(vWorldNormalRim), uSunDir));
        float upWarm = smoothstep(-0.2, 0.75, normalize(vWorldNormalRim).y) * 0.28;
        gl_FragColor.rgb += uRimColor * fresnel * (0.22 + 0.58 * sunMask + upWarm) * 0.65;
        #include <dithering_fragment>
        `
      );
  };

  return mat;
}

// Canonical anatomical joint pivots for the normalized 0.4154-unit grasshopper rig
const RIG_JOINTS = {
  body: new THREE.Vector3(0, 0.075, -0.055),
  head: new THREE.Vector3(0, 0.102, 0.112),
  antennaL: new THREE.Vector3(0.0215, 0.134, 0.164),
  antennaR: new THREE.Vector3(-0.0215, 0.134, 0.164),
  frontLegL: new THREE.Vector3(0.03, 0.076, 0.066),
  frontLegR: new THREE.Vector3(-0.03, 0.076, 0.066),
  midLegL: new THREE.Vector3(0.036, 0.086, -0.008),
  midLegR: new THREE.Vector3(-0.036, 0.086, -0.008),
  hindLegL: new THREE.Vector3(0.034, 0.068, -0.075),
  hindLegR: new THREE.Vector3(-0.034, 0.068, -0.075),
};

const PART_TO_JOINT_KEY = {
  headPart: 'head',
  antennaL: 'antennaL',
  antennaR: 'antennaR',
  frontLegL: 'frontLegL',
  frontLegR: 'frontLegR',
  midLegL: 'midLegL',
  midLegR: 'midLegR',
  hindLegL: 'hindLegL',
  hindLegR: 'hindLegR',
  bodyPart: 'body',
};

/**
 * Loads `grasshopper.fbx` and `Grasshopper_BaseColor.png` once, splits the mesh
 * into 18 pre-centered anatomical islands, and creates the shared rim-lit material
 * so multiple articulated grasshoppers can share GPU geometry & material effortlessly.
 */
export async function loadGrasshopperAssets(sunDirection) {
  const fbxLoader = new FBXLoader();
  const texLoader = new THREE.TextureLoader();

  const [fbxRoot, paletteTex] = await Promise.all([
    fbxLoader.loadAsync('./assets/grasshopper/grasshopper.fbx'),
    texLoader.loadAsync('./assets/grasshopper/Grasshopper_BaseColor.png'),
  ]);

  // Locate the mesh inside the FBX scene graph
  let sourceMesh = null;
  fbxRoot.traverse((child) => {
    if (child.isMesh && !sourceMesh) {
      sourceMesh = child;
    }
  });
  if (!sourceMesh) {
    throw new Error('Could not find grasshopper mesh inside grasshopper.fbx');
  }

  // Clone raw geometry & transform cleanly from Blender Z-up (-Y head) to Three.js Y-up (+Z head)
  const rawGeo = sourceMesh.geometry.clone();
  rawGeo.rotateX(-Math.PI / 2);
  rawGeo.computeBoundingBox();

  // Auto-normalize scale so total Z length is strictly 0.4154 canonical units (handles any FBX UnitScaleFactor)
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawGeo.boundingBox.getSize(rawSize);
  rawGeo.boundingBox.getCenter(rawCenter);

  const canonicalLength = 0.4154;
  const normScale = canonicalLength / Math.max(rawSize.z, 1e-4);
  rawGeo.translate(-rawCenter.x, -rawGeo.boundingBox.min.y, -rawCenter.z + 0.005);
  rawGeo.scale(normScale, normScale, normScale);
  rawGeo.computeBoundingBox();

  const material = createGrasshopperMaterial(paletteTex, sunDirection);
  const islands = splitGeometryIntoIslands(rawGeo);

  // Pre-translate each island geometry into its own anatomical pivot space once
  const parts = islands.map((island) => {
    const part = classifyIsland(island);
    const jointKey = PART_TO_JOINT_KEY[part] || 'body';
    const origin = RIG_JOINTS[jointKey];
    const geo = island.geometry;
    geo.translate(-origin.x, -origin.y, -origin.z);
    return { part, jointKey, geometry: geo };
  });

  return { parts, material, joints: RIG_JOINTS };
}

/**
 * Instantiates a fresh articulated 18-part grasshopper rig sharing the pre-parsed
 * geometries and rim-lit material from `loadGrasshopperAssets`.
 */
export function createGrasshopperRig(assets, namePrefix = 'Grasshopper') {
  const rigRoot = new THREE.Group();
  rigRoot.name = `${namePrefix}RigRoot`;

  const stancePivot = new THREE.Group();
  stancePivot.name = `${namePrefix}StancePivot`;
  rigRoot.add(stancePivot);

  const bodyOrigin = assets.joints.body;
  const bodyPivot = new THREE.Group();
  bodyPivot.name = `${namePrefix}BodyPivot`;
  bodyPivot.position.copy(bodyOrigin);
  stancePivot.add(bodyPivot);

  function makeSubPivot(parent, parentWorldOrigin, jointPos, name) {
    const p = new THREE.Group();
    p.name = `${namePrefix}_${name}`;
    p.position.copy(jointPos).sub(parentWorldOrigin);
    parent.add(p);
    return { group: p, origin: jointPos.clone() };
  }

  const headPivot = makeSubPivot(bodyPivot, bodyOrigin, assets.joints.head, 'HeadPivot');
  const antennaLPivot = makeSubPivot(headPivot.group, assets.joints.head, assets.joints.antennaL, 'AntennaLPivot');
  const antennaRPivot = makeSubPivot(headPivot.group, assets.joints.head, assets.joints.antennaR, 'AntennaRPivot');
  const frontLegLPivot = makeSubPivot(bodyPivot, bodyOrigin, assets.joints.frontLegL, 'FrontLegLPivot');
  const frontLegRPivot = makeSubPivot(bodyPivot, bodyOrigin, assets.joints.frontLegR, 'FrontLegRPivot');
  const midLegLPivot = makeSubPivot(bodyPivot, bodyOrigin, assets.joints.midLegL, 'MidLegLPivot');
  const midLegRPivot = makeSubPivot(bodyPivot, bodyOrigin, assets.joints.midLegR, 'MidLegRPivot');
  const hindLegLPivot = makeSubPivot(bodyPivot, bodyOrigin, assets.joints.hindLegL, 'HindLegLPivot');
  const hindLegRPivot = makeSubPivot(bodyPivot, bodyOrigin, assets.joints.hindLegR, 'HindLegRPivot');

  const pivotByKey = {
    body: bodyPivot,
    head: headPivot.group,
    antennaL: antennaLPivot.group,
    antennaR: antennaRPivot.group,
    frontLegL: frontLegLPivot.group,
    frontLegR: frontLegRPivot.group,
    midLegL: midLegLPivot.group,
    midLegR: midLegRPivot.group,
    hindLegL: hindLegLPivot.group,
    hindLegR: hindLegRPivot.group,
  };

  for (const item of assets.parts) {
    const mesh = new THREE.Mesh(item.geometry, assets.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `${namePrefix}_${item.part === 'bodyPart' ? 'body' : item.part}`;
    pivotByKey[item.jointKey].add(mesh);
  }

  return {
    rigRoot,
    stancePivot,
    bodyPivot,
    bodyOrigin,
    headPivot,
    antennaLPivot,
    antennaRPivot,
    frontLegLPivot,
    frontLegRPivot,
    midLegLPivot,
    midLegRPivot,
    hindLegLPivot,
    hindLegRPivot,
  };
}

/**
 * Loads `assets/grasshopper/grasshopper.fbx`, segments it into an articulated rig,
 * poses it upright at ~55% of the Game Boy's height playing the console, and drives
 * breathing, curious head glances, trembling antennae, and random 2.5-4s button taps.
 */
export async function loadGrasshopper(gameboy, sunDirection, existingAssets = null) {
  const assets = existingAssets ?? (await loadGrasshopperAssets(sunDirection));
  const rig = createGrasshopperRig(assets, 'Grasshopper');
  const {
    rigRoot,
    stancePivot,
    bodyPivot,
    bodyOrigin,
    headPivot,
    antennaLPivot,
    antennaRPivot,
    frontLegLPivot,
    frontLegRPivot,
    midLegLPivot,
    midLegRPivot,
    hindLegLPivot,
    hindLegRPivot,
  } = rig;

  // --- Base Playing/Leaning Pose (Upright curious posture facing the Game Boy!) ---
  const basePose = {
    bodyPitch: -0.76, // ~44 deg upright attentive lean toward the Game Boy!
    headPitch: 0.36, // gazing curiously upward right into the glowing LCD screen!
    headYaw: 0.08, // subtle expressive glance
    headRoll: -0.04,
    hindPitch: 0.7, // counter-rotate hind jumping legs so feet plant cleanly on moss
    midPitch: 0.56, // middle legs brace forward-downward for balance
    midSplayZ: 0.14,
    // Front legs poised comfortably right over the D-Pad & B/A deck (never poking too high!)
    frontLPitch: -0.26,
    frontLYaw: -0.18,
    frontLZ: -0.14,
    frontRPitch: -0.3,
    frontRYaw: 0.22,
    frontRZ: 0.16,
  };

  function applyBasePose() {
    bodyPivot.rotation.set(basePose.bodyPitch, 0, 0);
    headPivot.group.rotation.set(basePose.headPitch, basePose.headYaw, basePose.headRoll);
    hindLegLPivot.group.rotation.set(basePose.hindPitch, 0.05, 0.04);
    hindLegRPivot.group.rotation.set(basePose.hindPitch, -0.05, -0.04);
    midLegLPivot.group.rotation.set(basePose.midPitch, 0.1, basePose.midSplayZ);
    midLegRPivot.group.rotation.set(basePose.midPitch, -0.1, -basePose.midSplayZ);
    frontLegLPivot.group.rotation.set(basePose.frontLPitch, basePose.frontLYaw, basePose.frontLZ);
    frontLegRPivot.group.rotation.set(basePose.frontRPitch, basePose.frontRYaw, basePose.frontRZ);
  }
  applyBasePose();

  // Measure posed standing height & ground lowest foot cleanly at stancePivot y = 0
  rigRoot.updateMatrixWorld(true);
  const posedBox = new THREE.Box3().setFromObject(stancePivot);
  const posedSize = new THREE.Vector3();
  posedBox.getSize(posedSize);

  // Target overall standing height = 56% of the Game Boy's visible height (right inside 50%~60%!)
  const targetHeight = gameboy.visibleHeight * 0.56;
  const worldScale = targetHeight / Math.max(posedSize.y, 1e-4);

  stancePivot.position.y = -posedBox.min.y;
  rigRoot.scale.setScalar(worldScale);

  // --- Spatial Staging Relative to the Real Game Boy Deck ---
  // Place the grasshopper slightly front-left of the Game Boy's button deck so:
  // 1) Camera sees the grasshopper in an expressive 3/4 hero profile (big eyes & antennae readable!)
  // 2) The entire glowing LCD screen & magenta A/B buttons remain completely unobstructed!
  // 3) Its front legs sit directly alongside the D-Pad and B/A buttons for physical taps!
  const frontNormal = gameboy.getFrontNormalWorld();
  const upVec = new THREE.Vector3(0, 1, 0);
  const rightAxis = new THREE.Vector3().crossVectors(upVec, frontNormal).normalize(); // Game Boy's local +X in world XZ

  const bPos = gameboy.getButtonWorldPosition('B');
  const dpadPos = gameboy.getButtonWorldPosition('DPAD');
  const deckFocus = bPos.clone().lerp(dpadPos, 0.52);

  // Offset right in front-left of the button deck so front legs hover cleanly over D-Pad & B/A
  const ghWorldPos = deckFocus
    .clone()
    .addScaledVector(frontNormal, 0.72)
    .addScaledVector(rightAxis, -0.34);

  const ghGroundY = getTerrainHeight(ghWorldPos.x, ghWorldPos.z);
  rigRoot.position.set(ghWorldPos.x, ghGroundY - 0.015, ghWorldPos.z);

  // Aim grasshopper toward the button deck center so its eye & arms frame harmoniously
  const lookTarget = bPos.clone().lerp(dpadPos, 0.58);
  const dx = lookTarget.x - ghWorldPos.x;
  const dz = lookTarget.z - ghWorldPos.z;
  const facingYaw = Math.atan2(dx, dz);
  rigRoot.rotation.y = facingYaw;
  rigRoot.updateMatrixWorld(true);

  markPropGroup(rigRoot, 'playerGrasshopper');
  const basePosX = ghWorldPos.x;
  const basePosZ = ghWorldPos.z;
  const baseQuat = rigRoot.quaternion.clone();
  const propTarget = createIdentityPropTransform();
  const propCurrent = createIdentityPropTransform();
  const propDeltaQuat = new THREE.Quaternion();

  function applyPropTransformNow() {
    const gx = basePosX + propCurrent.dx;
    const gz = basePosZ + propCurrent.dz;
    const gy = getTerrainHeight(gx, gz) - 0.015 + propCurrent.dy;
    rigRoot.position.set(gx, gy, gz);
    propTransformToQuat(propCurrent, propDeltaQuat);
    rigRoot.quaternion.copy(propDeltaQuat).multiply(baseQuat);
    rigRoot.scale.setScalar(worldScale * propCurrent.scale);
  }

  function setPropTransform(rawTx, { instant = false } = {}) {
    copyPropTransform(propTarget, normalizePropTransform(rawTx));
    if (instant) {
      copyPropTransform(propCurrent, propTarget);
      applyPropTransformNow();
      rigRoot.updateMatrixWorld(true);
    }
  }

  // --- Natural Idle + Random 2.5~4.0s Button-Press Animation Controller ---
  const animState = {
    // Random head glance targets
    headTargetYaw: basePose.headYaw,
    headTargetPitch: basePose.headPitch,
    headTargetRoll: basePose.headRoll,
    headCurYaw: basePose.headYaw,
    headCurPitch: basePose.headPitch,
    headCurRoll: basePose.headRoll,
    nextHeadGlanceIn: 1.6,

    // Button press state machine (fires every 2.5 ~ 4.0 seconds randomly)
    nextTapIn: 2.2,
    tapActive: false,
    tapElapsed: 0,
    tapDuration: 0.62,
    tapButton: 'B', // alternates naturally between 'B', 'A', 'DPAD'
    tapFired: false,
    tapArm: 'R', // 'R' (camera-side arm) or 'L' (far-side arm)
    antennaExcite: 0,
  };
  let idle = false;
  let sprint = false;
  let idleBlend = 0;
  let lastElapsed = 0;

  function setMode(mode, { instant = false } = {}) {
    const nextIdle = mode === 'idle';
    const nextSprint = mode === 'sprint';
    if (idle === nextIdle && sprint === nextSprint && !instant) return;
    idle = nextIdle;
    sprint = nextSprint;
    animState.tapActive = false;
    animState.tapFired = false;
    animState.antennaExcite = sprint ? 0.65 : 0;
    animState.tapDuration = sprint ? 0.30 : 0.62;
    animState.nextTapIn = sprint ? 0.28 : 2.2;
    animState.nextHeadGlanceIn = 1.6;
    animState.headTargetPitch = idle ? 0.22 : sprint ? basePose.headPitch + 0.06 : basePose.headPitch;
    animState.headTargetYaw = basePose.headYaw;
    animState.headTargetRoll = basePose.headRoll;
    if (instant) {
      idleBlend = idle ? 1 : 0;
      animState.headCurPitch = animState.headTargetPitch;
      animState.headCurYaw = animState.headTargetYaw;
      animState.headCurRoll = animState.headTargetRoll;
      update(0, lastElapsed);
      rigRoot.updateMatrixWorld(true);
    }
  }

  function scheduleNextTap() {
    // Brisk excited tapping during Act 18's rapid sprint; relaxed 2.5~4.0s interval otherwise
    animState.nextTapIn = sprint ? 0.14 + Math.random() * 0.18 : 2.5 + Math.random() * 1.5;
  }

  function triggerTap(preferredBtn = null) {
    if (idle || animState.tapActive) return;
    animState.tapActive = true;
    animState.tapElapsed = 0;
    animState.tapFired = false;

    const r = Math.random();
    animState.tapButton = preferredBtn || (r < 0.45 ? 'A' : r < 0.82 ? 'B' : 'DPAD');
    // Right leg (-X, viewer-side) taps B/A cleanly; left leg (+X) nudges D-Pad!
    animState.tapArm = animState.tapButton === 'DPAD' ? 'L' : 'R';
  }

  function update(dt, elapsed) {
    lastElapsed = elapsed;
    idleBlend = damp(idleBlend, idle ? 1 : 0, 7, dt);
    dampPropTransform(propCurrent, propTarget, 6.5, dt);
    applyPropTransformNow();

    // 1. Continuous gentle breathing (body rise/fall, subtle thorax expansion, hind leg spring counterbalance)
    const breathPhase = elapsed * 2.45;
    const breath = Math.sin(breathPhase);
    const breathSoft = Math.sin(breathPhase * 0.5 + 0.7);

    let bodyPitchOffset = breath * 0.022 + breathSoft * 0.01;
    let bodyYOffset = breath * 0.0028;
    const bodyScaleY = 1.0 + breath * 0.014;
    const bodyScaleXZ = 1.0 - breath * 0.006;

    // 2. Occasional natural head turns & curious tilts (gazing between LCD & buttons)
    if (!idle) {
      animState.nextHeadGlanceIn -= dt;
      if (animState.nextHeadGlanceIn <= 0 && !animState.tapActive) {
        animState.nextHeadGlanceIn = 2.4 + Math.random() * 2.8;
        animState.headTargetYaw = basePose.headYaw + (Math.random() - 0.45) * 0.28;
        animState.headTargetPitch = basePose.headPitch + (Math.random() - 0.5) * 0.16;
        animState.headTargetRoll = basePose.headRoll + (Math.random() - 0.5) * 0.22;
      }

      // Button-press animation sequence (every 2.5 ~ 4.0 seconds)
      animState.nextTapIn -= dt;
      if (animState.nextTapIn <= 0 && !animState.tapActive) {
        triggerTap();
        scheduleNextTap();
      }
    }

    let tapLiftL = 0;
    let tapReachL = 0;
    let tapLiftR = 0;
    let tapReachR = 0;
    let tapHeadDip = 0;
    let tapBodyLean = 0;

    if (animState.tapActive) {
      animState.tapElapsed += dt;
      const u = animState.tapElapsed / animState.tapDuration;

      if (u < 0.26) {
        // Phase 1: Anticipation (arm pulls slightly up, head glances down at button!)
        const k = Math.sin((u / 0.26) * (Math.PI * 0.5));
        if (animState.tapArm === 'R') {
          tapLiftR = -0.24 * k;
        } else {
          tapLiftL = -0.24 * k;
        }
        tapHeadDip = 0.14 * k;
        tapBodyLean = 0.03 * k;
      } else if (u < 0.56) {
        // Phase 2: Brisk playful press forward onto the button!
        const p = (u - 0.26) / 0.3;
        const strike = Math.sin(p * Math.PI);
        if (animState.tapArm === 'R') {
          tapReachR = 0.72 * strike;
          tapLiftR = -0.24 * (1 - p);
        } else {
          tapReachL = 0.68 * strike;
          tapLiftL = -0.24 * (1 - p);
        }
        tapHeadDip = 0.14 * (1 - p * 0.4);
        tapBodyLean = -0.055 * strike;

        // Fire physical 3D Game Boy button press + pixel jump right at peak contact!
        if (!animState.tapFired && p >= 0.42) {
          animState.tapFired = true;
          animState.antennaExcite = 1.0;
          gameboy.pressButton(animState.tapButton, sprint ? 95 : 165);
        }
      } else if (u < 1.0) {
        // Phase 3: Springy settle & happy head look back up at screen!
        const r = (u - 0.56) / 0.44;
        const bounce = Math.sin(r * Math.PI) * (1 - r);
        tapBodyLean = 0.028 * bounce;
        tapHeadDip = -0.08 * bounce;
      } else {
        animState.tapActive = false;
      }
    }

    // Apply breathing + lean to body pivot
    bodyPivot.position.y = bodyOrigin.y + bodyYOffset;
    bodyPivot.scale.set(bodyScaleXZ, bodyScaleY, bodyScaleXZ);
    bodyPivot.rotation.set(
      basePose.bodyPitch + bodyPitchOffset + tapBodyLean,
      Math.sin(elapsed * 0.85) * 0.022,
      Math.cos(elapsed * 0.7) * 0.014
    );

    // Keep hind & middle feet firmly grounded by counter-rotating slightly against body breath
    hindLegLPivot.group.rotation.x = basePose.hindPitch - bodyPitchOffset * 0.85 - tapBodyLean * 0.7;
    hindLegRPivot.group.rotation.x = basePose.hindPitch - bodyPitchOffset * 0.85 - tapBodyLean * 0.7;
    midLegLPivot.group.rotation.x = basePose.midPitch - bodyPitchOffset * 0.6;
    midLegRPivot.group.rotation.x = basePose.midPitch - bodyPitchOffset * 0.6;

    // Smooth critically-damped head motion
    animState.headCurYaw = damp(animState.headCurYaw, animState.headTargetYaw, 4.2, dt);
    animState.headCurPitch = damp(
      animState.headCurPitch,
      animState.headTargetPitch + tapHeadDip,
      6.5,
      dt
    );
    animState.headCurRoll = damp(animState.headCurRoll, animState.headTargetRoll, 4.2, dt);

    headPivot.group.rotation.set(
      animState.headCurPitch - breath * 0.015,
      animState.headCurYaw + Math.sin(elapsed * 1.1) * 0.018,
      animState.headCurRoll
    );

    // Lively, expressive flexible antennae (layered organic shimmer + excited perk on tap!)
    animState.antennaExcite = Math.max(0, animState.antennaExcite - dt * 2.1);
    const exciteJitter = animState.antennaExcite * Math.sin(elapsed * 26.0) * 0.14;
    const antWaveL =
      Math.sin(elapsed * 4.4) * 0.075 + Math.sin(elapsed * 9.8 + 0.5) * 0.032 + exciteJitter;
    const antWaveR =
      Math.sin(elapsed * 4.9 + 1.3) * 0.075 + Math.cos(elapsed * 10.6) * 0.034 - exciteJitter * 0.8;

    antennaLPivot.group.rotation.set(
      0.14 + antWaveL,
      Math.sin(elapsed * 2.8) * 0.06,
      0.08 + Math.cos(elapsed * 5.2) * 0.055
    );
    antennaRPivot.group.rotation.set(
      0.14 + antWaveR,
      Math.cos(elapsed * 3.1) * 0.06,
      -0.08 + Math.sin(elapsed * 5.7 + 0.9) * 0.055
    );

    // Front legs: poised gentle idle micro-bob + crisp button-press reach
    const idleFingerL = Math.sin(elapsed * 2.9 + 0.4) * 0.035;
    const idleFingerR = Math.sin(elapsed * 3.1 + 1.8) * 0.035;

    frontLegLPivot.group.rotation.set(
      basePose.frontLPitch + idleFingerL + idleBlend * 0.20 + tapLiftL - tapReachL * 0.85,
      basePose.frontLYaw - tapReachL * 0.35,
      basePose.frontLZ + tapReachL * 0.25
    );
    frontLegRPivot.group.rotation.set(
      basePose.frontRPitch + idleFingerR + idleBlend * 0.20 + tapLiftR - tapReachR * 0.9,
      basePose.frontRYaw + tapReachR * 0.38,
      basePose.frontRZ - tapReachR * 0.22
    );
  }

  // Brief curious sideways glance when the two book-carrying buddies dash past
  function glanceLeft(duration = 1.6) {
    if (idle) return;
    animState.headTargetYaw = basePose.headYaw + 0.58;
    animState.headTargetPitch = basePose.headPitch - 0.12;
    animState.headTargetRoll = basePose.headRoll + 0.14;
    animState.nextHeadGlanceIn = Math.max(duration, 1.1);
    animState.antennaExcite = Math.max(animState.antennaExcite, 0.7);
  }

  return {
    group: rigRoot,
    assets,
    worldScale,
    setMode,
    setPropTransform,
    getPropTransform: () => ({ ...propTarget }),
    triggerTap,
    glanceLeft,
    update,
  };
}
