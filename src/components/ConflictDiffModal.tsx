import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitMerge,
  Loader2,
  Server,
  Smartphone,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError } from '../lib/api.ts';
import {
  buildMergedRecord,
  buildSyncQueueKey,
  computeRecordFieldDiffs,
  formatDiffValue,
  getCollectionLabel,
  type SyncConflictItem,
  type SyncResolutionChoice,
  type SyncResolutionPayload,
  type SyncResolveResponsePayload,
} from '../shared/offlineSync.ts';

interface ConflictDiffModalProps {
  open: boolean;
  projectId: string;
  conflicts: SyncConflictItem[];
  onClose: () => void;
  onResolved: (result: SyncResolveResponsePayload, resolvedQueueIds: string[]) => void;
}

interface RecordResolutionDraft {
  choice: SyncResolutionChoice;
  fieldPicks: Record<string, 'server' | 'client'>;
}

function getConflictKey(item: SyncConflictItem): string {
  return buildSyncQueueKey(item.collection, item.recordId);
}

function summarizeRecordIdentity(item: SyncConflictItem, isFa: boolean): string {
  const src =
    (item.clientData && typeof item.clientData === 'object' ? (item.clientData as Record<string, unknown>) : null) ||
    (item.serverData && typeof item.serverData === 'object' ? (item.serverData as Record<string, unknown>) : null) ||
    {};

  const parts: string[] = [];
  const pk = src.packingListNo || src.shipmentNo;
  const pkg = src.packageNo;
  const docNo = src.mivNo || src.gcvNo || src.bmrNo || src.minutesNo || src.reportNo || src.invitationNo || src.docNo;
  const tag = src.tagNo || src.partNo || src.materialCode;

  if (pk) parts.push(`${isFa ? 'پکینگ' : 'PL'}: ${String(pk)}`);
  if (pkg) parts.push(`${isFa ? 'بسته' : 'Pkg'}: ${String(pkg)}`);
  if (docNo) parts.push(`${isFa ? 'سند' : 'Doc'}: ${String(docNo)}`);
  if (tag) parts.push(String(tag));

  return parts.length > 0 ? parts.join(' · ') : item.recordId;
}

