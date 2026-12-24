import { type CommandEnvelope, tehranToday, uuidv7 } from '@samaan/shared';
import { CheckCircle2, Cloud, Plus, RefreshCw, Send, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, AppDrawer, CodePill, GlassCard, StatusBadge } from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type { SyncChangeLogEntryDto, SyncCommandResultDto } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { useAuth } from '../auth/AuthProvider';
import { controlStatusTone, formatControlError } from './controlHelpers';

const QUEUE_KEY = 'samaan.offline.queue.v1';
const STATE_KEY = 'samaan.sync.state.v1';

interface PersistedSyncState {
  lastSeq: number;
  lastSyncAt: string | null;
}

function readQueue(projectId: string): CommandEnvelope[] {
  if (typeof window === 'undefined' || !projectId) return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, CommandEnvelope[]>;
    return Array.isArray(parsed[projectId]) ? parsed[projectId] : [];
  } catch {
    return [];
  }
}

function writeQueue(projectId: string, queue: CommandEnvelope[]): void {
  if (typeof window === 'undefined' || !projectId) return;
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, CommandEnvelope[]>) : {};
    parsed[projectId] = queue;
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage errors
  }
}

function readSyncState(projectId: string): PersistedSyncState {
  if (typeof window === 'undefined' || !projectId) return { lastSeq: 0, lastSyncAt: null };
  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    if (!raw) return { lastSeq: 0, lastSyncAt: null };
    const parsed = JSON.parse(raw) as Record<string, PersistedSyncState>;
    return parsed[projectId] ?? { lastSeq: 0, lastSyncAt: null };
  } catch {
    return { lastSeq: 0, lastSyncAt: null };
  }
}

function writeSyncState(projectId: string, state: PersistedSyncState): void {
  if (typeof window === 'undefined' || !projectId) return;
  try {
    const raw = window.localStorage.getItem(STATE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, PersistedSyncState>) : {};
    parsed[projectId] = state;
    window.localStorage.setItem(STATE_KEY, JSON.stringify(parsed));
  } catch {
    // ignore storage errors
  }
}

export interface SyncCenterDrawerProps {
  open: boolean;
  onClose: () => void;
  onQueueCountChange?: (count: number) => void;
}

