import * as THREE from 'three';
import {
  MAX_PROP_SCALE,
  MIN_PROP_SCALE,
  createIdentityPropTransform,
  normalizePropTransform,
  propTransformToQuat,
  quatToPropTransformEuler,
} from './prop-transforms.js';

const COLOR_X = 0xf24949; // Unity Red (+X)
const COLOR_Y = 0x44d25b; // Unity Green (+Y)
const COLOR_Z = 0x3390ff; // Unity Blue (+Z)
const COLOR_CENTER = 0xf2f5f8;
const COLOR_HOVER = 0xffea56;

const AXIS_VECTORS = {
  X: new THREE.Vector3(1, 0, 0),
  Y: new THREE.Vector3(0, 1, 0),
  Z: new THREE.Vector3(0, 0, 1),
};

const PLANE_NORMALS = {
  XY: new THREE.Vector3(0, 0, 1),
  XZ: new THREE.Vector3(0, 1, 0),
  YZ: new THREE.Vector3(1, 0, 0),
};

/**
 * Unity-style 3-color 3-axis Transform Gizmo rendered in a dedicated overlay scene
 * after post-processing so axes remain razor-sharp above Tilt-Shift Bokeh DOF.
 *
 * Modes:
 *   - 'translate' (W): X/Y/Z arrows + XY/XZ/YZ plane squares
 *   - 'rotate'    (E): X/Y/Z colored rings
 *   - 'scale'     (R): X/Y/Z colored cube axes + center hub (strictly uniform scale!)
 */
