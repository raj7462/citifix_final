import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AUTHORITIES, LOCALITIES } from '../constants/civicData';

const VOL_TYPES = {
  Volunteer: {
    label: 'Upload volunteer group credentials',
    hint: 'A badge, ID card or letter from your volunteer group.',
  },
  NGO: {
    label: 'Upload NGO certificate',
    hint: 'The registration certificate issued by the government.',
  },
  Brand: {
    label: 'Upload brand credentials',
    hint: 'A registration certificate or authorisation document for your brand.',
  },
};

export default function RegisterModal({ open, onClose, onSwitchToLogin }) {
  const { register, verifyEmailOtp, resendEmailOtp } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState('form'); // 'form' | 'otp'
  const [role, setRole] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [locality, setLocality] = useState('');
  const [gpsNote, setGpsNote] = useState('');
  const [authority, setAuthority] = useState('');
  const [uid, setUid] = useState('');
  const [volType, setVolType] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  // OTP state
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  if (!open) return null;

  const resetAndClose = () => {
    setStep('form');
    setOtp('');
    setOtpInfo('');
    setErrors([]);
    onClose();
  };

  const captureGps = () => {
    if (!navigator.geolocation) {
      setGpsNote('GPS is not available on this device. Please type your locality.');
      return;
    }
    setGpsNote('Finding your location...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsNote(
          `GPS captured: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}. Confirm your locality name above.`
        );
      },
      () => setGpsNote('Could not read your location here. Please type your locality instead.'),
      { timeout: 8000 }
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = [];
    if (!role) errs.push('Choose whether you are a citizen, volunteer / NGO / brand, or authority.');
    if (username.trim().length < 3) errs.push('Enter a username of at least 3 characters.');
    const cleanPh = phone.replace(/[\s\-]/g, '').replace(/^\+?91/, '');
    if (!/^[6-9]\d{9}$/.test(cleanPh)) errs.push('Enter a valid 10-digit mobile number.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push('Enter a valid email address.');
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password))
      errs.push('Choose a password of at least 8 characters with a letter and a number.');
    if (!locality.trim()) errs.push('Enter your primary locality.');
    if (role === 'authority') {
      if (!authority) errs.push('Select your authority.');
      else if (!uid.trim() && !file) errs.push('Add your unique ID or upload your ID badge.');
    }
    if (role === 'volunteer') {
      if (!volType) errs.push('Select whether you are a volunteer, NGO or brand.');
      else if (!file) errs.push(`Upload your ${volType === 'NGO' ? 'certificate' : 'credentials'}.`);
    }

    if (errs.length) {
      setErrors(errs);
      return;
    }

    setErrors([]);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('role', role);
      fd.append('username', username.trim());
      fd.append('phone', cleanPh);
      fd.append('email', email.trim());
      fd.append('password', password);
      fd.append('primaryLocality', locality.trim());
      if (role === 'authority') {
        fd.append('authorityDepartment', authority);
        fd.append('badgeId', uid.trim());
      }
      if (role === 'volunteer') {
        fd.append('volunteerType', volType);
        fd.append('organizationName', organizationName.trim() || username.trim());
      }
      if (file) {
        fd.append('credential', file);
      }

      const result = await register(fd);
      if (result?.requiresVerification) {
        setStep('otp');
        setOtp('');
        setOtpInfo(result.message || `We sent a 6-digit verification OTP to ${email.trim()}.`);
        setResendCooldown(30);
      } else {
        resetAndClose();
        navigate('/dashboard');
      }
    } catch (err) {
      setErrors([err.response?.data?.message || 'Registration failed. Please check your details.']);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const cleanOtp = otp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setErrors(['Enter the 6-digit OTP sent to your email.']);
      return;
    }

    setErrors([]);
    setSubmitting(true);
    try {
      await verifyEmailOtp(email.trim(), cleanOtp);
      resetAndClose();
      navigate('/dashboard');
    } catch (err) {
      setErrors([err.response?.data?.message || 'Invalid or expired OTP.']);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resending) return;
    setErrors([]);
    setResending(true);
    try {
      const res = await resendEmailOtp(email.trim());
      setOtpInfo(res.message || 'A new OTP has been sent to your email.');
      setResendCooldown(30);
    } catch (err) {
      setErrors([err.response?.data?.message || 'Could not resend OTP right now.']);
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && resetAndClose()}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="regTitle">
        <div className="modal-head">
          <h2 id="regTitle" style={{ fontSize: '23px' }}>
            {step === 'otp' ? 'Verify Your Email' : 'Register on City Fix'}
          </h2>
          <button className="icon-btn" type="button" onClick={resetAndClose} aria-label="Close registration">
            &times;
          </button>
        </div>
        <div className="modal-body">
          {errors.length > 0 && (
            <div className="err" role="alert">
              <strong>Please fix the following:</strong>
              <br />
              {errors.map((err, i) => (
                <div key={i}>{err}</div>
              ))}
            </div>
          )}

          {step === 'otp' ? (
            <form onSubmit={handleVerifyOtp} style={{ display: 'grid', gap: '16px' }}>
              <div className="ok-box">
                <strong>Check your inbox:</strong> {otpInfo}
              </div>

              <div className="field">
                <label htmlFor="r-otp">6-Digit Verification OTP</label>
                <input
                  id="r-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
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
                <small style={{ color: 'var(--muted)' }}>
                  Sent to <strong>{email.trim()}</strong> · Expires in 10 minutes
                </small>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={resendCooldown > 0 || resending}
                    onClick={handleResendOtp}
                  >
                    {resending
                      ? 'Sending...'
                      : resendCooldown > 0
                      ? `Resend OTP (${resendCooldown}s)`
                      : 'Resend OTP'}
                  </button>
                  <button
                    type="button"
                    className="btn ghost sm"
                    onClick={() => {
                      setStep('form');
                      setErrors([]);
                    }}
                  >
                    Edit details
                  </button>
                </div>

                <button type="submit" className="btn" disabled={submitting || otp.length !== 6}>
                  {submitting ? 'Verifying...' : 'Verify & Continue'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: '14px' }}>
              <div>
                <span className="group-label">I am registering as</span>
                <div className="opt-grid" style={{ marginTop: '8px' }}>
                  {[
                    ['citizen', 'Citizen'],
                    ['volunteer', 'Volunteer / NGO / Brand'],
                    ['authority', 'Authority'],
                  ].map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`opt ${role === val ? 'active' : ''}`}
                      onClick={() => {
                        setRole(val);
                        setAuthority('');
                        setVolType('');
                        setFile(null);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="r-username">Username</label>
                <input
                  id="r-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Choose a username"
                />
              </div>

              <div className="field">
                <label htmlFor="r-phone">Phone number</label>
                <input
                  id="r-phone"
                  type="tel"
                  inputMode="numeric"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                />
              </div>

              <div className="field">
                <label htmlFor="r-email">Email address (OTP will be sent here)</label>
                <input
                  id="r-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>

              <div className="field">
                <label htmlFor="r-pass">Password</label>
                <input
                  id="r-pass"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters, with a number"
                />
              </div>

              <div className="field">
                <label htmlFor="r-locality">Primary locality</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    id="r-locality"
                    type="text"
                    list="reg-localities"
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    placeholder="Type or pick your locality"
                  />
                  <button type="button" className="btn ghost sm" onClick={captureGps}>
                    Use GPS
                  </button>
                </div>
                <datalist id="reg-localities">
                  {LOCALITIES.map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
                {gpsNote && <small style={{ color: 'var(--muted)' }}>{gpsNote}</small>}
                <div className="ok-box" style={{ marginTop: '4px' }}>
                  <strong>Please note:</strong> select the locality where you currently reside as your primary locality. This setting can be changed only a limited number of times (max 2). You can still report issues from any other locality.
                </div>
              </div>

              {role === 'authority' && (
                <>
                  <div>
                    <span className="group-label">Select your authority</span>
                    <div className="opt-grid" style={{ marginTop: '8px' }}>
                      {AUTHORITIES.map((dept) => (
                        <button
                          key={dept}
                          type="button"
                          className={`opt ${authority === dept ? 'active' : ''}`}
                          onClick={() => setAuthority(dept)}
                        >
                          {dept}
                        </button>
                      ))}
                    </div>
                  </div>
                  {authority && (
                    <>
                      <div className="field">
                        <label htmlFor="r-uid">Unique ID or badge number</label>
                        <input
                          id="r-uid"
                          type="text"
                          value={uid}
                          onChange={(e) => setUid(e.target.value)}
                          placeholder="Your department ID"
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="r-file">Upload ID badge (photo or PDF)</label>
                        <input
                          id="r-file"
                          type="file"
                          accept="image/*,.pdf"
                          onChange={(e) => setFile(e.target.files?.[0] || null)}
                        />
                      </div>
                    </>
                  )}
                </>
              )}

              {role === 'volunteer' && (
                <>
                  <div>
                    <span className="group-label">I am a</span>
                    <div className="opt-grid" style={{ marginTop: '8px' }}>
                      {Object.keys(VOL_TYPES).map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`opt ${volType === t ? 'active' : ''}`}
                          onClick={() => {
                            setVolType(t);
                            setFile(null);
                          }}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                  {volType && (
                    <>
                      <div className="field">
                        <label htmlFor="r-org">Group / NGO / Brand Name</label>
                        <input
                          id="r-org"
                          type="text"
                          value={organizationName}
                          onChange={(e) => setOrganizationName(e.target.value)}
                          placeholder={`Name of your ${volType.toLowerCase()}`}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="r-vfile">{VOL_TYPES[volType].label}</label>
                        <input
                          id="r-vfile"
                          type="file"
                          accept="image/*,.pdf"
                          onChange={(e) => setFile(e.target.files?.[0] || null)}
                        />
                        <small style={{ color: 'var(--muted)' }}>{VOL_TYPES[volType].hint}</small>
                      </div>
                    </>
                  )}
                </>
              )}

              {(role === 'authority' || role === 'volunteer') && (
                <div className="ok-box">
                  Authority and partner accounts are reviewed by the City Fix administrator before they can act on complaints. Your document is stored privately.
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginTop: '6px' }}>
                <button type="button" className="btn ghost sm" onClick={onSwitchToLogin}>
                  Already registered? Sign in
                </button>
                <button type="submit" className="btn" disabled={submitting}>
                  {submitting ? 'Sending OTP...' : 'Continue & Send OTP'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
