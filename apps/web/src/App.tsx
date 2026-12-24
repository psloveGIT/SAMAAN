import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import type { AppRoute } from './components/layout/Sidebar';
import { GlassCard, GlassSkeleton } from './components/ui';
import { AdminConsolePage, type AdminTabKey } from './features/admin/AdminConsolePage';
import { AuthProvider, useAuth } from './features/auth/AuthProvider';
import { AuthScreen } from './features/auth/AuthScreen';
import { PendingApprovalView } from './features/auth/PendingApprovalView';
import type {
  DiscrepancySubTab,
  InventoryControlSubTab,
  ProcurementSubTab,
} from './features/control/controlTypes';
import { DashboardPage } from './features/dashboard/DashboardPage';
import type { OpsNavTarget } from './features/operations/opsTypes';
import { PreferencesProvider } from './preferences/PreferencesProvider';

const LegacyImportPage = lazy(() => import('./features/imports/LegacyImportPage'));
const OperationsPage = lazy(() => import('./features/operations/OperationsPage'));
const DiscrepanciesControlPage = lazy(() => import('./features/control/DiscrepanciesControlPage'));
const InventoryControlPage = lazy(() => import('./features/control/InventoryControlPage'));
const ProcurementLiquidityPage = lazy(() => import('./features/control/ProcurementLiquidityPage'));

