import {
  clamp, FONT_FAMILIES, loadTextLayout, newTextBox, normalizeBox, normalizeProperty,
  rgbaChannels, sanitizeTextMarkup,
} from './text-layout.js';
import { smoothstep } from './utils.js';

const BOX_MIME = 'application/x-lusory-text-box+json';
const HISTORY_LIMIT = 100;
const TYPING_INTERVAL = 850;
const TEXT_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const NUDGE_DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const FORMAT_SHORTCUTS = { KeyB: 'bold', KeyI: 'italic', KeyU: 'underline' };
const TYPING_ACTIONS = new Set(['insertText', 'deleteContentBackward', 'deleteContentForward']);
const OBJECT_NAMES = { title: '封面标题', subtitle: '副标题', divider: '分割线', text: '文字框' };

export function isTypingTarget(target) {
  return target instanceof HTMLElement && (target.isContentEditable ||
    target.matches('textarea, select, input:not([type="color"]):not([type="checkbox"]):not([type="range"])'));
}

function caretAtPoint(content, x, y) {
  const point = document.caretPositionFromPoint?.(x, y);
  const range = document.createRange();
  if (point && content.contains(point.offsetNode)) {
    range.setStart(point.offsetNode, point.offset);
  } else {
    const hit = document.caretRangeFromPoint?.(x, y);
    if (hit && content.contains(hit.startContainer)) {
      range.setStart(hit.startContainer, hit.startOffset);
    } else {
      range.selectNodeContents(content);
      range.collapse(false);
    }
  }
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

function selectionBookmark(content) {
  const selection = window.getSelection();
  if (!selection || !content?.contains(selection.anchorNode) || !content.contains(selection.focusNode)) return null;

  function point(node, offset) {
    const path = [];
    while (node !== content) {
      const parent = node.parentNode;
      path.unshift(Array.prototype.indexOf.call(parent.childNodes, node));
      node = parent;
    }
    return { path, offset };
  }

  return {
    anchor: point(selection.anchorNode, selection.anchorOffset),
    focus: point(selection.focusNode, selection.focusOffset),
  };
}

function placeSelection(content, bookmark = null, selectAll = false) {
  content.focus({ preventScroll: true });
  const selection = window.getSelection();
  if (!selection) return;

  function resolve(point) {
    let node = content;
    for (const index of point.path) {
      node = node.childNodes[index];
      if (!node) return null;
    }
    const maxOffset = node.nodeType === Node.TEXT_NODE ? node.length : node.childNodes.length;
    return [node, Math.min(point.offset, maxOffset)];
  }

  if (bookmark) {
    const anchor = resolve(bookmark.anchor);
    const focus = resolve(bookmark.focus);
    if (anchor && focus) {
      selection.setBaseAndExtent(...anchor, ...focus);
      return;
    }
  }

  const range = document.createRange();
  range.selectNodeContents(content);
  if (!selectAll) range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function textShadow(item) {
  const shadows = [];
  const radius = item.textGlowRadius;
  const opacity = item.textGlowOpacity;
  if (radius && opacity) {
    const rgb = rgbaChannels(item.textGlowColor);
    shadows.push(`0 2px ${radius}px rgba(${rgb}, ${opacity})`);
    shadows.push(`0 1px ${Math.max(2, radius * 0.18)}px rgba(${rgb}, ${opacity * 0.72})`);
  }
  if (item.textShadowOpacity) shadows.push(`0 10px 28px rgba(10, 26, 20, ${item.textShadowOpacity})`);
  return shadows.join(', ') || 'none';
}

export function createEditableTextLayer(cover, { initialLayout, initialActId = '1', onSave }) {
  let currentActId = String(initialActId);
  let layout = loadTextLayout(initialLayout, { fallbackToDefaults: currentActId === '1' });
  const records = new Map();
  const exitingBoxes = new Set();
  let pendingEntries = new Set();
  const historyByAct = new Map();
  let undoStack = [];
  let redoStack = [];
  historyByAct.set(currentActId, { undoStack, redoStack });
  const listeners = new Set();
  let selectedIds = new Set();
  let editingId = null;
  let hoveredId = null;
  let interaction = null;
  let beforeInput = null;
  let composition = null;
  let typingGroup = null;
  let copiedBox = null;
  let lastPaste = null;
  let pasteFallback;
  let nextId = 0;
  let ambientTime = 0;
  let ambientIndex = 0;
  let ambientRecord = null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const marquee = document.createElement('div');
  marquee.className = 'text-selection-marquee';
  marquee.hidden = true;
  marquee.setAttribute('aria-hidden', 'true');
  cover.append(marquee);

  function notify() {
    for (const listener of listeners) listener();
  }

  function stageWidth() {
    return Math.max(cover.clientWidth, 1);
  }

  function stageHeight() {
    return Math.max(cover.clientHeight, 1);
  }

  function snapshot() {
    return {
      serialized: JSON.stringify(layout),
      selectedIds: [...selectedIds],
      caret: selectionBookmark(records.get(editingId)?.content),
    };
  }

  function commit(before, extendTyping = false) {
    const serialized = JSON.stringify(layout);
    if (before.serialized === serialized) return false;
    if (!extendTyping) {
      undoStack.push(before);
      if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
      redoStack.length = 0;
    }
    onSave(layout, currentActId);
    notify();
    return true;
  }

  function applyStyle(record) {
    const { item, box, content } = record;
    box.style.left = `${item.xPct}%`;
    box.style.top = `${item.yPct}%`;
    box.style.setProperty('--frame-accent-rgb', rgbaChannels(item.frameAnimColor));
    if (item.kind === 'divider') {
      content.style.width = `max(18px, ${item.widthVw}cqw)`;
      const rgb = rgbaChannels(item.dividerColor);
      content.style.background = `linear-gradient(90deg, rgba(${rgb}, ${item.dividerOpacity}), rgba(${rgb}, ${item.dividerOpacity * 0.12}))`;
      return;
    }

    box.style.width = item.widthVw === null ? '' : `${item.widthVw}cqw`;
    box.style.minHeight = item.heightVh === null ? '' : `${item.heightVh}cqh`;
    box.style.justifyContent = item.verticalAlign;
    Object.assign(content.style, {
      fontFamily: FONT_FAMILIES[item.fontFamily],
      fontSize: `max(6px, ${item.fontSizeVw}cqw)`,
      fontWeight: item.fontWeight,
      fontStyle: item.italic ? 'italic' : 'normal',
      textDecorationLine: item.underline ? 'underline' : 'none',
      textAlign: item.align,
      lineHeight: item.lineHeight,
      letterSpacing: `${item.letterSpacing}em`,
      color: item.textColor,
      opacity: item.opacity,
      textShadow: textShadow(item),
    });
  }

  function applyContent(record) {
    const { item, content } = record;
    if (item.kind === 'divider' || (item.text === record.text && item.markup === record.markup)) return;
    if (item.markup === null) content.textContent = item.text;
    else content.innerHTML = item.markup;
    record.text = item.text;
    record.markup = item.markup;
  }

  function clearAmbient() {
    if (!ambientRecord) return;
    const { box, frame, content, corner } = ambientRecord;
    box.classList.remove('is-ambient-breathing');
    frame.style.opacity = '';
    frame.style.transform = '';
    content.style.transform = '';
    corner?.classList.remove('is-corner-pulse');
    ambientRecord = null;
  }

  function singleSelection() {
    return selectedIds.size === 1 ? selectedIds.values().next().value : null;
  }

  function focusSelected() {
    records.get(selectedIds.values().next().value)?.box.focus({ preventScroll: true });
  }

  function selectionOrigins() {
    return [...selectedIds].map(id => {
      const record = records.get(id);
      return { record, original: { ...record.item } };
    });
  }

  function updateSelectionFrames() {
    cover.classList.toggle('has-text-group', selectedIds.size > 1);
    for (const [id, record] of records) record.box.classList.toggle('is-selected', selectedIds.has(id));
  }

  function setSelection(ids) {
    if (ids.size === selectedIds.size && [...ids].every(id => selectedIds.has(id))) return;
    const active = document.activeElement;
    if (active?.matches('#text-drawer input')) active.blur();
    stopEditing();
    clearAmbient();
    selectedIds = ids;
    updateSelectionFrames();
    notify();
  }

  function select(id, focus = false) {
    setSelection(new Set(records.has(id) ? [id] : []));
    if (focus) focusSelected();
  }

  function startEditing(id, { x, y, selectAll = false } = {}) {
    const record = records.get(id);
    if (!record || record.item.kind === 'divider' || editingId === id) return;
    select(id);
    editingId = id;
    record.box.classList.add('is-editing');
    record.content.contentEditable = 'true';
    record.content.setAttribute('role', 'textbox');
    record.content.setAttribute('aria-multiline', 'true');
    placeSelection(record.content, null, selectAll);
    if (x !== undefined && y !== undefined) caretAtPoint(record.content, x, y);
    notify();
  }

  function stopEditing() {
    if (!editingId) return;
    const record = records.get(editingId);
    if (composition) updateText(record, 'composition', composition);
    editingId = null;
    beforeInput = null;
    composition = null;
    typingGroup = null;
    record.box.classList.remove('is-editing');
    record.content.removeAttribute('contenteditable');
    record.content.removeAttribute('role');
    record.content.removeAttribute('aria-multiline');
    notify();
  }

  function updateText(record, action, before = snapshot()) {
    const { item, content } = record;
    const empty = content.innerHTML === '<br>';
    const value = empty ? '' : content.innerText.replace(/\r\n?/g, '\n');
    const markup = content.childElementCount && !empty ? sanitizeTextMarkup(content.innerHTML) : null;
    if (item.text === value && item.markup === markup) return;
    item.text = record.text = value;
    item.markup = record.markup = markup;

    const now = performance.now();
    const canGroup = TYPING_ACTIONS.has(action);
    const extend = canGroup && typingGroup?.id === item.id && typingGroup.action === action &&
      now - typingGroup.time < TYPING_INTERVAL;
    commit(before, extend);
    typingGroup = canGroup ? { id: item.id, action, time: now } : null;
  }

  function createRecord(item) {
    const { id, kind } = item;
    const box = document.createElement('div');
    const isDivider = kind === 'divider';
    box.id = `editable-${id}`;
    box.className = `editable-text-box${isDivider ? ' editable-divider-box' : ''}`;
    box.dataset.textId = id;
    box.tabIndex = 0;
    box.setAttribute('aria-label', OBJECT_NAMES[kind]);

    const content = document.createElement(kind === 'title' ? 'h1' : kind === 'subtitle' ? 'p' : 'div');
    content.className = 'editable-text-content';
    if (kind !== 'text') content.classList.add(`cover-${kind}`);
    content.spellcheck = false;
    content.setAttribute('aria-label', `${OBJECT_NAMES[kind]}内容`);
    box.append(content);

    const frame = document.createElement('div');
    frame.className = 'editable-frame';
    frame.setAttribute('aria-hidden', 'true');
    if (!isDivider) {
      const grip = document.createElement('div');
      grip.className = 'editable-move-grip';
      grip.dataset.role = 'grip';
      grip.title = '拖动文字框';
      frame.append(grip);
    }

    let corner;
    for (const direction of isDivider ? ['w', 'e'] : TEXT_HANDLES) {
      const handle = document.createElement('div');
      handle.className = `editable-handle editable-handle-${direction}`;
      handle.dataset.handle = direction;
      frame.append(handle);
      if (direction === 'se') corner = handle;
    }
    box.append(frame);

    const record = { item, box, content, frame, corner };
    box.addEventListener('focus', () => {
      if (!selectedIds.has(record.item.id)) select(record.item.id);
    });
    box.addEventListener('pointerenter', () => { hoveredId = record.item.id; });
    box.addEventListener('pointerleave', () => { if (hoveredId === record.item.id) hoveredId = null; });
    box.addEventListener('pointerdown', event => beginInteraction(event, record));

    if (!isDivider) {
      box.addEventListener('dblclick', event => {
        if (event.ctrlKey || event.metaKey || event.target.closest('[data-handle], [data-role="grip"]')) return;
        startEditing(record.item.id, { x: event.clientX, y: event.clientY });
      });
      content.addEventListener('focusout', () => { if (editingId === record.item.id) stopEditing(); });
      content.addEventListener('beforeinput', event => {
        if (editingId !== record.item.id) return;
        if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
          event.preventDefault();
          if (!composition) restoreHistory(event.inputType === 'historyRedo');
          return;
        }
        if (!composition) beforeInput = snapshot();
      });
      content.addEventListener('input', event => {
        if (editingId !== record.item.id || composition || event.isComposing) return;
        updateText(record, event.inputType, beforeInput ?? snapshot());
        beforeInput = null;
      });
      content.addEventListener('compositionstart', () => {
        composition = snapshot();
        typingGroup = null;
      });
      content.addEventListener('compositionend', () => {
        const before = composition;
        composition = null;
        beforeInput = null;
        if (before && editingId === record.item.id) updateText(record, 'composition', before);
      });
      content.addEventListener('paste', event => {
        if (editingId !== record.item.id) return;
        event.preventDefault();
        const value = event.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n');
        if (!value) return;
        runTextCommand(record, 'insertText', value);
      });
      content.addEventListener('drop', event => event.preventDefault());
    }
    return record;
  }

  function renderLayout() {
    const ids = new Set(layout.map(item => item.id));
    for (const [id, record] of records) {
      if (ids.has(id)) continue;
      record.box.remove();
      records.delete(id);
      if (hoveredId === id) hoveredId = null;
    }

    let next = cover.firstElementChild;
    for (const item of layout) {
      const record = records.get(item.id) ?? createRecord(item);
      record.item = item;
      records.set(item.id, record);
      record.box.inert = pendingEntries.has(item.id);
      record.box.classList.toggle('is-act-text-hidden', record.box.inert);
      if (record.box !== next) cover.insertBefore(record.box, next);
      next = record.box.nextElementSibling;
      applyStyle(record);
      applyContent(record);
    }
    updateSelectionFrames();
  }

  function restoreHistory(redo = false) {
    if (interaction || composition) return;
    const from = redo ? redoStack : undoStack;
    const to = redo ? undoStack : redoStack;
    const previous = from.pop();
    if (!previous) return;
    to.push(snapshot());
    const restored = JSON.parse(previous.serialized);
    const focusWasOnCover = cover.contains(document.activeElement) || document.activeElement === document.body;
    const keepEditing = editingId && previous.selectedIds.includes(editingId) && restored.some(item => item.id === editingId);
    if (!keepEditing) stopEditing();
    clearAmbient();
    typingGroup = null;
    beforeInput = null;
    layout = restored;
    selectedIds = new Set(previous.selectedIds);
    renderLayout();
    if (keepEditing) placeSelection(records.get(editingId).content, previous.caret);
    else if (focusWasOnCover) focusSelected();
    onSave(layout, currentActId);
    notify();
  }

  function beginInteraction(event, record) {
    if (cover.inert || event.button !== 0 || !event.isPrimary || interaction) return;
    const id = record.item.id;
    const handle = event.target.closest('[data-handle]')?.dataset.handle;
    const grip = event.target.closest('[data-role="grip"]');
    if (editingId === id && !handle && !grip) {
      typingGroup = null;
      return;
    }
    event.preventDefault();
    stopEditing();
    const toggle = event.ctrlKey || event.metaKey;
    if (toggle) {
      const next = new Set(selectedIds);
      if (next.delete(id)) {
        setSelection(next);
        focusSelected();
        return;
      }
      next.add(id);
      setSelection(next);
    } else if (!selectedIds.has(id)) {
      select(id);
    }
    record.box.focus({ preventScroll: true });
    interaction = {
      id,
      pointerId: event.pointerId,
      handle: selectedIds.size === 1 ? handle : null,
      collapseOnClick: !toggle && selectedIds.size > 1,
      before: snapshot(),
      rect: record.box.getBoundingClientRect(),
      contentWidth: record.content.getBoundingClientRect().width,
      originals: selectionOrigins(),
      fontSize: Number.parseFloat(getComputedStyle(record.content).fontSize),
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
  }

  function beginMarquee(event) {
    if (cover.inert || !cover.classList.contains('is-marquee-enabled') || event.target !== cover ||
      event.button !== 0 || !event.isPrimary || interaction) return;
    event.preventDefault();
    stopEditing();
    interaction = {
      marquee: true,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      previousSelection: new Set(selectedIds),
      additive: event.ctrlKey || event.metaKey,
      moved: false,
    };
  }

  function updateMarquee(act, x, y) {
    const left = Math.min(act.x, x);
    const right = Math.max(act.x, x);
    const top = Math.min(act.y, y);
    const bottom = Math.max(act.y, y);
    const coverRect = cover.getBoundingClientRect();
    Object.assign(marquee.style, {
      left: `${left - coverRect.left}px`,
      top: `${top - coverRect.top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
    });
    marquee.hidden = false;
    const next = new Set(act.additive ? act.previousSelection : []);
    for (const [id, record] of records) {
      const box = record.box.getBoundingClientRect();
      if (left <= box.right && right >= box.left && top <= box.bottom && bottom >= box.top) next.add(id);
    }
    setSelection(next);
  }

  function moveSelected(originals, dx, dy) {
    for (const { original } of originals) {
      const x = original.xPct + dx;
      const y = original.yPct + dy;
      const limitedX = normalizeProperty('xPct', x, original.xPct);
      const limitedY = normalizeProperty('yPct', y, original.yPct);
      if (limitedX !== x) dx = limitedX - original.xPct;
      if (limitedY !== y) dy = limitedY - original.yPct;
    }
    for (const { record, original } of originals) {
      record.item.xPct = original.xPct + dx;
      record.item.yPct = original.yPct + dy;
      applyStyle(record);
    }
  }

  function moveInteraction(event) {
    const act = interaction;
    if (!act || act.pointerId !== event.pointerId) return;
    const dx = event.clientX - act.x;
    const dy = event.clientY - act.y;
    if (!act.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      act.moved = true;
      const target = act.marquee ? cover : records.get(act.id).box;
      target.setPointerCapture(event.pointerId);
      document.body.classList.add('is-manipulating-text');
    }
    if (act.marquee) {
      updateMarquee(act, event.clientX, event.clientY);
      return;
    }

    const width = stageWidth();
    const height = stageHeight();
    const { rect, handle } = act;
    if (!handle) {
      moveSelected(act.originals, dx / width * 100, dy / height * 100);
      notify();
      return;
    }
    const { record, original } = act.originals[0];
    const { box, item } = record;
    const horizontal = handle.includes('w') ? -1 : Number(handle.includes('e'));
    const vertical = handle.includes('n') ? -1 : Number(handle.includes('s'));
    const corner = horizontal && vertical;
    const setWidth = px => { item.widthVw = normalizeProperty('widthVw', Math.max(18, px) / width * 100); };
    const setHeight = px => { item.heightVh = normalizeProperty('heightVh', Math.max(18, px) / height * 100); };

    if (item.kind === 'divider') {
      setWidth(act.contentWidth + horizontal * dx);
    } else if (corner) {
      const projection = (horizontal * dx * rect.width + vertical * dy * rect.height) /
        (rect.width ** 2 + rect.height ** 2);
      const fontSize = clamp(act.fontSize * (1 + projection), 6, width * 0.85);
      const scale = fontSize / act.fontSize;
      item.fontSizeVw = fontSize / width * 100;
      if (original.widthVw !== null) setWidth(rect.width * scale);
      if (original.heightVh !== null) setHeight(rect.height * scale);
    } else if (horizontal) {
      setWidth(rect.width + horizontal * dx);
    } else {
      setHeight(rect.height + vertical * dy);
    }

    applyStyle(record);
    const resized = box.getBoundingClientRect();
    if (horizontal < 0) {
      item.xPct = normalizeProperty('xPct', original.xPct + (rect.width - resized.width) / width * 100);
    }
    if (vertical < 0) {
      item.yPct = normalizeProperty('yPct', original.yPct + (rect.height - resized.height) / height * 100);
    }
    applyStyle(record);
    notify();
  }

  function finishInteraction(event, cancel = false) {
    const act = interaction;
    if (!act || (event && act.pointerId !== event.pointerId)) return;
    interaction = null;
    document.body.classList.remove('is-manipulating-text');
    const target = act.marquee ? cover : records.get(act.id)?.box;
    if (target?.hasPointerCapture(act.pointerId)) target.releasePointerCapture(act.pointerId);
    if (act.marquee) {
      marquee.hidden = true;
      if (cancel) setSelection(act.previousSelection);
      else if (!act.moved && !act.additive) select(null);
      if (act.moved && !cover.inert) focusSelected();
      return;
    }
    if (!act.moved) {
      if (!cancel && act.collapseOnClick) select(act.id, true);
      return;
    }
    if (cancel) {
      for (const { record, original } of act.originals) {
        Object.assign(record.item, original);
        applyStyle(record);
      }
      notify();
    } else {
      commit(act.before);
    }
  }

  function changeSelected(properties) {
    const record = records.get(singleSelection());
    if (!record || interaction) return;
    stopEditing();
    const before = snapshot();
    for (const [key, value] of Object.entries(properties)) {
      record.item[key] = normalizeProperty(key, value, record.item[key]);
    }
    applyStyle(record);
    if (!commit(before)) notify();
  }

  function runTextCommand(record, command, value = null) {
    const before = snapshot();
    beforeInput = before;
    typingGroup = null;
    if (!document.execCommand(command, false, value) && command === 'insertText') {
      const selection = window.getSelection();
      if (selection?.rangeCount && record.content.contains(selection.anchorNode)) {
        const range = selection.getRangeAt(0);
        const text = document.createTextNode(value);
        range.deleteContents();
        range.insertNode(text);
        selection.collapse(text, text.length);
      }
    }
    updateText(record, command, before);
    beforeInput = null;
    typingGroup = null;
  }

  function withBoldBase(record, action) {
    const weight = record.content.style.fontWeight;
    if (record.item.fontWeight >= 600 && record.item.fontWeight < 700) record.content.style.fontWeight = '500';
    try {
      return action();
    } finally {
      record.content.style.fontWeight = weight;
    }
  }

  function toggleFormat(format) {
    const record = records.get(singleSelection());
    if (!record || record.item.kind === 'divider' || composition) return;
    if (editingId) {
      if (format === 'bold') withBoldBase(record, () => runTextCommand(record, format));
      else runTextCommand(record, format);
      notify();
    } else if (format === 'bold') {
      changeSelected({ fontWeight: record.item.fontWeight >= 700 ? 400 : 700 });
    } else {
      changeSelected({ [format]: !record.item[format] });
    }
  }

  function freshId() {
    return `text-${crypto.randomUUID?.() ?? `${Date.now()}-${++nextId}`}`;
  }

  function insertBox(box, edit = false) {
    stopEditing();
    const before = snapshot();
    layout.push(box);
    selectedIds = new Set([box.id]);
    clearAmbient();
    renderLayout();
    records.get(box.id).box.focus({ preventScroll: true });
    commit(before);
    if (edit) startEditing(box.id, { selectAll: true });
  }

  function addText(value = '输入文字', edit = true) {
    if (interaction) return;
    const count = layout.filter(item => item.kind === 'text').length % 5;
    insertBox(newTextBox(freshId(), { text: value, xPct: 8 + count * 1.4, yPct: 65 + count * 2.5 }), edit);
  }

  function deleteSelection() {
    if (!selectedIds.size || interaction) return;
    stopEditing();
    const before = snapshot();
    layout = layout.filter(item => !selectedIds.has(item.id));
    selectedIds = new Set();
    renderLayout();
    commit(before);
  }

  function moveLayer(toFront) {
    const item = records.get(singleSelection())?.item;
    if (!item || interaction) return;
    stopEditing();
    const before = snapshot();
    layout = layout.filter(box => box.id !== item.id);
    if (toFront) layout.push(item);
    else layout.unshift(item);
    renderLayout();
    commit(before);
  }

  function rememberCopy() {
    const item = records.get(singleSelection()).item;
    copiedBox = { serialized: JSON.stringify(item), plain: item.kind === 'divider' ? '—' : item.text };
    lastPaste = null;
    return copiedBox;
  }

  function pasteBox(serialized, plain) {
    let box = null;
    if (serialized) {
      try {
        box = normalizeBox(JSON.parse(serialized));
      } catch {
        // A clipboard with only usable plain text can still create a box.
      }
    }
    if (!box) {
      if (plain) addText(plain.replace(/\r\n?/g, '\n'), false);
      return;
    }

    const previous = lastPaste?.serialized === serialized ? records.get(lastPaste.id)?.item : null;
    const origin = previous ?? box;
    if (box.kind !== 'divider') box.kind = 'text';
    box.id = freshId();
    box.xPct = normalizeProperty('xPct', origin.xPct + 1800 / stageWidth());
    box.yPct = normalizeProperty('yPct', origin.yPct + 1800 / stageHeight());
    lastPaste = { id: box.id, serialized };
    insertBox(box);
  }

  window.addEventListener('pointermove', moveInteraction);
  window.addEventListener('pointerup', finishInteraction);
  window.addEventListener('pointercancel', event => finishInteraction(event, true));
  window.addEventListener('blur', () => finishInteraction(null, true));
  window.addEventListener('resize', notify);
  cover.addEventListener('pointerdown', beginMarquee);
  window.addEventListener('pointerdown', event => {
    if (interaction || event.target.closest?.('.editable-text-box, #text-drawer, #tuning-drawer')) return;
    select(null);
  });

  window.addEventListener('keydown', event => {
    if (cover.inert || event.defaultPrevented || event.isComposing || event.keyCode === 229 || composition) return;
    if (interaction) {
      if (event.code === 'Escape') {
        event.preventDefault();
        finishInteraction(null, true);
      }
      return;
    }
    const selectedId = singleSelection();
    const command = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (!editingId && isTypingTarget(event.target)) return;

    if (command && event.code === 'KeyC' && !editingId && selectedId) {
      rememberCopy();
      return;
    }
    if (command && event.code === 'KeyV' && !editingId && copiedBox) {
      clearTimeout(pasteFallback);
      const copy = copiedBox;
      // Let the native paste event read the current system clipboard first.
      pasteFallback = setTimeout(() => {
        if (!cover.inert && !editingId && !interaction && !isTypingTarget(document.activeElement)) pasteBox(copy.serialized, copy.plain);
      }, 150);
      return;
    }

    if (command && (event.code === 'KeyZ' || event.code === 'KeyY')) {
      event.preventDefault();
      restoreHistory(event.shiftKey || event.code === 'KeyY');
      return;
    }
    const hasTextSelected = selectedId && records.get(selectedId).item.kind !== 'divider';
    if (command && hasTextSelected && Object.hasOwn(FORMAT_SHORTCUTS, event.code)) {
      event.preventDefault();
      toggleFormat(FORMAT_SHORTCUTS[event.code]);
      return;
    }
    if (editingId) {
      if (event.code === 'Escape') {
        event.preventDefault();
        stopEditing();
        records.get(selectedId)?.box.focus({ preventScroll: true });
      }
      if (Object.hasOwn(NUDGE_DIRECTIONS, event.code) || ['Home', 'End', 'PageUp', 'PageDown'].includes(event.code)) {
        typingGroup = null;
      }
      return;
    }
    if (!selectedIds.size || command || event.altKey) return;
    if (event.code === 'Delete') {
      event.preventDefault();
      if (!event.repeat) deleteSelection();
      return;
    }
    if (event.target.closest?.('#text-drawer, #tuning-drawer')) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      select(null);
    } else if (selectedId && (event.code === 'Enter' || event.code === 'F2')) {
      event.preventDefault();
      startEditing(selectedId);
    } else if (Object.hasOwn(NUDGE_DIRECTIONS, event.code)) {
      event.preventDefault();
      const [x, y] = NUDGE_DIRECTIONS[event.code];
      const step = event.shiftKey ? 10 : 1;
      const before = snapshot();
      moveSelected(selectionOrigins(), x * step / stageWidth() * 100, y * step / stageHeight() * 100);
      commit(before);
    }
  });

  window.addEventListener('copy', event => {
    if (cover.inert) return;
    if (editingId || isTypingTarget(event.target)) {
      copiedBox = null;
      return;
    }
    if (!singleSelection() || event.defaultPrevented || !event.clipboardData) return;
    const { serialized, plain } = rememberCopy();
    event.clipboardData.setData('text/plain', plain);
    try {
      event.clipboardData.setData(BOX_MIME, serialized);
    } catch {
      // Some browsers filter custom clipboard types. Same-page copies still have a local fallback.
    }
    event.preventDefault();
  });

  window.addEventListener('paste', event => {
    clearTimeout(pasteFallback);
    if (cover.inert || editingId || interaction || event.defaultPrevented || isTypingTarget(event.target)) return;
    const plain = event.clipboardData?.getData('text/plain');
    const canUseFallback = !event.clipboardData?.types.length || plain === copiedBox?.plain;
    const serialized = event.clipboardData?.getData(BOX_MIME) || (canUseFallback ? copiedBox?.serialized : null);
    if (!serialized && !plain) return;
    event.preventDefault();
    pasteBox(serialized, plain);
  });

  document.addEventListener('selectionchange', () => { if (editingId) notify(); });

  function updateAmbient(dt, enabled) {
    if (!enabled || reducedMotion.matches || selectedIds.size || hoveredId || interaction) {
      clearAmbient();
      return;
    }
    let record = ambientRecord;
    if (!record) {
      const animated = layout.filter(item => item.frameAnimEnabled && !pendingEntries.has(item.id));
      if (!animated.length) return;
      record = records.get(animated[ambientIndex % animated.length].id);
    }
    const { item, box, frame, content, corner } = record;
    ambientTime += dt * item.frameAnimSpeed;
    if (ambientTime >= 9.4) {
      ambientTime = 0;
      ambientIndex += 1;
      clearAmbient();
      return;
    }
    const envelope = smoothstep(1.4, 2.55, ambientTime) * (1 - smoothstep(6.8, 8.1, ambientTime));
    if (envelope <= 0.002) {
      clearAmbient();
      return;
    }
    const phase = (ambientTime - 1.4) * 1.48;
    const breath = (Math.sin(phase) + Math.sin(phase * 2 + 0.3) * 0.24) * envelope * item.frameAnimStrength;
    ambientRecord = record;
    box.classList.add('is-ambient-breathing');
    frame.style.opacity = String(envelope * item.frameAnimOpacity);
    frame.style.transform = `scale(${1 + breath * 0.028}, ${1 + breath * 0.056})`;
    content.style.transform = `scale(${1 + breath * 0.011})`;
    corner?.classList.toggle('is-corner-pulse', envelope > 0.45);
  }

  function getView() {
    const record = records.get(singleSelection());
    const fontSize = record ? Number.parseFloat(getComputedStyle(record.content).fontSize) : null;
    const formats = editingId ? {
      bold: withBoldBase(record, () => document.queryCommandState('bold')),
      italic: document.queryCommandState('italic'),
      underline: document.queryCommandState('underline'),
    } : null;
    return {
      items: layout,
      selected: record?.item,
      selectionCount: selectedIds.size,
      size: record?.box.getBoundingClientRect(),
      fontSize,
      stageWidth: stageWidth(),
      stageHeight: stageHeight(),
      formats,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
    };
  }

  function setActLayout(actId, nextLayout, { fallbackToDefaults = false, instant = true } = {}) {
    const nextId = String(actId);
    if (interaction) finishInteraction(null, true);
    stopEditing();
    clearAmbient();
    selectedIds = new Set();
    hoveredId = null;
    beforeInput = null;
    composition = null;
    typingGroup = null;
    ambientTime = 0;
    ambientIndex = 0;

    currentActId = nextId;
    let history = historyByAct.get(currentActId);
    if (!history) {
      history = { undoStack: [], redoStack: [] };
      historyByAct.set(currentActId, history);
    }
    undoStack = history.undoStack;
    redoStack = history.redoStack;

    const animate = !instant && !reducedMotion.matches;
    const nextItems = loadTextLayout(nextLayout, { fallbackToDefaults });
    const outgoing = new Set(records.values());
    const retained = new Map();
    for (const item of nextItems) {
      const record = records.get(item.id);
      if (record?.item.kind !== item.kind) continue;
      retained.set(item.id, record);
      outgoing.delete(record);
    }
    // Existing act copies can have new IDs for the same text. Reuse those boxes too.
    for (const item of nextItems) {
      if (retained.has(item.id)) continue;
      const record = [...outgoing].find(previous => previous.item.kind === item.kind && previous.item.text === item.text);
      if (!record) continue;
      retained.set(item.id, record);
      outgoing.delete(record);
    }

    for (const box of exitingBoxes) box.remove();
    exitingBoxes.clear();
    const fades = [];
    for (const { box } of outgoing) {
      if (!animate || box.classList.contains('is-act-text-hidden')) {
        box.remove();
        continue;
      }
      box.inert = true;
      box.removeAttribute('id');
      delete box.dataset.textId;
      box.classList.add('is-act-text-hidden');
      const fade = box.getAnimations().find(animation => animation.transitionProperty === 'opacity');
      if (!fade) {
        box.remove();
        continue;
      }
      exitingBoxes.add(box);
      const remove = () => {
        box.remove();
        exitingBoxes.delete(box);
      };
      fades.push(fade.finished.then(remove, remove));
    }

    const incoming = new Set();
    records.clear();
    for (const item of nextItems) {
      const record = retained.get(item.id);
      if (!instant && (!record || record.box.classList.contains('is-act-text-hidden'))) incoming.add(item.id);
      if (!record) continue;
      record.box.id = `editable-${item.id}`;
      record.box.dataset.textId = item.id;
      records.set(item.id, record);
    }
    pendingEntries = incoming;
    layout = nextItems;
    if (instant) cover.classList.add('is-act-text-cut');
    renderLayout();
    if (instant) {
      void cover.offsetWidth;
      cover.classList.remove('is-act-text-cut');
    }
    notify();

    if (!incoming.size) return null;
    const reveal = () => {
      if (pendingEntries !== incoming) return;
      // Commit the hidden style before starting the incoming transition.
      void cover.offsetWidth;
      for (const id of incoming) {
        const box = records.get(id)?.box;
        if (!box) continue;
        box.classList.remove('is-act-text-hidden');
        box.inert = false;
      }
      incoming.clear();
    };
    return fades.length ? () => { Promise.all(fades).then(reveal); } : reveal;
  }

  renderLayout();
  const api = {
    addText,
    select,
    focusSelected,
    getView,
    getLayout: () => Object.fromEntries(layout.map(item => [item.id, structuredClone(item)])),
    getActId: () => currentActId,
    setActLayout,
    isEditing: () => Boolean(editingId),
    isSelected: () => selectedIds.size > 0,
    deselectAll() {
      if (interaction) finishInteraction(null, true);
      select(null);
    },
    setMarqueeEnabled(enabled) {
      if (!enabled && interaction?.marquee) finishInteraction(null, true);
      cover.classList.toggle('is-marquee-enabled', enabled);
    },
    changeSelected,
    moveLayer,
    toggleFormat,
    undo: () => restoreHistory(false),
    redo: () => restoreHistory(true),
    updateAmbient,
    onChange: listener => listeners.add(listener),
  };
  window.lusoryText = api;
  return api;
}
