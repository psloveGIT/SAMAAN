import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import {
  applyDigitScript,
  DATE_CUSTOM_KEY_RE,
  extractRecordIsoDates,
  formatBatchOptionLabel,
  formatIssueValue,
  formatProfileName,
  IDENTIFIER_CUSTOM_KEY_RE,
  parseIranPlateParts,
  sanitizeIssueMessage,
  splitTopLevelBidiRuns,
} from './importHelpers';

const mockT = ((key: string) => key) as unknown as TFunction;

describe('importHelpers BiDi & plate parsing', () => {
  it('parses Persian-digit and Latin-digit Iranian plates into clean parts', () => {
    expect(parseIranPlateParts('۱۴ ب ۲۲۸ - ایران ۶۲')).toEqual({
      d2: '14',
      letter: 'ب',
      d3: '228',
      region: '62',
    });
    expect(parseIranPlateParts('12 ع 345 - ایران 62')).toEqual({
      d2: '12',
      letter: 'ع',
      d3: '345',
      region: '62',
    });
  });

  it('isolates tracking codes as top-level LTR runs while keeping nested Iranian plate isolates inside RTL runs', () => {
    const trackingMsg = sanitizeIssueMessage(
      'کد پیگیری «SYN- PL - 024» به «SYN-PL-024» یکسان‌سازی شد.',
      true,
      mockT,
      'fa',
    );
    const trackingRuns = splitTopLevelBidiRuns(trackingMsg);
    expect(trackingRuns).toContainEqual({ dir: 'ltr', text: 'SYN- PL - 024' });
    expect(trackingRuns).toContainEqual({ dir: 'ltr', text: 'SYN-PL-024' });

    const swapMsg = sanitizeIssueMessage(
      'به نظر می‌رسد شماره پلاک («۱۲ ع ۳۴۵ - ایران ۶۲») و شماره بارنامه («WB-9000202») جابه‌جا ثبت شده‌اند.',
      true,
      mockT,
      'fa',
    );
    const swapRuns = splitTopLevelBidiRuns(swapMsg);
    const rtlPlateRun = swapRuns.find((r) => r.dir === 'rtl');
    expect(rtlPlateRun?.text).toContain('ایران');
    expect(rtlPlateRun?.text).toContain('\u2066۱۲\u2069');
    expect(swapRuns).toContainEqual({ dir: 'ltr', text: 'WB-9000202' });
  });

  it('formats built-in default MAPNA profile using i18n dictionary key', () => {
    expect(
      formatProfileName({ name: 'MAPNA MD1 Standard (20/32/52/8)', is_default: true }, mockT, true),
    ).toBe('imports.wizard.profileDefault');
  });

  it('keeps ISO Gregorian dates LTR, preserves atomic date pairs in guillemets, avoids double BiDi nesting, and localizes MIV count text', () => {
    const isoMsg = sanitizeIssueMessage(
      'تاریخ دو رقمی به ۱۴۰۳/۱۱/۲۹ تبدیل شد (میلادی 2025-02-17).',
      true,
      mockT,
      'fa',
    );
    expect(isoMsg).toContain('\u2066۲۰۲۵-۰۲-۱۷\u2069');
    expect(isoMsg).not.toContain('2025');

    const isoLatinMsg = sanitizeIssueMessage(
      'تاریخ دو رقمی به ۱۴۰۳/۱۱/۲۹ تبدیل شد (میلادی 2025-02-17).',
      true,
      mockT,
      'latin',
    );
    expect(isoLatinMsg).toContain('\u20662025-02-17\u2069');

    const datePairMsg = sanitizeIssueMessage(
      '«02.06.08 02.06.09» نرمال‌سازی شد.',
      true,
      mockT,
      'fa',
    );
    const pairRuns = splitTopLevelBidiRuns(datePairMsg);
    expect(pairRuns.some((r) => r.dir === 'ltr' && r.text === '02.06.08 02.06.09')).toBe(true);

    const alreadyIsolated = sanitizeIssueMessage(
      'تبدیل شده (میلادی \u20662025-02-17\u2069).',
      true,
      mockT,
      'fa',
    );
    expect(alreadyIsolated).toContain('\u2066۲۰۲۵-۰۲-۱۷\u2069');
    expect(alreadyIsolated).not.toContain('\u2066\u2066');

    const mivMsg = sanitizeIssueMessage(
      'تعداد شماره‌های حواله MIV (1) با تعداد تاریخ‌ها (2) برابر نیست.',
      true,
      mockT,
      'fa',
    );
    expect(mivMsg).toContain('تعداد شماره‌های حواله (۱)');
    expect(mivMsg).not.toMatch(/MIV\s*\([1۱]\)/);
  });

  it('formats issue values with LTR direction for stacked Jalali and space-separated date pairs and extracts deduplicated multi-dates', () => {
    const spacePairVal = formatIssueValue('02.06.08 02.06.09', mockT, true, 'fa');
    expect(spacePairVal.dir).toBe('ltr');
    expect(spacePairVal.text).toBe('02.06.08 02.06.09');

    const stackedVal = formatIssueValue('1402/06/08\n1402/06/09', mockT, true, 'fa');
    expect(stackedVal).toEqual({
      dir: 'rtl',
      text: '\u2066۱۴۰۲/۰۶/۰۸\u2069، \u2066۱۴۰۲/۰۶/۰۹\u2069',
    });

    expect(formatIssueValue('02.06.08\n02.06.09', mockT, true, 'fa')).toEqual({
      dir: 'rtl',
      text: '\u206602.06.08\u2069، \u206602.06.09\u2069',
    });
    expect(formatIssueValue('02.06.08\n02.06.09', mockT, false, 'latin')).toEqual({
      dir: 'ltr',
      text: '02.06.08, 02.06.09',
    });

    expect(
      extractRecordIsoDates(
        '2023-08-30',
        {
          _multi_dates: {
            arrival_date: [
              { iso: '2023-08-30', jalali: '1402/06/08' },
              { iso: '2023-08-31', jalali: '1402/06/09' },
            ],
          },
        },
        'arrival_date',
      ),
    ).toEqual(['2023-08-30', '2023-08-31']);

    expect(
      extractRecordIsoDates(
        '2023-08-29',
        {
          _multi_dates: {
            arrival_date: [
              { iso: '2023-08-30', jalali: '1402/06/08' },
              { iso: '2023-08-31', jalali: '1402/06/09' },
            ],
          },
        },
        'arrival_date',
      ),
    ).toEqual(['2023-08-29', '2023-08-30', '2023-08-31']);
  });

  it('distinguishes identifier/code custom keys and date custom keys cleanly from quantity/financial keys', () => {
    for (const idKey of [
      'شماره خودرو',
      'شماره بارنامه',
      'شماره نگله',
      'شماره پکینگ',
      'شماره دعوتنامه OPI',
      'کد تامین تجهیزات',
    ]) {
      expect(IDENTIFIER_CUSTOM_KEY_RE.test(idKey)).toBe(true);
    }

    for (const nonIdKey of ['کسری', 'اضافی', 'مبلغ کرایه حمل']) {
      expect(IDENTIFIER_CUSTOM_KEY_RE.test(nonIdKey)).toBe(false);
    }

    for (const dtKey of [
      'تاریخ رلیز',
      'تاریخ دعوتنامه OPI',
      'درخواست بازرسی',
      'اعلام حمل به مپنا',
    ]) {
      expect(DATE_CUSTOM_KEY_RE.test(dtKey)).toBe(true);
    }
  });

  it('keeps comma-separated ISO Gregorian multi-date lists in a single LTR isolate in chronological order', () => {
    const fromSeparateIsolates = sanitizeIssueMessage(
      '۲ تاریخ معتبر حفظ شدند: \u20661402/06/08\u2069، \u20661402/06/09\u2069 (میلادی: \u20662023-08-30\u2069, \u20662023-08-31\u2069).',
      true,
      mockT,
      'fa',
    );
    const sepRuns = splitTopLevelBidiRuns(fromSeparateIsolates);
    expect(sepRuns).toContainEqual({ dir: 'ltr', text: '۲۰۲۳-۰۸-۳۰, ۲۰۲۳-۰۸-۳۱' });
    expect(fromSeparateIsolates).not.toContain('2023');

    const fromPersianComma = sanitizeIssueMessage(
      'تاریخ‌های میلادی: 2023-08-30، 2023-08-31 ثبت شد.',
      true,
      mockT,
      'fa',
    );
    const faRuns = splitTopLevelBidiRuns(fromPersianComma);
    expect(faRuns).toContainEqual({ dir: 'ltr', text: '۲۰۲۳-۰۸-۳۰, ۲۰۲۳-۰۸-۳۱' });

    const fromLatinDigits = sanitizeIssueMessage(
      'تاریخ‌های میلادی: 2023-08-30، 2023-08-31 ثبت شد.',
      true,
      mockT,
      'latin',
    );
    expect(splitTopLevelBidiRuns(fromLatinDigits)).toContainEqual({
      dir: 'ltr',
      text: '2023-08-30, 2023-08-31',
    });
  });

  it('formats pipe-delimited keys for replacement/duplicate issues with clean middle-dots and isolates digit-prefixed batch filenames', () => {
    expect(
      formatIssueValue(
        'SYN-PL-030|PKG-03|001|10SYN30CP003',
        mockT,
        true,
        'fa',
        'REPLACEMENT_ROW_DETECTED',
      ),
    ).toEqual({
      dir: 'ltr',
      text: 'SYN-PL-030 · PKG-03 · 001 · 10SYN30CP003',
    });

    expect(
      formatIssueValue('SYN-PL-030|PKG-03||', mockT, true, 'fa', 'EXACT_FULL_ROW_DUPLICATE'),
    ).toEqual({
      dir: 'ltr',
      text: 'SYN-PL-030 · PKG-03',
    });

    const optionLabel = formatBatchOptionLabel(
      '001-Detail packing MD1.xlsx',
      '۱۴۰۵/۰۹/۲۶ ۱۳:۰۳',
      '۲۴٬۶۸۰',
      'ردیف',
      true,
    );
    expect(optionLabel).toBe(
      '\u2066001-Detail pa…g MD1.xlsx\u2069 \u200F·\u200F \u2066۱۴۰۵/۰۹/۲۶ ۱۳:۰۳\u2069 \u200F(۲۴٬۶۸۰ ردیف)',
    );
  });

  it('normalizes Persian-digit ISO dates inside issue messages and respects digit script in profile labels', () => {
    const persianIso = sanitizeIssueMessage(
      'تاریخ معادل میلادی ۲۰۲۵-۰۲-۱۷ و ۲۰۲۳-۰۸-۳۰، ۲۰۲۳-۰۸-۳۱ ثبت شد.',
      true,
      mockT,
      'fa',
    );
    const isoRuns = splitTopLevelBidiRuns(persianIso);
    expect(isoRuns).toContainEqual({ dir: 'ltr', text: '۲۰۲۵-۰۲-۱۷' });
    expect(isoRuns).toContainEqual({ dir: 'ltr', text: '۲۰۲۳-۰۸-۳۰, ۲۰۲۳-۰۸-۳۱' });

    const persianIsoLatinMode = sanitizeIssueMessage(
      'تاریخ معادل میلادی ۲۰۲۵-۰۲-۱۷ و ۲۰۲۳-۰۸-۳۰، ۲۰۲۳-۰۸-۳۱ ثبت شد.',
      true,
      mockT,
      'latin',
    );
    const isoLatinRuns = splitTopLevelBidiRuns(persianIsoLatinMode);
    expect(isoLatinRuns).toContainEqual({ dir: 'ltr', text: '2025-02-17' });
    expect(isoLatinRuns).toContainEqual({ dir: 'ltr', text: '2023-08-30, 2023-08-31' });

    expect(applyDigitScript('20/32/52/8', 'fa')).toBe('۲۰/۳۲/۵۲/۸');
    expect(applyDigitScript('۲۰/۳۲/۵۲/۸', 'latin')).toBe('20/32/52/8');

    expect(
      formatProfileName(
        { name: 'Custom MD1 Plant (20/32/52/8)', is_default: false },
        mockT,
        true,
        'latin',
      ),
    ).toBe('Custom MD1 Plant (\u206620/32/52/8\u2069)');

    expect(
      formatProfileName(
        { name: 'Custom MD1 Plant (20/32/52/8)', is_default: false },
        mockT,
        true,
        'fa',
      ),
    ).toBe('Custom MD1 Plant (\u2066۲۰/۳۲/۵۲/۸\u2069)');
  });
});
