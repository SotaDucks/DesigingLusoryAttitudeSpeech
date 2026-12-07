const CONFIG_URL = new URL('../presentation.json', import.meta.url);
const DRAFT_KEY = 'lusory_project_draft_v2';
const LEGACY_DRAFT_KEY = 'lusory_project_draft_v1';
const SAVE_INTERVAL_MS = 120;
const RETRY_INTERVAL_MS = 2000;

function normalizeActId(actId) {
  return String(actId ?? '1');
}

function actSections(data) {
  const result = {};
  if (data?.scene && typeof data.scene === 'object' && !Array.isArray(data.scene)) {
    result.scene = structuredClone(data.scene);
  }
  if (Array.isArray(data?.textLayout)) {
    result.textLayout = structuredClone(data.textLayout);
  }
  if (data?.props && typeof data.props === 'object' && !Array.isArray(data.props)) {
    result.props = structuredClone(data.props);
  }
  return result;
}

function extractActs(data) {
  const acts = {};
  if (data?.acts && typeof data.acts === 'object' && !Array.isArray(data.acts)) {
    for (const [actId, value] of Object.entries(data.acts)) {
      const cleaned = actSections(value);
      if (Object.keys(cleaned).length) acts[normalizeActId(actId)] = cleaned;
    }
  }
  // Legacy migration: top-level scene / textLayout map cleanly to Act "1"
  const legacy = actSections(data);
  if (Object.keys(legacy).length) {
    acts['1'] = { ...legacy, ...acts['1'] };
  }
  return acts;
}

function mergeActMaps(base, overlay) {
  const result = {};
  for (const [actId, sec] of Object.entries(base || {})) {
    result[actId] = structuredClone(sec);
  }
  for (const [actId, sec] of Object.entries(overlay || {})) {
    result[actId] = { ...(result[actId] || {}), ...structuredClone(sec) };
  }
  return result;
}

function hasAnyActEntries(actMap) {
  return Object.values(actMap).some(sec => sec && Object.keys(sec).length > 0);
}

function readDraft() {
  try {
    const current = JSON.parse(localStorage.getItem(DRAFT_KEY));
    if (current) return current;
    return JSON.parse(localStorage.getItem(LEGACY_DRAFT_KEY));
  } catch {
    return null;
  }
}

