/**
 * Gaze-to-Context Real Webcam Iris Eye Tracker
 * Replaces legacy WebGazer TFHub model URLs (which now return HTTP 404)
 * with Google's official @mediapipe/tasks-vision FaceLandmarker (478 3D
 * landmarks including both iris centers) + Ridge Regression screen mapping
 * + 2D Kalman smoothing + live video/iris overlay preview.
 */
(function () {
  'use strict';

  const CDN_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs';
  const CDN_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
  const CDN_MODEL_URL =
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task';

  const isExtensionContext =
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime && chrome.runtime.id && typeof chrome.runtime.getURL === 'function');

  const LOCAL_BUNDLE_URL = isExtensionContext
    ? chrome.runtime.getURL('lib/mediapipe/vision_bundle.mjs')
    : '/lib/mediapipe/vision_bundle.mjs';
  const LOCAL_WASM_URL = isExtensionContext
    ? chrome.runtime.getURL('lib/mediapipe/wasm')
    : '/lib/mediapipe/wasm';
  const LOCAL_MODEL_URL = isExtensionContext
    ? chrome.runtime.getURL('lib/mediapipe/face_landmarker.task')
    : '/lib/mediapipe/face_landmarker.task';

  const STORAGE_KEY = 'g2c:eye-calibration-v3';

  // ---- Small linear algebra helpers for Ridge Regression ----
  function solveLinearSystem(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      let maxRow = col;
      for (let r = col + 1; r < n; r++) {
        if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
      }
      if (maxRow !== col) {
        [M[col], M[maxRow]] = [M[maxRow], M[col]];
      }
      const pivot = M[col][col];
      if (Math.abs(pivot) < 1e-10) continue;
      for (let j = col; j <= n; j++) M[col][j] /= pivot;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const factor = M[r][col];
        for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
      }
    }
    return M.map((row) => row[n]);
  }

  // Z-score standardize non-intercept features before Ridge solve so small-amplitude
  // eyeball movements never get crushed toward zero by the regularization penalty.
  function fitRidge(samples, targetKey, lambda = 0.15) {
    if (!samples.length) return null;
    const p = samples[0].features.length;
    const n = samples.length;
    const means = new Array(p).fill(0);
    const stds = new Array(p).fill(1);

    for (let j = 1; j < p; j++) {
      let sum = 0;
      for (const s of samples) sum += s.features[j];
      means[j] = sum / n;
      let varSum = 0;
      for (const s of samples) {
        const d = s.features[j] - means[j];
        varSum += d * d;
      }
      const sd = Math.sqrt(varSum / n);
      stds[j] = sd > 1e-6 ? sd : 1;
    }

    const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
    const Xty = new Array(p).fill(0);

    for (const s of samples) {
      const z = new Array(p);
      z[0] = 1;
      for (let j = 1; j < p; j++) z[j] = (s.features[j] - means[j]) / stds[j];
      const y = s[targetKey];
      for (let i = 0; i < p; i++) {
        Xty[i] += z[i] * y;
        for (let j = 0; j < p; j++) {
          XtX[i][j] += z[i] * z[j];
        }
      }
    }
    // Regularize standardized non-intercept terms proportionally to sample count
    const effLambda = lambda * Math.max(1, n / 9);
    for (let i = 1; i < p; i++) XtX[i][i] += effLambda;
    const zWeights = solveLinearSystem(XtX, Xty);

    // Fold standardization back into raw feature space weights
    const rawWeights = new Array(p).fill(0);
    let intercept = zWeights[0];
    for (let j = 1; j < p; j++) {
      const w = zWeights[j] / stds[j];
      rawWeights[j] = w;
      intercept -= w * means[j];
    }
    rawWeights[0] = intercept;
    return rawWeights;
  }

  function predictRidge(weights, features) {
    if (!weights || weights.length !== features.length) return null;
    let sum = 0;
    for (let i = 0; i < weights.length; i++) sum += weights[i] * features[i];
    return sum;
  }

  function mean(arr) {
    return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  }

  function median(arr) {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  // Leave-One-Out Cross-Validation (LOOCV) selects the optimal L2 penalty lambda
  // so calibration generalizes cleanly to unseen words instead of overfitting dots.
  function fitRidgeCV(samples, targetKey, lambdas = [0.01, 0.05, 0.12, 0.3, 0.8, 2.0]) {
    if (samples.length < 6) {
      return { weights: fitRidge(samples, targetKey, 0.12), lambda: 0.12, cvErrors: null };
    }
    let bestLambda = 0.12;
    let bestMae = Infinity;
    let bestCvErrors = null;
    const step = samples.length > 36 ? Math.ceil(samples.length / 36) : 1;

    for (const lam of lambdas) {
      const errs = [];
      for (let i = 0; i < samples.length; i += step) {
        const train = samples.filter((_, idx) => idx !== i);
        const w = fitRidge(train, targetKey, lam);
        if (!w) continue;
        const pred = predictRidge(w, samples[i].features);
        if (Number.isFinite(pred)) errs.push(Math.abs(pred - samples[i][targetKey]));
      }
      if (!errs.length) continue;
      const mae = mean(errs);
      if (mae < bestMae) {
        bestMae = mae;
        bestLambda = lam;
        bestCvErrors = errs;
      }
    }
    return {
      weights: fitRidge(samples, targetKey, bestLambda),
      lambda: bestLambda,
      cvErrors: bestCvErrors,
      cvMae: Number.isFinite(bestMae) ? bestMae : null,
    };
  }

  // Real 2D constant-velocity Kalman Filter: state [x, y, vx, vy]
  // Uses adaptive measurement noise so fixations lock steady while saccades stay snappy.
  class KalmanFilter2D {
    constructor(processNoise = 0.08, measurementNoise = 18.0) {
      this.x = [0, 0, 0, 0];
      this.P = [
        [100, 0, 0, 0],
        [0, 100, 0, 0],
        [0, 0, 100, 0],
        [0, 0, 0, 100],
      ];
      this.qBase = processNoise;
      this.rBase = measurementNoise;
      this.initialized = false;
      this.lastTs = null;
    }

    reset() {
      this.initialized = false;
      this.lastTs = null;
    }

    filter(measX, measY, timestampMs = Date.now()) {
      if (!Number.isFinite(measX) || !Number.isFinite(measY)) return null;
      if (!this.initialized || this.lastTs === null) {
        this.x = [measX, measY, 0, 0];
        this.P = [
          [10, 0, 0, 0],
          [0, 10, 0, 0],
          [0, 0, 50, 0],
          [0, 0, 0, 50],
        ];
        this.initialized = true;
        this.lastTs = timestampMs;
        return { x: measX, y: measY };
      }

      const dt = Math.max(0.008, Math.min(0.25, (timestampMs - this.lastTs) / 1000));
      this.lastTs = timestampMs;

      // Predict step (constant velocity)
      const px = this.x[0] + this.x[2] * dt;
      const py = this.x[1] + this.x[3] * dt;
      const pvx = this.x[2] * 0.85;
      const pvy = this.x[3] * 0.85;

      const innovX = measX - px;
      const innovY = measY - py;
      const innovDist = Math.hypot(innovX, innovY);

      // Adaptive saccade gate: large eye jump (>110px) reduces smoothing lag immediately
      const isSaccade = innovDist > 110;
      const q = isSaccade ? this.qBase * 18 : this.qBase;
      const r = isSaccade ? this.rBase * 0.2 : this.rBase;

      const P00 = this.P[0][0] + 2 * dt * this.P[0][2] + dt * dt * this.P[2][2] + q;
      const P02 = this.P[0][2] + dt * this.P[2][2];
      const P22 = this.P[2][2] + q * 4;
      const P11 = this.P[1][1] + 2 * dt * this.P[1][3] + dt * dt * this.P[3][3] + q;
      const P13 = this.P[1][3] + dt * this.P[3][3];
      const P33 = this.P[3][3] + q * 4;

      // Kalman gains for X and Y axes
      const Sx = P00 + r;
      const Kx0 = P00 / Sx;
      const Kx2 = P02 / Sx;

      const Sy = P11 + r;
      const Ky1 = P11 / Sy;
      const Ky3 = P13 / Sy;

      // Update state & covariance
      this.x = [
        px + Kx0 * innovX,
        py + Ky1 * innovY,
        pvx + Kx2 * innovX,
        pvy + Ky3 * innovY,
      ];
      this.P = [
        [(1 - Kx0) * P00, 0, (1 - Kx0) * P02, 0],
        [0, (1 - Ky1) * P11, 0, (1 - Ky1) * P13],
        [-Kx2 * P00 + P02, 0, -Kx2 * P02 + P22, 0],
        [0, -Ky3 * P11 + P13, 0, -Ky3 * P13 + P33],
      ];

      return { x: this.x[0], y: this.x[1] };
    }
  }

  class EyeTracker {
    constructor() {
      this.faceLandmarker = null;
      this.video = null;
      this.overlay = null;
      this.overlayCtx = null;
      this.container = null;
      this.statusEl = null;
      this.stream = null;
      this.running = false;
      this.ready = false;
      this.initializing = false;
      this.lastVideoTime = -1;
      this.rafId = null;
      this.showPreview = true;
      this.faceDetected = false;
      this.lastFeatures = null;
      this.lastRawGaze = null;
      this.gazeListener = null;
      this.statusListener = null;
      this.samples = [];
      this.weightsX = null;
      this.weightsY = null;
      this.targetWidth = null;
      this.targetHeight = null;
      this.lastExtracted = null;
      this.isBlinking = false;
      this.kalman = new KalmanFilter2D(0.15, 16.0);
      this.loadSavedCalibration();
    }

    setViewportSize(w, h) {
      const vw = Number(w);
      const vh = Number(h);
      if (Number.isFinite(vw) && vw > 100) this.targetWidth = vw;
      if (Number.isFinite(vh) && vh > 100) this.targetHeight = vh;
    }

    onGaze(fn) {
      this.gazeListener = fn;
      return this;
    }

    onStatus(fn) {
      this.statusListener = fn;
      return this;
    }

    _emitStatus(phase, message, extra = {}) {
      if (typeof this.statusListener === 'function') {
        this.statusListener({ phase, message, faceDetected: this.faceDetected, ...extra });
      }
      if (this.statusEl) {
        this.statusEl.textContent = message;
      }
    }

    _ensurePreviewUI() {
      if (this.container) return;
      const box = document.createElement('div');
      box.id = 'g2c-cam-preview';
      box.style.cssText = `
        position: fixed;
        bottom: 58px;
        left: 16px;
        width: 220px;
        border-radius: 12px;
        overflow: hidden;
        background: #0f172a;
        border: 2px solid rgba(102, 126, 234, 0.85);
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.32);
        z-index: 2147483646;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        display: ${this.showPreview ? 'block' : 'none'};
      `;

      const stage = document.createElement('div');
      stage.style.cssText = 'position:relative;width:220px;height:165px;background:#0b1020;';

      const video = document.createElement('video');
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;
      video.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scaleX(-1);';

      const canvas = document.createElement('canvas');
      canvas.width = 220;
      canvas.height = 165;
      canvas.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;transform:scaleX(-1);';

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.title = 'Hide camera preview';
      closeBtn.textContent = '×';
      closeBtn.style.cssText =
        'position:absolute;top:6px;right:6px;width:22px;height:22px;border:none;border-radius:999px;background:rgba(15,23,42,0.78);color:#f8fafc;font-size:15px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;';
      closeBtn.addEventListener('click', () => this.setPreviewVisible(false));

      const bar = document.createElement('div');
      bar.style.cssText =
        'padding:6px 10px;font-size:11px;font-weight:600;color:#e2e8f0;background:rgba(15,23,42,0.95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
      bar.textContent = 'Starting camera…';

      stage.appendChild(video);
      stage.appendChild(canvas);
      stage.appendChild(closeBtn);
      box.appendChild(stage);
      box.appendChild(bar);
      (document.body || document.documentElement).appendChild(box);

      this.container = box;
      this.video = video;
      this.overlay = canvas;
      this.overlayCtx = canvas.getContext('2d');
      this.statusEl = bar;
    }

    setPreviewVisible(visible) {
      this.showPreview = Boolean(visible);
      if (this.container) {
        this.container.style.display = this.showPreview ? 'block' : 'none';
      }
    }

    async begin() {
      if (this.initializing) return false;
      if (this.ready && this.stream) {
        this.running = true;
        this.setPreviewVisible(this.showPreview);
        this._emitStatus('ready', this.faceDetected ? 'Face locked — tracking eyes' : 'Looking for your face…');
        this._loop();
        return true;
      }

      this.initializing = true;
      this._ensurePreviewUI();

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error('Webcam API unavailable in this browser context.');
        }

        this._emitStatus('camera', 'Requesting camera permission…');
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });

        this.video.srcObject = this.stream;
        await this.video.play();

        this._emitStatus('model', 'Loading MediaPipe iris model…');
        let visionMod;
        let wasmUrl = LOCAL_WASM_URL;
        let modelUrl = LOCAL_MODEL_URL;
        try {
          visionMod = await import(/* @vite-ignore */ LOCAL_BUNDLE_URL);
        } catch (localErr) {
          if (isExtensionContext) throw localErr;
          visionMod = await import(/* @vite-ignore */ CDN_BUNDLE_URL);
          wasmUrl = CDN_WASM_URL;
          modelUrl = CDN_MODEL_URL;
        }
        const fileset = await visionMod.FilesetResolver.forVisionTasks(wasmUrl);

        try {
          this.faceLandmarker = await visionMod.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: modelUrl,
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: false,
          });
        } catch {
          // Fallback to CPU delegate if WebGL GPU delegate is unavailable
          this.faceLandmarker = await visionMod.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: modelUrl,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: false,
          });
        }

        this.ready = true;
        this.running = true;
        this.initializing = false;
        this._emitStatus(
          'ready',
          this.weightsX ? 'Calibrated iris tracking active' : 'Face model ready — click Calibrate Eyes'
        );
        this._loop();
        return true;
      } catch (err) {
        this.initializing = false;
        this.running = false;
        const msg = this._friendlyError(err);
        this._emitStatus('error', msg, { error: err?.name || 'Error' });
        if (this.container) this.container.style.display = 'none';
        throw new Error(msg);
      }
    }

    _friendlyError(err) {
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return 'Camera permission blocked. Allow camera access (or open app in its own tab).';
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return 'No webcam detected on this device.';
      }
      if (name === 'NotReadableError') {
        return 'Camera is currently in use by another app.';
      }
      return err?.message || 'Could not start webcam eye tracking.';
    }

    pause() {
      this.running = false;
      if (this.rafId) {
        clearTimeout(this.rafId);
        this.rafId = null;
      }
      this.setPreviewVisible(false);
    }

    resume() {
      if (!this.ready) return;
      this.running = true;
      this.setPreviewVisible(true);
      this._loop();
    }

    stop() {
      this.pause();
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
      if (this.video) {
        this.video.srcObject = null;
      }
      if (this.container) {
        this.container.remove();
        this.container = null;
        this.video = null;
        this.overlay = null;
        this.overlayCtx = null;
        this.statusEl = null;
      }
      this.ready = false;
      this.faceDetected = false;
    }

    _extractFeatures(landmarks, blendshapes = null) {
      // Eye landmark indices in MediaPipe 478-point FaceMesh:
      // Left eye: outer 33, inner 133, top 159, bottom 145, iris center 468
      // Right eye: inner 362, outer 263, top 386, bottom 374, iris center 473
      const lOut = landmarks[33];
      const lIn = landmarks[133];
      const lTop = landmarks[159];
      const lBot = landmarks[145];
      const lIris = landmarks[468] || {
        x: (lOut.x + lIn.x) / 2,
        y: (lTop.y + lBot.y) / 2,
      };

      const rIn = landmarks[362];
      const rOut = landmarks[263];
      const rTop = landmarks[386];
      const rBot = landmarks[374];
      const rIris = landmarks[473] || {
        x: (rIn.x + rOut.x) / 2,
        y: (rTop.y + rBot.y) / 2,
      };

      const nose = landmarks[1];

      // Head-roll-invariant iris projection onto each eye's corner-to-corner local axis
      // so slight head tilts don't leak horizontal eye motion into vertical gaze (and vice versa).
      const projectEyeIris = (outer, inner, top, bottom, iris) => {
        const dx = inner.x - outer.x;
        const dy = inner.y - outer.y;
        const width = Math.max(0.001, Math.hypot(dx, dy));
        const ux = dx / width;
        const uy = dy / width;
        // Downward normal relative to image coords
        const nxAxis = -uy;
        const nyAxis = ux;
        const midX = (outer.x + inner.x) / 2;
        const midY = (outer.y + inner.y) / 2;
        const relX = iris.x - midX;
        const relY = iris.y - midY;
        const localX = (relX * ux + relY * uy) / width;
        const localY = (relX * nxAxis + relY * nyAxis) / width;
        const ear = Math.hypot(top.x - bottom.x, top.y - bottom.y) / width;
        return { localX, localY, width, ear };
      };

      const leftEye = projectEyeIris(lOut, lIn, lTop, lBot, lIris);
      const rightEye = projectEyeIris(rOut, rIn, rTop, rBot, rIris);

      // Flip X so looking toward user's RIGHT is positive screen X
      const lx = -leftEye.localX;
      const ly = leftEye.localY;
      // Right eye vector runs outer->inner (opposite image direction), so invert sign cleanly
      const rx = rightEye.localX;
      const ry = -rightEye.localY;
      const avgEAR = (leftEye.ear + rightEye.ear) / 2;

      // MediaPipe ML-trained eyeball gaze blendshapes + blink detection
      let blendX = 0;
      let blendY = 0;
      let blinkScore = 0;
      let hasBlendshapes = false;
      if (blendshapes && Array.isArray(blendshapes.categories)) {
        const bMap = Object.create(null);
        for (const c of blendshapes.categories) bMap[c.categoryName] = c.score;
        const lookRight = ((bMap.eyeLookOutRight || 0) + (bMap.eyeLookInLeft || 0)) / 2;
        const lookLeft = ((bMap.eyeLookOutLeft || 0) + (bMap.eyeLookInRight || 0)) / 2;
        const lookDown = ((bMap.eyeLookDownLeft || 0) + (bMap.eyeLookDownRight || 0)) / 2;
        const lookUp = ((bMap.eyeLookUpLeft || 0) + (bMap.eyeLookUpRight || 0)) / 2;
        blendX = lookRight - lookLeft; // positive = looking right
        blendY = lookDown - lookUp;    // positive = looking down
        blinkScore = Math.max(bMap.eyeBlinkLeft || 0, bMap.eyeBlinkRight || 0);
        hasBlendshapes = true;
      }

      const isBlinking = hasBlendshapes ? (blinkScore > 0.45 || avgEAR < 0.14) : (avgEAR < 0.16);
      const avgIrisX = (lx + rx) / 2;
      const avgIrisY = (ly + ry) / 2;
      const nx = 0.5 - nose.x; // positive when head turns/shifts right
      const ny = nose.y - 0.5; // positive when head tilts/shifts down
      const interOcular = Math.hypot(rOut.x - lOut.x, rOut.y - lOut.y);

      // Compact 8-feature model: blendshapes + roll-invariant iris + head pose + depth scale
      const features = [
        1,
        blendX,
        blendY,
        avgIrisX,
        avgIrisY,
        nx,
        ny,
        interOcular,
      ];

      return {
        features,
        avgIrisX,
        avgIrisY,
        blendX,
        blendY,
        blinkScore,
        avgEAR,
        isBlinking,
        interOcular,
        hasBlendshapes,
        noseX: nx,
        noseY: ny,
        drawPoints: { lIris, rIris, lOut, lIn, rOut, rIn, lTop, lBot, rTop, rBot },
      };
    }

    _mapToScreen(extracted) {
      const vw = this.targetWidth || window.innerWidth;
      const vh = this.targetHeight || window.innerHeight;

      if (this.weightsX && this.weightsY && this.weightsX.length === extracted.features.length) {
        const px = predictRidge(this.weightsX, extracted.features);
        const py = predictRidge(this.weightsY, extracted.features);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          const x = Math.max(0, Math.min(vw, px));
          const y = Math.max(0, Math.min(vh, py));
          return { x, y, nx: x / vw, ny: y / vh, calibrated: true };
        }
      }

      // Uncalibrated eyeball mapping fused from MediaPipe blendshapes + rigid iris offset
      // so the green eyeball dot responds strongly to eye movement immediately before calibration.
      const eyeX = extracted.hasBlendshapes
        ? extracted.blendX * 0.95 + extracted.avgIrisX * 2.2
        : extracted.avgIrisX * 4.5;
      const eyeY = extracted.hasBlendshapes
        ? extracted.blendY * 1.15 + (extracted.avgIrisY + 0.04) * 2.6
        : (extracted.avgIrisY + 0.04) * 5.2;

      const dx = eyeX + extracted.noseX * 0.85;
      const dy = eyeY + extracted.noseY * 0.75;
      const x = Math.max(0, Math.min(vw, vw * (0.5 + dx)));
      const y = Math.max(0, Math.min(vh, vh * (0.5 + dy)));
      return { x, y, nx: x / vw, ny: y / vh, calibrated: false };
    }

    _drawOverlay(landmarks, extracted) {
      const ctx = this.overlayCtx;
      if (!ctx || !this.overlay) return;
      const w = this.overlay.width;
      const h = this.overlay.height;
      ctx.clearRect(0, 0, w, h);

      if (!landmarks || !extracted) return;

      // Bounding box around face
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (let i = 0; i < landmarks.length; i += 6) {
        const p = landmarks[i];
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(minX * w, minY * h, (maxX - minX) * w, (maxY - minY) * h);

      const { lIris, rIris, lOut, lIn, rOut, rIn } = extracted.drawPoints;
      // Eye corner lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lOut.x * w, lOut.y * h);
      ctx.lineTo(lIn.x * w, lIn.y * h);
      ctx.moveTo(rIn.x * w, rIn.y * h);
      ctx.lineTo(rOut.x * w, rOut.y * h);
      ctx.stroke();

      // Iris center dots
      [lIris, rIris].forEach((pt) => {
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(pt.x * w, pt.y * h, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      });
    }

    _loop() {
      if (!this.running || !this.video || !this.faceLandmarker) return;
      if (this.video.readyState >= 2 && this.video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = this.video.currentTime;
        const nowMs = performance.now();
        try {
          const result = this.faceLandmarker.detectForVideo(this.video, nowMs);
          if (result && result.faceLandmarks && result.faceLandmarks.length > 0) {
            const lm = result.faceLandmarks[0];
            const bs = result.faceBlendshapes && result.faceBlendshapes[0] ? result.faceBlendshapes[0] : null;
            const extracted = this._extractFeatures(lm, bs);
            this.isBlinking = Boolean(extracted.isBlinking);
            this.lastExtracted = extracted;

            // Skip blink frames so eyelids closing never spike gaze coordinates or pollute calibration
            if (extracted.isBlinking) {
              if (this.statusEl) {
                this.statusEl.textContent = 'Blink skipped — keep eyes open';
              }
              this._drawOverlay(lm, extracted);
              this.rafId = setTimeout(() => this._loop(), 33);
              return;
            }

            this.lastFeatures = extracted.features;
            if (!this.faceDetected) {
              this.faceDetected = true;
            }
            if (this.statusEl) {
              const ex = (extracted.hasBlendshapes ? extracted.blendX : extracted.avgIrisX).toFixed(2);
              const ey = (extracted.hasBlendshapes ? extracted.blendY : extracted.avgIrisY).toFixed(2);
              const tag = this.weightsX ? 'Cal+K' : 'Raw+K';
              this.statusEl.textContent = `${tag} · Eye (${ex}, ${ey})`;
            }
            const rawGaze = this._mapToScreen(extracted);
            const ts = Date.now();
            const smoothed = this.kalman.filter(rawGaze.x, rawGaze.y, ts) || rawGaze;
            const vw = this.targetWidth || window.innerWidth;
            const vh = this.targetHeight || window.innerHeight;
            const x = Math.max(0, Math.min(vw, smoothed.x));
            const y = Math.max(0, Math.min(vh, smoothed.y));
            this.lastRawGaze = {
              x,
              y,
              nx: x / vw,
              ny: y / vh,
              rawX: rawGaze.x,
              rawY: rawGaze.y,
              calibrated: rawGaze.calibrated,
              kalmanApplied: true,
              timestamp: ts,
            };
            this._drawOverlay(lm, extracted);
            if (typeof this.gazeListener === 'function') {
              this.gazeListener(this.lastRawGaze, ts);
            }
          } else {
            if (this.faceDetected) {
              this.faceDetected = false;
              this._emitStatus('noface', 'No face detected — center your face');
            }
            this._drawOverlay(null, null);
          }
        } catch (err) {
          console.warn('EyeTracker detect error:', err);
        }
      }
      // Use setTimeout (not requestAnimationFrame) so Chromium keeps tracking at ~30fps
      // even when the Eyeball Camera popup window sits behind the external website tab.
      this.rafId = setTimeout(() => this._loop(), 33);
    }

    recordCalibrationPoint(screenX, screenY) {
      if (!this.lastFeatures || this.isBlinking) return false;
      this.samples.push({
        features: [...this.lastFeatures],
        x: Number(screenX),
        y: Number(screenY),
      });
      return true;
    }

    resetCalibration() {
      this.samples = [];
      this.weightsX = null;
      this.weightsY = null;
      if (this.kalman) this.kalman.reset();
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch { /* ignore */ }
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.remove([STORAGE_KEY]);
        }
      } catch { /* ignore */ }
    }

    fitCalibration() {
      if (this.samples.length < 5) {
        return { ok: false, error: 'Not enough eye samples collected.' };
      }

      // 1. Initial CV fit to detect and trim accidental blink / look-away outliers
      const initX = fitRidgeCV(this.samples, 'x');
      const initY = fitRidgeCV(this.samples, 'y');
      if (!initX.weights || !initY.weights) {
        return { ok: false, error: 'Could not solve calibration model.' };
      }

      let activeSamples = this.samples;
      let droppedOutliers = 0;
      if (this.samples.length >= 12) {
        const initErrs = this.samples.map((s) =>
          Math.hypot(predictRidge(initX.weights, s.features) - s.x, predictRidge(initY.weights, s.features) - s.y)
        );
        const med = median(initErrs);
        const absDevs = initErrs.map((e) => Math.abs(e - med));
        const mad = Math.max(8, median(absDevs));
        const cutoff = Math.max(med + 2.8 * mad, 45);
        const kept = this.samples.filter((_, i) => initErrs[i] <= cutoff);
        if (kept.length >= Math.max(8, Math.floor(this.samples.length * 0.65))) {
          droppedOutliers = this.samples.length - kept.length;
          activeSamples = kept;
        }
      }

      // 2. Final LOOCV-tuned Ridge regression on clean inlier samples
      const finalX = fitRidgeCV(activeSamples, 'x');
      const finalY = fitRidgeCV(activeSamples, 'y');
      const wx = finalX.weights;
      const wy = finalY.weights;
      if (!wx || !wy) return { ok: false, error: 'Could not solve calibration model.' };

      this.weightsX = wx;
      this.weightsY = wy;
      if (this.kalman) this.kalman.reset();

      const errors = activeSamples.map((s) => {
        const px = predictRidge(wx, s.features);
        const py = predictRidge(wy, s.features);
        return Math.hypot(px - s.x, py - s.y);
      });
      const avgErrorPx = Math.round(mean(errors));
      const cvErrorPx = Math.round(Math.hypot(finalX.cvMae || 0, finalY.cvMae || 0)) || avgErrorPx;

      const payload = {
        weightsX: wx,
        weightsY: wy,
        avgErrorPx,
        cvErrorPx,
        bestLambdaX: finalX.lambda,
        bestLambdaY: finalY.lambda,
        inlierCount: activeSamples.length,
        droppedOutliers,
        sampleCount: this.samples.length,
        savedAt: new Date().toISOString(),
      };

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch { /* ignore */ }
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.set({ [STORAGE_KEY]: payload });
        }
      } catch { /* ignore */ }

      this._emitStatus('tracking', `Calibrated (±${avgErrorPx}px fit · ±${cvErrorPx}px CV)`);
      return {
        ok: true,
        avgErrorPx,
        cvErrorPx,
        bestLambdaX: finalX.lambda,
        bestLambdaY: finalY.lambda,
        inlierCount: activeSamples.length,
        droppedOutliers,
        sampleCount: this.samples.length,
      };
    }

    loadSavedCalibration() {
      let loaded = false;
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const data = JSON.parse(raw);
          if (Array.isArray(data.weightsX) && Array.isArray(data.weightsY)) {
            this.weightsX = data.weightsX;
            this.weightsY = data.weightsY;
            loaded = true;
          }
        }
      } catch { /* ignore */ }
      // Hydrate cross-site calibration from chrome.storage.local when available
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get([STORAGE_KEY], (res) => {
            const data = res && res[STORAGE_KEY];
            if (data && Array.isArray(data.weightsX) && Array.isArray(data.weightsY)) {
              this.weightsX = data.weightsX;
              this.weightsY = data.weightsY;
            }
          });
        }
      } catch { /* ignore */ }
      return loaded;
    }

    isCalibrated() {
      return Boolean(this.weightsX && this.weightsY);
    }

    isReady() {
      return this.ready && this.running;
    }
  }

  // Export clean singleton + WebGazer-compatible shim so AR & Practice pages
  // automatically use real MediaPipe iris tracking instead of dead TFHub URLs.
  const tracker = new EyeTracker();
  window.EyeTracker = tracker;

  window.webgazer = {
    _listener: null,
    _showVideo: true,
    params: { showVideo: true, showVideoPreview: true, showFaceOverlay: true, showFaceFeedbackBox: true },
    setRegression() { return this; },
    setTracker() { return this; },
    getTracker() { return { name: 'mediapipe-face-landmarker' }; },
    getRegression() { return { name: 'ridge' }; },
    applyKalmanFilter() { return this; },
    removeMouseEventListeners() { return this; },
    addMouseEventListeners() { return this; },
    setGazeListener(fn) {
      this._listener = fn;
      tracker.onGaze(fn);
      return this;
    },
    showPredictionPoints() { return this; },
    showVideo(v) {
      this._showVideo = Boolean(v);
      this.params.showVideo = this._showVideo;
      tracker.setPreviewVisible(this._showVideo);
      return this;
    },
    showVideoPreview(v) {
      this._showVideo = Boolean(v);
      this.params.showVideoPreview = this._showVideo;
      tracker.setPreviewVisible(this._showVideo);
      return this;
    },
    showFaceOverlay() { return this; },
    showFaceFeedbackBox() { return this; },
    saveDataAcrossSessions() { return this; },
    clearData() {
      tracker.resetCalibration();
      return this;
    },
    recordScreenPosition(x, y) {
      tracker.recordCalibrationPoint(x, y);
      return this;
    },
    getCurrentPrediction() {
      return Promise.resolve(tracker.lastRawGaze || null);
    },
    isReady() { return tracker.isReady(); },
    async begin() {
      tracker.setPreviewVisible(this._showVideo);
      try {
        await tracker.begin();
      } catch (err) {
        console.warn('EyeTracker begin failed:', err?.message || err);
      }
      return this;
    },
    pause() { tracker.pause(); return this; },
    resume() { tracker.resume(); return this; },
    end() { tracker.stop(); return this; },
  };
})();
