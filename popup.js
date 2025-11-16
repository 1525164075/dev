const toggleButton = document.getElementById('toggleButton');
const statusEl = document.getElementById('status');

let activeTabId = null;
let inspectorActive = false;

init();

function init() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || tab.id === undefined) {
      statusEl.textContent = 'Unable to find the active tab.';
      toggleButton.disabled = true;
      return;
    }
    activeTabId = tab.id;
    syncState();
  });

  toggleButton.addEventListener('click', () => {
    if (activeTabId === null) {
      return;
    }
    toggleButton.disabled = true;
    chrome.runtime.sendMessage({
      type: 'POPUP_SET_STATE',
      tabId: activeTabId,
      active: !inspectorActive
    }, (response) => {
      const error = chrome.runtime.lastError;
      if (error) {
        statusEl.textContent = error.message || 'Unable to communicate with the extension.';
      } else {
        inspectorActive = Boolean(response?.active);
      }
      toggleButton.disabled = false;
      renderState();
    });
  });
}

function syncState() {
  chrome.runtime.sendMessage({
    type: 'POPUP_GET_STATE',
    tabId: activeTabId
  }, (response) => {
    if (chrome.runtime.lastError) {
      statusEl.textContent = 'Unable to read state for this tab.';
      return;
    }
    inspectorActive = Boolean(response?.active);
    renderState();
  });
}

function renderState() {
  if (inspectorActive) {
    toggleButton.textContent = 'Stop Inspecting';
    toggleButton.classList.add('on');
    toggleButton.classList.remove('off');
    statusEl.textContent = 'Inspector is active — click any element to lock measurements.';
  } else {
    toggleButton.textContent = 'Start Inspecting';
    toggleButton.classList.add('off');
    toggleButton.classList.remove('on');
    statusEl.textContent = 'Inspector is inactive for this tab.';
  }
}
