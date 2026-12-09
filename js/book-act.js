import * as THREE from 'three';
import { createGrasshopperRig } from './grasshopper.js';
import { MEADOW_CIRCLE, createMeadowWalk } from './meadow-circle-act.js';
import {
  IDENTITY_PROP_TRANSFORM,
  copyPropTransform,
  createIdentityPropTransform,
  lerpPropTransform,
  markPropGroup,
  normalizePropTransform,
  propTransformToQuat,
  visibilityCheckedRaycast,
} from './prop-transforms.js';
import { createBogostMask, createBogostSign, createProtestSign } from './protest-sign.js';
import { damp, getTerrainHeight, lerp, smoothstep } from './utils.js';

// Target staging for Act 2: foreground-left closer to Act 2's pulled-back camera (matching red-box framing)
const BOOK_TARGET_X = -3.22;
const BOOK_TARGET_Z = 6.25;
const BOOK_TARGET_YAW = 0.28; // 3/4 turn toward camera: shows full front cover + classic gold/red spine!
const BOOK_REST_PITCH = -0.14; // leans gently backward (~8°) onto the two grasshoppers' hands behind it!
const BOOK_OPEN_ANGLE = -2.82; // ~-162° wide-open double-page spread facing the audience!

// Authentic physical proportions from Bernard Suits' hardcover edition (331x500 cover ratio = 0.662)
const BOOK_H = 2.54;
const BOOK_W = 1.68;
const BOOK_D = 0.28;
const BOARD_T = 0.028;
const OVERHANG = 0.036;

// Cloth green matched directly to the scanned cover artwork (#176f42)
const CLOTH_GREEN = '#1b6d43';
const CLOTH_DARK = '#114d2e';

/**
 * Generates a tileable subtle linen bookcloth bump texture so sunlight & rim light
 * catch authentic woven fabric grain across the cover, spine, and back board.
 */
function createBookclothBumpTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // Subtle woven linen warp & weft lines
  for (let y = 0; y < size; y += 3) {
    const tone = 118 + ((y * 17) % 22);
    ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 3) {
    const tone = 114 + ((x * 23) % 24);
    ctx.fillStyle = `rgba(${tone},${tone},${tone},0.55)`;
    ctx.fillRect(x, 0, 1, size);
  }

  // Organic fine cloth tooth variation
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4800; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = Math.floor(104 + rand() * 48);
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4.5);
  return tex;
}

/**
 * Paints the authentic hardcover spine matching the physical reference photograph:
 * Forest green bookcloth, subtle vintage edge wear & hinge creases, and crisp vertical
 * gold + terracotta serif lettering: "SUITS   The Grasshopper   Games, Life and Utopia   TORONTO".
 */
