import { LayoutDashboard, Menu, Plus, ScanLine, Search } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';

export interface MobileBottomBarProps {
  onFocusSearch: () => void;
  onOpenMenu: () => void;
  onOpenQuickActions: () => void;
  onScanQr: () => void;
  onScrollTop: () => void;
}

export function MobileBottomBar({
  onFocusSearch,
  onOpenMenu,
  onOpenQuickActions,
  onScanQr,
  onScrollTop,
}: MobileBottomBarProps) {
  const { t } = useTranslation();

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <nav
      data-testid="mobile-bottom-bar"
      aria-label={t('nav.mobile.menu')}
      className="glass halo-top fixed inset-x-0 bottom-0 z-40 flex h-16 items-center justify-around border-x-0 border-b-0 px-1 pt-1 pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <button
        type="button"
        onClick={onScrollTop}
        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-accent transition-colors duration-200 ease-out"
      >
        <LayoutDashboard className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="truncate text-[10.5px] font-semibold">{t('nav.mobile.dashboard')}</span>
      </button>

      <button
        type="button"
        onClick={onFocusSearch}
        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)]"
      >
        <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="truncate text-[10.5px] font-medium">{t('nav.mobile.search')}</span>
      </button>

      <button
        type="button"
        data-testid="mobile-qr-scan-btn"
        onClick={onScanQr}
        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)]"
      >
        <ScanLine className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="truncate text-[10.5px] font-medium">{t('nav.mobile.scan')}</span>
      </button>

      <button
        type="button"
        data-testid="mobile-quick-add-btn"
        onClick={onOpenQuickActions}
        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)]"
      >
        <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="truncate text-[10.5px] font-medium">{t('nav.mobile.quickAdd')}</span>
      </button>

      <button
        type="button"
        data-testid="mobile-menu-button"
        onClick={onOpenMenu}
        className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)]"
      >
        <Menu className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="truncate text-[10.5px] font-semibold">{t('nav.mobile.menu')}</span>
      </button>
    </nav>,
    document.body,
  );
}
