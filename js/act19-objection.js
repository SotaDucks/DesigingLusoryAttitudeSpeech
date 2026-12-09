import { damp, smoothstep } from './utils.js';

const FADE_IN_DURATION = 0.36;
const FADE_OUT_DURATION = 0.30;
const MAX_PROJECTILES = 28;
const MAX_BURSTS = 24;

// Golden-angle face hit distribution points (normalized inside the portrait rect: x in [0..1], y in [0..1])
// Carefully targeted onto her face: forehead, glasses/mosaic eyes, left/right cheeks, nose, chin.
const FACE_ZONES = [
  { x: 0.48, y: 0.39 }, // bridge of glasses / mosaic center
  { x: 0.34, y: 0.47 }, // left cheek
  { x: 0.62, y: 0.45 }, // right cheek
  { x: 0.50, y: 0.28 }, // forehead
  { x: 0.49, y: 0.54 }, // mouth / lower cheek
  { x: 0.36, y: 0.36 }, // left eye mosaic
  { x: 0.61, y: 0.36 }, // right eye mosaic
  { x: 0.46, y: 0.45 }, // nose
  { x: 0.38, y: 0.55 }, // lower left cheek
  { x: 0.59, y: 0.54 }, // lower right cheek
  { x: 0.42, y: 0.29 }, // upper left forehead
  { x: 0.57, y: 0.30 }, // upper right forehead
];

