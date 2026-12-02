import * as THREE from 'three';
import { createGrasshopperRig } from './grasshopper.js';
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
  for (const by of [OVERHANG + 0.008, BOOK_H - OVERHANG - 0.008]) {
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.set(-BOOK_W * 0.5 + 0.025, by, 0);
    root.add(band);
  }

  let lastPageAnimTime = -1;
  const updateLeftPageAnimation = (elapsed) => {
    if (!leftInnerPageTex.userData?.updateIllustration) return;
    if (lastPageAnimTime < 0 || elapsed - lastPageAnimTime >= 1 / 24) {
      lastPageAnimTime = elapsed;
      leftInnerPageTex.userData.updateIllustration(elapsed);
    }
  };

  return { root, frontCoverHinge, turnPages, gutterBridge, updateLeftPageAnimation };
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
  bookHolder.add(book);
  root.add(bookHolder);

  // Two worker grasshoppers (~0.85x of hero player scale) propping the grounded book from behind
  const carrierScale = heroWorldScale * 0.85;
  const carrierL = createGrasshopperRig(grasshopperAssets, 'CarrierL');
  const carrierR = createGrasshopperRig(grasshopperAssets, 'CarrierR');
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

  // Measure canonical ground foot offsets on carrierL for both running and bracing stances
  carrierL.stancePivot.position.set(0, 0, 0);
  applyStaticPose(carrierL, 'run');
  carrierL.rigRoot.updateMatrixWorld(true);
  const runBox = new THREE.Box3().setFromObject(carrierL.stancePivot);
  const runFootLift = -runBox.min.y / carrierScale;

  applyStaticPose(carrierL, 'brace');
  carrierL.rigRoot.updateMatrixWorld(true);
  const braceBox = new THREE.Box3().setFromObject(carrierL.stancePivot);
  const braceFootLift = -braceBox.min.y / carrierScale;

  // Sweat bead pools in world-space (attached to Act 2 root)
  const sweatL = createSweatBeadPool(root, 2, 0.4);
  const sweatR = createSweatBeadPool(root, 2, 1.35);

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

  // The book itself rests ON THE GROUND (slightly nestled into the meadow turf, leaning back onto their hands!)
  const bookGroundY = getTerrainHeight(BOOK_TARGET_X, BOOK_TARGET_Z);
  const bookGroundedY = bookGroundY - 0.03;

  // Animation state machine
  // modes: 'hidden' | 'entering' | 'holding' | 'exiting'
  // openPhase: 'closed' | 'opening' | 'open' | 'closing'
  const state = {
    mode: 'hidden',
    targetAct: 1,
    t: 0,
    holdTime: 0,
    glanceFired: false,
    // Act 3 book-opening sub-state (drives frontCoverHinge, turnPages, and CarrierL)
    openPhase: 'closed',
    openElapsed: 0,
    openAngle: 0,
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

  // Scratch vectors to avoid per-frame allocations
  const tmpPos = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  const tmpPosL = new THREE.Vector3();
  const tmpPosR = new THREE.Vector3();
  const tmpHeadWorld = new THREE.Vector3();
  const tmpOutDir = new THREE.Vector3();
  const tmpArcTarget = new THREE.Vector3();

  function setTargetAct(actNum) {
    const next = actNum >= 3 ? 3 : actNum === 2 ? 2 : 1;
    state.targetAct = next;

    if (next === 1) {
      if (state.mode === 'hidden' || state.mode === 'exiting') return;
      state.mode = 'exiting';
      state.t = 0;
      if (state.openPhase === 'opening' || state.openPhase === 'open') {
        state.openPhase = 'closing';
        state.openElapsed = 0;
      }
      return;
    }

    if (next === 2) {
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
      }
      return;
    }

    // next === 3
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
    } else if (state.mode === 'holding' && (state.openPhase === 'closed' || state.openPhase === 'closing')) {
      state.openPhase = 'opening';
      state.openElapsed = 0;
    }
  }

  function activate() {
    setTargetAct(2);
  }

  function deactivate() {
    setTargetAct(1);
  }

  function triggerStrainJolt() {
    if (state.mode !== 'holding') return;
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
    const pant = Math.sin(elapsed * pantRate + phaseOff);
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

  function update(dt, elapsed) {
    if (state.mode === 'hidden') {
      state.grassPushL.set(0, -999, 0, 0);
      state.grassPushR.set(0, -999, 0, 0);
      return;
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
        if (state.targetAct === 3 && state.openPhase === 'closed') {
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

      // 1. Compute sprint path progress (Act 2 entry)
      const dashU = Math.min(1, t / DASH_DUR);
      const pathS = easeOutCubic(dashU);
      sampleCubicXZ(PATH_P0, PATH_P1, PATH_P2, PATH_P3, pathS, tmpPos, tmpTan);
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
      const runBlendR = 1.0 - smoothstep(0.90, 1.18, t);

      tmpPosL.set(lerp(dashPosLx, bracePosL.x, alignT), 0, lerp(dashPosLz, bracePosL.z, alignT));
      tmpPosR.set(lerp(dashPosRx, bracePosR.x, alignT), 0, lerp(dashPosRz, bracePosR.z, alignT));
      let yawL = lerpAngle(travelYaw, braceYawL, alignT);
      const yawR = lerpAngle(travelYaw, braceYawR, alignT);

      let runPhaseL = t * 24.0;
      const runPhaseR = t * 24.0;
      let holdIntensityL = smoothstep(1.50, 1.90, t);
      const holdIntensityR = smoothstep(1.50, 1.90, t);
      let extraStrainR = 0;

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
          state.openPhase = 'open';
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
      } else if (state.openPhase === 'closing') {
        state.openElapsed += dt;
        const ct = state.openElapsed;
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
      if (openProgress > 0.08) {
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

      tmpPosL.y = getTerrainHeight(tmpPosL.x, tmpPosL.z);
      tmpPosR.y = getTerrainHeight(tmpPosR.x, tmpPosR.z);

      // Bouncy scurry hops during sprints / cover scamper
      const hopL = Math.abs(Math.sin(runPhaseL)) * 0.055 * runBlendL;
      const hopR = Math.abs(Math.sin(runPhaseR + 1.7)) * 0.065 * runBlendR;

      carrierL.rigRoot.position.set(tmpPosL.x, tmpPosL.y - 0.015 + hopL, tmpPosL.z);
      carrierR.rigRoot.position.set(tmpPosR.x, tmpPosR.y - 0.015 + hopR, tmpPosR.z);
      carrierL.rigRoot.rotation.y = yawL;
      carrierR.rigRoot.rotation.y = yawR;

      // Anticipation crouch before push-up + push-up thrust + lean-back settle compression
      const crouchAmt = smoothstep(0.98, 1.16, t) * (1 - smoothstep(1.18, 1.36, t));
      const heaveU = Math.max(0, Math.min(1, (t - HEAVE_START) / (HEAVE_END - HEAVE_START)));
      const heaveEase = easeOutCubic(heaveU);
      const heaveThrust = Math.sin(heaveU * Math.PI);
      const settleU = Math.max(0, Math.min(1, (t - 1.54) / 0.34));
      const settleSquash = Math.sin(settleU * Math.PI) * (1 - settleU * 0.4);
      const holdIntensity = holdIntensityR;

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
        buckleAmt: Math.min(1, buckleCurveR + extraStrainR),
        runPhase: runPhaseR,
      });

      // 2. Book Grounding & Rear-Propped Upright Kinematics
      // Smoothly emerge from behind the Game Boy (tiny scale-in hidden behind shell in first 0.14s)
      const emergeScale = lerp(0.84, 1.0, smoothstep(0.0, 0.16, t));
      bookHolder.scale.setScalar(emergeScale);

      // While running, the book rides tilted back (-1.22 rad so front cover tilts upward-forward).
      // On arrival, its bottom edge plants solidly onto the ground, and the two grasshoppers push it
      // upright from behind so it leans slightly back (BOOK_REST_PITCH = -0.14 rad) onto their hands!
      const overshoot =
        heaveU > 0.65 && t < 1.72
          ? Math.sin(((t - (HEAVE_START + (HEAVE_END - HEAVE_START) * 0.65)) / 0.42) * Math.PI) * 0.055 * Math.exp(-Math.max(0, t - 1.42) * 4.5)
          : 0;

      // Sympathetic micro-tremor & backward lean wobble when closed (Act 2),
      // smoothly damped to 0 when the book opens (Act 3) so slide text on the open pages never shakes!
      const bookShakeScale = 1.0 - smoothstep(0.05, 0.35, openProgress);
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
      // (disabled once open so the double-page spread stays rock-steady for reading text!)
      const buckleLeanBack = (-(buckleCurveL + buckleCurveR) * 0.048 - settleSquash * 0.025) * bookShakeScale;
      const buckleRoll = (buckleCurveL - buckleCurveR) * 0.026 * bookShakeScale;

      const targetPitch =
        lerp(-1.22, BOOK_REST_PITCH, heaveEase) +
        overshoot +
        buckleLeanBack +
        tremorMicroPitch;
      const carryYaw = lerpAngle(travelYaw + 0.18, BOOK_TARGET_YAW, smoothstep(0.32, 0.96, t));
      const carryRoll = Math.sin(runPhaseR) * 0.04 * runBlendR;
      const targetRoll = lerp(carryRoll, buckleRoll + tremorMicroRoll, smoothstep(0.95, 1.35, t));

      // While horizontal during the dash, shift pivot forward so book center stays over running carriers;
      // as it lands and pitches upright, its bottom edge plants firmly on the ground at (BOOK_TARGET_X, bookGroundedY, BOOK_TARGET_Z)!
      const flatCenterOffset = lerp(0.92, 0.0, heaveEase);
      const bx = lerp(tmpPos.x, BOOK_TARGET_X, alignT) + Math.sin(carryYaw) * flatCenterOffset;
      const bz = lerp(tmpPos.z, BOOK_TARGET_Z, alignT) + Math.cos(carryYaw) * flatCenterOffset;

      const dashGroundY = getTerrainHeight(tmpPos.x, tmpPos.z);
      const dashBookY = dashGroundY + 0.42 + (hopL + hopR) * 0.55;
      const plantDrop = smoothstep(0.96, 1.22, t);
      const by = lerp(dashBookY, bookGroundedY, plantDrop);

      bookHolder.position.set(bx, by, bz);
      bookHolder.rotation.order = 'YXZ';
      bookHolder.rotation.set(targetPitch, carryYaw, targetRoll);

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

      tmpPosL.set(
        lerp(bracePosL.x, tmpPos.x - perpX * 0.44, runBlend),
        0,
        lerp(bracePosL.z, tmpPos.z - perpZ * 0.44, runBlend)
      );
      tmpPosR.set(
        lerp(bracePosR.x, tmpPos.x + perpX * 0.44, runBlend),
        0,
        lerp(bracePosR.z, tmpPos.z + perpZ * 0.44, runBlend)
      );
      tmpPosL.y = getTerrainHeight(tmpPosL.x, tmpPosL.z);
      tmpPosR.y = getTerrainHeight(tmpPosR.x, tmpPosR.z);

      const runPhase = t * 25.0;
      const hopL = Math.abs(Math.sin(runPhase)) * 0.06 * runBlend;
      const hopR = Math.abs(Math.sin(runPhase + 1.7)) * 0.06 * runBlend;

      carrierL.rigRoot.position.set(tmpPosL.x, tmpPosL.y - 0.015 + hopL, tmpPosL.z);
      carrierR.rigRoot.position.set(tmpPosR.x, tmpPosR.y - 0.015 + hopR, tmpPosR.z);
      carrierL.rigRoot.rotation.y = lerpAngle(braceYawL, retreatYaw, runBlend);
      carrierR.rigRoot.rotation.y = lerpAngle(braceYawR, retreatYaw, runBlend);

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
      bookHolder.scale.setScalar(hideScale);

      const carryYaw = lerpAngle(BOOK_TARGET_YAW, retreatYaw, smoothstep(0.20, 0.55, t));
      const flatCenterOffset = lerp(0.0, 0.92, lowerEase);
      const bx = lerp(BOOK_TARGET_X, tmpPos.x, runBlend) + Math.sin(carryYaw) * flatCenterOffset;
      const bz = lerp(BOOK_TARGET_Z, tmpPos.z, runBlend) + Math.cos(carryYaw) * flatCenterOffset;
      const groundY = getTerrainHeight(tmpPos.x, tmpPos.z);
      const by = lerp(bookGroundedY, groundY + 0.42 + (hopL + hopR) * 0.5, lowerEase);

      bookHolder.position.set(bx, by, bz);
      bookHolder.rotation.order = 'YXZ';
      bookHolder.rotation.set(lerp(BOOK_REST_PITCH, -1.22, lowerEase), carryYaw, 0);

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
        root.visible = false;
        state.grassPushL.set(0, -999, 0, 0);
        state.grassPushR.set(0, -999, 0, 0);
      }
    }
  }

  return {
    group: root,
    bookGroup: bookHolder,
    grassPushL: state.grassPushL,
    grassPushR: state.grassPushR,
    setTargetAct,
    activate,
    deactivate,
    triggerStrainJolt,
    isActive: () => state.mode === 'entering' || state.mode === 'holding',
    update,
  };
}
