import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  copyPropTransform,
  createIdentityPropTransform,
  lerpPropTransform,
  markPropGroup,
  normalizePropTransform,
  propTransformToQuat,
} from './prop-transforms.js';
import { lerp, smoothstep } from './utils.js';

// Target landing coordinates in book-local space on the right open page:
// Right page spans x in [-0.84, +0.80], y in [0.04, 2.50].
// Landing at (-0.28, 1.24) places the broccoli's base completely flat on the solid right page
// while framing its hero silhouette right near the center of the 16:9 presentation stage.
const LAND_LOCAL_X = -0.28;
const LAND_LOCAL_Y = 1.24;
const BROCCOLI_WORLD_HEIGHT = 1.96;

// Smash choreography timing
const FLIGHT_DUR = 0.56;
const EXIT_DUR = 0.38;

/**
 * Evaluates a cubic Bezier curve position and unit tangent at parameter t in [0, 1].
 */
function sampleCubic3D(p0, p1, p2, p3, t, outPos, outTan) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;

  const w0 = mt2 * mt;
  const w1 = 3 * mt2 * t;
  const w2 = 3 * mt * t2;
  const w3 = t2 * t;
  outPos.set(
    w0 * p0.x + w1 * p1.x + w2 * p2.x + w3 * p3.x,
    w0 * p0.y + w1 * p1.y + w2 * p2.y + w3 * p3.y,
    w0 * p0.z + w1 * p1.z + w2 * p2.z + w3 * p3.z
  );

  const d0 = 3 * mt2;
  const d1 = 6 * mt * t;
  const d2 = 3 * t2;
  outTan.set(
    d0 * (p1.x - p0.x) + d1 * (p2.x - p1.x) + d2 * (p3.x - p2.x),
    d0 * (p1.y - p0.y) + d1 * (p2.y - p1.y) + d2 * (p3.y - p2.y),
    d0 * (p1.z - p0.z) + d1 * (p2.z - p1.z) + d2 * (p3.z - p2.z)
  );
  if (outTan.lengthSq() > 1e-8) {
    outTan.normalize();
  }
}

/**
 * Shifts all keyframe track timestamps in an AnimationClip so the clip begins at t = 0,
 * eliminating the initial 0.667s hold present in the exported Sketchfab GLTF clip.
 */
function trimAnimationClipStart(clip) {
  let minTime = Infinity;
  for (const track of clip.tracks) {
    if (track.times && track.times.length > 0 && track.times[0] < minTime) {
      minTime = track.times[0];
    }
  }
  if (!Number.isFinite(minTime) || minTime <= 1e-4) return clip;

  for (const track of clip.tracks) {
    const times = track.times;
    for (let i = 0; i < times.length; i++) {
      times[i] = Math.max(0, times[i] - minTime);
    }
  }
  clip.resetDuration();
  return clip;
}

/**
 * Creates a lightweight stylized 3D dust-puff ring triggered right at the book page impact point.
 */
