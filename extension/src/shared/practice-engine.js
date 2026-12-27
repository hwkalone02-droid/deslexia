// Gaze-to-Context — Shared AI Practice Engine
// Loads the user's real weak words, provides word presentation variants
// (horizontal / vertical / mirrored), adaptive difficulty levels and
// surprise words for the AR AI practice mode.

(function () {
  'use strict';

  const API_BASE_URL = (typeof window !== 'undefined' && window.location && window.location.origin && !window.location.origin.startsWith('chrome-extension'))
    ? window.location.origin
    : 'http://localhost:3000';

  // Presentation ladder: higher level = trickier presentation
  const PRESENTATIONS = [
    { level: 1, name: 'Clear',      hint: 'Read the word',                    transform: 'none',                          mirror: false, rotate: 0,   size: 64 },
    { level: 2, name: 'Colour Pop', hint: 'Same word, a new colour',          transform: 'none',                          mirror: false, rotate: 0,   size: 54 },
    { level: 3, name: 'Vertical',   hint: 'Vertical text — read it',          transform: 'rotate(-90deg)',                mirror: false, rotate: -90, size: 54 },
    { level: 4, name: 'Mirrored',   hint: 'Mirrored text — decode it',        transform: 'scaleX(-1)',                    mirror: true,  rotate: 0,   size: 50 },
    { level: 5, name: 'Mirror Spin', hint: 'Mirrored and upside-down — hard!', transform: 'scaleX(-1) rotate(180deg)',    mirror: true,  rotate: 180, size: 46 },
  ];

  const WORD_COLORS = ['#ffffff', '#ffe082', '#a8edea', '#f8b4c4', '#c5caff', '#b9f6ca'];

  const FONTS = [
    'OpenDyslexic',
    'Atkinson Hyperlegible',
    'Lexend',
    'Comic Sans MS',
    'Georgia',
    'Arial',
    'Verdana',
    'Courier New',
  ];

  // ---- AI-decided surprise styling (test-based practice) ----
  // The reader never configures how words look: the backend AI sends a
  // styleGuide with each drill, and every word gets an unpredictable font,
  // size, colour and letter spacing. No user settings are inherited.
  const STYLE_GUIDE_FALLBACK = {
    fonts: ['Georgia', 'Verdana', 'Courier New', 'Comic Sans MS', 'Arial', 'Lexend'],
    colors: ['#ffffff', '#ffe082', '#a8edea', '#f8b4c4', '#c5caff', '#b9f6ca'],
    sizes: [44, 52, 60, 72, 84],
    letterSpacings: [0, 1, 2, 4],
  };

  const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

  function sanitizeStyleGuide(guide) {
    const g = (guide && typeof guide === 'object') ? guide : {};
    const out = {
      fonts: (Array.isArray(g.fonts) ? g.fonts : [])
        .map((f) => String(f).trim())
        .filter((f) => f && f.length <= 40)
        .slice(0, 8),
      colors: (Array.isArray(g.colors) ? g.colors : [])
        .map((c) => String(c).trim())
        .filter((c) => HEX_COLOR.test(c))
        .slice(0, 8),
      sizes: (Array.isArray(g.sizes) ? g.sizes : [])
        .map((n) => Math.round(Number(n)))
        .filter((n, i, arr) => n >= 32 && n <= 96 && arr.indexOf(n) === i)
        .slice(0, 8),
      letterSpacings: (Array.isArray(g.letterSpacings) ? g.letterSpacings : [])
        .map((n) => Number(n))
        .filter((n, i, arr) => Number.isFinite(n) && n >= 0 && n <= 8 && arr.indexOf(n) === i)
        .slice(0, 6),
    };
    Object.keys(STYLE_GUIDE_FALLBACK).forEach((key) => {
      if (!out[key] || out[key].length < 2) out[key] = STYLE_GUIDE_FALLBACK[key].slice();
    });
    return out;
  }

  // Style for one word: deterministic mix of the AI guide so each word
  // surprises the reader (they cannot configure or predict it).
  function styleFor(level, index, isSurprise, styleGuide) {
    const guide = sanitizeStyleGuide(styleGuide);
    const pick = (arr) => arr[(index * 3 + level) % arr.length];
    return {
      fontFamily: pick(guide.fonts),
      size: pick(guide.sizes),
      color: isSurprise ? '#ffd54f' : pick(guide.colors),
      letterSpacing: pick(guide.letterSpacings),
    };
  }

  // Offline word bank (mirrors the backend fallback bank)
  const FALLBACK_WORDS = [
    'extraordinary', 'responsibility', 'independent', 'unbelievable',
    'comfortable', 'particularly', 'unfortunately', 'international',
    'although', 'however', 'therefore', 'nevertheless',
    'ecosystem', 'hypothesis', 'photosynthesis', 'biodiversity',
    'challenge', 'understand', 'knowledge', 'environment',
    'because', 'between', 'through', 'question',
  ];

  const FALLBACK_SURPRISE = ['aurora', 'quartz', 'zephyr', 'labyrinth', 'twilight', 'galaxy'];

  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (result) => resolve(result || {}));
      } catch (e) {
        resolve({});
      }
    });
  }

  // Words the user struggled with while browsing ordinary web pages
  async function getDifficultWords(limit = 20) {
    const result = await storageGet(['difficultWords']);
    const map = result.difficultWords || {};
    return Object.values(map)
      .map((entry) => ({
        word: entry.word || entry,
        count: entry.count || 1,
        avgDifficulty: (entry.totalDifficulty || 0) / Math.max(entry.count || 1, 1),
      }))
      .sort((a, b) => (b.count * b.avgDifficulty) - (a.count * a.avgDifficulty))
      .slice(0, limit);
  }

  // The AR session reports words that were still hard → they come back next time
  async function recordStruggle(word, difficulty = 70) {
    const cleaned = String(word || '').toLowerCase().replace(/[^a-z'-]/g, '');
    if (cleaned.length < 3) return;
    const result = await storageGet(['difficultWords']);
    const map = result.difficultWords || {};
    const entry = map[cleaned] || { word: cleaned, count: 0, totalDifficulty: 0, lastSeen: 0 };
    entry.count += 1;
    entry.totalDifficulty += Math.round(difficulty);
    entry.lastSeen = Date.now();
    map[cleaned] = entry;
    try {
      await new Promise((resolve) => chrome.storage.local.set({ difficultWords: map }, resolve));
    } catch (e) { /* ignore */ }
  }

  // Ask the backend AI for drill words built from the user's weak spots
  async function fetchDrillWords(knownWords, weakSpots, userId, timeoutMs = 6000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${API_BASE_URL}/api/practice/drill-words`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: userId || 'anonymous',
          knownWords: knownWords,
          weakSpots: weakSpots,
        }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (data && data.success && Array.isArray(data.words) && data.words.length > 0) {
        return data;
      }
      return null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Build a full drill session: words + surprise words + weak spots + style
  async function loadDrillSession() {
    const result = await storageGet(['settings', 'difficultyTriggers', 'userId']);
    const settings = (result.settings && typeof result.settings === 'object') ? result.settings : {};
    const weakSpots = Array.isArray(result.difficultyTriggers) ? result.difficultyTriggers : [];
    const userId = result.userId || 'anonymous';

    const known = await getDifficultWords(20);
    const knownWordStrings = known.map((k) => k.word);

    const remote = await fetchDrillWords(knownWordStrings, weakSpots, userId);

    let words;
    let surpriseWords;
    let source;
    let styleGuide;

    if (remote) {
      words = remote.words.map((w) => (typeof w === 'string' ? { word: w } : w));
      surpriseWords = remote.surpriseWords || [];
      styleGuide = sanitizeStyleGuide(remote.styleGuide);
      source = 'ai';
    } else {
      // Offline fallback: browsing words + bank words matching weak spots
      words = shuffle(FALLBACK_WORDS).slice(0, 15).map((w) => ({
        word: w,
        category: 'fallback',
        suggestedLevel: clamp(Math.floor(w.length / 2), 1, 5),
        source: 'bank',
      }));
      surpriseWords = shuffle(FALLBACK_SURPRISE);
      styleGuide = sanitizeStyleGuide(null);
      source = 'local';
    }

    // Always lead with the user's real difficult words from browsing
    const seen = new Set();
    const merged = [];
    known.forEach((k) => {
      const key = k.word.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push({ word: k.word, category: 'browsing', suggestedLevel: 1, source: 'browsing' });
      }
    });
    words.forEach((w) => {
      const key = String(w.word || '').toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        merged.push(w);
      }
    });

    return {
      words: merged.slice(0, 18),
      surpriseWords: (surpriseWords || []).filter((w) => !seen.has(String(w).toLowerCase())).slice(0, 6),
      weakSpots: weakSpots,
      styleGuide: styleGuide,
      source: source,
      settings: settings,
    };
  }

  // Presentation for a given difficulty level (1-5)
  function presentationFor(level, index, isSurprise) {
    const safeLevel = clamp(Math.round(level), 1, PRESENTATIONS.length);
    const preset = PRESENTATIONS[safeLevel - 1];
    return {
      level: safeLevel,
      name: preset.name,
      hint: isSurprise ? 'Surprise word — at your level!' : preset.hint,
      transform: preset.transform,
      mirror: preset.mirror,
      rotate: preset.rotate,
      fontSize: preset.size,
      color: isSurprise ? '#ffd54f' : WORD_COLORS[(index + safeLevel) % WORD_COLORS.length],
    };
  }

  // Success rate over the most recent results (default window: 8)
  function successRate(results, windowSize = 8) {
    const recent = (results || []).slice(-windowSize);
    if (recent.length === 0) return 0;
    const successes = recent.filter((r) => r.success).length;
    return successes / recent.length;
  }

  // Adaptive difficulty: get good → level up (mirrors etc.), struggle → level down
  function adaptLevel(level, results, windowSize = 8) {
    const recent = (results || []).slice(-windowSize);
    if (recent.length < 6) return { level: level, change: null, rate: successRate(recent) };
    const rate = successRate(recent, windowSize);
    if (rate >= 0.8 && level < PRESENTATIONS.length) {
      return { level: level + 1, change: 'up', rate: rate };
    }
    if (rate < 0.5 && level > 1) {
      return { level: level - 1, change: 'down', rate: rate };
    }
    return { level: level, change: null, rate: rate };
  }

  // Persist a practice session to the backend (best effort)
  async function saveSession(userId, sessionData) {
    try {
      await fetch(`${API_BASE_URL}/api/data/save-reading`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: userId || 'anonymous',
          readingData: { ...sessionData, savedAt: new Date().toISOString() },
        }),
      });
    } catch (e) {
      // Backend offline — session is simply not synced
    }
  }

  window.PracticeEngine = {
    API_BASE_URL,
    PRESENTATIONS,
    WORD_COLORS,
    FONTS,
    STYLE_GUIDE_FALLBACK,
    loadDrillSession,
    presentationFor,
    sanitizeStyleGuide,
    styleFor,
    adaptLevel,
    successRate,
    getDifficultWords,
    recordStruggle,
    saveSession,
    storageGet,
  };
})();
