import { isModuleEnabled, type ModuleKey, resolveFeatureFlags } from '@samaan/shared';
import { ChevronLeft, ChevronRight, Settings } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { SamaanLogo } from '../../brand/SamaanLogo';
import { useAuth } from '../../features/auth/AuthProvider';
import type { DiscrepancySubTab, ProcurementSubTab } from '../../features/control/controlTypes';
import type { OpsNavTarget } from '../../features/operations/opsTypes';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { AppButton } from '../ui';
import { NAV_GROUP_ORDER, NAV_ITEMS } from './navConfig';

export type AppRoute =
  | 'dashboard'
  | 'operations'
  | 'discrepancies'
  | 'inventoryControl'
  | 'procurement'
  | 'admin'
  | 'imports';

export interface SidebarContentProps {
  collapsed: boolean;
  excludeSettings?: boolean;
  activeRoute: AppRoute;
  activeOpsTarget?: OpsNavTarget;
  activeDiscrepancyTab?: DiscrepancySubTab;
  activeProcurementTab?: ProcurementSubTab;
  onOpenSettings: () => void;
  onSelectDashboard: () => void;
  onSelectOperations: (target?: OpsNavTarget) => void;
  onSelectDiscrepancies?: (tab?: DiscrepancySubTab) => void;
  onSelectInventoryControl?: () => void;
  onSelectProcurement?: (tab?: ProcurementSubTab) => void;
  onSelectAdmin: () => void;
  onSelectImports: () => void;
}

