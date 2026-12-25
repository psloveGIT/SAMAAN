import { compareDec, tehranToday } from '@samaan/shared';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  PackageCheck,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Undo2,
  Users,
  Warehouse,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
  JalaliDatePicker,
  KpiCard,
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type {
  OpsBmrCalculationDto,
  OpsBmrLineDto,
  OpsBmrReportDto,
  OpsSmrDetailDto,
  OpsSmrDto,
} from '../../lib/apiTypes';
import { localizeDemoText } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { formatOpsError, opsStatusTone } from './opsHelpers';
import type { OpsSmrBmrSubTab } from './opsTypes';

export interface SmrBmrTabProps {
  initialSubTab?: OpsSmrBmrSubTab;
  createSignal: number;
  bmrCalc: OpsBmrCalculationDto | null;
  canDraft: boolean;
  canPost: boolean;
  canReverse: boolean;
  onSubTabChange?: (subTab: OpsSmrBmrSubTab) => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
  onOpenLotLedger: (lotId: string) => void;
}

export function SmrBmrTab({
  initialSubTab = 'smr',
  createSignal,
  bmrCalc: parentBmrCalc,
  canDraft,
  canPost,
  canReverse,
  onSubTabChange,
  onChanged,
  onToast,
  onOpenLotLedger,
}: SmrBmrTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const lang = prefs.language;
  const { qty, date, num } = useFormat();

  const [subTab, setSubTab] = useState<OpsSmrBmrSubTab>(initialSubTab);
  const [smrs, setSmrs] = useState<OpsSmrDto[]>([]);
  const [smrFilter, setSmrFilter] = useState<'all' | 'draft' | 'posted' | 'cancelled'>('all');
  const [selectedSmr, setSelectedSmr] = useState<OpsSmrDetailDto | null>(null);
  const [createSmrOpen, setCreateSmrOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<OpsSmrDetailDto | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  // BMR state
  const [bmrCalc, setBmrCalc] = useState<OpsBmrCalculationDto | null>(parentBmrCalc);
  const [savedBmrs, setSavedBmrs] = useState<OpsBmrReportDto[]>([]);
  const [unitFilter, setUnitFilter] = useState('');
  const [contractorFilter, setContractorFilter] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [saveBmrOpen, setSaveBmrOpen] = useState(false);
  const [bmrTitle, setBmrTitle] = useState('');
  const [bmrDate, setBmrDate] = useState(() => tehranToday());
  const [bmrFinalize, setBmrFinalize] = useState(true);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // SMR create form
  const [smrNo, setSmrNo] = useState('');
  const [returnDate, setReturnDate] = useState(() => tehranToday());
  const [smrContractor, setSmrContractor] = useState('');
  const [targetOwner, setTargetOwner] = useState<'contractor' | 'org'>('contractor');
  const [conditionGrade, setConditionGrade] = useState<'good' | 'quarantine' | 'scrap'>('good');
  const [selectedLotId, setSelectedLotId] = useState('');
  const [qtyReturned, setQtyReturned] = useState('');
  const [returnReason, setReturnReason] = useState('');

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setBmrCalc(parentBmrCalc);
  }, [parentBmrCalc]);

  const loadData = useCallback(async () => {
    try {
      const [smrRes, bmrRes] = await Promise.all([
        samaanApi.opsListSmrs(),
        samaanApi.opsListBmrs(),
      ]);
      setSmrs(smrRes.items);
      setSavedBmrs(bmrRes.items);
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    }
  }, [qty, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (createSignal > 0 && canDraft) {
      if (subTab === 'bmr') {
        setSaveBmrOpen(true);
      } else {
        setCreateSmrOpen(true);
      }
    }
  }, [canDraft, createSignal, subTab]);

  useEffect(() => {
    if (!createSmrOpen) return;
    samaanApi
      .opsGetNextNumber('smr')
      .then((res) => setSmrNo(res.next_no))
      .catch(() => {});
  }, [createSmrOpen]);

  const installedLots = useMemo(
    () => (parentBmrCalc?.lines ?? []).filter((l) => compareDec(l.net_consumed, 0) > 0),
    [parentBmrCalc],
  );

  useEffect(() => {
    if (installedLots.length > 0 && !installedLots.some((l) => l.lot_id === selectedLotId)) {
      setSelectedLotId(installedLots[0]?.lot_id ?? '');
    } else if (installedLots.length === 0) {
      setSelectedLotId('');
    }
  }, [installedLots, selectedLotId]);

  const filteredSmrs = useMemo(
    () => (smrFilter === 'all' ? smrs : smrs.filter((s) => s.status === smrFilter)),
    [smrFilter, smrs],
  );

  const openSmrDetail = useCallback(
    async (id: string) => {
      try {
        const detail = await samaanApi.opsGetSmr(id);
        setSelectedSmr(detail);
      } catch (err) {
        setErrorMsg(formatOpsError(err, t, qty));
      }
    },
    [qty, t],
  );

  const handleCreateSmr = async () => {
    if (!selectedLotId || !qtyReturned.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await samaanApi.opsCreateSmr({
        smr_no: smrNo.trim() || undefined,
        return_date: returnDate,
        contractor_name: smrContractor.trim() || null,
        target_owner_bucket: targetOwner,
        lines: [
          {
            lot_id: selectedLotId,
            qty_returned: qtyReturned.trim(),
            condition_grade: conditionGrade,
            return_reason: returnReason.trim() || null,
          },
        ],
      });
      setCreateSmrOpen(false);
      setQtyReturned('');
      setReturnReason('');
      await loadData();
      setSelectedSmr(created);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handlePostSmr = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsPostSmr(id);
      onToast(t('ops.smr.postedToast'));
      await loadData();
      await openSmrDetail(id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleReverseSmr = async () => {
    if (!reverseTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsReverseSmr(reverseTarget.id, reverseReason.trim() || undefined);
      onToast(t('ops.smr.reversedToast'));
      setReverseTarget(null);
      setReverseReason('');
      await loadData();
      await openSmrDetail(reverseTarget.id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleFilterBmr = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const calc = await samaanApi.opsCalculateBmr({
        unit_code: unitFilter.trim() || undefined,
        contractor_name: contractorFilter.trim() || undefined,
        supplier_name: supplierFilter.trim() || undefined,
      });
      setBmrCalc(calc);
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBmr = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const saved = await samaanApi.opsCreateBmr({
        report_date: bmrDate,
        title: bmrTitle.trim() || null,
        unit_code: unitFilter.trim() || null,
        contractor_name: contractorFilter.trim() || null,
        supplier_name: supplierFilter.trim() || null,
        finalize: bmrFinalize,
      });
      setSaveBmrOpen(false);
      setBmrTitle('');
      onToast(t('ops.bmr.savedToast', { bmrNo: saved.bmrNo }));
      await loadData();
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const smrColumns: readonly DataTableColumn<OpsSmrDto>[] = useMemo(
    () => [
      {
        key: 'smrNo',
        header: t('ops.smr.smrNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.smrNo} tone="accent" />,
      },
      {
        key: 'date',
        header: t('ops.smr.returnDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.returnDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'target',
        header: t('ops.smr.targetOwner'),
        widthPx: 160,
        cell: (row) => (
          <span className="text-xs text-fg">{t(`ops.ownerBuckets.${row.targetOwnerBucket}`)}</span>
        ),
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 132,
        cell: (row) => (
          <StatusBadge
            tone={opsStatusTone(row.status)}
            label={t(`ops.statuses.${row.status}`, { defaultValue: row.status })}
          />
        ),
      },
      {
        key: 'action',
        header: t('ops.overview.colAction'),
        align: 'center',
        widthPx: 112,
        cell: (row) => (
          <AppButton
            size="xs"
            variant="secondary"
            data-testid={`open-smr-${row.smrNo}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void openSmrDetail(row.id)}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, openSmrDetail, t],
  );

  const bmrLineColumns: readonly DataTableColumn<OpsBmrLineDto>[] = useMemo(
    () => [
      {
        key: 'lot',
        header: t('ops.bmr.colLot'),
        frozen: true,
        widthPx: 148,
        cell: (row) => <CodePill code={row.packing_list_no ?? row.lot_id.slice(0, 8)} />,
      },
      {
        key: 'desc',
        header: t('ops.bmr.colDescription'),
        widthPx: 220,
        cell: (row) => (
          <span className="truncate text-xs font-medium text-fg">
            {localizeDemoText(row.description_en, lang) || '—'}
          </span>
        ),
      },
      {
        key: 'received',
        header: t('ops.bmr.kpiReceived'),
        widthPx: 96,
        cell: (row) => <span className="text-xs tabular-nums">{qty(row.received)}</span>,
      },
      {
        key: 'org',
        header: t('ops.bmr.kpiOrgBalance'),
        widthPx: 100,
        cell: (row) => <span className="text-xs tabular-nums">{qty(row.org_balance)}</span>,
      },
      {
        key: 'contractor',
        header: t('ops.bmr.kpiContractorBalance'),
        widthPx: 108,
        cell: (row) => <span className="text-xs tabular-nums">{qty(row.contractor_balance)}</span>,
      },
      {
        key: 'issued',
        header: t('ops.bmr.kpiSiteIssued'),
        widthPx: 108,
        cell: (row) => <span className="text-xs tabular-nums">{qty(row.site_issued)}</span>,
      },
      {
        key: 'smr',
        header: t('ops.bmr.kpiSmrReturned'),
        widthPx: 100,
        cell: (row) => <span className="text-xs tabular-nums">{qty(row.smr_returned)}</span>,
      },
      {
        key: 'net',
        header: t('ops.bmr.kpiNetConsumed'),
        widthPx: 108,
        cell: (row) => (
          <span className="text-xs font-bold tabular-nums text-fg">{qty(row.net_consumed)}</span>
        ),
      },
      {
        key: 'quar',
        header: t('ops.bmr.kpiQuarantine'),
        widthPx: 92,
        cell: (row) => <span className="text-xs tabular-nums">{qty(row.quarantine_balance)}</span>,
      },
      {
        key: 'action',
        header: t('ops.overview.colAction'),
        align: 'center',
        widthPx: 132,
        cell: (row) => (
          <AppButton
            size="xs"
            variant="secondary"
            data-testid={`bmr-open-ledger-${row.packing_list_no ?? row.lot_id}`}
            onClick={() => onOpenLotLedger(row.lot_id)}
          >
            {t('ops.actions.viewLedger')}
          </AppButton>
        ),
      },
    ],
    [lang, onOpenLotLedger, qty, t],
  );

  const savedBmrColumns: readonly DataTableColumn<OpsBmrReportDto>[] = useMemo(
    () => [
      {
        key: 'bmrNo',
        header: t('ops.overview.colDocNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.bmrNo} tone="accent" />,
      },
      {
        key: 'title',
        header: t('ops.bmr.reportTitle'),
        widthPx: 220,
        cell: (row) => (
          <span className="truncate text-xs text-fg">
            {localizeDemoText(row.title, lang) || '—'}
          </span>
        ),
      },
      {
        key: 'date',
        header: t('ops.bmr.reportDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.reportDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'lots',
        header: t('ops.bmr.colLotsCount'),
        widthPx: 100,
        cell: (row) => <span className="text-xs tabular-nums">{num(row.linesJson.length)}</span>,
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 132,
        cell: (row) => (
          <StatusBadge
            tone={opsStatusTone(row.status)}
            label={t(`ops.statuses.${row.status}`, { defaultValue: row.status })}
          />
        ),
      },
    ],
    [date, lang, num, t],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="ops-smr-bmr-tab">
      {errorMsg ? (
        <GlassCard variant="inset" className="p-3 text-xs font-medium text-danger" role="alert">
          {errorMsg}
        </GlassCard>
      ) : null}

      <AppTabs
        variant="sub"
        ariaLabel={t('ops.tabs.smrBmr')}
        value={subTab}
        onChange={(v) => {
          const next = v as OpsSmrBmrSubTab;
          setSubTab(next);
          onSubTabChange?.(next);
        }}
        items={[
          {
            key: 'smr',
            label: t('ops.subTabs.smr'),
            testId: 'ops-subtab-smr',
            badge: num(smrs.length),
          },
          {
            key: 'bmr',
            label: t('ops.subTabs.bmr'),
            testId: 'ops-subtab-bmr',
            badge: num(savedBmrs.length),
          },
        ]}
      />

      {subTab === 'smr' ? (
        <div className="flex flex-col gap-3">
          <AppFilterPills
            value={smrFilter}
            onChange={setSmrFilter}
            items={[
              { key: 'all', label: t('ops.filters.all'), badge: num(smrs.length) },
              { key: 'draft', label: t('ops.statuses.draft') },
              { key: 'posted', label: t('ops.statuses.posted') },
              { key: 'cancelled', label: t('ops.statuses.cancelled') },
            ]}
          />
          <DataTable
            rows={filteredSmrs}
            getRowId={(r) => r.id}
            columns={smrColumns}
            title={t('ops.smr.tableTitle')}
            emptyMessage={t('ops.smr.empty')}
            headerActions={
              canDraft ? (
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="new-smr-btn"
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setCreateSmrOpen(true)}
                >
                  {t('ops.actions.newSmr')}
                </AppButton>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <GlassCard className="grid grid-cols-1 items-end gap-3 p-4 lg:grid-cols-[1fr_1fr_1fr_auto]">
            <FormField label={t('ops.bmr.filterUnit')} htmlFor="bmr-filter-unit">
              <TextInput
                id="bmr-filter-unit"
                dir="ltr"
                value={unitFilter}
                onChange={(e) => setUnitFilter(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.bmr.filterContractor')} htmlFor="bmr-filter-contractor">
              <TextInput
                id="bmr-filter-contractor"
                value={contractorFilter}
                onChange={(e) => setContractorFilter(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.bmr.filterSupplier')} htmlFor="bmr-filter-supplier">
              <TextInput
                id="bmr-filter-supplier"
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
              />
            </FormField>
            <div className="flex items-end gap-2">
              <AppButton
                variant="primary"
                size="sm"
                disabled={busy}
                onClick={() => void handleFilterBmr()}
              >
                {t('ops.actions.applyFilters')}
              </AppButton>
              <AppButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setUnitFilter('');
                  setContractorFilter('');
                  setSupplierFilter('');
                  setBmrCalc(parentBmrCalc);
                }}
              >
                {t('ops.actions.clearFilters')}
              </AppButton>
            </div>
          </GlassCard>

          {bmrCalc ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
              <KpiCard
                size="compact"
                label={t('ops.bmr.kpiReceived')}
                value={qty(bmrCalc.summary.received)}
                icon={<ArrowDownLeft className="h-4 w-4" aria-hidden="true" />}
              />
              <KpiCard
                size="compact"
                label={t('ops.bmr.kpiOrgBalance')}
                value={qty(bmrCalc.summary.org_balance)}
                icon={<Warehouse className="h-4 w-4" aria-hidden="true" />}
              />
              <KpiCard
                size="compact"
                label={t('ops.bmr.kpiContractorBalance')}
                value={qty(bmrCalc.summary.contractor_balance)}
                icon={<Users className="h-4 w-4" aria-hidden="true" />}
              />
              <KpiCard
                size="compact"
                label={t('ops.bmr.kpiSiteIssued')}
                value={qty(bmrCalc.summary.site_issued)}
                icon={<ArrowUpRight className="h-4 w-4" aria-hidden="true" />}
              />
              <KpiCard
                size="compact"
                label={t('ops.bmr.kpiSmrReturned')}
                value={qty(bmrCalc.summary.smr_returned)}
                icon={<Undo2 className="h-4 w-4" aria-hidden="true" />}
              />
              <KpiCard
                size="compact"
                label={t('ops.bmr.kpiNetConsumed')}
                value={qty(bmrCalc.summary.net_consumed)}
                valueTone="info"
                icon={<PackageCheck className="h-4 w-4" aria-hidden="true" />}
              />
              <KpiCard
                size="compact"
                label={t('ops.bmr.kpiQuarantine')}
                value={qty(bmrCalc.summary.quarantine_balance)}
                valueTone={
                  compareDec(bmrCalc.summary.quarantine_balance, 0) > 0 ? 'warning' : 'muted'
                }
                icon={
                  compareDec(bmrCalc.summary.quarantine_balance, 0) > 0 ? (
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Scale className="h-4 w-4" aria-hidden="true" />
                  )
                }
              />
            </div>
          ) : null}

          <DataTable
            rows={bmrCalc?.lines ?? []}
            getRowId={(r) => r.lot_id}
            columns={bmrLineColumns}
            title={t('ops.bmr.liveTableTitle')}
            subtitle={t('ops.bmr.liveTableSubtitle')}
            headerActions={
              canDraft ? (
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="new-bmr-btn"
                  icon={<Save className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setSaveBmrOpen(true)}
                >
                  {t('ops.actions.newBmr')}
                </AppButton>
              ) : undefined
            }
          />

          <DataTable
            rows={savedBmrs}
            getRowId={(r) => r.id}
            columns={savedBmrColumns}
            title={t('ops.bmr.savedTableTitle')}
            emptyMessage={t('ops.bmr.savedEmpty')}
          />
        </div>
      )}

      {/* Create SMR Modal */}
      <AppModal
        open={createSmrOpen}
        onClose={() => setCreateSmrOpen(false)}
        title={t('ops.smr.modalTitle')}
        size="lg"
        testId="smr-create-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setCreateSmrOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="submit-smr-create-btn"
              disabled={busy || !selectedLotId || !qtyReturned.trim()}
              onClick={() => void handleCreateSmr()}
            >
              {t('ops.actions.saveDraft')}
            </AppButton>
          </>
        }
      >
        {installedLots.length === 0 ? (
          <GlassCard variant="inset" className="p-4 text-center text-xs text-muted">
            {t('ops.smr.noInstalledLots')}
          </GlassCard>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('ops.smr.smrNo')} htmlFor="smr-no-input">
              <TextInput
                id="smr-no-input"
                dir="ltr"
                value={smrNo}
                onChange={(e) => setSmrNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.smr.returnDate')} htmlFor="smr-date-input">
              <JalaliDatePicker value={returnDate} onChange={setReturnDate} />
            </FormField>
            <FormField label={t('ops.smr.targetOwner')} htmlFor="smr-target-select">
              <select
                id="smr-target-select"
                value={targetOwner}
                onChange={(e) => setTargetOwner(e.target.value as 'contractor' | 'org')}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
              >
                <option value="contractor">{t('ops.ownerBuckets.contractor')}</option>
                <option value="org">{t('ops.ownerBuckets.org')}</option>
              </select>
            </FormField>
            <FormField label={t('ops.smr.conditionGrade')} htmlFor="smr-grade-select">
              <select
                id="smr-grade-select"
                value={conditionGrade}
                onChange={(e) =>
                  setConditionGrade(e.target.value as 'good' | 'quarantine' | 'scrap')
                }
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
              >
                <option value="good">{t('ops.conditionGrades.good')}</option>
                <option value="quarantine">{t('ops.conditionGrades.quarantine')}</option>
                <option value="scrap">{t('ops.conditionGrades.scrap')}</option>
              </select>
            </FormField>
            <FormField
              label={t('ops.smr.lotLabel')}
              htmlFor="smr-lot-select"
              className="sm:col-span-2"
            >
              <select
                id="smr-lot-select"
                data-testid="smr-lot-select"
                value={selectedLotId}
                onChange={(e) => setSelectedLotId(e.target.value)}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
              >
                {installedLots.map((l) => (
                  <option key={l.lot_id} value={l.lot_id}>
                    {l.packing_list_no ? `${l.packing_list_no} — ` : ''}
                    {localizeDemoText(l.description_en, lang) || l.lot_id} (
                    {t('ops.smr.installedQty')}: {qty(l.net_consumed)})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t('ops.smr.qtyReturned')} htmlFor="smr-qty-input" required>
              <TextInput
                id="smr-qty-input"
                dir="ltr"
                data-testid="smr-qty-input"
                value={qtyReturned}
                onChange={(e) => setQtyReturned(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.smr.contractor')} htmlFor="smr-contractor-input">
              <TextInput
                id="smr-contractor-input"
                value={smrContractor}
                onChange={(e) => setSmrContractor(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('ops.smr.returnReason')}
              htmlFor="smr-reason-input"
              className="sm:col-span-2"
            >
              <TextInput
                id="smr-reason-input"
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
              />
            </FormField>
          </div>
        )}
      </AppModal>

      {/* SMR Detail Drawer */}
      <AppDrawer
        open={selectedSmr !== null}
        onClose={() => setSelectedSmr(null)}
        title={t('ops.smr.drawerTitle')}
        subtitle={selectedSmr?.smrNo}
        testId="smr-detail-drawer"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {selectedSmr?.status === 'draft' && canPost ? (
              <AppButton
                variant="primary"
                data-testid="smr-post-btn"
                disabled={busy}
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handlePostSmr(selectedSmr.id)}
              >
                {busy ? t('ops.actions.posting') : t('ops.actions.post')}
              </AppButton>
            ) : null}
            {selectedSmr?.status === 'posted' && canReverse ? (
              <AppButton
                variant="danger"
                icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setReverseTarget(selectedSmr)}
              >
                {t('ops.actions.reverse')}
              </AppButton>
            ) : null}
            <AppButton variant="secondary" onClick={() => setSelectedSmr(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {selectedSmr ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <CodePill code={selectedSmr.smrNo} tone="accent" />
              <StatusBadge
                tone={opsStatusTone(selectedSmr.status)}
                label={t(`ops.statuses.${selectedSmr.status}`)}
              />
            </div>
            {selectedSmr.lines.map((l) => (
              <GlassCard
                key={l.id}
                variant="inset"
                className="flex items-center justify-between p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-fg">
                    {qty(l.qtyReturned)} · {t(`ops.conditionGrades.${l.conditionGrade}`)}
                  </p>
                </div>
                <AppButton size="xs" variant="secondary" onClick={() => onOpenLotLedger(l.lotId)}>
                  {t('ops.actions.viewLedger')}
                </AppButton>
              </GlassCard>
            ))}
          </div>
        ) : null}
      </AppDrawer>

      {/* Save BMR Snapshot Modal */}
      <AppModal
        open={saveBmrOpen}
        onClose={() => setSaveBmrOpen(false)}
        title={t('ops.bmr.modalTitle')}
        size="md"
        testId="bmr-save-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setSaveBmrOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="submit-bmr-save-btn"
              disabled={busy}
              onClick={() => void handleSaveBmr()}
            >
              {t('ops.actions.newBmr')}
            </AppButton>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <FormField label={t('ops.bmr.reportTitle')} htmlFor="bmr-title-input">
            <TextInput
              id="bmr-title-input"
              data-testid="bmr-title-input"
              value={bmrTitle}
              onChange={(e) => setBmrTitle(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.bmr.reportDate')} htmlFor="bmr-date-input">
            <JalaliDatePicker value={bmrDate} onChange={setBmrDate} />
          </FormField>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
            <input
              type="checkbox"
              className="samaan-checkbox"
              checked={bmrFinalize}
              onChange={(e) => setBmrFinalize(e.target.checked)}
            />
            <span>{t('ops.bmr.finalizeCheckbox')}</span>
          </label>
        </div>
      </AppModal>

      <AppModal
        open={reverseTarget !== null}
        onClose={() => setReverseTarget(null)}
        title={t('ops.reverseModal.title')}
        subtitle={t('ops.reverseModal.desc')}
        size="md"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setReverseTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="danger" disabled={busy} onClick={() => void handleReverseSmr()}>
              {busy ? t('ops.actions.reversing') : t('ops.actions.reverse')}
            </AppButton>
          </>
        }
      >
        <FormField label={t('ops.reverseModal.reasonLabel')} htmlFor="smr-reverse-reason">
          <TextInput
            id="smr-reverse-reason"
            value={reverseReason}
            placeholder={t('ops.reverseModal.reasonPlaceholder')}
            onChange={(e) => setReverseReason(e.target.value)}
          />
        </FormField>
      </AppModal>
    </div>
  );
}
