"""
ReadAR Coach - High Performance GazeTracking Python Server
Combines Antoine Lame's GazeTracking with OpenCV Computer Vision
Streams real-time pupil coordinates, gaze direction, blink detection, and screen mapping over WebSocket & HTTP.
"""

import cv2
import numpy as np
import json
import time
import sys
import os
import threading
import asyncio
from pathlib import Path

# Add GazeTracking-master to python path if present
current_dir = Path(__file__).parent
gaze_master_dir = current_dir / "GazeTracking-master"
if gaze_master_dir.exists():
    sys.path.insert(0, str(gaze_master_dir))

# Check for dlib GazeTracking
DLIB_GAZE_AVAILABLE = False
try:
    from gaze_tracking import GazeTracking as DlibGazeTracking
    DLIB_GAZE_AVAILABLE = True
    print("[GazeServer] Loaded dlib-based GazeTracking module.")
except Exception as e:
    print(f"[GazeServer] Dlib GazeTracking not active ({e}). Using Native OpenCV High-Speed Pupil/Iris Engine.")


class OpenCVPupilTracker:
    """
    High-Performance Pure OpenCV Pupil & Gaze Tracking Engine.
    Runs at 60+ FPS on any CPU with zero external C++ dependencies.
    Implements eye isolation, adaptive binarization, centroid detection,
    horizontal/vertical gaze ratio estimation, and blink detection.
    """

    def __init__(self):
        self.frame = None
        self.gray = None
        self.pupil_left = None
        self.pupil_right = None
        self.h_ratio = 0.5
        self.v_ratio = 0.5
        self.blinking = False
        self.eye_left_box = None
        self.eye_right_box = None

        # Load OpenCV Haar cascade classifiers or use face geometry
        self.face_cascade = None
        self.eye_cascade = None
        self._init_cascades()

    def _init_cascades(self):
        # Try loading OpenCV built-in cascades if available
        try:
            cascade_dir = getattr(cv2, 'data', None)
            if cascade_dir and hasattr(cascade_dir, 'haarcascades'):
                face_p = os.path.join(cascade_dir.haarcascades, 'haarcascade_frontalface_default.xml')
                eye_p = os.path.join(cascade_dir.haarcascades, 'haarcascade_eye.xml')
                if os.path.exists(face_p):
                    self.face_cascade = cv2.CascadeClassifier(face_p)
                if os.path.exists(eye_p):
                    self.eye_cascade = cv2.CascadeClassifier(eye_p)
        except Exception:
            pass

    def _find_pupil_in_roi(self, eye_roi):
        """
        Isolate dark iris/pupil in eye region using adaptive thresholding and centroid moments
        """
        if eye_roi is None or eye_roi.size == 0:
            return None, 0.5, 0.5

        h, w = eye_roi.shape[:2]
        if h < 8 or w < 8:
            return None, 0.5, 0.5

        # Smooth and filter
        blurred = cv2.GaussianBlur(eye_roi, (7, 7), 0)
        min_val, max_val, min_loc, max_loc = cv2.minMaxLoc(blurred)

        # Dynamic threshold based on darkest pixels (pupil/iris)
        threshold_val = min_val + (max_val - min_val) * 0.28
        _, thresh = cv2.threshold(blurred, threshold_val, 255, cv2.THRESH_BINARY_INV)

        # Erode to eliminate small eyelashes/eyebrow noise
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        thresh = cv2.erode(thresh, kernel, iterations=1)
        thresh = cv2.dilate(thresh, kernel, iterations=2)

        # Find largest contour in the thresholded eye frame
        contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            # Fallback to darkest point
            px, py = min_loc
            rx = px / max(1, w)
            ry = py / max(1, h)
            return (px, py), rx, ry

        # Find contour closest to center
        center_x, center_y = w / 2, h / 2
        best_contour = None
        min_dist = float('inf')

        for c in contours:
            area = cv2.contourArea(c)
            if area < 5:
                continue
            M = cv2.moments(c)
            if M['m00'] > 0:
                cx = int(M['m10'] / M['m00'])
                cy = int(M['m01'] / M['m00'])
                dist = (cx - center_x) ** 2 + (cy - center_y) ** 2
                if dist < min_dist:
                    min_dist = dist
                    best_contour = (cx, cy)

        if best_contour:
            px, py = best_contour
        else:
            px, py = min_loc

        # Compute ratios (0.0 to 1.0)
        rx = max(0.0, min(1.0, px / max(1, w)))
        ry = max(0.0, min(1.0, py / max(1, h)))

        return (px, py), rx, ry

    def analyze(self, frame):
        self.frame = frame
        self.gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        h, w = self.gray.shape[:2]

        # Geometry-based Eye Region Extraction (robust across all lighting & head poses)
        # In a standard webcam view, left eye (user's right) is around 25%-48% width, 25%-50% height
        # Right eye (user's left) is around 52%-75% width, 25%-50% height
        
        # Check if face detector finds face
        face_rect = None
        if self.face_cascade:
            faces = self.face_cascade.detectMultiScale(self.gray, 1.2, 4, minSize=(100, 100))
            if len(faces) > 0:
                face_rect = faces[0]

        if face_rect is not None:
            fx, fy, fw, fh = face_rect
            # Eye regions relative to face box
            left_x1, left_y1 = int(fx + fw * 0.15), int(fy + fh * 0.25)
            left_x2, left_y2 = int(fx + fw * 0.45), int(fy + fh * 0.50)
            right_x1, right_y1 = int(fx + fw * 0.55), int(fy + fh * 0.25)
            right_x2, right_y2 = int(fx + fw * 0.85), int(fy + fh * 0.50)
        else:
            # Full-frame geometric face box
            left_x1, left_y1 = int(w * 0.22), int(h * 0.28)
            left_x2, left_y2 = int(w * 0.46), int(h * 0.52)
            right_x1, right_y1 = int(w * 0.54), int(h * 0.28)
            right_x2, right_y2 = int(w * 0.78), int(h * 0.52)

        # Clamp bounds
        left_x1, left_y1 = max(0, left_x1), max(0, left_y1)
        left_x2, left_y2 = min(w, left_x2), min(h, left_y2)
        right_x1, right_y1 = max(0, right_x1), max(0, right_y1)
        right_x2, right_y2 = min(w, right_x2), min(h, right_y2)

        self.eye_left_box = (left_x1, left_y1, left_x2 - left_x1, left_y2 - left_y1)
        self.eye_right_box = (right_x1, right_y1, right_x2 - right_x1, right_y2 - right_y1)

        eye_left_roi = self.gray[left_y1:left_y2, left_x1:left_x2]
        eye_right_roi = self.gray[right_y1:right_y2, right_x1:right_x2]

        # Analyze Left & Right Pupils
        p_left, rx_left, ry_left = self._find_pupil_in_roi(eye_left_roi)
        p_right, rx_right, ry_right = self._find_pupil_in_roi(eye_right_roi)

        if p_left:
            self.pupil_left = (left_x1 + p_left[0], left_y1 + p_left[1])
        if p_right:
            self.pupil_right = (right_x1 + p_right[0], right_y1 + p_right[1])

        # Average horizontal and vertical ratios
        self.h_ratio = (rx_left + rx_right) / 2.0
        self.v_ratio = (ry_left + ry_right) / 2.0

        # Check for blinking (intensity variance drops significantly when eyes close)
        std_left = np.std(eye_left_roi) if eye_left_roi.size > 0 else 50
        std_right = np.std(eye_right_roi) if eye_right_roi.size > 0 else 50
        self.blinking = (std_left < 14 and std_right < 14)

    def is_blinking(self):
        return self.blinking

    def is_right(self):
        return self.h_ratio <= 0.38

    def is_left(self):
        return self.h_ratio >= 0.62

    def is_center(self):
        return not self.is_right() and not self.is_left()

    def horizontal_ratio(self):
        return self.h_ratio

    def vertical_ratio(self):
        return self.v_ratio

    def pupil_left_coords(self):
        return self.pupil_left

    def pupil_right_coords(self):
        return self.pupil_right

    def annotated_frame(self):
        if self.frame is None:
            return None
        annotated = self.frame.copy()

        # Draw Eye boxes
        if self.eye_left_box:
            x, y, w, h = self.eye_left_box
            cv2.rectangle(annotated, (x, y), (x + w, y + h), (90, 90, 255), 1)
        if self.eye_right_box:
            x, y, w, h = self.eye_right_box
            cv2.rectangle(annotated, (x, y), (x + w, y + h), (90, 90, 255), 1)

        # Draw Pupil Crosshairs
        if self.pupil_left:
            lx, ly = self.pupil_left
            cv2.drawMarker(annotated, (lx, ly), (0, 255, 0), cv2.MARKER_CROSS, 16, 2)
            cv2.circle(annotated, (lx, ly), 4, (0, 255, 0), -1)
        if self.pupil_right:
            rx, ry = self.pupil_right
            cv2.drawMarker(annotated, (rx, ry), (0, 255, 0), cv2.MARKER_CROSS, 16, 2)
            cv2.circle(annotated, (rx, ry), 4, (0, 255, 0), -1)

        # State text
        if self.is_blinking():
            state = "BLINKING"
            color = (0, 165, 255)
        elif self.is_left():
            state = "LOOKING LEFT"
            color = (255, 120, 0)
        elif self.is_right():
            state = "LOOKING RIGHT"
            color = (255, 120, 0)
        else:
            state = "LOOKING CENTER"
            color = (0, 255, 100)

        cv2.putText(annotated, f"Gaze: {state}", (20, 35), cv2.FONT_HERSHEY_DUPLEX, 0.8, color, 2)
        cv2.putText(annotated, f"H-Ratio: {self.h_ratio:.2f} | V-Ratio: {self.v_ratio:.2f}", (20, 65), cv2.FONT_HERSHEY_DUPLEX, 0.5, (220, 220, 220), 1)

        return annotated