async function loadFile() {
  let writable = false;
  try {
    const response = await fetch(CONFIG_URL, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    writable = response.headers.get('X-Lusory-Editor') === 'writable';
    if (!response.ok) return { writable, unavailable: response.status !== 404 };
    const config = await response.json();
    if (config?.version !== 1) return { writable, unavailable: true };
    return { config, writable, unavailable: false };
  } catch {
    return { writable, unavailable: true };
  }
}

export async function openPresentationStore(acts) {
  const { config, writable, unavailable } = await loadFile();
  const fromFileActs = extractActs(config);
  const draft = readDraft();
  let revision = config?.revision ?? null;
  let sentRevision = null;
  const matchesDraft = draft?.revision === revision || (revision && draft?.sentRevision === revision);
  const actVersions = Object.fromEntries(acts.map(({ id, draftVersion = 1 }) => [id, draftVersion]));
  const draftActs = matchesDraft ? extractActs(draft.changes) : {};
  let pendingActs = Object.fromEntries(
    Object.entries(draftActs).filter(([actId]) =>
      Object.hasOwn(actVersions, actId) && (draft.actVersions?.[actId] ?? 1) === actVersions[actId]
    )
  );
  let initialActs = {};
  // Live merged per-act cache (isolated by actId -> { scene, textLayout, props })
  let actsCache = mergeActMaps(fromFileActs, pendingActs);
  let writing = null;
  let timer = null;
  let indicators = [];
  let status = unavailable ? '项目配置读取失败' : '已加载项目配置';
  let statusIsError = unavailable;
  if (!unavailable && writable) status = '项目文件自动保存';
  if (!unavailable && !writable && (!config || hasAnyActEntries(pendingActs))) status = '已保存到当前浏览器';

  function setStatus(message, error = false) {
    status = message;
    statusIsError = error;
    for (const indicator of indicators) {
      if (indicator.textContent !== status) indicator.textContent = status;
      indicator.classList.toggle('has-save-error', statusIsError);
    }
  }

  function rememberDraft() {
    try {
      const mergedChanges = mergeActMaps(writing?.changes?.acts, pendingActs);
      if (hasAnyActEntries(mergedChanges)) {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({
          revision,
          sentRevision,
          actVersions,
          changes: { acts: mergedChanges },
        }));
      } else {
        localStorage.removeItem(DRAFT_KEY);
        localStorage.removeItem(LEGACY_DRAFT_KEY);
      }
      return true;
    } catch {
      return false;
    }
  }

  function hasUpdates() {
    return hasAnyActEntries(pendingActs) || hasAnyActEntries(initialActs);
  }

  function schedule(delay) {
    if (timer !== null || writing) return;
    timer = setTimeout(flush, delay);
  }

  async function flush() {
    clearTimeout(timer);
    timer = null;
    if (!writable || writing || !hasUpdates()) return;

    const batch = {
      changes: hasAnyActEntries(pendingActs) ? { acts: pendingActs } : {},
      defaults: hasAnyActEntries(initialActs) ? { acts: initialActs } : {},
      revision: crypto.randomUUID(),
    };
    pendingActs = {};
    initialActs = {};
    writing = batch;
    sentRevision = batch.revision;
    rememberDraft();
    setStatus('正在保存到项目文件…');

    try {
      const body = JSON.stringify(batch);
      const response = await fetch(CONFIG_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: new Blob([body]).size <= 60 * 1024,
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error(`Save failed (${response.status})`);
      const saved = await response.json();
      if (saved.version !== 1) throw new Error('Unexpected save response');
      // Mark written sections as persisted in fromFileActs so initializeAct never overwrites them
      for (const [actId, sec] of Object.entries(batch.defaults.acts || {})) {
        fromFileActs[actId] = { ...structuredClone(sec), ...(fromFileActs[actId] || {}) };
      }
      for (const [actId, sec] of Object.entries(batch.changes.acts || {})) {
        fromFileActs[actId] = { ...(fromFileActs[actId] || {}), ...structuredClone(sec) };
      }
      revision = saved.revision ?? null;
      sentRevision = null;
      writing = null;
      rememberDraft();
      if (hasUpdates()) schedule(0);
      else setStatus('已保存到 presentation.json');
    } catch {
      pendingActs = mergeActMaps(batch.changes.acts, pendingActs);
      initialActs = mergeActMaps(batch.defaults.acts, initialActs);
      writing = null;
      const cached = rememberDraft();
      setStatus(cached ? '文件保存失败，浏览器已保留修改' : '文件保存失败，正在重试', true);
      schedule(RETRY_INTERVAL_MS);
    }
  }

  function getAct(actId) {
    const id = normalizeActId(actId);
    return structuredClone(actsCache[id] || {});
  }

  function hasActSection(actId, section) {
    const id = normalizeActId(actId);
    return Boolean(actsCache[id] && Object.hasOwn(actsCache[id], section));
  }

  function saveAct(actId, section, value) {
    const id = normalizeActId(actId);
    const cloned = structuredClone(value);
    actsCache[id] = { ...(actsCache[id] || {}), [section]: cloned };
    pendingActs[id] = { ...(pendingActs[id] || {}), [section]: structuredClone(cloned) };
    const cached = rememberDraft();
    if (writable) {
      if (!statusIsError) setStatus('正在保存到项目文件…');
      schedule(SAVE_INTERVAL_MS);
    } else {
      setStatus(cached ? '已保存到当前浏览器' : '浏览器保存失败', !cached);
    }
  }

  function initializeAct(actId, values) {
    const id = normalizeActId(actId);
    const actInFile = fromFileActs[id] || {};
    const actInCache = actsCache[id] || {};
    let added = false;
    for (const key of ['scene', 'textLayout', 'props']) {
      if (values[key] === undefined) continue;
      if (!Object.hasOwn(actInCache, key)) {
        actInCache[key] = structuredClone(values[key]);
      }
      if (writable && !Object.hasOwn(actInFile, key)) {
        initialActs[id] = { ...(initialActs[id] || {}), [key]: structuredClone(values[key]) };
        added = true;
      }
    }
    actsCache[id] = actInCache;
    if (!writable) return;
    if (added || hasUpdates()) void flush();
    else setStatus('已保存到 presentation.json');
  }

  if (writable) {
    window.addEventListener('online', flush);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); });
  }

  return {
    get data() {
      return getAct('1');
    },
    getAct,
    hasActSection,
    saveAct,
    initializeAct,
    connectStatus(elements) {
      indicators = elements;
      setStatus(status, statusIsError);
    },
    // Backwards-compatible Act 1 shorthands
    initialize: values => initializeAct('1', values),
    save: (key, value) => saveAct('1', key, value),
  };
}
