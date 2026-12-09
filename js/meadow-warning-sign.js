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
export const DIAGRAM_STAMP_FADE_DURATION = 0.38;
const STAMP_CHANGE_TIME = BOARD_WIPE_DURATION + DIAGRAM_LABEL_FADE_DURATION;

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
const DIAGRAM_BLUE_CELLS = [
  [259, 222, 322, 272],
  [581, 494, 322, 271],
  [903, 765, 322, 271],
  [1225, 1036, 329, 273],
];

const SERIOUS_GAME_STAMP = { text: 'Serious Game', x: 581, y: 494, width: 610, height: 126, fontSize: 82 };
const MEANINGFUL_GAMING_STAMP = { text: 'Meaningful Gaming', x: 1048, y: 902, width: 1030, height: 164, fontSize: 106 };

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

function createStampedDiagram(source, stamp, { originX, originY, scale }) {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0);
  ctx.translate(originX, originY);
  ctx.scale(scale, scale);

  const blueCells = new Path2D();
  for (const cell of DIAGRAM_BLUE_CELLS) blueCells.rect(...cell);
  const paper = new Path2D(blueCells);
  paper.rect(-originX / scale, -originY / scale, source.width / scale, source.height / scale);
  const frame = new Path2D();
  frame.roundRect(-stamp.width / 2, -stamp.height / 2, stamp.width, stamp.height, 12);

  // Multiply the ink into the chart so the grid reads through the stamp.
  ctx.globalCompositeOperation = 'multiply';
  ctx.strokeStyle = 'rgba(116, 45, 52, 0.21)';
  ctx.lineWidth = 5;
  ctx.fillStyle = 'rgba(116, 45, 52, 0.41)';
  ctx.font = `900 ${stamp.fontSize}px "Arial Black", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  function print(region, fillRule, opacity) {
    ctx.save();
    ctx.clip(region, fillRule);
    ctx.globalAlpha = opacity;
    ctx.translate(stamp.x, stamp.y);
    ctx.rotate(-37 * Math.PI / 180);
    ctx.stroke(frame);
    ctx.fillText(stamp.text, 0, 0, stamp.width - 56);
    ctx.restore();
  }

  // The same ink has more contrast over the blue cells.
  print(paper, 'evenodd', 1);
  print(blueCells, 'nonzero', 0.42);
  return new THREE.CanvasTexture(canvas);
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

  const placement = {
    originX: inset * 2 - sourceX * textureScale,
    originY: imageTop * 2 - sourceY * textureScale,
    scale: textureScale,
  };
  const diagramMap = new THREE.CanvasTexture(canvas);
  diagramMap.name = 'FourOrdersOfDesign';
  const seriousGameMap = createStampedDiagram(hiddenCanvas, SERIOUS_GAME_STAMP, placement);
  seriousGameMap.name = 'SeriousGameDiagram';
  const meaningfulGamingMap = createStampedDiagram(seriousGameMap.image, MEANINGFUL_GAMING_STAMP, placement);
  meaningfulGamingMap.name = 'MeaningfulGamingDiagram';
  for (const texture of [diagramMap, seriousGameMap, meaningfulGamingMap]) {
    texture.colorSpace = blankMap.colorSpace;
    texture.anisotropy = blankMap.anisotropy;
  }
  return { diagramMap, seriousGameMap, meaningfulGamingMap };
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
    const { diagramMap, seriousGameMap, meaningfulGamingMap } = createDiagramTextures(blankMap, image);
    const wipe = createBoardWipe(panel, face, {
      fromMap: map, blankMap, toMap: diagramMap,
      boardWidth: WIDTH, boardHeight: HEIGHT, surfaceZ: DEPTH * 0.5, name: 'LusoryAttitudeBoardEraser', margin: 0,
    });
    // Blend away scene lighting on the print as the eraser clears the board.
    const chartLighting = { value: 0 };
    const labelFade = { value: 0 };
    const stampFade = { value: 0 };
    for (const material of [face, edge]) {
      material.onBeforeCompile = shader => {
        shader.uniforms.uChartLighting = chartLighting;
        shader.uniforms.uDiagramLabelFade = labelFade;
        shader.uniforms.uDiagramStampFade = stampFade;
        shader.uniforms.uSeriousGameDiagram = { value: seriousGameMap };
        shader.uniforms.uMeaningfulGamingDiagram = { value: meaningfulGamingMap };
        shader.fragmentShader = /* glsl */ `
          uniform float uChartLighting;
          #ifdef USE_MAP
            uniform float uDiagramLabelFade;
            uniform float uDiagramStampFade;
            uniform sampler2D uSeriousGameDiagram;
            uniform sampler2D uMeaningfulGamingDiagram;
          #endif
          ${shader.fragmentShader}
        `.replace('#include <opaque_fragment>', /* glsl */ `
          vec3 chartColor = diffuseColor.rgb;
          #ifdef USE_MAP
            if (uDiagramLabelFade > 0.0) {
              vec3 stampedChart = mix(
                texture2D(uSeriousGameDiagram, vMapUv).rgb,
                texture2D(uMeaningfulGamingDiagram, vMapUv).rgb,
                uDiagramStampFade
              );
              chartColor = mix(chartColor, stampedChart, uDiagramLabelFade);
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
      labelFade.value = THREE.MathUtils.smoothstep(time, BOARD_WIPE_DURATION, STAMP_CHANGE_TIME);
      stampFade.value = THREE.MathUtils.smoothstep(
        time, STAMP_CHANGE_TIME, STAMP_CHANGE_TIME + DIAGRAM_STAMP_FADE_DURATION,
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
