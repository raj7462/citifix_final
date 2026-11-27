import React, { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { errorText } from '../../services/api';

/** Only return to a page inside the admin experience after signing in. */
const destination = (from) =>
  typeof from === 'string' && /^\/(admin(?!\/login)|dashboard)([/?]|$)/.test(from) ? from : '/admin';

export default function AdminLoginPage({ onForgotPassword }) {
  const { user, adminLogin, logout } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Also handles the redirect after a successful sign-in.
  if (user?.role === 'admin') return <Navigate to={destination(location.state?.from)} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await adminLogin(email.trim(), password);
    } catch (err) {
      setError(errorText(err, 'Sign in failed. Please check your details.'));
      setLoading(false);
    }
  };

  return (
    <main className="admin-login">
      <div className="wrap">
        <div className="admin-login-intro">
          <p className="eyebrow">City Fix administration</p>
          <h1>Admin Login</h1>
          <p className="lede">
            For City Fix administrators: approve registrations, manage accounts and review portal reports.
          </p>
          <Link className="btn ghost sm" to="/">← Back to home</Link>
        </div>

        <div className="modal-card admin-login-card">
          <div className="modal-head">
            <h2>Administrator sign in</h2>
          </div>
          <div className="modal-body">
            {user ? (
              <>
                <div className="ok-box">
                  You are signed in as <strong>{user.username}</strong> ({user.role}). Sign out to continue as an administrator.
                </div>
                <div className="admin-login-actions">
                  <Link className="btn ghost sm" to="/dashboard">Back to my workspace</Link>
                  <button type="button" className="btn" onClick={logout}>Sign out</button>
                </div>
              </>
            ) : (
              <form onSubmit={submit} style={{ display: 'grid', gap: '14px' }}>
                {error && <div className="err" role="alert">{error}</div>}
                <div className="field">
                  <label htmlFor="a-email">Admin email address</label>
                  <input id="a-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="a-password">Password</label>
                  <input
                    id="a-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <label className="admin-show">
                    <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} /> Show password
                  </label>
                </div>
                <div className="admin-login-actions">
                  <button type="button" className="btn ghost sm" onClick={onForgotPassword}>Forgot password?</button>
                  <button type="submit" className="btn" disabled={loading}>
                    {loading ? 'Signing in...' : 'Sign in as admin'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
