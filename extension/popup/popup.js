// Gaze-to-Context Popup Script
// Handles UI interactions and communicates with background service worker

document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements
  const elements = {
    startTrackingBtn: document.getElementById('start-tracking-btn'),
    stopTrackingBtn: document.getElementById('stop-tracking-btn'),
    calibrateBtn: document.getElementById('calibrate-btn'),
    readingModeToggle: document.getElementById('reading-mode-toggle'),
    aiAssistanceToggle: document.getElementById('ai-assistance-toggle'),
    highlightToggle: document.getElementById('highlight-toggle'),
    practiceBtn: document.getElementById('practice-btn'),
    arModeBtn: document.getElementById('ar-mode-btn'),
    dashboardLink: document.getElementById('dashboard-link'),
    sidepanelLink: document.getElementById('sidepanel-link'),
    settingsBtn: document.getElementById('settings-btn'),
    trackingStatus: document.getElementById('tracking-status'),
    calibrationStatus: document.getElementById('calibration-status'),
    statWpm: document.getElementById('stat-wpm'),
    statWords: document.getElementById('stat-words'),
    statDifficulty: document.getElementById('stat-difficulty'),
  };

  // State
  let isTracking = false;
  let isCalibrated = false;

  // Initialize
  init();

  async function init() {
    // Load saved state
    const state = await getState();
    if (state) {
      isTracking = state.isTracking || false;
      isCalibrated = state.calibrationComplete || false;
      updateUI();
    }

    // Load settings
    const settings = await getSettings();
    if (settings) {
      elements.readingModeToggle.checked = settings.readingMode || false;
      elements.aiAssistanceToggle.checked = settings.aiAssistance !== false;
      elements.highlightToggle.checked = settings.highlight !== false;
    }

    // Load today's stats
    await loadTodayStats();
  }

  // Event Listeners
  elements.startTrackingBtn.addEventListener('click', startTracking);
  elements.stopTrackingBtn.addEventListener('click', stopTracking);
  elements.calibrateBtn.addEventListener('click', calibrate);
  elements.readingModeToggle.addEventListener('change', toggleReadingMode);
  elements.aiAssistanceToggle.addEventListener('change', toggleAIAssistance);
  elements.highlightToggle.addEventListener('change', toggleHighlight);
  elements.practiceBtn.addEventListener('click', startPractice);
  elements.arModeBtn.addEventListener('click', launchARMode);
  elements.dashboardLink.addEventListener('click', openDashboard);
  elements.sidepanelLink.addEventListener('click', openSidePanel);
  elements.settingsBtn.addEventListener('click', openSettings);

  // Functions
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
        updateUI();

        if (response.tabsNotified > 0) {
          const modeNote = response.offlineMode ? ' (local tracking mode)' : '';
          showNotification(`Tracking active on ${response.tabsNotified} open tab(s)${modeNote}!`, 'success');
        } else if (response.tabNotified === false) {
          showNotification('Tracking ON — open any website to start tracking', 'info');
        } else {
          showNotification('Eye tracking started on all websites!', 'success');
        }

        if (response.calibration === false) {
          showNotification('Tip: calibrate your eyes to personalize difficulty detection', 'info');
        }
      } else {
        showNotification(
          'Failed to start tracking: ' +
            ((response && (response.error || response.hint)) || 'unknown error'),
          'error'
        );
      }
    } catch (error) {
      showNotification('Failed to start tracking: ' + error.message, 'error');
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
        updateUI();
        showNotification(response.warning || 'Eye tracking stopped', 'info');
      } else {
        showNotification(
          'Failed to stop tracking: ' +
            ((response && (response.error || response.hint)) || 'unknown error'),
          'error'
        );
      }
    } catch (error) {
      showNotification('Failed to stop tracking: ' + error.message, 'error');
    }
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
        if (response.mode === 'on-page-9pt') {
          window.close();
          return;
        }
        isCalibrated = true;
        updateUI();
        showNotification('Calibration complete!', 'success');
      } else {
        showNotification(
          'Calibration failed: ' +
            ((response && response.error) || 'content script unreachable — reload the page'),
          'error'
        );
      }
    } catch (error) {
      showNotification('Calibration failed: ' + error.message, 'error');
    }
  }

  async function toggleReadingMode() {
    const enabled = elements.readingModeToggle.checked;
    await saveSettings({ readingMode: enabled });
    
    // Broadcast reading mode across all open website tabs
    try {
      await sendMessage({ type: 'BROADCAST_SETTINGS', settings: { readingMode: enabled } });
    } catch { /* ignore */ }
  }

  async function toggleAIAssistance() {
    const enabled = elements.aiAssistanceToggle.checked;
    await saveSettings({ aiAssistance: enabled });
  }

  async function toggleHighlight() {
    const enabled = elements.highlightToggle.checked;
    await saveSettings({ highlight: enabled });
  }

  async function startPractice() {
    try {
      const response = await sendMessage({
        type: 'GENERATE_PRACTICE',
        userId: await getUserId(),
        difficultyTriggers: await getDifficultyTriggers(),
      });

      // Backend returns { success, passages, weakSpots }
      const passages = response &&
        (response.passages || (response.practice ? [response.practice] : null));
      
      if (passages && passages.length > 0) {
        // Cache generated passages + updated weak spots for the practice page
        await chrome.storage.local.set({
          practicePassages: passages,
          difficultyTriggers: response.weakSpots || await getDifficultyTriggers(),
        });
        
        // Open practice mode in new tab
        const practiceUrl = chrome.runtime.getURL('practice/practice.html');
        await chrome.tabs.create({ url: practiceUrl });
      } else {
        // Backend unavailable — open practice with built-in passages anyway
        const practiceUrl = chrome.runtime.getURL('practice/practice.html');
        await chrome.tabs.create({ url: practiceUrl });
      }
    } catch (error) {
      showNotification('Failed to start practice: ' + error.message, 'error');
    }
  }

  async function launchARMode() {
    try {
      const response = await sendMessage({
        type: 'START_AR_MODE',
      });

      if (response && response.success) {
        showNotification('AR mode launching...', 'info');
      }
    } catch (error) {
      showNotification('Failed to launch AR mode: ' + error.message, 'error');
    }
  }

  function openDashboard() {
    const dashboardUrl = chrome.runtime.getURL('dashboard/dashboard.html');
    chrome.tabs.create({ url: dashboardUrl });
  }

  function openSettings() {
    const settingsUrl = chrome.runtime.getURL('settings/settings.html');
    chrome.tabs.create({ url: settingsUrl });
  }

  // The side panel needs chrome.sidePanel (declared in the manifest); it is
  // opened from here because the toolbar action is bound to this popup.
  async function openSidePanel() {
    try {
      if (!chrome.sidePanel || !chrome.sidePanel.open) {
        showNotification('Side panel requires Chrome 114+', 'error');
        return;
      }
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) {
        showNotification('No active tab for the side panel', 'error');
        return;
      }
      await chrome.sidePanel.open({ tabId: tab.id });
      window.close();
    } catch (error) {
      showNotification('Could not open side panel: ' + error.message, 'error');
    }
  }

  function updateUI() {
    // Update tracking status
    const trackingDot = elements.trackingStatus.querySelector('.status-dot');
    const trackingText = elements.trackingStatus.querySelector('.status-text');
    
    if (isTracking) {
      trackingDot.classList.add('active');
      trackingText.textContent = 'Eye Tracking: On';
      elements.startTrackingBtn.disabled = true;
      elements.stopTrackingBtn.disabled = false;
    } else {
      trackingDot.classList.remove('active');
      trackingText.textContent = 'Eye Tracking: Off';
      elements.startTrackingBtn.disabled = false;
      elements.stopTrackingBtn.disabled = true;
    }

    // Update calibration status
    const calibrationDot = elements.calibrationStatus.querySelector('.status-dot');
    const calibrationText = elements.calibrationStatus.querySelector('.status-text');
    
    if (isCalibrated) {
      calibrationDot.classList.add('active');
      calibrationText.textContent = 'Calibration: Complete';
    } else {
      calibrationDot.classList.remove('active');
      calibrationText.textContent = 'Calibration: Not Complete';
    }
  }

  async function loadTodayStats() {
    try {
      const response = await sendMessage({
        type: 'GET_USER_STATS',
        userId: await getUserId(),
      });

      if (response && response.stats) {
        elements.statWpm.textContent = response.stats.wpm || 0;
        elements.statWords.textContent = response.stats.wordsRead || 0;
        elements.statDifficulty.textContent = `${response.stats.avgDifficulty || 0}%`;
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

  async function getDifficultyTriggers() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['difficultyTriggers'], (result) => {
        resolve(result.difficultyTriggers || []);
      });
    });
  }

  function showNotification(message, type) {
    document.querySelectorAll('.notification').forEach((n) => n.remove());
    // Create notification element
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    notification.style.cssText = `
      position: fixed;
      bottom: 12px;
      left: 50%;
      transform: translateX(-50%);
      width: calc(100% - 24px);
      text-align: center;
      padding: 8px 12px;
      border-radius: 8px;
      background: ${type === 'success' ? '#28a745' : type === 'error' ? '#dc3545' : '#17a2b8'};
      color: white;
      font-size: 12px;
      font-weight: 500;
      z-index: 10000;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.2);
    `;
    
    document.body.appendChild(notification);
    
    // Remove after 3 seconds
    setTimeout(() => {
      notification.remove();
    }, 3000);
  }
});
