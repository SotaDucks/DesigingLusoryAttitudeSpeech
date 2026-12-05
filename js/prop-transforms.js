import * as THREE from 'three';
import { damp, lerp } from './utils.js';

export const MIN_PROP_SCALE = 0.25;
export const MAX_PROP_SCALE = 3.0;

export const IDENTITY_PROP_TRANSFORM = Object.freeze({
  dx: 0,
  dy: 0,
  dz: 0,
  rx: 0,
  ry: 0,
  rz: 0,
  scale: 1,
});

function finiteOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

export function createIdentityPropTransform() {
  return { dx: 0, dy: 0, dz: 0, rx: 0, ry: 0, rz: 0, scale: 1 };
}

export function normalizePropTransform(raw) {
  if (!raw || typeof raw !== 'object') {
    return createIdentityPropTransform();
  }
  return {
    dx: round4(THREE.MathUtils.clamp(finiteOr(raw.dx, 0), -25, 25)),
    dy: round4(THREE.MathUtils.clamp(finiteOr(raw.dy, 0), -10, 15)),
    dz: round4(THREE.MathUtils.clamp(finiteOr(raw.dz, 0), -25, 25)),
    rx: round4(finiteOr(raw.rx, 0)),
    ry: round4(finiteOr(raw.ry, 0)),
    rz: round4(finiteOr(raw.rz, 0)),
    scale: round4(THREE.MathUtils.clamp(finiteOr(raw.scale, 1), MIN_PROP_SCALE, MAX_PROP_SCALE)),
  };
}

export function copyPropTransform(target, source) {
  const s = source || IDENTITY_PROP_TRANSFORM;
  target.dx = finiteOr(s.dx, 0);
  target.dy = finiteOr(s.dy, 0);
  target.dz = finiteOr(s.dz, 0);
  target.rx = finiteOr(s.rx, 0);
  target.ry = finiteOr(s.ry, 0);
  target.rz = finiteOr(s.rz, 0);
  target.scale = THREE.MathUtils.clamp(finiteOr(s.scale, 1), MIN_PROP_SCALE, MAX_PROP_SCALE);
  return target;
}

export function isIdentityPropTransform(t, eps = 1e-4) {
  if (!t) return true;
  return (
    Math.abs(t.dx || 0) <= eps &&
    Math.abs(t.dy || 0) <= eps &&
    Math.abs(t.dz || 0) <= eps &&
    Math.abs(t.rx || 0) <= eps &&
    Math.abs(t.ry || 0) <= eps &&
    Math.abs(t.rz || 0) <= eps &&
    Math.abs((t.scale ?? 1) - 1) <= eps
  );
}

export function sanitizeActProps(rawProps) {
  const result = {};
  if (!rawProps || typeof rawProps !== 'object' || Array.isArray(rawProps)) {
    return result;
  }
  for (const [groupId, value] of Object.entries(rawProps)) {
    const normalized = normalizePropTransform(value);
    if (!isIdentityPropTransform(normalized)) {
      result[groupId] = normalized;
    }
  }
  return result;
}

const _eulerA = new THREE.Euler(0, 0, 0, 'YXZ');
const _eulerB = new THREE.Euler(0, 0, 0, 'YXZ');
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();

export function propTransformToQuat(t, outQuat) {
  _eulerA.set(t?.rx || 0, t?.ry || 0, t?.rz || 0, 'YXZ');
  return outQuat.setFromEuler(_eulerA);
}

export function quatToPropTransformEuler(quat, target) {
  _eulerA.setFromQuaternion(quat, 'YXZ');
  target.rx = round4(_eulerA.x);
  target.ry = round4(_eulerA.y);
  target.rz = round4(_eulerA.z);
  return target;
}

/**
 * Smoothly damps `current` toward `target` (position & uniform scale via exp damp,
 * rotation via shortest-arc quaternion slerp).
 */
export function dampPropTransform(current, target, lambda, dt) {
  if (dt <= 0) {
    return copyPropTransform(current, target);
  }
  current.dx = damp(current.dx, target.dx, lambda, dt);
  current.dy = damp(current.dy, target.dy, lambda, dt);
  current.dz = damp(current.dz, target.dz, lambda, dt);
  current.scale = damp(current.scale, target.scale, lambda, dt);

  _eulerA.set(current.rx, current.ry, current.rz, 'YXZ');
  _eulerB.set(target.rx, target.ry, target.rz, 'YXZ');
  _quatA.setFromEuler(_eulerA);
  _quatB.setFromEuler(_eulerB);
  const alpha = 1 - Math.exp(-lambda * dt);
  _quatA.slerp(_quatB, alpha);
  _eulerA.setFromQuaternion(_quatA, 'YXZ');
  current.rx = _eulerA.x;
  current.ry = _eulerA.y;
  current.rz = _eulerA.z;

  // Snap tiny trailing residuals so resting state settles cleanly
  if (
    Math.abs(current.dx - target.dx) < 1e-4 &&
    Math.abs(current.dy - target.dy) < 1e-4 &&
    Math.abs(current.dz - target.dz) < 1e-4 &&
    Math.abs(current.scale - target.scale) < 1e-4 &&
    _quatA.angleTo(_quatB) < 1e-4
  ) {
    copyPropTransform(current, target);
  }
  return current;
}

export function lerpPropTransform(a, b, alpha, out) {
  const t = THREE.MathUtils.clamp(alpha, 0, 1);
  out.dx = lerp(a.dx, b.dx, t);
  out.dy = lerp(a.dy, b.dy, t);
  out.dz = lerp(a.dz, b.dz, t);
  out.scale = lerp(a.scale, b.scale, t);
  _eulerA.set(a.rx, a.ry, a.rz, 'YXZ');
  _eulerB.set(b.rx, b.ry, b.rz, 'YXZ');
  _quatA.setFromEuler(_eulerA);
  _quatB.setFromEuler(_eulerB);
  _quatA.slerp(_quatB, t);
  _eulerA.setFromQuaternion(_quatA, 'YXZ');
  out.rx = _eulerA.x;
  out.ry = _eulerA.y;
  out.rz = _eulerA.z;
  return out;
}

/**
 * Tags an editable 3D prop group root so raycasts anywhere in its subtree resolve
 * cleanly to its canonical `propGroupId`.
 */
export function markPropGroup(object3d, groupId) {
  if (!object3d) return object3d;
  object3d.userData.propGroupId = groupId;
  return object3d;
}

export function findPropGroupId(object3d) {
  let cur = object3d;
  while (cur) {
    if (cur.userData && cur.userData.propGroupId) {
      return cur.userData.propGroupId;
    }
    cur = cur.parent;
  }
  return null;
}

export function isHierarchyVisible(object3d) {
  let cur = object3d;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/**
 * Visibility-safe raycast helper for meshes (e.g. signs/attachments that toggle `.visible`).
 * Hidden meshes never intercept raycasts, while visible ones remain selectable as part
 * of their parent prop group.
 */
export function visibilityCheckedRaycast(raycaster, intersects) {
  if (!isHierarchyVisible(this)) return;
  THREE.Mesh.prototype.raycast.call(this, raycaster, intersects);
}
