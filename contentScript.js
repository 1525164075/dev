(function () {
  const STYLE_ID = 'css-box-inspector-style';
  const ROOT_ID = 'css-box-inspector-root';
  const BLOCKED_EVENTS = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'contextmenu'];

  const inspectorState = {
    enabled: false,
    locked: false,
    currentElement: null,
    anchorElement: null,
    hoverElement: null,
    distanceModifierActive: false
  };

  const overlay = {
    root: null,
    margin: null,
    border: null,
    padding: null,
    content: null,
    panel: null,
    measurements: null
  };

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'INSPECTOR_ENABLE') {
      enableInspector();
    }
    if (message?.type === 'INSPECTOR_DISABLE') {
      disableInspector();
    }
  });

  chrome.runtime.sendMessage({ type: 'CONTENT_SYNC_STATE' }, (response) => {
    if (chrome.runtime.lastError) {
      return;
    }
    if (response?.active) {
      enableInspector();
    }
  });

  function enableInspector() {
    if (inspectorState.enabled) {
      return;
    }
    inspectorState.enabled = true;
    inspectorState.locked = false;
    inspectorState.currentElement = null;
    inspectorState.anchorElement = null;
    inspectorState.hoverElement = null;
    inspectorState.distanceModifierActive = false;
    ensureOverlay();
    showIdlePanel();

    document.addEventListener('pointermove', handlePointerMove, true);
    document.addEventListener('click', handleClick, true);
    document.addEventListener('keydown', handleKeydown, true);
    document.addEventListener('keyup', handleKeyup, true);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange, true);
    BLOCKED_EVENTS.forEach((type) => {
      document.addEventListener(type, swallowEvent, true);
    });

    overlay.root.classList.remove('cbi-hidden');
  }

  function disableInspector(options = {}) {
    if (!inspectorState.enabled) {
      return;
    }
    inspectorState.enabled = false;
    inspectorState.locked = false;
    inspectorState.currentElement = null;
    inspectorState.anchorElement = null;
    inspectorState.hoverElement = null;
    inspectorState.distanceModifierActive = false;

    document.removeEventListener('pointermove', handlePointerMove, true);
    document.removeEventListener('click', handleClick, true);
    document.removeEventListener('keydown', handleKeydown, true);
    document.removeEventListener('keyup', handleKeyup, true);
    window.removeEventListener('scroll', handleViewportChange, true);
    window.removeEventListener('resize', handleViewportChange, true);
    BLOCKED_EVENTS.forEach((type) => {
      document.removeEventListener(type, swallowEvent, true);
    });

    if (overlay.root) {
      overlay.root.classList.add('cbi-hidden');
    }

    inspectorState.hoverElement = null;
    inspectorState.distanceModifierActive = false;
    hideDistanceMeasurements();
    hideAllMeasurements();

    if (options.notifyBackground) {
      chrome.runtime.sendMessage({ type: 'CONTENT_FORCE_DISABLE' }, () => {});
    }
  }

  function ensureOverlay() {
    if (overlay.root) {
      return;
    }
    ensureStyles();

    const root = document.createElement('div');
    root.id = ROOT_ID;
    root.className = 'cbi-hidden';

    const marginLayer = document.createElement('div');
    marginLayer.className = 'cbi-layer cbi-layer--margin';

    const borderLayer = document.createElement('div');
    borderLayer.className = 'cbi-layer cbi-layer--border';

    const paddingLayer = document.createElement('div');
    paddingLayer.className = 'cbi-layer cbi-layer--padding';

    const contentLayer = document.createElement('div');
    contentLayer.className = 'cbi-layer cbi-layer--content';

    const panel = document.createElement('div');
    panel.className = 'cbi-panel';

    root.append(marginLayer, borderLayer, paddingLayer, contentLayer, panel);

    const measurements = createMeasurementElements(root);

    document.documentElement.appendChild(root);

    overlay.root = root;
    overlay.margin = marginLayer;
    overlay.border = borderLayer;
    overlay.padding = paddingLayer;
    overlay.content = contentLayer;
    overlay.panel = panel;
    overlay.measurements = measurements;
  }

  function createMeasurementElements(root) {
    const definitions = [
      { key: 'contentWidth', axis: 'h', variant: 'content' },
      { key: 'contentHeight', axis: 'v', variant: 'content' },
      { key: 'paddingTop', axis: 'v', variant: 'padding' },
      { key: 'paddingBottom', axis: 'v', variant: 'padding' },
      { key: 'paddingLeft', axis: 'h', variant: 'padding' },
      { key: 'paddingRight', axis: 'h', variant: 'padding' },
      { key: 'marginTop', axis: 'v', variant: 'margin' },
      { key: 'marginBottom', axis: 'v', variant: 'margin' },
      { key: 'marginLeft', axis: 'h', variant: 'margin' },
      { key: 'marginRight', axis: 'h', variant: 'margin' },
      { key: 'distanceHorizontal', axis: 'h', variant: 'distance' },
      { key: 'distanceVertical', axis: 'v', variant: 'distance' }
    ];

    return definitions.reduce((acc, def) => {
      const el = document.createElement('div');
      el.className = `cbi-measure cbi-measure--${def.axis} cbi-measure--${def.variant}`;
      el.style.display = 'none';

      const line = document.createElement('div');
      line.className = 'cbi-measure-line';
      const label = document.createElement('span');
      label.className = 'cbi-measure-label';

      el.append(line, label);
      root.appendChild(el);

      acc[def.key] = { el, label };
      return acc;
    }, {});
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${ROOT_ID} {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 2147483646;
        font-family: "Inter", "Segoe UI", system-ui, sans-serif;
        cursor: crosshair;
      }
      #${ROOT_ID}.cbi-hidden {
        display: none;
      }
      #${ROOT_ID} .cbi-layer {
        position: absolute;
        border-radius: 2px;
        border: 1px solid transparent;
      }
      #${ROOT_ID} .cbi-layer--margin {
        background: rgba(251, 191, 36, 0.25);
        border-color: rgba(217, 119, 6, 0.6);
      }
      #${ROOT_ID} .cbi-layer--border {
        background: rgba(249, 115, 22, 0.18);
        border-color: rgba(249, 115, 22, 0.6);
      }
      #${ROOT_ID} .cbi-layer--padding {
        background: rgba(59, 130, 246, 0.22);
        border-color: rgba(59, 130, 246, 0.5);
      }
      #${ROOT_ID} .cbi-layer--content {
        background: rgba(16, 185, 129, 0.28);
        border-color: rgba(16, 185, 129, 0.7);
      }
      #${ROOT_ID} .cbi-panel {
        position: absolute;
        left: 0;
        top: 0;
        max-width: 320px;
        min-width: 220px;
        color: #f9fafb;
        background: rgba(15, 23, 42, 0.35);
        border: 1px solid rgba(148, 163, 184, 0.3);
        border-radius: 10px;
        padding: 12px;
        box-shadow: 0 12px 32px rgba(15, 23, 42, 0.35);
        pointer-events: none;
        backdrop-filter: blur(14px);
      }
      #${ROOT_ID} .cbi-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: center;
        margin-bottom: 8px;
        font-size: 13px;
      }
      #${ROOT_ID} .cbi-node {
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #${ROOT_ID} .cbi-size {
        font-family: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 12px;
        color: #67e8f9;
        white-space: nowrap;
      }
      #${ROOT_ID} .cbi-box-row {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
        font-size: 12px;
      }
      #${ROOT_ID} .cbi-box-label {
        font-weight: 600;
        min-width: 56px;
      }
      #${ROOT_ID} .cbi-box-values {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 4px 8px;
        font-family: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
      }
      #${ROOT_ID} .cbi-box-values span {
        opacity: 0.85;
      }
      #${ROOT_ID} .cbi-gap-row {
        display: flex;
        justify-content: space-between;
        font-size: 12px;
        margin-top: 4px;
      }
      #${ROOT_ID} .cbi-gap-row span:last-child {
        font-family: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
      }
      #${ROOT_ID} .cbi-compare {
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid rgba(148, 163, 184, 0.3);
      }
      #${ROOT_ID} .cbi-compare-header {
        display: grid;
        grid-template-columns: auto 1fr auto;
        gap: 6px;
        align-items: center;
        font-size: 12px;
        margin-bottom: 6px;
        color: rgba(248, 250, 252, 0.85);
      }
      #${ROOT_ID} .cbi-compare-title {
        font-weight: 600;
        color: #f87171;
        letter-spacing: 0.02em;
      }
      #${ROOT_ID} .cbi-compare-node {
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #${ROOT_ID} .cbi-compare-size {
        font-family: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
        color: #fb7185;
      }
      #${ROOT_ID} .cbi-measure {
        position: absolute;
        pointer-events: none;
        font-family: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
        font-size: 11px;
        color: #fcd34d;
        text-shadow: 0 0 6px rgba(15, 23, 42, 0.75);
      }
      #${ROOT_ID} .cbi-measure--content {
        color: #6ee7b7;
      }
      #${ROOT_ID} .cbi-measure--padding {
        color: #93c5fd;
      }
      #${ROOT_ID} .cbi-measure--margin {
        color: #fcd34d;
      }
      #${ROOT_ID} .cbi-measure--distance {
        color: #f87171;
      }
      #${ROOT_ID} .cbi-measure-line {
        position: absolute;
        background: currentColor;
        opacity: 0.85;
      }
      #${ROOT_ID} .cbi-measure-line::before,
      #${ROOT_ID} .cbi-measure-line::after {
        content: '';
        position: absolute;
        background: currentColor;
        opacity: 0.9;
      }
      #${ROOT_ID} .cbi-measure--h {
        height: 20px;
      }
      #${ROOT_ID} .cbi-measure--h .cbi-measure-line {
        left: 0;
        right: 0;
        top: 50%;
        height: 1px;
        transform: translateY(-50%);
      }
      #${ROOT_ID} .cbi-measure--h .cbi-measure-line::before,
      #${ROOT_ID} .cbi-measure--h .cbi-measure-line::after {
        width: 1px;
        height: 6px;
        top: 50%;
        transform: translateY(-50%);
      }
      #${ROOT_ID} .cbi-measure--h .cbi-measure-line::before {
        left: 0;
      }
      #${ROOT_ID} .cbi-measure--h .cbi-measure-line::after {
        right: 0;
      }
      #${ROOT_ID} .cbi-measure--h .cbi-measure-label {
        left: 50%;
        top: -2px;
        transform: translate(-50%, -100%);
      }
      #${ROOT_ID} .cbi-measure--v {
        width: 28px;
      }
      #${ROOT_ID} .cbi-measure--v .cbi-measure-line {
        top: 0;
        bottom: 0;
        width: 1px;
        left: 50%;
        transform: translateX(-50%);
      }
      #${ROOT_ID} .cbi-measure--v .cbi-measure-line::before,
      #${ROOT_ID} .cbi-measure--v .cbi-measure-line::after {
        width: 6px;
        height: 1px;
        left: 50%;
        transform: translateX(-50%);
      }
      #${ROOT_ID} .cbi-measure--v .cbi-measure-line::before {
        top: 0;
      }
      #${ROOT_ID} .cbi-measure--v .cbi-measure-line::after {
        bottom: 0;
      }
      #${ROOT_ID} .cbi-measure--v .cbi-measure-label {
        left: 100%;
        top: 50%;
        transform: translate(8px, -50%);
      }
      #${ROOT_ID} .cbi-measure-label {
        position: absolute;
        padding: 2px 6px;
        border-radius: 999px;
        border: 1px solid rgba(248, 250, 252, 0.25);
        background: rgba(15, 23, 42, 0.92);
        color: inherit;
        white-space: nowrap;
      }
      #${ROOT_ID} .cbi-hint {
        font-size: 11px;
        margin-top: 10px;
        color: rgba(248, 250, 252, 0.75);
      }
    `;
    document.documentElement.appendChild(style);
  }

  function handlePointerMove(event) {
    if (!inspectorState.enabled) {
      return;
    }
    const target = findElement(event.target);
    const hasModifier = hasDistanceModifier(event);
    if (hasModifier !== inspectorState.distanceModifierActive) {
      inspectorState.distanceModifierActive = hasModifier;
      if (!hasModifier) {
        inspectorState.hoverElement = null;
        hideDistanceMeasurements();
        if (inspectorState.locked && inspectorState.anchorElement) {
          inspectorState.currentElement = inspectorState.anchorElement;
          updateOverlay(inspectorState.anchorElement);
        }
      }
    }

    if (inspectorState.locked) {
      const anchor = inspectorState.anchorElement && inspectorState.anchorElement.isConnected
        ? inspectorState.anchorElement
        : null;
      if (!anchor) {
        inspectorState.locked = false;
        inspectorState.anchorElement = null;
      } else if (!inspectorState.distanceModifierActive) {
        inspectorState.hoverElement = null;
        hideDistanceMeasurements();
        inspectorState.currentElement = anchor;
        updateOverlay(anchor);
        return;
      } else {
        if (!target || target === anchor) {
          inspectorState.hoverElement = null;
          hideDistanceMeasurements();
          inspectorState.currentElement = anchor;
          updateOverlay(anchor);
          return;
        }
        const anchorMetrics = collectMetrics(anchor);
        if (!anchorMetrics) {
          return;
        }
        inspectorState.hoverElement = target;
        inspectorState.currentElement = target;
        updateOverlay(target, {
          comparison: {
            element: anchor,
            metrics: anchorMetrics
          }
        });
        renderDistanceToTarget(target);
        return;
      }
    }

    if (!target || target === inspectorState.currentElement) {
      return;
    }
    hideDistanceMeasurements();
    inspectorState.hoverElement = null;
    inspectorState.currentElement = target;
    updateOverlay(target);
  }

  function handleClick(event) {
    if (!inspectorState.enabled) {
      return;
    }
    const target = findElement(event.target);
    if (!target) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    if (event.shiftKey && inspectorState.locked) {
      inspectorState.locked = false;
      inspectorState.anchorElement = null;
      inspectorState.distanceModifierActive = false;
      inspectorState.hoverElement = null;
      hideDistanceMeasurements();
      updateOverlay(target);
      return;
    }

    inspectorState.locked = true;
    inspectorState.anchorElement = target;
    inspectorState.currentElement = target;
    inspectorState.hoverElement = null;
    hideDistanceMeasurements();
    updateOverlay(target);
  }

  function handleKeydown(event) {
    if (!inspectorState.enabled) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      disableInspector({ notifyBackground: true });
      return;
    }
    if (isDistanceModifierKey(event.key)) {
      const modifierActive = hasDistanceModifier(event);
      inspectorState.distanceModifierActive = modifierActive;
      if (!modifierActive) {
        inspectorState.hoverElement = null;
        hideDistanceMeasurements();
        return;
      }
      if (inspectorState.locked && inspectorState.hoverElement) {
        renderDistanceToTarget(inspectorState.hoverElement);
      }
    }
  }

  function handleKeyup(event) {
    if (!inspectorState.enabled) {
      return;
    }
    if (!isDistanceModifierKey(event.key)) {
      return;
    }
    const modifierActive = hasDistanceModifier(event);
    inspectorState.distanceModifierActive = modifierActive;
    if (!modifierActive) {
      inspectorState.hoverElement = null;
      hideDistanceMeasurements();
      if (inspectorState.locked && inspectorState.anchorElement) {
        inspectorState.currentElement = inspectorState.anchorElement;
        updateOverlay(inspectorState.anchorElement);
      }
      return;
    }
    if (inspectorState.locked && inspectorState.hoverElement) {
      renderDistanceToTarget(inspectorState.hoverElement);
    }
  }

  function handleViewportChange() {
    if (!inspectorState.enabled) {
      return;
    }
    if (inspectorState.locked && inspectorState.anchorElement && !inspectorState.anchorElement.isConnected) {
      inspectorState.locked = false;
      inspectorState.anchorElement = null;
      inspectorState.hoverElement = null;
      inspectorState.distanceModifierActive = false;
    }

    let elementToShow = inspectorState.currentElement;
    if (!elementToShow || !elementToShow.isConnected) {
      if (inspectorState.locked && inspectorState.anchorElement) {
        inspectorState.currentElement = inspectorState.anchorElement;
        elementToShow = inspectorState.anchorElement;
      } else {
        inspectorState.currentElement = null;
        hideDistanceMeasurements();
        showIdlePanel();
        return;
      }
    }

    updateOverlay(elementToShow);

    if (inspectorState.locked && inspectorState.distanceModifierActive && inspectorState.hoverElement && inspectorState.hoverElement.isConnected) {
      renderDistanceToTarget(inspectorState.hoverElement);
    } else {
      hideDistanceMeasurements();
    }
  }

  function swallowEvent(event) {
    if (!inspectorState.enabled) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function findElement(node) {
    if (!node) {
      return null;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      return node;
    }
    return node.parentElement;
  }

  function updateOverlay(element, options = {}) {
    if (!element || !overlay.root) {
      return null;
    }
    const metrics = options.metrics ?? collectMetrics(element);
    if (!metrics) {
      return null;
    }

    applyRect(overlay.margin, metrics.marginRect);
    applyRect(overlay.border, metrics.borderRect);
    applyRect(overlay.padding, metrics.paddingRect);
    applyRect(overlay.content, metrics.contentRect);

    overlay.margin.style.display = 'block';
    overlay.border.style.display = 'block';
    overlay.padding.style.display = 'block';
    overlay.content.style.display = 'block';

    updatePanel(element, metrics, options.comparison);
    updateMeasurements(metrics);
    return metrics;
  }

  function collectMetrics(element) {
    if (!element.isConnected) {
      return null;
    }
    const rect = element.getBoundingClientRect();
    const styles = window.getComputedStyle(element);
    const margin = {
      top: toNumber(styles.marginTop),
      right: toNumber(styles.marginRight),
      bottom: toNumber(styles.marginBottom),
      left: toNumber(styles.marginLeft)
    };
    const border = {
      top: toNumber(styles.borderTopWidth),
      right: toNumber(styles.borderRightWidth),
      bottom: toNumber(styles.borderBottomWidth),
      left: toNumber(styles.borderLeftWidth)
    };
    const padding = {
      top: toNumber(styles.paddingTop),
      right: toNumber(styles.paddingRight),
      bottom: toNumber(styles.paddingBottom),
      left: toNumber(styles.paddingLeft)
    };

    const marginRect = {
      top: rect.top - margin.top,
      left: rect.left - margin.left,
      width: rect.width + margin.left + margin.right,
      height: rect.height + margin.top + margin.bottom
    };
    const borderRect = {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height
    };
    const paddingWidth = Math.max(0, rect.width - border.left - border.right);
    const paddingHeight = Math.max(0, rect.height - border.top - border.bottom);
    const paddingRect = {
      top: rect.top + border.top,
      left: rect.left + border.left,
      width: paddingWidth,
      height: paddingHeight
    };
    const contentRect = {
      top: paddingRect.top + padding.top,
      left: paddingRect.left + padding.left,
      width: Math.max(0, paddingWidth - padding.left - padding.right),
      height: Math.max(0, paddingHeight - padding.top - padding.bottom)
    };

    const gap = {
      row: styles.rowGap,
      column: styles.columnGap
    };

    return {
      rect,
      marginRect,
      borderRect,
      paddingRect,
      contentRect,
      margin,
      padding,
      border,
      gap
    };
  }

  function applyRect(node, rect) {
    node.style.left = `${Math.round(rect.left)}px`;
    node.style.top = `${Math.round(rect.top)}px`;
    node.style.width = `${Math.max(0, Math.round(rect.width))}px`;
    node.style.height = `${Math.max(0, Math.round(rect.height))}px`;
  }

  function updatePanel(element, metrics, comparison) {
    const label = describeNode(element);
    const sizeText = `${formatDimension(metrics.rect.width)} × ${formatDimension(metrics.rect.height)}`;
    const hintText = inspectorState.locked
      ? 'Selection locked. Use Shift+Click to resume or Esc to exit.'
      : 'Move the cursor to preview. Click to lock, Esc to exit.';

    overlay.panel.innerHTML = `
      <div class="cbi-header">
        <span class="cbi-node">${label}</span>
        <span class="cbi-size">${sizeText}</span>
      </div>
      ${renderBoxRow('Margin', metrics.margin)}
      ${renderBoxRow('Padding', metrics.padding)}
      ${renderGapRow(metrics.gap)}
      ${comparison ? renderComparisonSection(comparison.element, comparison.metrics) : ''}
      <div class="cbi-hint">${hintText}</div>
    `;

    requestAnimationFrame(() => {
      positionPanel(metrics.borderRect);
    });
  }

  function renderBoxRow(label, values) {
    return `
      <div class="cbi-box-row">
        <div class="cbi-box-label">${label}</div>
        <div class="cbi-box-values">
          <span>T ${formatDimension(values.top)}</span>
          <span>R ${formatDimension(values.right)}</span>
          <span>B ${formatDimension(values.bottom)}</span>
          <span>L ${formatDimension(values.left)}</span>
        </div>
      </div>
    `;
  }

  function renderGapRow(gap) {
    const row = normalizeGap(gap.row);
    const column = normalizeGap(gap.column);
    return `
      <div class="cbi-gap-row">
        <span>Gap (row × column)</span>
        <span>${row} × ${column}</span>
      </div>
    `;
  }

  function renderComparisonSection(element, metrics) {
    if (!element || !metrics) {
      return '';
    }
    const label = describeNode(element);
    const sizeText = `${formatDimension(metrics.rect.width)} × ${formatDimension(metrics.rect.height)}`;
    return `
      <div class="cbi-compare">
        <div class="cbi-compare-header">
          <span class="cbi-compare-title">Reference</span>
          <span class="cbi-compare-node">${label}</span>
          <span class="cbi-compare-size">${sizeText}</span>
        </div>
        ${renderBoxRow('Margin', metrics.margin)}
        ${renderBoxRow('Padding', metrics.padding)}
        ${renderGapRow(metrics.gap)}
      </div>
    `;
  }

  function positionPanel(anchorRect) {
    const panel = overlay.panel;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const padding = 12;

    const panelRect = panel.getBoundingClientRect();
    let top = anchorRect.bottom + padding;
    if (top + panelRect.height > viewportHeight) {
      top = anchorRect.top - panelRect.height - padding;
    }
    if (top < padding) {
      top = padding;
    }

    let left = anchorRect.left;
    if (left + panelRect.width > viewportWidth - padding) {
      left = viewportWidth - panelRect.width - padding;
    }
    if (left < padding) {
      left = padding;
    }

    panel.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }

  function renderDistanceToTarget(target) {
    if (!overlay.measurements) {
      return;
    }
    const reference = inspectorState.locked ? inspectorState.anchorElement : inspectorState.currentElement;
    if (
      !reference ||
      !reference.isConnected ||
      !target ||
      !target.isConnected ||
      reference === target
    ) {
      hideDistanceMeasurements();
      return;
    }

    const referenceRect = reference.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();

    const horizontalMeasure = overlay.measurements.distanceHorizontal;
    const verticalMeasure = overlay.measurements.distanceVertical;

    const horizontal = computeHorizontalDistance(referenceRect, targetRect);
    if (horizontal && horizontalMeasure) {
      placeHorizontalMeasurement(
        horizontalMeasure,
        horizontal.start,
        horizontal.end,
        horizontal.centerY,
        `ΔX ${formatDimension(horizontal.distance)}`
      );
    } else if (horizontalMeasure) {
      hideMeasurement(horizontalMeasure);
    }

    const vertical = computeVerticalDistance(referenceRect, targetRect);
    if (vertical && verticalMeasure) {
      placeVerticalMeasurement(
        verticalMeasure,
        vertical.centerX,
        vertical.start,
        vertical.end,
        `ΔY ${formatDimension(vertical.distance)}`
      );
    } else if (verticalMeasure) {
      hideMeasurement(verticalMeasure);
    }

    if (!horizontal && !vertical) {
      hideDistanceMeasurements();
    }
  }

  function computeHorizontalDistance(referenceRect, targetRect) {
    if (targetRect.right <= referenceRect.left) {
      return {
        start: targetRect.right,
        end: referenceRect.left,
        distance: referenceRect.left - targetRect.right,
        centerY: pickDistanceLineY(referenceRect, targetRect)
      };
    }
    if (targetRect.left >= referenceRect.right) {
      return {
        start: referenceRect.right,
        end: targetRect.left,
        distance: targetRect.left - referenceRect.right,
        centerY: pickDistanceLineY(referenceRect, targetRect)
      };
    }
    return null;
  }

  function computeVerticalDistance(referenceRect, targetRect) {
    if (targetRect.bottom <= referenceRect.top) {
      return {
        start: targetRect.bottom,
        end: referenceRect.top,
        distance: referenceRect.top - targetRect.bottom,
        centerX: pickDistanceLineX(referenceRect, targetRect)
      };
    }
    if (targetRect.top >= referenceRect.bottom) {
      return {
        start: referenceRect.bottom,
        end: targetRect.top,
        distance: targetRect.top - referenceRect.bottom,
        centerX: pickDistanceLineX(referenceRect, targetRect)
      };
    }
    return null;
  }

  function pickDistanceLineY(referenceRect, targetRect) {
    const overlapTop = Math.max(referenceRect.top, targetRect.top);
    const overlapBottom = Math.min(referenceRect.bottom, targetRect.bottom);
    let center;
    if (overlapBottom > overlapTop) {
      center = (overlapTop + overlapBottom) / 2;
    } else {
      const gapTop = Math.min(referenceRect.bottom, targetRect.bottom);
      const gapBottom = Math.max(referenceRect.top, targetRect.top);
      center = (gapTop + gapBottom) / 2;
    }
    return clamp(center, 12, window.innerHeight - 12);
  }

  function pickDistanceLineX(referenceRect, targetRect) {
    const overlapLeft = Math.max(referenceRect.left, targetRect.left);
    const overlapRight = Math.min(referenceRect.right, targetRect.right);
    let center;
    if (overlapRight > overlapLeft) {
      center = (overlapLeft + overlapRight) / 2;
    } else {
      const gapLeft = Math.min(referenceRect.right, targetRect.right);
      const gapRight = Math.max(referenceRect.left, targetRect.left);
      center = (gapLeft + gapRight) / 2;
    }
    return clamp(center, 12, window.innerWidth - 12);
  }

  function updateMeasurements(metrics) {
    if (!overlay.measurements) {
      return;
    }
    const {
      contentWidth,
      contentHeight,
      paddingTop,
      paddingBottom,
      paddingLeft,
      paddingRight,
      marginTop,
      marginBottom,
      marginLeft,
      marginRight
    } = overlay.measurements;

    const borderRect = metrics.borderRect;
    const contentRect = metrics.contentRect;
    const paddingRect = metrics.paddingRect;
    const marginRect = metrics.marginRect;

    const borderRight = borderRect.left + borderRect.width;
    const borderBottom = borderRect.top + borderRect.height;
    const contentRight = contentRect.left + contentRect.width;
    const contentBottom = contentRect.top + contentRect.height;
    const marginRightEdge = marginRect.left + marginRect.width;
    const marginBottomEdge = marginRect.top + marginRect.height;

    const contentWidthY = pickContentWidthY(metrics);
    const contentHeightX = pickContentHeightX(metrics);
    const paddingCenterY = getCenterY(paddingRect, 10);
    const marginCenterY = getCenterY(marginRect, 10);
    const paddingCenterX = getCenterX(paddingRect, 14);
    const marginCenterX = getCenterX(marginRect, 14);

    placeHorizontalMeasurement(
      contentWidth,
      contentRect.left,
      contentRight,
      contentWidthY,
      `W ${formatDimension(contentRect.width)}`
    );

    placeVerticalMeasurement(
      contentHeight,
      contentHeightX,
      contentRect.top,
      contentBottom,
      `H ${formatDimension(contentRect.height)}`
    );

    placeHorizontalMeasurement(
      marginLeft,
      marginRect.left,
      borderRect.left,
      marginCenterY,
      `ML ${formatDimension(metrics.margin.left)}`
    );
    placeHorizontalMeasurement(
      paddingLeft,
      borderRect.left,
      contentRect.left,
      paddingCenterY,
      `PL ${formatDimension(metrics.padding.left)}`
    );
    placeHorizontalMeasurement(
      paddingRight,
      contentRight,
      borderRight,
      paddingCenterY,
      `PR ${formatDimension(metrics.padding.right)}`
    );
    placeHorizontalMeasurement(
      marginRight,
      borderRight,
      marginRightEdge,
      marginCenterY,
      `MR ${formatDimension(metrics.margin.right)}`
    );

    placeVerticalMeasurement(
      paddingTop,
      paddingCenterX,
      borderRect.top,
      contentRect.top,
      `PT ${formatDimension(metrics.padding.top)}`
    );
    placeVerticalMeasurement(
      paddingBottom,
      paddingCenterX,
      contentBottom,
      borderBottom,
      `PB ${formatDimension(metrics.padding.bottom)}`
    );
    placeVerticalMeasurement(
      marginTop,
      marginCenterX,
      marginRect.top,
      borderRect.top,
      `MT ${formatDimension(metrics.margin.top)}`
    );
    placeVerticalMeasurement(
      marginBottom,
      marginCenterX,
      borderBottom,
      marginBottomEdge,
      `MB ${formatDimension(metrics.margin.bottom)}`
    );
  }

  function placeHorizontalMeasurement(measure, start, end, centerY, label) {
    if (!measure || !Number.isFinite(centerY)) {
      return;
    }
    const length = Math.abs(end - start);
    if (length < 0.5) {
      hideMeasurement(measure);
      return;
    }
    const top = centerY - 10;
    const left = Math.min(start, end);
    measure.el.style.display = 'block';
    measure.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    measure.el.style.width = `${Math.round(length)}px`;
    measure.el.style.height = '20px';
    measure.label.textContent = label;
  }

  function placeVerticalMeasurement(measure, centerX, start, end, label) {
    if (!measure || !Number.isFinite(centerX)) {
      return;
    }
    const length = Math.abs(end - start);
    if (length < 0.5) {
      hideMeasurement(measure);
      return;
    }
    const width = 28;
    const top = Math.min(start, end);
    const viewportWidth = window.innerWidth;
    const left = clamp(centerX - width / 2, 0, Math.max(0, viewportWidth - width));

    measure.el.style.display = 'block';
    measure.el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    measure.el.style.width = `${width}px`;
    measure.el.style.height = `${Math.round(length)}px`;
    measure.label.textContent = label;
  }

  function pickContentWidthY(metrics) {
    const rect = metrics.contentRect;
    if (rect.height >= 28) {
      return getCenterY(rect, 8);
    }
    const viewportHeight = window.innerHeight;
    const contentTop = rect.top;
    const contentBottom = contentTop + rect.height;
    const offset = 16;
    const above = contentTop - offset;
    if (above >= 20) {
      return clamp(contentTop - 6, 12, viewportHeight - 12);
    }
    const below = contentBottom + offset;
    if (below <= viewportHeight - 20) {
      return clamp(contentBottom + 6, 12, viewportHeight - 12);
    }
    return getCenterY(metrics.borderRect, 8);
  }

  function pickContentHeightX(metrics) {
    const rect = metrics.contentRect;
    if (rect.width >= 48) {
      return getCenterX(rect, 14);
    }
    const viewportWidth = window.innerWidth;
    const contentLeft = rect.left;
    const contentRight = contentLeft + rect.width;
    const offset = 28;
    const left = contentLeft - offset;
    if (left >= 24) {
      return clamp(contentLeft - 10, 12, viewportWidth - 12);
    }
    const right = contentRight + offset;
    if (right <= viewportWidth - 24) {
      return clamp(contentRight + 10, 12, viewportWidth - 12);
    }
    return getCenterX(metrics.borderRect, 14);
  }

  function hideMeasurement(measure) {
    if (!measure) {
      return;
    }
    measure.el.style.display = 'none';
  }

  function hideAllMeasurements() {
    if (!overlay.measurements) {
      return;
    }
    Object.values(overlay.measurements).forEach((measure) => {
      hideMeasurement(measure);
    });
  }

  function hideDistanceMeasurements() {
    if (!overlay.measurements) {
      return;
    }
    const distanceHorizontal = overlay.measurements.distanceHorizontal;
    const distanceVertical = overlay.measurements.distanceVertical;
    if (distanceHorizontal) {
      hideMeasurement(distanceHorizontal);
    }
    if (distanceVertical) {
      hideMeasurement(distanceVertical);
    }
  }

  function getCenterY(rect, padding = 0) {
    if (!rect) {
      return 0;
    }
    const center = rect.top + rect.height / 2;
    if (!Number.isFinite(center)) {
      return 0;
    }
    const min = rect.top + padding;
    const max = rect.top + rect.height - padding;
    let value = center;
    if (max >= min) {
      value = clamp(center, min, max);
    }
    return clamp(value, 12, window.innerHeight - 12);
  }

  function getCenterX(rect, padding = 0) {
    if (!rect) {
      return 0;
    }
    const center = rect.left + rect.width / 2;
    if (!Number.isFinite(center)) {
      return 0;
    }
    const min = rect.left + padding;
    const max = rect.left + rect.width - padding;
    let value = center;
    if (max >= min) {
      value = clamp(center, min, max);
    }
    return clamp(value, 12, window.innerWidth - 12);
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function hasDistanceModifier(event) {
    if (!event) {
      return false;
    }
    return Boolean(event.ctrlKey || event.metaKey || event.altKey);
  }

  function isDistanceModifierKey(key) {
    return key === 'Control' || key === 'Meta' || key === 'Alt';
  }

  function describeNode(element) {
    if (!element) {
      return '';
    }
    let label = element.tagName.toLowerCase();
    if (element.id) {
      label += `#${element.id}`;
    }
    if (element.classList.length) {
      const classes = Array.from(element.classList).slice(0, 3);
      label += `.${classes.join('.')}`;
      if (element.classList.length > classes.length) {
        label += '…';
      }
    }
    return label;
  }

  function formatDimension(value) {
    const rounded = Math.round(Number(value) * 10) / 10;
    return `${rounded}px`;
  }

  function normalizeGap(value) {
    if (!value || value === 'normal') {
      return '0px (auto)';
    }
    return value;
  }

  function toNumber(value) {
    const result = Number.parseFloat(value);
    return Number.isFinite(result) ? result : 0;
  }

  function showIdlePanel() {
    if (!overlay.panel || !overlay.margin || !overlay.border || !overlay.padding || !overlay.content) {
      return;
    }
    inspectorState.hoverElement = null;
    inspectorState.distanceModifierActive = false;
    hideDistanceMeasurements();

    overlay.margin.style.display = 'none';
    overlay.border.style.display = 'none';
    overlay.padding.style.display = 'none';
    overlay.content.style.display = 'none';
    hideAllMeasurements();

    overlay.panel.innerHTML = `
      <div class="cbi-header">
        <span class="cbi-node">CSS Box Inspector</span>
      </div>
      <div class="cbi-hint">
        Move your cursor over any element to visualize its margin, padding, and layout gaps. Click to lock the measurement.
      </div>
    `;
    overlay.panel.style.transform = 'translate(16px, 16px)';
  }
})();