export const ConflictDiffModal: React.FC<ConflictDiffModalProps> = ({
  open,
  projectId,
  conflicts,
  onClose,
  onResolved,
}) => {
  const { prefs, notify } = useApp();
  const isFa = prefs.language === 'fa';

  const [drafts, setDrafts] = useState<Record<string, RecordResolutionDraft>>({});
  const [expandedSameMap, setExpandedSameMap] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState('');

  const computedDiffsMap = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeRecordFieldDiffs>> = {};
    for (const conflict of conflicts) {
      map[getConflictKey(conflict)] = computeRecordFieldDiffs(
        conflict.serverData,
        conflict.clientData,
        isFa,
      );
    }
    return map;
  }, [conflicts, isFa]);

  if (!open || conflicts.length === 0) return null;

  const getDraft = (conflict: SyncConflictItem): RecordResolutionDraft | null => {
    return drafts[getConflictKey(conflict)] || null;
  };

  const setRecordChoice = (conflict: SyncConflictItem, choice: 'use_server' | 'use_client') => {
    const key = getConflictKey(conflict);
    const diffs = computedDiffsMap[key] || [];
    const picks: Record<string, 'server' | 'client'> = {};
    for (const d of diffs) {
      if (d.status !== 'same') {
        picks[d.field] = choice === 'use_server' ? 'server' : 'client';
      }
    }
    setDrafts((prev) => ({
      ...prev,
      [key]: { choice, fieldPicks: picks },
    }));
    setErrorText('');
  };

  const toggleFieldPick = (
    conflict: SyncConflictItem,
    field: string,
    side: 'server' | 'client',
  ) => {
    const key = getConflictKey(conflict);
    const diffs = computedDiffsMap[key] || [];
    const current = drafts[key];
    const basePicks: Record<string, 'server' | 'client'> = { ...(current?.fieldPicks || {}) };

    // Initialize any unset diff fields from current choice (or server by default)
    for (const d of diffs) {
      if (d.status !== 'same' && !basePicks[d.field]) {
        basePicks[d.field] = current?.choice === 'use_client' ? 'client' : 'server';
      }
    }
    basePicks[field] = side;

    const diffFields = diffs.filter((d) => d.status !== 'same').map((d) => d.field);
    const allServer = diffFields.length > 0 && diffFields.every((f) => basePicks[f] === 'server');
    const allClient = diffFields.length > 0 && diffFields.every((f) => basePicks[f] === 'client');

    const nextChoice: SyncResolutionChoice = allServer
      ? 'use_server'
      : allClient
        ? 'use_client'
        : 'use_merged';

    setDrafts((prev) => ({
      ...prev,
      [key]: { choice: nextChoice, fieldPicks: basePicks },
    }));
    setErrorText('');
  };

  const selectAll = (choice: 'use_server' | 'use_client') => {
    const next: Record<string, RecordResolutionDraft> = {};
    for (const conflict of conflicts) {
      const key = getConflictKey(conflict);
      const diffs = computedDiffsMap[key] || [];
      const picks: Record<string, 'server' | 'client'> = {};
      for (const d of diffs) {
        if (d.status !== 'same') {
          picks[d.field] = choice === 'use_server' ? 'server' : 'client';
        }
      }
      next[key] = { choice, fieldPicks: picks };
    }
    setDrafts(next);
    setErrorText('');
  };

  const decidedCount = conflicts.filter((c) => Boolean(drafts[getConflictKey(c)])).length;
  const allDecided = decidedCount === conflicts.length;

  const handleSubmitResolutions = async () => {
    if (!allDecided) {
      setErrorText(
        isFa
          ? 'لطفاً برای همه رکوردهای دارای تعارض، نسخه مورد نظر را انتخاب کنید.'
          : 'Please choose a resolution for every conflicting record.',
      );
      return;
    }

    setSubmitting(true);
    setErrorText('');
    try {
      const resolutions: SyncResolutionPayload[] = conflicts.map((conflict) => {
        const key = getConflictKey(conflict);
        const draft = drafts[key];
        if (draft.choice === 'use_server') {
          return {
            collection: conflict.collection,
            recordId: conflict.recordId,
            choice: 'use_server',
            expectedServerVersion: conflict.serverVersion,
          };
        }
        if (draft.choice === 'use_client') {
          if (conflict.clientData === undefined || conflict.clientData === null) {
            return {
              collection: conflict.collection,
              recordId: conflict.recordId,
              choice: 'delete',
              expectedServerVersion: conflict.serverVersion,
            };
          }
          return {
            collection: conflict.collection,
            recordId: conflict.recordId,
            choice: 'use_client',
            expectedServerVersion: conflict.serverVersion,
            data: conflict.clientData,
          };
        }
        const merged = buildMergedRecord(
          conflict.serverData,
          conflict.clientData,
          draft.fieldPicks,
        );
        return {
          collection: conflict.collection,
          recordId: conflict.recordId,
          choice: 'use_merged',
          expectedServerVersion: conflict.serverVersion,
          data: merged,
        };
      });

      const res = await apiRequest<SyncResolveResponsePayload>(
        `/api/sync/${encodeURIComponent(projectId)}/resolve`,
        {
          method: 'POST',
          headers: { 'X-Samaan-Project': projectId },
          body: JSON.stringify({ resolutions }),
        },
      );

      const resolvedQueueIds = (res.resolved || []).map((item) =>
        buildSyncQueueKey(item.collection, item.recordId),
      );
      onResolved(res, resolvedQueueIds);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : isFa
            ? 'خطا در ثبت تصمیم‌های رفع تعارض.'
            : 'Failed to submit conflict resolutions.';
      setErrorText(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      dir={isFa ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-5 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-diff-modal-title"
      data-testid="conflict-diff-modal"
    >
      <div className="w-full max-w-5xl max-h-[92vh] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <GitMerge className="w-5 h-5" />
            </div>
            <div>
              <h2 id="conflict-diff-modal-title" className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                {isFa
                  ? `رفع دستی تعارض همگام‌سازی (${conflicts.length.toLocaleString('fa-IR')} رکورد)`
                  : `Manual Sync Conflict Resolution (${conflicts.length} record${conflicts.length > 1 ? 's' : ''})`}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {isFa
                  ? 'نسخه سرور و نسخه آفلاین شما در فیلدهای زیر تفاوت دارند. برای هر رکورد نسخه مورد نظر را انتخاب کنید یا روی هر فیلد برای ترکیب دستی کلیک نمایید.'
                  : 'Server and offline copies differ below. Pick a version per record, or click individual fields to merge.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => selectAll('use_server')}
              className="h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)]"
            >
              {isFa ? 'انتخاب همه: نسخه سرور' : 'All: Keep Server'}
            </button>
            <button
              type="button"
              onClick={() => selectAll('use_client')}
              className="h-8 px-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-contrast)] text-xs font-semibold text-[var(--accent-primary)] transition-colors"
            >
              {isFa ? 'انتخاب همه: نسخه من' : 'All: Apply Mine'}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              aria-label={isFa ? 'بستن پنجره تعارض' : 'Close conflict modal'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Conflict Cards Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 bg-[var(--bg-canvas)]/50">
          {conflicts.map((conflict, idx) => {
            const key = getConflictKey(conflict);
            const diffs = computedDiffsMap[key] || [];
            const changedDiffs = diffs.filter((d) => d.status !== 'same');
            const sameDiffs = diffs.filter((d) => d.status === 'same');
            const draft = getDraft(conflict);
            const showSame = Boolean(expandedSameMap[key]);
            const visibleDiffs = showSame ? diffs : changedDiffs.length > 0 ? changedDiffs : diffs;

            return (
              <div
                key={key}
                data-testid={`conflict-card-${conflict.recordId}`}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs overflow-hidden"
              >
                {/* Record Card Header + Decision Buttons */}
                <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] tabular-nums">
                        #{isFa ? (idx + 1).toLocaleString('fa-IR') : idx + 1}
                      </span>
                      <span className="text-[var(--accent-primary)]">
                        {getCollectionLabel(conflict.collection, isFa)}
                      </span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="bidi-plaintext truncate">{summarizeRecordIdentity(conflict, isFa)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)] tabular-nums">
                      <span>
                        {isFa
                          ? `نسخه سرور: v${conflict.serverVersion.toLocaleString('fa-IR')}`
                          : `Server: v${conflict.serverVersion}`}
                      </span>
                      <span>
                        {isFa
                          ? `نسخه مبنای آفلاین شما: v${conflict.clientVersion.toLocaleString('fa-IR')}`
                          : `Your base: v${conflict.clientVersion}`}
                      </span>
                      <span className="text-amber-700 dark:text-amber-300 font-semibold">
                        {isFa
                          ? `${changedDiffs.length.toLocaleString('fa-IR')} فیلد متفاوت`
                          : `${changedDiffs.length} differing field(s)`}
                      </span>
                      {draft?.choice === 'use_merged' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold">
                          {isFa ? 'ترکیب دستی فیلدها' : 'Custom Field Merge'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Per-record required action buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setRecordChoice(conflict, 'use_server')}
                      className={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        draft?.choice === 'use_server'
                          ? 'border-sky-600 bg-sky-600 text-white shadow-xs'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {draft?.choice === 'use_server' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Server className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      )}
                      <span>{isFa ? 'نگهداری نسخه سرور' : 'Keep Server Version'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setRecordChoice(conflict, 'use_client')}
                      className={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                        draft?.choice === 'use_client'
                          ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {draft?.choice === 'use_client' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Smartphone className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      )}
                      <span>{isFa ? 'اعمال نسخه من' : 'Apply My Version'}</span>
                    </button>
                  </div>
                </div>

                {/* Deleted-side notice if applicable */}
                {(conflict.serverDeleted || conflict.clientData === undefined || conflict.clientData === null) && (
                  <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/25 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {conflict.serverDeleted
                        ? isFa
                          ? 'این رکورد روی سرور حذف شده است، اما در نسخه آفلاین شما ویرایش شده است.'
                          : 'This record was deleted on the server, while modified in your offline copy.'
                        : isFa
                          ? 'شما این رکورد را به‌صورت آفلاین حذف کرده‌اید، اما روی سرور تغییر کرده است.'
                          : 'You deleted this record offline, while it was updated on the server.'}
                    </span>
                  </div>
                )}

                {/* Side-by-side Diff Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
                        <th className="py-2 px-3 text-start font-semibold w-44">
                          {isFa ? 'نام فیلد' : 'Field'}
                        </th>
                        <th className="py-2 px-3 text-start font-semibold w-[40%]">
                          <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                            <Server className="w-3.5 h-3.5" />
                            <span>{isFa ? 'نسخه سرور' : 'Server Version'}</span>
                          </span>
                        </th>
                        <th className="py-2 px-3 text-start font-semibold w-[40%]">
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>{isFa ? 'نسخه آفلاین شما' : 'Your Offline Version'}</span>
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {visibleDiffs.map((diff) => {
                        const isDiff = diff.status !== 'same';
                        const pickedSide = draft?.fieldPicks?.[diff.field]
                          || (draft?.choice === 'use_server' ? 'server' : draft?.choice === 'use_client' ? 'client' : undefined);

                        const rowHighlight =
                          diff.status === 'changed'
                            ? 'bg-amber-500/8'
                            : diff.status === 'added'
                              ? 'bg-emerald-500/8'
                              : diff.status === 'removed'
                                ? 'bg-rose-500/8'
                                : '';

                        return (
                          <tr key={diff.field} className={rowHighlight}>
                            <td className="py-2 px-3 font-semibold text-[var(--text-primary)] align-top">
                              <div className="flex items-center gap-1.5">
                                {isDiff && (
                                  <span
                                    className={`w-2 h-2 rounded-full shrink-0 ${
                                      diff.status === 'changed'
                                        ? 'bg-amber-500'
                                        : diff.status === 'added'
                                          ? 'bg-emerald-500'
                                          : 'bg-rose-500'
                                    }`}
                                  />
                                )}
                                <span>{isFa ? diff.labelFa : diff.labelEn}</span>
                              </div>
                            </td>

                            {/* Server Value Cell */}
                            <td className="py-1.5 px-2.5 align-top">
                              {isDiff ? (
                                <button
                                  type="button"
                                  onClick={() => toggleFieldPick(conflict, diff.field, 'server')}
                                  className={`w-full text-start px-2.5 py-1.5 rounded-lg border transition-colors bidi-plaintext ${
                                    pickedSide === 'server'
                                      ? 'border-sky-600 bg-sky-500/15 text-[var(--text-primary)] font-semibold ring-1 ring-sky-500/30'
                                      : 'border-transparent hover:border-sky-500/40 bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                                  }`}
                                  title={isFa ? 'انتخاب مقدار نسخه سرور برای این فیلد' : 'Pick server value for this field'}
                                >
                                  {formatDiffValue(diff.serverValue, isFa)}
                                </button>
                              ) : (
                                <div className="px-2.5 py-1.5 text-[var(--text-muted)] bidi-plaintext">
                                  {formatDiffValue(diff.serverValue, isFa)}
                                </div>
                              )}
                            </td>

                            {/* Client Offline Value Cell */}
                            <td className="py-1.5 px-2.5 align-top">
                              {isDiff ? (
                                <button
                                  type="button"
                                  onClick={() => toggleFieldPick(conflict, diff.field, 'client')}
                                  className={`w-full text-start px-2.5 py-1.5 rounded-lg border transition-colors bidi-plaintext ${
                                    pickedSide === 'client'
                                      ? 'border-emerald-600 bg-emerald-500/15 text-[var(--text-primary)] font-semibold ring-1 ring-emerald-500/30'
                                      : 'border-transparent hover:border-emerald-500/40 bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                                  }`}
                                  title={isFa ? 'انتخاب مقدار نسخه آفلاین برای این فیلد' : 'Pick your offline value for this field'}
                                >
                                  {formatDiffValue(diff.clientValue, isFa)}
                                </button>
                              ) : (
                                <div className="px-2.5 py-1.5 text-[var(--text-muted)] bidi-plaintext">
                                  {formatDiffValue(diff.clientValue, isFa)}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Toggle identical fields */}
                {sameDiffs.length > 0 && changedDiffs.length > 0 && (
                  <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSameMap((prev) => ({ ...prev, [key]: !prev[key] }))
                      }
                      className="text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--accent-primary)] inline-flex items-center gap-1"
                    >
                      {showSame ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      <span>
                        {showSame
                          ? isFa
                            ? 'مخفی کردن فیلدهای یکسان'
                            : 'Hide unchanged fields'
                          : isFa
                            ? `نمایش ${sameDiffs.length.toLocaleString('fa-IR')} فیلد یکسان`
                            : `Show ${sameDiffs.length} unchanged field(s)`}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs">
            {errorText ? (
              <span className="text-[var(--status-danger)] font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorText}</span>
              </span>
            ) : (
              <span className="text-[var(--text-secondary)] tabular-nums">
                {isFa
                  ? `تصمیم‌گیری‌شده: ${decidedCount.toLocaleString('fa-IR')} از ${conflicts.length.toLocaleString('fa-IR')} رکورد`
                  : `Resolved: ${decidedCount} of ${conflicts.length} record(s)`}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-9 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)]"
            >
              {isFa ? 'انصراف' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={submitting || !allDecided}
              onClick={() => void handleSubmitResolutions()}
              data-testid="conflict-resolve-submit"
              className="h-9 px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-2 disabled:opacity-50 shadow-sm"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {submitting
                  ? isFa
                    ? 'در حال ثبت و همگام‌سازی...'
                    : 'Applying resolutions...'
                  : isFa
                    ? 'ثبت نهایی رفع تعارض‌ها'
                    : 'Commit Conflict Resolutions'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
