import { type AutoLockMinutes, toLatinDigits } from '@samaan/shared';
import {
  Award,
  Fingerprint,
  Info,
  KeyRound,
  Laptop,
  LogOut,
  Shield,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getLocalizedUserName, useAuth } from '../../features/auth/AuthProvider';
import { samaanApi } from '../../lib/apiClient';
import { ApiClientError, type SessionSummaryDto } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton, AppDrawer, FormField, GlassCard, StatusBadge, TextInput } from '../ui';

export interface AccountSessionsDrawerProps {
  open: boolean;
  focusPinSetup?: boolean;
  onClose: () => void;
}

const AUTO_LOCK_OPTIONS: readonly AutoLockMinutes[] = [5, 15, 30, 60] as const;

export function AccountSessionsDrawer({
  open,
  focusPinSetup = false,
  onClose,
}: AccountSessionsDrawerProps) {
  const { t } = useTranslation();
  const { prefs, setPrefs } = usePreferences();
  const { num, dateTimeTehran, mobile } = useFormat();
  const {
    user,
    tenancy,
    quickUnlock,
    logout,
    setupPin,
    registerPasskey,
    refreshSessionAndContext,
  } = useAuth();

  const [sessions, setSessions] = useState<SessionSummaryDto[]>([]);
  const [maxSessions, setMaxSessions] = useState(1);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const [newPin, setNewPin] = useState('');
  const [pinStatusMsg, setPinStatusMsg] = useState<string | null>(null);
  const [pinErrorMsg, setPinErrorMsg] = useState<string | null>(null);
  const [passkeyMsg, setPasskeyMsg] = useState<string | null>(null);
  const pinSectionRef = useRef<HTMLElement>(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await samaanApi.listSessions();
      setSessions(res.sessions);
      setMaxSessions(res.max_active_sessions);
    } catch {
      // ignore
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setPinStatusMsg(null);
      setPinErrorMsg(null);
      setPasskeyMsg(null);
      void loadSessions();
    }
  }, [loadSessions, open]);

  useEffect(() => {
    if (!open || !focusPinSetup) return undefined;
    const timer = window.setTimeout(() => {
      pinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const inputEl = document.getElementById('account-pin-input');
      inputEl?.focus();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusPinSetup, open]);

  if (!user) return null;

  const displayName = getLocalizedUserName(user, prefs.language);
  const activeRole = tenancy?.role ?? (user.is_owner ? 'owner' : 'viewer');

  const handleSavePin = async (event: FormEvent) => {
    event.preventDefault();
    setPinStatusMsg(null);
    setPinErrorMsg(null);
    const digits = toLatinDigits(newPin).replace(/\D/g, '');
    if (digits.length < 4 || digits.length > 6) {
      setPinErrorMsg(t('lock.wrongPin'));
      return;
    }
    try {
      await setupPin(digits);
      setNewPin('');
      setPinStatusMsg(t('account.pinSaved'));
    } catch (err) {
      setPinErrorMsg(err instanceof ApiClientError ? err.message : 'PIN error');
    }
  };

  const handleRegisterPasskey = async () => {
    try {
      await registerPasskey();
      setPasskeyMsg(t('account.passkeyRegistered'));
    } catch {
      // ignore
    }
  };

  const handleTerminateSession = async (sessionId: string, isCurrent?: boolean) => {
    await samaanApi.revokeSession(sessionId);
    if (isCurrent || sessionId === 'all') {
      onClose();
      await logout();
    } else {
      await loadSessions();
      await refreshSessionAndContext();
    }
  };

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      title={t('account.title')}
      subtitle={t('account.subtitle')}
      widthClass="max-w-md"
      testId="account-sessions-drawer"
      footer={
        <AppButton
          variant="danger"
          size="md"
          data-testid="account-logout-button"
          onClick={() => {
            onClose();
            void logout();
          }}
          icon={<LogOut className="h-4 w-4" aria-hidden="true" />}
        >
          {t('account.logoutButton')}
        </AppButton>
      }
    >
      <div className="flex flex-col gap-4">
        {focusPinSetup && !quickUnlock.pin_configured ? (
          <div
            data-testid="pin-setup-required-notice"
            className="flex items-start gap-2 rounded-xl border border-[rgb(var(--status-info-rgb)/0.45)] bg-[rgb(var(--status-info-rgb)/0.14)] px-3 py-2.5 text-xs font-semibold leading-relaxed text-info"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('lock.setupPinFirstNotice')}</span>
          </div>
        ) : null}

        {/* Profile Card (flex-wrap header + full-width unclipped email + active-script mobile) */}
        <section className="flex flex-col gap-2">
          <h4 className="text-xs font-bold text-muted">{t('account.profileSection')}</h4>
          <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                data-sensitive="true"
                className="privacy-sensitive text-sm font-extrabold leading-snug text-fg"
              >
                {displayName}
              </p>
              <StatusBadge tone="info" label={t(`roles.${activeRole}`)} />
            </div>

            {user.email ? (
              <p
                dir="ltr"
                data-sensitive="true"
                className="privacy-sensitive font-code w-full break-all text-start text-xs font-medium text-fg"
              >
                {user.email}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <span
                dir="ltr"
                data-sensitive="true"
                className="privacy-sensitive surface-inset rounded-lg px-2 py-0.5 font-sans text-xs font-semibold tabular-nums text-fg"
              >
                {mobile(user.mobile)}
              </span>
              {user.trusted_email_badge ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[rgb(var(--status-warning-rgb)/0.45)] bg-[rgb(var(--status-warning-rgb)/0.14)] px-2.5 py-0.5 text-[11px] font-bold text-warning">
                  <Award className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('auth.mapnaTrustedBadge')}</span>
                </span>
              ) : null}
              <StatusBadge
                tone={tenancy?.can_view_financials ? 'success' : 'warning'}
                label={
                  tenancy?.can_view_financials
                    ? t('tenancy.financialVisible')
                    : t('tenancy.financialMasked')
                }
              />
            </div>
          </GlassCard>
        </section>

        {/* Active Sessions (full unclipped device title row + aligned badge/action row) */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-muted">{t('account.sessionsSection')}</h4>
            <span className="text-[11px] font-semibold tabular-nums text-muted">
              {t('account.sessionLimitLabel')}:{' '}
              <strong className="text-fg">{num(maxSessions)}</strong>
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {sessions.map((s) => (
              <GlassCard
                key={s.id}
                variant="inset"
                data-testid={`session-item-${s.id}`}
                className="flex flex-col gap-2 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--halo-1-rgb)/0.16)] text-accent">
                      <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span
                      dir="ltr"
                      data-testid="session-device-label"
                      className="text-xs font-bold text-fg"
                    >
                      {s.device_label || s.device_id}
                    </span>
                  </div>
                  {s.is_current ? (
                    <StatusBadge tone="success" label={t('account.currentSessionBadge')} />
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2">
                  {s.last_seen_at ? (
                    <span className="text-[11px] tabular-nums text-muted">
                      <bdi dir="ltr">{dateTimeTehran(s.last_seen_at).fullText}</bdi>
                    </span>
                  ) : (
                    <span />
                  )}

                  <AppButton
                    variant="danger"
                    size="xs"
                    className="shrink-0 whitespace-nowrap"
                    disabled={loadingSessions}
                    onClick={() => void handleTerminateSession(s.id, s.is_current)}
                    icon={<Trash2 className="h-3 w-3" aria-hidden="true" />}
                  >
                    {t('account.terminateSession')}
                  </AppButton>
                </div>
              </GlassCard>
            ))}

            {sessions.length > 1 ? (
              <AppButton
                variant="secondary"
                size="sm"
                onClick={() => void handleTerminateSession('all', true)}
              >
                {t('account.terminateAll')}
              </AppButton>
            ) : null}
          </div>
        </section>

        {/* Offline Quick-Lock PIN & Passkey */}
        <section ref={pinSectionRef} className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-muted">{t('account.quickUnlockSection')}</h4>
            <StatusBadge
              tone={quickUnlock.pin_configured ? 'success' : 'neutral'}
              label={
                quickUnlock.pin_configured
                  ? t('account.pinConfiguredBadge')
                  : t('account.pinUnsetBadge')
              }
            />
          </div>

          <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3">
            <form
              noValidate
              onSubmit={(e) => void handleSavePin(e)}
              className="flex items-end gap-2"
            >
              <FormField
                label={t('account.pinLabel')}
                htmlFor="account-pin-input"
                className="flex-1"
              >
                <TextInput
                  id="account-pin-input"
                  data-testid="account-pin-input"
                  dir="ltr"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={newPin}
                  onChange={(e) => setNewPin(toLatinDigits(e.target.value).replace(/\D/g, ''))}
                  placeholder={t('account.pinPlaceholder')}
                />
              </FormField>
              <AppButton
                type="submit"
                variant="primary"
                size="md"
                data-testid="account-pin-save"
                className="shrink-0 whitespace-nowrap"
                icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
              >
                {t('account.savePin')}
              </AppButton>
            </form>

            {pinStatusMsg ? (
              <p className="text-xs font-semibold text-success">{pinStatusMsg}</p>
            ) : null}
            {pinErrorMsg ? (
              <p className="text-xs font-semibold text-danger">{pinErrorMsg}</p>
            ) : null}

            <div className="flex flex-col gap-1.5 border-t border-line pt-2.5">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                <Shield className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                {t('lock.autoLockLabel')}
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {AUTO_LOCK_OPTIONS.map((mins) => (
                  <AppButton
                    key={mins}
                    variant={prefs.autoLockMinutes === mins ? 'primary' : 'secondary'}
                    size="xs"
                    className="whitespace-nowrap"
                    onClick={() => setPrefs({ autoLockMinutes: mins })}
                  >
                    {t('lock.autoLockMinutes', { minutes: num(mins) })}
                  </AppButton>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5 border-t border-line pt-2.5">
              <AppButton
                variant="secondary"
                size="sm"
                onClick={() => void handleRegisterPasskey()}
                icon={<Fingerprint className="h-4 w-4 text-accent" aria-hidden="true" />}
              >
                {t('account.registerPasskey')}
              </AppButton>
              {passkeyMsg ? (
                <p className="flex items-center gap-1 text-xs font-semibold text-success">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {passkeyMsg}
                </p>
              ) : null}
            </div>
          </GlassCard>
        </section>
      </div>
    </AppDrawer>
  );
}
