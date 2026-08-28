import React, { useState, useRef, useEffect } from 'react';
import {
  setupWebcam,
  stopWebcam,
  analyzePupilFromVideo,
  computeCalibrationCoefficients,
  startWebcamGazeLoop,
  stopWebcamGazeLoop,
  connectPythonGazeServer,
  disconnectPythonGazeServer
} from '../gazeEngine';
import {
  Eye,
  Crosshair,
  Play,
  Square,
  ShieldAlert,
  Camera,
  ExternalLink,
  Activity,
  Server,
  Globe,
  Radio,
  EyeOff,
  CheckCircle2,
  Terminal,
  Zap,
  Sparkles
} from 'lucide-react';

const CALIBRATION_POINTS = [
  { id: 1, label: "Top-Left", x: 10, y: 10 },
  { id: 2, label: "Top-Center", x: 50, y: 10 },
  { id: 3, label: "Top-Right", x: 90, y: 10 },
  { id: 4, label: "Center-Left", x: 10, y: 50 },
  { id: 5, label: "Center", x: 50, y: 50 },
  { id: 6, label: "Center-Right", x: 90, y: 50 },
  { id: 7, label: "Bottom-Left", x: 10, y: 90 },
  { id: 8, label: "Bottom-Center", x: 50, y: 90 },
  { id: 9, label: "Bottom-Right", x: 90, y: 90 }
];

