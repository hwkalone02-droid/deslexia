/**
 * Algorithm Engine for Gaze-to-Context
 * Pure JS port of backend/algorithm_engine.py
 */

export function finiteMean(values, defaultValue = 0.0) {
  if (!Array.isArray(values)) return Number(defaultValue);
  const numbers = [];
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    const num = Number(value);
    if (Number.isFinite(num)) {
      numbers.push(num);
    }
  }
  if (!numbers.length) return Number(defaultValue);
  return numbers.reduce((a, b) => a + b, 0) / numbers.length;
}

function stdDev(values) {
  if (!values || values.length <= 1) return 0;
  const avg = finiteMean(values);
  const variance = values.reduce((s, v) => s + (v - avg) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export class AlgorithmEngine {
  constructor() {
    this.SACCADE_THRESHOLD = 30; // pixels
    this.FIXATION_THRESHOLD = 100; // ms
    this.DIFFICULTY_HIGH = 60;
    this.DIFFICULTY_CONFUSION = 75;
    this.DIFFICULTY_INTERVENTION = 90;

    this.FIXATION_WEIGHT = 0.5;
    this.REGRESSION_WEIGHT = 0.3;
    this.SPEED_WEIGHT = 0.2;

    this.ZPD_MULTIPLIER = 1.5;
  }

  calculateBaseline(gazeData) {
    if (!Array.isArray(gazeData) || gazeData.length < 10) {
      return this._getDefaultBaseline();
    }

    const fixations = this._extractFixations(gazeData);
    const fixationDurations = fixations.map((f) => f.duration);

    const regressions = this._countRegressions(gazeData);
    const totalFixations = fixations.length;
    const regressionRate = regressions / Math.max(totalFixations, 1);

    const totalDuration =
      (gazeData[gazeData.length - 1].timestamp - gazeData[0].timestamp) / 1000;
    const wordsRead = this._estimateWordsRead(gazeData);
    const wpm = (wordsRead / Math.max(totalDuration, 1)) * 60;

    const pbfd = fixationDurations.length ? finiteMean(fixationDurations) : 200;
    const pbr = regressionRate;
    const pbrs = wpm;

    const pbfd_std = fixationDurations.length > 1 ? stdDev(fixationDurations) : 50;
    const pbr_std = 0.1;
    const pbrs_std = 20;

    return {
      pbfd: Number(pbfd),
      pbr: Number(pbr),
      pbrs: Number(pbrs),
      pbfd_std: Number(pbfd_std),
      pbr_std: Number(pbr_std),
      pbrs_std: Number(pbrs_std),
      calibrationDate: new Date().toISOString(),
      sampleSize: gazeData.length,
    };
  }

  calculateCurrentMetrics(gazeData) {
    if (!Array.isArray(gazeData) || !gazeData.length) {
      return this._getDefaultMetrics();
    }

    const fixations = this._extractFixations(gazeData);
    const fixationDurations = fixations.map((f) => f.duration);

    const cfd = fixationDurations.length ? finiteMean(fixationDurations) : 200;
    const regressions = this._countRegressions(gazeData);
    const crr = regressions / Math.max(fixations.length, 1);

    let duration = 1;
    if (gazeData.length >= 2) {
      duration =
        (gazeData[gazeData.length - 1].timestamp - gazeData[0].timestamp) / 1000;
    }

    const wordsRead = this._estimateWordsRead(gazeData);
    const crs = (wordsRead / Math.max(duration, 1)) * 60;

    return {
      cfd: Number(cfd),
      crr: Number(crr),
      crs: Number(crs),
      fixation_count: fixations.length,
      regression_count: regressions,
      words_read: wordsRead,
    };
  }

  calculateDeviations(currentMetrics, baseline) {
    const fixationDeviation =
      (baseline.pbfd_std || 0) > 0
        ? (currentMetrics.cfd - baseline.pbfd) / baseline.pbfd_std
        : (currentMetrics.cfd - baseline.pbfd) / Math.max(baseline.pbfd, 1);

    const regressionDeviation =
      (baseline.pbr_std || 0) > 0
        ? (currentMetrics.crr - baseline.pbr) / baseline.pbr_std
        : (currentMetrics.crr - baseline.pbr) / Math.max(baseline.pbr, 0.01);

    const speedDeviation =
      (baseline.pbrs_std || 0) > 0
        ? (baseline.pbrs - currentMetrics.crs) / baseline.pbrs_std
        : (baseline.pbrs - currentMetrics.crs) / Math.max(baseline.pbrs, 1);

    return {
      fixation_deviation: Number(fixationDeviation),
      regression_deviation: Number(regressionDeviation),
      speed_deviation: Number(speedDeviation),
    };
  }

  calculateDifficultyScore(deviations) {
    const weightedScore =
      this.FIXATION_WEIGHT * Math.abs(deviations.fixation_deviation) +
      this.REGRESSION_WEIGHT * Math.abs(deviations.regression_deviation) +
      this.SPEED_WEIGHT * Math.abs(deviations.speed_deviation);

    return Number(Math.min(100, Math.max(0, weightedScore * 20)));
  }

  flagDifficultElements(difficultyScore, textContent, _currentMetrics) {
    const result = {
      level: 'low',
      flagged_sentences: [],
      flagged_words: [],
      should_intervene: false,
    };

    const text = typeof textContent === 'string' ? textContent : '';

    if (difficultyScore > this.DIFFICULTY_INTERVENTION) {
      result.level = 'critical';
      result.should_intervene = true;
      result.flagged_sentences = this._getRecentSentences(text, 1);
    } else if (difficultyScore > this.DIFFICULTY_CONFUSION) {
      result.level = 'high';
      result.flagged_words = this._getDifficultWords(text);
    } else if (difficultyScore > this.DIFFICULTY_HIGH) {
      result.level = 'moderate';
      result.flagged_sentences = this._getRecentSentences(text, 1);
    }

    return result;
  }

  analyzeWeakSpots(userData) {
    const weakSpots = [];
    if (!userData) return ['word_length', 'sentence_complexity'];

    const sessions = userData.sessions || [];
    if (!sessions.length) return ['word_length', 'sentence_complexity'];

    for (const session of sessions) {
      const difficultyScores = session.difficultyScores || [];
      const avgDifficulty = finiteMean(difficultyScores);
      if (avgDifficulty > 60) {
        weakSpots.push('high_difficulty');
      }
    }

    if (!weakSpots.length) {
      return ['word_length', 'sentence_complexity', 'domain_vocabulary'];
    }
    return [...new Set(weakSpots)];
  }

  _extractFixations(gazeData) {
    const fixations = [];
    let current = null;

    for (let i = 0; i < gazeData.length; i++) {
      const point = gazeData[i];
      if (i === 0) {
        current = {
          x: point.x,
          y: point.y,
          start_time: point.timestamp,
          end_time: point.timestamp,
          points: [point],
        };
        continue;
      }

      if (current) {
        const meanX = finiteMean(current.points.map((p) => p.x));
        const meanY = finiteMean(current.points.map((p) => p.y));
        const dx = point.x - meanX;
        const dy = point.y - meanY;
        const distance = Math.sqrt(dx * dx + dy * dy);

        if (distance < this.SACCADE_THRESHOLD) {
          current.end_time = point.timestamp;
          current.points.push(point);
        } else {
          const duration = current.end_time - current.start_time;
          if (duration >= this.FIXATION_THRESHOLD) {
            fixations.push({
              x: meanX,
              y: meanY,
              duration,
              start_time: current.start_time,
              end_time: current.end_time,
            });
          }
          current = {
            x: point.x,
            y: point.y,
            start_time: point.timestamp,
            end_time: point.timestamp,
            points: [point],
          };
        }
      }
    }

    if (current && current.points.length) {
      const duration = current.end_time - current.start_time;
      if (duration >= this.FIXATION_THRESHOLD) {
        fixations.push({
          x: finiteMean(current.points.map((p) => p.x)),
          y: finiteMean(current.points.map((p) => p.y)),
          duration,
          start_time: current.start_time,
          end_time: current.end_time,
        });
      }
    }

    return fixations;
  }

  _countRegressions(gazeData) {
    if (gazeData.length < 2) return 0;
    let regressions = 0;
    for (let i = 1; i < gazeData.length; i++) {
      const dx = gazeData[i].x - gazeData[i - 1].x;
      const dy = Math.abs((gazeData[i].y || 0) - (gazeData[i - 1].y || 0));
      if (dx < -this.SACCADE_THRESHOLD && dy < 40) {
        regressions += 1;
      }
    }
    return regressions;
  }

  _estimateWordsRead(gazeData) {
    if (!gazeData.length) return 0;
    const xs = gazeData.map((p) => Number(p.x) || 0);
    const xRange = Math.max(...xs) - Math.min(...xs);
    return Math.max(1, Math.floor(xRange / 50));
  }

  _getRecentSentences(text, count = 1) {
    if (!text) return [];
    const sentences = text
      .split(/[.!?]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return sentences.length ? sentences.slice(-count) : [];
  }

  _getDifficultWords(text) {
    if (!text) return [];
    return text
      .split(/\s+/)
      .filter((w) => w.length > 8)
      .slice(0, 5);
  }

  _getDefaultBaseline() {
    return {
      pbfd: 200,
      pbr: 0.1,
      pbrs: 150,
      pbfd_std: 50,
      pbr_std: 0.05,
      pbrs_std: 30,
      calibrationDate: new Date().toISOString(),
      sampleSize: 0,
      isDefault: true,
    };
  }

  _getDefaultMetrics() {
    return {
      cfd: 200,
      crr: 0,
      crs: 0,
      fixation_count: 0,
      regression_count: 0,
      words_read: 0,
    };
  }
}
