import { useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import type { AppRoute } from './components/layout/Sidebar';
import { GlassCard, GlassSkeleton } from './components/ui';
import { AdminConsolePage } from './features/admin/AdminConsolePage';
import { AuthProvider, useAuth } from './features/auth/AuthProvider';
import { AuthScreen } from './features/auth/AuthScreen';
import { PendingApprovalView } from './features/auth/PendingApprovalView';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { PreferencesProvider } from './preferences/PreferencesProvider';

function readHashRoute(): AppRoute {
  if (typeof window === 'undefined') return 'dashboard';
  return window.location.hash.replace(/^#\/?/, '').startsWith('admin') ? 'admin' : 'dashboard';
}

function SamaanRootContent() {
  const { initialized, user, pendingApproval } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeRoute, setActiveRoute] = useState<AppRoute>(() => readHashRoute());
  const prevUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    const onHashChange = () => setActiveRoute(readHashRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Reset route to dashboard whenever a user logs out so a subsequent login lands cleanly on Dashboard
  useEffect(() => {
    const prevId = prevUserIdRef.current;
    const currId = user?.id ?? null;
    if (prevId && !currId) {
      setActiveRoute('dashboard');
      if (typeof window !== 'undefined' && window.location.hash.includes('admin')) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}#/dashboard`,
        );
      }
    }
    prevUserIdRef.current = currId;
  }, [user?.id]);

  const handleSelectRoute = useCallback((route: AppRoute) => {
    setActiveRoute(route);
    if (typeof window !== 'undefined') {
      const targetHash = route === 'admin' ? '#/admin' : '#/dashboard';
      if (window.location.hash !== targetHash) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}${targetHash}`,
        );
      }
    }
  }, []);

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
      onSelectRoute={handleSelectRoute}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
    >
      {activeRoute === 'admin' ? (
        <AdminConsolePage onBackToDashboard={() => handleSelectRoute('dashboard')} />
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
