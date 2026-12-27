/**
 * Data Manager for Gaze-to-Context
 * Port of backend/data_manager.py using in-memory storage with optional local
 * JSON persistence (Firestore is stubbed out in local/migrated mode).
 */

import fs from 'node:fs';
import path from 'node:path';
import { finiteMean } from './algorithmEngine.js';

function isoWeekKey(dateStr) {
  const dt = new Date(dateStr);
  if (Number.isNaN(dt.getTime())) return null;
  const target = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target - yearStart) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export class DataManager {
  constructor() {
    this.useFirestore = String(process.env.USE_FIRESTORE || 'false').toLowerCase() === 'true';
    if (this.useFirestore) {
      console.warn('[DataManager] Firestore not connected in migrated runtime — using local JSON/in-memory store.');
      this.useFirestore = false;
    }

    this.users = {};
    this.sessions = {};
    this.baselines = {};
    this.interventions = {};

    this.storePath = process.env.DATA_STORE_PATH || path.join(process.cwd(), 'data_store.json');
    this._loadStore();
  }

  _loadStore() {
    if (!fs.existsSync(this.storePath)) return;
    try {
      const raw = fs.readFileSync(this.storePath, 'utf-8');
      const data = JSON.parse(raw);
      this.users = data.users || {};
      this.sessions = data.sessions || {};
      this.baselines = data.baselines || {};
      this.interventions = data.interventions || {};
    } catch (err) {
      console.warn(`Could not load local data store: ${err.message}`);
    }
  }

  _persist() {
    const payload = {
      users: this.users,
      sessions: this.sessions,
      baselines: this.baselines,
      interventions: this.interventions,
    };
    try {
      const tmpPath = `${this.storePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf-8');
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      console.warn(`Could not persist local data store: ${err.message}`);
    }
  }

  safeMean(values, defaultValue = 0.0) {
    return finiteMean(values, defaultValue);
  }

  getUserProfile(userId) {
    return this.users[userId] || null;
  }

  saveUserProfile(userId, profileData) {
    if (!this.users[userId]) {
      this.users[userId] = {
        userId,
        createdAt: new Date().toISOString(),
        gradeLevel: 8,
        weaknesses: [],
        sessions: [],
        totalWordsRead: 0,
        averageWPM: 0,
      };
    }
    Object.assign(this.users[userId], profileData, {
      updatedAt: new Date().toISOString(),
    });
    this._persist();
    return this.users[userId];
  }

  getBaseline(userId) {
    return this.baselines[userId] || null;
  }

  saveBaseline(userId, baseline) {
    this.baselines[userId] = baseline;
    this._persist();
    return baseline;
  }

  saveSession(userId, session) {
    if (!this.sessions[userId]) {
      this.sessions[userId] = [];
    }
    session.sessionId = this.sessions[userId].length + 1;
    this.sessions[userId].push(session);
    this._updateUserStats(userId, session);
    this._persist();
    return session;
  }

  saveReadingSession(userId, readingData) {
    const session = {
      ...readingData,
      savedAt: new Date().toISOString(),
      type: 'reading',
    };
    return this.saveSession(userId, session);
  }

  getUserData(userId) {
    const profile = this.getUserProfile(userId) || {};
    const sessions = this.getUserSessions(userId, 90);
    return {
      ...profile,
      userId,
      sessions,
    };
  }

  getUserSessions(userId, limit = 30) {
    const sessions = this.sessions[userId] || [];
    return sessions.length ? sessions.slice(-limit) : [];
  }

  resetUserData(userId) {
    delete this.users[userId];
    delete this.sessions[userId];
    delete this.baselines[userId];
    delete this.interventions[userId];
    this._persist();
  }

  getUserStats(userId) {
    const userData = this.users[userId] || null;
    const sessions = this.getUserSessions(userId);
    if (!userData && !sessions.length) {
      return this._getDefaultStats();
    }

    let totalWords = 0;
    let totalDuration = 0;
    const difficultyScores = [];
    const wpmValues = [];

    for (const session of sessions) {
      totalWords += session.wordsRead || 0;
      totalDuration += session.duration || 0;
      if (Array.isArray(session.difficultyScores)) {
        difficultyScores.push(...session.difficultyScores);
      }
      if (session.avgDifficulty !== undefined && session.avgDifficulty !== null) {
        difficultyScores.push(session.avgDifficulty);
      }
      if (session.wpm) {
        wpmValues.push(session.wpm);
      }
    }

    const today = new Date().toISOString().slice(0, 10);
    const todaySessions = sessions.filter((s) =>
      String(s.startTime || '').startsWith(today)
    );
    const todayWords = todaySessions.reduce((s, x) => s + (x.wordsRead || 0), 0);
    const todayWPM = this.safeMean(
      todaySessions.map((s) => s.wpm).filter(Boolean)
    );

    return {
      wpm: Number(
        (userData && userData.averageWPM) ||
          this.safeMean(wpmValues) ||
          todayWPM
      ),
      wordsRead: Math.round(totalWords),
      todayWords: Math.round(todayWords),
      todayWPM: Number(todayWPM),
      avgDifficulty: this.safeMean(difficultyScores),
      totalSessions: sessions.length,
      totalDuration: Number(totalDuration),
      improvement: this._calculateImprovement(sessions),
    };
  }

  _calculateImprovement(sessions) {
    if (sessions.length < 2) return 0.0;
    const early = sessions.slice(0, 5);
    const late = sessions.slice(-5);

    const earlyWPM = this.safeMean(early.map((s) => s.wpm).filter(Boolean));
    const lateWPM = this.safeMean(late.map((s) => s.wpm).filter(Boolean));

    if (earlyWPM > 0) {
      return ((lateWPM - earlyWPM) / earlyWPM) * 100;
    }
    return 0.0;
  }

  _updateUserStats(userId, session) {
    if (!this.users[userId]) return;
    const user = this.users[userId];
    user.totalWordsRead = (user.totalWordsRead || 0) + (session.wordsRead || 0);

    const sessions = this.sessions[userId] || [];
    const wpmValues = sessions.map((s) => s.wpm).filter(Boolean);
    if (wpmValues.length) {
      user.averageWPM = this.safeMean(wpmValues);
    }
    user.lastSession = new Date().toISOString();
  }

  getUserHistory(userId, days = 30) {
    const sessions = this.getUserSessions(userId, 100);
    const grouped = new Map();

    for (const session of sessions) {
      const date = String(session.startTime || '').slice(0, 10);
      if (!date) continue;
      if (!grouped.has(date)) grouped.set(date, []);
      grouped.get(date).push(session);
    }

    const sortedDates = [...grouped.keys()].sort().reverse().slice(0, days);
    const historyList = sortedDates.map((date) => {
      const daySessions = grouped.get(date);
      const difficulties = daySessions.map((s) =>
        s.difficultyScore !== undefined && s.difficultyScore !== null
          ? s.difficultyScore
          : s.avgDifficulty
      );
      return {
        date,
        sessions: daySessions.length,
        wordsRead: daySessions.reduce((s, x) => s + (x.wordsRead || 0), 0),
        avgWPM: this.safeMean(daySessions.map((s) => s.wpm).filter(Boolean)),
        avgDifficulty: this.safeMean(difficulties),
      };
    });

    return {
      history: historyList,
      totalDays: historyList.length,
    };
  }

  getReadingHeatmap(userId, days = 30) {
    const history = this.getUserHistory(userId, days);
    return (history.history || []).map((day) => ({
      date: day.date,
      value: day.avgWPM || 0,
      sessions: day.sessions || 0,
    }));
  }

  getImprovementData(userId) {
    const sessions = this.getUserSessions(userId, 100);
    const weekly = new Map();

    for (const session of sessions) {
      if (!session.startTime) continue;
      const key = isoWeekKey(session.startTime);
      if (!key) continue;
      if (!weekly.has(key)) weekly.set(key, []);
      weekly.get(key).push(session);
    }

    const weeklyAverages = [...weekly.keys()].sort().map((week) => {
      const weekSessions = weekly.get(week);
      const wpmValues = weekSessions.map((s) => s.wpm).filter(Boolean);
      return {
        week,
        avgWPM: this.safeMean(wpmValues),
        totalWords: weekSessions.reduce((s, x) => s + (x.wordsRead || 0), 0),
        sessions: weekSessions.length,
      };
    });

    return {
      weekly: weeklyAverages,
      improvement: this._calculateImprovement(sessions),
      totalSessions: sessions.length,
    };
  }

  getNewInterventions(userId) {
    const items = this.interventions[userId];
    if (!items) return [];
    const unseen = items.filter((i) => !i.seen);
    for (const item of unseen) item.seen = true;
    if (unseen.length) this._persist();
    return unseen;
  }

  _getDefaultStats() {
    return {
      wpm: 0,
      wordsRead: 0,
      todayWords: 0,
      todayWPM: 0,
      avgDifficulty: 0,
      totalSessions: 0,
      totalDuration: 0,
      improvement: 0.0,
    };
  }
}
