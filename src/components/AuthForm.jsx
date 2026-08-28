import React, { useState } from 'react';
import { registerUser, loginUser } from '../firebase';
import { User, Lock, Calendar, Mail, ArrowRight, ShieldCheck } from 'lucide-react';

export default function AuthForm({ onAuthSuccess }) {
  const [isSignUp, setIsSignUp] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [age, setAge] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isSignUp) {
        if (!email || !password || !age) {
          throw new Error('Please fill in all required fields (Email, Password, Age).');
        }
        const { user, profile } = await registerUser({ email, password, age, parentEmail });
        onAuthSuccess({ user, profile });
      } else {
        if (!email || !password) {
          throw new Error('Please enter email and password.');
        }
        const user = await loginUser(email, password);
        onAuthSuccess({ user, profile: { email, age: 12, parentEmail: '' } });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 bg-slate-900/90 backdrop-blur-md min-h-[480px] flex flex-col justify-center">
      <div className="text-center mb-6">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-indigo-500/20 text-indigo-400 mb-3 border border-indigo-500/30">
          <ShieldCheck size={26} />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-white">
          {isSignUp ? 'Create Account' : 'Welcome Back'}
        </h2>
        <p className="text-xs text-slate-400 mt-1">
          {isSignUp ? 'Join ReadAR Coach to start smart reading' : 'Log in to manage reading settings'}
        </p>
      </div>

      {error && (
        <div className="mb-4 p-3 text-xs bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-lg">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-[11px] font-medium text-slate-300 uppercase tracking-wider mb-1">
            Email Address *
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-2.5 text-slate-400" size={16} />
            <input
              type="email"
              required
              placeholder="student@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-slate-800/80 border border-slate-700/80 focus:border-indigo-500 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 outline-none transition"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-slate-300 uppercase tracking-wider mb-1">
            Password *
          </label>
          <div className="relative">
            <Lock className="absolute left-3 top-2.5 text-slate-400" size={16} />
            <input
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-slate-800/80 border border-slate-700/80 focus:border-indigo-500 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 outline-none transition"
            />
          </div>
        </div>

        {isSignUp && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-300 uppercase tracking-wider mb-1">
                Age *
              </label>
              <div className="relative">
                <Calendar className="absolute left-3 top-2.5 text-slate-400" size={16} />
                <input
                  type="number"
                  required
                  min="5"
                  max="99"
                  placeholder="12"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full bg-slate-800/80 border border-slate-700/80 focus:border-indigo-500 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-300 uppercase tracking-wider mb-1">
                Parent Email
              </label>
              <div className="relative">
                <User className="absolute left-3 top-2.5 text-slate-400" size={16} />
                <input
                  type="email"
                  placeholder="parent@..."
                  value={parentEmail}
                  onChange={(e) => setParentEmail(e.target.value)}
                  className="w-full bg-slate-800/80 border border-slate-700/80 focus:border-indigo-500 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 outline-none transition"
                />
              </div>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full mt-2 bg-gradient-to-r from-indigo-500 to-blue-600 hover:from-indigo-600 hover:to-blue-700 text-white font-semibold py-2.5 rounded-lg shadow-lg shadow-indigo-500/25 flex items-center justify-center space-x-2 transition cursor-pointer disabled:opacity-50"
        >
          <span>{loading ? 'Processing...' : isSignUp ? 'Create Account' : 'Log In'}</span>
          <ArrowRight size={16} />
        </button>
      </form>

      <div className="mt-5 text-center">
        <button
          type="button"
          onClick={() => setIsSignUp(!isSignUp)}
          className="text-xs text-indigo-400 hover:text-indigo-300 transition cursor-pointer font-medium"
        >
          {isSignUp ? 'Already have an account? Sign In' : "Don't have an account? Sign Up"}
        </button>
      </div>
    </div>
  );
}
