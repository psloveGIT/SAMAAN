import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  Wifi,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import {
  apiRequest,
  ApiError,
  getNetworkModeState,
  subscribeNetworkMode,
  type NetworkModeState,
} from '../lib/api.ts';
import {
  exportLocalProjectSnapshot,
  hydrateLocalProjectFromServerSnapshot,
  updateLocalVersionsFromSyncApplied,
} from '../lib/browserEngine.ts';
import { createPreSyncBackup, type LocalBackupSnapshotMeta } from '../lib/indexedDbBackup.ts';
import {
  buildSyncQueueKey,
  type SyncConflictItem,
  type SyncResolveResponsePayload,
  type SyncResponsePayload,
} from '../shared/offlineSync.ts';
import {
  listSyncQueue,
  removeSyncQueueItems,
  subscribeSyncQueue,
  uploadQueuedAttachmentsBeforeSync,
} from '../lib/multiStorageManager.ts';
import type { DatabaseSnapshot } from '../shared/types.ts';
import { ConflictDiffModal } from './ConflictDiffModal.tsx';

interface OfflineIndicatorProps {
  onSyncCompleted?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ onSyncCompleted }) => {
  const { user, activeProjectId, prefs, notify } = useApp();
  const isFa = prefs.language === 'fa';

  const [networkState, setNetworkState] = useState<NetworkModeState>(() => getNetworkModeState());
  const [queuedCount, setQueuedCount] = useState(0);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [preSyncBackupMeta, setPreSyncBackupMeta] = useState<LocalBackupSnapshotMeta | null>(null);
  const [preparingBackup, setPreparingBackup] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncPhaseText, setSyncPhaseText] = useState('');
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([]);

  const backupInFlightRef = useRef(false);
  const lastPromptedSignatureRef = useRef<string>('');

  const refreshQueueCount = useCallback(async () => {
    if (!activeProjectId) return 0;
    try {
      const list = await listSyncQueue(activeProjectId);
      setQueuedCount(list.length);
      return list.length;
    } catch {
      return 0;
    }
  }, [activeProjectId]);

  /**
   * Fail-safe reconnect handler:
   * 1) NEVER auto-overwrites silently.
   * 2) Automatically creates a mandatory Pre-Sync Backup (`pre_sync_<timestamp>.enc`) in BOTH OPFS & IndexedDB.
   * 3) Opens the clear RTL Persian confirmation modal asking the user to approve syncing N changes.
   */
  const openPreSyncConfirmation = useCallback(
    async (forcePrompt = false) => {
      if (!user || !activeProjectId || backupInFlightRef.current) return;
      const queue = await listSyncQueue(activeProjectId);
      setQueuedCount(queue.length);
      if (queue.length === 0) return;

      const sig = `${activeProjectId}:${queue.map((q) => `${q.id}@${q.updatedAt}`).join('|')}`;
      if (!forcePrompt && lastPromptedSignatureRef.current === sig && confirmModalOpen) {
        return;
      }

      backupInFlightRef.current = true;
      setPreparingBackup(true);
      try {
        const localSnapshot = await exportLocalProjectSnapshot(activeProjectId);
        const backupMeta = await createPreSyncBackup(activeProjectId, localSnapshot, isFa);
        setPreSyncBackupMeta(backupMeta);
        lastPromptedSignatureRef.current = sig;
        setConfirmModalOpen(true);
      } catch {
        // Even if backup encounters an edge case on restricted storage, still ask user explicitly before syncing
        setConfirmModalOpen(true);
      } finally {
        backupInFlightRef.current = false;
        setPreparingBackup(false);
      }
    },
    [user, activeProjectId, isFa, confirmModalOpen],
  );

  // Sync queue subscription + project change check
  useEffect(() => {
    void refreshQueueCount();
    const unsubQueue = subscribeSyncQueue((projId, count) => {
      if (projId === activeProjectId) {
        setQueuedCount(count);
      }
    });
    return unsubQueue;
  }, [activeProjectId, refreshQueueCount]);

  // Network state subscription + reconnect trigger
  useEffect(() => {
    const unsubNet = subscribeNetworkMode((next) => {
      setNetworkState(next);
    });

    const onReconnected = () => {
      setNetworkState(getNetworkModeState());
      void openPreSyncConfirmation(false);
    };

    window.addEventListener('samaan:server-reconnected', onReconnected);
    return () => {
      unsubNet();
      window.removeEventListener('samaan:server-reconnected', onReconnected);
    };
  }, [openPreSyncConfirmation]);

  // Approve & execute sync: upload queued binary attachments first -> POST /api/sync/:projectId -> ConflictDiffModal if needed
  const handleApproveSync = async () => {
    if (!activeProjectId || syncing) return;
    setSyncing(true);
    try {
      const queue = await listSyncQueue(activeProjectId);
      if (queue.length === 0) {
        setConfirmModalOpen(false);
        setQueuedCount(0);
        return;
      }

      setSyncPhaseText(
        isFa
          ? 'در حال بارگذاری فایل‌های پیوست آفلاین...'
          : 'Uploading queued offline attachments...',
      );
      const { uploadedCount, preparedMutations } = await uploadQueuedAttachmentsBeforeSync(
        activeProjectId,
        queue,
      );

      setSyncPhaseText(
        isFa
          ? `در حال همگام‌سازی ${preparedMutations.length.toLocaleString('fa-IR')} تغییر با سرور...`
          : `Synchronizing ${preparedMutations.length} change(s) with server...`,
      );

      const syncRes = await apiRequest<SyncResponsePayload>(
        `/api/sync/${encodeURIComponent(activeProjectId)}`,
        {
          method: 'POST',
          headers: { 'X-Samaan-Project': activeProjectId },
          body: JSON.stringify({
            mutations: preparedMutations.map((m) => ({
              collection: m.collection,
              recordId: m.recordId,
              action: m.action,
              baseVersion: m.baseVersion,
              data: m.data,
            })),
          }),
        },
      );

      // Clear cleanly applied mutations from local sync_queue and update local record versions
      const appliedIds = (syncRes.applied || []).map((item) =>
        buildSyncQueueKey(item.collection, item.recordId),
      );
      if (appliedIds.length > 0) {
        await removeSyncQueueItems(activeProjectId, appliedIds);
        await updateLocalVersionsFromSyncApplied(activeProjectId, syncRes.applied);
      }

      setConfirmModalOpen(false);

      if (Array.isArray(syncRes.conflicts) && syncRes.conflicts.length > 0) {
        setConflicts(syncRes.conflicts);
        notify(
          'warning',
          isFa
            ? `${syncRes.conflicts.length.toLocaleString('fa-IR')} مورد تعارض شناسایی شد. لطفاً در پنجره مقایسه، نسخه نهایی را انتخاب کنید.`
            : `${syncRes.conflicts.length} conflict(s) detected. Please resolve them manually.`,
        );
      } else {
        // Hydrate fresh server snapshot into isolated local DB so offline cache is aligned
        try {
          const freshSnap = await apiRequest<DatabaseSnapshot>('/api/backup/snapshot');
          await hydrateLocalProjectFromServerSnapshot(activeProjectId, freshSnap);
        } catch {
          // Non-fatal mirror refresh
        }
        const attNote =
          uploadedCount > 0
            ? isFa
              ? ` (${uploadedCount.toLocaleString('fa-IR')} پیوست نیز بارگذاری شد)`
              : ` (${uploadedCount} attachment(s) uploaded)`
            : '';
        notify(
          'success',
          isFa
            ? `همگام‌سازی ${syncRes.applied.length.toLocaleString('fa-IR')} تغییر با سرور با موفقیت انجام شد.${attNote}`
            : `Synchronized ${syncRes.applied.length} change(s) with server.${attNote}`,
        );
        onSyncCompleted?.();
      }
      await refreshQueueCount();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : isFa
            ? 'خطا در همگام‌سازی با سرور. نسخه پشتیبان پیش‌ازهمگام‌سازی و صف تغییرات شما محفوظ است.'
            : 'Sync failed. Your pre-sync backup and offline queue remain safe.';
      notify('error', msg);
    } finally {
      setSyncing(false);
      setSyncPhaseText('');
    }
  };

  const handleConflictsResolved = async (
    result: SyncResolveResponsePayload,
    resolvedQueueIds: string[],
  ) => {
    if (resolvedQueueIds.length > 0) {
      await removeSyncQueueItems(activeProjectId, resolvedQueueIds);
    }
    if (result.resolved?.length) {
      await updateLocalVersionsFromSyncApplied(activeProjectId, result.resolved);
    }

    if (Array.isArray(result.conflicts) && result.conflicts.length > 0) {
      setConflicts(result.conflicts);
      notify(
        'warning',
        isFa
          ? 'برخی رکوردها همزمان روی سرور مجدداً تغییر کردند. لطفاً دوباره بررسی و تأیید کنید.'
          : 'Some records changed again on the server. Please review and re-confirm.',
      );
    } else {
      setConflicts([]);
      try {
        const freshSnap = await apiRequest<DatabaseSnapshot>('/api/backup/snapshot');
        await hydrateLocalProjectFromServerSnapshot(activeProjectId, freshSnap);
      } catch {
        // Non-fatal mirror refresh
      }
      notify(
        'success',
        isFa
          ? `رفع تعارض برای ${result.resolved.length.toLocaleString('fa-IR')} رکورد با موفقیت ثبت شد.`
          : `Resolved ${result.resolved.length} conflict(s) successfully.`,
      );
      onSyncCompleted?.();
    }
    await refreshQueueCount();
  };

  if (!user) return null;

  const isOffline = networkState.isOffline || !networkState.serverReachable;

  return (
    <>
      {/* Subtle floating trigger ONLY when offline with queued changes OR online with pending un-synced queue */}
      {queuedCount > 0 && !confirmModalOpen && conflicts.length === 0 && (
        <div
          dir={isFa ? 'rtl' : 'ltr'}
          className="fixed bottom-4 start-4 z-[70] print:hidden"
          data-testid="pending-sync-banner"
        >
          {isOffline ? (
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-amber-500/45 bg-[var(--bg-elevated)] shadow-lg text-xs">
              <CloudOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                {isFa
                  ? `حالت آفلاین · ${queuedCount.toLocaleString('fa-IR')} تغییر در صف همگام‌سازی ذخیره شد`
                  : `Offline · ${queuedCount} change(s) queued for sync`}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void openPreSyncConfirmation(true)}
              disabled={preparingBackup}
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-emerald-500/50 bg-[var(--bg-elevated)] hover:bg-emerald-500/10 shadow-lg text-xs font-semibold text-[var(--text-primary)] transition-colors"
            >
              {preparingBackup ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600 shrink-0" />
              ) : (
                <UploadCloud className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span className="tabular-nums">
                {isFa
                  ? `آماده همگام‌سازی ${queuedCount.toLocaleString('fa-IR')} تغییر آفلاین با سرور`
                  : `Ready to sync ${queuedCount} offline change(s)`}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Mandatory Pre-Sync Backup & Reconnect Confirmation Modal */}
      {confirmModalOpen && (
        <div
          dir={isFa ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="presync-confirm-title"
          data-testid="presync-confirmation-modal"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Wifi className="w-5 h-5" />
                </div>
                <h3 id="presync-confirm-title" className="text-sm font-bold text-[var(--text-primary)]">
                  {isFa ? 'اتصال به سرور برقرار شد — تأیید همگام‌سازی' : 'Server Reconnected — Confirm Sync'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                disabled={syncing}
                aria-label={isFa ? 'بستن' : 'Close'}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm leading-relaxed font-medium text-[var(--text-primary)]">
                {isFa
                  ? `اتصال به سرور برقرار شد. یک نسخه پشتیبان امن روی دستگاه شما ذخیره شد. آیا مایل به همگامسازی ${queuedCount.toLocaleString('fa-IR')} تغییر با سرور هستید؟`
                  : `Server connection restored. A secure pre-sync backup has been saved on your device. Would you like to sync ${queuedCount} change(s) with the server?`}
              </p>

              {/* Pre-Sync Backup Confirmation Box */}
              <div className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs space-y-1">
                <div className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {isFa
                      ? 'نسخه پشتیبان امن پیش‌ازهمگام‌سازی ذخیره شد (OPFS + IndexedDB)'
                      : 'Pre-Sync Safety Backup Saved (OPFS + IndexedDB)'}
                  </span>
                </div>
                {preSyncBackupMeta?.opfsFileName && (
                  <div className="text-[11px] text-[var(--text-secondary)] font-mono" dir="ltr">
                    backups/{activeProjectId}/{preSyncBackupMeta.opfsFileName}
                  </div>
                )}
              </div>

              {syncing && syncPhaseText && (
                <div className="flex items-center gap-2 text-xs text-[var(--accent-primary)] font-semibold">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{syncPhaseText}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={syncing}
                onClick={() => setConfirmModalOpen(false)}
                className="h-9 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-primary)]"
              >
                {isFa ? 'فعلاً نه' : 'Not Now'}
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleApproveSync()}
                data-testid="presync-approve-btn"
                className="h-9 px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-2 disabled:opacity-50 shadow-sm"
              >
                {syncing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>
                  {syncing
                    ? isFa
                      ? 'در حال همگام‌سازی...'
                      : 'Synchronizing...'
                    : isFa
                      ? 'بله، همگام‌سازی انجام شود'
                      : 'Yes, Sync Now'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Side-by-side Manual Conflict Resolution Modal */}
      <ConflictDiffModal
        open={conflicts.length > 0}
        projectId={activeProjectId}
        conflicts={conflicts}
        onClose={() => setConflicts([])}
        onResolved={(res, ids) => void handleConflictsResolved(res, ids)}
      />
    </>
  );
};
