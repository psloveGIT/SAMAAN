import {
  evaluatePasswordStrength,
  isDisposableEmail,
  isTrustedEmail,
  normalizeIranMobile,
  SELF_REQUESTABLE_ROLES,
  type SelfRequestableRole,
  toLatinDigits,
  toPersianDigits,
} from '@samaan/shared';
import { Award, CheckCircle2, Clock, Eye, EyeOff, RefreshCw, ShieldCheck } from 'lucide-react';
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
const OTP_SLOTS = [0, 1, 2, 3, 4, 5] as const;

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
  const [terms, setTerms] = useState(true);

  // Step 2 OTP state
  const [otpTarget, setOtpTarget] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Step 3 pending summary
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [registeredBadge, setRegisteredBadge] = useState(false);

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

  const normalizedMobile = normalizeIranMobile(mobile);
  const displayedMobile = effectiveDigits === 'fa' ? toPersianDigits(mobile) : mobile;
  const emailDisposable = email.trim().length > 3 && isDisposableEmail(email);
  const emailMapnaTrusted = email.trim().length > 3 && !emailDisposable && isTrustedEmail(email);
  const strength = evaluatePasswordStrength(password, {
    mobile: normalizedMobile ?? undefined,
    email: email.trim() || undefined,
  });

  const strengthLabel =
    strength.score <= 1
      ? t('auth.strengthWeak')
      : strength.score === 2
        ? t('auth.strengthFair')
        : strength.score === 3
          ? t('auth.strengthGood')
          : t('auth.strengthStrong');

  const handleRegisterSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);

    if (!fullNameFa.trim()) {
      setErrorMsg(t('auth.validationFullNameRequired'));
      return;
    }
    if (emailDisposable) {
      setErrorMsg(t('auth.disposableEmailError'));
      return;
    }
    if (!normalizedMobile) {
      setErrorMsg(t('auth.validationMobileRequired'));
      return;
    }
    if (password.length < 10) {
      setErrorMsg(t('auth.validationPasswordTooShort'));
      return;
    }
    if (password !== passwordConfirm) {
      setErrorMsg(t('auth.validationPasswordMismatch'));
      return;
    }
    if (useInviteMode && !inviteCode.trim()) {
      setErrorMsg(t('auth.validationInviteRequired'));
      return;
    }
    if (!toLatinDigits(captchaAnswer).trim()) {
      setErrorMsg(t('auth.validationCaptchaRequired'));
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
        mobile: normalizedMobile,
        email: email.trim() || undefined,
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
        setErrorMsg(
          err.code === 'DISPOSABLE_EMAIL_REJECTED' ? t('auth.disposableEmailError') : err.message,
        );
      } else {
        setErrorMsg(t('auth.disposableEmailError'));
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

        <div dir="ltr" className="flex items-center justify-center gap-2 py-2">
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
              className="surface-inset h-12 w-11 rounded-xl text-center text-lg font-bold tabular-nums text-fg focus-visible:outline-2 focus-visible:outline-accent"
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

  return (
    <form
      noValidate
      onSubmit={(e) => void handleRegisterSubmit(e)}
      className="flex flex-col gap-3.5"
      data-testid="register-form"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label={t('auth.fullNameFaLabel')} htmlFor="reg-name-fa" required>
          <TextInput
            id="reg-name-fa"
            data-testid="reg-name-fa"
            required
            normalize="text"
            value={fullNameFa}
            onChange={(e) => setFullNameFa(e.target.value)}
            onNormalizedChange={setFullNameFa}
          />
        </FormField>

        <FormField label={t('auth.fullNameEnLabel')} htmlFor="reg-name-en">
          <TextInput
            id="reg-name-en"
            dir="ltr"
            value={fullNameEn}
            onChange={(e) => setFullNameEn(e.target.value)}
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField
          label={t('auth.mobileLabel')}
          htmlFor="reg-mobile"
          required
          error={mobile.length > 0 && !normalizedMobile ? t('auth.mobileInvalidError') : undefined}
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
            required
            value={displayedMobile}
            onChange={(e) => setMobile(toLatinDigits(e.target.value))}
            onBlur={() => {
              if (normalizedMobile) setMobile(normalizedMobile);
            }}
            placeholder={effectiveDigits === 'fa' ? '۰۹۱۲۳۴۵۶۷۸۹' : '09123456789'}
          />
        </FormField>

        <FormField
          label={t('auth.emailLabel')}
          htmlFor="reg-email"
          error={emailDisposable ? t('auth.disposableEmailError') : undefined}
          errorTestId={emailDisposable ? 'disposable-email-error' : undefined}
        >
          <TextInput
            id="reg-email"
            data-testid="reg-email"
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@mapnagroup.com"
          />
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
        <FormField label={t('auth.passwordLabel')} htmlFor="reg-password" required>
          <div className="relative">
            <TextInput
              id="reg-password"
              data-testid="reg-password"
              dir="ltr"
              required
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="pe-9"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
              className="absolute end-2 top-1/2 -translate-y-1/2 cursor-pointer text-muted hover:text-fg"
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
              <span className="text-[11px] font-medium text-muted">{strengthLabel}</span>
            </div>
          ) : null}
        </FormField>

        <FormField
          label={t('auth.passwordConfirmLabel')}
          htmlFor="reg-password-confirm"
          required
          error={
            passwordConfirm.length > 0 && password !== passwordConfirm
              ? t('auth.passwordMismatchError')
              : undefined
          }
        >
          <div className="relative">
            <TextInput
              id="reg-password-confirm"
              data-testid="reg-password-confirm"
              dir="ltr"
              required
              type={showPasswordConfirm ? 'text' : 'password'}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              className="pe-9"
            />
            <button
              type="button"
              data-testid="toggle-reg-password-confirm"
              onClick={() => setShowPasswordConfirm((v) => !v)}
              aria-label={showPasswordConfirm ? t('auth.hidePassword') : t('auth.showPassword')}
              className="absolute end-2 top-1/2 -translate-y-1/2 cursor-pointer text-muted hover:text-fg"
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
          <FormField label={t('auth.inviteCodeLabel')} htmlFor="reg-invite-code" required>
            <TextInput
              id="reg-invite-code"
              dir="ltr"
              required
              normalize="code"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              onNormalizedChange={setInviteCode}
              placeholder="INV-NK-XXXXXXXX"
            />
          </FormField>
        ) : (
          <FormField label={t('auth.projectLabel')} htmlFor="reg-project" required>
            <select
              id="reg-project"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="surface-inset min-h-[var(--control-h)] w-full truncate rounded-xl py-1.5 pe-8 ps-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id} className="bg-surface text-fg">
                  {lang === 'fa' ? p.name_fa : p.code === 'NK' ? 'Neka CCPP (NK)' : `${p.name_en}`}
                </option>
              ))}
            </select>
          </FormField>
        )}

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
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted">
        <input
          type="checkbox"
          checked={useInviteMode}
          onChange={(e) => setUseInviteMode(e.target.checked)}
          className="samaan-checkbox"
        />
        <span>{t('auth.inviteModeToggle')}</span>
      </label>

      {/* Local Bundled Math Captcha */}
      <div className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl p-3">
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
          required
          value={captchaAnswer}
          onChange={(e) => setCaptchaAnswer(toLatinDigits(e.target.value))}
          placeholder={t('auth.captchaPlaceholder')}
          className="w-28"
        />
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-fg">
        <input
          type="checkbox"
          required
          checked={terms}
          onChange={(e) => setTerms(e.target.checked)}
          className="samaan-checkbox"
        />
        <span>{t('auth.termsLabel')}</span>
      </label>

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
        disabled={submitting || emailDisposable || !terms}
        className="w-full"
      >
        {submitting ? t('auth.registering') : t('auth.registerSubmit')}
      </AppButton>
    </form>
  );
}
