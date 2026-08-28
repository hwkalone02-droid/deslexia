# ReadAR Coach - Unified Eye Tracking System

This project combines **GazeTracking Computer Vision** with the **ReadAR React Chrome Extension & Web App**, providing a high-precision, real-time eye tracking and reading diagnosis platform.

---

## 🚀 Key Features

1. **Dual-Engine Eye Tracking Architecture**:
   - **🌐 In-Browser On-Device Vision (`gazeEngine.js`)**: Real-time pupil centroid and iris isolation directly in JavaScript with zero server setup.
   - **🐍 Python GazeTracking Server (`gaze_server.py`)**: High-performance OpenCV computer vision server broadcasting real-time gaze telemetry over WebSocket (`ws://127.0.0.1:8765`) and REST (`http://127.0.0.1:5000/video_feed`).

2. **Live Pupil Telemetry**:
   - Left Pupil `(x, y)` and Right Pupil `(x, y)` tracking
   - Horizontal Ratio (`0.0` Right $\rightarrow$ `0.5` Center $\rightarrow$ `1.0` Left)
   - Vertical Ratio (`0.0` Top $\rightarrow$ `0.5` Center $\rightarrow$ `1.0` Bottom)
   - Blink Detector (`EYES OPEN` / `BLINKING`)
   - Direction Indicators: `← LEFT`, `● CENTER`, `RIGHT →`
   - Real-time FPS Monitor (30+ FPS)

3. **9-Point Calibration Grid**:
   - Interactive 9-point screen calibration matrix that maps raw pupil offsets $(\Delta x, \Delta y)$ to exact screen pixel coordinates $(X, Y)$.
   - Persisted across sessions in Chrome Local Storage & IndexedDB.

4. **Live Gaze Dot & Reading Diagnosis**:
   - Smoothly projects an animated red gaze dot on active web pages (`content.js`).
   - Tracks word fixations $>500\text{ms}$ and feeds the **Top 5 Weak Words** into `DiagnosisEngine.jsx`.

---

## 🛠️ How to Run

### Option 1: In-Browser WebCam Mode (Instant Zero-Setup)
1. Run the dev server or load the extension:
   ```bash
   npm run dev
   ```
2. In the ReadAR popup, select **"In-Browser WebCam"**.
3. Click **"Enable WebCam"** $\rightarrow$ **"9-Point Calibration"** $\rightarrow$ **"Start Gaze Dot"**.

---

### Option 2: Python GazeTracking Server (Advanced OpenCV Backend)
1. Double-click `start_gaze_server.bat` or run:
   ```bash
   python gaze_server.py
   ```
2. The server starts:
   - **WebSocket**: `ws://127.0.0.1:8765` (Real-time telemetry stream)
   - **HTTP & MJPEG Video Feed**: `http://127.0.0.1:5000/video_feed`
3. In the ReadAR popup, select **"Python Server"** to connect instantly.

---

## 📁 File Structure

- [`gaze_server.py`](file:///C:/Users/Kushal/Desktop/Student-Portal-Project/New%20folder/gaze_server.py): Unified Python GazeTracking server (WebSocket + REST + OpenCV vision pipeline).
- [`start_gaze_server.bat`](file:///C:/Users/Kushal/Desktop/Student-Portal-Project/New%20folder/start_gaze_server.bat): Windows 1-click launcher for the Python server.
- [`src/gazeEngine.js`](file:///C:/Users/Kushal/Desktop/Student-Portal-Project/New%20folder/src/gazeEngine.js): JavaScript client-side computer vision engine, calibration matrix, and WebSocket bridge.
- [`src/components/EyeTrackingControl.jsx`](file:///C:/Users/Kushal/Desktop/Student-Portal-Project/New%20folder/src/components/EyeTrackingControl.jsx): Eye tracking dashboard with live telemetry meters, calibration modal, and mode switch.
- [`src/content/content.js`](file:///C:/Users/Kushal/Desktop/Student-Portal-Project/New%20folder/src/content/content.js): Content script rendering the live Red Gaze Dot and detecting $>500\text{ms}$ word fixations.
- [`src/components/DiagnosisEngine.jsx`](file:///C:/Users/Kushal/Desktop/Student-Portal-Project/New%20folder/src/components/DiagnosisEngine.jsx): Real-time analysis of struggling words from gaze fixations.
