# Algorithm Engine for Gaze-to-Context
# Handles baseline calculation, real-time metrics, and difficulty scoring

import numpy as np
import math
from typing import Dict, List, Optional, Tuple
from dataclasses import dataclass
import re


def _finite_mean(values, default=0.0):
    """Mean over finite numbers only — tolerates None/garbage entries."""
    numbers = []
    for value in values:
        try:
            number = float(value)
        except (TypeError, ValueError):
            continue
        if math.isfinite(number):
            numbers.append(number)
    if not numbers:
        return float(default)
    return float(sum(numbers) / len(numbers))

@dataclass
class ReadingBaseline:
    """User's personalized reading baseline"""
    pbfd: float  # Personal Baseline Fixation Duration
    pbr: float   # Personal Baseline Regressions
    pbrs: float  # Personal Baseline Reading Speed
    pbfd_std: float  # Standard deviation for fixation duration
    pbr_std: float   # Standard deviation for regressions
    pbrs_std: float  # Standard deviation for reading speed

@dataclass
class CurrentMetrics:
    """Current real-time reading metrics"""
    cfd: float   # Current Fixation Duration
    crr: float   # Current Regression Rate
    crs: float   # Current Reading Speed
    fixation_count: int
    regression_count: int
    words_read: int

@dataclass
class DeviationScores:
    """Deviation from baseline"""
    fixation_deviation: float
    regression_deviation: float
    speed_deviation: float

