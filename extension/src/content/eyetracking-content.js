// Gaze-to-Context Content Script
// Handles eye tracking, gaze analysis, and reading assistance overlay

(function() {
  'use strict';

  // Configuration
  const CONFIG = {
    TRACKING_INTERVAL: 2000, // 2 seconds
    FIXATION_THRESHOLD: 100, // ms for fixation detection
    SACCADE_THRESHOLD: 30, // pixels for saccade detection
    DIFFICULTY_HIGH: 60,
    DIFFICULTY_CONFUSION: 75,
    DIFFICULTY_INTERVENTION: 90,
    MAX_ASSISTANCE_WORDS: 100,
  };

  // State
  let state = {
    isTracking: false,
    isCalibrated: false,
    isCalibrating: false,
    gazeData: [],
    fixationHistory: [],
    currentWord: null,
    readingStartTime: null,
    wordsRead: 0,
    difficultyScore: 0,
    difficultyScores: [],
    assistanceVisible: false,
    userId: null,
    baseline: null,
  };

  // Handle for the 2-second difficulty loop (cleared on stop)
  let monitorInterval = null;
  
  // Difficult-word capture (feeds the AR AI practice mode)
  let lastRecordedWord = '';
  let lastRecordedTime = 0;

  // Initialize content script
  async function init() {
    console.log('Gaze-to-Context content script loaded');

    // A stable userId is required by every backend call (calibration, difficulty)
    state.userId = await resolveUserId();
    
    // Create overlay elements
    createAssistanceOverlay();
    createReadingModeStyles();
    
    // Listen for messages from background
    chrome.runtime.onMessage.addListener(handleMessage);
    
    // Apply saved adaptive-reading styles to this page (works with or without tracking)
    applyStoredReadingMode();
    
    // Re-apply styles in every open tab whenever settings change
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) {
        applyReadingSettings(changes.settings.newValue || {});
      }
    });
    
    // Check if tracking should be active (and restore a previous calibration)
    chrome.storage.local.get(['userState'], (result) => {
      if (result.userState && result.userState.isTracking) {
        state.userId = state.userId || result.userState.userId;
        state.baseline = result.userState.baseline || null;
        state.isCalibrated = !!(result.userState.calibrationComplete || state.baseline);
        startTracking();
      }
    });
  }

  // Every caller needs the same id the backend stores sessions under
  function resolveUserId() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(['userId', 'userState'], (result) => {
          resolve(
            result.userId ||
            (result.userState && result.userState.userId) ||
            'anonymous'
          );
        });
      } catch (e) {
        resolve('anonymous');
      }
    });
  }

  // Create assistance overlay
  function createAssistanceOverlay() {
    const overlay = document.createElement('div');
    overlay.id = 'gaze-context-overlay';
    overlay.className = 'gaze-context-hidden';
    overlay.innerHTML = `
      <div class="gaze-context-panel">
        <div class="gaze-context-header">
          <span class="gaze-context-icon">👁️</span>
          <span class="gaze-context-title">Reading Assistance</span>
          <button class="gaze-context-close">&times;</button>
        </div>
        <div class="gaze-context-content">
          <div class="gaze-context-loading">Analyzing text...</div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    // Close button handler
    overlay.querySelector('.gaze-context-close').addEventListener('click', () => {
      hideAssistance();
    });
  }

  // Create reading mode styles
  function createReadingModeStyles() {
    const style = document.createElement('style');
    style.textContent = `
      .gaze-context-hidden { display: none !important; }
      .gaze-context-overlay {
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 999999;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      }
      .gaze-context-panel {
        background: white;
        border-radius: 12px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.15);
        width: 380px;
        max-height: 500px;
        overflow: hidden;
      }
      .gaze-context-header {
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        color: white;
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      .gaze-context-icon { font-size: 20px; }
      .gaze-context-title { flex: 1; font-weight: 600; font-size: 16px; }
      .gaze-context-close {
        background: none;
        border: none;
        color: white;
        font-size: 24px;
        cursor: pointer;
        padding: 0 4px;
        opacity: 0.8;
      }
      .gaze-context-close:hover { opacity: 1; }
      .gaze-context-content {
        padding: 20px;
        font-size: 14px;
        line-height: 1.6;
        color: #333;
        max-height: 400px;
        overflow-y: auto;
      }
      .gaze-context-section {
        margin-bottom: 16px;
        padding-bottom: 16px;
        border-bottom: 1px solid #eee;
      }
      .gaze-context-section:last-child {
        margin-bottom: 0;
        padding-bottom: 0;
        border-bottom: none;
      }
      .gaze-context-section-title {
        font-weight: 600;
        color: #667eea;
        margin-bottom: 8px;
        font-size: 13px;
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }
      .gaze-context-loading {
        text-align: center;
        color: #999;
        padding: 40px 20px;
      }
      .gaze-context-highlight {
        background: linear-gradient(120deg, #ffeaa7 0%, #ffeaa7 100%);
        padding: 2px 4px;
        border-radius: 3px;
        transition: background 0.3s ease;
      }
      .gaze-context-highlight:hover {
        background: linear-gradient(120deg, #fdcb6e 0%, #fdcb6e 100%);
      }
      .gaze-context-difficulty-indicator {
        display: inline-block;
        padding: 4px 8px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 600;
        margin-bottom: 8px;
      }
      .gaze-context-difficulty-low { background: #d4edda; color: #155724; }
      .gaze-context-difficulty-medium { background: #fff3cd; color: #856404; }
      .gaze-context-difficulty-high { background: #f8d7da; color: #721c24; }
      .gaze-context-term {
        background: #f0f0f0;
        padding: 2px 6px;
        border-radius: 4px;
        font-family: monospace;
      }
      .gaze-context-visual {
        background: linear-gradient(135deg, #a8edea 0%, #fed6e3 100%);
        padding: 12px;
        border-radius: 8px;
        font-style: italic;
        margin-top: 8px;
      }
    `;
    document.head.appendChild(style);
  }

  // Handle messages from background
  function handleMessage(message, sender, sendResponse) {
    switch (message.type) {
      case 'TRACKING_STARTED':
        state.isCalibrated = message.calibration;
        startTracking();
        sendResponse({ success: true });
        break;
      case 'TRACKING_STOPPED':
        stopTracking();
        sendResponse({ success: true });
        break;
      case 'SHOW_ASSISTANCE':
        showAssistance(message.data);
        sendResponse({ success: true });
        break;
      case 'START_TRACKING':
        // Dashboard / other pages target the tab directly
        state.userId = state.userId || 'anonymous';
        startTracking();
        sendResponse({ success: true });
        break;
      case 'START_CALIBRATION':
        // Async: waits for gaze samples, then posts them to the backend
        startCalibration(sendResponse);
        return true;
      case 'UPDATE_SETTINGS':
        // Merge with stored settings so partial messages (e.g. reading-mode toggle) work
        chrome.storage.local.get(['settings'], (result) => {
          applyReadingSettings({ ...(result.settings || {}), ...(message.settings || {}) });
        });
        sendResponse({ success: true });
        break;
      default:
        sendResponse({ error: 'Unknown message type' });
    }
  }

  // Start eye tracking
  function startTracking() {
    if (state.isTracking) return;
    
    state.isTracking = true;
    state.readingStartTime = Date.now();

    // New session → fresh gaze buffer and score history (calibration collects
    // from this buffer, so stale points from a previous session are dropped)
    state.gazeData = [];
    state.difficultyScores = [];
    
    // Inject WebGazer if not already loaded
    if (!window.webgazer) {
      injectWebGazer();
    }
    
    // Start gaze data collection
    startGazeCollection();
    
    // Start difficulty monitoring
    startDifficultyMonitoring();
    
    // Apply reading mode
    chrome.storage.local.get(['settings', 'userState'], (result) => {
      const saved = result.settings ||
        (result.userState && result.userState.settings) || null;
      if (saved) {
        applyReadingSettings(saved);
      }
    });
  }

  // Inject WebGazer.js — vendored inside the extension so strict page
  // CSPs can't block it (remote CDN scripts are frequently rejected)
  function injectWebGazer() {
    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('lib/webgazer.js');
    script.onerror = () => {
      // Last resort: original CDN on pages without a strict CSP
      script.onerror = null;
      script.src = 'https://webgazer.cs.brown.edu/webgazer.js';
    };
    script.onload = () => {
      window.webgazer.setGazeListener((data, timestamp) => {
        if (data && state.isTracking) {
          processGazeData(data, timestamp);
        }
      }).begin();

      // Hide video feed
      hideGazerVideo();
    };
    document.head.appendChild(script);
  }

  // Hide the WebGazer camera preview (the extension never shows the video)
  function hideGazerVideo() {
    const video = document.getElementById('webgazerVideoFeed');
    if (video) video.style.display = 'none';
  }

  // (Re)attach the gaze listener for the current session. WebGazer itself is
  // injected once by injectWebGazer(); this wires the callback and restarts
  // the camera pipeline when tracking is toggled off and back on.
  function startGazeCollection() {
    if (!window.webgazer) {
      // Still loading → injectWebGazer()'s onload handler wires it up
      return;
    }

    try {
      window.webgazer.setGazeListener((data, timestamp) => {
        if (data && state.isTracking) {
          processGazeData(data, timestamp);
        }
      });
      if (typeof window.webgazer.begin === 'function') {
        window.webgazer.begin();
      }
      hideGazerVideo();
    } catch (e) {
      console.warn('Gaze-to-Context: gaze collection not ready yet', e);
    }
  }

  // Process gaze data
  function processGazeData(data, timestamp) {
    const gazePoint = {
      x: data.x,
      y: data.y,
      timestamp: timestamp,
    };

    // Apply Kalman filter for smoothing
    const smoothed = applyKalmanFilter(gazePoint);
    
    // Store gaze data
    state.gazeData.push(smoothed);
    
    // Keep last 100 data points
    if (state.gazeData.length > 100) {
      state.gazeData.shift();
    }

    // Detect fixations
    detectFixation(smoothed);
    
    // Map gaze to text
    mapGazeToText(smoothed);
  }

  // Kalman filter implementation
  function applyKalmanFilter(gazePoint) {
    if (!state.kalman) {
      state.kalman = {
        x: gazePoint.x,
        y: gazePoint.y,
        vx: 0,
        vy: 0,
        P: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]],
        Q: 0.01, // Process noise
        R: 0.5,  // Measurement noise
      };
      return gazePoint;
    }

    const k = state.kalman;
    const dt = 1/60; // Assuming 60fps

    // Predict
    const predictedX = k.x + k.vx * dt;
    const predictedY = k.y + k.vy * dt;

    // Update
    const innovationX = gazePoint.x - predictedX;
    const innovationY = gazePoint.y - predictedY;

    k.x = predictedX + innovationX * 0.5;
    k.y = predictedY + innovationY * 0.5;
    k.vx = k.vx + (innovationX * 0.1) / dt;
    k.vy = k.vy + (innovationY * 0.1) / dt;

    return { x: k.x, y: k.y, timestamp: gazePoint.timestamp };
  }

  // Detect fixation
  function detectFixation(gazePoint) {
    const fixationWindow = state.gazeData.slice(-10);
    
    if (fixationWindow.length < 5) return;

    // Check if gaze is stable (within threshold)
    const lastPoints = fixationWindow.slice(-5);
    const avgX = lastPoints.reduce((sum, p) => sum + p.x, 0) / lastPoints.length;
    const avgY = lastPoints.reduce((sum, p) => sum + p.y, 0) / lastPoints.length;

    const isStable = lastPoints.every(p => 
      Math.abs(p.x - avgX) < CONFIG.SACCADE_THRESHOLD &&
      Math.abs(p.y - avgY) < CONFIG.SACCADE_THRESHOLD
    );

    if (isStable) {
      // Check fixation duration
      const duration = lastPoints[lastPoints.length - 1].timestamp - lastPoints[0].timestamp;
      
      if (duration >= CONFIG.FIXATION_THRESHOLD) {
        state.fixationHistory.push({
          x: avgX,
          y: avgY,
          duration: duration,
          timestamp: Date.now(),
        });

        // Keep last 50 fixations
        if (state.fixationHistory.length > 50) {
          state.fixationHistory.shift();
        }
      }
    }
  }

  // Map gaze to text elements
  function mapGazeToText(gazePoint) {
    const element = document.elementFromPoint(gazePoint.x, gazePoint.y);
    
    if (element && element.textContent) {
      const text = element.textContent.trim();
      const word = getWordAtPosition(element, gazePoint.x, gazePoint.y);
      
      if (word && word !== state.currentWord) {
        state.currentWord = word;
        state.wordsRead++;
      }
    }
  }

  // Get word at position
  function getWordAtPosition(element, x, y) {
    if (element.nodeType !== Node.TEXT_NODE) {
      // For element nodes, try to find text content
      const text = element.textContent;
      if (text) {
        // Simple heuristic: return first word
        const words = text.split(/\s+/);
        return words[0] || null;
      }
    }
    return null;
  }

  // Record a word the user is struggling with (used by AR practice mode)
  function recordDifficultWord(word, difficulty) {
    if (!word || difficulty < CONFIG.DIFFICULTY_HIGH) return;
    
    const cleaned = String(word).toLowerCase().replace(/[^a-z'-]/g, '');
    if (cleaned.length < 3) return;
    
    // Throttle: one entry per word at most every 30 seconds
    if (cleaned === lastRecordedWord && Date.now() - lastRecordedTime < 30000) return;
    lastRecordedWord = cleaned;
    lastRecordedTime = Date.now();
    
    try {
      chrome.storage.local.get(['difficultWords'], (result) => {
        const map = result.difficultWords || {};
        const entry = map[cleaned] || { word: cleaned, count: 0, totalDifficulty: 0, lastSeen: 0 };
        entry.count += 1;
        entry.totalDifficulty += Math.round(difficulty);
        entry.lastSeen = Date.now();
        entry.word = String(word).trim();
        map[cleaned] = entry;
        
        // Cap the map so storage never grows without bound
        const keys = Object.keys(map);
        if (keys.length > 300) {
          keys
            .sort((a, b) => (map[a].lastSeen || 0) - (map[b].lastSeen || 0))
            .slice(0, keys.length - 300)
            .forEach(k => delete map[k]);
        }
        
        chrome.storage.local.set({ difficultWords: map });
      });
    } catch (e) {
      // Storage unavailable (e.g. restricted page) — ignore
    }
  }

  // Calibrate against the backend: collect live gaze samples, send them to
  // /api/calibration/calibrate and store the personal baseline (PBFD/PBR/PBRS).
  async function startCalibration(sendResponse) {
    if (state.isCalibrating) {
      sendResponse({ success: false, error: 'Calibration already in progress' });
      return;
    }
    state.isCalibrating = true;

    try {
      state.userId = await resolveUserId();

      // Calibration needs gaze data → make sure tracking (and the camera) is on
      if (!state.isTracking) startTracking();

      const gazeData = await waitForGazeSamples(10, 20000);
      if (gazeData.length < 10) {
        sendResponse({
          success: false,
          error: 'No gaze data yet — allow camera access, then try again',
        });
        return;
      }

      const response = await chrome.runtime.sendMessage({
        type: 'CALIBRATE',
        userId: state.userId,
        gazeData: gazeData,
      });

      if (response && response.success) {
        state.isCalibrated = true;
        state.baseline = response.baseline || null;

        chrome.storage.local.get(['userState'], (result) => {
          const userState = result.userState || {};
          userState.calibrationComplete = true;
          userState.baseline = state.baseline;
          userState.userId = state.userId;
          chrome.storage.local.set({ userState });
        });

        sendResponse({ success: true, baseline: response.baseline });
      } else {
        sendResponse({
          success: false,
          error: (response && response.error) ||
            'Backend unreachable — start it with: python app.py',
        });
      }
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    } finally {
      state.isCalibrating = false;
    }
  }

  // Wait until enough gaze samples are buffered (or the timeout elapses)
  function waitForGazeSamples(minCount, timeoutMs) {
    return new Promise((resolve) => {
      const startedAt = Date.now();
      const check = () => {
        if (state.gazeData.length >= minCount || Date.now() - startedAt >= timeoutMs) {
          resolve(state.gazeData.slice());
        } else {
          setTimeout(check, 250);
        }
      };
      check();
    });
  }

  // Push the latest metrics to storage so the side panel shows live, real numbers
  function publishLiveStats(metrics, difficultyScore) {
    try {
      chrome.storage.local.set({
        liveStats: {
          wpm: Math.round(metrics.wpm || 0),
          wordsRead: metrics.wordsRead || 0,
          regressions: metrics.regressionCount || 0,
          difficulty: Math.round(difficultyScore || 0),
          updatedAt: Date.now(),
        },
      });
    } catch (e) { /* storage unavailable */ }
  }

  // Start difficulty monitoring
  function startDifficultyMonitoring() {
    if (monitorInterval) return;
    monitorInterval = setInterval(async () => {
      if (!state.isTracking || !state.isCalibrated) return;

      // Calculate current metrics
      const metrics = calculateReadingMetrics();
      
      // Send to backend for difficulty calculation
      try {
        const response = await chrome.runtime.sendMessage({
          type: 'GET_DIFFICULTY_SCORE',
          userId: state.userId,
          gazeData: state.gazeData,
          textContent: document.body.textContent.substring(0, 5000),
        });

        if (response && response.difficultyScore !== undefined) {
          state.difficultyScore = response.difficultyScore;

          // Keep the session history (used by stats, dashboard and improvement)
          state.difficultyScores.push(Math.round(response.difficultyScore));
          if (state.difficultyScores.length > 500) state.difficultyScores.shift();

          publishLiveStats(metrics, response.difficultyScore);

          // Remember words the user struggled with for AI practice drills
          recordDifficultWord(state.currentWord, state.difficultyScore);
          
          // Check if intervention is needed
          if (state.difficultyScore > CONFIG.DIFFICULTY_INTERVENTION) {
            triggerIntervention();
          } else if (state.difficultyScore > CONFIG.DIFFICULTY_CONFUSION) {
            highlightDifficultText();
          } else if (state.difficultyScore > CONFIG.DIFFICULTY_HIGH) {
            showSubtleIndicator();
          }
        }
      } catch (error) {
        console.error('Difficulty calculation failed:', error);
      }
    }, CONFIG.TRACKING_INTERVAL);
  }

  // Calculate reading metrics
  function calculateReadingMetrics() {
    const now = Date.now();
    const recentFixations = state.fixationHistory.filter(f => 
      now - f.timestamp < 10000 // Last 10 seconds
    );

    // Fixation duration
    const avgFixationDuration = recentFixations.length > 0
      ? recentFixations.reduce((sum, f) => sum + f.duration, 0) / recentFixations.length
      : 0;

    // Regression rate (backward saccades)
    let regressionCount = 0;
    for (let i = 1; i < recentFixations.length; i++) {
      if (recentFixations[i].x < recentFixations[i-1].x) {
        regressionCount++;
      }
    }
    const regressionRate = regressionCount / Math.max(recentFixations.length, 1);

    // Reading speed (WPM)
    const elapsedMinutes = state.readingStartTime
      ? (now - state.readingStartTime) / 60000
      : 0;
    const wpm = state.wordsRead / Math.max(elapsedMinutes, 0.1);

    return {
      avgFixationDuration,
      regressionRate,
      wpm,
      fixationCount: recentFixations.length,
      regressionCount,
      wordsRead: state.wordsRead,
    };
  }

  // Trigger AI intervention
  async function triggerIntervention() {
    if (state.assistanceVisible) return;

    const sentence = getCurrentSentence();
    if (!sentence) return;

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'GET_AI_ASSISTANCE',
        userId: state.userId,
        difficultyScore: state.difficultyScore,
        sentence: sentence,
        gazeMetrics: calculateReadingMetrics(),
      });

      if (response && response.assistance) {
        showAssistance(response.assistance);
      }
    } catch (error) {
      console.error('AI assistance failed:', error);
    }
  }

  // Get current sentence
  function getCurrentSentence() {
    if (!state.currentWord) return null;

    const selection = window.getSelection();
    if (selection.rangeCount === 0) return null;

    const range = selection.getRangeAt(0);
    let node = range.startContainer;

    // Find the parent element
    while (node && node.nodeType !== Node.ELEMENT_NODE) {
      node = node.parentNode;
    }

    if (node && node.textContent) {
      // Get the full text content
      const text = node.textContent;
      const wordIndex = text.indexOf(state.currentWord);
      
      if (wordIndex !== -1) {
        // Find sentence boundaries
        const before = text.substring(0, wordIndex);
        const after = text.substring(wordIndex);
        
        const sentenceStart = before.lastIndexOf('.') + 1;
        const sentenceEnd = after.indexOf('.') + 1;
        
        if (sentenceEnd > 0) {
          return text.substring(sentenceStart, wordIndex + sentenceEnd).trim();
        }
      }
    }

    return null;
  }

  // Show assistance overlay
  function showAssistance(data) {
    const overlay = document.getElementById('gaze-context-overlay');
    if (!overlay) return;

    const content = overlay.querySelector('.gaze-context-content');
    content.innerHTML = `
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Difficulty Level</div>
        <div class="gaze-context-difficulty-indicator ${getDifficultyClass(state.difficultyScore)}">
          ${getDifficultyLabel(state.difficultyScore)}
        </div>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Simplified Version</div>
        <p>${data.simplification || 'No simplification available.'}</p>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Key Terms</div>
        <p>${formatTerms(data.terms) || 'No complex terms detected.'}</p>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Context Clue</div>
        <p>${data.contextClue || 'No context clue available.'}</p>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Visual Aid</div>
        <div class="gaze-context-visual">${data.visualSuggestion || 'No visual aid available.'}</div>
      </div>
    `;

    overlay.classList.remove('gaze-context-hidden');
    state.assistanceVisible = true;
  }

  // Hide assistance overlay
  function hideAssistance() {
    const overlay = document.getElementById('gaze-context-overlay');
    if (overlay) {
      overlay.classList.add('gaze-context-hidden');
      state.assistanceVisible = false;
    }
  }

  // Highlight difficult text
  function highlightDifficultText() {
    // Remove existing highlights
    document.querySelectorAll('.gaze-context-highlight').forEach(el => {
      el.classList.remove('gaze-context-highlight');
    });

    // Find and highlight current sentence
    const sentence = getCurrentSentence();
    if (sentence) {
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
        null,
        false
      );

      let node;
      while (node = walker.nextNode()) {
        if (node.textContent.includes(sentence.substring(0, 20))) {
          const range = document.createRange();
          range.selectNodeContents(node);
          
          const text = node.textContent;
          const start = text.indexOf(sentence.substring(0, 20));
          if (start !== -1) {
            range.setStart(node, start);
            range.setEnd(node, start + sentence.length);
            
            const span = document.createElement('span');
            span.className = 'gaze-context-highlight';
            range.surroundContents(span);
          }
          break;
        }
      }
    }
  }

  // Show subtle indicator
  function showSubtleIndicator() {
    // Create a subtle indicator in the corner
    let indicator = document.getElementById('gaze-context-indicator');
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.id = 'gaze-context-indicator';
      indicator.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
        color: white;
        padding: 8px 16px;
        border-radius: 20px;
        font-size: 12px;
        font-family: sans-serif;
        z-index: 999998;
        opacity: 0.8;
        transition: opacity 0.3s;
      `;
      document.body.appendChild(indicator);
    }

    indicator.textContent = `Reading: ${Math.round(state.difficultyScore)}% difficulty`;
    indicator.style.opacity = '0.8';
  }

  // ===== Adaptive reading mode (dyslexia-friendly) =====
  const READING_STYLE_ID = 'gaze-context-reading-style';
  const READING_FONT_PREFIX = 'gaze-context-font-';
  const READING_TEXT_SELECTOR = 'p, li, td, th, dd, dt, blockquote, figcaption, summary, label, cite';
  const READING_HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
  const MAX_SURFACE_ELEMENTS = 8000;
  
  // Remote reading fonts (loaded on demand when selected)
  const READING_FONTS = {
    'OpenDyslexic': 'https://fonts.cdnfonts.com/css/opendyslexic',
    'Atkinson Hyperlegible': 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap',
    'Lexend': 'https://fonts.googleapis.com/css2?family=Lexend:wght@300..700&display=swap',
  };
  
  let readingModeOn = false;
  let readingSettings = null;
  let originalBackgrounds = null; // Map<element, previous inline background>
  let surfaceObserver = null;
  let surfaceTimer = null;
  
  // Apply reading settings from storage (respects the reading-mode master toggle)
  function applyReadingSettings(settings) {
    if (!settings || settings.readingMode === false || Object.keys(settings).length === 0) {
      restoreReadingMode();
      return;
    }
    applyReadingMode(settings);
  }
  
  // Load stored reading settings and apply them to this page
  function applyStoredReadingMode() {
    try {
      chrome.storage.local.get(['settings', 'userState'], (result) => {
        const saved = result.settings ||
          (result.userState && result.userState.settings) || null;
        if (saved) applyReadingSettings(saved);
      });
    } catch (e) {
      console.warn('Gaze-to-Context: could not load reading settings', e);
    }
  }
  
  // Load a remote reading font (OpenDyslexic, Atkinson Hyperlegible, ...)
  function ensureReadingFont(family) {
    const url = READING_FONTS[family];
    if (!url || !document.head) return;
    const id = READING_FONT_PREFIX + family.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = url;
    document.head.appendChild(link);
  }
  
  // Escape a font name for use inside a CSS string
  function quoteFont(name) {
    return "'" + String(name).replace(/[\\']/g, '') + "'";
  }
  
  // Is a hex color dark enough that we should flip text to a light color?
  function isDarkColor(hex) {
    if (typeof hex !== 'string') return false;
    let value = hex.replace('#', '');
    if (value.length === 3) value = value.split('').map(c => c + c).join('');
    if (value.length !== 6) return false;
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
  }
  
  // Is this element part of our own overlay UI (never restyle it)?
  function isReadingModeUI(el) {
    return !!(el && el.closest &&
      el.closest('#gaze-context-overlay, [id^="gaze-context"], [class*="gaze-context"]'));
  }
  
  // Apply adaptive reading styles (font, spacing, colors) to the page
  function applyReadingMode(settings) {
    readingModeOn = true;
    readingSettings = settings;
    ensureReadingFont(settings.fontFamily);
    
    const fontSize = parseFloat(settings.fontSize);
    const lineSpacing = parseFloat(settings.lineSpacing);
    const wordSpacing = parseFloat(settings.wordSpacing);
    const letterSpacing = parseFloat(settings.letterSpacing);
    
    // Shared typography rules (!important so site CSS can't override them)
    const rules = [];
    if (settings.fontFamily) rules.push(`font-family: ${quoteFont(settings.fontFamily)};`);
    if (!isNaN(fontSize)) rules.push(`font-size: ${fontSize}px;`);
    if (!isNaN(lineSpacing)) rules.push(`line-height: ${lineSpacing};`);
    if (!isNaN(wordSpacing)) rules.push(`word-spacing: ${wordSpacing}px;`);
    if (!isNaN(letterSpacing)) rules.push(`letter-spacing: ${letterSpacing}px;`);
    const typography = rules.map(r => r.replace(/;$/, '') + ' !important;').join(' ');
    
    let css = '';
    if (settings.backgroundColor) {
      css += `html, body { background-color: ${settings.backgroundColor} !important; }\n`;
    }
    // Dark backgrounds automatically get light text unless the user picked a color
    const textColor = settings.textColor ||
      (isDarkColor(settings.backgroundColor) ? '#f5f5f5' : null);
    if (textColor) {
      css += `html, body { color: ${textColor} !important; }\n`;
    }
    if (typography) {
      css += `html, body { ${typography} }\n`;
      // Apply to reading text so the settings work even when sites set their own sizes...
      css += `body :is(${READING_TEXT_SELECTOR}) { ${typography} }\n`;
      // ...but headings keep their own size, only the typeface/spacing is unified
      const headingRules = rules.filter(r => !r.startsWith('font-size:'))
        .map(r => r.replace(/;$/, '') + ' !important;').join(' ');
      if (headingRules) css += `body :is(${READING_HEADING_SELECTOR}) { ${headingRules} }\n`;
    }
    
    let style = document.getElementById(READING_STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = READING_STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = css;
    
    // Recolor plain white surfaces so the whole page follows the chosen background
    recolorWhiteSurfaces(settings.backgroundColor);
    startSurfaceObserver();
  }
  
  // Restore the page to its original appearance
  function restoreReadingMode() {
    readingModeOn = false;
    readingSettings = null;
    const style = document.getElementById(READING_STYLE_ID);
    if (style) style.remove();
    restoreWhiteSurfaces();
    stopSurfaceObserver();
  }
  
  // Recolor white/near-white element backgrounds (cards, panels, articles)
  function recolorWhiteSurfaces(color) {
    restoreWhiteSurfaces();
    if (!color || !document.body) return;
    
    originalBackgrounds = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    let el = walker.currentNode;
    let scanned = 0;
    
    while (el && scanned < MAX_SURFACE_ELEMENTS) {
      const current = el;
      el = walker.nextNode();
      scanned++;
      
      if (current === document.body || isReadingModeUI(current)) continue;
      
      const cs = window.getComputedStyle(current);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      
      const match = cs.backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!match) continue;
      const alpha = match[4] === undefined ? 1 : parseFloat(match[4]);
      if (alpha < 0.9) continue;
      
      // Only touch explicitly white/near-white surfaces, leave brand colors alone
      const r = +match[1], g = +match[2], b = +match[3];
      if (r < 245 || g < 245 || b < 245) continue;
      
      originalBackgrounds.set(current, current.style.backgroundColor || '');
      current.style.backgroundColor = color;
    }
  }
  
  // Put back every background we changed
  function restoreWhiteSurfaces() {
    if (!originalBackgrounds) return;
    originalBackgrounds.forEach((value, element) => {
      element.style.backgroundColor = value;
    });
    originalBackgrounds = null;
  }
  
  // Keep recoloring surfaces added by dynamic pages (debounced)
  function startSurfaceObserver() {
    if (surfaceObserver || !document.body) return;
    surfaceObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const target = mutation.target;
        if (target && target.nodeType === 1 && isReadingModeUI(target)) continue;
        scheduleSurfaceRefresh();
        return;
      }
    });
    surfaceObserver.observe(document.body, { childList: true, subtree: true });
  }
  
  function stopSurfaceObserver() {
    if (surfaceObserver) {
      surfaceObserver.disconnect();
      surfaceObserver = null;
    }
    clearTimeout(surfaceTimer);
    surfaceTimer = null;
  }
  
  function scheduleSurfaceRefresh() {
    clearTimeout(surfaceTimer);
    surfaceTimer = setTimeout(() => {
      if (readingModeOn && readingSettings) {
        recolorWhiteSurfaces(readingSettings.backgroundColor);
      }
    }, 400);
  }

  // Helper functions
  function getDifficultyClass(score) {
    if (score < 40) return 'gaze-context-difficulty-low';
    if (score < 70) return 'gaze-context-difficulty-medium';
    return 'gaze-context-difficulty-high';
  }

  function getDifficultyLabel(score) {
    if (score < 40) return 'Low Difficulty';
    if (score < 70) return 'Moderate Difficulty';
    return 'High Difficulty';
  }

  function formatTerms(terms) {
    if (!terms || terms.length === 0) return null;
    return terms.map(t => `<span class="gaze-context-term">${t.word}</span>: ${t.definition}`).join('<br>');
  }

  // Stop tracking
  function stopTracking() {
    state.isTracking = false;

    if (monitorInterval) {
      clearInterval(monitorInterval);
      monitorInterval = null;
    }

    if (window.webgazer) {
      window.webgazer.end();
    }

    // Save session data with real, numeric metrics
    const metrics = calculateReadingMetrics();
    const difficultyScores = state.difficultyScores.slice();
    const avgDifficulty = difficultyScores.length
      ? Math.round(difficultyScores.reduce((sum, s) => sum + s, 0) / difficultyScores.length)
      : 0;
    const durationSeconds = state.readingStartTime
      ? Math.max(1, Math.round((Date.now() - state.readingStartTime) / 1000))
      : 0;

    const payload = {
      type: 'SAVE_READING_DATA',
      userId: state.userId,
      readingData: {
        startTime: state.readingStartTime
          ? new Date(state.readingStartTime).toISOString()
          : new Date().toISOString(),
        endTime: new Date().toISOString(),
        wordsRead: state.wordsRead,
        wpm: Math.round(metrics.wpm || 0),
        avgDifficulty,
        difficultyScores,
        fixations: state.fixationHistory,
        duration: durationSeconds,
        mode: 'web',
      },
    };

    state.difficultyScores = [];

    try {
      const sent = chrome.runtime.sendMessage(payload);
      if (sent && typeof sent.catch === 'function') sent.catch(() => {});
    } catch (e) { /* service worker unavailable */ }
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
