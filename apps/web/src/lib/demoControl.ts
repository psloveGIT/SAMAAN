import {
  add,
  CONTROL_DOC_DEFAULT_PREFIXES,
  type CommandBatch,
  type ControlDocType,
  type CreateDaorInput,
  CreateDaorInputSchema,
  type CreateLiquidityInput,
  type CreateLocationMoveInput,
  CreateLocationMoveInputSchema,
  type CreateMerInput,
  CreateMerInputSchema,
  type CreateMnfInput,
  type CreateMrInput,
  CreateMrInputSchema,
  type CreatePurchaseRequestInput,
  CreatePurchaseRequestInputSchema,
  type CreateRepInput,
  type CreateResupplyObligationInput,
  type CreateStockCountInput,
  CreateStockCountInputSchema,
  type CreateUnidentifiedInput,
  CreateUnidentifiedInputSchema,
  canViewFinancials,
  compareDec,
  computeLiquidityTotalIrr,
  computeMnfDifference,
  computeResupplyStatus,
  computeStockCountDiff,
  DEFAULT_PM_CEILING_IRR,
  dec,
  evaluateDaorInsuranceAlert,
  evaluateProcurementCeiling,
  hasPermission,
  IRR_SCALE,
  isStorageClassMismatch,
  type MapnaStorageClass,
  MapnaStorageClassSchema,
  type OwnerBucket,
  type Permission,
  QTY_SCALE,
  type QualityBucket,
  type RecordResupplyReceiptInput,
  type ResolveDaorInput,
  type ResolveMerInput,
  roundTo,
  sub,
  tehranToday,
  type UpdateDaorInsuranceInput,
  type UpdateLiquidityInput,
  type UpdateMnfStatusInput,
  type UpdateMrStatusInput,
  type UpdatePurchaseRequestStatusInput,
  type UpdateUnidentifiedInput,
  uuidv7,
} from '@samaan/shared';
import {
  ApiClientError,
  type ControlDaorDetailDto,
  type ControlDaorDto,
  type ControlLiquidityDto,
  type ControlLocationMoveDetailDto,
  type ControlLocationMoveDto,
  type ControlMerDetailDto,
  type ControlMerDto,
  type ControlMnfDetailDto,
  type ControlMnfDto,
  type ControlMrDto,
  type ControlNextNumberDto,
  type ControlPurchaseRequestDetailDto,
  type ControlPurchaseRequestDto,
  type ControlRepDetailDto,
  type ControlRepDto,
  type ControlResupplyObligationDetailDto,
  type ControlResupplyObligationDto,
  type ControlResupplyReceiptDto,
  type ControlStockCountDetailDto,
  type ControlStockCountDto,
  type ControlSummaryDto,
  type ControlUnidentifiedDto,
  type LocationDto,
  type SyncChangeLogEntryDto,
  type SyncCommandBatchResponseDto,
  type SyncCommandResultDto,
  type SyncPullResponseDto,
} from './apiTypes';
import {
  type DemoOpsContext,
  demoOpsApplyExternalMoves,
  demoOpsGetProjectSnapshot,
  demoOpsReverseExternalMoves,
  demoOpsUpdateLotMeta,
} from './demoOperations';

const DEMO_CONTROL_STORAGE_KEY = 'samaan.demo.control.v1';

export interface DemoControlContext extends DemoOpsContext {
  locations: LocationDto[];
  procurementLimits?: Record<string, unknown>;
}

interface DemoProjectControlStore {
  sequences: Record<string, number>;
  changeSeq: number;
  changeLog: SyncChangeLogEntryDto[];
  commandReceipts: Record<
    string,
    {
      changeSeq: number;
      result: Record<string, unknown>;
      error?: { code: string; message: string };
    }
  >;
  mers: ControlMerDetailDto[];
  daors: ControlDaorDetailDto[];
  mnfs: ControlMnfDetailDto[];
  unidentified: ControlUnidentifiedDto[];
  reps: ControlRepDetailDto[];
  obligations: ControlResupplyObligationDetailDto[];
  locationMoves: ControlLocationMoveDetailDto[];
  stockCounts: ControlStockCountDetailDto[];
  purchaseRequests: ControlPurchaseRequestDetailDto[];
  mrs: ControlMrDto[];
  liquidity: ControlLiquidityDto[];
}

type DemoControlDb = Record<string, DemoProjectControlStore>;

const COMMAND_REQUIRED_PERMISSION: Partial<Record<string, Permission>> = {
  'mer.create': 'document.draft',
  'daor.create': 'document.draft',
  'unidentified.create': 'field_draft.create',
  'location_move.create': 'field_draft.create',
  'stock_count.create': 'field_draft.create',
  'purchase_request.create': 'purchase_request.create',
  'mr.create': 'purchase_request.create',
};

