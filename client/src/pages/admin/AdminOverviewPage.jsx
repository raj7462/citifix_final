import React from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import DashIcon from '../../components/dashboard/DashboardIcons';
import { formatExactTime } from '../../components/dashboard/dashboardUtils';

const Stat = ({ to, icon, value, label }) => (
  <Link className="stat-card" to={to}>
    <span className="s-ic">
      <DashIcon name={icon} />
    </span>
    <div>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  </Link>
);

const SHORTCUTS = [
  ['Registrations', 'Approve or reject authorities and community partners.', '/admin/approvals', 'Review registrations'],
  ['Accounts', 'Search every account, suspend or restore access.', '/admin/accounts', 'Manage accounts'],
  ['Portal reports', 'Triage bugs and suggestions from users.', '/admin/reports', 'Open reports'],
  ['City complaints', 'Browse the complaint board and city statistics.', '/dashboard?view=board', 'Open complaint board'],
];

export default function AdminOverviewPage() {
  const { overview, overviewError, refreshOverview } = useOutletContext();

  return (
    <div className="cf-view">
      <div className="stats-hero-strip">
        <div>
          <h2>Administration overview</h2>
          <p>Approvals, accounts and portal reports in one place.</p>
        </div>
        <button type="button" className="btn line-l small" onClick={refreshOverview}>
          Refresh
        </button>
      </div>

      {overviewError && <div className="notice-bar" role="alert">{overviewError}</div>}

      {overview ? (
        <>
          <div className="stats-kpis">
            <Stat to="/admin/approvals?status=pending" icon="clock" value={overview.applications.pending} label="Pending approvals" />
            <Stat to="/admin/approvals?status=approved" icon="check" value={overview.applications.approved} label="Approved partners" />
            <Stat to="/admin/accounts" icon="people" value={overview.accounts.total} label="Total accounts" />
            <Stat to="/admin/accounts?state=suspended" icon="lock" value={overview.accounts.suspended} label="Suspended" />
            <Stat to="/admin/reports?status=open" icon="alert" value={overview.portalIssues.open} label="Open portal reports" />
          </div>

          <div className="two">
            <section className="box pad" style={{ display: 'grid', gap: '12px', alignContent: 'start' }}>
              <h2>Waiting for approval</h2>
              {overview.recentApplications.length === 0 ? (
                <div className="empty-state">No registrations are waiting.</div>
              ) : (
                <div>
                  {overview.recentApplications.map((u) => (
                    <div className="admin-row" key={u._id}>
                      <div>
                        <strong>{u.role === 'authority' ? u.authorityDepartment : u.organizationName || u.username}</strong>
                        <span className="hint">
                          {u.role === 'authority' ? 'Authority' : u.volunteerType} · {formatExactTime(u.createdAt)}
                        </span>
                      </div>
                      <Link className="btn small" to="/admin/approvals?status=pending">
                        Review
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="box pad" style={{ display: 'grid', gap: '4px', alignContent: 'start' }}>
              <h2 style={{ marginBottom: '8px' }}>Accounts by role</h2>
              {[
                ['citizen', 'Citizens'],
                ['authority', 'Authorities'],
                ['volunteer', 'Volunteers, NGOs and brands'],
                ['admin', 'Administrators'],
              ].map(([role, label]) => (
                <Link className="admin-row" key={role} to={`/admin/accounts?role=${role}`}>
                  <span>{label}</span>
                  <strong>{overview.accounts[role]}</strong>
                </Link>
              ))}
            </section>
          </div>
        </>
      ) : (
        !overviewError && <p className="hint">Loading...</p>
      )}

      <div className="two">
        {SHORTCUTS.map(([title, text, to, action]) => (
          <section className="box pad" key={to} style={{ display: 'grid', gap: '10px', alignContent: 'start' }}>
            <h3>{title}</h3>
            <p className="hint">{text}</p>
            <Link className="btn small primary" style={{ justifySelf: 'start' }} to={to}>
              {action}
            </Link>
          </section>
        ))}
      </div>
    </div>
  );
}
