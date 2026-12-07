import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BOARD_ERASE_DURATION, createBoardWipe } from './board-wipe.js';
import { visibilityCheckedRaycast } from './prop-transforms.js';
import { createRng } from './utils.js';

const WIDTH = 1.78;
const HEIGHT = 1.10;
const DEPTH = 0.072;
const STAKE_LENGTH = 1.16;
const DIAGRAM_URL = new URL('../assets/meadow/four-orders-of-design.png', import.meta.url);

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

function createDiagramTexture(blankMap, image) {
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
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight,
    inset, (height - imageHeight) * 0.5, imageWidth, imageHeight);

  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'FourOrdersOfDesign';
  texture.colorSpace = blankMap.colorSpace;
  texture.anisotropy = blankMap.anisotropy;
  return texture;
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
  let setWipeTime;
  try {
    const image = await new THREE.ImageLoader().loadAsync(DIAGRAM_URL.href);
    const blankMap = createFaceTexture({ blank: true });
    const wipe = createBoardWipe(panel, face, {
      fromMap: map, blankMap, toMap: createDiagramTexture(blankMap, image),
      boardWidth: WIDTH, boardHeight: HEIGHT, surfaceZ: DEPTH * 0.5, name: 'LusoryAttitudeBoardEraser', margin: 0,
    });
    setWipeTime = time => {
      wipe(time);
      const whiten = THREE.MathUtils.smoothstep(time, 0, BOARD_ERASE_DURATION);
      edge.color.copy(warningEdgeColor).lerp(white, whiten);
      edge.emissive.setScalar(face.emissiveIntensity * whiten);
      edge.roughness = THREE.MathUtils.lerp(0.83, face.roughness, whiten);
      edge.metalness = 0.24 * (1 - whiten);
    };
  } catch (error) {
    console.warn('Could not load the Four Orders of Design diagram:', error);
  }
  return { panel, stake, stakeLength: STAKE_LENGTH, setWipeTime };
}
