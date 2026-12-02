const STORAGE_KEY = 'lusory_text_layout_v2';
const LEGACY_LAYOUT_KEY = 'lusory_text_layout_v1';
const LEGACY_SCENE_KEY = 'lusory_scene_params_v2';

export const FONT_FAMILIES = {
  jakarta: "'Plus Jakarta Sans', 'Microsoft YaHei', 'PingFang SC', sans-serif",
  system: 'system-ui, sans-serif',
  serif: "'Cormorant Garamond', 'Songti SC', SimSun, Georgia, serif",
  georgia: 'Georgia, serif',
  mono: 'Consolas, ui-monospace, monospace',
  song: "'Songti SC', SimSun, serif",
  hei: "'Microsoft YaHei', 'PingFang SC', sans-serif",
};

const TEXT_DEFAULTS = {
  kind: 'text',
  text: '',
  markup: null,
  xPct: 8,
  yPct: 65,
  widthVw: null,
  heightVh: null,
  fontFamily: 'jakarta',
  fontSizeVw: 2.2,
  fontWeight: 500,
  italic: false,
  underline: false,
  align: 'left',
  verticalAlign: 'start',
  lineHeight: 1.25,
  letterSpacing: 0,
  textColor: '#1c2e26',
  opacity: 1,
  textGlowColor: '#fffcf0',
  textGlowOpacity: 0.42,
  textGlowRadius: 24,
  textShadowOpacity: 0.18,
  frameAnimEnabled: false,
  frameAnimColor: '#a4ea94',
  frameAnimOpacity: 0.86,
  frameAnimStrength: 1,
  frameAnimSpeed: 1,
};

const DIVIDER_DEFAULTS = {
  kind: 'divider',
  xPct: 6.5,
  yPct: 50.8,
  widthVw: 4.2,
  dividerColor: '#344e4a',
  dividerOpacity: 0.62,
  frameAnimColor: TEXT_DEFAULTS.frameAnimColor,
};

const COVER_DEFAULTS = [
  {
    ...TEXT_DEFAULTS,
    id: 'title',
    kind: 'title',
    text: 'Designing\nLusory Attitude',
    xPct: 6.2,
    yPct: 29.5,
    fontSizeVw: 5.1,
    fontWeight: 600,
    lineHeight: 1.08,
    letterSpacing: -0.025,
    frameAnimEnabled: true,
  },
  { ...DIVIDER_DEFAULTS, id: 'divider' },
  {
    ...TEXT_DEFAULTS,
    id: 'subtitle',
    kind: 'subtitle',
    text: '[Subtitle / Speaker Name]',
    xPct: 6.4,
    yPct: 54.6,
    fontSizeVw: 1.25,
    lineHeight: 1.35,
    letterSpacing: 0.02,
    opacity: 0.88,
    frameAnimEnabled: true,
  },
];

const NUMERIC_LIMITS = {
  xPct: [-10, 98],
  yPct: [-5, 97],
  widthVw: [1, 90],
  heightVh: [1, 95],
  fontSizeVw: [0.1, 85],
  fontWeight: [100, 900],
  lineHeight: [0.6, 4],
  letterSpacing: [-0.2, 1],
  opacity: [0, 1],
  textGlowOpacity: [0, 1],
  textGlowRadius: [0, 64],
  textShadowOpacity: [0, 1],
  dividerOpacity: [0, 1],
  frameAnimOpacity: [0, 1],
  frameAnimStrength: [0, 2.5],
  frameAnimSpeed: [0.3, 2.5],
};

const LEGACY_STYLE_KEYS = [
  'textColor', 'textGlowColor', 'textGlowOpacity', 'textGlowRadius', 'textShadowOpacity',
  'dividerColor', 'dividerOpacity', 'frameAnimColor', 'frameAnimEnabled',
  'frameAnimOpacity', 'frameAnimStrength', 'frameAnimSpeed',
];

