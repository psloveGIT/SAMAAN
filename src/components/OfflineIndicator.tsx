import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  GitMerge,
  Loader2,
  RefreshCw,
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
import { createPreSyncBackup } from '../lib/indexedDbBackup.ts';
import {
  AUTO_SYNC_DEBOUNCE_MS,
  AUTO_SYNC_PERIODIC_MS,
  buildSyncQueueKey,
  getSyncRetryDelayMs,
  type QueuedSyncMutation,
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
import {
  chunkItemsByCountAndBytes,
  executeWithRetry,
} from '../shared/batchTransfer.ts';
import type { DatabaseSnapshot } from '../shared/types.ts';
import { ConflictDiffModal } from './ConflictDiffModal.tsx';

interface OfflineIndicatorProps {
  onSyncCompleted?: () => void;
}

type SyncVisualState = 'idle' | 'syncing' | 'synced' | 'error';

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ onSyncCompleted }) => {
  const { user, activeProjectId, prefs } = useApp();
  const isFa = prefs.language === 'fa';

  const [networkState, setNetworkState] = useState<NetworkModeState>(() => getNetworkModeState());
  const [queuedCount, setQueuedCount] = useState(0);
  const [visualState, setVisualState] = useState<SyncVisualState>('idle');
  const [syncedAutoMergedCount, setSyncedAutoMergedCount] = useState(0);
  const [syncPercent, setSyncPercent] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([]);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);

  // Sync orchestration refs (strict lock + single follow-up queue + exponential retry backoff)
  const syncInFlightRef = useRef(false);
  const followUpQueuedRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncedFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef(0);
  const lastPreSyncBackupSigRef = useRef<string>('');
  const mountedRef = useRef(true);
  // Tracks `collection::recordId -> mutation.updatedAt` for conflicts already surfaced to the user
  // so background auto-sync never re-sends unresolved conflicts in an endless loop.
  const unresolvedConflictSigRef = useRef<Map<string, string>>(new Map());
  const conflictsRef = useRef<SyncConflictItem[]>([]);
  const conflictModalOpenRef = useRef(false);

  useEffect(() => {
    conflictsRef.current = conflicts;
  }, [conflicts]);

  useEffect(() => {
    conflictModalOpenRef.current = conflictModalOpen;
  }, [conflictModalOpen]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (syncedFadeTimerRef.current) clearTimeout(syncedFadeTimerRef.current);
    };
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const showSyncedBriefly = useCallback((autoMergedCount = 0) => {
    if (syncedFadeTimerRef.current) {
      clearTimeout(syncedFadeTimerRef.current);
    }
    setSyncedAutoMergedCount(autoMergedCount);
    setVisualState('synced');
    syncedFadeTimerRef.current = setTimeout(() => {
      if (mountedRef.current) {
        setVisualState((cur) => (cur === 'synced' ? 'idle' : cur));
      }
    }, 3000);
  }, []);

  const refreshQueueCount = useCallback(async () => {
    if (!activeProjectId) return 0;
    try {
      const list = await listSyncQueue(activeProjectId);
      if (mountedRef.current) {
        setQueuedCount(list.length);
      }
      return list.length;
    } catch {
      return 0;
    }
  }, [activeProjectId]);

  const filterEligibleMutations = useCallback((queue: QueuedSyncMutation[]): QueuedSyncMutation[] => {
    if (unresolvedConflictSigRef.current.size === 0) return queue;
    return queue.filter((m) => {
      const heldUpdatedAt = unresolvedConflictSigRef.current.get(m.id);
      if (!heldUpdatedAt) return true;
      // Allow re-syncing if the user made a newer edit to this record after the conflict was detected
      return m.updatedAt !== heldUpdatedAt;
    });
  }, []);

  const runAutomaticSync = useCallback(
    async (options?: {
      reason?: 'init' | 'debounce' | 'reconnect' | 'visibility' | 'periodic' | 'retry' | 'manual';
      createSilentPreSyncBackup?: boolean;
    }) => {
      if (!user || !activeProjectId) return;

      const currentNet = getNetworkModeState();
      const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (browserOffline || currentNet.isOffline || !currentNet.serverReachable) {
        await refreshQueueCount();
        return;
      }

      // Single-flight lock: queue at most one follow-up pass if edits arrive mid-sync
      if (syncInFlightRef.current) {
        followUpQueuedRef.current = true;
        return;
      }

      const fullQueue = await listSyncQueue(activeProjectId);
      if (mountedRef.current) {
        setQueuedCount(fullQueue.length);
      }
      const syncableQueue = filterEligibleMutations(fullQueue);
      if (syncableQueue.length === 0) {
        // Nothing pending to push; stay completely silent and do not disrupt UI
        if (options?.reason === 'manual' && conflictsRef.current.length === 0) {
          showSyncedBriefly(0);
        }
        return;
      }

      syncInFlightRef.current = true;
      followUpQueuedRef.current = false;
      clearRetryTimer();
      setErrorMessage('');
      setSyncPercent(null);
      setVisualState('syncing');

      let totalAppliedCount = 0;
      let totalAutoMergedCount = 0;
      const detectedConflicts: SyncConflictItem[] = [];
      const sentUpdatedAtMap = new Map<string, string>();
      for (const item of syncableQueue) {
        sentUpdatedAtMap.set(item.id, item.updatedAt);
      }

      try {
        // Silent pre-sync safety backup on reconnect (OPFS + IndexedDB) with zero confirmation popup
        if (options?.createSilentPreSyncBackup) {
          const backupSig = `${activeProjectId}:${syncableQueue.map((q) => `${q.id}@${q.updatedAt}`).join('|')}`;
          if (lastPreSyncBackupSigRef.current !== backupSig) {
            try {
              const localSnapshot = await exportLocalProjectSnapshot(activeProjectId);
              await createPreSyncBackup(activeProjectId, localSnapshot, isFa);
              lastPreSyncBackupSigRef.current = backupSig;
            } catch {
              // Non-fatal: continue syncing even if OPFS/backup storage is restricted
            }
          }
        }

        const { preparedMutations } = await uploadQueuedAttachmentsBeforeSync(
          activeProjectId,
          syncableQueue,
        );

        const totalMutations = preparedMutations.length;
        const batches = chunkItemsByCountAndBytes(preparedMutations, {
          maxItems: 400,
          maxBytes: 1_400_000,
        });
        const totalBatches = batches.length;
        let processedCount = 0;

        for (let batchIdx = 0; batchIdx < totalBatches; batchIdx += 1) {
          const batch = batches[batchIdx];
          if (totalBatches > 1 && mountedRef.current) {
            setSyncPercent(Math.min(99, Math.round((processedCount / totalMutations) * 100)));
          }

          const syncRes = await executeWithRetry(
            () =>
              apiRequest<SyncResponsePayload>(
                `/api/sync/${encodeURIComponent(activeProjectId)}`,
                {
                  method: 'POST',
                  headers: { 'X-Samaan-Project': activeProjectId },
                  body: JSON.stringify({
                    mutations: batch.map((m) => ({
                      collection: m.collection,
                      recordId: m.recordId,
                      action: m.action,
                      baseVersion: m.baseVersion,
                      baseData: m.baseData,
                      data: m.data,
                      clientUpdatedAt: m.updatedAt,
                    })),
                  }),
                },
              ),
            {
              maxRetries: 2,
              baseDelayMs: 700,
            },
          );

          const appliedItems = Array.isArray(syncRes.applied) ? syncRes.applied : [];
          const appliedIds = appliedItems.map((item) =>
            buildSyncQueueKey(item.collection, item.recordId),
          );
          if (appliedIds.length > 0) {
            const remainingCount = await removeSyncQueueItems(activeProjectId, appliedIds);
            if (mountedRef.current) {
              setQueuedCount(remainingCount);
            }
            for (const id of appliedIds) {
              unresolvedConflictSigRef.current.delete(id);
            }
            await updateLocalVersionsFromSyncApplied(activeProjectId, appliedItems);
            totalAppliedCount += appliedIds.length;
            totalAutoMergedCount += appliedItems.filter((item) => item.autoMerged).length;
          }

          if (Array.isArray(syncRes.conflicts) && syncRes.conflicts.length > 0) {
            detectedConflicts.push(...syncRes.conflicts);
          }

          processedCount += batch.length;
          if (totalBatches > 1 && mountedRef.current) {
            setSyncPercent(Math.min(100, Math.round((processedCount / totalMutations) * 100)));
          }

          if (batchIdx < totalBatches - 1) {
            await new Promise<void>((r) => setTimeout(r, 0));
          }
        }

        // Sync succeeded (even if some items conflicted); reset retry backoff
        retryAttemptRef.current = 0;

        if (detectedConflicts.length > 0) {
          for (const conflict of detectedConflicts) {
            const key = buildSyncQueueKey(conflict.collection, conflict.recordId);
            unresolvedConflictSigRef.current.set(
              key,
              sentUpdatedAtMap.get(key) || conflict.clientUpdatedAt || new Date().toISOString(),
            );
          }

          // Merge with any previously deferred unresolved conflicts without duplicating keys
          const mergedMap = new Map<string, SyncConflictItem>();
          for (const existing of conflictsRef.current) {
            mergedMap.set(buildSyncQueueKey(existing.collection, existing.recordId), existing);
          }
          for (const incoming of detectedConflicts) {
            mergedMap.set(buildSyncQueueKey(incoming.collection, incoming.recordId), incoming);
          }
          const nextConflicts = Array.from(mergedMap.values());
          if (mountedRef.current) {
            setConflicts(nextConflicts);
            setConflictModalOpen(true);
            setVisualState(totalAppliedCount > 0 ? 'synced' : 'idle');
          }
        } else if (totalAppliedCount > 0) {
          // Refresh local mirror silently in background without blocking or disrupting active inputs
          void (async () => {
            try {
              const freshSnap = await apiRequest<DatabaseSnapshot>('/api/backup/snapshot');
              await hydrateLocalProjectFromServerSnapshot(activeProjectId, freshSnap);
            } catch {
              // Non-fatal mirror refresh
            }
          })();

          if (mountedRef.current) {
            showSyncedBriefly(totalAutoMergedCount);
          }
          // Only notify workspace views to refresh when server auto-merged fields from other users
          if (totalAutoMergedCount > 0) {
            onSyncCompleted?.();
          }
        } else if (mountedRef.current) {
          setVisualState('idle');
        }

        await refreshQueueCount();
      } catch (err) {
        await refreshQueueCount();
        const isAuthError = err instanceof ApiError && (err.status === 401 || err.status === 403);
        const stillOnline =
          typeof navigator === 'undefined' || navigator.onLine !== false;

        if (mountedRef.current) {
          if (isAuthError) {
            setErrorMessage(
              err.message ||
                (isFa
                  ? 'نشست شما نیاز به ورود مجدد دارد.'
                  : 'Session expired. Please sign in again.'),
            );
            setVisualState('error');
          } else if (stillOnline) {
            setErrorMessage(
              isFa
                ? 'خطا در همگام‌سازی — تلاش مجدد خودکار...'
                : 'Sync error — retrying automatically...',
            );
            setVisualState('error');

            // Exponential backoff retry while browser remains online: 5s, 15s, 30s, max 60s
            const delayMs = getSyncRetryDelayMs(retryAttemptRef.current);
            retryAttemptRef.current += 1;
            clearRetryTimer();
            retryTimerRef.current = setTimeout(() => {
              if (mountedRef.current) {
                void runAutomaticSync({ reason: 'retry' });
              }
            }, delayMs);
          } else {
            // Browser went offline mid-sync; offline badge will take over cleanly
            setVisualState('idle');
          }
        }
      } finally {
        syncInFlightRef.current = false;
        if (mountedRef.current) {
          setSyncPercent(null);
        }

        // If new local edits arrived while this sync was running, run one immediate follow-up pass
        if (followUpQueuedRef.current && mountedRef.current) {
          followUpQueuedRef.current = false;
          setTimeout(() => {
            if (mountedRef.current) {
              void runAutomaticSync({ reason: 'debounce' });
            }
          }, 150);
        }
      }
    },
    [
      user,
      activeProjectId,
      isFa,
      refreshQueueCount,
      filterEligibleMutations,
      clearRetryTimer,
      showSyncedBriefly,
      onSyncCompleted,
    ],
  );

  // Keep a ref to latest runAutomaticSync so timers/listeners don't tear down unnecessarily
  const runAutomaticSyncRef = useRef(runAutomaticSync);
  useEffect(() => {
    runAutomaticSyncRef.current = runAutomaticSync;
  }, [runAutomaticSync]);

  // Reset per-project conflict/backoff state on project change and trigger initial online sync
  useEffect(() => {
    unresolvedConflictSigRef.current.clear();
    retryAttemptRef.current = 0;
    clearRetryTimer();
    setConflicts([]);
    setConflictModalOpen(false);
    setVisualState('idle');
    setErrorMessage('');

    if (!user || !activeProjectId) return;
    void refreshQueueCount().then((count) => {
      if (count > 0 && mountedRef.current) {
        void runAutomaticSyncRef.current({ reason: 'init' });
      }
    });
  }, [user?.id, activeProjectId, clearRetryTimer, refreshQueueCount]);

  // Trigger #2: Debounced auto-sync (~1.8s) whenever local mutations are enqueued
  useEffect(() => {
    if (!user || !activeProjectId) return;

    const unsubQueue = subscribeSyncQueue((projId, count) => {
      if (projId !== activeProjectId) return;
      setQueuedCount(count);
      if (count <= 0) return;

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        if (mountedRef.current) {
          void runAutomaticSyncRef.current({ reason: 'debounce' });
        }
      }, AUTO_SYNC_DEBOUNCE_MS);
    });

    return () => {
      unsubQueue();
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [user, activeProjectId]);

  // Trigger #3: Reconnect (`online` + `samaan:server-reconnected`), tab return (`visibilitychange`),
  // and optional quiet manual sync request (`samaan:manual-sync-request`)
  useEffect(() => {
    if (!user || !activeProjectId) return;

    const unsubNet = subscribeNetworkMode((next) => {
      setNetworkState(next);
    });

    const handleReconnected = () => {
      setNetworkState(getNetworkModeState());
      retryAttemptRef.current = 0;
      clearRetryTimer();
      void runAutomaticSyncRef.current({
        reason: 'reconnect',
        createSilentPreSyncBackup: true,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runAutomaticSyncRef.current({ reason: 'visibility' });
      }
    };

    const handleManualSyncRequest = () => {
      retryAttemptRef.current = 0;
      clearRetryTimer();
      void runAutomaticSyncRef.current({ reason: 'manual' });
    };

    window.addEventListener('online', handleReconnected);
    window.addEventListener('samaan:server-reconnected', handleReconnected);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('samaan:manual-sync-request', handleManualSyncRequest);

    return () => {
      unsubNet();
      window.removeEventListener('online', handleReconnected);
      window.removeEventListener('samaan:server-reconnected', handleReconnected);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('samaan:manual-sync-request', handleManualSyncRequest);
    };
  }, [user, activeProjectId, clearRetryTimer]);

  // Trigger #4: Silent periodic background check every 60 seconds while online & tab visible
  useEffect(() => {
    if (!user || !activeProjectId) return;

    const intervalId = setInterval(() => {
      if (
        document.visibilityState === 'visible' &&
        !syncInFlightRef.current &&
        !conflictModalOpenRef.current
      ) {
        void runAutomaticSyncRef.current({ reason: 'periodic' });
      }
    }, AUTO_SYNC_PERIODIC_MS);

    return () => clearInterval(intervalId);
  }, [user, activeProjectId]);

  const handleConflictsResolved = async (
    result: SyncResolveResponsePayload,
    resolvedQueueIds: string[],
    submittedConflictKeys: string[],
  ) => {
    if (resolvedQueueIds.length > 0) {
      await removeSyncQueueItems(activeProjectId, resolvedQueueIds);
      for (const id of resolvedQueueIds) {
        unresolvedConflictSigRef.current.delete(id);
      }
    }
    if (result.resolved?.length) {
      await updateLocalVersionsFromSyncApplied(activeProjectId, result.resolved);
    }

    const submittedSet = new Set(submittedConflictKeys);
    const remainingFromOthers = conflictsRef.current.filter(
      (c) => !submittedSet.has(buildSyncQueueKey(c.collection, c.recordId)),
    );
    const reconflicted = Array.isArray(result.conflicts) ? result.conflicts : [];
    const nextConflicts = [...remainingFromOthers, ...reconflicted];

    setConflicts(nextConflicts);

    if (nextConflicts.length === 0) {
      setConflictModalOpen(false);
      // Silently refresh local mirror
      void (async () => {
        try {
          const freshSnap = await apiRequest<DatabaseSnapshot>('/api/backup/snapshot');
          await hydrateLocalProjectFromServerSnapshot(activeProjectId, freshSnap);
        } catch {
          // Non-fatal mirror refresh
        }
      })();
      showSyncedBriefly(0);
      onSyncCompleted?.();
    } else {
      if (result.resolved?.length) {
        onSyncCompleted?.();
      }
    }

    await refreshQueueCount();
  };

  if (!user) return null;

  const isOffline = networkState.isOffline || !networkState.serverReachable;
  const hasDeferredConflicts = conflicts.length > 0 && !conflictModalOpen;

  // Determine the single most actionable minimal corner indicator (never clutter the workspace)
  const renderCornerIndicator = () => {
    // 1. Unresolved concurrent conflicts (modal temporarily closed) — persistent clickable badge
    if (hasDeferredConflicts) {
      return (
        <button
          type="button"
          onClick={() => setConflictModalOpen(true)}
          data-testid="sync-conflict-badge"
          className="pointer-events-auto flex items-center gap-2 px-3 py-2 rounded-xl border border-amber-500/45 bg-[var(--bg-surface)] hover:bg-amber-500/10 text-xs font-semibold text-[var(--text-primary)] shadow-md transition-colors"
        >
          <GitMerge className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="tabular-nums">
            {isFa
              ? `${conflicts.length.toLocaleString('fa-IR')} تعارض همزمان · مشاهده و تصمیم‌گیری`
              : `${conflicts.length} conflict(s) · Review & decide`}
          </span>
        </button>
      );
    }

    // 2. Offline mode — compact non-intrusive badge
    if (isOffline) {
      return (
        <div
          role="status"
          aria-live="polite"
          data-testid="sync-offline-badge"
          className="pointer-events-none flex items-center gap-2 px-3 py-2 rounded-xl border border-amber-500/35 bg-[var(--bg-surface)]/95 text-xs text-[var(--text-primary)] shadow-md"
        >
          <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="font-medium tabular-nums">
            {queuedCount > 0
              ? isFa
                ? `حالت آفلاین — ${queuedCount.toLocaleString('fa-IR')} تغییر در صف همگام‌سازی خودکار`
                : `Offline — ${queuedCount} change(s) queued for auto-sync`
              : isFa
                ? 'حالت آفلاین — همگام‌سازی خودکار پس از اتصال'
                : 'Offline — auto-sync when reconnected'}
          </span>
        </div>
      );
    }

    // 3. Actively syncing in background
    if (visualState === 'syncing') {
      return (
        <div
          role="status"
          aria-live="polite"
          data-testid="sync-status-syncing"
          className="pointer-events-none flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 text-xs text-[var(--text-primary)] shadow-md"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent-primary)] shrink-0" />
          <span className="font-medium">
            {isFa ? 'در حال همگام‌سازی با سرور...' : 'Syncing with server...'}
          </span>
          {syncPercent !== null && (
            <span className="tabular-nums text-[11px] font-semibold text-[var(--accent-primary)]">
              {isFa ? `${syncPercent.toLocaleString('fa-IR')}٪` : `${syncPercent}%`}
            </span>
          )}
        </div>
      );
    }

    // 4. Temporary network/server error — warning + automatic backoff + clickable manual retry
    if (visualState === 'error') {
      return (
        <div
          role="status"
          aria-live="polite"
          data-testid="sync-status-error"
          className="pointer-events-auto flex items-center gap-2.5 px-3 py-2 rounded-xl border border-amber-500/45 bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] shadow-md"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span className="font-medium">
            {errorMessage ||
              (isFa
                ? 'خطا در همگام‌سازی — تلاش مجدد خودکار...'
                : 'Sync error — retrying automatically...')}
          </span>
          <button
            type="button"
            onClick={() => {
              retryAttemptRef.current = 0;
              clearRetryTimer();
              void runAutomaticSync({ reason: 'manual' });
            }}
            data-testid="sync-retry-btn"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-[11px] font-semibold text-[var(--text-primary)] transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{isFa ? 'تلاش مجدد' : 'Retry'}</span>
          </button>
        </div>
      );
    }

    // 5. Completed — subtle green check, auto-hides after 3 seconds
    if (visualState === 'synced') {
      return (
        <div
          role="status"
          aria-live="polite"
          data-testid="sync-status-synced"
          className="pointer-events-none flex items-center gap-2 px-3 py-2 rounded-xl border border-emerald-500/35 bg-[var(--bg-surface)]/95 text-xs text-[var(--text-primary)] shadow-md"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium tabular-nums">
            {syncedAutoMergedCount > 0
              ? isFa
                ? `همگام‌سازی با سرور انجام شد (${syncedAutoMergedCount.toLocaleString('fa-IR')} ادغام خودکار)`
                : `Synced with server (${syncedAutoMergedCount} auto-merged)`
              : isFa
                ? 'همگام‌سازی با سرور انجام شد'
                : 'Synced with server'}
          </span>
        </div>
      );
    }

    // 6. Idle — render nothing
    return null;
  };

  const indicatorNode = renderCornerIndicator();

  return (
    <>
      {indicatorNode && (
        <div
          dir={isFa ? 'rtl' : 'ltr'}
          className={`fixed bottom-4 ${isFa ? 'left-4' : 'right-4'} z-[70] pointer-events-none print:hidden`}
          data-testid="sync-corner-indicator"
        >
          {indicatorNode}
        </div>
      )}

      {/* User-Attributed Side-by-Side Concurrent Conflict Comparison Modal */}
      <ConflictDiffModal
        open={conflictModalOpen && conflicts.length > 0}
        projectId={activeProjectId}
        conflicts={conflicts}
        onClose={() => setConflictModalOpen(false)}
        onResolved={(res, ids, submittedKeys) =>
          void handleConflictsResolved(res, ids, submittedKeys)
        }
      />
    </>
  );
};
