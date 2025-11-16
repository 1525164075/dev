(function () {
  const STYLE_ID = 'nrt-tracer-style';
  const PANEL_ID = 'nrt-tracer-panel';

  let isActive = false;
  let clickListener = null;
  let panel = null;

  chrome.runtime.onMessage.addListener((message) => {
    switch (message.type) {
      case 'TRACER_ACTIVATE':
        activate();
        break;
      case 'TRACER_DEACTIVATE':
        deactivate();
        break;
      case 'REQUEST_ATTRIBUTED':
        if (isActive) {
          showAttribution(message.clickIdentifier, message.request);
        }
        break;
      default:
        break;
    }
  });

  function activate() {
    if (isActive) {
      return;
    }
    isActive = true;
    ensureStyle();
    ensurePanel();
    attachClickListener();
  }

  function deactivate() {
    if (!isActive) {
      return;
    }
    isActive = false;
    detachClickListener();
    clearPanel();
    removePanel();
  }

  function attachClickListener() {
    if (clickListener) {
      return;
    }
    clickListener = (event) => {
      const identifier = describeElement(event.target);
      chrome.runtime.sendMessage({
        type: 'USER_CLICKED',
        identifier,
        timestamp: Date.now()
      }).catch(() => {});
    };
    document.addEventListener('click', clickListener, true);
  }

  function detachClickListener() {
    if (!clickListener) {
      return;
    }
    document.removeEventListener('click', clickListener, true);
    clickListener = null;
  }

  function ensurePanel() {
    if (panel) {
      panel.classList.remove('nrt-hidden');
      return;
    }
    panel = document.createElement('div');
    panel.id = PANEL_ID;
    document.documentElement.appendChild(panel);
  }

  function removePanel() {
    if (panel) {
      panel.remove();
      panel = null;
    }
  }

  function clearPanel() {
    if (!panel) {
      return;
    }
    panel.textContent = '';
  }

  function showAttribution(identifier, request) {
    ensurePanel();
    const entry = document.createElement('div');
    entry.className = 'nrt-entry';
    const trigger = document.createElement('div');
    trigger.className = 'nrt-line';
    trigger.innerHTML = `<span class="nrt-label">Trigger:</span> <span class="nrt-value">${escapeHtml(identifier || 'Unknown element')}</span>`;

    const req = document.createElement('div');
    req.className = 'nrt-line';
    req.innerHTML = `<span class="nrt-label">Request:</span> <span class="nrt-value">${formatRequest(request)}</span>`;

    entry.append(trigger, req);
    panel.prepend(entry);

    const maxEntries = 4;
    while (panel.children.length > maxEntries) {
      panel.removeChild(panel.lastChild);
    }

    setTimeout(() => {
      entry.classList.add('nrt-entry--leaving');
      setTimeout(() => entry.remove(), 300);
    }, 4000);
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${PANEL_ID} {
        position: fixed;
        top: 20px;
        right: 20px;
        width: 280px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        z-index: 2147483646;
        pointer-events: none;
        font-family: "Inter", "Segoe UI", system-ui, sans-serif;
      }
      #${PANEL_ID}.nrt-hidden {
        display: none;
      }
      #${PANEL_ID} .nrt-entry {
        background: rgba(15, 23, 42, 0.85);
        border: 1px solid rgba(248, 113, 113, 0.4);
        border-left: 4px solid #ef4444;
        border-radius: 8px;
        padding: 10px 12px;
        color: #f8fafc;
        box-shadow: 0 12px 30px rgba(15, 23, 42, 0.45);
        animation: nrt-fade-in 0.2s ease-out;
      }
      #${PANEL_ID} .nrt-entry--leaving {
        animation: nrt-fade-out 0.2s ease-in forwards;
      }
      #${PANEL_ID} .nrt-line {
        font-size: 13px;
        line-height: 1.35;
        display: flex;
        gap: 6px;
      }
      #${PANEL_ID} .nrt-label {
        color: rgba(248, 250, 252, 0.75);
        min-width: 60px;
      }
      #${PANEL_ID} .nrt-value {
        color: #f87171;
        font-weight: 600;
        word-break: break-all;
      }
      @keyframes nrt-fade-in {
        from {
          opacity: 0;
          transform: translateY(-6px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      @keyframes nrt-fade-out {
        from {
          opacity: 1;
          transform: translateY(0);
        }
        to {
          opacity: 0;
          transform: translateY(6px);
        }
      }
    `;
    document.documentElement.appendChild(style);
  }

  function formatRequest(request = {}) {
    const method = (request.method || 'GET').toUpperCase();
    const url = request.url || '';
    try {
      const parsed = new URL(url);
      const path = parsed.pathname + (parsed.search || '');
      return `[${method}] ${path || '/'}`;
    } catch (error) {
      return `[${method}] ${url}`;
    }
  }

  function describeElement(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) {
      return 'Unknown element';
    }
    const tag = element.tagName.toLowerCase();
    if (element.id) {
      return `${tag}#${element.id}`;
    }
    if (element.classList.length) {
      return `${tag}.${Array.from(element.classList).slice(0, 2).join('.')}`;
    }
    return tag;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => {
      switch (char) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        case '\'':
          return '&#039;';
        default:
          return char;
      }
    });
  }
})();