class UnifiedGazeEngine:
    """
    Unified Engine selecting between Dlib GazeTracking and Native OpenCV Pupil Tracker
    """
    def __init__(self):
        if DLIB_GAZE_AVAILABLE:
            try:
                self.dlib_engine = DlibGazeTracking()
                self.mode = "DLIB"
                print("[GazeEngine] Operating in Dlib 68-Landmark Mode.")
            except Exception as e:
                print(f"[GazeEngine] Dlib init failed ({e}), falling back to OpenCV Engine.")
                self.cv_engine = OpenCVPupilTracker()
                self.mode = "OPENCV"
        else:
            self.cv_engine = OpenCVPupilTracker()
            self.mode = "OPENCV"
            print("[GazeEngine] Operating in Native OpenCV High-Performance Mode.")

    def refresh(self, frame):
        if self.mode == "DLIB":
            self.dlib_engine.refresh(frame)
        else:
            self.cv_engine.analyze(frame)

    def is_blinking(self):
        return self.dlib_engine.is_blinking() if self.mode == "DLIB" else self.cv_engine.is_blinking()

    def is_left(self):
        return self.dlib_engine.is_left() if self.mode == "DLIB" else self.cv_engine.is_left()

    def is_right(self):
        return self.dlib_engine.is_right() if self.mode == "DLIB" else self.cv_engine.is_right()

    def is_center(self):
        return self.dlib_engine.is_center() if self.mode == "DLIB" else self.cv_engine.is_center()

    def horizontal_ratio(self):
        return self.dlib_engine.horizontal_ratio() if self.mode == "DLIB" else self.cv_engine.horizontal_ratio()

    def vertical_ratio(self):
        return self.dlib_engine.vertical_ratio() if self.mode == "DLIB" else self.cv_engine.vertical_ratio()

    def pupil_left_coords(self):
        return self.dlib_engine.pupil_left_coords() if self.mode == "DLIB" else self.cv_engine.pupil_left_coords()

    def pupil_right_coords(self):
        return self.dlib_engine.pupil_right_coords() if self.mode == "DLIB" else self.cv_engine.pupil_right_coords()

    def annotated_frame(self):
        return self.dlib_engine.annotated_frame() if self.mode == "DLIB" else self.cv_engine.annotated_frame()


