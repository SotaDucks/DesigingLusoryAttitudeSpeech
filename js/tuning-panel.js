/**
 * Right-side Scene Studio tuning drawer (toggled by pressing `S`).
 * Exposes all grass, tilt-shift DOF, SSAO, sky/clouds, sun, fog, color grading,
 * and camera/scene parameters in real time with 1-click presets, per-item reset,
 * project persistence, and JSON copy/export.
 */

const STORAGE_KEY = 'lusory_scene_params_v3';
const LEGACY_STORAGE_KEY = 'lusory_scene_params_v2';

export const DEFAULT_PARAMS = {
  // 1. Grass Meadow
  grassHeightScale: 2.4,
  grassWidthScale: 2.2,
  grassDensity: 1.5,
  grassClump: 1.17,
  grassWind: 0.21,
  grassGustGlow: 0.72,
  grassBacklight: 1.04,
  grassRootColor: '#3e572e',
  grassMidColor: '#213607',
  grassTipAColor: '#98e189',
  grassTipBColor: '#144d2f',

  // 2. Tilt-Shift Lens & Depth of Field + Contact SSAO
  dofEnabled: true,
  bokehRadius: 1.64,
  focusOffset: 0.5,
  focusNearPad: 0.95,
  focusFarPad: 3.55,
  nearFalloff: 4.05,
  farFalloff: 12.75,
  skyBlur: 1.0,
  tiltEdgeBoost: 0.61,
  tiltCenterY: 0.53,
  bokehHighlight: 1.65,
  heroFocusLock: 1.0,
  aoStrength: 0.69,
  aoRadius: 0.52,
  cameraNoise: 0.35,

  // 3. Sky, Clouds, Sun & Aerial Atmosphere
  skyZenithColor: '#0f2e4d',
  skyHorizonColor: '#022836',
  cloudCover: 0.48,
  cloudSpeed: 1.0,
  sunGlare: 0.85,
  sunElevation: 34.0,
  sunAzimuth: -29.0,
  sunColor: '#145756',
  sunIntensity: 0.84,
  fogDensity: 0.0138,
  hazeFar: 0.68,
  valleyFogDensity: 0.0038,
  valleyFogHeight: 3.1,

  // 4. Overall Color Grading & Stylization
  toonStrength: 0.61,
  shadeTintColor: '#e3f5ff',
  exposure: 1.01,
  saturation: 1.05,
  contrast: 1.06,
  temperature: 0.005,
  tint: 0.005,
  highlightsWarm: 1.0,
  shadowsCool: 1.0,
  vignette: 0.22,

  // 5. Camera & Scene Framing
  cameraFov: 31.5,
  cameraOffsetX: 0.0,
  cameraOffsetY: 0.0,
  cameraOffsetZ: 0.0,
  cameraYawOffset: 0.0,
  cameraPitchOffset: 0.0,
  parallaxStrength: 1.7,
  treesVisible: false,
  rocksVisible: false,
  scrimOpacity: 1.0,
};

export const PRESETS = {
  botwMiniature: {
    label: '我的默认',
    values: { ...DEFAULT_PARAMS },
  },
  extremeTiltShift: {
    label: '极致移轴',
    values: {
      ...DEFAULT_PARAMS,
      grassHeightScale: 0.88,
      bokehRadius: 1.55,
      focusNearPad: 0.85,
      focusFarPad: 0.9,
      nearFalloff: 2.1,
      farFalloff: 7.2,
      skyBlur: 0.96,
      tiltEdgeBoost: 0.62,
      bokehHighlight: 2.35,
      aoStrength: 0.78,
      aoRadius: 0.58,
      saturation: 1.15,
      contrast: 1.06,
      vignette: 0.28,
    },
  },
  goldenAfternoon: {
    label: '金色午后',
    values: {
      ...DEFAULT_PARAMS,
      grassRootColor: '#47612d',
      grassMidColor: '#7b9740',
      grassTipAColor: '#ecd578',
      grassTipBColor: '#c2c863',
      skyZenithColor: '#4c79b5',
      skyHorizonColor: '#e9d8be',
      cloudCover: 0.54,
      sunGlare: 1.35,
      sunElevation: 22.0,
      sunAzimuth: 36.0,
      sunColor: '#ffd996',
      sunIntensity: 1.12,
      fogDensity: 0.0048,
      valleyFogDensity: 0.0068,
      shadeTintColor: '#d7e4f8',
      temperature: 0.1,
      highlightsWarm: 1.55,
      shadowsCool: 1.15,
      saturation: 1.11,
      bokehRadius: 1.2,
    },
  },
  morningDew: {
    label: '清新晨露',
    values: {
      ...DEFAULT_PARAMS,
      grassHeightScale: 0.94,
      grassRootColor: '#3f6d3d',
      grassMidColor: '#6aa356',
      grassTipAColor: '#cce08c',
      grassTipBColor: '#98cb72',
      skyZenithColor: '#5c9cd1',
      skyHorizonColor: '#d9edf2',
      cloudCover: 0.42,
      sunElevation: 38.0,
      sunAzimuth: 58.0,
      sunColor: '#fff9ea',
      sunIntensity: 1.04,
      fogDensity: 0.0052,
      valleyFogDensity: 0.0095,
      valleyFogHeight: 2.4,
      shadeTintColor: '#dff7ff',
      temperature: -0.05,
      exposure: 1.09,
      saturation: 1.04,
      bokehRadius: 1.05,
    },
  },
  crispVista: {
    label: '澄澈广景',
    values: {
      ...DEFAULT_PARAMS,
      bokehRadius: 0.42,
      focusNearPad: 1.8,
      focusFarPad: 3.2,
      farFalloff: 24.0,
      skyBlur: 0.25,
      tiltEdgeBoost: 0.12,
      aoStrength: 0.48,
      vignette: 0.12,
      saturation: 1.04,
    },
  },
};

