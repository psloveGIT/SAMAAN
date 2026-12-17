import {
  IMPORT_SHEET_TYPES,
  type ImportBatch,
  type ImportCommitResult,
  type ImportIssue,
  type ImportMappingProfile,
  type ImportSheetType,
  type ImportStagingRow,
} from '@samaan/shared';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  FolderUp,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Upload,
} from 'lucide-react';
import { type DragEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppFilterPills,
  AppModal,
  AppTabs,
  CodePill,
  FormField,
  GlassCard,
  GlassSkeleton,
  KpiCard,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import {
  batchStatusTone,
  formatBytes,
  formatFieldLabel,
  formatIssueValue,
  formatProfileName,
  isPureLatinCode,
  rowStatusTone,
  sanitizeIssueMessage,
} from './importHelpers';

type WizardStage = 'upload' | 'review' | 'commit';

export interface ImportWizardTabProps {
  canStage: boolean;
  canCommit: boolean;
  profiles: readonly ImportMappingProfile[];
  batches: readonly ImportBatch[];
  activeBatchId: string | null;
  onSelectBatch: (batchId: string) => void;
  onBatchesChanged: (nextBatch?: ImportBatch) => Promise<void>;
  onGoToRecords: () => void;
}

export function ImportWizardTab({
  canStage,
  canCommit,
  profiles,
  batches,
  activeBatchId,
  onSelectBatch,
  onBatchesChanged,
  onGoToRecords,
}: ImportWizardTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num, dateTimeTehran, effectiveDigits } = useFormat();
  const isFa = prefs.language === 'fa';

  const [stage, setStage] = useState<WizardStage>('upload');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [dragActive, setDragActive] = useState(false);
  const [busyStage, setBusyStage] = useState(false);
  const [busyCommit, setBusyCommit] = useState(false);
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeKey, setNoticeKey] = useState<string | null>(null);

  const [activeBatch, setActiveBatch] = useState<ImportBatch | null>(null);
  const [sheetFilter, setSheetFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [rowsLoading, setRowsLoading] = useState(false);
  const [rows, setRows] = useState<ImportStagingRow[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [commitResult, setCommitResult] = useState<ImportCommitResult | null>(null);

  const [overrideTarget, setOverrideTarget] = useState<{
    issue: ImportIssue;
    value: string;
    note: string;
    error: string | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!activeBatchId) {
      setActiveBatch(null);
      return;
    }
    const found = batches.find((b) => b.id === activeBatchId) ?? null;
    if (found) {
      setActiveBatch(found);
      if (found.commit_result) {
        setCommitResult(found.commit_result);
      } else {
        setCommitResult(null);
      }
    }
  }, [activeBatchId, batches]);

  const loadRows = useCallback(
    async (batchId: string, nextSheet: string, nextSeverity: string, nextPage: number) => {
      setRowsLoading(true);
      setErrorMsg(null);
      try {
        const res = await samaanApi.importGetBatchRows(batchId, {
          sheet: nextSheet,
          severity: nextSeverity,
          page: nextPage,
          page_size: 25,
        });
        setRows(res.rows);
        setTotalRows(res.total);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : t('common.emptyList'));
      } finally {
        setRowsLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    if (stage === 'review' && activeBatch?.id) {
      void loadRows(activeBatch.id, sheetFilter, severityFilter, page);
    }
  }, [activeBatch?.id, loadRows, page, severityFilter, sheetFilter, stage]);

  if (!canStage) {
    return (
      <GlassCard halo className="flex flex-col items-start gap-3 p-6">
        <div className="flex items-center gap-2 text-warning">
          <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
          <p className="text-sm font-bold text-fg">{t('imports.tabs.wizard')}</p>
        </div>
        <p className="text-sm leading-relaxed text-muted">
          {t('imports.wizard.noStagePermission')}
        </p>
        <AppButton variant="primary" size="md" onClick={onGoToRecords}>
          {t('imports.wizard.viewCommittedBtn')}
        </AppButton>
      </GlassCard>
    );
  }

  const handleFilesPicked = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const incoming = Array.from(list).slice(0, 8);
    setSelectedFiles(incoming);
    setErrorMsg(null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    handleFilesPicked(e.dataTransfer.files);
  };

  const handleStageSelected = async () => {
    if (selectedFiles.length === 0) return;
    setBusyStage(true);
    setErrorMsg(null);
    setNoticeKey(null);
    setCommitResult(null);
    try {
      const res = await samaanApi.importStageFiles(selectedFiles, selectedProfileId || undefined);
      setActiveBatch(res.batch);
      onSelectBatch(res.batch.id);
      await onBatchesChanged(res.batch);
      setSelectedFiles([]);
      setNoticeKey('imports.wizard.stageSuccess');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Staging failed');
    } finally {
      setBusyStage(false);
    }
  };

  const handleStageSynthetic = async () => {
    setBusyStage(true);
    setErrorMsg(null);
    setNoticeKey(null);
    setCommitResult(null);
    try {
      const res = await samaanApi.importStageSynthetic(selectedProfileId || undefined);
      setActiveBatch(res.batch);
      onSelectBatch(res.batch.id);
      await onBatchesChanged(res.batch);
      setNoticeKey('imports.wizard.stageSuccess');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Staging failed');
    } finally {
      setBusyStage(false);
    }
  };

  const handleIssueAction = async (issue: ImportIssue, action: 'accept' | 'skip' | 'reopen') => {
    if (!activeBatch) return;
    setBusyIssueId(issue.id);
    setErrorMsg(null);
    try {
      const res = await samaanApi.importResolveIssue(activeBatch.id, issue.id, { action });
      if (res.batch) {
        setActiveBatch(res.batch);
        await onBatchesChanged(res.batch);
      }
      await loadRows(activeBatch.id, sheetFilter, severityFilter, page);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setBusyIssueId(null);
    }
  };

  const handleOverrideSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!overrideTarget || !activeBatch) return;
    if (!overrideTarget.value.trim()) {
      setOverrideTarget({ ...overrideTarget, error: t('common.requiredField') });
      return;
    }
    setBusyIssueId(overrideTarget.issue.id);
    try {
      const res = await samaanApi.importResolveIssue(activeBatch.id, overrideTarget.issue.id, {
        action: 'override',
        override_field: overrideTarget.issue.column_key ?? undefined,
        override_value: overrideTarget.value.trim(),
        note: overrideTarget.note.trim() || undefined,
      });
      if (res.batch) {
        setActiveBatch(res.batch);
        await onBatchesChanged(res.batch);
      }
      setOverrideTarget(null);
      await loadRows(activeBatch.id, sheetFilter, severityFilter, page);
    } catch (err) {
      setOverrideTarget({
        ...overrideTarget,
        error: err instanceof Error ? err.message : 'Override failed',
      });
    } finally {
      setBusyIssueId(null);
    }
  };

  const handleCommit = async () => {
    if (!activeBatch) return;
    setBusyCommit(true);
    setErrorMsg(null);
    try {
      const res = await samaanApi.importCommitBatch(activeBatch.id);
      setCommitResult(res);
      const refreshed = await samaanApi.importGetBatch(activeBatch.id);
      setActiveBatch(refreshed.batch);
      await onBatchesChanged(refreshed.batch);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Commit failed');
    } finally {
      setBusyCommit(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalRows / 25));

  const summarizeRow = (row: ImportStagingRow): { primary: string; secondary: string } => {
    const n = row.normalized_json;
    const s = (k: string) => (n[k] ? String(n[k]) : '');
    if (row.sheet_type === 'in_transit') {
      return {
        primary: s('packing_list_no') || s('release_no') || `#${row.source_row_no}`,
        secondary: [s('waybill_no'), s('vehicle_plate'), s('description')]
          .filter(Boolean)
          .join(' · '),
      };
    }
    if (row.sheet_type === 'general') {
      return {
        primary: s('arrival_notice_no') || s('packing_list_no') || `#${row.source_row_no}`,
        secondary: [s('supplier_name'), s('release_no')].filter(Boolean).join(' · '),
      };
    }
    if (row.sheet_type === 'freight_liquidity') {
      return {
        primary: s('request_no') || `#${row.source_row_no}`,
        secondary: [s('shipment_no').replace(/\n/g, ', ')].filter(Boolean).join(' · '),
      };
    }
    return {
      primary:
        [s('packing_list_no'), s('package_no'), s('tag_kks')].filter(Boolean).join(' · ') ||
        `#${row.source_row_no}`,
      secondary: [s('description_en'), s('unit_code'), s('uom')].filter(Boolean).join(' · '),
    };
  };

  const commitTotalInserted = commitResult
    ? IMPORT_SHEET_TYPES.reduce((a, s) => a + (commitResult.counts_by_sheet[s]?.inserted ?? 0), 0)
    : 0;
  const commitTotalUpdated = commitResult
    ? IMPORT_SHEET_TYPES.reduce((a, s) => a + (commitResult.counts_by_sheet[s]?.updated ?? 0), 0)
    : 0;
  const commitTotalUnchanged = commitResult
    ? IMPORT_SHEET_TYPES.reduce((a, s) => a + (commitResult.counts_by_sheet[s]?.unchanged ?? 0), 0)
    : 0;

  const defaultProfile = profiles.find((p) => p.is_default) ?? null;
  const nonDefaultProfiles = profiles.filter((p) => p.id !== defaultProfile?.id);
  const defaultProfileLabel = defaultProfile
    ? formatProfileName(defaultProfile, t, isFa)
    : t('imports.wizard.profileDefault');

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* 3-Stage Stepper */}
      <AppTabs
        variant="sub"
        ariaLabel={t('imports.wizard.stagesAria')}
        value={stage}
        onChange={(key) => {
          setStage(key);
          setPage(1);
        }}
        items={(['upload', 'review', 'commit'] as const).map((key) => ({
          key,
          label: t(`imports.stages.${key}`),
          disabled: key !== 'upload' && !activeBatch,
          testId: `wizard-stage-${key}`,
        }))}
      />

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.12)] px-4 py-3 text-xs font-semibold text-danger"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{errorMsg}</span>
        </div>
      ) : null}

      {noticeKey ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-[rgb(var(--status-success-rgb)/0.45)] bg-[rgb(var(--status-success-rgb)/0.12)] px-4 py-3 text-xs font-semibold text-success"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{t(noticeKey)}</span>
        </div>
      ) : null}

      {/* STAGE 1: UPLOAD / STAGE */}
      {stage === 'upload' ? (
        <div className="flex min-w-0 flex-col gap-4">
          <GlassCard halo className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <FormField label={t('imports.wizard.profileLabel')} htmlFor="import-profile-select">
                <select
                  id="import-profile-select"
                  value={selectedProfileId}
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                  className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <option value="">{defaultProfileLabel}</option>
                  {nonDefaultProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatProfileName(p, t, isFa)}
                    </option>
                  ))}
                </select>
              </FormField>

              {batches.length > 0 ? (
                <FormField
                  label={t('imports.wizard.activeBatchLabel')}
                  htmlFor="import-batch-select"
                >
                  <select
                    id="import-batch-select"
                    value={activeBatch?.id ?? ''}
                    onChange={(e) => {
                      if (e.target.value) onSelectBatch(e.target.value);
                    }}
                    className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    {batches.map((b) => {
                      const dt = dateTimeTehran(b.created_at);
                      const stamp = (isFa ? dt.jalaliDateTime : dt.gregorianDateTime).replace(
                        ' · ',
                        ' ',
                      );
                      return (
                        <option key={b.id} value={b.id}>
                          {`${b.filename} · ${stamp} — ${t(`imports.statusShort.${b.status}`)} (${num(b.total_rows)} ${t('imports.history.rowUnit')})`}
                        </option>
                      );
                    })}
                  </select>
                </FormField>
              ) : null}
            </div>

            <section
              aria-label={t('imports.wizard.dropTitle')}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 text-center transition-colors duration-200 sm:p-8 ${
                dragActive
                  ? 'border-accent bg-[rgb(var(--halo-1-rgb)/0.16)]'
                  : 'surface-inset border-line'
              }`}
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[rgb(var(--halo-1-rgb)/0.18)] text-accent">
                <FolderUp className="h-6 w-6" aria-hidden="true" />
              </span>
              <div className="max-w-xl">
                <p className="text-sm font-bold text-fg">{t('imports.wizard.dropTitle')}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {t('imports.wizard.dropHint')}
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".xlsx,.xlsm"
                data-testid="import-file-input"
                className="sr-only"
                onChange={(e) => handleFilesPicked(e.target.files)}
              />
              <div className="flex flex-wrap items-center justify-center gap-2">
                <AppButton
                  variant="primary"
                  size="md"
                  icon={<Upload className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t('imports.wizard.selectFiles')}
                </AppButton>
                <AppButton
                  variant="secondary"
                  size="md"
                  data-testid="import-stage-synthetic-btn"
                  disabled={busyStage}
                  icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleStageSynthetic()}
                >
                  {busyStage ? t('imports.wizard.staging') : t('imports.wizard.stageSyntheticBtn')}
                </AppButton>
              </div>
            </section>

            {selectedFiles.length > 0 ? (
              <div className="surface-inset flex flex-col gap-2 rounded-2xl p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-fg">
                    {num(selectedFiles.length)} {t('imports.wizard.selectedFilesCount')}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <AppButton variant="ghost" size="xs" onClick={() => setSelectedFiles([])}>
                      {t('imports.wizard.clearFiles')}
                    </AppButton>
                    <AppButton
                      variant="primary"
                      size="sm"
                      disabled={busyStage}
                      onClick={() => void handleStageSelected()}
                    >
                      {busyStage
                        ? t('imports.wizard.staging')
                        : t('imports.wizard.stageSelectedBtn')}
                    </AppButton>
                  </div>
                </div>
                <ul className="flex flex-col gap-1">
                  {selectedFiles.map((f) => (
                    <li
                      key={`${f.name}-${f.size}`}
                      className="flex items-center justify-between gap-2 text-xs text-muted"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 truncate text-fg">
                        <FileSpreadsheet
                          className="h-3.5 w-3.5 shrink-0 text-accent"
                          aria-hidden="true"
                        />
                        <span className="truncate">{f.name}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {formatBytes(f.size, isFa, effectiveDigits)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </GlassCard>

          {/* Active Batch Summary Cards */}
          {activeBatch ? (
            <GlassCard
              className="flex min-w-0 flex-col gap-4 p-4 sm:p-5"
              data-testid="import-batch-summary"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="break-all text-sm font-bold text-fg">
                    <bdi dir="ltr">{activeBatch.filename}</bdi>
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <StatusBadge
                      tone={batchStatusTone(activeBatch.status)}
                      label={t(`imports.status.${activeBatch.status}`)}
                    />
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <AppButton
                    variant="secondary"
                    size="sm"
                    data-testid="wizard-go-review-btn"
                    onClick={() => {
                      setStage('review');
                      setPage(1);
                    }}
                  >
                    {t('imports.wizard.goToReview')}
                  </AppButton>
                  <AppButton
                    variant="primary"
                    size="sm"
                    data-testid="wizard-go-commit-btn"
                    onClick={() => setStage('commit')}
                  >
                    {t('imports.wizard.goToCommit')}
                  </AppButton>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.totalRows')}
                  value={num(activeBatch.total_rows)}
                  valueTestId="summary-total-rows"
                />
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.errors')}
                  value={num(activeBatch.error_count)}
                  valueTone="danger"
                />
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.warnings')}
                  value={num(activeBatch.warning_count)}
                  valueTone="warning"
                  valueTestId="summary-warning-count"
                />
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.normalized')}
                  value={num(activeBatch.info_count)}
                  valueTone="info"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {activeBatch.summary.sheets.map((sh) => (
                  <GlassCard
                    key={sh.sheet_type}
                    variant="inset"
                    halo
                    data-testid={`sheet-summary-${sh.sheet_type}`}
                    className="flex flex-col gap-2 overflow-hidden p-3"
                  >
                    <p className="text-xs font-bold text-fg">
                      {t(`imports.sheets.${sh.sheet_type}`)}
                    </p>
                    <p className="text-xs text-muted">
                      {t('common.rowsCount')}:{' '}
                      <strong className="tabular-nums text-fg">{num(sh.total_rows)}</strong>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        tone="danger"
                        showDot={false}
                        label={`${t('imports.counts.errors')}: ${num(sh.error_count)}`}
                      />
                      <StatusBadge
                        tone="warning"
                        showDot={false}
                        label={`${t('imports.counts.warnings')}: ${num(sh.warning_count)}`}
                      />
                      <StatusBadge
                        tone="info"
                        showDot={false}
                        label={`${t('imports.counts.normalized')}: ${num(sh.info_count)}`}
                      />
                    </div>
                  </GlassCard>
                ))}
              </div>
            </GlassCard>
          ) : (
            <GlassCard className="p-5 text-center text-xs text-muted">
              {t('imports.wizard.noBatchesYet')}
            </GlassCard>
          )}
        </div>
      ) : null}

      {/* STAGE 2: REVIEW & RESOLVE */}
      {stage === 'review' && activeBatch ? (
        <GlassCard halo className="flex min-w-0 flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <AppFilterPills
              wrap={false}
              ariaLabel={t('imports.wizard.sheetFilterAria')}
              value={sheetFilter}
              onChange={(key) => {
                setSheetFilter(key);
                setPage(1);
              }}
              items={(['all', ...IMPORT_SHEET_TYPES] as const).map((key) => ({
                key,
                label: t(`imports.sheets.${key}`),
              }))}
            />
            <AppFilterPills
              wrap={false}
              ariaLabel={t('imports.wizard.severityFilterAria')}
              value={severityFilter}
              onChange={(sev) => {
                setSeverityFilter(sev);
                setPage(1);
              }}
              items={(['all', 'error', 'warning', 'info_normalized'] as const).map((sev) => ({
                key: sev,
                label: t(`imports.severity.${sev}`),
                testId: `filter-severity-${sev}`,
              }))}
            />
          </div>

          {rowsLoading ? (
            <GlassSkeleton lines={5} />
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">{t('common.emptyList')}</p>
          ) : (
            <div className="flex min-w-0 flex-col gap-2.5">
              {rows.map((row) => {
                const { primary, secondary } = summarizeRow(row);
                const rowIssues = row.issues ?? [];
                return (
                  <div
                    key={row.id}
                    className="surface-inset flex min-w-0 flex-col gap-2.5 rounded-2xl p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone="neutral"
                            showDot={false}
                            label={t(`imports.sheets.${row.sheet_type}`)}
                          />
                          <StatusBadge
                            tone="neutral"
                            showDot={false}
                            label={`${t('imports.wizard.rowNo')} ${num(row.source_row_no)}`}
                          />
                          {isPureLatinCode(primary) ? (
                            <CodePill code={primary} />
                          ) : (
                            <span className="break-words text-xs font-bold text-fg">{primary}</span>
                          )}
                        </div>
                        {secondary ? (
                          <p className="break-words text-xs text-muted">{secondary}</p>
                        ) : null}
                      </div>
                      <StatusBadge
                        tone={rowStatusTone(row.status)}
                        label={t(`imports.status.${row.status}`)}
                        className="shrink-0"
                      />
                    </div>

                    {rowIssues.length > 0 ? (
                      <div className="flex min-w-0 flex-col gap-2 border-t border-line/60 pt-2">
                        {rowIssues.map((iss) => {
                          const isOpen = iss.resolution === 'open';
                          const isCommitted = activeBatch.status === 'committed';
                          const tone =
                            iss.severity === 'error'
                              ? 'danger'
                              : iss.severity === 'warning'
                                ? 'warning'
                                : 'info';
                          const isSwap = iss.rule_code === 'SWAPPED_PLATE_WAYBILL';
                          const issueTitle = t(`imports.issueTitles.${iss.rule_code}`, {
                            defaultValue: iss.rule_code,
                          });
                          const hasActions =
                            !isCommitted &&
                            ((isOpen && isSwap) ||
                              (isOpen && !isSwap && iss.severity !== 'info_normalized') ||
                              !isOpen);
                          return (
                            <div
                              key={iss.id}
                              data-testid={`issue-item-${iss.rule_code}`}
                              className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-line/60 bg-[rgb(var(--surface-rgb)/0.65)] p-3"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge
                                  tone={tone}
                                  showDot={false}
                                  label={t(`imports.severity.${iss.severity}`)}
                                />
                                <span title={iss.rule_code} className="text-xs font-bold text-fg">
                                  {issueTitle}
                                </span>
                                {!isOpen ? (
                                  <StatusBadge
                                    tone="success"
                                    showDot={false}
                                    label={t(`imports.status.${iss.resolution}`)}
                                  />
                                ) : null}
                              </div>

                              <div className="min-w-0">
                                <p className="break-words text-xs leading-relaxed text-fg">
                                  {sanitizeIssueMessage(
                                    isFa ? iss.message_fa : iss.message_en,
                                    isFa,
                                  )}
                                </p>
                                {iss.raw_value || (iss.suggested_value && !isSwap) ? (
                                  <p className="mt-1 break-words text-[11px] leading-relaxed text-muted">
                                    {iss.raw_value ? (
                                      <>
                                        {t('imports.wizard.rawValue')}:{' '}
                                        <bdi dir="ltr" className="font-semibold text-fg">
                                          {formatIssueValue(iss.raw_value, t)}
                                        </bdi>
                                      </>
                                    ) : null}
                                    {iss.raw_value && iss.suggested_value && !isSwap ? ' · ' : null}
                                    {iss.suggested_value && !isSwap ? (
                                      <>
                                        {t('imports.wizard.normalizedValue')}:{' '}
                                        <bdi className="font-semibold text-fg">
                                          {formatIssueValue(iss.suggested_value, t)}
                                        </bdi>
                                      </>
                                    ) : null}
                                  </p>
                                ) : null}
                              </div>

                              {hasActions ? (
                                <div className="flex flex-wrap items-center gap-1.5 border-t border-line/50 pt-2">
                                  {isOpen && isSwap ? (
                                    <AppButton
                                      variant="primary"
                                      size="sm"
                                      data-testid="issue-swap-btn"
                                      disabled={busyIssueId === iss.id}
                                      icon={
                                        <ArrowLeftRight
                                          className="h-3.5 w-3.5"
                                          aria-hidden="true"
                                        />
                                      }
                                      onClick={() => void handleIssueAction(iss, 'accept')}
                                    >
                                      {t('imports.wizard.swapPlateWaybill')}
                                    </AppButton>
                                  ) : null}
                                  {isOpen && !isSwap && iss.severity !== 'info_normalized' ? (
                                    <>
                                      <AppButton
                                        variant="secondary"
                                        size="sm"
                                        data-testid={`issue-override-btn-${iss.rule_code}`}
                                        disabled={busyIssueId === iss.id}
                                        icon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
                                        onClick={() =>
                                          setOverrideTarget({
                                            issue: iss,
                                            value: iss.suggested_value ?? '',
                                            note: '',
                                            error: null,
                                          })
                                        }
                                      >
                                        {t('imports.wizard.overrideBtn')}
                                      </AppButton>
                                      {iss.severity === 'warning' ? (
                                        <AppButton
                                          variant="secondary"
                                          size="sm"
                                          disabled={busyIssueId === iss.id}
                                          onClick={() => void handleIssueAction(iss, 'accept')}
                                        >
                                          {t('imports.wizard.acceptBtn')}
                                        </AppButton>
                                      ) : null}
                                      <AppButton
                                        variant="danger"
                                        size="sm"
                                        disabled={busyIssueId === iss.id}
                                        icon={
                                          <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                                        }
                                        onClick={() => void handleIssueAction(iss, 'skip')}
                                      >
                                        {t('imports.wizard.skipRowBtn')}
                                      </AppButton>
                                    </>
                                  ) : null}
                                  {!isOpen ? (
                                    <AppButton
                                      variant="secondary"
                                      size="sm"
                                      disabled={busyIssueId === iss.id}
                                      icon={
                                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                      }
                                      onClick={() => void handleIssueAction(iss, 'reopen')}
                                    >
                                      {t('imports.wizard.reopenBtn')}
                                    </AppButton>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted">{t('imports.wizard.noIssues')}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <div className="flex items-center gap-2 text-xs text-muted">
              <AppButton
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                {t('imports.records.prevPage')}
              </AppButton>
              <span className="tabular-nums">
                {t('imports.records.pageLabel')} {num(page)} {t('imports.records.ofLabel')}{' '}
                {num(totalPages)}
              </span>
              <AppButton
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                {t('imports.records.nextPage')}
              </AppButton>
            </div>
            <AppButton
              variant="primary"
              size="sm"
              data-testid="review-continue-commit-btn"
              onClick={() => setStage('commit')}
            >
              {t('imports.wizard.goToCommit')}
            </AppButton>
          </div>
        </GlassCard>
      ) : null}

      {/* STAGE 3: TRANSACTIONAL COMMIT */}
      {stage === 'commit' && activeBatch ? (
        <GlassCard halo className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
          {commitResult ? (
            <div className="flex flex-col gap-4" data-testid="import-commit-summary">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-success">
                  <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <h3 className="text-base font-bold text-fg">
                    {t('imports.wizard.commitDoneTitle')}
                  </h3>
                </div>
                <StatusBadge
                  tone="success"
                  label={
                    commitResult.already_committed
                      ? t('imports.wizard.alreadyCommittedBadge')
                      : t('imports.wizard.idempotentBadge')
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.inserted')}
                  value={num(commitTotalInserted)}
                  valueTone="success"
                  valueTestId="commit-inserted-count"
                />
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.updated')}
                  value={num(commitTotalUpdated)}
                  valueTone="info"
                />
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.unchanged')}
                  value={num(commitTotalUnchanged)}
                  valueTestId="commit-unchanged-count"
                />
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.skipped')}
                  value={num(commitResult.skipped_rows)}
                  valueTone="muted"
                />
                <KpiCard
                  size="compact"
                  highlight
                  label={t('imports.wizard.stockMovesCreated')}
                  value={num(commitResult.stock_moves_created)}
                  valueTone="accent"
                  valueTestId="commit-moves-count"
                />
                <KpiCard
                  size="compact"
                  label={t('imports.wizard.legacyMivsCreated')}
                  value={num(commitResult.legacy_mivs_created)}
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {IMPORT_SHEET_TYPES.map((st: ImportSheetType) => {
                  const c = commitResult.counts_by_sheet[st];
                  if (!c) return null;
                  return (
                    <div key={st} className="surface-inset rounded-xl p-3 text-xs">
                      <p className="font-bold text-fg">{t(`imports.sheets.${st}`)}</p>
                      <p className="mt-1 text-muted">
                        {t('imports.wizard.inserted')}:{' '}
                        <strong className="tabular-nums text-fg">{num(c.inserted)}</strong> ·{' '}
                        {t('imports.wizard.unchanged')}:{' '}
                        <strong className="tabular-nums text-fg">{num(c.unchanged)}</strong>
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <AppButton
                  variant="primary"
                  size="md"
                  data-testid="commit-view-records-btn"
                  onClick={onGoToRecords}
                >
                  {t('imports.wizard.viewCommittedBtn')}
                </AppButton>
                <AppButton
                  variant="secondary"
                  size="md"
                  data-testid="commit-stage-another-btn"
                  onClick={() => {
                    setCommitResult(null);
                    setStage('upload');
                  }}
                >
                  {t('imports.wizard.stageAnotherBtn')}
                </AppButton>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {activeBatch.error_count > 0 ? (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.12)] p-4">
                  <AlertTriangle
                    className="mt-0.5 h-5 w-5 shrink-0 text-danger"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-danger">
                      {t('imports.wizard.commitBlockedTitle')}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-fg">
                      {num(activeBatch.error_count)} {t('imports.wizard.commitBlockedDesc')}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[rgb(var(--status-success-rgb)/0.45)] bg-[rgb(var(--status-success-rgb)/0.12)] p-4">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-success"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-fg">
                      {t('imports.wizard.commitReadyTitle')}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      {t('imports.wizard.commitReadyDesc')}
                    </p>
                  </div>
                </div>
              )}

              {!canCommit ? (
                <p className="text-xs font-semibold text-warning">
                  {t('imports.wizard.commitNoPermission')}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <AppButton variant="secondary" size="md" onClick={() => setStage('review')}>
                  {t('imports.wizard.backToReview')}
                </AppButton>
                <AppButton
                  variant="primary"
                  size="md"
                  data-testid="import-commit-btn"
                  disabled={busyCommit || !canCommit || activeBatch.error_count > 0}
                  onClick={() => void handleCommit()}
                >
                  {busyCommit ? t('imports.wizard.committing') : t('imports.wizard.commitBtn')}
                </AppButton>
              </div>
            </div>
          )}
        </GlassCard>
      ) : null}

      {/* Inline Override Modal */}
      <AppModal
        open={Boolean(overrideTarget)}
        onClose={() => setOverrideTarget(null)}
        title={t('imports.wizard.overrideModalTitle')}
        size="md"
        testId="import-override-modal"
      >
        {overrideTarget ? (
          <form
            noValidate
            onSubmit={(e) => void handleOverrideSubmit(e)}
            className="flex flex-col gap-3"
          >
            <FormField label={t('imports.wizard.overrideFieldLabel')} htmlFor="override-field-ro">
              <TextInput
                id="override-field-ro"
                value={
                  overrideTarget.issue.column_key
                    ? formatFieldLabel(overrideTarget.issue.column_key, isFa)
                    : t(`imports.issueTitles.${overrideTarget.issue.rule_code}`, {
                        defaultValue: overrideTarget.issue.rule_code,
                      })
                }
                readOnly
                disabled
              />
            </FormField>
            <FormField
              label={t('imports.wizard.overrideValueLabel')}
              htmlFor="override-value-input"
              required
              error={overrideTarget.error ?? undefined}
            >
              <TextInput
                id="override-value-input"
                data-testid="override-value-input"
                value={overrideTarget.value}
                onChange={(e) =>
                  setOverrideTarget({ ...overrideTarget, value: e.target.value, error: null })
                }
              />
            </FormField>
            <FormField label={t('imports.wizard.overrideNoteLabel')} htmlFor="override-note-input">
              <TextInput
                id="override-note-input"
                value={overrideTarget.note}
                onChange={(e) => setOverrideTarget({ ...overrideTarget, note: e.target.value })}
              />
            </FormField>
            <div className="flex items-center justify-end gap-2 pt-2">
              <AppButton variant="secondary" size="sm" onClick={() => setOverrideTarget(null)}>
                {t('common.cancel')}
              </AppButton>
              <AppButton
                type="submit"
                variant="primary"
                size="sm"
                data-testid="override-submit-btn"
                disabled={busyIssueId === overrideTarget.issue.id}
              >
                {t('imports.wizard.overrideSave')}
              </AppButton>
            </div>
          </form>
        ) : null}
      </AppModal>
    </div>
  );
}
