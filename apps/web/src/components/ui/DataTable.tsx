import { toExcelSafeTsv } from '@samaan/shared';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Copy, Inbox } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton } from './AppButton';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  exportValue?: (row: T) => string;
  align?: 'start' | 'center' | 'end';
  sensitive?: boolean;
  frozen?: boolean;
  frozenEnd?: boolean;
  widthPx?: number;
  widthClass?: string;
}

export interface DataTableProps<T> {
  rows: readonly T[];
  getRowId: (row: T) => string;
  columns: readonly DataTableColumn<T>[];
  title?: string;
  subtitle?: string;
  heightClass?: string;
  headerActions?: ReactNode;
  emptyMessage?: string;
  compactCells?: boolean;
  totalCount?: number;
}

const DENSITY_ROW_HEIGHT = {
  compact: 36,
  standard: 48,
  touch: 60,
} as const;

export function DataTable<T>({
  rows,
  getRowId,
  columns,
  title,
  subtitle,
  heightClass = 'max-h-[440px]',
  headerActions,
  emptyMessage,
  compactCells = false,
  totalCount,
}: DataTableProps<T>) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num } = useFormat();
  const scrollParentRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [copied, setCopied] = useState(false);
  const [hasTrailingOverflow, setHasTrailingOverflow] = useState(false);

  const rowHeight = DENSITY_ROW_HEIGHT[prefs.density];
  const useVirtual = rows.length > 30;
  const virtualizer = useVirtualizer({
    count: useVirtual ? rows.length : 0,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: () => rowHeight,
    overscan: 8,
  });

  useEffect(() => {
    if (useVirtual && rowHeight > 0) {
      virtualizer.measure();
    }
  }, [rowHeight, useVirtual, virtualizer]);

  const totalMinWidth = columns.reduce((acc, col) => acc + (col.widthPx ?? 130), 0);

  const virtualItems = useVirtual ? virtualizer.getVirtualItems() : [];
  const paddingTop = useVirtual && virtualItems.length > 0 ? (virtualItems[0]?.start ?? 0) : 0;
  const lastItem = virtualItems[virtualItems.length - 1];
  const paddingBottom =
    useVirtual && virtualItems.length > 0 && lastItem
      ? virtualizer.getTotalSize() - lastItem.end
      : 0;

  const containerHeightClass = useVirtual
    ? heightClass.startsWith('max-h-')
      ? heightClass.replace(/^max-h-/, 'h-')
      : heightClass
    : heightClass.startsWith('h-[')
      ? heightClass.replace(/^h-\[/, 'max-h-[')
      : heightClass;

  useEffect(() => {
    if (rows.length === 0) {
      setHasTrailingOverflow(false);
      return undefined;
    }
    const el = scrollParentRef.current;
    if (!el) return undefined;

    const updateOverflow = () => {
      const maxScroll = Math.max(el.scrollWidth, totalMinWidth) - el.clientWidth;
      if (maxScroll <= 2) {
        setHasTrailingOverflow(false);
        return;
      }
      // In LTR scrollLeft goes 0 -> +maxScroll; in Chromium RTL scrollLeft goes 0 -> -maxScroll
      const remaining = maxScroll - Math.abs(el.scrollLeft);
      setHasTrailingOverflow(remaining > 4);
    };

    updateOverflow();
    el.addEventListener('scroll', updateOverflow, { passive: true });
    window.addEventListener('resize', updateOverflow, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateOverflow) : null;
    ro?.observe(el);
    if (tableRef.current) ro?.observe(tableRef.current);
    return () => {
      el.removeEventListener('scroll', updateOverflow);
      window.removeEventListener('resize', updateOverflow);
      ro?.disconnect();
    };
  }, [rows.length, totalMinWidth]);

  const handleCopyExcel = async () => {
    const headerRow = columns.map((col) => col.header);
    const dataRows = rows.map((row) =>
      columns.map((col) => (col.exportValue ? col.exportValue(row) : '')),
    );
    const tsv = toExcelSafeTsv([headerRow, ...dataRows]);
    try {
      await navigator.clipboard.writeText(tsv);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-secure contexts
    }
  };

  const isRtl = prefs.language === 'fa';
  const hasFrozenEnd = columns.some((c) => c.frozenEnd);
  const cellPadX = compactCells ? 'px-2.5' : 'px-3.5';
  const getAlignClass = (align?: 'start' | 'center' | 'end') => {
    if (align === 'center') return 'text-center';
    if (align === 'end') return isRtl ? 'text-left' : 'text-right';
    return isRtl ? 'text-right' : 'text-left';
  };

  const gridCellClass = prefs.tableGridlines ? 'samaan-gridline-cell' : '';
  const gridRowClass = prefs.tableGridlines ? 'samaan-gridline-row' : 'border-b border-line/45';

  return (
    <section
      data-testid="data-table-section"
      data-density={prefs.density}
      className="glass halo-top overflow-hidden rounded-2xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          {title ? <h3 className="text-base font-bold text-fg">{title}</h3> : null}
          {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="table-rows-pill"
            className="inline-flex items-center gap-1 px-1 text-xs font-medium tabular-nums text-muted"
          >
            <span>{`${t('common.rowsCount')}:`}</span>
            <strong className="font-semibold text-fg">
              {totalCount !== undefined && totalCount > rows.length
                ? `${num(rows.length)} ${t('common.of')} ${num(totalCount)}`
                : num(totalCount ?? rows.length)}
            </strong>
          </span>
          {prefs.excelSafeCopy ? (
            <AppButton
              variant="secondary"
              size="sm"
              disabled={rows.length === 0}
              onClick={() => void handleCopyExcel()}
              icon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              {copied ? t('common.copied') : t('common.copyExcel')}
            </AppButton>
          ) : null}
          {headerActions}
        </div>
      </div>

      <div className="relative">
        {rows.length === 0 ? (
          <div
            data-testid="data-table-empty"
            className="flex min-h-[168px] flex-col items-center justify-center gap-3 px-6 py-8 text-center"
          >
            <span className="surface-inset flex h-12 w-12 items-center justify-center rounded-2xl text-muted">
              <Inbox className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="max-w-md text-sm font-medium leading-relaxed text-muted">
              {emptyMessage ?? t('common.emptyList')}
            </p>
          </div>
        ) : (
          <div
            ref={scrollParentRef}
            style={useVirtual ? { scrollbarGutter: 'stable' } : undefined}
            className={`samaan-scroll-contain ${containerHeightClass} overflow-auto ${useVirtual ? 'pb-3.5 pe-2' : 'pb-1'}`}
          >
            <table
              ref={tableRef}
              style={{ minWidth: `${totalMinWidth}px` }}
              className="w-full table-fixed border-separate border-spacing-0 text-sm"
            >
              <colgroup>
                {columns.map((col) => (
                  <col key={col.key} style={{ width: `${col.widthPx ?? 130}px` }} />
                ))}
              </colgroup>

              <thead className="table-header-opaque sticky top-0 z-30 shadow-[0_2px_6px_-2px_rgb(var(--shadow-rgb)/0.16)]">
                <tr>
                  {columns.map((col) => {
                    const alignClass = getAlignClass(col.align);
                    const frozenClass = col.frozen
                      ? 'table-sticky-shadow md:sticky md:start-0 md:z-40 md:border-e md:border-line'
                      : col.frozenEnd
                        ? `md:sticky md:end-0 md:z-40 ${
                            hasTrailingOverflow
                              ? 'table-sticky-shadow-end md:border-s md:border-line'
                              : ''
                          }`
                        : '';
                    return (
                      <th
                        key={col.key}
                        scope="col"
                        data-frozen={col.frozen ? 'true' : undefined}
                        data-frozen-end={col.frozenEnd ? 'true' : undefined}
                        className={`table-header-opaque sticky top-0 z-30 whitespace-nowrap border-b-2 border-line ${cellPadX} py-2.5 text-xs font-bold text-muted ${alignClass} ${frozenClass} ${gridCellClass} ${col.widthClass ?? ''}`.trim()}
                      >
                        {col.header}
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="relative z-0">
                {paddingTop > 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length}
                      style={{ height: `${paddingTop}px`, padding: 0 }}
                    />
                  </tr>
                ) : null}

                {(useVirtual ? virtualItems.map((v) => v.index) : rows.map((_, i) => i)).map(
                  (rowIndex) => {
                    const row = rows[rowIndex];
                    if (!row) return null;
                    const isZebra = prefs.zebra && rowIndex % 2 === 1;
                    return (
                      <tr
                        key={getRowId(row)}
                        style={
                          useVirtual
                            ? { height: `${rowHeight}px` }
                            : { minHeight: `${rowHeight}px` }
                        }
                        className={`samaan-row-hover transition-colors duration-150 ease-out ${isZebra ? 'samaan-zebra-row' : ''}`}
                      >
                        {columns.map((col) => {
                          const alignClass = getAlignClass(col.align);
                          const frozenClass = col.frozen
                            ? `${isZebra ? 'table-sticky-cell-zebra' : 'table-sticky-cell'} table-sticky-shadow md:sticky md:start-0 md:z-20 md:border-e md:border-line`
                            : col.frozenEnd
                              ? `${isZebra ? 'table-sticky-cell-zebra' : 'table-sticky-cell'} md:sticky md:end-0 md:z-20 ${
                                  hasTrailingOverflow
                                    ? 'table-sticky-shadow-end md:border-s md:border-line'
                                    : ''
                                }`
                              : '';
                          return (
                            <td
                              key={col.key}
                              data-frozen={col.frozen ? 'true' : undefined}
                              data-frozen-end={col.frozenEnd ? 'true' : undefined}
                              className={`overflow-hidden ${cellPadX} py-[var(--density-cell-py)] align-middle text-fg ${alignClass} ${frozenClass} ${gridCellClass} ${gridRowClass}`.trim()}
                            >
                              {col.sensitive ? (
                                <div data-sensitive="true" className="privacy-sensitive min-w-0">
                                  {col.cell(row)}
                                </div>
                              ) : (
                                col.cell(row)
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  },
                )}

                {paddingBottom > 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length}
                      style={{ height: `${paddingBottom}px`, padding: 0 }}
                    />
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && hasTrailingOverflow ? (
          <div
            aria-hidden="true"
            className={`table-scroll-fade-trail pointer-events-none absolute inset-y-0 end-2 z-20 w-7 ${hasFrozenEnd ? 'md:hidden' : ''}`.trim()}
          />
        ) : null}
      </div>
    </section>
  );
}