const SECTIONS = [
  {
    id: 'grass',
    title: '草地参数',
    subtitle: 'Grass Meadow',
    open: true,
    controls: [
      { key: 'grassHeightScale', label: '草叶长短', type: 'range', min: 0.25, max: 2.4, step: 0.01 },
      { key: 'grassWidthScale', label: '草叶粗细', type: 'range', min: 0.4, max: 2.2, step: 0.01 },
      { key: 'grassDensity', label: '草地密度', type: 'range', min: 0.1, max: 1.5, step: 0.01 },
      { key: 'grassClump', label: '草丛高低起伏', type: 'range', min: 0.0, max: 1.6, step: 0.01 },
      { key: 'grassWind', label: '微风风力', type: 'range', min: 0.0, max: 1.5, step: 0.01 },
      { key: 'grassGustGlow', label: '风浪亮带', type: 'range', min: 0.0, max: 2.0, step: 0.02 },
      { key: 'grassBacklight', label: '草尖逆光透亮', type: 'range', min: 0.0, max: 2.0, step: 0.02 },
      { key: 'grassRootColor', label: '草根深绿', type: 'color' },
      { key: 'grassMidColor', label: '草身主绿', type: 'color' },
      { key: 'grassTipAColor', label: '受光草尖 (暖)', type: 'color' },
      { key: 'grassTipBColor', label: '过渡草尖 (嫩)', type: 'color' },
    ],
  },
  {
    id: 'dof',
    title: '移轴镜头 & 景深',
    subtitle: 'Tilt-Shift Lens',
    open: true,
    controls: [
      { key: 'dofEnabled', label: '启用移轴景深', type: 'checkbox' },
      { key: 'bokehRadius', label: '虚化强度 (光圈)', type: 'range', min: 0.0, max: 2.4, step: 0.02 },
      { key: 'focusOffset', label: '焦点前后偏移', type: 'range', min: -3.0, max: 4.0, step: 0.05 },
      { key: 'focusNearPad', label: '前景清晰范围', type: 'range', min: 0.1, max: 3.5, step: 0.05 },
      { key: 'focusFarPad', label: '背景清晰范围', type: 'range', min: 0.1, max: 6.0, step: 0.05 },
      { key: 'nearFalloff', label: '前景虚化过渡', type: 'range', min: 0.6, max: 6.0, step: 0.05 },
      { key: 'farFalloff', label: '背景虚化过渡', type: 'range', min: 2.0, max: 35.0, step: 0.25 },
      { key: 'skyBlur', label: '天空与远山虚化', type: 'range', min: 0.0, max: 1.0, step: 0.01 },
      { key: 'tiltEdgeBoost', label: '上下移轴斜切感', type: 'range', min: 0.0, max: 1.2, step: 0.01 },
      { key: 'tiltCenterY', label: '清晰带垂直位置', type: 'range', min: 0.15, max: 0.85, step: 0.01 },
      { key: 'bokehHighlight', label: '焦外高光光斑', type: 'range', min: 0.0, max: 3.5, step: 0.05 },
      { key: 'heroFocusLock', label: '主角锐利锁定', type: 'range', min: 0.0, max: 1.0, step: 0.01 },
      { key: 'aoStrength', label: '接触阴影 (SSAO)', type: 'range', min: 0.0, max: 1.3, step: 0.01 },
      { key: 'aoRadius', label: '接触阴影半径', type: 'range', min: 0.15, max: 1.4, step: 0.01 },
      { key: 'cameraNoise', label: '镜头噪声 (自然晃动)', type: 'range', min: 0.0, max: 2.0, step: 0.02 },
    ],
  },
  {
    id: 'sky',
    title: '天空、太阳与大气',
    subtitle: 'Sky & Atmosphere',
    open: true,
    controls: [
      { key: 'skyZenithColor', label: '天顶颜色', type: 'color' },
      { key: 'skyHorizonColor', label: '地平线 / 雾色', type: 'color' },
      { key: 'cloudCover', label: '云层覆盖量', type: 'range', min: 0.0, max: 0.95, step: 0.01 },
      { key: 'cloudSpeed', label: '云层飘动速度', type: 'range', min: 0.0, max: 3.0, step: 0.05 },
      { key: 'sunGlare', label: '太阳光晕眩光', type: 'range', min: 0.0, max: 2.0, step: 0.02 },
      { key: 'sunElevation', label: '太阳高度角 (°)', type: 'range', min: 12, max: 78, step: 0.5 },
      { key: 'sunAzimuth', label: '太阳方位角 (°)', type: 'range', min: -180, max: 180, step: 1 },
      { key: 'sunColor', label: '阳光颜色', type: 'color' },
      { key: 'sunIntensity', label: '阳光亮度', type: 'range', min: 0.4, max: 1.8, step: 0.01 },
      { key: 'fogDensity', label: '空气透视浓度', type: 'range', min: 0.0, max: 0.015, step: 0.0002 },
      { key: 'hazeFar', label: '远山蓝雾强度', type: 'range', min: 0.0, max: 1.0, step: 0.01 },
      { key: 'valleyFogDensity', label: '山谷雾浓度', type: 'range', min: 0.0, max: 0.02, step: 0.0002 },
      { key: 'valleyFogHeight', label: '山谷雾高度', type: 'range', min: -3.0, max: 10.0, step: 0.1 },
    ],
  },
  {
    id: 'grade',
    title: '整体色调与画风',
    subtitle: 'Color Grading',
    open: true,
    controls: [
      { key: 'toonStrength', label: '卡通明暗 (3渲2)', type: 'range', min: 0.0, max: 1.0, step: 0.01 },
      { key: 'shadeTintColor', label: '阴影偏色', type: 'color' },
      { key: 'exposure', label: '画面总曝光', type: 'range', min: 0.65, max: 1.55, step: 0.01 },
      { key: 'saturation', label: '整体饱和度', type: 'range', min: 0.4, max: 1.6, step: 0.01 },
      { key: 'contrast', label: '微缩对比度', type: 'range', min: 0.72, max: 1.38, step: 0.01 },
      { key: 'temperature', label: '色温 (冷 ↔ 暖)', type: 'range', min: -0.3, max: 0.3, step: 0.005 },
      { key: 'tint', label: '色调 (绿 ↔ 品红)', type: 'range', min: -0.25, max: 0.25, step: 0.005 },
      { key: 'highlightsWarm', label: '高光暖调分离', type: 'range', min: 0.0, max: 2.0, step: 0.02 },
      { key: 'shadowsCool', label: '暗部冷调分离', type: 'range', min: 0.0, max: 2.0, step: 0.02 },
      { key: 'vignette', label: '镜头暗角', type: 'range', min: 0.0, max: 0.65, step: 0.01 },
    ],
  },
  {
    id: 'scene',
    title: '镜头与画面构图',
    subtitle: 'Camera & Scene',
    open: true,
    controls: [
      { key: 'cameraFov', label: '镜头视角 (FOV°)', type: 'range', min: 22, max: 54, step: 0.5 },
      { key: 'parallaxStrength', label: '鼠标视差幅度', type: 'range', min: 0.0, max: 2.0, step: 0.05 },
      { key: 'treesVisible', label: '显示远景树木', type: 'checkbox' },
      { key: 'rocksVisible', label: '显示苔藓石块', type: 'checkbox' },
      { key: 'scrimOpacity', label: '左侧画面柔光', type: 'range', min: 0.0, max: 1.0, step: 0.02 },
    ],
  },
];

