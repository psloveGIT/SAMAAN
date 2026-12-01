import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GitMerge,
  Loader2,
  Server,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError } from '../lib/api.ts';
import {
  buildMergedRecord,
  buildSyncQueueKey,
  computeRecordFieldDiffs,
  formatDiffValue,
  formatEditorAttribution,
  getCollectionLabel,
  type ConflictFieldDiff,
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
  onResolved: (
    result: SyncResolveResponsePayload,
    resolvedQueueIds: string[],
    submittedConflictKeys: string[],
  ) => void;
}

interface RecordResolutionDraft {
  /** Explicitly chosen whole-record mode (only set when user picks a record button or all fields) */
  choice?: SyncResolutionChoice;
  /** Per-field explicit choices; conflicting fields remain undefined until user selects */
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
  const docNo =
    src.mivNo ||
    src.gcvNo ||
    src.bmrNo ||
    src.minutesNo ||
    src.reportNo ||
    src.invitationNo ||
    src.receiptNo ||
    src.docNo;
  const tag = src.tagNo || src.partNo || src.materialCode || src.itemCode || src.mtoCode;
  const title = src.description || src.formTitle || src.name;

  if (pk) parts.push(`${isFa ? 'پکینگ' : 'PL'}: ${String(pk)}`);
  if (pkg) parts.push(`${isFa ? 'بسته' : 'Pkg'}: ${String(pkg)}`);
  if (docNo) parts.push(`${isFa ? 'سند' : 'Doc'}: ${String(docNo)}`);
  if (tag) parts.push(String(tag));
  if (parts.length === 0 && title) parts.push(String(title).slice(0, 60));

  return parts.length > 0 ? parts.join(' · ') : item.recordId;
}

function buildInitialFieldPicksForConflict(diffs: ConflictFieldDiff[]): Record<string, 'server' | 'client'> {
  const picks: Record<string, 'server' | 'client'> = {};
  for (const diff of diffs) {
    // Non-overlapping auto-merged fields default to their safe non-conflicting side;
    // conflicting fields are NEVER silently pre-selected and require explicit user choice.
    if (diff.isAutoMerged && diff.autoMergedSide) {
      picks[diff.field] = diff.autoMergedSide;
    }
  }
  return picks;
}

function getEffectiveFieldPicks(
  diffs: ConflictFieldDiff[],
  draft: RecordResolutionDraft | undefined,
): Record<string, 'server' | 'client'> {
  const base = buildInitialFieldPicksForConflict(diffs);
  if (draft?.fieldPicks) {
    Object.assign(base, draft.fieldPicks);
  }
  return base;
}

function getUndecidedConflictingFields(
  conflict: SyncConflictItem,
  diffs: ConflictFieldDiff[],
  draft: RecordResolutionDraft | undefined,
): ConflictFieldDiff[] {
  const conflictingDiffs = diffs.filter((d) => d.isConflicting || (d.status !== 'same' && !d.isAutoMerged));
  if (conflictingDiffs.length === 0) {
    return [];
  }
  const effectivePicks = getEffectiveFieldPicks(diffs, draft);
  return conflictingDiffs.filter((d) => !effectivePicks[d.field]);
}

function isConflictReadyToCommit(
  conflict: SyncConflictItem,
  diffs: ConflictFieldDiff[],
  draft: RecordResolutionDraft | undefined,
): boolean {
  const isDeleteConflict =
    Boolean(conflict.serverDeleted) || conflict.clientData === undefined || conflict.clientData === null;
  if (isDeleteConflict) {
    return draft?.choice === 'use_server' || draft?.choice === 'use_client';
  }
  const conflictingDiffs = diffs.filter((d) => d.isConflicting || (d.status !== 'same' && !d.isAutoMerged));
  if (conflictingDiffs.length === 0) {
    return Boolean(draft?.choice);
  }
  return getUndecidedConflictingFields(conflict, diffs, draft).length === 0;
}

function buildResolutionPayloadForConflict(
  conflict: SyncConflictItem,
  diffs: ConflictFieldDiff[],
  draft: RecordResolutionDraft,
): SyncResolutionPayload {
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

  const effectivePicks = getEffectiveFieldPicks(diffs, draft);
  const merged = buildMergedRecord(conflict.serverData, conflict.clientData, effectivePicks);
  return {
    collection: conflict.collection,
    recordId: conflict.recordId,
    choice: 'use_merged',
    expectedServerVersion: conflict.serverVersion,
    data: merged,
  };
}

