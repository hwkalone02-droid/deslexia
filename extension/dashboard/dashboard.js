// Gaze-to-Context Dashboard Script
// Handles charts, data visualization, and user interactions

document.addEventListener('DOMContentLoaded', () => {
  // Initialize
  init();
  
  // Navigation
  setupNavigation();
  
  // Charts
  initCharts();
  
  // Event listeners
  setupEventListeners();
});

// Initialize dashboard
async function init() {
  // Load user data
  await loadUserData();
  
  // Load stats
  await loadStats();
  
  // Load sessions
  await loadSessions();
  
  // Generate heatmap
  generateHeatmap();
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
  initWPMChart();
  initDifficultyChart();
  initImprovementChart();
  initComparisonChart();
}

// WPM Chart
function initWPMChart() {
  const ctx = document.getElementById('wpm-chart').getContext('2d');
  
  new Chart(ctx, {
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
  
  new Chart(ctx, {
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
  
  new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
      datasets: [
        {
          label: 'Web Reading',
          data: [120, 125, 130, 135, 140, 148],
          backgroundColor: 'rgba(102, 126, 234, 0.8)',
          borderRadius: 4
        },
        {
          label: 'AR Practice',
          data: [115, 122, 128, 138, 145, 155],
          backgroundColor: 'rgba(118, 75, 162, 0.8)',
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
  
  new Chart(ctx, {
    type: 'radar',
    data: {
      labels: ['Speed', 'Accuracy', 'Comprehension', 'Focus', 'Retention'],
      datasets: [
        {
          label: 'Web Mode',
          data: [75, 80, 70, 65, 72],
          backgroundColor: 'rgba(102, 126, 234, 0.2)',
          borderColor: '#667eea',
          pointBackgroundColor: '#667eea',
          pointBorderColor: '#fff',
          pointBorderWidth: 2
        },
        {
          label: 'AR Mode',
          data: [82, 85, 78, 88, 80],
          backgroundColor: 'rgba(118, 75, 162, 0.2)',
          borderColor: '#764ba2',
          pointBackgroundColor: '#764ba2',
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
    const response = await fetch('http://localhost:5000/api/user/profile/current-user');
    const data = await response.json();
    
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
    const response = await fetch('http://localhost:5000/api/data/stats/current-user');
    const data = await response.json();
    
    if (data.success && data.stats) {
      updateStats(data.stats);
    }
  } catch (error) {
    console.error('Failed to load stats:', error);
    // Use default stats
    updateStats({
      wpm: 145,
      wordsRead: 12500,
      avgDifficulty: 35,
      totalSessions: 28,
      totalDuration: 43200,
      improvement: 15
    });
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
    const response = await fetch('http://localhost:5000/api/data/history/current-user');
    const data = await response.json();
    
    if (data.success && data.history) {
      updateSessionsTable(data.history.history || []);
    }
  } catch (error) {
    console.error('Failed to load sessions:', error);
    // Use mock data
    updateSessionsTable([
      { date: '2024-01-15', sessions: 3, wordsRead: 1200, avgWPM: 142, avgDifficulty: 32 },
      { date: '2024-01-14', sessions: 2, wordsRead: 800, avgWPM: 138, avgDifficulty: 38 },
      { date: '2024-01-13', sessions: 4, wordsRead: 1500, avgWPM: 145, avgDifficulty: 28 },
    ]);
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

// Generate heatmap
function generateHeatmap() {
  const container = document.getElementById('heatmap-container');
  
  // Generate 28 cells (4 weeks)
  let html = '';
  for (let i = 0; i < 28; i++) {
    const level = Math.floor(Math.random() * 5);
    html += `<div class="heatmap-cell ${level > 0 ? `level-${level}` : ''}"></div>`;
  }
  
  container.innerHTML = html;
}

// Setup event listeners
function setupEventListeners() {
  // Start reading button
  document.getElementById('start-reading-btn').addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { type: 'START_TRACKING' });
      }
    });
  });
  
  // Export button
  document.getElementById('export-btn').addEventListener('click', exportData);
  
  // Refresh data button
  document.getElementById('refresh-data-btn').addEventListener('click', () => {
    loadStats();
    loadSessions();
    generateHeatmap();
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
  document.getElementById('calibrate-btn').addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { type: 'START_CALIBRATION' });
      }
    });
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