function readHashRoute(): AppRoute {
  if (typeof window === 'undefined') return 'dashboard';
  const clean = window.location.hash.replace(/^#\/?/, '');
  if (clean.startsWith('admin')) return 'admin';
  if (clean.startsWith('imports')) return 'imports';
  if (clean.startsWith('operations')) return 'operations';
  if (clean.startsWith('discrepancies')) return 'discrepancies';
  if (clean.startsWith('inventory-control')) return 'inventoryControl';
  if (clean.startsWith('procurement')) return 'procurement';
  return 'dashboard';
}

function hashForRoute(route: AppRoute): string {
  if (route === 'admin') return '#/admin';
  if (route === 'imports') return '#/imports';
  if (route === 'operations') return '#/operations';
  if (route === 'discrepancies') return '#/discrepancies';
  if (route === 'inventoryControl') return '#/inventory-control';
  if (route === 'procurement') return '#/procurement';
  return '#/dashboard';
}

function SamaanRootContent() {
  const { initialized, user, pendingApproval } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => readHashRoute());
  const [adminTab, setAdminTab] = useState<AdminTabKey>('users');
  const [opsTarget, setOpsTarget] = useState<OpsNavTarget>({ tab: 'overview' });
  const [opsCreateSignal, setOpsCreateSignal] = useState(0);
  const [discrepancyTab, setDiscrepancyTab] = useState<DiscrepancySubTab>('mer');
  const [inventoryTab, setInventoryTab] = useState<InventoryControlSubTab>('locationMove');
  const [procurementTab, setProcurementTab] = useState<ProcurementSubTab>('pr');
  const prevUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const onHashChange = () => setActiveRoute(readHashRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Normalize browser hash cleanly to #/login when unauthenticated, and reset to #/dashboard on login/logout
  useEffect(() => {
    if (!initialized || typeof window === 'undefined') return;
    const prevId = prevUserIdRef.current;
    const currId = user?.id ?? null;

    if (!currId) {
      if (prevId) {
        setActiveRoute('dashboard');
      }
      if (window.location.hash !== '#/login') {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}#/login`,
        );
      }
    } else if (!prevId || window.location.hash === '#/login') {
      const targetHash = hashForRoute(activeRoute);
      if (window.location.hash !== targetHash) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}${targetHash}`,
        );
      }
    }

    prevUserIdRef.current = currId;
  }, [activeRoute, initialized, user?.id]);

  const handleSelectRoute = useCallback((route: AppRoute) => {
    setActiveRoute(route);
    if (typeof window !== 'undefined') {
      const targetHash = hashForRoute(route);
      if (window.location.hash !== targetHash) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}${targetHash}`,
        );
      }
    }
  }, []);

  const handleOpenAdminTab = useCallback(
    (tab: AdminTabKey) => {
      setAdminTab(tab);
      handleSelectRoute('admin');
    },
    [handleSelectRoute],
  );

  const handleOpenOperations = useCallback(
    (target: OpsNavTarget) => {
      setOpsTarget({ tab: target.tab, subTab: target.subTab });
      if (target.openCreate) {
        setOpsCreateSignal((n) => n + 1);
      }
      handleSelectRoute('operations');
    },
    [handleSelectRoute],
  );

  const handleOpenDiscrepancies = useCallback(
    (tab?: DiscrepancySubTab) => {
      if (tab) setDiscrepancyTab(tab);
      handleSelectRoute('discrepancies');
    },
    [handleSelectRoute],
  );

  const handleOpenInventoryControl = useCallback(() => {
    handleSelectRoute('inventoryControl');
  }, [handleSelectRoute]);

  const handleOpenProcurement = useCallback(
    (tab?: ProcurementSubTab) => {
      if (tab) setProcurementTab(tab);
      handleSelectRoute('procurement');
    },
    [handleSelectRoute],
  );

  if (!initialized) {
    return (
      <div className="app-canvas flex min-h-dvh w-full items-center justify-center p-6">
        <GlassCard halo className="w-full max-w-sm p-6">
          <GlassSkeleton lines={4} />
        </GlassCard>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (pendingApproval) {
    return <PendingApprovalView />;
  }

  return (
    <AppShell
      activeRoute={activeRoute}
      activeOpsTarget={opsTarget}
      activeDiscrepancyTab={discrepancyTab}
      activeProcurementTab={procurementTab}
      onSelectRoute={handleSelectRoute}
      onOpenOperations={handleOpenOperations}
      onOpenDiscrepancies={handleOpenDiscrepancies}
      onOpenInventoryControl={handleOpenInventoryControl}
      onOpenProcurement={handleOpenProcurement}
      onOpenAdminTab={handleOpenAdminTab}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
    >
      {activeRoute === 'admin' ? (
        <AdminConsolePage
          activeTab={adminTab}
          onTabChange={setAdminTab}
          onBackToDashboard={() => handleSelectRoute('dashboard')}
        />
      ) : activeRoute === 'operations' ? (
        <Suspense
          fallback={
            <GlassCard halo className="p-6">
              <GlassSkeleton lines={6} />
            </GlassCard>
          }
        >
          <OperationsPage
            target={opsTarget}
            createSignal={opsCreateSignal}
            onTargetChange={setOpsTarget}
            onBackToDashboard={() => handleSelectRoute('dashboard')}
          />
        </Suspense>
      ) : activeRoute === 'discrepancies' ? (
        <Suspense
          fallback={
            <GlassCard halo className="p-6">
              <GlassSkeleton lines={6} />
            </GlassCard>
          }
        >
          <DiscrepanciesControlPage
            activeTab={discrepancyTab}
            onTabChange={setDiscrepancyTab}
            onBackToDashboard={() => handleSelectRoute('dashboard')}
          />
        </Suspense>
      ) : activeRoute === 'inventoryControl' ? (
        <Suspense
          fallback={
            <GlassCard halo className="p-6">
              <GlassSkeleton lines={6} />
            </GlassCard>
          }
        >
          <InventoryControlPage
            activeTab={inventoryTab}
            onTabChange={setInventoryTab}
            onBackToDashboard={() => handleSelectRoute('dashboard')}
          />
        </Suspense>
      ) : activeRoute === 'procurement' ? (
        <Suspense
          fallback={
            <GlassCard halo className="p-6">
              <GlassSkeleton lines={6} />
            </GlassCard>
          }
        >
          <ProcurementLiquidityPage
            activeTab={procurementTab}
            onTabChange={setProcurementTab}
            onBackToDashboard={() => handleSelectRoute('dashboard')}
          />
        </Suspense>
      ) : activeRoute === 'imports' ? (
        <Suspense
          fallback={
            <GlassCard halo className="p-6">
              <GlassSkeleton lines={6} />
            </GlassCard>
          }
        >
          <LegacyImportPage onBackToDashboard={() => handleSelectRoute('dashboard')} />
        </Suspense>
      ) : (
        <DashboardPage searchQuery={searchQuery} />
      )}
    </AppShell>
  );
}

export function App() {
  return (
    <PreferencesProvider>
      <AuthProvider>
        <SamaanRootContent />
      </AuthProvider>
    </PreferencesProvider>
  );
}
