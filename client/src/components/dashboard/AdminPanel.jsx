import React, { useCallback, useEffect, useRef, useState } from 'react';
import api, { errorText } from '../../services/api';
import { formatExactTime } from './dashboardUtils';

/** Fetch a private document with the admin's session and open it in a new tab. */
const openPrivate = async (url, onToast) => {
  const tab = window.open('', '_blank');
  try {
    const res = await api.get(url, { responseType: 'blob' });
    let target;
    if (res.data.type.includes('json')) target = JSON.parse(await res.data.text()).url;
    else target = URL.createObjectURL(res.data);
    if (tab) {
      tab.opener = null;
      tab.location = target;
    }
  } catch (err) {
    tab?.close();
    onToast(errorText(err, 'Could not open the document.'));
  }
};

export function ApplicationsView({ status, onStatusChange, onChanged, onToast }) {
  const [rows, setRows] = useState(null);

  const latest = useRef(0);
  const load = useCallback(() => {
    // Ignore a slow reply for a tab the admin has already left.
    const request = ++latest.current;
    setRows(null);
    api
      .get('/admin/applications', { params: { status } })
      .then((res) => request === latest.current && setRows(res.data.applications))
      .catch((err) => {
        if (request !== latest.current) return;
        setRows([]);
        onToast(errorText(err, 'Could not load applications.'));
      });
  }, [status, onToast]);

  const reload = useRef(load);
  useEffect(() => {
    reload.current = load;
    load();
  }, [load]);

  const review = async (id, next) => {
    try {
      await api.patch(`/admin/applications/${id}`, { status: next });
      onToast(`Account ${next}.`);
      reload.current();
      onChanged?.();
    } catch (err) {
      onToast(errorText(err, 'Could not update the account.'));
    }
  };

  return (
    <div className="cf-view">
      <p className="lede">Review authority and community partner registrations. Check the document before approving.</p>
      <div className="seg wrap">
        {['pending', 'approved', 'rejected'].map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => onStatusChange(s)}>
            {s[0].toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>
      {rows === null ? (
        <p className="hint">Loading...</p>
      ) : rows.length === 0 ? (
        <div className="empty-state">No {status} registrations.</div>
      ) : (
        rows.map((u) => (
          <article key={u._id} className="box pad" style={{ display: 'grid', gap: '8px' }}>
            <h3>{u.role === 'authority' ? u.authorityDepartment : u.organizationName}</h3>
            <span className="hint">
              {u.role === 'authority' ? `Authority · Badge ${u.badgeId || 'not given'}` : u.volunteerType} · {u.username} · {u.email} · {u.phone}
            </span>
            <span className="hint">Registered {formatExactTime(u.createdAt)}</span>
            {u.isSuspended && <span className="badge b-urgent" style={{ justifySelf: 'start' }}>Suspended</span>}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {u.hasCredential && (
                <button type="button" className="btn small" onClick={() => openPrivate(`/admin/applications/${u._id}/credential`, onToast)}>
                  View document
                </button>
              )}
              {status !== 'approved' && (
                <button type="button" className="btn small accept" onClick={() => review(u._id, 'approved')}>Approve</button>
              )}
              {status !== 'rejected' && (
                <button type="button" className="btn small reject" onClick={() => review(u._id, 'rejected')}>Reject</button>
              )}
            </div>
          </article>
        ))
      )}
    </div>
  );
}

export function PortalReportsView({ status, onStatusChange, onChanged, onToast }) {
  const [rows, setRows] = useState(null);

  const load = useCallback(() => {
    api
      .get('/admin/portal-issues')
      .then((res) => setRows(res.data.issues))
      .catch((err) => {
        setRows([]);
        onToast(errorText(err, 'Could not load reports.'));
      });
  }, [onToast]);

  useEffect(load, [load]);

  const update = async (id, next) => {
    try {
      await api.patch(`/admin/portal-issues/${id}`, { status: next });
      load();
      onChanged?.();
    } catch (err) {
      onToast(errorText(err, 'Could not update the report.'));
    }
  };

  const shown = (rows || []).filter((r) => status === 'all' || r.status === status);

  return (
    <div className="cf-view">
      <p className="lede">Bugs and suggestions submitted through “Report a portal issue”.</p>
      <div className="seg wrap">
        {['all', 'open', 'triaged', 'resolved'].map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => onStatusChange(s)}>
            {s[0].toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>
      {rows === null ? (
        <p className="hint">Loading...</p>
      ) : shown.length === 0 ? (
        <div className="empty-state">No {status === 'all' ? '' : `${status} `}portal reports.</div>
      ) : (
        shown.map((r) => (
          <article key={r._id} className="box pad" style={{ display: 'grid', gap: '8px' }}>
            <h3>{r.issueType}</h3>
            <p style={{ whiteSpace: 'pre-line' }}>{r.description}</p>
            <span className="hint">
              {r.where || 'Location not given'} · {r.device || 'Device not given'} · {r.contact} · {formatExactTime(r.createdAt)}
            </span>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <select className="admin-select" value={r.status} aria-label="Report status" onChange={(e) => update(r._id, e.target.value)}>
                <option value="open">Open</option>
                <option value="triaged">Triaged</option>
                <option value="resolved">Resolved</option>
              </select>
              {r.hasScreenshot && (
                <button type="button" className="btn small" onClick={() => openPrivate(`/admin/portal-issues/${r._id}/screenshot`, onToast)}>
                  View screenshot
                </button>
              )}
            </div>
          </article>
        ))
      )}
    </div>
  );
}
