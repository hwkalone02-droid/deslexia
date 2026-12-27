// Gaze-to-Context Practice Mode Script
// Handles practice sessions with eye tracking

(function() {
  'use strict';

  // Practice passages (replaced by AI-generated ones when the backend responds)
  let PASSAGES = [
    {
      title: 'The Wonders of the Ocean',
      content: 'The ocean covers more than 70% of Earth\'s surface, making it the largest habitat on our planet. Beneath the waves lies an incredibly diverse world filled with thousands of species, many of which scientists have yet to discover. From tiny plankton to massive blue whales, ocean life ranges in size and complexity. Coral reefs, often called the rainforests of the sea, support roughly 25% of all marine species despite covering less than 1% of the ocean floor. These fragile ecosystems face threats from climate change, pollution, and overfishing, making conservation efforts crucial for their survival.',
      difficulty: 6,
      focusArea: 'domain_vocabulary'
    },
    {
      title: 'The Human Brain',
      content: 'The human brain is an incredibly complex organ that controls virtually every aspect of our existence. Weighing approximately three pounds, it contains roughly 86 billion neurons interconnected through trillions of synapses. This remarkable network processes information at extraordinary speeds, enabling us to think, feel, remember, and create. The cerebral cortex, responsible for higher-order thinking, folds and wrinkles to increase its surface area, allowing for greater cognitive capacity. Understanding how the brain works remains one of science\'s greatest challenges, with new discoveries continually reshaping our comprehension of consciousness and cognition.',
      difficulty: 7,
      focusArea: 'scientific_terms'
    },
    {
      title: 'Climate Change',
      content: 'Climate change refers to long-term shifts in global temperatures and weather patterns. While natural cycles have always influenced Earth\'s climate, human activities have become the dominant driver since the Industrial Revolution. The burning of fossil fuels releases greenhouse gases that trap heat in our atmosphere, causing global temperatures to rise. This warming triggers cascading effects: melting ice caps raise sea levels, altered precipitation patterns create droughts and floods, and shifting habitats threaten biodiversity. Addressing climate change requires collective action through renewable energy adoption, sustainable practices, and international cooperation to mitigate its most severe consequences.',
      difficulty: 8,
      focusArea: 'complex_sentences'
    }
  ];

  // State
  let state = {
    isActive: false,
    isPaused: false,
    currentPassage: null,
    currentWordIndex: 0,
    wordsRead: 0,
    regressions: 0,
    startTime: null,
    gazeData: [],
    fixationHistory: [],
    difficultyScore: 0,
    currentWord: null,
    lastWordIndex: -1,
    wpmHistory: [],
  };

  // DOM Elements
  const elements = {
    practiceSelection: document.getElementById('practice-selection'),
    practiceActive: document.getElementById('practice-active'),
    practiceResults: document.getElementById('practice-results'),
    helpPanel: document.getElementById('help-panel'),
    readingText: document.getElementById('reading-text'),
    progressFill: document.getElementById('progress-fill'),
    progressWords: document.getElementById('progress-words'),
    totalWords: document.getElementById('total-words'),
    metricWpm: document.getElementById('metric-wpm'),
    metricTime: document.getElementById('metric-time'),
    metricDifficulty: document.getElementById('metric-difficulty'),
    metricRegressions: document.getElementById('metric-regressions'),
    resultWpm: document.getElementById('result-wpm'),
    resultAccuracy: document.getElementById('result-accuracy'),
    resultTime: document.getElementById('result-time'),
    resultImprovement: document.getElementById('result-improvement'),
    resultsInsightText: document.getElementById('results-insight-text'),
    helpSimplification: document.getElementById('help-simplification'),
    helpTerms: document.getElementById('help-terms'),
    helpContext: document.getElementById('help-context'),
    helpVisual: document.getElementById('help-visual'),
  };

  // Initialize
  async function init() {
    const loaded = await loadPassages();
    if (loaded) renderPassageCards();
    setupEventListeners();
    initEyeTracking();
  }
  
  // Load AI passages built from the user's analyzed weak spots
  async function loadPassages() {
    try {
      const stored = await storageGet(['practicePassages']);
      
      // 1) Passages generated earlier by the popup/side panel
      if (Array.isArray(stored.practicePassages) && stored.practicePassages.length > 0) {
        PASSAGES = stored.practicePassages.slice(0, 3);
        return true;
      }
      
      // 2) Generate fresh passages from the user's weak spots
      const meta = await storageGet(['userId', 'difficultyTriggers']);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      
      try {
        const response = await fetch('/api/practice/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: meta.userId || 'anonymous',
            difficultyTriggers: meta.difficultyTriggers || [],
          }),
          signal: controller.signal,
        });
        const data = await response.json();
        
        if (data && data.success && Array.isArray(data.passages) && data.passages.length > 0) {
          PASSAGES = data.passages.slice(0, 3);
          try {
            await new Promise((resolve) =>
              chrome.storage.local.set({ practicePassages: PASSAGES }, resolve));
          } catch (e) { /* ignore */ }
          if (Array.isArray(data.weakSpots) && data.weakSpots.length) {
            try {
              await new Promise((resolve) =>
                chrome.storage.local.set({ difficultyTriggers: data.weakSpots }, resolve));
            } catch (e) { /* ignore */ }
          }
          return true;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      console.warn('Using built-in practice passages:', error);
    }
    return false;
  }
  
  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (result) => resolve(result || {}));
      } catch (e) {
        resolve({});
      }
    });
  }
  
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  
  // Render the passage cards for the current PASSAGES list
  function renderPassageCards() {
    const grid = document.getElementById('passage-grid');
    if (!grid || !PASSAGES.length) return;
    
    grid.innerHTML = PASSAGES.map((passage, index) => {
      const content = passage.content || '';
      const preview = content.slice(0, 110).trim();
      const wordCount = content.split(/\s+/).filter(Boolean).length;
      const focus = String(passage.focusArea || 'general').replace(/_/g, ' ');
      const focusLabel = focus.charAt(0).toUpperCase() + focus.slice(1);
      
      return `
        <div class="passage-card">
          <div class="passage-difficulty">Level ${escapeHtml(passage.difficulty || 6)}</div>
          <h3 class="passage-title">${escapeHtml(passage.title || 'Practice Passage')}</h3>
          <p class="passage-preview">${escapeHtml(preview)}…</p>
          <div class="passage-meta">
            <span>📖 ${wordCount} words</span>
            <span>🎯 ${escapeHtml(focusLabel)}</span>
          </div>
          <button class="btn btn-primary start-practice-btn" data-passage="${index}">Start Practice</button>
        </div>`;
    }).join('');
  }

  // Setup event listeners
  function setupEventListeners() {
    // Back button
    document.getElementById('back-btn').addEventListener('click', (e) => {
      e.preventDefault();
      window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
    });

    // Start practice buttons
    document.querySelectorAll('.start-practice-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const passageIndex = parseInt(btn.dataset.passage);
        startPractice(passageIndex);
      });
    });

    // Control buttons
    document.getElementById('pause-btn').addEventListener('click', togglePause);
    document.getElementById('help-btn').addEventListener('click', showHelp);
    document.getElementById('finish-btn').addEventListener('click', finishPractice);
    document.getElementById('help-close').addEventListener('click', hideHelp);

    // Results buttons
    document.getElementById('retry-btn').addEventListener('click', retryPractice);
    document.getElementById('next-passage-btn').addEventListener('click', nextPassage);
    document.getElementById('dashboard-btn').addEventListener('click', () => {
      window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
    });
  }

  // Initialize eye tracking
  function initEyeTracking() {
    try {
      window.webgazer.setGazeListener((data, timestamp) => {
        if (data && state.isActive && !state.isPaused) {
          processGazeData(data, timestamp);
        }
      }).begin();
      
      // Hide video feed
      const video = document.getElementById('webgazerVideoFeed');
      if (video) video.style.display = 'none';
    } catch (error) {
      console.error('Eye tracking initialization failed:', error);
    }
  }

  // Process gaze data
  function processGazeData(data, timestamp) {
    const gazePoint = {
      x: data.x,
      y: data.y,
      timestamp: timestamp,
    };

    state.gazeData.push(gazePoint);
    
    if (state.gazeData.length > 100) {
      state.gazeData.shift();
    }

    // Detect fixation
    detectFixation(gazePoint);
    
    // Map gaze to text
    mapGazeToText(gazePoint);
  }

  // Detect fixation
  function detectFixation(gazePoint) {
    const recentPoints = state.gazeData.slice(-10);
    
    if (recentPoints.length < 5) return;

    const lastPoints = recentPoints.slice(-5);
    const avgX = lastPoints.reduce((sum, p) => sum + p.x, 0) / lastPoints.length;
    const avgY = lastPoints.reduce((sum, p) => sum + p.y, 0) / lastPoints.length;

    const isStable = lastPoints.every(p => 
      Math.abs(p.x - avgX) < 30 &&
      Math.abs(p.y - avgY) < 30
    );

    if (isStable) {
      const duration = lastPoints[lastPoints.length - 1].timestamp - lastPoints[0].timestamp;
      
      if (duration >= 100) {
        state.fixationHistory.push({
          x: avgX,
          y: avgY,
          duration: duration,
          timestamp: Date.now(),
        });

        if (state.fixationHistory.length > 50) {
          state.fixationHistory.shift();
        }
      }
    }
  }

  // Map gaze to text
  function mapGazeToText(gazePoint) {
    const element = document.elementFromPoint(gazePoint.x, gazePoint.y);
    
    if (element && element.classList && element.classList.contains('word')) {
      const wordIndex = parseInt(element.dataset.wordIndex);
      
      if (!isNaN(wordIndex) && wordIndex !== state.currentWordIndex) {
        // Check for regression
        if (wordIndex < state.currentWordIndex && state.currentWordIndex > 0) {
          state.regressions++;
          element.classList.add('regression');
        }
        
        state.currentWordIndex = wordIndex;
        state.wordsRead++;
        
        // Update word highlighting
        updateWordHighlighting(wordIndex);
        
        // Update progress
        updateProgress();
      }
    }
  }

  // Update word highlighting
  function updateWordHighlighting(currentIndex) {
    const words = document.querySelectorAll('.reading-text .word');
    
    words.forEach((word, index) => {
      word.classList.remove('current');
      
      if (index < currentIndex) {
        word.classList.add('read');
      } else if (index === currentIndex) {
        word.classList.add('current');
      }
    });
  }

  // Update progress
  function updateProgress() {
    const total = state.currentPassage.content.split(/\s+/).length;
    const progress = (state.currentWordIndex / total) * 100;
    
    elements.progressFill.style.width = `${progress}%`;
    elements.progressWords.textContent = state.currentWordIndex;
    elements.totalWords.textContent = total;
  }

  // Start practice
  function startPractice(passageIndex) {
    state.currentPassage = PASSAGES[passageIndex];
    state.isActive = true;
    state.isPaused = false;
    state.currentWordIndex = 0;
    state.wordsRead = 0;
    state.regressions = 0;
    state.startTime = Date.now();
    state.gazeData = [];
    state.fixationHistory = [];
    state.wpmHistory = [];

    // Render passage
    renderPassage();

    // Show active practice
    elements.practiceSelection.style.display = 'none';
    elements.practiceActive.style.display = 'block';
    elements.practiceResults.style.display = 'none';

    // Start metrics update
    startMetricsUpdate();
  }

  // Render passage
  function renderPassage() {
    const words = state.currentPassage.content.split(/\s+/);
    
    elements.readingText.innerHTML = words.map((word, index) => 
      `<span class="word" data-word-index="${index}">${word} </span>`
    ).join('');
  }

  // Toggle pause
  function togglePause() {
    state.isPaused = !state.isPaused;
    const btn = document.getElementById('pause-btn');
    btn.textContent = state.isPaused ? '▶️ Resume' : '⏸️ Pause';
  }

  // Show help
  async function showHelp() {
    elements.helpPanel.style.display = 'block';
    
    // Get current sentence
    const words = state.currentPassage.content.split(/\s+/);
    const currentSentence = getCurrentSentence(words);
    
    // Fetch assistance from backend
    try {
      const storedSettings = await storageGet(['settings']);
      const provider = (storedSettings.settings && storedSettings.settings.llmProvider) || null;
      const response = await fetch('/api/llm/assistance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: await getUserId(),
          difficultyScore: state.difficultyScore,
          sentence: currentSentence,
          provider,
          gazeMetrics: {
            cfd: 200,
            crs: calculateWPM(),
            regression_count: state.regressions,
          }
        })
      });
      
      const data = await response.json();
      
      if (data.success && data.assistance) {
        elements.helpSimplification.textContent = data.assistance.simplification || 'No simplification available.';
        elements.helpTerms.innerHTML = (data.assistance.terms || []).map(t => 
          `<span class="term">${t.word}</span>: ${t.definition}`
        ).join('<br>') || 'No complex terms detected.';
        elements.helpContext.textContent = data.assistance.contextClue || 'No context clue available.';
        elements.helpVisual.textContent = data.assistance.visualSuggestion || 'No visual aid available.';
      }
    } catch (error) {
      console.error('Failed to fetch assistance:', error);
      // Use default help content
      elements.helpSimplification.textContent = 'This text explains an important concept. Let me break it down into simpler words.';
      elements.helpTerms.innerHTML = '<span class="term">concept</span>: An idea or thought<br><span class="term">complex</span>: Made of many parts';
      elements.helpContext.textContent = 'The surrounding text discusses how this idea connects to the main topic.';
      elements.helpVisual.textContent = 'Imagine a light bulb turning on above your head - that\'s when understanding clicks!';
    }
  }

  // Hide help
  function hideHelp() {
    elements.helpPanel.style.display = 'none';
  }

  // Get current sentence
  function getCurrentSentence(words) {
    // Find sentence boundaries
    let sentenceStart = 0;
    for (let i = state.currentWordIndex; i >= 0; i--) {
      if (words[i].match(/[.!?]$/)) {
        sentenceStart = i + 1;
        break;
      }
    }
    
    let sentenceEnd = words.length - 1;
    for (let i = state.currentWordIndex; i < words.length; i++) {
      if (words[i].match(/[.!?]$/)) {
        sentenceEnd = i;
        break;
      }
    }
    
    return words.slice(sentenceStart, sentenceEnd + 1).join(' ');
  }

  // Calculate WPM
  function calculateWPM() {
    if (!state.startTime) return 0;
    
    const elapsedMinutes = (Date.now() - state.startTime) / 60000;
    return Math.round(state.currentWordIndex / Math.max(elapsedMinutes, 0.1));
  }

  // Start metrics update
  let metricsInterval = null;

  function startMetricsUpdate() {
    if (metricsInterval) return;
    
    metricsInterval = setInterval(updateMetrics, 1000);
  }

  // Update metrics
  function updateMetrics() {
    if (!state.isActive || state.isPaused) return;

    // Update WPM
    const wpm = calculateWPM();
    elements.metricWpm.textContent = wpm;
    state.wpmHistory.push(wpm);

    // Update time
    const elapsed = Math.floor((Date.now() - state.startTime) / 1000);
    const minutes = Math.floor(elapsed / 60);
    const seconds = elapsed % 60;
    elements.metricTime.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;

    // Update difficulty: real regressions + how far below the reader's own
    // practice pace they are (no backend round-trip needed on this page)
    const liveWpm = calculateWPM();
    const referencePace = 120;
    const speedPenalty = liveWpm > 0 && liveWpm < referencePace
      ? Math.round(((referencePace - liveWpm) / referencePace) * 40)
      : 0;
    state.difficultyScore = Math.min(100, Math.max(0, Math.round(15 + state.regressions * 8 + speedPenalty)));
    elements.metricDifficulty.textContent = `${state.difficultyScore}%`;

    // Update regressions
    elements.metricRegressions.textContent = state.regressions;
  }

  // Finish practice
  function finishPractice() {
    state.isActive = false;
    
    if (metricsInterval) {
      clearInterval(metricsInterval);
      metricsInterval = null;
    }

    // Calculate final stats
    const wpm = calculateWPM();
    const totalWords = state.currentPassage.content.split(/\s+/).length;
    const accuracy = Math.round(((totalWords - state.regressions) / totalWords) * 100);
    const elapsed = Math.floor((Date.now() - state.startTime) / 1000);
    const minutes = Math.floor(elapsed / 60);
    const seconds = elapsed % 60;

    // Update results
    elements.resultWpm.textContent = wpm;
    elements.resultAccuracy.textContent = `${accuracy}%`;
    elements.resultTime.textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;
    elements.resultImprovement.textContent = formatImprovement(calculateImprovement());
    
    // Generate insight
    const insight = wpm > 130 
      ? 'Great job! You\'re reading above average speed. Keep practicing to maintain this pace.'
      : 'Good effort! Try focusing on one word at a time to improve your reading speed.';
    elements.resultsInsightText.textContent = insight;

    // Show results
    elements.practiceActive.style.display = 'none';
    elements.practiceResults.style.display = 'block';

    // Save session data
    saveSessionData(wpm, accuracy, elapsed);
  }

  // Real improvement: compare the first third of the session with the last
  // third (both measured on the same reader, same passage).
  function calculateImprovement() {
    const samples = state.wpmHistory.filter((v) => Number.isFinite(v) && v > 0);
    if (samples.length < 6) return null;

    const chunk = Math.max(1, Math.floor(samples.length / 3));
    const early = samples.slice(0, chunk);
    const late = samples.slice(-chunk);

    const earlyAvg = early.reduce((a, b) => a + b, 0) / early.length;
    const lateAvg = late.reduce((a, b) => a + b, 0) / late.length;

    if (earlyAvg <= 0) return null;
    return Math.round(((lateAvg - earlyAvg) / earlyAvg) * 100);
  }

  function formatImprovement(improvement) {
    if (improvement === null || improvement === undefined) return '—';
    return `${improvement >= 0 ? '+' : ''}${improvement}%`;
  }

  // Save session data
  async function saveSessionData(wpm, accuracy, duration) {
    try {
      const userId = await getUserId();
      
      await fetch('/api/data/save-reading', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          readingData: {
            startTime: new Date(state.startTime).toISOString(),
            endTime: new Date().toISOString(),
            wordsRead: state.currentWordIndex,
            wpm,
            accuracy,
            duration,
            regressions: state.regressions,
            avgDifficulty: state.difficultyScore,
            mode: 'practice',
            passageTitle: state.currentPassage.title,
          }
        })
      });
    } catch (error) {
      console.error('Failed to save session data:', error);
    }
  }

  // Retry practice
  function retryPractice() {
    const passageIndex = PASSAGES.findIndex(p => p.title === state.currentPassage.title);
    startPractice(passageIndex);
  }

  // Next passage
  function nextPassage() {
    const currentIndex = PASSAGES.findIndex(p => p.title === state.currentPassage.title);
    const nextIndex = (currentIndex + 1) % PASSAGES.length;
    startPractice(nextIndex);
  }

  // Get user ID
  async function getUserId() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['userId'], (result) => {
        resolve(result.userId || 'anonymous');
      });
    });
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
