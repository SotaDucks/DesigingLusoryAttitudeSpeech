import * as THREE from 'three';
import { createAct19Objection } from './act19-objection.js';
import { createAct20ScrollDive } from './act20-scrolldive.js';
import { createAtmosphere } from './atmosphere.js';
import { createBookAct } from './book-act.js';
import { createBroccoliAct } from './broccoli-act.js';
import { createEditableTextLayer, isTypingTarget } from './editable-text.js';
import { createEnvironment } from './environment.js';
import { createGameBoyFinaleAct } from './gameboy-finale-act.js';
import { createGameBoy } from './gameboy.js';
import { loadGrasshopper } from './grasshopper.js';
import { LAND_PAL, LAND_U, SHADOW_LAYER, bakeLandTextures, srgbVec3 } from './land-core.js';
import { INNER_MEADOW_CIRCLE, MEADOW_CIRCLE, MEADOW_CRANE_DURATION, createMeadowCircleAct } from './meadow-circle-act.js';
import { MEADOW_PLACARDS, createMeadowPlacards } from './meadow-placards.js';
import { createTiltShiftPost } from './postprocess.js';
import { openPresentationStore } from './presentation-store.js';
import { createPropGizmo } from './prop-gizmo.js';
import {
  createIdentityPropTransform,
  findPropGroupId,
  isHierarchyVisible,
  isIdentityPropTransform,
  normalizePropTransform,
  sanitizeActProps,
} from './prop-transforms.js';
import { createTextPanel } from './text-panel.js';
import { createTuningPanel } from './tuning-panel.js';
import { createRewindAct } from './rewind-act.js';
import { damp, fbm2D, getTerrainHeight, smoothstep } from './utils.js';

// =========================================================
// Per-Act Registry (extensible to Act 7..N with full parameter isolation)
// IMPORTANT RULE (see AGENTS.md):
//   - Every act must have a declarative resting state with no animation-history dependency.
//   - Every 3D act controller invoked in `applyActControllers(actDef, { instant })` MUST
//     support both smooth presentation transitions (`instant: false`) and immediate
//     state snapping (`instant: true`) for quick act jumping in T/S drawers.
//
//   Act 1: Cover (Game Boy mini-game + Cover Title)
//   Act 2: Self-Introduction (Game Boy displays cutout speaker portrait)
//   Act 3: Book Delivery (two grasshoppers run out & prop closed book on ground)
//   Act 4: Open Book Spread (left grasshopper opens book & props from behind)
//   Act 5: PULLSH Door (cover closes into wooden door; carriers scratch heads in confusion)
//   Act 6: Open Door Laugh (left grasshopper opens wooden door & hides; right laughs with >_< emoji)
//   Act 7: Chocolate Broccoli Smash (cool broccoli curves in off-camera base-first, knocks book flat & stands playing Swag)
// =========================================================
const PRESENTATION_ASPECT = 16 / 9;

const ACTS = [
  { id: '1', label: '第 1 幕', title: '封面', bookMode: 'hidden', broccoliMode: 'hidden', lcdMode: 'game', defaultSceneOverrides: {} },
  { id: '2', label: '第 2 幕', title: '自我介绍', bookMode: 'hidden', broccoliMode: 'hidden', lcdMode: 'intro', inheritFromActId: '1', defaultSceneOverrides: { scrimOpacity: 0 } },
  { id: '3', label: '第 3 幕', title: '搬书入场', bookMode: 'closed', broccoliMode: 'hidden', lcdMode: 'game', inheritFromActId: '1', defaultSceneOverrides: { scrimOpacity: 0 } },
  { id: '4', label: '第 4 幕', title: '展开书页', bookMode: 'open', broccoliMode: 'hidden', lcdMode: 'game', inheritFromActId: '3', defaultSceneOverrides: {} },
  { id: '5', label: '第 5 幕', title: 'PULLSH 木门', bookMode: 'door', broccoliMode: 'hidden', lcdMode: 'game', inheritFromActId: '4', defaultSceneOverrides: { cameraYawOffset: 0.30, cameraOffsetZ: 4.55 } },
  { id: '6', label: '第 6 幕', title: '开门大笑', bookMode: 'doorOpen', broccoliMode: 'hidden', lcdMode: 'game', inheritFromActId: '5', defaultSceneOverrides: { cameraYawOffset: 0.35, cameraOffsetZ: 4.75 } },
  { id: '7', label: '第 7 幕', title: '巧克力西兰花', bookMode: 'fallen', broccoliMode: 'active', lcdMode: 'game', inheritFromActId: '6', defaultSceneOverrides: { focusOffset: -2.2, focusFarPad: 1.6 } },
  { id: '8', label: '第 8 幕', title: 'Math Blaster', bookMode: 'fallen', signMode: 'mathBlaster', broccoliMode: 'active', lcdMode: 'game', inheritFromActId: '7', defaultSceneOverrides: {} },
  { id: '9', label: '第 9 幕', title: 'Lingo Legend', bookMode: 'fallen', signMode: 'lingoLegend', broccoliMode: 'active', lcdMode: 'game', inheritFromActId: '8', defaultSceneOverrides: {} },
  { id: '10', label: '第 10 幕', title: '拼多多 iPhone', bookMode: 'fallen', signMode: 'iphone', broccoliMode: 'active', lcdMode: 'game', inheritFromActId: '9', defaultSceneOverrides: {} },
  { id: '11', label: '第 11 幕', title: 'Bogost 批判', bookMode: 'fallen', signMode: 'iphone', rightSignMode: 'bogost', broccoliMode: 'hopOutRight', lcdMode: 'game', inheritFromActId: '10', defaultSceneOverrides: {} },
  { id: '12', label: '第 12 幕', title: 'Dark Patterns', bookMode: 'fallen', signMode: 'iphone', rightSignMode: 'darkPatterns', broccoliMode: 'hopOutRight', lcdMode: 'game', inheritFromActId: '11', defaultSceneOverrides: {} },
  {
    id: '13', label: '第 13 幕', title: '应用游戏中的严肃性', bookMode: 'fallen',
    grasshopperMode: 'idle', meadowCircle: true, placardMode: 'drop', broccoliMode: 'hidden', lcdMode: 'game',
    inheritFromActId: '12',
    defaultSceneOverrides: {
      cameraOffsetX: -4.10, cameraOffsetY: 16.83, cameraOffsetZ: -2.22,
      cameraYawOffset: 0.24, cameraPitchOffset: -1.1175, cameraFov: 33,
      cameraNoise: 0.10, parallaxStrength: 0.08, dofEnabled: false, vignette: 0.10,
      grassMidColor: '#3b531d', grassTipAColor: '#91b564', grassTipBColor: '#386b42',
      sunColor: '#a5b77d', fogDensity: 0.007,
      treesVisible: false, rocksVisible: false, scrimOpacity: 0,
    },
  },
  {
    id: '14', label: '第 14 幕', title: '展板周围的小麦田圈', bookMode: 'fallen',
    grasshopperMode: 'idle', meadowCircle: true, innerMeadowCircle: true, placardMode: 'planted',
    warningPlacard: 'printed',
    broccoliMode: 'hidden', lcdMode: 'game', inheritFromActId: '13', inheritLayoutAndProps: true,
    defaultSceneOverrides: {},
  },
  {
    id: '15', label: '第 15 幕', title: 'Four Orders of Design', bookMode: 'fallen',
    grasshopperMode: 'idle', meadowCircle: true, innerMeadowCircle: true, placardMode: 'planted',
    warningPlacard: 'fourOrders', broccoliMode: 'hidden', lcdMode: 'game',
    inheritFromActId: '14', inheritLayoutAndProps: true, defaultTextLayout: [], draftVersion: 2,
    defaultSceneOverrides: {
      cameraOffsetX: -7.266, cameraOffsetY: -1.246, cameraOffsetZ: -8.866,
      cameraYawOffset: 0.1878, cameraPitchOffset: 0.0552, cameraFov: 33,
      cameraNoise: 0, parallaxStrength: 0,
    },
  },
  {
    id: '16', label: '第 16 幕', title: '隐藏图表标签', bookMode: 'fallen',
    grasshopperMode: 'idle', meadowCircle: true, innerMeadowCircle: true, placardMode: 'planted',
    warningPlacard: 'fourOrdersSeriousGame', broccoliMode: 'hidden', lcdMode: 'game',
    inheritFromActId: '15', inheritLayoutAndProps: true, draftVersion: 2, defaultSceneOverrides: {},
  },
  {
    id: '17', label: '第 17 幕', title: '隐藏图表标签', bookMode: 'fallen',
    grasshopperMode: 'idle', meadowCircle: true, innerMeadowCircle: true, placardMode: 'planted',
    warningPlacard: 'fourOrdersMeaningfulGaming', broccoliMode: 'hidden', lcdMode: 'game',
    inheritFromActId: '16', inheritLayoutAndProps: true, defaultSceneOverrides: {},
  },
  {
    id: '18', label: '第 18 幕', title: '倒叙与冲刺通关', bookMode: 'hidden',
    grasshopperMode: 'sprint', broccoliMode: 'hidden',
    lcdMode: 'sprintClear', rewindToCover: true, gameboyFinale: true,
    inheritFromActId: '1', inheritLayoutAndProps: true, defaultTextLayout: [], draftVersion: 3,
    defaultSceneOverrides: {
      cameraOffsetX: 2.0743, cameraOffsetY: 0.1945, cameraOffsetZ: -6.2289,
      cameraYawOffset: -0.31215, cameraPitchOffset: -0.0978, cameraFov: 33,
      cameraNoise: 0, parallaxStrength: 0, dofEnabled: false,
      vignette: 0.04, scrimOpacity: 0,
    },
  },
  {
    id: '19', label: '第 19 幕', title: '我反对！', bookMode: 'hidden',
    grasshopperMode: 'idle', broccoliMode: 'hidden',
    lcdMode: 'game', objectionShowcase: true,
    inheritFromActId: '18', defaultTextLayout: [], draftVersion: 1,
    defaultSceneOverrides: {},
  },
  {
    id: '20', label: '第 20 幕', title: 'Scroll Dive 演示', bookMode: 'hidden',
    grasshopperMode: 'idle', broccoliMode: 'hidden',
    lcdMode: 'game', scrollDiveDemo: true,
    inheritFromActId: '19', defaultTextLayout: [], draftVersion: 1,
    defaultSceneOverrides: {},
  },
  {
    id: '21', label: '第 21 幕', title: 'IMG_1356 演示', bookMode: 'hidden',
    grasshopperMode: 'idle', broccoliMode: 'hidden',
    lcdMode: 'game', videoShowcase21: true,
    inheritFromActId: '20', inheritLayoutAndProps: true, inheritTextUntilEdited: true, draftVersion: 2,
    defaultSceneOverrides: {},
  },
];

