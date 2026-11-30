import { normalizeDigits } from './jalali.ts';

export type EmailValidationErrorCode =
  | 'EMPTY'
  | 'INVALID_SYNTAX'
  | 'DISPOSABLE_DOMAIN'
  | 'DOMAIN_TYPO'
  | 'MX_NOT_FOUND';

export type EmailDomainCategory = 'corporate_preferred' | 'personal_known' | 'organizational';

export interface EmailValidationResult {
  valid: boolean;
  normalized: string;
  localPart: string;
  domain: string;
  isPreferredCorporate: boolean;
  category?: EmailDomainCategory;
  code?: EmailValidationErrorCode;
  suggestedDomain?: string;
  suggestedEmail?: string;
  errorFa?: string;
  errorEn?: string;
}

export const PREFERRED_CORPORATE_ROOT_DOMAIN = 'mapnagroup.com';

export const REGISTRATION_EMAIL_HELPER_FA =
  'ترجیحاً با ایمیل سازمانی خود (با پسوند @mapnagroup.com) ثبت‌نام کنید؛ در صورت نداشتن ایمیل سازمانی، ثبت‌نام با ایمیل شخصی معتبر بلامانع است.';

export const REGISTRATION_EMAIL_HELPER_EN =
  'Preferably register with your corporate email (@mapnagroup.com); if you do not have one, any valid personal email is welcome.';

export const MAPNA_CORPORATE_BADGE_FA = 'ایمیل سازمانی معتبر (گروه مپنا)';
export const MAPNA_CORPORATE_BADGE_EN = 'Verified Corporate Email (MAPNA Group)';

/**
 * Well-known legitimate email providers & project domains that should never be falsely
 * rejected when DNS lookup fails transiently in offline or sandboxed environments.
 */
export const WELL_KNOWN_VALID_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  'mapnagroup.com',
  'samaanapp.ir',
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'zoho.com',
  'zohomail.com',
  'aol.com',
  'fastmail.com',
  'gmx.com',
  'gmx.net',
  'yandex.com',
  'yandex.ru',
  'mail.ru',
  'chmail.ir',
  'iran.ir',
]);

/**
 * Comprehensive blocklist of disposable, temporary, fake, and placeholder domains.
 * Subdomains of any listed domain are also blocked automatically.
 */
