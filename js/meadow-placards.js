import * as THREE from 'three';
import { MEADOW_CRANE_DURATION } from './meadow-circle-act.js';
import { createMeadowWarningSign } from './meadow-warning-sign.js';
import {
  copyPropTransform,
  createIdentityPropTransform,
  dampPropTransform,
  markPropGroup,
  normalizePropTransform,
  propTransformToQuat,
} from './prop-transforms.js';
import { getTerrainHeight, smoothstep } from './utils.js';

const DEMO_PLACARDS = [
  { id: 'meadowMathBlaster', face: 'mathBlaster', label: 'Math Blaster 展板', x: -12.77, z: -2.10, scale: 4.4, pitch: -0.63, yaw: 0.40, roll: 0.08 },
  { id: 'meadowLingoLegend', face: 'lingoLegend', label: 'Lingo Legend 展板', x: -12.24, z: -3.40, scale: 5.2, pitch: -0.64, yaw: 0.30, roll: -0.06 },
  { id: 'meadowIphone', face: 'iphone', label: '拼多多 iPhone 展板', x: -10.76, z: -2.81, scale: 5.65, pitch: -0.91, yaw: 0.29, roll: 0.11 },
];
const WARNING_PLACARD = {
  id: 'lusoryAttitudeSign', label: 'Lusory attitude 警示牌', warning: true,
  // The board center is offset so the stake strikes the inner ring's right edge.
  x: -8.108, z: -4.742, scale: 1, pitch: -0.80, yaw: 0.06, roll: -0.14,
};
export const MEADOW_PLACARDS = [...DEMO_PLACARDS, WARNING_PLACARD];

const FIRST_DROP_DELAY = MEADOW_CRANE_DURATION + 0.17 - 1;
const DROP_INTERVAL = 0.23;
const FALL_DURATION = 1.02;
const SETTLE_DURATION = 0.36;
const END_TIME = FIRST_DROP_DELAY + DROP_INTERVAL * (DEMO_PLACARDS.length - 1) + FALL_DURATION + SETTLE_DURATION;
const WARNING_DELAY = 0.15;
const WARNING_END_TIME = WARNING_DELAY + FALL_DURATION + SETTLE_DURATION;
const UPRIGHT_DURATION = 0.78;

