import {
  computeStockCountDiff,
  dec,
  isStorageClassMismatch,
  type MapnaStorageClass,
  MapnaStorageClassSchema,
  STORAGE_CLASS_LABELS,
  tehranToday,
} from '@samaan/shared';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Plus,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppDrawer,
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
  ControlLocationMoveDetailDto,
  ControlLocationMoveDto,
  ControlStockCountDetailDto,
  ControlStockCountDto,
  OpsBmrLineDto,
} from '../../lib/apiTypes';
import { localizeDemoText } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { useAuth } from '../auth/AuthProvider';
import { LotLedgerDrawer } from '../operations/LotLedgerDrawer';
import { formatQtyInputValue } from '../operations/opsHelpers';
import { controlStatusTone, formatControlError, SELECT_CLS } from './controlHelpers';
import type { InventoryControlSubTab } from './controlTypes';

export interface InventoryControlPageProps {
  activeTab: InventoryControlSubTab;
  onTabChange: (tab: InventoryControlSubTab) => void;
  onBackToDashboard: () => void;
}

export default function InventoryControlPage({
  activeTab,
  onTabChange,
  onBackToDashboard,
}: InventoryControlPageProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const { tenancy } = useAuth();
  const { num, qty, date } = useFormat();
  const lang = prefs.language;
  const BackIcon = lang === 'fa' ? ArrowRight : ArrowLeft;

  const perms = tenancy?.permissions ?? [];
  const canFieldDraft = perms.includes('field_draft.create');
  const canPost = perms.includes('document.post');
  const canApproveCount = perms.includes('stock_count.approve');
  const canReverse = perms.includes('document.reverse');
  const locations = tenancy?.locations ?? [];

  const [loading, setLoading] = useState(true);
  const [moves, setMoves] = useState<ControlLocationMoveDto[]>([]);
  const [counts, setCounts] = useState<ControlStockCountDto[]>([]);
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
      const [mRes, cRes, bRes] = await Promise.all([
        samaanApi.controlListLocationMoves(),
        samaanApi.controlListStockCounts(),
        samaanApi.opsCalculateBmr({}),
      ]);
      setMoves(mRes.items);
      setCounts(cRes.items);
      setLots(bRes.lines);
    } catch (err) {
      setPageError(formatControlError(err, t, qty));
    } finally {
      setLoading(false);
    }
  }, [qty, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const lotById = useMemo(() => new Map(lots.map((l) => [l.lot_id, l])), [lots]);

  // ── Location Move state ─────────────────────────────────────────────────────
  const [moveCreateOpen, setMoveCreateOpen] = useState(false);
  const [moveNo, setMoveNo] = useState('');
  const [moveDate, setMoveDate] = useState(tehranToday());
  const [moveLotId, setMoveLotId] = useState('');
  const [moveQty, setMoveQty] = useState('1');
  const [moveOwner, setMoveOwner] = useState<'org' | 'contractor'>('org');
  const [moveQuality, setMoveQuality] = useState<'unopened' | 'good' | 'quarantine'>('good');
  const [moveTargetLoc, setMoveTargetLoc] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [moveOverrideReason, setMoveOverrideReason] = useState('');
  const [moveError, setMoveError] = useState<string | null>(null);
  const [moveSaving, setMoveSaving] = useState(false);
  const [moveDrawer, setMoveDrawer] = useState<ControlLocationMoveDetailDto | null>(null);

  const selectedMoveLot = lotById.get(moveLotId) ?? null;
  const selectedTargetLoc = locations.find((l) => l.code === moveTargetLoc) ?? null;
  const reqClass: MapnaStorageClass | null = MapnaStorageClassSchema.safeParse(
    selectedMoveLot?.storage_class,
  ).success
    ? (selectedMoveLot?.storage_class as MapnaStorageClass)
    : null;
  const targetClass: MapnaStorageClass | null = MapnaStorageClassSchema.safeParse(
    selectedTargetLoc?.storage_class_mapna,
  ).success
    ? (selectedTargetLoc?.storage_class_mapna as MapnaStorageClass)
    : null;
  const hasLiveClassMismatch = Boolean(
    reqClass && targetClass && isStorageClassMismatch(reqClass, targetClass),
  );

  const openMoveCreate = async () => {
    setMoveError(null);
    setMoveOverrideReason('');
    setMoveReason('');
    const defaultLot = lots.find((l) => l.storage_class === 'D') ?? lots[0];
    setMoveLotId(defaultLot?.lot_id ?? '');
    setMoveTargetLoc(locations[0]?.code ?? '');
    setMoveQty('1');
    setMoveOwner('org');
    setMoveQuality('good');
    try {
      const next = await samaanApi.controlNextNumber('location_move');
      setMoveNo(next.next_no);
    } catch {
      setMoveNo('');
    }
    setMoveCreateOpen(true);
  };

  const handleCreateMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveLotId || !moveTargetLoc.trim() || !moveQty.trim() || dec(moveQty).lte(0)) {
      setMoveError(t('common.requiredField'));
      return;
    }
    setMoveSaving(true);
    setMoveError(null);
    try {
      const created = await samaanApi.controlCreateLocationMove({
        move_no: moveNo.trim() || undefined,
        move_date: moveDate,
        reason: moveReason.trim() || null,
        class_mismatch_override_reason: moveOverrideReason.trim() || null,
        lines: [
          {
            lot_id: moveLotId,
            qty: moveQty.trim(),
            owner_bucket: moveOwner,
            quality_bucket: moveQuality,
            from_location_code: selectedMoveLot?.location_code ?? null,
            to_location_code: moveTargetLoc.trim(),
            to_storage_class: targetClass,
          },
        ],
      });
      setMoveCreateOpen(false);
      showToast(t('control.inventory.locMove.createdToast', { no: created.moveNo }));
      await loadAll();
    } catch (err) {
      setMoveError(formatControlError(err, t, qty));
    } finally {
      setMoveSaving(false);
    }
  };

  const handlePostMove = async (id: string) => {
    setMoveSaving(true);
    try {
      await samaanApi.controlPostLocationMove(id);
      const next = await samaanApi.controlGetLocationMove(id);
      setMoveDrawer(next);
      showToast(t('control.inventory.locMove.postedToast'));
      await loadAll();
    } catch (err) {
      setMoveError(formatControlError(err, t, qty));
    } finally {
      setMoveSaving(false);
    }
  };

  const handleReverseMove = async (id: string) => {
    setMoveSaving(true);
    try {
      await samaanApi.controlReverseLocationMove(id, 'Operator reversal');
      const next = await samaanApi.controlGetLocationMove(id);
      setMoveDrawer(next);
      showToast(t('control.inventory.locMove.reversedToast'));
      await loadAll();
    } catch (err) {
      setMoveError(formatControlError(err, t, qty));
    } finally {
      setMoveSaving(false);
    }
  };

  // ── Stock Count state ───────────────────────────────────────────────────────
  const [scCreateOpen, setScCreateOpen] = useState(false);
  const [scNo, setScNo] = useState('');
  const [scTitle, setScTitle] = useState('');
  const [scWarehouse, setScWarehouse] = useState('W1');
  const [scLotId, setScLotId] = useState('');
  const [scOwner, setScOwner] = useState<'org' | 'contractor'>('org');
  const [scQuality, setScQuality] = useState<'unopened' | 'good' | 'quarantine'>('good');
  const [scCountedQty, setScCountedQty] = useState('0');
  const [scError, setScError] = useState<string | null>(null);
  const [scSaving, setScSaving] = useState(false);
  const [scDrawer, setScDrawer] = useState<ControlStockCountDetailDto | null>(null);
  const [scRejectReason, setScRejectReason] = useState('');

  const selectedScLot = lotById.get(scLotId) ?? null;
  const scBookQty = useMemo(() => {
    if (!selectedScLot) return '0';
    const key = `${scOwner}_${scQuality}` as keyof OpsBmrLineDto;
    return formatQtyInputValue(String(selectedScLot[key] ?? '0'));
  }, [scOwner, scQuality, selectedScLot]);
  const scLiveDiff = useMemo(() => {
    try {
      return computeStockCountDiff(scBookQty, scCountedQty || '0');
    } catch {
      return '0';
    }
  }, [scBookQty, scCountedQty]);

  const openScCreate = async () => {
    setScError(null);
    setScTitle('');
    const first = lots[0];
    setScLotId(first?.lot_id ?? '');
    setScCountedQty(formatQtyInputValue(first?.org_good ?? '0'));
    try {
      const next = await samaanApi.controlNextNumber('stock_count');
      setScNo(next.next_no);
    } catch {
      setScNo('');
    }
    setScCreateOpen(true);
  };

  const handleCreateStockCount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scLotId || scCountedQty.trim() === '') {
      setScError(t('common.requiredField'));
      return;
    }
    setScSaving(true);
    setScError(null);
    try {
      const created = await samaanApi.controlCreateStockCount({
        count_no: scNo.trim() || undefined,
        count_date: tehranToday(),
        warehouse_code: scWarehouse.trim() || null,
        title: scTitle.trim() || null,
        status: 'submitted',
        lines: [
          {
            lot_id: scLotId,
            owner_bucket: scOwner,
            quality_bucket: scQuality,
            counted_qty: scCountedQty.trim(),
          },
        ],
      });
      setScCreateOpen(false);
      showToast(t('control.inventory.stockCount.createdToast', { no: created.countNo }));
      await loadAll();
    } catch (err) {
      setScError(formatControlError(err, t, qty));
    } finally {
      setScSaving(false);
    }
  };

  const handleApproveCount = async (id: string) => {
    setScSaving(true);
    setScError(null);
    try {
      await samaanApi.controlApproveStockCount(id, 'Approved by supervisor');
      const next = await samaanApi.controlGetStockCount(id);
      setScDrawer(next);
      showToast(t('control.inventory.stockCount.approvedToast'));
      await loadAll();
    } catch (err) {
      setScError(formatControlError(err, t, qty));
    } finally {
      setScSaving(false);
    }
  };

  const handleRejectCount = async (id: string) => {
    if (scRejectReason.trim().length < 2) {
      setScError(t('common.requiredField'));
      return;
    }
    setScSaving(true);
    setScError(null);
    try {
      await samaanApi.controlRejectStockCount(id, scRejectReason.trim());
      const next = await samaanApi.controlGetStockCount(id);
      setScDrawer(next);
      showToast(t('control.inventory.stockCount.rejectedToast'));
      await loadAll();
    } catch (err) {
      setScError(formatControlError(err, t, qty));
    } finally {
      setScSaving(false);
    }
  };

  const handleReverseCount = async (id: string) => {
    setScSaving(true);
    try {
      await samaanApi.controlReverseStockCount(id, 'Operator reversal');
      const next = await samaanApi.controlGetStockCount(id);
      setScDrawer(next);
      showToast(t('control.inventory.stockCount.reversedToast'));
      await loadAll();
    } catch (err) {
      setScError(formatControlError(err, t, qty));
    } finally {
      setScSaving(false);
    }
  };

  const moveColumns: readonly DataTableColumn<ControlLocationMoveDto>[] = useMemo(
    () => [
      {
        key: 'moveNo',
        header: t('control.inventory.locMove.docNo'),
        frozen: true,
        widthPx: 148,
        cell: (r) => <CodePill code={r.moveNo} tone="accent" />,
        exportValue: (r) => r.moveNo,
      },
      {
        key: 'moveDate',
        header: t('control.inventory.locMove.date'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.moveDate).text}</bdi>,
        exportValue: (r) => r.moveDate,
      },
      {
        key: 'override',
        header: t('control.inventory.locMove.reason'),
        widthPx: 260,
        cell: (r) =>
          r.classMismatchOverrideReason ? (
            <StatusBadge tone="warning" label={t('control.inventory.locMove.overriddenBadge')} />
          ) : (
            <span className="truncate text-xs text-muted">
              {localizeDemoText(r.reason, lang) || '-'}
            </span>
          ),
        exportValue: (r) => localizeDemoText(r.reason, lang),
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
              const detail = await samaanApi.controlGetLocationMove(r.id);
              setMoveDrawer(detail);
            }}
            data-testid={`open-locmove-${r.moveNo}`}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, t],
  );

  const scColumns: readonly DataTableColumn<ControlStockCountDto>[] = useMemo(
    () => [
      {
        key: 'countNo',
        header: t('control.inventory.stockCount.docNo'),
        frozen: true,
        widthPx: 148,
        cell: (r) => <CodePill code={r.countNo} tone="accent" />,
        exportValue: (r) => r.countNo,
      },
      {
        key: 'countDate',
        header: t('control.inventory.stockCount.date'),
        widthPx: 120,
        cell: (r) => <bdi dir="ltr">{date(r.countDate).text}</bdi>,
        exportValue: (r) => r.countDate,
      },
      {
        key: 'title',
        header: t('control.inventory.stockCount.titleField'),
        widthPx: 270,
        cell: (r) => (
          <span className="truncate text-sm">{localizeDemoText(r.title, lang) || '-'}</span>
        ),
        exportValue: (r) => localizeDemoText(r.title, lang),
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 152,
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
              const detail = await samaanApi.controlGetStockCount(r.id);
              setScDrawer(detail);
              setScError(null);
              setScRejectReason('');
            }}
            data-testid={`open-stockcount-${r.countNo}`}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, t],
  );

  const pendingCountApprovals = counts.filter((c) => c.status === 'submitted').length;

  return (
    <div className="flex flex-col gap-[var(--density-gap)]" data-testid="inventory-control-page">
      <PageHeader
        title={t('control.inventory.title')}
        subtitle={t('control.inventory.subtitle')}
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard
          size="md"
          label={t('control.inventory.kpi.totalMoves')}
          value={num(moves.length)}
          icon={<ArrowLeftRight className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="md"
          label={t('control.inventory.kpi.pendingCounts')}
          value={num(pendingCountApprovals)}
          valueTone={pendingCountApprovals > 0 ? 'warning' : 'success'}
          icon={<ClipboardCheck className="h-4 w-4" aria-hidden="true" />}
        />
        <KpiCard
          size="md"
          label={t('control.inventory.kpi.activeLots')}
          value={num(lots.length)}
          icon={<Boxes className="h-4 w-4" aria-hidden="true" />}
        />
      </div>

      <AppTabs
        variant="primary"
        ariaLabel={t('control.inventory.title')}
        value={activeTab}
        onChange={(k) => onTabChange(k as InventoryControlSubTab)}
        items={[
          {
            key: 'locationMove',
            label: t('control.inventory.tabs.locationMove'),
            icon: <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />,
            testId: 'inv-tab-locationMove',
          },
          {
            key: 'stockCount',
            label: t('control.inventory.tabs.stockCount'),
            icon: <ClipboardCheck className="h-4 w-4" aria-hidden="true" />,
            testId: 'inv-tab-stockCount',
          },
        ]}
      />

      {loading ? (
        <GlassCard className="p-5">
          <GlassSkeleton lines={5} />
        </GlassCard>
      ) : activeTab === 'locationMove' ? (
        <DataTable
          title={t('control.inventory.tabs.locationMove')}
          columns={moveColumns}
          rows={moves}
          getRowId={(r) => r.id}
          emptyMessage={t('common.emptyList')}
          headerActions={
            canFieldDraft ? (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void openMoveCreate()}
                data-testid="new-locmove-btn"
              >
                {t('control.inventory.locMove.newBtn')}
              </AppButton>
            ) : undefined
          }
        />
      ) : (
        <DataTable
          title={t('control.inventory.tabs.stockCount')}
          columns={scColumns}
          rows={counts}
          getRowId={(r) => r.id}
          emptyMessage={t('common.emptyList')}
          headerActions={
            canFieldDraft ? (
              <AppButton
                size="sm"
                variant="primary"
                icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => void openScCreate()}
                data-testid="new-stockcount-btn"
              >
                {t('control.inventory.stockCount.newBtn')}
              </AppButton>
            ) : undefined
          }
        />
      )}

      {/* Location Move Create Modal */}
      <AppModal
        open={moveCreateOpen}
        onClose={() => setMoveCreateOpen(false)}
        title={t('control.inventory.locMove.modalTitle')}
        testId="locmove-create-modal"
      >
        <form onSubmit={(e) => void handleCreateMove(e)} noValidate className="flex flex-col gap-3">
          {moveError && (
            <div
              role="alert"
              data-testid="locmove-error-alert"
              className="rounded-xl border border-[rgb(var(--status-danger-rgb)/0.45)] bg-[rgb(var(--status-danger-rgb)/0.14)] p-2.5 text-xs text-danger"
            >
              {moveError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.inventory.locMove.docNo')} htmlFor="lmv-no-input">
              <TextInput
                id="lmv-no-input"
                value={moveNo}
                onChange={(e) => setMoveNo(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.inventory.locMove.date')} htmlFor="lmv-date-input">
              <JalaliDatePicker value={moveDate} onChange={setMoveDate} />
            </FormField>
          </div>

          <FormField label={t('control.inventory.locMove.lot')} htmlFor="lmv-lot-select" required>
            <select
              id="lmv-lot-select"
              className={SELECT_CLS}
              value={moveLotId}
              onChange={(e) => setMoveLotId(e.target.value)}
              data-testid="locmove-lot-select"
            >
              {lots.map((l) => {
                const cls = MapnaStorageClassSchema.safeParse(l.storage_class).success
                  ? lang === 'fa'
                    ? STORAGE_CLASS_LABELS[l.storage_class as MapnaStorageClass].shortFa
                    : STORAGE_CLASS_LABELS[l.storage_class as MapnaStorageClass].shortEn
                  : '-';
                return (
                  <option key={l.lot_id} value={l.lot_id}>
                    {[
                      l.packing_list_no,
                      localizeDemoText(l.description_en, lang),
                      `[${cls}]`,
                      l.location_code,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </option>
                );
              })}
            </select>
          </FormField>

          <FormField
            label={t('control.inventory.locMove.toLoc')}
            htmlFor="lmv-target-select"
            required
          >
            <select
              id="lmv-target-select"
              className={SELECT_CLS}
              value={moveTargetLoc}
              onChange={(e) => setMoveTargetLoc(e.target.value)}
              data-testid="locmove-target-select"
            >
              {locations.map((loc) => (
                <option key={loc.id} value={loc.code}>
                  {loc.code} ·{' '}
                  {lang === 'fa'
                    ? STORAGE_CLASS_LABELS[loc.storage_class_mapna].shortFa
                    : STORAGE_CLASS_LABELS[loc.storage_class_mapna].shortEn}
                </option>
              ))}
            </select>
          </FormField>

          {hasLiveClassMismatch && (
            <div
              data-testid="locmove-mismatch-warning"
              className="flex flex-col gap-1.5 rounded-xl border border-[rgb(var(--status-warning-rgb)/0.5)] bg-[rgb(var(--status-warning-rgb)/0.14)] p-3 text-xs text-fg"
            >
              <div className="flex items-center gap-2 font-bold text-warning">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('control.inventory.locMove.mismatchWarning', {
                    required: reqClass ?? '?',
                    target: targetClass ?? '?',
                  })}
                </span>
              </div>
              {canApproveCount ? (
                <FormField
                  label={t('control.inventory.locMove.overrideReason')}
                  htmlFor="lmv-override-input"
                >
                  <TextInput
                    id="lmv-override-input"
                    value={moveOverrideReason}
                    onChange={(e) => setMoveOverrideReason(e.target.value)}
                    placeholder={t('control.inventory.locMove.overrideReasonPlaceholder')}
                    data-testid="locmove-override-reason-input"
                  />
                </FormField>
              ) : (
                <p className="text-muted">{t('control.inventory.locMove.overrideRoleNotice')}</p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label={t('control.inventory.locMove.qty')} htmlFor="lmv-qty-input" required>
              <TextInput
                id="lmv-qty-input"
                value={moveQty}
                onChange={(e) => setMoveQty(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField
              label={t('control.inventory.locMove.ownerBucket')}
              htmlFor="lmv-owner-select"
            >
              <select
                id="lmv-owner-select"
                className={SELECT_CLS}
                value={moveOwner}
                onChange={(e) => setMoveOwner(e.target.value as 'org' | 'contractor')}
              >
                <option value="org">{t('ops.ownerBuckets.org')}</option>
                <option value="contractor">{t('ops.ownerBuckets.contractor')}</option>
              </select>
            </FormField>
            <FormField
              label={t('control.inventory.locMove.qualityBucket')}
              htmlFor="lmv-qual-select"
            >
              <select
                id="lmv-qual-select"
                className={SELECT_CLS}
                value={moveQuality}
                onChange={(e) =>
                  setMoveQuality(e.target.value as 'unopened' | 'good' | 'quarantine')
                }
              >
                <option value="good">{t('ops.qualityBuckets.good')}</option>
                <option value="unopened">{t('ops.qualityBuckets.unopened')}</option>
                <option value="quarantine">{t('ops.qualityBuckets.quarantine')}</option>
              </select>
            </FormField>
          </div>
          <FormField label={t('control.inventory.locMove.reason')} htmlFor="lmv-reason-input">
            <TextInput
              id="lmv-reason-input"
              value={moveReason}
              onChange={(e) => setMoveReason(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setMoveCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              type="submit"
              disabled={moveSaving}
              data-testid="submit-locmove-btn"
            >
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Location Move Detail Drawer */}
      <AppDrawer
        open={moveDrawer !== null}
        onClose={() => setMoveDrawer(null)}
        title={t('control.inventory.locMove.drawerTitle')}
        subtitle={moveDrawer?.moveNo}
        testId="locmove-detail-drawer"
        footer={
          <div className="flex w-full flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              {canPost && moveDrawer?.status === 'draft' && (
                <AppButton
                  size="sm"
                  variant="primary"
                  disabled={moveSaving}
                  onClick={() => void handlePostMove(moveDrawer.id)}
                  data-testid="locmove-post-btn"
                >
                  {t('control.inventory.locMove.postBtn')}
                </AppButton>
              )}
              {canReverse && moveDrawer?.status === 'posted' && (
                <AppButton
                  size="sm"
                  variant="danger"
                  disabled={moveSaving}
                  onClick={() => void handleReverseMove(moveDrawer.id)}
                >
                  {t('control.mer.reverseBtn')}
                </AppButton>
              )}
            </div>
            <AppButton variant="secondary" size="sm" onClick={() => setMoveDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {moveDrawer && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={moveDrawer.moveNo} tone="accent" />
              <StatusBadge
                tone={controlStatusTone(moveDrawer.status)}
                label={t(`control.statuses.${moveDrawer.status}`, {
                  defaultValue: moveDrawer.status,
                })}
              />
            </div>
            {moveDrawer.classMismatchOverrideReason && (
              <GlassCard variant="inset" className="p-3 text-warning">
                <strong>{t('control.inventory.locMove.overriddenBadge')}:</strong>{' '}
                {moveDrawer.classMismatchOverrideReason}
              </GlassCard>
            )}
            {moveDrawer.lines.map((l) => (
              <GlassCard key={l.id} variant="inset" className="flex flex-col gap-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CodePill code={l.fromLocationCode ?? '-'} />
                    <span>→</span>
                    <CodePill code={l.toLocationCode} tone="accent" />
                  </div>
                  <AppButton
                    size="sm"
                    variant="ghost"
                    onClick={() => setLedgerLotId(l.lotId)}
                    data-testid="open-lot-ledger-btn"
                  >
                    {t('control.mer.openLedger')}
                  </AppButton>
                </div>
                <span className="font-semibold tabular-nums">
                  {t('control.inventory.locMove.qty')}: {qty(l.qty)}
                </span>
              </GlassCard>
            ))}
          </div>
        )}
      </AppDrawer>

      {/* Stock Count Create Modal */}
      <AppModal
        open={scCreateOpen}
        onClose={() => setScCreateOpen(false)}
        title={t('control.inventory.stockCount.modalTitle')}
        testId="stockcount-create-modal"
      >
        <form
          onSubmit={(e) => void handleCreateStockCount(e)}
          noValidate
          className="flex flex-col gap-3"
        >
          {scError && <p className="text-xs text-danger">{scError}</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label={t('control.inventory.stockCount.docNo')} htmlFor="sc-no-input">
              <TextInput
                id="sc-no-input"
                value={scNo}
                onChange={(e) => setScNo(e.target.value)}
                normalize="code"
              />
            </FormField>
            <FormField label={t('control.inventory.stockCount.warehouse')} htmlFor="sc-wh-input">
              <TextInput
                id="sc-wh-input"
                value={scWarehouse}
                onChange={(e) => setScWarehouse(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <FormField label={t('control.inventory.stockCount.titleField')} htmlFor="sc-title-input">
            <TextInput
              id="sc-title-input"
              value={scTitle}
              onChange={(e) => setScTitle(e.target.value)}
            />
          </FormField>
          <FormField label={t('control.inventory.stockCount.lot')} htmlFor="sc-lot-select" required>
            <select
              id="sc-lot-select"
              className={SELECT_CLS}
              value={scLotId}
              onChange={(e) => setScLotId(e.target.value)}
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField label={t('control.inventory.locMove.ownerBucket')} htmlFor="sc-owner-select">
              <select
                id="sc-owner-select"
                className={SELECT_CLS}
                value={scOwner}
                onChange={(e) => setScOwner(e.target.value as 'org' | 'contractor')}
              >
                <option value="org">{t('ops.ownerBuckets.org')}</option>
                <option value="contractor">{t('ops.ownerBuckets.contractor')}</option>
              </select>
            </FormField>
            <FormField
              label={t('control.inventory.locMove.qualityBucket')}
              htmlFor="sc-qual-select"
            >
              <select
                id="sc-qual-select"
                className={SELECT_CLS}
                value={scQuality}
                onChange={(e) => setScQuality(e.target.value as 'unopened' | 'good' | 'quarantine')}
              >
                <option value="good">{t('ops.qualityBuckets.good')}</option>
                <option value="unopened">{t('ops.qualityBuckets.unopened')}</option>
                <option value="quarantine">{t('ops.qualityBuckets.quarantine')}</option>
              </select>
            </FormField>
            <FormField
              label={t('control.inventory.stockCount.countedQty')}
              htmlFor="sc-counted-input"
              required
            >
              <TextInput
                id="sc-counted-input"
                value={scCountedQty}
                onChange={(e) => setScCountedQty(e.target.value)}
                normalize="code"
              />
            </FormField>
          </div>
          <div className="surface-inset flex items-center justify-between rounded-xl px-3 py-2 text-xs">
            <span>
              {t('control.inventory.stockCount.bookQty')}:{' '}
              <strong className="tabular-nums">{qty(scBookQty)}</strong>
            </span>
            <span>
              {t('control.inventory.stockCount.diffQty')}:{' '}
              <strong className="tabular-nums">
                <bdi dir="ltr">
                  {dec(scLiveDiff).isPositive() ? `+${qty(scLiveDiff)}` : qty(scLiveDiff)}
                </bdi>
              </strong>
            </span>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <AppButton variant="secondary" type="button" onClick={() => setScCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="primary" type="submit" disabled={scSaving}>
              {t('common.save')}
            </AppButton>
          </div>
        </form>
      </AppModal>

      {/* Stock Count Detail Drawer */}
      <AppDrawer
        open={scDrawer !== null}
        onClose={() => setScDrawer(null)}
        title={t('control.inventory.stockCount.drawerTitle')}
        subtitle={scDrawer?.countNo}
        testId="stockcount-detail-drawer"
        footer={
          <div className="flex w-full flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              {canApproveCount && scDrawer?.status === 'submitted' && (
                <AppButton
                  size="sm"
                  variant="primary"
                  disabled={scSaving}
                  onClick={() => void handleApproveCount(scDrawer.id)}
                  data-testid="stockcount-approve-btn"
                >
                  {t('control.inventory.stockCount.approveBtn')}
                </AppButton>
              )}
              {canReverse && scDrawer?.status === 'approved' && (
                <AppButton
                  size="sm"
                  variant="danger"
                  disabled={scSaving}
                  onClick={() => void handleReverseCount(scDrawer.id)}
                  data-testid="stockcount-reverse-btn"
                >
                  {t('control.mer.reverseBtn')}
                </AppButton>
              )}
            </div>
            <AppButton variant="secondary" size="sm" onClick={() => setScDrawer(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {scDrawer && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <CodePill code={scDrawer.countNo} tone="accent" />
              <StatusBadge
                tone={controlStatusTone(scDrawer.status)}
                label={t(`control.statuses.${scDrawer.status}`, {
                  defaultValue: scDrawer.status,
                })}
              />
            </div>
            {scError && <p className="text-danger">{scError}</p>}
            {scDrawer.lines.map((l) => (
              <GlassCard key={l.id} variant="inset" className="flex flex-col gap-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {lotById.get(l.lotId)?.packing_list_no ?? l.lotId}
                  </span>
                  <AppButton
                    size="sm"
                    variant="ghost"
                    onClick={() => setLedgerLotId(l.lotId)}
                    data-testid="open-lot-ledger-btn"
                  >
                    {t('control.mer.openLedger')}
                  </AppButton>
                </div>
                <div className="grid grid-cols-3 gap-2 tabular-nums">
                  <span>
                    {t('control.inventory.stockCount.bookQty')}: <strong>{qty(l.bookQty)}</strong>
                  </span>
                  <span>
                    {t('control.inventory.stockCount.countedQty')}:{' '}
                    <strong>{qty(l.countedQty)}</strong>
                  </span>
                  <span>
                    {t('control.inventory.stockCount.diffQty')}:{' '}
                    <strong
                      className={dec(l.diffQty).isNegative() ? 'text-danger' : 'text-success'}
                    >
                      <bdi dir="ltr">
                        {dec(l.diffQty).isPositive() ? `+${qty(l.diffQty)}` : qty(l.diffQty)}
                      </bdi>
                    </strong>
                  </span>
                </div>
              </GlassCard>
            ))}
            {scDrawer.status === 'submitted' && !canApproveCount && (
              <GlassCard variant="inset" className="p-3 text-muted">
                {t('control.inventory.stockCount.approveRoleNotice')}
              </GlassCard>
            )}
            {scDrawer.status === 'submitted' && canApproveCount && (
              <GlassCard variant="inset" className="flex flex-col gap-2 p-3">
                <FormField
                  label={t('control.inventory.stockCount.rejectReason')}
                  htmlFor="sc-reject-reason"
                >
                  <TextInput
                    id="sc-reject-reason"
                    value={scRejectReason}
                    onChange={(e) => setScRejectReason(e.target.value)}
                  />
                </FormField>
                <AppButton
                  size="sm"
                  variant="danger"
                  disabled={scSaving}
                  onClick={() => void handleRejectCount(scDrawer.id)}
                  data-testid="stockcount-reject-btn"
                >
                  {t('control.inventory.stockCount.rejectBtn')}
                </AppButton>
              </GlassCard>
            )}
          </div>
        )}
      </AppDrawer>

      <LotLedgerDrawer lotId={ledgerLotId} onClose={() => setLedgerLotId(null)} />
    </div>
  );
}
