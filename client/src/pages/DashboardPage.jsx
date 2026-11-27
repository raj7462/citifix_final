import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api, { errorText } from '../services/api';
import { saveSnapshot, loadSnapshot } from '../services/offlineStore';
import { DATA_SYNCED_EVENT } from '../hooks/usePWA';
import ServiceAreaMap from '../components/dashboard/ServiceAreaMap';
import { ADMIN_NAV, ADMIN_WORKSPACE_VIEWS, adminPagePath } from '../components/admin/adminNav';
import useAdminOverview from '../components/admin/useAdminOverview';
import { DailyTrend, TopResolvers, RatingBreakdown, PasswordForm, PhoneForm } from '../components/dashboard/InsightPanels';
import { AUTHORITIES, LOCALITIES, LOCALITY_CENTERS } from '../constants/civicData';
import NewComplaintModal from '../components/NewComplaintModal';
import ComplaintDetailModal from '../components/dashboard/ComplaintDetailModal';
import DashIcon from '../components/dashboard/DashboardIcons';
import {
  buildNotifications,
  downloadCsvReport,
  formatComplaintCode,
  formatExactTime,
  getInitials,
  getTimerInfo,
  getUiState,
  isCreatorOf,
  isParticipantOf,
  distanceKm,
  insidePolygon,
} from '../components/dashboard/dashboardUtils';
import '../styles/dashboard.css';

const FAQ_ITEMS = [
  [
    'What are the time limits?',
    'Each complaint runs a resolution SLA timer upon registration. If unresolved in time, it escalates to the Escalation Box and opens to verified Volunteers, NGOs, and Brands. Once a resolution is submitted with photo proof, the complainant has 24 hours to verify it.',
  ],
  [
    'Who can accept or reject a resolution?',
    'Only the resident who filed the complaint can accept or reject the submitted fix. A rejection requires a written reason and escalates the complaint to High Priority.',
  ],
  [
    'How does duplicate checking work?',
    'While filing a complaint, City Fix checks similar open complaints in the same locality and category so residents can join an existing thread instead of creating duplicates.',
  ],
  [
    'Can I report an issue outside my primary locality?',
    'Yes. Choose any locality or stamp GPS coordinates when registering a complaint; your primary locality stays focused on your home neighborhood broadcasts.',
  ],
];

