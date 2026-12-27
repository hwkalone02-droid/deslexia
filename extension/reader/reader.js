/**
 * Gaze-to-Context Live Reader
 * Implements the full 4-stage pipeline inside the browser:
 *  1. 60fps Gaze Tracking (WebGazer.js webcam + Pointer Gaze fallback)
 *     smoothed through a 4-state Kalman Filter [x, y, vx, vy]
 *  2. Interactive 9-point Calibration -> PBFD / PBR / PBRS personal baseline
 *  3. Real-time Difficulty Detection every 2 seconds via /api/algorithm/difficulty
 *  4. Tiered Interventions: subtle indicator (60+), highlighting (75+),
 *     and non-intrusive AI Assistance overlay (90+) via /api/llm/assistance
 */
(function () {
  'use strict';

  const PASSAGES = [
    {
      title: 'The Wonders of the Ocean',
      paragraphs: [
        "The ocean covers more than 70% of Earth's surface, making it the largest habitat on our planet. Beneath the waves lies an extraordinarily diverse world filled with thousands of species, many of which scientists have yet to discover. From microscopic plankton to massive blue whales, ocean life ranges dramatically in size and complexity.",
        'Coral reefs, often called the rainforests of the sea, support roughly 25% of all marine species despite covering less than 1% of the ocean floor. These fragile ecosystems rely on delicate temperature balances and clean water to survive and thrive.',
        'Today, conservation efforts play a crucial role in protecting marine biodiversity from pollution, warming waters, and overfishing. Understanding how ocean currents shape global weather helps communities make smarter, more sustainable choices for the future.',
      ],
    },
    {
      title: 'How Your Brain Builds Reading Speed',
      paragraphs: [
        'The human brain is an astonishingly adaptable organ that reshapes itself every time you practice a new skill. Scientists call this remarkable ability neuroplasticity. When you read unfamiliar or lengthy words, your brain builds stronger pathways connecting visual letter patterns with their sounds and meanings.',
        'During reading, your eyes do not glide smoothly across a line of text. Instead, they make quick hops called saccades and brief stops called fixations. Comprehension happens during those short pauses, which typically last around 200 to 250 milliseconds for comfortable text.',
        'Nevertheless, when a sentence contains complicated grammar or rare vocabulary, readers pause longer and occasionally jump backward to re-read. Regular, distraction-free practice gradually reduces unnecessary regressions and improves both confidence and concentration.',
      ],
    },
    {
      title: 'Cities Powered by Sun and Wind',
      paragraphs: [
        'Although fossil fuels powered rapid industrial growth for over a century, modern cities are increasingly turning toward renewable energy. Solar panels mounted on rooftops capture sunlight and convert it into clean electricity without releasing smoke into the atmosphere.',
        'Meanwhile, coastal regions harness steady ocean breezes using tall wind turbines whose blades spin generators quietly overhead. Consequently, communities that combine solar arrays, wind farms, and smart battery storage can maintain reliable power even when the weather shifts unexpectedly.',
        'Furthermore, thoughtful urban design reduces energy demand before electricity is even produced. Shaded walkways, well-insulated buildings, and efficient public transit lower costs while keeping neighborhoods cooler, quieter, and healthier for everyone living there.',
      ],
    },
  ];

  const CALIBRATION_POINTS = [
    { x: 15, y: 18 }, { x: 50, y: 18 }, { x: 85, y: 18 },
    { x: 15, y: 50 }, { x: 50, y: 50 }, { x: 85, y: 50 },
    { x: 15, y: 82 }, { x: 50, y: 82 }, { x: 85, y: 82 },
  ];

  // Lightweight 2D Kalman Filter (position + velocity) running at 60fps
  class ClientKalmanFilter {
    constructor() {
      this.reset();
    }
    reset() {
      this.initialized = false;
      this.x = 0;
      this.y = 0;
      this.vx = 0;
      this.vy = 0;
      this.lastTs = null;
      this.alpha = 0.24; // position gain tuned for smooth 60fps pointer/webcam
      this.beta = 0.06;  // velocity gain
    }
    filter(rawX, rawY, ts) {
      if (!this.initialized) {
        this.x = rawX;
        this.y = rawY;
        this.vx = 0;
        this.vy = 0;
        this.lastTs = ts;
        this.initialized = true;
        return { x: rawX, y: rawY, timestamp: ts };
      }
      const dt = Math.max(0.004, Math.min(0.1, (ts - this.lastTs) / 1000));
      this.lastTs = ts;
      const predX = this.x + this.vx * dt;
      const predY = this.y + this.vy * dt;
      const resX = rawX - predX;
      const resY = rawY - predY;
      this.x = predX + this.alpha * resX;
      this.y = predY + this.alpha * resY;
      this.vx += (this.beta * resX) / dt;
      this.vy += (this.beta * resY) / dt;
      return { x: this.x, y: this.y, timestamp: ts };
    }
  }

  const kalman = new ClientKalmanFilter();

  const state = {
    userId: 'anonymous',
    settings: {},
    baseline: null,
    isTracking: false,
    gazeSource: 'webcam', // 'webcam' | 'pointer'
    eyeTrackerReady: false,
    showGazeDot: true,
    readingMode: true,
    autoAssist: true,
    highlightEnabled: true,
    currentPassageTitle: PASSAGES[0].title,
    currentText: '',
    currentSentence: '',
    currentSentenceEl: null,
    sessionStart: null,
    gazeBuffer: [],
    allDifficultyScores: [],
    wordsSeen: new Set(),
    totalWordsRead: 0,
    regressionCount: 0,
    lastGazeX: null,
    difficultyScore: 0,
    lastFixationMs: 200,
    lastInterventionAt: 0,
    lastSaved: false,
    pointerRaw: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    pointerActive: false,
    gazeRaw: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
    gazeActive: false,
    // Calibration state
    calibrating: false,
    calibIndex: 0,
    calibSamples: [],
    calibTimer: null,
    // Intervals
    sampleRaf: null,
    detectInterval: null,
    uiInterval: null,
  };

  const el = {};
  function cacheElements() {
    [
      'corner-indicator', 'corner-text', 'gaze-dot',
      'calibration-overlay', 'calibration-dot', 'calibration-instruction',
      'calibration-progress-fill', 'calibration-step', 'calibration-samples',
      'calibration-cancel-btn',
      'custom-text-modal', 'custom-modal-close', 'custom-modal-cancel',
      'custom-modal-apply', 'custom-title-input', 'custom-text-input',
      'passage-select', 'paste-text-btn', 'baseline-badge', 'toggle-panel-btn',
      'strip-difficulty', 'strip-difficulty-fill', 'strip-tier',
      'strip-fixation', 'strip-zscores',
      'reading-surface', 'article-title', 'article-body',
      'status-message', 'simulate-struggle-btn', 'finish-session-btn',
      'live-sidepanel', 'sp-status-dot', 'sp-tracking-label', 'sp-difficulty-val',
      'sp-start-btn', 'sp-stop-btn', 'sp-wpm', 'sp-words', 'sp-time', 'sp-regressions',
      'sp-pbfd', 'sp-pbr', 'sp-pbrs', 'sp-calibrate-btn',
      'source-pointer-btn', 'source-webcam-btn', 'sp-eye-status', 'sp-gaze-dot-toggle',
      'sp-reading-mode-toggle', 'sp-ai-assist-toggle', 'sp-highlight-toggle',
      'ai-overlay', 'ai-overlay-close', 'ai-overlay-content', 'reader-toast',
    ].forEach((id) => {
      el[id] = document.getElementById(id);
    });
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (res) => resolve(res || {}));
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

  async function init() {
    cacheElements();
    bindEvents();

    const stored = await storageGet(['userId', 'settings', 'userState']);
    state.userId = stored.userId || 'anonymous';
    state.settings = stored.settings || {};

    applySettingsToUI();
    renderPassage(PASSAGES[0]);
    await loadExistingBaseline();

    // Auto-launch calibration or tracking if requested via URL params
    const params = new URLSearchParams(window.location.search);
    if (params.get('calibrate') === '1') {
      setTimeout(() => startCalibration(), 250);
    } else if (params.get('autostart') === '1') {
      setTimeout(() => startTracking(), 250);
    }
  }

  function applySettingsToUI() {
    const s = state.settings;
    state.readingMode = s.readingMode !== false;
    state.autoAssist = s.autoAssist !== false && s.aiAssistance !== false;
    state.highlightEnabled = s.highlightText !== false && s.highlight !== false;

    el['sp-reading-mode-toggle'].checked = state.readingMode;
    el['sp-ai-assist-toggle'].checked = state.autoAssist;
    el['sp-highlight-toggle'].checked = state.highlightEnabled;

    const surface = el['reading-surface'];
    const body = el['article-body'];
    surface.classList.toggle('plain-mode', !state.readingMode);
    if (state.readingMode) {
      surface.style.backgroundColor = s.backgroundColor || '#f5f5dc';
      surface.style.color = s.textColor || '#333333';
      body.style.fontFamily = s.fontFamily || 'Georgia, serif';
      body.style.fontSize = `${s.fontSize || 19}px`;
      body.style.lineHeight = String(s.lineSpacing || 1.85);
      body.style.wordSpacing = `${s.wordSpacing ?? 2}px`;
      body.style.letterSpacing = `${s.letterSpacing ?? 0.2}px`;
    } else {
      surface.style.backgroundColor = '';
      surface.style.color = '';
      body.style.fontFamily = '';
      body.style.fontSize = '';
      body.style.lineHeight = '';
      body.style.wordSpacing = '';
      body.style.letterSpacing = '';
    }
  }

  async function loadExistingBaseline() {
    try {
      const resp = await fetch(`/api/calibration/get-baseline/${encodeURIComponent(state.userId)}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && data.baseline) {
          state.baseline = data.baseline;
          updateBaselineUI();
          return;
        }
      }
    } catch { /* ignore */ }
    updateBaselineUI();
  }

  function updateBaselineUI() {
    if (state.baseline) {
      el['baseline-badge'].textContent =
        `Baseline: ${Math.round(state.baseline.pbfd)}ms · ${Math.round(state.baseline.pbrs)} WPM`;
      el['baseline-badge'].classList.add('calibrated');
      el['sp-pbfd'].textContent = `${Math.round(state.baseline.pbfd)}ms`;
      el['sp-pbr'].textContent = `${(state.baseline.pbr * 100).toFixed(0)}%`;
      el['sp-pbrs'].textContent = `${Math.round(state.baseline.pbrs)}`;
    } else {
      el['baseline-badge'].textContent = 'Baseline: Not Calibrated';
      el['baseline-badge'].classList.remove('calibrated');
      el['sp-pbfd'].textContent = '—';
      el['sp-pbr'].textContent = '—';
      el['sp-pbrs'].textContent = '—';
    }
  }

  function renderPassage(passage) {
    state.currentPassageTitle = passage.title;
    state.currentText = passage.paragraphs.join(' ');
    state.wordsSeen.clear();
    state.totalWordsRead = 0;
    state.currentSentence = '';
    state.currentSentenceEl = null;

    el['article-title'].textContent = passage.title;
    const container = el['article-body'];
    container.innerHTML = '';

    passage.paragraphs.forEach((pText) => {
      const p = document.createElement('p');
      p.className = 'article-paragraph';
      const sentences = pText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [pText];
      sentences.forEach((raw) => {
        const text = raw.trim();
        if (!text) return;
        const span = document.createElement('span');
        span.className = 'reader-sentence';
        span.dataset.sentence = text;
        span.innerHTML = text
          .split(/(\s+)/)
          .map((tok) => {
            const clean = tok.replace(/[^A-Za-z]/g, '');
            if (clean.length >= 10) {
              return `<span class="hard-word">${escapeHtml(tok)}</span>`;
            }
            return escapeHtml(tok);
          })
          .join('');
        span.addEventListener('click', () => {
          setActiveSentence(span);
          requestAIAssistance(text, Math.max(state.difficultyScore, 75));
        });
        p.appendChild(span);
        p.appendChild(document.createTextNode(' '));
      });
      container.appendChild(p);
    });

    const firstSentence = container.querySelector('.reader-sentence');
    if (firstSentence) state.currentSentence = firstSentence.dataset.sentence;
  }

  function setActiveSentence(sentenceEl) {
    if (!sentenceEl) return;
    if (state.currentSentenceEl && state.currentSentenceEl !== sentenceEl) {
      state.currentSentenceEl.classList.remove('active-gaze');
    }
    state.currentSentenceEl = sentenceEl;
    sentenceEl.classList.add('active-gaze');
    state.currentSentence = sentenceEl.dataset.sentence || '';

    // Track unique words seen as gaze moves through sentences
    const words = state.currentSentence.split(/\s+/).filter(Boolean);
    words.forEach((w) => {
      const key = `${sentenceEl.dataset.sentence.slice(0, 12)}:${w.toLowerCase()}`;
      if (!state.wordsSeen.has(key)) {
        state.wordsSeen.add(key);
        state.totalWordsRead += 1;
      }
    });
  }

  function bindEvents() {
    el['passage-select'].addEventListener('change', (e) => {
      const idx = Number(e.target.value) || 0;
      renderPassage(PASSAGES[idx] || PASSAGES[0]);
      setStatus(`Loaded "${PASSAGES[idx].title}".`);
    });

    el['paste-text-btn'].addEventListener('click', () => {
      el['custom-text-modal'].hidden = false;
    });
    el['custom-modal-close'].addEventListener('click', () => {
      el['custom-text-modal'].hidden = true;
    });
    el['custom-modal-cancel'].addEventListener('click', () => {
      el['custom-text-modal'].hidden = true;
    });
    el['custom-modal-apply'].addEventListener('click', () => {
      const raw = el['custom-text-input'].value.trim();
      if (!raw) return toast('Please paste some text first.', 'error');
      const title = el['custom-title-input'].value.trim() || 'Custom Reading Passage';
      const paragraphs = raw.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
      renderPassage({ title, paragraphs });
      el['custom-text-modal'].hidden = true;
      setStatus(`Loaded custom passage "${title}".`);
    });

    el['toggle-panel-btn'].addEventListener('click', () => {
      const shell = document.querySelector('.reader-shell');
      const hidden = shell.classList.toggle('panel-hidden');
      el['toggle-panel-btn'].textContent = hidden ? 'Show Panel' : 'Hide Panel';
    });

    el['sp-start-btn'].addEventListener('click', startTracking);
    el['sp-stop-btn'].addEventListener('click', stopTracking);
    el['sp-calibrate-btn'].addEventListener('click', startCalibration);
    el['calibration-cancel-btn'].addEventListener('click', cancelCalibration);
    el['calibration-dot'].addEventListener('click', handleCalibrationClick);

    el['source-pointer-btn'].addEventListener('click', () => setGazeSource('pointer'));
    el['source-webcam-btn'].addEventListener('click', () => setGazeSource('webcam'));

    el['sp-gaze-dot-toggle'].addEventListener('change', (e) => {
      state.showGazeDot = e.target.checked;
      if (!state.showGazeDot) el['gaze-dot'].hidden = true;
    });
    el['sp-reading-mode-toggle'].addEventListener('change', async (e) => {
      state.readingMode = e.target.checked;
      state.settings.readingMode = state.readingMode;
      applySettingsToUI();
      await storageSet({ settings: state.settings });
    });
    el['sp-ai-assist-toggle'].addEventListener('change', async (e) => {
      state.autoAssist = e.target.checked;
      state.settings.autoAssist = state.autoAssist;
      state.settings.aiAssistance = state.autoAssist;
      await storageSet({ settings: state.settings });
    });
    el['sp-highlight-toggle'].addEventListener('change', async (e) => {
      state.highlightEnabled = e.target.checked;
      state.settings.highlightText = state.highlightEnabled;
      state.settings.highlight = state.highlightEnabled;
      await storageSet({ settings: state.settings });
    });

    el['simulate-struggle-btn'].addEventListener('click', () => {
      const sentence = state.currentSentence || PASSAGES[0].paragraphs[0];
      requestAIAssistance(sentence, Math.max(state.difficultyScore, 88));
    });

    el['finish-session-btn'].addEventListener('click', () => saveCurrentSession(true));
    el['ai-overlay-close'].addEventListener('click', () => {
      el['ai-overlay'].hidden = true;
    });

    window.addEventListener('mousemove', (e) => {
      state.pointerRaw.x = e.clientX;
      state.pointerRaw.y = e.clientY;
      state.pointerActive = true;
      // Only let mouse drive gaze coordinates in Pointer Gaze mode
      if (state.gazeSource === 'pointer') {
        state.gazeRaw.x = e.clientX;
        state.gazeRaw.y = e.clientY;
        state.gazeActive = true;
      }
    });
  }

  function updateEyeStatus(msg, color = '#475467', showOpenLink = false) {
    const box = el['sp-eye-status'];
    if (!box) return;
    box.textContent = msg;
    box.style.color = color;
    if (showOpenLink) {
      const sep = document.createTextNode(' ');
      const link = document.createElement('a');
      link.href = window.location.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open in new tab';
      link.style.color = '#4f46e5';
      link.style.fontWeight = '600';
      link.style.textDecoration = 'underline';
      box.appendChild(sep);
      box.appendChild(link);
    }
  }

  async function setGazeSource(source) {
    state.gazeSource = source;
    el['source-pointer-btn'].classList.toggle('active', source === 'pointer');
    el['source-webcam-btn'].classList.toggle('active', source === 'webcam');

    if (source === 'webcam') {
      const ok = await initEyeTracker();
      if (!ok) {
        state.gazeSource = 'pointer';
        el['source-pointer-btn'].classList.add('active');
        el['source-webcam-btn'].classList.remove('active');
      } else {
        toast('Webcam iris tracking active!', 'success');
      }
    } else {
      pauseEyeTracker();
      updateEyeStatus('Using Pointer Gaze mode (60fps Kalman smoothed).');
      toast('Pointer Gaze mode active (60fps Kalman smoothed).', 'info');
    }
  }

  async function initEyeTracker() {
    const tracker = window.EyeTracker;
    if (!tracker) {
      updateEyeStatus('Eye tracker script missing.', '#b42318');
      return false;
    }
    tracker.onStatus((info) => {
      if (info.phase === 'error') {
        const isBlocked = /permission|blocked|denied|unavailable/i.test(info.message || '') ||
          info.error === 'NotAllowedError' || info.error === 'PermissionDeniedError';
        updateEyeStatus(info.message, '#b42318', isBlocked);
      } else if (info.phase === 'tracking') {
        updateEyeStatus(info.message, '#027a48');
      } else {
        updateEyeStatus(info.message, '#344054');
      }
    });
    tracker.onGaze((data) => {
      if (data && state.gazeSource === 'webcam') {
        state.gazeRaw.x = data.x;
        state.gazeRaw.y = data.y;
        state.gazeActive = true;
      }
    });

    if (state.eyeTrackerReady) {
      tracker.resume();
      return true;
    }

    try {
      tracker.setPreviewVisible(true);
      await tracker.begin();
      state.eyeTrackerReady = true;
      return true;
    } catch (err) {
      const msg = err?.message || 'Camera unavailable.';
      const isBlocked = /permission|blocked|denied|unavailable/i.test(msg);
      updateEyeStatus(`${msg} Switched to Pointer Gaze.`, '#b42318', isBlocked);
      toast(`${msg} Falling back to Pointer Gaze.`, 'error');
      return false;
    }
  }

  function pauseEyeTracker() {
    if (window.EyeTracker && state.eyeTrackerReady) {
      try { window.EyeTracker.pause(); } catch { /* ignore */ }
    }
  }

  // ---- Calibration Flow ----
  async function startCalibration() {
    if (state.calibrating) return;

    if (state.gazeSource === 'webcam') {
      const ok = await initEyeTracker();
      if (!ok) {
        state.gazeSource = 'pointer';
        el['source-pointer-btn'].classList.add('active');
        el['source-webcam-btn'].classList.remove('active');
      } else if (window.EyeTracker) {
        window.EyeTracker.resetCalibration();
      }
    }

    state.calibrating = true;
    state.calibIndex = 0;
    state.calibSamples = [];
    kalman.reset();

    el['calibration-instruction'].textContent =
      state.gazeSource === 'webcam'
        ? 'Look straight at each glowing dot and click it (keep your face inside the green box in the bottom-left preview). We map your iris position to the screen and build your reading baseline.'
        : 'Click each glowing dot as it moves around the screen while following it with your eyes and cursor to calculate your personal reading baseline (PBFD, PBR, PBRS).';

    el['calibration-overlay'].hidden = false;
    moveCalibrationDot();
    updateCalibrationUI();

    if (state.calibTimer) clearInterval(state.calibTimer);
    state.calibTimer = setInterval(() => {
      if (!state.calibrating) return;
      const src = state.gazeActive ? state.gazeRaw : state.pointerRaw;
      const pt = kalman.filter(src.x, src.y, Date.now());
      state.calibSamples.push(pt);
      el['calibration-samples'].textContent = `${state.calibSamples.length} gaze samples`;
    }, 60);
  }

  function moveCalibrationDot() {
    const target = CALIBRATION_POINTS[state.calibIndex];
    const dot = el['calibration-dot'];
    dot.style.left = `${target.x}%`;
    dot.style.top = `${target.y}%`;
    dot.querySelector('.calibration-dot-num').textContent = String(state.calibIndex + 1);
  }

  function updateCalibrationUI() {
    const pct = (state.calibIndex / CALIBRATION_POINTS.length) * 100;
    el['calibration-progress-fill'].style.width = `${pct}%`;
    el['calibration-step'].textContent = `${state.calibIndex} / ${CALIBRATION_POINTS.length} points`;
    el['calibration-samples'].textContent = `${state.calibSamples.length} gaze samples`;
  }

  async function handleCalibrationClick(e) {
    if (!state.calibrating) return;
    const now = Date.now();
    for (let i = 0; i < 4; i++) {
      state.calibSamples.push({
        x: e.clientX + (Math.random() - 0.5) * 6,
        y: e.clientY + (Math.random() - 0.5) * 6,
        timestamp: now + i * 75,
      });
    }

    // Train real iris ridge regression with multiple samples at this exact screen point
    if (state.gazeSource === 'webcam' && window.EyeTracker && window.EyeTracker.isReady()) {
      for (let k = 0; k < 3; k++) {
        window.EyeTracker.recordCalibrationPoint(e.clientX, e.clientY);
      }
    }

    state.calibIndex += 1;
    updateCalibrationUI();

    if (state.calibIndex >= CALIBRATION_POINTS.length) {
      await finishCalibration();
    } else {
      moveCalibrationDot();
    }
  }

  async function finishCalibration() {
    if (state.calibTimer) {
      clearInterval(state.calibTimer);
      state.calibTimer = null;
    }
    state.calibrating = false;
    el['calibration-overlay'].hidden = true;

    let irisAccuracyMsg = '';
    if (state.gazeSource === 'webcam' && window.EyeTracker) {
      const fit = window.EyeTracker.fitCalibration();
      if (fit.ok) {
        irisAccuracyMsg = ` · Iris model ±${fit.avgErrorPx}px`;
      } else {
        irisAccuracyMsg = ' · (No face seen during dots — try keeping face centered)';
      }
    }

    try {
      const resp = await fetch('/api/calibration/calibrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: state.userId,
          gazeData: state.calibSamples,
        }),
      });
      const data = await resp.json();
      if (data.success && data.baseline) {
        state.baseline = data.baseline;
        const stored = await storageGet(['userState']);
        await storageSet({
          userState: {
            ...(stored.userState || {}),
            calibrationComplete: true,
            baseline: data.baseline,
            userId: state.userId,
          },
        });
        updateBaselineUI();
        setStatus(
          `Calibrated! PBFD: ${Math.round(data.baseline.pbfd)}ms · PBR: ${(data.baseline.pbr * 100).toFixed(0)}% · PBRS: ${Math.round(data.baseline.pbrs)} WPM${irisAccuracyMsg}`
        );
        toast(`Calibration complete${irisAccuracyMsg}!`, 'success');
      } else {
        toast('Calibration failed: ' + (data.error || 'Unknown error'), 'error');
      }
    } catch (err) {
      toast('Calibration failed: ' + err.message, 'error');
    }
  }

  function cancelCalibration() {
    if (state.calibTimer) {
      clearInterval(state.calibTimer);
      state.calibTimer = null;
    }
    state.calibrating = false;
    el['calibration-overlay'].hidden = true;
    setStatus('Calibration cancelled.');
  }

  // ---- Tracking & Real-Time Pipeline ----
  async function startTracking() {
    if (state.isTracking) return;

    if (state.gazeSource === 'webcam') {
      const ok = await initEyeTracker();
      if (!ok) {
        state.gazeSource = 'pointer';
        el['source-pointer-btn'].classList.add('active');
        el['source-webcam-btn'].classList.remove('active');
      }
    }

    try {
      const resp = await fetch('/api/tracking/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: state.userId }),
      });
      const data = await resp.json();
      if (data.baseline && !state.baseline) {
        state.baseline = data.baseline;
        updateBaselineUI();
      }
    } catch { /* proceed locally if offline */ }

    state.isTracking = true;
    state.sessionStart = Date.now();
    state.gazeBuffer = [];
    state.allDifficultyScores = [];
    state.regressionCount = 0;
    state.lastGazeX = null;
    state.lastSaved = false;
    kalman.reset();

    const stored = await storageGet(['userState']);
    await storageSet({
      userState: { ...(stored.userState || {}), isTracking: true, userId: state.userId },
    });

    el['sp-start-btn'].disabled = true;
    el['sp-stop-btn'].disabled = false;
    el['sp-status-dot'].classList.add('active');
    el['sp-tracking-label'].textContent = 'Tracking: On';
    setStatus(
      state.gazeSource === 'webcam'
        ? 'Webcam iris tracking active — difficulty scoring runs every 2 seconds.'
        : 'Pointer Gaze tracking active — difficulty scoring runs every 2 seconds.'
    );

    const sampleLoop = () => {
      if (!state.isTracking) return;
      const now = Date.now();
      const active = state.gazeSource === 'webcam' ? state.gazeActive : state.pointerActive;
      const raw = state.gazeSource === 'webcam' ? state.gazeRaw : state.pointerRaw;
      if (active) {
        const smoothed = kalman.filter(raw.x, raw.y, now);
        if (state.showGazeDot) {
          el['gaze-dot'].hidden = false;
          el['gaze-dot'].style.left = `${smoothed.x}px`;
          el['gaze-dot'].style.top = `${smoothed.y}px`;
        }

        // Detect backward saccade (regression) in left-to-right reading
        if (state.lastGazeX !== null && smoothed.x < state.lastGazeX - 38) {
          state.regressionCount += 1;
        }
        state.lastGazeX = smoothed.x;

        // Buffer sampled points roughly every ~50ms for backend algorithm
        const last = state.gazeBuffer[state.gazeBuffer.length - 1];
        if (!last || now - last.timestamp >= 50) {
          state.gazeBuffer.push(smoothed);
          if (state.gazeBuffer.length > 160) state.gazeBuffer.shift();
        }

        // Map smoothed gaze coordinate to the sentence currently under gaze
        const target = document.elementFromPoint(smoothed.x, smoothed.y);
        const sentenceEl = target && target.closest ? target.closest('.reader-sentence') : null;
        if (sentenceEl) setActiveSentence(sentenceEl);
      }
      state.sampleRaf = requestAnimationFrame(sampleLoop);
    };
    state.sampleRaf = requestAnimationFrame(sampleLoop);

    // Real-time difficulty detection every 2 seconds
    state.detectInterval = setInterval(runDifficultyCheck, 2000);
    // Live UI + cross-tab sidepanel sync every 1 second
    state.uiInterval = setInterval(updateLiveMetrics, 1000);
    updateLiveMetrics();
  }

  async function stopTracking() {
    if (!state.isTracking) return;
    state.isTracking = false;
    if (state.sampleRaf) cancelAnimationFrame(state.sampleRaf);
    if (state.detectInterval) clearInterval(state.detectInterval);
    if (state.uiInterval) clearInterval(state.uiInterval);
    el['gaze-dot'].hidden = true;
    el['corner-indicator'].hidden = true;
    pauseEyeTracker();

    el['sp-start-btn'].disabled = false;
    el['sp-stop-btn'].disabled = true;
    el['sp-status-dot'].classList.remove('active');
    el['sp-tracking-label'].textContent = 'Tracking: Off';

    try {
      await fetch('/api/tracking/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: state.userId }),
      });
    } catch { /* ignore */ }

    const stored = await storageGet(['userState']);
    await storageSet({
      userState: { ...(stored.userState || {}), isTracking: false, userId: state.userId },
    });

    if (state.totalWordsRead > 0 && !state.lastSaved) {
      await saveCurrentSession(false);
    }
    setStatus('Tracking stopped.');
  }

  async function runDifficultyCheck() {
    if (!state.isTracking || state.gazeBuffer.length < 5) return;

    // Ensure a baseline exists so the backend Z-score algorithm can score real-time data
    if (!state.baseline) {
      try {
        const calResp = await fetch('/api/calibration/calibrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: state.userId,
            gazeData: state.gazeBuffer.slice(-24),
          }),
        });
        const calData = await calResp.json();
        if (calData.success && calData.baseline) {
          state.baseline = calData.baseline;
          updateBaselineUI();
        }
      } catch { return; }
    }

    try {
      const resp = await fetch('/api/algorithm/difficulty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: state.userId,
          gazeData: state.gazeBuffer.slice(-40),
          textContent: state.currentSentence || state.currentText,
        }),
      });
      const data = await resp.json();
      if (!data.success) return;

      const score = Math.round(Number(data.difficultyScore) || 0);
      state.difficultyScore = score;
      state.allDifficultyScores.push(score);
      state.lastFixationMs = Math.round(Number(data.currentMetrics?.cfd) || 200);

      updateDifficultyUI(score, data.deviations, data.flaggedElements);
      applyInterventionTier(score);
    } catch { /* ignore transient network hiccup */ }
  }

  function updateDifficultyUI(score, deviations, flagged) {
    el['strip-difficulty'].textContent = `${score} / 100`;
    el['strip-difficulty-fill'].style.width = `${score}%`;
    el['sp-difficulty-val'].textContent = `${score}%`;
    el['strip-fixation'].textContent = `Fixation: ${state.lastFixationMs}ms`;

    if (deviations) {
      el['strip-zscores'].textContent =
        `Δ fix ${deviations.fixation_deviation.toFixed(1)}σ · reg ${deviations.regression_deviation.toFixed(1)}σ`;
    }

    const tier = el['strip-tier'];
    tier.className = 'tier-chip';
    if (score >= 90) {
      tier.classList.add('critical');
      tier.textContent = 'AI Intervention';
    } else if (score >= 75) {
      tier.classList.add('high');
      tier.textContent = 'Highlighting';
    } else if (score >= 60) {
      tier.classList.add('moderate');
      tier.textContent = 'Elevated Load';
    } else {
      tier.classList.add('low');
      tier.textContent = 'Normal Reading';
    }

    if (flagged && Array.isArray(flagged.flagged_words) && flagged.flagged_words.length) {
      recordDifficultWords(flagged.flagged_words, score);
    }
  }

  function applyInterventionTier(score) {
    const threshold = Number(state.settings.difficultyThreshold || 75);
    const sentenceEl = state.currentSentenceEl;

    if (score >= 60 && score < threshold) {
      el['corner-indicator'].hidden = false;
      el['corner-text'].textContent = `Difficulty ${score}% — reading pace slowed`;
    } else if (score < 60) {
      el['corner-indicator'].hidden = true;
    }

    if (state.highlightEnabled && sentenceEl) {
      if (score >= 90) {
        sentenceEl.classList.add('critical-highlight');
        sentenceEl.classList.remove('struggle-highlight');
      } else if (score >= threshold) {
        sentenceEl.classList.add('struggle-highlight');
        sentenceEl.classList.remove('critical-highlight');
      }
    }

    if (
      state.autoAssist &&
      score >= 90 &&
      state.currentSentence &&
      Date.now() - state.lastInterventionAt > 12000
    ) {
      requestAIAssistance(state.currentSentence, score);
    }
  }

  async function requestAIAssistance(sentence, score) {
    state.lastInterventionAt = Date.now();
    el['ai-overlay'].hidden = false;
    el['ai-overlay-content'].innerHTML = `
      <div class="gaze-context-loading">
        <div class="gaze-context-spinner"></div>
        <span>Analyzing sentence context…</span>
      </div>`;

    // Record longest words as weak spots so AR Practice targets them
    const hardWords = sentence
      .replace(/[^A-Za-z\s'-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 8)
      .slice(0, 4);
    if (hardWords.length) recordDifficultWords(hardWords, score);

    try {
      const resp = await fetch('/api/llm/assistance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: state.userId,
          difficultyScore: score,
          sentence,
          provider: state.settings.llmProvider || null,
          gazeMetrics: {
            cfd: state.lastFixationMs,
            crs: getCurrentWPM(),
            regression_count: state.regressionCount,
          },
        }),
      });
      const data = await resp.json();
      if (!data.success || !data.assistance) throw new Error(data.error || 'No response');
      renderAssistance(data.assistance, score);
    } catch (err) {
      el['ai-overlay-content'].innerHTML = `<p style="color:#b42318;">Could not load assistance: ${escapeHtml(err.message)}</p>`;
    }
  }

  function renderAssistance(a, score) {
    const badgeClass = score >= 85 ? 'high' : score >= 60 ? 'medium' : 'low';
    const termsHtml = (a.terms || []).length
      ? a.terms
          .map(
            (t) =>
              `<div style="margin-bottom:6px;"><strong>${escapeHtml(t.word)}:</strong> ${escapeHtml(t.definition)}</div>`
          )
          .join('')
      : '<div>No complex terms detected.</div>';

    const providerLabel =
      a.provider === 'openai'
        ? 'GPT-4'
        : a.provider === 'anthropic'
          ? 'Claude'
          : 'Contextual Analysis';

    el['ai-overlay-content'].innerHTML = `
      <div class="gaze-context-section">
        <span class="gaze-context-difficulty-indicator gaze-context-difficulty-${badgeClass}">
          Difficulty ${Math.round(score)}% · ${providerLabel}
        </span>
        <div class="gaze-context-section-title">Simplified Version</div>
        <p>${escapeHtml(a.simplification || '')}</p>
      </div>
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Key Terms</div>
        ${termsHtml}
      </div>
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Context Clue</div>
        <p>${escapeHtml(a.contextClue || '')}</p>
      </div>
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Visual Aid</div>
        <p>${escapeHtml(a.visualSuggestion || '')}</p>
      </div>`;
  }

  async function recordDifficultWords(words, score) {
    const stored = await storageGet(['difficultWords']);
    const map = stored.difficultWords || {};
    words.forEach((raw) => {
      const w = String(raw || '').toLowerCase().replace(/[^a-z'-]/g, '');
      if (w.length < 4) return;
      const entry = map[w] || { word: w, count: 0, totalDifficulty: 0, lastSeen: 0 };
      entry.count += 1;
      entry.totalDifficulty += Math.round(score);
      entry.lastSeen = Date.now();
      map[w] = entry;
    });
    await storageSet({ difficultWords: map });
  }

  function getCurrentWPM() {
    if (!state.sessionStart) return 0;
    const elapsedMin = Math.max((Date.now() - state.sessionStart) / 60000, 1 / 60);
    return Math.round(state.totalWordsRead / elapsedMin);
  }

  function updateLiveMetrics() {
    if (!state.isTracking || !state.sessionStart) return;
    const elapsedSec = Math.floor((Date.now() - state.sessionStart) / 1000);
    const min = Math.floor(elapsedSec / 60);
    const sec = String(elapsedSec % 60).padStart(2, '0');
    const wpm = getCurrentWPM();

    el['sp-time'].textContent = `${min}:${sec}`;
    el['sp-wpm'].textContent = String(wpm);
    el['sp-words'].textContent = String(state.totalWordsRead);
    el['sp-regressions'].textContent = String(state.regressionCount);

    // Sync to standalone Side Panel via chrome.storage.local
    storageSet({
      liveStats: {
        wpm,
        wordsRead: state.totalWordsRead,
        regressions: state.regressionCount,
        difficulty: state.difficultyScore,
        elapsedSec,
        updatedAt: Date.now(),
      },
    });
  }

  async function saveCurrentSession(showFeedback) {
    const elapsedSec = state.sessionStart
      ? Math.max(1, Math.round((Date.now() - state.sessionStart) / 1000))
      : 30;
    const wordsRead = state.totalWordsRead || state.currentText.split(/\s+/).filter(Boolean).length;
    const wpm = Math.max(1, Math.round((wordsRead / elapsedSec) * 60));
    const avgDifficulty = state.allDifficultyScores.length
      ? Math.round(
          state.allDifficultyScores.reduce((a, b) => a + b, 0) / state.allDifficultyScores.length
        )
      : state.difficultyScore;

    try {
      const resp = await fetch('/api/data/save-reading', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: state.userId,
          readingData: {
            startTime: new Date(state.sessionStart || Date.now() - elapsedSec * 1000).toISOString(),
            endTime: new Date().toISOString(),
            duration: elapsedSec,
            wordsRead,
            wpm,
            regressions: state.regressionCount,
            avgDifficulty,
            difficultyScores: state.allDifficultyScores.length
              ? state.allDifficultyScores
              : [avgDifficulty],
            mode: 'live-reader',
            passageTitle: state.currentPassageTitle,
          },
        }),
      });
      const data = await resp.json();
      if (data.success) {
        state.lastSaved = true;
        if (showFeedback) {
          toast(`Session saved (${wordsRead} words @ ${wpm} WPM)!`, 'success');
          setStatus(`Session saved to Progress Dashboard (${wordsRead} words, ${wpm} WPM).`);
        }
      }
    } catch (err) {
      if (showFeedback) toast('Could not save session: ' + err.message, 'error');
    }
  }

  function setStatus(msg) {
    el['status-message'].textContent = msg;
  }

  function toast(msg, type = 'info') {
    const t = el['reader-toast'];
    t.textContent = msg;
    t.className = `reader-toast ${type}`;
    t.hidden = false;
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
      t.hidden = true;
    }, 3200);
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  document.addEventListener('DOMContentLoaded', init);
})();