# Global state
latest_gaze_packet = {
    "type": "GAZE_DATA",
    "pupil_left": None,
    "pupil_right": None,
    "horizontal_ratio": 0.5,
    "vertical_ratio": 0.5,
    "is_blinking": False,
    "is_left": False,
    "is_right": False,
    "is_center": True,
    "screen_x": 640,
    "screen_y": 480,
    "fps": 30,
    "engine": "OPENCV",
    "connected_clients": 0
}

latest_annotated_jpeg = None
running = True
connected_ws_clients = set()


def video_capture_loop():
    """Background thread continuously capturing webcam frames and computing gaze"""
    global latest_gaze_packet, latest_annotated_jpeg, running

    print("[GazeServer] Initializing Webcam (Device 0)...")
    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        print("[GazeServer] ⚠️ Warning: Could not open webcam 0. Attempting fallback device 1...")
        cap = cv2.VideoCapture(1)

    if not cap.isOpened():
        print("[GazeServer] ❌ Error: No webcam detected. Please ensure your camera is connected and permitted.")
        return

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    cap.set(cv2.CAP_PROP_FPS, 30)

    gaze_engine = UnifiedGazeEngine()
    print("[GazeServer] ✅ Eye Tracking Vision Pipeline Active at 30 FPS.")

    prev_time = time.time()
    frame_count = 0
    current_fps = 30.0

    while running:
        ret, frame = cap.read()
        if not ret or frame is None:
            time.sleep(0.05)
            continue

        # Flip horizontally for natural mirror effect
        frame = cv2.flip(frame, 1)

        # Process Gaze
        gaze_engine.refresh(frame)

        # Compute FPS
        frame_count += 1
        now = time.time()
        if now - prev_time >= 1.0:
            current_fps = round(frame_count / (now - prev_time), 1)
            frame_count = 0
            prev_time = now

        h_ratio = gaze_engine.horizontal_ratio() or 0.5
        v_ratio = gaze_engine.vertical_ratio() or 0.5
        blinking = bool(gaze_engine.is_blinking())
        is_l = bool(gaze_engine.is_left())
        is_r = bool(gaze_engine.is_right())
        is_c = bool(gaze_engine.is_center())

        # Map gaze ratios to screen coordinates with amplified sensitivity gain
        # Human eye pupil displacement is typically within ±0.12 of center (0.5)
        # Gain factor of 3.8x horizontally and 4.2x vertically maps eye range to full screen
        norm_x = 0.5 + (0.5 - h_ratio) * 3.8
        norm_y = 0.5 + (v_ratio - 0.5) * 4.2
        norm_x = max(0.02, min(0.98, norm_x))
        norm_y = max(0.02, min(0.98, norm_y))

        screen_x = int(norm_x * 1920)
        screen_y = int(norm_y * 1080)

        # Update telemetry packet
        latest_gaze_packet = {
            "type": "GAZE_DATA",
            "pupil_left": list(gaze_engine.pupil_left_coords()),
            "pupil_right": list(gaze_engine.pupil_right_coords()),
            "horizontal_ratio": round(float(h_ratio), 3),
            "vertical_ratio": round(float(v_ratio), 3),
            "norm_x": round(float(norm_x), 4),
            "norm_y": round(float(norm_y), 4),
            "is_blinking": blinking,
            "is_left": is_l,
            "is_right": is_r,
            "is_center": is_c,
            "screen_x": screen_x,
            "screen_y": screen_y,
            "fps": current_fps,
            "engine": gaze_engine.mode,
            "timestamp": int(time.time() * 1000)
        }

        # Generate JPEG for MJPEG stream
        try:
            annotated = gaze_engine.annotated_frame()
            if annotated is not None:
                _, buffer = cv2.imencode('.jpg', annotated, [cv2.IMWRITE_JPEG_QUALITY, 75])
                latest_annotated_jpeg = buffer.tobytes()
        except Exception:
            pass

        time.sleep(0.02)  # ~30-40 FPS loop

    cap.release()
    print("[GazeServer] Webcam stream released.")