export default function DashboardPage({ onOpenReportIssue, canInstall, onInstallApp }) {
  const { user, loading: authLoading, updateLocality, logout, setUser, refreshUser, changePassword } = useAuth();
  const navigate = useNavigate();

  const [complaints, setComplaints] = useState([]);
  const [broadcasts, setBroadcasts] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());

  // Administrators arrive from the admin console with ?view=... in the address.
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedView = searchParams.get('view');
  const [activeView, setActiveView] = useState(() => (isAdmin && requestedView) || 'home');
  const { counts: adminCounts } = useAdminOverview(isAdmin);
  // Remembered so that signing out (or an expired session) returns an admin to the admin sign-in.
  const wasAdmin = useRef(isAdmin);
  if (user) wasAdmin.current = isAdmin;
  const [navHistory, setNavHistory] = useState([]);
  const [navOpen, setNavOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profMenuOpen, setProfMenuOpen] = useState(false);

  const [localityScope, setLocalityScope] = useState('All');
  const [deskFilter, setDeskFilter] = useState('all');
  const [escFilter, setEscFilter] = useState('all');
  const [myFilter, setMyFilter] = useState('all');
  const [bcFilter, setBcFilter] = useState('all');
  const [bmFilter, setBmFilter] = useState('all');
  const [statTab, setStatTab] = useState('summary');
  const [searchQ, setSearchQ] = useState('');
  const [escSearchQ, setEscSearchQ] = useState('');
  const [mySearchQ, setMySearchQ] = useState('');
  const [sortBy, setSortBy] = useState('votes');

  const [activeComplaintId, setActiveComplaintId] = useState(null);
  const [activeBroadcast, setActiveBroadcast] = useState(null);
  const [showNewComplaint, setShowNewComplaint] = useState(false);
  const [showBroadcastComposer, setShowBroadcastComposer] = useState(false);
  const [showAreaModal, setShowAreaModal] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [resolvers, setResolvers] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [totalAvailable, setTotalAvailable] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [editingBroadcast, setEditingBroadcast] = useState(null);
  const [bcPinned, setBcPinned] = useState(false);
  const [areaOnly, setAreaOnly] = useState(false);
  const [savedAt, setSavedAt] = useState('');
  const [busyArea, setBusyArea] = useState(false);

  const [bcLocality, setBcLocality] = useState('Rohini');
  const [bcType, setBcType] = useState('Alert');
  const [bcTitle, setBcTitle] = useState('');
  const [bcMessage, setBcMessage] = useState('');
  const [newLocVal, setNewLocVal] = useState('');

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3800);
  }, []);

  const userId = user?.id;
  const prefs = user?.preferences || {};
  const compactCards = prefs.compactCards !== false;
  const bookmarks = useMemo(() => Object.fromEntries((user?.bookmarks || []).map((id) => [id, true])), [user?.bookmarks]);
  const readNotifs = useMemo(() => new Set(user?.readNotifications || []), [user?.readNotifications]);

  useEffect(() => {
    if (userId) setBcLocality(user.primaryLocality || 'Rohini');
  }, [userId]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!userId) return;
    try {
      const [first, bcRes, lbRes, rsRes, dpRes] = await Promise.all([
        api.get('/complaints', { params: { limit: 100 } }),
        api.get('/broadcasts'),
        api.get('/analytics/leaderboard'),
        api.get('/analytics/resolvers'),
        api.get('/analytics/departments'),
      ]);
      const more = await Promise.all(
        Array.from({ length: Math.min(pageCount, first.data.pages || 1) - 1 }, (_, i) =>
          api.get('/complaints', { params: { limit: 100, page: i + 2 } })
        )
      );
      const data = {
        complaints: [first, ...more].flatMap((r) => r.data.complaints || []),
        total: first.data.total || 0,
        broadcasts: bcRes.data.broadcasts || [],
        leaderboard: lbRes.data.leaderboard || [],
        resolvers: rsRes.data.resolvers || [],
        departments: dpRes.data.departments || [],
        savedAt: new Date().toISOString(),
      };
      applyData(data);
      setSavedAt('');
      saveSnapshot(userId, data);
    } catch (err) {
      // Offline or server unavailable: show the last copy saved on this device.
      const cached = await loadSnapshot(userId);
      if (cached) {
        applyData(cached);
        setSavedAt(cached.savedAt);
      } else {
        showToast(errorText(err, 'Could not load your workspace.'));
      }
    } finally {
      setLoadingData(false);
    }

    function applyData(data) {
      setComplaints(data.complaints);
      setTotalAvailable(data.total);
      setBroadcasts(data.broadcasts);
      setLeaderboard(data.leaderboard);
      setResolvers(data.resolvers);
      setDepartments(data.departments);
    }
  }, [userId, pageCount, showToast]);

  useEffect(() => {
    loadWorkspace();
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        loadWorkspace();
        refreshUser().catch(() => {});
      }
    };
    const timer = setInterval(refresh, 60000);
    window.addEventListener(DATA_SYNCED_EVENT, loadWorkspace);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener(DATA_SYNCED_EVENT, loadWorkspace);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loadWorkspace, refreshUser]);

  // Pop-up when a complaint moves to the Escalation Box (authority preference).
  const seenEscalations = useRef(null);
  useEffect(() => {
    if (loadingData || user?.role !== 'authority') return;
    const current = complaints.filter(
      (c) => c.isEscalated && c.status !== 'verified' && c.routedDepartment === user.authorityDepartment
    );
    if (seenEscalations.current && prefs.escalationAlerts !== false) {
      const fresh = current.filter((c) => !seenEscalations.current.has(c._id));
      if (fresh.length) showToast(`${fresh.length} complaint(s) moved to the Escalation Box.`);
    }
    seenEscalations.current = new Set(current.map((c) => c._id));
  }, [complaints, loadingData]);

  const role = user?.role || 'citizen';
  const approved = !['pending', 'rejected'].includes(user?.approvalStatus);
  const displayName =
    role === 'admin'
      ? user?.username
      : role === 'authority'
      ? user?.authorityDepartment || user?.username
      : role === 'volunteer'
      ? user?.organizationName || user?.username
      : user?.username || 'Resident';

  const roleBadgeLabel =
    role === 'admin'
      ? 'Administrator'
      : role === 'authority'
      ? 'Authority view'
      : role === 'volunteer'
      ? `${user?.volunteerType || 'Volunteer'} view`
      : 'Citizen view';

  useEffect(() => {
    if (isAdmin && requestedView) setActiveView(requestedView);
  }, [isAdmin, requestedView]);

  const goToView = (next) => {
    if (isAdmin) {
      const page = adminPagePath(next);
      if (page) {
        navigate(page);
        return;
      }
      setSearchParams({ view: next }, { replace: true });
    }
    if (next !== activeView) {
      setNavHistory((prev) => [...prev, activeView]);
      setActiveView(next);
    }
    setMobileNavOpen(false);
    setProfMenuOpen(false);
    window.scrollTo(0, 0);
  };

  const goBack = () => {
    if (isAdmin) {
      navigate('/admin');
      return;
    }
    setNavHistory((prev) => {
      if (!prev.length) {
        setActiveView('home');
        return [];
      }
      const last = prev[prev.length - 1];
      setActiveView(last);
      return prev.slice(0, -1);
    });
  };

  const toggleBookmark = async (e, complaintId) => {
    e.stopPropagation();
    const saved = !bookmarks[complaintId];
    const list = saved ? [...(user.bookmarks || []), complaintId] : user.bookmarks.filter((id) => id !== complaintId);
    setUser({ ...user, bookmarks: list });
    try {
      await api.put(`/users/me/bookmarks/${complaintId}`, { saved });
      showToast(saved ? 'Saved to My Bookmarks.' : 'Removed from My Bookmarks.');
    } catch (err) {
      setUser(user);
      showToast(errorText(err, 'Could not update bookmarks.'));
    }
  };

  const notifications = useMemo(
    () => (user ? buildNotifications(complaints, user) : []),
    [complaints, user]
  );

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !readNotifs.has(n.key)).length,
    [notifications, readNotifs]
  );

  const saveRead = async (keys) => {
    setUser({ ...user, readNotifications: [...new Set([...(user.readNotifications || []), ...keys])] });
    try {
      await api.post('/users/me/notifications/read', { keys });
    } catch {
      // Read state is refreshed from the server later.
    }
  };

  const markNotifRead = (key) => {
    if (!readNotifs.has(key)) saveRead([key]);
  };

  const markAllNotifsRead = () => {
    saveRead(notifications.map((n) => n.key));
    showToast('All notifications marked as read.');
  };

  const savePhone = async (phone) => {
    try {
      const res = await api.patch('/users/me', { phone });
      setUser(res.data.user);
      showToast('Phone number updated.');
    } catch (err) {
      showToast(errorText(err, 'Could not update the phone number.'));
    }
  };

  const savePreference = async (key, value) => {
    setUser({ ...user, preferences: { ...prefs, [key]: value } });
    try {
      await api.patch('/users/me/preferences', { [key]: value });
    } catch (err) {
      setUser(user);
      showToast(errorText(err, 'Could not save the preference.'));
    }
  };

  const scopedComplaints = useMemo(() => {
    const area = user?.serviceArea || [];
    return complaints.filter((c) => {
      if (localityScope !== 'All' && String(c.locality || '').toLowerCase() !== localityScope.toLowerCase()) return false;
      if (areaOnly && area.length >= 3) {
        return c.coordinates?.lat != null && insidePolygon(c.coordinates, area);
      }
      return true;
    });
  }, [complaints, localityScope, areaOnly, user?.serviceArea]);

  const escalatedComplaints = useMemo(
    () => scopedComplaints.filter((c) => c.isEscalated && c.status !== 'verified'),
    [scopedComplaints]
  );

  const deskComplaints = useMemo(
    () => scopedComplaints.filter((c) => !c.isEscalated || c.status === 'verified'),
    [scopedComplaints]
  );

  const myComplaints = useMemo(() => {
    if (!user) return [];
    if (role === 'citizen') return complaints.filter((c) => isParticipantOf(c, user));
    if (role === 'authority') {
      return complaints.filter(
        (c) => c.resolvedByType === 'authority' && c.routedDepartment === user.authorityDepartment
      );
    }
    return complaints.filter((c) => isParticipantOf(c, user) || String(c.resolvedBy || '') === user.id);
  }, [complaints, user, role]);

  const ownerPendingReviews = useMemo(
    () =>
      role === 'citizen'
        ? complaints.filter((c) => isCreatorOf(c, user) && c.status === 'fix_submitted').length
        : 0,
    [complaints, role, user]
  );

  const statSource = role === 'volunteer' ? myComplaints : scopedComplaints;

  const categoryCounts = useMemo(() => {
    const map = {};
    statSource.forEach((c) => {
      map[c.category] = (map[c.category] || 0) + 1;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [statSource]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setActiveComplaintId(null);
      setActiveBroadcast(null);
      setShowBroadcastComposer(false);
      setShowAreaModal(false);
      setShowContactModal(false);
      setProfMenuOpen(false);
      setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (authLoading) {
    return <div style={{ padding: '60px 24px', textAlign: 'center' }}>Loading City Fix workspace...</div>;
  }
  if (!user) {
    return <Navigate to={wasAdmin.current ? '/admin/login' : '/'} replace />;
  }
  // The admin home lives at /admin; only the shared workspace views are shown here.
  if (isAdmin && !ADMIN_WORKSPACE_VIEWS.includes(requestedView)) {
    return <Navigate to="/admin" replace />;
  }

  const activeComplaint = complaints.find((c) => c._id === activeComplaintId) || null;

  const handleComplaintUpdated = (updated) => {
    setComplaints((prev) => prev.map((c) => (c._id === updated._id ? updated : c)));
    loadWorkspace();
  };

  const openComplaint = async (id) => {
    if (!complaints.some((c) => c._id === id)) {
      try {
        const res = await api.get(`/complaints/${id}`);
        setComplaints((prev) => [res.data.complaint, ...prev]);
      } catch (err) {
        showToast(errorText(err, 'Could not open that complaint.'));
        return;
      }
    }
    setActiveComplaintId(id);
  };

  const findMyLocality = () => {
    if (!navigator.geolocation) {
      showToast('GPS is not available on this device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const here = { lat: coords.latitude, lng: coords.longitude };
        const [name, km] = Object.entries(LOCALITY_CENTERS)
          .map(([n, p]) => [n, distanceKm(here, p)])
          .sort((a, b) => a[1] - b[1])[0];
        setLocalityScope(name);
        showToast(`Nearest covered locality: ${name}${km > 5 ? ` (about ${Math.round(km)} km away)` : ''}.`);
      },
      () => showToast('Could not read your location.'),
      { timeout: 10000 }
    );
  };

  const saveServiceArea = async (points) => {
    setBusyArea(true);
    try {
      const res = await api.put('/users/me/service-area', { points });
      setUser(res.data.user);
      setAreaOnly(points.length >= 3);
      setShowAreaModal(false);
      showToast(points.length ? 'Demarcated area saved.' : 'Boundary cleared.');
    } catch (err) {
      showToast(errorText(err, 'Could not save the area.'));
    } finally {
      setBusyArea(false);
    }
  };

  const openComposer = (broadcast = null) => {
    setEditingBroadcast(broadcast);
    setBcLocality(broadcast?.locality || user.primaryLocality);
    setBcType(broadcast?.type || 'Alert');
    setBcTitle(broadcast?.title || '');
    setBcMessage(broadcast?.message || '');
    setBcPinned(Boolean(broadcast?.pinned));
    setActiveBroadcast(null);
    setShowBroadcastComposer(true);
  };

  const deleteBroadcast = async (broadcast) => {
    if (!window.confirm('Delete this broadcast for all residents?')) return;
    try {
      await api.delete(`/broadcasts/${broadcast._id}`);
      setActiveBroadcast(null);
      loadWorkspace();
      showToast('Broadcast deleted.');
    } catch (err) {
      showToast(errorText(err, 'Could not delete the broadcast.'));
    }
  };

  const handleQuickAccept = async (e, c) => {
    e.stopPropagation();
    try {
      if (role === 'authority') {
        const res = await api.patch(`/complaints/${c._id}/decision`, {
          decision: 'accepted',
          message: `Accepted by ${user.authorityDepartment || c.routedDepartment}. Field crew assigned.`,
        });
        handleComplaintUpdated(res.data.complaint);
        showToast(`${formatComplaintCode(c)} accepted.`);
      } else if (role === 'volunteer') {
        const fd = new FormData();
        fd.append(
          'message',
          `${displayName} (${user.volunteerType || 'Volunteer'}) accepted this escalated complaint.`
        );
        const res = await api.post(`/complaints/${c._id}/thread`, fd);
        handleComplaintUpdated(res.data.complaint);
        showToast('Complaint taken up. Submit resolution proof when complete.');
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Action failed.');
    }
  };

  const handlePublishBroadcast = async (e) => {
    e.preventDefault();
    if (!bcTitle.trim() || !bcMessage.trim()) {
      showToast('Please enter both a headline and message.');
      return;
    }
    try {
      const body = {
        locality: bcLocality,
        type: bcType,
        title: bcTitle.trim(),
        message: bcMessage.trim(),
        pinned: bcPinned,
      };
      if (editingBroadcast) await api.put(`/broadcasts/${editingBroadcast._id}`, body);
      else await api.post('/broadcasts', body);
      setBcTitle('');
      setBcMessage('');
      setShowBroadcastComposer(false);
      loadWorkspace();
      showToast(`Broadcast ${editingBroadcast ? 'updated for' : 'published to'} ${bcLocality} residents.`);
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not publish broadcast.');
    }
  };

  const handleLocalityUpdate = async (e) => {
    e.preventDefault();
    if (!newLocVal.trim()) return;
    try {
      const res = await updateLocality(newLocVal.trim());
      setNewLocVal('');
      showToast(res.message || 'Primary locality updated.');
      loadWorkspace();
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not update locality.');
    }
  };

  const filterList = (list, filterKey, qText, sortMode = 'recent') => {
    const q = qText.trim().toLowerCase();
    return list
      .filter((c) => {
        const st = getUiState(c).key;
        if (filterKey !== 'all') {
          if (filterKey === 'active' && st !== 'open') return false;
          if (filterKey === 'pending' && st !== 'pending') return false;
          if (filterKey === 'rejected' && st !== 'rejected') return false;
          if (filterKey === 'urgent' && st !== 'urgent') return false;
          if (filterKey === 'review' && st !== 'resolved') return false;
          if ((filterKey === 'resolved' || filterKey === 'closed') && st !== 'closed') return false;
        }
        if (!q) return true;
        const hay = `${formatComplaintCode(c)} ${c.title} ${c.description} ${c.category} ${c.locality} ${c.routedDepartment}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) =>
        sortMode === 'votes'
          ? (b.supporters?.length || 1) - (a.supporters?.length || 1)
          : new Date(b.createdAt) - new Date(a.createdAt)
      );
  };

  const renderComplaintCard = (c) => {
    const ui = getUiState(c);
    const timer = getTimerInfo(c, nowMs);
    const code = formatComplaintCode(c);
    const isMarked = Boolean(bookmarks[c._id]);
    const showQuickAccept =
      approved &&
      ((role === 'authority' && c.status === 'reported' && c.routedDepartment === user.authorityDepartment) ||
        (role === 'volunteer' && c.isEscalated && !['fix_submitted', 'verified'].includes(c.status) && !isParticipantOf(c, user)));

    return (
      <div className="bmwrap" key={c._id}>
        <article
          className="ccard"
          data-s={ui.key}
          style={{ paddingBlock: compactCards ? '12px' : '18px' }}
          onClick={() => setActiveComplaintId(c._id)}
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setActiveComplaintId(c._id)}
        >
          <div className="complaint-ref-top">
            <small>Complaint ID</small>
            {code}
          </div>
          <h3>{c.title}</h3>
          <div className="ctags">
            <span className="chip">{c.category}</span>
            <span className={`badge ${ui.badgeClass}`}>{ui.label}</span>
            {c.forwardedToEmail && (
              <span className="badge b-urgent">
                <DashIcon name="mega" /> Emailed: {c.forwardedToEmail}
              </span>
            )}
            {isCreatorOf(c, user) && (
              <span className="badge b-brass">
                <DashIcon name="user" /> Filed by you
              </span>
            )}
            {c.resolvedByName && (
              <span className="badge b-help">
                <DashIcon name="shield" /> {c.resolvedByName}
              </span>
            )}
          </div>
          <div className={`complaint-timer ${timer.tone}`}>
            <DashIcon name="clock" />
            <span>
              {timer.live ? (
                <>
                  <small>{timer.label}</small>
                  <b>{timer.clockText}</b>
                </>
              ) : (
                <>
                  <b>{timer.title}</b>
                  <small>{timer.detail}</small>
                </>
              )}
            </span>
          </div>
          {c.authorityResponse?.message && (
            <div className="tile-response">
              <strong>Response:</strong> {c.authorityResponse.message}
            </div>
          )}
          <div className="tmeta">
            <span>
              <DashIcon name="pin" /> {c.landmark ? `${c.landmark}, ` : ''}
              {c.locality}
              {c.coordinates?.lat != null && c.coordinates?.lng != null && (
                <>
                  {' · '}
                  <a
                    href={`https://www.google.com/maps?q=${c.coordinates.lat},${c.coordinates.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    style={{ fontWeight: 700, color: 'var(--brass-2)', textDecoration: 'underline' }}
                  >
                    Map ↗
                  </a>
                </>
              )}
            </span>
            <span>▲ {c.supporters?.length || 1} affected</span>
            <span>{c.routedDepartment}</span>
          </div>
          <span className="time-stamp">Registered: {formatExactTime(c.createdAt)}</span>
          {showQuickAccept && (
            <div className="card-acts">
              <button type="button" className="btn small primary" onClick={(e) => handleQuickAccept(e, c)}>
                <DashIcon name="check" /> {role === 'volunteer' ? 'I’ll take this on' : 'Accept'}
              </button>
            </div>
          )}
        </article>
        <button
          type="button"
          className="bm"
          aria-pressed={isMarked}
          title={isMarked ? 'Remove bookmark' : 'Bookmark'}
          onClick={(e) => toggleBookmark(e, c._id)}
        >
          <DashIcon name="mark" />
        </button>
      </div>
    );
  };

  const renderBroadcastItem = (b) => {
    const t = String(b.type || 'Update').toLowerCase();
    const badgeCls = t === 'alert' || t === 'outage' ? 'b-bad' : t === 'event' ? 'b-prog' : 'b-soft';
    return (
      <button key={b._id} type="button" className={`msg ${t}`} onClick={() => setActiveBroadcast(b)}>
        <span className="av">{getInitials(b.department)}</span>
        <span className="mb">
          <span className="mh">
            <strong style={{ color: 'var(--green)' }}>{b.department}</strong>
            <span className={`badge ${badgeCls}`}>{b.type}</span>
            <span className="hint">{b.locality}</span>
          </span>
          <span className="mt">{b.pinned ? '📌 ' : ''}{b.title}</span>
          <span className="mx">{b.message}</span>
          <span className="time-stamp">Posted: {formatExactTime(b.createdAt)}</span>
        </span>
      </button>
    );
  };

  const navGroups =
    role === 'admin'
      ? ADMIN_NAV.map((group) => ({
          ...group,
          items: group.items.map((item) => ({ ...item, count: adminCounts[item.countKey] })),
        }))
      : role === 'authority'
      ? [
          {
            label: 'Authority Desk',
            items: [
              { id: 'home', label: 'Home', icon: 'home' },
              { id: 'desk', label: 'Locality Complaint Desk', icon: 'clip', count: deskComplaints.length },
              { id: 'escalations', label: 'Escalation Box', icon: 'alert', count: escalatedComplaints.length },
              { id: 'resolutions', label: 'My Resolutions', icon: 'check' },
              { id: 'bookmarks', label: 'My Bookmarks', icon: 'mark' },
              { id: 'broadcast', label: 'Broadcast Channel', icon: 'mega' },
              { id: 'notifications', label: 'Notifications', icon: 'bell', count: unreadNotifCount },
              { id: 'stats', label: 'Area Statistics', icon: 'chart' },
              { id: 'authorities', label: 'Department Directory', icon: 'bldg' },
            ],
          },
          {
            label: 'Account & assistance',
            items: [
              { id: 'profile', label: 'Profile', icon: 'user' },
              { id: 'help', label: 'Help & Support', icon: 'help' },
            ],
          },
        ]
      : role === 'volunteer'
      ? [
          {
            label: `${user.volunteerType || 'Volunteer'} Desk`,
            items: [
              { id: 'home', label: 'Home', icon: 'home' },
              { id: 'escalations', label: 'Escalation Box', icon: 'alert', count: escalatedComplaints.length },
              { id: 'resolutions', label: 'My Resolutions', icon: 'check' },
              { id: 'bookmarks', label: 'My Bookmarks', icon: 'mark' },
              { id: 'notifications', label: 'Notifications', icon: 'bell', count: unreadNotifCount },
              { id: 'stats', label: 'My Statistics', icon: 'chart' },
              { id: 'broadcast', label: 'Broadcast Channel', icon: 'mega' },
            ],
          },
          {
            label: 'Recognition',
            items: [
              { id: 'badges', label: 'Badges and Ranking', icon: 'shield' },
              { id: 'ratings', label: 'Ratings', icon: 'star' },
            ],
          },
          {
            label: 'Account & assistance',
            items: [
              { id: 'profile', label: 'Profile', icon: 'user' },
              { id: 'help', label: 'Help & Support', icon: 'help' },
            ],
          },
        ]
      : [
          {
            label: 'Explore',
            items: [
              { id: 'home', label: 'Home', icon: 'home' },
              { id: 'board', label: 'Complaint Board', icon: 'clip' },
              { id: 'notifications', label: 'Notifications', icon: 'bell', count: unreadNotifCount },
              { id: 'my', label: 'My Complaints', icon: 'clip', count: ownerPendingReviews },
              { id: 'bookmarks', label: 'My Bookmarks', icon: 'mark' },
              { id: 'broadcast', label: 'Broadcast Channel', icon: 'mega' },
              { id: 'stats', label: 'Locality Statistics', icon: 'chart' },
              { id: 'authorities', label: 'Authority Information', icon: 'bldg' },
            ],
          },
          {
            label: 'Account & assistance',
            items: [
              { id: 'profile', label: 'Profile Settings', icon: 'user' },
              { id: 'help', label: 'Help & Support', icon: 'help' },
            ],
          },
        ];

  const pageTitleMap = {
    home: 'Home',
    board: 'Complaint Board',
    desk: 'Locality Complaint Desk',
    escalations: 'Escalation Box',
    resolutions: 'My Resolutions',
    my: 'My Complaints',
    bookmarks: 'My Bookmarks',
    broadcast: 'Broadcast Channel',
    notifications: 'Notifications',
    stats: role === 'admin' ? 'City Statistics' : role === 'authority' ? 'Area Statistics' : role === 'volunteer' ? 'My Statistics' : 'Locality Statistics',
    authorities: role === 'authority' ? 'Department Directory' : 'Authority Information',
    badges: 'Badges and Ranking',
    ratings: 'Ratings',
    profile: role === 'citizen' ? 'Profile Settings' : 'Profile',
    help: 'Help & Support',
  };

  const totalCount = statSource.length;
  const resolvedCount = statSource.filter((c) => getUiState(c).key === 'closed').length;
  const reviewCount = statSource.filter((c) => getUiState(c).key === 'resolved').length;
  const activeCount = statSource.filter((c) => getUiState(c).key === 'open').length;
  const pendingEscCount = statSource.filter((c) => c.isEscalated && c.status !== 'verified').length;
  const resolutionPct = totalCount ? Math.round((resolvedCount / totalCount) * 100) : 0;

  const filteredBroadcasts = broadcasts.filter((b) => {
    if (bcFilter === 'all') return true;
    return String(b.type || '').toLowerCase() === bcFilter;
  });

  const bookmarkedComplaints = complaints.filter((c) => Boolean(bookmarks[c._id]));

  const renderLiveStatusCard = () => {
    const totBar = Math.max(1, activeCount + reviewCount + pendingEscCount + resolvedCount);
    return (
      <section className="box live">
        <div className="live-h">
          <h2>{localityScope === 'All' ? user.primaryLocality : localityScope} · Live Status</h2>
          <button type="button" className="barlink" onClick={() => goToView('stats')}>
            Detailed statistics →
          </button>
        </div>
        <div className="kpis">
          <button type="button" className="kpi" onClick={() => goToView(role === 'volunteer' ? 'resolutions' : 'desk')}>
            <b>{activeCount}</b>
            <span>Active (72h)</span>
          </button>
          <button type="button" className="kpi" onClick={() => goToView(role === 'volunteer' ? 'resolutions' : 'desk')}>
            <b>{reviewCount}</b>
            <span>24h Review</span>
          </button>
          <button type="button" className="kpi" onClick={() => goToView('escalations')}>
            <b>{escalatedComplaints.length}</b>
            <span>Escalation Box</span>
          </button>
          <button type="button" className="kpi" onClick={() => goToView('resolutions')}>
            <b>{resolvedCount}</b>
            <span>Resolved</span>
          </button>
        </div>
        <div className="stackbar">
          <i style={{ width: `${(activeCount / totBar) * 100}%`, background: 'var(--green)' }} />
          <i style={{ width: `${(reviewCount / totBar) * 100}%`, background: '#E39A72' }} />
          <i style={{ width: `${(pendingEscCount / totBar) * 100}%`, background: 'var(--brass-2)' }} />
          <i style={{ width: `${(resolvedCount / totBar) * 100}%`, background: 'var(--ok)' }} />
        </div>
        <div className="legend">
          <em style={{ '--c': 'var(--green)' }}>Active ({activeCount})</em>
          <em style={{ '--c': '#E39A72' }}>24h Review ({reviewCount})</em>
          <em style={{ '--c': 'var(--brass-2)' }}>Escalated ({pendingEscCount})</em>
          <em style={{ '--c': 'var(--ok)' }}>Resolved ({resolvedCount})</em>
        </div>
      </section>
    );
  };

  return (
    <div className={`cf-dash-root cf-${role}`}>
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
            <DashIcon name={(window.innerWidth <= 820 ? mobileNavOpen : navOpen) ? 'close' : 'menu'} />
          </button>

          <button type="button" className="brand-btn" onClick={() => goToView('home')}>
            <img src="/logo.jpg" alt="City Fix" />
          </button>

          <h1>{pageTitleMap[activeView] || 'Dashboard'}</h1>
          <span className="view-pill">{roleBadgeLabel}</span>
          <span className="top-gap" />

          {role === 'authority' ? (
            <button type="button" className="chip-l clickable" onClick={() => setShowAreaModal(true)}>
              <DashIcon name="map" /> {localityScope === 'All' ? 'All Localities' : localityScope}
            </button>
          ) : (
            <span className="chip-l" title="Your registered primary locality">
              <DashIcon name="lock" /> {user.primaryLocality}
            </span>
          )}

          {role === 'citizen' && (
            <button type="button" className="tbtn reg" onClick={() => setShowNewComplaint(true)}>
              <DashIcon name="plus" /> Register
            </button>
          )}
          {role === 'authority' && (
            <button type="button" className="tbtn reg" disabled={!approved} onClick={() => openComposer()}>
              <DashIcon name="plus" /> Broadcast
            </button>
          )}

          <button
            type="button"
            className="ibtn notify-btn"
            aria-label="Notifications"
            onClick={() => goToView('notifications')}
          >
            <DashIcon name="bell" />
            {unreadNotifCount > 0 && <span className="notify-dot" />}
          </button>

          <div className="prof-wrap">
            <button type="button" className="tbtn prof-btn" onClick={() => setProfMenuOpen((v) => !v)}>
              <span className="avatar">{getInitials(displayName)}</span>
              <span className="lbl">
                <b>{displayName}</b>
                <small>{role === 'volunteer' ? user.volunteerType || 'Volunteer' : role}</small>
              </span>
              <span aria-hidden="true">▾</span>
            </button>
            {profMenuOpen && (
              <div className="pop">
                <div className="who">
                  <b>{displayName}</b>
                  <span className="hint">{user.primaryLocality}</span>
                </div>
                <button type="button" onClick={() => goToView(role === 'citizen' ? 'my' : 'stats')}>
                  <DashIcon name={role === 'citizen' ? 'clip' : 'chart'} />{' '}
                  {role === 'citizen' ? 'My Complaints' : 'Statistics'}
                </button>
                <button type="button" onClick={() => goToView('profile')}>
                  <DashIcon name="user" /> Profile
                </button>
                <button type="button" onClick={() => goToView('help')}>
                  <DashIcon name="help" /> Help &amp; Support
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfMenuOpen(false);
                    setShowContactModal(true);
                  }}
                >
                  <DashIcon name="phone" /> Contact City Fix
                </button>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate(isAdmin ? '/admin/login' : '/');
                  }}
                >
                  <DashIcon name="out" /> Logout
                </button>
              </div>
            )}
          </div>
        </header>

        <aside className={`cf-side ${mobileNavOpen ? 'mobile-open' : ''}`}>
          <div className="side-in">
            {isAdmin && (
              <button type="button" className="nav-reg" onClick={() => goToView('applications')}>
                <DashIcon name="shield" /> Review Registrations
              </button>
            )}
            {role === 'citizen' && (
              <button type="button" className="nav-reg" onClick={() => setShowNewComplaint(true)}>
                <DashIcon name="plus" /> Register Complaint
              </button>
            )}
            {role === 'authority' && (
              <button type="button" className="nav-reg" onClick={() => setShowAreaModal(true)}>
                <DashIcon name="map" /> Demarcate Area
              </button>
            )}
            {role === 'volunteer' && (
              <button type="button" className="nav-reg" onClick={() => goToView('escalations')}>
                <DashIcon name="check" /> Take Up a Complaint
              </button>
            )}

            <nav className="nav-list">
              {navGroups.map((group) => (
                <React.Fragment key={group.label}>
                  <div className="grp">{group.label}</div>
                  {group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`nav-item ${activeView === item.id ? 'active' : ''}`}
                      title={item.label}
                      onClick={() => goToView(item.id)}
                    >
                      <DashIcon name={item.icon} />
                      <span>{item.label}</span>
                      {item.count > 0 && <span className="cnt">{item.count}</span>}
                    </button>
                  ))}
                </React.Fragment>
              ))}
            </nav>

            <div className="connect-box">
              <div className="grp">Connect with Us</div>
              <div className="connect-links">
                <a className="soc-pill" href="https://www.instagram.com/city__fix/" target="_blank" rel="noopener noreferrer">
                  <DashIcon name="insta" /> Instagram
                </a>
                <a className="soc-pill" href="https://x.com/city__fix" target="_blank" rel="noopener noreferrer">
                  <DashIcon name="x" /> X
                </a>
              </div>
            </div>
          </div>
        </aside>
        <div
          className={`navscrim ${mobileNavOpen ? 'open' : ''}`}
          onClick={() => setMobileNavOpen(false)}
        />

        <main className="cf-main">
          {!approved && (
            <div className="notice-bar" role="status">
              {user.approvalStatus === 'rejected'
                ? 'Your registration was not approved. You can browse, but actions are disabled.'
                : 'Your account is awaiting administrator approval. You can browse; actions unlock once approved.'}
            </div>
          )}
          {savedAt && (
            <div className="notice-bar" role="status">Showing data saved on this device at {formatExactTime(savedAt)}.</div>
          )}
          {activeView !== 'home' && (
            <div className="back-row">
              <button type="button" className="btn small" onClick={goBack}>
                {isAdmin ? '← Back to overview' : '← Back'}
              </button>
            </div>
          )}

          {activeView === 'home' && !isAdmin && (
            <div className="cf-view">
              {role === 'citizen' ? (
                <>
                  <section className="hero">
                    <img className="hero-logo" src="/logo.jpg" alt="City Fix logo" />
                    <div className="hero-copy">
                      <div className="eyebrow">Citizen Grievance Portal</div>
                      <h2>
                        See something wrong in <em>your area?</em>
                      </h2>
                      <p>Add a photo, pin the spot, and we check for similar reports first.</p>
                    </div>
                    <div className="hero-acts">
                      <button type="button" className="reg-cta" onClick={() => setShowNewComplaint(true)}>
                        <DashIcon name="plus" /> Register complaint
                      </button>
                      <span className="reg-sub">Checks for duplicates and routes to your ward department</span>
                      <button type="button" className="my-cta" onClick={() => goToView('my')}>
                        <DashIcon name="clip" /> My complaints ({myComplaints.length})
                      </button>
                    </div>
                  </section>

                  <div className="home-tiles">
                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Complaint board</h2>
                        <span className="hint">{scopedComplaints.length} reports</span>
                        <button type="button" className="ibtn" onClick={() => goToView('board')} title="Expand">
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={searchQ}
                            onChange={(e) => setSearchQ(e.target.value)}
                            placeholder="Search complaints…"
                          />
                        </div>
                        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                          <option value="votes">Most affected</option>
                          <option value="recent">Most recent</option>
                        </select>
                        <div className="seg">
                          {['all', 'active', 'pending', 'rejected', 'review', 'resolved'].map((f) => (
                            <button
                              key={f}
                              type="button"
                              aria-pressed={deskFilter === f}
                              onClick={() => setDeskFilter(f)}
                            >
                              {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {loadingData ? (
                            <p className="hint">Loading complaints...</p>
                          ) : filterList(scopedComplaints, deskFilter, searchQ, sortBy).length === 0 ? (
                            <div className="empty-state">
                              <strong>No complaints match this filter.</strong>
                              <button type="button" className="btn small primary" onClick={() => setShowNewComplaint(true)}>
                                Register Complaint
                              </button>
                            </div>
                          ) : (
                            filterList(scopedComplaints, deskFilter, searchQ, sortBy).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Broadcast channel</h2>
                        <span className="newc">{broadcasts.length} notices</span>
                        <button type="button" className="ibtn" onClick={() => goToView('broadcast')} title="Expand">
                          <DashIcon name="expand" />
                        </button>
                        <span className="sub">Official messages for {user.primaryLocality}</span>
                      </div>
                      <div className="tools">
                        <div className="seg">
                          {['all', 'alert', 'outage', 'update', 'notice', 'event'].map((f) => (
                            <button
                              key={f}
                              type="button"
                              aria-pressed={bcFilter === f}
                              onClick={() => setBcFilter(f)}
                            >
                              {f.charAt(0).toUpperCase() + f.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="msgs">
                          {filteredBroadcasts.length === 0 ? (
                            <div className="empty-state">No official broadcasts yet.</div>
                          ) : (
                            filteredBroadcasts.map(renderBroadcastItem)
                          )}
                        </div>
                      </div>
                      <div className="chfoot">
                        <DashIcon name="lock" /> Read-only channel. Messages come from city departments.
                      </div>
                    </section>
                  </div>

                  <section className="h-authority">
                    <p>One shared record for every complaint, so progress and accountability stay in plain sight.</p>
                    <button type="button" onClick={() => goToView('authorities')}>
                      Know your authorities
                    </button>
                  </section>
                </>
              ) : role === 'authority' ? (
                <>
                  <div className="top-row">
                    <section className="hero">
                      <img className="hero-logo" src="/logo.jpg" alt="City Fix logo" />
                      <div className="hero-copy">
                        <div className="eyebrow">CITY FIX · Civic Accountability &amp; Action</div>
                        <h2>
                          Every complaint deserves action. <em>Every action deserves accountability.</em>
                        </h2>
                        <p>
                          Authorities resolve within the SLA window; citizens verify submitted resolutions within <b>24 hours</b>.
                        </p>
                      </div>
                      <button type="button" className="btn line-l small" disabled={!approved} onClick={() => openComposer()}>
                        <DashIcon name="mega" /> + Broadcast
                      </button>
                    </section>
                    {renderLiveStatusCard()}
                  </div>

                  <div className="home-tiles three-col">
                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Locality Complaint Desk</h2>
                        <span className="newc">{deskComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('desk')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={searchQ}
                            onChange={(e) => setSearchQ(e.target.value)}
                            placeholder="Search Complaint ID, issue…"
                          />
                        </div>
                        <div className="seg">
                          {['all', 'active', 'review', 'closed'].map((f) => (
                            <button key={f} type="button" aria-pressed={deskFilter === f} onClick={() => setDeskFilter(f)}>
                              {f === 'all' ? 'All' : f === 'active' ? '72h Resolve' : f === 'review' ? '24h Review' : 'Closed'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(deskComplaints, deskFilter, searchQ).length === 0 ? (
                            <div className="empty-state">No complaints in this view.</div>
                          ) : (
                            filterList(deskComplaints, deskFilter, searchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox escbox">
                      <div className="box-h">
                        <h2>Escalation Box</h2>
                        <span className="newc">{escalatedComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('escalations')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={escSearchQ}
                            onChange={(e) => setEscSearchQ(e.target.value)}
                            placeholder="Search escalations…"
                          />
                        </div>
                        <div className="seg">
                          {['all', 'pending', 'rejected', 'urgent'].map((f) => (
                            <button key={f} type="button" aria-pressed={escFilter === f} onClick={() => setEscFilter(f)}>
                              {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(escalatedComplaints, escFilter, escSearchQ).length === 0 ? (
                            <div className="empty-state">No escalated complaints right now.</div>
                          ) : (
                            filterList(escalatedComplaints, escFilter, escSearchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Broadcast</h2>
                        <button type="button" className="btn small primary" disabled={!approved} onClick={() => openComposer()}>
                          + Post
                        </button>
                        <button type="button" className="ibtn" onClick={() => goToView('broadcast')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="seg">
                          {['all', 'alert', 'outage', 'update', 'notice', 'event'].map((f) => (
                            <button key={f} type="button" aria-pressed={bcFilter === f} onClick={() => setBcFilter(f)}>
                              {f.charAt(0).toUpperCase() + f.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="msgs">
                          {filteredBroadcasts.length === 0 ? (
                            <div className="empty-state">No broadcasts published yet.</div>
                          ) : (
                            filteredBroadcasts.map(renderBroadcastItem)
                          )}
                        </div>
                      </div>
                      <div className="chfoot">
                        <DashIcon name="shield" /> Resident Feed · {localityScope === 'All' ? 'All Localities' : localityScope}
                      </div>
                    </section>
                  </div>

                  <section className="h-authority">
                    <p>One shared record for every complaint, so progress and accountability stay in plain sight.</p>
                    <button type="button" onClick={() => setShowContactModal(true)}>
                      Connect with Us
                    </button>
                  </section>
                </>
              ) : (
                <>
                  <div className="top-row">
                    <section className="hero">
                      <img className="hero-logo" src="/logo.jpg" alt="City Fix logo" />
                      <div className="hero-copy">
                        <div className="eyebrow">City Fix · Welcome back, {displayName}</div>
                        <h2>
                          {user.volunteerType === 'NGO'
                            ? 'Put your team on the '
                            : user.volunteerType === 'Brand'
                            ? 'Back the repairs citizens '
                            : 'Fix something near '}
                          <em>
                            {user.volunteerType === 'NGO'
                              ? 'fixes that matter.'
                              : user.volunteerType === 'Brand'
                              ? 'are waiting on.'
                              : 'you today.'}
                          </em>
                        </h2>
                        <p>
                          Escalated complaints whose official SLA expired are open here. Only the filing citizen can accept or reject your fix within <b>24 hours</b>.
                        </p>
                      </div>
                    </section>
                    {renderLiveStatusCard()}
                  </div>

                  <div className="home-tiles three-col">
                    <section className="box tilebox escbox">
                      <div className="box-h">
                        <h2>Escalation Box</h2>
                        <span className="newc">{escalatedComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('escalations')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={escSearchQ}
                            onChange={(e) => setEscSearchQ(e.target.value)}
                            placeholder="Search escalated issues…"
                          />
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(escalatedComplaints, 'all', escSearchQ).length === 0 ? (
                            <div className="empty-state">No escalated complaints waiting right now.</div>
                          ) : (
                            filterList(escalatedComplaints, 'all', escSearchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>My Resolutions</h2>
                        <span className="newc">{myComplaints.length}</span>
                        <button type="button" className="ibtn" onClick={() => goToView('resolutions')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="tools">
                        <div className="search">
                          <DashIcon name="search" />
                          <input
                            type="search"
                            value={mySearchQ}
                            onChange={(e) => setMySearchQ(e.target.value)}
                            placeholder="Search my resolutions…"
                          />
                        </div>
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {filterList(myComplaints, 'all', mySearchQ).length === 0 ? (
                            <div className="empty-state">Complaints you take up appear here.</div>
                          ) : (
                            filterList(myComplaints, 'all', mySearchQ).map(renderComplaintCard)
                          )}
                        </div>
                      </div>
                    </section>

                    <section className="box tilebox">
                      <div className="box-h">
                        <h2>Notifications</h2>
                        {unreadNotifCount > 0 && <span className="newc">{unreadNotifCount}</span>}
                        <button type="button" className="ibtn" onClick={() => goToView('notifications')}>
                          <DashIcon name="expand" />
                        </button>
                      </div>
                      <div className="box-body">
                        <div className="feed">
                          {notifications.length === 0 ? (
                            <div className="empty-state">All caught up.</div>
                          ) : (
                            notifications.slice(0, 8).map((n) => (
                              <div
                                key={n.key}
                                className={`notify-item ${readNotifs.has(n.key) ? 'read' : 'unread'}`}
                                onClick={() => {
                                  markNotifRead(n.key);
                                  openComplaint(n.complaintId);
                                }}
                              >
                                <span className="ni">
                                  <DashIcon name={n.icon} />
                                </span>
                                <div>
                                  <strong style={{ fontSize: '14px' }}>{n.title}</strong>
                                  <p style={{ fontSize: '13px', color: 'var(--muted)' }}>{n.text}</p>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                      <div className="chfoot">
                        <DashIcon name="shield" /> {user.volunteerType || 'Volunteer'} alerts · {user.primaryLocality}
                      </div>
                    </section>
                  </div>

                  <section className="h-authority">
                    <p>One shared record for every complaint, so progress and accountability stay in plain sight.</p>
                    <button type="button" onClick={() => setShowContactModal(true)}>
                      Connect with Us
                    </button>
                  </section>
                </>
              )}
            </div>
          )}

          {(activeView === 'board' || activeView === 'desk') && (
            <div className="cf-view">
              <p className="lede">
                Browse active, in-review, and resolved complaints across{' '}
                {localityScope === 'All' ? 'all covered localities' : localityScope}.
              </p>
              <div className="box pad" style={{ display: 'grid', gap: '12px' }}>
                <div className="tools" style={{ padding: 0, borderBottom: 0 }}>
                  <div className="search">
                    <DashIcon name="search" />
                    <input
                      type="search"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="Search Complaint ID, title, category, or street…"
                    />
                  </div>
                  <select value={localityScope} onChange={(e) => setLocalityScope(e.target.value)}>
                    <option value="All">All Localities</option>
                    {LOCALITIES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn small" onClick={findMyLocality}>
                    <DashIcon name="pin" /> Find my locality
                  </button>
                  {role === 'authority' && (user.serviceArea || []).length >= 3 && (
                    <button type="button" className="btn small" aria-pressed={areaOnly} onClick={() => setAreaOnly((v) => !v)}>
                      {areaOnly ? 'Showing my demarcated area' : 'Limit to my demarcated area'}
                    </button>
                  )}
                  <div className="seg wrap">
                    {['all', 'active', 'pending', 'rejected', 'review', 'closed'].map((f) => (
                      <button key={f} type="button" aria-pressed={deskFilter === f} onClick={() => setDeskFilter(f)}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="feed">
                {filterList(activeView === 'desk' ? deskComplaints : scopedComplaints, deskFilter, searchQ, sortBy).map(
                  renderComplaintCard
                )}
              </div>
              {complaints.length < totalAvailable && (
                <button type="button" className="btn small" onClick={() => setPageCount((n) => n + 1)}>
                  Load older complaints ({totalAvailable - complaints.length} more)
                </button>
              )}
            </div>
          )}

          {activeView === 'escalations' && (
            <div className="cf-view">
              <div className="tnote">
                <DashIcon name="alert" />
                <p>
                  <strong>Escalation Box:</strong> Complaints whose official resolution timer expired or whose fix was rejected by the complainant. Verified Volunteers, NGOs, Brands, and Authorities can submit photo-verified fixes here.
                </p>
              </div>
              <div className="box pad">
                <div className="tools" style={{ padding: 0, borderBottom: 0 }}>
                  <div className="search">
                    <DashIcon name="search" />
                    <input
                      type="search"
                      value={escSearchQ}
                      onChange={(e) => setEscSearchQ(e.target.value)}
                      placeholder="Search escalated complaints…"
                    />
                  </div>
                  <div className="seg wrap">
                    {['all', 'pending', 'rejected', 'urgent'].map((f) => (
                      <button key={f} type="button" aria-pressed={escFilter === f} onClick={() => setEscFilter(f)}>
                        {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="feed">
                {filterList(escalatedComplaints, escFilter, escSearchQ).length === 0 ? (
                  <div className="empty-state">No escalated complaints match your filter.</div>
                ) : (
                  filterList(escalatedComplaints, escFilter, escSearchQ).map(renderComplaintCard)
                )}
              </div>
            </div>
          )}

          {(activeView === 'my' || activeView === 'resolutions') && (
            <div className="cf-view">
              <section className="box pad">
                <div className="activity-summary-head">
                  <div>
                    <h2>{role === 'citizen' ? 'Complaint Activity Dashboard' : 'My Resolutions Dashboard'}</h2>
                    <p className="hint">Click any metric tile below to filter your list.</p>
                  </div>
                  <button type="button" className="activity-total" onClick={() => setMyFilter('all')}>
                    <b>{myComplaints.length}</b>
                    <small>Total</small>
                  </button>
                </div>
                <div className="activity-summary-grid">
                  {[
                    ['active', 'Active'],
                    ['pending', 'Pending'],
                    ['rejected', 'Rejected'],
                    ['urgent', 'Urgent'],
                    ['review', 'In Review'],
                    ['closed', 'Resolved'],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className="act-metric"
                      aria-pressed={myFilter === key}
                      onClick={() => setMyFilter(key)}
                    >
                      <b>{filterList(myComplaints, key, '').length}</b>
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                    <span className="hint">Overall Resolution Rate</span>
                    <strong>
                      {myComplaints.length
                        ? Math.round(
                            (filterList(myComplaints, 'closed', '').length / myComplaints.length) * 100
                          )
                        : 0}
                      %
                    </strong>
                  </div>
                  <span className="progress-track">
                    <i
                      style={{
                        width: `${
                          myComplaints.length
                            ? Math.round(
                                (filterList(myComplaints, 'closed', '').length / myComplaints.length) * 100
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </span>
                </div>
              </section>

              <div className="tools" style={{ padding: 0, borderBottom: 0 }}>
                <div className="search">
                  <DashIcon name="search" />
                  <input
                    type="search"
                    value={mySearchQ}
                    onChange={(e) => setMySearchQ(e.target.value)}
                    placeholder="Search by complaint ID, title, or locality…"
                  />
                </div>
                {myFilter !== 'all' && (
                  <button type="button" className="btn small" onClick={() => setMyFilter('all')}>
                    Reset filter
                  </button>
                )}
              </div>

              <div className="feed">
                {filterList(myComplaints, myFilter, mySearchQ).length === 0 ? (
                  <div className="empty-state">No complaints in this view yet.</div>
                ) : (
                  filterList(myComplaints, myFilter, mySearchQ).map(renderComplaintCard)
                )}
              </div>
            </div>
          )}

          {activeView === 'bookmarks' && (
            <div className="cf-view">
              <p className="lede">Complaints you bookmarked for quick tracking.</p>
              <div className="seg wrap">
                {[
                  ['all', `All (${bookmarkedComplaints.length})`],
                  ['esc', `Escalated (${bookmarkedComplaints.filter((c) => c.isEscalated).length})`],
                  ['closed', `Resolved (${bookmarkedComplaints.filter((c) => c.status === 'verified').length})`],
                ].map(([k, lbl]) => (
                  <button key={k} type="button" aria-pressed={bmFilter === k} onClick={() => setBmFilter(k)}>
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="feed">
                {bookmarkedComplaints
                  .filter((c) =>
                    bmFilter === 'all' ? true : bmFilter === 'esc' ? c.isEscalated : c.status === 'verified'
                  )
                  .map(renderComplaintCard)}
                {bookmarkedComplaints.length === 0 && (
                  <div className="empty-state">
                    <strong>No bookmarks saved yet.</strong>
                    <span className="hint">Tap the bookmark icon on any complaint card to pin it here.</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeView === 'broadcast' && (
            <div className="cf-view">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <p className="lede">
                  Official alerts, outage notices, and civic updates from registered departments.
                </p>
                {role === 'authority' && (
                  <button type="button" className="btn primary" disabled={!approved} onClick={() => openComposer()}>
                    <DashIcon name="plus" /> Post Broadcast
                  </button>
                )}
              </div>
              <div className="seg wrap">
                {['all', 'alert', 'outage', 'update', 'notice', 'event'].map((f) => (
                  <button key={f} type="button" aria-pressed={bcFilter === f} onClick={() => setBcFilter(f)}>
                    {f.charAt(0).toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
              <div className="msgs">
                {filteredBroadcasts.length === 0 ? (
                  <div className="empty-state">No broadcasts for this filter.</div>
                ) : (
                  filteredBroadcasts.map(renderBroadcastItem)
                )}
              </div>
            </div>
          )}

          {activeView === 'notifications' && (
            <div className="cf-view">
              <section className="box pad" style={{ display: 'grid', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h2>Recent notifications</h2>
                    <span className="hint">
                      {unreadNotifCount > 0 ? `${unreadNotifCount} unread of ${notifications.length}` : 'All caught up'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn small"
                    disabled={unreadNotifCount === 0}
                    onClick={markAllNotifsRead}
                  >
                    <DashIcon name="check" /> Mark all as read
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <div className="empty-state">You’re all caught up.</div>
                ) : (
                  notifications.map((n) => {
                    const isRead = readNotifs.has(n.key);
                    return (
                      <div
                        key={n.key}
                        className={`notify-item ${isRead ? 'read' : 'unread'}`}
                        onClick={() => {
                          markNotifRead(n.key);
                          setActiveComplaintId(n.complaintId);
                        }}
                      >
                        <span className="ni">
                          <DashIcon name={n.icon} />
                        </span>
                        <div>
                          <strong>{n.title}</strong>
                          <p>{n.text}</p>
                          <span className="hint">{formatExactTime(n.time)}</span>
                        </div>
                        <span className={`badge ${isRead ? 'b-neutral' : 'b-pend'}`}>
                          {isRead ? 'Viewed' : 'New'}
                        </span>
                      </div>
                    );
                  })
                )}
              </section>
            </div>
          )}

          {activeView === 'stats' && (
            <div className="cf-view">
              <div className="stats-hero-strip">
                <div>
                  <h2>
                    {role === 'volunteer'
                      ? `${displayName} · Impact Statistics`
                      : `${localityScope === 'All' ? 'City-wide' : localityScope} · Civic Performance`}
                  </h2>
                  <p>Real-time grievance resolution metrics and accountability tracking.</p>
                </div>
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <button type="button" className="btn line-l small" onClick={() => window.print()}>
                    Print
                  </button>
                  <button
                    type="button"
                    className="btn line-l small"
                    onClick={() => downloadCsvReport(`cityfix-${role}-statistics.csv`, statSource, displayName)}
                  >
                    Export CSV
                  </button>
                </div>
              </div>

              {role === 'volunteer' && (
                <div className="seg wrap">
                  {[
                    ['summary', 'Summary'],
                    ['charts', 'Charts'],
                    ['records', 'Records'],
                  ].map(([k, lbl]) => (
                    <button key={k} type="button" aria-pressed={statTab === k} onClick={() => setStatTab(k)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              )}

              {(role !== 'volunteer' || statTab === 'summary') && (
                <div className="s-top">
                  <section className="rate-card">
                    <h2>Resolution Rate</h2>
                    <div
                      className="donut"
                      style={{
                        background: `conic-gradient(#F2A77A ${resolutionPct}%, rgba(255,255,255,0.16) 0)`,
                      }}
                    >
                      <div>
                        <b>{resolutionPct}%</b>
                        <span>resolved</span>
                      </div>
                    </div>
                    <p>
                      {resolvedCount} of {totalCount} complaints resolved
                    </p>
                  </section>

                  <div className="stats-kpis">
                    <div className="stat-card">
                      <span className="s-ic">
                        <DashIcon name="clip" />
                      </span>
                      <div>
                        <b>{totalCount}</b>
                        <span>Total Complaints</span>
                      </div>
                    </div>
                    <div className="stat-card">
                      <span className="s-ic o">
                        <DashIcon name="clock" />
                      </span>
                      <div>
                        <b>{activeCount}</b>
                        <span>Active (In SLA)</span>
                      </div>
                    </div>
                    <div className="stat-card">
                      <span className="s-ic o">
                        <DashIcon name="alert" />
                      </span>
                      <div>
                        <b>{pendingEscCount}</b>
                        <span>Escalated</span>
                      </div>
                    </div>
                    <div className="stat-card">
                      <span className="s-ic">
                        <DashIcon name="shield" />
                      </span>
                      <div>
                        <b>{reviewCount}</b>
                        <span>In 24h Citizen Review</span>
                      </div>
                    </div>
                    <div className="stat-card">
                      <span className="s-ic">
                        <DashIcon name="check" />
                      </span>
                      <div>
                        <b>{resolvedCount}</b>
                        <span>Verified &amp; Closed</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {(role !== 'volunteer' || statTab === 'charts') && (
                <div className="two">
                  <section className="box pad">
                    <h2>Issues by Category</h2>
                    <p className="hint" style={{ marginBottom: '14px' }}>
                      Most reported civic categories first
                    </p>
                    {categoryCounts.length === 0 ? (
                      <p className="hint">No complaints recorded yet.</p>
                    ) : (
                      categoryCounts.map(([cat, cnt]) => (
                        <div className="catrow" key={cat}>
                          <span>{cat}</span>
                          <span className="bar">
                            <i style={{ width: `${(cnt / (categoryCounts[0][1] || 1)) * 100}%` }} />
                          </span>
                          <strong>{cnt}</strong>
                        </div>
                      ))
                    )}
                  </section>

                  <section className="box pad">
                    <h2>Locality Leaderboard</h2>
                    <p className="hint" style={{ marginBottom: '14px' }}>
                      Ranked by citizen-verified resolutions
                    </p>
                    {leaderboard.map((row, idx) => (
                      <div className="catrow" key={row.locality}>
                        <span>
                          #{idx + 1} {row.locality}
                        </span>
                        <span className="bar">
                          <i
                            style={{
                              width: `${(row.resolvedCount / (leaderboard[0]?.resolvedCount || 1)) * 100}%`,
                              background: idx === 0 ? 'var(--green)' : 'var(--brass)',
                            }}
                          />
                        </span>
                        <strong>{row.resolvedCount}</strong>
                      </div>
                    ))}
                  </section>
                </div>
              )}

              {(role !== 'volunteer' || statTab === 'charts') && <DailyTrend complaints={statSource} />}

              {role === 'volunteer' && statTab === 'records' && (
                <section className="box pad">
                  <h2 style={{ marginBottom: '12px' }}>Your Complaint Record</h2>
                  <div className="feed">
                    {myComplaints.length === 0 ? (
                      <div className="empty-state">No records yet.</div>
                    ) : (
                      myComplaints.map(renderComplaintCard)
                    )}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeView === 'authorities' && (
            <div className="cf-view">
              <p className="lede">
                Registered municipal authorities that handle civic complaints and publish verified broadcasts.
              </p>
              <div className="agrid">
                {AUTHORITIES.map((dept) => {
                  const isYou = role === 'authority' && user.authorityDepartment === dept;
                  return (
                    <article key={dept} className={`box acard ${isYou ? 'you' : ''}`}>
                      <span className="av-btn dept">{getInitials(dept)}</span>
                      {isYou && (
                        <span className="badge b-ok" style={{ position: 'absolute', right: 14, top: 14 }}>
                          <DashIcon name="shield" /> You
                        </span>
                      )}
                      <h3>{dept}</h3>
                      <span className="hint">
                        <DashIcon name="lock" /> Registered authority · locked
                      </span>
                      {(() => {
                        const d = departments.find((row) => row._id === dept);
                        return (
                          <span className="hint">
                            {d
                              ? `${d.total} routed · ${d.resolved} resolved · ${d.escalated} escalated${d.rating ? ` · ★ ${d.rating.toFixed(1)}` : ''}`
                              : 'No complaints routed yet'}
                          </span>
                        );
                      })()}
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {activeView === 'badges' && (
            <div className="cf-view">
              <section className="stats-hero-strip">
                <div>
                  <h2>Badges &amp; Community Standing</h2>
                  <p>Earn verified civic badges as citizens confirm your resolutions.</p>
                </div>
                <span className="badge b-brass">{resolvedCount} Verified Fixes</span>
              </section>
              <div className="two">
                <section className="box pad">
                  <h3 style={{ marginBottom: '12px' }}>Civic Badges</h3>
                  <div className="medals">
                    {[
                      ['First Responder', 'Take up an escalated case', myComplaints.length >= 1],
                      ['Verified Partner', 'Approved community account', Boolean(user.isVerifiedPartner)],
                      ['Clean Sweep', 'Complete 3 sanitation/drain fixes', resolvedCount >= 3],
                      ['City Guardian', 'Complete 10 verified resolutions', resolvedCount >= 10],
                    ].map(([title, sub, earned]) => (
                      <div key={title} className={`medal ${earned ? '' : 'lock'}`}>
                        <div className="disc">
                          <DashIcon name={earned ? 'shield' : 'lock'} />
                        </div>
                        <strong>{title}</strong>
                        <span className="hint">{sub}</span>
                        <span className={`badge ${earned ? 'b-ok' : 'b-neutral'}`}>
                          {earned ? 'Earned' : 'Locked'}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
                <section className="box pad">
                  <h3 style={{ marginBottom: '12px' }}>Locality Resolution Leaderboard</h3>
                  {leaderboard.map((row, idx) => (
                    <div className="catrow" key={row.locality}>
                      <span>
                        #{idx + 1} {row.locality}
                      </span>
                      <span className="bar">
                        <i
                          style={{
                            width: `${(row.resolvedCount / (leaderboard[0]?.resolvedCount || 1)) * 100}%`,
                          }}
                        />
                      </span>
                      <strong>{row.resolvedCount}</strong>
                    </div>
                  ))}
                </section>
              </div>
              <TopResolvers resolvers={resolvers} userId={user.id} />
            </div>
          )}

          {activeView === 'ratings' && (
            <div className="cf-view">
              <p className="lede">Citizen ratings received on your verified resolutions.</p>
              <RatingBreakdown complaints={myComplaints} />
              <section className="box pad">
                <h2 style={{ marginBottom: '10px' }}>Recent Citizen Reviews</h2>
                <div className="feed">
                  {myComplaints.filter((c) => c.rating?.stars).length === 0 ? (
                    <div className="empty-state">No citizen ratings yet.</div>
                  ) : (
                    myComplaints
                      .filter((c) => c.rating?.stars)
                      .map((c) => (
                        <div key={c._id} className="box pad" style={{ background: 'var(--ivory)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                            <strong>{c.title}</strong>
                            <span style={{ color: 'var(--brass)', fontWeight: 700 }}>
                              {'★'.repeat(c.rating.stars)}
                            </span>
                          </div>
                          <p className="hint" style={{ marginTop: '4px' }}>
                            {c.rating?.comment || 'Citizen verified and accepted the submitted resolution.'}
                          </p>
                        </div>
                      ))
                  )}
                </div>
              </section>
            </div>
          )}

          {activeView === 'profile' && (
            <div className="cf-view">
              <div className="two">
                <section className="box pad" style={{ display: 'grid', gap: '14px' }}>
                  <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                    <span className="avatar" style={{ width: 52, height: 52, fontSize: 20 }}>
                      {getInitials(displayName)}
                    </span>
                    <div>
                      <h3>{displayName}</h3>
                      <span className="badge b-ok">
                        <DashIcon name="shield" /> {approved ? 'Verified' : 'Unapproved'} {role}
                      </span>
                    </div>
                  </div>
                  <dl className="prof-details">
                    <div>
                      <dt>Username</dt>
                      <dd>{user.username}</dd>
                    </div>
                    <div>
                      <dt>Email</dt>
                      <dd>{user.email}</dd>
                    </div>
                    <div>
                      <dt>Phone</dt>
                      <dd>{user.phone}</dd>
                    </div>
                    <div>
                      <dt>Primary Locality</dt>
                      <dd>{user.primaryLocality}</dd>
                    </div>
                    {role === 'volunteer' && (
                      <div>
                        <dt>Partner type</dt>
                        <dd>{user.volunteerType || 'Volunteer'}</dd>
                      </div>
                    )}
                    {user.authorityDepartment && (
                      <div>
                        <dt>Department</dt>
                        <dd>{user.authorityDepartment}</dd>
                      </div>
                    )}
                    {user.badgeId && (
                      <div>
                        <dt>Badge ID</dt>
                        <dd>{user.badgeId}</dd>
                      </div>
                    )}
                  </dl>
                </section>

                <section className="box pad" style={{ display: 'grid', gap: '14px', alignContent: 'start' }}>
                  <h3>Locality &amp; Dashboard Preferences</h3>
                  <p className="hint">
                    Primary Locality: <strong>{user.primaryLocality}</strong> (
                    {(user.maxLocalityChanges || 2) - (user.localityChangesUsed || 0)} changes remaining)
                  </p>
                  {(user.localityChangesUsed || 0) < (user.maxLocalityChanges || 2) && (
                    <form onSubmit={handleLocalityUpdate} style={{ display: 'flex', gap: '8px' }}>
                      <select
                        value={newLocVal}
                        onChange={(e) => setNewLocVal(e.target.value)}
                        style={{ flex: 1, padding: '8px 12px', borderRadius: '999px', border: '1px solid var(--line)' }}
                      >
                        <option value="">Select new primary locality…</option>
                        {LOCALITIES.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <button type="submit" className="btn small primary">
                        Update
                      </button>
                    </form>
                  )}
                  {[
                    ['compactCards', 'Compact complaint cards', 'Off gives roomier cards'],
                    ...(role === 'authority'
                      ? [['escalationAlerts', 'Auto-escalation alerts', 'Pop-up when a complaint moves to the Escalation Box']]
                      : []),
                    ['notifyEscalation', 'Escalation notifications', 'Escalated and forwarded complaints'],
                    ['notifyResolution', 'Resolution notifications', 'Submitted and verified fixes'],
                    ['notifyMention', 'Thread notifications', 'New replies on your complaints'],
                  ].map(([key, label, help]) => (
                    <label key={key} className="pref-row">
                      <span>
                        <strong>{label}</strong>
                        <br />
                        <span className="hint">{help}</span>
                      </span>
                      <input type="checkbox" checked={prefs[key] !== false} onChange={(e) => savePreference(key, e.target.checked)} />
                    </label>
                  ))}
                  {role === 'authority' && (
                    <button type="button" className="btn small" style={{ justifySelf: 'start' }} onClick={() => setShowAreaModal(true)}>
                      <DashIcon name="map" /> View or change area on map
                    </button>
                  )}
                  <PhoneForm key={user.phone} phone={user.phone} onSave={savePhone} />
                  <PasswordForm onChange={changePassword} onToast={showToast} />
                  {canInstall && (
                    <button type="button" className="btn small" style={{ justifySelf: 'start' }} onClick={onInstallApp}>
                      Install City Fix app
                    </button>
                  )}
                </section>
              </div>
            </div>
          )}

          {activeView === 'help' && (
            <div className="cf-view">
              <div className="two">
                <section className="box pad" style={{ display: 'grid', gap: '12px', alignContent: 'start' }}>
                  <h3>Report a portal issue</h3>
                  <p className="hint">
                    Trouble logging in, uploading a photo, or loading a page? Report it to team localhost:005.
                  </p>
                  <button type="button" className="btn small" style={{ justifySelf: 'start' }} onClick={onOpenReportIssue}>
                    Report a portal issue
                  </button>
                </section>
                <section className="box pad" style={{ display: 'grid', gap: '12px', alignContent: 'start' }}>
                  <h3>Need to report a civic issue?</h3>
                  <p className="hint">
                    Roads, water, garbage, drains, and streetlight issues go through Register Complaint so they auto-route to the right department.
                  </p>
                  {role === 'citizen' && (
                    <button type="button" className="btn small primary" style={{ justifySelf: 'start' }} onClick={() => setShowNewComplaint(true)}>
                      Register Complaint
                    </button>
                  )}
                </section>
              </div>
              <h2 style={{ fontSize: '21px' }}>Common questions</h2>
              <div className="faq">
                {FAQ_ITEMS.map(([q, a]) => (
                  <details key={q}>
                    <summary>{q}</summary>
                    <p>{a}</p>
                  </details>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      <NewComplaintModal
        open={showNewComplaint}
        onClose={() => setShowNewComplaint(false)}
        defaultLocality={user.primaryLocality}
        onQueued={() => showToast('Saved on this device. It will be sent when you are online.')}
        onCreated={(nc) => {
          setComplaints((prev) => [nc, ...prev]);
          showToast('Complaint registered and routed.');
        }}
        onJoinSimilar={openComplaint}
      />

      <ComplaintDetailModal
        key={activeComplaintId || "none"}
        complaint={activeComplaint}
        user={user}
        nowMs={nowMs}
        onClose={() => setActiveComplaintId(null)}
        onUpdated={handleComplaintUpdated}
        onToast={showToast}
      />

      {activeBroadcast && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setActiveBroadcast(null)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>{activeBroadcast.title}</h2>
              <button type="button" className="x-btn" onClick={() => setActiveBroadcast(null)}>
                ×
              </button>
            </div>
            <div className="pm-b">
              <div className="info-grid">
                <div>
                  <small>Department</small>
                  <strong>{activeBroadcast.department}</strong>
                </div>
                <div>
                  <small>Locality</small>
                  <strong>{activeBroadcast.locality}</strong>
                </div>
                <div>
                  <small>Category</small>
                  <strong>{activeBroadcast.type}</strong>
                </div>
                <div>
                  <small>Posted on</small>
                  <strong>{formatExactTime(activeBroadcast.createdAt)}</strong>
                </div>
              </div>
              <p style={{ fontSize: '16px', whiteSpace: 'pre-line' }}>{activeBroadcast.message}</p>
              {role === 'authority' && approved && activeBroadcast.department === user.authorityDepartment && (
                <div className="bc-acts">
                  <button type="button" className="btn small" onClick={() => openComposer(activeBroadcast)}>Edit broadcast</button>
                  <button type="button" className="btn small reject" onClick={() => deleteBroadcast(activeBroadcast)}>Delete</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showBroadcastComposer && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setShowBroadcastComposer(false)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>{editingBroadcast ? 'Edit broadcast' : 'Publish Official Broadcast'}</h2>
              <button type="button" className="x-btn" onClick={() => setShowBroadcastComposer(false)}>
                ×
              </button>
            </div>
            <form className="pm-b" onSubmit={handlePublishBroadcast}>
              <div className="work-box" style={{ border: 0, padding: 0 }}>
                <label>Category</label>
                <select value={bcType} onChange={(e) => setBcType(e.target.value)}>
                  <option value="Alert">Alert</option>
                  <option value="Outage">Outage</option>
                  <option value="Notice">Notice</option>
                  <option value="Event">Event</option>
                  <option value="Update">Update</option>
                </select>
                <label>Target Locality</label>
                <select value={bcLocality} onChange={(e) => setBcLocality(e.target.value)}>
                  {LOCALITIES.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
                <label>Headline</label>
                <input
                  type="text"
                  value={bcTitle}
                  onChange={(e) => setBcTitle(e.target.value)}
                  placeholder="e.g. Scheduled water supply maintenance"
                />
                <label>Details</label>
                <textarea
                  rows={4}
                  value={bcMessage}
                  onChange={(e) => setBcMessage(e.target.value)}
                  placeholder="Write clear details for residents..."
                />
                <label>
                  <input type="checkbox" checked={bcPinned} onChange={(e) => setBcPinned(e.target.checked)} /> Pin to the top of the channel
                </label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn small" onClick={() => setShowBroadcastComposer(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn small primary">
                  {editingBroadcast ? 'Save changes' : 'Publish Broadcast'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAreaModal && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setShowAreaModal(false)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>Demarcate Service Area</h2>
              <button type="button" className="x-btn" onClick={() => setShowAreaModal(false)}>
                ×
              </button>
            </div>
            <div className="pm-b">
              <p className="hint">
                Select a locality to focus your Locality Complaint Desk, Escalation Box, and Area Statistics, or view all covered localities.
              </p>
              <div className="seg wrap">
                <button
                  type="button"
                  aria-pressed={localityScope === 'All'}
                  onClick={() => {
                    setLocalityScope('All');
                    setShowAreaModal(false);
                    showToast('Showing all localities.');
                  }}
                >
                  All Localities ({complaints.length})
                </button>
                {LOCALITIES.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    aria-pressed={localityScope === loc}
                    onClick={() => {
                      setLocalityScope(loc);
                      setShowAreaModal(false);
                      showToast(`Area set to ${loc}.`);
                    }}
                  >
                    {loc}
                  </button>
                ))}
              </div>
              {role === 'authority' && approved && (
                <>
                  <div className="ssh">Demarcate on map</div>
                  <ServiceAreaMap initial={user.serviceArea || []} onSave={saveServiceArea} busy={busyArea} />
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showContactModal && (
        <div className="scrim" onClick={(e) => e.target === e.currentTarget && setShowContactModal(false)}>
          <div className="cf-modal" role="dialog" aria-modal="true">
            <div className="pm-h">
              <h2>Connect with City Fix</h2>
              <button type="button" className="x-btn" onClick={() => setShowContactModal(false)}>
                ×
              </button>
            </div>
            <div className="pm-b">
              <a
                className="btn"
                href="https://www.instagram.com/city__fix/"
                target="_blank"
                rel="noopener noreferrer"
                style={{ justifyContent: 'flex-start' }}
              >
                <DashIcon name="insta" /> Instagram · @city__fix
              </a>
              <a
                className="btn"
                href="https://x.com/city__fix"
                target="_blank"
                rel="noopener noreferrer"
                style={{ justifyContent: 'flex-start' }}
              >
                <DashIcon name="x" /> X (Twitter) · @city__fix
              </a>
            </div>
          </div>
        </div>
      )}

      {toastMsg && <div className="toast">{toastMsg}</div>}
    </div>
  );
}