function easeOutCubic(u) {
  const t = Math.max(0, Math.min(1, u));
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(u) {
  const t = Math.max(0, Math.min(1, u));
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/**
 * Act 19 ("我反对！") 2D stage controller:
 *   - Pure white 16:9 canvas with bottom-left GAFA co-design call screenshot,
 *     center portrait (mosaicked eyes), and bottom-right pixel "我反对！" box.
 *   - A crisp cursor frantically alternates clicking the slipper and cockroach
 *     buttons, launching pixel slippers & cockroaches in snappy arcs onto the
 *     center portrait's face with squash-and-stretch slaps, comic impact sparks,
 *     subtle portrait flinch, and gravity tumble-off.
 *
 * Fully compliant with AGENTS.md instant-jump & bidirectional transition invariants.
 */
export function createAct19Objection(overlayEl) {
  if (!overlayEl) {
    return {
      setActive: () => {},
      update: () => {},
      resize: () => {},
      isActive: () => false,
      isVisible: () => false,
    };
  }

  const stageContentEl = overlayEl.querySelector('.act19-stage-content');
  const portraitCardEl = overlayEl.querySelector('.act19-portrait-card');
  const objectionBoxEl = overlayEl.querySelector('.act19-objection-box');
  const slipperBtnEl = overlayEl.querySelector('.act19-box-btn-slipper');
  const cockroachBtnEl = overlayEl.querySelector('.act19-box-btn-cockroach');
  const canvas = overlayEl.querySelector('.act19-fx-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;

  const slipperImg = new Image();
  slipperImg.src = './assets/act19/slipper.png';
  const cockroachImg = new Image();
  cockroachImg.src = './assets/act19/cockroach.png';

  // Visibility & transition state
  let active = false;
  let alpha = 0;
  let fadeSpeed = 1 / FADE_IN_DURATION;
  let simTime = 0;
  let canvasW = 0;
  let canvasH = 0;
  let canvasDpr = 1;

  // Deterministic lightweight PRNG so pre-warming and live loops always feel lively
  let rngState = 0x51a7c913;
  function rand() {
    rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
    return rngState / 4294967296;
  }
  function randRange(a, b) {
    return a + (b - a) * rand();
  }

  // Cursor & frantic alternating click state
  // targetSide: 0 = slipper (left button), 1 = cockroach (right button)
  let currentSide = 0;
  let prevSide = 0;
  let clickTimer = 0;
  let clickInterval = 0.175;
  let cursorPress = 0;
  let cursorX = 0.797;
  let cursorY = 0.896;
  let fromCursorX = 0.797;
  let fromCursorY = 0.896;
  let toCursorX = 0.797;
  let toCursorY = 0.896;
  let cursorTilt = 0;

  // Button visual press-recoil state [slipper, cockroach] & "我反对！" box click-shake
  let btnPressL = 0;
  let btnPressR = 0;
  let boxShake = 0;
  let boxShakeSign = -1;
  let boxShakePhase = 0;

  // Active flying/slapping/falling projectiles & comic bursts
  const projectiles = [];
  const bursts = [];
  let zoneCursor = 0;

  // Analytical fallbacks matching styles.css (in normalized 0..1 stage coords)
  const FALLBACK_BTN_L = { x: 0.8108, y: 0.9020 };
  const FALLBACK_BTN_R = { x: 0.8748, y: 0.9020 };
  const FALLBACK_PORTRAIT = { left: 0.440, top: 0.280, width: 0.3038, height: 0.720 };

  function measureAnchors() {
    const stageW = overlayEl.clientWidth;
    const stageH = overlayEl.clientHeight;
    if (stageW < 10 || stageH < 10) {
      return {
        btnL: FALLBACK_BTN_L,
        btnR: FALLBACK_BTN_R,
        portrait: FALLBACK_PORTRAIT,
      };
    }
    const invW = 1 / stageW;
    const invH = 1 / stageH;

    // Use layout offset geometry (unaffected by CSS transform shake on objectionBoxEl)
    let btnL = FALLBACK_BTN_L;
    let btnR = FALLBACK_BTN_R;
    if (objectionBoxEl && objectionBoxEl.offsetWidth > 2 && objectionBoxEl.offsetHeight > 2) {
      const bx = objectionBoxEl.offsetLeft;
      const by = objectionBoxEl.offsetTop;
      const bw = objectionBoxEl.offsetWidth;
      const bh = objectionBoxEl.offsetHeight;
      btnL = { x: (bx + bw * 0.271) * invW, y: (by + bh * 0.630) * invH };
      btnR = { x: (bx + bw * 0.719) * invW, y: (by + bh * 0.630) * invH };
    }

    let portrait = FALLBACK_PORTRAIT;
    if (portraitCardEl && portraitCardEl.offsetWidth > 10 && portraitCardEl.offsetHeight > 10) {
      portrait = {
        left: portraitCardEl.offsetLeft * invW,
        top: portraitCardEl.offsetTop * invH,
        width: portraitCardEl.offsetWidth * invW,
        height: portraitCardEl.offsetHeight * invH,
      };
    }

    return { btnL, btnR, portrait };
  }

  function resize() {
    if (!canvas) return;
    const rect = overlayEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== canvasW || h !== canvasH || dpr !== canvasDpr) {
      canvasW = w;
      canvasH = h;
      canvasDpr = dpr;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    }
  }

  function pickFaceTarget(anchors) {
    const zone = FACE_ZONES[zoneCursor % FACE_ZONES.length];
    zoneCursor = (zoneCursor + 1 + (rand() < 0.35 ? 2 : 0)) % FACE_ZONES.length;
    const jx = randRange(-0.045, 0.045);
    const jy = randRange(-0.032, 0.032);
    const px = Math.max(0.27, Math.min(0.71, zone.x + jx));
    const py = Math.max(0.24, Math.min(0.61, zone.y + jy));
    return {
      x: anchors.portrait.left + anchors.portrait.width * px,
      y: anchors.portrait.top + anchors.portrait.height * py,
    };
  }

  function spawnClickBurst(x, y, isCockroach) {
    if (bursts.length >= MAX_BURSTS) bursts.shift();
    bursts.push({
      kind: 'click',
      x,
      y,
      age: 0,
      duration: 0.16,
      color: isCockroach ? '#7a3316' : '#d64e24',
      seed: rand() * Math.PI * 2,
    });
  }

  function spawnImpactBurst(x, y, isCockroach) {
    if (bursts.length >= MAX_BURSTS) bursts.shift();
    bursts.push({
      kind: 'impact',
      x,
      y,
      age: 0,
      duration: 0.22,
      color: isCockroach ? '#5c2a12' : '#e05028',
      accent: '#ffcf48',
      seed: rand() * Math.PI * 2,
    });
  }

  function spawnProjectile(side, anchors) {
    const isCockroach = side === 1;
    const origin = isCockroach ? anchors.btnR : anchors.btnL;
    const target = pickFaceTarget(anchors);

    if (projectiles.length >= MAX_PROJECTILES) {
      projectiles.shift();
    }

    const startX = origin.x + randRange(-0.006, 0.006);
    const startY = origin.y + randRange(-0.008, 0.008);
    const flyDur = isCockroach ? randRange(0.24, 0.30) : randRange(0.23, 0.29);
    const arcLift = randRange(0.11, 0.20);

    projectiles.push({
      kind: isCockroach ? 'cockroach' : 'slipper',
      phase: 'fly', // 'fly' -> 'impact' -> 'fall'
      age: 0,
      flyDur,
      impactDur: isCockroach ? randRange(0.19, 0.27) : randRange(0.12, 0.17),
      fallDur: randRange(0.46, 0.62),
      sx: startX,
      sy: startY,
      tx: target.x,
      ty: target.y,
      arcLift,
      x: startX,
      y: startY,
      prevX: startX,
      prevY: startY,
      startSize: 0.036,
      hitSize: isCockroach ? randRange(0.048, 0.058) : randRange(0.056, 0.068),
      size: 0.036,
      rot: randRange(-0.4, 0.4),
      rotSpeed: (isCockroach ? randRange(9, 15) : randRange(12, 19)) * (rand() < 0.5 ? -1 : 1),
      slapRot: randRange(-0.85, 0.85),
      scaleX: 1,
      scaleY: 1,
      vx: 0,
      vy: 0,
      fallSpin: 0,
      alpha: 1,
      wigglePhase: rand() * Math.PI * 2,
    });
  }

  function triggerClick(side, anchors) {
    const isCockroach = side === 1;
    cursorPress = 1;
    if (isCockroach) {
      btnPressR = 1;
    } else {
      btnPressL = 1;
    }
    // Jolt the "我反对！" box on every single click
    boxShake = 1;
    boxShakeSign = isCockroach ? 1 : -1;
    boxShakePhase = randRange(0, Math.PI * 0.5);

    spawnClickBurst(toCursorX, toCursorY, isCockroach);
    spawnProjectile(side, anchors);
  }

  function resetSimulation(anchors) {
    simTime = 0;
    rngState = 0x51a7c913;
    projectiles.length = 0;
    bursts.length = 0;
    zoneCursor = 0;

    currentSide = 0;
    prevSide = 0;
    clickInterval = 0.17;
    clickTimer = 0;
    cursorPress = 0;
    btnPressL = 0;
    btnPressR = 0;
    boxShake = 0;
    boxShakeSign = -1;
    boxShakePhase = 0;

    fromCursorX = anchors.btnL.x;
    fromCursorY = anchors.btnL.y;
    toCursorX = anchors.btnL.x;
    toCursorY = anchors.btnL.y;
    cursorX = anchors.btnL.x;
    cursorY = anchors.btnL.y;
    cursorTilt = 0;

    applyDomFeedback();
  }

  function stepSimulation(dt, anchors) {
    simTime += dt;

    // 1. Frantic alternating cursor click cycle (left slipper <-> right cockroach)
    clickTimer += dt;
    if (clickTimer >= clickInterval) {
      clickTimer -= clickInterval;
      triggerClick(currentSide, anchors);

      prevSide = currentSide;
      currentSide = currentSide === 0 ? 1 : 0;
      clickInterval = randRange(0.155, 0.195);

      fromCursorX = toCursorX;
      fromCursorY = toCursorY;
      const nextBtn = currentSide === 0 ? anchors.btnL : anchors.btnR;
      toCursorX = nextBtn.x + randRange(-0.008, 0.008);
      toCursorY = nextBtn.y + randRange(-0.010, 0.010);
    }

    // Cursor dart motion: brief crisp press hold on previous button, then snappy dart to next button
    const u = Math.max(0, Math.min(1, clickTimer / Math.max(clickInterval, 1e-4)));
    const holdFrac = 0.30;
    if (u <= holdFrac) {
      cursorX = fromCursorX;
      cursorY = fromCursorY;
      cursorTilt = damp(cursorTilt, 0, 22, dt);
    } else {
      const moveU = easeInOutQuad((u - holdFrac) / (1 - holdFrac));
      const hop = Math.sin(Math.PI * moveU) * 0.016;
      cursorX = fromCursorX + (toCursorX - fromCursorX) * moveU;
      cursorY = fromCursorY + (toCursorY - fromCursorY) * moveU - hop;
      const dirSign = toCursorX >= fromCursorX ? 1 : -1;
      cursorTilt = dirSign * Math.sin(Math.PI * moveU) * 0.16;
    }

    cursorPress = Math.max(0, cursorPress - dt * 11.5);
    btnPressL = Math.max(0, btnPressL - dt * 8.2);
    btnPressR = Math.max(0, btnPressR - dt * 8.2);
    if (boxShake > 0) {
      boxShake = Math.max(0, boxShake - dt * 7.6);
      boxShakePhase += dt * 72;
    }

    // 2. Update projectiles (fly -> impact slap -> gravity tumble off)
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.age += dt;
      p.prevX = p.x;
      p.prevY = p.y;

      if (p.phase === 'fly') {
        const t = Math.min(1, p.age / p.flyDur);
        const moveT = easeOutCubic(t);
        p.x = p.sx + (p.tx - p.sx) * moveT;
        p.y = p.sy + (p.ty - p.sy) * t - Math.sin(Math.PI * t) * p.arcLift;
        p.size = p.startSize + (p.hitSize - p.startSize) * easeOutCubic(t);
        p.rot += p.rotSpeed * dt;
        p.scaleX = 1.0 + Math.sin(Math.PI * t) * 0.08;
        p.scaleY = 1.0 - Math.sin(Math.PI * t) * 0.06;

        if (t >= 1) {
          p.phase = 'impact';
          p.age = 0;
          p.x = p.tx;
          p.y = p.ty;
          p.size = p.hitSize;
          p.rot = p.slapRot;
          p.scaleX = 1.36;
          p.scaleY = 0.68;

          spawnImpactBurst(p.x, p.y, p.kind === 'cockroach');
        }
      } else if (p.phase === 'impact') {
        const t = Math.min(1, p.age / p.impactDur);
        p.scaleX = damp(p.scaleX, 1.0, 18, dt);
        p.scaleY = damp(p.scaleY, 1.0, 18, dt);

        if (p.kind === 'cockroach') {
          // Cockroaches twitch frantically on her face before sliding off
          p.rot = p.slapRot + Math.sin(p.age * 46 + p.wigglePhase) * 0.18;
          p.y += dt * 0.035;
        } else {
          // Slipper sticks briefly then starts peeling downward
          p.y += dt * 0.025;
        }

        if (t >= 1) {
          p.phase = 'fall';
          p.age = 0;
          const outSign = p.x < anchors.portrait.left + anchors.portrait.width * 0.5 ? -1 : 1;
          p.vx = outSign * randRange(0.06, 0.17) + randRange(-0.04, 0.04);
          p.vy = p.kind === 'slipper' ? randRange(-0.14, -0.02) : randRange(0.02, 0.12);
          p.fallSpin = randRange(-6.5, 6.5);
        }
      } else {
        const t = Math.min(1, p.age / p.fallDur);
        p.vy += 1.65 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.fallSpin * dt;
        p.scaleX = damp(p.scaleX, 1.0, 12, dt);
        p.scaleY = damp(p.scaleY, 1.0, 12, dt);
        p.alpha = 1 - smoothstep(0.42, 1.0, t);

        if (t >= 1 || p.y > 1.15) {
          projectiles.splice(i, 1);
        }
      }
    }

    // 3. Update click & impact comic bursts
    for (let i = bursts.length - 1; i >= 0; i--) {
      bursts[i].age += dt;
      if (bursts[i].age >= bursts[i].duration) {
        bursts.splice(i, 1);
      }
    }
  }

  function applyDomFeedback() {
    if (slipperBtnEl) {
      const s = 1 - btnPressL * 0.20;
      const y = btnPressL * 6;
      const gray = btnPressL > 0.15 ? 0.85 : 0;
      const op = 1 - btnPressL * 0.42;
      slipperBtnEl.style.transform = `translate(-50%, calc(-50% + ${y.toFixed(2)}%)) scale(${s.toFixed(3)})`;
      slipperBtnEl.style.filter = gray > 0 ? `grayscale(${gray}) brightness(1.12)` : '';
      slipperBtnEl.style.opacity = op.toFixed(3);
    }
    if (cockroachBtnEl) {
      const s = 1 - btnPressR * 0.20;
      const y = btnPressR * 6;
      const gray = btnPressR > 0.15 ? 0.85 : 0;
      const op = 1 - btnPressR * 0.42;
      cockroachBtnEl.style.transform = `translate(-50%, calc(-50% + ${y.toFixed(2)}%)) scale(${s.toFixed(3)})`;
      cockroachBtnEl.style.filter = gray > 0 ? `grayscale(${gray}) brightness(1.12)` : '';
      cockroachBtnEl.style.opacity = op.toFixed(3);
    }
    if (objectionBoxEl) {
      if (boxShake > 0.005) {
        const env = boxShake * boxShake;
        const dx = (Math.sin(boxShakePhase) * 0.48 + boxShakeSign * 0.24) * env;
        const dy = (Math.cos(boxShakePhase * 1.3) * 0.34 + 0.32) * env;
        const rot = (boxShakeSign * 2.2 + Math.sin(boxShakePhase * 0.9) * 1.4) * env;
        const sc = 1 + 0.042 * env;
        objectionBoxEl.style.transform =
          `translate3d(${dx.toFixed(3)}cqw, ${dy.toFixed(3)}cqh, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(4)})`;
      } else if (objectionBoxEl.style.transform) {
        objectionBoxEl.style.transform = '';
      }
    }
  }

  function drawCursor(xPx, yPx, scalePx, pressAmt, tiltRad) {
    ctx.save();
    ctx.translate(xPx, yPx + pressAmt * scalePx * 0.11);
    ctx.rotate(tiltRad);
    const s = (scalePx / 24) * (1 - pressAmt * 0.14);
    ctx.scale(s, s);

    // Subtle soft drop shadow so the crisp arrow stands out against white bubbles
    ctx.shadowColor = 'rgba(0, 0, 0, 0.30)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetX = 1.5;
    ctx.shadowOffsetY = 2.2;

    // Classic crisp desktop mouse pointer arrow (anchored at exact tip 0,0)
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, 21.5);
    ctx.lineTo(5.2, 16.6);
    ctx.lineTo(9.0, 24.4);
    ctx.lineTo(12.2, 22.8);
    ctx.lineTo(8.4, 15.1);
    ctx.lineTo(15.2, 15.1);
    ctx.closePath();

    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#141414';
    ctx.stroke();

    ctx.restore();
  }

  function drawBursts(w, h) {
    for (const b of bursts) {
      const t = Math.max(0, Math.min(1, b.age / b.duration));
      const x = b.x * w;
      const y = b.y * h;
      const fade = 1 - t;

      ctx.save();
      ctx.translate(x, y);

      if (b.kind === 'click') {
        // Crisp pixel-style click pop ring + 4 micro ticks
        const r = (0.006 + easeOutCubic(t) * 0.017) * w;
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = fade * 0.78;
        ctx.lineWidth = Math.max(1.5, w * 0.0022);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();

        const tickCount = 5;
        const innerR = r * 0.85;
        const outerR = r * 1.35;
        for (let k = 0; k < tickCount; k++) {
          const ang = b.seed + (k / tickCount) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * innerR, Math.sin(ang) * innerR);
          ctx.lineTo(Math.cos(ang) * outerR, Math.sin(ang) * outerR);
          ctx.stroke();
        }
      } else {
        // Punchy comic slap star burst right where slipper / cockroach hits her face
        const baseR = (0.012 + easeOutCubic(t) * 0.036) * w;
        const rays = 7;

        // Inner flash ring
        ctx.strokeStyle = b.accent;
        ctx.globalAlpha = fade * 0.92;
        ctx.lineWidth = Math.max(2, w * 0.0030);
        ctx.beginPath();
        ctx.arc(0, 0, baseR * 0.62, 0, Math.PI * 2);
        ctx.stroke();

        // Comic impact spikes
        for (let k = 0; k < rays; k++) {
          const ang = b.seed + (k / rays) * Math.PI * 2;
          const r0 = baseR * 0.45;
          const r1 = baseR * (k % 2 === 0 ? 1.28 : 0.96);
          ctx.strokeStyle = k % 2 === 0 ? b.color : b.accent;
          ctx.lineWidth = Math.max(2, w * (k % 2 === 0 ? 0.0032 : 0.0024));
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0);
          ctx.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1);
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  }

  function drawProjectiles(w, h) {
    ctx.imageSmoothingEnabled = false;

    for (const p of projectiles) {
      const img = p.kind === 'cockroach' ? cockroachImg : slipperImg;
      if (!img.complete || img.naturalWidth === 0) continue;

      const x = p.x * w;
      const y = p.y * h;
      const drawSize = p.size * w;

      // Crisp speed-trail ghost during fast flight
      if (p.phase === 'fly') {
        const gx = (p.x - (p.x - p.prevX) * 1.45) * w;
        const gy = (p.y - (p.y - p.prevY) * 1.45) * h;
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(p.rot - p.rotSpeed * 0.018);
        ctx.globalAlpha = 0.24 * p.alpha;
        const gs = drawSize * 0.92;
        ctx.drawImage(img, -gs * 0.5, -gs * 0.5, gs, gs);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p.rot);
      ctx.scale(p.scaleX, p.scaleY);
      ctx.globalAlpha = p.alpha;

      // Subtle grounded drop shadow so icons pop cleanly over the portrait & white stage
      ctx.shadowColor = p.phase === 'impact' ? 'rgba(0, 0, 0, 0.34)' : 'rgba(0, 0, 0, 0.20)';
      ctx.shadowBlur = p.phase === 'impact' ? 4 : 8;
      ctx.shadowOffsetX = p.phase === 'impact' ? 2 : 3;
      ctx.shadowOffsetY = p.phase === 'impact' ? 2 : 5;

      ctx.drawImage(img, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
    }
  }

  function renderCanvas() {
    if (!ctx || !canvas) return;
    resize();
    if (canvasW <= 0 || canvasH <= 0) return;

    ctx.save();
    ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    ctx.clearRect(0, 0, canvasW, canvasH);

    drawProjectiles(canvasW, canvasH);
    drawBursts(canvasW, canvasH);
    drawCursor(
      cursorX * canvasW,
      cursorY * canvasH,
      Math.max(20, canvasW * 0.0255),
      cursorPress,
      cursorTilt
    );

    ctx.restore();
  }

  function applyVisibility(effAlpha) {
    const clamped = Math.max(0, Math.min(1, effAlpha));
    const visible = clamped > 0.002;
    overlayEl.style.visibility = visible ? 'visible' : 'hidden';
    overlayEl.style.opacity = clamped.toFixed(4);
    if (stageContentEl) {
      const liftPct = (1 - clamped) * 1.4;
      stageContentEl.style.transform = liftPct > 0.01 ? `translateY(${liftPct.toFixed(3)}%)` : '';
    }
  }

  function setActive(nextActive, { instant = false } = {}) {
    const wasActive = active;
    active = Boolean(nextActive);
    const anchors = measureAnchors();

    if (active) {
      fadeSpeed = 1 / FADE_IN_DURATION;
      if (!wasActive || instant) {
        resetSimulation(anchors);
        // Pre-warm when jumping instantly so frame 0 already shows active clicking & hits!
        const prewarmSec = instant ? 1.05 : 0.16;
        const step = 1 / 60;
        for (let t = 0; t < prewarmSec; t += step) {
          stepSimulation(step, anchors);
        }
        applyDomFeedback();
      }
      if (instant) {
        alpha = 1;
        applyVisibility(1);
        renderCanvas();
      } else {
        applyVisibility(alpha);
      }
    } else {
      fadeSpeed = 1 / FADE_OUT_DURATION;
      if (instant) {
        alpha = 0;
        applyVisibility(0);
        resetSimulation(anchors);
        if (ctx && canvas) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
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
      applyVisibility(0);
      return;
    }

    applyVisibility(alpha);

    if (alpha <= 0.001 && !active) {
      if (ctx && canvas) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const anchors = measureAnchors();
    stepSimulation(dt, anchors);
    applyDomFeedback();
    renderCanvas();
  }

  return {
    setActive,
    update,
    resize,
    isActive: () => active,
    isVisible: () => alpha > 0.002,
  };
}
