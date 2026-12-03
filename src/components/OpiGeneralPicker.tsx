import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckSquare, FilterX, RefreshCw, Square } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { apiRequest, hydrateOperationalRefs, isAbortError } from '../lib/api.ts';
import {
  GENERAL_FILTER_FIELDS,
  matchesCustomFilters,
  matchesMultiPacking,
  type CustomFieldFilter,
} from '../shared/customFilters.ts';
import { compileColFilters, matchesCompiledColFilters } from '../shared/tableQuery.ts';
import { sortGeneralEntries, sortGeneralEntriesByArrivalDesc } from '../shared/sorting.ts';
import type { GeneralEntry } from '../shared/types.ts';
import { ExcelColumnFilter } from './ExcelColumnFilter.tsx';
import { MultiPackingAndFieldFilter } from './MultiPackingAndFieldFilter.tsx';
import { SearchInputWithClear } from './SearchInputWithClear.tsx';
import { StickyTableWrapper } from './StickyTableWrapper.tsx';
import { TablePaginationBar, useClientPagination } from './TablePaginationBar.tsx';

export type OpiPickerHideableColumn = 'packageType' | 'purchasePackageNo' | 'island';

interface GeneralPagedResponse {
  items: GeneralEntry[];
  total: number;
  page: number;
  pageSize: number;
}

interface GeneralAllIdsResponse {
  ids: string[];
  total: number;
}

interface OpiGeneralPickerProps {
  /**
   * Optional preloaded General rows (legacy client-side mode).
   * When omitted, OpiGeneralPicker operates in lightweight server-paginated mode via GET /api/general.
   */
  rows?: GeneralEntry[];
  /** Loading state from parent (used in client-side mode). */
  loading?: boolean;
  /** Server-mode filter: only rows without an OPI Invitation No. */
  noOpiOnly?: boolean;
  /** Server-mode filter: also include rows matching this OPI Invitation No. (when editing). */
  allowOpiNo?: string;
  /** Server-mode filter: only rows without Site Entry Minutes. */
  noSiteEntryOnly?: boolean;
  /** Server-mode filter: also include rows matching this Site Entry Minutes No. (when editing). */
  allowSiteEntryNo?: string;
  /** Server-mode filter: always include these General row IDs (when editing). */
  allowGeneralIds?: string[];
  /** Currently selected General rows keyed by id. */
  selectedMap: Record<string, GeneralEntry>;
  /** Toggle one row in or out of selection. */
  onToggleRow: (row: GeneralEntry) => void;
  /** Select or deselect a batch of rows (current page or all filtered). */
  onToggleBatch: (rows: GeneralEntry[], allSelected: boolean) => void;
  /** Optional callback notifying parent of the current matching server total. */
  onTotalChange?: (total: number) => void;
  /** Signal for server data & ExcelColumnFilter facets refresh. */
  refreshSignal?: number;
  /** Test id prefix. */
  testIdPrefix?: string;
  /** When true, displays a column indicating whether each row has a Site Entry Minutes No. */
  showSiteEntryStatus?: boolean;
  /** Custom empty-state message when no eligible rows exist. */
  emptyMessage?: string;
  /** Default arrivalDate sort direction (newest-to-oldest by default). */
  defaultArrivalSortDir?: 'desc' | 'asc';
  /** Optional columns to hide from the picker table. */
  hiddenColumns?: ReadonlyArray<OpiPickerHideableColumn>;
}

const FA_COLLATOR = new Intl.Collator('fa', { numeric: true, sensitivity: 'base' });

