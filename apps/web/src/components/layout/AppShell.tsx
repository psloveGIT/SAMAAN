import {
  AlertTriangle,
  Building2,
  FileSpreadsheet,
  Info,
  Link2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useDynamicFavicon } from '../../brand/useDynamicFavicon';
import type { AdminTabKey } from '../../features/admin/AdminConsolePage';
import { useAuth } from '../../features/auth/AuthProvider';
import { QuickLockOverlay } from '../../features/auth/QuickLockOverlay';
import { useHotkeys } from '../../lib/useHotkeys';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton, AppDrawer, AppModal, StatusBadge } from '../ui';
import { AccountSessionsDrawer } from './AccountSessionsDrawer';
import { MobileBottomBar } from './MobileBottomBar';
import { QuickSettingsDrawer } from './QuickSettingsDrawer';
import { type AppRoute, DesktopSidebar, SidebarNavContent } from './Sidebar';
import { TopBar } from './TopBar';

export interface AppShellProps {
  activeRoute: AppRoute;
  onSelectRoute: (route: AppRoute) => void;
  onOpenAdminTab?: (tab: AdminTabKey) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  children: ReactNode;
}

export function AppShell({
  activeRoute,
  onSelectRoute,
  onOpenAdminTab,
  searchQuery,
  onSearchChange,
  children,
}: AppShellProps) {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs } = usePreferences();
  const { user, tenancy, quickUnlock, lockScreen, liveApiDegraded, reconnectingApi, retryLiveApi } =
    useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountFocusPin, setAccountFocusPin] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  useDynamicFavicon(resolvedTheme, prefs.sunlight);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg(null);
    }, 3200);
  }, []);

  const handleTogglePrivacy = useCallback(() => {
    setPrefs({ privacyBlur: !prefs.privacyBlur });
  }, [prefs.privacyBlur, setPrefs]);

  const handleFocusSearch = useCallback(() => {
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, []);

  const handleSelectDashboard = useCallback(() => {
    onSelectRoute('dashboard');
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [onSelectRoute]);

  const handleSelectAdmin = useCallback(() => {
    onSelectRoute('admin');
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [onSelectRoute]);

  const handleSelectImports = useCallback(() => {
    onSelectRoute('imports');
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [onSelectRoute]);

  useHotkeys({
    onTogglePrivacy: handleTogglePrivacy,
    onFocusSearch: handleFocusSearch,
  });

  const mobilePlantSubtitle = tenancy?.project
    ? prefs.language === 'fa'
      ? tenancy.project.name_fa
      : tenancy.project.name_en
    : t('app.plantName');

  return (
    <div className="app-canvas flex h-dvh w-full max-w-full gap-2 overflow-hidden p-2 sm:gap-3 sm:p-3">
      {/* Fixed-height pinned Desktop Sidebar with its own independent scroll */}
      <DesktopSidebar
        activeRoute={activeRoute}
        onOpenSettings={() => setSettingsOpen(true)}
        onSelectDashboard={handleSelectDashboard}
        onSelectAdmin={handleSelectAdmin}
        onSelectImports={handleSelectImports}
      />

      {/* Main Workspace Column */}
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2.5 overflow-hidden sm:gap-3">
        <TopBar
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          searchInputRef={searchInputRef}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenAccount={() => {
            setAccountFocusPin(false);
            setAccountOpen(true);
          }}
          onOpenAccountForPin={() => {
            setAccountFocusPin(true);
            setAccountOpen(true);
          }}
        />

        {liveApiDegraded && (
          <div
            role="status"
            data-testid="live-api-degraded-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[rgb(var(--status-warning-rgb)/0.45)] bg-[rgb(var(--status-warning-rgb)/0.14)] px-3 py-2 text-xs text-fg"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>{t('app.liveApiDegradedMsg')}</span>
            </div>
            <AppButton
              size="sm"
              variant="secondary"
              disabled={reconnectingApi}
              icon={
                <RefreshCw
                  className={`h-3.5 w-3.5 ${reconnectingApi ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              }
              onClick={() => void retryLiveApi()}
              data-testid="live-api-retry-btn"
            >
              {reconnectingApi ? t('app.demoRetrying') : t('common.refresh')}
            </AppButton>
          </div>
        )}

        <main
          ref={mainScrollRef}
          className="samaan-scroll-contain flex min-h-0 w-full min-w-0 flex-1 flex-col gap-[var(--density-gap)] overflow-x-hidden overflow-y-auto pb-24 pe-0.5 sm:pe-1 lg:pb-6"
        >
          {children}
        </main>
      </div>

      <MobileBottomBar
        onFocusSearch={handleFocusSearch}
        onOpenMenu={() => setMobileMenuOpen(true)}
        onOpenQuickActions={() => setQuickActionsOpen(true)}
        onScanQr={() => showToast(t('quickActions.qrComingSoonToast'))}
        onScrollTop={handleSelectDashboard}
      />

      {/* Mobile Navigation Drawer ALWAYS renders full expanded labels */}
      <AppDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        side="start"
        widthClass="max-w-xs"
        title={t('app.name')}
        subtitle={mobilePlantSubtitle}
        testId="mobile-nav-drawer"
      >
        <SidebarNavContent
          collapsed={false}
          activeRoute={activeRoute}
          onOpenSettings={() => {
            setMobileMenuOpen(false);
            setSettingsOpen(true);
          }}
          onSelectDashboard={() => {
            setMobileMenuOpen(false);
            handleSelectDashboard();
          }}
          onSelectAdmin={() => {
            setMobileMenuOpen(false);
            handleSelectAdmin();
          }}
          onSelectImports={() => {
            setMobileMenuOpen(false);
            handleSelectImports();
          }}
        />
      </AppDrawer>

      <AppModal
        open={quickActionsOpen}
        onClose={() => setQuickActionsOpen(false)}
        title={t('quickActions.title')}
        subtitle={t('quickActions.subtitle')}
        size="md"
        testId="quick-actions-modal"
        footer={
          <AppButton variant="secondary" size="md" onClick={() => setQuickActionsOpen(false)}>
            {t('common.close')}
          </AppButton>
        }
      >
        <div className="flex flex-col gap-4">
          {user?.is_owner ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-bold text-muted">{t('quickActions.adminSection')}</p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  data-testid="quick-action-admin"
                  onClick={() => {
                    setQuickActionsOpen(false);
                    if (onOpenAdminTab) onOpenAdminTab('users');
                    else handleSelectAdmin();
                  }}
                  className="surface-inset flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-start transition-colors duration-150 hover:bg-[rgb(var(--halo-1-rgb)/0.14)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--halo-1-rgb)/0.18)] text-accent">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-fg">
                      {t('quickActions.openAdmin')}
                    </span>
                    <span className="block text-xs text-muted">
                      {t('quickActions.openAdminDesc')}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="quick-action-orgs"
                  onClick={() => {
                    setQuickActionsOpen(false);
                    if (onOpenAdminTab) onOpenAdminTab('orgs');
                    else handleSelectAdmin();
                  }}
                  className="surface-inset flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-start transition-colors duration-150 hover:bg-[rgb(var(--halo-1-rgb)/0.14)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--halo-1-rgb)/0.18)] text-accent">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-fg">
                      {t('quickActions.addOrgPlant')}
                    </span>
                    <span className="block text-xs text-muted">
                      {t('quickActions.addOrgPlantDesc')}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="quick-action-invites"
                  onClick={() => {
                    setQuickActionsOpen(false);
                    if (onOpenAdminTab) onOpenAdminTab('invites');
                    else handleSelectAdmin();
                  }}
                  className="surface-inset flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-start transition-colors duration-150 hover:bg-[rgb(var(--halo-1-rgb)/0.14)]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--halo-1-rgb)/0.18)] text-accent">
                    <Link2 className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-fg">
                      {t('quickActions.createInvite')}
                    </span>
                    <span className="block text-xs text-muted">
                      {t('quickActions.createInviteDesc')}
                    </span>
                  </span>
                </button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <p className="text-xs font-bold text-muted">{t('quickActions.generalSection')}</p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-testid="quick-action-imports"
                onClick={() => {
                  setQuickActionsOpen(false);
                  handleSelectImports();
                }}
                className="surface-inset flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-start transition-colors duration-150 hover:bg-[rgb(var(--halo-1-rgb)/0.14)]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--halo-1-rgb)/0.18)] text-accent">
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-fg">
                    {t('quickActions.openImports')}
                  </span>
                  <span className="block text-xs text-muted">
                    {t('quickActions.openImportsDesc')}
                  </span>
                </span>
              </button>
              <button
                type="button"
                data-testid="quick-action-search"
                onClick={() => {
                  setQuickActionsOpen(false);
                  window.setTimeout(() => handleFocusSearch(), 40);
                }}
                className="surface-inset flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-start transition-colors duration-150 hover:bg-[rgb(var(--halo-1-rgb)/0.14)]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--halo-1-rgb)/0.14)] text-fg">
                  <Search className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-fg">
                    {t('quickActions.quickSearch')}
                  </span>
                  <span className="block text-xs text-muted">
                    {t('quickActions.quickSearchDesc')}
                  </span>
                </span>
              </button>
              <button
                type="button"
                data-testid="quick-action-account"
                onClick={() => {
                  setQuickActionsOpen(false);
                  setAccountFocusPin(false);
                  setAccountOpen(true);
                }}
                className="surface-inset flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-start transition-colors duration-150 hover:bg-[rgb(var(--halo-1-rgb)/0.14)]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--halo-1-rgb)/0.14)] text-fg">
                  <User className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-fg">
                    {t('quickActions.openAccount')}
                  </span>
                  <span className="block text-xs text-muted">
                    {t('quickActions.openAccountDesc')}
                  </span>
                </span>
              </button>
              <button
                type="button"
                data-testid="quick-action-lock"
                onClick={() => {
                  setQuickActionsOpen(false);
                  if (!quickUnlock.pin_configured) {
                    setAccountFocusPin(true);
                    setAccountOpen(true);
                  } else {
                    lockScreen();
                  }
                }}
                className="surface-inset flex w-full cursor-pointer items-center gap-3 rounded-xl p-3 text-start transition-colors duration-150 hover:bg-[rgb(var(--halo-1-rgb)/0.14)]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--halo-1-rgb)/0.14)] text-fg">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-fg">
                    {t('quickActions.quickLock')}
                  </span>
                  <span className="block text-xs text-muted">
                    {t('quickActions.quickLockDesc')}
                  </span>
                </span>
              </button>
            </div>
          </div>

          <div className="surface-inset flex items-start gap-2.5 rounded-xl p-3 text-xs text-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <StatusBadge
                tone="neutral"
                showDot={false}
                label={t('quickActions.futureDocsBadge')}
                className="w-fit"
              />
              <p className="leading-relaxed">{t('quickActions.futureDocsNote')}</p>
            </div>
          </div>
        </div>
      </AppModal>

      <QuickSettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <AccountSessionsDrawer
        open={accountOpen}
        focusPinSetup={accountFocusPin}
        onClose={() => {
          setAccountOpen(false);
          setAccountFocusPin(false);
        }}
      />
      <QuickLockOverlay />

      {toastMsg && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="status"
              aria-live="polite"
              data-testid="mobile-qr-toast"
              className="glass-panel fixed inset-x-4 bottom-20 z-[9300] mx-auto flex max-w-sm items-center gap-2 rounded-2xl px-4 py-3 text-xs font-semibold text-fg shadow-xl lg:bottom-6"
            >
              <Info className="h-4 w-4 shrink-0 text-info" aria-hidden="true" />
              <span>{toastMsg}</span>
            </div>,
            document.body,
          )
        : null}

      {/* Topmost Viewport-Wide Eye-Care Blue-Light Filter Overlay (portaled above modals/drawers) */}
      {typeof document !== 'undefined'
        ? createPortal(<div className="eyecare-overlay" aria-hidden="true" />, document.body)
        : null}
    </div>
  );
}