const EDITABLE_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'span', 'br', 'div', 'p']);

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function normalizeProperty(key, value, fallback) {
  const limits = NUMERIC_LIMITS[key];
  if (limits) {
    if (value === null && (key === 'widthVw' || key === 'heightVh')) return null;
    return Number.isFinite(value) ? clamp(value, ...limits) : fallback;
  }
  if (key.endsWith('Color')) return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
  if (key === 'fontFamily') return Object.hasOwn(FONT_FAMILIES, value) ? value : fallback;
  if (key === 'align') return ['left', 'center', 'right', 'justify'].includes(value) ? value : fallback;
  if (key === 'verticalAlign') return ['start', 'center', 'end'].includes(value) ? value : fallback;
  return typeof value === typeof fallback ? value : fallback;
}

// Only formatting created by the text editor may return from storage or the clipboard.
export function sanitizeTextMarkup(markup) {
  const source = document.createElement('template');
  const output = document.createElement('div');
  source.innerHTML = markup;

  function appendChildren(parent, target) {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        target.append(document.createTextNode(node.data));
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = node.localName;
      if (tag === 'script' || tag === 'style' || tag === 'template') continue;
      if (!EDITABLE_TAGS.has(tag) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
        appendChildren(node, target);
        continue;
      }
      const clean = document.createElement(tag);
      if (/^(normal|bold|[1-9]00)$/.test(node.style.fontWeight)) clean.style.fontWeight = node.style.fontWeight;
      if (/^(normal|italic)$/.test(node.style.fontStyle)) clean.style.fontStyle = node.style.fontStyle;
      if (/^(none|underline)$/.test(node.style.textDecorationLine)) {
        clean.style.textDecorationLine = node.style.textDecorationLine;
      }
      appendChildren(node, clean);
      target.append(clean);
    }
  }

  appendChildren(source.content, output);
  return output.innerHTML;
}

export function newTextBox(id, placement = {}) {
  return { ...TEXT_DEFAULTS, id, ...placement };
}

export function normalizeBox(source) {
  if (!source || !['text', 'title', 'subtitle', 'divider'].includes(source.kind)) return null;
  const defaults = COVER_DEFAULTS.find(box => box.id === source.id && box.kind === source.kind)
    ?? (source.kind === 'divider' ? DIVIDER_DEFAULTS : TEXT_DEFAULTS);
  const box = { ...defaults, kind: source.kind, id: source.id };
  for (const key of Object.keys(defaults)) {
    if (key === 'kind' || key === 'id' || key === 'markup') continue;
    box[key] = normalizeProperty(key, source[key], box[key]);
  }
  if (box.kind === 'divider') {
    box.widthVw ??= DIVIDER_DEFAULTS.widthVw;
  } else if (typeof source.markup === 'string') {
    box.markup = sanitizeTextMarkup(source.markup);
  }
  return box;
}

export function rgbaChannels(hex) {
  const rgb = Number.parseInt(hex.slice(1), 16);
  return `${(rgb >> 16) & 255}, ${(rgb >> 8) & 255}, ${rgb & 255}`;
}

function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function loadTextLayout(projectLayout, { fallbackToDefaults = true } = {}) {
  const saved = projectLayout ?? (fallbackToDefaults ? readStorage(STORAGE_KEY) : null);
  if (Array.isArray(saved)) {
    const ids = new Set();
    const layout = [];
    for (const data of saved) {
      if (typeof data?.id !== 'string' || ids.has(data.id)) continue;
      const box = normalizeBox(data);
      if (box) {
        layout.push(box);
        ids.add(box.id);
      }
    }
    return layout;
  }

  if (!fallbackToDefaults) return [];

  const legacyLayout = readStorage(LEGACY_LAYOUT_KEY);
  const legacyScene = readStorage(LEGACY_SCENE_KEY);
  const legacyStyles = {};
  for (const key of LEGACY_STYLE_KEYS) {
    if (legacyScene?.[key] !== undefined) legacyStyles[key] = legacyScene[key];
  }
  return COVER_DEFAULTS.map(box => normalizeBox({
    ...box,
    ...legacyStyles,
    ...legacyLayout?.[box.id],
  }));
}
