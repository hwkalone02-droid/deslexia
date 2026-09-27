# Kalman Filter for Gaze Smoothing
# Implements Kalman filter to smooth noisy eye tracking data

import numpy as np
from typing import Dict, List, Tuple

class KalmanFilterGaze:
    """
    Kalman Filter for smoothing eye tracking gaze data.
    
    State vector: [x, y, vx, vy] (position and velocity)
    Measurement: [x, y] (position only)
    """
    
    def __init__(self):
        # State vector [x, y, vx, vy]
        self.x = np.zeros(4)
        
        # State transition matrix
        self.F = np.eye(4)
        
        # Measurement matrix (we only observe x, y)
        self.H = np.array([
            [1, 0, 0, 0],
            [0, 1, 0, 0]
        ])
        
        # Process noise covariance
        self.Q = np.eye(4) * 0.01
        
        # Measurement noise covariance
        self.R = np.eye(2) * 0.5
        
        # Error covariance matrix
        self.P = np.eye(4) * 1.0
        
        # Identity matrix
        self.I = np.eye(4)
        
        # Track if initialized
        self.initialized = False
        
        # For adaptive noise
        self.innovation_history = []
        self.max_history = 20
    
    def initialize(self, x: float, y: float):
        """Initialize filter with first measurement"""
        self.x = np.array([x, y, 0, 0])
        self.initialized = True
        self.innovation_history = []
    
    def predict(self, dt: float = 1/60) -> np.ndarray:
        """
        Predict next state.
        
        Args:
            dt: Time step (default 1/60 for 60fps)
            
        Returns:
            Predicted state [x, y]
        """
        # Update transition matrix with current dt
        self.F = np.array([
            [1, 0, dt, 0],
            [0, 1, 0, dt],
            [0, 0, 1, 0],
            [0, 0, 0, 1]
        ])
        
        # Predict state
        self.x = self.F @ self.x
        
        # Predict error covariance
        self.P = self.F @ self.P @ self.F.T + self.Q
        
        return self.x[:2]
    
    def update(self, measurement: Tuple[float, float]) -> np.ndarray:
        """
        Update state with measurement.
        
        Args:
            measurement: (x, y) measurement
            
        Returns:
            Updated state [x, y]
        """
        z = np.array(measurement)
        
        if not self.initialized:
            self.initialize(z[0], z[1])
            return self.x[:2]
        
        # Innovation (measurement residual)
        y = z - self.H @ self.x
        
        # Store innovation for adaptive noise
        self.innovation_history.append(y)
        if len(self.innovation_history) > self.max_history:
            self.innovation_history.pop(0)
        
        # Innovation covariance
        S = self.H @ self.P @ self.H.T + self.R
        
        # Kalman gain
        K = self.P @ self.H.T @ np.linalg.inv(S)
        
        # Update state
        self.x = self.x + K @ y
        
        # Update error covariance (Joseph form for numerical stability)
        I_KH = self.I - K @ self.H
        self.P = I_KH @ self.P @ I_KH.T + K @ self.R @ K.T
        
        return self.x[:2]
    
    def filter(self, point: Dict) -> Dict:
        """
        Filter a single gaze point.
        
        Args:
            point: Dict with 'x', 'y', 'timestamp' keys
            
        Returns:
            Filtered point with same structure
        """
        dt = 1/60  # Default time step
        
        if hasattr(self, '_last_timestamp'):
            dt = (point['timestamp'] - self._last_timestamp) / 1000
            dt = max(0.001, min(dt, 0.1))  # Clamp between 1ms and 100ms
        
        self._last_timestamp = point['timestamp']
        
        # Predict
        self.predict(dt)
        
        # Update with measurement
        filtered = self.update((point['x'], point['y']))
        
        return {
            'x': float(filtered[0]),
            'y': float(filtered[1]),
            'timestamp': point['timestamp'],
            'velocity_x': float(self.x[2]),
            'velocity_y': float(self.x[3])
        }
    
    def filter_batch(self, points: List[Dict]) -> List[Dict]:
        """
        Filter a batch of gaze points.
        
        Args:
            points: List of gaze points
            
        Returns:
            List of filtered points
        """
        filtered_points = []
        
        for point in points:
            filtered = self.filter(point)
            filtered_points.append(filtered)
        
        return filtered_points
    
    def reset(self):
        """Reset the filter"""
        self.x = np.zeros(4)
        self.P = np.eye(4) * 1.0
        self.initialized = False
        self.innovation_history = []
        if hasattr(self, '_last_timestamp'):
            del self._last_timestamp
    
    def get_noise_estimate(self) -> float:
        """
        Get current noise estimate based on innovation history.
        
        Returns:
            Estimated measurement noise variance
        """
        if len(self.innovation_history) < 5:
            return float(self.R[0, 0])
        
        innovations = np.array(self.innovation_history)
        return float(np.mean(np.var(innovations, axis=0)))
