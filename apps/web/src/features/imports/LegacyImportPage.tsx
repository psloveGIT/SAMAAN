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

const isOpenBatch = (b: ImportBatch) => b.status === 'staged' || b.status === 'reviewed';

export interface LegacyImportPageProps {
  onBackToDashboard?: () => void;
}

export function LegacyImportPage({ onBackToDashboard }: LegacyImportPageProps) {
  const { t } = useTranslation();
  const { user, tenancy } = useAuth();
  const isOwner = Boolean(user?.is_owner);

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
  const [archiveBatchId, setArchiveBatchId] = useState<string | null>(null);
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
    const open = bRes.batches.filter(isOpenBatch);
    setActiveBatchId((prev) => {
      if (prev && bRes.batches.some((b) => b.id === prev)) return prev;
      return open[0]?.id ?? null;
    });
  }, [canStage, projectId]);

  useEffect(() => {
    void loadProfilesAndBatches();
  }, [loadProfilesAndBatches]);

  const handleBatchesChanged = useCallback(
    async (nextBatch?: ImportBatch) => {
      await loadProfilesAndBatches();
      if (nextBatch) {
        setActiveBatchId(nextBatch.id);
        if (nextBatch.status !== 'committed') {
          setArchiveBatchId(null);
        }
      }
      if (nextBatch?.status === 'committed') {
        setRecordsRefreshSignal((n) => n + 1);
      }
    },
    [loadProfilesAndBatches],
  );

  const handleStartNewUpload = useCallback(() => {
    setArchiveBatchId(null);
    setActiveBatchId(null);
  }, []);

  const handleSelectTab = useCallback(
    (next: ImportTabKey) => {
      if (next === 'wizard' && activeTab !== 'wizard') {
        setArchiveBatchId(null);
        setActiveBatchId((prev) => {
          const current = prev ? batches.find((b) => b.id === prev) : undefined;
          if (current && isOpenBatch(current)) return current.id;
          return batches.find(isOpenBatch)?.id ?? null;
        });
      }
      setActiveTab(next);
    },
    [activeTab, batches],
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
        onChange={handleSelectTab}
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
          isArchiveView={Boolean(archiveBatchId && archiveBatchId === activeBatchId)}
          onSelectBatch={(id) => {
            setArchiveBatchId(null);
            setActiveBatchId(id);
          }}
          onStartNewUpload={handleStartNewUpload}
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
          isOwner={isOwner}
          batches={batches}
          onOpenBatch={(id) => {
            const target = batches.find((b) => b.id === id);
            setArchiveBatchId(target?.status === 'committed' ? id : null);
            setActiveBatchId(id);
            setActiveTab('wizard');
          }}
          onDataCleared={() => {
            setBatches([]);
            setArchiveBatchId(null);
            setActiveBatchId(null);
            setRecordsRefreshSignal((n) => n + 1);
            void loadProfilesAndBatches();
          }}
        />
      )}
    </div>
  );
}

export default LegacyImportPage;
