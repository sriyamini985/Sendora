import React, { useRef, useState } from 'react';
import { FileSpreadsheet, UploadCloud } from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { RecipientList, RecipientRow } from '../../types';

interface SpreadsheetUploaderProps {
  onUploaded: (list: RecipientList, recipients: RecipientRow[]) => void;
}

export const SpreadsheetUploader: React.FC<SpreadsheetUploaderProps> = ({ onUploaded }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [listName, setListName] = useState('');
  const [consentConfirmed, setConsentConfirmed] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (file: File) => {
    setError('');
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('consentConfirmed', String(consentConfirmed));
      if (listName.trim()) {
        formData.append('name', listName.trim());
      }

      const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
        '/recipients/upload',
        {
          method: 'POST',
          body: formData,
        }
      );
      setListName('');
      onUploaded(res.list, res.recipients);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse spreadsheet');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[#0F294A] flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#0D9488]" />
            <span>Upload Excel or CSV Recipient List</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Supports <code className="bg-slate-100 px-1 rounded">.xlsx</code>,{' '}
            <code className="bg-slate-100 px-1 rounded">.xls</code>, and{' '}
            <code className="bg-slate-100 px-1 rounded">.csv</code> files (105+ recipients supported).
            Original spreadsheet columns are preserved.
          </p>
        </div>

        <input
          type="text"
          value={listName}
          onChange={(e) => setListName(e.target.value)}
          placeholder="Optional list name (e.g. Workshop Delegates)"
          className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {error}
        </div>
      )}

      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
        <input
          type="checkbox"
          checked={consentConfirmed}
          onChange={(e) => setConsentConfirmed(e.target.checked)}
        />
        <span>
          I confirm these contacts have consented or have an authorized relationship to receive
          emails (anti-spam compliance).
        </span>
      </label>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files[0];
          if (file) void handleFile(file);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors ${
          dragOver
            ? 'border-[#0D9488] bg-teal-50/50'
            : 'border-slate-200 hover:border-[#0D9488] hover:bg-slate-50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
        />
        <UploadCloud className="w-10 h-10 text-[#0D9488] mx-auto mb-3" />
        <div className="text-sm font-semibold text-[#0F294A]">
          {uploading ? 'Parsing and validating spreadsheet...' : 'Drop spreadsheet here or click to browse'}
        </div>
        <div className="text-xs text-slate-500 mt-1">
          Example columns: Name, Email, College, Event, RegistrationID
        </div>
      </div>
    </div>
  );
};
