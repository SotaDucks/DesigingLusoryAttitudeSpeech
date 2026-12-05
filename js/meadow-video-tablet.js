import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { visibilityCheckedRaycast } from './prop-transforms.js';
import { createDisplayFace, SIGNAL_LOSS_SECONDS } from './protest-sign.js';

const CLIP_URL = new URL('../assets/meadow/sea-hero-quest.mp4', import.meta.url);
const LETTERBOX_MARGIN = 0.066;
const VIDEO_INSET = new THREE.Vector2(0.008, 0.17);

export function createMeadowVideoTablet(width, height) {
  const group = new THREE.Group();
  group.name = 'SeaHeroQuestTablet';
  group.visible = false;
  const bezel = new THREE.MeshStandardMaterial({
    color: '#171c24', emissive: '#0d1014', emissiveIntensity: 0.55, roughness: 0.46,
  });
  const aluminum = new THREE.MeshStandardMaterial({
    color: '#a1a8b5', metalness: 0.70, roughness: 0.36,
  });
  const casing = new THREE.Mesh(
    new RoundedBoxGeometry(width, height, 0.085, 4, 0.042),
    [aluminum, aluminum, aluminum, aluminum, bezel, aluminum],
  );
  casing.castShadow = true;
  casing.receiveShadow = true;

  const screenWidth = width - 0.102;
  const screenHeight = height - 0.104;
  const video = document.createElement('video');
  video.preload = 'auto';
  video.playsInline = true;
  video.loop = true;
  video.defaultMuted = true;
  video.muted = true;
  video.src = CLIP_URL.href;
  const videoTexture = new THREE.VideoTexture(video);
  const display = createDisplayFace(videoTexture, {
    width: screenWidth,
    height: screenHeight,
    imageAspect: 16 / 9,
    verticalMargin: LETTERBOX_MARGIN,
    clipInset: VIDEO_INSET,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(screenWidth, screenHeight), display);
  screen.name = 'SeaHeroQuestScreen';
  screen.position.z = 0.044;
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.008, 14),
    new THREE.MeshBasicMaterial({ color: '#5f6976' }),
  );
  lens.position.set(0, screenHeight / 2 + 0.022, screen.position.z);
  for (const mesh of [casing, screen, lens]) mesh.raycast = visibilityCheckedRaycast;
  group.add(casing, screen, lens);

  let time = 0;
  let playbackRequested = false;
  let visit = 0;
  function startVideo() {
    playbackRequested = true;
    const currentVisit = visit;
    video.play().catch(error => {
      if (group.visible && currentVisit === visit) {
        console.warn('Sea Hero Quest playback:', error);
      }
    });
  }

  function update(dt) {
    if (!group.visible) return;
    time += dt;
    display.uniforms.uElapsed.value = time;
    display.uniforms.uSignalAge.value = Math.min(1, time);
    display.uniforms.uShowPicture.value = video.readyState >= 2 && !video.seeking;
    if (time >= SIGNAL_LOSS_SECONDS && !playbackRequested) startVideo();
  }

  function setActive(active, { instant = false } = {}) {
    if (active === group.visible && !instant) return;
    visit++;
    video.pause();
    group.visible = active;
    if (!active) return;
    if (video.readyState > 0) video.currentTime = 0;
    playbackRequested = false;
    time = instant ? SIGNAL_LOSS_SECONDS : 0;
    update(0);
  }

  return { group, setActive, update };
}
