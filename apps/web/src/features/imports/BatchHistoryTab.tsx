import type { ImportBatch } from '@samaan/shared';
import { Download, ExternalLink, History } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, GlassCard, StatusBadge } from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { batchStatusTone, triggerBlobDownload } from './importHelpers';

export interface BatchHistoryTabProps {
  canStage: boolean;
  canExport: boolean;
  canViewFinancials: boolean;
  batches: readonly ImportBatch[];
  onOpenBatch: (batchId: string) => void;
}

export function BatchHistoryTab({
  canStage,
  canExport,
  canViewFinancials,
  batches,
  onOpenBatch,
}: BatchHistoryTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num, dateTimeTehran } = useFormat();
  const isFa = prefs.language === 'fa';
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const res = await samaanApi.importExportWorkbook({ includeFinancials: canViewFinancials });
      triggerBlobDownload(res.blob, res.filename);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {canExport ? (
        <GlassCard halo className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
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
              return (
                <div
                  key={b.id}
                  className="surface-inset flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-fg">{b.filename}</p>
                    <p title={dt.fullText} className="mt-0.5 tabular-nums text-[11px] text-muted">
                      {isFa ? dt.jalaliDateTime : dt.gregorianDateTime} ·{' '}
                      {t('imports.history.rowsCol')}: {num(b.total_rows)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge tone="danger" showDot={false} label={num(b.error_count)} />
                    <StatusBadge tone="warning" showDot={false} label={num(b.warning_count)} />
                    <StatusBadge
                      tone={batchStatusTone(b.status)}
                      label={t(`imports.status.${b.status}`)}
                    />
                    <AppButton
                      variant="secondary"
                      size="xs"
                      icon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => onOpenBatch(b.id)}
                    >
                      {t('imports.history.openInWizard')}
                    </AppButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
