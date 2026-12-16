import {
  containsNonDigitNonAscii,
  detectEmailDomainTypo,
  isAllowedEmailDomain,
  isDisposableEmail,
  isValidStrictEmail,
  type SessionLimitReachedDetails,
  type ThemeKey,
} from '@samaan/shared';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  LogIn,
  Palette,
  ShieldCheck,
  Sun,
  UserPlus,
  Zap,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SamaanLogo } from '../../brand/SamaanLogo';
import { useDynamicFavicon } from '../../brand/useDynamicFavicon';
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
import { ApiClientError, type QuickDemoAccountKey } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { useAuth } from './AuthProvider';
import { RegisterFlow } from './RegisterFlow';

type AuthMode = 'login' | 'register' | 'forgot';

const THEME_CYCLE: readonly ThemeKey[] = [
  'white-blue',
  'navy-gold',
  'black-silver',
  'green-orange',
] as const;

export function AuthScreen() {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs } = usePreferences();
  const { login, quickDemoLogin, backendMode } = useAuth();
  const { dateTimeTehran } = useFormat();

  useDynamicFavicon(resolvedTheme, prefs.sunlight);

  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [identifierError, setIdentifierError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Single-Session Conflict Modal (409 SESSION_LIMIT_REACHED)
  const [sessionConflict, setSessionConflict] = useState<SessionLimitReachedDetails | null>(null);

  // Forgot / Reset password state
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotDevHint, setForgotDevHint] = useState<string | null>(null);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [resetDoneMsg, setResetDoneMsg] = useState<string | null>(null);

  const cycleTheme = () => {
    const idx = THEME_CYCLE.indexOf(resolvedTheme);
    const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length] ?? 'white-blue';
    setPrefs({ theme: next, sunlight: false });
  };

  const validateLoginIdentifier = (raw: string, requireNonEmpty: boolean): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return requireNonEmpty ? t('auth.validationIdentifierRequired') : null;
    }
    if (containsNonDigitNonAscii(trimmed)) {
      return t('auth.loginInvalidIdentifierError');
    }
    if (trimmed.includes('@')) {
      if (!isValidStrictEmail(trimmed)) {
        return t('auth.invalidEmailError');
      }
      if (isDisposableEmail(trimmed)) {
        return t('auth.disposableEmailError');
      }
      const typo = detectEmailDomainTypo(trimmed);
      if (typo) {
        return t('auth.emailTypoWarning', { suggestion: typo });
      }
      if (!isAllowedEmailDomain(trimmed)) {
        return t('auth.unallowedEmailDomainError');
      }
    }
    return null;
  };

  const handleLogin = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    setIdentifierError(null);
    setPasswordError(null);

    const idErr = validateLoginIdentifier(identifier, true);
    let hasErr = false;
    if (idErr) {
      setIdentifierError(idErr);
      hasErr = true;
    }
    if (!password) {
      setPasswordError(t('auth.validationPasswordRequired'));
      hasErr = true;
    }
    if (hasErr) return;
    setSubmitting(true);
    try {
      await login({ identifier, password, rememberMe, forceReplace: false });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SESSION_LIMIT_REACHED') {
        setSessionConflict(err.sessionLimitDetails);
      } else if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Login failed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForceReplaceLogin = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await login({ identifier, password, rememberMe, forceReplace: true });
      setSessionConflict(null);
    } catch (err) {
      setSessionConflict(null);
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDemo = async (account: QuickDemoAccountKey) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await quickDemoLogin(account);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Demo login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSend = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    if (!forgotIdentifier.trim()) {
      setErrorMsg(t('auth.validationIdentifierRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await samaanApi.forgotPassword(forgotIdentifier);
      setForgotSent(true);
      setForgotDevHint(res.dev_otp_hint ?? null);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async (event: FormEvent) => {
    event.preventDefault();
    setErrorMsg(null);
    if (!forgotIdentifier.trim()) {
      setErrorMsg(t('auth.validationIdentifierRequired'));
      return;
    }
    if (!resetCode.trim()) {
      setErrorMsg(t('auth.validationResetCodeRequired'));
      return;
    }
    if (newPassword.length < 10) {
      setErrorMsg(t('auth.validationPasswordTooShort'));
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setErrorMsg(t('auth.validationPasswordMismatch'));
      return;
    }
    setSubmitting(true);
    try {
      await samaanApi.resetPassword({
        identifier: forgotIdentifier,
        code: resetCode,
        new_password: newPassword,
        new_password_confirm: newPasswordConfirm,
      });
      setResetDoneMsg(t('auth.resetSuccess'));
      setMode('login');
      setIdentifier(forgotIdentifier);
      setPassword('');
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Reset failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="auth-screen"
      className="app-canvas flex min-h-dvh w-full max-w-full flex-col items-center justify-center overflow-x-hidden px-3 py-3 sm:px-6 sm:py-4"
    >
      {/* Top Quick Comfort & Language Header Strip (normal flow — never collides with card on mobile/laptop) */}
      <div
        className={`mb-2.5 flex w-full items-center justify-between gap-2 ${
          mode === 'register' ? 'max-w-2xl' : 'max-w-md'
        }`}
      >
        <StatusBadge
          tone={backendMode === 'demo' ? 'info' : 'success'}
          label={backendMode === 'demo' ? t('auth.demoModeActive') : t('auth.liveApiActive')}
          className="min-w-0 truncate"
        />
        <div className="glass flex shrink-0 items-center gap-1 rounded-xl p-1">
          <AppButton
            variant="ghost"
            size="sm"
            className="topbar-util-btn"
            data-testid="auth-lang-toggle"
            onClick={() => setPrefs({ language: prefs.language === 'fa' ? 'en' : 'fa' })}
            aria-label={t('common.languageToggle')}
            icon={<Languages className="h-4 w-4" aria-hidden="true" />}
          >
            <span className="text-xs font-bold">{prefs.language === 'fa' ? 'EN' : 'FA'}</span>
          </AppButton>
          <AppButton
            variant="ghost"
            size="sm"
            className="topbar-util-btn"
            data-testid="auth-theme-cycle"
            onClick={cycleTheme}
            aria-label={t('auth.themeCycle')}
            title={t('auth.themeCycle')}
            icon={<Palette className="h-4 w-4" aria-hidden="true" />}
          />
          <AppButton
            variant={prefs.sunlight ? 'primary' : 'ghost'}
            size="sm"
            className="topbar-util-btn"
            data-testid="auth-sunlight-toggle"
            onClick={() => setPrefs({ sunlight: !prefs.sunlight })}
            aria-label={t('common.sunlightToggle')}
            aria-pressed={prefs.sunlight}
            icon={<Sun className="h-4 w-4" aria-hidden="true" />}
          />
        </div>
      </div>

      {/* Main Centered Liquid Glass Auth Card (compact vertical density fits cleanly on 1366×630) */}
      <GlassCard
        halo
        className={`w-full p-4 sm:px-5 sm:py-4 ${mode === 'register' ? 'max-w-2xl' : 'max-w-md'}`}
      >
        <div className="flex flex-col items-center gap-1 text-center">
          <SamaanLogo
            theme={resolvedTheme}
            sunlight={prefs.sunlight}
            size={40}
            title={t('app.name')}
          />
          <h1
            data-testid="auth-card-title"
            className="text-base font-extrabold tracking-tight text-fg sm:text-lg"
          >
            {mode === 'register'
              ? t('auth.registerTitle')
              : mode === 'forgot'
                ? t('auth.forgotTitle')
                : t('auth.welcomeTitle')}
          </h1>
          <p className="text-[11.5px] leading-snug text-muted">
            {mode === 'register'
              ? t('auth.registerSubtitle')
              : mode === 'forgot'
                ? t('auth.forgotSubtitle')
                : t('auth.welcomeSubtitle')}
          </p>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="surface-inset mt-3 grid grid-cols-2 gap-1 rounded-xl p-1">
          <button
            type="button"
            data-testid="auth-tab-login"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
            }}
            className={`flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors duration-200 ${
              mode === 'login' ? 'nav-item-active text-fg' : 'text-muted hover:text-fg'
            }`}
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('auth.loginTab')}</span>
          </button>
          <button
            type="button"
            data-testid="auth-tab-register"
            onClick={() => {
              setMode('register');
              setErrorMsg(null);
            }}
            className={`flex min-h-[36px] cursor-pointer items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors duration-200 ${
              mode === 'register' ? 'nav-item-active text-fg' : 'text-muted hover:text-fg'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('auth.registerTab')}</span>
          </button>
        </div>

        <div className="mt-3">
          {mode === 'login' ? (
            <div className="flex flex-col gap-2.5">
              {resetDoneMsg ? (
                <p className="rounded-xl bg-[rgb(var(--status-success-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-success">
                  {resetDoneMsg}
                </p>
              ) : null}

              <form
                noValidate
                onSubmit={(e) => void handleLogin(e)}
                className="flex flex-col gap-2.5"
              >
                <FormField
                  label={t('auth.identifierLabel')}
                  htmlFor="login-identifier"
                  required
                  error={identifierError ?? undefined}
                  errorTestId={identifierError ? 'login-identifier-error' : undefined}
                >
                  <TextInput
                    id="login-identifier"
                    data-testid="login-identifier"
                    dir={identifier || prefs.language === 'en' ? 'ltr' : undefined}
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => {
                      const val = e.target.value;
                      setIdentifier(val);
                      if (containsNonDigitNonAscii(val)) {
                        setIdentifierError(t('auth.loginInvalidIdentifierError'));
                      } else if (identifierError) {
                        setIdentifierError(null);
                      }
                    }}
                    onBlur={() => {
                      setIdentifierError(validateLoginIdentifier(identifier, false));
                    }}
                    placeholder={t('auth.identifierPlaceholder')}
                    className={`${identifier ? 'text-left' : ''} ${identifierError ? 'border-danger' : ''}`.trim()}
                  />
                </FormField>

                <FormField
                  label={t('auth.passwordLabel')}
                  htmlFor="login-password"
                  required
                  error={passwordError ?? undefined}
                  errorTestId={passwordError ? 'login-password-error' : undefined}
                >
                  <div className="relative" dir="ltr">
                    <TextInput
                      id="login-password"
                      data-testid="login-password"
                      dir="ltr"
                      autoComplete="current-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (passwordError) setPasswordError(null);
                      }}
                      className={`pl-3.5 pr-10 text-left ${passwordError ? 'border-danger' : ''}`.trim()}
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
                </FormField>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-fg">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="samaan-checkbox"
                    />
                    <span>{t('auth.rememberMe')}</span>
                  </label>

                  <button
                    type="button"
                    data-testid="auth-forgot-link"
                    onClick={() => {
                      setMode('forgot');
                      setErrorMsg(null);
                      setResetDoneMsg(null);
                    }}
                    className="cursor-pointer font-semibold text-accent hover:underline"
                  >
                    {t('auth.forgotLink')}
                  </button>
                </div>

                {errorMsg ? (
                  <p
                    role="alert"
                    data-testid="login-error"
                    className="rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
                  >
                    {errorMsg}
                  </p>
                ) : null}

                <AppButton
                  type="submit"
                  variant="primary"
                  size="md"
                  data-testid="login-submit"
                  disabled={submitting}
                  className="w-full"
                >
                  {submitting ? t('auth.loggingIn') : t('auth.loginButton')}
                </AppButton>
              </form>

              {/* Quick Dev / Demo 1-Click Login Block */}
              <div className="surface-inset flex flex-col gap-1.5 rounded-xl p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                    <Zap className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                    <span>{t('auth.quickDemoTitle')}</span>
                  </span>
                  <CodePill code="MD1 · NK" tone="accent" />
                </div>

                <AppButton
                  variant="primary"
                  size="md"
                  data-testid="quick-demo-owner-login"
                  disabled={submitting}
                  onClick={() => void handleQuickDemo('owner')}
                  icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
                  className="w-full whitespace-nowrap"
                >
                  {t('auth.quickDemoOwner')}
                </AppButton>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <AppButton
                    variant="secondary"
                    size="sm"
                    data-testid="quick-demo-storekeeper-login"
                    disabled={submitting}
                    onClick={() => void handleQuickDemo('storekeeper')}
                  >
                    {t('auth.quickDemoStorekeeper')}
                  </AppButton>
                  <AppButton
                    variant="secondary"
                    size="sm"
                    data-testid="quick-demo-viewer-login"
                    disabled={submitting}
                    onClick={() => void handleQuickDemo('viewer')}
                  >
                    {t('auth.quickDemoViewer')}
                  </AppButton>
                </div>

                <p className="text-center text-[11px] font-medium text-muted">
                  {t('auth.quickDemoPinHint')}
                </p>
              </div>
            </div>
          ) : null}

          {mode === 'register' ? (
            <RegisterFlow
              onBackToLogin={() => {
                setMode('login');
                setErrorMsg(null);
              }}
            />
          ) : null}

          {mode === 'forgot' ? (
            <div className="flex flex-col gap-4" data-testid="forgot-password-panel">
              <div className="flex flex-col gap-1">
                <h2 className="flex items-center gap-1.5 text-base font-bold text-fg">
                  <KeyRound className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>{t('auth.forgotTitle')}</span>
                </h2>
                <p className="text-xs leading-relaxed text-muted">{t('auth.forgotSubtitle')}</p>
              </div>

              <form
                noValidate
                onSubmit={(e) => void handleForgotSend(e)}
                className="flex flex-col gap-3"
              >
                <FormField label={t('auth.identifierLabel')} htmlFor="forgot-id" required>
                  <TextInput
                    id="forgot-id"
                    dir="ltr"
                    required
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    placeholder={t('auth.identifierPlaceholder')}
                  />
                </FormField>
                <AppButton type="submit" variant="secondary" size="sm" disabled={submitting}>
                  {t('auth.forgotSendButton')}
                </AppButton>
                {errorMsg && !(forgotSent || forgotIdentifier.length > 0) ? (
                  <p
                    role="alert"
                    className="rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
                  >
                    {errorMsg}
                  </p>
                ) : null}
              </form>

              {forgotDevHint ? (
                <GlassCard
                  variant="inset"
                  className="flex items-center justify-between px-3 py-2 text-xs"
                >
                  <span>{t('auth.otpDevHintTitle')}</span>
                  <CodePill code={forgotDevHint} tone="accent" />
                </GlassCard>
              ) : null}

              {forgotSent || forgotIdentifier.length > 0 ? (
                <form
                  noValidate
                  onSubmit={(e) => void handlePasswordReset(e)}
                  className="flex flex-col gap-3 border-t border-line pt-3"
                >
                  <FormField label={t('auth.resetCodeLabel')} htmlFor="reset-code" required>
                    <TextInput
                      id="reset-code"
                      dir="ltr"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                    />
                  </FormField>
                  <FormField label={t('auth.newPasswordLabel')} htmlFor="reset-new-pw" required>
                    <TextInput
                      id="reset-new-pw"
                      dir="ltr"
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="text-left"
                    />
                  </FormField>
                  <FormField
                    label={t('auth.passwordConfirmLabel')}
                    htmlFor="reset-new-pw-confirm"
                    required
                  >
                    <TextInput
                      id="reset-new-pw-confirm"
                      dir="ltr"
                      type="password"
                      value={newPasswordConfirm}
                      onChange={(e) => setNewPasswordConfirm(e.target.value)}
                      className="text-left"
                    />
                  </FormField>

                  {errorMsg ? (
                    <p
                      role="alert"
                      className="rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
                    >
                      {errorMsg}
                    </p>
                  ) : null}

                  <AppButton type="submit" variant="primary" size="md" disabled={submitting}>
                    {t('auth.resetSubmitButton')}
                  </AppButton>
                </form>
              ) : null}

              <AppButton variant="ghost" size="sm" onClick={() => setMode('login')}>
                {t('auth.backToLogin')}
              </AppButton>
            </div>
          ) : null}
        </div>
      </GlassCard>

      {/* Single-Session Conflict Modal (409 SESSION_LIMIT_REACHED) */}
      <AppModal
        open={sessionConflict !== null}
        onClose={() => setSessionConflict(null)}
        title={t('auth.sessionConflictTitle')}
        subtitle={t('auth.sessionConflictSubtitle')}
        size="md"
        testId="session-conflict-modal"
        footer={
          <>
            <AppButton variant="secondary" size="md" onClick={() => setSessionConflict(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              size="md"
              data-testid="session-conflict-replace"
              disabled={submitting}
              onClick={() => void handleForceReplaceLogin()}
            >
              {t('auth.sessionConflictReplace')}
            </AppButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2.5 rounded-xl bg-[rgb(var(--status-warning-rgb)/0.14)] p-3 text-xs font-medium text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('auth.sessionConflictSubtitle')}</span>
          </div>
          {sessionConflict?.active_sessions.map((s) => (
            <GlassCard
              key={s.id}
              variant="inset"
              className="flex items-center justify-between gap-2 p-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-fg">
                  {t('auth.sessionDevice')}: {s.device_label || s.device_id}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  {t('auth.sessionLastSeen')}:{' '}
                  <bdi dir="ltr" className="tabular-nums">
                    {dateTimeTehran(s.last_seen_at).fullText}
                  </bdi>
                </p>
              </div>
              <CodePill code={s.device_id.slice(0, 12)} />
            </GlassCard>
          ))}
        </div>
      </AppModal>

      {/* Viewport-Wide Eye-Care Overlay (portaled above modals) */}
      {typeof document !== 'undefined'
        ? createPortal(<div className="eyecare-overlay" aria-hidden="true" />, document.body)
        : null}
    </div>
  );
}
