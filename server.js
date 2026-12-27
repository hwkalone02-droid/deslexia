/**
 * Gaze-to-Context Node.js Express Backend & Static Server
 * Port of backend/app.py + serves extension/ web UI on port 3000.
 */

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AlgorithmEngine } from './server/algorithmEngine.js';
import { LLMService } from './server/llmService.js';
import { DataManager } from './server/dataManager.js';
import { KalmanFilterGaze } from './server/kalmanFilter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Initialize services
const algorithmEngine = new AlgorithmEngine();
const llmService = new LLMService();
const dataManager = new DataManager();
const kalmanFilter = new KalmanFilterGaze();

// In-memory cache for active user baselines & sessions
const userBaselines = new Map();
const userSessions = new Map();

// Health check endpoint
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    llm: llmService.getStatus(),
  });
});

// Calibration Endpoints
app.post('/api/calibration/calibrate', (req, res) => {
  try {
    const { userId, gazeData } = req.body || {};
    if (!userId || !gazeData) {
      return res.status(400).json({ error: 'Missing userId or gazeData' });
    }
    const baseline = algorithmEngine.calculateBaseline(gazeData);
    userBaselines.set(userId, baseline);
    dataManager.saveBaseline(userId, baseline);
    return res.json({
      success: true,
      baseline,
      message: 'Calibration complete',
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/calibration/get-baseline/:userId', (req, res) => {
  try {
    const { userId } = req.params;
    const baseline = userBaselines.get(userId) || dataManager.getBaseline(userId);
    if (!baseline) {
      return res.status(404).json({ error: 'No baseline found' });
    }
    return res.json({
      success: true,
      baseline,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Tracking Endpoints
app.post('/api/tracking/start', (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'Missing userId' });
    }

    const session = {
      userId,
      startTime: new Date().toISOString(),
      gazeData: [],
      fixations: [],
      difficultyScores: [],
      wordsRead: 0,
      totalFixationTime: 0,
    };

    userSessions.set(userId, session);
    const baseline = userBaselines.get(userId) || dataManager.getBaseline(userId);

    return res.json({
      success: true,
      sessionId: userSessions.size,
      calibration: Boolean(baseline),
      baseline: baseline || null,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/tracking/stop', (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId || !userSessions.has(userId)) {
      return res.status(400).json({ error: 'No active session' });
    }

    const session = userSessions.get(userId);
    session.endTime = new Date().toISOString();
    session.duration =
      (new Date(session.endTime).getTime() - new Date(session.startTime).getTime()) / 1000;

    dataManager.saveSession(userId, session);
    userSessions.delete(userId);

    return res.json({
      success: true,
      sessionSummary: {
        duration: session.duration,
        wordsRead: session.wordsRead,
        avgDifficulty: dataManager.safeMean(session.difficultyScores),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Algorithm Endpoints
app.post('/api/algorithm/difficulty', (req, res) => {
  try {
    const { userId, gazeData, textContent } = req.body || {};
    if (!userId || !gazeData) {
      return res.status(400).json({ error: 'Missing required data' });
    }

    const baseline = userBaselines.get(userId) || dataManager.getBaseline(userId);
    if (!baseline) {
      return res.status(400).json({
        error: 'No baseline found. Please calibrate first.',
        requiresCalibration: true,
      });
    }

    const smoothedGaze = gazeData.map((pt) => kalmanFilter.filter(pt));
    const currentMetrics = algorithmEngine.calculateCurrentMetrics(smoothedGaze);
    const deviations = algorithmEngine.calculateDeviations(currentMetrics, baseline);
    const difficultyScore = algorithmEngine.calculateDifficultyScore(deviations);
    const flaggedElements = algorithmEngine.flagDifficultElements(
      difficultyScore,
      textContent,
      currentMetrics
    );

    if (userSessions.has(userId)) {
      userSessions.get(userId).difficultyScores.push(difficultyScore);
    }

    return res.json({
      success: true,
      difficultyScore,
      currentMetrics,
      deviations,
      flaggedElements,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/algorithm/metrics', (req, res) => {
  try {
    const { gazeData } = req.body || {};
    if (!gazeData) {
      return res.status(400).json({ error: 'Missing gazeData' });
    }
    const metrics = algorithmEngine.calculateCurrentMetrics(gazeData);
    return res.json({ success: true, metrics });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// LLM Endpoints
app.post('/api/llm/assistance', async (req, res) => {
  try {
    const { userId, difficultyScore, sentence, gazeMetrics, provider } = req.body || {};
    if (!sentence) {
      return res.status(400).json({ error: 'Missing sentence' });
    }
    const userProfile = userId ? dataManager.getUserProfile(userId) : null;
    const assistance = await llmService.generateAssistance(
      sentence,
      difficultyScore,
      gazeMetrics,
      userProfile,
      provider || null
    );
    return res.json({ success: true, assistance });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/llm/practice', async (req, res) => {
  try {
    const { userId, difficultyTriggers } = req.body || {};
    const userProfile = userId ? dataManager.getUserProfile(userId) : null;
    const userData = userId ? dataManager.getUserData(userId) : {};

    const triggers = Array.isArray(difficultyTriggers) && difficultyTriggers.length
      ? difficultyTriggers
      : null;
    const weakSpots = triggers || algorithmEngine.analyzeWeakSpots(userData);

    const rawLevel = userProfile?.gradeLevel ?? userData?.gradeLevel ?? 8;
    const parsedLevel = parseInt(String(rawLevel), 10);
    const userLevel = Number.isFinite(parsedLevel) ? parsedLevel : 8;

    const passages = await llmService.generatePracticePassages(weakSpots, userLevel);
    return res.json({
      success: true,
      practice: passages[0] || null,
      passages,
      weakSpots,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Practice Endpoints
app.post('/api/practice/drill-words', async (req, res) => {
  try {
    const { userId, knownWords = [], weakSpots: reqWeakSpots } = req.body || {};
    const userData = userId ? dataManager.getUserData(userId) : {};
    const weakSpots = reqWeakSpots || algorithmEngine.analyzeWeakSpots(userData);
    const rawLevel = userData?.gradeLevel ?? 8;
    const parsedLevel = parseInt(String(rawLevel), 10);
    const userLevel = Number.isFinite(parsedLevel) ? parsedLevel : 8;

    const result = await llmService.generateDrillWords(weakSpots, userLevel, knownWords, 15);
    return res.json({
      success: true,
      words: result.words,
      surpriseWords: result.surpriseWords,
      styleGuide: result.styleGuide,
      weakSpots,
      userLevel,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/practice/generate', async (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'Missing userId' });
    }
    const userData = dataManager.getUserData(userId);
    const weakSpots = algorithmEngine.analyzeWeakSpots(userData);
    const rawLevel = userData?.gradeLevel ?? 8;
    const parsedLevel = parseInt(String(rawLevel), 10);
    const userLevel = Number.isFinite(parsedLevel) ? parsedLevel : 8;

    const passages = await llmService.generatePracticePassages(weakSpots, userLevel);
    return res.json({
      success: true,
      passages,
      weakSpots,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Data Endpoints
app.post('/api/data/save-reading', (req, res) => {
  try {
    const { userId, readingData } = req.body || {};
    if (!userId || !readingData) {
      return res.status(400).json({ error: 'Missing required data' });
    }
    dataManager.saveReadingSession(userId, readingData);
    return res.json({ success: true, message: 'Reading data saved' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/data/stats/:userId', (req, res) => {
  try {
    const stats = dataManager.getUserStats(req.params.userId);
    return res.json({ success: true, stats });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/data/history/:userId', (req, res) => {
  try {
    const days = parseInt(String(req.query.days || 30), 10) || 30;
    const history = dataManager.getUserHistory(req.params.userId, days);
    return res.json({ success: true, history });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/data/sessions/:userId', (req, res) => {
  try {
    const limit = parseInt(String(req.query.limit || 50), 10) || 50;
    const sessions = dataManager.getUserSessions(req.params.userId, limit).slice().reverse();
    return res.json({ success: true, sessions });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/data/weak-spots/:userId', (req, res) => {
  try {
    const userData = dataManager.getUserData(req.params.userId);
    const sessions = userData.sessions || [];
    const weakSpots = algorithmEngine.analyzeWeakSpots(userData);
    const avgDiff = sessions.length
      ? dataManager.safeMean(
          sessions.map((s) =>
            s.avgDifficulty !== undefined
              ? s.avgDifficulty
              : dataManager.safeMean(s.difficultyScores || [])
          )
        )
      : 0;
    const avgReg = sessions.length
      ? dataManager.safeMean(sessions.map((s) => s.regressions || 0))
      : 0;

    const breakdown = [
      {
        key: 'word_length',
        label: 'Long Words',
        score: sessions.length
          ? Math.min(100, Math.round(avgDiff * 0.85 + (weakSpots.includes('word_length') ? 15 : 0)))
          : 65,
      },
      {
        key: 'sentence_complexity',
        label: 'Complex Sentences',
        score: sessions.length
          ? Math.min(100, Math.round(avgDiff * 0.65 + avgReg * 6 + (weakSpots.includes('sentence_complexity') ? 12 : 0)))
          : 45,
      },
      {
        key: 'domain_vocabulary',
        label: 'Domain Vocabulary',
        score: sessions.length
          ? Math.min(100, Math.round(avgDiff * 0.55 + (weakSpots.includes('domain_vocabulary') ? 18 : 5)))
          : 30,
      },
    ];

    return res.json({
      success: true,
      weakSpots,
      breakdown,
      hasData: sessions.length > 0,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/data/reset/:userId', (req, res) => {
  try {
    const { userId } = req.params;
    dataManager.resetUserData(userId);
    userBaselines.delete(userId);
    userSessions.delete(userId);
    return res.json({ success: true, message: 'User data cleared' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/data/sync', (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'Missing userId' });
    }
    const newInterventions = dataManager.getNewInterventions(userId);
    return res.json({
      success: true,
      newInterventions,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// User Profile Endpoints
app.get('/api/user/profile/:userId', (req, res) => {
  try {
    const profile = dataManager.getUserProfile(req.params.userId);
    if (!profile) {
      return res.status(404).json({ error: 'User not found' });
    }
    return res.json({ success: true, profile });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/user/profile', (req, res) => {
  try {
    const { userId, profile } = req.body || {};
    if (!userId || !profile) {
      return res.status(400).json({ error: 'Missing required data' });
    }
    const saved = dataManager.saveUserProfile(userId, profile);
    return res.json({ success: true, profile: saved });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Analytics Endpoints
app.get('/api/analytics/heatmap/:userId', (req, res) => {
  try {
    const days = parseInt(String(req.query.days || 30), 10) || 30;
    const heatmap = dataManager.getReadingHeatmap(req.params.userId, days);
    return res.json({ success: true, heatmap });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/improvement/:userId', (req, res) => {
  try {
    const improvement = dataManager.getImprovementData(req.params.userId);
    return res.json({ success: true, improvement });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Direct download routes for presentation & captured working screenshots
app.get('/presentation.pptx', (_req, res) => {
  const filePath = path.join(__dirname, 'presentation', 'Gaze-to-Context-Presentation.pptx');
  return res.download(filePath, 'Gaze-to-Context-Presentation.pptx');
});

app.get('/screenshots.zip', (_req, res) => {
  const filePath = path.join(__dirname, 'presentation', 'Gaze-to-Context-Screenshots.zip');
  return res.download(filePath, 'Gaze-to-Context-Screenshots.zip');
});

app.use('/screenshots', express.static(path.join(__dirname, 'presentation', 'screenshots')));

// Serve the existing extension UI as a web app
const extensionDir = path.join(__dirname, 'extension');
app.use(express.static(extensionDir));

// Root route redirects straight to the Dashboard
app.get('/', (_req, res) => {
  res.redirect('/dashboard/dashboard.html');
});

// Fallback for unknown SPA/page routes
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  return res.redirect('/dashboard/dashboard.html');
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST;
const onListening = () => {
  console.log(`Gaze-to-Context server running at:`);
  console.log(`  Local:   http://localhost:${port}`);
  console.log(`  IPv4:    http://127.0.0.1:${port}`);
};
if (host) {
  app.listen(port, host, onListening);
} else {
  app.listen(port, onListening);
}
