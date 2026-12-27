// Gaze-to-Context Side Panel Script
// Handles UI interactions and communicates with background service worker

document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements
  const elements = {
    closeBtn: document.getElementById('close-btn'),
    startBtn: document.getElementById('start-btn'),
    stopBtn: document.getElementById('stop-btn'),
    readingModeToggle: document.getElementById('reading-mode-toggle'),
    aiAssistToggle: document.getElementById('ai-assist-toggle'),
    highlightToggle: document.getElementById('highlight-toggle'),
    practiceLink: document.getElementById('practice-link'),
    arLink: document.getElementById('ar-link'),
    dashboardLink: document.getElementById('dashboard-link'),
    settingsLink: document.getElementById('settings-link'),
    calibrateBtn: document.getElementById('calibrate-btn'),
    trackingDot: document.getElementById('tracking-dot'),
    trackingText: document.getElementById('tracking-text'),
    difficultyValue: document.getElementById('difficulty-value'),
    metricWpm: document.getElementById('metric-wpm'),
    metricWords: document.getElementById('metric-words'),
    metricTime: document.getElementById('metric-time'),
    metricRegressions: document.getElementById('metric-regressions'),
  };

  // State
  let isTracking = false;
  let sessionStartTime = null;
  let wordsRead = 0;
  let regressions = 0;

  // Initialize
  init();

  async function init() {
    // Load saved state
    const state = await getState();
    if (state) {
      isTracking = state.isTracking || false;
      updateTrackingUI();
    }

    // Load settings
    const settings = await getSettings();
    if (settings) {
      elements.readingModeToggle.checked = settings.readingMode || false;
      elements.aiAssistToggle.checked = settings.aiAssistance !== false;
      elements.highlightToggle.checked = settings.highlight !== false;
    }

    // Load today's stats
    await loadTodayStats();

    // Start metrics update interval
    if (isTracking) {
      startMetricsUpdate();
    }
  }

  // Event Listeners
  elements.closeBtn.addEventListener('click', closePanel);
  elements.startBtn.addEventListener('click', startTracking);
  elements.stopBtn.addEventListener('click', stopTracking);
  elements.readingModeToggle.addEventListener('change', toggleReadingMode);
  elements.aiAssistToggle.addEventListener('change', toggleAIAssist);
  elements.highlightToggle.addEventListener('change', toggleHighlight);
  elements.practiceLink.addEventListener('click', openPractice);
  elements.arLink.addEventListener('click', openARMode);
  elements.dashboardLink.addEventListener('click', openDashboard);
  elements.settingsLink.addEventListener('click', openSettings);
  elements.calibrateBtn.addEventListener('click', calibrate);

  // Functions
  function closePanel() {
    chrome.sidePanel.close();
  }

  async function startTracking() {
    if (!window.chrome?.runtime?.id) {
      window.location.href = '/reader/reader.html?autostart=1';
      return;
    }
    try {
      const response = await sendMessage({
        type: 'START_TRACKING',
        userId: await getUserId(),
      });

      if (response && response.success) {
        isTracking = true;
        sessionStartTime = Date.now();
        wordsRead = 0;
        regressions = 0;
        updateTrackingUI();
        startMetricsUpdate();

        if (response.tabsNotified > 0) {
          showNotification(`Tracking active on ${response.tabsNotified} website tab(s)`, 'success');
        } else if (response.tabNotified === false) {
          showNotification('Tracking ON — open any website to begin tracking', 'info');
        }
      } else {
        showNotification(
          'Could not start tracking: ' +
            ((response && (response.error || response.hint)) || 'unknown error'),
          'error'
        );
      }
    } catch (error) {
      console.error('Failed to start tracking:', error);
      showNotification('Could not start tracking: ' + error.message, 'error');
    }
  }

  async function stopTracking() {
    try {
      const response = await sendMessage({
        type: 'STOP_TRACKING',
        userId: await getUserId(),
      });

      if (response && response.success) {
        isTracking = false;
        sessionStartTime = null;
        updateTrackingUI();
        stopMetricsUpdate();
      } else {
        showNotification(
          'Could not stop tracking: ' +
            ((response && (response.error || response.hint)) || 'unknown error'),
          'error'
        );
      }
    } catch (error) {
      console.error('Failed to stop tracking:', error);
      showNotification('Could not stop tracking: ' + error.message, 'error');
    }
  }

  function updateTrackingUI() {
    if (isTracking) {
      elements.trackingDot.classList.add('active');
      elements.trackingText.textContent = 'Tracking: On';
      elements.startBtn.disabled = true;
      elements.stopBtn.disabled = false;
    } else {
      elements.trackingDot.classList.remove('active');
      elements.trackingText.textContent = 'Tracking: Off';
      elements.startBtn.disabled = false;
      elements.stopBtn.disabled = true;
    }
  }

  async function toggleReadingMode() {
    const enabled = elements.readingModeToggle.checked;
    await saveSettings({ readingMode: enabled });
    
    try {
      await sendMessage({ type: 'BROADCAST_SETTINGS', settings: { readingMode: enabled } });
    } catch { /* ignore */ }
  }

  async function toggleAIAssist() {
    const enabled = elements.aiAssistToggle.checked;
    await saveSettings({ aiAssistance: enabled });
  }

  async function toggleHighlight() {
    const enabled = elements.highlightToggle.checked;
    await saveSettings({ highlight: enabled });
  }

  function openPractice() {
    const practiceUrl = chrome.runtime.getURL('practice/practice.html');
    chrome.tabs.create({ url: practiceUrl });
  }

  function openARMode() {
    sendMessage({ type: 'START_AR_MODE' });
  }

  function openDashboard() {
    const dashboardUrl = chrome.runtime.getURL('dashboard/dashboard.html');
    chrome.tabs.create({ url: dashboardUrl });
  }

  function openSettings() {
    const settingsUrl = chrome.runtime.getURL('settings/settings.html');
    chrome.tabs.create({ url: settingsUrl });
  }

  async function calibrate() {
    if (!window.chrome?.runtime?.id) {
      window.location.href = '/reader/reader.html?calibrate=1';
      return;
    }
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      if (!tab) {
        showNotification('Calibration failed: no active tab', 'error');
        return;
      }

      showNotification('Calibrating… keep looking at the page for a few seconds', 'info');

      const response = await chrome.tabs.sendMessage(tab.id, {
        type: 'START_CALIBRATION',
      });

      if (response && response.success) {
        showNotification('Calibration complete!', 'success');
      } else {
        showNotification(
          'Calibration failed: ' +
            ((response && response.error) || 'content script unreachable — reload the page'),
          'error'
        );
      }
    } catch (error) {
      console.error('Calibration failed:', error);
      showNotification('Calibration failed: ' + error.message, 'error');
    }
  }

  // Metrics Update
  let metricsInterval = null;

  function startMetricsUpdate() {
    if (metricsInterval) return;
    
    metricsInterval = setInterval(updateMetrics, 1000);
  }

  function stopMetricsUpdate() {
    if (metricsInterval) {
      clearInterval(metricsInterval);
      metricsInterval = null;
    }
  }

  function updateMetrics() {
    if (!isTracking || !sessionStartTime) return;

    // Session timer (always real)
    const elapsed = Math.floor((Date.now() - sessionStartTime) / 1000);
    const minutes = Math.floor(elapsed / 60);
    const seconds = elapsed % 60;
    elements.metricTime.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;

    // WPM / words / regressions / difficulty published by the content script
    chrome.storage.local.get(['liveStats'], (result) => {
      const stats = result.liveStats;
      if (!stats || !stats.updatedAt) return;
      if (Date.now() - stats.updatedAt > 30000) return; // stale — keep last values

      wordsRead = stats.wordsRead || 0;
      regressions = stats.regressions || 0;

      elements.metricWpm.textContent = Math.round(stats.wpm || 0);
      elements.metricWords.textContent = wordsRead;
      elements.metricRegressions.textContent = regressions;
      elements.difficultyValue.textContent = `${Math.round(stats.difficulty || 0)}%`;
    });
  }

  async function loadTodayStats() {
    try {
      const response = await sendMessage({
        type: 'GET_USER_STATS',
        userId: await getUserId(),
      });

      if (response && response.stats) {
        elements.metricWpm.textContent = Math.round(response.stats.wpm || 0);
        elements.metricWords.textContent = response.stats.todayWords || 0;
      }
    } catch (error) {
      console.error('Failed to load stats:', error);
    }
  }

  // Helper functions
  async function sendMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    });
  }

  async function getState() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['userState'], (result) => {
        resolve(result.userState);
      });
    });
  }

  async function getSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['settings'], (result) => {
        resolve(result.settings);
      });
    });
  }

  async function saveSettings(newSettings) {
    return new Promise((resolve) => {
      chrome.storage.local.get(['settings'], (result) => {
        const settings = { ...result.settings, ...newSettings };
        chrome.storage.local.set({ settings }, resolve);
      });
    });
  }

  async function getUserId() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['userId'], (result) => {
        resolve(result.userId || 'anonymous');
      });
    });
  }

  function showNotification(message, type) {
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    notification.style.cssText = `
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      padding: 8px 16px;
      border-radius: 6px;
      background: ${type === 'success' ? '#28a745' : type === 'error' ? '#dc3545' : '#17a2b8'};
      color: white;
      font-size: 12px;
      font-weight: 500;
      z-index: 10000;
    `;
    
    document.body.appendChild(notification);
    
    setTimeout(() => {
      notification.remove();
    }, 3000);
  }
});
