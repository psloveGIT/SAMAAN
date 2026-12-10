const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

const BIDI_CONTROL_REGEX = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const HARAKAT_AND_TATWEEL_REGEX = /[\u0640\u064B-\u065F\u0670]/g;

/**
 * Converts all Persian (۰-۹) and Arabic-Indic (٠-٩) digits to ASCII Latin (0-9) starting from index 0.
 */
export function toLatinDigits(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? '';
    const pIdx = PERSIAN_DIGITS.indexOf(ch);
    if (pIdx !== -1) {
      out += String(pIdx);
      continue;
    }
    const aIdx = ARABIC_DIGITS.indexOf(ch);
    if (aIdx !== -1) {
      out += String(aIdx);
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Converts ASCII Latin digits (0-9) to Persian digits (۰-۹).
 */
export function toPersianDigits(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      out += PERSIAN_DIGITS[code - 48] ?? '';
    } else {
      out += input[i] ?? '';
    }
  }
  return out;
}

/**
 * Normalizes Arabic letter variants to standard Persian (ي/ى → ی, ك → ک).
 */
export function normalizeLetters(input: string): string {
  return input.replace(/[\u064A\u0649]/g, 'ی').replace(/\u0643/g, 'ک');
}

/**
 * Strips invisible Unicode BiDi control characters.
 */
export function stripBidiControls(input: string): string {
  return input.replace(BIDI_CONTROL_REGEX, '');
}

/**
 * Normalizes general Persian/bilingual text: letters normalized, trimmed, internal spaces collapsed.
 */
export function normalizeText(input: string): string {
  return normalizeLetters(stripBidiControls(input)).replace(/\s+/g, ' ').trim();
}

/**
 * Normalizes technical codes for `*_norm` columns:
 * Latin digits, Persian letter unification, stripped BiDi controls, trimmed, collapsed spaces, uppercase Latin.
 */
export function normalizeCode(input: string): string {
  return toLatinDigits(normalizeLetters(stripBidiControls(input)))
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Produces a ZWNJ-, tatweel-, harakat-, case-, and digit-insensitive search key.
 */
export function searchKey(input: string): string {
  return toLatinDigits(normalizeText(input))
    .replace(/\u200C/g, '')
    .replace(HARAKAT_AND_TATWEEL_REGEX, '')
    .toLowerCase();
}

/**
 * Returns true if `needle` matches `haystack` under Persian/ZWNJ-insensitive search rules.
 */
export function matchesSearch(haystack: string, needle: string): boolean {
  const n = searchKey(needle);
  if (n.length === 0) {
    return true;
  }
  return searchKey(haystack).includes(n);
}