const presentation = await openPresentationStore(ACTS);
const stageEl = document.getElementById('presentation-stage');
const coverOverlay = document.getElementById('cover-overlay');
const scrimEl = document.querySelector('.editorial-scrim');
const act18EndingOverlayEl = document.getElementById('act18-ending-overlay');
const act19ObjectionOverlayEl = document.getElementById('act19-objection-overlay');
const act20ScrollDiveOverlayEl = document.getElementById('act20-scrolldive-overlay');
const act21VideoOverlayEl = document.getElementById('act21-video-overlay');

let currentActIndex = 0;
let currentActId = ACTS[0].id;
let gameboyRef = null;
let gameboyFinaleAct = null;
let act19Objection = null;
let act20ScrollDive = null;
let act21VideoShowcase = null;
let rewindAct = null;
let grasshopperRef = null;
let lastElapsedTime = 0;
let bookAct = null;
let broccoliAct = null;
let meadowCircleAct = null;
let meadowPlacards = null;
let propGizmo = null;
let selectedPropId = null;
let propGizmoMode = 'translate';
let currentActProps = {};
const PROP_HISTORY_LIMIT = 60;
const propHistoryByAct = new Map();
let gizmoDragBeforeProps = null;
let lastSliderHistoryMeta = null;
let impactShake = 0;
let snapCameraToTarget = null;
let startCameraTransition = null;
let pendingBookOpenReveal = null;
let pendingBroccoliLandReveal = null;
let pendingPlacardTouchdownReveal = null;
let pendingRewindReveal = null;

// =========================================================
// Canonical 3D Prop Group Registry
// Every editable 3D actor/prop + its attachments (signs, bubbles) is grouped
// under one semantic `id` so the user edits each logical entity as a single unit.
// =========================================================
const PROP_GROUPS = [
  {
    id: 'gameboy',
    getLabel: () => 'Game Boy 主机',
    isActiveInAct: () => Boolean(gameboyRef),
    getObject: () => gameboyRef?.group ?? null,
    getGizmoOrigin: (obj, tx, out) => {
      obj.updateMatrixWorld(true);
      return obj.localToWorld(out.set(0, 0.95, 0));
    },
  },
  {
    id: 'playerGrasshopper',
    getLabel: actDef => (actDef.grasshopperMode === 'idle' ? '游戏机旁的待机蚂蚱' : '玩游戏机蚂蚱'),
    isActiveInAct: () => Boolean(grasshopperRef),
    getObject: () => grasshopperRef?.group ?? null,
    getGizmoOrigin: (obj, tx, out) => {
      obj.updateMatrixWorld(true);
      obj.getWorldPosition(out);
      out.y += 0.52 * (tx?.scale ?? 1);
      return out;
    },
  },
  {
    id: 'book',
    getLabel: actDef => (actDef.bookMode === 'door' || actDef.bookMode === 'doorOpen' ? 'PULLSH 木门' : '精装书'),
    isActiveInAct: actDef => Boolean(bookAct) && actDef.bookMode !== 'hidden',
    getObject: () => bookAct?.bookGroup ?? null,
    getGizmoOrigin: (obj, tx, out) => {
      obj.updateMatrixWorld(true);
      return obj.localToWorld(out.set(0, 1.25, 0));
    },
  },
  {
    id: 'carrierL',
    getLabel: actDef => (actDef.grasshopperMode === 'idle' ? '左待机蚂蚱' : actDef.bookMode === 'fallen' ? '左蚂蚱（含举牌）' : '左搬运蚂蚱'),
    isActiveInAct: actDef => Boolean(bookAct) && actDef.bookMode !== 'hidden',
    getObject: () => bookAct?.carrierLGroup ?? null,
    getGizmoOrigin: (obj, tx, out) => {
      obj.updateMatrixWorld(true);
      obj.getWorldPosition(out);
      out.y += 0.45 * (tx?.scale ?? 1);
      return out;
    },
  },
  {
    id: 'carrierR',
    getLabel: actDef => (actDef.grasshopperMode === 'idle' ? '右待机蚂蚱' : actDef.rightSignMode ? '右蚂蚱（含举牌）' : '右搬运蚂蚱'),
    isActiveInAct: actDef => Boolean(bookAct) && actDef.bookMode !== 'hidden',
    getObject: () => bookAct?.carrierRGroup ?? null,
    getGizmoOrigin: (obj, tx, out) => {
      obj.updateMatrixWorld(true);
      obj.getWorldPosition(out);
      out.y += 0.45 * (tx?.scale ?? 1);
      return out;
    },
  },
  {
    id: 'broccoli',
    getLabel: () => '巧克力西兰花',
    isActiveInAct: actDef => Boolean(broccoliAct) && actDef.broccoliMode === 'active',
    getObject: () => broccoliAct?.broccoliHolder ?? null,
    getGizmoOrigin: (obj, tx, out) => {
      obj.updateMatrixWorld(true);
      return obj.localToWorld(out.set(0, 0.92, 0));
    },
  },
  ...MEADOW_PLACARDS.map(({ id, label, warning }) => ({
    id,
    getLabel: actDef => (warning && actDef.warningPlacard && actDef.warningPlacard !== 'printed'
      ? 'Four Orders of Design 展板' : label),
    isActiveInAct: actDef => Boolean(actDef.placardMode && (!warning || actDef.warningPlacard) && meadowPlacards?.getObject(id)),
    getObject: () => meadowPlacards?.getObject(id) ?? null,
    getGizmoOrigin: (obj, tx, out) => obj.getWorldPosition(out),
  })),
];

function getPropGroupDef(groupId) {
  return PROP_GROUPS.find(g => g.id === groupId) ?? null;
}

function getActivePropGroups(actDef = ACTS[currentActIndex]) {
  return PROP_GROUPS.filter(g => g.isActiveInAct(actDef));
}

function getPropTransformForCurrentAct(groupId) {
  return normalizePropTransform(currentActProps[groupId]);
}

function applyAllPropOverrides(propsMap, { instant = false } = {}) {
  gameboyRef?.setPropTransform(propsMap.gameboy, { instant });
  grasshopperRef?.setPropTransform(propsMap.playerGrasshopper, { instant });
  bookAct?.setProps(propsMap, { instant });
  broccoliAct?.setPropTransform(propsMap.broccoli, { instant });
  meadowPlacards?.setProps(propsMap, { instant });
}

function applyActControllers(actDef, { instant = false, props = currentActProps } = {}) {
  if (instant) {
    impactShake = 0;
    rewindAct?.cancel();
  } else if (rewindAct?.isActive()) {
    // Act 18's 0.8s rewind actively sequences the 3D controllers through historical key actions
    return;
  }
  gameboyRef?.setPropTransform(props.gameboy, { instant });
  grasshopperRef?.setPropTransform(props.playerGrasshopper, { instant });
  grasshopperRef?.setMode(actDef.grasshopperMode, { instant });
  gameboyRef?.setScreenMode(actDef.lcdMode, { instant });
  if (instant && gameboyFinaleAct) {
    if (actDef.gameboyFinale) {
      gameboyFinaleAct.enter({ instant: true });
    } else {
      gameboyFinaleAct.leave({ instant: true });
    }
    gameboyRef?.update(0, lastElapsedTime);
    snapCameraToTarget?.();
  }
  if (instant) {
    act19Objection?.setActive(Boolean(actDef.objectionShowcase), { instant: true });
    act20ScrollDive?.setActive(Boolean(actDef.scrollDiveDemo), { instant: true });
    act21VideoShowcase?.setActive(Boolean(actDef.videoShowcase21), { instant: true });
  } else if (actDef.videoShowcase21) {
    // Fade Act 21 cleanly over Act 20 / whichever overlay sits underneath (cleaned up once opaque)
    act21VideoShowcase?.setActive(true, { instant: false });
  } else if (actDef.scrollDiveDemo) {
    // If stepping backward from Act 21 -> Act 20, seat Act 20 underneath while Act 21 fades out
    const leavingAct21ToAct20 = Boolean(act21VideoShowcase?.isActive());
    act20ScrollDive?.setActive(true, { instant: leavingAct21ToAct20 });
    act21VideoShowcase?.setActive(false, { instant: false });
  } else {
    const leavingVideoToObjection = Boolean(
      (act20ScrollDive?.isActive() || act21VideoShowcase?.isActive()) && actDef.objectionShowcase
    );
    act19Objection?.setActive(Boolean(actDef.objectionShowcase), { instant: leavingVideoToObjection });
    act20ScrollDive?.setActive(false, { instant: false });
    act21VideoShowcase?.setActive(false, { instant: false });
  }
  bookAct?.setMode(actDef.bookMode, {
    instant,
    signMode: actDef.signMode,
    rightSignMode: actDef.rightSignMode,
    grasshopperMode: actDef.grasshopperMode,
    props,
  });
  broccoliAct?.setMode(actDef.broccoliMode, { instant, props: props.broccoli });
  meadowCircleAct?.setMode(actDef.meadowCircle, { instant, inner: actDef.innerMeadowCircle });
  meadowPlacards?.setMode(actDef.placardMode, { instant, props, warning: actDef.warningPlacard });
}

