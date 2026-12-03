import React from 'react';
import { Calculator, Printer, X } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatDisplayNumber } from '../shared/jalali.ts';
import type { SelectionFormulaSummary } from '../shared/types.ts';

interface SelectionSummaryBarProps {
  scope: 'general' | 'detailed' | 'transit';
  selectedCount: number;
  summary: SelectionFormulaSummary;
  isFilteredFallback: boolean;
  onClearSelection: () => void;
  onPrintSelected?: () => void;
}

function fmtNum(n: number, lang: 'fa' | 'en'): string {
  return formatDisplayNumber(n, lang, { maximumFractionDigits: 3 });
}

const SelectionSummaryBarInner: React.FC<SelectionSummaryBarProps> = ({
  scope,
  selectedCount,
  summary,
  isFilteredFallback,
  onClearSelection,
  onPrintSelected,
}) => {
  const { prefs, t } = useApp();
  const isFa = prefs.language === 'fa';

  const metrics: {
    label: string;
    value: number;
    unit?: string;
    detail?: string;
    highlight?: 'danger' | 'warning' | 'accent';
  }[] = [];

  if (scope === 'general') {
    metrics.push({
      label: t.headers.grossWeight,
      value: summary.grossWeightSum,
      unit: isFa ? 'کیلوگرم' : 'kg',
    });
    metrics.push({
      label: t.headers.netWeight,
      value: summary.netWeightSum,
      unit: isFa ? 'کیلوگرم' : 'kg',
    });
    if (summary.freightCostSum) {
      metrics.push({
        label: t.headers.freightCost,
        value: summary.freightCostSum,
        unit: isFa ? 'ریال' : 'IRR',
        highlight: 'accent',
      });
    }
  } else if (scope === 'detailed') {
    metrics.push({
      label: isFa ? 'دارای وضعیت MER باز' : 'Open MER Items',
      value: summary.openMerCount ?? 0,
      highlight: (summary.openMerCount ?? 0) > 0 ? 'warning' : undefined,
    });
    metrics.push({
      label: isFa ? 'دارای وضعیت REP باز' : 'Open REP Items',
      value: summary.openRepCount ?? 0,
      highlight: (summary.openRepCount ?? 0) > 0 ? 'warning' : undefined,
    });
    metrics.push({
      label: isFa ? 'دارای کسری' : 'Shortage Items',
      value: summary.shortageOrDamagedCount ?? 0,
      highlight: (summary.shortageOrDamagedCount ?? 0) > 0 ? 'danger' : undefined,
    });
    if (summary.damagedQtySum) {
      metrics.push({ label: t.headers.damagedQty, value: summary.damagedQtySum, highlight: 'danger' });
    }
    metrics.push({
      label: t.headers.packingQty,
      value: summary.uniquePackingsCount ?? 0,
      unit: isFa ? 'پکینگ' : 'packings',
    });
  } else {
    const arrivedPackings =
      summary.transitMetrics?.arrived.uniquePackingsCount ??
      summary.transitArrivedPackingsCount ??
      0;
    const arrivedRows =
      summary.transitMetrics?.arrived.rowCount ??
      summary.transitArrivedRowsCount ??
      arrivedPackings;
    const arrivedMissing =
      summary.transitMetrics?.arrived.missingPackingNoCount ??
      summary.transitArrivedMissingPackingNoCount ??
      0;

    const shippingPackings =
      summary.transitMetrics?.shipping.uniquePackingsCount ??
      summary.transitShippingPackingsCount ??
      0;
    const shippingRows =
      summary.transitMetrics?.shipping.rowCount ??
      summary.transitShippingRowsCount ??
      shippingPackings;

    const inspectionPackings =
      summary.transitMetrics?.inspection.uniquePackingsCount ??
      summary.transitInspectionPackingsCount ??
      0;
    const inspectionRows =
      summary.transitMetrics?.inspection.rowCount ??
      summary.transitInspectionRowsCount ??
      inspectionPackings;

    metrics.push({
      label: isFa ? 'پکینگ‌های یکتای رسیده' : 'Arrived Unique Packings',
      value: arrivedPackings,
      detail:
        arrivedRows > 0 || arrivedMissing > 0
          ? isFa
            ? `(${fmtNum(arrivedRows, prefs.language)} ردیف رسیده${
                arrivedMissing > 0
                  ? ` · ${fmtNum(arrivedMissing, prefs.language)} بدون شماره پکینگ`
                  : ''
              })`
            : `(${fmtNum(arrivedRows, prefs.language)} arrived rows${
                arrivedMissing > 0
                  ? ` · ${fmtNum(arrivedMissing, prefs.language)} w/o packing no.`
                  : ''
              })`
          : undefined,
      highlight: arrivedPackings > 0 || arrivedRows > 0 ? 'accent' : undefined,
    });
    metrics.push({
      label: isFa ? 'پکینگ‌های در دست ارسال' : 'In-Transit Unique Packings',
      value: shippingPackings,
      detail:
        shippingRows !== shippingPackings && shippingRows > 0
          ? isFa
            ? `(${fmtNum(shippingRows, prefs.language)} ردیف)`
            : `(${fmtNum(shippingRows, prefs.language)} rows)`
          : undefined,
      highlight: shippingPackings > 0 || shippingRows > 0 ? 'warning' : undefined,
    });
    metrics.push({
      label: isFa ? 'پکینگ‌های در دست بازرسی' : 'Under Inspection Packings',
      value: inspectionPackings,
      detail:
        inspectionRows !== inspectionPackings && inspectionRows > 0
          ? isFa
            ? `(${fmtNum(inspectionRows, prefs.language)} ردیف)`
            : `(${fmtNum(inspectionRows, prefs.language)} rows)`
          : undefined,
    });
    if (summary.transitAmountSum) {
      metrics.push({ label: t.headers.amount, value: summary.transitAmountSum, highlight: 'accent' });
    }
  }

  const packingsByIsland = scope === 'general' ? summary.packingsByIsland || [] : [];

  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)] px-4.5 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--accent-primary)]">
            <Calculator className="w-4 h-4 shrink-0" />
            <span className="tabular-nums">
              {isFilteredFallback
                ? isFa
                  ? `خروجی فرمول کل نتایج فیلتر (${fmtNum(summary.count, prefs.language)} ردیف)`
                  : `Filtered Totals (${fmtNum(summary.count, prefs.language)} rows)`
                : isFa
                  ? `خروجی فرمول ردیف‌های منتخب (${fmtNum(selectedCount, prefs.language)} ردیف)`
                  : `Selected Rows Formula Output (${fmtNum(selectedCount, prefs.language)} rows)`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {metrics.map((m) => (
              <div key={m.label} className="flex flex-wrap items-baseline gap-1.5 text-xs">
                <span className="text-[var(--text-muted)]">{m.label}:</span>
                <span
                  className={`font-bold tabular-nums ${
                    m.highlight === 'danger'
                      ? 'text-[var(--status-danger)]'
                      : m.highlight === 'warning'
                        ? 'text-[var(--status-warning)]'
                        : m.highlight === 'accent'
                          ? 'text-[var(--accent-primary)]'
                          : 'text-[var(--text-primary)]'
                  }`}
                >
                  {fmtNum(m.value, prefs.language)}
                  {m.unit ? ` ${m.unit}` : ''}
                </span>
                {m.detail && (
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {m.detail}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isFilteredFallback && (
            <button
              type="button"
              onClick={onClearSelection}
              className="h-8 px-3 rounded-xl border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t.controls.clearSelection}</span>
            </button>
          )}
          {onPrintSelected && (
            <button
              type="button"
              onClick={onPrintSelected}
              className="h-8 px-3.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shadow-[0_1px_2px_rgba(13,122,114,0.22)] transition-all"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t.controls.printReport}</span>
            </button>
          )}
        </div>
      </div>

      {/* General: Packings Count by Island */}
      {packingsByIsland.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-subtle)]/70 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="font-semibold text-[var(--text-secondary)]">
            {isFa ? 'تعداد پکینگ‌های واردشده به تفکیک جزیره:' : 'Entered Packings by Island:'}
          </span>
          {packingsByIsland.map((entry) => (
            <span
              key={entry.island}
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)]"
            >
              <span className="font-medium">{entry.island}:</span>
              <span className="font-bold text-[var(--accent-primary)] tabular-nums">
                {fmtNum(entry.packingCount, prefs.language)} {isFa ? 'پکینگ' : 'packings'}
              </span>
            </span>
          ))}
        </div>
      )}

    </div>
  );
};

export const SelectionSummaryBar = React.memo(SelectionSummaryBarInner);
