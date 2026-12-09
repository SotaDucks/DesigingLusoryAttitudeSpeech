import * as THREE from 'three';
import { damp, smoothstep } from './utils.js';

export const FINALE_ZOOM_DURATION = 1.00;
export const FINALE_GIF_REVEAL_DURATION = 0.50;
export const FINALE_POST_TOTAL = FINALE_GIF_REVEAL_DURATION;
export const FINALE_RETURN_DURATION = 1.35;

function easeInOutCubic(u) {
  const t = THREE.MathUtils.clamp(u, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Coordinates Act 19's crisp 0.50-second Game Boy finale:
 *   - Camera dives directly from Act 18's Cover Shot straight onto the Game Boy LCD screen,
 *     growing monotonically larger every frame.
 *   - In exact lockstep over the same 0.50s, the pixel grasshopper inside the DMG-01 LCD
 *     sprints rapidly across the course toward the checkered finish flagpole.
 *   - At t = 0.50s, the pixel grasshopper clears the stage ("STAGE CLEAR!") right as the
 *     Game Boy LCD fills 100% of the 16:9 presentation viewport!
 *
 * Fully compliant with AGENTS.md instant-jump & bidirectional transition invariants.
 */
export function createGameBoyFinaleAct(gameboy, endingOverlayEl = null) {
  let active = false;
  let mode = 'idle'; // 'idle' | 'entering' | 'resting' | 'leaving'
  let elapsed = 0;
  let postClearElapsed = 0;

  let sprintProgress = 0;
  let zoomProgress = 0;
  let closeupFactor = 0;
  let screenRoll = 0;
  let whiteAlpha = 0;
  let gifAlpha = 0;
  let leaveStartWhite = 0;
  let leaveStartGif = 0;

  const gifFrameEl = endingOverlayEl?.querySelector('.act18-gif-frame') ?? null;
  const gifImgEl = endingOverlayEl?.querySelector('.act18-gif-img') ?? null;

  if (gifImgEl) {
    const syncCropMode = () => {
      if (!gifImgEl.naturalWidth || !gifImgEl.naturalHeight) return;
      const ratio = gifImgEl.naturalWidth / gifImgEl.naturalHeight;
      // Uncropped 16:9 source GIF (~1.78) gets exact top/bottom crop; already-cropped (~2.32) fits flush.
      gifImgEl.classList.toggle('is-uncropped', ratio < 2.05);
    };
    gifImgEl.addEventListener('load', syncCropMode);
    gifImgEl.addEventListener('error', () => {
      const fallback = gifImgEl.dataset.fallback;
      if (fallback && gifImgEl.dataset.fallbackApplied !== '1') {
        gifImgEl.dataset.fallbackApplied = '1';
        gifImgEl.src = fallback;
      }
    });
    if (gifImgEl.complete && gifImgEl.naturalWidth > 0) {
      syncCropMode();
    }
  }

  function applyEndingOverlay(wAlpha, gAlpha, { hidden = false } = {}) {
    if (!endingOverlayEl) return;
    const effW = hidden ? 0 : THREE.MathUtils.clamp(wAlpha, 0, 1);
    const effG = hidden ? 0 : THREE.MathUtils.clamp(gAlpha, 0, 1);
    const visible = effW > 0.002 || effG > 0.002;
    endingOverlayEl.style.visibility = visible ? 'visible' : 'hidden';
    endingOverlayEl.style.opacity = effW.toFixed(4);
    if (gifFrameEl) {
      gifFrameEl.style.opacity = effG.toFixed(4);
      const liftPct = (1 - effG) * 2.4;
      gifFrameEl.style.transform = liftPct > 0.01 ? `translateY(${liftPct.toFixed(3)}%)` : 'translateY(0%)';
    }
  }

  const fromPos = new THREE.Vector3();
  const fromDir = new THREE.Vector3(0, 0, -1);
  let fromRoll = 0;
  let fromFov = null;

  const desiredDir = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const pullbackPos = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();

  function applyLcdAndOptics(instant = false) {
    if (!active) {
      gameboy.setCloseupFactor(closeupFactor);
      return;
    }
    const isSprinting = mode === 'entering' && sprintProgress < 1;
    const isCleared = mode === 'resting' || sprintProgress >= 1;
    gameboy.setCloseupFactor(closeupFactor);
    gameboy.setFinaleProgress({
      active: true,
      sprinting: isSprinting,
      sprintProgress,
      cleared: isCleared,
      instant,
    });
  }

  function enter({ instant = false, camPos = null, camDir = null, camRoll = 0, camFov = null } = {}) {
    active = true;
    const frame = gameboy.getScreenFrame();

    if (instant || !camPos || !camDir) {
      mode = 'resting';
      elapsed = FINALE_ZOOM_DURATION;
      postClearElapsed = FINALE_POST_TOTAL;
      sprintProgress = 1;
      zoomProgress = 1;
      closeupFactor = 1;
      screenRoll = frame.roll;
      fromFov = null;
      whiteAlpha = 1;
      gifAlpha = 1;
      applyLcdAndOptics(true);
      applyEndingOverlay(1, 1);
      return;
    }

    mode = 'entering';
    elapsed = 0;
    postClearElapsed = 0;
    fromPos.copy(camPos);
    fromDir.copy(camDir).normalize();
    fromRoll = camRoll;
    fromFov = camFov;

    sprintProgress = 0;
    zoomProgress = 0;
    closeupFactor = 0;
    screenRoll = camRoll;
    whiteAlpha = 0;
    gifAlpha = 0;
    applyLcdAndOptics(false);
    applyEndingOverlay(0, 0);
  }

  function leave({ instant = false, camPos = null, camDir = null, camRoll = 0 } = {}) {
    const wasActive = active || mode === 'entering' || mode === 'resting';
    active = false;
    fromFov = null;
    gameboy.setFinaleProgress({
      active: false,
      sprinting: false,
      sprintProgress: 0,
      cleared: false,
      instant: true,
    });

    if (instant || !wasActive || !camPos || !camDir) {
      mode = 'idle';
      elapsed = 0;
      postClearElapsed = 0;
      sprintProgress = 0;
      zoomProgress = 0;
      closeupFactor = 0;
      screenRoll = 0;
      whiteAlpha = 0;
      gifAlpha = 0;
      gameboy.setCloseupFactor(0);
      applyEndingOverlay(0, 0);
      return;
    }

    const frame = gameboy.getScreenFrame();
    mode = 'leaving';
    elapsed = 0;
    postClearElapsed = 0;
    leaveStartWhite = whiteAlpha;
    leaveStartGif = gifAlpha;
    fromPos.copy(camPos);
    fromDir.copy(camDir).normalize();
    fromRoll = camRoll;
    pullbackPos.copy(frame.aimPoint).addScaledVector(frame.normal, 2.2 * frame.scale);
    sprintProgress = 0;
    zoomProgress = 0;
  }

  function cancelFlight() {
    if (mode === 'entering') {
      const frame = gameboy.getScreenFrame();
      mode = 'resting';
      elapsed = FINALE_ZOOM_DURATION;
      postClearElapsed = FINALE_POST_TOTAL;
      sprintProgress = 1;
      zoomProgress = 1;
      closeupFactor = 1;
      screenRoll = frame.roll;
      whiteAlpha = 1;
      gifAlpha = 1;
      applyLcdAndOptics(true);
      applyEndingOverlay(1, 1);
    } else if (mode === 'leaving') {
      mode = 'idle';
      closeupFactor = 0;
      screenRoll = 0;
      whiteAlpha = 0;
      gifAlpha = 0;
      gameboy.setCloseupFactor(0);
      applyEndingOverlay(0, 0);
    }
  }

  /**
   * Advances the 0.50s Act 19 zoom-in (or 0.65s return pull-back) and writes
   * the interpolated camera pose directly while active.
   */
  function updateCamera(dt, desiredPos, desiredTarget, baseLookDist, outCamPos, outLookAt, { isRoaming = false, targetFov = null } = {}) {
    const frame = gameboy.getScreenFrame();

    if (isRoaming) {
      if (mode === 'entering' || mode === 'leaving') {
        cancelFlight();
      }
      screenRoll = damp(screenRoll, 0, 8, dt);
      applyEndingOverlay(whiteAlpha, gifAlpha, { hidden: true });
      return { controlsCamera: false, roll: screenRoll, closeupFactor, fov: null };
    }

    if (mode === 'entering') {
      elapsed = Math.min(FINALE_ZOOM_DURATION, elapsed + dt);
      const u = THREE.MathUtils.clamp(elapsed / FINALE_ZOOM_DURATION, 0, 1);

      // Synchronized sprint & monotonic zoom-in over the exact 1.00s window
      sprintProgress = u;
      zoomProgress = easeInOutCubic(Math.pow(u, 0.92));

      // Direct push straight into the Game Boy LCD so the screen grows monotonically larger every frame
      outCamPos.lerpVectors(fromPos, desiredPos, zoomProgress);

      // Center gaze quickly onto the Game Boy LCD so it expands symmetrically to fill the 16:9 frame
      desiredDir.subVectors(desiredTarget, desiredPos).normalize();
      tmpDir.lerpVectors(fromDir, desiredDir, smoothstep(0, 0.78, u)).normalize();
      outLookAt.copy(tmpDir).multiplyScalar(baseLookDist).add(outCamPos);

      // Level camera roll with the LCD pixel grid and fade acrylic glare before full-screen lock
      screenRoll = THREE.MathUtils.lerp(fromRoll, frame.roll, smoothstep(0.15, 0.96, u));
      closeupFactor = smoothstep(0.25, 0.92, u);
      // Gradually brighten/transition the screen to pure white *during* the sprint-to-clear zoom!
      whiteAlpha = smoothstep(0.32, 1.0, u);
      gifAlpha = 0;
      const fov = fromFov !== null && targetFov !== null
        ? THREE.MathUtils.lerp(fromFov, targetFov, zoomProgress)
        : null;

      if (elapsed >= FINALE_ZOOM_DURATION) {
        mode = 'resting';
        postClearElapsed = 0;
        sprintProgress = 1;
        zoomProgress = 1;
        closeupFactor = 1;
        screenRoll = frame.roll;
        whiteAlpha = 1;
        gifAlpha = 0;
        fromFov = null;
        outCamPos.copy(desiredPos);
        outLookAt.copy(desiredTarget);
      }

      applyLcdAndOptics(false);
      applyEndingOverlay(whiteAlpha, gifAlpha);
      return { controlsCamera: true, roll: screenRoll, closeupFactor, fov };
    }

    if (mode === 'resting') {
      sprintProgress = 1;
      zoomProgress = 1;
      closeupFactor = damp(closeupFactor, 1, 10, dt);
      screenRoll = damp(screenRoll, frame.roll, 10, dt);

      // Screen is already pure white right as the mini-game clears -> smoothly reveal lower full-width GIF!
      postClearElapsed = Math.min(FINALE_POST_TOTAL, postClearElapsed + dt);
      whiteAlpha = 1;
      gifAlpha = smoothstep(0, FINALE_GIF_REVEAL_DURATION, postClearElapsed);

      applyLcdAndOptics(false);
      applyEndingOverlay(whiteAlpha, gifAlpha);
      return { controlsCamera: false, roll: screenRoll, closeupFactor, fov: null };
    }

    if (mode === 'leaving') {
      elapsed = Math.min(FINALE_RETURN_DURATION, elapsed + dt);
      const u = THREE.MathUtils.clamp(elapsed / FINALE_RETURN_DURATION, 0, 1);
      const e = easeInOutCubic(u);

      // Pull cleanly back off the LCD first via pullbackPos before gliding across the meadow back to Act 17
      tmpA.lerpVectors(fromPos, pullbackPos, e);
      tmpB.lerpVectors(pullbackPos, desiredPos, e);
      outCamPos.lerpVectors(tmpA, tmpB, e);
      const returnHoriz = Math.hypot(desiredPos.x - fromPos.x, desiredPos.z - fromPos.z);
      if (returnHoriz > 2.2) {
        outCamPos.y += Math.sin(Math.PI * u) * Math.min(1.25, returnHoriz * 0.11);
      }
      desiredDir.subVectors(desiredTarget, desiredPos).normalize();
      tmpDir.lerpVectors(fromDir, desiredDir, smoothstep(0.05, 0.92, u)).normalize();
      outLookAt.copy(tmpDir).multiplyScalar(baseLookDist).add(outCamPos);

      screenRoll = THREE.MathUtils.lerp(fromRoll, 0, smoothstep(0, 0.55, u));
      closeupFactor = 1 - smoothstep(0, 0.45, u);
      const fadeOut = 1 - smoothstep(0, 0.32, u);
      whiteAlpha = leaveStartWhite * fadeOut;
      gifAlpha = leaveStartGif * fadeOut;
      gameboy.setCloseupFactor(closeupFactor);
      applyEndingOverlay(whiteAlpha, gifAlpha);

      if (u >= 1) {
        mode = 'idle';
        screenRoll = 0;
        closeupFactor = 0;
        whiteAlpha = 0;
        gifAlpha = 0;
        gameboy.setCloseupFactor(0);
        applyEndingOverlay(0, 0);
      }
      return { controlsCamera: true, roll: screenRoll, closeupFactor, fov: null };
    }

    // Idle (not in Act 18 finale)
    if (Math.abs(screenRoll) > 1e-5) {
      screenRoll = damp(screenRoll, 0, 10, dt);
      if (Math.abs(screenRoll) < 1e-4) screenRoll = 0;
    }
    if (closeupFactor > 1e-5) {
      closeupFactor = damp(closeupFactor, 0, 10, dt);
      if (closeupFactor < 1e-4) closeupFactor = 0;
      gameboy.setCloseupFactor(closeupFactor);
    }
    if (whiteAlpha > 0 || gifAlpha > 0) {
      whiteAlpha = 0;
      gifAlpha = 0;
      applyEndingOverlay(0, 0);
    }
    return { controlsCamera: false, roll: screenRoll, closeupFactor, fov: null };
  }

  return {
    enter,
    leave,
    cancelFlight,
    updateCamera,
    isActive: () => active,
    isTransitioning: () => mode === 'entering' || mode === 'leaving' || (mode === 'resting' && postClearElapsed < FINALE_POST_TOTAL),
    getSprintProgress: () => sprintProgress,
    getRoll: () => screenRoll,
  };
}
