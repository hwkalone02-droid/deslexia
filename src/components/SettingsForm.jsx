import React, { useState, useEffect } from 'react';
import { Sliders, Save, CheckCircle2, RefreshCw, Type, Power } from 'lucide-react';

const DEFAULT_SETTINGS = {
  fontSize: 18,
  lineHeight: 1.6,
  letterSpacing: 0.5,
  bgColor: '#ffffff',
  textColor: '#1e293b',
  isEnabled: true
};

export default function SettingsForm({ userProfile }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [savedStatus, setSavedStatus] = useState(false);
  const [loading, setLoading] = useState(true);

  // Load existing settings from Chrome storage on mount
  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.sync.get(['readarSettings'], (result) => {
        if (result.readarSettings) {
          setSettings(result.readarSettings);
        }
        setLoading(false);
      });
    } else {
      const local = localStorage.getItem('readarSettings');
      if (local) {
        setSettings(JSON.parse(local));
      }
      setLoading(false);
    }
  }, []);

  const handleChange = (key, value) => {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    // Auto-save on toggle switch for instant responsiveness
    if (key === 'isEnabled') {
      saveSettings(updated);
    }
  };

  const saveSettings = (targetSettings = settings) => {
    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.sync.set({ readarSettings: targetSettings }, () => {
        // Broadcast to all active tabs
        chrome.tabs?.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs[0]?.id) {
            chrome.tabs.sendMessage(tabs[0].id, { type: 'READAR_SETTINGS_UPDATE', settings: targetSettings });
          }
        });
        showSavedBanner();
      });
    } else {
      localStorage.setItem('readarSettings', JSON.stringify(targetSettings));
      showSavedBanner();
    }
  };

  const handleSave = () => {
    saveSettings(settings);
  };

  const showSavedBanner = () => {
    setSavedStatus(true);
    setTimeout(() => setSavedStatus(false), 2200);
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-400">
        <RefreshCw className="animate-spin mx-auto mb-2" size={24} />
        <p className="text-xs">Loading reading settings...</p>
      </div>
    );
  }

  return (
    <div className="p-5 space-y-4 bg-slate-900 text-slate-100">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center space-x-2">
          <Sliders className="text-indigo-400" size={20} />
          <h2 className="text-base font-semibold text-white">Reading Preferences</h2>
        </div>
        {userProfile?.email && (
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
            {userProfile.email.split('@')[0]}
          </span>
        )}
      </div>

      {/* Global ON/OFF Restyling Toggle Switch */}
      <div className="p-3 bg-slate-800/80 border border-slate-700/80 rounded-xl flex items-center justify-between shadow-sm">
        <div className="flex items-center space-x-2.5">
          <div className={`p-2 rounded-lg transition ${settings.isEnabled ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-slate-700/50 text-slate-500 border border-slate-600/30'}`}>
            <Power size={18} />
          </div>
          <div>
            <div className="text-xs font-semibold text-white">Global Text Restyling</div>
            <div className="text-[10px] text-slate-400">
              {settings.isEnabled ? 'Active on all websites' : 'Disabled (Default web styles)'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleChange('isEnabled', !settings.isEnabled)}
          className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
            settings.isEnabled ? 'bg-indigo-600' : 'bg-slate-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
              settings.isEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {savedStatus && (
        <div className="flex items-center space-x-2 p-2.5 bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 rounded-lg text-xs animate-pulse">
          <CheckCircle2 size={16} />
          <span>Styles applied to page!</span>
        </div>
      )}

      {/* Live Preview Box */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-medium text-slate-400 uppercase tracking-wider flex items-center space-x-1">
          <Type size={12} />
          <span>Live Style Preview</span>
        </label>
        <div 
          className="p-3 rounded-lg border border-slate-700 transition-all shadow-inner max-h-24 overflow-y-auto"
          style={{
            backgroundColor: settings.bgColor,
            color: settings.textColor,
            fontSize: `${settings.fontSize}px`,
            lineHeight: settings.lineHeight,
            letterSpacing: `${settings.letterSpacing}px`,
            filter: settings.isEnabled ? 'none' : 'grayscale(0.8) opacity(0.5)'
          }}
        >
          Photosynthesis is the process by which green plants turn light into food.
        </div>
      </div>

      {/* Controls */}
      <div className="space-y-3 pt-1">
        {/* Font Size */}
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Font Size</span>
            <span className="text-indigo-400 font-mono">{settings.fontSize}px</span>
          </div>
          <input
            type="range"
            min="14"
            max="34"
            value={settings.fontSize}
            onChange={(e) => handleChange('fontSize', Number(e.target.value))}
            className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
          />
        </div>

        {/* Line Height */}
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Line Height</span>
            <span className="text-indigo-400 font-mono">{settings.lineHeight}</span>
          </div>
          <input
            type="range"
            min="1.0"
            max="2.5"
            step="0.1"
            value={settings.lineHeight}
            onChange={(e) => handleChange('lineHeight', Number(e.target.value))}
            className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
          />
        </div>

        {/* Letter Spacing */}
        <div>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-300">Letter Spacing</span>
            <span className="text-indigo-400 font-mono">{settings.letterSpacing}px</span>
          </div>
          <input
            type="range"
            min="0"
            max="5"
            step="0.5"
            value={settings.letterSpacing}
            onChange={(e) => handleChange('letterSpacing', Number(e.target.value))}
            className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
          />
        </div>

        {/* Colors */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-[11px] text-slate-300 mb-1">Background</label>
            <div className="flex items-center space-x-2 bg-slate-800 p-1.5 rounded-lg border border-slate-700">
              <input
                type="color"
                value={settings.bgColor}
                onChange={(e) => handleChange('bgColor', e.target.value)}
                className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
              />
              <span className="text-xs font-mono uppercase text-slate-300">{settings.bgColor}</span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-300 mb-1">Text Color</label>
            <div className="flex items-center space-x-2 bg-slate-800 p-1.5 rounded-lg border border-slate-700">
              <input
                type="color"
                value={settings.textColor}
                onChange={(e) => handleChange('textColor', e.target.value)}
                className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent"
              />
              <span className="text-xs font-mono uppercase text-slate-300">{settings.textColor}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Save Button */}
      <button
        onClick={handleSave}
        className="w-full mt-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-2 rounded-lg shadow-md shadow-indigo-600/20 flex items-center justify-center space-x-2 transition cursor-pointer"
      >
        <Save size={16} />
        <span>Save & Apply Styles</span>
      </button>
    </div>
  );
}
