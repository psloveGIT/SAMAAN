import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError, isAbortError } from '../lib/api.ts';
import { getEmployerFormCode } from '../shared/employers.ts';
import { getTodayIso } from '../shared/jalali.ts';
import { formatCountingUnit } from '../shared/normalizers.ts';
import type { DetailedComputed, StocktakeSummary } from '../shared/types.ts';
import { JalaliDateInput } from './JalaliDateInput.tsx';
import { PeriodicInspectionPanel } from './PeriodicInspectionPanel.tsx';
import { PrintReportModal, type PrintColumnDef } from './PrintReportModal.tsx';
import { SearchInputWithClear } from './SearchInputWithClear.tsx';
import { StickyTableWrapper } from './StickyTableWrapper.tsx';
import { TablePaginationBar } from './TablePaginationBar.tsx';

interface StocktakeViewProps {
  refreshSignal: number;
  onDataChanged: () => void;
}

interface StocktakeDetailedResponse {
  items: DetailedComputed[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  stocktakeSummary?: StocktakeSummary;
}

const STOCKTAKE_STATUS_PAIRS: { fa: string; en: string }[] = [
  { fa: 'شمارش شده - مطابق', en: 'Counted - Matched' },
  { fa: 'شمارش شده - دارای مغایرت', en: 'Counted - Discrepancy' },
  { fa: 'در حال شمارش', en: 'In Progress' },
  { fa: 'تایید نهایی انبارگردانی', en: 'Verified' },
  { fa: 'شمارش نشده', en: 'Not Counted' },
];

export function localizeStocktakeStatus(raw: string | undefined, isFa: boolean): string {
  const val = (raw || '').trim();
  if (!val) return '';
  const lower = val.toLowerCase();
  for (const pair of STOCKTAKE_STATUS_PAIRS) {
    if (pair.fa === val || pair.en.toLowerCase() === lower) {
      return isFa ? pair.fa : pair.en;
    }
  }
  return val;
}

export const StocktakeView: React.FC<StocktakeViewProps> = ({ refreshSignal, onDataChanged }) => {
  const { prefs, t, user, notify, formatDate, triggerAutoSnapshot, activeEmployer } = useApp();
  const isFa = prefs.language === 'fa';
  const canEdit = user?.role === 'admin' || user?.role === 'operator';
  const periodicFormCode = getEmployerFormCode(activeEmployer, '07-03', 'stocktake');

  const [activeSection, setActiveSection] = useState<'stocktake' | 'periodic'>('stocktake');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [shipmentFilter, setShipmentFilter] = useState('');
  const [debouncedShipment, setDebouncedShipment] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [items, setItems] = useState<DetailedComputed[]>([]);
  const [totalMatching, setTotalMatching] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState<StocktakeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Lightweight selection: explicit IDs OR server-side filter descriptor (never loads 21k rows)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectAllFilteredMode, setSelectAllFilteredMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  const [stocktakeStatus, setStocktakeStatus] = useState('');
  const [stocktakeDate, setStocktakeDate] = useState(getTodayIso());
  const [stocktakeInfo, setStocktakeInfo] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q.trim());
      setDebouncedShipment(shipmentFilter.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [q, shipmentFilter]);

