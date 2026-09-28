// Gaze-to-Context Background Service Worker
// Handles API calls, state management, and communication between components

const API_BASE_URL = 'http://localhost:5000';
const SYNC_ALARM = 'gaze-context-sync';
const BACKEND_HINT = 'Backend unreachable — start it with: python app.py';

// State management
let userState = {
  isTracking: false,
  calibrationComplete: false,
  userId: null,
  currentTab: null,
};

const DEFAULT_USER_STATE = {
  isTracking: false,
  calibrationComplete: false,
  userId: null,
  baseline: null,
  settings: {
    fontSize: 18,
    fontFamily: 'Georgia',
    lineSpacing: 1.8,
    wordSpacing: 2,
    letterSpacing: 0,
    backgroundColor: '#f5f5dc',
    textColor: '#333333',
    readingMode: true,
    interventionEnabled: true,
    highlightEnabled: true,
    arModeEnabled: false,
  },
};

function storageGet(keys) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(keys, (result) => resolve(result || {}));
    } catch (e) {
      resolve({});
    }
  });
}

function storageSet(items) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(items, resolve);
    } catch (e) {
      resolve();
    }
  });
}

// Seed defaults, but never wipe data the user already has (updates re-run onInstalled)
function mergeDefaults(defaults, stored) {
  const base = (stored && typeof stored === 'object') ? stored : {};
  return {
    ...defaults,
    ...base,
    settings: { ...(defaults.settings || {}), ...(base.settings || {}) },
  };
}

// MV3 suspends the service worker regularly — rehydrate state on every wake
// so sync/tracking checks keep working after Chrome restarts the worker.
storageGet(['userState']).then((stored) => {
  if (stored.userState) {
    userState = { ...userState, ...stored.userState };
  }
}).catch(() => {});

// Which tab should receive tracking messages? Messages sent from the popup,
// side panel or dashboard have no sender.tab (only content scripts do).
async function resolveTargetTab(message, sender) {
  if (sender && sender.tab && sender.tab.id != null) return sender.tab;

  if (message && message.tabId != null) {
    try {
      return await chrome.tabs.get(message.tabId);
    } catch (e) { /* fall through */ }
  }

  const queries = [
    { active: true, lastFocusedWindow: true },
    { active: true },
  ];

  for (const query of queries) {
    try {
      const tabs = await chrome.tabs.query(query);
      if (tabs && tabs[0]) return tabs[0];
    } catch (e) { /* try next */ }
  }
  return null;
}

// Best-effort message to the page's content script
async function notifyTab(message, sender, extra) {
  const tab = await resolveTargetTab(message, sender);
  if (!tab) return false;
  try {
    await chrome.tabs.sendMessage(tab.id, { ...message, ...(extra || {}) });
    return true;
  } catch (e) {
    // No content script in this tab (chrome:// pages, PDFs, ...)
    console.warn('Gaze-to-Context: could not reach tab', tab.id, e.message);
    return false;
  }
}

// Initialize extension
chrome.runtime.onInstalled.addListener(async () => {
  console.log('Gaze-to-Context extension installed');

  try {
    const stored = await storageGet(['userState', 'readingData', 'practiceData']);
    await storageSet({
      userState: mergeDefaults(DEFAULT_USER_STATE, stored.userState),
      readingData: mergeDefaults(
        { sessions: [], totalWordsRead: 0, averageWPM: 0 },
        stored.readingData
      ),
      practiceData: mergeDefaults(
        { sessions: [], difficultyTriggers: [], improvementScore: 0 },
        stored.practiceData
      ),
    });
  } catch (e) {
    console.warn('Gaze-to-Context: could not seed storage', e);
  }

  // Alarms survive MV3 service-worker suspension (setInterval does not)
  try {
    chrome.alarms.create(SYNC_ALARM, { delayInMinutes: 0.5, periodInMinutes: 0.5 });
  } catch (e) {
    console.warn('Gaze-to-Context: could not schedule sync alarm', e);
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) syncInterventions();
});

