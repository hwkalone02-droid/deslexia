// ReadAR Coach Content Script - Pure Eye Tracking & Diagnosis Engine
// Mouse cursor tracking completely disabled - Driven 100% by live Eye Movement!
(function () {
  const STYLE_ID = "readar-global-styles";
  const GAZE_DOT_ID = "readar-gaze-dot";

  let gazeActive = false;
  let gazeInterval = null;
  let pythonWs = null;

  let gazeX = window.innerWidth / 2;
  let gazeY = window.innerHeight / 2;
  let targetX = window.innerWidth / 2;
  let targetY = window.innerHeight / 2;

  let lastGazeUpdateTime = Date.now();

  // Fixation & Pause Detector variables
  let currentWord = null;
  let wordStartTime = 0;
  let liveFixations = [];

  function applyReadARStyles(settings) {
    let styleEl = document.getElementById(STYLE_ID);
    if (!settings || settings.isEnabled === false) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      const targetTag = document.head || document.documentElement;
      targetTag.appendChild(styleEl);
    }
    styleEl.textContent = `
      p, h1, h2, h3, h4, h5, h6, li, span, article {
        font-size: ${settings.fontSize}px !important;
        line-height: ${settings.lineHeight} !important;
        letter-spacing: ${settings.letterSpacing}px !important;
        color: ${settings.textColor} !important;
        background-color: ${settings.bgColor} !important;
        transition: font-size 0.15s ease, line-height 0.15s ease, letter-spacing 0.15s ease !important;
      }
    `;
  }

  function getGazeDot() {
    let dot = document.getElementById(GAZE_DOT_ID);
    if (!dot) {
      dot = document.createElement("div");
      dot.id = GAZE_DOT_ID;
      dot.style.cssText = `
        position: fixed !important;
        top: 0px !important;
        left: 0px !important;
        width: 24px !important;
        height: 24px !important;
        border-radius: 50% !important;
        background: radial-gradient(circle, #ff2d55 50%, #e11d48 90%) !important;
        border: 3px solid #ffffff !important;
        box-shadow: 0 0 16px 4px #ff2d55, 0 2px 10px rgba(0,0,0,0.8) !important;
        pointer-events: none !important;
        z-index: 2147483647 !important;
        transform: translate(-50%, -50%) !important;
        transition: opacity 0.2s ease !important;
        display: block !important;
      `;
      (document.body || document.documentElement).appendChild(dot);
    }
    return dot;
  }

  function getWordAtPoint(x, y) {
    try {
      if (document.caretRangeFromPoint) {
        const range = document.caretRangeFromPoint(x, y);
        if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
          const text = range.startContainer.textContent;
          const offset = range.startOffset;
          const left = text.substring(0, offset).search(/\s\S*$/);
          const right = text.substring(offset).search(/\s/);
          const start = left === -1 ? 0 : left + 1;
          const end = right === -1 ? text.length : offset + right;
          const word = text.substring(start, end).replace(/[^\w-]/g, '').trim();
          if (word.length > 1) return word.toLowerCase();
        }
      }
    } catch (e) {}

    try {
      const el = document.elementFromPoint(x, y);
      if (el && el.textContent) {
        const words = el.textContent.trim().split(/\s+/);
        if (words[0] && words[0].length > 1) {
          return words[0].replace(/[^\w-]/g, '').toLowerCase();
        }
      }
    } catch (e) {}
    return null;
  }

  function handleFixationTracking(detectedWord) {
    const now = Date.now();

    if (detectedWord && detectedWord === currentWord) {
      const pauseDuration = now - wordStartTime;

      if (pauseDuration >= 500) {
        const existingIdx = liveFixations.findIndex(f => f.word === detectedWord && (now - f.timestamp) < 6000);
        if (existingIdx !== -1) {
          liveFixations[existingIdx].pause_ms += 50;
          liveFixations[existingIdx].timestamp = now;
        } else {
          liveFixations.push({
            word: detectedWord,
            pause_ms: pauseDuration,
            timestamp: now
          });
        }

        console.log(
          `[ReadAR Diagnosis 🧠] Eye Fixation >500ms on "%c${detectedWord}" (${pauseDuration}ms)`,
          "color: #f59e0b; font-weight: bold;"
        );

        if (typeof chrome !== 'undefined' && chrome.storage) {
          chrome.storage.local.set({ readarLiveFixations: liveFixations });
        }
      }
    } else {
      currentWord = detectedWord;
      wordStartTime = now;
    }
  }

  function connectDirectPythonWebSocket() {
    if (pythonWs) {
      try { pythonWs.close(); } catch (e) {}
      pythonWs = null;
    }

    try {
      pythonWs = new WebSocket('ws://127.0.0.1:8765');
      pythonWs.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'GAZE_DATA') {
            // Map normalized eye coordinates (0.0 to 1.0) directly to viewport dimensions
            if (data.norm_x !== undefined && data.norm_y !== undefined) {
              targetX = data.norm_x * window.innerWidth;
              targetY = data.norm_y * window.innerHeight;
            } else {
              targetX = (data.screen_x / 1920) * window.innerWidth;
              targetY = (data.screen_y / 1080) * window.innerHeight;
            }
            lastGazeUpdateTime = Date.now();
          }
        } catch (e) {}
      };
      pythonWs.onerror = () => {
        pythonWs = null;
      };
      pythonWs.onclose = () => {
        pythonWs = null;
      };
    } catch (e) {
      pythonWs = null;
    }
  }

  function startGazeTracking() {
    if (gazeActive) return;
    gazeActive = true;

    const dot = getGazeDot();
    dot.style.display = "block";

    // Attempt direct WebSocket connection to Python Gaze Server
    connectDirectPythonWebSocket();

    if (gazeInterval) clearInterval(gazeInterval);

    // 30 FPS Pure Eye Tracking Smooth Motion Loop (33ms interval)
    gazeInterval = setInterval(() => {
      if (!gazeActive) return;

      const dotEl = getGazeDot();
      dotEl.style.display = "block";

      // Smooth lerp towards actual eye gaze target (no mouse cursor dependency)
      gazeX += (targetX - gazeX) * 0.35;
      gazeY += (targetY - gazeY) * 0.35;

      const renderX = Math.round(gazeX);
      const renderY = Math.round(gazeY);

      dotEl.style.left = `${renderX}px`;
      dotEl.style.top = `${renderY}px`;

      // Word Fixation Detection based on eye gaze point
      const detectedWord = getWordAtPoint(renderX, renderY);
      if (detectedWord) {
        handleFixationTracking(detectedWord);
      }
    }, 33);

    console.log("[ReadAR Gaze Engine] 👁️ Live Eye Gaze Dot Active (Mouse Cursor Tracking Disabled)!");
  }

  function stopGazeTracking() {
    gazeActive = false;
    if (gazeInterval) {
      clearInterval(gazeInterval);
      gazeInterval = null;
    }
    if (pythonWs) {
      try { pythonWs.close(); } catch (e) {}
      pythonWs = null;
    }
    const dot = document.getElementById(GAZE_DOT_ID);
    if (dot) dot.style.display = "none";
    console.log("[ReadAR Gaze Engine] Eye Gaze Dot Stopped.");
  }

  function init() {
    if (typeof chrome !== 'undefined' && chrome.storage) {
      // 1. Initial State Load
      chrome.storage.sync?.get(['readarSettings'], (res) => {
        if (res?.readarSettings) {
          applyReadARStyles(res.readarSettings);
        }
      });

      chrome.storage.local?.get(['readarGazeActive', 'readarLiveFixations'], (res) => {
        if (res?.readarLiveFixations) liveFixations = res.readarLiveFixations;
        if (res?.readarGazeActive) {
          startGazeTracking();
        }
      });

      // 2. React to Storage Changes in Real-Time (across all tabs)
      chrome.storage.onChanged?.addListener((changes, area) => {
        if (area === 'local' && changes.readarGazeActive !== undefined) {
          if (changes.readarGazeActive.newValue) {
            startGazeTracking();
          } else {
            stopGazeTracking();
          }
        }
        if (area === 'sync' && changes.readarSettings) {
          applyReadARStyles(changes.readarSettings.newValue);
        }
      });

      // 3. Direct Message Listener
      chrome.runtime.onMessage?.addListener((request) => {
        if (request.type === 'READAR_SETTINGS_UPDATE' && request.settings) {
          applyReadARStyles(request.settings);
        }
        if (request.type === 'READAR_TOGGLE_GAZE') {
          if (request.active) {
            startGazeTracking();
          } else {
            stopGazeTracking();
          }
        }
        if (request.type === 'READAR_WEBCAM_GAZE_POINT') {
          // Map incoming gaze coordinates to current tab viewport
          targetX = request.x * (window.innerWidth / (window.screen.width || 1280));
          targetY = request.y * (window.innerHeight / (window.screen.height || 800));
          lastGazeUpdateTime = Date.now();
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
