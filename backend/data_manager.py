# Data Manager for Gaze-to-Context
# Handles data storage, retrieval, and analytics

import os
import json
import math
import numpy as np
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Any
from collections import defaultdict


def _json_default(obj):
    """JSON hook for numpy scalars (and anything else we can stringify)."""
    try:
        if isinstance(obj, np.generic):
            return obj.item()
    except Exception:
        pass
    return str(obj)


class DataManager:
    """Manages user data, sessions, and analytics"""
    
    def __init__(self):
        self.use_firestore = os.environ.get('USE_FIRESTORE', 'false').lower() == 'true'
        
        # In-memory storage for development
        self.users = {}
        self.sessions = {}
        self.baselines = {}
        self.interventions = {}

        # Local JSON store: without it every restart (including the Flask debug
        # reloader) would silently wipe baselines and reading history.
        self.store_path = os.environ.get('DATA_STORE_PATH') or os.path.join(
            os.path.dirname(os.path.abspath(__file__)), 'data_store.json'
        )
        self._load_store()
        
        if self.use_firestore:
            self._init_firestore()

    # ---- Local JSON persistence ---------------------------------------
    def _load_store(self):
        """Restore users/sessions/baselines from disk when present."""
        if self.use_firestore or not os.path.exists(self.store_path):
            return
        try:
            with open(self.store_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            self.users = data.get('users', {}) or {}
            self.sessions = data.get('sessions', {}) or {}
            self.baselines = data.get('baselines', {}) or {}
            self.interventions = data.get('interventions', {}) or {}
        except Exception as e:
            print(f"Could not load local data store: {e}")

    def _persist(self):
        """Write the in-memory store to disk (no-op when using Firestore)."""
        if self.use_firestore:
            return
        payload = {
            'users': self.users,
            'sessions': self.sessions,
            'baselines': self.baselines,
            'interventions': self.interventions,
        }
        try:
            tmp_path = f"{self.store_path}.tmp"
            with open(tmp_path, 'w', encoding='utf-8') as f:
                json.dump(payload, f, default=_json_default)
            os.replace(tmp_path, self.store_path)
        except Exception as e:
            print(f"Could not persist local data store: {e}")

    @staticmethod
    def _safe_mean(values, default=0.0):
        """Mean over finite numbers only — empty/null-heavy input → default.

        Keeps history/stats endpoints emitting valid JSON instead of NaN.
        """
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
    
    def _init_firestore(self):
        """Initialize Firestore client"""
        try:
            import firebase_admin
            from firebase_admin import credentials, firestore
            
            # Check if already initialized
            if not firebase_admin._apps:
                cred_path = os.environ.get('FIREBASE_CREDENTIALS')
                if cred_path:
                    cred = credentials.Certificate(cred_path)
                    firebase_admin.initialize_app(cred)
            
            self.db = firestore.client()
            print("Firestore initialized successfully")
        except Exception as e:
            print(f"Firestore initialization failed: {e}")
            self.use_firestore = False
    
    # User Profile Methods
    def get_user_profile(self, user_id: str) -> Optional[Dict]:
        """Get user profile"""
        if self.use_firestore:
            return self._get_firestore('users', user_id)
        return self.users.get(user_id)
    
    def save_user_profile(self, user_id: str, profile_data: Dict) -> Dict:
        """Save or update user profile"""
        if self.use_firestore:
            return self._save_firestore('users', user_id, profile_data)
        
        # In-memory storage
        if user_id not in self.users:
            self.users[user_id] = {
                'userId': user_id,
                'createdAt': datetime.now().isoformat(),
                'gradeLevel': 8,
                'weaknesses': [],
                'sessions': [],
                'totalWordsRead': 0,
                'averageWPM': 0,
            }
        
        self.users[user_id].update(profile_data)
        self.users[user_id]['updatedAt'] = datetime.now().isoformat()
        self._persist()
        
        return self.users[user_id]
    
    # Baseline Methods
    def get_baseline(self, user_id: str) -> Optional[Dict]:
        """Get user's calibration baseline"""
        if self.use_firestore:
            return self._get_firestore('baselines', user_id)
        return self.baselines.get(user_id)
    
    def save_baseline(self, user_id: str, baseline: Dict) -> Dict:
        """Save user's calibration baseline"""
        if self.use_firestore:
            return self._save_firestore('baselines', user_id, baseline)
        
        self.baselines[user_id] = baseline
        self._persist()
        return baseline
    
    # Session Methods
    def save_session(self, user_id: str, session: Dict) -> Dict:
        """Save reading session"""
        if self.use_firestore:
            return self._save_firestore_subcollection(user_id, 'sessions', session)
        
        # In-memory storage
        if user_id not in self.sessions:
            self.sessions[user_id] = []
        
        session['sessionId'] = len(self.sessions[user_id]) + 1
        self.sessions[user_id].append(session)
        
        # Update user stats
        self._update_user_stats(user_id, session)
        self._persist()
        
        return session
    
    def save_reading_session(self, user_id: str, reading_data: Dict) -> Dict:
        """Save reading session data"""
        session = {
            **reading_data,
            'savedAt': datetime.now().isoformat(),
            'type': 'reading'
        }
        return self.save_session(user_id, session)
    
    def get_user_data(self, user_id: str) -> Dict:
        """Get the full user dataset (profile + sessions) for analysis.

        Many endpoints previously called a method that did not exist, which
        caused the practice-generation route to fail silently.
        """
        profile = self.get_user_profile(user_id) or {}
        sessions = self.get_user_sessions(user_id, limit=90)
        return {
            **profile,
            'userId': user_id,
            'sessions': sessions,
        }

    def get_user_sessions(self, user_id: str, limit: int = 30) -> List[Dict]:
        """Get user's recent sessions"""
        if self.use_firestore:
            return self._get_firestore_subcollection(user_id, 'sessions', limit)
        
        sessions = self.sessions.get(user_id, [])
        return sessions[-limit:] if sessions else []
    
    # Stats Methods
    def get_user_stats(self, user_id: str) -> Dict:
        """Get user's reading statistics.

        Works before a profile exists: sessions alone are enough to compute
        totals (previously stats stayed at 0 because no profile was ever
        created by the extension).
        """
        if self.use_firestore:
            user_data = self._get_firestore('users', user_id) or {}
        else:
            user_data = self.users.get(user_id) or {}
        
        sessions = self.get_user_sessions(user_id)
        
        if not user_data and not sessions:
            return self._get_default_stats()
        
        # Calculate stats from sessions
        total_words = 0
        total_duration = 0
        difficulty_scores = []
        wpm_values = []
        
        for session in sessions:
            total_words += session.get('wordsRead', 0) or 0
            total_duration += session.get('duration', 0) or 0
            difficulty_scores.extend(session.get('difficultyScores') or [])
            if session.get('avgDifficulty') is not None:
                difficulty_scores.append(session.get('avgDifficulty'))
            if session.get('wpm'):
                wpm_values.append(session.get('wpm'))
        
        # Today's stats
        today = datetime.now().date().isoformat()
        today_sessions = [
            s for s in sessions
            if str(s.get('startTime', '') or '').startswith(today)
        ]
        
        today_words = sum(s.get('wordsRead', 0) or 0 for s in today_sessions)
        today_wpm = self._safe_mean(
            [s.get('wpm') for s in today_sessions if s.get('wpm')]
        )
        
        return {
            'wpm': float(user_data.get('averageWPM') or self._safe_mean(wpm_values) or today_wpm),
            'wordsRead': int(total_words),
            'todayWords': int(today_words),
            'todayWPM': float(today_wpm),
            'avgDifficulty': self._safe_mean(difficulty_scores),
            'totalSessions': len(sessions),
            'totalDuration': float(total_duration),
            'improvement': self._calculate_improvement(sessions),
        }
    
    def _calculate_improvement(self, sessions: List[Dict]) -> float:
        """Calculate improvement percentage"""
        if len(sessions) < 2:
            return 0.0
        
        # Compare first 5 sessions with last 5 sessions
        early = sessions[:5]
        late = sessions[-5:]
        
        early_wpm = self._safe_mean([s.get('wpm') for s in early if s.get('wpm')])
        late_wpm = self._safe_mean([s.get('wpm') for s in late if s.get('wpm')])
        
        if early_wpm > 0:
            return float(((late_wpm - early_wpm) / early_wpm) * 100)
        return 0.0
    
    def _update_user_stats(self, user_id: str, session: Dict):
        """Update user statistics after a session"""
        if user_id not in self.users:
            return
        
        user = self.users[user_id]
        user['totalWordsRead'] = user.get('totalWordsRead', 0) + (session.get('wordsRead', 0) or 0)
        
        # Update average WPM
        sessions = self.sessions.get(user_id, [])
        wpm_values = [s.get('wpm', 0) for s in sessions if s.get('wpm')]
        if wpm_values:
            user['averageWPM'] = self._safe_mean(wpm_values)
        
        user['lastSession'] = datetime.now().isoformat()
    
    # History Methods
    def get_user_history(self, user_id: str, days: int = 30) -> Dict:
        """Get user's reading history"""
        sessions = self.get_user_sessions(user_id, limit=100)
        
        # Group by date
        history = defaultdict(list)
        for session in sessions:
            date = str(session.get('startTime', '') or '')[:10]
            if date:
                history[date].append(session)
        
        # Convert to list (means are computed over finite numbers only so the
        # response stays valid JSON — NaN would break response.json() clients)
        history_list = []
        for date in sorted(history.keys(), reverse=True)[:days]:
            day_sessions = history[date]
            difficulties = [
                s.get('difficultyScore') if s.get('difficultyScore') is not None
                else s.get('avgDifficulty')
                for s in day_sessions
            ]
            history_list.append({
                'date': date,
                'sessions': len(day_sessions),
                'wordsRead': sum(s.get('wordsRead', 0) or 0 for s in day_sessions),
                'avgWPM': self._safe_mean(
                    [s.get('wpm') for s in day_sessions if s.get('wpm')]
                ),
                'avgDifficulty': self._safe_mean(difficulties),
            })
        
        return {
            'history': history_list,
            'totalDays': len(history_list),
        }
    
    # Analytics Methods
    def get_reading_heatmap(self, user_id: str, days: int = 30) -> List[Dict]:
        """Get reading speed heatmap data"""
        history = self.get_user_history(user_id, days)
        
        heatmap = []
        for day in history.get('history', []):
            heatmap.append({
                'date': day['date'],
                'value': day.get('avgWPM', 0),
                'sessions': day.get('sessions', 0),
            })
        
        return heatmap
    
    def get_improvement_data(self, user_id: str) -> Dict:
        """Get improvement metrics over time"""
        sessions = self.get_user_sessions(user_id, limit=100)
        
        # Calculate weekly averages
        weekly_data = defaultdict(list)
        for session in sessions:
            date = session.get('startTime', '')
            if date:
                # Get week number
                try:
                    dt = datetime.fromisoformat(date.replace('Z', '+00:00'))
                    week_key = f"{dt.isocalendar()[0]}-W{dt.isocalendar()[1]:02d}"
                    weekly_data[week_key].append(session)
                except:
                    pass
        
        # Calculate weekly averages
        weekly_averages = []
        for week in sorted(weekly_data.keys()):
            week_sessions = weekly_data[week]
            wpm_values = [s.get('wpm', 0) for s in week_sessions if s.get('wpm')]
            
            weekly_averages.append({
                'week': week,
                'avgWPM': self._safe_mean(wpm_values),
                'totalWords': sum(s.get('wordsRead', 0) or 0 for s in week_sessions),
                'sessions': len(week_sessions),
            })
        
        return {
            'weekly': weekly_averages,
            'improvement': self._calculate_improvement(sessions),
            'totalSessions': len(sessions),
        }
    
    # Intervention Methods
    def get_new_interventions(self, user_id: str) -> List[Dict]:
        """Get new interventions for user"""
        if user_id not in self.interventions:
            return []
        
        new_interventions = [
            i for i in self.interventions[user_id]
            if not i.get('seen', False)
        ]
        
        # Mark as seen
        for intervention in new_interventions:
            intervention['seen'] = True
        
        if new_interventions:
            self._persist()
        
        return new_interventions
    
    # Weak Spots Analysis
    def analyze_weak_spots(self, user_data: Dict) -> List[str]:
        """Analyze user's weak spots from historical data"""
        weak_spots = []
        
        if not user_data:
            return ['word_length', 'sentence_complexity']
        
        sessions = user_data.get('sessions', [])
        
        if not sessions:
            return ['word_length', 'sentence_complexity']
        
        # Analyze patterns
        high_difficulty_count = 0
        for session in sessions:
            difficulty_scores = session.get('difficultyScores') or []
            avg_difficulty = self._safe_mean(difficulty_scores)
            
            if avg_difficulty > 60:
                high_difficulty_count += 1
        
        # Determine weak spots based on patterns
        if high_difficulty_count > len(sessions) * 0.3:
            weak_spots.append('high_difficulty')
        
        # Check for specific patterns
        for session in sessions:
            # Word length issues
            if session.get('longWordDifficulty', 0) > 0.5:
                weak_spots.append('word_length')
            
            # Sentence complexity
            if session.get('complexSentenceDifficulty', 0) > 0.5:
                weak_spots.append('sentence_complexity')
            
            # Domain vocabulary
            if session.get('domainVocabDifficulty', 0) > 0.5:
                weak_spots.append('domain_vocabulary')
        
        # Default weak spots if none detected
        if not weak_spots:
            weak_spots = ['word_length', 'sentence_complexity', 'domain_vocabulary']
        
        return list(set(weak_spots))
    
    # Firestore Helper Methods
    def _get_firestore(self, collection: str, doc_id: str) -> Optional[Dict]:
        """Get document from Firestore"""
        try:
            doc = self.db.collection(collection).document(doc_id).get()
            if doc.exists:
                return doc.to_dict()
            return None
        except Exception as e:
            print(f"Firestore get error: {e}")
            return None
    
    def _save_firestore(self, collection: str, doc_id: str, data: Dict) -> Dict:
        """Save document to Firestore"""
        try:
            data['updatedAt'] = datetime.now().isoformat()
            self.db.collection(collection).document(doc_id).set(data, merge=True)
            return data
        except Exception as e:
            print(f"Firestore save error: {e}")
            return data
    
    def _save_firestore_subcollection(self, parent_id: str, subcollection: str, data: Dict) -> Dict:
        """Save to a subcollection"""
        try:
            data['createdAt'] = datetime.now().isoformat()
            self.db.collection('users').document(parent_id).collection(subcollection).add(data)
            return data
        except Exception as e:
            print(f"Firestore subcollection save error: {e}")
            return data
    
    def _get_firestore_subcollection(self, parent_id: str, subcollection: str, limit: int = 30) -> List[Dict]:
        """Get from a subcollection"""
        try:
            docs = (
                self.db.collection('users')
                .document(parent_id)
                .collection(subcollection)
                .order_by('createdAt', direction='DESCENDING')
                .limit(limit)
                .stream()
            )
            return [doc.to_dict() for doc in docs]
        except Exception as e:
            print(f"Firestore subcollection get error: {e}")
            return []
    
    def _get_default_stats(self) -> Dict:
        """Get default stats for new users"""
        return {
            'wpm': 0,
            'wordsRead': 0,
            'todayWords': 0,
            'todayWPM': 0,
            'avgDifficulty': 0,
            'totalSessions': 0,
            'totalDuration': 0,
            'improvement': 0.0,
        }
