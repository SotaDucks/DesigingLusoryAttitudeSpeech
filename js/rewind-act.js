import * as THREE from 'three';
import { smoothstep } from './utils.js';

export const REWIND_DURATION = 1.60;
export const REWIND_HOLD_DURATION = 0;
export const REWIND_TOTAL_DURATION = REWIND_DURATION + REWIND_HOLD_DURATION;

// Ordered reverse keyframes of the speech's key 3D scene actions (Act 17 -> Act 1, skipping Act 2).
// Each beat carries its target act id (for reading saved camera/props) and normalized time u in [0, 1].
const REWIND_CAMERA_KEYS = [
  { u: 0.00, actId: '17' }, // Start: Four Orders of Design close-up (replaced live by current camera)
  { u: 0.19, actId: '14' }, // Aerial meadow crop circle + warning sign
  { u: 0.38, actId: '11' }, // Fallen book + Bogost/iPhone signs + Broccoli stage
  { u: 0.57, actId: '6' },  // PULLSH wooden door open -> closed
  { u: 0.77, actId: '4' },  // Open hardcover spread -> closed -> carriers exit
  { u: 1.00, actId: '1' },  // Glide straight into Act 1 framing -> seamless handoff into Game Boy zoom (no pause!)
];

// Discrete 3D scene action stages triggered in reverse chronological order during the 1.60s rewind.
// Text is intentionally untouched (not rewound), and Act 2 self-intro is skipped.
const REWIND_ACTION_STAGES = [
  // Unwipe Four Orders diagram & retract inner crop circle
  { u: 0.00, id: 'meadowUnwipe' },
  // Retract giant meadow placards & close outer crop circle into lush tall grass
  { u: 0.15, id: 'meadowClose' },
  // Flash fallen book stage with Bogost/iPhone signs & Chocolate Broccoli standing on page
  { u: 0.30, id: 'broccoliStage' },
  // Drop right sign, flip left sign, launch Chocolate Broccoli back off the book!
  { u: 0.38, id: 'broccoliExit' },
  // PULLSH wooden door wide open
  { u: 0.48, id: 'doorOpen' },
  // Swing PULLSH wooden door shut!
  { u: 0.54, id: 'doorClose' },
  // Open hardcover book spread
  { u: 0.63, id: 'bookOpen' },
  // Snap hardcover book shut
  { u: 0.70, id: 'bookClose' },
  // Carriers dash away with book
  { u: 0.76, id: 'bookExit' },
  // Return cleanly to Act 1 hero cover state (Game Boy mini-game + Grasshopper playing)
  { u: 0.86, id: 'coverSettle' },
];

