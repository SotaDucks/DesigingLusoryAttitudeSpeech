import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BOARD_ERASE_DURATION, BOARD_WIPE_DURATION, createBoardWipe } from './board-wipe.js';
import { visibilityCheckedRaycast } from './prop-transforms.js';
import { createRng } from './utils.js';

const WIDTH = 1.78;
const HEIGHT = 1.10;
const DEPTH = 0.072;
const STAKE_LENGTH = 1.16;
const DIAGRAM_URL = new URL('../assets/meadow/four-orders-of-design.png', import.meta.url);
export const DIAGRAM_LABEL_FADE_DURATION = 0.44;

// Bounds in the source image. Each blue cell supplies a clean strip above its label.
const DIAGRAM_LABELS = [
  [129, 344, 77, 41],
  [113, 618, 93, 42],
  [103, 878, 103, 37],
  [81, 1148, 125, 42],
  [1618, 187, 66, 30],
  [323, 344, 187, 42, 64],
  [635, 616, 203, 42, 64],
  [947, 887, 219, 41, 64],
  [1276, 1160, 216, 41, 64],
];

function drawSkull(ctx) {
  ctx.save();
  ctx.translate(512, 222);
  ctx.fillStyle = '#211e19';
  ctx.strokeStyle = '#211e19';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  for (const angle of [-0.46, 0.46]) {
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-124, 57);
    ctx.lineTo(124, 57);
    ctx.stroke();
    for (const x of [-129, 129]) {
      for (const y of [47, 67]) {
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  ctx.beginPath();
  ctx.moveTo(-49, 17);
  ctx.bezierCurveTo(-103, -4, -108, -106, -48, -134);
  ctx.bezierCurveTo(-19, -148, 19, -148, 48, -134);
  ctx.bezierCurveTo(108, -106, 103, -4, 49, 17);
  ctx.lineTo(39, 63);
  ctx.quadraticCurveTo(0, 77, -39, 63);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#eab340';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * 40, -46, 23, 18, side * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(0, -21);
  ctx.lineTo(10, -1);
  ctx.lineTo(-10, -1);
  ctx.closePath();
  ctx.fill();
  for (const x of [-24, -8, 8, 24]) ctx.fillRect(x - 3, 45, 6, 21);
  ctx.restore();
}

function drawWarningFace(ctx) {
  const { canvas } = ctx;
  const paint = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  paint.addColorStop(0, '#edbd54');
  paint.addColorStop(1, '#c88922');
  ctx.fillStyle = paint;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const rng = createRng(1518);
  for (let i = 0; i < 1350; i++) {
    ctx.fillStyle = i % 3 === 0 ? '#62461d26' : '#fff5c218';
    ctx.fillRect(rng() * 1024, rng() * 632, 1 + rng() * 10, 1 + rng() * 4);
  }
  ctx.strokeStyle = '#222019';
  ctx.lineWidth = 22;
  ctx.strokeRect(32, 32, 960, 568);
  drawSkull(ctx);
  ctx.fillStyle = '#242017';
  ctx.fillRect(43, 386, 938, 168);
  ctx.fillStyle = '#ffe2a0';
  ctx.font = 'bold 110px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Lusory attitude', 512, 477, 884);

  ctx.fillStyle = '#52412c';
  for (const x of [67, 957]) {
    for (const y of [65, 566]) {
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function createFaceTexture({ blank = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 632;
  const ctx = canvas.getContext('2d');
  if (blank) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    drawWarningFace(ctx);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function strengthenDiagramInk(ctx, left, top, width, height) {
  const pixels = ctx.getImageData(left, top, width, height);
  const { data } = pixels;
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i++) {
    const channel = i * 4;
    ink[i] = Math.max(0, 235 - Math.max(data[channel], data[channel + 1], data[channel + 2]));
  }

  // Give thin strokes enough coverage to survive minification onto the 3D board.
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const nearbyInk = Math.max(ink[i - 1], ink[i + 1], ink[i - width], ink[i + width]);
      const stroke = Math.min(1, Math.max(ink[i], nearbyInk * 0.72) / 150);
      const channel = i * 4;
      const blue = THREE.MathUtils.smoothstep(data[channel + 2] - data[channel], 20, 110);
      const brightness = 1 - Math.max(stroke * 0.82, blue * 0.34);
      data[channel] *= brightness;
      data[channel + 1] *= brightness;
      data[channel + 2] *= brightness;
    }
  }
  ctx.putImageData(pixels, left, top);
}

function createDiagramTextures(blankMap, image) {
  const canvas = document.createElement('canvas');
  const { width, height } = blankMap.image;
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.drawImage(blankMap.image, 0, 0);

  // Trim the outer whitespace around the full chart, including the time arrow.
  const [sourceX, sourceY, sourceWidth, sourceHeight] = [76, 36, 1684, 1288];
  const inset = 46;
  const availableWidth = width * 2 / 3 - inset;
  const availableHeight = height - 2 * inset;
  const scale = Math.min(availableWidth / sourceWidth, availableHeight / sourceHeight);
  const imageWidth = sourceWidth * scale;
  const imageHeight = sourceHeight * scale;
  const imageTop = (height - imageHeight) * 0.5;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight,
    inset, imageTop, imageWidth, imageHeight);
  strengthenDiagramInk(ctx, inset * 2, Math.floor(imageTop * 2), Math.ceil(imageWidth * 2), Math.ceil(imageHeight * 2));

  const hiddenCanvas = document.createElement('canvas');
  hiddenCanvas.width = canvas.width;
  hiddenCanvas.height = canvas.height;
  const hiddenCtx = hiddenCanvas.getContext('2d');
  hiddenCtx.drawImage(canvas, 0, 0);
  hiddenCtx.fillStyle = '#ffffff';
  const textureScale = scale * 2;
  for (const [x, y, labelWidth, labelHeight, sampleAbove = 0] of DIAGRAM_LABELS) {
    const labelX = inset * 2 + (x - sourceX) * textureScale;
    const labelY = imageTop * 2 + (y - sourceY) * textureScale;
    const left = Math.floor(labelX);
    const top = Math.floor(labelY);
    const regionWidth = Math.ceil(labelX + labelWidth * textureScale) - left;
    const regionHeight = Math.ceil(labelY + labelHeight * textureScale) - top;
    if (sampleAbove > 0) {
      const sampleTop = top - Math.round(sampleAbove * textureScale);
      hiddenCtx.drawImage(canvas, left, sampleTop, regionWidth, regionHeight,
        left, top, regionWidth, regionHeight);
    } else {
      hiddenCtx.fillRect(left, top, regionWidth, regionHeight);
    }
  }

  const diagramMap = new THREE.CanvasTexture(canvas);
  diagramMap.name = 'FourOrdersOfDesign';
  const hiddenLabelsMap = new THREE.CanvasTexture(hiddenCanvas);
  hiddenLabelsMap.name = 'FourOrdersOfDesignWithoutLabels';
  for (const texture of [diagramMap, hiddenLabelsMap]) {
    texture.colorSpace = blankMap.colorSpace;
    texture.anisotropy = blankMap.anisotropy;
  }
  return { diagramMap, hiddenLabelsMap };
}

export async function createMeadowWarningSign() {
  const map = createFaceTexture();
  const warningEdgeColor = new THREE.Color('#3d362c');
  const white = new THREE.Color(0xffffff);
  const edge = new THREE.MeshStandardMaterial({ color: warningEdgeColor, roughness: 0.83, metalness: 0.24 });
  const face = new THREE.MeshStandardMaterial({
    map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.42, roughness: 0.86,
  });
  const panel = new THREE.Mesh(
    new RoundedBoxGeometry(WIDTH, HEIGHT, DEPTH, 3, 0.025),
    [edge, edge, edge, edge, face, edge],
  );
  panel.name = 'LusoryAttitudeWarningPanel';
  const stake = new THREE.Mesh(
    new RoundedBoxGeometry(0.105, STAKE_LENGTH, 0.095, 2, 0.013),
    new THREE.MeshStandardMaterial({ color: '#877250', roughness: 0.96 }),
  );
  stake.name = 'LusoryAttitudeWarningStake';
  stake.position.set(0, -0.19 - STAKE_LENGTH / 2, -0.033);
  for (const mesh of [panel, stake]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.raycast = visibilityCheckedRaycast;
  }
  let setDiagramTime;
  try {
    const image = await new THREE.ImageLoader().loadAsync(DIAGRAM_URL.href);
    const blankMap = createFaceTexture({ blank: true });
    const { diagramMap, hiddenLabelsMap } = createDiagramTextures(blankMap, image);
    const wipe = createBoardWipe(panel, face, {
      fromMap: map, blankMap, toMap: diagramMap,
      boardWidth: WIDTH, boardHeight: HEIGHT, surfaceZ: DEPTH * 0.5, name: 'LusoryAttitudeBoardEraser', margin: 0,
    });
    // Blend away scene lighting on the print as the eraser clears the board.
    const chartLighting = { value: 0 };
    const labelFade = { value: 0 };
    for (const material of [face, edge]) {
      material.onBeforeCompile = shader => {
        shader.uniforms.uChartLighting = chartLighting;
        shader.uniforms.uDiagramLabelFade = labelFade;
        shader.uniforms.uDiagramWithoutLabels = { value: hiddenLabelsMap };
        shader.fragmentShader = /* glsl */ `
          uniform float uChartLighting;
          #ifdef USE_MAP
            uniform float uDiagramLabelFade;
            uniform sampler2D uDiagramWithoutLabels;
          #endif
          ${shader.fragmentShader}
        `.replace('#include <opaque_fragment>', /* glsl */ `
          vec3 chartColor = diffuseColor.rgb;
          #ifdef USE_MAP
            if (uDiagramLabelFade > 0.0) {
              vec3 withoutLabels = texture2D(uDiagramWithoutLabels, vMapUv).rgb;
              chartColor = mix(chartColor, withoutLabels, uDiagramLabelFade);
            }
          #endif
          outgoingLight = mix(outgoingLight, chartColor * 1.25, uChartLighting);
          #include <opaque_fragment>
        `);
      };
    }
    setDiagramTime = time => {
      wipe(time);
      const whiten = THREE.MathUtils.smoothstep(time, 0, BOARD_ERASE_DURATION);
      chartLighting.value = whiten;
      labelFade.value = THREE.MathUtils.smoothstep(
        time, BOARD_WIPE_DURATION, BOARD_WIPE_DURATION + DIAGRAM_LABEL_FADE_DURATION,
      );
      edge.color.copy(warningEdgeColor).lerp(white, whiten);
      edge.emissive.setScalar(face.emissiveIntensity * whiten);
      edge.roughness = THREE.MathUtils.lerp(0.83, face.roughness, whiten);
      edge.metalness = 0.24 * (1 - whiten);
    };
  } catch (error) {
    console.warn('Could not load the Four Orders of Design diagram:', error);
  }
  return { panel, stake, stakeLength: STAKE_LENGTH, setDiagramTime };
}
