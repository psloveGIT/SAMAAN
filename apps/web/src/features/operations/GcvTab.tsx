import { compareDec, tehranToday } from '@samaan/shared';
import { CheckCircle2, Eye, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppButton,
  AppDrawer,
  AppFilterPills,
  AppModal,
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
import type { OpsBmrLineDto, OpsGcvDetailDto, OpsGcvDto } from '../../lib/apiTypes';
import { localizeDemoText } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { formatOpsError, opsStatusTone } from './opsHelpers';

export interface GcvTabProps {
  lotLines: readonly OpsBmrLineDto[];
  createSignal: number;
  canDraft: boolean;
  canPost: boolean;
  canReverse: boolean;
  onChanged: () => void;
  onToast: (msg: string) => void;
  onOpenLotLedger: (lotId: string) => void;
}

export function GcvTab({
  lotLines,
  createSignal,
  canDraft,
  canPost,
  canReverse,
  onChanged,
  onToast,
  onOpenLotLedger,
}: GcvTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const lang = prefs.language;
  const { qty, date, num } = useFormat();

  const [gcvs, setGcvs] = useState<OpsGcvDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'posted' | 'cancelled'>('all');
  const [selected, setSelected] = useState<OpsGcvDetailDto | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<OpsGcvDetailDto | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create form
  const [gcvNo, setGcvNo] = useState('');
  const [gcvDate, setGcvDate] = useState(() => tehranToday());
  const [contractorName, setContractorName] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [qualityBucket, setQualityBucket] = useState<'good' | 'unopened'>('good');
  const [selectedLotId, setSelectedLotId] = useState('');
  const [transferQty, setTransferQty] = useState('');

  const loadList = useCallback(async () => {
    try {
      const res = await samaanApi.opsListGcvs();
      setGcvs(res.items);
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    }
  }, [qty, t]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (createSignal > 0 && canDraft) {
      setCreateOpen(true);
    }
  }, [canDraft, createSignal]);

  useEffect(() => {
    if (!createOpen) return;
    samaanApi
      .opsGetNextNumber('gcv')
      .then((res) => setGcvNo(res.next_no))
      .catch(() => {});
  }, [createOpen]);

  const selectableLots = useMemo(() => {
    return lotLines.filter((l) =>
      qualityBucket === 'good' ? compareDec(l.org_good, 0) > 0 : compareDec(l.org_unopened, 0) > 0,
    );
  }, [lotLines, qualityBucket]);

  useEffect(() => {
    if (selectableLots.length > 0 && !selectableLots.some((l) => l.lot_id === selectedLotId)) {
      setSelectedLotId(selectableLots[0]?.lot_id ?? '');
    } else if (selectableLots.length === 0) {
      setSelectedLotId('');
    }
  }, [selectableLots, selectedLotId]);

  const filteredGcvs = useMemo(
    () => (statusFilter === 'all' ? gcvs : gcvs.filter((g) => g.status === statusFilter)),
    [gcvs, statusFilter],
  );

  const openDetail = useCallback(
    async (id: string) => {
      try {
        const detail = await samaanApi.opsGetGcv(id);
        setSelected(detail);
      } catch (err) {
        setErrorMsg(formatOpsError(err, t, qty));
      }
    },
    [qty, t],
  );

  const handleCreate = async () => {
    if (!selectedLotId || !contractorName.trim() || !transferQty.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await samaanApi.opsCreateGcv({
        gcv_no: gcvNo.trim() || undefined,
        gcv_date: gcvDate,
        contractor_name: contractorName.trim(),
        receiver_name: receiverName.trim() || null,
        lines: [{ lot_id: selectedLotId, qty: transferQty.trim(), quality_bucket: qualityBucket }],
      });
      setCreateOpen(false);
      setTransferQty('');
      await loadList();
      setSelected(created);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handlePost = async (id: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsPostGcv(id);
      onToast(t('ops.gcv.postedToast'));
      await loadList();
      await openDetail(id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleReverse = async () => {
    if (!reverseTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsReverseGcv(reverseTarget.id, reverseReason.trim() || undefined);
      onToast(t('ops.gcv.reversedToast'));
      setReverseTarget(null);
      setReverseReason('');
      await loadList();
      await openDetail(reverseTarget.id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const columns: readonly DataTableColumn<OpsGcvDto>[] = useMemo(
    () => [
      {
        key: 'gcvNo',
        header: t('ops.gcv.gcvNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.gcvNo} tone="accent" />,
      },
      {
        key: 'date',
        header: t('ops.gcv.gcvDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.gcvDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'contractor',
        header: t('ops.gcv.contractor'),
        widthPx: 220,
        cell: (row) => (
          <span className="truncate text-xs font-medium text-fg">
            {localizeDemoText(row.contractorName, lang)}
          </span>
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
        widthPx: 120,
        cell: (row) => (
          <AppButton
            size="xs"
            variant="secondary"
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => void openDetail(row.id)}
          >
            {t('common.open')}
          </AppButton>
        ),
      },
    ],
    [date, lang, openDetail, t],
  );

  return (
    <div className="flex flex-col gap-3" data-testid="ops-gcv-tab">
      {errorMsg ? (
        <GlassCard variant="inset" className="p-3 text-xs font-medium text-danger" role="alert">
          {errorMsg}
        </GlassCard>
      ) : null}

      <AppFilterPills
        value={statusFilter}
        onChange={setStatusFilter}
        items={[
          { key: 'all', label: t('ops.filters.all'), badge: num(gcvs.length) },
          { key: 'draft', label: t('ops.statuses.draft') },
          { key: 'posted', label: t('ops.statuses.posted') },
          { key: 'cancelled', label: t('ops.statuses.cancelled') },
        ]}
      />

      <DataTable
        rows={filteredGcvs}
        getRowId={(r) => r.id}
        columns={columns}
        title={t('ops.gcv.tableTitle')}
        emptyMessage={t('ops.gcv.empty')}
        headerActions={
          canDraft ? (
            <AppButton
              variant="primary"
              size="sm"
              data-testid="new-gcv-btn"
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setCreateOpen(true)}
            >
              {t('ops.actions.newGcv')}
            </AppButton>
          ) : undefined
        }
      />

      <AppModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('ops.gcv.modalTitle')}
        size="lg"
        testId="gcv-create-modal"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="submit-gcv-create-btn"
              disabled={busy || !selectedLotId || !contractorName.trim() || !transferQty.trim()}
              onClick={() => void handleCreate()}
            >
              {t('ops.actions.saveDraft')}
            </AppButton>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label={t('ops.gcv.gcvNo')} htmlFor="gcv-no-input">
            <TextInput
              id="gcv-no-input"
              dir="ltr"
              value={gcvNo}
              onChange={(e) => setGcvNo(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.gcv.gcvDate')} htmlFor="gcv-date-input">
            <JalaliDatePicker value={gcvDate} onChange={setGcvDate} />
          </FormField>
          <FormField label={t('ops.gcv.contractor')} htmlFor="gcv-contractor-input" required>
            <TextInput
              id="gcv-contractor-input"
              data-testid="gcv-contractor-input"
              value={contractorName}
              onChange={(e) => setContractorName(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.gcv.receiver')} htmlFor="gcv-receiver-input">
            <TextInput
              id="gcv-receiver-input"
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
            />
          </FormField>
          <FormField
            label={t('ops.gcv.qualityMode')}
            htmlFor="gcv-quality-select"
            className="sm:col-span-2"
          >
            <select
              id="gcv-quality-select"
              value={qualityBucket}
              onChange={(e) => setQualityBucket(e.target.value as 'good' | 'unopened')}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
            >
              <option value="good">{t('ops.gcv.qualityGood')}</option>
              <option value="unopened">{t('ops.gcv.qualityUnopened')}</option>
            </select>
          </FormField>
          <FormField
            label={t('ops.gcv.lotLabel')}
            htmlFor="gcv-lot-select"
            className="sm:col-span-2"
          >
            <select
              id="gcv-lot-select"
              data-testid="gcv-lot-select"
              value={selectedLotId}
              onChange={(e) => setSelectedLotId(e.target.value)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
            >
              {selectableLots.map((lot) => {
                const avail = qualityBucket === 'good' ? lot.org_good : lot.org_unopened;
                return (
                  <option key={lot.lot_id} value={lot.lot_id}>
                    {lot.packing_list_no ? `${lot.packing_list_no} — ` : ''}
                    {localizeDemoText(lot.description_en, lang) || lot.lot_id} (
                    {t('ops.gcv.availableOrg')}: {qty(avail)})
                  </option>
                );
              })}
            </select>
          </FormField>
          <FormField label={t('ops.gcv.qty')} htmlFor="gcv-qty-input" required>
            <TextInput
              id="gcv-qty-input"
              dir="ltr"
              data-testid="gcv-qty-input"
              value={transferQty}
              onChange={(e) => setTransferQty(e.target.value)}
            />
          </FormField>
        </div>
      </AppModal>

      <AppDrawer
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={t('ops.gcv.drawerTitle')}
        subtitle={selected?.gcvNo}
        testId="gcv-detail-drawer"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {selected?.status === 'draft' && canPost ? (
              <AppButton
                variant="primary"
                data-testid="gcv-post-btn"
                disabled={busy}
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void handlePost(selected.id)}
              >
                {busy ? t('ops.actions.posting') : t('ops.actions.post')}
              </AppButton>
            ) : null}
            {selected?.status === 'posted' && canReverse ? (
              <AppButton
                variant="danger"
                icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setReverseTarget(selected)}
              >
                {t('ops.actions.reverse')}
              </AppButton>
            ) : null}
            <AppButton variant="secondary" onClick={() => setSelected(null)}>
              {t('common.close')}
            </AppButton>
          </div>
        }
      >
        {selected ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <CodePill code={selected.gcvNo} tone="accent" />
              <StatusBadge
                tone={opsStatusTone(selected.status)}
                label={t(`ops.statuses.${selected.status}`)}
              />
            </div>
            <GlassCard variant="inset" className="p-3 text-xs">
              <p className="font-bold text-fg">{localizeDemoText(selected.contractorName, lang)}</p>
              <p className="mt-1 text-muted">
                <bdi dir="ltr">{date(selected.gcvDate).text}</bdi>
              </p>
            </GlassCard>
            {selected.lines.map((l) => (
              <GlassCard
                key={l.id}
                variant="inset"
                className="flex items-center justify-between p-3 text-xs"
              >
                <div>
                  <p className="font-bold text-fg">
                    {qty(l.qty)} · {t(`ops.qualityBuckets.${l.qualityBucket}`)}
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
            <AppButton variant="danger" disabled={busy} onClick={() => void handleReverse()}>
              {busy ? t('ops.actions.reversing') : t('ops.actions.reverse')}
            </AppButton>
          </>
        }
      >
        <FormField label={t('ops.reverseModal.reasonLabel')} htmlFor="gcv-reverse-reason">
          <TextInput
            id="gcv-reverse-reason"
            value={reverseReason}
            placeholder={t('ops.reverseModal.reasonPlaceholder')}
            onChange={(e) => setReverseReason(e.target.value)}
          />
        </FormField>
      </AppModal>
    </div>
  );
}