function addDaysIso(baseIso: string, deltaDays: number): string {
  const ms = Date.parse(`${baseIso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return baseIso;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function loadControlDb(): DemoControlDb {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DEMO_CONTROL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as DemoControlDb;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveControlDb(db: DemoControlDb): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEMO_CONTROL_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore storage quota errors in demo mode
  }
}

function emptyControlStore(): DemoProjectControlStore {
  return {
    sequences: {},
    changeSeq: 0,
    changeLog: [],
    commandReceipts: {},
    mers: [],
    daors: [],
    mnfs: [],
    unidentified: [],
    reps: [],
    obligations: [],
    locationMoves: [],
    stockCounts: [],
    purchaseRequests: [],
    mrs: [],
    liquidity: [],
  };
}

function pushChange(
  store: DemoProjectControlStore,
  entity: string,
  id: string,
  data: Record<string, unknown>,
  op = 'upsert',
): number {
  store.changeSeq += 1;
  store.changeLog.push({
    change_seq: store.changeSeq,
    entity,
    id,
    op,
    data,
  });
  return store.changeSeq;
}

function resolvePrefix(
  docType: ControlDocType,
  projectCode: string,
  customPrefix?: string,
): string {
  const trimmed = customPrefix?.trim();
  if (trimmed) {
    return (
      trimmed.replace(/[^A-Za-z0-9_-]/g, '').toUpperCase() || CONTROL_DOC_DEFAULT_PREFIXES[docType]
    );
  }
  const cleanProj = projectCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return cleanProj
    ? `${CONTROL_DOC_DEFAULT_PREFIXES[docType]}-${cleanProj}`
    : CONTROL_DOC_DEFAULT_PREFIXES[docType];
}

function peekNext(
  store: DemoProjectControlStore,
  projectCode: string,
  docType: ControlDocType,
  customPrefix?: string,
): ControlNextNumberDto {
  const prefix = resolvePrefix(docType, projectCode, customPrefix);
  const key = `${docType}|${prefix}`;
  const seq = (store.sequences[key] ?? 0) + 1;
  return {
    doc_type: docType,
    prefix,
    next_no: `${prefix}-${String(seq).padStart(4, '0')}`,
  };
}

function allocateNext(
  store: DemoProjectControlStore,
  projectCode: string,
  docType: ControlDocType,
  customPrefix?: string,
): string {
  const prefix = resolvePrefix(docType, projectCode, customPrefix);
  const key = `${docType}|${prefix}`;
  const seq = (store.sequences[key] ?? 0) + 1;
  store.sequences[key] = seq;
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

function createSeededNekaControlStore(ctx: DemoControlContext): DemoProjectControlStore {
  const store = emptyControlStore();
  const code = ctx.projectCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'NK';
  const today = tehranToday();
  const nowIso = new Date().toISOString();
  const date12Ago = addDaysIso(today, -12);
  const date5Ago = addDaysIso(today, -5);
  const date3Ago = addDaysIso(today, -3);
  const date2Ago = addDaysIso(today, -2);
  const datePlus10 = addDaysIso(today, 10);

  const opsSnap = demoOpsGetProjectSnapshot(ctx);
  const cableLot =
    opsSnap.lots.find((l) => l.packingListNo === 'SYN-PL-302') ?? opsSnap.lots[0] ?? null;
  const spareLot =
    opsSnap.lots.find((l) => l.packingListNo === 'SYN-PL-305') ??
    opsSnap.lots.find((l) => l.isSparePart) ??
    cableLot;
  const gasketLot = opsSnap.lots.find((l) => l.packingListNo === 'SYN-PL-308') ?? cableLot;
  const opi1 = opsSnap.opis[0] ?? null;

  const cableOrgGood = cableLot
    ? (opsSnap.balancesByLotId[cableLot.id]?.good_org ?? '2.000')
    : '2.000';

  const merId = uuidv7();
  const daorId = uuidv7();
  const mnfId = uuidv7();
  const unidId = uuidv7();
  const repId = uuidv7();
  const obId = uuidv7();
  const lmvId = uuidv7();
  const scId = uuidv7();
  const prId = uuidv7();
  const mrId = uuidv7();
  const liq1Id = uuidv7();
  const liq2Id = uuidv7();

  store.sequences = {
    [`mer|MER-${code}`]: 1,
    [`daor|DAOR-${code}`]: 1,
    [`mnf|MNF-${code}`]: 1,
    [`unidentified|UNID-${code}`]: 1,
    [`rep|REP-${code}`]: 1,
    [`location_move|LMV-${code}`]: 1,
    [`stock_count|SC-${code}`]: 1,
    [`purchase_request|PR-${code}`]: 1,
    [`mr|MR-${code}`]: 1,
  };

  if (cableLot) {
    store.mers.push({
      id: merId,
      projectId: ctx.projectId,
      merNo: `MER-${code}-0001`,
      merDate: date5Ago,
      opiRecordId: opi1?.id ?? null,
      supplierName: 'Synthetic Cable Works',
      contractorName: 'Synthetic Erection Contractor',
      status: 'open',
      remarks: 'Outer jacket abrasion noted on 2m section during OPI',
      reversalReason: null,
      createdAt: `${date5Ago}T10:30:00Z`,
      updatedAt: `${date5Ago}T10:30:00Z`,
      lines: [
        {
          id: uuidv7(),
          merReportId: merId,
          lineNo: 1,
          lotId: cableLot.id,
          opiLineId: opi1?.lines[0]?.id ?? null,
          ownerBucket: 'org',
          discrepancyType: 'damage',
          packingListQty: '10.000',
          receivedQty: '10.000',
          discrepantQty: '2.000',
          resolvedQty: '0.000',
          disposition: 'pending',
          notes: 'Quarantined during OPI pending disposition',
        },
      ],
    });

    // Note: quarantinedQty stays 0.000 in initial seed so Phase 3 E2E balance assertions remain intact.
    store.daors.push({
      id: daorId,
      projectId: ctx.projectId,
      daorNo: `DAOR-${code}-0001`,
      kind: 'damage_after_opi',
      discoveredOn: date12Ago,
      unitCode: 'GAS1',
      partyName: 'Synthetic Cable Works',
      damageCategory: 'Handling Impact',
      remedialAction: 'Notify insurer within 15-day statutory window',
      actionBy: 'Warehouse QA',
      insuranceClaimed: false,
      insuranceNotifiedAt: null,
      insuranceRefNo: null,
      status: 'open',
      remarks: 'Synthetic case approaching 15-day insurance notification deadline',
      reversalReason: null,
      createdAt: `${date12Ago}T09:00:00Z`,
      updatedAt: `${date12Ago}T09:00:00Z`,
      lines: [
        {
          id: uuidv7(),
          daorReportId: daorId,
          lineNo: 1,
          lotId: cableLot.id,
          ownerBucket: 'org',
          affectedQty: '1.000',
          quarantinedQty: '0.000',
          resolvedQty: '0.000',
          damageCategory: 'Drum Flange Dent',
          disposition: 'pending',
          notes: 'Detected during yard visual check',
        },
      ],
    });

    store.reps.push({
      id: repId,
      projectId: ctx.projectId,
      repNo: `REP-${code}-0001`,
      repDate: date3Ago,
      urgency: 'normal',
      reason: 'Replacement commitment for damaged armored cable meters',
      resupplyByParty: 'Synthetic Cable Works',
      resupplyDueDate: datePlus10,
      costBearer: 'supplier',
      status: 'posted',
      postedAt: `${date3Ago}T11:00:00Z`,
      reversalReason: null,
      remarks: 'Linked to open re-supply obligation',
      createdAt: `${date3Ago}T10:45:00Z`,
      updatedAt: `${date3Ago}T11:00:00Z`,
      lines: [
        {
          id: uuidv7(),
          repVoucherId: repId,
          lineNo: 1,
          direction: 'out',
          lotId: cableLot.id,
          qty: '4.000',
          ownerBucket: 'org',
          qualityBucket: 'good',
          notes: 'Replacement commitment issued',
        },
      ],
    });

    store.obligations.push({
      id: obId,
      projectId: ctx.projectId,
      sourceType: 'rep',
      sourceDocId: repId,
      sourceDocNo: `REP-${code}-0001`,
      lotId: cableLot.id,
      description: 'Armored Control Cable 4x2.5 (Synthetic Replacement)',
      obligatedPartyName: 'Synthetic Cable Works',
      qtyOwed: '4.000',
      qtyReceivedBack: '0.000',
      uom: 'M',
      dueDate: datePlus10,
      status: 'open',
      remarks: 'Partial deliveries allowed directly into ledger',
      createdAt: `${date3Ago}T11:00:00Z`,
      updatedAt: `${date3Ago}T11:00:00Z`,
      receipts: [],
    });

    store.stockCounts.push({
      id: scId,
      projectId: ctx.projectId,
      countNo: `SC-${code}-0001`,
      countDate: date2Ago,
      warehouseCode: 'W1',
      title: 'Cycle Count — Rack A Cable Bay (Synthetic)',
      status: 'submitted',
      approvedAt: null,
      approvalNotes: null,
      rejectedReason: null,
      reversalReason: null,
      remarks: 'Ready for supervisor/owner approval to post adjustment',
      createdAt: `${date2Ago}T14:00:00Z`,
      updatedAt: `${date2Ago}T14:00:00Z`,
      lines: [
        {
          id: uuidv7(),
          stockCountId: scId,
          lineNo: 1,
          lotId: cableLot.id,
          ownerBucket: 'org',
          qualityBucket: 'good',
          bookQty: cableOrgGood,
          countedQty: roundTo(add(cableOrgGood, '1'), QTY_SCALE),
          diffQty: '1.000',
          notes: '1m excess verified on drum end measurement',
        },
      ],
    });
  }

  store.mnfs.push({
    id: mnfId,
    projectId: ctx.projectId,
    mnfNo: `MNF-${code}-0001`,
    reportDate: date5Ago,
    ncrNo: 'NCR-SYN-104',
    unitCode: 'GAS1',
    reason: 'Isometric drawing quantity exceeds packing allocation',
    costBearer: 'supplier',
    status: 'open',
    remarks: 'Form FQP02/04-03 synthetic entry',
    createdAt: `${date5Ago}T12:00:00Z`,
    updatedAt: `${date5Ago}T12:00:00Z`,
    lines: [
      {
        id: uuidv7(),
        mnfReportId: mnfId,
        lineNo: 1,
        lotId: gasketLot?.id ?? null,
        drawingNo: 'ISO-GAS1-LBA-102',
        tagKks: '10LBA10BR012',
        description: 'Stainless Flange Bolt Set M20x90',
        uom: 'SET',
        drawingQty: '20.000',
        rasQty: '16.000',
        diffQty: computeMnfDifference('20', '16'),
        notes: '4 sets short vs isometric drawing',
      },
    ],
  });

  store.unidentified.push({
    id: unidId,
    projectId: ctx.projectId,
    recordNo: `UNID-${code}-0001`,
    foundDate: date3Ago,
    locationCode: 'YD1-N1',
    description: 'Unlabeled Steel Mounting Bracket Crate (FQP02/03-03)',
    suspectedParty: 'Synthetic Piping Vendor',
    qtyText: '1 wooden crate / approx 6 pcs',
    identifiedLotId: null,
    dispositionNotes: null,
    status: 'open',
    remarks: 'Awaiting packing list verification',
    createdAt: `${date3Ago}T15:00:00Z`,
    updatedAt: `${date3Ago}T15:00:00Z`,
  });

  if (spareLot) {
    store.locationMoves.push({
      id: lmvId,
      projectId: ctx.projectId,
      moveNo: `LMV-${code}-0001`,
      moveDate: date3Ago,
      reason: 'Routine climate room bay reorganization',
      classMismatchOverrideReason: null,
      classMismatchOverrideBy: null,
      status: 'posted',
      postedAt: `${date3Ago}T16:00:00Z`,
      reversalReason: null,
      remarks: 'Class D to Class D verified move',
      createdAt: `${date3Ago}T15:40:00Z`,
      updatedAt: `${date3Ago}T16:00:00Z`,
      lines: [
        {
          id: uuidv7(),
          locationMoveId: lmvId,
          lineNo: 1,
          lotId: spareLot.id,
          qty: '1.000',
          ownerBucket: 'org',
          qualityBucket: 'good',
          fromLocationCode: 'CR-01',
          toLocationCode: 'CR-01',
          fromStorageClass: 'D',
          toStorageClass: 'D',
          notes: 'Internal shelf realignment',
        },
      ],
    });
  }

  const prLines = [
    {
      id: uuidv7(),
      purchaseRequestId: prId,
      lineNo: 1,
      materialCode: 'MAT-CON-501',
      description: 'Epoxy Preservation Coating Kit (Synthetic)',
      technicalSpecs: 'Two-component 20L drum',
      qty: '10.000',
      uom: 'SET',
      estimatedBudgetIrr: '380000000',
      usage: 'Gas Turbine Structural Preservation',
      deliveredQty: '0.000',
      qcHseConfirmed: true,
    },
    {
      id: uuidv7(),
      purchaseRequestId: prId,
      lineNo: 2,
      materialCode: 'MAT-CON-502',
      description: 'Silica Gel Desiccant Packs (Synthetic)',
      technicalSpecs: '500g moisture-proof bag',
      qty: '200.000',
      uom: 'PCS',
      estimatedBudgetIrr: '260000000',
      usage: 'Climate Room Cabinet Protection',
      deliveredQty: '0.000',
      qcHseConfirmed: true,
    },
  ];
  const ceilingEval = evaluateProcurementCeiling(
    prLines.map((l) => ({ estimated_budget_irr: l.estimatedBudgetIrr ?? '0' })),
    DEFAULT_PM_CEILING_IRR,
  );
  store.purchaseRequests.push({
    id: prId,
    projectId: ctx.projectId,
    requestNo: `PR-${code}-0001`,
    requestDate: date2Ago,
    strategyCode: 'STR-NK-1405',
    hasAttachment: true,
    urgency: 'urgent',
    unitCode: 'GAS1',
    island: 'GT-Island',
    systemName: 'Preservation',
    basisOfSupply: 'a',
    basisPartyName: 'MAPNA MD1 Site Supply',
    basisArticleNo: 'Art. 14',
    basisContractSection: 'special_conditions',
    basisContractNo: 'CNT-SYN-405',
    basisResponsibility: 'md1',
    basisOtherText: null,
    costCenter: 'CC-NK-PRES',
    totalEstimatedIrr: ceilingEval.total_estimated_irr,
    pmCeilingIrrSnapshot: ceilingEval.pm_ceiling_irr,
    requiresDeputyPmApproval: ceilingEval.requires_deputy_pm_approval,
    status: 'submitted',
    remarks: 'Exceeds PM ceiling — Deputy PM approval required',
    createdAt: `${date2Ago}T11:00:00Z`,
    updatedAt: `${date2Ago}T11:00:00Z`,
    lines: prLines,
  });

  store.mrs.push({
    id: mrId,
    projectId: ctx.projectId,
    mrNo: `MR-${code}-0001`,
    requestDate: today,
    requesterName: 'Site Preservation Lead',
    unitCode: 'GAS1',
    sourceWarehouseNote: 'Local approved vendor',
    description: 'Calibration Seal Stickers & Zip Ties (Synthetic)',
    qty: '50.000',
    uom: 'PACK',
    linkedArrivalId: null,
    status: 'submitted',
    remarks: 'For monthly yard labeling cycle',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  store.liquidity.push(
    {
      id: liq1Id,
      projectId: ctx.projectId,
      requestNo: `LIQ-${code}-0001`,
      requestDate: date5Ago,
      shipmentNo: 'SHP-SYN-401',
      payeeName: 'Synthetic Regional Haulage Co.',
      costType: 'freight',
      freightAmountIrr: '40000000',
      unloadingAmountIrr: '8000000',
      totalAmountIrr: '48000000',
      settlementDate: date3Ago,
      status: 'settled',
      arrivalNoticeId: null,
      inTransitRecordId: null,
      remarks: 'Main trailer transport & offload',
      createdAt: `${date5Ago}T09:00:00Z`,
      updatedAt: `${date3Ago}T15:00:00Z`,
    },
    {
      id: liq2Id,
      projectId: ctx.projectId,
      requestNo: `LIQ-${code}-0002`,
      requestDate: date2Ago,
      shipmentNo: 'SHP-SYN-402',
      payeeName: 'Synthetic Heavy Crane Service',
      costType: 'crane',
      freightAmountIrr: '18500000',
      unloadingAmountIrr: '4000000',
      totalAmountIrr: '22500000',
      settlementDate: null,
      status: 'draft',
      arrivalNoticeId: null,
      inTransitRecordId: null,
      remarks: 'Pending finance verification',
      createdAt: `${date2Ago}T10:00:00Z`,
      updatedAt: `${date2Ago}T10:00:00Z`,
    },
  );

  pushChange(store, 'mer_reports', merId, {
    id: merId,
    mer_no: `MER-${code}-0001`,
    status: 'open',
  });
  pushChange(store, 'daor_reports', daorId, {
    id: daorId,
    daor_no: `DAOR-${code}-0001`,
    status: 'open',
  });
  pushChange(store, 'stock_counts', scId, {
    id: scId,
    count_no: `SC-${code}-0001`,
    status: 'submitted',
  });
  pushChange(store, 'purchase_requests', prId, {
    id: prId,
    request_no: `PR-${code}-0001`,
    status: 'submitted',
  });

  return store;
}

function getStore(ctx: DemoControlContext): { db: DemoControlDb; store: DemoProjectControlStore } {
  const db = loadControlDb();
  let store = db[ctx.projectId];
  if (!store) {
    store =
      ctx.projectCode.toUpperCase() === 'NK'
        ? createSeededNekaControlStore(ctx)
        : emptyControlStore();
    db[ctx.projectId] = store;
    saveControlDb(db);
  }
  return { db, store };
}

function ensurePermission(ctx: DemoControlContext, perm: Permission): void {
  if (!hasPermission(ctx.role, perm, ctx.permissionOverrides)) {
    throw new ApiClientError(403, 'FORBIDDEN_PERMISSION', 'Permission denied');
  }
}

function getPmCeiling(ctx: DemoControlContext): string {
  const raw = ctx.procurementLimits?.pm_ceiling_irr;
  if (typeof raw === 'string' && raw.trim() !== '') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return String(raw);
  return DEFAULT_PM_CEILING_IRR;
}

function redactPr(
  pr: ControlPurchaseRequestDetailDto,
  showFinancials: boolean,
): ControlPurchaseRequestDetailDto {
  if (showFinancials) return { ...pr, financials_redacted: false };
  return {
    ...pr,
    totalEstimatedIrr: null,
    pmCeilingIrrSnapshot: null,
    financials_redacted: true,
    lines: pr.lines.map((l) => ({ ...l, estimatedBudgetIrr: null })),
  };
}

function redactPrHeader(
  pr: ControlPurchaseRequestDetailDto,
  showFinancials: boolean,
): ControlPurchaseRequestDto {
  const { lines: _lines, ...header } = pr;
  if (showFinancials) return { ...header, financials_redacted: false };
  return {
    ...header,
    totalEstimatedIrr: null,
    pmCeilingIrrSnapshot: null,
    financials_redacted: true,
  };
}

function toDaorHeader(d: ControlDaorDetailDto, today: string): ControlDaorDto {
  const { lines: _lines, ...header } = d;
  return {
    ...header,
    insurance_alert: evaluateDaorInsuranceAlert(
      header.discoveredOn,
      today,
      header.insuranceClaimed,
      header.status,
    ),
  };
}

function createMerInternal(
  store: DemoProjectControlStore,
  ctx: DemoControlContext,
  input: CreateMerInput,
): { header: ControlMerDetailDto; change_seq: number } {
  const merNo = input.mer_no?.trim() || allocateNext(store, ctx.projectCode, 'mer');
  const nowIso = new Date().toISOString();
  const id = uuidv7();
  const header: ControlMerDetailDto = {
    id,
    projectId: ctx.projectId,
    merNo,
    merDate: input.mer_date,
    opiRecordId: input.opi_record_id ?? null,
    supplierName: input.supplier_name ?? null,
    contractorName: input.contractor_name ?? null,
    status: input.status,
    remarks: input.remarks ?? null,
    reversalReason: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lines: input.lines.map((l, idx) => ({
      id: uuidv7(),
      merReportId: id,
      lineNo: idx + 1,
      lotId: l.lot_id,
      opiLineId: l.opi_line_id ?? null,
      ownerBucket: l.owner_bucket,
      discrepancyType: l.discrepancy_type,
      packingListQty: l.packing_list_qty,
      receivedQty: l.received_qty,
      discrepantQty: l.discrepant_qty,
      resolvedQty: '0.000',
      disposition: 'pending',
      notes: l.notes ?? null,
    })),
  };
  store.mers.unshift(header);
  const seq = pushChange(store, 'mer_reports', id, { id, mer_no: merNo, status: header.status });
  return { header, change_seq: seq };
}

function createDaorInternal(
  store: DemoProjectControlStore,
  ctx: DemoControlContext,
  input: CreateDaorInput,
): { header: ControlDaorDetailDto; change_seq: number; stock_moves_created: number } {
  const daorNo = input.daor_no?.trim() || allocateNext(store, ctx.projectCode, 'daor');
  const nowIso = new Date().toISOString();
  const id = uuidv7();
  const moves: Array<{
    lot_id: string;
    move_type: string;
    owner_bucket: OwnerBucket;
    quality_bucket: QualityBucket;
    qty_delta: string;
    ref_doc_type: string;
    ref_doc_no: string;
    ref_doc_id: string;
    note?: string | null;
  }> = [];

  const lines = input.lines.map((l, idx) => {
    const lineId = uuidv7();
    if (l.quarantine_immediately) {
      moves.push(
        {
          lot_id: l.lot_id,
          move_type: 'daor_quarantine',
          owner_bucket: l.owner_bucket,
          quality_bucket: 'good',
          qty_delta: roundTo(dec(l.affected_qty).negated(), QTY_SCALE),
          ref_doc_type: 'daor',
          ref_doc_no: daorNo,
          ref_doc_id: id,
          note: l.notes ?? `DAOR ${daorNo}`,
        },
        {
          lot_id: l.lot_id,
          move_type: 'daor_quarantine',
          owner_bucket: l.owner_bucket,
          quality_bucket: 'quarantine',
          qty_delta: l.affected_qty,
          ref_doc_type: 'daor',
          ref_doc_no: daorNo,
          ref_doc_id: id,
          note: l.notes ?? `DAOR ${daorNo}`,
        },
      );
    }
    return {
      id: lineId,
      daorReportId: id,
      lineNo: idx + 1,
      lotId: l.lot_id,
      ownerBucket: l.owner_bucket,
      affectedQty: l.affected_qty,
      quarantinedQty: l.quarantine_immediately ? l.affected_qty : '0.000',
      resolvedQty: '0.000',
      damageCategory: l.damage_category ?? input.damage_category ?? null,
      disposition: 'pending' as const,
      notes: l.notes ?? null,
    };
  });

  const stockMovesCreated = moves.length > 0 ? demoOpsApplyExternalMoves(ctx, moves) : 0;
  const header: ControlDaorDetailDto = {
    id,
    projectId: ctx.projectId,
    daorNo,
    kind: input.kind,
    discoveredOn: input.discovered_on,
    unitCode: input.unit_code ?? null,
    partyName: input.party_name ?? null,
    damageCategory: input.damage_category ?? null,
    remedialAction: input.remedial_action ?? null,
    actionBy: input.action_by ?? null,
    insuranceClaimed: input.insurance_claimed,
    insuranceNotifiedAt: input.insurance_notified_at ?? null,
    insuranceRefNo: input.insurance_ref_no ?? null,
    status: 'open',
    remarks: input.remarks ?? null,
    reversalReason: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lines,
  };
  store.daors.unshift(header);
  const seq = pushChange(store, 'daor_reports', id, { id, daor_no: daorNo, status: header.status });
  return { header, change_seq: seq, stock_moves_created: stockMovesCreated };
}

function createUnidentifiedInternal(
  store: DemoProjectControlStore,
  ctx: DemoControlContext,
  input: CreateUnidentifiedInput,
): { row: ControlUnidentifiedDto; change_seq: number } {
  const recordNo = input.record_no?.trim() || allocateNext(store, ctx.projectCode, 'unidentified');
  const nowIso = new Date().toISOString();
  const id = uuidv7();
  const row: ControlUnidentifiedDto = {
    id,
    projectId: ctx.projectId,
    recordNo,
    foundDate: input.found_date,
    locationCode: input.location_code ?? null,
    description: input.description,
    suspectedParty: input.suspected_party ?? null,
    qtyText: input.qty_text ?? null,
    identifiedLotId: null,
    dispositionNotes: input.disposition_notes ?? null,
    status: 'open',
    remarks: input.remarks ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.unidentified.unshift(row);
  const seq = pushChange(store, 'unidentified_materials', id, {
    id,
    record_no: recordNo,
    status: row.status,
  });
  return { row, change_seq: seq };
}

function createLocationMoveInternal(
  store: DemoProjectControlStore,
  ctx: DemoControlContext,
  input: CreateLocationMoveInput,
): { header: ControlLocationMoveDetailDto; change_seq: number } {
  const snap = demoOpsGetProjectSnapshot(ctx);
  const lotById = new Map(snap.lots.map((l) => [l.id, l]));
  const canOverride = hasPermission(ctx.role, 'stock_count.approve', ctx.permissionOverrides);
  const locByCode = new Map(ctx.locations.map((loc) => [loc.code.trim().toUpperCase(), loc]));

  let hasClassMismatch = false;
  const moveId = uuidv7();
  const nowIso = new Date().toISOString();

  const lines = input.lines.map((l, idx) => {
    const lot = lotById.get(l.lot_id);
    if (!lot) throw new ApiClientError(404, 'LOT_NOT_FOUND', 'Lot not found');
    const loc = locByCode.get(l.to_location_code.trim().toUpperCase());
    const reqClass: MapnaStorageClass | null = MapnaStorageClassSchema.safeParse(lot.storageClass)
      .success
      ? (lot.storageClass as MapnaStorageClass)
      : null;
    const locClass: MapnaStorageClass | null = MapnaStorageClassSchema.safeParse(
      loc?.storage_class_mapna,
    ).success
      ? (loc?.storage_class_mapna as MapnaStorageClass)
      : null;
    const targetClass: MapnaStorageClass | null = l.to_storage_class ?? locClass;

    if (reqClass && targetClass && isStorageClassMismatch(reqClass, targetClass)) {
      hasClassMismatch = true;
      const reason = input.class_mismatch_override_reason?.trim() ?? '';
      if (!canOverride || reason.length < 3) {
        throw new ApiClientError(409, 'STORAGE_CLASS_MISMATCH', 'Storage class mismatch', {
          lot_id: lot.id,
          required_class: reqClass,
          target_class: targetClass,
          to_location_code: l.to_location_code,
        });
      }
    }

    return {
      id: uuidv7(),
      locationMoveId: moveId,
      lineNo: idx + 1,
      lotId: l.lot_id,
      qty: l.qty,
      ownerBucket: l.owner_bucket,
      qualityBucket: l.quality_bucket,
      fromLocationCode: l.from_location_code ?? lot.locationCode ?? null,
      toLocationCode: l.to_location_code,
      fromStorageClass: reqClass,
      toStorageClass: targetClass,
      notes: l.notes ?? null,
    };
  });

  const moveNo = input.move_no?.trim() || allocateNext(store, ctx.projectCode, 'location_move');
  const header: ControlLocationMoveDetailDto = {
    id: moveId,
    projectId: ctx.projectId,
    moveNo,
    moveDate: input.move_date,
    reason: input.reason ?? null,
    classMismatchOverrideReason: hasClassMismatch
      ? (input.class_mismatch_override_reason ?? null)
      : null,
    classMismatchOverrideBy: hasClassMismatch ? ctx.userId : null,
    status: 'draft',
    postedAt: null,
    reversalReason: null,
    remarks: input.remarks ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lines,
  };
  store.locationMoves.unshift(header);
  const seq = pushChange(store, 'location_moves', moveId, {
    id: moveId,
    move_no: moveNo,
    status: 'draft',
  });
  return { header, change_seq: seq };
}

function createStockCountInternal(
  store: DemoProjectControlStore,
  ctx: DemoControlContext,
  input: CreateStockCountInput,
): { header: ControlStockCountDetailDto; change_seq: number } {
  const snap = demoOpsGetProjectSnapshot(ctx);
  const countNo = input.count_no?.trim() || allocateNext(store, ctx.projectCode, 'stock_count');
  const id = uuidv7();
  const nowIso = new Date().toISOString();

  const lines = input.lines.map((l, idx) => {
    const bal = snap.balancesByLotId[l.lot_id];
    const bookKey = `${l.quality_bucket}_${l.owner_bucket}` as keyof typeof bal;
    const bookQty = bal ? String(bal[bookKey] ?? '0.000') : '0.000';
    return {
      id: uuidv7(),
      stockCountId: id,
      lineNo: idx + 1,
      lotId: l.lot_id,
      ownerBucket: l.owner_bucket,
      qualityBucket: l.quality_bucket,
      bookQty,
      countedQty: l.counted_qty,
      diffQty: computeStockCountDiff(bookQty, l.counted_qty),
      notes: l.notes ?? null,
    };
  });

  const header: ControlStockCountDetailDto = {
    id,
    projectId: ctx.projectId,
    countNo,
    countDate: input.count_date,
    warehouseCode: input.warehouse_code ?? null,
    title: input.title ?? null,
    status: input.status,
    approvedAt: null,
    approvalNotes: null,
    rejectedReason: null,
    reversalReason: null,
    remarks: input.remarks ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lines,
  };
  store.stockCounts.unshift(header);
  const seq = pushChange(store, 'stock_counts', id, {
    id,
    count_no: countNo,
    status: header.status,
  });
  return { header, change_seq: seq };
}

function createPurchaseRequestInternal(
  store: DemoProjectControlStore,
  ctx: DemoControlContext,
  input: CreatePurchaseRequestInput,
): { header: ControlPurchaseRequestDetailDto; change_seq: number } {
  const requestNo =
    input.request_no?.trim() || allocateNext(store, ctx.projectCode, 'purchase_request');
  const id = uuidv7();
  const nowIso = new Date().toISOString();
  const evalResult = evaluateProcurementCeiling(input.lines, getPmCeiling(ctx));
  const header: ControlPurchaseRequestDetailDto = {
    id,
    projectId: ctx.projectId,
    requestNo,
    requestDate: input.request_date,
    strategyCode: input.strategy_code ?? null,
    hasAttachment: input.has_attachment,
    urgency: input.urgency,
    unitCode: input.unit_code ?? null,
    island: input.island ?? null,
    systemName: input.system_name ?? null,
    basisOfSupply: input.basis_of_supply,
    basisPartyName: input.basis_party_name ?? null,
    basisArticleNo: input.basis_article_no ?? null,
    basisContractSection: input.basis_contract_section ?? null,
    basisContractNo: input.basis_contract_no ?? null,
    basisResponsibility: input.basis_responsibility ?? null,
    basisOtherText: input.basis_other_text ?? null,
    costCenter: input.cost_center ?? null,
    totalEstimatedIrr: evalResult.total_estimated_irr,
    pmCeilingIrrSnapshot: evalResult.pm_ceiling_irr,
    requiresDeputyPmApproval: evalResult.requires_deputy_pm_approval,
    status: input.status,
    remarks: input.remarks ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
    lines: input.lines.map((l, idx) => ({
      id: uuidv7(),
      purchaseRequestId: id,
      lineNo: idx + 1,
      materialCode: l.material_code ?? null,
      description: l.description,
      technicalSpecs: l.technical_specs ?? null,
      qty: l.qty,
      uom: l.uom,
      estimatedBudgetIrr: l.estimated_budget_irr,
      usage: l.usage ?? null,
      deliveredQty: l.delivered_qty,
      qcHseConfirmed: l.qc_hse_confirmed,
    })),
  };
  store.purchaseRequests.unshift(header);
  const seq = pushChange(store, 'purchase_requests', id, {
    id,
    request_no: requestNo,
    status: header.status,
  });
  return { header, change_seq: seq };
}

function createMrInternal(
  store: DemoProjectControlStore,
  ctx: DemoControlContext,
  input: CreateMrInput,
): { row: ControlMrDto; change_seq: number } {
  const mrNo = input.mr_no?.trim() || allocateNext(store, ctx.projectCode, 'mr');
  const id = uuidv7();
  const nowIso = new Date().toISOString();
  const row: ControlMrDto = {
    id,
    projectId: ctx.projectId,
    mrNo,
    requestDate: input.request_date,
    requesterName: input.requester_name,
    unitCode: input.unit_code ?? null,
    sourceWarehouseNote: input.source_warehouse_note ?? null,
    description: input.description,
    qty: input.qty,
    uom: input.uom,
    linkedArrivalId: null,
    status: input.status,
    remarks: input.remarks ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.mrs.unshift(row);
  const seq = pushChange(store, 'mr_requests', id, { id, mr_no: mrNo, status: row.status });
  return { row, change_seq: seq };
}

export const demoControl = {
  async summary(ctx: DemoControlContext): Promise<ControlSummaryDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const today = tehranToday();
    const showFinancials = canViewFinancials(ctx.role, ctx.permissionOverrides);

    const openMers = store.mers.filter((m) => ['draft', 'open', 'in_progress'].includes(m.status));
    const openDaors = store.daors.filter((d) =>
      ['draft', 'open', 'in_progress'].includes(d.status),
    );
    const daorAlerts = openDaors
      .map((d) => {
        const alert = evaluateDaorInsuranceAlert(
          d.discoveredOn,
          today,
          d.insuranceClaimed,
          d.status,
        );
        return { id: d.id, daor_no: d.daorNo, discovered_on: d.discoveredOn, ...alert };
      })
      .filter((a) => a.severity !== 'none');

    const openObs = store.obligations.filter((o) => o.status === 'open' || o.status === 'partial');
    const overdueObs = openObs.filter((o) => o.dueDate && o.dueDate < today);

    let liquiditySummary: ControlSummaryDto['liquidity_summary'] = null;
    if (showFinancials) {
      let totalIrr = dec(0);
      let unsettledIrr = dec(0);
      for (const r of store.liquidity) {
        if (r.status === 'cancelled') continue;
        const amt = dec(r.totalAmountIrr ?? '0');
        totalIrr = totalIrr.plus(amt);
        if (r.status !== 'settled') unsettledIrr = unsettledIrr.plus(amt);
      }
      liquiditySummary = {
        record_count: store.liquidity.length,
        total_irr: roundTo(totalIrr, IRR_SCALE),
        unsettled_irr: roundTo(unsettledIrr, IRR_SCALE),
      };
    }

    return {
      as_of_date: today,
      open_mer_count: openMers.length,
      open_daor_count: openDaors.length,
      daor_insurance_alerts: daorAlerts,
      open_mnf_count: store.mnfs.filter((m) => m.status === 'draft' || m.status === 'open').length,
      open_unidentified_count: store.unidentified.filter((u) => u.status === 'open').length,
      draft_rep_count: store.reps.filter((r) => r.status === 'draft').length,
      open_resupply_count: openObs.length,
      overdue_resupply_count: overdueObs.length,
      pending_stock_count_approvals: store.stockCounts.filter((s) => s.status === 'submitted')
        .length,
      open_purchase_requests: store.purchaseRequests.filter((p) =>
        ['draft', 'submitted', 'approved'].includes(p.status),
      ).length,
      open_mr_requests: store.mrs.filter((m) =>
        ['draft', 'submitted', 'approved'].includes(m.status),
      ).length,
      latest_change_seq: store.changeSeq,
      financials_redacted: !showFinancials,
      liquidity_summary: liquiditySummary,
    };
  },

  async nextNumber(
    ctx: DemoControlContext,
    docType: ControlDocType,
    prefix?: string,
  ): Promise<ControlNextNumberDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return peekNext(store, ctx.projectCode, docType, prefix);
  },

  // --- MER ---
  async listMers(ctx: DemoControlContext): Promise<{ items: ControlMerDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: store.mers.map(({ lines: _l, ...h }) => h) };
  },
  async getMer(ctx: DemoControlContext, id: string): Promise<ControlMerDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const found = store.mers.find((m) => m.id === id);
    if (!found) throw new ApiClientError(404, 'MER_NOT_FOUND', 'MER not found');
    return found;
  },
  async createMer(ctx: DemoControlContext, input: CreateMerInput): Promise<ControlMerDetailDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const { header } = createMerInternal(store, ctx, input);
    saveControlDb(db);
    return header;
  },
  async resolveMer(ctx: DemoControlContext, id: string, input: ResolveMerInput) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const header = store.mers.find((m) => m.id === id);
    if (!header) throw new ApiClientError(404, 'MER_NOT_FOUND', 'MER not found');
    if (header.status === 'cancelled') {
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Document cancelled');
    }
    if (header.status === 'closed') {
      return {
        idempotent: true,
        header,
        lines: header.lines,
        stock_moves_created: 0,
        obligations_created: 0,
      };
    }
    const moves: Array<{
      lot_id: string;
      move_type: string;
      owner_bucket: OwnerBucket;
      quality_bucket: QualityBucket;
      qty_delta: string;
      ref_doc_type: string;
      ref_doc_no: string;
      ref_doc_id: string;
      note?: string | null;
    }> = [];
    let obligationsCreated = 0;
    const snap = demoOpsGetProjectSnapshot(ctx);
    const lotMap = new Map(snap.lots.map((l) => [l.id, l]));
    const nowIso = new Date().toISOString();

    for (const rLine of input.lines) {
      const line = header.lines.find((l) => l.id === rLine.line_id);
      if (!line) throw new ApiClientError(404, 'MER_LINE_NOT_FOUND', 'MER line not found');
      const remaining = roundTo(sub(line.discrepantQty, line.resolvedQty), QTY_SCALE);
      const targetQty = rLine.resolved_qty ?? remaining;
      if (compareDec(targetQty, remaining) > 0) {
        throw new ApiClientError(409, 'MER_EXCEEDS_DISCREPANT_QTY', 'Exceeds discrepant qty');
      }
      if (rLine.disposition === 'release_to_good' || rLine.disposition === 'repaired') {
        moves.push(
          {
            lot_id: line.lotId,
            move_type: 'quarantine_release',
            owner_bucket: line.ownerBucket,
            quality_bucket: 'quarantine',
            qty_delta: roundTo(dec(targetQty).negated(), QTY_SCALE),
            ref_doc_type: 'mer',
            ref_doc_no: header.merNo,
            ref_doc_id: header.id,
            note: rLine.notes ?? `MER ${rLine.disposition}`,
          },
          {
            lot_id: line.lotId,
            move_type: 'quarantine_release',
            owner_bucket: line.ownerBucket,
            quality_bucket: 'good',
            qty_delta: targetQty,
            ref_doc_type: 'mer',
            ref_doc_no: header.merNo,
            ref_doc_id: header.id,
            note: rLine.notes ?? `MER ${rLine.disposition}`,
          },
        );
      } else {
        moves.push({
          lot_id: line.lotId,
          move_type: 'quarantine_writeoff',
          owner_bucket: line.ownerBucket,
          quality_bucket: 'quarantine',
          qty_delta: roundTo(dec(targetQty).negated(), QTY_SCALE),
          ref_doc_type: 'mer',
          ref_doc_no: header.merNo,
          ref_doc_id: header.id,
          note: rLine.notes ?? `MER ${rLine.disposition}`,
        });
      }
      line.resolvedQty = roundTo(add(line.resolvedQty, targetQty), QTY_SCALE);
      line.disposition = rLine.disposition;
      line.notes = rLine.notes ?? line.notes;

      if (rLine.create_resupply_obligation) {
        const lot = lotMap.get(line.lotId);
        store.obligations.unshift({
          id: uuidv7(),
          projectId: ctx.projectId,
          sourceType: 'mer',
          sourceDocId: header.id,
          sourceDocNo: header.merNo,
          lotId: line.lotId,
          description: lot?.descriptionEn ?? `MER ${header.merNo}`,
          obligatedPartyName:
            rLine.obligated_party_name?.trim() || header.supplierName || 'Responsible Party',
          qtyOwed: targetQty,
          qtyReceivedBack: '0.000',
          uom: lot?.uom ?? 'PCS',
          dueDate: rLine.resupply_due_date ?? null,
          status: 'open',
          remarks: rLine.notes ?? null,
          createdAt: nowIso,
          updatedAt: nowIso,
          receipts: [],
        });
        obligationsCreated += 1;
      }
    }

    const stockMovesCreated = moves.length > 0 ? demoOpsApplyExternalMoves(ctx, moves) : 0;
    const allResolved = header.lines.every((l) => compareDec(l.resolvedQty, l.discrepantQty) >= 0);
    header.status = allResolved ? 'closed' : 'in_progress';
    header.updatedAt = nowIso;
    if (input.resolution_notes) header.remarks = input.resolution_notes;
    pushChange(store, 'mer_reports', header.id, {
      id: header.id,
      mer_no: header.merNo,
      status: header.status,
    });
    saveControlDb(db);
    return {
      idempotent: false,
      header,
      lines: header.lines,
      stock_moves_created: stockMovesCreated,
      obligations_created: obligationsCreated,
    };
  },
  async reverseMer(ctx: DemoControlContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const header = store.mers.find((m) => m.id === id);
    if (!header) throw new ApiClientError(404, 'MER_NOT_FOUND', 'MER not found');
    if (header.status === 'cancelled') return { idempotent: true, header, reversals_created: 0 };
    const revCount = demoOpsReverseExternalMoves(ctx, 'mer', header.id, header.merNo, reason);
    header.status = 'cancelled';
    header.reversalReason = reason ?? null;
    header.updatedAt = new Date().toISOString();
    pushChange(store, 'mer_reports', header.id, {
      id: header.id,
      mer_no: header.merNo,
      status: 'cancelled',
    });
    saveControlDb(db);
    return { idempotent: false, header, reversals_created: revCount };
  },

  // --- DAOR ---
  async listDaors(ctx: DemoControlContext): Promise<{ items: ControlDaorDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const today = tehranToday();
    return { items: store.daors.map((d) => toDaorHeader(d, today)) };
  },
  async getDaor(ctx: DemoControlContext, id: string): Promise<ControlDaorDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const found = store.daors.find((d) => d.id === id);
    if (!found) throw new ApiClientError(404, 'DAOR_NOT_FOUND', 'DAOR not found');
    return {
      ...found,
      insurance_alert: evaluateDaorInsuranceAlert(
        found.discoveredOn,
        tehranToday(),
        found.insuranceClaimed,
        found.status,
      ),
    };
  },
  async createDaor(ctx: DemoControlContext, input: CreateDaorInput) {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const { header, stock_moves_created } = createDaorInternal(store, ctx, input);
    saveControlDb(db);
    return {
      ...header,
      insurance_alert: evaluateDaorInsuranceAlert(
        header.discoveredOn,
        tehranToday(),
        header.insuranceClaimed,
        header.status,
      ),
      stock_moves_created,
    };
  },
  async updateDaorInsurance(
    ctx: DemoControlContext,
    id: string,
    input: UpdateDaorInsuranceInput,
  ): Promise<ControlDaorDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const header = store.daors.find((d) => d.id === id);
    if (!header) throw new ApiClientError(404, 'DAOR_NOT_FOUND', 'DAOR not found');
    header.insuranceClaimed = input.insurance_claimed;
    header.insuranceNotifiedAt = input.insurance_notified_at ?? tehranToday();
    header.insuranceRefNo = input.insurance_ref_no ?? null;
    header.updatedAt = new Date().toISOString();
    pushChange(store, 'daor_reports', header.id, {
      id: header.id,
      daor_no: header.daorNo,
      insurance_claimed: header.insuranceClaimed,
    });
    saveControlDb(db);
    return toDaorHeader(header, tehranToday());
  },
  async resolveDaor(ctx: DemoControlContext, id: string, input: ResolveDaorInput) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const header = store.daors.find((d) => d.id === id);
    if (!header) throw new ApiClientError(404, 'DAOR_NOT_FOUND', 'DAOR not found');
    if (header.status === 'cancelled') {
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Document cancelled');
    }
    if (header.status === 'closed') {
      return {
        idempotent: true,
        header,
        lines: header.lines,
        stock_moves_created: 0,
        obligations_created: 0,
      };
    }
    const moves: Array<{
      lot_id: string;
      move_type: string;
      owner_bucket: OwnerBucket;
      quality_bucket: QualityBucket;
      qty_delta: string;
      ref_doc_type: string;
      ref_doc_no: string;
      ref_doc_id: string;
      note?: string | null;
    }> = [];
    let obligationsCreated = 0;
    const snap = demoOpsGetProjectSnapshot(ctx);
    const lotMap = new Map(snap.lots.map((l) => [l.id, l]));
    const nowIso = new Date().toISOString();

    for (const rLine of input.lines) {
      const line = header.lines.find((l) => l.id === rLine.line_id);
      if (!line) throw new ApiClientError(404, 'DAOR_LINE_NOT_FOUND', 'DAOR line not found');
      const remaining = roundTo(sub(line.affectedQty, line.resolvedQty), QTY_SCALE);
      const targetQty = rLine.resolved_qty ?? remaining;
      if (compareDec(targetQty, remaining) > 0) {
        throw new ApiClientError(409, 'DAOR_EXCEEDS_AFFECTED_QTY', 'Exceeds affected qty');
      }
      if (compareDec(line.quarantinedQty, 0) > 0) {
        const moveQty =
          compareDec(targetQty, line.quarantinedQty) > 0 ? line.quarantinedQty : targetQty;
        if (rLine.disposition === 'release_to_good' || rLine.disposition === 'repaired') {
          moves.push(
            {
              lot_id: line.lotId,
              move_type: 'quarantine_release',
              owner_bucket: line.ownerBucket,
              quality_bucket: 'quarantine',
              qty_delta: roundTo(dec(moveQty).negated(), QTY_SCALE),
              ref_doc_type: 'daor',
              ref_doc_no: header.daorNo,
              ref_doc_id: header.id,
              note: rLine.notes ?? `DAOR ${rLine.disposition}`,
            },
            {
              lot_id: line.lotId,
              move_type: 'quarantine_release',
              owner_bucket: line.ownerBucket,
              quality_bucket: 'good',
              qty_delta: moveQty,
              ref_doc_type: 'daor',
              ref_doc_no: header.daorNo,
              ref_doc_id: header.id,
              note: rLine.notes ?? `DAOR ${rLine.disposition}`,
            },
          );
        } else {
          moves.push({
            lot_id: line.lotId,
            move_type: 'quarantine_writeoff',
            owner_bucket: line.ownerBucket,
            quality_bucket: 'quarantine',
            qty_delta: roundTo(dec(moveQty).negated(), QTY_SCALE),
            ref_doc_type: 'daor',
            ref_doc_no: header.daorNo,
            ref_doc_id: header.id,
            note: rLine.notes ?? `DAOR ${rLine.disposition}`,
          });
        }
      }
      line.resolvedQty = roundTo(add(line.resolvedQty, targetQty), QTY_SCALE);
      line.disposition = rLine.disposition;
      line.notes = rLine.notes ?? line.notes;

      if (rLine.create_resupply_obligation) {
        const lot = lotMap.get(line.lotId);
        store.obligations.unshift({
          id: uuidv7(),
          projectId: ctx.projectId,
          sourceType: 'daor',
          sourceDocId: header.id,
          sourceDocNo: header.daorNo,
          lotId: line.lotId,
          description: lot?.descriptionEn ?? `DAOR ${header.daorNo}`,
          obligatedPartyName:
            rLine.obligated_party_name?.trim() || header.partyName || 'Responsible Party',
          qtyOwed: targetQty,
          qtyReceivedBack: '0.000',
          uom: lot?.uom ?? 'PCS',
          dueDate: rLine.resupply_due_date ?? null,
          status: 'open',
          remarks: rLine.notes ?? null,
          createdAt: nowIso,
          updatedAt: nowIso,
          receipts: [],
        });
        obligationsCreated += 1;
      }
    }

    const stockMovesCreated = moves.length > 0 ? demoOpsApplyExternalMoves(ctx, moves) : 0;
    const allResolved = header.lines.every((l) => compareDec(l.resolvedQty, l.affectedQty) >= 0);
    header.status = allResolved ? 'closed' : 'in_progress';
    header.updatedAt = nowIso;
    saveControlDb(db);
    return {
      idempotent: false,
      header,
      lines: header.lines,
      stock_moves_created: stockMovesCreated,
      obligations_created: obligationsCreated,
    };
  },
  async reverseDaor(ctx: DemoControlContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const header = store.daors.find((d) => d.id === id);
    if (!header) throw new ApiClientError(404, 'DAOR_NOT_FOUND', 'DAOR not found');
    if (header.status === 'cancelled') return { idempotent: true, header, reversals_created: 0 };
    const revCount = demoOpsReverseExternalMoves(ctx, 'daor', header.id, header.daorNo, reason);
    header.status = 'cancelled';
    header.reversalReason = reason ?? null;
    header.updatedAt = new Date().toISOString();
    pushChange(store, 'daor_reports', header.id, {
      id: header.id,
      daor_no: header.daorNo,
      status: 'cancelled',
    });
    saveControlDb(db);
    return { idempotent: false, header, reversals_created: revCount };
  },

  // --- MNF ---
  async listMnfs(ctx: DemoControlContext): Promise<{ items: ControlMnfDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: store.mnfs.map(({ lines: _l, ...h }) => h) };
  },
  async getMnf(ctx: DemoControlContext, id: string): Promise<ControlMnfDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const found = store.mnfs.find((m) => m.id === id);
    if (!found) throw new ApiClientError(404, 'MNF_NOT_FOUND', 'MNF not found');
    return found;
  },
  async createMnf(ctx: DemoControlContext, input: CreateMnfInput): Promise<ControlMnfDetailDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const mnfNo = input.mnf_no?.trim() || allocateNext(store, ctx.projectCode, 'mnf');
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const header: ControlMnfDetailDto = {
      id,
      projectId: ctx.projectId,
      mnfNo,
      reportDate: input.report_date,
      ncrNo: input.ncr_no ?? null,
      unitCode: input.unit_code ?? null,
      reason: input.reason ?? null,
      costBearer: input.cost_bearer,
      status: input.status,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines: input.lines.map((l, idx) => ({
        id: uuidv7(),
        mnfReportId: id,
        lineNo: idx + 1,
        lotId: l.lot_id ?? null,
        drawingNo: l.drawing_no ?? null,
        tagKks: l.tag_kks ?? null,
        description: l.description,
        uom: l.uom,
        drawingQty: l.drawing_qty,
        rasQty: l.ras_qty,
        diffQty: computeMnfDifference(l.drawing_qty, l.ras_qty),
        notes: l.notes ?? null,
      })),
    };
    store.mnfs.unshift(header);
    pushChange(store, 'mnf_reports', id, { id, mnf_no: mnfNo, status: header.status });
    saveControlDb(db);
    return header;
  },
  async updateMnfStatus(
    ctx: DemoControlContext,
    id: string,
    input: UpdateMnfStatusInput,
  ): Promise<ControlMnfDto> {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const found = store.mnfs.find((m) => m.id === id);
    if (!found) throw new ApiClientError(404, 'MNF_NOT_FOUND', 'MNF not found');
    found.status = input.status;
    if (input.remarks !== undefined) found.remarks = input.remarks ?? null;
    found.updatedAt = new Date().toISOString();
    saveControlDb(db);
    const { lines: _l, ...h } = found;
    return h;
  },

  // --- Unidentified ---
  async listUnidentified(ctx: DemoControlContext): Promise<{ items: ControlUnidentifiedDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: [...store.unidentified] };
  },
  async createUnidentified(
    ctx: DemoControlContext,
    input: CreateUnidentifiedInput,
  ): Promise<ControlUnidentifiedDto> {
    ensurePermission(ctx, 'field_draft.create');
    const { db, store } = getStore(ctx);
    const { row } = createUnidentifiedInternal(store, ctx, input);
    saveControlDb(db);
    return row;
  },
  async updateUnidentified(
    ctx: DemoControlContext,
    id: string,
    input: UpdateUnidentifiedInput,
  ): Promise<ControlUnidentifiedDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const found = store.unidentified.find((u) => u.id === id);
    if (!found) throw new ApiClientError(404, 'UNIDENTIFIED_NOT_FOUND', 'Not found');
    if (input.status !== undefined) found.status = input.status;
    if (input.suspected_party !== undefined) found.suspectedParty = input.suspected_party ?? null;
    if (input.identified_lot_id !== undefined)
      found.identifiedLotId = input.identified_lot_id ?? null;
    if (input.disposition_notes !== undefined)
      found.dispositionNotes = input.disposition_notes ?? null;
    if (input.remarks !== undefined) found.remarks = input.remarks ?? null;
    found.updatedAt = new Date().toISOString();
    saveControlDb(db);
    return found;
  },

  // --- REP ---
  async listReps(ctx: DemoControlContext): Promise<{ items: ControlRepDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: store.reps.map(({ lines: _l, ...h }) => h) };
  },
  async getRep(ctx: DemoControlContext, id: string): Promise<ControlRepDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const found = store.reps.find((r) => r.id === id);
    if (!found) throw new ApiClientError(404, 'REP_NOT_FOUND', 'REP not found');
    return found;
  },
  async createRep(ctx: DemoControlContext, input: CreateRepInput): Promise<ControlRepDetailDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const repNo = input.rep_no?.trim() || allocateNext(store, ctx.projectCode, 'rep');
    const id = uuidv7();
    const nowIso = new Date().toISOString();
    const header: ControlRepDetailDto = {
      id,
      projectId: ctx.projectId,
      repNo,
      repDate: input.rep_date,
      urgency: input.urgency,
      reason: input.reason ?? null,
      resupplyByParty: input.resupply_by_party ?? null,
      resupplyDueDate: input.resupply_due_date ?? null,
      costBearer: input.cost_bearer,
      status: 'draft',
      postedAt: null,
      reversalReason: null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines: input.lines.map((l, idx) => ({
        id: uuidv7(),
        repVoucherId: id,
        lineNo: idx + 1,
        direction: l.direction,
        lotId: l.lot_id,
        qty: l.qty,
        ownerBucket: l.owner_bucket,
        qualityBucket: l.quality_bucket,
        notes: l.notes ?? null,
      })),
    };
    store.reps.unshift(header);
    pushChange(store, 'rep_vouchers', id, { id, rep_no: repNo, status: 'draft' });
    saveControlDb(db);
    return header;
  },
  async postRep(ctx: DemoControlContext, id: string) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const header = store.reps.find((r) => r.id === id);
    if (!header) throw new ApiClientError(404, 'REP_NOT_FOUND', 'REP not found');
    if (header.status === 'posted') {
      return { idempotent: true, header, stock_moves_created: 0, obligations_created: 0 };
    }
    if (header.status === 'cancelled') {
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Document cancelled');
    }
    const snap = demoOpsGetProjectSnapshot(ctx);
    const lotMap = new Map(snap.lots.map((l) => [l.id, l]));
    const moves = header.lines.map((l) => ({
      lot_id: l.lotId,
      move_type: l.direction === 'out' ? 'rep_out' : 'rep_in',
      owner_bucket: l.ownerBucket as OwnerBucket,
      quality_bucket: l.qualityBucket as QualityBucket,
      qty_delta: l.direction === 'out' ? roundTo(dec(l.qty).negated(), QTY_SCALE) : l.qty,
      ref_doc_type: 'rep',
      ref_doc_no: header.repNo,
      ref_doc_id: header.id,
      note: l.notes ?? `REP ${header.repNo}`,
    }));
    const stockMovesCreated = demoOpsApplyExternalMoves(ctx, moves);
    const nowIso = new Date().toISOString();
    let obligationsCreated = 0;
    for (const l of header.lines) {
      if (l.direction === 'out' && header.resupplyByParty?.trim()) {
        const lot = lotMap.get(l.lotId);
        store.obligations.unshift({
          id: uuidv7(),
          projectId: ctx.projectId,
          sourceType: 'rep',
          sourceDocId: header.id,
          sourceDocNo: header.repNo,
          lotId: l.lotId,
          description: lot?.descriptionEn ?? `REP ${header.repNo}`,
          obligatedPartyName: header.resupplyByParty.trim(),
          qtyOwed: l.qty,
          qtyReceivedBack: '0.000',
          uom: lot?.uom ?? 'PCS',
          dueDate: header.resupplyDueDate ?? null,
          status: 'open',
          remarks: l.notes ?? null,
          createdAt: nowIso,
          updatedAt: nowIso,
          receipts: [],
        });
        obligationsCreated += 1;
      }
    }
    header.status = 'posted';
    header.postedAt = nowIso;
    header.updatedAt = nowIso;
    pushChange(store, 'rep_vouchers', header.id, {
      id: header.id,
      rep_no: header.repNo,
      status: 'posted',
    });
    saveControlDb(db);
    return {
      idempotent: false,
      header,
      stock_moves_created: stockMovesCreated,
      obligations_created: obligationsCreated,
    };
  },
  async reverseRep(ctx: DemoControlContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const header = store.reps.find((r) => r.id === id);
    if (!header) throw new ApiClientError(404, 'REP_NOT_FOUND', 'REP not found');
    if (header.status === 'cancelled') return { idempotent: true, header, reversals_created: 0 };
    const revCount =
      header.status === 'posted'
        ? demoOpsReverseExternalMoves(ctx, 'rep', header.id, header.repNo, reason)
        : 0;
    header.status = 'cancelled';
    header.reversalReason = reason ?? null;
    header.updatedAt = new Date().toISOString();
    saveControlDb(db);
    return { idempotent: false, header, reversals_created: revCount };
  },

  // --- Re-Supply Obligations ---
  async listResupplyObligations(
    ctx: DemoControlContext,
  ): Promise<{ items: ControlResupplyObligationDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: store.obligations.map(({ receipts: _r, ...o }) => o) };
  },
  async getResupplyObligation(
    ctx: DemoControlContext,
    id: string,
  ): Promise<ControlResupplyObligationDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const found = store.obligations.find((o) => o.id === id);
    if (!found) throw new ApiClientError(404, 'OBLIGATION_NOT_FOUND', 'Obligation not found');
    return found;
  },
  async createResupplyObligation(
    ctx: DemoControlContext,
    input: CreateResupplyObligationInput,
  ): Promise<ControlResupplyObligationDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const nowIso = new Date().toISOString();
    const ob: ControlResupplyObligationDetailDto = {
      id: uuidv7(),
      projectId: ctx.projectId,
      sourceType: input.source_type,
      sourceDocId: input.source_doc_id ?? null,
      sourceDocNo: input.source_doc_no ?? null,
      lotId: input.lot_id ?? null,
      description: input.description,
      obligatedPartyName: input.obligated_party_name,
      qtyOwed: input.qty_owed,
      qtyReceivedBack: '0.000',
      uom: input.uom,
      dueDate: input.due_date ?? null,
      status: 'open',
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
      receipts: [],
    };
    store.obligations.unshift(ob);
    saveControlDb(db);
    const { receipts: _r, ...header } = ob;
    return header;
  },
  async recordResupplyReceipt(
    ctx: DemoControlContext,
    id: string,
    input: RecordResupplyReceiptInput,
  ) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const ob = store.obligations.find((o) => o.id === id);
    if (!ob) throw new ApiClientError(404, 'OBLIGATION_NOT_FOUND', 'Obligation not found');
    if (ob.status === 'waived') {
      throw new ApiClientError(409, 'OBLIGATION_WAIVED', 'Obligation waived');
    }
    const nextReceived = roundTo(add(ob.qtyReceivedBack, input.qty_received), QTY_SCALE);
    const nextStatus = computeResupplyStatus(ob.qtyOwed, nextReceived, false);
    const targetLotId = input.lot_id ?? ob.lotId;
    const nowIso = new Date().toISOString();
    const receiptId = uuidv7();
    let stockMovesCreated = 0;

    if (input.post_to_lot && targetLotId) {
      stockMovesCreated = demoOpsApplyExternalMoves(ctx, [
        {
          lot_id: targetLotId,
          move_type: 'resupply_in',
          owner_bucket: input.owner_bucket,
          quality_bucket: 'good',
          qty_delta: input.qty_received,
          ref_doc_type: 'resupply_receipt',
          ref_doc_no: input.ref_doc_no ?? ob.sourceDocNo ?? 'RESUPPLY',
          ref_doc_id: receiptId,
          party_name: ob.obligatedPartyName,
          note: input.notes ?? `Resupply receipt for ${ob.sourceDocNo ?? ob.id}`,
        },
      ]);
    }

    const receipt: ControlResupplyReceiptDto = {
      id: receiptId,
      obligationId: ob.id,
      receiptDate: input.receipt_date,
      qtyReceived: input.qty_received,
      refDocNo: input.ref_doc_no ?? null,
      lotId: targetLotId ?? null,
      ownerBucket: input.owner_bucket,
      postedToLedger: stockMovesCreated > 0,
      notes: input.notes ?? null,
      createdAt: nowIso,
    };
    ob.receipts.unshift(receipt);
    ob.qtyReceivedBack = nextReceived;
    ob.status = nextStatus;
    ob.updatedAt = nowIso;
    saveControlDb(db);
    return { obligation: ob, receipt, stock_moves_created: stockMovesCreated };
  },

  // --- Location Moves ---
  async listLocationMoves(ctx: DemoControlContext): Promise<{ items: ControlLocationMoveDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: store.locationMoves.map(({ lines: _l, ...h }) => h) };
  },
  async getLocationMove(
    ctx: DemoControlContext,
    id: string,
  ): Promise<ControlLocationMoveDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const found = store.locationMoves.find((m) => m.id === id);
    if (!found) throw new ApiClientError(404, 'LOCATION_MOVE_NOT_FOUND', 'Location move not found');
    return found;
  },
  async createLocationMove(
    ctx: DemoControlContext,
    input: CreateLocationMoveInput,
  ): Promise<ControlLocationMoveDetailDto> {
    ensurePermission(ctx, 'field_draft.create');
    const { db, store } = getStore(ctx);
    const { header } = createLocationMoveInternal(store, ctx, input);
    saveControlDb(db);
    return header;
  },
  async postLocationMove(ctx: DemoControlContext, id: string) {
    ensurePermission(ctx, 'document.post');
    const { db, store } = getStore(ctx);
    const header = store.locationMoves.find((m) => m.id === id);
    if (!header)
      throw new ApiClientError(404, 'LOCATION_MOVE_NOT_FOUND', 'Location move not found');
    if (header.status === 'posted') {
      return { idempotent: true, header, stock_moves_created: 0 };
    }
    if (header.status === 'cancelled') {
      throw new ApiClientError(409, 'DOCUMENT_CANCELLED', 'Document cancelled');
    }
    const moves = header.lines.flatMap((l) => [
      {
        lot_id: l.lotId,
        move_type: 'location_move',
        owner_bucket: l.ownerBucket as OwnerBucket,
        quality_bucket: l.qualityBucket as QualityBucket,
        qty_delta: roundTo(dec(l.qty).negated(), QTY_SCALE),
        ref_doc_type: 'location_move',
        ref_doc_no: header.moveNo,
        ref_doc_id: header.id,
        location_code: l.fromLocationCode,
        note: `Move out from ${l.fromLocationCode ?? '-'}`,
      },
      {
        lot_id: l.lotId,
        move_type: 'location_move',
        owner_bucket: l.ownerBucket as OwnerBucket,
        quality_bucket: l.qualityBucket as QualityBucket,
        qty_delta: l.qty,
        ref_doc_type: 'location_move',
        ref_doc_no: header.moveNo,
        ref_doc_id: header.id,
        location_code: l.toLocationCode,
        note: `Move in to ${l.toLocationCode}`,
      },
    ]);
    const stockMovesCreated = demoOpsApplyExternalMoves(ctx, moves);
    for (const l of header.lines) {
      demoOpsUpdateLotMeta(ctx, l.lotId, { locationCode: l.toLocationCode });
    }
    header.status = 'posted';
    header.postedAt = new Date().toISOString();
    header.updatedAt = header.postedAt;
    pushChange(store, 'location_moves', header.id, {
      id: header.id,
      move_no: header.moveNo,
      status: 'posted',
    });
    saveControlDb(db);
    return { idempotent: false, header, stock_moves_created: stockMovesCreated };
  },
  async reverseLocationMove(ctx: DemoControlContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const header = store.locationMoves.find((m) => m.id === id);
    if (!header)
      throw new ApiClientError(404, 'LOCATION_MOVE_NOT_FOUND', 'Location move not found');
    if (header.status === 'cancelled') return { idempotent: true, header, reversals_created: 0 };
    const revCount =
      header.status === 'posted'
        ? demoOpsReverseExternalMoves(ctx, 'location_move', header.id, header.moveNo, reason)
        : 0;
    if (header.status === 'posted') {
      for (const l of header.lines) {
        if (l.fromLocationCode) {
          demoOpsUpdateLotMeta(ctx, l.lotId, { locationCode: l.fromLocationCode });
        }
      }
    }
    header.status = 'cancelled';
    header.reversalReason = reason ?? null;
    header.updatedAt = new Date().toISOString();
    saveControlDb(db);
    return { idempotent: false, header, reversals_created: revCount };
  },

  // --- Stock Counts ---
  async listStockCounts(ctx: DemoControlContext): Promise<{ items: ControlStockCountDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: store.stockCounts.map(({ lines: _l, ...h }) => h) };
  },
  async getStockCount(ctx: DemoControlContext, id: string): Promise<ControlStockCountDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const found = store.stockCounts.find((s) => s.id === id);
    if (!found) throw new ApiClientError(404, 'STOCK_COUNT_NOT_FOUND', 'Stock count not found');
    return found;
  },
  async createStockCount(
    ctx: DemoControlContext,
    input: CreateStockCountInput,
  ): Promise<ControlStockCountDetailDto> {
    ensurePermission(ctx, 'field_draft.create');
    const { db, store } = getStore(ctx);
    const { header } = createStockCountInternal(store, ctx, input);
    saveControlDb(db);
    return header;
  },
  async approveStockCount(ctx: DemoControlContext, id: string, approvalNotes?: string) {
    ensurePermission(ctx, 'stock_count.approve');
    const { db, store } = getStore(ctx);
    const header = store.stockCounts.find((s) => s.id === id);
    if (!header) throw new ApiClientError(404, 'STOCK_COUNT_NOT_FOUND', 'Stock count not found');
    if (header.status === 'approved') {
      return { idempotent: true, header, stock_moves_created: 0 };
    }
    if (header.status === 'cancelled' || header.status === 'rejected') {
      throw new ApiClientError(409, 'INVALID_STATUS', 'Cannot approve closed stock count');
    }
    const moves = header.lines
      .filter((l) => !dec(l.diffQty).isZero())
      .map((l) => ({
        lot_id: l.lotId,
        move_type: 'stock_count_adjust',
        owner_bucket: l.ownerBucket as OwnerBucket,
        quality_bucket: l.qualityBucket as QualityBucket,
        qty_delta: l.diffQty,
        ref_doc_type: 'stock_count',
        ref_doc_no: header.countNo,
        ref_doc_id: header.id,
        note: l.notes ?? `Stock count ${header.countNo}`,
      }));
    const stockMovesCreated = moves.length > 0 ? demoOpsApplyExternalMoves(ctx, moves) : 0;
    const nowIso = new Date().toISOString();
    header.status = 'approved';
    header.approvedAt = nowIso;
    header.approvalNotes = approvalNotes ?? null;
    header.updatedAt = nowIso;
    pushChange(store, 'stock_counts', header.id, {
      id: header.id,
      count_no: header.countNo,
      status: 'approved',
    });
    saveControlDb(db);
    return { idempotent: false, header, stock_moves_created: stockMovesCreated };
  },
  async rejectStockCount(ctx: DemoControlContext, id: string, reason: string) {
    ensurePermission(ctx, 'stock_count.approve');
    const { db, store } = getStore(ctx);
    const header = store.stockCounts.find((s) => s.id === id);
    if (!header) throw new ApiClientError(404, 'STOCK_COUNT_NOT_FOUND', 'Stock count not found');
    header.status = 'rejected';
    header.rejectedReason = reason;
    header.updatedAt = new Date().toISOString();
    saveControlDb(db);
    const { lines: _l, ...h } = header;
    return h;
  },
  async reverseStockCount(ctx: DemoControlContext, id: string, reason?: string) {
    ensurePermission(ctx, 'document.reverse');
    const { db, store } = getStore(ctx);
    const header = store.stockCounts.find((s) => s.id === id);
    if (!header) throw new ApiClientError(404, 'STOCK_COUNT_NOT_FOUND', 'Stock count not found');
    if (header.status === 'cancelled') return { idempotent: true, header, reversals_created: 0 };
    const revCount =
      header.status === 'approved'
        ? demoOpsReverseExternalMoves(ctx, 'stock_count', header.id, header.countNo, reason)
        : 0;
    header.status = 'cancelled';
    header.reversalReason = reason ?? null;
    header.updatedAt = new Date().toISOString();
    saveControlDb(db);
    return { idempotent: false, header, reversals_created: revCount };
  },

  // --- Purchase Requests (MD1EX-FQW15/01-05) ---
  async listPurchaseRequests(ctx: DemoControlContext): Promise<{
    financials_redacted: boolean;
    items: ControlPurchaseRequestDto[];
  }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const showFinancials = canViewFinancials(ctx.role, ctx.permissionOverrides);
    return {
      financials_redacted: !showFinancials,
      items: store.purchaseRequests.map((p) => redactPrHeader(p, showFinancials)),
    };
  },
  async getPurchaseRequest(
    ctx: DemoControlContext,
    id: string,
  ): Promise<ControlPurchaseRequestDetailDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const showFinancials = canViewFinancials(ctx.role, ctx.permissionOverrides);
    const found = store.purchaseRequests.find((p) => p.id === id);
    if (!found) throw new ApiClientError(404, 'PR_NOT_FOUND', 'Purchase request not found');
    return redactPr(found, showFinancials);
  },
  async createPurchaseRequest(
    ctx: DemoControlContext,
    input: CreatePurchaseRequestInput,
  ): Promise<ControlPurchaseRequestDetailDto> {
    ensurePermission(ctx, 'purchase_request.create');
    const { db, store } = getStore(ctx);
    const { header } = createPurchaseRequestInternal(store, ctx, input);
    saveControlDb(db);
    const showFinancials = canViewFinancials(ctx.role, ctx.permissionOverrides);
    return redactPr(header, showFinancials);
  },
  async updatePurchaseRequestStatus(
    ctx: DemoControlContext,
    id: string,
    input: UpdatePurchaseRequestStatusInput,
  ): Promise<ControlPurchaseRequestDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const found = store.purchaseRequests.find((p) => p.id === id);
    if (!found) throw new ApiClientError(404, 'PR_NOT_FOUND', 'Purchase request not found');
    found.status = input.status;
    if (input.cost_center !== undefined) found.costCenter = input.cost_center ?? null;
    if (input.remarks !== undefined) found.remarks = input.remarks ?? null;
    found.updatedAt = new Date().toISOString();
    saveControlDb(db);
    return redactPrHeader(found, canViewFinancials(ctx.role, ctx.permissionOverrides));
  },

  // --- MR ---
  async listMrs(ctx: DemoControlContext): Promise<{ items: ControlMrDto[] }> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    return { items: [...store.mrs] };
  },
  async createMr(ctx: DemoControlContext, input: CreateMrInput): Promise<ControlMrDto> {
    ensurePermission(ctx, 'purchase_request.create');
    const { db, store } = getStore(ctx);
    const { row } = createMrInternal(store, ctx, input);
    saveControlDb(db);
    return row;
  },
  async updateMrStatus(
    ctx: DemoControlContext,
    id: string,
    input: UpdateMrStatusInput,
  ): Promise<ControlMrDto> {
    ensurePermission(ctx, 'document.draft');
    const { db, store } = getStore(ctx);
    const found = store.mrs.find((m) => m.id === id);
    if (!found) throw new ApiClientError(404, 'MR_NOT_FOUND', 'MR not found');
    found.status = input.status;
    if (input.linked_arrival_id !== undefined) {
      found.linkedArrivalId = input.linked_arrival_id ?? null;
    }
    if (input.remarks !== undefined) found.remarks = input.remarks ?? null;
    found.updatedAt = new Date().toISOString();
    saveControlDb(db);
    return found;
  },

  // --- Liquidity (Option 2 RBAC gated) ---
  async listLiquidity(ctx: DemoControlContext): Promise<{ items: ControlLiquidityDto[] }> {
    ensurePermission(ctx, 'liquidity.view');
    const { store } = getStore(ctx);
    return { items: [...store.liquidity] };
  },
  async createLiquidity(
    ctx: DemoControlContext,
    input: CreateLiquidityInput,
  ): Promise<ControlLiquidityDto> {
    ensurePermission(ctx, 'liquidity.edit');
    const { db, store } = getStore(ctx);
    const code = ctx.projectCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'NK';
    const seq = store.liquidity.length + 1;
    const reqNo = input.request_no?.trim() || `LIQ-${code}-${String(seq).padStart(4, '0')}`;
    const nowIso = new Date().toISOString();
    const row: ControlLiquidityDto = {
      id: uuidv7(),
      projectId: ctx.projectId,
      requestNo: reqNo,
      requestDate: input.request_date,
      shipmentNo: input.shipment_no ?? null,
      payeeName: input.payee_name,
      costType: input.cost_type,
      freightAmountIrr: input.freight_amount_irr,
      unloadingAmountIrr: input.unloading_amount_irr,
      totalAmountIrr: computeLiquidityTotalIrr(
        input.freight_amount_irr,
        input.unloading_amount_irr,
      ),
      settlementDate: input.settlement_date ?? null,
      status: input.status,
      arrivalNoticeId: input.arrival_notice_id ?? null,
      inTransitRecordId: input.in_transit_record_id ?? null,
      remarks: input.remarks ?? null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.liquidity.unshift(row);
    saveControlDb(db);
    return row;
  },
  async updateLiquidity(
    ctx: DemoControlContext,
    id: string,
    input: UpdateLiquidityInput,
  ): Promise<ControlLiquidityDto> {
    ensurePermission(ctx, 'liquidity.edit');
    const { db, store } = getStore(ctx);
    const row = store.liquidity.find((r) => r.id === id);
    if (!row) throw new ApiClientError(404, 'LIQUIDITY_NOT_FOUND', 'Liquidity record not found');
    if (input.payee_name !== undefined) row.payeeName = input.payee_name;
    if (input.cost_type !== undefined) row.costType = input.cost_type;
    if (input.freight_amount_irr !== undefined) row.freightAmountIrr = input.freight_amount_irr;
    if (input.unloading_amount_irr !== undefined)
      row.unloadingAmountIrr = input.unloading_amount_irr;
    row.totalAmountIrr = computeLiquidityTotalIrr(
      row.freightAmountIrr ?? '0',
      row.unloadingAmountIrr ?? '0',
    );
    if (input.settlement_date !== undefined) row.settlementDate = input.settlement_date ?? null;
    if (input.status !== undefined) row.status = input.status;
    if (input.remarks !== undefined) row.remarks = input.remarks ?? null;
    row.updatedAt = new Date().toISOString();
    saveControlDb(db);
    return row;
  },

  // --- Sync Pull & Offline Command Batch ---
  async syncPull(ctx: DemoControlContext, since = 0, limit = 200): Promise<SyncPullResponseDto> {
    ensurePermission(ctx, 'operational.view');
    const { store } = getStore(ctx);
    const safeSince = Number.isFinite(since) && since >= 0 ? since : 0;
    const safeLimit = Math.min(Math.max(limit, 1), 1000);
    const filtered = store.changeLog.filter((c) => c.change_seq > safeSince);
    const hasMore = filtered.length > safeLimit;
    const slice = hasMore ? filtered.slice(0, safeLimit) : filtered;
    const last = slice[slice.length - 1];
    const cursor = last ? last.change_seq : Math.max(safeSince, store.changeSeq);
    return {
      project_id: ctx.projectId,
      cursor,
      next_since: cursor,
      has_more: hasMore,
      changes: slice,
    };
  },

  async syncCommands(
    ctx: DemoControlContext,
    batch: CommandBatch,
  ): Promise<SyncCommandBatchResponseDto> {
    ensurePermission(ctx, 'operational.view');
    const { db, store } = getStore(ctx);
    const results: SyncCommandResultDto[] = [];

    for (const cmd of batch.commands) {
      if (cmd.project_id !== ctx.projectId) {
        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: { code: 'CROSS_TENANT_ACCESS_DENIED', message: 'Cross-tenant denied' },
        });
        continue;
      }

      const existing = store.commandReceipts[cmd.command_id];
      if (existing) {
        results.push({
          command_id: cmd.command_id,
          status: 'duplicate',
          change_seq: existing.changeSeq,
          result: existing.result,
          error: existing.error,
        });
        continue;
      }

      const requiredPerm = COMMAND_REQUIRED_PERMISSION[cmd.type];
      if (!requiredPerm) {
        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: { code: 'UNSUPPORTED_COMMAND', message: `Unsupported: ${cmd.type}` },
        });
        continue;
      }
      if (!hasPermission(ctx.role, requiredPerm, ctx.permissionOverrides)) {
        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: { code: 'FORBIDDEN_PERMISSION', message: 'Permission denied' },
        });
        continue;
      }

      try {
        let changeSeq = 0;
        let resultPayload: Record<string, unknown> = {};
        if (cmd.type === 'mer.create') {
          const r = createMerInternal(store, ctx, CreateMerInputSchema.parse(cmd.payload));
          changeSeq = r.change_seq;
          resultPayload = { id: r.header.id, doc_no: r.header.merNo, status: r.header.status };
        } else if (cmd.type === 'daor.create') {
          const r = createDaorInternal(store, ctx, CreateDaorInputSchema.parse(cmd.payload));
          changeSeq = r.change_seq;
          resultPayload = { id: r.header.id, doc_no: r.header.daorNo, status: r.header.status };
        } else if (cmd.type === 'unidentified.create') {
          const r = createUnidentifiedInternal(
            store,
            ctx,
            CreateUnidentifiedInputSchema.parse(cmd.payload),
          );
          changeSeq = r.change_seq;
          resultPayload = { id: r.row.id, doc_no: r.row.recordNo, status: r.row.status };
        } else if (cmd.type === 'location_move.create') {
          const r = createLocationMoveInternal(
            store,
            ctx,
            CreateLocationMoveInputSchema.parse(cmd.payload),
          );
          changeSeq = r.change_seq;
          resultPayload = { id: r.header.id, doc_no: r.header.moveNo, status: r.header.status };
        } else if (cmd.type === 'stock_count.create') {
          const r = createStockCountInternal(
            store,
            ctx,
            CreateStockCountInputSchema.parse(cmd.payload),
          );
          changeSeq = r.change_seq;
          resultPayload = { id: r.header.id, doc_no: r.header.countNo, status: r.header.status };
        } else if (cmd.type === 'purchase_request.create') {
          const r = createPurchaseRequestInternal(
            store,
            ctx,
            CreatePurchaseRequestInputSchema.parse(cmd.payload),
          );
          changeSeq = r.change_seq;
          resultPayload = { id: r.header.id, doc_no: r.header.requestNo, status: r.header.status };
        } else if (cmd.type === 'mr.create') {
          const r = createMrInternal(store, ctx, CreateMrInputSchema.parse(cmd.payload));
          changeSeq = r.change_seq;
          resultPayload = { id: r.row.id, doc_no: r.row.mrNo, status: r.row.status };
        }

        store.commandReceipts[cmd.command_id] = {
          changeSeq,
          result: resultPayload,
        };
        results.push({
          command_id: cmd.command_id,
          status: 'applied',
          change_seq: changeSeq,
          result: resultPayload,
        });
      } catch (err) {
        const errorObj =
          err instanceof ApiClientError
            ? { code: err.code, message: err.message }
            : { code: 'COMMAND_FAILED', message: err instanceof Error ? err.message : 'Error' };
        results.push({
          command_id: cmd.command_id,
          status: 'rejected',
          error: errorObj,
        });
      }
    }

    saveControlDb(db);
    return { results };
  },
};
