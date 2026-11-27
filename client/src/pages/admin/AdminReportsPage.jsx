import React from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { PortalReportsView } from '../../components/dashboard/AdminPanel';

const STATUSES = ['all', 'open', 'triaged', 'resolved'];

export default function AdminReportsPage() {
  const { showToast, refreshOverview } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const status = STATUSES.includes(params.get('status')) ? params.get('status') : 'all';

  return (
    <PortalReportsView
      status={status}
      onStatusChange={(next) => setParams({ status: next }, { replace: true })}
      onChanged={refreshOverview}
      onToast={showToast}
    />
  );
}
