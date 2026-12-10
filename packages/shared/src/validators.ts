import { z } from 'zod';
import { normalizeLetters, stripBidiControls, toLatinDigits } from './normalize.js';

export const DISPOSABLE_EMAIL_DOMAINS: readonly string[] = [
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'temp-mail.org',
  'yopmail.com',
  'tempmail.com',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'throwawaymail.com',
] as const;

export const DEFAULT_TRUSTED_EMAIL_DOMAINS: readonly string[] = ['mapnagroup.com'] as const;

/**
 * Normalizes an Iranian mobile number into canonical `09XXXXXXXXX` format.
 * Accepts `+98`, `0098`, `98`, bare `9XXXXXXXXX`, Persian/Arabic digits, spaces, and dashes.
 */
export function normalizeIranMobile(input: string): string | null {
  const digits = toLatinDigits(stripBidiControls(input)).replace(/[\s\-().+]/g, '');

  let local = digits;
  if (local.startsWith('0098')) {
    local = `0${local.slice(4)}`;
  } else if (local.startsWith('98') && local.length === 12) {
    local = `0${local.slice(2)}`;
  } else if (local.startsWith('9') && local.length === 10) {
    local = `0${local}`;
  }

  if (!/^09\d{9}$/.test(local)) {
    return null;
  }
  return local;
}

export const iranMobileSchema = z.string().transform((val, ctx) => {
  const normalized = normalizeIranMobile(val);
  if (!normalized) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Invalid Iranian mobile number (expected 09XXXXXXXXX)',
    });
    return z.NEVER;
  }
  return normalized;
});

export interface IranPlate {
  two: string;
  letter: string;
  three: string;
  region: string;
}

const IRAN_PLATE_REGEX =
  /^(\d{2})\s*(الف|[بپتثجدزسشصطعفقکگلمنوهیژ])\s*(\d{3})\s*[-–]?\s*(?:ایران)?\s*(\d{2})$/;

export function parseIranPlate(input: string): IranPlate | null {
  const cleaned = toLatinDigits(normalizeLetters(stripBidiControls(input)))
    .replace(/\s+/g, ' ')
    .trim();
  const match = IRAN_PLATE_REGEX.exec(cleaned);
  if (!match) {
    return null;
  }
  const two = match[1];
  const letter = match[2];
  const three = match[3];
  const region = match[4];
  if (!two || !letter || !three || !region) {
    return null;
  }
  return { two, letter, three, region };
}

export function formatIranPlate(plate: IranPlate): string {
  return `${plate.two} ${plate.letter} ${plate.three} - ایران ${plate.region}`;
}

export function emailDomain(email: string): string | null {
  const trimmed = stripBidiControls(email).trim().toLowerCase();
  const atIdx = trimmed.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === trimmed.length - 1) {
    return null;
  }
  const domain = trimmed.slice(atIdx + 1);
  if (!domain.includes('.') || /\s/.test(domain)) {
    return null;
  }
  return domain;
}

export function isTrustedEmail(
  email: string,
  trustedDomains: readonly string[] = DEFAULT_TRUSTED_EMAIL_DOMAINS,
): boolean {
  const domain = emailDomain(email);
  if (!domain) return false;
  for (const candidate of trustedDomains) {
    if (domain === candidate.trim().toLowerCase()) {
      return true;
    }
  }
  return false;
}

export function isDisposableEmail(
  email: string,
  blocklist: readonly string[] = DISPOSABLE_EMAIL_DOMAINS,
): boolean {
  const domain = emailDomain(email);
  if (!domain) return false;
  for (const blocked of blocklist) {
    const normalized = blocked.trim().toLowerCase();
    if (domain === normalized || domain.endsWith(`.${normalized}`)) {
      return true;
    }
  }
  return false;
}