export function SyncCenterDrawer({ open, onClose, onQueueCountChange }: SyncCenterDrawerProps) {
  const { t } = useTranslation();
  const { user, tenancy, deviceId } = useAuth();
  const { num, qty, dateTimeTehran } = useFormat();
  const projectId = tenancy?.project.id ?? '';
  const userId = user?.id ?? '';
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

  const [syncState, setSyncState] = useState<PersistedSyncState>({ lastSeq: 0, lastSyncAt: null });
  const [queue, setQueue] = useState<CommandEnvelope[]>([]);
  const [lastBatch, setLastBatch] = useState<CommandEnvelope[]>([]);
  const [changes, setChanges] = useState<SyncChangeLogEntryDto[]>([]);
  const [receipts, setReceipts] = useState<SyncCommandResultDto[]>([]);
  const [pulling, setPulling] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId || !open) return;
    setSyncState(readSyncState(projectId));
    const q = readQueue(projectId);
    setQueue(q);
    onQueueCountChange?.(q.length);
  }, [onQueueCountChange, projectId, open]);

  const handlePull = useCallback(
    async (fromStart = false) => {
      if (!projectId) return;
      setPulling(true);
      setErrorMsg(null);
      setNotice(null);
      try {
        const res = await samaanApi.syncPull(fromStart ? 0 : syncState.lastSeq, 200);
        const nextState: PersistedSyncState = {
          lastSeq: res.next_since,
          lastSyncAt: new Date().toISOString(),
        };
        writeSyncState(projectId, nextState);
        setSyncState(nextState);
        setChanges(res.changes);
        setNotice(t('sync.pullSuccessToast', { count: num(res.changes.length) }));
      } catch (err) {
        setErrorMsg(formatControlError(err, t, qty));
      } finally {
        setPulling(false);
      }
    },
    [num, projectId, qty, syncState.lastSeq, t],
  );

  const handleEnqueueTest = () => {
    if (!projectId || !userId) return;
    const cmd: CommandEnvelope = {
      command_id: uuidv7(),
      project_id: projectId,
      user_id: userId,
      device_id: deviceId || 'web-sync-client',
      type: 'unidentified.create',
      payload: {
        found_date: tehranToday(),
        location_code: 'YD1-N1',
        description: `Synthetic Offline Item (FQP02/03-03) ${uuidv7().slice(-4)}`,
        qty_text: '1 box',
      },
      created_at: new Date().toISOString(),
    };
    const next = [...queue, cmd];
    setQueue(next);
    writeQueue(projectId, next);
    onQueueCountChange?.(next.length);
    setNotice(t('sync.enqueuedToast'));
    setErrorMsg(null);
  };

  const flushCommands = async (commandsToSend: CommandEnvelope[], clearQueueOnDone: boolean) => {
    if (!projectId || commandsToSend.length === 0) return;
    setFlushing(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await samaanApi.syncSendCommands({ commands: commandsToSend });
      setReceipts(res.results);
      if (clearQueueOnDone) {
        setLastBatch(commandsToSend);
        setQueue([]);
        writeQueue(projectId, []);
        onQueueCountChange?.(0);
      }
      const applied = res.results.filter((r) => r.status === 'applied').length;
      const duplicate = res.results.filter((r) => r.status === 'duplicate').length;
      const rejected = res.results.filter((r) => r.status === 'rejected').length;
      setNotice(
        t('sync.flushedToast', {
          applied: num(applied),
          duplicate: num(duplicate),
          rejected: num(rejected),
        }),
      );
    } catch (err) {
      setErrorMsg(formatControlError(err, t, qty));
    } finally {
      setFlushing(false);
    }
  };

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      widthClass="max-w-lg"
      title={t('sync.title')}
      subtitle={t('sync.subtitle')}
      testId="sync-center-drawer"
      footer={
        <AppButton variant="secondary" size="sm" onClick={onClose}>
          {t('common.close')}
        </AppButton>
      }
    >
      <div className="flex flex-col gap-4">
        <GlassCard variant="inset" className="flex flex-col gap-2 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-fg">
              {online ? (
                <Wifi className="h-4 w-4 text-success" aria-hidden="true" />
              ) : (
                <WifiOff className="h-4 w-4 text-warning" aria-hidden="true" />
              )}
              {online ? t('sync.connectionOnline') : t('sync.connectionOffline')}
            </span>
            <StatusBadge
              tone={queue.length > 0 ? 'warning' : 'success'}
              label={`${t('sync.queuedCount')}: ${num(queue.length)}`}
            />
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-muted">
            <span>
              {t('sync.latestSeq')}:{' '}
              <strong className="tabular-nums text-fg">{num(syncState.lastSeq)}</strong>
            </span>
            <span>
              {t('sync.lastSyncAt')}:{' '}
              <strong className="text-fg">
                {syncState.lastSyncAt ? (
                  <bdi dir="ltr">{dateTimeTehran(syncState.lastSyncAt).jalaliDateTime}</bdi>
                ) : (
                  t('sync.neverSynced')
                )}
              </strong>
            </span>
          </div>
        </GlassCard>

        {notice && (
          <div
            role="status"
            data-testid="sync-notice"
            className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-success-rgb)/0.45)] bg-[rgb(var(--status-success-rgb)/0.14)] px-3 py-2 text-xs text-fg"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}
        {errorMsg && <p className="text-xs text-danger">{errorMsg}</p>}

        {/* Section 1: Incremental Pull */}
        <GlassCard variant="inset" className="flex flex-col gap-3 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
              <Cloud className="h-4 w-4 text-accent" aria-hidden="true" />
              {t('sync.pullSectionTitle')}
            </span>
            <div className="flex flex-wrap gap-2">
              <AppButton
                size="sm"
                variant="ghost"
                disabled={pulling}
                onClick={() => void handlePull(true)}
              >
                {t('sync.pullFromStartBtn')}
              </AppButton>
              <AppButton
                size="sm"
                variant="primary"
                disabled={pulling}
                icon={
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${pulling ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                }
                onClick={() => void handlePull(false)}
                data-testid="sync-pull-btn"
              >
                {pulling ? t('sync.pulling') : t('sync.pullBtn')}
              </AppButton>
            </div>
          </div>
          {changes.length === 0 ? (
            <p className="text-xs text-muted">{t('sync.noChanges')}</p>
          ) : (
            <ul className="flex flex-col gap-1.5" data-testid="sync-changes-list">
              {changes.map((c) => {
                const docNo =
                  String(
                    c.data.mer_no ??
                      c.data.daor_no ??
                      c.data.record_no ??
                      c.data.move_no ??
                      c.data.count_no ??
                      c.data.request_no ??
                      c.data.mr_no ??
                      '',
                  ) || c.id.slice(0, 8);
                return (
                  <li
                    key={`${c.change_seq}-${c.id}`}
                    className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2">
                      <CodePill code={`#${c.change_seq}`} />
                      <span className="font-medium text-fg">
                        {t(`sync.entities.${c.entity}`, { defaultValue: c.entity })}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <CodePill code={docNo} tone="accent" />
                      <StatusBadge
                        tone="info"
                        showDot={false}
                        label={t(`sync.ops.${c.op}`, { defaultValue: c.op })}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </GlassCard>

        {/* Section 2: Offline Command Queue */}
        <GlassCard variant="inset" className="flex flex-col gap-3 p-3.5">
          <h4 className="text-xs font-bold text-fg">{t('sync.queueSectionTitle')}</h4>
          <div className="flex flex-wrap gap-2">
            <AppButton
              size="sm"
              variant="secondary"
              icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleEnqueueTest}
              data-testid="sync-enqueue-test-btn"
            >
              {t('sync.enqueueTestBtn')}
            </AppButton>
            <AppButton
              size="sm"
              variant="primary"
              disabled={flushing || queue.length === 0}
              icon={<Send className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void flushCommands(queue, true)}
              data-testid="sync-flush-btn"
            >
              {flushing ? t('sync.flushing') : t('sync.flushBtn')}
            </AppButton>
            {lastBatch.length > 0 && (
              <AppButton
                size="sm"
                variant="ghost"
                disabled={flushing}
                onClick={() => void flushCommands(lastBatch, false)}
                data-testid="sync-replay-btn"
              >
                {t('sync.replayBtn')}
              </AppButton>
            )}
          </div>

          {queue.length === 0 ? (
            <p className="text-xs text-muted">{t('sync.queueEmpty')}</p>
          ) : (
            <ul className="flex flex-col gap-1.5" data-testid="sync-queue-list">
              {queue.map((cmd) => (
                <li
                  key={cmd.command_id}
                  className="surface-inset flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                >
                  <span className="font-medium text-fg">
                    {t(`sync.commandTypes.${cmd.type}`, { defaultValue: cmd.type })}
                  </span>
                  <CodePill code={`#${cmd.command_id.slice(-6)}`} />
                </li>
              ))}
            </ul>
          )}

          {receipts.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t border-line pt-2.5">
              <h5 className="text-[11px] font-bold text-muted">{t('sync.receiptsTitle')}</h5>
              <ul className="flex flex-col gap-1.5" data-testid="sync-receipts-list">
                {receipts.map((r) => {
                  const assignedNo = typeof r.result?.doc_no === 'string' ? r.result.doc_no : null;
                  return (
                    <li
                      key={`${r.command_id}-${r.status}`}
                      className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                    >
                      <StatusBadge
                        tone={controlStatusTone(r.status)}
                        label={t(`sync.statuses.${r.status}`, { defaultValue: r.status })}
                      />
                      <span className="flex items-center gap-2">
                        {assignedNo ? <CodePill code={assignedNo} tone="accent" /> : null}
                        {r.error ? <span className="text-danger">{r.error.message}</span> : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </GlassCard>
      </div>
    </AppDrawer>
  );
}
