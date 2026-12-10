import { Award, Clock, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SamaanLogo } from '../../brand/SamaanLogo';
import { AppButton, CodePill, GlassCard, StatusBadge } from '../../components/ui';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { getLocalizedUserName, useAuth } from './AuthProvider';

export function PendingApprovalView() {
  const { t } = useTranslation();
  const { prefs, resolvedTheme } = usePreferences();
  const { user, logout } = useAuth();

  if (!user) return null;

  return (
    <div
      data-testid="pending-approval-screen"
      className="app-canvas flex min-h-dvh w-full items-center justify-center p-4"
    >
      <GlassCard halo className="flex w-full max-w-md flex-col items-center gap-4 p-6 text-center">
        <SamaanLogo
          theme={resolvedTheme}
          sunlight={prefs.sunlight}
          size={52}
          title={t('app.name')}
        />
        <StatusBadge tone="pending" label={t('auth.pendingStatusBadge')} />
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[rgb(var(--status-warning-rgb)/0.14)] text-warning">
          <Clock className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-extrabold text-fg">{t('auth.pendingTitle')}</h1>
        <p className="text-xs leading-relaxed text-muted">{t('auth.pendingSubtitle')}</p>

        <GlassCard variant="inset" className="flex w-full flex-col gap-2 p-3 text-start text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-fg">{getLocalizedUserName(user, prefs.language)}</span>
            {user.trusted_email_badge ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[rgb(var(--status-warning-rgb)/0.14)] px-2 py-0.5 text-[11px] font-bold text-warning">
                <Award className="h-3 w-3" aria-hidden="true" />
                {t('auth.mapnaTrustedBadge')}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CodePill code={user.mobile} />
            {user.email ? <CodePill code={user.email} /> : null}
          </div>
        </GlassCard>

        <AppButton
          variant="secondary"
          size="md"
          onClick={() => void logout()}
          icon={<LogOut className="h-4 w-4" aria-hidden="true" />}
          className="w-full"
        >
          {t('account.logoutButton')}
        </AppButton>
      </GlassCard>
      <div className="eyecare-overlay" aria-hidden="true" />
    </div>
  );
}
