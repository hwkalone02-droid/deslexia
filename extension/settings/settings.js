// Gaze-to-Context Settings Script
// Handles settings page functionality

document.addEventListener('DOMContentLoaded', () => {
  // Initialize
  loadSettings();
  
  // Event listeners
  setupEventListeners();
});

// Load settings from storage
async function loadSettings() {
  try {
    const result = await chrome.storage.local.get(['settings']);
    const settings = result.settings || getDefaultSettings();
    
    // Apply settings to UI
    applySettingsToUI(settings);
  } catch (error) {
    console.error('Failed to load settings:', error);
    applySettingsToUI(getDefaultSettings());
  }
}

// Get default settings
function getDefaultSettings() {
  return {
    fontSize: 16,
    fontFamily: 'Georgia',
    lineSpacing: 1.8,
    wordSpacing: 2,
    letterSpacing: 0,
    backgroundColor: '#f5f5dc',
    textColor: '#333333',
    readingMode: true,
    trackingEnabled: true,
    sensitivity: 5,
    showCamera: false,
    autoCalibrate: false,
    autoAssist: true,
    difficultyThreshold: 75,
    highlightText: true,
    showSimplification: true,
    llmProvider: 'openai',
    gradeLevel: '8',
    localStorage: true,
    analytics: true,
  };
}

// Apply settings to UI
function applySettingsToUI(settings) {
  // Reading Mode
  setSliderValue('font-size', settings.fontSize, 'px');
  document.getElementById('font-family').value = settings.fontFamily || 'Georgia';
  setSliderValue('line-spacing', settings.lineSpacing);
  setSliderValue('word-spacing', settings.wordSpacing, 'px');
  setSliderValue('letter-spacing', settings.letterSpacing ?? 0, 'px');
  document.getElementById('bg-color').value = settings.backgroundColor || '#f5f5dc';
  document.getElementById('text-color').value = settings.textColor || '#333333';
  
  // Set active color presets
  document.querySelectorAll('.bg-color-preset').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color === settings.backgroundColor);
  });
  document.querySelectorAll('.text-color-preset').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color === (settings.textColor || '#333333'));
  });
  
  // Eye Tracking
  document.getElementById('tracking-enabled').checked = settings.trackingEnabled !== false;
  setSliderValue('sensitivity', settings.sensitivity);
  document.getElementById('show-camera').checked = settings.showCamera || false;
  document.getElementById('auto-calibrate').checked = settings.autoCalibrate || false;
  
  // AI Assistance
  document.getElementById('auto-assist').checked = settings.autoAssist !== false;
  setSliderValue('difficulty-threshold', settings.difficultyThreshold, '%');
  document.getElementById('highlight-text').checked = settings.highlightText !== false;
  document.getElementById('show-simplification').checked = settings.showSimplification !== false;
  document.getElementById('llm-provider').value = settings.llmProvider || 'openai';
  
  // Account
  document.getElementById('grade-level').value = settings.gradeLevel || '8';
  
  // Privacy
  document.getElementById('local-storage').checked = settings.localStorage !== false;
  document.getElementById('analytics').checked = settings.analytics !== false;
}

// Set slider value helper
function setSliderValue(sliderId, value, suffix = '') {
  const slider = document.getElementById(sliderId);
  const valueDisplay = document.getElementById(`${sliderId}-value`);
  
  if (slider) {
    slider.value = value;
  }
  
  if (valueDisplay) {
    valueDisplay.textContent = suffix ? `${value}${suffix}` : value;
  }
}

