import Decimal from 'decimal.js';
import { z } from 'zod';
import { toLatinDigits } from './normalize.js';

const Dec = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalInstance = InstanceType<typeof Dec>;
export type DecimalInput = string | number | DecimalInstance;

export const QTY_SCALE = 3;
export const WEIGHT_SCALE = 3;
export const DIM_MM_SCALE = 1;
export const IRR_SCALE = 0;

export function dec(value: DecimalInput): DecimalInstance {
  return new Dec(value);
}

export function add(a: DecimalInput, b: DecimalInput): string {
  return dec(a).plus(dec(b)).toFixed();
}

export function sub(a: DecimalInput, b: DecimalInput): string {
  return dec(a).minus(dec(b)).toFixed();
}

export function mul(a: DecimalInput, b: DecimalInput): string {
  return dec(a).times(dec(b)).toFixed();
}

export function sum(values: readonly DecimalInput[]): string {
  let acc = dec(0);
  for (const v of values) {
    acc = acc.plus(dec(v));
  }
  return acc.toFixed();
}

export function roundTo(value: DecimalInput, scale: number): string {
  return dec(value).toFixed(scale);
}

export function compareDec(a: DecimalInput, b: DecimalInput): -1 | 0 | 1 {
  const cmp = dec(a).comparedTo(dec(b));
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

export function isNegative(value: DecimalInput): boolean {
  return dec(value).isNegative() && !dec(value).isZero();
}

export function isZero(value: DecimalInput): boolean {
  return dec(value).isZero();
}

/**
 * Parses user-typed decimal text (Persian/Arabic digits, Persian decimal separator `٫`,
 * thousands separators `٬` / `,`, and whitespace) into a canonical decimal string.
 */
export function parseDecimalInput(raw: string): string | null {
  const cleaned = toLatinDigits(raw)
    .replace(/[\u066C,\s\u00A0\u200C]/g, '')
    .replace(/\u066B/g, '.')
    .replace(/\u2212/g, '-')
    .trim();

  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) {
    return null;
  }

  try {
    const parsed = dec(cleaned);
    if (!parsed.isFinite()) {
      return null;
    }
    return parsed.toFixed();
  } catch {
    return null;
  }
}

export function irrToToman(irr: DecimalInput): string {
  return dec(irr).dividedBy(10).toFixed();
}

const DECIMAL_STRING_REGEX = /^-?\d+(\.\d+)?$/;

export function DecimalStringSchema(scale: number) {
  return z
    .string()
    .regex(DECIMAL_STRING_REGEX, 'Invalid decimal string')
    .refine(
      (val) => {
        const dotIdx = val.indexOf('.');
        if (dotIdx === -1) return true;
        return val.length - dotIdx - 1 <= scale;
      },
      { message: `At most ${scale} fractional digits allowed` },
    );
}
