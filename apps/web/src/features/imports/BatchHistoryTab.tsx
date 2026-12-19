import type { ImportBatch } from '@samaan/shared';
import { CheckCircle2, Download, ExternalLink, History, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, AppModal, GlassCard, StatusBadge } from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type { ClearImportProjectDataResponseDto } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { batchStatusTone, triggerBlobDownload } from './importHelpers';

export interface BatchHistoryTabProps {
  canStage: boolean;
  canExport: boolean;
  canViewFinancials: boolean;
  isOwner?: boolean;
  batches: readonly ImportBatch[];
  onOpenBatch: (batchId: string) => void;
  onDataCleared?: () => void;
}

export function BatchHistoryTab({
  canStage,
  canExport,
  canViewFinancials,
  isOwner = false,
  batches,
  onOpenBatch,
  onDataCleared,
}: BatchHistoryTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num, dateTimeTehran } = useFormat();
  const isFa = prefs.language === 'fa';
  const [exporting, setExporting] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearResult, setClearResult] = useState<ClearImportProjectDataResponseDto | null>(null);

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await samaanApi.importExportWorkbook({ includeFinancials: canViewFinancials });
      triggerBlobDownload(res.blob, res.filename);
    } finally {
      setExporting(false);
    }
  };

  const handleClearProjectData = async () => {
    setClearing(true);
    try {
      const res = await samaanApi.importClearProjectData();
      setClearResult(res);
      setClearModalOpen(false);
      onDataCleared?.();
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {canExport ? (
        <GlassCard
          halo
          className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
        >
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-fg">{t('imports.history.exportCardTitle')}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {t('imports.history.exportCardDesc')}
            </p>
          </div>
          <AppButton
            variant="primary"
            size="md"
            disabled={exporting}
            className="w-full shrink-0 sm:w-auto"
            icon={<Download className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void handleExport()}
          >
            {exporting ? t('imports.records.exporting') : t('imports.records.exportBtn')}
          </AppButton>
        </GlassCard>
      ) : null}

      <GlassCard className="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-accent" aria-hidden="true" />
          <h3 className="text-sm font-bold text-fg">
            {t('imports.history.title')} ({num(batches.length)})
          </h3>
        </div>
        {!canStage || batches.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">
            {canStage ? t('imports.history.noBatches') : t('imports.wizard.noStagePermission')}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {batches.map((b) => {
              const dt = dateTimeTehran(b.created_at);
              const sheets = b.summary?.sheets ?? [];
              const hasSheets = sheets.length > 0;
              const sumRows = hasSheets
                ? sheets.reduce((acc, s) => acc + s.total_rows, 0)
                : b.total_rows;
              const sumErr = hasSheets
                ? sheets.reduce((acc, s) => acc + s.error_count, 0)
                : b.error_count;
              const sumWarn = hasSheets
                ? sheets.reduce((acc, s) => acc + s.warning_count, 0)
                : b.warning_count;
              const sumInfo = hasSheets
                ? sheets.reduce((acc, s) => acc + s.info_count, 0)
                : b.info_count;
              const isCommitted = b.status === 'committed';
              const skippedRows = b.commit_result?.skipped_rows ?? 0;

              return (
                <GlassCard
                  key={b.id}
                  variant="inset"
                  data-testid="history-batch-card"
                  className="flex min-w-0 flex-col gap-3 px-3.5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <p
                      data-testid="history-batch-filename"
                      className="break-all font-bold leading-snug text-fg"
                    >
                      <bdi dir="ltr">{b.filename}</bdi>
                    </p>
                    <p title={dt.fullText} className="tabular-nums text-[11px] text-muted">
                      <bdi dir="ltr">{isFa ? dt.jalaliDateTime : dt.gregorianDateTime}</bdi> ·{' '}
                      {t('imports.history.rowsCol')}:{' '}
                      <strong className="text-fg">{num(sumRows)}</strong>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge
                        tone="danger"
                        showDot={false}
                        label={`${t('imports.counts.errors')}: ${num(isCommitted ? sumErr : b.error_count)}`}
                      />
                      <StatusBadge
                        tone="warning"
                        showDot={false}
                        label={`${t('imports.counts.warnings')}: ${num(isCommitted ? sumWarn : b.warning_count)}`}
                      />
                      <StatusBadge
                        tone="info"
                        showDot={false}
                        label={`${t('imports.counts.normalized')}: ${num(sumInfo)}`}
                      />
                      {isCommitted && skippedRows > 0 ? (
                        <StatusBadge
                          tone="neutral"
                          showDot={false}
                          label={t('imports.wizard.skippedRowsHint', { count: num(skippedRows) })}
                        />
                      ) : null}
                      <StatusBadge
                        tone={batchStatusTone(b.status)}
                        label={t(`imports.statusShort.${b.status}`)}
                      />
                    </div>
                  </div>
                  <AppButton
                    variant="secondary"
                    size="sm"
                    data-testid="history-open-batch-btn"
                    className="w-full shrink-0 sm:w-auto"
                    icon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => onOpenBatch(b.id)}
                  >
                    {t('imports.history.openInWizard')}
                  </AppButton>
                </GlassCard>
              );
            })}
          </div>
        )}
      </GlassCard>

      {clearResult ? (
        <div
          role="status"
          data-testid="clear-import-data-notice"
          className="flex items-start gap-2 rounded-2xl border border-[rgb(var(--status-success-rgb)/0.45)] bg-[rgb(var(--status-success-rgb)/0.12)] px-4 py-3 text-xs font-semibold text-success"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">
            {t('imports.history.clearSuccess', {
              batches: num(clearResult.deleted_counts.batches),
              records: num(
                clearResult.deleted_counts.in_transit +
                  clearResult.deleted_counts.general +
                  clearResult.deleted_counts.detail +
                  clearResult.deleted_counts.freight_liquidity,
              ),
            })}
          </span>
        </div>
      ) : null}

      {isOwner ? (
        <GlassCard className="flex min-w-0 flex-col gap-3 border-[rgb(var(--status-danger-rgb)/0.38)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-danger">
              {t('imports.history.clearSectionTitle')}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {t('imports.history.clearSectionDesc')}
            </p>
          </div>
          <AppButton
            variant="danger"
            size="sm"
            data-testid="clear-import-data-btn"
            disabled={clearing}
            className="w-full shrink-0 sm:w-auto"
            icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setClearModalOpen(true)}
          >
            {clearing ? t('imports.history.clearing') : t('imports.history.clearBtn')}
          </AppButton>
        </GlassCard>
      ) : null}

      <AppModal
        open={clearModalOpen}
        onClose={() => !clearing && setClearModalOpen(false)}
        title={t('imports.history.clearModalTitle')}
        size="md"
        testId="clear-import-data-modal"
      >
        <div className="flex flex-col gap-4">
          <p className="text-xs leading-relaxed text-fg">{t('imports.history.clearModalDesc')}</p>
          <div className="flex items-center justify-end gap-2">
            <AppButton
              variant="secondary"
              size="sm"
              disabled={clearing}
              onClick={() => setClearModalOpen(false)}
            >
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="danger"
              size="sm"
              data-testid="clear-import-data-confirm-btn"
              disabled={clearing}
              onClick={() => void handleClearProjectData()}
            >
              {clearing ? t('imports.history.clearing') : t('imports.history.clearConfirmBtn')}
            </AppButton>
          </div>
        </div>
      </AppModal>
    </div>
  );
}
