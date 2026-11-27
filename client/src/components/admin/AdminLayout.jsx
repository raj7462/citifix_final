import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import DashIcon from '../dashboard/DashboardIcons';
import { getInitials } from '../dashboard/dashboardUtils';
import { ADMIN_NAV } from './adminNav';
import useAdminOverview from './useAdminOverview';
import '../../styles/dashboard.css';
import '../../styles/admin.css';

/** Guard and shell for every /admin page. The API enforces the admin role independently. */
export default function AdminLayout() {
  const { user, loading, logout } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div style={{ padding: '60px 24px', textAlign: 'center' }}>Loading the admin console...</div>;
  }
  if (user?.role !== 'admin') {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <AdminShell user={user} logout={logout} />;
}

function AdminShell({ user, logout }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [navOpen, setNavOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profMenuOpen, setProfMenuOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef(null);
  const { overview, counts, error, refresh } = useAdminOverview();

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 3800);
  }, []);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const path = pathname.replace(/\/+$/, '') || '/';
  const active = ADMIN_NAV.flatMap((g) => g.items).find((i) => i.to === path);

  // Close menus and refresh the counters whenever the admin changes page.
  const firstPath = useRef(path);
  useEffect(() => {
    setMobileNavOpen(false);
    setProfMenuOpen(false);
    window.scrollTo(0, 0);
    if (firstPath.current !== path) {
      firstPath.current = path;
      refresh();
    }
  }, [path, refresh]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setMobileNavOpen(false);
      setProfMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (to) => {
    setProfMenuOpen(false);
    setMobileNavOpen(false);
    navigate(to);
  };

  const menuShowsClose = window.innerWidth <= 820 ? mobileNavOpen : navOpen;

  return (
    <div className="cf-dash-root cf-admin">
      <div className={`cf-app ${navOpen ? '' : 'nav-closed'}`}>
        <header className="cf-top">
          <button
            type="button"
            className="ibtn menu-btn"
            aria-label="Toggle navigation"
            onClick={() => {
              if (window.innerWidth <= 820) setMobileNavOpen((v) => !v);
              else setNavOpen((v) => !v);
            }}
          >
            <DashIcon name={menuShowsClose ? 'close' : 'menu'} />
          </button>

          <Link className="brand-btn" to="/admin" aria-label="Admin overview">
            <img src="/logo.jpg" alt="City Fix" />
          </Link>

          <h1>{active?.label || 'Administration'}</h1>
          <span className="view-pill">Administrator</span>
          <span className="top-gap" />

          <button
            type="button"
            className="ibtn notify-btn"
            aria-label={`Pending registrations: ${counts.pending}`}
            title={`Pending registrations: ${counts.pending}`}
            onClick={() => go('/admin/approvals')}
          >
            <DashIcon name="bell" />
            {counts.pending > 0 && <span className="notify-dot" />}
          </button>

          <div className="prof-wrap">
            <button type="button" className="tbtn prof-btn" aria-expanded={profMenuOpen} onClick={() => setProfMenuOpen((v) => !v)}>
              <span className="avatar">{getInitials(user.username)}</span>
              <span className="lbl">
                <b>{user.username}</b>
                <small>Administrator</small>
              </span>
              <span aria-hidden="true">▾</span>
            </button>
            {profMenuOpen && (
              <div className="pop">
                <div className="who">
                  <b>{user.username}</b>
                  <span className="hint">{user.email}</span>
                </div>
                <button type="button" onClick={() => go('/dashboard?view=profile')}>
                  <DashIcon name="user" /> Profile &amp; password
                </button>
                <button type="button" onClick={() => go('/')}>
                  <DashIcon name="home" /> View public site
                </button>
                {/* Signing out sends the guard above to the admin sign-in page. */}
                <button type="button" onClick={logout}>
                  <DashIcon name="out" /> Logout
                </button>
              </div>
            )}
          </div>
        </header>

        <aside className={`cf-side ${mobileNavOpen ? 'mobile-open' : ''}`}>
          <div className="side-in">
            <button type="button" className="nav-reg" onClick={() => go('/admin/approvals')}>
              <DashIcon name="shield" /> Review Registrations
            </button>
            <nav className="nav-list" aria-label="Admin navigation">
              {ADMIN_NAV.map((group) => (
                <React.Fragment key={group.label}>
                  <div className="grp">{group.label}</div>
                  {group.items.map((item) => (
                    <Link
                      key={item.id}
                      to={item.to}
                      className={`nav-item ${path === item.to ? 'active' : ''}`}
                      aria-current={path === item.to ? 'page' : undefined}
                      title={item.label}
                      onClick={() => setMobileNavOpen(false)}
                    >
                      <DashIcon name={item.icon} />
                      <span>{item.label}</span>
                      {counts[item.countKey] > 0 && <span className="cnt">{counts[item.countKey]}</span>}
                    </Link>
                  ))}
                </React.Fragment>
              ))}
            </nav>
            <div className="connect-box">
              <Link className="soc-pill" to="/" title="View public site">
                <DashIcon name="home" /> View public site
              </Link>
            </div>
          </div>
        </aside>
        <div className={`navscrim ${mobileNavOpen ? 'open' : ''}`} onClick={() => setMobileNavOpen(false)} />

        <main className="cf-main">
          {path !== '/admin' && (
            <div className="back-row">
              <Link className="btn small" to="/admin">
                ← Back to overview
              </Link>
            </div>
          )}
          <Suspense fallback={<p className="hint">Loading...</p>}>
            <Outlet context={{ showToast, overview, overviewError: error, refreshOverview: refresh }} />
          </Suspense>
        </main>
      </div>
      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </div>
  );
}
