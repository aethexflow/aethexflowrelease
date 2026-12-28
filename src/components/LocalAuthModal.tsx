import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ShieldCheck, Lock, User, KeyRound, Sparkles, AlertCircle, X, LogIn, UserPlus } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface LocalAuthModalProps {
  isOpen: boolean;
  onClose?: () => void;
  defaultMode?: 'login' | 'register';
}

export const LocalAuthModal: React.FC<LocalAuthModalProps> = ({ isOpen, onClose, defaultMode = 'login' }) => {
  const { user, isLocked, loginUser, registerUser, unlockSession, authError, clearAuthError } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>(defaultMode);
  const [username, setUsername] = useState<string>('');
  const [passkey, setPasskey] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [ownerToken,setOwnerToken]=useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  if (!isOpen && !isLocked) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    clearAuthError();
    setBusy(true);

    try {
      if (isLocked) {
        const success = await unlockSession(passkey);
        if (!success) {
          throw new Error('Incorrect local passkey.');
        }
        if (onClose) onClose();
      } else if (mode === 'login') {
        await loginUser(username, passkey);
        if (onClose) onClose();
      } else {
        await registerUser(username, passkey, displayName, ownerToken);
        if (onClose) onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Authentication operation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-md glass-panel-red rounded-3xl p-8 shadow-2xl border border-red-500/30 relative overflow-hidden"
      >
        {/* Glow Header */}
        <div className="absolute -top-24 -right-24 w-48 h-48 bg-red-600/20 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400 shadow-lg">
              {isLocked ? <Lock className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
            </div>
            <div>
              <h2 className="text-xl font-bold text-white tracking-wide">
                {isLocked ? 'Vault Session Locked' : mode === 'login' ? 'Workspace sign in' : 'Create account'}
              </h2>
              <p className="text-xs text-gray-400">
                {isLocked ? 'Enter your passkey to restore secure local state' : 'Sign in to your private workspace'}
              </p>
            </div>
          </div>
          {onClose && !isLocked && (
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {(errorMsg || authError) && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center space-x-2 text-xs text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            <span>{errorMsg || authError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isLocked && (
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1.5">Username / Identifier</label>
              <div className="relative">
                <User className="absolute left-3.5 top-3 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="operator"
                  required
                  className="w-full bg-black/50 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-gray-500 focus:border-red-500 outline-none"
                />
              </div>
            </div>
          )}

          {!isLocked && mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1.5">Display Name</label>
              <div className="relative">
                <Sparkles className="absolute left-3.5 top-3 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="AethexFlow Operator"
                  required
                  className="w-full bg-black/50 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-gray-500 focus:border-red-500 outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-300 mb-1.5">Secure Passkey / Vault Key</label>
            <div className="relative">
              <KeyRound className="absolute left-3.5 top-3 w-4 h-4 text-gray-400" />
              <input
                type="password"
                value={passkey}
                onChange={(e) => setPasskey(e.target.value)}
                placeholder="••••••••"
                required
                className="w-full bg-black/50 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-gray-500 focus:border-red-500 outline-none"
              />
            </div>
            <p className="text-[10px] text-gray-500 mt-1">Minimum 10 characters. Password is hashed server-side.</p>
          </div>

          {mode === "register" && <label className="block text-xs text-gray-400">Owner setup token (optional)<input type="password" value={ownerToken} onChange={e=>setOwnerToken(e.target.value)} className="w-full mt-1 p-2 bg-black/50 border border-white/10 rounded-lg" /></label>}
          <button
            type="submit"
            disabled={busy}
            className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-xl py-3 text-xs font-semibold flex items-center justify-center space-x-2 shadow-lg shadow-red-600/30 transition-all mt-2"
          >
            {isLocked ? <Lock className="w-4 h-4" /> : mode === 'login' ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            <span>{isLocked ? 'Unlock Session' : mode === 'login' ? 'Sign in' : 'Create account'}</span>
          </button>
        </form>

        {!isLocked && (
          <div className="mt-6 pt-4 border-t border-white/10 text-center">
            {mode === 'login' ? (
              <p className="text-xs text-gray-400">
                New to AethexFlow?{' '}
                <button
                  onClick={() => setMode('register')}
                  className="text-red-400 hover:underline font-semibold ml-1"
                >
                  Create account
                </button>
              </p>
            ) : (
              <p className="text-xs text-gray-400">
                Already have an account?{' '}
                <button
                  onClick={() => setMode('login')}
                  className="text-red-400 hover:underline font-semibold ml-1"
                >
                  Sign in
                </button>
              </p>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
};
