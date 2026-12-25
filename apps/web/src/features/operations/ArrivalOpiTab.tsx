import type { MapnaStorageClass } from '@samaan/shared';
import { add, compareDec, dec, STORAGE_CLASS_LABELS, tehranToday } from '@samaan/shared';
import { CheckCircle2, Eye, Plus, RotateCcw, Trash2 } from 'lucide-react';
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
  StatusBadge,
  TextInput,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type {
  OpsArrivalDetailDto,
  OpsArrivalDto,
  OpsBmrLineDto,
  OpsOpiDetailDto,
  OpsOpiDto,
} from '../../lib/apiTypes';
import { formatPlateDisplay, localizeDemoText, localizeUom } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { formatOpsError, formatQtyInputValue, opsStatusTone } from './opsHelpers';
import type { OpsArrivalOpiSubTab } from './opsTypes';

export interface ArrivalOpiTabProps {
  initialSubTab?: OpsArrivalOpiSubTab;
  createSignal: number;
  lotLines: readonly OpsBmrLineDto[];
  canDraft: boolean;
  canPost: boolean;
  canReverse: boolean;
  onSubTabChange?: (subTab: OpsArrivalOpiSubTab) => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
  onOpenLotLedger: (lotId: string) => void;
}

interface ArrivalDraftLine {
  key: string;
  package_no: string;
  item_no: string;
  tag_kks: string;
  description_en: string;
  uom: string;
  qty_arrived: string;
  location_code: string;
  storage_class: MapnaStorageClass;
  is_spare_part: boolean;
}

const STORAGE_CLASSES: readonly MapnaStorageClass[] = ['A', 'B', 'C', 'D'];

