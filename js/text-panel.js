const FONT_OPTIONS = [
  ['jakarta', 'Plus Jakarta Sans'], ['system', '系统字体'], ['serif', 'Cormorant Garamond'],
  ['georgia', 'Georgia'], ['mono', 'Consolas'], ['song', '宋体'], ['hei', '雅黑 / 苹方'],
];

const OBJECT_LABELS = { title: '封面标题', subtitle: '副标题', divider: '分割线', text: '文字框' };

function numberField(key, label, { min, max, step = 0.1 } = {}) {
  return `<label class="text-field">
    <span>${label}</span>
    <input type="number" name="${key}" step="${step}"
      ${min === undefined ? '' : `min="${min}"`} ${max === undefined ? '' : `max="${max}"`} />
  </label>`;
}

function selectField(key, label, options) {
  return `<label class="text-field">
    <span>${label}</span>
    <select name="${key}">${options.map(([value, title]) => `<option value="${value}">${title}</option>`).join('')}</select>
  </label>`;
}

function colorField(key, label) {
  return `<label class="text-color-field">
    <span>${label}</span>
    <output data-color="${key}"></output>
    <input class="tuning-color" type="color" name="${key}" />
  </label>`;
}

function objectLabel(item) {
  const name = OBJECT_LABELS[item.kind];
  const preview = item.text?.trim().replace(/\s+/g, ' ');
  if (!preview) return name;
  return `${name} · ${preview.slice(0, 24)}${preview.length > 24 ? '…' : ''}`;
}

function rounded(value) {
  return Math.round(value * 100) / 100;
}

