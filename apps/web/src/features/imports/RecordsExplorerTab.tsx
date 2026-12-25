import {
  IMPORT_SHEET_TYPES,
  type ImportSheetType,
  parseJalaliInput,
  toLatinDigits,
} from '@samaan/shared';
import { AlertTriangle, Download, Eye, Lock, Search } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { localizeDemoText, localizeUom } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import {
  DATE_CUSTOM_KEY_RE,
  DETAIL_PROMOTED_CUSTOM_KEYS,
  extractRecordIsoDates,
  FINANCIAL_CUSTOM_KEY_RE,
  formatCustomFieldKey,
  formatRecordStatus,
  GENERAL_PROMOTED_CUSTOM_KEYS,
  IDENTIFIER_CUSTOM_KEY_RE,
  IN_TRANSIT_PROMOTED_CUSTOM_KEYS,
  isPlainNumericString,
  isPureLatinCode,
  parseIranPlateParts,
  triggerBlobDownload,
} from './importHelpers';
import { PlateOrCode } from './PlateOrCode';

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

function renderDirectionalText(val: string | null | undefined) {
  if (!val?.trim()) return <span className="text-muted">-</span>;
  const isLatinOnly = /[A-Za-z]/.test(val) && !/[\u0600-\u06FF]/.test(val);
  return (
    <span
      dir={isLatinOnly ? 'ltr' : undefined}
      title={val}
      className={`block truncate text-xs ${isLatinOnly ? 'text-left' : ''}`.trim()}
    >
      {val}
    </span>
  );
}

