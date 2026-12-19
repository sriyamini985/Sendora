import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Bold,
  ChevronLeft,
  ChevronRight,
  Code2,
  Eye,
  FileUp,
  Image as ImageIcon,
  Italic,
  Link as LinkIcon,
  Monitor,
  MousePointerClick,
  Send,
  Smartphone,
  Space,
  Underline,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { PlaceholderAnalysis, RecipientRow } from '../../types';

interface EmailEditorProps {
  subject: string;
  bodyHtml: string;
  backgroundColor: string;
  onChangeSubject: (val: string) => void;
  onChangeBodyHtml: (val: string) => void;
  onChangeBackgroundColor: (val: string) => void;
  listId?: string;
  recipients?: RecipientRow[];
  extraHeaders?: string[];
}

const FONT_FAMILIES = [
  'Arial, Helvetica, sans-serif',
  'Georgia, serif',
  'Helvetica, Arial, sans-serif',
  "'Times New Roman', Times, serif",
  'Verdana, Geneva, sans-serif',
  'Tahoma, Geneva, sans-serif',
  "'Trebuchet MS', sans-serif",
];

const FONT_SIZES = ['12px', '14px', '16px', '18px', '20px', '24px', '28px'];

const DEFAULT_PLACEHOLDERS = ['Name', 'Email', 'College', 'Event', 'RegistrationID'];

