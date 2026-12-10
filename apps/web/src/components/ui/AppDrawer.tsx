import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton } from './AppButton';

export interface AppDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: 'start' | 'end';
  widthClass?: string;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}

/**
 * Accessible Slide-Over Drawer rendered at z-[9000] so the viewport-wide Eye-Care filter
 * (z-[99999]) tints drawers uniformly along with the underlying workspace.
 */
export function AppDrawer({
  open,
  onClose,
  title,
  subtitle,
  side = 'end',
  widthClass = 'max-w-md',
  children,
  footer,
  testId = 'app-drawer',
}: AppDrawerProps) {
  const { t } = useTranslation();
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.documentElement.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const anchorClass = side === 'start' ? 'justify-start' : 'justify-end';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={testId}
      className={`fixed inset-0 z-[9000] flex ${anchorClass}`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('common.close')}
        onClick={onClose}
        className="samaan-scrim samaan-scrim-enter fixed inset-0 cursor-default"
      />
      <aside
        className={`glass-panel halo-top relative z-10 flex h-dvh w-full flex-col overflow-hidden ${side === 'start' ? 'samaan-drawer-start' : 'samaan-drawer-end'} ${widthClass}`}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-bold text-fg">
              {title}
            </h3>
            {subtitle ? (
              <p className="mt-0.5 text-xs leading-relaxed text-muted">{subtitle}</p>
            ) : null}
          </div>
          <AppButton
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label={t('common.close')}
            icon={<X className="h-4 w-4" aria-hidden="true" />}
          />
        </header>

        <div className="flex-1 overflow-y-auto px-5 pt-4 pb-6">{children}</div>

        {footer ? (
          <footer className="flex shrink-0 items-center justify-end gap-2.5 border-t border-line px-5 py-3.5">
            {footer}
          </footer>
        ) : null}
      </aside>
    </div>
  );
}