function getActBaseScene(actDef, fallbackScene) {
  if (actDef.inheritFromActId) {
    const parentSaved = presentation.getAct(actDef.inheritFromActId).scene;
    if (parentSaved) return parentSaved;
    const parentDef = ACTS.find(a => a.id === actDef.inheritFromActId);
    if (parentDef) return getActBaseScene(parentDef, fallbackScene);
  }
  return fallbackScene;
}

function getActDefaults(actDef, fallbackScene) {
  const baseScene = getActBaseScene(actDef, fallbackScene);
  const inherited = actDef.inheritLayoutAndProps ? presentation.getAct(actDef.inheritFromActId) : null;
  return {
    scene: { ...baseScene, ...actDef.defaultSceneOverrides },
    textLayout: actDef.defaultTextLayout ?? inherited?.textLayout ?? (actDef.id === '1' ? undefined : []),
    props: inherited?.props,
  };
}

function getActSavedOrDefault(actDef, fallbackScene) {
  const saved = presentation.getAct(actDef.id);
  const defaults = getActDefaults(actDef, fallbackScene);
  return {
    scene: saved.scene ?? defaults.scene,
    textLayout: saved.textLayout ?? defaults.textLayout,
    props: sanitizeActProps(saved.props ?? defaults.props),
    sceneDefaults: defaults.scene,
  };
}

const act1Data = presentation.getAct('1');
currentActProps = sanitizeActProps(act1Data.props);
const editableText = createEditableTextLayer(coverOverlay, {
  initialActId: '1',
  initialLayout: act1Data.textLayout,
  onSave: (layout, actId) => presentation.saveAct(actId, 'textLayout', layout),
});

function jumpToAct(actId) {
  const idx = ACTS.findIndex(a => a.id === String(actId));
  if (idx !== -1) setActIndex(idx, { instant: true });
}

const textPanel = createTextPanel(editableText, {
  acts: ACTS,
  initialActId: ACTS[0].id,
  onSelectAct: jumpToAct,
});

const roamKeys = new Set();
const ROAM_KEY_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyZ', 'KeyX', 'KeyC', 'KeyV']);
let roamShift = false;

let applySceneParams;

function getPropHistoryForAct(actId = currentActId) {
  const key = String(actId);
  let hist = propHistoryByAct.get(key);
  if (!hist) {
    hist = { undo: [], redo: [] };
    propHistoryByAct.set(key, hist);
  }
  return hist;
}

function propsEqual(a, b) {
  return JSON.stringify(sanitizeActProps(a)) === JSON.stringify(sanitizeActProps(b));
}

function pushPropHistory(actId, beforeProps, afterProps, { selectedId = selectedPropId, coalesceKey = null } = {}) {
  const before = sanitizeActProps(beforeProps);
  const after = sanitizeActProps(afterProps);
  if (propsEqual(before, after)) return;

  const hist = getPropHistoryForAct(actId);
  const now = performance.now();
  if (
    coalesceKey &&
    lastSliderHistoryMeta &&
    lastSliderHistoryMeta.actId === String(actId) &&
    lastSliderHistoryMeta.key === coalesceKey &&
    now - lastSliderHistoryMeta.time < 650 &&
    hist.undo.length > 0
  ) {
    hist.undo[hist.undo.length - 1].afterProps = after;
    lastSliderHistoryMeta.time = now;
    hist.redo.length = 0;
    return;
  }

  hist.undo.push({ beforeProps: before, afterProps: after, selectedId });
  if (hist.undo.length > PROP_HISTORY_LIMIT) hist.undo.shift();
  hist.redo.length = 0;
  lastSliderHistoryMeta = coalesceKey ? { actId: String(actId), key: coalesceKey, time: now } : null;
}

function restorePropHistory(redo = false) {
  const hist = getPropHistoryForAct(currentActId);
  const from = redo ? hist.redo : hist.undo;
  const to = redo ? hist.undo : hist.redo;
  if (from.length === 0) return false;
  const entry = from.pop();
  to.push(entry);
  lastSliderHistoryMeta = null;

  const nextProps = sanitizeActProps(redo ? entry.afterProps : entry.beforeProps);
  currentActProps = nextProps;
  applyAllPropOverrides(currentActProps, { instant: true });
  presentation.saveAct(currentActId, 'props', currentActProps);
  if (entry.selectedId && getPropGroupDef(entry.selectedId)?.isActiveInAct(ACTS[currentActIndex])) {
    selectedPropId = entry.selectedId;
  }
  syncPropEditorUI();
  return true;
}

function undoPropEdit() {
  return restorePropHistory(false);
}

function redoPropEdit() {
  return restorePropHistory(true);
}

function syncPropEditorUI() {
  const actDef = ACTS[currentActIndex];
  const activeGroups = getActivePropGroups(actDef);
  if (selectedPropId && !activeGroups.some(g => g.id === selectedPropId)) {
    selectedPropId = null;
  }
  const gizmoActive = Boolean(selectedPropId) && !tuningPanel.isRoaming();
  propGizmo?.setEnabled(gizmoActive);
  if (propGizmo && propGizmo.getMode() !== propGizmoMode) {
    propGizmo.setMode(propGizmoMode);
  }
  const hist = getPropHistoryForAct(currentActId);
  tuningPanel.setPropStudioState({
    groups: activeGroups.map(g => ({
      id: g.id,
      label: g.getLabel(actDef),
      modified: !isIdentityPropTransform(currentActProps[g.id]),
    })),
    selectedId: selectedPropId,
    mode: propGizmoMode,
    transform: selectedPropId ? getPropTransformForCurrentAct(selectedPropId) : null,
    hasNextAct: currentActIndex < ACTS.length - 1,
    canUndo: hist.undo.length > 0,
    canRedo: hist.redo.length > 0,
  });
}

function selectProp(groupId) {
  if (!groupId) {
    selectedPropId = null;
    syncPropEditorUI();
    return;
  }
  const actDef = ACTS[currentActIndex];
  const def = getPropGroupDef(groupId);
  if (!def || !def.isActiveInAct(actDef)) {
    selectedPropId = null;
  } else {
    selectedPropId = groupId;
  }
  syncPropEditorUI();
}

function setPropGizmoMode(nextMode) {
  if (nextMode !== 'translate' && nextMode !== 'rotate' && nextMode !== 'scale') return;
  propGizmoMode = nextMode;
  propGizmo?.setMode(propGizmoMode);
  syncPropEditorUI();
}

function updatePropTransform(groupId, nextTx, { save = true, recordHistory = false, coalesceKey = null } = {}) {
  const before = recordHistory ? structuredClone(currentActProps) : null;
  const normalized = normalizePropTransform(nextTx);
  const nextMap = { ...currentActProps };
  if (isIdentityPropTransform(normalized)) {
    delete nextMap[groupId];
  } else {
    nextMap[groupId] = normalized;
  }
  currentActProps = sanitizeActProps(nextMap);
  applyAllPropOverrides(currentActProps, { instant: true });
  if (recordHistory) {
    pushPropHistory(currentActId, before, currentActProps, { selectedId: groupId, coalesceKey });
  }
  if (save) {
    presentation.saveAct(currentActId, 'props', currentActProps);
  }
  syncPropEditorUI();
}

function resetPropTransform(groupId) {
  lastSliderHistoryMeta = null;
  updatePropTransform(groupId, createIdentityPropTransform(), { save: true, recordHistory: true });
}

function resetAllCurrentActProps() {
  lastSliderHistoryMeta = null;
  const before = structuredClone(currentActProps);
  currentActProps = {};
  applyAllPropOverrides(currentActProps, { instant: true });
  pushPropHistory(currentActId, before, currentActProps);
  presentation.saveAct(currentActId, 'props', currentActProps);
  syncPropEditorUI();
}

function copyPropTransformToNextAct(groupId) {
  if (currentActIndex >= ACTS.length - 1) return;
  const nextAct = ACTS[currentActIndex + 1];
  const beforeNext = sanitizeActProps(presentation.getAct(nextAct.id).props);
  const nextSaved = structuredClone(beforeNext);
  const tx = getPropTransformForCurrentAct(groupId);
  if (isIdentityPropTransform(tx)) {
    delete nextSaved[groupId];
  } else {
    nextSaved[groupId] = tx;
  }
  const cleanedNext = sanitizeActProps(nextSaved);
  pushPropHistory(nextAct.id, beforeNext, cleanedNext, { selectedId: groupId });
  presentation.saveAct(nextAct.id, 'props', cleanedNext);
}

