import { describe, expect, it } from 'vitest';
import {
  formatIranPlate,
  iranMobileSchema,
  isDisposableEmail,
  isTrustedEmail,
  normalizeIranMobile,
  parseIranPlate,
} from './validators.js';

describe('validators', () => {
  it('normalizes Iranian mobile numbers from Persian digits and international prefixes', () => {
    expect(normalizeIranMobile('۰۹۱۲ ۳۴۵ ۶۷۸۹')).toBe('09123456789');
    expect(normalizeIranMobile('+98-912-345-6789')).toBe('09123456789');
    expect(normalizeIranMobile('00989123456789')).toBe('09123456789');
    expect(normalizeIranMobile('9123456789')).toBe('09123456789');
    expect(normalizeIranMobile('08123456789')).toBeNull();
    expect(iranMobileSchema.parse('۰۹۱۲-۳۴۵-۶۷۸۹')).toBe('09123456789');
  });

  it('parses and formats Iranian license plates', () => {
    const parsed = parseIranPlate('۶۲ ع ۳۴۵ ایران ۶۲');
    expect(parsed).toEqual({ two: '62', letter: 'ع', three: '345', region: '62' });
    if (parsed) {
      expect(formatIranPlate(parsed)).toBe('62 ع 345 - ایران 62');
    }
    expect(parseIranPlate('ABC-123')).toBeNull();
  });

  it('strictly verifies trusted MAPNA domains and blocks spoofed/disposable domains', () => {
    expect(isTrustedEmail('engineer@mapnagroup.com')).toBe(true);
    expect(isTrustedEmail('Engineer@MAPNAGROUP.COM')).toBe(true);
    expect(isTrustedEmail('x@evil-mapnagroup.com')).toBe(false);
    expect(isTrustedEmail('x@mapnagroup.com.evil.io')).toBe(false);

    expect(isDisposableEmail('temp@mailinator.com')).toBe(true);
    expect(isDisposableEmail('temp@sub.yopmail.com')).toBe(true);
    expect(isDisposableEmail('user@mapnagroup.com')).toBe(false);
  });
});
