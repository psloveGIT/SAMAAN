import { Building2, Link2, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, AppTabs, GlassCard, PageHeader } from '../../components/ui';
import { useFormat } from '../../lib/useFormat';
import { useAuth } from '../auth/AuthProvider';
import { AuditLogTab } from './AuditLogTab';
import { InvitesTab } from './InvitesTab';
import { OrgsProjectsTab } from './OrgsProjectsTab';
import { UsersApprovalsTab } from './UsersApprovalsTab';

export type AdminTabKey = 'users' | 'orgs' | 'invites' | 'audit';

export interface AdminConsolePageProps {
  onBackToDashboard: () => void;
  activeTab?: AdminTabKey;
  onTabChange?: (tab: AdminTabKey) => void;
}

export function AdminConsolePage({
  onBackToDashboard,
  activeTab: controlledTab,
  onTabChange,
}: AdminConsolePageProps) {
  const { t } = useTranslation();
  const { user, pendingUsersCount } = useAuth();
  const { num } = useFormat();
  const [internalTab, setInternalTab] = useState<AdminTabKey>('users');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: AdminTabKey) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };
  const [livePendingCount, setLivePendingCount] = useState(pendingUsersCount);

  // Strict route-level 403 Access Denied guard for non-owners
  if (!user?.is_owner) {
    return (
      <div
        data-testid="admin-access-denied"
        className="flex flex-1 items-center justify-center py-12"
      >
        <GlassCard halo className="flex max-w-md flex-col items-center gap-4 p-7 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[rgb(var(--status-danger-rgb)/0.14)] text-danger">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </span>
          <h2 className="text-lg font-extrabold text-fg">{t('admin.deniedTitle')}</h2>
          <p className="text-xs leading-relaxed text-muted">{t('admin.deniedSubtitle')}</p>
          <AppButton variant="primary" size="md" onClick={onBackToDashboard}>
            {t('admin.backToDashboard')}
          </AppButton>
        </GlassCard>
      </div>
    );
  }

  const tabs: readonly {
    key: AdminTabKey;
    label: string;
    icon: typeof Users;
    badge?: number;
  }[] = [
    { key: 'users', label: t('admin.tabs.users'), icon: Users, badge: livePendingCount },
    { key: 'orgs', label: t('admin.tabs.orgs'), icon: Building2 },
    { key: 'invites', label: t('admin.tabs.invites'), icon: Link2 },
    { key: 'audit', label: t('admin.tabs.audit'), icon: ShieldCheck },
  ];

  return (
    <div className="flex flex-col gap-[var(--density-gap)]" data-testid="admin-console-page">
      <PageHeader
        title={t('admin.title')}
        subtitle={t('admin.subtitle')}
        onBack={onBackToDashboard}
        backLabel={t('admin.backToDashboard')}
      />

      <AppTabs
        variant="primary"
        ariaLabel={t('admin.title')}
        value={activeTab}
        onChange={setActiveTab}
        items={tabs.map((tab) => {
          const Icon = tab.icon;
          return {
            key: tab.key,
            label: tab.label,
            icon: <Icon className="h-4 w-4" aria-hidden="true" />,
            badge: tab.badge && tab.badge > 0 ? num(tab.badge) : undefined,
            testId: `admin-tab-${tab.key}`,
          };
        })}
      />

      {activeTab === 'users' ? (
        <UsersApprovalsTab onPendingCountChange={setLivePendingCount} />
      ) : null}
      {activeTab === 'orgs' ? <OrgsProjectsTab /> : null}
      {activeTab === 'invites' ? <InvitesTab /> : null}
      {activeTab === 'audit' ? <AuditLogTab /> : null}
    </div>
  );
}
