import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton } from './AppButton';
import { SectionHeader } from './SectionHeader';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
  actions?: ReactNode;
  className?: string;
}

/**
 * Single uniform page-level header used across Dashboard, Admin Console,
 * Legacy Excel Import, and all future pages (Phases 3–8).
 * Guarantees identical typography, spacing, and RTL/LTR Back button geometry.
 */
export function PageHeader({
  title,
  subtitle,
  onBack,
  backLabel,
  actions,
  className = '',
}: PageHeaderProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const BackIcon = prefs.language === 'fa' ? ArrowRight : ArrowLeft;

  const combinedActions =
    onBack || actions ? (
      <>
        {actions}
        {onBack ? (
          <AppButton
            variant="secondary"
            size="sm"
            data-testid="page-header-back-btn"
            icon={<BackIcon className="h-4 w-4" aria-hidden="true" />}
            onClick={onBack}
          >
            {backLabel ?? t('common.backToDashboard')}
          </AppButton>
        ) : null}
      </>
    ) : undefined;

  return (
    <SectionHeader
      title={title}
      subtitle={subtitle}
      actions={combinedActions}
      className={className}
    />
  );
}
