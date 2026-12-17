import { IMPORT_SHEET_TYPES, type ImportSheetType } from '@samaan/shared';
import { Download, Eye, Lock, Search } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppDrawer,
  AppFilterPills,
  CodePill,
  DataTable,
  type DataTableColumn,
  GlassCard,
  GlassSkeleton,
  KpiCard,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type {
  LegacyDetailRecordDto,
  LegacyGeneralRecordDto,
  LegacyInTransitRecordDto,
  LegacyLiquidityRecordDto,
} from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import {
  FINANCIAL_CUSTOM_KEY_RE,
  formatCustomFieldKey,
  formatRecordStatus,
  isPlainNumericString,
  isPureLatinCode,
  triggerBlobDownload,
} from './importHelpers';

export interface RecordsExplorerTabProps {
  canViewFinancials: boolean;
  canExport: boolean;
  refreshSignal: number;
}

type AnyLegacyRecord =
  | LegacyInTransitRecordDto
  | LegacyGeneralRecordDto
  | LegacyDetailRecordDto
  | LegacyLiquidityRecordDto;

function renderCodeOrText(val: string | null | undefined) {
  if (!val) return <span className="text-muted">-</span>;
  return isPureLatinCode(val) ? <CodePill code={val} /> : <span>{val}</span>;
}