export default function EyeTrackingControl() {
  const [trackingMode, setTrackingMode] = useState('browser'); // 'browser' | 'python'
  const [isWebcamActive, setIsWebcamActive] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [calibrationPointIndex, setCalibrationPointIndex] = useState(0);
  const [isTrackingActive, setIsTrackingActive] = useState(false);
  const [samples, setSamples] = useState([]);
  const [coeffs, setCoeffs] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [camBlocked, setCamBlocked] = useState(false);
  const [pythonStatus, setPythonStatus] = useState({ connected: false, msg: 'Not connected' });

  // Live telemetry state
  const [telemetry, setTelemetry] = useState({
    hRatio: 0.5,
    vRatio: 0.5,
    isBlinking: false,
    direction: 'CENTER',
    pupilLeft: null,
    pupilRight: null,
    screenX: 640,
    screenY: 480,
    fps: 0
  });

  const videoRef = useRef(null);

  useEffect(() => {
    // Load saved settings from Chrome storage
    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.local.get(['readarGazeActive', 'readarCoeffs', 'readarTrackingMode'], (res) => {
        if (res.readarGazeActive) setIsTrackingActive(true);
        if (res.readarCoeffs) setCoeffs(res.readarCoeffs);
        if (res.readarTrackingMode) setTrackingMode(res.readarTrackingMode);
      });
    }

    return () => {
      stopWebcam();
      disconnectPythonGazeServer();
    };
  }, []);

  // Handle Mode Change
  const handleModeSelect = (mode) => {
    setTrackingMode(mode);
    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.local.set({ readarTrackingMode: mode });
    }

    if (mode === 'python') {
      stopWebcamGazeLoop();
      setIsWebcamActive(false);
      connectToPythonServer();
    } else {
      disconnectPythonGazeServer();
      setPythonStatus({ connected: false, msg: 'Switched to Browser Mode' });
    }
  };

  const connectToPythonServer = () => {
    setStatusMsg('Connecting to Python Gaze Server at ws://127.0.0.1:8765...');
    connectPythonGazeServer(
      'ws://127.0.0.1:8765',
      (data) => {
        setTelemetry(data);
      },
      (status) => {
        setPythonStatus(status);
        if (status.connected) {
          setStatusMsg('Connected to Python GazeTracking Server!');
        } else {
          setStatusMsg(status.msg || 'Python server offline');
        }
      }
    );
  };

  const handleStartWebcam = async () => {
    try {
      setStatusMsg('Starting high-precision webcam vision engine...');
      setCamBlocked(false);
      await setupWebcam(videoRef.current);
      setIsWebcamActive(true);
      setStatusMsg('Webcam active! Pupil tracking pipeline online.');
    } catch (err) {
      console.warn("Camera access fallback activated:", err);
      setCamBlocked(true);
      setStatusMsg('Camera permission needed. Click "Open Camera Tab" below.');
    }
  };

  const handleOpenPermissionsTab = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    } else {
      window.open('index.html', '_blank');
    }
  };

  const handleStartCalibration = async () => {
    if (trackingMode === 'browser' && !isWebcamActive) {
      await handleStartWebcam();
    }
    setIsCalibrating(true);
    setCalibrationPointIndex(0);
    setSamples([]);
    setStatusMsg('Look and click directly on Target 1 of 9...');
  };

  const handleRecordCalibrationPoint = async (e) => {
    if (!isCalibrating) return;

    const currentPt = CALIBRATION_POINTS[calibrationPointIndex];
    let dx = 0;
    let dy = 0;

    if (trackingMode === 'browser' && videoRef.current) {
      const pupilData = await analyzePupilFromVideo(videoRef.current);
      dx = 0.5 - pupilData.hRatio;
      dy = pupilData.vRatio - 0.5;
    } else {
      dx = 0.5 - telemetry.hRatio;
      dy = telemetry.vRatio - 0.5;
    }

    const newSample = {
      pointId: currentPt.id,
      screenX: (currentPt.x / 100) * (window.screen.width || 1280),
      screenY: (currentPt.y / 100) * (window.screen.height || 800),
      dx,
      dy
    };

    const updatedSamples = [...samples, newSample];
    setSamples(updatedSamples);

    if (calibrationPointIndex < CALIBRATION_POINTS.length - 1) {
      const nextIdx = calibrationPointIndex + 1;
      setCalibrationPointIndex(nextIdx);
      setStatusMsg(`Recorded Point ${currentPt.id}! Focus on Point ${nextIdx + 1} of 9...`);
    } else {
      const computedCoeffs = computeCalibrationCoefficients(updatedSamples);
      setCoeffs(computedCoeffs);
      setIsCalibrating(false);
      setStatusMsg('Calibration Complete! 9-point grid saved.');

      if (typeof chrome !== 'undefined' && chrome.storage) {
        chrome.storage.local.set({ readarCoeffs: computedCoeffs });
      }
    }
  };

  const toggleEyeTracking = async () => {
    const newState = !isTrackingActive;
    setIsTrackingActive(newState);

    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.local.set({ readarGazeActive: newState });
    }

    // Inject and broadcast to all open web tabs
    if (typeof chrome !== 'undefined' && chrome.tabs) {
      chrome.tabs.query({}, (tabs) => {
        if (tabs && tabs.length) {
          tabs.forEach((tab) => {
            if (tab.id && tab.url && !tab.url.startsWith('chrome://') && !tab.url.startsWith('chrome-extension://')) {
              if (chrome.scripting && newState) {
                chrome.scripting.executeScript({
                  target: { tabId: tab.id },
                  files: ['content.js']
                }).catch(() => {});
              }
              chrome.tabs.sendMessage(tab.id, {
                type: 'READAR_TOGGLE_GAZE',
                active: newState,
                coeffs: coeffs || { scaleX: window.screen.width, offsetX: 0, scaleY: window.screen.height, offsetY: 0 }
              }).catch(() => {});
            }
          });
        }
      });
    }

    if (newState) {
      if (trackingMode === 'browser') {
        if (!isWebcamActive) {
          await handleStartWebcam();
        }
        if (videoRef.current) {
          startWebcamGazeLoop(videoRef.current, coeffs, (liveData) => {
            setTelemetry(liveData);
          });
        }
      } else {
        connectToPythonServer();
      }
      setStatusMsg('Red Gaze Dot active on all tabs!');
    } else {
      if (trackingMode === 'browser') {
        stopWebcamGazeLoop();
      }
      setStatusMsg('Red Gaze Dot stopped.');
    }
  };

  return (
    <div className="p-4 bg-slate-900 border-t border-slate-800 space-y-3.5">
      {/* Header with Mode Badge */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="p-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
            <Eye size={16} className={isTrackingActive ? 'text-rose-400 animate-pulse' : 'text-indigo-400'} />
          </div>
          <div>
            <h3 className="text-xs font-bold text-white uppercase tracking-wider">
              Eye Tracking System
            </h3>
            <span className="text-[9px] text-slate-400 block -mt-0.5">
              GazeTracking OpenCV & On-Device Engine
            </span>
          </div>
        </div>

        <div className="flex items-center space-x-1.5">
          <span className="text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center space-x-1">
            <ShieldAlert size={10} />
            <span>Real-Time CV</span>
          </span>
        </div>
      </div>

      {/* Mode Selector Tabs */}
      <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-lg border border-slate-800 text-xs">
        <button
          onClick={() => handleModeSelect('browser')}
          className={`py-1.5 px-2 rounded-md font-medium flex items-center justify-center space-x-1.5 transition cursor-pointer ${
            trackingMode === 'browser'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Globe size={13} />
          <span>In-Browser WebCam</span>
        </button>

        <button
          onClick={() => handleModeSelect('python')}
          className={`py-1.5 px-2 rounded-md font-medium flex items-center justify-center space-x-1.5 transition cursor-pointer ${
            trackingMode === 'python'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          <Server size={13} />
          <span>Python Server</span>
        </button>
      </div>

      {/* Video & Telemetry Display Area */}
      <div className="relative w-full h-32 bg-slate-950 rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center shadow-inner">
        {trackingMode === 'browser' ? (
          <>
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full h-full object-cover transform -scale-x-100 ${isWebcamActive ? 'block' : 'hidden'}`}
            />
            {!isWebcamActive && (
              <div className="text-center p-3">
                <Camera className="mx-auto mb-1 text-slate-500" size={22} />
                <p className="text-[11px] text-slate-400">Webcam Inactive</p>
                <button
                  onClick={handleStartWebcam}
                  className="mt-1.5 inline-flex items-center space-x-1 text-xs text-indigo-400 hover:text-indigo-300 font-medium cursor-pointer underline"
                >
                  <Zap size={12} />
                  <span>Enable WebCam</span>
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center">
            {pythonStatus.connected ? (
              <div className="space-y-1">
                <div className="flex items-center justify-center space-x-1.5 text-emerald-400">
                  <Radio size={16} className="animate-pulse" />
                  <span className="text-xs font-semibold">Python Gaze Server Connected</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Streaming 30Hz OpenCV Eye Coordinates to all websites
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-center space-x-1 text-amber-400 text-xs">
                  <Terminal size={14} />
                  <span>Start Python Server</span>
                </div>
                <div className="bg-slate-900 px-2 py-1 rounded border border-slate-800 font-mono text-[10px] text-indigo-300">
                  python gaze_server.py
                </div>
                <button
                  onClick={connectToPythonServer}
                  className="text-[10px] text-indigo-400 hover:underline cursor-pointer"
                >
                  Click to Retry Connection
                </button>
              </div>
            )}
          </div>
        )}

        {/* Live FPS & Direction Overlays */}
        {(isWebcamActive || (trackingMode === 'python' && pythonStatus.connected)) && (
          <>
            <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur text-[9px] text-emerald-400 font-mono flex items-center space-x-1 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>{telemetry.fps || 30} FPS</span>
            </div>

            <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur text-[9px] font-bold tracking-wide border border-slate-700">
              {telemetry.isBlinking ? (
                <span className="text-amber-400 flex items-center space-x-1">
                  <EyeOff size={10} />
                  <span>BLINK</span>
                </span>
              ) : telemetry.direction === 'LEFT' ? (
                <span className="text-sky-400">← LEFT</span>
              ) : telemetry.direction === 'RIGHT' ? (
                <span className="text-sky-400">RIGHT →</span>
              ) : (
                <span className="text-emerald-400">● CENTER</span>
              )}
            </div>
          </>
        )}
      </div>

      {/* Live Pupil Metrics Dashboard */}
      <div className="p-2.5 bg-slate-950/80 rounded-xl border border-slate-800 space-y-2 text-xs">
        <div className="flex justify-between items-center text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
          <span className="flex items-center space-x-1">
            <Activity size={11} className="text-indigo-400" />
            <span>Live Pupil Telemetry</span>
          </span>
          <span className="font-mono text-indigo-300">
            {coeffs ? '✓ Calibrated' : 'Default Matrix'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          {/* Horizontal Gaze Bar */}
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>H-Ratio (Left/Right)</span>
              <span className="font-mono text-slate-200">{(telemetry.hRatio * 100).toFixed(0)}%</span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="bg-indigo-500 h-full rounded-full transition-all duration-75"
                style={{ width: `${Math.max(0, Math.min(100, telemetry.hRatio * 100))}%` }}
              />
            </div>
          </div>

          {/* Vertical Gaze Bar */}
          <div className="space-y-1">
            <div className="flex justify-between text-[10px] text-slate-400">
              <span>V-Ratio (Top/Bottom)</span>
              <span className="font-mono text-slate-200">{(telemetry.vRatio * 100).toFixed(0)}%</span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="bg-sky-500 h-full rounded-full transition-all duration-75"
                style={{ width: `${Math.max(0, Math.min(100, telemetry.vRatio * 100))}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Camera Blocked Warning */}
      {camBlocked && (
        <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-300 text-xs space-y-1">
          <p className="font-semibold text-[11px]">Camera Permission Needed</p>
          <p className="text-[10px] text-amber-200/80">
            Chrome requires camera permission to be granted in a full tab.
          </p>
          <button
            onClick={handleOpenPermissionsTab}
            className="w-full mt-1 bg-amber-600/30 hover:bg-amber-600/50 text-amber-100 font-medium py-1 px-2 rounded border border-amber-500/40 text-[11px] flex items-center justify-center space-x-1 cursor-pointer"
          >
            <span>Open Camera Permission Tab</span>
            <ExternalLink size={12} />
          </button>
        </div>
      )}

      {/* Status Message */}
      {statusMsg && !camBlocked && (
        <div className="text-[11px] p-2 bg-slate-800/80 rounded-lg border border-slate-700/80 text-indigo-300 flex items-center space-x-1.5">
          <CheckCircle2 size={13} className="text-indigo-400 shrink-0" />
          <span className="truncate">{statusMsg}</span>
        </div>
      )}

      {/* Interactive 9-Point Calibration Grid */}
      {isCalibrating && (
        <div className="p-3 bg-indigo-950/80 border border-indigo-500/40 rounded-xl space-y-2">
          <div className="flex justify-between items-center text-xs text-indigo-200">
            <span className="font-semibold flex items-center space-x-1">
              <Crosshair size={14} className="text-indigo-400" />
              <span>9-Point Calibration ({calibrationPointIndex + 1}/9)</span>
            </span>
            <span className="text-[10px] text-slate-400">{CALIBRATION_POINTS[calibrationPointIndex].label}</span>
          </div>

          <div
            onClick={handleRecordCalibrationPoint}
            className="w-full h-28 bg-slate-950 rounded-lg relative border border-indigo-500/30 cursor-crosshair overflow-hidden"
          >
            <div
              onClick={handleRecordCalibrationPoint}
              className="absolute w-5 h-5 rounded-full bg-rose-500 border-2 border-white shadow-lg shadow-rose-500/50 transform -translate-x-1/2 -translate-y-1/2 transition-all duration-300 animate-ping"
              style={{
                left: `${CALIBRATION_POINTS[calibrationPointIndex].x}%`,
                top: `${CALIBRATION_POINTS[calibrationPointIndex].y}%`
              }}
            />
            <div
              onClick={handleRecordCalibrationPoint}
              className="absolute w-4 h-4 rounded-full bg-rose-600 border-2 border-white transform -translate-x-1/2 -translate-y-1/2"
              style={{
                left: `${CALIBRATION_POINTS[calibrationPointIndex].x}%`,
                top: `${CALIBRATION_POINTS[calibrationPointIndex].y}%`
              }}
            />
          </div>

          <p className="text-[10px] text-center text-indigo-300">
            Look directly at the glowing dot and click it to record calibration sample.
          </p>
        </div>
      )}

      {/* Main Action Buttons */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          onClick={handleStartCalibration}
          className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs py-2.5 px-3 rounded-lg border border-slate-700 font-medium flex items-center justify-center space-x-1.5 cursor-pointer transition"
        >
          <Crosshair size={14} className="text-indigo-400" />
          <span>{coeffs ? 'Recalibrate (9-Pt)' : '9-Point Calibration'}</span>
        </button>

        <button
          onClick={toggleEyeTracking}
          className={`text-xs py-2.5 px-3 rounded-lg font-medium flex items-center justify-center space-x-1.5 transition cursor-pointer shadow-md ${
            isTrackingActive
              ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-600/20'
              : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/20'
          }`}
        >
          {isTrackingActive ? (
            <>
              <Square size={14} />
              <span>Stop Gaze Dot</span>
            </>
          ) : (
            <>
              <Play size={14} />
              <span>Start Gaze Dot</span>
            </>
          )}
        </button>
      </div>

      {/* Tip for External Websites */}
      <div className="p-2 bg-slate-950/60 rounded-lg border border-slate-800 flex items-start space-x-2 text-[10px] text-slate-400">
        <Sparkles size={13} className="text-amber-400 shrink-0 mt-0.5" />
        <span>
          <strong>External Websites:</strong> Keep Python Gaze Server running (<code className="text-indigo-300">python gaze_server.py</code>) or refresh the external tab once after loading the extension.
        </span>
      </div>
    </div>
  );
}
