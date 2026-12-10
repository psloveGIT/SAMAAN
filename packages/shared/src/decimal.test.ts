import { describe, expect, it } from 'vitest';
import {
  add,
  compareDec,
  DecimalStringSchema,
  irrToToman,
  isNegative,
  isZero,
  mul,
  parseDecimalInput,
  QTY_SCALE,
  roundTo,
  sub,
  sum,
} from './decimal.js';

describe('decimal helpers', () => {
  it('avoids floating-point drift', () => {
    expect(add('0.1', '0.2')).toBe('0.3');
    expect(sub('1.0', '0.9')).toBe('0.1');
    expect(mul('12.5', '4')).toBe('50');
    expect(roundTo('1042.4000000000001', QTY_SCALE)).toBe('1042.400');

    const oneThousandMills = Array.from({ length: 1000 }, () => '0.001');
    expect(sum(oneThousandMills)).toBe('1');
  });

  it('parses Persian formatted inputs accurately', () => {
    expect(parseDecimalInput('۱٬۲۳۴٫۵')).toBe('1234.5');
    expect(parseDecimalInput(' 45,600.25 ')).toBe('45600.25');
    expect(parseDecimalInput('invalid')).toBeNull();
    expect(parseDecimalInput('')).toBeNull();
  });

  it('converts IRR to Toman and compares accurately', () => {
    expect(irrToToman('12500000')).toBe('1250000');
    expect(compareDec('10.500', '10.5')).toBe(0);
    expect(isNegative('-0.001')).toBe(true);
    expect(isNegative('-0')).toBe(false);
    expect(isZero('0.000')).toBe(true);
  });

  it('validates DecimalStringSchema scale limits', () => {
    const schema = DecimalStringSchema(3);
    expect(schema.safeParse('123.456').success).toBe(true);
    expect(schema.safeParse('123.4567').success).toBe(false);
    expect(schema.safeParse('abc').success).toBe(false);
  });
});