const tuningPanel = createTuningPanel({
  acts: ACTS,
  initialActId: ACTS[0].id,
  initialActLabel: ACTS[0].label,
  initialParams: act1Data.scene,
  onApply: params => applySceneParams?.(params),
  onSave: (params, actId) => presentation.saveAct(actId, 'scene', params),
  onSelectAct: jumpToAct,
  onRoamChange: active => {
    if (!active) {
      roamKeys.clear();
      roamShift = false;
    }
    syncPropEditorUI();
  },
  onSelectProp: selectProp,
  onPropModeChange: setPropGizmoMode,
  onPropTransformChange: (groupId, nextTx) =>
    updatePropTransform(groupId, nextTx, { save: true, recordHistory: true, coalesceKey: `slider:${groupId}` }),
  onResetProp: resetPropTransform,
  onResetAllProps: resetAllCurrentActProps,
  onCopyPropToNextAct: copyPropTransformToNextAct,
  onUndoProp: undoPropEdit,
});
presentation.connectStatus(document.querySelectorAll('[data-project-save-status]'));

// Persist isolated per-act defaults for every registered act (without overwriting existing saved edits)
const act1ResolvedScene = tuningPanel.get();
presentation.initializeAct('1', {
  scene: act1ResolvedScene,
  textLayout: editableText.getView().items,
});
for (let i = 1; i < ACTS.length; i++) {
  const actDef = ACTS[i];
  const defaults = getActDefaults(actDef, act1ResolvedScene);
  presentation.initializeAct(
    actDef.id,
    actDef.inheritTextUntilEdited ? { ...defaults, textLayout: undefined } : defaults
  );
}

document.body.dataset.act = currentActId;

function setActIndex(nextIndex, { instant = false } = {}) {
  const clamped = Math.max(0, Math.min(ACTS.length - 1, nextIndex));
  if (clamped === currentActIndex && !instant) return;
  if (tuningPanel.isRoaming()) {
    tuningPanel.setRoaming(false);
  }
  const prevActDef = ACTS[currentActIndex];
  currentActIndex = clamped;
  const actDef = ACTS[currentActIndex];
  currentActId = actDef.id;

  document.body.dataset.act = currentActId;
  for (const act of ACTS) {
    document.body.classList.toggle(`is-act-${act.id}`, currentActId === act.id);
  }

  // Switch Scene Studio to the target act's completely isolated scene parameters & 3D prop overrides
  const prevFov = tuningPanel.get().cameraFov;
  const act1SceneNow = presentation.getAct('1').scene ?? act1ResolvedScene;
  const nextData = getActSavedOrDefault(actDef, act1SceneNow);
  currentActProps = nextData.props;
  tuningPanel.setActParams(actDef.id, nextData.scene, {
    label: actDef.label,
    defaults: nextData.sceneDefaults,
  });
  textPanel.setActiveAct(actDef.id, actDef.label);

  // Snap camera immediately on quick-jump; otherwise let the animation loop / rewind / finale transition smoothly
  if (instant) {
    rewindAct?.cancel();
    snapCameraToTarget?.();
  } else {
    startCameraTransition?.(prevActDef, actDef, { prevFov, nextData });
  }

  // Trigger act-specific 3D choreography, prop overrides & Game Boy LCD screen mode
  applyActControllers(actDef, { instant, props: currentActProps });
  syncPropEditorUI();

  // Transition the text layer to the target act's isolated textLayout
  pendingBookOpenReveal = null;
  pendingBroccoliLandReveal = null;
  pendingPlacardTouchdownReveal = null;
  pendingRewindReveal = null;

  const revealTargetText = editableText.setActLayout(actDef.id, nextData.textLayout, {
    instant,
    fallbackToDefaults: actDef.id === '1',
  });
  if (!revealTargetText) return;

  if (actDef.rewindToCover && rewindAct && !rewindAct.hasFinished()) {
    pendingRewindReveal = revealTargetText;
    return;
  }

  const waitForBookOpen = actDef.bookMode === 'open' || actDef.bookMode === 'doorOpen';
  const waitForBroccoliLand = actDef.broccoliMode === 'active';

  if (waitForBookOpen && bookAct && !bookAct.isOpen()) {
    pendingBookOpenReveal = revealTargetText;
    return;
  }
  if (waitForBroccoliLand && broccoliAct && !broccoliAct.hasLanded()) {
    pendingBroccoliLandReveal = revealTargetText;
    return;
  }
  if (actDef.placardMode && meadowPlacards && !meadowPlacards.hasTouchedDown()) {
    pendingPlacardTouchdownReveal = revealTargetText;
    return;
  }
  revealTargetText();
}

window.lusoryPresentation = {
  acts: ACTS,
  getActId: () => currentActId,
  goToAct(actId, options = {}) {
    const idx = ACTS.findIndex(a => a.id === String(actId));
    if (idx !== -1) setActIndex(idx, options);
  },
  jumpToAct,
  selectProp,
  setPropMode: setPropGizmoMode,
  getSelectedProp: () => selectedPropId,
  getPropMode: () => propGizmoMode,
  getActProps: () => structuredClone(currentActProps),
  getPropGroups: () => getActivePropGroups().map(g => ({ id: g.id, label: g.getLabel(ACTS[currentActIndex]) })),
  isAct6VideoPlaying: () => Boolean(bookAct?.isAct6VideoPlaying()),
  playAct6Video: () => bookAct?.playAct6Video(),
  resetAct6Video: () => bookAct?.resetAct6Video(),
};

// Capture-phase Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y for 3D Prop Editing (runs before editable-text.js)
window.addEventListener(
  'keydown',
  event => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || editableText.isEditing()) return;
    const command = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (!command || (event.code !== 'KeyZ' && event.code !== 'KeyY')) return;
    if (textPanel.isOpen() || isTypingTarget(event.target)) return;
    if (selectedPropId === null && !tuningPanel.isOpen()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const isRedo = event.shiftKey || event.code === 'KeyY';
    if (isRedo) redoPropEdit();
    else undoPropEdit();
  },
  true
);

window.addEventListener('keydown', event => {
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') roamShift = true;
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || editableText.isEditing()) return;

  // Camera Roam Mode takes priority over S/T/Escape shortcuts so WASD translates cleanly
  if (tuningPanel.isRoaming()) {
    if (event.code === 'Escape') {
      event.preventDefault();
      tuningPanel.setRoaming(false);
      return;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget(event.target)) {
      if (ROAM_KEY_CODES.has(event.code)) {
        event.preventDefault();
        roamKeys.add(event.code);
        return;
      }
    }
  }

  if (event.code === 'Escape') {
    if (textPanel.isOpen()) {
      event.preventDefault();
      textPanel.close();
      return;
    }
    if (tuningPanel.isOpen()) {
      event.preventDefault();
      tuningPanel.close();
      return;
    }
    if (selectedPropId !== null) {
      event.preventDefault();
      selectProp(null);
      return;
    }
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isTypingTarget(event.target)) return;

  // Unity-style 3D prop edit mode hotkeys (W = Translate, E = Rotate, R = Uniform Scale)
  if (!tuningPanel.isRoaming() && (selectedPropId !== null || tuningPanel.isOpen())) {
    if (event.code === 'KeyW') {
      event.preventDefault();
      setPropGizmoMode('translate');
      return;
    }
    if (event.code === 'KeyE') {
      event.preventDefault();
      setPropGizmoMode('rotate');
      return;
    }
    if (event.code === 'KeyR') {
      event.preventDefault();
      setPropGizmoMode('scale');
      return;
    }
  }

  // Slide navigation: ArrowRight, PageDown, or Space -> next act; ArrowLeft or PageUp -> previous act
  // In Act 6 (doorOpen), the first Next press starts the embedded right-page video; a second Next advances to Act 7.
  if (event.code === 'ArrowRight' || event.code === 'PageDown' || event.code === 'Space') {
    if (
      event.code === 'Space' &&
      event.target instanceof HTMLElement &&
      event.target.closest('button, a, summary, input, select, textarea, #text-drawer, #tuning-drawer')
    ) {
      return;
    }
    event.preventDefault();
    if (ACTS[currentActIndex]?.bookMode === 'doorOpen' && bookAct && !bookAct.isAct6VideoPlaying()) {
      bookAct.playAct6Video();
      return;
    }
    setActIndex(currentActIndex + 1);
    return;
  }
  if (event.code === 'ArrowLeft' || event.code === 'PageUp') {
    event.preventDefault();
    if (ACTS[currentActIndex]?.bookMode === 'doorOpen' && bookAct?.isAct6VideoPlaying()) {
      bookAct.resetAct6Video();
      return;
    }
    setActIndex(currentActIndex - 1);
    return;
  }

  if (event.code === 'KeyS') {
    event.preventDefault();
    textPanel.close();
    editableText.deselectAll();
    tuningPanel.toggle();
  } else if (event.code === 'KeyT') {
    event.preventDefault();
    tuningPanel.close();
    selectProp(null);
    textPanel.toggle();
  }
});

window.addEventListener('keyup', event => {
  if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') roamShift = false;
  roamKeys.delete(event.code);
});

window.addEventListener('blur', () => {
  roamKeys.clear();
  roamShift = false;
});

/**
 * Enables the custom land shadow layer on every solid shadow-casting mesh in an object tree.
 */
function enableHeroShadowLayer(root) {
  root.traverse((child) => {
    if (child.isMesh && child.castShadow) {
      child.layers.enable(SHADOW_LAYER);
    }
  });
}

/**
 * Designing Lusory Attitude — Interactive 3D Presentation Cover
 * Coordinates Three.js renderer, BotW-inspired sky/clouds/terrain/GPU grass/foliage,
 * 3D Tilt-Shift Miniature Photography post-processor (SSAO + optical bokeh DOF),
 * classic DMG-01 Game Boy, articulated Grasshopper FBX rig, and interactive grass parting.
 */
