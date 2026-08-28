import React, { useState, useEffect } from 'react';
import AuthForm from './components/AuthForm';
import SettingsForm from './components/SettingsForm';
import EyeTrackingControl from './components/EyeTrackingControl';
import DiagnosisEngine from './components/DiagnosisEngine';
import { LogOut, BookOpen } from 'lucide-react';
import { logoutUser } from './firebase';

export default function App() {
  const [userProfile, setUserProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.storage) {
      chrome.storage.local.get(['userProfile'], (result) => {
        if (result.userProfile) {
          setUserProfile(result.userProfile);
        }
        setLoading(false);
      });
    } else {
      const local = localStorage.getItem('readar_userProfile');
      if (local) {
        setUserProfile(JSON.parse(local));
      }
      setLoading(false);
    }
  }, []);

  const handleAuthSuccess = ({ profile }) => {
    setUserProfile(profile);
  };

  const handleLogout = async () => {
    await logoutUser();
    setUserProfile(null);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px] bg-slate-950 text-slate-400">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-2"></div>
          <span className="text-xs">Initializing ReadAR...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full bg-slate-950 text-slate-100 min-h-[520px] flex flex-col font-sans border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
      {/* Top Navbar */}
      <header className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-500 to-blue-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
            <BookOpen size={16} />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight bg-gradient-to-r from-white to-slate-300 bg-clip-text text-transparent">
              ReadAR Coach
            </h1>
            <span className="text-[9px] text-amber-400 font-medium tracking-wide uppercase block -mt-0.5">
              Day 4 • Diagnosis Engine
            </span>
          </div>
        </div>

        {userProfile && (
          <button
            onClick={handleLogout}
            title="Log Out"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition cursor-pointer"
          >
            <LogOut size={16} />
          </button>
        )}
      </header>

      {/* Main View */}
      <main className="flex-1 overflow-y-auto">
        {!userProfile ? (
          <AuthForm onAuthSuccess={handleAuthSuccess} />
        ) : (
          <div>
            <SettingsForm userProfile={userProfile} />
            <EyeTrackingControl />
            <DiagnosisEngine />
          </div>
        )}
      </main>

      {/* Footer Status Bar */}
      <footer className="px-4 py-2 bg-slate-900/80 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400">
        <span className="flex items-center space-x-1.5">
          <span className={`w-2 h-2 rounded-full ${userProfile ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`}></span>
          <span>{userProfile ? `Logged in: ${userProfile.email}` : 'Not Authenticated'}</span>
        </span>
        <span className="font-mono text-slate-500">v1.0.0</span>
      </footer>
    </div>
  );
}
