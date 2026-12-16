import {
  detectEmailDomainTypo,
  evaluatePasswordStrength,
  isAllowedEmailDomain,
  isDisposableEmail,
  isTrustedEmail,
  isValidLatinFullName,
  isValidStrictEmail,
  normalizeIranMobile,
  SELF_REQUESTABLE_ROLES,
  type SelfRequestableRole,
  sanitizeIranMobileInput,
  toLatinDigits,
  toPersianDigits,
  validatePersianFullName,
} from '@samaan/shared';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Info,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  type ClipboardEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppModal,
  CodePill,
  FormField,
  GlassCard,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import {
  ApiClientError,
  type CaptchaResponseDto,
  type PublicProjectOptionDto,
} from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';

export interface RegisterFlowProps {
  onBackToLogin: () => void;
}

type RegisterStep = 'form' | 'otp' | 'pending';
type RegisterFieldKey =
  | 'fullNameFa'
  | 'fullNameEn'
  | 'mobile'
  | 'email'
  | 'password'
  | 'passwordConfirm'
  | 'inviteCode'
  | 'captcha'
  | 'terms';

type RegisterFieldErrors = Partial<Record<RegisterFieldKey, string>>;

const OTP_SLOTS = [0, 1, 2, 3, 4, 5] as const;

const FIELD_ELEMENT_IDS: Record<RegisterFieldKey, string> = {
  fullNameFa: 'reg-name-fa',
  fullNameEn: 'reg-name-en',
  mobile: 'reg-mobile',
  email: 'reg-email',
  password: 'reg-password',
  passwordConfirm: 'reg-password-confirm',
  inviteCode: 'reg-invite-code',
  captcha: 'reg-captcha',
  terms: 'reg-terms',
};

const FIELD_ORDER: readonly RegisterFieldKey[] = [
  'fullNameFa',
  'fullNameEn',
  'mobile',
  'email',
  'password',
  'passwordConfirm',
  'inviteCode',
  'captcha',
  'terms',
];

function scrollToFirstError(errors: RegisterFieldErrors): void {
  if (typeof document === 'undefined') return;
  for (const key of FIELD_ORDER) {
    if (errors[key]) {
      const el = document.getElementById(FIELD_ELEMENT_IDS[key]);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus?.();
      }
      return;
    }
  }
}

