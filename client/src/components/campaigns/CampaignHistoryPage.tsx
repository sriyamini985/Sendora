import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { Campaign } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { ConfirmModal } from '../common/ConfirmModal';

interface CampaignHistoryPageProps {
  onNewCampaign: () => void;
  onOpenMonitor: (campaignId: string) => void;
  onOpenReport: (campaignId: string) => void;
}

const STATUS_OPTIONS = [
  'All',
  'Draft',
  'Scheduled',
  'Sending',
  'Paused',
  'Completed',
  'Failed',
  'Cancelled',
];

export const CampaignHistoryPage: React.FC<CampaignHistoryPageProps> = ({
  onNewCampaign,
  onOpenMonitor,
  onOpenReport,
}) => {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [status, setStatus] = useState('All');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<Campaign | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (status !== 'All') params.set('status', status);
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{ campaigns: Campaign[]; totalPages?: number }>(
        `/campaigns?${params.toString()}`
      );
      setCampaigns(res.campaigns);
      setTotalPages(res.totalPages ?? 1);
    } finally {
      setLoading(false);
    }
  }, [status, search, page]);

  useEffect(() => {
    void loadCampaigns();
  }, [loadCampaigns]);

  const handleDeleteCampaign = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      await apiRequest(`/campaigns/${deleteTarget.id}`, { method: 'DELETE' });
      setCampaigns((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete campaign');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search campaign name or subject..."
              className="pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs w-64 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-medium"
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                Status: {s}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCampaigns()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onNewCampaign}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            New Campaign
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading campaign history...</div>
        ) : campaigns.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No campaigns match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <th className="px-6 py-3">Campaign</th>
                  <th className="px-4 py-3">List</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Sent</th>
                  <th className="px-4 py-3">Failed</th>
                  <th className="px-4 py-3">Pending</th>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-6 py-3.5">
                      <div className="font-semibold text-[#0F294A] text-sm">{c.name}</div>
                      <div className="text-slate-500 truncate max-w-xs">{c.subject_snapshot}</div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600">{c.list_name ?? '—'}</td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="px-4 py-3.5 font-semibold">{c.total_recipients}</td>
                    <td className="px-4 py-3.5 font-semibold text-teal-700">{c.sent_count}</td>
                    <td className="px-4 py-3.5 font-semibold text-rose-600">{c.failed_count}</td>
                    <td className="px-4 py-3.5 font-semibold text-amber-700">{c.pending_count}</td>
                    <td className="px-4 py-3.5 text-slate-500 whitespace-nowrap">
                      {new Date(c.created_at).toLocaleString()}
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => onOpenMonitor(c.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#0F294A] font-semibold"
                      >
                        Monitor / Control
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenReport(c.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 font-semibold"
                      >
                        Report
                      </button>
                      {c.status !== 'Sending' && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          title="Delete Campaign"
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Campaign?"
        description={`Permanently delete "${deleteTarget?.name ?? ''}" and its delivery records?`}
        confirmLabel="Delete Campaign"
        danger
        busy={deleting}
        onConfirm={() => void handleDeleteCampaign()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
