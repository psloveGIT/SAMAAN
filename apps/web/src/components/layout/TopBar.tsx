import {
  Eye,
  EyeOff,
  Glasses,
  Languages,
  Layers,
  Palette,
  Search,
  Sun,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PowerCubeLogo } from '../../brand/PowerCubeLogo';
import { DEMO_MODE } from '../../lib/demoMode';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton, CodePill, StatusBadge } from '../ui';

export interface TopBarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onOpenSettings: () => void;
}

export function TopBar({
  searchQuery,
  onSearchChange,
  searchInputRef,
  onOpenSettings,
}: TopBarProps) {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs } = usePreferences();
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const toggleLanguage = () => {
    setPrefs({ language: prefs.language === 'fa' ? 'en' : 'fa' });
  };

  return (
    <header className="glass halo-top z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-2 sm:flex-nowrap">
      {/* Brand (Mobile) + Compact Active Plant Switcher */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex items-center gap-2 lg:hidden">
          <PowerCubeLogo
            theme={resolvedTheme}
            sunlight={prefs.sunlight}
            size={28}
            title={t('app.name')}
          />
          <span className="text-sm font-extrabold text-fg">{t('app.name')}</span>
        </div>

        <div
          className="surface-inset hidden items-center gap-2 rounded-xl px-2.5 py-1.5 sm:inline-flex"
          title={t('app.plantName')}
        >
          <CodePill code="NK" tone="accent" />
          <span className="max-w-[116px] truncate text-xs font-semibold text-fg 2xl:max-w-[200px]">
            {t('app.plantShortName')}
          </span>
        </div>

        {DEMO_MODE ? <StatusBadge tone="info" label={t('app.demoBadge')} /> : null}
      </div>

      {/* Global Command Search (Ctrl+K) — Guaranteed un-crushed minimum width */}
      <div className="relative order-3 w-full sm:order-2 sm:min-w-[210px] sm:max-w-md sm:flex-1">
        <Search
          className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          ref={searchInputRef}
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={t('common.searchPlaceholder')}
          aria-label={t('common.searchPlaceholder')}
          className="surface-inset min-h-[var(--control-h)] w-full rounded-xl py-1.5 pe-14 ps-8 text-xs text-fg placeholder:text-muted/80 transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-accent sm:text-sm"
        />
        <span className="pointer-events-none absolute end-1.5 top-1/2 hidden -translate-y-1/2 sm:inline-flex">
          <CodePill code="Ctrl+K" className="px-1.5 text-[11px]" />
        </span>
      </div>

      {/* Quick Comfort Controls + Sync + Profile */}
      <div className="order-2 flex shrink-0 items-center gap-1 sm:order-3">
        <span
          className="topbar-status-pill surface-inset hidden items-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-medium text-fg md:inline-flex"
          title={online ? t('common.online') : t('common.offline')}
        >
          {online ? (
            <Wifi className="h-3.5 w-3.5 text-success" aria-hidden="true" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
          )}
          <span className="hidden 2xl:inline">
            {online ? t('common.online') : t('common.offline')}
          </span>
        </span>

        <AppButton
          variant="ghost"
          size="sm"
          className="topbar-util-btn"
          data-testid="lang-toggle"
          onClick={toggleLanguage}
          aria-label={t('common.languageToggle')}
          title={t('common.languageToggle')}
          icon={<Languages className="h-4 w-4" aria-hidden="true" />}
        >
          <span className="text-xs font-bold">{prefs.language === 'fa' ? 'EN' : 'FA'}</span>
        </AppButton>

        <AppButton
          variant={prefs.sunlight ? 'primary' : 'ghost'}
          size="sm"
          className="topbar-util-btn"
          data-testid="sunlight-toggle"
          onClick={() => setPrefs({ sunlight: !prefs.sunlight })}
          aria-label={t('common.sunlightToggle')}
          aria-pressed={prefs.sunlight}
          title={t('common.sunlightToggle')}
          icon={<Sun className="h-4 w-4" aria-hidden="true" />}
        />

        <AppButton
          variant={prefs.eyeCare.enabled ? 'primary' : 'ghost'}
          size="sm"
          className="topbar-util-btn"
          data-testid="eyecare-toggle"
          onClick={() => setPrefs({ eyeCare: { enabled: !prefs.eyeCare.enabled } })}
          aria-label={t('common.eyeCareToggle')}
          aria-pressed={prefs.eyeCare.enabled}
          title={t('common.eyeCareToggle')}
          icon={<Glasses className="h-4 w-4" aria-hidden="true" />}
        />

        <AppButton
          variant={prefs.glassEnabled && !prefs.sunlight ? 'secondary' : 'ghost'}
          size="sm"
          className="topbar-util-btn"
          data-testid="glass-toggle"
          disabled={prefs.sunlight}
          onClick={() => setPrefs({ glassEnabled: !prefs.glassEnabled })}
          aria-label={t('common.glassToggle')}
          aria-pressed={prefs.glassEnabled && !prefs.sunlight}
          title={t('common.glassToggle')}
          icon={<Layers className="h-4 w-4" aria-hidden="true" />}
        />

        <AppButton
          variant={prefs.privacyBlur ? 'primary' : 'ghost'}
          size="sm"
          className="topbar-util-btn"
          data-testid="privacy-toggle"
          onClick={() => setPrefs({ privacyBlur: !prefs.privacyBlur })}
          aria-label={t('common.privacyToggle')}
          aria-pressed={prefs.privacyBlur}
          title={t('common.privacyToggle')}
          icon={
            prefs.privacyBlur ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )
          }
        />

        <AppButton
          variant="secondary"
          size="sm"
          className="topbar-util-btn"
          data-testid="quick-settings-button"
          onClick={onOpenSettings}
          aria-label={t('common.quickSettings')}
          title={t('common.quickSettings')}
          icon={<Palette className="h-4 w-4" aria-hidden="true" />}
        />

        <div
          className="surface-inset hidden items-center gap-2 rounded-xl px-2 py-1.5 lg:flex"
          title={t('app.demoRole')}
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--halo-1-rgb)/0.2)] text-fg">
            <User className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span
            data-sensitive="true"
            className="privacy-sensitive max-w-[140px] truncate text-xs font-semibold text-fg 2xl:max-w-[180px]"
          >
            {t('app.demoUser')}
          </span>
        </div>
      </div>
    </header>
  );
}