export const DISPOSABLE_AND_FAKE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  // Disposable / temporary email services
  'mailinator.com',
  'mailinator.net',
  'mailinator.org',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'guerrillamail.biz',
  'guerrillamail.de',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'pokemail.net',
  'spam4.me',
  'tempmail.com',
  'tempmail.net',
  'tempmail.org',
  'temp-mail.org',
  'temp-mail.io',
  'temp-mail.com',
  'temp-mail.ru',
  'tmpmail.org',
  'tmpmail.net',
  '10minutemail.com',
  '10minutemail.net',
  '10minutemail.org',
  '10minemail.com',
  'minutemail.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'cool.fr.nf',
  'jetable.fr.nf',
  'courriel.fr.nf',
  'trashmail.com',
  'trashmail.net',
  'trashmail.org',
  'trashmail.me',
  'trashmail.io',
  'trash-mail.com',
  'getnada.com',
  'nada.email',
  'nada.ltd',
  'dispostable.com',
  'maildrop.cc',
  'fakeinbox.com',
  'fakeinbox.net',
  'throwawaymail.com',
  'throwaway.email',
  'mohmal.com',
  'mohmal.in',
  'mohmal.im',
  'mailnesia.com',
  'mintemail.com',
  'mytemp.email',
  'tempail.com',
  'emailondeck.com',
  'burnermail.io',
  'getairmail.com',
  'inboxbear.com',
  'mailcatch.com',
  'mailsac.com',
  'moakt.com',
  'moakt.ws',
  'harakirimail.com',
  'dropmail.me',
  'incognitomail.org',
  'incognitomail.com',
  'spamgourmet.com',
  'spambox.us',
  'spamfree24.org',
  'tempr.email',
  'discard.email',
  'mailtemp.info',
  'crazymailing.com',
  'fakemailgenerator.com',
  'emailfake.com',
  'generator.email',
  'tempinbox.com',
  '33mail.com',
  'anonbox.net',
  'binkmail.com',
  'bobmail.info',
  'chammy.info',
  'devnullmail.com',
  'dodgeit.com',
  'e4ward.com',
  'filzmail.com',
  'haltospam.com',
  'klzlk.com',
  'kurzepost.de',
  'letthemeatspam.com',
  'mail-temporaire.fr',
  'mailexpire.com',
  'mailforspam.com',
  'mailin8r.com',
  'mailinator2.com',
  'mailmetrash.com',
  'mailmoat.com',
  'mailnull.com',
  'mailshell.com',
  'mailsiphon.com',
  'mailzilla.com',
  'mt2014.com',
  'mt2015.com',
  'mytrashmail.com',
  'nervmich.net',
  'nobulk.com',
  'noclickemail.com',
  'nogmailspam.info',
  'nomail.xl.cx',
  'nospam.ze.tc',
  'nospamfor.us',
  'nowmymail.com',
  'objectmail.com',
  'obobbo.com',
  'oneoffemail.com',
  'pookmail.com',
  'proxymail.eu',
  'rcpt.at',
  'recode.me',
  'rtrtr.com',
  'safe-mail.net',
  'safetymail.info',
  'sandelf.de',
  'saynotospams.com',
  'selfdestructingmail.com',
  'sendspamhere.com',
  'shiftmail.com',
  'skeefmail.com',
  'slopsbox.com',
  'smellfear.com',
  'snakemail.com',
  'sneakemail.com',
  'sogetthis.com',
  'soodonims.com',
  'spambog.com',
  'spambog.de',
  'spambog.ru',
  'spamcero.com',
  'spamex.com',
  'spamherelots.com',
  'spamhereplease.com',
  'spamhole.com',
  'spaml.com',
  'spaml.de',
  'spammotel.com',
  'spamobox.com',
  'spamslicer.com',
  'spamspot.com',
  'spamthis.co.uk',
  'superrito.com',
  'suremail.info',
  'teleworm.us',
  'tempemail.biz',
  'tempemail.com',
  'tempemail.net',
  'tempomail.fr',
  'temporaryemail.net',
  'temporaryinbox.com',
  'thanksnospam.info',
  'thisisnotmyrealemail.com',
  'tradermail.info',
  'trash2009.com',
  'trashdevil.com',
  'trashemail.de',
  'trbvm.com',
  'tyldd.com',
  'uggsrock.com',
  'upliftnow.com',
  'venompen.com',
  'veryrealemail.com',
  'viditag.com',
  'viewcastmedia.com',
  'webm4il.info',
  'wegwerfadresse.de',
  'wegwerfemail.de',
  'wegwerfmail.de',
  'wegwerfmail.net',
  'wegwerfmail.org',
  'wh4f.org',
  'whyspam.me',
  'willselfdestruct.com',
  'wuzup.net',
  'wuzupmail.net',
  'zippymail.info',
  // Reserved / placeholder / test / fake domains
  'example.com',
  'example.org',
  'example.net',
  'example.ir',
  'test.com',
  'test.org',
  'test.net',
  'test.ir',
  'invalid.com',
  'invalid.org',
  'invalid.net',
  'localhost',
  'localhost.localdomain',
  'localdomain',
  'local',
  'fake.com',
  'fake.ir',
  'fakeemail.com',
  'asdf.com',
  'qwerty.com',
  'nomail.com',
  'noemail.com',
  'none.com',
  'null.com',
  'aaa.com',
  'abc.com',
  'xyz.invalid',
]);

/**
 * Common typos in major consumer & MAPNA corporate domains mapped to the intended domain.
 */
