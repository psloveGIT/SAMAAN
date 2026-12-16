import { describe, expect, it } from 'vitest';
import {
  containsNonDigitNonAscii,
  detectEmailDomainTypo,
  formatIranPlate,
  iranMobileSchema,
  isAllowedEmailDomain,
  isDisposableEmail,
  isTrustedEmail,
  isValidLatinFullName,
  isValidPersianFullName,
  isValidStrictEmail,
  normalizeIranMobile,
  parseIranPlate,
  sanitizeIranMobileInput,
  validatePersianFullName,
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

  it('validates Persian/Latin names, strict ASCII emails, domain typos, and 11-digit mobile sanitization', () => {
    expect(isValidPersianFullName('آرش ذوقی')).toBe(true);
    expect(isValidPersianFullName('dasdsds')).toBe(false);
    expect(isValidPersianFullName('آرش 123')).toBe(false);
    expect(isValidPersianFullName('۱')).toBe(false);

    expect(isValidLatinFullName('')).toBe(true);
    expect(isValidLatinFullName("Arash Zoghi-O'Brien")).toBe(true);
    expect(isValidLatinFullName('شسینشسینتشسب')).toBe(false);
    expect(isValidLatinFullName('Arash123')).toBe(false);

    expect(isValidStrictEmail('arash@mapnagroup.com')).toBe(true);
    expect(isValidStrictEmail('15316516161@بزشیبدم.زخئ.COM')).toBe(false);
    expect(isValidStrictEmail('user @gmail.com')).toBe(false);
    expect(isValidStrictEmail('user@domain.c')).toBe(false);

    expect(detectEmailDomainTypo('user@gmial.com')).toBe('gmail.com');
    expect(detectEmailDomainTypo('user@outlok.com')).toBe('outlook.com');
    expect(detectEmailDomainTypo('user@mapnagrup.com')).toBe('mapnagroup.com');
    expect(detectEmailDomainTypo('user@gmail.com')).toBeNull();

    expect(sanitizeIranMobileInput('۰۹۱۹-۴۴۴-۵۵۶۶')).toBe('09194445566');
    expect(sanitizeIranMobileInput('۴۵۸۵۸۴۴۴۴۴۴۴۴۴')).toBe('45858444444');
    expect(sanitizeIranMobileInput('+989123456789')).toBe('09123456789');
  });

  it('distinguishes short Persian names from non-Persian input, detects non-digit Persian chars, and enforces strict email domain allowlist', () => {
    expect(validatePersianFullName('')).toBe('empty');
    expect(validatePersianFullName('dasdsds')).toBe('invalid_chars');
    expect(validatePersianFullName('آرش 123')).toBe('invalid_chars');
    expect(validatePersianFullName('ب')).toBe('too_short');
    expect(validatePersianFullName('آر')).toBe('too_short');
    expect(validatePersianFullName('علی رضایی')).toBe('valid');

    expect(containsNonDigitNonAscii('بشسی@یبشسب.زخئ')).toBe(true);
    expect(containsNonDigitNonAscii('۰۹۱۲۳۴۵۶۷۸۹')).toBe(false);
    expect(containsNonDigitNonAscii('arash@mapnagroup.com')).toBe(false);

    expect(isAllowedEmailDomain('arash@mapnagroup.com')).toBe(true);
    expect(isAllowedEmailDomain('engineer@gmail.com')).toBe(true);
    expect(isAllowedEmailDomain('user@moshanir.co')).toBe(true);
    expect(isAllowedEmailDomain('user@icloud.com')).toBe(true);
    expect(isAllowedEmailDomain('user@iran.ir')).toBe(true);
    expect(isAllowedEmailDomain('sadsd@gags.com')).toBe(false);
    expect(isAllowedEmailDomain('fake@gmmmsad.com')).toBe(false);
    expect(isAllowedEmailDomain('user@gmial.com')).toBe(false);
    expect(isAllowedEmailDomain('user@mailinator.com')).toBe(false);
    expect(isAllowedEmailDomain('user@custom-plant.ir', ['custom-plant.ir'])).toBe(true);
  });
});
