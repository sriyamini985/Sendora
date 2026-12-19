import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, ShieldBan, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { SuppressedEmailItem } from '../../types';

export const SuppressionPage: React.FC = () => {
  const [items, setItems] = useState<SuppressedEmailItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [reason, setReason] = useState<'manual' | 'unsubscribed' | 'bounced' | 'complaint'>('manual');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadSuppression = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '25' });
      if (search.trim()) params.set('search', search.trim());
      const res = await apiRequest<{
        items: SuppressedEmailItem[];
        total: number;
        totalPages: number;
      }>(`/compliance/suppression?${params.toString()}`);
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    void loadSuppression();
  }, [loadSuppression]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    setBusy(true);
    setFeedback('');
    try {
      await apiRequest('/compliance/suppression', {
        method: 'POST',
        body: JSON.stringify({ email: emailInput.trim(), reason }),
      });
      setEmailInput('');
      setFeedback('Address added to suppression list and future campaigns will skip it.');
      await loadSuppression();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to suppress address');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/compliance/suppression/${id}`, { method: 'DELETE' });
      await loadSuppression();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-sky-50 border border-sky-200 rounded-2xl p-4 text-xs text-sky-900 flex items-start gap-3">
        <ShieldBan className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
        <div>
          <div className="font-bold">Automated Opt-Out &amp; Bounce Compliance</div>
          <p className="mt-0.5 leading-relaxed">
            Every outbound Sendora email includes a signed one-click unsubscribe link and RFC 8058{' '}
            <code className="bg-sky-100 px-1 rounded">List-Unsubscribe</code> header. Suppressed,
            unsubscribed, and bounced addresses are automatically excluded from all campaigns.
          </p>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Suppress Email Address
            </label>
            <input
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="contact@example.com"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Reason</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value as typeof reason)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs"
            >
              <option value="manual">Manual Opt-Out</option>
              <option value="unsubscribed">Unsubscribed</option>
              <option value="bounced">Hard Bounced</option>
              <option value="complaint">Spam Complaint</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-xs font-semibold disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Add to Suppression List
          </button>
        </form>

        {feedback && (
          <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs">
            {feedback}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search suppressed emails..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-60"
            />
          </div>
          <span className="text-xs text-slate-500 font-medium">{total} suppressed address(es)</span>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="px-4 py-2.5">Email Address</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">Added At</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Loading suppression list...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No suppressed addresses recorded.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-[11px] font-medium text-slate-900">
                      {item.email}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold capitalize">
                        {item.reason}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-500">{item.source || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {new Date(item.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRemove(item.id)}
                        title="Remove from suppression list"
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-end gap-2 text-xs">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40"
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
              className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
