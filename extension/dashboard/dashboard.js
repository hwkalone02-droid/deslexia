// Gaze-to-Context Dashboard Script
// Handles charts, data visualization, and user interactions

document.addEventListener('DOMContentLoaded', () => {
  // Charts first — init() refreshes them with real data once the backend answers
  initCharts();

  // Navigation
  setupNavigation();

  // Initialize
  init();

  // Event listeners
  setupEventListeners();
});

// The dashboard must read the same id the popup, practice and AR pages use
let currentUserId = 'anonymous';
const chartInstances = {};

function getUserId() {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(['userId'], (result) => resolve(result.userId || 'anonymous'));
    } catch (e) {
      resolve('anonymous');
    }
  });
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

async function fetchJson(url) {
  const response = await fetch(url);
  return response.json();
}

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

// Show/hide the "sample data" caption
function setSampleNote(id, showingSample) {
  const el = document.getElementById(id);
  if (el) el.hidden = !showingSample;
}

// Initialize dashboard
async function init() {
  currentUserId = await getUserId();

  await Promise.all([
    loadUserData(),
    loadStats(),
    loadSessions(),
    loadAnalytics(),
    updateInsights(),
  ]);
}

// Setup navigation
function setupNavigation() {
  const navItems = document.querySelectorAll('.nav-item');
  
  navItems.forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      
      // Update active nav
      navItems.forEach(n => n.classList.remove('active'));
      item.classList.add('active');
      
      // Show corresponding section
      const section = item.dataset.section;
      showSection(section);
    });
  });
}

// Show section
function showSection(sectionId) {
  const sections = document.querySelectorAll('.content-section');
  sections.forEach(section => section.classList.remove('active'));
  
  const targetSection = document.getElementById(sectionId);
  if (targetSection) {
    targetSection.classList.add('active');
  }
}

// Initialize charts
function initCharts() {
  chartInstances.wpm = initWPMChart();
  chartInstances.difficulty = initDifficultyChart();
  chartInstances.improvement = initImprovementChart();
  chartInstances.comparison = initComparisonChart();
}

// WPM Chart
function initWPMChart() {
  const ctx = document.getElementById('wpm-chart').getContext('2d');
  
  return new Chart(ctx, {
    type: 'line',
    data: {
      labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6'],
      datasets: [{
        label: 'Words Per Minute',
        data: [120, 125, 128, 132, 138, 145],
        borderColor: '#667eea',
        backgroundColor: 'rgba(102, 126, 234, 0.1)',
        fill: true,
        tension: 0.4,
        pointBackgroundColor: '#667eea',
        pointBorderColor: '#fff',
        pointBorderWidth: 2,
        pointRadius: 5
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: 'rgba(0,0,0,0.8)',
          titleFont: { size: 12 },
          bodyFont: { size: 14 },
          padding: 12,
          cornerRadius: 8
        }
      },
      scales: {
        x: {
          grid: {
            display: false
          }
        },
        y: {
          beginAtZero: false,
          grid: {
            color: 'rgba(0,0,0,0.05)'
          }
        }
      }
    }
  });
}

// Difficulty Chart
function initDifficultyChart() {
  const ctx = document.getElementById('difficulty-chart').getContext('2d');
  
  return new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Low', 'Moderate', 'High', 'Critical'],
      datasets: [{
        data: [45, 30, 20, 5],
        backgroundColor: [
          '#28a745',
          '#ffc107',
          '#ff9800',
          '#dc3545'
        ],
        borderWidth: 0,
        hoverOffset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'right',
          labels: {
            padding: 16,
            usePointStyle: true,
            pointStyle: 'circle'
          }
        }
      },
      cutout: '65%'
    }
  });
}

