import {
  compareDec,
  computeMnfDifference,
  dec,
  type MerDiscrepancyType,
  type MerDisposition,
  type MnfStatus,
  QTY_SCALE,
  type RepLineDirection,
  roundTo,
  sub,
  tehranToday,
  type UnidentifiedStatus,
} from '@samaan/shared';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  FileQuestion,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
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
  ControlDaorDetailDto,
  ControlDaorDto,
  ControlMerDetailDto,
  ControlMerDto,
  ControlMnfDetailDto,
  ControlMnfDto,
  ControlRepDetailDto,
  ControlRepDto,
  ControlResupplyObligationDto,
  ControlSummaryDto,
  ControlUnidentifiedDto,
  OpsBmrLineDto,
} from '../../lib/apiTypes';
import { localizeDemoText, localizeUom } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { useAuth } from '../auth/AuthProvider';
import { LotLedgerDrawer } from '../operations/LotLedgerDrawer';
import { formatQtyInputValue } from '../operations/opsHelpers';
import { controlStatusTone, formatControlError, SELECT_CLS } from './controlHelpers';
import type { DiscrepancySubTab } from './controlTypes';

export interface DiscrepanciesControlPageProps {
  activeTab: DiscrepancySubTab;
  onTabChange: (tab: DiscrepancySubTab) => void;
  onBackToDashboard: () => void;
}

