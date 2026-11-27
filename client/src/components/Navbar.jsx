import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar({ onOpenRegister, onOpenLogin, canInstall, onInstallApp }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const isHome = location.pathname === '/';
  const isAdmin = user?.role === 'admin';
  const onAdminLogin = location.pathname.startsWith('/admin/login');
  const workspacePath = isAdmin ? '/admin' : '/dashboard';

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <header className="top">
      <div className="wrap">
        <Link className="brand" to="/" aria-label="City Fix, Citizen Grievance Portal, home">
          <img src="/logo.jpg" alt="City Fix logo" width="52" height="52" />
          <span>
            City <b>Fix</b>
          </span>
        </Link>

        {isHome ? (
          <nav className="links" aria-label="Page sections">
            <a href="#about">About</a>
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <a href="#accountability">Accountability</a>
            <a href="#partners">Community</a>
            <a href="#team">Team</a>
          </nav>
        ) : (
          <nav className="links" aria-label="Portal navigation">
            <Link to="/">Portal Overview</Link>
            {user && (
              <Link to={workspacePath} className="active">
                Active Workspace
              </Link>
            )}
          </nav>
        )}

        <div className="nav-actions">
          {canInstall && (
            <button className="btn ghost sm" type="button" onClick={onInstallApp} title="Install City Fix PWA">
              Install App
            </button>
          )}

          {user ? (
            <>
              <span className={`role-chip ${user.role}`}>
                {user.role === 'volunteer' ? user.volunteerType || 'Volunteer' : user.role} · {user.primaryLocality}
              </span>
              {isHome ? (
                <Link className="btn sm" to={workspacePath}>
                  {isAdmin ? 'Admin Console' : 'Open Dashboard'}
                </Link>
              ) : null}
              <button className="btn ghost sm" type="button" onClick={handleLogout}>
                Sign out
              </button>
            </>
          ) : (
            <>
              {!onAdminLogin && (
                <Link className="btn green sm nav-admin" to="/admin/login">
                  Admin Login
                </Link>
              )}
              <button className="btn ghost sm" type="button" onClick={onOpenLogin}>
                Sign in
              </button>
              <button className="btn sm" type="button" onClick={onOpenRegister}>
                Register
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
