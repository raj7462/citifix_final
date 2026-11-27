import { useCallback, useEffect, useState } from 'react';
import api, { errorText } from '../../services/api';

/** Figures behind the admin overview page and the sidebar counters. */
export default function useAdminOverview(enabled = true) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');

  const refresh = useCallback(() => {
    if (!enabled) return;
    api
      .get('/admin/overview')
      .then((res) => {
        setOverview(res.data);
        setError('');
      })
      .catch((err) => setError(errorText(err, 'Could not load the admin figures.')));
  }, [enabled]);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), 60000);
    return () => clearInterval(timer);
  }, [refresh]);

  const counts = {
    pending: overview?.applications.pending || 0,
    openReports: overview?.portalIssues.open || 0,
  };

  return { overview, counts, error, refresh };
}
