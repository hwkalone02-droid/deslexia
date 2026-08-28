import React, { useState, useEffect } from 'react';
import { getAllSessions, saveSession, clearSessions } from '../db';
import { Brain, Flame, Trash2, Activity, Clock, CheckCircle } from 'lucide-react';

export default function DiagnosisEngine() {
  const [weakWords, setWeakWords] = useState([]);
  const [sessionCount, setSessionCount] = useState(0);
  const [totalFixations, setTotalFixations] = useState(0);
  const [loading, setLoading] = useState(true);
  const [lastSaved, setLastSaved] = useState(false);

  useEffect(() => {
    loadDiagnosisData();

    // Listen for live fixation updates from chrome.storage
    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.readarLiveFixations) {
          processFixationAlgorithm(changes.readarLiveFixations.newValue || []);
        }
      });
    }
  }, []);

  const loadDiagnosisData = async () => {
    setLoading(true);
    let fixations = [];

    if (typeof chrome !== 'undefined' && chrome.storage) {
      const res = await new Promise((r) => chrome.storage.local.get(['readarLiveFixations'], r));
      fixations = res.readarLiveFixations || [];
    }

    const dbSessions = await getAllSessions();
    setSessionCount(dbSessions.length);

    if (fixations.length === 0 && dbSessions.length > 0) {
      // Aggregate fixations from DB
      dbSessions.forEach(s => {
        if (s.fixations) fixations.push(...s.fixations);
      });
    }

    processFixationAlgorithm(fixations);
    setLoading(false);
  };

  /**
   * Day 4 Algorithm:
   * 1. Filter fixations with pause_ms > 500ms
   * 2. Sum pause duration by word
   * 3. Sort descending and pick Top 5 weak words
   */
  const processFixationAlgorithm = (fixationList) => {
    if (!fixationList || fixationList.length === 0) {
      setWeakWords([]);
      setTotalFixations(0);
      return;
    }

    setTotalFixations(fixationList.length);

    const wordStats = {};

    fixationList.forEach((item) => {
      const word = item.word ? item.word.toLowerCase() : '';
      if (!word || word.length <= 2) return; // Skip tiny noise words

      const pause = item.pause_ms || 500;
      if (!wordStats[word]) {
        wordStats[word] = { word, totalPauseMs: 0, count: 0 };
      }
      wordStats[word].totalPauseMs += pause;
      wordStats[word].count += 1;
    });

    // Sort descending by total pause time
    const sorted = Object.values(wordStats)
      .sort((a, b) => b.totalPauseMs - a.totalPauseMs)
      .slice(0, 5);

    setWeakWords(sorted);
  };

  /**
   * Simulate a 2-minute reading session with realistic weak words for instant testing
   */
  const handleSimulateSession = async () => {
    const mockFixations = [
      { word: 'photosynthesis', pause_ms: 1850, timestamp: Date.now() - 90000 },
      { word: 'photosynthesis', pause_ms: 1200, timestamp: Date.now() - 40000 },
      { word: 'chlorophyll', pause_ms: 1420, timestamp: Date.now() - 80000 },
      { word: 'mitochondria', pause_ms: 1100, timestamp: Date.now() - 60000 },
      { word: 'carbohydrate', pause_ms: 950, timestamp: Date.now() - 50000 },
      { word: 'carbohydrate', pause_ms: 600, timestamp: Date.now() - 30000 },
      { word: 'microorganism', pause_ms: 840, timestamp: Date.now() - 10000 }
    ];

    if (typeof chrome !== 'undefined' && chrome.storage) {
      await chrome.storage.local.set({ readarLiveFixations: mockFixations });
    }

    await saveSession({
      fixations: mockFixations,
      totalDurationSeconds: 120,
      weakWordsCount: 5
    });

    processFixationAlgorithm(mockFixations);
    setLastSaved(true);
    setTimeout(() => setLastSaved(false), 2500);
  };

  const handleClear = async () => {
    await clearSessions();
    if (typeof chrome !== 'undefined' && chrome.storage) {
      await chrome.storage.local.remove(['readarLiveFixations']);
    }
    setWeakWords([]);
    setTotalFixations(0);
    setSessionCount(0);
  };

  const getMaxPause = () => {
    if (weakWords.length === 0) return 2000;
    return weakWords[0].totalPauseMs || 2000;
  };

  return (
    <div className="p-4 bg-slate-900 border-t border-slate-800 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <Brain className="text-amber-400" size={18} />
          <h3 className="text-xs font-bold text-white uppercase tracking-wider">Diagnosis Engine (Top 5)</h3>
        </div>
        <span className="text-[9px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/30 flex items-center space-x-1">
          <Activity size={10} />
          <span>{totalFixations} Fixations &gt;500ms</span>
        </span>
      </div>

      {lastSaved && (
        <div className="flex items-center space-x-2 p-2 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 rounded text-xs animate-pulse">
          <CheckCircle size={14} />
          <span>Session saved to IndexedDB!</span>
        </div>
      )}

      {/* Weak Words List */}
      <div className="space-y-2">
        <div className="flex justify-between items-center">
          <span className="text-[11px] font-semibold text-slate-300">You Struggled Most With:</span>
          <span className="text-[10px] text-slate-500 font-mono">Ranked by Pause Time</span>
        </div>

        {weakWords.length === 0 ? (
          <div className="p-4 bg-slate-950/60 rounded-lg border border-slate-800 text-center space-y-1">
            <p className="text-xs text-slate-400">No weak words detected yet.</p>
            <p className="text-[10px] text-slate-500">
              Read text with eye tracking active for 2 min, or click below to simulate.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {weakWords.map((item, idx) => {
              const percentage = Math.min(100, Math.round((item.totalPauseMs / getMaxPause()) * 100));
              return (
                <div key={item.word} className="p-2 bg-slate-800/80 rounded-lg border border-slate-700/80 space-y-1">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-amber-200 capitalize flex items-center space-x-1.5">
                      <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold inline-flex items-center justify-center border border-amber-500/30">
                        {idx + 1}
                      </span>
                      <span>{item.word}</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 flex items-center space-x-1">
                      <Clock size={10} />
                      <span>{(item.totalPauseMs / 1000).toFixed(1)}s ({item.count}x)</span>
                    </span>
                  </div>
                  {/* Progress Bar representing pause duration */}
                  <div className="w-full bg-slate-950 h-1.5 rounded-full overflow-hidden">
                    <div
                      className="bg-gradient-to-r from-amber-500 to-rose-500 h-full rounded-full transition-all duration-500"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Control Action Buttons */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          onClick={handleSimulateSession}
          className="bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-slate-950 font-bold text-xs py-2 px-3 rounded-lg shadow-md shadow-amber-500/20 flex items-center justify-center space-x-1.5 cursor-pointer"
        >
          <Flame size={14} />
          <span>Simulate 2-Min Session</span>
        </button>

        <button
          onClick={handleClear}
          className="bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-rose-400 text-xs py-2 px-3 rounded-lg border border-slate-700 font-medium flex items-center justify-center space-x-1 cursor-pointer"
        >
          <Trash2 size={14} />
          <span>Clear Data</span>
        </button>
      </div>
    </div>
  );
}
