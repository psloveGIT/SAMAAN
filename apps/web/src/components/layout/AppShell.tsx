import { type ReactNode, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDynamicFavicon } from '../../brand/useDynamicFavicon';
import { useHotkeys } from '../../lib/useHotkeys';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppDrawer } from '../ui';
import { MobileBottomBar } from './MobileBottomBar';
import { QuickSettingsDrawer } from './QuickSettingsDrawer';
import { DesktopSidebar, SidebarNavContent } from './Sidebar';
import { TopBar } from './TopBar';

export interface AppShellProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  children: ReactNode;
}

export function AppShell({ searchQuery, onSearchChange, children }: AppShellProps) {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs } = usePreferences();
  const [settingsOpen, setSettingsOpen] = useState(false);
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

  const handleScrollTop = useCallback(() => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useHotkeys({
    onTogglePrivacy: handleTogglePrivacy,
    onFocusSearch: handleFocusSearch,
  });

  return (
    <div className="app-canvas flex h-dvh w-full gap-3 overflow-hidden p-3">
      {/* Fixed-height pinned Desktop Sidebar with its own independent scroll */}
      <DesktopSidebar
        onOpenSettings={() => setSettingsOpen(true)}
        onSelectDashboard={handleScrollTop}
      />

      {/* Right/Left Workspace Column: Pinned TopBar + Independently Scrolling Main Content */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden">
        <TopBar
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          searchInputRef={searchInputRef}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <main
          ref={mainScrollRef}
          className="samaan-scroll-contain flex min-h-0 flex-1 flex-col gap-[var(--density-gap)] overflow-y-auto pb-20 pe-1 lg:pb-4"
        >
          {children}
        </main>
      </div>

      <MobileBottomBar
        onFocusSearch={handleFocusSearch}
        onOpenMenu={() => setMobileMenuOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onScrollTop={handleScrollTop}
      />

      {/* Mobile Navigation Drawer ALWAYS renders full expanded labels, ignoring desktop sidebarCollapsed */}
      <AppDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        side="start"
        widthClass="max-w-xs"
        title={t('app.name')}
        subtitle={t('app.plantName')}
        testId="mobile-nav-drawer"
      >
        <SidebarNavContent
          collapsed={false}
          onOpenSettings={() => {
            setMobileMenuOpen(false);
            setSettingsOpen(true);
          }}
          onSelectDashboard={() => {
            setMobileMenuOpen(false);
            handleScrollTop();
          }}
        />
      </AppDrawer>

      <QuickSettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* Topmost Viewport-Wide Eye-Care Blue-Light Filter Overlay (covers drawers, modals & popovers) */}
      <div className="eyecare-overlay" aria-hidden="true" />
    </div>
  );
}