export const OpiGeneralPicker: React.FC<OpiGeneralPickerProps> = ({
  rows,
  loading: parentLoading = false,
  noOpiOnly = false,
  allowOpiNo,
  noSiteEntryOnly = false,
  allowSiteEntryNo,
  allowGeneralIds,
  selectedMap,
  onToggleRow,
  onToggleBatch,
  onTotalChange,
  refreshSignal = 0,
  testIdPrefix = 'opi-picker',
  showSiteEntryStatus = false,
  emptyMessage,
  defaultArrivalSortDir = 'desc',
  hiddenColumns,
}) => {
  const { prefs, t, formatDate, notify } = useApp();
  const isFa = prefs.language === 'fa';
  const serverMode = rows === undefined;
  const hiddenSet = useMemo(() => new Set<OpiPickerHideableColumn>(hiddenColumns || []), [hiddenColumns]);
  const showPackageType = !hiddenSet.has('packageType');
  const showPurchasePackageNo = !hiddenSet.has('purchasePackageNo');
  const showIsland = !hiddenSet.has('island');
  const totalColSpan =
    8 +
    (showPackageType ? 1 : 0) +
    (showPurchasePackageNo ? 1 : 0) +
    (showIsland ? 1 : 0) +
    (showSiteEntryStatus ? 1 : 0);

  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [selectedPackings, setSelectedPackings] = useState<string[]>([]);
  const [customFilters, setCustomFilters] = useState<CustomFieldFilter[]>([]);
  const [colFilters, setColFilters] = useState<Record<string, string[]>>({});
  const [sortBy, setSortBy] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc' | ''>('');

  // Server-paginated state
  const [serverPage, setServerPage] = useState(1);
  const [serverPageSize, setServerPageSize] = useState(25);
  const [serverItems, setServerItems] = useState<GeneralEntry[]>([]);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [selectingAllFiltered, setSelectingAllFiltered] = useState(false);

  const onTotalChangeRef = useRef(onTotalChange);
  onTotalChangeRef.current = onTotalChange;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 220);
    return () => window.clearTimeout(timer);
  }, [q]);

  const allowGeneralIdsKey = useMemo(
    () => (allowGeneralIds && allowGeneralIds.length > 0 ? allowGeneralIds.join(',') : ''),
    [allowGeneralIds],
  );

  const buildServerQuery = useCallback(
    (extra?: { page?: number; pageSize?: number; allIds?: boolean }) => {
      const params = new URLSearchParams();
      params.set('stripThumbs', '1');
      params.set('calendar', prefs.calendar);
      if (extra?.allIds) {
        params.set('allIds', 'true');
      } else {
        params.set('page', String(extra?.page ?? serverPage));
        params.set('pageSize', String(extra?.pageSize ?? serverPageSize));
      }
      if (debouncedQ) params.set('q', debouncedQ);
      if (selectedPackings.length > 0) params.set('packings', JSON.stringify(selectedPackings));
      if (customFilters.length > 0) params.set('customFilters', JSON.stringify(customFilters));
      if (Object.keys(colFilters).length > 0) params.set('colFilters', JSON.stringify(colFilters));
      if (sortBy && sortDir) {
        params.set('sortBy', sortBy);
        params.set('sortDir', sortDir);
      } else {
        params.set('sortBy', 'arrivalDate');
        params.set('sortDir', defaultArrivalSortDir);
      }
      if (noOpiOnly) params.set('noOpiOnly', '1');
      if (allowOpiNo?.trim()) params.set('allowOpiNo', allowOpiNo.trim());
      if (noSiteEntryOnly) params.set('noSiteEntryOnly', '1');
      if (allowSiteEntryNo?.trim()) params.set('allowSiteEntryNo', allowSiteEntryNo.trim());
      if (allowGeneralIdsKey) params.set('allowGeneralIds', allowGeneralIdsKey);
      return params.toString();
    },
    [
      prefs.calendar,
      serverPage,
      serverPageSize,
      debouncedQ,
      selectedPackings,
      customFilters,
      colFilters,
      sortBy,
      sortDir,
      defaultArrivalSortDir,
      noOpiOnly,
      allowOpiNo,
      noSiteEntryOnly,
      allowSiteEntryNo,
      allowGeneralIdsKey,
    ],
  );

  const fetchServerPage = useCallback(
    async (signal?: AbortSignal) => {
      if (!serverMode) return;
      setServerLoading(true);
      setServerError(null);
      try {
        const res = await apiRequest<GeneralPagedResponse>(`/api/general?${buildServerQuery()}`, {
          signal,
        });
        if (signal?.aborted) return;
        const list = Array.isArray(res.items) ? res.items : [];
        const total = Number(res.total || 0);
        setServerItems(list);
        setServerTotal(total);
        onTotalChangeRef.current?.(total);
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : isFa
              ? 'خطا در بارگذاری جدول تجهیزات کلی'
              : 'Failed to load General Equipment rows';
        setServerError(msg);
      } finally {
        if (!signal?.aborted) {
          setServerLoading(false);
        }
      }
    },
    [serverMode, buildServerQuery, isFa],
  );

  useEffect(() => {
    if (!serverMode) return;
    const ctrl = new AbortController();
    void fetchServerPage(ctrl.signal);
    return () => ctrl.abort();
  }, [serverMode, fetchServerPage, refreshSignal]);

  // Client-side fallback mode when `rows` prop is explicitly provided
  const compiledColFilters = useMemo(() => compileColFilters(colFilters), [colFilters]);
  const clientFilteredRows = useMemo(() => {
    if (serverMode) return [];
    const safeRows = rows || [];
    const needle = q.trim().toLowerCase();
    const matched = safeRows.filter((g) => {
      if (selectedPackings.length > 0 && !matchesMultiPacking(g.packingListNo, selectedPackings)) {
        return false;
      }
      if (
        customFilters.length > 0 &&
        !matchesCustomFilters(g as unknown as Record<string, unknown>, customFilters)
      ) {
        return false;
      }
      if (
        compiledColFilters.length > 0 &&
        !matchesCompiledColFilters(
          g as unknown as Record<string, unknown>,
          compiledColFilters,
          prefs.calendar,
        )
      ) {
        return false;
      }
      if (!needle) return true;
      const haystack = [
        g.rowNo,
        g.packingListNo,
        g.packageNo,
        g.packageType || '',
        g.purchasePackageNo || '',
        g.itemDescription,
        g.supplier,
        g.dispatchLocation,
        g.island,
        g.system,
        g.subSystem,
        g.unit,
        g.arrivalDate,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });

    if (sortBy && sortDir) {
      const dir = sortDir === 'asc' ? 1 : -1;
      return [...matched].sort((a, b) => {
        const av = String((a as unknown as Record<string, unknown>)[sortBy] ?? '');
        const bv = String((b as unknown as Record<string, unknown>)[sortBy] ?? '');
        return FA_COLLATOR.compare(av, bv) * dir;
      });
    }
    return defaultArrivalSortDir === 'asc'
      ? sortGeneralEntries([...matched])
      : sortGeneralEntriesByArrivalDesc(matched);
  }, [
    serverMode,
    rows,
    q,
    selectedPackings,
    customFilters,
    compiledColFilters,
    prefs.calendar,
    sortBy,
    sortDir,
    defaultArrivalSortDir,
  ]);

  const clientPagination = useClientPagination(clientFilteredRows, 25);

  const pageRows = serverMode ? serverItems : clientPagination.pageItems;
  const totalCount = serverMode ? serverTotal : clientPagination.total;
  const currentPage = serverMode ? serverPage : clientPagination.page;
  const currentPageSize = serverMode ? serverPageSize : clientPagination.pageSize;
  const totalPages = serverMode
    ? Math.max(1, Math.ceil(serverTotal / Math.max(1, serverPageSize)))
    : clientPagination.totalPages;
  const isLoading = serverMode ? serverLoading : parentLoading;

  const setPageBoth = (nextPage: number) => {
    if (serverMode) setServerPage(nextPage);
    else clientPagination.setPage(nextPage);
  };

  const setPageSizeBoth = (nextSize: number) => {
    if (serverMode) {
      setServerPageSize(nextSize);
      setServerPage(1);
    } else {
      clientPagination.setPageSize(nextSize);
    }
  };

  const allPageSelected = pageRows.length > 0 && pageRows.every((r) => Boolean(selectedMap[r.id]));
  const allFilteredSelected = serverMode
    ? totalCount > 0 &&
      pageRows.length > 0 &&
      pageRows.every((r) => Boolean(selectedMap[r.id])) &&
      Object.keys(selectedMap).length >= totalCount
    : clientFilteredRows.length > 0 && clientFilteredRows.every((r) => Boolean(selectedMap[r.id]));

  const hasActiveFilters = Boolean(
    q.trim() ||
      selectedPackings.length > 0 ||
      customFilters.length > 0 ||
      Object.keys(colFilters).length > 0 ||
      sortBy,
  );

  const clearAllFilters = () => {
    setQ('');
    setDebouncedQ('');
    setSelectedPackings([]);
    setCustomFilters([]);
    setColFilters({});
    setSortBy('');
    setSortDir('');
    setPageBoth(1);
  };

  const handleSortChange = (colKey: string, dir: 'asc' | 'desc' | null) => {
    if (!dir) {
      setSortBy('');
      setSortDir('');
    } else {
      setSortBy(colKey);
      setSortDir(dir);
    }
    setPageBoth(1);
  };

  const handleApplyColFilter = (colKey: string, allowedValues: string[] | undefined) => {
    setColFilters((prev) => {
      const next = { ...prev };
      if (!allowedValues) delete next[colKey];
      else next[colKey] = allowedValues;
      return next;
    });
    setPageBoth(1);
  };

  const handleSelectAllFiltered = async () => {
    if (!serverMode) {
      onToggleBatch(clientFilteredRows, allFilteredSelected);
      return;
    }
    setSelectingAllFiltered(true);
    try {
      const idRes = await apiRequest<GeneralAllIdsResponse>(
        `/api/general?${buildServerQuery({ allIds: true })}`,
      );
      const ids = Array.isArray(idRes.ids) ? idRes.ids : [];
      if (ids.length === 0) return;

      const everyIdSelected = ids.every((id) => Boolean(selectedMap[id]));
      if (everyIdSelected) {
        const toRemove = ids.map((id) => selectedMap[id]).filter(Boolean);
        onToggleBatch(toRemove, true);
        return;
      }

      const missingIds = ids.filter((id) => !selectedMap[id]);
      const hydrated: GeneralEntry[] = [];
      // Hydrate in safe 500-ID chunks with base64 images stripped server-side
      for (let i = 0; i < missingIds.length; i += 500) {
        const chunk = missingIds.slice(i, i + 500);
        const hRes = await hydrateOperationalRefs({ generalIds: chunk });
        if (Array.isArray(hRes.generalEntries)) {
          hydrated.push(...hRes.generalEntries);
        }
      }
      if (hydrated.length > 0) {
        onToggleBatch(hydrated, false);
      }
    } catch (err) {
      if (!isAbortError(err)) {
        notify(
          'error',
          err instanceof Error && err.message
            ? err.message
            : isFa
              ? 'خطا در انتخاب همه ردیف‌های فیلترشده'
              : 'Failed to select all filtered rows',
        );
      }
    } finally {
      setSelectingAllFiltered(false);
    }
  };

  const renderColHeader = (colKey: string, label: string, isNum = false) => (
    <ExcelColumnFilter
      scope="general"
      colKey={colKey}
      label={label}
      calendar={prefs.calendar}
      lang={prefs.language}
      isNum={isNum}
      activeValues={colFilters[colKey]}
      sortDir={sortBy === colKey && sortDir ? sortDir : null}
      refreshSignal={refreshSignal}
      onSortChange={handleSortChange}
      onApplyFilter={handleApplyColFilter}
    />
  );

  return (
    <div className="space-y-3" data-testid={`${testIdPrefix}-container`}>
      {/* Search + Multi-Packing & Custom Filters (General Equipment Grade) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[220px]">
          <SearchInputWithClear
            value={q}
            onChange={(val) => {
              setQ(val);
              setPageBoth(1);
            }}
            placeholder={
              isFa
                ? 'جستجو در پکینگ لیست، شماره نگله، شرح کالا، تامین‌کننده، سیستم، جزیره، بسته خرید...'
                : 'Search packing list, package no., description, supplier, system, island, purchase pkg...'
            }
          />
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearAllFilters}
            className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5"
          >
            <FilterX className="w-3.5 h-3.5" />
            <span>{isFa ? 'پاک‌سازی فیلترها' : 'Reset Filters'}</span>
          </button>
        )}

        {totalCount > 0 && (
          <button
            type="button"
            disabled={selectingAllFiltered || isLoading}
            data-testid={`${testIdPrefix}-select-all-filtered-btn`}
            onClick={() => void handleSelectAllFiltered()}
            className="h-9 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5"
          >
            {allFilteredSelected ? (
              <CheckSquare className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            ) : (
              <Square className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            )}
            <span>
              {selectingAllFiltered
                ? isFa
                  ? 'در حال انتخاب...'
                  : 'Selecting...'
                : allFilteredSelected
                  ? isFa
                    ? `لغو انتخاب همه (${totalCount.toLocaleString('fa-IR')})`
                    : `Deselect All (${totalCount})`
                  : isFa
                    ? `انتخاب همه فیلترشده (${totalCount.toLocaleString('fa-IR')})`
                    : `Select All Filtered (${totalCount})`}
            </span>
          </button>
        )}
      </div>

      <MultiPackingAndFieldFilter
        fields={GENERAL_FILTER_FIELDS}
        selectedPackings={selectedPackings}
        onChangePackings={(next) => {
          setSelectedPackings(next);
          setPageBoth(1);
        }}
        customFilters={customFilters}
        onChangeCustomFilters={(next) => {
          setCustomFilters(next);
          setPageBoth(1);
        }}
        compact
      />

      {/* Eligible General Equipment Table */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
        <StickyTableWrapper>
          <table className="w-full text-xs">
            <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <tr>
                <th className="py-2.5 px-2.5 w-10 text-center">
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-select-page-btn`}
                    aria-label={isFa ? 'انتخاب همه ردیف‌های صفحه' : 'Select all rows on page'}
                    onClick={() => onToggleBatch(pageRows, allPageSelected)}
                    className="inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-primary)]"
                  >
                    {allPageSelected ? (
                      <CheckSquare className="w-4 h-4 text-[var(--accent-primary)]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th className="py-2 px-2.5 text-start whitespace-nowrap">
                  {renderColHeader('packingListNo', t.headers.packingListNo)}
                </th>
                <th className="py-2 px-2.5 text-start whitespace-nowrap">
                  {renderColHeader('packageNo', t.headers.packageNo)}
                </th>
                <th className="py-2 px-2.5 text-start whitespace-nowrap">
                  {renderColHeader('itemDescription', t.headers.itemDescription)}
                </th>
                {showPackageType && (
                  <th className="py-2 px-2.5 text-start whitespace-nowrap">
                    {renderColHeader('packageType', t.headers.packageType)}
                  </th>
                )}
                <th className="py-2 px-2.5 text-start whitespace-nowrap">
                  {renderColHeader('supplier', t.headers.supplier)}
                </th>
                {showPurchasePackageNo && (
                  <th className="py-2 px-2.5 text-start whitespace-nowrap">
                    {renderColHeader('purchasePackageNo', t.headers.purchasePackageNo)}
                  </th>
                )}
                {showIsland && (
                  <th className="py-2 px-2.5 text-start whitespace-nowrap">
                    {renderColHeader('island', t.headers.island)}
                  </th>
                )}
                <th className="py-2 px-2.5 text-start whitespace-nowrap">
                  {renderColHeader('system', t.headers.system)}
                </th>
                <th className="py-2 px-2.5 text-start whitespace-nowrap">
                  {renderColHeader('unit', t.headers.unit)}
                </th>
                <th className="py-2 px-2.5 text-start whitespace-nowrap">
                  {renderColHeader('arrivalDate', t.headers.arrivalDate)}
                </th>
                {showSiteEntryStatus && (
                  <th className="py-2 px-2.5 text-start whitespace-nowrap">
                    {renderColHeader('mapnaEntryMinutesNo', t.headers.mapnaEntryMinutesNo)}
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {serverError ? (
                <tr>
                  <td colSpan={totalColSpan} className="py-8 px-4">
                    <div
                      data-testid={`${testIdPrefix}-error-card`}
                      className="max-w-md mx-auto rounded-xl border border-rose-500/35 bg-rose-500/8 p-4 text-center space-y-2.5"
                    >
                      <AlertTriangle className="w-6 h-6 mx-auto text-rose-500" />
                      <div className="text-xs font-bold text-rose-700 dark:text-rose-300">
                        {isFa ? 'خطا در دریافت فهرست تجهیزات کلی' : 'Could not load General Equipment list'}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">{serverError}</p>
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-retry-btn`}
                        onClick={() => void fetchServerPage()}
                        className="h-8 px-3.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{isFa ? 'تلاش مجدد' : 'Retry'}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : isLoading ? (
                <tr>
                  <td colSpan={totalColSpan} className="py-8 text-center text-[var(--text-muted)]">
                    {t.controls.loading}
                  </td>
                </tr>
              ) : pageRows.length === 0 ? (
                <tr>
                  <td colSpan={totalColSpan} className="py-10 text-center text-[var(--text-muted)]">
                    {!hasActiveFilters
                      ? emptyMessage ||
                        (isFa
                          ? 'هیچ ردیف فاقد «شماره دعوتنامه OPI» در جدول ثبت کلی تجهیزات وجود ندارد.'
                          : 'No General Equipment rows without an OPI Invitation No. are available.')
                      : t.controls.noData}
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => {
                  const isSelected = Boolean(selectedMap[row.id]);
                  return (
                    <tr
                      key={row.id}
                      data-testid={`${testIdPrefix}-row-${row.id}`}
                      onClick={() => onToggleRow(row)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[var(--accent-soft)]/55 hover:bg-[var(--accent-soft)]/75'
                          : 'hover:bg-[var(--bg-subtle)]/45'
                      }`}
                    >
                      <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          data-testid={`${testIdPrefix}-check-${row.id}`}
                          aria-label={`${row.packingListNo || ''} ${row.packageNo || ''}`.trim() || row.id}
                          checked={isSelected}
                          onChange={() => onToggleRow(row)}
                          className="w-4 h-4 accent-[var(--accent-primary)] cursor-pointer"
                        />
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap" dir="ltr">
                        {row.packingListNo || '—'}
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap" dir="ltr">
                        {row.packageNo || '—'}
                      </td>
                      <td
                        className="py-2 px-2.5 max-w-[260px] truncate bidi-plaintext font-medium text-[var(--text-primary)]"
                        title={row.itemDescription}
                      >
                        {row.itemDescription || '—'}
                      </td>
                      {showPackageType && (
                        <td className="py-2 px-2.5 whitespace-nowrap bidi-plaintext">
                          {row.packageType || '—'}
                        </td>
                      )}
                      <td className="py-2 px-2.5 whitespace-nowrap bidi-plaintext">
                        {row.supplier || '—'}
                      </td>
                      {showPurchasePackageNo && (
                        <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap" dir="ltr">
                          {row.purchasePackageNo || '—'}
                        </td>
                      )}
                      {showIsland && (
                        <td className="py-2 px-2.5 whitespace-nowrap bidi-plaintext">
                          {row.island || '—'}
                        </td>
                      )}
                      <td className="py-2 px-2.5 whitespace-nowrap bidi-plaintext">
                        {row.system || '—'}
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap bidi-plaintext">
                        {row.unit || '—'}
                      </td>
                      <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap" dir="ltr">
                        {row.arrivalDate ? formatDate(row.arrivalDate) : '—'}
                      </td>
                      {showSiteEntryStatus && (
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          {(row.mapnaEntryMinutesNo || '').trim() ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold tabular-nums">
                              {row.mapnaEntryMinutesNo}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-[10px] font-medium">
                              {isFa ? 'فاقد صورتجلسه' : 'Missing'}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </StickyTableWrapper>

        <TablePaginationBar
          page={currentPage}
          totalPages={totalPages}
          total={totalCount}
          pageSize={currentPageSize}
          onPageChange={setPageBoth}
          onPageSizeChange={setPageSizeBoth}
          lang={prefs.language}
        />
      </div>
    </div>
  );
};