export function RecordsExplorerTab({
  canViewFinancials,
  canExport,
  refreshSignal,
}: RecordsExplorerTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num, qty, date } = useFormat();
  const isFa = prefs.language === 'fa';

  const visibleSheets = useMemo(
    () =>
      canViewFinancials
        ? IMPORT_SHEET_TYPES
        : IMPORT_SHEET_TYPES.filter((s) => s !== 'freight_liquidity'),
    [canViewFinancials],
  );

  const [sheet, setSheet] = useState<ImportSheetType>('detail');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [records, setRecords] = useState<AnyLegacyRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportDone, setExportDone] = useState(false);
  const [drawerRecord, setDrawerRecord] = useState<{
    sheet: ImportSheetType;
    record: AnyLegacyRecord;
  } | null>(null);

  useEffect(() => {
    if (!canViewFinancials && sheet === 'freight_liquidity') {
      setSheet('detail');
    }
  }, [canViewFinancials, sheet]);

  const loadRecords = useCallback(async () => {
    if (!canViewFinancials && sheet === 'freight_liquidity') {
      setRecords([]);
      setTotal(0);
      return;
    }
    setLoading(true);
    try {
      const res = await samaanApi.importListRecords(sheet, { search, page, page_size: 25 });
      setRecords(res.records as AnyLegacyRecord[]);
      setTotal(res.total);
    } finally {
      setLoading(false);
    }
  }, [canViewFinancials, page, search, sheet]);

  useEffect(() => {
    if (refreshSignal >= 0) {
      void loadRecords();
    }
  }, [loadRecords, refreshSignal]);

  const handleExport = async () => {
    setExporting(true);
    setExportDone(false);
    try {
      const res = await samaanApi.importExportWorkbook({ includeFinancials: canViewFinancials });
      triggerBlobDownload(res.blob, res.filename);
      setExportDone(true);
    } finally {
      setExporting(false);
    }
  };

  const renderMoney = useCallback(
    (raw: string | null | undefined) => {
      if (!canViewFinancials || raw === null || raw === undefined || raw === '') {
        if (!canViewFinancials) {
          return (
            <StatusBadge tone="neutral" showDot={false} label={t('imports.records.redactedCell')} />
          );
        }
        return <span className="text-muted">-</span>;
      }
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return <span>{raw}</span>;
      return (
        <span className="tabular-nums font-semibold">
          {num(parsed)} {t('imports.records.irrUnit')}
        </span>
      );
    },
    [canViewFinancials, num, t],
  );

  const formatDateCell = useCallback(
    (iso: string | null | undefined) => {
      if (!iso) return <span className="text-muted">-</span>;
      const d = date(iso);
      return (
        <span className="tabular-nums" title={isFa ? d.gregorian : d.jalali}>
          {d.text}
        </span>
      );
    },
    [date, isFa],
  );

  const detailColumns = useMemo<DataTableColumn<LegacyDetailRecordDto>[]>(
    () => [
      {
        key: 'packing',
        header: t('imports.records.cols.packingList'),
        widthPx: 145,
        cell: (r) => renderCodeOrText(r.packing_list_no),
        exportValue: (r) => r.packing_list_no ?? '',
      },
      {
        key: 'pkg',
        header: t('imports.records.cols.packageNo'),
        widthPx: 110,
        cell: (r) => renderCodeOrText(r.package_no),
        exportValue: (r) => r.package_no ?? '',
      },
      {
        key: 'tag',
        header: t('imports.records.cols.tagKks'),
        widthPx: 145,
        cell: (r) => renderCodeOrText(r.tag_kks),
        exportValue: (r) => r.tag_kks ?? '',
      },
      {
        key: 'desc',
        header: t('imports.records.cols.description'),
        widthPx: 210,
        cell: (r) => (
          <span className="line-clamp-1">
            {isFa ? r.description_fa || r.description_en || '-' : r.description_en || '-'}
          </span>
        ),
        exportValue: (r) => r.description_en ?? '',
      },
      {
        key: 'unit',
        header: t('imports.records.cols.unit'),
        widthPx: 95,
        cell: (r) => renderCodeOrText(r.unit_code),
        exportValue: (r) => r.unit_code ?? '',
      },
      {
        key: 'sc',
        header: t('imports.records.cols.storageClass'),
        widthPx: 95,
        cell: (r) =>
          r.storage_class ? (
            <StatusBadge tone="info" showDot={false} label={`MD1 ${r.storage_class}`} />
          ) : (
            <span className="text-muted">-</span>
          ),
        exportValue: (r) => r.storage_class ?? '',
      },
      {
        key: 'qty',
        header: t('imports.records.cols.qtyReceived'),
        widthPx: 110,
        align: 'end',
        cell: (r) => (
          <span className="tabular-nums font-semibold">
            {r.qty_received ? qty(r.qty_received) : '-'} {r.uom ?? ''}
          </span>
        ),
        exportValue: (r) => r.qty_received ?? '',
      },
      {
        key: 'opi',
        header: t('imports.records.cols.opiNo'),
        widthPx: 125,
        cell: (r) => renderCodeOrText(r.opi_no),
        exportValue: (r) => r.opi_no ?? '',
      },
      {
        key: 'actions',
        header: t('imports.records.cols.actions'),
        widthPx: 148,
        cell: (r) => (
          <AppButton
            variant="secondary"
            size="sm"
            data-testid={`open-record-${r.tag_kks || r.packing_list_no || r.id}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setDrawerRecord({ sheet: 'detail', record: r })}
          >
            {t('imports.records.openDetails')}
          </AppButton>
        ),
      },
    ],
    [isFa, qty, t],
  );

  const transitColumns = useMemo<DataTableColumn<LegacyInTransitRecordDto>[]>(
    () => [
      {
        key: 'rel',
        header: t('imports.records.cols.releaseNo'),
        widthPx: 135,
        cell: (r) => renderCodeOrText(r.release_no),
      },
      {
        key: 'pl',
        header: t('imports.records.cols.packingList'),
        widthPx: 140,
        cell: (r) => renderCodeOrText(r.packing_list_no),
      },
      {
        key: 'desc',
        header: t('imports.records.cols.description'),
        widthPx: 200,
        cell: (r) => <span className="line-clamp-1">{r.description ?? '-'}</span>,
      },
      {
        key: 'unit',
        header: t('imports.records.cols.unit'),
        widthPx: 95,
        cell: (r) => renderCodeOrText(r.unit_code),
      },
      {
        key: 'wb',
        header: t('imports.records.cols.waybill'),
        widthPx: 135,
        cell: (r) => renderCodeOrText(r.waybill_no),
      },
      {
        key: 'freight',
        header: t('imports.records.cols.freightIrr'),
        widthPx: 155,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.freight_amount_irr),
      },
      {
        key: 'status',
        header: t('imports.records.cols.status'),
        widthPx: 120,
        cell: (r) => (
          <StatusBadge tone="info" showDot={false} label={formatRecordStatus(r.status, t)} />
        ),
        exportValue: (r) => formatRecordStatus(r.status, t),
      },
      {
        key: 'actions',
        header: t('imports.records.cols.actions'),
        widthPx: 148,
        cell: (r) => (
          <AppButton
            variant="secondary"
            size="sm"
            data-testid={`open-record-in_transit-${r.packing_list_no || r.release_no || r.id}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setDrawerRecord({ sheet: 'in_transit', record: r })}
          >
            {t('imports.records.openDetails')}
          </AppButton>
        ),
      },
    ],
    [renderMoney, t],
  );

  const generalColumns = useMemo<DataTableColumn<LegacyGeneralRecordDto>[]>(
    () => [
      {
        key: 'an',
        header: t('imports.records.cols.arrivalNo'),
        widthPx: 185,
        cell: (r) => (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {renderCodeOrText(r.arrival_notice_no)}
            {r.is_hand_carry ? (
              <StatusBadge tone="pending" showDot={false} label="HC" className="shrink-0" />
            ) : null}
          </div>
        ),
      },
      {
        key: 'date',
        header: t('imports.records.cols.arrivalDate'),
        widthPx: 120,
        cell: (r) => formatDateCell(r.arrival_date),
      },
      {
        key: 'pl',
        header: t('imports.records.cols.packingList'),
        widthPx: 140,
        cell: (r) => renderCodeOrText(r.packing_list_no),
      },
      {
        key: 'sup',
        header: t('imports.records.cols.supplier'),
        widthPx: 185,
        sensitive: true,
        cell: (r) => <span className="line-clamp-1">{r.supplier_name ?? '-'}</span>,
      },
      {
        key: 'gross',
        header: t('imports.records.cols.grossWeight'),
        widthPx: 120,
        align: 'end',
        cell: (r) => (
          <span className="tabular-nums">
            {r.shipment_gross_weight_kg ? qty(r.shipment_gross_weight_kg) : '-'}
          </span>
        ),
      },
      {
        key: 'freight',
        header: t('imports.records.cols.freightIrr'),
        widthPx: 155,
        align: 'end',
        sensitive: true,
        cell: (r) => {
          const val = r.custom_fields?.['مبلغ کرایه حمل'];
          return renderMoney(val !== null && val !== undefined ? String(val) : null);
        },
      },
      {
        key: 'actions',
        header: t('imports.records.cols.actions'),
        widthPx: 148,
        cell: (r) => (
          <AppButton
            variant="secondary"
            size="sm"
            data-testid={`open-record-general-${r.arrival_notice_no || r.packing_list_no || r.id}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setDrawerRecord({ sheet: 'general', record: r })}
          >
            {t('imports.records.openDetails')}
          </AppButton>
        ),
      },
    ],
    [formatDateCell, qty, renderMoney, t],
  );

  const liquidityColumns = useMemo<DataTableColumn<LegacyLiquidityRecordDto>[]>(
    () => [
      {
        key: 'req',
        header: t('imports.records.cols.requestNo'),
        widthPx: 145,
        cell: (r) => renderCodeOrText(r.request_no),
      },
      {
        key: 'reqDate',
        header: t('imports.records.cols.requestDate'),
        widthPx: 120,
        cell: (r) => formatDateCell(r.request_date),
      },
      {
        key: 'ship',
        header: t('imports.records.cols.shipmentNo'),
        widthPx: 165,
        cell: (r) => <span className="whitespace-pre-line text-xs">{r.shipment_no ?? '-'}</span>,
      },
      {
        key: 'freight',
        header: t('imports.records.cols.freightIrr'),
        widthPx: 150,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.freight_amount_irr),
      },
      {
        key: 'unload',
        header: t('imports.records.cols.unloadingIrr'),
        widthPx: 150,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.unloading_amount_irr),
      },
      {
        key: 'total',
        header: t('imports.records.cols.totalIrr'),
        widthPx: 155,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.total_amount_irr),
      },
      {
        key: 'settle',
        header: t('imports.records.cols.settlementDate'),
        widthPx: 120,
        cell: (r) => formatDateCell(r.settlement_date),
      },
      {
        key: 'actions',
        header: t('imports.records.cols.actions'),
        widthPx: 148,
        cell: (r) => (
          <AppButton
            variant="secondary"
            size="sm"
            data-testid={`open-record-liquidity-${r.request_no || r.id}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setDrawerRecord({ sheet: 'freight_liquidity', record: r })}
          >
            {t('imports.records.openDetails')}
          </AppButton>
        ),
      },
    ],
    [formatDateCell, renderMoney, t],
  );

  const totalPages = Math.max(1, Math.ceil(total / 25));

  const ledgerEntries = (balances: Record<string, string>) => [
    {
      key: 'org_unopened',
      label: t('imports.records.bucketOrgUnopened'),
      val: balances.org_unopened,
    },
    { key: 'org_good', label: t('imports.records.bucketOrgGood'), val: balances.org_good },
    {
      key: 'org_quarantine',
      label: t('imports.records.bucketOrgQuarantine'),
      val: balances.org_quarantine,
    },
    {
      key: 'contractor_good',
      label: t('imports.records.bucketContractorGood'),
      val: balances.contractor_good,
    },
    {
      key: 'site_installed_good',
      label: t('imports.records.bucketSiteInstalled'),
      val: balances.site_installed_good,
    },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <GlassCard className="flex min-w-0 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <AppFilterPills
              wrap={false}
              ariaLabel={t('imports.wizard.sheetFilterAria')}
              value={sheet}
              onChange={(st) => {
                setSheet(st);
                setPage(1);
              }}
              items={visibleSheets.map((st) => ({
                key: st,
                label: t(`imports.sheets.${st}`),
                testId: `records-sheet-tab-${st}`,
              }))}
            />
            {!canViewFinancials ? (
              <span
                data-testid="financial-redacted-badge"
                className="surface-inset inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold text-warning"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {t('imports.records.financialRedactedBadge')}
              </span>
            ) : null}
          </div>

          {canExport ? (
            <AppButton
              variant="primary"
              size="sm"
              data-testid="export-legacy-workbook-btn"
              disabled={exporting}
              icon={<Download className="h-4 w-4" aria-hidden="true" />}
              onClick={() => void handleExport()}
            >
              {exporting ? t('imports.records.exporting') : t('imports.records.exportBtn')}
            </AppButton>
          ) : null}
        </div>

        <div className="relative max-w-md">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <TextInput
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t('imports.records.searchPlaceholder')}
            className="ps-9"
          />
        </div>

        {exportDone ? (
          <p className="text-xs font-semibold text-success" role="status">
            {t('imports.records.exportSuccess')}
          </p>
        ) : null}
      </GlassCard>

      {loading ? (
        <GlassCard className="p-5">
          <GlassSkeleton lines={6} />
        </GlassCard>
      ) : sheet === 'detail' ? (
        <DataTable<LegacyDetailRecordDto>
          rows={records as LegacyDetailRecordDto[]}
          getRowId={(r) => r.id}
          columns={detailColumns}
          title={t('imports.sheets.detail')}
          heightClass="max-h-[420px]"
        />
      ) : sheet === 'in_transit' ? (
        <DataTable<LegacyInTransitRecordDto>
          rows={records as LegacyInTransitRecordDto[]}
          getRowId={(r) => r.id}
          columns={transitColumns}
          title={t('imports.sheets.in_transit')}
          heightClass="max-h-[420px]"
        />
      ) : sheet === 'general' ? (
        <DataTable<LegacyGeneralRecordDto>
          rows={records as LegacyGeneralRecordDto[]}
          getRowId={(r) => r.id}
          columns={generalColumns}
          title={t('imports.sheets.general')}
          heightClass="max-h-[420px]"
        />
      ) : (
        <DataTable<LegacyLiquidityRecordDto>
          rows={records as LegacyLiquidityRecordDto[]}
          getRowId={(r) => r.id}
          columns={liquidityColumns}
          title={t('imports.sheets.freight_liquidity')}
          heightClass="max-h-[420px]"
        />
      )}

      {totalPages > 1 ? (
        <div className="flex items-center justify-center gap-2 text-xs text-muted">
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
      ) : null}

      {/* Detail & Ledger Drawer */}
      <AppDrawer
        open={Boolean(drawerRecord)}
        onClose={() => setDrawerRecord(null)}
        side="end"
        widthClass="max-w-lg"
        title={t('imports.records.drawerTitle')}
        subtitle={drawerRecord ? t(`imports.sheets.${drawerRecord.sheet}`) : undefined}
        testId="record-detail-drawer"
      >
        {drawerRecord
          ? (() => {
              const renderKvList = (
                fields: ReadonlyArray<{
                  key: string;
                  label: string;
                  value: ReactNode;
                  full?: boolean;
                }>,
              ) => (
                <dl
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                  data-testid="drawer-primary-fields"
                >
                  {fields.map((item) => (
                    <GlassCard
                      key={item.key}
                      variant="inset"
                      className={`flex min-w-0 flex-col gap-1 p-3 text-xs ${item.full ? 'sm:col-span-2' : ''}`.trim()}
                    >
                      <dt className="font-semibold text-muted">{item.label}</dt>
                      <dd className="min-w-0 break-words font-semibold text-fg">{item.value}</dd>
                    </GlassCard>
                  ))}
                </dl>
              );

              const formatWeight = (raw: string | null | undefined) =>
                raw ? (
                  <span className="tabular-nums">
                    {qty(raw)} {t('imports.records.kgUnit')}
                  </span>
                ) : (
                  <span className="text-muted">-</span>
                );

              const formatCustomValue = (key: string, val: unknown): ReactNode => {
                const isFin = FINANCIAL_CUSTOM_KEY_RE.test(key);
                if (isFin) {
                  return renderMoney(val !== null && val !== undefined ? String(val) : null);
                }
                if (val === null || val === undefined || val === '') {
                  return <span className="text-muted">-</span>;
                }
                if (typeof val === 'boolean') {
                  return val ? t('common.yes') : t('common.no');
                }
                if (typeof val === 'number' && Number.isFinite(val)) {
                  return <span className="tabular-nums">{qty(val)}</span>;
                }
                const str = String(val).trim();
                if (isPlainNumericString(str)) {
                  return <span className="tabular-nums">{qty(str)}</span>;
                }
                return str;
              };

              const extraCustomEntries = Object.entries(
                drawerRecord.record.custom_fields ?? {},
              ).filter(([k]) => {
                if (k.startsWith('_')) return false;
                if (drawerRecord.sheet === 'general' && k === 'مبلغ کرایه حمل') return false;
                return true;
              });

              return (
                <div className="flex flex-col gap-4">
                  {drawerRecord.sheet === 'detail'
                    ? (() => {
                        const lot = drawerRecord.record as LegacyDetailRecordDto;
                        return (
                          <>
                            <GlassCard
                              variant="inset"
                              halo
                              className="flex flex-col gap-2 overflow-hidden p-3.5"
                            >
                              <p className="text-sm font-bold text-fg">
                                {isFa
                                  ? lot.description_fa || lot.description_en || '-'
                                  : lot.description_en || '-'}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {lot.packing_list_no ? (
                                  <CodePill code={lot.packing_list_no} />
                                ) : null}
                                {lot.package_no ? <CodePill code={lot.package_no} /> : null}
                                {lot.tag_kks ? <CodePill code={lot.tag_kks} tone="accent" /> : null}
                                {lot.unit_code ? <CodePill code={lot.unit_code} /> : null}
                                {lot.location_code ? <CodePill code={lot.location_code} /> : null}
                                {lot.storage_class ? (
                                  <StatusBadge
                                    tone="info"
                                    showDot={false}
                                    label={`${t('imports.records.storageClassLabel')}: ${lot.storage_class}`}
                                  />
                                ) : null}
                              </div>
                            </GlassCard>

                            {/* Ledger Balances */}
                            <div
                              className="flex flex-col gap-2"
                              data-testid="drawer-ledger-balances"
                            >
                              <h4 className="text-xs font-bold text-fg">
                                {t('imports.records.ledgerSection')}
                              </h4>
                              <div className="grid grid-cols-2 gap-2">
                                {ledgerEntries(lot.ledger_balances)
                                  .filter((e) => e.val !== undefined)
                                  .map((entry) => (
                                    <KpiCard
                                      key={entry.key}
                                      size="compact"
                                      testId={`ledger-bucket-${entry.key}`}
                                      label={entry.label}
                                      value={`${qty(entry.val ?? '0')}${lot.uom ? ` ${lot.uom}` : ''}`}
                                    />
                                  ))}
                                <KpiCard
                                  size="compact"
                                  highlight
                                  valueTone="accent"
                                  testId="ledger-bucket-total"
                                  className="col-span-2"
                                  label={t('imports.records.bucketTotal')}
                                  value={`${qty(lot.ledger_balances.total ?? '0')}${lot.uom ? ` ${lot.uom}` : ''}`}
                                />
                              </div>
                            </div>

                            {/* Split Multi-line MIV History */}
                            <div className="flex flex-col gap-2" data-testid="drawer-miv-history">
                              <h4 className="text-xs font-bold text-fg">
                                {t('imports.records.mivHistorySection')}
                              </h4>
                              {lot.legacy_mivs.length === 0 ? (
                                <p className="text-xs text-muted">
                                  {t('imports.records.noMivHistory')}
                                </p>
                              ) : (
                                <ul className="flex flex-col gap-1.5">
                                  {lot.legacy_mivs.map((m) => {
                                    const mivDateLabel = m.doc_date
                                      ? date(m.doc_date).text
                                      : m.doc_date_raw?.trim() || null;
                                    return (
                                      <li
                                        key={m.id}
                                        data-testid={`miv-child-${m.entry_type}`}
                                        className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                                      >
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <StatusBadge
                                            tone={m.entry_type === 'return' ? 'warning' : 'info'}
                                            showDot={false}
                                            label={
                                              m.entry_type === 'return'
                                                ? t('imports.records.mivReturn')
                                                : t('imports.records.mivIssue')
                                            }
                                          />
                                          <CodePill code={m.doc_no} />
                                          {m.is_legacy_aggregated ? (
                                            <StatusBadge
                                              tone="pending"
                                              showDot={false}
                                              label={t('imports.records.legacyAggregatedBadge')}
                                            />
                                          ) : null}
                                        </div>
                                        {mivDateLabel ? (
                                          <span className="tabular-nums text-muted">
                                            {mivDateLabel}
                                          </span>
                                        ) : null}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </div>
                          </>
                        );
                      })()
                    : drawerRecord.sheet === 'in_transit'
                      ? (() => {
                          const rec = drawerRecord.record as LegacyInTransitRecordDto;
                          return (
                            <div className="flex flex-col gap-2">
                              <h4 className="text-xs font-bold text-fg">
                                {t('imports.records.summarySection')}
                              </h4>
                              {renderKvList([
                                {
                                  key: 'release_no',
                                  label: t('imports.records.cols.releaseNo'),
                                  value: renderCodeOrText(rec.release_no),
                                },
                                {
                                  key: 'release_date',
                                  label: t('imports.records.cols.releaseDate'),
                                  value: formatDateCell(rec.release_date),
                                },
                                {
                                  key: 'packing_list',
                                  label: t('imports.records.cols.packingList'),
                                  value: renderCodeOrText(rec.packing_list_no),
                                },
                                {
                                  key: 'status',
                                  label: t('imports.records.cols.status'),
                                  value: (
                                    <StatusBadge
                                      tone="info"
                                      showDot={false}
                                      label={formatRecordStatus(rec.status, t)}
                                    />
                                  ),
                                },
                                {
                                  key: 'description',
                                  label: t('imports.records.cols.description'),
                                  value: rec.description || '-',
                                  full: true,
                                },
                                {
                                  key: 'supplier',
                                  label: t('imports.records.cols.supplier'),
                                  value: rec.supplier_name || '-',
                                },
                                {
                                  key: 'origin',
                                  label: t('imports.records.cols.dispatchOrigin'),
                                  value: rec.dispatch_origin || '-',
                                },
                                {
                                  key: 'unit',
                                  label: t('imports.records.cols.unit'),
                                  value: renderCodeOrText(rec.unit_code),
                                },
                                {
                                  key: 'carrier',
                                  label: t('imports.records.cols.carrier'),
                                  value: rec.carrier_name || '-',
                                },
                                {
                                  key: 'waybill',
                                  label: t('imports.records.cols.waybill'),
                                  value: renderCodeOrText(rec.waybill_no),
                                },
                                {
                                  key: 'plate',
                                  label: t('imports.records.cols.plate'),
                                  value: renderCodeOrText(rec.vehicle_plate),
                                },
                                {
                                  key: 'freight',
                                  label: t('imports.records.cols.freightIrr'),
                                  value: renderMoney(rec.freight_amount_irr),
                                  full: true,
                                },
                              ])}
                            </div>
                          );
                        })()
                      : drawerRecord.sheet === 'general'
                        ? (() => {
                            const rec = drawerRecord.record as LegacyGeneralRecordDto;
                            const hasDims = rec.length_mm || rec.width_mm || rec.height_mm;
                            const dimsText = hasDims
                              ? `${rec.length_mm ? qty(rec.length_mm) : '-'} × ${rec.width_mm ? qty(rec.width_mm) : '-'} × ${rec.height_mm ? qty(rec.height_mm) : '-'}`
                              : null;
                            const rawFreight = rec.custom_fields?.['مبلغ کرایه حمل'];
                            return (
                              <div className="flex flex-col gap-2">
                                <h4 className="text-xs font-bold text-fg">
                                  {t('imports.records.summarySection')}
                                </h4>
                                {renderKvList([
                                  {
                                    key: 'an',
                                    label: t('imports.records.cols.arrivalNo'),
                                    value: (
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {renderCodeOrText(rec.arrival_notice_no)}
                                        {rec.is_hand_carry ? (
                                          <StatusBadge
                                            tone="pending"
                                            showDot={false}
                                            label={t('imports.records.handCarryBadge')}
                                          />
                                        ) : null}
                                      </div>
                                    ),
                                  },
                                  {
                                    key: 'arrival_date',
                                    label: t('imports.records.cols.arrivalDate'),
                                    value: formatDateCell(rec.arrival_date),
                                  },
                                  {
                                    key: 'release_no',
                                    label: t('imports.records.cols.releaseNo'),
                                    value: renderCodeOrText(rec.release_no),
                                  },
                                  {
                                    key: 'packing_list',
                                    label: t('imports.records.cols.packingList'),
                                    value: renderCodeOrText(rec.packing_list_no),
                                  },
                                  {
                                    key: 'supplier',
                                    label: t('imports.records.cols.supplier'),
                                    value: rec.supplier_name || '-',
                                    full: true,
                                  },
                                  {
                                    key: 'gross',
                                    label: t('imports.records.cols.grossWeight'),
                                    value: formatWeight(rec.shipment_gross_weight_kg),
                                  },
                                  {
                                    key: 'net',
                                    label: t('imports.records.cols.netWeight'),
                                    value: formatWeight(rec.shipment_net_weight_kg),
                                  },
                                  {
                                    key: 'dims',
                                    label: t('imports.records.cols.dimensions'),
                                    value: dimsText ? (
                                      <span className="inline-flex items-center gap-1 tabular-nums">
                                        <bdi dir="ltr">{dimsText}</bdi>
                                        <span className="text-muted">
                                          {t('imports.records.mmUnit')}
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="text-muted">-</span>
                                    ),
                                    full: true,
                                  },
                                  {
                                    key: 'freight',
                                    label: t('imports.records.cols.freightIrr'),
                                    value: renderMoney(
                                      rawFreight !== null && rawFreight !== undefined
                                        ? String(rawFreight)
                                        : null,
                                    ),
                                    full: true,
                                  },
                                ])}
                              </div>
                            );
                          })()
                        : (() => {
                            const rec = drawerRecord.record as LegacyLiquidityRecordDto;
                            return (
                              <div className="flex flex-col gap-2">
                                <h4 className="text-xs font-bold text-fg">
                                  {t('imports.records.summarySection')}
                                </h4>
                                {renderKvList([
                                  {
                                    key: 'request_no',
                                    label: t('imports.records.cols.requestNo'),
                                    value: renderCodeOrText(rec.request_no),
                                  },
                                  {
                                    key: 'request_date',
                                    label: t('imports.records.cols.requestDate'),
                                    value: formatDateCell(rec.request_date),
                                  },
                                  {
                                    key: 'shipment_no',
                                    label: t('imports.records.cols.shipmentNo'),
                                    value: (
                                      <span className="whitespace-pre-line">
                                        {rec.shipment_no || '-'}
                                      </span>
                                    ),
                                    full: true,
                                  },
                                  {
                                    key: 'freight',
                                    label: t('imports.records.cols.freightIrr'),
                                    value: renderMoney(rec.freight_amount_irr),
                                  },
                                  {
                                    key: 'unloading',
                                    label: t('imports.records.cols.unloadingIrr'),
                                    value: renderMoney(rec.unloading_amount_irr),
                                  },
                                  {
                                    key: 'total',
                                    label: t('imports.records.cols.totalIrr'),
                                    value: renderMoney(rec.total_amount_irr),
                                  },
                                  {
                                    key: 'settlement',
                                    label: t('imports.records.cols.settlementDate'),
                                    value: formatDateCell(rec.settlement_date),
                                  },
                                  ...(rec.remarks
                                    ? [
                                        {
                                          key: 'remarks',
                                          label: t('imports.records.cols.remarks'),
                                          value: rec.remarks,
                                          full: true,
                                        },
                                      ]
                                    : []),
                                ])}
                              </div>
                            );
                          })()}

                  {/* Optional Plant Custom Fields (omitted cleanly when empty) */}
                  {extraCustomEntries.length > 0 ? (
                    <div className="flex flex-col gap-2" data-testid="drawer-custom-fields">
                      <h4 className="text-xs font-bold text-fg">
                        {t('imports.records.customFieldsSection')}
                      </h4>
                      <dl className="grid grid-cols-1 gap-1.5">
                        {extraCustomEntries.map(([k, v]) => (
                          <div
                            key={k}
                            className="surface-inset flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                          >
                            <dt className="font-semibold text-muted">
                              {formatCustomFieldKey(k, isFa)}
                            </dt>
                            <dd className="break-words text-end font-semibold text-fg">
                              {formatCustomValue(k, v)}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : null}
                </div>
              );
            })()
          : null}
      </AppDrawer>
    </div>
  );
}
