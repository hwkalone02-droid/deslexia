// Dedicated Extension-Origin Eyeball Tracker Window
// Runs @mediapipe/tasks-vision FaceLandmarker inside chrome-extension://<id> so
// external website CSP, isolated-world splits, and Permissions-Policy headers
// can never block eyeball tracking or calibration.
(function () {
  'use strict';

  const statusBadge = document.getElementById('status-badge');
  const hintText = document.getElementById('hint-text');
  const camSlot = document.getElementById('cam-slot');
  const retryBtn = document.getElementById('retry-btn');
  const resetCalBtn = document.getElementById('reset-cal-btn');

  let port = null;
  let lastSendAt = 0;
  let isActive = false;
  let lastError = '';

  function setBadge(label, live) {
    if (!statusBadge) return;
    statusBadge.textContent = label;
    statusBadge.classList.toggle('live', Boolean(live));
  }

  function connectPort() {
    if (port) return port;
    try {
      port = chrome.runtime.connect({ name: 'g2c-eye-tracker' });
      port.onMessage.addListener(handleCommand);
      port.onDisconnect.addListener(() => {
        port = null;
        setTimeout(() => {
          if (isActive) connectPort();
        }, 400);
      });
    } catch (err) {
      console.warn('Could not connect tracker port:', err);
    }
    return port;
  }

  function post(msg) {
    const p = connectPort();
    if (!p) return;
    try {
      p.postMessage(msg);
    } catch { /* ignore disconnected port */ }
  }

  function dockPreviewBox() {
    const box = document.getElementById('g2c-cam-preview');
    if (box && camSlot && box.parentElement !== camSlot) {
      camSlot.innerHTML = '';
      camSlot.appendChild(box);
      const closeBtn = box.querySelector('button[title="Hide camera preview"]');
      if (closeBtn) closeBtn.style.display = 'none';
    }
  }

  function handleCommand(msg) {
    if (!msg || !msg.type) return;
    const tracker = window.EyeTracker;
    if (!tracker) return;

    switch (msg.type) {
      case 'SET_VIEWPORT':
        tracker.setViewportSize(msg.width, msg.height);
        break;
      case 'CAL_RESET':
        tracker.resetCalibration();
        post({ type: 'CAL_RESPONSE', requestId: msg.requestId, ok: true });
        break;
      case 'CAL_RECORD': {
        if (msg.vw && msg.vh) tracker.setViewportSize(msg.vw, msg.vh);
        const vw = tracker.targetWidth || window.screen.availWidth || 1280;
        const vh = tracker.targetHeight || window.screen.availHeight || 800;
        const sx = msg.nx != null ? Number(msg.nx) * vw : Number(msg.x);
        const sy = msg.ny != null ? Number(msg.ny) * vh : Number(msg.y);
        const ok = tracker.recordCalibrationPoint(sx, sy);
        post({
          type: 'CAL_RESPONSE',
          requestId: msg.requestId,
          ok,
          faceDetected: tracker.faceDetected,
          sampleCount: tracker.samples.length,
        });
        break;
      }
      case 'CAL_FIT': {
        const fit = tracker.fitCalibration();
        post({ type: 'CAL_RESPONSE', requestId: msg.requestId, ...fit });
        if (fit && fit.ok) {
          hintText.textContent = `Calibrated (±${fit.avgErrorPx}px) across all websites!`;
        }
        break;
      }
      case 'GET_STATUS':
        post({
          type: 'EYE_STATUS',
          ready: isActive && tracker.isReady(),
          faceDetected: tracker.faceDetected,
          calibrated: tracker.isCalibrated(),
          error: lastError,
        });
        break;
      case 'STOP_ENGINE':
        tracker.stop();
        window.close();
        break;
      default:
        break;
    }
  }

  async function startEngine() {
    const tracker = window.EyeTracker;
    if (!tracker) {
      setBadge('Error', false);
      hintText.textContent = 'EyeTracker script missing.';
      return;
    }

    tracker.setViewportSize(window.screen.availWidth || 1440, window.screen.availHeight || 900);
    setBadge('Starting…', false);
    lastError = '';

    tracker.onStatus((s) => {
      if (s.phase === 'error') {
        setBadge('Blocked', false);
        lastError = s.message || 'Camera blocked';
        hintText.textContent = lastError;
        post({ type: 'EYE_STATUS', ready: false, faceDetected: false, calibrated: false, error: lastError });
      } else if (s.phase === 'noface') {
        setBadge('No face', false);
      } else if (s.phase === 'tracking' || s.phase === 'ready') {
        setBadge(tracker.isCalibrated() ? 'Calibrated' : 'Live', true);
      }
    });

    tracker.onGaze((data, timestamp) => {
      const now = Date.now();
      if (now - lastSendAt < 33) return; // ~30fps relay keeps CPU light
      lastSendAt = now;

      const vw = tracker.targetWidth || window.screen.availWidth || 1280;
      const vh = tracker.targetHeight || window.screen.availHeight || 800;
      const nx = data.nx != null ? data.nx : data.x / vw;
      const ny = data.ny != null ? data.ny : data.y / vh;

      setBadge(data.calibrated ? 'Calibrated' : 'Live', true);
      post({
        type: 'EYE_GAZE',
        nx,
        ny,
        calibrated: Boolean(data.calibrated),
        kalmanApplied: Boolean(data.kalmanApplied),
        faceDetected: true,
        timestamp: timestamp || now,
      });
    });

    try {
      tracker.setPreviewVisible(true);
      await tracker.begin();
      dockPreviewBox();
      isActive = true;
      lastError = '';
      setBadge(tracker.isCalibrated() ? 'Calibrated' : 'Live', true);
      hintText.textContent = 'Live eyeball tracking active — keep this small window open while reading.';
      post({
        type: 'EYE_STATUS',
        ready: true,
        faceDetected: tracker.faceDetected,
        calibrated: tracker.isCalibrated(),
        error: '',
      });
    } catch (err) {
      isActive = false;
      lastError = (err && err.message) || 'Camera access blocked';
      dockPreviewBox();
      setBadge('Camera off', false);
      hintText.textContent = lastError;
      post({
        type: 'EYE_STATUS',
        ready: false,
        faceDetected: false,
        calibrated: false,
        error: lastError,
      });
    }
  }

  retryBtn.addEventListener('click', () => startEngine());
  resetCalBtn.addEventListener('click', () => {
    if (window.EyeTracker) window.EyeTracker.resetCalibration();
    hintText.textContent = 'Calibration cleared. Click Cal on any website to re-calibrate.';
  });

  const heartbeatTimer = setInterval(() => {
    if (window.EyeTracker && isActive) {
      post({
        type: 'EYE_STATUS',
        ready: window.EyeTracker.isReady(),
        faceDetected: window.EyeTracker.faceDetected,
        calibrated: window.EyeTracker.isCalibrated(),
        error: lastError,
      });
    }
  }, 15000);

  window.addEventListener('beforeunload', () => {
    clearInterval(heartbeatTimer);
    if (window.EyeTracker) window.EyeTracker.stop();
  });

  connectPort();
  startEngine();
})();
