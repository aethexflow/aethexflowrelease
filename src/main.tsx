import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';

import { LocalAuthModal } from './components/LocalAuthModal';
function Workspace() {
  const {user,authReady,authError,showAuth,closeSignIn,isLocked}=useAuth();
  if (!authReady) return <div className="min-h-screen grid place-items-center text-neutral-400">Connecting to AethexFlow…</div>;
  return <><App key={user?.uid||'guest'}/><LocalAuthModal isOpen={showAuth||isLocked} onClose={closeSignIn}/></>;
}
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AuthProvider>
      <Workspace />
    </AuthProvider>
  </ErrorBoundary>
);