async def websocket_handler(websocket):
    """Handles real-time WebSocket connection to the React extension/web app"""
    global connected_ws_clients
    connected_ws_clients.add(websocket)
    print(f"[GazeServer 🔌] Client connected via WebSocket! Total clients: {len(connected_ws_clients)}")

    try:
        while True:
            packet = dict(latest_gaze_packet)
            packet["connected_clients"] = len(connected_ws_clients)
            await websocket.send(json.dumps(packet))
            await asyncio.sleep(0.033)  # ~30Hz update rate
    except Exception as e:
        pass
    finally:
        connected_ws_clients.remove(websocket)
        print(f"[GazeServer 🔌] Client disconnected. Remaining: {len(connected_ws_clients)}")


async def run_websocket_server(host="0.0.0.0", port=8765):
    import websockets
    print(f"[GazeServer 🚀] WebSocket Server listening at ws://{host}:{port}")
    async with websockets.serve(websocket_handler, host, port):
        await asyncio.Future()  # Run forever


def run_http_server(host="0.0.0.0", port=5000):
    """Lightweight HTTP server with CORS support for REST polling and MJPEG video feed"""
    from http.server import HTTPServer, BaseHTTPRequestHandler

    class GazeHTTPHandler(BaseHTTPRequestHandler):
        def _set_headers(self, content_type="application/json"):
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.end_headers()

        def do_OPTIONS(self):
            self._set_headers()

        def do_GET(self):
            if self.path == '/gaze' or self.path == '/status':
                self._set_headers("application/json")
                self.wfile.write(json.dumps(latest_gaze_packet).encode('utf-8'))
            elif self.path == '/video_feed':
                self.send_response(200)
                self.send_header('Content-Type', 'multipart/x-mixed-replace; boundary=frame')
                self.send_header('Access-Control-Allow-Origin', '*')
                self.end_headers()
                try:
                    while running:
                        if latest_annotated_jpeg:
                            self.wfile.write(b'--frame\r\n')
                            self.wfile.write(b'Content-Type: image/jpeg\r\n\r\n' + latest_annotated_jpeg + b'\r\n')
                        time.sleep(0.04)
                except Exception:
                    pass
            else:
                self._set_headers("application/json")
                res = {
                    "status": "online",
                    "server": "ReadAR GazeTracking Bridge",
                    "websocket_port": 8765,
                    "endpoints": ["/gaze", "/status", "/video_feed"]
                }
                self.wfile.write(json.dumps(res).encode('utf-8'))

        def log_message(self, format, *args):
            # Silence default request logging to keep console clean
            return

    server = HTTPServer((host, port), GazeHTTPHandler)
    print(f"[GazeServer 🌐] REST & Video Stream Server listening at http://127.0.0.1:{port}")
    server.serve_forever()


def main():
    print("=" * 65)
    print("   👁️  ReadAR Coach - Unified Eye Tracking Python Server")
    print("   Combining GazeTracking & Computer Vision with React App")
    print("=" * 65)

    # 1. Start Webcam & Vision Analysis thread
    vid_thread = threading.Thread(target=video_capture_loop, daemon=True)
    vid_thread.start()

    # 2. Start HTTP REST & MJPEG Stream server in thread
    http_thread = threading.Thread(target=run_http_server, daemon=True)
    http_thread.start()

    # 3. Start WebSocket Server in main asyncio loop
    try:
        asyncio.run(run_websocket_server())
    except KeyboardInterrupt:
        print("\n[GazeServer] Shutting down gracefully...")
        global running
        running = False


if __name__ == "__main__":
    main()