export function RegisterFlow({ onBackToLogin }: RegisterFlowProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { num, effectiveDigits } = useFormat();
  const lang = prefs.language;

  const [step, setStep] = useState<RegisterStep>('form');
  const [projects, setProjects] = useState<PublicProjectOptionDto[]>([]);
  const [captcha, setCaptcha] = useState<CaptchaResponseDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});

  // Step 1 fields
  const [fullNameFa, setFullNameFa] = useState('');
  const [fullNameEn, setFullNameEn] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [jobTitle, setJobTitle] = useState('');
  const [organizationText, setOrganizationText] = useState('');
  const [useInviteMode, setUseInviteMode] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [requestedRole, setRequestedRole] = useState<SelfRequestableRole>('specialist');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [terms, setTerms] = useState(false);
  const [termsModalOpen, setTermsModalOpen] = useState(false);

  // Step 2 OTP state
  const [otpTarget, setOtpTarget] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Step 3 pending summary
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [registeredBadge, setRegisteredBadge] = useState(false);

  const clearFieldError = useCallback((key: RegisterFieldKey) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const loadCaptcha = useCallback(async () => {
    try {
      const c = await samaanApi.getCaptcha();
      setCaptcha(c);
      setCaptchaAnswer('');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadCaptcha();
    void samaanApi
      .getPublicProjects()
      .then((res) => {
        setProjects(res.projects);
        if (res.projects[0]) {
          setProjectId((prev) => prev || res.projects[0]?.id || '');
        }
      })
      .catch(() => undefined);
  }, [loadCaptcha]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setResendCooldown((v) => v - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const trimmedEmail = email.trim();
  const normalizedMobile = normalizeIranMobile(mobile);
  const displayedMobile = effectiveDigits === 'fa' ? toPersianDigits(mobile) : mobile;
  const displayedCaptcha =
    effectiveDigits === 'fa' ? toPersianDigits(captchaAnswer) : captchaAnswer;

  const emailInvalidFormat = trimmedEmail.length > 0 && !isValidStrictEmail(trimmedEmail);
  const emailDisposable =
    trimmedEmail.length > 3 && !emailInvalidFormat && isDisposableEmail(trimmedEmail);
  const emailTypoSuggestion =
    trimmedEmail.length > 3 && !emailInvalidFormat && !emailDisposable
      ? detectEmailDomainTypo(trimmedEmail)
      : null;
  const emailUnallowedDomain =
    trimmedEmail.length > 3 &&
    !emailInvalidFormat &&
    !emailDisposable &&
    !emailTypoSuggestion &&
    !isAllowedEmailDomain(trimmedEmail);
  const emailMapnaTrusted =
    trimmedEmail.length > 3 &&
    !emailInvalidFormat &&
    !emailDisposable &&
    !emailTypoSuggestion &&
    isTrustedEmail(trimmedEmail);

  const nameFaStatus = validatePersianFullName(fullNameFa);
  const nameFaLiveError =
    nameFaStatus === 'invalid_chars'
      ? t('auth.validationFullNamePersianOnly')
      : nameFaStatus === 'too_short'
        ? t('auth.validationFullNameTooShort')
        : undefined;
  const nameEnLiveInvalid = fullNameEn.trim().length > 0 && !isValidLatinFullName(fullNameEn);

  const strength = evaluatePasswordStrength(password, {
    mobile: normalizedMobile ?? undefined,
    email: trimmedEmail || undefined,
  });

  const getStrengthLabel = (): string => {
    if (password.length < 10) return t('auth.strengthTooShort');
    if (strength.reasons.includes('common_password')) return t('auth.strengthCommon');
    if (
      strength.reasons.includes('contains_mobile') ||
      strength.reasons.includes('contains_email')
    ) {
      return t('auth.strengthContainsPersonal');
    }
    if (strength.score <= 1) return t('auth.strengthWeak');
    if (strength.score === 2) return t('auth.strengthFair');
    if (strength.score === 3) return t('auth.strengthGood');
    return t('auth.strengthStrong');
  };

  const validateAllFields = (): RegisterFieldErrors => {
    const errs: RegisterFieldErrors = {};

    const faCheck = validatePersianFullName(fullNameFa);
    if (faCheck === 'empty' || faCheck === 'invalid_chars') {
      errs.fullNameFa = t('auth.validationFullNamePersianOnly');
    } else if (faCheck === 'too_short') {
      errs.fullNameFa = t('auth.validationFullNameTooShort');
    }
    if (fullNameEn.trim() && !isValidLatinFullName(fullNameEn)) {
      errs.fullNameEn = t('auth.validationFullNameEnLatinOnly');
    }
    if (!normalizedMobile) {
      errs.mobile = t('auth.validationMobileRequired');
    }
    if (trimmedEmail.length > 0) {
      if (!isValidStrictEmail(trimmedEmail)) {
        errs.email = t('auth.invalidEmailError');
      } else if (isDisposableEmail(trimmedEmail)) {
        errs.email = t('auth.disposableEmailError');
      } else if (detectEmailDomainTypo(trimmedEmail)) {
        errs.email = t('auth.emailTypoWarning', {
          suggestion: detectEmailDomainTypo(trimmedEmail) ?? '',
        });
      } else if (!isAllowedEmailDomain(trimmedEmail)) {
        errs.email = t('auth.unallowedEmailDomainError');
      }
    }
    if (password.length < 10) {
      errs.password = t('auth.strengthTooShort');
    } else if (strength.reasons.includes('common_password')) {
      errs.password = t('auth.strengthCommon');
    } else if (
      strength.reasons.includes('contains_mobile') ||
      strength.reasons.includes('contains_email')
    ) {
      errs.password = t('auth.strengthContainsPersonal');
    }
    if (!passwordConfirm || password !== passwordConfirm) {
      errs.passwordConfirm = t('auth.validationPasswordMismatch');
    }
    if (useInviteMode) {
      const cleanInv = inviteCode.trim();
      if (cleanInv.length < 6 || !/^[A-Za-z0-9-]+$/.test(cleanInv)) {
        errs.inviteCode = t('auth.validationInviteRequired');
      }
    }
    if (!toLatinDigits(captchaAnswer).trim()) {
      errs.captcha = t('auth.validationCaptchaRequired');
    }
    if (!terms) {
      errs.terms = t('auth.validationTermsRequired');
    }

    return errs;
  };

  const mapServerErrors = (err: ApiClientError): RegisterFieldErrors => {
    const mapped: RegisterFieldErrors = {};
    if (err.code === 'DISPOSABLE_EMAIL_REJECTED') {
      mapped.email = t('auth.disposableEmailError');
    } else if (err.code === 'EMAIL_DOMAIN_NOT_ALLOWED' || err.code === 'EMAIL_DOMAIN_NO_MX') {
      mapped.email = t('auth.unallowedEmailDomainError');
    } else if (err.code === 'INVALID_EMAIL_FORMAT') {
      mapped.email = t('auth.invalidEmailError');
    } else if (err.code === 'EMAIL_ALREADY_EXISTS' || err.code === 'DUPLICATE_EMAIL') {
      mapped.email = err.message;
    } else if (err.code === 'MOBILE_ALREADY_EXISTS' || err.code === 'DUPLICATE_MOBILE') {
      mapped.mobile = err.message;
    } else if (err.code === 'CAPTCHA_INVALID' || err.code === 'CAPTCHA_EXPIRED') {
      mapped.captcha = t('auth.validationCaptchaInvalid');
    } else if (err.code === 'INVITE_INVALID' || err.code === 'INVITE_EXPIRED') {
      mapped.inviteCode = err.message;
    }

    if (err.details && typeof err.details === 'object' && 'fieldErrors' in err.details) {
      const fe = (err.details as { fieldErrors?: Record<string, string[] | undefined> })
        .fieldErrors;
      if (fe) {
        if (fe.full_name_fa?.length) mapped.fullNameFa = t('auth.validationFullNamePersianOnly');
        if (fe.full_name_en?.length) mapped.fullNameEn = t('auth.validationFullNameEnLatinOnly');
        if (fe.mobile?.length) mapped.mobile = t('auth.validationMobileRequired');
        if (fe.email?.length) mapped.email = t('auth.invalidEmailError');
        if (fe.password?.length) mapped.password = t('auth.strengthTooShort');
        if (fe.password_confirm?.length)
          mapped.passwordConfirm = t('auth.validationPasswordMismatch');
        if (fe.invite_code?.length) mapped.inviteCode = t('auth.validationInviteRequired');
        if (fe.captcha_answer?.length) mapped.captcha = t('auth.validationCaptchaInvalid');
      }
    }
    return mapped;
  };

  const handleRegisterSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);

    const validationErrors = validateAllFields();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      scrollToFirstError(validationErrors);
      return;
    }

    if (!captcha) {
      await loadCaptcha();
      return;
    }

    setSubmitting(true);
    try {
      const res = await samaanApi.register({
        full_name_fa: fullNameFa.trim(),
        full_name_en: fullNameEn.trim() || undefined,
        mobile: normalizedMobile ?? mobile,
        email: trimmedEmail || undefined,
        password,
        password_confirm: passwordConfirm,
        job_title: jobTitle.trim() || (lang === 'fa' ? 'کارشناس انبار' : 'Warehouse Specialist'),
        organization_text:
          organizationText.trim() || (lang === 'fa' ? 'مپنا توسعه یک' : 'MAPNA MD1'),
        project_id: useInviteMode ? undefined : projectId || projects[0]?.id,
        invite_code: useInviteMode ? inviteCode.trim() : undefined,
        requested_role: requestedRole,
        terms: true,
        captcha_id: captcha.captcha_id,
        captcha_answer: toLatinDigits(captchaAnswer).trim(),
      });

      setRegisteredEmail(res.user.email);
      setRegisteredBadge(res.user.trusted_email_badge);

      if (res.verification_required) {
        setOtpTarget(res.user.email ?? res.user.mobile);
        setDevOtpHint(res.dev_otp_hint ?? null);
        setOtpDigits(['', '', '', '', '', '']);
        setResendCooldown(30);
        setStep('otp');
        window.setTimeout(() => otpRefs.current[0]?.focus(), 60);
      } else {
        setStep('pending');
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        const mapped = mapServerErrors(err);
        if (Object.keys(mapped).length > 0) {
          setFieldErrors(mapped);
          scrollToFirstError(mapped);
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg(t('auth.validationFixHighlighted'));
      }
      await loadCaptcha();
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpDigitChange = (index: number, rawVal: string) => {
    const clean = toLatinDigits(rawVal).replace(/\D/g, '');
    if (!clean) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }
    const digit = clean.slice(-1);
    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = digit;
      return next;
    });
    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const pasted = toLatinDigits(event.clipboardData.getData('text'))
      .replace(/\D/g, '')
      .slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i] ?? '';
    }
    setOtpDigits(next);
    const focusIdx = Math.min(5, pasted.length);
    otpRefs.current[focusIdx]?.focus();
  };

  const handleVerifyOtp = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    const code = otpDigits.join('');
    if (code.length !== 6) {
      setErrorMsg(t('auth.validationOtpIncomplete'));
      return;
    }

    setSubmitting(true);
    try {
      await samaanApi.verifyOtp({
        target: otpTarget,
        code,
        purpose: 'registration',
      });
      setStep('pending');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'OTP invalid');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || !otpTarget) return;
    try {
      const res = await samaanApi.sendOtp({
        target: otpTarget,
        channel: otpTarget.includes('@') ? 'email' : 'sms',
        purpose: 'registration',
      });
      if (res.dev_otp_hint) setDevOtpHint(res.dev_otp_hint);
      setResendCooldown(30);
    } catch {
      // ignore
    }
  };

  if (step === 'otp') {
    return (
      <form
        noValidate
        onSubmit={(e) => void handleVerifyOtp(e)}
        className="flex flex-col gap-4"
        data-testid="register-otp-step"
      >
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span className="surface-inset flex h-12 w-12 items-center justify-center rounded-2xl text-accent">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </span>
          <h2 className="text-lg font-extrabold text-fg">{t('auth.otpTitle')}</h2>
          <p className="text-xs leading-relaxed text-muted">{t('auth.otpSubtitle')}</p>
          <CodePill code={otpTarget} tone="accent" />
        </div>

        {devOtpHint ? (
          <GlassCard
            variant="inset"
            data-testid="dev-otp-hint"
            className="flex items-center justify-between gap-2 border-accent/40 px-3 py-2 text-xs"
          >
            <span className="font-semibold text-fg">{t('auth.otpDevHintTitle')}</span>
            <CodePill code={devOtpHint} tone="accent" />
          </GlassCard>
        ) : null}

        <div dir="ltr" className="flex items-center justify-center gap-1.5 py-2 sm:gap-2">
          {OTP_SLOTS.map((slot) => (
            <input
              key={`otp-slot-${slot}`}
              ref={(el) => {
                otpRefs.current[slot] = el;
              }}
              data-testid={`otp-digit-${slot}`}
              type="text"
              inputMode="numeric"
              maxLength={1}
              value={otpDigits[slot] ?? ''}
              onPaste={handleOtpPaste}
              onChange={(e) => handleOtpDigitChange(slot, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !otpDigits[slot] && slot > 0) {
                  otpRefs.current[slot - 1]?.focus();
                }
              }}
              aria-label={`OTP ${slot + 1}`}
              className="surface-inset h-11 w-10 rounded-xl text-center text-lg font-bold tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-accent sm:h-12 sm:w-11"
            />
          ))}
        </div>

        {errorMsg ? (
          <p
            role="alert"
            className="rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
          >
            {errorMsg}
          </p>
        ) : null}

        <AppButton
          type="submit"
          variant="primary"
          size="md"
          data-testid="otp-verify-submit"
          disabled={submitting || otpDigits.join('').length !== 6}
          className="w-full"
        >
          {t('auth.otpVerifyButton')}
        </AppButton>

        <div className="flex items-center justify-between gap-2 text-xs">
          <AppButton
            variant="ghost"
            size="sm"
            disabled={resendCooldown > 0}
            onClick={() => void handleResendOtp()}
          >
            {resendCooldown > 0
              ? t('auth.otpResendWait', { seconds: num(resendCooldown) })
              : t('auth.otpResend')}
          </AppButton>
          <AppButton variant="ghost" size="sm" onClick={onBackToLogin}>
            {t('auth.backToLogin')}
          </AppButton>
        </div>
      </form>
    );
  }

  if (step === 'pending') {
    return (
      <div
        data-testid="registration-pending-view"
        className="flex flex-col items-center gap-4 py-3 text-center"
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[rgb(var(--status-warning-rgb)/0.16)] text-warning">
          <Clock className="h-7 w-7" aria-hidden="true" />
        </span>
        <StatusBadge tone="pending" label={t('auth.pendingStatusBadge')} />
        <h2 className="text-lg font-extrabold text-fg">{t('auth.pendingTitle')}</h2>
        <p className="max-w-md text-xs leading-relaxed text-muted">{t('auth.pendingSubtitle')}</p>

        {registeredBadge ? (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[rgb(var(--status-warning-rgb)/0.45)] bg-[rgb(var(--status-warning-rgb)/0.14)] px-3 py-1 text-xs font-bold text-warning">
            <Award className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('auth.mapnaTrustedBadge')}</span>
          </div>
        ) : null}

        {registeredEmail ? <CodePill code={registeredEmail} /> : null}

        <AppButton
          variant="primary"
          size="md"
          data-testid="pending-back-to-login"
          onClick={onBackToLogin}
          className="mt-2 w-full"
        >
          {t('auth.backToLogin')}
        </AppButton>
      </div>
    );
  }

  const nameFaError = fieldErrors.fullNameFa ?? nameFaLiveError;
  const nameEnError =
    fieldErrors.fullNameEn ??
    (nameEnLiveInvalid ? t('auth.validationFullNameEnLatinOnly') : undefined);
  const mobileError =
    fieldErrors.mobile ??
    (mobile.length > 0 && !normalizedMobile ? t('auth.mobileInvalidError') : undefined);
  const emailError =
    fieldErrors.email ??
    (emailInvalidFormat
      ? t('auth.invalidEmailError')
      : emailDisposable
        ? t('auth.disposableEmailError')
        : emailUnallowedDomain
          ? t('auth.unallowedEmailDomainError')
          : undefined);
  const emailErrorTestId = emailDisposable
    ? 'disposable-email-error'
    : emailError
      ? 'reg-email-error'
      : undefined;
  const confirmError =
    fieldErrors.passwordConfirm ??
    (passwordConfirm.length > 0 && password !== passwordConfirm
      ? t('auth.passwordMismatchError')
      : undefined);

  return (
    <form
      noValidate
      onSubmit={(e) => void handleRegisterSubmit(e)}
      className="flex flex-col gap-3"
      data-testid="register-form"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField
          label={t('auth.fullNameFaLabel')}
          htmlFor="reg-name-fa"
          required
          error={nameFaError}
          errorTestId={nameFaError ? 'reg-name-fa-error' : undefined}
        >
          <TextInput
            id="reg-name-fa"
            data-testid="reg-name-fa"
            normalize="text"
            value={fullNameFa}
            onChange={(e) => {
              setFullNameFa(e.target.value);
              clearFieldError('fullNameFa');
            }}
            onNormalizedChange={setFullNameFa}
            aria-invalid={Boolean(nameFaError)}
            className={nameFaError ? 'border-danger' : ''}
          />
        </FormField>

        <FormField
          label={t('auth.fullNameEnLabel')}
          htmlFor="reg-name-en"
          error={nameEnError}
          errorTestId={nameEnError ? 'reg-name-en-error' : undefined}
        >
          <TextInput
            id="reg-name-en"
            data-testid="reg-name-en"
            dir="ltr"
            value={fullNameEn}
            onChange={(e) => {
              setFullNameEn(e.target.value);
              clearFieldError('fullNameEn');
            }}
            aria-invalid={Boolean(nameEnError)}
            className={`text-left ${nameEnError ? 'border-danger' : ''}`.trim()}
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField
          label={t('auth.mobileLabel')}
          htmlFor="reg-mobile"
          required
          error={mobileError}
          errorTestId={mobileError ? 'reg-mobile-error' : undefined}
          hint={
            normalizedMobile ? (
              <span className="inline-flex items-center gap-1 text-success">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <bdi dir="ltr" className="tabular-nums font-semibold">
                  {effectiveDigits === 'fa' ? toPersianDigits(normalizedMobile) : normalizedMobile}
                </bdi>
              </span>
            ) : undefined
          }
        >
          <TextInput
            id="reg-mobile"
            data-testid="reg-mobile"
            dir="ltr"
            inputMode="numeric"
            maxLength={14}
            value={displayedMobile}
            onChange={(e) => {
              const sanitized = sanitizeIranMobileInput(e.target.value);
              setMobile(sanitized);
              clearFieldError('mobile');
            }}
            onBlur={() => {
              if (normalizedMobile) setMobile(normalizedMobile);
            }}
            placeholder={effectiveDigits === 'fa' ? '۰۹۱۲۳۴۵۶۷۸۹' : '09123456789'}
            aria-invalid={Boolean(mobileError)}
            className={`text-left ${mobileError ? 'border-danger' : ''}`.trim()}
          />
        </FormField>

        <FormField
          label={t('auth.emailLabel')}
          htmlFor="reg-email"
          error={emailError}
          errorTestId={emailErrorTestId}
        >
          <TextInput
            id="reg-email"
            data-testid="reg-email"
            type="text"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            dir="ltr"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearFieldError('email');
            }}
            placeholder="name@mapnagroup.com"
            aria-invalid={Boolean(emailError)}
            className={`text-left ${emailError ? 'border-danger' : ''}`.trim()}
          />
          {emailTypoSuggestion ? (
            <div
              data-testid="email-typo-warning"
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--status-warning-rgb)/0.45)] bg-[rgb(var(--status-warning-rgb)/0.14)] px-2.5 py-1 text-[11px] font-semibold text-warning"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('auth.emailTypoWarning', { suggestion: emailTypoSuggestion })}</span>
            </div>
          ) : null}
          {emailMapnaTrusted ? (
            <div
              data-testid="mapna-trusted-badge"
              className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-[rgb(var(--status-warning-rgb)/0.45)] bg-[rgb(var(--status-warning-rgb)/0.14)] px-2.5 py-0.5 text-[11px] font-bold text-warning"
            >
              <Award className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('auth.mapnaTrustedBadge')}</span>
            </div>
          ) : null}
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField
          label={t('auth.passwordLabel')}
          htmlFor="reg-password"
          required
          error={fieldErrors.password}
          errorTestId={fieldErrors.password ? 'reg-password-error' : undefined}
        >
          <div className="relative" dir="ltr">
            <TextInput
              id="reg-password"
              data-testid="reg-password"
              dir="ltr"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError('password');
              }}
              aria-invalid={Boolean(fieldErrors.password)}
              className={`pl-3.5 pr-10 text-left ${fieldErrors.password ? 'border-danger' : ''}`.trim()}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted hover:text-fg"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {password.length > 0 ? (
            <div className="mt-1 flex flex-col gap-1">
              <div className="grid grid-cols-4 gap-1">
                {[1, 2, 3, 4].map((lvl) => (
                  <span
                    key={lvl}
                    className={`h-1 rounded-full ${
                      strength.score >= lvl
                        ? strength.score >= 3
                          ? 'bg-success'
                          : strength.score === 2
                            ? 'bg-warning'
                            : 'bg-danger'
                        : 'bg-line'
                    }`}
                  />
                ))}
              </div>
              <span
                data-testid="password-strength-label"
                className="text-[11px] font-medium text-muted"
              >
                {getStrengthLabel()}
              </span>
            </div>
          ) : null}
        </FormField>

        <FormField
          label={t('auth.passwordConfirmLabel')}
          htmlFor="reg-password-confirm"
          required
          error={confirmError}
          errorTestId={confirmError ? 'reg-password-confirm-error' : undefined}
        >
          <div className="relative" dir="ltr">
            <TextInput
              id="reg-password-confirm"
              data-testid="reg-password-confirm"
              dir="ltr"
              type={showPasswordConfirm ? 'text' : 'password'}
              value={passwordConfirm}
              onChange={(e) => {
                setPasswordConfirm(e.target.value);
                clearFieldError('passwordConfirm');
              }}
              aria-invalid={Boolean(confirmError)}
              className={`pl-3.5 pr-10 text-left ${confirmError ? 'border-danger' : ''}`.trim()}
            />
            <button
              type="button"
              data-testid="toggle-reg-password-confirm"
              onClick={() => setShowPasswordConfirm((v) => !v)}
              aria-label={showPasswordConfirm ? t('auth.hidePassword') : t('auth.showPassword')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-muted hover:text-fg"
            >
              {showPasswordConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label={t('auth.jobTitleLabel')} htmlFor="reg-job-title">
          <TextInput
            id="reg-job-title"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            placeholder={lang === 'fa' ? 'کارشناس کنترل مواد' : 'Material Specialist'}
          />
        </FormField>

        <FormField label={t('auth.organizationLabel')} htmlFor="reg-org">
          <TextInput
            id="reg-org"
            value={organizationText}
            onChange={(e) => setOrganizationText(e.target.value)}
            placeholder={lang === 'fa' ? 'مپنا توسعه یک' : 'MAPNA MD1'}
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {useInviteMode ? (
          <FormField
            label={t('auth.inviteCodeLabel')}
            htmlFor="reg-invite-code"
            required
            className="sm:col-span-2"
            error={fieldErrors.inviteCode}
            errorTestId={fieldErrors.inviteCode ? 'reg-invite-error' : undefined}
            hint={
              <span className="inline-flex items-center gap-1.5 text-info">
                <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t('auth.inviteCodeAutoHint')}</span>
              </span>
            }
          >
            <TextInput
              id="reg-invite-code"
              data-testid="reg-invite-code"
              dir="ltr"
              normalize="code"
              value={inviteCode}
              onChange={(e) => {
                setInviteCode(e.target.value);
                clearFieldError('inviteCode');
              }}
              onNormalizedChange={setInviteCode}
              placeholder="INV-NK-XXXXXXXX"
              aria-invalid={Boolean(fieldErrors.inviteCode)}
              className={`text-left ${fieldErrors.inviteCode ? 'border-danger' : ''}`.trim()}
            />
          </FormField>
        ) : (
          <>
            <FormField label={t('auth.projectLabel')} htmlFor="reg-project" required>
              <select
                id="reg-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="surface-inset min-h-[var(--control-h)] w-full truncate rounded-xl py-1.5 pe-8 ps-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-surface text-fg">
                    {lang === 'fa'
                      ? p.name_fa
                      : p.code === 'NK'
                        ? 'Neka CCPP (NK)'
                        : `${p.name_en}`}
                  </option>
                ))}
              </select>
            </FormField>

            <FormField label={t('auth.requestedRoleLabel')} htmlFor="reg-role" required>
              <select
                id="reg-role"
                value={requestedRole}
                onChange={(e) => setRequestedRole(e.target.value as SelfRequestableRole)}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 py-1.5 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                {SELF_REQUESTABLE_ROLES.map((r) => (
                  <option key={r} value={r} className="bg-surface text-fg">
                    {t(`roles.${r}`)}
                  </option>
                ))}
              </select>
            </FormField>
          </>
        )}
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted">
        <input
          type="checkbox"
          data-testid="reg-invite-toggle"
          checked={useInviteMode}
          onChange={(e) => {
            setUseInviteMode(e.target.checked);
            clearFieldError('inviteCode');
          }}
          className="samaan-checkbox"
        />
        <span>{t('auth.inviteModeToggle')}</span>
      </label>

      {/* Local Bundled Math Captcha */}
      <div className="flex flex-col gap-1">
        <div
          className={`surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl p-2.5 sm:p-3 ${
            fieldErrors.captcha ? 'border-danger' : ''
          }`.trim()}
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted">{t('auth.captchaLabel')}:</span>
            <strong
              data-testid="captcha-question"
              data-question-en={captcha?.question_en ?? ''}
              className="text-sm font-extrabold tabular-nums text-fg"
            >
              {captcha ? (lang === 'fa' ? captcha.question_fa : captcha.question_en) : '...'}
            </strong>
            <AppButton
              variant="ghost"
              size="xs"
              onClick={() => void loadCaptcha()}
              aria-label={t('auth.captchaRefresh')}
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            />
          </div>
          <TextInput
            id="reg-captcha"
            data-testid="reg-captcha-answer"
            dir="ltr"
            inputMode="numeric"
            value={displayedCaptcha}
            onChange={(e) => {
              const clean = toLatinDigits(e.target.value).replace(/\D/g, '').slice(0, 4);
              setCaptchaAnswer(clean);
              clearFieldError('captcha');
            }}
            placeholder={t('auth.captchaPlaceholder')}
            aria-invalid={Boolean(fieldErrors.captcha)}
            className="w-28 text-center"
          />
        </div>
        {fieldErrors.captcha ? (
          <p
            role="alert"
            data-testid="reg-captcha-error"
            className="text-xs font-medium text-danger"
          >
            {fieldErrors.captcha}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex items-start gap-2 text-xs font-medium text-fg">
          <input
            id="reg-terms"
            data-testid="reg-terms"
            type="checkbox"
            checked={terms}
            onChange={(e) => {
              setTerms(e.target.checked);
              clearFieldError('terms');
            }}
            className="samaan-checkbox mt-0.5 shrink-0"
          />
          <span className="leading-relaxed">
            {t('auth.termsPrefix') ? (
              <label htmlFor="reg-terms" className="cursor-pointer">
                {t('auth.termsPrefix')}
              </label>
            ) : null}
            <button
              type="button"
              data-testid="open-terms-modal-btn"
              onClick={() => setTermsModalOpen(true)}
              className="cursor-pointer font-bold text-accent underline underline-offset-4 hover:opacity-85"
            >
              {t('auth.termsLinkText')}
            </button>
            {t('auth.termsSuffix') ? (
              <label htmlFor="reg-terms" className="cursor-pointer">
                {t('auth.termsSuffix')}
              </label>
            ) : null}
          </span>
        </div>
        {fieldErrors.terms ? (
          <p role="alert" data-testid="reg-terms-error" className="text-xs font-medium text-danger">
            {fieldErrors.terms}
          </p>
        ) : null}
      </div>

      {errorMsg ? (
        <p
          role="alert"
          data-testid="register-error"
          className="rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
        >
          {errorMsg}
        </p>
      ) : null}

      <AppButton
        type="submit"
        variant="primary"
        size="md"
        data-testid="register-submit"
        disabled={submitting || emailDisposable}
        className="w-full"
      >
        {submitting ? t('auth.registering') : t('auth.registerSubmit')}
      </AppButton>

      <AppModal
        open={termsModalOpen}
        onClose={() => setTermsModalOpen(false)}
        title={t('auth.termsModalTitle')}
        subtitle={t('auth.termsModalSubtitle')}
        size="md"
        testId="terms-policy-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setTermsModalOpen(false)}>
              {t('common.close')}
            </AppButton>
            <AppButton
              variant="primary"
              size="md"
              data-testid="accept-terms-btn"
              onClick={() => {
                setTerms(true);
                clearFieldError('terms');
                setTermsModalOpen(false);
              }}
              icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
            >
              {t('auth.termsAcceptButton')}
            </AppButton>
          </>
        }
      >
        <ol className="flex flex-col gap-2.5 text-xs leading-relaxed text-fg">
          {(t('auth.termsPoints', { returnObjects: true }) as string[]).map((point, idx) => (
            <li
              key={point.slice(0, 24)}
              className="surface-inset flex items-start gap-2.5 rounded-xl p-3"
            >
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--halo-1-rgb)/0.18)] text-[11px] font-extrabold tabular-nums text-accent">
                {num(idx + 1)}
              </span>
              <span>{point}</span>
            </li>
          ))}
        </ol>
      </AppModal>
    </form>
  );
}