// Improvement Chart
function initImprovementChart() {
  const ctx = document.getElementById('improvement-chart').getContext('2d');
  
  return new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6'],
      datasets: [
        {
          label: 'Words read',
          data: [1200, 1450, 1600, 1750, 1900, 2100],
          backgroundColor: 'rgba(102, 126, 234, 0.8)',
          borderRadius: 4
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: {
            usePointStyle: true,
            pointStyle: 'circle',
            padding: 20
          }
        }
      },
      scales: {
        x: {
          grid: {
            display: false
          }
        },
        y: {
          beginAtZero: false,
          grid: {
            color: 'rgba(0,0,0,0.05)'
          }
        }
      }
    }
  });
}

// Comparison Chart
function initComparisonChart() {
  const ctx = document.getElementById('comparison-chart').getContext('2d');
  
  return new Chart(ctx, {
    type: 'radar',
    data: {
      labels: ['Speed', 'Accuracy', 'Consistency', 'Progress', 'Engagement'],
      datasets: [
        {
          label: 'Your profile',
          data: [75, 80, 70, 65, 72],
          backgroundColor: 'rgba(102, 126, 234, 0.2)',
          borderColor: '#667eea',
          pointBackgroundColor: '#667eea',
          pointBorderColor: '#fff',
          pointBorderWidth: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: {
            usePointStyle: true,
            pointStyle: 'circle',
            padding: 20
          }
        }
      },
      scales: {
        r: {
          beginAtZero: true,
          max: 100,
          ticks: {
            stepSize: 20,
            display: false
          },
          grid: {
            color: 'rgba(0,0,0,0.1)'
          },
          pointLabels: {
            font: {
              size: 12
            }
          }
        }
      }
    }
  });
}

// Load user data
async function loadUserData() {
  try {
    const data = await fetchJson(`http://localhost:5000/api/user/profile/${currentUserId}`);
    
    if (data.success && data.profile) {
      updateUserProfile(data.profile);
    }
  } catch (error) {
    console.error('Failed to load user data:', error);
  }
}

// Load stats
async function loadStats() {
  try {
    const data = await fetchJson(`http://localhost:5000/api/data/stats/${currentUserId}`);
    
    if (data.success && data.stats) {
      updateStats(data.stats);
    }
  } catch (error) {
    console.error('Failed to load stats:', error);
  }
}

// Update stats display
function updateStats(stats) {
  document.getElementById('stat-total-words').textContent = formatNumber(stats.wordsRead || 0);
  document.getElementById('stat-avg-wpm').textContent = Math.round(stats.wpm || 0);
  document.getElementById('stat-accuracy').textContent = `${Math.round(100 - (stats.avgDifficulty || 0))}%`;
  document.getElementById('stat-time').textContent = formatDuration(stats.totalDuration || 0);
}

// Load sessions
async function loadSessions() {
  try {
    const data = await fetchJson(`http://localhost:5000/api/data/history/${currentUserId}`);
    
    if (data.success && data.history) {
      updateSessionsTable(data.history.history || []);
    }
  } catch (error) {
    console.error('Failed to load sessions:', error);
    updateSessionsTable([]);
  }
}

// Update sessions table
function updateSessionsTable(sessions) {
  const tbody = document.getElementById('sessions-tbody');
  
  if (!sessions || sessions.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: #999;">No sessions yet</td></tr>';
    return;
  }
  
  tbody.innerHTML = sessions.map(session => `
    <tr>
      <td>${formatDate(session.date)}</td>
      <td>${session.sessions || 0} sessions</td>
      <td>${formatNumber(session.wordsRead || 0)}</td>
      <td>${Math.round(session.avgWPM || 0)}</td>
      <td>
        <span class="difficulty-badge ${getDifficultyClass(session.avgDifficulty || 0)}">
          ${Math.round(session.avgDifficulty || 0)}%
        </span>
      </td>
      <td>
        <button class="btn btn-secondary btn-sm">View</button>
      </td>
    </tr>
  `).join('');
}

