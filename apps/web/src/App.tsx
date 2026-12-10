import { useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { PreferencesProvider } from './preferences/PreferencesProvider';

export function App() {
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <PreferencesProvider>
      <AppShell searchQuery={searchQuery} onSearchChange={setSearchQuery}>
        <DashboardPage searchQuery={searchQuery} />
      </AppShell>
    </PreferencesProvider>
  );
}
