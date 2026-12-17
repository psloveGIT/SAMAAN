import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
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
 * Accessible Slide-Over Drawer portaled into `document.body` at z-[9000] so `<main>`
 * containment never traps it and the Eye-Care filter (z-[99999]) covers it uniformly.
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

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  const anchorClass = side === 'start' ? 'justify-start' : 'justify-end';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={testId}
      className={`fixed inset-0 z-[9000] isolate flex min-h-dvh w-full ${anchorClass}`}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('common.close')}
        data-testid={`${testId}-backdrop`}
        onClick={onClose}
        className="samaan-scrim samaan-scrim-enter absolute inset-0 z-0 h-full w-full cursor-default appearance-none border-0 p-0"
      />
      <aside
        className={`glass-panel halo-top relative z-10 flex h-dvh w-full flex-col overflow-hidden ${side === 'start' ? 'samaan-drawer-start' : 'samaan-drawer-end'} ${widthClass}`}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5 sm:py-4">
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

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-6 sm:px-5">{children}</div>

        {footer ? (
          <footer className="flex shrink-0 items-center justify-end gap-2.5 border-t border-line px-4 py-3 sm:px-5 sm:py-3.5">
            {footer}
          </footer>
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}
