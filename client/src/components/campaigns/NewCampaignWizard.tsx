import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import type {
  Campaign,
  EmailTemplate,
  PreflightResult,
  RecipientList,
  RecipientRow,
} from '../../types';
import { RecipientsPage } from '../recipients/RecipientsPage';
import { EmailEditor } from '../templates/EmailEditor';
import { ConfirmModal } from '../common/ConfirmModal';
import { CampaignLiveMonitor } from './CampaignLiveMonitor';

interface NewCampaignWizardProps {
  onOpenReport: (campaignId: string) => void;
  onNavigateSettings: () => void;
}

const DEFAULT_BODY = `<h2 style="margin: 0 0 14px 0; color: #0f294a; font-size: 22px;">Invitation: {{Event}}</h2>
<p style="margin: 0 0 14px 0;">Dear <strong>{{Name}}</strong>,</p>
<p style="margin: 0 0 14px 0;">We are pleased to welcome you from <strong>{{College}}</strong> to <strong>{{Event}}</strong> organized by the Brain &amp; Spine Society.</p>
<p style="margin: 0 0 14px 0;"><strong>Registration ID:</strong> {{RegistrationID}}</p>
<p style="margin: 0;">Warm regards,<br/><strong>Brain &amp; Spine Society Secretariat</strong></p>`;

