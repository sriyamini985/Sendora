import React from 'react';
import type { CampaignStatus } from '../../types';

const CAMPAIGN_STYLES: Record<CampaignStatus, string> = {
  Draft: 'bg-slate-100 text-slate-700 border-slate-200',
  Scheduled: 'bg-sky-50 text-sky-800 border-sky-200',
  Sending: 'bg-teal-50 text-teal-800 border-teal-200 animate-pulse',
  Paused: 'bg-amber-50 text-amber-800 border-amber-200',
  Completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Failed: 'bg-rose-50 text-rose-800 border-rose-200',
  Cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

export const StatusBadge: React.FC<{ status: CampaignStatus }> = ({ status }) => (
  <span
    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${CAMPAIGN_STYLES[status]}`}
  >
    {status}
  </span>
);

const DELIVERY_STYLES: Record<string, string> = {
  pending: 'bg-slate-100 text-slate-700 border-slate-200',
  sending: 'bg-sky-50 text-sky-700 border-sky-200',
  accepted_by_gmail: 'bg-teal-50 text-teal-800 border-teal-200',
  delivery_confirmed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  bounced_or_rejected: 'bg-orange-50 text-orange-800 border-orange-200',
  failed: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
};

export const DeliveryStatusBadge: React.FC<{ status: string; label: string }> = ({
  status,
  label,
}) => (
  <span
    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
      DELIVERY_STYLES[status] ?? 'bg-slate-100 text-slate-700 border-slate-200'
    }`}
  >
    {label}
  </span>
);