function createSpineTexture() {
  const W = 256;
  const H = 1536;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Rich vintage cloth green base with subtle cylindrical lighting curvature
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0.0, '#135734');
  grad.addColorStop(0.14, '#1b6d43');
  grad.addColorStop(0.5, '#21794b');
  grad.addColorStop(0.86, '#1b6d43');
  grad.addColorStop(1.0, '#125030');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Fine cloth grain overlay
  ctx.fillStyle = 'rgba(255, 252, 230, 0.035)';
  for (let y = 0; y < H; y += 4) {
    ctx.fillRect(0, y, W, 1);
  }
  ctx.fillStyle = 'rgba(0, 18, 8, 0.05)';
  for (let x = 0; x < W; x += 5) {
    ctx.fillRect(x, 0, 1, H);
  }

  // Subtle vintage rub/wear along top & bottom spine caps and front/back hinges
  const topWear = ctx.createLinearGradient(0, 0, 0, 52);
  topWear.addColorStop(0, 'rgba(206, 178, 108, 0.28)');
  topWear.addColorStop(1, 'rgba(206, 178, 108, 0)');
  ctx.fillStyle = topWear;
  ctx.fillRect(0, 0, W, 52);

  const botWear = ctx.createLinearGradient(0, H - 52, 0, H);
  botWear.addColorStop(0, 'rgba(206, 178, 108, 0)');
  botWear.addColorStop(1, 'rgba(182, 152, 86, 0.30)');
  ctx.fillStyle = botWear;
  ctx.fillRect(0, H - 52, W, 52);

  // Subtle vertical hinge crease shadows near left & right borders
  ctx.fillStyle = 'rgba(6, 28, 16, 0.24)';
  ctx.fillRect(14, 0, 5, H);
  ctx.fillRect(W - 19, 0, 5, H);

  // Vertical spine typography (rotated 90° clockwise, reading top-to-bottom like Image 2)
  ctx.save();
  ctx.translate(W * 0.5, 0);
  ctx.rotate(Math.PI / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // "SUITS" — classic warm antique gold serif
  ctx.fillStyle = '#d4af52';
  ctx.font = '600 50px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('SUITS', 110, 2);

  // "The Grasshopper" — graceful gold serif
  ctx.fillStyle = '#d8b458';
  ctx.font = '600 62px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('The Grasshopper', 310, 2);

  // "Games, Life and Utopia" — iconic vintage crimson/terracotta red!
  ctx.fillStyle = '#c8422d';
  ctx.font = '600 58px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('Games, Life and Utopia', 770, 2);

  // "TORONTO" — bottom publisher stamp in warm gold
  ctx.fillStyle = '#cfa94c';
  ctx.font = '600 44px "Cormorant Garamond", Georgia, serif';
  ctx.fillText('TORONTO', 1298, 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Paints the vintage forest-green cloth back board with delicate edge patina.
 */
function createBackCoverTexture() {
  const W = 512;
  const H = 768;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = CLOTH_GREEN;
  ctx.fillRect(0, 0, W, H);

  // Soft aged vignette around perimeter
  const rad = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.25, W * 0.5, H * 0.5, H * 0.65);
  rad.addColorStop(0, 'rgba(255, 255, 235, 0.04)');
  rad.addColorStop(1, 'rgba(6, 32, 18, 0.26)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // Subtle cloth weave
  ctx.fillStyle = 'rgba(255, 250, 225, 0.03)';
  for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates realistic stacked paper page-edge texture (either cream paper or ochre-gold stained top edge).
 */
function createPageEdgeTexture(stainedTop = false) {
  const W = 256;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = stainedTop ? '#d59326' : '#ebe3cf';
  ctx.fillRect(0, 0, W, H);

  // Fine stacked page-leaf lines running parallel to the covers
  let seed = stainedTop ? 913 : 337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (stainedTop) {
    // Lines run along X (from spine to fore-edge) across Z thickness (canvas Y)
    for (let y = 0; y < H; y += 3) {
      const a = 0.06 + rand() * 0.14;
      ctx.fillStyle = rand() > 0.45 ? `rgba(118, 68, 12, ${a})` : `rgba(255, 224, 140, ${a * 0.8})`;
      ctx.fillRect(0, y, W, 1 + (rand() > 0.7 ? 1 : 0));
    }
    // Slight warm darkening near spine
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(85, 48, 8, 0.26)');
    g.addColorStop(0.18, 'rgba(85, 48, 8, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else {
    // Fore-edge & bottom edge: fine vertical sheet lines across Z thickness (canvas X)
    for (let x = 0; x < W; x += 3) {
      const a = 0.05 + rand() * 0.12;
      ctx.fillStyle = rand() > 0.4 ? `rgba(110, 96, 70, ${a})` : `rgba(255, 252, 244, ${a})`;
      ctx.fillRect(x, 0, 1 + (rand() > 0.75 ? 1 : 0), H);
    }
    // Inner cover crevice shadow at left & right edges of page block
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(34, 42, 32, 0.30)');
    g.addColorStop(0.08, 'rgba(34, 42, 32, 0)');
    g.addColorStop(0.92, 'rgba(34, 42, 32, 0)');
    g.addColorStop(1, 'rgba(34, 42, 32, 0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Paints an authentic warm-ivory vintage book inner page texture (left or right spread page)
 * with soft inner-spine gutter shading, delicate paper grain, and clean understated running header
 * so the open book reads crisply and leaves generous clean canvas for Act 3 presentation content.
 */
function createInnerPageTexture(side = 'right', illustration = null) {
  const W = 768;
  const H = 1152;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Warm vintage cream book paper
  ctx.fillStyle = '#f2ead6';
  ctx.fillRect(0, 0, W, H);

  // Subtle paper fiber grain
  let seed = side === 'left' ? 7109 : 4813;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * W);
    const y = Math.floor(rand() * H);
    const dark = rand() > 0.5;
    ctx.fillStyle = dark ? 'rgba(128, 112, 84, 0.045)' : 'rgba(255, 253, 246, 0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Ultra-subtle, very pale inner-spine gutter shadow so presentation text reads effortlessly across the spread
  const gutterGrad =
    side === 'left'
      ? ctx.createLinearGradient(W - 96, 0, W, 0)
      : ctx.createLinearGradient(0, 0, 96, 0);
  if (side === 'left') {
    gutterGrad.addColorStop(0, 'rgba(92, 82, 66, 0)');
    gutterGrad.addColorStop(0.65, 'rgba(92, 82, 66, 0.025)');
    gutterGrad.addColorStop(1, 'rgba(84, 74, 58, 0.075)');
  } else {
    gutterGrad.addColorStop(0, 'rgba(84, 74, 58, 0.075)');
    gutterGrad.addColorStop(0.35, 'rgba(92, 82, 66, 0.025)');
    gutterGrad.addColorStop(1, 'rgba(92, 82, 66, 0)');
  }
  ctx.fillStyle = gutterGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle aged perimeter warmth
  const outerGrad = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.3, W * 0.5, H * 0.5, H * 0.65);
  outerGrad.addColorStop(0, 'rgba(255, 252, 240, 0)');
  outerGrad.addColorStop(1, 'rgba(138, 116, 78, 0.14)');
  ctx.fillStyle = outerGrad;
  ctx.fillRect(0, 0, W, H);

  // Delicate classic book running header & thin rule (understated so slide text reads effortlessly)
  ctx.fillStyle = 'rgba(62, 54, 42, 0.42)';
  ctx.font = 'italic 500 22px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(side === 'left' ? 'BERNARD SUITS' : 'THE GRASSHOPPER', W * 0.5, 68);

  ctx.strokeStyle = 'rgba(72, 62, 48, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(96, 92);
  ctx.lineTo(W - 96, 92);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  if (side === 'left' && illustration?.boulderImg && illustration?.bodyImg) {
    const { boulderImg, bodyImg } = illustration;
    const basePaperCanvas = document.createElement('canvas');
    basePaperCanvas.width = W;
    basePaperCanvas.height = H;
    basePaperCanvas.getContext('2d').drawImage(canvas, 0, 0);

    const ILL_W = 784;
    const ILL_H = 564;
    const scale = (W - 160) / ILL_W;
    const ox = (W - ILL_W * scale) * 0.5;
    const oy = (H - ILL_H * scale) * 0.48;

    // Slope line in illustration coordinates: y = m*x + b
    const SLOPE_M = -0.4514;
    const SLOPE_B = 556.06;
    const slopeNorm = Math.hypot(1, SLOPE_M);
    const dirX = 1 / slopeNorm;
    const dirY = SLOPE_M / slopeNorm;

    const BOULDER_CX = 601;
    const BOULDER_CY = 146;
    const HIND_PIVOT_X = 176;
    const HIND_PIVOT_Y = 476;

    const drawAnimatedFrame = (elapsed = 0) => {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.drawImage(basePaperCanvas, 0, 0);

      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = 0.88;

      // 1. Slope line + subtle endless-treadmill ground ticks sliding down-left
      ctx.strokeStyle = '#252320';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(24, SLOPE_M * 24 + SLOPE_B);
      ctx.lineTo(758, SLOPE_M * 758 + SLOPE_B);
      ctx.stroke();

      const tickSpan = 680;
      const tickOffset = (elapsed * 64) % tickSpan;
      for (let i = 0; i < 4; i++) {
        const u = ((tickSpan - tickOffset + i * (tickSpan / 4)) % tickSpan) / tickSpan;
        const tx = 44 + u * tickSpan;
        const ty = SLOPE_M * tx + SLOPE_B + 7;
        const edgeFade = Math.sin(u * Math.PI);
        ctx.save();
        ctx.globalAlpha = 0.55 * edgeFade;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(tx - 6, ty - SLOPE_M * 6);
        ctx.lineTo(tx + 6, ty + SLOPE_M * 6);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Rhythmic Sisyphus push cycle
      const pushPhase = elapsed * 2.7;
      const pushWave = Math.sin(pushPhase);
      const pushPulse = Math.max(0, pushWave);

      // Boulder rotates continuously clockwise with a slight surge on each push
      const boulderAngle = elapsed * 0.52 + pushWave * 0.045;
      const boulderShift = pushPulse * 2.2;
      ctx.save();
      ctx.translate(BOULDER_CX + dirX * boulderShift, BOULDER_CY + dirY * boulderShift);
      ctx.rotate(boulderAngle);
      ctx.drawImage(boulderImg, -boulderImg.naturalWidth * 0.5, -boulderImg.naturalHeight * 0.5);
      ctx.restore();

      // Grasshopper leans & surges along the slope with subtle squash-and-stretch effort
      const stride = pushWave * 3.8;
      const tilt = pushWave * 0.022;
      const squashY = 1 - pushPulse * 0.018;
      const stretchX = 1 + pushPulse * 0.012;
      ctx.save();
      ctx.translate(HIND_PIVOT_X + dirX * stride, HIND_PIVOT_Y + dirY * stride);
      ctx.rotate(tilt);
      ctx.scale(stretchX, squashY);
      ctx.translate(-HIND_PIVOT_X, -HIND_PIVOT_Y);
      ctx.drawImage(bodyImg, 0, 0);
      ctx.restore();

      ctx.restore();
      tex.needsUpdate = true;
    };

    drawAnimatedFrame(0);
    tex.userData.updateIllustration = drawAnimatedFrame;
  } else if (side === 'left' && illustration) {
    const drawW = W - 160;
    const drawH = drawW * (illustration.naturalHeight / illustration.naturalWidth);
    const drawX = (W - drawW) * 0.5;
    const drawY = (H - drawH) * 0.48;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.88;
    ctx.drawImage(illustration, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  return tex;
}

/**
 * Generates rich procedural walnut/oak wood color & bump textures for the Act 5
 * wooden door, supporting horizontal rail grain or vertical tongue-and-groove planks.
 */
function createWoodDoorMaps({ horizontal = false, planked = false } = {}) {
  const W = 512;
  const H = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = W;
  bumpCanvas.height = H;
  const bctx = bumpCanvas.getContext('2d');

  // Rich warm oiled walnut/oak base
  const baseGrad = ctx.createLinearGradient(0, 0, horizontal ? 0 : W, horizontal ? H : 0);
  baseGrad.addColorStop(0.0, '#864e2b');
  baseGrad.addColorStop(0.35, '#995c35');
  baseGrad.addColorStop(0.7, '#7e4726');
  baseGrad.addColorStop(1.0, '#8e5430');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, W, H);

  let seed = (horizontal ? 4127 : 1931) + (planked ? 773 : 0);
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Organic wavy wood grain fibers & cathedral growth-ring bands
  const strandCount = 320;
  for (let i = 0; i < strandCount; i++) {
    const pos = rand() * W;
    const width = 1 + rand() * 3.2;
    const dark = rand() > 0.36;
    const alpha = 0.04 + rand() * 0.11;
    const waveFreq = 0.008 + rand() * 0.014;
    const waveAmp = 2.0 + rand() * 6.5;
    const wavePhase = rand() * Math.PI * 2;

    ctx.strokeStyle = dark
      ? `rgba(42, 19, 8, ${alpha})`
      : `rgba(214, 152, 92, ${alpha * 0.78})`;
    ctx.lineWidth = width;

    bctx.strokeStyle = dark
      ? `rgba(68, 68, 68, ${alpha * 1.4})`
      : `rgba(176, 176, 176, ${alpha * 1.1})`;
    bctx.lineWidth = width;

    const drawStrand = (targetCtx) => {
      targetCtx.beginPath();
      for (let s = 0; s <= H; s += 24) {
        const offset = Math.sin(s * waveFreq + wavePhase) * waveAmp;
        const x = horizontal ? s : pos + offset;
        const y = horizontal ? pos + offset : s;
        if (s === 0) targetCtx.moveTo(x, y);
        else targetCtx.lineTo(x, y);
      }
      targetCtx.stroke();
    };
    drawStrand(ctx);
    drawStrand(bctx);
  }

  // Fine dark wood pore flecks
  for (let i = 0; i < 650; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const len = 6 + rand() * 18;
    const a = 0.06 + rand() * 0.14;
    ctx.fillStyle = `rgba(34, 15, 6, ${a})`;
    bctx.fillStyle = `rgba(52, 52, 52, ${a * 1.6})`;
    if (horizontal) {
      ctx.fillRect(x, y, len, 1.3);
      bctx.fillRect(x, y, len, 1.3);
    } else {
      ctx.fillRect(x, y, 1.3, len);
      bctx.fillRect(x, y, 1.3, len);
    }
  }

  if (planked) {
    // Vertical tongue-and-groove V-chamfer plank seams + subtle recess edge AO
    const plankCount = 4;
    for (let p = 1; p < plankCount; p++) {
      const sx = Math.round((W * p) / plankCount);
      ctx.fillStyle = 'rgba(28, 12, 5, 0.58)';
      ctx.fillRect(sx - 2, 0, 4, H);
      ctx.fillStyle = 'rgba(218, 158, 96, 0.22)';
      ctx.fillRect(sx + 2, 0, 2, H);

      bctx.fillStyle = 'rgba(24, 24, 24, 0.85)';
      bctx.fillRect(sx - 2, 0, 4, H);
    }
    const edgeShade = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.22, W * 0.5, H * 0.5, W * 0.68);
    edgeShade.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
    edgeShade.addColorStop(1.0, 'rgba(26, 11, 4, 0.28)');
    ctx.fillStyle = edgeShade;
    ctx.fillRect(0, 0, W, H);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.anisotropy = 4;
  return { map, bumpMap };
}

/**
 * Draws the horizontal "PULLSH" black-and-white rounded sticker placed on the glass pane.
 */
function createPullshStickerTexture() {
  const W = 1024;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, W, H);

  const roundRectPath = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  // Thin off-white sticker backing border
  roundRectPath(12, 12, W - 24, H - 24, 28);
  ctx.fillStyle = '#e5e5e0';
  ctx.fill();

  // Matte-satin charcoal-black sticker body
  roundRectPath(22, 22, W - 44, H - 44, 20);
  ctx.fillStyle = '#17191c';
  ctx.fill();

  // Subtle realistic edge wear along the white perimeter
  let seed = 8819;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 160; i++) {
    const x = 12 + rand() * (W - 24);
    const y = 12 + rand() * (H - 24);
    if (x < 26 || x > W - 26 || y < 26 || y > H - 26) {
      ctx.fillStyle = `rgba(90, 94, 98, ${0.15 + rand() * 0.25})`;
      ctx.fillRect(x, y, 4, 4);
    }
  }

  // Bold horizontal uppercase letters: P U L L S H
  const letters = ['P', 'U', 'L', 'L', 'S', 'H'];
  ctx.fillStyle = '#f4f3ee';
  ctx.font = '700 132px "Plus Jakarta Sans", "Arial Black", Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const leftPad = 152;
  const stepX = (W - leftPad * 2) / (letters.length - 1);
  for (let i = 0; i < letters.length; i++) {
    ctx.fillText(letters[i], leftPad + i * stepX, H * 0.52);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Draws the shared hand-inked sage-green comic speech bubble base on a 512x448 canvas.
 */
function drawComicBubbleBase(ctx, W, H, tailSide = 'right') {
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (tailSide === 'left') {
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
  }

  const cx = 256;
  const cy = 184;
  const rx = 216;
  const ry = 148;
  const tStart = 0.20 * Math.PI;
  const tEnd = 0.34 * Math.PI;

  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, tEnd, Math.PI * 2 + tStart, false);
  ctx.lineTo(476, 408);
  ctx.closePath();

  const fillGrad = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
  fillGrad.addColorStop(0.0, '#c2dc92');
  fillGrad.addColorStop(0.55, '#b4cf84');
  fillGrad.addColorStop(1.0, '#a6c276');
  ctx.fillStyle = fillGrad;
  ctx.fill();

  ctx.lineWidth = 15;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#141614';
  ctx.stroke();

  // Subtle second ink pass on upper-left arc for hand-drawn line-weight character
  ctx.beginPath();
  ctx.ellipse(cx - 2, cy - 1, rx - 1, ry - 1, 0, Math.PI * 0.92, Math.PI * 1.65, false);
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#141614';
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws the hand-inked sage-green comic speech bubble with a bold white "?"
 * for the confused left Act 5 grasshopper.
 */
function createQuestionBubbleTexture(tailSide = 'right') {
  const W = 512;
  const H = 448;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  drawComicBubbleBase(ctx, W, H, tailSide);

  // Bold hand-inked white "?" with thick black comic outline (never mirrored)
  ctx.save();
  ctx.translate(256, 180);
  ctx.rotate(0.11);
  ctx.scale(0.68, 0.68);

  const traceQuestionHook = () => {
    ctx.beginPath();
    ctx.moveTo(-48, -32);
    ctx.bezierCurveTo(-50, -108, 4, -112, 34, -100);
    ctx.bezierCurveTo(72, -84, 72, -32, 36, -6);
    ctx.bezierCurveTo(6, 16, -2, 34, -4, 62);
  };

  traceQuestionHook();
  ctx.strokeStyle = '#141614';
  ctx.lineWidth = 42;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'round';
  ctx.stroke();

  traceQuestionHook();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 22;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Chunky comic dot underneath
  ctx.save();
  ctx.translate(-8, 102);
  ctx.rotate(-0.15);
  ctx.beginPath();
  ctx.ellipse(0, 0, 19, 16, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#141614';
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates 3 distinct animated comic "tangled scribble" bubble frames for the
 * perplexed right Act 5 grasshopper.
 */
function createTangleBubbleFrames(tailSide = 'left') {
  const W = 512;
  const H = 448;
  const seeds = [1371, 5093, 9777];

  return seeds.map((initialSeed, frameIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    drawComicBubbleBase(ctx, W, H, tailSide);

    let seed = initialSeed;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const makeCoilPoints = (count, maxRx, maxRy, phaseStart) => {
      const pts = [];
      let ang = phaseStart;
      for (let i = 0; i < count; i++) {
        ang += 1.45 + rand() * 0.92;
        const rad = 0.42 + rand() * 0.58;
        const driftX = (rand() - 0.5) * 26;
        const driftY = (rand() - 0.5) * 18;
        pts.push({
          x: 256 + Math.cos(ang) * maxRx * rad + driftX,
          y: 184 + Math.sin(ang) * maxRy * rad + driftY,
        });
      }
      return pts;
    };

    const drawSplineCoil = (pts) => {
      ctx.beginPath();
      const firstMidX = (pts[0].x + pts[1].x) * 0.5;
      const firstMidY = (pts[0].y + pts[1].y) * 0.5;
      ctx.moveTo(firstMidX, firstMidY);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const my = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.strokeStyle = '#141614';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const basePhase = frameIdx * 2.15;
    drawSplineCoil(makeCoilPoints(19, 134, 88, basePhase));
    drawSplineCoil(makeCoilPoints(11, 102, 68, basePhase + 1.1));
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  });
}

/**
 * Draws the cheeky ">_<" tongue-out laughing emoji inside the sage-green speech
 * bubble for the amused Act 6 right grasshopper.
 */
function createLaughEmojiBubbleTexture(tailSide = 'left') {
  const W = 512;
  const H = 448;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  drawComicBubbleBase(ctx, W, H, tailSide);

  ctx.save();
  ctx.translate(256, 184);
  const r = 92;

  // Golden-amber emoji face circle
  const faceGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.12, 0, 0, r);
  faceGrad.addColorStop(0.0, '#ffc03d');
  faceGrad.addColorStop(0.7, '#f9a825');
  faceGrad.addColorStop(1.0, '#ef9616');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Squinting "> <" eyes
  ctx.strokeStyle = '#38252d';
  ctx.lineWidth = 15;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(-48, -32);
  ctx.lineTo(-17, -14);
  ctx.lineTo(-48, 4);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(48, -32);
  ctx.lineTo(17, -14);
  ctx.lineTo(48, 4);
  ctx.stroke();

  // Wide laughing mouth cavity + white upper teeth + bright pink tongue
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-54, 15);
  ctx.lineTo(54, 15);
  ctx.bezierCurveTo(54, 78, -54, 78, -54, 15);
  ctx.closePath();
  ctx.fillStyle = '#991666';
  ctx.fill();
  ctx.clip();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-56, 14, 112, 14);
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(-34, 34);
  ctx.bezierCurveTo(-34, 92, 34, 92, 34, 34);
  ctx.quadraticCurveTo(0, 27, -34, 34);
  ctx.closePath();
  ctx.fillStyle = '#ff1a8c';
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Draws the queasy green-vomiting emoji inside the sage-green speech bubble
 * for the shocked Act 7 right grasshopper.
 */
function createVomitEmojiBubbleTexture(tailSide = 'left') {
  const W = 512;
  const H = 448;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  drawComicBubbleBase(ctx, W, H, tailSide);

  ctx.save();
  ctx.translate(256, 178);
  const r = 88;

  // Golden-amber emoji face circle
  const faceGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.12, 0, 0, r);
  faceGrad.addColorStop(0.0, '#ffd447');
  faceGrad.addColorStop(0.7, '#f8ae1c');
  faceGrad.addColorStop(1.0, '#ea8c0f');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Furrowed worried eyebrows
  ctx.strokeStyle = '#3f2814';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-48, -42);
  ctx.quadraticCurveTo(-32, -44, -22, -56);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(48, -42);
  ctx.quadraticCurveTo(32, -44, 22, -56);
  ctx.stroke();

  // Tightly squinted "> <" eyes
  ctx.lineWidth = 14;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-46, -28);
  ctx.lineTo(-16, -13);
  ctx.lineTo(-46, 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(46, -28);
  ctx.lineTo(16, -13);
  ctx.lineTo(46, 2);
  ctx.stroke();

  // Wide arched mouth opening with upper white rim
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-54, 68);
  ctx.bezierCurveTo(-56, 12, 56, 12, 54, 68);
  ctx.quadraticCurveTo(0, 74, -54, 68);
  ctx.closePath();
  ctx.fillStyle = '#3f2814';
  ctx.fill();
  ctx.clip();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(0, 22, 50, 20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Pouring bright green vomit stream + bottom puddle + droplets
  const vomitGrad = ctx.createLinearGradient(0, 30, 0, 108);
  vomitGrad.addColorStop(0.0, '#53a645');
  vomitGrad.addColorStop(0.65, '#68b94d');
  vomitGrad.addColorStop(1.0, '#78c953');
  ctx.fillStyle = vomitGrad;
  ctx.beginPath();
  ctx.moveTo(-38, 34);
  ctx.quadraticCurveTo(0, 27, 38, 34);
  ctx.lineTo(38, 84);
  ctx.bezierCurveTo(66, 86, 68, 94, 48, 97);
  ctx.bezierCurveTo(70, 102, 66, 110, 0, 110);
  ctx.bezierCurveTo(-66, 110, -70, 102, -48, 97);
  ctx.bezierCurveTo(-68, 94, -66, 86, -38, 84);
  ctx.closePath();
  ctx.fill();

  // Darker green chunks/bubbles inside the stream
  ctx.fillStyle = '#3b8233';
  const blobs = [
    [-22, 62, 4.5, 7],
    [-4, 52, 5.2, 8.5],
    [18, 72, 7.5, 11.5],
    [-8, 82, 5.8, 9.5],
  ];
  for (const [bx, by, brx, bry] of blobs) {
    ctx.beginPath();
    ctx.ellipse(bx, by, brx, bry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Two small side splash droplets
  ctx.beginPath();
  ctx.ellipse(-66, 84, 6, 3.6, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(66, 86, 5.5, 3.3, -0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Constructs the articulated 3D physical hardcover edition of Bernard Suits'
 * "The Grasshopper: Games, Life and Utopia" with a real front-cover spine hinge,
 * left/right inner spreads, and 2 subtle fluttering turning pages for Act 3!
 * Origin sits cleanly at the bottom-center edge (y = 0..BOOK_H, x = -W/2..+W/2, z = -D/2..+D/2).
 */
async function createHardcoverBook() {
  const texLoader = new THREE.TextureLoader();
  const imgLoader = new THREE.ImageLoader();
  const [coverTex, boulderImg, bodyImg] = await Promise.all([
    texLoader.loadAsync('./assets/book/grasshopper-cover.jpg'),
    imgLoader.loadAsync('./assets/book/sisyphus-boulder.png'),
    imgLoader.loadAsync('./assets/book/sisyphus-grasshopper-body.png'),
  ]);
  coverTex.colorSpace = THREE.SRGBColorSpace;
  coverTex.anisotropy = 8;

  const clothBump = createBookclothBumpTexture();
  const spineTex = createSpineTexture();
  const backTex = createBackCoverTexture();
  const topPageTex = createPageEdgeTexture(true);
  const sidePageTex = createPageEdgeTexture(false);
  const leftInnerPageTex = createInnerPageTexture('left', { boulderImg, bodyImg });
  const leftBlankPageTex = createInnerPageTexture('left');
  const rightInnerPageTex = createInnerPageTexture('right');

  const root = new THREE.Group();
  root.name = 'GrasshopperHardcoverBook';

  // Subtle calibrated self-illumination lift keeps the iconic cover artwork & open pages
  // crisp and legible even under the diorama's moody teal twilight sun!
  const frontCoverMat = new THREE.MeshStandardMaterial({
    map: coverTex,
    emissiveMap: coverTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.16,
    bumpMap: clothBump,
    bumpScale: 0.005,
    roughness: 0.72,
    metalness: 0.02,
  });

  const clothEdgeMat = new THREE.MeshStandardMaterial({
    color: CLOTH_GREEN,
    emissive: new THREE.Color(CLOTH_DARK),
    emissiveIntensity: 0.14,
    bumpMap: clothBump,
    bumpScale: 0.006,
    roughness: 0.76,
    metalness: 0.02,
  });

  const backCoverMat = new THREE.MeshStandardMaterial({
    map: backTex,
    emissiveMap: backTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.12,
    bumpMap: clothBump,
    bumpScale: 0.006,
    roughness: 0.76,
    metalness: 0.02,
  });

  const spineMat = new THREE.MeshStandardMaterial({
    map: spineTex,
    emissiveMap: spineTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.16,
    bumpMap: clothBump,
    bumpScale: 0.006,
    roughness: 0.72,
    metalness: 0.03,
  });

  const topPageMat = new THREE.MeshStandardMaterial({
    map: topPageTex,
    emissiveMap: topPageTex,
    emissive: new THREE.Color('#ffe8b0'),
    emissiveIntensity: 0.12,
    roughness: 0.84,
    metalness: 0.01,
  });

  const sidePageMat = new THREE.MeshStandardMaterial({
    map: sidePageTex,
    emissiveMap: sidePageTex,
    emissive: new THREE.Color('#fff9ec'),
    emissiveIntensity: 0.10,
    roughness: 0.88,
    metalness: 0.0,
  });

  const leftInnerPageMat = new THREE.MeshStandardMaterial({
    map: leftInnerPageTex,
    emissiveMap: leftInnerPageTex,
    emissive: new THREE.Color('#fff7e2'),
    emissiveIntensity: 0.18,
    roughness: 0.86,
    metalness: 0.0,
  });

  const rightInnerPageMat = new THREE.MeshStandardMaterial({
    map: rightInnerPageTex,
    emissiveMap: rightInnerPageTex,
    emissive: new THREE.Color('#fff7e2'),
    emissiveIntensity: 0.18,
    roughness: 0.86,
    metalness: 0.0,
  });

  const endpaperMat = new THREE.MeshStandardMaterial({
    color: '#dfd5bc',
    emissive: new THREE.Color('#dfd5bc'),
    emissiveIntensity: 0.12,
    roughness: 0.88,
    metalness: 0.0,
  });

  // Page block dimensions (extend inner edge cleanly to spine axis so no green cloth peeks into the open gutter)
  const pageW = BOOK_W - OVERHANG - 0.004;
  const pageH = BOOK_H - OVERHANG * 2;
  const totalPageD = BOOK_D - BOARD_T * 2 + 0.004;
  const leftPageD = totalPageD * 0.24;
  const rightPageD = totalPageD - leftPageD;

  // 1. Hinged Front Cover + Left Page Spread (pivots around the front spine axis at x = -BOOK_W/2!)
  const frontCoverHinge = new THREE.Group();
  frontCoverHinge.name = 'BookFrontCoverHinge';
  const hingeZ = BOOK_D * 0.5 - BOARD_T;
  frontCoverHinge.position.set(-BOOK_W * 0.5, 0, hingeZ);
  root.add(frontCoverHinge);

  const frontBoardGeo = new THREE.BoxGeometry(BOOK_W, BOOK_H, BOARD_T);
  const frontBoard = new THREE.Mesh(frontBoardGeo, [
    clothEdgeMat, // +X fore-edge lip
    clothEdgeMat, // -X spine edge
    clothEdgeMat, // +Y top edge
    clothEdgeMat, // -Y bottom edge
    frontCoverMat, // +Z front cover art!
    endpaperMat,   // -Z inside front cover endpaper
  ]);
  frontBoard.position.set(BOOK_W * 0.5, BOOK_H * 0.5, BOARD_T * 0.5);
  frontBoard.castShadow = true;
  frontBoard.receiveShadow = true;
  frontBoard.name = 'BookFrontBoard';
  frontCoverHinge.add(frontBoard);

  // Subtle vertical bookcloth hinge groove line near the spine on the front board
  const hingeGroove = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, BOOK_H - 0.01, 0.006),
    new THREE.MeshStandardMaterial({ color: '#0d4026', roughness: 0.88 })
  );
  hingeGroove.position.set(0.052, BOOK_H * 0.5, BOARD_T + 0.001);
  frontCoverHinge.add(hingeGroove);

  // Left page stack attached inside the hinged front cover (reveals Left Inner Page when opened!)
  const leftPageMesh = new THREE.Mesh(
    new THREE.BoxGeometry(pageW, pageH, leftPageD),
    [
      sidePageMat,      // +X fore-edge
      sidePageMat,      // -X spine interior
      topPageMat,       // +Y ochre-gold stained top edge
      sidePageMat,      // -Y bottom cream edge
      sidePageMat,      // +Z against front board endpaper
      leftInnerPageMat, // -Z faces viewer when cover swings open!
    ]
  );
  leftPageMesh.position.set(pageW * 0.5, BOOK_H * 0.5, -leftPageD * 0.5);
  leftPageMesh.castShadow = true;
  leftPageMesh.receiveShadow = true;
  leftPageMesh.name = 'BookLeftPageBlock';
  frontCoverHinge.add(leftPageMesh);

  // 2. Two thin fluttering turning-page sheets hinged at the spine for crisp opening motion!
  const turnPageMat = new THREE.MeshStandardMaterial({
    map: rightInnerPageTex,
    emissiveMap: rightInnerPageTex,
    emissive: new THREE.Color('#fff7e2'),
    emissiveIntensity: 0.16,
    roughness: 0.86,
    side: THREE.DoubleSide,
  });
  const turnPages = [];
  for (let i = 0; i < 2; i++) {
    const pagePivot = new THREE.Group();
    pagePivot.position.set(-BOOK_W * 0.5 + BOARD_T * 0.65, 0, hingeZ - leftPageD - 0.003 * (i + 1));
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(pageW * 0.985, pageH * 0.99), turnPageMat);
    sheet.position.set(pageW * 0.5, BOOK_H * 0.5, 0);
    sheet.castShadow = true;
    sheet.receiveShadow = true;
    pagePivot.add(sheet);
    pagePivot.visible = false;
    root.add(pagePivot);
    turnPages.push(pagePivot);
  }

  // 3. Back Hardcover Board (-Z, stationary right half propped by Right Grasshopper!)
  const backBoardGeo = new THREE.BoxGeometry(BOOK_W, BOOK_H, BOARD_T);
  const backBoard = new THREE.Mesh(backBoardGeo, [
    clothEdgeMat,
    clothEdgeMat,
    clothEdgeMat,
    clothEdgeMat,
    endpaperMat,
    backCoverMat,
  ]);
  backBoard.position.set(0, BOOK_H * 0.5, -(BOOK_D * 0.5 - BOARD_T * 0.5));
  backBoard.castShadow = true;
  backBoard.receiveShadow = true;
  backBoard.name = 'BookBackBoard';
  root.add(backBoard);

  // 4. Gently Rounded Hardcover Cloth Spine (-X)
  const spineSegs = 12;
  const spineHalfZ = BOOK_D * 0.5;
  const spineBulge = 0.036;
  const spinePos = [];
  const spineUvs = [];
  const spineIdx = [];
  for (let i = 0; i <= spineSegs; i++) {
    const u = i / spineSegs; // 0 = back (-Z), 1 = front (+Z)
    const ang = (u - 0.5) * Math.PI;
    const z = Math.sin(ang) * spineHalfZ;
    const x = -BOOK_W * 0.5 - Math.cos(ang) * spineBulge;
    spinePos.push(x, 0, z);
    spineUvs.push(u, 0);
    spinePos.push(x, BOOK_H, z);
    spineUvs.push(u, 1);
  }
  for (let i = 0; i < spineSegs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    spineIdx.push(a, c, b, b, c, d);
  }
  const spineGeo = new THREE.BufferGeometry();
  spineGeo.setAttribute('position', new THREE.Float32BufferAttribute(spinePos, 3));
  spineGeo.setAttribute('uv', new THREE.Float32BufferAttribute(spineUvs, 2));
  spineGeo.setIndex(spineIdx);
  spineGeo.computeVertexNormals();

  const spineMesh = new THREE.Mesh(spineGeo, spineMat);
  spineMesh.castShadow = true;
  spineMesh.receiveShadow = true;
  spineMesh.name = 'BookSpine';
  root.add(spineMesh);

  // Solid inner spine core tucked cleanly behind the page gutter (never pokes through the open spread)
  const spineCore = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_T * 0.9, BOOK_H - 0.006, BOOK_D * 0.62),
    clothEdgeMat
  );
  spineCore.position.set(-BOOK_W * 0.5 + BOARD_T * 0.12, BOOK_H * 0.5, -BOOK_D * 0.16);
  spineCore.castShadow = true;
  root.add(spineCore);

  // 5. Stationary Right Page Block (reveals Right Inner Page on +Z when opened!)
  const rightPageMesh = new THREE.Mesh(
    new THREE.BoxGeometry(pageW, pageH, rightPageD),
    [
      sidePageMat,       // +X fore-edge (stacked cream pages)
      sidePageMat,       // -X spine interior
      topPageMat,        // +Y classic ochre-gold stained top page edge!
      sidePageMat,       // -Y bottom cream page edge
      rightInnerPageMat, // +Z faces viewer as the right spread page when opened!
      sidePageMat,       // -Z against back board
    ]
  );
  rightPageMesh.position.set(
    -BOOK_W * 0.5 + pageW * 0.5,
    BOOK_H * 0.5,
    -(BOOK_D * 0.5 - BOARD_T) + rightPageD * 0.5
  );
  rightPageMesh.castShadow = true;
  rightPageMesh.receiveShadow = true;
  rightPageMesh.name = 'BookRightPageBlock';
  root.add(rightPageMesh);

  // 5b. Act 6 Right-Page Embedded Video Frame (lower half of right spread page, paused at frame 0 until triggered)
  const act6VideoEl = document.createElement('video');
  act6VideoEl.src = new URL('../assets/book/act6-curling-volume.mp4', import.meta.url).href;
  act6VideoEl.muted = true;
  act6VideoEl.loop = true;
  act6VideoEl.playsInline = true;
  act6VideoEl.preload = 'auto';
  act6VideoEl.crossOrigin = 'anonymous';

  const act6VideoTex = new THREE.VideoTexture(act6VideoEl);
  act6VideoTex.colorSpace = THREE.SRGBColorSpace;
  act6VideoTex.minFilter = THREE.LinearFilter;
  act6VideoTex.magFilter = THREE.LinearFilter;
  act6VideoTex.generateMipmaps = false;

  const act6VideoAspect = 500 / 286;
  const act6VideoW = pageW * 0.90;
  const act6VideoH = act6VideoW / act6VideoAspect;
  const rightPageFrontZ = -(BOOK_D * 0.5 - BOARD_T) + rightPageD;

  const act6VideoMat = new THREE.ShaderMaterial({
    uniforms: {
      uVideo: { value: act6VideoTex },
      uAspect: { value: act6VideoAspect },
      uReveal: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uVideo;
      uniform float uAspect;
      uniform float uReveal;
      varying vec2 vUv;

      float roundedBoxSdf(vec2 p, vec2 halfSize, float radius) {
        vec2 q = abs(p) - halfSize + radius;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
      }

      void main() {
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        vec2 halfSize = vec2(uAspect * 0.5, 0.5);
        float sdf = roundedBoxSdf(p, halfSize, 0.024);
        if (sdf > 0.0) discard;

        vec3 videoLin = sRGBTransferEOTF(texture2D(uVideo, vUv)).rgb * 0.72;
        float border = smoothstep(-0.011, -0.002, sdf);
        vec3 framed = mix(videoLin, vec3(0.035, 0.032, 0.028), border * 0.42);
        vec3 paperCol = vec3(0.66, 0.60, 0.48);
        vec3 finalCol = mix(paperCol, framed, clamp(uReveal, 0.0, 1.0));
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
    transparent: false,
    depthWrite: true,
    toneMapped: false,
  });

  const act6VideoMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(act6VideoW, act6VideoH),
    act6VideoMat
  );
  act6VideoMesh.position.set(
    -BOOK_W * 0.5 + pageW * 0.5,
    OVERHANG + pageH * 0.352,
    rightPageFrontZ + 0.003
  );
  act6VideoMesh.visible = false;
  act6VideoMesh.castShadow = false;
  act6VideoMesh.receiveShadow = false;
  act6VideoMesh.raycast = visibilityCheckedRaycast;
  act6VideoMesh.name = 'BookAct6VideoFrame';
  root.add(act6VideoMesh);

  let act6VideoPlaying = false;
  let act6FramePainted = false;
  let act6PlayGeneration = 0;
  let act6NeedsReset = false;

  const paintAct6FrameIfReady = () => {
    if (act6VideoEl.readyState >= 2) {
      act6VideoTex.needsUpdate = true;
      act6FramePainted = true;
    }
  };

  act6VideoEl.addEventListener('loadeddata', () => {
    if (act6NeedsReset) {
      act6NeedsReset = false;
      try {
        act6VideoEl.currentTime = 0;
      } catch {}
    }
    if (!act6VideoPlaying) {
      act6VideoEl.pause();
    }
    paintAct6FrameIfReady();
  });
  act6VideoEl.addEventListener('canplay', () => {
    if (!act6FramePainted) paintAct6FrameIfReady();
  });
  act6VideoEl.addEventListener('seeked', () => {
    paintAct6FrameIfReady();
  });
  document.addEventListener('visibilitychange', () => {
    if (!act6VideoPlaying) return;
    if (document.hidden) {
      act6VideoEl.pause();
    } else {
      const p = act6VideoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  });
  act6VideoEl.load();

  const playAct6Video = () => {
    if (act6VideoPlaying) return;
    act6VideoPlaying = true;
    const token = ++act6PlayGeneration;
    act6VideoEl.muted = true;
    act6VideoEl.loop = true;
    const startPlay = () => {
      if (token !== act6PlayGeneration || !act6VideoPlaying) return;
      const p = act6VideoEl.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    };
    if (act6VideoEl.readyState >= 1) {
      startPlay();
    } else {
      if (act6VideoEl.networkState === HTMLMediaElement.NETWORK_EMPTY) {
        act6VideoEl.load();
      }
      startPlay();
    }
  };

  const resetAct6Video = () => {
    act6VideoPlaying = false;
    act6PlayGeneration++;
    act6VideoEl.pause();
    act6FramePainted = false;
    try {
      if (act6VideoEl.readyState >= 1) {
        act6NeedsReset = false;
        if (Math.abs(act6VideoEl.currentTime) > 0.001) {
          act6VideoEl.currentTime = 0;
        } else {
          paintAct6FrameIfReady();
        }
      } else {
        act6NeedsReset = true;
      }
    } catch {
      act6NeedsReset = true;
    }
  };

  const updateAct6Video = (visible, reveal = 1) => {
    const clampedReveal = Math.max(0, Math.min(1, reveal));
    const show = Boolean(visible) && clampedReveal > 0.002 && rightPageMesh.visible;
    act6VideoMesh.visible = show;
    act6VideoMat.uniforms.uReveal.value = clampedReveal;
    if (show && act6VideoEl.readyState >= 2) {
      if (!act6FramePainted || (act6VideoPlaying && !act6VideoEl.paused)) {
        act6VideoTex.needsUpdate = true;
        act6FramePainted = true;
      }
    }
  };

  // Ultra-pale warm-ivory paper gutter bridge strip over the center seam when the book is open
  // (masks any green cloth hinge edge and renders a soft, delicate paper fold!)
  const gutterCanvas = document.createElement('canvas');
  gutterCanvas.width = 64;
  gutterCanvas.height = 64;
  const gctx = gutterCanvas.getContext('2d');
  gctx.fillStyle = '#f2ead6';
  gctx.fillRect(0, 0, 64, 64);
  const foldGrad = gctx.createLinearGradient(0, 0, 64, 0);
  foldGrad.addColorStop(0.0, 'rgba(90, 80, 64, 0)');
  foldGrad.addColorStop(0.42, 'rgba(90, 80, 64, 0.04)');
  foldGrad.addColorStop(0.50, 'rgba(80, 70, 56, 0.11)');
  foldGrad.addColorStop(0.58, 'rgba(90, 80, 64, 0.04)');
  foldGrad.addColorStop(1.0, 'rgba(90, 80, 64, 0)');
  gctx.fillStyle = foldGrad;
  gctx.fillRect(0, 0, 64, 64);
  const gutterBridgeTex = new THREE.CanvasTexture(gutterCanvas);
  gutterBridgeTex.colorSpace = THREE.SRGBColorSpace;
  const gutterBridge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.095, pageH),
    new THREE.MeshStandardMaterial({
      map: gutterBridgeTex,
      emissiveMap: gutterBridgeTex,
      emissive: new THREE.Color('#fff7e2'),
      emissiveIntensity: 0.18,
      roughness: 0.88,
    })
  );
  gutterBridge.position.set(-BOOK_W * 0.5 + 0.008, BOOK_H * 0.5, hingeZ - leftPageD + 0.012);
  gutterBridge.rotation.y = 0.12;
  gutterBridge.visible = false;
  gutterBridge.name = 'BookPaleGutterBridge';
  root.add(gutterBridge);

  // 6. Woven Cloth Headband & Tailband tucked right behind the spine caps
  const bandMat = new THREE.MeshStandardMaterial({
    color: '#2c7651',
    roughness: 0.85,
  });
  const bandGeo = new THREE.CylinderGeometry(0.015, 0.015, totalPageD * 0.94, 8);
  bandGeo.rotateX(Math.PI / 2);
  const headbands = [];
  for (const by of [OVERHANG + 0.008, BOOK_H - OVERHANG - 0.008]) {
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.set(-BOOK_W * 0.5 + 0.025, by, 0);
    root.add(band);
    headbands.push(band);
  }

  // =========================================================================
  // 7. Act 5 Textured Craftsman Wooden "PULLSH" Door Assembly
  //    Parented to `frontCoverHinge` so when prepared while the book is open
  //    (-2.82 rad), it replaces `frontBoard` invisibly on the back side before
  //    closing — zero visual pop during the closing swing!
  // =========================================================================
  const STILE_W = 0.22;
  const RAIL_T = 0.24;
  const RAIL_M = 0.22;
  const RAIL_B = 0.26;
  const DOOR_FRONT_Z = 0.046;
  const DOOR_BACK_Z = -0.048;
  const PANEL_FRONT_Z = 0.025;
  const innerW = BOOK_W - STILE_W * 2;
  const centerX = BOOK_W * 0.5;
  const midRailY0 = 0.86;
  const midRailY1 = midRailY0 + RAIL_M;
  const upperPanelH = BOOK_H - RAIL_T - midRailY1;
  const upperPanelY = midRailY1 + upperPanelH * 0.5;
  const lowerPanelH = midRailY0 - RAIL_B;
  const lowerPanelY = RAIL_B + lowerPanelH * 0.5;

  const woodVertMaps = createWoodDoorMaps({ horizontal: false, planked: false });
  const woodHorizMaps = createWoodDoorMaps({ horizontal: true, planked: false });
  const woodPanelMaps = createWoodDoorMaps({ horizontal: false, planked: true });
  const pullshTex = createPullshStickerTexture();

  const makeWoodMat = ({ map, bumpMap }, colorHex = '#ffffff', bumpScale = 0.012, roughness = 0.54) =>
    new THREE.MeshStandardMaterial({
      color: colorHex,
      map,
      bumpMap,
      bumpScale,
      emissiveMap: map,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.09,
      roughness,
      metalness: 0.04,
      envMapIntensity: 0.9,
    });

  const woodVertMat = makeWoodMat(woodVertMaps);
  const woodHorizMat = makeWoodMat(woodHorizMaps);
  const woodPanelMat = makeWoodMat(woodPanelMaps, '#f4e3d4', 0.015, 0.58);
  const woodMoldingMat = makeWoodMat(woodVertMaps, '#d6b69c', 0.010, 0.48);

  const doorHandleMat = new THREE.MeshStandardMaterial({
    color: '#e5e9ed',
    emissive: new THREE.Color('#5a6268'),
    emissiveIntensity: 0.14,
    metalness: 0.54,
    roughness: 0.24,
    envMapIntensity: 1.65,
  });
  const gasketMat = new THREE.MeshStandardMaterial({
    color: '#241c18',
    roughness: 0.78,
    metalness: 0.08,
  });

  const doorGroup = new THREE.Group();
  doorGroup.name = 'Act5PullshDoor';
  doorGroup.visible = false;
  frontCoverHinge.add(doorGroup);

  const addDoorBox = (parent, w, h, z0, z1, x, y, mat, name) => {
    const depth = Math.abs(z1 - z0);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), mat);
    m.position.set(x, y, (z0 + z1) * 0.5);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = name;
    parent.add(m);
    return m;
  };

  const moldT = 0.036;
  const buildCraftsmanDoorFace = (parent, zOuter, zPanel, zMold, suffix) => {
    addDoorBox(parent, STILE_W, BOOK_H, 0, zOuter, STILE_W * 0.5, BOOK_H * 0.5, woodVertMat, `DoorLeftStile${suffix}`);
    addDoorBox(parent, STILE_W, BOOK_H, 0, zOuter, BOOK_W - STILE_W * 0.5, BOOK_H * 0.5, woodVertMat, `DoorRightStile${suffix}`);
    addDoorBox(parent, innerW, RAIL_T, 0, zOuter, centerX, BOOK_H - RAIL_T * 0.5, woodHorizMat, `DoorTopRail${suffix}`);
    addDoorBox(parent, innerW, RAIL_M, 0, zOuter, centerX, midRailY0 + RAIL_M * 0.5, woodHorizMat, `DoorMidRail${suffix}`);
    addDoorBox(parent, innerW, RAIL_B, 0, zOuter, centerX, RAIL_B * 0.5, woodHorizMat, `DoorBottomRail${suffix}`);

    addDoorBox(parent, innerW, upperPanelH, 0, zPanel, centerX, upperPanelY, woodPanelMat, `DoorUpperPanel${suffix}`);
    addDoorBox(parent, innerW, lowerPanelH, 0, zPanel, centerX, lowerPanelY, woodPanelMat, `DoorLowerPanel${suffix}`);

    const addPanelMolding = (y0, y1, prefix) => {
      const ph = y1 - y0;
      const py = (y0 + y1) * 0.5;
      addDoorBox(parent, moldT, ph, zPanel, zMold, STILE_W + moldT * 0.5, py, woodMoldingMat, `${prefix}MoldL${suffix}`);
      addDoorBox(parent, moldT, ph, zPanel, zMold, BOOK_W - STILE_W - moldT * 0.5, py, woodMoldingMat, `${prefix}MoldR${suffix}`);
      addDoorBox(parent, innerW - moldT * 2, moldT, zPanel, zMold, centerX, y1 - moldT * 0.5, woodMoldingMat, `${prefix}MoldT${suffix}`);
      addDoorBox(parent, innerW - moldT * 2, moldT, zPanel, zMold, centerX, y0 + moldT * 0.5, woodMoldingMat, `${prefix}MoldB${suffix}`);
    };
    addPanelMolding(midRailY1, BOOK_H - RAIL_T, 'Upper');
    addPanelMolding(RAIL_B, midRailY0, 'Lower');
  };

  // Front craftsman wood face (z = 0 .. +0.046, clear of leftPageMesh at z < 0)
  buildCraftsmanDoorFace(doorGroup, DOOR_FRONT_Z, PANEL_FRONT_Z, 0.036, '');

  // Matching sculpted solid-wood back face (z = -0.048 .. 0, revealed when closed & swung open in Act 6)
  const doorBackFrame = new THREE.Group();
  doorBackFrame.name = 'DoorBackFrame';
  doorBackFrame.visible = false;
  doorGroup.add(doorBackFrame);
  buildCraftsmanDoorFace(doorBackFrame, DOOR_BACK_Z, -0.025, -0.036, 'Back');

  // Horizontal "PULLSH" black/white sticker mounted on the upper recessed wood panel right above the handle bar
  const pullshMat = new THREE.MeshStandardMaterial({
    map: pullshTex,
    emissiveMap: pullshTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.14,
    alphaTest: 0.4,
    roughness: 0.56,
    metalness: 0.04,
  });
  const pullshSticker = new THREE.Mesh(new THREE.PlaneGeometry(0.90, 0.22), pullshMat);
  pullshSticker.position.set(centerX, 1.27, PANEL_FRONT_Z + 0.002);
  pullshSticker.name = 'DoorPullshSticker';
  doorGroup.add(pullshSticker);

  // Classic tubular horizontal crash-bar handle across the middle lock rail
  const handleX1 = 0.13;
  const handleX2 = BOOK_W - 0.13;
  const handleY = 0.97;
  const handleZ0 = DOOR_FRONT_Z;
  const handleZ1 = handleZ0 + 0.065;
  const handleZ2 = handleZ1 + 0.085;
  const bendR = 0.085;

  const barCurve = new THREE.CurvePath();
  barCurve.add(new THREE.LineCurve3(new THREE.Vector3(handleX1, handleY, handleZ0), new THREE.Vector3(handleX1, handleY, handleZ1)));
  barCurve.add(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(handleX1, handleY, handleZ1),
    new THREE.Vector3(handleX1, handleY, handleZ2),
    new THREE.Vector3(handleX1 + bendR, handleY, handleZ2)
  ));
  barCurve.add(new THREE.LineCurve3(new THREE.Vector3(handleX1 + bendR, handleY, handleZ2), new THREE.Vector3(handleX2 - bendR, handleY, handleZ2)));
  barCurve.add(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(handleX2 - bendR, handleY, handleZ2),
    new THREE.Vector3(handleX2, handleY, handleZ2),
    new THREE.Vector3(handleX2, handleY, handleZ1)
  ));
  barCurve.add(new THREE.LineCurve3(new THREE.Vector3(handleX2, handleY, handleZ1), new THREE.Vector3(handleX2, handleY, handleZ0)));

  const handleBar = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 72, 0.030, 18, false), doorHandleMat);
  handleBar.castShadow = true;
  handleBar.receiveShadow = true;
  handleBar.name = 'DoorHorizontalHandle';
  doorGroup.add(handleBar);

  const flangeGeo = new THREE.CylinderGeometry(0.044, 0.048, 0.014, 20);
  flangeGeo.rotateX(Math.PI / 2);
  const collarGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.006, 18);
  collarGeo.rotateX(Math.PI / 2);
  for (const fx of [handleX1, handleX2]) {
    const flange = new THREE.Mesh(flangeGeo, doorHandleMat);
    flange.position.set(fx, handleY, handleZ0 + 0.006);
    flange.castShadow = true;
    flange.receiveShadow = true;
    doorGroup.add(flange);

    const collar = new THREE.Mesh(collarGeo, gasketMat);
    collar.position.set(fx, handleY, handleZ0 + 0.014);
    doorGroup.add(collar);
  }

  const setDoorVisualState = ({ prepared = false, closed = false } = {}) => {
    doorGroup.visible = prepared;
    frontBoard.visible = !prepared;
    hingeGroove.visible = !prepared;

    const nextLeftTex = prepared ? leftBlankPageTex : leftInnerPageTex;
    if (leftInnerPageMat.map !== nextLeftTex) {
      leftInnerPageMat.map = nextLeftTex;
      leftInnerPageMat.emissiveMap = nextLeftTex;
      leftInnerPageMat.needsUpdate = true;
    }

    spineMesh.material = prepared ? woodVertMat : spineMat;
    spineCore.material = prepared ? woodVertMat : clothEdgeMat;
    const edgeMat = prepared ? woodVertMat : clothEdgeMat;
    for (let i = 0; i < 4; i++) backBoard.material[i] = edgeMat;

    const showBookCore = !closed;
    leftPageMesh.visible = showBookCore;
    rightPageMesh.visible = showBookCore;
    backBoard.visible = showBookCore;
    spineMesh.visible = showBookCore;
    spineCore.visible = showBookCore;
    for (const band of headbands) band.visible = !prepared && showBookCore;

    doorBackFrame.visible = prepared && closed;
  };

  let lastPageAnimTime = -1;
  const updateLeftPageAnimation = (elapsed) => {
    if (!leftInnerPageTex.userData?.updateIllustration) return;
    if (lastPageAnimTime < 0 || elapsed - lastPageAnimTime >= 1 / 24) {
      lastPageAnimTime = elapsed;
      leftInnerPageTex.userData.updateIllustration(elapsed);
    }
  };

  return {
    root,
    frontCoverHinge,
    turnPages,
    gutterBridge,
    updateLeftPageAnimation,
    setDoorVisualState,
    playAct6Video,
    resetAct6Video,
    isAct6VideoPlaying: () => act6VideoPlaying,
    updateAct6Video,
  };
}