export default function DiscrepanciesControlPage({
  activeTab,
  onTabChange,
  onBackToDashboard,
}: DiscrepanciesControlPageProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { tenancy } = useAuth();
  const { num, qty, date, frac } = useFormat();
  const lang = prefs.language;
  const BackIcon = lang === 'fa' ? ArrowRight : ArrowLeft;
  const perms = tenancy?.permissions ?? [];
  const canDraft = perms.includes('document.draft');
  const canFieldDraft = perms.includes('field_draft.create');
  const canPost = perms.includes('document.post');
  const canReverse = perms.includes('document.reverse');

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<ControlSummaryDto | null>(null);
  const [mers, setMers] = useState<ControlMerDto[]>([]);
  const [daors, setDaors] = useState<ControlDaorDto[]>([]);
  const [mnfs, setMnfs] = useState<ControlMnfDto[]>([]);
  const [unidentified, setUnidentified] = useState<ControlUnidentifiedDto[]>([]);
  const [reps, setReps] = useState<ControlRepDto[]>([]);
  const [obligations, setObligations] = useState<ControlResupplyObligationDto[]>([]);
  const [lots, setLots] = useState<OpsBmrLineDto[]>([]);
  const [ledgerLotId, setLedgerLotId] = useState<string | null>(null);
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
      const [sumRes, merRes, daorRes, mnfRes, unidRes, repRes, obRes, bmrRes] = await Promise.all([
        samaanApi.controlSummary(),
        samaanApi.controlListMers(),
        samaanApi.controlListDaors(),
        samaanApi.controlListMnfs(),
        samaanApi.controlListUnidentified(),
        samaanApi.controlListReps(),
        samaanApi.controlListResupplyObligations(),
        samaanApi.opsCalculateBmr({}),
      ]);
      setSummary(sumRes);
      setMers(merRes.items);
      setDaors(daorRes.items);
      setMnfs(mnfRes.items);
      setUnidentified(unidRes.items);
      setReps(repRes.items);
      setObligations(obRes.items);
      setLots(bmrRes.lines);
    } catch (err) {
      setPageError(formatControlError(err, t, qty));
    } finally {
      setLoading(false);
    }
  }, [qty, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const lotLabelById = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of lots) {
      const desc = localizeDemoText(l.description_en, lang);
      const label = [l.packing_list_no, desc].filter(Boolean).join(' · ');
      m.set(l.lot_id, label || l.lot_id);
    }
    return m;
  }, [lang, lots]);

  // ── MER state ───────────────────────────────────────────────────────────────
  const [merDrawer, setMerDrawer] = useState<ControlMerDetailDto | null>(null);
  const [merCreateOpen, setMerCreateOpen] = useState(false);
  const [merNo, setMerNo] = useState('');
  const [merDate, setMerDate] = useState(tehranToday());
  const [merSupplier, setMerSupplier] = useState('');
  const [merLotId, setMerLotId] = useState('');
  const [merDiscType, setMerDiscType] = useState<MerDiscrepancyType>('damage');
  const [merDiscQty, setMerDiscQty] = useState('1');
  const [merRemarks, setMerRemarks] = useState('');
  const [merError, setMerError] = useState<string | null>(null);
  const [merSaving, setMerSaving] = useState(false);
  const [resolveLineId, setResolveLineId] = useState<string>('');
  const [resolveDisposition, setResolveDisposition] =
    useState<Exclude<MerDisposition, 'pending'>>('release_to_good');
  const [resolveQty, setResolveQty] = useState('');
  const [resolveCreateOb, setResolveCreateOb] = useState(false);
  const [resolveParty, setResolveParty] = useState('');

  const openMerCreate = async () => {
    setMerError(null);
    setMerLotId(lots[0]?.lot_id ?? '');
    setMerDiscQty('1');
    setMerRemarks('');
    setMerSupplier('');
    try {
      const next = await samaanApi.controlNextNumber('mer');
      setMerNo(next.next_no);
    } catch {
      setMerNo('');
    }
    setMerCreateOpen(true);
  };

  const handleOpenMer = useCallback(
    async (id: string) => {
      try {
        const detail = await samaanApi.controlGetMer(id);
        setMerDrawer(detail);
        const pending = detail.lines.find((l) => compareDec(l.discrepantQty, l.resolvedQty) > 0);
        setResolveLineId(pending?.id ?? detail.lines[0]?.id ?? '');
        setResolveQty(
          pending
            ? formatQtyInputValue(
                roundTo(sub(pending.discrepantQty, pending.resolvedQty), QTY_SCALE),
              )
            : '',
        );
        setResolveDisposition('release_to_good');
        setResolveCreateOb(false);
        setResolveParty(localizeDemoText(detail.supplierName, lang));
        setMerError(null);
      } catch (err) {
        showToast(formatControlError(err, t, qty));
      }
    },
    [lang, qty, showToast, t],
  );

  const handleCreateMer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merLotId || !merDiscQty.trim() || dec(merDiscQty).lte(0)) {
      setMerError(t('common.requiredField'));
      return;
    }
    setMerSaving(true);
    setMerError(null);
    try {
      const created = await samaanApi.controlCreateMer({
        mer_no: merNo.trim() || undefined,
        mer_date: merDate,
        supplier_name: merSupplier.trim() || null,
        status: 'open',
        remarks: merRemarks.trim() || null,
        lines: [
          {
            lot_id: merLotId,
            owner_bucket: 'org',
            discrepancy_type: merDiscType,
            packing_list_qty: '0',
            received_qty: '0',
            discrepant_qty: merDiscQty.trim(),
          },
        ],
      });
      setMerCreateOpen(false);
      showToast(t('control.mer.createdToast', { no: created.merNo }));
      await loadAll();
    } catch (err) {
      setMerError(formatControlError(err, t, qty));
    } finally {
      setMerSaving(false);
    }
  };

  const handleResolveMer = async () => {
    if (!merDrawer || !resolveLineId) return;
    setMerSaving(true);
    setMerError(null);
    try {
      await samaanApi.controlResolveMer(merDrawer.id, {
        lines: [
          {
            line_id: resolveLineId,
            disposition: resolveDisposition,
            resolved_qty: resolveQty.trim() || undefined,
            create_resupply_obligation: resolveCreateOb,
            obligated_party_name: resolveParty.trim() || null,
          },
        ],
      });
      const updated = await samaanApi.controlGetMer(merDrawer.id);
      setMerDrawer(updated);
      showToast(t('control.mer.resolvedToast'));
      await loadAll();
    } catch (err) {
      setMerError(formatControlError(err, t, qty));
    } finally {
      setMerSaving(false);
    }
  };

  const handleReverseMer = async () => {
    if (!merDrawer) return;
    setMerSaving(true);
    setMerError(null);
    try {
      await samaanApi.controlReverseMer(merDrawer.id, 'Operator reversal');
      const updated = await samaanApi.controlGetMer(merDrawer.id);
      setMerDrawer(updated);
      showToast(t('control.mer.reversedToast'));
      await loadAll();
    } catch (err) {
      setMerError(formatControlError(err, t, qty));
    } finally {
      setMerSaving(false);
    }
  };

  // ── DAOR state ──────────────────────────────────────────────────────────────
  const [daorDrawer, setDaorDrawer] = useState<ControlDaorDetailDto | null>(null);
  const [daorCreateOpen, setDaorCreateOpen] = useState(false);
  const [daorNo, setDaorNo] = useState('');
  const [daorDate, setDaorDate] = useState(tehranToday());
  const [daorParty, setDaorParty] = useState('');
  const [daorLotId, setDaorLotId] = useState('');
  const [daorQty, setDaorQty] = useState('1');
  const [daorQuarantineNow, setDaorQuarantineNow] = useState(false);
  const [daorCategory, setDaorCategory] = useState('');
  const [daorError, setDaorError] = useState<string | null>(null);
  const [daorSaving, setDaorSaving] = useState(false);
  const [insRefNo, setInsRefNo] = useState('');
  const [insDate, setInsDate] = useState(tehranToday());

  const openDaorCreate = async () => {
    setDaorError(null);
    setDaorLotId(lots[0]?.lot_id ?? '');
    setDaorQty('1');
    setDaorParty('');
    setDaorCategory('');
    setDaorQuarantineNow(false);
    try {
      const next = await samaanApi.controlNextNumber('daor');
      setDaorNo(next.next_no);
    } catch {
      setDaorNo('');
    }
    setDaorCreateOpen(true);
  };

  const handleOpenDaor = useCallback(
    async (id: string) => {
      try {
        const detail = await samaanApi.controlGetDaor(id);
        setDaorDrawer(detail);
        setInsRefNo(detail.insuranceRefNo ?? `INS-${detail.daorNo}`);
        setInsDate(detail.insuranceNotifiedAt ?? tehranToday());
        setDaorError(null);
      } catch (err) {
        showToast(formatControlError(err, t, qty));
      }
    },
    [qty, showToast, t],
  );

  const handleCreateDaor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!daorLotId || !daorQty.trim() || dec(daorQty).lte(0)) {
      setDaorError(t('common.requiredField'));
      return;
    }
    setDaorSaving(true);
    setDaorError(null);
    try {
      const created = await samaanApi.controlCreateDaor({
        daor_no: daorNo.trim() || undefined,
        kind: 'damage_after_opi',
        discovered_on: daorDate,
        party_name: daorParty.trim() || null,
        damage_category: daorCategory.trim() || null,
        insurance_claimed: false,
        lines: [
          {
            lot_id: daorLotId,
            owner_bucket: 'org',
            affected_qty: daorQty.trim(),
            quarantine_immediately: daorQuarantineNow,
          },
        ],
      });
      setDaorCreateOpen(false);
      showToast(t('control.daor.createdToast', { no: created.daorNo }));
      await loadAll();
    } catch (err) {
      setDaorError(formatControlError(err, t, qty));
    } finally {
      setDaorSaving(false);
    }
  };

  const handleNotifyInsurance = async () => {
    if (!daorDrawer) return;
    setDaorSaving(true);
    setDaorError(null);
    try {
      await samaanApi.controlUpdateDaorInsurance(daorDrawer.id, {
        insurance_claimed: true,
        insurance_notified_at: insDate,
        insurance_ref_no: insRefNo.trim() || `INS-${daorDrawer.daorNo}`,
      });
      const updated = await samaanApi.controlGetDaor(daorDrawer.id);
      setDaorDrawer(updated);
      showToast(t('control.daor.notifiedToast'));
      await loadAll();
    } catch (err) {
      setDaorError(formatControlError(err, t, qty));
    } finally {
      setDaorSaving(false);
    }
  };

  const handleReverseDaor = async () => {
    if (!daorDrawer) return;
    setDaorSaving(true);
    try {
      await samaanApi.controlReverseDaor(daorDrawer.id, 'Operator reversal');
      const updated = await samaanApi.controlGetDaor(daorDrawer.id);
      setDaorDrawer(updated);
      showToast(t('control.daor.reversedToast'));
      await loadAll();
    } catch (err) {
      setDaorError(formatControlError(err, t, qty));
    } finally {
      setDaorSaving(false);
    }
  };

  // ── MNF & Unidentified state ────────────────────────────────────────────────
  const [mnfUnidView, setMnfUnidView] = useState<'mnf' | 'unid'>('unid');
  const [mnfDrawer, setMnfDrawer] = useState<ControlMnfDetailDto | null>(null);
  const [unidDrawer, setUnidDrawer] = useState<ControlUnidentifiedDto | null>(null);
  const [unidNotes, setUnidNotes] = useState('');
  const [unidStatus, setUnidStatus] = useState<UnidentifiedStatus>('identified');
  const [mnfCreateOpen, setMnfCreateOpen] = useState(false);
  const [mnfNo, setMnfNo] = useState('');
  const [mnfDesc, setMnfDesc] = useState('');
  const [mnfDrawingQty, setMnfDrawingQty] = useState('10');
  const [mnfRasQty, setMnfRasQty] = useState('8');
  const [mnfError, setMnfError] = useState<string | null>(null);
  const [unidCreateOpen, setUnidCreateOpen] = useState(false);
  const [unidNo, setUnidNo] = useState('');
  const [unidDesc, setUnidDesc] = useState('');
  const [unidLoc, setUnidLoc] = useState('');
  const [unidParty, setUnidParty] = useState('');
  const [unidQtyText, setUnidQtyText] = useState('');
  const [unidError, setUnidError] = useState<string | null>(null);

  const openMnfCreate = async () => {
    setMnfError(null);
    setMnfDesc('');
    setMnfDrawingQty('10');
    setMnfRasQty('8');
    try {
      const next = await samaanApi.controlNextNumber('mnf');
      setMnfNo(next.next_no);
    } catch {
      setMnfNo('');
    }
    setMnfCreateOpen(true);
  };

  const handleCreateMnf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mnfDesc.trim()) {
      setMnfError(t('common.requiredField'));
      return;
    }
    try {
      const created = await samaanApi.controlCreateMnf({
        mnf_no: mnfNo.trim() || undefined,
        report_date: tehranToday(),
        cost_bearer: 'supplier',
        status: 'open',
        lines: [
          {
            description: mnfDesc.trim(),
            uom: 'PCS',
            drawing_qty: mnfDrawingQty.trim() || '0',
            ras_qty: mnfRasQty.trim() || '0',
          },
        ],
      });
      setMnfCreateOpen(false);
      showToast(t('control.mnf.createdToast', { no: created.mnfNo }));
      await loadAll();
    } catch (err) {
      setMnfError(formatControlError(err, t, qty));
    }
  };

  const handleUpdateMnfStatus = async (id: string, status: MnfStatus) => {
    try {
      await samaanApi.controlUpdateMnfStatus(id, { status });
      const next = await samaanApi.controlGetMnf(id);
      setMnfDrawer(next);
      showToast(t('control.mnf.closedToast'));
      await loadAll();
    } catch (err) {
      showToast(formatControlError(err, t, qty));
    }
  };

  const openUnidCreate = async () => {
    setUnidError(null);
    setUnidDesc('');
    setUnidLoc('');
    setUnidParty('');
    setUnidQtyText('');
    try {
      const next = await samaanApi.controlNextNumber('unidentified');
      setUnidNo(next.next_no);
    } catch {
      setUnidNo('');
    }
    setUnidCreateOpen(true);
  };

  const handleCreateUnid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unidDesc.trim()) {
      setUnidError(t('common.requiredField'));
      return;
    }
    try {
      const created = await samaanApi.controlCreateUnidentified({
        record_no: unidNo.trim() || undefined,
        found_date: tehranToday(),
        location_code: unidLoc.trim() || null,
        description: unidDesc.trim(),
        suspected_party: unidParty.trim() || null,
        qty_text: unidQtyText.trim() || null,
      });
      setUnidCreateOpen(false);
      showToast(t('control.unidentified.createdToast', { no: created.recordNo }));
      await loadAll();
    } catch (err) {
      setUnidError(formatControlError(err, t, qty));
    }
  };

  const handleUpdateUnid = async () => {
    if (!unidDrawer) return;
    try {
      const updated = await samaanApi.controlUpdateUnidentified(unidDrawer.id, {
        status: unidStatus,
        disposition_notes: unidNotes.trim() || null,
      });
      setUnidDrawer(updated);
      showToast(t('control.unidentified.updatedToast'));
      await loadAll();
    } catch (err) {
      showToast(formatControlError(err, t, qty));
    }
  };

  // ── REP & Resupply Obligations state ────────────────────────────────────────
  const [repCreateOpen, setRepCreateOpen] = useState(false);
  const [repNo, setRepNo] = useState('');
  const [repLotId, setRepLotId] = useState('');
  const [repDir, setRepDir] = useState<RepLineDirection>('out');
  const [repQty, setRepQty] = useState('1');
  const [repParty, setRepParty] = useState('');
  const [repError, setRepError] = useState<string | null>(null);
  const [repDrawer, setRepDrawer] = useState<ControlRepDetailDto | null>(null);

  const [receiptTarget, setReceiptTarget] = useState<ControlResupplyObligationDto | null>(null);
  const [receiptQty, setReceiptQty] = useState('1');
  const [receiptDate, setReceiptDate] = useState(tehranToday());
  const [receiptRef, setReceiptRef] = useState('');
  const [receiptPostToLot, setReceiptPostToLot] = useState(true);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [receiptSaving, setReceiptSaving] = useState(false);

  const openRepCreate = async () => {
    setRepError(null);
    setRepLotId(lots[0]?.lot_id ?? '');
    setRepQty('1');
    setRepParty('');
    try {
      const next = await samaanApi.controlNextNumber('rep');
      setRepNo(next.next_no);
    } catch {
      setRepNo('');
    }
    setRepCreateOpen(true);
  };

  const handleCreateRep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repLotId || !repQty.trim() || dec(repQty).lte(0)) {
      setRepError(t('common.requiredField'));
      return;
    }
    try {
      const created = await samaanApi.controlCreateRep({
        rep_no: repNo.trim() || undefined,
        rep_date: tehranToday(),
        urgency: 'normal',
        resupply_by_party: repParty.trim() || null,
        cost_bearer: 'supplier',
        lines: [
          {
            direction: repDir,
            lot_id: repLotId,
            qty: repQty.trim(),
            owner_bucket: 'org',
            quality_bucket: 'good',
          },
        ],
      });
      setRepCreateOpen(false);
      showToast(t('control.rep.createdToast', { no: created.repNo }));
      await loadAll();
    } catch (err) {
      setRepError(formatControlError(err, t, qty));
    }
  };

  const handleRecordReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiptTarget || !receiptQty.trim() || dec(receiptQty).lte(0)) {
      setReceiptError(t('common.requiredField'));
      return;
    }
    setReceiptSaving(true);
    setReceiptError(null);
    try {
      await samaanApi.controlRecordResupplyReceipt(receiptTarget.id, {
        receipt_date: receiptDate,
        qty_received: receiptQty.trim(),
        ref_doc_no: receiptRef.trim() || null,
        post_to_lot: receiptPostToLot && Boolean(receiptTarget.lotId),
        lot_id: receiptTarget.lotId,
        owner_bucket: 'org',
      });
      setReceiptTarget(null);
      showToast(t('control.resupply.receiptSavedToast'));
      await loadAll();
    } catch (err) {
      setReceiptError(formatControlError(err, t, qty));
    } finally {
      setReceiptSaving(false);
    }
  };

  const renderInsuranceBadge = useCallback(
    (row: ControlDaorDto) => {
      if (row.insuranceClaimed) {
        return (
          <span data-testid={`daor-insurance-badge-${row.daorNo}`}>
            <StatusBadge tone="success" label={t('control.discrepancies.insuranceNotified')} />
          </span>
        );
      }
      const alert = row.insurance_alert;
      if (alert?.severity === 'overdue') {
        return (
          <span data-testid={`daor-insurance-badge-${row.daorNo}`}>
            <StatusBadge
              tone="danger"
              label={t('control.discrepancies.insuranceOverdue', {
                days: num(Math.abs(alert.days_remaining)),
              })}
            />
          </span>
        );
      }
      if (alert?.severity === 'warning') {
        return (
          <span data-testid={`daor-insurance-badge-${row.daorNo}`}>
            <StatusBadge
              tone="warning"
              label={t('control.discrepancies.insuranceDaysLeft', {
                days: num(Math.max(0, alert.days_remaining)),
              })}
            />
          </span>
        );
      }
      return (
        <span data-testid={`daor-insurance-badge-${row.daorNo}`}>
          <StatusBadge tone="pending" label={t('control.discrepancies.insurancePending')} />
        </span>
      );
    },
    [num, t],
  );

  const merColumns: readonly DataTableColumn<ControlMerDto>[] = useMemo(
    () => [
      {
        key: 'merNo',
        header: t('control.mer.docNo'),
        frozen: true,
        widthPx: 148,
        cell: (r) => <CodePill code={r.merNo} tone="accent" />,
        exportValue: (r) => r.merNo,
      },
      {
        key: 'merDate',
        header: t('control.mer.date'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.merDate).text}</bdi>,
        exportValue: (r) => r.merDate,
      },
      {
        key: 'supplierName',
        header: t('control.mer.supplier'),
        widthPx: 210,
        cell: (r) => (
          <span className="truncate text-sm">{localizeDemoText(r.supplierName, lang) || '-'}</span>
        ),
        exportValue: (r) => localizeDemoText(r.supplierName, lang),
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
        exportValue: (r) => t(`control.statuses.${r.status}`, { defaultValue: r.status }),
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
            onClick={() => void handleOpenMer(r.id)}
            data-testid={`open-mer-${r.merNo}`}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, handleOpenMer, lang, t],
  );

  const daorColumns: readonly DataTableColumn<ControlDaorDto>[] = useMemo(
    () => [
      {
        key: 'daorNo',
        header: t('control.daor.docNo'),
        frozen: true,
        widthPx: 148,
        cell: (r) => <CodePill code={r.daorNo} tone="accent" />,
        exportValue: (r) => r.daorNo,
      },
      {
        key: 'discoveredOn',
        header: t('control.daor.discoveredOn'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.discoveredOn).text}</bdi>,
        exportValue: (r) => r.discoveredOn,
      },
      {
        key: 'insurance',
        header: t('control.daor.insuranceStatusCol'),
        widthPx: 230,
        cell: (r) => renderInsuranceBadge(r),
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 132,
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
            onClick={() => void handleOpenDaor(r.id)}
            data-testid={`open-daor-${r.daorNo}`}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, handleOpenDaor, renderInsuranceBadge, t],
  );

  const unidColumns: readonly DataTableColumn<ControlUnidentifiedDto>[] = useMemo(
    () => [
      {
        key: 'recordNo',
        header: t('control.unidentified.recordNo'),
        frozen: true,
        widthPx: 148,
        cell: (r) => <CodePill code={r.recordNo} tone="accent" />,
        exportValue: (r) => r.recordNo,
      },
      {
        key: 'foundDate',
        header: t('control.unidentified.foundDate'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.foundDate).text}</bdi>,
        exportValue: (r) => r.foundDate,
      },
      {
        key: 'locationCode',
        header: t('control.unidentified.location'),
        widthPx: 112,
        cell: (r) => (r.locationCode ? <CodePill code={r.locationCode} /> : <span>-</span>),
        exportValue: (r) => r.locationCode ?? '',
      },
      {
        key: 'description',
        header: t('control.unidentified.description'),
        widthPx: 260,
        cell: (r) => (
          <span className="truncate text-sm">{localizeDemoText(r.description, lang)}</span>
        ),
        exportValue: (r) => localizeDemoText(r.description, lang),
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
        widthPx: 168,
        cell: (r) => (
          <AppButton
            size="sm"
            variant="secondary"
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              setUnidDrawer(r);
              setUnidStatus(r.status === 'open' ? 'identified' : r.status);
              setUnidNotes(localizeDemoText(r.dispositionNotes, lang));
            }}
            data-testid={`open-unid-${r.recordNo}`}
          >
            {t('control.unidentified.resolveBtn')}
          </AppButton>
        ),
      },
    ],
    [date, lang, t],
  );

  const mnfColumns: readonly DataTableColumn<ControlMnfDto>[] = useMemo(
    () => [
      {
        key: 'mnfNo',
        header: t('control.mnf.docNo'),
        frozen: true,
        widthPx: 148,
        cell: (r) => <CodePill code={r.mnfNo} tone="accent" />,
        exportValue: (r) => r.mnfNo,
      },
      {
        key: 'reportDate',
        header: t('control.mnf.date'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.reportDate).text}</bdi>,
        exportValue: (r) => r.reportDate,
      },
      {
        key: 'ncrNo',
        header: t('control.mnf.ncrNo'),
        widthPx: 144,
        cell: (r) => (r.ncrNo ? <CodePill code={r.ncrNo} /> : <span>-</span>),
        exportValue: (r) => r.ncrNo ?? '',
      },
      {
        key: 'costBearer',
        header: t('control.mnf.costBearer'),
        widthPx: 168,
        cell: (r) => (
          <span>{t(`control.costBearers.${r.costBearer}`, { defaultValue: r.costBearer })}</span>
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
        widthPx: 120,
        cell: (r) => (
          <AppButton
            size="sm"
            variant="secondary"
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={async () => {
              const detail = await samaanApi.controlGetMnf(r.id);
              setMnfDrawer(detail);
            }}
            data-testid={`open-mnf-${r.mnfNo}`}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, t],
  );

  const repColumns: readonly DataTableColumn<ControlRepDto>[] = useMemo(
    () => [
      {
        key: 'repNo',
        header: t('control.rep.docNo'),
        frozen: true,
        widthPx: 148,
        cell: (r) => <CodePill code={r.repNo} tone="accent" />,
        exportValue: (r) => r.repNo,
      },
      {
        key: 'repDate',
        header: t('control.rep.date'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.repDate).text}</bdi>,
        exportValue: (r) => r.repDate,
      },
      {
        key: 'resupplyByParty',
        header: t('control.rep.resupplyBy'),
        widthPx: 200,
        cell: (r) => (
          <span className="truncate text-sm">
            {localizeDemoText(r.resupplyByParty, lang) || '-'}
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
        widthPx: 120,
        cell: (r) => (
          <AppButton
            size="sm"
            variant="secondary"
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={async () => {
              const detail = await samaanApi.controlGetRep(r.id);
              setRepDrawer(detail);
            }}
            data-testid={`open-rep-${r.repNo}`}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, t],
  );

  const obColumns: readonly DataTableColumn<ControlResupplyObligationDto>[] = useMemo(
    () => [
      {
        key: 'sourceDocNo',
        header: t('control.resupply.source'),
        frozen: true,
        widthPx: 144,
        cell: (r) =>
          r.sourceDocNo ? <CodePill code={r.sourceDocNo} tone="accent" /> : <span>-</span>,
        exportValue: (r) => r.sourceDocNo ?? '',
      },
      {
        key: 'obligatedPartyName',
        header: t('control.resupply.party'),
        widthPx: 190,
        cell: (r) => (
          <span className="truncate text-sm">{localizeDemoText(r.obligatedPartyName, lang)}</span>
        ),
      },
      {
        key: 'progress',
        header: t('control.resupply.progress'),
        widthPx: 148,
        cell: (r) => (
          <span
            className="font-semibold tabular-nums text-fg"
            data-testid={`resupply-progress-${r.sourceDocNo ?? r.id}`}
          >
            {frac(r.qtyReceivedBack, r.qtyOwed)} {localizeUom(r.uom, lang)}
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
        widthPx: 168,
        cell: (r) =>
          canPost && (r.status === 'open' || r.status === 'partial') ? (
            <AppButton
              size="sm"
              variant="primary"
              onClick={() => {
                const rem = roundTo(sub(r.qtyOwed, r.qtyReceivedBack), QTY_SCALE);
                setReceiptTarget(r);
                setReceiptQty(compareDec(rem, 0) > 0 ? formatQtyInputValue(rem) : '1');
                setReceiptRef('');
                setReceiptError(null);
              }}
              data-testid={`resupply-receipt-btn-${r.sourceDocNo ?? r.id}`}
            >
              {t('control.resupply.receiptBtn')}
            </AppButton>
          ) : (
            <span className="text-xs text-muted">{t('control.resupply.settledLabel')}</span>
          ),
      },
    ],
    [canPost, frac, lang, t],
  );

  const liveMnfDiff = useMemo(() => {
    try {
      return computeMnfDifference(mnfDrawingQty || '0', mnfRasQty || '0');
    } catch {
      return '0';
    }
  }, [mnfDrawingQty, mnfRasQty]);

  return (
    <div className="flex flex-col gap-[var(--density-gap)]" data-testid="discrepancies-page">
      <PageHeader
        title={t('control.discrepancies.title')}
        subtitle={t('control.discrepancies.subtitle')}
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
          label={t('control.discrepancies.kpi.openMer')}
          value={num(summary?.open_mer_count ?? 0)}
          valueTone={(summary?.open_mer_count ?? 0) > 0 ? 'warning' : 'success'}
          icon={<AlertTriangle className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="md"
          label={t('control.discrepancies.kpi.openDaor')}
          value={num(summary?.open_daor_count ?? 0)}
          valueTone={(summary?.daor_insurance_alerts.length ?? 0) > 0 ? 'danger' : 'info'}
          subtitle={
            (summary?.daor_insurance_alerts.length ?? 0) > 0
              ? t('control.discrepancies.kpi.insuranceAlerts', {
                  count: num(summary?.daor_insurance_alerts.length ?? 0),
                })
              : undefined
          }
          icon={<ShieldAlert className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="md"
          label={t('control.discrepancies.kpi.openResupply')}
          value={num(summary?.open_resupply_count ?? 0)}
          valueTone={(summary?.overdue_resupply_count ?? 0) > 0 ? 'danger' : 'accent'}
          subtitle={
            (summary?.overdue_resupply_count ?? 0) > 0
              ? t('control.discrepancies.kpi.overdueResupply', {
                  count: num(summary?.overdue_resupply_count ?? 0),
                })
              : undefined
          }
          icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="md"
          label={t('control.discrepancies.kpi.openUnidentified')}
          value={num(summary?.open_unidentified_count ?? 0)}
          icon={<FileQuestion className="h-4 w-4" aria-hidden="true" />}
        />
      </div>

      {summary && summary.daor_insurance_alerts.length > 0 && (
        <GlassCard
          halo
          data-testid="daor-insurance-alert-banner"
          className="flex flex-col gap-2.5 border-[rgb(var(--status-warning-rgb)/0.5)] p-3.5"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-warning">
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('control.discrepancies.insuranceBannerTitle')}</span>
          </div>
          <div className="flex flex-col gap-2">
            {summary.daor_insurance_alerts.map((alert) => (
              <div
                key={alert.id}
                className="surface-inset flex flex-wrap items-center justify-between gap-3 rounded-xl px-3.5 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <CodePill code={alert.daor_no} tone="accent" />
                  <StatusBadge
                    tone={alert.severity === 'overdue' ? 'danger' : 'warning'}
                    label={
                      alert.severity === 'overdue'
                        ? t('control.discrepancies.insuranceOverdue', {
                            days: num(Math.abs(alert.days_remaining)),
                          })
                        : t('control.discrepancies.insuranceDaysLeft', {
                            days: num(Math.max(0, alert.days_remaining)),
                          })
                    }
                  />
                </div>
                <AppButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onTabChange('daor');
                    void handleOpenDaor(alert.id);
                  }}
                >
                  {t('control.discrepancies.insuranceBannerAction')}
                </AppButton>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      <AppTabs
        variant="primary"
        ariaLabel={t('control.discrepancies.title')}
        value={activeTab}
        onChange={(k) => onTabChange(k as DiscrepancySubTab)}
        items={[
          {
            key: 'mer',
            label: t('control.discrepancies.tabs.mer'),
            icon: <AlertTriangle className="h-4 w-4" aria-hidden="true" />,
            testId: 'disc-tab-mer',
          },
          {
            key: 'daor',
            label: t('control.discrepancies.tabs.daor'),
            icon: <ShieldAlert className="h-4 w-4" aria-hidden="true" />,
            testId: 'disc-tab-daor',
          },
          {
            key: 'mnfUnid',
            label: t('control.discrepancies.tabs.mnfUnid'),
            icon: <FileQuestion className="h-4 w-4" aria-hidden="true" />,
            testId: 'disc-tab-mnfUnid',
          },
          {
            key: 'repResupply',
            label: t('control.discrepancies.tabs.repResupply'),
            icon: <RotateCcw className="h-4 w-4" aria-hidden="true" />,
            testId: 'disc-tab-repResupply',
          },
        ]}
      />

      {loading ? (
        <GlassCard className="p-5">
          <GlassSkeleton lines={5} />
        </GlassCard>
      ) : activeTab === 'mer' ? (
        <DataTable
          title={t('control.discrepancies.tabs.mer')}
          columns={merColumns}
          rows={mers}
          getRowId={(r) => r.id}
          emptyMessage={t('common.emptyList')}
          headerActions={
            canDraft ? (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void openMerCreate()}
                data-testid="new-mer-btn"
              >
                {t('control.mer.newBtn')}
              </AppButton>
            ) : undefined
          }
        />
      ) : activeTab === 'daor' ? (
        <DataTable
          title={t('control.discrepancies.tabs.daor')}
          columns={daorColumns}
          rows={daors}
          getRowId={(r) => r.id}
          emptyMessage={t('common.emptyList')}
          headerActions={
            canDraft ? (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void openDaorCreate()}
                data-testid="new-daor-btn"
              >
                {t('control.daor.newBtn')}
              </AppButton>
            ) : undefined
          }
        />
      ) : activeTab === 'mnfUnid' ? (
        <div className="flex flex-col gap-3">
          <AppFilterPills
            value={mnfUnidView}
            onChange={(k) => setMnfUnidView(k as 'mnf' | 'unid')}
            items={[
              {
                key: 'unid',
                label: t('control.unidentified.filterLabel'),
                badge: num(unidentified.length),
              },
              { key: 'mnf', label: t('control.mnf.filterLabel'), badge: num(mnfs.length) },
            ]}
          />
          {mnfUnidView === 'unid' ? (
            <DataTable
              title={t('control.unidentified.filterLabel')}
              columns={unidColumns}
              rows={unidentified}
              getRowId={(r) => r.id}
              emptyMessage={t('common.emptyList')}
              headerActions={
                canFieldDraft ? (
                  <AppButton
                    size="sm"
                    variant="primary"
                    icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => void openUnidCreate()}
                    data-testid="new-unidentified-btn"
                  >
                    {t('control.unidentified.newBtn')}
                  </AppButton>
                ) : undefined
              }
            />
          ) : (
            <DataTable
              title={t('control.mnf.filterLabel')}
              columns={mnfColumns}
              rows={mnfs}
              getRowId={(r) => r.id}
              emptyMessage={t('common.emptyList')}
              headerActions={
                canDraft ? (
                  <AppButton
                    size="sm"
                    variant="primary"
                    icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => void openMnfCreate()}
                    data-testid="new-mnf-btn"
                  >
                    {t('control.mnf.newBtn')}
                  </AppButton>
                ) : undefined
              }
            />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <DataTable
            title={t('control.resupply.title')}
            columns={obColumns}
            rows={obligations}
            getRowId={(r) => r.id}
            emptyMessage={t('common.emptyList')}
          />

          <DataTable
            title={t('control.rep.title')}
            columns={repColumns}
            rows={reps}
            getRowId={(r) => r.id}
            emptyMessage={t('common.emptyList')}
            headerActions={
              canDraft ? (
                <AppButton
                  size="sm"
                  variant="primary"
                  icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => void openRepCreate()}
                  data-testid="new-rep-btn"
                >
                  {t('control.rep.newBtn')}
                </AppButton>
              ) : undefined
            }
          />
        </div>
      )}

      {/* MER Detail Drawer */}
      <AppDrawer
        open={merDrawer !== null}
        onClose={() => setMerDrawer(null)}
        title={t('control.mer.drawerTitle')}
        subtitle={merDrawer?.merNo}
        testId="mer-detail-drawer"
        footer={
          <div className="flex w-full flex-wrap justify-between gap-2">
            {canReverse && merDrawer && merDrawer.status !== 'cancelled' ? (
              <AppButton
                size="sm"
                variant="danger"
                disabled={merSaving}
                icon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void handleReverseMer()}
              >
                {t('control.mer.reverseBtn')}
              </AppButton>
            ) : (
              <span />
            )}
            <AppButton variant="secondary" size="sm" onClick={() => setMerDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {merDrawer && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={merDrawer.merNo} tone="accent" />
              <StatusBadge
                tone={controlStatusTone(merDrawer.status)}
                label={t(`control.statuses.${merDrawer.status}`, {
                  defaultValue: merDrawer.status,
                })}
              />
            </div>
            {merError && (
              <p className="rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] p-2.5 text-xs text-danger">
                {merError}
              </p>
            )}
            {merDrawer.lines.map((line) => (
              <GlassCard key={line.id} variant="inset" className="flex flex-col gap-2 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-fg">
                    {lotLabelById.get(line.lotId) ?? line.lotId}
                  </span>
                  <AppButton
                    size="sm"
                    variant="ghost"
                    onClick={() => setLedgerLotId(line.lotId)}
                    data-testid="open-lot-ledger-btn"
                  >
                    {t('control.mer.openLedger')}
                  </AppButton>
                </div>
                <div className="flex flex-wrap gap-3 text-muted">
                  <span>
                    {t('control.mer.discrepancyType')}:{' '}
                    <strong className="text-fg">
                      {t(`control.discrepancyTypes.${line.discrepancyType}`, {
                        defaultValue: line.discrepancyType,
                      })}
                    </strong>
                  </span>
                  <span>
                    {t('control.mer.resolvedQty')}:{' '}
                    <strong className="tabular-nums text-fg">
                      {frac(line.resolvedQty, line.discrepantQty)}
                    </strong>
                  </span>
                  <StatusBadge
                    tone={controlStatusTone(line.disposition)}
                    label={t(`control.dispositions.${line.disposition}`, {
                      defaultValue: line.disposition,
                    })}
                  />
                </div>
              </GlassCard>
            ))}

            {canPost && merDrawer.status !== 'closed' && merDrawer.status !== 'cancelled' && (
              <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
                <h4 className="text-xs font-bold text-fg">{t('control.mer.resolveTitle')}</h4>
                <FormField label={t('control.mer.disposition')} htmlFor="mer-disposition-select">
                  <select
                    id="mer-disposition-select"
                    className={SELECT_CLS}
                    value={resolveDisposition}
                    onChange={(e) =>
                      setResolveDisposition(e.target.value as Exclude<MerDisposition, 'pending'>)
                    }
                    data-testid="mer-disposition-select"
                  >
                    <option value="release_to_good">
                      {t('control.dispositions.release_to_good')}
                    </option>
                    <option value="scrap">{t('control.dispositions.scrap')}</option>
                    <option value="return_to_supplier">
                      {t('control.dispositions.return_to_supplier')}
                    </option>
                    <option value="repaired">{t('control.dispositions.repaired')}</option>
                  </select>
                </FormField>
                <FormField label={t('control.mer.discrepantQty')} htmlFor="mer-resolve-qty">
                  <TextInput
                    id="mer-resolve-qty"
                    value={resolveQty}
                    onChange={(e) => setResolveQty(e.target.value)}
                    normalize="code"
                  />
                </FormField>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
                  <input
                    type="checkbox"
                    className="samaan-checkbox"
                    checked={resolveCreateOb}
                    onChange={(e) => setResolveCreateOb(e.target.checked)}
                  />
                  <span>{t('control.mer.createObligation')}</span>
                </label>
                {resolveCreateOb && (
                  <FormField label={t('control.mer.obligatedParty')} htmlFor="mer-ob-party">
                    <TextInput
                      id="mer-ob-party"
                      value={resolveParty}
                      onChange={(e) => setResolveParty(e.target.value)}
                    />
                  </FormField>
                )}
                <AppButton
                  variant="primary"
                  size="sm"
                  disabled={merSaving}
                  onClick={() => void handleResolveMer()}
                  data-testid="mer-resolve-btn"
                >
                  {t('control.mer.resolveBtn')}
                </AppButton>
              </GlassCard>
            )}
          </div>
        )}
      </AppDrawer>

      {/* DAOR Detail Drawer */}
      <AppDrawer
        open={daorDrawer !== null}
        onClose={() => setDaorDrawer(null)}
        title={t('control.daor.drawerTitle')}
        subtitle={daorDrawer?.daorNo}
        testId="daor-detail-drawer"
        footer={
          <div className="flex w-full flex-wrap justify-between gap-2">
            {canReverse && daorDrawer && daorDrawer.status !== 'cancelled' ? (
              <AppButton
                size="sm"
                variant="danger"
                disabled={daorSaving}
                onClick={() => void handleReverseDaor()}
                data-testid="daor-reverse-btn"
              >
                {t('control.mer.reverseBtn')}
              </AppButton>
            ) : (
              <span />
            )}
            <AppButton variant="secondary" size="sm" onClick={() => setDaorDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {daorDrawer && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={daorDrawer.daorNo} tone="accent" />
              {renderInsuranceBadge(daorDrawer)}
            </div>
            {daorError && (
              <p className="rounded-xl bg-[rgb(var(--status-danger-rgb)/0.14)] p-2.5 text-xs text-danger">
                {daorError}
              </p>
            )}
            <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
              <h4 className="text-xs font-bold text-fg">{t('control.daor.insuranceSection')}</h4>
              {daorDrawer.insuranceClaimed ? (
                <div className="flex flex-col gap-1 text-xs text-fg">
                  <span>
                    {t('control.daor.insuranceRefNo')}:{' '}
                    {daorDrawer.insuranceRefNo ? (
                      <CodePill code={daorDrawer.insuranceRefNo} />
                    ) : (
                      '-'
                    )}
                  </span>
                  {daorDrawer.insuranceNotifiedAt && (
                    <span>
                      {t('control.daor.insuranceNotifiedDate')}:{' '}
                      <bdi dir="ltr">{date(daorDrawer.insuranceNotifiedAt).text}</bdi>
                    </span>
                  )}
                </div>
              ) : canDraft ? (
                <div className="flex flex-col gap-2.5">
                  <FormField label={t('control.daor.insuranceRefNo')} htmlFor="daor-ins-ref">
                    <TextInput
                      id="daor-ins-ref"
                      value={insRefNo}
                      onChange={(e) => setInsRefNo(e.target.value)}
                      normalize="code"
                    />
                  </FormField>
                  <FormField
                    label={t('control.daor.insuranceNotifiedDate')}
                    htmlFor="daor-ins-date"
                  >
                    <JalaliDatePicker value={insDate} onChange={setInsDate} />
                  </FormField>
                  <AppButton
                    variant="primary"
                    size="sm"
                    disabled={daorSaving}
                    onClick={() => void handleNotifyInsurance()}
                    data-testid="daor-notify-insurance-btn"
                  >
                    {t('control.daor.notifyBtn')}
                  </AppButton>
                </div>
              ) : null}
            </GlassCard>
          </div>
        )}
      </AppDrawer>

      {/* Unidentified Detail / Resolution Drawer */}
      <AppDrawer
        open={unidDrawer !== null}
        onClose={() => setUnidDrawer(null)}
        title={t('control.unidentified.drawerTitle')}
        subtitle={unidDrawer?.recordNo}
        testId="unidentified-detail-drawer"
        footer={
          <AppButton variant="secondary" size="sm" onClick={() => setUnidDrawer(null)}>
            {t('common.close')}
          </AppButton>
        }
      >
        {unidDrawer && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={unidDrawer.recordNo} tone="accent" />
              <CodePill code="FQP02/03-03" />
              <StatusBadge
                tone={controlStatusTone(unidDrawer.status)}
                label={t(`control.statuses.${unidDrawer.status}`, {
                  defaultValue: unidDrawer.status,
                })}
              />
            </div>
            <GlassCard variant="inset" className="flex flex-col gap-1.5 p-3">
              <p className="font-semibold text-fg">
                {localizeDemoText(unidDrawer.description, lang)}
              </p>
              <p className="text-muted">
                {t('control.unidentified.suspectedParty')}:{' '}
                <strong className="text-fg">
                  {localizeDemoText(unidDrawer.suspectedParty, lang) || '-'}
                </strong>
              </p>
              <p className="text-muted">
                {t('control.unidentified.qtyText')}:{' '}
                <strong className="text-fg">{unidDrawer.qtyText ?? '-'}</strong>
              </p>
            </GlassCard>
            {canDraft && (
              <GlassCard variant="inset" className="flex flex-col gap-2.5 p-3.5">
                <FormField label={t('ops.overview.colStatus')} htmlFor="unid-status-select">
                  <select
                    id="unid-status-select"
                    className={SELECT_CLS}
                    value={unidStatus}
                    onChange={(e) => setUnidStatus(e.target.value as UnidentifiedStatus)}
                  >
                    <option value="open">{t('control.statuses.open')}</option>
                    <option value="identified">{t('control.statuses.identified')}</option>
                    <option value="disposed">{t('control.statuses.disposed')}</option>
                    <option value="closed">{t('control.statuses.closed')}</option>
                  </select>
                </FormField>
                <FormField label={t('control.mer.remarks')} htmlFor="unid-notes-input">
                  <TextInput
                    id="unid-notes-input"
                    value={unidNotes}
                    onChange={(e) => setUnidNotes(e.target.value)}
                  />
                </FormField>
                <AppButton variant="primary" size="sm" onClick={() => void handleUpdateUnid()}>
                  {t('common.save')}
                </AppButton>
              </GlassCard>
            )}
          </div>
        )}
      </AppDrawer>

      {/* MNF Detail Drawer */}
      <AppDrawer
        open={mnfDrawer !== null}
        onClose={() => setMnfDrawer(null)}
        title={t('control.mnf.drawerTitle')}
        subtitle={mnfDrawer?.mnfNo}
        testId="mnf-detail-drawer"
        footer={
          <div className="flex w-full flex-wrap justify-between gap-2">
            {canPost && mnfDrawer && mnfDrawer.status !== 'closed' ? (
              <AppButton
                size="sm"
                variant="primary"
                onClick={() => void handleUpdateMnfStatus(mnfDrawer.id, 'closed')}
              >
                {t('control.mnf.closeBtn')}
              </AppButton>
            ) : (
              <span />
            )}
            <AppButton variant="secondary" size="sm" onClick={() => setMnfDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {mnfDrawer && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={mnfDrawer.mnfNo} tone="accent" />
              {mnfDrawer.ncrNo ? <CodePill code={mnfDrawer.ncrNo} /> : null}
              <StatusBadge
                tone={controlStatusTone(mnfDrawer.status)}
                label={t(`control.statuses.${mnfDrawer.status}`, {
                  defaultValue: mnfDrawer.status,
                })}
              />
            </div>
            {mnfDrawer.lines.map((l) => (
              <GlassCard key={l.id} variant="inset" className="flex flex-col gap-1.5 p-3">
                <span className="font-semibold text-fg">
                  {localizeDemoText(l.description, lang)}
                </span>
                <div className="flex flex-wrap gap-3 tabular-nums text-muted">
                  <span>
                    {t('control.mnf.drawingQty')}:{' '}
                    <strong className="text-fg">{qty(l.drawingQty)}</strong>
                  </span>
                  <span>
                    {t('control.mnf.rasQty')}: <strong className="text-fg">{qty(l.rasQty)}</strong>
                  </span>
                  <span>
                    {t('control.mnf.diffQty')}:{' '}
                    <strong className="text-warning">{qty(l.diffQty)}</strong>
                  </span>
                </div>
              </GlassCard>
            ))}
          </div>
        )}
      </AppDrawer>

      {/* REP Detail Drawer */}
      <AppDrawer
        open={repDrawer !== null}
        onClose={() => setRepDrawer(null)}
        title={t('control.rep.drawerTitle')}
        subtitle={repDrawer?.repNo}
        testId="rep-detail-drawer"
        footer={
          <div className="flex w-full justify-end gap-2">
            {canPost && repDrawer?.status === 'draft' && (
              <AppButton
                size="sm"
                variant="primary"
                onClick={async () => {
                  await samaanApi.controlPostRep(repDrawer.id);
                  const next = await samaanApi.controlGetRep(repDrawer.id);
                  setRepDrawer(next);
                  showToast(t('control.rep.postedToast'));
                  await loadAll();
                }}
              >
                {t('control.rep.postBtn')}
              </AppButton>
            )}
            <AppButton variant="secondary" size="sm" onClick={() => setRepDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {repDrawer && (
          <div className="flex flex-col gap-2.5 text-xs">
            <div className="flex items-center gap-2">
              <CodePill code={repDrawer.repNo} tone="accent" />
              <StatusBadge
                tone={controlStatusTone(repDrawer.status)}
                label={t(`control.statuses.${repDrawer.status}`, {
                  defaultValue: repDrawer.status,
                })}
              />
            </div>
            {repDrawer.lines.map((l) => (
              <GlassCard
                key={l.id}
                variant="inset"
                className="flex items-center justify-between gap-2 p-3"
              >
                <span>{lotLabelById.get(l.lotId) ?? l.lotId}</span>
                <span className="font-bold tabular-nums">
                  {t(`control.directions.${l.direction}`)} · {qty(l.qty)}
                </span>
              </GlassCard>
            ))}
          </div>
        )}
      </AppDrawer>

      {/* Create MER Modal */}
      <AppModal
        open={merCreateOpen}
        onClose={() => setMerCreateOpen(false)}
        title={t('control.mer.modalTitle')}
        testId="mer-create-modal"
      >
        <form onSubmit={(e) => void handleCreateMer(e)} noValidate className="flex flex-col gap-3">
          {merError && <p className="text-xs text-danger">{merError}</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.mer.docNo')} htmlFor="mer-no-input">
              <TextInput
                id="mer-no-input"
                value={merNo}
                onChange={(e) => setMerNo(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.mer.date')} htmlFor="mer-date-input">
              <JalaliDatePicker value={merDate} onChange={setMerDate} />
            </FormField>
          </div>
          <FormField label={t('control.mer.lot')} htmlFor="mer-lot-select" required>
            <select
              id="mer-lot-select"
              className={SELECT_CLS}
              value={merLotId}
              onChange={(e) => setMerLotId(e.target.value)}
            >
              {lots.map((l) => (
                <option key={l.lot_id} value={l.lot_id}>
                  {[l.packing_list_no, localizeDemoText(l.description_en, lang)]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.mer.discrepancyType')} htmlFor="mer-type-select">
              <select
                id="mer-type-select"
                className={SELECT_CLS}
                value={merDiscType}
                onChange={(e) => setMerDiscType(e.target.value as MerDiscrepancyType)}
              >
                <option value="damage">{t('control.discrepancyTypes.damage')}</option>
                <option value="shortage">{t('control.discrepancyTypes.shortage')}</option>
                <option value="wrong_item">{t('control.discrepancyTypes.wrong_item')}</option>
                <option value="excess">{t('control.discrepancyTypes.excess')}</option>
                <option value="missing_docs">{t('control.discrepancyTypes.missing_docs')}</option>
              </select>
            </FormField>
            <FormField label={t('control.mer.discrepantQty')} htmlFor="mer-qty-input" required>
              <TextInput
                id="mer-qty-input"
                value={merDiscQty}
                onChange={(e) => setMerDiscQty(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <FormField label={t('control.mer.supplier')} htmlFor="mer-supplier-input">
            <TextInput
              id="mer-supplier-input"
              value={merSupplier}
              onChange={(e) => setMerSupplier(e.target.value)}
            />
          </FormField>
          <FormField label={t('control.mer.remarks')} htmlFor="mer-remarks-input">
            <TextInput
              id="mer-remarks-input"
              value={merRemarks}
              onChange={(e) => setMerRemarks(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setMerCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit" disabled={merSaving}>
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Create DAOR Modal */}
      <AppModal
        open={daorCreateOpen}
        onClose={() => setDaorCreateOpen(false)}
        title={t('control.daor.modalTitle')}
        testId="daor-create-modal"
      >
        <form onSubmit={(e) => void handleCreateDaor(e)} noValidate className="flex flex-col gap-3">
          {daorError && <p className="text-xs text-danger">{daorError}</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.daor.docNo')} htmlFor="daor-no-input">
              <TextInput
                id="daor-no-input"
                value={daorNo}
                onChange={(e) => setDaorNo(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.daor.discoveredOn')} htmlFor="daor-date-input">
              <JalaliDatePicker value={daorDate} onChange={setDaorDate} />
            </FormField>
          </div>
          <FormField label={t('control.mer.lot')} htmlFor="daor-lot-select" required>
            <select
              id="daor-lot-select"
              className={SELECT_CLS}
              value={daorLotId}
              onChange={(e) => setDaorLotId(e.target.value)}
            >
              {lots.map((l) => (
                <option key={l.lot_id} value={l.lot_id}>
                  {[l.packing_list_no, localizeDemoText(l.description_en, lang)]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.daor.affectedQty')} htmlFor="daor-qty-input" required>
              <TextInput
                id="daor-qty-input"
                value={daorQty}
                onChange={(e) => setDaorQty(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.daor.party')} htmlFor="daor-party-input">
              <TextInput
                id="daor-party-input"
                value={daorParty}
                onChange={(e) => setDaorParty(e.target.value)}
              />
            </FormField>
          </div>
          <FormField label={t('control.daor.damageCategory')} htmlFor="daor-cat-input">
            <TextInput
              id="daor-cat-input"
              value={daorCategory}
              onChange={(e) => setDaorCategory(e.target.value)}
            />
          </FormField>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
            <input
              type="checkbox"
              className="samaan-checkbox"
              checked={daorQuarantineNow}
              onChange={(e) => setDaorQuarantineNow(e.target.checked)}
            />
            <span>{t('control.daor.quarantineNow')}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setDaorCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit" disabled={daorSaving}>
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Create Unidentified Modal */}
      <AppModal
        open={unidCreateOpen}
        onClose={() => setUnidCreateOpen(false)}
        title={t('control.unidentified.modalTitle')}
        testId="unidentified-create-modal"
      >
        <form onSubmit={(e) => void handleCreateUnid(e)} noValidate className="flex flex-col gap-3">
          {unidError && <p className="text-xs text-danger">{unidError}</p>}
          <FormField label={t('control.unidentified.recordNo')} htmlFor="unid-no-input">
            <TextInput
              id="unid-no-input"
              value={unidNo}
              onChange={(e) => setUnidNo(e.target.value)}
              normalize="code"
            />
          </FormField>
          <FormField
            label={t('control.unidentified.description')}
            htmlFor="unid-desc-input"
            required
          >
            <TextInput
              id="unid-desc-input"
              value={unidDesc}
              onChange={(e) => setUnidDesc(e.target.value)}
              data-testid="unidentified-desc-input"
            />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.unidentified.location')} htmlFor="unid-loc-input">
              <TextInput
                id="unid-loc-input"
                value={unidLoc}
                onChange={(e) => setUnidLoc(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.unidentified.qtyText')} htmlFor="unid-qty-input">
              <TextInput
                id="unid-qty-input"
                value={unidQtyText}
                onChange={(e) => setUnidQtyText(e.target.value)}
              />
            </FormField>
          </div>
          <FormField label={t('control.unidentified.suspectedParty')} htmlFor="unid-party-input">
            <TextInput
              id="unid-party-input"
              value={unidParty}
              onChange={(e) => setUnidParty(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setUnidCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit" data-testid="save-unidentified-btn">
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Create MNF Modal */}
      <AppModal
        open={mnfCreateOpen}
        onClose={() => setMnfCreateOpen(false)}
        title={t('control.mnf.modalTitle')}
        testId="mnf-create-modal"
      >
        <form onSubmit={(e) => void handleCreateMnf(e)} noValidate className="flex flex-col gap-3">
          {mnfError && <p className="text-xs text-danger">{mnfError}</p>}
          <FormField label={t('control.mnf.docNo')} htmlFor="mnf-no-input">
            <TextInput
              id="mnf-no-input"
              value={mnfNo}
              onChange={(e) => setMnfNo(e.target.value)}
              normalize="code"
            />
          </FormField>
          <FormField label={t('control.mnf.description')} htmlFor="mnf-desc-input" required>
            <TextInput
              id="mnf-desc-input"
              value={mnfDesc}
              onChange={(e) => setMnfDesc(e.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.mnf.drawingQty')} htmlFor="mnf-draw-input">
              <TextInput
                id="mnf-draw-input"
                value={mnfDrawingQty}
                onChange={(e) => setMnfDrawingQty(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.mnf.rasQty')} htmlFor="mnf-ras-input">
              <TextInput
                id="mnf-ras-input"
                value={mnfRasQty}
                onChange={(e) => setMnfRasQty(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <div className="surface-inset rounded-xl px-3 py-2 text-xs">
            {t('control.mnf.diffQty')}: <strong className="tabular-nums">{qty(liveMnfDiff)}</strong>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setMnfCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit">
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Create REP Modal */}
      <AppModal
        open={repCreateOpen}
        onClose={() => setRepCreateOpen(false)}
        title={t('control.rep.modalTitle')}
        testId="rep-create-modal"
      >
        <form onSubmit={(e) => void handleCreateRep(e)} noValidate className="flex flex-col gap-3">
          {repError && <p className="text-xs text-danger">{repError}</p>}
          <FormField label={t('control.rep.docNo')} htmlFor="rep-no-input">
            <TextInput
              id="rep-no-input"
              value={repNo}
              onChange={(e) => setRepNo(e.target.value)}
              normalize="code"
            />
          </FormField>
          <FormField label={t('control.mer.lot')} htmlFor="rep-lot-select" required>
            <select
              id="rep-lot-select"
              className={SELECT_CLS}
              value={repLotId}
              onChange={(e) => setRepLotId(e.target.value)}
            >
              {lots.map((l) => (
                <option key={l.lot_id} value={l.lot_id}>
                  {[l.packing_list_no, localizeDemoText(l.description_en, lang)]
                    .filter(Boolean)
                    .join(' · ')}
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.rep.direction')} htmlFor="rep-dir-select">
              <select
                id="rep-dir-select"
                className={SELECT_CLS}
                value={repDir}
                onChange={(e) => setRepDir(e.target.value as RepLineDirection)}
              >
                <option value="out">{t('control.directions.out')}</option>
                <option value="in">{t('control.directions.in')}</option>
              </select>
            </FormField>
            <FormField label={t('control.resupply.receiptQty')} htmlFor="rep-qty-input" required>
              <TextInput
                id="rep-qty-input"
                value={repQty}
                onChange={(e) => setRepQty(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <FormField label={t('control.rep.resupplyBy')} htmlFor="rep-party-input">
            <TextInput
              id="rep-party-input"
              value={repParty}
              onChange={(e) => setRepParty(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setRepCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit">
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Resupply Receipt Modal */}
      <AppModal
        open={receiptTarget !== null}
        onClose={() => setReceiptTarget(null)}
        title={t('control.resupply.receiptModalTitle')}
        testId="resupply-receipt-modal"
      >
        <form
          onSubmit={(e) => void handleRecordReceipt(e)}
          noValidate
          className="flex flex-col gap-3"
        >
          {receiptError && <p className="text-xs text-danger">{receiptError}</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              label={t('control.resupply.receiptQty')}
              htmlFor="receipt-qty-input"
              required
            >
              <TextInput
                id="receipt-qty-input"
                value={receiptQty}
                onChange={(e) => setReceiptQty(e.target.value)}
                normalize="code"
                data-testid="resupply-receipt-qty-input"
              />
            </FormField>
            <FormField label={t('control.resupply.receiptDate')} htmlFor="receipt-date-input">
              <JalaliDatePicker value={receiptDate} onChange={setReceiptDate} />
            </FormField>
          </div>
          <FormField label={t('control.resupply.refDocNo')} htmlFor="receipt-ref-input">
            <TextInput
              id="receipt-ref-input"
              value={receiptRef}
              onChange={(e) => setReceiptRef(e.target.value)}
              normalize="code"
            />
          </FormField>
          {receiptTarget?.lotId && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                className="samaan-checkbox"
                checked={receiptPostToLot}
                onChange={(e) => setReceiptPostToLot(e.target.checked)}
              />
              <span>{t('control.resupply.postToLot')}</span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setReceiptTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              type="submit"
              disabled={receiptSaving}
              data-testid="confirm-resupply-receipt-btn"
            >
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      <LotLedgerDrawer lotId={ledgerLotId} onClose={() => setLedgerLotId(null)} />
    </div>
  );
}