export const NewCampaignWizard: React.FC<NewCampaignWizardProps> = ({
  onOpenReport,
  onNavigateSettings,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedListId, setSelectedListId] = useState('');
  const [activeList, setActiveList] = useState<RecipientList | null>(null);
  const [recipients, setRecipients] = useState<RecipientRow[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');

  const [campaignName, setCampaignName] = useState('');
  const [subject, setSubject] = useState(
    'Brain & Spine Society — {{Event}} Confirmation ({{RegistrationID}})'
  );
  const [bodyHtml, setBodyHtml] = useState(DEFAULT_BODY);
  const [backgroundColor, setBackgroundColor] = useState('#f1f5f9');
  const [sendIntervalMs, setSendIntervalMs] = useState(1500);
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduledAt, setScheduledAt] = useState('');

  const [draftCampaign, setDraftCampaign] = useState<Campaign | null>(null);
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [launchedCampaignId, setLaunchedCampaignId] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      try {
        const [listsRes, tplRes] = await Promise.all([
          apiRequest<{ lists: RecipientList[] }>('/recipients/lists'),
          apiRequest<{ templates: EmailTemplate[] }>('/templates'),
        ]);
        if (listsRes.lists.length > 0) {
          setSelectedListId(listsRes.lists[0].id);
        }
        setTemplates(tplRes.templates);
        if (tplRes.templates.length > 0) {
          const t = tplRes.templates[0];
          setSelectedTemplateId(t.id);
          setSubject(t.subject);
          setBodyHtml(t.body_html);
        }
      } catch {
        // Ignore initial load issues
      }
    })();
  }, []);

  useEffect(() => {
    if (!selectedListId) return;
    void (async () => {
      try {
        const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
          `/recipients/lists/${selectedListId}`
        );
        setActiveList(res.list);
        setRecipients(res.recipients);
        if (!campaignName) {
          setCampaignName(`${res.list.name} — ${new Date().toLocaleDateString()}`);
        }
      } catch {
        // Ignore
      }
    })();
  }, [selectedListId, campaignName]);

  const handlePrepareReview = async () => {
    setError('');
    setBusy(true);
    try {
      const created = await apiRequest<{ campaign: Campaign }>('/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: campaignName.trim() || 'Society Bulk Campaign',
          listId: selectedListId,
          templateId: selectedTemplateId || null,
          subject,
          bodyHtml,
          sendIntervalMs,
          scheduledAt: scheduleMode === 'later' && scheduledAt ? new Date(scheduledAt).toISOString() : null,
        }),
      });
      const pre = await apiRequest<PreflightResult>(`/campaigns/${created.campaign.id}/preflight`);
      setDraftCampaign(created.campaign);
      setPreflight(pre);
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to prepare campaign review');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmLaunch = async () => {
    if (!draftCampaign) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ campaign: Campaign }>(
        `/campaigns/${draftCampaign.id}/launch`,
        {
          method: 'POST',
          body: JSON.stringify({
            confirm: true,
            scheduledAt:
              scheduleMode === 'later' && scheduledAt
                ? new Date(scheduledAt).toISOString()
                : null,
          }),
        }
      );
      setConfirmOpen(false);
      setLaunchedCampaignId(res.campaign.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to launch campaign');
      setConfirmOpen(false);
    } finally {
      setBusy(false);
    }
  };

  if (launchedCampaignId) {
    return (
      <CampaignLiveMonitor
        campaignId={launchedCampaignId}
        onOpenReport={onOpenReport}
      />
    );
  }

  const steps = [
    { id: 1, title: '1. Recipients & Mapping' },
    { id: 2, title: '2. Compose & Preview' },
    { id: 3, title: '3. Delivery Settings' },
    { id: 4, title: '4. Confirm & Launch' },
  ] as const;

  return (
    <div className="space-y-6">
      {/* Stepper Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {steps.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={s.id === 4 && !preflight}
              onClick={() => setStep(s.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                step === s.id
                  ? 'bg-[#0F294A] text-white'
                  : step > s.id
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {s.title}
            </button>
          ))}
        </div>

        {activeList && (
          <div className="text-xs font-semibold text-teal-800 bg-teal-50 px-3 py-1.5 rounded-full border border-teal-200">
            Selected List: {activeList.name} ({activeList.valid_count} valid recipients)
          </div>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Step 1: Recipients */}
      {step === 1 && (
        <div className="space-y-4">
          <RecipientsPage
            selectedListId={selectedListId}
            onSelectListId={(id) => setSelectedListId(id)}
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!activeList || activeList.valid_count === 0}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-sm font-semibold disabled:opacity-50"
            >
              <span>Continue to Email Builder</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Compose & Preview + Test Send */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Load Saved Template:
              </span>
              <select
                value={selectedTemplateId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedTemplateId(id);
                  const found = templates.find((t) => t.id === id);
                  if (found) {
                    setSubject(found.subject);
                    setBodyHtml(found.body_html);
                  }
                }}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium"
              >
                <option value="">-- Custom / Unsaved --</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs text-slate-500">
              Use the right panel to preview per recipient and send a test email before proceeding.
            </div>
          </div>

          <EmailEditor
            subject={subject}
            bodyHtml={bodyHtml}
            backgroundColor={backgroundColor}
            onChangeSubject={setSubject}
            onChangeBodyHtml={setBodyHtml}
            onChangeBackgroundColor={setBackgroundColor}
            listId={selectedListId}
            recipients={recipients}
            extraHeaders={activeList?.headers ?? []}
          />

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Recipients
            </button>
            <button
              type="button"
              disabled={!subject.trim() || !bodyHtml.trim()}
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-sm font-semibold disabled:opacity-50"
            >
              <span>Continue to Delivery Settings</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Delivery & Queue Configuration */}
      {step === 3 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs max-w-2xl space-y-5">
          <div>
            <h2 className="text-base font-bold text-[#0F294A]">Campaign Delivery Settings</h2>
            <p className="text-xs text-slate-500">
              Configure sending interval to respect Gmail API rate limits and prevent spam flags.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Campaign Name
            </label>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
              placeholder="e.g. Annual Neuro-Spine Conference Invitations"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Sending Interval Between Individual Emails (ms)
            </label>
            <select
              value={sendIntervalMs}
              onChange={(e) => setSendIntervalMs(Number(e.target.value))}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            >
              <option value={1000}>1.0 second (Fast — ~60 emails/min)</option>
              <option value={1500}>1.5 seconds (Recommended — ~40 emails/min)</option>
              <option value={2500}>2.5 seconds (Conservative — ~24 emails/min)</option>
              <option value={5000}>5.0 seconds (Ultra-safe — ~12 emails/min)</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">Dispatch Timing</label>
            <div className="flex gap-4 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={scheduleMode === 'now'}
                  onChange={() => setScheduleMode('now')}
                />
                <span>Start immediately after confirmation</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  checked={scheduleMode === 'later'}
                  onChange={() => setScheduleMode('later')}
                />
                <span>Schedule for later</span>
              </label>
            </div>
            {scheduleMode === 'later' && (
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm mt-2"
              />
            )}
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePrepareReview()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold disabled:opacity-50"
            >
              <span>{busy ? 'Running Preflight Check...' : 'Run Preflight & Review'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Final Preflight Review & Explicit Launch Confirmation */}
      {step === 4 && preflight && draftCampaign && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs max-w-3xl space-y-5">
          <div>
            <h2 className="text-lg font-bold text-[#0F294A]">
              Final Campaign Preflight &amp; Confirmation
            </h2>
            <p className="text-xs text-slate-500">
              Review recipient counts, placeholder verification, and official Gmail authentication
              before starting delivery.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-teal-50 border border-teal-200">
              <div className="text-xs text-teal-800">Final Valid Recipients</div>
              <div className="text-2xl font-bold text-teal-900">
                {preflight.totalValidRecipients}
              </div>
              <div className="text-[11px] text-teal-700 mt-0.5">
                Each receives an individual To: email
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">Skipped Invalid / Dup / Suppressed</div>
              <div className="text-2xl font-bold text-slate-800">
                {preflight.skippedInvalidCount} / {preflight.skippedDuplicateCount} /{' '}
                {preflight.skippedSuppressedCount ?? 0}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs text-slate-500">Consent &amp; Opt-Out Compliance</div>
              <div className="text-sm font-bold text-teal-800 mt-1">
                {preflight.consentConfirmed !== false ? 'Consent Confirmed' : 'Unverified'}
              </div>
              <div className="text-[11px] text-slate-500">One-click Unsubscribe included</div>
            </div>
          </div>

          {/* Gmail Check */}
          <div
            className={`p-4 rounded-xl border flex items-start justify-between gap-4 ${
              preflight.gmailReady
                ? 'bg-teal-50 border-teal-200 text-teal-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-3">
              {preflight.gmailReady ? (
                <CheckCircle2 className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="text-xs">
                <div className="font-bold">
                  {preflight.gmailReady
                    ? `Verified Official Gmail Connected: ${preflight.gmailStatus.connectedEmail}`
                    : 'Official Gmail Account Not Ready'}
                </div>
                <div className="mt-0.5">
                  {preflight.gmailReady
                    ? 'Authenticated sender matches configured address. Minimum gmail.send scope verified.'
                    : `Expected ${preflight.gmailStatus.expectedSenderEmail}. Connect the official account in Gmail Settings before launching.`}
                </div>
              </div>
            </div>
            {!preflight.gmailReady && (
              <button
                type="button"
                onClick={onNavigateSettings}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold shrink-0"
              >
                Gmail Settings
              </button>
            )}
          </div>

          {/* Placeholder Check */}
          {(preflight.placeholderAnalysis.unmappedPlaceholders.length > 0 ||
            preflight.placeholderAnalysis.emptyValueWarnings.length > 0) && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>Placeholder Verification Warnings</span>
              </div>
              {preflight.placeholderAnalysis.unmappedPlaceholders.length > 0 && (
                <div>
                  Unmapped placeholders (will render blank):{' '}
                  <strong>
                    {preflight.placeholderAnalysis.unmappedPlaceholders
                      .map((p) => `{{${p}}}`)
                      .join(', ')}
                  </strong>
                </div>
              )}
              {preflight.placeholderAnalysis.emptyValueWarnings.map((w) => (
                <div key={w.placeholder}>
                  <strong>{`{{${w.placeholder}}}`}</strong> has empty values for{' '}
                  {w.missingCount} recipient(s).
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
            <button
              type="button"
              disabled={!preflight.gmailReady || busy}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F294A] hover:bg-[#163866] text-white text-sm font-semibold disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>
                {scheduleMode === 'later'
                  ? `Schedule Campaign (${preflight.totalValidRecipients} emails)`
                  : `Confirm & Launch Campaign (${preflight.totalValidRecipients} emails)`}
              </span>
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmOpen}
        title="Confirm Real Bulk Email Dispatch"
        description={`Send ${preflight?.totalValidRecipients ?? 0} individual emails from ${
          preflight?.gmailStatus.expectedSenderEmail ?? 'official Gmail'
        }`}
        confirmLabel={scheduleMode === 'later' ? 'Confirm & Schedule' : 'Yes, Start Sending Now'}
        busy={busy}
        onConfirm={() => void handleConfirmLaunch()}
        onCancel={() => setConfirmOpen(false)}
      >
        <p className="text-xs text-slate-600 leading-relaxed">
          Every recipient will receive an individually addressed email with personalized content
          through the Gmail API. No recipients will be placed in CC or BCC.
        </p>
      </ConfirmModal>
    </div>
  );
};
