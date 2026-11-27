import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// One-click demo sign-in appears only in local development when explicitly enabled.
const DEMO_PASSWORD = import.meta.env.DEV ? import.meta.env.VITE_DEMO_PASSWORD : '';
const DEMO_ACCOUNTS = DEMO_PASSWORD
  ? [
      { label: 'Demo Citizen (Rohini)', email: 'aarav@cityfix.in', password: DEMO_PASSWORD },
      { label: 'Demo Authority (PWD)', email: 'pwd.rohini@cityfix.gov.in', password: DEMO_PASSWORD },
      { label: 'Demo Volunteer / NGO', email: 'greenearth@cityfix.org', password: DEMO_PASSWORD },
    ]
  : [];

export default function LoginModal({ open, initialStep = '', onClose, onSwitchToRegister }) {
  const { login, verifyEmailOtp, resendEmailOtp, forgotPassword, resetPassword } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Unverified email OTP fallback flow
  const [otpMode, setOtpMode] = useState(false);
  const [otpEmail, setOtpEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Forgot password flow: '' | 'request' | 'reset'
  const [resetStep, setResetStep] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    if (open && initialStep) setResetStep(initialStep);
  }, [open, initialStep]);

  if (!open) return null;

  const resetAndClose = () => {
    setOtpMode(false);
    setOtp('');
    setOtpInfo('');
    setError('');
    setResetStep('');
    setPassword('');
    setNewPassword('');
    onClose();
  };

  const submitCredentials = async (targetEmail, targetPassword) => {
    setError('');
    setLoading(true);
    try {
      await login(targetEmail, targetPassword);
      resetAndClose();
      navigate('/dashboard');
    } catch (err) {
      const data = err.response?.data;
      if (data?.requiresVerification) {
        setOtpMode(true);
        setOtpEmail(data.email || targetEmail);
        setOtp('');
        setOtpInfo(data.message || `Please verify the 6-digit OTP sent to ${targetEmail}.`);
        setResendCooldown(30);
      } else {
        setError(data?.message || (err.response ? 'Sign in failed. Please check your details.' : 'Cannot reach the server. Check your connection.'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    submitCredentials(email, password);
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const cleanOtp = otp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setError('Enter the 6-digit OTP sent to your email.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await verifyEmailOtp(otpEmail, cleanOtp);
      resetAndClose();
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid or expired OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (resetStep === 'request') {
        const res = await forgotPassword(email.trim());
        setOtp('');
        setOtpInfo(res.message);
        setResetStep('reset');
      } else {
        const res = await resetPassword(email.trim(), otp, newPassword);
        setResetStep('');
        setPassword('');
        setNewPassword('');
        setOtp('');
        setOtpInfo(res.message);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Could not reset the password.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await resendEmailOtp(otpEmail);
      setOtpInfo(res.message || 'A new OTP has been sent.');
      setResendCooldown(30);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not resend OTP.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && resetAndClose()}>
      <div className="modal-card" style={{ maxWidth: '480px' }} role="dialog" aria-modal="true" aria-labelledby="loginTitle">
        <div className="modal-head">
          <h2 id="loginTitle" style={{ fontSize: '23px' }}>
            {otpMode ? 'Verify Email to Sign In' : resetStep ? 'Reset your password' : 'Sign in to City Fix'}
          </h2>
          <button className="icon-btn" type="button" onClick={resetAndClose} aria-label="Close sign in">
            &times;
          </button>
        </div>
        <div className="modal-body">
          {error && (
            <div className="err" role="alert">
              {error}
            </div>
          )}

          {otpMode ? (
            <form onSubmit={handleVerifyOtp} style={{ display: 'grid', gap: '14px' }}>
              <div className="ok-box">{otpInfo}</div>

              <div className="field">
                <label htmlFor="l-otp">6-Digit Email OTP</label>
                <input
                  id="l-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  style={{
                    fontSize: '22px',
                    letterSpacing: '8px',
                    textAlign: 'center',
                    fontWeight: 700,
                    fontFamily: 'monospace',
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={resendCooldown > 0 || loading}
                    onClick={handleResend}
                  >
                    {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend OTP'}
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => {
                      setOtpMode(false);
                      setError('');
                    }}
                  >
                    Back
                  </button>
                </div>

                <button type="submit" className="btn" disabled={loading || otp.length !== 6}>
                  {loading ? 'Verifying...' : 'Verify & Sign in'}
                </button>
              </div>
            </form>
          ) : resetStep ? (
            <form onSubmit={handleReset} style={{ display: 'grid', gap: '14px' }}>
              {resetStep === 'reset' && <div className="ok-box">{otpInfo}</div>}
              <div className="field">
                <label htmlFor="f-email">Email address</label>
                <input id="f-email" type="email" required value={email} readOnly={resetStep === 'reset'} onChange={(e) => setEmail(e.target.value)} />
              </div>
              {resetStep === 'reset' && (
                <>
                  <div className="field">
                    <label htmlFor="f-otp">6-digit code</label>
                    <input id="f-otp" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} />
                  </div>
                  <div className="field">
                    <label htmlFor="f-pass">New password (8+ characters, letters and numbers)</label>
                    <input id="f-pass" type="password" autoComplete="new-password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                  </div>
                </>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" className="btn ghost sm" onClick={() => { setResetStep(''); setError(''); setOtp(''); setOtpInfo(''); }}>
                  Back
                </button>
                <button type="submit" className="btn" disabled={loading}>
                  {loading ? 'Please wait...' : resetStep === 'request' ? 'Send reset code' : 'Update password'}
                </button>
              </div>
            </form>
          ) : (
            <>
              {otpInfo && <div className="ok-box">{otpInfo}</div>}
              {DEMO_ACCOUNTS.length > 0 && (
              <div style={{ background: 'var(--cream)', padding: '12px', borderRadius: '14px', border: '1px solid var(--line)' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--muted)', marginBottom: '8px' }}>
                  Quick 1-Click Demo Roles (after seeding DB)
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {DEMO_ACCOUNTS.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      className="btn ghost sm"
                      disabled={loading}
                      onClick={() => submitCredentials(acc.email, acc.password)}
                    >
                      {acc.label}
                    </button>
                  ))}
                </div>
              </div>
              )}

              <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '14px' }}>
                <div className="field">
                  <label htmlFor="l-email">Email address</label>
                  <input
                    id="l-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                  />
                </div>

                <div className="field">
                  <label htmlFor="l-password">Password</label>
                  <input
                    id="l-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                  />
                  <button type="button" className="link-btn" style={{ justifySelf: 'start' }} onClick={() => { setResetStep('request'); setError(''); setOtpInfo(''); }}>
                    Forgot password?
                  </button>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button type="button" className="btn ghost sm" onClick={onSwitchToRegister}>
                    Need an account? Register
                  </button>
                  <button type="submit" className="btn" disabled={loading}>
                    {loading ? 'Signing in...' : 'Sign in'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
