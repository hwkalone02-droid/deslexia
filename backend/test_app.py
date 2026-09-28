# Tests for the Gaze-to-Context backend
#
# Run from the backend directory:
#     python -m unittest -v
# or from the project root:
#     python -m unittest discover -s backend -p "test_*.py" -v

import json
import os
import tempfile
import unittest

# Configure before importing the app: point the local data store at a temp
# file so tests never touch real user data.
_TEST_STORE = os.path.join(tempfile.gettempdir(), 'gaze-to-context-test-store.json')
os.environ['DATA_STORE_PATH'] = _TEST_STORE
os.environ['FLASK_DEBUG'] = 'False'
os.environ['USE_FIRESTORE'] = 'false'

import app as app_module  # noqa: E402
from algorithm_engine import AlgorithmEngine  # noqa: E402


def _reject_non_finite(constant):
    """Reject NaN/Infinity so a 'valid JSON' assertion is meaningful."""
    raise ValueError(f'non-finite JSON value: {constant}')


def parse_strict(text):
    return json.loads(text, parse_constant=_reject_non_finite)


def gaze_samples(count=60):
    return [{'x': 100 + i * 3, 'y': 200, 'timestamp': i * 30} for i in range(count)]


class BackendTestCase(unittest.TestCase):
    def setUp(self):
        if os.path.exists(_TEST_STORE):
            os.remove(_TEST_STORE)
        # Re-initialise so every test starts with empty in-memory storage
        app_module.data_manager.__init__()
        app_module.user_baselines.clear()
        app_module.user_sessions.clear()
        self.client = app_module.app.test_client()

    def tearDown(self):
        if os.path.exists(_TEST_STORE):
            os.remove(_TEST_STORE)

    # ---- core routes -------------------------------------------------
    def test_health(self):
        response = self.client.get('/api/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(parse_strict(response.get_data(as_text=True))['status'], 'healthy')

    def test_calibration_then_difficulty(self):
        calibrate = self.client.post(
            '/api/calibration/calibrate',
            json={'userId': 'test-user', 'gazeData': gaze_samples()},
        )
        self.assertEqual(calibrate.status_code, 200)
        payload = parse_strict(calibrate.get_data(as_text=True))
        self.assertTrue(payload['success'])
        self.assertIn('pbfd', payload['baseline'])

        difficulty = self.client.post(
            '/api/algorithm/difficulty',
            json={'userId': 'test-user', 'gazeData': gaze_samples()},
        )
        self.assertEqual(difficulty.status_code, 200)
        result = parse_strict(difficulty.get_data(as_text=True))
        self.assertTrue(result['success'])
        self.assertGreaterEqual(result['difficultyScore'], 0)
        self.assertLessEqual(result['difficultyScore'], 100)

    def test_difficulty_without_baseline_requires_calibration(self):
        response = self.client.post(
            '/api/algorithm/difficulty',
            json={'userId': 'no-baseline', 'gazeData': gaze_samples()},
        )
        self.assertEqual(response.status_code, 400)
        payload = parse_strict(response.get_data(as_text=True))
        self.assertTrue(payload['requiresCalibration'])

    # ---- practice routes --------------------------------------------
    def test_llm_practice_route_returns_passages(self):
        # Regression test: this route used to 500 on a missing method
        response = self.client.post(
            '/api/llm/practice',
            json={'userId': 'test-user', 'difficultyTriggers': ['word_length']},
        )
        self.assertEqual(response.status_code, 200)
        payload = parse_strict(response.get_data(as_text=True))
        self.assertTrue(payload['success'])
        self.assertTrue(payload['passages'])
        self.assertIn('title', payload['practice'])

    def test_practice_generate(self):
        response = self.client.post(
            '/api/practice/generate',
            json={'userId': 'test-user', 'difficultyTriggers': []},
        )
        self.assertEqual(response.status_code, 200)
        payload = parse_strict(response.get_data(as_text=True))
        self.assertTrue(payload['success'])
        self.assertTrue(payload['passages'])

    def test_drill_words(self):
        response = self.client.post(
            '/api/practice/drill-words',
            json={'userId': 'test-user', 'knownWords': ['photosynthesis']},
        )
        self.assertEqual(response.status_code, 200)
        payload = parse_strict(response.get_data(as_text=True))
        self.assertTrue(payload['success'])
        self.assertTrue(payload['words'])
        self.assertIn('styleGuide', payload)

    # ---- data endpoints ---------------------------------------------
    def test_history_is_valid_json_for_sparse_sessions(self):
        # A practice-style session (no per-score array) used to yield NaN
        saved = self.client.post(
            '/api/data/save-reading',
            json={
                'userId': 'test-user',
                'readingData': {
                    'startTime': '2026-09-27T10:00:00',
                    'endTime': '2026-09-27T10:05:00',
                    'wordsRead': 300,
                    'wpm': 140,
                    'duration': 300,
                    'mode': 'practice',
                },
            },
        )
        self.assertEqual(saved.status_code, 200)

        response = self.client.get('/api/data/history/test-user')
        self.assertEqual(response.status_code, 200)
        payload = parse_strict(response.get_data(as_text=True))  # raises on NaN
        day = payload['history']['history'][0]
        self.assertEqual(day['avgWPM'], 140)
        self.assertEqual(day['avgDifficulty'], 0)

    def test_stats_work_without_a_profile(self):
        self.client.post(
            '/api/data/save-reading',
            json={
                'userId': 'test-user',
                'readingData': {
                    'startTime': '2026-09-27T10:00:00',
                    'endTime': '2026-09-27T10:05:00',
                    'wordsRead': 300,
                    'wpm': 140,
                    'duration': 300,
                },
            },
        )

        response = self.client.get('/api/data/stats/test-user')
        self.assertEqual(response.status_code, 200)
        stats = parse_strict(response.get_data(as_text=True))['stats']
        self.assertEqual(stats['totalSessions'], 1)
        self.assertEqual(stats['wordsRead'], 300)
        self.assertEqual(stats['wpm'], 140)

    def test_session_survives_restart(self):
        self.client.post(
            '/api/data/save-reading',
            json={
                'userId': 'test-user',
                'readingData': {
                    'startTime': '2026-09-27T10:00:00',
                    'wordsRead': 120,
                    'wpm': 130,
                    'duration': 60,
                },
            },
        )

        # Simulates the Flask debug reloader / a server restart
        app_module.data_manager.__init__()

        response = self.client.get('/api/data/stats/test-user')
        stats = parse_strict(response.get_data(as_text=True))['stats']
        self.assertEqual(stats['totalSessions'], 1)
        self.assertEqual(stats['wordsRead'], 120)

    def test_improvement_and_heatmap_are_finite(self):
        for index in range(3):
            self.client.post(
                '/api/data/save-reading',
                json={
                    'userId': 'test-user',
                    'readingData': {
                        'startTime': f'2026-09-2{index + 5}T10:00:00',
                        'wordsRead': 100 + index * 50,
                        'wpm': 120 + index * 10,
                        'duration': 120,
                    },
                },
            )

        for url in (
            '/api/analytics/improvement/test-user',
            '/api/analytics/heatmap/test-user?days=7',
        ):
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200)
            parse_strict(response.get_data(as_text=True))


class AlgorithmEngineTestCase(unittest.TestCase):
    def test_weak_spot_analysis_tolerates_null_scores(self):
        engine = AlgorithmEngine()
        weak_spots = engine.analyze_weak_spots({
            'sessions': [{'difficultyScores': [None, None]}],
        })
        self.assertTrue(weak_spots)

    def test_baseline_from_short_input_uses_defaults(self):
        engine = AlgorithmEngine()
        baseline = engine.calculate_baseline([{'x': 1, 'y': 2, 'timestamp': 0}])
        self.assertTrue(baseline['isDefault'])


if __name__ == '__main__':
    unittest.main()