export const ConflictDiffModal: React.FC<ConflictDiffModalProps> = ({
  open,
  projectId,
  conflicts,
  onClose,
  onResolved,
}) => {
  const { user, prefs, notify, formatTimestamp } = useApp();
  const isFa = prefs.language === 'fa';

  const [drafts, setDrafts] = useState<Record<string, RecordResolutionDraft>>({});
  const [expandedSameMap, setExpandedSameMap] = useState<Record<string, boolean>>({});
  const [submittingBatch, setSubmittingBatch] = useState(false);
  const [submittingItemKey, setSubmittingItemKey] = useState<string | null>(null);
  const [errorText, setErrorText] = useState('');

  // Prune stale drafts when resolved conflicts leave the list
  useEffect(() => {
    const activeKeys = new Set(conflicts.map((c) => getConflictKey(c)));
    setDrafts((prev) => {
      const next: Record<string, RecordResolutionDraft> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (activeKeys.has(k)) {
          next[k] = v;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [conflicts]);

  const computedDiffsMap = useMemo(() => {
    const map: Record<string, ConflictFieldDiff[]> = {};
    for (const conflict of conflicts) {
      map[getConflictKey(conflict)] = computeRecordFieldDiffs(
        conflict.serverData,
        conflict.clientData,
        isFa,
        {
          baseData: conflict.baseData,
          conflictingFields: conflict.conflictingFields,
          autoMergedFields: conflict.autoMergedFields,
        },
      );
    }
    return map;
  }, [conflicts, isFa]);

  if (!open || conflicts.length === 0) return null;

  const isBusy = submittingBatch || submittingItemKey !== null;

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
    // Preserve only explicit prior picks + safe auto-merged defaults; never silently pre-pick other conflicting fields
    const nextPicks: Record<string, 'server' | 'client'> = {
      ...buildInitialFieldPicksForConflict(diffs),
      ...(current?.fieldPicks || {}),
      [field]: side,
    };

    const diffFields = diffs.filter((d) => d.status !== 'same');
    const allPicked = diffFields.length > 0 && diffFields.every((d) => Boolean(nextPicks[d.field]));
    const allServer = allPicked && diffFields.every((d) => nextPicks[d.field] === 'server');
    const allClient = allPicked && diffFields.every((d) => nextPicks[d.field] === 'client');

    const nextChoice: SyncResolutionChoice | undefined = allServer
      ? 'use_server'
      : allClient
        ? 'use_client'
        : allPicked
          ? 'use_merged'
          : undefined;

    setDrafts((prev) => ({
      ...prev,
      [key]: { choice: nextChoice, fieldPicks: nextPicks },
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

  const readyConflicts = conflicts.filter((c) => {
    const key = getConflictKey(c);
    return isConflictReadyToCommit(c, computedDiffsMap[key] || [], drafts[key]);
  });
  const decidedCount = readyConflicts.length;
  const allDecided = decidedCount === conflicts.length;

  const commitResolutions = async (targetConflicts: SyncConflictItem[], singleKey?: string) => {
    if (targetConflicts.length === 0) {
      setErrorText(
        isFa
          ? 'لطفاً ابتدا برای فیلدهای دارای تعارض، نسخه مورد نظر را انتخاب کنید.'
          : 'Please explicitly choose a value for every conflicting field first.',
      );
      return;
    }

    if (singleKey) {
      setSubmittingItemKey(singleKey);
    } else {
      setSubmittingBatch(true);
    }
    setErrorText('');

    try {
      const resolutions: SyncResolutionPayload[] = targetConflicts.map((conflict) => {
        const key = getConflictKey(conflict);
        const diffs = computedDiffsMap[key] || [];
        const draft = drafts[key] || { fieldPicks: {} };
        return buildResolutionPayloadForConflict(conflict, diffs, draft);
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
      const submittedKeys = targetConflicts.map((c) => getConflictKey(c));
      onResolved(res, resolvedQueueIds, submittedKeys);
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
      setSubmittingBatch(false);
      setSubmittingItemKey(null);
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
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl border border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <GitMerge className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="conflict-diff-modal-title"
                className="text-sm sm:text-base font-bold text-[var(--text-primary)]"
              >
                {isFa
                  ? `مقایسه و رفع تعارض همزمان (${conflicts.length.toLocaleString('fa-IR')} مورد)`
                  : `Concurrent Edit Comparison (${conflicts.length} item${conflicts.length > 1 ? 's' : ''})`}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                {isFa
                  ? 'تغییرات غیرهمپوشان به‌صورت خودکار ادغام شده‌اند. برای فیلدهای مشترک زیر، نسخه مورد تأیید خود را انتخاب و هر مورد را تأیید کنید.'
                  : 'Non-overlapping edits were merged automatically. Choose the value to keep for each conflicting field and confirm per item.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => selectAll('use_server')}
              data-testid="conflict-select-all-server"
              className="h-8 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-50"
            >
              {isFa ? 'انتخاب همه: نسخه سرور' : 'Select All: Server'}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => selectAll('use_client')}
              data-testid="conflict-select-all-client"
              className="h-8 px-3 rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-soft)] hover:bg-[var(--accent-primary)] hover:text-[var(--accent-contrast)] text-xs font-semibold text-[var(--accent-primary)] transition-colors disabled:opacity-50"
            >
              {isFa ? 'انتخاب همه: تغییرات من' : 'Select All: My Changes'}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              aria-label={isFa ? 'بستن موقت پنجره تعارض' : 'Close temporarily'}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-50"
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
            const conflictingOnly = diffs.filter((d) => d.isConflicting);
            const autoMergedOnly = diffs.filter((d) => d.isAutoMerged);
            const draft = drafts[key];
            const effectivePicks = getEffectiveFieldPicks(diffs, draft);
            const undecidedFields = getUndecidedConflictingFields(conflict, diffs, draft);
            const itemReady = isConflictReadyToCommit(conflict, diffs, draft);
            const itemSubmitting = submittingItemKey === key;
            const showSame = Boolean(expandedSameMap[key]);
            const visibleDiffs = showSame ? diffs : changedDiffs.length > 0 ? changedDiffs : diffs;

            const serverEditorLabel = formatEditorAttribution(
              conflict.serverUpdatedByName,
              conflict.serverUpdatedBy,
              isFa,
            );
            const clientEditorLabel = formatEditorAttribution(
              conflict.clientUpdatedByName || user?.fullName,
              conflict.clientUpdatedBy || user?.username,
              isFa,
            );
            const serverTimeLabel = conflict.serverUpdatedAt
              ? formatTimestamp(conflict.serverUpdatedAt)
              : isFa
                ? 'ثبت قبلی'
                : 'Earlier';
            const clientTimeLabel = conflict.clientUpdatedAt
              ? formatTimestamp(conflict.clientUpdatedAt)
              : isFa
                ? 'اکنون'
                : 'Just now';

            return (
              <div
                key={key}
                data-testid={`conflict-card-${conflict.recordId}`}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
              >
                {/* Record Identity & Quick-Pick Header */}
                <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] tabular-nums">
                        #{isFa ? (idx + 1).toLocaleString('fa-IR') : idx + 1}
                      </span>
                      <span className="text-[var(--accent-primary)]">
                        {getCollectionLabel(conflict.collection, isFa)}
                      </span>
                      <span className="text-[var(--text-muted)]">·</span>
                      <span className="bidi-plaintext truncate">
                        {summarizeRecordIdentity(conflict, isFa)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 font-semibold">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {isFa
                          ? `${(conflictingOnly.length || changedDiffs.length).toLocaleString('fa-IR')} فیلد دارای تعارض`
                          : `${conflictingOnly.length || changedDiffs.length} conflicting field(s)`}
                      </span>

                      {autoMergedOnly.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-medium">
                          <Sparkles className="w-3 h-3 shrink-0" />
                          {isFa
                            ? `${autoMergedOnly.length.toLocaleString('fa-IR')} فیلد ادغام خودکار`
                            : `${autoMergedOnly.length} auto-merged`}
                        </span>
                      )}

                      {draft?.choice === 'use_merged' && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold">
                          {isFa ? 'ترکیب انتخابی فیلدها' : 'Custom Field Merge'}
                        </span>
                      )}

                      {!itemReady && undecidedFields.length > 0 && (
                        <span className="text-[var(--text-muted)]">
                          {isFa
                            ? `(${undecidedFields.length.toLocaleString('fa-IR')} فیلد در انتظار انتخاب)`
                            : `(${undecidedFields.length} pending choice)`}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Per-record quick pick + per-item confirm */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setRecordChoice(conflict, 'use_server')}
                      data-testid={`conflict-pick-server-${conflict.recordId}`}
                      className={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                        draft?.choice === 'use_server'
                          ? 'border-sky-600 bg-sky-600 text-white'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {draft?.choice === 'use_server' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Server className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      )}
                      <span>{isFa ? 'نسخه سرور' : 'Keep Server'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setRecordChoice(conflict, 'use_client')}
                      data-testid={`conflict-pick-client-${conflict.recordId}`}
                      className={`h-8 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                        draft?.choice === 'use_client'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {draft?.choice === 'use_client' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      )}
                      <span>{isFa ? 'تغییرات من' : 'Apply Mine'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || !itemReady}
                      onClick={() => void commitResolutions([conflict], key)}
                      data-testid={`conflict-confirm-item-${conflict.recordId}`}
                      className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-45"
                    >
                      {itemSubmitting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{isFa ? 'تأیید و ثبت این مورد' : 'Confirm This Item'}</span>
                    </button>
                  </div>
                </div>

                {/* User Attribution Comparison Strip */}
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x md:divide-x-reverse divide-[var(--border-subtle)] border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-xs">
                  <div
                    className="px-4 py-2.5 flex items-start gap-2.5"
                    data-testid={`conflict-server-attribution-${conflict.recordId}`}
                  >
                    <div className="w-7 h-7 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0 mt-0.5">
                      <Users className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                        {isFa ? 'نسخه ثبت‌شده در سرور (کاربر دیگر)' : 'Registered Server Version (Other User)'}
                      </div>
                      <div className="font-bold text-[var(--text-primary)] truncate bidi-plaintext">
                        {serverEditorLabel}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{serverTimeLabel}</span>
                        </span>
                        <span>·</span>
                        <span>
                          {isFa
                            ? `نسخه v${conflict.serverVersion.toLocaleString('fa-IR')}`
                            : `v${conflict.serverVersion}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div
                    className="px-4 py-2.5 flex items-start gap-2.5"
                    data-testid={`conflict-client-attribution-${conflict.recordId}`}
                  >
                    <div className="w-7 h-7 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                      <UserCheck className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {isFa ? 'تغییرات در انتظار ثبت (شما)' : 'Pending Changes (You)'}
                      </div>
                      <div className="font-bold text-[var(--text-primary)] truncate bidi-plaintext">
                        {clientEditorLabel}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{clientTimeLabel}</span>
                        </span>
                        <span>·</span>
                        <span>
                          {isFa
                            ? `مبنا v${conflict.clientVersion.toLocaleString('fa-IR')}`
                            : `Base v${conflict.clientVersion}`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Deleted-side notice if applicable */}
                {(conflict.serverDeleted ||
                  conflict.clientData === undefined ||
                  conflict.clientData === null) && (
                  <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/25 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {conflict.serverDeleted
                        ? isFa
                          ? 'این رکورد توسط کاربر دیگر روی سرور حذف شده است، اما شما آن را ویرایش کرده‌اید.'
                          : 'This record was deleted on the server while you edited it.'
                        : isFa
                          ? 'شما این رکورد را حذف کرده‌اید، اما کاربر دیگر آن را روی سرور تغییر داده است.'
                          : 'You deleted this record while another user modified it on the server.'}
                    </span>
                  </div>
                )}

                {/* Side-by-side Field Comparison Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]">
                        <th className="py-2 px-3 text-start font-semibold w-52">
                          {isFa ? 'فیلد' : 'Field'}
                        </th>
                        <th className="py-2 px-3 text-start font-semibold w-[38%]">
                          <span className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                            <Server className="w-3.5 h-3.5" />
                            <span>{isFa ? 'مقدار ثبت‌شده روی سرور' : 'Registered Server Value'}</span>
                          </span>
                        </th>
                        <th className="py-2 px-3 text-start font-semibold w-[38%]">
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{isFa ? 'مقدار تغییریافته شما' : 'Your Pending Value'}</span>
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {visibleDiffs.map((diff) => {
                        const isDiff = diff.status !== 'same';
                        const pickedSide = effectivePicks[diff.field];
                        const isUnpickedConflict = diff.isConflicting && !pickedSide;

                        const rowHighlight = diff.isConflicting
                          ? 'bg-amber-500/8'
                          : diff.isAutoMerged
                            ? 'bg-emerald-500/6'
                            : isDiff
                              ? 'bg-amber-500/5'
                              : '';

                        return (
                          <tr
                            key={diff.field}
                            className={rowHighlight}
                            data-testid={`conflict-field-${conflict.recordId}-${diff.field}`}
                          >
                            <td className="py-2 px-3 font-semibold text-[var(--text-primary)] align-top">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span>{isFa ? diff.labelFa : diff.labelEn}</span>
                                  {diff.isConflicting && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                                      {isFa ? 'تعارض همزمان' : 'Conflict'}
                                    </span>
                                  )}
                                  {diff.isAutoMerged && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                      {isFa ? 'ادغام خودکار' : 'Auto-merged'}
                                    </span>
                                  )}
                                </div>
                                {isUnpickedConflict && (
                                  <div className="text-[10px] font-normal text-amber-700 dark:text-amber-300">
                                    {isFa ? 'لطفاً یک مقدار را انتخاب کنید' : 'Please pick one value'}
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* Server Value Cell */}
                            <td className="py-1.5 px-2.5 align-top">
                              {isDiff ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => toggleFieldPick(conflict, diff.field, 'server')}
                                  data-testid={`conflict-cell-server-${conflict.recordId}-${diff.field}`}
                                  aria-pressed={pickedSide === 'server'}
                                  className={`w-full text-start px-2.5 py-1.5 rounded-lg border transition-colors bidi-plaintext flex items-start justify-between gap-2 disabled:opacity-50 ${
                                    pickedSide === 'server'
                                      ? 'border-sky-600 bg-sky-500/15 text-[var(--text-primary)] font-semibold'
                                      : 'border-[var(--border-subtle)] hover:border-sky-500/50 bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                                  }`}
                                  title={
                                    isFa
                                      ? 'انتخاب مقدار ثبت‌شده در سرور برای این فیلد'
                                      : 'Pick server value for this field'
                                  }
                                >
                                  <span className="min-w-0 break-words">
                                    {formatDiffValue(diff.serverValue, isFa)}
                                  </span>
                                  {pickedSide === 'server' && (
                                    <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                                  )}
                                </button>
                              ) : (
                                <div className="px-2.5 py-1.5 text-[var(--text-muted)] bidi-plaintext">
                                  {formatDiffValue(diff.serverValue, isFa)}
                                </div>
                              )}
                            </td>

                            {/* Current User Value Cell */}
                            <td className="py-1.5 px-2.5 align-top">
                              {isDiff ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => toggleFieldPick(conflict, diff.field, 'client')}
                                  data-testid={`conflict-cell-client-${conflict.recordId}-${diff.field}`}
                                  aria-pressed={pickedSide === 'client'}
                                  className={`w-full text-start px-2.5 py-1.5 rounded-lg border transition-colors bidi-plaintext flex items-start justify-between gap-2 disabled:opacity-50 ${
                                    pickedSide === 'client'
                                      ? 'border-emerald-600 bg-emerald-500/15 text-[var(--text-primary)] font-semibold'
                                      : 'border-[var(--border-subtle)] hover:border-emerald-500/50 bg-[var(--bg-canvas)]/70 text-[var(--text-secondary)]'
                                  }`}
                                  title={
                                    isFa
                                      ? 'انتخاب مقدار تغییریافته شما برای این فیلد'
                                      : 'Pick your pending value for this field'
                                  }
                                >
                                  <span className="min-w-0 break-words">
                                    {formatDiffValue(diff.clientValue, isFa)}
                                  </span>
                                  {pickedSide === 'client' && (
                                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                  )}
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
                      {showSame ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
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
                  ? `آماده ثبت: ${decidedCount.toLocaleString('fa-IR')} از ${conflicts.length.toLocaleString('fa-IR')} مورد`
                  : `Ready to commit: ${decidedCount} of ${conflicts.length} item(s)`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              data-testid="conflict-defer-btn"
              className="h-9 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)] disabled:opacity-50"
            >
              {isFa ? 'تصمیم‌گیری بعداً' : 'Decide Later'}
            </button>
            <button
              type="button"
              disabled={isBusy || decidedCount === 0}
              onClick={() => void commitResolutions(readyConflicts)}
              data-testid="conflict-resolve-submit"
              className="h-9 px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
            >
              {submittingBatch ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {submittingBatch
                  ? isFa
                    ? 'در حال ثبت و همگام‌سازی...'
                    : 'Applying resolutions...'
                  : allDecided
                    ? isFa
                      ? `تأیید و ثبت همه موارد (${conflicts.length.toLocaleString('fa-IR')})`
                      : `Confirm All (${conflicts.length})`
                    : isFa
                      ? `تأیید موارد انتخاب‌شده (${decidedCount.toLocaleString('fa-IR')})`
                      : `Confirm Selected (${decidedCount})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