// Generate heatmap (sample grid — used when there is no history yet)
function generateHeatmap() {
  const container = document.getElementById('heatmap-container');
  
  // Generate 28 cells (4 weeks)
  let html = '';
  for (let i = 0; i < 28; i++) {
    const level = Math.floor(Math.random() * 5);
    html += `<div class="heatmap-cell ${level > 0 ? `level-${level}` : ''}"></div>`;
  }
  
  container.innerHTML = html;
  setSampleNote('heatmap-note', true);
}

// ---- Real analytics (charts, heatmap, activity) ----

async function loadAnalytics() {
  try {
    const [historyData, improvementData, heatmapData, statsData] = await Promise.all([
      fetchJson(`http://localhost:5000/api/data/history/${currentUserId}?days=30`),
      fetchJson(`http://localhost:5000/api/analytics/improvement/${currentUserId}`),
      fetchJson(`http://localhost:5000/api/analytics/heatmap/${currentUserId}?days=28`),
      fetchJson(`http://localhost:5000/api/data/stats/${currentUserId}`),
    ]);

    const days = ((historyData.history || {}).history || [])
      .filter((d) => d && d.sessions > 0);
    const weekly = ((improvementData.improvement || {}).weekly || [])
      .filter((w) => w && w.sessions > 0);
    const heatmap = heatmapData.heatmap || [];
    const stats = (statsData.stats || {});

    const hasData = days.length > 0;
    setSampleNote('chart-data-note', !hasData);

    if (weekly.length) {
      updateTrendChart(weekly);
      updateImprovementChart(weekly);
    }
    if (days.length) updateDifficultyChart(days);
    if (hasData) updateProfileChart(days, stats);

    renderHeatmap(heatmap);
    updateActivity(days);
  } catch (error) {
    console.error('Failed to load analytics:', error);
    // Backend offline → keep the (labelled) sample charts
    setSampleNote('chart-data-note', true);
    setSampleNote('heatmap-note', true);
    generateHeatmap();
  }
}

function updateTrendChart(weekly) {
  const chart = chartInstances.wpm;
  if (!chart) return;
  chart.data.labels = weekly.map((w) => w.week);
  chart.data.datasets[0].data = weekly.map((w) => Math.round(finite(w.avgWPM)));
  chart.update();
}

function updateDifficultyChart(days) {
  const chart = chartInstances.difficulty;
  if (!chart) return;

  // Low / Moderate / High / Critical buckets from daily average difficulty
  const buckets = [0, 0, 0, 0];
  days.forEach((day) => {
    const value = finite(day.avgDifficulty);
    if (value < 40) buckets[0]++;
    else if (value < 60) buckets[1]++;
    else if (value < 75) buckets[2]++;
    else buckets[3]++;
  });

  chart.data.datasets[0].data = buckets;
  chart.update();
}

function updateImprovementChart(weekly) {
  const chart = chartInstances.improvement;
  if (!chart) return;
  chart.data.labels = weekly.map((w) => w.week);
  chart.data.datasets[0].data = weekly.map((w) => Math.round(finite(w.totalWords)));
  chart.update();
}

// Profile radar, computed only from metrics we actually measure
function updateProfileChart(days, stats) {
  const chart = chartInstances.comparison;
  if (!chart) return;

  const wpm = finite(stats.wpm);
  const accuracy = clamp(Math.round(100 - finite(stats.avgDifficulty)));

  // Consistency: 100 when daily WPM never varies, 0 when it swings wildly
  const wpms = days.map((d) => finite(d.avgWPM)).filter((v) => v > 0);
  let consistency = 0;
  if (wpms.length >= 2) {
    const mean = wpms.reduce((a, b) => a + b, 0) / wpms.length;
    const variance = wpms.reduce((a, b) => a + (b - mean) ** 2, 0) / wpms.length;
    const cv = mean > 0 ? Math.sqrt(variance) / mean : 1;
    consistency = clamp(Math.round(100 - cv * 100));
  }

  const progress = clamp(Math.round(50 + finite(stats.improvement) / 2));

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recentSessions = days
    .filter((d) => d.date && new Date(d.date).getTime() >= weekAgo)
    .reduce((sum, d) => sum + finite(d.sessions), 0);
  const engagement = Math.min(100, recentSessions * 10);

  chart.data.datasets[0].data = [
    Math.min(100, Math.round(wpm / 2)), // Speed (200 WPM = 100)
    accuracy,
    consistency,
    progress,
    engagement,
  ];
  chart.update();
}

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value));
}

