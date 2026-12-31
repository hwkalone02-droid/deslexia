// Gaze-to-Context Content Script
// Handles eye tracking, gaze analysis, and reading assistance overlay

(function() {
  'use strict';
  if (window.__g2cContentLoaded) return;
  window.__g2cContentLoaded = true;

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
    currentSentence: '',
    currentElement: null,
    readingStartTime: null,
    wordsRead: 0,
    regressions: 0,
    difficultyScore: 0,
    difficultyScores: [],
    assistanceVisible: false,
    userId: null,
    baseline: null,
    gazeSource: 'pointer', // 'webcam' | 'pointer'
    eyeTrackerActive: false,
    eyeWord: null,
    eyeSentence: '',
    cursorWord: null,
    cursorSentence: '',
    eyeKalman: null,
    cursorKalman: null,
    lastEyePoint: null,
    lastCalErrorPx: null,
    lastPointerPoint: null,
    pointerListenerAttached: false,
    lastTrackerError: '',
    lastAutoAssistTime: 0,
    settings: {},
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
    createStatusPill();
    
    // Listen for messages from background
    chrome.runtime.onMessage.addListener(handleMessage);
    
    // Apply saved adaptive-reading styles to this page (works with or without tracking)
    applyStoredReadingMode();
    
    // Re-apply styles and sync tracking state in every open tab whenever storage changes
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.settings) {
        state.settings = changes.settings.newValue || {};
        applyReadingSettings(state.settings);
        if (window.EyeTracker && state.eyeTrackerActive) {
          window.EyeTracker.setPreviewVisible(state.settings.showCamera !== false);
        }
      }
      if (changes.userState) {
        const next = changes.userState.newValue || {};
        state.baseline = next.baseline || state.baseline;
        state.isCalibrated = Boolean(next.calibrationComplete || state.baseline);
        if (next.isTracking && !state.isTracking) {
          startTracking();
        } else if (!next.isTracking && state.isTracking) {
          stopTracking({ skipSave: false });
        }
      }
    });

    // Save reading progress if the user navigates away or closes the tab
    window.addEventListener('pagehide', () => {
      if (state.isTracking && state.wordsRead >= 3) {
        saveSessionData();
      }
    });
    
    // Check if tracking should be active (and restore a previous calibration)
    chrome.storage.local.get(['userState', 'settings'], (result) => {
      state.settings = result.settings || {};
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

  // Subtle floating status pill shown while tracking is active on any website
  function createStatusPill() {
    if (document.getElementById('gaze-context-status-pill')) return;
    const pill = document.createElement('div');
    pill.id = 'gaze-context-status-pill';
    pill.className = 'gaze-context-hidden';
    pill.style.cssText = `
      position: fixed;
      bottom: 16px;
      left: 16px;
      z-index: 2147483645;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 12px;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.92);
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 12px;
      font-weight: 600;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(99, 102, 241, 0.55);
    `;

    const dot = document.createElement('span');
    dot.id = 'gaze-context-pill-dot';
    dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#10b981;flex-shrink:0;';

    const label = document.createElement('span');
    label.id = 'gaze-context-pill-text';
    label.textContent = 'Tracking active';

    const camBtn = document.createElement('button');
    camBtn.id = 'gaze-context-cam-btn';
    camBtn.type = 'button';
    camBtn.title = 'Toggle webcam eye-tracker preview';
    camBtn.textContent = 'Cam';
    camBtn.style.cssText = 'border:1px solid rgba(148,163,184,0.45);border-radius:999px;background:rgba(30,41,59,0.9);color:#e2e8f0;font-size:11px;font-weight:600;padding:3px 8px;cursor:pointer;';
    camBtn.addEventListener('click', async () => {
      if (isExtensionRelay()) {
        try {
          await sendBg({ type: 'OPEN_EYE_TRACKER' });
        } catch { /* ignore */ }
        return;
      }
      const nextShow = state.settings.showCamera === false;
      state.settings = { ...state.settings, showCamera: nextShow };
      try {
        chrome.storage.local.set({ settings: state.settings });
      } catch { /* ignore */ }
      if (window.EyeTracker) {
        if (!state.eyeTrackerActive && nextShow) {
          await startGazeCollection();
        } else {
          window.EyeTracker.setPreviewVisible(nextShow);
        }
      }
      updateStatusPill(calculateReadingMetrics());
    });

    const calBtn = document.createElement('button');
    calBtn.id = 'gaze-context-cal-btn';
    calBtn.type = 'button';
    calBtn.title = 'Quick 9-point eyeball calibration on this page';
    calBtn.textContent = 'Cal';
    calBtn.style.cssText = 'border:1px solid rgba(16,185,129,0.55);border-radius:999px;background:rgba(16,185,129,0.18);color:#d1fae5;font-size:11px;font-weight:600;padding:3px 8px;cursor:pointer;';
    calBtn.addEventListener('click', () => openOnPageCalibration());

    const accBtn = document.createElement('button');
    accBtn.id = 'gaze-context-acc-btn';
    accBtn.type = 'button';
    accBtn.title = 'Test real held-out eyeball accuracy on 5 unseen dots';
    accBtn.textContent = 'Acc';
    accBtn.style.cssText = 'border:1px solid rgba(245,158,11,0.55);border-radius:999px;background:rgba(245,158,11,0.18);color:#fef3c7;font-size:11px;font-weight:600;padding:3px 8px;cursor:pointer;';
    accBtn.addEventListener('click', () => openAccuracyTest());

    const fontBtn = document.createElement('button');
    fontBtn.id = 'gaze-context-font-btn';
    fontBtn.type = 'button';
    fontBtn.title = 'Customize font family, size, spacing, weight & colors';
    fontBtn.textContent = 'Aa';
    fontBtn.style.cssText = 'border:1px solid rgba(148,163,184,0.45);border-radius:999px;background:rgba(30,41,59,0.9);color:#f8fafc;font-size:11px;font-weight:700;padding:3px 8px;cursor:pointer;';
    fontBtn.addEventListener('click', () => toggleFontPanel());

    const helpBtn = document.createElement('button');
    helpBtn.type = 'button';
    helpBtn.textContent = 'Help';
    helpBtn.style.cssText = 'border:none;border-radius:999px;background:#4f46e5;color:#fff;font-size:11px;font-weight:600;padding:3px 9px;cursor:pointer;';
    helpBtn.addEventListener('click', () => triggerIntervention(true));

    const stopBtn = document.createElement('button');
    stopBtn.type = 'button';
    stopBtn.title = 'Stop tracking on all websites';
    stopBtn.textContent = '×';
    stopBtn.style.cssText = 'border:none;background:none;color:#cbd5e1;font-size:15px;line-height:1;padding:0 2px;cursor:pointer;';
    stopBtn.addEventListener('click', () => {
      stopTracking();
      try {
        const res = chrome.runtime.sendMessage({ type: 'STOP_TRACKING', userId: state.userId });
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch { /* ignore */ }
    });

    pill.appendChild(dot);
    pill.appendChild(label);
    pill.appendChild(camBtn);
    pill.appendChild(calBtn);
    pill.appendChild(accBtn);
    pill.appendChild(fontBtn);
    pill.appendChild(helpBtn);
    pill.appendChild(stopBtn);
    (document.body || document.documentElement).appendChild(pill);

    createGazeDot();
  }

  function applyLiveFontPatch(patch) {
    const next = { ...(state.settings || {}), ...patch, readingMode: true };
    state.settings = next;
    applyReadingMode(next);
    try {
      chrome.storage.local.set({ settings: next });
    } catch { /* ignore */ }
  }

  function toggleFontPanel() {
    const existing = document.getElementById('g2c-font-panel');
    if (existing) {
      existing.remove();
      return;
    }

    const s = state.settings || {};
    const panel = document.createElement('div');
    panel.id = 'g2c-font-panel';
    panel.style.cssText = `
      position: fixed;
      bottom: 58px;
      left: 16px;
      width: 288px;
      max-height: calc(100vh - 84px);
      overflow-y: auto;
      z-index: 2147483646;
      background: rgba(15, 23, 42, 0.96);
      color: #f8fafc;
      border: 1px solid rgba(99, 102, 241, 0.55);
      border-radius: 14px;
      padding: 14px;
      box-shadow: 0 16px 38px rgba(0, 0, 0, 0.42);
      backdrop-filter: blur(10px);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    `;

    const hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;font-weight:700;font-size:13px;';
    const title = document.createElement('span');
    title.textContent = 'Font & Text Controls';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.style.cssText = 'border:none;background:none;color:#cbd5e1;font-size:18px;line-height:1;cursor:pointer;padding:0 2px;';
    close.addEventListener('click', () => panel.remove());
    hdr.appendChild(title);
    hdr.appendChild(close);
    panel.appendChild(hdr);

    // Font family selector
    const famWrap = document.createElement('label');
    famWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-size:11px;color:#cbd5e1;';
    famWrap.textContent = 'Font Family';
    const select = document.createElement('select');
    select.style.cssText = 'width:100%;padding:6px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.4);background:#1e293b;color:#f8fafc;font-size:12px;';
    const fonts = [
      ['Georgia', 'Georgia'],
      ['Arial', 'Arial'],
      ['Verdana', 'Verdana'],
      ['Times New Roman', 'Times New Roman'],
      ['Courier New', 'Courier New'],
      ['Comic Sans MS', 'Comic Sans MS'],
      ['OpenDyslexic', 'OpenDyslexic (dyslexia)'],
      ['Atkinson Hyperlegible', 'Atkinson Hyperlegible'],
      ['Lexend', 'Lexend (reading support)'],
    ];
    fonts.forEach(([val, lbl]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = lbl;
      if ((s.fontFamily || 'Georgia') === val) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener('change', () => applyLiveFontPatch({ fontFamily: select.value }));
    famWrap.appendChild(select);
    panel.appendChild(famWrap);

    // Sliders helper
    const addSlider = (labelText, key, min, max, step, unit, fallback) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;flex-direction:column;gap:3px;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;font-size:11px;color:#cbd5e1;';
      const nameEl = document.createElement('span');
      nameEl.textContent = labelText;
      const valEl = document.createElement('span');
      const cur = s[key] != null && !isNaN(parseFloat(s[key])) ? parseFloat(s[key]) : fallback;
      valEl.style.cssText = 'font-weight:700;color:#e2e8f0;';
      valEl.textContent = `${cur}${unit}`;
      top.appendChild(nameEl);
      top.appendChild(valEl);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(cur);
      input.style.cssText = 'width:100%;accent-color:#6366f1;cursor:pointer;';
      input.addEventListener('input', () => {
        const v = parseFloat(input.value);
        valEl.textContent = `${v}${unit}`;
        applyLiveFontPatch({ [key]: v });
      });

      row.appendChild(top);
      row.appendChild(input);
      panel.appendChild(row);
    };

    addSlider('Font Size', 'fontSize', 12, 32, 1, 'px', 18);
    addSlider('Line Spacing', 'lineSpacing', 1.0, 3.0, 0.1, '', 1.8);
    addSlider('Word Spacing', 'wordSpacing', 0, 8, 0.5, 'px', 2);
    addSlider('Letter Spacing', 'letterSpacing', 0, 6, 0.5, 'px', 0);

    // Font Weight quick buttons
    const wWrap = document.createElement('div');
    wWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-size:11px;color:#cbd5e1;';
    const wLbl = document.createElement('span');
    wLbl.textContent = 'Font Weight';
    const wRow = document.createElement('div');
    wRow.style.cssText = 'display:flex;gap:5px;';
    const curW = String(s.fontWeight || '400');
    const wBtns = [];
    [['400', 'Normal'], ['500', 'Med'], ['600', 'Semi'], ['700', 'Bold']].forEach(([val, lbl]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = lbl;
      const active = curW === val;
      b.style.cssText = `flex:1;padding:4px 0;border-radius:7px;font-size:11px;font-weight:${val};cursor:pointer;border:1px solid ${active ? '#6366f1' : 'rgba(148,163,184,0.35)'};background:${active ? '#4f46e5' : '#1e293b'};color:#f8fafc;`;
      b.addEventListener('click', () => {
        wBtns.forEach((x) => {
          x.btn.style.background = x.val === val ? '#4f46e5' : '#1e293b';
          x.btn.style.borderColor = x.val === val ? '#6366f1' : 'rgba(148,163,184,0.35)';
        });
        applyLiveFontPatch({ fontWeight: val });
      });
      wBtns.push({ btn: b, val });
      wRow.appendChild(b);
    });
    wWrap.appendChild(wLbl);
    wWrap.appendChild(wRow);
    panel.appendChild(wWrap);

    // Quick Page Theme swatches (Background + Text color)
    const tWrap = document.createElement('div');
    tWrap.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-size:11px;color:#cbd5e1;';
    const tLbl = document.createElement('span');
    tLbl.textContent = 'Page Theme';
    const tRow = document.createElement('div');
    tRow.style.cssText = 'display:flex;gap:6px;';
    [
      ['#ffffff', '#111827', 'White'],
      ['#f5f5dc', '#2c2c2c', 'Cream'],
      ['#fff8d6', '#1f2937', 'Warm'],
      ['#eaf4ff', '#0f172a', 'Blue'],
      ['#1e293b', '#f8fafc', 'Dark'],
    ].forEach(([bg, fg, lbl]) => {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.title = lbl;
      sw.textContent = 'A';
      sw.style.cssText = `flex:1;height:26px;border-radius:7px;border:1px solid rgba(148,163,184,0.5);background:${bg};color:${fg};font-weight:700;font-size:12px;cursor:pointer;`;
      sw.addEventListener('click', () => applyLiveFontPatch({ backgroundColor: bg, textColor: fg }));
      tRow.appendChild(sw);
    });
    tWrap.appendChild(tLbl);
    tWrap.appendChild(tRow);
    panel.appendChild(tWrap);

    // Reset page button
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.textContent = 'Reset Page Font & Theme';
    resetBtn.style.cssText = 'width:100%;padding:6px;border-radius:8px;border:1px solid rgba(148,163,184,0.4);background:#1e293b;color:#e2e8f0;font-size:11px;font-weight:600;cursor:pointer;margin-top:2px;';
    resetBtn.addEventListener('click', () => {
      const off = { ...(state.settings || {}), readingMode: false };
      state.settings = off;
      restoreReadingMode();
      try {
        chrome.storage.local.set({ settings: off });
      } catch { /* ignore */ }
      panel.remove();
    });
    panel.appendChild(resetBtn);

    (document.body || document.documentElement).appendChild(panel);
  }

  function createGazeDot() {
    const parent = document.body || document.documentElement;
    if (!document.getElementById('g2c-gaze-dot')) {
      const gazeDot = document.createElement('div');
      gazeDot.id = 'g2c-gaze-dot';
      gazeDot.className = 'gaze-context-hidden';
      gazeDot.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 16px;
        height: 16px;
        margin: -8px 0 0 -8px;
        border-radius: 50%;
        border: 2.5px solid #10b981;
        background: rgba(16, 185, 129, 0.25);
        box-shadow: 0 0 12px rgba(16, 185, 129, 0.65);
        pointer-events: none;
        z-index: 2147483644;
        transform: translate3d(-100px, -100px, 0);
        transition: transform 0.05s linear;
      `;
      parent.appendChild(gazeDot);
    }

    if (!document.getElementById('g2c-cursor-dot')) {
      const cursorDot = document.createElement('div');
      cursorDot.id = 'g2c-cursor-dot';
      cursorDot.className = 'gaze-context-hidden';
      cursorDot.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 12px;
        height: 12px;
        margin: -6px 0 0 -6px;
        border-radius: 50%;
        border: 2px dashed #6366f1;
        background: rgba(99, 102, 241, 0.14);
        pointer-events: none;
        z-index: 2147483643;
        transform: translate3d(-100px, -100px, 0);
      `;
      parent.appendChild(cursorDot);
    }

    if (!document.getElementById('g2c-eye-word-box')) {
      const eyeBox = document.createElement('div');
      eyeBox.id = 'g2c-eye-word-box';
      eyeBox.className = 'gaze-context-hidden';
      eyeBox.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 0;
        height: 0;
        border-radius: 4px;
        background: rgba(16, 185, 129, 0.22);
        border-bottom: 2.5px solid #10b981;
        pointer-events: none;
        z-index: 2147483641;
        transition: transform 0.06s linear, width 0.06s linear, height 0.06s linear;
      `;
      parent.appendChild(eyeBox);
    }

    if (!document.getElementById('g2c-cursor-word-box')) {
      const cursorBox = document.createElement('div');
      cursorBox.id = 'g2c-cursor-word-box';
      cursorBox.className = 'gaze-context-hidden';
      cursorBox.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 0;
        height: 0;
        border-radius: 4px;
        background: rgba(99, 102, 241, 0.10);
        border: 1.5px dashed rgba(99, 102, 241, 0.78);
        pointer-events: none;
        z-index: 2147483640;
      `;
      parent.appendChild(cursorBox);
    }
  }

  function updateDotElement(id, x, y, visible) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!state.isTracking || !visible) {
      el.classList.add('gaze-context-hidden');
      return;
    }
    el.classList.remove('gaze-context-hidden');
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  function updateWordBox(id, rect) {
    const el = document.getElementById(id);
    if (!el) return;
    if (!state.isTracking || !rect || rect.width <= 0 || rect.height <= 0) {
      el.classList.add('gaze-context-hidden');
      return;
    }
    el.classList.remove('gaze-context-hidden');
    el.style.transform = `translate3d(${Math.round(rect.left - 2)}px, ${Math.round(rect.top - 1)}px, 0)`;
    el.style.width = `${Math.round(rect.width + 4)}px`;
    el.style.height = `${Math.round(rect.height + 2)}px`;
  }

  function hideTrackingOverlays() {
    ['g2c-gaze-dot', 'g2c-cursor-dot', 'g2c-eye-word-box', 'g2c-cursor-word-box'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.add('gaze-context-hidden');
    });
    const fontPanel = document.getElementById('g2c-font-panel');
    if (fontPanel) fontPanel.remove();
    const accOverlay = document.getElementById('g2c-accuracy-overlay');
    if (accOverlay) accOverlay.remove();
  }

  function isExtensionRelay() {
    return typeof chrome !== 'undefined' &&
      Boolean(chrome.runtime && chrome.runtime.id && typeof chrome.runtime.sendMessage === 'function') &&
      !location.protocol.startsWith('chrome-extension:');
  }

  function sendBg(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res || {});
          }
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || 'Extension unreachable' });
      }
    });
  }

  // On-page 9-point eyeball calibration so webcam gaze locks onto exact words
  async function openOnPageCalibration() {
    if (document.getElementById('g2c-calibration-overlay')) return;
    const useRelay = isExtensionRelay();

    if (useRelay) {
      const st = await sendBg({ type: 'GET_EYE_STATUS' });
      if (!st || !st.ready) {
        await sendBg({ type: 'OPEN_EYE_TRACKER' });
        state.lastTrackerError = (st && st.error) || 'Allow camera in the Eyeball Camera window, then click Cal';
        updateStatusPill(calculateReadingMetrics());
        const text = document.getElementById('gaze-context-pill-text');
        if (text) text.textContent = 'Allow camera in popup window, then click Cal';
        return;
      }
      await sendBg({ type: 'EYE_SET_VIEWPORT', width: window.innerWidth, height: window.innerHeight });
      await sendBg({ type: 'CAL_RESET' });
    } else {
      if (!window.EyeTracker) {
        state.lastTrackerError = 'EyeTracker not loaded';
        updateStatusPill(calculateReadingMetrics());
        return;
      }
      if (!state.eyeTrackerActive) {
        await startGazeCollection();
        if (!state.eyeTrackerActive) {
          updateStatusPill(calculateReadingMetrics());
          return;
        }
      }
      window.EyeTracker.resetCalibration();
    }

    const targets = [
      { x: 0.12, y: 0.14, label: 'Top-Left' },
      { x: 0.50, y: 0.14, label: 'Top-Center' },
      { x: 0.88, y: 0.14, label: 'Top-Right' },
      { x: 0.12, y: 0.50, label: 'Mid-Left' },
      { x: 0.50, y: 0.50, label: 'Center' },
      { x: 0.88, y: 0.50, label: 'Mid-Right' },
      { x: 0.12, y: 0.86, label: 'Bottom-Left' },
      { x: 0.50, y: 0.86, label: 'Bottom-Center' },
      { x: 0.88, y: 0.86, label: 'Bottom-Right' },
    ];
    let step = 0;

    const overlay = document.createElement('div');
    overlay.id = 'g2c-calibration-overlay';
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      background: rgba(15, 23, 42, 0.72);
      backdrop-filter: blur(4px);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #f8fafc;
    `;

    const msg = document.createElement('div');
    msg.style.cssText = 'position:fixed;top:24px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.95);padding:10px 18px;border-radius:999px;font-size:13px;font-weight:600;border:1px solid rgba(16,185,129,0.55);white-space:nowrap;';
    msg.textContent = `Look at the green dot and click it (1/${targets.length})`;

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.style.cssText = 'position:fixed;top:24px;right:24px;border:none;border-radius:999px;background:#334155;color:#f8fafc;font-size:12px;font-weight:600;padding:8px 14px;cursor:pointer;';

    const targetBtn = document.createElement('button');
    targetBtn.type = 'button';
    targetBtn.style.cssText = `
      position: fixed;
      width: 34px;
      height: 34px;
      margin: -17px 0 0 -17px;
      border-radius: 50%;
      border: 3px solid #ffffff;
      background: #10b981;
      box-shadow: 0 0 0 8px rgba(16,185,129,0.32), 0 0 24px rgba(16,185,129,0.9);
      cursor: pointer;
    `;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') cleanup();
    };
    const cleanup = () => {
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
    };
    cancelBtn.addEventListener('click', cleanup);
    window.addEventListener('keydown', onKeyDown);

    const placeTarget = () => {
      const t = targets[step];
      targetBtn.style.left = `${Math.round(t.x * window.innerWidth)}px`;
      targetBtn.style.top = `${Math.round(t.y * window.innerHeight)}px`;
      msg.textContent = `Look at the green dot and click it (${step + 1}/${targets.length} · ${t.label})`;
    };

    const recordSample = async (t) => {
      if (useRelay) {
        return sendBg({
          type: 'CAL_RECORD',
          nx: t.x,
          ny: t.y,
          vw: window.innerWidth,
          vh: window.innerHeight,
        });
      }
      return { ok: window.EyeTracker.recordCalibrationPoint(t.x * window.innerWidth, t.y * window.innerHeight) };
    };

    let busy = false;
    targetBtn.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      const t = targets[step];
      const first = await recordSample(t);
      if (!first || !first.ok) {
        busy = false;
        msg.textContent = (first && first.error) || 'Face not detected yet — center your face in the Eyeball Camera window, then click the dot';
        return;
      }
      msg.textContent = `Hold your gaze steady… (${step + 1}/${targets.length})`;
      for (let i = 0; i < 2; i++) {
        await new Promise((r) => setTimeout(r, 80));
        await recordSample(t);
      }
      step += 1;
      busy = false;
      if (step < targets.length) {
        placeTarget();
      } else {
        const fit = useRelay ? await sendBg({ type: 'CAL_FIT' }) : window.EyeTracker.fitCalibration();
        cleanup();
        if (fit && fit.ok) {
          state.isCalibrated = true;
          state.lastCalErrorPx = fit.avgErrorPx;
          state.lastTrackerError = '';
          const text = document.getElementById('gaze-context-pill-text');
          const cvNote = fit.cvErrorPx != null ? ` · CV ±${fit.cvErrorPx}px` : '';
          if (text) text.textContent = `Calibrated (±${fit.avgErrorPx}px${cvNote})`;
          setTimeout(() => updateStatusPill(calculateReadingMetrics()), 2200);
        } else {
          state.lastTrackerError = (fit && fit.error) || 'Calibration failed';
          updateStatusPill(calculateReadingMetrics());
        }
      }
    });

    overlay.appendChild(msg);
    overlay.appendChild(cancelBtn);
    overlay.appendChild(targetBtn);
    (document.body || document.documentElement).appendChild(overlay);
    placeTarget();
  }

  // Held-out 5-point accuracy evaluation on unseen target dots (real eyeball samples only)
  async function openAccuracyTest() {
    if (document.getElementById('g2c-accuracy-overlay')) return;
    const calOpen = document.getElementById('g2c-calibration-overlay');
    if (calOpen) calOpen.remove();

    const useRelay = isExtensionRelay();
    if (useRelay) {
      const st = await sendBg({ type: 'GET_EYE_STATUS' });
      if (!st || !st.ready) {
        await sendBg({ type: 'OPEN_EYE_TRACKER' });
        const text = document.getElementById('gaze-context-pill-text');
        if (text) text.textContent = 'Allow camera & run Cal first, then click Acc';
        return;
      }
      await sendBg({ type: 'EYE_SET_VIEWPORT', width: window.innerWidth, height: window.innerHeight });
    } else if (!state.eyeTrackerActive) {
      const text = document.getElementById('gaze-context-pill-text');
      if (text) text.textContent = 'Turn on Cam & run Cal first, then click Acc';
      return;
    }

    // 5 unseen positions deliberately distinct from the 9 calibration dots
    const targets = [
      { x: 0.28, y: 0.26, label: 'Upper-Left' },
      { x: 0.72, y: 0.26, label: 'Upper-Right' },
      { x: 0.34, y: 0.58, label: 'Mid-Left' },
      { x: 0.66, y: 0.42, label: 'Mid-Right' },
      { x: 0.50, y: 0.72, label: 'Lower-Center' },
    ];
    const samplesPerDot = 5;
    const collected = [];
    let step = 0;
    let busy = false;

    const overlay = document.createElement('div');
    overlay.id = 'g2c-accuracy-overlay';
    overlay.style.cssText = `
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      background: rgba(15, 23, 42, 0.78);
      backdrop-filter: blur(4px);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #f8fafc;
    `;

    const msg = document.createElement('div');
    msg.style.cssText = 'position:fixed;top:24px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,0.96);padding:10px 18px;border-radius:999px;font-size:13px;font-weight:600;border:1px solid rgba(245,158,11,0.65);white-space:nowrap;';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Close';
    cancelBtn.style.cssText = 'position:fixed;top:24px;right:24px;border:none;border-radius:999px;background:#334155;color:#f8fafc;font-size:12px;font-weight:600;padding:8px 14px;cursor:pointer;';

    const targetBtn = document.createElement('button');
    targetBtn.type = 'button';
    targetBtn.style.cssText = `
      position: fixed;
      width: 34px;
      height: 34px;
      margin: -17px 0 0 -17px;
      border-radius: 50%;
      border: 3px solid #ffffff;
      background: #f59e0b;
      box-shadow: 0 0 0 8px rgba(245,158,11,0.32), 0 0 24px rgba(245,158,11,0.9);
      cursor: pointer;
    `;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') cleanup();
    };
    const cleanup = () => {
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
    };
    cancelBtn.addEventListener('click', cleanup);
    window.addEventListener('keydown', onKeyDown);

    const placeTarget = () => {
      const t = targets[step];
      targetBtn.style.left = `${Math.round(t.x * window.innerWidth)}px`;
      targetBtn.style.top = `${Math.round(t.y * window.innerHeight)}px`;
      msg.textContent = `Accuracy Test: stare at the amber dot & click (${step + 1}/${targets.length} · ${t.label})`;
    };

    const showReport = () => {
      targetBtn.remove();
      msg.remove();
      cancelBtn.remove();

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const allSamples = collected.flatMap((d) => d.samples);
      const errors = allSamples.map((s) => s.errPx);
      const xErrs = allSamples.map((s) => Math.abs(s.px - s.tx));
      const yErrs = allSamples.map((s) => Math.abs(s.py - s.ty));

      const avg = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
      const sorted = [...errors].sort((a, b) => a - b);
      const median = sorted.length
        ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
        : 0;

      const meanPx = Math.round(avg(errors));
      const medianPx = Math.round(median);
      const meanX = Math.round(avg(xErrs));
      const meanY = Math.round(avg(yErrs));
      // Approximate visual angle assuming 96 DPI display at 60cm viewing distance
      const approxDeg = Number(((Math.atan2(meanPx * (2.54 / 96), 60) * 180) / Math.PI).toFixed(2));
      const hitPct = (radius) => errors.length
        ? Math.round((errors.filter((e) => e <= radius).length / errors.length) * 100)
        : 0;
      const hit80 = hitPct(80);
      const hit120 = hitPct(120);
      const hit160 = hitPct(160);

      const perDot = collected.map((d) => {
        const predX = Math.round(avg(d.samples.map((s) => s.px)));
        const predY = Math.round(avg(d.samples.map((s) => s.py)));
        const dotErr = Math.round(avg(d.samples.map((s) => s.errPx)));
        return { label: d.label, tx: Math.round(d.tx), ty: Math.round(d.ty), predX, predY, errPx: dotErr };
      });

      const report = {
        timestamp: new Date().toISOString(),
        viewport: { width: vw, height: vh },
        mode: state.isCalibrated ? 'Calibrated' : 'Uncalibrated (Raw)',
        calibrationFitPx: state.lastCalErrorPx,
        targetCount: targets.length,
        sampleCount: allSamples.length,
        meanErrorPx: meanPx,
        medianErrorPx: medianPx,
        meanXErrorPx: meanX,
        meanYErrorPx: meanY,
        approxAngleDeg: approxDeg,
        hitRate80px: hit80,
        hitRate120px: hit120,
        hitRate160px: hit160,
        perDot,
      };
      try {
        chrome.storage.local.set({ lastAccuracyReport: report });
      } catch { /* ignore */ }

      const card = document.createElement('div');
      card.id = 'g2c-accuracy-report';
      card.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        width: min(560px, calc(100vw - 32px));
        max-height: calc(100vh - 48px);
        overflow-y: auto;
        background: #0f172a;
        border: 1px solid rgba(245,158,11,0.55);
        border-radius: 16px;
        padding: 20px;
        box-shadow: 0 24px 60px rgba(0,0,0,0.55);
        display: flex;
        flex-direction: column;
        gap: 14px;
      `;

      const hdr = document.createElement('div');
      hdr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;';
      const title = document.createElement('div');
      title.style.cssText = 'font-size:16px;font-weight:700;color:#fef3c7;';
      title.textContent = 'Held-Out Eyeball Accuracy Report';
      const xBtn = document.createElement('button');
      xBtn.type = 'button';
      xBtn.textContent = '×';
      xBtn.style.cssText = 'border:none;background:none;color:#cbd5e1;font-size:22px;line-height:1;cursor:pointer;';
      xBtn.addEventListener('click', cleanup);
      hdr.appendChild(title);
      hdr.appendChild(xBtn);
      card.appendChild(hdr);

      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:12px;color:#94a3b8;';
      const calPart = state.lastCalErrorPx != null ? ` · Cal fit: ±${state.lastCalErrorPx}px` : '';
      sub.textContent = `${report.mode}${calPart} · ${vw}×${vh}px · ${report.sampleCount} unseen samples`;
      card.appendChild(sub);

      // Summary metrics grid
      const grid = document.createElement('div');
      grid.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:8px;';
      const metricItems = [
        ['Mean Error', `±${meanPx}px`, '#f59e0b'],
        ['Median Error', `±${medianPx}px`, '#fbbf24'],
        ['Approx Angle*', `~${approxDeg}°`, '#38bdf8'],
        ['Hit ≤ 80px', `${hit80}%`, '#10b981'],
        ['Hit ≤ 120px', `${hit120}%`, '#34d399'],
        ['Hit ≤ 160px', `${hit160}%`, '#6ee7b7'],
      ];
      metricItems.forEach(([k, v, col]) => {
        const box = document.createElement('div');
        box.style.cssText = 'background:#1e293b;border-radius:10px;padding:10px;text-align:center;';
        const valEl = document.createElement('div');
        valEl.style.cssText = `font-size:18px;font-weight:700;color:${col};`;
        valEl.textContent = v;
        const lblEl = document.createElement('div');
        lblEl.style.cssText = 'font-size:11px;color:#cbd5e1;margin-top:2px;';
        lblEl.textContent = k;
        box.appendChild(valEl);
        box.appendChild(lblEl);
        grid.appendChild(box);
      });
      card.appendChild(grid);

      // Mini SVG scatter plot showing target vs predicted points
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      const plotW = 480;
      const plotH = 170;
      svg.setAttribute('viewBox', `0 0 ${plotW} ${plotH}`);
      svg.style.cssText = 'width:100%;height:auto;background:#020617;border:1px solid #334155;border-radius:10px;';
      const sx = (px) => Math.max(6, Math.min(plotW - 6, (px / vw) * plotW));
      const sy = (py) => Math.max(6, Math.min(plotH - 6, (py / vh) * plotH));
      perDot.forEach((d) => {
        const line = document.createElementNS(svgNS, 'line');
        line.setAttribute('x1', String(sx(d.tx)));
        line.setAttribute('y1', String(sy(d.ty)));
        line.setAttribute('x2', String(sx(d.predX)));
        line.setAttribute('y2', String(sy(d.predY)));
        line.setAttribute('stroke', '#64748b');
        line.setAttribute('stroke-width', '1.5');
        line.setAttribute('stroke-dasharray', '3 3');
        svg.appendChild(line);

        const tDot = document.createElementNS(svgNS, 'circle');
        tDot.setAttribute('cx', String(sx(d.tx)));
        tDot.setAttribute('cy', String(sy(d.ty)));
        tDot.setAttribute('r', '5');
        tDot.setAttribute('fill', '#f59e0b');
        tDot.setAttribute('stroke', '#fff');
        tDot.setAttribute('stroke-width', '1.2');
        svg.appendChild(tDot);

        const pDot = document.createElementNS(svgNS, 'circle');
        pDot.setAttribute('cx', String(sx(d.predX)));
        pDot.setAttribute('cy', String(sy(d.predY)));
        pDot.setAttribute('r', '4');
        pDot.setAttribute('fill', '#10b981');
        svg.appendChild(pDot);
      });
      card.appendChild(svg);

      const legend = document.createElement('div');
      legend.style.cssText = 'font-size:11px;color:#94a3b8;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;';
      legend.textContent = `Amber = target dot · Emerald = predicted gaze · Mean X: ±${meanX}px, Y: ±${meanY}px`;
      card.appendChild(legend);

      // Per-dot table
      const table = document.createElement('table');
      table.style.cssText = 'width:100%;border-collapse:collapse;font-size:11px;color:#e2e8f0;';
      const thead = document.createElement('tr');
      ['Unseen Target', 'Target (px)', 'Predicted Mean', 'Error'].forEach((h) => {
        const th = document.createElement('th');
        th.style.cssText = 'text-align:left;padding:5px 6px;border-bottom:1px solid #334155;color:#94a3b8;font-weight:600;';
        th.textContent = h;
        thead.appendChild(th);
      });
      table.appendChild(thead);
      perDot.forEach((d) => {
        const tr = document.createElement('tr');
        [d.label, `(${d.tx}, ${d.ty})`, `(${d.predX}, ${d.predY})`, `±${d.errPx}px`].forEach((val, idx) => {
          const td = document.createElement('td');
          td.style.cssText = `padding:5px 6px;border-bottom:1px solid #1e293b;${idx === 3 ? 'font-weight:700;color:#fbbf24;' : ''}`;
          td.textContent = val;
          tr.appendChild(td);
        });
        table.appendChild(tr);
      });
      card.appendChild(table);

      const note = document.createElement('div');
      note.style.cssText = 'font-size:10px;color:#64748b;';
      note.textContent = '*Approximate angular error assumes a 96 DPI display at 60 cm viewing distance. Report saved locally in extension storage.';
      card.appendChild(note);

      // Action buttons
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Copy Report';
      copyBtn.style.cssText = 'border:1px solid #4f46e5;background:#4f46e5;color:#fff;border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;';
      copyBtn.addEventListener('click', () => {
        const lines = [
          'Gaze-to-Context — Held-Out Eyeball Accuracy Report',
          `Date: ${report.timestamp}`,
          `Mode: ${report.mode}${state.lastCalErrorPx != null ? ` (Calibration Fit: ±${state.lastCalErrorPx}px)` : ''}`,
          `Viewport: ${vw}×${vh}px | Samples: ${report.sampleCount} (${targets.length} unseen dots)`,
          `Mean Error: ±${meanPx}px | Median Error: ±${medianPx}px | Mean X: ±${meanX}px | Mean Y: ±${meanY}px`,
          `Approx Angular Error (60cm, 96 DPI): ~${approxDeg}°`,
          `Hit Rate: ≤80px: ${hit80}% | ≤120px: ${hit120}% | ≤160px: ${hit160}%`,
          'Per-dot breakdown:',
          ...perDot.map((d) => `- ${d.label}: target(${d.tx},${d.ty}) -> pred(${d.predX},${d.predY}) | error ±${d.errPx}px`),
        ];
        const summaryText = lines.join('\n');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(summaryText).then(() => {
            copyBtn.textContent = 'Copied!';
            setTimeout(() => { copyBtn.textContent = 'Copy Report'; }, 1800);
          }).catch(() => {
            copyBtn.textContent = 'Copy failed';
          });
        } else {
          copyBtn.textContent = 'Saved locally';
        }
      });

      const rerunBtn = document.createElement('button');
      rerunBtn.type = 'button';
      rerunBtn.textContent = 'Run Again';
      rerunBtn.style.cssText = 'border:1px solid #475569;background:#1e293b;color:#f8fafc;border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;';
      rerunBtn.addEventListener('click', () => {
        cleanup();
        openAccuracyTest();
      });

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = 'Close';
      closeBtn.style.cssText = 'border:1px solid #334155;background:#334155;color:#f8fafc;border-radius:8px;padding:7px 12px;font-size:12px;font-weight:600;cursor:pointer;';
      closeBtn.addEventListener('click', cleanup);

      actions.appendChild(copyBtn);
      actions.appendChild(rerunBtn);
      actions.appendChild(closeBtn);
      card.appendChild(actions);

      overlay.appendChild(card);
    };

    targetBtn.addEventListener('click', async () => {
      if (busy) return;
      const pt = state.lastEyePoint;
      if (!pt || Date.now() - pt.timestamp > 2000) {
        msg.textContent = 'No live eyeball sample yet — center your face in Eyeball Camera, then click the dot';
        return;
      }
      busy = true;
      const t = targets[step];
      const tx = t.x * window.innerWidth;
      const ty = t.y * window.innerHeight;
      const dotSamples = [];

      for (let i = 0; i < samplesPerDot; i++) {
        const cur = state.lastEyePoint;
        if (cur && Number.isFinite(cur.x) && Number.isFinite(cur.y)) {
          dotSamples.push({
            tx,
            ty,
            px: cur.x,
            py: cur.y,
            errPx: Math.hypot(cur.x - tx, cur.y - ty),
          });
        }
        msg.textContent = `Measuring ${t.label}… (${i + 1}/${samplesPerDot})`;
        if (i < samplesPerDot - 1) {
          await new Promise((r) => setTimeout(r, 100));
        }
      }

      if (!dotSamples.length) {
        busy = false;
        msg.textContent = 'Lost face tracking — look at the dot and click again';
        return;
      }

      collected.push({ label: t.label, tx, ty, samples: dotSamples });
      step += 1;
      busy = false;
      if (step < targets.length) {
        placeTarget();
      } else {
        showReport();
      }
    });

    overlay.appendChild(msg);
    overlay.appendChild(cancelBtn);
    overlay.appendChild(targetBtn);
    (document.body || document.documentElement).appendChild(overlay);
    placeTarget();
  }

  function updateStatusPill(metrics) {
    const pill = document.getElementById('gaze-context-status-pill');
    const text = document.getElementById('gaze-context-pill-text');
    const dot = document.getElementById('gaze-context-pill-dot');
    const camBtn = document.getElementById('gaze-context-cam-btn');
    if (!pill || !text) return;
    if (!state.isTracking) {
      pill.classList.add('gaze-context-hidden');
      hideTrackingOverlays();
      return;
    }
    pill.classList.remove('gaze-context-hidden');
    const isWebcam = state.eyeTrackerActive && state.gazeSource === 'webcam';
    if (dot) {
      dot.style.background = isWebcam ? '#10b981' : '#f59e0b';
    }
    if (camBtn) {
      const camOn = state.eyeTrackerActive && state.settings.showCamera !== false;
      camBtn.style.background = camOn ? 'rgba(16,185,129,0.28)' : 'rgba(30,41,59,0.9)';
      camBtn.style.borderColor = camOn ? '#10b981' : 'rgba(148,163,184,0.45)';
    }
    const trimWord = (w) => (w ? (w.length > 16 ? w.slice(0, 15) + '…' : w) : '—');
    const wpm = Math.round(metrics?.wpm || 0);
    const diff = Math.round(state.difficultyScore || 0);
    if (isWebcam) {
      text.textContent = `Eyes: ${trimWord(state.eyeWord)} · Cursor: ${trimWord(state.cursorWord)} · ${wpm} WPM · ${diff}%`;
    } else {
      text.textContent = `Cursor: ${trimWord(state.cursorWord)} · ${wpm} WPM · ${diff}%`;
    }
    pill.title = isWebcam
      ? 'Tracking eyeball gaze (green) and cursor (indigo) simultaneously. Click Cal to calibrate.'
      : state.lastTrackerError
        ? `Cursor active; eyeball camera unavailable: ${state.lastTrackerError}`
        : 'Cursor active — click Cam to enable eyeball tracking';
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
      case 'PING':
        sendResponse({ ok: true, isTracking: state.isTracking });
        break;
      case 'TRACKING_STARTED':
        state.isCalibrated = Boolean(message.calibration || state.baseline);
        if (message.baseline) state.baseline = message.baseline;
        if (message.userId) state.userId = message.userId;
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
        state.userId = message.userId || state.userId || 'anonymous';
        startTracking();
        sendResponse({ success: true });
        break;
      case 'START_CALIBRATION':
        openOnPageCalibration();
        sendResponse({ success: true, mode: 'on-page-9pt' });
        break;
      case 'EYE_GAZE': {
        if (!state.isTracking) {
          sendResponse({ ok: false });
          break;
        }
        state.eyeTrackerActive = true;
        state.gazeSource = 'webcam';
        state.lastTrackerError = '';
        const x = Number(message.nx) * window.innerWidth;
        const y = Number(message.ny) * window.innerHeight;
        if (Number.isFinite(x) && Number.isFinite(y)) {
          const ts = message.timestamp || Date.now();
          state.lastEyePoint = { x, y, timestamp: ts };
          processGazeData({ x, y, kalmanApplied: Boolean(message.kalmanApplied) }, ts, 'eye');
        }
        sendResponse({ ok: true });
        break;
      }
      case 'EYE_STATUS':
        if (message.ready) {
          state.eyeTrackerActive = true;
          state.gazeSource = 'webcam';
          state.lastTrackerError = '';
        } else if (message.error) {
          state.eyeTrackerActive = false;
          state.gazeSource = 'pointer';
          state.lastTrackerError = message.error;
          updateDotElement('g2c-gaze-dot', -100, -100, false);
          updateWordBox('g2c-eye-word-box', null);
        }
        updateStatusPill(calculateReadingMetrics());
        sendResponse({ ok: true });
        break;
      case 'UPDATE_SETTINGS':
        chrome.storage.local.get(['settings'], (result) => {
          state.settings = { ...(result.settings || {}), ...(message.settings || {}) };
          applyReadingSettings(state.settings);
          if (!isExtensionRelay() && window.EyeTracker && state.eyeTrackerActive) {
            window.EyeTracker.setPreviewVisible(state.settings.showCamera !== false);
          }
        });
        sendResponse({ success: true });
        break;
      default:
        sendResponse({ error: 'Unknown message type' });
    }
  }

  // Start tracking on any website (tries webcam iris tracker first, seamlessly
  // falls back to 60fps Kalman-filtered Pointer Gaze if camera or CDN is blocked)
  function startTracking() {
    if (state.isTracking) return;

    state.isTracking = true;
    state.readingStartTime = Date.now();
    state.wordsRead = 0;
    state.regressions = 0;
    state.gazeData = [];
    state.fixationHistory = [];
    state.difficultyScores = [];

    createStatusPill();
    updateStatusPill({ wpm: 0 });

    // Always attach Pointer Gaze fallback so tracking works on 100% of websites
    attachPointerTracking();

    // Start webcam iris tracking in isolated world when EyeTracker is loaded
    startGazeCollection();

    // Start 2-second difficulty & stats monitoring immediately
    startDifficultyMonitoring();

    // Apply reading mode preferences on this website
    chrome.storage.local.get(['settings', 'userState'], (result) => {
      const saved = result.settings ||
        (result.userState && result.userState.settings) || null;
      if (saved) {
        state.settings = saved;
        applyReadingSettings(saved);
        if (window.EyeTracker && state.eyeTrackerActive) {
          window.EyeTracker.setPreviewVisible(saved.showCamera !== false);
        }
      }
    });
  }

  function onPointerMove(e) {
    if (!state.isTracking) return;
    const raw = { x: e.clientX, y: e.clientY, timestamp: Date.now() };
    state.lastPointerPoint = raw;
    // Always track cursor dot & cursor word independently alongside eyeball tracking
    const smoothedCursor = applyKalmanFilter(raw, 'cursorKalman');
    updateDotElement('g2c-cursor-dot', smoothedCursor.x, smoothedCursor.y, true);
    mapPointToText(smoothedCursor, 'cursor');
    // Only feed cursor into primary reading/difficulty data when webcam isn't active
    if (!state.eyeTrackerActive) {
      processGazeData(raw, raw.timestamp, 'cursor');
    }
  }

  function attachPointerTracking() {
    if (state.pointerListenerAttached) return;
    state.pointerListenerAttached = true;
    window.addEventListener('mousemove', onPointerMove, { passive: true });
  }

  async function startGazeCollection() {
    // On external websites inside Chrome MV3, eyeball tracking runs in the dedicated
    // extension-origin Eyeball Camera window and streams live EYE_GAZE messages here,
    // bypassing every website's CSP, isolated-world split, and Permissions-Policy.
    if (isExtensionRelay()) {
      await sendBg({ type: 'EYE_SET_VIEWPORT', width: window.innerWidth, height: window.innerHeight });
      const st = await sendBg({ type: 'GET_EYE_STATUS' });
      if (st && st.ready) {
        state.eyeTrackerActive = true;
        state.gazeSource = 'webcam';
        state.lastTrackerError = '';
      } else {
        state.eyeTrackerActive = false;
        state.gazeSource = 'pointer';
        state.lastTrackerError = (st && st.error) || 'Open Eyeball Camera window & allow webcam';
      }
      updateStatusPill(calculateReadingMetrics());
      return;
    }

    const tracker = window.EyeTracker;
    if (!tracker) {
      state.eyeTrackerActive = false;
      state.gazeSource = 'pointer';
      return;
    }

    try {
      tracker.onGaze((data, timestamp) => {
        if (data && state.isTracking) {
          state.lastEyePoint = { x: data.x, y: data.y, timestamp: timestamp || Date.now() };
          processGazeData(data, timestamp || Date.now(), 'eye');
        }
      });
      tracker.setPreviewVisible(!state.settings || state.settings.showCamera !== false);
      await tracker.begin();
      if (state.isTracking) {
        state.eyeTrackerActive = true;
        state.gazeSource = 'webcam';
        state.lastTrackerError = '';
        updateStatusPill(calculateReadingMetrics());
      } else {
        tracker.pause();
      }
    } catch (err) {
      // Camera denied or unavailable on this site -> stay on Cursor tracking seamlessly and expose reason
      state.eyeTrackerActive = false;
      state.gazeSource = 'pointer';
      state.lastTrackerError = (err && err.message) || 'Camera unavailable on this site';
      updateDotElement('g2c-gaze-dot', -100, -100, false);
      updateWordBox('g2c-eye-word-box', null);
      console.warn('Gaze-to-Context webcam tracker unavailable, cursor tracking remains active:', state.lastTrackerError);
      updateStatusPill(calculateReadingMetrics());
    }
  }

  // Process gaze data (source: 'eye' | 'cursor')
  function processGazeData(data, timestamp, source = 'eye') {
    const gazePoint = {
      x: data.x,
      y: data.y,
      timestamp: timestamp,
    };

    const filterKey = source === 'eye' ? 'eyeKalman' : 'cursorKalman';
    const smoothed = data && data.kalmanApplied
      ? gazePoint
      : applyKalmanFilter(gazePoint, filterKey);
    if (source === 'eye') {
      updateDotElement('g2c-gaze-dot', smoothed.x, smoothed.y, true);
    }

    // Store gaze data for reading & difficulty scoring (prioritizes eyeball tracking)
    state.gazeData.push({ ...smoothed, source });
    if (state.gazeData.length > 100) {
      state.gazeData.shift();
    }

    // Detect fixations on the active source stream only (never mix eye & cursor)
    detectFixation(smoothed, source);

    // Map eye gaze to exact word & sentence on any website
    if (source === 'eye') {
      mapPointToText(smoothed, 'eye');
    }
  }

  // Real 2D constant-velocity Kalman filter [x, y, vx, vy] with covariance & adaptive saccade gate
  function applyKalmanFilter(gazePoint, key = 'eyeKalman') {
    const ts = gazePoint.timestamp || Date.now();
    if (!state[key] || !state[key].P) {
      state[key] = {
        x: gazePoint.x,
        y: gazePoint.y,
        vx: 0,
        vy: 0,
        P00: 10, P02: 0, P22: 50,
        P11: 10, P13: 0, P33: 50,
        lastTs: ts,
        P: true,
      };
      return gazePoint;
    }

    const k = state[key];
    const dt = Math.max(0.008, Math.min(0.25, (ts - k.lastTs) / 1000));
    k.lastTs = ts;

    const px = k.x + k.vx * dt;
    const py = k.y + k.vy * dt;
    const pvx = k.vx * 0.85;
    const pvy = k.vy * 0.85;

    const innovX = gazePoint.x - px;
    const innovY = gazePoint.y - py;
    const isSaccade = Math.hypot(innovX, innovY) > 110;
    const qBase = key === 'eyeKalman' ? 0.15 : 0.8;
    const rBase = key === 'eyeKalman' ? 16.0 : 4.0;
    const q = isSaccade ? qBase * 18 : qBase;
    const r = isSaccade ? rBase * 0.2 : rBase;

    const P00 = k.P00 + 2 * dt * k.P02 + dt * dt * k.P22 + q;
    const P02 = k.P02 + dt * k.P22;
    const P22 = k.P22 + q * 4;
    const P11 = k.P11 + 2 * dt * k.P13 + dt * dt * k.P33 + q;
    const P13 = k.P13 + dt * k.P33;
    const P33 = k.P33 + q * 4;

    const Sx = P00 + r;
    const Kx0 = P00 / Sx;
    const Kx2 = P02 / Sx;
    const Sy = P11 + r;
    const Ky1 = P11 / Sy;
    const Ky3 = P13 / Sy;

    k.x = px + Kx0 * innovX;
    k.y = py + Ky1 * innovY;
    k.vx = pvx + Kx2 * innovX;
    k.vy = pvy + Ky3 * innovY;
    k.P00 = (1 - Kx0) * P00;
    k.P02 = (1 - Kx0) * P02;
    k.P22 = -Kx2 * P02 + P22;
    k.P11 = (1 - Ky1) * P11;
    k.P13 = (1 - Ky1) * P13;
    k.P33 = -Ky3 * P13 + P33;

    return { x: k.x, y: k.y, timestamp: ts };
  }

  // Detect fixation on a single source stream (separates eyeball vs cursor)
  function detectFixation(gazePoint, source = 'eye') {
    const fixationWindow = state.gazeData.filter(p => p.source === source).slice(-10);

    if (fixationWindow.length < 5) return;

    const lastPoints = fixationWindow.slice(-5);
    const avgX = lastPoints.reduce((sum, p) => sum + p.x, 0) / lastPoints.length;
    const avgY = lastPoints.reduce((sum, p) => sum + p.y, 0) / lastPoints.length;

    const isStable = lastPoints.every(p =>
      Math.hypot(p.x - avgX, p.y - avgY) < CONFIG.SACCADE_THRESHOLD
    );

    if (isStable) {
      const duration = lastPoints[lastPoints.length - 1].timestamp - lastPoints[0].timestamp;

      if (duration >= CONFIG.FIXATION_THRESHOLD) {
        state.fixationHistory.push({
          x: avgX,
          y: avgY,
          duration: duration,
          source,
          timestamp: Date.now(),
        });

        if (state.fixationHistory.length > 50) {
          state.fixationHistory.shift();
        }
      }
    }
  }

  // Map eyeball or cursor coordinates to exact word, sentence, and highlight rect
  function mapPointToText(point, source = 'eye') {
    const element = document.elementFromPoint(point.x, point.y);
    if (!element || isReadingModeUI(element)) {
      if (source === 'eye') updateWordBox('g2c-eye-word-box', null);
      else updateWordBox('g2c-cursor-word-box', null);
      return;
    }

    const info = getWordAndSentenceAtPoint(point.x, point.y, element);
    let changed = false;

    if (source === 'eye') {
      updateWordBox('g2c-eye-word-box', info.wordRect || null);
      if (info.word && info.word !== state.eyeWord) {
        state.eyeWord = info.word;
        state.currentWord = info.word;
        state.wordsRead++;
        changed = true;
      }
      if (info.sentence) {
        state.eyeSentence = info.sentence;
        state.currentSentence = info.sentence;
        state.currentElement = info.element || element;
      }
    } else {
      updateWordBox('g2c-cursor-word-box', info.wordRect || null);
      if (info.word && info.word !== state.cursorWord) {
        state.cursorWord = info.word;
        if (!state.eyeTrackerActive) {
          state.currentWord = info.word;
          state.wordsRead++;
        }
        changed = true;
      }
      if (info.sentence) {
        state.cursorSentence = info.sentence;
        if (!state.eyeTrackerActive) {
          state.currentSentence = info.sentence;
          state.currentElement = info.element || element;
        }
      }
    }

    if (changed) {
      updateStatusPill(calculateReadingMetrics());
    }
  }

  // Extract the exact word, bounding rect & surrounding sentence under (x, y)
  function getWordAndSentenceAtPoint(x, y, fallbackEl) {
    let textNode = null;
    let offset = 0;

    if (document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(x, y);
      if (range && range.startContainer && range.startContainer.nodeType === Node.TEXT_NODE) {
        textNode = range.startContainer;
        offset = range.startOffset;
      }
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos && pos.offsetNode && pos.offsetNode.nodeType === Node.TEXT_NODE) {
        textNode = pos.offsetNode;
        offset = pos.offset;
      }
    }

    if (!textNode || !textNode.textContent) {
      return { word: null, wordRect: null, sentence: '', element: fallbackEl };
    }

    const full = textNode.textContent;
    let start = offset;
    let end = offset;
    while (start > 0 && /[\w'-]/.test(full[start - 1])) start--;
    while (end < full.length && /[\w'-]/.test(full[end])) end++;
    const word = full.slice(start, end).trim() || null;

    let wordRect = null;
    if (word && end > start) {
      try {
        const wRange = document.createRange();
        wRange.setStart(textNode, start);
        wRange.setEnd(textNode, end);
        const r = wRange.getBoundingClientRect();
        if (r && r.width > 0 && r.height > 0) wordRect = r;
      } catch { /* ignore invalid range */ }
    }

    const parent = textNode.parentElement && !isReadingModeUI(textNode.parentElement)
      ? (textNode.parentElement.closest('p, li, blockquote, td, h1, h2, h3, h4, article, section') || textNode.parentElement)
      : fallbackEl;

    let sentence = '';
    if (parent && parent.textContent) {
      const block = parent.textContent.replace(/\s+/g, ' ').trim();
      if (block.length <= 420) {
        sentence = block;
      } else if (word) {
        const idx = block.indexOf(word);
        if (idx !== -1) {
          const before = block.slice(0, idx);
          const after = block.slice(idx);
          const sStart = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '));
          const mEnd = after.search(/[.!?]\s|[.!?]$/);
          sentence = block.slice(sStart === -1 ? Math.max(0, idx - 120) : sStart + 2, mEnd === -1 ? Math.min(block.length, idx + 200) : idx + mEnd + 1).trim();
        }
      }
    }

    return { word, wordRect, sentence: sentence.slice(0, 400), element: parent };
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
            'Backend unreachable — start it with: npm run dev',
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

  // Local fallback score so tracking & live stats still work when backend is offline
  function computeLocalDifficulty(metrics) {
    const pbfd = Number(state.baseline?.pbfd || 220);
    const pbr = Number(state.baseline?.pbr || 0.12);
    const pbrs = Number(state.baseline?.pbrs || 180);
    const fixZ = Math.abs((metrics.avgFixationDuration - pbfd) / Math.max(50, pbfd * 0.25));
    const regZ = Math.abs((metrics.regressionRate - pbr) / 0.1);
    const spdZ = Math.abs((pbrs - Math.min(metrics.wpm, pbrs * 2)) / 30);
    return Math.round(Math.min(100, Math.max(0, (0.5 * fixZ + 0.3 * regZ + 0.2 * spdZ) * 20)));
  }

  // Start difficulty monitoring (runs immediately on every website, calibrated or not)
  function startDifficultyMonitoring() {
    if (monitorInterval) return;
    monitorInterval = setInterval(async () => {
      if (!state.isTracking) return;

      const metrics = calculateReadingMetrics();
      let score = null;

      try {
        const response = await chrome.runtime.sendMessage({
          type: 'GET_DIFFICULTY_SCORE',
          userId: state.userId || 'anonymous',
          gazeData: state.gazeData,
          textContent: (state.currentSentence || document.body.innerText || '').substring(0, 5000),
        });
        if (response && response.difficultyScore !== undefined) {
          score = Number(response.difficultyScore);
        }
      } catch { /* fall through to local scorer */ }

      if (score === null && state.gazeData.length >= 4) {
        score = computeLocalDifficulty(metrics);
      }

      if (score !== null) {
        state.difficultyScore = score;
        state.difficultyScores.push(Math.round(score));
        if (state.difficultyScores.length > 500) state.difficultyScores.shift();

        recordDifficultWord(state.currentWord, score);

        const aiEnabled = state.settings.autoAssist !== false && state.settings.aiAssistance !== false;
        const threshold = Number(state.settings.difficultyThreshold || CONFIG.DIFFICULTY_INTERVENTION);
        const highlightOn = state.settings.highlightText !== false && state.settings.highlight !== false;

        if (score >= Math.max(75, threshold) && aiEnabled && Date.now() - state.lastAutoAssistTime > 12000) {
          state.lastAutoAssistTime = Date.now();
          triggerIntervention(false);
        } else if (score > CONFIG.DIFFICULTY_CONFUSION && highlightOn) {
          highlightDifficultText();
        } else if (score > CONFIG.DIFFICULTY_HIGH) {
          showSubtleIndicator();
        }
      }

      publishLiveStats(metrics, state.difficultyScore);
      updateStatusPill(metrics);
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

    // Regression rate: true backward saccade (> SACCADE_THRESHOLD left) on the SAME line
    // (ignores micro-jitter and normal line-wraps where y jumps down to the next line)
    let regressionCount = 0;
    for (let i = 1; i < recentFixations.length; i++) {
      const dx = recentFixations[i].x - recentFixations[i - 1].x;
      const dy = Math.abs(recentFixations[i].y - recentFixations[i - 1].y);
      if (dx < -CONFIG.SACCADE_THRESHOLD && dy < 40) {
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

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  // Trigger AI intervention (manual=true from the floating pill Help button)
  async function triggerIntervention(manual = false) {
    if (!manual && state.assistanceVisible) return;

    const sentence = getCurrentSentence();
    if (!sentence) return;

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'GET_AI_ASSISTANCE',
        userId: state.userId || 'anonymous',
        difficultyScore: Math.max(state.difficultyScore, manual ? 85 : state.difficultyScore),
        sentence: sentence,
        gazeMetrics: calculateReadingMetrics(),
      });

      if (response && response.assistance) {
        showAssistance(response.assistance);
        return;
      }
    } catch { /* fall through to lightweight local help */ }

    const longWords = [...new Set((sentence.match(/\b[a-zA-Z]{8,}\b/g) || []).slice(0, 4))];
    showAssistance({
      simplification: sentence.length > 120 ? sentence.slice(0, 120).trim() + '…' : sentence,
      terms: longWords.map((w) => ({ word: w, definition: `Key ${w.length}-letter term — break into smaller syllables.` })),
      contextClue: longWords.length
        ? `Notice the words around "${longWords[0]}" to infer its meaning.`
        : 'Read the sentence one clause at a time.',
      visualSuggestion: 'Try turning on the Dyslexia-Friendly Preset in Settings for wider spacing.',
    });
  }

  // Get the sentence currently under gaze (or selected text fallback)
  function getCurrentSentence() {
    const sel = window.getSelection();
    if (sel && sel.toString().trim().length > 5) {
      return sel.toString().trim().slice(0, 400);
    }
    if (state.currentSentence && state.currentSentence.length > 5) {
      return state.currentSentence;
    }
    const p = document.querySelector('article p, main p, p');
    return p && p.textContent ? p.textContent.replace(/\s+/g, ' ').trim().slice(0, 320) : '';
  }

  // Show assistance overlay safely
  function showAssistance(data) {
    const overlay = document.getElementById('gaze-context-overlay');
    if (!overlay) return;

    const content = overlay.querySelector('.gaze-context-content');
    content.innerHTML = `
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Difficulty Level</div>
        <div class="gaze-context-difficulty-indicator ${getDifficultyClass(state.difficultyScore)}">
          ${escapeHtml(getDifficultyLabel(state.difficultyScore))}
        </div>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Simplified Version</div>
        <p>${escapeHtml(data.simplification || 'No simplification available.')}</p>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Key Terms</div>
        <p>${formatTerms(data.terms) || 'No complex terms detected.'}</p>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Context Clue</div>
        <p>${escapeHtml(data.contextClue || 'No context clue available.')}</p>
      </div>
      
      <div class="gaze-context-section">
        <div class="gaze-context-section-title">Visual Aid</div>
        <div class="gaze-context-visual">${escapeHtml(data.visualSuggestion || 'No visual aid available.')}</div>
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

  // Highlight difficult text safely across arbitrary websites
  function highlightDifficultText() {
    document.querySelectorAll('.gaze-context-highlight').forEach(el => {
      el.classList.remove('gaze-context-highlight');
    });

    if (state.currentElement && !isReadingModeUI(state.currentElement)) {
      state.currentElement.classList.add('gaze-context-highlight');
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
      el.closest('#gaze-context-overlay, [id^="gaze-context"], [id^="g2c-"], [class*="gaze-context"]'));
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
    if (['400', '500', '600', '700'].includes(String(settings.fontWeight))) {
      rules.push(`font-weight: ${String(settings.fontWeight)};`);
    }
    const typography = rules.map(r => r.replace(/;$/, '') + ' !important;').join(' ');
    
    let css = '';
    if (settings.backgroundColor) {
      css += `html, body { background-color: ${settings.backgroundColor} !important; }\n`;
    }
    // Dark backgrounds automatically get light text unless the user picked a color
    const textColor = settings.textColor ||
      (isDarkColor(settings.backgroundColor) ? '#f5f5f5' : null);
    const uiExclude = ':not(#gaze-context-overlay):not(#gaze-context-overlay *):not([id^="gaze-context"]):not([id^="gaze-context"] *):not([id^="g2c-"]):not([id^="g2c-"] *):not([class*="gaze-context"]):not([class*="gaze-context"] *)';
    if (textColor) {
      css += `html, body { color: ${textColor} !important; }\n`;
      css += `body :is(${READING_TEXT_SELECTOR}, ${READING_HEADING_SELECTOR})${uiExclude} { color: ${textColor} !important; }\n`;
    }
    if (typography) {
      css += `html, body { ${typography} }\n`;
      // Apply to reading text so the settings work even when sites set their own sizes...
      css += `body :is(${READING_TEXT_SELECTOR})${uiExclude} { ${typography} }\n`;
      // ...but headings keep their own size, only the typeface/spacing is unified
      const headingRules = rules.filter(r => !r.startsWith('font-size:'))
        .map(r => r.replace(/;$/, '') + ' !important;').join(' ');
      if (headingRules) css += `body :is(${READING_HEADING_SELECTOR})${uiExclude} { ${headingRules} }\n`;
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
    return terms
      .map((t) => `<span class="gaze-context-term">${escapeHtml(t.word)}</span>: ${escapeHtml(t.definition)}`)
      .join('<br>');
  }

  function saveSessionData() {
    if (state.wordsRead < 1 && state.difficultyScores.length === 0) return;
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
      userId: state.userId || 'anonymous',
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
        title: document.title || window.location.hostname || 'Web Page',
        url: window.location.href,
      },
    };

    state.difficultyScores = [];

    try {
      const sent = chrome.runtime.sendMessage(payload);
      if (sent && typeof sent.catch === 'function') sent.catch(() => {});
    } catch { /* service worker unavailable */ }
  }

  // Stop tracking
  function stopTracking(options = {}) {
    if (!state.isTracking) return;
    state.isTracking = false;

    if (monitorInterval) {
      clearInterval(monitorInterval);
      monitorInterval = null;
    }

    if (window.EyeTracker && state.eyeTrackerActive) {
      try { window.EyeTracker.pause(); } catch { /* ignore */ }
      state.eyeTrackerActive = false;
    } else if (window.webgazer) {
      try { window.webgazer.pause(); } catch { /* ignore */ }
    }

    hideTrackingOverlays();
    const calOverlay = document.getElementById('g2c-calibration-overlay');
    if (calOverlay) calOverlay.remove();
    updateStatusPill({ wpm: 0 });
    if (!options.skipSave) {
      saveSessionData();
    }
  }

  // Initialize when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