export const EMAIL_DOMAIN_TYPO_SUGGESTIONS: Readonly<Record<string, string>> = Object.freeze({
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmali.com': 'gmail.com',
  'gimail.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'gmail.cmo': 'gmail.com',
  'gmail.ir': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'yaoo.com': 'yahoo.com',
  'yhaoo.com': 'yahoo.com',
  'yahoo.co': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yahoo.cm': 'yahoo.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outloook.com': 'outlook.com',
  'otulook.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'outlook.co': 'outlook.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmai.com': 'hotmail.com',
  'hotamil.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'hotmail.co': 'hotmail.com',
  'icoud.com': 'icloud.com',
  'iclod.com': 'icloud.com',
  'iclould.com': 'icloud.com',
  'icloud.con': 'icloud.com',
  'protonmial.com': 'protonmail.com',
  'protonmal.com': 'protonmail.com',
  'mapnagrup.com': 'mapnagroup.com',
  'mapnagrop.com': 'mapnagroup.com',
  'mapngroup.com': 'mapnagroup.com',
  'mapangroup.com': 'mapnagroup.com',
  'mapnagroup.co': 'mapnagroup.com',
  'mapnagroup.con': 'mapnagroup.com',
  'mapnagroup.cm': 'mapnagroup.com',
  'mapnagroup.ir': 'mapnagroup.com',
});

export function normalizeEmailInput(raw: string | undefined | null): string {
  return normalizeDigits(String(raw || '')).trim().toLowerCase();
}

export function isPreferredCorporateDomain(domain: string): boolean {
  const clean = domain.trim().toLowerCase();
  return (
    clean === PREFERRED_CORPORATE_ROOT_DOMAIN ||
    clean.endsWith(`.${PREFERRED_CORPORATE_ROOT_DOMAIN}`)
  );
}

export function isDisposableOrFakeDomain(domain: string): boolean {
  const clean = domain.trim().toLowerCase();
  if (!clean) return true;
  if (DISPOSABLE_AND_FAKE_EMAIL_DOMAINS.has(clean)) return true;
  const parts = clean.split('.');
  // Check parent suffixes (e.g., sub.mailinator.com -> mailinator.com)
  for (let i = 1; i < parts.length; i += 1) {
    const suffix = parts.slice(i).join('.');
    if (DISPOSABLE_AND_FAKE_EMAIL_DOMAINS.has(suffix)) {
      return true;
    }
  }
  return false;
}

const LOCAL_PART_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD_REGEX = /^[a-z]{2,24}$/;

/**
 * Strict, deterministic email validator used identically on frontend and backend.
 * - Normalizes whitespace, case, and Persian/Arabic digits
 * - Enforces strict syntax (single @, valid local part, valid domain labels, TLD >= 2 letters, no consecutive dots)
 * - Detects and flags preferred corporate MAPNA emails (@mapnagroup.com & subdomains)
 * - Rejects disposable, temporary, fake, and placeholder domains
 * - Rejects common typos with an actionable Persian/English suggestion
 */
