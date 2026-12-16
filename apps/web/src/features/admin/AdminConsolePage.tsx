import { Building2, Link2, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, GlassCard, SectionHeader } from '../../components/ui';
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
      <SectionHeader
        title={t('admin.title')}
        subtitle={t('admin.subtitle')}
        actions={
          <AppButton variant="secondary" size="md" onClick={onBackToDashboard}>
            {t('admin.backToDashboard')}
          </AppButton>
        }
      />

      {/* 4-Tab Bar (horizontal smooth scroll on mobile, wrap on sm+) */}
      <GlassCard className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto p-1.5 sm:flex-wrap sm:gap-2 sm:p-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              data-testid={`admin-tab-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className={`flex min-h-[38px] shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors duration-200 ${
                active ? 'nav-item-active text-fg' : 'text-muted hover:text-fg'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.badge && tab.badge > 0 ? (
                <span className="rounded-full bg-[rgb(var(--status-warning-rgb)/0.2)] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-warning">
                  {num(tab.badge)}
                </span>
              ) : null}
            </button>
          );
        })}
      </GlassCard>

      {activeTab === 'users' ? (
        <UsersApprovalsTab onPendingCountChange={setLivePendingCount} />
      ) : null}
      {activeTab === 'orgs' ? <OrgsProjectsTab /> : null}
      {activeTab === 'invites' ? <InvitesTab /> : null}
      {activeTab === 'audit' ? <AuditLogTab /> : null}
    </div>
  );
}
