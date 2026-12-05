import * as THREE from 'three';
import { smoothstep } from './utils.js';

export const MEADOW_CIRCLE = { x: -8.88, z: -2.65, radiusX: 6.30, radiusZ: 4.70 };
export const INNER_MEADOW_CIRCLE = { x: -11.36, z: -3.65, radiusX: 3.38, radiusZ: 2.60, angle: -0.526 };
export const MEADOW_CRANE_DURATION = 2.6;

// Ground waypoints traced from the two loops in the Act 13 camera view.
const LEFT_WAYPOINTS = [
  [-9.58, 2.77], [-10.60, 2.72], [-11.84, 2.43], [-12.85, 2.40],
  [-13.09, 2.77], [-12.76, 3.08], [-11.95, 3.13], [-10.75, 3.08],
];
const RIGHT_WAYPOINTS = [
  [-1.70, 1.35], [-0.89, 0.31], [-0.49, -1.67], [-0.57, -3.34], [-1.10, -3.32],
  [-1.63, -1.68], [-1.98, -0.24], [-2.70, 0.78], [-3.69, 1.50], [-3.96, 2.09],
  [-3.29, 2.28], [-2.32, 2.05],
];

export function createMeadowWalk(side) {
  const left = side === 'left';
  const waypoints = left ? LEFT_WAYPOINTS : RIGHT_WAYPOINTS;
  const curve = new THREE.CatmullRomCurve3(waypoints.map(([x, z]) => new THREE.Vector3(x, 0, z)), true);
  const tangent = new THREE.Vector3();
  const home = curve.getPoint(0);
  const length = curve.getLength();
  const duration = length / (left ? 0.84 : 1.03);
  const pause = left ? 8 : 9.5;
  const firstStep = left ? 1 : 2.4;
  const cycle = duration + pause;

  function sample(time, position) {
    const sinceStart = Math.max(0, time - firstStep);
    const reverse = Math.floor(sinceStart / cycle) % 2 === 1;
    const progress = Math.min(1, (sinceStart % cycle) / duration);
    const ramp = 0.075;
    // Constant speed between a short acceleration and deceleration at the resting point.
    const end = 1 - progress;
    const distance = progress < ramp ? progress * progress / (2 * ramp)
      : end < ramp ? 1 - ramp - end * end / (2 * ramp)
        : progress - ramp / 2;
    const along = distance / (1 - ramp);
    const u = reverse ? 1 - along : along;
    curve.getPointAt(u, position);
    curve.getTangentAt(u, tangent);
    const facing = reverse ? -1 : 1;
    const motion = smoothstep(0, ramp, Math.min(progress, end));
    return {
      yaw: Math.atan2(tangent.x * facing, tangent.z * facing),
      blend: motion * 0.55,
      phase: along * length * 12,
    };
  }

  return { home, sample };
}

export function createMeadowCircleAct(setGrassCircleAmount, setInnerGrassCircleAmount) {
  let active = false;
  let innerActive = false;
  let progress = 0;
  let innerProgress = 0;

  function update(dt) {
    const step = dt / MEADOW_CRANE_DURATION;
    progress = active ? Math.min(1, progress + step) : Math.max(0, progress - step);
    setGrassCircleAmount(smoothstep(0.12, 0.80, progress));
    innerProgress = THREE.MathUtils.clamp(innerProgress + (innerActive ? dt : -dt) / 0.72, 0, 1);
    setInnerGrassCircleAmount(smoothstep(0, 1, innerProgress));
  }

  function setMode(visible, { inner = false, instant = false } = {}) {
    active = Boolean(visible);
    innerActive = active && inner;
    if (instant) {
      progress = active ? 1 : 0;
      innerProgress = innerActive ? 1 : 0;
      update(0);
    }
  }

  return { setMode, update };
}