// Periodic data sync (every 30 seconds while tracking)
async function syncInterventions() {
  if (!userState.isTracking) return;

  try {
    const response = await fetch(`${API_BASE_URL}/api/data/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: userState.userId || 'anonymous' }),
    });
    const data = await response.json();

    if (data.newInterventions && data.newInterventions.length) {
      chrome.runtime.sendMessage({
        type: 'NEW_INTERVENTIONS',
        interventions: data.newInterventions,
      }).catch(() => {});
    }
  } catch (error) {
    console.error('Sync failed:', error);
  }
}

// Message handling
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.type) {
    case 'START_TRACKING':
      handleStartTracking(message, sender, sendResponse);
      break;
    case 'STOP_TRACKING':
      handleStopTracking(message, sender, sendResponse);
      break;
    case 'CALIBRATE':
      handleCalibration(message, sender, sendResponse);
      break;
    case 'GET_DIFFICULTY_SCORE':
      handleGetDifficultyScore(message, sender, sendResponse);
      break;
    case 'GET_AI_ASSISTANCE':
      handleGetAIAssistance(message, sender, sendResponse);
      break;
    case 'SAVE_READING_DATA':
      handleSaveReadingData(message, sender, sendResponse);
      break;
    case 'GET_USER_STATS':
      handleGetUserStats(message, sender, sendResponse);
      break;
    case 'GENERATE_PRACTICE':
      handleGeneratePractice(message, sender, sendResponse);
      break;
    case 'START_AR_MODE':
      handleStartARMode(message, sender, sendResponse);
      break;
    default:
      sendResponse({ error: 'Unknown message type' });
  }
  return true; // Keep message channel open for async response
});

// Handler functions
async function handleStartTracking(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/tracking/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: message.userId || 'anonymous' }),
    });
    const data = await response.json();

    if (data.success) {
      userState.isTracking = true;
      userState.userId = message.userId || userState.userId;
      await storageSet({ userState });

      // Tell the page to start collecting gaze (needs a content script)
      const notified = await notifyTab({
        type: 'TRACKING_STARTED',
        calibration: data.calibration,
        baseline: data.baseline || null,
      }, sender);

      sendResponse({ ...data, tabNotified: notified });
    } else {
      sendResponse({
        success: false,
        error: data.error || 'Tracking did not start',
        hint: BACKEND_HINT,
      });
    }
  } catch (error) {
    sendResponse({ success: false, error: error.message, hint: BACKEND_HINT });
  }
}

async function handleStopTracking(message, sender, sendResponse) {
  // Always stop the page first — tracking must not depend on the backend
  userState.isTracking = false;
  await storageSet({ userState });
  const notified = await notifyTab({ type: 'TRACKING_STOPPED' }, sender);

  try {
    const response = await fetch(`${API_BASE_URL}/api/tracking/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: message.userId || 'anonymous' }),
    });
    const data = await response.json();

    sendResponse({ ...data, tabNotified: notified });
  } catch (error) {
    // Backend unreachable: the page still stopped, only the sync is missing
    sendResponse({
      success: true,
      tabNotified: notified,
      warning: `Session not synced: ${error.message}`,
      hint: BACKEND_HINT,
    });
  }
}

async function handleCalibration(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/calibration/calibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId || 'anonymous',
        gazeData: message.gazeData,
      }),
    });
    const data = await response.json();

    if (data.success) {
      userState.calibrationComplete = true;
      userState.baseline = data.baseline || null;
      userState.userId = message.userId || userState.userId;
      await storageSet({ userState });
    }

    sendResponse(data);
  } catch (error) {
    sendResponse({ success: false, error: error.message, hint: BACKEND_HINT });
  }
}

async function handleGetDifficultyScore(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/algorithm/difficulty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId || 'anonymous',
        gazeData: message.gazeData,
        textContent: message.textContent,
      }),
    });
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ success: false, error: error.message, hint: BACKEND_HINT });
  }
}

async function handleGetAIAssistance(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/llm/assistance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId,
        difficultyScore: message.difficultyScore,
        sentence: message.sentence,
        gazeMetrics: message.gazeMetrics,
      }),
    });
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleSaveReadingData(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/data/save-reading`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId || 'anonymous',
        readingData: message.readingData,
      }),
    });
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    // Backend offline — the session simply does not sync
    sendResponse({ success: false, error: error.message, hint: BACKEND_HINT });
  }
}

async function handleGetUserStats(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/data/stats/${message.userId}`);
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleGeneratePractice(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/practice/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId,
        difficultyTriggers: message.difficultyTriggers,
      }),
    });
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleStartARMode(message, sender, sendResponse) {
  try {
    // Open AR mode in a new tab
    const arUrl = chrome.runtime.getURL('ar/ar-practice.html');
    await chrome.tabs.create({ url: arUrl });
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

// Periodic data sync is scheduled with chrome.alarms in onInstalled above:
// MV3 service workers are suspended after ~30s idle, so setInterval never fires.
