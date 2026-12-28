// Gaze-to-Context AR AI Practice Mode
//  - Two render paths:
//      1. True WebXR AR (xr-ar.js): words anchored to real-world surfaces
//         inside an immersive-ar session — the room itself is the frame
//      2. Camera-passthrough overlay: DOM word over the live camera feed,
//         used automatically when WebXR immersive-ar is unavailable
//  - Words come from the user's real browsing weaknesses (PracticeEngine)
//  - Styling (font, size, colour, letter spacing) is decided by the AI as a
//    surprise — the reader never configures it (test-based practice)
//  - Presentation gets harder as the user improves (horizontal → vertical →
//    mirrored → mirror+flip), easier when they struggle
//  - Surprise words appear at intervals matched to the user's level
//  - Eye tracking (WebGazer) measures how long each word takes to read

(function () {
  'use strict';

  const Engine = window.PracticeEngine;
  const XR = window.XRAR;

  const CONFIG = {
    SESSION_BASE_WORDS: 12,   // core drill words per round
    SURPRISE_POSITIONS: [4, 9, 14], // queue indexes where surprise words drop in
    DWELL_REQUIRED_MS: 700,   // gaze must rest on the word this long to count as read
    FAST_READ_MS: 3500,       // gaze-read faster than this = success
    MANUAL_SUCCESS_MS: 6000,  // button-read faster than this = success
    LEVEL_WINDOW: 8,          // recent results considered by the adaptive ladder
    GAZE_RECT_PADDING: 34,    // px tolerance around the word for webcam jitter
    TICK_MS: 100,
  };

  // ---- State ----
  const state = {
    active: false,
    paused: false,
    finished: false,
    userId: 'anonymous',
    session: null,          // { words, surpriseWords, weakSpots, styleGuide, source }
    queue: [],
    index: 0,
    level: 1,
    results: [],            // results for the current round
    current: null,          // { item, presentation, style, startTime, dwellMs, ... }
    stats: { success: 0, streak: 0, bestStreak: 0, roundStart: Date.now() },
    cameraOn: false,
    gazeAvailable: false,
    styleGuide: null,       // AI-decided surprise styles (backend styleGuide)
    xrMode: null,           // active WebXR mode: 'immersive-ar' | 'immersive-vr'
    xrActive: false,
  };

  // ---- DOM refs ----
  const el = {};
  function cacheElements() {
    [
      'ar-camera', 'ar-loading', 'ar-loading-text', 'ar-cam-dot', 'ar-cam-label',
      'ar-level', 'ar-level-name', 'ar-word', 'ar-word-hint', 'ar-dwell-fill',
      'ar-orientation-chip', 'ar-surprise-badge', 'ar-toast', 'ar-paused-overlay',
      'ar-progress-words', 'ar-total-words', 'ar-progress-fill', 'ar-source-tag',
      'ar-accuracy', 'ar-difficulty', 'ar-streak', 'ar-metric-time',
      'ar-next-btn', 'ar-skip-btn', 'ar-pause-btn', 'ar-exit-btn', 'ar-sound-btn',
      'ar-xr-btn', 'ar-xr-hint',
      'ar-completion', 'completion-words', 'completion-accuracy',
      'completion-improvement', 'completion-level', 'completion-note',
      'completion-continue', 'completion-exit',
    ].forEach((id) => { el[id] = document.getElementById(id); });
  }

  // =====================================================
  // Init
  // =====================================================
  async function initAR() {
    cacheElements();
    bindControls();

    const loadingTimer = setTimeout(() => hideLoading(), 5000);

    try {
      state.session = await Engine.loadDrillSession();
    } catch (e) {
      console.error('Failed to load drill session', e);
      state.session = {
        words: [], surpriseWords: [], weakSpots: [],
        styleGuide: null, source: 'local', settings: {},
      };
    }

    state.styleGuide = state.session.styleGuide || null;
    state.userId = (await Engine.storageGet(['userId'])).userId || 'anonymous';
    buildQueue();
    hideLoading();
    clearTimeout(loadingTimer);

    el['ar-source-tag'].textContent =
      state.session.source === 'ai' ? 'AI weak-spot words' : 'Local weak-spot words';

    // The XR entry button stays visible: support is re-checked on every
    // click, so enabling DevTools WebXR emulation after page load still works
    if (XR) XR.onSessionEnd(handleXREnd);

    state.active = true;
    state.stats.roundStart = Date.now();

    await startCamera();
    initEyeTracking();
    setInterval(tick, CONFIG.TICK_MS);

    showWord();
  }

  function hideLoading() {
    const loading = el['ar-loading'];
    if (loading) loading.classList.add('hide');
  }

  // =====================================================
  // Queue: base weak words + surprise words at fixed drops
  // =====================================================
  function buildQueue() {
    const session = state.session;
    const shuffled = shuffle(session.words || []);
    const base = shuffled.slice(0, CONFIG.SESSION_BASE_WORDS);

    const queue = base.map((w) => ({
      word: w.word,
      category: w.category || 'general',
      source: w.source || 'ai',
      surprise: false,
      retried: false,
    }));

    // Drop surprise words into the queue
    const surprises = shuffle(session.surpriseWords || []);
    let si = 0;
    CONFIG.SURPRISE_POSITIONS.forEach((pos) => {
      if (si < surprises.length && pos <= queue.length) {
        queue.splice(pos, 0, {
          word: surprises[si++],
          category: 'surprise',
          source: 'ai',
          surprise: true,
          retried: true, // surprise words are never repeated
        });
      }
    });

    state.queue = queue;
    state.index = 0;
  }

  function shuffle(list) {
    const arr = (list || []).slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // =====================================================
  // Camera passthrough (overlay-mode AR frame)
  // =====================================================
  async function startCamera() {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('getUserMedia unsupported');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
      el['ar-camera'].srcObject = stream;
      state.cameraOn = true;
      document.body.classList.remove('no-camera');
      el['ar-cam-dot'].classList.add('on');
      el['ar-cam-label'].textContent = 'Camera AR active';
    } catch (e) {
      // Camera denied or unavailable → practice overlay on the fallback backdrop
      document.body.classList.add('no-camera');
      el['ar-cam-dot'].classList.remove('on');
      el['ar-cam-label'].textContent = 'Camera unavailable — overlay mode';
    }
  }

  function stopCamera() {
    try {
      const stream = el['ar-camera'].srcObject;
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        el['ar-camera'].srcObject = null;
      }
      state.cameraOn = false;
    } catch (e) { /* ignore */ }
  }

  // =====================================================
  // True WebXR AR session (surface-anchored words)
  // =====================================================
  async function enterXR() {
    if (!XR || state.xrActive || state.finished) return;

    // Re-check on click: desktop Chrome has no AR device, but the same
    // renderer runs in immersive-vr (headset or DevTools WebXR emulation)
    let supported = false;
    try { supported = await XR.isSupported(); } catch (e) { supported = false; }
    if (!supported) {
      showToast('No WebXR device — try DevTools ▸ Rendering ▸ WebXR emulation', 'down');
      return;
    }

    try {
      await XR.start(document.getElementById('ar-container'));
    } catch (e) {
      console.warn('WebXR session failed — staying in overlay mode', e);
      showToast('WebXR unavailable — camera overlay stays on', 'down');
      return;
    }

    state.xrActive = true;
    state.xrMode = (XR.getMode && XR.getMode()) || 'immersive-ar';
    const isVR = state.xrMode === 'immersive-vr';
    document.body.classList.add('xr-active');
    el['ar-cam-dot'].classList.add('on');
    el['ar-cam-label'].textContent = isVR ? 'WebXR VR active' : 'WebXR AR active';
    // The XR session owns the device view now — free the passthrough stream
    stopCamera();

    paintWord();  // place the current word in 3D space
    showToast(
      isVR
        ? 'XR live — the word floats in front of you'
        : 'Point at a surface — words anchor in your space',
      'up'
    );
  }

  function handleXREnd() {
    if (!state.xrActive) return;
    state.xrActive = false;
    state.xrMode = null;
    document.body.classList.remove('xr-active');
    el['ar-xr-hint'].classList.remove('ready');
    if (!state.active) return;   // page is exiting — don't revive the camera
    el['ar-cam-label'].textContent = 'Camera AR active';
    startCamera();
    paintWord();  // show the current word back in the DOM overlay
  }

  // =====================================================
  // Eye tracking (dwell-to-read)
  // =====================================================
  function initEyeTracking() {
    try {
      if (!window.webgazer) throw new Error('webgazer missing');
      window.webgazer
        .setGazeListener((data, timestamp) => {
          if (data && state.active && !state.paused && !state.finished) {
            handleGaze(data.x, data.y, timestamp || performance.now());
          }
        })
        .showVideoPreview(false)
        .begin();
      state.gazeAvailable = true;
      setTimeout(() => {
        const video = document.getElementById('webgazerVideoFeed');
        if (video) video.style.display = 'none';
      }, 1500);
    } catch (error) {
      console.warn('Eye tracking unavailable — manual reading mode', error);
      state.gazeAvailable = false;
      if (el['ar-word-hint']) {
        el['ar-word-hint'].textContent =
          'Eye tracking unavailable — read the word aloud, then press “Read it!”.';
      }
    }
  }

  function currentGazeRect() {
    // Immersive mode: the word lives in 3D space — project its anchored
    // world position back to screen coordinates for the dwell check.
    if (state.xrActive && XR && XR.isActive()) {
      return XR.getGazeRect();
    }
    return el['ar-word'].getBoundingClientRect();
  }

  function handleGaze(x, y, ts) {
    const current = state.current;
    if (!current || current.completed) return;

    const rect = currentGazeRect();
    if (!rect) return;
    const pad = CONFIG.GAZE_RECT_PADDING;
    const inside =
      x >= rect.left - pad && x <= rect.right + pad &&
      y >= rect.top - pad && y <= rect.bottom + pad;

    if (inside) {
      if (current.insideSince === null) {
        current.insideSince = ts;
      }
      if (current.lastGazeTs !== null) {
        const delta = ts - current.lastGazeTs;
        // Ignore huge gaps (tab lost focus) so dwell time stays honest
        if (delta > 0 && delta < 400) current.dwellMs += delta;
      }
      current.lastGazeTs = ts;
    } else {
      if (current.insideSince !== null && !current.completed) {
        current.lookAways += 1;
      }
      current.insideSince = null;
      current.lastGazeTs = null;
    }

    if (current.dwellMs >= CONFIG.DWELL_REQUIRED_MS) {
      completeWord('gaze');
    }
  }

  // =====================================================
  // Word rendering
  // =====================================================
  function showWord() {
    if (state.index >= state.queue.length) {
      finishRound();
      return;
    }

    const item = state.queue[state.index];
    const presentation = Engine.presentationFor(state.level, state.index, item.surprise);
    // AI decides how this word looks (font/size/colour/spacing) — surprise test
    const style = Engine.styleFor(state.level, state.index, item.surprise, state.styleGuide);

    state.current = {
      item,
      presentation,
      style,
      startTime: Date.now(),
      dwellMs: 0,
      lastGazeTs: null,
      insideSince: null,
      lookAways: 0,
      completed: false,
    };
    el['ar-dwell-fill'].style.width = '0%';

    paintWord();
    updateHud();
  }

  // Paint the current word into whichever AR path is active
  function paintWord() {
    const current = state.current;
    if (!current) return;
    const { item, presentation, style } = current;
    const sizePx = Math.max(24, Math.round(style.size * (presentation.fontSize / 64)));

    if (state.xrActive && XR && XR.isActive()) {
      // True WebXR path: word card anchored to the real world
      XR.setWord({
        text: item.word,
        fontFamily: style.fontFamily,
        size: sizePx,
        color: style.color,
        letterSpacing: style.letterSpacing,
        mirror: presentation.mirror,
        rotate: presentation.rotate,
        accent: '#667eea',
      });
      const hintEl = el['ar-xr-hint'];
      hintEl.textContent =
        `${presentation.name} · ${presentation.hint}` +
        (item.surprise ? ' · ✨ Surprise word' : '');
      hintEl.classList.add('ready');
    } else {
      // Camera-passthrough overlay path
      const wordEl = el['ar-word'];
      wordEl.textContent = item.word;
      wordEl.classList.remove('read-ok', 'read-struggle');
      wordEl.style.fontFamily = `'${style.fontFamily}', sans-serif`;
      wordEl.style.fontSize = `${sizePx}px`;
      wordEl.style.color = style.color;
      wordEl.style.letterSpacing = `${style.letterSpacing}px`;
      wordEl.style.transform = presentation.transform;

      el['ar-orientation-chip'].textContent = presentation.name;
      el['ar-surprise-badge'].style.display = item.surprise ? 'inline-block' : 'none';
      el['ar-xr-hint'].classList.remove('ready');
    }

    // Footer hint is visible in both modes
    el['ar-word-hint'].textContent = presentation.hint;
  }

  function currentDifficulty() {
    const current = state.current;
    if (!current) return 0;
    const elapsed = Date.now() - current.startTime;
    const timeFactor = Math.min(55, (elapsed / CONFIG.FAST_READ_MS) * 55);
    const lookAwayFactor = Math.min(30, current.lookAways * 12);
    const struggleFactor = current.dwellMs > 2500 ? 15 : 0;
    return Math.min(100, Math.round(timeFactor + lookAwayFactor + struggleFactor));
  }

  // =====================================================
  // Completing a word + adaptive difficulty
  // =====================================================
  function completeWord(method) {
    const current = state.current;
    if (!current || current.completed || state.finished) return;

    current.completed = true;
    const elapsed = Date.now() - current.startTime;

    let success;
    if (method === 'skip') {
      success = false;
    } else if (method === 'gaze') {
      success = elapsed <= CONFIG.FAST_READ_MS;
    } else {
      success = elapsed <= CONFIG.MANUAL_SUCCESS_MS;
    }

    const difficulty = currentDifficulty();
    const result = {
      word: current.item.word,
      level: state.level,
      presentation: current.presentation.name,
      method,
      elapsed,
      success,
      difficulty,
      surprise: current.item.surprise,
    };
    state.results.push(result);

    // Stats
    if (success) {
      state.stats.success += 1;
      state.stats.streak += 1;
      state.stats.bestStreak = Math.max(state.stats.bestStreak, state.stats.streak);
    } else {
      state.stats.streak = 0;
      // Hard words go back into rotation for future sessions
      Engine.recordStruggle(current.item.word, Math.max(difficulty, 65));
      if (!current.item.retried && !current.item.surprise) {
        state.queue.push({ ...current.item, retried: true });
      }
    }

    // Visual feedback (DOM overlay + XR card border)
    el['ar-word'].classList.add(success ? 'read-ok' : 'read-struggle');
    if (state.xrActive && XR && XR.isActive()) {
      XR.setFeedback(success ? 'ok' : 'struggle');
    }

    // Adaptive ladder: good → harder presentation, struggle → easier
    const adapt = Engine.adaptLevel(state.level, state.results, CONFIG.LEVEL_WINDOW);
    if (adapt.change === 'up') {
      state.level = adapt.level;
      showToast(`⬆ Level up! Now reading: ${Engine.presentationFor(state.level, 0, false).name}`, 'up');
    } else if (adapt.change === 'down') {
      state.level = adapt.level;
      showToast(`↻ Slowing down — back to: ${Engine.presentationFor(state.level, 0, false).name}`, 'down');
    }

    updateHud();

    const advance = () => {
      if (state.finished || state.current !== current) return;
      state.index += 1;
      showWord();
    };

    if (method === 'manual' && !isMuted() && canSpeak()) {
      let advanced = false;
      const done = () => {
        if (advanced) return;
        advanced = true;
        clearTimeout(safetyTimer);
        advance();
      };
      const safetyTimer = setTimeout(done, 3500);
      const startedAt = Date.now();
      speakWord(current.item.word, () => {
        const wait = Math.max(0, 650 - (Date.now() - startedAt));
        setTimeout(done, wait);
      });
    } else {
      setTimeout(advance, 650);
    }
  }

  // =====================================================
  // HUD
  // =====================================================
  function updateHud() {
    const total = state.queue.length;
    const done = Math.min(state.index + (state.current && state.current.completed ? 1 : 0), total);

    el['ar-level'].textContent = state.level;
    el['ar-level-name'].textContent = Engine.presentationFor(state.level, 0, false).name;

    el['ar-progress-words'].textContent = done;
    el['ar-total-words'].textContent = total;
    el['ar-progress-fill'].style.width = `${total ? (done / total) * 100 : 0}%`;

    const attempts = state.results.length;
    const accuracy = attempts
      ? Math.round((state.results.filter((r) => r.success).length / attempts) * 100)
      : null;
    el['ar-accuracy'].textContent = accuracy === null ? '—' : `${accuracy}%`;
    el['ar-streak'].textContent = state.stats.streak;
  }

  function tick() {
    if (!state.active) return;

    // Session timer
    const elapsed = Math.floor((Date.now() - state.stats.roundStart) / 1000);
    const minutes = Math.floor(elapsed / 60);
    const seconds = elapsed % 60;
    el['ar-metric-time'].textContent = `${minutes}:${seconds.toString().padStart(2, '0')}`;

    if (state.paused || state.finished || !state.current || state.current.completed) return;

    // Dwell progress + live difficulty
    const pct = Math.min(100, (state.current.dwellMs / CONFIG.DWELL_REQUIRED_MS) * 100);
    el['ar-dwell-fill'].style.width = `${pct}%`;
    const difficulty = currentDifficulty();
    const diffEl = el['ar-difficulty'];
    diffEl.textContent = `${difficulty}%`;
    diffEl.style.color =
      difficulty > 75 ? '#f44336' : difficulty > 50 ? '#ff9800' : difficulty > 25 ? '#ffc107' : '#4caf50';
  }

  let toastTimer = null;
  function showToast(message, kind) {
    const toast = el['ar-toast'];
    toast.textContent = message;
    toast.className = `ar-toast show ${kind || ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  // =====================================================
  // Round completion — real measured stats, no fake data
  // =====================================================
  function finishRound() {
    state.finished = true;

    const results = state.results;
    const attempts = results.length;
    const successes = results.filter((r) => r.success).length;
    const accuracy = attempts ? Math.round((successes / attempts) * 100) : 0;

    // Real improvement: compare first-half vs second-half read times
    let improvement = 0;
    if (attempts >= 4) {
      const half = Math.floor(attempts / 2);
      const avg = (list) => list.reduce((sum, r) => sum + r.elapsed, 0) / Math.max(list.length, 1);
      const firstAvg = avg(results.slice(0, half));
      const secondAvg = avg(results.slice(half));
      if (firstAvg > 0) {
        improvement = Math.round(((firstAvg - secondAvg) / firstAvg) * 100);
      }
    }

    el['completion-words'].textContent = attempts;
    el['completion-accuracy'].textContent = `${accuracy}%`;
    el['completion-improvement'].textContent = `${improvement > 0 ? '+' : ''}${improvement}%`;
    el['completion-level'].textContent = state.level;
    el['completion-note'].textContent =
      improvement > 5
        ? 'You read difficult words faster by the end — the AI will raise the challenge next round.'
        : improvement < -5
          ? 'These words stay in rotation so you get more practice with them.'
          : 'Steady pace. Keep going — the ladder adjusts to you after every word.';

    el['ar-completion'].classList.add('show');

    // Persist the session (backend may be offline — best effort)
    const minutes = Math.max((Date.now() - state.stats.roundStart) / 60000, 0.1);
    Engine.saveSession(state.userId, {
      mode: 'ar-drill',
      startTime: new Date(state.stats.roundStart).toISOString(),
      endTime: new Date().toISOString(),
      wordsRead: attempts,
      wpm: Math.round(attempts / minutes),
      accuracy,
      improvement,
      finalLevel: state.level,
      avgDifficulty: attempts
        ? Math.round(results.reduce((s, r) => s + r.difficulty, 0) / attempts)
        : 0,
      difficultyScores: results.map((r) => r.difficulty),
      weakSpots: state.session ? state.session.weakSpots : [],
    });
  }

  function continuePractice() {
    // Carry the earned level forward, start a fresh round
    state.stats = { success: 0, streak: 0, bestStreak: 0, roundStart: Date.now() };
    state.results = [];
    state.finished = false;
    state.index = 0;
    buildQueue();
    el['ar-completion'].classList.remove('show');
    showWord();
  }

  // =====================================================
  // Controls
  // =====================================================
  function bindControls() {
    el['ar-next-btn'].addEventListener('click', () => completeWord('manual'));
    el['ar-skip-btn'].addEventListener('click', () => completeWord('skip'));
    el['ar-pause-btn'].addEventListener('click', togglePause);
    el['ar-exit-btn'].addEventListener('click', exitAR);
    el['ar-sound-btn'].addEventListener('click', toggleSound);
    el['ar-xr-btn'].addEventListener('click', enterXR);
    el['completion-continue'].addEventListener('click', continuePractice);
    el['completion-exit'].addEventListener('click', exitToDashboard);

    // Keyboard: Enter/Space = read it, P = pause
    document.addEventListener('keydown', (e) => {
      if (e.target && /INPUT|SELECT|BUTTON/.test(e.target.tagName)) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (!state.finished && !state.paused) completeWord('manual');
      } else if (e.code === 'KeyP') {
        togglePause();
      }
    });
  }

  function isMuted() {
    return !!(el['ar-sound-btn'] && el['ar-sound-btn'].classList.contains('muted'));
  }

  function canSpeak() {
    return typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function';
  }

  function stopSpeech() {
    if (!canSpeak()) return;
    try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }

  function speakWord(word, onDone) {
    if (!word || !canSpeak() || isMuted()) {
      if (onDone) onDone();
      return;
    }
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utter = new window.SpeechSynthesisUtterance(String(word));
      utter.lang = 'en-US';
      utter.rate = 0.88;
      utter.pitch = 1.0;
      utter.volume = 1.0;

      const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
      const enVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
      if (enVoice) utter.voice = enVoice;

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (onDone) onDone();
      };
      utter.onend = finish;
      utter.onerror = finish;
      synth.speak(utter);
    } catch (e) {
      if (onDone) onDone();
    }
  }

  function togglePause() {
    state.paused = !state.paused;
    if (state.paused) stopSpeech();
    const btn = el['ar-pause-btn'];
    btn.textContent = state.paused ? '▶️ Resume' : '⏸️ Pause';
    el['ar-paused-overlay'].classList.toggle('show', state.paused);
  }

  function toggleSound() {
    const btn = el['ar-sound-btn'];
    const muted = btn.classList.toggle('muted');
    if (muted) stopSpeech();
    btn.textContent = muted ? '🔇 Muted' : '🔊 Sound';
  }

  function savePartialSession() {
    if (state.results.length === 0) return;
    const attempts = state.results.length;
    const minutes = Math.max((Date.now() - state.stats.roundStart) / 60000, 0.1);
    Engine.saveSession(state.userId, {
      mode: 'ar-drill',
      startTime: new Date(state.stats.roundStart).toISOString(),
      endTime: new Date().toISOString(),
      wordsRead: attempts,
      wpm: Math.round(attempts / minutes),
      accuracy: Math.round(
        (state.results.filter((r) => r.success).length / attempts) * 100
      ),
      finalLevel: state.level,
      difficultyScores: state.results.map((r) => r.difficulty),
      exitedEarly: true,
    });
  }

  function teardown() {
    state.active = false;
    stopSpeech();
    stopCamera();
    try {
      if (XR && XR.isActive()) XR.end();
    } catch (e) { /* ignore */ }
    try {
      if (window.webgazer) window.webgazer.end();
    } catch (e) { /* ignore */ }
  }

  function exitAR() {
    savePartialSession();
    teardown();
    window.close();
    setTimeout(() => {
      window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
    }, 150);
  }

  function exitToDashboard() {
    teardown();
    window.location.href = chrome.runtime.getURL('dashboard/dashboard.html');
  }

  // =====================================================
  // Start
  // =====================================================
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAR);
  } else {
    initAR();
  }
})();
