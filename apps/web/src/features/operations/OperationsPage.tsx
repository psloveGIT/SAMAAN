import {
  ArrowLeft,
  ArrowRight,
  ClipboardCheck,
  FileOutput,
  LayoutDashboard,
  RefreshCw,
  Scale,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppButton, AppTabs, GlassCard, PageHeader } from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type { OpsBmrCalculationDto, OpsSummaryDto } from '../../lib/apiTypes';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { useAuth } from '../auth/AuthProvider';
import { ArrivalOpiTab } from './ArrivalOpiTab';
import { GcvTab } from './GcvTab';
import { GuardTempTab } from './GuardTempTab';
import { LotLedgerDrawer } from './LotLedgerDrawer';
import { MivTab } from './MivTab';
import { OpsOverviewTab } from './OpsOverviewTab';
import type {
  OpsArrivalOpiSubTab,
  OpsGuardTempSubTab,
  OpsNavTarget,
  OpsSmrBmrSubTab,
  OpsTabKey,
} from './opsTypes';
import { SmrBmrTab } from './SmrBmrTab';

export interface OperationsPageProps {
  target: OpsNavTarget;
  createSignal: number;
  onTargetChange: (next: OpsNavTarget) => void;
  onBackToDashboard: () => void;
}

export function OperationsPage({
  target,
  createSignal,
  onTargetChange,
  onBackToDashboard,
}: OperationsPageProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { tenancy } = useAuth();

  const [summary, setSummary] = useState<OpsSummaryDto | null>(null);
  const [bmrCalc, setBmrCalc] = useState<OpsBmrCalculationDto | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [ledgerLotId, setLedgerLotId] = useState<string | null>(null);

  const permissions = useMemo(() => new Set(tenancy?.permissions ?? []), [tenancy?.permissions]);
  const role = tenancy?.role ?? 'viewer';

  const canFieldDraft = permissions.has('field_draft.create') || role === 'owner';
  const canDraft = permissions.has('document.draft') || role === 'owner';
  const canPost = permissions.has('document.post') || role === 'owner';
  const canReverse = permissions.has('document.reverse') || role === 'owner';
  const canApproveSpare = permissions.has('stock_count.approve') || role === 'owner';
  const guardPluginEnabled = tenancy?.project.feature_flags?.['plugins.guard_pre_entry'] !== false;
  const activeProjectId = tenancy?.project.id ?? '';

  const loadHeaderData = useCallback(async () => {
    try {
      const [sumRes, bmrRes] = await Promise.all([
        samaanApi.opsGetSummary(),
        samaanApi.opsCalculateBmr(),
      ]);
      setSummary(sumRes);
      setBmrCalc(bmrRes);
    } catch {
      // Tab-level calls surface actionable error messages
    }
  }, []);

  useEffect(() => {
    if (!activeProjectId) return;
    void loadHeaderData();
  }, [activeProjectId, loadHeaderData]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  const handleChanged = useCallback(() => {
    void loadHeaderData();
  }, [loadHeaderData]);

  const handleTabChange = (key: string) => {
    const nextTab = key as OpsTabKey;
    if (nextTab === 'guardTemp') {
      onTargetChange({ tab: 'guardTemp', subTab: 'guard' });
    } else if (nextTab === 'arrivalOpi') {
      onTargetChange({ tab: 'arrivalOpi', subTab: 'arrival' });
    } else if (nextTab === 'smrBmr') {
      onTargetChange({ tab: 'smrBmr', subTab: 'smr' });
    } else {
      onTargetChange({ tab: nextTab });
    }
  };

  const BackIcon = prefs.language === 'fa' ? ArrowRight : ArrowLeft;

  return (
    <div className="flex flex-col gap-4" data-testid="operations-page">
      <PageHeader
        title={t('ops.title')}
        subtitle={t('ops.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
              onClick={handleChanged}
            >
              {t('common.refresh')}
            </AppButton>
            <AppButton
              variant="secondary"
              size="sm"
              icon={<BackIcon className="h-4 w-4" aria-hidden="true" />}
              onClick={onBackToDashboard}
            >
              {t('common.backToDashboard')}
            </AppButton>
          </div>
        }
      />

      {toast ? (
        <GlassCard
          variant="inset"
          role="status"
          data-testid="ops-toast"
          className="border border-success/40 px-4 py-2.5 text-xs font-semibold text-success"
        >
          {toast}
        </GlassCard>
      ) : null}

      <AppTabs
        variant="primary"
        ariaLabel={t('ops.title')}
        value={target.tab}
        onChange={handleTabChange}
        items={[
          {
            key: 'overview',
            label: t('ops.tabs.overview'),
            icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
            testId: 'ops-tab-overview',
          },
          {
            key: 'guardTemp',
            label: t('ops.tabs.guardTemp'),
            icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
            testId: 'ops-tab-guardTemp',
          },
          {
            key: 'arrivalOpi',
            label: t('ops.tabs.arrivalOpi'),
            icon: <ClipboardCheck className="h-4 w-4" aria-hidden="true" />,
            testId: 'ops-tab-arrivalOpi',
          },
          {
            key: 'gcv',
            label: t('ops.tabs.gcv'),
            icon: <Truck className="h-4 w-4" aria-hidden="true" />,
            testId: 'ops-tab-gcv',
          },
          {
            key: 'miv',
            label: t('ops.tabs.miv'),
            icon: <FileOutput className="h-4 w-4" aria-hidden="true" />,
            testId: 'ops-tab-miv',
          },
          {
            key: 'smrBmr',
            label: t('ops.tabs.smrBmr'),
            icon: <Scale className="h-4 w-4" aria-hidden="true" />,
            testId: 'ops-tab-smrBmr',
          },
        ]}
      />

      {target.tab === 'overview' ? (
        <OpsOverviewTab
          summary={summary}
          lotLines={bmrCalc?.lines ?? []}
          canDraft={canDraft}
          onNavigateTarget={onTargetChange}
          onOpenLotLedger={setLedgerLotId}
        />
      ) : target.tab === 'guardTemp' ? (
        <GuardTempTab
          initialSubTab={(target.subTab as OpsGuardTempSubTab) ?? 'guard'}
          createSignal={createSignal}
          guardPreEntryEnabled={guardPluginEnabled}
          canFieldDraft={canFieldDraft}
          canDraft={canDraft}
          onSubTabChange={(subTab) => onTargetChange({ tab: 'guardTemp', subTab })}
          onChanged={handleChanged}
          onToast={setToast}
          onNavigateTarget={onTargetChange}
        />
      ) : target.tab === 'arrivalOpi' ? (
        <ArrivalOpiTab
          initialSubTab={(target.subTab as OpsArrivalOpiSubTab) ?? 'arrival'}
          createSignal={createSignal}
          lotLines={bmrCalc?.lines ?? []}
          canDraft={canDraft}
          canPost={canPost}
          canReverse={canReverse}
          onSubTabChange={(subTab) => onTargetChange({ tab: 'arrivalOpi', subTab })}
          onChanged={handleChanged}
          onToast={setToast}
          onOpenLotLedger={setLedgerLotId}
        />
      ) : target.tab === 'gcv' ? (
        <GcvTab
          lotLines={bmrCalc?.lines ?? []}
          createSignal={createSignal}
          canDraft={canDraft}
          canPost={canPost}
          canReverse={canReverse}
          onChanged={handleChanged}
          onToast={setToast}
          onOpenLotLedger={setLedgerLotId}
        />
      ) : target.tab === 'miv' ? (
        <MivTab
          lotLines={bmrCalc?.lines ?? []}
          createSignal={createSignal}
          canDraft={canDraft}
          canPost={canPost}
          canReverse={canReverse}
          canApproveSpare={canApproveSpare}
          onChanged={handleChanged}
          onToast={setToast}
          onOpenLotLedger={setLedgerLotId}
        />
      ) : (
        <SmrBmrTab
          initialSubTab={(target.subTab as OpsSmrBmrSubTab) ?? 'smr'}
          createSignal={createSignal}
          bmrCalc={bmrCalc}
          canDraft={canDraft}
          canPost={canPost}
          canReverse={canReverse}
          onSubTabChange={(subTab) => onTargetChange({ tab: 'smrBmr', subTab })}
          onChanged={handleChanged}
          onToast={setToast}
          onOpenLotLedger={setLedgerLotId}
        />
      )}

      <LotLedgerDrawer lotId={ledgerLotId} onClose={() => setLedgerLotId(null)} />
    </div>
  );
}

export default OperationsPage;