function formatNumber(val, step) {
  if (step >= 1) return String(Math.round(val));
  if (step >= 0.1) return Number(val).toFixed(1);
  if (step >= 0.01) return Number(val).toFixed(2);
  if (step >= 0.001) return Number(val).toFixed(3);
  return Number(val).toFixed(4);
}

function normalizeParams(projectParams, fallbackBase = DEFAULT_PARAMS) {
  const merged = { ...DEFAULT_PARAMS, ...fallbackBase };
  for (const k of Object.keys(DEFAULT_PARAMS)) {
    if (typeof projectParams?.[k] === typeof DEFAULT_PARAMS[k]) {
      merged[k] = projectParams[k];
    }
  }
  return merged;
}

function loadSavedParams(projectParams) {
  try {
    const parsed = projectParams ?? JSON.parse(localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY));
    return normalizeParams(parsed, DEFAULT_PARAMS);
  } catch {
    return { ...DEFAULT_PARAMS };
  }
}

/**
 * Mounts the right-side studio tuning drawer (toggled via `S`).
 * Supports isolated per-act scene parameter sets (`setActParams`) so editing
 * Act 2 / Act 3 / Act 4 never interferes with Act 1 or any other act.
 */
export function createTuningPanel({
  initialParams,
  acts = [],
  initialActId = '1',
  initialActLabel = '第 1 幕',
  onApply,
  onSave,
  onRoamChange,
  onSelectAct,
  onSelectProp = () => {},
  onPropModeChange = () => {},
  onPropTransformChange = () => {},
  onResetProp = () => {},
  onResetAllProps = () => {},
  onCopyPropToNextAct = () => {},
  onUndoProp = () => {},
}) {
  let currentActId = String(initialActId);
  let currentActLabel = initialActLabel;
  let actDefaults = { ...DEFAULT_PARAMS };
  const state = loadSavedParams(initialParams);
  let isOpen = false;
  let isRoaming = false;

  const panel = document.createElement('aside');
  panel.className = 'tuning-drawer';
  panel.id = 'tuning-drawer';
  panel.setAttribute('aria-label', 'Scene Studio Parameters');
  panel.setAttribute('aria-hidden', 'true');
  panel.inert = true;

  // Isolate pointer & wheel events inside drawer from triggering 3D canvas interactions
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  panel.addEventListener('pointermove', (e) => e.stopPropagation());
  panel.addEventListener('wheel', (e) => e.stopPropagation());

  // === Sticky Header ===
  const header = document.createElement('div');
  header.className = 'tuning-header';
  header.innerHTML = `
    <div class="tuning-title-wrap">
      <div class="tuning-title">Scene Studio <span class="act-badge" data-act-badge>${initialActLabel}</span></div>
      <div class="tuning-hint">按 <kbd>S</kbd> 收起 · 双击名称重置单项</div>
      <p class="tuning-save-status" data-project-save-status role="status"></p>
    </div>
    <div class="tuning-header-actions">
      <button type="button" class="tuning-btn" data-action="copy" title="复制当前幕 JSON 参数">复制</button>
      <button type="button" class="tuning-btn" data-action="reset" title="恢复当前幕默认参数">重置</button>
      <button type="button" class="tuning-close" data-action="close" aria-label="关闭调参面板">×</button>
    </div>
  `;
  const actBadge = header.querySelector('[data-act-badge]');
  panel.appendChild(header);

  // === Quick Act Jump Bar ===
  const actButtons = new Map();
  if (acts.length > 0) {
    const actSwitcher = document.createElement('div');
    actSwitcher.className = 'act-switcher';
    actSwitcher.innerHTML = `
      <div class="act-switcher-head">
        <span>幕次快速跳转</span>
        <span>共 ${acts.length} 幕 · 点击直达</span>
      </div>
      <div class="act-switcher-grid" role="group" aria-label="切换演讲幕次"></div>
    `;
    const actGrid = actSwitcher.querySelector('.act-switcher-grid');
    for (const act of acts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'act-switch-btn';
      btn.dataset.actId = String(act.id);
      btn.textContent = act.label;
      btn.title = act.title ? `${act.label} · ${act.title}（点击直接跳转）` : `${act.label}（点击直接跳转）`;
      btn.addEventListener('click', () => {
        onSelectAct?.(act.id);
        btn.blur();
      });
      actGrid.appendChild(btn);
      actButtons.set(String(act.id), btn);
    }
    panel.appendChild(actSwitcher);
  }

  function syncActButtons(activeId) {
    const targetId = String(activeId);
    for (const [id, btn] of actButtons) {
      const active = id === targetId;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    }
  }
  syncActButtons(currentActId);

  // === Preset Pills Bar ===
  const presetBar = document.createElement('div');
  presetBar.className = 'tuning-presets';
  const presetButtons = new Map();
  for (const [id, preset] of Object.entries(PRESETS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tuning-preset-pill';
    btn.textContent = preset.label;
    btn.addEventListener('click', () => applyPreset(id));
    presetBar.appendChild(btn);
    presetButtons.set(id, btn);
  }
  panel.appendChild(presetBar);

  // === Scrollable Controls Body ===
  const body = document.createElement('div');
  body.className = 'tuning-body';
  panel.appendChild(body);

  const inputMap = new Map();
  let roamBtn = null;
  let roamResetBtn = null;
  let roamCoordsEl = null;

  // === Top Section: 3D Prop Grouping & Unity Gizmo Studio ===
  const propDetails = document.createElement('details');
  propDetails.className = 'tuning-section prop-studio-section';
  propDetails.open = true;
  propDetails.innerHTML = `
    <summary class="tuning-section-header">
      <span class="tuning-section-title">3D 物体微调</span>
      <span class="tuning-section-sub">Prop Studio · W/E/R</span>
    </summary>
    <div class="tuning-controls prop-studio-controls">
      <div class="prop-studio-hint">打开 <kbd>S</kbd> 时点击画面选中物体组 · 选中后可按 <kbd>S</kbd> 隐藏菜单全局微调</div>
      <div class="prop-group-list" data-prop-group-list role="group" aria-label="当前幕 3D 物体组"></div>
      <div class="prop-mode-row" data-prop-mode-row>
        <button type="button" class="prop-mode-btn is-active" data-prop-mode="translate"><kbd>W</kbd> 平移</button>
        <button type="button" class="prop-mode-btn" data-prop-mode="rotate"><kbd>E</kbd> 旋转</button>
        <button type="button" class="prop-mode-btn" data-prop-mode="scale"><kbd>R</kbd> 等比缩放</button>
      </div>
      <div class="prop-inspector" data-prop-inspector hidden>
        <div class="prop-inspector-sliders" data-prop-sliders></div>
        <div class="prop-inspector-actions">
          <button type="button" class="tuning-btn" data-prop-action="reset-one">重置此组</button>
          <button type="button" class="tuning-btn" data-prop-action="copy-next" title="将此物体组的微调复制到下一幕">同步下一幕</button>
          <button type="button" class="tuning-btn" data-prop-action="deselect">取消选中</button>
        </div>
      </div>
      <div class="prop-footer-actions" data-prop-footer hidden>
        <button type="button" class="tuning-btn prop-reset-all-btn" data-prop-action="reset-all">重置本幕全部 3D 物体</button>
      </div>
    </div>
  `;
  body.appendChild(propDetails);

  const propGroupListEl = propDetails.querySelector('[data-prop-group-list]');
  const propModeButtons = Array.from(propDetails.querySelectorAll('[data-prop-mode]'));
  const propInspectorEl = propDetails.querySelector('[data-prop-inspector]');
  const propSlidersEl = propDetails.querySelector('[data-prop-sliders]');
  const propFooterEl = propDetails.querySelector('[data-prop-footer]');
  const propCopyNextBtn = propDetails.querySelector('[data-prop-action="copy-next"]');

  const RAD_TO_DEG = 180 / Math.PI;
  const DEG_TO_RAD = Math.PI / 180;
  const PROP_SLIDER_DEFS = [
    { key: 'dx', label: '位置 X', axisClass: 'axis-x', min: -8, max: 8, step: 0.02, def: 0, fmt: v => v.toFixed(2) },
    { key: 'dy', label: '位置 Y', axisClass: 'axis-y', min: -3, max: 5, step: 0.02, def: 0, fmt: v => v.toFixed(2) },
    { key: 'dz', label: '位置 Z', axisClass: 'axis-z', min: -8, max: 8, step: 0.02, def: 0, fmt: v => v.toFixed(2) },
    { key: 'rx', label: '旋转 X', axisClass: 'axis-x', min: -180, max: 180, step: 1, def: 0, deg: true, fmt: v => `${Math.round(v)}°` },
    { key: 'ry', label: '旋转 Y', axisClass: 'axis-y', min: -180, max: 180, step: 1, def: 0, deg: true, fmt: v => `${Math.round(v)}°` },
    { key: 'rz', label: '旋转 Z', axisClass: 'axis-z', min: -180, max: 180, step: 1, def: 0, deg: true, fmt: v => `${Math.round(v)}°` },
    { key: 'scale', label: '等比缩放', axisClass: 'axis-u', min: 0.25, max: 3.0, step: 0.01, def: 1, fmt: v => `${v.toFixed(2)}×` },
  ];

  let propStudioState = {
    groups: [],
    selectedId: null,
    mode: 'translate',
    transform: null,
    hasNextAct: false,
    canUndo: false,
    canRedo: false,
  };

  const propSliderInputs = new Map();
  for (const def of PROP_SLIDER_DEFS) {
    const row = document.createElement('div');
    row.className = 'tuning-row tuning-row-range prop-slider-row';
    const top = document.createElement('div');
    top.className = 'tuning-row-top';
    const labelEl = document.createElement('label');
    labelEl.className = `tuning-label ${def.axisClass}`;
    labelEl.htmlFor = `prop-ctrl-${def.key}`;
    labelEl.textContent = def.label;
    labelEl.title = '双击恢复默认';
    labelEl.addEventListener('dblclick', () => {
      if (!propStudioState.selectedId || !propStudioState.transform) return;
      const next = { ...propStudioState.transform, [def.key]: def.def };
      onPropTransformChange(propStudioState.selectedId, next);
    });
    const valEl = document.createElement('span');
    valEl.className = 'tuning-value';
    top.append(labelEl, valEl);

    const input = document.createElement('input');
    input.id = labelEl.htmlFor;
    input.type = 'range';
    input.className = 'tuning-range';
    input.min = String(def.min);
    input.max = String(def.max);
    input.step = String(def.step);
    input.addEventListener('input', () => {
      if (!propStudioState.selectedId || !propStudioState.transform) return;
      const raw = parseFloat(input.value);
      const stored = def.deg ? raw * DEG_TO_RAD : raw;
      valEl.textContent = def.fmt(raw);
      const next = { ...propStudioState.transform, [def.key]: stored };
      onPropTransformChange(propStudioState.selectedId, next);
    });

    row.append(top, input);
    propSlidersEl.appendChild(row);
    propSliderInputs.set(def.key, { def, input, valEl });
  }

  for (const btn of propModeButtons) {
    btn.addEventListener('click', () => {
      onPropModeChange(btn.dataset.propMode);
      btn.blur();
    });
  }
  propDetails.querySelector('[data-prop-action="reset-one"]')?.addEventListener('click', () => {
    if (propStudioState.selectedId) onResetProp(propStudioState.selectedId);
  });
  propCopyNextBtn?.addEventListener('click', () => {
    if (!propStudioState.selectedId) return;
    onCopyPropToNextAct(propStudioState.selectedId);
    const prev = propCopyNextBtn.textContent;
    propCopyNextBtn.textContent = '已同步';
    setTimeout(() => {
      propCopyNextBtn.textContent = prev;
    }, 1100);
  });
  propDetails.querySelector('[data-prop-action="deselect"]')?.addEventListener('click', () => {
    onSelectProp(null);
  });
  propDetails.querySelector('[data-prop-action="reset-all"]')?.addEventListener('click', () => {
    onResetAllProps();
  });

  for (const sec of SECTIONS) {
    const details = document.createElement('details');
    details.className = 'tuning-section';
    details.open = sec.open;

    const summary = document.createElement('summary');
    summary.className = 'tuning-section-header';
    summary.innerHTML = `
      <span class="tuning-section-title">${sec.title}</span>
      <span class="tuning-section-sub">${sec.subtitle}</span>
    `;
    details.appendChild(summary);

    const grid = document.createElement('div');
    grid.className = 'tuning-controls';

    if (sec.id === 'scene') {
      const roamBlock = document.createElement('div');
      roamBlock.className = 'tuning-roam-block';
      roamBlock.innerHTML = `
        <div class="tuning-roam-actions">
          <button type="button" class="tuning-roam-btn" data-action="roam">漫游调整镜头</button>
          <button type="button" class="tuning-btn tuning-roam-reset" data-action="roam-reset" title="重置当前幕镜头位置与角度">归零</button>
        </div>
        <div class="tuning-roam-meta">
          <span class="tuning-roam-hint">WASD 平移 · QE 升降 · ZX 水平转 · CV 垂直转</span>
          <span class="tuning-value tuning-roam-coords" data-roam-coords></span>
        </div>
      `;
      roamBtn = roamBlock.querySelector('[data-action="roam"]');
      roamResetBtn = roamBlock.querySelector('[data-action="roam-reset"]');
      roamCoordsEl = roamBlock.querySelector('[data-roam-coords]');
      roamBtn.addEventListener('click', () => setRoaming(!isRoaming));
      roamResetBtn.addEventListener('click', () => {
        setValues({
          cameraOffsetX: 0,
          cameraOffsetY: 0,
          cameraOffsetZ: 0,
          cameraYawOffset: 0,
          cameraPitchOffset: 0,
        });
      });
      grid.appendChild(roamBlock);
    }

    for (const ctrl of sec.controls) {
      const row = document.createElement('div');
      row.className = `tuning-row tuning-row-${ctrl.type}`;

      const labelEl = document.createElement('label');
      labelEl.className = 'tuning-label';
      labelEl.htmlFor = `scene-${ctrl.key}`;
      labelEl.textContent = ctrl.label;
      labelEl.title = `双击恢复默认 (${ctrl.key})`;
      labelEl.addEventListener('dblclick', () => {
        setValues({ [ctrl.key]: actDefaults[ctrl.key] });
      });

      if (ctrl.type === 'range') {
        const valEl = document.createElement('span');
        valEl.className = 'tuning-value';

        const top = document.createElement('div');
        top.className = 'tuning-row-top';
        top.appendChild(labelEl);
        top.appendChild(valEl);

        const input = document.createElement('input');
        input.id = labelEl.htmlFor;
        input.type = 'range';
        input.className = 'tuning-range';
        input.min = String(ctrl.min);
        input.max = String(ctrl.max);
        input.step = String(ctrl.step);

        input.addEventListener('input', () => {
          const num = parseFloat(input.value);
          state[ctrl.key] = num;
          valEl.textContent = formatNumber(num, ctrl.step);
          clearActivePreset();
          emitChange();
        });

        row.appendChild(top);
        row.appendChild(input);
        inputMap.set(ctrl.key, { ctrl, input, valEl });
      } else if (ctrl.type === 'color') {
        const right = document.createElement('div');
        right.className = 'tuning-color-wrap';

        const hexEl = document.createElement('span');
        hexEl.className = 'tuning-value tuning-hex';

        const input = document.createElement('input');
        input.id = labelEl.htmlFor;
        input.type = 'color';
        input.className = 'tuning-color';
        input.addEventListener('input', () => {
          const hex = input.value.toLowerCase();
          state[ctrl.key] = hex;
          hexEl.textContent = hex;
          clearActivePreset();
          emitChange();
        });

        right.appendChild(hexEl);
        right.appendChild(input);
        row.appendChild(labelEl);
        row.appendChild(right);
        inputMap.set(ctrl.key, { ctrl, input, valEl: hexEl });
      } else if (ctrl.type === 'checkbox') {
        const switchWrap = document.createElement('label');
        switchWrap.className = 'tuning-switch';
        const input = document.createElement('input');
        input.id = labelEl.htmlFor;
        input.type = 'checkbox';
        const slider = document.createElement('span');
        slider.className = 'tuning-switch-track';
        switchWrap.appendChild(input);
        switchWrap.appendChild(slider);

        input.addEventListener('change', () => {
          state[ctrl.key] = input.checked;
          clearActivePreset();
          emitChange();
        });

        row.appendChild(labelEl);
        row.appendChild(switchWrap);
        inputMap.set(ctrl.key, { ctrl, input });
      }

      grid.appendChild(row);
    }

    details.appendChild(grid);
    body.appendChild(details);
  }

  document.body.appendChild(panel);

  // Floating subtle bottom HUD while camera roam mode is active
  const roamHud = document.createElement('div');
  roamHud.className = 'camera-roam-hud';
  roamHud.setAttribute('role', 'status');
  roamHud.setAttribute('aria-live', 'polite');
  roamHud.hidden = true;
  roamHud.innerHTML = `
    <span class="camera-roam-dot" aria-hidden="true"></span>
    <span class="camera-roam-hud-title">漫游调整镜头</span>
    <span class="act-badge" data-roam-act-badge>${currentActLabel}</span>
    <span class="camera-roam-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 平移 · <kbd>Q</kbd><kbd>E</kbd> 升降 · <kbd>Z</kbd><kbd>X</kbd> 水平转 · <kbd>C</kbd><kbd>V</kbd> 垂直转 · <kbd>Shift</kbd> 加速</span>
    <span class="camera-roam-hud-coords" data-roam-hud-coords></span>
    <button type="button" class="tuning-btn camera-roam-done" data-action="roam-done">完成保存</button>
  `;
  roamHud.addEventListener('pointerdown', (e) => e.stopPropagation());
  const roamHudActBadge = roamHud.querySelector('[data-roam-act-badge]');
  const roamHudCoordsEl = roamHud.querySelector('[data-roam-hud-coords]');
  roamHud.querySelector('[data-action="roam-done"]')?.addEventListener('click', () => setRoaming(false));
  document.body.appendChild(roamHud);

  // Floating bottom HUD while a 3D prop group is selected (stays visible even when S drawer is hidden!)
  const propHud = document.createElement('div');
  propHud.className = 'prop-edit-hud';
  propHud.setAttribute('role', 'status');
  propHud.setAttribute('aria-live', 'polite');
  propHud.hidden = true;
  propHud.innerHTML = `
    <span class="prop-hud-dot" aria-hidden="true"></span>
    <span class="prop-hud-name" data-prop-hud-name></span>
    <span class="act-badge" data-prop-hud-act>${currentActLabel}</span>
    <span class="prop-hud-modes" role="group" aria-label="编辑模式">
      <button type="button" class="prop-hud-mode-btn" data-prop-hud-mode="translate"><kbd>W</kbd> 平移</button>
      <button type="button" class="prop-hud-mode-btn" data-prop-hud-mode="rotate"><kbd>E</kbd> 旋转</button>
      <button type="button" class="prop-hud-mode-btn" data-prop-hud-mode="scale"><kbd>R</kbd> 缩放</button>
    </span>
    <span class="prop-hud-coords" data-prop-hud-coords></span>
    <button type="button" class="tuning-btn" data-prop-hud-action="undo" title="撤回上一步 (Ctrl+Z)" disabled>撤回</button>
    <button type="button" class="tuning-btn" data-prop-hud-action="reset">归零</button>
    <button type="button" class="tuning-btn prop-hud-done" data-prop-hud-action="done">完成 (Esc)</button>
  `;
  propHud.addEventListener('pointerdown', (e) => e.stopPropagation());
  const propHudNameEl = propHud.querySelector('[data-prop-hud-name]');
  const propHudActEl = propHud.querySelector('[data-prop-hud-act]');
  const propHudCoordsEl = propHud.querySelector('[data-prop-hud-coords]');
  const propHudUndoBtn = propHud.querySelector('[data-prop-hud-action="undo"]');
  const propHudModeButtons = Array.from(propHud.querySelectorAll('[data-prop-hud-mode]'));
  for (const btn of propHudModeButtons) {
    btn.addEventListener('click', () => {
      onPropModeChange(btn.dataset.propHudMode);
      btn.blur();
    });
  }
  propHudUndoBtn?.addEventListener('click', () => {
    onUndoProp();
    propHudUndoBtn.blur();
  });
  propHud.querySelector('[data-prop-hud-action="reset"]')?.addEventListener('click', () => {
    if (propStudioState.selectedId) onResetProp(propStudioState.selectedId);
  });
  propHud.querySelector('[data-prop-hud-action="done"]')?.addEventListener('click', () => {
    onSelectProp(null);
  });
  document.body.appendChild(propHud);

  let lastPropChipSignature = '';
  function syncPropStudioUi() {
    const { groups, selectedId, mode, transform, hasNextAct } = propStudioState;
    let anyModified = false;
    let selectedGroup = null;
    for (const g of groups) {
      if (g.modified) anyModified = true;
      if (g.id === selectedId) selectedGroup = g;
    }

    const chipSig = `${selectedId || ''}|${groups.map(g => `${g.id}:${g.label}:${g.modified ? 1 : 0}`).join(',')}`;
    if (chipSig !== lastPropChipSignature) {
      lastPropChipSignature = chipSig;
      propGroupListEl.innerHTML = '';
      for (const g of groups) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'prop-group-chip';
        if (g.id === selectedId) btn.classList.add('is-active');
        if (g.modified) btn.classList.add('is-modified');
        btn.textContent = g.label;
        btn.title = g.id === selectedId ? '点击取消选中' : `选中「${g.label}」`;
        btn.addEventListener('click', () => {
          onSelectProp(g.id === selectedId ? null : g.id);
          btn.blur();
        });
        propGroupListEl.appendChild(btn);
      }
    }

    for (const btn of propModeButtons) {
      btn.classList.toggle('is-active', btn.dataset.propMode === mode);
    }
    for (const btn of propHudModeButtons) {
      btn.classList.toggle('is-active', btn.dataset.propHudMode === mode);
    }

    const hasSelection = Boolean(selectedId && selectedGroup && transform);
    propInspectorEl.hidden = !hasSelection;
    propFooterEl.hidden = !anyModified;
    if (propCopyNextBtn) propCopyNextBtn.disabled = !hasNextAct;
    if (propHudUndoBtn) propHudUndoBtn.disabled = !propStudioState.canUndo;

    if (hasSelection) {
      for (const [key, rec] of propSliderInputs.entries()) {
        const raw = transform[key] ?? rec.def.def;
        const displayVal = rec.def.deg ? raw * RAD_TO_DEG : raw;
        rec.input.value = String(displayVal);
        rec.valEl.textContent = rec.def.fmt(displayVal);
      }
      if (propHudNameEl) propHudNameEl.textContent = selectedGroup.label;
      if (propHudActEl) propHudActEl.textContent = currentActLabel;
      if (propHudCoordsEl) {
        if (mode === 'translate') {
          propHudCoordsEl.textContent = `X ${transform.dx.toFixed(2)} · Y ${transform.dy.toFixed(2)} · Z ${transform.dz.toFixed(2)}`;
        } else if (mode === 'rotate') {
          propHudCoordsEl.textContent = `X ${Math.round(transform.rx * RAD_TO_DEG)}° · Y ${Math.round(transform.ry * RAD_TO_DEG)}° · Z ${Math.round(transform.rz * RAD_TO_DEG)}°`;
        } else {
          propHudCoordsEl.textContent = `等比缩放 ${transform.scale.toFixed(2)}×`;
        }
      }
    }

    const showPropHud = hasSelection && !isRoaming;
    propHud.hidden = !showPropHud;
    document.body.classList.toggle('is-editing-prop', showPropHud);
  }

  function setPropStudioState(nextState) {
    propStudioState = { ...propStudioState, ...nextState };
    syncPropStudioUi();
  }

  function formatOffsetCoords() {
    const fx = Number(state.cameraOffsetX || 0).toFixed(2);
    const fy = Number(state.cameraOffsetY || 0).toFixed(2);
    const fz = Number(state.cameraOffsetZ || 0).toFixed(2);
    const yawDeg = Math.round(((state.cameraYawOffset || 0) * 180) / Math.PI);
    const pitchDeg = Math.round(((state.cameraPitchOffset || 0) * 180) / Math.PI);
    return `X ${fx} Y ${fy} Z ${fz} · ${yawDeg}°/${pitchDeg}°`;
  }

  function syncRoamUi() {
    const coords = formatOffsetCoords();
    if (roamCoordsEl) roamCoordsEl.textContent = coords;
    if (roamHudCoordsEl) roamHudCoordsEl.textContent = coords;
    if (roamBtn) {
      roamBtn.textContent = isRoaming ? '完成并保存镜头' : '漫游调整镜头';
      roamBtn.classList.toggle('is-active', isRoaming);
      roamBtn.setAttribute('aria-pressed', String(isRoaming));
    }
    if (roamHudActBadge) roamHudActBadge.textContent = currentActLabel;
    roamHud.hidden = !isRoaming;
    document.body.classList.toggle('is-camera-roaming', isRoaming);
    syncPropStudioUi();
  }

  function setRoaming(next) {
    const target = Boolean(next);
    if (target === isRoaming) return;
    isRoaming = target;
    if (isRoaming && document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    syncRoamUi();
    onRoamChange?.(isRoaming);
    if (!isRoaming) {
      // Ensure final camera position is saved cleanly for the active act when exiting roam mode
      emitChange();
    }
  }

  function syncInputs() {
    for (const [key, rec] of inputMap.entries()) {
      const v = state[key];
      if (rec.ctrl.type === 'range') {
        rec.input.value = String(v);
        rec.valEl.textContent = formatNumber(v, rec.ctrl.step);
      } else if (rec.ctrl.type === 'color') {
        rec.input.value = v;
        rec.valEl.textContent = String(v).toLowerCase();
      } else if (rec.ctrl.type === 'checkbox') {
        rec.input.checked = Boolean(v);
      }
    }
    syncRoamUi();
  }

  function clearActivePreset() {
    for (const btn of presetButtons.values()) btn.classList.remove('is-active');
  }

  function emitChange() {
    onSave({ ...state }, currentActId);
    onApply(state);
  }

  function setActParams(actId, params, { label, defaults } = {}) {
    currentActId = String(actId);
    if (label) currentActLabel = label;
    actDefaults = normalizeParams(defaults, DEFAULT_PARAMS);
    const next = normalizeParams(params, actDefaults);
    Object.assign(state, next);
    if (actBadge && label) actBadge.textContent = label;
    syncActButtons(currentActId);
    clearActivePreset();
    syncInputs();
    onApply(state);
  }

  function setCameraOffset(x, y, z, { yaw = state.cameraYawOffset, pitch = state.cameraPitchOffset, save = false } = {}) {
    const rx = Math.round(x * 1000) / 1000;
    const ry = Math.round(y * 1000) / 1000;
    const rz = Math.round(z * 1000) / 1000;
    const ryaw = Math.round(yaw * 10000) / 10000;
    const rpitch = Math.round(pitch * 10000) / 10000;
    if (
      state.cameraOffsetX === rx &&
      state.cameraOffsetY === ry &&
      state.cameraOffsetZ === rz &&
      state.cameraYawOffset === ryaw &&
      state.cameraPitchOffset === rpitch
    ) {
      return;
    }
    state.cameraOffsetX = rx;
    state.cameraOffsetY = ry;
    state.cameraOffsetZ = rz;
    state.cameraYawOffset = ryaw;
    state.cameraPitchOffset = rpitch;
    syncRoamUi();
    onApply(state);
    if (save) onSave({ ...state }, currentActId);
  }

  function setValues(partial) {
    let changed = false;
    for (const [k, v] of Object.entries(partial)) {
      if (k in DEFAULT_PARAMS && typeof v === typeof DEFAULT_PARAMS[k]) {
        state[k] = v;
        changed = true;
      }
    }
    if (changed) {
      syncInputs();
      emitChange();
    }
  }

  function applyPreset(id) {
    const preset = PRESETS[id];
    if (!preset) return;
    Object.assign(state, preset.values);
    syncInputs();
    clearActivePreset();
    presetButtons.get(id)?.classList.add('is-active');
    emitChange();
  }

  function reset() {
    Object.assign(state, actDefaults);
    syncInputs();
    clearActivePreset();
    if (currentActId === '1') {
      presetButtons.get('botwMiniature')?.classList.add('is-active');
    }
    emitChange();
  }

  function setOpen(next) {
    isOpen = Boolean(next);
    if (!isOpen && panel.contains(document.activeElement)) document.activeElement.blur();
    panel.inert = !isOpen;
    panel.classList.toggle('is-open', isOpen);
    panel.setAttribute('aria-hidden', isOpen ? 'false' : 'true');
    document.body.classList.toggle('is-tuning-open', isOpen);
  }

  function toggle() {
    setOpen(!isOpen);
  }

  // Header button handlers
  const copyBtn = header.querySelector('[data-action="copy"]');
  copyBtn?.addEventListener('click', async () => {
    const text = JSON.stringify(state, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      copyBtn.textContent = '已复制';
      setTimeout(() => {
        copyBtn.textContent = '复制';
      }, 1400);
    } catch {
      console.log('LUSORY_SCENE_PARAMS:', text);
      copyBtn.textContent = '已输出日志';
      setTimeout(() => {
        copyBtn.textContent = '复制';
      }, 1400);
    }
  });

  header.querySelector('[data-action="reset"]')?.addEventListener('click', reset);
  header.querySelector('[data-action="close"]')?.addEventListener('click', () => setOpen(false));

  // Initial sync & apply
  syncInputs();
  onApply(state);

  const api = {
    isOpen: () => isOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle,
    isRoaming: () => isRoaming,
    setRoaming,
    setCameraOffset,
    setPropStudioState,
    get: () => ({ ...state }),
    getActId: () => currentActId,
    setActParams,
    set: setValues,
    reset,
    applyPreset,
    defaults: { ...DEFAULT_PARAMS },
    presets: Object.keys(PRESETS),
  };

  window.lusoryParams = api;
  return api;
}
