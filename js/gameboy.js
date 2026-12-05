import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  copyPropTransform,
  createIdentityPropTransform,
  dampPropTransform,
  markPropGroup,
  normalizePropTransform,
  propTransformToQuat,
} from './prop-transforms.js';
import { getTerrainHeight, HERO_LAYOUT } from './utils.js';

/**
 * Helper: Creates a 2D rounded rectangle THREE.Shape with independent corner radii.
 * Used for the iconic DMG-01 shell & bezel (larger sweeping bottom-right corner!).
 */
function createAsymmetricRoundedRectShape(w, h, rTL, rTR, rBR, rBL) {
  const x0 = -w / 2;
  const x1 = w / 2;
  const y0 = 0;
  const y1 = h;

  const shape = new THREE.Shape();
  shape.moveTo(x0 + rBL, y0);
  shape.lineTo(x1 - rBR, y0);
  shape.quadraticCurveTo(x1, y0, x1, y0 + rBR);
  shape.lineTo(x1, y1 - rTR);
  shape.quadraticCurveTo(x1, y1, x1 - rTR, y1);
  shape.lineTo(x0 + rTL, y1);
  shape.quadraticCurveTo(x0, y1, x0, y1 - rTL);
  shape.lineTo(x0, y0 + rBL);
  shape.quadraticCurveTo(x0, y0, x0 + rBL, y0);
  return shape;
}

/**
 * Builds the crisp DMG-01 bezel graphics texture (twin magenta/navy stripes + text).
 */
function createBezelTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');

  // Slate-olive vintage bezel base
  ctx.fillStyle = '#656c74';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle soft vignette / satin frame depth
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, 'rgba(255,255,255,0.06)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.09)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Top twin stripes: classic plum-magenta & deep indigo
  const yStripe1 = 24;
  const yStripe2 = 34;

  // Left stripe segment
  ctx.fillStyle = '#97315c';
  ctx.fillRect(28, yStripe1, 96, 4.5);
  ctx.fillStyle = '#333e76';
  ctx.fillRect(28, yStripe2, 96, 4.5);

  // Right stripe segment
  ctx.fillStyle = '#97315c';
  ctx.fillRect(398, yStripe1, 86, 4.5);
  ctx.fillStyle = '#333e76';
  ctx.fillRect(398, yStripe2, 86, 4.5);

  // Header text between stripes
  ctx.fillStyle = '#d3d7db';
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DOT MATRIX WITH STEREO SOUND', 261, 31);

  // Battery label on the left margin
  ctx.fillStyle = '#cfd4d8';
  ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BATTERY', 52, 188);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds the crisp transparent silkscreen decal for front body labels:
 * "GAME BOY", "A", "B", "SELECT", "START"
 */
function createFrontDecalTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 840;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Classic DMG-01 deep indigo-navy ink matching the grasshopper's dark indigo eye accents
  ctx.fillStyle = '#323c6c';

  // Brand title cleanly below screen bezel lip (bezel bottom sits at ~413px)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '700 17px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('LUSORY', 46, 446);
  ctx.font = 'italic 800 30px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('GAME BOY', 128, 444);
  ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('TM', 294, 437);

  // B and A labels cleanly beneath the angled oval button tray
  ctx.save();
  ctx.translate(346, 670);
  ctx.rotate(-0.42);
  ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('B', 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(432, 624);
  ctx.rotate(-0.42);
  ctx.font = '800 24px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('A', 0, 0);
  ctx.restore();

  // SELECT / START labels cleanly below the rubber pills (pills sit at ~726px)
  ctx.save();
  ctx.translate(216, 766);
  ctx.rotate(-0.42);
  ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SELECT', 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(296, 766);
  ctx.rotate(-0.42);
  ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('START', 0, 0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Interactive authentic DMG-01 olive dot-matrix Game Boy LCD screen!
 * Uses a 480x432 canvas (exact 3x integer multiple of 160x144 for the Act 1/3/4
 * retro grasshopper mini-game, and exact 2x integer multiple of 240x216 for the
 * Act 2 cutout speaker self-introduction portrait with animated pixel clouds & sea!).
 */
function createInteractiveLcdScreen() {
  const CW = 480;
  const CH = 432;
  const W = 160;
  const H = 144;
  const PW = 240;
  const PH = 216;
  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Warm sunlit DMG-01 olive-lime 4-tone palette
  const C0 = '#b5ca6c'; // brightest LCD background
  const C1 = '#8cab50'; // mid-light
  const C2 = '#496d38'; // mid-dark
  const C3 = '#1b3822'; // deepest ink

  // Preload cutout DMG-01 speaker portrait sprite (240x216) & pixel-aligned normal color photo (480x432)
  const introImg = new Image();
  let introImgReady = false;
  introImg.onload = () => {
    introImgReady = true;
    state.forceRedraw = true;
  };
  introImg.src = './assets/gameboy/intro-portrait.png';

  const introPhoto = new Image();
  let introPhotoReady = false;
  introPhoto.onload = () => {
    introPhotoReady = true;
    state.forceRedraw = true;
  };
  introPhoto.src = './assets/gameboy/intro-photo.jpg';

  const INTRO_INITIAL_HOLD = 0.38;     // brief initial green pixel beat when entering Act 2
  const INTRO_INITIAL_UP_DUR = 0.72;   // initial bottom-to-top reveal into normal photo
  const GLITCH_DOWN_DUR = 0.38;        // top-to-bottom glitchy green sweep
  const GLITCH_BOUNCE_DUR = 0.07;      // instant ~70ms jitter turnaround at bottom (never rests in green!)
  const GLITCH_UP_DUR = 0.46;          // bottom-to-top clean recovery sweep back to normal photo
  const GLITCH_TOTAL_DUR = GLITCH_DOWN_DUR + GLITCH_BOUNCE_DUR + GLITCH_UP_DUR;

  function nextRandomGlitchDelay() {
    // Snappy random interval between glitch-refresh pulses (1.3s ~ 2.7s)
    return 1.3 + Math.random() * 1.4;
  }

  const state = {
    mode: 'game',       // target mode: 'game' | 'intro'
    shownMode: 'game',  // currently displayed mode (flips cleanly mid-wipe!)
    wipeTimer: 0,       // > 0 while playing retro LCD shutter transition
    wipeDuration: 0.36,
    // Intro mode phases:
    // 'init_hold' -> 'init_up' -> 'idle_photo' <-> 'glitch_pulse' (down-glitch + instant up-recover!)
    introPhase: 'init_hold',
    introPhaseTimer: INTRO_INITIAL_HOLD,
    introSweepElapsed: 0,
    photoReveal: 0,     // 0 = pure DMG-01 pixel portrait, 1 = full true-color normal photo
    glitchIntensity: 0, // 0..1 LCD bug/tear jitter strength during top->bottom glitch refresh
    glitchSeed: 1,
    forceRedraw: true,
    scroll: 0,
    score: 120,
    hopperY: 0,
    hopperVy: 0,
    hopSparkle: 0,
    pressFlash: 0,
    introSparkle: 0,
    obstacles: [
      { x: 118, kind: 'stone' },
      { x: 186, kind: 'star' },
      { x: 245, kind: 'stone' },
    ],
    clouds: [
      { x: 24, y: 34, w: 22 },
      { x: 96, y: 26, w: 28 },
      { x: 148, y: 40, w: 18 },
    ],
    introClouds: [
      { x: 14, y: 24, w: 42 },
      { x: 178, y: 30, w: 44 },
      { x: 112, y: 14, w: 28 },
    ],
    popups: [],
  };

  function setMode(nextMode, { instant = false } = {}) {
    const target = nextMode === 'intro' ? 'intro' : 'game';
    if (!instant && target === state.mode) return;
    state.mode = target;
    if (instant) {
      state.shownMode = target;
      state.wipeTimer = 0;
      state.introSweepElapsed = 0;
      state.glitchIntensity = 0;
      state.pressFlash = 0;
      if (target === 'intro') {
        state.introPhase = 'idle_photo';
        state.introPhaseTimer = nextRandomGlitchDelay();
        state.photoReveal = 1;
      } else {
        state.introPhase = 'init_hold';
        state.introPhaseTimer = INTRO_INITIAL_HOLD;
        state.photoReveal = 0;
      }
      state.forceRedraw = true;
      return;
    }
    state.wipeTimer = state.wipeDuration;
    state.introPhase = 'init_hold';
    state.introPhaseTimer = INTRO_INITIAL_HOLD;
    state.introSweepElapsed = 0;
    state.photoReveal = 0;
    state.glitchIntensity = 0;
    state.pressFlash = 0.7;
    state.forceRedraw = true;
  }

  function px(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  // Tiny crisp 3x5 pixel digits for score HUD
  const DIGITS = {
    '0': ['111', '101', '101', '101', '111'],
    '1': ['010', '110', '010', '010', '111'],
    '2': ['111', '001', '111', '100', '111'],
    '3': ['111', '001', '111', '001', '111'],
    '4': ['101', '101', '111', '001', '001'],
    '5': ['111', '100', '111', '001', '111'],
    '6': ['111', '100', '111', '101', '111'],
    '7': ['111', '001', '010', '010', '010'],
    '8': ['111', '101', '111', '101', '111'],
    '9': ['111', '101', '111', '001', '111'],
    '+': ['000', '010', '111', '010', '000'],
    'L': ['100', '100', '100', '100', '111'],
    'U': ['101', '101', '101', '101', '111'],
    'S': ['111', '100', '111', '001', '111'],
    'O': ['111', '101', '101', '101', '111'],
    'R': ['110', '101', '110', '101', '101'],
    'Y': ['101', '101', '010', '010', '010'],
  };

  function drawPixelText(text, x, y, scale = 2, color = C3) {
    let cx = x;
    for (const ch of text) {
      const glyph = DIGITS[ch];
      if (glyph) {
        for (let r = 0; r < glyph.length; r++) {
          for (let c = 0; c < glyph[r].length; c++) {
            if (glyph[r][c] === '1') {
              px(cx + c * scale, y + r * scale, scale, scale, color);
            }
          }
        }
      }
      cx += 4 * scale;
    }
  }

  // Adorable 12x10 pixel grasshopper sprite facing right
  function drawPixelGrasshopper(x, y, legFrame, isJumping) {
    // Antennae
    px(x + 18, y - 6, 2, 6, C3);
    px(x + 22, y - 8, 2, 8, C3);
    // Head + big cute pixel eye
    px(x + 14, y, 10, 10, C2);
    px(x + 18, y + 2, 4, 4, C0);
    px(x + 20, y + 3, 2, 2, C3);
    // Body & back wing
    px(x + 4, y + 2, 12, 8, C3);
    px(x + 6, y + 4, 8, 4, C2);
    px(x + 2, y + 6, 4, 4, C2);
    // Hind jumping leg
    if (isJumping) {
      px(x + 2, y + 10, 4, 4, C3);
      px(x - 2, y + 12, 4, 2, C3);
    } else {
      const shift = legFrame ? 2 : 0;
      px(x + 4, y + 4, 4, 6, C3);
      px(x + 2 + shift, y + 10, 2, 4, C3);
    }
    // Front legs
    const step = isJumping ? 2 : legFrame ? 0 : 2;
    px(x + 14 + step, y + 10, 2, 4, C3);
    px(x + 18 - step, y + 10, 2, 4, C3);
  }

  function triggerJump(btn = 'A') {
    if (state.shownMode === 'intro') {
      state.introSparkle = 1.0;
      state.pressFlash = 0.65;
      return;
    }
    if (state.hopperY <= 1) {
      state.hopperVy = btn === 'B' ? 118 : 138;
    } else {
      // Cute double-hop perk if mid-air
      state.hopperVy = Math.max(state.hopperVy, 92);
    }
    state.hopSparkle = 1.0;
    state.pressFlash = 1.0;
    state.score += 10;
    state.popups.push({ x: 42, y: 86 - state.hopperY, life: 1.0, text: '+10' });
  }

  function drawPixelSparkle(cx, cy, phase, color = C3) {
    if (phase < 0.25) return;
    if (phase < 0.6) {
      px(cx, cy, 2, 2, color);
      px(cx - 2, cy, 2, 2, C0);
      px(cx + 2, cy, 2, 2, C0);
      px(cx, cy - 2, 2, 2, C0);
      px(cx, cy + 2, 2, 2, C0);
    } else {
      px(cx, cy - 4, 2, 10, color);
      px(cx - 4, cy, 10, 2, color);
      px(cx, cy, 2, 2, C0);
    }
  }

  function drawIntroPortrait(elapsed) {
    const reveal = state.photoReveal; // 0 = full Game Boy pixel portrait, 1 = full true-color normal photo
    const glitch = state.glitchIntensity;
    const splitY = Math.round(CH * (1 - reveal));

    // Fast deterministic-per-frame pseudo-random generator for crisp retro LCD bug/glitch artifacts
    let gSeed = ((Math.floor(elapsed * 42) * 1664525 + state.glitchSeed * 1013904223) >>> 0) || 1;
    const gRand = () => {
      gSeed = (Math.imul(gSeed, 1664525) + 1013904223) >>> 0;
      return gSeed / 4294967296;
    };

    // A. Upper region (0..splitY): Retro DMG-01 olive-green cutout portrait (+ glitch row-tearing & bug blocks!)
    if (splitY > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, CW, splitY);
      ctx.clip();

      ctx.scale(2, 2); // 240x216 -> 480x432 exact crisp 2x pixels!
      ctx.imageSmoothingEnabled = false;

      // Subtle vertical/horizontal screen jitter during strong glitch pulses
      const shakeX = glitch > 0.12 ? Math.round((gRand() - 0.5) * 6 * glitch) : 0;
      const shakeY = glitch > 0.12 ? Math.round((gRand() - 0.5) * 4 * glitch) : 0;

      px(0, 0, PW, PH, C0);

      for (const cl of state.introClouds) {
        px(cl.x + shakeX * 0.5, cl.y, cl.w, 8, C1);
        px(cl.x + 8 + shakeX * 0.5, cl.y - 6, cl.w - 16, 6, C1);
      }

      const seaY = 166;
      px(0, seaY, PW, PH - seaY, C1);
      px(0, seaY, PW, 3, C2);
      const waveShift = (elapsed * 12) % 38;
      for (let row = 0; row < 4; row++) {
        const wy = seaY + 9 + row * 11;
        const dir = row % 2 === 0 ? 1 : -1;
        const off = ((row * 17 + dir * waveShift) % 38 + 38) % 38;
        for (let wx = -38; wx < PW + 38; wx += 38) {
          px(wx + off, wy, 14, 3, C0);
        }
      }

      if (introImgReady) {
        if (glitch > 0.08) {
          // Horizontal scanline row-tearing slices: classic retro hardware glitch feel!
          let sy = 0;
          while (sy < PH) {
            const sliceH = 6 + Math.floor(gRand() * 18);
            const h = Math.min(sliceH, PH - sy);
            const tear = gRand() < 0.52 * glitch ? Math.round((gRand() - 0.5) * 20 * glitch) : 0;
            ctx.drawImage(introImg, 0, sy, PW, h, shakeX + tear, sy + shakeY, PW, h);
            sy += h;
          }
        } else {
          ctx.drawImage(introImg, 0, 0, PW, PH);
        }
      }

      // Corrupt DMG-01 pixel bug blocks & horizontal sync tear lines during glitch pulse!
      if (glitch > 0.08) {
        const splitP = Math.ceil(splitY / 2);
        const blockCount = Math.floor(5 + glitch * 11);
        for (let i = 0; i < blockCount; i++) {
          const bw = 6 + Math.floor(gRand() * 34);
          const bh = 2 + Math.floor(gRand() * 5);
          const bx = Math.floor(gRand() * (PW - bw));
          const by = Math.floor(gRand() * Math.max(4, splitP));
          const col = gRand() < 0.45 ? C3 : gRand() < 0.78 ? C0 : C2;
          px(bx, by, bw, bh, col);
        }
        // Thin full-width dark/bright LCD sync dropout lines
        const lineCount = Math.floor(2 + glitch * 4);
        for (let i = 0; i < lineCount; i++) {
          const ly = Math.floor(gRand() * Math.max(4, splitP));
          px(0, ly, PW, gRand() < 0.65 ? 1 : 2, gRand() < 0.5 ? C3 : C0);
        }
      }

      const sp1 = Math.sin(elapsed * 3.1) * 0.5 + 0.5;
      const sp2 = Math.sin(elapsed * 3.1 + 2.1) * 0.5 + 0.5;
      drawPixelSparkle(164, 58, sp1, C3);
      drawPixelSparkle(182, 114, sp2, C2);
      ctx.restore();

      // Authentic DMG-01 2px dot-matrix grid strictly over the retro Game Boy upper region
      ctx.fillStyle = 'rgba(27, 56, 34, 0.095)';
      for (let y = 0; y < splitY; y += 2) {
        ctx.fillRect(0, y, CW, 1);
      }
      for (let x = 0; x < CW; x += 2) {
        ctx.fillRect(x, 0, 1, splitY);
      }
    }

    // B. Lower region (splitY..CH): Crisp pixel-aligned true-color normal photo
    if (splitY < CH && introPhotoReady) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, splitY, CW, CH - splitY);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(introPhoto, 0, 0, CW, CH);

      // Brief horizontal micro-tear strip right below the downward glitch wavefront for snappy bug feel
      if (glitch > 0.35 && splitY < CH - 12) {
        const bandH = 8 + Math.floor(gRand() * 14);
        const shiftX = Math.round((gRand() - 0.5) * 18 * glitch);
        ctx.drawImage(introPhoto, 0, splitY, CW, bandH, shiftX, splitY, CW, bandH);
      }
      ctx.restore();

      // Ultra-subtle faint LCD glass micro-scanlines so the real photo sits naturally inside the Game Boy bezel
      ctx.fillStyle = 'rgba(18, 32, 24, 0.025)';
      for (let y = splitY - (splitY % 3); y < CH; y += 3) {
        ctx.fillRect(0, y, CW, 1);
      }
    }

    // C. Luminous horizontal refresh scanline (jagged glitch bar going down, crisp bright clean bar coming up!)
    if (reveal > 0.002 && reveal < 0.998) {
      const glowH = glitch > 0.35 ? 26 : 34;
      const scanGrad = ctx.createLinearGradient(0, splitY - glowH * 0.6, 0, splitY + glowH * 0.8);
      scanGrad.addColorStop(0.0, 'rgba(214, 248, 168, 0)');
      scanGrad.addColorStop(0.42, 'rgba(214, 248, 168, 0.55)');
      scanGrad.addColorStop(0.52, 'rgba(255, 255, 246, 0.95)');
      scanGrad.addColorStop(0.68, 'rgba(176, 232, 146, 0.32)');
      scanGrad.addColorStop(1.0, 'rgba(176, 232, 146, 0)');
      ctx.fillStyle = scanGrad;
      ctx.fillRect(0, splitY - glowH * 0.6, CW, glowH * 1.4);

      if (glitch > 0.35) {
        // Broken jagged glitch leading scanline during top->bottom corruption sweep
        ctx.fillStyle = '#f8ffe8';
        ctx.fillRect(0, splitY - 1, CW, 2);
        ctx.fillStyle = C3;
        for (let i = 0; i < 4; i++) {
          const sx = Math.floor(gRand() * CW * 0.8);
          const sw = 24 + Math.floor(gRand() * 72);
          ctx.fillRect(sx, splitY + (i % 2 === 0 ? -3 : 2), sw, 3);
        }
      } else {
        // Crisp luminous clean refresh bar sweeping bottom->top to restore the normal photo
        ctx.fillStyle = '#f8ffe8';
        ctx.fillRect(0, splitY - 1, CW, 3);
      }
    }
  }

  function drawMiniGame(elapsed) {
    ctx.save();
    ctx.scale(3, 3); // 160x144 -> 480x432 exact crisp 3x pixels!
    ctx.imageSmoothingEnabled = false;

    // 1. Background sky fill
    px(0, 0, W, H, C0);

    // 2. Top retro HUD bar
    px(0, 0, W, 20, C1);
    px(0, 20, W, 2, C2);
    drawPixelText('LUSORY', 8, 5, 2, C3);
    const scoreStr = String(state.score % 10000).padStart(4, '0');
    drawPixelText(scoreStr, W - 40, 5, 2, C3);

    // 3. Pixel clouds
    for (const cl of state.clouds) {
      px(cl.x, cl.y, cl.w, 6, C1);
      px(cl.x + 4, cl.y - 4, cl.w - 8, 4, C1);
    }

    // 4. Rolling distant pixel hills
    const hillShift = (state.scroll * 0.35) % 80;
    for (let hx = -80; hx < W + 80; hx += 80) {
      const bx = hx - hillShift;
      px(bx + 10, 96, 56, 18, C1);
      px(bx + 20, 88, 36, 8, C1);
      px(bx + 28, 84, 20, 4, C1);
    }

    // 5. Pixel grass ground & tufts
    px(0, 114, W, 30, C2);
    px(0, 114, W, 3, C3);
    const groundShift = state.scroll % 16;
    for (let gx = -16; gx < W + 16; gx += 16) {
      const rx = gx - groundShift;
      px(rx + 2, 110, 2, 4, C2);
      px(rx + 6, 111, 2, 3, C2);
      px(rx + 4, 122, 6, 2, C1);
      px(rx + 12, 130, 4, 2, C3);
    }

    // 6. Obstacles & collectible stars
    for (const obs of state.obstacles) {
      if (obs.kind === 'stone') {
        px(obs.x, 104, 12, 10, C3);
        px(obs.x + 2, 102, 8, 2, C3);
        px(obs.x + 2, 104, 4, 4, C2);
      } else {
        const bob = Math.sin(elapsed * 5 + obs.x) * 3;
        const sy = 78 + bob;
        px(obs.x + 4, sy, 2, 10, C3);
        px(obs.x, sy + 4, 10, 2, C3);
        px(obs.x + 2, sy + 2, 6, 6, C2);
        px(obs.x + 4, sy + 4, 2, 2, C0);
      }
    }

    // 7. Hero pixel grasshopper
    const legFrame = Math.floor(elapsed * 7) % 2 === 0;
    const ghX = 28;
    const ghY = 100 - state.hopperY;
    if (state.hopperY > 2) {
      px(ghX + 6, 113, 14, 2, C3);
    }
    drawPixelGrasshopper(ghX, ghY, legFrame, state.hopperY > 3);

    // Hop sparkles when button pressed
    if (state.hopSparkle > 0.1) {
      const r = (1 - state.hopSparkle) * 14 + 4;
      px(ghX + 24 + r, ghY - 4, 3, 3, C3);
      px(ghX - 4 - r * 0.6, ghY + 4, 3, 3, C2);
      px(ghX + 12, ghY - 8 - r * 0.5, 3, 3, C3);
    }

    // Floating +10 popups
    for (const pop of state.popups) {
      drawPixelText(pop.text, pop.x, pop.y, 1, C3);
    }

    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;

  let accum = 0;

  function update(dt, elapsed) {
    // Advance retro LCD transition wipe & bottom-to-top normal photo refresh in intro mode
    if (state.wipeTimer > 0) {
      state.wipeTimer = Math.max(0, state.wipeTimer - dt);
      const u = 1 - state.wipeTimer / state.wipeDuration;
      if (u >= 0.48 && state.shownMode !== state.mode) {
        state.shownMode = state.mode;
      }
    } else if (state.shownMode !== state.mode) {
      state.shownMode = state.mode;
    }

    if (state.shownMode === 'intro') {
      const easeInOutCubic = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

      if (state.introPhase === 'init_hold') {
        state.photoReveal = 0;
        state.glitchIntensity = 0;
        state.introPhaseTimer -= dt;
        if (state.introPhaseTimer <= 0) {
          state.introPhase = 'init_up';
          state.introSweepElapsed = 0;
        }
      } else if (state.introPhase === 'init_up') {
        // Initial clean bottom->top reveal into the normal photo when entering Act 2
        state.introSweepElapsed += dt;
        const u = Math.min(1, state.introSweepElapsed / INTRO_INITIAL_UP_DUR);
        state.photoReveal = easeInOutCubic(u);
        state.glitchIntensity = 0;
        if (u >= 1) {
          state.photoReveal = 1;
          state.introPhase = 'idle_photo';
          state.introPhaseTimer = nextRandomGlitchDelay();
        }
      } else if (state.introPhase === 'idle_photo') {
        // Steady normal full-color photo waiting for the next brief glitch-refresh pulse
        state.photoReveal = 1;
        state.glitchIntensity = 0;
        state.introPhaseTimer -= dt;
        if (state.introPhaseTimer <= 0) {
          state.introPhase = 'glitch_pulse';
          state.introSweepElapsed = 0;
          state.glitchSeed = (state.glitchSeed + 1) & 0xffff;
        }
      } else if (state.introPhase === 'glitch_pulse') {
        // Single continuous glitch-refresh pulse:
        //   1) Top -> Bottom rapid glitchy green corruption sweep (with row-tearing & bug jitter)
        //   2) Instantaneous ~70ms jitter bounce at bottom (never pauses in green!)
        //   3) Bottom -> Top crisp clean recovery sweep back to the normal photo!
        state.introSweepElapsed += dt;
        const gt = state.introSweepElapsed;

        if (gt < GLITCH_DOWN_DUR) {
          const u = gt / GLITCH_DOWN_DUR;
          // Slightly jerky stepped/stuttered descent so the downward sweep feels like a real hardware bug!
          const stutter = Math.sin(u * 34.0) * 0.025 * (1 - u * 0.4);
          state.photoReveal = Math.max(0, Math.min(1, 1 - easeInOutCubic(u) + stutter));
          state.glitchIntensity = 0.65 + 0.35 * Math.sin(u * Math.PI);
        } else if (gt < GLITCH_DOWN_DUR + GLITCH_BOUNCE_DUR) {
          state.photoReveal = 0;
          state.glitchIntensity = 1.0;
        } else if (gt < GLITCH_TOTAL_DUR) {
          const u = (gt - GLITCH_DOWN_DUR - GLITCH_BOUNCE_DUR) / GLITCH_UP_DUR;
          state.photoReveal = easeInOutCubic(u);
          // Residual glitch quickly clears as the clean bottom->top scanline restores the photo
          state.glitchIntensity = (1 - u) * 0.45;
        } else {
          state.photoReveal = 1;
          state.glitchIntensity = 0;
          state.introPhase = 'idle_photo';
          state.introPhaseTimer = nextRandomGlitchDelay();
        }
      }
    } else {
      state.photoReveal = 0;
      state.glitchIntensity = 0;
    }

    const isSweeping =
      state.shownMode === 'intro' &&
      (state.introPhase === 'init_up' || state.introPhase === 'glitch_pulse');

    // Physics & background motion
    state.scroll += dt * 34;
    if (state.hopperY > 0 || state.hopperVy > 0) {
      state.hopperY += state.hopperVy * dt;
      state.hopperVy -= 340 * dt;
      if (state.hopperY < 0) {
        state.hopperY = 0;
        state.hopperVy = 0;
      }
    }
    state.hopSparkle = Math.max(0, state.hopSparkle - dt * 2.4);
    state.introSparkle = Math.max(0, state.introSparkle - dt * 2.0);
    state.pressFlash = Math.max(0, state.pressFlash - dt * 3.5);

    for (const obs of state.obstacles) {
      obs.x -= dt * 38;
      if (obs.kind === 'stone' && obs.x > 54 && obs.x < 64 && state.hopperY < 2) {
        state.hopperVy = 115;
      }
      if (obs.x < -18) {
        obs.x = W + 24 + Math.random() * 54;
        obs.kind = Math.random() < 0.45 ? 'star' : 'stone';
      }
    }

    for (const cl of state.clouds) {
      cl.x -= dt * 8;
      if (cl.x + cl.w < -4) cl.x = W + 10;
    }
    for (const cl of state.introClouds) {
      cl.x -= dt * 4.5;
      if (cl.x + cl.w < -6) cl.x = PW + 12;
    }

    for (let i = state.popups.length - 1; i >= 0; i--) {
      state.popups[i].y -= dt * 22;
      state.popups[i].life -= dt * 1.4;
      if (state.popups[i].life <= 0) state.popups.splice(i, 1);
    }

    // Throttle crisp retro LCD redraw to ~24 FPS (full 60 FPS during mode wipe & up/down photo refresh!)
    accum += dt;
    if (!state.forceRedraw && state.wipeTimer <= 0 && !isSweeping && accum < 1 / 24) {
      return { flash: state.pressFlash, photoMix: state.photoReveal, isIntro: state.shownMode === 'intro' };
    }
    accum = 0;
    state.forceRedraw = false;

    if (state.shownMode === 'intro') {
      drawIntroPortrait(elapsed);
    } else {
      drawMiniGame(elapsed);
      // Authentic faint LCD dot-matrix pixel grid over the retro mini-game
      ctx.fillStyle = 'rgba(27, 56, 34, 0.085)';
      for (let y = 0; y < CH; y += 3) {
        ctx.fillRect(0, y, CW, 1);
      }
      for (let x = 0; x < CW; x += 3) {
        ctx.fillRect(x, 0, 1, CH);
      }
    }

    // Authentic DMG-01 LCD contrast shutter wipe during mode switch
    if (state.wipeTimer > 0) {
      const u = 1 - state.wipeTimer / state.wipeDuration;
      const shutter = u < 0.5 ? u * 2 : (1 - u) * 2; // 0 -> 1 -> 0
      const bandH = Math.ceil(CH * shutter);
      ctx.fillStyle = C0;
      ctx.fillRect(0, 0, CW, bandH);
      ctx.fillStyle = C2;
      ctx.fillRect(0, Math.max(0, bandH - 6), CW, 6);
    }

    // Subtle inner screen recess drop shadow along top & left
    ctx.fillStyle = 'rgba(20, 44, 25, 0.14)';
    ctx.fillRect(0, 0, CW, 8);
    ctx.fillRect(0, 0, 8, CH);

    texture.needsUpdate = true;
    return { flash: state.pressFlash, photoMix: state.photoReveal, isIntro: state.shownMode === 'intro' };
  }

  return { texture, setMode, triggerJump, update };
}

/**
 * Constructs the classic Nintendo Game Boy (DMG-01) stylized miniature prop
 * planted vertically & slightly reclined in the mossy grass center-right.
 */
export function createGameBoy() {
  const root = new THREE.Group();
  root.name = 'ClassicGameBoy';

  const W = 1.66;
  const H = 2.72;
  const D = 0.50;
  const frontZ = D * 0.5;

  // Materials — refined matte satin miniature toy finish harmonized with grasshopper
  const shellMat = new THREE.MeshStandardMaterial({
    color: '#dfd8c9', // warm vintage putty-cream
    roughness: 0.56,
    metalness: 0.03,
  });

  const shellRecessMat = new THREE.MeshStandardMaterial({
    color: '#cbc3b2',
    roughness: 0.68,
    metalness: 0.02,
  });

  const grooveMat = new THREE.MeshStandardMaterial({
    color: '#b8b09e',
    roughness: 0.78,
    metalness: 0.02,
  });

  const bezelSideMat = new THREE.MeshStandardMaterial({
    color: '#5b6169',
    roughness: 0.52,
    metalness: 0.05,
  });

  const bezelFrontMat = new THREE.MeshStandardMaterial({
    map: createBezelTexture(),
    roughness: 0.44,
    metalness: 0.04,
  });

  const dpadMat = new THREE.MeshStandardMaterial({
    color: '#2a2d38', // deep charcoal-indigo harmonizing with grasshopper eyes
    roughness: 0.42,
    metalness: 0.06,
  });

  const abButtonMat = new THREE.MeshStandardMaterial({
    color: '#9c325e', // iconic vintage berry-plum
    roughness: 0.32,
    metalness: 0.05,
  });

  const pillBtnMat = new THREE.MeshStandardMaterial({
    color: '#787c84',
    roughness: 0.62,
    metalness: 0.03,
  });

  // 1. Main sculpted shell with iconic large bottom-right curve & soft chamfered bevels
  const bevel = 0.05;
  const bodyShape = createAsymmetricRoundedRectShape(
    W - bevel * 2,
    H - bevel * 2,
    0.08,
    0.08,
    0.34, // iconic DMG-01 sweeping bottom-right corner!
    0.08
  );
  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: D - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
    curveSegments: 14,
  });
  // Center along Z and shift bottom cleanly to y=0
  bodyGeo.translate(0, bevel, -(D - bevel * 2) * 0.5);
  bodyGeo.computeVertexNormals();

  const bodyMesh = new THREE.Mesh(bodyGeo, shellMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyMesh.name = 'GameBoyShell';
  root.add(bodyMesh);

  // 2. Signature top grooves & power slide switch nub
  const topHLine = new THREE.Mesh(new THREE.BoxGeometry(W - 0.14, 0.026, 0.02), grooveMat);
  topHLine.position.set(0, H - 0.21, frontZ - 0.002);
  root.add(topHLine);

  for (const sx of [-0.62, 0.62]) {
    const vLine = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.17, 0.02), grooveMat);
    vLine.position.set(sx, H - 0.115, frontZ - 0.002);
    root.add(vLine);
  }

  // Power switch ridge on top-left
  const powerNub = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.045, 0.14, 3, 0.014), shellRecessMat);
  powerNub.position.set(-0.48, H + 0.01, -0.02);
  powerNub.castShadow = true;
  root.add(powerNub);

  // Side volume & contrast wheel accents
  const volWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 12), grooveMat);
  volWheel.position.set(-W / 2 - 0.005, 1.55, 0.02);
  root.add(volWheel);

  const contrastWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 12), grooveMat);
  contrastWheel.position.set(W / 2 + 0.005, 1.72, 0.02);
  root.add(contrastWheel);

  // 3. Recessed Screen Bezel (slate gray frame with larger bottom-right curve)
  const bezelW = 1.38;
  const bezelH = 1.09;
  const bezelBottomY = 1.38;
  const bezelShape = createAsymmetricRoundedRectShape(bezelW, bezelH, 0.055, 0.055, 0.19, 0.055);
  const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
    curveSegments: 10,
  });
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelSideMat);
  bezelMesh.position.set(0, bezelBottomY, frontZ - 0.012);
  bezelMesh.receiveShadow = true;
  root.add(bezelMesh);

  // Flat UV-mapped bezel artwork face
  const bezelFaceGeo = new THREE.ShapeGeometry(bezelShape, 12);
  // Normalize UVs [0..1] across bezel bounds
  const bPos = bezelFaceGeo.attributes.position;
  const bUvs = new Float32Array(bPos.count * 2);
  for (let i = 0; i < bPos.count; i++) {
    bUvs[i * 2] = (bPos.getX(i) + bezelW / 2) / bezelW;
    bUvs[i * 2 + 1] = bPos.getY(i) / bezelH;
  }
  bezelFaceGeo.setAttribute('uv', new THREE.BufferAttribute(bUvs, 2));
  const bezelFace = new THREE.Mesh(bezelFaceGeo, bezelFrontMat);
  bezelFace.position.set(0, bezelBottomY, frontZ + 0.031);
  bezelFace.receiveShadow = true;
  root.add(bezelFace);

  // 4. Glowing Red BATTERY LED indicator
  const ledMat = new THREE.MeshStandardMaterial({
    color: '#d91f1a',
    emissive: '#e61c12',
    emissiveIntensity: 1.35,
    roughness: 0.25,
  });
  const batteryLed = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), ledMat);
  batteryLed.scale.set(1, 1, 0.55);
  batteryLed.position.set(-0.55, bezelBottomY + 0.67, frontZ + 0.034);
  root.add(batteryLed);

  // Soft tiny LED halo glow sprite
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 64;
  haloCanvas.height = 64;
  const hctx = haloCanvas.getContext('2d');
  const radG = hctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  radG.addColorStop(0, 'rgba(255, 90, 68, 0.85)');
  radG.addColorStop(0.4, 'rgba(255, 65, 45, 0.26)');
  radG.addColorStop(1, 'rgba(255, 65, 45, 0)');
  hctx.fillStyle = radG;
  hctx.fillRect(0, 0, 64, 64);
  const ledHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(haloCanvas),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  );
  ledHalo.position.set(-0.55, bezelBottomY + 0.67, frontZ + 0.055);
  ledHalo.scale.set(0.18, 0.18, 1);
  root.add(ledHalo);

  // 5. Interactive Dot-Matrix LCD Screen + subtle glossy acrylic cover
  const lcd = createInteractiveLcdScreen();
  const lcdW = 0.87;
  const lcdH = 0.785;
  const lcdCenterY = bezelBottomY + bezelH * 0.48;
  const lcdCenterX = 0.04;

  // Dark inner LCD bezel lip
  const lcdRim = new THREE.Mesh(
    new THREE.PlaneGeometry(lcdW + 0.045, lcdH + 0.045),
    new THREE.MeshStandardMaterial({ color: '#394632', roughness: 0.75 })
  );
  lcdRim.position.set(lcdCenterX, lcdCenterY, frontZ + 0.0325);
  root.add(lcdRim);

  const lcdMat = new THREE.MeshStandardMaterial({
    map: lcd.texture,
    emissiveMap: lcd.texture,
    emissive: new THREE.Color('#97b857'),
    emissiveIntensity: 0.42, // warm sunlit backlit-feel LCD so pixel art reads vibrantly!
    roughness: 0.36,
    metalness: 0.02,
  });
  const lcdMesh = new THREE.Mesh(new THREE.PlaneGeometry(lcdW, lcdH), lcdMat);
  lcdMesh.position.set(lcdCenterX, lcdCenterY, frontZ + 0.035);
  lcdMesh.name = 'GameBoyLCD';
  root.add(lcdMesh);

  // Subtle translucent acrylic cover catching warm afternoon specular reflection
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.09,
    roughness: 0.1,
    metalness: 0.0,
    reflectivity: 0.7,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  const glassMesh = new THREE.Mesh(new THREE.PlaneGeometry(lcdW + 0.02, lcdH + 0.02), glassMat);
  glassMesh.position.set(lcdCenterX, lcdCenterY, frontZ + 0.042);
  root.add(glassMesh);

  // Subtle localized warm olive screen bounce light casting soft glow onto the grasshopper's face!
  const screenGlowLight = new THREE.PointLight('#b8d66b', 0.45, 2.4, 2.0);
  screenGlowLight.position.set(lcdCenterX, lcdCenterY, frontZ + 0.35);
  root.add(screenGlowLight);

  // 6. Front Body Silkscreen Decal ("LUSORY GAME BOY", "A", "B", "SELECT", "START")
  const decalMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.14, H - 0.14),
    new THREE.MeshBasicMaterial({
      map: createFrontDecalTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  decalMesh.position.set(0, H * 0.5, frontZ + 0.004);
  root.add(decalMesh);

  // 7. Tactile D-Pad (left-middle deck)
  const dpadCenter = new THREE.Vector3(-0.44, 0.87, frontZ);
  const dpadDish = new THREE.Mesh(new THREE.CylinderGeometry(0.245, 0.255, 0.02, 24), shellRecessMat);
  dpadDish.rotation.x = Math.PI / 2;
  dpadDish.position.set(dpadCenter.x, dpadCenter.y, frontZ - 0.002);
  dpadDish.receiveShadow = true;
  root.add(dpadDish);

  const dpadPivot = new THREE.Group();
  dpadPivot.position.set(dpadCenter.x, dpadCenter.y, frontZ + 0.015);
  root.add(dpadPivot);

  const dpadBarH = new THREE.Mesh(new RoundedBoxGeometry(0.39, 0.132, 0.085, 3, 0.018), dpadMat);
  dpadBarH.position.z = 0.032;
  dpadBarH.castShadow = true;
  dpadBarH.receiveShadow = true;
  dpadPivot.add(dpadBarH);

  const dpadBarV = new THREE.Mesh(new RoundedBoxGeometry(0.132, 0.39, 0.085, 3, 0.018), dpadMat);
  dpadBarV.position.z = 0.032;
  dpadBarV.castShadow = true;
  dpadBarV.receiveShadow = true;
  dpadPivot.add(dpadBarV);

  const dpadDimple = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.012, 16),
    new THREE.MeshStandardMaterial({ color: '#1f222c', roughness: 0.6 })
  );
  dpadDimple.rotation.x = Math.PI / 2;
  dpadDimple.position.z = 0.072;
  dpadPivot.add(dpadDimple);

  // 8. Signature Diagonal A & B Buttons (right-middle deck)
  const abGroup = new THREE.Group();
  abGroup.position.set(0.39, 0.88, frontZ);
  abGroup.rotation.z = 0.42; // classic ergonomic ~24 degree slant
  root.add(abGroup);

  // Elongated recessed tray behind A & B
  const trayShape = createAsymmetricRoundedRectShape(0.56, 0.25, 0.12, 0.12, 0.12, 0.12);
  const trayGeo = new THREE.ExtrudeGeometry(trayShape, {
    depth: 0.016,
    bevelEnabled: false,
    curveSegments: 10,
  });
  trayGeo.translate(0, -0.125, -0.006);
  const abTray = new THREE.Mesh(trayGeo, shellRecessMat);
  abTray.receiveShadow = true;
  abGroup.add(abTray);

  function createActionButton(localX, name) {
    const holder = new THREE.Group();
    holder.position.set(localX, 0, 0.018);

    // Cylindrical shaft + glossy rounded dome cap
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.098, 0.075, 20), abButtonMat);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.032;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    holder.add(shaft);

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.095, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      abButtonMat
    );
    cap.rotation.x = Math.PI / 2;
    cap.scale.set(1, 0.34, 1);
    cap.position.z = 0.068;
    cap.castShadow = true;
    holder.add(cap);

    holder.name = name;
    abGroup.add(holder);
    return holder;
  }

  const buttonB = createActionButton(-0.145, 'ButtonB');
  const buttonA = createActionButton(0.145, 'ButtonA');

  // 9. Diagonal SELECT & START Rubber Pills
  function createPillButton(x, y) {
    const pillGroup = new THREE.Group();
    pillGroup.position.set(x, y, frontZ);
    pillGroup.rotation.z = 0.42;

    const slot = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.068, 0.016, 2, 0.02), shellRecessMat);
    slot.position.z = 0.002;
    pillGroup.add(slot);

    const pill = new THREE.Mesh(new RoundedBoxGeometry(0.185, 0.052, 0.05, 3, 0.022), pillBtnMat);
    pill.position.z = 0.018;
    pill.castShadow = true;
    pillGroup.add(pill);

    root.add(pillGroup);
  }
  createPillButton(-0.13, 0.42);
  createPillButton(0.12, 0.42);

  // 10. Diagonal Speaker Grille Slits (bottom-right)
  const speakerGroup = new THREE.Group();
  speakerGroup.position.set(0.46, 0.33, frontZ);
  speakerGroup.rotation.z = -0.54;
  root.add(speakerGroup);

  for (let i = 0; i < 6; i++) {
    const slit = new THREE.Mesh(
      new RoundedBoxGeometry(0.024, 0.24, 0.018, 2, 0.008),
      new THREE.MeshStandardMaterial({ color: '#8f8878', roughness: 0.85 })
    );
    slit.position.set((i - 2.5) * 0.062, 0, 0.002);
    speakerGroup.add(slit);
  }

  // Position the Game Boy into the mossy hill center-right, slightly reclined
  const groundY = getTerrainHeight(HERO_LAYOUT.gameboyPos.x, HERO_LAYOUT.gameboyPos.z);
  const sinkDepth = 0.18; // firmly embedded in the lush mossy hill!
  root.position.set(HERO_LAYOUT.gameboyPos.x, groundY - sinkDepth, HERO_LAYOUT.gameboyPos.z);
  root.rotation.order = 'YXZ';
  root.rotation.y = HERO_LAYOUT.gameboyYaw;
  root.rotation.x = HERO_LAYOUT.gameboyTiltBack;
  root.rotation.z = -0.035; // tiny organic playful lean in the moss!
  root.updateMatrixWorld(true);

  markPropGroup(root, 'gameboy');
  const basePosX = HERO_LAYOUT.gameboyPos.x;
  const basePosZ = HERO_LAYOUT.gameboyPos.z;
  const baseQuat = root.quaternion.clone();
  const propTarget = createIdentityPropTransform();
  const propCurrent = createIdentityPropTransform();
  const propDeltaQuat = new THREE.Quaternion();

  function applyPropTransformNow() {
    const gx = basePosX + propCurrent.dx;
    const gz = basePosZ + propCurrent.dz;
    const gy = getTerrainHeight(gx, gz) - sinkDepth + propCurrent.dy;
    root.position.set(gx, gy, gz);
    propTransformToQuat(propCurrent, propDeltaQuat);
    root.quaternion.copy(propDeltaQuat).multiply(baseQuat);
    root.scale.setScalar(propCurrent.scale);
  }

  function setPropTransform(rawTx, { instant = false } = {}) {
    copyPropTransform(propTarget, normalizePropTransform(rawTx));
    if (instant) {
      copyPropTransform(propCurrent, propTarget);
      applyPropTransformNow();
      root.updateMatrixWorld(true);
    }
  }

  // Button depression & spring animation state
  const anim = {
    aDepth: 0,
    bDepth: 0,
    dpadTiltX: 0,
    dpadTiltY: 0,
    aTarget: 0,
    bTarget: 0,
    dpadTargetX: 0,
    dpadTargetY: 0,
  };

  const baseButtonZ = 0.018;

  function pressButton(which = 'A', holdMs = 155) {
    if (which === 'A') {
      anim.aTarget = 0.046;
      lcd.triggerJump('A');
      setTimeout(() => {
        anim.aTarget = 0;
      }, holdMs);
    } else if (which === 'B') {
      anim.bTarget = 0.046;
      lcd.triggerJump('B');
      setTimeout(() => {
        anim.bTarget = 0;
      }, holdMs);
    } else if (which === 'DPAD') {
      anim.dpadTargetY = 0.14;
      anim.dpadTargetX = (Math.random() - 0.5) * 0.1;
      lcd.triggerJump('A');
      setTimeout(() => {
        anim.dpadTargetX = 0;
        anim.dpadTargetY = 0;
      }, holdMs + 40);
    }
  }

  // Helper world-space anchor getters for exact Grasshopper alignment!
  function getWorldPosOf(obj, localOffset = new THREE.Vector3()) {
    root.updateMatrixWorld(true);
    return localOffset.clone().applyMatrix4(obj.matrixWorld);
  }

  const lcdEmissiveOlive = new THREE.Color('#97b857');
  const lcdEmissivePhoto = new THREE.Color('#ffffff');
  const screenGlowOlive = new THREE.Color('#b8d66b');
  const screenGlowPhoto = new THREE.Color('#e6f0f5');

  return {
    group: root,
    visibleHeight: H - sinkDepth,
    pressButton,
    setScreenMode: lcd.setMode,
    setPropTransform,
    getPropTransform: () => ({ ...propTarget }),
    getButtonWorldPosition(which = 'A') {
      if (which === 'A') return getWorldPosOf(buttonA, new THREE.Vector3(0, 0, 0.075));
      if (which === 'B') return getWorldPosOf(buttonB, new THREE.Vector3(0, 0, 0.075));
      return getWorldPosOf(dpadPivot, new THREE.Vector3(0.06, 0, 0.075));
    },
    getScreenWorldCenter() {
      return getWorldPosOf(lcdMesh, new THREE.Vector3(0, 0, 0));
    },
    getFrontNormalWorld() {
      root.updateMatrixWorld(true);
      const q = new THREE.Quaternion();
      root.getWorldQuaternion(q);
      return new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
    },
    update(dt, elapsed) {
      dampPropTransform(propCurrent, propTarget, 6.5, dt);
      applyPropTransformNow();

      // Smooth springy physical depression of A / B / D-pad
      const speed = 1 - Math.exp(-28 * dt);
      anim.aDepth += (anim.aTarget - anim.aDepth) * speed;
      anim.bDepth += (anim.bTarget - anim.bDepth) * speed;
      anim.dpadTiltX += (anim.dpadTargetX - anim.dpadTiltX) * speed;
      anim.dpadTiltY += (anim.dpadTargetY - anim.dpadTiltY) * speed;

      buttonA.position.z = baseButtonZ - anim.aDepth;
      buttonB.position.z = baseButtonZ - anim.bDepth;
      dpadPivot.rotation.x = anim.dpadTiltX;
      dpadPivot.rotation.y = anim.dpadTiltY;

      // Update retro dot-matrix LCD game / intro portrait & smoothly shift backlight to neutral white for normal photo!
      const { flash, photoMix, isIntro } = lcd.update(dt, elapsed);
      lcdMat.emissive.copy(lcdEmissiveOlive).lerp(lcdEmissivePhoto, photoMix);
      lcdMat.emissiveIntensity = 0.42 + photoMix * 0.22 + (isIntro ? 0 : flash * 0.24);
      // Eliminate the central bright specular hotspot from PointLight + acrylic glass cover in Act 2 intro mode!
      lcdMat.roughness = isIntro ? 0.96 : 0.36;
      glassMesh.visible = !isIntro;
      screenGlowLight.color.copy(screenGlowOlive).lerp(screenGlowPhoto, photoMix);
      screenGlowLight.intensity = isIntro ? 0 : 0.44 + flash * 0.42;

      // Subtle living pulse on ruby-red battery LED
      const ledPulse = 1.0 + Math.sin(elapsed * 2.4) * 0.08;
      ledMat.emissiveIntensity = 1.35 * ledPulse;
      ledHalo.scale.setScalar(0.16 * ledPulse);
    },
  };
}
