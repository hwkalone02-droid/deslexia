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

// Dedicated extension-origin eyeball tracker window & port relay
let trackerWindowId = null;
let trackerPort = null;
let lastTrackerStatus = { ready: false, faceDetected: false, calibrated: false, error: '' };
let calReqSeq = 1;
const pendingCalRequests = new Map();
let lastActiveWebTabId = null;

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
    showCamera: true,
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
        files: ['src/content/eyetracking-content.js'],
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

// Track last active normal website tab so popup window focus never interrupts gaze relay
async function rememberActiveWebTab(tabId) {
  if (tabId == null) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && isTrackableUrl(tab.url)) lastActiveWebTabId = tab.id;
  } catch { /* ignore */ }
}

chrome.tabs.onActivated.addListener(({ tabId }) => {
  rememberActiveWebTab(tabId).catch(() => {});
});

chrome.windows.onRemoved.addListener((winId) => {
  if (winId === trackerWindowId) {
    trackerWindowId = null;
    trackerPort = null;
    lastTrackerStatus = { ready: false, faceDetected: false, calibrated: false, error: 'Camera window closed' };
    relayToActiveTab({ type: 'EYE_STATUS', ...lastTrackerStatus });
  }
});

async function getTargetWebTabId() {
  if (lastActiveWebTabId != null) {
    try {
      const tab = await chrome.tabs.get(lastActiveWebTabId);
      if (tab && isTrackableUrl(tab.url)) return tab.id;
    } catch { /* fall through */ }
  }
  try {
    const tabs = await chrome.tabs.query({ active: true });
    const webTab = tabs.find((t) => t.id != null && isTrackableUrl(t.url));
    if (webTab) {
      lastActiveWebTabId = webTab.id;
      return webTab.id;
    }
  } catch { /* ignore */ }
  return null;
}

async function relayToActiveTab(message) {
  const tabId = await getTargetWebTabId();
  if (tabId == null) return;
  try {
    const res = chrome.tabs.sendMessage(tabId, message);
    if (res && typeof res.catch === 'function') res.catch(() => {});
  } catch { /* ignore closed/uninjected tab */ }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'g2c-eye-tracker') return;
  trackerPort = port;
  port.onMessage.addListener((msg) => {
    if (!msg || !msg.type) return;
    if (msg.type === 'EYE_GAZE') {
      relayToActiveTab(msg);
    } else if (msg.type === 'EYE_STATUS') {
      lastTrackerStatus = {
        ready: Boolean(msg.ready),
        faceDetected: Boolean(msg.faceDetected),
        calibrated: Boolean(msg.calibrated),
        error: msg.error || '',
      };
      relayToActiveTab(msg);
    } else if (msg.type === 'CAL_RESPONSE') {
      const pending = pendingCalRequests.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingCalRequests.delete(msg.requestId);
        pending.resolve(msg);
      }
    }
  });
  port.onDisconnect.addListener(() => {
    if (trackerPort === port) trackerPort = null;
  });
});

async function openTrackerWindow(focused = true) {
  if (trackerWindowId != null) {
    try {
      await chrome.windows.update(trackerWindowId, { focused: Boolean(focused) });
      return { success: true, windowId: trackerWindowId, reused: true };
    } catch {
      trackerWindowId = null;
    }
  }
  try {
    const win = await chrome.windows.create({
      url: chrome.runtime.getURL('tracker/tracker-window.html'),
      type: 'popup',
      width: 268,
      height: 312,
      top: 90,
      left: 24,
      focused: Boolean(focused),
    });
    trackerWindowId = win.id;
    return { success: true, windowId: win.id, reused: false };
  } catch (err) {
    return { success: false, error: err?.message || 'Could not open camera window' };
  }
}

async function closeTrackerWindow() {
  if (trackerPort) {
    try { trackerPort.postMessage({ type: 'STOP_ENGINE' }); } catch { /* ignore */ }
  }
  if (trackerWindowId != null) {
    const id = trackerWindowId;
    trackerWindowId = null;
    try { await chrome.windows.remove(id); } catch { /* already closed */ }
  }
}

