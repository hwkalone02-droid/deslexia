// ReadAR Coach - Unified Eye Tracking & Calibration Engine
// Supports Dual Modes:
// 1. In-Browser On-Device Real-Time Pupil/Iris Computer Vision (MediaPipe Face Mesh + Canvas)
// 2. Python GazeTracking Server Bridge (WebSocket ws://127.0.0.1:8765 & REST http://127.0.0.1:5000)

import { FaceMesh } from '@mediapipe/face_mesh';

let webcamStream = null;
let trackingLoop = null;
let pythonWs = null;
let isPythonConnected = false;
let trackingMode = 'browser'; // 'browser' | 'python'

// MediaPipe Face Mesh instance
let faceMesh = null;
let faceMeshInitialized = false;

// Active telemetry state
let latestTelemetry = {
  mode: 'browser',
  pupilLeft: null,
  pupilRight: null,
  hRatio: 0.5,
  vRatio: 0.5,
  isBlinking: false,
  direction: 'CENTER',
  screenX: 640,
  screenY: 480,
  fps: 0,
  isTracking: false
};

// Canvas for in-browser CV processing
let cvCanvas = null;
let cvCtx = null;

function getProcessingCanvas(width = 320, height = 240) {
  if (!cvCanvas) {
    cvCanvas = document.createElement('canvas');
    cvCanvas.width = width;
    cvCanvas.height = height;
    cvCtx = cvCanvas.getContext('2d', { willReadFrequently: true });
  }
  return { canvas: cvCanvas, ctx: cvCtx };
}

async function initFaceMesh() {
  if (faceMeshInitialized) return;
  
  faceMesh = new FaceMesh({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
  });
  
  faceMesh.setOptions({
    maxNumFaces: 1,
    refineLandmarks: true,
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
  });
  
  faceMeshInitialized = true;
}

/**
 * Initialize and start user webcam stream
 */
export async function setupWebcam(videoElement) {
  try {
    if (webcamStream) {
      webcamStream.getTracks().forEach(track => track.stop());
    }
    webcamStream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 640 },
        height: { ideal: 480 },
        facingMode: 'user'
      }
    });
    if (videoElement) {
      videoElement.srcObject = webcamStream;
      await videoElement.play();
    }
    return true;
  } catch (err) {
    console.error("Webcam access denied or unavailable:", err);
    throw new Error("Webcam access required for eye tracking. Please grant camera permission.");
  }
}

/**
 * Computer Vision Algorithm using MediaPipe Face Mesh:
 * Detects 468 facial landmarks, extracts iris/pupil landmarks for precise gaze tracking.
 * Much more robust than hardcoded ROIs - works at any face position/distance.
 */
export async function analyzePupilFromVideo(videoElement) {
  if (!videoElement || videoElement.readyState < 2) {
    return {
      hRatio: 0.5,
      vRatio: 0.5,
      isBlinking: false,
      pupilLeft: null,
      pupilRight: null,
      direction: 'CENTER'
    };
  }

  await initFaceMesh();

  return new Promise((resolve) => {
    faceMesh.onResults((results) => {
      if (!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0) {
        resolve({
          hRatio: 0.5,
          vRatio: 0.5,
          isBlinking: false,
          pupilLeft: null,
          pupilRight: null,
          direction: 'CENTER'
        });
        return;
      }

      const landmarks = results.multiFaceLandmarks[0];
      const videoWidth = videoElement.videoWidth || 640;
      const videoHeight = videoElement.videoHeight || 480;

      const irisData = extractIrisFromLandmarks(landmarks, videoWidth, videoHeight);

      let hRatio = 0.5;
      let vRatio = 0.5;
      let isBlinking = false;

      if (irisData.leftIris && irisData.rightIris) {
        hRatio = (irisData.leftIris.rx + irisData.rightIris.rx) / 2;
        vRatio = (irisData.leftIris.ry + irisData.rightIris.ry) / 2;
        isBlinking = irisData.leftIris.isBlinking && irisData.rightIris.isBlinking;
      } else if (irisData.leftIris) {
        hRatio = irisData.leftIris.rx;
        vRatio = irisData.leftIris.ry;
        isBlinking = irisData.leftIris.isBlinking;
      } else if (irisData.rightIris) {
        hRatio = irisData.rightIris.rx;
        vRatio = irisData.rightIris.ry;
        isBlinking = irisData.rightIris.isBlinking;
      }

      let direction = 'CENTER';
      if (hRatio <= 0.40) direction = 'RIGHT';
      else if (hRatio >= 0.60) direction = 'LEFT';

      resolve({
        hRatio: Math.max(0, Math.min(1, hRatio)),
        vRatio: Math.max(0, Math.min(1, vRatio)),
        isBlinking,
        pupilLeft: irisData.leftIris ? { x: irisData.leftIris.x, y: irisData.leftIris.y } : null,
        pupilRight: irisData.rightIris ? { x: irisData.rightIris.x, y: irisData.rightIris.y } : null,
        direction
      });
    });

    faceMesh.send({ image: videoElement });
  });
}

