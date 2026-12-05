import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Printer, RefreshCw, Search, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, ApiError, isAbortError } from '../lib/api.ts';
import { formatDisplayNumber } from '../shared/jalali.ts';
import {
  type CustomFieldFilter,
  DETAILED_FILTER_FIELDS,
  type FilterFieldOption,
  GENERAL_FILTER_FIELDS,
  TRANSIT_FILTER_FIELDS,
} from '../shared/customFilters.ts';
import type { GlobalSearchScope, GlobalSearchScopePagination } from '../shared/stage3b2.ts';
import type { DetailedComputed, GeneralEntry, TransitEntry } from '../shared/types.ts';
import { MultiPackingAndFieldFilter } from './MultiPackingAndFieldFilter.tsx';
import { type PrintColumnDef, PrintReportModal } from './PrintReportModal.tsx';
import { SearchInputWithClear } from './SearchInputWithClear.tsx';
import { TablePaginationBar } from './TablePaginationBar.tsx';
import { VisualSearchPanel } from './VisualSearchPanel.tsx';

interface SearchResponse {
  general: GeneralEntry[];
  detailed: DetailedComputed[];
  transit: TransitEntry[];
  totals?: {
    general: number;
    detailed: number;
    transit: number;
  };
  pagination?: {
    general: GlobalSearchScopePagination;
    detailed: GlobalSearchScopePagination;
    transit: GlobalSearchScopePagination;
  };
}

interface GlobalSearchViewProps {
  refreshSignal?: number;
  onJumpToDetailed: (shipmentNo: string, packageNo: string) => void;
  onJumpToGeneral?: (packingNo: string) => void;
}

type PrintScope = 'general' | 'detailed' | 'transit' | null;

type InspectedRecord =
  | { kind: 'general'; row: GeneralEntry }
  | { kind: 'detailed'; row: DetailedComputed }
  | { kind: 'transit'; row: TransitEntry }
  | null;

const DEFAULT_SCOPE_PAGINATION: GlobalSearchScopePagination = {
  page: 1,
  pageSize: 25,
  total: 0,
  totalPages: 1,
};

