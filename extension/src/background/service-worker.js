// Gaze-to-Context Background Service Worker
// Handles cross-website tracking, dynamic tab injection, API proxying (avoiding
// HTTPS->HTTP mixed-content blocks on third-party websites), and state sync.

const DEFAULT_API_BASE_URL = 'http://localhost:3000';
const SYNC_ALARM = 'gaze-context-sync';
const BACKEND_HINT = 'Backend unreachable — start it with: npm run dev';

// State management
let userState = {
  isTracking: false,
  calibrationComplete: false,
  userId: 'anonymous',
  baseline: null,
};

const DEFAULT_USER_STATE = {
  isTracking: false,
  calibrationComplete: false,
  userId: 'anonymous',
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
    aiAssistance: true,
    autoAssist: true,
    highlight: true,
    highlightText: true,
    showCamera: false,
    difficultyThreshold: 75,
    arModeEnabled: false,
  },
};

function storageGet(keys) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(keys, (result) => resolve(result || {}));
    } catch {
      resolve({});
    }
  });
}

function storageSet(items) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(items, resolve);
    } catch {
      resolve();
    }
  });
}

async function getApiBaseUrl() {
  const stored = await storageGet(['apiBaseUrl']);
  const custom = stored.apiBaseUrl;
  if (typeof custom === 'string' && /^https?:\/\//i.test(custom.trim())) {
    return custom.trim().replace(/\/+$/, '');
  }
  return DEFAULT_API_BASE_URL;
}

function mergeDefaults(defaults, stored) {
  const base = stored && typeof stored === 'object' ? stored : {};
  return {
    ...defaults,
    ...base,
    settings: { ...(defaults.settings || {}), ...(base.settings || {}) },
  };
}

function isTrackableUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

function updateActionBadge(isTracking) {
  try {
    if (!chrome.action || !chrome.action.setBadgeText) return;
    if (isTracking) {
      chrome.action.setBadgeText({ text: 'ON' });
      chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  } catch { /* ignore */ }
}

async function hydrateState() {
  const stored = await storageGet(['userState']);
  if (stored.userState) {
    userState = { ...userState, ...stored.userState };
    updateActionBadge(userState.isTracking);
  }
}

hydrateState().catch(() => {});

// Ensure content script + CSS are present on an open http(s) tab
async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'PING' });
    return true;
  } catch {
    if (!chrome.scripting) return false;
    try {
      await chrome.scripting.insertCSS({
        target: { tabId, allFrames: false },
        files: ['src/content/content-styles.css'],
      });
    } catch { /* ignore CSS injection failure */ }
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: false },
        files: ['lib/eye-tracker.js', 'src/content/eyetracking-content.js'],
      });
      return true;
    } catch (err) {
      console.warn('Gaze-to-Context: cannot inject into tab', tabId, err?.message || err);
      return false;
    }
  }
}

async function sendMessageToTab(tabId, message) {
  const ready = await ensureContentScript(tabId);
  if (!ready) return false;
  try {
    await chrome.tabs.sendMessage(tabId, message);
    return true;
  } catch {
    return false;
  }
}

// Broadcast a message to EVERY open website tab (http/https)
async function broadcastToAllTabs(message) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return { total: 0, notified: 0 };
  }
  const webTabs = tabs.filter((t) => t.id != null && isTrackableUrl(t.url));
  let notified = 0;
  await Promise.all(
    webTabs.map(async (tab) => {
      const ok = await sendMessageToTab(tab.id, message);
      if (ok) notified += 1;
    })
  );
  return { total: webTabs.length, notified };
}

// Initialize extension & seed defaults
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const stored = await storageGet(['userState', 'readingData', 'practiceData', 'settings']);
    const mergedUserState = mergeDefaults(DEFAULT_USER_STATE, stored.userState);
    await storageSet({
      userState: mergedUserState,
      settings: { ...DEFAULT_USER_STATE.settings, ...(stored.settings || {}) },
      readingData: mergeDefaults(
        { sessions: [], totalWordsRead: 0, averageWPM: 0 },
        stored.readingData
      ),
      practiceData: mergeDefaults(
        { sessions: [], difficultyTriggers: [], improvementScore: 0 },
        stored.practiceData
      ),
    });
    userState = mergedUserState;
    updateActionBadge(userState.isTracking);
  } catch (e) {
    console.warn('Gaze-to-Context: could not seed storage', e);
  }

  try {
    chrome.alarms.create(SYNC_ALARM, { delayInMinutes: 0.5, periodInMinutes: 0.5 });
  } catch (e) {
    console.warn('Gaze-to-Context: could not schedule sync alarm', e);
  }
});

chrome.runtime.onStartup.addListener(() => {
  hydrateState().catch(() => {});
});

