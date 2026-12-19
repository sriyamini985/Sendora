import React, { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { EmailTemplate } from '../../types';
import { EmailEditor } from './EmailEditor';

const STARTER_BODY = `<h2 style="margin: 0 0 12px 0; color: #0f294a;">Dear {{Name}},</h2>
<p style="margin: 0 0 12px 0;">Thank you for registering from <strong>{{College}}</strong> for <strong>{{Event}}</strong>.</p>
<p style="margin: 0 0 12px 0;">Your Registration ID is <strong>{{RegistrationID}}</strong>.</p>`;

export const TemplatesPage: React.FC = () => {
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string>('new');
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyHtml, setBodyHtml] = useState(STARTER_BODY);
  const [backgroundColor, setBackgroundColor] = useState('#f1f5f9');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadTemplates = async () => {
    const res = await apiRequest<{ templates: EmailTemplate[] }>('/templates');
    setTemplates(res.templates);
    if (res.templates.length > 0 && selectedId === 'new' && !name) {
      selectTemplate(res.templates[0]);
    }
  };

  useEffect(() => {
    void loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectTemplate = (t: EmailTemplate) => {
    setSelectedId(t.id);
    setName(t.name);
    setSubject(t.subject);
    setBodyHtml(t.body_html);
    setBackgroundColor(String(t.design_json?.backgroundColor ?? '#f1f5f9'));
    setFeedback('');
  };

  const handleNew = () => {
    setSelectedId('new');
    setName('New Society Template');
    setSubject('Brain & Spine Society — {{Event}} Update');
    setBodyHtml(STARTER_BODY);
    setBackgroundColor('#f1f5f9');
    setFeedback('');
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback('');
    try {
      if (selectedId === 'new') {
        const res = await apiRequest<{ template: EmailTemplate }>('/templates', {
          method: 'POST',
          body: JSON.stringify({
            name,
            subject,
            bodyHtml,
            designJson: { backgroundColor },
          }),
        });
        setTemplates((prev) => [res.template, ...prev]);
        setSelectedId(res.template.id);
        setFeedback('Template created.');
      } else {
        const res = await apiRequest<{ template: EmailTemplate }>(`/templates/${selectedId}`, {
          method: 'PUT',
          body: JSON.stringify({
            name,
            subject,
            bodyHtml,
            designJson: { backgroundColor },
          }),
        });
        setTemplates((prev) => prev.map((t) => (t.id === res.template.id ? res.template : t)));
        setFeedback('Template updated.');
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/templates/${id}`, { method: 'DELETE' });
    const next = templates.filter((t) => t.id !== id);
    setTemplates(next);
    if (next.length > 0) selectTemplate(next[0]);
    else handleNew();
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedId}
            onChange={(e) => {
              const id = e.target.value;
              if (id === 'new') handleNew();
              else {
                const found = templates.find((t) => t.id === id);
                if (found) selectTemplate(found);
              }
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-[#0F294A]"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="new">+ New Template</option>
          </select>

          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Template Name"
            className="px-3.5 py-2 rounded-xl border border-slate-200 text-sm w-64"
          />
        </div>

        <div className="flex items-center gap-2">
          {feedback && (
            <span className="text-xs font-semibold text-teal-700 mr-2">{feedback}</span>
          )}
          <button
            type="button"
            onClick={handleNew}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="w-3.5 h-3.5" />
            New
          </button>
          {selectedId !== 'new' && (
            <button
              type="button"
              onClick={() => void handleDelete(selectedId)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-xs font-semibold text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
          <button
            type="button"
            disabled={saving || !name.trim() || !subject.trim()}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Template'}
          </button>
        </div>
      </div>

      <EmailEditor
        subject={subject}
        bodyHtml={bodyHtml}
        backgroundColor={backgroundColor}
        onChangeSubject={setSubject}
        onChangeBodyHtml={setBodyHtml}
        onChangeBackgroundColor={setBackgroundColor}
      />
    </div>
  );
};
