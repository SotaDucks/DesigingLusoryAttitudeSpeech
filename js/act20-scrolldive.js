const FADE_IN_DURATION = 0.42;
const FADE_OUT_DURATION = 0.36;
const AMBIENT_PAINT_INTERVAL = 0.11;

/**
 * Reusable fullscreen dark-ambient continuous-loop video showcase controller (Act 20 & Act 21):
 *   - Displays a continuous looping video inside the strict 16:9 presentation stage with
 *     live blurred ambient atmosphere glow sampled directly from the video.
 *   - Non-interactive: plays straight through in a seamless loop with zero pauses.
 *   - Fully compliant with AGENTS.md instant-jump & bidirectional transition invariants.
 */
export function createAct20ScrollDive(overlayEl, { posterUrl = null } = {}) {
  if (!overlayEl) {
    return {
      setActive: () => {},
      update: () => {},
      isActive: () => false,
      isVisible: () => false,
      isOpaque: () => false,
    };
  }

  const videoEl = overlayEl.querySelector('.act20-video');
  const ambientCanvas = overlayEl.querySelector('.act20-ambient-canvas');
  const ambientCtx = ambientCanvas ? ambientCanvas.getContext('2d', { alpha: false }) : null;

  if (ambientCanvas) {
    ambientCanvas.width = 320;
    ambientCanvas.height = 180;
  }

  let active = false;
  let alpha = 0;
  let fadeSpeed = 1 / FADE_IN_DURATION;
  let ambientTimer = 0;
  let playGeneration = 0;
  let pausedForRoam = false;
  let needsSeekReset = false;

  const fallbackPoster = posterUrl ? new Image() : null;
  if (fallbackPoster) {
    fallbackPoster.src = posterUrl;
  }

  function drawAmbient(source) {
    if (!ambientCtx || !ambientCanvas || !source) return;
    const w = source.videoWidth || source.naturalWidth;
    const h = source.videoHeight || source.naturalHeight;
    if (!w || !h) return;
    const ratio = ambientCanvas.width / ambientCanvas.height;
    const cropHeight = Math.min(h, w / ratio);
    const cropWidth = Math.min(w, h * ratio);
    try {
      ambientCtx.drawImage(
        source,
        (w - cropWidth) * 0.5,
        (h - cropHeight) * 0.5,
        cropWidth,
        cropHeight,
        0,
        0,
        ambientCanvas.width,
        ambientCanvas.height
      );
    } catch {
      // Ignore transient drawImage errors before first decoded frame
    }
  }

  if (fallbackPoster) {
    fallbackPoster.addEventListener('load', () => {
      if (!videoEl || videoEl.readyState < 2) {
        drawAmbient(fallbackPoster);
      }
    });
  }

  function startVideoPlayback({ restart = false } = {}) {
    if (!videoEl) return;
    const token = ++playGeneration;

    const doPlay = () => {
      if (token !== playGeneration || !active || pausedForRoam) return;
      if (restart || needsSeekReset) {
        needsSeekReset = false;
        try {
          if (videoEl.readyState >= 1) {
            videoEl.currentTime = 0;
          } else {
            needsSeekReset = true;
          }
        } catch {
          needsSeekReset = true;
        }
      }
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    };

    if (videoEl.readyState >= 1) {
      doPlay();
    } else {
      needsSeekReset = restart;
      if (videoEl.networkState === HTMLMediaElement.NETWORK_EMPTY) {
        videoEl.load();
      }
      doPlay();
    }
  }

  function stopVideoPlayback({ resetToStart = true } = {}) {
    playGeneration++;
    if (!videoEl) return;
    videoEl.pause();
    if (resetToStart) {
      needsSeekReset = false;
      try {
        if (videoEl.readyState >= 1) {
          videoEl.currentTime = 0;
        }
      } catch {
        // Ignore seek errors before metadata loads
      }
    }
  }

  if (videoEl) {
    videoEl.addEventListener('loadeddata', () => {
      if (needsSeekReset) {
        needsSeekReset = false;
        try {
          videoEl.currentTime = 0;
        } catch {}
      }
      if (active) {
        drawAmbient(videoEl);
        if (videoEl.paused && !pausedForRoam) {
          startVideoPlayback({ restart: false });
        }
      }
    });
    videoEl.addEventListener('seeked', () => {
      if (active && videoEl.readyState >= 2) {
        drawAmbient(videoEl);
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!active || pausedForRoam) return;
    if (document.hidden) {
      stopVideoPlayback({ resetToStart: false });
    } else {
      startVideoPlayback({ restart: false });
    }
  });

  function applyVisibility(effAlpha) {
    const clamped = Math.max(0, Math.min(1, effAlpha));
    const visible = clamped > 0.002;
    overlayEl.style.visibility = visible ? 'visible' : 'hidden';
    overlayEl.style.opacity = clamped.toFixed(4);
  }

  function setActive(nextActive, { instant = false } = {}) {
    const wasActive = active;
    active = Boolean(nextActive);
    pausedForRoam = false;

    if (active) {
      fadeSpeed = 1 / FADE_IN_DURATION;
      ambientTimer = 0;
      if (!wasActive || instant) {
        if (videoEl && videoEl.readyState >= 2) {
          drawAmbient(videoEl);
        } else if (fallbackPoster) {
          drawAmbient(fallbackPoster);
        }
        startVideoPlayback({ restart: true });
      }
      if (instant) {
        alpha = 1;
        applyVisibility(1);
      } else {
        applyVisibility(alpha);
      }
    } else {
      fadeSpeed = 1 / FADE_OUT_DURATION;
      if (instant) {
        alpha = 0;
        applyVisibility(0);
        stopVideoPlayback({ resetToStart: true });
      } else if (wasActive) {
        playGeneration++;
      }
    }
  }

  function update(dt, { isRoaming = false } = {}) {
    if (!active && alpha <= 0.001) return;

    const targetAlpha = active ? 1 : 0;
    if (alpha < targetAlpha) {
      alpha = Math.min(targetAlpha, alpha + dt * fadeSpeed);
    } else if (alpha > targetAlpha) {
      alpha = Math.max(targetAlpha, alpha - dt * fadeSpeed);
    }

    if (isRoaming) {
      if (!pausedForRoam) {
        pausedForRoam = true;
        stopVideoPlayback({ resetToStart: false });
      }
      applyVisibility(0);
      return;
    } else if (pausedForRoam && active) {
      pausedForRoam = false;
      startVideoPlayback({ restart: false });
    }

    applyVisibility(alpha);

    if (!active && alpha <= 0.001) {
      stopVideoPlayback({ resetToStart: true });
      return;
    }

    if (!videoEl) return;
    ambientTimer += dt;
    if (ambientTimer >= AMBIENT_PAINT_INTERVAL && videoEl.readyState >= 2 && !videoEl.paused) {
      ambientTimer = 0;
      drawAmbient(videoEl);
    }
  }

  return {
    setActive,
    update,
    isActive: () => active,
    isVisible: () => alpha > 0.002,
    isOpaque: () => active && alpha >= 0.999,
  };
}