export const GlobalSearchView: React.FC<GlobalSearchViewProps> = ({
  refreshSignal = 0,
  onJumpToDetailed,
  onJumpToGeneral,
}) => {
  const { prefs, t, formatDate, notify } = useApp();
  const isFa = prefs.language === 'fa';
  const [searchMode, setSearchMode] = useState<'text' | 'visual'>('text');
  const [query, setQuery] = useState('');
  const [selectedPackings, setSelectedPackings] = useState<string[]>([]);
  const [customFilters, setCustomFilters] = useState<CustomFieldFilter[]>([]);
  const [loading, setLoading] = useState(false);
  const [scopeLoading, setScopeLoading] = useState<Record<'general' | 'detailed' | 'transit', boolean>>({
    general: false,
    detailed: false,
    transit: false,
  });
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [inspected, setInspected] = useState<InspectedRecord>(null);
  const [printScope, setPrintScope] = useState<PrintScope>(null);

  // Per-scope server pagination state
  const [generalPage, setGeneralPage] = useState(1);
  const [generalPageSize, setGeneralPageSize] = useState(25);
  const [detailedPage, setDetailedPage] = useState(1);
  const [detailedPageSize, setDetailedPageSize] = useState(25);
  const [transitPage, setTransitPage] = useState(1);
  const [transitPageSize, setTransitPageSize] = useState(25);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const combinedFields = useMemo<FilterFieldOption[]>(() => {
    const map = new Map<string, FilterFieldOption>();
    for (const f of [...GENERAL_FILTER_FIELDS, ...DETAILED_FILTER_FIELDS, ...TRANSIT_FILTER_FIELDS]) {
      if (!map.has(f.key)) map.set(f.key, f);
    }
    return Array.from(map.values());
  }, []);

  const executeSearch = useCallback(
    async (opts?: {
      qVal?: string;
      packingsVal?: string[];
      filtersVal?: CustomFieldFilter[];
      scope?: GlobalSearchScope;
      page?: number;
      pageSize?: number;
    }) => {
      const qVal = opts?.qVal ?? query;
      const packingsVal = opts?.packingsVal ?? selectedPackings;
      const filtersVal = opts?.filtersVal ?? customFilters;
      const scope: GlobalSearchScope = opts?.scope ?? 'all';
      if (!qVal.trim() && packingsVal.length === 0 && filtersVal.length === 0) return;

      const targetPage =
        opts?.page ??
        (scope === 'general'
          ? generalPage
          : scope === 'detailed'
            ? detailedPage
            : scope === 'transit'
              ? transitPage
              : 1);
      const targetPageSize =
        opts?.pageSize ??
        (scope === 'general'
          ? generalPageSize
          : scope === 'detailed'
            ? detailedPageSize
            : scope === 'transit'
              ? transitPageSize
              : 25);

      if (scope === 'all') {
        abortRef.current?.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        setLoading(true);
        setSearchError(null);
        setGeneralPage(1);
        setDetailedPage(1);
        setTransitPage(1);
        try {
          const params = new URLSearchParams({
            q: qVal.trim(),
            scope: 'all',
            page: '1',
            pageSize: String(targetPageSize),
            ...(packingsVal.length > 0 ? { packingNos: JSON.stringify(packingsVal) } : {}),
            ...(filtersVal.length > 0 ? { customFilters: JSON.stringify(filtersVal) } : {}),
          });
          const res = await apiRequest<SearchResponse>(`/api/search?${params.toString()}`, {
            signal: ctrl.signal,
          });
          if (ctrl.signal.aborted) return;
          setResults(res);
        } catch (err) {
          if (isAbortError(err) || ctrl.signal.aborted) return;
          const msg =
            err instanceof Error && err.message
              ? err.message
              : isFa
                ? 'خطا در اجرای جستجوی سراسری'
                : 'Global search failed';
          setSearchError(msg);
          if (err instanceof ApiError) notify('error', err.message);
        } finally {
          if (!ctrl.signal.aborted) setLoading(false);
        }
        return;
      }

      // Single-scope server page fetch (keeps other scopes intact!)
      setScopeLoading((prev) => ({ ...prev, [scope]: true }));
      setSearchError(null);
      try {
        const params = new URLSearchParams({
          q: qVal.trim(),
          scope,
          page: String(targetPage),
          pageSize: String(targetPageSize),
          ...(packingsVal.length > 0 ? { packingNos: JSON.stringify(packingsVal) } : {}),
          ...(filtersVal.length > 0 ? { customFilters: JSON.stringify(filtersVal) } : {}),
        });
        const res = await apiRequest<SearchResponse>(`/api/search?${params.toString()}`);
        setResults((prev) => {
          if (!prev) return res;
          return {
            general: scope === 'general' ? res.general : prev.general,
            detailed: scope === 'detailed' ? res.detailed : prev.detailed,
            transit: scope === 'transit' ? res.transit : prev.transit,
            totals: res.totals || prev.totals,
            pagination: {
              general:
                scope === 'general'
                  ? res.pagination?.general || prev.pagination?.general || DEFAULT_SCOPE_PAGINATION
                  : prev.pagination?.general || res.pagination?.general || DEFAULT_SCOPE_PAGINATION,
              detailed:
                scope === 'detailed'
                  ? res.pagination?.detailed || prev.pagination?.detailed || DEFAULT_SCOPE_PAGINATION
                  : prev.pagination?.detailed || res.pagination?.detailed || DEFAULT_SCOPE_PAGINATION,
              transit:
                scope === 'transit'
                  ? res.pagination?.transit || prev.pagination?.transit || DEFAULT_SCOPE_PAGINATION
                  : prev.pagination?.transit || res.pagination?.transit || DEFAULT_SCOPE_PAGINATION,
            },
          };
        });
      } catch (err) {
        if (isAbortError(err)) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : isFa
              ? 'خطا در بارگذاری صفحه نتایج جستجو'
              : 'Failed to load search page';
        setSearchError(msg);
        if (err instanceof ApiError) notify('error', err.message);
      } finally {
        setScopeLoading((prev) => ({ ...prev, [scope]: false }));
      }
    },
    [
      query,
      selectedPackings,
      customFilters,
      generalPage,
      generalPageSize,
      detailedPage,
      detailedPageSize,
      transitPage,
      transitPageSize,
      notify,
      isFa,
    ],
  );

  useEffect(() => {
    if (refreshSignal > 0 && results) {
      void executeSearch({ scope: 'all', page: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal]);

  const runSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSearch({ scope: 'all', page: 1 });
  };

  const generalTotal = results?.totals?.general ?? results?.general.length ?? 0;
  const detailedTotal = results?.totals?.detailed ?? results?.detailed.length ?? 0;
  const transitTotal = results?.totals?.transit ?? results?.transit.length ?? 0;

  const generalPag = results?.pagination?.general ?? {
    page: generalPage,
    pageSize: generalPageSize,
    total: generalTotal,
    totalPages: Math.max(1, Math.ceil(generalTotal / generalPageSize)),
  };
  const detailedPag = results?.pagination?.detailed ?? {
    page: detailedPage,
    pageSize: detailedPageSize,
    total: detailedTotal,
    totalPages: Math.max(1, Math.ceil(detailedTotal / detailedPageSize)),
  };
  const transitPag = results?.pagination?.transit ?? {
    page: transitPage,
    pageSize: transitPageSize,
    total: transitTotal,
    totalPages: Math.max(1, Math.ceil(transitTotal / transitPageSize)),
  };

  const generalPrintCols = useMemo<PrintColumnDef<GeneralEntry>[]>(
    () => [
      { key: 'rowNo', header: t.headers.rowNo, getValue: (r) => r.rowNo },
      { key: 'arrivalDate', header: t.headers.arrivalDate, isDate: true, getValue: (r) => r.arrivalDate },
      { key: 'packingListNo', header: t.headers.packingListNo, getValue: (r) => r.packingListNo },
      { key: 'packageNo', header: t.headers.packageNo, getValue: (r) => r.packageNo },
      { key: 'packageType', header: t.headers.packageType, getValue: (r) => r.packageType },
      { key: 'itemCount', header: t.headers.itemCount, getValue: (r) => r.itemCount },
      { key: 'itemDescription', header: t.headers.itemDescription, getValue: (r) => r.itemDescription },
      { key: 'supplier', header: t.headers.supplier, getValue: (r) => r.supplier },
      { key: 'dispatchLocation', header: t.headers.dispatchLocation, getValue: (r) => r.dispatchLocation },
      { key: 'island', header: t.headers.island, getValue: (r) => r.island },
      { key: 'system', header: t.headers.system, getValue: (r) => r.system },
      { key: 'freightCost', header: t.headers.freightCost, getValue: (r) => r.freightCost },
    ],
    [t],
  );

  const detailedPrintCols = useMemo<PrintColumnDef<DetailedComputed>[]>(
    () => [
      { key: 'rowNo', header: t.headers.rowNo, getValue: (r) => r.rowNo },
      { key: 'shipmentNo', header: t.headers.shipmentNo, getValue: (r) => r.shipmentNo },
      { key: 'packageNo', header: t.headers.packageNo, getValue: (r) => r.packageNo },
      { key: 'itemNo', header: t.headers.itemNo, getValue: (r) => r.itemNo },
      { key: 'description', header: t.headers.description, getValue: (r) => r.description || r.generalDescription },
      { key: 'itemCode', header: t.headers.itemCode, getValue: (r) => r.itemCode },
      { key: 'packingQty', header: t.headers.packingQty, getValue: (r) => r.packingQty },
      { key: 'actualQty', header: t.headers.actualQty, getValue: (r) => r.actualQty },
      { key: 'shortage', header: t.headers.shortage, getValue: (r) => r.shortage },
      { key: 'mapnaInventory', header: t.headers.mapnaInventory, getValue: (r) => r.mapnaInventory },
      { key: 'storageLocation', header: t.headers.storageLocation, getValue: (r) => r.storageLocation },
    ],
    [t],
  );

  const transitPrintCols = useMemo<PrintColumnDef<TransitEntry>[]>(
    () => [
      { key: 'rowNo', header: t.headers.rowNo, getValue: (r) => r.rowNo },
      { key: 'arrivalDate', header: t.headers.arrivalDate, isDate: true, getValue: (r) => r.arrivalDate },
      { key: 'overallStatus', header: t.headers.overallStatus, getValue: (r) => r.overallStatus },
      { key: 'packingListNo', header: t.headers.packingListNo, getValue: (r) => r.packingListNo },
      { key: 'packageNo', header: t.headers.packageNo, getValue: (r) => r.packageNo },
      { key: 'itemDescription', header: t.headers.itemDescription, getValue: (r) => r.itemDescription },
      { key: 'supplier', header: t.headers.supplier, getValue: (r) => r.supplier },
      { key: 'amount', header: t.headers.amount, getValue: (r) => r.amount },
    ],
    [t],
  );

  const inspectedEntries = useMemo(() => {
    if (!inspected) return [];
    const headerRecord = t.headers as Record<string, string>;
    const rowObj = inspected.row as unknown as Record<string, unknown>;
    return Object.entries(rowObj)
      .filter(([k, val]) => {
        if (k === 'id' || k === 'createdBy' || k === 'updatedBy' || k === 'shortageBackfills') return false;
        return val !== null && val !== undefined && String(val).trim() !== '';
      })
      .map(([k, val]) => {
        const label = headerRecord[k] || k;
        const isDate = k.toLowerCase().includes('date');
        const display = isDate
          ? formatDate(String(val))
          : typeof val === 'number'
            ? formatDisplayNumber(val, prefs.language)
            : String(val);
        return { key: k, label, display };
      });
  }, [inspected, t.headers, formatDate, prefs.language]);

  return (
    <div className="space-y-6">
      {/* Mode Switcher: Standard Text/Filter Search vs Visual / Image Search */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        <button
          type="button"
          data-testid="global-search-tab-text"
          onClick={() => setSearchMode('text')}
          className={`inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-bold transition-colors border ${
            searchMode === 'text'
              ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          {isFa ? 'جستجوی متنی و فیلتری' : 'Text & Field Search'}
        </button>
        <button
          type="button"
          data-testid="global-search-tab-visual"
          onClick={() => setSearchMode('visual')}
          className={`inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-bold transition-colors border ${
            searchMode === 'visual'
              ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)] border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          {isFa ? 'جستجوی تصویری (تک / دسته‌ای)' : 'Visual / Image Search'}
        </button>
      </div>

      {searchMode === 'visual' ? (
        <VisualSearchPanel
          onJumpToDetailed={onJumpToDetailed}
          onJumpToGeneral={onJumpToGeneral}
        />
      ) : (
        <>
      <form
        onSubmit={runSearch}
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
      >
        <div className="flex flex-wrap gap-3">
          <SearchInputWithClear
            value={query}
            onChange={(val) => {
              setQuery(val);
              if (!val && selectedPackings.length === 0 && customFilters.length === 0) {
                setResults(null);
                setSearchError(null);
              }
            }}
            placeholder={t.controls.searchPlaceholder}
            className="flex-1 min-w-[260px]"
            inputClassName="h-10"
          />
          <button
            type="submit"
            disabled={loading}
            className="h-10 px-6 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-[var(--accent-contrast)] text-xs font-semibold"
          >
            {loading ? t.controls.loading : isFa ? 'جستجو در کل پایگاه داده' : 'Search All Records'}
          </button>
        </div>

        <MultiPackingAndFieldFilter
          fields={combinedFields}
          selectedPackings={selectedPackings}
          onChangePackings={(next) => {
            setSelectedPackings(next);
            if (next.length > 0 || query.trim() || customFilters.length > 0) {
              void executeSearch({ qVal: query, packingsVal: next, filtersVal: customFilters, scope: 'all', page: 1 });
            } else {
              setResults(null);
            }
          }}
          customFilters={customFilters}
          onChangeCustomFilters={(next) => {
            setCustomFilters(next);
            if (next.length > 0 || query.trim() || selectedPackings.length > 0) {
              void executeSearch({ qVal: query, packingsVal: selectedPackings, filtersVal: next, scope: 'all', page: 1 });
            } else {
              setResults(null);
            }
          }}
          compact
        />
      </form>

      {searchError && (
        <div
          data-testid="global-search-error-card"
          className="rounded-xl border border-rose-500/35 bg-rose-500/8 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{searchError}</span>
          </div>
          <button
            type="button"
            onClick={() => void executeSearch({ scope: 'all', page: 1 })}
            className="h-8 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isFa ? 'تلاش مجدد' : 'Retry'}</span>
          </button>
        </div>
      )}

      {results && (
        <div className="space-y-6">
          {/* General Matches */}
          {generalTotal > 0 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <span className="text-sm font-bold tabular-nums">
                  {t.nav.general} ({formatDisplayNumber(generalTotal, prefs.language)})
                </span>
                <button
                  type="button"
                  onClick={() => setPrintScope('general')}
                  className="h-8 px-3 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-xs font-medium flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t.controls.printReport}</span>
                </button>
              </div>
              {scopeLoading.general ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {t.controls.loading}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {results.general.map((g) => (
                    <div
                      key={g.id}
                      onClick={() => setInspected({ kind: 'general', row: g })}
                      className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs cursor-pointer hover:bg-[var(--bg-subtle)]/60 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="font-bold bidi-plaintext">{g.itemDescription}</div>
                        <div className="text-[var(--text-muted)] tabular-nums flex flex-wrap gap-x-3 gap-y-1 bidi-plaintext">
                          <span>{t.headers.rowNo}: {g.rowNo}</span>
                          {g.packingListNo && (
                            <span>
                              {t.headers.packingListNo}: <span dir="ltr">{g.packingListNo}</span>
                            </span>
                          )}
                          {g.packageNo && (
                            <span>
                              {t.headers.packageNo}: <span dir="ltr">{g.packageNo}</span>
                            </span>
                          )}
                          {g.arrivalDate && (
                            <span>
                              {t.headers.arrivalDate}: <span dir="ltr">{formatDate(g.arrivalDate)}</span>
                            </span>
                          )}
                          {g.supplier && <span>{g.supplier}</span>}
                          {g.island && (
                            <span>
                              {g.island} / {g.system}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onJumpToDetailed(g.packingListNo, g.packageNo);
                        }}
                        className="h-8 px-3 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--accent-primary)]"
                      >
                        {t.packing.viewDetailsLink}
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <TablePaginationBar
                page={generalPag.page}
                totalPages={generalPag.totalPages}
                total={generalPag.total}
                pageSize={generalPag.pageSize}
                onPageChange={(nextPage) => {
                  setGeneralPage(nextPage);
                  void executeSearch({ scope: 'general', page: nextPage, pageSize: generalPageSize });
                }}
                onPageSizeChange={(nextSize) => {
                  setGeneralPageSize(nextSize);
                  setGeneralPage(1);
                  void executeSearch({ scope: 'general', page: 1, pageSize: nextSize });
                }}
                lang={prefs.language}
                compact
              />
            </div>
          )}

          {/* Detailed Matches */}
          {detailedTotal > 0 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <span className="text-sm font-bold tabular-nums">
                  {t.nav.detailed} ({formatDisplayNumber(detailedTotal, prefs.language)})
                </span>
                <button
                  type="button"
                  onClick={() => setPrintScope('detailed')}
                  className="h-8 px-3 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-xs font-medium flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t.controls.printReport}</span>
                </button>
              </div>
              {scopeLoading.detailed ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {t.controls.loading}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {results.detailed.map((d) => (
                    <div
                      key={d.id}
                      onClick={() => setInspected({ kind: 'detailed', row: d })}
                      className={`p-4 flex flex-wrap items-center justify-between gap-3 text-xs cursor-pointer hover:bg-[var(--bg-subtle)]/60 transition-colors ${
                        d.hasShortage ? 'bg-[var(--status-danger-bg)]/40' : ''
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="font-bold flex items-center gap-2 bidi-plaintext">
                          <span>{d.description || d.generalDescription}</span>
                          {d.hasShortage && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--status-danger-bg)] text-[var(--status-danger)] text-[11px] font-bold">
                              <AlertTriangle className="w-3 h-3" />
                              <span>
                                {t.headers.shortage}: {d.shortage}
                              </span>
                            </span>
                          )}
                        </div>
                        <div className="text-[var(--text-muted)] tabular-nums flex flex-wrap gap-x-3 gap-y-1 bidi-plaintext">
                          <span>{t.headers.rowNo}: {d.rowNo}</span>
                          {d.shipmentNo && (
                            <span>
                              {t.headers.shipmentNo}: <span dir="ltr">{d.shipmentNo}</span>
                            </span>
                          )}
                          {d.packageNo && (
                            <span>
                              {t.headers.packageNo}: <span dir="ltr">{d.packageNo}</span>
                            </span>
                          )}
                          {d.itemCode && (
                            <span>
                              {t.headers.itemCode}: <span dir="ltr">{d.itemCode}</span>
                            </span>
                          )}
                          {d.mtoRef && (
                            <span>
                              MTO: <span dir="ltr">{d.mtoRef}</span>
                            </span>
                          )}
                          {d.arrivalDate && <span dir="ltr">{formatDate(d.arrivalDate)}</span>}
                          {d.storageLocation && (
                            <span>
                              {t.headers.storageLocation}: {d.storageLocation}
                            </span>
                          )}
                          <span>
                            {t.headers.mapnaInventory}: {d.mapnaInventory}
                          </span>
                          {d.contractorInventory > 0 && (
                            <span>
                              {t.headers.contractorInventory}: {d.contractorInventory}
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onJumpToDetailed(d.shipmentNo, d.packageNo);
                        }}
                        className="h-8 px-3 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--accent-primary)]"
                      >
                        {isFa ? 'نمایش در جدول جزئیات' : 'Open in Detailed'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <TablePaginationBar
                page={detailedPag.page}
                totalPages={detailedPag.totalPages}
                total={detailedPag.total}
                pageSize={detailedPag.pageSize}
                onPageChange={(nextPage) => {
                  setDetailedPage(nextPage);
                  void executeSearch({ scope: 'detailed', page: nextPage, pageSize: detailedPageSize });
                }}
                onPageSizeChange={(nextSize) => {
                  setDetailedPageSize(nextSize);
                  setDetailedPage(1);
                  void executeSearch({ scope: 'detailed', page: 1, pageSize: nextSize });
                }}
                lang={prefs.language}
                compact
              />
            </div>
          )}

          {/* Transit Matches */}
          {transitTotal > 0 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
              <div className="px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <span className="text-sm font-bold tabular-nums">
                  {t.nav.transit} ({formatDisplayNumber(transitTotal, prefs.language)})
                </span>
                <button
                  type="button"
                  onClick={() => setPrintScope('transit')}
                  className="h-8 px-3 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-xs font-medium flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t.controls.printReport}</span>
                </button>
              </div>
              {scopeLoading.transit ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {t.controls.loading}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {results.transit.map((tr) => (
                    <div
                      key={tr.id}
                      onClick={() => setInspected({ kind: 'transit', row: tr })}
                      className="p-4 text-xs space-y-1 cursor-pointer hover:bg-[var(--bg-subtle)]/60 transition-colors"
                    >
                      <div className="font-bold bidi-plaintext">
                        {tr.itemDescription} ·{' '}
                        <span className="text-[var(--accent-primary)]">{tr.overallStatus}</span>
                      </div>
                      <div className="text-[var(--text-muted)] tabular-nums flex flex-wrap gap-x-3 gap-y-1 bidi-plaintext">
                        {tr.packingListNo && (
                          <span>
                            {t.headers.packingListNo}: <span dir="ltr">{tr.packingListNo}</span>
                          </span>
                        )}
                        {tr.packageNo && (
                          <span>
                            {t.headers.packageNo}: <span dir="ltr">{tr.packageNo}</span>
                          </span>
                        )}
                        {tr.arrivalDate && <span dir="ltr">{formatDate(tr.arrivalDate)}</span>}
                        {tr.supplier && <span>{tr.supplier}</span>}
                        {tr.carrierContractor && <span>{tr.carrierContractor}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <TablePaginationBar
                page={transitPag.page}
                totalPages={transitPag.totalPages}
                total={transitPag.total}
                pageSize={transitPag.pageSize}
                onPageChange={(nextPage) => {
                  setTransitPage(nextPage);
                  void executeSearch({ scope: 'transit', page: nextPage, pageSize: transitPageSize });
                }}
                onPageSizeChange={(nextSize) => {
                  setTransitPageSize(nextSize);
                  setTransitPage(1);
                  void executeSearch({ scope: 'transit', page: 1, pageSize: nextSize });
                }}
                lang={prefs.language}
                compact
              />
            </div>
          )}

          {generalTotal === 0 && detailedTotal === 0 && transitTotal === 0 && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-xs text-[var(--text-muted)]">
              {t.controls.noData}
            </div>
          )}
        </div>
      )}

      {/* Row Detail Inspector Drawer */}
      {inspected && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end" onClick={() => setInspected(null)}>
          <div
            className="w-full max-w-lg bg-[var(--bg-surface)] h-full overflow-y-auto p-6 border-s border-[var(--border-subtle)] space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-[var(--border-subtle)]">
              <div>
                <h3 className="text-base font-bold bidi-plaintext">
                  {inspected.kind === 'general'
                    ? t.nav.general
                    : inspected.kind === 'detailed'
                      ? t.nav.detailed
                      : t.nav.transit}
                </h3>
                <div className="text-xs text-[var(--text-muted)] mt-1">
                  {isFa ? 'مشاهده کامل اطلاعات سطر' : 'Full Record Details'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspected(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-subtle)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {inspectedEntries.map((item) => (
                <div
                  key={item.key}
                  className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                >
                  <div className="text-[11px] text-[var(--text-muted)]">{item.label}</div>
                  <div className="text-xs font-semibold mt-0.5 tabular-nums break-words bidi-plaintext">
                    {item.display}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {printScope === 'general' && results && (
        <PrintReportModal
          open
          onClose={() => setPrintScope(null)}
          title={t.nav.general}
          rows={results.general}
          columns={generalPrintCols}
        />
      )}
      {printScope === 'detailed' && results && (
        <PrintReportModal
          open
          onClose={() => setPrintScope(null)}
          title={t.nav.detailed}
          rows={results.detailed}
          columns={detailedPrintCols}
        />
      )}
      {printScope === 'transit' && results && (
        <PrintReportModal
          open
          onClose={() => setPrintScope(null)}
          title={t.nav.transit}
          rows={results.transit}
          columns={transitPrintCols}
        />
      )}
        </>
      )}
    </div>
  );
};