function extractIrisFromLandmarks(landmarks, videoWidth, videoHeight) {
  const leftIrisIndices = [468, 469, 470, 471, 472];
  const rightIrisIndices = [473, 474, 475, 476, 477];
  
  const leftEyeIndices = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
  const rightEyeIndices = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398];

  function getIrisCenter(irisIndices) {
    let sumX = 0, sumY = 0;
    let count = 0;
    for (const idx of irisIndices) {
      if (landmarks[idx]) {
        sumX += landmarks[idx].x * videoWidth;
        sumY += landmarks[idx].y * videoHeight;
        count++;
      }
    }
    if (count === 0) return null;
    return { x: sumX / count, y: sumY / count };
  }

  function getEyeBounds(eyeIndices) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const idx of eyeIndices) {
      if (landmarks[idx]) {
        const x = landmarks[idx].x * videoWidth;
        const y = landmarks[idx].y * videoHeight;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
  }

  function computeIrisRatio(irisCenter, eyeBounds) {
    if (!irisCenter || eyeBounds.width <= 0 || eyeBounds.height <= 0) return null;
    
    const rx = (irisCenter.x - eyeBounds.minX) / eyeBounds.width;
    const ry = (irisCenter.y - eyeBounds.minY) / eyeBounds.height;
    
    const isBlinking = eyeBounds.height < (eyeBounds.width * 0.15);
    
    return {
      x: irisCenter.x,
      y: irisCenter.y,
      rx: Math.max(0, Math.min(1, rx)),
      ry: Math.max(0, Math.min(1, ry)),
      isBlinking
    };
  }

  const leftIrisCenter = getIrisCenter(leftIrisIndices);
  const rightIrisCenter = getIrisCenter(rightIrisIndices);
  
  const leftEyeBounds = getEyeBounds(leftEyeIndices);
  const rightEyeBounds = getEyeBounds(rightEyeIndices);

  return {
    leftIris: leftIrisCenter ? computeIrisRatio(leftIrisCenter, leftEyeBounds) : null,
    rightIris: rightIrisCenter ? computeIrisRatio(rightIrisCenter, rightEyeBounds) : null
  };
}

/**
 * Connect to Python GazeTracking Server WebSocket
 */
export function connectPythonGazeServer(wsUrl = 'ws://127.0.0.1:8765', onData, onStatusChange) {
  if (pythonWs) {
    try { pythonWs.close(); } catch (e) {}
  }

  try {
    pythonWs = new WebSocket(wsUrl);

    pythonWs.onopen = () => {
      isPythonConnected = true;
      console.log("[GazeEngine] Connected to Python GazeTracking Server 🔌");
      if (onStatusChange) onStatusChange({ connected: true, msg: 'Connected to Python Gaze Server' });
    };

    pythonWs.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'GAZE_DATA') {
          latestTelemetry = {
            mode: 'python',
            pupilLeft: data.pupil_left ? { x: data.pupil_left[0], y: data.pupil_left[1] } : null,
            pupilRight: data.pupil_right ? { x: data.pupil_right[0], y: data.pupil_right[1] } : null,
            hRatio: data.horizontal_ratio,
            vRatio: data.vertical_ratio,
            isBlinking: data.is_blinking,
            direction: data.is_left ? 'LEFT' : (data.is_right ? 'RIGHT' : 'CENTER'),
            screenX: data.screen_x,
            screenY: data.screen_y,
            fps: data.fps || 30,
            isTracking: true
          };

          if (onData) onData(latestTelemetry);

          // Broadcast to content scripts across all open tabs
          broadcastGazePoint(data.screen_x, data.screen_y);
        }
      } catch (e) {
        console.error("Error parsing python gaze packet:", e);
      }
    };

    pythonWs.onerror = (err) => {
      isPythonConnected = false;
      console.warn("[GazeEngine] Python Gaze Server connection error:", err);
      if (onStatusChange) onStatusChange({ connected: false, msg: 'Python server offline (ws://127.0.0.1:8765)' });
    };

    pythonWs.onclose = () => {
      isPythonConnected = false;
      console.log("[GazeEngine] Python Gaze Server disconnected");
      if (onStatusChange) onStatusChange({ connected: false, msg: 'Python server disconnected' });
    };
  } catch (err) {
    isPythonConnected = false;
    if (onStatusChange) onStatusChange({ connected: false, msg: err.message });
  }
}

export function disconnectPythonGazeServer() {
  if (pythonWs) {
    try { pythonWs.close(); } catch (e) {}
    pythonWs = null;
    isPythonConnected = false;
  }
}

/**
 * Broadcast screen coordinates to all active Chrome extension tabs
 */
export function broadcastGazePoint(screenX, screenY) {
  if (typeof chrome !== 'undefined' && chrome.tabs) {
    chrome.tabs.query({}, (tabs) => {
      if (tabs && tabs.length) {
        tabs.forEach((tab) => {
          if (tab.id && tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
            chrome.tabs.sendMessage(tab.id, {
              type: 'READAR_WEBCAM_GAZE_POINT',
              x: screenX,
              y: screenY
            }).catch(() => {});
          }
        });
      }
    });
  }
}

