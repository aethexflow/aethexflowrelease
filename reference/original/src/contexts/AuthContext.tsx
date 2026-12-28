import React, { createContext, useContext, useEffect, useState } from 'react';

export interface LocalUserProfile {
  uid: string;
  username: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  role: 'member' | 'operator';
  createdAt: number;
}

interface AuthContextValue {
  user: LocalUserProfile | null;
  profile: { displayName: string; role: 'member' | 'operator'; photoURL?: string; email?: string } | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  isLocked: boolean;
  isAdmin: boolean;
  registerUser: (username: string, passkey: string, displayName: string) => Promise<void>;
  loginUser: (username: string, passkey: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>; // mapped to local fast login/vault open
  signOutUser: () => Promise<void>;
  lockSession: () => void;
  unlockSession: (passkey: string) => Promise<boolean>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const LOCAL_USER_KEY = 'aethexflow_local_user_v42';
const LOCAL_SESSION_LOCKED_KEY = 'aethexflow_session_locked_v42';
const LOCAL_CREDENTIALS_KEY = 'aethexflow_local_creds_v42';

function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return Math.abs(hash).toString(16);
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<LocalUserProfile | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isLocked, setIsLocked] = useState<boolean>(false);

  useEffect(() => {
    try {
      const savedUser = localStorage.getItem(LOCAL_USER_KEY);
      const lockedState = localStorage.getItem(LOCAL_SESSION_LOCKED_KEY) === 'true';
      if (savedUser) {
        const parsed = JSON.parse(savedUser) as LocalUserProfile;
        setUser(parsed);
        setIsLocked(lockedState);
      } else {
        const defaultUser: LocalUserProfile = {
          uid: 'usr_local_operator_01',
          username: 'operator',
          displayName: 'AethexFlow Local Operator',
          email: 'operator@aethexflow.local',
          role: 'operator',
          createdAt: Date.now(),
        };
        setUser(defaultUser);
        localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(defaultUser));
      }
    } catch {
      // ignore
    } finally {
      setAuthReady(true);
    }
  }, []);

  const registerUser = async (username: string, passkey: string, displayName: string) => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const cleanUser = username.trim().toLowerCase();
      if (!cleanUser || cleanUser.length < 3) {
        throw new Error('Username must be at least 3 characters.');
      }
      if (!passkey || passkey.length < 4) {
        throw new Error('Passkey / vault key must be at least 4 characters.');
      }

      const credsRaw = localStorage.getItem(LOCAL_CREDENTIALS_KEY);
      const creds = credsRaw ? JSON.parse(credsRaw) : {};
      creds[cleanUser] = simpleHash(passkey);
      localStorage.setItem(LOCAL_CREDENTIALS_KEY, JSON.stringify(creds));

      const newUser: LocalUserProfile = {
        uid: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        username: cleanUser,
        displayName: displayName.trim().slice(0, 100) || cleanUser,
        email: `${cleanUser}@aethexflow.local`,
        role: cleanUser === 'admin' || cleanUser === 'operator' ? 'operator' : 'member',
        createdAt: Date.now(),
      };

      setUser(newUser);
      setIsLocked(false);
      localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(newUser));
      localStorage.removeItem(LOCAL_SESSION_LOCKED_KEY);
    } catch (err: any) {
      setAuthError(err?.message || 'Registration failed.');
      throw err;
    } finally {
      setAuthBusy(false);
    }
  };

  const loginUser = async (username: string, passkey: string) => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const cleanUser = username.trim().toLowerCase();
      const credsRaw = localStorage.getItem(LOCAL_CREDENTIALS_KEY);
      const creds = credsRaw ? JSON.parse(credsRaw) : {};

      if (Object.keys(creds).length === 0) {
        await registerUser(cleanUser || 'operator', passkey || 'aethex123', 'AethexFlow Local Operator');
        return;
      }

      if (creds[cleanUser] && creds[cleanUser] !== simpleHash(passkey)) {
        throw new Error('Incorrect passkey for local user account.');
      }

      const existingUser: LocalUserProfile = {
        uid: `usr_local_${cleanUser}`,
        username: cleanUser,
        displayName: cleanUser.charAt(0).toUpperCase() + cleanUser.slice(1),
        email: `${cleanUser}@aethexflow.local`,
        role: cleanUser === 'operator' || cleanUser === 'admin' ? 'operator' : 'member',
        createdAt: Date.now(),
      };

      setUser(existingUser);
      setIsLocked(false);
      localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(existingUser));
      localStorage.removeItem(LOCAL_SESSION_LOCKED_KEY);
    } catch (err: any) {
      setAuthError(err?.message || 'Login failed.');
      throw err;
    } finally {
      setAuthBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    // Local fallback for legacy signInWithGoogle calls
    await loginUser('operator', 'aethex123');
  };

  const signOutUser = async () => {
    setUser(null);
    setIsLocked(false);
    localStorage.removeItem(LOCAL_USER_KEY);
    localStorage.removeItem(LOCAL_SESSION_LOCKED_KEY);
  };

  const lockSession = () => {
    setIsLocked(true);
    localStorage.setItem(LOCAL_SESSION_LOCKED_KEY, 'true');
  };

  const unlockSession = async (passkey: string): Promise<boolean> => {
    try {
      if (!user) return false;
      const credsRaw = localStorage.getItem(LOCAL_CREDENTIALS_KEY);
      const creds = credsRaw ? JSON.parse(credsRaw) : {};
      const hash = simpleHash(passkey);
      if (!creds[user.username] || creds[user.username] === hash) {
        setIsLocked(false);
        localStorage.removeItem(LOCAL_SESSION_LOCKED_KEY);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const isAdmin = Boolean(user?.role === 'operator' || user?.username === 'operator' || user?.username === 'admin');

  const profile = user ? {
    displayName: user.displayName,
    role: user.role,
    photoURL: user.photoURL,
    email: user.email,
  } : null;

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        authBusy,
        authError,
        isLocked,
        isAdmin,
        registerUser,
        loginUser,
        signInWithGoogle,
        signOutUser,
        lockSession,
        unlockSession,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
