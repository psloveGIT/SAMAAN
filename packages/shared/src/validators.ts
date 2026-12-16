import { z } from 'zod';
import { normalizeLetters, stripBidiControls, toLatinDigits } from './normalize.js';

export const DISPOSABLE_EMAIL_DOMAINS: readonly string[] = [
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.org',
  'guerrillamail.net',
  '10minutemail.com',
  '10minutemail.net',
  'temp-mail.org',
  'tempmail.com',
  'tempmail.net',
  'yopmail.com',
  'yopmail.fr',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'throwawaymail.com',
  'mohmal.com',
  'fakeinbox.com',
  'mintemail.com',
  'burner.kiwi',
  'tempinbox.com',
  'emailondeck.com',
] as const;

export const DEFAULT_TRUSTED_EMAIL_DOMAINS: readonly string[] = ['mapnagroup.com'] as const;

export const ALLOWED_CORPORATE_EMAIL_DOMAINS: readonly string[] = [
  'mapnagroup.com',
  'moshanir.co',
  'tavanir.org.ir',
  'tpph.ir',
  'mapna.com',
  'mapnagenerator.com',
  'mapnaboiler.com',
  'mapnamd1.com',
  'mapnamd2.com',
] as const;

export const ALLOWED_PERSONAL_EMAIL_DOMAINS: readonly string[] = [
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'gmx.com',
  'aol.com',
  'yandex.com',
  'mail.ru',
  'chmail.ir',
  'iran.ir',
] as const;

const ALLOWED_EMAIL_DOMAIN_SET = new Set<string>([
  ...ALLOWED_CORPORATE_EMAIL_DOMAINS,
  ...ALLOWED_PERSONAL_EMAIL_DOMAINS,
]);

export const COMMON_PASSWORDS: readonly string[] = [
  '1234567890',
  '0123456789',
  '12345678901',
  'password123',
  'password1234',
  'qwerty12345',
  'qwertyuiop',
  'admin12345',
  'admin123456',
  'welcome123',
  'samaan1234',
  'samaan12345',
  'mapna12345',
  'mapna123456',
  'iran123456',
  '1111111111',
  '0000000000',
  'aaaaaaaaaa',
  'letmein123',
  'iloveyou123',
] as const;

const COMMON_PASSWORD_SET = new Set(COMMON_PASSWORDS.map((p) => p.toLowerCase()));

export function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORD_SET.has(password.trim().toLowerCase());
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  valid: boolean;
  reasons: string[];
}

/**
 * Evaluates password strength per docs/10-auth-registration.md:
 * minimum 10 chars, blocks common passwords, blocks mobile/username/email local-part reuse.
 */
export function evaluatePasswordStrength(
  password: string,
  context?: { mobile?: string; username?: string; email?: string },
): PasswordStrengthResult {
  const reasons: string[] = [];
  if (password.length < 10) {
    reasons.push('min_length_10');
  }
  if (isCommonPassword(password)) {
    reasons.push('common_password');
  }

  const lower = password.toLowerCase();
  if (context?.mobile) {
    const normalized = normalizeIranMobile(context.mobile);
    if (normalized && lower.includes(normalized)) {
      reasons.push('contains_mobile');
    }
  }
  if (context?.username && context.username.trim().length >= 3) {
    if (lower.includes(context.username.trim().toLowerCase())) {
      reasons.push('contains_username');
    }
  }
  if (context?.email) {
    const localPart = context.email.trim().toLowerCase().split('@')[0] ?? '';
    if (localPart.length >= 4 && lower.includes(localPart)) {
      reasons.push('contains_email');
    }
  }

  let rawScore = 0;
  if (password.length >= 10) rawScore += 1;
  if (password.length >= 14) rawScore += 1;
  const classes = [
    /[a-z]/.test(password),
    /[A-Z]/.test(password),
    /\d/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ].filter(Boolean).length;
  if (classes >= 2) rawScore += 1;
  if (classes >= 3) rawScore += 1;

  if (reasons.length > 0) {
    rawScore = Math.min(rawScore, 1);
  }

  const score = Math.max(0, Math.min(4, rawScore)) as 0 | 1 | 2 | 3 | 4;
  return {
    score,
    valid: reasons.length === 0,
    reasons,
  };
}

/**
 * Normalizes and validates a 4-to-6-digit device quick-unlock PIN (Persian/Arabic digits supported).
 */
export function normalizeDevicePin(input: string): string | null {
  const digits = toLatinDigits(stripBidiControls(input)).replace(/\s+/g, '');
  if (!/^\d{4,6}$/.test(digits)) {
    return null;
  }
  return digits;
}

export const devicePinSchema = z.string().transform((val, ctx) => {
  const normalized = normalizeDevicePin(val);
  if (!normalized) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'PIN must be 4 to 6 digits',
    });
    return z.NEVER;
  }
  return normalized;
});

/**
 * Normalizes and validates a 6-digit OTP verification code (Persian/Arabic digits supported).
 */
export function normalizeOtpCode(input: string): string | null {
  const digits = toLatinDigits(stripBidiControls(input)).replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(digits)) {
    return null;
  }
  return digits;
}

