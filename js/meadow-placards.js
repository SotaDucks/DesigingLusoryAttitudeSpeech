import * as THREE from 'three';
import { BOARD_ERASE_DURATION, BOARD_WIPE_DURATION } from './board-wipe.js';
import { MEADOW_CRANE_DURATION } from './meadow-circle-act.js';
import { DIAGRAM_LABEL_FADE_DURATION, DIAGRAM_STAMP_FADE_DURATION, createMeadowWarningSign } from './meadow-warning-sign.js';
import {
  copyPropTransform,
  createIdentityPropTransform,
  dampPropTransform,
  markPropGroup,
  normalizePropTransform,
  propTransformToQuat,
} from './prop-transforms.js';
import { getTerrainHeight } from './utils.js';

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
const WARNING_DIAGRAM_END_TIME = WARNING_END_TIME + BOARD_WIPE_DURATION;
const WARNING_SERIOUS_GAME_END_TIME = WARNING_DIAGRAM_END_TIME + DIAGRAM_LABEL_FADE_DURATION;
const WARNING_END_TIMES = {
  printed: WARNING_END_TIME,
  fourOrders: WARNING_DIAGRAM_END_TIME,
  fourOrdersSeriousGame: WARNING_SERIOUS_GAME_END_TIME,
  fourOrdersMeaningfulGaming: WARNING_SERIOUS_GAME_END_TIME + DIAGRAM_STAMP_FADE_DURATION,
};

export async function createMeadowPlacards(clonePlacard) {
  const warningSign = await createMeadowWarningSign();
  const group = new THREE.Group();
  group.name = 'Act13MeadowPlacards';
  const rotation = new THREE.Euler(0, 0, 0, 'YXZ');
  const restRotation = new THREE.Quaternion();
  const propRotation = new THREE.Quaternion();
  const uprightMountRotation = new THREE.Quaternion();
  const restTip = new THREE.Vector3();
  const rotatedTip = new THREE.Vector3();
  const boards = new Map();
  let active = false;
  let time = 0;
  let warningTime = 0;
  let warningTargetTime = 0;

  for (const [index, def] of MEADOW_PLACARDS.entries()) {
    const parts = def.warning ? warningSign : clonePlacard(def.face);
    if (!parts) continue;
    const { panel, stake, stakeLength } = parts;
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
      def, root, tip, stakeLength, mount,
      plantedMountRotation: def.warning ? mount.quaternion.clone() : null,
      delay: def.warning ? WARNING_DELAY : FIRST_DROP_DELAY + index * DROP_INTERVAL,
      fallHeight: def.warning ? 9 : 8.8 + index * 0.45,
      current: createIdentityPropTransform(), target: createIdentityPropTransform(),
    });
  }
  const firstBoard = DEMO_PLACARDS.map(({ id }) => boards.get(id)).find(Boolean);
  const firstTouchdown = firstBoard ? firstBoard.delay + FALL_DURATION : 0;

  function update(dt) {
    time = active ? Math.min(END_TIME, time + dt) : Math.max(0, time - dt * 1.6);
    warningTime = warningTime < warningTargetTime
      ? Math.min(warningTargetTime, warningTime + dt)
      : Math.max(warningTargetTime, warningTime - dt * (warningTargetTime === 0 ? 1.6 : 1));
    const diagramTime = Math.max(0, warningTime - WARNING_END_TIME);
    warningSign.setDiagramTime?.(diagramTime);

    for (const { def, root, tip, stakeLength, mount, plantedMountRotation, delay, fallHeight, current, target } of boards.values()) {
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

      // Pivot about the planted tip as the warning sign straightens and its face is wiped.
      let lean = 1;
      let sway = 0;
      rotatedTip.copy(tip);
      if (def.warning) {
        const phase = Math.min(1, diagramTime / BOARD_ERASE_DURATION);
        lean = 1 - THREE.MathUtils.smoothstep(phase, 0, 1);
        sway = Math.sin(2 * Math.PI * phase) * (4 * phase * (1 - phase)) * 0.17;
        mount.quaternion.slerpQuaternions(plantedMountRotation, uprightMountRotation, 1 - lean);
        rotatedTip.set(0, -stakeLength, 0).applyQuaternion(mount.quaternion).add(mount.position);
      }
      rotation.set(
        def.pitch * lean + drift * Math.PI * 1.12 + wobble * 0.12 + sway * 0.32,
        def.yaw + drift * 0.46,
        def.roll * lean + drift * 0.31 + wobble * 0.06 + sway,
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
      if (def.warning && warningTargetTime === 0) continue;
      copyPropTransform(target, normalizePropTransform(props?.[def.id]));
      if (instant || (def.warning && warningTime < delay)) copyPropTransform(current, target);
    }
    if (instant) update(0);
  }

  function setMode(mode, { instant = false, props, warning } = {}) {
    const wasActive = active;
    active = mode === 'drop' || mode === 'planted';
    warningTargetTime = active ? (WARNING_END_TIMES[warning] ?? 0) : 0;
    if (instant) warningTime = warningTargetTime;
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
