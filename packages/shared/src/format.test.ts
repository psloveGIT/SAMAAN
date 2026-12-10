import { describe, expect, it } from 'vitest';
import { formatFraction, formatNumber, formatPercent, formatRange } from './format.js';

describe('format helpers', () => {
  it('formats numbers cleanly without float rounding artifacts', () => {
    expect(formatNumber('1250000.5', { digits: 'fa', separator: '٬', scale: 2 })).toBe(
      '۱٬۲۵۰٬۰۰۰٫۵۰',
    );
    expect(formatNumber('1250000.5', { digits: 'latin', separator: ',', scale: 2 })).toBe(
      '1,250,000.50',
    );
  });

  it('formats fractions, percentages, and ranges safely for RTL and LTR', () => {
    expect(formatFraction(3, 5, 'fa')).toBe('۳ از ۵');
    expect(formatFraction(3, 5, 'en')).toBe('3 of 5');

    expect(formatPercent(73, 'fa')).toBe('\u2066۷۳٪\u2069');
    expect(formatPercent(73, 'en')).toBe('\u206673%\u2069');

    expect(formatRange(11, 17, 'fa')).toBe('\u2066۱۱ – ۱۷\u2069');
    expect(formatRange(11, 17, 'en')).toBe('\u206611 – 17\u2069');
  });
});
