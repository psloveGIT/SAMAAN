import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton } from './AppButton';

export interface AppModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg' | 'xl';
  testId?: string;
}

const SIZE_CLASSES = {
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
} as const;

/**
 * 3-Part Fixed Modal (`max-h-[90vh] flex flex-col overflow-hidden`):
 * Fixed header + independently scrollable body + fixed footer.
 * Rendered at z-[9000] so the viewport-wide Eye-Care filter (z-[99999]) covers it uniformly.
 */
export function AppModal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'lg',
  testId = 'app-modal',
}: AppModalProps) {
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid={testId}
      className="fixed inset-0 z-[9000] flex items-center justify-center p-4"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('common.close')}
        onClick={onClose}
        className="samaan-scrim samaan-scrim-enter fixed inset-0 cursor-default"
      />
      <div
        className={`glass-panel halo-top samaan-modal-enter relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl ${SIZE_CLASSES[size]}`}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h3 id={titleId} className="text-base font-bold text-fg sm:text-lg">
              {title}
            </h3>
            {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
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
      </div>
    </div>
  );
}
