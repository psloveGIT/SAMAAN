import { describe, expect, it } from 'vitest';
import { toExcelSafeTsv } from './excel.js';

describe('toExcelSafeTsv', () => {
  it('strips BiDi controls, converts Persian digits to Latin, and joins with CRLF', () => {
    const tsv = toExcelSafeTsv([
      ['کد', 'تعداد'],
      ['\u2066MIV-0342-NK\u2069', '۱۲۵\nعدد'],
    ]);
    expect(tsv).toBe('کد\tتعداد\r\nMIV-0342-NK\t125 عدد');
  });
});