// Real heatmap from /api/analytics/heatmap (falls back to the sample grid)
function renderHeatmap(entries) {
  const container = document.getElementById('heatmap-container');
  if (!container) return;

  const days = (entries || []).filter((entry) => entry && entry.date);
  if (!days.length) {
    generateHeatmap();
    return;
  }

  setSampleNote('heatmap-note', false);

  const byDate = {};
  days.forEach((entry) => { byDate[entry.date] = entry; });

  const cells = [];
  for (let i = 27; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    const key = date.toISOString().slice(0, 10);
    const entry = byDate[key];
    const wpm = entry ? finite(entry.value) : 0;
    const level = wpm <= 0 ? 0 : wpm < 80 ? 1 : wpm < 110 ? 2 : wpm < 140 ? 3 : 4;
    const title = entry ? `${key}: ${Math.round(wpm)} WPM` : `${key}: no session`;
    cells.push(`<div class="heatmap-cell ${level > 0 ? `level-${level}` : ''}" title="${title}"></div>`);
  }
  container.innerHTML = cells.join('');
}

// Recent activity list, built from real session history
function updateActivity(days) {
  const list = document.getElementById('activity-list');
  if (!list) return;

  const recent = (days || []).slice(0, 4);

  if (!recent.length) {
    list.innerHTML = `
      <div class="activity-item">
        <div class="activity-icon">👀</div>
        <div class="activity-content">
          <div class="activity-title">No sessions yet</div>
          <div class="activity-desc">Start tracking or open AI practice to log your first session.</div>
        </div>
        <div class="activity-time">—</div>
      </div>`;
    return;
  }

  list.innerHTML = recent.map((day) => `
    <div class="activity-item">
      <div class="activity-icon">📖</div>
      <div class="activity-content">
        <div class="activity-title">Reading ${day.sessions > 1 ? 'Sessions' : 'Session'}</div>
        <div class="activity-desc">Read ${formatNumber(finite(day.wordsRead))} words at ${Math.round(finite(day.avgWPM))} WPM</div>
      </div>
      <div class="activity-time">${formatDate(day.date)}</div>
    </div>
  `).join('');
}

// Insights derived from the user's own stats and detected weak spots
async function updateInsights() {
  try {
    const [statsData, stored] = await Promise.all([
      fetchJson(`http://localhost:5000/api/data/stats/${currentUserId}`),
      storageGet(['difficultyTriggers']),
    ]);

    const stats = (statsData && statsData.stats) || {};
    const sessions = finite(stats.totalSessions);
    const words = finite(stats.wordsRead);
    const wpm = Math.round(finite(stats.wpm));
    const improvement = Math.round(finite(stats.improvement));

    const key = document.getElementById('insight-key');
    const progress = document.getElementById('insight-progress');
    const focus = document.getElementById('insight-focus');

    if (key) {
      key.textContent = sessions > 0
        ? `You have logged ${sessions} session${sessions === 1 ? '' : 's'} and ${formatNumber(words)} words at about ${wpm} WPM.`
        : 'Start a reading session and this fills with your own numbers.';
    }

    if (progress) {
      if (sessions >= 2) {
        if (improvement > 0) {
          progress.textContent = `Reading speed is up ${improvement}% compared with your early sessions.`;
        } else if (improvement < 0) {
          progress.textContent = `Reading speed is ${Math.abs(improvement)}% below your early sessions — try a practice round.`;
        } else {
          progress.textContent = 'Your reading speed is holding steady across sessions.';
        }
      } else {
        progress.textContent = 'Complete two sessions to compare early and recent performance.';
      }
    }

    if (focus) {
      const triggers = (stored.difficultyTriggers || []).filter(Boolean);
      focus.textContent = triggers.length
        ? `Weak spots from your history: ${triggers.map((t) => String(t).replace(/_/g, ' ')).join(', ')}. They drive your AI practice drills.`
        : 'Weak spots are detected from your sessions, then drive your AI practice drills.';
    }
  } catch (error) {
    console.error('Failed to load insights:', error);
  }
}

