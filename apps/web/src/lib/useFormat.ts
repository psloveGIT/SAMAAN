import {
  type DecimalInput,
  dec,
  formatFraction,
  formatJalali,
  formatNumber,
  formatPercent,
  formatRange,
  isoToGregorianDisplay,
  toPersianDigits,
} from '@samaan/shared';
import { useCallback } from 'react';
import { usePreferences } from '../preferences/PreferencesProvider';

export function useFormat() {
  const { prefs } = usePreferences();
  const isEn = prefs.language === 'en';
  const effectiveDigits: 'fa' | 'latin' = isEn ? 'latin' : prefs.digits;
  const effectiveSeparator: '٬' | ',' | 'none' =
    prefs.thousandsSeparator === 'none' ? 'none' : isEn ? ',' : prefs.thousandsSeparator;

  const num = useCallback(
    (value: DecimalInput, scale?: number) =>
      formatNumber(value, {
        digits: effectiveDigits,
        separator: effectiveSeparator,
        scale,
      }),
    [effectiveDigits, effectiveSeparator],
  );

  /**
   * Formats quantities cleanly without forced `.000` trailing decimals
   * (minimumFractionDigits: 0, maximumFractionDigits: maxDecimals).
   */
  const qty = useCallback(
    (value: DecimalInput, maxDecimals = 3) => {
      const trimmed = dec(value).toDecimalPlaces(maxDecimals).toFixed();
      return formatNumber(trimmed, {
        digits: effectiveDigits,
        separator: effectiveSeparator,
      });
    },
    [effectiveDigits, effectiveSeparator],
  );

  const date = useCallback(
    (iso: string) => {
      const jalaliText = formatJalali(iso, {
        digits: effectiveDigits,
        style: prefs.dateFormat,
        lang: prefs.language,
      });
      const gregorian = isoToGregorianDisplay(iso);
      const gregorianLocalized = effectiveDigits === 'fa' ? toPersianDigits(gregorian) : gregorian;
      return {
        text: prefs.dualDate ? `${jalaliText} (${gregorianLocalized})` : jalaliText,
        jalali: jalaliText,
        gregorian,
        gregorianLocalized,
      };
    },
    [effectiveDigits, prefs.dateFormat, prefs.dualDate, prefs.language],
  );

  const pct = useCallback(
    (value: DecimalInput) => formatPercent(value, prefs.language, effectiveDigits),
    [prefs.language, effectiveDigits],
  );

  const frac = useCallback(
    (part: DecimalInput, total: DecimalInput) =>
      formatFraction(part, total, prefs.language, effectiveDigits),
    [prefs.language, effectiveDigits],
  );

  const range = useCallback(
    (start: DecimalInput, end: DecimalInput) =>
      formatRange(start, end, prefs.language, effectiveDigits),
    [prefs.language, effectiveDigits],
  );

  return { num, qty, date, pct, frac, range, effectiveDigits };
}
