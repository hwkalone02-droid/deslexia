@echo off
title ReadAR GazeTracking Server
color 0b
echo ========================================================
echo   ReadAR Coach - Real-Time Eye Tracking Python Server
echo ========================================================
echo.
echo Starting Gaze Server on WebSocket port 8765 & HTTP port 5000...
echo.
python gaze_server.py
pause