function createImpactPuffBurst(parentGroup, count = 10) {
  const puffGroup = new THREE.Group();
  puffGroup.name = 'BroccoliImpactPuffs';
  puffGroup.visible = false;
  parentGroup.add(puffGroup);

  const geo = new THREE.IcosahedronGeometry(0.11, 1);
  const puffs = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshStandardMaterial({
      color: i % 2 === 0 ? '#f6efe0' : '#d8e8b8',
      emissive: new THREE.Color('#fff7e2'),
      emissiveIntensity: 0.25,
      roughness: 0.9,
      metalness: 0.0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    puffGroup.add(mesh);

    const ang = (i / count) * Math.PI * 2 + (i % 2) * 0.18;
    puffs.push({
      mesh,
      mat,
      dirX: Math.cos(ang),
      dirZ: Math.sin(ang),
      speed: 1.45 + (i % 3) * 0.38,
      lift: 0.32 + (i % 4) * 0.14,
      baseScale: 0.65 + (i % 3) * 0.28,
      spin: (i % 2 === 0 ? 1 : -1) * (2.4 + (i % 3) * 0.8),
    });
  }

  let active = false;
  let age = 0;
  const DURATION = 0.48;
  const originPos = new THREE.Vector3();
  const originQuat = new THREE.Quaternion();

  function trigger(worldPos, worldQuat) {
    originPos.copy(worldPos);
    originQuat.copy(worldQuat);
    puffGroup.position.copy(originPos);
    puffGroup.quaternion.copy(originQuat);
    puffGroup.visible = true;
    active = true;
    age = 0;
  }

  function reset() {
    active = false;
    age = 0;
    puffGroup.visible = false;
    for (const p of puffs) {
      p.mat.opacity = 0;
    }
  }

  function update(dt) {
    if (!active) return;
    age += dt;
    const u = age / DURATION;
    if (u >= 1) {
      reset();
      return;
    }
    const ease = 1 - Math.pow(1 - u, 2.4);
    const fade = Math.sin(u * Math.PI) * (1 - u * 0.35);
    for (const p of puffs) {
      const dist = ease * p.speed;
      p.mesh.position.set(
        p.dirX * dist,
        0.04 + Math.sin(u * Math.PI * 0.85) * p.lift,
        p.dirZ * dist
      );
      const sc = p.baseScale * (0.45 + ease * 0.95) * (1 - u * 0.4);
      p.mesh.scale.setScalar(Math.max(0.001, sc));
      p.mesh.rotation.set(age * p.spin, age * p.spin * 0.7, 0);
      p.mat.opacity = Math.max(0, fade * 0.72);
    }
  }

  return { trigger, reset, update };
}

/**
 * Loads the Act 7 Cool Broccoli GLTF (`assets/broccoli/scene.gltf`) and builds the
 * interactive smash-onto-book controller with full `{ instant }` snapping support.
 */
export async function createBroccoliAct(bookAct, camera, onImpact = null) {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('./assets/broccoli/scene.gltf');
  const model = gltf.scene;
  model.name = 'CoolBroccoliModel';

  // Calibrate PBR materials so the dark-chocolate jacket, green broccoli florets,
  // gold sunglasses rim, and glossy eyes read richly under the diorama's daylight/twilight sun.
  model.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    // Prevent Three.js from frustum-culling SkinnedMeshes near the camera edge during off-screen entry
    child.frustumCulled = false;

    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of mats) {
      if (!mat) continue;
      if (mat.name === 'jacket') {
        // Rich dark chocolate jacket sheen so it reads distinctly as glossy dark chocolate, never flat black
        mat.color.set('#4c2616');
        mat.emissive.set('#2a1208');
        mat.emissiveIntensity = 0.24;
        mat.roughness = 0.34;
        mat.metalness = 0.04;
        mat.envMapIntensity = 1.25;
      } else if (mat.name === 'material') {
        // Broccoli crown florets
        mat.emissive.copy(mat.color);
        mat.emissiveIntensity = 0.16;
        mat.roughness = 0.62;
        mat.envMapIntensity = 0.9;
      } else if (mat.name === 'main') {
        // Lighter green broccoli stem
        mat.emissive.copy(mat.color);
        mat.emissiveIntensity = 0.14;
        mat.roughness = 0.52;
        mat.envMapIntensity = 0.95;
      } else if (mat.name === 'material_3') {
        // Glossy cartoon eyes
        if (mat.map) {
          mat.map.colorSpace = THREE.SRGBColorSpace;
          mat.emissiveMap = mat.map;
          mat.emissive.set('#ffffff');
          mat.emissiveIntensity = 0.16;
        }
        mat.roughness = 0.18;
      } else if (mat.name === 'shades_rim') {
        mat.emissive.set('#6b3f06');
        mat.emissiveIntensity = 0.18;
        mat.metalness = 0.82;
        mat.roughness = 0.16;
        mat.envMapIntensity = 1.65;
      } else if (mat.name === 'shades_glass') {
        mat.emissive.set('#0c1218');
        mat.emissiveIntensity = 0.12;
        mat.roughness = 0.12;
        mat.metalness = 0.15;
        mat.envMapIntensity = 1.7;
      }
      mat.needsUpdate = true;
    }
  });

  // Measure canonical bounding box at bind pose and normalize pivot so:
  //   - bottom of base sits at local y = 0
  //   - horizontal center sits at (x = 0, z = 0)
  //   - total height = BROCCOLI_WORLD_HEIGHT
  model.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const normScale = BROCCOLI_WORLD_HEIGHT / Math.max(rawSize.y, 0.01);

  const root = new THREE.Group();
  root.name = 'Act7BroccoliEnsemble';
  root.visible = false;

  // Transform hierarchy:
  //   root -> broccoliHolder (world pos & orientation) -> squashGroup (impact squash/stretch) -> modelPivot (normalized scale & base pivot) -> model
  const broccoliHolder = new THREE.Group();
  broccoliHolder.name = 'BroccoliTransformHolder';
  markPropGroup(broccoliHolder, 'broccoli');
  root.add(broccoliHolder);

  const squashGroup = new THREE.Group();
  squashGroup.name = 'BroccoliSquashGroup';
  broccoliHolder.add(squashGroup);

  const modelPivot = new THREE.Group();
  modelPivot.name = 'BroccoliBasePivot';
  modelPivot.scale.setScalar(normScale);
  // Slight sink (-0.015 in model units) ensures the rounded base seats firmly into the page with zero hairline gap
  model.position.set(-rawCenter.x, -rawBox.min.y - 0.02, -rawCenter.z);
  modelPivot.add(model);
  squashGroup.add(modelPivot);

  // Built-in `Swag` animation mixer
  const mixer = new THREE.AnimationMixer(model);
  let swagAction = null;
  if (gltf.animations && gltf.animations.length > 0) {
    const clip = trimAnimationClipStart(gltf.animations[0].clone());
    swagAction = mixer.clipAction(clip);
    swagAction.setLoop(THREE.LoopRepeat, Infinity);
    swagAction.play();
    mixer.setTime(0);
  }

  // Stylized impact dust burst right at the book page hit point
  const impactPuffs = createImpactPuffBurst(root, 10);

  // State machine:
  //   phase: 'hidden' | 'flying' | 'knockdown' | 'standing' | 'exiting' | 'hoppingOutRight' | 'hoppingInRight'
  const state = {
    phase: 'hidden',
    t: 0,
    impactFired: false,
    pokeBounce: 0,
    // Snapshot of the flight Bezier curve captured at launch relative to the live camera & upright book
    p0: new THREE.Vector3(),
    p1: new THREE.Vector3(),
    p2: new THREE.Vector3(),
    p3: new THREE.Vector3(),
    impactQuat: new THREE.Quaternion(),
    // Exit / hop-out transition snapshot
    exitStartPos: new THREE.Vector3(),
    exitStartQuat: new THREE.Quaternion(),
    exitEndPos: new THREE.Vector3(),
  };

  // Scratch math objects to avoid per-frame allocations
  const tmpPos = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const tmpAnchorPos = new THREE.Vector3();
  const tmpAnchorQuat = new THREE.Quaternion();
  const tmpCamPos = new THREE.Vector3();
  const tmpCamFwd = new THREE.Vector3();
  const tmpCamRight = new THREE.Vector3();
  const tmpCamUp = new THREE.Vector3();
  const tmpPageNormal = new THREE.Vector3();
  const tmpBookRight = new THREE.Vector3();
  const tmpDirToCam = new THREE.Vector3();
  const tmpUpAxis = new THREE.Vector3();
  const tmpRightAxis = new THREE.Vector3();
  const tmpFwdAxis = new THREE.Vector3();
  const tmpBasisMat = new THREE.Matrix4();
  const tmpFlyQuat = new THREE.Quaternion();
  const tmpExitQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const propTarget = createIdentityPropTransform();
  const propFrom = createIdentityPropTransform();
  const propCurrent = createIdentityPropTransform();
  const propDeltaQuat = new THREE.Quaternion();
  const STAND_TRANS_DUR = 0.56;
  let standTransT = STAND_TRANS_DUR;
  let lastElapsed = 0;

  function getAdjustedPageAnchor(outPos, outQuat, tx) {
    bookAct.getPageAnchorWorld(LAND_LOCAL_X, LAND_LOCAL_Y, outPos, outQuat);
    outPos.x += tx.dx;
    outPos.y += tx.dy;
    outPos.z += tx.dz;
    if (outQuat) {
      propTransformToQuat(tx, propDeltaQuat);
      outQuat.premultiply(propDeltaQuat);
    }
  }

  /**
   * Computes the incoming curved trajectory from completely outside the top-right edge
   * of the camera lens directly into the upright open book pages.
   */
  function computeIncomingCurve() {
    camera.updateMatrixWorld(true);
    tmpCamPos.setFromMatrixPosition(camera.matrixWorld);
    tmpCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    tmpCamUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    tmpCamFwd.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize();

    // Exact impact point & surface orientation on the upright open book page (including user prop overrides)
    getAdjustedPageAnchor(state.p3, state.impactQuat, propTarget);
    tmpPageNormal.set(0, 1, 0).applyQuaternion(state.impactQuat).normalize();

    // P0: Spawn well outside the upper-right edge of the camera frustum so entry is 100% off-screen!
    state.p0
      .copy(tmpCamPos)
      .addScaledVector(tmpCamFwd, 0.95)
      .addScaledVector(tmpCamRight, 2.35)
      .addScaledVector(tmpCamUp, 1.55);

    // P1: High sweeping outer arc curving dramatically across the upper-right foreground into frame
    state.p1
      .lerpVectors(state.p0, state.p3, 0.36)
      .addScaledVector(tmpCamUp, 1.32)
      .addScaledVector(tmpCamRight, 0.55);

    // P2: Curves gracefully inward & aligns along the open page normal so the base slams squarely into the page!
    state.p2
      .copy(state.p3)
      .addScaledVector(tmpPageNormal, 1.78)
      .addScaledVector(tmpCamUp, 0.72)
      .addScaledVector(tmpCamRight, -0.34);
  }

  /**
   * Builds a clean orientation quaternion during curved flight where:
   *   - Base (-Y) leads forward along the curve tangent directly toward the book pages
   *   - Crown/head top (+Y) points back toward the camera along the flight arc
   *   - Right (+X) stays aligned with the book's horizontal axis for twist-free landing!
   */
  function computeFlightOrientation(pos, tangent, u, outQuat) {
    // Base points forward along +tangent -> Crown (+Y) points along -tangent (blended gently toward camera)
    tmpDirToCam.subVectors(tmpCamPos, pos);
    if (tmpDirToCam.lengthSq() > 1e-6) tmpDirToCam.normalize();

    tmpUpAxis.copy(tangent).negate();
    const camAimWeight = 0.28 * (1 - smoothstep(0.55, 0.95, u));
    tmpUpAxis.lerp(tmpDirToCam, camAimWeight).normalize();

    // Keep local +X aligned with the book's right axis so the broccoli never rolls awkwardly on landing
    tmpBookRight.set(1, 0, 0).applyQuaternion(state.impactQuat).normalize();
    tmpFwdAxis.crossVectors(tmpBookRight, tmpUpAxis);
    if (tmpFwdAxis.lengthSq() < 1e-6) {
      tmpFwdAxis.set(0, -1, 0);
    } else {
      tmpFwdAxis.normalize();
    }
    tmpRightAxis.crossVectors(tmpUpAxis, tmpFwdAxis).normalize();

    tmpBasisMat.makeBasis(tmpRightAxis, tmpUpAxis, tmpFwdAxis);
    outQuat.setFromRotationMatrix(tmpBasisMat);

    // Smoothly lock into exact page-normal landing quaternion right before impact
    const lockBlend = smoothstep(0.76, 1.0, u);
    if (lockBlend > 0) {
      outQuat.slerp(state.impactQuat, lockBlend);
    }
    return outQuat;
  }

  /**
   * Immediately snaps the broccoli to its declarative resting state for the target mode
   * with zero animation wait or 1-frame flicker (AGENTS.md Rule #3).
   */
  function snapToMode(mode) {
    impactPuffs.reset();
    state.pokeBounce = 0;
    squashGroup.scale.set(1, 1, 1);
    squashGroup.position.set(0, 0, 0);

    if (mode !== 'active') {
      state.phase = 'hidden';
      state.t = 0;
      state.impactFired = false;
      root.visible = false;
      if (swagAction) {
        mixer.setTime(0);
      }
      return;
    }

    root.visible = true;
    state.phase = 'standing';
    state.t = 2.0;
    state.impactFired = true;

    copyPropTransform(propFrom, propTarget);
    copyPropTransform(propCurrent, propTarget);
    standTransT = STAND_TRANS_DUR;
    getAdjustedPageAnchor(tmpAnchorPos, tmpAnchorQuat, propCurrent);
    broccoliHolder.position.copy(tmpAnchorPos);
    broccoliHolder.quaternion.copy(tmpAnchorQuat);
    broccoliHolder.scale.setScalar(propCurrent.scale);

    if (swagAction) {
      swagAction.enabled = true;
      swagAction.setEffectiveWeight(1);
      mixer.update(0);
    }

    update(0, lastElapsed);
  }

  function setPropTransform(rawTx, { instant = false } = {}) {
    const nextTx = normalizePropTransform(rawTx);
    if (instant) {
      copyPropTransform(propTarget, nextTx);
      copyPropTransform(propFrom, nextTx);
      copyPropTransform(propCurrent, nextTx);
      standTransT = STAND_TRANS_DUR;
      if (state.phase === 'standing' || state.phase === 'knockdown') {
        getAdjustedPageAnchor(tmpAnchorPos, tmpAnchorQuat, propCurrent);
        broccoliHolder.position.copy(tmpAnchorPos);
        broccoliHolder.quaternion.copy(tmpAnchorQuat);
        broccoliHolder.scale.setScalar(propCurrent.scale);
        broccoliHolder.updateMatrixWorld(true);
      }
    } else {
      copyPropTransform(propFrom, propCurrent);
      copyPropTransform(propTarget, nextTx);
      standTransT = 0;
    }
  }

  function setMode(mode, { instant = false, props } = {}) {
    if (props !== undefined) {
      const nextTx = normalizePropTransform(props);
      if (instant) {
        copyPropTransform(propTarget, nextTx);
        copyPropTransform(propFrom, nextTx);
        copyPropTransform(propCurrent, nextTx);
        standTransT = STAND_TRANS_DUR;
      } else {
        copyPropTransform(propFrom, propCurrent);
        copyPropTransform(propTarget, nextTx);
        standTransT = 0;
      }
    }
    if (instant) {
      snapToMode(mode);
      return;
    }

    if (mode === 'active') {
      if (state.phase === 'flying' || state.phase === 'knockdown' || state.phase === 'standing' || state.phase === 'hoppingInRight') {
        return;
      }
      impactPuffs.reset();
      state.pokeBounce = 0;
      squashGroup.scale.set(1, 1, 1);
      squashGroup.position.set(0, 0, 0);

      // Returning from Act 10 -> Act 9 while book is already fallen: hop back in directly to target pose!
      if (bookAct.isFallen()) {
        camera.updateMatrixWorld(true);
        tmpCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
        copyPropTransform(propFrom, propTarget);
        copyPropTransform(propCurrent, propTarget);
        standTransT = STAND_TRANS_DUR;
        getAdjustedPageAnchor(tmpAnchorPos, tmpAnchorQuat, propTarget);
        state.exitStartPos.copy(tmpAnchorPos).addScaledVector(tmpCamRight, 5.2);
        state.exitEndPos.copy(tmpAnchorPos);
        state.exitStartQuat.copy(tmpAnchorQuat);
        broccoliHolder.scale.setScalar(propCurrent.scale);
        root.visible = true;
        state.phase = 'hoppingInRight';
        state.t = 0;
        state.impactFired = true;
        if (swagAction) {
          swagAction.enabled = true;
          swagAction.setEffectiveWeight(1);
        }
        update(0, lastElapsed);
        return;
      }

      // Ensure book transforms reflect current upright state before capturing impact curve
      copyPropTransform(propFrom, propTarget);
      copyPropTransform(propCurrent, propTarget);
      standTransT = STAND_TRANS_DUR;
      broccoliHolder.scale.setScalar(propCurrent.scale);
      computeIncomingCurve();

      root.visible = true;
      state.phase = 'flying';
      state.t = 0;
      state.impactFired = false;

      if (swagAction) {
        swagAction.reset();
        swagAction.play();
        mixer.setTime(0);
      }

      // Evaluate initial off-camera pose immediately so there is never a 1-frame flash at old coordinates
      update(0, lastElapsed);
      return;
    }

    if (mode === 'hopOutRight') {
      if (state.phase === 'hidden' || state.phase === 'hoppingOutRight' || state.phase === 'exiting') return;
      impactPuffs.reset();
      state.pokeBounce = 0;
      state.exitStartPos.copy(broccoliHolder.position);
      state.exitStartQuat.copy(broccoliHolder.quaternion);

      camera.updateMatrixWorld(true);
      tmpCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      tmpCamFwd.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize();
      state.exitEndPos
        .copy(state.exitStartPos)
        .addScaledVector(tmpCamRight, 5.2)
        .addScaledVector(tmpCamFwd, -0.35);

      state.phase = 'hoppingOutRight';
      state.t = 0;
      return;
    }

    // Transitioning out of Act 7 (e.g. ArrowLeft -> Act 6)
    if (state.phase === 'hidden' || state.phase === 'exiting') return;
    impactPuffs.reset();
    state.pokeBounce = 0;
    state.exitStartPos.copy(broccoliHolder.position);
    state.exitStartQuat.copy(broccoliHolder.quaternion);

    camera.updateMatrixWorld(true);
    tmpCamPos.setFromMatrixPosition(camera.matrixWorld);
    tmpCamRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    tmpCamUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
    tmpCamFwd.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize();
    state.exitEndPos
      .copy(tmpCamPos)
      .addScaledVector(tmpCamFwd, 1.2)
      .addScaledVector(tmpCamRight, 2.4)
      .addScaledVector(tmpCamUp, 1.9);

    state.phase = 'exiting';
    state.t = 0;
  }

  function triggerPokeBounce() {
    if (state.phase !== 'standing') return;
    state.pokeBounce = 1.0;
  }

  function update(dt, elapsed) {
    lastElapsed = elapsed;
    impactPuffs.update(dt);

    if (state.phase === 'hidden') return;

    state.pokeBounce = Math.max(0, state.pokeBounce - dt * 2.8);

    if (state.phase === 'flying') {
      state.t += dt;
      const rawU = Math.min(1, state.t / FLIGHT_DUR);
      // Slight graceful curve hang-time at lens entry, then accelerating fast into the smash!
      const u = Math.pow(rawU, 1.42);

      sampleCubic3D(state.p0, state.p1, state.p2, state.p3, u, tmpPos, tmpTan);
      computeFlightOrientation(tmpPos, tmpTan, u, tmpFlyQuat);

      broccoliHolder.position.copy(tmpPos);
      broccoliHolder.quaternion.copy(tmpFlyQuat);

      // Subtle aerodynamic stretch along flight axis as it accelerates toward impact
      const speedStretch = smoothstep(0.35, 0.95, rawU) * 0.10;
      squashGroup.scale.set(1 - speedStretch * 0.45, 1 + speedStretch, 1 - speedStretch * 0.45);
      squashGroup.position.set(0, 0, 0);

      if (rawU >= 1) {
        // IMPACT! Trigger book knockdown + impact dust puffs + subtle camera jolt!
        state.phase = 'knockdown';
        state.t = 0;
        if (!state.impactFired) {
          state.impactFired = true;
          bookAct.triggerImpactKnockdown();
          getAdjustedPageAnchor(tmpAnchorPos, tmpAnchorQuat, propCurrent);
          impactPuffs.trigger(tmpAnchorPos, tmpAnchorQuat);
          onImpact?.();
        }
      }
      return;
    }

    if (state.phase === 'knockdown') {
      state.t += dt;
      const kt = state.t;

      // Ride coupled to the toppling book page surface so the broccoli's base stays firmly planted
      // directly into its exact saved Act 7 pose in ONE single continuous motion!
      getAdjustedPageAnchor(tmpAnchorPos, tmpAnchorQuat, propCurrent);
      broccoliHolder.position.copy(tmpAnchorPos);
      broccoliHolder.quaternion.copy(tmpAnchorQuat);
      broccoliHolder.scale.setScalar(propCurrent.scale);

      // Juicy elastic impact squash on initial hit + gentle secondary settle squash when book hits turf (~0.44s)
      const hitDecay = Math.exp(-kt * 7.5);
      const hitWave = -Math.sin(Math.min(kt * 16.0, Math.PI * 2.5)) * 0.22 * hitDecay;
      const turfT = Math.max(0, kt - 0.42);
      const turfWave = turfT > 0 ? -Math.sin(Math.min(turfT * 18.0, Math.PI * 2.0)) * 0.10 * Math.exp(-turfT * 8.0) : 0;
      const sy = 1 + hitWave + turfWave;
      const sxz = 1 / Math.sqrt(Math.max(0.55, sy));
      squashGroup.scale.set(sxz, sy, sxz);
      squashGroup.position.set(0, 0, 0);

      // Start smoothly ramping in the built-in `Swag` groove as the book settles onto the meadow!
      const swagRamp = smoothstep(0.26, 0.56, kt);
      if (swagAction && swagRamp > 0) {
        mixer.update(dt * swagRamp);
      }

      if (kt >= 0.72 && bookAct.isFallen()) {
        state.phase = 'standing';
        state.t = 0;
      }
      return;
    }

    if (state.phase === 'standing') {
      state.t += dt;

      if (dt > 0 && standTransT < STAND_TRANS_DUR) {
        standTransT = Math.min(STAND_TRANS_DUR, standTransT + dt);
      }
      const su = standTransT >= STAND_TRANS_DUR ? 1 : (standTransT / STAND_TRANS_DUR);
      const easeSu = su < 0.5 ? 2 * su * su : 1 - Math.pow(-2 * su + 2, 2) / 2;
      lerpPropTransform(propFrom, propTarget, easeSu, propCurrent);

      // Stay anchored 100% flush to the fallen open book page surface (plus user prop overrides)
      getAdjustedPageAnchor(tmpAnchorPos, tmpAnchorQuat, propCurrent);
      broccoliHolder.position.copy(tmpAnchorPos);
      broccoliHolder.quaternion.copy(tmpAnchorQuat);
      broccoliHolder.scale.setScalar(propCurrent.scale);

      // Playful click-poke bounce (or clean 1,1,1 scale at rest)
      if (state.pokeBounce > 0.001) {
        const b = Math.sin(state.pokeBounce * Math.PI * 2.0) * 0.14 * state.pokeBounce;
        const hop = Math.sin(state.pokeBounce * Math.PI) * 0.16;
        const sy = 1 - b;
        const sxz = 1 / Math.sqrt(Math.max(0.6, sy));
        squashGroup.scale.set(sxz, sy, sxz);
        squashGroup.position.set(0, hop, 0);
      } else {
        squashGroup.scale.set(1, 1, 1);
        squashGroup.position.set(0, 0, 0);
      }

      // Play the model's built-in `Swag` animation smoothly at native speed!
      if (swagAction) {
        mixer.update(dt);
      }
      return;
    }

    if (state.phase === 'hoppingOutRight') {
      state.t += dt;
      const HOP_DUR = 0.95;
      const u = Math.min(1, state.t / HOP_DUR);
      const ease = u * u * (3 - 2 * u);

      // Two bouncy comic hops rightward across the meadow until completely off-screen, then vanish
      tmpPos.lerpVectors(state.exitStartPos, state.exitEndPos, ease);
      const hopArc = Math.abs(Math.sin(u * Math.PI * 2.0));
      tmpPos.y += hopArc * 0.95;
      broccoliHolder.position.copy(tmpPos);

      tmpEuler.set(0, -0.45 * ease, -0.22 * hopArc);
      tmpExitQuat.setFromEuler(tmpEuler);
      broccoliHolder.quaternion.copy(state.exitStartQuat).multiply(tmpExitQuat);

      const sy = 1 + (hopArc * 0.14 - (1 - hopArc) * 0.10);
      const sxz = 1 / Math.sqrt(Math.max(0.65, sy));
      squashGroup.scale.set(sxz, sy, sxz);
      squashGroup.position.set(0, 0, 0);

      if (swagAction) mixer.update(dt * 0.5);

      if (u >= 1) {
        state.phase = 'hidden';
        state.t = 0;
        root.visible = false;
        squashGroup.scale.set(1, 1, 1);
      }
      return;
    }

    if (state.phase === 'hoppingInRight') {
      state.t += dt;
      const HOP_DUR = 0.56;
      const u = Math.min(1, state.t / HOP_DUR);
      const ease = u * u * (3 - 2 * u);

      getAdjustedPageAnchor(tmpAnchorPos, tmpAnchorQuat, propCurrent);
      tmpPos.lerpVectors(state.exitStartPos, tmpAnchorPos, ease);
      const hopArc = Math.abs(Math.sin(u * Math.PI * 2.0));
      tmpPos.y += hopArc * 0.72;
      broccoliHolder.position.copy(tmpPos);
      broccoliHolder.quaternion.copy(tmpAnchorQuat);
      broccoliHolder.scale.setScalar(propCurrent.scale);

      const sy = 1 + (hopArc * 0.12 - (1 - hopArc) * 0.08);
      const sxz = 1 / Math.sqrt(Math.max(0.65, sy));
      squashGroup.scale.set(sxz, sy, sxz);
      squashGroup.position.set(0, 0, 0);

      if (swagAction) mixer.update(dt);

      if (u >= 1) {
        state.phase = 'standing';
        state.t = 0;
        squashGroup.scale.set(1, 1, 1);
      }
      return;
    }

    if (state.phase === 'exiting') {
      state.t += dt;
      const u = Math.min(1, state.t / EXIT_DUR);
      const ease = u * u * (3 - 2 * u);

      // Brisk upward arc out of the top-right of the camera lens
      tmpPos.lerpVectors(state.exitStartPos, state.exitEndPos, ease);
      tmpPos.y += Math.sin(u * Math.PI) * 0.95;
      broccoliHolder.position.copy(tmpPos);

      tmpEuler.set(ease * 1.15, ease * 0.65, -ease * 0.35);
      tmpExitQuat.setFromEuler(tmpEuler);
      broccoliHolder.quaternion.copy(state.exitStartQuat).multiply(tmpExitQuat);

      const scaleOut = lerp(1.0, 0.72, smoothstep(0.55, 1.0, u));
      squashGroup.scale.setScalar(scaleOut);
      squashGroup.position.set(0, 0, 0);

      if (u >= 1) {
        state.phase = 'hidden';
        state.t = 0;
        root.visible = false;
        squashGroup.scale.set(1, 1, 1);
      }
    }
  }

  return {
    group: root,
    broccoliHolder,
    setMode,
    setPropTransform,
    getPropTransform: () => ({ ...propTarget }),
    triggerPokeBounce,
    isActive: () => state.phase !== 'hidden',
    hasLanded: () => state.phase === 'standing' || (state.phase === 'knockdown' && state.t >= 0.44),
    getPhase: () => state.phase,
    update,
  };
}