export function createMeadowPlacards(clonePlacard) {
  const group = new THREE.Group();
  group.name = 'Act13MeadowPlacards';
  const rotation = new THREE.Euler(0, 0, 0, 'YXZ');
  const restRotation = new THREE.Quaternion();
  const propRotation = new THREE.Quaternion();
  const uprightMount = new THREE.Quaternion();
  const restTip = new THREE.Vector3();
  const rotatedTip = new THREE.Vector3();
  const boards = new Map();
  let active = false;
  let time = 0;
  let warningActive = false;
  let warningTime = 0;
  let tabletTarget = false;
  let uprightProgress = 0;

  for (const [index, def] of MEADOW_PLACARDS.entries()) {
    const parts = def.warning ? createMeadowWarningSign() : clonePlacard(def.face);
    if (!parts) continue;
    const { panel, stake, stakeLength, setTablet, updateTablet } = parts;
    const root = markPropGroup(new THREE.Group(), def.id);
    root.name = def.id;
    root.visible = false;

    // Keep the original attachment point while giving the stake a near-vertical landing pose.
    const mount = new THREE.Group();
    mount.position.copy(stake.position);
    mount.position.y += stakeLength / 2;
    restRotation.setFromEuler(rotation.set(def.pitch, def.yaw, def.roll));
    mount.quaternion.copy(restRotation).invert()
      .multiply(propRotation.setFromEuler(rotation.set(0, def.yaw, def.roll * 0.35)));
    stake.position.set(0, -stakeLength / 2, 0);
    mount.add(stake);
    const tip = new THREE.Vector3(0, -stakeLength, 0).applyQuaternion(mount.quaternion).add(mount.position);
    root.add(panel, mount);
    group.add(root);
    boards.set(def.id, {
      def, root, tip, stakeLength, mount, setTablet, updateTablet,
      initialMountRotation: def.warning ? mount.quaternion.clone() : null,
      delay: def.warning ? WARNING_DELAY : FIRST_DROP_DELAY + index * DROP_INTERVAL,
      fallHeight: def.warning ? 9 : 8.8 + index * 0.45,
      current: createIdentityPropTransform(), target: createIdentityPropTransform(),
    });
  }
  const firstBoard = DEMO_PLACARDS.map(({ id }) => boards.get(id)).find(Boolean);
  const firstTouchdown = firstBoard ? firstBoard.delay + FALL_DURATION : 0;
  const warningBoard = boards.get(WARNING_PLACARD.id);

  function update(dt) {
    time = active ? Math.min(END_TIME, time + dt) : Math.max(0, time - dt * 1.6);
    warningTime = warningActive ? Math.min(WARNING_END_TIME, warningTime + dt) : Math.max(0, warningTime - dt * 1.6);
    const showTablet = tabletTarget && warningTime >= WARNING_DELAY + FALL_DURATION;
    if (!tabletTarget || showTablet) {
      uprightProgress = THREE.MathUtils.clamp(uprightProgress + (tabletTarget ? dt : -dt) / UPRIGHT_DURATION, 0, 1);
    }
    warningBoard?.setTablet(showTablet);
    warningBoard?.updateTablet(dt);
    for (const { def, root, tip, stakeLength, mount, initialMountRotation, delay, fallHeight, current, target } of boards.values()) {
      const boardTime = def.warning ? warningTime : time;
      root.visible = boardTime >= delay;
      if (!root.visible) continue;
      if (dt > 0) dampPropTransform(current, target, 8, dt);

      const fall = THREE.MathUtils.clamp((boardTime - delay) / FALL_DURATION, 0, 1);
      const settle = THREE.MathUtils.clamp((boardTime - delay - FALL_DURATION) / SETTLE_DURATION, 0, 1);
      const wobble = Math.sin(2 * Math.PI * settle) * (1 - settle);
      const drift = 1 - fall;
      const scale = def.scale * current.scale;

      propTransformToQuat(current, propRotation);
      rotation.set(def.pitch, def.yaw, def.roll);
      root.quaternion.copy(propRotation).multiply(restRotation.setFromEuler(rotation));
      restTip.copy(tip).applyQuaternion(root.quaternion).multiplyScalar(scale);
      const tipX = def.x + current.dx + restTip.x - drift * Math.sign(def.roll) * 0.44;
      const tipZ = def.z + current.dz + restTip.z - drift * 0.36;

      // Follow the tip through the fall, then keep it fixed horizontally as it sinks into the soil.
      let lean = 1;
      let straightenWobble = 0;
      rotatedTip.copy(tip);
      if (def.warning) {
        lean = 1 - smoothstep(0.12, 1, uprightProgress);
        const envelope = 4 * uprightProgress * (1 - uprightProgress);
        straightenWobble = Math.sin(uprightProgress * Math.PI * 3) * envelope * 0.14;
        mount.quaternion.slerpQuaternions(initialMountRotation, uprightMount, 1 - lean);
        rotatedTip.set(0, -stakeLength, 0).applyQuaternion(mount.quaternion).add(mount.position);
      }
      rotation.set(
        def.pitch * lean + drift * Math.PI * 1.12 + wobble * 0.12 + straightenWobble * 0.4,
        def.yaw * lean + drift * 0.46,
        def.roll * lean + drift * 0.31 + wobble * 0.06 + straightenWobble,
      );
      root.quaternion.copy(propRotation).multiply(restRotation.setFromEuler(rotation));
      rotatedTip.applyQuaternion(root.quaternion).multiplyScalar(scale);
      const depth = Math.min(0.15, stakeLength * scale * 0.23) * (1 - (1 - settle) ** 3);
      const tipY = getTerrainHeight(tipX, tipZ) + current.dy + fallHeight * (1 - fall * fall) - depth;
      root.position.set(tipX - rotatedTip.x, tipY - rotatedTip.y, tipZ - rotatedTip.z);
      root.scale.setScalar(scale);
      root.updateMatrixWorld(true);
    }
  }

  function setProps(props, { instant = false } = {}) {
    if (!active) return;
    for (const { def, current, target, delay } of boards.values()) {
      if (def.warning && !warningActive) continue;
      copyPropTransform(target, normalizePropTransform(props?.[def.id]));
      if (instant || (def.warning && warningTime < delay)) copyPropTransform(current, target);
    }
    if (instant) update(0);
  }

  function setMode(mode, { instant = false, props, warning } = {}) {
    const wasActive = active;
    const hadWarning = warningActive;
    active = mode === 'drop' || mode === 'planted';
    warningActive = active && Boolean(warning);
    tabletTarget = warningActive && warning === 'tablet';
    if (instant) {
      warningTime = warningActive ? WARNING_END_TIME : 0;
      uprightProgress = tabletTarget ? 1 : 0;
      warningBoard?.setTablet(tabletTarget, { instant: true });
    } else if (warningActive && !hadWarning) {
      warningTime = tabletTarget ? WARNING_END_TIME : 0;
      if (!tabletTarget) uprightProgress = 0;
    }
    if (!tabletTarget && !instant) warningBoard?.setTablet(false);
    if (active) {
      if (instant) time = END_TIME;
      else if (!wasActive) time = mode === 'planted' ? END_TIME : 0;
      setProps(props, { instant: instant || !wasActive });
    } else if (instant) {
      time = 0;
      update(0);
    }
  }

  return {
    group, setMode, setProps, update,
    getObject: id => boards.get(id)?.root ?? null,
    hasTouchedDown: () => active && time >= firstTouchdown,
  };
}