// Setup event listeners
function setupEventListeners() {
  // Start reading button (goes through the service worker so the backend
  // session starts too, and the page is notified to begin collecting gaze)
  document.getElementById('start-reading-btn').addEventListener('click', async () => {
    try {
      const userId = await getUserId();
      const response = await chrome.runtime.sendMessage({ type: 'START_TRACKING', userId });

      if (response && response.success) {
        if (response.tabNotified === false) {
          showNotification('This page cannot be tracked — open a regular web page', 'info');
        } else {
          showNotification('Eye tracking started', 'success');
        }
        if (response.calibration === false) {
          showNotification('Tip: calibrate your eyes to enable difficulty detection', 'info');
        }
      } else {
        showNotification(
          'Could not start tracking: ' +
            ((response && (response.error || response.hint)) || 'unknown error'),
          'error'
        );
      }
    } catch (error) {
      showNotification('Could not start tracking: ' + error.message, 'error');
    }
  });
  
  // Export button
  document.getElementById('export-btn').addEventListener('click', exportData);
  
  // Refresh data button
  document.getElementById('refresh-data-btn').addEventListener('click', () => {
    loadStats();
    loadSessions();
    loadAnalytics();
    updateInsights();
  });
  
  // New practice button
  document.getElementById('new-practice-btn').addEventListener('click', () => {
    window.location.href = chrome.runtime.getURL('practice/practice.html');
  });
  
  // AR AI practice button (camera-based weak-word drill)
  document.getElementById('ar-practice-btn').addEventListener('click', () => {
    window.location.href = chrome.runtime.getURL('ar/ar-practice.html');
  });
  
  // Settings sliders
  document.getElementById('font-size-slider').addEventListener('input', (e) => {
    document.getElementById('font-size-value').textContent = `${e.target.value}px`;
  });
  
  document.getElementById('line-spacing-slider').addEventListener('input', (e) => {
    document.getElementById('line-spacing-value').textContent = e.target.value;
  });
  
  document.getElementById('sensitivity-slider').addEventListener('input', (e) => {
    document.getElementById('sensitivity-value').textContent = e.target.value;
  });
  
  document.getElementById('threshold-slider').addEventListener('input', (e) => {
    document.getElementById('threshold-value').textContent = `${e.target.value}%`;
  });
  
  // Save settings
  document.getElementById('save-settings-btn').addEventListener('click', saveSettings);
  
  // Reset settings
  document.getElementById('reset-settings-btn').addEventListener('click', resetSettings);
  
  // Calibrate button
  document.getElementById('calibrate-btn').addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) {
        showNotification('Calibration failed: no active tab', 'error');
        return;
      }

      showNotification('Calibrating… keep looking at the page for a few seconds', 'info');

      const response = await chrome.tabs.sendMessage(tab.id, {
        type: 'START_CALIBRATION',
      });

      if (response && response.success) {
        showNotification('Calibration complete!', 'success');
      } else {
        showNotification(
          'Calibration failed: ' +
            ((response && response.error) || 'content script unreachable — reload the page'),
          'error'
        );
      }
    } catch (error) {
      showNotification('Calibration failed: ' + error.message, 'error');
    }
  });
  
  // Session search
  document.getElementById('session-search').addEventListener('input', (e) => {
    filterSessions(e.target.value);
  });
}