export function createPropGizmo({
  domElement,
  camera,
  clientToStageNDC,
  getTargetState,
  onTransformChange,
  onTransformCommit,
  onDragStateChange,
}) {
  const gizmoScene = new THREE.Scene();
  const gizmoRoot = new THREE.Group();
  gizmoRoot.name = 'UnityPropGizmo';
  gizmoRoot.visible = false;
  gizmoScene.add(gizmoRoot);

  const pickablesByMode = {
    translate: [],
    rotate: [],
    scale: [],
  };
  const visualEntries = []; // { handleId, mode, materials, baseColor, baseOpacity }

  function makeBasicMat(color, opacity = 1, side = THREE.FrontSide) {
    return new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      side,
      depthTest: true,
      depthWrite: opacity >= 0.99,
      toneMapped: false,
    });
  }

  const pickMaterial = new THREE.MeshBasicMaterial({
    visible: false,
    side: THREE.DoubleSide,
  });

  function registerVisual(mode, handleId, materials, baseColor, baseOpacity = 1) {
    visualEntries.push({
      mode,
      handleId,
      materials: Array.isArray(materials) ? materials : [materials],
      baseColor,
      baseOpacity,
    });
  }

  function registerPick(mode, handleId, mesh) {
    mesh.userData.gizmoHandle = handleId;
    pickablesByMode[mode].push(mesh);
  }

  // Subtle white center pivot dot shared across modes
  const centerDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.052, 16, 12),
    makeBasicMat(0xffffff, 0.95)
  );
  centerDot.renderOrder = 10;
  gizmoRoot.add(centerDot);

  // =========================================================================
  // 1. TRANSLATE GIZMO (W): Red X, Green Y, Blue Z arrows + XY/XZ/YZ squares
  // =========================================================================
  const translateGroup = new THREE.Group();
  translateGroup.name = 'GizmoTranslate';
  gizmoRoot.add(translateGroup);

  function addTranslateAxis(axisKey, dir, color) {
    const shaftLen = 0.84;
    const tipLen = 0.24;
    const mat = makeBasicMat(color, 1);
    const holder = new THREE.Group();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    holder.quaternion.copy(quat);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, shaftLen, 14), mat);
    shaft.position.y = shaftLen * 0.5;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.072, tipLen, 18), mat);
    tip.position.y = shaftLen + tipLen * 0.5;
    holder.add(shaft, tip);

    const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, shaftLen + tipLen + 0.08, 10), pickMaterial);
    pick.position.y = (shaftLen + tipLen) * 0.5 + 0.04;
    holder.add(pick);

    translateGroup.add(holder);
    registerVisual('translate', axisKey, mat, color, 1);
    registerPick('translate', axisKey, pick);
  }

  addTranslateAxis('X', AXIS_VECTORS.X, COLOR_X);
  addTranslateAxis('Y', AXIS_VECTORS.Y, COLOR_Y);
  addTranslateAxis('Z', AXIS_VECTORS.Z, COLOR_Z);

  function addTranslatePlane(planeKey, normalColor, rotEuler, offsetVec) {
    const size = 0.24;
    const fillMat = makeBasicMat(normalColor, 0.28, THREE.DoubleSide);
    const edgeMat = new THREE.LineBasicMaterial({
      color: normalColor,
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
    });
    const planeGeo = new THREE.PlaneGeometry(size, size);
    const fill = new THREE.Mesh(planeGeo, fillMat);
    fill.rotation.copy(rotEuler);
    fill.position.copy(offsetVec);
    fill.renderOrder = 2;

    const border = new THREE.LineSegments(new THREE.EdgesGeometry(planeGeo), edgeMat);
    border.rotation.copy(rotEuler);
    border.position.copy(offsetVec);
    border.renderOrder = 3;

    const pick = new THREE.Mesh(new THREE.PlaneGeometry(size * 1.15, size * 1.15), pickMaterial);
    pick.rotation.copy(rotEuler);
    pick.position.copy(offsetVec);

    translateGroup.add(fill, border, pick);
    registerVisual('translate', planeKey, [fillMat, edgeMat], normalColor, 0.28);
    registerPick('translate', planeKey, pick);
  }

  addTranslatePlane('XY', COLOR_Z, new THREE.Euler(0, 0, 0), new THREE.Vector3(0.24, 0.24, 0));
  addTranslatePlane('XZ', COLOR_Y, new THREE.Euler(-Math.PI * 0.5, 0, 0), new THREE.Vector3(0.24, 0, 0.24));
  addTranslatePlane('YZ', COLOR_X, new THREE.Euler(0, Math.PI * 0.5, 0), new THREE.Vector3(0, 0.24, 0.24));

  // =========================================================================
  // 2. ROTATE GIZMO (E): Red X ring, Green Y ring, Blue Z ring
  // =========================================================================
  const rotateGroup = new THREE.Group();
  rotateGroup.name = 'GizmoRotate';
  rotateGroup.visible = false;
  gizmoRoot.add(rotateGroup);

  const trackSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.88, 28, 20),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      toneMapped: false,
    })
  );
  trackSphere.renderOrder = 1;
  rotateGroup.add(trackSphere);

  function addRotateRing(axisKey, rotEuler, color) {
    const mat = makeBasicMat(color, 0.96);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.024, 14, 72), mat);
    ring.rotation.copy(rotEuler);
    ring.renderOrder = 5;

    const pick = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.11, 8, 36), pickMaterial);
    pick.rotation.copy(rotEuler);

    rotateGroup.add(ring, pick);
    registerVisual('rotate', axisKey, mat, color, 0.96);
    registerPick('rotate', axisKey, pick);
  }

  // Torus lies in XY plane by default (axis = Z)
  addRotateRing('X', new THREE.Euler(0, Math.PI * 0.5, 0), COLOR_X);
  addRotateRing('Y', new THREE.Euler(Math.PI * 0.5, 0, 0), COLOR_Y);
  addRotateRing('Z', new THREE.Euler(0, 0, 0), COLOR_Z);

  // =========================================================================
  // 3. UNIFORM SCALE GIZMO (R): Red X, Green Y, Blue Z cube arms + center hub
  //    Dragging ANY colored cube or center hub performs strictly uniform scale!
  // =========================================================================
  const scaleGroup = new THREE.Group();
  scaleGroup.name = 'GizmoScale';
  scaleGroup.visible = false;
  gizmoRoot.add(scaleGroup);

  const scaleArmsGroup = new THREE.Group();
  scaleGroup.add(scaleArmsGroup);

  function addScaleAxis(axisKey, dir, color) {
    const shaftLen = 0.86;
    const mat = makeBasicMat(color, 1);
    const holder = new THREE.Group();
    const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    holder.quaternion.copy(quat);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, shaftLen, 14), mat);
    shaft.position.y = shaftLen * 0.5;
    const cube = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.145, 0.145), mat);
    cube.position.y = shaftLen + 0.072;
    holder.add(shaft, cube);

    const pick = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, shaftLen + 0.22, 10), pickMaterial);
    pick.position.y = (shaftLen + 0.22) * 0.5;
    holder.add(pick);

    scaleArmsGroup.add(holder);
    registerVisual('scale', axisKey, mat, color, 1);
    registerPick('scale', axisKey, pick);
  }

  addScaleAxis('X', AXIS_VECTORS.X, COLOR_X);
  addScaleAxis('Y', AXIS_VECTORS.Y, COLOR_Y);
  addScaleAxis('Z', AXIS_VECTORS.Z, COLOR_Z);

  const centerCubeMat = makeBasicMat(COLOR_CENTER, 0.96);
  const centerCube = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.19, 0.19), centerCubeMat);
  centerCube.renderOrder = 8;
  const centerCubePick = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.30, 0.30), pickMaterial);
  scaleGroup.add(centerCube, centerCubePick);
  registerVisual('scale', 'XYZ', centerCubeMat, COLOR_CENTER, 0.96);
  registerPick('scale', 'XYZ', centerCubePick);

  // =========================================================================
  // Interaction & Drag State
  // =========================================================================
  let mode = 'translate'; // 'translate' | 'rotate' | 'scale'
  let enabled = false;
  let hoveredHandle = null;
  let activeHandle = null;
  let dragging = false;
  let activePointerId = null;

  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const dragOrigin = new THREE.Vector3();
  const dragPlane = new THREE.Plane();
  const dragAxis = new THREE.Vector3();
  const dragStartHit = new THREE.Vector3();
  const dragCurrHit = new THREE.Vector3();
  const dragStartNDC = new THREE.Vector2();
  const dragStartScreenDir = new THREE.Vector2();
  const dragStartTransform = createIdentityPropTransform();
  const dragStartQuat = new THREE.Quaternion();
  const dragRotQuat = new THREE.Quaternion();
  const dragFinalQuat = new THREE.Quaternion();
  const tmpVecA = new THREE.Vector3();
  const tmpVecB = new THREE.Vector3();
  const tmpVecC = new THREE.Vector3();
  const tmpOrigin = new THREE.Vector3();
  let useEdgeRotateFallback = false;

  function updateVisualHighlight() {
    const highlightTarget = dragging ? activeHandle : hoveredHandle;
    for (const entry of visualEntries) {
      if (entry.mode !== mode) continue;
      // In scale mode, hovering/dragging any uniform handle highlights all 3 axes gently + active brightly
      const isDirect = entry.handleId === highlightTarget;
      const isUniformPeer = mode === 'scale' && highlightTarget !== null;
      for (let i = 0; i < entry.materials.length; i++) {
        const mat = entry.materials[i];
        if (isDirect) {
          mat.color.setHex(COLOR_HOVER);
          if (mat.transparent && i === 0 && entry.baseOpacity < 0.5) mat.opacity = 0.58;
        } else if (isUniformPeer && entry.handleId === 'XYZ') {
          mat.color.setHex(COLOR_HOVER);
        } else {
          mat.color.setHex(entry.baseColor);
          if (mat.transparent && i === 0 && entry.baseOpacity < 0.5) mat.opacity = entry.baseOpacity;
        }
      }
    }
  }

  function setMode(nextMode) {
    if (nextMode !== 'translate' && nextMode !== 'rotate' && nextMode !== 'scale') return;
    if (nextMode === mode) return;
    if (dragging) endDrag(false);
    mode = nextMode;
    translateGroup.visible = mode === 'translate';
    rotateGroup.visible = mode === 'rotate';
    scaleGroup.visible = mode === 'scale';
    centerDot.visible = mode !== 'scale';
    hoveredHandle = null;
    updateVisualHighlight();
  }

  function syncPose() {
    const target = getTargetState?.();
    if (!enabled || !target || !target.visible) {
      gizmoRoot.visible = false;
      return false;
    }
    gizmoRoot.visible = true;
    gizmoRoot.position.copy(target.origin);
    const dist = Math.max(0.4, camera.position.distanceTo(gizmoRoot.position));
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    const screenScale = THREE.MathUtils.clamp(dist * tanHalfFov * 0.25, 0.22, 4.5);
    gizmoRoot.scale.setScalar(screenScale);
    gizmoRoot.updateMatrixWorld(true);
    return true;
  }

  function hitTest(clientX, clientY) {
    if (!syncPose()) return null;
    const ndc = clientToStageNDC(clientX, clientY);
    if (!ndc.inside) return null;
    pointerNDC.set(ndc.x, ndc.y);
    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects(pickablesByMode[mode], false);
    if (hits.length === 0) return null;
    // Prefer center hub in scale mode if roughly equidistant
    if (mode === 'scale') {
      const centerHit = hits.find(h => h.object.userData.gizmoHandle === 'XYZ');
      if (centerHit && centerHit.distance <= hits[0].distance + 0.12) {
        return { handle: 'XYZ', hit: centerHit, ndc };
      }
    }
    return { handle: hits[0].object.userData.gizmoHandle, hit: hits[0], ndc };
  }

  function projectDirectionToNDC(worldOrigin, worldDir, out2) {
    tmpVecA.copy(worldOrigin).project(camera);
    tmpVecB.copy(worldOrigin).addScaledVector(worldDir, 0.35).project(camera);
    out2.set(tmpVecB.x - tmpVecA.x, tmpVecB.y - tmpVecA.y);
    if (out2.lengthSq() < 1e-6) {
      out2.set(1, 0);
    } else {
      out2.normalize();
    }
    return out2;
  }

  function startDrag(event, hitInfo) {
    const target = getTargetState?.();
    if (!target) return false;

    dragging = true;
    activeHandle = hitInfo.handle;
    activePointerId = event.pointerId;
    dragOrigin.copy(target.origin);
    Object.assign(dragStartTransform, normalizePropTransform(target.transform));
    propTransformToQuat(dragStartTransform, dragStartQuat);
    dragStartNDC.set(hitInfo.ndc.x, hitInfo.ndc.y);
    useEdgeRotateFallback = false;

    raycaster.setFromCamera(dragStartNDC, camera);

    if (mode === 'translate') {
      if (AXIS_VECTORS[activeHandle]) {
        dragAxis.copy(AXIS_VECTORS[activeHandle]);
        camera.getWorldDirection(tmpVecA);
        tmpVecB.crossVectors(tmpVecA, dragAxis);
        if (tmpVecB.lengthSq() < 1e-5) {
          tmpVecB.set(0, 1, 0).cross(dragAxis);
        }
        tmpVecC.crossVectors(dragAxis, tmpVecB).normalize();
        dragPlane.setFromNormalAndCoplanarPoint(tmpVecC, dragOrigin);
        if (!raycaster.ray.intersectPlane(dragPlane, dragStartHit)) {
          dragStartHit.copy(dragOrigin);
        }
      } else if (PLANE_NORMALS[activeHandle]) {
        dragPlane.setFromNormalAndCoplanarPoint(PLANE_NORMALS[activeHandle], dragOrigin);
        if (!raycaster.ray.intersectPlane(dragPlane, dragStartHit)) {
          dragStartHit.copy(dragOrigin);
        }
      }
    } else if (mode === 'rotate') {
      dragAxis.copy(AXIS_VECTORS[activeHandle]);
      dragPlane.setFromNormalAndCoplanarPoint(dragAxis, dragOrigin);
      const viewDot = Math.abs(raycaster.ray.direction.dot(dragAxis));
      if (viewDot < 0.2 || !raycaster.ray.intersectPlane(dragPlane, dragStartHit)) {
        useEdgeRotateFallback = true;
        // Tangent on ring at hit point projected onto screen
        tmpVecA.copy(hitInfo.hit.point).sub(dragOrigin);
        tmpVecB.crossVectors(dragAxis, tmpVecA);
        if (tmpVecB.lengthSq() < 1e-5) {
          tmpVecB.set(0, 1, 0);
        } else {
          tmpVecB.normalize();
        }
        projectDirectionToNDC(hitInfo.hit.point, tmpVecB, dragStartScreenDir);
      }
    } else if (mode === 'scale') {
      if (AXIS_VECTORS[activeHandle]) {
        projectDirectionToNDC(dragOrigin, AXIS_VECTORS[activeHandle], dragStartScreenDir);
      } else {
        // Center uniform hub: drag right/up scales up, left/down scales down
        dragStartScreenDir.set(0.7071, 0.7071);
      }
    }

    try {
      domElement.setPointerCapture(event.pointerId);
    } catch {
      // ignore if capture is unavailable
    }
    domElement.style.cursor = 'grabbing';
    updateVisualHighlight();
    onDragStateChange?.(true);
    return true;
  }

  function updateDrag(event) {
    if (!dragging) return;
    const ndc = clientToStageNDC(event.clientX, event.clientY);
    pointerNDC.set(ndc.x, ndc.y);
    raycaster.setFromCamera(pointerNDC, camera);

    const next = { ...dragStartTransform };

    if (mode === 'translate') {
      if (raycaster.ray.intersectPlane(dragPlane, dragCurrHit)) {
        tmpVecA.subVectors(dragCurrHit, dragStartHit);
        if (AXIS_VECTORS[activeHandle]) {
          const distAlong = tmpVecA.dot(dragAxis);
          next.dx = dragStartTransform.dx + dragAxis.x * distAlong;
          next.dy = dragStartTransform.dy + dragAxis.y * distAlong;
          next.dz = dragStartTransform.dz + dragAxis.z * distAlong;
        } else if (PLANE_NORMALS[activeHandle]) {
          if (activeHandle !== 'YZ') next.dx = dragStartTransform.dx + tmpVecA.x;
          if (activeHandle !== 'XZ') next.dy = dragStartTransform.dy + tmpVecA.y;
          if (activeHandle !== 'XY') next.dz = dragStartTransform.dz + tmpVecA.z;
        }
      }
    } else if (mode === 'rotate') {
      let angle = 0;
      if (useEdgeRotateFallback) {
        const dxNdc = pointerNDC.x - dragStartNDC.x;
        const dyNdc = pointerNDC.y - dragStartNDC.y;
        const proj = dxNdc * dragStartScreenDir.x + dyNdc * dragStartScreenDir.y;
        angle = proj * 3.4;
      } else if (raycaster.ray.intersectPlane(dragPlane, dragCurrHit)) {
        tmpVecA.subVectors(dragStartHit, dragOrigin);
        tmpVecB.subVectors(dragCurrHit, dragOrigin);
        if (tmpVecA.lengthSq() > 1e-6 && tmpVecB.lengthSq() > 1e-6) {
          tmpVecA.normalize();
          tmpVecB.normalize();
          tmpVecC.crossVectors(tmpVecA, tmpVecB);
          angle = Math.atan2(tmpVecC.dot(dragAxis), THREE.MathUtils.clamp(tmpVecA.dot(tmpVecB), -1, 1));
        }
      }
      dragRotQuat.setFromAxisAngle(dragAxis, angle);
      dragFinalQuat.copy(dragRotQuat).multiply(dragStartQuat);
      quatToPropTransformEuler(dragFinalQuat, next);
    } else if (mode === 'scale') {
      const dxNdc = pointerNDC.x - dragStartNDC.x;
      const dyNdc = pointerNDC.y - dragStartNDC.y;
      const proj = dxNdc * dragStartScreenDir.x + dyNdc * dragStartScreenDir.y;
      const factor = Math.exp(proj * 2.2);
      next.scale = THREE.MathUtils.clamp(dragStartTransform.scale * factor, MIN_PROP_SCALE, MAX_PROP_SCALE);
      const visualFactor = THREE.MathUtils.clamp(next.scale / Math.max(dragStartTransform.scale, 1e-3), 0.55, 1.85);
      scaleArmsGroup.scale.setScalar(visualFactor);
    }

    onTransformChange?.(normalizePropTransform(next));
  }

  function endDrag(commit = true) {
    if (!dragging) return;
    if (activePointerId !== null) {
      try {
        if (domElement.hasPointerCapture?.(activePointerId)) {
          domElement.releasePointerCapture(activePointerId);
        }
      } catch {
        // ignore
      }
    }
    dragging = false;
    activeHandle = null;
    activePointerId = null;
    scaleArmsGroup.scale.setScalar(1);
    domElement.style.cursor = hoveredHandle ? 'grab' : '';
    updateVisualHighlight();
    onDragStateChange?.(false);
    if (commit) onTransformCommit?.();
  }

  function handlePointerDown(event) {
    if (!enabled || event.button !== 0) return false;
    const hitInfo = hitTest(event.clientX, event.clientY);
    if (!hitInfo) return false;
    return startDrag(event, hitInfo);
  }

  function handleWindowPointerMove(event) {
    if (dragging) {
      updateDrag(event);
    }
  }

  function handleCanvasPointerMove(event) {
    if (dragging) return;
    if (!enabled) {
      if (hoveredHandle) {
        hoveredHandle = null;
        domElement.style.cursor = '';
        updateVisualHighlight();
      }
      return;
    }
    const hitInfo = hitTest(event.clientX, event.clientY);
    const nextHover = hitInfo ? hitInfo.handle : null;
    if (nextHover !== hoveredHandle) {
      hoveredHandle = nextHover;
      domElement.style.cursor = hoveredHandle ? 'grab' : '';
      updateVisualHighlight();
    }
  }

  function handlePointerUp(event) {
    if (!dragging) return;
    if (activePointerId !== null && event.pointerId !== activePointerId) return;
    endDrag(true);
  }

  domElement.addEventListener('pointermove', handleCanvasPointerMove);
  window.addEventListener('pointermove', handleWindowPointerMove, true);
  window.addEventListener('pointerup', handlePointerUp, true);
  window.addEventListener('pointercancel', handlePointerUp, true);

  function setEnabled(next) {
    const val = Boolean(next);
    if (val === enabled) return;
    enabled = val;
    if (!enabled) {
      if (dragging) endDrag(false);
      hoveredHandle = null;
      domElement.style.cursor = '';
      gizmoRoot.visible = false;
      updateVisualHighlight();
    }
  }

  function render(renderer) {
    if (!syncPose()) return;
    const prevAutoClear = renderer.autoClear;
    const prevShadow = renderer.shadowMap.enabled;
    const prevTone = renderer.toneMapping;
    renderer.autoClear = false;
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(null);
    renderer.clearDepth();
    renderer.render(gizmoScene, camera);
    renderer.toneMapping = prevTone;
    renderer.shadowMap.enabled = prevShadow;
    renderer.autoClear = prevAutoClear;
  }

  return {
    setMode,
    getMode: () => mode,
    setEnabled,
    isEnabled: () => enabled,
    isDragging: () => dragging,
    isHovered: () => hoveredHandle !== null,
    handlePointerDown,
    render,
    getOrigin: () => tmpOrigin.copy(gizmoRoot.position),
  };
}
