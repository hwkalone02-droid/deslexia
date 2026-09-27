// Gaze-to-Context Background Service Worker
// Handles API calls, state management, and communication between components

const API_BASE_URL = 'http://localhost:5000';

// State management
let userState = {
  isTracking: false,
  calibrationComplete: false,
  userId: null,
  currentTab: null,
};

// Initialize extension
chrome.runtime.onInstalled.addListener(() => {
  console.log('Gaze-to-Context extension installed');
  
  // Initialize storage with defaults
  chrome.storage.local.set({
    userState: {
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
    },
    readingData: {
      sessions: [],
      totalWordsRead: 0,
      averageWPM: 0,
    },
    practiceData: {
      sessions: [],
      difficultyTriggers: [],
      improvementScore: 0,
    },
  });
});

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
      body: JSON.stringify({ userId: message.userId }),
    });
    const data = await response.json();
    
    if (data.success) {
      userState.isTracking = true;
      chrome.storage.local.set({ userState });
      
      // Notify content script
      chrome.tabs.sendMessage(sender.tab.id, {
        type: 'TRACKING_STARTED',
        calibration: data.calibration,
      });
    }
    
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleStopTracking(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/tracking/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: message.userId }),
    });
    const data = await response.json();
    
    userState.isTracking = false;
    chrome.storage.local.set({ userState });
    
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleCalibration(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/calibration/calibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId,
        gazeData: message.gazeData,
      }),
    });
    const data = await response.json();
    
    if (data.success) {
      userState.calibrationComplete = true;
      chrome.storage.local.set({ userState });
    }
    
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
  }
}

async function handleGetDifficultyScore(message, sender, sendResponse) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/algorithm/difficulty`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.userId,
        gazeData: message.gazeData,
        textContent: message.textContent,
      }),
    });
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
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
        userId: message.userId,
        readingData: message.readingData,
      }),
    });
    const data = await response.json();
    sendResponse(data);
  } catch (error) {
    sendResponse({ error: error.message });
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

// Periodic data sync
setInterval(async () => {
  if (userState.isTracking) {
    try {
      const response = await fetch(`${API_BASE_URL}/api/data/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: userState.userId }),
      });
      const data = await response.json();
      
      if (data.newInterventions) {
        // Notify popup or side panel
        chrome.runtime.sendMessage({
          type: 'NEW_INTERVENTIONS',
          interventions: data.newInterventions,
        });
      }
    } catch (error) {
      console.error('Sync failed:', error);
    }
  }
}, 30000); // Sync every 30 seconds
