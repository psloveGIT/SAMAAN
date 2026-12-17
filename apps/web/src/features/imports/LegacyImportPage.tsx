import type { EntityAlias, ImportBatch, ImportMappingProfile } from '@samaan/shared';
import { Database, FileSearch, History, Layers, Upload } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppTabs, PageHeader } from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import { useAuth } from '../auth/AuthProvider';
import { BatchHistoryTab } from './BatchHistoryTab';
import { ImportWizardTab } from './ImportWizardTab';
import { PdfMatcherTab } from './PdfMatcherTab';
import { ProfilesAliasesTab } from './ProfilesAliasesTab';
import { RecordsExplorerTab } from './RecordsExplorerTab';

export type ImportTabKey = 'wizard' | 'records' | 'pdfMatcher' | 'profiles' | 'history';

export interface LegacyImportPageProps {
  onBackToDashboard?: () => void;
}

export function LegacyImportPage({ onBackToDashboard }: LegacyImportPageProps) {
  const { t } = useTranslation();
  const { tenancy } = useAuth();

  const perms = tenancy?.permissions ?? [];
  const canStage = perms.includes('legacy_import.stage');
  const canCommit = perms.includes('legacy_import.commit');
  const canExport = perms.includes('export.excel_and_forms');
  const canViewFinancials = Boolean(tenancy?.can_view_financials);
  const projectId = tenancy?.project.id ?? null;

  const [activeTab, setActiveTab] = useState<ImportTabKey>(() => (canStage ? 'wizard' : 'records'));
  const [profiles, setProfiles] = useState<ImportMappingProfile[]>([]);
  const [aliases, setAliases] = useState<EntityAlias[]>([]);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [recordsRefreshSignal, setRecordsRefreshSignal] = useState(0);

  useEffect(() => {
    if (!canStage && (activeTab === 'wizard' || activeTab === 'profiles')) {
      setActiveTab('records');
    }
  }, [activeTab, canStage]);

  const loadProfilesAndBatches = useCallback(async () => {
    if (!projectId || !canStage) {
      setProfiles([]);
      setAliases([]);
      setBatches([]);
      setActiveBatchId(null);
      return;
    }
    const [pRes, bRes] = await Promise.all([
      samaanApi.importListProfiles(),
      samaanApi.importListBatches(),
    ]);
    setProfiles(pRes.profiles);
    setAliases(pRes.aliases);
    setBatches(bRes.batches);
    setActiveBatchId((prev) => {
      if (prev && bRes.batches.some((b) => b.id === prev)) return prev;
      return bRes.batches[0]?.id ?? null;
    });
  }, [canStage, projectId]);

  useEffect(() => {
    void loadProfilesAndBatches();
  }, [loadProfilesAndBatches]);

  const handleBatchesChanged = useCallback(
    async (nextBatch?: ImportBatch) => {
      await loadProfilesAndBatches();
      if (nextBatch) setActiveBatchId(nextBatch.id);
      if (nextBatch?.status === 'committed') {
        setRecordsRefreshSignal((n) => n + 1);
      }
    },
    [loadProfilesAndBatches],
  );

  const tabs: ReadonlyArray<{ key: ImportTabKey; icon: typeof Upload }> = [
    { key: 'wizard', icon: Upload },
    { key: 'records', icon: Database },
    { key: 'pdfMatcher', icon: FileSearch },
    { key: 'profiles', icon: Layers },
    { key: 'history', icon: History },
  ];

  return (
    <div
      className="flex min-w-0 flex-col gap-[var(--density-gap)]"
      data-testid="legacy-import-page"
    >
      <PageHeader
        title={t('imports.title')}
        subtitle={t('imports.subtitle')}
        onBack={onBackToDashboard}
        backLabel={t('imports.backToDashboard')}
      />

      <AppTabs
        variant="primary"
        ariaLabel={t('imports.title')}
        value={activeTab}
        onChange={setActiveTab}
        items={tabs.map(({ key, icon: Icon }) => ({
          key,
          label: t(`imports.tabs.${key}`),
          icon: <Icon className="h-4 w-4" aria-hidden="true" />,
          testId: `import-tab-${key}`,
        }))}
      />

      {activeTab === 'wizard' ? (
        <ImportWizardTab
          canStage={canStage}
          canCommit={canCommit}
          profiles={profiles}
          batches={batches}
          activeBatchId={activeBatchId}
          onSelectBatch={setActiveBatchId}
          onBatchesChanged={handleBatchesChanged}
          onGoToRecords={() => {
            setRecordsRefreshSignal((n) => n + 1);
            setActiveTab('records');
          }}
        />
      ) : activeTab === 'records' ? (
        <RecordsExplorerTab
          canViewFinancials={canViewFinancials}
          canExport={canExport}
          refreshSignal={recordsRefreshSignal}
        />
      ) : activeTab === 'pdfMatcher' ? (
        <PdfMatcherTab canStage={canStage} />
      ) : activeTab === 'profiles' ? (
        <ProfilesAliasesTab
          canStage={canStage}
          profiles={profiles}
          aliases={aliases}
          onChanged={loadProfilesAndBatches}
        />
      ) : (
        <BatchHistoryTab
          canStage={canStage}
          canExport={canExport}
          canViewFinancials={canViewFinancials}
          batches={batches}
          onOpenBatch={(id) => {
            setActiveBatchId(id);
            setActiveTab('wizard');
          }}
        />
      )}
    </div>
  );
}

export default LegacyImportPage;