/**
 * Creates a tiny stylized 3D teardrop sweat-bead pool attached to a straining grasshopper's head
 * so tiny gleaming sweat beads periodically pop off its brow as it struggles under the book!
 */
function createSweatBeadPool(parentGroup, count = 2, phaseOffset = 0) {
  const dropGeo = new THREE.SphereGeometry(0.024, 10, 8);
  dropGeo.scale(0.75, 1.35, 0.75);

  const dropMat = new THREE.MeshStandardMaterial({
    color: '#dcf6ff',
    emissive: new THREE.Color('#a6e4ff'),
    emissiveIntensity: 0.45,
    roughness: 0.14,
    metalness: 0.05,
  });

  const beads = [];
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(dropGeo, dropMat);
    mesh.visible = false;
    mesh.name = `SweatBead_${i}`;
    parentGroup.add(mesh);
    beads.push({
      mesh,
      timer: phaseOffset + i * 1.45,
      interval: 2.3 + i * 0.7,
      age: -1,
      duration: 0.72,
      startPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
    });
  }

  function update(dt, active, originWorld, outDirXZ) {
    for (let i = 0; i < beads.length; i++) {
      const b = beads[i];
      if (!active) {
        b.mesh.visible = false;
        b.age = -1;
        continue;
      }

      if (b.age < 0) {
        b.timer -= dt;
        if (b.timer <= 0) {
          b.age = 0;
          b.timer = 1.9 + ((i * 0.67 + Math.random()) % 1.4);
          const sideSign = i % 2 === 0 ? 1 : -1;
          b.startPos.copy(originWorld);
          b.vel.set(
            outDirXZ.x * (0.42 + Math.random() * 0.25) + sideSign * 0.16,
            0.52 + Math.random() * 0.22,
            outDirXZ.z * (0.42 + Math.random() * 0.25) + 0.18
          );
          b.mesh.visible = true;
        }
      } else {
        b.age += dt;
        const u = b.age / b.duration;
        if (u >= 1) {
          b.age = -1;
          b.mesh.visible = false;
        } else {
          const t = b.age;
          b.mesh.position.set(
            b.startPos.x + b.vel.x * t,
            b.startPos.y + b.vel.y * t - 2.35 * t * t,
            b.startPos.z + b.vel.z * t
          );
          // Pop-in scale then taper cleanly as it drops into the grass
          const s = Math.sin(Math.min(1, u * 4.0) * Math.PI * 0.5) * (1 - smoothstep(0.65, 1.0, u));
          b.mesh.scale.setScalar(Math.max(0.01, s));
        }
      }
    }
  }

  return { update };
}

/**
 * Evaluates a point and forward tangent on a cubic Bezier curve in the XZ plane.
 */
function sampleCubicXZ(p0, p1, p2, p3, t, outPos, outTan) {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;

  outPos.set(
    mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    0,
    mt2 * mt * p0.z + 3 * mt2 * t * p1.z + 3 * mt * t2 * p2.z + t2 * t * p3.z
  );

  outTan.set(
    3 * mt2 * (p1.x - p0.x) + 6 * mt * t * (p2.x - p1.x) + 3 * t2 * (p3.x - p2.x),
    0,
    3 * mt2 * (p1.z - p0.z) + 6 * mt * t * (p2.z - p1.z) + 3 * t2 * (p3.z - p2.z)
  );
  if (outTan.lengthSq() > 1e-6) outTan.normalize();
}

function easeOutCubic(t) {
  const x = 1 - Math.max(0, Math.min(1, t));
  return 1 - x * x * x;
}