export function validateEmailAddress(raw: string | undefined | null): EmailValidationResult {
  const normalized = normalizeEmailInput(raw);

  if (!normalized) {
    return {
      valid: false,
      normalized: '',
      localPart: '',
      domain: '',
      isPreferredCorporate: false,
      code: 'EMPTY',
      errorFa: 'وارد کردن نشانی ایمیل الزامی است.',
      errorEn: 'Email address is required.',
    };
  }

  if (normalized.length > 160 || /\s/.test(normalized)) {
    return {
      valid: false,
      normalized,
      localPart: '',
      domain: '',
      isPreferredCorporate: false,
      code: 'INVALID_SYNTAX',
      errorFa: 'فرمت نشانی ایمیل نامعتبر است (فاصله یا طول غیرمجاز).',
      errorEn: 'Invalid email format (contains spaces or exceeds max length).',
    };
  }

  const atParts = normalized.split('@');
  if (atParts.length !== 2) {
    return {
      valid: false,
      normalized,
      localPart: '',
      domain: '',
      isPreferredCorporate: false,
      code: 'INVALID_SYNTAX',
      errorFa: 'نشانی ایمیل معتبر وارد کنید (باید شامل دقیقاً یک علامت @ باشد).',
      errorEn: 'Enter a valid email address containing exactly one @ symbol.',
    };
  }

  const [localPart, domain] = atParts;

  if (
    !localPart ||
    localPart.length > 64 ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    !LOCAL_PART_REGEX.test(localPart)
  ) {
    return {
      valid: false,
      normalized,
      localPart,
      domain,
      isPreferredCorporate: false,
      code: 'INVALID_SYNTAX',
      errorFa: 'بخش نام کاربری ایمیل (پیش از @) نامعتبر است.',
      errorEn: 'The local part of the email address (before @) is invalid.',
    };
  }

  // Catch bare localhost / reserved single-label hosts before syntax error for clearer feedback
  if (DISPOSABLE_AND_FAKE_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      normalized,
      localPart,
      domain,
      isPreferredCorporate: false,
      code: 'DISPOSABLE_DOMAIN',
      errorFa: 'استفاده از ایمیل‌های موقت، یک‌بارمصرف یا غیرواقعی مجاز نیست. لطفاً ایمیل سازمانی یا شخصی معتبر وارد کنید.',
      errorEn: 'Disposable, temporary, or placeholder email addresses are not allowed.',
    };
  }

  if (
    !domain ||
    domain.length > 253 ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return {
      valid: false,
      normalized,
      localPart,
      domain,
      isPreferredCorporate: false,
      code: 'INVALID_SYNTAX',
      errorFa: 'دامنه ایمیل واردشده معتبر نیست.',
      errorEn: 'The email domain is invalid.',
    };
  }

  const labels = domain.split('.');
  if (labels.length < 2) {
    return {
      valid: false,
      normalized,
      localPart,
      domain,
      isPreferredCorporate: false,
      code: 'INVALID_SYNTAX',
      errorFa: 'دامنه ایمیل باید شامل پسوند معتبر باشد (مانند mapnagroup.com یا gmail.com).',
      errorEn: 'Email domain must include a valid top-level domain (e.g., mapnagroup.com or gmail.com).',
    };
  }

  const tld = labels[labels.length - 1];
  if (!TLD_REGEX.test(tld) || !labels.every((label) => DOMAIN_LABEL_REGEX.test(label))) {
    return {
      valid: false,
      normalized,
      localPart,
      domain,
      isPreferredCorporate: false,
      code: 'INVALID_SYNTAX',
      errorFa: 'ساختار دامنه ایمیل نامعتبر است. لطفاً نشانی ایمیل را بررسی کنید.',
      errorEn: 'Invalid email domain structure. Please check the email address.',
    };
  }

  // Check common typos before allowing submission
  const typoSuggestion = EMAIL_DOMAIN_TYPO_SUGGESTIONS[domain];
  if (typoSuggestion) {
    const suggestedEmail = `${localPart}@${typoSuggestion}`;
    return {
      valid: false,
      normalized,
      localPart,
      domain,
      isPreferredCorporate: false,
      code: 'DOMAIN_TYPO',
      suggestedDomain: typoSuggestion,
      suggestedEmail,
      errorFa: `دامنه «${domain}» احتمالاً اشتباه تایپ شده است. آیا منظور شما «${suggestedEmail}» بود؟`,
      errorEn: `Domain "${domain}" looks like a typo. Did you mean "${suggestedEmail}"?`,
    };
  }

  // Block disposable / fake / placeholder domains (and subdomains)
  if (isDisposableOrFakeDomain(domain)) {
    return {
      valid: false,
      normalized,
      localPart,
      domain,
      isPreferredCorporate: false,
      code: 'DISPOSABLE_DOMAIN',
      errorFa: 'استفاده از ایمیل‌های موقت، یک‌بارمصرف یا آزمایشی مجاز نیست. لطفاً ایمیل سازمانی یا شخصی معتبر وارد کنید.',
      errorEn: 'Disposable, temporary, or placeholder email domains are not permitted.',
    };
  }

  const isPreferredCorporate = isPreferredCorporateDomain(domain);
  const category: EmailDomainCategory = isPreferredCorporate
    ? 'corporate_preferred'
    : WELL_KNOWN_VALID_EMAIL_DOMAINS.has(domain)
      ? 'personal_known'
      : 'organizational';

  return {
    valid: true,
    normalized,
    localPart,
    domain,
    isPreferredCorporate,
    category,
  };
}
