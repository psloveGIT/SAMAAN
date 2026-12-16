import { type ReactNode, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useDynamicFavicon } from '../../brand/useDynamicFavicon';
import { useAuth } from '../../features/auth/AuthProvider';
import { QuickLockOverlay } from '../../features/auth/QuickLockOverlay';
import { useHotkeys } from '../../lib/useHotkeys';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppDrawer } from '../ui';
import { AccountSessionsDrawer } from './AccountSessionsDrawer';
import { MobileBottomBar } from './MobileBottomBar';
import { QuickSettingsDrawer } from './QuickSettingsDrawer';
import { type AppRoute, DesktopSidebar, SidebarNavContent } from './Sidebar';
import { TopBar } from './TopBar';

export interface AppShellProps {
  activeRoute: AppRoute;
  onSelectRoute: (route: AppRoute) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  children: ReactNode;
}

export function AppShell({
  activeRoute,
  onSelectRoute,
  searchQuery,
  onSearchChange,
  children,
}: AppShellProps) {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs } = usePreferences();
  const { tenancy } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountFocusPin, setAccountFocusPin] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  useDynamicFavicon(resolvedTheme, prefs.sunlight);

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
        onOpenSettings={() => setSettingsOpen(true)}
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
        />
      </AppDrawer>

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

      {/* Topmost Viewport-Wide Eye-Care Blue-Light Filter Overlay (portaled above modals/drawers) */}
      {typeof document !== 'undefined'
        ? createPortal(<div className="eyecare-overlay" aria-hidden="true" />, document.body)
        : null}
    </div>
  );
}