// Auto-track every website navigated to or loaded while tracking is ON
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !isTrackableUrl(tab?.url)) return;
  await hydrateState();
  if (!userState.isTracking) return;

  await sendMessageToTab(tabId, {
    type: 'TRACKING_STARTED',
    calibration: Boolean(userState.calibrationComplete || userState.baseline),
    baseline: userState.baseline || null,
    userId: userState.userId || 'anonymous',
  });
});

// Ensure newly focused tab resumes tracking cleanly if tracking is ON
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await hydrateState();
  if (!userState.isTracking) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!isTrackableUrl(tab?.url)) return;
    await sendMessageToTab(tabId, {
      type: 'TRACKING_STARTED',
      calibration: Boolean(userState.calibrationComplete || userState.baseline),
      baseline: userState.baseline || null,
      userId: userState.userId || 'anonymous',
    });
  } catch { /* ignore closed tab */ }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) syncInterventions();
});

async function syncInterventions() {
  await hydrateState();
  if (!userState.isTracking) return;

  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/data/sync`, {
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
  } catch { /* offline sync skip */ }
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
    case 'BROADCAST_SETTINGS':
      broadcastToAllTabs({ type: 'UPDATE_SETTINGS', settings: message.settings || {} })
        .then((res) => sendResponse({ success: true, ...res }));
      break;
    default:
      sendResponse({ error: 'Unknown message type' });
  }
  return true; // Keep message channel open for async response
});

// Start tracking globally across ALL websites and open tabs
async function handleStartTracking(message, _sender, sendResponse) {
  const userId = message.userId || userState.userId || 'anonymous';
  userState.isTracking = true;
  userState.userId = userId;

  let backendData = null;
  let offlineMode = false;

  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/tracking/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (response.ok) {
      backendData = await response.json();
      if (backendData.baseline) {
        userState.baseline = backendData.baseline;
        userState.calibrationComplete = true;
      }
    } else {
      offlineMode = true;
    }
  } catch {
    // Still track every website using on-device Kalman + local fallback scoring
    offlineMode = true;
  }

  await storageSet({ userState });
  updateActionBadge(true);

  const broadcast = await broadcastToAllTabs({
    type: 'TRACKING_STARTED',
    calibration: Boolean(userState.calibrationComplete || userState.baseline),
    baseline: userState.baseline || null,
    userId,
  });

  sendResponse({
    success: true,
    calibration: Boolean(userState.calibrationComplete || userState.baseline),
    baseline: userState.baseline || null,
    offlineMode,
    tabsNotified: broadcast.notified,
    tabsTotal: broadcast.total,
    tabNotified: broadcast.notified > 0 || broadcast.total === 0,
    ...(offlineMode ? { hint: BACKEND_HINT } : {}),
  });
}

// Stop tracking globally across ALL websites and open tabs
async function handleStopTracking(message, _sender, sendResponse) {
  userState.isTracking = false;
  await storageSet({ userState });
  updateActionBadge(false);

  const broadcast = await broadcastToAllTabs({ type: 'TRACKING_STOPPED' });

  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/tracking/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: message.userId || userState.userId || 'anonymous' }),
    });
    const data = await response.json();
    sendResponse({ ...data, success: true, tabsNotified: broadcast.notified, tabNotified: broadcast.notified > 0 });
  } catch {
    sendResponse({
      success: true,
      tabsNotified: broadcast.notified,
      tabNotified: broadcast.notified > 0,
    });
  }
}

async function handleCalibration(message, _sender, sendResponse) {
  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/calibration/calibrate`, {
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

async function handleGetDifficultyScore(message, _sender, sendResponse) {
  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/algorithm/difficulty`, {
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

async function handleGetAIAssistance(message, _sender, sendResponse) {
  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/llm/assistance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId || 'anonymous',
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

async function handleSaveReadingData(message, _sender, sendResponse) {
  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/data/save-reading`, {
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
    sendResponse({ success: false, error: error.message, hint: BACKEND_HINT });
  }
}

async function handleGetUserStats(message, _sender, sendResponse) {
  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/data/stats/${encodeURIComponent(message.userId || 'anonymous')}`);
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleGeneratePractice(message, _sender, sendResponse) {
  try {
    const base = await getApiBaseUrl();
    const response = await fetch(`${base}/api/practice/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId || 'anonymous',
        difficultyTriggers: message.difficultyTriggers,
      }),
    });
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleStartARMode(_message, _sender, sendResponse) {
  try {
    const arUrl = chrome.runtime.getURL('ar/ar-practice.html');
    await chrome.tabs.create({ url: arUrl });
    sendResponse({ success: true });
  } catch (error) {
    sendResponse({ error: error.message });
  }
}