// Setup event listeners
function setupEventListeners() {
  // Back button
  document.getElementById('back-btn').addEventListener('click', (e) => {
    e.preventDefault();
    window.history.back();
  });
  
  // Save button
  document.getElementById('save-btn').addEventListener('click', saveSettings);
  
  // Slider inputs
  setupSlider('font-size', 'px');
  setupSlider('line-spacing');
  setupSlider('word-spacing', 'px');
  setupSlider('letter-spacing', 'px');
  setupSlider('sensitivity');
  setupSlider('difficulty-threshold', '%');
  
  // Background color presets
  document.querySelectorAll('.bg-color-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.bg-color-preset').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('bg-color').value = btn.dataset.color;
    });
  });
  
  // Text color presets
  document.querySelectorAll('.text-color-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.text-color-preset').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('text-color').value = btn.dataset.color;
    });
  });
  
  // Custom color picks clear the active preset highlight
  document.getElementById('bg-color').addEventListener('input', () => {
    document.querySelectorAll('.bg-color-preset').forEach(b => b.classList.remove('active'));
  });
  document.getElementById('text-color').addEventListener('input', () => {
    document.querySelectorAll('.text-color-preset').forEach(b => b.classList.remove('active'));
  });
  
  // Dyslexia-friendly preset
  document.getElementById('dyslexia-preset-btn').addEventListener('click', applyDyslexiaPreset);
  
  // AI practice launch buttons
  document.getElementById('launch-ar-practice').addEventListener('click', () => {
    window.open(chrome.runtime.getURL('ar/ar-practice.html'), '_blank');
  });
  document.getElementById('launch-passage-practice').addEventListener('click', () => {
    window.open(chrome.runtime.getURL('practice/practice.html'), '_blank');
  });
  
  // Recalibrate button
  document.getElementById('recalibrate-btn').addEventListener('click', async () => {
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
  
  // Export button
  document.getElementById('export-btn').addEventListener('click', exportData);
  
  // Delete button
  document.getElementById('delete-btn').addEventListener('click', deleteData);
}

// Setup slider helper
function setupSlider(sliderId, suffix = '') {
  const slider = document.getElementById(sliderId);
  const valueDisplay = document.getElementById(`${sliderId}-value`);
  
  if (slider) {
    slider.addEventListener('input', (e) => {
      const value = e.target.value;
      if (valueDisplay) {
        valueDisplay.textContent = suffix ? `${value}${suffix}` : value;
      }
    });
  }
}

// Apply the dyslexia-friendly reading preset (populates controls, then saves)
function applyDyslexiaPreset() {
  setSliderValue('font-size', 18, 'px');
  setSliderValue('line-spacing', 2);
  setSliderValue('word-spacing', 3, 'px');
  setSliderValue('letter-spacing', 1.5, 'px');
  document.getElementById('bg-color').value = '#f5f5dc';
  document.getElementById('text-color').value = '#333333';
  
  const fontFamily = document.getElementById('font-family');
  const dyslexiaFonts = ['OpenDyslexic', 'Atkinson Hyperlegible', 'Lexend', 'Comic Sans MS'];
  fontFamily.value = dyslexiaFonts.includes(fontFamily.value) ? fontFamily.value : 'OpenDyslexic';
  
  document.querySelectorAll('.bg-color-preset').forEach(b => b.classList.toggle('active', b.dataset.color === '#f5f5dc'));
  document.querySelectorAll('.text-color-preset').forEach(b => b.classList.toggle('active', b.dataset.color === '#333333'));
  
  saveSettings();
}

// Save settings
async function saveSettings() {
  const settings = {
    // Reading Mode
    fontSize: parseInt(document.getElementById('font-size').value),
    fontFamily: document.getElementById('font-family').value,
    lineSpacing: parseFloat(document.getElementById('line-spacing').value),
    wordSpacing: parseFloat(document.getElementById('word-spacing').value),
    letterSpacing: parseFloat(document.getElementById('letter-spacing').value) || 0,
    backgroundColor: document.getElementById('bg-color').value,
    textColor: document.getElementById('text-color').value,
    readingMode: true,
    
    // Eye Tracking
    trackingEnabled: document.getElementById('tracking-enabled').checked,
    sensitivity: parseInt(document.getElementById('sensitivity').value),
    showCamera: document.getElementById('show-camera').checked,
    autoCalibrate: document.getElementById('auto-calibrate').checked,
    
    // AI Assistance
    autoAssist: document.getElementById('auto-assist').checked,
    difficultyThreshold: parseInt(document.getElementById('difficulty-threshold').value),
    highlightText: document.getElementById('highlight-text').checked,
    showSimplification: document.getElementById('show-simplification').checked,
    llmProvider: document.getElementById('llm-provider').value,
    
    // Account
    gradeLevel: document.getElementById('grade-level').value,
    
    // Privacy
    localStorage: document.getElementById('local-storage').checked,
    analytics: document.getElementById('analytics').checked,
  };
  
  try {
    // Content scripts listen for storage changes, so every open tab updates live
    await chrome.storage.local.set({ settings });
    
    showNotification('Settings saved successfully!', 'success');
  } catch (error) {
    console.error('Failed to save settings:', error);
    showNotification('Failed to save settings', 'error');
  }
}

// Export data
async function exportData() {
  try {
    const result = await chrome.storage.local.get(null);
    const dataStr = JSON.stringify(result, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `gaze-to-context-data-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    
    URL.revokeObjectURL(url);
    showNotification('Data exported successfully!', 'success');
  } catch (error) {
    console.error('Failed to export data:', error);
    showNotification('Failed to export data', 'error');
  }
}

// Delete data
async function deleteData() {
  if (!confirm('Are you sure you want to delete all your data? This cannot be undone.')) {
    return;
  }
  
  try {
    await chrome.storage.local.clear();
    showNotification('All data deleted', 'success');
    
    // Reload settings with defaults
    setTimeout(() => {
      loadSettings();
    }, 1000);
  } catch (error) {
    console.error('Failed to delete data:', error);
    showNotification('Failed to delete data', 'error');
  }
}

// Show notification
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
