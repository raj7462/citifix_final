export const HOUR = 3600000;

export function getInitials(name = 'CF') {
  return String(name)
    .replace(/[()&/]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && w.toLowerCase() !== 'and')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || 'CF';
}

export function formatExactTime(value) {
  if (!value) return 'Date not recorded';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Date not recorded';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatClock(msLeft) {
  const sec = Math.floor(Math.max(0, msLeft) / 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(sec / 3600))}h ${p(Math.floor((sec % 3600) / 60))}m ${p(sec % 60)}s`;
}

export function formatComplaintCode(c) {
  if (!c) return 'CMP-0000';
  const locPrefix = String(c.locality || 'CF')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 3)
    .toUpperCase();
  const d = new Date(c.createdAt || Date.now());
  const ym = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const tail = String(c._id || '0000').slice(-4).toUpperCase();
  return `CMP-${locPrefix}-${ym}-${tail}`;
}

export function getUiState(c) {
  if (c.status === 'verified') return { key: 'closed', label: 'Resolved', badgeClass: 'b-ok' };
  if (c.status === 'fix_submitted') return { key: 'resolved', label: 'Citizen Review', badgeClass: 'b-prog' };
  if (c.forwardedToHigherAuthority) {
    return { key: 'urgent', label: 'Urgent Higher Authority', badgeClass: 'b-urgent' };
  }
  const haOverdue = c.higherAuthorityDeadline && new Date(c.higherAuthorityDeadline).getTime() <= Date.now();
  if (c.isEscalated && haOverdue) {
    return { key: 'urgent', label: 'Urgent Higher Authority', badgeClass: 'b-urgent' };
  }
  if (c.status === 'reopened' || c.status === 'rejected') {
    return { key: 'rejected', label: 'Rejected Resolution', badgeClass: 'b-bad' };
  }
  if (c.isEscalated) return { key: 'pending', label: 'Pending', badgeClass: 'b-pend' };
  if (c.status === 'accepted' || c.status === 'in_progress') {
    return { key: 'open', label: 'In Progress', badgeClass: 'b-prog' };
  }
  return { key: 'open', label: 'Open', badgeClass: 'b-open' };
}

export function getTimerInfo(c, nowMs) {
  const st = getUiState(c);
  if (st.key === 'closed') {
    return {
      tone: 'done',
      title: c.autoClosed ? 'Closed · review window ended' : 'Closed · accepted',
      detail: formatExactTime(c.verifiedAt || c.updatedAt),
      live: false,
    };
  }
  if (st.key === 'resolved') {
    const deadline = new Date(c.reviewDeadline || new Date(c.updatedAt).getTime() + 24 * HOUR).getTime();
    return {
      tone: 'run',
      label: 'Citizen review closes in · 24h limit',
      clockText: formatClock(deadline - nowMs),
      live: true,
    };
  }
  if (c.forwardedToHigherAuthority) {
    return {
      tone: 'overdue',
      title: c.emailDelivery === 'sent' ? 'Forwarded via Email · Higher Authority' : 'With Higher Authority',
      detail: `${c.forwardedToName || 'Higher Authority'} · ${formatExactTime(c.forwardedAt)}`,
      live: false,
    };
  }
  if (c.isEscalated) {
    const haDeadline = new Date(
      c.higherAuthorityDeadline ||
        new Date(c.escalatedAt || c.escalationDeadline || c.createdAt).getTime() + 72 * HOUR
    ).getTime();
    const left = haDeadline - nowMs;
    if (left <= 0) {
      return {
        tone: 'overdue',
        title: 'Urgent Higher Authority · Forwarding',
        detail: `Escalation window ended ${formatExactTime(haDeadline)}`,
        live: false,
      };
    }
    return {
      tone: 'run',
      label: 'Auto-forwards to Higher Authority in',
      clockText: formatClock(left),
      live: true,
    };
  }

  const deadline = new Date(c.escalationDeadline || new Date(c.createdAt).getTime() + 72 * HOUR).getTime();
  const left = deadline - nowMs;
  if (left <= 0) {
    return {
      tone: 'overdue',
      title: 'SLA Timer Expired · Moving to Escalation Box',
      detail: formatExactTime(deadline),
      live: false,
    };
  }
  return {
    tone: 'run',
    label: 'Resolve in · Primary SLA limit',
    clockText: formatClock(left),
    live: true,
  };
}

export function isCreatorOf(c, user) {
  if (!c || !user) return false;
  const uid = String(user.id || user._id || '');
  const cid = String(c.createdBy?._id || c.createdBy || '');
  return Boolean(uid && cid && uid === cid);
}

export function isParticipantOf(c, user) {
  if (!c || !user) return false;
  if (isCreatorOf(c, user)) return true;
  const uid = String(user.id || user._id || '');
  const supported = (c.supporters || []).some((s) => String(s?._id || s) === uid);
  const inThread = (c.thread || []).some((t) => String(t.author?._id || t.author || '') === uid);
  return supported || inThread;
}

export function buildNotifications(complaints, user) {
  const out = [];
  complaints.forEach((c) => {
    const code = formatComplaintCode(c);
    if (user.role === 'citizen' && !isParticipantOf(c, user)) return;

    if (c.forwardedToHigherAuthority) {
      out.push({
        key: `${c._id}-forwarded-ha`,
        complaintId: c._id,
        cat: 'escalation',
        icon: 'mega',
        title: `Forwarded to Higher Authority · ${code}`,
        text: `${c.title} was escalated to ${c.forwardedToName || 'the higher authority'} after it was not resolved in time.`,
        time: c.forwardedAt || c.updatedAt,
      });
    }
    if (c.status === 'fix_submitted') {
      out.push({
        key: `${c._id}-review`,
        complaintId: c._id,
        cat: 'resolution',
        icon: 'check',
        title: isCreatorOf(c, user)
          ? `Review required · ${code}`
          : `Resolution submitted · ${code}`,
        text: `${c.title}. Submitted by ${c.resolvedByName || c.routedDepartment}.`,
        time: c.updatedAt,
      });
    }
    if (c.isEscalated && c.status !== 'verified') {
      out.push({
        key: `${c._id}-esc`,
        complaintId: c._id,
        cat: 'escalation',
        icon: 'alert',
        title: `Escalated to High Priority · ${code}`,
        text: `${c.title} (${c.locality}) is open in the Escalation Box.`,
        time: c.escalatedAt || c.updatedAt,
      });
    }
    if (c.status === 'verified') {
      out.push({
        key: `${c._id}-verified`,
        complaintId: c._id,
        cat: 'resolution',
        icon: 'check',
        title: `Verified & Closed · ${code}`,
        text: `${c.title} was confirmed fixed.`,
        time: c.verifiedAt || c.updatedAt,
      });
    }
    const lastEntry = c.thread?.[c.thread.length - 1];
    if (lastEntry && lastEntry.authorRole !== 'system' && String(lastEntry.author || '') !== String(user.id)) {
      out.push({
        key: `${c._id}-thread-${c.thread.length}`,
        complaintId: c._id,
        cat: 'mention',
        icon: 'people',
        title: `Thread update · ${code}`,
        text: `${lastEntry.authorName}: ${lastEntry.message}`,
        time: lastEntry.createdAt || c.updatedAt,
      });
    }
  });
  const prefs = user.preferences || {};
  const wanted = { escalation: prefs.notifyEscalation, resolution: prefs.notifyResolution, mention: prefs.notifyMention };
  return out
    .filter((n) => wanted[n.cat] !== false)
    .sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
}

export function downloadCsvReport(filename, complaints, title) {
  // Prefix formula characters so spreadsheet apps treat user text as text.
  const cell = (v) => {
    let text = String(v == null ? '' : v);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [
    ['City Fix Report', title],
    ['Exported', formatExactTime(new Date())],
    [],
    [
      'Complaint ID',
      'Title',
      'Category',
      'Locality',
      'Department',
      'Status',
      'Escalated',
      'Forwarded to Higher Authority',
      'Higher Authority Email',
      'Supporters',
      'Resolved By',
      'Registered',
    ],
    ...complaints.map((c) => [
      formatComplaintCode(c),
      c.title,
      c.category,
      c.locality,
      c.routedDepartment,
      getUiState(c).label,
      c.isEscalated ? 'Yes' : 'No',
      c.forwardedToHigherAuthority ? `Yes (${formatExactTime(c.forwardedAt)})` : 'No',
      c.forwardedToEmail || '',
      c.supporters?.length || 1,
      c.resolvedByName || '',
      formatExactTime(c.createdAt),
    ]),
  ];
  const csv = rows.map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function insidePolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.lat > point.lat !== b.lat > point.lat &&
        point.lng < ((b.lng - a.lng) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lng) {
      inside = !inside;
    }
  }
  return inside;
}

/** Complaint counts for each of the last `days` days, oldest first. */
export function dailyCounts(complaints, days = 14) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const rows = Array.from({ length: days }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return { key: d.toDateString(), label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }), count: 0 };
  });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  complaints.forEach((c) => {
    const row = byKey.get(new Date(c.createdAt).toDateString());
    if (row) row.count += 1;
  });
  return rows;
}
