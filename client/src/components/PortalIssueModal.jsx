import React, { useState } from 'react';
import api from '../services/api';

const ISSUE_TYPES = [
  'A bug or error',
  'Something is not loading or working',
  'A suggestion for the portal',
];

export default function PortalIssueModal({ open, onClose }) {
  const [issueType, setIssueType] = useState('');
  const [where, setWhere] = useState('');
  const [description, setDescription] = useState('');
  const [device, setDevice] = useState('');
  const [contact, setContact] = useState('');
  const [screenshot, setScreenshot] = useState(null);
  const [errors, setErrors] = useState([]);
  const [doneMsg, setDoneMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const errs = [];
    if (!issueType) errs.push('Choose what kind of issue it is.');
    if (description.trim().length < 10) errs.push('Describe what happened in at least 10 characters.');
    const c = contact.trim();
    const ph = c.replace(/[\s\-]/g, '').replace(/^\+?91/, '');
    if (!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) || /^[6-9]\d{9}$/.test(ph))) {
      errs.push('Enter a valid email address or 10-digit mobile number.');
    }

    if (errs.length) {
      setErrors(errs);
      return;
    }

    setErrors([]);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('issueType', issueType);
      fd.append('where', where);
      fd.append('description', description);
      fd.append('device', device);
      fd.append('contact', contact);
      if (screenshot) fd.append('screenshot', screenshot);

      const res = await api.post('/portal-issues', fd);
      setDoneMsg(res.data.message || 'Thank you. Your report has been sent to team localhost:005.');
    } catch (err) {
      setErrors([err.response?.data?.message || 'Could not submit report.']);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="repTitle">
        <div className="modal-head">
          <h2 id="repTitle" style={{ fontSize: '23px' }}>
            Report a portal issue
          </h2>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close report form">
            &times;
          </button>
        </div>
        <div className="modal-body">
          <div className="ok-box">
            <strong>For bugs and technical problems only.</strong> This form goes to the development team (localhost:005). It is not for civic complaints.
          </div>

          {doneMsg ? (
            <div style={{ display: 'grid', gap: '12px' }}>
              <h3>Thank you.</h3>
              <p style={{ color: 'var(--muted)' }}>{doneMsg}</p>
              <button className="btn" type="button" onClick={onClose}>
                Close
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'grid', gap: '14px' }}>
              {errors.length > 0 && (
                <div className="err" role="alert">
                  {errors.map((er, i) => (
                    <div key={i}>{er}</div>
                  ))}
                </div>
              )}

              <div>
                <span className="group-label">What kind of issue is it?</span>
                <div className="opt-grid" style={{ marginTop: '8px' }}>
                  {ISSUE_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`opt ${issueType === t ? 'active' : ''}`}
                      onClick={() => setIssueType(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label htmlFor="p-where">Where did it happen? (page or section)</label>
                <input
                  id="p-where"
                  type="text"
                  value={where}
                  onChange={(e) => setWhere(e.target.value)}
                  placeholder="For example: Register form"
                />
              </div>

              <div className="field">
                <label htmlFor="p-desc">What happened?</label>
                <textarea
                  id="p-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the problem and the steps that led to it."
                />
              </div>

              <div className="field">
                <label htmlFor="p-device">Device and browser (optional)</label>
                <input
                  id="p-device"
                  type="text"
                  value={device}
                  onChange={(e) => setDevice(e.target.value)}
                  placeholder="For example: Android phone, Chrome"
                />
              </div>

              <div className="field">
                <label htmlFor="p-contact">Your email or phone number</label>
                <input
                  id="p-contact"
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="So the team can follow up"
                />
              </div>

              <div className="field">
                <label htmlFor="p-file">Add a screenshot (optional)</label>
                <input
                  id="p-file"
                  type="file"
                  accept="image/*"
                  onChange={(e) => setScreenshot(e.target.files?.[0] || null)}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn" disabled={submitting}>
                  {submitting ? 'Sending...' : 'Send to the development team'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