async function init() {
  const container = document.getElementById('scene-container');

  function getStageRect() {
    return (stageEl ?? container).getBoundingClientRect();
  }

  function clientToStageNDC(clientX, clientY) {
    const rect = getStageRect();
    const w = Math.max(rect.width, 1);
    const h = Math.max(rect.height, 1);
    const nx = ((clientX - rect.left) / w) * 2 - 1;
    const ny = -(((clientY - rect.top) / h) * 2 - 1);
    return {
      x: THREE.MathUtils.clamp(nx, -1, 1),
      y: THREE.MathUtils.clamp(ny, -1, 1),
      inside: nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1,
    };
  }

  const initialRect = getStageRect();
  const initW = Math.max(1, Math.round(initialRect.width || window.innerWidth));
  const initH = Math.max(1, Math.round(initialRect.height || initW / PRESENTATION_ASPECT));

  // 1. Renderer — crisp AA, cinematic ACES tone mapping for PBR heroes, soft PCF shadows
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(initW, initH, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  // 2. Scene & Macro-Lens Perspective Camera (strict 16:9 aspect locked to presentation stage)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    35,
    PRESENTATION_ASPECT,
    0.1,
    900
  );

  // 3. Bake procedural tileable sward & rock textures on the GPU once at startup
  const landTextures = bakeLandTextures(renderer);

  // 4. Atmosphere: BotW cerulean sky dome, drifting cumulus clouds, crisp daylight & custom shadow pass
  const atmosphere = createAtmosphere(scene, renderer);

  // 5. Open-world rolling terrain, distant eroded mountains, multi-LOD GPU grass, oaks, pines & mossy stones
  const environment = createEnvironment(landTextures, MEADOW_CIRCLE, INNER_MEADOW_CIRCLE);
  scene.add(environment.group);

  meadowCircleAct = createMeadowCircleAct(environment.setGrassCircleAmount, environment.setInnerGrassCircleAmount);
  meadowCircleAct.setMode(ACTS[currentActIndex].meadowCircle, {
    instant: true, inner: ACTS[currentActIndex].innerMeadowCircle,
  });

  // 6. Classic DMG-01 Game Boy planted vertically & reclined in the right-center meadow
  const gameboy = createGameBoy();
  gameboyRef = gameboy;
  gameboy.setPropTransform(currentActProps.gameboy, { instant: true });
  gameboy.setScreenMode(ACTS[currentActIndex].lcdMode, { instant: true });
  gameboyFinaleAct = createGameBoyFinaleAct(gameboy, act18EndingOverlayEl);
  if (ACTS[currentActIndex].gameboyFinale) {
    gameboyFinaleAct.enter({ instant: true });
    gameboy.update(0, 0);
  }
  act19Objection = createAct19Objection(act19ObjectionOverlayEl);
  if (ACTS[currentActIndex].objectionShowcase) {
    act19Objection.setActive(true, { instant: true });
  }
  act20ScrollDive = createAct20ScrollDive(act20ScrollDiveOverlayEl, {
    posterUrl: './assets/act20/01-before-dive.jpg',
  });
  if (ACTS[currentActIndex].scrollDiveDemo) {
    act20ScrollDive.setActive(true, { instant: true });
  }
  act21VideoShowcase = createAct20ScrollDive(act21VideoOverlayEl);
  if (ACTS[currentActIndex].videoShowcase21) {
    act21VideoShowcase.setActive(true, { instant: true });
  }
  enableHeroShadowLayer(gameboy.group);
  scene.add(gameboy.group);

  // 7. Load, articulate & pose user's `grasshopper.fbx` playing the Game Boy
  let grasshopper = null;
  try {
    grasshopper = await loadGrasshopper(gameboy, atmosphere.sunDirection);
    grasshopperRef = grasshopper;
    grasshopper.setPropTransform(currentActProps.playerGrasshopper, { instant: true });
    grasshopper.setMode(ACTS[currentActIndex].grasshopperMode, { instant: true });
    enableHeroShadowLayer(grasshopper.group);
    scene.add(grasshopper.group);

    // 7b. Act 3-10: Two carrier grasshoppers + openable hardcover / PULLSH door / fallen stage + signs
    bookAct = await createBookAct(
      grasshopper.assets,
      grasshopper.worldScale,
      () => grasshopper.glanceLeft(1.6)
    );
    enableHeroShadowLayer(bookAct.group);
    scene.add(bookAct.group);
    const actDef = ACTS[currentActIndex];
    bookAct.setMode(actDef.bookMode, {
      instant: true,
      signMode: actDef.signMode,
      rightSignMode: actDef.rightSignMode,
      grasshopperMode: actDef.grasshopperMode,
      props: currentActProps,
    });

    meadowPlacards = await createMeadowPlacards(bookAct.clonePlacard);
    enableHeroShadowLayer(meadowPlacards.group);
    scene.add(meadowPlacards.group);
    const meadowActDef = ACTS[currentActIndex];
    meadowPlacards.setMode(meadowActDef.placardMode, {
      instant: true, props: currentActProps, warning: meadowActDef.warningPlacard,
    });

    // 7c. Act 7-10: Chocolate-jacketed Cool Broccoli smashing in off-camera onto the open book
    broccoliAct = await createBroccoliAct(bookAct, camera, () => {
      impactShake = 1.0;
    });
    enableHeroShadowLayer(broccoliAct.group);
    scene.add(broccoliAct.group);
    broccoliAct.setMode(ACTS[currentActIndex].broccoliMode, {
      instant: true,
      props: currentActProps.broccoli,
    });
  } catch (err) {
    console.error('Failed to load grasshopper.fbx, Act 3-6 book, or Act 7 broccoli:', err);
  }

  // 7d. Unity-style 3-axis 3D Prop Gizmo rendered crisp on top of Tilt-Shift DOF
  const gizmoOriginTmp = new THREE.Vector3();
  propGizmo = createPropGizmo({
    domElement: renderer.domElement,
    camera,
    clientToStageNDC,
    getTargetState: () => {
      if (!selectedPropId) return null;
      const actDef = ACTS[currentActIndex];
      const def = getPropGroupDef(selectedPropId);
      if (!def || !def.isActiveInAct(actDef)) return null;
      const obj = def.getObject();
      if (!obj || !isHierarchyVisible(obj)) return null;
      const tx = getPropTransformForCurrentAct(selectedPropId);
      def.getGizmoOrigin(obj, tx, gizmoOriginTmp);
      return {
        visible: true,
        origin: gizmoOriginTmp,
        transform: tx,
      };
    },
    onDragStateChange: isDragging => {
      if (isDragging) {
        gizmoDragBeforeProps = structuredClone(currentActProps);
        lastSliderHistoryMeta = null;
      }
    },
    onTransformChange: nextTx => {
      if (selectedPropId) {
        updatePropTransform(selectedPropId, nextTx, { save: false });
      }
    },
    onTransformCommit: () => {
      if (gizmoDragBeforeProps !== null) {
        pushPropHistory(currentActId, gizmoDragBeforeProps, currentActProps, { selectedId: selectedPropId });
        gizmoDragBeforeProps = null;
      }
      presentation.saveAct(currentActId, 'props', currentActProps);
      syncPropEditorUI();
    },
  });
  syncPropEditorUI();

  // 8. Cinema-grade 3D Tilt-Shift Miniature Photography Post-Processor (SSAO + Linear Optical Bokeh DOF)
  const post = createTiltShiftPost(renderer, scene, camera);

  // Reveal scene smoothly once assets are initialized
  requestAnimationFrame(() => {
    document.body.classList.remove('is-loading');
  });

  // =========================================================
  // Cover Camera, Per-Act Roam Offset/Rotation & Mouse Parallax
  // =========================================================
  const coverCameraPosition = new THREE.Vector3(-0.78, 2.32, 6.55);
  const coverCameraTarget = new THREE.Vector3(0.08, 1.56, -0.14);
  const baseLookOffset = new THREE.Vector3().subVectors(coverCameraTarget, coverCameraPosition);
  const baseLookDist = baseLookOffset.length();
  const baseLookYaw = Math.atan2(baseLookOffset.x, baseLookOffset.z);
  const baseLookPitch = Math.asin(THREE.MathUtils.clamp(baseLookOffset.y / baseLookDist, -1, 1));
  const maxCameraPitch = 1.25;

  const cameraOffset = new THREE.Vector3(0, 0, 0);
  let cameraYawOffset = 0;
  let cameraPitchOffset = 0;
  const roamFwdXZ = new THREE.Vector3();
  const roamRightXZ = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  let baseCameraFov = 35.0;
  let userParallaxScale = 1.0;
  let cameraNoiseStrength = 0.35;
  let cameraCrane = null;

  function computeLookTargetFromOffsets(posVec, yawOff, pitchOff, outTarget) {
    const yaw = baseLookYaw + yawOff;
    const pitch = THREE.MathUtils.clamp(baseLookPitch + pitchOff, -maxCameraPitch, maxCameraPitch);
    const cp = Math.cos(pitch);
    outTarget.set(
      posVec.x + cp * Math.sin(yaw) * baseLookDist,
      posVec.y + Math.sin(pitch) * baseLookDist,
      posVec.z + cp * Math.cos(yaw) * baseLookDist
    );
    return outTarget;
  }

  const initialSceneParams = tuningPanel.get();
  cameraOffset.set(
    initialSceneParams.cameraOffsetX || 0,
    initialSceneParams.cameraOffsetY || 0,
    initialSceneParams.cameraOffsetZ || 0
  );
  cameraYawOffset = initialSceneParams.cameraYawOffset || 0;
  cameraPitchOffset = initialSceneParams.cameraPitchOffset || 0;
  const currentCamPos = coverCameraPosition.clone().add(cameraOffset);
  const currentLookAt = computeLookTargetFromOffsets(currentCamPos, cameraYawOffset, cameraPitchOffset, new THREE.Vector3());
  camera.position.copy(currentCamPos);
  camera.lookAt(currentLookAt);

  function computeCameraPoseFromScene(sceneParams) {
    const pos = new THREE.Vector3(
      coverCameraPosition.x + (sceneParams?.cameraOffsetX || 0),
      coverCameraPosition.y + (sceneParams?.cameraOffsetY || 0),
      coverCameraPosition.z + (sceneParams?.cameraOffsetZ || 0)
    );
    const tgt = computeLookTargetFromOffsets(
      pos,
      sceneParams?.cameraYawOffset || 0,
      sceneParams?.cameraPitchOffset || 0,
      new THREE.Vector3()
    );
    return {
      pos,
      dir: tgt.sub(pos).normalize(),
      fov: sceneParams?.cameraFov ?? 31.5,
    };
  }

  rewindAct = createRewindAct({
    getActSnapshot: actId => {
      const def = ACTS.find(a => a.id === String(actId)) ?? ACTS[0];
      const act1Now = presentation.getAct('1').scene ?? act1ResolvedScene;
      return getActSavedOrDefault(def, act1Now);
    },
    computeCameraPoseFromScene,
    controllers: () => ({
      gameboy: gameboyRef,
      grasshopper: grasshopperRef,
      bookAct,
      broccoliAct,
      meadowCircleAct,
      meadowPlacards,
    }),
  });

  snapCameraToTarget = () => {
    cameraCrane = null;
    rewindAct?.cancel();
    applyCameraFov();
    currentCamPos.set(
      coverCameraPosition.x + cameraOffset.x,
      coverCameraPosition.y + cameraOffset.y,
      coverCameraPosition.z + cameraOffset.z
    );
    computeLookTargetFromOffsets(currentCamPos, cameraYawOffset, cameraPitchOffset, currentLookAt);
    camera.position.copy(currentCamPos);
    camera.lookAt(currentLookAt);
    const snapRoll = ACTS[currentActIndex]?.gameboyFinale && gameboyRef ? gameboyRef.getScreenFrame().roll : 0;
    if (snapRoll !== 0) {
      camera.rotateZ(snapRoll);
    }
    camera.updateMatrixWorld();
  };

  startCameraTransition = (fromAct, toAct, { prevFov = camera.fov, nextData = null } = {}) => {
    const fromDir = currentLookAt.clone().sub(currentCamPos).normalize();
    const fromRoll = gameboyFinaleAct?.getRoll() ?? 0;

    // Seamless white-to-white transition between Act 18 (white GIF finale) and Act 19 ("我反对！" showcase)
    if (fromAct.gameboyFinale && toAct.objectionShowcase) {
      cameraCrane = null;
      if (rewindAct?.isActive()) {
        rewindAct.cancel();
        applyCameraFov();
      }
      // Keep Act 18's white backdrop seated cleanly underneath while Act 19 fades in over white
      gameboyFinaleAct?.enter({ instant: true });
      return;
    }
    if (fromAct.objectionShowcase && toAct.gameboyFinale) {
      cameraCrane = null;
      rewindAct?.cancel();
      // Seat Act 18's resting white + pixel GIF state underneath so Act 19 fades smoothly back to Act 18
      gameboyFinaleAct?.enter({ instant: true });
      snapCameraToTarget?.();
      return;
    }
    if (fromAct.objectionShowcase && (toAct.scrollDiveDemo || toAct.videoShowcase21)) {
      cameraCrane = null;
      return;
    }
    if ((fromAct.scrollDiveDemo || fromAct.videoShowcase21) && toAct.objectionShowcase) {
      cameraCrane = null;
      return;
    }
    if (
      (fromAct.scrollDiveDemo && toAct.videoShowcase21) ||
      (fromAct.videoShowcase21 && toAct.scrollDiveDemo)
    ) {
      cameraCrane = null;
      return;
    }
    if (fromAct.objectionShowcase && !toAct.objectionShowcase) {
      gameboyFinaleAct?.leave({ instant: true });
    }
    if ((fromAct.scrollDiveDemo || fromAct.videoShowcase21) && !toAct.scrollDiveDemo && !toAct.videoShowcase21) {
      gameboyFinaleAct?.leave({ instant: true });
    }

    // Entering merged Act 18 forward:
    //   1.60s 3D action rewind back to Act 1 cover shot -> 0.30s hold -> auto 1.00s Game Boy sprint-clear zoom!
    if (toAct.rewindToCover) {
      cameraCrane = null;
      gameboyFinaleAct?.leave({ instant: true });
      const act1Now = presentation.getAct('1').scene ?? act1ResolvedScene;
      const coverSnap = getActSavedOrDefault(ACTS[0], act1Now);
      const coverPose = computeCameraPoseFromScene(coverSnap.scene);
      scrimEl.style.opacity = '0';
      rewindAct?.start({
        fromPos: currentCamPos,
        fromDir,
        fromFov: prevFov,
        targetPos: coverPose.pos,
        targetDir: coverPose.dir,
        targetFov: coverPose.fov,
        targetData: coverSnap,
        sceneElapsed: lastElapsedTime,
        onComplete: toAct.gameboyFinale
          ? ({ pos, dir, fov }) => {
              // Ensure user overrides for Act 18 (if any) are applied cleanly as we launch into the 1.0s zoom
              gameboyRef?.setPropTransform(currentActProps.gameboy, { instant: true });
              grasshopperRef?.setPropTransform(currentActProps.playerGrasshopper, { instant: true });
              grasshopperRef?.setMode('sprint', { instant: false });
              gameboyRef?.setScreenMode('sprintClear', { instant: false });
              gameboyFinaleAct?.enter({
                instant: false,
                camPos: pos,
                camDir: dir,
                camRoll: 0,
                camFov: fov,
              });
            }
          : null,
      });
      return;
    }

    // Any other transition cancels an in-progress rewind/hold cleanly
    const wasRewinding = Boolean(rewindAct?.isActive());
    if (wasRewinding) {
      rewindAct.cancel();
      applyCameraFov();
    }

    if (toAct.gameboyFinale && !fromAct.gameboyFinale) {
      cameraCrane = null;
      gameboyFinaleAct?.enter({ instant: false, camPos: currentCamPos, camDir: fromDir, camRoll: fromRoll, camFov: prevFov });
      return;
    }
    if (fromAct.gameboyFinale && !toAct.gameboyFinale) {
      cameraCrane = null;
      if (wasRewinding) {
        gameboyFinaleAct?.leave({ instant: true });
      } else {
        gameboyFinaleAct?.leave({ instant: false, camPos: currentCamPos, camDir: fromDir, camRoll: fromRoll });
        return;
      }
    }
    if (fromAct.meadowCircle && toAct.meadowCircle) return;
    if (!fromAct.meadowCircle && !toAct.meadowCircle) {
      cameraCrane = null;
      return;
    }
    cameraCrane = {
      intoMeadow: Boolean(toAct.meadowCircle),
      time: 0,
      fromPosition: currentCamPos.clone(),
      fromDirection: fromDir,
    };
  };

  // Normalized mouse coordinates [-1..1] relative to the 16:9 stage for parallax and meadow cursor parting
  const pointer = {
    targetX: 0,
    targetY: 0,
    smoothX: 0,
    smoothY: 0,
    active: false,
    pushStrength: 0,
  };

  window.addEventListener('pointermove', (e) => {
    const ndc = clientToStageNDC(e.clientX, e.clientY);
    pointer.targetX = ndc.x;
    pointer.targetY = ndc.y;
    pointer.active = ndc.inside;
  });

  window.addEventListener('pointerleave', () => {
    pointer.targetX = 0;
    pointer.targetY = 0;
    pointer.active = false;
  });

  // Interactive delight: clicking directly on the 3D Grasshopper or Game Boy triggers a playful tap!
  const raycaster = new THREE.Raycaster();
  const clickNDC = new THREE.Vector2();
  const hoverNDC = new THREE.Vector2();
  const hoverRay = new THREE.Raycaster();
  const pushPos = new THREE.Vector3(0, -999, 0);

  renderer.domElement.addEventListener('pointerdown', (e) => {
    // 1. If a 3D prop is selected (even after hiding S drawer!), allow dragging its Unity gizmo handles
    if (selectedPropId && !tuningPanel.isRoaming() && propGizmo?.handlePointerDown(e)) {
      return;
    }

    const ndc = clientToStageNDC(e.clientX, e.clientY);
    if (!ndc.inside) return;
    clickNDC.set(ndc.x, ndc.y);
    raycaster.setFromCamera(clickNDC, camera);

    // 2. Selecting a 3D prop group by clicking is ONLY allowed while the S menu is open!
    if (tuningPanel.isOpen()) {
      if (tuningPanel.isRoaming()) return;
      const pickRoots = getActivePropGroups()
        .map(g => g.getObject())
        .filter(obj => obj && isHierarchyVisible(obj));
      const hits = raycaster.intersectObjects(pickRoots, true);
      let pickedGroupId = null;
      for (const hit of hits) {
        if (!isHierarchyVisible(hit.object)) continue;
        const gid = findPropGroupId(hit.object);
        if (gid) {
          pickedGroupId = gid;
          break;
        }
      }
      selectProp(pickedGroupId);
      return;
    }

    // 3. When S drawer is closed while a prop remains selected, do not switch selection or trigger poke
    if (selectedPropId !== null) {
      return;
    }

    // 4. Normal live-presentation interactive pokes/taps
    if (broccoliAct?.isActive()) {
      const brocHits = raycaster.intersectObject(broccoliAct.group, true);
      if (brocHits.length > 0) {
        broccoliAct.triggerPokeBounce();
        return;
      }
    }
    if (bookAct?.isActive()) {
      const bookHits = raycaster.intersectObject(bookAct.group, true);
      if (bookHits.length > 0) {
        bookAct.triggerStrainJolt();
        return;
      }
    }
    const interactables = grasshopper ? [gameboy.group, grasshopper.group] : [gameboy.group];
    const hits = raycaster.intersectObjects(interactables, true);
    if (hits.length > 0) {
      if (ACTS[currentActIndex]?.gameboyFinale) {
        gameboy.pressButton('A', 120);
      } else if (grasshopper) {
        grasshopper.triggerTap();
      }
    }
  });

  function applyCameraFov() {
    camera.aspect = PRESENTATION_ASPECT;
    camera.fov = baseCameraFov;
    camera.updateProjectionMatrix();
  }

  applySceneParams = p => {
    // Grass Meadow
    LAND_U.uGrassHeightScale.value = p.grassHeightScale;
    LAND_U.uGrassWidthScale.value = p.grassWidthScale;
    LAND_U.uGrassDensityScale.value = p.grassDensity;
    LAND_U.uGrassClumpAmt.value = p.grassClump;
    LAND_U.uWind.value = p.grassWind;
    LAND_U.uGrassGustGlow.value = p.grassGustGlow;
    LAND_U.uGrassBacklight.value = p.grassBacklight;
    LAND_PAL.root.copy(srgbVec3(p.grassRootColor));
    LAND_PAL.mid.copy(srgbVec3(p.grassMidColor));
    LAND_PAL.tipA.copy(srgbVec3(p.grassTipAColor));
    LAND_PAL.tipB.copy(srgbVec3(p.grassTipBColor));

    // Sky, Clouds, Sun & Aerial Atmosphere
    atmosphere.setSkyColors(p.skyZenithColor, p.skyHorizonColor);
    LAND_U.uCloudCover.value = p.cloudCover;
    LAND_U.uCloudSpeed.value = p.cloudSpeed;
    LAND_U.uGlare.value = p.sunGlare;
    atmosphere.setSunAngles(p.sunElevation, p.sunAzimuth);
    atmosphere.setSunAppearance(p.sunColor, p.sunIntensity);
    LAND_U.uFogDensity.value = p.fogDensity;
    LAND_U.uHazeFar.value = p.hazeFar;
    LAND_U.uVFog.value.set(p.valleyFogHeight, 6.5, p.valleyFogDensity);

    // Stylization & Shade Tint
    LAND_U.uToon.value = p.toonStrength;
    LAND_U.uShadeTint.value.copy(srgbVec3(p.shadeTintColor));

    // Tilt-Shift Lens DOF, Contact SSAO & Color Grading
    post.setOptions(p);
    cameraNoiseStrength = p.cameraNoise;

    // Camera & Scene Framing
    baseCameraFov = p.cameraFov;
    applyCameraFov();
    cameraOffset.set(p.cameraOffsetX || 0, p.cameraOffsetY || 0, p.cameraOffsetZ || 0);
    cameraYawOffset = p.cameraYawOffset || 0;
    cameraPitchOffset = p.cameraPitchOffset || 0;
    userParallaxScale = p.parallaxStrength;
    environment.setTreesVisible(p.treesVisible);
    environment.setRocksVisible(p.rocksVisible);
    scrimEl.style.opacity = String(p.scrimOpacity);
  };
  applySceneParams(tuningPanel.get());

  // Responsive Resize locked strictly to the 16:9 presentation stage
  function handleResize() {
    const rect = getStageRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    applyCameraFov();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    atmosphere.onResize();
    post.resize();
    act19Objection?.resize();
  }
  window.addEventListener('resize', handleResize);
  if (stageEl && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(handleResize).observe(stageEl);
  }
  handleResize();

  // Lightweight raymarch onto analytical terrain for smooth cursor grass parting
  function updateCursorGrassPush(dt) {
    let hit = false;
    if (
      pointer.active &&
      !tuningPanel.isOpen() &&
      !textPanel.isOpen() &&
      !propGizmo?.isDragging() &&
      !document.body.classList.contains('is-manipulating-text')
    ) {
      hoverNDC.set(pointer.targetX, pointer.targetY);
      hoverRay.setFromCamera(hoverNDC, camera);
      const o = hoverRay.ray.origin;
      const d = hoverRay.ray.direction;
      if (d.y < -0.02) {
        let prevT = 0.5;
        let prevDiff = o.y + d.y * prevT - getTerrainHeight(o.x + d.x * prevT, o.z + d.z * prevT);
        for (let t = 1.0; t <= 16.0; t += 0.75) {
          const px = o.x + d.x * t;
          const py = o.y + d.y * t;
          const pz = o.z + d.z * t;
          const diff = py - getTerrainHeight(px, pz);
          if (diff <= 0 && prevDiff > 0) {
            const frac = prevDiff / Math.max(prevDiff - diff, 1e-4);
            const hitT = prevT + (t - prevT) * frac;
            const hx = o.x + d.x * hitT;
            const hz = o.z + d.z * hitT;
            pushPos.x = damp(pushPos.x, hx, 12, dt);
            pushPos.z = damp(pushPos.z, hz, 12, dt);
            pushPos.y = getTerrainHeight(pushPos.x, pushPos.z);
            hit = true;
            break;
          }
          prevT = t;
          prevDiff = diff;
        }
      }
    }
    pointer.pushStrength = damp(pointer.pushStrength, hit ? 0.55 : 0, hit ? 8 : 4, dt);
    environment.pushUniform.set(pushPos.x, pushPos.y, pushPos.z, pointer.pushStrength);
  }

  // =========================================================
  // Main 60 FPS Animation Loop
  // =========================================================
  const clock = new THREE.Clock();
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();

  function animate() {
    requestAnimationFrame(animate);

    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    lastElapsedTime = elapsed;

    // Live WASD (+ QE) translation & ZX/CV rotation in Roam Mode
    const isRoamingNow = tuningPanel.isRoaming();
    if (isRoamingNow) {
      cameraCrane = null;
      gameboyFinaleAct?.cancelFlight();
    }
    if (isRoamingNow && roamKeys.size > 0) {
      const moveFwd = (roamKeys.has('KeyW') ? 1 : 0) - (roamKeys.has('KeyS') ? 1 : 0);
      const moveRight = (roamKeys.has('KeyD') ? 1 : 0) - (roamKeys.has('KeyA') ? 1 : 0);
      const moveUp = (roamKeys.has('KeyE') ? 1 : 0) - (roamKeys.has('KeyQ') ? 1 : 0);
      const turnYaw = (roamKeys.has('KeyZ') ? 1 : 0) - (roamKeys.has('KeyX') ? 1 : 0);
      const turnPitch = (roamKeys.has('KeyC') ? 1 : 0) - (roamKeys.has('KeyV') ? 1 : 0);

      if (moveFwd !== 0 || moveRight !== 0 || moveUp !== 0 || turnYaw !== 0 || turnPitch !== 0) {
        const rotSpeed = (roamShift ? 1.35 : 0.72) * dt;
        const nextYaw = cameraYawOffset + turnYaw * rotSpeed;
        const nextPitch = THREE.MathUtils.clamp(
          baseLookPitch + cameraPitchOffset + turnPitch * rotSpeed, -maxCameraPitch, maxCameraPitch
        ) - baseLookPitch;

        // Translate WASD relative to the current rotated horizontal facing direction!
        const activeYaw = baseLookYaw + nextYaw;
        roamFwdXZ.set(Math.sin(activeYaw), 0, Math.cos(activeYaw)).normalize();
        roamRightXZ.crossVectors(roamFwdXZ, upAxis).normalize();

        const horizLen = Math.hypot(moveFwd, moveRight);
        const normFwd = horizLen > 1e-4 ? moveFwd / horizLen : 0;
        const normRight = horizLen > 1e-4 ? moveRight / horizLen : 0;
        const speed = (roamShift ? 5.6 : 2.6) * dt;
        const nextX = THREE.MathUtils.clamp(
          cameraOffset.x + (roamFwdXZ.x * normFwd + roamRightXZ.x * normRight) * speed,
          -20,
          20
        );
        const maxRoamY = ACTS[currentActIndex].meadowCircle ? 20 : 8;
        const nextY = THREE.MathUtils.clamp(cameraOffset.y + moveUp * speed * 0.85, -1.8, maxRoamY);
        const nextZ = THREE.MathUtils.clamp(
          cameraOffset.z + (roamFwdXZ.z * normFwd + roamRightXZ.z * normRight) * speed,
          -20,
          20
        );
        cameraOffset.set(nextX, nextY, nextZ);
        cameraYawOffset = nextYaw;
        cameraPitchOffset = nextPitch;
        tuningPanel.setCameraOffset(nextX, nextY, nextZ, {
          yaw: nextYaw,
          pitch: nextPitch,
          save: true,
        });
      }
    }

    const freezeCameraMotion = isRoamingNow || Boolean(propGizmo?.isDragging());
    pointer.smoothX = damp(pointer.smoothX, freezeCameraMotion ? 0 : pointer.targetX * userParallaxScale, 3.6, dt);
    pointer.smoothY = damp(pointer.smoothY, freezeCameraMotion ? 0 : pointer.targetY * userParallaxScale, 3.6, dt);

    // Organic multi-octave handheld/macro lens noise so the shot feels alive even without input
    const nAmt = freezeCameraMotion ? 0 : cameraNoiseStrength;
    const noisePosX =
      (fbm2D(elapsed * 0.24, 1.37, 3) * 0.13 + Math.sin(elapsed * 0.41) * 0.032) * nAmt;
    const noisePosY =
      (fbm2D(elapsed * 0.27, 8.91, 3) * 0.085 + Math.cos(elapsed * 0.53) * 0.022) * nAmt;
    const noisePosZ = fbm2D(elapsed * 0.2, 17.43, 3) * 0.07 * nAmt;
    const noiseTargetX = fbm2D(elapsed * 0.31, 29.15, 3) * 0.055 * nAmt;
    const noiseTargetY = fbm2D(elapsed * 0.34, 41.73, 3) * 0.04 * nAmt;
    const noiseRoll = fbm2D(elapsed * 0.28, 53.61, 3) * 0.009 * nAmt;

    const basePosX = coverCameraPosition.x + cameraOffset.x;
    const basePosY = coverCameraPosition.y + cameraOffset.y;
    const basePosZ = coverCameraPosition.z + cameraOffset.z;
    desiredPos.set(
      basePosX + pointer.smoothX * 0.34 + noisePosX,
      basePosY + pointer.smoothY * 0.17 + noisePosY,
      basePosZ - Math.abs(pointer.smoothX) * 0.05 + noisePosZ
    );
    computeLookTargetFromOffsets(desiredPos, cameraYawOffset, cameraPitchOffset, desiredTarget);
    desiredTarget.x += pointer.smoothX * 0.07 + noiseTargetX;
    desiredTarget.y += pointer.smoothY * 0.045 + noiseTargetY;

    const rewindState = rewindAct
      ? rewindAct.update(dt, elapsed, baseLookDist, currentCamPos, currentLookAt, {
          isRoaming: isRoamingNow,
        })
      : { active: false, fov: null, scrimScale: 1, controllerDtScale: 1 };

    const finaleCam = gameboyFinaleAct
      ? gameboyFinaleAct.updateCamera(dt, desiredPos, desiredTarget, baseLookDist, currentCamPos, currentLookAt, {
          isRoaming: isRoamingNow,
          targetFov: baseCameraFov,
        })
      : { controlsCamera: false, roll: 0, fov: null };

    const activeFov = rewindState.active ? rewindState.fov : finaleCam.fov;
    if (activeFov !== null && activeFov !== undefined) {
      if (Math.abs(camera.fov - activeFov) > 1e-4) {
        camera.fov = activeFov;
        camera.updateProjectionMatrix();
      }
    } else if (Math.abs(camera.fov - baseCameraFov) > 1e-4) {
      applyCameraFov();
    }
    if (rewindState.active) {
      scrimEl.style.opacity = String((tuningPanel.get().scrimOpacity ?? 0) * rewindState.scrimScale);
    }

    if (rewindState.active) {
      // Handled by Act 18's 1.60s visual 3D action rewind + 0.30s cover hold
    } else if (finaleCam.controlsCamera) {
      // Handled seamlessly by Act 18's 1.00s Game Boy sprint-clear zoom / return choreography
    } else if (cameraCrane) {
      cameraCrane.time += dt;
      const u = Math.min(1, cameraCrane.time / MEADOW_CRANE_DURATION);
      const phase = cameraCrane.intoMeadow ? u : 1 - u;
      const travel = smoothstep(0, 0.86, phase);
      const lift = smoothstep(0.17, 1, phase);
      const tilt = smoothstep(0.14, 0.96, phase);
      const { fromPosition, fromDirection, intoMeadow } = cameraCrane;
      currentCamPos.lerpVectors(fromPosition, desiredPos, intoMeadow ? travel : 1 - travel);
      currentCamPos.y = THREE.MathUtils.lerp(fromPosition.y, desiredPos.y, intoMeadow ? lift : 1 - lift);

      // Interpolate the viewing direction separately from the forward travel and the rise.
      const desiredDirection = desiredTarget.sub(desiredPos).normalize();
      currentLookAt.lerpVectors(fromDirection, desiredDirection, intoMeadow ? tilt : 1 - tilt)
        .normalize().multiplyScalar(baseLookDist).add(currentCamPos);
      if (u === 1) cameraCrane = null;
    } else {
      const camLambda = isRoamingNow ? 14.0 : 4.6;
      const tgtLambda = isRoamingNow ? 14.0 : 5.0;
      currentCamPos.x = damp(currentCamPos.x, desiredPos.x, camLambda, dt);
      currentCamPos.y = damp(currentCamPos.y, desiredPos.y, camLambda, dt);
      currentCamPos.z = damp(currentCamPos.z, desiredPos.z, camLambda, dt);
      currentLookAt.x = damp(currentLookAt.x, desiredTarget.x, tgtLambda, dt);
      currentLookAt.y = damp(currentLookAt.y, desiredTarget.y, tgtLambda, dt);
      currentLookAt.z = damp(currentLookAt.z, desiredTarget.z, tgtLambda, dt);
    }

    // Subtle cinematic camera impact impulse when the broccoli slams onto the open book
    impactShake = Math.max(0, impactShake - dt * 3.1);
    const shakeEnv = isRoamingNow ? 0 : impactShake * impactShake;
    const shakeX = shakeEnv * Math.sin(elapsed * 58.0) * 0.055;
    const shakeY = shakeEnv * Math.cos(elapsed * 67.0) * 0.068;
    const shakeRoll = shakeEnv * Math.sin(elapsed * 51.0) * 0.016;

    camera.position.set(
      currentCamPos.x + shakeX,
      currentCamPos.y + shakeY,
      currentCamPos.z
    );
    camera.lookAt(currentLookAt);
    const totalRoll = (finaleCam.roll || 0) + noiseRoll + shakeRoll;
    if (totalRoll !== 0) {
      camera.rotateZ(totalRoll);
    }
    camera.updateMatrixWorld();

    // Update interactive diorama & open-world systems (accelerated during Act 18's 0.8s rewind!)
    const ctrlDt = dt * (rewindState.controllerDtScale || 1);
    gameboy.update(dt, elapsed);
    meadowCircleAct.update(ctrlDt);
    meadowPlacards?.update(ctrlDt);
    if (pendingPlacardTouchdownReveal && meadowPlacards?.hasTouchedDown()) {
      const reveal = pendingPlacardTouchdownReveal;
      pendingPlacardTouchdownReveal = null;
      reveal();
    }
    if (grasshopper) {
      grasshopper.update(dt, elapsed);
    }
    if (bookAct) {
      const editingCarrier = selectedPropId === 'carrierL' || selectedPropId === 'carrierR';
      bookAct.update(ctrlDt, elapsed, editingCarrier);
      environment.pushUniformA.copy(bookAct.grassPushL);
      environment.pushUniformB.copy(bookAct.grassPushR);
      if (pendingBookOpenReveal && bookAct.isOpen()) {
        const reveal = pendingBookOpenReveal;
        pendingBookOpenReveal = null;
        reveal();
      }
    }
    if (broccoliAct) {
      broccoliAct.update(ctrlDt, elapsed);
      if (pendingBroccoliLandReveal && broccoliAct.hasLanded()) {
        const reveal = pendingBroccoliLandReveal;
        pendingBroccoliLandReveal = null;
        reveal();
      }
    }
    if (pendingRewindReveal && rewindAct?.hasFinished() && !gameboyFinaleAct?.isTransitioning()) {
      scrimEl.style.opacity = String(tuningPanel.get().scrimOpacity ?? 0);
      const reveal = pendingRewindReveal;
      pendingRewindReveal = null;
      reveal();
    }
    updateCursorGrassPush(dt);
    act19Objection?.update(dt, { isRoaming: isRoamingNow });
    act20ScrollDive?.update(dt, { isRoaming: isRoamingNow });
    act21VideoShowcase?.update(dt, { isRoaming: isRoamingNow });
    if (act20ScrollDive?.isOpaque()) {
      if (act19Objection?.isActive()) act19Objection.setActive(false, { instant: true });
      if (gameboyFinaleAct?.isActive()) gameboyFinaleAct.leave({ instant: true });
    }
    if (act21VideoShowcase?.isOpaque()) {
      if (act20ScrollDive?.isActive()) act20ScrollDive.setActive(false, { instant: true });
      if (act19Objection?.isActive()) act19Objection.setActive(false, { instant: true });
      if (gameboyFinaleAct?.isActive()) gameboyFinaleAct.leave({ instant: true });
    }
    editableText.updateAmbient(dt, !textPanel.isOpen());
    atmosphere.update(elapsed, camera);
    environment.update(elapsed, camera);

    // Render dedicated land shadow map so Game Boy, Grasshopper & trees cast smooth shadows on terrain & grass
    atmosphere.renderShadows(scene);

    // Render main frame through 3D Tilt-Shift Bokeh DOF & Contact SSAO post-processor
    post.render();

    // Render crisp Unity-style 3-axis 3D Prop Gizmo on top (unaffected by DOF/SSAO)
    if (propGizmo) {
      propGizmo.render(renderer);
    }
  }

  animate();
}

init();