export function ArrivalOpiTab({
  initialSubTab = 'arrival',
  createSignal,
  lotLines,
  canDraft,
  canPost,
  canReverse,
  onSubTabChange,
  onChanged,
  onToast,
  onOpenLotLedger,
}: ArrivalOpiTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const lang = prefs.language;
  const { qty, date, num } = useFormat();

  const [subTab, setSubTab] = useState<OpsArrivalOpiSubTab>(initialSubTab);
  const [arrivals, setArrivals] = useState<OpsArrivalDto[]>([]);
  const [opis, setOpis] = useState<OpsOpiDto[]>([]);
  const [anFilter, setAnFilter] = useState<'all' | 'draft' | 'posted' | 'cancelled'>('all');
  const [opiFilter, setOpiFilter] = useState<'all' | 'draft' | 'posted' | 'cancelled'>('all');
  const [selectedAn, setSelectedAn] = useState<OpsArrivalDetailDto | null>(null);
  const [selectedOpi, setSelectedOpi] = useState<OpsOpiDetailDto | null>(null);
  const [createAnOpen, setCreateAnOpen] = useState(false);
  const [createOpiOpen, setCreateOpiOpen] = useState(false);
  const [reverseAnTarget, setReverseAnTarget] = useState<OpsArrivalDetailDto | null>(null);
  const [reverseOpiTarget, setReverseOpiTarget] = useState<OpsOpiDetailDto | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // AN create form state
  const [anNo, setAnNo] = useState('');
  const [arrivalDate, setArrivalDate] = useState(() => tehranToday());
  const [sourceType, setSourceType] = useState<OpsArrivalDto['sourceType']>('direct');
  const [supplierName, setSupplierName] = useState('');
  const [releaseNo, setReleaseNo] = useState('');
  const [packingListNo, setPackingListNo] = useState('');
  const [waybillNo, setWaybillNo] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [driverName, setDriverName] = useState('');
  const [unitCode, setUnitCode] = useState('GT1');
  const [anLines, setAnLines] = useState<ArrivalDraftLine[]>([
    {
      key: 'l-1',
      package_no: 'PKG-01',
      item_no: '1',
      tag_kks: '',
      description_en: '',
      uom: 'PCS',
      qty_arrived: '1',
      location_code: 'SH-A1',
      storage_class: 'B',
      is_spare_part: false,
    },
  ]);

  // OPI create form state
  const [opiNo, setOpiNo] = useState('');
  const [opiDate, setOpiDate] = useState(() => tehranToday());
  const [inspectorName, setInspectorName] = useState('');
  const [opiLotId, setOpiLotId] = useState('');
  const [opiSourceOwner, setOpiSourceOwner] = useState<'org' | 'contractor'>('org');
  const [opiQtyGood, setOpiQtyGood] = useState('');
  const [opiQtyQuarantine, setOpiQtyQuarantine] = useState('0');
  const [opiHeatBatch, setOpiHeatBatch] = useState('');
  const [opiExpiryDate, setOpiExpiryDate] = useState('');
  const [opiDrumNo, setOpiDrumNo] = useState('');
  const [opiCableStart, setOpiCableStart] = useState('');
  const [opiCableEnd, setOpiCableEnd] = useState('');
  const [opiBareCopper, setOpiBareCopper] = useState('');
  const [opiStorageClass, setOpiStorageClass] = useState<MapnaStorageClass>('B');
  const [opiLocationCode, setOpiLocationCode] = useState('');
  const [opiHasDiscrepancy, setOpiHasDiscrepancy] = useState(false);
  const [opiDiscrepancyNotes, setOpiDiscrepancyNotes] = useState('');
  const [opiAutoGcv, setOpiAutoGcv] = useState(false);
  const [opiGcvContractor, setOpiGcvContractor] = useState('');
  const [opiGcvQty, setOpiGcvQty] = useState('');

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const loadAll = useCallback(async () => {
    try {
      const [anRes, opiRes] = await Promise.all([
        samaanApi.opsListArrivals(),
        samaanApi.opsListOpis(),
      ]);
      setArrivals(anRes.items);
      setOpis(opiRes.items);
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    }
  }, [qty, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (createSignal > 0 && canDraft) {
      if (subTab === 'opi') {
        setCreateOpiOpen(true);
      } else {
        setCreateAnOpen(true);
      }
    }
  }, [canDraft, createSignal, subTab]);

  useEffect(() => {
    if (!createAnOpen) return;
    samaanApi
      .opsGetNextNumber('arrival', sourceType === 'hand_carry' ? 'HC' : undefined)
      .then((res) => setAnNo(res.next_no))
      .catch(() => {});
  }, [createAnOpen, sourceType]);

  useEffect(() => {
    if (!createOpiOpen) return;
    samaanApi
      .opsGetNextNumber('opi')
      .then((res) => setOpiNo(res.next_no))
      .catch(() => {});
  }, [createOpiOpen]);

  const unopenedLots = useMemo(
    () =>
      lotLines.filter(
        (l) => compareDec(l.org_unopened, 0) > 0 || compareDec(l.contractor_unopened, 0) > 0,
      ),
    [lotLines],
  );

  useEffect(() => {
    if (unopenedLots.length > 0 && !unopenedLots.some((l) => l.lot_id === opiLotId)) {
      const first = unopenedLots[0];
      if (first) {
        setOpiLotId(first.lot_id);
        const owner: 'org' | 'contractor' =
          compareDec(first.org_unopened, 0) > 0 ? 'org' : 'contractor';
        setOpiSourceOwner(owner);
        setOpiQtyGood(
          formatQtyInputValue(owner === 'org' ? first.org_unopened : first.contractor_unopened),
        );
        setOpiQtyQuarantine('0');
        setOpiLocationCode(first.location_code ?? '');
        if (
          first.storage_class === 'A' ||
          first.storage_class === 'B' ||
          first.storage_class === 'C' ||
          first.storage_class === 'D'
        ) {
          setOpiStorageClass(first.storage_class);
        }
      }
    } else if (unopenedLots.length === 0) {
      setOpiLotId('');
    }
  }, [opiLotId, unopenedLots]);

  const selectedOpiLot = useMemo(
    () => unopenedLots.find((l) => l.lot_id === opiLotId) ?? null,
    [opiLotId, unopenedLots],
  );

  const availableUnopened = useMemo(() => {
    if (!selectedOpiLot) return '0';
    return opiSourceOwner === 'org'
      ? selectedOpiLot.org_unopened
      : selectedOpiLot.contractor_unopened;
  }, [opiSourceOwner, selectedOpiLot]);

  const filteredArrivals = useMemo(
    () => (anFilter === 'all' ? arrivals : arrivals.filter((a) => a.status === anFilter)),
    [anFilter, arrivals],
  );

  const filteredOpis = useMemo(
    () => (opiFilter === 'all' ? opis : opis.filter((o) => o.status === opiFilter)),
    [opiFilter, opis],
  );

  const openAnDetail = useCallback(
    async (id: string) => {
      try {
        const detail = await samaanApi.opsGetArrival(id);
        setSelectedAn(detail);
      } catch (err) {
        setErrorMsg(formatOpsError(err, t, qty));
      }
    },
    [qty, t],
  );

  const openOpiDetail = useCallback(
    async (id: string) => {
      try {
        const detail = await samaanApi.opsGetOpi(id);
        setSelectedOpi(detail);
      } catch (err) {
        setErrorMsg(formatOpsError(err, t, qty));
      }
    },
    [qty, t],
  );

  const handleAddAnLine = () => {
    const idx = anLines.length + 1;
    setAnLines((prev) => [
      ...prev,
      {
        key: `l-${Date.now()}-${idx}`,
        package_no: `PKG-${String(idx).padStart(2, '0')}`,
        item_no: String(idx),
        tag_kks: '',
        description_en: '',
        uom: 'PCS',
        qty_arrived: '1',
        location_code: 'SH-A1',
        storage_class: 'B',
        is_spare_part: false,
      },
    ]);
  };

  const handleCreateAn = async () => {
    const validLines = anLines.filter((l) => l.description_en.trim() && l.qty_arrived.trim());
    if (validLines.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await samaanApi.opsCreateArrival({
        an_no: anNo.trim() || undefined,
        arrival_date: arrivalDate,
        source_type: sourceType,
        is_hand_carry: sourceType === 'hand_carry',
        supplier_name: supplierName.trim() || null,
        release_no: releaseNo.trim() || null,
        packing_list_no: packingListNo.trim() || null,
        waybill_no: waybillNo.trim() || null,
        vehicle_plate: vehiclePlate.trim() || null,
        driver_name: driverName.trim() || null,
        unit_code: unitCode.trim() || null,
        lines: validLines.map((l) => ({
          package_no: l.package_no.trim() || null,
          item_no: l.item_no.trim() || null,
          tag_kks: l.tag_kks.trim() || null,
          description_en: l.description_en.trim(),
          uom: l.uom.trim() || 'PCS',
          qty_arrived: l.qty_arrived.trim(),
          unit_code: unitCode.trim() || null,
          location_code: l.location_code.trim() || null,
          storage_class: l.storage_class,
          is_spare_part: l.is_spare_part,
        })),
      });
      setCreateAnOpen(false);
      await loadAll();
      setSelectedAn(created);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handlePostAn = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await samaanApi.opsPostArrival(id);
      onToast(t('ops.arrival.postedToast', { count: num(res.stock_moves_created) }));
      await loadAll();
      await openAnDetail(id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleReverseAn = async () => {
    if (!reverseAnTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsReverseArrival(reverseAnTarget.id, reverseReason.trim() || undefined);
      onToast(t('ops.arrival.reversedToast'));
      setReverseAnTarget(null);
      setReverseReason('');
      await loadAll();
      await openAnDetail(reverseAnTarget.id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const opiSplitValid = useMemo(() => {
    const good = opiQtyGood.trim() || '0';
    const quar = opiQtyQuarantine.trim() || '0';
    try {
      const g = dec(good);
      const q = dec(quar);
      if (g.isNegative() || q.isNegative()) return false;
      const sum = add(g, q);
      return compareDec(sum, 0) > 0 && compareDec(sum, availableUnopened) <= 0;
    } catch {
      return false;
    }
  }, [availableUnopened, opiQtyGood, opiQtyQuarantine]);

  const handleCreateOpi = async () => {
    if (!opiLotId || !opiSplitValid) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await samaanApi.opsCreateOpi({
        opi_no: opiNo.trim() || undefined,
        opi_date: opiDate,
        inspector_name: inspectorName.trim() || null,
        auto_issue_gcv: opiAutoGcv,
        gcv_contractor_name: opiAutoGcv ? opiGcvContractor.trim() || null : null,
        lines: [
          {
            lot_id: opiLotId,
            source_owner_bucket: opiSourceOwner,
            qty_good: opiQtyGood.trim() || '0',
            qty_quarantine: opiQtyQuarantine.trim() || '0',
            gcv_qty: opiAutoGcv && opiGcvQty.trim() ? opiGcvQty.trim() : null,
            heat_batch_no: opiHeatBatch.trim() || null,
            expiry_date: opiExpiryDate.trim() || null,
            drum_no: opiDrumNo.trim() || null,
            cable_start_m: opiCableStart.trim() || null,
            cable_end_m: opiCableEnd.trim() || null,
            bare_copper_weight_kg: opiBareCopper.trim() || null,
            storage_class: opiStorageClass,
            location_code: opiLocationCode.trim() || null,
            has_discrepancy: opiHasDiscrepancy || compareDec(opiQtyQuarantine.trim() || '0', 0) > 0,
            discrepancy_notes: opiDiscrepancyNotes.trim() || null,
          },
        ],
      });
      setCreateOpiOpen(false);
      await loadAll();
      setSelectedOpi(created);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handlePostOpi = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await samaanApi.opsPostOpi(id);
      if (res.linked_gcv) {
        onToast(t('ops.opi.postedWithGcvToast', { gcvNo: res.linked_gcv.gcvNo }));
      } else {
        onToast(t('ops.opi.postedToast'));
      }
      await loadAll();
      await openOpiDetail(id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleReverseOpi = async () => {
    if (!reverseOpiTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsReverseOpi(reverseOpiTarget.id, reverseReason.trim() || undefined);
      onToast(t('ops.opi.reversedToast'));
      setReverseOpiTarget(null);
      setReverseReason('');
      await loadAll();
      await openOpiDetail(reverseOpiTarget.id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const anColumns: readonly DataTableColumn<OpsArrivalDto>[] = useMemo(
    () => [
      {
        key: 'anNo',
        header: t('ops.arrival.anNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.anNo} tone="accent" />,
      },
      {
        key: 'date',
        header: t('ops.arrival.arrivalDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.arrivalDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'source',
        header: t('ops.arrival.sourceType'),
        widthPx: 160,
        cell: (row) => (
          <span className="text-xs text-fg">
            {t(`ops.arrivalSources.${row.sourceType}`, { defaultValue: row.sourceType })}
          </span>
        ),
      },
      {
        key: 'supplier',
        header: t('ops.arrival.supplier'),
        widthPx: 200,
        cell: (row) => (
          <span className="truncate text-xs text-fg">
            {localizeDemoText(row.supplierName, lang) || '—'}
          </span>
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
            data-testid={`open-an-${row.anNo}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void openAnDetail(row.id)}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, openAnDetail, t],
  );

  const opiColumns: readonly DataTableColumn<OpsOpiDto>[] = useMemo(
    () => [
      {
        key: 'opiNo',
        header: t('ops.opi.opiNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.opiNo} tone="accent" />,
      },
      {
        key: 'date',
        header: t('ops.opi.opiDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.opiDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'inspector',
        header: t('ops.opi.inspector'),
        widthPx: 180,
        cell: (row) => (
          <span className="text-xs text-fg">
            {localizeDemoText(row.inspectorName, lang) || '—'}
          </span>
        ),
      },
      {
        key: 'discrepancy',
        header: t('ops.opi.hasDiscrepancy'),
        widthPx: 140,
        cell: (row) =>
          row.hasDiscrepancy ? (
            <StatusBadge tone="warning" label={t('ops.opi.discrepancyBadge')} />
          ) : (
            <StatusBadge tone="success" label={t('ops.qualityBuckets.good')} />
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
            data-testid={`open-opi-${row.opiNo}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void openOpiDetail(row.id)}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, openOpiDetail, t],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="ops-arrival-opi-tab">
      {errorMsg ? (
        <GlassCard variant="inset" className="p-3 text-xs font-medium text-danger" role="alert">
          {errorMsg}
        </GlassCard>
      ) : null}

      <AppTabs
        variant="sub"
        ariaLabel={t('ops.tabs.arrivalOpi')}
        value={subTab}
        onChange={(v) => {
          const next = v as OpsArrivalOpiSubTab;
          setSubTab(next);
          onSubTabChange?.(next);
        }}
        items={[
          {
            key: 'arrival',
            label: t('ops.subTabs.arrival'),
            testId: 'ops-subtab-arrival',
            badge: num(arrivals.length),
          },
          {
            key: 'opi',
            label: t('ops.subTabs.opi'),
            testId: 'ops-subtab-opi',
            badge: num(opis.length),
          },
        ]}
      />

      {subTab === 'arrival' ? (
        <div className="flex flex-col gap-3">
          <AppFilterPills
            value={anFilter}
            onChange={setAnFilter}
            items={[
              { key: 'all', label: t('ops.filters.all'), badge: num(arrivals.length) },
              { key: 'draft', label: t('ops.statuses.draft') },
              { key: 'posted', label: t('ops.statuses.posted') },
              { key: 'cancelled', label: t('ops.statuses.cancelled') },
            ]}
          />
          <DataTable
            rows={filteredArrivals}
            getRowId={(r) => r.id}
            columns={anColumns}
            title={t('ops.arrival.tableTitle')}
            emptyMessage={t('ops.arrival.empty')}
            headerActions={
              canDraft ? (
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="new-an-btn"
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setCreateAnOpen(true)}
                >
                  {t('ops.actions.newArrival')}
                </AppButton>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <AppFilterPills
            value={opiFilter}
            onChange={setOpiFilter}
            items={[
              { key: 'all', label: t('ops.filters.all'), badge: num(opis.length) },
              { key: 'draft', label: t('ops.statuses.draft') },
              { key: 'posted', label: t('ops.statuses.posted') },
              { key: 'cancelled', label: t('ops.statuses.cancelled') },
            ]}
          />
          <DataTable
            rows={filteredOpis}
            getRowId={(r) => r.id}
            columns={opiColumns}
            title={t('ops.opi.tableTitle')}
            emptyMessage={t('ops.opi.empty')}
            headerActions={
              canDraft ? (
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="new-opi-btn"
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setCreateOpiOpen(true)}
                >
                  {t('ops.actions.newOpi')}
                </AppButton>
              ) : undefined
            }
          />
        </div>
      )}

      {/* Create AN Modal */}
      <AppModal
        open={createAnOpen}
        onClose={() => setCreateAnOpen(false)}
        title={t('ops.arrival.modalTitle')}
        size="xl"
        testId="an-create-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setCreateAnOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="submit-an-create-btn"
              disabled={
                busy || !anLines.some((l) => l.description_en.trim() && l.qty_arrived.trim())
              }
              onClick={() => void handleCreateAn()}
            >
              {t('ops.actions.saveDraft')}
            </AppButton>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label={t('ops.arrival.anNo')} htmlFor="an-no-input">
              <TextInput
                id="an-no-input"
                dir="ltr"
                value={anNo}
                onChange={(e) => setAnNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.arrivalDate')} htmlFor="an-date-input">
              <JalaliDatePicker value={arrivalDate} onChange={setArrivalDate} />
            </FormField>
            <FormField label={t('ops.arrival.sourceType')} htmlFor="an-source-select">
              <select
                id="an-source-select"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as OpsArrivalDto['sourceType'])}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
              >
                <option value="direct">{t('ops.arrivalSources.direct')}</option>
                <option value="hand_carry">{t('ops.arrivalSources.hand_carry')}</option>
                <option value="local_mr">{t('ops.arrivalSources.local_mr')}</option>
                <option value="in_transit">{t('ops.arrivalSources.in_transit')}</option>
                <option value="guard_pre_entry">{t('ops.arrivalSources.guard_pre_entry')}</option>
              </select>
            </FormField>
            <FormField label={t('ops.arrival.supplier')} htmlFor="an-supplier-input">
              <TextInput
                id="an-supplier-input"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.packingListNo')} htmlFor="an-pl-input">
              <TextInput
                id="an-pl-input"
                dir="ltr"
                value={packingListNo}
                onChange={(e) => setPackingListNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.releaseNo')} htmlFor="an-release-input">
              <TextInput
                id="an-release-input"
                dir="ltr"
                value={releaseNo}
                onChange={(e) => setReleaseNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.waybillNo')} htmlFor="an-waybill-input">
              <TextInput
                id="an-waybill-input"
                dir="ltr"
                value={waybillNo}
                onChange={(e) => setWaybillNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.plate')} htmlFor="an-plate-input">
              <TextInput
                id="an-plate-input"
                dir="ltr"
                value={vehiclePlate}
                onChange={(e) => setVehiclePlate(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.driver')} htmlFor="an-driver-input">
              <TextInput
                id="an-driver-input"
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.unitCode')} htmlFor="an-unit-input">
              <TextInput
                id="an-unit-input"
                dir="ltr"
                value={unitCode}
                onChange={(e) => setUnitCode(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-fg">{t('ops.arrival.tableTitle')}</h4>
              <AppButton
                size="xs"
                variant="secondary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={handleAddAnLine}
              >
                {t('ops.actions.addLine')}
              </AppButton>
            </div>
            {anLines.map((line, idx) => (
              <GlassCard
                key={line.key}
                variant="inset"
                className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-6"
              >
                <FormField
                  label={t('ops.arrival.descriptionEn')}
                  htmlFor={`an-desc-${idx}`}
                  className="sm:col-span-2"
                  required
                >
                  <TextInput
                    id={`an-desc-${idx}`}
                    data-testid={`an-line-desc-${idx}`}
                    value={line.description_en}
                    onChange={(e) =>
                      setAnLines((prev) =>
                        prev.map((x) =>
                          x.key === line.key ? { ...x, description_en: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField label={t('ops.arrival.qtyArrived')} htmlFor={`an-qty-${idx}`} required>
                  <TextInput
                    id={`an-qty-${idx}`}
                    dir="ltr"
                    data-testid={`an-line-qty-${idx}`}
                    value={line.qty_arrived}
                    onChange={(e) =>
                      setAnLines((prev) =>
                        prev.map((x) =>
                          x.key === line.key ? { ...x, qty_arrived: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField label={t('ops.arrival.packageNo')} htmlFor={`an-pkg-${idx}`}>
                  <TextInput
                    id={`an-pkg-${idx}`}
                    dir="ltr"
                    value={line.package_no}
                    onChange={(e) =>
                      setAnLines((prev) =>
                        prev.map((x) =>
                          x.key === line.key ? { ...x, package_no: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField label={t('ops.arrival.storageClass')} htmlFor={`an-class-${idx}`}>
                  <select
                    id={`an-class-${idx}`}
                    value={line.storage_class}
                    onChange={(e) =>
                      setAnLines((prev) =>
                        prev.map((x) =>
                          x.key === line.key
                            ? { ...x, storage_class: e.target.value as MapnaStorageClass }
                            : x,
                        ),
                      )
                    }
                    className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-2 text-xs text-fg"
                  >
                    {STORAGE_CLASSES.map((sc) => (
                      <option key={sc} value={sc}>
                        {STORAGE_CLASS_LABELS[sc].fa} ({sc})
                      </option>
                    ))}
                  </select>
                </FormField>
                <div className="flex items-end justify-between gap-2 pb-1">
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg">
                    <input
                      type="checkbox"
                      className="samaan-checkbox"
                      checked={line.is_spare_part}
                      onChange={(e) =>
                        setAnLines((prev) =>
                          prev.map((x) =>
                            x.key === line.key ? { ...x, is_spare_part: e.target.checked } : x,
                          ),
                        )
                      }
                    />
                    <span>{t('ops.arrival.spareBadge')}</span>
                  </label>
                  {anLines.length > 1 ? (
                    <AppButton
                      size="xs"
                      variant="ghost"
                      aria-label={t('ops.actions.removeLine')}
                      icon={<Trash2 className="h-3.5 w-3.5 text-danger" aria-hidden="true" />}
                      onClick={() => setAnLines((prev) => prev.filter((x) => x.key !== line.key))}
                    />
                  ) : null}
                </div>
              </GlassCard>
            ))}
          </div>
        </div>
      </AppModal>

      {/* Create OPI Modal */}
      <AppModal
        open={createOpiOpen}
        onClose={() => setCreateOpiOpen(false)}
        title={t('ops.opi.modalTitle')}
        size="lg"
        testId="opi-create-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setCreateOpiOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="submit-opi-create-btn"
              disabled={busy || !opiLotId || !opiSplitValid}
              onClick={() => void handleCreateOpi()}
            >
              {t('ops.actions.saveDraft')}
            </AppButton>
          </>
        }
      >
        {unopenedLots.length === 0 ? (
          <GlassCard variant="inset" className="p-4 text-center text-xs text-muted">
            {t('ops.opi.noUnopenedLots')}
          </GlassCard>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('ops.opi.opiNo')} htmlFor="opi-no-input">
              <TextInput
                id="opi-no-input"
                dir="ltr"
                value={opiNo}
                onChange={(e) => setOpiNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.opi.opiDate')} htmlFor="opi-date-input">
              <JalaliDatePicker value={opiDate} onChange={setOpiDate} />
            </FormField>
            <FormField label={t('ops.opi.inspector')} htmlFor="opi-inspector-input">
              <TextInput
                id="opi-inspector-input"
                value={inspectorName}
                onChange={(e) => setInspectorName(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.opi.sourceOwner')} htmlFor="opi-owner-select">
              <select
                id="opi-owner-select"
                value={opiSourceOwner}
                onChange={(e) => setOpiSourceOwner(e.target.value as 'org' | 'contractor')}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
              >
                <option value="org">{t('ops.ownerBuckets.org')}</option>
                <option value="contractor">{t('ops.ownerBuckets.contractor')}</option>
              </select>
            </FormField>
            <FormField
              label={t('ops.opi.sourceLot')}
              htmlFor="opi-lot-select"
              className="sm:col-span-2"
            >
              <select
                id="opi-lot-select"
                data-testid="opi-lot-select"
                value={opiLotId}
                onChange={(e) => {
                  const id = e.target.value;
                  setOpiLotId(id);
                  const found = unopenedLots.find((l) => l.lot_id === id);
                  if (found) {
                    const avail =
                      opiSourceOwner === 'org' ? found.org_unopened : found.contractor_unopened;
                    setOpiQtyGood(formatQtyInputValue(avail));
                    setOpiQtyQuarantine('0');
                  }
                }}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
              >
                {unopenedLots.map((l) => (
                  <option key={l.lot_id} value={l.lot_id}>
                    {l.packing_list_no ? `${l.packing_list_no} — ` : ''}
                    {localizeDemoText(l.description_en, lang) || l.lot_id} (
                    {t('ops.opi.availableUnopened')}:{' '}
                    {qty(opiSourceOwner === 'org' ? l.org_unopened : l.contractor_unopened)})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t('ops.opi.qtyGood')} htmlFor="opi-good-input" required>
              <TextInput
                id="opi-good-input"
                dir="ltr"
                data-testid="opi-good-input"
                value={opiQtyGood}
                onChange={(e) => setOpiQtyGood(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('ops.opi.qtyQuarantine')}
              htmlFor="opi-quar-input"
              error={!opiSplitValid ? t('ops.opi.splitMismatch') : undefined}
            >
              <TextInput
                id="opi-quar-input"
                dir="ltr"
                data-testid="opi-quar-input"
                value={opiQtyQuarantine}
                onChange={(e) => setOpiQtyQuarantine(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.arrival.storageClass')} htmlFor="opi-class-select">
              <select
                id="opi-class-select"
                value={opiStorageClass}
                onChange={(e) => setOpiStorageClass(e.target.value as MapnaStorageClass)}
                className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
              >
                {STORAGE_CLASSES.map((sc) => (
                  <option key={sc} value={sc}>
                    {STORAGE_CLASS_LABELS[sc].fa} ({sc})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label={t('ops.arrival.locationCode')} htmlFor="opi-loc-input">
              <TextInput
                id="opi-loc-input"
                dir="ltr"
                value={opiLocationCode}
                onChange={(e) => setOpiLocationCode(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.opi.heatBatchNo')} htmlFor="opi-batch-input">
              <TextInput
                id="opi-batch-input"
                dir="ltr"
                value={opiHeatBatch}
                onChange={(e) => setOpiHeatBatch(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.opi.expiryDate')} htmlFor="opi-exp-input">
              <JalaliDatePicker
                value={opiExpiryDate}
                onChange={setOpiExpiryDate}
                allowEmpty
                testId="opi-expiry-input"
              />
            </FormField>
            <FormField label={t('ops.opi.drumNo')} htmlFor="opi-drum-input">
              <TextInput
                id="opi-drum-input"
                dir="ltr"
                value={opiDrumNo}
                onChange={(e) => setOpiDrumNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.opi.bareCopperKg')} htmlFor="opi-copper-input">
              <TextInput
                id="opi-copper-input"
                dir="ltr"
                value={opiBareCopper}
                onChange={(e) => setOpiBareCopper(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.opi.cableStart')} htmlFor="opi-cstart-input">
              <TextInput
                id="opi-cstart-input"
                dir="ltr"
                value={opiCableStart}
                onChange={(e) => setOpiCableStart(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.opi.cableEnd')} htmlFor="opi-cend-input">
              <TextInput
                id="opi-cend-input"
                dir="ltr"
                value={opiCableEnd}
                onChange={(e) => setOpiCableEnd(e.target.value)}
              />
            </FormField>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-fg sm:col-span-2">
              <input
                type="checkbox"
                className="samaan-checkbox"
                checked={opiHasDiscrepancy}
                onChange={(e) => setOpiHasDiscrepancy(e.target.checked)}
              />
              <span>{t('ops.opi.hasDiscrepancy')}</span>
            </label>
            {opiHasDiscrepancy ? (
              <FormField
                label={t('ops.opi.discrepancyNotes')}
                htmlFor="opi-disc-notes"
                className="sm:col-span-2"
              >
                <TextInput
                  id="opi-disc-notes"
                  value={opiDiscrepancyNotes}
                  onChange={(e) => setOpiDiscrepancyNotes(e.target.value)}
                />
              </FormField>
            ) : null}
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-fg sm:col-span-2">
              <input
                type="checkbox"
                className="samaan-checkbox"
                checked={opiAutoGcv}
                onChange={(e) => setOpiAutoGcv(e.target.checked)}
              />
              <span>{t('ops.opi.autoIssueGcv')}</span>
            </label>
            {opiAutoGcv ? (
              <>
                <FormField label={t('ops.opi.gcvContractor')} htmlFor="opi-gcv-contractor">
                  <TextInput
                    id="opi-gcv-contractor"
                    value={opiGcvContractor}
                    onChange={(e) => setOpiGcvContractor(e.target.value)}
                  />
                </FormField>
                <FormField label={t('ops.opi.gcvQty')} htmlFor="opi-gcv-qty">
                  <TextInput
                    id="opi-gcv-qty"
                    dir="ltr"
                    value={opiGcvQty}
                    onChange={(e) => setOpiGcvQty(e.target.value)}
                  />
                </FormField>
              </>
            ) : null}
          </div>
        )}
      </AppModal>

      {/* AN Detail Drawer */}
      <AppDrawer
        open={selectedAn !== null}
        onClose={() => setSelectedAn(null)}
        title={t('ops.arrival.drawerTitle')}
        subtitle={selectedAn?.anNo}
        testId="an-detail-drawer"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {selectedAn?.status === 'draft' && canPost ? (
              <AppButton
                variant="primary"
                data-testid="an-post-btn"
                disabled={busy}
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handlePostAn(selectedAn.id)}
              >
                {busy ? t('ops.actions.posting') : t('ops.actions.post')}
              </AppButton>
            ) : null}
            {selectedAn?.status === 'posted' && canReverse ? (
              <AppButton
                variant="danger"
                icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setReverseAnTarget(selectedAn)}
              >
                {t('ops.actions.reverse')}
              </AppButton>
            ) : null}
            <AppButton variant="secondary" onClick={() => setSelectedAn(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {selectedAn ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <CodePill code={selectedAn.anNo} tone="accent" />
              <StatusBadge
                tone={opsStatusTone(selectedAn.status)}
                label={t(`ops.statuses.${selectedAn.status}`)}
              />
            </div>
            <GlassCard variant="inset" className="grid grid-cols-2 gap-2 p-3 text-xs">
              <div>
                <p className="text-muted">{t('ops.arrival.arrivalDate')}</p>
                <p className="font-bold text-fg">
                  <bdi dir="ltr">{date(selectedAn.arrivalDate).text}</bdi>
                </p>
              </div>
              <div>
                <p className="text-muted">{t('ops.arrival.supplier')}</p>
                <p className="font-bold text-fg">
                  {localizeDemoText(selectedAn.supplierName, lang) || '—'}
                </p>
              </div>
              {selectedAn.vehiclePlate ? (
                <div>
                  <p className="text-muted">{t('ops.arrival.plate')}</p>
                  <p className="font-bold text-fg">
                    {formatPlateDisplay(selectedAn.vehiclePlate, lang)}
                  </p>
                </div>
              ) : null}
              {selectedAn.waybillNo ? (
                <div>
                  <p className="text-muted">{t('ops.arrival.waybillNo')}</p>
                  <p className="font-bold text-fg">
                    <bdi dir="ltr">{selectedAn.waybillNo}</bdi>
                  </p>
                </div>
              ) : null}
            </GlassCard>
            {selectedAn.lines.map((l) => {
              const lineLotId = l.lotId;
              return (
                <GlassCard
                  key={l.id}
                  variant="inset"
                  className="flex items-center justify-between gap-2 p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold text-fg">
                      {localizeDemoText(l.descriptionEn, lang)}
                    </p>
                    <p className="mt-1 text-muted">
                      {qty(l.qtyArrived)} {localizeUom(l.uom, lang)}
                      {l.storageClass
                        ? ` · ${
                            lang === 'fa'
                              ? STORAGE_CLASS_LABELS[l.storageClass].fa
                              : STORAGE_CLASS_LABELS[l.storageClass].en
                          }`
                        : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {l.isSparePart ? (
                      <StatusBadge tone="warning" label={t('ops.arrival.spareBadge')} />
                    ) : null}
                    {lineLotId ? (
                      <AppButton
                        size="xs"
                        variant="secondary"
                        data-testid={`an-open-ledger-${l.lineNo}`}
                        onClick={() => onOpenLotLedger(lineLotId)}
                      >
                        {t('ops.actions.viewLedger')}
                      </AppButton>
                    ) : null}
                  </div>
                </GlassCard>
              );
            })}
          </div>
        ) : null}
      </AppDrawer>

      {/* OPI Detail Drawer */}
      <AppDrawer
        open={selectedOpi !== null}
        onClose={() => setSelectedOpi(null)}
        title={t('ops.opi.drawerTitle')}
        subtitle={selectedOpi?.opiNo}
        testId="opi-detail-drawer"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {selectedOpi?.status === 'draft' && canPost ? (
              <AppButton
                variant="primary"
                data-testid="opi-post-btn"
                disabled={busy}
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handlePostOpi(selectedOpi.id)}
              >
                {busy ? t('ops.actions.posting') : t('ops.actions.post')}
              </AppButton>
            ) : null}
            {selectedOpi?.status === 'posted' && canReverse ? (
              <AppButton
                variant="danger"
                icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setReverseOpiTarget(selectedOpi)}
              >
                {t('ops.actions.reverse')}
              </AppButton>
            ) : null}
            <AppButton variant="secondary" onClick={() => setSelectedOpi(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {selectedOpi ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <CodePill code={selectedOpi.opiNo} tone="accent" />
              <StatusBadge
                tone={opsStatusTone(selectedOpi.status)}
                label={t(`ops.statuses.${selectedOpi.status}`)}
              />
            </div>
            <GlassCard variant="inset" className="p-3 text-xs">
              <p className="font-bold text-fg">
                <bdi dir="ltr">{date(selectedOpi.opiDate).text}</bdi>
              </p>
              <p className="mt-1 text-muted">
                {localizeDemoText(selectedOpi.inspectorName, lang) || '—'}
              </p>
            </GlassCard>
            {selectedOpi.lines.map((l) => (
              <GlassCard
                key={l.id}
                variant="inset"
                className="flex items-center justify-between gap-2 p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-fg">
                    {t('ops.qualityBuckets.good')}: {qty(l.qtyGood)} ·{' '}
                    {t('ops.qualityBuckets.quarantine')}: {qty(l.qtyQuarantine)}
                  </p>
                  <p className="mt-1 text-muted">{t(`ops.ownerBuckets.${l.sourceOwnerBucket}`)}</p>
                </div>
                <AppButton size="xs" variant="secondary" onClick={() => onOpenLotLedger(l.lotId)}>
                  {t('ops.actions.viewLedger')}
                </AppButton>
              </GlassCard>
            ))}
          </div>
        ) : null}
      </AppDrawer>

      {/* Reverse Modals */}
      <AppModal
        open={reverseAnTarget !== null}
        onClose={() => setReverseAnTarget(null)}
        title={t('ops.reverseModal.title')}
        subtitle={t('ops.reverseModal.desc')}
        size="md"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setReverseAnTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="danger" disabled={busy} onClick={() => void handleReverseAn()}>
              {busy ? t('ops.actions.reversing') : t('ops.actions.reverse')}
            </AppButton>
          </>
        }
      >
        <FormField label={t('ops.reverseModal.reasonLabel')} htmlFor="reverse-an-reason">
          <TextInput
            id="reverse-an-reason"
            value={reverseReason}
            placeholder={t('ops.reverseModal.reasonPlaceholder')}
            onChange={(e) => setReverseReason(e.target.value)}
          />
        </FormField>
      </AppModal>

      <AppModal
        open={reverseOpiTarget !== null}
        onClose={() => setReverseOpiTarget(null)}
        title={t('ops.reverseModal.title')}
        subtitle={t('ops.reverseModal.desc')}
        size="md"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setReverseOpiTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="danger" disabled={busy} onClick={() => void handleReverseOpi()}>
              {busy ? t('ops.actions.reversing') : t('ops.actions.reverse')}
            </AppButton>
          </>
        }
      >
        <FormField label={t('ops.reverseModal.reasonLabel')} htmlFor="reverse-opi-reason">
          <TextInput
            id="reverse-opi-reason"
            value={reverseReason}
            placeholder={t('ops.reverseModal.reasonPlaceholder')}
            onChange={(e) => setReverseReason(e.target.value)}
          />
        </FormField>
      </AppModal>
    </div>
  );
}
