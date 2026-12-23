import { compareDec } from '@samaan/shared';
import {
  AlertTriangle,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Eye,
  PackageCheck,
  Shield,
} from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  CodePill,
  DataTable,
  type DataTableColumn,
  GlassCard,
  KpiCard,
  SectionHeader,
  StatusBadge,
} from '../../components/ui';
import type { OpsBmrLineDto, OpsRecentDocDto, OpsSummaryDto } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { daysSinceIso, opsStatusTone } from './opsHelpers';
import type { OpsNavTarget } from './opsTypes';

export interface OpsOverviewTabProps {
  summary: OpsSummaryDto | null;
  lotLines: readonly OpsBmrLineDto[];
  canDraft: boolean;
  onNavigateTarget: (target: OpsNavTarget) => void;
  onOpenLotLedger: (lotId: string) => void;
}

export function OpsOverviewTab({
  summary,
  lotLines,
  canDraft,
  onNavigateTarget,
  onOpenLotLedger,
}: OpsOverviewTabProps) {
  const { t } = useTranslation();
  const { num, qty, date, dateTimeTehran } = useFormat();

  const awaitingLots = useMemo(() => {
    const today = summary?.as_of_date ?? '';
    return lotLines
      .filter((l) => compareDec(l.org_unopened, 0) > 0 || compareDec(l.contractor_unopened, 0) > 0)
      .map((l) => ({
        ...l,
        ageDays: daysSinceIso(l.arrival_date, today),
      }))
      .sort((a, b) => b.ageDays - a.ageDays);
  }, [lotLines, summary?.as_of_date]);

  const recentColumns: readonly DataTableColumn<OpsRecentDocDto>[] = useMemo(
    () => [
      {
        key: 'docNo',
        header: t('ops.overview.colDocNo'),
        frozen: true,
        widthPx: 156,
        cell: (row) => <CodePill code={row.doc_no} tone="accent" />,
        exportValue: (row) => row.doc_no,
      },
      {
        key: 'type',
        header: t('ops.overview.colType'),
        widthPx: 172,
        cell: (row) => (
          <span className="text-xs font-medium text-fg">
            {t(`ops.docTypes.${row.doc_type}`, { defaultValue: row.doc_type })}
          </span>
        ),
        exportValue: (row) => t(`ops.docTypes.${row.doc_type}`, { defaultValue: row.doc_type }),
      },
      {
        key: 'date',
        header: t('ops.overview.colDate'),
        widthPx: 178,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums text-fg">
            <bdi dir="ltr">{dateTimeTehran(row.created_at).jalaliDateTime}</bdi>
          </span>
        ),
        exportValue: (row) => date(row.doc_date).jalali,
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 148,
        cell: (row) => (
          <StatusBadge
            tone={opsStatusTone(row.status)}
            label={t(`ops.statuses.${row.status}`, { defaultValue: row.status })}
          />
        ),
        exportValue: (row) => t(`ops.statuses.${row.status}`, { defaultValue: row.status }),
      },
      {
        key: 'action',
        header: t('ops.overview.colAction'),
        align: 'center',
        widthPx: 120,
        cell: (row) => (
          <AppButton
            size="xs"
            variant="secondary"
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              if (row.doc_type === 'arrival') {
                onNavigateTarget({ tab: 'arrivalOpi', subTab: 'arrival' });
              } else if (row.doc_type === 'opi') {
                onNavigateTarget({ tab: 'arrivalOpi', subTab: 'opi' });
              } else if (row.doc_type === 'gcv') {
                onNavigateTarget({ tab: 'gcv' });
              } else if (row.doc_type === 'miv') {
                onNavigateTarget({ tab: 'miv' });
              } else {
                onNavigateTarget({ tab: 'smrBmr', subTab: 'smr' });
              }
            }}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, dateTimeTehran, onNavigateTarget, t],
  );

  return (
    <div className="flex flex-col gap-[var(--density-gap)]" data-testid="ops-overview-tab">
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <KpiCard
          size="compact"
          testId="ops-kpi-awaiting-opi"
          label={t('ops.overview.kpiAwaitingOpi')}
          value={num(summary?.awaiting_opi_lots ?? 0)}
          valueTone={(summary?.awaiting_opi_30d ?? 0) > 0 ? 'danger' : 'warning'}
          subtitle={t('ops.overview.kpiAwaitingSub', {
            d15: num(summary?.awaiting_opi_15d ?? 0),
            d30: num(summary?.awaiting_opi_30d ?? 0),
          })}
          icon={<PackageCheck className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="compact"
          testId="ops-kpi-partial-mivs"
          label={t('ops.overview.kpiPartialMiv')}
          value={num(summary?.active_partial_mivs ?? 0)}
          valueTone="info"
          subtitle={t('ops.overview.kpiPartialMivSub', {
            total: num(summary?.open_miv_requests ?? 0),
          })}
          icon={<ClipboardList className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="compact"
          testId="ops-kpi-temp-open"
          label={t('ops.overview.kpiTempOpen')}
          value={num(summary?.open_temp_entries ?? 0)}
          valueTone={(summary?.overdue_temp_entries ?? 0) > 0 ? 'danger' : 'default'}
          subtitle={t('ops.overview.kpiTempOverdue', {
            count: num(summary?.overdue_temp_entries ?? 0),
          })}
          icon={<Clock className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="compact"
          testId="ops-kpi-quarantine"
          label={t('ops.overview.kpiQuarantine')}
          value={num(summary?.open_quarantine_lots ?? 0)}
          valueTone={(summary?.open_quarantine_lots ?? 0) > 0 ? 'warning' : 'success'}
          subtitle={t('ops.overview.kpiQuarantineSub')}
          icon={<AlertTriangle className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="compact"
          testId="ops-kpi-guard-pending"
          label={t('ops.overview.kpiGuardPending')}
          value={
            summary?.guard_pre_entry_enabled === false
              ? '-'
              : num(summary?.pending_pre_entries ?? 0)
          }
          valueTone="accent"
          subtitle={
            summary?.guard_pre_entry_enabled === false
              ? t('ops.overview.kpiGuardDisabled')
              : t('ops.overview.kpiGuardSub')
          }
          icon={<Shield className="h-4 w-4" aria-hidden="true" />}
        />
      </section>

      <GlassCard halo className="flex flex-col gap-3 p-4" data-testid="ops-aging-alerts-panel">
        <SectionHeader
          title={t('ops.overview.agingTitle')}
          subtitle={t('ops.overview.agingSubtitle')}
          actions={
            canDraft ? (
              <AppButton
                size="sm"
                variant="secondary"
                icon={<ClipboardCheck className="h-4 w-4" aria-hidden="true" />}
                onClick={() => onNavigateTarget({ tab: 'arrivalOpi', subTab: 'opi' })}
              >
                {t('ops.actions.startOpi')}
              </AppButton>
            ) : undefined
          }
        />

        {awaitingLots.length === 0 ? (
          <p className="text-xs text-muted">{t('ops.overview.agingEmpty')}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {awaitingLots.map((lot) => {
              const tone = lot.ageDays >= 30 ? 'danger' : lot.ageDays >= 15 ? 'warning' : 'neutral';
              const ageBadgeLabel =
                lot.ageDays >= 30
                  ? t('ops.overview.agingCritical')
                  : lot.ageDays >= 15
                    ? t('ops.overview.agingWarning')
                    : t('ops.overview.agingNormal');
              return (
                <li
                  key={lot.lot_id}
                  className="surface-inset flex flex-col justify-between gap-2.5 rounded-xl p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-fg" dir="ltr">
                        {lot.description_en ?? '-'}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {lot.packing_list_no ? (
                          <CodePill code={lot.packing_list_no} tone="accent" />
                        ) : null}
                        {lot.package_no ? <CodePill code={lot.package_no} /> : null}
                        <span className="text-xs font-semibold tabular-nums text-muted">
                          {qty(lot.org_unopened)} {lot.uom ?? ''}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge tone={tone} label={ageBadgeLabel} />
                      <span className="text-[11px] tabular-nums text-muted">
                        {t('ops.overview.agingDays', { days: num(lot.ageDays) })}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/60 pt-2">
                    <AppButton
                      size="xs"
                      variant="secondary"
                      onClick={() => onOpenLotLedger(lot.lot_id)}
                    >
                      {t('ops.actions.viewLedger')}
                    </AppButton>
                    {canDraft ? (
                      <AppButton
                        size="xs"
                        variant="primary"
                        onClick={() =>
                          onNavigateTarget({ tab: 'arrivalOpi', subTab: 'opi', openCreate: true })
                        }
                      >
                        {t('ops.actions.startOpi')}
                      </AppButton>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </GlassCard>

      <DataTable
        rows={summary?.recent_documents ?? []}
        getRowId={(r) => `${r.doc_type}-${r.id}`}
        columns={recentColumns}
        title={t('ops.overview.recentTitle')}
        subtitle={t('ops.overview.recentSubtitle')}
      />
    </div>
  );
}
