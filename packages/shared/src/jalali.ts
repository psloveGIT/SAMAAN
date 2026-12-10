/// <reference path="./types/jalaali-js.d.ts" />
import jalaali from 'jalaali-js';
import { toLatinDigits, toPersianDigits } from './normalize.js';

export const TEHRAN_TZ = 'Asia/Tehran';

export const JALALI_MONTHS_FA: readonly string[] = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

export const JALALI_MONTHS_EN: readonly string[] = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand',
] as const;

export interface JalaliParts {
  jy: number;
  jm: number;
  jd: number;
}

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isoToJalali(iso: string): JalaliParts {
  const match = ISO_DATE_REGEX.exec(iso.trim());
  if (!match) {
    throw new Error(`Invalid ISO date string: ${iso}`);
  }
  const gy = Number.parseInt(match[1] ?? '', 10);
  const gm = Number.parseInt(match[2] ?? '', 10);
  const gd = Number.parseInt(match[3] ?? '', 10);
  return jalaali.toJalaali(gy, gm, gd);
}

export function jalaliToIso(jy: number, jm: number, jd: number): string {
  if (!jalaali.isValidJalaaliDate(jy, jm, jd)) {
    throw new Error(`Invalid Jalali date: ${jy}/${jm}/${jd}`);
  }
  const { gy, gm, gd } = jalaali.toGregorian(jy, jm, jd);
  return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}

export function jalaliMonthLength(jy: number, jm: number): number {
  return jalaali.jalaaliMonthLength(jy, jm);
}

export function isValidJalaliDate(jy: number, jm: number, jd: number): boolean {
  return jalaali.isValidJalaaliDate(jy, jm, jd);
}

export interface FormatJalaliOptions {
  digits?: 'fa' | 'latin';
  style?: 'numeric' | 'long';
  lang?: 'fa' | 'en';
}

export function formatJalali(iso: string, options: FormatJalaliOptions = {}): string {
  const lang = options.lang ?? 'fa';
  const digits = options.digits ?? (lang === 'fa' ? 'fa' : 'latin');
  const style = options.style ?? 'numeric';
  const { jy, jm, jd } = isoToJalali(iso);

  let formatted: string;
  if (style === 'long') {
    const months = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
    const monthName = months[jm - 1] ?? '';
    formatted = `${jd} ${monthName} ${jy}`;
  } else {
    formatted = `${String(jy).padStart(4, '0')}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  }

  return digits === 'fa' ? toPersianDigits(formatted) : formatted;
}

export type ParseJalaliResult =
  | { ok: true; iso: string; jalali: JalaliParts }
  | { ok: false; error: 'invalid_format' | 'invalid_date' };

export function parseJalaliInput(
  input: string,
  options: { pivot?: number } = {},
): ParseJalaliResult {
  const pivot = options.pivot ?? 50;
  const cleaned = toLatinDigits(input)
    .trim()
    .replace(/[./-]+$/g, '');

  const match = /^(\d{2}|\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(cleaned);
  if (!match) {
    return { ok: false, error: 'invalid_format' };
  }

  let jy = Number.parseInt(match[1] ?? '', 10);
  const jm = Number.parseInt(match[2] ?? '', 10);
  const jd = Number.parseInt(match[3] ?? '', 10);

  if (jy < 100) {
    jy = jy < pivot ? 1400 + jy : 1300 + jy;
  }

  if (!jalaali.isValidJalaaliDate(jy, jm, jd)) {
    return { ok: false, error: 'invalid_date' };
  }

  return {
    ok: true,
    iso: jalaliToIso(jy, jm, jd),
    jalali: { jy, jm, jd },
  };
}

export function tehranToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TEHRAN_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function tehranTimeHHmm(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TEHRAN_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

function parseMinutesOfDay(hhmm: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return -1;
  const h = Number.parseInt(match[1] ?? '0', 10);
  const m = Number.parseInt(match[2] ?? '0', 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

/**
 * Checks whether `nowHHmm` falls within `[startHHmm, endHHmm)`,
 * supporting overnight wrap-around windows such as `18:00` to `07:00`.
 */
export function isWithinDailyWindow(nowHHmm: string, startHHmm: string, endHHmm: string): boolean {
  const nowMin = parseMinutesOfDay(nowHHmm);
  const startMin = parseMinutesOfDay(startHHmm);
  const endMin = parseMinutesOfDay(endHHmm);
  if (nowMin < 0 || startMin < 0 || endMin < 0) {
    return false;
  }
  if (startMin === endMin) {
    return true;
  }
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

export function isoToGregorianDisplay(iso: string): string {
  const match = ISO_DATE_REGEX.exec(iso.trim());
  if (!match) {
    return iso;
  }
  return `${match[1]}/${match[2]}/${match[3]}`;
}
