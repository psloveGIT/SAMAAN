import { LayoutDashboard, Menu, Plus, ScanLine, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface MobileBottomBarProps {
  onFocusSearch: () => void;
  onOpenMenu: () => void;
  onOpenSettings: () => void;
  onScrollTop: () => void;
}

export function MobileBottomBar({
  onFocusSearch,
  onOpenMenu,
  onOpenSettings,
  onScrollTop,
}: MobileBottomBarProps) {
  const { t } = useTranslation();

  return (
    <nav
      aria-label={t('nav.mobile.menu')}
      className="glass halo-top fixed inset-x-2 bottom-2 z-30 flex items-center justify-around rounded-2xl px-1 py-1 lg:hidden"
    >
      <button
        type="button"
        onClick={onScrollTop}
        className="flex min-h-[44px] min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-accent transition-colors duration-200 ease-out"
      >
        <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
        <span className="text-[11px] font-semibold">{t('nav.mobile.dashboard')}</span>
      </button>

      <button
        type="button"
        onClick={onFocusSearch}
        className="flex min-h-[44px] min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)]"
      >
        <Search className="h-5 w-5" aria-hidden="true" />
        <span className="text-[11px] font-medium">{t('nav.mobile.search')}</span>
      </button>

      <button
        type="button"
        disabled
        className="flex min-h-[44px] min-w-[54px] cursor-not-allowed flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-muted opacity-65"
      >
        <ScanLine className="h-5 w-5" aria-hidden="true" />
        <span className="text-[11px] font-medium">{t('nav.mobile.scan')}</span>
      </button>

      <button
        type="button"
        onClick={onOpenSettings}
        className="flex min-h-[44px] min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)]"
      >
        <Plus className="h-5 w-5" aria-hidden="true" />
        <span className="text-[11px] font-medium">{t('nav.mobile.quickAdd')}</span>
      </button>

      <button
        type="button"
        data-testid="mobile-menu-button"
        onClick={onOpenMenu}
        className="flex min-h-[44px] min-w-[54px] cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)]"
      >
        <Menu className="h-5 w-5" aria-hidden="true" />
        <span className="text-[11px] font-semibold">{t('nav.mobile.menu')}</span>
      </button>
    </nav>
  );
}
