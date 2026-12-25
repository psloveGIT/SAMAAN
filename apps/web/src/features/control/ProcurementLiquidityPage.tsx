import {
  computeLiquidityTotalIrr,
  DEFAULT_PM_CEILING_IRR,
  dec,
  evaluateProcurementCeiling,
  type LiquidityCostType,
  type LiquidityStatus,
  type PrBasisOfSupply,
  type PrUrgency,
  tehranToday,
} from '@samaan/shared';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  Lock,
  Plus,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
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
import { localizeDemoText, localizeUom } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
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
  const { prefs } = usePreferences();
  const { tenancy } = useAuth();
  const { num, qty, date } = useFormat();
  const lang = prefs.language;
  const BackIcon = lang === 'fa' ? ArrowRight : ArrowLeft;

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
  const [prUom, setPrUom] = useState(lang === 'fa' ? 'عدد' : 'PCS');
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
    setPrUom(lang === 'fa' ? 'عدد' : 'PCS');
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
  const [mrDrawer, setMrDrawer] = useState<ControlMrDto | null>(null);
  const [mrNo, setMrNo] = useState('');
  const [mrRequester, setMrRequester] = useState('');
  const [mrDesc, setMrDesc] = useState('');
  const [mrQty, setMrQty] = useState('1');
  const [mrUom, setMrUom] = useState(lang === 'fa' ? 'عدد' : 'PCS');
  const [mrError, setMrError] = useState<string | null>(null);

  const openMrCreate = async () => {
    setMrError(null);
    setMrRequester('');
    setMrDesc('');
    setMrQty('1');
    setMrUom(lang === 'fa' ? 'عدد' : 'PCS');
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
  const [editingLiq, setEditingLiq] = useState<ControlLiquidityDto | null>(null);
  const [liqPayee, setLiqPayee] = useState('');
  const [liqCostType, setLiqCostType] = useState<LiquidityCostType>('freight');
  const [liqStatus, setLiqStatus] = useState<LiquidityStatus>('draft');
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

  const openLiqModal = useCallback(
    (row: ControlLiquidityDto | null) => {
      setEditingLiq(row);
      if (row) {
        setLiqPayee(localizeDemoText(row.payeeName, lang));
        setLiqCostType(row.costType ?? 'freight');
        setLiqStatus(row.status);
        setLiqFreight(row.freightAmountIrr ?? '0');
        setLiqUnloading(row.unloadingAmountIrr ?? '0');
        setLiqDate(row.requestDate ?? tehranToday());
      } else {
        setLiqPayee('');
        setLiqCostType('freight');
        setLiqStatus('draft');
        setLiqFreight('0');
        setLiqUnloading('0');
        setLiqDate(tehranToday());
      }
      setLiqError(null);
      setLiqModalOpen(true);
    },
    [lang],
  );

  const handleSaveLiquidity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liqPayee.trim()) {
      setLiqError(t('common.requiredField'));
      return;
    }
    setLiqSaving(true);
    setLiqError(null);
    try {
      if (editingLiq) {
        await samaanApi.controlUpdateLiquidity(editingLiq.id, {
          payee_name: liqPayee.trim(),
          cost_type: liqCostType,
          freight_amount_irr: liqFreight.trim() || '0',
          unloading_amount_irr: liqUnloading.trim() || '0',
          status: liqStatus,
        });
        showToast(t('control.procurement.liquidity.updatedToast'));
      } else {
        const created = await samaanApi.controlCreateLiquidity({
          request_date: liqDate,
          payee_name: liqPayee.trim(),
          cost_type: liqCostType,
          freight_amount_irr: liqFreight.trim() || '0',
          unloading_amount_irr: liqUnloading.trim() || '0',
          status: 'draft',
        });
        showToast(
          t('control.procurement.liquidity.createdToast', { no: created.requestNo ?? '-' }),
        );
      }
      setLiqModalOpen(false);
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

  const prColumns: readonly DataTableColumn<ControlPurchaseRequestDto>[] = useMemo(
    () => [
      {
        key: 'requestNo',
        header: t('control.procurement.pr.docNo'),
        frozen: true,
        widthPx: 144,
        cell: (r) => <CodePill code={r.requestNo} tone="accent" />,
        exportValue: (r) => r.requestNo,
      },
      {
        key: 'requestDate',
        header: t('control.procurement.pr.date'),
        widthPx: 118,
        cell: (r) => <bdi dir="ltr">{date(r.requestDate).text}</bdi>,
        exportValue: (r) => r.requestDate,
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
        header: t('ops.overview.colStatus'),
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
        header: t('ops.overview.colAction'),
        align: 'center',
        widthPx: 120,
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
    ],
    [canViewLiquidity, date, num, prsRedacted, t],
  );

  const mrColumns: readonly DataTableColumn<ControlMrDto>[] = useMemo(
    () => [
      {
        key: 'mrNo',
        header: t('control.procurement.mr.docNo'),
        frozen: true,
        widthPx: 144,
        cell: (r) => <CodePill code={r.mrNo} tone="accent" />,
        exportValue: (r) => r.mrNo,
      },
      {
        key: 'requestDate',
        header: t('control.procurement.mr.date'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.requestDate).text}</bdi>,
        exportValue: (r) => r.requestDate,
      },
      {
        key: 'description',
        header: t('control.procurement.mr.description'),
        widthPx: 260,
        cell: (r) => (
          <span className="truncate text-sm">{localizeDemoText(r.description, lang)}</span>
        ),
        exportValue: (r) => localizeDemoText(r.description, lang),
      },
      {
        key: 'qty',
        header: t('control.procurement.mr.qty'),
        widthPx: 120,
        cell: (r) => (
          <span className="font-semibold tabular-nums">
            {qty(r.qty)} {localizeUom(r.uom, lang)}
          </span>
        ),
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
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
        header: t('ops.overview.colAction'),
        align: 'center',
        widthPx: 120,
        cell: (r) => (
          <AppButton
            size="sm"
            variant="secondary"
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => setMrDrawer(r)}
            data-testid={`open-mr-${r.mrNo}`}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, qty, t],
  );

  const liqColumns: readonly DataTableColumn<ControlLiquidityDto>[] = useMemo(
    () => [
      {
        key: 'requestNo',
        header: t('control.procurement.liquidity.docNo'),
        frozen: true,
        widthPx: 144,
        cell: (r) => (r.requestNo ? <CodePill code={r.requestNo} tone="accent" /> : <span>-</span>),
        exportValue: (r) => r.requestNo ?? '',
      },
      {
        key: 'payeeName',
        header: t('control.procurement.liquidity.payee'),
        widthPx: 210,
        cell: (r) => (
          <span className="privacy-sensitive truncate text-sm">
            {localizeDemoText(r.payeeName, lang) || '-'}
          </span>
        ),
      },
      {
        key: 'costType',
        header: t('control.procurement.liquidity.costType'),
        widthPx: 124,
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
        header: t('ops.overview.colStatus'),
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
        header: t('ops.overview.colAction'),
        align: 'center',
        widthPx: 220,
        cell: (r) => (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <AppButton
              size="sm"
              variant="secondary"
              icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => openLiqModal(r)}
              data-testid={`open-liq-${r.requestNo ?? r.id}`}
            >
              {canEditLiquidity ? t('common.edit') : t('common.open')}
            </AppButton>
            {canEditLiquidity && r.status !== 'settled' && r.status !== 'cancelled' ? (
              <AppButton
                size="sm"
                variant="primary"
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
            ) : null}
          </div>
        ),
      },
    ],
    [canEditLiquidity, lang, loadAll, num, openLiqModal, showToast, t],
  );

  const tabItems = [
    {
      key: 'pr',
      label: t('control.procurement.tabs.pr'),
      icon: <ShoppingCart className="h-4 w-4" aria-hidden="true" />,
      testId: 'proc-tab-pr',
    },
    {
      key: 'mr',
      label: t('control.procurement.tabs.mr'),
      icon: <ClipboardList className="h-4 w-4" aria-hidden="true" />,
      testId: 'proc-tab-mr',
    },
    ...(canViewLiquidity
      ? [
          {
            key: 'liquidity',
            label: t('control.procurement.tabs.liquidity'),
            icon: <Banknote className="h-4 w-4" aria-hidden="true" />,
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
          <div className="flex flex-wrap items-center gap-2">
            <AppButton
              size="sm"
              variant="secondary"
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => void loadAll()}
            >
              {t('common.refresh')}
            </AppButton>
            <AppButton
              size="sm"
              variant="secondary"
              icon={<BackIcon className="h-4 w-4" aria-hidden="true" />}
              onClick={onBackToDashboard}
            >
              {t('common.backToDashboard')}
            </AppButton>
          </div>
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          size="md"
          label={t('control.procurement.kpi.openPr')}
          value={num(summary?.open_purchase_requests ?? 0)}
          icon={<ShoppingCart className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="md"
          label={t('control.procurement.kpi.openMr')}
          value={num(summary?.open_mr_requests ?? 0)}
          icon={<ClipboardList className="h-4 w-4" aria-hidden="true" />}
        />
        {canViewLiquidity && summary?.liquidity_summary && (
          <>
            <KpiCard
              size="md"
              sensitive
              label={t('control.procurement.kpi.totalLiquidity')}
              value={formatIrrAmount(summary.liquidity_summary.total_irr, num, t)}
              icon={<Banknote className="h-4 w-4" aria-hidden="true" />}
            />
            <KpiCard
              size="md"
              sensitive
              valueTone={dec(summary.liquidity_summary.unsettled_irr).gt(0) ? 'warning' : 'success'}
              label={t('control.procurement.kpi.unsettledLiquidity')}
              value={formatIrrAmount(summary.liquidity_summary.unsettled_irr, num, t)}
              icon={<Clock className="h-4 w-4" aria-hidden="true" />}
            />
          </>
        )}
      </div>

      <AppTabs
        variant="primary"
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
        <DataTable
          title={t('control.procurement.tabs.pr')}
          columns={prColumns}
          rows={prs}
          getRowId={(r) => r.id}
          emptyMessage={t('common.emptyList')}
          headerActions={
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code="MD1EX-FQW15/01-05" tone="accent" />
              {canCreatePr ? (
                <AppButton
                  size="sm"
                  variant="primary"
                  icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => void openPrCreate()}
                  data-testid="new-pr-btn"
                >
                  {t('control.procurement.pr.newBtn')}
                </AppButton>
              ) : null}
            </div>
          }
        />
      ) : activeTab === 'mr' ? (
        <DataTable
          title={t('control.procurement.tabs.mr')}
          columns={mrColumns}
          rows={mrs}
          getRowId={(r) => r.id}
          emptyMessage={t('common.emptyList')}
          headerActions={
            canCreatePr ? (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void openMrCreate()}
                data-testid="new-mr-btn"
              >
                {t('control.procurement.mr.newBtn')}
              </AppButton>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-3" data-testid="liquidity-tab-panel">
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
          <DataTable
            title={t('control.procurement.tabs.liquidity')}
            columns={liqColumns}
            rows={filteredLiquidity}
            getRowId={(r) => r.id}
            emptyMessage={t('common.emptyList')}
            headerActions={
              canEditLiquidity ? (
                <AppButton
                  size="sm"
                  variant="primary"
                  icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => openLiqModal(null)}
                  data-testid="new-liquidity-btn"
                >
                  {t('control.procurement.liquidity.newBtn')}
                </AppButton>
              ) : undefined
            }
          />
        </div>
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
          <FormField
            label={t('control.procurement.pr.estimatedBudget')}
            htmlFor="pr-budget-input"
            hint={formatIrrAmount(liveCeiling.total_estimated_irr, num, t)}
          >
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
                label={t(`control.statuses.${prDrawer.status}`, {
                  defaultValue: prDrawer.status,
                })}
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
                <span className="font-semibold text-fg">
                  {localizeDemoText(l.description, lang)}
                </span>
                <div className="flex items-center justify-between text-muted">
                  <span>
                    {qty(l.qty)} {localizeUom(l.uom, lang)}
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

      {/* MR Detail Drawer */}
      <AppDrawer
        open={mrDrawer !== null}
        onClose={() => setMrDrawer(null)}
        title={t('control.procurement.mr.drawerTitle')}
        subtitle={mrDrawer?.mrNo}
        testId="mr-detail-drawer"
        footer={
          <div className="flex w-full flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              {canDraft && mrDrawer?.status === 'submitted' && (
                <AppButton
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    const updated = await samaanApi.controlUpdateMrStatus(mrDrawer.id, {
                      status: 'approved',
                    });
                    setMrDrawer(updated);
                    showToast(t('control.procurement.mr.updatedToast'));
                    await loadAll();
                  }}
                >
                  {t('control.procurement.mr.approveBtn')}
                </AppButton>
              )}
              {canDraft && mrDrawer?.status === 'approved' && (
                <AppButton
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    const updated = await samaanApi.controlUpdateMrStatus(mrDrawer.id, {
                      status: 'fulfilled',
                    });
                    setMrDrawer(updated);
                    showToast(t('control.procurement.mr.updatedToast'));
                    await loadAll();
                  }}
                >
                  {t('control.procurement.mr.fulfillBtn')}
                </AppButton>
              )}
            </div>
            <AppButton variant="secondary" size="sm" onClick={() => setMrDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {mrDrawer && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={mrDrawer.mrNo} tone="accent" />
              <StatusBadge
                tone={controlStatusTone(mrDrawer.status)}
                label={t(`control.statuses.${mrDrawer.status}`, {
                  defaultValue: mrDrawer.status,
                })}
              />
            </div>
            <GlassCard variant="inset" className="flex flex-col gap-1.5 p-3">
              <p className="font-semibold text-fg">
                {localizeDemoText(mrDrawer.description, lang)}
              </p>
              <p className="text-muted">
                {t('control.procurement.mr.requester')}:{' '}
                <strong className="text-fg">
                  {localizeDemoText(mrDrawer.requesterName, lang)}
                </strong>
              </p>
              <p className="text-muted">
                {t('control.procurement.mr.qty')}:{' '}
                <strong className="tabular-nums text-fg">
                  {qty(mrDrawer.qty)} {localizeUom(mrDrawer.uom, lang)}
                </strong>
              </p>
              {mrDrawer.remarks ? (
                <p className="text-muted">{localizeDemoText(mrDrawer.remarks, lang)}</p>
              ) : null}
            </GlassCard>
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

      {/* Liquidity Create / Edit Modal */}
      <AppModal
        open={liqModalOpen}
        onClose={() => setLiqModalOpen(false)}
        title={t('control.procurement.liquidity.modalTitle')}
        testId="liquidity-modal"
      >
        <form
          onSubmit={(e) => void handleSaveLiquidity(e)}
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
              disabled={!canEditLiquidity && Boolean(editingLiq)}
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
                disabled={!canEditLiquidity && Boolean(editingLiq)}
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
            {editingLiq ? (
              <FormField label={t('ops.overview.colStatus')} htmlFor="liq-status-select">
                <select
                  id="liq-status-select"
                  className={SELECT_CLS}
                  disabled={!canEditLiquidity}
                  value={liqStatus}
                  onChange={(e) => setLiqStatus(e.target.value as LiquidityStatus)}
                >
                  <option value="draft">{t('control.statuses.draft')}</option>
                  <option value="approved">{t('control.statuses.approved')}</option>
                  <option value="settled">{t('control.statuses.settled')}</option>
                  <option value="cancelled">{t('control.statuses.cancelled')}</option>
                </select>
              </FormField>
            ) : (
              <FormField label={t('control.procurement.liquidity.date')} htmlFor="liq-date-input">
                <JalaliDatePicker value={liqDate} onChange={setLiqDate} />
              </FormField>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label={t('control.procurement.liquidity.freightIrr')} htmlFor="liq-fr-input">
              <TextInput
                id="liq-fr-input"
                disabled={!canEditLiquidity && Boolean(editingLiq)}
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
                disabled={!canEditLiquidity && Boolean(editingLiq)}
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
            {canEditLiquidity ? (
              <AppButton variant="primary" type="submit" disabled={liqSaving}>
                {t('common.save')}
              </AppButton>
            ) : null}
          </div>
        </form>
      </AppModal>
    </div>
  );
}