export function createTextPanel(editor, { acts = [], initialActId = '1', onSelectAct } = {}) {
  const initialAct = acts.find(a => a.id === String(initialActId)) ?? acts[0];
  const initialLabel = initialAct?.label ?? '第 1 幕';
  const panel = document.createElement('aside');
  panel.id = 'text-drawer';
  panel.className = 'tuning-drawer text-drawer';
  panel.lang = 'zh-CN';
  panel.setAttribute('aria-labelledby', 'text-drawer-title');
  panel.setAttribute('aria-hidden', 'true');
  panel.inert = true;
  panel.innerHTML = `
    <div class="tuning-header">
      <div>
        <h2 class="tuning-title" id="text-drawer-title">文字编辑 <span class="act-badge" data-act-badge>${initialLabel}</span></h2>
        <p class="tuning-hint">按 <kbd>T</kbd> 收起</p>
        <p class="tuning-save-status" data-project-save-status role="status"></p>
      </div>
      <div class="tuning-header-actions">
        <button type="button" class="tuning-btn" data-action="undo" title="Ctrl + Z">撤销</button>
        <button type="button" class="tuning-btn" data-action="redo" title="Ctrl + Shift + Z">重做</button>
        <button type="button" class="tuning-close" data-action="close" aria-label="关闭文字编辑">×</button>
      </div>
    </div>
    <div class="act-switcher" data-act-switcher${acts.length ? '' : ' hidden'}>
      <div class="act-switcher-head">
        <span>幕次快速跳转</span>
        <span>共 ${acts.length} 幕 · 点击直达</span>
      </div>
      <div class="act-switcher-grid" role="group" aria-label="切换演讲幕次"></div>
    </div>
    <div class="tuning-body text-panel-body">
      <label class="text-field text-object-picker">
        <span>封面对象</span>
        <select id="cover-object-select"><option value="">未选择</option></select>
      </label>
      <div class="text-empty-state">
        <p>在封面空白处拖动框选，或按住 Ctrl 点击多个文字框。双击可编辑单个文字框。</p>
        <button type="button" class="text-add-button" data-action="add">＋ 添加文字框</button>
      </div>
      <div class="text-empty-state" data-group-selection hidden>
        <p data-selection-count></p>
        <p>拖动任一选中的框可移动整组。按住 Ctrl 点击可加选或取消单个框。</p>
      </div>
      <div class="text-properties" hidden>
        <details class="tuning-section" data-text-only open>
          <summary class="tuning-section-header">文字</summary>
          <div class="text-controls">
            ${selectField('fontFamily', '字体', FONT_OPTIONS)}
            <div class="text-field-grid">
              ${numberField('fontSize', '字号（px）', { min: 6 })}
              ${selectField('fontWeight', '字重', [['400', '常规'], ['500', '中等'], ['600', '半粗'], ['700', '粗体'], ['800', '特粗'], ['900', '极粗']])}
            </div>
            <div class="text-button-row" role="group" aria-label="强调样式">
              <button type="button" class="tuning-btn" data-format="bold" aria-label="粗体" title="粗体 · Ctrl + B"><b>B</b></button>
              <button type="button" class="tuning-btn" data-format="italic" aria-label="斜体" title="斜体 · Ctrl + I"><i>I</i></button>
              <button type="button" class="tuning-btn" data-format="underline" aria-label="下划线" title="下划线 · Ctrl + U"><u>U</u></button>
            </div>
            <div class="text-button-row" role="group" aria-label="水平对齐">
              <button type="button" class="tuning-btn" data-align="left">居左</button>
              <button type="button" class="tuning-btn" data-align="center">居中</button>
              <button type="button" class="tuning-btn" data-align="right">居右</button>
              <button type="button" class="tuning-btn" data-align="justify">两端</button>
            </div>
            <div class="text-field-grid">
              ${numberField('lineHeight', '行高（倍）', { min: 0.6, max: 4, step: 0.01 })}
              ${numberField('letterSpacing', '字距（em）', { min: -0.2, max: 1, step: 0.001 })}
            </div>
            ${colorField('textColor', '文字颜色')}
            ${numberField('opacity', '文字不透明度（%）', { min: 0, max: 100, step: 1 })}
          </div>
        </details>
        <details class="tuning-section" open>
          <summary class="tuning-section-header">位置与尺寸</summary>
          <div class="text-controls">
            <div class="text-field-grid">
              ${numberField('x', 'X 位置（px）')}
              ${numberField('y', 'Y 位置（px）')}
            </div>
            <div class="text-field-grid">
              <div data-text-only>${selectField('widthMode', '文字框宽度', [['auto', '自动适应文字'], ['fixed', '固定宽度并换行']])}</div>
              ${numberField('width', '宽度（px）', { min: 18 })}
            </div>
            <div class="text-field-grid" data-text-only>
              ${selectField('heightMode', '文字框高度', [['auto', '自动适应文字'], ['fixed', '设定最小高度']])}
              ${numberField('height', '最小高度（px）', { min: 18 })}
            </div>
            <div data-text-only>${selectField('verticalAlign', '垂直对齐', [['start', '顶端'], ['center', '居中'], ['end', '底端']])}</div>
            <div class="text-button-row" role="group" aria-label="图层顺序">
              <button type="button" class="tuning-btn" data-action="front">置于顶层</button>
              <button type="button" class="tuning-btn" data-action="back">置于底层</button>
            </div>
          </div>
        </details>
        <details class="tuning-section" data-text-only>
          <summary class="tuning-section-header">泛光与阴影</summary>
          <div class="text-controls">
            ${colorField('textGlowColor', '泛光颜色')}
            <div class="text-field-grid">
              ${numberField('textGlowOpacity', '泛光强度（%）', { min: 0, max: 100, step: 1 })}
              ${numberField('textGlowRadius', '泛光半径（px）', { min: 0, max: 64, step: 1 })}
            </div>
            ${numberField('textShadowOpacity', '阴影强度（%）', { min: 0, max: 100, step: 1 })}
          </div>
        </details>
        <details class="tuning-section" data-divider-only open>
          <summary class="tuning-section-header">分割线</summary>
          <div class="text-controls">
            ${colorField('dividerColor', '分割线颜色')}
            ${numberField('dividerOpacity', '分割线不透明度（%）', { min: 0, max: 100, step: 1 })}
          </div>
        </details>
        <details class="tuning-section">
          <summary class="tuning-section-header">选框与动效</summary>
          <div class="text-controls">
            ${colorField('frameAnimColor', '选框颜色')}
            <label class="text-color-field" data-text-only>
              <span>静置时播放呼吸动效</span>
              <input type="checkbox" name="frameAnimEnabled" />
            </label>
            <div class="text-field-grid" data-text-only>
              ${numberField('frameAnimOpacity', '动效透明度（%）', { min: 0, max: 100, step: 1 })}
              ${numberField('frameAnimStrength', '伸缩幅度', { min: 0, max: 2.5 })}
            </div>
            <div data-text-only>${numberField('frameAnimSpeed', '呼吸速度', { min: 0.3, max: 2.5 })}</div>
          </div>
        </details>
      </div>
    </div>
  `;
  document.body.append(panel);

  const picker = panel.querySelector('#cover-object-select');
  const emptyState = panel.querySelector('.text-empty-state');
  const groupState = panel.querySelector('[data-group-selection]');
  const groupCount = groupState.querySelector('[data-selection-count]');
  const properties = panel.querySelector('.text-properties');
  const fields = new Map(Array.from(properties.querySelectorAll('input, select'), input => [input.name, input]));
  const alignButtons = Array.from(properties.querySelectorAll('[data-align]'));
  const formatButtons = Array.from(properties.querySelectorAll('[data-format]'));
  const colorValues = new Map(Array.from(properties.querySelectorAll('[data-color]'), output => [output.dataset.color, output]));
  const textSections = properties.querySelectorAll('[data-text-only]');
  const dividerSections = properties.querySelectorAll('[data-divider-only]');
  const buttons = Object.fromEntries(Array.from(panel.querySelectorAll('[data-action]'), button => [button.dataset.action, button]));
  const percentages = ['opacity', 'textGlowOpacity', 'textShadowOpacity', 'dividerOpacity', 'frameAnimOpacity'];
  let open = false;
  let lastOptions = '';

  function sync() {
    if (!open) return;
    const view = editor.getView();
    const { items, selected, selectionCount, size, stageWidth, stageHeight, formats } = view;
    const options = items.map(item => [item.id, objectLabel(item)]);
    const signature = JSON.stringify(options);
    if (lastOptions !== signature) {
      picker.replaceChildren(new Option('未选择', ''), ...options.map(([id, label]) => new Option(label, id)));
      lastOptions = signature;
    }
    picker.value = selected?.id ?? '';
    picker.closest('label').hidden = selectionCount > 1;
    emptyState.hidden = selectionCount > 0;
    groupState.hidden = selectionCount < 2;
    if (!groupState.hidden) groupCount.textContent = `已选中 ${selectionCount} 个封面对象`;
    properties.hidden = !selected;
    buttons.undo.disabled = !view.canUndo;
    buttons.redo.disabled = !view.canRedo;
    if (!selected) return;

    const isDivider = selected.kind === 'divider';
    for (const section of textSections) section.hidden = isDivider;
    for (const section of dividerSections) section.hidden = !isDivider;
    buttons.front.disabled = selected === items.at(-1);
    buttons.back.disabled = selected === items[0];

    const values = {
      ...selected,
      x: rounded(selected.xPct / 100 * stageWidth),
      y: rounded(selected.yPct / 100 * stageHeight),
      widthMode: selected.widthVw === null ? 'auto' : 'fixed',
      heightMode: selected.heightVh === null ? 'auto' : 'fixed',
      width: rounded(isDivider ? Math.max(18, selected.widthVw / 100 * stageWidth) : size.width),
      height: rounded(selected.heightVh === null ? size.height : selected.heightVh / 100 * stageHeight),
      fontSize: rounded(view.fontSize),
    };
    for (const key of percentages) values[key] = rounded(selected[key] * 100);
    fields.get('width').disabled = selected.widthVw === null;
    fields.get('height').disabled = selected.heightVh === null;
    fields.get('verticalAlign').disabled = selected.heightVh === null;
    for (const [key, input] of fields) {
      if (values[key] === undefined || Number.isNaN(values[key])) continue;
      if (input.type === 'checkbox') input.checked = Boolean(values[key]);
      else if (input.value !== String(values[key])) input.value = String(values[key]);
    }
    for (const [key, output] of colorValues) output.value = selected[key] ?? '';
    for (const button of alignButtons) button.setAttribute('aria-pressed', String(button.dataset.align === selected.align));
    for (const button of formatButtons) {
      const format = button.dataset.format;
      const pressed = formats ? formats[format] :
        (format === 'bold' ? selected.fontWeight >= 700 : Boolean(selected[format]));
      button.setAttribute('aria-pressed', String(pressed));
    }
  }

  function changeField(input) {
    const { selected, size, stageWidth, stageHeight } = editor.getView();
    if (!selected) return;
    const key = input.name;
    let value = input.value;
    if (input.type === 'number') {
      value = input.valueAsNumber;
      if (!Number.isFinite(value)) {
        sync();
        return;
      }
    }
    if (input.type === 'checkbox') value = input.checked;
    if (key === 'fontWeight') value = Number(value);
    if (percentages.includes(key)) value /= 100;

    const positionOrSize = {
      x: ['xPct', 100 / stageWidth],
      y: ['yPct', 100 / stageHeight],
      fontSize: ['fontSizeVw', 100 / stageWidth],
      width: ['widthVw', 100 / stageWidth],
      height: ['heightVh', 100 / stageHeight],
    };
    if (key === 'widthMode') editor.changeSelected({ widthVw: value === 'auto' ? null : size.width / stageWidth * 100 });
    else if (key === 'heightMode') editor.changeSelected({ heightVh: value === 'auto' ? null : size.height / stageHeight * 100 });
    else if (Object.hasOwn(positionOrSize, key)) {
      const [property, scale] = positionOrSize[key];
      editor.changeSelected({ [property]: value * scale });
    } else {
      editor.changeSelected({ [key]: value });
    }
  }

  function setOpen(next) {
    if (!next && panel.contains(document.activeElement)) {
      if (editor.isSelected()) editor.focusSelected();
      else document.activeElement.blur();
    }
    open = next;
    editor.setMarqueeEnabled(next);
    panel.inert = !next;
    panel.classList.toggle('is-open', next);
    panel.setAttribute('aria-hidden', String(!next));
    sync();
  }

  panel.addEventListener('pointermove', event => event.stopPropagation());
  picker.addEventListener('change', () => editor.select(picker.value || null, true));
  properties.addEventListener('change', event => {
    if (fields.get(event.target.name) === event.target) changeField(event.target);
  });
  properties.addEventListener('keydown', event => {
    if (event.code === 'Enter' && event.target.type === 'number') {
      event.preventDefault();
      editor.focusSelected();
    }
  });
  for (const button of formatButtons) {
    button.addEventListener('pointerdown', event => { if (editor.isEditing()) event.preventDefault(); });
    button.addEventListener('click', () => editor.toggleFormat(button.dataset.format));
  }
  for (const button of alignButtons) {
    button.addEventListener('click', () => editor.changeSelected({ align: button.dataset.align }));
  }
  buttons.add.addEventListener('click', () => editor.addText());
  buttons.close.addEventListener('click', () => setOpen(false));
  buttons.undo.addEventListener('click', editor.undo);
  buttons.redo.addEventListener('click', editor.redo);
  buttons.front.addEventListener('click', () => editor.moveLayer(true));
  buttons.back.addEventListener('click', () => editor.moveLayer(false));
  const actBadge = panel.querySelector('[data-act-badge]');
  const actGrid = panel.querySelector('.act-switcher-grid');
  const actButtons = new Map();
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

  function setActiveAct(actId, label) {
    const activeId = String(actId);
    const resolvedLabel = label ?? acts.find(a => String(a.id) === activeId)?.label;
    if (actBadge && resolvedLabel) actBadge.textContent = resolvedLabel;
    for (const [id, btn] of actButtons) {
      const active = id === activeId;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    }
  }
  setActiveAct(initialActId, initialLabel);

  editor.onChange(sync);

  return {
    isOpen: () => open,
    toggle: () => setOpen(!open),
    close: () => setOpen(false),
    setActiveAct,
    setActLabel(label) {
      if (actBadge) actBadge.textContent = label;
    },
  };
}
