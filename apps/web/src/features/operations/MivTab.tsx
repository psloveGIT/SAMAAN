import { compareDec, dec, QTY_SCALE, roundTo, sub, tehranToday } from '@samaan/shared';
import { AlertTriangle, CheckCircle2, Eye, Plus, RotateCcw } from 'lucide-react';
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
import type { OpsBmrLineDto, OpsMivDetailDto, OpsMivDto } from '../../lib/apiTypes';
import { localizeDemoText } from '../../lib/demoLocalization';
import { useFormat } from '../../lib/useFormat';
import { usePreferences } from '../../preferences/PreferencesProvider';
import { formatOpsError, formatQtyInputValue, opsStatusTone } from './opsHelpers';

export interface MivTabProps {
  lotLines: readonly OpsBmrLineDto[];
  createSignal: number;
  canDraft: boolean;
  canPost: boolean;
  canReverse: boolean;
  canApproveSpare: boolean;
  onChanged: () => void;
  onToast: (msg: string) => void;
  onOpenLotLedger: (lotId: string) => void;
}

export function MivTab({
  lotLines,
  createSignal,
  canDraft,
  canPost,
  canReverse,
  canApproveSpare,
  onChanged,
  onToast,
  onOpenLotLedger,
}: MivTabProps) {
  const { t } = useTranslation();
  const { prefs } = usePreferences();
  const lang = prefs.language;
  const { qty, date, num, frac } = useFormat();

  const [mivs, setMivs] = useState<OpsMivDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'draft' | 'approved' | 'partially_issued' | 'fully_issued' | 'cancelled'
  >('all');
  const [selected, setSelected] = useState<OpsMivDetailDto | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<OpsMivDetailDto | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create form
  const [mivNo, setMivNo] = useState('');
  const [requestDate, setRequestDate] = useState(() => tehranToday());
  const [requesterName, setRequesterName] = useState('');
  const [contractorName, setContractorName] = useState('');
  const [unitCode, setUnitCode] = useState('GT1');
  const [issuanceMode, setIssuanceMode] = useState<'full' | 'partial'>('partial');
  const [sourceOwner, setSourceOwner] = useState<'org' | 'contractor'>('contractor');
  const [selectedLotId, setSelectedLotId] = useState('');
  const [requestedQty, setRequestedQty] = useState('');
  const [issueImmediately, setIssueImmediately] = useState(false);
  const [createSpareReason, setCreateSpareReason] = useState('');

  // Issue stage form inside drawer
  const [issueDate, setIssueDate] = useState(() => tehranToday());
  const [receiverName, setReceiverName] = useState('');
  const [issueQtys, setIssueQtys] = useState<Record<string, string>>({});
  const [issueSpareReason, setIssueSpareReason] = useState('');

  const loadList = useCallback(async () => {
    try {
      const res = await samaanApi.opsListMivs();
      setMivs(res.items);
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
      .opsGetNextNumber('miv')
      .then((res) => setMivNo(res.next_no))
      .catch(() => {});
  }, [createOpen]);

  const lotById = useMemo(() => {
    const map = new Map<string, OpsBmrLineDto>();
    for (const l of lotLines) map.set(l.lot_id, l);
    return map;
  }, [lotLines]);

  const selectableLots = useMemo(() => {
    return lotLines.filter((l) =>
      sourceOwner === 'org' ? compareDec(l.org_good, 0) > 0 : compareDec(l.contractor_good, 0) > 0,
    );
  }, [lotLines, sourceOwner]);

  useEffect(() => {
    if (selectableLots.length > 0 && !selectableLots.some((l) => l.lot_id === selectedLotId)) {
      setSelectedLotId(selectableLots[0]?.lot_id ?? '');
    } else if (selectableLots.length === 0) {
      setSelectedLotId('');
    }
  }, [selectableLots, selectedLotId]);

  const selectedCreateLot = useMemo(
    () => selectableLots.find((l) => l.lot_id === selectedLotId) ?? null,
    [selectableLots, selectedLotId],
  );

  const drawerHasSpare = useMemo(() => {
    if (!selected) return false;
    return selected.lines.some((l) => lotById.get(l.lotId)?.is_spare_part === true);
  }, [lotById, selected]);

  const filteredMivs = useMemo(
    () => (statusFilter === 'all' ? mivs : mivs.filter((m) => m.status === statusFilter)),
    [mivs, statusFilter],
  );

  const openDetail = useCallback(
    async (id: string) => {
      setErrorMsg(null);
      try {
        const detail = await samaanApi.opsGetMiv(id);
        setSelected(detail);
        const map: Record<string, string> = {};
        for (const l of detail.lines) {
          const rem = roundTo(sub(l.requestedQty, l.issuedQty), QTY_SCALE);
          map[l.id] = compareDec(rem, 0) > 0 ? formatQtyInputValue(rem) : '';
        }
        setIssueQtys(map);
        setReceiverName(detail.contractorName ?? detail.requesterName ?? '');
        setIssueSpareReason('');
      } catch (err) {
        setErrorMsg(formatOpsError(err, t, qty));
      }
    },
    [qty, t],
  );

  const handleCreate = async () => {
    if (!selectedLotId || !requesterName.trim() || !requestedQty.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await samaanApi.opsCreateMiv({
        miv_no: mivNo.trim() || undefined,
        request_date: requestDate,
        requester_name: requesterName.trim(),
        contractor_name: contractorName.trim() || null,
        unit_code: unitCode.trim() || null,
        issuance_mode: issuanceMode,
        status: 'approved',
        issue_immediately: issueImmediately,
        receiver_name: issueImmediately ? contractorName.trim() || requesterName.trim() : null,
        spare_override_reason: createSpareReason.trim() || null,
        allow_quarantine_override: false,
        lines: [
          {
            lot_id: selectedLotId,
            requested_qty: requestedQty.trim(),
            source_owner_bucket: sourceOwner,
            source_quality_bucket: 'good',
          },
        ],
      });
      setCreateOpen(false);
      setRequestedQty('');
      setCreateSpareReason('');
      onToast(t('ops.miv.createdToast', { mivNo: created.mivNo }));
      await loadList();
      await openDetail(created.id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitIssue = async () => {
    if (!selected) return;
    const linesToIssue = selected.lines
      .map((l) => ({ miv_request_line_id: l.id, issued_qty: (issueQtys[l.id] ?? '').trim() }))
      .filter((l) => l.issued_qty && compareDec(l.issued_qty, 0) > 0);
    if (linesToIssue.length === 0 || !receiverName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await samaanApi.opsCreateMivIssue(selected.id, {
        issue_date: issueDate,
        receiver_name: receiverName.trim(),
        spare_override_reason: issueSpareReason.trim() || null,
        allow_quarantine_override: false,
        lines: linesToIssue,
      });
      onToast(t('ops.miv.issuedToast', { issueNo: res.issue.issueNo }));
      await loadList();
      await openDetail(selected.id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await samaanApi.opsCancelMiv(cancelTarget.id, cancelReason.trim() || undefined);
      onToast(t('ops.miv.cancelledToast'));
      setCancelTarget(null);
      setCancelReason('');
      await loadList();
      await openDetail(cancelTarget.id);
      onChanged();
    } catch (err) {
      setErrorMsg(formatOpsError(err, t, qty));
    } finally {
      setBusy(false);
    }
  };

  const columns: readonly DataTableColumn<OpsMivDto>[] = useMemo(
    () => [
      {
        key: 'mivNo',
        header: t('ops.miv.mivNo'),
        frozen: true,
        widthPx: 152,
        cell: (row) => <CodePill code={row.mivNo} tone="accent" />,
      },
      {
        key: 'date',
        header: t('ops.miv.requestDate'),
        widthPx: 128,
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums">
            <bdi dir="ltr">{date(row.requestDate).text}</bdi>
          </span>
        ),
      },
      {
        key: 'requester',
        header: t('ops.miv.requester'),
        widthPx: 180,
        cell: (row) => (
          <span className="truncate text-xs font-medium text-fg">
            {localizeDemoText(row.requesterName, lang)}
          </span>
        ),
      },
      {
        key: 'contractor',
        header: t('ops.miv.contractor'),
        widthPx: 180,
        cell: (row) => (
          <span className="truncate text-xs text-fg">
            {localizeDemoText(row.contractorName, lang) || '—'}
          </span>
        ),
      },
      {
        key: 'mode',
        header: t('ops.miv.issuanceMode'),
        widthPx: 140,
        cell: (row) => (
          <span className="text-xs text-muted">
            {row.issuanceMode === 'full' ? t('ops.miv.modeFull') : t('ops.miv.modePartial')}
          </span>
        ),
      },
      {
        key: 'status',
        header: t('ops.overview.colStatus'),
        widthPx: 144,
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
            data-testid={`open-miv-${row.mivNo}`}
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
    <div className="flex flex-col gap-3" data-testid="ops-miv-tab">
      {errorMsg && !selected ? (
        <GlassCard variant="inset" className="p-3 text-xs font-medium text-danger" role="alert">
          {errorMsg}
        </GlassCard>
      ) : null}

      <AppFilterPills
        value={statusFilter}
        onChange={setStatusFilter}
        items={[
          { key: 'all', label: t('ops.filters.all'), badge: num(mivs.length) },
          { key: 'draft', label: t('ops.statuses.draft') },
          { key: 'approved', label: t('ops.statuses.approved') },
          { key: 'partially_issued', label: t('ops.statuses.partially_issued') },
          { key: 'fully_issued', label: t('ops.statuses.fully_issued') },
          { key: 'cancelled', label: t('ops.statuses.cancelled') },
        ]}
      />

      <DataTable
        rows={filteredMivs}
        getRowId={(r) => r.id}
        columns={columns}
        title={t('ops.miv.tableTitle')}
        emptyMessage={t('ops.miv.empty')}
        headerActions={
          canDraft ? (
            <AppButton
              variant="primary"
              size="sm"
              data-testid="new-miv-btn"
              icon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => setCreateOpen(true)}
            >
              {t('ops.actions.newMiv')}
            </AppButton>
          ) : undefined
        }
      />

      {/* Create MIV Modal */}
      <AppModal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setErrorMsg(null);
        }}
        title={t('ops.miv.modalTitle')}
        size="lg"
        testId="miv-create-modal"
        footer={
          <>
            <AppButton
              variant="secondary"
              onClick={() => {
                setCreateOpen(false);
                setErrorMsg(null);
              }}
            >
              {t('common.cancel')}
            </AppButton>
            <AppButton
              variant="primary"
              data-testid="submit-miv-create-btn"
              disabled={busy || !selectedLotId || !requesterName.trim() || !requestedQty.trim()}
              onClick={() => void handleCreate()}
            >
              {issueImmediately ? t('ops.actions.createAndPost') : t('ops.actions.saveDraft')}
            </AppButton>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {errorMsg ? (
            <GlassCard
              variant="inset"
              className="p-3 text-xs font-medium text-danger sm:col-span-2"
              role="alert"
            >
              {errorMsg}
            </GlassCard>
          ) : null}
          <FormField label={t('ops.miv.mivNo')} htmlFor="miv-no-input">
            <TextInput
              id="miv-no-input"
              dir="ltr"
              value={mivNo}
              onChange={(e) => setMivNo(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.miv.requestDate')} htmlFor="miv-date-input">
            <JalaliDatePicker value={requestDate} onChange={setRequestDate} />
          </FormField>
          <FormField label={t('ops.miv.requester')} htmlFor="miv-requester-input" required>
            <TextInput
              id="miv-requester-input"
              data-testid="miv-requester-input"
              value={requesterName}
              onChange={(e) => setRequesterName(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.miv.contractor')} htmlFor="miv-contractor-input">
            <TextInput
              id="miv-contractor-input"
              data-testid="miv-contractor-input"
              value={contractorName}
              onChange={(e) => setContractorName(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.miv.unitCode')} htmlFor="miv-unit-input">
            <TextInput
              id="miv-unit-input"
              dir="ltr"
              value={unitCode}
              onChange={(e) => setUnitCode(e.target.value)}
            />
          </FormField>
          <FormField label={t('ops.miv.issuanceMode')} htmlFor="miv-mode-select">
            <select
              id="miv-mode-select"
              value={issuanceMode}
              onChange={(e) => setIssuanceMode(e.target.value as 'full' | 'partial')}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
            >
              <option value="partial">{t('ops.miv.modePartial')}</option>
              <option value="full">{t('ops.miv.modeFull')}</option>
            </select>
          </FormField>
          <FormField
            label={t('ops.miv.sourceOwner')}
            htmlFor="miv-owner-select"
            className="sm:col-span-2"
          >
            <select
              id="miv-owner-select"
              data-testid="miv-owner-select"
              value={sourceOwner}
              onChange={(e) => setSourceOwner(e.target.value as 'org' | 'contractor')}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
            >
              <option value="contractor">{t('ops.ownerBuckets.contractor')}</option>
              <option value="org">{t('ops.ownerBuckets.org')}</option>
            </select>
          </FormField>
          <FormField
            label={t('ops.miv.lotLabel')}
            htmlFor="miv-lot-select"
            className="sm:col-span-2"
          >
            <select
              id="miv-lot-select"
              data-testid="miv-lot-select"
              value={selectedLotId}
              onChange={(e) => setSelectedLotId(e.target.value)}
              className="surface-inset min-h-[var(--control-h)] w-full rounded-xl px-3 text-sm text-fg"
            >
              {selectableLots.map((l) => {
                const avail = sourceOwner === 'org' ? l.org_good : l.contractor_good;
                return (
                  <option key={l.lot_id} value={l.lot_id}>
                    {l.packing_list_no ? `${l.packing_list_no} — ` : ''}
                    {localizeDemoText(l.description_en, lang) || l.lot_id}
                    {l.is_spare_part ? ` [${t('ops.arrival.spareBadge')}]` : ''} (
                    {t('ops.miv.availableQty')}: {qty(avail)})
                  </option>
                );
              })}
            </select>
          </FormField>
          <FormField label={t('ops.miv.requestedQty')} htmlFor="miv-qty-input" required>
            <TextInput
              id="miv-qty-input"
              dir="ltr"
              data-testid="miv-qty-input"
              value={requestedQty}
              onChange={(e) => setRequestedQty(e.target.value)}
            />
          </FormField>
          <div className="flex items-end pb-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                className="samaan-checkbox"
                checked={issueImmediately}
                onChange={(e) => setIssueImmediately(e.target.checked)}
              />
              <span>{t('ops.miv.issueImmediately')}</span>
            </label>
          </div>
          {selectedCreateLot?.is_spare_part ? (
            <GlassCard
              variant="inset"
              className="flex flex-col gap-2 border border-warning/40 p-3 text-xs sm:col-span-2"
              data-testid="miv-spare-warning"
            >
              <div className="flex items-center gap-2 font-bold text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t('ops.miv.spareNoticeTitle')}</span>
              </div>
              <p className="text-fg">
                {canApproveSpare
                  ? t('ops.miv.spareNoticeAllowed')
                  : t('ops.miv.spareNoticeBlocked')}
              </p>
              {canApproveSpare && issueImmediately ? (
                <FormField label={t('ops.miv.spareReasonLabel')} htmlFor="miv-create-spare-reason">
                  <TextInput
                    id="miv-create-spare-reason"
                    value={createSpareReason}
                    placeholder={t('ops.miv.spareReasonPlaceholder')}
                    onChange={(e) => setCreateSpareReason(e.target.value)}
                  />
                </FormField>
              ) : null}
            </GlassCard>
          ) : null}
        </div>
      </AppModal>

      {/* MIV Detail & Stage Issuance Drawer */}
      <AppDrawer
        open={selected !== null}
        onClose={() => {
          setSelected(null);
          setErrorMsg(null);
        }}
        title={t('ops.miv.drawerTitle')}
        subtitle={selected?.mivNo}
        testId="miv-detail-drawer"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {selected && selected.status !== 'cancelled' && canReverse ? (
              <AppButton
                variant="danger"
                icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
                onClick={() => setCancelTarget(selected)}
              >
                {t('ops.actions.cancelDoc')}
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
            {errorMsg ? (
              <GlassCard
                variant="inset"
                className="p-3 text-xs font-medium text-danger"
                role="alert"
              >
                {errorMsg}
              </GlassCard>
            ) : null}

            <div className="flex items-center justify-between">
              <CodePill code={selected.mivNo} tone="accent" />
              <span data-testid="miv-drawer-status">
                <StatusBadge
                  tone={opsStatusTone(selected.status)}
                  label={t(`ops.statuses.${selected.status}`)}
                />
              </span>
            </div>

            <GlassCard variant="inset" className="grid grid-cols-2 gap-2 p-3 text-xs">
              <div>
                <p className="text-muted">{t('ops.miv.requester')}</p>
                <p className="font-bold text-fg">
                  {localizeDemoText(selected.requesterName, lang)}
                </p>
              </div>
              <div>
                <p className="text-muted">{t('ops.miv.contractor')}</p>
                <p className="font-bold text-fg">
                  {localizeDemoText(selected.contractorName, lang) || '—'}
                </p>
              </div>
            </GlassCard>

            <h4 className="text-xs font-bold text-fg">{t('ops.miv.linesTitle')}</h4>
            {selected.lines.map((l) => {
              const meta = lotById.get(l.lotId);
              const rem = roundTo(sub(l.requestedQty, l.issuedQty), QTY_SCALE);
              return (
                <GlassCard key={l.id} variant="inset" className="flex flex-col gap-2 p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold text-fg">
                        {localizeDemoText(meta?.description_en, lang) || l.lotId}
                      </p>
                      <p className="mt-1 text-muted">
                        {t(`ops.ownerBuckets.${l.sourceOwnerBucket}`)} · {t('ops.miv.progressCol')}:{' '}
                        <span
                          className="font-bold text-fg"
                          data-testid={`miv-progress-${l.lineNo}`}
                        >
                          {frac(l.issuedQty, l.requestedQty)}
                        </span>
                        {' · '}
                        {t('ops.miv.remainingQty')}: {qty(rem)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {meta?.is_spare_part ? (
                        <StatusBadge tone="warning" label={t('ops.arrival.spareBadge')} />
                      ) : null}
                      <AppButton
                        size="xs"
                        variant="secondary"
                        data-testid={`miv-open-ledger-${l.lineNo}`}
                        onClick={() => onOpenLotLedger(l.lotId)}
                      >
                        {t('ops.actions.viewLedger')}
                      </AppButton>
                    </div>
                  </div>
                </GlassCard>
              );
            })}

            <h4 className="text-xs font-bold text-fg">{t('ops.miv.issuesTitle')}</h4>
            {selected.issues.length === 0 ? (
              <p className="text-xs text-muted">{t('ops.miv.noIssues')}</p>
            ) : (
              selected.issues.map((iss) => (
                <GlassCard
                  key={iss.id}
                  variant="inset"
                  className="flex items-center justify-between p-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-fg">
                      {t('ops.miv.issueStageLabel', { seq: num(iss.issueSeq) })} ·{' '}
                      <CodePill code={iss.issueNo} />
                    </p>
                    <p className="mt-1 text-muted">
                      <bdi dir="ltr">{date(iss.issueDate).text}</bdi> ·{' '}
                      {localizeDemoText(iss.receiverName, lang)}
                    </p>
                  </div>
                  <StatusBadge
                    tone={opsStatusTone(iss.status)}
                    label={t(`ops.statuses.${iss.status}`)}
                  />
                </GlassCard>
              ))
            )}

            {canPost && selected.status !== 'fully_issued' && selected.status !== 'cancelled' ? (
              <GlassCard variant="inset" className="flex flex-col gap-3 p-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-fg">{t('ops.miv.issueFormTitle')}</h4>
                  <AppButton
                    size="xs"
                    variant="secondary"
                    data-testid="miv-fill-all-btn"
                    onClick={() => {
                      const next: Record<string, string> = {};
                      for (const l of selected.lines) {
                        const rem = dec(l.requestedQty).minus(l.issuedQty);
                        next[l.id] = rem.gt(0) ? formatQtyInputValue(roundTo(rem, QTY_SCALE)) : '';
                      }
                      setIssueQtys(next);
                    }}
                  >
                    {t('ops.actions.fillAllRemaining')}
                  </AppButton>
                </div>

                {drawerHasSpare ? (
                  <GlassCard
                    variant="inset"
                    className="flex flex-col gap-2 border border-warning/40 p-2.5 text-xs"
                    data-testid="miv-drawer-spare-notice"
                  >
                    <div className="flex items-center gap-1.5 font-bold text-warning">
                      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t('ops.miv.spareNoticeTitle')}</span>
                    </div>
                    <p className="text-fg">
                      {canApproveSpare
                        ? t('ops.miv.spareNoticeAllowed')
                        : t('ops.miv.spareNoticeBlocked')}
                    </p>
                    {canApproveSpare ? (
                      <FormField
                        label={t('ops.miv.spareReasonLabel')}
                        htmlFor="miv-issue-spare-reason"
                      >
                        <TextInput
                          id="miv-issue-spare-reason"
                          data-testid="miv-spare-reason-input"
                          value={issueSpareReason}
                          placeholder={t('ops.miv.spareReasonPlaceholder')}
                          onChange={(e) => setIssueSpareReason(e.target.value)}
                        />
                      </FormField>
                    ) : null}
                  </GlassCard>
                ) : null}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <FormField label={t('ops.miv.issueDate')} htmlFor="miv-issue-date">
                    <JalaliDatePicker value={issueDate} onChange={setIssueDate} />
                  </FormField>
                  <FormField label={t('ops.miv.receiver')} htmlFor="miv-issue-receiver" required>
                    <TextInput
                      id="miv-issue-receiver"
                      data-testid="miv-issue-receiver-input"
                      value={receiverName}
                      onChange={(e) => setReceiverName(e.target.value)}
                    />
                  </FormField>
                </div>

                {selected.lines.map((l) => {
                  const rem = roundTo(sub(l.requestedQty, l.issuedQty), QTY_SCALE);
                  if (compareDec(rem, 0) <= 0) return null;
                  return (
                    <FormField
                      key={l.id}
                      label={`${t('ops.miv.remainingQty')}: ${qty(rem)}`}
                      htmlFor={`miv-issue-qty-${l.lineNo}`}
                    >
                      <TextInput
                        id={`miv-issue-qty-${l.lineNo}`}
                        dir="ltr"
                        data-testid={`miv-issue-qty-${l.lineNo}`}
                        value={issueQtys[l.id] ?? ''}
                        onChange={(e) =>
                          setIssueQtys((prev) => ({ ...prev, [l.id]: e.target.value }))
                        }
                      />
                    </FormField>
                  );
                })}

                <AppButton
                  variant="primary"
                  data-testid="submit-miv-issue-btn"
                  disabled={busy || !receiverName.trim()}
                  icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
                  onClick={() => void handleSubmitIssue()}
                >
                  {busy ? t('ops.actions.posting') : t('ops.actions.submitIssue')}
                </AppButton>
              </GlassCard>
            ) : null}
          </div>
        ) : null}
      </AppDrawer>

      <AppModal
        open={cancelTarget !== null}
        onClose={() => setCancelTarget(null)}
        title={t('ops.reverseModal.title')}
        subtitle={t('ops.reverseModal.desc')}
        size="md"
        footer={
          <>
            <AppButton variant="secondary" onClick={() => setCancelTarget(null)}>
              {t('common.cancel')}
            </AppButton>
            <AppButton variant="danger" disabled={busy} onClick={() => void handleCancel()}>
              {busy ? t('ops.actions.reversing') : t('ops.actions.cancelDoc')}
            </AppButton>
          </>
        }
      >
        <FormField label={t('ops.reverseModal.reasonLabel')} htmlFor="miv-cancel-reason">
          <TextInput
            id="miv-cancel-reason"
            value={cancelReason}
            placeholder={t('ops.reverseModal.reasonPlaceholder')}
            onChange={(e) => setCancelReason(e.target.value)}
          />
        </FormField>
      </AppModal>
    </div>
  );
}
