import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Mail,
  Send,
  Users,
  XCircle,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { DashboardSummary, NavSection } from '../../types';
import { StatusBadge } from '../common/StatusBadge';

interface DashboardPageProps {
  onNavigate: (section: NavSection) => void;
  onOpenCampaignMonitor: (campaignId: string) => void;
  onOpenCampaignReport: (campaignId: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  onOpenCampaignMonitor,
  onOpenCampaignReport,
}) => {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<DashboardSummary>('/campaigns/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  if (loading && !data) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
        Loading dashboard metrics...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 text-rose-700 text-sm">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const { metrics, recentCampaigns, gmail } = data;
  const quotaPct = Math.min(
    100,
    Math.round((gmail.sentLast24Hours / Math.max(1, gmail.dailyQuotaLimit)) * 100)
  );

  const cards = [
    {
      label: 'Total Campaigns',
      value: metrics.totalCampaigns,
      icon: Send,
      accent: 'text-[#0F294A] bg-slate-100',
    },
    {
      label: 'Total Recipients',
      value: metrics.totalRecipients,
      icon: Users,
      accent: 'text-sky-700 bg-sky-50',
    },
    {
      label: 'Accepted by Gmail',
      value: metrics.sentEmails,
      icon: CheckCircle2,
      accent: 'text-teal-700 bg-teal-50',
    },
    {
      label: 'Failed Emails',
      value: metrics.failedEmails,
      icon: XCircle,
      accent: 'text-rose-700 bg-rose-50',
    },
    {
      label: 'Pending Emails',
      value: metrics.pendingEmails,
      icon: Clock,
      accent: 'text-amber-700 bg-amber-50',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Gmail readiness banner */}
      {!gmail.configured || !gmail.connected || !gmail.accountMatchesExpected ? (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-amber-900">
                {!gmail.configured
                  ? 'Google OAuth Credentials Required'
                  : !gmail.connected
                  ? 'Official Gmail Account Not Connected'
                  : 'Connected Gmail Account Mismatch'}
              </h2>
              <p className="text-xs text-amber-800 mt-1">
                {!gmail.configured
                  ? `Missing environment variables: ${gmail.missingEnvFields.join(', ')}. Configure Google Cloud OAuth credentials before sending real emails.`
                  : !gmail.connected
                  ? `Connect ${gmail.expectedSenderEmail} via Google OAuth 2.0 in Gmail Settings to enable campaign delivery.`
                  : `Currently connected as ${gmail.connectedEmail}, but configured sender is ${gmail.expectedSenderEmail}.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('gmail-settings')}
            className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold hover:bg-[#163866]"
          >
            <span>Configure Gmail</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      {/* Top Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {card.label}
                </span>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${card.accent}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-bold text-[#0F294A]">
                {card.value.toLocaleString()}
              </div>
            </div>
          );
        })}
      </div>

      {/* Gmail Status + Quick Launch Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-[#0F294A]">Official Sender &amp; Quota Status</h2>
              <p className="text-xs text-slate-500">
                All campaigns send individual personalized emails via Gmail API (no CC/BCC)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500 mb-1">Configured Official Address</div>
              <div className="text-sm font-bold text-[#0F294A] flex items-center gap-2">
                <Mail className="w-4 h-4 text-teal-600" />
                <span className="truncate">{gmail.expectedSenderEmail}</span>
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500 mb-1">Authenticated OAuth Account</div>
              <div className="text-sm font-bold text-[#0F294A]">
                {gmail.connected ? gmail.connectedEmail : 'Not Connected'}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-semibold text-slate-700">24-Hour Gmail Safety Quota</span>
              <span className="text-slate-600">
                {gmail.sentLast24Hours} / {gmail.dailyQuotaLimit} emails ({quotaPct}%)
              </span>
            </div>
            <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0D9488] rounded-full transition-all"
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          </div>
        </div>

        <div className="bg-[#0F294A] text-white rounded-2xl p-6 shadow-xs flex flex-col justify-between">
          <div>
            <span className="inline-block px-2.5 py-1 rounded-full text-[11px] font-semibold bg-teal-500/20 text-teal-200 mb-3">
              Sendora Campaign Engine
            </span>
            <h2 className="text-lg font-bold mb-2">Launch a Bulk Campaign</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Send Smarter. Reach Further. Upload your Excel/CSV list, personalize HTML templates with
              dynamic placeholders, verify compliance, and monitor live delivery.
            </p>
          </div>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('new-campaign')}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Send className="w-4 h-4" />
              <span>Start New Campaign</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('recipients')}
              className="w-full py-2 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium"
            >
              Manage Recipient Lists
            </button>
          </div>
        </div>
      </div>

      {/* Recent Campaigns */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0F294A]">Recent Campaigns</h2>
            <p className="text-xs text-slate-500">Latest bulk email dispatches and statuses</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="text-xs font-semibold text-[#0D9488] hover:text-[#0F766E]"
          >
            View All History →
          </button>
        </div>

        {recentCampaigns.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No campaigns created yet. Click <strong>Start New Campaign</strong> to begin.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="px-6 py-3">Campaign</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Recipients</th>
                  <th className="px-4 py-3">Progress</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentCampaigns.map((c) => {
                  const pct =
                    c.total_recipients > 0
                      ? Math.round(((c.sent_count + c.failed_count) / c.total_recipients) * 100)
                      : 0;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-[#0F294A]">{c.name}</div>
                        <div className="text-xs text-slate-500 truncate max-w-xs">
                          {c.subject_snapshot}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        <span className="font-semibold text-teal-700">{c.sent_count}</span> sent /{' '}
                        <span className="font-semibold text-rose-600">{c.failed_count}</span> failed /{' '}
                        <span className="text-slate-500">{c.total_recipients}</span> total
                      </td>
                      <td className="px-4 py-3.5 w-36">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#0D9488]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs text-slate-500 w-9 text-right">{pct}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                        {new Date(c.created_at).toLocaleString()}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => onOpenCampaignMonitor(c.id)}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold text-[#0F294A] bg-slate-100 hover:bg-slate-200"
                        >
                          Monitor
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCampaignReport(c.id)}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100"
                        >
                          Report
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