class AlgorithmEngine:
    """Core algorithm for reading difficulty detection"""
    
    # Thresholds
    SACCADE_THRESHOLD = 30  # pixels
    FIXATION_THRESHOLD = 100  # ms
    DIFFICULTY_HIGH = 60
    DIFFICULTY_CONFUSION = 75
    DIFFICULTY_INTERVENTION = 90
    
    # Weights for difficulty score
    FIXATION_WEIGHT = 0.5
    REGRESSION_WEIGHT = 0.3
    SPEED_WEIGHT = 0.2
    
    # ZPD (Zone of Proximal Development) multiplier
    ZPD_MULTIPLIER = 1.5
    
    def calculate_baseline(self, gaze_data: List[Dict]) -> Dict:
        """
        Calculate personalized baseline from calibration data
        
        Args:
            gaze_data: List of gaze points with x, y, timestamp
            
        Returns:
            Dictionary with baseline metrics
        """
        if not gaze_data or len(gaze_data) < 10:
            return self._get_default_baseline()
        
        # Extract fixation durations
        fixations = self._extract_fixations(gaze_data)
        fixation_durations = [f['duration'] for f in fixations]
        
        # Calculate regression rate
        regressions = self._count_regressions(gaze_data)
        total_fixations = len(fixations)
        regression_rate = regressions / max(total_fixations, 1)
        
        # Calculate reading speed (WPM)
        total_duration = (gaze_data[-1]['timestamp'] - gaze_data[0]['timestamp']) / 1000
        words_read = self._estimate_words_read(gaze_data)
        wpm = (words_read / max(total_duration, 1)) * 60
        
        # Calculate statistics
        pbfd = np.mean(fixation_durations) if fixation_durations else 200
        pbr = regression_rate
        pbrs = wpm
        
        pbfd_std = np.std(fixation_durations) if len(fixation_durations) > 1 else 50
        pbr_std = 0.1  # Default
        pbrs_std = 20  # Default
        
        return {
            'pbfd': float(pbfd),
            'pbr': float(pbr),
            'pbrs': float(pbrs),
            'pbfd_std': float(pbfd_std),
            'pbr_std': float(pbr_std),
            'pbrs_std': float(pbrs_std),
            'calibrationDate': self._get_timestamp(),
            'sampleSize': len(gaze_data)
        }
    
    def calculate_current_metrics(self, gaze_data: List[Dict]) -> Dict:
        """
        Calculate current real-time reading metrics
        
        Args:
            gaze_data: Recent gaze data (last 10 seconds)
            
        Returns:
            Dictionary with current metrics
        """
        if not gaze_data:
            return self._get_default_metrics()
        
        # Extract fixations
        fixations = self._extract_fixations(gaze_data)
        fixation_durations = [f['duration'] for f in fixations]
        
        # Calculate fixation duration
        cfd = np.mean(fixation_durations) if fixation_durations else 200
        
        # Calculate regression rate
        regressions = self._count_regressions(gaze_data)
        crr = regressions / max(len(fixations), 1)
        
        # Calculate reading speed
        if len(gaze_data) >= 2:
            duration = (gaze_data[-1]['timestamp'] - gaze_data[0]['timestamp']) / 1000
        else:
            duration = 1
        
        words_read = self._estimate_words_read(gaze_data)
        crs = (words_read / max(duration, 1)) * 60
        
        return {
            'cfd': float(cfd),
            'crr': float(crr),
            'crs': float(crs),
            'fixation_count': len(fixations),
            'regression_count': regressions,
            'words_read': words_read
        }
    
    def calculate_deviations(self, current_metrics: Dict, baseline: Dict) -> Dict:
        """
        Calculate deviation scores from baseline
        
        Args:
            current_metrics: Current reading metrics
            baseline: User's baseline
            
        Returns:
            Dictionary with deviation scores
        """
        # Fixation deviation
        if baseline.get('pbfd_std', 0) > 0:
            fixation_dev = (current_metrics['cfd'] - baseline['pbfd']) / baseline['pbfd_std']
        else:
            fixation_dev = (current_metrics['cfd'] - baseline['pbfd']) / max(baseline['pbfd'], 1)
        
        # Regression deviation
        if baseline.get('pbr_std', 0) > 0:
            regression_dev = (current_metrics['crr'] - baseline['pbr']) / baseline['pbr_std']
        else:
            regression_dev = (current_metrics['crr'] - baseline['pbr']) / max(baseline['pbr'], 0.01)
        
        # Speed deviation
        if baseline.get('pbrs_std', 0) > 0:
            speed_dev = (baseline['pbrs'] - current_metrics['crs']) / baseline['pbrs_std']
        else:
            speed_dev = (baseline['pbrs'] - current_metrics['crs']) / max(baseline['pbrs'], 1)
        
        return {
            'fixation_deviation': float(fixation_dev),
            'regression_deviation': float(regression_dev),
            'speed_deviation': float(speed_dev)
        }
    
    def calculate_difficulty_score(self, deviations: Dict) -> float:
        """
        Calculate weighted difficulty score (0-100)
        
        Args:
            deviations: Deviation scores from baseline
            
        Returns:
            Difficulty score between 0 and 100
        """
        # Apply weights
        weighted_score = (
            self.FIXATION_WEIGHT * abs(deviations['fixation_deviation']) +
            self.REGRESSION_WEIGHT * abs(deviations['regression_deviation']) +
            self.SPEED_WEIGHT * abs(deviations['speed_deviation'])
        )
        
        # Normalize to 0-100 scale
        # Using a sigmoid-like transformation to cap at 100
        difficulty_score = min(100, max(0, weighted_score * 20))
        
        return float(difficulty_score)
    
    def flag_difficult_elements(
        self, 
        difficulty_score: float, 
        text_content: str,
        current_metrics: Dict
    ) -> Dict:
        """
        Flag difficult words/sentences based on difficulty score
        
        Args:
            difficulty_score: Current difficulty score
            text_content: Text being read
            current_metrics: Current reading metrics
            
        Returns:
            Dictionary with flagged elements
        """
        result = {
            'level': 'low',
            'flagged_sentences': [],
            'flagged_words': [],
            'should_intervene': False
        }
        
        if difficulty_score > self.DIFFICULTY_INTERVENTION:
            result['level'] = 'critical'
            result['should_intervene'] = True
            result['flagged_sentences'] = self._get_recent_sentences(text_content, 1)
        elif difficulty_score > self.DIFFICULTY_CONFUSION:
            result['level'] = 'high'
            result['flagged_words'] = self._get_difficult_words(text_content)
        elif difficulty_score > self.DIFFICULTY_HIGH:
            result['level'] = 'moderate'
            result['flagged_sentences'] = self._get_recent_sentences(text_content, 1)
        
        return result
    
    def analyze_weak_spots(self, user_data: Dict) -> List[str]:
        """
        Analyze user's weak spots from historical data
        
        Args:
            user_data: User's historical reading data
            
        Returns:
            List of weak spot categories
        """
        weak_spots = []
        
        if not user_data:
            return ['word_length', 'sentence_complexity']
        
        # Analyze patterns
        sessions = user_data.get('sessions', [])
        
        if not sessions:
            return ['word_length', 'sentence_complexity']
        
        # Check for common patterns
        for session in sessions:
            difficulty_scores = session.get('difficultyScores') or []
            avg_difficulty = _finite_mean(difficulty_scores)
            
            if avg_difficulty > 60:
                weak_spots.append('high_difficulty')
        
        # Default weak spots if none detected
        if not weak_spots:
            weak_spots = ['word_length', 'sentence_complexity', 'domain_vocabulary']
        
        return list(set(weak_spots))
    
    def _extract_fixations(self, gaze_data: List[Dict]) -> List[Dict]:
        """Extract fixations from raw gaze data"""
        fixations = []
        current_fixation = None
        
        for i, point in enumerate(gaze_data):
            if i == 0:
                current_fixation = {
                    'x': point['x'],
                    'y': point['y'],
                    'start_time': point['timestamp'],
                    'end_time': point['timestamp'],
                    'points': [point]
                }
                continue
            
            # Calculate distance from current fixation center
            if current_fixation:
                dx = point['x'] - np.mean([p['x'] for p in current_fixation['points']])
                dy = point['y'] - np.mean([p['y'] for p in current_fixation['points']])
                distance = np.sqrt(dx**2 + dy**2)
                
                if distance < self.SACCADE_THRESHOLD:
                    # Same fixation
                    current_fixation['end_time'] = point['timestamp']
                    current_fixation['points'].append(point)
                else:
                    # New fixation
                    duration = current_fixation['end_time'] - current_fixation['start_time']
                    if duration >= self.FIXATION_THRESHOLD:
                        fixations.append({
                            'x': np.mean([p['x'] for p in current_fixation['points']]),
                            'y': np.mean([p['y'] for p in current_fixation['points']]),
                            'duration': duration,
                            'start_time': current_fixation['start_time'],
                            'end_time': current_fixation['end_time']
                        })
                    
                    current_fixation = {
                        'x': point['x'],
                        'y': point['y'],
                        'start_time': point['timestamp'],
                        'end_time': point['timestamp'],
                        'points': [point]
                    }
        
        # Add final fixation
        if current_fixation and current_fixation['points']:
            duration = current_fixation['end_time'] - current_fixation['start_time']
            if duration >= self.FIXATION_THRESHOLD:
                fixations.append({
                    'x': np.mean([p['x'] for p in current_fixation['points']]),
                    'y': np.mean([p['y'] for p in current_fixation['points']]),
                    'duration': duration,
                    'start_time': current_fixation['start_time'],
                    'end_time': current_fixation['end_time']
                })
        
        return fixations
    
    def _count_regressions(self, gaze_data: List[Dict]) -> int:
        """Count backward saccades (regressions)"""
        if len(gaze_data) < 2:
            return 0
        
        regressions = 0
        for i in range(1, len(gaze_data)):
            # Simple regression detection: x position decreased
            if gaze_data[i]['x'] < gaze_data[i-1]['x'] - self.SACCADE_THRESHOLD:
                regressions += 1
        
        return regressions
    
    def _estimate_words_read(self, gaze_data: List[Dict]) -> int:
        """Estimate number of words read based on gaze pattern"""
        if not gaze_data:
            return 0
        
        # Simple estimation: assume average word is 5 characters
        # and user reads left to right
        x_positions = [p['x'] for p in gaze_data]
        x_range = max(x_positions) - min(x_positions)
        
        # Rough estimation
        return max(1, int(x_range / 50))
    
    def _get_recent_sentences(self, text: str, count: int = 1) -> List[str]:
        """Get recent sentences from text"""
        sentences = re.split(r'[.!?]+', text)
        sentences = [s.strip() for s in sentences if s.strip()]
        return sentences[-count:] if sentences else []
    
    def _get_difficult_words(self, text: str) -> List[str]:
        """Identify potentially difficult words"""
        words = text.split()
        difficult_words = []
        
        for word in words:
            # Simple heuristic: words longer than 8 characters
            if len(word) > 8:
                difficult_words.append(word)
        
        return difficult_words[:5]  # Return top 5
    
    def _get_default_baseline(self) -> Dict:
        """Get default baseline for new users"""
        return {
            'pbfd': 200,
            'pbr': 0.1,
            'pbrs': 150,
            'pbfd_std': 50,
            'pbr_std': 0.05,
            'pbrs_std': 30,
            'calibrationDate': self._get_timestamp(),
            'sampleSize': 0,
            'isDefault': True
        }
    
    def _get_default_metrics(self) -> Dict:
        """Get default metrics when no data available"""
        return {
            'cfd': 200,
            'crr': 0,
            'crs': 0,
            'fixation_count': 0,
            'regression_count': 0,
            'words_read': 0
        }
    
    def _get_timestamp(self) -> str:
        """Get current timestamp"""
        from datetime import datetime
        return datetime.now().isoformat()
