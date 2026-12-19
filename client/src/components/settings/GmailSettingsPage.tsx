import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  KeyRound,
  Link2,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import type { DnsCheckResult } from '../../types';

export const GmailSettingsPage: React.FC = () => {
  const { gmailStatus, refreshGmailStatus } = useAuth();
  const [oauthNotice, setOauthNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dnsResult, setDnsResult] = useState<DnsCheckResult | null>(null);
  const [dnsLoading, setDnsLoading] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdFeedback, setPwdFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauth = params.get('oauth');
    if (oauth === 'success') {
      const email = params.get('email') ?? '';
      const matches = params.get('matches') === 'true';
      setOauthNotice({
        type: matches ? 'ok' : 'err',
        text: matches
          ? `Successfully connected official Gmail account: ${email}`
          : `Connected ${email}, which does NOT match the required official address. Please reconnect with brainandspinesociety.bass@gmail.com.`,
      });
      void refreshGmailStatus();
      window.history.replaceState({}, '', '/gmail-settings');
    } else if (oauth === 'error') {
      setOauthNotice({
        type: 'err',
        text: params.get('message') ?? 'Google OAuth authorization failed.',
      });
      window.history.replaceState({}, '', '/gmail-settings');
    }
  }, [refreshGmailStatus]);

  const handleConnect = async () => {
    setBusy(true);
    setOauthNotice(null);
    try {
      const res = await apiRequest<{ url: string }>('/gmail/oauth/url');
      window.location.href = res.url;
    } catch (err) {
      setOauthNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to initiate Google OAuth',
      });
      setBusy(false);
    }
  };

  const handleRefreshToken = async () => {
    setBusy(true);
    try {
      await apiRequest('/gmail/refresh', { method: 'POST' });
      await refreshGmailStatus();
      setOauthNotice({ type: 'ok', text: 'OAuth access token refreshed successfully.' });
    } catch (err) {
      setOauthNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Token refresh failed',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      await apiRequest('/gmail/disconnect', { method: 'POST' });
      await refreshGmailStatus();
      setOauthNotice({ type: 'ok', text: 'Gmail OAuth connection removed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckDns = async () => {
    setDnsLoading(true);
    try {
      const res = await apiRequest<DnsCheckResult>('/gmail/dns-check');
      setDnsResult(res);
    } finally {
      setDnsLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdFeedback(null);
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setPwdFeedback({ type: 'ok', text: 'Administrator password updated.' });
    } catch (err) {
      setPwdFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update password',
      });
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {oauthNotice && (
        <div
          className={`p-4 rounded-2xl border text-xs font-medium ${
            oauthNotice.type === 'ok'
              ? 'bg-teal-50 border-teal-200 text-teal-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {oauthNotice.text}
        </div>
      )}

      {/* Setup Guide when Google OAuth Credentials are Missing */}
      {gmailStatus && !gmailStatus.configured && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-amber-950">
                Google Cloud OAuth 2.0 Credentials Setup Required
              </h2>
              <p className="text-xs text-amber-900 mt-1 leading-relaxed">
                This application integrates directly with the real Gmail API and never simulates
                sending. Add the following credentials to your root <code className="bg-amber-100 px-1 rounded">.env</code>{' '}
                file and restart the backend server:
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-amber-200 p-4 text-xs space-y-2">
            <div className="font-bold text-[#0F294A]">Missing Environment Variables:</div>
            <ul className="list-disc pl-5 text-rose-700 font-mono">
              {gmailStatus.missingEnvFields.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <div className="pt-2 text-slate-700 space-y-1">
              <div className="font-bold text-[#0F294A]">Google Cloud Console Checklist:</div>
              <ol className="list-decimal pl-5 space-y-1">
                <li>Create a project in Google Cloud Console and enable the <strong>Gmail API</strong>.</li>
                <li>Configure the OAuth Consent Screen and add <code className="bg-slate-100 px-1 rounded">{gmailStatus.expectedSenderEmail}</code> as a Test User (or publish internally/externally).</li>
                <li>Create <strong>OAuth 2.0 Client ID (Web Application)</strong>.</li>
                <li>
                  Add Authorized Redirect URI:{' '}
                  <code className="bg-slate-100 px-1 rounded">
                    {gmailStatus.redirectUri}
                  </code>
                </li>
                <li>Set <code className="bg-slate-100 px-1 rounded">GOOGLE_CLIENT_ID</code> and <code className="bg-slate-100 px-1 rounded">GOOGLE_CLIENT_SECRET</code> in <code className="bg-slate-100 px-1 rounded">.env</code>.</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* Official Gmail Connection Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-bold text-[#0F294A]">
              Official Gmail API Connection (OAuth 2.0)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Minimum required permissions: <code className="bg-slate-100 px-1 rounded">gmail.send</code>,{' '}
              <code className="bg-slate-100 px-1 rounded">userinfo.email</code>,{' '}
              <code className="bg-slate-100 px-1 rounded">openid</code>. Tokens are encrypted at rest with AES-256-GCM.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || !gmailStatus?.configured}
              onClick={() => void handleConnect()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold disabled:opacity-50"
            >
              <Link2 className="w-4 h-4" />
              <span>
                {gmailStatus?.connected ? 'Reconnect Official Gmail' : 'Connect Gmail Account'}
              </span>
            </button>

            {gmailStatus?.connected && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRefreshToken()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh Token
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              </>
            )}
          </div>
        </div>

        {gmailStatus && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-slate-500">Configured Official Sender</div>
              <div className="font-bold text-[#0F294A] text-sm">
                {gmailStatus.expectedSenderEmail}
              </div>
              <div className="text-slate-500">Display Name: {gmailStatus.senderName}</div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-slate-500">Authenticated Gmail Account</div>
              <div className="font-bold text-sm flex items-center gap-2">
                {gmailStatus.connected ? (
                  <>
                    {gmailStatus.accountMatchesExpected ? (
                      <CheckCircle2 className="w-4 h-4 text-teal-600" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                    )}
                    <span
                      className={
                        gmailStatus.accountMatchesExpected ? 'text-teal-800' : 'text-rose-700'
                      }
                    >
                      {gmailStatus.connectedEmail}
                    </span>
                  </>
                ) : (
                  <span className="text-slate-500">Not Connected</span>
                )}
              </div>
              {gmailStatus.connected && (
                <div className="text-slate-500">
                  Refresh Token: {gmailStatus.hasRefreshToken ? 'Stored (AES-256-GCM)' : 'Missing'}
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-slate-500">Sender Verification Rule</div>
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-600" />
                <span>
                  {gmailStatus.accountMatchesExpected
                    ? 'Verified: Connected account matches configured sender'
                    : 'Blocked until connected account matches official sender'}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="text-slate-500">24-Hour Gmail Sending Quota Usage</div>
              <div className="font-bold text-[#0F294A] text-sm">
                {gmailStatus.sentLast24Hours} / {gmailStatus.dailyQuotaLimit} emails
              </div>
              <div className="text-slate-500">
                Token Expiry:{' '}
                {gmailStatus.tokenExpiry
                  ? new Date(gmailStatus.tokenExpiry).toLocaleString()
                  : 'N/A'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Domain Authentication (SPF / DKIM / DMARC) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#0D9488]" />
            <div>
              <h2 className="text-base font-bold text-[#0F294A]">
                Domain Authentication &amp; Deliverability (SPF / DKIM / DMARC)
              </h2>
              <p className="text-xs text-slate-500">
                Verify DNS authentication records for the configured sender domain.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={dnsLoading}
            onClick={() => void handleCheckDns()}
            className="px-3.5 py-2 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-xs font-semibold disabled:opacity-50"
          >
            {dnsLoading ? 'Checking DNS...' : 'Run DNS Authentication Check'}
          </button>
        </div>

        {dnsResult && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-semibold text-slate-700 mb-1">
                SPF Record ({dnsResult.domain})
              </div>
              <div className="font-mono text-[11px] break-all text-slate-800">
                {dnsResult.spf ?? 'No TXT v=spf1 record found'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-semibold text-slate-700 mb-1">
                DMARC Record (_dmarc.{dnsResult.domain})
              </div>
              <div className="font-mono text-[11px] break-all text-slate-800">
                {dnsResult.dmarc ?? 'No _dmarc v=DMARC1 record found'}
              </div>
            </div>
            {dnsResult.dkimNote && (
              <div className="md:col-span-2 p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-900">
                <strong>DKIM &amp; MX ({dnsResult.mxCount} MX records):</strong> {dnsResult.dkimNote}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Administrator Password Management */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#0D9488]" />
          <h2 className="text-base font-bold text-[#0F294A]">Administrator Security</h2>
        </div>

        <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Current Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              New Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-xs font-semibold"
          >
            Update Password
          </button>
        </form>

        {pwdFeedback && (
          <div
            className={`p-3 rounded-xl text-xs ${
              pwdFeedback.type === 'ok'
                ? 'bg-teal-50 text-teal-800 border border-teal-200'
                : 'bg-rose-50 text-rose-700 border border-rose-200'
            }`}
          >
            {pwdFeedback.text}
          </div>
        )}
      </div>
    </div>
  );
};
