import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { visibilityCheckedRaycast } from './prop-transforms.js';
import { createRng } from './utils.js';

const BOARD_WIDTH = 0.226;
const BOARD_HEIGHT = 0.158;
export const SIGNAL_LOSS_SECONDS = 0.3;

function createPaintedFace() {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 672;
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const paper = ctx.createLinearGradient(0, 0, width, height);
  paper.addColorStop(0, '#f6e3bc');
  paper.addColorStop(0.55, '#eed3a0');
  paper.addColorStop(1, '#deb781');

  // Leave the cut edge of the cardboard visible around the painted face.
  ctx.fillStyle = '#b7824d';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.moveTo(18, 22);
  ctx.lineTo(width - 37, 14);
  ctx.lineTo(width - 13, 38);
  ctx.lineTo(width - 19, height - 31);
  ctx.lineTo(width - 44, height - 13);
  ctx.lineTo(28, height - 20);
  ctx.lineTo(14, height - 46);
  ctx.closePath();
  ctx.fill();

  const brickRed = '#a03524';
  const cocoaInk = '#392019';
  const lines = [
    { text: 'No', size: 230, baseline: 243, tilt: -0.048, color: brickRed },
    { text: 'Chocolate Coated', size: 111, baseline: 387, tilt: 0.014, color: cocoaInk },
    { text: 'Broccoli!', size: 172, baseline: 565, tilt: -0.026, color: cocoaInk },
  ];
  ctx.textAlign = 'center';
  for (const { text, size, baseline, tilt, color } of lines) {
    ctx.save();
    ctx.translate(width * 0.5, baseline);
    ctx.rotate(tilt);
    ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0, width - 108);
    ctx.restore();
  }

  // The taper and worn grain read as dry brush marks at close range.
  ctx.fillStyle = brickRed;
  ctx.beginPath();
  ctx.moveTo(292, 261);
  ctx.quadraticCurveTo(429, 246, 646, 253);
  ctx.lineTo(654, 262);
  ctx.quadraticCurveTo(454, 264, 284, 277);
  ctx.closePath();
  ctx.fill();

  const random = createRng(714);
  for (let i = 0; i < 3200; i++) {
    ctx.fillStyle = random() < 0.62 ? 'rgba(255, 237, 202, 0.21)' : 'rgba(96, 53, 28, 0.13)';
    ctx.fillRect(random() * width, random() * height, 1 + random() * 5, 1 + random() * 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createTitledFrame(image, { title, pixelArt, background, accent, ink }) {
  const canvas = document.createElement('canvas');
  const scale = pixelArt ? 2 : 1;
  canvas.width = image.width * scale;
  const titleHeight = Math.round(canvas.width * (pixelArt ? 0.132 : 0.098));
  canvas.height = image.height * scale + titleHeight;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, titleHeight);
  ctx.fillStyle = accent;
  ctx.fillRect(0, titleHeight - 4, canvas.width, 4);
  const font = pixelArt ? 'Consolas, "Courier New", monospace' : '"Segoe UI", Arial, sans-serif';
  ctx.fillStyle = ink;
  ctx.font = `bold ${Math.round(titleHeight * (pixelArt ? 0.76 : 0.68))}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, canvas.width * 0.5, titleHeight * 0.485);
  ctx.imageSmoothingEnabled = !pixelArt;
  ctx.drawImage(image, 0, titleHeight, canvas.width, image.height * scale);
  return new THREE.CanvasTexture(canvas);
}

export function createDisplayFace(screenshot, {
  width,
  height,
  curved = false,
  imageAspect = screenshot.image.width / screenshot.image.height,
  verticalMargin = 0,
  clipInset = new THREE.Vector2(),
}) {
  screenshot.colorSpace = THREE.SRGBColorSpace;
  screenshot.magFilter = curved ? THREE.NearestFilter : THREE.LinearFilter;
  const screenSize = new THREE.Vector2(curved ? 0.96 : 1, curved ? 0.94 : 1);
  const screenAspect = width * screenSize.x / (height * screenSize.y * (1 - 2 * verticalMargin));
  const aspectRatio = imageAspect / screenAspect;
  const uvScale = new THREE.Vector2(Math.max(1, 1 / aspectRatio), Math.max(1, aspectRatio));
  return new THREE.ShaderMaterial({
    uniforms: {
      uScreenshot: { value: screenshot },
      uVerticalMargin: { value: verticalMargin },
      uClipInset: { value: clipInset },
      uVideo: { value: screenshot.isVideoTexture === true },
      uShowPicture: { value: true },
      uScreenSize: { value: screenSize },
      uImageScale: { value: uvScale.multiplyScalar(curved ? 0.54 : 0.5) },
      uCurved: { value: curved },
      uElapsed: { value: 0 },
      uSignalAge: { value: 1 },
      uSignalLoss: { value: SIGNAL_LOSS_SECONDS },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uScreenshot;
      uniform vec2 uScreenSize, uImageScale, uClipInset;
      uniform bool uCurved, uVideo, uShowPicture;
      uniform float uElapsed, uSignalAge, uSignalLoss, uVerticalMargin;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        if (any(lessThan(min(vUv, 1.0 - vUv), uClipInset))) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        float pictureHeight = 1.0 - 2.0 * uVerticalMargin;
        vec2 pictureUv = vec2(vUv.x, (vUv.y - uVerticalMargin) / pictureHeight);
        vec2 tube = (pictureUv * 2.0 - 1.0) / uScreenSize;
        vec2 raster = uCurved ? tube * (1.0 + 0.044 * dot(tube, tube)) : tube;
        vec2 uv = raster * uImageScale + 0.5;
        vec2 overscan = min(uv, 1.0 - uv);
        float inside = smoothstep(0.0, 0.005, min(overscan.x, overscan.y));

        float field = floor(uElapsed * 43.0);
        float row = floor(uv.y * 142.0);
        float grain = hash(floor(uv * vec2(252.0, 160.0)) + field * vec2(2.17, 1.39));
        float tracking = 1.0 - smoothstep(0.02, 0.086, abs(uv.y - fract(uElapsed * 0.53)));
        float lockIn = 1.0 - smoothstep(uSignalLoss, uSignalLoss + 0.25, uSignalAge);
        vec3 picture;
        if (uSignalAge < uSignalLoss) {
          float snow = pow(grain, 1.55) * (0.85 + 0.42 * tracking);
          snow += 0.12 * hash(vec2(row, field));
          picture = vec3(0.92, 0.98, 1.0) * snow;
        } else if (uCurved) {
          float tear = hash(vec2(row, field)) - 0.5;
          vec2 signal = uv + vec2(tear * (0.002 + 0.032 * lockIn) * tracking, 0.0);
          vec2 bleed = vec2(0.002 + 0.008 * lockIn, 0.0);
          picture = vec3(
            texture2D(uScreenshot, signal + bleed).r,
            texture2D(uScreenshot, signal).g,
            texture2D(uScreenshot, signal - bleed).b
          );
          picture = mix(vec3(0.033, 0.036, 0.040), picture * 1.44, inside);
          picture += (grain * 0.018 * lockIn + 0.014) * tracking;
        } else {
          picture = uVideo ? vec3(0.0) : vec3(0.012, 0.017, 0.023);
          if (uShowPicture) {
            vec4 sampleColor = texture2D(uScreenshot, uv);
            if (uVideo) sampleColor = sRGBTransferEOTF(sampleColor);
            picture = mix(picture, sampleColor.rgb * 1.16, inside);
          }
          if (!uVideo) {
            float reflection = 0.036 * smoothstep(0.69, 0.73, vUv.y + vUv.x * 0.27);
            picture += vec3(0.78, 0.91, 1.0) * reflection * vUv.y;
          }
        }

        if (uCurved) {
          float rim = length(max(abs(tube) - 0.88, 0.0));
          float face = 1.0 - smoothstep(0.109, 0.121, rim);
          float line = uv.y * 162.0;
          float scan = 0.90 + 0.10 * cos(line * 6.2831853) * (1.0 - smoothstep(0.22, 0.9, fwidth(line)));
          float falloff = 1.0 - 0.21 * clamp(dot(tube, tube) * 0.64, 0.0, 1.0);
          vec3 bezel = vec3(0.060, 0.052, 0.035) * (0.7 + 0.3 * vUv.y);
          picture = mix(bezel, picture * scan * falloff, face);
        }
        gl_FragColor = vec4(picture, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

function roundedPanel(width, height, radius) {
  const x = width / 2;
  const y = height / 2;
  const outline = new THREE.Shape();
  outline.moveTo(-x + radius, -y);
  outline.lineTo(x - radius, -y);
  outline.quadraticCurveTo(x, -y, x, -y + radius);
  outline.lineTo(x, y - radius);
  outline.quadraticCurveTo(x, y, x - radius, y);
  outline.lineTo(-x + radius, y);
  outline.quadraticCurveTo(-x, y, -x, y - radius);
  outline.lineTo(-x, -y + radius);
  outline.quadraticCurveTo(-x, -y, -x + radius, -y);
  return outline;
}

function createTabletPlacard(screenshot) {
  const width = 0.169;
  const height = 0.157;
  const screenWidth = width - 0.010;
  const screenHeight = height - 0.010;
  const panel = new THREE.Group();
  panel.name = 'LingoLegendPlacard';
  // The flat panel mounts on the same wooden handle as the CRT placard.
  panel.position.set(0.036, 0.124, 0.009);
  panel.visible = false;

  const shell = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedPanel(width, height, 0.013), {
      depth: 0.004, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 2,
    }),
    new THREE.MeshStandardMaterial({ color: '#a2afba', metalness: 0.63, roughness: 0.28 }),
  );
  shell.position.z = -0.003;
  shell.castShadow = true;

  const bezel = new THREE.Mesh(
    new THREE.ShapeGeometry(roundedPanel(width - 0.001, height - 0.001, 0.013)),
    new THREE.MeshStandardMaterial({ color: '#1a222d', roughness: 0.42 }),
  );
  bezel.position.z = 0.0024;

  const geometry = new THREE.ShapeGeometry(roundedPanel(screenWidth, screenHeight, 0.009));
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / screenWidth + 0.5, position.getY(i) / screenHeight + 0.5);
  }
  const display = createDisplayFace(screenshot, { width: screenWidth, height: screenHeight });
  const glass = new THREE.Mesh(geometry, display);
  glass.name = 'LingoLegendScreen';
  glass.position.z = 0.0028;

  const cameraDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.0011, 12),
    new THREE.MeshStandardMaterial({ color: '#56677a', metalness: 0.45, roughness: 0.22 }),
  );
  cameraDot.position.set(0, height / 2 - 0.0025, 0.0028);
  panel.add(shell, bezel, glass, cameraDot);
  return { panel, display };
}

function createIphoneDisplayFace(tex1, tex2, { width, height }) {
  for (const tex of [tex1, tex2]) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
  }
  const screenAspect = width / height;
  const aspect1 = tex1.image.width / tex1.image.height / screenAspect;
  const aspect2 = tex2.image.width / tex2.image.height / screenAspect;
  const uvScale1 = new THREE.Vector2(Math.min(1, 1 / aspect1), Math.min(1, aspect1)).multiplyScalar(0.5);
  const uvScale2 = new THREE.Vector2(Math.min(1, 1 / aspect2), Math.min(1, aspect2)).multiplyScalar(0.5);

  return new THREE.ShaderMaterial({
    uniforms: {
      uTex1: { value: tex1 },
      uTex2: { value: tex2 },
      uScale1: { value: uvScale1 },
      uScale2: { value: uvScale2 },
      uSlide: { value: 0 },
      uElapsed: { value: 0 },
      uSignalAge: { value: 1 },
      uSignalLoss: { value: SIGNAL_LOSS_SECONDS },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex1, uTex2;
      uniform vec2 uScale1, uScale2;
      uniform float uSlide, uElapsed, uSignalAge, uSignalLoss;
      varying vec2 vUv;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      vec3 sampleFitted(sampler2D tex, vec2 scale, vec2 p) {
        vec2 centered = (p * 2.0 - 1.0) * scale + 0.5;
        vec2 clamped = clamp(centered, 0.0, 1.0);
        vec2 edge = min(centered, 1.0 - centered);
        float inside = smoothstep(0.0, 0.004, min(edge.x, edge.y));
        return mix(vec3(0.04, 0.04, 0.05), texture2D(tex, clamped).rgb * 1.12, inside);
      }

      void main() {
        float field = floor(uElapsed * 43.0);
        float row = floor(vUv.y * 142.0);
        float grain = hash(floor(vUv * vec2(220.0, 320.0)) + field * vec2(2.17, 1.39));
        float tracking = 1.0 - smoothstep(0.02, 0.086, abs(vUv.y - fract(uElapsed * 0.53)));

        vec3 picture;
        if (uSignalAge < uSignalLoss) {
          float snow = pow(grain, 1.55) * (0.85 + 0.42 * tracking);
          snow += 0.12 * hash(vec2(row, field));
          picture = vec3(0.92, 0.98, 1.0) * snow;
        } else {
          // uSlide = 0 -> image 1; uSlide = 1 -> image 2 (image 1 slides down, image 2 enters from top)
          float y1 = vUv.y + uSlide;
          float y2 = vUv.y + uSlide - 1.0;
          if (y1 <= 1.0) {
            picture = sampleFitted(uTex1, uScale1, vec2(vUv.x, y1));
          } else {
            picture = sampleFitted(uTex2, uScale2, vec2(vUv.x, y2));
          }
          float reflection = 0.038 * smoothstep(0.68, 0.74, vUv.y + vUv.x * 0.25);
          picture += vec3(0.82, 0.92, 1.0) * reflection * vUv.y;
        }

        gl_FragColor = vec4(picture, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

function createIphonePlacard(tex1, tex2) {
  const width = 0.094;
  const height = 0.190;
  const screenWidth = width - 0.008;
  const screenHeight = height - 0.008;
  const panel = new THREE.Group();
  panel.name = 'IphonePlacard';
  panel.position.set(0.036, 0.128, 0.009);
  panel.visible = false;

  const frameMat = new THREE.MeshStandardMaterial({ color: '#9aa4b0', metalness: 0.72, roughness: 0.24 });
  const shell = new THREE.Mesh(
    new THREE.ExtrudeGeometry(roundedPanel(width, height, 0.016), {
      depth: 0.006, bevelSize: 0.0014, bevelThickness: 0.0014, bevelSegments: 3,
    }),
    frameMat,
  );
  shell.position.z = -0.004;
  shell.castShadow = true;

  // Side power & volume buttons for unmistakable iPhone silhouette
  const sideBtnGeo = new THREE.BoxGeometry(0.0022, 0.018, 0.003);
  const powerBtn = new THREE.Mesh(sideBtnGeo, frameMat);
  powerBtn.position.set(width * 0.5 + 0.0015, 0.028, -0.001);
  const volUpBtn = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.013, 0.003), frameMat);
  volUpBtn.position.set(-width * 0.5 - 0.0015, 0.038, -0.001);
  const volDnBtn = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.013, 0.003), frameMat);
  volDnBtn.position.set(-width * 0.5 - 0.0015, 0.020, -0.001);

  const bezel = new THREE.Mesh(
    new THREE.ShapeGeometry(roundedPanel(width - 0.0015, height - 0.0015, 0.0155)),
    new THREE.MeshStandardMaterial({ color: '#0f1318', roughness: 0.36 }),
  );
  bezel.position.z = 0.0035;

  const geometry = new THREE.ShapeGeometry(roundedPanel(screenWidth, screenHeight, 0.0125));
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / screenWidth + 0.5, position.getY(i) / screenHeight + 0.5);
  }
  const display = createIphoneDisplayFace(tex1, tex2, { width: screenWidth, height: screenHeight });
  const glass = new THREE.Mesh(geometry, display);
  glass.name = 'IphoneScreen';
  glass.position.z = 0.0039;

  // Dynamic Island pill + front lens
  const island = new THREE.Mesh(
    new THREE.ShapeGeometry(roundedPanel(0.027, 0.0065, 0.0032)),
    new THREE.MeshBasicMaterial({ color: '#06070a' }),
  );
  island.position.set(0, height * 0.5 - 0.010, 0.0042);

  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.0016, 12),
    new THREE.MeshStandardMaterial({ color: '#1b2d4a', metalness: 0.7, roughness: 0.15 }),
  );
  lens.position.set(0.0075, height * 0.5 - 0.010, 0.0044);

  // Bottom home indicator bar
  const homeBar = new THREE.Mesh(
    new THREE.ShapeGeometry(roundedPanel(0.032, 0.0022, 0.0011)),
    new THREE.MeshBasicMaterial({ color: '#f2f4f8' }),
  );
  homeBar.position.set(0, -height * 0.5 + 0.0072, 0.0042);

  panel.add(shell, powerBtn, volUpBtn, volDnBtn, bezel, glass, island, lens, homeBar);
  return { panel, display };
}

export async function createProtestSign() {
  const sign = new THREE.Group();
  sign.name = 'Act7ProtestSign';
  sign.visible = false;

  const map = createPaintedFace();
  const face = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.93,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.18,
  });
  const cardboard = new THREE.MeshStandardMaterial({ color: '#a46f43', roughness: 0.95 });
  const board = new THREE.Mesh(
    new RoundedBoxGeometry(BOARD_WIDTH, BOARD_HEIGHT, 0.009, 2, 0.003),
    [cardboard, cardboard, cardboard, cardboard, face, cardboard],
  );
  board.name = 'ProtestSignBoard';
  board.position.set(0.039, 0.162, 0.009);
  board.castShadow = true;

  const handle = new THREE.Mesh(
    new RoundedBoxGeometry(0.012, 0.154, 0.012, 2, 0.0025),
    new THREE.MeshStandardMaterial({ color: '#a87545', roughness: 0.86 }),
  );
  handle.name = 'ProtestSignHandle';
  handle.position.y = 0.059;
  handle.castShadow = true;

  // Preload all local screenshots so any act can render on the first frame of a jump.
  const mathUrl = new URL('../assets/protest-sign/math-blaster.png', import.meta.url);
  const lingoUrl = new URL('../assets/protest-sign/lingo-legend.png', import.meta.url);
  const pdd1Url = new URL('../assets/protest-sign/pdd-1.jpg', import.meta.url);
  const pdd2Url = new URL('../assets/protest-sign/pdd-2.jpg', import.meta.url);
  const imgLoader = new THREE.ImageLoader();
  const [math, lingo, pdd1, pdd2] = await Promise.allSettled([
    imgLoader.loadAsync(mathUrl.href),
    imgLoader.loadAsync(lingoUrl.href),
    imgLoader.loadAsync(pdd1Url.href),
    imgLoader.loadAsync(pdd2Url.href),
  ]);
  const mathFrame = math.status === 'fulfilled' ? createTitledFrame(math.value, {
    title: 'Math Blaster!', pixelArt: true, background: '#302d42', accent: '#988cce', ink: '#fff1b8',
  }) : null;
  const lingoFrame = lingo.status === 'fulfilled' ? createTitledFrame(lingo.value, {
    title: 'Lingo Legend', pixelArt: false, background: '#1e293b', accent: '#89c0a6', ink: '#f5f5ee',
  }) : null;
  const crt = mathFrame
    ? createDisplayFace(mathFrame, { width: BOARD_WIDTH, height: BOARD_HEIGHT, curved: true })
    : null;
  const modern = lingoFrame ? createTabletPlacard(lingoFrame) : null;
  const iphone = (pdd1.status === 'fulfilled' && pdd2.status === 'fulfilled')
    ? createIphonePlacard(new THREE.Texture(pdd1.value), new THREE.Texture(pdd2.value))
    : null;
  if (iphone) {
    iphone.display.uniforms.uTex1.value.needsUpdate = true;
    iphone.display.uniforms.uTex2.value.needsUpdate = true;
  }
  if (math.status === 'rejected') console.warn('Could not load the Math Blaster screenshot:', math.reason);
  if (lingo.status === 'rejected') console.warn('Could not load the Lingo Legend screenshot:', lingo.reason);
  if (pdd1.status === 'rejected') console.warn('Could not load pdd-1.jpg:', pdd1.reason);
  if (pdd2.status === 'rejected') console.warn('Could not load pdd-2.jpg:', pdd2.reason);

  sign.add(board, handle);
  if (modern) sign.add(modern.panel);
  if (iphone) sign.add(iphone.panel);
  sign.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    // Hidden props never catch raycasts, while visible signs select their parent carrier group.
    mesh.raycast = visibilityCheckedRaycast;
  });

  const displays = { mathBlaster: crt, lingoLegend: modern?.display, iphone: iphone?.display };
  let visibleMode = 'painted';
  let targetMode = 'painted';
  let signalStartedAt = null;
  let signalAge = 1;
  let iphoneLoopStartedAt = null;
  function showFace(mode) {
    visibleMode = mode;
    const showTablet = mode === 'lingoLegend';
    const showIphone = mode === 'iphone';
    if (modern) modern.panel.visible = showTablet;
    if (iphone) iphone.panel.visible = showIphone;
    board.visible = !showTablet && !showIphone;
    board.material[4] = mode === 'mathBlaster' ? crt : face;
    if (showIphone) iphoneLoopStartedAt = performance.now();
  }

  function setFace(mode, { instant = false } = {}) {
    const nextMode = displays[mode] ? mode : 'painted';
    // Adjacent acts can share a display. Stepping continues its animation, while jumping resets it.
    if (!instant && nextMode === targetMode) return;
    targetMode = nextMode;
    signalStartedAt = null;
    signalAge = instant || targetMode === 'painted' ? 1 : 0;
    if (signalAge === 1 || visibleMode === 'painted') showFace(targetMode);
    const display = displays[visibleMode];
    if (display) display.uniforms.uSignalAge.value = signalAge;
    if (visibleMode === 'iphone' && iphone) {
      iphoneLoopStartedAt = performance.now();
      iphone.display.uniforms.uSlide.value = 0;
    }
  }

  function computeIphoneSlide(loopSec) {
    // 2.0s hold on image 1 -> 0.45s slide down to image 2 -> 2.0s hold on image 2 -> 0.45s slide up to image 1
    const HOLD = 2.0;
    const SLIDE = 0.45;
    const CYCLE = (HOLD + SLIDE) * 2;
    const t = ((loopSec % CYCLE) + CYCLE) % CYCLE;
    const easeInOut = u => u * u * (3 - 2 * u);
    if (t < HOLD) return 0;
    if (t < HOLD + SLIDE) return easeInOut((t - HOLD) / SLIDE);
    if (t < HOLD * 2 + SLIDE) return 1;
    return 1 - easeInOut((t - (HOLD * 2 + SLIDE)) / SLIDE);
  }

  function update(elapsed) {
    const now = performance.now();
    if (signalAge < 1) {
      signalStartedAt ??= now;
      signalAge = Math.min(1, (now - signalStartedAt) / 1000);
      // Keep the outgoing face visible through the snow and switch both panel and image when the signal locks.
      if (signalAge >= SIGNAL_LOSS_SECONDS && visibleMode !== targetMode) showFace(targetMode);
    }
    const display = displays[visibleMode];
    if (display) {
      display.uniforms.uElapsed.value = elapsed;
      display.uniforms.uSignalAge.value = signalAge;
      if (visibleMode === 'iphone') {
        const loopSec = signalAge < SIGNAL_LOSS_SECONDS
          ? 0
          : Math.max(0, (now - (iphoneLoopStartedAt ?? now)) / 1000);
        display.uniforms.uSlide.value = computeIphoneSlide(loopSec);
      }
    }
  }

  function clonePlacard(mode) {
    const source = mode === 'lingoLegend' ? modern?.panel : mode === 'iphone' ? iphone?.panel : board;
    if (!source) return null;
    const panel = source.clone(true);
    panel.position.set(0, 0, 0);
    panel.visible = true;
    panel.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.raycast = visibilityCheckedRaycast;
      if (Array.isArray(mesh.material)) {
        mesh.material = [...mesh.material];
        mesh.material[4] = crt?.clone() ?? face;
      } else if (mesh.material.isShaderMaterial) {
        mesh.material = mesh.material.clone();
      }
      const display = Array.isArray(mesh.material) ? mesh.material[4] : mesh.material;
      if (display.uniforms?.uSignalAge) display.uniforms.uSignalAge.value = 1;
      if (display.uniforms?.uSlide) display.uniforms.uSlide.value = 0;
    });
    const stake = handle.clone();
    const stakeLength = handle.geometry.parameters.height;
    stake.position.sub(source.position);
    stake.raycast = visibilityCheckedRaycast;
    return { panel, stake, stakeLength };
  }

  return { group: sign, setFace, update, clonePlacard };
}

function createBogostPosterTexture({ blank = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;

  // Heavy warm-ivory manifesto poster stock
  const paper = ctx.createLinearGradient(0, 0, width, height);
  paper.addColorStop(0, '#fbf5e8');
  paper.addColorStop(0.55, '#f3e7cf');
  paper.addColorStop(1, '#e6d2ae');
  ctx.fillStyle = '#9c6b3d';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = paper;
  ctx.fillRect(14, 14, width - 28, height - 28);

  // Double editorial ink border
  ctx.strokeStyle = '#1f2320';
  ctx.lineWidth = 10;
  ctx.strokeRect(30, 30, width - 60, height - 60);
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, width - 84, height - 84);

  if (!blank) drawBogostPosterInk(ctx, width);

  // Subtle paper grain
  const random = createRng(2011);
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = random() < 0.55 ? 'rgba(255, 250, 236, 0.20)' : 'rgba(72, 48, 26, 0.08)';
    ctx.fillRect(random() * width, random() * height, 1 + random() * 4, 1 + random() * 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function drawBogostPosterInk(ctx, width) {
  // Subtle top crimson manifesto bar
  ctx.fillStyle = '#b3281d';
  ctx.fillRect(42, 42, width - 84, 54);
  ctx.fillStyle = '#fbf5e8';
  ctx.font = '700 28px "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CRITICAL DESIGN STATEMENT', width * 0.5, 70);

  // Main punchy manifesto headline
  ctx.fillStyle = '#1d221f';
  ctx.font = '900 104px "Arial Black", "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Gamification', width * 0.5, 198, width - 120);

  ctx.font = '800 72px "Plus Jakarta Sans", Georgia, serif';
  ctx.fillStyle = '#363c38';
  ctx.fillText('is', width * 0.5, 294);

  // Highlighted "Bullshit !!!" with bold tilted red stamp energy
  ctx.save();
  ctx.translate(width * 0.5, 428);
  ctx.rotate(-0.025);
  ctx.font = '900 148px "Arial Black", Arial, sans-serif';
  ctx.fillStyle = '#b3281d';
  ctx.fillText('Bullshit !!!', 0, 0, width - 110);

  // Hand-drawn double underline sweep
  ctx.strokeStyle = '#b3281d';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-320, 74);
  ctx.quadraticCurveTo(0, 62, 325, 70);
  ctx.stroke();
  ctx.restore();

  // Attribution footer: "— Bogost 2015"
  ctx.fillStyle = '#1f2320';
  ctx.font = 'italic 700 54px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'right';
  ctx.fillText('— Bogost 2015', width - 78, 614);

}

async function createDarkPatternsFace(paperMap) {
  // Crop the white margins while leaving a few source pixels around each illustration.
  const crops = [
    [45, 49, 219, 131],
    [35, 20, 212, 195],
    [30, 44, 221, 152],
    [51, 76, 206, 95],
    [59, 42, 185, 128],
  ];
  const loader = new THREE.ImageLoader();
  const figures = await Promise.allSettled(crops.map((_, index) => {
    const url = new URL(`../assets/protest-sign/dark-patterns/figure-${index + 1}.png`, import.meta.url);
    return loader.loadAsync(url.href);
  }));

  const canvas = document.createElement('canvas');
  const { width, height } = paperMap.image;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(paperMap.image, 0, 0);
  ctx.globalCompositeOperation = 'multiply';

  // One row below the editable definition and citation, in the board's own texture space.
  const left = width * 0.082;
  const cellWidth = width * 0.816 / figures.length;
  const centerY = height * 0.665;
  const figureWidth = cellWidth - width * 0.018;
  figures.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.warn(`Could not load Dark Patterns figure ${index + 1}:`, result.reason);
      return;
    }
    const [sx, sy, sw, sh] = crops[index];
    const figureHeight = figureWidth * sh / sw;
    const centerX = left + (index + 0.5) * cellWidth;
    ctx.drawImage(result.value, sx, sy, sw, sh,
      centerX - figureWidth / 2, centerY - figureHeight / 2, figureWidth, figureHeight);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = paperMap.colorSpace;
  texture.anisotropy = paperMap.anisotropy;
  return texture;
}

export async function createBogostSign() {
  const sign = new THREE.Group();
  sign.name = 'Act10BogostSign';
  sign.visible = false;

  const boardW = 0.275;
  const boardH = 0.192;
  const map = createBogostPosterTexture();
  const face = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.88,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.18,
  });
  const backing = new THREE.MeshStandardMaterial({ color: '#9c6b3d', roughness: 0.92 });
  const board = new THREE.Mesh(
    new RoundedBoxGeometry(boardW, boardH, 0.010, 2, 0.003),
    [backing, backing, backing, backing, face, backing],
  );
  board.name = 'BogostSignBoard';
  board.position.set(-0.068, 0.185, 0.009);
  board.castShadow = true;

  const blankMap = createBogostPosterTexture({ blank: true });
  const darkPatternsMap = await createDarkPatternsFace(blankMap);
  const canvas = document.createElement('canvas');
  const { width, height } = map.image;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const wipeMap = new THREE.CanvasTexture(canvas);
  wipeMap.colorSpace = THREE.SRGBColorSpace;
  wipeMap.anisotropy = map.anisotropy;

  const eraser = new THREE.Group();
  eraser.name = 'BogostBoardEraser';
  eraser.visible = false;
  const felt = new THREE.Mesh(
    new RoundedBoxGeometry(0.037, 0.068, 0.008, 2, 0.003),
    new THREE.MeshStandardMaterial({ color: '#303432', roughness: 0.94 }),
  );
  const grip = new THREE.Mesh(
    new RoundedBoxGeometry(0.039, 0.070, 0.016, 2, 0.005),
    new THREE.MeshStandardMaterial({ color: '#b4804f', roughness: 0.76 }),
  );
  grip.position.z = 0.011;
  grip.castShadow = true;
  eraser.add(felt, grip);
  board.add(eraser);

  const handle = new THREE.Mesh(
    new RoundedBoxGeometry(0.012, 0.160, 0.012, 2, 0.0025),
    new THREE.MeshStandardMaterial({ color: '#a87545', roughness: 0.86 }),
  );
  handle.name = 'BogostSignHandle';
  handle.position.y = 0.064;
  handle.castShadow = true;

  sign.add(board, handle);
  sign.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    mesh.raycast = visibilityCheckedRaycast;
  });

  const eraseDuration = 0.76;
  const revealDuration = 0.18;
  const transitionDuration = eraseDuration + revealDuration;
  let transitionTime = 0;
  let target = 0;

  function renderFace() {
    eraser.visible = transitionTime > 0 && transitionTime < eraseDuration;
    if (transitionTime === 0 || transitionTime === transitionDuration) {
      face.map = face.emissiveMap = transitionTime === 0 ? map : darkPatternsMap;
      return;
    }

    face.map = face.emissiveMap = wipeMap;
    wipeMap.needsUpdate = true;
    if (!eraser.visible) {
      const reveal = (transitionTime - eraseDuration) / revealDuration;
      ctx.drawImage(blankMap.image, 0, 0);
      ctx.save();
      ctx.globalAlpha = THREE.MathUtils.smoothstep(reveal, 0, 1);
      ctx.drawImage(darkPatternsMap.image, 0, 0);
      ctx.restore();
      return;
    }

    const progress = transitionTime / eraseDuration;
    const margin = 42;
    const span = width - 2 * margin;
    const rowHeight = (height - 2 * margin) / 3;
    const pass = Math.min(2, Math.floor(progress * 3));
    const phase = progress * 3 - pass;
    const sweep = THREE.MathUtils.smoothstep(phase, 0.02, 0.83);
    const backwards = pass % 2 === 1;
    const edge = span * sweep;
    const x = margin + (backwards ? span - edge : edge);
    const turn = pass < 2 ? THREE.MathUtils.smoothstep(phase, 0.83, 1) : 0;
    const y = margin + (pass + 0.5 + turn) * rowHeight;

    ctx.drawImage(map.image, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, margin + pass * rowHeight);
    ctx.rect(backwards ? width - margin - edge : margin, margin + pass * rowHeight, edge, rowHeight + 1);
    ctx.clip();
    ctx.drawImage(blankMap.image, 0, 0);
    ctx.restore();
    const lift = Math.sin(Math.PI * turn) * 0.006;
    eraser.position.set((x / width - 0.5) * boardW, (0.5 - y / height) * boardH, 0.010 + lift);
    eraser.rotation.z = Math.sin(phase * Math.PI) * (backwards ? -0.14 : 0.14);
  }

  function setFace(mode, { instant = false } = {}) {
    target = mode === 'darkPatterns' ? transitionDuration : 0;
    if (instant || !mode) {
      transitionTime = target;
      renderFace();
    }
  }

  function update(dt) {
    if (dt <= 0 || transitionTime === target) return;
    transitionTime = target > transitionTime ? Math.min(target, transitionTime + dt) : Math.max(target, transitionTime - dt);
    renderFace();
  }

  return { group: sign, setFace, update };
}

function createBogostMaskTexture(faceImage) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Hand-cut slightly irregular paper silhouette (wide oval around head + hair + glasses + beard)
  const drawCutoutPath = (pad = 0) => {
    const cx = size * 0.5;
    const cy = size * 0.51;
    const rx = size * 0.36 + pad;
    const ry = size * 0.43 + pad;
    ctx.beginPath();
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      // Subtle scissor-cut wobble so it reads like a hastily cut paper printout
      const wobble = 1 + Math.sin(a * 5 + 0.7) * 0.022 + Math.cos(a * 9 - 0.3) * 0.014;
      const x = cx + Math.cos(a) * rx * wobble;
      const y = cy + Math.sin(a) * ry * wobble;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  // Thin off-white paper scissor border
  ctx.save();
  drawCutoutPath(12);
  ctx.fillStyle = '#f2ebdc';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(132, 114, 86, 0.38)';
  ctx.stroke();
  ctx.restore();

  // Clip portrait inside the paper cutout
  ctx.save();
  drawCutoutPath(0);
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  if (faceImage) {
    // Center and zoom slightly onto his iconic glasses + beard face
    const imgAspect = faceImage.width / Math.max(1, faceImage.height);
    const drawH = size * 0.96;
    const drawW = drawH * imgAspect;
    ctx.drawImage(faceImage, (size - drawW) * 0.5, size * 0.04, drawW, drawH);
  }
  // Subtle printed-paper grain & slight diagonal paper fold crease
  const random = createRng(1024);
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = random() < 0.5 ? 'rgba(255, 250, 238, 0.08)' : 'rgba(60, 50, 38, 0.05)';
    ctx.fillRect(random() * size, random() * size, 1 + random() * 3, 1 + random() * 2);
  }
  ctx.restore();

  // Two crooked beige masking-tape strips on the paper face
  const drawTape = (x, y, angle, w, h) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgba(232, 210, 152, 0.88)';
    ctx.strokeStyle = 'rgba(176, 148, 92, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, -h * 0.5);
    ctx.lineTo(w * 0.5, -h * 0.47);
    ctx.lineTo(w * 0.48, h * 0.5);
    ctx.lineTo(-w * 0.5, h * 0.47);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  drawTape(size * 0.27, size * 0.14, -0.52, 92, 28);
  drawTape(size * 0.74, size * 0.15, 0.46, 88, 28);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export async function createBogostMask() {
  const mask = new THREE.Group();
  mask.name = 'Act10BogostMask';
  mask.visible = false;

  const imgLoader = new THREE.ImageLoader();
  let faceImage = null;
  try {
    const faceUrl = new URL('../assets/protest-sign/bogost-face.png', import.meta.url);
    faceImage = await imgLoader.loadAsync(faceUrl.href);
  } catch (err) {
    console.warn('Could not load bogost-face.png:', err);
  }

  const map = createBogostMaskTexture(faceImage);
  const maskW = 0.165;
  const maskH = 0.175;
  const geo = new THREE.PlaneGeometry(maskW, maskH, 10, 6);
  // Gently curve the paper mask horizontally (subtle curve so edges never clip into the eye/snout)
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const nx = x / (maskW * 0.5);
    pos.setZ(i, -0.012 * nx * nx);
  }
  geo.computeVertexNormals();

  const frontMat = new THREE.MeshStandardMaterial({
    map,
    alphaTest: 0.35,
    roughness: 0.88,
    metalness: 0.0,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.22,
    side: THREE.FrontSide,
  });
  const backMat = new THREE.MeshStandardMaterial({
    color: '#ebe2cd',
    alphaMap: map,
    alphaTest: 0.35,
    roughness: 0.92,
    side: THREE.BackSide,
  });

  const frontMesh = new THREE.Mesh(geo, frontMat);
  frontMesh.name = 'BogostMaskFront';
  frontMesh.castShadow = true;

  const backMesh = new THREE.Mesh(geo, backMat);
  backMesh.name = 'BogostMaskBack';
  backMesh.position.z = -0.0015;

  // Two tiny 3D masking-tape tabs sticking from the paper onto the grasshopper's forehead
  const tapeMat = new THREE.MeshStandardMaterial({
    color: '#ebd79f',
    roughness: 0.78,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
  });
  const tapeGeo = new THREE.PlaneGeometry(0.036, 0.015);
  const tapeL = new THREE.Mesh(tapeGeo, tapeMat);
  tapeL.position.set(-0.040, 0.056, -0.010);
  tapeL.rotation.set(0.32, -0.25, -0.52);

  const tapeR = new THREE.Mesh(tapeGeo, tapeMat);
  tapeR.position.set(0.042, 0.054, -0.010);
  tapeR.rotation.set(0.32, 0.25, 0.46);

  mask.add(frontMesh, backMesh, tapeL, tapeR);
  // Stick onto the front-left eye/cheek corner facing the Act 10 camera cleanly with zero clipping
  mask.position.set(0.048, 0.025, 0.078);
  mask.rotation.set(-0.06, 0.72, -0.05, 'YXZ');

  mask.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.receiveShadow = true;
    mesh.raycast = visibilityCheckedRaycast;
  });

  return { group: mask };
}
