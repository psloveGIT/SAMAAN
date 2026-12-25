import { compareDec, dec, QTY_SCALE, roundTo, tehranToday } from '@samaan/shared';
import { CheckCircle2, Clock, Eye, Plus, Shield, Trash2 } from 'lucide-react';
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
  Time24Picker,
} from '../../components/ui';
import { samaanApi } from '../../lib/apiClient';
import type { OpsGuardPreEntryDto, OpsTemporaryEntryDto } from '../../lib/apiTypes';
import { formatPlateDisplay, localizeDemoText } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { formatOpsError, opsStatusTone } from './opsHelpers';
import type { OpsGuardTempSubTab, OpsNavTarget } from './opsTypes';

export interface GuardTempTabProps {
  initialSubTab?: OpsGuardTempSubTab;
  createSignal: number;
  guardPreEntryEnabled: boolean;
  canFieldDraft: boolean;
  canDraft: boolean;
  onSubTabChange?: (subTab: OpsGuardTempSubTab) => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
  onNavigateTarget: (target: OpsNavTarget) => void;
}

type TempFilter = 'all' | 'open' | 'partially_returned' | 'closed' | 'overdue';

export function GuardTempTab({
  initialSubTab = 'guard',
  createSignal,
  guardPreEntryEnabled,
  canFieldDraft,
  canDraft,
  onSubTabChange,
  onChanged,
  onToast,
  onNavigateTarget,
}: GuardTempTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const lang = prefs.language;
  const { qty, date, num } = useFormat();

  const [subTab, setSubTab] = useState<OpsGuardTempSubTab>(initialSubTab);
  const [preEntries, setPreEntries] = useState<OpsGuardPreEntryDto[]>([]);
  const [tempEntries, setTempEntries] = useState<OpsTemporaryEntryDto[]>([]);
  const [tempFilter, setTempFilter] = useState<TempFilter>('all');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Guard modals
  const [guardModalOpen, setGuardModalOpen] = useState(false);
  const [guardPermitNo, setGuardPermitNo] = useState('');
  const [guardDate, setGuardDate] = useState(() => tehranToday());
  const [guardTime, setGuardTime] = useState('09:00');
  const [guardSupplier, setGuardSupplier] = useState('');
  const [guardCarrier, setGuardCarrier] = useState('');
  const [guardPlate, setGuardPlate] = useState('');
  const [guardDriver, setGuardDriver] = useState('');
  const [guardWaybill, setGuardWaybill] = useState('');
  const [guardPkgCount, setGuardPkgCount] = useState('1');
  const [guardGross, setGuardGross] = useState('');
  const [guardOfficer, setGuardOfficer] = useState('');
  const [guardRemarks, setGuardRemarks] = useState('');

  // Convert modal
  const [convertTarget, setConvertTarget] = useState<OpsGuardPreEntryDto | null>(null);
  const [convertUnit, setConvertUnit] = useState('GAS1');
  const [convertPl, setConvertPl] = useState('');
  const [convertDesc, setConvertDesc] = useState('');
  const [convertQty, setConvertQty] = useState('1');
  const [convertUom, setConvertUom] = useState('PCS');
  const [convertClass, setConvertClass] = useState<'A' | 'B' | 'C' | 'D'>('C');
  const [convertLoc, setConvertLoc] = useState('W1-A1');

  // Temp modals/drawers
  const [tempModalOpen, setTempModalOpen] = useState(false);
  const [tempEntryNo, setTempEntryNo] = useState('');
  const [tempDate, setTempDate] = useState(() => tehranToday());
  const [tempDueDate, setTempDueDate] = useState(() => tehranToday());
  const [tempParty, setTempParty] = useState('');
  const [tempPermit, setTempPermit] = useState('');
  const [tempPlate, setTempPlate] = useState('');
  const [tempLines, setTempLines] = useState([
    { id: 'tl-1', description: '', serial_or_plate: '', uom: 'PCS', qty_in: '1' },
  ]);

  const [selectedTemp, setSelectedTemp] = useState<OpsTemporaryEntryDto | null>(null);
  const [exitDate, setExitDate] = useState(() => tehranToday());
  const [exitPermit, setExitPermit] = useState('');
  const [exitReceiver, setExitReceiver] = useState('');
  const [exitQtys, setExitQtys] = useState<Record<string, string>>({});

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const loadData = useCallback(async () => {
    setErrorMsg(null);
    try {
      const [tempRes, guardRes] = await Promise.all([
        samaanApi.opsListTemporaryEntries(),
        guardPreEntryEnabled ? samaanApi.opsListGuardPreEntries() : Promise.resolve({ items: [] }),
      ]);
      setTempEntries(tempRes.items);
      setPreEntries(guardRes.items);
      setSelectedTemp((prev) =>
        prev ? (tempRes.items.find((x) => x.id === prev.id) ?? prev) : null,
      );
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    }
  }, [guardPreEntryEnabled, qty, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (createSignal > 0 && canFieldDraft) {
      if (initialSubTab === 'temp') {
        setSubTab('temp');
        setTempModalOpen(true);
      } else if (guardPreEntryEnabled) {
        setSubTab('guard');
        setGuardModalOpen(true);
      }
    }
  }, [canFieldDraft, createSignal, guardPreEntryEnabled, initialSubTab]);

  useEffect(() => {
    if (!guardModalOpen) return;
    samaanApi
      .opsGetNextNumber('guard_pre_entry')
      .then((res) => setGuardPermitNo(res.next_no))
      .catch(() => {});
  }, [guardModalOpen]);

  useEffect(() => {
    if (!tempModalOpen) return;
    samaanApi
      .opsGetNextNumber('temporary_entry')
      .then((res) => setTempEntryNo(res.next_no))
      .catch(() => {});
  }, [tempModalOpen]);

  const filteredTemp = useMemo(() => {
    return tempEntries.filter((entry) => {
      if (tempFilter === 'all') return true;
      if (tempFilter === 'overdue') return entry.is_overdue;
      return entry.status === tempFilter;
    });
  }, [tempEntries, tempFilter]);

  const handleCreateGuard = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsCreateGuardPreEntry({
        permit_no: guardPermitNo.trim() || undefined,
        permit_date: guardDate,
        supplier_name: guardSupplier.trim() || null,
        carrier_name: guardCarrier.trim() || null,
        vehicle_plate: guardPlate.trim() || null,
        driver_name: guardDriver.trim() || null,
        bill_of_lading_no: guardWaybill.trim() || null,
        package_count_declared: Number.parseInt(guardPkgCount, 10) || null,
        gross_weight_declared_kg: guardGross.trim() || null,
        security_officer_name: guardOfficer.trim() || null,
        remarks: [guardTime ? `Entry time: ${guardTime}` : '', guardRemarks.trim()]
          .filter(Boolean)
          .join(' | '),
        status: 'draft',
      });
      setGuardModalOpen(false);
      await loadData();
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyGuard = useCallback(
    async (row: OpsGuardPreEntryDto) => {
      setBusy(true);
      setErrorMsg(null);
      try {
        await samaanApi.opsUpdateGuardPreEntry(row.id, { status: 'verified' });
        onToast(t('ops.guard.verifiedToast'));
        await loadData();
        onChanged();
      } catch (err) {
        setErrorMsg(formatOpsError(err, t, qty));
      } finally {
        setBusy(false);
      }
    },
    [loadData, onChanged, onToast, qty, t],
  );

  const handleConvertGuard = async () => {
    if (!convertTarget || !convertDesc.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await samaanApi.opsConvertGuardPreEntryToAn(convertTarget.id, {
        unit_code: convertUnit.trim() || undefined,
        packing_list_no: convertPl.trim() || undefined,
        lines: [
          {
            description_en: convertDesc.trim(),
            uom: convertUom.trim() || 'PCS',
            qty_arrived: convertQty.trim() || '1',
            qty_packing_list: convertQty.trim() || '1',
            storage_class: convertClass,
            location_code: convertLoc.trim() || undefined,
            is_spare_part: false,
          },
        ],
      });
      onToast(t('ops.guard.convertedToast', { anNo: res.arrival?.anNo ?? '' }));
      setConvertTarget(null);
      await loadData();
      onChanged();
      onNavigateTarget({ tab: 'arrivalOpi', subTab: 'arrival' });
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTemp = async () => {
    const validLines = tempLines.filter((l) => l.description.trim() && l.qty_in.trim());
    if (!tempParty.trim() || validLines.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsCreateTemporaryEntry({
        entry_no: tempEntryNo.trim() || undefined,
        entry_date: tempDate,
        party_name: tempParty.trim(),
        guard_permit_no: tempPermit.trim() || null,
        vehicle_plate: tempPlate.trim() || null,
        return_due_date: tempDueDate || null,
        lines: validLines.map((l) => ({
          description: l.description.trim(),
          serial_or_plate: l.serial_or_plate.trim() || null,
          uom: l.uom.trim() || 'PCS',
          qty_in: l.qty_in.trim(),
        })),
      });
      setTempModalOpen(false);
      setTempParty('');
      setTempLines([{ id: 'tl-1', description: '', serial_or_plate: '', uom: 'PCS', qty_in: '1' }]);
      await loadData();
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleRecordExit = async () => {
    if (!selectedTemp) return;
    const linesToExit = selectedTemp.lines
      .map((l) => ({
        line_id: l.id,
        qty_exit: (exitQtys[l.id] ?? '').trim(),
      }))
      .filter((l) => l.qty_exit && compareDec(l.qty_exit, 0) > 0);
    if (linesToExit.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsRecordTemporaryExit(selectedTemp.id, {
        exit_date: exitDate,
        exit_permit_no: exitPermit.trim() || null,
        receiver_name: exitReceiver.trim() || null,
        lines: linesToExit,
      });
      setExitQtys({});
      onToast(t('ops.temp.exitSavedToast'));
      await loadData();
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const guardColumns: readonly DataTableColumn<OpsGuardPreEntryDto>[] = useMemo(
    () => [
      {
        key: 'permitNo',
        header: t('ops.guard.permitNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.permitNo} tone="accent" />,
        exportValue: (row) => row.permitNo,
      },
      {
        key: 'permitDate',
        header: t('ops.guard.permitDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.permitDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'supplier',
        header: t('ops.guard.supplier'),
        widthPx: 190,
        cell: (row) => (
          <span className="truncate text-xs text-fg">
            {localizeDemoText(row.supplierName, lang) || '-'}
          </span>
        ),
      },
      {
        key: 'waybill',
        header: t('ops.guard.waybill'),
        widthPx: 140,
        cell: (row) => (row.billOfLadingNo ? <CodePill code={row.billOfLadingNo} /> : '-'),
      },
      {
        key: 'plate',
        header: t('ops.guard.plate'),
        widthPx: 144,
        cell: (row) =>
          row.vehiclePlate ? <CodePill code={formatPlateDisplay(row.vehiclePlate, lang)} /> : '-',
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 148,
        cell: (row) => (
          <StatusBadge
            tone={opsStatusTone(row.status)}
            label={t(`ops.statuses.${row.status}`, { defaultValue: row.status })}
          />
        ),
      },
      {
        key: 'actions',
        header: t('ops.overview.colAction'),
        align: 'center',
        widthPx: 224,
        cell: (row) => (
          <div className="flex items-center justify-center gap-1.5">
            {canFieldDraft && row.status === 'draft' ? (
              <AppButton
                size="xs"
                variant="secondary"
                disabled={busy}
                icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleVerifyGuard(row)}
              >
                {t('ops.actions.verify')}
              </AppButton>
            ) : null}
            {canDraft && (row.status === 'draft' || row.status === 'verified') ? (
              <AppButton
                size="xs"
                variant="primary"
                data-testid={`convert-guard-${row.permitNo}`}
                onClick={() => {
                  setConvertTarget(row);
                  setConvertDesc('');
                  setConvertQty('10');
                  setConvertPl('');
                }}
              >
                {t('ops.actions.convertToAn')}
              </AppButton>
            ) : null}
          </div>
        ),
      },
    ],
    [busy, canDraft, canFieldDraft, date, handleVerifyGuard, lang, t],
  );

  const tempColumns: readonly DataTableColumn<OpsTemporaryEntryDto>[] = useMemo(
    () => [
      {
        key: 'entryNo',
        header: t('ops.temp.entryNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.entryNo} tone="accent" />,
      },
      {
        key: 'party',
        header: t('ops.temp.party'),
        widthPx: 200,
        cell: (row) => (
          <span className="truncate text-xs font-medium text-fg">
            {localizeDemoText(row.partyName, lang)}
          </span>
        ),
      },
      {
        key: 'entryDate',
        header: t('ops.temp.entryDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.entryDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'dueDate',
        header: t('ops.temp.dueDate'),
        widthPx: 180,
        cell: (row) => (
          <div className="flex flex-wrap items-center gap-1.5">
            {row.returnDueDate ? (
              <span className="whitespace-nowrap text-xs tabular-nums">
                <bdi dir="ltr">{date(row.returnDueDate).text}</bdi>
              </span>
            ) : (
              '-'
            )}
            {row.is_overdue ? (
              <StatusBadge tone="danger" showDot={false} label={t('ops.temp.overdueBadge')} />
            ) : null}
          </div>
        ),
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 140,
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
        widthPx: 124,
        cell: (row) => (
          <AppButton
            size="xs"
            variant="secondary"
            data-testid={`open-temp-${row.entryNo}`}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              setSelectedTemp(row);
              setExitQtys({});
            }}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, t],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="ops-guard-temp-tab">
      <AppTabs
        variant="sub"
        ariaLabel={t('ops.tabs.guardTemp')}
        value={subTab}
        onChange={(v) => {
          const next = v as OpsGuardTempSubTab;
          setSubTab(next);
          onSubTabChange?.(next);
        }}
        items={[
          {
            key: 'guard',
            label: t('ops.subTabs.guard'),
            icon: <Shield className="h-3.5 w-3.5" aria-hidden="true" />,
            testId: 'ops-subtab-guard',
          },
          {
            key: 'temp',
            label: t('ops.subTabs.temp'),
            icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" />,
            testId: 'ops-subtab-temp',
          },
        ]}
      />

      {errorMsg ? (
        <GlassCard variant="inset" className="p-3 text-xs font-medium text-danger" role="alert">
          {errorMsg}
        </GlassCard>
      ) : null}

      {subTab === 'guard' ? (
        !guardPreEntryEnabled ? (
          <GlassCard className="flex flex-col gap-2 p-6 text-center">
            <Shield className="mx-auto h-8 w-8 text-muted" aria-hidden="true" />
            <h3 className="text-sm font-bold text-fg">{t('ops.guard.disabledTitle')}</h3>
            <p className="mx-auto max-w-md text-xs text-muted">{t('ops.guard.disabledDesc')}</p>
          </GlassCard>
        ) : (
          <DataTable
            rows={preEntries}
            getRowId={(r) => r.id}
            columns={guardColumns}
            title={t('ops.guard.tableTitle')}
            emptyMessage={t('ops.guard.empty')}
            headerActions={
              canFieldDraft ? (
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="new-guard-btn"
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setGuardModalOpen(true)}
                >
                  {t('ops.actions.newGuard')}
                </AppButton>
              ) : undefined
            }
          />
        )
      ) : (
        <div className="flex flex-col gap-3">
          <AppFilterPills
            value={tempFilter}
            onChange={setTempFilter}
            ariaLabel={t('ops.subTabs.temp')}
            items={[
              { key: 'all', label: t('ops.filters.all'), badge: num(tempEntries.length) },
              { key: 'open', label: t('ops.statuses.open') },
              { key: 'partially_returned', label: t('ops.statuses.partially_returned') },
              { key: 'closed', label: t('ops.statuses.closed') },
              {
                key: 'overdue',
                label: t('ops.filters.overdue'),
                badge: num(tempEntries.filter((x) => x.is_overdue).length),
              },
            ]}
          />
          <DataTable
            rows={filteredTemp}
            getRowId={(r) => r.id}
            columns={tempColumns}
            title={t('ops.temp.tableTitle')}
            emptyMessage={t('ops.temp.empty')}
            headerActions={
              canFieldDraft ? (
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="new-temp-btn"
                  icon={<Plus className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => setTempModalOpen(true)}
                >
                  {t('ops.actions.newTemp')}
                </AppButton>
              ) : undefined
            }
          />
        </div>
      )}

      {/* New Guard Pre-Entry Modal */}
      <AppModal
        open={guardModalOpen}
        onClose={() => setGuardModalOpen(false)}
        title={t('ops.guard.modalTitle')}
        size="lg"
        testId="guard-create-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setGuardModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" disabled={busy} onClick={() => void handleCreateGuard()}>
              {t('common.save')}
            </AppButton>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label={t('ops.guard.permitNo')} htmlFor="guard-permit-no">
            <TextInput
              id="guard-permit-no"
              dir="ltr"
              value={guardPermitNo}
              onChange={(e) => setGuardPermitNo(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.permitDate')} htmlFor="guard-permit-date">
            <JalaliDatePicker value={guardDate} onChange={setGuardDate} />
          </FormField>
          <FormField label={t('ops.guard.entryTime')} htmlFor="guard-entry-time">
            <Time24Picker value={guardTime} onChange={setGuardTime} />
          </FormField>
          <FormField label={t('ops.guard.supplier')} htmlFor="guard-supplier">
            <TextInput
              id="guard-supplier"
              value={guardSupplier}
              onChange={(e) => setGuardSupplier(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.carrier')} htmlFor="guard-carrier">
            <TextInput
              id="guard-carrier"
              value={guardCarrier}
              onChange={(e) => setGuardCarrier(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.plate')} htmlFor="guard-plate">
            <TextInput
              id="guard-plate"
              dir="ltr"
              value={guardPlate}
              onChange={(e) => setGuardPlate(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.driver')} htmlFor="guard-driver">
            <TextInput
              id="guard-driver"
              value={guardDriver}
              onChange={(e) => setGuardDriver(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.waybill')} htmlFor="guard-waybill">
            <TextInput
              id="guard-waybill"
              dir="ltr"
              value={guardWaybill}
              onChange={(e) => setGuardWaybill(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.packageCount')} htmlFor="guard-pkg-count">
            <TextInput
              id="guard-pkg-count"
              dir="ltr"
              value={guardPkgCount}
              onChange={(e) => setGuardPkgCount(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.grossWeight')} htmlFor="guard-gross-weight">
            <TextInput
              id="guard-gross-weight"
              dir="ltr"
              value={guardGross}
              onChange={(e) => setGuardGross(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.officer')} htmlFor="guard-officer">
            <TextInput
              id="guard-officer"
              value={guardOfficer}
              onChange={(e) => setGuardOfficer(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.guard.remarks')} htmlFor="guard-remarks">
            <TextInput
              id="guard-remarks"
              value={guardRemarks}
              onChange={(e) => setGuardRemarks(e.target.value)}
            />
          </FormField>
        </div>
      </AppModal>

      {/* Convert Guard Pre-Entry to AN Modal */}
      <AppModal
        open={convertTarget !== null}
        onClose={() => setConvertTarget(null)}
        title={t('ops.guard.convertTitle')}
        subtitle={t('ops.guard.convertSubtitle')}
        size="md"
        testId="guard-convert-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setConvertTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="confirm-convert-guard-btn"
              disabled={busy || !convertDesc.trim()}
              onClick={() => void handleConvertGuard()}
            >
              {t('ops.actions.convertToAn')}
            </AppButton>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label={t('ops.arrival.packingListNo')} htmlFor="convert-pl">
            <TextInput
              id="convert-pl"
              dir="ltr"
              value={convertPl}
              onChange={(e) => setConvertPl(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.arrival.unitCode')} htmlFor="convert-unit">
            <TextInput
              id="convert-unit"
              dir="ltr"
              value={convertUnit}
              onChange={(e) => setConvertUnit(e.target.value)}
            />
          </FormField>
          <FormField
            label={t('ops.arrival.descriptionEn')}
            htmlFor="convert-desc"
            className="sm:col-span-2"
          >
            <TextInput
              id="convert-desc"
              dir="ltr"
              data-testid="convert-desc-input"
              value={convertDesc}
              onChange={(e) => setConvertDesc(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.arrival.qtyArrived')} htmlFor="convert-qty">
            <TextInput
              id="convert-qty"
              dir="ltr"
              data-testid="convert-qty-input"
              value={convertQty}
              onChange={(e) => setConvertQty(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.arrival.uom')} htmlFor="convert-uom">
            <TextInput
              id="convert-uom"
              dir="ltr"
              value={convertUom}
              onChange={(e) => setConvertUom(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.arrival.storageClass')} htmlFor="convert-class">
            <select
              id="convert-class"
              value={convertClass}
              onChange={(e) => setConvertClass(e.target.value as 'A' | 'B' | 'C' | 'D')}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
            >
              <option value="A">MAPNA A</option>
              <option value="B">MAPNA B</option>
              <option value="C">MAPNA C</option>
              <option value="D">MAPNA D</option>
            </select>
          </FormField>
          <FormField label={t('ops.arrival.locationCode')} htmlFor="convert-loc">
            <TextInput
              id="convert-loc"
              dir="ltr"
              value={convertLoc}
              onChange={(e) => setConvertLoc(e.target.value)}
            />
          </FormField>
        </div>
      </AppModal>

      {/* New Temporary Entry Modal */}
      <AppModal
        open={tempModalOpen}
        onClose={() => setTempModalOpen(false)}
        title={t('ops.temp.modalTitle')}
        size="lg"
        testId="temp-create-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setTempModalOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="submit-temp-create-btn"
              disabled={busy || !tempParty.trim()}
              onClick={() => void handleCreateTemp()}
            >
              {t('common.save')}
            </AppButton>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('ops.temp.entryNo')} htmlFor="temp-entry-no">
              <TextInput
                id="temp-entry-no"
                dir="ltr"
                value={tempEntryNo}
                onChange={(e) => setTempEntryNo(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.temp.party')} htmlFor="temp-party-input" required>
              <TextInput
                id="temp-party-input"
                data-testid="temp-party-input"
                value={tempParty}
                onChange={(e) => setTempParty(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.temp.entryDate')} htmlFor="temp-entry-date">
              <JalaliDatePicker value={tempDate} onChange={setTempDate} />
            </FormField>
            <FormField label={t('ops.temp.dueDate')} htmlFor="temp-due-date">
              <JalaliDatePicker value={tempDueDate} onChange={setTempDueDate} />
            </FormField>
            <FormField label={t('ops.temp.guardPermit')} htmlFor="temp-guard-permit">
              <TextInput
                id="temp-guard-permit"
                dir="ltr"
                value={tempPermit}
                onChange={(e) => setTempPermit(e.target.value)}
              />
            </FormField>
            <FormField label={t('ops.temp.plate')} htmlFor="temp-plate">
              <TextInput
                id="temp-plate"
                dir="ltr"
                value={tempPlate}
                onChange={(e) => setTempPlate(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex flex-col gap-2 border-t border-line pt-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-fg">{t('ops.temp.linesTitle')}</p>
              <AppButton
                size="xs"
                variant="secondary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() =>
                  setTempLines((prev) => [
                    ...prev,
                    {
                      id: `tl-${Date.now()}`,
                      description: '',
                      serial_or_plate: '',
                      uom: 'PCS',
                      qty_in: '1',
                    },
                  ])
                }
              >
                {t('ops.actions.addLine')}
              </AppButton>
            </div>
            {tempLines.map((line, idx) => (
              <div
                key={line.id}
                className="surface-inset grid grid-cols-1 gap-2 rounded-xl p-2.5 sm:grid-cols-12 sm:items-end"
              >
                <FormField
                  label={t('ops.temp.description')}
                  htmlFor={`temp-line-desc-${idx}`}
                  className="sm:col-span-5"
                >
                  <TextInput
                    id={`temp-line-desc-${idx}`}
                    data-testid={`temp-line-desc-${idx}`}
                    value={line.description}
                    onChange={(e) =>
                      setTempLines((prev) =>
                        prev.map((p) =>
                          p.id === line.id ? { ...p, description: e.target.value } : p,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField
                  label={t('ops.temp.serial')}
                  htmlFor={`temp-line-serial-${idx}`}
                  className="sm:col-span-3"
                >
                  <TextInput
                    id={`temp-line-serial-${idx}`}
                    dir="ltr"
                    value={line.serial_or_plate}
                    onChange={(e) =>
                      setTempLines((prev) =>
                        prev.map((p) =>
                          p.id === line.id ? { ...p, serial_or_plate: e.target.value } : p,
                        ),
                      )
                    }
                  />
                </FormField>
                <FormField
                  label={t('ops.temp.qtyIn')}
                  htmlFor={`temp-line-qty-${idx}`}
                  className="sm:col-span-2"
                >
                  <TextInput
                    id={`temp-line-qty-${idx}`}
                    dir="ltr"
                    data-testid={`temp-line-qty-${idx}`}
                    value={line.qty_in}
                    onChange={(e) =>
                      setTempLines((prev) =>
                        prev.map((p) => (p.id === line.id ? { ...p, qty_in: e.target.value } : p)),
                      )
                    }
                  />
                </FormField>
                <div className="flex justify-end sm:col-span-2">
                  {tempLines.length > 1 ? (
                    <AppButton
                      size="xs"
                      variant="danger"
                      aria-label={t('ops.actions.removeLine')}
                      icon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={() => setTempLines((prev) => prev.filter((p) => p.id !== line.id))}
                    />
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      </AppModal>

      {/* Temporary Entry Re-Exit Drawer */}
      <AppDrawer
        open={selectedTemp !== null}
        onClose={() => setSelectedTemp(null)}
        title={t('ops.temp.drawerTitle')}
        subtitle={selectedTemp?.entryNo}
        widthClass="max-w-lg"
        testId="temp-detail-drawer"
        footer={
          <AppButton variant="secondary" onClick={() => setSelectedTemp(null)}>
            {t('common.close')}
          </AppButton>
        }
      >
        {selectedTemp ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CodePill code={selectedTemp.entryNo} tone="accent" />
              <span data-testid="temp-drawer-status">
                <StatusBadge
                  tone={opsStatusTone(selectedTemp.status)}
                  label={t(`ops.statuses.${selectedTemp.status}`)}
                />
              </span>
            </div>

            <div className="flex flex-col gap-2">
              <h4 className="text-xs font-bold text-fg">{t('ops.temp.linesTitle')}</h4>
              {selectedTemp.lines.map((line) => {
                const rem = roundTo(dec(line.qtyIn).minus(line.qtyReturned), QTY_SCALE);
                return (
                  <GlassCard key={line.id} variant="inset" className="flex flex-col gap-1.5 p-3">
                    <p className="text-xs font-bold text-fg">
                      {localizeDemoText(line.description, lang)}
                    </p>
                    <div className="flex flex-wrap gap-3 text-[11px] text-muted">
                      <span>
                        {t('ops.temp.qtyIn')}:{' '}
                        <strong className="text-fg">{qty(line.qtyIn)}</strong>
                      </span>
                      <span>
                        {t('ops.temp.qtyReturned')}:{' '}
                        <strong className="text-info">{qty(line.qtyReturned)}</strong>
                      </span>
                      <span>
                        {t('ops.temp.qtyRemaining')}:{' '}
                        <strong className="text-warning">{qty(rem)}</strong>
                      </span>
                    </div>
                  </GlassCard>
                );
              })}
            </div>

            {canFieldDraft && selectedTemp.status !== 'closed' ? (
              <GlassCard variant="inset" className="flex flex-col gap-3 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-fg">{t('ops.temp.exitFormTitle')}</h4>
                  <AppButton
                    size="xs"
                    variant="secondary"
                    data-testid="temp-fill-all-btn"
                    onClick={() => {
                      const next: Record<string, string> = {};
                      for (const l of selectedTemp.lines) {
                        const rem = dec(l.qtyIn).minus(l.qtyReturned);
                        if (rem.gt(0)) next[l.id] = rem.toFixed().replace(/\.0+$/, '');
                      }
                      setExitQtys(next);
                    }}
                  >
                    {t('ops.actions.fillAllRemaining')}
                  </AppButton>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <FormField label={t('ops.temp.exitDate')} htmlFor="temp-exit-date">
                    <JalaliDatePicker value={exitDate} onChange={setExitDate} />
                  </FormField>
                  <FormField label={t('ops.temp.exitPermit')} htmlFor="temp-exit-permit">
                    <TextInput
                      id="temp-exit-permit"
                      dir="ltr"
                      value={exitPermit}
                      onChange={(e) => setExitPermit(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label={t('ops.temp.receiver')}
                    htmlFor="temp-exit-receiver"
                    className="sm:col-span-2"
                  >
                    <TextInput
                      id="temp-exit-receiver"
                      value={exitReceiver}
                      onChange={(e) => setExitReceiver(e.target.value)}
                    />
                  </FormField>
                </div>
                {selectedTemp.lines.map((l) => {
                  const rem = dec(l.qtyIn).minus(l.qtyReturned);
                  if (rem.lte(0)) return null;
                  return (
                    <FormField
                      key={l.id}
                      htmlFor={`temp-exit-qty-${l.lineNo}`}
                      label={`${l.description} (${t('ops.temp.qtyRemaining')}: ${qty(rem)})`}
                    >
                      <TextInput
                        id={`temp-exit-qty-${l.lineNo}`}
                        dir="ltr"
                        data-testid={`temp-exit-qty-${l.lineNo}`}
                        value={exitQtys[l.id] ?? ''}
                        onChange={(e) =>
                          setExitQtys((prev) => ({ ...prev, [l.id]: e.target.value }))
                        }
                      />
                    </FormField>
                  );
                })}
                <AppButton
                  variant="primary"
                  size="sm"
                  data-testid="submit-temp-exit-btn"
                  disabled={busy}
                  onClick={() => void handleRecordExit()}
                >
                  {t('ops.actions.recordExit')}
                </AppButton>
              </GlassCard>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <h4 className="text-xs font-bold text-fg">{t('ops.temp.exitsTitle')}</h4>
              {selectedTemp.exits.length === 0 ? (
                <p className="text-xs text-muted">{t('ops.temp.noExits')}</p>
              ) : (
                selectedTemp.exits.map((ex) => (
                  <GlassCard key={ex.id} variant="inset" className="p-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold tabular-nums text-fg">
                        <bdi dir="ltr">{date(ex.exitDate).text}</bdi>
                      </span>
                      {ex.exitPermitNo ? <CodePill code={ex.exitPermitNo} /> : null}
                    </div>
                    <p className="mt-1 text-muted">
                      {ex.linesJson
                        .map((ln) => `${ln.description}: ${qty(ln.qty_exit)}`)
                        .join(' · ')}
                    </p>
                  </GlassCard>
                ))
              )}
            </div>
          </div>
        ) : null}
      </AppDrawer>
    </div>
  );
}