function renderMultilineCodes(val: string | null | undefined, inDrawer = false) {
  if (!val?.trim()) return <span className="text-muted">-</span>;
  const parts = val
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return <span className="text-muted">-</span>;
  const counts = new Map<string, number>();
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1 overflow-hidden py-0.5">
      {parts.map((part) => {
        const occ = (counts.get(part) ?? 0) + 1;
        counts.set(part, occ);
        if (!inDrawer && !parseIranPlateParts(part) && !isPureLatinCode(part)) {
          return (
            <span key={`${part}#${occ}`} title={part} className="block max-w-full truncate text-xs">
              {part}
            </span>
          );
        }
        return <PlateOrCode key={`${part}#${occ}`} value={part} asPill />;
      })}
    </div>
  );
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
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [records, setRecords] = useState<AnyLegacyRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportDone, setExportDone] = useState(false);
  const [drawerRecord, setDrawerRecord] = useState<{
    sheet: ImportSheetType;
    record: AnyLegacyRecord;
  } | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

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
    const reqSeq = requestSeqRef.current + 1;
    requestSeqRef.current = reqSeq;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await samaanApi.importListRecords(sheet, {
        search: debouncedSearch,
        page,
        page_size: 25,
      });
      if (requestSeqRef.current !== reqSeq) return;
      setRecords(res.records as AnyLegacyRecord[]);
      setTotal(res.total);
    } catch (err) {
      if (requestSeqRef.current === reqSeq) {
        setLoadError(err instanceof Error ? err.message : t('app.liveApiDegradedMsg'));
      }
    } finally {
      if (requestSeqRef.current === reqSeq) {
        setLoading(false);
      }
    }
  }, [canViewFinancials, debouncedSearch, page, sheet, t]);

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
        <span className="whitespace-nowrap text-xs font-semibold tabular-nums">
          {num(parsed)} {t('imports.records.irrUnit')}
        </span>
      );
    },
    [canViewFinancials, num, t],
  );

  const formatDateCell = useCallback(
    (
      iso: string | null | undefined,
      customFields?: Record<string, unknown> | null,
      fieldKey?: string,
    ) => {
      const isoDates = fieldKey
        ? extractRecordIsoDates(iso, customFields, fieldKey)
        : iso
          ? [iso]
          : [];
      if (isoDates.length === 0) return <span className="text-muted">-</span>;
      if (isoDates.length === 1) {
        const single = isoDates[0] ?? '';
        const d = date(single);
        return (
          <span
            className="whitespace-nowrap text-xs tabular-nums"
            title={isFa ? d.gregorian : d.jalali}
          >
            {d.text}
          </span>
        );
      }
      return (
        <div className="flex flex-col gap-0.5 text-xs tabular-nums">
          {isoDates.map((itemIso) => {
            const d = date(itemIso);
            return (
              <bdi
                key={itemIso}
                dir="ltr"
                title={isFa ? d.gregorian : d.jalali}
                className="inline-block whitespace-nowrap [direction:ltr] [unicode-bidi:isolate]"
              >
                {d.text}
              </bdi>
            );
          })}
        </div>
      );
    },
    [date, isFa],
  );

  const dateColW = prefs.dualDate ? 182 : 102;
  const reqDateColW = prefs.dualDate ? 182 : 104;
  const settleDateColW = prefs.dualDate ? 182 : 114;

  const detailColumns = useMemo<DataTableColumn<LegacyDetailRecordDto>[]>(
    () => [
      {
        key: 'packing',
        header: t('imports.records.cols.packingList'),
        widthPx: 136,
        cell: (r) => renderCodeOrText(r.packing_list_no),
        exportValue: (r) => r.packing_list_no ?? '',
      },
      {
        key: 'pkg',
        header: t('imports.records.cols.packageNo'),
        widthPx: 132,
        cell: (r) => renderCodeOrText(r.package_no),
        exportValue: (r) => r.package_no ?? '',
      },
      {
        key: 'tag',
        header: t('imports.records.cols.tagKks'),
        widthPx: 114,
        cell: (r) => renderCodeOrText(r.tag_kks),
        exportValue: (r) => r.tag_kks ?? '',
      },
      {
        key: 'desc',
        header: t('imports.records.cols.description'),
        widthPx: 110,
        cell: (r) =>
          renderDirectionalText(
            isFa ? r.description_fa || localizeDemoText(r.description_en, 'fa') : r.description_en,
          ),
        exportValue: (r) => r.description_en ?? '',
      },
      {
        key: 'unit',
        header: t('imports.records.cols.unit'),
        widthPx: 96,
        cell: (r) => renderCodeOrText(r.unit_code),
        exportValue: (r) => r.unit_code ?? '',
      },
      {
        key: 'sc',
        header: t('imports.records.cols.storageClass'),
        widthPx: 76,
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
        widthPx: 92,
        align: 'end',
        cell: (r) => (
          <span className="whitespace-nowrap text-xs font-semibold tabular-nums">
            {r.qty_received ? qty(r.qty_received) : '-'} {localizeUom(r.uom, prefs.language)}
          </span>
        ),
        exportValue: (r) => r.qty_received ?? '',
      },
      {
        key: 'opi',
        header: t('imports.records.cols.opiNo'),
        widthPx: 108,
        cell: (r) => renderCodeOrText(r.opi_no),
        exportValue: (r) => r.opi_no ?? '',
      },
      {
        key: 'actions',
        header: t('imports.records.cols.actions'),
        widthPx: 144,
        align: 'center',
        frozenEnd: true,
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
    [isFa, prefs.language, qty, t],
  );

  const transitColumns = useMemo<DataTableColumn<LegacyInTransitRecordDto>[]>(
    () => [
      {
        key: 'rel',
        header: t('imports.records.cols.releaseNo'),
        widthPx: 116,
        cell: (r) => renderCodeOrText(r.release_no),
      },
      {
        key: 'pl',
        header: t('imports.records.cols.packingList'),
        widthPx: 114,
        cell: (r) => renderCodeOrText(r.packing_list_no),
      },
      {
        key: 'desc',
        header: t('imports.records.cols.description'),
        widthPx: 148,
        cell: (r) => renderDirectionalText(r.description),
      },
      {
        key: 'unit',
        header: t('imports.records.cols.unit'),
        widthPx: 74,
        cell: (r) => renderCodeOrText(r.unit_code),
      },
      {
        key: 'wb',
        header: t('imports.records.cols.waybill'),
        widthPx: 152,
        cell: (r) => <PlateOrCode value={r.waybill_no} asPill showDash className="text-xs" />,
      },
      {
        key: 'freight',
        header: t('imports.records.cols.freightIrr'),
        widthPx: 136,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.freight_amount_irr),
      },
      {
        key: 'status',
        header: t('imports.records.cols.status'),
        widthPx: 98,
        cell: (r) => (
          <StatusBadge tone="info" showDot={false} label={formatRecordStatus(r.status, t)} />
        ),
        exportValue: (r) => formatRecordStatus(r.status, t),
      },
      {
        key: 'actions',
        header: t('imports.records.cols.actions'),
        widthPx: 152,
        align: 'center',
        frozenEnd: true,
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
        widthPx: 164,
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
        widthPx: dateColW,
        cell: (r) => formatDateCell(r.arrival_date, r.custom_fields, 'arrival_date'),
      },
      {
        key: 'pl',
        header: t('imports.records.cols.packingList'),
        widthPx: 118,
        cell: (r) => renderCodeOrText(r.packing_list_no),
      },
      {
        key: 'sup',
        header: t('imports.records.cols.supplier'),
        widthPx: 194,
        sensitive: true,
        cell: (r) => renderDirectionalText(r.supplier_name),
      },
      {
        key: 'gross',
        header: t('imports.records.cols.grossWeight'),
        widthPx: 130,
        align: 'end',
        cell: (r) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            {r.shipment_gross_weight_kg ? qty(r.shipment_gross_weight_kg) : '-'}
          </span>
        ),
      },
      {
        key: 'freight',
        header: t('imports.records.cols.freightIrr'),
        widthPx: 138,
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
        widthPx: 152,
        align: 'center',
        frozenEnd: true,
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
    [dateColW, formatDateCell, qty, renderMoney, t],
  );

  const liquidityColumns = useMemo<DataTableColumn<LegacyLiquidityRecordDto>[]>(
    () => [
      {
        key: 'req',
        header: t('imports.records.cols.requestNo'),
        widthPx: 112,
        cell: (r) => renderCodeOrText(r.request_no),
      },
      {
        key: 'reqDate',
        header: t('imports.records.cols.requestDate'),
        widthPx: prefs.dualDate ? reqDateColW : 98,
        cell: (r) => formatDateCell(r.request_date, r.custom_fields, 'request_date'),
      },
      {
        key: 'ship',
        header: t('imports.records.cols.shipmentNo'),
        widthPx: 146,
        cell: (r) => renderMultilineCodes(r.shipment_no),
      },
      {
        key: 'freight',
        header: t('imports.records.cols.freightIrr'),
        widthPx: 126,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.freight_amount_irr),
      },
      {
        key: 'unload',
        header: t('imports.records.cols.unloadingIrr'),
        widthPx: 126,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.unloading_amount_irr),
      },
      {
        key: 'total',
        header: t('imports.records.cols.totalIrr'),
        widthPx: 132,
        align: 'end',
        sensitive: true,
        cell: (r) => renderMoney(r.total_amount_irr),
      },
      {
        key: 'settle',
        header: t('imports.records.cols.settlementDate'),
        widthPx: prefs.dualDate ? settleDateColW : 108,
        cell: (r) => formatDateCell(r.settlement_date, r.custom_fields, 'settlement_date'),
      },
      {
        key: 'actions',
        header: t('imports.records.cols.actions'),
        widthPx: 148,
        align: 'center',
        frozenEnd: true,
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
    [formatDateCell, prefs.dualDate, renderMoney, reqDateColW, settleDateColW, t],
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
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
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

        {loadError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgb(var(--status-warning-rgb)/0.45)] bg-[rgb(var(--status-warning-rgb)/0.14)] px-3 py-2 text-xs text-fg"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>{loadError}</span>
            </span>
            <AppButton size="sm" variant="secondary" onClick={() => void loadRecords()}>
              {t('common.refresh')}
            </AppButton>
          </div>
        ) : null}
      </GlassCard>

      {loading ? (
        <GlassCard className="p-5">
          <GlassSkeleton lines={6} />
        </GlassCard>
      ) : sheet === 'detail' ? (
        <DataTable<LegacyDetailRecordDto>
          rows={records as LegacyDetailRecordDto[]}
          totalCount={total}
          getRowId={(r) => r.id}
          columns={detailColumns}
          title={t('imports.sheets.detail')}
          heightClass="max-h-[420px]"
          compactCells
        />
      ) : sheet === 'in_transit' ? (
        <DataTable<LegacyInTransitRecordDto>
          rows={records as LegacyInTransitRecordDto[]}
          totalCount={total}
          getRowId={(r) => r.id}
          columns={transitColumns}
          title={t('imports.sheets.in_transit')}
          heightClass="max-h-[420px]"
          compactCells
        />
      ) : sheet === 'general' ? (
        <DataTable<LegacyGeneralRecordDto>
          rows={records as LegacyGeneralRecordDto[]}
          totalCount={total}
          getRowId={(r) => r.id}
          columns={generalColumns}
          title={t('imports.sheets.general')}
          heightClass="max-h-[420px]"
          compactCells
        />
      ) : (
        <DataTable<LegacyLiquidityRecordDto>
          rows={records as LegacyLiquidityRecordDto[]}
          totalCount={total}
          getRowId={(r) => r.id}
          columns={liquidityColumns}
          title={t('imports.sheets.freight_liquidity')}
          heightClass="max-h-[420px]"
          compactCells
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
        title={
          drawerRecord?.sheet === 'detail'
            ? t('imports.records.drawerTitle')
            : t('imports.records.drawerTitleSimple')
        }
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
                testId = 'drawer-primary-fields',
              ) => (
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid={testId}>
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

              const renderIdentifierValue = (val: unknown): ReactNode => {
                if (val === null || val === undefined || val === '') {
                  return <span className="text-muted">-</span>;
                }
                const str = String(val).trim();
                if (!str) return <span className="text-muted">-</span>;
                if (str.includes('\n')) {
                  return renderMultilineCodes(str, true);
                }
                if (parseIranPlateParts(str) || isPureLatinCode(str)) {
                  return <PlateOrCode value={str} asPill className="max-w-full text-xs" />;
                }
                return <span className="break-words">{str}</span>;
              };

              const formatCustomDateValue = (
                customFields: Record<string, unknown> | undefined,
                fieldKey: string,
                rawVal: unknown,
              ): ReactNode => {
                const isoList = extractRecordIsoDates(null, customFields, fieldKey);
                if (isoList.length > 0) {
                  return formatDateCell(null, customFields, fieldKey);
                }
                if (rawVal === null || rawVal === undefined || rawVal === '') {
                  return <span className="text-muted">-</span>;
                }
                const str = String(rawVal).trim();
                if (!str) return <span className="text-muted">-</span>;
                const lines = str
                  .split(/\r?\n/)
                  .map((l) => l.trim())
                  .filter(Boolean);
                const parsedIsos: string[] = [];
                let allValidDates = lines.length > 0;
                for (const line of lines) {
                  const norm = toLatinDigits(line).replace(/[./\\]+$/g, '');
                  const parsed = parseJalaliInput(norm, { pivot: 50 });
                  if (parsed.ok) {
                    parsedIsos.push(parsed.iso);
                  } else {
                    allValidDates = false;
                    break;
                  }
                }
                if (allValidDates && parsedIsos.length > 0) {
                  if (parsedIsos.length === 1) {
                    const d = date(parsedIsos[0] ?? '');
                    return (
                      <span
                        className="whitespace-nowrap text-xs tabular-nums"
                        title={isFa ? d.gregorian : d.jalali}
                      >
                        {d.text}
                      </span>
                    );
                  }
                  return (
                    <div className="flex flex-col gap-0.5 text-xs tabular-nums">
                      {parsedIsos.map((itemIso) => {
                        const d = date(itemIso);
                        return (
                          <bdi
                            key={itemIso}
                            dir="ltr"
                            title={isFa ? d.gregorian : d.jalali}
                            className="inline-block whitespace-nowrap [direction:ltr] [unicode-bidi:isolate]"
                          >
                            {d.text}
                          </bdi>
                        );
                      })}
                    </div>
                  );
                }
                return str.includes('\n') ? (
                  <span className="whitespace-pre-line">{str}</span>
                ) : (
                  str
                );
              };

              const formatCustomValue = (
                key: string,
                val: unknown,
                customFields?: Record<string, unknown>,
              ): ReactNode => {
                if (FINANCIAL_CUSTOM_KEY_RE.test(key)) {
                  return renderMoney(val !== null && val !== undefined ? String(val) : null);
                }
                if (val === null || val === undefined || val === '') {
                  return <span className="text-muted">-</span>;
                }
                if (typeof val === 'boolean') {
                  return val ? t('common.yes') : t('common.no');
                }
                if (IDENTIFIER_CUSTOM_KEY_RE.test(key)) {
                  return renderIdentifierValue(val);
                }
                if (DATE_CUSTOM_KEY_RE.test(key)) {
                  return formatCustomDateValue(customFields, key, val);
                }
                if (typeof val === 'number' && Number.isFinite(val)) {
                  return <span className="tabular-nums">{qty(val)}</span>;
                }
                const str = String(val).trim();
                if (isPlainNumericString(str)) {
                  return <span className="tabular-nums">{qty(str)}</span>;
                }
                if (str.includes('\n')) {
                  return <span className="whitespace-pre-line">{str}</span>;
                }
                return str;
              };

              const extraCustomEntries = Object.entries(
                drawerRecord.record.custom_fields ?? {},
              ).filter(([k, v]) => {
                if (k.startsWith('_')) return false;
                if (v === null || v === undefined) return false;
                const trimmedVal = String(v).trim();
                if (!trimmedVal || trimmedVal === '-' || trimmedVal === '—') return false;
                if (drawerRecord.sheet === 'detail' && DETAIL_PROMOTED_CUSTOM_KEYS.has(k)) {
                  return false;
                }
                if (drawerRecord.sheet === 'general' && GENERAL_PROMOTED_CUSTOM_KEYS.has(k)) {
                  return false;
                }
                if (drawerRecord.sheet === 'in_transit' && IN_TRANSIT_PROMOTED_CUSTOM_KEYS.has(k)) {
                  return false;
                }
                return true;
              });

              return (
                <div className="flex flex-col gap-4">
                  {drawerRecord.sheet === 'detail'
                    ? (() => {
                        const lot = drawerRecord.record as LegacyDetailRecordDto;
                        const cf = (lot.custom_fields ?? {}) as Record<string, unknown>;
                        const cfText = (key: string): string | null => {
                          const raw = cf[key];
                          if (raw === null || raw === undefined) return null;
                          const str = String(raw).trim();
                          return !str || str === '-' || str === '—' ? null : str;
                        };
                        const detailExtraItems: Array<{
                          key: string;
                          label: string;
                          value: ReactNode;
                          full?: boolean;
                        }> = [];
                        const islandVal = cfText('جزیره');
                        if (islandVal) {
                          detailExtraItems.push({
                            key: 'island',
                            label: t('imports.records.cols.island'),
                            value: islandVal,
                          });
                        }
                        const genDescVal = cfText('شرح کلی');
                        if (genDescVal) {
                          detailExtraItems.push({
                            key: 'generalDesc',
                            label: t('imports.records.cols.generalDesc'),
                            value: genDescVal,
                            full: true,
                          });
                        }
                        const sysVal = lot.system_name?.trim() || cfText('سیستم');
                        if (sysVal) {
                          detailExtraItems.push({
                            key: 'system',
                            label: t('imports.records.cols.system'),
                            value: sysVal,
                          });
                        }
                        const subVal = lot.subsystem_name?.trim() || cfText('ساب سیستم');
                        if (subVal) {
                          detailExtraItems.push({
                            key: 'subsystem',
                            label: t('imports.records.cols.subsystem'),
                            value: subVal,
                          });
                        }
                        const rahkaranVal = cfText('کد راهکاران');
                        if (rahkaranVal) {
                          detailExtraItems.push({
                            key: 'rahkaranCode',
                            label: t('imports.records.cols.rahkaranCode'),
                            value: renderIdentifierValue(rahkaranVal),
                          });
                        }
                        const repNoVal = cfText('شماره REP');
                        if (repNoVal) {
                          detailExtraItems.push({
                            key: 'repNo',
                            label: t('imports.records.cols.repNo'),
                            value: renderIdentifierValue(repNoVal),
                          });
                        }
                        const repStatusVal = cfText('وضعیت REP');
                        if (repStatusVal) {
                          detailExtraItems.push({
                            key: 'repStatus',
                            label: t('imports.records.cols.repStatus'),
                            value: formatRecordStatus(repStatusVal, t),
                          });
                        }
                        const repRemarksVal = cfText('توضیحات REP');
                        if (repRemarksVal) {
                          detailExtraItems.push({
                            key: 'repRemarks',
                            label: t('imports.records.cols.repRemarks'),
                            value: repRemarksVal,
                            full: true,
                          });
                        }
                        if (lot.mer_no?.trim()) {
                          detailExtraItems.push({
                            key: 'merNo',
                            label: t('imports.records.cols.merNo'),
                            value: renderIdentifierValue(lot.mer_no),
                          });
                        }
                        if (lot.mer_status?.trim()) {
                          detailExtraItems.push({
                            key: 'merStatus',
                            label: t('imports.records.cols.merStatus'),
                            value: formatRecordStatus(lot.mer_status, t),
                          });
                        }
                        if (lot.gcv_no?.trim()) {
                          detailExtraItems.push({
                            key: 'gcvNo',
                            label: t('imports.records.cols.gcvNo'),
                            value: renderIdentifierValue(lot.gcv_no),
                          });
                        }
                        if (lot.bmr_no?.trim()) {
                          detailExtraItems.push({
                            key: 'bmrNo',
                            label: t('imports.records.cols.bmrNo'),
                            value: renderIdentifierValue(lot.bmr_no),
                          });
                        }
                        const smrConRemVal = cfText('توضیحات SMR پیمانکار');
                        if (smrConRemVal) {
                          detailExtraItems.push({
                            key: 'smrContractorRemarks',
                            label: t('imports.records.cols.smrContractorRemarks'),
                            value: smrConRemVal,
                            full: true,
                          });
                        }
                        const smrMapRemVal = cfText('توضیحات SMR مپنا');
                        if (smrMapRemVal) {
                          detailExtraItems.push({
                            key: 'smrMapnaRemarks',
                            label: t('imports.records.cols.smrMapnaRemarks'),
                            value: smrMapRemVal,
                            full: true,
                          });
                        }
                        if (lot.remarks?.trim()) {
                          detailExtraItems.push({
                            key: 'remarks',
                            label: t('imports.records.cols.remarks'),
                            value: lot.remarks,
                            full: true,
                          });
                        }
                        const detailBuckets = ledgerEntries(lot.ledger_balances).filter(
                          (e) => e.val !== undefined,
                        );
                        const detailDates: Array<{
                          key: string;
                          label: string;
                          value: ReactNode;
                        }> = [];
                        if (
                          extractRecordIsoDates(lot.arrival_date, lot.custom_fields, 'arrival_date')
                            .length > 0
                        ) {
                          detailDates.push({
                            key: 'arrival_date',
                            label: t('imports.records.cols.arrivalDate'),
                            value: formatDateCell(
                              lot.arrival_date,
                              lot.custom_fields,
                              'arrival_date',
                            ),
                          });
                        }
                        if (
                          extractRecordIsoDates(lot.opi_date, lot.custom_fields, 'opi_date')
                            .length > 0
                        ) {
                          detailDates.push({
                            key: 'opi_date',
                            label: t('imports.records.cols.opiDate'),
                            value: formatDateCell(lot.opi_date, lot.custom_fields, 'opi_date'),
                          });
                        }
                        if (
                          extractRecordIsoDates(lot.gcv_date, lot.custom_fields, 'gcv_date')
                            .length > 0
                        ) {
                          detailDates.push({
                            key: 'gcv_date',
                            label: t('imports.records.cols.gcvDate'),
                            value: formatDateCell(lot.gcv_date, lot.custom_fields, 'gcv_date'),
                          });
                        }
                        const expiryIso = (
                          lot as LegacyDetailRecordDto & { expiry_date?: string | null }
                        ).expiry_date;
                        if (
                          extractRecordIsoDates(expiryIso, lot.custom_fields, 'expiry_date')
                            .length > 0
                        ) {
                          detailDates.push({
                            key: 'expiry_date',
                            label: t('imports.records.cols.expiryDate'),
                            value: formatDateCell(expiryIso, lot.custom_fields, 'expiry_date'),
                          });
                        }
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

                            {detailExtraItems.length > 0 ? (
                              <div
                                className="flex flex-col gap-2"
                                data-testid="drawer-detail-extra-fields"
                              >
                                <h4 className="text-xs font-bold text-fg">
                                  {t('imports.records.additionalRecordSection')}
                                </h4>
                                {renderKvList(detailExtraItems, 'drawer-detail-extra-grid')}
                              </div>
                            ) : null}

                            {detailDates.length > 0 ? (
                              <div
                                className="flex flex-col gap-2"
                                data-testid="drawer-detail-dates"
                              >
                                <h4 className="text-xs font-bold text-fg">
                                  {t('imports.records.datesSection')}
                                </h4>
                                {renderKvList(
                                  detailDates.map((item, idx) => ({
                                    ...item,
                                    full:
                                      detailDates.length % 2 === 1 &&
                                      idx === detailDates.length - 1,
                                  })),
                                  'drawer-detail-dates-grid',
                                )}
                              </div>
                            ) : null}

                            {/* Ledger Balances */}
                            <div
                              className="flex flex-col gap-2"
                              data-testid="drawer-ledger-balances"
                            >
                              <h4 className="text-xs font-bold text-fg">
                                {t('imports.records.ledgerSection')}
                              </h4>
                              <div className="grid grid-cols-2 gap-2">
                                {detailBuckets.map((entry, idx) => (
                                  <KpiCard
                                    key={entry.key}
                                    size="compact"
                                    testId={`ledger-bucket-${entry.key}`}
                                    className={
                                      detailBuckets.length % 2 === 1 &&
                                      idx === detailBuckets.length - 1
                                        ? 'col-span-2'
                                        : undefined
                                    }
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
                                    const mivDates: Array<{
                                      key: string;
                                      text: string;
                                      title?: string;
                                    }> = [];
                                    const seenKeys = new Map<string, number>();
                                    const pushMivDate = (text: string, title?: string) => {
                                      const occ = (seenKeys.get(text) ?? 0) + 1;
                                      seenKeys.set(text, occ);
                                      mivDates.push({ key: `${m.id}-${text}-${occ}`, text, title });
                                    };
                                    if (m.doc_date_raw?.trim()) {
                                      for (const line of m.doc_date_raw.split(/\r?\n/)) {
                                        const tr = line.trim();
                                        if (!tr) continue;
                                        const parsed = parseJalaliInput(tr);
                                        if (parsed.ok) {
                                          const d = date(parsed.iso);
                                          pushMivDate(d.text, isFa ? d.gregorian : d.jalali);
                                        } else {
                                          pushMivDate(tr);
                                        }
                                      }
                                    } else if (m.doc_date) {
                                      const d = date(m.doc_date);
                                      pushMivDate(d.text, isFa ? d.gregorian : d.jalali);
                                    }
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
                                        {mivDates.length === 1 ? (
                                          <span
                                            className="whitespace-nowrap tabular-nums text-muted"
                                            title={mivDates[0]?.title}
                                          >
                                            {mivDates[0]?.text}
                                          </span>
                                        ) : mivDates.length > 1 ? (
                                          <div className="flex flex-col items-end gap-0.5 tabular-nums text-muted">
                                            {mivDates.map((md) => (
                                              <bdi
                                                key={md.key}
                                                dir="ltr"
                                                title={md.title}
                                                className="inline-block whitespace-nowrap [direction:ltr] [unicode-bidi:isolate]"
                                              >
                                                {md.text}
                                              </bdi>
                                            ))}
                                          </div>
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
                          const cf = rec.custom_fields ?? {};
                          const extraTransitFields: Array<{
                            key: string;
                            label: string;
                            value: ReactNode;
                            full?: boolean;
                          }> = [];
                          const addPromotedDate = (key: string, label: string, cfKey: string) => {
                            const hasVal =
                              (cf[cfKey] !== null && cf[cfKey] !== undefined && cf[cfKey] !== '') ||
                              extractRecordIsoDates(null, cf, cfKey).length > 0;
                            if (!hasVal) return;
                            extraTransitFields.push({
                              key,
                              label,
                              value: formatCustomDateValue(cf, cfKey, cf[cfKey]),
                            });
                          };
                          if (rec.package_no) {
                            extraTransitFields.push({
                              key: 'package_no',
                              label: t('imports.records.cols.packageNo'),
                              value: renderIdentifierValue(rec.package_no),
                            });
                          }
                          if (rec.system_name) {
                            extraTransitFields.push({
                              key: 'system_name',
                              label: t('imports.records.cols.system'),
                              value: rec.system_name,
                            });
                          }
                          if (rec.subsystem_name) {
                            extraTransitFields.push({
                              key: 'subsystem_name',
                              label: t('imports.records.cols.subsystem'),
                              value: rec.subsystem_name,
                            });
                          }
                          addPromotedDate(
                            'arrival_date_cf',
                            t('imports.records.cols.arrivalDate'),
                            'تاریخ ورود',
                          );
                          addPromotedDate(
                            'inspection_req',
                            t('imports.records.cols.inspectionRequest'),
                            'درخواست بازرسی',
                          );
                          addPromotedDate(
                            'dispatch_notice',
                            t('imports.records.cols.dispatchNoticeMapna'),
                            'اعلام حمل به مپنا',
                          );
                          if (cf['شماره علی الحساب']) {
                            extraTransitFields.push({
                              key: 'prov_no',
                              label: t('imports.records.cols.provisionalNo'),
                              value: renderIdentifierValue(cf['شماره علی الحساب']),
                            });
                          }
                          addPromotedDate(
                            'prov_date',
                            t('imports.records.cols.provisionalDate'),
                            'تاریخ علی الحساب',
                          );
                          if (cf['کد تامین تجهیزات']) {
                            extraTransitFields.push({
                              key: 'equip_supply_code',
                              label: t('imports.records.cols.equipmentSupplyCode'),
                              value: renderIdentifierValue(cf['کد تامین تجهیزات']),
                            });
                          }
                          return (
                            <>
                              <div className="flex flex-col gap-2">
                                <h4 className="text-xs font-bold text-fg">
                                  {t('imports.records.summarySection')}
                                </h4>
                                {renderKvList([
                                  {
                                    key: 'release_no',
                                    label: t('imports.records.cols.releaseNo'),
                                    value: renderIdentifierValue(rec.release_no),
                                  },
                                  {
                                    key: 'release_date',
                                    label: t('imports.records.cols.releaseDate'),
                                    value: formatDateCell(
                                      rec.release_date,
                                      rec.custom_fields,
                                      'release_date',
                                    ),
                                  },
                                  {
                                    key: 'packing_list',
                                    label: t('imports.records.cols.packingList'),
                                    value: renderIdentifierValue(rec.packing_list_no),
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
                                    value: <PlateOrCode value={rec.waybill_no} asPill showDash />,
                                  },
                                  {
                                    key: 'plate',
                                    label: t('imports.records.cols.plate'),
                                    value: (
                                      <PlateOrCode value={rec.vehicle_plate} asPill showDash />
                                    ),
                                  },
                                  {
                                    key: 'freight',
                                    label: t('imports.records.cols.freightIrr'),
                                    value: renderMoney(rec.freight_amount_irr),
                                    full: true,
                                  },
                                ])}
                              </div>
                              {extraTransitFields.length > 0 ? (
                                <div className="flex flex-col gap-2">
                                  <h4 className="text-xs font-bold text-fg">
                                    {t('imports.records.additionalShipmentSection')}
                                  </h4>
                                  {renderKvList(extraTransitFields, 'drawer-extra-shipment-fields')}
                                </div>
                              ) : null}
                            </>
                          );
                        })()
                      : drawerRecord.sheet === 'general'
                        ? (() => {
                            const rec = drawerRecord.record as LegacyGeneralRecordDto;
                            const cf = rec.custom_fields ?? {};
                            const hasDims = rec.length_mm || rec.width_mm || rec.height_mm;
                            const dimsText = hasDims
                              ? `${rec.length_mm ? qty(rec.length_mm) : '-'} × ${rec.width_mm ? qty(rec.width_mm) : '-'} × ${rec.height_mm ? qty(rec.height_mm) : '-'}`
                              : null;
                            const rawFreight = cf['مبلغ کرایه حمل'];
                            const extraGeneralFields: Array<{
                              key: string;
                              label: string;
                              value: ReactNode;
                              full?: boolean;
                            }> = [];
                            if (cf['شرح کالا']) {
                              extraGeneralFields.push({
                                key: 'gen_desc',
                                label: t('imports.records.cols.description'),
                                value: String(cf['شرح کالا']),
                                full: true,
                              });
                            }
                            if (cf['شماره نگله']) {
                              extraGeneralFields.push({
                                key: 'gen_pkg',
                                label: t('imports.records.cols.packageNo'),
                                value: renderIdentifierValue(cf['شماره نگله']),
                              });
                            }
                            if (cf.واحد) {
                              extraGeneralFields.push({
                                key: 'gen_unit',
                                label: t('imports.records.cols.unit'),
                                value: renderIdentifierValue(cf.واحد),
                              });
                            }
                            if (cf.جزیره) {
                              extraGeneralFields.push({
                                key: 'gen_island',
                                label: t('imports.records.cols.island'),
                                value: String(cf.جزیره),
                              });
                            }
                            if (cf.سیستم) {
                              extraGeneralFields.push({
                                key: 'gen_sys',
                                label: t('imports.records.cols.system'),
                                value: String(cf.سیستم),
                              });
                            }
                            if (cf['ساب سیستم']) {
                              extraGeneralFields.push({
                                key: 'gen_subsys',
                                label: t('imports.records.cols.subsystem'),
                                value: String(cf['ساب سیستم']),
                              });
                            }
                            if (cf['محل ارسال']) {
                              extraGeneralFields.push({
                                key: 'gen_origin',
                                label: t('imports.records.cols.dispatchOrigin'),
                                value: String(cf['محل ارسال']),
                              });
                            }
                            if (
                              cf['تاریخ رلیز'] ||
                              extractRecordIsoDates(null, cf, 'تاریخ رلیز').length > 0
                            ) {
                              extraGeneralFields.push({
                                key: 'gen_rel_date',
                                label: t('imports.records.cols.releaseDate'),
                                value: formatCustomDateValue(cf, 'تاریخ رلیز', cf['تاریخ رلیز']),
                              });
                            }
                            if (cf['شماره بارنامه']) {
                              extraGeneralFields.push({
                                key: 'gen_wb',
                                label: t('imports.records.cols.waybill'),
                                value: renderIdentifierValue(cf['شماره بارنامه']),
                              });
                            }
                            if (cf['شماره خودرو']) {
                              extraGeneralFields.push({
                                key: 'gen_plate',
                                label: t('imports.records.cols.plate'),
                                value: renderIdentifierValue(cf['شماره خودرو']),
                              });
                            }
                            if (cf['شماره دعوتنامه OPI']) {
                              extraGeneralFields.push({
                                key: 'gen_opi_inv_no',
                                label: t('imports.records.cols.opiInvitationNo'),
                                value: renderIdentifierValue(cf['شماره دعوتنامه OPI']),
                              });
                            }
                            if (
                              cf['تاریخ دعوتنامه OPI'] ||
                              extractRecordIsoDates(null, cf, 'تاریخ دعوتنامه OPI').length > 0
                            ) {
                              extraGeneralFields.push({
                                key: 'gen_opi_inv_date',
                                label: t('imports.records.cols.opiInvitationDate'),
                                value: formatCustomDateValue(
                                  cf,
                                  'تاریخ دعوتنامه OPI',
                                  cf['تاریخ دعوتنامه OPI'],
                                ),
                              });
                            }
                            if (cf['شماره صورتجلسه ورود کارفرما']) {
                              extraGeneralFields.push({
                                key: 'gen_client_an',
                                label: t('imports.records.cols.clientArrivalNo'),
                                value: renderIdentifierValue(cf['شماره صورتجلسه ورود کارفرما']),
                              });
                            }
                            if (cf['نام راننده']) {
                              extraGeneralFields.push({
                                key: 'gen_driver',
                                label: t('imports.records.cols.driverName'),
                                value: String(cf['نام راننده']),
                              });
                            }
                            if (cf['مدارک صورت وضعیت']) {
                              const docText = String(cf['مدارک صورت وضعیت']);
                              extraGeneralFields.push({
                                key: 'gen_stmt',
                                label: t('imports.records.cols.statementDocs'),
                                value: docText,
                                full: docText.length > 32,
                              });
                            }
                            return (
                              <>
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
                                          {renderIdentifierValue(rec.arrival_notice_no)}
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
                                      value: formatDateCell(
                                        rec.arrival_date,
                                        rec.custom_fields,
                                        'arrival_date',
                                      ),
                                    },
                                    {
                                      key: 'release_no',
                                      label: t('imports.records.cols.releaseNo'),
                                      value: renderIdentifierValue(rec.release_no),
                                    },
                                    {
                                      key: 'packing_list',
                                      label: t('imports.records.cols.packingList'),
                                      value: renderIdentifierValue(rec.packing_list_no),
                                    },
                                    {
                                      key: 'supplier',
                                      label: t('imports.records.cols.supplier'),
                                      value: rec.supplier_name || '-',
                                      full: true,
                                    },
                                    {
                                      key: 'gross',
                                      label: t('imports.records.drawerCols.grossWeight'),
                                      value: formatWeight(rec.shipment_gross_weight_kg),
                                    },
                                    {
                                      key: 'net',
                                      label: t('imports.records.drawerCols.netWeight'),
                                      value: formatWeight(rec.shipment_net_weight_kg),
                                    },
                                    {
                                      key: 'dims',
                                      label: t('imports.records.cols.dimensions'),
                                      value: dimsText ? (
                                        <span className="inline-flex items-center gap-1 tabular-nums">
                                          <bdi dir="ltr">{dimsText}</bdi>
                                          <span>{t('imports.records.mmUnit')}</span>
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
                                {extraGeneralFields.length > 0 ? (
                                  <div className="flex flex-col gap-2">
                                    <h4 className="text-xs font-bold text-fg">
                                      {t('imports.records.additionalShipmentSection')}
                                    </h4>
                                    {renderKvList(
                                      extraGeneralFields,
                                      'drawer-extra-shipment-fields',
                                    )}
                                  </div>
                                ) : null}
                              </>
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
                                    value: renderIdentifierValue(rec.request_no),
                                  },
                                  {
                                    key: 'request_date',
                                    label: t('imports.records.cols.requestDate'),
                                    value: formatDateCell(
                                      rec.request_date,
                                      rec.custom_fields,
                                      'request_date',
                                    ),
                                  },
                                  {
                                    key: 'shipment_no',
                                    label: t('imports.records.cols.shipmentNo'),
                                    value: renderMultilineCodes(rec.shipment_no, true),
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
                                    value: formatDateCell(
                                      rec.settlement_date,
                                      rec.custom_fields,
                                      'settlement_date',
                                    ),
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
                              {formatCustomValue(k, v, drawerRecord.record.custom_fields)}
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