export function SidebarNavContent({
  collapsed,
  excludeSettings = false,
  activeRoute,
  activeOpsTarget,
  activeDiscrepancyTab,
  activeProcurementTab,
  onOpenSettings,
  onSelectDashboard,
  onSelectOperations,
  onSelectDiscrepancies,
  onSelectInventoryControl,
  onSelectProcurement,
  onSelectAdmin,
  onSelectImports,
}: SidebarContentProps) {
  const { t } = useTranslation();
  const { user, tenancy, pendingUsersCount } = useAuth();
  const { num } = useFormat();
  const isOwner = Boolean(user?.is_owner);
  const perms = tenancy?.permissions ?? [];

  const flags = useMemo(
    () =>
      resolveFeatureFlags(
        'standard',
        tenancy?.project.feature_flags as Partial<Record<ModuleKey, boolean>> | undefined,
      ),
    [tenancy?.project.feature_flags],
  );
  const visibleItems = useMemo(
    () =>
      NAV_ITEMS.filter(
        (item) =>
          isModuleEnabled(flags, item.moduleKey) &&
          !(excludeSettings && item.action === 'settings') &&
          !(item.ownerOnly && !isOwner) &&
          (!item.anyPermission || item.anyPermission.some((p) => perms.includes(p))),
      ),
    [excludeSettings, flags, isOwner, perms],
  );

  return (
    <nav
      aria-label={t('app.name')}
      className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-2.5 pt-3 pb-4"
    >
      {NAV_GROUP_ORDER.map((groupKey) => {
        const items = visibleItems.filter((item) => item.group === groupKey);
        if (items.length === 0) return null;

        return (
          <div key={groupKey} className="flex flex-col gap-1">
            {!collapsed ? (
              <p className="overflow-hidden whitespace-nowrap px-2.5 pb-1 text-[11px] font-bold tracking-wide text-muted transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]">
                {t(`nav.groups.${groupKey}`)}
              </p>
            ) : (
              <div className="mx-2 my-1 border-t border-line" aria-hidden="true" />
            )}

            {items.map((item) => {
              const Icon = item.icon;
              const isDashboard = item.action === 'dashboard';
              const isOperations = item.action === 'operations';
              const isDiscrepancies = item.action === 'discrepancies';
              const isInventoryControl = item.action === 'inventoryControl';
              const isProcurement = item.action === 'procurement';
              const isAdmin = item.action === 'admin';
              const isImports = item.action === 'imports';
              const isSettings = item.action === 'settings';
              const isActive =
                (isDashboard && activeRoute === 'dashboard') ||
                (isOperations &&
                  activeRoute === 'operations' &&
                  item.opsTarget?.tab === (activeOpsTarget?.tab ?? 'overview') &&
                  (!item.opsTarget?.subTab || item.opsTarget.subTab === activeOpsTarget?.subTab)) ||
                (isDiscrepancies &&
                  activeRoute === 'discrepancies' &&
                  (item.discrepancyTab === 'repResupply'
                    ? activeDiscrepancyTab === 'repResupply'
                    : activeDiscrepancyTab !== 'repResupply')) ||
                (isInventoryControl && activeRoute === 'inventoryControl') ||
                (isProcurement &&
                  activeRoute === 'procurement' &&
                  (item.procurementTab === 'liquidity'
                    ? activeProcurementTab === 'liquidity'
                    : activeProcurementTab !== 'liquidity')) ||
                (isAdmin && activeRoute === 'admin') ||
                (isImports && activeRoute === 'imports');
              const label = t(item.labelKey);

              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`nav-item-${item.id}`}
                  disabled={!item.implemented}
                  title={collapsed ? label : undefined}
                  onClick={() => {
                    if (isSettings) {
                      onOpenSettings();
                    } else if (isDashboard) {
                      onSelectDashboard();
                    } else if (isOperations) {
                      onSelectOperations(item.opsTarget);
                    } else if (isDiscrepancies) {
                      onSelectDiscrepancies?.(item.discrepancyTab);
                    } else if (isInventoryControl) {
                      onSelectInventoryControl?.();
                    } else if (isProcurement) {
                      onSelectProcurement?.(item.procurementTab);
                    } else if (isAdmin) {
                      onSelectAdmin();
                    } else if (isImports) {
                      onSelectImports();
                    }
                  }}
                  className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-[var(--density-nav-py)] text-start text-[13px] font-medium transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-accent ${
                    isActive
                      ? 'nav-item-active cursor-pointer font-semibold text-fg'
                      : item.implemented
                        ? 'cursor-pointer text-fg hover:bg-[rgb(var(--halo-1-rgb)/0.12)]'
                        : 'cursor-not-allowed text-muted/80 opacity-75'
                  } ${collapsed ? 'justify-center' : 'justify-between'}`}
                >
                  <span className="flex min-w-0 items-center gap-2 overflow-hidden">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                    {!collapsed ? (
                      <span className="overflow-hidden whitespace-nowrap leading-snug transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]">
                        {label}
                      </span>
                    ) : null}
                  </span>
                  {!collapsed && isAdmin && pendingUsersCount > 0 ? (
                    <span className="shrink-0 rounded-full bg-[rgb(var(--status-warning-rgb)/0.2)] px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums text-warning">
                      {num(pendingUsersCount)}
                    </span>
                  ) : null}
                  {!collapsed && !item.implemented ? (
                    <span className="surface-inset shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-muted">
                      {t('common.comingSoon')}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

export interface DesktopSidebarProps {
  activeRoute: AppRoute;
  activeOpsTarget?: OpsNavTarget;
  activeDiscrepancyTab?: DiscrepancySubTab;
  activeProcurementTab?: ProcurementSubTab;
  onOpenSettings: () => void;
  onSelectDashboard: () => void;
  onSelectOperations: (target?: OpsNavTarget) => void;
  onSelectDiscrepancies?: (tab?: DiscrepancySubTab) => void;
  onSelectInventoryControl?: () => void;
  onSelectProcurement?: (tab?: ProcurementSubTab) => void;
  onSelectAdmin: () => void;
  onSelectImports: () => void;
}

function formatOrgWithCode(name: string, code?: string): string {
  const trimmed = name.trim();
  if (!code) return trimmed;
  const cleanCode = code.trim().toUpperCase();
  const escaped = cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const base = trimmed.replace(new RegExp(`\\s*\\(${escaped}\\)\\s*$`, 'i'), '').trim();
  return `${base} (${cleanCode})`;
}

export function DesktopSidebar({
  activeRoute,
  activeOpsTarget,
  activeDiscrepancyTab,
  activeProcurementTab,
  onOpenSettings,
  onSelectDashboard,
  onSelectOperations,
  onSelectDiscrepancies,
  onSelectInventoryControl,
  onSelectProcurement,
  onSelectAdmin,
  onSelectImports,
}: DesktopSidebarProps) {
  const { t } = useTranslation();
  const { prefs, resolvedTheme, setPrefs } = usePreferences();
  const { tenancy } = useAuth();
  const collapsed = prefs.sidebarCollapsed;
  const isFa = prefs.language === 'fa';

  const orgDisplayName = tenancy?.organization
    ? formatOrgWithCode(
        isFa ? tenancy.organization.name_fa : tenancy.organization.name_en,
        tenancy.organization.code,
      )
    : formatOrgWithCode(t('app.orgName'), 'MD1');

  const ToggleIcon = isFa
    ? collapsed
      ? ChevronLeft
      : ChevronRight
    : collapsed
      ? ChevronRight
      : ChevronLeft;

  return (
    <aside
      data-testid="desktop-sidebar"
      className={`glass halo-top samaan-scroll-contain hidden h-full shrink-0 flex-col overflow-hidden rounded-2xl transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] lg:flex ${
        collapsed ? 'w-[78px]' : 'w-[284px]'
      }`}
    >
      {collapsed ? (
        <div className="flex shrink-0 flex-col items-center gap-2 border-b border-line px-2 py-3">
          <SamaanLogo
            theme={resolvedTheme}
            sunlight={prefs.sunlight}
            size={38}
            title={t('app.name')}
            className="shrink-0"
          />
          <AppButton
            variant="secondary"
            size="sm"
            data-testid="sidebar-expand-button"
            onClick={() => setPrefs({ sidebarCollapsed: false })}
            aria-label={t('common.expandSidebar')}
            title={t('common.expandSidebar')}
            icon={<ToggleIcon className="h-4 w-4" aria-hidden="true" />}
          />
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-3 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <SamaanLogo
              theme={resolvedTheme}
              sunlight={prefs.sunlight}
              size={38}
              title={t('app.name')}
              className="shrink-0"
            />
            <div className="min-w-0 overflow-hidden whitespace-nowrap transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]">
              <p className="truncate text-base font-extrabold tracking-tight text-fg">
                {t('app.name')}
              </p>
              <p className="truncate text-xs font-medium text-muted">{orgDisplayName}</p>
            </div>
          </div>
          <AppButton
            variant="ghost"
            size="sm"
            data-testid="sidebar-collapse-button"
            onClick={() => setPrefs({ sidebarCollapsed: true })}
            aria-label={t('common.toggleSidebar')}
            title={t('common.toggleSidebar')}
            icon={<ToggleIcon className="h-4 w-4" aria-hidden="true" />}
          />
        </div>
      )}

      <SidebarNavContent
        collapsed={collapsed}
        excludeSettings
        activeRoute={activeRoute}
        activeOpsTarget={activeOpsTarget}
        activeDiscrepancyTab={activeDiscrepancyTab}
        activeProcurementTab={activeProcurementTab}
        onOpenSettings={onOpenSettings}
        onSelectDashboard={onSelectDashboard}
        onSelectOperations={onSelectOperations}
        onSelectDiscrepancies={onSelectDiscrepancies}
        onSelectInventoryControl={onSelectInventoryControl}
        onSelectProcurement={onSelectProcurement}
        onSelectAdmin={onSelectAdmin}
        onSelectImports={onSelectImports}
      />

      {/* Always-pinned 1-click Settings gear right above footer */}
      <div className="shrink-0 border-t border-line px-2.5 py-2">
        <button
          type="button"
          data-testid="sidebar-pinned-settings"
          title={collapsed ? t('nav.items.settings') : undefined}
          aria-label={t('nav.items.settings')}
          onClick={onOpenSettings}
          className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-[var(--density-nav-py)] text-start text-[13px] font-medium text-fg transition-colors duration-200 ease-out hover:bg-[rgb(var(--halo-1-rgb)/0.12)] focus-visible:outline-2 focus-visible:outline-accent ${
            collapsed ? 'justify-center' : 'justify-start'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!collapsed ? (
            <span className="overflow-hidden whitespace-nowrap leading-snug transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]">
              {t('nav.items.settings')}
            </span>
          ) : null}
        </button>
      </div>

      {!collapsed ? (
        <div className="shrink-0 border-t border-line px-3.5 py-2.5">
          <p className="truncate text-[11px] font-medium text-muted">{t('app.versionBadge')}</p>
        </div>
      ) : null}
    </aside>
  );
}
