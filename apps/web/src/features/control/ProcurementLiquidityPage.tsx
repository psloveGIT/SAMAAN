import {
  computeLiquidityTotalIrr,
  DEFAULT_PM_CEILING_IRR,
  dec,
  evaluateProcurementCeiling,
  type LiquidityCostType,
  type PrBasisOfSupply,
  type PrUrgency,
  tehranToday,
} from '@samaan/shared';
import { AlertTriangle, ArrowLeft, CheckCircle2, Eye, Lock, Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppDrawer,
  AppFilterPills,
  AppModal,
  AppTabs,
  CodePill,
  DataTable,
  type DataTableColumn,
  FormField,
  GlassCard,
  GlassSkeleton,
  JalaliDatePicker,
  KpiCard,
  PageHeader,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type {
  ControlLiquidityDto,
  ControlMrDto,
  ControlPurchaseRequestDetailDto,
  ControlPurchaseRequestDto,
  ControlSummaryDto,
} from '../../lib/apiTypes';
import { useFormat } from '../../lib/useFormat';
import { useAuth } from '../auth/AuthProvider';
import {
  controlStatusTone,
  formatControlError,
  formatIrrAmount,
  SELECT_CLS,
} from './controlHelpers';
import type { ProcurementSubTab } from './controlTypes';

export interface ProcurementLiquidityPageProps {
  activeTab: ProcurementSubTab;
  onTabChange: (tab: ProcurementSubTab) => void;
  onBackToDashboard: () => void;
}

export default function ProcurementLiquidityPage({
  activeTab,
  onTabChange,
  onBackToDashboard,
}: ProcurementLiquidityPageProps) {
  const { t } = useTranslation();
  const { tenancy } = useAuth();
  const { num, qty, date } = useFormat();

  const perms = tenancy?.permissions ?? [];
  const canViewLiquidity = Boolean(
    tenancy?.can_view_financials || perms.includes('liquidity.view'),
  );
  const canEditLiquidity = perms.includes('liquidity.edit');
  const canCreatePr = perms.includes('purchase_request.create');
  const canDraft = perms.includes('document.draft');

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<ControlSummaryDto | null>(null);
  const [prs, setPrs] = useState<ControlPurchaseRequestDto[]>([]);
  const [prsRedacted, setPrsRedacted] = useState(false);
  const [mrs, setMrs] = useState<ControlMrDto[]>([]);
  const [liquidity, setLiquidity] = useState<ControlLiquidityDto[]>([]);
  const [liqFilter, setLiqFilter] = useState<'all' | LiquidityCostType>('all');
  const [toast, setToast] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setPageError(null);
    try {
      const [sumRes, prRes, mrRes, liqRes] = await Promise.all([
        samaanApi.controlSummary(),
        samaanApi.controlListPurchaseRequests(),
        samaanApi.controlListMrs(),
        canViewLiquidity ? samaanApi.controlListLiquidity() : Promise.resolve({ items: [] }),
      ]);
      setSummary(sumRes);
      setPrs(prRes.items);
      setPrsRedacted(Boolean(prRes.financials_redacted || !canViewLiquidity));
      setMrs(mrRes.items);
      setLiquidity(liqRes.items);
    } catch (err) {
      setPageError(formatControlError(err, t, qty));
    } finally {
      setLoading(false);
    }
  }, [canViewLiquidity, qty, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // ── Purchase Request state ──────────────────────────────────────────────────
  const [prCreateOpen, setPrCreateOpen] = useState(false);
  const [prNo, setPrNo] = useState('');
  const [prUrgency, setPrUrgency] = useState<PrUrgency>('normal');
  const [prUnit, setPrUnit] = useState('GAS1');
  const [prBasis, setPrBasis] = useState<PrBasisOfSupply>('a');
  const [prDesc, setPrDesc] = useState('');
  const [prQty, setPrQty] = useState('1');
  const [prUom, setPrUom] = useState('PCS');
  const [prBudget, setPrBudget] = useState('0');
  const [prError, setPrError] = useState<string | null>(null);
  const [prSaving, setPrSaving] = useState(false);
  const [prDrawer, setPrDrawer] = useState<ControlPurchaseRequestDetailDto | null>(null);

  const liveCeiling = useMemo(
    () =>
      evaluateProcurementCeiling(
        [{ estimated_budget_irr: prBudget || '0' }],
        DEFAULT_PM_CEILING_IRR,
      ),
    [prBudget],
  );

  const openPrCreate = async () => {
    setPrError(null);
    setPrDesc('');
    setPrQty('1');
    setPrUom('PCS');
    setPrBudget('100000000');
    setPrBasis('a');
    setPrUrgency('normal');
    try {
      const next = await samaanApi.controlNextNumber('purchase_request');
      setPrNo(next.next_no);
    } catch {
      setPrNo('');
    }
    setPrCreateOpen(true);
  };

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prDesc.trim() || !prQty.trim() || dec(prQty).lte(0)) {
      setPrError(t('common.requiredField'));
      return;
    }
    setPrSaving(true);
    setPrError(null);
    try {
      const created = await samaanApi.controlCreatePurchaseRequest({
        request_no: prNo.trim() || undefined,
        request_date: tehranToday(),
        has_attachment: false,
        urgency: prUrgency,
        unit_code: prUnit.trim() || null,
        basis_of_supply: prBasis,
        status: 'submitted',
        lines: [
          {
            description: prDesc.trim(),
            qty: prQty.trim(),
            uom: prUom.trim() || 'PCS',
            estimated_budget_irr: prBudget.trim() || '0',
            delivered_qty: '0',
            qc_hse_confirmed: false,
          },
        ],
      });
      setPrCreateOpen(false);
      showToast(t('control.procurement.pr.createdToast', { no: created.requestNo }));
      await loadAll();
    } catch (err) {
      setPrError(formatControlError(err, t, qty));
    } finally {
      setPrSaving(false);
    }
  };

  // ── MR state ────────────────────────────────────────────────────────────────
  const [mrCreateOpen, setMrCreateOpen] = useState(false);
  const [mrNo, setMrNo] = useState('');
  const [mrRequester, setMrRequester] = useState('');
  const [mrDesc, setMrDesc] = useState('');
  const [mrQty, setMrQty] = useState('1');
  const [mrUom, setMrUom] = useState('PCS');
  const [mrError, setMrError] = useState<string | null>(null);

  const openMrCreate = async () => {
    setMrError(null);
    setMrRequester('');
    setMrDesc('');
    setMrQty('1');
    try {
      const next = await samaanApi.controlNextNumber('mr');
      setMrNo(next.next_no);
    } catch {
      setMrNo('');
    }
    setMrCreateOpen(true);
  };

  const handleCreateMr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mrRequester.trim() || !mrDesc.trim()) {
      setMrError(t('common.requiredField'));
      return;
    }
    try {
      const created = await samaanApi.controlCreateMr({
        mr_no: mrNo.trim() || undefined,
        request_date: tehranToday(),
        requester_name: mrRequester.trim(),
        description: mrDesc.trim(),
        qty: mrQty.trim() || '1',
        uom: mrUom.trim() || 'PCS',
        status: 'submitted',
      });
      setMrCreateOpen(false);
      showToast(t('control.procurement.mr.createdToast', { no: created.mrNo }));
      await loadAll();
    } catch (err) {
      setMrError(formatControlError(err, t, qty));
    }
  };

  // ── Liquidity state ─────────────────────────────────────────────────────────
  const [liqModalOpen, setLiqModalOpen] = useState(false);
  const [liqPayee, setLiqPayee] = useState('');
  const [liqCostType, setLiqCostType] = useState<LiquidityCostType>('freight');
  const [liqFreight, setLiqFreight] = useState('0');
  const [liqUnloading, setLiqUnloading] = useState('0');
  const [liqDate, setLiqDate] = useState(tehranToday());
  const [liqError, setLiqError] = useState<string | null>(null);
  const [liqSaving, setLiqSaving] = useState(false);

  const liveLiqTotal = useMemo(() => {
    try {
      return computeLiquidityTotalIrr(liqFreight || '0', liqUnloading || '0');
    } catch {
      return '0';
    }
  }, [liqFreight, liqUnloading]);

  const handleCreateLiquidity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liqPayee.trim()) {
      setLiqError(t('common.requiredField'));
      return;
    }
    setLiqSaving(true);
    setLiqError(null);
    try {
      const created = await samaanApi.controlCreateLiquidity({
        request_date: liqDate,
        payee_name: liqPayee.trim(),
        cost_type: liqCostType,
        freight_amount_irr: liqFreight.trim() || '0',
        unloading_amount_irr: liqUnloading.trim() || '0',
        status: 'draft',
      });
      setLiqModalOpen(false);
      showToast(t('control.procurement.liquidity.createdToast', { no: created.requestNo ?? '-' }));
      await loadAll();
    } catch (err) {
      setLiqError(formatControlError(err, t, qty));
    } finally {
      setLiqSaving(false);
    }
  };

  const filteredLiquidity = useMemo(
    () => (liqFilter === 'all' ? liquidity : liquidity.filter((r) => r.costType === liqFilter)),
    [liqFilter, liquidity],
  );

  const prColumns: readonly DataTableColumn<ControlPurchaseRequestDto>[] = [
    {
      key: 'requestNo',
      header: t('control.procurement.pr.docNo'),
      widthPx: 144,
      cell: (r) => <CodePill code={r.requestNo} tone="accent" />,
    },
    {
      key: 'requestDate',
      header: t('control.procurement.pr.date'),
      widthPx: 118,
      cell: (r) => <bdi dir="ltr">{date(r.requestDate).text}</bdi>,
    },
    {
      key: 'basis',
      header: t('control.procurement.pr.basis'),
      widthPx: 112,
      cell: (r) => <span>{t(`control.basisShort.${r.basisOfSupply}`)}</span>,
    },
    {
      key: 'totalEstimatedIrr',
      header: t('control.procurement.pr.totalEstimated'),
      widthPx: 196,
      cell: (r) =>
        prsRedacted || r.financials_redacted || !canViewLiquidity ? (
          <span data-testid="pr-financials-redacted-badge">
            <StatusBadge tone="neutral" label={t('control.procurement.pr.financialsRedacted')} />
          </span>
        ) : (
          <span className="privacy-sensitive font-bold tabular-nums text-fg">
            {formatIrrAmount(r.totalEstimatedIrr, num, t)}
          </span>
        ),
    },
    {
      key: 'ceiling',
      header: t('control.procurement.pr.pmCeiling'),
      widthPx: 210,
      cell: (r) =>
        r.requiresDeputyPmApproval ? (
          <span data-testid="pr-ceiling-badge">
            <StatusBadge tone="warning" label={t('control.procurement.pr.deputyPmRequired')} />
          </span>
        ) : (
          <StatusBadge tone="success" label={t('control.procurement.pr.withinPmCeiling')} />
        ),
    },
    {
      key: 'status',
      header: t('common.details'),
      widthPx: 144,
      cell: (r) => (
        <StatusBadge
          tone={controlStatusTone(r.status)}
          label={t(`control.statuses.${r.status}`, { defaultValue: r.status })}
        />
      ),
    },
    {
      key: 'actions',
      header: '',
      widthPx: 112,
      cell: (r) => (
        <AppButton
          size="sm"
          variant="secondary"
          icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={async () => {
            const detail = await samaanApi.controlGetPurchaseRequest(r.id);
            setPrDrawer(detail);
          }}
          data-testid={`open-pr-${r.requestNo}`}
        >
          {t('common.open')}
        </AppButton>
      ),
    },
  ];

  const mrColumns: readonly DataTableColumn<ControlMrDto>[] = [
    {
      key: 'mrNo',
      header: t('control.procurement.mr.docNo'),
      widthPx: 144,
      cell: (r) => <CodePill code={r.mrNo} tone="accent" />,
    },
    {
      key: 'requestDate',
      header: t('control.procurement.mr.date'),
      widthPx: 120,
      cell: (r) => <bdi dir="ltr">{date(r.requestDate).text}</bdi>,
    },
    {
      key: 'description',
      header: t('control.procurement.mr.description'),
      widthPx: 240,
      cell: (r) => <span className="truncate text-sm">{r.description}</span>,
    },
    {
      key: 'qty',
      header: t('control.procurement.mr.qty'),
      widthPx: 110,
      cell: (r) => (
        <span className="font-semibold tabular-nums">
          {qty(r.qty)} {r.uom}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('common.details'),
      widthPx: 144,
      cell: (r) => (
        <StatusBadge
          tone={controlStatusTone(r.status)}
          label={t(`control.statuses.${r.status}`, { defaultValue: r.status })}
        />
      ),
    },
  ];

  const liqColumns: readonly DataTableColumn<ControlLiquidityDto>[] = [
    {
      key: 'requestNo',
      header: t('control.procurement.liquidity.docNo'),
      widthPx: 144,
      cell: (r) => (r.requestNo ? <CodePill code={r.requestNo} tone="accent" /> : <span>-</span>),
    },
    {
      key: 'payeeName',
      header: t('control.procurement.liquidity.payee'),
      widthPx: 200,
      cell: (r) => <span className="privacy-sensitive truncate text-sm">{r.payeeName ?? '-'}</span>,
    },
    {
      key: 'costType',
      header: t('control.procurement.liquidity.costType'),
      widthPx: 120,
      cell: (r) => (
        <span>
          {r.costType ? t(`control.costTypes.${r.costType}`, { defaultValue: r.costType }) : '-'}
        </span>
      ),
    },
    {
      key: 'totalAmountIrr',
      header: t('control.procurement.liquidity.totalIrr'),
      widthPx: 176,
      cell: (r) => (
        <span className="privacy-sensitive font-bold tabular-nums text-fg">
          {formatIrrAmount(r.totalAmountIrr, num, t)}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('common.details'),
      widthPx: 128,
      cell: (r) => (
        <StatusBadge
          tone={controlStatusTone(r.status)}
          label={t(`control.statuses.${r.status}`, { defaultValue: r.status })}
        />
      ),
    },
    {
      key: 'actions',
      header: '',
      widthPx: 136,
      cell: (r) =>
        canEditLiquidity && r.status !== 'settled' && r.status !== 'cancelled' ? (
          <AppButton
            size="sm"
            variant="secondary"
            onClick={async () => {
              await samaanApi.controlUpdateLiquidity(r.id, {
                status: 'settled',
                settlement_date: tehranToday(),
              });
              showToast(t('control.procurement.liquidity.updatedToast'));
              await loadAll();
            }}
          >
            {t('control.procurement.liquidity.markSettledBtn')}
          </AppButton>
        ) : null,
    },
  ];

  const tabItems = [
    { key: 'pr', label: t('control.procurement.tabs.pr'), testId: 'proc-tab-pr' },
    { key: 'mr', label: t('control.procurement.tabs.mr'), testId: 'proc-tab-mr' },
    ...(canViewLiquidity
      ? [
          {
            key: 'liquidity',
            label: t('control.procurement.tabs.liquidity'),
            testId: 'proc-tab-liquidity',
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-[var(--density-gap)]" data-testid="procurement-page">
      <PageHeader
        title={t('control.procurement.title')}
        subtitle={t('control.procurement.subtitle')}
        actions={
          <>
            <AppButton
              size="sm"
              variant="ghost"
              icon={<ArrowLeft className="h-4 w-4" aria-hidden="true" />}
              onClick={onBackToDashboard}
            >
              {t('common.backToDashboard')}
            </AppButton>
            <AppButton
              size="sm"
              variant="secondary"
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void loadAll()}
            >
              {t('common.refresh')}
            </AppButton>
          </>
        }
      />

      {toast && (
        <div
          role="status"
          data-testid="control-toast"
          className="flex items-center gap-2 rounded-xl border border-[rgb(var(--status-success-rgb)/0.45)] bg-[rgb(var(--status-success-rgb)/0.14)] px-3.5 py-2 text-xs font-semibold text-fg"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}

      {pageError && (
        <GlassCard variant="inset" className="flex items-center gap-2 p-3 text-xs text-danger">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{pageError}</span>
        </GlassCard>
      )}

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <KpiCard
          size="md"
          label={t('control.procurement.kpi.openPr')}
          value={num(summary?.open_purchase_requests ?? 0)}
        />
        <KpiCard
          size="md"
          label={t('control.procurement.kpi.openMr')}
          value={num(summary?.open_mr_requests ?? 0)}
        />
        {canViewLiquidity && summary?.liquidity_summary && (
          <>
            <KpiCard
              size="md"
              sensitive
              label={t('control.procurement.kpi.totalLiquidity')}
              value={formatIrrAmount(summary.liquidity_summary.total_irr, num, t)}
            />
            <KpiCard
              size="md"
              sensitive
              valueTone={dec(summary.liquidity_summary.unsettled_irr).gt(0) ? 'warning' : 'success'}
              label={t('control.procurement.kpi.unsettledLiquidity')}
              value={formatIrrAmount(summary.liquidity_summary.unsettled_irr, num, t)}
            />
          </>
        )}
      </div>

      <AppTabs
        variant="sub"
        ariaLabel={t('control.procurement.title')}
        value={activeTab}
        onChange={(k) => onTabChange(k as ProcurementSubTab)}
        items={tabItems}
      />

      {loading ? (
        <GlassCard className="p-5">
          <GlassSkeleton lines={5} />
        </GlassCard>
      ) : activeTab === 'liquidity' && !canViewLiquidity ? (
        <GlassCard
          data-testid="liquidity-rbac-locked"
          className="flex flex-col items-center gap-2 p-6 text-center"
        >
          <Lock className="h-8 w-8 text-warning" aria-hidden="true" />
          <h3 className="text-sm font-bold text-fg">
            {t('control.procurement.liquidity.lockedTitle')}
          </h3>
          <p className="max-w-md text-xs text-muted">
            {t('control.procurement.liquidity.lockedDesc')}
          </p>
        </GlassCard>
      ) : activeTab === 'pr' ? (
        <GlassCard className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-fg">{t('control.procurement.tabs.pr')}</h3>
              <CodePill code="MD1EX-FQW15/01-05" tone="accent" />
            </div>
            {canCreatePr && (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void openPrCreate()}
                data-testid="new-pr-btn"
              >
                {t('control.procurement.pr.newBtn')}
              </AppButton>
            )}
          </div>
          <DataTable
            columns={prColumns}
            rows={prs}
            getRowId={(r) => r.id}
            emptyMessage={t('common.emptyList')}
          />
        </GlassCard>
      ) : activeTab === 'mr' ? (
        <GlassCard className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-fg">{t('control.procurement.tabs.mr')}</h3>
            {canCreatePr && (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void openMrCreate()}
                data-testid="new-mr-btn"
              >
                {t('control.procurement.mr.newBtn')}
              </AppButton>
            )}
          </div>
          <DataTable
            columns={mrColumns}
            rows={mrs}
            getRowId={(r) => r.id}
            emptyMessage={t('common.emptyList')}
          />
        </GlassCard>
      ) : (
        <GlassCard className="flex flex-col gap-3 p-4" data-testid="liquidity-tab-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AppFilterPills
              value={liqFilter}
              onChange={(k) => setLiqFilter(k as 'all' | LiquidityCostType)}
              items={[
                { key: 'all', label: t('control.procurement.liquidity.filterAll') },
                { key: 'freight', label: t('control.costTypes.freight') },
                { key: 'unloading', label: t('control.costTypes.unloading') },
                { key: 'crane', label: t('control.costTypes.crane') },
              ]}
            />
            {canEditLiquidity && (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  setLiqPayee('');
                  setLiqFreight('0');
                  setLiqUnloading('0');
                  setLiqError(null);
                  setLiqModalOpen(true);
                }}
                data-testid="new-liquidity-btn"
              >
                {t('control.procurement.liquidity.newBtn')}
              </AppButton>
            )}
          </div>
          <DataTable
            columns={liqColumns}
            rows={filteredLiquidity}
            getRowId={(r) => r.id}
            emptyMessage={t('common.emptyList')}
          />
        </GlassCard>
      )}

      {/* PR Create Modal */}
      <AppModal
        open={prCreateOpen}
        onClose={() => setPrCreateOpen(false)}
        title={t('control.procurement.pr.modalTitle')}
        testId="pr-create-modal"
      >
        <form onSubmit={(e) => void handleCreatePr(e)} noValidate className="flex flex-col gap-3">
          {prError && <p className="text-xs text-danger">{prError}</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.procurement.pr.docNo')} htmlFor="pr-no-input">
              <TextInput
                id="pr-no-input"
                value={prNo}
                onChange={(e) => setPrNo(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.procurement.pr.urgency')} htmlFor="pr-urg-select">
              <select
                id="pr-urg-select"
                className={SELECT_CLS}
                value={prUrgency}
                onChange={(e) => setPrUrgency(e.target.value as PrUrgency)}
              >
                <option value="normal">{t('control.urgencies.normal')}</option>
                <option value="urgent">{t('control.urgencies.urgent')}</option>
              </select>
            </FormField>
          </div>
          <FormField label={t('control.procurement.pr.basis')} htmlFor="pr-basis-select">
            <select
              id="pr-basis-select"
              className={SELECT_CLS}
              value={prBasis}
              onChange={(e) => setPrBasis(e.target.value as PrBasisOfSupply)}
            >
              <option value="a">{t('control.basisOfSupply.a')}</option>
              <option value="b">{t('control.basisOfSupply.b')}</option>
              <option value="c">{t('control.basisOfSupply.c')}</option>
            </select>
          </FormField>
          <FormField label={t('control.procurement.pr.lineDesc')} htmlFor="pr-desc-input" required>
            <TextInput
              id="pr-desc-input"
              value={prDesc}
              onChange={(e) => setPrDesc(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label={t('control.procurement.pr.qty')} htmlFor="pr-qty-input">
              <TextInput
                id="pr-qty-input"
                value={prQty}
                onChange={(e) => setPrQty(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.procurement.pr.uom')} htmlFor="pr-uom-input">
              <TextInput
                id="pr-uom-input"
                value={prUom}
                onChange={(e) => setPrUom(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.procurement.pr.unit')} htmlFor="pr-unit-input">
              <TextInput
                id="pr-unit-input"
                value={prUnit}
                onChange={(e) => setPrUnit(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <FormField label={t('control.procurement.pr.estimatedBudget')} htmlFor="pr-budget-input">
            <TextInput
              id="pr-budget-input"
              value={prBudget}
              onChange={(e) => setPrBudget(e.target.value)}
              normalize="code"
            />
          </FormField>
          <div className="surface-inset flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs">
            <span className="privacy-sensitive font-bold">
              {formatIrrAmount(liveCeiling.total_estimated_irr, num, t)}
            </span>
            <StatusBadge
              tone={liveCeiling.requires_deputy_pm_approval ? 'warning' : 'success'}
              label={
                liveCeiling.requires_deputy_pm_approval
                  ? t('control.procurement.pr.deputyPmRequired')
                  : t('control.procurement.pr.withinPmCeiling')
              }
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setPrCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit" disabled={prSaving}>
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* PR Detail Drawer */}
      <AppDrawer
        open={prDrawer !== null}
        onClose={() => setPrDrawer(null)}
        title={t('control.procurement.pr.drawerTitle')}
        subtitle={prDrawer?.requestNo}
        testId="pr-detail-drawer"
        footer={
          <div className="flex w-full flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              {canDraft && prDrawer?.status === 'submitted' && (
                <AppButton
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    await samaanApi.controlUpdatePurchaseRequestStatus(prDrawer.id, {
                      status: 'approved',
                    });
                    const next = await samaanApi.controlGetPurchaseRequest(prDrawer.id);
                    setPrDrawer(next);
                    showToast(t('control.procurement.pr.statusUpdatedToast'));
                    await loadAll();
                  }}
                >
                  {t('control.procurement.pr.approveBtn')}
                </AppButton>
              )}
            </div>
            <AppButton variant="secondary" size="sm" onClick={() => setPrDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {prDrawer && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={prDrawer.requestNo} tone="accent" />
              <CodePill code="MD1EX-FQW15/01-05" />
              <StatusBadge
                tone={controlStatusTone(prDrawer.status)}
                label={t(`control.statuses.${prDrawer.status}`, { defaultValue: prDrawer.status })}
              />
            </div>
            {prDrawer.requiresDeputyPmApproval && (
              <GlassCard variant="inset" className="p-3 text-warning">
                {t('control.procurement.pr.deputyPmRequired')}
              </GlassCard>
            )}
            <GlassCard variant="inset" className="flex items-center justify-between p-3">
              <span>{t('control.procurement.pr.totalEstimated')}</span>
              {prsRedacted || prDrawer.financials_redacted || !canViewLiquidity ? (
                <StatusBadge
                  tone="neutral"
                  label={t('control.procurement.pr.financialsRedacted')}
                />
              ) : (
                <span className="privacy-sensitive font-bold tabular-nums">
                  {formatIrrAmount(prDrawer.totalEstimatedIrr, num, t)}
                </span>
              )}
            </GlassCard>
            {prDrawer.lines.map((l) => (
              <GlassCard key={l.id} variant="inset" className="flex flex-col gap-1 p-3">
                <span className="font-semibold text-fg">{l.description}</span>
                <div className="flex items-center justify-between text-muted">
                  <span>
                    {qty(l.qty)} {l.uom}
                  </span>
                  {prsRedacted || prDrawer.financials_redacted || !canViewLiquidity ? (
                    <span>{t('control.procurement.pr.financialsRedacted')}</span>
                  ) : (
                    <span className="privacy-sensitive tabular-nums">
                      {formatIrrAmount(l.estimatedBudgetIrr, num, t)}
                    </span>
                  )}
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </AppDrawer>

      {/* MR Create Modal */}
      <AppModal
        open={mrCreateOpen}
        onClose={() => setMrCreateOpen(false)}
        title={t('control.procurement.mr.modalTitle')}
        testId="mr-create-modal"
      >
        <form onSubmit={(e) => void handleCreateMr(e)} noValidate className="flex flex-col gap-3">
          {mrError && <p className="text-xs text-danger">{mrError}</p>}
          <FormField label={t('control.procurement.mr.docNo')} htmlFor="mr-no-input">
            <TextInput
              id="mr-no-input"
              value={mrNo}
              onChange={(e) => setMrNo(e.target.value)}
              normalize="code"
            />
          </FormField>
          <FormField label={t('control.procurement.mr.requester')} htmlFor="mr-req-input" required>
            <TextInput
              id="mr-req-input"
              value={mrRequester}
              onChange={(e) => setMrRequester(e.target.value)}
            />
          </FormField>
          <FormField
            label={t('control.procurement.mr.description')}
            htmlFor="mr-desc-input"
            required
          >
            <TextInput
              id="mr-desc-input"
              value={mrDesc}
              onChange={(e) => setMrDesc(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t('control.procurement.mr.qty')} htmlFor="mr-qty-input">
              <TextInput
                id="mr-qty-input"
                value={mrQty}
                onChange={(e) => setMrQty(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.procurement.mr.uom')} htmlFor="mr-uom-input">
              <TextInput
                id="mr-uom-input"
                value={mrUom}
                onChange={(e) => setMrUom(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setMrCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit">
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Liquidity Modal */}
      <AppModal
        open={liqModalOpen}
        onClose={() => setLiqModalOpen(false)}
        title={t('control.procurement.liquidity.modalTitle')}
        testId="liquidity-modal"
      >
        <form
          onSubmit={(e) => void handleCreateLiquidity(e)}
          noValidate
          className="flex flex-col gap-3"
        >
          {liqError && <p className="text-xs text-danger">{liqError}</p>}
          <FormField
            label={t('control.procurement.liquidity.payee')}
            htmlFor="liq-payee-input"
            required
          >
            <TextInput
              id="liq-payee-input"
              value={liqPayee}
              onChange={(e) => setLiqPayee(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              label={t('control.procurement.liquidity.costType')}
              htmlFor="liq-type-select"
            >
              <select
                id="liq-type-select"
                className={SELECT_CLS}
                value={liqCostType}
                onChange={(e) => setLiqCostType(e.target.value as LiquidityCostType)}
              >
                <option value="freight">{t('control.costTypes.freight')}</option>
                <option value="unloading">{t('control.costTypes.unloading')}</option>
                <option value="crane">{t('control.costTypes.crane')}</option>
                <option value="escort">{t('control.costTypes.escort')}</option>
                <option value="storage">{t('control.costTypes.storage')}</option>
                <option value="other">{t('control.costTypes.other')}</option>
              </select>
            </FormField>
            <FormField label={t('control.procurement.liquidity.date')} htmlFor="liq-date-input">
              <JalaliDatePicker value={liqDate} onChange={setLiqDate} />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t('control.procurement.liquidity.freightIrr')} htmlFor="liq-fr-input">
              <TextInput
                id="liq-fr-input"
                value={liqFreight}
                onChange={(e) => setLiqFreight(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField
              label={t('control.procurement.liquidity.unloadingIrr')}
              htmlFor="liq-un-input"
            >
              <TextInput
                id="liq-un-input"
                value={liqUnloading}
                onChange={(e) => setLiqUnloading(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <div className="surface-inset flex items-center justify-between rounded-xl px-3 py-2 text-xs">
            <span>{t('control.procurement.liquidity.totalIrr')}</span>
            <span className="privacy-sensitive font-bold tabular-nums">
              {formatIrrAmount(liveLiqTotal, num, t)}
            </span>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setLiqModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit" disabled={liqSaving}>
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>
    </div>
  );
}
