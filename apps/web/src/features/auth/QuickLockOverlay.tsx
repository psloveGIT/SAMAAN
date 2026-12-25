import { toLatinDigits, toPersianDigits } from '@samaan/shared';
import { Delete, Fingerprint, Lock, LogOut } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SamaanLogo } from '../../brand/SamaanLogo';
import { AppButton, GlassCard, StatusBadge } from '../../components/ui';
import { ApiClientError } from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { getLocalizedUserName, useAuth } from './AuthProvider';

const PIN_LENGTH = 4;
const PIN_SLOTS = [0, 1, 2, 3] as const;

export function QuickLockOverlay() {
  const { t } = useTranslation();
  const { prefs, resolvedTheme } = usePreferences();
  const { effectiveDigits } = useFormat();
  const { user, tenancy, quickUnlock, locked, unlockWithPin, unlockWithPasskey, logout } =
    useAuth();

  const [pin, setPin] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const supportsPasskey =
    quickUnlock.passkey_count > 0 ||
    (typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined');

  useEffect(() => {
    if (locked) {
      setPin('');
      setErrorMsg(null);
    }
  }, [locked]);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (candidate.length !== PIN_LENGTH || verifying) return;
      setVerifying(true);
      setErrorMsg(null);
      try {
        await unlockWithPin(candidate);
        setPin('');
      } catch (err) {
        setPin('');
        setShaking(true);
        window.setTimeout(() => setShaking(false), 360);
        if (err instanceof ApiClientError) {
          if (err.code === 'PIN_LOCKED' || err.status === 429) {
            setErrorMsg(t('lock.pinLocked'));
          } else if (err.code === 'PIN_NOT_CONFIGURED') {
            setErrorMsg(t('lock.pinNotSet'));
          } else {
            setErrorMsg(t('lock.wrongPin'));
          }
        } else {
          setErrorMsg(t('lock.wrongPin'));
        }
      } finally {
        setVerifying(false);
      }
    },
    [t, unlockWithPin, verifying],
  );

  const handleDigitAppend = useCallback(
    (digit: string) => {
      if (verifying) return;
      setErrorMsg(null);
      setPin((prev) => {
        const next = `${prev}${digit}`.slice(0, PIN_LENGTH);
        if (next.length === PIN_LENGTH) {
          void submitPin(next);
        }
        return next;
      });
    },
    [submitPin, verifying],
  );

  // Physical keyboard support (0-9, ۰-۹, Backspace, Escape) — zero visible <input type="password"> needed!
  useEffect(() => {
    if (!locked) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (verifying) return;
      if (event.key === 'Backspace') {
        event.preventDefault();
        setPin((prev) => prev.slice(0, -1));
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setPin('');
        return;
      }
      const normalized = toLatinDigits(event.key);
      if (/^\d$/.test(normalized)) {
        event.preventDefault();
        handleDigitAppend(normalized);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDigitAppend, locked, verifying]);

  if (!locked || !user || typeof document === 'undefined') return null;

  const displayName = getLocalizedUserName(user, prefs.language);
  const activeRole = tenancy?.role ?? (user.is_owner ? 'owner' : 'viewer');

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('lock.title')}
      data-testid="quick-lock-overlay"
      className="fixed inset-0 z-[9200] isolate flex min-h-dvh w-full items-center justify-center p-4"
    >
      <div
        data-testid="quick-lock-backdrop"
        className={`samaan-scrim-enter absolute inset-0 z-0 h-full w-full ${
          prefs.sunlight
            ? 'bg-white'
            : resolvedTheme === 'white-blue'
              ? 'bg-slate-100/94 backdrop-blur-2xl'
              : 'bg-slate-950/92 backdrop-blur-2xl'
        }`}
      />
      <GlassCard
        halo
        className={`glass-panel samaan-modal-enter relative z-10 flex w-full max-w-sm flex-col items-center gap-4 p-6 text-center ${
          shaking ? 'samaan-pin-shake' : ''
        }`}
      >
        <div className="flex items-center gap-2">
          <SamaanLogo
            theme={resolvedTheme}
            sunlight={prefs.sunlight}
            size={42}
            title={t('app.name')}
          />
          <span className="surface-inset flex h-10 w-10 items-center justify-center rounded-xl text-accent">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>

        <div className="flex flex-col items-center gap-1">
          <h2 className="text-base font-extrabold text-fg">{t('lock.title')}</h2>
          <p data-sensitive="true" className="privacy-sensitive text-sm font-bold text-fg">
            {displayName}
          </p>
          <StatusBadge tone="info" label={t(`roles.${activeRole}`)} />
          <p className="mt-1 text-xs leading-snug text-muted">{t('lock.subtitle')}</p>
        </div>

        {/* Crisp 4 Visual PIN Slot Indicators ONLY (zero redundant <input type="password"> / zero Edge eye collision) */}
        <div
          dir="ltr"
          data-testid="quick-lock-pin-dots"
          aria-live="polite"
          className="surface-inset flex items-center justify-center gap-3.5 rounded-2xl px-6 py-3.5"
        >
          {PIN_SLOTS.map((slot) => {
            const filled = pin.length > slot;
            return (
              <span
                key={`pin-slot-${slot}`}
                data-filled={filled ? 'true' : 'false'}
                className={`h-4 w-4 rounded-full border-2 transition-colors duration-150 ${
                  filled
                    ? 'border-accent bg-accent shadow-[0_0_10px_rgb(var(--accent-rgb)/0.55)]'
                    : 'border-muted/50 bg-transparent'
                }`}
              />
            );
          })}
        </div>

        {errorMsg ? (
          <p
            role="alert"
            data-testid="quick-lock-error"
            className="w-full rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] px-3 py-2 text-xs font-semibold text-danger"
          >
            {errorMsg}
          </p>
        ) : null}

        {/* Tactile 0-9 Keypad (strictly LTR numerical order, crisp single-line labels) */}
        <div dir="ltr" className="grid w-full max-w-[244px] grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <AppButton
              key={d}
              variant="secondary"
              size="touch"
              data-testid={`pin-key-${d}`}
              disabled={verifying}
              onClick={() => handleDigitAppend(d)}
              className="text-base font-bold tabular-nums"
            >
              {effectiveDigits === 'fa' ? toPersianDigits(d) : d}
            </AppButton>
          ))}
          <AppButton
            variant="ghost"
            size="touch"
            disabled={verifying || pin.length === 0}
            onClick={() => setPin('')}
            className="whitespace-nowrap px-2 text-xs font-semibold"
          >
            {t('lock.clearPin')}
          </AppButton>
          <AppButton
            variant="secondary"
            size="touch"
            data-testid="pin-key-0"
            disabled={verifying}
            onClick={() => handleDigitAppend('0')}
            className="text-base font-bold tabular-nums"
          >
            {effectiveDigits === 'fa' ? toPersianDigits('0') : '0'}
          </AppButton>
          <AppButton
            variant="ghost"
            size="touch"
            disabled={verifying || pin.length === 0}
            onClick={() => setPin((prev) => prev.slice(0, -1))}
            aria-label={t('lock.clearPin')}
            icon={<Delete className="h-4 w-4" aria-hidden="true" />}
          />
        </div>

        <div className="flex w-full flex-col gap-2 border-t border-line pt-3">
          {supportsPasskey ? (
            <AppButton
              variant="secondary"
              size="md"
              data-testid="quick-lock-passkey-btn"
              onClick={() => void unlockWithPasskey()}
              icon={<Fingerprint className="h-4 w-4 text-accent" aria-hidden="true" />}
              className="w-full whitespace-nowrap"
            >
              {t('lock.passkeyButton')}
            </AppButton>
          ) : null}
          <AppButton
            variant="ghost"
            size="sm"
            data-testid="quick-lock-logout-btn"
            onClick={() => void logout()}
            icon={<LogOut className="h-4 w-4" aria-hidden="true" />}
            className="w-full"
          >
            {t('lock.fullLogoutButton')}
          </AppButton>
        </div>
      </GlassCard>
    </div>,
    document.body,
  );
}