/**
 * Start In-Browser Live Webcam Frame Loop (30 FPS) - Async version for MediaPipe
 */
export function startWebcamGazeLoop(videoElement, coeffs, onGazeUpdate) {
  if (trackingLoop) clearInterval(trackingLoop);

  const coefficients = coeffs || {
    scaleX: (window.screen.width || 1280) * 3.8,
    offsetX: (window.screen.width || 1280) / 2,
    scaleY: (window.screen.height || 800) * 4.2,
    offsetY: (window.screen.height || 800) / 2
  };

  let frameCount = 0;
  let lastTime = Date.now();
  let currentFps = 30;
  let isRunning = true;

  async function processFrame() {
    if (!isRunning || !videoElement || videoElement.readyState < 2) {
      if (isRunning) requestAnimationFrame(processFrame);
      return;
    }

    frameCount++;
    const now = Date.now();
    if (now - lastTime >= 1000) {
      currentFps = Math.round((frameCount * 1000) / (now - lastTime));
      frameCount = 0;
      lastTime = now;
    }

    try {
      const analysis = await analyzePupilFromVideo(videoElement);

      // Calculate dx & dy offsets relative to eye center (0.5)
      // Horizontal: 0.0 (Right) to 1.0 (Left), inverted for screen mapping
      const dx = 0.5 - analysis.hRatio;
      const dy = analysis.vRatio - 0.5;

      // Apply Calibration Transformation Matrix
      const rawX = (dx * coefficients.scaleX) + coefficients.offsetX;
      const rawY = (dy * coefficients.scaleY) + coefficients.offsetY;

      const screenWidth = window.screen.width || 1280;
      const screenHeight = window.screen.height || 800;

      const clampedX = Math.max(10, Math.min(screenWidth - 10, rawX));
      const clampedY = Math.max(10, Math.min(screenHeight - 10, rawY));

      latestTelemetry = {
        mode: 'browser',
        pupilLeft: analysis.pupilLeft,
        pupilRight: analysis.pupilRight,
        hRatio: analysis.hRatio,
        vRatio: analysis.vRatio,
        isBlinking: analysis.isBlinking,
        direction: analysis.direction,
        screenX: clampedX,
        screenY: clampedY,
        fps: currentFps,
        isTracking: true
      };

      if (onGazeUpdate) {
        onGazeUpdate(latestTelemetry);
      }

      broadcastGazePoint(clampedX, clampedY);
    } catch (err) {
      console.error('[GazeEngine] Frame processing error:', err);
    }

    // Throttle to ~30 FPS
    setTimeout(() => requestAnimationFrame(processFrame), 33);
  }

  trackingLoop = { stop: () => { isRunning = false; } };
  requestAnimationFrame(processFrame);
}

export function stopWebcamGazeLoop() {
  if (trackingLoop && trackingLoop.stop) {
    trackingLoop.stop();
    trackingLoop = null;
  } else if (trackingLoop) {
    clearInterval(trackingLoop);
    trackingLoop = null;
  }
}

/**
 * 9-Point Calibration Matrix Computation
 */
export function computeCalibrationCoefficients(samples) {
  if (!samples || samples.length < 3) {
    const sw = window.screen.width || 1280;
    const sh = window.screen.height || 800;
    return {
      scaleX: sw * 2.0,
      offsetX: sw / 2,
      scaleY: sh * 2.0,
      offsetY: sh / 2
    };
  }

  let minDx = Infinity, maxDx = -Infinity;
  let minDy = Infinity, maxDy = -Infinity;
  let minSx = Infinity, maxSx = -Infinity;
  let minSy = Infinity, maxSy = -Infinity;

  samples.forEach(s => {
    if (s.dx < minDx) minDx = s.dx;
    if (s.dx > maxDx) maxDx = s.dx;
    if (s.dy < minDy) minDy = s.dy;
    if (s.dy > maxDy) maxDy = s.dy;

    if (s.screenX < minSx) minSx = s.screenX;
    if (s.screenX > maxSx) maxSx = s.screenX;
    if (s.screenY < minSy) minSy = s.screenY;
    if (s.screenY > maxSy) maxSy = s.screenY;
  });

  const rangeDx = (maxDx - minDx) || 0.4;
  const rangeDy = (maxDy - minDy) || 0.3;
  const rangeSx = (maxSx - minSx) || (window.screen.width || 1280);
  const rangeSy = (maxSy - minSy) || (window.screen.height || 800);

  const scaleX = rangeSx / rangeDx;
  const scaleY = rangeSy / rangeDy;
  const offsetX = minSx - (minDx * scaleX);
  const offsetY = minSy - (minDy * scaleY);

  return { scaleX, offsetX, scaleY, offsetY };
}

export function stopWebcam() {
  stopWebcamGazeLoop();
  disconnectPythonGazeServer();
  if (webcamStream) {
    webcamStream.getTracks().forEach(track => track.stop());
    webcamStream = null;
  }
}
