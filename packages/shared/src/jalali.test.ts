import { describe, expect, it } from 'vitest';
import {
  formatJalali,
  isoToGregorianDisplay,
  isoToJalali,
  isWithinDailyWindow,
  jalaliToIso,
  parseJalaliInput,
  tehranTimeHHmm,
  tehranToday,
} from './jalali.js';

describe('jalali and Tehran time helpers', () => {
  it('converts verified Gregorian ↔ Jalali anchor dates accurately', () => {
    expect(isoToJalali('2024-03-20')).toEqual({ jy: 1403, jm: 1, jd: 1 });
    expect(jalaliToIso(1403, 1, 1)).toBe('2024-03-20');

    expect(isoToJalali('2000-01-01')).toEqual({ jy: 1378, jm: 10, jd: 11 });
    expect(jalaliToIso(1378, 10, 11)).toBe('2000-01-01');

    expect(isoToJalali('2026-12-08')).toEqual({ jy: 1405, jm: 9, jd: 17 });
    expect(jalaliToIso(1405, 9, 17)).toBe('2026-12-08');
  });

  it('formats numeric and long Jalali dates in Persian and English', () => {
    expect(formatJalali('2026-12-08')).toBe('۱۴۰۵/۰۹/۱۷');
    expect(formatJalali('2026-12-08', { style: 'long', lang: 'fa' })).toBe('۱۷ آذر ۱۴۰۵');
    expect(formatJalali('2026-12-08', { style: 'long', lang: 'en' })).toBe('17 Azar 1405');
    expect(isoToGregorianDisplay('2026-12-08')).toBe('2026/12/08');
  });

  it('parses legacy 2-digit Jalali years and rejects impossible dates', () => {
    const r1 = parseJalaliInput('03.10.15');
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.jalali).toEqual({ jy: 1403, jm: 10, jd: 15 });
    }

    const r2 = parseJalaliInput('04.03.22.');
    expect(r2.ok).toBe(true);

    const r3 = parseJalaliInput('99.08.06');
    expect(r3.ok).toBe(true);
    if (r3.ok) {
      expect(r3.jalali.jy).toBe(1399);
    }

    const invalid = parseJalaliInput('03.21.21');
    expect(invalid).toEqual({ ok: false, error: 'invalid_date' });
  });

  it('handles Tehran timezone date rollover and overnight schedule windows', () => {
    // 21:00 UTC on Dec 8 is 00:30 (+03:30) Dec 9 in Tehran
    const utcEvening = new Date('2026-12-08T21:00:00Z');
    expect(tehranToday(utcEvening)).toBe('2026-12-09');
    expect(tehranTimeHHmm(utcEvening)).toBe('00:30');

    expect(isWithinDailyWindow('23:00', '18:00', '07:00')).toBe(true);
    expect(isWithinDailyWindow('06:59', '18:00', '07:00')).toBe(true);
    expect(isWithinDailyWindow('12:00', '18:00', '07:00')).toBe(false);
    expect(isWithinDailyWindow('10:00', '08:00', '16:00')).toBe(true);
  });
});
