import React, { useCallback, useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  StopCircle,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest, getApiUrl } from '../../api/client';
import type { Campaign, QueueProgressEvent } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { ConfirmModal } from '../common/ConfirmModal';

interface CampaignLiveMonitorProps {
  campaignId: string;
  onOpenReport: (campaignId: string) => void;
}

interface FeedItem {
  id: string;
  recipientEmail: string;
  recipientName: string;
  status: string;
  errorMessage: string | null;
  timestamp: string;
}

export const CampaignLiveMonitor: React.FC<CampaignLiveMonitorProps> = ({
  campaignId,
  onOpenReport,
}) => {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [error, setError] = useState('');

  const loadCampaign = useCallback(async () => {
    try {
      const res = await apiRequest<{ campaign: Campaign }>(`/campaigns/${campaignId}`);
      setCampaign(res.campaign);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load campaign');
    }
  }, [campaignId]);

  useEffect(() => {
    void loadCampaign();
  }, [loadCampaign]);

  useEffect(() => {
    const source = new EventSource(getApiUrl(`/campaigns/${campaignId}/stream`), {
      withCredentials: true,
    });

    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as QueueProgressEvent;
        setCampaign((prev) =>
          prev
            ? {
                ...prev,
                status: data.status,
                total_recipients: data.totalRecipients,
                sent_count: data.sentCount,
                failed_count: data.failedCount,
                pending_count: data.pendingCount,
                cancelled_count: data.cancelledCount,
              }
            : prev
        );
        if (data.lastDelivery) {
          setFeed((prev) => [data.lastDelivery!, ...prev].slice(0, 40));
        }
      } catch {
        // Ignore parse error
      }
    };

    return () => {
      source.close();
    };
  }, [campaignId]);

  const performAction = async (action: 'pause' | 'resume' | 'cancel' | 'retry-failed') => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ campaign: Campaign }>(`/campaigns/${campaignId}/${action}`, {
        method: 'POST',
      });
      setCampaign(res.campaign);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} campaign`);
    } finally {
      setBusy(false);
      setConfirmCancelOpen(false);
    }
  };

  if (!campaign) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
        {error || 'Loading campaign monitor...'}
      </div>
    );
  }

  const processed = campaign.sent_count + campaign.failed_count + campaign.cancelled_count;
  const pct =
    campaign.total_recipients > 0
      ? Math.round((processed / campaign.total_recipients) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {campaign.error_summary && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Queue Notice</div>
            <div>{campaign.error_summary}</div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-[#0F294A]">{campaign.name}</h2>
              <StatusBadge status={campaign.status} />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Subject: <span className="font-medium text-slate-700">{campaign.subject_snapshot}</span>{' '}
              • Sender: <span className="font-medium text-slate-700">{campaign.sender_email}</span> •
              Interval: {(campaign.send_interval_ms / 1000).toFixed(1)}s/email
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {campaign.status === 'Sending' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('pause')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
              >
                <Pause className="w-3.5 h-3.5" />
                Pause
              </button>
            )}
            {(campaign.status === 'Paused' || campaign.status === 'Scheduled') && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('resume')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold"
              >
                <Play className="w-3.5 h-3.5" />
                Resume
              </button>
            )}
            {campaign.pending_count > 0 &&
              ['Sending', 'Paused', 'Scheduled', 'Draft'].includes(campaign.status) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmCancelOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  Cancel Pending
                </button>
              )}
            {campaign.failed_count > 0 && campaign.status !== 'Sending' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void performAction('retry-failed')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-xs font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Failed ({campaign.failed_count})
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadCampaign()}
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenReport(campaign.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100 text-xs font-semibold"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Delivery Report
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div>
          <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
            <span className="text-slate-600">Real-Time Queue Progress</span>
            <span className="text-[#0F294A]">{pct}% processed</span>
          </div>
          <div className="h-3.5 bg-slate-100 rounded-full overflow-hidden flex">
            <div
              className="bg-[#0D9488] transition-all"
              style={{
                width: `${
                  campaign.total_recipients > 0
                    ? (campaign.sent_count / campaign.total_recipients) * 100
                    : 0
                }%`,
              }}
            />
            <div
              className="bg-rose-500 transition-all"
              style={{
                width: `${
                  campaign.total_recipients > 0
                    ? (campaign.failed_count / campaign.total_recipients) * 100
                    : 0
                }%`,
              }}
            />
            <div
              className="bg-slate-400 transition-all"
              style={{
                width: `${
                  campaign.total_recipients > 0
                    ? (campaign.cancelled_count / campaign.total_recipients) * 100
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        {/* Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500">Total Recipients</div>
            <div className="text-2xl font-bold text-[#0F294A]">{campaign.total_recipients}</div>
          </div>
          <div className="p-4 rounded-xl bg-teal-50 border border-teal-200">
            <div className="text-xs text-teal-800 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Accepted by Gmail
            </div>
            <div className="text-2xl font-bold text-teal-900">{campaign.sent_count}</div>
          </div>
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-xs text-rose-800 flex items-center gap-1">
              <XCircle className="w-3.5 h-3.5" />
              Failed
            </div>
            <div className="text-2xl font-bold text-rose-900">{campaign.failed_count}</div>
          </div>
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-xs text-amber-800 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Pending
            </div>
            <div className="text-2xl font-bold text-amber-900">{campaign.pending_count}</div>
          </div>
        </div>
      </div>

      {/* Live Delivery Activity Feed */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100">
          <h3 className="text-sm font-bold text-[#0F294A]">Live Dispatch Events</h3>
          <p className="text-xs text-slate-500">
            Individual Gmail API send results streamed in real time
          </p>
        </div>
        {feed.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {campaign.status === 'Sending'
              ? 'Waiting for next queue dispatch...'
              : 'Open Delivery Report for the complete per-recipient log.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {feed.map((item, idx) => (
              <div
                key={`${item.id}-${idx}`}
                className="px-6 py-3 flex items-center justify-between gap-4 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    {item.recipientName || item.recipientEmail}
                  </span>{' '}
                  <span className="text-slate-500 font-mono">({item.recipientEmail})</span>
                  {item.errorMessage && (
                    <div className="text-rose-600 mt-0.5">{item.errorMessage}</div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`inline-block px-2 py-0.5 rounded-full font-semibold ${
                      item.status === 'accepted_by_gmail'
                        ? 'bg-teal-50 text-teal-800'
                        : item.status === 'failed'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {item.status === 'accepted_by_gmail' ? 'Accepted by Gmail' : item.status}
                  </span>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {new Date(item.timestamp).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmCancelOpen}
        title="Cancel Pending Deliveries?"
        description="Already sent emails cannot be unsent. Pending recipients will be marked Cancelled."
        confirmLabel="Cancel Pending Emails"
        danger
        busy={busy}
        onConfirm={() => void performAction('cancel')}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    </div>
  );
};
