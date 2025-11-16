const inspectorTabStates = new Map();
const tracerTabStates = new Map();
const pendingClicks = new Map();

const CLICK_WINDOW_MS = 500;
const DEBUGGER_PROTOCOL_VERSION = '1.3';
const TRACER_STATE_KEY = 'networkTracerTabs';

chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });

restoreTracerState();

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) {
    return;
  }
  const isActive = tracerTabStates.get(tab.id) ?? false;
  if (isActive) {
    await deactivateTracer(tab.id);
  } else {
    await activateTracer(tab.id);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-css-inspector') {
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || tab.url?.startsWith('chrome://')) {
    return;
  }
  const nextState = !(inspectorTabStates.get(tab.id) ?? false);
  await setInspectorState(tab.id, nextState);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'CONTENT_SYNC_STATE': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined) {
        sendResponse({ active: inspectorTabStates.get(tabId) ?? false });
      }
      break;
    }
    case 'CONTENT_FORCE_DISABLE': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined) {
        inspectorTabStates.set(tabId, false);
        sendResponse({ active: false });
      }
      break;
    }
    case 'USER_CLICKED': {
      const tabId = sender.tab?.id;
      if (tabId !== undefined) {
        registerPendingClick(tabId, message);
      }
      sendResponse({ ok: true });
      break;
    }
    default:
      break;
  }
  return true;
});

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (method !== 'Network.requestWillBeSent' || !source.tabId) {
    return;
  }
  correlateRequestWithClick(source.tabId, params);
});

chrome.debugger.onDetach.addListener(async (source) => {
  const tabId = source.tabId;
  if (tabId === undefined) {
    return;
  }
  if (tracerTabStates.get(tabId)) {
    tracerTabStates.delete(tabId);
    await persistTracerState();
    clearPendingClick(tabId);
    chrome.tabs.sendMessage(tabId, { type: 'TRACER_DEACTIVATE' }).catch(() => {});
    await chrome.action.setBadgeText({ tabId, text: '' });
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  inspectorTabStates.delete(tabId);
  pendingClicks.delete(tabId);
  if (tracerTabStates.get(tabId)) {
    await detachDebugger(tabId);
    tracerTabStates.delete(tabId);
    await persistTracerState();
  }
});

async function setInspectorState(tabId, active) {
  inspectorTabStates.set(tabId, active);
  await sendInspectorMessage(tabId, active ? 'INSPECTOR_ENABLE' : 'INSPECTOR_DISABLE');
}

async function sendInspectorMessage(tabId, type) {
  try {
    await chrome.tabs.sendMessage(tabId, { type });
  } catch (error) {
    if (type === 'INSPECTOR_ENABLE') {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['contentScript.js']
      });
      await chrome.tabs.sendMessage(tabId, { type: 'INSPECTOR_ENABLE' });
    }
  }
}

async function activateTracer(tabId, options = {}) {
  if (tracerTabStates.get(tabId)) {
    return;
  }
  try {
    await attachDebugger(tabId);
    await sendDebuggerCommand(tabId, 'Network.enable');
    tracerTabStates.set(tabId, true);
    await persistTracerState();
    await ensureTracerContentScript(tabId);
    await chrome.tabs.sendMessage(tabId, { type: 'TRACER_ACTIVATE' });
    await chrome.action.setBadgeText({ tabId, text: 'NET' });
    if (!options.silent) {
      chrome.tabs.sendMessage(tabId, { type: 'TRACER_STATUS', active: true }).catch(() => {});
    }
  } catch (error) {
    console.error('Failed to activate tracer', error);
    tracerTabStates.delete(tabId);
    await persistTracerState();
    await chrome.action.setBadgeText({ tabId, text: '' });
    await detachDebugger(tabId);
  }
}

async function deactivateTracer(tabId) {
  if (!tracerTabStates.get(tabId)) {
    return;
  }
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'TRACER_DEACTIVATE' });
  } catch (error) {
    // Script might not be injected; ignore.
  }
  await detachDebugger(tabId);
  tracerTabStates.delete(tabId);
  await persistTracerState();
  clearPendingClick(tabId);
  await chrome.action.setBadgeText({ tabId, text: '' });
}

async function ensureTracerContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['tracerContent.js']
  });
}

function registerPendingClick(tabId, payload) {
  if (!tracerTabStates.get(tabId)) {
    return;
  }
  clearPendingClick(tabId);
  const timestamp = typeof payload.timestamp === 'number'
    ? payload.timestamp / 1000
    : Date.now() / 1000;
  const timeoutId = setTimeout(() => pendingClicks.delete(tabId), CLICK_WINDOW_MS);
  pendingClicks.set(tabId, {
    tabId,
    identifier: payload.identifier,
    timestamp,
    timeoutId
  });
}

function clearPendingClick(tabId) {
  const existing = pendingClicks.get(tabId);
  if (existing?.timeoutId) {
    clearTimeout(existing.timeoutId);
  }
  pendingClicks.delete(tabId);
}

function correlateRequestWithClick(tabId, params) {
  const pending = pendingClicks.get(tabId);
  if (!pending) {
    return;
  }
  const eventTime = params?.wallTime ?? params?.timestamp;
  if (!eventTime) {
    return;
  }
  const deltaMs = (eventTime - pending.timestamp) * 1000;
  if (deltaMs <= 0 || deltaMs > CLICK_WINDOW_MS) {
    return;
  }
  clearPendingClick(tabId);
  chrome.tabs.sendMessage(tabId, {
    type: 'REQUEST_ATTRIBUTED',
    clickIdentifier: pending.identifier,
    request: {
      url: params?.request?.url ?? '',
      method: params?.request?.method ?? 'GET'
    }
  }).catch(() => {});
}

async function attachDebugger(tabId) {
  return new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, DEBUGGER_PROTOCOL_VERSION, () => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
        return;
      }
      resolve();
    });
  });
}

async function detachDebugger(tabId) {
  return new Promise((resolve) => {
    chrome.debugger.detach({ tabId }, () => resolve());
  });
}

async function sendDebuggerCommand(tabId, command, params) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, command, params, () => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
        return;
      }
      resolve();
    });
  });
}

async function persistTracerState() {
  const serialized = {};
  tracerTabStates.forEach((active, tabId) => {
    if (active) {
      serialized[tabId] = true;
    }
  });
  await chrome.storage.local.set({ [TRACER_STATE_KEY]: serialized });
}

async function restoreTracerState() {
  const stored = await chrome.storage.local.get(TRACER_STATE_KEY);
  const savedTabs = stored[TRACER_STATE_KEY] || {};
  const tabIds = Object.keys(savedTabs).map((id) => Number(id));
  for (const tabId of tabIds) {
    try {
      await chrome.tabs.get(tabId);
      await activateTracer(tabId, { silent: true });
    } catch (error) {
      tracerTabStates.delete(tabId);
      await persistTracerState();
    }
  }
}