function easeInOutQuad(t) {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/**
 * Orchestrates Act 18's blazing-fast 0.80s visual 3D action rewind from Act 17 back to Act 1's Cover Shot.
 * Rewinds all key 3D scene actions (Four Orders board unwipe -> aerial meadow placards & crop circles ->
 * protest signs & Chocolate Broccoli -> PULLSH wooden door -> hardcover book & carriers -> Game Boy portrait ->
 * Act 1 Cover) without flashing intermediate text layers.
 */
export function createRewindAct({
  getActSnapshot,
  computeCameraPoseFromScene,
  controllers,
}) {
  let active = false;
  let finished = true;
  let elapsed = 0;
  let lastStageIdx = -1;
  let waypoints = [];
  let targetActData = null;
  let onCompleteCallback = null;

  const tmpDirA = new THREE.Vector3();
  const tmpDirB = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();

  function buildWaypoints(fromPos, fromDir, fromFov, targetPos, targetDir, targetFov) {
    waypoints = REWIND_CAMERA_KEYS.map((key, idx) => {
      if (idx === 0) {
        return {
          u: 0,
          pos: fromPos.clone(),
          dir: fromDir.clone().normalize(),
          fov: fromFov,
        };
      }
      if (idx === REWIND_CAMERA_KEYS.length - 1) {
        return {
          u: key.u,
          pos: targetPos.clone(),
          dir: targetDir.clone().normalize(),
          fov: targetFov,
        };
      }
      const snap = getActSnapshot(key.actId);
      const pose = computeCameraPoseFromScene(snap.scene);
      return {
        u: key.u,
        pos: pose.pos,
        dir: pose.dir,
        fov: pose.fov,
      };
    });
  }

  function applyStage(stageId, sceneElapsed) {
    const { gameboy, grasshopper, bookAct, broccoliAct, meadowCircleAct, meadowPlacards } = controllers();
    const actProps = id => getActSnapshot(id).props;

    switch (stageId) {
      case 'meadowUnwipe':
        meadowCircleAct?.setMode(true, { inner: false, instant: false });
        meadowPlacards?.setMode('planted', { instant: false, props: actProps('14'), warning: 'printed' });
        break;

      case 'meadowClose':
        meadowCircleAct?.setMode(false, { inner: false, instant: false });
        meadowPlacards?.setMode(undefined, { instant: false, props: {}, warning: undefined });
        break;

      case 'broccoliStage':
        meadowCircleAct?.setMode(false, { inner: false, instant: true });
        meadowPlacards?.setMode(undefined, { instant: true, props: {}, warning: undefined });
        bookAct?.setMode('fallen', {
          instant: true,
          signMode: 'iphone',
          rightSignMode: 'bogost',
          grasshopperMode: undefined,
          props: actProps('11'),
        });
        broccoliAct?.setMode('active', { instant: true, props: actProps('7').broccoli });
        break;

      case 'broccoliExit':
        bookAct?.setMode('fallen', {
          instant: false,
          signMode: 'mathBlaster',
          rightSignMode: undefined,
          grasshopperMode: undefined,
          props: actProps('8'),
        });
        broccoliAct?.setMode('hidden', { instant: false });
        break;

      case 'doorOpen':
        broccoliAct?.setMode('hidden', { instant: true });
        bookAct?.setMode('doorOpen', {
          instant: true,
          signMode: undefined,
          rightSignMode: undefined,
          grasshopperMode: undefined,
          props: actProps('6'),
        });
        break;

      case 'doorClose':
        bookAct?.setMode('door', {
          instant: false,
          signMode: undefined,
          rightSignMode: undefined,
          grasshopperMode: undefined,
          props: actProps('5'),
        });
        break;

      case 'bookOpen':
        bookAct?.setMode('open', {
          instant: true,
          signMode: undefined,
          rightSignMode: undefined,
          grasshopperMode: undefined,
          props: actProps('4'),
        });
        break;

      case 'bookClose':
        bookAct?.setMode('closed', {
          instant: false,
          signMode: undefined,
          rightSignMode: undefined,
          grasshopperMode: undefined,
          props: actProps('3'),
        });
        break;

      case 'bookExit':
        bookAct?.setMode('hidden', { instant: false });
        break;

      case 'coverSettle': {
        const finalProps = targetActData?.props ?? actProps('1');
        bookAct?.setMode('hidden', { instant: true });
        broccoliAct?.setMode('hidden', { instant: true });
        meadowCircleAct?.setMode(false, { inner: false, instant: true });
        meadowPlacards?.setMode(undefined, { instant: true, props: {}, warning: undefined });
        gameboy?.setPropTransform(finalProps.gameboy, { instant: true });
        gameboy?.setScreenMode('game', { instant: true });
        gameboy?.setCloseupFactor(0);
        grasshopper?.setPropTransform(finalProps.playerGrasshopper, { instant: true });
        grasshopper?.setMode(undefined, { instant: true });
        gameboy?.update(0, sceneElapsed);
        break;
      }
    }
  }

  function start({ fromPos, fromDir, fromFov, targetPos, targetDir, targetFov, targetData, sceneElapsed = 0, onComplete = null }) {
    active = true;
    finished = false;
    elapsed = 0;
    lastStageIdx = -1;
    targetActData = targetData;
    onCompleteCallback = onComplete;
    buildWaypoints(fromPos, fromDir, fromFov, targetPos, targetDir, targetFov);
    // Fire stage 0 immediately on frame 0 so rewind begins instantaneously
    lastStageIdx = 0;
    applyStage(REWIND_ACTION_STAGES[0].id, sceneElapsed);
  }

  function cancel({ snapToCover = false, sceneElapsed = 0 } = {}) {
    if (!active && finished) return;
    active = false;
    finished = true;
    elapsed = REWIND_TOTAL_DURATION;
    onCompleteCallback = null;
    if (snapToCover) {
      applyStage('coverSettle', sceneElapsed);
    }
  }

  /**
   * Advances the 1.60s rewind + 0.30s hold at the Act 1 cover pose, evaluates interpolated camera pose/FOV,
   * triggers reverse 3D stages, and fires `onComplete` right at t = 1.90s to hand off into the Game Boy zoom!
   */
  function update(dt, sceneElapsed, baseLookDist, outCamPos, outLookAt, { isRoaming = false } = {}) {
    if (!active) {
      return { active: false, fov: null, scrimScale: 1, controllerDtScale: 1 };
    }
    if (isRoaming) {
      cancel({ snapToCover: true, sceneElapsed });
      return { active: false, fov: null, scrimScale: 1, controllerDtScale: 1 };
    }

    elapsed = Math.min(REWIND_TOTAL_DURATION, elapsed + dt);
    const u = THREE.MathUtils.clamp(elapsed / REWIND_DURATION, 0, 1);

    // Fire any reverse 3D action stage whose threshold we just crossed
    while (lastStageIdx + 1 < REWIND_ACTION_STAGES.length && u >= REWIND_ACTION_STAGES[lastStageIdx + 1].u) {
      lastStageIdx++;
      applyStage(REWIND_ACTION_STAGES[lastStageIdx].id, sceneElapsed);
    }

    // Interpolate camera position, look direction, and FOV cleanly between surrounding keyframes
    // During the 0.30s hold (elapsed in [1.60, 1.90]), u stays clamped at 1.0 -> rock-steady at Act 1 cover pose!
    let segIdx = 0;
    for (let i = 0; i < waypoints.length - 1; i++) {
      if (u >= waypoints[i].u) segIdx = i;
    }
    const a = waypoints[segIdx];
    const b = waypoints[Math.min(waypoints.length - 1, segIdx + 1)];
    const segSpan = Math.max(b.u - a.u, 1e-4);
    const segT = easeInOutQuad((u - a.u) / segSpan);

    outCamPos.lerpVectors(a.pos, b.pos, segT);
    tmpDirA.copy(a.dir);
    tmpDirB.copy(b.dir);
    tmpDir.lerpVectors(tmpDirA, tmpDirB, segT).normalize();
    outLookAt.copy(tmpDir).multiplyScalar(baseLookDist).add(outCamPos);

    const fov = THREE.MathUtils.lerp(a.fov, b.fov, segT);
    const scrimScale = smoothstep(0.84, 1.0, u);
    // Accelerate 3D controller updates (~4.8x) during rewind; normal 1.0x speed during the 0.30s pause at cover!
    const controllerDtScale = elapsed < REWIND_DURATION && u < 0.86 ? 4.8 : 1.0;

    if (elapsed >= REWIND_TOTAL_DURATION) {
      active = false;
      finished = true;
      const doneCb = onCompleteCallback;
      onCompleteCallback = null;
      if (doneCb) {
        doneCb({
          pos: outCamPos.clone(),
          dir: tmpDir.clone().normalize(),
          fov,
        });
      }
      return { active: false, fov, scrimScale: 1, controllerDtScale: 1 };
    }

    return { active: true, fov, scrimScale, controllerDtScale };
  }

  return {
    start,
    cancel,
    update,
    isActive: () => active,
    hasFinished: () => finished,
  };
}
