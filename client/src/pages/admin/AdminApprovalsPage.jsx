import React from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { ApplicationsView } from '../../components/dashboard/AdminPanel';

const STATUSES = ['pending', 'approved', 'rejected'];

export default function AdminApprovalsPage() {
  const { showToast, refreshOverview } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const status = STATUSES.includes(params.get('status')) ? params.get('status') : 'pending';

  return (
    <ApplicationsView
      status={status}
      onStatusChange={(next) => setParams({ status: next }, { replace: true })}
      onChanged={refreshOverview}
      onToast={showToast}
    />
  );
}
