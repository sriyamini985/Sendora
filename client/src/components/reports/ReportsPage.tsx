import React, { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Info,
  RotateCcw,
  Search,
} from 'lucide-react';
import { apiDownload, apiRequest } from '../../api/client';
import type { Campaign, DeliveryReportItem } from '../../types';
import { DeliveryStatusBadge, StatusBadge } from '../common/StatusBadge';

interface ReportsPageProps {
  initialCampaignId?: string | null;
}

export const ReportsPage: React.FC<ReportsPageProps> = ({ initialCampaignId }) => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(initialCampaignId ?? '');
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [items, setItems] = useState<DeliveryReportItem[]>([]);
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    void (async () => {
      const res = await apiRequest<{ campaigns: Campaign[] }>('/campaigns');
      setCampaigns(res.campaigns);
      if (initialCampaignId) {
        setSelectedCampaignId(initialCampaignId);
      } else if (res.campaigns.length > 0 && !selectedCampaignId) {
        setSelectedCampaignId(res.campaigns[0].id);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCampaignId]);

  const loadReport = useCallback(async () => {
    if (!selectedCampaignId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '50' });
      if (statusFilter !== 'All') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{
        campaign: Campaign;
        items: DeliveryReportItem[];
        totalPages?: number;
      }>(`/reports/campaigns/${selectedCampaignId}?${params.toString()}`);
      setCampaign(res.campaign);
      setItems(res.items);
      setTotalPages(res.totalPages ?? 1);
    } finally {
      setLoading(false);
    }
  }, [selectedCampaignId, statusFilter, search, page]);

  const handleMarkOutcome = async (
    deliveryId: string,
    outcome: 'delivery_confirmed' | 'bounced_or_rejected'
  ) => {
    setBusy(true);
    try {
      await apiRequest(`/reports/deliveries/${deliveryId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: outcome,
          errorMessage:
            outcome === 'bounced_or_rejected' ? 'Bounce/rejection recorded by administrator' : undefined,
        }),
      });
      await loadReport();
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleRetryFailed = async () => {
    if (!selectedCampaignId) return;
    setBusy(true);
    setMessage('');
    try {
      await apiRequest(`/campaigns/${selectedCampaignId}/retry-failed`, { method: 'POST' });
      setMessage('Failed recipients have been re-queued for sending via Gmail API.');
      await loadReport();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to retry failed recipients');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Honest Delivery Accuracy Notice */}
      <div className="bg-sky-50 border border-sky-200 rounded-2xl p-4 flex items-start gap-3 text-xs text-sky-900">
        <Info className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-bold">Delivery Status Accuracy Standard</div>
          <p className="leading-relaxed">
            <strong>Accepted by Gmail for sending</strong> indicates the Gmail API accepted the
            message and issued a Message ID. Gmail&apos;s send endpoint does not confirm final
            recipient inbox delivery. <strong>Delivery confirmed</strong> and{' '}
            <strong>Bounced or rejected</strong> are recorded only when verified delivery/bounce
            evidence is available.
          </p>
        </div>
      </div>

      {/* Campaign Selector & Export Actions */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-1">
            <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
              Select Campaign Report
            </label>
            <select
              value={selectedCampaignId}
              onChange={(e) => setSelectedCampaignId(e.target.value)}
              className="w-full lg:max-w-lg px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-medium text-[#0F294A]"
            >
              {campaigns.length === 0 && <option value="">No campaigns available</option>}
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status}) — {new Date(c.created_at).toLocaleDateString()}
                </option>
              ))}
            </select>
          </div>

          {campaign && (
            <div className="flex flex-wrap items-center gap-2">
              {campaign.failed_count > 0 && campaign.status !== 'Sending' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRetryFailed()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Failed ({campaign.failed_count})
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void apiDownload(
                    `/reports/campaigns/${campaign.id}/export?format=xlsx`,
                    `${campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-report.xlsx`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={() =>
                  void apiDownload(
                    `/reports/campaigns/${campaign.id}/export?format=csv`,
                    `${campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-report.csv`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV (.csv)
              </button>
            </div>
          )}
        </div>

        {message && (
          <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-800">
            {message}
          </div>
        )}

        {campaign && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <StatusBadge status={campaign.status} />
              <span>
                Total: <strong>{campaign.total_recipients}</strong>
              </span>
              <span className="text-teal-700">
                Accepted by Gmail: <strong>{campaign.sent_count}</strong>
              </span>
              <span className="text-rose-600">
                Failed: <strong>{campaign.failed_count}</strong>
              </span>
              <span className="text-amber-700">
                Pending: <strong>{campaign.pending_count}</strong>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search recipient..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-48"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              >
                <option value="All">All Statuses</option>
                <option value="accepted_by_gmail">Accepted by Gmail</option>
                <option value="delivery_confirmed">Delivery Confirmed</option>
                <option value="bounced_or_rejected">Bounced or Rejected</option>
                <option value="failed">Failed</option>
                <option value="pending">Pending</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Report Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading delivery report...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No delivery records found for the selected campaign and filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <th className="px-6 py-3">Recipient Name</th>
                  <th className="px-4 py-3">Email Address</th>
                  <th className="px-4 py-3">Sending Status</th>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Gmail Message ID</th>
                  <th className="px-4 py-3">Error Message</th>
                  <th className="px-6 py-3 text-right">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3 font-medium text-slate-900">
                      {row.recipient_name || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                      {row.recipient_email}
                    </td>
                    <td className="px-4 py-3">
                      <DeliveryStatusBadge status={row.status} label={row.status_label} />
                    </td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                      {row.sent_at
                        ? new Date(row.sent_at).toLocaleString()
                        : new Date(row.updated_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {row.gmail_message_id ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-rose-600 max-w-xs break-words">
                      {row.error_message ?? '—'}
                    </td>
                    <td className="px-6 py-3 text-right whitespace-nowrap space-x-1">
                      {row.status === 'accepted_by_gmail' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleMarkOutcome(row.id, 'delivery_confirmed')}
                            className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleMarkOutcome(row.id, 'bounced_or_rejected')}
                            className="px-2 py-1 rounded bg-orange-50 text-orange-700 hover:bg-orange-100 font-semibold"
                          >
                            Bounced
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
          >
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
};
