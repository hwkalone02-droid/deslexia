/**
 * Lightweight browser shim for Chrome Extension APIs (chrome.storage,
 * chrome.runtime, chrome.tabs, chrome.sidePanel) so the existing
 * Gaze-to-Context extension pages run unchanged in a regular web browser.
 */
(function () {
  if (window.chrome && window.chrome.runtime && window.chrome.runtime.id) {
    return; // Running inside actual Chrome extension context
  }

  const STORAGE_PREFIX = 'g2c:';

  function readStorage(keys) {
    const out = {};
    if (keys === null || keys === undefined) {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          try {
            out[k.slice(STORAGE_PREFIX.length)] = JSON.parse(localStorage.getItem(k));
          } catch {
            out[k.slice(STORAGE_PREFIX.length)] = localStorage.getItem(k);
          }
        }
      }
      return out;
    }

    const list = Array.isArray(keys)
      ? keys
      : typeof keys === 'string'
        ? [keys]
        : Object.keys(keys);

    for (const key of list) {
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      if (raw !== null) {
        try {
          out[key] = JSON.parse(raw);
        } catch {
          out[key] = raw;
        }
      } else if (keys && typeof keys === 'object' && !Array.isArray(keys)) {
        out[key] = keys[key];
      }
    }
    return out;
  }

  function writeStorage(items) {
    if (!items || typeof items !== 'object') return;
    for (const [k, v] of Object.entries(items)) {
      localStorage.setItem(STORAGE_PREFIX + k, JSON.stringify(v));
    }
  }

  async function handleMessage(message) {
    const type = message && message.type;
    const userId = (message && message.userId) || 'anonymous';
    const base = window.location.origin;

    try {
      switch (type) {
        case 'START_TRACKING': {
          const resp = await fetch(`${base}/api/tracking/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId }),
          });
          const data = await resp.json();
          if (data.success) {
            const state = readStorage(['userState']).userState || {};
            writeStorage({
              userState: { ...state, isTracking: true, userId, baseline: data.baseline || null },
            });
          }
          return { ...data, tabNotified: true };
        }
        case 'STOP_TRACKING': {
          const state = readStorage(['userState']).userState || {};
          writeStorage({ userState: { ...state, isTracking: false } });
          const resp = await fetch(`${base}/api/tracking/stop`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId }),
          });
          return await resp.json();
        }
        case 'CALIBRATE': {
          const resp = await fetch(`${base}/api/calibration/calibrate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, gazeData: message.gazeData }),
          });
          const data = await resp.json();
          if (data.success) {
            const state = readStorage(['userState']).userState || {};
            writeStorage({
              userState: { ...state, calibrationComplete: true, baseline: data.baseline || null },
            });
          }
          return data;
        }
        case 'GET_DIFFICULTY_SCORE': {
          const resp = await fetch(`${base}/api/algorithm/difficulty`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId,
              gazeData: message.gazeData,
              textContent: message.textContent,
            }),
          });
          return await resp.json();
        }
        case 'GET_AI_ASSISTANCE': {
          const resp = await fetch(`${base}/api/llm/assistance`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId,
              difficultyScore: message.difficultyScore,
              sentence: message.sentence,
              gazeMetrics: message.gazeMetrics,
            }),
          });
          return await resp.json();
        }
        case 'SAVE_READING_DATA': {
          const resp = await fetch(`${base}/api/data/save-reading`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, readingData: message.readingData }),
          });
          return await resp.json();
        }
        case 'GET_USER_STATS': {
          const resp = await fetch(`${base}/api/data/stats/${encodeURIComponent(userId)}`);
          return await resp.json();
        }
        case 'GENERATE_PRACTICE': {
          const resp = await fetch(`${base}/api/practice/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId,
              difficultyTriggers: message.difficultyTriggers,
            }),
          });
          return await resp.json();
        }
        case 'START_AR_MODE': {
          window.location.href = '/ar/ar-practice.html';
          return { success: true };
        }
        default:
          return { error: 'Unknown message type: ' + String(type) };
      }
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  window.chrome = {
    storage: {
      local: {
        get(keys, cb) {
          const result = readStorage(keys);
          if (typeof cb === 'function') {
            cb(result);
            return;
          }
          return Promise.resolve(result);
        },
        set(items, cb) {
          writeStorage(items);
          if (typeof cb === 'function') {
            cb();
            return;
          }
          return Promise.resolve();
        },
        remove(keys, cb) {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) localStorage.removeItem(STORAGE_PREFIX + k);
          if (typeof cb === 'function') {
            cb();
            return;
          }
          return Promise.resolve();
        },
        clear(cb) {
          const toDelete = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(STORAGE_PREFIX)) toDelete.push(k);
          }
          for (const k of toDelete) localStorage.removeItem(k);
          if (typeof cb === 'function') {
            cb();
            return;
          }
          return Promise.resolve();
        },
      },
    },
    runtime: {
      lastError: null,
      getURL(p) {
        return '/' + String(p || '').replace(/^\/+/, '');
      },
      sendMessage(message, cb) {
        const promise = handleMessage(message);
        if (typeof cb === 'function') {
          promise.then((res) => cb(res)).catch((err) => cb({ error: err.message }));
          return;
        }
        return promise;
      },
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
    },
    tabs: {
      async query() {
        return [{ id: 1, active: true, url: window.location.href }];
      },
      async get() {
        return { id: 1, active: true, url: window.location.href };
      },
      async create(opts) {
        if (opts && opts.url) {
          window.location.href = opts.url;
        }
        return { id: 1, url: opts && opts.url };
      },
      async sendMessage(_tabId, msg) {
        if (msg && msg.type === 'START_CALIBRATION') {
          // Provide synthetic baseline calibration points in standalone web mode
          const now = Date.now();
          const gazeData = Array.from({ length: 24 }, (_, i) => ({
            x: 200 + (i % 8) * 65,
            y: 260 + Math.floor(i / 8) * 42,
            timestamp: now + i * 180,
          }));
          return await handleMessage({
            type: 'CALIBRATE',
            userId: (readStorage(['userId']).userId) || 'anonymous',
            gazeData,
          });
        }
        return { success: true };
      },
    },
    sidePanel: {
      async open() {
        window.location.href = '/sidepanel/sidepanel.html';
      },
      close() {
        window.location.href = '/dashboard/dashboard.html';
      },
    },
    alarms: {
      create() {},
      onAlarm: { addListener() {} },
    },
  };
})();
