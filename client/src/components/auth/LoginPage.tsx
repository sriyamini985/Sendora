import React, { useEffect, useState } from 'react';
import { Lock, Mail, Send, User } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../context/AuthContext';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export const LoginPage: React.FC = () => {
  const { login, register, allowRegistration } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('resetToken');
    if (token) {
      setResetToken(token);
      setMode('reset');
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else if (mode === 'register') {
        await register(name, email, password);
      } else if (mode === 'forgot') {
        const res = await apiRequest<{ message: string }>('/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setSuccess(res.message);
      } else if (mode === 'reset') {
        const res = await apiRequest<{ message: string }>('/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword: password }),
        });
        setSuccess(res.message);
        setPassword('');
        setMode('login');
        window.history.replaceState({}, '', '/');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="bg-[#0F294A] px-8 py-7 text-white border-b-4 border-[#0D9488]">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-11 h-11 rounded-xl bg-teal-500/20 flex items-center justify-center border border-teal-400/30">
              <Send className="w-5 h-5 text-[#5EEAD4]" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Sendora</h1>
              <p className="text-xs text-teal-200 font-medium tracking-wide">
                Send Smarter. Reach Further.
              </p>
            </div>
          </div>
          <p className="text-xs text-slate-300 mt-3 leading-relaxed">
            Production bulk email automation platform with verified sender authentication, dynamic
            personalization, and compliance suppression.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="flex border-b border-slate-200 bg-slate-50 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
              setSuccess('');
            }}
            className={`flex-1 py-3 ${
              mode === 'login'
                ? 'bg-white text-[#0F294A] border-b-2 border-[#0D9488]'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Sign In
          </button>
          {allowRegistration && (
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
                setSuccess('');
              }}
              className={`flex-1 py-3 ${
                mode === 'register'
                  ? 'bg-white text-[#0F294A] border-b-2 border-[#0D9488]'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Create Account
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMode('forgot');
              setError('');
              setSuccess('');
            }}
            className={`flex-1 py-3 ${
              mode === 'forgot' || mode === 'reset'
                ? 'bg-white text-[#0F294A] border-b-2 border-[#0D9488]'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Reset Password
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {error}
            </div>
          )}
          {success && (
            <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-medium">
              {success}
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  placeholder="Your full name"
                />
              </div>
            </div>
          )}

          {mode !== 'reset' && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  placeholder="you@organization.com"
                />
              </div>
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                Reset Token
              </label>
              <input
                type="text"
                required
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-xs font-mono"
                placeholder="Paste password reset token"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                {mode === 'reset' ? 'New Password (min 8 chars)' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="password"
                  required
                  minLength={mode === 'login' ? 1 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  placeholder="Enter password"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-[#0F294A] hover:bg-[#163866] text-white font-semibold text-sm shadow-sm transition-colors disabled:opacity-50"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
              ? 'Sign In to Sendora'
              : mode === 'register'
              ? 'Create Sendora Account'
              : mode === 'forgot'
              ? 'Send Reset Link'
              : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
};