function easeInOutQuad(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Act 2 Diorama Controller:
 * - Two articulated carrier grasshoppers sharing `grasshopper.fbx`
 * - Museum-grade 3D hardcover edition of Bernard Suits' "The Grasshopper: Games, Life and Utopia"
 * - Snappy choreography: burst out from behind Game Boy -> brake & crouch -> heave book upright
 *   into the foreground-left red-box framing -> hold continuously with violently trembling legs,
 *   labored panting, wilted drooping antennae, sweat drops, and periodic buckling recoveries!
 */
export async function createBookAct(grasshopperAssets, heroWorldScale, onCarrierSprintPast = null) {
  const root = new THREE.Group();
  root.name = 'Act2BookEnsemble';
  root.visible = false;

  const bookParts = await createHardcoverBook();
  const book = bookParts.root;
  const frontCoverHinge = bookParts.frontCoverHinge;
  const turnPages = bookParts.turnPages;
  const gutterBridge = bookParts.gutterBridge;
  const bookHolder = new THREE.Group();
  bookHolder.name = 'BookTransformHolder';
  markPropGroup(bookHolder, 'book');
  bookHolder.add(book);
  root.add(bookHolder);

  // Two worker grasshoppers (~0.85x of hero player scale) propping the grounded book from behind
  const carrierScale = heroWorldScale * 0.85;
  const carrierL = createGrasshopperRig(grasshopperAssets, 'CarrierL');
  const carrierR = createGrasshopperRig(grasshopperAssets, 'CarrierR');
  markPropGroup(carrierL.rigRoot, 'carrierL');
  markPropGroup(carrierR.rigRoot, 'carrierR');
  carrierL.rigRoot.scale.setScalar(carrierScale);
  carrierR.rigRoot.scale.setScalar(carrierScale);
  root.add(carrierL.rigRoot);
  root.add(carrierR.rigRoot);

  // Calibrate exact ground contact for both the running pose and the rear-propping brace pose!
  const BRACE_POSE = {
    bodyPitch: -0.64,  // leaning forward-upright bracing hard into the back of the book!
    hindPitch: 0.62,   // hind jumping legs stretched back and planted firmly into the meadow turf
    hindSplay: 0.16,   // wide braced stance
    midPitch: 0.52,    // middle legs planted wide for extra push traction
    midSplay: 0.24,
    frontPitch: -1.16, // front arms extended straight forward pressing palms onto the book's back cover!
    frontYaw: 0.10,
    frontZ: 0.08,
  };

  function applyStaticPose(rig, mode) {
    if (mode === 'brace') {
      rig.bodyPivot.rotation.set(BRACE_POSE.bodyPitch, 0, 0);
      rig.headPivot.group.rotation.set(0.52, 0, 0);
      rig.hindLegLPivot.group.rotation.set(BRACE_POSE.hindPitch, 0.08, BRACE_POSE.hindSplay);
      rig.hindLegRPivot.group.rotation.set(BRACE_POSE.hindPitch, -0.08, -BRACE_POSE.hindSplay);
      rig.midLegLPivot.group.rotation.set(BRACE_POSE.midPitch, 0.14, BRACE_POSE.midSplay);
      rig.midLegRPivot.group.rotation.set(BRACE_POSE.midPitch, -0.14, -BRACE_POSE.midSplay);
      rig.frontLegLPivot.group.rotation.set(BRACE_POSE.frontPitch, -BRACE_POSE.frontYaw, -BRACE_POSE.frontZ);
      rig.frontLegRPivot.group.rotation.set(BRACE_POSE.frontPitch, BRACE_POSE.frontYaw, BRACE_POSE.frontZ);
    } else if (mode === 'confused') {
      rig.bodyPivot.rotation.set(-0.72, 0, 0);
      rig.headPivot.group.rotation.set(0.26, 0, 0);
      rig.hindLegLPivot.group.rotation.set(0.68, 0.06, 0.10);
      rig.hindLegRPivot.group.rotation.set(0.68, -0.06, -0.10);
      rig.midLegLPivot.group.rotation.set(0.54, 0.12, 0.16);
      rig.midLegRPivot.group.rotation.set(0.54, -0.12, -0.16);
      rig.frontLegLPivot.group.rotation.set(-0.65, -0.10, -0.10);
      rig.frontLegRPivot.group.rotation.set(-0.65, 0.10, 0.10);
    } else {
      rig.bodyPivot.rotation.set(-0.08, 0, 0);
      rig.headPivot.group.rotation.set(0.05, 0, 0);
      rig.hindLegLPivot.group.rotation.set(0.08, 0.05, 0.08);
      rig.hindLegRPivot.group.rotation.set(0.08, -0.05, -0.08);
      rig.midLegLPivot.group.rotation.set(0.08, 0.05, 0.12);
      rig.midLegRPivot.group.rotation.set(0.08, -0.05, -0.12);
      rig.frontLegLPivot.group.rotation.set(-1.35, -0.1, -0.1);
      rig.frontLegRPivot.group.rotation.set(-1.35, 0.1, 0.1);
    }
  }

  // Measure canonical ground foot offsets on carrierL for running, bracing, and confused standing stances
  carrierL.stancePivot.position.set(0, 0, 0);
  applyStaticPose(carrierL, 'run');
  carrierL.rigRoot.updateMatrixWorld(true);
  const runBox = new THREE.Box3().setFromObject(carrierL.stancePivot);
  const runFootLift = -runBox.min.y / carrierScale;

  applyStaticPose(carrierL, 'brace');
  carrierL.rigRoot.updateMatrixWorld(true);
  const braceBox = new THREE.Box3().setFromObject(carrierL.stancePivot);
  const braceFootLift = -braceBox.min.y / carrierScale;

  applyStaticPose(carrierL, 'confused');
  carrierL.rigRoot.updateMatrixWorld(true);
  const confusedBox = new THREE.Box3().setFromObject(carrierL.stancePivot);
  const confusedFootLift = -confusedBox.min.y / carrierScale;

  const sign = await createProtestSign();
  const protestSign = sign.group;
  carrierL.rigRoot.add(protestSign);
  const protestHand = carrierL.frontLegRPivot.group;
  // Center of the front foot in its joint's local space. The handle crosses this point.
  const protestGrip = new THREE.Vector3(-0.072, -0.071, 0.056);

  const [bogostSignObj, bogostMaskObj] = await Promise.all([createBogostSign(), createBogostMask()]);
  const bogostSign = bogostSignObj.group;
  carrierR.rigRoot.add(bogostSign);
  const bogostHand = carrierR.frontLegLPivot.group;
  const bogostGrip = new THREE.Vector3(0.072, -0.071, 0.056);
  let quietSignTarget = 0;
  let quietSign = 0;

  const bogostMask = bogostMaskObj.group;
  carrierR.headPivot.group.add(bogostMask);
  const maskRestPosition = bogostMask.position.clone();
  const maskRestRotation = bogostMask.rotation.clone();
  let maskDrop = 0;

  // Sweat bead pools in world-space (attached to Act 2 root)
  const sweatL = createSweatBeadPool(root, 2, 0.4);
  const sweatR = createSweatBeadPool(root, 2, 1.35);

  // Act 5, Act 6 & Act 7 floating comic speech bubbles above the grasshoppers:
  // Act 5: Left shows "?", Right shows 3-frame tangled scribble
  // Act 6: Right switches to jittering ">_<" tongue-out laughing emoji
  // Act 7: Right switches to jittering green-vomiting emoji
  const bubbleMatL = new THREE.SpriteMaterial({
    map: createQuestionBubbleTexture('right'),
    alphaTest: 0.45,
  });
  const tangleFramesR = createTangleBubbleFrames('left');
  const laughEmojiTexR = createLaughEmojiBubbleTexture('left');
  const vomitEmojiTexR = createVomitEmojiBubbleTexture('left');
  let lastTangleFrameIdx = 0;
  const bubbleMatR = new THREE.SpriteMaterial({
    map: tangleFramesR[0],
    alphaTest: 0.45,
  });
  const bubbleL = new THREE.Sprite(bubbleMatL);
  const bubbleR = new THREE.Sprite(bubbleMatR);
  bubbleL.name = 'ConfusedBubbleL';
  bubbleR.name = 'ConfusedBubbleR';
  bubbleL.visible = false;
  bubbleR.visible = false;
  root.add(bubbleL);
  root.add(bubbleR);

  // Curved sprint path emerging from completely behind the Game Boy -> sweeping swiftly
  // forward-left across the meadow -> landing right at the foreground red-box spot!
  const PATH_P0 = new THREE.Vector3(1.56, 0, -1.32); // hidden directly behind Game Boy shell
  const PATH_P1 = new THREE.Vector3(0.15, 0, -0.85); // bursts past left rear flank of Game Boy
  const PATH_P2 = new THREE.Vector3(-1.65, 0, 2.85); // dashes briskly forward toward camera
  const PATH_P3 = new THREE.Vector3(BOOK_TARGET_X, 0, BOOK_TARGET_Z); // foreground red-box hero spot!

  // Final horizontal anchors for the two grasshoppers BEHIND the grounded book,
  // flanking its back-left & back-right sides with hands pressing forward into its back cover!
  const cosB = Math.cos(BOOK_TARGET_YAW);
  const sinB = Math.sin(BOOK_TARGET_YAW);
  // Book local right (+X) and forward (+Z) vectors in world XZ
  const bookRightX = cosB;
  const bookRightZ = -sinB;
  const bookFwdX = sinB;
  const bookFwdZ = cosB;

  const bookLocalToWorldXZ = (lx, lz) => new THREE.Vector3(
    BOOK_TARGET_X + lx * bookRightX + lz * bookFwdX,
    0,
    BOOK_TARGET_Z + lx * bookRightZ + lz * bookFwdZ
  );

  // Position both grasshoppers behind the book's back cover plane (-BOOK_D/2 = -0.14) and flanking
  // outward so their hands touch the back cover while their heads & trembling hind legs remain visible!
  const bracePosL = bookLocalToWorldXZ(-1.02, -0.50);
  const bracePosR = bookLocalToWorldXZ(1.02, -0.48);
  bracePosL.y = getTerrainHeight(bracePosL.x, bracePosL.z);
  bracePosR.y = getTerrainHeight(bracePosR.x, bracePosR.z);

  // Aim each grasshopper forward-inward straight at its contact patch on the back of the book!
  const contactL = bookLocalToWorldXZ(-0.56, -0.22);
  const contactR = bookLocalToWorldXZ(0.56, -0.22);
  const braceYawL = Math.atan2(contactL.x - bracePosL.x, contactL.z - bracePosL.z);
  const braceYawR = Math.atan2(contactR.x - bracePosR.x, contactR.z - bracePosR.z);

  // Act 3 anchors for CarrierL: scamper around spine -> swing front cover open -> prop opened left cover from behind!
  const hingeLocalX = -BOOK_W * 0.5;
  const hingeLocalZ = BOOK_D * 0.5 - BOARD_T;
  const openCoverMidLx = hingeLocalX + BOOK_W * 0.56 * Math.cos(BOOK_OPEN_ANGLE);
  const openCoverMidLz = hingeLocalZ - BOOK_W * 0.56 * Math.sin(BOOK_OPEN_ANGLE);
  const openContactL = bookLocalToWorldXZ(openCoverMidLx, openCoverMidLz);
  const openBracePosL = bookLocalToWorldXZ(openCoverMidLx - 0.50, openCoverMidLz - 0.44);
  openBracePosL.y = getTerrainHeight(openBracePosL.x, openBracePosL.z);
  const openBraceYawL = Math.atan2(openContactL.x - openBracePosL.x, openContactL.z - openBracePosL.z);

  // Waypoints for CarrierL walking around the left spine to grab the front cover without clipping
  const roundSpinePosL = bookLocalToWorldXZ(-1.12, 0.54);
  const grabCoverPosL = bookLocalToWorldXZ(0.36, 0.58);
  const openCoverTipLx = hingeLocalX + BOOK_W * 0.94 * Math.cos(BOOK_OPEN_ANGLE);
  const openCoverTipLz = hingeLocalZ - BOOK_W * 0.94 * Math.sin(BOOK_OPEN_ANGLE);
  const swingEndPosL = bookLocalToWorldXZ(openCoverTipLx - 0.16, openCoverTipLz + 0.34);

  // Act 5 anchors for closing into the PULLSH door and standing puzzled beside it
  const doorPushStartArcLx = hingeLocalX + BOOK_W * 0.78 * Math.cos(BOOK_OPEN_ANGLE);
  const doorPushStartArcLz = hingeLocalZ - BOOK_W * 0.78 * Math.sin(BOOK_OPEN_ANGLE);
  const doorPushStartPosL = bookLocalToWorldXZ(
    doorPushStartArcLx + Math.sin(BOOK_OPEN_ANGLE) * 0.48,
    doorPushStartArcLz + Math.cos(BOOK_OPEN_ANGLE) * 0.48
  );
  const doorPushStartTargetL = bookLocalToWorldXZ(doorPushStartArcLx, doorPushStartArcLz);
  const doorPushStartYawL = Math.atan2(
    doorPushStartTargetL.x - doorPushStartPosL.x,
    doorPushStartTargetL.z - doorPushStartPosL.z
  );
  const doorPushEndPosL = bookLocalToWorldXZ(hingeLocalX + BOOK_W * 0.78, hingeLocalZ + 0.48);

  const doorStandPosL = bookLocalToWorldXZ(-1.18, 0.34);
  const doorStandPosR = bookLocalToWorldXZ(1.10, 0.30);
  const doorLookL = bookLocalToWorldXZ(-0.35, 0.72);
  const doorLookR = bookLocalToWorldXZ(0.25, 0.72);
  const doorStandYawL = Math.atan2(doorLookL.x - doorStandPosL.x, doorLookL.z - doorStandPosL.z);
  const doorStandYawR = Math.atan2(doorLookR.x - doorStandPosR.x, doorLookR.z - doorStandPosR.z);
  const doorWalkMidL = bookLocalToWorldXZ(-0.36, 0.76);
  const doorWalkMidR = bookLocalToWorldXZ(1.22, -0.04);

  // Act 6 anchors: CarrierL walks to door edge, swings wooden door open, and hides cleanly behind it
  const doorOpenWalkMidL = bookLocalToWorldXZ(-0.32, 0.78);
  const doorHidePosL = bookLocalToWorldXZ(-1.90, -0.34);
  const doorHideLookL = bookLocalToWorldXZ(-1.68, -0.22);
  const doorHideYawL = Math.atan2(doorHideLookL.x - doorHidePosL.x, doorHideLookL.z - doorHidePosL.z);

  // Act 7 anchors: Open book knocked flat backward & fully splayed onto the meadow terrain;
  // CarrierR stays completely put at its Act 6 spot while CarrierL escapes around the falling cover
  // to the corresponding foreground-left spot (closer to the camera)!
  const BOOK_FALLEN_OPEN_ANGLE = -3.285; // ~-188.2° so left board drapes completely flat & naturally onto the grass!
  const totalPageDConst = BOOK_D - BOARD_T * 2 + 0.004;
  const rightPageSurfaceZ = -(BOOK_D * 0.5 - BOARD_T) + totalPageDConst * 0.76;

  const bookGroundY = getTerrainHeight(BOOK_TARGET_X, BOOK_TARGET_Z);
  const bookGroundedY = bookGroundY - 0.03;

  // Sample exact terrain height behind the book so the fallen back board lies flush on the grass slope!
  const fallenBackEdgeXZ = bookLocalToWorldXZ(0, -BOOK_H);
  const fallenBackGroundY = getTerrainHeight(fallenBackEdgeXZ.x, fallenBackEdgeXZ.z);
  const fallenSlopeAngle = Math.atan2(fallenBackGroundY - bookGroundY, BOOK_H);
  const fallenBookPitch = -Math.PI * 0.5 + fallenSlopeAngle;
  const fallenBookY = bookGroundY + BOOK_D * 0.5 + 0.018;

  const fallenEscapeMidL = bookLocalToWorldXZ(-2.78, 0.50);
  const fallenPosL = bookLocalToWorldXZ(-1.52, 1.18);
  const fallenPosR = bookLocalToWorldXZ(1.50, 0.25);
  const bogostPosR = bookLocalToWorldXZ(-0.78, -0.50);
  const fallenWatchTarget = bookLocalToWorldXZ(-0.32, -1.24);
  const bogostLookTarget = bookLocalToWorldXZ(-2.60, 2.20);
  const fallenYawL = Math.atan2(fallenWatchTarget.x - fallenPosL.x, fallenWatchTarget.z - fallenPosL.z);
  const fallenYawR = Math.atan2(fallenWatchTarget.x - fallenPosR.x, fallenWatchTarget.z - fallenPosR.z);
  const bogostYawR = Math.atan2(bogostLookTarget.x - bogostPosR.x, bogostLookTarget.z - bogostPosR.z);
  const meadowWalkL = createMeadowWalk('left');
  const meadowWalkR = createMeadowWalk('right');
  const meadowIdleL = meadowWalkL.home;
  const meadowIdleR = meadowWalkR.home;
  const meadowYawL = Math.atan2(MEADOW_CIRCLE.x - meadowIdleL.x, MEADOW_CIRCLE.z - meadowIdleL.z);
  const meadowYawR = Math.atan2(MEADOW_CIRCLE.x - meadowIdleR.x, MEADOW_CIRCLE.z - meadowIdleR.z);

  // Animation state machine
  // modes: 'hidden' | 'entering' | 'holding' | 'exiting'
  // openPhase: 'closed' | 'opening' | 'open' | 'closing' | 'doorClosing' | 'door' | 'doorOpening' | 'doorOpen' | 'waitingImpact' | 'knockingDown' | 'fallen' | 'risingFromFallen'
  const state = {
    mode: 'hidden',
    targetAct: 1,
    t: 0,
    holdTime: 0,
    glanceFired: false,
    // Act 3/4/5/6/7/10 sub-state (drives frontCoverHinge, turnPages, door morph, knockdown, and carriers)
    openPhase: 'closed',
    openElapsed: 0,
    openAngle: 0,
    fallAmount: 0,
    fallBounce: 0,
    fallStartAmount: 0,
    showAct6VideoOnDoorClose: false,
    rightSignActive: false,
    rightSignProgress: 0,
    // Fatigue buckle surges (independent alternating knee-buckles for comic weight!)
    buckleL: 0,
    buckleR: 0,
    nextBuckleIn: 1.6,
    nextBuckleSide: 'L',
    // Extra playful jolt when user clicks the book/carriers
    pokeJolt: 0,
    // Reusable grass parting targets [carrierL, carrierR]
    grassPushL: new THREE.Vector4(0, -999, 0, 0),
    grassPushR: new THREE.Vector4(0, -999, 0, 0),
    // Smoothly damped book transforms
    curBookPitch: -1.24,
    curBookRoll: 0,
  };

  // Scratch vectors & quaternions to avoid per-frame allocations
  const tmpPos = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const tmpPosL = new THREE.Vector3();
  const tmpPosR = new THREE.Vector3();
  const tmpHeadWorld = new THREE.Vector3();
  const tmpOutDir = new THREE.Vector3();
  const tmpArcTarget = new THREE.Vector3();
  const pageNormalRotX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.5);
  const UP_AXIS = new THREE.Vector3(0, 1, 0);
  const IDENTITY_QUAT = new THREE.Quaternion();
  const baseQuatL = new THREE.Quaternion();
  const baseQuatR = new THREE.Quaternion();
  const deltaQuatL = new THREE.Quaternion();
  const deltaQuatR = new THREE.Quaternion();
  const baseBookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const baseBookQuat = new THREE.Quaternion();
  const deltaBookQuat = new THREE.Quaternion();
  const propTargets = {
    book: createIdentityPropTransform(),
    carrierL: createIdentityPropTransform(),
    carrierR: createIdentityPropTransform(),
  };
  const propFrom = {
    book: createIdentityPropTransform(),
    carrierL: createIdentityPropTransform(),
    carrierR: createIdentityPropTransform(),
  };
  const propCurrent = {
    book: createIdentityPropTransform(),
    carrierL: createIdentityPropTransform(),
    carrierR: createIdentityPropTransform(),
  };
  const tmpP2 = new THREE.Vector3();
  const tmpP3 = new THREE.Vector3();
  const STEADY_TRANS_DUR = 0.56;
  const MEADOW_TRANS_DUR = 1.55;
  let steadyTransDuration = STEADY_TRANS_DUR;
  let steadyTransT = steadyTransDuration;
  const carrierMoveFromL = new THREE.Vector3();
  const carrierMoveFromR = new THREE.Vector3();
  let rightSignFrom = 0;
  let rightSignTargetAtStart = 0;
  let idleCarrierFrom = 0;
  let idleCarrierTarget = 0;
  let idleCarrierBlend = 0;
  let meadowWalkTime = 0;
  let propJogPhaseL = 0;
  let propJogPhaseR = 0;
  let lastElapsed = 0;

  function commitPropTransition() {
    for (const key of ['book', 'carrierL', 'carrierR']) {
      copyPropTransform(propCurrent[key], propTargets[key]);
      copyPropTransform(propFrom[key], propTargets[key]);
    }
    steadyTransT = steadyTransDuration;
    rightSignFrom = state.rightSignActive && state.openPhase === 'fallen' ? 1 : 0;
    rightSignTargetAtStart = rightSignFrom;
    idleCarrierBlend = idleCarrierTarget;
  }

  function captureCarrierPositions() {
    carrierMoveFromL.copy(carrierL.rigRoot.position);
    carrierMoveFromR.copy(carrierR.rigRoot.position);
  }

  function setProps(propsMap, { instant = false } = {}) {
    for (const key of ['book', 'carrierL', 'carrierR']) {
      const nextTx = normalizePropTransform(propsMap?.[key]);
      if (instant) {
        copyPropTransform(propTargets[key], nextTx);
        copyPropTransform(propFrom[key], nextTx);
        copyPropTransform(propCurrent[key], nextTx);
      } else {
        copyPropTransform(propFrom[key], propCurrent[key]);
        copyPropTransform(propTargets[key], nextTx);
      }
    }
    if (instant) {
      steadyTransT = steadyTransDuration;
      if (state.mode !== 'hidden') {
        update(0, lastElapsed);
        root.updateMatrixWorld(true);
      }
    } else {
      captureCarrierPositions();
      steadyTransT = 0;
    }
  }

  /**
   * Immediately snaps the 3D book/door & carrier grasshoppers to the declarative
   * resting state of a target mode without running intermediate transition chains.
   */
  function snapToMode(mode) {
    bookParts.resetAct6Video();
    state.showAct6VideoOnDoorClose = false;
    protestSign.visible = false;
    bogostSign.visible = false;
    bogostMask.visible = false;
    state.buckleL = 0;
    state.buckleR = 0;
    state.nextBuckleIn = 1.6;
    state.pokeJolt = 0;
    state.glanceFired = true;
    state.fallAmount = 0;
    state.fallBounce = 0;
    state.fallStartAmount = 0;
    sweatL.update(0, false, tmpHeadWorld, tmpOutDir);
    sweatR.update(0, false, tmpHeadWorld, tmpOutDir);
    for (const tp of turnPages) tp.visible = false;

    if (mode === 'hidden' || !mode) {
      state.targetAct = 1;
      state.mode = 'hidden';
      state.t = 0;
      state.holdTime = 0;
      state.openPhase = 'closed';
      state.openElapsed = 0;
      state.openAngle = 0;
      frontCoverHinge.rotation.y = 0;
      gutterBridge.visible = false;
      bookParts.setDoorVisualState({ prepared: false, closed: false });
      bookParts.updateAct6Video(false, 0);
      bubbleL.visible = false;
      bubbleR.visible = false;
      root.visible = false;
      state.grassPushL.set(0, -999, 0, 0);
      state.grassPushR.set(0, -999, 0, 0);
      return;
    }

    root.visible = true;
    state.mode = 'holding';
    state.t = 3.0;
    state.holdTime = 1.0;
    state.openElapsed = 0;
    state.fallAmount = 0;
    state.fallBounce = 0;
    state.fallStartAmount = 0;

    if (mode === 'fallen') {
      state.targetAct = 6;
      state.openPhase = 'fallen';
      state.openAngle = BOOK_FALLEN_OPEN_ANGLE;
      state.fallAmount = 1;
      bookParts.setDoorVisualState({ prepared: true, closed: false });
    } else if (mode === 'doorOpen') {
      state.targetAct = 5;
      state.openPhase = 'doorOpen';
      state.openAngle = BOOK_OPEN_ANGLE;
      bookParts.setDoorVisualState({ prepared: true, closed: false });
    } else if (mode === 'door') {
      state.targetAct = 4;
      state.openPhase = 'door';
      state.openAngle = 0;
      bookParts.setDoorVisualState({ prepared: true, closed: true });
    } else if (mode === 'open') {
      state.targetAct = 3;
      state.openPhase = 'open';
      state.openAngle = BOOK_OPEN_ANGLE;
      bookParts.setDoorVisualState({ prepared: false, closed: false });
    } else {
      state.targetAct = 2;
      state.openPhase = 'closed';
      state.openAngle = 0;
      bookParts.setDoorVisualState({ prepared: false, closed: false });
    }

    // Synchronously evaluate one zero-dt tick so transforms, poses & bubbles are valid immediately
    update(0, lastElapsed);
    root.updateMatrixWorld(true);
  }

  function setTargetAct(actNum) {
    const next = actNum >= 6 ? 6 : actNum === 5 ? 5 : actNum === 4 ? 4 : actNum === 3 ? 3 : actNum === 2 ? 2 : 1;
    state.targetAct = next;

    if (next === 1) {
      bookParts.setDoorVisualState({ prepared: false, closed: false, shutterOpacity: 1 });
      if (state.mode === 'hidden' || state.mode === 'exiting') return;
      state.mode = 'exiting';
      state.t = 0;
      state.fallAmount = 0;
      state.fallBounce = 0;
      if (state.openPhase === 'opening' || state.openPhase === 'open') {
        state.openPhase = 'closing';
        state.openElapsed = 0;
      } else if (
        state.openPhase === 'doorClosing' ||
        state.openPhase === 'door' ||
        state.openPhase === 'doorOpening' ||
        state.openPhase === 'doorOpen' ||
        state.openPhase === 'waitingImpact' ||
        state.openPhase === 'knockingDown' ||
        state.openPhase === 'fallen' ||
        state.openPhase === 'risingFromFallen'
      ) {
        state.openPhase = 'closed';
        state.openAngle = 0;
      }
      return;
    }

    if (next === 2) {
      bookParts.setDoorVisualState({ prepared: false, closed: false, shutterOpacity: 1 });
      state.fallAmount = 0;
      state.fallBounce = 0;
      if (state.mode === 'hidden' || state.mode === 'exiting') {
        root.visible = true;
        state.mode = 'entering';
        state.t = 0;
        state.holdTime = 0;
        state.glanceFired = false;
        state.openPhase = 'closed';
        state.openElapsed = 0;
        state.openAngle = 0;
        state.buckleL = 0;
        state.buckleR = 0;
        state.nextBuckleIn = 1.5;
        state.pokeJolt = 0;
      } else if (state.openPhase === 'opening' || state.openPhase === 'open') {
        state.openPhase = 'closing';
        state.openElapsed = 0;
      } else if (
        state.openPhase === 'doorClosing' ||
        state.openPhase === 'door' ||
        state.openPhase === 'doorOpening' ||
        state.openPhase === 'doorOpen' ||
        state.openPhase === 'waitingImpact' ||
        state.openPhase === 'knockingDown' ||
        state.openPhase === 'fallen' ||
        state.openPhase === 'risingFromFallen'
      ) {
        state.openPhase = 'closed';
        state.openElapsed = 0;
        state.openAngle = 0;
      }
      return;
    }

    if (next === 3) {
      bookParts.setDoorVisualState({ prepared: false, closed: false, shutterOpacity: 1 });
      state.fallAmount = 0;
      state.fallBounce = 0;
      if (state.mode === 'hidden' || state.mode === 'exiting') {
        root.visible = true;
        state.mode = 'entering';
        state.t = 0;
        state.holdTime = 0;
        state.glanceFired = false;
        state.openPhase = 'closed';
        state.openElapsed = 0;
        state.openAngle = 0;
        state.buckleL = 0;
        state.buckleR = 0;
        state.nextBuckleIn = 1.5;
        state.pokeJolt = 0;
      } else if (
        state.mode === 'holding' &&
        (state.openPhase === 'closed' ||
          state.openPhase === 'closing' ||
          state.openPhase === 'door' ||
          state.openPhase === 'doorClosing' ||
          state.openPhase === 'doorOpen' ||
          state.openPhase === 'doorOpening' ||
          state.openPhase === 'waitingImpact' ||
          state.openPhase === 'knockingDown' ||
          state.openPhase === 'fallen' ||
          state.openPhase === 'risingFromFallen')
      ) {
        state.openPhase = 'opening';
        state.openElapsed = 0;
      }
      return;
    }

    if (next === 4) {
      // Act 5: close the open cover into the PULLSH door & scratch heads in confusion
      state.fallAmount = 0;
      state.fallBounce = 0;
      if (state.mode === 'hidden' || state.mode === 'exiting') {
        bookParts.setDoorVisualState({ prepared: false, closed: false, shutterOpacity: 1 });
        root.visible = true;
        state.mode = 'entering';
        state.t = 0;
        state.holdTime = 0;
        state.glanceFired = false;
        state.openPhase = 'closed';
        state.openElapsed = 0;
        state.openAngle = 0;
        state.buckleL = 0;
        state.buckleR = 0;
        state.nextBuckleIn = 1.5;
        state.pokeJolt = 0;
      } else if (state.mode === 'holding') {
        if (state.openPhase === 'open') {
          bookParts.setDoorVisualState({ prepared: true, closed: false, shutterOpacity: 1 });
          state.showAct6VideoOnDoorClose = false;
          state.openPhase = 'doorClosing';
          state.openElapsed = 0;
        } else if (
          state.openPhase === 'doorOpen' ||
          state.openPhase === 'doorOpening' ||
          state.openPhase === 'waitingImpact' ||
          state.openPhase === 'knockingDown' ||
          state.openPhase === 'fallen' ||
          state.openPhase === 'risingFromFallen'
        ) {
          if (state.openAngle >= -0.05) {
            bookParts.setDoorVisualState({ prepared: true, closed: true });
            state.showAct6VideoOnDoorClose = false;
            state.openPhase = 'door';
            state.openAngle = 0;
          } else {
            bookParts.setDoorVisualState({ prepared: true, closed: false });
            state.showAct6VideoOnDoorClose =
              state.openPhase === 'doorOpen' ||
              state.openPhase === 'doorOpening' ||
              state.openPhase === 'waitingImpact';
            state.openPhase = 'doorClosing';
            state.openElapsed = 0.36;
          }
        } else if (state.openPhase === 'closed' || state.openPhase === 'closing') {
          bookParts.setDoorVisualState({ prepared: false, closed: false, shutterOpacity: 1 });
          state.openPhase = 'opening';
          state.openElapsed = 0;
        }
      }
      return;
    }

    if (next === 5) {
      // Act 6: CarrierL pulls wooden door open & hides behind it; CarrierR laughs with ">_<" emoji!
      if (state.mode === 'hidden' || state.mode === 'exiting') {
        bookParts.setDoorVisualState({ prepared: false, closed: false, shutterOpacity: 1 });
        root.visible = true;
        state.mode = 'entering';
        state.t = 0;
        state.holdTime = 0;
        state.glanceFired = false;
        state.openPhase = 'closed';
        state.openElapsed = 0;
        state.openAngle = 0;
        state.fallAmount = 0;
        state.fallBounce = 0;
        state.buckleL = 0;
        state.buckleR = 0;
        state.nextBuckleIn = 1.5;
        state.pokeJolt = 0;
      } else if (state.mode === 'holding') {
        if (state.openPhase === 'fallen' || state.openPhase === 'knockingDown') {
          bookParts.setDoorVisualState({ prepared: true, closed: false });
          state.fallStartAmount = state.fallAmount;
          state.openPhase = 'risingFromFallen';
          state.openElapsed = 0;
        } else if (state.openPhase === 'waitingImpact') {
          bookParts.setDoorVisualState({ prepared: true, closed: false });
          state.openPhase = 'doorOpen';
          state.openElapsed = 0;
          state.fallAmount = 0;
          state.fallBounce = 0;
        } else if (state.openPhase === 'door') {
          bookParts.setDoorVisualState({ prepared: true, closed: false });
          state.openPhase = 'doorOpening';
          state.openElapsed = 0;
        } else if (state.openPhase === 'open') {
          bookParts.setDoorVisualState({ prepared: true, closed: false });
          state.showAct6VideoOnDoorClose = false;
          state.openPhase = 'doorClosing';
          state.openElapsed = 0;
        } else if (state.openPhase === 'closed' || state.openPhase === 'closing') {
          bookParts.setDoorVisualState({ prepared: false, closed: false });
          state.openPhase = 'opening';
          state.openElapsed = 0;
        }
      }
      return;
    }

    // next === 6 (Act 7: Book holds upright & open as in Act 6 until broccoli slams into the page and knocks it flat!)
    const wasHiddenOrExiting = state.mode === 'hidden' || state.mode === 'exiting';
    root.visible = true;
    state.mode = 'holding';
    state.t = Math.max(state.t, 3.0);
    state.holdTime = Math.max(state.holdTime, 1.0);
    bookParts.setDoorVisualState({ prepared: true, closed: false });
    if (state.openPhase !== 'knockingDown' && state.openPhase !== 'fallen') {
      state.openPhase = 'waitingImpact';
      state.openElapsed = 0;
      state.openAngle = BOOK_OPEN_ANGLE;
      state.fallAmount = 0;
      state.fallBounce = 0;
      if (wasHiddenOrExiting) {
        update(0, lastElapsed);
      }
    }
  }

  function triggerImpactKnockdown() {
    if (state.mode !== 'holding') return;
    if (state.openPhase === 'waitingImpact' || state.openPhase === 'doorOpen' || state.openPhase === 'doorOpening' || state.openPhase === 'risingFromFallen') {
      bookParts.setDoorVisualState({ prepared: true, closed: false });
      state.openPhase = 'knockingDown';
      state.openElapsed = 0;
      state.fallAmount = 0;
      state.fallBounce = 0;
    }
  }

  function getPageAnchorWorld(lx, ly, outPos, outQuat = null) {
    bookHolder.updateMatrixWorld(true);
    outPos.set(lx, ly, rightPageSurfaceZ).applyMatrix4(bookHolder.matrixWorld);
    if (outQuat) {
      bookHolder.getWorldQuaternion(outQuat);
      outQuat.multiply(pageNormalRotX);
    }
    return outPos;
  }

  function setMode(mode, { instant = false, signMode, rightSignMode, grasshopperMode, props } = {}) {
    bookParts.resetAct6Video();
    if (instant || !idleCarrierTarget || grasshopperMode !== 'idle') meadowWalkTime = 0;
    idleCarrierTarget = grasshopperMode === 'idle' ? 1 : 0;
    idleCarrierFrom = instant ? idleCarrierTarget : idleCarrierBlend;
    steadyTransDuration = idleCarrierFrom > 0 || idleCarrierTarget ? MEADOW_TRANS_DUR : STEADY_TRANS_DUR;

    // Keep the previous placard faces visible as the carriers lower them on the way into the meadow.
    if (instant || !idleCarrierTarget) {
      sign.setFace(signMode, { instant });
      bogostSignObj.setFace(rightSignMode, { instant });
    }
    const darkPatterns = rightSignMode === 'darkPatterns';
    state.rightSignActive = rightSignMode === 'bogost' || darkPatterns;
    quietSignTarget = darkPatterns ? 1 : 0;
    if (instant) quietSign = quietSignTarget;
    if (instant || !state.rightSignActive) maskDrop = quietSignTarget;
    const wasHidden = state.mode === 'hidden';
    const prevRightSign = state.rightSignProgress;
    const nextRightSignTarget = state.rightSignActive && mode === 'fallen' ? 1 : 0;

    if (props !== undefined) {
      for (const key of ['book', 'carrierL', 'carrierR']) {
        const nextTx = normalizePropTransform(props?.[key]);
        if (instant) {
          copyPropTransform(propTargets[key], nextTx);
          copyPropTransform(propFrom[key], nextTx);
          copyPropTransform(propCurrent[key], nextTx);
        } else {
          copyPropTransform(propFrom[key], wasHidden ? IDENTITY_PROP_TRANSFORM : propCurrent[key]);
          copyPropTransform(propTargets[key], nextTx);
          if (wasHidden) {
            copyPropTransform(propCurrent[key], IDENTITY_PROP_TRANSFORM);
          }
        }
      }
    }
    if (instant) {
      idleCarrierBlend = idleCarrierTarget;
      state.rightSignProgress = nextRightSignTarget;
      rightSignFrom = nextRightSignTarget;
      rightSignTargetAtStart = nextRightSignTarget;
      steadyTransT = steadyTransDuration;
      snapToMode(mode);
      return;
    }

    rightSignFrom = prevRightSign;
    rightSignTargetAtStart = nextRightSignTarget;
    captureCarrierPositions();
    steadyTransT = 0;

    if (mode === 'fallen') {
      setTargetAct(6);
      if (idleCarrierTarget && state.openPhase === 'waitingImpact') triggerImpactKnockdown();
    }
    else if (mode === 'doorOpen') setTargetAct(5);
    else if (mode === 'door') setTargetAct(4);
    else if (mode === 'open') setTargetAct(3);
    else if (mode === 'closed') setTargetAct(2);
    else setTargetAct(1);
  }

  function activate() {
    setTargetAct(2);
  }

  function deactivate() {
    setTargetAct(1);
  }

  function triggerStrainJolt() {
    if (state.mode !== 'holding') return;
    if (
      state.openPhase === 'doorClosing' ||
      state.openPhase === 'door' ||
      state.openPhase === 'doorOpening' ||
      state.openPhase === 'doorOpen' ||
      state.openPhase === 'waitingImpact' ||
      state.openPhase === 'knockingDown' ||
      state.openPhase === 'fallen' ||
      state.openPhase === 'risingFromFallen'
    ) {
      return;
    }
    state.pokeJolt = 1.0;
    state.buckleL = Math.max(state.buckleL, 0.85);
    state.buckleR = Math.max(state.buckleR, 0.65);
  }

  /**
   * Drives a single carrier grasshopper's full articulated rig for running, heaving, or exhausted holding.
   */
  function poseCarrier(rig, {
    side, // -1 for Left, +1 for Right
    elapsed,
    runBlend, // 1 = full sprint, 0 = holding stance
    crouchAmt, // 0..1 squat anticipation before heave
    heaveThrust, // 0..1 upward heave effort
    settleSquash, // 0..1 heavy thud compression when book settles
    holdIntensity, // 0..1 ramp-in of trembling & fatigue
    buckleAmt, // 0..1 temporary knee-buckle exhaustion spike
    runPhase,
    idleStrength = 1,
  }) {
    const phaseOff = side < 0 ? 0.0 : 2.35;
    const stride = runPhase + (side < 0 ? 0 : 1.7);

    // 1. Running tripod scurry gait (rapid comedic 6-legged dash!)
    const gA = Math.sin(stride);
    const gB = Math.sin(stride + Math.PI);
    const runBodyPitch = -0.10 + Math.abs(gA) * 0.06;
    const runBodyRoll = gA * 0.07;

    // 2. Exhausted holding pose: hunched straining back, deep panting, violent leg tremor!
    const pantRate = 4.6 + (side < 0 ? 0.25 : -0.18);
    const pant = Math.sin(elapsed * pantRate + phaseOff) * idleStrength;
    const pantDeep = Math.sin(elapsed * pantRate * 0.5 + phaseOff * 0.7);

    // Multi-octave high-frequency muscle tremor ("腿发抖") — spikes sharply during fatigue buckles!
    const tremorBoost = 1.0 + buckleAmt * 1.45 + state.pokeJolt * 1.1;
    const tremFast1 = Math.sin(elapsed * 31.0 + phaseOff * 3.1);
    const tremFast2 = Math.sin(elapsed * 47.0 + phaseOff * 1.7);
    const tremFast3 = Math.cos(elapsed * 63.0 + phaseOff * 2.4);
    const legTremorL = (tremFast1 * 0.55 + tremFast2 * 0.30 + tremFast3 * 0.15) * holdIntensity * tremorBoost;
    const legTremorR = (-tremFast1 * 0.45 + Math.cos(elapsed * 49.0 + phaseOff) * 0.38 + tremFast3 * 0.17) * holdIntensity * tremorBoost;

    // Body strain from crouch anticipation, book-lean settle, panting, and fatigue knee-buckle
    const sag =
      crouchAmt * 0.032 +
      settleSquash * 0.020 +
      buckleAmt * 0.026 +
      holdIntensity * (0.008 - pant * 0.0045) -
      heaveThrust * 0.016;

    // When buckling under the book's backward lean, the grasshopper gets pushed slightly back (-Z)
    const pushBackZ =
      (settleSquash * 0.016 + buckleAmt * 0.028 + legTremorL * 0.003) * (1 - runBlend);

    const holdBodyPitch =
      BRACE_POSE.bodyPitch +
      crouchAmt * 0.20 +
      settleSquash * 0.12 +
      buckleAmt * 0.16 -
      heaveThrust * 0.14 +
      pant * 0.032 * holdIntensity;

    const holdBodyRoll =
      side * 0.05 * holdIntensity +
      legTremorL * 0.022 +
      buckleAmt * side * 0.07;

    const holdBodyYaw =
      Math.sin(elapsed * 1.6 + phaseOff) * 0.035 * holdIntensity +
      legTremorR * 0.016;

    // Blend running vs rear-bracing seamlessly
    const bodyPitch = lerp(holdBodyPitch, runBodyPitch, runBlend);
    const bodyRoll = lerp(holdBodyRoll, runBodyRoll, runBlend);
    const bodyYaw = lerp(holdBodyYaw, gA * 0.06, runBlend);

    // Ground foot pivot offset blended cleanly between running & bracing
    rig.stancePivot.position.y = lerp(braceFootLift, runFootLift, runBlend);

    // Subtle squash-and-stretch panting volume on the thorax/abdomen
    const pantScaleY = 1.0 + (pant * 0.022 - settleSquash * 0.05 - buckleAmt * 0.04) * (1 - runBlend);
    const pantScaleXZ = 1.0 + (-pant * 0.014 + settleSquash * 0.04 + buckleAmt * 0.035) * (1 - runBlend);

    rig.bodyPivot.position.set(
      (legTremorL + legTremorR) * 0.0022 * (1 - runBlend),
      rig.bodyOrigin.y - sag * (1 - runBlend) + Math.abs(gA) * 0.012 * runBlend,
      rig.bodyOrigin.z - pushBackZ
    );
    rig.bodyPivot.rotation.set(bodyPitch, bodyYaw, bodyRoll);
    rig.bodyPivot.scale.set(pantScaleXZ, pantScaleY, pantScaleXZ);

    // --- HIND LEGS (planted back in the grass bracing against the leaning book — violently trembling!) ---
    const runHindL = 0.06 + gA * 0.42;
    const runHindR = 0.06 + gB * 0.42;
    const holdHindBase =
      BRACE_POSE.hindPitch -
      crouchAmt * 0.14 -
      settleSquash * 0.10 -
      buckleAmt * 0.20 +
      heaveThrust * 0.12 -
      pant * 0.025 * holdIntensity;

    rig.hindLegLPivot.group.rotation.set(
      lerp(holdHindBase + legTremorL * 0.085, runHindL, runBlend),
      lerp(0.10 + legTremorL * 0.065, 0.05, runBlend),
      lerp(BRACE_POSE.hindSplay + buckleAmt * 0.11 + legTremorL * 0.125, 0.08, runBlend)
    );
    rig.hindLegRPivot.group.rotation.set(
      lerp(holdHindBase + legTremorR * 0.085, runHindR, runBlend),
      lerp(-0.10 + legTremorR * 0.065, -0.05, runBlend),
      lerp(-BRACE_POSE.hindSplay - buckleAmt * 0.11 + legTremorR * 0.125, -0.08, runBlend)
    );

    // --- MIDDLE LEGS (braced wide on turf & quivering rapidly!) ---
    const runMidL = 0.06 + gB * 0.46;
    const runMidR = 0.06 + gA * 0.46;
    const holdMidBase =
      BRACE_POSE.midPitch -
      crouchAmt * 0.10 -
      buckleAmt * 0.14;

    rig.midLegLPivot.group.rotation.set(
      lerp(holdMidBase + legTremorR * 0.09, runMidL, runBlend),
      lerp(0.16 + legTremorL * 0.07, 0.06, runBlend),
      lerp(BRACE_POSE.midSplay + buckleAmt * 0.09 + legTremorL * 0.13, 0.12, runBlend)
    );
    rig.midLegRPivot.group.rotation.set(
      lerp(holdMidBase + legTremorL * 0.09, runMidR, runBlend),
      lerp(-0.16 + legTremorR * 0.07, -0.06, runBlend),
      lerp(-BRACE_POSE.midSplay - buckleAmt * 0.09 + legTremorR * 0.13, -0.12, runBlend)
    );

    // --- FRONT LEGS (stretched forward pressing palms squarely against the back of the book!) ---
    const runFrontL = -1.32 + gA * 0.16;
    const runFrontR = -1.32 + gB * 0.16;
    const holdFrontBase =
      BRACE_POSE.frontPitch -
      heaveThrust * 0.22 +
      crouchAmt * 0.18 +
      settleSquash * 0.10 +
      buckleAmt * 0.12;

    rig.frontLegLPivot.group.rotation.set(
      lerp(holdFrontBase + legTremorL * 0.05, runFrontL, runBlend),
      lerp(-BRACE_POSE.frontYaw + legTremorR * 0.035, -0.10, runBlend),
      lerp(-BRACE_POSE.frontZ + legTremorL * 0.055, -0.10, runBlend)
    );
    rig.frontLegRPivot.group.rotation.set(
      lerp(holdFrontBase + legTremorR * 0.05, runFrontR, runBlend),
      lerp(BRACE_POSE.frontYaw + legTremorL * 0.035, 0.10, runBlend),
      lerp(BRACE_POSE.frontZ + legTremorR * 0.055, 0.10, runBlend)
    );

    // --- HEAD (weary downward droop, exhausted panting bob, occasional glance at partner!) ---
    const wearyGlance = Math.sin(elapsed * 0.72 + phaseOff) > 0.65 ? -side * 0.22 : 0;
    const holdHeadPitch =
      0.56 + // drooping forward/downward under the heavy load (looks visibly exhausted!)
      pant * 0.065 * holdIntensity +
      buckleAmt * 0.18 +
      crouchAmt * 0.15;
    const holdHeadYaw =
      wearyGlance * holdIntensity +
      Math.sin(elapsed * 1.4 + phaseOff) * 0.05 * holdIntensity +
      legTremorL * 0.032;
    const holdHeadRoll =
      side * 0.16 * holdIntensity +
      pantDeep * 0.06 * holdIntensity +
      buckleAmt * side * 0.12;

    rig.headPivot.group.rotation.set(
      lerp(holdHeadPitch, 0.04 + Math.abs(gA) * 0.05, runBlend),
      lerp(holdHeadYaw, gA * 0.08, runBlend),
      lerp(holdHeadRoll, -gA * 0.06, runBlend)
    );

    // --- ANTENNAE (swept back during fast sprint -> wilted, drooping & quivering in exhaustion!) ---
    const antQuiverL = (Math.sin(elapsed * 22.0 + phaseOff) * 0.05 + legTremorL * 0.08) * holdIntensity;
    const antQuiverR = (Math.cos(elapsed * 24.5 + phaseOff) * 0.05 + legTremorR * 0.08) * holdIntensity;

    // Running: swept aerodynamically backward (-0.32); Holding: wilted & drooped forward-outward (+0.68)!
    rig.antennaLPivot.group.rotation.set(
      lerp(0.66 + pant * 0.08 + buckleAmt * 0.16 + antQuiverL, -0.30 + gA * 0.12, runBlend),
      lerp(-0.18, 0.06, runBlend),
      lerp(0.42 + pant * 0.06 + antQuiverL, 0.14, runBlend)
    );
    rig.antennaRPivot.group.rotation.set(
      lerp(0.68 - pant * 0.07 + buckleAmt * 0.16 + antQuiverR, -0.30 + gB * 0.12, runBlend),
      lerp(0.18, -0.06, runBlend),
      lerp(-0.42 - pant * 0.06 + antQuiverR, -0.14, runBlend)
    );
  }

  /**
   * Blends a carrier grasshopper cleanly into the Act 5 confused head-scratching idle pose
   * beside the PULLSH door (camera-side hand scratching head, quizzical head tilts, asymmetric antennae).
   */
  function applyConfusedPose(rig, { side, elapsed, weight, idleStrength = 1, calm = 0 }) {
    if (weight <= 0.001) return;
    const w = Math.max(0, Math.min(1, weight));
    const gesture = 1 - calm;
    const phaseOff = side < 0 ? 0.0 : 1.75;
    const breath = Math.sin(elapsed * 2.25 + phaseOff) * idleStrength;
    const tiltWave = Math.sin(elapsed * 1.25 + phaseOff) * idleStrength;
    const glanceGate = smoothstep(0.55, 0.90, Math.sin(elapsed * 0.78 + phaseOff * 1.3)) * idleStrength;

    // Rhythmic scratch burst (3-4 crisp scratches, brief perplexed pause, repeat)
    const cycle = ((elapsed + (side < 0 ? 0.1 : 1.35)) % 2.6) / 2.6;
    const burstEnv = smoothstep(0.05, 0.16, cycle) * (1 - smoothstep(0.50, 0.62, cycle)) * idleStrength;
    const scratchOsc = Math.sin(elapsed * 16.5 + phaseOff) * burstEnv;

    rig.stancePivot.position.y = lerp(rig.stancePivot.position.y, confusedFootLift, w);
    rig.bodyPivot.position.set(
      lerp(rig.bodyPivot.position.x, 0, w),
      lerp(rig.bodyPivot.position.y, rig.bodyOrigin.y + breath * 0.0025, w),
      lerp(rig.bodyPivot.position.z, rig.bodyOrigin.z, w)
    );
    rig.bodyPivot.scale.set(
      lerp(rig.bodyPivot.scale.x, 1 - breath * 0.006, w),
      lerp(rig.bodyPivot.scale.y, 1 + breath * 0.014, w),
      lerp(rig.bodyPivot.scale.z, 1 - breath * 0.006, w)
    );
    rig.bodyPivot.rotation.set(
      lerp(rig.bodyPivot.rotation.x, -0.72 + breath * 0.022, w),
      lerp(rig.bodyPivot.rotation.y, Math.sin(elapsed * 0.9 + phaseOff) * 0.045 * idleStrength, w),
      lerp(rig.bodyPivot.rotation.z, tiltWave * 0.045, w)
    );

    const hindX = 0.68 - breath * 0.018;
    const midX = 0.54 - breath * 0.014;
    rig.hindLegLPivot.group.rotation.set(
      lerp(rig.hindLegLPivot.group.rotation.x, hindX, w),
      lerp(rig.hindLegLPivot.group.rotation.y, 0.06, w),
      lerp(rig.hindLegLPivot.group.rotation.z, 0.10, w)
    );
    rig.hindLegRPivot.group.rotation.set(
      lerp(rig.hindLegRPivot.group.rotation.x, hindX, w),
      lerp(rig.hindLegRPivot.group.rotation.y, -0.06, w),
      lerp(rig.hindLegRPivot.group.rotation.z, -0.10, w)
    );
    rig.midLegLPivot.group.rotation.set(
      lerp(rig.midLegLPivot.group.rotation.x, midX, w),
      lerp(rig.midLegLPivot.group.rotation.y, 0.12, w),
      lerp(rig.midLegLPivot.group.rotation.z, 0.16, w)
    );
    rig.midLegRPivot.group.rotation.set(
      lerp(rig.midLegRPivot.group.rotation.x, midX, w),
      lerp(rig.midLegRPivot.group.rotation.y, -0.12, w),
      lerp(rig.midLegRPivot.group.rotation.z, -0.16, w)
    );

    // Camera-side hand reaches forward-up to scratch temple/side of head; inner hand gestures puzzled toward the door
    const scratchPitch = -1.34 + scratchOsc * 0.14 + (1 - burstEnv) * 0.12;
    const restPitch = -0.78 + tiltWave * 0.14;
    const leftScratches = side > 0;
    const relaxedPitch = -0.48 + breath * 0.025;
    const fLx = lerp(relaxedPitch, leftScratches ? scratchPitch : restPitch, gesture);
    const fLy = lerp(-0.10, leftScratches ? -0.18 - scratchOsc * 0.05 : -0.22, gesture);
    const fLz = lerp(-0.12, leftScratches ? 0.14 + scratchOsc * 0.06 : -0.20, gesture);
    const fRx = lerp(relaxedPitch, !leftScratches ? scratchPitch : restPitch, gesture);
    const fRy = lerp(0.10, !leftScratches ? 0.18 + scratchOsc * 0.05 : 0.22, gesture);
    const fRz = lerp(0.12, !leftScratches ? -0.14 - scratchOsc * 0.06 : 0.20, gesture);

    rig.frontLegLPivot.group.rotation.set(
      lerp(rig.frontLegLPivot.group.rotation.x, fLx, w),
      lerp(rig.frontLegLPivot.group.rotation.y, fLy, w),
      lerp(rig.frontLegLPivot.group.rotation.z, fLz, w)
    );
    rig.frontLegRPivot.group.rotation.set(
      lerp(rig.frontLegRPivot.group.rotation.x, fRx, w),
      lerp(rig.frontLegRPivot.group.rotation.y, fRy, w),
      lerp(rig.frontLegRPivot.group.rotation.z, fRz, w)
    );

    // Quizzical head tilts staring at the PULLSH door & glancing at partner
    rig.headPivot.group.rotation.set(
      lerp(rig.headPivot.group.rotation.x, 0.26 + breath * 0.02 + scratchOsc * 0.045 * gesture, w),
      lerp(rig.headPivot.group.rotation.y, -side * (0.14 + 0.34 * glanceGate) * gesture + Math.sin(elapsed * 1.7 + phaseOff) * 0.05 * idleStrength, w),
      lerp(rig.headPivot.group.rotation.z, side * (-0.18 + tiltWave * 0.14 + scratchOsc * 0.04) * gesture, w)
    );

    // Asymmetric confused antennae twitch
    rig.antennaLPivot.group.rotation.set(
      lerp(rig.antennaLPivot.group.rotation.x, 0.24 + Math.sin(elapsed * 3.8 + phaseOff) * 0.08 * idleStrength, w),
      lerp(rig.antennaLPivot.group.rotation.y, -0.10, w),
      lerp(rig.antennaLPivot.group.rotation.z, 0.22 + tiltWave * 0.10, w)
    );
    rig.antennaRPivot.group.rotation.set(
      lerp(rig.antennaRPivot.group.rotation.x, -0.04 + Math.cos(elapsed * 4.2 + phaseOff) * 0.08 * idleStrength, w),
      lerp(rig.antennaRPivot.group.rotation.y, 0.14, w),
      lerp(rig.antennaRPivot.group.rotation.z, -0.18 - tiltWave * 0.12, w)
    );
  }

  /**
   * Blends CarrierR into a cheerful chuckling pose in Act 6 as the wooden door opens.
   */
  function applyAmusedPose(rig, { side, elapsed, weight }) {
    if (weight <= 0.001) return;
    const w = Math.max(0, Math.min(1, weight));
    const chuckle = Math.abs(Math.sin(elapsed * 9.5));
    const sway = Math.sin(elapsed * 3.4);

    rig.stancePivot.position.y = lerp(rig.stancePivot.position.y, confusedFootLift, w);
    rig.bodyPivot.position.set(
      lerp(rig.bodyPivot.position.x, 0, w),
      lerp(rig.bodyPivot.position.y, rig.bodyOrigin.y + chuckle * 0.0045, w),
      lerp(rig.bodyPivot.position.z, rig.bodyOrigin.z, w)
    );
    rig.bodyPivot.scale.set(
      lerp(rig.bodyPivot.scale.x, 1 - chuckle * 0.012, w),
      lerp(rig.bodyPivot.scale.y, 1 + chuckle * 0.024, w),
      lerp(rig.bodyPivot.scale.z, 1 - chuckle * 0.012, w)
    );
    rig.bodyPivot.rotation.set(
      lerp(rig.bodyPivot.rotation.x, -0.70 - chuckle * 0.045, w),
      lerp(rig.bodyPivot.rotation.y, sway * 0.06, w),
      lerp(rig.bodyPivot.rotation.z, sway * 0.05, w)
    );

    const hindX = 0.68 + chuckle * 0.025;
    const midX = 0.54 + chuckle * 0.02;
    rig.hindLegLPivot.group.rotation.set(lerp(rig.hindLegLPivot.group.rotation.x, hindX, w), lerp(rig.hindLegLPivot.group.rotation.y, 0.06, w), lerp(rig.hindLegLPivot.group.rotation.z, 0.10, w));
    rig.hindLegRPivot.group.rotation.set(lerp(rig.hindLegRPivot.group.rotation.x, hindX, w), lerp(rig.hindLegRPivot.group.rotation.y, -0.06, w), lerp(rig.hindLegRPivot.group.rotation.z, -0.10, w));
    rig.midLegLPivot.group.rotation.set(lerp(rig.midLegLPivot.group.rotation.x, midX, w), lerp(rig.midLegLPivot.group.rotation.y, 0.12, w), lerp(rig.midLegLPivot.group.rotation.z, 0.16, w));
    rig.midLegRPivot.group.rotation.set(lerp(rig.midLegRPivot.group.rotation.x, midX, w), lerp(rig.midLegRPivot.group.rotation.y, -0.12, w), lerp(rig.midLegRPivot.group.rotation.z, -0.16, w));

    // Cheerful chuckled front arm bounce
    const armBounce = -0.84 - chuckle * 0.18;
    rig.frontLegLPivot.group.rotation.set(lerp(rig.frontLegLPivot.group.rotation.x, armBounce, w), lerp(rig.frontLegLPivot.group.rotation.y, -0.18, w), lerp(rig.frontLegLPivot.group.rotation.z, 0.14, w));
    rig.frontLegRPivot.group.rotation.set(lerp(rig.frontLegRPivot.group.rotation.x, armBounce, w), lerp(rig.frontLegRPivot.group.rotation.y, 0.18, w), lerp(rig.frontLegRPivot.group.rotation.z, -0.14, w));

    rig.headPivot.group.rotation.set(
      lerp(rig.headPivot.group.rotation.x, 0.20 - chuckle * 0.08, w),
      lerp(rig.headPivot.group.rotation.y, -side * 0.18 + sway * 0.06, w),
      lerp(rig.headPivot.group.rotation.z, -side * 0.12 + sway * 0.08, w)
    );

    const antPerk = Math.sin(elapsed * 12.0) * 0.10;
    rig.antennaLPivot.group.rotation.set(lerp(rig.antennaLPivot.group.rotation.x, 0.06 + antPerk, w), lerp(rig.antennaLPivot.group.rotation.y, -0.08, w), lerp(rig.antennaLPivot.group.rotation.z, 0.16, w));
    rig.antennaRPivot.group.rotation.set(lerp(rig.antennaRPivot.group.rotation.x, 0.06 - antPerk, w), lerp(rig.antennaRPivot.group.rotation.y, 0.08, w), lerp(rig.antennaRPivot.group.rotation.z, -0.16, w));
  }

  /**
   * Tucks CarrierL compactly crouched behind the opened wooden door in Act 6.
   */
  function applyHiddenBehindDoorPose(rig, { elapsed, weight }) {
    if (weight <= 0.001) return;
    const w = Math.max(0, Math.min(1, weight));
    const breath = Math.sin(elapsed * 2.4) * 0.015;
    rig.stancePivot.position.y = lerp(rig.stancePivot.position.y, confusedFootLift, w);
    rig.bodyPivot.rotation.set(lerp(rig.bodyPivot.rotation.x, -0.34 + breath, w), lerp(rig.bodyPivot.rotation.y, 0, w), lerp(rig.bodyPivot.rotation.z, 0, w));
    rig.headPivot.group.rotation.set(lerp(rig.headPivot.group.rotation.x, 0.18, w), lerp(rig.headPivot.group.rotation.y, 0.12, w), lerp(rig.headPivot.group.rotation.z, 0, w));
    rig.frontLegLPivot.group.rotation.set(lerp(rig.frontLegLPivot.group.rotation.x, -0.92, w), lerp(rig.frontLegLPivot.group.rotation.y, -0.12, w), lerp(rig.frontLegLPivot.group.rotation.z, -0.10, w));
    rig.frontLegRPivot.group.rotation.set(lerp(rig.frontLegRPivot.group.rotation.x, -0.92, w), lerp(rig.frontLegRPivot.group.rotation.y, 0.12, w), lerp(rig.frontLegRPivot.group.rotation.z, 0.10, w));
    rig.antennaLPivot.group.rotation.set(lerp(rig.antennaLPivot.group.rotation.x, 0.48, w), 0, lerp(rig.antennaLPivot.group.rotation.z, 0.22, w));
    rig.antennaRPivot.group.rotation.set(lerp(rig.antennaRPivot.group.rotation.x, 0.48, w), 0, lerp(rig.antennaRPivot.group.rotation.z, -0.22, w));
  }

  function update(dt, elapsed, pauseMeadowWalk = false) {
    lastElapsed = elapsed;
    quietSign = damp(quietSign, quietSignTarget, 10, dt);
    protestSign.visible = false;
    bogostSign.visible = false;
    bogostMask.visible = false;
    if (state.mode === 'hidden') {
      state.rightSignProgress = 0;
      bubbleL.visible = false;
      bubbleR.visible = false;
      state.grassPushL.set(0, -999, 0, 0);
      state.grassPushR.set(0, -999, 0, 0);
      return;
    }

    const rightSignTarget = state.rightSignActive && state.openPhase === 'fallen' ? 1 : 0;
    if (state.openPhase !== 'fallen') {
      state.rightSignProgress = 0;
      rightSignFrom = 0;
      rightSignTargetAtStart = 0;
    }

    // Decay interactive poke jolt
    state.pokeJolt = Math.max(0, state.pokeJolt - dt * 2.4);

    // =========================================================================
    // ENTERING & HOLDING TIMELINE
    //   0.00s .. 0.84s : Brisk scurry dash out from behind Game Boy
    //   0.74s .. 0.98s : Skid brake into lifting spots + coiled crouch anticipation
    //   0.96s .. 1.44s : Snappy heroic HEAVE-UP from flat carry to crisp vertical!
    //   1.38s .. 1.66s : Heavy weight settle thud compressing both grasshoppers
    //   1.46s+         : Continuous exhausted holding with trembling legs & sweat!
    // =========================================================================
    const DASH_DUR = 1.06;
    const HEAVE_START = 1.16;
    const HEAVE_END = 1.62;

    if (state.mode === 'entering' || state.mode === 'holding') {
      state.t += dt;
      const t = state.t;

      // Fire one-shot curious glance on Grasshopper #1 as the buddies rush past!
      if (!state.glanceFired && t >= 0.42) {
        state.glanceFired = true;
        onCarrierSprintPast?.();
      }

      if (state.mode === 'entering' && t >= HEAVE_END + 0.16) {
        state.mode = 'holding';
        commitPropTransition();
        if ((state.targetAct === 3 || state.targetAct === 4 || state.targetAct === 5) && state.openPhase === 'closed') {
          state.openPhase = 'opening';
          state.openElapsed = 0;
        }
      }

      if (state.mode === 'holding') {
        state.holdTime += dt;
        // Schedule periodic alternating knee-buckle exhaustion waves!
        state.nextBuckleIn -= dt;
        if (state.nextBuckleIn <= 0) {
          state.nextBuckleIn = 2.3 + Math.random() * 1.5;
          if (state.nextBuckleSide === 'L' && (state.openPhase === 'closed' || state.openPhase === 'open')) {
            state.buckleL = 1.0;
            state.nextBuckleSide = 'R';
          } else {
            state.buckleR = 1.0;
            state.nextBuckleSide = 'L';
          }
        }
      }

      // Smoothly decay exhaustion buckle pulses (quick dip, struggling slow push-back!)
      state.buckleL = Math.max(0, state.buckleL - dt * 1.35);
      state.buckleR = Math.max(0, state.buckleR - dt * 1.35);
      const buckleCurveL = Math.sin(state.buckleL * Math.PI);
      const buckleCurveR = Math.sin(state.buckleR * Math.PI);

      // 1. Compute sprint path progress (Act 2 -> Act 3 entry: bakes Act 3's book target directly into curve!)
      const dashU = Math.min(1, t / DASH_DUR);
      const pathS = easeOutCubic(dashU);
      tmpP2.set(PATH_P2.x + propTargets.book.dx * 0.45, 0, PATH_P2.z + propTargets.book.dz * 0.45);
      tmpP3.set(BOOK_TARGET_X + propTargets.book.dx, 0, BOOK_TARGET_Z + propTargets.book.dz);
      sampleCubicXZ(PATH_P0, PATH_P1, tmpP2, tmpP3, pathS, tmpPos, tmpTan);
      const travelYaw = Math.atan2(tmpTan.x, tmpTan.z);

      const perpX = tmpTan.z;
      const perpZ = -tmpTan.x;
      const dashSpread = 0.44;

      const dashPosLx = tmpPos.x - perpX * dashSpread;
      const dashPosLz = tmpPos.z - perpZ * dashSpread;
      const dashPosRx = tmpPos.x + perpX * dashSpread;
      const dashPosRz = tmpPos.z + perpZ * dashSpread;

      const alignT = smoothstep(0.86, 1.18, t);
      let runBlendL = 1.0 - smoothstep(0.90, 1.18, t);
      let runBlendR = 1.0 - smoothstep(0.90, 1.18, t);

      let carrierPosIncludesPropL = false;
      let carrierPosIncludesPropR = false;
      let bookPosIncludesProp = false;

      if (state.mode === 'entering') {
        const enterPropU = easeOutCubic(Math.min(1, t / HEAVE_END));
        lerpPropTransform(IDENTITY_PROP_TRANSFORM, propTargets.book, enterPropU, propCurrent.book);
        lerpPropTransform(IDENTITY_PROP_TRANSFORM, propTargets.carrierL, enterPropU, propCurrent.carrierL);
        lerpPropTransform(IDENTITY_PROP_TRANSFORM, propTargets.carrierR, enterPropU, propCurrent.carrierR);
        tmpPosL.set(
          lerp(dashPosLx, bracePosL.x + propTargets.carrierL.dx, alignT),
          0,
          lerp(dashPosLz, bracePosL.z + propTargets.carrierL.dz, alignT)
        );
        tmpPosR.set(
          lerp(dashPosRx, bracePosR.x + propTargets.carrierR.dx, alignT),
          0,
          lerp(dashPosRz, bracePosR.z + propTargets.carrierR.dz, alignT)
        );
        carrierPosIncludesPropL = true;
        carrierPosIncludesPropR = true;
        bookPosIncludesProp = true;
      } else {
        tmpPosL.set(lerp(dashPosLx, bracePosL.x, alignT), 0, lerp(dashPosLz, bracePosL.z, alignT));
        tmpPosR.set(lerp(dashPosRx, bracePosR.x, alignT), 0, lerp(dashPosRz, bracePosR.z, alignT));
      }
      let yawL = lerpAngle(travelYaw, braceYawL, alignT);
      let yawR = lerpAngle(travelYaw, braceYawR, alignT);

      let runPhaseL = t * 24.0;
      let runPhaseR = t * 24.0;
      let holdIntensityL = smoothstep(1.50, 1.90, t);
      let holdIntensityR = smoothstep(1.50, 1.90, t);
      let extraStrainR = 0;
      let confusedWeightL = 0;
      let confusedWeightR = 0;
      let amusedWeightR = 0;
      let hideWeightL = 0;
      let protestLift = 0;
      let doorCalm = 0;
      let doorUpright = 0;

      // =========================================================================
      // ACT 3 BOOK-OPENING CHOREOGRAPHY (CarrierR stays put; CarrierL opens book & props from behind!)
      //   Opening (0.00s .. 1.76s):
      //     0.00s .. 0.48s : CarrierL scurries around left spine to front cover outer edge
      //     0.48s .. 1.24s : CarrierL pulls/swings front cover open (0 -> BOOK_OPEN_ANGLE)
      //     1.24s .. 1.76s : CarrierL ducks behind the opened left cover & resumes propping it up!
      //   Closing (0.00s .. 1.25s): smooth reverse back to Act 2 closed bracing pose!
      // =========================================================================
      let coverTargetAngle = 0;
      if (state.openPhase === 'opening') {
        state.openElapsed += dt;
        const ot = state.openElapsed;
        const openPropU = easeInOutQuad(Math.min(1, ot / 1.76));
        lerpPropTransform(propFrom.book, propTargets.book, openPropU, propCurrent.book);
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, openPropU, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, openPropU, propCurrent.carrierR);

        if (ot < 0.48) {
          // Beat 1: Scamper from behind spine around to front-right of cover
          const u = easeInOutQuad(ot / 0.48);
          const mt = 1 - u;
          tmpPosL.set(
            mt * mt * bracePosL.x + 2 * mt * u * roundSpinePosL.x + u * u * grabCoverPosL.x,
            0,
            mt * mt * bracePosL.z + 2 * mt * u * roundSpinePosL.z + u * u * grabCoverPosL.z
          );
          const tanX = 2 * mt * (roundSpinePosL.x - bracePosL.x) + 2 * u * (grabCoverPosL.x - roundSpinePosL.x);
          const tanZ = 2 * mt * (roundSpinePosL.z - bracePosL.z) + 2 * u * (grabCoverPosL.z - roundSpinePosL.z);
          yawL = Math.atan2(tanX, tanZ);
          runBlendL = 0.85 * Math.sin(u * Math.PI * 0.85 + 0.15);
          holdIntensityL = 0.2;
          runPhaseL = ot * 26.0;
          coverTargetAngle = 0;
          extraStrainR = 0.35 * Math.sin(u * Math.PI);
        } else if (ot < 1.24) {
          // Beat 2: Swing front cover smoothly wide open while guiding its outer arc!
          const u = easeInOutQuad((ot - 0.48) / 0.76);
          coverTargetAngle = BOOK_OPEN_ANGLE * u;
          const arcLx = hingeLocalX + BOOK_W * 0.78 * Math.cos(coverTargetAngle);
          const arcLz = hingeLocalZ - BOOK_W * 0.78 * Math.sin(coverTargetAngle);
          // Stay cleanly on the front/outside of the moving cover pushing/pulling it open
          const normalOutX = Math.sin(coverTargetAngle);
          const normalOutZ = Math.cos(coverTargetAngle);
          const carrierLx = arcLx + normalOutX * 0.48;
          const carrierLz = arcLz + normalOutZ * 0.48;
          tmpPosL.copy(bookLocalToWorldXZ(carrierLx, carrierLz));
          tmpArcTarget.copy(bookLocalToWorldXZ(arcLx, arcLz));
          yawL = Math.atan2(tmpArcTarget.x - tmpPosL.x, tmpArcTarget.z - tmpPosL.z);
          runBlendL = 0.48;
          holdIntensityL = 0.55;
          runPhaseL = ot * 22.0;
          extraStrainR = 0.45 * (1 - u * 0.5);
        } else if (ot < 1.76) {
          // Beat 3: Step cleanly behind the opened left cover and brace hands onto its back!
          const u = easeInOutQuad((ot - 1.24) / 0.52);
          coverTargetAngle = BOOK_OPEN_ANGLE;
          tmpPosL.set(
            lerp(swingEndPosL.x, openBracePosL.x, u),
            0,
            lerp(swingEndPosL.z, openBracePosL.z, u)
          );
          const walkYaw = Math.atan2(openBracePosL.x - swingEndPosL.x, openBracePosL.z - swingEndPosL.z);
          yawL = lerpAngle(walkYaw, openBraceYawL, smoothstep(0.45, 1.0, u));
          runBlendL = (1 - smoothstep(0.55, 1.0, u)) * 0.85;
          holdIntensityL = smoothstep(0.55, 1.0, u);
          runPhaseL = ot * 24.0;
          extraStrainR = 0.2 * (1 - u);
        } else {
          if (state.targetAct === 4 || state.targetAct === 5) {
            bookParts.setDoorVisualState({ prepared: true, closed: false, shutterOpacity: 1 });
            state.showAct6VideoOnDoorClose = false;
            state.openPhase = 'doorClosing';
            state.openElapsed = 0;
          } else {
            state.openPhase = 'open';
            commitPropTransition();
          }
          coverTargetAngle = BOOK_OPEN_ANGLE;
          tmpPosL.copy(openBracePosL);
          yawL = openBraceYawL;
          runBlendL = 0;
          holdIntensityL = 1;
        }
        state.openAngle = coverTargetAngle;
      } else if (state.openPhase === 'open') {
        // Holding wide open: grasshoppers keep trembling & straining behind the book,
        // while the open book itself stays 100% rock-steady so overlay text reads cleanly!
        tmpPosL.copy(openBracePosL);
        yawL = openBraceYawL;
        runBlendL = 0;
        holdIntensityL = 1;
        state.openAngle = BOOK_OPEN_ANGLE;
      } else if (state.openPhase === 'doorClosing') {
        // Act 5: door is already mounted on the back face before closing begins!
        // CarrierL swings the door shut (0.36..1.24s), then both grasshoppers walk beside
        // the steady upright PULLSH door and scratch their heads in confusion.
        state.openElapsed += dt;
        const ct = state.openElapsed;
        const dcPropU = easeInOutQuad(Math.min(1, ct / 1.92));
        lerpPropTransform(propFrom.book, propTargets.book, dcPropU, propCurrent.book);
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, dcPropU, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, dcPropU, propCurrent.carrierR);

        if (ct < 0.36) {
          const u = easeInOutQuad(ct / 0.36);
          state.openAngle = BOOK_OPEN_ANGLE;
          tmpPosL.set(
            lerp(openBracePosL.x, doorPushStartPosL.x, u),
            0,
            lerp(openBracePosL.z, doorPushStartPosL.z, u)
          );
          yawL = lerpAngle(openBraceYawL, doorPushStartYawL, u);
          runBlendL = 0.45 * Math.sin(u * Math.PI);
          holdIntensityL = 1 - u * 0.6;
          runPhaseL = ct * 22.0;
          bookParts.setDoorVisualState({ prepared: true, closed: false, shutterOpacity: 1 });
        } else if (ct < 1.24) {
          const u = easeInOutQuad((ct - 0.36) / 0.88);
          state.openAngle = lerp(BOOK_OPEN_ANGLE, 0, u);
          const arcLx = hingeLocalX + BOOK_W * 0.78 * Math.cos(state.openAngle);
          const arcLz = hingeLocalZ - BOOK_W * 0.78 * Math.sin(state.openAngle);
          const normalOutX = Math.sin(state.openAngle);
          const normalOutZ = Math.cos(state.openAngle);
          tmpPosL.copy(bookLocalToWorldXZ(arcLx + normalOutX * 0.48, arcLz + normalOutZ * 0.48));
          tmpArcTarget.copy(bookLocalToWorldXZ(arcLx, arcLz));
          yawL = Math.atan2(tmpArcTarget.x - tmpPosL.x, tmpArcTarget.z - tmpPosL.z);
          runBlendL = 0.56;
          holdIntensityL = 0.35;
          runPhaseL = ct * 24.0;
          doorCalm = smoothstep(0.45, 1.10, ct);
          doorUpright = smoothstep(0.88, 1.42, ct);
          holdIntensityR = 1.0 - smoothstep(0.92, 1.24, ct);
          bookParts.setDoorVisualState({ prepared: true, closed: false, shutterOpacity: 1 });
        } else if (ct < 1.92) {
          state.openAngle = 0;
          const u = easeInOutQuad((ct - 1.24) / 0.68);
          const mt = 1 - u;

          tmpPosL.set(
            mt * mt * doorPushEndPosL.x + 2 * mt * u * doorWalkMidL.x + u * u * doorStandPosL.x,
            0,
            mt * mt * doorPushEndPosL.z + 2 * mt * u * doorWalkMidL.z + u * u * doorStandPosL.z
          );
          const tanLx = 2 * mt * (doorWalkMidL.x - doorPushEndPosL.x) + 2 * u * (doorStandPosL.x - doorWalkMidL.x);
          const tanLz = 2 * mt * (doorWalkMidL.z - doorPushEndPosL.z) + 2 * u * (doorStandPosL.z - doorWalkMidL.z);
          yawL = lerpAngle(Math.atan2(tanLx, tanLz), doorStandYawL, smoothstep(0.50, 1.0, u));
          runBlendL = (1 - smoothstep(0.55, 0.92, u)) * 0.82;
          holdIntensityL = 0;
          runPhaseL = ct * 24.0;

          tmpPosR.set(
            mt * mt * bracePosR.x + 2 * mt * u * doorWalkMidR.x + u * u * doorStandPosR.x,
            0,
            mt * mt * bracePosR.z + 2 * mt * u * doorWalkMidR.z + u * u * doorStandPosR.z
          );
          const tanRx = 2 * mt * (doorWalkMidR.x - bracePosR.x) + 2 * u * (doorStandPosR.x - doorWalkMidR.x);
          const tanRz = 2 * mt * (doorWalkMidR.z - bracePosR.z) + 2 * u * (doorStandPosR.z - doorWalkMidR.z);
          yawR = lerpAngle(Math.atan2(tanRx, tanRz), doorStandYawR, smoothstep(0.45, 1.0, u));
          runBlendR = (1 - smoothstep(0.50, 0.90, u)) * 0.78;
          holdIntensityR = 0;
          runPhaseR = ct * 24.0;

          confusedWeightL = smoothstep(0.58, 1.0, u);
          confusedWeightR = smoothstep(0.55, 1.0, u);
          doorCalm = 1;
          doorUpright = smoothstep(0.88, 1.42, ct);
          const shutterFade = 1 - smoothstep(1.26, 1.58, ct);
          bookParts.setDoorVisualState({ prepared: true, closed: true, shutterOpacity: shutterFade });
        } else {
          if (state.targetAct === 5) {
            state.openPhase = 'doorOpening';
            state.openElapsed = 0;
            bookParts.setDoorVisualState({ prepared: true, closed: false });
          } else {
            state.openPhase = 'door';
            commitPropTransition();
            bookParts.setDoorVisualState({ prepared: true, closed: true });
          }
          state.openAngle = 0;
          tmpPosL.copy(doorStandPosL);
          yawL = doorStandYawL;
          runBlendL = 0;
          holdIntensityL = 0;
          confusedWeightL = 1;

          tmpPosR.copy(doorStandPosR);
          yawR = doorStandYawR;
          runBlendR = 0;
          holdIntensityR = 0;
          confusedWeightR = 1;

          doorCalm = 1;
          doorUpright = 1;
        }
      } else if (state.openPhase === 'door') {
        state.openAngle = 0;
        tmpPosL.copy(doorStandPosL);
        yawL = doorStandYawL;
        runBlendL = 0;
        holdIntensityL = 0;
        confusedWeightL = 1;

        tmpPosR.copy(doorStandPosR);
        yawR = doorStandYawR;
        runBlendR = 0;
        holdIntensityR = 0;
        confusedWeightR = 1;

        doorCalm = 1;
        doorUpright = 1;
        bookParts.setDoorVisualState({ prepared: true, closed: true });
      } else if (state.openPhase === 'doorOpening') {
        // Act 6: CarrierL walks up and opens the wooden door like a book into the two-page spread, then hides behind it!
        state.openElapsed += dt;
        const ot = state.openElapsed;
        const doPropU = easeInOutQuad(Math.min(1, ot / 1.84));
        lerpPropTransform(propFrom.book, propTargets.book, doPropU, propCurrent.book);
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, doPropU, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, doPropU, propCurrent.carrierR);
        bookParts.setDoorVisualState({ prepared: true, closed: false });
        doorCalm = 1;
        doorUpright = 1;

        tmpPosR.copy(doorStandPosR);
        yawR = doorStandYawR;
        runBlendR = 0;
        holdIntensityR = 0;

        if (ot < 0.44) {
          const u = easeInOutQuad(ot / 0.44);
          const mt = 1 - u;
          state.openAngle = 0;
          tmpPosL.set(
            mt * mt * doorStandPosL.x + 2 * mt * u * doorOpenWalkMidL.x + u * u * doorPushEndPosL.x,
            0,
            mt * mt * doorStandPosL.z + 2 * mt * u * doorOpenWalkMidL.z + u * u * doorPushEndPosL.z
          );
          const tanLx = 2 * mt * (doorOpenWalkMidL.x - doorStandPosL.x) + 2 * u * (doorPushEndPosL.x - doorOpenWalkMidL.x);
          const tanLz = 2 * mt * (doorOpenWalkMidL.z - doorStandPosL.z) + 2 * u * (doorPushEndPosL.z - doorOpenWalkMidL.z);
          yawL = Math.atan2(tanLx, tanLz);
          runBlendL = 0.84 * Math.sin(u * Math.PI * 0.85 + 0.15);
          holdIntensityL = 0;
          runPhaseL = ot * 25.0;
          confusedWeightR = 1 - smoothstep(0.0, 0.36, ot);
        } else if (ot < 1.32) {
          const u = easeInOutQuad((ot - 0.44) / 0.88);
          state.openAngle = BOOK_OPEN_ANGLE * u;
          const arcLx = hingeLocalX + BOOK_W * 0.78 * Math.cos(state.openAngle);
          const arcLz = hingeLocalZ - BOOK_W * 0.78 * Math.sin(state.openAngle);
          const normalOutX = Math.sin(state.openAngle);
          const normalOutZ = Math.cos(state.openAngle);
          tmpPosL.copy(bookLocalToWorldXZ(arcLx + normalOutX * 0.48, arcLz + normalOutZ * 0.48));
          tmpArcTarget.copy(bookLocalToWorldXZ(arcLx, arcLz));
          yawL = Math.atan2(tmpArcTarget.x - tmpPosL.x, tmpArcTarget.z - tmpPosL.z);
          runBlendL = 0.56;
          holdIntensityL = 0.35;
          runPhaseL = ot * 24.0;
          amusedWeightR = smoothstep(0.55, 1.0, u);
        } else if (ot < 1.84) {
          const u = easeInOutQuad((ot - 1.32) / 0.52);
          state.openAngle = BOOK_OPEN_ANGLE;
          tmpPosL.set(
            lerp(doorPushStartPosL.x, doorHidePosL.x, u),
            0,
            lerp(doorPushStartPosL.z, doorHidePosL.z, u)
          );
          const walkYaw = Math.atan2(doorHidePosL.x - doorPushStartPosL.x, doorHidePosL.z - doorPushStartPosL.z);
          yawL = lerpAngle(walkYaw, doorHideYawL, smoothstep(0.45, 1.0, u));
          runBlendL = (1 - smoothstep(0.50, 0.92, u)) * 0.82;
          holdIntensityL = 0;
          runPhaseL = ot * 24.0;
          hideWeightL = smoothstep(0.35, 1.0, u);
          amusedWeightR = 1;
        } else {
          state.openPhase = 'doorOpen';
          commitPropTransition();
          state.openAngle = BOOK_OPEN_ANGLE;
          tmpPosL.copy(doorHidePosL);
          yawL = doorHideYawL;
          runBlendL = 0;
          holdIntensityL = 0;
          hideWeightL = 1;
          amusedWeightR = 1;
        }
      } else if (state.openPhase === 'doorOpen' || state.openPhase === 'waitingImpact') {
        state.openAngle = BOOK_OPEN_ANGLE;
        state.fallAmount = 0;
        state.fallBounce = 0;
        bookParts.setDoorVisualState({ prepared: true, closed: false });
        doorCalm = 1;
        doorUpright = 1;

        tmpPosL.copy(doorHidePosL);
        yawL = doorHideYawL;
        runBlendL = 0;
        holdIntensityL = 0;
        hideWeightL = 1;

        tmpPosR.copy(doorStandPosR);
        yawR = doorStandYawR;
        runBlendR = 0;
        holdIntensityR = 0;
        amusedWeightR = 1;
      } else if (state.openPhase === 'knockingDown') {
        // Act 7: Broccoli slams into the open pages -> book is knocked flat backward onto the meadow!
        state.openElapsed += dt;
        const kt = state.openElapsed;
        const FALL_DUR = 0.44;
        const BOUNCE_DUR = 0.24;
        bookParts.setDoorVisualState({ prepared: true, closed: false });
        doorCalm = 1;
        doorUpright = 1;

        if (kt < FALL_DUR) {
          // Momentum-driven knockdown: brisk initial impulse from broccoli smash + gravity acceleration into turf
          const u = kt / FALL_DUR;
          const fallEase = 1 - Math.pow(1 - u, 1.55) * (1 - 0.55 * u);
          state.fallAmount = Math.min(1, fallEase);
          state.fallBounce = 0;
        } else if (kt < FALL_DUR + BOUNCE_DUR) {
          const bu = (kt - FALL_DUR) / BOUNCE_DUR;
          state.fallAmount = 1;
          // Crisp damped bounce as heavy hardcover thuds onto soft meadow turf
          state.fallBounce = Math.sin(bu * Math.PI) * 0.055 * (1 - bu * 0.55);
        } else {
          state.fallAmount = 1;
          state.fallBounce = 0;
          state.openPhase = 'fallen';
          commitPropTransition();
        }
        state.openAngle = lerp(BOOK_OPEN_ANGLE, BOOK_FALLEN_OPEN_ANGLE, smoothstep(0.10, 0.96, state.fallAmount));

        // Single-stage knockdown: book & both carriers move directly from outgoing act pose -> Act 7 target pose!
        lerpPropTransform(propFrom.book, propTargets.book, state.fallAmount, propCurrent.book);
        const scootU = easeOutCubic(Math.min(1, kt / 0.42));
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, scootU, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, scootU, propCurrent.carrierR);

        const smt = 1 - scootU;
        const startLx = doorHidePosL.x + propFrom.carrierL.dx;
        const startLz = doorHidePosL.z + propFrom.carrierL.dz;
        const endLx = fallenPosL.x + propTargets.carrierL.dx;
        const endLz = fallenPosL.z + propTargets.carrierL.dz;
        const midLx = fallenEscapeMidL.x + (propFrom.carrierL.dx + propTargets.carrierL.dx) * 0.5;
        const midLz = fallenEscapeMidL.z + (propFrom.carrierL.dz + propTargets.carrierL.dz) * 0.5;
        tmpPosL.set(
          smt * smt * startLx + 2 * smt * scootU * midLx + scootU * scootU * endLx,
          0,
          smt * smt * startLz + 2 * smt * scootU * midLz + scootU * scootU * endLz
        );
        const escTanX = 2 * smt * (midLx - startLx) + 2 * scootU * (endLx - midLx);
        const escTanZ = 2 * smt * (midLz - startLz) + 2 * scootU * (endLz - midLz);
        yawL = lerpAngle(Math.atan2(escTanX, escTanZ), fallenYawL, smoothstep(0.55, 1.0, scootU));
        runBlendL = Math.sin(scootU * Math.PI) * 0.92;
        runPhaseL = kt * 28.0;
        holdIntensityL = 0;
        hideWeightL = 1 - smoothstep(0.0, 0.22, scootU);
        confusedWeightL = smoothstep(0.60, 1.0, scootU) * 0.45;
        protestLift = smoothstep(0.30, 0.66, kt);
        carrierPosIncludesPropL = true;

        const startRx = doorStandPosR.x + propFrom.carrierR.dx;
        const startRz = doorStandPosR.z + propFrom.carrierR.dz;
        const endRx = fallenPosR.x + propTargets.carrierR.dx;
        const endRz = fallenPosR.z + propTargets.carrierR.dz;
        tmpPosR.set(lerp(startRx, endRx, scootU), 0, lerp(startRz, endRz, scootU));
        yawR = lerpAngle(doorStandYawR, fallenYawR, scootU);
        runBlendR = Math.sin(scootU * Math.PI) * 0.72;
        runPhaseR = kt * 26.0;
        holdIntensityR = 0;
        amusedWeightR = 1 - smoothstep(0.0, 0.18, kt);
        confusedWeightR = smoothstep(0.18, 0.48, kt) * 0.45;
        carrierPosIncludesPropR = true;
      } else if (state.openPhase === 'fallen') {
        state.openAngle = BOOK_FALLEN_OPEN_ANGLE;
        state.fallAmount = 1;
        state.fallBounce = 0;
        bookParts.setDoorVisualState({ prepared: true, closed: false });
        doorCalm = 1;
        doorUpright = 1;

        steadyTransT = Math.min(steadyTransDuration, steadyTransT + dt);
        const su = easeInOutQuad(steadyTransT / steadyTransDuration);
        lerpPropTransform(propFrom.book, propTargets.book, su, propCurrent.book);
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, su, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, su, propCurrent.carrierR);
        state.rightSignProgress = su >= 1 ? rightSignTarget : lerp(rightSignFrom, rightSignTargetAtStart, su);
        idleCarrierBlend = lerp(idleCarrierFrom, idleCarrierTarget, su);
        const meadowMove = idleCarrierFrom > 0 || idleCarrierTarget > 0;

        // CarrierL: single-stage jog directly from outgoing Act position -> target Act position!
        const startLx = carrierMoveFromL.x;
        const startLz = carrierMoveFromL.z;
        const restL = idleCarrierTarget ? meadowIdleL : fallenPosL;
        const endLx = restL.x + propTargets.carrierL.dx;
        const endLz = restL.z + propTargets.carrierL.dz;
        const distL = Math.hypot(endLx - startLx, endLz - startLz);
        tmpPosL.set(lerp(startLx, endLx, su), 0, lerp(startLz, endLz, su));
        yawL = lerpAngle(fallenYawL, meadowYawL, idleCarrierBlend);
        runBlendL = 0;
        if (su < 1 && distL > 0.02) {
          runBlendL = Math.sin(su * Math.PI) * THREE.MathUtils.clamp(distL / 0.55, 0.35, 0.85);
          propJogPhaseL += dt * 24.0;
          runPhaseL = propJogPhaseL;
          const moveYawL = Math.atan2(endLx - startLx, endLz - startLz);
          yawL = lerpAngle(yawL, moveYawL, Math.sin(su * Math.PI) * 0.85);
        }
        holdIntensityL = 0;
        confusedWeightL = lerp(0.45, 1, idleCarrierBlend);
        protestLift = 1 - idleCarrierBlend;
        carrierPosIncludesPropL = true;

        // CarrierR: single-stage run directly from outgoing Act (fallen/bogost + offset) -> target Act (fallen/bogost + offset)!
        const startRx = carrierMoveFromR.x;
        const startRz = carrierMoveFromR.z;
        const restR = idleCarrierTarget ? meadowIdleR : rightSignTarget ? bogostPosR : fallenPosR;
        const endRx = restR.x + propTargets.carrierR.dx;
        const endRz = restR.z + propTargets.carrierR.dz;
        const distR = Math.hypot(endRx - startRx, endRz - startRz);
        tmpPosR.set(lerp(startRx, endRx, su), 0, lerp(startRz, endRz, su));
        const bogostU = state.rightSignProgress;
        yawR = lerpAngle(lerpAngle(fallenYawR, bogostYawR, bogostU), meadowYawR, idleCarrierBlend);
        runBlendR = 0;
        if (su < 1 && distR > 0.02) {
          runBlendR = Math.sin(su * Math.PI) * THREE.MathUtils.clamp(distR / 0.65, 0.45, 0.85);
          propJogPhaseR += dt * 24.0;
          runPhaseR = propJogPhaseR;
          if (meadowMove) {
            const moveYawR = Math.atan2(endRx - startRx, endRz - startRz);
            yawR = lerpAngle(yawR, moveYawR, Math.sin(su * Math.PI) * 0.85);
          }
        }
        holdIntensityR = 0;
        confusedWeightR = lerp(0.45 * (1 - bogostU * 0.35), 1, idleCarrierBlend);
        if (meadowMove) {
          confusedWeightL *= 1 - runBlendL;
          confusedWeightR *= 1 - runBlendR;
        }
        if (idleCarrierTarget && (su === 1 || idleCarrierFrom === 1)) {
          if (!pauseMeadowWalk) meadowWalkTime += dt;
          const walkL = meadowWalkL.sample(meadowWalkTime, tmpPosL);
          const walkR = meadowWalkR.sample(meadowWalkTime, tmpPosR);
          tmpPosL.x += propCurrent.carrierL.dx;
          tmpPosL.z += propCurrent.carrierL.dz;
          tmpPosR.x += propCurrent.carrierR.dx;
          tmpPosR.z += propCurrent.carrierR.dz;
          yawL = lerpAngle(meadowYawL, walkL.yaw, walkL.blend / 0.55);
          yawR = lerpAngle(meadowYawR, walkR.yaw, walkR.blend / 0.55);
          runBlendL = walkL.blend;
          runBlendR = walkR.blend;
          runPhaseL = walkL.phase;
          runPhaseR = walkR.phase;
          confusedWeightL = 1 - walkL.blend / 0.55;
          confusedWeightR = 1 - walkR.blend / 0.55;
        }
        carrierPosIncludesPropR = true;
      } else if (state.openPhase === 'risingFromFallen') {
        // Reverse transition Act 7 -> Act 6: single-stage spring directly into Act 6's adjusted resting pose!
        state.openElapsed += dt;
        const rt = state.openElapsed;
        const RISE_DUR = 0.48;
        const u = Math.min(1, rt / RISE_DUR);
        const riseEase = easeInOutQuad(u);
        const rmt = 1 - riseEase;
        bookParts.setDoorVisualState({ prepared: true, closed: false });
        doorCalm = 1;
        doorUpright = 1;

        lerpPropTransform(propFrom.book, propTargets.book, riseEase, propCurrent.book);
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, riseEase, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, riseEase, propCurrent.carrierR);

        state.fallAmount = lerp(state.fallStartAmount, 0, riseEase);
        state.fallBounce = 0;
        state.openAngle = lerp(BOOK_FALLEN_OPEN_ANGLE, BOOK_OPEN_ANGLE, riseEase);

        const startLx = fallenPosL.x + propFrom.carrierL.dx;
        const startLz = fallenPosL.z + propFrom.carrierL.dz;
        const endLx = doorHidePosL.x + propTargets.carrierL.dx;
        const endLz = doorHidePosL.z + propTargets.carrierL.dz;
        const midLx = fallenEscapeMidL.x + (propFrom.carrierL.dx + propTargets.carrierL.dx) * 0.5;
        const midLz = fallenEscapeMidL.z + (propFrom.carrierL.dz + propTargets.carrierL.dz) * 0.5;
        tmpPosL.set(
          rmt * rmt * startLx + 2 * rmt * riseEase * midLx + riseEase * riseEase * endLx,
          0,
          rmt * rmt * startLz + 2 * rmt * riseEase * midLz + riseEase * riseEase * endLz
        );
        const retTanX = 2 * rmt * (midLx - startLx) + 2 * riseEase * (endLx - midLx);
        const retTanZ = 2 * rmt * (midLz - startLz) + 2 * riseEase * (endLz - midLz);
        const returnYawL = lerpAngle(Math.atan2(retTanX, retTanZ), doorHideYawL, smoothstep(0.55, 1.0, u));
        yawL = lerpAngle(fallenYawL, returnYawL, smoothstep(0.0, 0.30, u));
        runBlendL = Math.sin(u * Math.PI) * 0.82;
        runPhaseL = rt * 25.0;
        holdIntensityL = 0;
        hideWeightL = smoothstep(0.50, 1.0, u);
        confusedWeightL = (1 - smoothstep(0.0, 0.45, u)) * 0.45;
        protestLift = 1 - smoothstep(0.0, 0.23, rt);
        carrierPosIncludesPropL = true;

        const startRx = fallenPosR.x + propFrom.carrierR.dx;
        const startRz = fallenPosR.z + propFrom.carrierR.dz;
        const endRx = doorStandPosR.x + propTargets.carrierR.dx;
        const endRz = doorStandPosR.z + propTargets.carrierR.dz;
        tmpPosR.set(lerp(startRx, endRx, riseEase), 0, lerp(startRz, endRz, riseEase));
        yawR = lerpAngle(fallenYawR, doorStandYawR, riseEase);
        runBlendR = Math.sin(u * Math.PI) * 0.65;
        runPhaseR = rt * 24.0;
        holdIntensityR = 0;
        amusedWeightR = smoothstep(0.45, 1.0, u);
        confusedWeightR = (1 - smoothstep(0.0, 0.45, u)) * 0.45;
        carrierPosIncludesPropR = true;

        if (u >= 1) {
          state.openPhase = 'doorOpen';
          commitPropTransition();
          state.fallAmount = 0;
          state.openAngle = BOOK_OPEN_ANGLE;
        }
      } else if (state.openPhase === 'closing') {
        state.openElapsed += dt;
        const ct = state.openElapsed;
        const closePropU = easeInOutQuad(Math.min(1, ct / 1.15));
        lerpPropTransform(propFrom.book, propTargets.book, closePropU, propCurrent.book);
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, closePropU, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, closePropU, propCurrent.carrierR);
        const closeU = Math.min(1, ct / 0.72);
        const closeEase = easeInOutQuad(closeU);
        state.openAngle = lerp(BOOK_OPEN_ANGLE, 0, closeEase);

        if (ct < 0.72) {
          const arcLx = hingeLocalX + BOOK_W * 0.78 * Math.cos(state.openAngle);
          const arcLz = hingeLocalZ - BOOK_W * 0.78 * Math.sin(state.openAngle);
          const normalOutX = Math.sin(state.openAngle);
          const normalOutZ = Math.cos(state.openAngle);
          tmpPosL.copy(bookLocalToWorldXZ(arcLx + normalOutX * 0.48, arcLz + normalOutZ * 0.48));
          tmpArcTarget.copy(bookLocalToWorldXZ(arcLx, arcLz));
          yawL = Math.atan2(tmpArcTarget.x - tmpPosL.x, tmpArcTarget.z - tmpPosL.z);
          runBlendL = 0.55;
          holdIntensityL = 0.4;
          runPhaseL = ct * 24.0;
        } else if (ct < 1.15) {
          const u = easeInOutQuad((ct - 0.72) / 0.43);
          const mt = 1 - u;
          tmpPosL.set(
            mt * mt * grabCoverPosL.x + 2 * mt * u * roundSpinePosL.x + u * u * bracePosL.x,
            0,
            mt * mt * grabCoverPosL.z + 2 * mt * u * roundSpinePosL.z + u * u * bracePosL.z
          );
          const tanX = 2 * mt * (roundSpinePosL.x - grabCoverPosL.x) + 2 * u * (bracePosL.x - roundSpinePosL.x);
          const tanZ = 2 * mt * (roundSpinePosL.z - grabCoverPosL.z) + 2 * u * (bracePosL.z - roundSpinePosL.z);
          yawL = lerpAngle(Math.atan2(tanX, tanZ), braceYawL, smoothstep(0.55, 1.0, u));
          runBlendL = (1 - smoothstep(0.60, 1.0, u)) * 0.85;
          holdIntensityL = smoothstep(0.60, 1.0, u);
          runPhaseL = ct * 26.0;
        } else {
          state.openPhase = 'closed';
          commitPropTransition();
          state.openAngle = 0;
          tmpPosL.copy(bracePosL);
          yawL = braceYawL;
          runBlendL = 0;
          holdIntensityL = 1;
        }
      } else {
        state.openAngle = 0;
      }

      // Apply hinged front cover rotation + fluttering turning pages + pale paper center gutter bridge!
      frontCoverHinge.rotation.y = state.openAngle;
      const openProgress = Math.max(0, Math.min(1, state.openAngle / BOOK_OPEN_ANGLE));
      gutterBridge.visible = openProgress > 0.62;
      if (
        openProgress > 0.08 &&
        state.openPhase !== 'doorOpening' &&
        state.openPhase !== 'doorOpen' &&
        state.openPhase !== 'doorClosing' &&
        state.openPhase !== 'waitingImpact' &&
        state.openPhase !== 'knockingDown' &&
        state.openPhase !== 'fallen' &&
        state.openPhase !== 'risingFromFallen'
      ) {
        bookParts.updateLeftPageAnimation(elapsed);
      }
      const pagesMoving = openProgress > 0.03 && openProgress < 0.97;
      for (let i = 0; i < turnPages.length; i++) {
        const tp = turnPages[i];
        tp.visible = pagesMoving;
        if (pagesMoving) {
          const lag = (i + 1) * 0.12;
          const p = Math.max(0, Math.min(1, (openProgress - lag) / (1 - lag)));
          tp.rotation.y = BOOK_OPEN_ANGLE * easeInOutQuad(p);
        }
      }

      // Act 6 right-page embedded video visibility & knockdown fade
      const isAct6VideoPhase =
        state.openPhase === 'doorOpening' ||
        state.openPhase === 'doorOpen' ||
        (state.openPhase === 'doorClosing' && state.showAct6VideoOnDoorClose) ||
        state.openPhase === 'waitingImpact';
      const isAct6VideoTransition =
        state.openPhase === 'knockingDown' || state.openPhase === 'risingFromFallen';
      if (isAct6VideoPhase) {
        bookParts.updateAct6Video(true, 1);
      } else if (isAct6VideoTransition) {
        const videoReveal = 1 - smoothstep(0.15, 0.85, state.fallAmount);
        bookParts.updateAct6Video(videoReveal > 0.002, videoReveal);
      } else {
        bookParts.updateAct6Video(false, 0);
      }

      // Apply declarative per-act prop overrides (single-stage, no second-stage trailing drift!)
      const isSteadyNonFallen =
        state.mode === 'holding' &&
        (state.openPhase === 'closed' ||
          state.openPhase === 'open' ||
          state.openPhase === 'door' ||
          state.openPhase === 'doorOpen');
      if (isSteadyNonFallen) {
        steadyTransT = Math.min(steadyTransDuration, steadyTransT + dt);
        const su = easeInOutQuad(steadyTransT / steadyTransDuration);
        lerpPropTransform(propFrom.book, propTargets.book, su, propCurrent.book);
        lerpPropTransform(propFrom.carrierL, propTargets.carrierL, su, propCurrent.carrierL);
        lerpPropTransform(propFrom.carrierR, propTargets.carrierR, su, propCurrent.carrierR);
      }

      if (!carrierPosIncludesPropL) {
        tmpPosL.x += propCurrent.carrierL.dx;
        tmpPosL.z += propCurrent.carrierL.dz;
      }
      if (!carrierPosIncludesPropR) {
        tmpPosR.x += propCurrent.carrierR.dx;
        tmpPosR.z += propCurrent.carrierR.dz;
      }

      tmpPosL.y = getTerrainHeight(tmpPosL.x, tmpPosL.z);
      tmpPosR.y = getTerrainHeight(tmpPosR.x, tmpPosR.z);
      if (state.openPhase === 'fallen' && state.rightSignProgress > 0.01) {
        tmpPosR.y += 0.24 * smoothstep(0.35, 0.85, state.rightSignProgress);
      }

      // Bouncy scurry hops during sprints / cover scamper
      const hopL = Math.abs(Math.sin(runPhaseL)) * 0.055 * runBlendL;
      const hopR = Math.abs(Math.sin(runPhaseR + 1.7)) * 0.065 * runBlendR;

      const scaleFactorL = propCurrent.carrierL.scale;
      const scaleFactorR = propCurrent.carrierR.scale;

      carrierL.rigRoot.position.set(
        tmpPosL.x,
        tmpPosL.y - 0.015 + hopL + propCurrent.carrierL.dy,
        tmpPosL.z
      );
      carrierR.rigRoot.position.set(
        tmpPosR.x,
        tmpPosR.y - 0.015 + hopR + propCurrent.carrierR.dy,
        tmpPosR.z
      );

      baseQuatL.setFromAxisAngle(UP_AXIS, yawL);
      propTransformToQuat(propCurrent.carrierL, deltaQuatL);
      carrierL.rigRoot.quaternion.copy(deltaQuatL).multiply(baseQuatL);
      carrierL.rigRoot.scale.setScalar(carrierScale * scaleFactorL);

      baseQuatR.setFromAxisAngle(UP_AXIS, yawR);
      propTransformToQuat(propCurrent.carrierR, deltaQuatR);
      carrierR.rigRoot.quaternion.copy(deltaQuatR).multiply(baseQuatR);
      carrierR.rigRoot.scale.setScalar(carrierScale * scaleFactorR);

      // Anticipation crouch before push-up + push-up thrust + lean-back settle compression
      const crouchAmt = smoothstep(0.98, 1.16, t) * (1 - smoothstep(1.18, 1.36, t));
      const heaveU = Math.max(0, Math.min(1, (t - HEAVE_START) / (HEAVE_END - HEAVE_START)));
      const heaveEase = easeOutCubic(heaveU);
      const heaveThrust = Math.sin(heaveU * Math.PI);
      const settleU = Math.max(0, Math.min(1, (t - 1.54) / 0.34));
      const settleSquash = Math.sin(settleU * Math.PI) * (1 - settleU * 0.4);
      const holdIntensity = holdIntensityR;
      const rightIdleStrength = 1 - quietSign;

      // Update both articulated carrier grasshoppers
      poseCarrier(carrierL, {
        side: -1,
        elapsed,
        runBlend: runBlendL,
        crouchAmt,
        heaveThrust,
        settleSquash,
        holdIntensity: holdIntensityL,
        buckleAmt: buckleCurveL,
        runPhase: runPhaseL,
      });
      poseCarrier(carrierR, {
        side: 1,
        elapsed,
        runBlend: runBlendR,
        crouchAmt,
        heaveThrust,
        settleSquash,
        holdIntensity: holdIntensityR,
        buckleAmt: Math.min(1, buckleCurveR + extraStrainR) * rightIdleStrength,
        runPhase: runPhaseR,
        idleStrength: rightIdleStrength,
      });
      applyConfusedPose(carrierL, { side: -1, elapsed, weight: confusedWeightL, calm: idleCarrierBlend });
      applyConfusedPose(carrierR, {
        side: 1, elapsed, weight: confusedWeightR, idleStrength: rightIdleStrength, calm: idleCarrierBlend,
      });
      applyAmusedPose(carrierR, { side: 1, elapsed, weight: amusedWeightR });
      applyHiddenBehindDoorPose(carrierL, { elapsed, weight: hideWeightL });

      if (protestLift > 0) {
        const sway = Math.sin(elapsed * 3.1);
        protestHand.rotation.set(
          lerp(protestHand.rotation.x, -1.53 + sway * 0.045, protestLift),
          lerp(protestHand.rotation.y, -0.44, protestLift),
          lerp(protestHand.rotation.z, -0.40, protestLift),
        );
        carrierL.rigRoot.updateMatrixWorld(true);
        protestHand.localToWorld(protestSign.position.copy(protestGrip));
        carrierL.rigRoot.worldToLocal(protestSign.position);
        // Angle the face toward the audience while the handle follows the animated grip & group rotation.
        protestSign.rotation.set(lerp(0.80, 0.05, protestLift), 0.78 - yawL, -0.09 + sway * 0.035, 'YXZ');
        protestSign.scale.setScalar(protestLift);
        protestSign.visible = true;
        sign.update(elapsed);
      }

      if (state.rightSignProgress > 0.01) {
        const rLift = smoothstep(0.05, 0.92, state.rightSignProgress);
        if (rLift > 0.001) {
          const swayR = lerp(Math.sin(elapsed * 3.1 + 0.9), Math.sin(elapsed * 1.65) * 0.085, quietSign);
          bogostHand.rotation.set(
            lerp(bogostHand.rotation.x, -1.53 + swayR * 0.045, rLift),
            lerp(bogostHand.rotation.y, 0.44, rLift),
            lerp(bogostHand.rotation.z, 0.40, rLift),
          );
          carrierR.rigRoot.updateMatrixWorld(true);
          bogostHand.localToWorld(bogostSign.position.copy(bogostGrip));
          carrierR.rigRoot.worldToLocal(bogostSign.position);
          bogostSign.rotation.set(lerp(0.80, 0.05, rLift), 0.78 - yawR, 0.04 + swayR * 0.035, 'YXZ');
          bogostSign.scale.setScalar(rLift);
          bogostSign.visible = true;
          bogostSignObj.update(dt);

          const maskPop = smoothstep(0.05, 0.55, state.rightSignProgress);
          const dropStep = dt / 0.64;
          maskDrop = quietSignTarget ? Math.min(1, maskDrop + dropStep) : Math.max(0, maskDrop - dropStep);
          const peel = smoothstep(0, 0.32, maskDrop);
          const fall = Math.max(0, (maskDrop - 0.16) / 0.84);
          bogostMask.position.copy(maskRestPosition);
          bogostMask.position.x += 0.035 * peel;
          bogostMask.position.y -= 0.48 * fall * fall;
          bogostMask.position.z += 0.084 * peel;
          bogostMask.rotation.set(
            maskRestRotation.x + 0.8 * peel - 1.2 * fall,
            maskRestRotation.y + 0.55 * fall,
            maskRestRotation.z - 0.95 * fall,
            maskRestRotation.order,
          );
          bogostMask.scale.setScalar(Math.max(0.001, maskPop * (1 - smoothstep(0.78, 1, maskDrop))));
          bogostMask.visible = !idleCarrierTarget && maskPop > 0.01 && maskDrop < 1;
        }
      }

      // 2. Book Grounding & Rear-Propped Upright Kinematics
      // Smoothly emerge from behind the Game Boy (tiny scale-in hidden behind shell in first 0.14s)
      const emergeScale = lerp(0.84, 1.0, smoothstep(0.0, 0.16, t));
      bookHolder.scale.setScalar(emergeScale * propCurrent.book.scale);

      // While running, the book rides tilted back (-1.22 rad so front cover tilts upward-forward).
      // On arrival, its bottom edge plants solidly onto the ground, and the two grasshoppers push it
      // upright from behind so it leans slightly back (BOOK_REST_PITCH = -0.14 rad) onto their hands!
      const overshoot =
        heaveU > 0.65 && t < 1.72
          ? Math.sin(((t - (HEAVE_START + (HEAVE_END - HEAVE_START) * 0.65)) / 0.42) * Math.PI) * 0.055 * Math.exp(-Math.max(0, t - 1.42) * 4.5)
          : 0;

      // Sympathetic micro-tremor & backward lean wobble when closed (Act 3),
      // smoothly damped to 0 when open (Act 4) or standing upright as the PULLSH door (Act 5)!
      const bookShakeScale = (1.0 - smoothstep(0.05, 0.35, openProgress)) * (1.0 - doorCalm);
      const tremorMicroPitch =
        (Math.sin(elapsed * 33.0) * 0.005 + Math.cos(elapsed * 51.0) * 0.003) *
        holdIntensity *
        bookShakeScale *
        (1 + (buckleCurveL + buckleCurveR) * 1.15 + state.pokeJolt * 1.3);
      const tremorMicroRoll =
        (Math.sin(elapsed * 29.0 + 0.7) * 0.004 + Math.cos(elapsed * 46.0) * 0.0025) *
        holdIntensity *
        bookShakeScale *
        (1 + (buckleCurveL + buckleCurveR) * 1.2 + state.pokeJolt * 1.4);

      // When a grasshopper behind the book buckles, the heavy book leans a bit further BACK onto them
      // (disabled once open or transformed into the steady freestanding door!)
      const buckleLeanBack = (-(buckleCurveL + buckleCurveR) * 0.048 - settleSquash * 0.025) * bookShakeScale;
      const buckleRoll = (buckleCurveL - buckleCurveR) * 0.026 * bookShakeScale;

      const settledBookPitch = lerp(BOOK_REST_PITCH, 0.0, doorUpright);
      const uprightPitch =
        lerp(-1.22, settledBookPitch, heaveEase) +
        overshoot +
        buckleLeanBack +
        tremorMicroPitch;
      const targetPitch = lerp(uprightPitch, fallenBookPitch, state.fallAmount) + state.fallBounce;
      const carryYaw = lerpAngle(travelYaw + 0.18, BOOK_TARGET_YAW, smoothstep(0.32, 0.96, t));
      const carryRoll = Math.sin(runPhaseR) * 0.04 * runBlendR;
      const targetRoll = lerp(carryRoll, buckleRoll + tremorMicroRoll, smoothstep(0.95, 1.35, t)) * (1 - state.fallAmount);

      // While horizontal during the dash, shift pivot forward so book center stays over running carriers;
      // as it lands and pitches upright, its bottom edge plants firmly on the ground at (BOOK_TARGET_X, bookGroundedY, BOOK_TARGET_Z)!
      const flatCenterOffset = lerp(0.92, 0.0, heaveEase);
      const bx = lerp(tmpPos.x, BOOK_TARGET_X, alignT) + Math.sin(carryYaw) * flatCenterOffset;
      const bz = lerp(tmpPos.z, BOOK_TARGET_Z, alignT) + Math.cos(carryYaw) * flatCenterOffset;

      const dashGroundY = getTerrainHeight(tmpPos.x, tmpPos.z);
      const dashBookY = dashGroundY + 0.42 + (hopL + hopR) * 0.55;
      const plantDrop = smoothstep(0.96, 1.22, t);
      const uprightBookY = lerp(dashBookY, bookGroundedY, plantDrop);
      const by = lerp(uprightBookY, fallenBookY, state.fallAmount);

      const finalBx = bookPosIncludesProp
        ? lerp(tmpPos.x, BOOK_TARGET_X + propTargets.book.dx, alignT) + Math.sin(carryYaw) * flatCenterOffset
        : bx + propCurrent.book.dx;
      const finalBz = bookPosIncludesProp
        ? lerp(tmpPos.z, BOOK_TARGET_Z + propTargets.book.dz, alignT) + Math.cos(carryYaw) * flatCenterOffset
        : bz + propCurrent.book.dz;
      const bookTerrainDeltaY = getTerrainHeight(finalBx, finalBz) - getTerrainHeight(bx, bz);
      const finalBy = by + bookTerrainDeltaY + propCurrent.book.dy;

      bookHolder.position.set(finalBx, finalBy, finalBz);
      baseBookEuler.set(targetPitch, carryYaw, targetRoll, 'YXZ');
      baseBookQuat.setFromEuler(baseBookEuler);
      propTransformToQuat(propCurrent.book, deltaBookQuat);
      bookHolder.quaternion.copy(deltaBookQuat).multiply(baseBookQuat);
      bookHolder.updateMatrixWorld(true);

      // 3. Update subtle 3D sweat beads popping off the tired grasshoppers' brows!
      const sweatActive = holdIntensity > 0.6;
      if (sweatActive) {
        carrierL.rigRoot.updateMatrixWorld(true);
        carrierR.rigRoot.updateMatrixWorld(true);

        carrierL.headPivot.group.getWorldPosition(tmpHeadWorld);
        tmpHeadWorld.y += 0.12;
        tmpOutDir.set(-bookRightX, 0, -bookRightZ);
        sweatL.update(dt, true, tmpHeadWorld, tmpOutDir);

        carrierR.headPivot.group.getWorldPosition(tmpHeadWorld);
        tmpHeadWorld.y += 0.12;
        tmpOutDir.set(bookRightX, 0, bookRightZ);
        sweatR.update(dt, true, tmpHeadWorld, tmpOutDir);
      } else {
        sweatL.update(dt, false, tmpHeadWorld, tmpOutDir);
        sweatR.update(dt, false, tmpHeadWorld, tmpOutDir);
      }

      // 3b. Act 5, Act 6 & Act 7 comic speech bubbles above the grasshoppers
      const isAct5Bubbles = state.mode === 'holding' && (state.openPhase === 'doorClosing' || state.openPhase === 'door');
      const isAct6Bubble =
        state.mode === 'holding' &&
        (state.openPhase === 'doorOpening' ||
          state.openPhase === 'doorOpen' ||
          state.openPhase === 'waitingImpact' ||
          state.openPhase === 'risingFromFallen');
      const isAct7Bubble =
        state.mode === 'holding' &&
        (state.openPhase === 'knockingDown' || state.openPhase === 'fallen') &&
        !state.rightSignActive && !idleCarrierTarget;
      if (isAct5Bubbles || isAct6Bubble || isAct7Bubble) {
        const popCurve = (u) => {
          if (u <= 0) return 0;
          if (u >= 1) return 1;
          return Math.sin(u * Math.PI * 0.72) / Math.sin(Math.PI * 0.72);
        };
        const uL = isAct5Bubbles
          ? (state.openPhase === 'door' ? 1 : Math.max(0, Math.min(1, (state.openElapsed - 1.62) / 0.28)))
          : 0;
        const uR = isAct5Bubbles
          ? (state.openPhase === 'door' ? 1 : Math.max(0, Math.min(1, (state.openElapsed - 1.74) / 0.28)))
          : isAct7Bubble
            ? (state.openPhase === 'fallen' ? 1 : Math.max(0, Math.min(1, (state.openElapsed - 0.16) / 0.24)))
            : (state.openPhase === 'doorOpen' || state.openPhase === 'waitingImpact' || state.openPhase === 'risingFromFallen'
              ? 1
              : Math.max(0, Math.min(1, (state.openElapsed - 1.48) / 0.26)));
        const sL = popCurve(uL);
        const sR = popCurve(uR);

        if (sL > 0.01 || sR > 0.01) {
          carrierL.rigRoot.updateMatrixWorld(true);
          carrierR.rigRoot.updateMatrixWorld(true);
        }

        if (sL > 0.01) {
          carrierL.headPivot.group.getWorldPosition(tmpHeadWorld);
          const pulseL = 1 + Math.sin(elapsed * 3.1) * 0.025;
          bubbleL.visible = true;
          bubbleL.position.set(
            tmpHeadWorld.x - 0.13 * scaleFactorL,
            tmpHeadWorld.y + (0.58 + Math.sin(elapsed * 2.5) * 0.018) * scaleFactorL,
            tmpHeadWorld.z + 0.04 * scaleFactorL
          );
          bubbleL.scale.set(0.43 * sL * pulseL * scaleFactorL, 0.376 * sL * pulseL * scaleFactorL, 1);
          bubbleMatL.rotation = Math.sin(elapsed * 1.9) * 0.075;
        } else {
          bubbleL.visible = false;
        }

        if (sR > 0.01) {
          carrierR.headPivot.group.getWorldPosition(tmpHeadWorld);
          bubbleR.visible = true;

          if (isAct6Bubble || isAct7Bubble) {
            const targetTex = isAct7Bubble ? vomitEmojiTexR : laughEmojiTexR;
            if (bubbleMatR.map !== targetTex) {
              bubbleMatR.map = targetTex;
            }
            // Playful comic jitter & squash-and-stretch shake for the Act 6 laughing / Act 7 vomiting emoji bubble
            const jitterX = Math.sin(elapsed * 34.0) * 0.011 + Math.cos(elapsed * 53.0) * 0.006;
            const jitterY = Math.cos(elapsed * 39.0) * 0.010 + Math.sin(elapsed * 61.0) * 0.005;
            const squashX = 1 + Math.sin(elapsed * 18.0) * 0.065;
            const squashY = 1 - Math.sin(elapsed * 18.0) * 0.055;
            const xOff = isAct7Bubble ? -0.02 : 0.08;
            bubbleR.position.set(
              tmpHeadWorld.x + (xOff + jitterX) * scaleFactorR,
              tmpHeadWorld.y + (0.58 + jitterY) * scaleFactorR,
              tmpHeadWorld.z + 0.04 * scaleFactorR
            );
            bubbleR.scale.set(0.44 * sR * squashX * scaleFactorR, 0.385 * sR * squashY * scaleFactorR, 1);
            bubbleMatR.rotation = Math.sin(elapsed * 22.0) * 0.13 + Math.cos(elapsed * 37.0) * 0.05;
          } else {
            const tangleIdx = Math.floor(elapsed * 7.5) % tangleFramesR.length;
            if (bubbleMatR.map !== tangleFramesR[tangleIdx]) {
              lastTangleFrameIdx = tangleIdx;
              bubbleMatR.map = tangleFramesR[tangleIdx];
            }
            const pulseR = 1 + Math.sin(elapsed * 3.1 + 1.4) * 0.025;
            bubbleR.position.set(
              tmpHeadWorld.x + 0.08 * scaleFactorR,
              tmpHeadWorld.y + (0.58 + Math.sin(elapsed * 2.5 + 1.4) * 0.018) * scaleFactorR,
              tmpHeadWorld.z + 0.04 * scaleFactorR
            );
            bubbleR.scale.set(0.43 * sR * pulseR * scaleFactorR, 0.376 * sR * pulseR * scaleFactorR, 1);
            bubbleMatR.rotation = Math.sin(elapsed * 1.9 + 1.4) * 0.075;
          }
        } else {
          bubbleR.visible = false;
        }
      } else {
        bubbleL.visible = false;
        bubbleR.visible = false;
      }

      // 4. Live meadow grass parting around both grasshoppers' feet (so trembling legs shine clearly!)
      const pushStrength = lerp(0.75, 0.92, holdIntensity) * smoothstep(0.06, 0.25, t);
      state.grassPushL.set(tmpPosL.x, tmpPosL.y, tmpPosL.z, pushStrength);
      state.grassPushR.set(tmpPosR.x, tmpPosR.y, tmpPosR.z, pushStrength);
      return;
    }

    // =========================================================================
    // EXITING TIMELINE (when user presses ArrowLeft / PageUp to return to Act 1)
    //   0.00s .. 0.34s : Lower the book back down onto shoulders
    //   0.26s .. 0.86s : Scurry swiftly back behind the Game Boy and hide cleanly
    // =========================================================================
    if (state.mode === 'exiting') {
      bubbleL.visible = false;
      bubbleR.visible = false;
      state.t += dt;
      const t = state.t;

      sweatL.update(dt, false, tmpHeadWorld, tmpOutDir);
      sweatR.update(dt, false, tmpHeadWorld, tmpOutDir);

      const lowerU = Math.min(1, t / 0.34);
      const lowerEase = easeInOutQuad(lowerU);
      const backU = Math.max(0, Math.min(1, (t - 0.24) / 0.64));
      const pathS = 1.0 - easeInOutQuad(backU);

      sampleCubicXZ(PATH_P0, PATH_P1, PATH_P2, PATH_P3, pathS, tmpPos, tmpTan);
      // Running back toward behind Game Boy -> flip tangent direction
      const retreatYaw = Math.atan2(-tmpTan.x, -tmpTan.z);
      const perpX = tmpTan.z;
      const perpZ = -tmpTan.x;
      const runBlend = smoothstep(0.16, 0.40, t);

      const exitW = 1 - runBlend;
      tmpPosL.set(
        lerp(bracePosL.x + propCurrent.carrierL.dx, tmpPos.x - perpX * 0.44, runBlend),
        0,
        lerp(bracePosL.z + propCurrent.carrierL.dz, tmpPos.z - perpZ * 0.44, runBlend)
      );
      tmpPosR.set(
        lerp(bracePosR.x + propCurrent.carrierR.dx, tmpPos.x + perpX * 0.44, runBlend),
        0,
        lerp(bracePosR.z + propCurrent.carrierR.dz, tmpPos.z + perpZ * 0.44, runBlend)
      );
      tmpPosL.y = getTerrainHeight(tmpPosL.x, tmpPosL.z);
      tmpPosR.y = getTerrainHeight(tmpPosR.x, tmpPosR.z);
      if (state.openPhase === 'fallen' && state.rightSignProgress > 0.01) {
        tmpPosR.y += 0.24 * smoothstep(0.35, 0.85, state.rightSignProgress);
      }

      const runPhase = t * 25.0;
      const hopL = Math.abs(Math.sin(runPhase)) * 0.06 * runBlend;
      const hopR = Math.abs(Math.sin(runPhase + 1.7)) * 0.06 * runBlend;

      carrierL.rigRoot.position.set(tmpPosL.x, tmpPosL.y - 0.015 + hopL + propCurrent.carrierL.dy * exitW, tmpPosL.z);
      carrierR.rigRoot.position.set(tmpPosR.x, tmpPosR.y - 0.015 + hopR + propCurrent.carrierR.dy * exitW, tmpPosR.z);
      baseQuatL.setFromAxisAngle(UP_AXIS, lerpAngle(braceYawL, retreatYaw, runBlend));
      propTransformToQuat(propCurrent.carrierL, deltaQuatL);
      deltaQuatL.slerp(IDENTITY_QUAT, runBlend);
      carrierL.rigRoot.quaternion.copy(deltaQuatL).multiply(baseQuatL);
      carrierL.rigRoot.scale.setScalar(carrierScale * lerp(1, propCurrent.carrierL.scale, exitW));

      baseQuatR.setFromAxisAngle(UP_AXIS, lerpAngle(braceYawR, retreatYaw, runBlend));
      propTransformToQuat(propCurrent.carrierR, deltaQuatR);
      deltaQuatR.slerp(IDENTITY_QUAT, runBlend);
      carrierR.rigRoot.quaternion.copy(deltaQuatR).multiply(baseQuatR);
      carrierR.rigRoot.scale.setScalar(carrierScale * lerp(1, propCurrent.carrierR.scale, exitW));

      poseCarrier(carrierL, {
        side: -1,
        elapsed,
        runBlend,
        crouchAmt: 0,
        heaveThrust: 0,
        settleSquash: 0,
        holdIntensity: 1 - runBlend,
        buckleAmt: 0,
        runPhase,
      });
      poseCarrier(carrierR, {
        side: 1,
        elapsed,
        runBlend,
        crouchAmt: 0,
        heaveThrust: 0,
        settleSquash: 0,
        holdIntensity: 1 - runBlend,
        buckleAmt: 0,
        runPhase,
      });

      const hideScale = lerp(1.0, 0.82, smoothstep(0.72, 0.88, t));
      bookHolder.scale.setScalar(hideScale * lerp(1, propCurrent.book.scale, exitW));

      const carryYaw = lerpAngle(BOOK_TARGET_YAW, retreatYaw, smoothstep(0.20, 0.55, t));
      const flatCenterOffset = lerp(0.0, 0.92, lowerEase);
      const bx = lerp(BOOK_TARGET_X + propCurrent.book.dx, tmpPos.x, runBlend) + Math.sin(carryYaw) * flatCenterOffset;
      const bz = lerp(BOOK_TARGET_Z + propCurrent.book.dz, tmpPos.z, runBlend) + Math.cos(carryYaw) * flatCenterOffset;
      const groundY = getTerrainHeight(tmpPos.x, tmpPos.z);
      const by = lerp(bookGroundedY + propCurrent.book.dy, groundY + 0.42 + (hopL + hopR) * 0.5, lowerEase);

      bookHolder.position.set(bx, by, bz);
      baseBookEuler.set(lerp(BOOK_REST_PITCH, -1.22, lowerEase), carryYaw, 0, 'YXZ');
      baseBookQuat.setFromEuler(baseBookEuler);
      propTransformToQuat(propCurrent.book, deltaBookQuat);
      deltaBookQuat.slerp(IDENTITY_QUAT, runBlend);
      bookHolder.quaternion.copy(deltaBookQuat).multiply(baseBookQuat);

      const pushFade = (1 - smoothstep(0.68, 0.88, t)) * 0.78;
      state.grassPushL.set(tmpPosL.x, tmpPosL.y, tmpPosL.z, pushFade);
      state.grassPushR.set(tmpPosR.x, tmpPosR.y, tmpPosR.z, pushFade);

      // Smoothly close front cover if exiting straight from Act 3 -> Act 1
      if (state.openAngle !== 0) {
        state.openAngle = damp(state.openAngle, 0, 12, dt);
        if (Math.abs(state.openAngle) < 0.01) state.openAngle = 0;
        frontCoverHinge.rotation.y = state.openAngle;
        gutterBridge.visible = false;
        for (const tp of turnPages) tp.visible = false;
      }

      if (t >= 0.90) {
        state.mode = 'hidden';
        state.openPhase = 'closed';
        state.openAngle = 0;
        frontCoverHinge.rotation.y = 0;
        bookParts.updateAct6Video(false, 0);
        root.visible = false;
        state.grassPushL.set(0, -999, 0, 0);
        state.grassPushR.set(0, -999, 0, 0);
      }
    }
    if (state.mode !== 'holding') {
      bookParts.updateAct6Video(false, 0);
    }
  }

  return {
    group: root,
    bookGroup: bookHolder,
    carrierLGroup: carrierL.rigRoot,
    carrierRGroup: carrierR.rigRoot,
    clonePlacard: sign.clonePlacard,
    grassPushL: state.grassPushL,
    grassPushR: state.grassPushR,
    setMode,
    setProps,
    getProps: () => ({
      book: { ...propTargets.book },
      carrierL: { ...propTargets.carrierL },
      carrierR: { ...propTargets.carrierR },
    }),
    setTargetAct,
    activate,
    deactivate,
    triggerStrainJolt,
    triggerImpactKnockdown,
    getPageAnchorWorld,
    getFallAmount: () => state.fallAmount,
    isFallen: () => state.mode === 'holding' && state.openPhase === 'fallen',
    isActive: () => state.mode === 'entering' || state.mode === 'holding',
    isOpen: () => state.mode === 'holding' && (state.openPhase === 'open' || state.openPhase === 'doorOpen' || state.openPhase === 'fallen' || (state.openPhase === 'opening' && state.openElapsed >= 1.26) || (state.openPhase === 'doorOpening' && state.openElapsed >= 1.34)),
    playAct6Video: bookParts.playAct6Video,
    resetAct6Video: bookParts.resetAct6Video,
    isAct6VideoPlaying: bookParts.isAct6VideoPlaying,
    update,
  };
}
