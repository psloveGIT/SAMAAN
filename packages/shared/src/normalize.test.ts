import { describe, expect, it } from 'vitest';
import {
  matchesSearch,
  normalizeCode,
  normalizeLetters,
  normalizeText,
  searchKey,
  stripBidiControls,
  toLatinDigits,
  toPersianDigits,
} from './normalize.js';

describe('normalize helpers', () => {
  it('converts Persian and Arabic-Indic digits from index 0', () => {
    expect(toLatinDigits('۰۹۱۲۳۴۵۶۷۸۹')).toBe('09123456789');
    expect(toLatinDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(toPersianDigits('1405/09/17')).toBe('۱۴۰۵/۰۹/۱۷');
  });

  it('normalizes Arabic kaf and yeh to Persian', () => {
    expect(normalizeLetters('كيك على')).toBe('کیک علی');
    expect(normalizeText('  شير   فلكه  ')).toBe('شیر فلکه');
  });

  it('normalizes technical codes consistently', () => {
    expect(normalizeCode('  miv-۰۳۴۲-nk  ')).toBe('MIV-0342-NK');
    expect(stripBidiControls('\u2066MIV-01\u2069')).toBe('MIV-01');
  });

  it('supports ZWNJ-insensitive Persian search', () => {
    expect(searchKey('می‌روم')).toBe(searchKey('میروم'));
    expect(matchesSearch('درخواست می‌رود به انبار', 'میرود')).toBe(true);
    expect(matchesSearch('تأمین‌کننده نمونه', 'تأمینکننده')).toBe(true);
  });
});
