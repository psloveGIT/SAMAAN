import {
  Award,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Glasses,
  Languages,
  Layers,
  Lock,
  Palette,
  Search,
  Sun,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PowerCubeLogo } from '../../brand/PowerCubeLogo';
import { getLocalizedUserName, useAuth } from '../../features/auth/AuthProvider';
import { DEMO_MODE } from '../../lib/demoMode';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton, CodePill, StatusBadge } from '../ui';

export interface TopBarProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onOpenSettings: () => void;
  onOpenAccount: () => void;
  onOpenAccountForPin: () => void;
  onOpenSyncCenter: () => void;
  pendingSyncCount?: number;
}

function formatCompactUserName(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatCompactPlantName(
  code: string,
  nameFa: string,
  nameEn: string,
  lang: 'fa' | 'en',
): string {
  if (code.toUpperCase() === 'NK') {
    return lang === 'fa' ? 'نیروگاه نکا' : 'Neka Plant';
  }
  const raw = lang === 'fa' ? nameFa : nameEn;
  return raw
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatOrgWithCode(name: string, code: string): string {
  const cleanCode = code.trim().toUpperCase();
  const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const base = name.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
  return `${base} (${cleanCode})`;
}

function stripRedundantCodeSuffix(name: string, code: string): string {
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return name.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
}

export function TopBar({
  searchQuery,
  onSearchChange,
  searchInputRef,
  onOpenSettings,
  onOpenAccount,
  onOpenAccountForPin,
  onOpenSyncCenter,
  pendingSyncCount = 0,
}: TopBarProps) {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs } = usePreferences();
  const {
    user,
    tenancy,
    quickUnlock,
    backendMode,
    reconnectingApi,
    retryLiveApi,
    switchProject,
    lockScreen,
  } = useAuth();
  const lang = prefs.language;

  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);
  const switcherRef = useRef<HTMLDivElement>(null);
  const retryTimerRef = useRef<number | null>(null);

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

  useEffect(() => {
    if (!switcherOpen) return undefined;
    const onOutside = (event: MouseEvent) => {
      if (switcherRef.current && !switcherRef.current.contains(event.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [switcherOpen]);

  useEffect(() => {
    if (backendMode === 'api') {
      setRetryFeedback(null);
    }
  }, [backendMode]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
    };
  }, []);

  const toggleLanguage = () => {
    setPrefs({ language: prefs.language === 'fa' ? 'en' : 'fa' });
  };

  const activeProjectCode = tenancy?.project.code ?? 'NK';
  const activeProjectFullName = tenancy
    ? lang === 'fa'
      ? tenancy.project.name_fa
      : tenancy.project.name_en
    : t('app.plantName');
  const activeProjectShortName = tenancy
    ? formatCompactPlantName(
        tenancy.project.code,
        tenancy.project.name_fa,
        tenancy.project.name_en,
        lang,
      )
    : t('app.plantShortName');
  const activeOrgName = tenancy?.organization
    ? lang === 'fa'
      ? tenancy.organization.name_fa
      : tenancy.organization.name_en
    : t('app.orgName');
  const activeRole = tenancy?.role ?? (user?.is_owner ? 'owner' : 'viewer');
  const fullUserName = user ? getLocalizedUserName(user, lang) : t('app.demoUser');
  const compactUserName = formatCompactUserName(fullUserName);

  const handleQuickLockClick = () => {
    if (!quickUnlock.pin_configured) {
      onOpenAccountForPin();
      return;
    }
    lockScreen();
  };

  return (
    <header
      data-testid="top-bar"
      className="glass halo-top z-30 flex w-full min-w-0 shrink-0 flex-wrap items-center justify-between gap-1.5 rounded-2xl px-2.5 py-2 sm:flex-nowrap sm:px-2.5"
    >
      {/* Brand (Mobile) + Multi-Tenant Active Plant Switcher */}
      <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2">
        <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
          <PowerCubeLogo
            theme={resolvedTheme}
            sunlight={prefs.sunlight}
            size={26}
            title={t('app.name')}
          />
          <span className="hidden text-sm font-extrabold text-fg sm:inline">{t('app.name')}</span>
        </div>

        <div ref={switcherRef} className="relative">
          <button
            type="button"
            data-testid="project-switcher-button"
            aria-expanded={switcherOpen}
            onClick={() => setSwitcherOpen((v) => !v)}
            title={`${activeOrgName} — ${activeProjectFullName}`}
            className="surface-inset inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-2 py-1.5 transition-colors duration-200 hover:bg-[rgb(var(--halo-1-rgb)/0.14)] focus-visible:outline-2 focus-visible:outline-accent sm:gap-2 sm:px-2.5"
          >
            <CodePill code={activeProjectCode} tone="accent" />
            <span className="hidden max-w-[116px] truncate whitespace-nowrap text-xs font-semibold text-fg sm:inline 2xl:max-w-[180px]">
              {activeProjectShortName}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
          </button>

          {switcherOpen ? (
            <div
              data-testid="project-switcher-menu"
              className="glass-panel absolute start-0 top-full z-50 mt-2 w-max min-w-[276px] max-w-[340px] rounded-2xl p-2.5 shadow-xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-line px-2 pb-2">
                <span className="whitespace-nowrap text-[11px] font-bold text-muted">
                  {t('tenancy.accessiblePlants')}
                </span>
                <StatusBadge tone="info" label={t(`roles.${activeRole}`)} />
              </div>
              <div className="mt-2 flex flex-col gap-1">
                {(tenancy?.accessible_projects ?? []).map((proj) => {
                  const isCurrent = proj.id === tenancy?.project.id;
                  return (
                    <button
                      key={proj.id}
                      type="button"
                      data-testid={`switch-project-${proj.code}`}
                      onClick={() => {
                        setSwitcherOpen(false);
                        if (!isCurrent) {
                          void switchProject(proj.id);
                        }
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs transition-colors duration-150 ${
                        isCurrent
                          ? 'nav-item-active font-bold text-fg'
                          : 'text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.12)]'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">
                          {stripRedundantCodeSuffix(
                            lang === 'fa' ? proj.name_fa : proj.name_en,
                            proj.code,
                          )}
                        </span>
                        <span className="block truncate text-[11px] text-muted">
                          {formatOrgWithCode(
                            lang === 'fa' ? proj.organization_name_fa : proj.organization_name_en,
                            proj.organization_code,
                          )}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <CodePill code={proj.code} tone={isCurrent ? 'accent' : 'default'} />
                        {isCurrent ? <Check className="h-3.5 w-3.5 text-accent" /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {backendMode === 'demo' ? (
          <div className="relative hidden md:inline-flex">
            <button
              type="button"
              data-testid="demo-mode-retry-btn"
              disabled={reconnectingApi}
              title={DEMO_MODE ? t('app.demoBadgeStaticTitle') : t('app.demoBadgeTitle')}
              aria-label={DEMO_MODE ? t('app.demoBadgeStaticTitle') : t('app.demoBadgeTitle')}
              onClick={() => {
                if (reconnectingApi) return;
                if (retryTimerRef.current !== null) {
                  window.clearTimeout(retryTimerRef.current);
                  retryTimerRef.current = null;
                }
                setRetryFeedback(null);
                void retryLiveApi().then((mode) => {
                  if (mode === 'demo') {
                    setRetryFeedback(
                      DEMO_MODE ? t('app.demoStaticBuildHint') : t('app.demoRetryFailed'),
                    );
                    retryTimerRef.current = window.setTimeout(() => {
                      setRetryFeedback(null);
                      retryTimerRef.current = null;
                    }, 4000);
                  }
                });
              }}
              className="inline-flex cursor-pointer rounded-full border-0 bg-transparent p-0 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-75"
            >
              <StatusBadge
                tone="info"
                label={reconnectingApi ? t('app.demoRetrying') : t('app.demoBadge')}
                className={reconnectingApi ? 'animate-pulse' : ''}
              />
            </button>
            {retryFeedback ? (
              <div
                role="status"
                data-testid="demo-mode-retry-feedback"
                className="glass-panel absolute start-0 top-full z-50 mt-2 w-72 rounded-xl border border-[rgb(var(--status-warning-rgb)/0.45)] px-3 py-2 text-[11px] leading-relaxed text-fg shadow-xl"
              >
                {retryFeedback}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Global Command Search (Ctrl+K) — Guaranteed unclipped placeholder on desktop */}
      <div className="relative order-3 w-full min-w-0 sm:order-2 sm:min-w-[200px] sm:max-w-lg sm:flex-1 lg:min-w-[240px]">
        <Search
          className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          ref={searchInputRef}
          data-testid="global-search-input"
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={
            backendMode === 'demo'
              ? t('common.searchPlaceholderCompact')
              : t('common.searchPlaceholder')
          }
          aria-label={t('common.searchPlaceholder')}
          className="surface-inset min-h-[var(--control-h)] w-full rounded-xl py-1.5 pe-3 ps-8 text-xs text-fg placeholder:text-muted/80 transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-accent sm:pe-[58px]"
        />
        <span className="pointer-events-none absolute end-1.5 top-1/2 hidden -translate-y-1/2 sm:inline-flex">
          <CodePill code="Ctrl+K" className="!px-1.5 text-[10.5px]" />
        </span>
      </div>

      {/* Quick Comfort Controls + Quick Lock + Account Menu */}
      <div className="order-2 flex shrink-0 items-center gap-1 sm:order-3">
        <button
          type="button"
          data-testid="sync-center-button"
          onClick={onOpenSyncCenter}
          aria-label={t('sync.pillTooltip')}
          title={t('sync.pillTooltip')}
          className="topbar-status-pill surface-inset relative inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-1.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-[rgb(var(--halo-1-rgb)/0.14)] focus-visible:outline-2 focus-visible:outline-accent sm:px-2"
        >
          {online ? (
            <Wifi className="h-3.5 w-3.5 text-success" aria-hidden="true" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
          )}
          <span className="hidden 2xl:inline">
            {online ? t('common.online') : t('common.offline')}
          </span>
          {pendingSyncCount > 0 ? (
            <span className="h-2 w-2 rounded-full bg-warning" aria-hidden="true" />
          ) : null}
        </button>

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

        <div className="hidden items-center gap-1 md:flex">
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
        </div>

        <AppButton
          variant="ghost"
          size="sm"
          className="topbar-util-btn"
          data-testid="quick-lock-button"
          onClick={handleQuickLockClick}
          aria-label={t('lock.buttonLabel')}
          title={t('lock.buttonLabel')}
          icon={<Lock className="h-4 w-4" aria-hidden="true" />}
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

        <button
          type="button"
          data-testid="account-menu-button"
          onClick={onOpenAccount}
          aria-label={`${fullUserName} — ${t(`roles.${activeRole}`)}`}
          title={`${fullUserName} — ${t(`roles.${activeRole}`)}`}
          className="surface-inset inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-1.5 py-1.5 transition-colors duration-200 hover:bg-[rgb(var(--halo-1-rgb)/0.14)] focus-visible:outline-2 focus-visible:outline-accent lg:px-2"
        >
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--halo-1-rgb)/0.2)] text-fg">
            <User className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span
            data-sensitive="true"
            className="privacy-sensitive hidden max-w-[126px] truncate whitespace-nowrap text-xs font-semibold text-fg lg:inline 2xl:max-w-[168px]"
          >
            {compactUserName}
          </span>
          {user?.trusted_email_badge ? (
            <Award
              className="hidden h-3.5 w-3.5 shrink-0 text-warning lg:inline"
              aria-hidden="true"
            />
          ) : null}
        </button>
      </div>
    </header>
  );
}