export const EmailEditor: React.FC<EmailEditorProps> = ({
  subject,
  bodyHtml,
  backgroundColor,
  onChangeSubject,
  onChangeBodyHtml,
  onChangeBackgroundColor,
  listId,
  recipients = [],
  extraHeaders = [],
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const draftFileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<'visual' | 'html'>('visual');
  const [importingDraft, setImportingDraft] = useState(false);
  const [importNotice, setImportNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [selectedRecipientIdx, setSelectedRecipientIdx] = useState(0);
  const [previewHtml, setPreviewHtml] = useState('');
  const [renderedSubject, setRenderedSubject] = useState('');
  const [placeholderAnalysis, setPlaceholderAnalysis] = useState<PlaceholderAnalysis | null>(null);

  // Interactive insertion modals
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkText, setLinkText] = useState('Visit Society Portal');
  const [linkUrl, setLinkUrl] = useState('https://brainandspinesociety.org');

  const [showButtonModal, setShowButtonModal] = useState(false);
  const [btnLabel, setBtnLabel] = useState('Confirm Registration');
  const [btnUrl, setBtnUrl] = useState('https://brainandspinesociety.org');
  const [btnColor, setBtnColor] = useState('#0d9488');
  const [btnTextColor, setBtnTextColor] = useState('#ffffff');

  const [showImageModal, setShowImageModal] = useState(false);
  const [imgUrl, setImgUrl] = useState('');
  const [imgAlt, setImgAlt] = useState('Brain & Spine Society');
  const [imgWidth, setImgWidth] = useState('180');

  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const validRecipients = recipients.filter((r) => r.is_valid && !r.is_duplicate);
  const activeRecipient = validRecipients[selectedRecipientIdx] ?? recipients[0];

  // Sync external bodyHtml into contentEditable when switching mode or template
  useEffect(() => {
    if (mode === 'visual' && editorRef.current && editorRef.current.innerHTML !== bodyHtml) {
      editorRef.current.innerHTML = bodyHtml;
    }
  }, [bodyHtml, mode]);

  // Debounced live server-rendered preview (ensures email-safe HTML & placeholder checks match real send)
  useEffect(() => {
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const res = await apiRequest<{
            renderedSubject: string;
            emailSafeHtml: string;
            placeholderAnalysis: PlaceholderAnalysis | null;
          }>('/templates/preview', {
            method: 'POST',
            body: JSON.stringify({
              subject,
              bodyHtml,
              backgroundColor,
              listId,
              recipientId: activeRecipient?.id,
            }),
          });
          setRenderedSubject(res.renderedSubject);
          setPreviewHtml(res.emailSafeHtml);
          setPlaceholderAnalysis(res.placeholderAnalysis);
        } catch {
          // Ignore transient preview errors while typing
        }
      })();
    }, 250);
    return () => clearTimeout(timer);
  }, [subject, bodyHtml, backgroundColor, listId, activeRecipient?.id]);

  const allPlaceholders = Array.from(new Set([...DEFAULT_PLACEHOLDERS, ...extraHeaders]));

  const syncFromEditor = () => {
    if (editorRef.current) {
      onChangeBodyHtml(editorRef.current.innerHTML);
    }
  };

  const execCmd = (command: string, value?: string) => {
    if (mode !== 'visual') return;
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    syncFromEditor();
  };

  const insertHtmlSnippet = (html: string) => {
    if (mode === 'html') {
      onChangeBodyHtml(`${bodyHtml}\n${html}`);
      return;
    }
    editorRef.current?.focus();
    document.execCommand('insertHTML', false, html);
    syncFromEditor();
  };

  const insertPlaceholder = (key: string, target: 'body' | 'subject') => {
    const token = `{{${key}}}`;
    if (target === 'subject') {
      onChangeSubject(`${subject}${subject && !subject.endsWith(' ') ? ' ' : ''}${token}`);
    } else {
      insertHtmlSnippet(token);
    }
  };

  const applyInlineStyleSpan = (styleCss: string) => {
    if (mode !== 'visual') return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const text = selection.toString() || 'Formatted text';
    insertHtmlSnippet(`<span style="${styleCss}">${text}</span>`);
  };

  const handleImageFile = (file: File) => {
    if (file.size > 400_000) {
      alert('Please choose a logo/image smaller than 400 KB for email client compatibility.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImgUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSendTestEmail = async () => {
    if (!testEmail.trim()) return;
    setSendingTest(true);
    setTestFeedback(null);
    try {
      const res = await apiRequest<{ toEmail: string; messageId: string }>('/gmail/test-email', {
        method: 'POST',
        body: JSON.stringify({
          toEmail: testEmail.trim(),
          subject,
          bodyHtml,
          listId,
          recipientId: activeRecipient?.id,
        }),
      });
      setTestFeedback({
        type: 'ok',
        text: `Test email accepted by Gmail for ${res.toEmail} (Message ID: ${res.messageId}).`,
      });
    } catch (err) {
      setTestFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to send test email',
      });
    } finally {
      setSendingTest(false);
    }
  };

  const handleDraftDocumentUpload = async (file: File) => {
    setImportingDraft(true);
    setImportNotice(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiRequest<{
        filename: string;
        subject: string | null;
        bodyHtml: string;
        warnings: string[];
      }>('/templates/import-document', {
        method: 'POST',
        body: formData,
      });

      if (res.subject) {
        onChangeSubject(res.subject);
      }
      onChangeBodyHtml(res.bodyHtml);
      if (mode === 'visual' && editorRef.current) {
        editorRef.current.innerHTML = res.bodyHtml;
      }
      setImportNotice({
        type: 'ok',
        text: `Imported draft mail from "${res.filename}"${
          res.subject ? ` (Subject detected: "${res.subject}")` : ''
        }.`,
      });
    } catch (err) {
      setImportNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to import draft document',
      });
    } finally {
      setImportingDraft(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left: Editor */}
      <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
        {/* Upload Draft Mail Document Bar */}
        <div className="px-4 py-3 border-b border-slate-200 bg-teal-50/50 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-[#0F294A] flex items-center gap-1.5">
              <FileUp className="w-4 h-4 text-[#0D9488]" />
              <span>Upload Draft Mail Document</span>
            </div>
            <div className="text-[11px] text-slate-600">
              Import draft content from <code className="bg-white px-1 rounded">.docx</code>,{' '}
              <code className="bg-white px-1 rounded">.html</code>,{' '}
              <code className="bg-white px-1 rounded">.md</code>, or{' '}
              <code className="bg-white px-1 rounded">.txt</code> (supports{' '}
              <code className="bg-white px-1 rounded">Subject: ...</code> on line 1 &amp;{' '}
              <code className="bg-white px-1 rounded">{'{{Placeholders}}'}</code>).
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={draftFileInputRef}
              type="file"
              accept=".docx,.html,.htm,.md,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleDraftDocumentUpload(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={importingDraft}
              onClick={() => draftFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold disabled:opacity-50"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>{importingDraft ? 'Importing...' : 'Upload Document'}</span>
            </button>
          </div>
        </div>

        {importNotice && (
          <div
            className={`px-4 py-2 text-xs border-b ${
              importNotice.type === 'ok'
                ? 'bg-teal-50 text-teal-800 border-teal-100'
                : 'bg-rose-50 text-rose-700 border-rose-100'
            }`}
          >
            {importNotice.text}
          </div>
        )}

        {/* Subject Bar */}
        <div className="p-4 border-b border-slate-200 space-y-2.5 bg-slate-50/70">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wide text-[#0F294A]">
              Email Subject Line
            </label>
            <div className="flex flex-wrap gap-1">
              {DEFAULT_PLACEHOLDERS.map((ph) => (
                <button
                  key={`subj-${ph}`}
                  type="button"
                  onClick={() => insertPlaceholder(ph, 'subject')}
                  className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-semibold text-teal-700 hover:bg-teal-50"
                >
                  + {`{{${ph}}}`}
                </button>
              ))}
            </div>
          </div>
          <input
            type="text"
            value={subject}
            onChange={(e) => onChangeSubject(e.target.value)}
            placeholder="e.g. Brain & Spine Society — {{Event}} Confirmation ({{RegistrationID}})"
            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        {/* Rich Text Formatting Toolbar */}
        <div className="p-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center gap-1.5">
          {/* Mode Toggle */}
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-100 mr-1">
            <button
              type="button"
              onClick={() => setMode('visual')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold ${
                mode === 'visual' ? 'bg-white text-[#0F294A] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Visual
            </button>
            <button
              type="button"
              onClick={() => setMode('html')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold ${
                mode === 'html' ? 'bg-white text-[#0F294A] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              HTML
            </button>
          </div>

          <select
            aria-label="Font Family"
            onChange={(e) => {
              if (e.target.value) applyInlineStyleSpan(`font-family: ${e.target.value};`);
              e.target.value = '';
            }}
            className="px-2 py-1 rounded-lg border border-slate-200 text-xs bg-white"
            defaultValue=""
          >
            <option value="">Font</option>
            {FONT_FAMILIES.map((f) => (
              <option key={f} value={f}>
                {f.split(',')[0].replace(/'/g, '')}
              </option>
            ))}
          </select>

          <select
            aria-label="Font Size"
            onChange={(e) => {
              if (e.target.value) applyInlineStyleSpan(`font-size: ${e.target.value};`);
              e.target.value = '';
            }}
            className="px-2 py-1 rounded-lg border border-slate-200 text-xs bg-white"
            defaultValue=""
          >
            <option value="">Size</option>
            {FONT_SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <div className="h-5 w-px bg-slate-200 mx-0.5" />

          <button
            type="button"
            onClick={() => execCmd('bold')}
            title="Bold"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => execCmd('italic')}
            title="Italic"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => execCmd('underline')}
            title="Underline"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
          >
            <Underline className="w-4 h-4" />
          </button>

          <div className="h-5 w-px bg-slate-200 mx-0.5" />

          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-600 cursor-pointer">
            <span>Text</span>
            <input
              type="color"
              defaultValue="#0f294a"
              onChange={(e) => execCmd('foreColor', e.target.value)}
              className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
            />
          </label>

          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-600 cursor-pointer">
            <span>Highlight</span>
            <input
              type="color"
              defaultValue="#ccfbf1"
              onChange={(e) => execCmd('hiliteColor', e.target.value)}
              className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
            />
          </label>

          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-600 cursor-pointer">
            <span>Canvas BG</span>
            <input
              type="color"
              value={backgroundColor}
              onChange={(e) => onChangeBackgroundColor(e.target.value)}
              className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
            />
          </label>

          <div className="h-5 w-px bg-slate-200 mx-0.5" />

          <button
            type="button"
            onClick={() => execCmd('justifyLeft')}
            title="Align Left"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
          >
            <AlignLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => execCmd('justifyCenter')}
            title="Align Center"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
          >
            <AlignCenter className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => execCmd('justifyRight')}
            title="Align Right"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
          >
            <AlignRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => execCmd('justifyFull')}
            title="Justify"
            className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
          >
            <AlignJustify className="w-4 h-4" />
          </button>

          <div className="h-5 w-px bg-slate-200 mx-0.5" />

          <button
            type="button"
            onClick={() => setShowImageModal(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
          >
            <ImageIcon className="w-3.5 h-3.5 text-teal-600" />
            <span>Image/Logo</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
          >
            <LinkIcon className="w-3.5 h-3.5 text-teal-600" />
            <span>Link</span>
          </button>

          <button
            type="button"
            onClick={() => setShowButtonModal(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
          >
            <MousePointerClick className="w-3.5 h-3.5 text-teal-600" />
            <span>Button</span>
          </button>

          <button
            type="button"
            onClick={() =>
              insertHtmlSnippet(
                '<div style="height: 16px; line-height: 16px;">&nbsp;</div><hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 12px 0;" />'
              )
            }
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
          >
            <Space className="w-3.5 h-3.5 text-teal-600" />
            <span>Spacer/Divider</span>
          </button>

          <select
            aria-label="Insert Dynamic Placeholder"
            onChange={(e) => {
              if (e.target.value) insertPlaceholder(e.target.value, 'body');
              e.target.value = '';
            }}
            defaultValue=""
            className="px-2.5 py-1 rounded-lg border border-teal-300 bg-teal-50 text-teal-900 text-xs font-semibold"
          >
            <option value="">+ Insert Placeholder</option>
            {allPlaceholders.map((p) => (
              <option key={p} value={p}>
                {`{{${p}}}`}
              </option>
            ))}
          </select>
        </div>

        {/* Visual / HTML Editor Canvas */}
        <div className="flex-1 min-h-[380px] p-4 bg-white">
          {mode === 'visual' ? (
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              onInput={syncFromEditor}
              className="editor-content min-h-[360px] text-sm text-slate-800 leading-relaxed"
            />
          ) : (
            <textarea
              value={bodyHtml}
              onChange={(e) => onChangeBodyHtml(e.target.value)}
              className="w-full h-[380px] font-mono text-xs p-3 rounded-xl border border-slate-200 bg-slate-950 text-teal-200 focus:outline-none"
              spellCheck={false}
            />
          )}
        </div>
      </div>

      {/* Right: Live Email-Safe Preview + Test Email */}
      <div className="xl:col-span-5 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-[#0F294A]">
              Live Email Preview
            </span>

            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`p-1.5 rounded ${
                    previewDevice === 'desktop'
                      ? 'bg-[#0F294A] text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Desktop Preview"
                >
                  <Monitor className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`p-1.5 rounded ${
                    previewDevice === 'mobile'
                      ? 'bg-[#0F294A] text-white'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="Mobile Preview"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Recipient switcher */}
          {validRecipients.length > 0 && (
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-white text-xs">
              <span className="text-slate-500 font-medium shrink-0">Preview as:</span>
              <div className="flex items-center gap-1 flex-1 min-w-0">
                <button
                  type="button"
                  disabled={selectedRecipientIdx <= 0}
                  onClick={() => setSelectedRecipientIdx((i) => Math.max(0, i - 1))}
                  className="p-1 rounded border border-slate-200 disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <select
                  value={selectedRecipientIdx}
                  onChange={(e) => setSelectedRecipientIdx(Number(e.target.value))}
                  className="flex-1 min-w-0 px-2 py-1 rounded border border-slate-200 text-xs truncate"
                >
                  {validRecipients.map((r, i) => (
                    <option key={r.id} value={i}>
                      {r.name || r.email} ({r.email})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={selectedRecipientIdx >= validRecipients.length - 1}
                  onClick={() =>
                    setSelectedRecipientIdx((i) => Math.min(validRecipients.length - 1, i + 1))
                  }
                  className="p-1 rounded border border-slate-200 disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Missing Placeholder Warnings */}
          {placeholderAnalysis &&
            (placeholderAnalysis.unmappedPlaceholders.length > 0 ||
              placeholderAnalysis.emptyValueWarnings.length > 0) && (
              <div className="mx-4 mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Placeholder Warning</span>
                </div>
                {placeholderAnalysis.unmappedPlaceholders.length > 0 && (
                  <div>
                    Missing spreadsheet column(s) for:{' '}
                    <strong>
                      {placeholderAnalysis.unmappedPlaceholders.map((p) => `{{${p}}}`).join(', ')}
                    </strong>
                  </div>
                )}
                {placeholderAnalysis.emptyValueWarnings.map((w) => (
                  <div key={w.placeholder}>
                    <strong>{`{{${w.placeholder}}}`}</strong> is empty for {w.missingCount}{' '}
                    recipient(s).
                  </div>
                ))}
              </div>
            )}

          <div className="px-4 py-2.5 border-b border-slate-100 text-xs">
            <span className="text-slate-500">Subject: </span>
            <span className="font-semibold text-[#0F294A]">{renderedSubject || '(No Subject)'}</span>
          </div>

          <div className="p-4 bg-slate-100 flex justify-center overflow-auto">
            <iframe
              title="Email Preview"
              sandbox=""
              srcDoc={previewHtml}
              className={`bg-white border border-slate-200 rounded-xl shadow-xs transition-all ${
                previewDevice === 'mobile' ? 'w-[375px] h-[460px]' : 'w-full h-[460px]'
              }`}
            />
          </div>
        </div>

        {/* Send Test Email Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
          <div className="text-xs font-bold uppercase tracking-wide text-[#0F294A]">
            Send Test Email via Gmail API
          </div>
          <div className="flex gap-2">
            <input
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="administrator@example.com"
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="button"
              disabled={sendingTest || !testEmail.trim()}
              onClick={() => void handleSendTestEmail()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F294A] text-white text-xs font-semibold hover:bg-[#163866] disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sendingTest ? 'Sending...' : 'Send Test'}</span>
            </button>
          </div>
          {testFeedback && (
            <div
              className={`p-2.5 rounded-lg text-xs ${
                testFeedback.type === 'ok'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {testFeedback.text}
            </div>
          )}
        </div>
      </div>

      {/* Insert Link Modal */}
      {showLinkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full space-y-4">
            <h3 className="text-sm font-bold text-[#0F294A]">Insert Hyperlink</h3>
            <input
              value={linkText}
              onChange={(e) => setLinkText(e.target.value)}
              placeholder="Link Label"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
            <input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowLinkModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  insertHtmlSnippet(
                    `<a href="${linkUrl}" style="color: #0d9488; text-decoration: underline;">${linkText}</a>`
                  );
                  setShowLinkModal(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-semibold"
              >
                Insert
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Insert Button Modal */}
      {showButtonModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#0F294A]">Insert Email-Safe CTA Button</h3>
            <input
              value={btnLabel}
              onChange={(e) => setBtnLabel(e.target.value)}
              placeholder="Button Label"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
            <input
              value={btnUrl}
              onChange={(e) => setBtnUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
            <div className="flex items-center gap-4 text-xs">
              <label className="flex items-center gap-2">
                Button Color
                <input
                  type="color"
                  value={btnColor}
                  onChange={(e) => setBtnColor(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2">
                Text Color
                <input
                  type="color"
                  value={btnTextColor}
                  onChange={(e) => setBtnTextColor(e.target.value)}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowButtonModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  insertHtmlSnippet(
                    `<p style="margin: 16px 0;"><a href="${btnUrl}" style="display: inline-block; padding: 12px 24px; background-color: ${btnColor}; color: ${btnTextColor}; text-decoration: none; font-weight: 700; border-radius: 6px;">${btnLabel}</a></p>`
                  );
                  setShowButtonModal(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0D9488] text-white text-xs font-semibold"
              >
                Insert Button
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Insert Image / Logo Modal */}
      {showImageModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full space-y-3">
            <h3 className="text-sm font-bold text-[#0F294A]">Insert Image or Logo</h3>
            <button
              type="button"
              onClick={() => {
                void fetch('/sendora-logo.png')
                  .then((r) => r.blob())
                  .then((blob) => {
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') {
                        setImgUrl(reader.result);
                        setImgAlt('Sendora — Send Smarter. Reach Further.');
                        setImgWidth('200');
                      }
                    };
                    reader.readAsDataURL(blob);
                  });
              }}
              className="w-full py-2 px-3 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100"
            >
              Use Official Sendora Logo
            </button>
            <input
              value={imgUrl}
              onChange={(e) => setImgUrl(e.target.value)}
              placeholder="Image URL (https://...)"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
            />
            <div className="text-[11px] text-slate-500">
              Or upload a small logo file (&lt;400 KB):
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImageFile(f);
                }}
                className="block mt-1 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                value={imgAlt}
                onChange={(e) => setImgAlt(e.target.value)}
                placeholder="Alt text"
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs"
              />
              <input
                value={imgWidth}
                onChange={(e) => setImgWidth(e.target.value)}
                placeholder="Width px (e.g. 180)"
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowImageModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!imgUrl.trim()}
                onClick={() => {
                  insertHtmlSnippet(
                    `<p style="margin: 12px 0;"><img src="${imgUrl}" alt="${imgAlt}" width="${imgWidth}" style="max-width: 100%; height: auto; border: 0;" /></p>`
                  );
                  setShowImageModal(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-semibold disabled:opacity-50"
              >
                Insert Image
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