function sendTrackerCommand(payload, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!trackerPort) {
      resolve({ ok: false, error: 'Camera window is not open yet — click Cam to open it and allow webcam access.' });
      return;
    }
    const requestId = calReqSeq++;
    const timer = setTimeout(() => {
      pendingCalRequests.delete(requestId);
      resolve({ ok: false, error: 'Camera window timed out — make sure webcam is allowed and face is visible.' });
    }, timeoutMs);
    pendingCalRequests.set(requestId, { resolve, timer });
    try {
      trackerPort.postMessage({ ...payload, requestId });
    } catch (err) {
      clearTimeout(timer);
      pendingCalRequests.delete(requestId);
      resolve({ ok: false, error: err?.message || 'Could not reach camera window' });
    }
  });
}

// Message handling
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender && sender.tab && isTrackableUrl(sender.tab.url)) {
    lastActiveWebTabId = sender.tab.id;
  }
  switch (message.type) {
    case 'START_TRACKING':
      handleStartTracking(message, sender, sendResponse);
      break;
    case 'STOP_TRACKING':
      handleStopTracking(message, sender, sendResponse);
      break;
    case 'OPEN_EYE_TRACKER':
      openTrackerWindow(true).then(sendResponse);
      break;
    case 'GET_EYE_STATUS': {
      if (trackerPort) {
        try { trackerPort.postMessage({ type: 'GET_STATUS' }); } catch { /* ignore */ }
        sendResponse({ ...lastTrackerStatus, windowOpen: trackerWindowId != null });
        break;
      }
      const trackerUrl = chrome.runtime.getURL('tracker/tracker-window.html');
      chrome.tabs.query({ url: trackerUrl }, (tabs) => {
        const hasWin = Array.isArray(tabs) && tabs.length > 0;
        if (hasWin && tabs[0].windowId != null) trackerWindowId = tabs[0].windowId;
        sendResponse({
          ...lastTrackerStatus,
          windowOpen: hasWin,
          error: hasWin
            ? (lastTrackerStatus.error || 'Waiting for camera to finish starting…')
            : (lastTrackerStatus.error || 'Click Cam to open the Eyeball Camera window and allow webcam access.'),
        });
      });
      break;
    }
    case 'EYE_SET_VIEWPORT':
      if (trackerPort) {
        try {
          trackerPort.postMessage({ type: 'SET_VIEWPORT', width: message.width, height: message.height });
        } catch { /* ignore */ }
      }
      sendResponse({ ok: Boolean(trackerPort) });
      break;
    case 'CAL_RESET':
      sendTrackerCommand({ type: 'CAL_RESET' }).then(sendResponse);
      break;
    case 'CAL_RECORD':
      sendTrackerCommand({
        type: 'CAL_RECORD',
        nx: message.nx,
        ny: message.ny,
        vw: message.vw,
        vh: message.vh,
      }).then(sendResponse);
      break;
    case 'CAL_FIT':
      sendTrackerCommand({ type: 'CAL_FIT' }, 6000).then((res) => {
        if (res && res.ok) {
          userState.calibrationComplete = true;
          storageSet({ userState });
        }
        sendResponse(res);
      });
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

  // Launch the dedicated extension eyeball tracker window (CSP-proof & asks camera permission once)
  await openTrackerWindow(true);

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
  await closeTrackerWindow();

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
  } catch {
    // Backend unreachable (or Brave Shields blocking localhost) -> compute local baseline offline
    const pts = Array.isArray(message.gazeData) ? message.gazeData : [];
    const baseline = {
      PBFD: 240,
      PBR: 0.12,
      PBRS: 200,
      sampleCount: pts.length,
      offline: true,
      savedAt: new Date().toISOString(),
    };
    userState.calibrationComplete = true;
    userState.baseline = baseline;
    userState.userId = message.userId || userState.userId || 'anonymous';
    await storageSet({ userState });
    sendResponse({
      success: true,
      offlineMode: true,
      baseline,
      message: 'Calibration saved locally',
    });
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
