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
  elements.settingsBtn.addEventListener('click', openSettings);

  // Functions
  async function startTracking() {
    try {
      const response = await sendMessage({
        type: 'START_TRACKING',
        userId: await getUserId(),
      });

      if (response && response.success) {
        isTracking = true;
        updateUI();
        showNotification('Eye tracking started!', 'success');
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
        showNotification('Eye tracking stopped', 'info');
      }
    } catch (error) {
      showNotification('Failed to stop tracking: ' + error.message, 'error');
    }
  }

  async function calibrate() {
    try {
      // Send calibration request to content script
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      
      if (tab) {
        const response = await chrome.tabs.sendMessage(tab.id, {
          type: 'START_CALIBRATION',
        });

        if (response && response.success) {
          isCalibrated = true;
          updateUI();
          showNotification('Calibration complete!', 'success');
        }
      }
    } catch (error) {
      showNotification('Calibration failed: ' + error.message, 'error');
    }
  }

  async function toggleReadingMode() {
    const enabled = elements.readingModeToggle.checked;
    await saveSettings({ readingMode: enabled });
    
    // Notify content script
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      chrome.tabs.sendMessage(tab.id, {
        type: 'UPDATE_SETTINGS',
        settings: { readingMode: enabled },
      });
    }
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
    // Create notification element
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    notification.style.cssText = `
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      padding: 10px 20px;
      border-radius: 8px;
      background: ${type === 'success' ? '#28a745' : type === 'error' ? '#dc3545' : '#17a2b8'};
      color: white;
      font-size: 13px;
      font-weight: 500;
      z-index: 10000;
      animation: slideIn 0.3s ease-out;
    `;
    
    document.body.appendChild(notification);
    
    // Remove after 3 seconds
    setTimeout(() => {
      notification.style.animation = 'slideOut 0.3s ease-out';
      setTimeout(() => notification.remove(), 300);
    }, 3000);
  }
});
