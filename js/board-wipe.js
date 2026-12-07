import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { visibilityCheckedRaycast } from './prop-transforms.js';

export const BOARD_ERASE_DURATION = 0.76;
const REVEAL_DURATION = 0.18;
export const BOARD_WIPE_DURATION = BOARD_ERASE_DURATION + REVEAL_DURATION;

export function createBoardWipe(board, face, {
  fromMap, blankMap, toMap, boardWidth, boardHeight, surfaceZ, name,
  margin = fromMap.image.width * 42 / 1024,
}) {
  const canvas = document.createElement('canvas');
  const { width, height } = fromMap.image;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const wipeMap = new THREE.CanvasTexture(canvas);
  wipeMap.colorSpace = fromMap.colorSpace;
  wipeMap.anisotropy = fromMap.anisotropy;

  const eraser = new THREE.Group();
  eraser.name = name;
  eraser.visible = false;
  // Keep the same proportions as the eraser on the Act 12 board.
  const scale = boardHeight / 0.192;
  const felt = new THREE.Mesh(
    new RoundedBoxGeometry(0.037 * scale, 0.068 * scale, 0.008 * scale, 2, 0.003 * scale),
    new THREE.MeshStandardMaterial({ color: '#303432', roughness: 0.94 }),
  );
  const grip = new THREE.Mesh(
    new RoundedBoxGeometry(0.039 * scale, 0.070 * scale, 0.016 * scale, 2, 0.005 * scale),
    new THREE.MeshStandardMaterial({ color: '#b4804f', roughness: 0.76 }),
  );
  grip.position.z = 0.011 * scale;
  grip.castShadow = true;
  for (const mesh of [felt, grip]) {
    mesh.receiveShadow = true;
    mesh.raycast = visibilityCheckedRaycast;
  }
  eraser.add(felt, grip);
  board.add(eraser);

  let currentTime = 0;
  return function setWipeTime(time) {
    const nextTime = THREE.MathUtils.clamp(time, 0, BOARD_WIPE_DURATION);
    if (nextTime === currentTime) return;
    currentTime = nextTime;
    eraser.visible = currentTime > 0 && currentTime < BOARD_ERASE_DURATION;
    if (currentTime === 0 || currentTime === BOARD_WIPE_DURATION) {
      face.map = face.emissiveMap = currentTime === 0 ? fromMap : toMap;
      return;
    }

    face.map = face.emissiveMap = wipeMap;
    wipeMap.needsUpdate = true;
    if (!eraser.visible) {
      const reveal = (currentTime - BOARD_ERASE_DURATION) / REVEAL_DURATION;
      ctx.drawImage(blankMap.image, 0, 0);
      ctx.save();
      ctx.globalAlpha = THREE.MathUtils.smoothstep(reveal, 0, 1);
      ctx.drawImage(toMap.image, 0, 0, width, height);
      ctx.restore();
      return;
    }

    const progress = currentTime / BOARD_ERASE_DURATION;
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

    ctx.drawImage(fromMap.image, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, margin + pass * rowHeight);
    ctx.rect(backwards ? width - margin - edge : margin, margin + pass * rowHeight, edge, rowHeight + 1);
    ctx.clip();
    ctx.drawImage(blankMap.image, 0, 0);
    ctx.restore();
    const lift = Math.sin(Math.PI * turn) * 0.006;
    eraser.position.set(
      (x / width - 0.5) * boardWidth,
      (0.5 - y / height) * boardHeight,
      surfaceZ + (0.005 + lift) * scale,
    );
    eraser.rotation.z = Math.sin(phase * Math.PI) * (backwards ? -0.14 : 0.14);
  };
}
