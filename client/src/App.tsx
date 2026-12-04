import { Navigate, Route, Routes, Link, useLocation } from 'react-router-dom';
import { ReactNode } from 'react';
import { useAuth } from './context/AuthContext';
import { useOnline } from './hooks/useOnline';
import AuthPage from './pages/AuthPage';
import BoardsPage from './pages/BoardsPage';
import BoardPage from './pages/BoardPage';
import InvitePage from './pages/InvitePage';

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="center muted">Loading…</div>;
  // Remember where the user was heading (e.g. an invite link) and return after login.
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <>{children}</>;
}

export default function App() {
  const { user, logout } = useAuth();
  const online = useOnline();

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="logo" aria-hidden /> TaskBoard
        </Link>
        {user && (
          <div className="row">
            <span className="muted hide-sm">{user.name}</span>
            <button className="btn ghost" onClick={logout}>
              Log out
            </button>
          </div>
        )}
      </header>
      {!online && <div className="offline-banner">You are offline. Showing the last loaded data; editing is disabled.</div>}
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthPage />} />
        <Route path="/" element={<Protected><BoardsPage /></Protected>} />
        <Route path="/boards/:boardId" element={<Protected><BoardPage online={online} /></Protected>} />
        <Route path="/invite/:token" element={<Protected><InvitePage /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