// Export data
function exportData() {
  const data = {
    exportDate: new Date().toISOString(),
    stats: {
      totalWords: document.getElementById('stat-total-words').textContent,
      avgWPM: document.getElementById('stat-avg-wpm').textContent,
      accuracy: document.getElementById('stat-accuracy').textContent,
    }
  };
  
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  
  const a = document.createElement('a');
  a.href = url;
  a.download = `gaze-to-context-export-${new Date().toISOString().split('T')[0]}.json`;
  a.click();
  
  URL.revokeObjectURL(url);
}

// Save settings
async function saveSettings() {
  // Merge with existing settings so font/reading options set elsewhere are kept
  const stored = await chrome.storage.local.get(['settings']);
  const settings = {
    ...(stored.settings || {}),
    fontSize: parseInt(document.getElementById('font-size-slider').value),
    lineSpacing: parseFloat(document.getElementById('line-spacing-slider').value),
    backgroundColor: document.getElementById('bg-color-picker').value,
    readingMode: true,
    trackingEnabled: document.getElementById('tracking-toggle').checked,
    sensitivity: parseInt(document.getElementById('sensitivity-slider').value),
    autoAssist: document.getElementById('auto-assist-toggle').checked,
    difficultyThreshold: parseInt(document.getElementById('threshold-slider').value),
    localStorage: document.getElementById('local-storage-toggle').checked,
    analytics: document.getElementById('analytics-toggle').checked,
    gradeLevel: document.getElementById('grade-level-select').value,
  };
  
  chrome.storage.local.set({ settings }, () => {
    showNotification('Settings saved!', 'success');
  });
}

// Reset settings
function resetSettings() {
  document.getElementById('font-size-slider').value = 16;
  document.getElementById('font-size-value').textContent = '16px';
  
  document.getElementById('line-spacing-slider').value = 1.5;
  document.getElementById('line-spacing-value').textContent = '1.5';
  
  document.getElementById('bg-color-picker').value = '#f5f5dc';
  
  document.getElementById('tracking-toggle').checked = true;
  
  document.getElementById('sensitivity-slider').value = 5;
  document.getElementById('sensitivity-value').textContent = '5';
  
  document.getElementById('auto-assist-toggle').checked = true;
  
  document.getElementById('threshold-slider').value = 75;
  document.getElementById('threshold-value').textContent = '75%';
  
  document.getElementById('local-storage-toggle').checked = true;
  
  document.getElementById('analytics-toggle').checked = true;
  
  document.getElementById('grade-level-select').value = '8';
  
  showNotification('Settings reset to defaults', 'info');
}

// Filter sessions
function filterSessions(query) {
  const rows = document.querySelectorAll('#sessions-tbody tr');
  
  rows.forEach(row => {
    const text = row.textContent.toLowerCase();
    row.style.display = text.includes(query.toLowerCase()) ? '' : 'none';
  });
}

// Helper functions
function formatNumber(num) {
  if (num >= 1000) {
    return (num / 1000).toFixed(1) + 'k';
  }
  return num.toString();
}

function formatDuration(seconds) {
  const hours = Math.floor(seconds / 3600);
  if (hours >= 1) {
    return `${hours}h`;
  }
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m`;
}

function formatDate(dateStr) {
  if (!dateStr) return '-';
  const date = new Date(dateStr);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getDifficultyClass(score) {
  if (score < 40) return 'low';
  if (score < 70) return 'medium';
  return 'high';
}

function updateUserProfile(profile) {
  // Update UI with profile data
  if (profile.gradeLevel) {
    document.getElementById('grade-level-select').value = profile.gradeLevel;
  }
}

function showNotification(message, type) {
  const notification = document.createElement('div');
  notification.className = `notification notification-${type}`;
  notification.textContent = message;
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    padding: 12px 24px;
    border-radius: 8px;
    background: ${type === 'success' ? '#28a745' : type === 'error' ? '#dc3545' : '#17a2b8'};
    color: white;
    font-size: 14px;
    font-weight: 500;
    z-index: 10000;
    animation: slideIn 0.3s ease-out;
  `;
  
  document.body.appendChild(notification);
  
  setTimeout(() => {
    notification.style.animation = 'slideOut 0.3s ease-out';
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}