  const loadItems = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          includeStocktakeSummary: '1',
        });
        if (debouncedQ) params.set('q', debouncedQ);
        if (debouncedShipment) params.set('shipmentNo', debouncedShipment);
        if (statusFilter) params.set('stocktakeStatus', statusFilter);

        const res = await apiRequest<StocktakeDetailedResponse>(
          `/api/detailed?${params.toString()}`,
          { signal },
        );
        if (signal?.aborted) return;
        setItems(Array.isArray(res.items) ? res.items : []);
        const nextTotal = Number(res.total || 0);
        setTotalMatching(nextTotal);
        setTotalPages(Math.max(1, Number(res.totalPages || Math.ceil(nextTotal / pageSize) || 1)));
        if (res.stocktakeSummary) {
          setSummary(res.stocktakeSummary);
        }
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : isFa
              ? 'خطا در بارگذاری اقلام انبارگردانی'
              : 'Failed to load stocktake items';
        setLoadError(msg);
        if (err instanceof ApiError) notify('error', err.message);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [page, pageSize, debouncedQ, debouncedShipment, statusFilter, notify, isFa],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void loadItems(ctrl.signal);
    return () => ctrl.abort();
  }, [loadItems, refreshSignal]);

  const statusPresets = useMemo(
    () => STOCKTAKE_STATUS_PAIRS.map((p) => (isFa ? p.fa : p.en)),
    [isFa],
  );

  const knownStatuses = useMemo(() => {
    const raw = summary?.knownStatuses || [];
    return Array.from(new Set(raw.map((s) => localizeStocktakeStatus(s, isFa)).filter(Boolean)));
  }, [summary?.knownStatuses, isFa]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const effectiveSelectedCount = selectAllFilteredMode ? totalMatching : selectedIds.length;

  const allPageSelected =
    items.length > 0 &&
    (selectAllFilteredMode || items.every((i) => selectedIdSet.has(i.id)));

  const togglePageSelection = () => {
    if (selectAllFilteredMode) {
      setSelectAllFilteredMode(false);
      setSelectedIds([]);
      return;
    }
    const pageIds = items.map((i) => i.id);
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const toggleAllFiltered = () => {
    if (selectAllFilteredMode) {
      setSelectAllFilteredMode(false);
      setSelectedIds([]);
    } else if (totalMatching > 0) {
      setSelectAllFilteredMode(true);
      setSelectedIds([]);
    }
  };

  const toggleOne = (id: string) => {
    if (selectAllFilteredMode) {
      // Drop out of all-filtered mode into explicit selection on the current page minus this row
      const pageMinusId = items.map((i) => i.id).filter((x) => x !== id);
      setSelectAllFilteredMode(false);
      setSelectedIds(pageMinusId);
      return;
    }
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveSelectedCount === 0) {
      notify('warning', isFa ? 'حداقل یک قلم انتخاب کنید.' : 'Select at least one item.');
      return;
    }
    if (!stocktakeStatus.trim()) {
      notify(
        'warning',
        isFa
          ? 'وضعیت انبارگردانی و بازدید ادواری را مشخص کنید.'
          : 'Stocktake & periodic inspection status is required.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const normalizedStatus = localizeStocktakeStatus(stocktakeStatus, isFa);
      const bodyPayload = selectAllFilteredMode
        ? {
            applyToFilter: {
              ...(debouncedQ ? { q: debouncedQ } : {}),
              ...(debouncedShipment ? { shipmentNo: debouncedShipment } : {}),
              ...(statusFilter ? { stocktakeStatus: statusFilter } : {}),
            },
            stocktakeStatus: normalizedStatus,
            stocktakeDate,
            stocktakeInfo,
          }
        : {
            detailedIds: selectedIds,
            stocktakeStatus: normalizedStatus,
            stocktakeDate,
            stocktakeInfo,
          };

      const res = await apiRequest<{ updatedCount: number }>('/api/stocktake/assign', {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
      });
      notify(
        'success',
        isFa
          ? `وضعیت انبارگردانی و بازدید ادواری برای ${res.updatedCount.toLocaleString('fa-IR')} قلم ثبت شد.`
          : `Stocktake & periodic inspection status recorded for ${res.updatedCount} items.`,
      );
      setSelectedIds([]);
      setSelectAllFilteredMode(false);
      setStocktakeInfo('');
      triggerAutoSnapshot(`Stocktake ${normalizedStatus}`);
      onDataChanged();
      void loadItems();
    } catch (err) {
      if (err instanceof ApiError) notify('error', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const totalDatasetItems = summary?.totalItems ?? totalMatching;
  const totalDatasetCounted = summary?.countedTotal ?? 0;
  const hasActiveFilter = Boolean(debouncedQ || debouncedShipment || statusFilter);

  const reportColumns = useMemo<PrintColumnDef<DetailedComputed>[]>(
    () => [
      { key: 'rowNo', header: t.headers.rowNo, getValue: (r) => r.rowNo },
      { key: 'shipmentNo', header: t.headers.shipmentNo, getValue: (r) => r.shipmentNo },
      { key: 'packageNo', header: t.headers.packageNo, getValue: (r) => r.packageNo },
      { key: 'itemNo', header: t.headers.itemNo, getValue: (r) => r.itemNo },
      {
        key: 'description',
        header: t.headers.description,
        getValue: (r) => r.description || r.generalDescription,
      },
      { key: 'itemCode', header: t.headers.itemCode, getValue: (r) => r.itemCode },
      {
        key: 'storageLocation',
        header: t.headers.storageLocation,
        getValue: (r) => r.storageLocation,
      },
      {
        key: 'mapnaInventory',
        header: t.headers.mapnaInventory,
        getValue: (r) => (r.opiPending ? '' : r.mapnaInventory),
      },
      {
        key: 'countingUnit',
        header: t.headers.countingUnit,
        getValue: (r) => formatCountingUnit(r.countingUnit, prefs.language),
      },
      {
        key: 'stocktakeStatus',
        header: t.headers.stocktakeStatus,
        getValue: (r) => localizeStocktakeStatus(r.stocktakeStatus, isFa),
      },
      {
        key: 'stocktakeDate',
        header: t.headers.stocktakeDate,
        isDate: true,
        getValue: (r) => r.stocktakeDate,
      },
      { key: 'stocktakeInfo', header: t.headers.stocktakeInfo, getValue: (r) => r.stocktakeInfo },
    ],
    [t, isFa, prefs.language],
  );

  const printRows = useMemo(
    () => (!selectAllFilteredMode && selectedIds.length > 0 ? items.filter((r) => selectedIdSet.has(r.id)) : items),
    [items, selectAllFilteredMode, selectedIds.length, selectedIdSet],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        <button
          type="button"
          onClick={() => setActiveSection('stocktake')}
          className={`h-9 px-4 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors ${
            activeSection === 'stocktake'
              ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] shadow-sm'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>{isFa ? 'انبارگردانی اقلام' : 'Items Stocktake'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('periodic')}
          className={`h-9 px-4 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors ${
            activeSection === 'periodic'
              ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] shadow-sm'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          <span>
            {isFa
              ? periodicFormCode
                ? `بازدید ادواری انبار (چک‌لیست ${periodicFormCode})`
                : 'بازدید ادواری انبار (چک‌لیست)'
              : periodicFormCode
                ? `Periodic Warehouse Inspection (${periodicFormCode})`
                : 'Periodic Warehouse Inspection Checklist'}
          </span>
        </button>
      </div>

      {activeSection === 'periodic' ? (
        <PeriodicInspectionPanel refreshSignal={refreshSignal} onDataChanged={onDataChanged} />
      ) : (
        <>
          {canEdit && (
            <form
              onSubmit={handleAssign}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <ClipboardCheck className="w-4 h-4 text-[var(--accent-primary)]" />
                  <span>
                    {isFa
                      ? 'ثبت وضعیت و تاریخ انبارگردانی و بازدید ادواری'
                      : 'Assign Stocktake & Periodic Inspection Status'}
                  </span>
                </div>
                <div
                  data-testid="stocktake-progress-summary"
                  className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums"
                >
                  <span className="font-semibold text-[var(--text-primary)]">
                    {isFa
                      ? `${totalDatasetCounted.toLocaleString('fa-IR')} از ${totalDatasetItems.toLocaleString('fa-IR')} قلم دارای وضعیت`
                      : `${totalDatasetCounted.toLocaleString()} of ${totalDatasetItems.toLocaleString()} items updated`}
                  </span>
                  {hasActiveFilter && (
                    <span>
                      {isFa
                        ? `· فیلتر فعلی: ${(summary?.matchingCountedTotal ?? 0).toLocaleString('fa-IR')} از ${totalMatching.toLocaleString('fa-IR')}`
                        : `· Filtered: ${(summary?.matchingCountedTotal ?? 0).toLocaleString()} / ${totalMatching.toLocaleString()}`}
                    </span>
                  )}
                </div>
              </div>

              {selectAllFilteredMode && (
                <div
                  data-testid="stocktake-all-filtered-banner"
                  className="rounded-lg border border-[var(--accent-primary)]/35 bg-[var(--accent-soft)]/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {isFa
                      ? `همه ${totalMatching.toLocaleString('fa-IR')} قلم مطابق فیلتر فعلی برای ثبت گروهی انتخاب شده‌اند.`
                      : `All ${totalMatching.toLocaleString()} items matching the active filter are selected for bulk update.`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectAllFilteredMode(false);
                      setSelectedIds([]);
                    }}
                    className="text-xs font-semibold text-[var(--accent-primary)] hover:underline"
                  >
                    {isFa ? 'لغو انتخاب همه' : 'Clear Selection'}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {t.headers.stocktakeStatus} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={!stocktakeStatus ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    list="stocktake-status-presets"
                    value={stocktakeStatus}
                    onChange={(e) => setStocktakeStatus(e.target.value)}
                    placeholder={isFa ? 'شمارش شده - مطابق...' : 'Counted - Matched...'}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                  <datalist id="stocktake-status-presets">
                    {statusPresets.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>

                <JalaliDateInput
                  label={`${t.headers.stocktakeDate} *`}
                  value={stocktakeDate}
                  onChange={setStocktakeDate}
                />

                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                    {isFa
                      ? 'یادداشت انبارگردانی و بازدید ادواری (اختیاری)'
                      : 'Stocktake & Periodic Inspection Note (optional)'}
                  </label>
                  <input
                    type="text"
                    dir={!stocktakeInfo ? (isFa ? 'rtl' : 'ltr') : 'auto'}
                    value={stocktakeInfo}
                    onChange={(e) => setStocktakeInfo(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs bidi-plaintext focus:outline-none focus:border-[var(--accent-primary)]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || effectiveSelectedCount === 0}
                  className="h-9 px-5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-contrast)] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {submitting
                      ? isFa
                        ? 'در حال ثبت...'
                        : 'Saving...'
                      : isFa
                        ? `ثبت برای ${effectiveSelectedCount.toLocaleString('fa-IR')} قلم`
                        : `Apply to ${effectiveSelectedCount.toLocaleString()} Items`}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Items Table */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="p-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2.5">
              <SearchInputWithClear
                value={q}
                onChange={(val) => {
                  setQ(val);
                  setPage(1);
                  setSelectAllFilteredMode(false);
                }}
                placeholder={t.controls.searchPlaceholder}
                className="flex-1 min-w-[200px]"
                inputClassName="text-xs"
              />

              <SearchInputWithClear
                value={shipmentFilter}
                onChange={(val) => {
                  setShipmentFilter(val);
                  setPage(1);
                  setSelectAllFilteredMode(false);
                }}
                placeholder={t.headers.shipmentNo}
                className="w-44"
                inputClassName="text-xs tabular-nums"
              />

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                  setSelectAllFilteredMode(false);
                }}
                className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              >
                <option value="">
                  {t.headers.stocktakeStatus}: {t.controls.all}
                </option>
                <option value="counted">{isFa ? 'دارای وضعیت (شمارش شده)' : 'Assigned (Counted)'}</option>
                <option value="uncounted">{isFa ? 'بدون وضعیت (شمارش نشده)' : 'Unassigned'}</option>
                {knownStatuses.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              {canEdit && totalMatching > 0 && (
                <>
                  <button
                    type="button"
                    onClick={togglePageSelection}
                    className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-xs font-medium"
                  >
                    {allPageSelected && !selectAllFilteredMode
                      ? isFa
                        ? 'لغو انتخاب صفحه'
                        : 'Deselect Page'
                      : isFa
                        ? 'انتخاب صفحه'
                        : 'Select Page'}
                  </button>
                  <button
                    type="button"
                    data-testid="stocktake-select-all-filtered-btn"
                    onClick={toggleAllFiltered}
                    className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-xs font-medium tabular-nums"
                  >
                    {selectAllFilteredMode
                      ? isFa
                        ? `لغو انتخاب همه (${totalMatching.toLocaleString('fa-IR')})`
                        : `Deselect All (${totalMatching.toLocaleString()})`
                      : isFa
                        ? `انتخاب همه فیلترشده (${totalMatching.toLocaleString('fa-IR')})`
                        : `Select All Filtered (${totalMatching.toLocaleString()})`}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setPrintOpen(true)}
                className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] text-xs font-medium flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t.controls.printReport}</span>
              </button>
            </div>

            <StickyTableWrapper>
              <table className="w-full text-xs">
                <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    {canEdit && (
                      <th className="py-2.5 px-3 w-9">
                        <input
                          type="checkbox"
                          checked={allPageSelected}
                          onChange={togglePageSelection}
                        />
                      </th>
                    )}
                    <th className="py-2.5 px-3 text-start">{t.headers.shipmentNo}</th>
                    <th className="py-2.5 px-3 text-start">{t.headers.packageNo}</th>
                    <th className="py-2.5 px-3 text-start">{t.headers.itemNo}</th>
                    <th className="py-2.5 px-3 text-start">{t.headers.description}</th>
                    <th className="py-2.5 px-3 text-start">{t.headers.storageLocation}</th>
                    <th className="py-2.5 px-3 text-end">{t.headers.mapnaInventory}</th>
                    <th className="py-2.5 px-3 text-start">{t.headers.stocktakeStatus}</th>
                    <th className="py-2.5 px-3 text-start">{t.headers.stocktakeDate}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {loadError ? (
                    <tr>
                      <td colSpan={9} className="py-8 px-4">
                        <div
                          data-testid="stocktake-error-card"
                          className="max-w-md mx-auto rounded-xl border border-rose-500/35 bg-rose-500/8 p-4 text-center space-y-2.5"
                        >
                          <AlertTriangle className="w-6 h-6 mx-auto text-rose-500" />
                          <div className="text-xs font-bold text-rose-700 dark:text-rose-300">
                            {isFa ? 'خطا در بارگذاری اقلام انبارگردانی' : 'Could not load stocktake items'}
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)]">{loadError}</p>
                          <button
                            type="button"
                            onClick={() => void loadItems()}
                            className="h-8 px-3.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>{isFa ? 'تلاش مجدد' : 'Retry'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : loading ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-[var(--text-muted)]">
                        {t.controls.loading}
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-[var(--text-muted)]">
                        {t.controls.noData}
                      </td>
                    </tr>
                  ) : (
                    items.map((item) => {
                      const localizedStatus = localizeStocktakeStatus(item.stocktakeStatus, isFa);
                      const checked = selectAllFilteredMode || selectedIdSet.has(item.id);
                      return (
                        <tr key={item.id} className="hover:bg-[var(--bg-subtle)]/40">
                          {canEdit && (
                            <td className="py-2 px-3">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleOne(item.id)}
                              />
                            </td>
                          )}
                          <td className="py-2 px-3 tabular-nums" dir="ltr">
                            {item.shipmentNo}
                          </td>
                          <td className="py-2 px-3 tabular-nums" dir="ltr">
                            {item.packageNo}
                          </td>
                          <td className="py-2 px-3 tabular-nums" dir="ltr">
                            {item.itemNo}
                          </td>
                          <td className="py-2 px-3 max-w-[220px] truncate bidi-plaintext">
                            {item.description || item.generalDescription}
                          </td>
                          <td className="py-2 px-3 bidi-plaintext">{item.storageLocation || '-'}</td>
                          <td className="py-2 px-3 text-end tabular-nums font-semibold text-[var(--accent-primary)]">
                            {item.opiPending ? '-' : item.mapnaInventory}
                          </td>
                          <td className="py-2 px-3 bidi-plaintext font-medium">
                            {localizedStatus || '-'}
                          </td>
                          <td className="py-2 px-3 tabular-nums" dir="ltr">
                            {item.stocktakeDate ? formatDate(item.stocktakeDate) : '-'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </StickyTableWrapper>
            <TablePaginationBar
              page={page}
              totalPages={totalPages}
              total={totalMatching}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
              lang={prefs.language}
            />
          </div>

          <PrintReportModal
            open={printOpen}
            onClose={() => setPrintOpen(false)}
            title={t.nav.stocktake}
            columns={reportColumns}
            rows={printRows}
          />
        </>
      )}
    </div>
  );
};
