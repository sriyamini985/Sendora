import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Eye,
  Plus,
  Save,
  Search,
  Trash2,
  AlertCircle,
  CopyCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { ColumnMapping, RecipientList, RecipientRow } from '../../types';
import { SpreadsheetUploader } from './SpreadsheetUploader';
import { ConfirmModal } from '../common/ConfirmModal';

interface RecipientsPageProps {
  selectedListId?: string;
  onSelectListId?: (listId: string) => void;
  embedded?: boolean;
}

const PAGE_SIZE = 25;

export const RecipientsPage: React.FC<RecipientsPageProps> = ({
  selectedListId,
  onSelectListId,
  embedded = false,
}) => {
  const [lists, setLists] = useState<RecipientList[]>([]);
  const [activeList, setActiveList] = useState<RecipientList | null>(null);
  const [recipients, setRecipients] = useState<RecipientRow[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({
    name: '',
    email: '',
    college: '',
    event: '',
    registrationId: '',
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'valid' | 'invalid' | 'duplicate'>('all');
  const [page, setPage] = useState(1);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    college: '',
    event: '',
    registrationId: '',
  });
  const [rawPreviewRow, setRawPreviewRow] = useState<RecipientRow | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    email: '',
    college: '',
    event: '',
    registrationId: '',
  });
  const [deleteListConfirmOpen, setDeleteListConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadListDetail = useCallback(async (listId: string) => {
    const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
      `/recipients/lists/${listId}`
    );
    setActiveList(res.list);
    setRecipients(res.recipients);
    setMapping(res.list.column_mapping);
    setSelectedIds(new Set());
    setPage(1);
  }, []);

  const loadLists = useCallback(async () => {
    const res = await apiRequest<{ lists: RecipientList[] }>('/recipients/lists');
    setLists(res.lists);
    const targetId = selectedListId || res.lists[0]?.id;
    if (targetId) {
      await loadListDetail(targetId);
    }
  }, [loadListDetail, selectedListId]);

  useEffect(() => {
    void loadLists();
  }, [loadLists]);

  const handleUploaded = (list: RecipientList, rows: RecipientRow[]) => {
    setLists((prev) => [list, ...prev]);
    setActiveList(list);
    setRecipients(rows);
    setMapping(list.column_mapping);
    setSelectedIds(new Set());
    setPage(1);
    onSelectListId?.(list.id);
    setMessage(`Uploaded "${list.source_filename}" (${list.total_rows} rows).`);
  };

  const handleApplyMapping = async () => {
    if (!activeList) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
        `/recipients/lists/${activeList.id}/mapping`,
        {
          method: 'PUT',
          body: JSON.stringify(mapping),
        }
      );
      setActiveList(res.list);
      setRecipients(res.recipients);
      setLists((prev) => prev.map((l) => (l.id === res.list.id ? res.list : l)));
      setMessage('Column mapping updated and all rows re-validated.');
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (row: RecipientRow) => {
    setEditingRowId(row.id);
    setEditForm({
      name: row.name,
      email: row.email,
      college: row.college,
      event: row.event,
      registrationId: row.registration_id,
    });
  };

  const saveEdit = async (recipientId: string) => {
    if (!activeList) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
        `/recipients/lists/${activeList.id}/rows/${recipientId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(editForm),
        }
      );
      setActiveList(res.list);
      setRecipients(res.recipients);
      setEditingRowId(null);
      setLists((prev) => prev.map((l) => (l.id === res.list.id ? res.list : l)));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSelected = async () => {
    if (!activeList || selectedIds.size === 0) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
        `/recipients/lists/${activeList.id}/delete-rows`,
        {
          method: 'POST',
          body: JSON.stringify({ recipientIds: Array.from(selectedIds) }),
        }
      );
      setActiveList(res.list);
      setRecipients(res.recipients);
      setSelectedIds(new Set());
      setLists((prev) => prev.map((l) => (l.id === res.list.id ? res.list : l)));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSingleRow = async (recipientId: string) => {
    if (!activeList) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
        `/recipients/lists/${activeList.id}/delete-rows`,
        {
          method: 'POST',
          body: JSON.stringify({ recipientIds: [recipientId] }),
        }
      );
      setActiveList(res.list);
      setRecipients(res.recipients);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(recipientId);
        return next;
      });
      setLists((prev) => prev.map((l) => (l.id === res.list.id ? res.list : l)));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete recipient');
    } finally {
      setBusy(false);
    }
  };

  const handleAddRecipient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeList) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
        `/recipients/lists/${activeList.id}/rows`,
        {
          method: 'POST',
          body: JSON.stringify(addForm),
        }
      );
      setActiveList(res.list);
      setRecipients(res.recipients);
      setLists((prev) => prev.map((l) => (l.id === res.list.id ? res.list : l)));
      setAddForm({ name: '', email: '', college: '', event: '', registrationId: '' });
      setAddModalOpen(false);
      setMessage('Recipient added and validated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add recipient');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteList = async () => {
    if (!activeList) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await apiRequest(`/recipients/lists/${activeList.id}`, { method: 'DELETE' });
      const remaining = lists.filter((l) => l.id !== activeList.id);
      setLists(remaining);
      setDeleteListConfirmOpen(false);
      if (remaining.length > 0) {
        onSelectListId?.(remaining[0].id);
        await loadListDetail(remaining[0].id);
      } else {
        setActiveList(null);
        setRecipients([]);
      }
      setMessage('Recipient list deleted.');
    } catch (err) {
      setDeleteListConfirmOpen(false);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete list');
    } finally {
      setBusy(false);
    }
  };

  const handleCleanup = async (mode: 'invalid' | 'duplicate' | 'both') => {
    if (!activeList) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ list: RecipientList; recipients: RecipientRow[] }>(
        `/recipients/lists/${activeList.id}/cleanup`,
        {
          method: 'POST',
          body: JSON.stringify({ mode }),
        }
      );
      setActiveList(res.list);
      setRecipients(res.recipients);
      setSelectedIds(new Set());
      setLists((prev) => prev.map((l) => (l.id === res.list.id ? res.list : l)));
      setMessage('Recipient list cleaned and re-validated.');
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipients.filter((r) => {
      if (statusFilter === 'valid' && (!r.is_valid || r.is_duplicate)) return false;
      if (statusFilter === 'invalid' && r.is_valid) return false;
      if (statusFilter === 'duplicate' && !r.is_duplicate) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.college.toLowerCase().includes(q) ||
        r.event.toLowerCase().includes(q) ||
        r.registration_id.toLowerCase().includes(q)
      );
    });
  }, [recipients, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pagedRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggleSelectAllOnPage = () => {
    const next = new Set(selectedIds);
    const allSelected = pagedRows.length > 0 && pagedRows.every((r) => next.has(r.id));
    for (const r of pagedRows) {
      if (allSelected) next.delete(r.id);
      else next.add(r.id);
    }
    setSelectedIds(next);
  };

  return (
    <div className="space-y-6">
      <SpreadsheetUploader onUploaded={handleUploaded} />

      {message && (
        <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-800 text-xs font-medium flex items-center justify-between">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* List Selector & Stats */}
      {lists.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex-1">
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
                Active Recipient List
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={activeList?.id ?? ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    onSelectListId?.(id);
                    void loadListDetail(id);
                  }}
                  className="w-full md:max-w-md px-3.5 py-2 rounded-xl border border-slate-200 text-sm font-medium text-[#0F294A]"
                >
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.valid_count} valid / {l.total_rows} total — {l.source_filename})
                    </option>
                  ))}
                </select>
                {activeList && !embedded && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setDeleteListConfirmOpen(true)}
                    title="Delete Recipient List"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete List
                  </button>
                )}
              </div>
            </div>

            {activeList && (
              <div className="flex flex-wrap gap-2.5 text-xs">
                <div className="px-3 py-2 rounded-xl bg-slate-100 text-slate-800 font-semibold">
                  Total: {activeList.total_rows}
                </div>
                <div className="px-3 py-2 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Valid Unique: {activeList.valid_count}
                </div>
                <div className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-semibold flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Invalid: {activeList.invalid_count}
                </div>
                <div className="px-3 py-2 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 font-semibold flex items-center gap-1.5">
                  <CopyCheck className="w-3.5 h-3.5" />
                  Duplicates: {activeList.duplicate_count}
                </div>
              </div>
            )}
          </div>

          {/* Column Mapping */}
          {activeList && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#0F294A]">
                    Spreadsheet Column Mapping
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Detected columns: {activeList.headers.join(', ')}. Unmapped original columns
                    remain available as dynamic placeholders.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || !mapping.email}
                  onClick={() => void handleApplyMapping()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#0F294A] text-white text-xs font-semibold hover:bg-[#163866] disabled:opacity-50"
                >
                  Apply Mapping
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {(
                  [
                    { key: 'email', label: 'Email (Required)' },
                    { key: 'name', label: 'Name' },
                    { key: 'college', label: 'College / Institution' },
                    { key: 'event', label: 'Event' },
                    { key: 'registrationId', label: 'RegistrationID' },
                  ] as const
                ).map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      {field.label}
                    </label>
                    <select
                      value={mapping[field.key] ?? ''}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="">-- Not Mapped --</option>
                      {activeList.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filter & Cleanup Bar */}
          {activeList && (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Search recipients..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-56"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as typeof statusFilter);
                    setPage(1);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                >
                  <option value="all">All Rows ({recipients.length})</option>
                  <option value="valid">Valid Unique ({activeList.valid_count})</option>
                  <option value="invalid">Invalid Emails ({activeList.invalid_count})</option>
                  <option value="duplicate">Duplicates ({activeList.duplicate_count})</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setAddModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Recipient
                </button>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDeleteSelected()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Selected ({selectedIds.size})
                  </button>
                )}
                {activeList.invalid_count > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCleanup('invalid')}
                    className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100"
                  >
                    Remove Invalid ({activeList.invalid_count})
                  </button>
                )}
                {activeList.duplicate_count > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCleanup('duplicate')}
                    className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold hover:bg-amber-100"
                  >
                    Remove Duplicates ({activeList.duplicate_count})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Recipients Table */}
          {activeList && (
            <>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 uppercase tracking-wider border-b border-slate-200">
                      <th className="px-3 py-2.5 w-8">
                        <input
                          type="checkbox"
                          checked={
                            pagedRows.length > 0 && pagedRows.every((r) => selectedIds.has(r.id))
                          }
                          onChange={toggleSelectAllOnPage}
                        />
                      </th>
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Name</th>
                      <th className="px-3 py-2.5">Email</th>
                      <th className="px-3 py-2.5">College</th>
                      <th className="px-3 py-2.5">Event</th>
                      <th className="px-3 py-2.5">Reg ID</th>
                      <th className="px-3 py-2.5">Validation</th>
                      {!embedded && <th className="px-3 py-2.5 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedRows.map((row) => {
                      const isEditing = editingRowId === row.id;
                      return (
                        <tr
                          key={row.id}
                          className={
                            !row.is_valid
                              ? 'bg-rose-50/40'
                              : row.is_duplicate
                              ? 'bg-amber-50/40'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(row.id)}
                              onChange={() => {
                                const next = new Set(selectedIds);
                                if (next.has(row.id)) next.delete(row.id);
                                else next.add(row.id);
                                setSelectedIds(next);
                              }}
                            />
                          </td>
                          <td className="px-3 py-2.5 text-slate-400">{row.row_index}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">
                            {isEditing ? (
                              <input
                                value={editForm.name}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, name: e.target.value }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded w-32"
                              />
                            ) : (
                              row.name || <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[11px]">
                            {isEditing ? (
                              <input
                                value={editForm.email}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, email: e.target.value }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded w-44"
                              />
                            ) : (
                              row.email || <span className="text-rose-500">Missing</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {isEditing ? (
                              <input
                                value={editForm.college}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, college: e.target.value }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded w-32"
                              />
                            ) : (
                              row.college || <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {isEditing ? (
                              <input
                                value={editForm.event}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, event: e.target.value }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded w-28"
                              />
                            ) : (
                              row.event || <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {isEditing ? (
                              <input
                                value={editForm.registrationId}
                                onChange={(e) =>
                                  setEditForm((f) => ({ ...f, registrationId: e.target.value }))
                                }
                                className="px-2 py-1 border border-slate-300 rounded w-24"
                              />
                            ) : (
                              row.registration_id || <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {row.unsubscribed ? (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-semibold">
                                Unsubscribed
                              </span>
                            ) : !row.is_valid ? (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-semibold">
                                Invalid Email
                              </span>
                            ) : row.is_duplicate ? (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                                Duplicate
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 font-semibold">
                                Valid
                              </span>
                            )}
                          </td>
                          {!embedded && (
                            <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                              {isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void saveEdit(row.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-teal-600 text-white"
                                  >
                                    <Save className="w-3 h-3" />
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingRowId(null)}
                                    className="px-2 py-1 rounded bg-slate-200 text-slate-700"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => startEdit(row)}
                                    title="Edit Row"
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setRawPreviewRow(row)}
                                    title="View Original Spreadsheet Data"
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteSingleRow(row.id)}
                                    title="Delete Recipient"
                                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filtered.length)} of{' '}
                  {filtered.length} rows
                </span>
                <div className="flex items-center gap-2">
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
              </div>
            </>
          )}
        </div>
      )}

      {/* Add Recipient Modal */}
      {addModalOpen && activeList && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleAddRecipient}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F294A]">
                Add Recipient to {activeList.name}
              </h3>
              <button type="button" onClick={() => setAddModalOpen(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Full Name</label>
                <input
                  type="text"
                  value={addForm.name}
                  onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Dr. Rahul Sharma"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={addForm.email}
                  onChange={(e) => setAddForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="rahul@gmail.com"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  College / Institution
                </label>
                <input
                  type="text"
                  value={addForm.college}
                  onChange={(e) => setAddForm((f) => ({ ...f, college: e.target.value }))}
                  placeholder="ABC Medical College"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Event</label>
                  <input
                    type="text"
                    value={addForm.event}
                    onChange={(e) => setAddForm((f) => ({ ...f, event: e.target.value }))}
                    placeholder="Workshop"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Registration ID
                  </label>
                  <input
                    type="text"
                    value={addForm.registrationId}
                    onChange={(e) =>
                      setAddForm((f) => ({ ...f, registrationId: e.target.value }))
                    }
                    placeholder="BSS101"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy ? 'Adding...' : 'Add Recipient'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={deleteListConfirmOpen}
        title="Delete Recipient List?"
        description={`Delete "${activeList?.name ?? ''}" and all ${activeList?.total_rows ?? 0} recipient rows?`}
        confirmLabel="Delete List"
        danger
        busy={busy}
        onConfirm={() => void handleDeleteList()}
        onCancel={() => setDeleteListConfirmOpen(false)}
      />

      {/* Original Spreadsheet Row Data Modal */}
      {rawPreviewRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0F294A]">
                Original Spreadsheet Row #{rawPreviewRow.row_index}
              </h3>
              <button type="button" onClick={() => setRawPreviewRow(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {Object.entries(rawPreviewRow.raw_data).map(([k, v]) => (
                <div
                  key={k}
                  className="flex justify-between gap-4 py-1.5 border-b border-slate-100"
                >
                  <span className="font-semibold text-slate-600">{k}</span>
                  <span className="text-slate-900 text-right break-all">{v || '—'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
