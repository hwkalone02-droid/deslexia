# Gaze-to-Context Backend API
# Flask application handling algorithm engine, LLM integration, and data storage

import os
import json
import time
import numpy as np
from datetime import datetime, timedelta
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv
from algorithm_engine import AlgorithmEngine
from llm_service import LLMService
from data_manager import DataManager
from kalman_filter import KalmanFilterGaze

# Load environment variables
load_dotenv()

app = Flask(__name__)
CORS(app)

# Initialize services
algorithm_engine = AlgorithmEngine()
llm_service = LLMService()
data_manager = DataManager()
kalman_filter = KalmanFilterGaze()

# In-memory cache for user baselines (in production, use Redis)
user_baselines = {}
user_sessions = {}

@app.route('/api/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    return jsonify({
        'status': 'healthy',
        'timestamp': datetime.now().isoformat(),
        'version': '1.0.0'
    })

# Calibration Endpoints
@app.route('/api/calibration/calibrate', methods=['POST'])
def calibrate():
    """Calibrate user's eye tracking baseline"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        gaze_data = data.get('gazeData')
        
        if not user_id or not gaze_data:
            return jsonify({'error': 'Missing userId or gazeData'}), 400
        
        # Calculate baseline metrics from calibration data
        baseline = algorithm_engine.calculate_baseline(gaze_data)
        
        # Store baseline
        user_baselines[user_id] = baseline
        data_manager.save_baseline(user_id, baseline)
        
        return jsonify({
            'success': True,
            'baseline': baseline,
            'message': 'Calibration complete'
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/calibration/get-baseline/<user_id>', methods=['GET'])
def get_baseline(user_id):
    """Get user's calibration baseline"""
    try:
        baseline = user_baselines.get(user_id) or data_manager.get_baseline(user_id)
        
        if not baseline:
            return jsonify({'error': 'No baseline found'}), 404
        
        return jsonify({
            'success': True,
            'baseline': baseline
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Tracking Endpoints
@app.route('/api/tracking/start', methods=['POST'])
def start_tracking():
    """Start eye tracking session"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        
        if not user_id:
            return jsonify({'error': 'Missing userId'}), 400
        
        # Initialize session
        session = {
            'userId': user_id,
            'startTime': datetime.now().isoformat(),
            'gazeData': [],
            'fixations': [],
            'difficultyScores': [],
            'wordsRead': 0,
            'totalFixationTime': 0,
        }
        
        user_sessions[user_id] = session
        
        # Get user's baseline
        baseline = user_baselines.get(user_id) or data_manager.get_baseline(user_id)
        
        return jsonify({
            'success': True,
            'sessionId': len(user_sessions),
            'calibration': baseline is not None,
            'baseline': baseline
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/tracking/stop', methods=['POST'])
def stop_tracking():
    """Stop eye tracking session and save data"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        
        if not user_id or user_id not in user_sessions:
            return jsonify({'error': 'No active session'}), 400
        
        session = user_sessions[user_id]
        session['endTime'] = datetime.now().isoformat()
        session['duration'] = (
            datetime.fromisoformat(session['endTime']) - 
            datetime.fromisoformat(session['startTime'])
        ).total_seconds()
        
        # Save session data
        data_manager.save_session(user_id, session)
        
        # Remove from active sessions
        del user_sessions[user_id]
        
        return jsonify({
            'success': True,
            'sessionSummary': {
                'duration': session['duration'],
                'wordsRead': session['wordsRead'],
                'avgDifficulty': data_manager._safe_mean(session['difficultyScores']),
            }
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Algorithm Endpoints
@app.route('/api/algorithm/difficulty', methods=['POST'])
def calculate_difficulty():
    """Calculate real-time reading difficulty score"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        gaze_data = data.get('gazeData')
        text_content = data.get('textContent')
        
        if not user_id or not gaze_data:
            return jsonify({'error': 'Missing required data'}), 400
        
        # Get user's baseline
        baseline = user_baselines.get(user_id) or data_manager.get_baseline(user_id)
        
        if not baseline:
            return jsonify({
                'error': 'No baseline found. Please calibrate first.',
                'requiresCalibration': True
            }), 400
        
        # Process gaze data through Kalman filter
        smoothed_gaze = []
        for point in gaze_data:
            smoothed = kalman_filter.filter(point)
            smoothed_gaze.append(smoothed)
        
        # Calculate current metrics
        current_metrics = algorithm_engine.calculate_current_metrics(smoothed_gaze)
        
        # Calculate deviation from baseline
        deviations = algorithm_engine.calculate_deviations(current_metrics, baseline)
        
        # Calculate weighted difficulty score
        difficulty_score = algorithm_engine.calculate_difficulty_score(deviations)
        
        # Get flagged words/sentences
        flagged_elements = algorithm_engine.flag_difficult_elements(
            difficulty_score, 
            text_content, 
            current_metrics
        )
        
        # Update session data
        if user_id in user_sessions:
            user_sessions[user_id]['difficultyScores'].append(difficulty_score)
        
        return jsonify({
            'success': True,
            'difficultyScore': difficulty_score,
            'currentMetrics': current_metrics,
            'deviations': deviations,
            'flaggedElements': flagged_elements,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/algorithm/metrics', methods=['POST'])
def calculate_metrics():
    """Calculate detailed reading metrics"""
    try:
        data = request.get_json()
        gaze_data = data.get('gazeData')
        
        if not gaze_data:
            return jsonify({'error': 'Missing gazeData'}), 400
        
        metrics = algorithm_engine.calculate_current_metrics(gaze_data)
        
        return jsonify({
            'success': True,
            'metrics': metrics
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# LLM Endpoints
@app.route('/api/llm/assistance', methods=['POST'])
def get_assistance():
    """Get AI-powered reading assistance"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        difficulty_score = data.get('difficultyScore')
        sentence = data.get('sentence')
        gaze_metrics = data.get('gazeMetrics')
        
        if not sentence:
            return jsonify({'error': 'Missing sentence'}), 400
        
        # Get user profile for personalized assistance
        user_profile = data_manager.get_user_profile(user_id) if user_id else None
        
        # Generate assistance using LLM
        assistance = llm_service.generate_assistance(
            sentence=sentence,
            difficulty_score=difficulty_score,
            gaze_metrics=gaze_metrics,
            user_profile=user_profile
        )
        
        return jsonify({
            'success': True,
            'assistance': assistance
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/llm/practice', methods=['POST'])
def generate_practice():
    """Generate personalized practice passages (legacy route).

    Kept for compatibility: returns the same collection as
    /api/practice/generate, plus a single `practice` entry.
    """
    try:
        data = request.get_json() or {}
        user_id = data.get('userId')
        difficulty_triggers = data.get('difficultyTriggers') or []

        user_profile = data_manager.get_user_profile(user_id) if user_id else None
        user_data = data_manager.get_user_data(user_id) if user_id else {}

        weak_spots = difficulty_triggers or algorithm_engine.analyze_weak_spots(user_data)

        raw_level = (user_profile or {}).get('gradeLevel') or (user_data or {}).get('gradeLevel', 8)
        try:
            user_level = int(raw_level)
        except (TypeError, ValueError):
            user_level = 8

        passages = llm_service.generate_practice_passages(
            weak_spots=weak_spots,
            user_level=user_level,
        )

        return jsonify({
            'success': True,
            'practice': passages[0] if passages else None,
            'passages': passages,
            'weakSpots': weak_spots,
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Practice Endpoints
@app.route('/api/practice/drill-words', methods=['POST'])
def generate_drill_words():
    """Generate AR practice drill words from the user's real weak spots.

    Accepts difficult words the user struggled with while browsing
    (knownWords) and merges them with LLM-generated words targeting
    their analyzed weak-spot categories.
    """
    try:
        data = request.get_json() or {}
        user_id = data.get('userId')
        known_words = data.get('knownWords') or []
        weak_spots = data.get('weakSpots')

        # Analyze weak spots from reading history when not provided
        user_data = data_manager.get_user_data(user_id) if user_id else {}
        if not weak_spots:
            weak_spots = algorithm_engine.analyze_weak_spots(user_data)

        user_level = user_data.get('gradeLevel', 8) if user_data else 8

        result = llm_service.generate_drill_words(
            weak_spots=weak_spots,
            user_level=user_level,
            known_words=known_words,
            count=15,
        )

        return jsonify({
            'success': True,
            'words': result['words'],
            'surpriseWords': result['surpriseWords'],
            'styleGuide': result.get('styleGuide'),
            'weakSpots': weak_spots,
            'userLevel': user_level,
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/practice/generate', methods=['POST'])
def generate_practice_passage():
    """Generate personalized practice passage based on user's weak spots"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        difficulty_triggers = data.get('difficultyTriggers')
        
        if not user_id:
            return jsonify({'error': 'Missing userId'}), 400
        
        # Get user's historical data
        user_data = data_manager.get_user_data(user_id)
        
        # Analyze weak spots from historical data
        weak_spots = algorithm_engine.analyze_weak_spots(user_data)
        
        # Generate practice passages
        passages = llm_service.generate_practice_passages(
            weak_spots=weak_spots,
            user_level=user_data.get('gradeLevel', 8) if user_data else 8
        )
        
        return jsonify({
            'success': True,
            'passages': passages,
            'weakSpots': weak_spots
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Data Endpoints
@app.route('/api/data/save-reading', methods=['POST'])
def save_reading_data():
    """Save reading session data"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        reading_data = data.get('readingData')
        
        if not user_id or not reading_data:
            return jsonify({'error': 'Missing required data'}), 400
        
        data_manager.save_reading_session(user_id, reading_data)
        
        return jsonify({
            'success': True,
            'message': 'Reading data saved'
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/data/stats/<user_id>', methods=['GET'])
def get_user_stats(user_id):
    """Get user's reading statistics"""
    try:
        stats = data_manager.get_user_stats(user_id)
        
        return jsonify({
            'success': True,
            'stats': stats
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/data/history/<user_id>', methods=['GET'])
def get_user_history(user_id):
    """Get user's reading history"""
    try:
        history = data_manager.get_user_history(user_id)
        
        return jsonify({
            'success': True,
            'history': history
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/data/sync', methods=['POST'])
def sync_data():
    """Sync data and check for new interventions"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        
        if not user_id:
            return jsonify({'error': 'Missing userId'}), 400
        
        # Check for new interventions
        interventions = data_manager.get_new_interventions(user_id)
        
        return jsonify({
            'success': True,
            'newInterventions': interventions,
            'timestamp': datetime.now().isoformat()
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# User Profile Endpoints
@app.route('/api/user/profile/<user_id>', methods=['GET'])
def get_user_profile(user_id):
    """Get user profile"""
    try:
        profile = data_manager.get_user_profile(user_id)
        
        if not profile:
            return jsonify({'error': 'User not found'}), 404
        
        return jsonify({
            'success': True,
            'profile': profile
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/user/profile', methods=['POST'])
def create_user_profile():
    """Create or update user profile"""
    try:
        data = request.get_json()
        user_id = data.get('userId')
        profile_data = data.get('profile')
        
        if not user_id or not profile_data:
            return jsonify({'error': 'Missing required data'}), 400
        
        profile = data_manager.save_user_profile(user_id, profile_data)
        
        return jsonify({
            'success': True,
            'profile': profile
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

# Analytics Endpoints
@app.route('/api/analytics/heatmap/<user_id>', methods=['GET'])
def get_reading_heatmap(user_id):
    """Get reading speed heatmap data"""
    try:
        days = request.args.get('days', 30, type=int)
        heatmap_data = data_manager.get_reading_heatmap(user_id, days)
        
        return jsonify({
            'success': True,
            'heatmap': heatmap_data
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/analytics/improvement/<user_id>', methods=['GET'])
def get_improvement_data(user_id):
    """Get improvement metrics over time"""
    try:
        improvement = data_manager.get_improvement_data(user_id)
        
        return jsonify({
            'success': True,
            'improvement': improvement
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    # Off by default: debug mode restarts on file changes and exposes the
    # Werkzeug debugger on 0.0.0.0. Set FLASK_DEBUG=True while developing.
    debug = os.environ.get('FLASK_DEBUG', 'False').lower() == 'true'
    
    print(f"Starting Gaze-to-Context backend on port {port}")
    app.run(host='0.0.0.0', port=port, debug=debug)
