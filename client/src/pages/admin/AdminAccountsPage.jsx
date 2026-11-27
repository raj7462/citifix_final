import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import api, { errorText } from '../../services/api';
import DashIcon from '../../components/dashboard/DashboardIcons';
import { formatExactTime } from '../../components/dashboard/dashboardUtils';

const ROLES = [
  ['', 'All roles'],
  ['citizen', 'Citizens'],
  ['authority', 'Authorities'],
  ['volunteer', 'Volunteers / NGOs / Brands'],
  ['admin', 'Administrators'],
];

const roleLabel = (u) =>
  u.role === 'volunteer' ? u.volunteerType || 'Volunteer' : u.role[0].toUpperCase() + u.role.slice(1);

const APPROVAL_BADGE = { approved: 'b-ok', pending: 'b-soft', rejected: 'b-bad' };

export default function AdminAccountsPage() {
  const { showToast, refreshOverview } = useOutletContext();
  // Filters live in the address, so overview links, refresh and the Back button all work.
  const [params, setParams] = useSearchParams();
  const role = params.get('role') || '';
  const state = params.get('state') || '';
  const q = params.get('q') || '';
  const page = Number(params.get('page')) || 1;

  const [search, setSearch] = useState(q);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const latest = useRef(0);

  useEffect(() => setSearch(q), [q]);

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const load = useCallback(() => {
    const request = ++latest.current;
    setError('');
    api
      .get('/admin/accounts', { params: { role, state, q, page } })
      .then((res) => request === latest.current && setData(res.data))
      .catch((err) => {
        if (request !== latest.current) return;
        setData(null);
        setError(errorText(err, 'Could not load accounts.'));
      });
  }, [role, state, q, page]);

  // Always reload through the latest filters, even if they changed while an action was saving.
  const reload = useRef(load);
  useEffect(() => {
    reload.current = load;
    load();
  }, [load]);

  const act = async (id, request, message) => {
    setBusyId(id);
    try {
      await request();
      showToast(message);
      reload.current();
      refreshOverview();
    } catch (err) {
      showToast(errorText(err, 'Could not update the account.'));
    } finally {
      setBusyId('');
    }
  };

  const toggleAccess = (u) => {
    const suspend = !u.isSuspended;
    if (suspend && !window.confirm(`Suspend ${u.username}? They will be signed out and unable to sign in until restored.`)) return;
    act(u._id, () => api.patch(`/admin/accounts/${u._id}`, { suspended: suspend }), suspend ? 'Account suspended.' : 'Access restored.');
  };

  const review = (u, status) =>
    act(u._id, () => api.patch(`/admin/applications/${u._id}`, { status }), `Account ${status}.`);

  return (
    <div className="cf-view">
      <p className="lede">Search every City Fix account. Suspending an account blocks sign-in without deleting any data.</p>

      <form
        className="tools admin-tools"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setFilter('q', search.trim());
        }}
      >
        <label className="search">
          <DashIcon name="search" />
          <input
            type="search"
            value={search}
            maxLength={80}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone, locality"
            aria-label="Search accounts"
          />
        </label>
        <select value={role} aria-label="Filter by role" onChange={(e) => setFilter('role', e.target.value)}>
          {ROLES.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <select value={state} aria-label="Filter by access" onChange={(e) => setFilter('state', e.target.value)}>
          <option value="">Any access</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <button type="submit" className="btn small primary">Search</button>
      </form>

      {error ? (
        <div className="empty-state" role="alert">
          {error}
          <button type="button" className="btn small" onClick={load}>Try again</button>
        </div>
      ) : data === null ? (
        <p className="hint">Loading...</p>
      ) : data.accounts.length === 0 ? (
        <div className="empty-state">
          No accounts match these filters.
          <Link className="btn small" to="/admin/accounts" replace>Clear filters</Link>
        </div>
      ) : (
        <>
          <p className="hint">{data.total} account(s)</p>
          {data.accounts.map((u) => {
            const partner = u.role === 'authority' || u.role === 'volunteer';
            const reviewable = partner && u.isEmailVerified !== false;
            const name = u.authorityDepartment || u.organizationName;
            const busy = busyId === u._id;
            return (
              <article key={u._id} className="box pad admin-account">
                <div className="admin-account-main">
                  <h3>{u.username}</h3>
                  <div className="admin-badges">
                    <span className="badge b-soft">{roleLabel(u)}</span>
                    {partner && (
                      <span className={`badge ${APPROVAL_BADGE[u.approvalStatus]}`}>Approval: {u.approvalStatus}</span>
                    )}
                    {u.isEmailVerified === false && <span className="badge b-soft">Email not verified</span>}
                    {u.isSuspended && <span className="badge b-urgent">Suspended</span>}
                  </div>
                  <span className="hint">
                    {name ? `${name} · ` : ''}{u.email} · {u.phone} · {u.primaryLocality}
                  </span>
                  <span className="hint">Joined {formatExactTime(u.createdAt)}</span>
                </div>
                {u.role === 'admin' ? (
                  <span className="hint">Managed on the server</span>
                ) : (
                  <div className="admin-acts">
                    {reviewable && u.approvalStatus !== 'approved' && (
                      <button type="button" className="btn small accept" disabled={busy} onClick={() => review(u, 'approved')}>Approve</button>
                    )}
                    {reviewable && u.approvalStatus !== 'rejected' && (
                      <button type="button" className="btn small reject" disabled={busy} onClick={() => review(u, 'rejected')}>
                        {u.approvalStatus === 'approved' ? 'Revoke approval' : 'Reject'}
                      </button>
                    )}
                    <button type="button" className={`btn small ${u.isSuspended ? 'accept' : 'reject'}`} disabled={busy} onClick={() => toggleAccess(u)}>
                      {u.isSuspended ? 'Restore access' : 'Suspend'}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </>
      )}

      {data && (data.pages > 1 || page > 1) && (
        <div className="admin-pager">
          <button type="button" className="btn small" disabled={page <= 1} onClick={() => setFilter('page', String(page - 1))}>
            ← Previous
          </button>
          <span className="hint">Page {data.page} of {data.pages}</span>
          <button type="button" className="btn small" disabled={page >= data.pages} onClick={() => setFilter('page', String(page + 1))}>
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