export const otpCodeSchema = z.string().transform((val, ctx) => {
  const normalized = normalizeOtpCode(val);
  if (!normalized) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'OTP code must be exactly 6 digits',
    });
    return z.NEVER;
  }
  return normalized;
});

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

const PERSIAN_LETTER_REGEX = /[\u0600-\u06FF]/;
const LATIN_OR_DIGIT_REGEX = /[A-Za-z0-9\u06F0-\u06F9\u0660-\u0669]/;
const LATIN_FULL_NAME_REGEX = /^[A-Za-z\s.'-]+$/;
const STRICT_ASCII_EMAIL_REGEX =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export const EMAIL_DOMAIN_TYPO_MAP: Readonly<Record<string, string>> = {
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.co': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'mapnagrup.com': 'mapnagroup.com',
  'mapnagrop.com': 'mapnagroup.com',
  'icoud.com': 'icloud.com',
  'icluod.com': 'icloud.com',
};

export type PersianFullNameValidation = 'empty' | 'invalid_chars' | 'too_short' | 'valid';

/**
 * Classifies a Persian full name: distinguishes missing/Latin/digit input from a valid Persian
 * string that is too short (< 3 Persian letters, e.g. a single letter like "ب").
 */
export function validatePersianFullName(value: string): PersianFullNameValidation {
  const trimmed = stripBidiControls(value).trim();
  if (!trimmed) return 'empty';
  if (LATIN_OR_DIGIT_REGEX.test(trimmed) || !PERSIAN_LETTER_REGEX.test(trimmed)) {
    return 'invalid_chars';
  }
  const persianLetters = trimmed.match(/[\u0600-\u06FF]/g) ?? [];
  if (persianLetters.length < 3) {
    return 'too_short';
  }
  return 'valid';
}

/**
 * Validates that a Persian full name contains at least 3 Persian/Arabic letters and rejects Latin letters or digits.
 */
export function isValidPersianFullName(value: string): boolean {
  return validatePersianFullName(value) === 'valid';
}

/**
 * Returns true if the string contains any Persian/non-ASCII character other than Persian/Arabic digits (`۰-۹`, `٠-٩`).
 */
export function containsNonDigitNonAscii(value: string): boolean {
  const withoutDigits = stripBidiControls(value).replace(/[\u06F0-\u06F9\u0660-\u0669]/g, '');
  return /[^\x20-\x7E]/.test(withoutDigits);
}

/**
 * Enforces the locked owner email domain allowlist (corporate power-plant domains + trusted
 * personal providers + optional project-configured domains), rejecting disposable, typo, and unknown domains.
 */
export function isAllowedEmailDomain(
  email: string,
  extraAllowedDomains: readonly string[] = [],
): boolean {
  if (!isValidStrictEmail(email)) return false;
  if (isDisposableEmail(email)) return false;
  if (detectEmailDomainTypo(email) !== null) return false;
  const domain = emailDomain(email);
  if (!domain) return false;
  if (ALLOWED_EMAIL_DOMAIN_SET.has(domain)) return true;
  for (const extra of extraAllowedDomains) {
    if (domain === extra.trim().toLowerCase()) {
      return true;
    }
  }
  return false;
}

/**
 * Validates an optional Latin/English full name (ASCII letters, spaces, apostrophes, hyphens, periods).
 */
export function isValidLatinFullName(value: string): boolean {
  const trimmed = stripBidiControls(value).trim();
  if (!trimmed) return true;
  return LATIN_FULL_NAME_REGEX.test(trimmed) && /[A-Za-z]/.test(trimmed);
}

/**
 * Strictly validates an email address as pure ASCII (no Persian/non-ASCII chars, no spaces, TLD >= 2 ASCII letters).
 */
export function isValidStrictEmail(value: string): boolean {
  const trimmed = stripBidiControls(value).trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  if (!/^[\x21-\x7E]+$/.test(trimmed)) return false;
  if (!STRICT_ASCII_EMAIL_REGEX.test(trimmed)) return false;
  const domain = trimmed.slice(trimmed.lastIndexOf('@') + 1);
  const labels = domain.split('.');
  if (labels.some((label) => label.toLowerCase().startsWith('xn--'))) {
    return false;
  }
  const tld = labels[labels.length - 1] ?? '';
  return /^[A-Za-z]{2,}$/.test(tld);
}

/**
 * Returns a suggested corrected domain if a well-known email domain typo is detected (e.g. gmial.com -> gmail.com).
 */
export function detectEmailDomainTypo(email: string): string | null {
  if (!isValidStrictEmail(email)) return null;
  const domain = emailDomain(email);
  if (!domain) return null;
  return EMAIL_DOMAIN_TYPO_MAP[domain] ?? null;
}

/**
 * Strips non-digit characters (handling optional +98/0098 prefix) and hard-caps Iranian mobile input to 11 Latin digits.
 */
export function sanitizeIranMobileInput(raw: string): string {
  let digits = toLatinDigits(stripBidiControls(raw)).replace(/\D/g, '');
  if (digits.startsWith('0098') && digits.length >= 13) {
    digits = `0${digits.slice(4)}`;
  } else if (digits.startsWith('989') && digits.length >= 12) {
    digits = `0${digits.slice(2)}`;
  }
  return digits.slice(0, 11);
}
