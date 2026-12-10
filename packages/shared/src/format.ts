import { type DecimalInput, dec } from './decimal.js';
import { toPersianDigits } from './normalize.js';

export interface FormatNumberOptions {
  digits?: 'fa' | 'latin';
  separator?: '٬' | ',' | 'none';
  scale?: number;
}

/**
 * Formats an exact decimal string/number using string-based grouping (never JS floats).
 */
export function formatNumber(value: DecimalInput, options: FormatNumberOptions = {}): string {
  const digits = options.digits ?? 'fa';
  const separator = options.separator ?? (digits === 'fa' ? '٬' : ',');
  const raw =
    options.scale !== undefined ? dec(value).toFixed(options.scale) : dec(value).toFixed();

  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [intPart = '0', fracPart] = unsigned.split('.');

  const groupedInt =
    separator === 'none' ? intPart : intPart.replace(/\B(?=(\d{3})+(?!\d))/g, separator);

  const decimalPoint = digits === 'fa' ? '٫' : '.';
  const combined = fracPart !== undefined ? `${groupedInt}${decimalPoint}${fracPart}` : groupedInt;
  const localized = digits === 'fa' ? toPersianDigits(combined) : combined;
  return negative ? `−${localized}` : localized;
}

/**
 * Formats a percentage safely for RTL/LTR without flipping `%` / `٪`.
 */
export function formatPercent(
  value: DecimalInput,
  lang: 'fa' | 'en' = 'fa',
  digits?: 'fa' | 'latin',
): string {
  const resolvedDigits = digits ?? (lang === 'fa' ? 'fa' : 'latin');
  const numStr = formatNumber(value, { digits: resolvedDigits, separator: 'none' });
  if (lang === 'fa') {
    return `\u2066${numStr}٪\u2069`;
  }
  return `\u2066${numStr}%\u2069`;
}

/**
 * Formats progress fractions unambiguously (`۳ از ۵` / `3 of 5`), never `۵ / ۳`.
 */
export function formatFraction(
  part: DecimalInput,
  total: DecimalInput,
  lang: 'fa' | 'en' = 'fa',
  digits?: 'fa' | 'latin',
): string {
  const resolvedDigits = digits ?? (lang === 'fa' ? 'fa' : 'latin');
  const partStr = formatNumber(part, { digits: resolvedDigits, separator: 'none' });
  const totalStr = formatNumber(total, { digits: resolvedDigits, separator: 'none' });
  return lang === 'fa' ? `${partStr} از ${totalStr}` : `${partStr} of ${totalStr}`;
}

/**
 * Formats numeric ranges isolated from BiDi reversal (`⁦11 – 17⁩`).
 */
export function formatRange(
  start: DecimalInput,
  end: DecimalInput,
  lang: 'fa' | 'en' = 'fa',
  digits?: 'fa' | 'latin',
): string {
  const resolvedDigits = digits ?? (lang === 'fa' ? 'fa' : 'latin');
  const s = formatNumber(start, { digits: resolvedDigits, separator: 'none' });
  const e = formatNumber(end, { digits: resolvedDigits, separator: 'none' });
  return `\u2066${s} – ${e}\u2069`;
}
